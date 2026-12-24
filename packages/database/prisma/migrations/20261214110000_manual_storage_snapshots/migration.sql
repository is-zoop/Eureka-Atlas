ALTER TABLE "daily_storage_snapshot"
    DROP CONSTRAINT "daily_storage_snapshot_day_fkey",
    ADD COLUMN "scheduled" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "capturedBySchedule" BOOLEAN NOT NULL DEFAULT false;

UPDATE "daily_storage_snapshot"
SET "scheduled" = true, "capturedBySchedule" = "capturedAt" IS NOT NULL;
