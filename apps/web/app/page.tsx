"use client";

import { useMemo, useState } from "react";
import type { DashboardSpace } from "@flarex/types";
import { ChevronRight, Database, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Comparison, Storage } from "@/components/dashboard/charts";
import { RequestError, useDashboardQuery } from "@/components/dashboard/controls";
import { AssetDetails, SpaceDetails } from "@/components/dashboard/details";
import { Overview } from "@/components/dashboard/overview";
import { assetCounts, summarize, type Detail, type Drill, type Scope } from "@/components/dashboard/summary";

export default function HomePage() {
  const [attempt, setAttempt] = useState(0);
  const { data, error } = useDashboardQuery<DashboardSpace[]>("/metadata/dashboard", attempt);
  const [scope, setScope] = useState<Scope>({});
  const [{ detail, revision }, setSelection] = useState<{ detail: Detail; revision: number }>({ detail: { mode: "spaces" }, revision: 0 });
  const drill: Drill = (next, selection) => {
    setScope(next);
    setSelection(prev => ({ detail: selection ?? { mode: next.spaceId ? "assets" : "spaces" }, revision: prev.revision + 1 }));
  };
  const refresh = () => setAttempt(attempt + 1);
  const source = data?.find(s => s.sourceId === scope.sourceId);
  const space = data?.find(s => s.id === scope.spaceId);
  const spaces = useMemo(() => space ? [space] : source
    ? (data ?? []).filter(s => s.sourceId === source.sourceId) : data ?? [], [data, space, source]);
  const summary = useMemo(() => summarize(spaces), [spaces]);
  const allBytes = useMemo(() => assetCounts(data ?? []).bytes, [data]);
  const active: Scope = space ? { sourceId: space.sourceId, spaceId: space.id } : source ? { sourceId: source.sourceId } : {};
  const display = scope.spaceId && !space || scope.sourceId && !source ? { mode: "spaces" as const } : detail;
  const props = { spaces, scope: active, drill, summary, allSpaces: data ?? [] };
  const details = { ...props, detail: display, allBytes };
  const key = space?.id ?? source?.sourceId ?? "all";
  return <TooltipProvider delayDuration={200}>
    <main className="@container flex min-w-0 flex-col gap-3 min-[800px]:h-[calc(100dvh-7rem)] min-[800px]:min-h-[38rem] lg:h-[calc(100dvh-2rem)]">
      <Card className="flex h-[54px] shrink-0 items-center justify-between gap-2 px-3 @min-[1050px]:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <h1 className="shrink-0 text-lg font-semibold">数据看板</h1>
          <nav aria-label="分析范围" className="shadcn-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto border-l border-border pl-3 text-sm whitespace-nowrap text-[var(--ea-ink-muted)] [&>svg]:shrink-0">
            {source ? <Button size="xs" variant="link" className="px-0 text-sm" onClick={() => drill({})}>全部数据</Button> : "全部数据"}
            {source && <><ChevronRight className="size-3.5" />{space
              ? <Button size="xs" variant="link" className="px-0 text-sm" onClick={() => drill({ sourceId: source.sourceId })}>{source.sourceName}</Button>
              : source.sourceName}</>}
            {space && <><ChevronRight className="size-3.5" />{space.name}</>}
          </nav>
        </div>
        <Button variant="outline" size="sm" onClick={refresh} disabled={!data && !error}><RefreshCw className="size-3.5" />刷新</Button>
      </Card>
      {error ? <RequestError message={error} retry={refresh} /> : !data ?
        <div role="status" aria-label="正在加载数据看板" className="grid gap-3">
          <Skeleton className="h-28" /><Skeleton className="h-64" /><Skeleton className="h-72" />
        </div> : !data.length ?
          <Card className="flex flex-col items-center gap-3 py-16 text-sm text-[var(--ea-ink-muted)]">
            <Database className="size-7" />暂无有效资产，同步数据源后即可查看看板。
          </Card> :
          <>
            <Overview summary={summary} scope={active} spaces={props.allSpaces} select={d => drill(active, d)} />
            <div className="grid min-w-0 shrink-0 grid-cols-1 gap-3 @min-[760px]:grid-cols-[minmax(0,0.95fr)_minmax(0,1.15fr)]">
              <Comparison {...props} /><Storage {...props} />
            </div>
            {display.mode === "spaces" ? <SpaceDetails key={"spaces-" + key} {...details} /> :
              <AssetDetails key={revision} {...details} />}
          </>}
    </main>
  </TooltipProvider>;
}
