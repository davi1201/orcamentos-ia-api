-- AlterTable
ALTER TABLE "business_types" ADD COLUMN     "activePipelineStages" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "appointmentLabel" TEXT,
ADD COLUMN     "article" TEXT,
ADD COLUMN     "contextInstructions" TEXT,
ADD COLUMN     "defaultTone" TEXT,
ADD COLUMN     "establishmentLabel" TEXT,
ADD COLUMN     "professionalLabel" TEXT,
ADD COLUMN     "serviceLabel" TEXT,
ADD COLUMN     "slug" TEXT;

-- AlterTable
ALTER TABLE "professionals" ADD COLUMN     "description" TEXT,
ADD COLUMN     "sex" TEXT;
