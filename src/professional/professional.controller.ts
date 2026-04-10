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
import { ProfessionalService } from './professional.service';
import { CreateProfessionalDto } from './dto/create-professional.dto';
import { UpdateProfessionalDto } from './dto/update-professional.dto';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ProfessionalDocs } from './professional.docs';
import { PaginationParamsDto } from '../common/dto/pagination.dto';
import {
  ProfessionalResponseDto,
  PaginatedProfessionalResponseDto,
} from './dto/professional-response.dto';

@ApiTags('Profissionais')
@ApiBearerAuth()
@Controller('professionals')
@UseGuards(ClerkAuthGuard)
export class ProfessionalController {
  constructor(private readonly professionalService: ProfessionalService) {}

  @Post()
  @ProfessionalDocs.create()
  async create(
    @CurrentTenant() tenantId: string,
    @Body() createProfessionalDto: CreateProfessionalDto,
  ): Promise<ProfessionalResponseDto> {
    return this.professionalService.create(tenantId, createProfessionalDto);
  }

  @Get()
  @ProfessionalDocs.findAll()
  async findAll(
    @CurrentTenant() tenantId: string,
    @Query() filters: PaginationParamsDto,
  ): Promise<PaginatedProfessionalResponseDto> {
    return this.professionalService.findAll(tenantId, filters);
  }

  @Get(':id')
  @ProfessionalDocs.findOne()
  async findOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<ProfessionalResponseDto> {
    return this.professionalService.findOne(tenantId, id);
  }

  @Patch(':id')
  @ProfessionalDocs.update()
  async update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() updateProfessionalDto: UpdateProfessionalDto,
  ): Promise<ProfessionalResponseDto> {
    return this.professionalService.update(tenantId, id, updateProfessionalDto);
  }

  @Delete(':id')
  @ProfessionalDocs.remove()
  async remove(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<any> {
    return this.professionalService.remove(tenantId, id);
  }
}
