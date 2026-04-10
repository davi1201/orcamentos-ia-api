import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
} from '@nestjs/swagger';
import {
  WhatsappCreateInstanceResponseDto,
  WhatsappQrCodeResponseDto,
  WhatsappStatusResponseDto,
} from './dto/whatsapp-response.dto';

export const WhatsappDocs = {
  sendText: () =>
    applyDecorators(
      ApiOperation({ summary: 'Enviar mensagem de texto' }),
      ApiCreatedResponse({ description: 'Mensagem enviada com sucesso' }),
    ),

  sendButtons: () =>
    applyDecorators(
      ApiOperation({ summary: 'Enviar mensagem com botões' }),
      ApiCreatedResponse({ description: 'Mensagem enviada com sucesso' }),
    ),

  createInstance: () =>
    applyDecorators(
      ApiOperation({ summary: 'Criar uma nova instância do WhatsApp' }),
      ApiCreatedResponse({
        description: 'Instância criada/reativada com sucesso',
        type: WhatsappCreateInstanceResponseDto,
      }),
    ),

  getQrCode: () =>
    applyDecorators(
      ApiOperation({ summary: 'Obter QR Code da instância' }),
      ApiOkResponse({
        description: 'QR Code retornado com sucesso',
        type: WhatsappQrCodeResponseDto,
      }),
    ),

  getStatus: () =>
    applyDecorators(
      ApiOperation({ summary: 'Verificar status da conexão' }),
      ApiOkResponse({
        description: 'Status retornado com sucesso',
        type: WhatsappStatusResponseDto,
      }),
    ),

  disconnect: () =>
    applyDecorators(
      ApiOperation({ summary: 'Desconectar instância' }),
      ApiOkResponse({ description: 'Instância desconectada com sucesso' }),
    ),
};
