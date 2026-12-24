"use client";

import Link from "next/link";
import { hasPermission } from "@flarex/types";
import { useAuth } from "@/lib/auth";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, CircleAlert, Columns3, FileJson, FileStack, Layers3, RotateCcw, TableProperties } from "lucide-react";
import { FormulaDisplay } from "@/components/governance/formula-editor";
import { StatusBadge } from "@/components/common/status-badge";
import { Alert, AlertDescription, AlertTitle, FloatingAlert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableCell, TableHead } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SemanticPackageDialog } from "@/components/semantic/semantic-package-dialog";
import { api } from "@/lib/api";

type Detail = { id: string; name: string; type: string; comment?: string | null; space: string; catalog: string; schema: string; updatedAt: string; governanceStatus: "UNGOVERNED" | "DRAFT" | "COMPLETED" };
type Column = { id: string; name: string; dataType: string; normalizedType: string; comment?: string | null; ordinal: number; isNullable: boolean | null; defaultValue: string | null; isPrimaryKey: boolean; isPartition: boolean; length: number | null; precision: number | null; scale: number | null };
type SemanticType = "METRIC" | "DIMENSION" | "LABEL" | "PARTITION";
type ColumnDraft = { metaColumnId: string; metricName: string; semanticType: SemanticType; aggregation: string; unit: string; groupable: boolean; candidateValueQueryable: boolean; labelDescription: string };
type MetricDraft = { id: string; name: string; formula: string; unit: string };
type Workspace = { id: string; allColumns: Column[]; selectedColumns: string[]; draft: { table: { dataDomain: string | null; businessName: string; description: string; grain: string; permissionColumnId: string | null; permissionRelation: string | null }; columns: ColumnDraft[]; metrics: MetricDraft[] }; published: { table: { publishedAt: string } | null } };
type SemanticPackage = { fields: Array<{ column: string }>; metrics: Array<{ name: string }>; updated_at: string; content_version: string; completeness: { status: "COMPLETE" | "INCOMPLETE"; issues: Array<{ code: string; message: string }> } };

const semanticLabels: Record<SemanticType, string> = { METRIC: "指标", DIMENSION: "维度", LABEL: "标签", PARTITION: "分区" };

const statMeta: Array<{ key: SemanticType | "CALCULATED"; label: string; labelClass: string }> = [
  { key: "METRIC", label: "指标", labelClass: "text-[#0F52BA]" },
  { key: "DIMENSION", label: "维度", labelClass: "text-[#146C43]" },
  { key: "LABEL", label: "标签", labelClass: "text-[#6D28D9]" },
  { key: "PARTITION", label: "分区", labelClass: "text-[#9A5B13]" },
  { key: "CALCULATED", label: "计算指标", labelClass: "text-[#0369A1]" },
];

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-[var(--ea-border-subtle)] py-2.5 last:border-b-0">
      <span className="shrink-0 text-xs text-[var(--ea-ink-subtle)]">{label}</span>
      <span className="min-w-0 break-words text-right text-sm font-medium tabular-nums text-[var(--ea-ink-primary)]">{value || "-"}</span>
    </div>
  );
}

function escapeRegExp(value: string) { return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

function parseGrainTokens(grain?: string | null): string[] {
  if (!grain) return [];
  return grain.split(/[,，、;\n]+/).map((item) => item.trim()).filter(Boolean);
}

function FieldList({ columns, selectedIds }: { columns: Column[]; selectedIds: Set<string> }) {
  return columns.length ? <div className="space-y-1.5">{columns.map((column) => { const selected = selectedIds.has(column.id); return <div key={column.id} className={`flex items-center gap-2 px-1 py-1 text-sm ${selected ? "text-[var(--ea-ink-secondary)]" : "text-[var(--ea-ink-subtle)]"}`}><Checkbox checked={selected} disabled aria-label={`${column.name}${selected ? "已勾选" : "未勾选"}`} className={selected ? "opacity-100" : "border-[var(--ea-border-strong)] text-[var(--ea-ink-subtle)] opacity-100"} /><span className="min-w-0 flex-1 truncate font-medium" title={column.name}>{column.name}</span><span className="shrink-0 whitespace-nowrap text-xs">{column.dataType}</span>{column.isPartition && <span className="shrink-0 rounded-[4px] border border-[#f5dbb0] bg-[#fef7ea] px-1.5 py-0.5 text-xs text-[#9a5b13]">分区</span>}</div>; })}</div> : <p className="py-3 text-center text-xs text-[var(--ea-ink-subtle)]">暂无字段</p>;
}

function ReadonlyColumns({ type, rows }: { type: SemanticType; rows: Array<{ column: Column; draft: ColumnDraft }> }) {
  const nameLabel = type === "METRIC" ? "指标名称" : type === "DIMENSION" ? "维度名称" : type === "LABEL" ? "标签名称" : "分区名称";
  return <Table containerClassName="h-auto overflow-visible rounded-none border-0"><thead><tr><TableHead>物理字段</TableHead><TableHead>类型</TableHead><TableHead>注释</TableHead><TableHead>{nameLabel}</TableHead>{type === "METRIC" && <><TableHead>聚合方式</TableHead><TableHead>单位</TableHead></>}{type === "LABEL" && <TableHead>标签说明</TableHead>}{(type === "DIMENSION" || type === "LABEL") && <><TableHead>是否可以分组</TableHead><TableHead>候选值查询</TableHead></>}</tr></thead><tbody>{rows.length ? rows.map(({ column, draft }) => <tr key={column.id}><TableCell className="font-medium text-slate-800">{column.name}</TableCell><TableCell>{column.dataType}</TableCell><TableCell className="max-w-48 truncate" title={column.comment ?? ""}>{column.comment || "-"}</TableCell><TableCell>{draft.metricName || "-"}</TableCell>{type === "METRIC" && <><TableCell>{draft.aggregation || "-"}</TableCell><TableCell>{draft.unit || "-"}</TableCell></>}{type === "LABEL" && <TableCell>{draft.labelDescription || "-"}</TableCell>}{(type === "DIMENSION" || type === "LABEL") && <><TableCell>{draft.groupable ? "是" : "否"}</TableCell><TableCell>{draft.candidateValueQueryable ? "是" : "否"}</TableCell></>}</tr>) : <tr><TableCell colSpan={type === "METRIC" ? 6 : type === "LABEL" ? 7 : type === "DIMENSION" ? 6 : 4} className="py-12 text-center text-slate-500">暂无{semanticLabels[type]}</TableCell></tr>}</tbody></Table>;
}

export default function TableDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = useAuth();
  const canEdit = hasPermission(user?.role_code, "governance.write");
  const searchParams = useSearchParams();
  const [table, setTable] = useState<Detail | null>(null);
  const [columns, setColumns] = useState<Column[]>([]);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [semanticPackage, setSemanticPackage] = useState<SemanticPackage | null>(null);
  const [error, setError] = useState("");
  const [packageError, setPackageError] = useState("");
  const [tableId, setTableId] = useState("");
  const [schemaUpdate, setSchemaUpdate] = useState<{ status: "pending" | "success" | "error"; message: string } | null>(null);
  const schemaRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    void params.then(async ({ id }) => {
      if (cancelled) return;
      setTableId("");
      setSchemaUpdate(null);
      setError("");
      setPackageError("");
      setSemanticPackage(null);
      const [detail, fields, semantic] = await Promise.all([
        api<Detail>(`/metadata/tables/${id}`),
        api<Column[]>(`/metadata/tables/${id}/columns`),
        api<Workspace | null>(`/governance/workspaces/by-table/${id}`),
      ]);
      if (cancelled) return;
      setTableId(id);
      setTable(detail);
      setColumns(fields);
      setWorkspace(semantic);
      if (!semantic?.published.table) return;
      try {
        const currentPackage = await api<SemanticPackage>(`/packages/${id}`);
        if (!cancelled) setSemanticPackage(currentPackage);
      } catch (cause) {
        if (!cancelled) setPackageError(cause instanceof Error ? cause.message : "无法加载 Semantic Package");
      }
    }).catch((cause: Error) => {
      if (!cancelled) setError(cause.message);
    });
    return () => {
      cancelled = true;
      schemaRequest.current?.abort();
      schemaRequest.current = null;
    };
  }, [params]);

  async function refreshSchema() {
    if (!tableId || schemaRequest.current) return;
    const request = new AbortController();
    schemaRequest.current = request;
    setSchemaUpdate({ status: "pending", message: "正在从数据源读取表结构…" });
    try {
      const updated = await api<{ table: Detail; columns: Column[] }>(
        `/metadata/tables/${tableId}/refresh-schema`,
        { method: "POST", signal: request.signal },
      );
      if (request.signal.aborted) return;
      setTable(updated.table);
      setColumns(updated.columns);
      setSchemaUpdate({ status: "success", message: "Schema 已更新" });
    } catch (cause) {
      if (!request.signal.aborted) {
        setSchemaUpdate({ status: "error", message: cause instanceof Error ? cause.message : "无法更新 Schema，请重试。" });
      }
    } finally {
      if (schemaRequest.current === request) schemaRequest.current = null;
    }
  }

  const isPublished = Boolean(workspace?.published.table);
  const tableDraft = workspace?.draft.table;
  const selectedSet = useMemo(() => new Set(workspace?.selectedColumns ?? []), [workspace]);
  const selectedFields = columns.filter((column) => selectedSet.has(column.id));
  const typedRows = useMemo(() => {
    const byId = new Map(columns.map((column) => [column.id, column]));
    const result: Record<SemanticType, Array<{ column: Column; draft: ColumnDraft }>> = { METRIC: [], DIMENSION: [], LABEL: [], PARTITION: [] };
    workspace?.draft.columns.forEach((draft) => { const column = byId.get(draft.metaColumnId); if (column) result[draft.semanticType].push({ column, draft }); });
    return result;
  }, [columns, workspace]);
  const permissionField = tableDraft?.permissionColumnId ? columns.find((column) => column.id === tableDraft.permissionColumnId)?.name ?? "" : "";
  const permissionRelation = tableDraft?.permissionRelation?.trim() ?? "";
  const grainTokens = parseGrainTokens(tableDraft?.grain);
  const returnTo = searchParams.get("returnTo");
  const listHref = returnTo?.startsWith("/assets/tables") ? returnTo : "/assets/tables";
  const governanceQuery = new URLSearchParams({ returnTo: listHref });
  if (workspace) governanceQuery.set("task", workspace.id);
  const governanceHref = tableId ? `/governance/tables/${tableId}?${governanceQuery}` : "#";
  const dependencies = (formula: string) => selectedFields.filter((column) => new RegExp(`\\b${escapeRegExp(column.name)}\\b`, "i").test(formula)).map((column) => column.name);

  if (error) return <main><FloatingAlert type="error">{error}</FloatingAlert></main>;

  return (
    <main className="flex flex-col lg:min-h-[calc(100dvh-32px)]">
      <Tabs defaultValue="assets" className="flex flex-1 flex-col">
        <div className="shrink-0 overflow-hidden rounded-[8px] border border-[var(--ea-border-default)] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <Button asChild variant="outline" size="icon-sm" className="h-7 w-7 shrink-0" title="返回" aria-label="返回">
                <Link href={listHref}><ArrowLeft className="h-3.5 w-3.5" /></Link>
              </Button>
              <h1 className="truncate text-[15px] font-medium tracking-tight text-[var(--ea-ink-primary)]">{table?.name ?? "-"}</h1>
              {table && <StatusBadge status={table.governanceStatus} />}
            </div>
            {canEdit && (
              <Button asChild size="sm" disabled={!tableId}>
                <Link href={governanceHref}>开始治理</Link>
              </Button>
            )}
          </div>
          <TabsList className="h-auto w-full justify-start gap-6 rounded-none border-0 border-t border-[var(--ea-border-subtle)] bg-transparent px-5 py-0">
            <TabsTrigger
              value="assets"
              className="relative h-10 rounded-none border-b-2 border-transparent bg-transparent px-0.5 text-sm font-medium text-[var(--ea-ink-muted)] shadow-none hover:text-[var(--ea-ink-primary)] data-[state=active]:border-[var(--ea-primary)] data-[state=active]:bg-transparent data-[state=active]:text-[var(--ea-primary)] data-[state=active]:shadow-none"
            >
              资产信息
            </TabsTrigger>
            <TabsTrigger
              value="metrics"
              className="relative h-10 rounded-none border-b-2 border-transparent bg-transparent px-0.5 text-sm font-medium text-[var(--ea-ink-muted)] shadow-none hover:text-[var(--ea-ink-primary)] data-[state=active]:border-[var(--ea-primary)] data-[state=active]:bg-transparent data-[state=active]:text-[var(--ea-primary)] data-[state=active]:shadow-none"
            >
              指标详情
              {table && <span className="ml-1.5 text-xs font-normal tabular-nums text-[var(--ea-ink-subtle)]">{columns.length}</span>}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="assets" className="mt-4 flex-1">
          <div className="grid flex-1 gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(340px,1fr)] lg:items-stretch">
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {statMeta.map((item) => {
                  const value = item.key === "CALCULATED" ? (workspace?.draft.metrics.length ?? 0) : typedRows[item.key].length;
                  return (
                    <div key={item.key} className="rounded-[8px] border border-[var(--ea-border-default)] bg-white px-4 py-3.5">
                      <p className={`text-xs font-medium ${item.labelClass}`}>{item.label}</p>
                      <p className="mt-1.5 text-[20px] font-medium leading-tight tabular-nums text-[var(--ea-ink-primary)]">{value}</p>
                    </div>
                  );
                })}
              </div>

              <section className="flex flex-1 flex-col overflow-hidden rounded-[8px] border border-[var(--ea-border-default)] bg-white">
                <div className="flex items-center justify-between gap-3 border-b border-[var(--ea-border-subtle)] px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <Layers3 className="h-4 w-4 text-[var(--ea-ink-muted)]" />
                    <h2 className="text-[13.5px] font-medium text-[var(--ea-ink-primary)]">业务语义治理</h2>
                  </div>
                  {workspace && (
                    <span className={`inline-flex h-[21px] items-center gap-1.5 rounded-[4px] border px-2 text-xs font-medium leading-none ${isPublished ? "border-[#c5e6d2] bg-[#edf7f1] text-[#146c43]" : "border-[#f5dbb0] bg-[#fef7ea] text-[#9a5b13]"}`}>
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      {isPublished ? "已发布" : "草稿，尚未发布"}
                    </span>
                  )}
                </div>

                {!workspace ? (
                  <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
                    <TableProperties className="mb-3 h-7 w-7 text-[var(--ea-ink-subtle)]" />
                    <p className="font-medium text-[var(--ea-ink-secondary)]">尚未开始治理</p>
                    <p className="mt-1 text-sm text-[var(--ea-ink-muted)]">开始治理后，可在指标详情中查看字段语义。</p>
                    {canEdit && (
                      <Button asChild className="mt-4" size="sm">
                        <Link href={governanceHref}>开始治理</Link>
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-5 p-5">
                    <div>
                      <p className="mb-2 text-xs text-[var(--ea-ink-subtle)]">业务描述</p>
                      <div className="rounded-[6px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-3.5 py-3 text-sm leading-relaxed text-[var(--ea-ink-secondary)]">
                        {tableDraft?.description || "-"}
                      </div>
                    </div>

                    <div className="grid gap-6 sm:grid-cols-3">
                      <div>
                        <p className="text-xs text-[var(--ea-ink-subtle)]">业务名称</p>
                        <p className="mt-1.5 break-words text-sm font-medium text-[var(--ea-ink-primary)]">{tableDraft?.businessName || "-"}</p>
                      </div>
                      <div>
                        <p className="text-xs text-[var(--ea-ink-subtle)]">所属数据域</p>
                        <div className="mt-1.5">
                          {tableDraft?.dataDomain ? (
                            <span className="inline-flex h-6 items-center rounded-[4px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-2 text-xs text-[var(--ea-ink-secondary)]">
                              {tableDraft.dataDomain}
                            </span>
                          ) : (
                            <span className="text-sm font-medium text-[var(--ea-ink-primary)]">-</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-[var(--ea-ink-subtle)]">行级权限配置</p>
                        <p className="mt-1.5 break-words text-sm font-medium text-[var(--ea-ink-primary)]">
                          {permissionField && permissionRelation ? (
                            <>
                              {permissionField} <span className="font-normal text-[var(--ea-ink-subtle)]">→</span> {permissionRelation}
                            </>
                          ) : (
                            permissionField || permissionRelation || "-"
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="border-t border-[var(--ea-border-subtle)] pt-4">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs text-[var(--ea-ink-subtle)]">数据粒度（联合主键 / 统计细度）</span>
                        {grainTokens.length > 0 && (
                          <span className="text-xs tabular-nums text-[var(--ea-ink-subtle)]">{grainTokens.length} 个字段</span>
                        )}
                      </div>
                      {grainTokens.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {grainTokens.map((token) => (
                            <span
                              key={token}
                              className="inline-flex h-6 items-center rounded-[4px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-2 text-xs text-[var(--ea-ink-secondary)]"
                            >
                              {token}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm font-medium text-[var(--ea-ink-primary)]">-</p>
                      )}
                    </div>
                  </div>
                )}
              </section>
            </div>

            <div className="flex flex-col gap-4">
              <section className="flex flex-1 flex-col overflow-hidden rounded-[8px] border border-[var(--ea-border-default)] bg-white">
                <div className="flex items-center justify-between gap-3 border-b border-[var(--ea-border-subtle)] px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <Columns3 className="h-4 w-4 text-[var(--ea-ink-muted)]" />
                    <h2 className="text-[13.5px] font-medium text-[var(--ea-ink-primary)]">物理表元信息</h2>
                  </div>
                  {canEdit && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={refreshSchema}
                      disabled={!tableId || schemaUpdate?.status === "pending"}
                      className="h-7 px-2 text-xs font-medium text-[var(--ea-primary)] hover:bg-[var(--ea-primary-soft)] hover:text-[var(--ea-primary-hover)]"
                    >
                      <RotateCcw className={schemaUpdate?.status === "pending" ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
                      更新 Schema
                    </Button>
                  )}
                </div>
                {schemaUpdate && (
                  <p
                    role={schemaUpdate.status === "error" ? "alert" : "status"}
                    className={`border-b border-[var(--ea-border-subtle)] px-5 py-2 text-xs ${schemaUpdate.status === "error" ? "bg-[#fef2f2] text-rose-700" : "bg-[var(--ea-bg-subtle)] text-[var(--ea-ink-muted)]"}`}
                  >
                    {schemaUpdate.message}
                  </p>
                )}
                <div className="px-5 py-2">
                  <SummaryItem label="数据空间" value={table?.space ?? "-"} />
                  <SummaryItem label="对象类型" value={table?.type ?? "-"} />
                  <SummaryItem label="表注释" value={table?.comment ?? ""} />
                  <SummaryItem label="字段数量" value={table ? `${columns.length} 个` : "-"} />
                  <SummaryItem label="更新时间" value={table ? new Date(table.updatedAt).toLocaleString() : "-"} />
                </div>
              </section>

              <section className="shrink-0 overflow-hidden rounded-[8px] border border-[var(--ea-border-default)] bg-white">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--ea-border-subtle)] px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    {semanticPackage ? (
                      <CheckCircle2 className={`h-4 w-4 ${semanticPackage.completeness.status === "COMPLETE" ? "text-[#146c43]" : "text-[#9a5b13]"}`} />
                    ) : (
                      <FileStack className="h-4 w-4 text-[var(--ea-ink-muted)]" />
                    )}
                    <h2 className="text-[13.5px] font-medium text-[var(--ea-ink-primary)]">语义 Package</h2>
                  </div>
                  {semanticPackage && (
                    <span className={`inline-flex h-[21px] items-center gap-1.5 rounded-[4px] border px-2 text-xs font-medium leading-none ${semanticPackage.completeness.status === "COMPLETE" ? "border-[#c5e6d2] bg-[#edf7f1] text-[#146c43]" : "border-[#f5dbb0] bg-[#fef7ea] text-[#9a5b13]"}`}>
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      {semanticPackage.completeness.status === "COMPLETE" ? "语义完整" : `待补充 ${semanticPackage.completeness.issues.length} 项`}
                    </span>
                  )}
                </div>

                <div className="p-5">
                  {packageError ? (
                    <Alert variant="destructive">
                      <CircleAlert />
                      <AlertTitle>无法加载 Semantic Package</AlertTitle>
                      <AlertDescription>{packageError}</AlertDescription>
                    </Alert>
                  ) : semanticPackage ? (
                    <>
                      <p className="text-xs leading-relaxed tabular-nums text-[var(--ea-ink-muted)]">
                        Semantic Package 已生成，包含{" "}
                        <span className="font-medium text-[var(--ea-ink-primary)]">{semanticPackage.fields.length} 个字段</span> 与{" "}
                        <span className="font-medium text-[var(--ea-ink-primary)]">{semanticPackage.metrics.length} 个计算指标</span>。
                      </p>
                      <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--ea-border-subtle)] pt-3.5">
                        <span className="text-xs tabular-nums text-[var(--ea-ink-subtle)]">
                          更新于 {new Date(semanticPackage.updated_at).toLocaleString()}
                        </span>
                        <SemanticPackageDialog tableId={tableId} label="查看 JSON" className="h-7 px-2.5 text-xs" />
                      </div>
                    </>
                  ) : (
                    <div className="flex items-start gap-2.5">
                      <FileJson className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ea-ink-subtle)]" />
                      <div>
                        <p className="text-sm font-medium text-[var(--ea-ink-secondary)]">尚未生成 Semantic Package</p>
                        <p className="mt-1 text-xs text-[var(--ea-ink-muted)]">发布治理结果后，系统会自动生成语义包。</p>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="metrics" className="mt-4">
          <div className="grid min-h-[36rem] gap-4 xl:h-[calc(100dvh-146px)] xl:grid-cols-[minmax(360px,.8fr)_minmax(0,1.7fr)]">
            <Card className="min-h-0 overflow-hidden">
              <CardContent className="flex h-full min-h-0 flex-col p-4">
                <div className="mb-3">
                  <h2 className="font-semibold text-slate-900">物理字段</h2>
                  <p className="mt-1 text-xs text-slate-500">已勾选 {selectedFields.length} / {columns.length} 个</p>
                </div>
                <ScrollArea className="min-h-0 flex-1 pr-3">
                  <FieldList columns={columns} selectedIds={selectedSet} />
                </ScrollArea>
              </CardContent>
            </Card>
            <Card className="min-h-0 overflow-hidden">
              <CardContent className="flex h-full min-h-0 flex-col p-4">
                {!workspace ? (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    <TableProperties className="mb-3 h-7 w-7 text-slate-400" />
                    <p className="font-medium text-slate-700">尚未开始治理</p>
                    <p className="mt-1 text-sm text-slate-500">开始治理后可查看详细语义。</p>
                  </div>
                ) : (
                  <Tabs defaultValue="METRIC" className="flex h-full min-h-0 flex-col">
                    <TabsList className="max-w-full shrink-0 overflow-x-auto">
                      <TabsTrigger value="METRIC">指标（{typedRows.METRIC.length}）</TabsTrigger>
                      <TabsTrigger value="DIMENSION">维度（{typedRows.DIMENSION.length}）</TabsTrigger>
                      <TabsTrigger value="LABEL">标签（{typedRows.LABEL.length}）</TabsTrigger>
                      <TabsTrigger value="CALCULATED">计算指标（{workspace.draft.metrics.length}）</TabsTrigger>
                      <TabsTrigger value="PARTITION">分区（{typedRows.PARTITION.length}）</TabsTrigger>
                    </TabsList>
                    {(["METRIC", "DIMENSION", "LABEL", "PARTITION"] as SemanticType[]).map((type) => (
                      <TabsContent key={type} value={type} className="min-h-0 flex-1 overflow-hidden">
                        <ScrollArea className="h-full">
                          <ReadonlyColumns type={type} rows={typedRows[type]} />
                        </ScrollArea>
                      </TabsContent>
                    ))}
                    <TabsContent value="CALCULATED" className="min-h-0 flex-1 overflow-hidden">
                      <ScrollArea className="h-full">
                        <Table containerClassName="h-auto overflow-visible rounded-none border-0">
                          <thead>
                            <tr>
                              <TableHead>指标名称</TableHead>
                              <TableHead>计算公式</TableHead>
                              <TableHead>单位</TableHead>
                              <TableHead>依赖字段</TableHead>
                            </tr>
                          </thead>
                          <tbody>
                            {workspace.draft.metrics.length ? (
                              workspace.draft.metrics.map((metric) => (
                                <tr key={metric.id}>
                                  <TableCell className="font-medium text-slate-800">{metric.name || "-"}</TableCell>
                                  <TableCell className="min-w-[18rem]"><FormulaDisplay value={metric.formula} /></TableCell>
                                  <TableCell>{metric.unit || "-"}</TableCell>
                                  <TableCell>{dependencies(metric.formula).join("、") || "-"}</TableCell>
                                </tr>
                              ))
                            ) : (
                              <tr>
                                <TableCell colSpan={4} className="py-12 text-center text-slate-500">暂无计算指标</TableCell>
                              </tr>
                            )}
                          </tbody>
                        </Table>
                      </ScrollArea>
                    </TabsContent>
                  </Tabs>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </main>
  );
}
