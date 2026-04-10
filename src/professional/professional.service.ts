import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateProfessionalDto } from './dto/create-professional.dto';
import { UpdateProfessionalDto } from './dto/update-professional.dto';
import { PaginationParamsDto } from '../common/dto/pagination.dto';
import { PaginatedProfessionalResponseDto } from './dto/professional-response.dto';

@Injectable()
export class ProfessionalService {
  constructor(private prisma: PrismaService) {}

  async create(
    tenantId: string,
    createDto: CreateProfessionalDto,
  ): Promise<any> {
    const { serviceIds, commissionPercent, ...data } = createDto;
    const uniqueServiceIds = Array.from(new Set(serviceIds || []));

    if (uniqueServiceIds.length === 0) {
      throw new BadRequestException(
        'É obrigatório relacionar pelo menos um serviço ao criar profissional.',
      );
    }

    const validServicesCount = await this.prisma.service.count({
      where: {
        tenantId,
        id: { in: uniqueServiceIds },
        deletedAt: null,
      },
    });

    if (validServicesCount !== uniqueServiceIds.length) {
      throw new BadRequestException(
        'Um ou mais serviços informados são inválidos para este tenant.',
      );
    }

    const professional = await this.prisma.professional.create({
      data: {
        ...data,
        tenantId,
        services: uniqueServiceIds
          ? {
              create: uniqueServiceIds.map((serviceId) => ({
                serviceId,
              })),
            }
          : undefined,
      },
      include: {
        services: { include: { service: true } },
        commissionConfig: true,
      },
    });

    if (commissionPercent !== undefined) {
      await this.prisma.commissionConfig.upsert({
        where: { professionalId: professional.id },
        create: {
          tenantId,
          professionalId: professional.id,
          model: 'FIXED_PERCENT',
          defaultPercent: commissionPercent,
        },
        update: { defaultPercent: commissionPercent },
      });
    }

    return this.findOne(tenantId, professional.id);
  }

  async findAll(
    tenantId: string,
    filters?: PaginationParamsDto,
  ): Promise<PaginatedProfessionalResponseDto> {
    const page = filters?.page || 1;
    const limit = filters?.limit || 10;
    const skip = (page - 1) * limit;

    const where = { tenantId, deletedAt: null };

    const [data, total] = await Promise.all([
      this.prisma.professional.findMany({
        where,
        include: {
          services: { include: { service: true } },
          _count: { select: { appointments: true } },
        },
        orderBy: { name: 'asc' },
        skip,
        take: limit,
      }),
      this.prisma.professional.count({ where }),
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

  async findOne(tenantId: string, id: string): Promise<any> {
    const professional = await this.prisma.professional.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: {
        services: { include: { service: true } },
        businessHours: true,
        commissionConfig: true,
      },
    });

    if (!professional) {
      throw new NotFoundException(`Profissional #${id} não encontrado`);
    }

    return professional;
  }

  async update(
    tenantId: string,
    id: string,
    updateDto: UpdateProfessionalDto,
  ): Promise<any> {
    await this.findOne(tenantId, id);

    const { serviceIds, commissionPercent, ...data } = updateDto;

    if (serviceIds) {
      await this.prisma.professionalService.deleteMany({
        where: { professionalId: id },
      });
    }

    await this.prisma.professional.update({
      where: { id },
      data: {
        ...data,
        services: serviceIds
          ? {
              create: serviceIds.map((serviceId) => ({
                serviceId,
              })),
            }
          : undefined,
      },
    });

    if (commissionPercent !== undefined) {
      await this.prisma.commissionConfig.upsert({
        where: { professionalId: id },
        create: {
          tenantId,
          professionalId: id,
          model: 'FIXED_PERCENT',
          defaultPercent: commissionPercent,
        },
        update: { defaultPercent: commissionPercent },
      });
    }

    return this.findOne(tenantId, id);
  }

  async remove(tenantId: string, id: string): Promise<any> {
    await this.findOne(tenantId, id);

    // No Soft Delete, mantemos as relações de serviços para histórico,
    // mas marcamos o profissional como excluído.
    return this.prisma.professional.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });
  }
}
