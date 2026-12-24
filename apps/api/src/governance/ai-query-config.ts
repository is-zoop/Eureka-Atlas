import { normalizeQueryConfig, type QueryConfig } from "../semantic/query-config";

type Field = { id: string; name: string; isPartition?: boolean };
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

/** AI query settings are optional suggestions; retain only verifiable, applicable values. */
export function normalizeAiQueryConfig(value: unknown, fields: Field[], hasPartition: boolean): QueryConfig {
  const raw = object(value);
  const date = object(raw.default_stat_date);
  const requested = text(date.field_id);
  const exact = fields.find((field) => field.id === requested);
  const named = fields.filter((field) => field.name.toLowerCase() === requested.toLowerCase());
  const field = exact ?? (named.length === 1 ? named[0] : undefined);
  const mode = text(raw.storage);
  const storage = hasPartition && (mode === "DATE_INCREMENTAL" || mode === "FULL_SNAPSHOT") ? mode : null;
  return normalizeQueryConfig({
    default_stat_date: { field_id: field?.id ?? null, format: field ? text(date.format) : "" },
    storage,
  }, fields, hasPartition);
}
