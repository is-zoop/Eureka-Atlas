"use client";

import Link from "next/link";
import { hasPermission, type AssetObjectType } from "@flarex/types";
import { useAuth } from "@/lib/auth";
import { Suspense, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsUpDown, Play, RotateCcw, Search, TableProperties } from "lucide-react";
import { StatusBadge } from "@/components/common/status-badge";
import { FloatingAlert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { SemanticPackageDialog } from "@/components/semantic/semantic-package-dialog";
import { Table, TableCell, TableHead } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatStorage } from "@/lib/storage";
import { api } from "@/lib/api";
import { useListView } from "@/lib/use-list-view";

type AssetTable = { id: string; name: string; type: AssetObjectType; comment?: string; businessName: string | null; businessDescription: string | null; space: string; source: string; columnCount: number; storageBytes: string | null; updatedAt: string; lastUpdatedBy: string | null; governanceStatus: "UNGOVERNED" | "DRAFT" | "COMPLETED"; hasPackage: boolean };
type TableResponse = { items: AssetTable[]; total: number; page: number; pageSize: number; totalPages: number; filters: { spaces: string[]; sources: Array<{id:string;name:string}>; types: AssetObjectType[] } };
const objectTypeLabels: Record<AssetObjectType, string> = { TABLE: "物理表", VIEW: "视图表" };
const columns = [
  { field: "name", label: "表名称", width: "", firstSort: "asc" },
  { field: "businessDescription", label: "业务描述", width: "w-[14%]", firstSort: "asc" },
  { field: "governanceStatus", label: "治理状态", width: "w-[92px]", firstSort: "asc" },
  { field: "space", label: "数据空间", width: "w-[10%]", firstSort: "asc" },
  { field: "type", label: "对象类型", width: "w-[100px]", firstSort: "asc" },
  { field: "columnCount", label: "字段数量", width: "w-[86px]", firstSort: "desc" },
  { field: "storageBytes", label: "存储用量", width: "w-[108px]", firstSort: "desc" },
  { field: "updatedAt", label: "更新时间", width: "w-[164px]", firstSort: "desc" },
  { field: "lastUpdatedBy", label: "最近更新人", width: "w-[104px]", firstSort: "asc" },
] as const;
export default function TablesPage() { return <Suspense fallback={<main className="p-4 text-sm text-slate-500">正在加载数据资产…</main>}><TablesPageContent /></Suspense>; }

function TablesPageContent() {
  const { user } = useAuth();
  const canEdit = hasPermission(user?.role_code, "governance.write");
  const pathname = usePathname();
  const { search, setSearch, query: queryString, params, field: filterField, setField: setFilterField, update, reset, canReset } = useListView("assets");
  const space = params.get("space") ?? ""; const sourceId = params.get("sourceId") ?? ""; const type = params.get("type") ?? ""; const governanceStatus = params.get("governanceStatus") ?? "";
  const sortBy = params.get("sortBy");
  const sortDirection = params.get("sortDirection") === "desc" ? "desc" : "asc";
  const [data, setData] = useState<TableResponse | null>(null); const [error, setError] = useState("");
  useEffect(() => { let cancelled = false; void api<TableResponse>(`/metadata/tables${queryString ? `?${queryString}` : ""}`).then((result) => { if (!cancelled) setData(result); }).catch((cause: Error) => !cancelled && setError(cause.message)); return () => { cancelled = true; }; }, [queryString]);
  const pages = useMemo(() => { const total = data?.totalPages ?? 1; const start = Math.max(1, Math.min((data?.page ?? 1) - 2, total - 4)); return Array.from({ length: Math.min(total, 5) }, (_, index) => start + index); }, [data]);
  const filterOptions = filterField === "space"
    ? [{ value: "", label: "全部数据空间" }, ...(data?.filters.spaces ?? []).map((item) => ({ value: item, label: item }))]
    : filterField === "sourceId"
      ? [{ value: "", label: "全部数据源" }, ...(data?.filters.sources ?? []).map((item) => ({ value: item.id, label: item.name }))]
      : filterField === "type"
        ? [{ value: "", label: "全部类型" }, ...(data?.filters.types ?? []).map((item) => ({ value: item, label: objectTypeLabels[item] }))]
        : [{ value: "", label: "全部治理状态" }, { value: "UNGOVERNED", label: "未治理" }, { value: "DRAFT", label: "草稿" }, { value: "COMPLETED", label: "已治理" }];
  const filterValue = filterField === "space" ? space : filterField === "sourceId" ? sourceId : filterField === "type" ? type : governanceStatus;
  return <main className="flex h-[calc(100dvh-32px)] min-h-0 flex-col overflow-hidden">
    {error && <FloatingAlert type="error">{error}</FloatingAlert>}
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border border-[var(--ea-border-default)] bg-white">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--ea-border-subtle)] bg-white px-4 py-2.5">
        <InputGroup className="h-8 w-[310px]">
          <InputGroupInput value={search} onChange={(event) => setSearch(event.target.value)} className="h-full pl-9 pr-16 text-sm" placeholder="搜索表名、业务名称、注释或业务描述" />
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupAddon align="inline-end"><InputGroupText>{data ? `${data.total} 条` : "…"}</InputGroupText></InputGroupAddon>
        </InputGroup>
        <div className="grid h-8 w-[272px] grid-cols-[3fr_5fr] rounded-[6px] border border-[var(--ea-border-default)] bg-white transition-[border-color,box-shadow] hover:border-[var(--ea-border-strong)] focus-within:border-[var(--ea-primary)] focus-within:ring-[3px] focus-within:ring-[var(--ea-focus-ring)]">
          <Combobox className="h-[30px]" inputClassName="rounded-r-none border-0 border-r border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)] py-1 text-sm leading-5 shadow-none hover:border-r hover:border-[var(--ea-border-default)] focus-visible:border-r focus-visible:border-[var(--ea-border-default)] focus-visible:ring-0" value={filterField} onValueChange={setFilterField} placeholder="筛选字段" options={[{ value: "space", label: "数据空间" }, {value:"sourceId",label:"数据源"}, { value: "type", label: "对象类型" }, { value: "governanceStatus", label: "治理状态" }]} />
          <Combobox className="h-[30px]" inputClassName="rounded-l-none border-0 py-1 text-sm leading-5 shadow-none hover:border-0 focus-visible:border-0 focus-visible:ring-0" value={filterValue} onValueChange={(value) => update({ [filterField]: value })} placeholder="选择筛选条件" options={filterOptions} />
        </div>
        <Button variant="outline" size="sm" className="h-8 px-3 text-xs text-[var(--ea-ink-muted)]" disabled={!canReset} onClick={reset}><RotateCcw className="h-3.5 w-3.5" />重置筛选</Button>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <TooltipProvider delayDuration={300}>
        <Table freezeLastColumn containerClassName="rounded-none border-0" className="min-w-[1340px] table-fixed">
          <colgroup>
            {columns.map(({ field, width }) => <col key={field} className={width} />)}
            <col className="w-[156px]" />
          </colgroup>
          <thead>
            <tr>
              {columns.map(({ field, label, firstSort }) => {
                const active = sortBy === field;
                const SortIcon = active ? sortDirection === "asc" ? ChevronUp : ChevronDown : ChevronsUpDown;
                const nextDirection = active ? sortDirection === "asc" ? "desc" : "asc" : firstSort;
                return <TableHead key={field} className="whitespace-nowrap" aria-sort={active ? sortDirection === "asc" ? "ascending" : "descending" : undefined}>
                  <Button type="button" variant="ghost" size="xs" className="gap-0.5 px-0" onClick={() => update({ sortBy: field, sortDirection: nextDirection })}>
                    {label}<SortIcon className="size-2.5" aria-hidden="true" />
                  </Button>
                </TableHead>;
              })}
              <TableHead className="sticky right-0 z-30 whitespace-nowrap shadow-[-6px_0_10px_-8px_rgba(16,32,56,0.18)]">操作</TableHead>
            </tr>
          </thead>
          <tbody>
            {!data ? (
              <tr><TableCell colSpan={columns.length + 1} className="py-12 text-center text-[var(--ea-ink-muted)]">正在加载数据资产…</TableCell></tr>
            ) : data.items.length === 0 ? (
              <tr><TableCell colSpan={columns.length + 1} className="py-12 text-center text-[var(--ea-ink-muted)]"><TableProperties className="mx-auto mb-2 h-6 w-6" />没有符合当前筛选条件的数据表</TableCell></tr>
            ) : data.items.map((item) => {
              const updatedAt = new Date(item.updatedAt).toLocaleString();
              return (
                <tr key={item.id} className="group">
                  <TableCell>
                    <Link href={`/assets/tables/${item.id}?returnTo=${encodeURIComponent(`${pathname}${queryString ? `?${queryString}` : ""}`)}`} title={item.name} className="block truncate text-sm font-medium leading-snug text-[var(--ea-ink-primary)] hover:text-[var(--ea-primary)] hover:underline">{item.name}</Link>
                    <div title={item.businessName || item.comment || "无注释"} className="truncate whitespace-nowrap text-xs leading-snug text-[var(--ea-ink-subtle)]">{item.businessName || item.comment || "无注释"}</div>
                  </TableCell>
                  <TableCell>{item.businessDescription ? <Tooltip><TooltipTrigger asChild><span tabIndex={0} className="block w-full truncate whitespace-nowrap">{item.businessDescription}</span></TooltipTrigger><TooltipContent className="max-w-[min(32rem,calc(100vw-2rem))] whitespace-pre-wrap break-words">{item.businessDescription}</TooltipContent></Tooltip> : <span className="text-[var(--ea-ink-subtle)]">—</span>}</TableCell>
                  <TableCell className="whitespace-nowrap"><StatusBadge status={item.governanceStatus} /></TableCell>
                  <TableCell><span title={item.space} className="inline-block max-w-full truncate whitespace-nowrap rounded-[4px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-1.5 py-0.5 text-sm text-[var(--ea-ink-secondary)]">{item.space}</span></TableCell>
                  <TableCell><span className="block truncate whitespace-nowrap">{objectTypeLabels[item.type]}</span></TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">{item.columnCount}</TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {item.storageBytes ? <span title={`${item.storageBytes} 字节`}>{formatStorage(item.storageBytes)}</span> : <span className="text-[var(--ea-ink-subtle)]" title="暂无存储用量">—</span>}
                  </TableCell>
                  <TableCell><time dateTime={item.updatedAt} title={updatedAt} className="block truncate whitespace-nowrap tabular-nums text-[var(--ea-ink-muted)]">{updatedAt}</time></TableCell>
                  <TableCell><span title={item.lastUpdatedBy ?? undefined} className="block truncate whitespace-nowrap">{item.lastUpdatedBy || "—"}</span></TableCell>
                  <TableCell className="whitespace-nowrap"><div className="flex gap-2">{canEdit && <Button asChild size="sm" className="h-7 rounded-[6px] px-2.5 text-xs"><Link href={`/governance/tables/${item.id}?returnTo=${encodeURIComponent(`${pathname}${queryString ? `?${queryString}` : ""}`)}`}><Play className="h-3.5 w-3.5" />开始治理</Link></Button>}{item.hasPackage && <SemanticPackageDialog tableId={item.id} label="查看 Package" iconOnly />}</div></TableCell>
                </tr>
              );
            })}
          </tbody>
        </Table>
        </TooltipProvider>
      </div>
      {data && data.total > 0 && <footer className="flex shrink-0 flex-col gap-2 border-t border-[var(--ea-border-subtle)] bg-[#fafbfd] px-4 py-2 sm:flex-row sm:items-center sm:justify-between"><span className="text-xs tabular-nums text-[var(--ea-ink-muted)]">共 {data.total} 张表 · 第 {data.page} / {data.totalPages} 页</span><div className="flex gap-1"><Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" disabled={data.page <= 1} onClick={() => update({ page: String(data.page - 1) }, false)}><ChevronLeft className="h-3.5 w-3.5" />上一页</Button>{pages.map((page) => <Button key={page} variant={page === data.page ? "default" : "outline"} size="sm" className="h-7 min-w-7 px-2 text-xs tabular-nums" onClick={() => update({ page: String(page) }, false)}>{page}</Button>)}<Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" disabled={data.page >= data.totalPages} onClick={() => update({ page: String(data.page + 1) }, false)}>下一页<ChevronRight className="h-3.5 w-3.5" /></Button></div></footer>}
    </div>
  </main>;
}
