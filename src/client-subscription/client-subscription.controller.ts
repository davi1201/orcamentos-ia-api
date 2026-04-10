import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ClientSubscriptionService } from './client-subscription.service';
import { CreateClientSubscriptionDto } from './dto/client-subscription.dto';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';

@ApiTags('Assinaturas de Clientes')
@ApiBearerAuth()
@Controller('client-subscriptions')
@UseGuards(ClerkAuthGuard)
export class ClientSubscriptionController {
  constructor(private readonly service: ClientSubscriptionService) {}

  @Post()
  create(
    @CurrentTenant() tenantId: string,
    @Body() dto: CreateClientSubscriptionDto,
  ) {
    return this.service.create(tenantId, dto);
  }

  @Get()
  findAll(
    @CurrentTenant() tenantId: string,
    @Query('clientId') clientId?: string,
    @Query('status') status?: string,
  ) {
    return this.service.findAll(tenantId, { clientId, status });
  }

  @Get(':id')
  findOne(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.service.findOne(tenantId, id);
  }

  @Get(':id/balance')
  getBalance(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.service.getUsageBalance(tenantId, id);
  }

  @Delete(':id')
  cancel(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.service.cancel(tenantId, id);
  }
}
