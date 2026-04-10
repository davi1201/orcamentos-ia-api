-- CreateTable
CREATE TABLE "faq_question_suggestions" (
    "id" TEXT NOT NULL,
    "businessTypeId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "faq_question_suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "faq_question_suggestions_businessTypeId_question_key" ON "faq_question_suggestions"("businessTypeId", "question");

-- CreateIndex
CREATE INDEX "faq_question_suggestions_businessTypeId_isActive_category_order_idx" ON "faq_question_suggestions"("businessTypeId", "isActive", "category", "order");

-- AddForeignKey
ALTER TABLE "faq_question_suggestions" ADD CONSTRAINT "faq_question_suggestions_businessTypeId_fkey" FOREIGN KEY ("businessTypeId") REFERENCES "business_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;
