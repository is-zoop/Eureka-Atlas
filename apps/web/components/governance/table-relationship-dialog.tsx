import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { TableRelationship, TableRelationshipCardinality, TableRelationshipFilter, TableRelationshipOperator } from "@flarex/types";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

export type RelationshipTable = { id: string; name: string; businessName: string | null };
export type RelationshipColumn = { id: string; name: string; dataType: string; normalizedType: string; isPartition: boolean };
export const relationshipCardinalityLabels = {
  ONE_TO_ONE: "1:1",
  ONE_TO_MANY: "1:N",
  MANY_TO_ONE: "N:1",
  MANY_TO_MANY: "N:N",
} satisfies Record<TableRelationshipCardinality, string>;
const cardinalityOptions = Object.entries(relationshipCardinalityLabels).map(([value, label]) => ({ value, label }));
type Row = {
  id: number;
  kind: "FIELD" | "LITERAL" | "PARTITION";
  operator: TableRelationshipOperator;
  sourceColumnId: string;
  targetColumnId: string;
  columnId: string;
  literal: string;
  aggregate: "MAX" | "MIN";
};
type Columns = { fields: RelationshipColumn[]; error: string };

const emptyRow = (id: number, kind: Row["kind"] = "FIELD"): Row =>
  ({ id, kind, operator: "EQ", sourceColumnId: "", targetColumnId: "", columnId: "", literal: "", aggregate: "MAX" });
const relationKinds = [
  { value: "FIELD", label: "字段比较" },
  { value: "LITERAL", label: "固定值" },
  { value: "PARTITION", label: "分区最值" },
];
const extrema = [{ value: "MAX", label: "最大值" }, { value: "MIN", label: "最小值" }];
const operators: Record<TableRelationshipOperator, string> = {
  EQ: "等于", NEQ: "不等于", GT: "大于", GTE: "大于等于", LT: "小于", LTE: "小于等于",
  CONTAINS: "包含", NOT_CONTAINS: "不包含",
};
const comparable = (column: RelationshipColumn) =>
  ["STRING", "INTEGER", "DECIMAL", "BOOLEAN", "DATE", "DATETIME"].includes(column.normalizedType);
const partition = (column: RelationshipColumn) => column.isPartition && column.normalizedType !== "BOOLEAN";
const columnOption = (column: RelationshipColumn) => ({ value: column.id, label: column.name, description: column.dataType });

function canCompare(operator: TableRelationshipOperator, type: string | undefined, kind: Row["kind"]) {
  if (operator === "CONTAINS" || operator === "NOT_CONTAINS") return kind !== "PARTITION" && (!type || type === "STRING");
  if (type === "BOOLEAN") return operator === "EQ" || operator === "NEQ";
  return true;
}

function initialRows(relation: TableRelationship | null): Row[] {
  if (!relation) return [emptyRow(0)];
  const rows = relation.keys.map((key, index) => ({
    ...emptyRow(index), ...key, operator: key.operator ?? "EQ",
  }));
  for (const { columnId, operator, value } of relation.filters ?? []) {
    rows.push({
      ...emptyRow(rows.length, value.kind), columnId, operator,
      ...(value.kind === "LITERAL" ? { literal: value.value } : { aggregate: value.aggregate }),
    });
  }
  return rows;
}

export function TableRelationshipDialog({
  anchor, sourceName, sourceColumns, targets, relationships, initial, onClose, onReturnFocus, onConfirm, onRemove,
}: {
  anchor: RefObject<HTMLElement | null>;
  sourceName: string;
  sourceColumns: RelationshipColumn[];
  targets: RelationshipTable[];
  relationships: TableRelationship[];
  initial: TableRelationship | null;
  onClose: () => void;
  onReturnFocus: () => void;
  onConfirm: (relationship: TableRelationship) => void;
  onRemove: () => void;
}) {
  const [targetId, setTargetId] = useState(initial?.targetTableId ?? "");
  const [cardinality, setCardinality] = useState<TableRelationshipCardinality>(initial?.cardinality ?? "MANY_TO_ONE");
  const [rows, setRows] = useState(() => initialRows(initial));
  const nextRow = useRef(rows.length);
  const [columns, setColumns] = useState<Columns | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const content = useRef<HTMLDivElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const candidates = targets.filter((table) => table.id === initial?.targetTableId ||
    !relationships.some((relationship) => relationship.targetTableId === table.id));
  const target = candidates.find((table) => table.id === targetId);
  const targetFields = columns?.fields ?? [];
  const sourceFields = sourceColumns.filter(comparable);
  const canAddCondition = sourceFields.length > 0 || targetFields.length > 0;
  const hasPartition = sourceFields.some(partition) || targetFields.some(partition);

  const positionDialog = useCallback(() => {
    const panel = anchor.current;
    const dialog = content.current;
    if (!panel || !dialog) return;
    const rect = panel.getBoundingClientRect();
    const left = Math.max(0, rect.left);
    const right = Math.min(window.innerWidth, rect.right);
    const top = Math.max(0, rect.top);
    const bottom = Math.min(window.innerHeight, rect.bottom);
    if (right - left < 32 || bottom - top < 32) return;
    dialog.style.left = `${(left + right) / 2}px`;
    dialog.style.top = `${(top + bottom) / 2}px`;
    dialog.style.width = `${Math.min(704, right - left - 24)}px`;
    dialog.style.maxHeight = `${bottom - top - 24}px`;
  }, [anchor]);
  const setContent = useCallback((element: HTMLDivElement | null) => {
    content.current = element;
    positionDialog();
  }, [positionDialog]);

  useLayoutEffect(() => {
    positionDialog();
    const observer = new ResizeObserver(positionDialog);
    if (anchor.current) observer.observe(anchor.current);
    window.addEventListener("resize", positionDialog);
    window.addEventListener("scroll", positionDialog, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", positionDialog);
      window.removeEventListener("scroll", positionDialog, true);
    };
  }, [anchor, positionDialog]);

  useEffect(() => {
    if (!target) return;
    const controller = new AbortController();
    void api<RelationshipColumn[]>(`/metadata/tables/${encodeURIComponent(target.id)}/columns`, { signal: controller.signal })
      .then((fields) => {
        if (!controller.signal.aborted) setColumns({ fields: fields.filter(comparable), error: "" });
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setColumns({ fields: [], error: cause.message });
      });
    return () => controller.abort();
  }, [target, attempt]);

  function selectTable(id: string) {
    if (id === targetId) return;
    setTargetId(id);
    setColumns(null);
    setError("");
    setRows([emptyRow(nextRow.current++)]);
  }

  function updateRow(id: number, patch: Partial<Row>) {
    setError("");
    setRows((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row));
  }

  function confirm() {
    if (!target || !rows.length) return;
    const keys: TableRelationship["keys"] = [];
    const filters: TableRelationshipFilter[] = [];
    for (const row of rows) {
      if (row.kind === "FIELD") {
        const { sourceColumnId, targetColumnId, operator } = row;
        const left = sourceFields.find((field) => field.id === sourceColumnId);
        const right = targetFields.find((field) => field.id === targetColumnId);
        if (!left || left.normalizedType !== right?.normalizedType || !canCompare(operator, left.normalizedType, row.kind)) {
          setError("请为字段比较选择类型相同且支持该运算符的字段。");
          return;
        }
        keys.push({ sourceColumnId, targetColumnId, ...(operator === "EQ" ? {} : { operator }) });
        continue;
      }
      const source = sourceFields.find((field) => field.id === row.columnId);
      const column = source ?? targetFields.find((field) => field.id === row.columnId);
      if (!column || !canCompare(row.operator, column.normalizedType, row.kind) ||
        (row.kind === "PARTITION" && !partition(column))) {
        setError("请选择支持该运算符的字段。最大值和最小值仅用于分区字段。");
        return;
      }
      if (row.kind === "LITERAL" && !row.literal.trim()) {
        setError("请输入用于比较的固定值。");
        return;
      }
      filters.push({
        table: source ? "SOURCE" : "TARGET", columnId: column.id, operator: row.operator,
        value: row.kind === "LITERAL" ? { kind: "LITERAL", value: row.literal } : { kind: "PARTITION", aggregate: row.aggregate },
      });
    }
    const conditions = [...keys, ...filters];
    if (new Set(conditions.map((condition) => JSON.stringify(condition))).size !== conditions.length) {
      setError("关联条件不能重复。");
      return;
    }
    onConfirm({ targetTableId: target.id, cardinality, keys, ...(filters.length ? { filters } : {}) });
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        ref={setContent}
        className="max-h-[calc(100dvh-2rem)] max-w-[44rem] overflow-y-auto"
        onOpenAutoFocus={(event) => { event.preventDefault(); title.current?.focus({ preventScroll: true }); }}
        onCloseAutoFocus={(event) => { event.preventDefault(); onReturnFocus(); }}
      >
        <DialogHeader>
          <DialogTitle ref={title} tabIndex={-1} className="outline-none">{initial ? "编辑关联" : "添加关联"}</DialogTitle>
          <DialogDescription>选择右表并设置关联条件。</DialogDescription>
        </DialogHeader>
        <form
          className="@container grid gap-4"
          onKeyDown={(event) => {
            if (event.key === "Enter" && event.target instanceof HTMLInputElement &&
              event.target.getAttribute("aria-expanded") === "true") event.preventDefault();
          }}
          onSubmit={(event) => { event.preventDefault(); confirm(); }}
        >
          <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3 @min-[28rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem]">
            <Field className="col-span-2 @min-[28rem]:col-span-1">
              <span className="text-sm font-medium">主表</span>
              <div className="flex h-9 min-w-0 items-center rounded-[6px] border border-border bg-muted px-3 text-sm">
                <span className="truncate" title={sourceName}>{sourceName}</span>
              </div>
            </Field>
            <Field>
              <span className="text-sm font-medium">右表</span>
              <Combobox className="h-9" aria-label="右表" value={targetId} onValueChange={selectTable}
                placeholder={targetId ? "右表已失效，请重新选择" : "选择右表"}
                searchPlaceholder="搜索物理表名或业务表名"
                emptyText="没有匹配的右表。"
                menuClassName="w-[min(32rem,calc(100vw-2rem))]"
                options={candidates.map((table) => ({
                  value: table.id, label: table.name,
                  description: table.businessName === table.name ? undefined : table.businessName ?? undefined,
                }))}
              />
            </Field>
            <Field>
              <span className="text-sm font-medium">关联基数</span>
              <Combobox
                searchable={false}
                className="h-9"
                inputClassName="justify-between border border-border"
                aria-label="关联基数（主表 : 右表）"
                value={cardinality}
                options={cardinalityOptions}
                onValueChange={(value) => setCardinality(value as TableRelationshipCardinality)}
              />
            </Field>
          </div>
          {target && (
            <div className="grid gap-2">
              <h3 className="text-sm font-medium">关联条件</h3>
              {!columns && <p role="status" className="text-sm text-muted-foreground">正在加载右表字段…</p>}
              {columns?.error && (
                <div className="flex items-center gap-2">
                  <p role="alert" className="text-sm text-destructive">{columns.error}</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => { setColumns(null); setAttempt((current) => current + 1); }}>重试</Button>
                </div>
              )}
              {columns && !columns.error && !canAddCondition && <p className="text-sm text-muted-foreground">两张表均没有可比较的字段。</p>}
              {columns && !columns.error && canAddCondition && rows.map((row, index) => {
                const fieldComparison = row.kind === "FIELD";
                const partitionComparison = row.kind === "PARTITION";
                const leftSourceFields = partitionComparison ? sourceFields.filter(partition) : sourceFields;
                const leftTargetFields = fieldComparison ? [] : partitionComparison ? targetFields.filter(partition) : targetFields;
                const leftFields = [...leftSourceFields, ...leftTargetFields];
                const leftId = fieldComparison ? row.sourceColumnId : row.columnId;
                const leftGroups = fieldComparison ? undefined : [
                  { label: "主表字段", options: leftSourceFields.map((column) => ({ ...columnOption(column), description: `${column.dataType} · 主表` })) },
                  { label: "右表字段", options: leftTargetFields.map((column) => ({ ...columnOption(column), description: `${column.dataType} · 右表` })) },
                ];
                const leftOptions = leftGroups ? leftGroups.flatMap((group) => group.options) : leftSourceFields.map(columnOption);
                const leftType = leftFields.find((field) => field.id === leftId)?.normalizedType;
                const matchingFields = targetFields.filter((field) => !leftType || field.normalizedType === leftType);
                const label = `条件 ${index + 1}`;
                return (
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5" key={row.id}>
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <Combobox searchable={false} className="h-9 w-24" inputClassName="justify-between border border-border"
                        aria-label={`${label} 类型`} value={row.kind}
                        options={relationKinds.map((option) => ({
                          ...option, disabled: option.value === "PARTITION" && !hasPartition,
                        }))}
                        onValueChange={(kind) => updateRow(row.id, emptyRow(row.id, kind as Row["kind"]))} />
                      <div className="grid min-w-0 flex-1 basis-80 grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)] items-center gap-1.5">
                        <Combobox className="h-9 min-w-0" aria-label={fieldComparison ? `${label} 主表字段` : `${label} 筛选字段`}
                          value={leftId} placeholder={fieldComparison ? "主表字段" : partitionComparison ? "分区字段" : "筛选字段"}
                          options={leftOptions} groups={leftGroups} menuClassName="w-[min(18rem,calc(100vw-2rem))]"
                          onValueChange={(id) => {
                            const type = leftFields.find((field) => field.id === id)?.normalizedType;
                            const operator = canCompare(row.operator, type, row.kind) ? row.operator : "EQ";
                            const rightStillMatches = targetFields.some((field) => field.id === row.targetColumnId && field.normalizedType === type);
                            updateRow(row.id, fieldComparison
                              ? { sourceColumnId: id, operator, targetColumnId: rightStillMatches ? row.targetColumnId : "" }
                              : { columnId: id, operator });
                          }} />
                        <Combobox searchable={false} className="h-9" inputClassName="justify-between border border-border"
                          aria-label={`${label} 运算符`} value={row.operator}
                          options={Object.entries(operators).filter(([operator]) => canCompare(operator as TableRelationshipOperator, leftType, row.kind))
                            .map(([value, label]) => ({ value, label }))}
                          onValueChange={(operator) => updateRow(row.id, { operator: operator as TableRelationshipOperator })} />
                        {fieldComparison ? (
                          <Combobox className="h-9 min-w-0" aria-label={`${label} 右表字段`} placeholder="右表字段"
                            options={matchingFields.map(columnOption)} menuClassName="w-[min(18rem,calc(100vw-2rem))]"
                            value={row.targetColumnId} onValueChange={(id) => {
                              const type = targetFields.find((field) => field.id === id)?.normalizedType;
                              updateRow(row.id, { targetColumnId: id, operator: canCompare(row.operator, type, row.kind) ? row.operator : "EQ" });
                            }} />
                        ) : partitionComparison ? (
                          <Combobox searchable={false} className="h-9 min-w-0" inputClassName="justify-between border border-border"
                            aria-label={`${label} 分区取值`} options={extrema} value={row.aggregate}
                            onValueChange={(aggregate) => updateRow(row.id, { aggregate: aggregate as Row["aggregate"] })} />
                        ) : (
                          <Input className="min-w-0" aria-label={`${label} 固定值`} placeholder="输入固定值" value={row.literal}
                            onChange={(event) => updateRow(row.id, { literal: event.target.value })} />
                        )}
                      </div>
                    </div>
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={`移除条件 ${index + 1}`} disabled={rows.length === 1}
                      onClick={() => { setError(""); setRows((current) => current.filter((item) => item.id !== row.id)); }}>
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                );
              })}
              {columns && !columns.error && canAddCondition && (
                <Button type="button" size="sm" variant="outline" className="justify-self-start" onClick={() => {
                  const row = emptyRow(nextRow.current++);
                  setError("");
                  setRows((current) => [...current, row]);
                }}>
                  <Plus className="size-4" />添加条件
                </Button>
              )}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="flex-wrap">
            {initial && <Button type="button" variant="ghost" onClick={onRemove} className="mr-auto text-destructive">移除关联</Button>}
            <DialogClose asChild><Button type="button" variant="outline">取消</Button></DialogClose>
            <Button type="submit" disabled={!target || !columns || Boolean(columns.error) || !canAddCondition}>确认关联</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
