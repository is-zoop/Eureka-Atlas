"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { AuthUser } from "@flarex/types";
import { Building2, Camera, CircleAlert, Hash, LockKeyhole, Mail, Phone, Save, Shield, UserRound } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { normalizeAvatar } from "@/lib/profile-avatar";
import { updateProfileAvatar } from "@/lib/profile";
import { updateAuthUser } from "@/lib/auth";
import { PasswordDialog } from "./password-dialog";
import { ProfileInfo } from "./profile-info";

export function PersonalSettings({ user }: { user: AuthUser }) {
  const [avatar, setAvatar] = useState(user.avatar_url ?? ""), [message, setMessage] = useState(""), [error, setError] = useState("");
  const [saving, setSaving] = useState(false), [processing, setProcessing] = useState(false), [passwordOpen, setPasswordOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null), imageJob = useRef(0), request = useRef<AbortController | null>(null);
  useEffect(() => { setAvatar(user.avatar_url ?? ""); }, [user.avatar_url]);
  useEffect(() => () => { imageJob.current++; request.current?.abort(); }, []);
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    const ticket = ++imageJob.current;
    setProcessing(true); setMessage(""); setError("");
    try {
      const result = await normalizeAvatar(file);
      if (ticket === imageJob.current) { setAvatar(result); setMessage("头像已处理，点击“保存头像”后生效。"); }
    } catch (cause) { if (ticket === imageJob.current) setError(cause instanceof Error ? cause.message : "无法处理图片，请选择其他头像。"); }
    finally { if (ticket === imageJob.current) setProcessing(false); }
  };
  const save = async () => {
    if (request.current || processing) return;
    const controller = new AbortController(); request.current = controller;
    setSaving(true); setMessage(""); setError("");
    try {
      const updated = await updateProfileAvatar(avatar || null, controller.signal);
      if (!controller.signal.aborted) { updateAuthUser(updated); setAvatar(updated.avatar_url ?? ""); setMessage("头像已同步到 Haze。"); }
    } catch (cause) { if (!controller.signal.aborted && (cause as Error).name !== "AbortError") setError(cause instanceof Error ? cause.message : "保存头像失败，请重试。"); }
    finally { if (!controller.signal.aborted) setSaving(false); if (request.current === controller) request.current = null; }
  };
  return (
    <div className="divide-y divide-[var(--ea-border-subtle)]">
      <section className="space-y-3 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <button
              type="button"
              aria-label="选择头像图片"
              disabled={saving || processing}
              onClick={() => input.current?.click()}
              className="group relative size-16 shrink-0 cursor-pointer overflow-hidden rounded-full border border-[var(--ea-border-default)] transition-colors hover:border-[var(--ea-primary)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Avatar className="size-full">
                {avatar && <AvatarImage src={avatar} alt={user.name} className="object-cover" />}
                <AvatarFallback className="bg-[#172B4D] text-lg font-semibold text-white">{user.name.substring(0, 1).toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="absolute inset-0 flex items-center justify-center bg-slate-900/50 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                <Camera className="size-4" />
              </span>
            </button>
            <input ref={input} aria-label="上传头像" type="file" accept="image/jpeg,image/png,image/webp" disabled={saving || processing} className="hidden" onChange={event => void choose(event)} />
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-[var(--ea-ink-primary)]">{user.name}</p>
              <p className="mt-0.5 truncate text-xs text-[var(--ea-ink-muted)]">{user.email || "未设置邮箱"}</p>
              <p className="mt-1 text-xs text-[var(--ea-ink-subtle)]">点击头像上传（JPG / PNG / WebP，≤ 5 MB，自动居中裁剪为 256×256）</p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button size="sm" disabled={saving || processing || avatar === (user.avatar_url ?? "")} onClick={() => void save()}>
              <Save className="size-3.5" />
              {saving ? "正在保存…" : processing ? "处理头像中…" : "保存头像"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPasswordOpen(true)}>
              <LockKeyhole className="size-3.5" />
              修改密码
            </Button>
          </div>
        </div>
        {error && <Alert variant="destructive"><CircleAlert /><AlertDescription>{error}</AlertDescription></Alert>}
        {message && <p role="status" className="text-xs text-[var(--ea-primary)]">{message}</p>}
      </section>

      <section className="px-6 py-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--ea-ink-primary)]">基本信息</h2>
          <span className="text-xs text-[var(--ea-ink-subtle)]">由 Haze 统一维护，如需修改请联系管理员</span>
        </div>
        <div className="grid grid-cols-1 gap-x-12 md:grid-cols-2">
          <ProfileInfo label="姓名" value={user.name} icon={<UserRound className="size-3.5" />} />
          <ProfileInfo label="工号" value={user.member_no} tabular icon={<Hash className="size-3.5" />} />
          <ProfileInfo label="手机号" value={user.phone} tabular icon={<Phone className="size-3.5" />} />
          <ProfileInfo label="邮箱" value={user.email} icon={<Mail className="size-3.5" />} />
          <ProfileInfo label="部门" value={user.department} icon={<Building2 className="size-3.5" />} />
          <ProfileInfo label="角色" value={user.role_name} icon={<Shield className="size-3.5" />} />
        </div>
      </section>

      <PasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
    </div>
  );
}
