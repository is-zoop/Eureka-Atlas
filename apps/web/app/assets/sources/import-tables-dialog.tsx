"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, Plus, RefreshCw, Search } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

type ImportResult = {
  imported: string[];
  skipped: string[];
  failed: Array<{ name: string; message: string }>;
};

export function ImportTablesDialog({ spaceId, spaceName, sourceName, disabled }: {
  spaceId: string;
  spaceName: string;
  sourceName: string;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tables, setTables] = useState<Array<{ name: string }> | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(new Set<string>());
  const [error, setError] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [importing, setImporting] = useState(false);
  const [revision, setRevision] = useState(0);
  const path = `/metadata/spaces/${encodeURIComponent(spaceId)}`;

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    void api<Array<{ name: string }>>(`${path}/unimported-tables`, { signal: request.signal })
      .then((items) => {
        if (request.signal.aborted) return;
        setTables(items);
        const names = new Set(items.map((table) => table.name));
        setSelected((current) => new Set([...current].filter((name) => names.has(name))));
      })
      .catch((cause: Error) => {
        if (!request.signal.aborted) setError(cause.message);
      });
    return () => request.abort();
  }, [open, path, revision]);

  const onOpenChange = (next: boolean) => {
    if (importing) return;
    if (next) {
      setTables(null);
      setQuery("");
      setSelected(new Set());
      setError("");
      setResult(null);
    }
    setOpen(next);
  };

  const importSelection = async () => {
    if (!tables || !selected.size || importing || disabled) return;
    setError("");
    setResult(null);
    setImporting(true);
    try {
      const response = await api<ImportResult>(`${path}/import-tables`, {
        method: "POST",
        body: JSON.stringify({ tableNames: [...selected] }),
      });
      const completed = new Set([...response.imported, ...response.skipped]);
      setTables(tables.filter((table) => !completed.has(table.name)));
      setSelected(new Set(response.failed.map((failure) => failure.name)));
      setResult(response);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "导入失败，请重试。");
    } finally {
      setImporting(false);
    }
  };
  const matchingTables = tables?.filter((table) => table.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" type="button" className="h-7 shrink-0 text-xs" disabled={disabled}
          aria-label={`导入新表：${spaceName}`}>
          <Plus className="size-3.5" />
          导入新表
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={!importing}>
        <DialogHeader>
          <DialogTitle>导入新表</DialogTitle>
          <DialogDescription className="break-all">{sourceName} / {spaceName} · 选择要导入的数据表</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} className="pl-9"
              placeholder="搜索表名" aria-label="搜索表名" disabled={importing} />
          </div>
          <Button size="sm" variant="outline" type="button" disabled={(!tables && !error) || importing} onClick={() => {
            setTables(null);
            setError("");
            setRevision((value) => value + 1);
          }}><RefreshCw className="size-3.5" />刷新</Button>
        </div>
        {error && <Alert variant="destructive"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}
        {result && (
          <Alert variant={result.failed.length ? "destructive" : "default"}>
            {result.failed.length ? <CircleAlert /> : <CheckCircle2 />}
            <AlertDescription>
              已导入 {result.imported.length} 张
              {result.skipped.length > 0 && `，已存在 ${result.skipped.length} 张`}
              {result.failed.length > 0 && (
                <ul className="mt-1 max-h-20 list-disc overflow-y-auto pl-4">
                  {result.failed.map((item) => <li key={item.name}>{item.name}：{item.message}</li>)}
                </ul>
              )}
            </AlertDescription>
          </Alert>
        )}
        <div className="max-h-[min(40vh,18rem)] min-h-12 overflow-y-auto rounded-lg border border-slate-200" aria-label="未导入的表" role="group">
          {!matchingTables ? (
            !error && <p className="p-4 text-sm text-slate-500" role="status">正在读取未导入的表…</p>
          ) : matchingTables.length ? (
            matchingTables.map(({ name }) => (
              <label key={name} className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2.5 text-sm last:border-b-0 hover:bg-slate-50">
                <Checkbox checked={selected.has(name)} disabled={importing} onCheckedChange={(checked) => {
                  setSelected((current) => {
                    const next = new Set(current);
                    if (checked) next.add(name);
                    else next.delete(name);
                    return next;
                  });
                }} />
                <span title={name} className="min-w-0 truncate font-mono">{name}</span>
              </label>
            ))
          ) : (
            <p className="p-4 text-sm text-slate-500">{tables?.length ? "没有匹配的表。" : "此数据空间没有待导入的表。"}</p>
          )}
        </div>
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="outline" disabled={importing}>关闭</Button></DialogClose>
          <Button type="button" disabled={!tables || !selected.size || importing || disabled} onClick={importSelection}>
            {importing ? "正在导入…" : selected.size ? `导入所选 ${selected.size} 张表` : "导入所选表"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
