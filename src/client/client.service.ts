import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';
import { brDayjs } from '../common/utils/date';
import { GetClientsFilterDto } from './dto/client-filters.dto';
import { PaginatedClientResponseDto } from './dto/client-response.dto';
import { Prisma } from '@prisma/client';

@Injectable()
export class ClientService {
  constructor(private prisma: PrismaService) {}

  async create(tenantId: string, createDto: CreateClientDto) {
    // Verificar se o cliente já existe (mesmo que excluído)
    const existing = await this.prisma.client.findFirst({
      where: { tenantId, phone: createDto.phone },
    });

    if (existing) {
      if (existing.deletedAt === null) {
        throw new ConflictException(
          `Cliente com telefone ${createDto.phone} já existe`,
        );
      } else {
        // Restaurar cliente que foi excluído
        return this.prisma.client.update({
          where: { id: existing.id },
          data: {
            ...createDto,
            deletedAt: null,
            birthDate: createDto.birthDate
              ? brDayjs(createDto.birthDate).toDate()
              : undefined,
          },
        });
      }
    }

    return this.prisma.client.create({
      data: {
        ...createDto,
        tenantId,
        birthDate: createDto.birthDate
          ? brDayjs(createDto.birthDate).toDate()
          : undefined,
      },
    });
  }

  async findAll(
    tenantId: string,
    filters?: GetClientsFilterDto,
  ): Promise<PaginatedClientResponseDto> {
    const search = filters?.search;
    const page = filters?.page || 1;
    const limit = filters?.limit || 10;
    const skip = (page - 1) * limit;

    const where: Prisma.ClientWhereInput = {
      tenantId,
      deletedAt: null,
      ...(search && {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search } },
          { email: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      this.prisma.client.findMany({
        where,
        orderBy: { name: 'asc' },
        skip,
        take: limit,
      }),
      this.prisma.client.count({ where }),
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

  async findOne(tenantId: string, id: string) {
    const client = await this.prisma.client.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: {
        appointments: {
          include: {
            services: { include: { service: true } },
            professional: true,
          },
          orderBy: { startAt: 'desc' },
          take: 10,
        },
      },
    });

    if (!client) {
      throw new NotFoundException(`Cliente #${id} não encontrado`);
    }

    return client;
  }

  async findByPhone(tenantId: string, phone: string) {
    const client = await this.prisma.client.findFirst({
      where: { tenantId, phone, deletedAt: null },
    });

    if (!client) {
      throw new NotFoundException(
        `Cliente com telefone ${phone} não encontrado`,
      );
    }

    return client;
  }

  async update(tenantId: string, id: string, updateDto: UpdateClientDto) {
    await this.findOne(tenantId, id);

    return this.prisma.client.update({
      where: { id },
      data: {
        ...updateDto,
        birthDate: updateDto.birthDate
          ? brDayjs(updateDto.birthDate).toDate()
          : undefined,
      },
    });
  }

  async remove(tenantId: string, id: string) {
    await this.findOne(tenantId, id);

    // 1. Marcar cliente como deletado
    const deletedClient = await this.prisma.client.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    // 2. Arquivar agendamentos futuros para liberar a agenda
    await this.prisma.appointment.updateMany({
      where: {
        clientId: id,
        tenantId,
        startAt: { gte: new Date() },
        status: { not: 'ARCHIVED' },
      },
      data: { status: 'ARCHIVED' },
    });

    return deletedClient;
  }

  async getRecord(tenantId: string, id: string) {
    const client = await this.prisma.client.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: {
        appointments: {
          include: {
            services: { include: { service: true } },
            professional: { select: { id: true, name: true } },
          },
          orderBy: { startAt: 'desc' },
        },
        answers: {
          include: {
            question: {
              select: { id: true, text: true, type: true, stage: true },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
        complaints: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!client) {
      throw new NotFoundException(`Cliente #${id} não encontrado`);
    }

    return client;
  }
}
