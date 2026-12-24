import { Table2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { TableRelationship, TableRelationshipCardinality } from "@flarex/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { relationshipCardinalityLabels, type RelationshipTable } from "./table-relationship-dialog";
import { relationshipPaths, type Point } from "./table-relationship-geometry";

type Drag = { id: string; pointerId: number; pointer: Point; center: Point };
type CanvasSize = { width: number; height: number };
export type IncomingRelationship = { source: RelationshipTable; cardinality: TableRelationshipCardinality };
const nodeHeight = 56;
const nodeSpacing = 82;
const margin = 12;
const arrows: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

function useFloatingTime(active: boolean) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let previous: number | null = null;

    function tick(now: number) {
      if (previous === null) previous = now;
      const interval = now - previous;
      if (interval >= 32) {
        previous = now;
        setElapsed((current) => current + Math.min(interval, 64));
      }
      frame = requestAnimationFrame(tick);
    }

    function schedule() {
      cancelAnimationFrame(frame);
      previous = null;
      if (motion.matches) frame = requestAnimationFrame(() => setElapsed(0));
      else if (active) frame = requestAnimationFrame(tick);
    }

    schedule();
    motion.addEventListener("change", schedule);
    return () => {
      cancelAnimationFrame(frame);
      motion.removeEventListener("change", schedule);
    };
  }, [active]);
  return elapsed;
}

export function TableRelationshipGraph({
  tableId, sourceName, sourcePhysicalName, targets, relationships, incoming, disabled, paused, onEdit,
}: {
  tableId: string;
  sourceName: string;
  sourcePhysicalName: string;
  targets: RelationshipTable[];
  relationships: TableRelationship[];
  incoming: IncomingRelationship[];
  disabled: boolean;
  paused: boolean;
  onEdit: (button: HTMLButtonElement, relationship: TableRelationship) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [size, setSize] = useState<CanvasSize>({ width: 0, height: 0 });
  const [positions, setPositions] = useState<Record<string, Point>>({});
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [entry, setEntry] = useState<Record<string, number>>({});
  const settled = useRef(new Set<string>());
  const arrowId = useId();
  const links = useMemo(() => {
    const tables = new Map(targets.map((target) => [target.id, target]));
    return [
      ...incoming.map(({ source, cardinality }, index) => ({
        id: `incoming:${source.id}`, side: "incoming" as const, table: source, cardinality,
        verticalOffset: (index - (incoming.length - 1) / 2) * nodeSpacing,
      })),
      ...relationships.map((relationship, index) => ({
        id: `outgoing:${relationship.targetTableId}`, side: "outgoing" as const,
        table: tables.get(relationship.targetTableId), cardinality: relationship.cardinality, relationship,
        verticalOffset: (index - (relationships.length - 1) / 2) * nodeSpacing,
      })),
    ];
  }, [incoming, relationships, targets]);
  const ready = size.width > 0 && size.height > 0;
  const floating = ready && links.length > 0 && links.every(({ id }) => entry[id] === 1);
  const elapsed = useFloatingTime(floating && !paused && !draggedId);

  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const measure = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      setSize((current) => current.width === width && current.height === height ? current : { width, height });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!ready) return;
    const ids = links.map(({ id }) => id);
    const visibleIds = new Set([tableId, ...ids]);
    for (const id of settled.current) {
      if (!ids.includes(id)) settled.current.delete(id);
    }
    const pending = ids.filter((id) => !settled.current.has(id));
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const start = performance.now();
    let firstFrame = true;
    function expand(now: number) {
      if (firstFrame) {
        firstFrame = false;
        setPositions((current) => {
          const nodes = Object.entries(current);
          return nodes.every(([id]) => visibleIds.has(id)) ? current : Object.fromEntries(nodes.filter(([id]) => visibleIds.has(id)));
        });
      }
      const progress: Record<string, number> = {};
      for (const id of ids) progress[id] = 1;
      if (!motion.matches) {
        pending.forEach((id, index) => {
          const elapsed = now - start - Math.min(index * 65, 220);
          const t = Math.max(0, Math.min(1, elapsed / 520));
          progress[id] = t * t * (3 - 2 * t);
        });
      }
      setEntry(progress);
      if (pending.some((id) => progress[id] < 1)) frame = requestAnimationFrame(expand);
      else ids.forEach((id) => settled.current.add(id));
    }
    let frame = requestAnimationFrame(expand);
    return () => cancelAnimationFrame(frame);
  }, [links, ready, tableId]);

  const { width, height } = size;
  const hasIncoming = Number(incoming.length > 0);
  const hasOutgoing = Number(relationships.length > 0);
  const gaps = hasIncoming + hasOutgoing;
  const maxSpan = Math.min(gaps === 2 ? 1100 : 768, Math.max(1, width - 2 * margin));
  const gap = Math.min(216, Math.max(48, maxSpan * 0.28 / Math.max(1, gaps)));
  const nodeWidth = gaps ? Math.max(1, (maxSpan - gap * gaps) / (gaps + 1)) : Math.min(276, maxSpan);
  const spacing = nodeWidth + gap;
  const bound = (point: Point): Point => ({
    x: Math.max(margin + nodeWidth / 2, Math.min(width - margin - nodeWidth / 2, point.x)),
    y: Math.max(margin + nodeHeight / 2, Math.min(height - margin - nodeHeight / 2, point.y)),
  });
  const midpoint = { x: width / 2, y: height / 2 };
  const opening = links.reduce((progress, { id }) => Math.max(progress, entry[id] ?? 0), 0);
  const primaryOffset = (hasIncoming - hasOutgoing) * spacing / 2;
  const primary = bound(positions[tableId] ?? {
    x: midpoint.x + primaryOffset * opening,
    y: midpoint.y,
  });
  const edges = links.map((link, index) => {
    const { id, side, verticalOffset } = link;
    const destination = bound(positions[id] ?? {
      x: midpoint.x + primaryOffset + (side === "incoming" ? -spacing : spacing),
      y: midpoint.y + verticalOffset,
    });
    const progress = positions[id] ? 1 : entry[id] ?? 0;
    const anchor = {
      x: primary.x + (destination.x - primary.x) * progress,
      y: primary.y + (destination.y - primary.y) * progress,
    };
    const drift = 5 * Math.min(1, elapsed / 650) * Math.sin(elapsed * (2 * Math.PI / 4600) + index * 1.15);
    const center = bound({ x: anchor.x, y: anchor.y + drift * progress });
    return { ...link, anchor, center, progress };
  });
  const paths = relationshipPaths(primary, edges.map(({ center }) => center), nodeWidth, nodeHeight);
  const sourcePorts = new Map(paths.flatMap((path, index) => path && edges[index].side === "outgoing"
    ? [[path.axis + path.direction, path.source] as const] : []));

  function move(id: string, center: Point) {
    setPositions((current) => ({ ...current, [id]: bound(center) }));
  }

  function beginDrag(event: PointerEvent<HTMLButtonElement>, id: string, center: Point) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id, center, pointerId: event.pointerId, pointer: { x: event.clientX, y: event.clientY } };
    setDraggedId(id);
  }

  function dragTable(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || event.pointerId !== active.pointerId) return;
    move(active.id, {
      x: active.center.x + event.clientX - active.pointer.x,
      y: active.center.y + event.clientY - active.pointer.y,
    });
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerId !== drag.current?.pointerId) return;
    drag.current = null;
    setDraggedId(null);
  }

  function moveWithKeyboard(event: KeyboardEvent<HTMLButtonElement>, id: string, center: Point) {
    const direction = arrows[event.key];
    if (!direction) return;
    event.preventDefault();
    const step = event.shiftKey ? 24 : 8;
    move(id, { x: center.x + step * direction.x, y: center.y + step * direction.y });
  }

  function tableNode(id: string, name: string, detail: string | undefined, center: Point, anchor: Point, opacity = 1) {
    const source = id === tableId;
    return (
      <Button
        key={id}
        type="button"
        variant="outline"
        title={name}
        aria-label={`拖动表「${name}」，也可用方向键移动`}
        tabIndex={opacity < 0.5 ? -1 : undefined}
        className={cn(
          "absolute z-10 h-14 min-w-0 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none select-none justify-start gap-2 rounded-[8px] px-2.5 text-left active:cursor-grabbing sm:px-3",
          source && "border-[var(--ea-border-strong)]",
          draggedId === id && "z-30 cursor-grabbing",
        )}
        style={{ left: center.x, top: center.y, width: nodeWidth, opacity, pointerEvents: opacity < 0.5 ? "none" : undefined }}
        onPointerDown={(event) => beginDrag(event, id, anchor)}
        onPointerMove={dragTable}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={(event) => moveWithKeyboard(event, id, anchor)}
      >
        <Table2 aria-hidden="true" className="hidden size-4 text-[var(--ea-primary)] sm:block" />
        <span className="min-w-0">
          <span className="block truncate font-medium">{name}</span>
          {detail && detail !== name && (
            <span className={cn("block truncate text-xs font-normal text-muted-foreground", source && "font-mono")} title={detail}>{detail}</span>
          )}
        </span>
      </Button>
    );
  }

  return (
    <div ref={stage} className="relative min-w-0" style={{
      minWidth: gaps === 2 ? 560 : undefined,
      minHeight: `max(100%, ${Math.max(1, relationships.length, incoming.length) * nodeSpacing + 2 * margin}px)`,
    }}>
      {ready && (
        <div className="absolute inset-0">
          <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible"
            style={{ color: "color-mix(in srgb, var(--ea-primary) 32%, var(--ea-border-strong))" }}>
            <defs>
              <marker id={arrowId} viewBox="0 0 8 8" refX={8} refY={4} markerWidth={8} markerHeight={8}
                markerUnits="userSpaceOnUse" orient="auto-start-reverse">
                <path d="M 1 1 L 7 4 L 1 7" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
              </marker>
            </defs>
            {paths.map((path, index) => path && (
              <path key={edges[index].id} d={path.path} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round"
                markerStart={edges[index].side === "incoming" ? `url(#${arrowId})` : undefined}
                markerEnd={edges[index].side === "outgoing" ? `url(#${arrowId})` : undefined} />
            ))}
            {[...sourcePorts].map(([side, point]) => (
              <circle key={side} cx={point.x} cy={point.y} r={3} fill="currentColor" />
            ))}
            {paths.map((path, index) => path && edges[index].side === "incoming" && (
              <circle key={edges[index].id} cx={path.target.x} cy={path.target.y} r={3} fill="currentColor" />
            ))}
          </svg>
          {edges.map(({ id, table, center, anchor, progress }) =>
            tableNode(id, table?.name || "右表已失效", table?.businessName ?? undefined, center, anchor, Math.min(1, progress * 2)))}
          {tableNode(tableId, sourceName, sourcePhysicalName, primary, primary)}
          {edges.map((edge, index) => {
            const { id, table, cardinality, center, progress } = edge;
            const name = table?.businessName || table?.name || "右表已失效";
            const label = relationshipCardinalityLabels[cardinality];
            const path = paths[index];
            const position = path && path.gap >= (path.axis === "x" ? 36 : 26) ? path.label : {
              x: (primary.x + center.x) / 2,
              y: Math.max(margin, Math.min(primary.y, center.y) - nodeHeight / 2 - 12),
            };
            const opacity = Math.max(0, Math.min(1, (progress - 0.45) * 3));
            const appearance = {
              className: "absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full px-2 font-mono",
              style: { left: position.x, top: position.y, opacity, pointerEvents: opacity === 0 ? "none" as const : undefined },
              tabIndex: opacity === 0 ? -1 : undefined,
            };
            if (edge.side === "incoming") {
              const description = `${name} → ${sourceName}（${label}），前往「${name}」编辑`;
              const href = `/governance/tables/${encodeURIComponent(edge.table.id)}?editRelationship=${encodeURIComponent(tableId)}`;
              return disabled ? (
                <Button key={id} type="button" size="xs" variant="outline" {...appearance} disabled>{label}</Button>
              ) : (
                <Button key={id} size="xs" variant="outline" asChild {...appearance}>
                  <Link href={href} title={description} aria-label={description}>{label}</Link>
                </Button>
              );
            }
            return (
              <Button key={id} type="button" size="xs" variant="outline" {...appearance}
                title={name} aria-label={`编辑关联：${name}（${label}）`}
                disabled={disabled} onClick={(event) => onEdit(event.currentTarget, edge.relationship)}>
                {label}
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
