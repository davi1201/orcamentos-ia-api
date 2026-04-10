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
import { AppointmentService } from './appointment.service';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import { UpdateAppointmentDto } from './dto/update-appointment.dto';
import { CancelAppointmentDto } from './dto/cancel-appointment.dto';
import { RecommendServiceDto } from './dto/recommend-service.dto';
import {
  GetAppointmentsFilterDto,
  GetAvailableSlotsFilterDto,
} from './dto/appointment-filters.dto';
import {
  AppointmentResponseDto,
  PaginatedAppointmentResponseDto,
} from './dto/appointment-response.dto';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { AppointmentDocs } from './appointment.docs';

@ApiTags('Agendamentos')
@ApiBearerAuth()
@Controller('appointments')
@UseGuards(ClerkAuthGuard)
export class AppointmentController {
  constructor(private readonly appointmentService: AppointmentService) {}

  @Post()
  @AppointmentDocs.create()
  async create(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreateAppointmentDto,
  ): Promise<AppointmentResponseDto> {
    return this.appointmentService.create(tenantId, createDto);
  }

  @Get()
  @AppointmentDocs.findAll()
  async findAll(
    @CurrentTenant() tenantId: string,
    @Query() filters: GetAppointmentsFilterDto,
  ): Promise<PaginatedAppointmentResponseDto> {
    return this.appointmentService.findAll(tenantId, filters);
  }

  @Get('available-slots')
  @AppointmentDocs.getAvailableSlots()
  async getAvailableSlots(
    @CurrentTenant() tenantId: string,
    @Query() filters: GetAvailableSlotsFilterDto,
  ): Promise<any> {
    const ids = filters.serviceIds ? filters.serviceIds.split(',') : [];
    return this.appointmentService.calculateAvailableSlots(
      tenantId,
      ids,
      filters.professionalId,
      filters.date,
      filters.period,
    );
  }

  @Get(':id')
  @AppointmentDocs.findOne()
  async findOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<AppointmentResponseDto> {
    return this.appointmentService.findOne(tenantId, id);
  }

  @Patch(':id')
  @AppointmentDocs.update()
  async update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() updateDto: UpdateAppointmentDto,
  ): Promise<AppointmentResponseDto> {
    return this.appointmentService.update(tenantId, id, updateDto);
  }

  @Patch(':id/cancel')
  @AppointmentDocs.cancel()
  async cancel(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() cancelDto: CancelAppointmentDto,
  ): Promise<AppointmentResponseDto> {
    return this.appointmentService.cancel(
      tenantId,
      id,
      cancelDto.reason,
      cancelDto.notifyClient,
    );
  }

  @Patch(':id/confirm')
  @AppointmentDocs.confirm()
  async confirm(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<AppointmentResponseDto> {
    return this.appointmentService.confirm(tenantId, id);
  }

  @Patch(':id/complete')
  @AppointmentDocs.complete()
  async complete(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body('methodId') methodId: string,
  ): Promise<AppointmentResponseDto> {
    return this.appointmentService.complete(tenantId, id, methodId);
  }

  @Post(':id/recommend')
  async recommend(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: RecommendServiceDto,
  ) {
    return this.appointmentService.recommendService(
      tenantId,
      id,
      dto.serviceId,
      dto.notes,
    );
  }

  @Delete(':id')
  @AppointmentDocs.remove()
  async remove(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ): Promise<any> {
    return this.appointmentService.remove(tenantId, id);
  }
}
