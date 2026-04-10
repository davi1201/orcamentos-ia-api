-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_tenantId_clientPhone_fkey" FOREIGN KEY ("tenantId", "clientPhone") REFERENCES "clients"("tenantId", "phone") ON DELETE RESTRICT ON UPDATE CASCADE;
