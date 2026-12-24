"use client";

// Secrets are fetched only for an explicit copy/reset and disappear when this tab is unmounted.
import { useEffect, useRef, useState } from "react";
import type { PersonalCredential, PersonalCredentialSecret } from "@flarex/types";
import { CalendarClock, Check, CircleAlert, Copy, EyeOff, KeyRound, RefreshCw } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getPersonalCredential, resetPersonalCredential, revealPersonalCredential } from "@/lib/profile";
import { ProfileInfo } from "./profile-info";

function metadata(value: PersonalCredentialSecret): PersonalCredential {
  return { id: value.id, name: value.name, masked_key: value.masked_key, created_at: value.created_at, updated_at: value.updated_at };
}
const formatTime = (value?: string) => value ? new Date(value).toLocaleString("zh-CN", { hour12: false }) : "—";

export function PersonalCredentialPanel() {
  const [credential, setCredential] = useState<PersonalCredential | null>(null), [secret, setSecret] = useState("");
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [copied, setCopied] = useState(false), [confirm, setConfirm] = useState(false), [retry, setRetry] = useState(0);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController(); request.current = controller;
    setLoading(true); setError("");
    void getPersonalCredential(controller.signal)
      .then(value => { if (!controller.signal.aborted) setCredential(value); })
      .catch((cause: Error) => { if (!controller.signal.aborted && cause.name !== "AbortError") setError(cause.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); if (request.current === controller) request.current = null; });
    return () => { controller.abort(); request.current?.abort(); };
  }, [retry]);
  const copy = async () => {
    if (request.current) return;
    if (!navigator.clipboard?.writeText) { setError("复制凭证需要 HTTPS 和浏览器剪贴板权限。"); return; }
    const controller = new AbortController(); request.current = controller;
    setLoading(true); setCopied(false); setError("");
    try {
      const value = await revealPersonalCredential(controller.signal);
      controller.signal.throwIfAborted();
      await navigator.clipboard.writeText(value.key);
      if (!controller.signal.aborted) { setCredential(metadata(value)); setCopied(true); }
    } catch (cause) { if (!controller.signal.aborted && (cause as Error).name !== "AbortError") setError("复制失败，请检查网络、HTTPS 和浏览器剪贴板权限后重试。"); }
    finally { if (!controller.signal.aborted) setLoading(false); if (request.current === controller) request.current = null; }
  };
  const reset = async () => {
    if (request.current) return;
    const controller = new AbortController(); request.current = controller;
    setLoading(true); setError(""); setCopied(false); setSecret("");
    try {
      const value = await resetPersonalCredential(controller.signal);
      if (!controller.signal.aborted) { setCredential(metadata(value)); setSecret(value.key); setConfirm(false); }
    } catch (cause) { if (!controller.signal.aborted && (cause as Error).name !== "AbortError") setError(cause instanceof Error ? cause.message : "重置凭证失败，请重试。"); }
    finally { if (!controller.signal.aborted) setLoading(false); if (request.current === controller) request.current = null; }
  };
  return (
    <div className="divide-y divide-[var(--ea-border-subtle)]">
      <section className="space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[var(--ea-ink-primary)]">个人服务访问凭证</h2>
          <Button size="sm" variant="outline" disabled={loading || !credential} onClick={() => { setError(""); setConfirm(true); }}>
            <RefreshCw className="size-3.5" />
            重置凭证
          </Button>
        </div>

        {error && <Alert variant="destructive"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}

        {!credential ? (
          <div className="space-y-3 py-4 text-sm text-[var(--ea-ink-muted)]">
            {loading ? <p role="status">正在读取 Haze 个人凭证…</p> : <Button size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>重新读取</Button>}
          </div>
        ) : (
          <div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div
                aria-label={secret ? "完整个人凭证" : "已隐藏的个人凭证"}
                className={`min-h-9 min-w-0 flex-1 select-all break-all rounded-[6px] border px-3 py-2 font-mono text-[13px] leading-5 ${
                  secret
                    ? "border-amber-200 bg-amber-50/70 text-amber-900"
                    : "border-[var(--ea-border-default)] bg-slate-50/80 text-[var(--ea-ink-primary)]"
                }`}
              >
                {secret || credential.masked_key}
              </div>
              <Button size="sm" disabled={loading} onClick={() => void copy()}>
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                {copied ? "已复制" : "复制凭证"}
              </Button>
              {secret && (
                <Button size="sm" variant="ghost" onClick={() => setSecret("")}>
                  <EyeOff className="size-3.5" />
                  隐藏
                </Button>
              )}
            </div>
            <p className="mt-2 text-xs text-[var(--ea-ink-muted)]">
              {secret ? "新凭证当前可见；离开此页签或刷新后自动隐藏。" : "默认仅显示掩码，点击「复制凭证」按需获取；重置后旧凭证立即失效。"}
            </p>
          </div>
        )}
      </section>

      {credential && (
        <section className="space-y-4 px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--ea-ink-primary)]">凭证信息</h2>
            <span className="text-xs text-[var(--ea-ink-subtle)]">由 Haze 统一签发与管理</span>
          </div>
          <div className="grid grid-cols-1 gap-x-10 md:grid-cols-3">
            <ProfileInfo label="凭证名称" value={credential.name} icon={<KeyRound className="size-3.5" />} />
            <ProfileInfo label="创建时间" value={formatTime(credential.created_at)} tabular icon={<CalendarClock className="size-3.5" />} />
            <ProfileInfo label="最近重置" value={formatTime(credential.updated_at)} tabular icon={<RefreshCw className="size-3.5" />} />
          </div>
          <div className="space-y-2 rounded-[6px] border border-[var(--ea-border-subtle)] bg-slate-50/70 px-3.5 py-3 text-xs text-[var(--ea-ink-secondary)]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-14 shrink-0 text-[var(--ea-ink-muted)]">适用范围</span>
              <span className="inline-flex h-5 items-center rounded-[4px] border border-[var(--ea-border-default)] bg-white px-2 text-[11px] font-medium text-[var(--ea-ink-primary)]">Haze 个人服务</span>
              <span className="inline-flex h-5 items-center rounded-[4px] border border-[var(--ea-border-default)] bg-white px-2 text-[11px] font-medium text-[var(--ea-ink-primary)]">FlareX MCP</span>
              <span className="inline-flex h-5 items-center rounded-[4px] border border-[var(--ea-border-default)] bg-white px-2 text-[11px] font-medium text-[var(--ea-ink-primary)]">FlareX 开放 API（管理员）</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="w-14 shrink-0 font-semibold text-[var(--ea-ink-primary)]">安全提示</span>
              <span className="min-w-0 flex-1 font-semibold leading-5 text-[var(--ea-ink-primary)]">不延长网页登录时长；退出登录或修改密码不会撤销凭证，需重置凭证或停用账号。</span>
            </div>
          </div>
        </section>
      )}

      <Dialog open={confirm} onOpenChange={next => { if (!loading) setConfirm(next); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>确认重置个人凭证？</DialogTitle>
            <DialogDescription>旧凭证将立即失效，所有使用它访问 Haze 服务的客户端都需要更新。此操作不会修改你的登录密码。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={loading} onClick={() => setConfirm(false)}>取消</Button>
            <Button disabled={loading} onClick={() => void reset()}>{loading ? "正在重置…" : "确认重置"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
