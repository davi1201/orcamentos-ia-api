import { applyDecorators } from '@nestjs/common';
import { ApiOperation, ApiOkResponse, ApiParam } from '@nestjs/swagger';
import { BusinessCategoryResponseDto } from './dto/business-category-response.dto';
import { BusinessTypeResponseDto } from './dto/business-type-response.dto';

export const BusinessInfoDocs = {
  findAllCategories: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar todas as categorias de negócio' }),
      ApiOkResponse({
        description: 'Lista retornada com sucesso',
        type: [BusinessCategoryResponseDto],
      }),
    ),

  findAllTypes: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar todos os tipos de negócio' }),
      ApiOkResponse({
        description: 'Lista retornada com sucesso',
        type: [BusinessTypeResponseDto],
      }),
    ),

  findTypesByCategory: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar tipos de negócio por categoria' }),
      ApiOkResponse({
        description: 'Lista retornada com sucesso',
        type: [BusinessTypeResponseDto],
      }),
      ApiParam({ name: 'id', description: 'ID da categoria' }),
    ),
};
