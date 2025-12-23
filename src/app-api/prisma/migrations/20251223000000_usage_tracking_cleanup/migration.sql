-- UsageQuota: Add new columns for detailed tracking
ALTER TABLE "UsageQuota" ADD COLUMN IF NOT EXISTS "aiInputTokensUsed" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "UsageQuota" ADD COLUMN IF NOT EXISTS "aiOutputTokensUsed" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "UsageQuota" ADD COLUMN IF NOT EXISTS "aiCostUsedMilli" INTEGER NOT NULL DEFAULT 0;

-- UsageQuota: Drop deprecated column
ALTER TABLE "UsageQuota" DROP COLUMN IF EXISTS "aiMessagesUsed";
ALTER TABLE "UsageQuota" DROP COLUMN IF EXISTS "aiCostUsedCents";

-- UsageEvent: Add new columns for detailed tracking
ALTER TABLE "UsageEvent" ADD COLUMN IF NOT EXISTS "inputTokens" INTEGER;
ALTER TABLE "UsageEvent" ADD COLUMN IF NOT EXISTS "outputTokens" INTEGER;

-- UsageEvent: Drop deprecated column
ALTER TABLE "UsageEvent" DROP COLUMN IF EXISTS "costCents";
