import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { CampaignResponseDto } from './dto/campaign-response.dto';

export const CampaignDocs = {
  create: () =>
    applyDecorators(
      ApiOperation({ summary: 'Criar uma nova campanha' }),
      ApiCreatedResponse({
        description: 'Campanha criada com sucesso',
        type: CampaignResponseDto,
      }),
    ),

  findAll: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar campanhas' }),
      ApiOkResponse({
        description: 'Lista retornada com sucesso',
        type: [CampaignResponseDto],
      }),
      ApiQuery({ name: 'status', required: false }),
    ),

  getTargetCount: () =>
    applyDecorators(
      ApiOperation({ summary: 'Obter contagem de público-alvo' }),
      ApiOkResponse({
        description: 'Contagem retornada com sucesso',
        type: Number,
      }),
      ApiQuery({ name: 'segmentType', required: true }),
      ApiQuery({ name: 'segmentTag', required: false }),
    ),

  findOne: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar campanha pelo ID' }),
      ApiOkResponse({
        description: 'Campanha retornada com sucesso',
        type: CampaignResponseDto,
      }),
      ApiParam({ name: 'id' }),
    ),

  update: () =>
    applyDecorators(
      ApiOperation({ summary: 'Atualizar uma campanha' }),
      ApiOkResponse({
        description: 'Campanha atualizada com sucesso',
        type: CampaignResponseDto,
      }),
      ApiParam({ name: 'id' }),
    ),

  schedule: () =>
    applyDecorators(
      ApiOperation({ summary: 'Agendar disparo de campanha' }),
      ApiOkResponse({
        description: 'Agendamento realizado com sucesso',
        type: CampaignResponseDto,
      }),
      ApiParam({ name: 'id' }),
    ),

  cancel: () =>
    applyDecorators(
      ApiOperation({ summary: 'Cancelar agendamento de campanha' }),
      ApiOkResponse({
        description: 'Cancelamento realizado com sucesso',
        type: CampaignResponseDto,
      }),
      ApiParam({ name: 'id' }),
    ),

  remove: () =>
    applyDecorators(
      ApiOperation({ summary: 'Remover uma campanha' }),
      ApiOkResponse({
        description: 'Campanha removida com sucesso',
        type: CampaignResponseDto,
      }),
      ApiParam({ name: 'id' }),
    ),
};
