import { useEffect, useState, type ReactNode } from "react";
import { CircleAlert, Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";

export function useDashboardQuery<T>(path: string, attempt = 0): { data?: T; error?: string } {
  const [result, setResult] = useState<{ path: string; attempt: number; data?: T; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setResult({ path, attempt, data }); })
      .catch((error: Error) => { if (!controller.signal.aborted) setResult({ path, attempt, error: error.message }); });
    return () => controller.abort();
  }, [path, attempt]);
  return result?.path === path && result.attempt === attempt ? result : {};
}

export function RequestError({ message, retry }: { message: string; retry: () => void }) {
  return <Alert variant="destructive"><CircleAlert /><AlertDescription className="flex items-center justify-between">
    {message}<Button variant="outline" size="xs" onClick={retry}>重试</Button>
  </AlertDescription></Alert>;
}

export function Hint({ label, children }: { label: string; children: ReactNode }) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button variant="ghost" size="icon-xs" className="size-5 text-[var(--ea-ink-muted)]" aria-label={label + "统计口径"}>
        <Info className="size-3.5" />
      </Button>
    </TooltipTrigger>
    <TooltipContent className="max-w-[min(20rem,85vw)]" collisionPadding={12}>{children}</TooltipContent>
  </Tooltip>;
}

export function Switcher<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void;
}) {
  return <ToggleGroup type="single" aria-label={label} value={value}
    onValueChange={v => { if (v) onChange(v as T); }}
    className="gap-0.5 bg-[var(--ea-bg-muted)] p-[3px]">
    {options.map(([key, title]) => <ToggleGroupItem key={key} value={key}
      className="h-6 rounded-[4px] border-0 bg-transparent px-2.5 text-xs first:rounded-l-[4px] last:rounded-r-[4px] data-[state=on]:bg-white data-[state=on]:text-[var(--ea-primary)] data-[state=on]:shadow-xs">
      {title}
    </ToggleGroupItem>)}
  </ToggleGroup>;
}
