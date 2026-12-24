import { BadRequestException } from "@nestjs/common";
import { AssetStatus, type Prisma } from "@flarex/database";
import type { TableRelationship, TableRelationshipCardinality, TableRelationshipFilter, TableRelationshipOperator } from "@flarex/types" with { "resolution-mode": "import" };

type SourceTable = { id: string; metaProjectId: string };
type KeyColumn = { id: string; normalizedType: string; isPartition: boolean };
type Catalog = Pick<Prisma.TransactionClient, "metaTable">;
const operators = new Set<TableRelationshipOperator>(["EQ", "NEQ", "GT", "GTE", "LT", "LTE", "CONTAINS", "NOT_CONTAINS"]);
const comparableTypes = new Set(["STRING", "INTEGER", "DECIMAL", "BOOLEAN", "DATE", "DATETIME"]);
const cardinalities = new Set<TableRelationshipCardinality>(["ONE_TO_ONE", "ONE_TO_MANY", "MANY_TO_ONE", "MANY_TO_MANY"]);
const contains = (operator: TableRelationshipOperator) => operator === "CONTAINS" || operator === "NOT_CONTAINS";

export function relationshipTargetScope(source: SourceTable) {
  return { id: { not: source.id }, metaProjectId: source.metaProjectId, status: AssetStatus.ACTIVE };
}

function readId(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function list(value: unknown, label: string): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new BadRequestException(`${label}必须为列表`);
  return value;
}

function readOperator(value: unknown): TableRelationshipOperator {
  if (!operators.has(value as TableRelationshipOperator)) throw new BadRequestException("关联条件的比较运算符无效");
  return value as TableRelationshipOperator;
}

function readFilter(raw: unknown): TableRelationshipFilter {
  const filter = raw as Partial<TableRelationshipFilter> | null;
  const columnId = readId(filter?.columnId);
  if (!columnId || (filter?.table !== "SOURCE" && filter?.table !== "TARGET"))
    throw new BadRequestException("请选择主表或右表的筛选字段");
  const { table, value } = filter;
  const operator = readOperator(filter.operator);
  if (value?.kind === "LITERAL" && typeof value.value === "string" && value.value.trim()) {
    return { table, columnId, operator, value: { kind: "LITERAL", value: value.value } };
  }
  if (value?.kind === "PARTITION" && (value.aggregate === "MAX" || value.aggregate === "MIN")) {
    if (contains(operator)) throw new BadRequestException("分区最大值和最小值须使用比较运算符");
    return { table, columnId, operator, value: { kind: "PARTITION", aggregate: value.aggregate } };
  }
  throw new BadRequestException("请填写固定值或选择分区最大值、最小值");
}

export function normalizeRelationships(value: unknown): TableRelationship[] {
  const targets = new Set<string>();
  return list(value, "表关联").map((raw) => {
    const entry = raw as Partial<TableRelationship> | null;
    const targetTableId = readId(entry?.targetTableId);
    if (!entry || !targetTableId) throw new BadRequestException("请选择关联表");
    const { cardinality } = entry;
    if (!cardinality || !cardinalities.has(cardinality))
      throw new BadRequestException("请选择有效的关联基数");
    if (targets.has(targetTableId)) throw new BadRequestException("同一张右表只能配置一条关联");
    targets.add(targetTableId);

    const keys = list(entry.keys, "关联字段").map((rawKey) => {
      const key = rawKey as Partial<TableRelationship["keys"][number]> | null;
      const sourceColumnId = readId(key?.sourceColumnId);
      const targetColumnId = readId(key?.targetColumnId);
      if (!sourceColumnId || !targetColumnId) throw new BadRequestException("字段比较条件需要选择两端字段");
      const operator = readOperator(key?.operator === undefined ? "EQ" : key.operator);
      return { sourceColumnId, targetColumnId, ...(operator === "EQ" ? {} : { operator }) };
    });
    const filters = list(entry.filters, "字段筛选").map(readFilter);
    const conditions = [...keys, ...filters];
    if (!conditions.length) throw new BadRequestException("请至少添加一个关联条件");
    if (new Set(conditions.map((condition) => JSON.stringify(condition))).size !== conditions.length)
      throw new BadRequestException("关联条件不能重复");
    return { targetTableId, cardinality, keys, ...(filters.length ? { filters } : {}) };
  });
}

function validateOperator(operator: TableRelationshipOperator, type: string) {
  if (contains(operator) && type !== "STRING")
    throw new BadRequestException("包含和不包含仅适用于文本字段");
  if (type === "BOOLEAN" && operator !== "EQ" && operator !== "NEQ")
    throw new BadRequestException("布尔字段仅支持等于和不等于");
}

export async function validateRelationshipConditions(db: Catalog, source: SourceTable, columns: KeyColumn[], relationships: TableRelationship[]) {
  if (!relationships.length) return;
  const targetIds = relationships.map((relation) => relation.targetTableId);
  const targetColumnIds = relationships.flatMap((relation) => [
    ...relation.keys.map((key) => key.targetColumnId),
    ...(relation.filters ?? []).filter((filter) => filter.table === "TARGET").map((filter) => filter.columnId),
  ]);
  const tables = await db.metaTable.findMany({
    where: { ...relationshipTargetScope(source), id: { in: targetIds, not: source.id } },
    select: {
      id: true,
      columns: {
        where: { id: { in: targetColumnIds }, status: AssetStatus.ACTIVE },
        select: { id: true, normalizedType: true, isPartition: true },
      },
    },
  });
  const sourceColumns = new Map(columns.map((column) => [column.id, column]));
  const targets = new Map(tables.map((table) => [table.id, new Map(table.columns.map((column) => [column.id, column]))]));
  for (const relation of relationships) {
    const target = targets.get(relation.targetTableId);
    if (!target) throw new BadRequestException("关联表必须与主表位于同一项目且仍然有效");
    for (const key of relation.keys) {
      const left = sourceColumns.get(key.sourceColumnId)?.normalizedType;
      const right = target.get(key.targetColumnId)?.normalizedType;
      if (!left || !right) throw new BadRequestException("关联字段已失效或不属于所选表");
      if (left !== right || !comparableTypes.has(left))
        throw new BadRequestException("字段比较条件必须使用相同的可比较类型");
      validateOperator(key.operator ?? "EQ", left);
    }
    for (const filter of relation.filters ?? []) {
      const column = (filter.table === "SOURCE" ? sourceColumns : target).get(filter.columnId);
      if (!column || !comparableTypes.has(column.normalizedType))
        throw new BadRequestException("筛选字段已失效或类型不支持比较");
      validateOperator(filter.operator, column.normalizedType);
      if (filter.value.kind === "PARTITION" && (!column.isPartition || column.normalizedType === "BOOLEAN"))
        throw new BadRequestException("最大值和最小值只能用于可排序的分区字段");
    }
  }
}
