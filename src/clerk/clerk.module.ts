import { Module } from '@nestjs/common';
import { ClerkService } from './clerk.service';
import { ClerkWebhookController } from './clerk.webhook.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [PrismaModule, RedisModule],
  providers: [ClerkService],
  controllers: [ClerkWebhookController],
  exports: [ClerkService],
})
export class ClerkModule {}
