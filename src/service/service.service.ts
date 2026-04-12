import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { PaginationParamsDto } from '../common/dto/pagination.dto';
import { PaginatedServiceResponseDto } from './dto/service-response.dto';
import {
  LinkServicesCategoriesDto,
  LinkServicesCategoriesResponseDto,
} from './dto/link-services-categories.dto';
import { CreateServiceVariantDto } from './dto/create-service-variant.dto';
import { UpdateServiceVariantDto } from './dto/update-service-variant.dto';
import { ReorderServiceVariantsDto } from './dto/reorder-service-variants.dto';

@Injectable()
export class ServiceService {
  constructor(private prisma: PrismaService) {}

  private mapService(service: any) {
    const categories = (service.categories || []).map((link: any) => ({
      id: link.category.id,
      name: link.category.name,
    }));

    return {
      ...service,
      categoryIds: categories.map((category: any) => category.id),
      categories,
      variants: (service.variants || []).map((variant: any) => ({
        ...variant,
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
        variants: {
          orderBy: [{ order: 'asc' }, { name: 'asc' }],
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
          variants: {
            orderBy: [{ order: 'asc' }, { name: 'asc' }],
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
        variants: {
          orderBy: [{ order: 'asc' }, { name: 'asc' }],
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
        variants: {
          orderBy: [{ order: 'asc' }, { name: 'asc' }],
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

  async listVariants(tenantId: string, serviceId: string) {
    await this.ensureServiceExists(tenantId, serviceId);

    return this.prisma.serviceVariant.findMany({
      where: { tenantId, serviceId },
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
    });
  }

  async createVariant(
    tenantId: string,
    serviceId: string,
    dto: CreateServiceVariantDto,
  ) {
    await this.ensureServiceExists(tenantId, serviceId);

    const code = this.buildVariantCode(dto.code, dto.name);
    await this.ensureVariantCodeIsAvailable(tenantId, serviceId, code);

    const maxOrder = await this.prisma.serviceVariant.aggregate({
      where: { tenantId, serviceId },
      _max: { order: true },
    });

    const resolvedOrder = dto.order ?? (maxOrder._max.order ?? -1) + 1;

    try {
      return await this.prisma.serviceVariant.create({
        data: {
          tenantId,
          serviceId,
          name: dto.name.trim(),
          code,
          description: dto.description?.trim() || null,
          priceDelta: dto.priceDelta ?? 0,
          order: resolvedOrder,
          isActive: dto.isActive ?? true,
          metadata: dto.metadata as Prisma.InputJsonValue | undefined,
        },
      });
    } catch (error) {
      if (this.isCodeConflict(error)) {
        throw new BadRequestException(
          'Já existe uma variante com este código para o serviço informado.',
        );
      }

      throw error;
    }
  }

  async updateVariant(
    tenantId: string,
    serviceId: string,
    variantId: string,
    dto: UpdateServiceVariantDto,
  ) {
    const existing = await this.findVariantOrThrow(
      tenantId,
      serviceId,
      variantId,
    );

    const nextCode =
      dto.code !== undefined
        ? this.buildVariantCode(dto.code, dto.name ?? existing.name)
        : undefined;

    if (nextCode && nextCode !== existing.code) {
      await this.ensureVariantCodeIsAvailable(
        tenantId,
        serviceId,
        nextCode,
        variantId,
      );
    }

    try {
      return await this.prisma.serviceVariant.update({
        where: { id: variantId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(nextCode ? { code: nextCode } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description?.trim() || null }
            : {}),
          ...(dto.priceDelta !== undefined
            ? { priceDelta: dto.priceDelta }
            : {}),
          ...(dto.order !== undefined ? { order: dto.order } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.metadata !== undefined
            ? { metadata: dto.metadata as Prisma.InputJsonValue }
            : {}),
        },
      });
    } catch (error) {
      if (this.isCodeConflict(error)) {
        throw new BadRequestException(
          'Já existe uma variante com este código para o serviço informado.',
        );
      }

      throw error;
    }
  }

  async removeVariant(tenantId: string, serviceId: string, variantId: string) {
    await this.findVariantOrThrow(tenantId, serviceId, variantId);

    await this.prisma.serviceVariant.delete({
      where: { id: variantId },
    });

    return { success: true as const };
  }

  async reorderVariants(
    tenantId: string,
    serviceId: string,
    dto: ReorderServiceVariantsDto,
  ) {
    await this.ensureServiceExists(tenantId, serviceId);

    const uniqueIds = Array.from(new Set(dto.variantIds));
    if (uniqueIds.length !== dto.variantIds.length) {
      throw new BadRequestException(
        'A lista de variantes para reordenação não pode conter duplicados.',
      );
    }

    const variants = await this.prisma.serviceVariant.findMany({
      where: { tenantId, serviceId },
      select: { id: true },
    });

    if (variants.length === 0) {
      throw new NotFoundException(
        'Nenhuma variante cadastrada para o serviço informado.',
      );
    }

    const existingIds = variants.map((variant) => variant.id);
    const missingIds = existingIds.filter((id) => !uniqueIds.includes(id));
    const unknownIds = uniqueIds.filter((id) => !existingIds.includes(id));

    if (missingIds.length > 0 || unknownIds.length > 0) {
      throw new BadRequestException(
        'A reordenação deve incluir exatamente todas as variantes atuais do serviço.',
      );
    }

    await this.prisma.$transaction(
      uniqueIds.map((id, index) =>
        this.prisma.serviceVariant.update({
          where: { id },
          data: { order: index },
        }),
      ),
    );

    return this.listVariants(tenantId, serviceId);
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

  private async ensureServiceExists(
    tenantId: string,
    serviceId: string,
  ): Promise<void> {
    const service = await this.prisma.service.findFirst({
      where: {
        id: serviceId,
        tenantId,
        deletedAt: null,
      },
      select: { id: true },
    });

    if (!service) {
      throw new NotFoundException(`Serviço #${serviceId} não encontrado`);
    }
  }

  private async findVariantOrThrow(
    tenantId: string,
    serviceId: string,
    variantId: string,
  ) {
    const variant = await this.prisma.serviceVariant.findFirst({
      where: {
        id: variantId,
        tenantId,
        serviceId,
      },
      select: {
        id: true,
        code: true,
        name: true,
      },
    });

    if (!variant) {
      throw new NotFoundException(
        `Variante #${variantId} não encontrada para o serviço informado`,
      );
    }

    return variant;
  }

  private buildVariantCode(
    inputCode: string | undefined,
    fallbackName: string,
  ) {
    const rawCode = (inputCode ?? fallbackName).trim();

    const normalizedCode = rawCode
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60);

    if (!normalizedCode) {
      throw new BadRequestException('Código da variante inválido.');
    }

    return normalizedCode;
  }

  private async ensureVariantCodeIsAvailable(
    tenantId: string,
    serviceId: string,
    code: string,
    ignoreVariantId?: string,
  ): Promise<void> {
    const existing = await this.prisma.serviceVariant.findFirst({
      where: {
        tenantId,
        serviceId,
        code,
        ...(ignoreVariantId ? { id: { not: ignoreVariantId } } : {}),
      },
      select: { id: true },
    });

    if (existing) {
      throw new BadRequestException(
        'Já existe uma variante com este código para o serviço informado.',
      );
    }
  }

  private isCodeConflict(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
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
