"use client";

import { useEffect, useRef, useState } from "react";
import { CircleHelp, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";

type CatalogStatus = { enabled: boolean; offline: boolean; refreshing: boolean; lastSuccessAt?: number; error?: boolean };

export function PiCatalogSync({ onUpdated }: { onUpdated(): Promise<void> }) {
  const [status, setStatus] = useState<CatalogStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const callbacks = useRef(onUpdated);
  useEffect(() => { callbacks.current = onUpdated; }, [onUpdated]);
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let checkedAt: number | undefined;
    const poll = async () => {
      try {
        const next = await api<CatalogStatus>("/models/pi-catalog");
        if (disposed) return;
        setStatus(next);
        setFailure("");
        if (next.lastSuccessAt !== checkedAt) {
          const changed = checkedAt !== undefined || next.lastSuccessAt !== undefined;
          checkedAt = next.lastSuccessAt;
          if (changed) await callbacks.current();
        }
      } catch (error) { if (!disposed) setFailure(error instanceof Error ? error.message : "无法读取目录刷新状态"); }
      if (!disposed) timer = setTimeout(() => void poll(), 3000);
    };
    void poll();
    return () => { disposed = true; clearTimeout(timer); };
  }, []);

  const update = async (body: { enabled?: boolean; refresh?: boolean }) => {
    setBusy(true); setFailure("");
    try {
      const next = await api<CatalogStatus>("/models/pi-catalog", { method: "POST", body: JSON.stringify(body) });
      setStatus(next);
      if (!next.refreshing) await callbacks.current();
    } catch (error) { setFailure(error instanceof Error ? error.message : "目录刷新失败"); }
    finally { setBusy(false); }
  };

  const working = busy || status?.refreshing;
  const warning = failure || (status?.error ? "目录刷新未完成，已保留上次有效目录，可稍后重试。" : "");
  const fullTime = status?.lastSuccessAt ? new Date(status.lastSuccessAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) : "尚未检查";
  const shortTime = status?.lastSuccessAt
    ? new Date(status.lastSuccessAt).toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false })
    : null;

  return (
    <TooltipProvider delayDuration={150}>
      <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-[var(--ea-ink-muted)]">
        <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-[6px] border border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)] px-2.5 text-xs text-[var(--ea-ink-secondary)]">
          <Switch
            aria-label="启用 Pi 联网模型目录刷新"
            checked={status?.enabled ?? false}
            disabled={!status || busy || status.offline}
            onCheckedChange={(checked) => void update({ enabled: checked })}
          />
          <span className="whitespace-nowrap">Pi 目录自动刷新</span>
        </label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 px-2.5 text-xs"
          disabled={!status?.enabled || working || status?.offline}
          onClick={() => void update({ refresh: true })}
        >
          <RefreshCw className={working ? "size-3.5 animate-spin" : "size-3.5"} />
          {working ? "同步中…" : "立即刷新"}
        </Button>
        <span className="whitespace-nowrap tabular-nums text-[var(--ea-ink-subtle)]" title={`最近检查：${fullTime}`}>
          {shortTime ? `${shortTime} 已同步` : "尚未同步"}
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="模型目录刷新说明" className="size-6 text-[var(--ea-ink-subtle)] hover:text-[var(--ea-ink-primary)]">
              <CircleHelp className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="end" className="max-w-sm text-xs leading-5">
            {status?.offline
              ? "当前启用了 PI_OFFLINE，无法连接 pi.dev。"
              : "后台每 15 分钟自动从 pi.dev 同步内置供应商的模型目录。新同步的模型默认未启用，按需开启开关即可在治理与问数中使用。"}
          </TooltipContent>
        </Tooltip>
        {warning && <span role="alert" className="basis-full text-right text-xs text-[#b91c1c]">{warning}</span>}
      </div>
    </TooltipProvider>
  );
}
