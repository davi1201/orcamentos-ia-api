import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiParam,
  ApiBody,
} from '@nestjs/swagger';
import {
  AppointmentResponseDto,
  PaginatedAppointmentResponseDto,
} from './dto/appointment-response.dto';
import { CancelAppointmentDto } from './dto/cancel-appointment.dto';

export const AppointmentDocs = {
  create: () =>
    applyDecorators(
      ApiOperation({ summary: 'Criar um novo agendamento' }),
      ApiCreatedResponse({
        description: 'Agendamento criado com sucesso',
        type: AppointmentResponseDto,
      }),
      ApiBadRequestResponse({ description: 'Dados de entrada inválidos' }),
    ),

  findAll: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar todos os agendamentos com filtros' }),
      ApiOkResponse({
        description: 'Lista de agendamentos retornada com sucesso',
        type: PaginatedAppointmentResponseDto,
      }),
    ),

  getAvailableSlots: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar horários disponíveis' }),
      ApiOkResponse({
        description: 'Slots de horários disponíveis retornados com sucesso',
        // Aqui o retorno é dinâmico (array de strings), deixamos como está ou definimos um DTO
      }),
    ),

  findOne: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar um agendamento pelo ID' }),
      ApiOkResponse({
        description: 'Dados do agendamento retornados com sucesso',
        type: AppointmentResponseDto,
      }),
      ApiNotFoundResponse({ description: 'Agendamento não encontrado' }),
      ApiParam({ name: 'id', description: 'ID do agendamento' }),
    ),

  update: () =>
    applyDecorators(
      ApiOperation({ summary: 'Atualizar um agendamento' }),
      ApiOkResponse({
        description: 'Agendamento atualizado com sucesso',
        type: AppointmentResponseDto,
      }),
      ApiNotFoundResponse({ description: 'Agendamento não encontrado' }),
      ApiParam({ name: 'id', description: 'ID do agendamento' }),
    ),

  cancel: () =>
    applyDecorators(
      ApiOperation({
        summary: 'Cancelar um agendamento',
        description:
          'Cancela o agendamento, restaura saldo de pacote se aplicável, ' +
          'remove do Google Calendar e opcionalmente notifica o cliente via WhatsApp.',
      }),
      ApiParam({ name: 'id', description: 'ID do agendamento' }),
      ApiBody({ type: CancelAppointmentDto }),
      ApiOkResponse({
        description: 'Agendamento cancelado com sucesso',
        type: AppointmentResponseDto,
      }),
      ApiNotFoundResponse({ description: 'Agendamento não encontrado' }),
    ),

  confirm: () =>
    applyDecorators(
      ApiOperation({ summary: 'Confirmar um agendamento' }),
      ApiOkResponse({
        description: 'Agendamento confirmado com sucesso',
        type: AppointmentResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do agendamento' }),
    ),

  complete: () =>
    applyDecorators(
      ApiOperation({ summary: 'Finalizar um agendamento com pagamento' }),
      ApiOkResponse({
        description: 'Agendamento finalizado com sucesso',
        type: AppointmentResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do agendamento' }),
    ),

  remove: () =>
    applyDecorators(
      ApiOperation({ summary: 'Remover um agendamento' }),
      ApiOkResponse({ description: 'Agendamento removido com sucesso' }),
      ApiParam({ name: 'id', description: 'ID do agendamento' }),
    ),
};
