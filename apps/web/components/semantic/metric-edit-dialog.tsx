"use client";

import { useEffect, useState } from "react";
import { hasPermission } from "@flarex/types";
import { Pencil, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export type MetricDetail = {
  id: string;
  name: string;
  description: string;
  aliases: string[];
  dataSource: string;
  category: string | null;
  usageNotes: string | null;
  editStatus?: "EDITED" | "UNEDITED";
  editedByName: string | null;
  editedAt: string | null;
  type: string;
  unit: string | null;
};

type Form = {
  description: string;
  aliases: string;
  category: string;
  dataSource: string;
  usageNotes: string;
};

const emptyForm: Form = { description: "", aliases: "", category: "", dataSource: "", usageNotes: "" };
const typeLabel: Record<string, string> = { ATOMIC: "原子指标", DERIVED: "派生指标", MIXED: "原子 + 派生" };

export function MetricEditDialog({
  metricId,
  onSaved,
  triggerVariant = "ghost",
}: {
  metricId: string;
  onSaved: (metric: MetricDetail) => void;
  triggerVariant?: "ghost" | "outline";
}) {
  const { user } = useAuth();
  const canEdit = hasPermission(user?.role_code, "governance.write");
  const [open, setOpen] = useState(false);
  const [metric, setMetric] = useState<MetricDetail | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError("");
    setMetric(null);
    void api<MetricDetail>(`/semantic/metrics/${metricId}`)
      .then((value) => {
        if (cancelled) return;
        setMetric(value);
        setForm({
          description: value.description,
          aliases: value.aliases.join(", "),
          category: value.category ?? "",
          dataSource: value.dataSource ?? "",
          usageNotes: value.usageNotes ?? "",
        });
      })
      .catch((cause: Error) => !cancelled && setError(cause.message));
    return () => {
      cancelled = true;
    };
  }, [metricId, open]);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const value = await api<MetricDetail>(`/semantic/metrics/${metricId}`, {
        method: "PATCH",
        body: JSON.stringify({
          description: form.description,
          aliases: form.aliases.split(/[,，]/).map((item) => item.trim()).filter(Boolean),
          category: form.category,
          dataSource: form.dataSource,
          usageNotes: form.usageNotes,
        }),
      });
      onSaved(value);
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  if (!canEdit) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {triggerVariant === "outline" ? (
          <Button size="sm" variant="outline" className="h-[30px] px-3 text-xs font-medium">
            <Pencil className="h-3.5 w-3.5 text-[var(--ea-primary)]" />
            编辑
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs font-medium text-[var(--ea-primary)] hover:bg-[var(--ea-nav-active-bg)] hover:text-[var(--ea-primary-hover)]"
          >
            <Pencil className="h-3 w-3" />
            编辑
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100vh-2rem)] max-w-xl gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-[var(--ea-border-subtle)] px-6 py-4">
          <DialogTitle>编辑指标维护信息</DialogTitle>
          <DialogDescription>维护指标的业务定义、检索别名、业务分类与口径说明。</DialogDescription>
        </DialogHeader>
        <div className="max-h-[calc(100vh-14rem)] space-y-4 overflow-y-auto px-6 py-5">
          {!metric && !error && <p className="py-8 text-center text-sm text-[var(--ea-ink-muted)]">正在加载指标信息…</p>}
          {error && <p className="rounded-[6px] border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-sm text-[#b91c1c]">{error}</p>}
          {metric && (
            <>
              <div className="grid grid-cols-1 gap-4 rounded-[6px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-3.5 py-2.5 text-sm sm:grid-cols-3">
                <div>
                  <p className="text-xs text-[var(--ea-ink-subtle)]">指标名称</p>
                  <p className="mt-0.5 font-medium text-[var(--ea-ink-primary)]">{metric.name}</p>
                </div>
                <div>
                  <p className="text-xs text-[var(--ea-ink-subtle)]">类型</p>
                  <p className="mt-0.5 font-medium text-[var(--ea-ink-primary)]">{typeLabel[metric.type] ?? metric.type}</p>
                </div>
                <div>
                  <p className="text-xs text-[var(--ea-ink-subtle)]">单位</p>
                  <p className="mt-0.5 font-medium text-[var(--ea-ink-primary)]">{metric.unit || "-"}</p>
                </div>
              </div>
              <label className="block text-xs font-medium text-[var(--ea-ink-secondary)]">
                指标说明
                <Textarea
                  className="mt-1.5 min-h-20 font-normal"
                  placeholder="描述指标的业务含义与统计范围。"
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                />
              </label>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[var(--ea-ink-secondary)]">
                  检索别名（逗号分隔）
                  <Input
                    className="mt-1.5 font-normal"
                    placeholder="填写常用简称或同义词，如“成交额, GMV”"
                    value={form.aliases}
                    onChange={(event) => setForm((current) => ({ ...current, aliases: event.target.value }))}
                  />
                </label>
                <label className="block text-xs font-medium text-[var(--ea-ink-secondary)]">
                  业务分类
                  <Input
                    className="mt-1.5 font-normal"
                    placeholder="例如“销售经营”"
                    value={form.category}
                    onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                  />
                </label>
              </div>
              <label className="block text-xs font-medium text-[var(--ea-ink-secondary)]">
                数据来源
                <Input
                  className="mt-1.5 font-normal"
                  placeholder="例如“订单明细表、门店销售宽表”"
                  value={form.dataSource}
                  onChange={(event) => setForm((current) => ({ ...current, dataSource: event.target.value }))}
                />
              </label>
              <label className="block text-xs font-medium text-[var(--ea-ink-secondary)]">
                使用说明
                <Textarea
                  className="mt-1.5 min-h-16 font-normal"
                  placeholder="补充分析口径注意事项、排除规则或对账说明（选填）。"
                  value={form.usageNotes}
                  onChange={(event) => setForm((current) => ({ ...current, usageNotes: event.target.value }))}
                />
              </label>
            </>
          )}
        </div>
        <DialogFooter className="border-t border-[var(--ea-border-subtle)] bg-[#fafbfd] px-6 py-3.5">
          <DialogClose asChild>
            <Button variant="outline" size="sm">取消</Button>
          </DialogClose>
          <Button size="sm" disabled={!metric || saving} onClick={() => void save()}>
            <Save className="h-3.5 w-3.5" />
            {saving ? "保存中…" : "保存"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
