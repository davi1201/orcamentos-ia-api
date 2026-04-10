import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateCommissionConfigDto,
  UpdateCommissionConfigDto,
  CreateServiceOverrideDto,
} from './dto/commission.dto';

@Injectable()
export class CommissionService {
  private readonly logger = new Logger(CommissionService.name);

  constructor(private prisma: PrismaService) {}

  // ── Config CRUD ──────────────────────────────────────────────────

  async createConfig(tenantId: string, dto: CreateCommissionConfigDto) {
    return this.prisma.commissionConfig.create({
      data: {
        tenantId,
        professionalId: dto.professionalId,
        model: dto.model,
        defaultPercent: dto.defaultPercent,
      },
      include: {
        professional: true,
        overrides: { include: { service: true } },
      },
    });
  }

  async findAllConfigs(tenantId: string) {
    return this.prisma.commissionConfig.findMany({
      where: { tenantId },
      include: {
        professional: true,
        overrides: { include: { service: true } },
      },
    });
  }

  async findConfigByProfessional(tenantId: string, professionalId: string) {
    return this.prisma.commissionConfig.findFirst({
      where: { tenantId, professionalId },
      include: {
        professional: true,
        overrides: { include: { service: true } },
      },
    });
  }

  async updateConfig(
    tenantId: string,
    id: string,
    dto: UpdateCommissionConfigDto,
  ) {
    const config = await this.prisma.commissionConfig.findFirst({
      where: { id, tenantId },
    });
    if (!config)
      throw new NotFoundException('Configuração de comissão não encontrada');

    return this.prisma.commissionConfig.update({
      where: { id },
      data: dto,
      include: {
        professional: true,
        overrides: { include: { service: true } },
      },
    });
  }

  async deleteConfig(tenantId: string, id: string) {
    const config = await this.prisma.commissionConfig.findFirst({
      where: { id, tenantId },
    });
    if (!config)
      throw new NotFoundException('Configuração de comissão não encontrada');

    return this.prisma.commissionConfig.delete({ where: { id } });
  }

  // ── Service Overrides ────────────────────────────────────────────

  async addServiceOverride(
    tenantId: string,
    configId: string,
    dto: CreateServiceOverrideDto,
  ) {
    const config = await this.prisma.commissionConfig.findFirst({
      where: { id: configId, tenantId },
    });
    if (!config)
      throw new NotFoundException('Configuração de comissão não encontrada');

    return this.prisma.commissionServiceOverride.upsert({
      where: {
        commissionConfigId_serviceId: {
          commissionConfigId: configId,
          serviceId: dto.serviceId,
        },
      },
      create: {
        commissionConfigId: configId,
        serviceId: dto.serviceId,
        percent: dto.percent,
      },
      update: { percent: dto.percent },
      include: { service: true },
    });
  }

  async removeServiceOverride(
    tenantId: string,
    configId: string,
    serviceId: string,
  ) {
    const config = await this.prisma.commissionConfig.findFirst({
      where: { id: configId, tenantId },
    });
    if (!config)
      throw new NotFoundException('Configuração de comissão não encontrada');

    return this.prisma.commissionServiceOverride.delete({
      where: {
        commissionConfigId_serviceId: {
          commissionConfigId: configId,
          serviceId,
        },
      },
    });
  }

  // ── Commission Calculation (chamado no appointment.complete()) ──

  async calculateAndCreateRecords(
    tenantId: string,
    appointmentId: string,
    professionalId: string,
    services: { serviceId: string; price: number }[],
    source: 'APPOINTMENT' | 'PACKAGE' | 'SUBSCRIPTION',
  ) {
    const config = await this.prisma.commissionConfig.findFirst({
      where: { tenantId, professionalId },
      include: { overrides: true },
    });

    if (!config) {
      this.logger.debug(
        `Sem config de comissão para profissional ${professionalId}`,
      );
      return [];
    }

    const records = [];

    for (const svc of services) {
      let percent: number;

      if (config.model === 'PER_SERVICE' || config.model === 'HYBRID') {
        const override = config.overrides.find(
          (o) => o.serviceId === svc.serviceId,
        );
        if (override) {
          percent = Number(override.percent);
        } else if (config.model === 'HYBRID' && config.defaultPercent) {
          percent = Number(config.defaultPercent);
        } else if (config.model === 'PER_SERVICE') {
          // PER_SERVICE sem override = sem comissão para este serviço
          continue;
        } else {
          continue;
        }
      } else {
        // FIXED_PERCENT
        if (!config.defaultPercent) continue;
        percent = Number(config.defaultPercent);
      }

      const commissionAmount = (svc.price * percent) / 100;

      const record = await this.prisma.commissionRecord.create({
        data: {
          tenantId,
          professionalId,
          appointmentId,
          serviceId: svc.serviceId,
          source,
          grossAmount: svc.price,
          commissionPercent: percent,
          commissionAmount,
          status: 'PENDING',
        },
      });
      records.push(record);
    }

    return records;
  }

  // ── Records Listing ──────────────────────────────────────────────

  async findRecords(
    tenantId: string,
    filters?: {
      professionalId?: string;
      status?: string;
      startDate?: string;
      endDate?: string;
    },
  ) {
    const where: any = { tenantId };

    if (filters?.professionalId) where.professionalId = filters.professionalId;
    if (filters?.status) where.status = filters.status;
    if (filters?.startDate || filters?.endDate) {
      where.createdAt = {};
      if (filters.startDate) where.createdAt.gte = new Date(filters.startDate);
      if (filters.endDate) where.createdAt.lte = new Date(filters.endDate);
    }

    return this.prisma.commissionRecord.findMany({
      where,
      include: {
        professional: { select: { id: true, name: true } },
        appointment: { select: { id: true, code: true, startAt: true } },
        service: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getSummary(tenantId: string, professionalId?: string) {
    const where: any = { tenantId };
    if (professionalId) where.professionalId = professionalId;

    const [pending, approved, paid] = await Promise.all([
      this.prisma.commissionRecord.aggregate({
        where: { ...where, status: 'PENDING' },
        _sum: { commissionAmount: true },
        _count: true,
      }),
      this.prisma.commissionRecord.aggregate({
        where: { ...where, status: 'APPROVED' },
        _sum: { commissionAmount: true },
        _count: true,
      }),
      this.prisma.commissionRecord.aggregate({
        where: { ...where, status: 'PAID' },
        _sum: { commissionAmount: true },
        _count: true,
      }),
    ]);

    return {
      pending: {
        total: Number(pending._sum.commissionAmount || 0),
        count: pending._count,
      },
      approved: {
        total: Number(approved._sum.commissionAmount || 0),
        count: approved._count,
      },
      paid: {
        total: Number(paid._sum.commissionAmount || 0),
        count: paid._count,
      },
    };
  }

  async batchApprove(tenantId: string, recordIds: string[]) {
    return this.prisma.commissionRecord.updateMany({
      where: { id: { in: recordIds }, tenantId, status: 'PENDING' },
      data: { status: 'APPROVED' },
    });
  }

  async batchPay(tenantId: string, recordIds: string[]) {
    return this.prisma.commissionRecord.updateMany({
      where: { id: { in: recordIds }, tenantId, status: 'APPROVED' },
      data: { status: 'PAID', paidAt: new Date() },
    });
  }
}
