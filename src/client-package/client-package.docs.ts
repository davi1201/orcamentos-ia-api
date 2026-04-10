import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiParam,
} from '@nestjs/swagger';
import { ClientPackageResponseDto } from './dto/client-package-response.dto';

export const ClientPackageDocs = {
  buyPackage: () =>
    applyDecorators(
      ApiOperation({ summary: 'Vender/Atribuir um pacote a um cliente' }),
      ApiCreatedResponse({
        description: 'Venda registrada com sucesso',
        type: ClientPackageResponseDto,
      }),
    ),

  findClientActivePackages: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar pacotes ativos de um cliente' }),
      ApiOkResponse({
        description: 'Lista retornada com sucesso',
        type: [ClientPackageResponseDto],
      }),
      ApiParam({ name: 'clientId', description: 'ID do cliente' }),
    ),

  findOne: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar detalhes de um pacote de cliente' }),
      ApiOkResponse({
        description: 'Dados retornados com sucesso',
        type: ClientPackageResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID da venda do pacote' }),
    ),

  cancelPackage: () =>
    applyDecorators(
      ApiOperation({ summary: 'Cancelar um pacote de cliente' }),
      ApiOkResponse({
        description: 'Pacote cancelado com sucesso',
        type: ClientPackageResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID da venda do pacote' }),
    ),
};
