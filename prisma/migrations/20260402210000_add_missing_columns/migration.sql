-- AlterTable tenants: add aiTokenLimit and evolutionInstanceStatus
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "aiTokenLimit" INTEGER;
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "evolutionInstanceStatus" TEXT DEFAULT 'disconnected';

-- AlterTable appointments: add code
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "code" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "appointments_code_key" ON "appointments"("code");
