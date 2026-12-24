"use client";

import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type ComboboxOption = {
  value: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
};
export type ComboboxGroup = {
  label: string;
  icon?: React.ReactNode;
  options: ComboboxOption[];
};

type ComboboxProps = {
  value: string;
  onValueChange: (value: string) => void;
  options: ComboboxOption[];
  groups?: ComboboxGroup[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  inputClassName?: string;
  menuClassName?: string;
  disabled?: boolean;
  searchable?: boolean;
  checkPosition?: "start" | "end";
  menuPlacement?: "bottom" | "top";
  triggerIcon?: React.ReactNode;
  triggerLabelPrefix?: string;
  "aria-label"?: string;
};

function optionText(option: ComboboxOption) {
  return option.description ? `${option.label} · ${option.description}` : option.label;
}

function OptionLabel({ option }: { option: ComboboxOption }) {
  return option.description ? (
    <span className="flex min-w-0 items-baseline gap-1.5">
      <span className="min-w-0 max-w-[78%] shrink-0 truncate">{option.label}</span>
      <span className="min-w-0 truncate text-xs font-normal text-[var(--ea-ink-subtle)]">{option.description}</span>
    </span>
  ) : <span className="min-w-0 truncate">{option.label}</span>;
}

export function Combobox({
  value,
  onValueChange,
  options,
  groups,
  placeholder = "请选择",
  searchPlaceholder = "搜索选项…",
  emptyText = "未找到匹配选项。",
  className,
  inputClassName,
  menuClassName,
  disabled = false,
  searchable = true,
  checkPosition = "end",
  menuPlacement = "bottom",
  triggerIcon,
  triggerLabelPrefix,
  "aria-label": ariaLabel,
}: ComboboxProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const selected = options.find((option) => option.value === value);
  const normalizedQuery = query.trim().toLowerCase();
  const matches = (option: ComboboxOption) => optionText(option).toLowerCase().includes(normalizedQuery);
  const visibleOptions = searchable ? options.filter(matches) : options;
  const visibleGroups = groups?.map((group) => ({ ...group, options: searchable ? group.options.filter(matches) : group.options })).filter((group) => group.options.length);
  const decoratedSelection = !open && selected?.description;

  const choose = (nextValue: string) => {
    onValueChange(nextValue);
    setQuery("");
    setOpen(false);
  };
  const optionRow = (option: ComboboxOption, indentClass?: string) => {
    const checked = option.value === value;
    const check = checked ? <Check className="size-3.5 shrink-0 text-[var(--ea-primary)]" /> : <span className="size-3.5 shrink-0" />;
    return (
      <Button
        key={option.value}
        type="button"
        role="option"
        aria-selected={checked}
        title={option.description ? optionText(option) : undefined}
        disabled={option.disabled}
        onClick={() => choose(option.value)}
        variant="ghost"
        size="sm"
        className={cn(
          "flex h-8 w-full items-center gap-2 rounded-[5px] px-2 text-left text-xs",
          indentClass,
          checked
            ? "bg-[var(--ea-nav-active-bg)] font-medium text-[var(--ea-nav-active-fg)] hover:bg-[var(--ea-nav-active-bg)] hover:text-[var(--ea-nav-active-fg)]"
            : "font-normal text-[var(--ea-ink-secondary)] hover:bg-[var(--ea-bg-hover)] hover:text-[var(--ea-ink-primary)]",
          checkPosition === "start" ? "justify-start" : "justify-between",
        )}
      >
        {checkPosition === "start" && check}
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {option.icon && <span className="inline-flex shrink-0 items-center">{option.icon}</span>}
          <OptionLabel option={option} />
        </span>
        {checkPosition === "end" && check}
      </Button>
    );
  };

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Anchor asChild>
        <div ref={rootRef} className={cn("relative", className)}>
      {searchable ? (
        <Input
          ref={inputRef}
          role="combobox"
          aria-label={ariaLabel ?? placeholder}
          aria-expanded={open}
          value={open ? query : selected ? optionText(selected) : ""}
          title={decoratedSelection ? optionText(selected) : undefined}
          placeholder={open ? searchPlaceholder : placeholder}
          disabled={disabled}
          onFocus={() => { setQuery(""); setOpen(true); }}
          onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
          onKeyDown={(event) => { if (event.key === "Escape") { setOpen(false); event.currentTarget.blur(); } }}
          className={cn("h-full pr-9 font-sans text-sm", decoratedSelection && "text-transparent", inputClassName)}
        />
      ) : (
        <Button
          type="button"
          role="combobox"
          aria-label={ariaLabel ?? placeholder}
          aria-expanded={open}
          disabled={disabled}
          onClick={() => setOpen((current) => !current)}
          variant="ghost"
          className={cn("h-full w-full justify-start gap-1.5 rounded-[6px] px-2 text-sm font-normal text-[var(--ea-ink-secondary)] hover:bg-[var(--ea-bg-hover)]", inputClassName)}
        >
          {(triggerIcon ?? selected?.icon) && <span className="inline-flex shrink-0 items-center">{triggerIcon ?? selected?.icon}</span>}
          <span className="min-w-0 truncate">{selected ? `${triggerLabelPrefix ?? ""}${selected.label}` : placeholder}</span>
          <ChevronDown className="size-3.5 shrink-0 text-slate-400" />
        </Button>
      )}
      {searchable && decoratedSelection && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 right-9 flex min-w-0 items-center text-sm">
          <OptionLabel option={selected} />
        </div>
      )}
      {searchable && <ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2 text-slate-400" />}
        </div>
      </PopoverPrimitive.Anchor>
      {open && <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          role="listbox"
          align="start"
          side={menuPlacement}
          sideOffset={4}
          collisionPadding={8}
          onOpenAutoFocus={event => event.preventDefault()}
          onCloseAutoFocus={event => event.preventDefault()}
          onInteractOutside={event => { if (rootRef.current?.contains(event.detail.originalEvent.target as Node)) event.preventDefault(); }}
          className={cn("shadcn-scrollbar z-50 max-h-[min(15rem,var(--radix-popover-content-available-height))] w-[var(--radix-popover-trigger-width)] overflow-auto rounded-[8px] border border-[var(--ea-border-default)] bg-white p-1 shadow-[var(--ea-shadow-float)] outline-none", menuClassName)}
        >
          {(visibleGroups ? visibleGroups.length : visibleOptions.length) ? (visibleGroups ? visibleGroups.flatMap((group) => [<p key={group.label} className="flex items-center gap-1.5 px-2 pb-1 pt-2 text-xs font-medium text-[var(--ea-ink-muted)] first:pt-1">{group.icon && <span className="inline-flex shrink-0 items-center">{group.icon}</span>}<span className="truncate">{group.label}</span></p>, ...group.options.map((option) => optionRow(option, group.icon ? "pl-7" : "pl-4"))]) : visibleOptions.map((option) => optionRow(option))) : <p className="px-2 py-6 text-center text-sm text-[var(--ea-ink-muted)]">{emptyText}</p>}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>}
    </PopoverPrimitive.Root>
  );
}
