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
import { ScheduleService } from './schedule.service';
import { CreateBusinessHourDto } from './dto/create-business-hour.dto';
import { UpdateBusinessHourDto } from './dto/update-business-hour.dto';
import { CreateScheduleBlockDto } from './dto/create-schedule-block.dto';
import { CreateBreakDto } from './dto/create-break.dto';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ScheduleDocs } from './schedule.docs';

@ApiTags('Agenda e Horários')
@ApiBearerAuth()
@Controller('schedule')
@UseGuards(ClerkAuthGuard)
export class ScheduleController {
  constructor(private readonly scheduleService: ScheduleService) {}

  // ── Business Hours ──────────────────────────────────────────────

  @Post('business-hours')
  @ScheduleDocs.createBusinessHour()
  createBusinessHour(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreateBusinessHourDto,
  ) {
    return this.scheduleService.createBusinessHour(tenantId, createDto);
  }

  @Get('business-hours')
  @ScheduleDocs.findAllBusinessHours()
  findAllBusinessHours(
    @CurrentTenant() tenantId: string,
    @Query('professionalId') professionalId?: string,
  ) {
    return this.scheduleService.findAllBusinessHours(tenantId, professionalId);
  }

  @Patch('business-hours/:id')
  @ScheduleDocs.updateBusinessHour()
  updateBusinessHour(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() updateDto: UpdateBusinessHourDto,
  ) {
    return this.scheduleService.updateBusinessHour(tenantId, id, updateDto);
  }

  @Delete('business-hours/:id')
  @ScheduleDocs.removeBusinessHour()
  removeBusinessHour(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.scheduleService.removeBusinessHour(tenantId, id);
  }

  // ── Schedule Blocks ─────────────────────────────────────────────

  @Post('blocks')
  @ScheduleDocs.createScheduleBlock()
  createScheduleBlock(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreateScheduleBlockDto,
  ) {
    return this.scheduleService.createScheduleBlock(tenantId, createDto);
  }

  @Get('blocks')
  @ScheduleDocs.findAllScheduleBlocks()
  findAllScheduleBlocks(
    @CurrentTenant() tenantId: string,
    @Query('professionalId') professionalId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.scheduleService.findAllScheduleBlocks(tenantId, {
      professionalId,
      startDate,
      endDate,
    });
  }

  @Delete('blocks/:id')
  @ScheduleDocs.removeScheduleBlock()
  removeScheduleBlock(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.scheduleService.removeScheduleBlock(tenantId, id);
  }

  // ── Breaks (Intervalos Recorrentes) ─────────────────────────────

  @Post('breaks')
  @ScheduleDocs.createScheduleBlock()
  createBreak(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreateBreakDto,
  ) {
    return this.scheduleService.createBreak(tenantId, createDto);
  }

  @Get('breaks')
  @ScheduleDocs.findAllScheduleBlocks()
  findAllBreaks(
    @CurrentTenant() tenantId: string,
    @Query('professionalId') professionalId?: string,
  ) {
    return this.scheduleService.findAllBreaks(tenantId, professionalId);
  }

  @Delete('breaks/:id')
  @ScheduleDocs.removeScheduleBlock()
  removeBreak(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.scheduleService.removeBreak(tenantId, id);
  }

  // ── Available Slots ─────────────────────────────────────────────

  @Get('available-slots')
  @ScheduleDocs.getAvailableSlots()
  getAvailableSlots(
    @CurrentTenant() tenantId: string,
    @Query('serviceId') serviceId: string,
    @Query('date') date: string,
    @Query('professionalId') professionalId?: string,
  ) {
    return this.scheduleService.getAvailableSlots(
      tenantId,
      serviceId,
      date,
      professionalId,
    );
  }
}
