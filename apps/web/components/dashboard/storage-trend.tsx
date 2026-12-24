import { useState } from "react";
import { ChartLine } from "lucide-react";
import type { DashboardSpace, StorageTrendPoint } from "@flarex/types";
import { QueryChart } from "@/components/ask/query-chart";
import { chartColors } from "@/components/ask/chart-data";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatStorage } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { RequestError, Switcher, useDashboardQuery } from "./controls";
import type { Scope } from "./summary";

const formatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 });

function series(samples: StorageTrendPoint[], singleTable: boolean) {
  const byDay = new Map(samples.map(sample => [sample.day, sample]));
  const first = samples[0], last = samples.at(-1);
  const points = [];
  const largest = Math.max(0, ...samples.map(sample => Number(sample.storageBytes ?? 0)));
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
  const power = largest ? Math.min(units.length - 1, Math.floor(Math.log2(largest) / 10)) : 0;
  const lastDay = Date.parse(last?.day ?? "");
  for (const day = new Date(first?.day ?? ""); day.getTime() <= lastDay; day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    const sample = byDay.get(date);
    const exact = sample?.storageBytes ?? null;
    const complete = !!sample && sample.capturedSpaces === sample.spaces && sample.knownTables === sample.physicalTables;
    const value = exact === null ? null : Number(exact) / 1024 ** power;
    const detail = !sample ? "无快照" : singleTable ? formatStorage(exact)
      : `空间 ${sample.capturedSpaces}/${sample.spaces} · 物理表 ${sample.knownTables}/${sample.physicalTables}`;
    const display = value === null ? "—" : formatter.format(value);
    points.push({
      label: date,
      detail,
      values: singleTable ? [value] : complete ? [value, null] : [null, value],
      raw: singleTable ? [display] : complete ? [display, "—"] : ["—", display],
    });
  }
  return { points, unit: units[power], names: singleTable ? ["表存储用量"] : ["完整采集", "部分采集"] };
}

type TableOption = { id: string; name: string };
type TrendProps = { scope: Scope; spaces: DashboardSpace[]; table?: TableOption };
const allOption = { value: "", label: "全部" };

export function StorageTrend({ bytes, label, className, ...props }: TrendProps & {
  bytes: bigint | null;
  label: string;
  className?: string;
}) {
  const value = formatStorage(bytes);
  return <Dialog>
    <DialogTrigger asChild>
      <Button type="button" variant="link" size="xs"
        className={cn("h-auto gap-1 px-0 text-inherit tabular-nums hover:text-[var(--ea-primary)]", bytes === null && "text-[var(--ea-ink-muted)]", className)}
        aria-label={label + "存储趋势，" + value} title={"查看" + label + "存储趋势"}>
        {value}<ChartLine className="size-3 text-[var(--ea-primary)]" aria-hidden="true" />
      </Button>
    </DialogTrigger>
    <DialogContent className="shadcn-scrollbar max-h-[85dvh] max-w-4xl overflow-auto">
      <DialogHeader>
        <DialogTitle>存储趋势</DialogTitle>
        <DialogDescription>按北京时间展示每日快照。缺失日期会断开，部分采集会单独标记。</DialogDescription>
      </DialogHeader>
      <TrendBody {...props} />
    </DialogContent>
  </Dialog>;
}

function TablePicker({ spaceId, table, onChange }: { spaceId: string; table?: TableOption; onChange: (table?: TableOption) => void }) {
  const [attempt, setAttempt] = useState(0);
  const params = new URLSearchParams({ spaceId });
  const { data, error } = useDashboardQuery<TableOption[]>("/metadata/dashboard/storage-tables?" + params, attempt);
  if (error) return <RequestError message={error} retry={() => setAttempt(value => value + 1)} />;
  const options = data ?? (table ? [table] : []);
  return <Combobox aria-label="趋势物理表" value={table?.id ?? ""}
    options={data || table ? [{ ...allOption, label: "全部物理表" }, ...options.map(({ id, name }) => ({ value: id, label: name }))] : []}
    disabled={!data} className="min-w-0" placeholder="正在加载物理表…"
    searchPlaceholder="搜索物理表" onValueChange={id => onChange(options.find(option => option.id === id))} />;
}

function TrendBody({ scope, spaces, table: initialTable }: TrendProps) {
  const [selection, setSelection] = useState<Scope & { table?: TableOption }>({ ...scope, table: initialTable });
  const { sourceId, spaceId, table } = selection;
  const sources = new Map(spaces.map(space => [space.sourceId, space.sourceName]));
  const [days, setDays] = useState("30");
  const [attempt, setAttempt] = useState(0);
  const params = new URLSearchParams({ days });
  if (sourceId) params.set("sourceId", sourceId);
  if (spaceId) params.set("spaceId", spaceId);
  if (table) params.set("tableId", table.id);
  const { data, error } = useDashboardQuery<StorageTrendPoint[]>("/metadata/dashboard/storage-trend?" + params, attempt);
  const chart = series(data ?? [], Boolean(table));
  const latest = data?.at(-1);
  return <>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <Combobox searchable={false} aria-label="趋势数据源" value={sourceId ?? ""}
        options={[{ ...allOption, label: "全部数据源" }, ...Array.from(sources, ([value, label]) => ({ value, label }))]}
        onValueChange={id => setSelection(id ? { sourceId: id } : {})} />
      {sourceId && <Combobox searchable={false} aria-label="趋势数据空间" value={spaceId ?? ""}
        options={[{ ...allOption, label: "全部数据空间" }, ...spaces.filter(space => space.sourceId === sourceId)
          .map(space => ({ value: space.id, label: space.name }))]}
        onValueChange={id => setSelection({ sourceId, spaceId: id || undefined })} />}
      {spaceId && <TablePicker key={spaceId} spaceId={spaceId} table={table}
        onChange={option => setSelection({ sourceId, spaceId, table: option })} />}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Switcher label="趋势时间范围" value={days} onChange={setDays} options={[["30", "最近 30 天"], ["90", "最近 90 天"]]} />
      {latest && <span className="text-sm text-[var(--ea-ink-muted)]">
        {latest.day} · {formatStorage(latest.storageBytes)}{!table && ` · ${latest.capturedSpaces}/${latest.spaces} 个空间已采集`}
      </span>}
    </div>
    {error ? <RequestError message={error} retry={() => setAttempt(value => value + 1)} />
      : !chart.points.length || !data?.some(sample => sample.storageBytes !== null)
        ? <div className="grid min-h-40 place-items-center text-sm text-[var(--ea-ink-muted)]" role="status">
          {!data ? "正在加载存储快照…" : data.length ? "所选日期内暂无可用存储用量。" : "暂无存储快照。手动或定时同步成功后即可查看。"}
        </div>
        : <>
          <div className="shadcn-scrollbar min-w-0 overflow-x-auto">
            <QueryChart data={chart} spec={{ type: "line", title: "每日存储趋势", query_id: "", x_column: 0, y_columns: table ? [1] : [1, 2] }} />
          </div>
          <div className="flex flex-wrap justify-center gap-4 text-xs text-[var(--ea-ink-muted)]">
            {chart.names.map((name, index) => <span key={name} className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ backgroundColor: chartColors[index] }} />{name}
            </span>)}
          </div>
        </>}
  </>;
}
