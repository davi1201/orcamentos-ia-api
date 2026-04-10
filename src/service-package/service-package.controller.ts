import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
} from '@nestjs/common';
import { ServicePackageService } from './service-package.service';
import { CreateServicePackageDto } from './dto/create-service-package.dto';
import { UpdateServicePackageDto } from './dto/update-service-package.dto';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ServicePackageDocs } from './service-package.docs';

@ApiTags('Configuração de Pacotes')
@ApiBearerAuth()
@Controller('service-packages')
@UseGuards(ClerkAuthGuard)
export class ServicePackageController {
  constructor(private readonly servicePackageService: ServicePackageService) {}

  @Post()
  @ServicePackageDocs.create()
  create(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreateServicePackageDto,
  ) {
    return this.servicePackageService.create(tenantId, createDto);
  }

  @Get()
  @ServicePackageDocs.findAll()
  findAll(@CurrentTenant() tenantId: string) {
    return this.servicePackageService.findAll(tenantId);
  }

  @Get(':id')
  @ServicePackageDocs.findOne()
  findOne(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.servicePackageService.findOne(tenantId, id);
  }

  @Patch(':id')
  @ServicePackageDocs.update()
  update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() updateDto: UpdateServicePackageDto,
  ) {
    return this.servicePackageService.update(tenantId, id, updateDto);
  }

  @Delete(':id')
  @ServicePackageDocs.remove()
  remove(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.servicePackageService.remove(tenantId, id);
  }
}
