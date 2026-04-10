import {
  Controller,
  Get,
  Put,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AiUsageService } from './ai-usage.service';
import { ClerkAuthGuard } from 'src/auth/clerk.guard';

@Controller('ai-usage')
@UseGuards(ClerkAuthGuard)
export class AiUsageController {
  constructor(private readonly aiUsageService: AiUsageService) {}

  @Get(':tenantId/summary')
  async getSummary(@Param('tenantId') tenantId: string) {
    return this.aiUsageService.getMonthlySummary(tenantId);
  }

  @Get(':tenantId/monthly')
  async getDailyBreakdown(@Param('tenantId') tenantId: string) {
    return this.aiUsageService.getDailyBreakdown(tenantId);
  }

  @Get(':tenantId/conversations')
  async getTopConversations(
    @Param('tenantId') tenantId: string,
    @Query('limit') limit?: string,
  ) {
    return this.aiUsageService.getTopConversations(
      tenantId,
      limit ? parseInt(limit, 10) : 10,
    );
  }

  @Put(':tenantId/limit')
  async updateLimit(
    @Param('tenantId') tenantId: string,
    @Body() body: { tokenLimit: number | null },
  ) {
    await this.aiUsageService.updateLimit(tenantId, body.tokenLimit);
    return { success: true };
  }
}
