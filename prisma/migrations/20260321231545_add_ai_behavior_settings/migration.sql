-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "aiAskIfFirstTime" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "aiExplainFirst" TEXT,
ADD COLUMN     "aiTone" TEXT DEFAULT 'amigável e profissional',
ADD COLUMN     "aiWelcomeMessage" TEXT;
