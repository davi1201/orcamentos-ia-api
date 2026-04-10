import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { DashboardDocs } from './dashboard.docs';
import { DashboardStatsResponseDto } from './dto/dashboard-response.dto';

@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
@UseGuards(ClerkAuthGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('stats')
  @DashboardDocs.getStats()
  async getStats(
    @CurrentTenant() tenantId: string,
    @Query('period') period?: 'day' | 'month',
    @Query('date') date?: string,
  ): Promise<DashboardStatsResponseDto> {
    return this.dashboardService.getStats(tenantId, period, date) as any;
  }
}
