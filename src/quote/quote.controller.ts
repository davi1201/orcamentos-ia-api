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

  @Post('drafts')
  async createDraft(
    @CurrentTenant() tenantId: string,
    @Body() dto: CreateQuoteDraftDto,
  ) {
    return this.quoteService.createDraft(tenantId, dto);
  }

  @Post('drafts/calculate')
  calculate(@Body() dto: CalculateQuoteDto) {
    return this.quoteService.calculate(dto);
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
}
