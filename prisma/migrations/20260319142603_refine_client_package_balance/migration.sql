/*
  Warnings:

  - You are about to drop the column `remainingSessions` on the `ClientPackage` table. All the data in the column will be lost.
  - You are about to drop the column `totalSessions` on the `ClientPackage` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "ClientPackage" DROP COLUMN "remainingSessions",
DROP COLUMN "totalSessions";

-- CreateTable
CREATE TABLE "ClientPackageItem" (
    "id" TEXT NOT NULL,
    "clientPackageId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "totalSessions" INTEGER NOT NULL,
    "remainingSessions" INTEGER NOT NULL,

    CONSTRAINT "ClientPackageItem_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "ClientPackageItem" ADD CONSTRAINT "ClientPackageItem_clientPackageId_fkey" FOREIGN KEY ("clientPackageId") REFERENCES "ClientPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPackageItem" ADD CONSTRAINT "ClientPackageItem_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
