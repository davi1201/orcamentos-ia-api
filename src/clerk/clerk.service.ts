// src/clerk/clerk.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { brDayjs } from '../common/utils/date';
import { randomBytes } from 'crypto';

@Injectable()
export class ClerkService {
  private readonly logger = new Logger(ClerkService.name);

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
  ) {}

  // ── Usuário criado — apenas garante que existe no banco ──────────
  async handleUserCreated(data: any) {
    const { id: clerkUserId, email_addresses } = data;
    const email = email_addresses?.[0]?.email_address;

    this.logger.log(`👤 Usuário criado no Clerk: ${clerkUserId} (${email})`);
    // Apenas logamos, pois o tenantUser precisa de um tenantId
  }

  async handleUserUpdated(data: any) {
    const { id: clerkUserId, email_addresses } = data;
    const email = email_addresses?.[0]?.email_address;

    this.logger.log(`👤 Usuário atualizado: ${clerkUserId} (${email})`);

    // Atualiza o e-mail se o usuário já existir no nosso banco
    await this.prisma.tenantUser.updateMany({
      where: { clerkUserId },
      data: { email },
    });
  }

  async handleUserDeleted(data: any) {
    const { id: clerkUserId } = data;

    const tenantUser = await this.prisma.tenantUser.findUnique({
      where: { clerkUserId },
      select: { tenantId: true },
    });

    if (tenantUser) {
      await this.prisma.tenant.update({
        where: { id: tenantUser.tenantId },
        data: { isActive: false },
      });
      this.logger.log(`🗑️ Tenant desativado para usuário: ${clerkUserId}`);
    }

    await this.prisma.tenantUser.deleteMany({
      where: { clerkUserId },
    });
  }

  // ── Organization criada — cria o Tenant ─────────────────────────
  async handleOrganizationCreated(data: any) {
    const { id: clerkOrganizationId, name, slug } = data;

    // Idempotência via Redis lock
    const lockKey = `clerk:org:${clerkOrganizationId}`;
    const acquired = await this.redis.setNX(lockKey, '1', 30);
    if (!acquired) {
      this.logger.warn(
        `⏳ Webhook duplicado para org ${clerkOrganizationId}, ignorando.`,
      );
      const existing = await this.prisma.tenant.findUnique({
        where: { clerkOrganizationId },
      });
      return existing;
    }

    try {
      this.logger.log(
        `🏢 Organization criada: ${name} (${clerkOrganizationId})`,
      );

      const baseSlug = slug ?? name.toLowerCase().replace(/[^a-z0-9]/g, '-');
      const uniqueSlug = await this.generateUniqueSlug(baseSlug);

      const tenant = await this.prisma.tenant.upsert({
        where: { clerkOrganizationId },
        create: {
          clerkOrganizationId,
          name,
          slug: uniqueSlug,
          trialEndsAt: brDayjs().add(14, 'day').toDate(),
        },
        update: { name },
      });

      this.logger.log(`✅ Tenant processado: ${tenant.id}`);
      return tenant;
    } finally {
      await this.redis.del(lockKey);
    }
  }

  async handleOrganizationUpdated(data: any) {
    const { id: clerkOrganizationId, name } = data;

    await this.prisma.tenant.updateMany({
      where: { clerkOrganizationId },
      data: { name },
    });

    this.logger.log(`✅ Tenant atualizado: ${name}`);
  }

  async handleOrganizationDeleted(data: any) {
    const { id: clerkOrganizationId } = data;

    await this.prisma.tenant.updateMany({
      where: { clerkOrganizationId },
      data: { isActive: false },
    });

    this.logger.log(`🗑️ Tenant desativado: ${clerkOrganizationId}`);
  }

  // ── Membro adicionado à organization ────────────────────────────
  async handleOrganizationMembershipCreated(data: any) {
    const { organization, public_user_data, role } = data;
    const clerkOrganizationId = organization?.id;
    const clerkUserId = public_user_data?.user_id;
    const email = public_user_data?.identifier;

    if (!clerkOrganizationId || !clerkUserId || !email) {
      this.logger.warn('⚠️ Dados insuficientes no membership:', {
        clerkOrganizationId,
        clerkUserId,
        email,
      });
      return;
    }

    // Idempotência via Redis lock
    const lockKey = `clerk:membership:${clerkOrganizationId}:${clerkUserId}`;
    const acquired = await this.redis.setNX(lockKey, '1', 30);
    if (!acquired) {
      this.logger.warn(
        `⏳ Webhook duplicado para membership ${clerkUserId}@${clerkOrganizationId}, ignorando.`,
      );
      return;
    }

    try {
      // Tenta encontrar ou criar o Tenant (caso o membership chegue antes da org)
      const tenantName = organization?.name || 'Novo Estabelecimento';
      const baseSlug =
        organization?.slug ||
        tenantName.toLowerCase().replace(/[^a-z0-9]/g, '-');

      let tenant;
      try {
        tenant = await this.prisma.tenant.upsert({
          where: { clerkOrganizationId },
          create: {
            clerkOrganizationId,
            name: tenantName,
            slug: await this.generateUniqueSlug(baseSlug),
            trialEndsAt: brDayjs().add(14, 'day').toDate(),
          },
          update: {}, // Não sobrescreve se já existir
        });
      } catch (e: any) {
        // Race condition: organization.created e organizationMembership.created chegaram simultâneos
        // O upsert não é atômico — se outro processo já criou, apenas busca o tenant existente
        if (e?.code === 'P2002') {
          tenant = await this.prisma.tenant.findUnique({
            where: { clerkOrganizationId },
          });
          if (!tenant) throw e;
          this.logger.warn(
            `⚡ Race condition resolvida: tenant ${tenant.id} já existia para org ${clerkOrganizationId}`,
          );
        } else {
          throw e;
        }
      }

      // Upsert para garantir unicidade do TenantUser
      await this.prisma.tenantUser.upsert({
        where: { clerkUserId },
        create: {
          tenantId: tenant.id,
          clerkUserId,
          email: email,
          role: role === 'org:admin' ? 'OWNER' : 'STAFF',
        },
        update: {
          tenantId: tenant.id,
          email: email,
          role: role === 'org:admin' ? 'OWNER' : 'STAFF',
        },
      });

      this.logger.log(
        `✅ Membro vinculado: ${email} (${clerkUserId}) → ${tenant.name}`,
      );
    } finally {
      await this.redis.del(lockKey);
    }
  }

  async handleOrganizationMembershipDeleted(data: any) {
    const { public_user_data } = data;
    const clerkUserId = public_user_data?.user_id;

    if (clerkUserId) {
      await this.prisma.tenantUser.deleteMany({
        where: { clerkUserId },
      });
      this.logger.log(`🗑️ Membro removido: ${clerkUserId}`);
    }
  }

  // ── Helper — slug único com retry + sufixo aleatório ─────────────
  private async generateUniqueSlug(
    base: string,
    maxRetries = 3,
  ): Promise<string> {
    let slug = base;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const existing = await this.prisma.tenant.findUnique({
          where: { slug },
        });
        if (!existing) return slug;
      } catch {
        // findUnique falhou, tenta outro slug
      }
      // Gera sufixo aleatório para evitar colisão
      const suffix = randomBytes(3).toString('hex');
      slug = `${base}-${suffix}`;
    }

    // Último fallback: slug com timestamp
    return `${base}-${Date.now()}`;
  }
}
