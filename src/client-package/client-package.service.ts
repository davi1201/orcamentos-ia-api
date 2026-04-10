import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateClientPackageDto } from './dto/create-client-package.dto';
import { brDayjs } from '../common/utils/date';

@Injectable()
export class ClientPackageService {
  constructor(private prisma: PrismaService) {}

  async buyPackage(tenantId: string, createDto: CreateClientPackageDto) {
    const { clientId, packageId, pricePaid, expiresAt } = createDto;

    // 1. Verificar se o pacote existe
    const pkg = await this.prisma.servicePackage.findFirst({
      where: { id: packageId, tenantId, deletedAt: null },
      include: { services: true },
    });

    if (!pkg) {
      throw new NotFoundException('Pacote de serviços não encontrado');
    }

    // 2. Verificar se o cliente existe
    const client = await this.prisma.client.findFirst({
      where: { id: clientId, tenantId },
    });

    if (!client) {
      throw new NotFoundException('Cliente não encontrado');
    }

    // 3. Criar o vínculo do cliente com o pacote e os saldos por serviço
    return this.prisma.clientPackage.create({
      data: {
        tenantId,
        clientId,
        packageId,
        pricePaid: pricePaid !== undefined ? pricePaid : pkg.price,
        expiresAt: expiresAt ? brDayjs(expiresAt).toDate() : null,
        status: 'ACTIVE',
        items: {
          create: pkg.services.map((item) => ({
            serviceId: item.serviceId,
            totalSessions: item.quantity,
            remainingSessions: item.quantity,
          })),
        },
      },
      include: {
        package: true,
        items: {
          include: { service: true },
        },
      },
    });
  }

  async findClientActivePackages(tenantId: string, clientId: string) {
    return this.prisma.clientPackage.findMany({
      where: {
        tenantId,
        clientId,
        status: 'ACTIVE',
        OR: [{ expiresAt: null }, { expiresAt: { gte: new Date() } }],
        items: {
          some: { remainingSessions: { gt: 0 } },
        },
      },
      include: {
        package: true,
        items: {
          include: { service: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(tenantId: string, id: string) {
    const clientPkg = await this.prisma.clientPackage.findFirst({
      where: { id, tenantId },
      include: {
        package: true,
        client: true,
        usage: {
          include: {
            appointment: {
              include: {
                services: { include: { service: true } },
              },
            },
          },
        },
      },
    });

    if (!clientPkg) {
      throw new NotFoundException('Pacote do cliente não encontrado');
    }

    return clientPkg;
  }

  // Método para cancelar/estornar um pacote (opcional)
  async cancelPackage(tenantId: string, id: string) {
    await this.findOne(tenantId, id);

    return this.prisma.clientPackage.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });
  }
}
