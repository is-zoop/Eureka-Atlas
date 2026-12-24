import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";
import { SystemSettingsService } from "../system-settings/system-settings.service";
import { MetadataSyncService } from "./metadata-sync.service";
import { storageDay, StorageHistoryService } from "./storage-history.service";

export function scheduledDay(now: Date, time: string, updatedAt: Date) {
  const day = storageDay(now);
  const due = new Date(`${day}T${time}:00+08:00`);
  return now >= due && updatedAt <= due ? day : null;
}

@Injectable()
export class DailySyncService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(DailySyncService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private claimedDay?: string;

  constructor(
    private readonly settings: SystemSettingsService,
    private readonly metadata: MetadataSyncService,
    private readonly history: StorageHistoryService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick(), 15_000);
    this.timer.unref();
    void this.tick();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async tick(now = new Date()) {
    if (this.running) return;
    this.running = true;
    try {
      const schedule = await this.settings.readDailySync();
      if (!schedule.enabled || !schedule.updatedAt) return;
      const day = scheduledDay(now, schedule.time, schedule.updatedAt);
      if (!day || day === this.claimedDay) return;
      const targets = await this.history.claim(day);
      this.claimedDay = day;
      if (!targets) return;

      const sources = new Map<string, { catalog: string; schema: string }[]>();
      for (const { sourceId, catalog, schema } of targets) {
        const spaces = sources.get(sourceId) ?? [];
        spaces.push({ catalog, schema });
        sources.set(sourceId, spaces);
      }
      for (const [sourceId, spaces] of sources) {
        try {
          const result = await this.metadata.startSync(sourceId, spaces, day);
          if (result.status === "RUNNING") this.logger.warn(`Daily sync skipped busy source ${sourceId}`);
        } catch (error) {
          this.logger.warn(`Daily sync failed for ${sourceId}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      await this.history.finish(day);
    } catch (error) {
      this.logger.error("Daily metadata synchronization could not complete", error instanceof Error ? error.stack : undefined);
    } finally {
      this.running = false;
    }
  }
}
