import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTenantDto } from './dto/create-tenant.dto';
import { UpdateTenantDto } from './dto/update-tenant.dto';
import { brDayjs } from '../common/utils/date';
import { PaginatedTenantResponseDto } from './dto/tenant-response.dto';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class TenantService {
  private readonly logger = new Logger(TenantService.name);

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
  ) {}

  async create(createTenantDto: CreateTenantDto) {
    return this.prisma.tenant.create({
      data: {
        ...createTenantDto,
        trialEndsAt: createTenantDto.trialEndsAt
          ? brDayjs(createTenantDto.trialEndsAt).toDate()
          : undefined,
      },
    });
  }

  async findAll(): Promise<PaginatedTenantResponseDto> {
    const [data, total] = await Promise.all([
      this.prisma.tenant.findMany({
        include: {
          _count: {
            select: {
              clients: true,
              professionals: true,
              appointments: true,
            },
          },
        },
      }),
      this.prisma.tenant.count(),
    ]);

    return {
      data: data as any,
      meta: {
        total,
      },
    };
  }

  async findOne(id: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      include: {
        services: true,
        professionals: true,
        businessHours: true,
        businessType: true,
      },
    });

    if (!tenant) {
      throw new NotFoundException(`Tenant #${id} não encontrado`);
    }

    return tenant;
  }

  async findBySlug(slug: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { slug },
    });

    if (!tenant) {
      throw new NotFoundException(`Tenant com slug "${slug}" não encontrado`);
    }

    return tenant;
  }

  async findByClerkId(clerkId: string) {
    const tenant = await this.prisma.tenant.findFirst({
      where: {
        OR: [
          { clerkOrganizationId: clerkId },
          { users: { some: { clerkUserId: clerkId } } },
        ],
      },
    });

    if (!tenant) {
      throw new NotFoundException(
        `Tenant com ID Clerk "${clerkId}" não encontrado`,
      );
    }

    return tenant;
  }

  async update(id: string, updateTenantDto: UpdateTenantDto) {
    await this.findOne(id);

    const result = await this.prisma.tenant.update({
      where: { id },
      data: {
        ...updateTenantDto,
        trialEndsAt: updateTenantDto.trialEndsAt
          ? brDayjs(updateTenantDto.trialEndsAt).toDate()
          : undefined,
      },
    });

    // ── LIMPANDO CACHE DO REDIS PARA REFLETIR NA IA IMEDIATAMENTE ──
    const cacheKey = `cache:tenant_full_config:${id}`;
    await this.redis.del(cacheKey);
    this.logger.debug(`Cache cleared for tenant ${id} due to tenant update.`);

    return result;
  }

  async remove(id: string) {
    await this.findOne(id);

    return this.prisma.tenant.delete({
      where: { id },
    });
  }

  async resetWorkspaceKeepingTenant(tenantId: string) {
    await this.findOne(tenantId);

    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        businessTypeId: null,
      },
    });

    const tableRows = await this.prisma.$queryRawUnsafe<
      Array<{ table_name: string }>
    >(
      `
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
      ORDER BY table_name ASC
      `,
    );

    const protectedTables = new Set([
      '_prisma_migrations',
      'tenants',
      'tenant_users',
      'business_types',
    ]);

    const truncatableTables = tableRows
      .map((row) => row.table_name)
      .filter((tableName) => !protectedTables.has(tableName));

    if (truncatableTables.length > 0) {
      const truncateSql = `TRUNCATE TABLE ${truncatableTables
        .map((tableName) => `"${tableName.replace(/"/g, '""')}"`)
        .join(', ')} RESTART IDENTITY CASCADE`;

      await this.prisma.$executeRawUnsafe(truncateSql);
    }

    await this.prisma.tenantUser.deleteMany({
      where: {
        tenantId: {
          not: tenantId,
        },
      },
    });

    await this.prisma.tenant.deleteMany({
      where: {
        id: {
          not: tenantId,
        },
      },
    });

    const cacheKey = `cache:tenant_full_config:${tenantId}`;
    await this.redis.del(cacheKey);

    this.logger.warn(
      `Workspace reset executado em modo desenvolvimento. Tenant preservado: ${tenantId}.`,
    );

    return {
      success: true,
      tenantId,
      keptTables: ['tenants', 'tenant_users'],
      truncatedTablesCount: truncatableTables.length,
    };
  }
}
