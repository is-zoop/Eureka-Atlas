import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { TableRelationship } from "@flarex/types";
import { Button } from "@/components/ui/button";
import { TableRelationshipDialog, type RelationshipColumn, type RelationshipTable } from "./table-relationship-dialog";
import { TableRelationshipGraph, type IncomingRelationship } from "./table-relationship-graph";
import { api } from "@/lib/api";

type Catalog = { sourceName: string; targets: RelationshipTable[]; incoming: IncomingRelationship[] };

export function TableRelationships({
  tableId, businessName, columns, relationships, linkedRelationship, onChange, disabled,
}: {
  tableId: string;
  businessName: string;
  columns: RelationshipColumn[];
  relationships: TableRelationship[];
  linkedRelationship: { targetId: string; published?: TableRelationship; dismiss: () => void } | null;
  onChange: (relationships: TableRelationship[]) => void;
  disabled: boolean;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [localEditor, setLocalEditor] = useState<{ initial: TableRelationship | null } | null>(null);
  const panel = useRef<HTMLElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api<Catalog>(`/governance/workspaces/by-table/${encodeURIComponent(tableId)}/relationship-catalog`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setCatalog(result);
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [tableId, attempt]);

  const sourceName = businessName.trim() || catalog?.sourceName || "当前表";
  const targets = catalog?.targets ?? [];
  const linked = linkedRelationship && (
    relationships.find((entry) => entry.targetTableId === linkedRelationship.targetId) ?? linkedRelationship.published
  );
  const editor = localEditor ?? (linked ? { initial: linked } : null);
  const open = (button: HTMLButtonElement, initial: TableRelationship | null) => {
    opener.current = button;
    setLocalEditor({ initial });
  };
  const close = () => {
    setLocalEditor(null);
    linkedRelationship?.dismiss();
  };

  return (
    <section ref={panel} aria-label="表关联画布" className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border border-border bg-[var(--ea-bg-canvas)]">
      <div className="flex items-center gap-2 border-b border-border bg-background px-3 py-2">
        {catalog && linkedRelationship && !linked && (
          <p role="status" className="text-sm text-muted-foreground">这条关联已移除。</p>
        )}
        <Button type="button" size="sm" className="ml-auto" ref={addButton} disabled={disabled || !catalog} onClick={(event) => open(event.currentTarget, null)}>
          <Plus className="size-4" />添加关联
        </Button>
      </div>
      <div
        className="min-h-0 flex-1 overflow-auto"
        style={{ backgroundImage: "radial-gradient(circle, var(--ea-border-strong) 0.75px, transparent 1px)", backgroundSize: "16px 16px" }}
      >
        {catalog ? (
          <TableRelationshipGraph
            tableId={tableId}
            sourceName={sourceName}
            sourcePhysicalName={catalog.sourceName}
            targets={targets}
            relationships={relationships}
            incoming={catalog.incoming}
            disabled={disabled}
            paused={Boolean(editor)}
            onEdit={open}
          />
        ) : (
          <div className="grid min-h-full place-items-center px-3 py-6 sm:px-8">
            {error ? (
              <div role="alert" className="flex flex-wrap items-center justify-center gap-2 rounded-md bg-background p-3 text-sm text-destructive">
                {error}
                <Button size="sm" variant="outline" onClick={() => { setError(""); setAttempt((current) => current + 1); }}>重试</Button>
              </div>
            ) : (
              <p role="status" className="rounded-md bg-background px-3 py-2 text-sm text-muted-foreground">正在加载表关联…</p>
            )}
          </div>
        )}
      </div>
      {catalog && editor && (
        <TableRelationshipDialog
          key={editor.initial?.targetTableId ?? "new"}
          anchor={panel}
          sourceName={sourceName}
          sourceColumns={columns}
          targets={targets}
          relationships={relationships}
          initial={editor.initial}
          onClose={close}
          onReturnFocus={() => (opener.current?.isConnected ? opener.current : addButton.current)?.focus()}
          onConfirm={(relationship) => {
            const original = relationships.find((current) => current.targetTableId === editor.initial?.targetTableId);
            onChange(original
              ? relationships.map((current) => current === original ? relationship : current)
              : [...relationships, relationship]);
            close();
          }}
          onRemove={() => {
            onChange(relationships.filter((current) => current.targetTableId !== editor.initial?.targetTableId));
            close();
          }}
        />
      )}
    </section>
  );
}
