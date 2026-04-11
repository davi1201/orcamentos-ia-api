import { Module, forwardRef } from '@nestjs/common';
import { WhatsappService } from './whatsapp.service';
import { WhatsappWebhookController } from './whatsapp.webhook.controller';
import { WhatsappController } from './whatsapp.controller';
import { AiAgentModule } from '../ai-agent/ai-agent.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ChatModule } from '../chat/chat.module';
import { WhatsappMessageOrchestratorService } from './whatsapp-message-orchestrator.service';
import { MastraGatewayClientService } from './mastra-gateway-client.service';

@Module({
  imports: [PrismaModule, ChatModule, forwardRef(() => AiAgentModule)],
  controllers: [WhatsappWebhookController, WhatsappController],
  providers: [
    WhatsappService,
    WhatsappMessageOrchestratorService,
    MastraGatewayClientService,
  ],
  exports: [WhatsappService, MastraGatewayClientService],
})
export class WhatsappModule {}
