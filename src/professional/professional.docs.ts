import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiParam,
} from '@nestjs/swagger';
import {
  ProfessionalResponseDto,
  PaginatedProfessionalResponseDto,
} from './dto/professional-response.dto';

export const ProfessionalDocs = {
  create: () =>
    applyDecorators(
      ApiOperation({ summary: 'Criar um novo profissional' }),
      ApiCreatedResponse({
        description: 'Profissional criado com sucesso',
        type: ProfessionalResponseDto,
      }),
    ),

  findAll: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar todos os profissionais' }),
      ApiOkResponse({
        description: 'Lista de profissionais retornada com sucesso',
        type: PaginatedProfessionalResponseDto,
      }),
    ),

  findOne: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar um profissional pelo ID' }),
      ApiOkResponse({
        description: 'Dados do profissional retornados com sucesso',
        type: ProfessionalResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do profissional' }),
    ),

  update: () =>
    applyDecorators(
      ApiOperation({ summary: 'Atualizar um profissional' }),
      ApiOkResponse({
        description: 'Profissional atualizado com sucesso',
        type: ProfessionalResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do profissional' }),
    ),

  remove: () =>
    applyDecorators(
      ApiOperation({ summary: 'Remover um profissional' }),
      ApiOkResponse({ description: 'Profissional removido com sucesso' }),
      ApiParam({ name: 'id', description: 'ID do profissional' }),
    ),
};
