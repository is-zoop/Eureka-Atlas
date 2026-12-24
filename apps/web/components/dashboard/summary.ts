import type { AssetGovernanceStatus, DashboardSpace, DashboardStorage } from "@flarex/types";

export type Scope = { sourceId?: string; spaceId?: string };
export type Detail = {
  mode: "spaces" | "assets";
  filter?: string;
  table?: DashboardSpace["largest"][number];
};
export type Drill = (scope: Scope, detail?: Detail) => void;
export const statuses = [["UNGOVERNED", "未治理"], ["DRAFT", "草稿"], ["COMPLETED", "已治理"]] as const;

export function summarize(spaces: DashboardSpace[]) {
  const dimensions = new Set<string>();
  const metrics = new Set<string>();
  for (const space of spaces) {
    for (const term of space.terms) {
      (term.kind === "dimension" ? dimensions : metrics).add(term.id);
    }
  }
  return { ...assetCounts(spaces), dimensions: dimensions.size, metrics: metrics.size };
}

export function assetCounts(spaces: DashboardSpace[]) {
  const all = totals(spaces.flatMap(space => Object.values(space.statuses)));
  const status = (key: AssetGovernanceStatus) => totals(spaces.flatMap(space => space.statuses[key] ?? []));
  const done = status("COMPLETED").total;
  return {
    ...all, status, done, draft: status("DRAFT").total, raw: status("UNGOVERNED").total,
    pending: all.total - done, coverage: all.total ? done / all.total : 0,
    missing: all.physical - all.known,
  };
}
export type Summary = ReturnType<typeof summarize>;

function totals(rows: DashboardStorage[]) {
  let total = 0, physical = 0, known = 0, sum = BigInt(0);
  for (const row of rows) {
    total += row.total;
    physical += row.physical;
    known += row.known;
    if (row.storageBytes !== null) sum += BigInt(row.storageBytes);
  }
  return { total, physical, known, bytes: known ? sum : null };
}

export const count = (n: number) => n.toLocaleString("zh-CN");
export function percent(n: number | bigint, total: number | bigint | null, places = 2) {
  if (!total) return "—";
  if (!n) return "0%";
  if (n === total) return "100%";
  const value = Number(n) / Number(total) * 100;
  if (value < 10 ** -places) return "<" + (10 ** -places).toFixed(places) + "%";
  if (value.toFixed(places) === (100).toFixed(places)) return ">" + (100 - 10 ** -places).toFixed(places) + "%";
  return value.toFixed(places) + "%";
}
export function compareBytes(a: { bytes: bigint | null }, b: { bytes: bigint | null }) {
  return Number((b.bytes ?? BigInt(-1)) - (a.bytes ?? BigInt(-1)));
}
