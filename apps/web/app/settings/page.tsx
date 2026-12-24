"use client";

import { useEffect, useMemo, useState } from "react";
import { Clock, Layers, Plus, Save, Search, ShieldCheck } from "lucide-react";
import { FloatingAlert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Table, TableCell, TableHead } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { DailySyncSettings } from "./daily-sync-settings";

type ListKey = "dataDomains" | "permissionRelations";
type SectionKey = ListKey | "dailySync";
type OptionRecord = { id: string; value: string; description: string; createdAt: string; updatedAt: string; updatedBy: string };
type GovernanceOptionRecords = Record<ListKey, OptionRecord[]>;
type Editing = { key: ListKey; item?: OptionRecord };

const labels: Record<ListKey, { add: string; colName: string; placeholder: string; type: "DATA_DOMAIN" | "PERMISSION_RELATION"; entity: string }> = {
  dataDomains: { add: "添加数据域", colName: "数据域名称", placeholder: "搜索数据域名称或描述", type: "DATA_DOMAIN", entity: "数据域" },
  permissionRelations: { add: "添加映射关系", colName: "映射关系名称", placeholder: "搜索映射关系名称或描述", type: "PERMISSION_RELATION", entity: "映射关系" },
};

const navItems: Array<{ key: SectionKey; label: string; icon: typeof Layers }> = [
  { key: "dataDomains", label: "数据域配置", icon: Layers },
  { key: "permissionRelations", label: "权限映射关系", icon: ShieldCheck },
  { key: "dailySync", label: "定时同步", icon: Clock },
];

const dateTime = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const formatDate = (value: string) => dateTime.format(new Date(value));

export default function SettingsPage() {
  const [records, setRecords] = useState<GovernanceOptionRecords | null>(null);
  const [activeKey, setActiveKey] = useState<SectionKey>("dataDomains");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<OptionRecord | null>(null);
  const [form, setForm] = useState({ value: "", description: "" });
  const [working, setWorking] = useState(false);

  const load = async () => {
    try { setRecords(await api<GovernanceOptionRecords>("/settings/governance-options")); }
    catch (cause) { setMessage({ error: true, text: cause instanceof Error ? cause.message : "加载配置失败" }); }
  };

  useEffect(() => {
    let cancelled = false;
    void api<GovernanceOptionRecords>("/settings/governance-options")
      .then((value) => { if (!cancelled) setRecords(value); })
      .catch((cause: Error) => { if (!cancelled) setMessage({ error: true, text: cause.message }); });
    return () => { cancelled = true; };
  }, []);

  const currentListKey: ListKey | null = activeKey === "dailySync" ? null : activeKey;
  const filteredRows = useMemo(() => {
    if (!currentListKey || !records) return [];
    const keyword = query.trim().toLowerCase();
    const list = records[currentListKey];
    if (!keyword) return list;
    return list.filter((item) => `${item.value} ${item.description}`.toLowerCase().includes(keyword));
  }, [currentListKey, records, query]);

  const switchSection = (next: SectionKey) => {
    setActiveKey(next);
    setQuery("");
  };
  const openCreate = (key: ListKey) => { setForm({ value: "", description: "" }); setEditing({ key }); };
  const openEdit = (key: ListKey, item: OptionRecord) => { setForm({ value: item.value, description: item.description }); setEditing({ key, item }); };

  const save = async () => {
    if (!editing) return;
    const value = form.value.trim();
    if (!value) { setMessage({ error: true, text: "名称不能为空" }); return; }
    setWorking(true);
    try {
      if (editing.item) {
        await api(`/settings/governance-options/${editing.item.id}`, {
          method: "PATCH",
          body: JSON.stringify({ value, description: form.description.trim() }),
        });
      } else {
        await api("/settings/governance-options", {
          method: "POST",
          body: JSON.stringify({ type: labels[editing.key].type, value, description: form.description.trim() }),
        });
      }
      setEditing(null);
      setMessage({ error: false, text: editing.item ? "配置已更新。" : "配置已添加。" });
      await load();
    } catch (cause) {
      setMessage({ error: true, text: cause instanceof Error ? cause.message : "保存失败" });
    } finally {
      setWorking(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setWorking(true);
    try {
      await api(`/settings/governance-options/${deleting.id}`, { method: "DELETE" });
      setDeleting(null);
      setMessage({ error: false, text: "配置已删除。" });
      await load();
    } catch (cause) {
      setMessage({ error: true, text: cause instanceof Error ? cause.message : "删除失败" });
    } finally {
      setWorking(false);
    }
  };

  return (
    <main className="flex h-[calc(100dvh-32px)] min-h-0 flex-col overflow-hidden">
      {message && <FloatingAlert key={message.text} type={message.error ? "error" : "success"}>{message.text}</FloatingAlert>}

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[224px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
        {/* Left Settings Category Navigation Card */}
        <Card className="flex min-h-0 flex-col overflow-hidden rounded-[8px] border-[var(--ea-border-default)] shadow-none">
          <div className="shrink-0 border-b border-[var(--ea-border-subtle)] px-3.5 py-2.5 text-sm font-medium text-[var(--ea-ink-primary)]">
            系统设置
          </div>
          <nav aria-label="系统设置分类" className="space-y-1 p-2">
            {navItems.map(({ key, label, icon: Icon }) => {
              const active = activeKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => switchSection(key)}
                  className={cn(
                    "relative flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] border px-2.5 py-2 text-left text-sm transition-colors",
                    active
                      ? "border-[#c5daf7] bg-[var(--ea-nav-active-bg)] font-medium text-[var(--ea-nav-active-fg)] before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-[1px] before:bg-[var(--ea-primary)]"
                      : "border-transparent font-normal text-[var(--ea-ink-secondary)] hover:border-[var(--ea-border-subtle)] hover:bg-[var(--ea-bg-hover)] hover:text-[var(--ea-ink-primary)]",
                  )}
                >
                  <Icon className={cn("size-4 shrink-0", active ? "text-[var(--ea-primary)]" : "text-[var(--ea-ink-subtle)]")} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </Card>

        {/* Right Content Area */}
        {currentListKey ? (
          <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border-[var(--ea-border-default)] shadow-none">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--ea-border-subtle)] px-4 py-2.5">
              <InputGroup className="h-8 w-[280px] max-w-full">
                <InputGroupInput
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={labels[currentListKey].placeholder}
                  className="h-full pl-9 pr-14 text-sm"
                />
                <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
                <InputGroupAddon align="inline-end">
                  <InputGroupText className="tabular-nums">{records ? `${filteredRows.length} 条` : "…"}</InputGroupText>
                </InputGroupAddon>
              </InputGroup>
              <Button type="button" size="sm" className="h-8 px-3 text-xs" disabled={!records} onClick={() => openCreate(currentListKey)}>
                <Plus className="size-3.5" />
                {labels[currentListKey].add}
              </Button>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden">
              <Table containerClassName="rounded-none border-0" className="min-w-[820px] table-fixed">
                <colgroup>
                  <col style={{ width: "20%" }} />
                  <col style={{ width: "28%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "16%" }} />
                  <col style={{ width: "10%" }} />
                  <col className="w-[116px]" />
                </colgroup>
                <thead>
                  <tr>
                    <TableHead>{labels[currentListKey].colName}</TableHead>
                    <TableHead>描述</TableHead>
                    <TableHead>创建时间</TableHead>
                    <TableHead>修改时间</TableHead>
                    <TableHead>最后修改人</TableHead>
                    <TableHead>操作</TableHead>
                  </tr>
                </thead>
                <tbody>
                  {!records ? (
                    <tr><TableCell colSpan={6} className="py-12 text-center text-[var(--ea-ink-muted)]">正在加载配置…</TableCell></tr>
                  ) : filteredRows.length ? (
                    filteredRows.map((item) => (
                      <tr key={item.id}>
                        <TableCell className="truncate font-medium text-[var(--ea-ink-primary)]" title={item.value}>{item.value}</TableCell>
                        <TableCell className="whitespace-pre-wrap text-[var(--ea-ink-secondary)]">
                          {item.description || <span className="text-[var(--ea-ink-subtle)]">—</span>}
                        </TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums text-[var(--ea-ink-muted)]">{formatDate(item.createdAt)}</TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums text-[var(--ea-ink-muted)]">{formatDate(item.updatedAt)}</TableCell>
                        <TableCell className="truncate text-[var(--ea-ink-muted)]" title={item.updatedBy}>{item.updatedBy}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs text-[var(--ea-ink-muted)] hover:text-[var(--ea-primary)]"
                              onClick={() => openEdit(currentListKey, item)}
                            >
                              编辑
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs text-[#b91c1c] hover:bg-[#fef2f2] hover:text-[#b91c1c]"
                              onClick={() => setDeleting(item)}
                            >
                              删除
                            </Button>
                          </div>
                        </TableCell>
                      </tr>
                    ))
                  ) : (
                    <tr><TableCell colSpan={6} className="py-12 text-center text-[var(--ea-ink-muted)]">{query.trim() ? "没有匹配的配置项" : "暂无配置项"}</TableCell></tr>
                  )}
                </tbody>
              </Table>
            </div>
          </Card>
        ) : (
          <DailySyncSettings />
        )}
      </div>

      {/* Create / Edit Dialog */}
      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && !working && setEditing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? `${editing.item ? "编辑" : "添加"}${labels[editing.key].entity}` : "配置"}</DialogTitle>
            <DialogDescription>名称不能为空，同一配置类型下不能重复。</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field>
              <FieldLabel>{editing ? labels[editing.key].colName : "名称"}</FieldLabel>
              <Input
                autoFocus
                value={form.value}
                onChange={(event) => setForm((current) => ({ ...current, value: event.target.value }))}
                placeholder={editing ? `请输入${labels[editing.key].colName}` : "请输入名称"}
              />
            </Field>
            <Field>
              <FieldLabel>描述（可选）</FieldLabel>
              <Textarea
                className="min-h-24"
                value={form.description}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                placeholder="补充用途或口径说明"
              />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={working} onClick={() => setEditing(null)}>取消</Button>
            <Button type="button" disabled={working} onClick={() => void save()}>
              <Save className="size-4" />
              {working ? "保存中…" : "保存"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(deleting)} onOpenChange={(open) => !open && !working && setDeleting(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>删除配置</DialogTitle>
            <DialogDescription>删除“{deleting?.value}”后，历史治理记录会保留该值，但不能再用于新的选择或 AI 建议。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={working} onClick={() => setDeleting(null)}>取消</Button>
            <Button type="button" variant="destructive" disabled={working} onClick={() => void remove()}>
              {working ? "删除中…" : "删除"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
