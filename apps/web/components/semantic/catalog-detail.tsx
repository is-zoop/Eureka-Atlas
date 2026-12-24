"use client";

import Link from "next/link";
import { hasPermission } from "@flarex/types";
import { useAuth } from "@/lib/auth";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Columns3, Database, Layers3 } from "lucide-react";
import { DimensionEditDialog } from "@/components/semantic/dimension-edit-dialog";
import { MetricEditDialog } from "@/components/semantic/metric-edit-dialog";
import { FloatingAlert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Table, TableCell, TableHead } from "@/components/ui/table";
import { api } from "@/lib/api";

type Source = {
  kind?: string;
  table: { id: string; name: string; project: string };
  field?: string | null;
  fieldType?: string | null;
  comment?: string | null;
  aggregation?: string | null;
  unit?: string | null;
  formula?: string | null;
};

type Detail = {
  id: string;
  name: string;
  description: string;
  aliases: string[];
  dataSource?: string;
  category: string | null;
  usageNotes: string | null;
  editStatus?: "EDITED" | "UNEDITED";
  editedByName?: string | null;
  editedAt?: string | null;
  type?: string;
  unit?: string | null;
  sources: Source[];
};

const metricTypes: Record<string, string> = {
  ATOMIC: "原子指标",
  DERIVED: "派生指标",
  MIXED: "原子 + 派生",
};

function SummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-[var(--ea-border-subtle)] py-2.5 last:border-b-0">
      <span className="shrink-0 text-xs text-[var(--ea-ink-subtle)]">{label}</span>
      <div className="min-w-0 break-words text-right text-sm font-medium tabular-nums text-[var(--ea-ink-primary)]">{children}</div>
    </div>
  );
}

export function CatalogDetail({ kind, id }: { kind: "metrics" | "dimensions"; id: string }) {
  const { user } = useAuth();
  const canEdit = hasPermission(user?.role_code, "governance.write");
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setError("");
    setData(null);
    void api<Detail>(`/semantic/${kind}/${id}`)
      .then((value) => {
        if (!cancelled) setData(value);
      })
      .catch((cause: Error) => {
        if (!cancelled) setError(cause.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id, kind]);

  if (error && !data) {
    return (
      <main>
        <FloatingAlert type="error">{error}</FloatingAlert>
      </main>
    );
  }

  const isMetric = kind === "metrics";
  const kindLabel = isMetric ? "指标" : "维度";
  const typeLabel = isMetric ? (metricTypes[data?.type ?? ""] ?? "原子指标") : "公共维度";
  const aliases = data?.aliases ?? [];
  const sources = data?.sources ?? [];
  const projectCount = new Set(sources.map((source) => source.table.project).filter(Boolean)).size;
  const isEdited = data?.editStatus === "EDITED";

  const stats = isMetric
    ? [
        { label: "指标类型", value: data ? typeLabel : "-", colorClass: "text-[#0F52BA]" },
        { label: "默认单位", value: data?.unit || "-", colorClass: "text-[#0369A1]" },
        { label: "关联数据表", value: data ? String(sources.length) : "-", colorClass: "text-[#146C43]" },
        { label: "检索别名", value: data ? String(aliases.length) : "-", colorClass: "text-[#6D28D9]" },
      ]
    : [
        { label: "语义角色", value: data ? "公共维度" : "-", colorClass: "text-[#146C43]" },
        { label: "关联数据表", value: data ? String(sources.length) : "-", colorClass: "text-[#0F52BA]" },
        { label: "覆盖数据空间", value: data ? String(projectCount) : "-", colorClass: "text-[#0369A1]" },
        { label: "检索别名", value: data ? String(aliases.length) : "-", colorClass: "text-[#6D28D9]" },
      ];

  return (
    <main className="flex flex-col gap-4 lg:min-h-[calc(100dvh-32px)]">
      {/* 1. 顶部单行标题栏（纯只读详情，仅保留编辑弹窗入口） */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--ea-border-default)] bg-white px-5 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button asChild variant="outline" size="icon-sm" className="h-7 w-7 shrink-0" title={`返回${kindLabel}中心`} aria-label="返回">
            <Link href={`/semantic/${kind}`}><ArrowLeft className="h-3.5 w-3.5" /></Link>
          </Button>
          <h1 className="truncate text-[15px] font-medium tracking-tight text-[var(--ea-ink-primary)]">{data?.name ?? "-"}</h1>
          {data && (
            <>
              <span
                className={`inline-flex h-[21px] shrink-0 items-center rounded-[4px] border px-2 text-xs font-medium leading-none ${
                  isMetric
                    ? "border-[#c7dbf7] bg-[#eef4fc] text-[#0f52ba]"
                    : "border-[#dce1ea] bg-[#f1f3f7] text-[#5c6678]"
                }`}
              >
                {typeLabel}
              </span>
              <span
                className={`inline-flex h-[21px] shrink-0 items-center gap-1.5 rounded-[4px] border px-2 text-xs font-medium leading-none ${
                  isEdited
                    ? "border-[#c5e6d2] bg-[#edf7f1] text-[#146c43]"
                    : "border-[#dce1ea] bg-[#f1f3f7] text-[#5c6678]"
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                {isEdited ? "已编辑" : "未编辑"}
              </span>
            </>
          )}
        </div>
        {canEdit && data && (
          isMetric ? (
            <MetricEditDialog
              metricId={id}
              triggerVariant="outline"
              onSaved={(updated) => setData((current) => (current ? { ...current, ...updated, editStatus: "EDITED" } : current))}
            />
          ) : (
            <DimensionEditDialog
              dimensionId={id}
              triggerVariant="outline"
              onSaved={(updated) => setData((current) => (current ? { ...current, ...updated, editStatus: "EDITED" } : current))}
            />
          )
        )}
      </div>

      {/* 2. 独立分色统计指标卡 */}
      <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((item) => (
          <div key={item.label} className="rounded-[8px] border border-[var(--ea-border-default)] bg-white px-4 py-3.5">
            <p className={`text-xs font-medium ${item.colorClass}`}>{item.label}</p>
            <p className="mt-1.5 text-[19px] font-medium leading-tight tabular-nums text-[var(--ea-ink-primary)]">{item.value}</p>
          </div>
        ))}
      </div>

      {/* 3. 上方严格等高双卡：左「业务语义定义」+ 右「目录维护属性」 */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(340px,1fr)] lg:items-stretch">
        <section className="flex flex-col overflow-hidden rounded-[8px] border border-[var(--ea-border-default)] bg-white">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--ea-border-subtle)] px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Layers3 className="h-4 w-4 text-[var(--ea-ink-muted)]" />
              <h2 className="text-[13.5px] font-medium text-[var(--ea-ink-primary)]">业务语义定义</h2>
            </div>
          </div>

          <div className="space-y-4 p-5">
            <div>
              <p className="mb-1.5 text-xs text-[var(--ea-ink-subtle)]">{kindLabel}说明</p>
              <div className="rounded-[6px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--ea-ink-secondary)]">
                {data?.description || "-"}
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--ea-ink-subtle)]">检索别名</span>
                {aliases.length > 0 && (
                  <span className="text-xs tabular-nums text-[var(--ea-ink-subtle)]">{aliases.length} 个</span>
                )}
              </div>
              {aliases.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {aliases.map((alias) => (
                    <span
                      key={alias}
                      className="inline-flex h-6 items-center rounded-[4px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-2 text-xs text-[var(--ea-ink-secondary)]"
                    >
                      {alias}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm font-medium text-[var(--ea-ink-primary)]">-</p>
              )}
            </div>

            <div className="border-t border-[var(--ea-border-subtle)] pt-3.5">
              <p className="mb-1.5 text-xs text-[var(--ea-ink-subtle)]">使用说明</p>
              <p className={`text-sm leading-relaxed ${data?.usageNotes ? "text-[var(--ea-ink-secondary)]" : "text-[var(--ea-ink-subtle)]"}`}>
                {data?.usageNotes || "暂无补充使用说明"}
              </p>
            </div>
          </div>
        </section>

        <section className="flex flex-col overflow-hidden rounded-[8px] border border-[var(--ea-border-default)] bg-white">
          <div className="flex items-center gap-2 border-b border-[var(--ea-border-subtle)] px-5 py-3.5">
            <Columns3 className="h-4 w-4 text-[var(--ea-ink-muted)]" />
            <h2 className="text-[13.5px] font-medium text-[var(--ea-ink-primary)]">目录维护属性</h2>
          </div>

          <div className="px-5 py-2">
            {isMetric ? (
              <>
                <SummaryRow label="指标类型">{data ? typeLabel : "-"}</SummaryRow>
                <SummaryRow label="默认单位">{data?.unit || "-"}</SummaryRow>
              </>
            ) : (
              <SummaryRow label="语义角色">{data ? "公共维度" : "-"}</SummaryRow>
            )}
            <SummaryRow label="业务分类">
              {data?.category ? (
                <span className="inline-flex h-6 items-center rounded-[4px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-2 text-xs text-[var(--ea-ink-secondary)]">
                  {data.category}
                </span>
              ) : (
                "-"
              )}
            </SummaryRow>
            <SummaryRow label="数据来源">{data?.dataSource || "-"}</SummaryRow>
            <SummaryRow label="维护人">{data?.editedByName || "-"}</SummaryRow>
            <SummaryRow label="维护时间">{data?.editedAt ? new Date(data.editedAt).toLocaleString() : "-"}</SummaryRow>
            <SummaryRow label="关联物理表">{data ? `${sources.length} 张表` : "-"}</SummaryRow>
          </div>
        </section>
      </div>

      {/* 4. 下方通栏：关联数据表与来源明细 */}
      <section className="flex flex-1 flex-col overflow-hidden rounded-[8px] border border-[var(--ea-border-default)] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ea-border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[var(--ea-ink-muted)]" />
            <h2 className="text-[13.5px] font-medium text-[var(--ea-ink-primary)]">关联数据表与来源明细</h2>
            {data && <span className="text-xs tabular-nums text-[var(--ea-ink-subtle)]">{sources.length} 条绑定</span>}
          </div>
          <span className="text-xs text-[var(--ea-ink-subtle)]">点击表名可查看数据资产详情</span>
        </div>

        <Table containerClassName="h-auto overflow-x-auto rounded-none border-0" className="min-w-[760px]">
          <thead>
            {isMetric ? (
              <tr>
                <TableHead className="w-[28%]">关联数据表</TableHead>
                <TableHead className="w-[14%]">数据空间</TableHead>
                <TableHead className="w-[12%]">来源类型</TableHead>
                <TableHead>字段 / 计算公式</TableHead>
                <TableHead className="w-[10%]">聚合方式</TableHead>
                <TableHead className="w-[8%]">单位</TableHead>
              </tr>
            ) : (
              <tr>
                <TableHead className="w-[30%]">关联数据表</TableHead>
                <TableHead className="w-[14%]">数据空间</TableHead>
                <TableHead className="w-[20%]">物理字段</TableHead>
                <TableHead className="w-[14%]">物理类型</TableHead>
                <TableHead>字段注释</TableHead>
              </tr>
            )}
          </thead>
          <tbody>
            {sources.length > 0 ? (
              sources.map((source, index) =>
                isMetric ? (
                  <tr key={`${source.table.id}-${index}`}>
                    <TableCell className="whitespace-nowrap">
                      <Link
                        className="font-medium text-[var(--ea-ink-primary)] hover:text-[var(--ea-primary)] hover:underline"
                        href={`/assets/tables/${source.table.id}`}
                      >
                        {source.table.name}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="inline-flex h-6 items-center rounded-[4px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-2 text-xs text-[var(--ea-ink-secondary)]">
                        {source.table.project || "-"}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {source.kind === "DERIVED" ? (
                        <span className="inline-flex h-[21px] items-center rounded-[4px] border border-[#ddd6fe] bg-[#f3f0ff] px-2 text-xs font-medium leading-none text-[#6d28d9]">
                          计算指标
                        </span>
                      ) : (
                        <span className="inline-flex h-[21px] items-center rounded-[4px] border border-[#c7dbf7] bg-[#eef4fc] px-2 text-xs font-medium leading-none text-[#0f52ba]">
                          物理字段
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-xl">
                      <code className={`font-mono text-xs ${source.kind === "DERIVED" ? "text-[#0f52ba]" : "text-[var(--ea-ink-secondary)]"}`}>
                        {source.formula || source.field || "-"}
                      </code>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-[var(--ea-ink-muted)]">{source.aggregation || "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-[var(--ea-ink-muted)]">{source.unit || "—"}</TableCell>
                  </tr>
                ) : (
                  <tr key={`${source.table.id}-${index}`}>
                    <TableCell className="whitespace-nowrap">
                      <Link
                        className="font-medium text-[var(--ea-ink-primary)] hover:text-[var(--ea-primary)] hover:underline"
                        href={`/assets/tables/${source.table.id}`}
                      >
                        {source.table.name}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="inline-flex h-6 items-center rounded-[4px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-2 text-xs text-[var(--ea-ink-secondary)]">
                        {source.table.project || "-"}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <code className="font-mono text-xs text-[var(--ea-ink-secondary)]">{source.field || "-"}</code>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-[var(--ea-ink-muted)]">{source.fieldType || "-"}</TableCell>
                    <TableCell className="text-[var(--ea-ink-muted)]">{source.comment || "-"}</TableCell>
                  </tr>
                ),
              )
            ) : (
              <tr>
                <TableCell colSpan={isMetric ? 6 : 5} className="py-12 text-center text-[var(--ea-ink-muted)]">
                  暂无关联数据表
                </TableCell>
              </tr>
            )}
          </tbody>
        </Table>
      </section>
    </main>
  );
}
