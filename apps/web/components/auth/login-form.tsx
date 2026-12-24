"use client";

// Adapted from HazeToolPlat/frontend/src/components/LoginForm.tsx.
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CircleAlert, Eye, EyeOff, Loader2, LockKeyhole, Smartphone } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { loginDestination } from "@/lib/login-location";
import { login } from "@/lib/auth";
import styles from "./login.module.css";

export function LoginForm() {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!/^1\d{10}$/.test(phone.trim())) { setError("请输入有效的 11 位手机号。"); return; }
    if (password.length < 6 || password.length > 128) { setError("密码长度应为 6 至 128 位。"); return; }
    setSubmitting(true);
    try {
      await login(phone, password);
      router.replace(loginDestination(window.location));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "登录失败，请重试。");
      setSubmitting(false);
    }
  }

  const inputClass = "login-input h-auto rounded-none border-0 bg-transparent p-0 text-sm shadow-none focus-visible:border-transparent focus-visible:ring-0";
  const fieldClass = `${styles.field} flex items-center border border-[var(--ea-border-default)] bg-white transition-[border-color,box-shadow] hover:border-[var(--ea-border-strong)] focus-within:border-[var(--ea-primary)] focus-within:ring-[3px] focus-within:ring-[var(--ea-focus-ring)]`;

  return (
    <div className={styles.form}>
      <div className={styles.formHeader}>
        <p className={styles.eyebrow}>WELCOME BACK</p>
        <h1 className="font-bold tracking-tight text-slate-900">欢迎回来</h1>
        <p className={styles.description}>登录 FlareX，开启你的数据探索。</p>
      </div>
      <form onSubmit={handleSubmit} noValidate>
        <div className={styles.fieldGroup}>
          <Label htmlFor="phone" className="text-slate-700">手机号</Label>
          <div className={fieldClass}>
            <Smartphone aria-hidden="true" className="size-4 shrink-0 text-slate-400" />
            <Input id="phone" name="phone" type="tel" inputMode="numeric" maxLength={11} autoComplete="username" autoCapitalize="none" spellCheck={false} required value={phone} onChange={event => { setPhone(event.target.value); setError(""); }} placeholder="请输入 Haze 手机号" disabled={submitting} aria-invalid={Boolean(error)} aria-describedby={error ? "login-error" : undefined} className={inputClass} />
          </div>
        </div>
        <div className={styles.fieldGroup}>
          <Label htmlFor="password" className="text-slate-700">密码</Label>
          <div className={fieldClass}>
            <LockKeyhole aria-hidden="true" className="size-4 shrink-0 text-slate-400" />
            <Input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" minLength={6} maxLength={128} required value={password} onChange={event => { setPassword(event.target.value); setError(""); }} placeholder="请输入密码" disabled={submitting} aria-invalid={Boolean(error)} aria-describedby={error ? "login-error" : undefined} className={inputClass} />
            <Button type="button" variant="ghost" size="icon-sm" disabled={submitting} aria-label={showPassword ? "隐藏密码" : "显示密码"} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)} className="shrink-0 text-slate-400">
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </Button>
          </div>
        </div>
        {error && <Alert id="login-error" variant="destructive"><CircleAlert aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
        <Button
          type="submit"
          disabled={submitting}
          className="group w-full rounded-[10px] border border-[#1d3557]/80 bg-gradient-to-b from-[#182e52] to-[#102038] font-medium tracking-[0.01em] text-white shadow-[0_1px_2px_rgba(16,32,56,0.16),0_8px_18px_-6px_rgba(16,32,56,0.28)] transition-all duration-150 hover:from-[#1f3a66] hover:to-[#152a4a] hover:shadow-[0_2px_4px_rgba(16,32,56,0.18),0_10px_22px_-6px_rgba(16,32,56,0.34)] active:scale-[0.99]"
        >
          {submitting ? (
            <>
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              <span>正在登录…</span>
            </>
          ) : (
            <>
              <span>登录工作区</span>
              <ArrowRight aria-hidden="true" className="size-4 transition-transform duration-150 group-hover:translate-x-0.5" />
            </>
          )}
        </Button>
      </form>
    </div>
  );
}
