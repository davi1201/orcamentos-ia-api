import { Module } from '@nestjs/common';
import { ClientSubscriptionService } from './client-subscription.service';
import { ClientSubscriptionController } from './client-subscription.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  providers: [ClientSubscriptionService],
  controllers: [ClientSubscriptionController],
  exports: [ClientSubscriptionService],
})
export class ClientSubscriptionModule {}
