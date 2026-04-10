import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  UseGuards,
} from '@nestjs/common';
import { ClientPackageService } from './client-package.service';
import { CreateClientPackageDto } from './dto/create-client-package.dto';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ClientPackageDocs } from './client-package.docs';

@ApiTags('Pacotes de Clientes')
@ApiBearerAuth()
@Controller('client-packages')
@UseGuards(ClerkAuthGuard)
export class ClientPackageController {
  constructor(private readonly clientPackageService: ClientPackageService) {}

  @Post('buy')
  @ClientPackageDocs.buyPackage()
  buyPackage(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreateClientPackageDto,
  ) {
    return this.clientPackageService.buyPackage(tenantId, createDto);
  }

  @Get('client/:clientId')
  @ClientPackageDocs.findClientActivePackages()
  findClientActivePackages(
    @CurrentTenant() tenantId: string,
    @Param('clientId') clientId: string,
  ) {
    return this.clientPackageService.findClientActivePackages(
      tenantId,
      clientId,
    );
  }

  @Get(':id')
  @ClientPackageDocs.findOne()
  findOne(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.clientPackageService.findOne(tenantId, id);
  }

  @Patch(':id/cancel')
  @ClientPackageDocs.cancelPackage()
  cancelPackage(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.clientPackageService.cancelPackage(tenantId, id);
  }
}
