/*
  Warnings:

  - You are about to drop the column `clerkUserId` on the `Tenant` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "Tenant_clerkUserId_key";

-- AlterTable
ALTER TABLE "Tenant" DROP COLUMN "clerkUserId";
