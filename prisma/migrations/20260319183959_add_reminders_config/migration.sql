-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "confirmationSentAt" TIMESTAMP(3),
ADD COLUMN     "reminderSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "reminder1hEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "reminder24hEnabled" BOOLEAN NOT NULL DEFAULT true;
