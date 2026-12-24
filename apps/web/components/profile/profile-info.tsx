import type { ReactNode } from "react";

export function ProfileInfo({
  label,
  value,
  tabular,
  icon,
}: {
  label: string;
  value?: string | null;
  tabular?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 border-b border-[var(--ea-border-subtle)] py-3.5">
      <span className="flex w-20 shrink-0 items-center gap-2 text-[13px] font-normal text-[var(--ea-ink-muted)]">
        {icon && <span className="text-[var(--ea-ink-subtle)]">{icon}</span>}
        <span>{label}</span>
      </span>
      <span
        className={`min-w-0 flex-1 truncate text-sm font-medium text-[var(--ea-ink-primary)]${tabular ? " tabular-nums" : ""}`}
        title={value || "—"}
      >
        {value || "—"}
      </span>
    </div>
  );
}
