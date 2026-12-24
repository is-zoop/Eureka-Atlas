import { useState } from "react";
import { ChevronRight, HardDrive } from "lucide-react";
import type { DashboardSpace } from "@flarex/types";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatStorage } from "@/lib/storage";
import { chartColors } from "@/components/ask/chart-data";
import { Hint, Switcher } from "./controls";
import { StorageTrend } from "./storage-trend";
import { compareBytes, count, percent, statuses, assetCounts, type Drill, type Scope, type Summary } from "./summary";

type Props = { spaces: DashboardSpace[]; scope: Scope; summary: Summary; drill: Drill };
const chartCard = "flex h-[276px] min-w-0 flex-col overflow-hidden p-4 min-[800px]:h-[clamp(210px,32dvh,276px)]";
const header = "mb-3 flex min-h-8 shrink-0 flex-wrap items-center justify-between gap-2";
const note = "mt-auto flex min-h-6 shrink-0 flex-wrap items-center gap-x-3 pt-2 text-xs text-[var(--ea-ink-muted)]";

function categories(spaces: DashboardSpace[], bySource: boolean) {
  const groups = new Map<string, DashboardSpace[]>();
  for (const space of spaces) {
    const id = bySource ? space.sourceId : space.id;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(space);
  }
  return [...groups].map(([id, group]) => ({
    id, name: bySource ? group[0].sourceName : group[0].name, ...assetCounts(group),
  }));
}

export function Comparison({ spaces, scope, summary, drill, allSpaces }: Props & { allSpaces: DashboardSpace[] }) {
  const [metric, setMetric] = useState<"pending" | "total" | "bytes">("pending");
  const bySource = !scope.sourceId;
  const rowScope = (id: string): Scope => bySource ? { sourceId: id } : { ...scope, spaceId: id };
  const show = (filter: string) => drill(scope, { mode: "assets", filter });
  const rows = scope.spaceId ? statuses.map(([id, label]) => {
    const item = summary.status(id);
    return { id, label, n: item.total, base: summary.total, value: count(item.total),
      extra: item.physical ? formatStorage(item.bytes) : "—", click: () => show(id) };
  }) : categories(spaces, bySource)
    .sort((a, b) => metric === "bytes" ? compareBytes(a, b) : b[metric] - a[metric])
    .map(item => {
      const n = item[metric], base = summary[metric];
      return { id: item.id, label: item.name, n, base, value: metric === "bytes" ? formatStorage(item.bytes) : count(item[metric]),
        extra: n === null ? "" : percent(n, base, 1),
        click: () => drill(rowScope(item.id)) };
    });
  return <Card className={chartCard}>
    <div className={header}>
      <CardTitle className="flex items-center gap-1 text-sm">{scope.spaceId ? "治理状态" : bySource ? "数据源对比" : "数据空间对比"}
        <Hint label="治理对比">{scope.spaceId ? "按治理状态展示资产数和已统计存储，进度条表示该状态的资产占比。" : "按当前所选指标比较各项在本范围的占比。待治理包含草稿和未治理。"}</Hint>
      </CardTitle>
      {scope.spaceId ? <span className="text-xs text-[var(--ea-ink-muted)]">资产数 / 已统计存储</span> :
        <Switcher label="对比指标" value={metric} options={[[ "pending", "待治理" ], ["total", "资产数"], ["bytes", "存储"]]} onChange={setMetric} />}
    </div>
    <div className="shadcn-scrollbar -mx-1 flex min-h-0 flex-1 flex-col justify-center-safe gap-1 overflow-auto">
      {rows.map(row => {
        const showTrend = metric === "bytes" && !scope.spaceId;
        return <div key={row.id} className="relative grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-2 px-1.5 py-2 text-sm">
          <Button type="button" variant="ghost" aria-label={row.label} onClick={row.click} className="absolute inset-0 size-full" />
          <span className="pointer-events-none relative truncate">{row.label}</span>
          <span className="pointer-events-none relative text-right font-medium tabular-nums">
            {showTrend ? <StorageTrend scope={rowScope(row.id)} spaces={allSpaces}
              bytes={typeof row.n === "bigint" ? row.n : null} label={row.label} className="pointer-events-auto text-sm" /> : row.value}
            <span className="ml-1 text-xs font-normal text-[var(--ea-ink-muted)]">{row.extra}</span>
          </span>
          <ChevronRight className="pointer-events-none relative size-3.5 text-[var(--ea-ink-muted)]" />
          <Progress className="pointer-events-none relative col-span-2 h-2 rounded-sm [&>div]:rounded-sm" value={row.base ? Number(row.n) / Number(row.base) * 100 : 0} />
        </div>;
      })}
    </div>
    <div className={note}>
      <Button variant="link" size="xs" className="px-0" onClick={() => show("pending")}>待治理 {count(summary.pending)} 张</Button>
      未治理 {count(summary.raw)} · 草稿 {count(summary.draft)}
    </div>
  </Card>;
}

type Part = { id: string; label: string; bytes: bigint; click: () => void };
export function Storage({ spaces, scope, summary, drill }: Props) {
  const [unit, setUnit] = useState<"size" | "share">("size");
  const total = summary.bytes;
  const leaf = scope.spaceId ? spaces[0] : undefined;
  const parts: Part[] = [];
  if (leaf) {
    for (const table of leaf.largest) parts.push({ id: table.id, label: table.name, bytes: BigInt(table.storageBytes),
      click: () => drill(scope, { mode: "assets", table }) });
  } else {
    const labels = new Set(spaces.map(s => s.name));
    for (const space of spaces) {
      const { bytes } = assetCounts([space]);
      if (bytes !== null) parts.push({ id: space.id, label: labels.size === spaces.length ? space.name : space.sourceName + " / " + space.name,
        bytes, click: () => drill({ sourceId: space.sourceId, spaceId: space.id }) });
    }
    parts.sort(compareBytes);
  }
  const major = leaf ? parts.reduce((sum, p) => sum + p.bytes, BigInt(0)) : parts[0]?.bytes ?? BigInt(0);
  if (leaf && summary.known > parts.length && total !== null) parts.push({
    id: "others", label: "其他物理表", bytes: total - major, click: () => drill(scope, { mode: "assets", filter: "others" }),
  });
  const title = leaf ? "大表存储占比" : "数据空间存储分布";
  let offset = 0;
  const arcs = parts.map((p, index) => {
    const start = offset;
    const width = total ? Number(p.bytes) / Number(total) * 100 : 0;
    offset += width;
    return { ...p, color: chartColors[index % chartColors.length], start, width };
  });
  return <Card className={"@container " + chartCard}>
    <div className={header}>
      <CardTitle className="flex items-center gap-1 text-sm">{title}
        <Hint label="存储分布">{leaf ? "展示用量最大的三张物理表及其他已统计物理表的占比。" : "展示各空间占当前已统计存储的比例。未统计的空间不参与计算。"}</Hint>
      </CardTitle>
      {!!total && <Switcher label="存储展示" value={unit} onChange={setUnit} options={[[ "size", "用量" ], ["share", "占比"]]} />}
    </div>
    {!total ? <div className="shadcn-scrollbar flex min-h-0 flex-1 overflow-auto items-center justify-center gap-2 text-sm text-[var(--ea-ink-muted)]">
      <HardDrive className="size-4" />{total === null ? "暂无物理表用量数据" : "已统计用量为 0 B"}
    </div> : <div className="shadcn-scrollbar flex min-h-0 flex-1 flex-col items-center gap-3 overflow-auto @min-[360px]:flex-row @min-[360px]:gap-5">
      <div className="relative size-32 shrink-0 @min-[360px]:size-auto @min-[360px]:h-full @min-[360px]:max-h-36 @min-[360px]:aspect-square">
        <svg viewBox="0 0 120 120" className="size-full -rotate-90" role="img" aria-label={title}>
          {arcs.filter(a => a.width).map(a => <circle key={a.id} cx="60" cy="60" r="48" fill="none" stroke={a.color} strokeWidth="16"
            pathLength="100" strokeDasharray={`${a.width} ${100 - a.width}`} strokeDashoffset={-a.start}
            className="cursor-pointer hover:opacity-80" onClick={a.click}><title>{a.label} · {formatStorage(a.bytes)} · {percent(a.bytes, total)}</title></circle>)}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <strong className="text-xl font-semibold tabular-nums">{percent(major, total, 1)}</strong>
          <span className="text-xs text-[var(--ea-ink-muted)]">{leaf ? "前 " + leaf.largest.length + " 张表" : "最大空间"}</span>
        </div>
      </div>
      <div className="shadcn-scrollbar w-full min-w-0 shrink-0 @min-[360px]:max-h-full @min-[360px]:shrink @min-[360px]:overflow-auto">
        {arcs.map(a => <Tooltip key={a.id}><TooltipTrigger asChild>
          <Button variant="ghost" className="w-full justify-start gap-2 px-1.5 font-normal" onClick={a.click}>
            <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: a.color }} />
            <span className="truncate">{a.label}</span><span className="ml-auto text-xs font-medium tabular-nums">{unit === "size" ? formatStorage(a.bytes) : percent(a.bytes, total)}</span>
            <ChevronRight className="size-3.5 text-[var(--ea-ink-muted)]" />
          </Button>
        </TooltipTrigger><TooltipContent className="max-w-80 break-all">{a.label} · {formatStorage(a.bytes)} · {percent(a.bytes, total)}</TooltipContent></Tooltip>)}
      </div>
    </div>}
    <div className={note}>{summary.missing
      ? <Button variant="link" size="xs" className="px-0" onClick={() => drill(scope, { mode: "assets", filter: "missing" })}>
          {spaces.filter(s => assetCounts([s]).missing).length} 个空间有未统计用量
        </Button> : "已统计 " + count(summary.known) + " 张物理表"}</div>
  </Card>;
}
