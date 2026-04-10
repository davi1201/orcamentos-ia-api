import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateServicePackageDto } from './dto/create-service-package.dto';
import { UpdateServicePackageDto } from './dto/update-service-package.dto';

@Injectable()
export class ServicePackageService {
  constructor(private prisma: PrismaService) {}

  async create(tenantId: string, createDto: CreateServicePackageDto) {
    const { services, ...rest } = createDto;

    return this.prisma.servicePackage.create({
      data: {
        ...rest,
        tenantId,
        services: {
          create: services.map((s) => ({
            serviceId: s.serviceId,
            quantity: s.quantity,
          })),
        },
      },
      include: {
        services: {
          include: {
            service: true,
          },
        },
      },
    });
  }

  async findAll(tenantId: string) {
    return this.prisma.servicePackage.findMany({
      where: {
        tenantId,
        deletedAt: null,
      },
      include: {
        services: {
          include: {
            service: true,
          },
        },
      },
      orderBy: {
        name: 'asc',
      },
    });
  }

  async findOne(tenantId: string, id: string) {
    const pkg = await this.prisma.servicePackage.findFirst({
      where: {
        id,
        tenantId,
        deletedAt: null,
      },
      include: {
        services: {
          include: {
            service: true,
          },
        },
      },
    });

    if (!pkg) {
      throw new NotFoundException(`Pacote #${id} não encontrado`);
    }

    return pkg;
  }

  async update(
    tenantId: string,
    id: string,
    updateDto: UpdateServicePackageDto,
  ) {
    await this.findOne(tenantId, id);

    const { services, ...rest } = updateDto;

    return this.prisma.servicePackage.update({
      where: { id },
      data: {
        ...rest,
        ...(services && {
          services: {
            deleteMany: {},
            create: services.map((s) => ({
              serviceId: s.serviceId,
              quantity: s.quantity,
            })),
          },
        }),
      },
      include: {
        services: {
          include: {
            service: true,
          },
        },
      },
    });
  }

  async remove(tenantId: string, id: string) {
    await this.findOne(tenantId, id);

    // Verificar se existem vendas vinculadas a este pacote
    const salesCount = await this.prisma.clientPackage.count({
      where: { packageId: id },
    });

    if (salesCount > 0) {
      throw new BadRequestException(
        'Este pacote não pode ser excluído pois já possui vendas vinculadas. Para manter a integridade do seu histórico financeiro, você deve apenas desativá-lo nas configurações do pacote.',
      );
    }

    return this.prisma.servicePackage.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        isActive: false,
      },
    });
  }
}
