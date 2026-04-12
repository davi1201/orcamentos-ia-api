import { Controller, Post, Body, Headers, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { RedisService } from '../redis/redis.service';
import { brDayjs } from '../common/utils/date';
import { ApiTags } from '@nestjs/swagger';
import { WebhookDocs } from '../common/docs/webhooks.docs';

@ApiTags('Webhooks')
@Controller('webhooks/asaas')
export class AsaasWebhookController {
  private readonly logger = new Logger(AsaasWebhookController.name);

  constructor(
    private prisma: PrismaService,
    private whatsappService: WhatsappService,
    private redis: RedisService,
  ) {}

  @Post()
  @WebhookDocs.asaas()
  async handleWebhook(
    @Body() body: any,
    @Headers('asaas-access-token') token: string,
  ) {
    const { event, payment } = body;
    this.logger.debug(
      `Recebido webhook Asaas: ${event} para pagamento ${payment?.id}`,
    );

    if (event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_RECEIVED') {
      const clientPackageId = payment.externalReference;

      if (clientPackageId) {
        const pkg = await this.prisma.clientPackage.findUnique({
          where: { id: clientPackageId },
        });

        if (!pkg || pkg.status === 'ACTIVE') {
          this.logger.debug(
            `Pacote ${clientPackageId} já está ativo ou não encontrado. Ignorando.`,
          );
          return { success: true };
        }

        await this.prisma.clientPackage.update({
          where: { id: clientPackageId },
          data: { status: 'ACTIVE' },
        });

        let methodId = 'credit-card';
        if (payment.billingType === 'PIX') methodId = 'pix';
        if (payment.billingType === 'BOLETO') methodId = 'cash';

        const settlementAt = payment.creditDate
          ? brDayjs(payment.creditDate).toDate()
          : payment.estimatedCreditDate
            ? brDayjs(payment.estimatedCreditDate).toDate()
            : null;

        await this.prisma.payment.updateMany({
          where: {
            clientPackageId: clientPackageId,
            gatewayId: payment.id,
          },
          data: {
            status: 'PAID',
            paidAt: new Date(),
            methodId: methodId,
            settlementAt: settlementAt,
            netAmount: payment.netValue,
          },
        });

        await this.prisma.lead.updateMany({
          where: {
            clientId: pkg.clientId,
            packageId: pkg.packageId,
            status: 'PENDING',
          },
          data: { status: 'CONVERTED' },
        });

        const client = await this.prisma.client.findUnique({
          where: { id: pkg.clientId },
        });

        const servicePackage = await this.prisma.servicePackage.findUnique({
          where: { id: pkg.packageId },
        });

        if (client && servicePackage) {
          const pkgItems = await this.prisma.servicePackageItem.findMany({
            where: { packageId: pkg.packageId },
            include: { service: true },
          });

          const servicesText =
            pkgItems.length > 1
              ? `\n\nO pacote inclui:\n${pkgItems.map((i) => `• *${i.service.name}* (${i.quantity}x)`).join('\n')}\n\nQual serviço você gostaria de agendar primeiro?`
              : `\n\nGostaria de aproveitar e já agendar a sua primeira sessão?`;

          const text =
            `Oba, seu pagamento do pacote *${servicePackage.name}* foi confirmado! 🎉\n\nJá liberei suas sessões aqui no sistema.` +
            servicesText;

          await this.whatsappService.sendText(client.phone, text, pkg.tenantId);

          // Salvar no histórico Redis com a chave correta
          const historyKey = `history:${pkg.tenantId}:${client.phone}`;
          const rawHistory = await this.redis.get(historyKey);
          const history = rawHistory ? JSON.parse(rawHistory) : [];
          history.push({ role: 'assistant', content: text });
          await this.redis.set(
            historyKey,
            JSON.stringify(history.slice(-40)),
            86400,
          );

          // Garantir que a conversa esteja em BOT para o AI continuar
          const conversation = await this.prisma.conversation.findUnique({
            where: {
              tenantId_clientPhone: {
                tenantId: pkg.tenantId,
                clientPhone: client.phone,
              },
            },
          });
          if (conversation) {
            await this.prisma.message.create({
              data: {
                conversationId: conversation.id,
                direction: 'OUTBOUND',
                content: text,
                isFromBot: true,
                sentAt: new Date(),
              },
            });

            // Reabrir conversa se estava fechada
            if (
              ['CLOSED', 'ABANDONED', 'OPT_OUT'].includes(conversation.status)
            ) {
              await this.prisma.conversation.update({
                where: { id: conversation.id },
                data: {
                  status: 'BOT',
                  closedAt: null,
                  closedReason: null,
                  lastMessageAt: new Date(),
                },
              });
            }
          }
        }

        this.logger.log(
          `✅ Pacote ${clientPackageId} ativado e cliente notificado.`,
        );
      }

      // ── Handle Subscription Payments ──────────────────────────
      if (payment.subscription) {
        await this.handleSubscriptionPayment(payment);
      }
    }

    return { success: true };
  }

  private async handleSubscriptionPayment(payment: any) {
    const subscription = await this.prisma.clientSubscription.findFirst({
      where: { asaasSubscriptionId: payment.subscription },
      include: { plan: true, client: true },
    });

    if (!subscription) {
      this.logger.warn(
        `Assinatura Asaas ${payment.subscription} não encontrada no sistema.`,
      );
      return;
    }

    // Update the corresponding subscription payment record
    await this.prisma.subscriptionPayment.updateMany({
      where: {
        clientSubscriptionId: subscription.id,
        status: 'PENDING',
      },
      data: {
        status: 'PAID',
        paidAt: new Date(),
        gatewayId: payment.id,
      },
    });

    await this.prisma.payment.updateMany({
      where: {
        tenantId: subscription.tenantId,
        clientSubscriptionId: subscription.id,
        paymentType: 'SUBSCRIPTION',
        status: 'PENDING',
      },
      data: {
        status: 'PAID',
        paidAt: new Date(),
        gatewayId: payment.id,
      },
    });

    // Ensure subscription status is ACTIVE
    if (subscription.status !== 'ACTIVE') {
      await this.prisma.clientSubscription.update({
        where: { id: subscription.id },
        data: { status: 'ACTIVE' },
      });
    }

    // Create next billing record
    const nextBilling = brDayjs(subscription.nextBillingDate || new Date()).add(
      1,
      'month',
    );
    await this.prisma.$transaction([
      this.prisma.clientSubscription.update({
        where: { id: subscription.id },
        data: { nextBillingDate: nextBilling.toDate() },
      }),
      this.prisma.subscriptionPayment.create({
        data: {
          clientSubscriptionId: subscription.id,
          amount: subscription.plan.price,
          status: 'PENDING',
          billingPeriodStart: subscription.nextBillingDate ?? new Date(),
          billingPeriodEnd: nextBilling.toDate(),
        },
      }),
      this.prisma.payment.create({
        data: {
          tenantId: subscription.tenantId,
          paymentType: 'SUBSCRIPTION',
          clientSubscriptionId: subscription.id,
          amount: subscription.plan.price,
          status: 'PENDING',
        },
      }),
    ]);

    this.logger.log(
      `✅ Pagamento de assinatura ${subscription.id} processado.`,
    );
  }
}
