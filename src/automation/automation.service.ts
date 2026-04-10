import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { brDayjs } from '../common/utils/date';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class AutomationService {
  private readonly logger = new Logger(AutomationService.name);

  constructor(
    private prisma: PrismaService,
    private whatsapp: WhatsappService,
    private configService: ConfigService,
    private redis: RedisService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async handleUpcomingAppointments() {
    this.logger.debug('🤖 Executando automação de lembretes e confirmações...');

    await Promise.all([
      this.processConfirmations24h(),
      this.processReminders1h(),
    ]);
  }

  @Cron(CronExpression.EVERY_30_MINUTES)
  async handleAbandonedConversations() {
    this.logger.debug('🔄 Verificando conversas abandonadas...');
    await this.processAbandonedConversations();
  }

  /**
   * Processa confirmações de 24h antes do atendimento
   */
  private async processConfirmations24h() {
    const minutesThreshold = parseInt(
      this.configService.get('REMINDER_CONFIRMATION_MINUTES') || '1440',
    );

    const now = brDayjs();
    const targetTime = now.add(minutesThreshold, 'minute');

    // Busca agendamentos que acontecem em aproximadamente 24h (ou threshold)
    // e que ainda não receberam a confirmação
    const upcoming = await this.prisma.appointment.findMany({
      where: {
        status: 'SCHEDULED',
        confirmationSentAt: null,
        startAt: {
          lte: targetTime.toDate(),
          gte: now.toDate(),
        },
        tenant: {
          reminder24hEnabled: true,
        },
      },
      include: {
        client: true,
        services: { include: { service: true } },
        tenant: true,
      },
    });

    if (upcoming.length > 0) {
      this.logger.log(
        `📢 Enviando ${upcoming.length} solicitações de confirmação (24h)...`,
      );
    }

    for (const appt of upcoming) {
      try {
        const servicesNames = appt.services
          .map((s) => s.service.name)
          .join(', ');
        const isToday = brDayjs(appt.startAt).isSame(brDayjs(), 'day');
        const dayText = isToday ? 'hoje' : 'amanhã';
        const dateStr = brDayjs(appt.startAt).format('DD/MM [às] HH:mm');

        const message = `Olá *${appt.client.name}*, tudo bem?\n\nPassando para confirmar seu agendamento de *${servicesNames}* para ${dayText}, dia *${dateStr}*.\n\nPodemos confirmar? 👍`;

        await this.whatsapp.sendText(appt.client.phone, message, appt.tenantId);

        // Enviar confirmação para o telefone do atendido (terceiro) se diferente do contato
        if (appt.attendeePhone && appt.attendeePhone !== appt.client.phone) {
          const attendeeName = appt.attendeeName || 'paciente';
          const attendeeMsg = `Olá *${attendeeName}*, tudo bem?\n\nPassando para confirmar seu agendamento de *${servicesNames}* para ${dayText}, dia *${dateStr}*.\n\nPodemos confirmar? 👍`;
          await this.whatsapp.sendText(
            appt.attendeePhone,
            attendeeMsg,
            appt.tenantId,
          );
        }

        await this.prisma.appointment.update({
          where: { id: appt.id },
          data: { confirmationSentAt: new Date() },
        });

        // Armazenar contexto de confirmação pendente no Redis para que,
        // quando o cliente responder "Sim", a IA saiba que é uma confirmação.
        const confirmationPayload = JSON.stringify({
          appointmentId: appt.id,
          message,
        });
        const TTL_24H = 86400;
        await this.redis.set(
          `pendingConfirmation:${appt.tenantId}:${appt.client.phone}`,
          confirmationPayload,
          TTL_24H,
        );
        // Também para o telefone do atendido (terceiro), se diferente
        if (appt.attendeePhone && appt.attendeePhone !== appt.client.phone) {
          await this.redis.set(
            `pendingConfirmation:${appt.tenantId}:${appt.attendeePhone}`,
            confirmationPayload,
            TTL_24H,
          );
        }

        await this.create(appt.tenantId, {
          appointmentId: appt.id,
          clientPhone: appt.client.phone,
          type: 'CONFIRMATION_24H',
          status: 'sent',
        });
      } catch (error: any) {
        this.logger.error(
          `❌ Erro ao enviar confirmação 24h para agendamento ${appt.id}: ${error.message}`,
        );
      }
    }
  }

  /**
   * Processa lembretes de 1h antes do atendimento
   */
  private async processReminders1h() {
    const minutesThreshold = parseInt(
      this.configService.get('REMINDER_NOTIFICATION_MINUTES') || '60',
    );

    const now = brDayjs();
    const targetTime = now.add(minutesThreshold, 'minute');

    const upcoming = await this.prisma.appointment.findMany({
      where: {
        status: { in: ['SCHEDULED', 'CONFIRMED'] },
        reminderSentAt: null,
        startAt: {
          lte: targetTime.toDate(),
          gte: now.toDate(),
        },
        tenant: {
          reminder1hEnabled: true,
        },
      },
      include: {
        client: true,
        services: { include: { service: true } },
        tenant: true,
      },
    });

    if (upcoming.length > 0) {
      this.logger.log(
        `📢 Enviando ${upcoming.length} lembretes de atendimento (1h)...`,
      );
    }

    for (const appt of upcoming) {
      try {
        const servicesNames = appt.services
          .map((s) => s.service.name)
          .join(', ');
        const timeStr = brDayjs(appt.startAt).format('HH:mm');

        const message = `Oi *${appt.client.name}*! Lembrete do seu atendimento hoje às *${timeStr}* para *${servicesNames}*.\n\nAté logo! 👋`;

        await this.whatsapp.sendText(appt.client.phone, message, appt.tenantId);

        // Enviar lembrete para o telefone do atendido (terceiro) se diferente do contato
        if (appt.attendeePhone && appt.attendeePhone !== appt.client.phone) {
          const attendeeName = appt.attendeeName || 'paciente';
          const attendeeMsg = `Oi *${attendeeName}*! Lembrete do seu atendimento hoje às *${timeStr}* para *${servicesNames}*.\n\nAté logo! 👋`;
          await this.whatsapp.sendText(
            appt.attendeePhone,
            attendeeMsg,
            appt.tenantId,
          );
        }

        await this.prisma.appointment.update({
          where: { id: appt.id },
          data: { reminderSentAt: new Date() },
        });

        await this.create(appt.tenantId, {
          appointmentId: appt.id,
          clientPhone: appt.client.phone,
          type: 'REMINDER_1H',
          status: 'sent',
        });
      } catch (error: any) {
        this.logger.error(
          `❌ Erro ao enviar lembrete 1h para agendamento ${appt.id}: ${error.message}`,
        );
      }
    }
  }

  /**
   * Detecta conversas abandonadas (sem mensagem há 2h, status BOT, não finalizadas)
   * e envia mensagem de recuperação.
   */
  private async processAbandonedConversations() {
    const abandonThresholdMinutes = parseInt(
      this.configService.get('ABANDON_THRESHOLD_MINUTES') || '120',
      10,
    );
    const maxAgeHours = parseInt(
      this.configService.get('ABANDON_MAX_AGE_HOURS') || '6',
      10,
    );
    const postServiceGraceHours = parseInt(
      this.configService.get('ABANDON_POST_SERVICE_GRACE_HOURS') || '24',
      10,
    );

    const now = brDayjs();
    const cutoff = now.subtract(abandonThresholdMinutes, 'minute').toDate();

    // Não recuperar conversas muito antigas
    const maxAge = now.subtract(maxAgeHours, 'hour').toDate();

    // Grace period pós-atendimento para evitar recuperação indevida
    const postServiceCutoff = now
      .subtract(postServiceGraceHours, 'hour')
      .toDate();

    // Buscar telefones de profissionais ativos que gerenciam via WhatsApp
    // para NÃO enviar mensagem de abandono para eles
    const professionalPhones = await this.prisma.professional.findMany({
      where: { canManageViaWhatsapp: true, isActive: true, deletedAt: null },
      select: { phone: true },
    });
    const profPhoneSet = professionalPhones
      .map((p) => p.phone)
      .filter(Boolean) as string[];

    const abandoned = await this.prisma.conversation.findMany({
      where: {
        status: 'BOT',
        lastMessageAt: {
          lte: cutoff,
          gte: maxAge,
        },
        closedAt: null,
        tenant: { isActive: true },
        // Excluir profissionais que gerenciam via WhatsApp
        ...(profPhoneSet.length > 0 && {
          clientPhone: { notIn: profPhoneSet },
        }),
        // Recuperação só faz sentido se o cliente já interagiu
        messages: {
          some: {
            direction: 'INBOUND',
          },
        },
        // Não enviar recuperação para clientes que já têm agendamento futuro
        client: {
          AND: [
            {
              appointments: {
                none: {
                  status: { in: ['SCHEDULED', 'CONFIRMED'] },
                  startAt: { gte: new Date() },
                },
              },
            },
            {
              appointments: {
                none: {
                  status: 'COMPLETED',
                  endAt: { gte: postServiceCutoff },
                },
              },
            },
            {
              reviews: {
                none: {
                  createdAt: { gte: postServiceCutoff },
                },
              },
            },
          ],
        },
      },
      include: {
        tenant: true,
        messages: {
          orderBy: { sentAt: 'desc' },
          take: 1,
        },
      },
    });

    if (abandoned.length === 0) return;

    this.logger.log(
      `📢 Encontradas ${abandoned.length} conversas abandonadas para recuperação`,
    );

    for (const conv of abandoned) {
      try {
        const awaitingRating = await this.redis.get(
          `rating:awaiting:${conv.clientPhone}`,
        );
        if (awaitingRating === '1') {
          this.logger.debug(
            `⏭️ Conversa ${conv.id} ignorada na recuperação: cliente aguardando avaliação`,
          );
          continue;
        }

        const latestState = await this.prisma.conversation.findUnique({
          where: { id: conv.id },
          select: {
            status: true,
            closedAt: true,
            lastMessageAt: true,
          },
        });

        if (
          !latestState ||
          latestState.status !== 'BOT' ||
          latestState.closedAt ||
          !latestState.lastMessageAt ||
          latestState.lastMessageAt > cutoff
        ) {
          continue;
        }

        const lastDbMessage = await this.prisma.message.findFirst({
          where: { conversationId: conv.id },
          orderBy: { sentAt: 'desc' },
          select: { direction: true },
        });

        // Só recuperar se a última mensagem foi OUTBOUND (a IA respondeu mas o cliente sumiu)
        const lastMsg = lastDbMessage ?? conv.messages[0];
        if (!lastMsg || lastMsg.direction !== 'OUTBOUND') continue;

        const aiName = conv.tenant.aiName || 'Bia';
        const tenantName = conv.tenant.name;

        const message =
          `Oi! Aqui é ${aiName}, d${conv.tenant.businessTypeId ? 'o' : 'a'} *${tenantName}* 😊\n\n` +
          `Vi que estávamos conversando e não conseguimos finalizar. ` +
          `Gostaria de continuar de onde paramos?\n\n` +
          `Estou à disposição para te ajudar! 💬`;

        await this.whatsapp.sendText(
          conv.clientPhone,
          message,
          conv.tenantId,
          conv.id,
        );

        // Marcar como ABANDONED para não enviar novamente
        await this.prisma.conversation.updateMany({
          where: {
            id: conv.id,
            status: 'BOT',
            closedAt: null,
            lastMessageAt: {
              lte: cutoff,
            },
          },
          data: {
            status: 'ABANDONED',
            closedAt: new Date(),
            closedReason: 'Conversa abandonada - recuperação enviada',
          },
        });

        await this.create(conv.tenantId, {
          clientPhone: conv.clientPhone,
          type: 'ABANDONED_RECOVERY',
          status: 'sent',
        });

        this.logger.debug(
          `✅ Mensagem de recuperação enviada para ${conv.clientPhone} (tenant: ${conv.tenantId})`,
        );
      } catch (error: any) {
        this.logger.error(
          `❌ Erro ao enviar recuperação para conversa ${conv.id}: ${error.message}`,
        );
      }
    }
  }

  async findAll(
    tenantId: string,
    filters?: {
      type?: string;
      status?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    },
  ): Promise<any> {
    const where: any = { tenantId };

    if (filters?.type) {
      where.type = filters.type;
    }

    if (filters?.status) {
      where.status = filters.status;
    }

    if (filters?.startDate) {
      where.sentAt = {
        gte: brDayjs(filters.startDate).startOf('day').toDate(),
      };
    }

    if (filters?.endDate) {
      where.sentAt = {
        ...where.sentAt,
        lte: brDayjs(filters.endDate).endOf('day').toDate(),
      };
    }

    const page = filters?.page || 1;
    const limit = filters?.limit || 10;
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.prisma.automationLog.findMany({
        where,
        include: {
          appointment: {
            include: { client: true, services: { include: { service: true } } },
          },
        },
        orderBy: { sentAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.automationLog.count({ where }),
    ]);

    const typeLabels: Record<string, string> = {
      CONFIRMATION_24H: 'Confirmação 24h',
      REMINDER_1H: 'Lembrete 1h',
      ABANDONED_RECOVERY: 'Recuperação de abandono',
      RATING_REQUEST: 'Solicitação de avaliação',
    };

    const enrichedData = data.map((log: any) => {
      const client = log.appointment?.client
        ? {
            name: log.appointment.client.name,
            phone: log.appointment.client.phone,
          }
        : log.clientPhone
          ? { name: null, phone: log.clientPhone }
          : null;

      return {
        ...log,
        typeLabel: typeLabels[log.type] || log.type,
        client,
      };
    });

    return {
      data: enrichedData,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async create(
    tenantId: string,
    data: {
      appointmentId?: string;
      clientPhone?: string;
      type: string;
      status: string;
      response?: string;
    },
  ) {
    return this.prisma.automationLog.create({
      data: {
        ...data,
        tenantId,
      },
    });
  }

  async updateStatus(id: string, status: string, response?: string) {
    return this.prisma.automationLog.update({
      where: { id },
      data: { status, response },
    });
  }

  async getStats(
    tenantId: string,
    startDate: string,
    endDate: string,
  ): Promise<any> {
    const logs = await this.prisma.automationLog.findMany({
      where: {
        tenantId,
        sentAt: {
          gte: brDayjs(startDate).startOf('day').toDate(),
          lte: brDayjs(endDate).endOf('day').toDate(),
        },
      },
    });

    const byType = logs.reduce(
      (acc, log) => {
        acc[log.type] = (acc[log.type] || 0) + 1;
        return acc;
      },
      {} as Record<string, number>,
    );

    const successCount = logs.filter((l) => l.status === 'sent').length;

    return {
      totalSent: logs.length,
      successRate: logs.length > 0 ? (successCount / logs.length) * 100 : 0,
      byType,
    };
  }

  async scheduleRatingRequest(appointmentId: string) {
    this.logger.log(
      `📅 Agendando avaliação para agendamento: ${appointmentId}`,
    );

    const appointment = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        client: true,
        services: { include: { service: true } },
        tenant: true,
      },
    });

    if (!appointment) {
      this.logger.error(`❌ Agendamento ${appointmentId} não encontrado`);
      return;
    }

    const servicesNames = appointment.services
      .map((s) => s.service.name)
      .join(', ');

    const phone = appointment.client.phone;

    // Delay configurável via env (em ms). Padrão: 30 segundos
    const delay = parseInt(
      this.configService.get('RATING_REQUEST_DELAY_MS') || '30000',
      10,
    );

    const sendRating = async () => {
      try {
        // Marcar no Redis que o cliente está aguardando avaliação (TTL 24h)
        await this.redis.set(`rating:awaiting:${phone}`, '1', 86400);

        await this.whatsapp.sendRatingRequest(
          phone,
          appointment.client.name,
          servicesNames,
          appointment.tenantId,
        );

        await this.create(appointment.tenantId, {
          appointmentId: appointment.id,
          clientPhone: phone,
          type: 'RATING_REQUEST',
          status: 'sent',
        });
      } catch (err: any) {
        await this.create(appointment.tenantId, {
          appointmentId: appointment.id,
          clientPhone: phone,
          type: 'RATING_REQUEST',
          status: 'failed',
          response: err?.message || 'Erro ao enviar avaliação',
        });
        throw err;
      }
    };

    if (delay > 0) {
      setTimeout(() => {
        sendRating().catch((err) =>
          this.logger.error(`Erro ao enviar avaliação: ${err.message}`),
        );
      }, delay);
    } else {
      await sendRating();
    }
  }
}
