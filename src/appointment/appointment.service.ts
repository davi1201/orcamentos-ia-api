import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import { UpdateAppointmentDto } from './dto/update-appointment.dto';
import { brDayjs } from '../common/utils/date';
import { PusherService } from '../chat/pusher.service';
import { AutomationService } from '../automation/automation.service';
import { GoogleCalendarService } from '../google-calendar/google-calendar.service';
import { GetAppointmentsFilterDto } from './dto/appointment-filters.dto';
import { PaginatedAppointmentResponseDto } from './dto/appointment-response.dto';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { CommissionService } from '../commission/commission.service';
import { Prisma } from '@prisma/client';

import { randomBytes } from 'crypto';

interface CalculateAvailableSlotsOptions {
  allowDateFallback?: boolean;
  allowPeriodFallback?: boolean;
}

@Injectable()
export class AppointmentService {
  private readonly logger = new Logger(AppointmentService.name);

  constructor(
    private prisma: PrismaService,
    private pusherService: PusherService,
    private automationService: AutomationService,
    private googleCalendarService: GoogleCalendarService,
    @Inject(forwardRef(() => WhatsappService))
    private whatsappService: WhatsappService,
    private commissionService: CommissionService,
  ) {}

  async create(tenantId: string, createDto: CreateAppointmentDto) {
    const { startAt, serviceIds, professionalId, clientId, ...rest } =
      createDto;

    const [client, professional, services] = await Promise.all([
      this.prisma.client.findFirst({
        where: { id: clientId, tenantId, deletedAt: null },
      }),
      professionalId
        ? this.prisma.professional.findFirst({
            where: {
              id: professionalId,
              tenantId,
              isActive: true,
              deletedAt: null,
            },
          })
        : Promise.resolve(null),
      this.prisma.service.findMany({
        where: { id: { in: serviceIds }, tenantId, deletedAt: null },
      }),
    ]);

    if (!client) {
      throw new NotFoundException('Cliente não encontrado ou excluído');
    }

    if (professionalId && !professional) {
      throw new NotFoundException('Profissional não encontrado ou excluído');
    }

    if (services.length !== serviceIds.length) {
      throw new BadRequestException(
        'Um ou mais serviços informados são inválidos para este tenant.',
      );
    }

    const totalDuration = services.reduce((acc, s) => acc + s.durationMin, 0);
    const startDate = brDayjs(startAt).toDate();
    const endDate = brDayjs(startAt).add(totalDuration, 'minute').toDate();

    // Se o agendamento for para daqui a menos de 24 horas,
    // consideramos a confirmação de 24h como "já resolvida" no ato do agendamento.
    const isLastMinute = brDayjs(startDate).diff(brDayjs(), 'hour') < 24;
    const isPast = brDayjs(startDate).isBefore(brDayjs());
    let appointment: any;

    try {
      appointment = await this.prisma.$transaction(
        async (tx) => {
          const conflict = professionalId
            ? await tx.appointment.findFirst({
                where: {
                  tenantId,
                  professionalId,
                  status: { in: ['SCHEDULED', 'CONFIRMED'] },
                  startAt: { lt: endDate },
                  endAt: { gt: startDate },
                },
                select: {
                  id: true,
                  startAt: true,
                  endAt: true,
                },
              })
            : null;

          if (professionalId && conflict) {
            this.logger.warn(
              `[Create] Conflito detectado: Novo [${startDate.toISOString()} - ${endDate.toISOString()}] vs Existente ID ${conflict.id} [${conflict.startAt.toISOString()} - ${conflict.endAt.toISOString()}]`,
            );
            throw new BadRequestException('Horário já está ocupado');
          }

          const appointmentData: any = {
            ...rest,
            code: await this.generateUniqueCode(5, tx as any),
            tenantId,
            clientId,
            startAt: startDate,
            endAt: endDate,
            confirmationSentAt: isLastMinute || isPast ? new Date() : null,
            reminderSentAt: isPast ? new Date() : null,
            services: {
              create: serviceIds.map((id) => ({
                serviceId: id,
              })),
            },
          };

          if (isPast) {
            appointmentData.status = 'COMPLETED';
          } else if (rest.status) {
            appointmentData.status = rest.status;
          }

          if (professionalId) {
            appointmentData.professionalId = professionalId;
          }

          return tx.appointment.create({
            data: appointmentData,
            include: {
              client: true,
              professional: true,
              services: { include: { service: true } },
            },
          });
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      );
    } catch (error: any) {
      if (error instanceof BadRequestException) {
        throw error;
      }

      if (error?.code === 'P2034') {
        throw new BadRequestException(
          'Este horário acabou de ser reservado. Atualize a agenda e escolha outro horário.',
        );
      }

      throw error;
    }

    // Arquivar agendamentos CANCELADOS que ocupavam este espaço
    if (professionalId) {
      await this.archiveOverlappingCancelledAppointments(
        tenantId,
        professionalId,
        startDate,
        endDate,
      );
    }

    this.pusherService.emitToTenant(
      tenantId,
      'appointment_created',
      appointment,
    );

    // Sincronizar com Google Calendar
    await this.syncToGoogleCalendar(tenantId, appointment);

    // Tenta consumir saldo de pacotes se houver
    await this.tryConsumePackageSessions(tenantId, appointment);

    return appointment;
  }

  /**
   * Gera um código curto único para agendamento (ex: AG-7X3K).
   * Tenta até 5 vezes em caso de colisão.
   */
  private async generateUniqueCode(
    attempts = 5,
    prismaClient: Pick<PrismaService, 'appointment'> = this.prisma,
  ): Promise<string> {
    for (let i = 0; i < attempts; i++) {
      const code =
        'AG-' + randomBytes(3).toString('hex').toUpperCase().slice(0, 4);
      const exists = await prismaClient.appointment.findUnique({
        where: { code },
        select: { id: true },
      });
      if (!exists) return code;
    }
    // Fallback com mais entropia
    return 'AG-' + randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
  }

  async tryConsumePackageSessions(tenantId: string, appointment: any) {
    const serviceIds = appointment.services.map((s: any) => s.serviceId);

    for (const serviceId of serviceIds) {
      // Busca um pacote ativo do cliente que contenha este serviço e tenha saldo
      const activePackageItem = await this.prisma.clientPackageItem.findFirst({
        where: {
          clientPackage: {
            clientId: appointment.clientId,
            tenantId,
            status: 'ACTIVE',
            OR: [{ expiresAt: null }, { expiresAt: { gte: new Date() } }],
          },
          serviceId,
          remainingSessions: { gt: 0 },
        },
        orderBy: {
          clientPackage: {
            expiresAt: 'asc', // Prioriza pacotes que vencem antes
          },
        },
      });

      if (activePackageItem) {
        // 1. Decrementa o saldo
        await this.prisma.clientPackageItem.update({
          where: { id: activePackageItem.id },
          data: { remainingSessions: { decrement: 1 } },
        });

        // 2. Registra o uso
        await this.prisma.packageUsage.create({
          data: {
            clientPackageId: activePackageItem.clientPackageId,
            appointmentId: appointment.id,
          },
        });
      }
    }
  }

  async findAll(
    tenantId: string,
    filters?: GetAppointmentsFilterDto,
  ): Promise<PaginatedAppointmentResponseDto> {
    const where: any = {
      tenantId,
      client: { deletedAt: null }, // Garante que o cliente não foi removido
    };

    if (filters?.professionalId) {
      where.professionalId = filters.professionalId;
    }

    if (filters?.status) {
      where.status = filters.status;
    } else {
      where.status = { not: 'ARCHIVED' };
    }

    if (filters?.startDate) {
      where.startAt = {
        gte: brDayjs(filters.startDate).startOf('day').toDate(),
      };
    }

    if (filters?.endDate) {
      const end = brDayjs(filters.endDate).endOf('day').toDate();
      where.startAt = { ...where.startAt, lte: end };
    }

    const page = filters?.page || 1;
    const limit = filters?.limit || 10;
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.prisma.appointment.findMany({
        where,
        include: {
          client: true,
          professional: true,
          services: { include: { service: true } },
        },
        orderBy: { startAt: 'asc' },
        skip,
        take: limit,
      }),
      this.prisma.appointment.count({ where }),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async findOne(tenantId: string, id: string) {
    const appointment = await this.prisma.appointment.findFirst({
      where: { id, tenantId },
      include: {
        client: true,
        professional: true,
        services: { include: { service: true } },
      },
    });

    if (!appointment) {
      throw new NotFoundException(`Agendamento #${id} não encontrado`);
    }

    return appointment;
  }

  async update(tenantId: string, id: string, updateDto: UpdateAppointmentDto) {
    const { serviceIds, ...rest } = updateDto;

    const oldAppointment = await this.findOne(tenantId, id);

    const data: any = { ...rest };

    if (serviceIds) {
      data.services = {
        deleteMany: {},
        create: serviceIds.map((id) => ({
          serviceId: id,
        })),
      };
    }

    if (data.status) {
      data.status = data.status;
    }

    const updated = await this.prisma.appointment.update({
      where: { id },
      data,
      include: {
        client: true,
        professional: true,
        services: { include: { service: true } },
      },
    });

    if (
      (data.startAt ||
        data.endAt ||
        updateDto.serviceIds ||
        updateDto.professionalId) &&
      updated.professionalId
    ) {
      const finalStart = data.startAt || updated.startAt;
      const finalEnd = data.endAt || updated.endAt;
      await this.archiveOverlappingCancelledAppointments(
        tenantId,
        updated.professionalId,
        finalStart,
        finalEnd,
        id,
      );
    }

    // Atualizar no Google Calendar
    await this.syncToGoogleCalendar(tenantId, updated);

    this.pusherService.emitToTenant(tenantId, 'appointment_updated', updated);

    return updated;
  }

  private async archiveOverlappingCancelledAppointments(
    tenantId: string,
    professionalId: string,
    startAt: Date,
    endAt: Date,
    excludeId?: string,
  ) {
    const overlapping = await this.prisma.appointment.findMany({
      where: {
        tenantId,
        professionalId,
        status: 'CANCELLED',
        id: excludeId ? { not: excludeId } : undefined,
        OR: [
          { startAt: { gte: startAt, lt: endAt } },
          { endAt: { gt: startAt, lte: endAt } },
          { startAt: { lte: startAt }, endAt: { gte: endAt } },
        ],
      },
    });

    for (const appt of overlapping) {
      const updated = await this.prisma.appointment.update({
        where: { id: appt.id },
        data: { status: 'ARCHIVED' as any },
        include: {
          client: true,
          professional: true,
          services: { include: { service: true } },
        },
      });

      // Se tinha evento no Google, remove
      await this.syncToGoogleCalendar(tenantId, updated);

      // Notificar o front que este agendamento sumiu/foi arquivado
      this.pusherService.emitToTenant(tenantId, 'appointment_updated', updated);
    }
  }

  async cancel(
    tenantId: string,
    id: string,
    reason?: string,
    notifyClient?: boolean,
  ) {
    const appointment = await this.prisma.appointment.findFirst({
      where: { id, tenantId },
      include: {
        services: true,
        packageUsage: true,
      },
    });

    if (!appointment) {
      throw new NotFoundException(`Agendamento #${id} não encontrado`);
    }

    const updated = await this.prisma.appointment.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        notes: reason,
      },
      include: {
        client: true,
        professional: true,
        services: { include: { service: true } },
      },
    });

    // Remover do Google Calendar (o helper cuida disso se status for CANCELLED)
    await this.syncToGoogleCalendar(tenantId, updated);

    // Se o agendamento consumiu saldo de um pacote, devolvemos o saldo
    if (appointment.packageUsage) {
      const { clientPackageId } = appointment.packageUsage;
      const serviceIds = appointment.services.map((s) => s.serviceId);

      // Busca os itens do pacote para devolver o saldo
      for (const serviceId of serviceIds) {
        await this.prisma.clientPackageItem.updateMany({
          where: {
            clientPackageId,
            serviceId,
          },
          data: {
            remainingSessions: { increment: 1 },
          },
        });
      }

      // Removemos o registro de uso
      await this.prisma.packageUsage.delete({
        where: { appointmentId: id },
      });
    }

    this.pusherService.emitToTenant(tenantId, 'appointment_updated', updated);

    // Notificar cliente via WhatsApp se solicitado
    if (notifyClient && updated.client?.phone) {
      const serviceNames =
        updated.services
          ?.map((s: any) => s.service?.name)
          .filter(Boolean)
          .join(', ') || 'serviço';
      const apptDate = brDayjs(updated.startAt).format('DD/MM/YYYY [às] HH:mm');
      const profName = updated.professional?.name || 'O profissional';

      const message =
        `Olá ${updated.client.name || ''}! 📋\n\n` +
        `Seu agendamento de *${serviceNames}* do dia *${apptDate}* precisou ser alterado.\n\n` +
        (reason
          ? `Infelizmente, ${profName} precisou cancelar o atendimento. Pedimos desculpas pelo inconveniente! 🙏\n\n`
          : `Pedimos desculpas pelo inconveniente! 🙏\n\n`) +
        `Se deseja reagendar, é só nos enviar uma mensagem! 😊`;

      this.whatsappService
        .sendText(updated.client.phone, message, tenantId)
        .catch((err: any) =>
          this.logger.error(
            `Erro ao notificar cliente sobre cancelamento: ${err.message}`,
          ),
        );
    }

    // Verificar fila de urgência e notificar próximo da fila
    this.notifyUrgentQueue(tenantId, updated).catch((err: any) =>
      this.logger.error(`Erro ao notificar fila de urgência: ${err.message}`),
    );

    return updated;
  }

  /**
   * Quando um agendamento é cancelado, verifica se há clientes na fila de urgência
   * e notifica o primeiro da fila sobre o horário liberado.
   */
  private async notifyUrgentQueue(
    tenantId: string,
    cancelledAppointment: any,
  ): Promise<void> {
    const cancelledDate = brDayjs(cancelledAppointment.startAt);
    const startOfDay = cancelledDate.startOf('day').toDate();
    const endOfDay = cancelledDate.endOf('day').toDate();

    // Buscar o primeiro da fila de urgência para o mesmo tenant e dia
    const nextInQueue = await this.prisma.urgentQueue.findFirst({
      where: {
        tenantId,
        status: 'WAITING',
        targetDate: { gte: startOfDay, lte: endOfDay },
      },
      orderBy: { queuePosition: 'asc' },
      include: { client: true, service: true },
    });

    if (!nextInQueue) return;

    const slotTime = cancelledDate.format('HH[h]mm');
    const slotDate = cancelledDate.format('DD/MM');
    const serviceName = nextInQueue.service.name;

    const message =
      `Olá ${nextInQueue.client.name}! 🚨\n\n` +
      `Um horário acabou de ser liberado:\n` +
      `📅 *${slotDate}* às *${slotTime}*\n` +
      `💼 *${serviceName}*\n\n` +
      `Deseja agendar neste horário? Responda *sim* para confirmar.`;

    try {
      await this.whatsappService.sendText(
        nextInQueue.client.phone,
        message,
        tenantId,
      );

      await this.prisma.urgentQueue.update({
        where: { id: nextInQueue.id },
        data: {
          status: 'NOTIFIED',
          notifiedAt: new Date(),
        },
      });

      this.logger.log(
        `🚨 [UrgentQueue] Notified ${nextInQueue.client.phone} about freed slot at ${slotTime} on ${slotDate}`,
      );
    } catch (err: any) {
      this.logger.error(
        `Failed to notify urgent queue client ${nextInQueue.client.phone}: ${err.message}`,
      );
    }
  }

  async complete(tenantId: string, id: string, methodId: string) {
    // 1. Busca os dados atuais para ter o clientId e calcular o preço
    const appointment = await this.prisma.appointment.findUnique({
      where: { id },
      include: {
        services: { include: { service: true } },
      },
    });

    if (!appointment) {
      throw new Error('Appointment not found');
    }

    const totalPrice = appointment.services.reduce(
      (acc, s) => acc + Number(s.service.price),
      0,
    );

    // 2. Executa as operações de banco em uma Transação segura
    const [updated] = await this.prisma.$transaction([
      // Atualiza o Agendamento
      this.prisma.appointment.update({
        where: { id },
        data: { status: 'COMPLETED' },
        include: {
          client: true,
          professional: true,
          services: { include: { service: true } },
        },
      }),

      // Cria o Pagamento
      this.prisma.payment.create({
        data: {
          tenantId,
          paymentType: 'APPOINTMENT',
          appointmentId: id,
          methodId,
          amount: totalPrice,
          status: 'PAID',
          paidAt: new Date(),
        },
      }),

      // Atualiza o Cliente (Incremento de visitas, gasto total e última visita)
      this.prisma.client.update({
        where: { id: appointment.clientId },
        data: {
          totalVisits: { increment: 1 },
          totalSpent: { increment: totalPrice },
          lastVisitAt: new Date(),
        },
      }),
    ]);

    await this.syncToGoogleCalendar(tenantId, updated);

    this.pusherService.emitToTenant(tenantId, 'appointment_updated', updated);

    // Calcular comissões do profissional
    if (appointment.professionalId) {
      this.commissionService
        .calculateAndCreateRecords(
          tenantId,
          id,
          appointment.professionalId,
          appointment.services.map((s) => ({
            serviceId: s.serviceId,
            price: Number(s.service.price),
          })),
          'APPOINTMENT',
        )
        .catch((err: any) => {
          this.logger.error(
            `Falha ao calcular comissão para ${id}: ${err.message}`,
          );
        });
    } else {
      this.logger.warn(
        `[Commission] Agendamento ${id} finalizado sem profissional atribuído. Comissão não calculada.`,
      );
    }

    // Agendar envio de solicitação de avaliação após conclusão
    this.automationService.scheduleRatingRequest(id).catch((err: any) => {
      this.logger.error(
        `Falha ao agendar avaliação para ${id}: ${err.message}`,
      );
    });

    return updated;
  }

  async recommendService(
    tenantId: string,
    appointmentId: string,
    serviceId: string,
    notes?: string,
  ) {
    const appointment = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, tenantId },
    });
    if (!appointment) throw new NotFoundException('Agendamento não encontrado');

    const service = await this.prisma.service.findFirst({
      where: { id: serviceId, tenantId, isActive: true, deletedAt: null },
    });
    if (!service) throw new NotFoundException('Serviço não encontrado');

    // Desativa recomendações anteriores do mesmo client/tenant
    await this.prisma.clientRecommendation.updateMany({
      where: { tenantId, clientId: appointment.clientId, isActive: true },
      data: { isActive: false },
    });

    return this.prisma.clientRecommendation.create({
      data: {
        tenantId,
        clientId: appointment.clientId,
        serviceId,
        appointmentId,
        professionalId: appointment.professionalId,
        notes,
      },
      include: { service: true },
    });
  }

  async remove(tenantId: string, id: string) {
    const appointment = await this.findOne(tenantId, id);

    // Remover do Google Calendar
    if (appointment.googleEventId) {
      await this.googleCalendarService.deleteEvent(
        tenantId,
        appointment.googleEventId,
      );
    }

    const deleted = await this.prisma.appointment.delete({
      where: { id },
    });

    this.pusherService.emitToTenant(tenantId, 'appointment_deleted', { id });

    return deleted;
  }

  // ── Calcular slots disponíveis reais ────────────────────────────
  async calculateAvailableSlots(
    tenantId: string,
    serviceIds: string[],
    professionalId?: string,
    dateStr?: string,
    period?: string,
    options?: CalculateAvailableSlotsOptions,
  ) {
    const services = await this.prisma.service.findMany({
      where: { id: { in: serviceIds }, tenantId },
    });

    if (services.length === 0) return { error: 'Nenhum serviço encontrado' };

    const totalDuration = services.reduce((acc, s) => acc + s.durationMin, 0);

    const globalBusinessHours = await this.prisma.businessHour.findMany({
      where: {
        tenantId,
        professionalId: null,
        isOpen: true,
      },
    });

    // Busca profissionais que atendem TODOS os serviços solicitados e estão ativos
    const professionals = professionalId
      ? await this.prisma.professional.findMany({
          where: {
            id: professionalId,
            tenantId,
            isActive: true,
            AND: serviceIds.map((id) => ({
              services: { some: { serviceId: id } },
            })),
          },
          include: { businessHours: true },
          orderBy: { name: 'asc' },
        })
      : await this.prisma.professional.findMany({
          where: {
            tenantId,
            isActive: true,
            AND: serviceIds.map((id) => ({
              services: { some: { serviceId: id } },
            })),
          },
          include: { businessHours: true },
          orderBy: { name: 'asc' },
        });

    if (professionals.length === 0)
      return {
        error: 'Nenhum profissional disponível para este conjunto de serviços',
      };

    const allowPeriodFallback = options?.allowPeriodFallback ?? true;
    const allowDateFallback = options?.allowDateFallback ?? true;

    // Tenta primeiro a data solicitada ou os próximos 10 dias
    let datesToSearch: string[] = [];

    if (dateStr) {
      const d = brDayjs(dateStr);
      if (d.isValid()) {
        datesToSearch = [d.format('YYYY-MM-DD')];
      } else {
        this.logger.warn(`Data recebida pela IA inválida: ${dateStr}`);
      }
    }

    if (datesToSearch.length === 0) {
      datesToSearch = Array.from({ length: 10 }, (_, i) =>
        brDayjs().add(i, 'day').format('YYYY-MM-DD'),
      );
    }

    console.log(
      `[Slots] 🔍 Buscando em: ${datesToSearch.join(', ')} | Período: ${period || 'qualquer'}`,
    );

    let slots = await this.internalGetSlots(
      tenantId,
      datesToSearch,
      professionals,
      globalBusinessHours,
      services,
      totalDuration,
      period,
    );

    // Se não encontrou slots no período solicitado, tenta sem filtro de período nos mesmos dias
    if (slots.length === 0 && period && allowPeriodFallback) {
      console.log(
        `[Slots] ⚠️ Sem vagas no período "${period}" para ${datesToSearch.join(', ')}. Tentando todos os períodos do mesmo dia...`,
      );
      slots = await this.internalGetSlots(
        tenantId,
        datesToSearch,
        professionals,
        globalBusinessHours,
        services,
        totalDuration,
        undefined, // sem filtro de período
      );
    }

    // Regra 4: Se não tem vaga no período/data inicial, busca nos próximos 7 dias
    if (slots.length === 0 && allowDateFallback) {
      const lastDate = datesToSearch[datesToSearch.length - 1];
      console.log(
        `[Slots] ⚠️ Sem vagas em ${datesToSearch[0]}...${lastDate}. Iniciando busca de fallback (próximos 7 dias).`,
      );
      const fallbackDates = Array.from({ length: 7 }, (_, i) =>
        brDayjs(lastDate)
          .add(i + 1, 'day')
          .format('YYYY-MM-DD'),
      );
      slots = await this.internalGetSlots(
        tenantId,
        fallbackDates,
        professionals,
        globalBusinessHours,
        services,
        totalDuration,
        undefined, // fallback sem filtro de período
      );

      if (slots.length > 0) {
        (slots as any).isFallback = true;
        (slots as any).searchedDates = fallbackDates;
      }
    }

    if (slots.length === 0) {
      if (!allowDateFallback) {
        return [];
      }

      return {
        message: `Não encontramos horários disponíveis no período ${period || 'desejado'} para os próximos 15 dias.`,
        suggestions:
          'Tente outro período ou verifique se o profissional possui horários cadastrados.',
      };
    }

    return slots;
  }

  private async internalGetSlots(
    tenantId: string,
    dates: string[],
    professionals: any[],
    globalBusinessHours: any[],
    services: any[],
    totalDuration: number,
    period?: string,
  ) {
    const slots: any[] = [];
    const serviceIds = services.map((s) => s.id);

    for (const date of dates) {
      const targetDate = brDayjs(date);
      if (!targetDate.isValid()) {
        this.logger.error(`Data de busca inválida: ${date}`);
        continue;
      }
      const dayOfWeek = targetDate.day();

      for (const prof of professionals) {
        const professionalHoursForDay = (prof.businessHours || []).filter(
          (bh: any) => bh.dayOfWeek === dayOfWeek,
        );

        // Regra de precedência: horário específico do profissional (inclusive fechado)
        // sobrescreve o global. Global só vale quando não há configuração específica.
        const businessHour =
          professionalHoursForDay.length > 0
            ? professionalHoursForDay.find((bh: any) => bh.isOpen)
            : globalBusinessHours.find(
                (bh: any) => bh.dayOfWeek === dayOfWeek && bh.isOpen,
              );

        if (!businessHour) continue;

        const [openH, openM] = businessHour.openTime.split(':').map(Number);
        const [closeH, closeM] = businessHour.closeTime.split(':').map(Number);

        const startOfDay = targetDate.startOf('day').toDate();
        const endOfDay = targetDate.endOf('day').toDate();

        if (isNaN(startOfDay.getTime()) || isNaN(endOfDay.getTime())) {
          this.logger.error(`Data inválida para busca de slots: ${date}`);
          continue;
        }

        const [appointments, scheduleBlocks, recurringBreaks] =
          await Promise.all([
            this.prisma.appointment.findMany({
              where: {
                tenantId,
                professionalId: prof.id,
                status: { in: ['SCHEDULED', 'CONFIRMED'] },
                startAt: { gte: startOfDay, lte: endOfDay },
              },
            }),
            this.prisma.scheduleBlock.findMany({
              where: {
                tenantId,
                isRecurring: false,
                startAt: { lte: endOfDay },
                endAt: { gte: startOfDay },
                OR: [{ professionalId: prof.id }, { professionalId: null }],
              },
            }),
            this.prisma.scheduleBlock.findMany({
              where: {
                tenantId,
                isRecurring: true,
                dayOfWeek,
                OR: [{ professionalId: prof.id }, { professionalId: null }],
              },
            }),
          ]).catch((err: any) => {
            this.logger.error(
              `Erro ao buscar dados para slots: ${err.message}`,
            );
            return [[], [], []];
          });

        const appts = appointments || [];
        const blocks = scheduleBlocks || [];
        const breaks = recurringBreaks || [];

        let current = targetDate
          .hour(openH)
          .minute(openM)
          .second(0)
          .millisecond(0);
        const closing = targetDate
          .hour(closeH)
          .minute(closeM)
          .second(0)
          .millisecond(0);
        const nowWithLeadTime = brDayjs().add(15, 'minute');

        const parseBusinessPauseTime = (time: string | null | undefined) => {
          if (!time || typeof time !== 'string') return null;

          const [hourRaw, minuteRaw] = time.split(':');
          const hour = Number(hourRaw);
          const minute = Number(minuteRaw);

          if (Number.isNaN(hour) || Number.isNaN(minute)) return null;

          return targetDate.hour(hour).minute(minute).second(0).millisecond(0);
        };

        const businessBreakStart = parseBusinessPauseTime(
          businessHour.breakStartTime,
        );
        const businessBreakEnd = parseBusinessPauseTime(
          businessHour.breakEndTime,
        );
        const hasValidBusinessBreak =
          !!businessBreakStart &&
          !!businessBreakEnd &&
          businessBreakEnd.isAfter(businessBreakStart);

        if (!current.isValid() || !closing.isValid()) {
          this.logger.warn(
            `Horário de funcionamento inválido para prof ${prof.name} em ${date}: ${businessHour.openTime}-${businessHour.closeTime}`,
          );
          continue;
        }

        try {
          while (current.isBefore(closing)) {
            const slotEnd = current.add(totalDuration, 'minute');

            if (current.isBefore(nowWithLeadTime)) {
              current = current.add(30, 'minute');
              continue;
            }

            if (slotEnd.isAfter(closing)) break;

            const hasApptConflict = appts.some((a: any) => {
              const apptStart = brDayjs(a.startAt);
              const apptEnd = brDayjs(a.endAt);
              return current.isBefore(apptEnd) && slotEnd.isAfter(apptStart);
            });

            const hasBlockConflict = blocks.some((b: any) => {
              const blockStart = brDayjs(b.startAt);
              const blockEnd = brDayjs(b.endAt);
              return current.isBefore(blockEnd) && slotEnd.isAfter(blockStart);
            });

            const hasBreakConflict = breaks.some((brk: any) => {
              if (!brk.startTime || !brk.endTime) return false;
              const [brkStartH, brkStartM] = brk.startTime
                .split(':')
                .map(Number);
              const [brkEndH, brkEndM] = brk.endTime.split(':').map(Number);
              const breakStart = targetDate
                .hour(brkStartH)
                .minute(brkStartM)
                .second(0);
              const breakEnd = targetDate
                .hour(brkEndH)
                .minute(brkEndM)
                .second(0);
              return current.isBefore(breakEnd) && slotEnd.isAfter(breakStart);
            });

            const hasBusinessHourPause =
              hasValidBusinessBreak &&
              businessBreakStart &&
              businessBreakEnd &&
              current.isBefore(businessBreakEnd) &&
              slotEnd.isAfter(businessBreakStart);

            if (
              !hasApptConflict &&
              !hasBlockConflict &&
              !hasBreakConflict &&
              !hasBusinessHourPause
            ) {
              const hour = current.hour();
              let matchesPeriod = true;

              if (period === 'manha') matchesPeriod = hour < 12;
              else if (period === 'tarde')
                matchesPeriod = hour >= 12 && hour < 18;
              else if (period === 'noite') matchesPeriod = hour >= 18;

              if (matchesPeriod) {
                slots.push({
                  datetime: current.format(),
                  date: current.format('dddd, DD [de] MMMM'),
                  time: current.format('HH:mm'),
                  endTime: slotEnd.format('HH:mm'),
                  professional: prof.name,
                  professionalId: prof.id,
                  serviceIds,
                  totalDurationMin: totalDuration,
                  totalPrice: services.reduce(
                    (acc, s) => acc + Number(s.price),
                    0,
                  ),
                });
              }
            }

            current = current.add(30, 'minute');
          }
        } catch (loopError: any) {
          this.logger.error(
            `Falha no loop de slots para prof ${prof.name}: ${loopError.message}`,
          );
          throw loopError;
        }
      }
    }
    return slots.sort((a, b) => {
      const diff =
        brDayjs(a.datetime).valueOf() - brDayjs(b.datetime).valueOf();
      if (diff !== 0) return diff;
      return String(a.professional || '').localeCompare(
        String(b.professional || ''),
      );
    });
  }

  async confirm(tenantId: string, id: string) {
    const appointment = await this.findOne(tenantId, id);

    const updated = await this.prisma.appointment.update({
      where: { id },
      data: { status: 'CONFIRMED' },
      include: {
        client: true,
        professional: true,
        services: { include: { service: true } },
      },
    });

    await this.syncToGoogleCalendar(tenantId, updated);

    this.pusherService.emitToTenant(tenantId, 'appointment_updated', updated);

    return updated;
  }

  private async syncToGoogleCalendar(tenantId: string, appointment: any) {
    try {
      if (appointment.googleEventId) {
        if (
          appointment.status === 'CANCELLED' ||
          appointment.status === 'ARCHIVED'
        ) {
          await this.googleCalendarService.deleteEvent(
            tenantId,
            appointment.googleEventId,
          );
          await this.prisma.appointment.update({
            where: { id: appointment.id },
            data: { googleEventId: null },
          });
        } else {
          await this.googleCalendarService.updateEvent(tenantId, appointment);
        }
      } else if (
        appointment.status !== 'CANCELLED' &&
        appointment.status !== 'ARCHIVED'
      ) {
        const googleEventId = await this.googleCalendarService.createEvent(
          tenantId,
          appointment,
        );
        if (googleEventId) {
          await this.prisma.appointment.update({
            where: { id: appointment.id },
            data: { googleEventId },
          });
        }
      }
    } catch (error: any) {
      console.error('Error syncing to Google Calendar:', error.message);
    }
  }
}
