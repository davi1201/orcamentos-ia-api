import { applyDecorators } from '@nestjs/common';
import { ApiOperation, ApiOkResponse, ApiQuery } from '@nestjs/swagger';
import { DashboardStatsResponseDto } from './dto/dashboard-response.dto';

export const DashboardDocs = {
  getStats: () =>
    applyDecorators(
      ApiOperation({ summary: 'Obter estatísticas gerais do dashboard' }),
      ApiOkResponse({
        description: 'Estatísticas retornadas com sucesso',
        type: DashboardStatsResponseDto,
      }),
      ApiQuery({ name: 'period', required: false, enum: ['day', 'month'] }),
      ApiQuery({
        name: 'date',
        required: false,
        description: 'Data base para estatísticas',
      }),
    ),
};
