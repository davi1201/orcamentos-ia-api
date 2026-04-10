import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import {
  ConversationResponseDto,
  MessageResponseDto,
} from './dto/conversation-response.dto';

export const ConversationDocs = {
  create: () =>
    applyDecorators(
      ApiOperation({ summary: 'Criar uma nova conversa' }),
      ApiCreatedResponse({
        description: 'Conversa criada com sucesso',
        type: ConversationResponseDto,
      }),
    ),

  findAll: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar conversas' }),
      ApiOkResponse({
        description: 'Lista retornada com sucesso',
        type: [ConversationResponseDto],
      }),
      ApiQuery({ name: 'status', required: false }),
    ),

  findOne: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar conversa pelo ID' }),
      ApiOkResponse({
        description: 'Conversa retornada com sucesso',
        type: ConversationResponseDto,
      }),
      ApiParam({ name: 'id' }),
    ),

  findByPhone: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar conversa pelo telefone' }),
      ApiOkResponse({
        description: 'Conversa retornada com sucesso',
        type: ConversationResponseDto,
      }),
      ApiParam({ name: 'phone' }),
    ),

  update: () =>
    applyDecorators(
      ApiOperation({ summary: 'Atualizar uma conversa' }),
      ApiOkResponse({
        description: 'Conversa atualizada com sucesso',
        type: ConversationResponseDto,
      }),
      ApiParam({ name: 'id' }),
    ),

  updateStatus: () =>
    applyDecorators(
      ApiOperation({ summary: 'Atualizar status da conversa' }),
      ApiOkResponse({
        description: 'Status atualizado com sucesso',
        type: ConversationResponseDto,
      }),
      ApiParam({ name: 'id' }),
    ),

  sendMessage: () =>
    applyDecorators(
      ApiOperation({ summary: 'Enviar mensagem na conversa' }),
      ApiCreatedResponse({
        description: 'Mensagem enviada com sucesso',
        type: MessageResponseDto,
      }),
      ApiParam({ name: 'id' }),
    ),

  remove: () =>
    applyDecorators(
      ApiOperation({ summary: 'Remover uma conversa' }),
      ApiOkResponse({
        description: 'Conversa removida com sucesso',
        type: ConversationResponseDto,
      }),
      ApiParam({ name: 'id' }),
    ),
};
