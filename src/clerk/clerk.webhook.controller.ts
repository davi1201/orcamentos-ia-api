import {
  Controller,
  Post,
  Headers,
  Body,
  Req,
  BadRequestException,
} from '@nestjs/common';
import { Webhook } from 'svix';
import { ClerkService } from './clerk.service';
import { ApiTags } from '@nestjs/swagger';
import { WebhookDocs } from '../common/docs/webhooks.docs';

@ApiTags('Webhooks')
@Controller('webhooks/clerk')
export class ClerkWebhookController {
  constructor(private readonly clerkService: ClerkService) {}

  @Post()
  @WebhookDocs.clerk()
  async handleWebhook(
    @Headers('svix-id') svixId: string,
    @Headers('svix-timestamp') svixTimestamp: string,
    @Headers('svix-signature') svixSignature: string,
    @Req() req: any,
  ) {
    if (!req.rawBody) {
      throw new BadRequestException('Raw body not available');
    }
    const payload = req.rawBody.toString();
    const secret = process.env.CLERK_WEBHOOK_SECRET;

    if (!secret) {
      console.warn('⚠️ CLERK_WEBHOOK_SECRET is not set');
    }

    if (secret && (!svixId || !svixTimestamp || !svixSignature)) {
      throw new BadRequestException('Missing svix headers');
    }

    if (secret) {
      const wh = new Webhook(secret);
      try {
        wh.verify(payload, {
          'svix-id': svixId,
          'svix-timestamp': svixTimestamp,
          'svix-signature': svixSignature,
        });
      } catch (err) {
        console.error('Webhook verification failed', err.message);
        throw new BadRequestException('Invalid signature');
      }
    }

    const event = JSON.parse(payload);
    const { type, data } = event;

    console.log(`Clerk Webhook Received: ${type}`);

    switch (type) {
      case 'user.created':
        await this.clerkService.handleUserCreated(data);
        break;
      case 'user.updated':
        await this.clerkService.handleUserUpdated(data);
        break;
      case 'user.deleted':
        await this.clerkService.handleUserDeleted(data);
        break;
      case 'organization.created':
        await this.clerkService.handleOrganizationCreated(data);
        break;
      case 'organization.updated':
        await this.clerkService.handleOrganizationUpdated(data);
        break;
      case 'organization.deleted':
        await this.clerkService.handleOrganizationDeleted(data);
        break;
      case 'organizationMembership.created':
        await this.clerkService.handleOrganizationMembershipCreated(data);
        break;
      case 'organizationMembership.deleted':
        await this.clerkService.handleOrganizationMembershipDeleted(data);
        break;
      default:
        console.log(`Unhandled Clerk Event: ${type}`);
    }

    return { success: true };
  }
}
