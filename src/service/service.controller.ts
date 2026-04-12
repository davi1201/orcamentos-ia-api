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
import { ServiceService } from './service.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ServiceDocs } from './service.docs';
import { PaginationParamsDto } from '../common/dto/pagination.dto';
import {
  ServiceResponseDto,
  PaginatedServiceResponseDto,
} from './dto/service-response.dto';
import {
  LinkServicesCategoriesDto,
  LinkServicesCategoriesResponseDto,
} from './dto/link-services-categories.dto';
import { CreateServiceVariantDto } from './dto/create-service-variant.dto';
import { UpdateServiceVariantDto } from './dto/update-service-variant.dto';
import { ReorderServiceVariantsDto } from './dto/reorder-service-variants.dto';
import { ServiceVariantResponseDto } from './dto/service-variant-response.dto';

@ApiTags('Serviços')
@ApiBearerAuth()
@Controller('services')
@UseGuards(ClerkAuthGuard)
export class ServiceController {
  constructor(private readonly serviceService: ServiceService) {}

  @Post()
  @ServiceDocs.create()
  async create(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreateServiceDto,
  ): Promise<ServiceResponseDto> {
    return this.serviceService.create(tenantId, createDto);
  }

  @Get()
  @ServiceDocs.findAll()
  async findAll(
    @CurrentTenant() tenantId: string,
    @Query() filters: PaginationParamsDto,
  ): Promise<PaginatedServiceResponseDto> {
    return this.serviceService.findAll(tenantId, filters);
  }

  @Get(':id')
  @ServiceDocs.findOne()
  async findOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<ServiceResponseDto> {
    return this.serviceService.findOne(tenantId, id);
  }

  @Patch(':id')
  @ServiceDocs.update()
  async update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() updateDto: UpdateServiceDto,
  ): Promise<ServiceResponseDto> {
    return this.serviceService.update(tenantId, id, updateDto);
  }

  @Delete(':id')
  @ServiceDocs.remove()
  async remove(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<any> {
    return this.serviceService.remove(tenantId, id);
  }

  @Post('categories/link')
  @ServiceDocs.linkCategories()
  async linkCategories(
    @CurrentTenant() tenantId: string,
    @Body() dto: LinkServicesCategoriesDto,
  ): Promise<LinkServicesCategoriesResponseDto> {
    return this.serviceService.linkServicesToCategories(tenantId, dto);
  }

  @Get(':serviceId/variants')
  @ServiceDocs.listVariants()
  async listVariants(
    @CurrentTenant() tenantId: string,
    @Param('serviceId') serviceId: string,
  ): Promise<ServiceVariantResponseDto[]> {
    return this.serviceService.listVariants(tenantId, serviceId);
  }

  @Post(':serviceId/variants')
  @ServiceDocs.createVariant()
  async createVariant(
    @CurrentTenant() tenantId: string,
    @Param('serviceId') serviceId: string,
    @Body() dto: CreateServiceVariantDto,
  ): Promise<ServiceVariantResponseDto> {
    return this.serviceService.createVariant(tenantId, serviceId, dto);
  }

  @Patch(':serviceId/variants/reorder')
  @ServiceDocs.reorderVariants()
  async reorderVariants(
    @CurrentTenant() tenantId: string,
    @Param('serviceId') serviceId: string,
    @Body() dto: ReorderServiceVariantsDto,
  ): Promise<ServiceVariantResponseDto[]> {
    return this.serviceService.reorderVariants(tenantId, serviceId, dto);
  }

  @Patch(':serviceId/variants/:variantId')
  @ServiceDocs.updateVariant()
  async updateVariant(
    @CurrentTenant() tenantId: string,
    @Param('serviceId') serviceId: string,
    @Param('variantId') variantId: string,
    @Body() dto: UpdateServiceVariantDto,
  ): Promise<ServiceVariantResponseDto> {
    return this.serviceService.updateVariant(
      tenantId,
      serviceId,
      variantId,
      dto,
    );
  }

  @Delete(':serviceId/variants/:variantId')
  @ServiceDocs.removeVariant()
  async removeVariant(
    @CurrentTenant() tenantId: string,
    @Param('serviceId') serviceId: string,
    @Param('variantId') variantId: string,
  ): Promise<{ success: true }> {
    return this.serviceService.removeVariant(tenantId, serviceId, variantId);
  }
}
