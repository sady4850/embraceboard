-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "paddleCustomerId" TEXT,
ADD COLUMN     "paddlePriceId" TEXT,
ADD COLUMN     "paddleSubscriptionId" TEXT,
ADD COLUMN     "paddleTransactionId" TEXT,
ADD COLUMN     "provider" TEXT NOT NULL DEFAULT 'lemonsqueezy';

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_paddleSubscriptionId_key" ON "Subscription"("paddleSubscriptionId");

-- CreateIndex
CREATE INDEX "Subscription_paddleSubscriptionId_idx" ON "Subscription"("paddleSubscriptionId");

-- CreateIndex
CREATE INDEX "Subscription_provider_idx" ON "Subscription"("provider");
