-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "googleEventId" TEXT;

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "googleCalendarEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "googleCalendarToken" TEXT;
