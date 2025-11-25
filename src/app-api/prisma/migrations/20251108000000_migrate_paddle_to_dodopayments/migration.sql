-- Migration: Rename Paddle fields to DodoPayments fields
-- This migration handles the transition from Paddle to DodoPayments payment provider

-- Step 1: Add new DodoPayments columns
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "dodopaymentsSubscriptionId" TEXT;
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "dodopaymentsCustomerId" TEXT;
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "dodopaymentsTransactionId" TEXT;
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "dodopaymentsPriceId" TEXT;

-- Step 2: Copy data from Paddle columns to DodoPayments columns (if data exists)
UPDATE "Subscription" 
SET 
  "dodopaymentsSubscriptionId" = "paddleSubscriptionId",
  "dodopaymentsCustomerId" = "paddleCustomerId",
  "dodopaymentsTransactionId" = "paddleTransactionId",
  "dodopaymentsPriceId" = "paddlePriceId"
WHERE "paddleSubscriptionId" IS NOT NULL;

-- Step 3: Drop old indexes
DROP INDEX IF EXISTS "Subscription_paddleSubscriptionId_key";
DROP INDEX IF EXISTS "Subscription_paddleSubscriptionId_idx";

-- Step 4: Drop old Paddle columns
ALTER TABLE "Subscription" DROP COLUMN IF EXISTS "paddleSubscriptionId";
ALTER TABLE "Subscription" DROP COLUMN IF EXISTS "paddleCustomerId";
ALTER TABLE "Subscription" DROP COLUMN IF EXISTS "paddleTransactionId";
ALTER TABLE "Subscription" DROP COLUMN IF EXISTS "paddlePriceId";

-- Step 5: Create new indexes for DodoPayments columns
CREATE UNIQUE INDEX IF NOT EXISTS "Subscription_dodopaymentsSubscriptionId_key" ON "Subscription"("dodopaymentsSubscriptionId");
CREATE INDEX IF NOT EXISTS "Subscription_dodopaymentsSubscriptionId_idx" ON "Subscription"("dodopaymentsSubscriptionId");

