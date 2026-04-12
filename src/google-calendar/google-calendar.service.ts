import { Injectable, Logger } from '@nestjs/common';
import { google } from 'googleapis';
import { PrismaService } from '../prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import { brDayjs } from '../common/utils/date';

@Injectable()
export class GoogleCalendarService {
  private readonly logger = new Logger(GoogleCalendarService.name);
  private oauth2Client;

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
  ) {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID');
    const clientSecret = this.configService.get<string>('GOOGLE_CLIENT_SECRET');
    const redirectUri = this.configService.get<string>('GOOGLE_REDIRECT_URI');

    // Se a redirectUri não tiver /api e o backend usar prefixo global, precisamos ajustar
    // mas o ideal é vir correto do .env. Vou apenas garantir que o OAuth use o que foi passado.

    this.oauth2Client = new google.auth.OAuth2(
      clientId,
      clientSecret,
      redirectUri,
    );
  }

  generateAuthUrl(tenantId: string) {
    return this.oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: [
        'https://www.googleapis.com/auth/calendar.events',
        'https://www.googleapis.com/auth/calendar.readonly',
      ],
      state: tenantId,
      prompt: 'consent',
    });
  }

  async getTokens(code: string) {
    const { tokens } = await this.oauth2Client.getToken(code);
    return tokens;
  }

  private async getAuthenticatedClient(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { googleCalendarToken: true, googleCalendarEnabled: true },
    });

    if (
      !tenant ||
      !tenant.googleCalendarEnabled ||
      !tenant.googleCalendarToken
    ) {
      return null;
    }

    const tokens = JSON.parse(tenant.googleCalendarToken);
    const client = new google.auth.OAuth2(
      this.configService.get('GOOGLE_CLIENT_ID'),
      this.configService.get('GOOGLE_CLIENT_SECRET'),
      this.configService.get('GOOGLE_REDIRECT_URI'),
    );

    client.setCredentials(tokens);

    client.on('tokens', async (newTokens) => {
      if (newTokens.refresh_token) {
        tokens.refresh_token = newTokens.refresh_token;
      }
      tokens.access_token = newTokens.access_token;
      tokens.expiry_date = newTokens.expiry_date;

      await this.prisma.tenant.update({
        where: { id: tenantId },
        data: { googleCalendarToken: JSON.stringify(tokens) },
      });
    });

    return client;
  }

  private async buildEventBody(tenantId: string, appointment: any) {
    const serviceColor = appointment.services?.[0]?.service?.color;
    const colorId = this.mapHexToGoogleColor(serviceColor);
    const professionalName = appointment.professional?.name || 'A definir';

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        address: true,
        addressNumber: true,
        neighborhood: true,
        city: true,
        googleMapsUrl: true,
      },
    });

    return {
      summary: `${appointment.client.name}: ${appointment.services.map((s: any) => s.service.name).join(', ')}`,
      description: `Cliente: ${appointment.client.name}\nTelefone: ${appointment.client.phone}\nProfissional: ${professionalName}\nNotas: ${appointment.notes || ''}${tenant?.googleMapsUrl ? `\n\nLocalização: ${tenant.googleMapsUrl}` : ''}`,
      colorId,
      start: {
        dateTime: appointment.startAt.toISOString(),
      },
      end: {
        dateTime: appointment.endAt.toISOString(),
      },
    };
  }

  async createEvent(
    tenantId: string,
    appointment: any,
  ): Promise<string | null> {
    const client = await this.getAuthenticatedClient(tenantId);
    if (!client) return null;

    const calendar = google.calendar({ version: 'v3', auth: client });
    const eventBody = await this.buildEventBody(tenantId, appointment);

    try {
      const res = await calendar.events.insert({
        calendarId: 'primary',
        requestBody: eventBody,
      });

      return res.data.id || null;
    } catch (error: any) {
      this.logger.error(
        `Error creating Google Calendar event: ${error.message}`,
      );
      return null;
    }
  }

  async updateEvent(
    tenantId: string,
    appointment: any,
  ): Promise<'SUCCESS' | 'NOT_FOUND' | 'ERROR'> {
    const client = await this.getAuthenticatedClient(tenantId);
    if (!client || !appointment.googleEventId) return 'ERROR';

    const calendar = google.calendar({ version: 'v3', auth: client });
    const eventBody = await this.buildEventBody(tenantId, appointment);

    try {
      await calendar.events.update({
        calendarId: 'primary',
        eventId: appointment.googleEventId,
        requestBody: eventBody,
      });
      return 'SUCCESS';
    } catch (error: any) {
      if (
        error.code === 404 ||
        error.message?.includes('Not Found') ||
        error.message?.includes('deleted')
      ) {
        this.logger.warn(
          `Evento ${appointment.googleEventId} não encontrado no Google. Ele será recriado.`,
        );
        return 'NOT_FOUND';
      }
      this.logger.error(
        `Error updating Google Calendar event: ${error.message}`,
      );
      return 'ERROR';
    }
  }

  private mapHexToGoogleColor(hex?: string): string | undefined {
    if (!hex) return undefined;

    const lowerHex = hex.toLowerCase();

    if (
      lowerHex.includes('blue') ||
      lowerHex === '#2563eb' ||
      lowerHex === '#3b82f6'
    )
      return '1';
    if (
      lowerHex.includes('green') ||
      lowerHex === '#10b981' ||
      lowerHex === '#22c55e'
    )
      return '2';
    if (
      lowerHex.includes('purple') ||
      lowerHex === '#8b5cf6' ||
      lowerHex === '#a855f7'
    )
      return '3';
    if (
      lowerHex.includes('red') ||
      lowerHex === '#ef4444' ||
      lowerHex === '#dc2626'
    )
      return '4';
    if (
      lowerHex.includes('yellow') ||
      lowerHex === '#f59e0b' ||
      lowerHex === '#eab308'
    )
      return '5';
    if (lowerHex.includes('orange') || lowerHex === '#f97316') return '6';
    if (lowerHex.includes('cyan') || lowerHex === '#06b6d4') return '7';
    if (lowerHex.includes('gray') || lowerHex === '#6b7280') return '8';
    if (lowerHex === '#1d4ed8') return '9';
    if (lowerHex === '#059669') return '10';
    if (lowerHex === '#b91c1c') return '11';

    return '1';
  }

  async deleteEvent(tenantId: string, googleEventId: string): Promise<boolean> {
    const client = await this.getAuthenticatedClient(tenantId);
    if (!client || !googleEventId) return false;

    const calendar = google.calendar({ version: 'v3', auth: client });

    try {
      await calendar.events.delete({
        calendarId: 'primary',
        eventId: googleEventId,
      });
      return true;
    } catch (error: any) {
      if (
        error.code === 404 ||
        error.code === 410 ||
        error.message?.includes('Not Found') ||
        error.message?.includes('deleted')
      ) {
        return true;
      }
      this.logger.error(
        `Error deleting Google Calendar event: ${error.message}`,
      );
      return false;
    }
  }

  private async updateDbGoogleEventId(
    appointmentId: string,
    googleEventId: string | null,
  ) {
    await this.prisma.appointment.update({
      where: { id: appointmentId },
      data: { googleEventId },
    });
  }

  async listBusySlots(tenantId: string, start: Date, end: Date) {
    const client = await this.getAuthenticatedClient(tenantId);
    if (!client) return [];

    const calendar = google.calendar({ version: 'v3', auth: client });

    try {
      const res = await calendar.freebusy.query({
        requestBody: {
          timeMin: start.toISOString(),
          timeMax: end.toISOString(),
          items: [{ id: 'primary' }],
        },
      });

      const busy = res.data.calendars?.primary?.busy || [];
      return busy
        .filter((p) => p.start && p.end)
        .map((period) => ({
          start: new Date(period.start!),
          end: new Date(period.end!),
        }));
    } catch (error: any) {
      this.logger.warn(
        `⚠️ Consulta de ocupação no Google Calendar falhou (possível erro de permissão): ${error.message}`,
      );
      return [];
    }
  }

  async syncAllAppointments(tenantId: string) {
    const client = await this.getAuthenticatedClient(tenantId);
    if (!client)
      return { success: false, message: 'Google Calendar not connected' };

    // Define o início da semana atual (geralmente Domingo às 00:00:00 no fuso local)
    // O toDate() converte corretamente para o UTC que o Postgres/Prisma espera.
    const startOfCurrentWeek = brDayjs().startOf('week').toDate();

    this.logger.debug(
      `🔄 Iniciando sincronização para o tenant ${tenantId} a partir de ${brDayjs(startOfCurrentWeek).format('DD/MM/YYYY')}`,
    );

    const appointments = await this.prisma.appointment.findMany({
      where: {
        tenantId,
        OR: [
          // 1. Pega tudo do início DESTA SEMANA para o futuro
          // Isso resolve o requisito de incluir os agendamentos passados da semana atual.
          { startAt: { gte: startOfCurrentWeek } },

          // 2. Otimização de Performance (Evita Loop Histórico)
          // Em vez de buscar TODOS os agendamentos com googleEventId desde o início dos tempos,
          // limitamos para buscar apenas eventos do último mês. Se um evento de 2 anos atrás for cancelado,
          // não faz sentido gastar processamento para deletar ele do Google hoje.
          {
            googleEventId: { not: null },
            startAt: { gte: brDayjs().subtract(30, 'days').toDate() },
          },
        ],
      },
      include: {
        client: true,
        professional: true,
        services: { include: { service: true } },
      },
    });

    this.logger.debug(
      `📊 Encontrados ${appointments.length} agendamentos para processar.`,
    );

    let createdCount = 0;
    let updatedCount = 0;
    let removedCount = 0;

    for (const appt of appointments) {
      const isActive = [
        'SCHEDULED',
        'CONFIRMED',
        'COMPLETED',
        'NO_SHOW',
      ].includes(appt.status);
      const isInactive = ['CANCELLED', 'ARCHIVED'].includes(appt.status);

      try {
        if (isActive) {
          if (!appt.googleEventId) {
            // Criar novo evento
            const newId = await this.createEvent(tenantId, appt);
            if (newId) {
              await this.updateDbGoogleEventId(appt.id, newId);
              createdCount++;
            }
          } else {
            // Atualizar evento existente
            const status = await this.updateEvent(tenantId, appt);

            // Recriar caso tenha sido apagado manualmente no Google
            if (status === 'NOT_FOUND') {
              const newId = await this.createEvent(tenantId, appt);
              if (newId) {
                await this.updateDbGoogleEventId(appt.id, newId);
                createdCount++;
              }
            } else if (status === 'SUCCESS') {
              updatedCount++;
            }
          }
        } else if (isInactive && appt.googleEventId) {
          // Remover evento inativo
          this.logger.debug(
            `🗑️ Removendo evento inativo do Google: ${appt.id}`,
          );
          const deleted = await this.deleteEvent(tenantId, appt.googleEventId);
          if (deleted) {
            await this.updateDbGoogleEventId(appt.id, null);
            removedCount++;
          }
        }
      } catch (error: any) {
        this.logger.error(
          `❌ Erro ao sincronizar agendamento ${appt.id}: ${error.message}`,
        );
      }
    }

    return {
      success: true,
      createdCount,
      updatedCount,
      removedCount,
      totalProcessed: appointments.length,
    };
  }
}
