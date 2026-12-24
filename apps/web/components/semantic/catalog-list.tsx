"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsUpDown, RotateCcw, Search, TableProperties } from "lucide-react";
import { DimensionEditDialog } from "@/components/semantic/dimension-edit-dialog";
import { MetricEditDialog } from "@/components/semantic/metric-edit-dialog";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Table, TableCell, TableHead } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { useListView } from "@/lib/use-list-view";

type Item = {
  id: string;
  name: string;
  description: string;
  aliases: string[];
  sourceCount: number;
  type?: "ATOMIC" | "DERIVED" | "MIXED";
  unit?: string | null;
  editStatus: "EDITED" | "UNEDITED";
  editedByName?: string | null;
  editedAt?: string | null;
};
type Response = {
  items: Item[];
  total: number;
  page: number;
  totalPages: number;
  filters: { types?: string[]; maintainers?: string[] };
};
type Source = { table: { id: string; name: string; project: string }; field?: string | null; formula?: string | null; comment?: string | null; kind?: "ATOMIC" | "DERIVED"; aggregation?: string | null; unit?: string | null };
const types: Record<string, string> = { ATOMIC: "原子指标", DERIVED: "派生指标", MIXED: "原子 + 派生" };
const status = { EDITED: "已编辑", UNEDITED: "未编辑" } as const;
type SortColumn = {
  field: string;
  label: string;
  width?: string;
  colClassName?: string;
  firstSort: "asc" | "desc";
};
const metricColumns: readonly SortColumn[] = [
  { field: "name", label: "指标名称", width: "18%", firstSort: "asc" },
  { field: "type", label: "类型", width: "9%", firstSort: "asc" },
  { field: "editStatus", label: "状态", width: "8%", firstSort: "asc" },
  { field: "description", label: "指标说明", width: "16%", firstSort: "asc" },
  { field: "aliases", label: "别名", colClassName: "w-[240px]", firstSort: "desc" },
  { field: "unit", label: "单位", width: "7%", firstSort: "asc" },
  { field: "sourceCount", label: "关联表数量", width: "11%", firstSort: "desc" },
  { field: "editedByName", label: "维护人", width: "12%", firstSort: "asc" },
  { field: "editedAt", label: "维护时间", width: "19%", firstSort: "desc" },
];
const dimensionColumns: readonly SortColumn[] = [
  { field: "name", label: "维度名称", width: "22%", firstSort: "asc" },
  { field: "editStatus", label: "状态", width: "10%", firstSort: "asc" },
  { field: "description", label: "维度说明", width: "21%", firstSort: "asc" },
  { field: "aliases", label: "别名", colClassName: "w-[240px]", firstSort: "desc" },
  { field: "sourceCount", label: "关联表数量", width: "12%", firstSort: "desc" },
  { field: "editedByName", label: "维护人", width: "14%", firstSort: "asc" },
  { field: "editedAt", label: "维护时间", width: "21%", firstSort: "desc" },
];

function Sources({ kind, sources }: { kind: "metrics" | "dimensions"; sources: Source[] }) {
  const metric = kind === "metrics";
  if (!sources.length) return <p className="py-2 text-sm text-slate-500">暂无关联表信息</p>;
  return <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-xs tabular-nums">
    <thead><tr className="border-b border-[#e6ebf2] text-xs text-[var(--ea-ink-subtle)]">
      <th className="px-3 py-1.5 font-normal">关联表</th><th className="px-3 py-1.5 font-normal">Project</th>{metric && <th className="px-3 py-1.5 font-normal">来源类型</th>}<th className="px-3 py-1.5 font-normal">{metric ? "字段 / 计算公式" : "物理字段"}</th>{metric ? <><th className="px-3 py-1.5 font-normal">聚合方式</th><th className="px-3 py-1.5 font-normal">单位</th></> : <th className="px-3 py-1.5 font-normal">字段注释</th>}
    </tr></thead>
    <tbody>{sources.map((source, index) => <tr key={`${source.table.id}-${index}`} className="border-b border-[#edf1f6]/80 last:border-0">
      <td className="px-3 py-2"><Link className="font-medium text-[var(--ea-ink-primary)] hover:text-[var(--ea-primary)] hover:underline" href={`/assets/tables/${source.table.id}?returnTo=${encodeURIComponent("/assets/tables")}`}>{source.table.name}</Link></td>
      <td className="px-3 py-2 text-[var(--ea-ink-muted)]">{source.table.project}</td>
      {metric && <td className="px-3 py-2 text-[var(--ea-ink-muted)]">{source.kind === "DERIVED" ? "计算指标" : "物理字段"}</td>}
      <td className="px-3 py-2"><code className="text-xs text-[var(--ea-ink-secondary)]">{source.formula || source.field || "-"}</code></td>
      {metric ? <><td className="px-3 py-2 text-[var(--ea-ink-muted)]">{source.aggregation || "-"}</td><td className="px-3 py-2 text-[var(--ea-ink-muted)]">{source.unit || "-"}</td></> : <td className="px-3 py-2 text-[var(--ea-ink-muted)]">{source.comment || "-"}</td>}
    </tr>)}</tbody>
  </table></div>;
}

function ExpandedSources({ kind, id }: { kind: "metrics" | "dimensions"; id: string }) {
  const [sources, setSources] = useState<Source[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void api<{ sources: Source[] }>(`/semantic/${kind}/${id}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setSources(result.sources); })
      .catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [kind, id]);
  if (error) return <p className="text-rose-700">{error}</p>;
  if (!sources) return <>正在加载关联表信息…</>;
  return <Sources kind={kind} sources={sources} />;
}

export function CatalogList({ kind }: { kind: "metrics" | "dimensions" }) {
  const metric = kind === "metrics";
  const { search, setSearch, query: qs, params, field, setField, expanded, setExpanded, update, reset, canReset } = useListView(kind);
  const type = params.get("type") ?? "", editStatus = params.get("editStatus") ?? "", maintainer = params.get("maintainer") ?? "";
  const sortBy = params.get("sortBy");
  const sortDirection = params.get("sortDirection") === "desc" ? "desc" : "asc";
  const tableColumns = metric ? metricColumns : dimensionColumns;
  const [data, setData] = useState<Response | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    void api<Response>(`/semantic/${kind}${qs ? `?${qs}` : ""}`)
      .then(value => { if (!cancelled) { setData(value); setError(""); } })
      .catch((cause: Error) => !cancelled && setError(cause.message));
    return () => { cancelled = true; };
  }, [kind, qs]);
  const pages = useMemo(() => {
    const total = data?.totalPages ?? 1, start = Math.max(1, Math.min((data?.page ?? 1) - 2, total - 4));
    return Array.from({ length: Math.min(5, total) }, (_, index) => start + index);
  }, [data]);
  const options = field === "type"
    ? [{ value: "", label: "全部类型" }, ...(data?.filters.types ?? []).map(value => ({ value, label: types[value] ?? value }))]
    : field === "maintainer"
      ? [{ value: "", label: "全部维护人" }, ...(data?.filters.maintainers ?? []).map(value => ({ value, label: value }))]
      : [{ value: "", label: "全部状态" }, { value: "EDITED", label: "已编辑" }, { value: "UNEDITED", label: "未编辑" }];
  const toggle = (id: string) => setExpanded(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const saved = (item: { id: string; description: string; aliases: string[]; editedByName?: string | null; editedAt?: string | null }) => setData(current => {
    if (!current) return current;
    const nextMaintainers = item.editedByName && !(current.filters.maintainers ?? []).includes(item.editedByName)
      ? [...(current.filters.maintainers ?? []), item.editedByName].sort((left, right) => left.localeCompare(right, "zh-CN"))
      : current.filters.maintainers;
    return {
      ...current,
      filters: { ...current.filters, maintainers: nextMaintainers },
      items: current.items.map(value => value.id === item.id
        ? { ...value, description: item.description, aliases: item.aliases, editStatus: "EDITED", editedByName: item.editedByName ?? value.editedByName, editedAt: item.editedAt ?? value.editedAt }
        : value),
    };
  });
  const columns = metric ? 10 : 8;

  return <main className="flex h-[calc(100dvh-32px)] min-h-0 flex-col overflow-hidden">
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border border-[var(--ea-border-default)] bg-white">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--ea-border-subtle)] bg-white px-4 py-2.5">
        <InputGroup className="h-8 w-[310px]">
          <InputGroupInput className="h-full pl-9 pr-16 text-sm" value={search} onChange={event => setSearch(event.target.value)} placeholder={`搜索${metric ? "指标" : "维度"}名称、说明或别名`} />
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupAddon align="inline-end"><InputGroupText>{data ? `${data.total} 条` : "…"}</InputGroupText></InputGroupAddon>
        </InputGroup>
        <div className="grid h-8 w-[272px] grid-cols-[3fr_5fr] rounded-[6px] border border-[var(--ea-border-default)] bg-white transition-[border-color,box-shadow] hover:border-[var(--ea-border-strong)] focus-within:border-[var(--ea-primary)] focus-within:ring-[3px] focus-within:ring-[var(--ea-focus-ring)]">
          <Combobox className="h-[30px]" inputClassName="rounded-r-none border-0 border-r border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)] py-1 text-sm shadow-none hover:border-r hover:border-[var(--ea-border-default)] focus-visible:border-r focus-visible:border-[var(--ea-border-default)] focus-visible:ring-0" value={field} onValueChange={setField} placeholder="筛选字段" options={metric ? [{ value: "type", label: "类型" }, { value: "editStatus", label: "状态" }, { value: "maintainer", label: "维护人" }] : [{ value: "editStatus", label: "状态" }, { value: "maintainer", label: "维护人" }]} />
          <Combobox className="h-[30px]" inputClassName="rounded-l-none border-0 py-1 text-sm shadow-none hover:border-0 focus-visible:border-0 focus-visible:ring-0" value={field === "type" ? type : field === "editStatus" ? editStatus : maintainer} onValueChange={value => update({ [field]: value })} placeholder="选择筛选条件" options={options} />
        </div>
        <Button variant="outline" size="sm" className="h-8 px-3 text-xs text-[var(--ea-ink-muted)]" disabled={!canReset} onClick={reset}><RotateCcw className="h-3.5 w-3.5" />重置筛选</Button>
      </div>
      {error && <p className="mx-5 mt-2 rounded-[6px] border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-sm text-[#b91c1c]">{error}</p>}
      <div className="min-h-0 flex-1 overflow-hidden">
        <TooltipProvider delayDuration={300}>
          <Table freezeLastColumn containerClassName="rounded-none border-0" className={`table-fixed ${metric ? "min-w-[1440px]" : "min-w-[1200px]"}`}>
            {/* Keep 240px for aliases and 96px for actions.
                Share the remaining width instead of putting it all in the description. */}
            <colgroup>
              {tableColumns.map((column) => (
                <col key={column.field} className={column.colClassName} style={column.width ? { width: column.width } : undefined} />
              ))}
              <col className="w-24" />
            </colgroup>
            <thead><tr>
              {tableColumns.map(({ field: sortField, label, firstSort }) => {
                const active = sortBy === sortField;
                const SortIcon = active ? (sortDirection === "asc" ? ChevronUp : ChevronDown) : ChevronsUpDown;
                const nextDirection = active ? (sortDirection === "asc" ? "desc" : "asc") : firstSort;
                return (
                  <TableHead key={sortField} className="whitespace-nowrap" aria-sort={active ? (sortDirection === "asc" ? "ascending" : "descending") : undefined}>
                    <Button type="button" variant="ghost" size="xs" className="gap-0.5 px-0" onClick={() => update({ sortBy: sortField, sortDirection: nextDirection })}>
                      {label}<SortIcon className="size-2.5" aria-hidden="true" />
                    </Button>
                  </TableHead>
                );
              })}
              <TableHead className="sticky right-0 z-30 whitespace-nowrap shadow-[-6px_0_10px_-8px_rgba(16,32,56,0.18)]">操作</TableHead>
            </tr></thead>
            <tbody>
              {data?.items.map(item => <Fragment key={item.id}>
                <tr>
                  <TableCell><Link className="block truncate font-medium text-[var(--ea-ink-primary)] hover:text-[var(--ea-primary)] hover:underline" title={item.name} href={`/semantic/${kind}/${item.id}`}>{item.name}</Link></TableCell>
                  {metric && <TableCell>{types[item.type ?? ""] ?? "-"}</TableCell>}
                  <TableCell>
                    <span className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${
                      item.editStatus === "EDITED"
                        ? "border-[#c2e5d2] bg-[#edf8f2] text-[#146c43]"
                        : "border-[#dce1ea] bg-[#f1f3f7] text-[#5c6678]"
                    }`}>
                      <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
                      {status[item.editStatus]}
                    </span>
                  </TableCell>
                  <TableCell className="truncate" title={item.description}>{item.description || "-"}</TableCell>
                  <TableCell>{item.aliases.length ? <Tooltip>
                    <TooltipTrigger asChild><span tabIndex={0} className="block w-full truncate whitespace-nowrap">{item.aliases.join("、")}</span></TooltipTrigger>
                    <TooltipContent className="max-w-[min(32rem,calc(100vw-2rem))] whitespace-pre-wrap break-words">{item.aliases.join("、")}</TooltipContent>
                  </Tooltip> : <span className="text-[var(--ea-ink-subtle)]">—</span>}</TableCell>
                  {metric && <TableCell>{item.unit || "-"}</TableCell>}
                  <TableCell>
                    <button
                      type="button"
                      aria-label={expanded.has(item.id) ? "收起关联表" : "展开关联表"}
                      aria-expanded={expanded.has(item.id)}
                      onClick={() => toggle(item.id)}
                      className={`inline-flex h-[22px] cursor-pointer items-center gap-1.5 rounded-[4px] border px-2 text-xs font-medium tabular-nums transition-colors ${
                        expanded.has(item.id)
                          ? "border-[var(--ea-primary)] bg-[var(--ea-primary)] text-white hover:bg-[var(--ea-primary-hover)]"
                          : "border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)] text-[var(--ea-ink-secondary)] hover:border-[#b6cef2] hover:bg-[var(--ea-nav-active-bg)] hover:text-[var(--ea-primary)]"
                      }`}
                    >
                      <TableProperties className="h-3 w-3 shrink-0" />
                      <span>{item.sourceCount} 张表</span>
                    </button>
                  </TableCell>
                  <TableCell className="truncate text-[var(--ea-ink-muted)]" title={item.editedByName ?? undefined}>{item.editedByName || "—"}</TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums text-[var(--ea-ink-muted)]">{item.editedAt ? new Date(item.editedAt).toLocaleString() : "—"}</TableCell>
                  <TableCell>{metric ? <MetricEditDialog metricId={item.id} onSaved={saved} /> : <DimensionEditDialog dimensionId={item.id} onSaved={saved} />}</TableCell>
                </tr>
                {expanded.has(item.id) && <tr><TableCell colSpan={columns} className="bg-[#f8fafc] px-6 py-2.5"><ExpandedSources key={`${kind}:${item.id}`} kind={kind} id={item.id} /></TableCell></tr>}
              </Fragment>)}
              {data && !data.items.length && <tr><TableCell colSpan={columns} className="py-12 text-center text-[var(--ea-ink-muted)]">暂无已发布{metric ? "指标" : "维度"}</TableCell></tr>}
            </tbody>
          </Table>
        </TooltipProvider>
      </div>
      {data && data.total > 0 && <footer className="flex shrink-0 items-center justify-between border-t border-[var(--ea-border-subtle)] bg-[#fafbfd] px-4 py-2">
        <span className="text-xs tabular-nums text-[var(--ea-ink-muted)]">共 {data.total} 条 · 第 {data.page} / {data.totalPages} 页</span>
        <div className="flex gap-1">
          <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" disabled={data.page <= 1} onClick={() => update({ page: String(data.page - 1) }, false)}><ChevronLeft className="h-3.5 w-3.5" />上一页</Button>
          {pages.map(page => <Button key={page} size="sm" variant={page === data.page ? "default" : "outline"} className="h-7 min-w-7 px-2 text-xs tabular-nums" onClick={() => update({ page: String(page) }, false)}>{page}</Button>)}
          <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" disabled={data.page >= data.totalPages} onClick={() => update({ page: String(data.page + 1) }, false)}>下一页<ChevronRight className="h-3.5 w-3.5" /></Button>
        </div>
      </footer>}
    </div>
  </main>;
}
