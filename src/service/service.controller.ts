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
}
