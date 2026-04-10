import { applyDecorators } from '@nestjs/common';
import { ApiOperation, ApiOkResponse, ApiExcludeEndpoint } from '@nestjs/swagger';

export const WebhookDocs = {
  asaas: () =>
    applyDecorators(
      ApiOperation({ summary: 'Webhook do Asaas para processamento de pagamentos' }),
      ApiOkResponse({ description: 'Evento processado com sucesso' }),
      ApiExcludeEndpoint(), // Webhooks geralmente não são chamados pelo frontend diretamente
    ),

  whatsapp: () =>
    applyDecorators(
      ApiOperation({ summary: 'Webhook da Evolution API para mensagens de WhatsApp' }),
      ApiOkResponse({ description: 'Mensagem processada com sucesso' }),
      ApiExcludeEndpoint(),
    ),

  clerk: () =>
    applyDecorators(
      ApiOperation({ summary: 'Webhook do Clerk para eventos de usuário e organização' }),
      ApiOkResponse({ description: 'Evento processado com sucesso' }),
      ApiExcludeEndpoint(),
    ),
};
