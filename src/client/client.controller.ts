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
import { ClientService } from './client.service';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ClientDocs } from './client.docs';
import { GetClientsFilterDto } from './dto/client-filters.dto';
import {
  ClientResponseDto,
  PaginatedClientResponseDto,
} from './dto/client-response.dto';
import { ClientRecordResponseDto } from './dto/client-record-response.dto';

@ApiTags('Clientes')
@ApiBearerAuth()
@Controller('clients')
@UseGuards(ClerkAuthGuard)
export class ClientController {
  constructor(private readonly clientService: ClientService) {}

  @Post()
  @ClientDocs.create()
  async create(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreateClientDto,
  ): Promise<ClientResponseDto> {
    return this.clientService.create(tenantId, createDto);
  }

  @Get()
  @ClientDocs.findAll()
  async findAll(
    @CurrentTenant() tenantId: string,
    @Query() filters: GetClientsFilterDto,
  ): Promise<PaginatedClientResponseDto> {
    return this.clientService.findAll(tenantId, filters);
  }

  @Get(':id')
  @ClientDocs.findOne()
  async findOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<ClientResponseDto> {
    return this.clientService.findOne(tenantId, id);
  }

  @Get(':id/record')
  @ClientDocs.getRecord()
  async getRecord(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<ClientRecordResponseDto> {
    return this.clientService.getRecord(tenantId, id) as any;
  }

  @Get('phone/:phone')
  @ClientDocs.findByPhone()
  async findByPhone(
    @CurrentTenant() tenantId: string,
    @Param('phone') phone: string,
  ): Promise<ClientResponseDto> {
    return this.clientService.findByPhone(tenantId, phone);
  }

  @Patch(':id')
  @ClientDocs.update()
  async update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() updateDto: UpdateClientDto,
  ): Promise<ClientResponseDto> {
    return this.clientService.update(tenantId, id, updateDto);
  }

  @Delete(':id')
  @ClientDocs.remove()
  async remove(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<any> {
    return this.clientService.remove(tenantId, id);
  }
}
