import { Parser } from "node-sql-parser";

const parser = new Parser();
const aggregateFunctions = new Set(["SUM", "COUNT", "AVG", "MIN", "MAX"]);
// Hive's parser represents NOT (...) as a function rather than a unary expression.
const scalarFunctions = new Set(["IF", "NULLIF", "COALESCE", "ROUND", "NOT"]);
const castTypes = new Set(["DECIMAL", "STRING", "BIGINT", "DOUBLE", "BOOLEAN", "INT", "FLOAT", "DATE", "DATETIME", "TIMESTAMP"]);

type Node = Record<string, unknown>;
export type FormulaColumn = { name: string; aggregated: boolean };
export class MetricFormulaError extends Error {
  constructor(message: string, readonly position = 0) { super(message); }
}
const node = (value: unknown): Node => value && typeof value === "object" && !Array.isArray(value) ? value as Node : {};
function fail(message: string): never { throw new MetricFormulaError(message); }

/** Analyze one single-table expression, never treating literal contents as identifiers. */
export function analyzeMetricFormula(formula: string): { columns: FormulaColumn[] } {
  if (!formula.trim()) fail("计算公式不能为空");
  // The parser discards comments. Check them outside quoted literals/identifiers before parsing.
  const unquoted = formula.replace(/'(?:[^'\\]|\\[\s\S]|'')*'|"(?:[^"\\]|\\[\s\S]|"")*"|`(?:[^`\\]|\\[\s\S]|``)*`/g, (quoted) => " ".repeat(quoted.length));
  const unsafe = /;|--|\/\*/.exec(unquoted);
  if (unsafe) throw new MetricFormulaError("公式仅支持单表表达式，不能包含完整 SQL、注释或分号", unsafe.index);
  let ast: unknown;
  try {
    ast = parser.astify(`SELECT ${formula}`, { database: "Hive" });
  } catch (error) {
    const offset = node(node(node(error).location).start).offset;
    throw new MetricFormulaError("公式不符合受支持的 SQL 表达式，请检查括号、引号及语法", typeof offset === "number" ? Math.max(0, offset - 7) : 0);
  }
  const statement = node(ast);
  const selections = statement.columns;
  if (statement.type !== "select" || !Array.isArray(selections) || selections.length !== 1 || node(selections[0]).as != null
    || Object.entries(statement).some(([key, value]) => key !== "type" && key !== "columns" && value != null)) {
    fail("公式仅支持单表表达式，不能包含完整 SQL、别名或多个输出表达式");
  }
  const columns: FormulaColumn[] = [];
  const visit = (value: unknown, aggregated = false, allowStar = false): void => {
    const expression = node(value);
    if (expression.over != null) fail("公式不支持窗口函数");
    switch (expression.type) {
      case "column_ref": {
        if (expression.table != null || typeof expression.column !== "string" || expression.column === "*") fail("公式仅支持当前单表的物理字段引用");
        columns.push({ name: expression.column, aggregated });
        return;
      }
      case "aggr_func":
      case "function": {
        const aggregate = expression.type === "aggr_func";
        const functionName = node(expression.name);
        const parts = functionName.name;
        const name = aggregate ? String(expression.name).toUpperCase()
          : Array.isArray(parts) && parts.length === 1 && !functionName.schema ? String(node(parts[0]).value).toUpperCase() : "";
        if (!(aggregate ? aggregateFunctions : scalarFunctions).has(name)) fail(`不受支持函数：${name || "限定名称函数"}；请使用受支持的 MaxCompute 表达式`);
        if (aggregate && aggregated) fail("公式不支持嵌套聚合函数");
        const args = node(expression.args);
        if (name === "IF" && (!Array.isArray(args.value) || args.value.length !== 3)) fail("IF 函数需要三个参数：条件、成立值、不成立值（可填 NULL）");
        if (name === "NOT" && (!Array.isArray(args.value) || args.value.length !== 1)) fail("NOT 需要一个条件表达式");
        visit(aggregate ? args.expr : expression.args, aggregated || aggregate, name === "COUNT");
        return;
      }
      case "binary_expr":
        visit(expression.left, aggregated); visit(expression.right, aggregated); return;
      case "unary_expr":
        visit(expression.expr, aggregated); return;
      case "expr_list":
        if (!Array.isArray(expression.value)) fail("公式参数无效");
        for (const item of expression.value) visit(item, aggregated, allowStar);
        return;
      case "case":
        if (expression.expr != null) visit(expression.expr, aggregated);
        if (!Array.isArray(expression.args)) fail("CASE 表达式无效");
        for (const branch of expression.args) {
          const item = node(branch);
          if (item.cond != null) visit(item.cond, aggregated);
          visit(item.result, aggregated);
        }
        return;
      case "cast":
        if (!Array.isArray(expression.target) || expression.target.some((target) => !castTypes.has(String(node(target).dataType).toUpperCase()))) fail("CAST 使用了不受支持的目标类型");
        visit(expression.expr, aggregated); return;
      case "star":
        if (!allowStar) fail("星号仅支持用于 COUNT(*)");
        return;
      case "number": case "bigint": case "single_quote_string": case "double_quote_string": case "bool": case "boolean": case "null":
        return;
      default:
        fail("公式包含不受支持的表达式（不支持子查询或变量）");
    }
  };
  visit(node(selections[0]).expr);
  return { columns };
}
