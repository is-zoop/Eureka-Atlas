import { Injectable } from "@nestjs/common";
import { Prisma, prisma } from "@flarex/database";
import type { StorageTrendPoint } from "@flarex/types" with { "resolution-mode": "import" };
import { assetObjectType } from "./asset-fields";

const shanghai = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export const storageDay = (now: Date) => shanghai.format(now).slice(0, 10);

function selectedSpaces() {
  return Prisma.sql`
    SELECT s.id, s."dataSourceId" AS "sourceId", s.catalog, s.schema, p.id AS "spaceId"
    FROM data_source_sync_space s
    LEFT JOIN meta_project p ON p."dataSourceId" = s."dataSourceId" AND p.catalog = s.catalog AND p.schema = s.schema
    WHERE s.selected
  `;
}

@Injectable()
export class StorageHistoryService {
  async claim(day: string) {
    return prisma.$transaction(async tx => {
      const claimed = await tx.$executeRaw`
        INSERT INTO daily_storage_run (day, "startedAt")
        VALUES (${day}::date, CURRENT_TIMESTAMP AT TIME ZONE 'UTC') ON CONFLICT DO NOTHING
      `;
      if (!claimed) return null;
      return tx.$queryRaw<{ sourceId: string; catalog: string; schema: string }[]>`
        WITH targets AS (${selectedSpaces()}), inserted AS (
          INSERT INTO daily_storage_snapshot (day, "syncSpaceId", "sourceId", "spaceId", scheduled)
          SELECT ${day}::date, id, "sourceId", "spaceId", true FROM targets ORDER BY id
          ON CONFLICT (day, "syncSpaceId") DO UPDATE SET scheduled = true
        )
        SELECT "sourceId", catalog, schema FROM targets ORDER BY "sourceId", catalog, schema
      `;
    });
  }

  capture(day: string, sourceId: string, startedAt: Date, scheduled = false) {
    // Only spaces completed by this run can contribute. A failed collection leaves earlier bytes in the live catalog.
    return prisma.$transaction(async tx => {
      if (!scheduled) {
        await tx.$executeRaw`
          INSERT INTO daily_storage_snapshot (day, "syncSpaceId", "sourceId", "spaceId")
          SELECT ${day}::date, id, "sourceId", "spaceId" FROM (${selectedSpaces()}) targets ORDER BY id
          ON CONFLICT DO NOTHING
        `;
      }
      const captured = await tx.$queryRaw<{ spaceId: string }[]>`
      WITH observed AS (
        SELECT s.id AS "syncSpaceId", p.id AS "spaceId", count(t.id)::int AS physical,
          count(t."storageBytes")::int AS known, sum(t."storageBytes") AS bytes
        FROM data_source_sync_space s
        JOIN meta_project p ON p."dataSourceId" = s."dataSourceId" AND p.catalog = s.catalog AND p.schema = s.schema
          AND p.status = 'ACTIVE'
        LEFT JOIN meta_table t ON t."metaProjectId" = p.id AND t.status = 'ACTIVE' AND ${assetObjectType} = 'TABLE'
        WHERE s."dataSourceId" = ${sourceId} AND s."syncStartedAt" = (${startedAt}::timestamptz AT TIME ZONE 'UTC') AND s."syncStatus" = 'SUCCEEDED'
        ${scheduled ? Prisma.sql`AND EXISTS (
          SELECT 1 FROM daily_storage_snapshot target
          WHERE target.day = ${day}::date AND target."syncSpaceId" = s.id AND target.scheduled
        )` : Prisma.empty}
        GROUP BY s.id, p.id
      )
      INSERT INTO daily_storage_snapshot AS snapshot
        (day, "syncSpaceId", "sourceId", "spaceId", "capturedAt", "physicalTables", "knownTables",
         "storageBytes", scheduled, "capturedBySchedule")
      SELECT ${day}::date, "syncSpaceId", ${sourceId}, "spaceId", CURRENT_TIMESTAMP AT TIME ZONE 'UTC',
        physical, known, CASE WHEN physical = 0 THEN 0 ELSE bytes END, ${scheduled}, ${scheduled}
      FROM observed
      ON CONFLICT (day, "syncSpaceId") DO UPDATE SET
        "spaceId" = EXCLUDED."spaceId", "capturedAt" = EXCLUDED."capturedAt", "physicalTables" = EXCLUDED."physicalTables",
        "knownTables" = EXCLUDED."knownTables", "storageBytes" = EXCLUDED."storageBytes",
        "capturedBySchedule" = snapshot."capturedBySchedule" OR EXCLUDED."capturedBySchedule"
      RETURNING "spaceId"
      `;
      if (!captured.length) return 0;

      const spaceIds = Prisma.join(captured.map(space => space.spaceId));
      // Replace today's table rows only for successfully sampled spaces. Removed tables keep their earlier history.
      await tx.$executeRaw`
        DELETE FROM daily_table_storage_snapshot WHERE day = ${day}::date AND "spaceId" IN (${spaceIds})
      `;
      await tx.$executeRaw`
        INSERT INTO daily_table_storage_snapshot (day, "tableId", "spaceId", "sourceId", "storageBytes")
        SELECT ${day}::date, t.id, t."metaProjectId", ${sourceId}, t."storageBytes"
        FROM meta_table t WHERE t."metaProjectId" IN (${spaceIds})
          AND t.status = 'ACTIVE' AND ${assetObjectType} = 'TABLE'
      `;
      return captured.length;
    }, { timeout: 30_000 });
  }

  finish(day: string) {
    return prisma.$executeRaw`UPDATE daily_storage_run SET "finishedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC' WHERE day = ${day}::date`;
  }

  tableOptions(spaceId: unknown) {
    if (typeof spaceId !== "string" || !spaceId) return [];
    return prisma.$queryRaw<{ id: string; name: string }[]>`
      SELECT t.id, t.name FROM meta_table t JOIN meta_project p ON p.id = t."metaProjectId"
      WHERE p.id = ${spaceId} AND p.status = 'ACTIVE' AND t.status = 'ACTIVE' AND ${assetObjectType} = 'TABLE'
      ORDER BY t.name, t.id
    `;
  }

  trend(query: { sourceId?: string; spaceId?: string; tableId?: string; days?: string }) {
    const days = query.days === "90" ? 90 : 30;
    const today = storageDay(new Date());
    const source = typeof query.sourceId === "string" ? query.sourceId : "";
    const space = typeof query.spaceId === "string" ? query.spaceId : "";
    if (typeof query.tableId === "string" && query.tableId) {
      return prisma.$queryRaw<StorageTrendPoint[]>`
        SELECT day::text AS day, "storageBytes"::text AS "storageBytes", 1 AS spaces, 1 AS "capturedSpaces",
          1 AS "physicalTables", ("storageBytes" IS NOT NULL)::int AS "knownTables"
        FROM daily_table_storage_snapshot
        WHERE "tableId" = ${query.tableId} AND day BETWEEN ${today}::date - ${days - 1}::int AND ${today}::date
        ${source ? Prisma.sql`AND "sourceId" = ${source}` : Prisma.empty}
        ${space ? Prisma.sql`AND "spaceId" = ${space}` : Prisma.empty}
        ORDER BY day
      `;
    }

    return prisma.$queryRaw<StorageTrendPoint[]>`
      SELECT s.day::text AS day, sum(s."storageBytes")::text AS "storageBytes", count(*)::int AS spaces,
        count(s."capturedAt")::int AS "capturedSpaces",
        coalesce(sum(s."physicalTables"), 0)::int AS "physicalTables",
        coalesce(sum(s."knownTables"), 0)::int AS "knownTables"
      FROM daily_storage_snapshot s LEFT JOIN daily_storage_run r ON r.day = s.day
      WHERE (r."finishedAt" IS NOT NULL OR EXISTS (
        SELECT 1 FROM daily_storage_snapshot captured WHERE captured.day = s.day AND captured."capturedAt" IS NOT NULL
      )) AND s.day BETWEEN ${today}::date - ${days - 1}::int AND ${today}::date
        ${source ? Prisma.sql`AND s."sourceId" = ${source}` : Prisma.empty}
        ${space ? Prisma.sql`AND s."spaceId" = ${space}` : Prisma.empty}
      GROUP BY s.day ORDER BY s.day
    `;
  }
}
