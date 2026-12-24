import { BadRequestException } from "@nestjs/common";
import type { QueryRequest, SemanticPackage, SemanticPackageField, TableRelationship, TableRelationshipOperator } from "@flarex/types" with { "resolution-mode": "import" };
import { literal, quote } from "./maxcompute-sql";

export type RelationshipColumn = { id: string; metaTableId: string; name: string; normalizedType: string; isPartition: boolean };
type TargetPlan = { relationship: TableRelationship; target: SemanticPackage; fields: SemanticPackageField[]; snapshot: string | null };
export type RelationshipQueryPlan = {
  targets: TargetPlan[];
  columns: Map<string, RelationshipColumn>;
  partitionValues: Map<string, string>;
  sourceSnapshot: string | null;
};

export const joinGuardAlias = "__atlas_join_guard";
export const joinRowAlias = "__atlas_join_row";
export const partitionKey = (id: string, aggregate: "MAX" | "MIN") => id + ":" + aggregate;

export function relatedFieldIds(pkg: SemanticPackage, input: QueryRequest) {
  const local = new Set(pkg.fields.map((column) => column.id));
  return new Set([...(input.dimension_ids ?? []), ...(input.filters ?? []).map((filter) => filter.field_id)].filter((id) => !local.has(id)));
}

export function canJoinForMetrics(relationship: TableRelationship) {
  return (relationship.cardinality === "MANY_TO_ONE" || relationship.cardinality === "ONE_TO_ONE") && relationship.keys.length > 0;
}

export function sameQueryProject(source: SemanticPackage, target: SemanticPackage) {
  return source.source.type === "MAXCOMPUTE" && target.source.type === "MAXCOMPUTE" &&
    source.source.id === target.source.id && source.source.project === target.source.project;
}

export function usesExplicitTargetDate(relationship: TableRelationship, target: SemanticPackage) {
  return Boolean(relationship.filters?.some((filter) =>
    filter.table === "TARGET" && filter.columnId === target.table.query_config.default_stat_date.field_id));
}

const comparisonTokens = { EQ: "=", NEQ: "!=", GT: ">", GTE: ">=", LT: "<", LTE: "<=" };

function compare(operator: TableRelationshipOperator, left: string, right: string, type: string) {
  if (operator === "CONTAINS" || operator === "NOT_CONTAINS") {
    if (type !== "STRING") throw new BadRequestException("关联的包含条件仅支持文本字段");
    return `INSTR(${left}, ${right}) ${operator === "CONTAINS" ? ">" : "="} 0`;
  }
  const comparison = comparisonTokens[operator];
  if (!comparison || (type === "BOOLEAN" && operator !== "EQ" && operator !== "NEQ"))
    throw new BadRequestException("关联条件运算符与字段类型不匹配");
  return `${left} ${comparison} ${right}`;
}

const comparableTypes = new Set(["STRING", "INTEGER", "DECIMAL", "BOOLEAN", "DATE", "DATETIME"]);

export function buildRelationshipSql(
  pkg: SemanticPackage, plan: RelationshipQueryPlan, sourceWhere: string, targetWhere: (entry: TargetPlan) => string,
) {
  const sourceColumns = new Set(pkg.fields.map((field) => field.column));
  const conditionNames = [...plan.columns.values()].filter((column) => column.metaTableId === pkg.table.id).map((column) => column.name);
  const usedNames = new Set([...sourceColumns, ...conditionNames].map((name) => name.toLowerCase()));
  const projections: string[] = [];
  const joins: string[] = [];
  const mapJoins: string[] = [];
  const relatedFields: SemanticPackageField[] = [];

  function conditionColumn(id: string, tableId: string, columns: Set<string>) {
    const column = plan.columns.get(id);
    if (column?.metaTableId !== tableId || !comparableTypes.has(column.normalizedType))
      throw new BadRequestException("已发布的表关联含失效字段，请重新治理后再查询");
    columns.add(column.name);
    return column;
  }

  for (const [index, entry] of plan.targets.entries()) {
    const { relationship, target, fields } = entry;
    if (!sameQueryProject(pkg, target) || !canJoinForMetrics(relationship))
      throw new BadRequestException("指标跨表查询需要同项目的 N:1 或 1:1 字段关联");
    const alias = `atlas_right_${index}`;
    const targetColumns = new Set(fields.map((field) => field.column));
    const on = relationship.keys.map((key) => {
      const left = conditionColumn(key.sourceColumnId, pkg.table.id, sourceColumns);
      const right = conditionColumn(key.targetColumnId, target.table.id, targetColumns);
      if (left.normalizedType !== right.normalizedType) throw new BadRequestException("关联字段类型已变化，请重新发布关联");
      return compare(key.operator ?? "EQ", `b.${quote(left.name)}`, `${alias}.${quote(right.name)}`, left.normalizedType);
    });
    const scoped = [targetWhere(entry)].filter(Boolean);
    for (const filter of relationship.filters ?? []) {
      const isSource = filter.table === "SOURCE";
      const column = conditionColumn(filter.columnId, isSource ? pkg.table.id : target.table.id, isSource ? sourceColumns : targetColumns);
      const value = filter.value.kind === "LITERAL" ? filter.value.value : plan.partitionValues.get(partitionKey(column.id, filter.value.aggregate));
      if (value === undefined || (filter.value.kind === "PARTITION" && !column.isPartition))
        throw new BadRequestException("当前无法解析关联条件的分区取值");
      const condition = compare(filter.operator, (isSource ? "b." : "") + quote(column.name), literal(column.normalizedType, value), column.normalizedType);
      (isSource ? on : scoped).push(condition);
    }
    if (relationship.keys.some((key) => key.operator && key.operator !== "EQ") ||
      relationship.filters?.some((filter) => filter.table === "SOURCE")) mapJoins.push(alias);
    const rightSql = `SELECT ${[...targetColumns].map(quote).join(", ")} FROM ${quote(target.source.project)}.${quote(target.table.name)}`
      + (scoped.length ? ` WHERE ${scoped.join(" AND ")}` : "");
    joins.push(`LEFT JOIN (${rightSql}) ${alias} ON ${on.join(" AND ")}`);
    for (const field of fields) {
      let name = `atlas_related_${relatedFields.length + 1}`;
      while (usedNames.has(name.toLowerCase())) name += "_";
      usedNames.add(name.toLowerCase());
      projections.push(`${alias}.${quote(field.column)} AS ${name}`);
      relatedFields.push({ ...field, column: name });
    }
  }

  const leftSql = `SELECT ${[...sourceColumns].map(quote).join(", ")} FROM ${quote(pkg.source.project)}.${quote(pkg.table.name)}`
    + (sourceWhere ? ` WHERE ${sourceWhere}` : "");
  const hint = mapJoins.length ? ` /*+ MAPJOIN(${mapJoins.join(", ")}) */` : "";
  const joined = `SELECT${hint} b.*, ${projections.join(", ")} FROM atlas_base b\n${joins.join("\n")}`;
  // A left join can only add rows. Check expansion before result filtering or limiting can hide it.
  const ctes = [
    `atlas_base AS (\n${leftSql}\n)`,
    `atlas_joined AS (\n${joined}\n)`,
    "atlas_join_check AS (\nSELECT SUM(delta) AS fanout FROM (\nSELECT COUNT(*) AS delta FROM atlas_joined\nUNION ALL\nSELECT -COUNT(*) AS delta FROM atlas_base\n) atlas_counts\n)",
  ];
  return { relatedFields, ctes };
}
