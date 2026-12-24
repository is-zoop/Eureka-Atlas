export type Point = { x: number; y: number };
type Axis = "x" | "y";
type Direction = -1 | 1;
type Ports = { source: Point; target: Point; axis: Axis; direction: Direction; gap: number };

const portOffset = 3;

function tablePorts(source: Point, target: Point, width: number, height: number): Ports | null {
  const horizontalGap = Math.abs(target.x - source.x) - width - portOffset * 2;
  const verticalGap = Math.abs(target.y - source.y) - height - portOffset * 2;
  let axis: Axis;
  if (horizontalGap >= 28 || (horizontalGap > 0 && verticalGap <= 0)) axis = "x";
  else if (verticalGap > 0) axis = "y";
  else return null;

  const direction = target[axis] >= source[axis] ? 1 : -1;
  const offset = direction * ((axis === "x" ? width : height) / 2 + portOffset);
  return {
    source: { ...source, [axis]: source[axis] + offset },
    target: { ...target, [axis]: target[axis] - offset },
    axis,
    direction,
    gap: axis === "x" ? horizontalGap : verticalGap,
  };
}

function roundedBranch(ports: Ports, length: number) {
  const { axis, direction, source, target, gap } = ports;
  const cross = axis === "x" ? "y" : "x";
  const start = source[axis];
  const end = target[axis];
  const from = source[cross];
  const to = target[cross];
  const bend = start + direction * length;
  const radius = Math.min(12, length, gap - length, Math.abs(to - from) / 2);
  const turn = Math.sign(to - from);
  const coordinate = (along: number, across: number) => axis === "x" ? `${along} ${across}` : `${across} ${along}`;
  const path = radius > 0
    ? `M ${coordinate(start, from)} L ${coordinate(bend - direction * radius, from)} Q ${coordinate(bend, from)} ${coordinate(bend, from + turn * radius)} L ${coordinate(bend, to - turn * radius)} Q ${coordinate(bend, to)} ${coordinate(bend + direction * radius, to)} L ${coordinate(end, to)}`
    : `M ${coordinate(start, from)} L ${coordinate(end, to)}`;
  const labelAt = (bend + end) / 2;
  const label = axis === "x" ? { x: labelAt, y: to } : { x: to, y: labelAt };
  return { ...ports, path, label };
}

export function relationshipPaths(source: Point, targets: Point[], nodeWidth: number, nodeHeight: number) {
  const ports = targets.map((target) => tablePorts(source, target, nodeWidth, nodeHeight));
  const sharedRuns = new Map<string, number>();
  for (const link of ports) {
    if (!link) continue;
    const side = link.axis + link.direction;
    const run = Math.min(88, link.gap * 0.42);
    sharedRuns.set(side, Math.min(sharedRuns.get(side) ?? run, run));
  }
  return ports.map((link) => link ? roundedBranch(link, sharedRuns.get(link.axis + link.direction) ?? 0) : null);
}
