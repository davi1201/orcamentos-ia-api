import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiParam,
} from '@nestjs/swagger';
import {
  ServiceResponseDto,
  PaginatedServiceResponseDto,
} from './dto/service-response.dto';
import { LinkServicesCategoriesResponseDto } from './dto/link-services-categories.dto';

export const ServiceDocs = {
  create: () =>
    applyDecorators(
      ApiOperation({ summary: 'Criar um novo serviço' }),
      ApiCreatedResponse({
        description: 'Serviço criado com sucesso',
        type: ServiceResponseDto,
      }),
    ),

  findAll: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar todos os serviços' }),
      ApiOkResponse({
        description: 'Lista de serviços retornada com sucesso',
        type: PaginatedServiceResponseDto,
      }),
    ),

  findOne: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar um serviço pelo ID' }),
      ApiOkResponse({
        description: 'Dados do serviço retornados com sucesso',
        type: ServiceResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do serviço' }),
    ),

  update: () =>
    applyDecorators(
      ApiOperation({ summary: 'Atualizar um serviço' }),
      ApiOkResponse({
        description: 'Serviço atualizado com sucesso',
        type: ServiceResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do serviço' }),
    ),

  remove: () =>
    applyDecorators(
      ApiOperation({ summary: 'Remover um serviço' }),
      ApiOkResponse({ description: 'Serviço removido com sucesso' }),
      ApiParam({ name: 'id', description: 'ID do serviço' }),
    ),

  linkCategories: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Associar múltiplos serviços a múltiplas categorias em lote',
      }),
      ApiOkResponse({
        description: 'Vínculos processados com sucesso',
        type: LinkServicesCategoriesResponseDto,
      }),
    ),
};
