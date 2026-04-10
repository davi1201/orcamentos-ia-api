import { applyDecorators } from '@nestjs/common';
import { ApiOperation, ApiOkResponse } from '@nestjs/swagger';
import {
  PaginatedAutomationResponseDto,
  AutomationStatsResponseDto,
} from './dto/automation-response.dto';

export const AutomationDocs = {
  findAll: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar logs de automação com filtros' }),
      ApiOkResponse({
        description: 'Lista de logs retornada com sucesso',
        type: PaginatedAutomationResponseDto,
      }),
    ),

  getStats: () =>
    applyDecorators(
      ApiOperation({ summary: 'Obter estatísticas de automação' }),
      ApiOkResponse({
        description: 'Estatísticas retornadas com sucesso',
        type: AutomationStatsResponseDto,
      }),
    ),
};
