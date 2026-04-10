import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AsaasSubaccountService {
  private readonly client: AxiosInstance;
  private readonly logger = new Logger(AsaasSubaccountService.name);

  constructor(
    private configService: ConfigService,
    private prisma: PrismaService,
  ) {
    const apiKey = this.configService.getOrThrow<string>('ASAAS_API_KEY');
    const apiUrl =
      this.configService.get<string>('ASAAS_API_URL') ||
      'https://www.asaas.com/api/v3';

    this.client = axios.create({
      baseURL: apiUrl,
      headers: { access_token: apiKey },
    });
  }

  async createSubAccount(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { users: { where: { role: 'OWNER' }, take: 1 } },
    });

    if (!tenant) throw new Error('Tenant não encontrado');

    if (tenant.asaasAccountId) {
      this.logger.warn(
        `Tenant ${tenantId} já possui subconta Asaas: ${tenant.asaasAccountId}`,
      );
      return {
        accountId: tenant.asaasAccountId,
        status: tenant.asaasAccountStatus,
      };
    }

    const ownerEmail = tenant.users?.[0]?.email;

    try {
      const response = await this.client.post('/accounts', {
        name: tenant.name,
        email: ownerEmail,
        companyType: 'MEI',
        phone: tenant.whatsappPhoneNumber,
        address: tenant.address,
        addressNumber: tenant.addressNumber,
        complement: tenant.addressComplement,
        province: tenant.neighborhood,
        city: tenant.city,
        state: tenant.state,
        postalCode: tenant.zipCode,
      });

      const { id: accountId, walletId, apiKey } = response.data;

      await this.prisma.tenant.update({
        where: { id: tenantId },
        data: {
          asaasAccountId: accountId,
          asaasWalletId: walletId,
          asaasApiKey: apiKey,
          asaasAccountStatus: 'ACTIVE',
        },
      });

      this.logger.log(
        `✅ Subconta Asaas criada para tenant ${tenantId}: ${accountId}`,
      );

      return { accountId, walletId, apiKey, status: 'ACTIVE' };
    } catch (error) {
      this.logger.error(
        `Erro ao criar subconta Asaas: ${error.response?.data?.errors?.[0]?.description || error.message}`,
      );
      throw error;
    }
  }

  async getSubAccountStatus(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { asaasAccountId: true, asaasAccountStatus: true },
    });

    if (!tenant?.asaasAccountId) {
      return { hasAccount: false, status: null };
    }

    try {
      const response = await this.client.get(
        `/accounts/${tenant.asaasAccountId}`,
      );
      const status = response.data.accountNumber?.status || 'ACTIVE';

      if (status !== tenant.asaasAccountStatus) {
        await this.prisma.tenant.update({
          where: { id: tenantId },
          data: { asaasAccountStatus: status },
        });
      }

      return { hasAccount: true, status, accountId: tenant.asaasAccountId };
    } catch (error) {
      this.logger.error(
        `Erro ao verificar status da subconta: ${error.message}`,
      );
      return {
        hasAccount: true,
        status: tenant.asaasAccountStatus,
        accountId: tenant.asaasAccountId,
      };
    }
  }
}
