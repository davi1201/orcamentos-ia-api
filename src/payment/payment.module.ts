import { Module, forwardRef } from '@nestjs/common';
import { PaymentService } from './payment.service';
import { PaymentController } from './payment.controller';
import { AsaasService } from './asaas.service';
import { AsaasSubaccountService } from './asaas-subaccount.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AsaasWebhookController } from './asaas.webhook.controller';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [PrismaModule, forwardRef(() => WhatsappModule), RedisModule],
  providers: [PaymentService, AsaasService, AsaasSubaccountService],
  controllers: [PaymentController, AsaasWebhookController],
  exports: [PaymentService, AsaasService, AsaasSubaccountService],
})
export class PaymentModule {}
