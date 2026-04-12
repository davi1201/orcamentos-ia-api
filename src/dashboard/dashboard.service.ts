import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { brDayjs } from '../common/utils/date';

@Injectable()
export class DashboardService {
  constructor(private prisma: PrismaService) {}

  async getStats(
    tenantId: string,
    period: 'day' | 'month' = 'day',
    dateStr?: string,
  ) {
    const targetDate = dateStr ? brDayjs(dateStr) : brDayjs();

    // Intervalos de tempo
    const startOfDay = targetDate.startOf('day').toDate();
    const endOfDay = targetDate.endOf('day').toDate();

    const startOfPeriod =
      period === 'month' ? targetDate.startOf('month').toDate() : startOfDay;
    const endOfPeriod =
      period === 'month' ? targetDate.endOf('month').toDate() : endOfDay;

    const [
      totalAppointmentsDay,
      totalClients,
      revenue,
      todayAppointments,
      topServices,
      professionalsStats,
    ] = await Promise.all([
      // 1. Total de agendamentos para o dia (ativos)
      this.prisma.appointment.count({
        where: {
          tenantId,
          startAt: { gte: startOfDay, lte: endOfDay },
          status: { in: ['SCHEDULED', 'CONFIRMED', 'COMPLETED'] },
        },
      }),

      // 2. Total de clientes (base total)
      this.prisma.client.count({
        where: { tenantId },
      }),

      // 3. Receita do período (baseado em pagamentos confirmados)
      this.prisma.payment.aggregate({
        where: {
          tenantId,
          status: 'PAID',
          paidAt: { gte: startOfPeriod, lte: endOfPeriod },
        },
        _sum: { amount: true },
      }),

      // 4. Lista de atendimentos do dia (resumo)
      this.prisma.appointment.findMany({
        where: {
          tenantId,
          startAt: { gte: startOfDay, lte: endOfDay },
          status: { not: 'ARCHIVED' },
        },
        include: {
          client: true,
          professional: true,
          services: { include: { service: true } },
        },
        orderBy: { startAt: 'asc' },
      }),

      // 5. Top 5 serviços (baseado em agendamentos concluídos ou ativos do mês)
      this.prisma.appointmentService.groupBy({
        by: ['serviceId'],
        where: {
          appointment: {
            tenantId,
            status: { in: ['CONFIRMED', 'COMPLETED'] },
            startAt: {
              gte: targetDate.startOf('month').toDate(),
              lte: targetDate.endOf('month').toDate(),
            },
          },
        },
        _count: { serviceId: true },
        orderBy: { _count: { serviceId: 'desc' } },
        take: 5,
      }),

      // 6. Atendimentos por profissional
      this.prisma.appointment.groupBy({
        by: ['professionalId'],
        where: {
          tenantId,
          status: { in: ['CONFIRMED', 'COMPLETED'] },
          startAt: { gte: startOfDay, lte: endOfDay },
        },
        _count: { id: true },
      }),
    ]);

    // Buscar nomes dos serviços para o Top 5
    const topServicesDetails = await Promise.all(
      topServices.map(async (item) => {
        const service = await this.prisma.service.findUnique({
          where: { id: item.serviceId },
        });
        return {
          name: service?.name,
          count: item._count.serviceId,
        };
      }),
    );

    // Buscar nomes dos profissionais para o gráfico
    const professionalsDetails = await Promise.all(
      professionalsStats.map(async (item) => {
        if (!item.professionalId) {
          return {
            name: 'Sem profissional',
            count: item._count.id,
          };
        }

        const prof = await this.prisma.professional.findUnique({
          where: { id: item.professionalId },
        });
        return {
          name: prof?.name ?? 'Sem profissional',
          count: item._count.id,
        };
      }),
    );

    return {
      period,
      totalAppointmentsDay,
      totalClients,
      revenue: Number(revenue._sum.amount || 0),
      todayAppointments: todayAppointments.map((a) => ({
        id: a.id,
        time: brDayjs(a.startAt).format('HH:mm'),
        client: a.client.name,
        professional: a.professional?.name ?? 'Sem profissional',
        services: a.services.map((s) => s.service.name).join(', '),
        status: a.status,
      })),
      topServices: topServicesDetails,
      professionalsPerformance: professionalsDetails,
    };
  }
}
