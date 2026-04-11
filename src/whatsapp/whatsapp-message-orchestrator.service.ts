import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiAgentService } from '../ai-agent/ai-agent.service';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappService } from './whatsapp.service';
import { MastraGatewayClientService } from './mastra-gateway-client.service';
import { RedisService } from '../redis/redis.service';

type IncomingTextMessageParams = {
  from: string;
  text: string;
  pushName?: string;
  phoneNumberId?: string;
  instanceName?: string;
  receivedAt?: Date;
  messageId?: string;
  remoteJid?: string;
};

type IncomingAudioMessageParams = {
  from: string;
  messageId: string;
  rawMessage: unknown;
  pushName?: string;
  phoneNumberId?: string;
  instanceName?: string;
  receivedAt?: Date;
  remoteJid?: string;
};

@Injectable()
export class WhatsappMessageOrchestratorService {
  private readonly logger = new Logger(WhatsappMessageOrchestratorService.name);
  private readonly orchestratorMode: string;

  constructor(
    private readonly aiAgentService: AiAgentService,
    private readonly prisma: PrismaService,
    private readonly whatsapp: WhatsappService,
    private readonly configService: ConfigService,
    private readonly mastraGatewayClient: MastraGatewayClientService,
    private readonly redis: RedisService,
  ) {
    this.orchestratorMode = (
      this.configService.get<string>('WHATSAPP_ORCHESTRATOR_MODE') || 'legacy'
    ).toLowerCase();
  }

  async processText(params: IncomingTextMessageParams): Promise<void> {
    if (!this.isMastraModeEnabled()) {
      await this.aiAgentService.processMessage(params);
      return;
    }

    const resolvedTenantId = await this.resolveTenantId(params);
    if (!resolvedTenantId || !this.mastraGatewayClient.isConfigured()) {
      this.logger.warn(
        '[Orchestrator] Modo mastra habilitado sem tenant/apiKey resolvidos. Recuando para legado.',
      );
      await this.aiAgentService.processMessage(params);
      return;
    }

    const existingConversation = await this.prisma.conversation.findFirst({
      where: { tenantId: resolvedTenantId, clientPhone: params.from },
      select: { id: true, status: true },
    });

    if (existingConversation?.status === 'HUMAN') {
      await this.persistInboundOnExistingConversation(existingConversation.id, {
        text: params.text,
        receivedAt: params.receivedAt,
      });
      return;
    }

    if (params.messageId) {
      const messageKey = this.buildInboundMessageKey(
        resolvedTenantId,
        params.from,
        params.messageId,
      );

      const isNewInboundMessage = await this.redis.setNX(
        messageKey,
        '1',
        86400,
      );
      if (!isNewInboundMessage) {
        this.logger.debug(
          `[Idempotency] Duplicate inbound suppressed in mastra mode for ${params.from} (messageId=${params.messageId})`,
        );
        return;
      }
    }

    try {
      const mastraReply = await this.generateMastraReply({
        tenantId: resolvedTenantId,
        clientPhone: params.from,
        text: params.text,
      });

      if (!mastraReply) {
        this.logger.warn(
          '[Orchestrator] Resposta vazia da Mastra. Recuando para legado.',
        );
        await this.aiAgentService.processMessage(params);
        return;
      }

      const context = await this.persistInboundAndResolveConversation({
        tenantId: resolvedTenantId,
        from: params.from,
        text: params.text,
        pushName: params.pushName,
        receivedAt: params.receivedAt,
      });

      await this.whatsapp.sendText(
        params.from,
        mastraReply,
        resolvedTenantId,
        context.conversationId,
        undefined,
        params.instanceName || undefined,
      );
    } catch (error: any) {
      this.logger.error(
        `[Orchestrator] Falha no modo mastra: ${error.message}`,
        error.stack,
      );
      await this.aiAgentService.processMessage(params);
    }
  }

  async processAudio(params: IncomingAudioMessageParams): Promise<void> {
    // Etapa inicial: manter o fluxo de áudio legado (transcrição + IA atual).
    await this.aiAgentService.processAudio(params as any);
  }

  private isMastraModeEnabled(): boolean {
    return this.orchestratorMode === 'mastra';
  }

  private async resolveTenantId(
    params: IncomingTextMessageParams,
  ): Promise<string | null> {
    if (params.instanceName) {
      const byInstance = await this.prisma.tenant.findFirst({
        where: { evolutionInstanceName: params.instanceName },
        select: { id: true },
      });
      if (byInstance) return byInstance.id;
    }

    if (params.phoneNumberId) {
      const byNumberId = await this.prisma.tenant.findFirst({
        where: { whatsappNumberId: params.phoneNumberId },
        select: { id: true },
      });
      if (byNumberId) return byNumberId.id;
    }

    const byClientPhone = await this.prisma.tenant.findFirst({
      where: {
        clients: {
          some: {
            phone: params.from,
          },
        },
      },
      select: { id: true },
    });

    return byClientPhone?.id || null;
  }

  private async generateMastraReply(params: {
    tenantId: string;
    clientPhone: string;
    text: string;
  }): Promise<string | null> {
    const normalizedPhone = params.clientPhone.replace(/\D/g, '');
    const resourceId = `tenant-${params.tenantId}-client-${normalizedPhone}`;
    const threadId = `onboarding-${params.tenantId}-${normalizedPhone}`;

    const response = await this.mastraGatewayClient.generate({
      resourceId,
      threadId,
      message: params.text,
    });

    return response.text;
  }

  private async persistInboundAndResolveConversation(params: {
    tenantId: string;
    from: string;
    text: string;
    pushName?: string;
    receivedAt?: Date;
  }): Promise<{ conversationId: string }> {
    const displayName =
      params.pushName && params.pushName.trim().length > 0
        ? `WA Profile: ${params.pushName.trim()}`
        : params.from;

    const client = await this.prisma.client.upsert({
      where: {
        tenantId_phone: {
          tenantId: params.tenantId,
          phone: params.from,
        },
      },
      create: {
        tenantId: params.tenantId,
        phone: params.from,
        name: displayName,
        source: 'whatsapp',
      },
      update: {},
      select: {
        id: true,
        name: true,
      },
    });

    const conversation = await this.prisma.conversation.upsert({
      where: {
        tenantId_clientPhone: {
          tenantId: params.tenantId,
          clientPhone: params.from,
        },
      },
      create: {
        tenantId: params.tenantId,
        clientPhone: params.from,
        clientName: client.name,
        status: 'BOT',
        lastMessageAt: new Date(),
      },
      update: {
        lastMessageAt: new Date(),
        status: 'BOT',
        pipelineState: 'GATHERING',
        closedAt: null,
        closedReason: null,
      },
      select: {
        id: true,
      },
    });

    await this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        direction: 'INBOUND',
        content: params.text,
        isFromBot: false,
        sentAt: params.receivedAt ?? new Date(),
      },
    });

    return {
      conversationId: conversation.id,
    };
  }

  private async persistInboundOnExistingConversation(
    conversationId: string,
    params: { text: string; receivedAt?: Date },
  ): Promise<void> {
    await this.prisma.message.create({
      data: {
        conversationId,
        direction: 'INBOUND',
        content: params.text,
        isFromBot: false,
        sentAt: params.receivedAt ?? new Date(),
      },
    });

    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: new Date() },
    });
  }

  private buildInboundMessageKey(
    tenantId: string,
    from: string,
    messageId: string,
  ): string {
    return `mastra:inbound:${tenantId}:${from}:${messageId}`;
  }
}
