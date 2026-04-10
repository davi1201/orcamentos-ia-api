import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiParam,
} from '@nestjs/swagger';
import {
  ClientResponseDto,
  PaginatedClientResponseDto,
} from './dto/client-response.dto';
import { ClientRecordResponseDto } from './dto/client-record-response.dto';

export const ClientDocs = {
  create: () =>
    applyDecorators(
      ApiOperation({ summary: 'Criar um novo cliente' }),
      ApiCreatedResponse({
        description: 'Cliente criado com sucesso',
        type: ClientResponseDto,
      }),
    ),

  findAll: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar todos os clientes' }),
      ApiOkResponse({
        description: 'Lista de clientes retornada com sucesso',
        type: PaginatedClientResponseDto,
      }),
    ),

  findOne: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar um cliente pelo ID' }),
      ApiOkResponse({
        description: 'Dados do cliente retornados com sucesso',
        type: ClientResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do cliente' }),
    ),

  findByPhone: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar um cliente pelo telefone' }),
      ApiOkResponse({
        description: 'Dados do cliente retornados com sucesso',
        type: ClientResponseDto,
      }),
      ApiParam({ name: 'phone', description: 'Telefone do cliente' }),
    ),

  update: () =>
    applyDecorators(
      ApiOperation({ summary: 'Atualizar um cliente' }),
      ApiOkResponse({
        description: 'Cliente atualizado com sucesso',
        type: ClientResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do cliente' }),
    ),

  remove: () =>
    applyDecorators(
      ApiOperation({ summary: 'Remover um cliente' }),
      ApiOkResponse({ description: 'Cliente removido com sucesso' }),
      ApiParam({ name: 'id', description: 'ID do cliente' }),
    ),

  getRecord: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Prontuário do cliente',
        description:
          'Retorna dados completos do cliente incluindo histórico de agendamentos, respostas de triagem e reclamações.',
      }),
      ApiOkResponse({
        description: 'Prontuário retornado com sucesso',
        type: ClientRecordResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do cliente' }),
    ),
};
