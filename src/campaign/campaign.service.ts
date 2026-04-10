import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { UpdateCampaignDto } from './dto/update-campaign.dto';
import { brDayjs } from '../common/utils/date';

@Injectable()
export class CampaignService {
  constructor(private prisma: PrismaService) {}

  async create(tenantId: string, createDto: CreateCampaignDto) {
    return this.prisma.campaign.create({
      data: {
        ...createDto,
        tenantId,
        scheduledAt: createDto.scheduledAt
          ? brDayjs(createDto.scheduledAt).toDate()
          : undefined,
      },
    });
  }

  async findAll(tenantId: string, status?: string) {
    return this.prisma.campaign.findMany({
      where: {
        tenantId,
        ...(status && { status: status as any }),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(tenantId: string, id: string) {
    const campaign = await this.prisma.campaign.findFirst({
      where: { id, tenantId },
    });

    if (!campaign) {
      throw new NotFoundException(`Campanha #${id} não encontrada`);
    }

    return campaign;
  }

  async update(tenantId: string, id: string, updateDto: UpdateCampaignDto) {
    await this.findOne(tenantId, id);

    return this.prisma.campaign.update({
      where: { id },
      data: {
        ...updateDto,
        scheduledAt: updateDto.scheduledAt
          ? brDayjs(updateDto.scheduledAt).toDate()
          : undefined,
      },
    });
  }

  async schedule(tenantId: string, id: string, scheduledAt: string) {
    await this.findOne(tenantId, id);

    return this.prisma.campaign.update({
      where: { id },
      data: {
        status: 'SCHEDULED',
        scheduledAt: brDayjs(scheduledAt).toDate(),
      },
    });
  }

  async cancel(tenantId: string, id: string) {
    await this.findOne(tenantId, id);

    return this.prisma.campaign.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });
  }

  async remove(tenantId: string, id: string) {
    await this.findOne(tenantId, id);

    return this.prisma.campaign.delete({
      where: { id },
    });
  }

  async getTargetCount(
    tenantId: string,
    segmentType: string,
    segmentTag?: string,
  ) {
    const where: any = { tenantId, optOut: false };

    switch (segmentType) {
      case 'all':
        break;
      case 'inactive_30d':
        const thirtyDaysAgo = brDayjs().subtract(30, 'day').toDate();
        where.lastVisitAt = { lt: thirtyDaysAgo };
        break;
      case 'birthday_month':
        const currentMonth = brDayjs().month() + 1;
        where.birthDate = { not: null };
        break;
      case 'tag':
        if (segmentTag) {
          where.tags = { has: segmentTag };
        }
        break;
    }

    return this.prisma.client.count({ where });
  }
}
