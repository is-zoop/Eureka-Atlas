import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "flex h-9 w-full rounded-[6px] border border-[var(--ea-border-default)] bg-white px-3 py-2 text-sm font-normal text-[var(--ea-ink-primary)] outline-none transition-[border-color,box-shadow] placeholder:text-[var(--ea-ink-subtle)] hover:border-[var(--ea-border-strong)] focus-visible:border-[var(--ea-primary)] focus-visible:ring-[3px] focus-visible:ring-[var(--ea-focus-ring)] disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
  />
));
Input.displayName = "Input";
