import { Injectable } from "@nestjs/common";
import { Prisma, prisma } from "@flarex/database";
import type { DashboardSpace, DashboardTables } from "@flarex/types" with { "resolution-mode": "import" };
import { assetGovernanceStatus, assetObjectType } from "./asset-fields";

export type DashboardQuery = {
  sourceId?: string; spaceId?: string; tableId?: string; termId?: string;
  filter?: string; type?: string; q?: string; sort?: string; direction?: string; page?: string;
};

const text = (value: unknown) => typeof value === "string" ? value : "";
const pageSize = 8;
const sortColumns = new Map([
  ["name", Prisma.sql`name`], ["space", Prisma.sql`space`], ["type", Prisma.sql`type`],
  ["governanceStatus", Prisma.sql`CASE "governanceStatus" WHEN 'UNGOVERNED' THEN 0 WHEN 'DRAFT' THEN 1 ELSE 2 END`],
  ["dimensions", Prisma.sql`dimensions`], ["metrics", Prisma.sql`metrics`],
  ["storageBytes", Prisma.sql`f."storageBytes"`], ["updatedAt", Prisma.sql`f."updatedAt"`],
]);

// Rank before applying detail filters so "other tables" always excludes the same three.
function assets(input: DashboardQuery) {
  return Prisma.sql`
    WITH active AS (
      SELECT t.id, t.name, p.id AS "spaceId", p.name AS space, p."dataSourceId" AS "sourceId",
        ${assetObjectType} AS type, ${assetGovernanceStatus} AS "governanceStatus",
        CASE WHEN ${assetObjectType} = 'TABLE' THEN t."storageBytes" END AS "storageBytes",
        COALESCE(t."sourceUpdatedAt", t."updatedAt") AS "updatedAt"
      FROM meta_table t JOIN meta_project p ON p.id = t."metaProjectId"
      LEFT JOIN table_semantic s ON s."metaTableId" = t.id
      WHERE t.status = 'ACTIVE' AND p.status = 'ACTIVE'
        ${text(input.sourceId) ? Prisma.sql`AND p."dataSourceId" = ${input.sourceId}` : Prisma.empty}
        ${text(input.spaceId) ? Prisma.sql`AND p.id = ${input.spaceId}` : Prisma.empty}
    ), assets AS (
      SELECT *, row_number() OVER (PARTITION BY "spaceId" ORDER BY "storageBytes" DESC NULLS LAST, id) AS rank
      FROM active
    ), bindings AS (
      SELECT c."metaTableId" AS tid, d.id, d.name, 'dimension' AS kind
      FROM semantic_dimension_catalog d JOIN semantic_dimension_binding b ON b."dimensionCatalogId" = d.id
      JOIN column_semantic cs ON cs.id = b."columnSemanticId"
      JOIN meta_column c ON c.id = cs."metaColumnId"
      WHERE d.status = 'PUBLISHED' AND c.status = 'ACTIVE'
      UNION ALL
      SELECT COALESCE(c."metaTableId", sm."metaTableId"), m.id, m.name, 'metric'
      FROM semantic_metric_catalog m JOIN semantic_metric_binding b ON b."metricCatalogId" = m.id
      LEFT JOIN column_semantic cs ON cs.id = b."columnSemanticId"
      LEFT JOIN meta_column c ON c.id = cs."metaColumnId"
      LEFT JOIN semantic_metric sm ON sm.id = b."semanticMetricId"
      WHERE m.status = 'PUBLISHED' AND (sm.id IS NOT NULL OR c.status = 'ACTIVE')
    ), terms AS (
      SELECT DISTINCT a."spaceId", b.* FROM bindings b JOIN assets a ON a.id = b.tid
      WHERE a."governanceStatus" = 'COMPLETED'
    )`;
}

@Injectable()
export class DashboardService {
  overview() {
    return prisma.$queryRaw<DashboardSpace[]>`
      ${assets({})}, counts AS (
        SELECT "spaceId", "governanceStatus", json_build_object(
          'total', count(*), 'physical', count(*) FILTER (WHERE type = 'TABLE'),
          'known', count("storageBytes"), 'storageBytes', sum("storageBytes")::text
        ) AS stats
        FROM assets GROUP BY "spaceId", "governanceStatus"
      ), catalog AS (
        SELECT "spaceId", id, name, kind, count(*) AS tables FROM terms GROUP BY "spaceId", id, name, kind
      ), largest AS (
        SELECT "spaceId", json_agg(json_build_object(
          'id', id, 'name', name, 'storageBytes', "storageBytes"::text
        ) ORDER BY rank) AS items
        FROM assets WHERE rank <= 3 AND "storageBytes" IS NOT NULL GROUP BY "spaceId"
      )
      SELECT p.id, p.name, d.id AS "sourceId", d.name AS "sourceName", c.statuses,
        COALESCE(l.items, '[]') AS largest, COALESCE(k.items, '[]') AS terms
      FROM (SELECT "spaceId", json_object_agg("governanceStatus", stats) AS statuses FROM counts GROUP BY "spaceId") c
      JOIN meta_project p ON p.id = c."spaceId" JOIN data_source d ON d.id = p."dataSourceId"
      LEFT JOIN largest l ON l."spaceId" = p.id
      LEFT JOIN (SELECT "spaceId", json_agg(json_build_object(
        'id', id, 'name', name, 'kind', kind, 'tables', tables
      )) AS items FROM catalog GROUP BY "spaceId") k ON k."spaceId" = p.id
      ORDER BY d.name, p.name, p.id
    `;
  }

  async tables(input: DashboardQuery): Promise<DashboardTables> {
    const filter = text(input.filter);
    const search = text(input.q).trim();
    const order = sortColumns.get(text(input.sort)) ?? Prisma.sql`f."storageBytes"`;
    const direction = input.direction === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const page = Math.max(1, Math.min(2147483647, parseInt(text(input.page), 10) || 1));
    const [result] = await prisma.$queryRaw<DashboardTables[]>`
      ${assets(input)}, filtered AS (
        SELECT a.*, COALESCE(k.dimensions, 0) AS dimensions, COALESCE(k.metrics, 0) AS metrics
        FROM assets a LEFT JOIN (
          SELECT tid, count(*) FILTER (WHERE kind = 'dimension') AS dimensions,
            count(*) FILTER (WHERE kind = 'metric') AS metrics FROM terms GROUP BY tid
        ) k ON k.tid = a.id
        WHERE true
          ${text(input.tableId) ? Prisma.sql`AND a.id = ${input.tableId}` : Prisma.empty}
          ${text(input.termId) ? Prisma.sql`AND EXISTS (SELECT 1 FROM terms WHERE tid = a.id AND id = ${input.termId})` : Prisma.empty}
          ${search ? Prisma.sql`AND strpos(lower(a.name), lower(${search})) > 0` : Prisma.empty}
          ${input.type === "TABLE" || input.type === "VIEW" ? Prisma.sql`AND type = ${input.type}` : Prisma.empty}
          ${["COMPLETED", "DRAFT", "UNGOVERNED"].includes(filter) ? Prisma.sql`AND "governanceStatus" = ${filter}` : Prisma.empty}
          ${filter === "pending" ? Prisma.sql`AND "governanceStatus" <> 'COMPLETED'` : Prisma.empty}
          ${filter === "missing" ? Prisma.sql`AND type = 'TABLE' AND "storageBytes" IS NULL` : Prisma.empty}
          ${filter === "others" ? Prisma.sql`AND rank > 3 AND "storageBytes" IS NOT NULL` : Prisma.empty}
      ), summary AS (
        SELECT count(*)::int AS total, sum("storageBytes")::text AS "storageBytes",
          greatest(1, (count(*)::int + ${pageSize - 1}) / ${pageSize})::int AS pages FROM filtered
      )
      SELECT summary.*, least(${page}::int, pages) AS page, COALESCE((
        SELECT json_agg(items) FROM (
          SELECT id, name, "spaceId", type, "governanceStatus", dimensions, metrics,
            "storageBytes"::text AS "storageBytes", "updatedAt" AT TIME ZONE 'UTC' AS "updatedAt"
          FROM filtered f ORDER BY ${order} ${direction} NULLS LAST, id
          LIMIT ${pageSize} OFFSET (least(${page}::int, (SELECT pages FROM summary)) - 1) * ${pageSize}
        ) items
      ), '[]') AS items FROM summary
    `;
    return result;
  }
}
