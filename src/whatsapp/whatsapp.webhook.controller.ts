import {
  Controller,
  Post,
  Body,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { AiAgentService } from '../ai-agent/ai-agent.service';
import { PrismaService } from '../prisma/prisma.service';
import { PusherService } from '../chat/pusher.service';
import { ApiTags } from '@nestjs/swagger';
import { WebhookDocs } from '../common/docs/webhooks.docs';
import { WhatsappMessageOrchestratorService } from './whatsapp-message-orchestrator.service';

@ApiTags('Webhooks')
@Controller('webhooks/whatsapp')
export class WhatsappWebhookController {
  private readonly logger = new Logger(WhatsappWebhookController.name);
  constructor(
    private readonly aiAgentService: AiAgentService,
    private readonly prisma: PrismaService,
    private readonly pusher: PusherService,
    private readonly messageOrchestrator: WhatsappMessageOrchestratorService,
  ) {}

  @Post()
  @WebhookDocs.whatsapp()
  async receive(@Body() body: any) {
    const isGlobalKey = body?.apikey === process.env.EVOLUTION_API_KEY;

    if (!isGlobalKey) {
      const validInstance = await this.prisma.tenant.findFirst({
        where: { evolutionInstanceName: body?.instance },
        select: { id: true },
      });
      if (!validInstance) throw new UnauthorizedException();
    }

    // ── INSTANCE REMOVED: refletir remoção no tenant ──
    if (this.isInstanceRemovedEvent(body)) {
      const instanceName = body?.instance;
      await this.markInstanceRemoved(instanceName, 'instance_removed_event');
      return { status: 'ok' };
    }

    // ── CONNECTION UPDATE: atualizar status da instância do tenant ──
    if (body?.event === 'connection.update') {
      const instanceName = body?.instance;
      const state = this.normalizeConnectionState(body?.data?.state); // open, close, connecting
      const reason = this.extractConnectionReason(body?.data);

      if (this.indicatesRemovedInstance(body?.data)) {
        await this.markInstanceRemoved(instanceName, reason || 'removed');
        return { status: 'ok' };
      }

      if (instanceName && state) {
        const tenant = await this.prisma.tenant.findFirst({
          where: { evolutionInstanceName: instanceName },
          select: { id: true, evolutionInstanceStatus: true },
        });

        if (!tenant) {
          return { status: 'ok' };
        }

        const currentStatus = this.normalizeConnectionState(
          tenant.evolutionInstanceStatus,
        );

        // A Evolution envia vários eventos "connecting" mesmo após "open".
        // Ignoramos essa regressão transitória para evitar flapping no frontend.
        if (currentStatus === 'open' && state === 'connecting') {
          return { status: 'ok' };
        }

        const updateResult = await this.prisma.tenant.updateMany({
          where: {
            id: tenant.id,
            OR: [
              { evolutionInstanceStatus: { not: state } },
              { evolutionInstanceStatus: null },
            ],
          },
          data: { evolutionInstanceStatus: state },
        });

        const statusChanged = updateResult.count > 0;
        if (!statusChanged) {
          return { status: 'ok' };
        }

        this.logger.log(
          `🔗 [ConnectionUpdate] instance=${instanceName} from=${currentStatus} to=${state} reason=${reason || 'n/a'}`,
        );

        await this.pusher.emitToTenant(
          tenant.id,
          'whatsapp_connection_status',
          {
            instanceName,
            status: state,
            isConnected: state === 'open',
            ...(reason ? { reason } : {}),
          },
        );

        if (state === 'open') {
          await this.pusher.emitToTenant(tenant.id, 'whatsapp_connected', {
            instanceName,
            status: 'open',
          });
          this.logger.log(
            `✅ [ConnectionUpdate] Pusher emitted whatsapp_connected for tenant=${tenant.id}`,
          );
        } else if (state === 'close' || state === 'disconnected') {
          await this.pusher.emitToTenant(tenant.id, 'whatsapp_disconnected', {
            instanceName,
            status: state,
            reason: reason || 'connection_closed',
          });
        }
      }
      return { status: 'ok' };
    }

    // ── PRESENCE UPDATE: detectar quando o cliente está digitando ──
    if (body?.event === 'presence.update') {
      const presences = body?.data?.presences;
      this.logger.debug(
        `[PresenceUpdate] raw event — presences: ${JSON.stringify(presences)}`,
      );
      if (presences) {
        for (const [jid, info] of Object.entries(presences)) {
          if (jid.includes('@lid')) continue;
          const phone = jid.replace('@s.whatsapp.net', '');
          const status = (info as any)?.lastKnownPresence;
          this.logger.debug(
            `[PresenceUpdate] jid=${jid} phone=${phone} status=${status}`,
          );
          if (phone && status) {
            await this.aiAgentService.handlePresenceUpdate(phone, status);
          }
        }
      }
      return { status: 'ok' };
    }

    if (body?.event !== 'messages.upsert') return { status: 'ignored' };

    const message = body?.data;
    if (!message || message.key?.fromMe) return { status: 'ignored' };

    const remoteJid = message.key?.remoteJid ?? '';
    if (remoteJid.includes('@lid')) {
      console.log('⚠️ Mensagem @lid ignorada');
      return { status: 'ignored' };
    }

    const from = remoteJid.replace('@s.whatsapp.net', '');
    if (!from) return { status: 'ignored' };

    const pushName = message.pushName ?? null;

    const text =
      message.message?.conversation ??
      message.message?.extendedTextMessage?.text;

    // Extrair mensagem citada (quando o cliente responde a uma mensagem específica)
    const quotedMessage =
      message.message?.extendedTextMessage?.contextInfo?.quotedMessage
        ?.conversation;

    const messageTimestamp = message.messageTimestamp
      ? new Date(message.messageTimestamp * 1000)
      : new Date();

    const isAudio =
      !!message.message?.audioMessage || !!message.message?.pttMessage;

    const buttonResponse = message.message?.buttonsResponseMessage;

    if (buttonResponse) {
      const buttonId = buttonResponse.selectedButtonId;
      const rating = parseInt(buttonId.replace('rating_', ''));

      if (!isNaN(rating)) {
        await this.aiAgentService.saveRating({ from, rating });
        return { status: 'ok' };
      }
    }

    const instanceNumber = body?.sender ? body.sender.split('@')[0] : null;
    const instanceName = body?.instance ?? null;

    if (text) {
      const cleanText = text.trim();

      // Só trata como avaliação se o cliente recebeu uma solicitação de avaliação.
      // Aceita nota numérica (1-5) e também resposta textual (ex: "Excelente").
      const awaiting = await this.aiAgentService.isAwaitingRating(from);
      if (awaiting) {
        const parsedRating = this.extractRatingFromText(cleanText);
        if (parsedRating !== null) {
          const textIsNumericOnly = /^[1-5]$/.test(cleanText);
          const comment = textIsNumericOnly ? undefined : cleanText;
          console.log(`⭐ Avaliação recebida de ${from}: ${parsedRating}`);
          await this.aiAgentService.saveRating({
            from,
            rating: parsedRating,
            comment,
          });
          return { status: 'ok' };
        }
      }

      // Se o cliente respondeu a uma mensagem específica, incluir como contexto
      let enrichedText = cleanText;
      if (quotedMessage) {
        const quotedSnippet =
          quotedMessage.length > 200
            ? quotedMessage.slice(0, 200) + '...'
            : quotedMessage;
        enrichedText = `[Em resposta a: "${quotedSnippet}"]\n${cleanText}`;
      }

      console.log(`💬 Texto de ${from} (${pushName}): ${text}`);
      await this.messageOrchestrator.processText({
        from,
        text: enrichedText,
        pushName: pushName ?? undefined,
        phoneNumberId: instanceNumber ?? undefined,
        instanceName: instanceName ?? undefined,
        receivedAt: messageTimestamp,
        messageId: message.key?.id,
        remoteJid,
      });
    } else if (isAudio) {
      console.log(`🎤 Áudio de ${from} (${pushName})`);
      await this.messageOrchestrator.processAudio({
        from,
        messageId: message.key.id,
        rawMessage: message,
        pushName: pushName ?? undefined,
        phoneNumberId: instanceNumber ?? undefined,
        instanceName: instanceName ?? undefined,
        receivedAt: messageTimestamp,
        remoteJid,
      });
    } else {
      // Tipos não suportados: imagem, vídeo, sticker, documento, contato, localização
      const hasUnsupported =
        message.message?.imageMessage ||
        message.message?.videoMessage ||
        message.message?.stickerMessage ||
        message.message?.documentMessage ||
        message.message?.documentWithCaptionMessage ||
        message.message?.contactMessage ||
        message.message?.contactsArrayMessage ||
        message.message?.locationMessage ||
        message.message?.liveLocationMessage;

      if (hasUnsupported && from) {
        this.logger.log(
          `📎 Mídia não suportada de ${from} (${pushName}): ${Object.keys(message.message || {}).join(', ')}`,
        );
        await this.aiAgentService.sendUnsupportedMediaReply(from, instanceName);
        return { status: 'unsupported_media' };
      }

      return { status: 'ignored' };
    }

    return { status: 'ok' };
  }

  private extractRatingFromText(text: string): number | null {
    const normalized = this.normalizeText(text);
    if (!normalized) return null;

    if (/^[1-5]$/.test(normalized)) {
      return parseInt(normalized, 10);
    }

    const scorePatterns: Array<{ score: number; patterns: RegExp[] }> = [
      {
        score: 5,
        patterns: [
          /\bexcelente\b/,
          /\botimo\b/,
          /\bperfeito\b/,
          /\bmaravilhoso\b|\bmaravilha\b/,
          /\badorei\b/,
        ],
      },
      {
        score: 4,
        patterns: [/\bmuito bom\b/, /\bbom\b/, /\bgostei\b/, /\bfoi bom\b/],
      },
      {
        score: 3,
        patterns: [/\bregular\b/, /\brazoavel\b/, /\bmediano\b/],
      },
      {
        score: 2,
        patterns: [/\bruim\b/, /\bnao gostei\b/, /\bpoderia melhorar\b/],
      },
      {
        score: 1,
        patterns: [/\bpessimo\b/, /\bhorrivel\b/, /\bmuito ruim\b/],
      },
    ];

    for (const entry of scorePatterns) {
      if (entry.patterns.some((pattern) => pattern.test(normalized))) {
        return entry.score;
      }
    }

    return null;
  }

  private normalizeText(value: string): string {
    return (value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private isInstanceRemovedEvent(body: any): boolean {
    const event = String(body?.event || '').toLowerCase();
    return (
      event === 'instance.delete' ||
      event === 'instance.deleted' ||
      event === 'instance.remove' ||
      event === 'instance.removed'
    );
  }

  private extractConnectionReason(data: any): string | null {
    if (!data) return null;
    return (
      data?.reason ||
      data?.statusReason ||
      data?.lastDisconnectReason ||
      data?.error ||
      null
    );
  }

  private normalizeConnectionState(rawState: any): string {
    const state = String(rawState || 'unknown')
      .toLowerCase()
      .trim();
    if (state === 'open' || state === 'connected') return 'open';
    if (state === 'connecting' || state === 'pairing') return 'connecting';
    if (state === 'close' || state === 'closed') return 'close';
    if (state === 'disconnected') return 'disconnected';
    return state || 'unknown';
  }

  private indicatesRemovedInstance(data: any): boolean {
    const raw = JSON.stringify(data || {}).toLowerCase();
    return (
      raw.includes('instance_not_found') ||
      raw.includes('instance not found') ||
      raw.includes('does not exist') ||
      raw.includes('deleted') ||
      raw.includes('removed')
    );
  }

  private async markInstanceRemoved(
    instanceName?: string,
    reason?: string,
  ): Promise<void> {
    if (!instanceName) return;

    const tenants = await this.prisma.tenant.findMany({
      where: { evolutionInstanceName: instanceName },
      select: { id: true },
    });

    if (!tenants.length) {
      this.logger.warn(
        `⚠️ [InstanceRemoved] Nenhum tenant encontrado para instance=${instanceName}`,
      );
      return;
    }

    await this.prisma.tenant.updateMany({
      where: { evolutionInstanceName: instanceName },
      data: {
        evolutionInstanceName: null,
        evolutionInstanceStatus: 'disconnected',
      },
    });

    for (const tenant of tenants) {
      await this.pusher.emitToTenant(tenant.id, 'whatsapp_connection_status', {
        instanceName,
        status: 'disconnected',
        isConnected: false,
        reason: reason || 'instance_removed',
      });

      await this.pusher.emitToTenant(tenant.id, 'whatsapp_disconnected', {
        instanceName,
        status: 'removed',
        reason: reason || 'instance_removed',
      });
    }

    this.logger.log(
      `🧹 [InstanceRemoved] instance=${instanceName} refletida para ${tenants.length} tenant(s).`,
    );
  }
}
