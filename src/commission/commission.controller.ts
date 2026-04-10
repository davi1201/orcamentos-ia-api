import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CommissionService } from './commission.service';
import {
  CreateCommissionConfigDto,
  UpdateCommissionConfigDto,
  CreateServiceOverrideDto,
  BatchPayDto,
} from './dto/commission.dto';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';

@ApiTags('Comissões')
@ApiBearerAuth()
@Controller('commissions')
@UseGuards(ClerkAuthGuard)
export class CommissionController {
  constructor(private readonly commissionService: CommissionService) {}

  // ── Config ─────────────────────────────────────────────────────

  @Post('config')
  createConfig(
    @CurrentTenant() tenantId: string,
    @Body() dto: CreateCommissionConfigDto,
  ) {
    return this.commissionService.createConfig(tenantId, dto);
  }

  @Get('config')
  findAllConfigs(@CurrentTenant() tenantId: string) {
    return this.commissionService.findAllConfigs(tenantId);
  }

  @Get('config/professional/:professionalId')
  findConfigByProfessional(
    @CurrentTenant() tenantId: string,
    @Param('professionalId') professionalId: string,
  ) {
    return this.commissionService.findConfigByProfessional(
      tenantId,
      professionalId,
    );
  }

  @Patch('config/:id')
  updateConfig(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdateCommissionConfigDto,
  ) {
    return this.commissionService.updateConfig(tenantId, id, dto);
  }

  @Delete('config/:id')
  deleteConfig(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.commissionService.deleteConfig(tenantId, id);
  }

  // ── Service Overrides ──────────────────────────────────────────

  @Post('config/:configId/overrides')
  addServiceOverride(
    @CurrentTenant() tenantId: string,
    @Param('configId') configId: string,
    @Body() dto: CreateServiceOverrideDto,
  ) {
    return this.commissionService.addServiceOverride(tenantId, configId, dto);
  }

  @Delete('config/:configId/overrides/:serviceId')
  removeServiceOverride(
    @CurrentTenant() tenantId: string,
    @Param('configId') configId: string,
    @Param('serviceId') serviceId: string,
  ) {
    return this.commissionService.removeServiceOverride(
      tenantId,
      configId,
      serviceId,
    );
  }

  // ── Records ────────────────────────────────────────────────────

  @Get('records')
  findRecords(
    @CurrentTenant() tenantId: string,
    @Query('professionalId') professionalId?: string,
    @Query('status') status?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.commissionService.findRecords(tenantId, {
      professionalId,
      status,
      startDate,
      endDate,
    });
  }

  @Get('summary')
  getSummary(
    @CurrentTenant() tenantId: string,
    @Query('professionalId') professionalId?: string,
  ) {
    return this.commissionService.getSummary(tenantId, professionalId);
  }

  @Post('records/approve')
  batchApprove(@CurrentTenant() tenantId: string, @Body() dto: BatchPayDto) {
    return this.commissionService.batchApprove(tenantId, dto.recordIds);
  }

  @Post('records/pay')
  batchPay(@CurrentTenant() tenantId: string, @Body() dto: BatchPayDto) {
    return this.commissionService.batchPay(tenantId, dto.recordIds);
  }
}
