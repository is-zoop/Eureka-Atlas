-- Add enabled toggle to model_config so Pi/subscription/custom models can be enabled or disabled without deleting custom parameters or test status.
ALTER TABLE "model_config"
ADD COLUMN IF NOT EXISTS "enabled" BOOLEAN NOT NULL DEFAULT true;
