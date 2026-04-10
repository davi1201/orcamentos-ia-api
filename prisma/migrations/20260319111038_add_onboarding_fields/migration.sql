-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "businessDescription" TEXT,
ADD COLUMN     "businessType" TEXT,
ADD COLUMN     "onboardingCompleted" BOOLEAN NOT NULL DEFAULT false;
