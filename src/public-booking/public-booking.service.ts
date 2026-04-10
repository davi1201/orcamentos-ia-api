import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentStatus, PaymentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { AppointmentService } from '../appointment/appointment.service';
import { brDayjs } from '../common/utils/date';
import {
  CreatePublicBookingAppointmentDto,
  PublicBookingAppointmentCreatedDto,
  PublicBookingAvailableSlotDto,
  PublicBookingAvailableSlotsQueryDto,
  PublicBookingServiceItemDto,
} from './dto/public-booking.dto';

type RawCalculatedSlot = {
  datetime: string;
  time: string;
  professional?: string;
  professionalId?: string;
};

@Injectable()
export class PublicBookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly appointmentService: AppointmentService,
  ) {}

  async listServices(
    slug: string,
    requesterIp: string,
  ): Promise<PublicBookingServiceItemDto[]> {
    await this.assertRateLimit(
      this.rateLimitKey('services', slug, requesterIp),
      60,
      60,
      'Muitas consultas de serviços em sequência. Tente novamente em instantes.',
    );

    const tenant = await this.findTenantBySlug(slug);
    const services = await this.prisma.service.findMany({
      where: {
        tenantId: tenant.id,
        isActive: true,
        deletedAt: null,
        professionals: {
          some: {
            professional: {
              isActive: true,
              deletedAt: null,
            },
          },
        },
      },
      select: {
        id: true,
        name: true,
        durationMin: true,
        price: true,
        color: true,
      },
      orderBy: { name: 'asc' },
    });

    return services.map((service) => ({
      id: service.id,
      name: service.name,
      durationMin: service.durationMin,
      price: Number(service.price),
      color: service.color || undefined,
    }));
  }

  async listAvailableSlots(
    slug: string,
    query: PublicBookingAvailableSlotsQueryDto,
    requesterIp: string,
  ): Promise<PublicBookingAvailableSlotDto[]> {
    await this.assertRateLimit(
      this.rateLimitKey('slots', slug, requesterIp),
      120,
      60,
      'Muitas consultas de horários em sequência. Tente novamente em instantes.',
    );

    this.assertDateQuery(query.date);

    const tenant = await this.findTenantBySlug(slug);
    await this.findBookableService(tenant.id, query.serviceId);

    const slotsResult = await this.appointmentService.calculateAvailableSlots(
      tenant.id,
      [query.serviceId],
      undefined,
      query.date,
      undefined,
      {
        allowDateFallback: false,
        allowPeriodFallback: false,
      },
    );

    if (Array.isArray(slotsResult)) {
      return this.mapPublicSlots(slotsResult as RawCalculatedSlot[]);
    }

    return [];
  }

  async createAppointment(
    slug: string,
    dto: CreatePublicBookingAppointmentDto,
    requesterIp: string,
  ): Promise<PublicBookingAppointmentCreatedDto> {
    await this.assertRateLimit(
      this.rateLimitKey('appointments:ip', slug, requesterIp),
      10,
      10 * 60,
      'Muitas tentativas de agendamento a partir deste IP. Aguarde alguns minutos.',
    );
    await this.assertRateLimit(
      this.rateLimitKey('appointments:phone', slug, dto.attendeePhone),
      5,
      10 * 60,
      'Muitas tentativas de agendamento para este telefone. Aguarde alguns minutos.',
    );

    const tenant = await this.findTenantBySlug(slug);
    const service = await this.findBookableService(tenant.id, dto.serviceId);
    const requestedStart = brDayjs(dto.startAt);

    if (!requestedStart.isValid()) {
      throw new BadRequestException(
        'startAt inválido. Escolha um horário retornado pela agenda pública.',
      );
    }

    const requestedDate = requestedStart.format('YYYY-MM-DD');
    const slotsResult = await this.appointmentService.calculateAvailableSlots(
      tenant.id,
      [service.id],
      undefined,
      requestedDate,
      undefined,
      {
        allowDateFallback: false,
        allowPeriodFallback: false,
      },
    );

    if (!Array.isArray(slotsResult) || slotsResult.length === 0) {
      throw new BadRequestException(
        'Este horário não está disponível. Atualize a lista e escolha outro slot.',
      );
    }

    const matchingSlots = (slotsResult as RawCalculatedSlot[])
      .filter(
        (slot) =>
          brDayjs(slot.datetime).valueOf() === requestedStart.valueOf() &&
          !!slot.professionalId,
      )
      .sort((a, b) => {
        const left = (a.professional || '').localeCompare(b.professional || '');
        if (left !== 0) return left;
        return (a.professionalId || '').localeCompare(b.professionalId || '');
      });

    if (matchingSlots.length === 0) {
      throw new BadRequestException(
        'Este horário não está mais disponível. Atualize a agenda e escolha outro slot.',
      );
    }

    const chosenSlot = matchingSlots[0];
    const client = await this.findOrCreateClient(
      tenant.id,
      dto.attendeeName,
      dto.attendeePhone,
    );

    try {
      const appointment = await this.appointmentService.create(tenant.id, {
        clientId: client.id,
        professionalId: chosenSlot.professionalId!,
        serviceIds: [service.id],
        startAt: chosenSlot.datetime,
        status: AppointmentStatus.SCHEDULED,
        paymentStatus: PaymentStatus.PENDING,
        channel: 'BOOKING',
        notes: dto.notes,
        attendeeName: dto.attendeeName,
        attendeePhone: dto.attendeePhone,
      });

      return {
        appointmentId: appointment.id,
        status: appointment.status,
        startAt: brDayjs(appointment.startAt).format(),
        endAt: brDayjs(appointment.endAt).format(),
        professionalName:
          appointment.professional?.name || chosenSlot.professional || '',
        serviceName: appointment.services?.[0]?.service?.name || service.name,
      };
    } catch (error: any) {
      const message = String(error?.message || '');
      if (message.includes('Horário já está ocupado')) {
        throw new BadRequestException(
          'Este horário acabou de ser reservado. Atualize a agenda e escolha outro slot.',
        );
      }
      throw error;
    }
  }

  private async findTenantBySlug(
    slug: string,
  ): Promise<{ id: string; slug: string }> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { slug },
      select: { id: true, slug: true },
    });

    if (!tenant) {
      throw new NotFoundException('Link de agendamento não encontrado.');
    }

    return tenant;
  }

  private async findBookableService(tenantId: string, serviceId: string) {
    const service = await this.prisma.service.findFirst({
      where: {
        id: serviceId,
        tenantId,
        isActive: true,
        deletedAt: null,
        professionals: {
          some: {
            professional: {
              isActive: true,
              deletedAt: null,
            },
          },
        },
      },
      select: {
        id: true,
        name: true,
      },
    });

    if (!service) {
      throw new NotFoundException(
        'Serviço não encontrado para este link de agendamento.',
      );
    }

    return service;
  }

  private async findOrCreateClient(
    tenantId: string,
    attendeeName: string,
    attendeePhone: string,
  ) {
    const existing = await this.prisma.client.findUnique({
      where: {
        tenantId_phone: {
          tenantId,
          phone: attendeePhone,
        },
      },
      select: {
        id: true,
        name: true,
        deletedAt: true,
      },
    });

    if (existing) {
      return this.prisma.client.update({
        where: { id: existing.id },
        data: {
          deletedAt: null,
          source: 'public_booking',
          ...(existing.deletedAt ? { name: attendeeName } : {}),
        },
        select: { id: true, name: true, phone: true },
      });
    }

    return this.prisma.client.create({
      data: {
        tenantId,
        name: attendeeName,
        phone: attendeePhone,
        source: 'public_booking',
        tags: [],
      },
      select: { id: true, name: true, phone: true },
    });
  }

  private mapPublicSlots(
    slots: RawCalculatedSlot[],
  ): PublicBookingAvailableSlotDto[] {
    const grouped = new Map<
      string,
      { datetime: string; time: string; professionalNames: string[] }
    >();

    const sortedSlots = [...slots].sort((a, b) => {
      const diff =
        brDayjs(a.datetime).valueOf() - brDayjs(b.datetime).valueOf();
      if (diff !== 0) return diff;
      return (a.professional || '').localeCompare(b.professional || '');
    });

    for (const slot of sortedSlots) {
      const datetime = brDayjs(slot.datetime).format();
      const key = String(brDayjs(slot.datetime).valueOf());
      const existingEntry = grouped.get(key);
      const entry: {
        datetime: string;
        time: string;
        professionalNames: string[];
      } = existingEntry || {
        datetime,
        time: brDayjs(slot.datetime).format('HH:mm'),
        professionalNames: [],
      };

      if (
        slot.professional &&
        !entry.professionalNames.includes(slot.professional)
      ) {
        entry.professionalNames.push(slot.professional);
      }

      grouped.set(key, entry);
    }

    return Array.from(grouped.values()).map((entry) => ({
      datetime: entry.datetime,
      time: entry.time,
      ...(entry.professionalNames.length === 1
        ? { professionalName: entry.professionalNames[0] }
        : {}),
    }));
  }

  private assertDateQuery(date: string): void {
    const parsed = brDayjs(date);
    if (!parsed.isValid() || parsed.format('YYYY-MM-DD') !== date) {
      throw new BadRequestException('date inválida. Use o formato YYYY-MM-DD.');
    }
  }

  private rateLimitKey(
    scope: string,
    slug: string,
    identifier: string,
  ): string {
    return `public-booking:${scope}:${slug}:${this.normalizeRateLimitIdentifier(identifier)}`;
  }

  private normalizeRateLimitIdentifier(identifier: string): string {
    return String(identifier || 'unknown')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9:._-]/g, '_');
  }

  private async assertRateLimit(
    key: string,
    limit: number,
    ttlSeconds: number,
    message: string,
  ): Promise<void> {
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, ttlSeconds);
    }
    if (count > limit) {
      throw new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}
