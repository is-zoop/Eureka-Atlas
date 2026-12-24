import * as React from "react";
import { cn } from "@/lib/utils";

export function DataTable({
  className,
  children,
  freezeLastColumn = false,
  scrollable = true,
  tableClassName,
}: React.HTMLAttributes<HTMLDivElement> & { freezeLastColumn?: boolean; scrollable?: boolean; tableClassName?: string }) {
  return (
    <div
      className={cn(
        "shadcn-scrollbar rounded-[8px] border border-[var(--ea-border-default)] bg-white",
        scrollable ? "w-full overflow-x-auto" : "w-max min-w-full overflow-visible",
        className,
      )}
    >
      <table
        className={cn(
          "flarex-table min-w-[900px] w-full text-left text-sm tabular-nums",
          tableClassName,
          freezeLastColumn &&
            "[&_thead_th:last-child]:sticky [&_thead_th:last-child]:right-0 [&_thead_th:last-child]:z-30 [&_thead_th:last-child]:shadow-[-6px_0_10px_-8px_rgba(16,32,56,0.18)] [&_tbody_td:last-child]:sticky [&_tbody_td:last-child]:right-0 [&_tbody_td:last-child]:z-20 [&_tbody_td:last-child]:bg-white [&_tbody_td:last-child]:shadow-[-6px_0_10px_-8px_rgba(16,32,56,0.14)] [&_tbody_tr:hover_td:last-child]:bg-[var(--ea-bg-hover)]",
        )}
      >
        {children}
      </table>
    </div>
  );
}

export const DataTableHead = ({
  className,
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement>) => (
  <th
    className={cn(
      "sticky top-0 z-10 h-8 whitespace-nowrap border-b border-[var(--ea-border-default)] bg-[var(--ea-bg-table-head)] px-3.5 text-xs font-medium tracking-[0.01em] text-[var(--ea-ink-muted)]",
      className,
    )}
    {...props}
  />
);

export const DataTableCell = ({
  className,
  ...props
}: React.TdHTMLAttributes<HTMLTableCellElement>) => (
  <td
    className={cn(
      "border-b border-[var(--ea-border-subtle)] px-3.5 py-[5px] align-middle text-sm font-normal text-[var(--ea-ink-secondary)] [tbody_tr:last-child_&]:border-b-0",
      className,
    )}
    {...props}
  />
);
