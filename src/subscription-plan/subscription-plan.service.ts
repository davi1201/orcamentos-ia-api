import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateSubscriptionPlanDto,
  UpdateSubscriptionPlanDto,
} from './dto/subscription-plan.dto';

@Injectable()
export class SubscriptionPlanService {
  private readonly logger = new Logger(SubscriptionPlanService.name);

  constructor(private prisma: PrismaService) {}

  async create(tenantId: string, dto: CreateSubscriptionPlanDto) {
    const { items, ...planData } = dto;

    return this.prisma.subscriptionPlan.create({
      data: {
        tenantId,
        ...planData,
        items: {
          create: items.map((item) => ({
            serviceId: item.serviceId,
            sessionsPerMonth: item.sessionsPerMonth,
          })),
        },
      },
      include: { items: { include: { service: true } } },
    });
  }

  async findAll(tenantId: string, activeOnly = false) {
    return this.prisma.subscriptionPlan.findMany({
      where: {
        tenantId,
        ...(activeOnly && { isActive: true }),
      },
      include: {
        items: { include: { service: true } },
        _count: { select: { subscriptions: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(tenantId: string, id: string) {
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { id, tenantId },
      include: {
        items: { include: { service: true } },
        subscriptions: {
          include: { client: true },
          where: { status: { in: ['ACTIVE', 'PENDING'] } },
        },
      },
    });

    if (!plan)
      throw new NotFoundException('Plano de assinatura não encontrado');
    return plan;
  }

  async update(tenantId: string, id: string, dto: UpdateSubscriptionPlanDto) {
    await this.findOne(tenantId, id);

    return this.prisma.subscriptionPlan.update({
      where: { id },
      data: dto,
      include: { items: { include: { service: true } } },
    });
  }

  async remove(tenantId: string, id: string) {
    await this.findOne(tenantId, id);

    // Soft-deactivate instead of delete if there are active subscriptions
    const activeSubs = await this.prisma.clientSubscription.count({
      where: { planId: id, status: { in: ['ACTIVE', 'PENDING'] } },
    });

    if (activeSubs > 0) {
      return this.prisma.subscriptionPlan.update({
        where: { id },
        data: { isActive: false },
      });
    }

    return this.prisma.subscriptionPlan.delete({ where: { id } });
  }
}
