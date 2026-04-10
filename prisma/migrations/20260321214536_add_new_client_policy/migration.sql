-- CreateEnum
CREATE TYPE "NewClientPolicy" AS ENUM ('OPEN', 'EVALUATION_REQUIRED');

-- AlterTable
ALTER TABLE "services" ADD COLUMN     "isEntryLevel" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "newClientPolicy" "NewClientPolicy" NOT NULL DEFAULT 'OPEN';
