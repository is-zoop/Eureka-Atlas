import { Module } from "@nestjs/common";
import { DatasourceModule } from "../datasource/datasource.module";
import { MetadataController } from "./metadata.controller";
import { DashboardService } from "./dashboard.service";
import { MetadataSyncService } from "./metadata-sync.service";
import { SystemSettingsModule } from "../system-settings/system-settings.module";
import { DailySyncService } from "./daily-sync.service";
import { StorageHistoryService } from "./storage-history.service";

@Module({
  imports: [DatasourceModule, SystemSettingsModule],
  controllers: [MetadataController],
  providers: [MetadataSyncService, DashboardService, DailySyncService, StorageHistoryService],
})
export class MetadataModule {}
