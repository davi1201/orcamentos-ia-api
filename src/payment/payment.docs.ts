import { applyDecorators } from '@nestjs/common';
import {
  ApiOperation,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiParam,
} from '@nestjs/swagger';
import {
  PaymentResponseDto,
  PaginatedPaymentResponseDto,
  PaymentSummaryResponseDto,
  FinanceBalanceResponseDto,
} from './dto/payment-response.dto';

export const PaymentDocs = {
  create: () =>
    applyDecorators(
      ApiOperation({ summary: 'Criar um novo pagamento' }),
      ApiCreatedResponse({
        description: 'Pagamento criado com sucesso',
        type: PaymentResponseDto,
      }),
    ),

  findAll: () =>
    applyDecorators(
      ApiOperation({ summary: 'Listar todos os pagamentos com filtros' }),
      ApiOkResponse({
        description: 'Lista de pagamentos retornada com sucesso',
        type: PaginatedPaymentResponseDto,
      }),
    ),

  getSummary: () =>
    applyDecorators(
      ApiOperation({ summary: 'Obter resumo financeiro do período' }),
      ApiOkResponse({
        description: 'Resumo retornado com sucesso',
        type: PaymentSummaryResponseDto,
      }),
    ),

  getBalance: () =>
    applyDecorators(
      ApiOperation({ summary: 'Obter saldo financeiro atual' }),
      ApiOkResponse({
        description: 'Saldo retornado com sucesso',
        type: FinanceBalanceResponseDto,
      }),
    ),

  findOne: () =>
    applyDecorators(
      ApiOperation({ summary: 'Buscar um pagamento pelo ID' }),
      ApiOkResponse({
        description: 'Dados do pagamento retornados com sucesso',
        type: PaymentResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do pagamento' }),
    ),

  update: () =>
    applyDecorators(
      ApiOperation({ summary: 'Atualizar um pagamento' }),
      ApiOkResponse({
        description: 'Pagamento atualizado com sucesso',
        type: PaymentResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do pagamento' }),
    ),

  markAsPaid: () =>
    applyDecorators(
      ApiOperation({ summary: 'Marcar pagamento como pago manualmente' }),
      ApiOkResponse({
        description: 'Status atualizado com sucesso',
        type: PaymentResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do pagamento' }),
    ),

  refund: () =>
    applyDecorators(
      ApiOperation({ summary: 'Reembolsar um pagamento' }),
      ApiOkResponse({
        description: 'Reembolso processado com sucesso',
        type: PaymentResponseDto,
      }),
      ApiParam({ name: 'id', description: 'ID do pagamento' }),
    ),

  remove: () =>
    applyDecorators(
      ApiOperation({ summary: 'Remover um pagamento' }),
      ApiOkResponse({ description: 'Pagamento removido com sucesso' }),
      ApiParam({ name: 'id', description: 'ID do pagamento' }),
    ),
};
