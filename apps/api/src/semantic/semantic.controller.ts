import { Body, Controller, Get, Param, Patch, Query, Req } from "@nestjs/common";
import type { AuthRequest } from "../auth/auth.types";
import { SemanticCatalogService } from "./semantic-catalog.service";
import { SelectableSemanticTablesService } from "./selectable-semantic-tables.service";

import { RequirePermission } from "../auth/permission.decorator";

@RequirePermission("assets.read")
@Controller("semantic")
export class SemanticController {
  constructor(
    private readonly catalogs: SemanticCatalogService,
    private readonly selectableTables: SelectableSemanticTablesService,
  ) {}
  @Get("queryable-tables") queryableTables() { return this.selectableTables.list(); }
  @Get("metrics") metrics(@Query() query: Record<string, unknown>) { return this.catalogs.metrics(query); }
  @Get("metrics/:id") metric(@Param("id") id: string) { return this.catalogs.metric(id); }
  @RequirePermission("governance.write")
  @Patch("metrics/:id") updateMetric(@Req() request: AuthRequest, @Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.catalogs.updateMetric(id, body, request.authUser?.name ?? null);
  }
  @Get("dimensions") dimensions(@Query() query: Record<string, unknown>) { return this.catalogs.dimensions(query); }
  @Get("dimensions/:id") dimension(@Param("id") id: string) { return this.catalogs.dimension(id); }
  @RequirePermission("governance.write")
  @Patch("dimensions/:id") updateDimension(@Req() request: AuthRequest, @Param("id") id: string, @Body() body: Record<string, unknown>) {
    return this.catalogs.updateDimension(id, body, request.authUser?.name ?? null);
  }
}
