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

export type DimensionDetail = {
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
};

type Form = {
  description: string;
  aliases: string;
  category: string;
  dataSource: string;
  usageNotes: string;
};

const emptyForm: Form = { description: "", aliases: "", category: "", dataSource: "", usageNotes: "" };

export function DimensionEditDialog({
  dimensionId,
  onSaved,
  triggerVariant = "ghost",
}: {
  dimensionId: string;
  onSaved: (dimension: DimensionDetail) => void;
  triggerVariant?: "ghost" | "outline";
}) {
  const { user } = useAuth();
  const canEdit = hasPermission(user?.role_code, "governance.write");
  const [open, setOpen] = useState(false);
  const [dimension, setDimension] = useState<DimensionDetail | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError("");
    setDimension(null);
    void api<DimensionDetail>(`/semantic/dimensions/${dimensionId}`)
      .then((value) => {
        if (cancelled) return;
        setDimension(value);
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
  }, [dimensionId, open]);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const value = await api<DimensionDetail>(`/semantic/dimensions/${dimensionId}`, {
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
          <DialogTitle>编辑维度维护信息</DialogTitle>
          <DialogDescription>维护维度的业务定义、检索别名、业务分类与使用说明。</DialogDescription>
        </DialogHeader>
        <div className="max-h-[calc(100vh-14rem)] space-y-4 overflow-y-auto px-6 py-5">
          {!dimension && !error && <p className="py-8 text-center text-sm text-[var(--ea-ink-muted)]">正在加载维度信息…</p>}
          {error && <p className="rounded-[6px] border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-sm text-[#b91c1c]">{error}</p>}
          {dimension && (
            <>
              <div className="rounded-[6px] border border-[var(--ea-border-subtle)] bg-[var(--ea-bg-subtle)] px-3.5 py-2.5 text-sm">
                <p className="text-xs text-[var(--ea-ink-subtle)]">维度名称</p>
                <p className="mt-0.5 font-medium text-[var(--ea-ink-primary)]">{dimension.name}</p>
              </div>
              <label className="block text-xs font-medium text-[var(--ea-ink-secondary)]">
                维度说明
                <Textarea
                  className="mt-1.5 min-h-20 font-normal"
                  placeholder="描述维度的业务含义与适用场景。"
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                />
              </label>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[var(--ea-ink-secondary)]">
                  检索别名（逗号分隔）
                  <Input
                    className="mt-1.5 font-normal"
                    placeholder="填写常用简称或同义词，如“店铺名, Shop Name”"
                    value={form.aliases}
                    onChange={(event) => setForm((current) => ({ ...current, aliases: event.target.value }))}
                  />
                </label>
                <label className="block text-xs font-medium text-[var(--ea-ink-secondary)]">
                  业务分类
                  <Input
                    className="mt-1.5 font-normal"
                    placeholder="例如“渠道与组织”"
                    value={form.category}
                    onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                  />
                </label>
              </div>
              <label className="block text-xs font-medium text-[var(--ea-ink-secondary)]">
                数据来源
                <Input
                  className="mt-1.5 font-normal"
                  placeholder="例如“店铺主数据表、全渠道销售宽表”"
                  value={form.dataSource}
                  onChange={(event) => setForm((current) => ({ ...current, dataSource: event.target.value }))}
                />
              </label>
              <label className="block text-xs font-medium text-[var(--ea-ink-secondary)]">
                使用说明
                <Textarea
                  className="mt-1.5 min-h-16 font-normal"
                  placeholder="补充枚举规范、行级权限关联或分析注意事项（选填）。"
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
          <Button size="sm" disabled={!dimension || saving} onClick={() => void save()}>
            <Save className="h-3.5 w-3.5" />
            {saving ? "保存中…" : "保存"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
