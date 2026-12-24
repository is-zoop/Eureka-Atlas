import Link from "next/link";
import type { ReactNode } from "react";
import type { DashboardSpace } from "@flarex/types";
import { ChartNoAxesCombined, ChevronRight, HardDrive, Layers, ShieldCheck, TableProperties, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StorageTrend } from "./storage-trend";
import { Hint } from "./controls";
import { count, percent, type Detail, type Scope, type Summary } from "./summary";

function Metric({ title, tip, value, icon: Icon, children }: {
  title: string; tip: string; value: ReactNode; icon: LucideIcon; children: ReactNode;
}) {
  return <Card className="shadcn-scrollbar flex h-32 min-w-0 flex-col justify-between overflow-auto p-3 [&>*]:shrink-0 last:col-span-2 @min-[760px]:last:col-span-1 @min-[1050px]:p-4">
    <div className="flex items-center gap-0.5 text-sm text-[var(--ea-ink-muted)]">
      {title}<Hint label={title}>{tip}</Hint>
      <span className="ml-auto hidden size-7 place-items-center rounded-md bg-[var(--ea-accent-soft)] text-[var(--ea-primary)] @min-[960px]:grid"><Icon className="size-4" /></span>
    </div>
    <div className="my-1.5 text-xl font-semibold tracking-tight tabular-nums @min-[960px]:text-2xl">{value}</div>
    <div className="flex min-h-6 flex-wrap items-center gap-x-2 text-xs text-[var(--ea-ink-muted)]">{children}</div>
  </Card>;
}

export function Overview({ summary: s, select, scope, spaces }: {
  summary: Summary; select: (d: Detail) => void; scope: Scope; spaces: DashboardSpace[];
}) {
  const label = spaces.find(space => space.id === scope.spaceId)?.name
    ?? spaces.find(space => space.sourceId === scope.sourceId)?.sourceName ?? "整体";
  const show = (filter: string) => select({ mode: "assets", filter });
  return (
    <div className="grid shrink-0 grid-cols-2 gap-3 @min-[760px]:grid-cols-5">
      <Metric title="资产总数" icon={TableProperties} value={count(s.total)} tip="当前范围内有效的物理表和视图表总数，已失效的表和空间不计入。">
        <span>物理表 {count(s.physical)}</span><span>视图表 {count(s.total - s.physical)}</span>
      </Metric>
      <Metric title="治理覆盖率" icon={ShieldCheck} value={percent(s.done, s.total)} tip="已发布表语义的资产数占有效资产总数的比例。待治理包含草稿和未治理。">
        <Button variant="link" size="xs" className="px-0" onClick={() => show("COMPLETED")}>已治理 {count(s.done)}</Button>
        <Button variant="link" size="xs" className="px-0" onClick={() => show("DRAFT")}>草稿 {count(s.draft)}</Button>
      </Metric>
      <Metric title="维度数量" icon={Layers} value={count(s.dimensions)} tip="统计当前范围内有效资产关联的已发布维度。同一维度用于多张表或多个空间只计一次。">
        <Button asChild variant="link" size="xs" className="px-0">
          <Link href="/semantic/dimensions">查看维度<ChevronRight className="size-3" /></Link>
        </Button>
      </Metric>
      <Metric title="指标数量" icon={ChartNoAxesCombined} value={count(s.metrics)} tip="统计已发布的原子指标和计算指标，按指标中心目录项去重。跨表或跨空间共用的指标只计一次。">
        <Button asChild variant="link" size="xs" className="px-0">
          <Link href="/semantic/metrics">查看指标<ChevronRight className="size-3" /></Link>
        </Button>
      </Metric>
      <Metric title="已统计存储" icon={HardDrive} value={<StorageTrend scope={scope} spaces={spaces} bytes={s.bytes} label={label} className="text-xl font-semibold @min-[960px]:text-2xl [&_svg]:size-3.5" />} tip="汇总用量已知的物理表，包含 0 B。视图表和用量未知的物理表不参与计算，存储占比以已统计用量为基数。">
        {s.missing ? <Button variant="link" size="xs" className="px-0" onClick={() => show("missing")}>{count(s.missing)} 张物理表未统计</Button> : count(s.known) + " 张物理表"}
      </Metric>
    </div>
  );
}
