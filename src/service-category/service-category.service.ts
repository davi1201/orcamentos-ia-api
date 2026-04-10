import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateServiceCategoryDto } from './dto/create-service-category.dto';
import { UpdateServiceCategoryDto } from './dto/update-service-category.dto';

@Injectable()
export class ServiceCategoryService {
  constructor(private prisma: PrismaService) {}

  private readonly serviceSelection = {
    id: true,
    name: true,
    price: true,
    durationMin: true,
    description: true,
  };

  private mapCategory(category: any) {
    return {
      ...category,
      services: (category.services || []).map((link: any) => link.service),
    };
  }

  async create(tenantId: string, dto: CreateServiceCategoryDto) {
    const created = await this.prisma.serviceCategory.create({
      data: { tenantId, ...dto },
      include: {
        services: {
          where: { service: { isActive: true, deletedAt: null } },
          include: { service: { select: this.serviceSelection } },
        },
      },
    });

    return this.mapCategory(created);
  }

  async findAll(tenantId: string) {
    const categories = await this.prisma.serviceCategory.findMany({
      where: { tenantId },
      orderBy: { order: 'asc' },
      include: {
        services: {
          where: { service: { isActive: true, deletedAt: null } },
          include: { service: { select: this.serviceSelection } },
          orderBy: { service: { name: 'asc' } },
        },
      },
    });

    return categories.map((category) => this.mapCategory(category));
  }

  async findOne(tenantId: string, id: string) {
    const category = await this.prisma.serviceCategory.findFirst({
      where: { id, tenantId },
      include: {
        services: {
          where: { service: { isActive: true, deletedAt: null } },
          include: { service: { select: this.serviceSelection } },
          orderBy: { service: { name: 'asc' } },
        },
      },
    });
    if (!category) throw new NotFoundException('Categoria não encontrada');
    return this.mapCategory(category);
  }

  async update(tenantId: string, id: string, dto: UpdateServiceCategoryDto) {
    await this.findOne(tenantId, id);
    const updated = await this.prisma.serviceCategory.update({
      where: { id },
      data: dto,
      include: {
        services: {
          where: { service: { isActive: true, deletedAt: null } },
          include: { service: { select: this.serviceSelection } },
          orderBy: { service: { name: 'asc' } },
        },
      },
    });

    return this.mapCategory(updated);
  }

  async remove(tenantId: string, id: string) {
    await this.findOne(tenantId, id);
    // Remove vínculos da categoria com serviços antes de excluir a categoria
    await this.prisma.serviceCategoryService.deleteMany({
      where: { categoryId: id },
    });
    return this.prisma.serviceCategory.delete({ where: { id } });
  }
}
