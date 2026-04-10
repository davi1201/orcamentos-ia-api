import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiQuery,
} from '@nestjs/swagger';
import {
  GoogleCalendarAuthUrlResponseDto,
  GoogleCalendarToggleResponseDto,
} from './dto/google-calendar-response.dto';

export const GoogleCalendarDocs = {
  getAuthUrl: () =>
    applyDecorators(
      ApiOperation({ summary: 'Obter URL de autenticação do Google' }),
      ApiOkResponse({
        description: 'URL retornada com sucesso',
        type: GoogleCalendarAuthUrlResponseDto,
      }),
    ),

  connect: () =>
    applyDecorators(
      ApiOperation({ summary: 'Iniciar conexão com Google Calendar' }),
      ApiCreatedResponse({
        description: 'URL de conexão gerada',
        type: GoogleCalendarAuthUrlResponseDto,
      }),
    ),

  callback: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Callback de autenticação do Google (Redirecionamento)',
      }),
      ApiOkResponse({
        description: 'Processado e redirecionado para o frontend',
      }),
      ApiQuery({ name: 'code', required: true }),
      ApiQuery({ name: 'state', required: true, description: 'ID do Tenant' }),
    ),

  toggleIntegration: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Ativar/Desativar integração com Google Calendar',
      }),
      ApiOkResponse({
        description: 'Status atualizado com sucesso',
        type: GoogleCalendarToggleResponseDto,
      }),
    ),

  sync: () =>
    applyDecorators(
      ApiOperation({ summary: 'Sincronizar agendamentos manualmente' }),
      ApiCreatedResponse({ description: 'Sincronização iniciada com sucesso' }),
    ),
};
