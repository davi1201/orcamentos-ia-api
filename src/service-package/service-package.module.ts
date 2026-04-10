import { Module } from '@nestjs/common';
import { ServicePackageService } from './service-package.service';
import { ServicePackageController } from './service-package.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [ServicePackageController],
  providers: [ServicePackageService],
  exports: [ServicePackageService],
})
export class ServicePackageModule {}
