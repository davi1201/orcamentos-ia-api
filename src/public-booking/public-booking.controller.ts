import { Controller, Get, Param, Post, Query, Body, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { PublicBookingService } from './public-booking.service';
import { PublicBookingDocs } from './public-booking.docs';
import {
  CreatePublicBookingAppointmentDto,
  PublicBookingAppointmentCreatedDto,
  PublicBookingAvailableSlotDto,
  PublicBookingAvailableSlotsQueryDto,
  PublicBookingServiceItemDto,
} from './dto/public-booking.dto';

@ApiTags('PublicBooking')
@Controller('public/booking')
export class PublicBookingController {
  constructor(private readonly publicBookingService: PublicBookingService) {}

  @Get(':slug/services')
  @PublicBookingDocs.listServices()
  async getPublicServices(
    @Param('slug') slug: string,
    @Req() req: Request,
  ): Promise<PublicBookingServiceItemDto[]> {
    return this.publicBookingService.listServices(
      slug,
      this.extractRequesterIp(req),
    );
  }

  @Get(':slug/available-slots')
  @PublicBookingDocs.listAvailableSlots()
  async getPublicAvailableSlots(
    @Param('slug') slug: string,
    @Query() query: PublicBookingAvailableSlotsQueryDto,
    @Req() req: Request,
  ): Promise<PublicBookingAvailableSlotDto[]> {
    return this.publicBookingService.listAvailableSlots(
      slug,
      query,
      this.extractRequesterIp(req),
    );
  }

  @Post(':slug/appointments')
  @PublicBookingDocs.createAppointment()
  async createPublicAppointment(
    @Param('slug') slug: string,
    @Body() dto: CreatePublicBookingAppointmentDto,
    @Req() req: Request,
  ): Promise<PublicBookingAppointmentCreatedDto> {
    return this.publicBookingService.createAppointment(
      slug,
      dto,
      this.extractRequesterIp(req),
    );
  }

  private extractRequesterIp(req: Request): string {
    const forwardedFor = req.headers['x-forwarded-for'];
    if (Array.isArray(forwardedFor) && forwardedFor.length > 0) {
      return forwardedFor[0].split(',')[0].trim();
    }
    if (typeof forwardedFor === 'string' && forwardedFor.trim()) {
      return forwardedFor.split(',')[0].trim();
    }
    return req.ip || req.socket.remoteAddress || 'unknown';
  }
}
