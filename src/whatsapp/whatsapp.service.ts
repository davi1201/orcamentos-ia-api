// src/whatsapp/whatsapp.service.ts
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import { PrismaService } from '../prisma/prisma.service';
import { PusherService } from '../chat/pusher.service';

type WhatsappConnectionStatusPayload = {
  instanceName: string;
  status: string;
  isConnected: boolean;
  reason?: string;
};

type EvolutionApiError = {
  response?: {
    status?: number;
    data?: unknown;
  };
  message?: string;
};

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);
  private readonly client: AxiosInstance;
  private readonly globalInstance: string;

  constructor(
    private prisma: PrismaService,
    private pusherService: PusherService,
  ) {
    this.globalInstance = process.env.EVOLUTION_INSTANCE ?? 'zagenda-teste';

    this.client = axios.create({
      baseURL: process.env.EVOLUTION_API_URL ?? 'http://localhost:8080',
      headers: {
        'Content-Type': 'application/json',
        apikey: process.env.EVOLUTION_API_KEY,
      },
    });
  }

  // ── Resolve nome da instância: usa do tenant se disponível ───────
  // Resolve a instância pelo tenantId ou, como fallback, pelo número do cliente
  private async resolveInstance(
    tenantId?: string,
    phone?: string,
    instanceNameHint?: string,
  ): Promise<string> {
    // Se o nome da instância já é conhecido, usar diretamente (sem consulta ao banco)
    if (instanceNameHint) return instanceNameHint;

    if (tenantId) {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { evolutionInstanceName: true },
      });
      if (tenant?.evolutionInstanceName) return tenant.evolutionInstanceName;
    }

    if (phone) {
      const tenant = await this.prisma.tenant.findFirst({
        where: { clients: { some: { phone } } },
        select: { evolutionInstanceName: true },
      });
      if (tenant?.evolutionInstanceName) return tenant.evolutionInstanceName;
    }

    return this.globalInstance;
  }

  private normalizeConnectionState(rawState?: string | null): string {
    const state = String(rawState || 'unknown')
      .toLowerCase()
      .trim();
    if (state === 'open' || state === 'connected') return 'open';
    if (state === 'connecting' || state === 'pairing') return 'connecting';
    if (state === 'close' || state === 'closed') return 'close';
    if (state === 'disconnected') return 'disconnected';
    return state || 'unknown';
  }

  private isConnectedState(state: string): boolean {
    return this.normalizeConnectionState(state) === 'open';
  }

  private normalizeQrCode(rawQrCode?: string | null): string | null {
    const qrcode = String(rawQrCode || '').trim();
    if (!qrcode) return null;

    // A Evolution pode retornar apenas o base64 puro; o frontend precisa de data URI.
    if (qrcode.startsWith('data:image')) return qrcode;
    return `data:image/png;base64,${qrcode}`;
  }

  private isInstanceMissingError(error: EvolutionApiError): boolean {
    const statusCode = error?.response?.status;
    const payload = JSON.stringify(error?.response?.data || '').toLowerCase();
    const message = String(error?.message || '').toLowerCase();

    return (
      statusCode === 404 ||
      payload.includes('not found') ||
      payload.includes('instance_not_found') ||
      payload.includes('does not exist') ||
      payload.includes('deleted') ||
      payload.includes('removed') ||
      message.includes('not found')
    );
  }

  private async syncInstanceAsRemoved(
    tenantId: string,
    instanceName: string,
    reason = 'instance_not_found',
  ): Promise<void> {
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        evolutionInstanceName: null,
        evolutionInstanceStatus: 'disconnected',
      },
    });

    await this.emitConnectionStatus(tenantId, {
      instanceName,
      status: 'disconnected',
      reason,
    });
  }

  private async requestQrCode(instanceName: string): Promise<string | null> {
    const response = await this.client.get(`/instance/connect/${instanceName}`);

    return this.normalizeQrCode(
      response.data?.base64 ??
        response.data?.qrcode?.base64 ??
        response.data?.qrcode ??
        null,
    );
  }

  private async emitConnectionStatus(
    tenantId: string,
    payload: {
      instanceName: string;
      status: string;
      reason?: string;
    },
  ): Promise<void> {
    const normalizedStatus = this.normalizeConnectionState(payload.status);
    const eventPayload: WhatsappConnectionStatusPayload = {
      instanceName: payload.instanceName,
      status: normalizedStatus,
      isConnected: this.isConnectedState(normalizedStatus),
      ...(payload.reason ? { reason: payload.reason } : {}),
    };

    await this.pusherService.emitToTenant(
      tenantId,
      'whatsapp_connection_status',
      eventPayload,
    );

    if (eventPayload.isConnected) {
      await this.pusherService.emitToTenant(tenantId, 'whatsapp_connected', {
        instanceName: payload.instanceName,
        status: normalizedStatus,
      });
      return;
    }

    if (['close', 'disconnected'].includes(normalizedStatus)) {
      await this.pusherService.emitToTenant(tenantId, 'whatsapp_disconnected', {
        instanceName: payload.instanceName,
        status: normalizedStatus,
        reason: payload.reason || 'connection_closed',
      });
    }
  }

  // ── Status de Presença (Digitando...) ───────────────────────────
  async sendPresence(
    to: string,
    presence: 'composing' | 'recording' | 'paused',
    delay = 3000,
    tenantId?: string,
    instanceNameHint?: string,
  ): Promise<void> {
    try {
      const instance = await this.resolveInstance(
        tenantId,
        to,
        instanceNameHint,
      );
      await this.client.post(`/chat/sendPresence/${instance}`, {
        number: to,
        presence,
        delay,
      });
    } catch (error: any) {
      this.logger.error(
        `❌ Erro ao enviar presence: ${JSON.stringify(error.response?.data)}`,
      );
    }
  }

  // ── Enviar texto simples ─────────────────────────────────────────
  async sendText(
    to: string,
    message: string,
    tenantId?: string,
    conversationId?: string,
    quoted?: {
      key: { id: string; fromMe: boolean; remoteJid: string };
      message: { conversation: string };
    },
    instanceNameHint?: string,
    options?: { skipPersistence?: boolean },
  ): Promise<void> {
    try {
      this.logger.log(`📤 Enviando para ${to}`);

      const payload: any = {
        number: to,
        text: message,
      };

      if (quoted) {
        payload.options = { quoted };
      }

      const instance = await this.resolveInstance(
        tenantId,
        to,
        instanceNameHint,
      );
      const response = await this.client.post(
        `/message/sendText/${instance}`,
        payload,
      );

      this.logger.log(
        `✅ Evolution respondeu: ${JSON.stringify(response.data.message)}`,
      );

      // 💾 Salvar na conversa se tenantId for fornecido e persistência não foi pulada
      if (tenantId && !options?.skipPersistence) {
        let convId = conversationId;
        let isNew = false;

        if (!convId) {
          let conv = await this.prisma.conversation.findFirst({
            where: { tenantId, clientPhone: to },
          });

          if (!conv) {
            conv = await this.prisma.conversation.create({
              data: {
                tenantId,
                clientPhone: to,
                status: 'BOT',
                lastMessageAt: new Date(),
              },
            });
            isNew = true;
          }
          convId = conv.id;

          if (isNew) {
            this.pusherService.emitToTenant(tenantId, 'new_conversation', conv);
          }
        }

        if (convId) {
          const savedMessage = await this.prisma.message.create({
            data: {
              conversationId: convId,
              direction: 'OUTBOUND',
              content: message,
              isFromBot: true,
              sentAt: new Date(),
            },
          });

          await this.prisma.conversation.update({
            where: { id: convId },
            data: { lastMessageAt: new Date() },
          });

          // Avisar via WebSocket
          this.pusherService.emitToTenant(tenantId, 'new_message', {
            conversationId: convId,
            message: savedMessage,
          });
        }
      }
    } catch (error: any) {
      this.logger.error(
        `❌ Erro ao enviar: ${JSON.stringify(error.response?.data)}`,
      );
    }
  }

  // ── Enviar botões ────────────────────────────────────────────────
  async sendButtons(
    to: string,
    message: string,
    options: string[],
    tenantId?: string,
    conversationId?: string,
    instanceNameHint?: string,
  ): Promise<void> {
    try {
      const instance = await this.resolveInstance(
        tenantId,
        to,
        instanceNameHint,
      );
      await this.client.post(`/message/sendButtons/${instance}`, {
        number: to,
        title: message,
        buttons: options.map((opt, i) => ({
          buttonId: String(i + 1),
          buttonText: { displayText: opt },
          type: 'reply',
        })),
      });

      // 💾 Salvar na conversa se tenantId for fornecido
      if (tenantId) {
        let convId = conversationId;
        let isNew = false;

        if (!convId) {
          let conv = await this.prisma.conversation.findFirst({
            where: { tenantId, clientPhone: to },
          });

          if (!conv) {
            conv = await this.prisma.conversation.create({
              data: {
                tenantId,
                clientPhone: to,
                status: 'BOT',
                lastMessageAt: new Date(),
              },
            });
            isNew = true;
          }
          convId = conv.id;

          if (isNew) {
            this.pusherService.emitToTenant(tenantId, 'new_conversation', conv);
          }
        }

        if (convId) {
          const savedMessage = await this.prisma.message.create({
            data: {
              conversationId: convId,
              direction: 'OUTBOUND',
              content: `${message}\n\n[Botões: ${options.join(', ')}]`,
              isFromBot: false,
              sentAt: new Date(),
            },
          });

          await this.prisma.conversation.update({
            where: { id: convId },
            data: { lastMessageAt: new Date() },
          });

          // Avisar via WebSocket
          this.pusherService.emitToTenant(tenantId, 'new_message', {
            conversationId: convId,
            messages: [savedMessage],
          });
        }
      }
    } catch (error: any) {
      this.logger.error(
        `❌ Erro ao enviar botões: ${JSON.stringify(error.response?.data)}`,
      );
    }
  }

  // ── Configurar webhook para uma instância ──────────────────────
  private async setInstanceWebhook(instanceName: string): Promise<void> {
    const appUrl = process.env.APP_URL;
    if (!appUrl) {
      this.logger.warn(
        '⚠️ APP_URL não configurada. Webhook da instância não será registrado.',
      );
      return;
    }

    // APP_URL já inclui o prefixo /api (ex: https://xxx.ngrok.io/api)
    const webhookUrl = `${appUrl}/webhooks/whatsapp`;
    try {
      await this.client.post(`/webhook/set/${instanceName}`, {
        webhook: {
          enabled: true,
          url: webhookUrl,
          byEvents: false,
          base64: true,
          events: ['MESSAGES_UPSERT', 'PRESENCE_UPDATE', 'CONNECTION_UPDATE'],
        },
      });
      this.logger.log(
        `✅ Webhook configurado para instância ${instanceName}: ${webhookUrl}`,
      );
    } catch (error: any) {
      this.logger.error(
        `❌ Erro ao configurar webhook para ${instanceName}: ${JSON.stringify(error.response?.data ?? error.message)}`,
      );
    }
  }

  // ── Criar instância para um tenant ──────────────────────────────
  async createInstance(
    tenantId: string,
    customInstanceName?: string,
  ): Promise<WhatsappConnectionStatusPayload & { qrcode?: string | null }> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { slug: true, evolutionInstanceName: true },
    });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    // Prioridade: customInstanceName > já salvo no banco > slug do tenant
    const instanceName =
      customInstanceName ?? tenant.evolutionInstanceName ?? tenant.slug;

    try {
      const response = await this.client.post('/instance/create', {
        instanceName,
        integration: 'WHATSAPP-BAILEYS',
        qrcode: true,
      });

      // Evolution API v2 retorna: { instance: {...}, hash: {...}, qrcode: { base64: "..." } }
      let qrcode = this.normalizeQrCode(
        response.data?.qrcode?.base64 ??
          response.data?.qrcode ??
          response.data?.base64 ??
          null,
      );

      await this.prisma.tenant.update({
        where: { id: tenantId },
        data: {
          evolutionInstanceName: instanceName,
          evolutionInstanceStatus: 'connecting',
        },
      });

      await this.emitConnectionStatus(tenantId, {
        instanceName,
        status: 'connecting',
      });

      // Configurar webhook para esta instância receber mensagens
      await this.setInstanceWebhook(instanceName);

      if (!qrcode) {
        try {
          qrcode = await this.requestQrCode(instanceName);

          if (!qrcode) {
            throw new BadRequestException('QR Code indisponível no momento.');
          }
        } catch (qrError: any) {
          this.logger.warn(
            `⚠️ Instância ${instanceName} criada, mas QR Code ainda indisponível: ${JSON.stringify(
              qrError?.response?.data ?? qrError?.message,
            )}`,
          );
        }
      }

      return {
        qrcode,
        instanceName,
        status: 'connecting',
        isConnected: false,
      };
    } catch (error: any) {
      const errorData = error.response?.data;
      this.logger.error(
        `❌ Erro ao criar instância ${instanceName}: ${JSON.stringify(errorData ?? error.message)}`,
      );

      // Se a instância já existe, tenta reconectar e retornar o QR code
      if (
        error.response?.status === 403 ||
        error.response?.status === 409 ||
        errorData?.error?.includes?.('already') ||
        errorData?.message?.includes?.('already')
      ) {
        this.logger.log(
          `🔄 Instância ${instanceName} já existe. Tentando reconectar...`,
        );

        await this.prisma.tenant.update({
          where: { id: tenantId },
          data: {
            evolutionInstanceName: instanceName,
            evolutionInstanceStatus: 'connecting',
          },
        });

        await this.emitConnectionStatus(tenantId, {
          instanceName,
          status: 'connecting',
        });

        await this.setInstanceWebhook(instanceName);

        let qrcode: string | null = null;
        try {
          qrcode = await this.requestQrCode(instanceName);
        } catch (qrError: any) {
          this.logger.warn(
            `⚠️ Não foi possível obter QR Code para ${instanceName}: ${JSON.stringify(
              qrError?.response?.data ?? qrError?.message,
            )}`,
          );
        }

        const statusResult = await this.getStatus(tenantId);
        return {
          qrcode,
          ...statusResult,
        };
      }

      throw new BadRequestException(
        errorData?.message ?? 'Erro ao criar instância no Evolution API',
      );
    }
  }

  // ── Buscar QR Code ───────────────────────────────────────────────
  async getQrCode(tenantId: string): Promise<string> {
    const instance = await this.resolveInstance(tenantId);
    let qrcode: string | null = null;

    try {
      qrcode = await this.requestQrCode(instance);
    } catch (error: any) {
      if (this.isInstanceMissingError(error)) {
        await this.syncInstanceAsRemoved(
          tenantId,
          instance,
          'instance_not_found',
        );

        this.logger.warn(
          `⚠️ Instância ${instance} não existe mais na Evolution. Tenant ${tenantId} atualizado para disconnected.`,
        );

        throw new BadRequestException(
          'Instância do WhatsApp não encontrada. Gere uma nova conexão para este tenant.',
        );
      }

      throw error;
    }

    if (!qrcode) {
      throw new BadRequestException('QR Code indisponível no momento.');
    }

    return qrcode;
  }

  // ── Status da conexão ────────────────────────────────────────────
  async getStatus(tenantId: string): Promise<WhatsappConnectionStatusPayload> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        evolutionInstanceName: true,
        evolutionInstanceStatus: true,
      },
    });

    const instance = await this.resolveInstance(tenantId);
    const currentStatus = this.normalizeConnectionState(
      tenant?.evolutionInstanceStatus,
    );

    try {
      const response = await this.client.get(
        `/instance/connectionState/${instance}`,
      );
      const state = this.normalizeConnectionState(
        response.data?.instance?.state ?? response.data?.state ?? 'unknown',
      );

      if (currentStatus !== state) {
        await this.prisma.tenant.update({
          where: { id: tenantId },
          data: { evolutionInstanceStatus: state },
        });

        await this.emitConnectionStatus(tenantId, {
          instanceName: instance,
          status: state,
        });
      }

      return {
        instanceName: instance,
        status: state,
        isConnected: this.isConnectedState(state),
      };
    } catch (error: any) {
      const isRemoved = this.isInstanceMissingError(error);

      if (isRemoved) {
        const shouldSyncRemovedState =
          !!tenant?.evolutionInstanceName ||
          !['close', 'disconnected'].includes(currentStatus);

        if (shouldSyncRemovedState) {
          await this.syncInstanceAsRemoved(
            tenantId,
            instance,
            'instance_not_found',
          );
        }

        this.logger.warn(
          `⚠️ Instância ${instance} não existe mais na Evolution. Tenant ${tenantId} atualizado para disconnected.`,
        );
        return {
          instanceName: instance,
          status: 'disconnected',
          isConnected: false,
          reason: 'instance_not_found',
        };
      }

      throw error;
    }
  }

  // ── Desconectar ──────────────────────────────────────────────────
  async disconnect(tenantId: string): Promise<void> {
    const instance = await this.resolveInstance(tenantId);
    try {
      await this.client.delete(`/instance/logout/${instance}`);
    } catch (error: any) {
      this.logger.error(
        `❌ Erro ao desconectar instância ${instance}: ${JSON.stringify(error.response?.data ?? error.message)}`,
      );
    }
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { evolutionInstanceStatus: 'disconnected' },
    });

    await this.emitConnectionStatus(tenantId, {
      instanceName: instance,
      status: 'disconnected',
      reason: 'manual_disconnect',
    });
  }

  // ── Deletar instância ────────────────────────────────────────────
  async deleteInstance(tenantId: string): Promise<void> {
    const instance = await this.resolveInstance(tenantId);
    try {
      await this.client.delete(`/instance/delete/${instance}`);
    } catch (error: any) {
      this.logger.error(
        `❌ Erro ao deletar instância ${instance}: ${JSON.stringify(error.response?.data ?? error.message)}`,
      );
    }
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        evolutionInstanceName: null,
        evolutionInstanceStatus: 'disconnected',
      },
    });

    await this.emitConnectionStatus(tenantId, {
      instanceName: instance,
      status: 'disconnected',
      reason: 'manual_delete',
    });
  }

  async sendRatingRequest(
    to: string,
    clientName: string,
    serviceName: string,
    tenantId?: string,
  ): Promise<void> {
    try {
      this.logger.log(
        `🌟 Enviando solicitação de avaliação para ${to} (${clientName})`,
      );

      const ratingMessage = `Como foi seu ${serviceName} hoje, ${clientName}?\n\nDe 1 a 5, como você avalia nosso atendimento?\n\n5 - ⭐⭐⭐⭐⭐ Excelente\n4 - ⭐⭐⭐⭐ Muito bom\n3 - ⭐⭐⭐ Regular\n2 - ⭐⭐ Ruim\n1 - ⭐ Péssimo`;

      await this.sendText(
        to,
        ratingMessage,
        tenantId,
        undefined,
        undefined,
        undefined,
        { skipPersistence: true },
      );

      this.logger.log(
        `✅ Solicitação de avaliação enviada com sucesso para ${to}`,
      );
    } catch (error: any) {
      this.logger.error(
        `❌ Erro ao enviar avaliação para ${to}: ${error.message}`,
      );
    }
  }
}
