"use client";

import { useEffect, useState } from "react";
import { RefreshCw, RotateCcw, Save } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";

type PromptSetting = { prompt: string; defaultPrompt: string; customized: boolean };

export function AskPromptSettings() {
  const [setting, setSetting] = useState<PromptSetting | null>(null);
  const [prompt, setPrompt] = useState("");
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void api<PromptSetting>("/settings/ask-prompt")
      .then((next) => { if (!cancelled) { setSetting(next); setPrompt(next.prompt); } })
      .catch((cause: Error) => { if (!cancelled) setMessage({ error: true, text: cause.message }); });
    return () => { cancelled = true; };
  }, [reload]);

  const save = async () => {
    setWorking(true);
    try {
      const next = await api<PromptSetting>("/settings/ask-prompt", { method: "PUT", body: JSON.stringify({ prompt }) });
      setSetting(next); setPrompt(next.prompt); setMessage({ error: false, text: "智能问数提示词已保存，将用于后续问数调用。" });
    } catch (cause) { setMessage({ error: true, text: cause instanceof Error ? cause.message : "保存失败" }); }
    finally { setWorking(false); }
  };
  const reset = async () => {
    setWorking(true);
    try {
      const next = await api<PromptSetting>("/settings/ask-prompt", { method: "DELETE" });
      setSetting(next); setPrompt(next.prompt); setMessage({ error: false, text: "已恢复默认智能问数提示词。" });
    } catch (cause) { setMessage({ error: true, text: cause instanceof Error ? cause.message : "恢复失败" }); }
    finally { setWorking(false); }
  };

  return (
    <Card className="rounded-[8px] border-[var(--ea-border-default)] shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ea-border-subtle)] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-[var(--ea-ink-primary)]">智能问数系统提示词</h2>
          {setting && (
            <Badge className={setting.customized ? "border-[#f5dbb0] bg-[#fef7ea] text-[#9a5b13]" : "border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)] text-[var(--ea-ink-muted)]"}>
              {setting.customized ? "已自定义" : "使用默认"}
            </Badge>
          )}
        </div>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" className="h-8 text-xs" disabled={working || !setting?.customized} onClick={() => void reset()}>
            <RotateCcw className="size-3.5" />
            恢复默认
          </Button>
          <Button type="button" size="sm" className="h-8 text-xs" disabled={working || !setting || !prompt.trim()} onClick={() => void save()}>
            <Save className="size-3.5" />
            保存提示词
          </Button>
        </div>
      </div>
      <CardContent className="space-y-2.5 p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ea-ink-muted)]">
          <span>可用变量：</span>
          <code className="rounded border border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ea-primary)]">{"{{current_date}}"}</code>
          <span>运行日期</span>
          <code className="ml-1 rounded border border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ea-primary)]">{"{{table_count}}"}</code>
          <span>已选表数</span>
        </div>
        {message && (
          <div role={message.error ? "alert" : "status"} className={`flex items-center gap-2 text-xs ${message.error ? "text-[#b91c1c]" : "text-[#146c43]"}`}>
            <span>{message.text}</span>
            {!setting && (
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => { setMessage(null); setReload((value) => value + 1); }}>
                <RefreshCw className="size-3" />
                重试
              </Button>
            )}
          </div>
        )}
        <Textarea
          aria-label="智能问数系统提示词"
          className="min-h-[25rem] rounded-[6px] bg-[#fafbfd] font-mono text-xs leading-[1.7] focus-visible:bg-white"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          disabled={!setting || working}
          placeholder={message?.error && !setting ? "系统提示词加载失败" : "正在加载系统提示词…"}
        />
        <div className="flex justify-end text-xs tabular-nums text-[var(--ea-ink-subtle)]">
          <span>{prompt.length} 字符</span>
        </div>
      </CardContent>
    </Card>
  );
}
