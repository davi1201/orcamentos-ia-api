import { Module } from '@nestjs/common';
import { TenantFaqInfoService } from './tenant-faq-info.service';
import { TenantFaqInfoController } from './tenant-faq-info.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  providers: [TenantFaqInfoService],
  controllers: [TenantFaqInfoController],
  exports: [TenantFaqInfoService],
})
export class TenantFaqInfoModule {}
