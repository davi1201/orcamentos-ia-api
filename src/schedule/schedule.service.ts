import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateBusinessHourDto } from './dto/create-business-hour.dto';
import { UpdateBusinessHourDto } from './dto/update-business-hour.dto';
import { CreateScheduleBlockDto } from './dto/create-schedule-block.dto';
import { CreateBreakDto } from './dto/create-break.dto';
import { brDayjs } from '../common/utils/date';
import { GoogleCalendarService } from '../google-calendar/google-calendar.service';

@Injectable()
export class ScheduleService {
  constructor(
    private prisma: PrismaService,
    private googleCalendarService: GoogleCalendarService,
  ) {}

  // ── Business Hours ──────────────────────────────────────────────

  private normalizeTimeValue(value?: string | null): string | null {
    const normalized = String(value || '').trim();
    return normalized || null;
  }

  private normalizeBreakRange(
    startTime?: string | null,
    endTime?: string | null,
  ): { breakStartTime?: string | null; breakEndTime?: string | null } {
    const hasStart = startTime !== undefined;
    const hasEnd = endTime !== undefined;

    if (!hasStart && !hasEnd) {
      return {};
    }

    const normalizedStart = this.normalizeTimeValue(startTime);
    const normalizedEnd = this.normalizeTimeValue(endTime);

    if (!normalizedStart || !normalizedEnd) {
      return {
        breakStartTime: null,
        breakEndTime: null,
      };
    }

    return {
      breakStartTime: normalizedStart,
      breakEndTime: normalizedEnd,
    };
  }

  private buildDateTimeFromHour(targetDate: any, hhmm?: string | null) {
    if (!hhmm) return null;

    const [hour, minute] = hhmm.split(':').map(Number);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;

    return targetDate.hour(hour).minute(minute).second(0).millisecond(0);
  }

  async createBusinessHour(tenantId: string, createDto: CreateBusinessHourDto) {
    const { daysOfWeek, dayOfWeek, ...rest } = createDto;
    const days = daysOfWeek || (dayOfWeek !== undefined ? [dayOfWeek] : []);
    const normalizedBreakRange = this.normalizeBreakRange(
      rest.breakStartTime,
      rest.breakEndTime,
    );

    const created = [];
    for (const day of days) {
      // Upsert: Se já existir para o mesmo dia e profissional (ou estabelecimento), atualiza.
      const bh = await this.prisma.businessHour.upsert({
        where: {
          id: await this.findExistingId(tenantId, day, rest.professionalId),
        },
        update: {
          ...rest,
          ...normalizedBreakRange,
          dayOfWeek: day,
        },
        create: {
          ...rest,
          ...normalizedBreakRange,
          dayOfWeek: day,
          tenantId,
        },
      });
      created.push(bh);
    }
    return created;
  }

  private async findExistingId(
    tenantId: string,
    day: number,
    professionalId?: string,
  ) {
    const existing = await this.prisma.businessHour.findFirst({
      where: {
        tenantId,
        dayOfWeek: day,
        professionalId: professionalId || null,
      },
    });
    return existing?.id || '00000000-0000-0000-0000-000000000000'; // ID inexistente para forçar create se não achar
  }

  async findAllBusinessHours(tenantId: string, professionalId?: string) {
    return this.prisma.businessHour.findMany({
      where: {
        tenantId,
        ...(professionalId && { professionalId }),
      },
      orderBy: [{ professionalId: 'asc' }, { dayOfWeek: 'asc' }],
    });
  }

  async updateBusinessHour(
    tenantId: string,
    id: string,
    updateDto: UpdateBusinessHourDto,
  ) {
    const businessHour = await this.prisma.businessHour.findFirst({
      where: { id, tenantId },
    });

    if (!businessHour) {
      throw new NotFoundException(`Horário #${id} não encontrado`);
    }

    return this.prisma.businessHour.update({
      where: { id },
      data: {
        ...updateDto,
        ...this.normalizeBreakRange(
          updateDto.breakStartTime,
          updateDto.breakEndTime,
        ),
      },
    });
  }

  async removeBusinessHour(tenantId: string, id: string) {
    const businessHour = await this.prisma.businessHour.findFirst({
      where: { id, tenantId },
    });

    if (!businessHour) {
      throw new NotFoundException(`Horário #${id} não encontrado`);
    }

    return this.prisma.businessHour.delete({
      where: { id },
    });
  }

  // ── Schedule Blocks ─────────────────────────────────────────────

  async createScheduleBlock(
    tenantId: string,
    createDto: CreateScheduleBlockDto,
  ) {
    return this.prisma.scheduleBlock.create({
      data: {
        ...createDto,
        tenantId,
        startAt: brDayjs(createDto.startAt).toDate(),
        endAt: brDayjs(createDto.endAt).toDate(),
      },
    });
  }

  async findAllScheduleBlocks(
    tenantId: string,
    filters?: {
      professionalId?: string;
      startDate?: string;
      endDate?: string;
    },
  ) {
    const where: any = { tenantId };

    if (filters?.professionalId) {
      where.professionalId = filters.professionalId;
    }

    if (filters?.startDate) {
      where.startAt = {
        gte: brDayjs(filters.startDate).startOf('day').toDate(),
      };
    }

    if (filters?.endDate) {
      where.endAt = { lte: brDayjs(filters.endDate).endOf('day').toDate() };
    }

    return this.prisma.scheduleBlock.findMany({
      where,
      include: { professional: true },
      orderBy: { startAt: 'asc' },
    });
  }

  async removeScheduleBlock(tenantId: string, id: string) {
    const block = await this.prisma.scheduleBlock.findFirst({
      where: { id, tenantId },
    });

    if (!block) {
      throw new NotFoundException(`Bloqueio #${id} não encontrado`);
    }

    return this.prisma.scheduleBlock.delete({
      where: { id },
    });
  }

  // ── Breaks (Intervalos Recorrentes) ──────────────────────────────

  async createBreak(tenantId: string, createDto: CreateBreakDto) {
    const { daysOfWeek, ...rest } = createDto;

    const created = [];
    for (const day of daysOfWeek) {
      const block = await this.prisma.scheduleBlock.create({
        data: {
          tenantId,
          professionalId: rest.professionalId,
          isRecurring: true,
          dayOfWeek: day,
          startTime: rest.startTime,
          endTime: rest.endTime,
          reason: rest.reason || 'Intervalo',
        },
      });
      created.push(block);
    }
    return created;
  }

  async findAllBreaks(tenantId: string, professionalId?: string) {
    return this.prisma.scheduleBlock.findMany({
      where: {
        tenantId,
        isRecurring: true,
        ...(professionalId && { professionalId }),
      },
      include: { professional: true },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    });
  }

  async removeBreak(tenantId: string, id: string) {
    const block = await this.prisma.scheduleBlock.findFirst({
      where: { id, tenantId, isRecurring: true },
    });

    if (!block) {
      throw new NotFoundException(`Intervalo #${id} não encontrado`);
    }

    return this.prisma.scheduleBlock.delete({
      where: { id },
    });
  }

  // ── Available Slots ─────────────────────────────────────────────

  async getAvailableSlots(
    tenantId: string,
    serviceId: string,
    date: string,
    professionalId?: string,
  ) {
    const service = await this.prisma.service.findFirst({
      where: { id: serviceId, tenantId },
    });

    if (!service) {
      throw new NotFoundException(`Serviço #${serviceId} não encontrado`);
    }

    const targetDate = brDayjs(date);
    const dayOfWeek = targetDate.day();

    // Buscar horários de funcionamento
    const businessHours = await this.prisma.businessHour.findMany({
      where: {
        tenantId,
        dayOfWeek,
        isOpen: true,
        ...(professionalId && { professionalId }),
      },
    });

    if (businessHours.length === 0) {
      return [];
    }

    // Buscar agendamentos do dia
    const startOfDay = targetDate.startOf('day').toDate();
    const endOfDay = targetDate.endOf('day').toDate();

    const [appointments, blocks, recurringBreaks] = await Promise.all([
      this.prisma.appointment.findMany({
        where: {
          tenantId,
          startAt: { gte: startOfDay, lte: endOfDay },
          status: { in: ['SCHEDULED', 'CONFIRMED'] },
          ...(professionalId && { professionalId }),
        },
      }),
      this.prisma.scheduleBlock.findMany({
        where: {
          tenantId,
          isRecurring: false,
          startAt: { lte: endOfDay },
          endAt: { gte: startOfDay },
          ...(professionalId && { professionalId }),
        },
      }),
      this.prisma.scheduleBlock.findMany({
        where: {
          tenantId,
          isRecurring: true,
          dayOfWeek,
          ...(professionalId && { professionalId }),
        },
      }),
    ]);

    // Gerar slots disponíveis
    const slots: { time: string; professionalId: string }[] = [];
    const slotDuration = service.durationMin;

    for (const bh of businessHours) {
      const [openHour, openMin] = bh.openTime.split(':').map(Number);
      const [closeHour, closeMin] = bh.closeTime.split(':').map(Number);

      let currentTime = targetDate
        .hour(openHour)
        .minute(openMin)
        .second(0)
        .millisecond(0);
      const closeTime = targetDate
        .hour(closeHour)
        .minute(closeMin)
        .second(0)
        .millisecond(0);

      const businessBreakStart = this.buildDateTimeFromHour(
        targetDate,
        bh.breakStartTime,
      );
      const businessBreakEnd = this.buildDateTimeFromHour(
        targetDate,
        bh.breakEndTime,
      );

      const hasValidBusinessBreak =
        businessBreakStart &&
        businessBreakEnd &&
        businessBreakEnd.isAfter(businessBreakStart);

      while (
        currentTime.add(slotDuration, 'minute').isBefore(closeTime) ||
        currentTime.add(slotDuration, 'minute').isSame(closeTime)
      ) {
        const slotEnd = currentTime.add(slotDuration, 'minute');

        // Verificar conflitos
        const hasConflict = appointments.some((appt) => {
          const apptStart = brDayjs(appt.startAt);
          const apptEnd = brDayjs(appt.endAt);
          return (
            appt.professionalId === (bh.professionalId || professionalId) &&
            currentTime.isBefore(apptEnd) &&
            slotEnd.isAfter(apptStart)
          );
        });

        const hasBlock = blocks.some((block) => {
          const blockStart = brDayjs(block.startAt);
          const blockEnd = brDayjs(block.endAt);
          return (
            block.professionalId === (bh.professionalId || professionalId) &&
            currentTime.isBefore(blockEnd) &&
            slotEnd.isAfter(blockStart)
          );
        });

        // Verificar intervalos recorrentes (breaks)
        const hasBreak = recurringBreaks.some((brk) => {
          if (!brk.startTime || !brk.endTime) return false;
          if (
            brk.professionalId &&
            brk.professionalId !== (bh.professionalId || professionalId)
          )
            return false;
          const [brkStartH, brkStartM] = brk.startTime.split(':').map(Number);
          const [brkEndH, brkEndM] = brk.endTime.split(':').map(Number);
          const breakStart = targetDate
            .hour(brkStartH)
            .minute(brkStartM)
            .second(0);
          const breakEnd = targetDate.hour(brkEndH).minute(brkEndM).second(0);
          return currentTime.isBefore(breakEnd) && slotEnd.isAfter(breakStart);
        });

        const hasBusinessHourPause =
          !!hasValidBusinessBreak &&
          currentTime.isBefore(businessBreakEnd) &&
          slotEnd.isAfter(businessBreakStart);

        if (!hasConflict && !hasBlock && !hasBreak && !hasBusinessHourPause) {
          slots.push({
            time: currentTime.toISOString(),
            professionalId: bh.professionalId || professionalId || '',
          });
        }

        currentTime = currentTime.add(30, 'minute'); // 30min intervals
      }
    }

    return slots;
  }
}
