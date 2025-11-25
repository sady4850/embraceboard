/*
  Warnings:

  - You are about to drop the column `inputTokens` on the `UsageEvent` table. All the data in the column will be lost.
  - You are about to drop the column `outputTokens` on the `UsageEvent` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "UsageEvent_userId_occurredAt_eventType_idx";

-- AlterTable
ALTER TABLE "UsageEvent" DROP COLUMN "inputTokens",
DROP COLUMN "outputTokens",
ALTER COLUMN "costCents" DROP NOT NULL;

-- CreateTable
CREATE TABLE "UsageQuota" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "aiMessagesUsed" INTEGER NOT NULL DEFAULT 0,
    "aiTokensUsed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UsageQuota_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UsageQuota_userId_key" ON "UsageQuota"("userId");

-- CreateIndex
CREATE INDEX "UsageQuota_userId_idx" ON "UsageQuota"("userId");

-- CreateIndex
CREATE INDEX "UsageQuota_periodEnd_idx" ON "UsageQuota"("periodEnd");

-- AddForeignKey
ALTER TABLE "UsageQuota" ADD CONSTRAINT "UsageQuota_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
