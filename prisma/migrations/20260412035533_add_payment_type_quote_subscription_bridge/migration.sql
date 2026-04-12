-- CreateEnum
CREATE TYPE "PaymentType" AS ENUM ('APPOINTMENT', 'PACKAGE', 'SUBSCRIPTION', 'QUOTE');

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "clientSubscriptionId" TEXT,
ADD COLUMN     "paymentType" "PaymentType" NOT NULL DEFAULT 'APPOINTMENT',
ADD COLUMN     "quoteDraftId" TEXT;

-- CreateIndex
CREATE INDEX "payments_paymentType_idx" ON "payments"("paymentType");

-- CreateIndex
CREATE INDEX "payments_quoteDraftId_idx" ON "payments"("quoteDraftId");

-- CreateIndex
CREATE INDEX "payments_clientSubscriptionId_idx" ON "payments"("clientSubscriptionId");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_clientSubscriptionId_fkey" FOREIGN KEY ("clientSubscriptionId") REFERENCES "client_subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_quoteDraftId_fkey" FOREIGN KEY ("quoteDraftId") REFERENCES "quote_drafts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
