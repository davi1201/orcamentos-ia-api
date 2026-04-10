-- AlterTable professionals: add canManageViaWhatsapp
ALTER TABLE "professionals" ADD COLUMN IF NOT EXISTS "canManageViaWhatsapp" BOOLEAN NOT NULL DEFAULT false;
