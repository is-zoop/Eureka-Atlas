import { BadRequestException, Injectable } from "@nestjs/common";
import { analyzeMetricFormula, MetricFormulaError } from "../common/metric-formula";

export type FormulaField = { id: string; column: string };

@Injectable()
export class MetricFormulaService {
  validateAndResolve(formula: string, selectedFields: FormulaField[], allFields: FormulaField[]) {
    const value = formula.trim();
    let analysis: ReturnType<typeof analyzeMetricFormula>;
    try { analysis = analyzeMetricFormula(value); }
    catch (error) {
      if (error instanceof MetricFormulaError) this.fail(error.message, error.position);
      throw error;
    }
    const selectedByName = new Map(selectedFields.map((field) => [field.column.toLowerCase(), field]));
    const allByName = new Map(allFields.map((field) => [field.column.toLowerCase(), field]));
    const dependencies: FormulaField[] = [];
    for (const { name } of analysis.columns) {
      if (!allByName.has(name.toLowerCase())) this.fail(`公式引用了不存在的字段：${name}`, 0);
      const selected = selectedByName.get(name.toLowerCase());
      if (!selected) this.fail(`公式引用了未选择字段：${name}`, 0);
      if (!dependencies.some((field) => field.id === selected.id)) dependencies.push(selected);
    }
    if (!dependencies.length) this.fail("公式至少需要引用一个当前已选字段", 0);
    return {
      // Preserve literal contents and identifier casing exactly as entered.
      formula: value,
      dependencies: dependencies.map((field) => ({ meta_column_id: field.id, column: field.column })),
      warnings: [],
    };
  }

  private fail(message: string, position: number): never {
    throw new BadRequestException({ message, position, code: "FORMULA_INVALID" });
  }
}
