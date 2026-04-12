import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiParam,
} from '@nestjs/swagger';
import {
  TenantResponseDto,
  PaginatedTenantResponseDto,
} from './dto/tenant-response.dto';

export const TenantDocs = {
  getMe: () =>
    applyDecorators(
      ApiOperation({ summary: 'Obter dados da minha empresa (logada)' }),
      ApiOkResponse({
        description: 'Dados da empresa retornados com sucesso',
        type: TenantResponseDto,
      }),
    ),

  findAll: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar todos os tenants (Admin)' }),
      ApiOkResponse({
        description: 'Lista de tenants retornada com sucesso',
        type: PaginatedTenantResponseDto,
      }),
    ),

  findOne: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar um tenant pelo ID' }),
      ApiOkResponse({
        description: 'Dados do tenant retornados com sucesso',
        type: TenantResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do tenant' }),
    ),

  findBySlug: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar um tenant pelo slug (público)' }),
      ApiOkResponse({
        description: 'Dados da empresa retornados com sucesso',
        type: TenantResponseDto,
      }),
      ApiParam({ name: 'slug', description: 'Slug da empresa' }),
    ),

  findByClerkId: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar um tenant pelo Clerk ID' }),
      ApiOkResponse({
        description: 'Dados do tenant retornados com sucesso',
        type: TenantResponseDto,
      }),
      ApiParam({ name: 'clerkId', description: 'ID do usuário no Clerk' }),
    ),

  onboarding: () =>
    applyDecorators(
      ApiOperation({ summary: 'Concluir o onboarding da empresa' }),
      ApiOkResponse({
        description: 'Onboarding concluído com sucesso',
        type: TenantResponseDto,
      }),
      ApiBadRequestResponse({ description: 'Dados de endereço incompletos' }),
    ),

  resetWorkspace: () =>
    applyDecorators(
      ApiOperation({
        summary:
          'Resetar workspace do tenant em ambiente de desenvolvimento (mantem apenas tenant e tenant_users)',
      }),
      ApiOkResponse({
        description: 'Workspace resetado com sucesso.',
      }),
      ApiBadRequestResponse({ description: 'Confirmacao invalida.' }),
    ),

  update: () =>
    applyDecorators(
      ApiOperation({ summary: 'Atualizar dados de um tenant' }),
      ApiOkResponse({
        description: 'Dados atualizados com sucesso',
        type: TenantResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do tenant' }),
    ),

  remove: () =>
    applyDecorators(
      ApiOperation({ summary: 'Remover um tenant' }),
      ApiOkResponse({ description: 'Tenant removido com sucesso' }),
      ApiParam({ name: 'id', description: 'ID do tenant' }),
    ),
};
