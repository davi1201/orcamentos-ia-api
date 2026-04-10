import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { PaginationParamsDto } from '../common/dto/pagination.dto';
import { PaginatedServiceResponseDto } from './dto/service-response.dto';
import {
  LinkServicesCategoriesDto,
  LinkServicesCategoriesResponseDto,
} from './dto/link-services-categories.dto';

@Injectable()
export class ServiceService {
  constructor(private prisma: PrismaService) {}

  private mapService(service: any) {
    return {
      ...service,
      categories: (service.categories || []).map((link: any) => ({
        id: link.category.id,
        name: link.category.name,
      })),
    };
  }

  async create(tenantId: string, createDto: CreateServiceDto) {
    const { professionalIds, categoryIds, ...data } = createDto;
    const uniqueProfessionalIds = Array.from(new Set(professionalIds || []));
    const resolvedCategoryIds = this.resolveCategoryIds(categoryIds);

    if (uniqueProfessionalIds.length > 0) {
      const validProfessionalsCount = await this.prisma.professional.count({
        where: {
          tenantId,
          id: { in: uniqueProfessionalIds },
          deletedAt: null,
        },
      });

      if (validProfessionalsCount !== uniqueProfessionalIds.length) {
        throw new BadRequestException(
          'Um ou mais profissionais informados são inválidos para este tenant.',
        );
      }
    }

    await this.validateCategoryIds(tenantId, resolvedCategoryIds);

    const created = await this.prisma.service.create({
      data: {
        ...data,
        tenantId,
        ...(uniqueProfessionalIds.length > 0 && {
          professionals: {
            create: uniqueProfessionalIds.map((professionalId) => ({
              professionalId,
            })),
          },
        }),
        ...(resolvedCategoryIds.length > 0 && {
          categories: {
            create: resolvedCategoryIds.map((resolvedCategoryId) => ({
              categoryId: resolvedCategoryId,
            })),
          },
        }),
      },
      include: {
        professionals: { include: { professional: true } },
        categories: {
          include: {
            category: { select: { id: true, name: true } },
          },
        },
      },
    });

    return this.mapService(created);
  }

  async findAll(
    tenantId: string,
    filters?: PaginationParamsDto,
  ): Promise<PaginatedServiceResponseDto> {
    const page = filters?.page || 1;
    const limit = filters?.limit || 10;
    const skip = (page - 1) * limit;

    const where = { tenantId, deletedAt: null };

    const [data, total] = await Promise.all([
      this.prisma.service.findMany({
        where,
        include: {
          professionals: { include: { professional: true } },
          categories: {
            include: {
              category: { select: { id: true, name: true } },
            },
          },
          _count: { select: { appointments: true } },
        },
        orderBy: { name: 'asc' },
        skip,
        take: limit,
      }),
      this.prisma.service.count({ where }),
    ]);

    return {
      data: data.map((service) => this.mapService(service)) as any,
      meta: {
        total,
        page,
        lastPage: Math.ceil(total / limit),
      },
    };
  }

  async findOne(tenantId: string, id: string) {
    const service = await this.prisma.service.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: {
        professionals: { include: { professional: true } },
        categories: {
          include: {
            category: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!service) {
      throw new NotFoundException(`Serviço #${id} não encontrado`);
    }

    return this.mapService(service);
  }

  async update(tenantId: string, id: string, updateDto: UpdateServiceDto) {
    await this.findOne(tenantId, id);

    const { professionalIds, categoryIds, ...data } = updateDto as any;

    const shouldUpdateProfessionals = professionalIds !== undefined;
    const shouldUpdateCategories = categoryIds !== undefined;

    let uniqueProfessionalIds: string[] = [];
    if (shouldUpdateProfessionals) {
      uniqueProfessionalIds = Array.from(new Set(professionalIds || []));
      if (uniqueProfessionalIds.length === 0) {
        throw new BadRequestException(
          'O serviço deve permanecer com pelo menos um profissional vinculado.',
        );
      }

      const validProfessionalsCount = await this.prisma.professional.count({
        where: {
          tenantId,
          id: { in: uniqueProfessionalIds },
          deletedAt: null,
        },
      });

      if (validProfessionalsCount !== uniqueProfessionalIds.length) {
        throw new BadRequestException(
          'Um ou mais profissionais informados são inválidos para este tenant.',
        );
      }
    }

    const resolvedCategoryIds = shouldUpdateCategories
      ? this.resolveCategoryIds(categoryIds)
      : [];

    if (shouldUpdateCategories) {
      await this.validateCategoryIds(tenantId, resolvedCategoryIds);
    }

    const updated = await this.prisma.service.update({
      where: { id },
      data: {
        ...data,
        ...(shouldUpdateProfessionals && {
          professionals: {
            deleteMany: {},
            create: uniqueProfessionalIds.map((professionalId) => ({
              professionalId,
            })),
          },
        }),
        ...(shouldUpdateCategories && {
          categories: {
            deleteMany: {},
            create: resolvedCategoryIds.map((resolvedCategoryId) => ({
              categoryId: resolvedCategoryId,
            })),
          },
        }),
      },
      include: {
        professionals: { include: { professional: true } },
        categories: {
          include: {
            category: { select: { id: true, name: true } },
          },
        },
      },
    });

    return this.mapService(updated);
  }

  async remove(tenantId: string, id: string) {
    await this.findOne(tenantId, id);

    // No soft delete, decidimos se removemos as relações com profissionais ou não.
    // Geralmente mantemos as relações mas o serviço não aparece mais nas buscas.
    // Se quiser remover as relações:
    // await this.prisma.professionalService.deleteMany({ where: { serviceId: id } });

    return this.prisma.service.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });
  }

  async linkServicesToCategories(
    tenantId: string,
    dto: LinkServicesCategoriesDto,
  ): Promise<LinkServicesCategoriesResponseDto> {
    const deduplicatedLinks = Array.from(
      new Map(
        dto.links.map((link) => [
          `${link.serviceId}:${link.categoryId}`,
          {
            serviceId: link.serviceId,
            categoryId: link.categoryId,
          },
        ]),
      ).values(),
    );

    if (deduplicatedLinks.length === 0) {
      throw new BadRequestException(
        'Informe ao menos um vínculo válido entre serviço e categoria.',
      );
    }

    const serviceIds = Array.from(
      new Set(deduplicatedLinks.map((link) => link.serviceId)),
    );
    const categoryIds = Array.from(
      new Set(deduplicatedLinks.map((link) => link.categoryId)),
    );

    const validServicesCount = await this.prisma.service.count({
      where: {
        tenantId,
        deletedAt: null,
        id: { in: serviceIds },
      },
    });

    if (validServicesCount !== serviceIds.length) {
      throw new BadRequestException(
        'Um ou mais serviços informados são inválidos para este tenant.',
      );
    }

    await this.validateCategoryIds(tenantId, categoryIds);

    let deletedCount = 0;
    if (dto.replaceExisting) {
      const deleted = await this.prisma.serviceCategoryService.deleteMany({
        where: { serviceId: { in: serviceIds } },
      });
      deletedCount = deleted.count;
    }

    const created = await this.prisma.serviceCategoryService.createMany({
      data: deduplicatedLinks,
      skipDuplicates: true,
    });

    const insertedCount = created.count;
    const skippedCount = Math.max(deduplicatedLinks.length - insertedCount, 0);

    return {
      requestedCount: dto.links.length,
      processedCount: deduplicatedLinks.length,
      insertedCount,
      skippedCount,
      deletedCount,
    };
  }

  private resolveCategoryIds(categoryIds?: string[]): string[] {
    return Array.from(new Set((categoryIds || []).filter(Boolean)));
  }

  private async validateCategoryIds(
    tenantId: string,
    categoryIds: string[],
  ): Promise<void> {
    if (categoryIds.length === 0) return;

    const validCount = await this.prisma.serviceCategory.count({
      where: {
        tenantId,
        id: { in: categoryIds },
      },
    });

    if (validCount !== categoryIds.length) {
      throw new BadRequestException(
        'Uma ou mais categorias informadas são inválidas para este tenant.',
      );
    }
  }
}
