import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { TenantService } from './tenant.service';
import { UpdateTenantDto } from './dto/update-tenant.dto';
import { ResetTenantWorkspaceDto } from './dto/reset-tenant-workspace.dto';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { TenantDocs } from './tenant.docs';
import {
  TenantResponseDto,
  PaginatedTenantResponseDto,
} from './dto/tenant-response.dto';
import { AsaasSubaccountService } from '../payment/asaas-subaccount.service';

@ApiTags('Tenant (Empresa)')
@Controller('tenants')
export class TenantController {
  constructor(
    private readonly tenantService: TenantService,
    private readonly asaasSubaccountService: AsaasSubaccountService,
  ) {}

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @TenantDocs.getMe()
  async getMe(@CurrentTenant() tenantId: string): Promise<TenantResponseDto> {
    return this.tenantService.findOne(tenantId) as any;
  }

  @Get()
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @TenantDocs.findAll()
  async findAll(): Promise<PaginatedTenantResponseDto> {
    return this.tenantService.findAll();
  }

  @Get(':id')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @TenantDocs.findOne()
  async findOne(@Param('id') id: string): Promise<TenantResponseDto> {
    return this.tenantService.findOne(id) as any;
  }

  @Get('slug/:slug')
  @TenantDocs.findBySlug()
  async findBySlug(@Param('slug') slug: string): Promise<TenantResponseDto> {
    return this.tenantService.findBySlug(slug) as any;
  }

  @Get('clerk/:clerkId')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @TenantDocs.findByClerkId()
  async findByClerkId(
    @Param('clerkId') clerkId: string,
  ): Promise<TenantResponseDto> {
    return this.tenantService.findByClerkId(clerkId) as any;
  }

  @Patch('onboarding')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @TenantDocs.onboarding()
  async onboarding(
    @CurrentTenant() tenantId: string,
    @Body() updateTenantDto: UpdateTenantDto,
  ): Promise<TenantResponseDto> {
    const { address, addressNumber, neighborhood, city } = updateTenantDto;

    if (!address || !addressNumber || !neighborhood || !city) {
      throw new BadRequestException(
        'Para concluir o onboarding, você deve informar o endereço completo (Rua, Número, Bairro e Cidade).',
      );
    }

    return this.tenantService.update(tenantId, {
      ...updateTenantDto,
      onboardingCompleted: true,
    }) as any;
  }

  @Post('me/reset-workspace')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @TenantDocs.resetWorkspace()
  async resetWorkspace(
    @CurrentTenant() tenantId: string,
    @Body() dto: ResetTenantWorkspaceDto,
  ): Promise<{
    success: true;
    tenantId: string;
    keptTables: string[];
    truncatedTablesCount: number;
  }> {
    if (dto.confirm !== 'RESET_WORKSPACE') {
      throw new BadRequestException('Confirmacao invalida para reset.');
    }

    return this.tenantService.resetWorkspaceKeepingTenant(tenantId) as any;
  }

  @Patch(':id')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @TenantDocs.update()
  async update(
    @Param('id') id: string,
    @Body() updateTenantDto: UpdateTenantDto,
  ): Promise<TenantResponseDto> {
    return this.tenantService.update(id, updateTenantDto) as any;
  }

  @Delete(':id')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @TenantDocs.remove()
  async remove(@Param('id') id: string): Promise<any> {
    return this.tenantService.remove(id);
  }

  // ── Asaas Subaccount ───────────────────────────────────────────

  @Post('asaas-account')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  async createAsaasAccount(@CurrentTenant() tenantId: string) {
    return this.asaasSubaccountService.createSubAccount(tenantId);
  }

  @Get('asaas-account/status')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  async getAsaasAccountStatus(@CurrentTenant() tenantId: string) {
    return this.asaasSubaccountService.getSubAccountStatus(tenantId);
  }
}
