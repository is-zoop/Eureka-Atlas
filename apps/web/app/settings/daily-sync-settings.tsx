"use client";

import { useEffect, useState, type FormEvent } from "react";
import { RefreshCw, Save } from "lucide-react";
import type { DailySyncSchedule } from "@flarex/types";
import { FloatingAlert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";

const hourOptions: ComboboxOption[] = Array.from({ length: 24 }, (_, hour) => {
  const value = String(hour).padStart(2, "0");
  return { value, label: `${value} 时` };
});

const minuteOptions: ComboboxOption[] = Array.from({ length: 60 }, (_, minute) => {
  const value = String(minute).padStart(2, "0");
  return { value, label: `${value} 分` };
});

function splitTime(value: string | undefined): [string, string] {
  const [rawHour = "03", rawMinute = "00"] = (value ?? "03:00").split(":");
  return [rawHour.padStart(2, "0"), rawMinute.padStart(2, "0")];
}

export function DailySyncSettings() {
  const [schedule, setSchedule] = useState<DailySyncSchedule>();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<DailySyncSchedule>("/settings/daily-sync", { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setSchedule(data); })
      .catch((error: Error) => { if (!controller.signal.aborted) setMessage({ text: error.message, error: true }); });
    return () => controller.abort();
  }, [attempt]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!schedule || saving) return;
    setSaving(true);
    setMessage(undefined);
    try {
      const { enabled, time } = schedule;
      setSchedule(await api<DailySyncSchedule>("/settings/daily-sync", {
        method: "PUT",
        body: JSON.stringify({ enabled, time }),
      }));
      setMessage({ text: "定时同步配置已保存。" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "保存失败。", error: true });
    } finally {
      setSaving(false);
    }
  }

  const last = schedule?.lastRun;
  const [selectedHour, selectedMinute] = splitTime(schedule?.time);
  const timeTriggerClass =
    "justify-between border border-[var(--ea-border-default)] bg-white px-2.5 tabular-nums text-[var(--ea-ink-primary)] hover:border-[var(--ea-border-strong)] hover:bg-white";

  return (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border-[var(--ea-border-default)] shadow-none">
      {message && <FloatingAlert key={message.text} type={message.error ? "error" : "success"}>{message.text}</FloatingAlert>}

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--ea-border-subtle)] px-4 py-2.5">
        <div className="flex items-center gap-2">
          {schedule ? (
            <Badge
              className={
                schedule.enabled
                  ? "border-[#c2e5d2] bg-[#edf8f2] tabular-nums text-[#146c43]"
                  : "border-[#dce1ea] bg-[#f1f3f7] text-[var(--ea-ink-muted)]"
              }
            >
              <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
              {schedule.enabled ? `已开启 · 每日 ${schedule.time}` : "未开启"}
            </Badge>
          ) : (
            <span className="text-xs text-[var(--ea-ink-subtle)]">正在读取状态…</span>
          )}
        </div>
        <Button type="submit" form="daily-sync-form" size="sm" className="h-8 px-3 text-xs" disabled={!schedule || saving}>
          <Save className="size-3.5" />
          {saving ? "保存中…" : "保存配置"}
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {schedule ? (
          <form id="daily-sync-form" onSubmit={save} className="divide-y divide-[var(--ea-border-subtle)]">
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div>
                <label htmlFor="daily-sync-enabled" className="block text-sm font-medium text-[var(--ea-ink-primary)]">
                  启用每日自动同步
                </label>
                <p className="mt-0.5 text-xs text-[var(--ea-ink-muted)]">同步已选数据空间元数据并保存每日存储快照</p>
              </div>
              <Switch
                id="daily-sync-enabled"
                checked={schedule.enabled}
                disabled={saving}
                onCheckedChange={(enabled) => setSchedule({ ...schedule, enabled })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div>
                <label htmlFor="daily-sync-time" className="block text-sm font-medium text-[var(--ea-ink-primary)]">
                  执行时间
                </label>
                <p className="mt-0.5 text-xs text-[var(--ea-ink-muted)]">若保存时已过当日时间，将于次日生效</p>
              </div>
              <div className="flex items-center gap-1.5">
                <Combobox
                  aria-label="执行小时"
                  searchable={false}
                  className="h-8 w-[92px]"
                  menuClassName="w-[108px]"
                  inputClassName={timeTriggerClass}
                  value={selectedHour}
                  options={hourOptions}
                  disabled={saving}
                  onValueChange={(hour) => setSchedule({ ...schedule, time: `${hour}:${selectedMinute}` })}
                />
                <span className="text-sm font-medium text-[var(--ea-ink-subtle)]" aria-hidden="true">:</span>
                <Combobox
                  aria-label="执行分钟"
                  searchable={false}
                  className="h-8 w-[92px]"
                  menuClassName="w-[108px]"
                  inputClassName={timeTriggerClass}
                  value={selectedMinute}
                  options={minuteOptions}
                  disabled={saving}
                  onValueChange={(minute) => setSchedule({ ...schedule, time: `${selectedHour}:${minute}` })}
                />
                <Badge className="ml-1 border-[var(--ea-border-default)] bg-[var(--ea-bg-subtle)] text-[var(--ea-ink-muted)]">北京时间</Badge>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 bg-[#fafbfd] px-5 py-3.5">
              <div>
                <p className="text-xs font-medium text-[var(--ea-ink-secondary)]">最近一次执行</p>
                <p className="mt-0.5 text-xs tabular-nums text-[var(--ea-ink-muted)]">
                  {last ? (
                    <>
                      <time dateTime={last.day}>{last.day}</time>
                      {" · "}
                      {last.finished
                        ? last.spaces ? `已采集 ${last.captured} / ${last.spaces} 个数据空间` : "没有已选中的数据空间"
                        : "尚未完成"}
                    </>
                  ) : "暂无执行记录"}
                </p>
              </div>
              <Badge
                className={
                  last?.finished
                    ? "border-[#c2e5d2] bg-[#edf8f2] text-[#146c43]"
                    : last
                      ? "border-[#c5daf7] bg-[#eef4fc] text-[#0f52ba]"
                      : "border-[#dce1ea] bg-[#f1f3f7] text-[var(--ea-ink-muted)]"
                }
              >
                <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                {last ? (last.finished ? "已完成" : "进行中") : "暂无记录"}
              </Badge>
            </div>
          </form>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 py-14 text-xs text-[var(--ea-ink-muted)]">
            {!message ? (
              <p role="status">正在加载同步配置…</p>
            ) : (
              <>
                <p role="alert" className="text-[#b91c1c]">{message.text}</p>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setMessage(undefined); setAttempt((value) => value + 1); }}>
                  <RefreshCw className="size-3.5" />
                  重试
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
