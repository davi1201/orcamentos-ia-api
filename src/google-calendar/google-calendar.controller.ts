import {
  Controller,
  Get,
  Query,
  Res,
  UseGuards,
  Post,
  Body,
} from '@nestjs/common';
import { GoogleCalendarService } from './google-calendar.service';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { PrismaService } from '../prisma/prisma.service';
import * as express from 'express';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { GoogleCalendarDocs } from './google-calendar.docs';

@ApiTags('Integração Google Calendar')
@Controller('google-calendar')
export class GoogleCalendarController {
  constructor(
    private readonly googleCalendarService: GoogleCalendarService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('auth-url')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @GoogleCalendarDocs.getAuthUrl()
  async getAuthUrl(@CurrentTenant() tenantId: string) {
    const url = this.googleCalendarService.generateAuthUrl(tenantId);
    return { url };
  }

  @Post('connect')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @GoogleCalendarDocs.connect()
  async connect(@CurrentTenant() tenantId: string) {
    const url = this.googleCalendarService.generateAuthUrl(tenantId);
    return { url };
  }

  @Get('callback')
  @GoogleCalendarDocs.callback()
  async callback(
    @Query('code') code: string,
    @Query('state') tenantId: string,
    @Res() res: express.Response,
  ) {
    try {
      const tokens = await this.googleCalendarService.getTokens(code);

      await this.prisma.tenant.update({
        where: { id: tenantId },
        data: {
          googleCalendarToken: JSON.stringify(tokens),
          googleCalendarEnabled: true,
        },
      });

      await this.googleCalendarService.syncAllAppointments(tenantId);

      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3001';
      return res.redirect(
        `${frontendUrl}/dashboard/settings?google_calendar=success`,
      );
    } catch (error) {
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3001';
      return res.redirect(
        `${frontendUrl}/dashboard/settings?google_calendar=error`,
      );
    }
  }

  @Post('toggle')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @GoogleCalendarDocs.toggleIntegration()
  async toggleIntegration(
    @CurrentTenant() tenantId: string,
    @Body('enabled') enabled: boolean,
  ) {
    return this.prisma.tenant.update({
      where: { id: tenantId },
      data: { googleCalendarEnabled: enabled },
    });
  }

  @Post('sync')
  @ApiBearerAuth()
  @UseGuards(ClerkAuthGuard)
  @GoogleCalendarDocs.sync()
  async sync(@CurrentTenant() tenantId: string) {
    return this.googleCalendarService.syncAllAppointments(tenantId);
  }
}
