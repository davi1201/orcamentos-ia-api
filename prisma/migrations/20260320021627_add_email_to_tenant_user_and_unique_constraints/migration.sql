/*
  Warnings:

  - A unique constraint covering the columns `[email]` on the table `tenant_users` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `email` to the `tenant_users` table without a default value. This is not possible if the table is not empty.

*/
-- Truncate existing users to allow adding non-null email column
DELETE FROM "tenant_users";

-- AlterTable
ALTER TABLE "tenant_users" ADD COLUMN     "email" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "tenant_users_email_key" ON "tenant_users"("email");
