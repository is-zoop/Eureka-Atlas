"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthUser } from "@flarex/types";
import { LogOut, MoreHorizontal, UserRound } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { loginLocation } from "@/lib/login-location";
import { logout } from "@/lib/auth";

// Adapted from Haze's Dashboard sidebar footer.
export function UserMenu({ user }: { user: AuthUser }) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  async function signOut() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError("");
    try {
      const destination = loginLocation(window.location);
      await logout();
      router.replace(destination);
    } catch (cause) {
      setLogoutError(cause instanceof Error ? cause.message : "退出失败，请重试。");
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div className="shrink-0 border-t border-[var(--ea-border-subtle)] pt-1.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={loggingOut ? "正在退出登录" : "用户菜单"}
            disabled={loggingOut}
            className="flex w-full cursor-pointer items-center justify-between rounded-[6px] px-1.5 py-1.5 text-left transition-colors hover:bg-[var(--ea-bg-hover)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ea-focus-ring)] disabled:cursor-wait disabled:opacity-60"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar className="h-8 w-8 rounded-[6px] border border-[var(--ea-border-default)]">
                {user.avatar_url && <AvatarImage src={user.avatar_url} alt={user.name} />}
                <AvatarFallback className="rounded-[6px] bg-[var(--ea-bg-muted)] text-xs font-medium text-[var(--ea-ink-primary)]">
                  {user.name.substring(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-sm font-medium text-[var(--ea-ink-primary)]" title={user.name}>
                  {user.name}
                </p>
                <p className="truncate text-xs text-[var(--ea-ink-muted)]" title={user.email ?? undefined}>
                  {user.email || "未设置邮箱"}
                </p>
              </div>
            </div>
            <MoreHorizontal size={14} className="ml-1 shrink-0 text-[var(--ea-ink-subtle)]" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" sideOffset={8} collisionPadding={12} className="w-56 rounded-[8px] p-1">
          <div className="mb-1 flex items-center gap-2.5 border-b border-[var(--ea-border-subtle)] p-2.5">
            <Avatar className="h-8 w-8 rounded-[6px] border border-[var(--ea-border-default)]">
              {user.avatar_url && <AvatarImage src={user.avatar_url} alt={user.name} />}
              <AvatarFallback className="rounded-[6px] bg-[var(--ea-bg-muted)] text-xs font-medium text-[var(--ea-ink-primary)]">
                {user.name.substring(0, 1).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-medium text-[var(--ea-ink-primary)]" title={user.name}>
                {user.name}
              </p>
              <p className="truncate text-xs text-[var(--ea-ink-muted)]" title={user.email ?? undefined}>
                {user.email || "未设置邮箱"}
              </p>
            </div>
          </div>
          <DropdownMenuItem asChild disabled={loggingOut} className="gap-2.5 p-2">
            <Link href="/profile"><UserRound size={14} aria-hidden="true" /><span>个人中心</span></Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={loggingOut}
            onSelect={() => { void signOut(); }}
            className="gap-2.5 p-2 text-rose-600 focus:bg-rose-50 focus:text-rose-600 data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
          >
            <LogOut size={14} aria-hidden="true" />
            <span>退出登录</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {logoutError && <p role="alert" className="px-1 pt-2 text-xs text-rose-600">{logoutError}</p>}
    </div>
  );
}
