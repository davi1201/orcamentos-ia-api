import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { BusinessHourResponseDto } from '../professional/dto/professional-response.dto';
import {
  ScheduleBlockResponseDto,
  AvailableSlotResponseDto,
} from './dto/schedule-response.dto';

export const ScheduleDocs = {
  createBusinessHour: () =>
    applyDecorators(
      ApiOperation({ summary: 'Configurar horário de atendimento' }),
      ApiCreatedResponse({
        description: 'Horário configurado com sucesso',
        type: [BusinessHourResponseDto],
      }),
    ),

  findAllBusinessHours: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar horários de atendimento' }),
      ApiOkResponse({
        description: 'Lista retornada com sucesso',
        type: [BusinessHourResponseDto],
      }),
      ApiQuery({ name: 'professionalId', required: false }),
    ),

  updateBusinessHour: () =>
    applyDecorators(
      ApiOperation({ summary: 'Atualizar um horário de atendimento' }),
      ApiOkResponse({
        description: 'Horário atualizado com sucesso',
        type: BusinessHourResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do horário' }),
    ),

  removeBusinessHour: () =>
    applyDecorators(
      ApiOperation({ summary: 'Remover um horário de atendimento' }),
      ApiOkResponse({
        description: 'Horário removido com sucesso',
        type: BusinessHourResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do horário' }),
    ),

  createScheduleBlock: () =>
    applyDecorators(
      ApiOperation({ summary: 'Bloquear um horário na agenda' }),
      ApiCreatedResponse({
        description: 'Bloqueio criado com sucesso',
        type: ScheduleBlockResponseDto,
      }),
    ),

  findAllScheduleBlocks: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar bloqueios de agenda' }),
      ApiOkResponse({
        description: 'Lista retornada com sucesso',
        type: [ScheduleBlockResponseDto],
      }),
      ApiQuery({ name: 'professionalId', required: false }),
      ApiQuery({ name: 'startDate', required: false }),
      ApiQuery({ name: 'endDate', required: false }),
    ),

  removeScheduleBlock: () =>
    applyDecorators(
      ApiOperation({ summary: 'Remover um bloqueio de agenda' }),
      ApiOkResponse({
        description: 'Bloqueio removido com sucesso',
        type: ScheduleBlockResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do bloqueio' }),
    ),

  getAvailableSlots: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar horários disponíveis (v2)' }),
      ApiOkResponse({
        description: 'Slots retornados com sucesso',
        type: [AvailableSlotResponseDto],
      }),
      ApiQuery({ name: 'serviceId', required: true }),
      ApiQuery({ name: 'date', required: true }),
      ApiQuery({ name: 'professionalId', required: false }),
    ),
};
