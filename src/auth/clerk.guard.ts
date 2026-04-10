import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { clerkClient } from '@clerk/clerk-sdk-node';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ClerkAuthGuard implements CanActivate {
  constructor(private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    
    // 1. Prioridade para Bypass de Teste/Simulação (NODE_ENV !== production)
    const testTenantId = request.headers['x-test-tenant-id'];
    if (process.env.NODE_ENV !== 'production' && testTenantId) {
      request.auth = {
        sub: 'test-user-id',
        tenantId: testTenantId,
        role: request.headers['x-test-role'] || 'OWNER',
      };
      return true;
    }

    const token = request.headers.authorization?.split(' ')[1];
    if (!token) {
      throw new UnauthorizedException('Token não fornecido');
    }

    try {
      const payload = await clerkClient.verifyToken(token);
      const clerkUserId = payload.sub;

      const orgId = payload.org_id; // existe quando usuário está dentro de uma org

      const tenantUser = orgId
        ? await this.prisma.tenantUser.findFirst({
            where: {
              clerkUserId,
              tenant: { clerkOrganizationId: orgId },
            },
            include: { tenant: true },
          })
        : await this.prisma.tenantUser.findUnique({
            where: { clerkUserId },
            include: { tenant: true },
          });

      if (!tenantUser) {
        throw new UnauthorizedException('Usuário sem tenant vinculado');
      }

      // Injeta no request
      request.auth = {
        ...payload,
        clerkUserId,
        tenantId: tenantUser.tenantId,
        tenant: tenantUser.tenant,
        role: tenantUser.role,
      };

      return true;
    } catch (error) {
      console.error('❌ Erro ao verificar token:', error.message);
      throw new UnauthorizedException();
    }
  }
}
