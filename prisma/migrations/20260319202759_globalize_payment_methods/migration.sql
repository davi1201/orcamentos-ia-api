/*
  Warnings:

  - You are about to drop the column `tenantId` on the `PaymentMethod` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "PaymentMethod" DROP CONSTRAINT "PaymentMethod_tenantId_fkey";

-- AlterTable
ALTER TABLE "PaymentMethod" DROP COLUMN "tenantId";
