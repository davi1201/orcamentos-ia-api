-- CreateEnum
CREATE TYPE "PipelineState" AS ENUM ('GATHERING', 'QUALIFYING', 'EDUCATING', 'PRESENTING', 'BOOKING');

-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "pipelineState" "PipelineState" NOT NULL DEFAULT 'GATHERING';
