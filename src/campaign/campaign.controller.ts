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
import { CampaignService } from './campaign.service';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { UpdateCampaignDto } from './dto/update-campaign.dto';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { CampaignDocs } from './campaign.docs';

@ApiTags('Campanhas')
@ApiBearerAuth()
@Controller('campaigns')
@UseGuards(ClerkAuthGuard)
export class CampaignController {
  constructor(private readonly campaignService: CampaignService) {}

  @Post()
  @CampaignDocs.create()
  create(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreateCampaignDto,
  ) {
    return this.campaignService.create(tenantId, createDto);
  }

  @Get()
  @CampaignDocs.findAll()
  findAll(@CurrentTenant() tenantId: string, @Query('status') status?: string) {
    return this.campaignService.findAll(tenantId, status);
  }

  @Get('target-count')
  @CampaignDocs.getTargetCount()
  getTargetCount(
    @CurrentTenant() tenantId: string,
    @Query('segmentType') segmentType: string,
    @Query('segmentTag') segmentTag?: string,
  ) {
    return this.campaignService.getTargetCount(
      tenantId,
      segmentType,
      segmentTag,
    );
  }

  @Get(':id')
  @CampaignDocs.findOne()
  findOne(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.campaignService.findOne(tenantId, id);
  }

  @Patch(':id')
  @CampaignDocs.update()
  update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() updateDto: UpdateCampaignDto,
  ) {
    return this.campaignService.update(tenantId, id, updateDto);
  }

  @Patch(':id/schedule')
  @CampaignDocs.schedule()
  schedule(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body('scheduledAt') scheduledAt: string,
  ) {
    return this.campaignService.schedule(tenantId, id, scheduledAt);
  }

  @Patch(':id/cancel')
  @CampaignDocs.cancel()
  cancel(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.campaignService.cancel(tenantId, id);
  }

  @Delete(':id')
  @CampaignDocs.remove()
  remove(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.campaignService.remove(tenantId, id);
  }
}
