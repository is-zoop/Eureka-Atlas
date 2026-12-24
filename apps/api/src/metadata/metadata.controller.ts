import { BadRequestException, Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { ListTablesInput, MetadataSyncService, SyncSpaceInput } from "./metadata-sync.service";

import { RequirePermission } from "../auth/permission.decorator";
import { DashboardService, DashboardQuery } from "./dashboard.service";
import { StorageHistoryService } from "./storage-history.service";

@RequirePermission("assets.read")
@Controller("metadata")
export class MetadataController {
  constructor(
    private readonly metadataService: MetadataSyncService,
    private readonly dashboard: DashboardService,
    private readonly history: StorageHistoryService,
  ) {}

  @Get("dashboard") overview() { return this.dashboard.overview(); }
  @Get("dashboard/tables") dashboardTables(@Query() query: DashboardQuery) { return this.dashboard.tables(query); }
  @Get("dashboard/storage-trend")
  storageTrend(@Query() query: { sourceId?: string; spaceId?: string; tableId?: string; days?: string }) { return this.history.trend(query); }

  @Get("dashboard/storage-tables")
  storageTables(@Query("spaceId") spaceId?: string) { return this.history.tableOptions(spaceId); }

  @RequirePermission("system.manage")
  @Post("sync") sync(@Body() body: { dataSourceId?: string; spaces?: SyncSpaceInput[] }) {
    if (!body.dataSourceId) throw new BadRequestException("dataSourceId is required");
    if (!Array.isArray(body.spaces) || !body.spaces.length)
      throw new BadRequestException("至少选择一个数据空间");
    return this.metadataService.startSync(body.dataSourceId, body.spaces);
  }
  @Get("tables") listTables(@Query() query: ListTablesInput) { return this.metadataService.listTables(query); }
  @Get("tables/:id") getTable(@Param("id") id: string) { return this.metadataService.getTable(id); }
  @Get("tables/:id/columns") listColumns(@Param("id") id: string) { return this.metadataService.listColumns(id); }

  @RequirePermission("system.manage")
  @Get("spaces/:id/unimported-tables")
  listUnimportedTables(@Param("id") id: string) {
    return this.metadataService.listUnimportedTables(id);
  }

  @RequirePermission("system.manage")
  @Post("spaces/:id/import-tables")
  importTables(@Param("id") id: string, @Body() body: { tableNames?: unknown }) {
    const names = body?.tableNames;
    if (!Array.isArray(names) || !names.length || !names.every((name): name is string => typeof name === "string" && Boolean(name.trim())))
      throw new BadRequestException("请至少选择一张待导入的表。");
    return this.metadataService.importTables(id, [...new Set(names)]);
  }

  @RequirePermission("governance.write")
  @Post("tables/:id/refresh-schema")
  refreshTableSchema(@Param("id") id: string) {
    return this.metadataService.refreshTableSchema(id);
  }
}
