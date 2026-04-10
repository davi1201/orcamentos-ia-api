import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Pusher from 'pusher';

@Injectable()
export class PusherService {
  private pusher: Pusher;
  private readonly logger = new Logger(PusherService.name);

  constructor(private configService: ConfigService) {
    this.pusher = new Pusher({
      appId: this.configService.getOrThrow<string>('PUSHER_APP_ID'),
      key: this.configService.getOrThrow<string>('PUSHER_KEY'),
      secret: this.configService.getOrThrow<string>('PUSHER_SECRET'),
      cluster: this.configService.getOrThrow<string>('PUSHER_CLUSTER'),
      useTLS: true,
    });
  }

  async trigger(channel: string, event: string, data: any) {
    try {
      this.logger.debug(`Triggering Pusher event: ${channel} - ${event}`);
      await this.pusher.trigger(channel, event, data);
    } catch (error) {
      this.logger.error(`Error triggering Pusher event: ${error.message}`);
    }
  }

  // Helper method to emit events to a specific tenant
  async emitToTenant(tenantId: string, event: string, data: any) {
    await this.trigger(tenantId, event, data);
  }
}
