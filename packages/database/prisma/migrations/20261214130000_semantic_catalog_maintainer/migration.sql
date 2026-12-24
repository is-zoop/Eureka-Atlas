ALTER TABLE "semantic_metric_catalog" ADD COLUMN "editedByName" TEXT, DROP COLUMN "owner";
ALTER TABLE "semantic_dimension_catalog" ADD COLUMN "editedByName" TEXT, DROP COLUMN "owner";
