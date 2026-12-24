"use client";

import Link from "next/link";
import { canAccessPage, type AuthUser } from "@flarex/types";
import { usePathname } from "next/navigation";
import {
  Plug,
  ClipboardCheck,
  Database,
  LayoutDashboard,
  TableProperties,
  Settings,
  ChartNoAxesCombined,
  PanelsTopLeft,
  Bot,
  Play,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { FlareXMark } from "@/components/brand/flarex-mark";
import { UserMenu } from "@/components/layout/user-menu";

const navigation = [
  {
    href: "/",
    label: "数据看板",
    icon: LayoutDashboard,
    matches: (path: string) => path === "/",
  },
  {
    href: "/assets/tables",
    label: "数据资产",
    icon: TableProperties,
    matches: (path: string) => path.startsWith("/assets/tables"),
  },
  {
    href: "/governance/tasks",
    label: "治理任务",
    icon: ClipboardCheck,
    matches: (path: string) => path.startsWith("/governance"),
  },
  {
    href: "/semantic/metrics",
    label: "指标中心",
    icon: ChartNoAxesCombined,
    matches: (path: string) => path.startsWith("/semantic/metrics"),
  },
  {
    href: "/semantic/dimensions",
    label: "维度中心",
    icon: PanelsTopLeft,
    matches: (path: string) => path.startsWith("/semantic/dimensions"),
  },
  {
    href: "/query/ask",
    label: "智能问数",
    icon: Bot,
    matches: (path: string) => path.startsWith("/query/ask"),
  },
  {
    href: "/query/data",
    label: "数据查询",
    icon: Play,
    matches: (path: string) => path.startsWith("/query/data"),
  },
];

const managementNavigation = [
  { href: "/integrations/api", label: "集成中心", icon: Plug, matches: (path: string) => path === "/integrations" || path.startsWith("/integrations/") },
  { href: "/assets/sources", label: "数据源", icon: Database, matches: (path: string) => path.startsWith("/assets/sources") },
  { href: "/models", label: "AI 配置", icon: Bot, matches: (path: string) => path.startsWith("/models") },
  { href: "/settings", label: "系统设置", icon: Settings, matches: (path: string) => path.startsWith("/settings") },
];

const navItemClass = (active: boolean) =>
  cn(
    "relative flex items-center gap-2.5 rounded-[6px] px-2.5 py-[7px] text-sm transition-colors",
    active
      ? "bg-[var(--ea-nav-active-bg)] font-medium text-[var(--ea-nav-active-fg)] before:absolute before:left-0 before:top-[5px] before:bottom-[5px] before:w-[3px] before:rounded-[1px] before:bg-[var(--ea-nav-indicator)]"
      : "font-normal text-[var(--ea-ink-muted)] hover:bg-[var(--ea-bg-hover)] hover:text-[var(--ea-ink-primary)]",
  );

export function AppShell({ children, user }: { children: React.ReactNode; user: AuthUser }) {
  const pathname = usePathname();
  const visibleNavigation = navigation.filter((item) => canAccessPage(user.role_code, item.href));
  const visibleManagement = managementNavigation.filter((item) => canAccessPage(user.role_code, item.href));

  return (
    <div className="min-h-screen bg-[var(--ea-bg-canvas)] text-[var(--ea-ink-primary)]">
      <aside className="fixed bottom-0 left-0 z-20 w-[216px] border-r border-[var(--ea-border-default)] bg-[var(--ea-bg-sidebar)] px-2.5 pt-3 pb-2 lg:inset-y-0 lg:flex lg:flex-col lg:pt-4">
        <div className="hidden min-h-0 flex-1 overflow-y-auto pb-4 lg:block">
          <Link href="/" className="mb-6 flex items-center gap-2.5 px-2.5">
            <FlareXMark className="h-9 w-9 shrink-0" />
            <div className="min-w-0">
              <p className="text-base font-bold leading-tight tracking-tight text-[var(--ea-ink-primary)]">FlareX</p>
              <p className="mt-0.5 text-xs leading-tight text-[var(--ea-ink-subtle)]">数据语义治理平台</p>
            </div>
          </Link>
          <nav className="space-y-0.5">
            {visibleNavigation.map((item) => {
              const Icon = item.icon;
              const active = item.matches(pathname);
              return (
                <Link key={item.href} href={item.href} className={navItemClass(active)}>
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
          {visibleManagement.length > 0 && (
            <div className="mt-4 border-t border-[var(--ea-border-subtle)] pt-3.5">
              <p className="mb-1.5 px-2.5 text-xs font-normal text-[var(--ea-ink-subtle)]">
                管理
              </p>
              <nav className="space-y-0.5">
                {visibleManagement.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link key={item.href} href={item.href} className={navItemClass(item.matches(pathname))}>
                      <Icon className="h-4 w-4 shrink-0" />
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>
          )}
        </div>
        <UserMenu user={user} />
      </aside>
      <div className="lg:pl-[216px]">
        <div className="p-4 pb-24 lg:p-4">{children}</div>
      </div>
    </div>
  );
}
