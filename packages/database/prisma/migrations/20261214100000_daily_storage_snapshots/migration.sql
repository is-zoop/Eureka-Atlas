CREATE TABLE "daily_storage_run" (
    "day" DATE NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    CONSTRAINT "daily_storage_run_pkey" PRIMARY KEY ("day")
);

CREATE TABLE "daily_storage_snapshot" (
    "day" DATE NOT NULL,
    "syncSpaceId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "spaceId" TEXT,
    "capturedAt" TIMESTAMP(3),
    "physicalTables" INTEGER,
    "knownTables" INTEGER,
    "storageBytes" DECIMAL(38,0),
    CONSTRAINT "daily_storage_snapshot_pkey" PRIMARY KEY ("day", "syncSpaceId"),
    CONSTRAINT "daily_storage_snapshot_day_fkey" FOREIGN KEY ("day") REFERENCES "daily_storage_run"("day") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "daily_storage_snapshot_sourceId_day_idx" ON "daily_storage_snapshot"("sourceId", "day");
CREATE INDEX "daily_storage_snapshot_spaceId_day_idx" ON "daily_storage_snapshot"("spaceId", "day");
