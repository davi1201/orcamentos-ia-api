import { applyDecorators } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import {
  CreatePublicBookingAppointmentDto,
  PublicBookingAppointmentCreatedDto,
  PublicBookingAvailableSlotDto,
  PublicBookingServiceItemDto,
} from './dto/public-booking.dto';

export const PublicBookingDocs = {
  listServices: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Listar serviços públicos para autoagendamento por slug',
      }),
      ApiParam({ name: 'slug', description: 'Slug público do tenant' }),
      ApiOkResponse({
        description: 'Serviços ativos e agendáveis retornados com sucesso.',
        type: PublicBookingServiceItemDto,
        isArray: true,
        schema: {
          example: [
            {
              id: '2a4c5d8e-8f4e-4af4-9f7f-6d9f97d3c120',
              name: 'Consulta de avaliação',
              durationMin: 60,
              price: 150,
              color: '#2563EB',
            },
          ],
        },
      }),
      ApiNotFoundResponse({
        description: 'Link de agendamento não encontrado.',
      }),
      ApiTooManyRequestsResponse({
        description:
          'Muitas consultas em sequência. Tente novamente em instantes.',
      }),
    ),

  listAvailableSlots: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Listar horários públicos disponíveis por serviço e data',
      }),
      ApiParam({ name: 'slug', description: 'Slug público do tenant' }),
      ApiQuery({
        name: 'serviceId',
        required: true,
        description: 'UUID do serviço a ser agendado',
        example: '2a4c5d8e-8f4e-4af4-9f7f-6d9f97d3c120',
      }),
      ApiQuery({
        name: 'date',
        required: true,
        description: 'Data no formato YYYY-MM-DD',
        example: '2026-04-09',
      }),
      ApiOkResponse({
        description: 'Horários disponíveis retornados com sucesso.',
        type: PublicBookingAvailableSlotDto,
        isArray: true,
        schema: {
          example: [
            {
              datetime: '2026-04-09T14:00:00-03:00',
              time: '14:00',
              professionalName: 'Dra. Márcia Moss',
            },
            {
              datetime: '2026-04-09T14:30:00-03:00',
              time: '14:30',
            },
          ],
        },
      }),
      ApiNotFoundResponse({
        description: 'Link de agendamento ou serviço não encontrado.',
      }),
      ApiBadRequestResponse({
        description: 'Parâmetros inválidos para consulta de disponibilidade.',
      }),
      ApiTooManyRequestsResponse({
        description:
          'Muitas consultas de horários em sequência. Tente novamente em instantes.',
      }),
    ),

  createAppointment: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Criar agendamento público por link',
      }),
      ApiParam({ name: 'slug', description: 'Slug público do tenant' }),
      ApiBody({
        type: CreatePublicBookingAppointmentDto,
        examples: {
          exemplo: {
            value: {
              serviceId: '2a4c5d8e-8f4e-4af4-9f7f-6d9f97d3c120',
              startAt: '2026-04-09T14:00:00-03:00',
              attendeeName: 'Davi Alves',
              attendeePhone: '554499181756',
              notes: 'Primeira consulta pelo link público.',
            },
          },
        },
      }),
      ApiCreatedResponse({
        description: 'Agendamento criado com sucesso.',
        type: PublicBookingAppointmentCreatedDto,
        schema: {
          example: {
            appointmentId: '6b9018df-8364-4ee6-b08a-ec78933bfa61',
            status: 'SCHEDULED',
            startAt: '2026-04-09T14:00:00-03:00',
            endAt: '2026-04-09T15:00:00-03:00',
            professionalName: 'Dra. Márcia Moss',
            serviceName: 'Consulta de avaliação',
          },
        },
      }),
      ApiNotFoundResponse({
        description: 'Link de agendamento ou serviço não encontrado.',
      }),
      ApiBadRequestResponse({
        description: 'Slot inválido ou payload inconsistente para agendamento.',
      }),
      ApiTooManyRequestsResponse({
        description:
          'Muitas tentativas de agendamento. Aguarde antes de tentar novamente.',
      }),
    ),
};
