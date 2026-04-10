/*
  Warnings:

  - A unique constraint covering the columns `[externalPaymentId]` on the table `ClientPackage` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "ClientPackage" ADD COLUMN     "externalPaymentId" TEXT,
ADD COLUMN     "paymentLink" TEXT,
ALTER COLUMN "status" SET DEFAULT 'PENDING';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "clientPackageId" TEXT;

-- AlterTable
ALTER TABLE "ServicePackage" ADD COLUMN     "allowAiSales" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "ClientPackage_externalPaymentId_key" ON "ClientPackage"("externalPaymentId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_clientPackageId_fkey" FOREIGN KEY ("clientPackageId") REFERENCES "ClientPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
