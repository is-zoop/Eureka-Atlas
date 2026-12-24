import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from "@nestjs/common";
import {
  DataSourceSyncStatus,
  GovernanceTaskStatus,
  Prisma,
  prisma,
} from "@flarex/database";
import type { AssetGovernanceStatus, AssetObjectType } from "@flarex/types" with { "resolution-mode": "import" };
import { assetGovernanceStatus, assetObjectType } from "./asset-fields";
import { storageDay, StorageHistoryService } from "./storage-history.service";
import { DatasourceService } from "../datasource/datasource.service";
import { DataSourceAdapterFactory } from "./database-adapters";
import { DataSpace, displaySpace, RemoteTable, SourceAdapter, StorageStatisticsUnavailable } from "./datasource-adapter";

type SyncCounts = {
  projects: { created: number; updated: number };
  tables: { created: number; updated: number; deprecated: number };
  columns: { created: number; updated: number; deprecated: number };
};
export type ListTablesInput = {
  q?: string;
  space?: string;
  sourceId?: string;
  type?: string;
  governanceStatus?: AssetGovernanceStatus;
  sortBy?: string;
  sortDirection?: string;
  page?: string | number;
  pageSize?: string | number;
};
export type SyncSpaceInput = { catalog?: unknown; schema?: unknown };
type AssetListRow = {
  id: string;
  name: string;
  type: AssetObjectType;
  comment: string | null;
  businessName: string | null;
  businessDescription: string | null;
  space: string;
  source: string;
  columnCount: number;
  storageBytes: bigint | null;
  updatedAt: Date;
  lastUpdatedBy: string | null;
  governanceStatus: NonNullable<ListTablesInput["governanceStatus"]>;
  hasPackage: boolean;
};
const assetObjectTypes: AssetObjectType[] = ["TABLE", "VIEW"];
const assetSortColumns = new Map<string, Prisma.Sql>([
  ["name", Prisma.sql`name`],
  ["businessDescription", Prisma.sql`NULLIF("businessDescription", '')`],
  ["space", Prisma.sql`space`],
  ["type", Prisma.sql`type`],
  ["columnCount", Prisma.sql`"columnCount"`],
  ["storageBytes", Prisma.sql`"storageBytes"`],
  ["updatedAt", Prisma.sql`"updatedAt"`],
  ["lastUpdatedBy", Prisma.sql`NULLIF("lastUpdatedBy", '')`],
  ["governanceStatus", Prisma.sql`CASE "governanceStatus" WHEN 'UNGOVERNED' THEN 0 WHEN 'DRAFT' THEN 1 ELSE 2 END`],
]);
const storageCollectionError = "无法采集表存储用量，请检查数据源连接和存储统计接口。";
const spaceKey = (catalog: string, schema: string) => `${catalog}\u0000${schema}`;
const TABLE_SYNC_CONCURRENCY = 5;
const stringValue = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";
const positiveInteger = (
  value: string | number | undefined,
  fallback: number,
) => {
  const parsed =
    typeof value === "number" ? value : Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
};

@Injectable()
export class MetadataSyncService implements OnModuleInit {
  private readonly logger = new Logger(MetadataSyncService.name);
  private readonly activeSyncs = new Set<string>();
  private readonly activeTableWrites = new Set<string>();
  constructor(
    private readonly datasourceService: DatasourceService,
    private readonly adapters: DataSourceAdapterFactory,
    private readonly storageHistory: StorageHistoryService,
  ) {}

  async onModuleInit() {
    await prisma.dataSource.updateMany({
      where: { syncStatus: DataSourceSyncStatus.RUNNING },
      data: {
        syncStatus: DataSourceSyncStatus.FAILED,
        syncFinishedAt: new Date(),
        syncError: "同步在服务重启前未完成，请重新同步。",
      },
    });
    await prisma.dataSourceSyncSpace.updateMany({
      where: { syncStatus: DataSourceSyncStatus.RUNNING },
      data: {
        syncStatus: DataSourceSyncStatus.FAILED,
        syncFinishedAt: new Date(),
        syncError: "同步在服务重启前未完成，请重新同步。",
      },
    });
  }

  async startSync(dataSourceId: string, requestedSpaces: SyncSpaceInput[], scheduledDay?: string) {
    const source =
      await this.datasourceService.getWithCredentials(dataSourceId);
    if (source.syncStatus === DataSourceSyncStatus.RUNNING)
      return { status: "RUNNING" as const };
    if (this.activeSyncs.has(dataSourceId))
      return { status: "RUNNING" as const };
    if (!requestedSpaces.length)
      throw new NotFoundException("请至少选择一个数据空间");
    if (this.activeTableWrites.has(dataSourceId))
      throw new ConflictException("该数据源正在导入表或更新 Schema，请稍后重试。");
    this.activeSyncs.add(dataSourceId);
    try {
      const { startedAt, spaces, client } = await this.prepareSync(dataSourceId, requestedSpaces, this.adapters.create(source), Boolean(scheduledDay));
      const work = this.sync(dataSourceId, spaces, client, source.region)
        .then(() => this.storageHistory.capture(
          scheduledDay ?? storageDay(startedAt), dataSourceId, startedAt, Boolean(scheduledDay),
        ))
        .finally(() => this.activeSyncs.delete(dataSourceId));
      if (scheduledDay) await work;
      else void work.catch((error) => this.logger.error(
        `Metadata synchronization failed for data source ${dataSourceId}`,
        error instanceof Error ? error.stack : undefined,
      ));
      return { status: "STARTED" as const };
    } catch (error) {
      this.activeSyncs.delete(dataSourceId);
      throw error;
    }
  }

  private async prepareSync(
    dataSourceId: string,
    requestedSpaces: SyncSpaceInput[],
    client: SourceAdapter,
    scheduled: boolean,
  ) {
    const discovered = await client.listNamespaces();
    const discoveredByKey = new Map(
      discovered.map((space) => [spaceKey(space.catalog, space.schema), space]),
    );
    const spaces = requestedSpaces.flatMap((input) => {
      const catalog = stringValue(input.catalog);
      const schema = stringValue(input.schema);
      const space = discoveredByKey.get(spaceKey(catalog, schema));
      if (!space && !scheduled) throw new NotFoundException("选择的数据空间已不存在或无访问权限");
      return space ? [space] : [];
    });
    if (!spaces.length) throw new NotFoundException("没有可同步的数据空间");
    const startedAt = new Date();
    await prisma.$transaction([
      prisma.dataSource.update({
        where: { id: dataSourceId },
        data: {
          syncStatus: DataSourceSyncStatus.RUNNING,
          syncTotalTables: 0,
          syncProcessedTables: 0,
          syncSyncedTables: 0,
          syncSkippedTables: 0,
          syncFailedTables: 0,
          syncError: null,
          syncStartedAt: startedAt,
          syncFinishedAt: null,
        },
      }),
      ...(!scheduled ? [prisma.dataSourceSyncSpace.updateMany({
        where: { dataSourceId },
        data: { selected: false },
      })] : []),
      ...spaces.map((space) =>
        prisma.dataSourceSyncSpace.upsert({
          where: {
            dataSourceId_catalog_schema: {
              dataSourceId,
              catalog: space.catalog,
              schema: space.schema,
            },
          },
          create: {
            dataSourceId,
            catalog: space.catalog,
            schema: space.schema,
            name: space.name,
            description: space.description ?? null,
            selected: true,
            syncStatus: DataSourceSyncStatus.RUNNING,
            syncStartedAt: startedAt,
          },
          update: {
            name: space.name,
            description: space.description ?? null,
            selected: true,
            syncStatus: DataSourceSyncStatus.RUNNING,
            syncTotalTables: 0,
            syncProcessedTables: 0,
            syncSyncedTables: 0,
            syncSkippedTables: 0,
            syncFailedTables: 0,
            syncError: null,
            syncStartedAt: startedAt,
            syncFinishedAt: null,
          },
        }),
      ),
    ]);
    return { startedAt, spaces, client };
  }

  private async sync(dataSourceId: string, spaces: DataSpace[], client: SourceAdapter, region: string) {
    const counts: SyncCounts = {
      projects: { created: 0, updated: 0 },
      tables: { created: 0, updated: 0, deprecated: 0 },
      columns: { created: 0, updated: 0, deprecated: 0 },
    };
    const failedTables: Array<{ name: string; message: string }> = [];
    const storageErrors: string[] = [];
    let total = 0;
    let processed = 0;
    let synced = 0;
    let skipped = 0;
    try {
      const tableGroups: Array<{
        space: DataSpace;
        tables: Array<{ name: string; updatedAt?: Date }>;
      }> = [];
      for (const space of spaces) {
        try {
          const tables = await client.listTables(space);
          tableGroups.push({ space, tables });
          await prisma.dataSourceSyncSpace.update({
            where: {
              dataSourceId_catalog_schema: {
                dataSourceId,
                catalog: space.catalog,
                schema: space.schema,
              },
            },
            data: { syncStatus: "RUNNING", syncTotalTables: tables.length },
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "无法读取表清单";
          failedTables.push({ name: space.name, message });
          await prisma.dataSourceSyncSpace.update({
            where: {
              dataSourceId_catalog_schema: {
                dataSourceId,
                catalog: space.catalog,
                schema: space.schema,
              },
            },
            data: {
              syncStatus: "FAILED",
              syncFailedTables: 1,
              syncError: message,
              syncFinishedAt: new Date(),
            },
          });
        }
      }
      total = tableGroups.reduce((sum, group) => sum + group.tables.length, 0);
      await this.updateProgress(
        dataSourceId,
        total,
        processed,
        synced,
        skipped,
        failedTables.length,
      );
      for (const { space, tables: remoteTables } of tableGroups) {
        let spaceProcessed = 0;
        let spaceSynced = 0;
        let spaceSkipped = 0;
        const failedBeforeSpace = failedTables.length;
        const projectName = displaySpace(space.catalog, space.schema);
        const existingProject = await prisma.metaProject.findUnique({
          where: { dataSourceId_name: { dataSourceId, name: projectName } },
        });
        const project = await this.saveProject(dataSourceId, space, region);
        counts.projects[existingProject ? "updated" : "created"]++;
        const { storage, error: storageError } = remoteTables.length ? await this.collectTableStorage(client, space) : {};
        if (storageError) storageErrors.push(`${projectName}: ${storageError}`);
        const names = remoteTables.map((table) => table.name);
        const retiredTables = await prisma.metaTable.updateMany({
          where: {
            metaProjectId: project.id,
            name: { notIn: names },
            status: "ACTIVE",
          },
          data: { status: "DEPRECATED" },
        });
        counts.tables.deprecated += retiredTables.count;
        const existingTables = await prisma.metaTable.findMany({
          where: { metaProjectId: project.id },
          select: { id: true, name: true, status: true, sourceUpdatedAt: true, updatedAt: true, storageBytes: true },
        });
        const existingByName = new Map(
          existingTables.map((table) => [table.name, table]),
        );
        // Fetching table schemas one by one is unnecessarily slow for a project
        // with many tables and can exceed the web request timeout. Keep the
        // concurrency deliberately small so MaxCompute is not flooded.
        for (let offset = 0; offset < remoteTables.length; offset += TABLE_SYNC_CONCURRENCY) {
          const batch = remoteTables.slice(offset, offset + TABLE_SYNC_CONCURRENCY);
          await Promise.all(
            batch.map(async (item) => {
              try {
                const known = existingByName.get(item.name);
                if (
                  item.updatedAt &&
                  known?.status === "ACTIVE" &&
                  known.sourceUpdatedAt?.getTime() === item.updatedAt.getTime()
                ) {
                  const storageBytes = storage?.get(item.name) ?? null;
                  if (storage && storageBytes !== known.storageBytes) {
                    await prisma.metaTable.update({
                      where: { id: known.id },
                      data: { storageBytes, updatedAt: known.updatedAt },
                    });
                  }
                  skipped++;
                  spaceSkipped++;
                  return;
                }
                const tableData = await client.getTableMetadata(
                  space,
                  item.name,
                );
                const existingTable = existingByName.get(tableData.name);
                const columnCounts = await this.saveTableSchema(
                  project.id,
                  tableData.name,
                  tableData,
                  tableData.updatedAt ?? item.updatedAt,
                  storage,
                );
                counts.tables[existingTable ? "updated" : "created"]++;
                counts.columns.created += columnCounts.created;
                counts.columns.updated += columnCounts.updated;
                counts.columns.deprecated += columnCounts.deprecated;
                synced++;
                spaceSynced++;
              } catch (error) {
                failedTables.push({
                  name: item.name,
                  message:
                    error instanceof Error
                      ? error.message
                      : "Unable to synchronize table metadata",
                });
              }
            }),
          );
          processed += batch.length;
          spaceProcessed += batch.length;
          await this.updateProgress(
            dataSourceId,
            total,
            processed,
            synced,
            skipped,
            failedTables.length,
          );
          await prisma.dataSourceSyncSpace.update({
            where: {
              dataSourceId_catalog_schema: {
                dataSourceId,
                catalog: space.catalog,
                schema: space.schema,
              },
            },
            data: {
              syncProcessedTables: spaceProcessed,
              syncSyncedTables: spaceSynced,
              syncSkippedTables: spaceSkipped,
              syncFailedTables: failedTables.length - failedBeforeSpace,
            },
          });
        }
        const spaceFailed = failedTables.length - failedBeforeSpace;
        await prisma.dataSourceSyncSpace.update({
          where: {
            dataSourceId_catalog_schema: {
              dataSourceId,
              catalog: space.catalog,
              schema: space.schema,
            },
          },
          data: {
            syncStatus:
              spaceFailed === 0
                ? storageError ? "PARTIAL_FAILED" : "SUCCEEDED"
                : spaceSynced || spaceSkipped
                  ? "PARTIAL_FAILED"
                  : "FAILED",
            syncProcessedTables: spaceProcessed,
            syncSyncedTables: spaceSynced,
            syncSkippedTables: spaceSkipped,
            syncFailedTables: spaceFailed,
            syncError: [
              ...failedTables.slice(failedBeforeSpace, failedBeforeSpace + 3).map((item) => `${item.name}: ${item.message}`),
              storageError,
            ].filter(Boolean).join("；") || null,
            syncFinishedAt: new Date(),
            lastSyncedAt: new Date(),
          },
        });
      }
      await this.datasourceService.markSynced(dataSourceId);
      const syncStatus =
        failedTables.length === 0
          ? storageErrors.length ? "PARTIAL_FAILED" : "SUCCEEDED"
          : synced || skipped
            ? "PARTIAL_FAILED"
            : "FAILED";
      await prisma.dataSource.update({
        where: { id: dataSourceId },
        data: {
          syncStatus,
          syncProcessedTables: processed,
          syncSyncedTables: synced,
          syncSkippedTables: skipped,
          syncFailedTables: failedTables.length,
          syncFinishedAt: new Date(),
          syncError: [
            ...failedTables.slice(0, 3).map((item) => `${item.name}: ${item.message}`),
            ...storageErrors.slice(0, 3),
          ].join("；") || null,
        },
      });
      return { dataSourceId, counts, failedTables };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Metadata synchronization failed";
      await prisma.dataSourceSyncSpace.updateMany({
        where: { dataSourceId, syncStatus: "RUNNING" },
        data: {
          syncStatus: "FAILED",
          syncFinishedAt: new Date(),
          syncError: message,
        },
      });
      await prisma.dataSource.update({
        where: { id: dataSourceId },
        data: {
          syncStatus: "FAILED",
          syncFinishedAt: new Date(),
          syncError: message,
        },
      });
      throw error;
    }
  }

  async listUnimportedTables(spaceId: string) {
    const space = await this.requireSyncSpace(spaceId);
    const source = await this.datasourceService.getWithCredentials(space.dataSourceId);
    const [tables, imported] = await Promise.all([
      this.readSourceTables(this.adapters.create(source), space),
      this.getImportedTableNames(space),
    ]);
    return tables.filter((table) => !imported.has(table.name)).map((table) => ({ name: table.name }));
  }

  async importTables(spaceId: string, names: string[]) {
    const space = await this.requireSyncSpace(spaceId);
    const { dataSourceId } = space;
    const source = await this.datasourceService.getWithCredentials(dataSourceId);
    this.startTableWrite(dataSourceId, source.syncStatus);
    try {
      const client = this.adapters.create(source);
      const [tables, imported] = await Promise.all([
        this.readSourceTables(client, space),
        this.getImportedTableNames(space),
      ]);
      const remoteTables = new Map(tables.map((table) => [table.name, table]));
      const result = { imported: [] as string[], skipped: [] as string[], failed: [] as Array<{ name: string; message: string }> };
      const pending = names.filter((name) => {
        if (imported.has(name)) {
          result.skipped.push(name);
          return false;
        }
        if (remoteTables.has(name)) return true;
        result.failed.push({ name, message: "源表不存在或当前数据源账号无权访问。" });
        return false;
      });
      if (!pending.length) return result;

      const project = await this.saveProject(dataSourceId, space, source.region);
      const { storage } = await this.collectTableStorage(client, space);
      for (let offset = 0; offset < pending.length; offset += TABLE_SYNC_CONCURRENCY) {
        await Promise.all(pending.slice(offset, offset + TABLE_SYNC_CONCURRENCY).map(async (name) => {
          try {
            const table = await this.readSourceTable(client, space, name);
            await this.saveTableSchema(project.id, name, table, table.updatedAt ?? remoteTables.get(name)?.updatedAt, storage);
            result.imported.push(name);
          } catch (error) {
            result.failed.push({
              name,
              message: error instanceof NotFoundException || error instanceof BadGatewayException
                ? error.message
                : "无法保存表结构，请稍后重试。",
            });
          }
        }));
      }
      return result;
    } finally {
      this.activeTableWrites.delete(dataSourceId);
    }
  }

  private async requireSyncSpace(id: string) {
    const space = await prisma.dataSourceSyncSpace.findUnique({ where: { id } });
    if (!space) throw new NotFoundException("找不到该数据空间，请刷新后重试。");
    return { ...space, description: space.description ?? undefined };
  }

  private async getImportedTableNames(space: DataSpace & { dataSourceId: string }) {
    const tables = await prisma.metaTable.findMany({
      where: {
        status: "ACTIVE",
        metaProject: { dataSourceId: space.dataSourceId, name: displaySpace(space.catalog, space.schema), status: "ACTIVE" },
      },
      select: { name: true },
    });
    return new Set(tables.map((table) => table.name));
  }

  private async readSourceTables(client: SourceAdapter, space: DataSpace) {
    try {
      return await client.listTables(space);
    } catch (error) {
      throw new BadGatewayException("无法读取数据空间的表清单，请检查数据源连接和访问权限。", { cause: error });
    }
  }

  private async readSourceTable(client: SourceAdapter, space: DataSpace, name: string) {
    try {
      return await client.getTableMetadata(space, name);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw new BadGatewayException("无法从数据源读取表结构，请检查数据源连接和表访问权限。", { cause: error });
    }
  }

  private async collectTableStorage(client: SourceAdapter, space: DataSpace) {
    try {
      return { storage: await client.listTableStorage(space) };
    } catch (error) {
      const message = error instanceof StorageStatisticsUnavailable ? error.message : storageCollectionError;
      this.logger.warn(`${displaySpace(space.catalog, space.schema)}: ${message}`);
      return { error: message };
    }
  }

  private startTableWrite(dataSourceId: string, syncStatus: DataSourceSyncStatus) {
    if (syncStatus === DataSourceSyncStatus.RUNNING || this.activeSyncs.has(dataSourceId))
      throw new ConflictException("该数据源正在同步，请在同步完成后重试。");
    if (this.activeTableWrites.has(dataSourceId))
      throw new ConflictException("该数据源正在导入表或更新 Schema，请稍后重试。");
    this.activeTableWrites.add(dataSourceId);
  }

  async refreshTableSchema(id: string) {
    const table = await prisma.metaTable.findUnique({
      where: { id },
      include: { metaProject: true },
    });
    if (!table) throw new NotFoundException("找不到该数据表");

    const { dataSourceId, name, catalog, schema } = table.metaProject;
    const source = await this.datasourceService.getWithCredentials(dataSourceId);
    this.startTableWrite(dataSourceId, source.syncStatus);
    try {
      const tableData = await this.readSourceTable(this.adapters.create(source), { name, catalog, schema }, table.name);
      await this.saveTableSchema(table.metaProjectId, table.name, tableData);
      const [detail, columns] = await Promise.all([this.getTable(id), this.getActiveColumns(id)]);
      return { table: detail, columns };
    } finally {
      this.activeTableWrites.delete(dataSourceId);
    }
  }

  private saveProject(
    dataSourceId: string,
    space: DataSpace,
    region: string,
  ) {
    const name = displaySpace(space.catalog, space.schema);
    const fields = {
      catalog: space.catalog,
      schema: space.schema,
      description: space.description ?? null,
      region,
      status: "ACTIVE" as const,
      lastSyncedAt: new Date(),
    };
    return prisma.metaProject.upsert({
      where: { dataSourceId_name: { dataSourceId, name } },
      create: { ...fields, dataSourceId, name },
      update: fields,
    });
  }

  private saveTableSchema(
    metaProjectId: string,
    name: string,
    remote: RemoteTable,
    sourceUpdatedAt = remote.updatedAt,
    storage?: Map<string, bigint>,
  ) {
    return prisma.$transaction(async (tx) => {
      const tableFields = {
        type: remote.type,
        comment: remote.comment ?? null,
        sourceUpdatedAt: sourceUpdatedAt ?? null,
        lastSyncedAt: new Date(),
        status: "ACTIVE" as const,
        ...(storage && { storageBytes: storage.get(name) ?? null }),
      };
      const { id: metaTableId } = await tx.metaTable.upsert({
        where: { metaProjectId_name: { metaProjectId, name } },
        create: { ...tableFields, metaProjectId, name },
        update: tableFields,
        select: { id: true },
      });
      const currentColumns = await tx.metaColumn.findMany({
        where: { metaTableId },
        select: { name: true },
      });
      const existingNames = new Set(currentColumns.map((column) => column.name));
      const retired = await tx.metaColumn.updateMany({
        where: { metaTableId, status: "ACTIVE", name: { notIn: remote.columns.map((column) => column.name) } },
        data: { status: "DEPRECATED" },
      });
      let updated = 0;
      for (const [ordinal, column] of remote.columns.entries()) {
        const columnFields = {
          dataType: column.dataType,
          normalizedType: column.normalizedType,
          comment: column.comment ?? null,
          ordinal,
          isNullable: column.isNullable ?? null,
          defaultValue: column.defaultValue ?? null,
          isPrimaryKey: column.isPrimaryKey ?? false,
          isPartition: column.isPartition,
          length: column.length === undefined ? null : BigInt(column.length),
          precision: column.precision ?? null,
          scale: column.scale ?? null,
          status: "ACTIVE" as const,
        };
        await tx.metaColumn.upsert({
          where: { metaTableId_name: { metaTableId, name: column.name } },
          create: { ...columnFields, metaTableId, name: column.name },
          update: columnFields,
        });
        if (existingNames.has(column.name)) updated++;
      }
      return { created: remote.columns.length - updated, updated, deprecated: retired.count };
    });
  }

  private updateProgress(
    dataSourceId: string,
    total: number,
    processed: number,
    synced: number,
    skipped: number,
    failed: number,
  ) {
    return prisma.dataSource.update({
      where: { id: dataSourceId },
      data: {
        syncTotalTables: total,
        syncProcessedTables: processed,
        syncSyncedTables: synced,
        syncSkippedTables: skipped,
        syncFailedTables: failed,
      },
    });
  }

  async listTables(input: ListTablesInput = {}) {
    const q = stringValue(input.q);
    const space = stringValue(input.space);
    const sourceId = stringValue(input.sourceId);
    const type = stringValue(input.type);
    const status = input.governanceStatus;
    const search = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const sortColumn = assetSortColumns.get(input.sortBy ?? "");
    const direction = input.sortDirection === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    const orderBy = sortColumn ? Prisma.sql`${sortColumn} ${direction} NULLS LAST,` : Prisma.empty;
    const pageSize = Math.min(positiveInteger(input.pageSize, 20), 100);

    const assetRows = Prisma.sql`
      WITH assets AS (
        SELECT t.id, t.name, ${assetObjectType} AS type, t.comment, s."businessName",
          s.description AS "businessDescription", p.name AS space, p."dataSourceId" AS source,
          (SELECT COUNT(*)::int FROM meta_column c WHERE c."metaTableId" = t.id AND c.status = 'ACTIVE') AS "columnCount",
          t."storageBytes", COALESCE(t."sourceUpdatedAt", t."updatedAt") AS "updatedAt",
          s."publishedByName" AS "lastUpdatedBy",
          ${assetGovernanceStatus} AS "governanceStatus",
          EXISTS (SELECT 1 FROM semantic_package sp WHERE sp."metaTableId" = t.id) AS "hasPackage"
        FROM meta_table t
        JOIN meta_project p ON p.id = t."metaProjectId"
        LEFT JOIN table_semantic s ON s."metaTableId" = t.id
        WHERE t.status = 'ACTIVE' AND p.status = 'ACTIVE'
          ${space ? Prisma.sql`AND p.name = ${space}` : Prisma.empty}
          ${sourceId ? Prisma.sql`AND p."dataSourceId" = ${sourceId}` : Prisma.empty}
          ${type ? Prisma.sql`AND ${assetObjectType} = ${type}` : Prisma.empty}
          ${q ? Prisma.sql`AND (t.name ILIKE ${search} OR t.comment ILIKE ${search}
            OR s."businessName" ILIKE ${search} OR s.description ILIKE ${search})` : Prisma.empty}
      )
    `;
    const statusFilter = status === "COMPLETED" || status === "DRAFT" || status === "UNGOVERNED"
      ? Prisma.sql`WHERE "governanceStatus" = ${status}`
      : Prisma.empty;

    const [[{ total }], projects, sources] = await Promise.all([
      prisma.$queryRaw<Array<{ total: number }>>`${assetRows} SELECT COUNT(*)::int AS total FROM assets ${statusFilter}`,
      prisma.metaProject.findMany({
        where: { status: "ACTIVE", tables: { some: { status: "ACTIVE" } } },
        select: { name: true },
        distinct: ["name"],
        orderBy: { name: "asc" },
      }),
      prisma.dataSource.findMany({
        where: { projects: { some: { status: "ACTIVE", tables: { some: { status: "ACTIVE" } } } } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ]);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(positiveInteger(input.page, 1), totalPages);
    const tables = total ? await prisma.$queryRaw<AssetListRow[]>`
      ${assetRows} SELECT * FROM assets ${statusFilter}
      ORDER BY ${orderBy} space ASC, name ASC, id ASC
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    ` : [];
    return {
      items: tables.map((table) => ({ ...table, storageBytes: table.storageBytes?.toString() ?? null })),
      total,
      page,
      pageSize,
      totalPages,
      filters: {
        spaces: projects.map((item) => item.name),
        sources,
        types: assetObjectTypes,
      },
    };
  }

  async getTable(id: string) {
    const table = await prisma.metaTable.findUnique({
      where: { id },
      include: {
        metaProject: true,
        semantic: { select: { id: true, publishedByName: true } },
        semanticPackage: { select: { id: true } },
        governanceTasks: {
          where: { status: { not: GovernanceTaskStatus.COMPLETED } },
          select: { id: true },
          take: 1,
        },
      },
    });
    if (!table) throw new NotFoundException("Table not found");
    return {
      id: table.id,
      name: table.name,
      type: table.type,
      comment: table.comment,
      space: table.metaProject.name,
      catalog: table.metaProject.catalog,
      schema: table.metaProject.schema,
      updatedAt: table.sourceUpdatedAt ?? table.updatedAt,
      lastUpdatedBy: table.semantic?.publishedByName ?? null,
      status: table.status,
      governanceStatus: table.semantic
        ? "COMPLETED"
        : table.governanceTasks.length
          ? "DRAFT"
          : "UNGOVERNED",
      hasPackage: Boolean(table.semanticPackage),
    };
  }

  async listColumns(id: string) {
    await this.getTable(id);
    return this.getActiveColumns(id);
  }

  private async getActiveColumns(id: string) {
    const columns = await prisma.metaColumn.findMany({
      where: { metaTableId: id, status: "ACTIVE" },
      orderBy: { ordinal: "asc" },
      select: {
        id: true,
        name: true,
        dataType: true,
        normalizedType: true,
        comment: true,
        ordinal: true,
        isNullable: true,
        defaultValue: true,
        isPrimaryKey: true,
        isPartition: true,
        length: true,
        precision: true,
        scale: true,
      },
    });
    return columns.map((column) => ({
      ...column,
      length: column.length == null ? null : Number(column.length),
    }));
  }
}
