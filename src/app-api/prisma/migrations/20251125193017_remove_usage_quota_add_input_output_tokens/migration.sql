/*
  Warnings:

  - You are about to drop the `UsageQuota` table. If the table is not empty, all the data it contains will be lost.
  - Made the column `costCents` on table `UsageEvent` required. This step will fail if there are existing NULL values in that column.

*/
-- DropForeignKey
ALTER TABLE "UsageQuota" DROP CONSTRAINT "UsageQuota_userId_fkey";

-- AlterTable
ALTER TABLE "UsageEvent" ADD COLUMN     "inputTokens" INTEGER,
ADD COLUMN     "outputTokens" INTEGER,
ALTER COLUMN "costCents" SET NOT NULL;

-- DropTable
DROP TABLE "UsageQuota";

-- CreateIndex
CREATE INDEX "UsageEvent_userId_occurredAt_eventType_idx" ON "UsageEvent"("userId", "occurredAt", "eventType");
