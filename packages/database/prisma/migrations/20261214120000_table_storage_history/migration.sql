CREATE TABLE "daily_table_storage_snapshot" (
    "day" DATE NOT NULL,
    "tableId" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "storageBytes" BIGINT,
    CONSTRAINT "daily_table_storage_snapshot_pkey" PRIMARY KEY ("tableId", "day")
);

CREATE INDEX "daily_table_storage_snapshot_spaceId_day_idx" ON "daily_table_storage_snapshot"("spaceId", "day");
