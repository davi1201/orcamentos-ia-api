import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Query,
} from '@nestjs/common';
import { PaymentService } from './payment.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { UpdatePaymentDto } from './dto/update-payment.dto';
import {
  GetPaymentsFilterDto,
  GetPaymentSummaryFilterDto,
} from './dto/payment-filters.dto';
import {
  PaymentResponseDto,
  PaginatedPaymentResponseDto,
  PaymentSummaryResponseDto,
} from './dto/payment-response.dto';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { PaymentDocs } from './payment.docs';

@ApiTags('Pagamentos')
@ApiBearerAuth()
@Controller('payments')
@UseGuards(ClerkAuthGuard)
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @Post()
  @PaymentDocs.create()
  async create(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreatePaymentDto,
  ): Promise<PaymentResponseDto> {
    return this.paymentService.create(tenantId, createDto);
  }

  @Get()
  @PaymentDocs.findAll()
  async findAll(
    @CurrentTenant() tenantId: string,
    @Query() filters: GetPaymentsFilterDto,
  ): Promise<PaginatedPaymentResponseDto> {
    return this.paymentService.findAll(tenantId, filters);
  }

  @Get('summary')
  @PaymentDocs.getSummary()
  async getSummary(
    @CurrentTenant() tenantId: string,
    @Query() filters: GetPaymentSummaryFilterDto,
  ): Promise<PaymentSummaryResponseDto> {
    return this.paymentService.getSummary(
      tenantId,
      filters.startDate,
      filters.endDate,
    );
  }

  @Get('balance')
  @PaymentDocs.getBalance()
  async getBalance(@CurrentTenant() tenantId: string) {
    return this.paymentService.getFinanceBalance(tenantId);
  }

  @Get(':id')
  @PaymentDocs.findOne()
  async findOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<PaymentResponseDto> {
    return this.paymentService.findOne(tenantId, id);
  }

  @Patch(':id')
  @PaymentDocs.update()
  async update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() updateDto: UpdatePaymentDto,
  ): Promise<PaymentResponseDto> {
    return this.paymentService.update(tenantId, id, updateDto);
  }

  @Patch(':id/pay')
  @PaymentDocs.markAsPaid()
  async markAsPaid(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<PaymentResponseDto> {
    return this.paymentService.markAsPaid(tenantId, id);
  }

  @Patch(':id/refund')
  @PaymentDocs.refund()
  async refund(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<PaymentResponseDto> {
    return this.paymentService.refund(tenantId, id);
  }

  @Delete(':id')
  @PaymentDocs.remove()
  async remove(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<any> {
    return this.paymentService.remove(tenantId, id);
  }
}
