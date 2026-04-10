import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
} from '@nestjs/common';
import { TenantFaqInfoService } from './tenant-faq-info.service';
import {
  CreateTenantFaqInfoDto,
  UpdateTenantFaqInfoDto,
  TenantFaqInfoResponseDto,
  FaqQuestionSuggestionResponseDto,
} from './dto/tenant-faq-info.dto';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';

@ApiTags('FAQ - Informações do Negócio')
@ApiBearerAuth()
@Controller('tenant-faq-info')
@UseGuards(ClerkAuthGuard)
export class TenantFaqInfoController {
  constructor(private readonly service: TenantFaqInfoService) {}

  @Get()
  @ApiOperation({ summary: 'Lista todas as informações FAQ do tenant' })
  async findAll(
    @CurrentTenant() tenantId: string,
  ): Promise<TenantFaqInfoResponseDto[]> {
    return this.service.findAll(tenantId);
  }

  @Get('suggestions')
  @ApiOperation({
    summary: 'Lista perguntas sugeridas de FAQ para o business type do tenant',
  })
  async findSuggestions(
    @CurrentTenant() tenantId: string,
  ): Promise<FaqQuestionSuggestionResponseDto[]> {
    return this.service.findQuestionSuggestionsByTenantBusinessType(tenantId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Busca uma informação FAQ por ID' })
  async findOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<TenantFaqInfoResponseDto> {
    return this.service.findOne(tenantId, id);
  }

  @Post()
  @ApiOperation({
    summary: 'Cria nova informação FAQ (ex: formas de pagamento, convênios)',
  })
  async create(
    @CurrentTenant() tenantId: string,
    @Body() dto: CreateTenantFaqInfoDto,
  ): Promise<TenantFaqInfoResponseDto> {
    return this.service.create(tenantId, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Atualiza uma informação FAQ' })
  async update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdateTenantFaqInfoDto,
  ): Promise<TenantFaqInfoResponseDto> {
    return this.service.update(tenantId, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Remove uma informação FAQ' })
  async remove(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<void> {
    await this.service.remove(tenantId, id);
  }
}
