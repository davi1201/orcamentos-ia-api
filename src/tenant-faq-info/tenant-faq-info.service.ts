import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateTenantFaqInfoDto,
  UpdateTenantFaqInfoDto,
} from './dto/tenant-faq-info.dto';

@Injectable()
export class TenantFaqInfoService {
  constructor(private prisma: PrismaService) {}

  async findQuestionSuggestionsByTenantBusinessType(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { businessTypeId: true },
    });

    if (!tenant?.businessTypeId) {
      return [];
    }

    return this.prisma.faqQuestionSuggestion.findMany({
      where: {
        businessTypeId: tenant.businessTypeId,
        isActive: true,
      },
      orderBy: [{ category: 'asc' }, { order: 'asc' }],
    });
  }

  async findAll(tenantId: string) {
    return this.prisma.tenantFaqInfo.findMany({
      where: { tenantId },
      orderBy: [{ category: 'asc' }, { order: 'asc' }],
    });
  }

  async findActiveByTenant(tenantId: string) {
    return this.prisma.tenantFaqInfo.findMany({
      where: { tenantId, isActive: true },
      orderBy: [{ category: 'asc' }, { order: 'asc' }],
    });
  }

  async findOne(tenantId: string, id: string) {
    const item = await this.prisma.tenantFaqInfo.findFirst({
      where: { id, tenantId },
    });
    if (!item) throw new NotFoundException('Informação FAQ não encontrada');
    return item;
  }

  async create(tenantId: string, dto: CreateTenantFaqInfoDto) {
    return this.prisma.tenantFaqInfo.create({
      data: { ...dto, tenantId },
    });
  }

  async update(tenantId: string, id: string, dto: UpdateTenantFaqInfoDto) {
    await this.findOne(tenantId, id);
    return this.prisma.tenantFaqInfo.update({
      where: { id },
      data: dto,
    });
  }

  async remove(tenantId: string, id: string) {
    await this.findOne(tenantId, id);
    return this.prisma.tenantFaqInfo.delete({ where: { id } });
  }
}
