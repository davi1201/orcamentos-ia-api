import { Module } from '@nestjs/common';
import { TenantService } from './tenant.service';
import { TenantController } from './tenant.controller';
import { RedisModule } from '../redis/redis.module';
import { PaymentModule } from '../payment/payment.module';

@Module({
  imports: [RedisModule, PaymentModule],
  providers: [TenantService],
  controllers: [TenantController],
})
export class TenantModule {}
