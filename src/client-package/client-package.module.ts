import { Module } from '@nestjs/common';
import { ClientPackageService } from './client-package.service';
import { ClientPackageController } from './client-package.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [ClientPackageController],
  providers: [ClientPackageService],
  exports: [ClientPackageService],
})
export class ClientPackageModule {}
