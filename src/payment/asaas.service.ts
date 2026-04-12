import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AsaasService {
  private readonly client: AxiosInstance;
  private readonly logger = new Logger(AsaasService.name);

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
      headers: {
        access_token: apiKey,
      },
    });
  }

  async createCustomer(data: {
    name: string;
    phone: string;
    email?: string;
    cpfCnpj?: string;
  }) {
    try {
      // 1. Verificar se cliente já existe pelo CPF/CNPJ se fornecido
      if (data.cpfCnpj) {
        const searchCpf = await this.client.get('/customers', {
          params: { cpfCnpj: data.cpfCnpj },
        });
        if (searchCpf.data.data.length > 0) {
          const customer = searchCpf.data.data[0];
          // Se encontramos pelo CPF, retornamos o ID
          return customer.id;
        }
      }

      // 2. Verificar pelo telefone
      const searchPhone = await this.client.get('/customers', {
        params: { phone: data.phone },
      });

      if (searchPhone.data.data.length > 0) {
        const customer = searchPhone.data.data[0];
        // Se encontramos pelo telefone mas não tinha CPF no Asaas, e agora temos, vamos atualizar
        if (!customer.cpfCnpj && data.cpfCnpj) {
          await this.client.post(`/customers/${customer.id}`, {
            cpfCnpj: data.cpfCnpj,
          });
        }
        return customer.id;
      }

      // 3. Se não existir, cria
      const response = await this.client.post('/customers', {
        name: data.name,
        phone: data.phone,
        email: data.email,
        cpfCnpj: data.cpfCnpj,
        notificationDisabled: true,
      });

      return response.data.id;
    } catch (error) {
      this.logger.error(
        `Erro ao criar cliente no Asaas: ${error.response?.data?.errors?.[0]?.description || error.message}`,
      );
      throw error;
    }
  }

  async createPaymentLink(data: {
    customerId: string;
    amount: number;
    description: string;
    externalReference: string;
  }) {
    try {
      const response = await this.client.post('/payments', {
        customer: data.customerId,
        billingType: 'UNDEFINED', // Permite Cartão ou Pix
        value: data.amount,
        dueDate: new Date(Date.now() + 1000 * 60 * 60 * 24)
          .toISOString()
          .split('T')[0],
        description: data.description,
        externalReference: data.externalReference,
        postalService: false, // Desabilita envio por correios
      });

      return {
        id: response.data.id,
        invoiceUrl: response.data.invoiceUrl,
      };
    } catch (error) {
      this.logger.error(
        `Erro ao criar pagamento no Asaas: ${error.response?.data?.errors?.[0]?.description || error.message}`,
      );
      throw error;
    }
  }

  async getFinanceSummary() {
    try {
      // 1. Saldo disponível para saque
      const balanceRes = await this.client.get('/finance/balance');
      const availableBalance = balanceRes.data.balance;

      // 2. Saldo "Aguardando Repasse" (A receber)
      // No Asaas, este valor corresponde apenas às cobranças com status 'CONFIRMED'
      // Quando o status muda para 'RECEIVED', o valor entra no 'balance' acima.
      const confirmedStats = await this.client.get(
        '/finance/payment/statistics',
        {
          params: { status: 'CONFIRMED' },
        },
      );

      const pendingNetValue = confirmedStats.data.netValue || 0;

      return {
        availableBalance,
        pendingBalance: pendingNetValue,
      };
    } catch (error) {
      this.logger.error(
        `Erro ao buscar resumo financeiro no Asaas: ${error.message}`,
      );
      return { availableBalance: 0, pendingBalance: 0 };
    }
  }

  // Mantém por compatibilidade se for usado em outros lugares
  async getBalance() {
    const summary = await this.getFinanceSummary();
    return summary.availableBalance;
  }

  async createPackagePayment(
    tenantId: string,
    clientId: string,
    packageId: string,
  ) {
    try {
      const [client, pkg] = await Promise.all([
        this.prisma.client.findUnique({ where: { id: clientId } }),
        this.prisma.servicePackage.findUnique({
          where: { id: packageId },
          include: { services: true },
        }),
      ]);

      if (!client || !pkg) throw new Error('Cliente ou Pacote não encontrado');

      // 1. Garantir cliente no Asaas
      const asaasCustomerId = await this.createCustomer({
        name: client.name,
        phone: client.phone,
        email: client.email || undefined,
        cpfCnpj: client.cpfCnpj || undefined,
      });

      // 2. Criar Venda no Banco Local (Pending)
      const clientPackage = await this.prisma.clientPackage.create({
        data: {
          tenantId,
          clientId,
          packageId,
          pricePaid: pkg.price,
          status: 'PENDING',
          items: {
            create: pkg.services.map((s) => ({
              serviceId: s.serviceId,
              totalSessions: s.quantity,
              remainingSessions: s.quantity,
            })),
          },
        },
      });

      // 3. Gerar Cobrança no Asaas
      const payment = await this.createPaymentLink({
        customerId: asaasCustomerId,
        amount: Number(pkg.price),
        description: `Compra de Pacote: ${pkg.name}`,
        externalReference: clientPackage.id,
      });

      // 4. Atualizar com ID do Gateway e criar Payment pendente
      const [updatedPkg] = await this.prisma.$transaction([
        this.prisma.clientPackage.update({
          where: { id: clientPackage.id },
          data: {
            externalPaymentId: payment.id,
            paymentLink: payment.invoiceUrl,
          },
        }),
        this.prisma.payment.create({
          data: {
            tenantId,
            paymentType: 'PACKAGE',
            clientPackageId: clientPackage.id,
            amount: pkg.price,
            status: 'PENDING',
            gatewayId: payment.id,
          },
        }),
      ]);

      return updatedPkg;
    } catch (error) {
      this.logger.error(`Erro ao criar pagamento de pacote: ${error.message}`);
      throw error;
    }
  }

  async createSubscription(data: {
    customerId: string;
    value: number;
    cycle: string;
    description: string;
    externalReference: string;
  }) {
    try {
      const cycleMap: Record<string, string> = {
        MONTHLY: 'MONTHLY',
        QUARTERLY: 'QUARTERLY',
        SEMIANNUAL: 'SEMIANNUALLY',
        ANNUAL: 'YEARLY',
      };

      const response = await this.client.post('/subscriptions', {
        customer: data.customerId,
        billingType: 'UNDEFINED',
        value: data.value,
        cycle: cycleMap[data.cycle] || 'MONTHLY',
        description: data.description,
        externalReference: data.externalReference,
        nextDueDate: new Date(Date.now() + 1000 * 60 * 60 * 24)
          .toISOString()
          .split('T')[0],
      });

      return {
        id: response.data.id,
        status: response.data.status,
      };
    } catch (error) {
      this.logger.error(
        `Erro ao criar assinatura no Asaas: ${error.response?.data?.errors?.[0]?.description || error.message}`,
      );
      throw error;
    }
  }
}
