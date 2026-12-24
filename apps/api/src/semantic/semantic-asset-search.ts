import type {
  SemanticPackage,
  SemanticSearchCandidate,
  SemanticSearchCoverage,
  SemanticSearchMatch,
  SemanticSearchRequest,
} from "@flarex/types" with { "resolution-mode": "import" };
import { canJoinForMetrics, sameQueryProject } from "../query/query-relationships";

export type {
  SemanticSearchCandidate,
  SemanticSearchCoverage,
  SemanticSearchMatch,
  SemanticSearchRequest,
};
type Catalog = { id: string; name: string; description: string; aliases: string[]; usage_notes: string | null } | null;
type Field = { id: string; name: string; type: "METRIC" | "DIMENSION" | "LABEL" | "PARTITION"; groupable: boolean; catalog: Catalog };
type Metric = { id: string; name: string; catalog: Catalog };
type SearchPackage = SemanticPackage & { fields: Field[]; metrics: Metric[] };
type Asset = { id: string; name: string; aliases: string[]; description: string; usageNotes: string; tableId?: string };

const normalize = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase();
const terms = (values: string[] | undefined) => [...new Set((values ?? []).map(normalize).filter(Boolean))];
const asset = (id: string, name: string, catalog: Catalog): Asset => ({ id, name, aliases: catalog?.aliases ?? [], description: catalog?.description ?? "", usageNotes: catalog?.usage_notes ?? "" });
function match(term: string, item: Asset): SemanticSearchMatch | null {
  const names = [item.name, ...item.aliases].map(normalize).filter(Boolean);
  const identity = { asset_id: item.id, name: item.name, ...(item.tableId ? { table_id: item.tableId } : {}) };
  if (names.some((value) => value === term)) return { ...identity, basis: "EXACT_NAME_OR_ALIAS" };
  if (names.some((value) => value.includes(term) || term.includes(value))) return { ...identity, basis: "PARTIAL_NAME_OR_ALIAS" };
  if ([item.description, item.usageNotes].map(normalize).some((value) => value.includes(term))) return { ...identity, basis: "DESCRIPTION" };
  return null;
}
function coverage(requested: string[], assets: Asset[]): SemanticSearchCoverage[] {
  return requested.map((term) => {
    const matches = assets.map((item) => match(term, item)).filter((item): item is SemanticSearchMatch => Boolean(item));
    const exact = matches.filter((item) => item.basis === "EXACT_NAME_OR_ALIAS");
    return { requested: term, status: exact.length > 1 ? "AMBIGUOUS" : exact.length === 1 ? "MATCHED" : matches.length ? "TENTATIVE" : "MISSING", matches };
  });
}
function tableReasons(requested: string[], source: SearchPackage): SemanticSearchCandidate["match_reasons"] {
  const tableAsset: Asset = { id: source.table.id, name: `${source.table.business_name} ${source.table.name}`, aliases: [], description: source.table.description, usageNotes: "" };
  const assets = [tableAsset, ...source.fields.map((item) => asset(item.id, item.name, item.catalog)), ...source.metrics.map((item) => asset(item.id, item.name, item.catalog))];
  return requested.flatMap((term) => assets.map((item) => match(term, item)).filter((item): item is SemanticSearchMatch => Boolean(item)).map((item) => ({ text: term, basis: item.basis }))).filter((item, index, all) => all.findIndex((other) => other.text === item.text && other.basis === item.basis) === index);
}
export function searchSemanticPackages(packages: SearchPackage[], input: SemanticSearchRequest, includeRelated = false) {
  const keywordTerms = terms(input.keywords); const metricTerms = terms(input.metrics); const dimensionTerms = terms(input.dimensions); const domain = normalize(input.data_domain ?? "");
  if (!keywordTerms.length && !metricTerms.length && !dimensionTerms.length) throw new Error("请至少输入业务关键词、指标或维度");
  const byId = new Map(packages.map((item) => [item.table.id, item]));
  const candidates = packages.filter((item) => !domain || normalize(item.table.data_domain ?? "") === domain).map((item) => {
    const metricAssets = [...item.fields.filter((field) => field.type === "METRIC").map((field) => asset(field.id, field.name, field.catalog)), ...item.metrics.map((metric) => asset(metric.id, metric.name, metric.catalog))];
    const dimensionAssets = item.fields.filter((field) => field.type === "DIMENSION" || ((field.type === "LABEL" || field.type === "PARTITION") && field.groupable)).map((field) => asset(field.id, field.name, field.catalog));
    if (includeRelated && dimensionTerms.length) {
      for (const relationship of item.relationships) {
        const target = byId.get(relationship.targetTableId);
        if (!target || !canJoinForMetrics(relationship) || !sameQueryProject(item, target)) continue;
        for (const field of target.fields.filter((field) => field.type !== "METRIC" && field.groupable))
          dimensionAssets.push({ ...asset(field.id, field.name, field.catalog), tableId: target.table.id });
      }
    }
    const metricCoverage = coverage(metricTerms, metricAssets); const dimensionCoverage = coverage(dimensionTerms, dimensionAssets); const reasons = tableReasons(keywordTerms, item);
    const requestedCoverage = [...metricCoverage, ...dimensionCoverage];
    const matched = requestedCoverage.filter((entry) => entry.status === "MATCHED").length;
    const missing = requestedCoverage.filter((entry) => entry.status === "MISSING").length;
    const status = requestedCoverage.length === 0 ? "UNSPECIFIED" : missing === 0 && requestedCoverage.every((entry) => entry.status === "MATCHED") ? "FULL" : "PARTIAL";
    const matchedMetricIds = new Set(metricCoverage.flatMap(entry => entry.matches.map(m => m.asset_id)));
    const metricOptions = [
      ...item.fields.filter(field => field.type === "METRIC").map(field => ({id:field.id,name:field.name,kind:"ATOMIC" as const,aggregation:field.aggregation,formula:null,unit:field.unit,description:field.catalog?.description ?? "",usage_notes:field.catalog?.usage_notes ?? null})),
      ...item.metrics.map(metric => ({id:metric.id,name:metric.name,kind:"DERIVED" as const,aggregation:null,formula:metric.formula,unit:metric.unit,description:metric.catalog?.description ?? "",usage_notes:metric.catalog?.usage_notes ?? null})),
    ].filter(metric => !metricTerms.length || matchedMetricIds.has(metric.id));
    const candidate: SemanticSearchCandidate = { description:item.table.description,metric_options:metricOptions.slice(0,12),metric_options_total:metricOptions.length, table_id: item.table.id, business_name: item.table.business_name, physical_name: item.table.name, data_domain: item.table.data_domain, source: item.source, grain: item.table.grain, completeness: item.completeness, match_reasons: reasons, coverage: { status, metrics: metricCoverage, dimensions: dimensionCoverage } };
    return { candidate, matched, missing, exactReasons: reasons.filter((reason) => reason.basis === "EXACT_NAME_OR_ALIAS").length, any: Boolean(reasons.length || matched || requestedCoverage.some((entry) => entry.status !== "MISSING")) };
  }).filter((item) => item.any).sort((left, right) => (Number(right.candidate.coverage.status === "FULL") - Number(left.candidate.coverage.status === "FULL")) || (right.matched - left.matched) || (right.exactReasons - left.exactReasons) || (left.missing - right.missing) || left.candidate.table_id.localeCompare(right.candidate.table_id));
  const pageSize = Math.min(100, Math.max(1, Number(input.page_size) || 20)); const page = Math.max(1, Number(input.page) || 1); const total = candidates.length;
  const full = candidates.filter(item => item.candidate.coverage.status === "FULL");
  const reasonableCount = full.length || candidates.length;
  return { items: candidates.slice((page - 1) * pageSize, page * pageSize).map((item) => item.candidate), total, page, page_size: pageSize, total_pages: Math.max(1, Math.ceil(total / pageSize)), source_resolution: { candidate_count:reasonableCount, requires_context_resolution:reasonableCount>1, instruction:reasonableCount>1 ? "多个候选来源。先结合已确认上下文比较用途、来源、粒度及指标口径；仍有多个合理来源时必须让用户选择，不把排序第一当作已确认。" : "结合用户上下文核对来源；明确来源不重复询问。" } };
}
