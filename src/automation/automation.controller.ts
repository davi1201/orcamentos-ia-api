import { Controller, Get, UseGuards, Query } from '@nestjs/common';
import { AutomationService } from './automation.service';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { AutomationDocs } from './automation.docs';
import {
  PaginatedAutomationResponseDto,
  AutomationStatsResponseDto,
} from './dto/automation-response.dto';

@ApiTags('Automações')
@ApiBearerAuth()
@Controller('automations')
@UseGuards(ClerkAuthGuard)
export class AutomationController {
  constructor(private readonly automationService: AutomationService) {}

  @Get()
  @AutomationDocs.findAll()
  async findAll(
    @CurrentTenant() tenantId: string,
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ): Promise<PaginatedAutomationResponseDto> {
    return this.automationService.findAll(tenantId, {
      type,
      status,
      startDate,
      endDate,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 10,
    });
  }

  @Get('stats')
  @AutomationDocs.getStats()
  async getStats(
    @CurrentTenant() tenantId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ): Promise<AutomationStatsResponseDto> {
    return this.automationService.getStats(tenantId, startDate, endDate);
  }
}
