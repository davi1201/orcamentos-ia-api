import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { CreateQuoteFlowTemplateDto } from './dto/create-quote-flow-template.dto';
import { UpsertQuotePriceRuleDto } from './dto/upsert-quote-price-rule.dto';
import { CreateQuoteDraftDto } from './dto/create-quote-draft.dto';
import { ListQuoteDraftsQueryDto } from './dto/list-quote-drafts-query.dto';
import { UpdateQuoteStatusDto } from './dto/update-quote-status.dto';
import { QuoteService } from './quote.service';
import { CalculateQuoteDto } from './dto/calculate-quote.dto';
import { AdvanceQuoteConversationDto } from './dto/advance-quote-conversation.dto';
import { GenerateQuotePdfDto } from './dto/generate-quote-pdf.dto';
import { ApproveQuoteDto } from './dto/approve-quote.dto';
import { ScheduleQuoteDraftDto } from './dto/schedule-quote-draft.dto';
import { ListServiceVariantsQueryDto } from './dto/list-service-variants-query.dto';

@ApiTags('Pré-orçamentos')
@ApiBearerAuth()
@Controller('quote')
@UseGuards(ClerkAuthGuard)
export class QuoteController {
  constructor(private readonly quoteService: QuoteService) {}

  @Post('flows')
  async createFlowTemplate(
    @CurrentTenant() tenantId: string,
    @Body() dto: CreateQuoteFlowTemplateDto,
  ) {
    return this.quoteService.createFlowTemplate(tenantId, dto);
  }

  @Get('flows')
  async listFlowTemplates(@CurrentTenant() tenantId: string) {
    return this.quoteService.listFlowTemplates(tenantId);
  }

  @Post('flows/:id/validate')
  async validateFlowTemplate(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.quoteService.validateFlowTemplate(tenantId, id);
  }

  @Post('flows/presets/hvac/apply')
  async applyHvacPreset(@CurrentTenant() tenantId: string) {
    return this.quoteService.applyHvacPreset(tenantId);
  }

  @Post('flows/presets/installation/apply')
  async applyInstallationPreset(@CurrentTenant() tenantId: string) {
    return this.quoteService.applyInstallationPreset(tenantId);
  }

  @Post('price-rules')
  async upsertPriceRule(
    @CurrentTenant() tenantId: string,
    @Body() dto: UpsertQuotePriceRuleDto,
  ) {
    return this.quoteService.upsertPriceRule(tenantId, dto);
  }

  @Get('price-rules')
  async listPriceRules(@CurrentTenant() tenantId: string) {
    return this.quoteService.listPriceRules(tenantId);
  }

  @Get('service-variants')
  async listServiceVariants(
    @CurrentTenant() tenantId: string,
    @Query() query: ListServiceVariantsQueryDto,
  ) {
    return this.quoteService.listServiceVariants(tenantId, query.serviceId);
  }

  @Get('rollout/status')
  async getRolloutStatus(@CurrentTenant() tenantId: string) {
    return this.quoteService.getRolloutStatus(tenantId);
  }

  @Post('drafts')
  async createDraft(
    @CurrentTenant() tenantId: string,
    @Body() dto: CreateQuoteDraftDto,
  ) {
    return this.quoteService.createDraft(tenantId, dto);
  }

  @Post('drafts/calculate')
  calculate(@CurrentTenant() tenantId: string, @Body() dto: CalculateQuoteDto) {
    return this.quoteService.calculate(tenantId, dto);
  }

  @Get('drafts')
  async listDrafts(
    @CurrentTenant() tenantId: string,
    @Query() query: ListQuoteDraftsQueryDto,
  ) {
    return this.quoteService.listDrafts(tenantId, query);
  }

  @Get('drafts/:id')
  async findDraftById(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.quoteService.findDraftById(tenantId, id);
  }

  @Patch('drafts/:id/status')
  async updateStatus(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdateQuoteStatusDto,
  ) {
    return this.quoteService.updateStatus(tenantId, id, dto);
  }

  @Post('conversation/advance')
  async advanceConversation(
    @CurrentTenant() tenantId: string,
    @Body() dto: AdvanceQuoteConversationDto,
  ) {
    return this.quoteService.advanceConversation(tenantId, dto);
  }

  @Post('conversations/advance')
  async advanceConversationV2(
    @CurrentTenant() tenantId: string,
    @Body() dto: AdvanceQuoteConversationDto,
  ) {
    return this.quoteService.advanceConversation(tenantId, dto);
  }

  @Post('drafts/:id/pdf')
  async generatePdf(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: GenerateQuotePdfDto,
  ) {
    return this.quoteService.generatePdf(tenantId, id, dto);
  }

  @Post('drafts/:id/approve')
  async approveDraft(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: ApproveQuoteDto,
  ) {
    return this.quoteService.approveDraft(tenantId, id, dto);
  }

  @Post('drafts/:id/approve/tenant')
  async approveDraftByTenant(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: ApproveQuoteDto,
  ) {
    return this.quoteService.approveDraftByTenant(tenantId, id, dto);
  }

  @Post('drafts/:id/sent')
  async markDraftAsSentToCustomer(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: ApproveQuoteDto,
  ) {
    return this.quoteService.markDraftAsSentToCustomer(tenantId, id, dto);
  }

  @Post('drafts/:id/approve/customer')
  async approveDraftByCustomer(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: ApproveQuoteDto,
  ) {
    return this.quoteService.approveDraftByCustomer(tenantId, id, dto);
  }

  @Post('drafts/:id/schedule')
  async scheduleApprovedDraft(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: ScheduleQuoteDraftDto,
  ) {
    return this.quoteService.scheduleApprovedDraft(tenantId, id, dto);
  }
}
