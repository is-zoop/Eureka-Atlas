import Link from "next/link";
import { Fragment, useState, type ReactNode } from "react";
import type { DashboardSpace, DashboardTables } from "@flarex/types";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, ChevronUp, Search, X } from "lucide-react";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Table, TableCell, TableHead } from "@/components/ui/table";
import { formatStorage } from "@/lib/storage";
import { RequestError, Switcher, useDashboardQuery } from "./controls";
import { StorageTrend } from "./storage-trend";
import { assetCounts, count, percent, statuses, summarize, type Detail, type Drill, type Scope } from "./summary";

type Props = { spaces: DashboardSpace[]; allSpaces: DashboardSpace[]; scope: Scope; drill: Drill; detail: Detail; allBytes: bigint | null };
type Sort = { key: string; desc: boolean };
type Column = [string, string];

function Head({ columns, sort, change }: { columns: Column[]; sort: Sort; change: (s: Sort) => void }) {
  return <thead><tr>{columns.map(([key, title], index) => {
    const active = sort.key === key;
    const Icon = !active ? ChevronsUpDown : sort.desc ? ChevronDown : ChevronUp;
    return <TableHead key={key} className={index ? "text-right" : ""} aria-sort={active ? sort.desc ? "descending" : "ascending" : undefined}>
      <Button variant="ghost" size="xs" className="gap-0.5 px-0"
        onClick={() => change({ key, desc: active ? !sort.desc : !["name", "source", "space", "type"].includes(key) })}>
        {title}<Icon className="size-2.5" />
      </Button>
    </TableHead>;
  })}</tr></thead>;
}

function Title({ scope, drill, detail, total, children }: Props & { total?: number; children?: ReactNode }) {
  const selected = detail.table;
  return <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-3">
    <CardTitle className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
      {detail.mode === "spaces" ? "数据空间明细" : "表资产明细"}
      <span className="text-xs text-[var(--ea-ink-muted)]">{total !== undefined && count(total)}</span>
      {selected && <Button size="xs" variant="secondary" className="max-w-full" onClick={() => drill(scope, { mode: "assets" })}>
        <span className="truncate">{selected.name}</span><X className="size-3" aria-label="清除选择" />
      </Button>}
    </CardTitle>
    <div className="flex flex-wrap items-center gap-2">
      {children}
      {!scope.spaceId && <Switcher label="明细层级" value={detail.mode} onChange={mode => drill(scope, { mode })}
        options={[["spaces", "数据空间"], ["assets", "表资产"]]} />}
    </div>
  </div>;
}

const tableStyle = "whitespace-nowrap [&_td]:text-right [&_td:first-child]:text-left [&_td]:px-2.5 [&_th]:px-2.5 [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4";
const detailCard = "flex h-[26rem] min-h-0 min-w-0 flex-col overflow-hidden min-[800px]:h-auto min-[800px]:flex-1";
const tableContainer = "h-auto min-h-0 flex-1 rounded-none border-0 border-t";

export function SpaceDetails(props: Props) {
  const { spaces, scope, drill, allSpaces } = props;
  const [sort, setSort] = useState<Sort>({ key: "bytes", desc: true });
  const columns: Column[] = [["name", "数据空间"]];
  if (!scope.sourceId) columns.push(["source", "数据源"]);
  columns.push(["total", "资产数"], ["done", "已治理"], ["draft", "草稿"], ["raw", "未治理"], ["coverage", "治理率"],
    ["dimensions", "维度数"], ["metrics", "指标数"], ["bytes", "已统计存储"], ["missing", "未统计表"]);
  const rows = spaces.map(space => ({
    ...summarize([space]), id: space.id, name: space.name, source: space.sourceName, sourceId: space.sourceId,
  }));
  rows.sort((a, b) => {
    const key = sort.key as keyof typeof a;
    const x = a[key], y = b[key];
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    const order = typeof x === "string" ? x.localeCompare(String(y), "zh-CN") : x === y ? 0 : x < y ? -1 : 1;
    return sort.desc ? -order : order;
  });
  return <Card className={detailCard}>
    <Title {...props} total={rows.length} />
    <Table className={tableStyle} containerClassName={tableContainer}>
      <Head columns={columns} sort={sort} change={setSort} />
      <tbody>{rows.map(row => {
        const next = { sourceId: row.sourceId, spaceId: row.id };
        const subset = (n: number, filter: string) => n ? <Button size="xs" variant="link" className="px-0 text-sm"
          onClick={() => drill(next, { mode: "assets", filter })}>{count(n)}</Button> : "0";
        return <tr key={row.id} className="cursor-pointer" onClick={e => { if (e.currentTarget.contains(e.target as Node) && !(e.target as HTMLElement).closest("button")) drill(next); }}>
          <TableCell><Button size="xs" className="h-7 px-0 text-sm" variant="link" onClick={() => drill(next)}>{row.name}<ChevronRight className="size-3" /></Button></TableCell>
          {!scope.sourceId && <TableCell><Button size="xs" variant="ghost" className="px-0 text-sm" onClick={() => drill({ sourceId: row.sourceId })}>{row.source}</Button></TableCell>}
          <TableCell>{count(row.total)}</TableCell>
          <TableCell>{subset(row.done, "COMPLETED")}</TableCell><TableCell>{subset(row.draft, "DRAFT")}</TableCell>
          <TableCell>{subset(row.raw, "UNGOVERNED")}</TableCell><TableCell>{percent(row.done, row.total)}</TableCell>
          <TableCell>{row.dimensions}</TableCell><TableCell>{row.metrics}</TableCell>
          <TableCell><StorageTrend scope={next} spaces={allSpaces} bytes={row.bytes} label={row.name} className="text-sm" /></TableCell>
          <TableCell>{subset(row.missing, "missing")}</TableCell>
        </tr>;
      })}</tbody>
    </Table>
  </Card>;
}

const statusOptions = [
  { value: "", label: "全部状态" }, { value: "pending", label: "待治理" },
  ...statuses.map(([value, label]) => ({ value, label })),
  { value: "missing", label: "用量未统计" },
];
const typeOptions = [{ value: "", label: "全部类型" }, { value: "TABLE", label: "物理表" }, { value: "VIEW", label: "视图表" }];

export function AssetDetails(props: Props) {
  const { spaces, scope, detail, drill, allBytes } = props;
  const [sort, setSort] = useState<Sort>({ key: "storageBytes", desc: true });
  const [filter, setFilter] = useState(detail.filter ?? "");
  const [type, setType] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(detail.table?.id);
  const params = new URLSearchParams({ sort: sort.key, direction: sort.desc ? "desc" : "asc", page: String(page) });
  for (const [key, value] of Object.entries({ ...scope, type, filter, q: query.trim(), tableId: detail.table?.id })) {
    if (value) params.set(key, value);
  }
  const { data, error } = useDashboardQuery<DashboardTables>("/metadata/dashboard/tables?" + params, attempt);
  const columns: Column[] = [["name", "资产名称"], ["governanceStatus", "治理状态"]];
  if (!scope.spaceId) columns.push(["space", "数据空间"]);
  columns.push(["type", "对象类型"], ["dimensions", "维度数"], ["metrics", "指标数"], ["storageBytes", "存储用量"], ["updatedAt", "更新时间"]);
  const physicalOnly = filter === "missing" || filter === "others";
  const options = filter === "others" ? [...statusOptions, { value: "others", label: "其他物理表" }] : statusOptions;
  return <Card className={detailCard}>
    <Title {...props} total={data?.total}>
      {!detail.table && <>
        <InputGroup className="h-8 w-40">
          <InputGroupInput aria-label="搜索表名" className="h-full pl-9 text-sm" placeholder="搜索表名" value={query}
            onChange={e => { setPage(1); setQuery(e.target.value); }} />
          <InputGroupAddon><Search /></InputGroupAddon>
        </InputGroup>
        <Combobox aria-label="明细范围" searchable={false} value={filter} className="h-8 w-32" inputClassName="border border-border"
          options={options} onValueChange={v => { setFilter(v); setPage(1); if (v === "missing") setType(""); }} />
        <Combobox aria-label="对象类型" searchable={false} className="h-8 w-28" inputClassName="border border-border" options={typeOptions}
          value={physicalOnly ? "TABLE" : type} onValueChange={v => { if (physicalOnly) setFilter(""); setType(v); setPage(1); }} />
      </>}
    </Title>
    {error ? <RequestError message={error} retry={() => setAttempt(attempt + 1)} /> :
      <Table className={tableStyle} containerClassName={tableContainer}>
        <Head columns={columns} sort={sort} change={s => { setSort(s); setPage(1); }} />
        <tbody>
          {!data?.items.length && <tr><TableCell className="py-10 !text-center" colSpan={columns.length}>
            {data ? "没有符合条件的资产" : "正在加载表资产…"}
            {data && <Button variant="link" size="xs" onClick={() => drill(scope, { mode: "assets" })}>清除筛选</Button>}
          </TableCell></tr>}
          {data?.items.map(item => {
            const space = spaces.find(s => s.id === item.spaceId);
            const expanded = open === item.id;
            const bytes = item.storageBytes === null ? null : BigInt(item.storageBytes);
            const toggle = () => setOpen(expanded ? undefined : item.id);
            return <Fragment key={item.id}>
              <tr className="cursor-pointer" onClick={e => { if (e.currentTarget.contains(e.target as Node) && !(e.target as HTMLElement).closest("button")) toggle(); }}>
                <TableCell><Button variant="link" size="xs" className="h-auto max-w-80 px-0 py-1 text-left text-sm whitespace-normal wrap-anywhere" aria-expanded={expanded} onClick={toggle}>
                  {expanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}{item.name}
                </Button></TableCell>
                <TableCell><StatusBadge status={item.governanceStatus} label={item.governanceStatus === "COMPLETED" ? "已治理" : undefined} /></TableCell>
                {!scope.spaceId && <TableCell>{space && <Button variant="link" size="xs" className="px-0 text-sm"
                  onClick={() => drill({ sourceId: space.sourceId, spaceId: space.id })}>{space.name}</Button>}</TableCell>}
                <TableCell>{item.type === "TABLE" ? "物理表" : "视图表"}</TableCell>
                <TableCell>{item.dimensions}</TableCell><TableCell>{item.metrics}</TableCell>
                <TableCell>{item.type === "VIEW" ? "—" : space
                  ? <StorageTrend scope={{ sourceId: space.sourceId, spaceId: space.id }} spaces={props.allSpaces}
                    table={{ id: item.id, name: item.name }} bytes={bytes} label={item.name} className="text-sm" />
                  : formatStorage(bytes)}</TableCell>
                <TableCell><time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleString("zh-CN")}</time></TableCell>
              </tr>
              {expanded && <tr><TableCell colSpan={columns.length} className="bg-[var(--ea-accent-soft)]">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 py-1 text-xs">
                  {space && <span>{space.sourceName} / {space.name}</span>}
                  {bytes !== null ? <>
                    <span>{bytes.toLocaleString()} B</span>
                    {space && <span>占所在空间 {percent(bytes, assetCounts([space]).bytes)}</span>}
                    <span>占全部已统计存储 {percent(bytes, allBytes)}</span>
                  </> : item.type === "VIEW" ? "视图表不计入存储" : "存储用量未知"}
                  <Button asChild size="xs" variant="link"><Link href={`/assets/tables/${item.id}`}>查看资产详情<ChevronRight className="size-3" /></Link></Button>
                </div>
              </TableCell></tr>}
            </Fragment>;
          })}
        </tbody>
      </Table>}
    {data && <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs text-[var(--ea-ink-muted)]">
      <span>共 {count(data.total)} 张{data.storageBytes !== null && " · 已统计存储 " + formatStorage(data.storageBytes)}</span>
      {/* Keep the pager clear of the Next.js development indicator. */}
      <div className={process.env.NODE_ENV === "development" ? "flex items-center gap-2 pr-10" : "flex items-center gap-2"}>
        <Button variant="outline" size="icon-xs" aria-label="上一页" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}><ChevronLeft className="size-3" /></Button>
        {data.page} / {data.pages}
        <Button variant="outline" size="icon-xs" aria-label="下一页" disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}><ChevronRight className="size-3" /></Button>
      </div>
    </footer>}
  </Card>;
}
