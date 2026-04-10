import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiParam,
} from '@nestjs/swagger';
import { ServicePackageResponseDto } from './dto/service-package-response.dto';

export const ServicePackageDocs = {
  create: () =>
    applyDecorators(
      ApiOperation({ summary: 'Criar uma nova oferta de pacote de serviços' }),
      ApiCreatedResponse({
        description: 'Oferta criada com sucesso',
        type: ServicePackageResponseDto,
      }),
    ),

  findAll: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar todas as ofertas de pacotes' }),
      ApiOkResponse({
        description: 'Lista retornada com sucesso',
        type: [ServicePackageResponseDto],
      }),
    ),

  findOne: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar detalhes de uma oferta de pacote' }),
      ApiOkResponse({
        description: 'Dados retornados com sucesso',
        type: ServicePackageResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID da oferta do pacote' }),
    ),

  update: () =>
    applyDecorators(
      ApiOperation({ summary: 'Atualizar uma oferta de pacote' }),
      ApiOkResponse({
        description: 'Oferta atualizada com sucesso',
        type: ServicePackageResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID da oferta do pacote' }),
    ),

  remove: () =>
    applyDecorators(
      ApiOperation({ summary: 'Remover uma oferta de pacote' }),
      ApiOkResponse({
        description: 'Oferta removida com sucesso',
        type: ServicePackageResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID da oferta do pacote' }),
    ),
};
