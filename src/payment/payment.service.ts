import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { UpdatePaymentDto } from './dto/update-payment.dto';
import { brDayjs } from '../common/utils/date';
import { AsaasService } from './asaas.service';
import {
  GetPaymentsFilterDto,
  PaymentFilterType,
} from './dto/payment-filters.dto';
import { PaginatedPaymentResponseDto } from './dto/payment-response.dto';

@Injectable()
export class PaymentService {
  constructor(
    private prisma: PrismaService,
    private asaasService: AsaasService,
  ) {}

  async getFinanceBalance(tenantId: string) {
    // 1. Buscar dados reais diretamente da API do Asaas para garantir consistência total
    const asaasSummary = await this.asaasService.getFinanceSummary();

    return {
      availableBalance: asaasSummary.availableBalance,
      pendingBalance: asaasSummary.pendingBalance,
      totalBalance: asaasSummary.availableBalance + asaasSummary.pendingBalance,
    };
  }

  async create(tenantId: string, createDto: CreatePaymentDto) {
    return this.prisma.payment.create({
      data: {
        ...createDto,
        tenantId,
        paidAt: createDto.paidAt
          ? brDayjs(createDto.paidAt).toDate()
          : undefined,
      },
      include: {
        appointment: {
          include: { client: true, services: { include: { service: true } } },
        },
        clientPackage: {
          include: { client: true, package: true },
        },
      },
    });
  }

  async findAll(
    tenantId: string,
    filters?: GetPaymentsFilterDto,
  ): Promise<PaginatedPaymentResponseDto> {
    const where: any = { tenantId };

    if (filters?.status) {
      where.status = filters.status;
    }

    if (filters?.methodId) {
      where.methodId = filters.methodId;
    }

    if (filters?.type) {
      if (filters.type === PaymentFilterType.APPOINTMENT) {
        where.appointmentId = { not: null };
      } else if (filters.type === PaymentFilterType.PACKAGE) {
        where.clientPackageId = { not: null };
      } else if (filters.type === PaymentFilterType.SUBSCRIPTION) {
        where.clientSubscriptionId = { not: null };
      } else if (filters.type === PaymentFilterType.QUOTE) {
        where.quoteDraftId = { not: null };
      }
    }

    if (filters?.startDate || filters?.endDate) {
      where.createdAt = {};
      if (filters?.startDate) {
        where.createdAt.gte = brDayjs(filters.startDate)
          .startOf('day')
          .toDate();
      }
      if (filters?.endDate) {
        where.createdAt.lte = brDayjs(filters.endDate).endOf('day').toDate();
      }
    }

    const page = filters?.page || 1;
    const limit = filters?.limit || 10;
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        include: {
          paymentMethod: true,
          appointment: {
            include: {
              client: true,
              services: { include: { service: true } },
              professional: true,
            },
          },
          clientPackage: {
            include: { client: true, package: true },
          },
          clientSubscription: {
            include: {
              client: true,
              plan: true,
            },
          },
          quoteDraft: {
            include: {
              client: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.payment.count({ where }),
    ]);

    return {
      data: data as any,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async findOne(tenantId: string, id: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id, tenantId },
      include: {
        paymentMethod: true,
        appointment: {
          include: {
            client: true,
            services: { include: { service: true } },
            professional: true,
          },
        },
        clientPackage: {
          include: { client: true, package: true },
        },
        clientSubscription: {
          include: {
            client: true,
            plan: true,
          },
        },
        quoteDraft: {
          include: {
            client: true,
          },
        },
      },
    });

    if (!payment) {
      throw new NotFoundException(`Pagamento #${id} não encontrado`);
    }

    return payment;
  }

  async update(tenantId: string, id: string, updateDto: UpdatePaymentDto) {
    await this.findOne(tenantId, id);

    return this.prisma.payment.update({
      where: { id },
      data: {
        ...updateDto,
        paidAt: updateDto.paidAt
          ? brDayjs(updateDto.paidAt).toDate()
          : undefined,
      },
    });
  }

  async markAsPaid(tenantId: string, id: string) {
    await this.findOne(tenantId, id);

    const payment = await this.prisma.payment.update({
      where: { id },
      data: {
        status: 'PAID',
        paidAt: brDayjs().toDate(),
      },
      include: { appointment: true, clientPackage: true },
    });

    // Atualizar status do agendamento
    if (payment.appointmentId) {
      await this.prisma.appointment.update({
        where: { id: payment.appointmentId },
        data: { paymentStatus: 'PAID' },
      });
    }

    // Atualizar status do pacote se for um pagamento de pacote
    if (payment.clientPackageId) {
      await this.prisma.clientPackage.update({
        where: { id: payment.clientPackageId },
        data: { status: 'ACTIVE' },
      });
    }

    return payment;
  }

  async refund(tenantId: string, id: string) {
    await this.findOne(tenantId, id);

    const payment = await this.prisma.payment.update({
      where: { id },
      data: { status: 'REFUNDED' },
      include: { appointment: true },
    });

    if (payment.appointmentId) {
      await this.prisma.appointment.update({
        where: { id: payment.appointmentId },
        data: { paymentStatus: 'REFUNDED' },
      });
    }

    return payment;
  }

  async remove(tenantId: string, id: string) {
    await this.findOne(tenantId, id);

    return this.prisma.payment.delete({
      where: { id },
    });
  }

  async getSummary(
    tenantId: string,
    startDate: string,
    endDate: string,
  ): Promise<any> {
    const payments = await this.prisma.payment.findMany({
      where: {
        tenantId,
        paidAt: {
          gte: brDayjs(startDate).startOf('day').toDate(),
          lte: brDayjs(endDate).endOf('day').toDate(),
        },
      },
    });

    const paidPayments = payments.filter((p) => p.status === 'PAID');
    const pendingPayments = payments.filter((p) => p.status === 'PENDING');

    const totalAmount = paidPayments.reduce(
      (sum, p) => sum + Number(p.amount),
      0,
    );
    const totalNetAmount = paidPayments.reduce(
      (sum, p) => sum + Number(p.netAmount || p.amount),
      0,
    );

    return {
      totalAmount,
      totalNetAmount,
      count: payments.length,
      paidCount: paidPayments.length,
      pendingCount: pendingPayments.length,
    };
  }
}
