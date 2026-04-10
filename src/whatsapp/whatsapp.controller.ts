import { Controller, Get, Post, Body, Delete, UseGuards } from '@nestjs/common';
import { WhatsappService } from './whatsapp.service';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { SendTextDto } from './dto/send-text.dto';
import { SendButtonsDto } from './dto/send-buttons.dto';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { WhatsappDocs } from './whatsapp.docs';
import {
  WhatsappCreateInstanceResponseDto,
  WhatsappStatusResponseDto,
} from './dto/whatsapp-response.dto';

@ApiTags('WhatsApp / Integração')
@ApiBearerAuth()
@Controller('whatsapp')
@UseGuards(ClerkAuthGuard)
export class WhatsappController {
  constructor(private readonly whatsappService: WhatsappService) {}

  @Post('send-text')
  @WhatsappDocs.sendText()
  async sendText(
    @CurrentTenant() tenantId: string,
    @Body() sendTextDto: SendTextDto,
  ) {
    return this.whatsappService.sendText(
      sendTextDto.to,
      sendTextDto.message,
      tenantId,
      sendTextDto.conversationId,
    );
  }

  @Post('send-buttons')
  @WhatsappDocs.sendButtons()
  async sendButtons(
    @CurrentTenant() tenantId: string,
    @Body() sendButtonsDto: SendButtonsDto,
  ) {
    return this.whatsappService.sendButtons(
      sendButtonsDto.to,
      sendButtonsDto.message,
      sendButtonsDto.options,
      tenantId,
      sendButtonsDto.conversationId,
    );
  }

  @Post('instance/create')
  @WhatsappDocs.createInstance()
  async createInstance(
    @CurrentTenant() tenantId: string,
    @Body() body: { instanceName?: string },
  ): Promise<WhatsappCreateInstanceResponseDto> {
    return this.whatsappService.createInstance(tenantId, body?.instanceName);
  }

  @Get('instance/qrcode')
  @WhatsappDocs.getQrCode()
  async getQrCode(@CurrentTenant() tenantId: string) {
    const qrcode = await this.whatsappService.getQrCode(tenantId);
    return { qrcode };
  }

  @Get('instance/status')
  @WhatsappDocs.getStatus()
  async getStatus(@CurrentTenant() tenantId: string) {
    return this.whatsappService.getStatus(
      tenantId,
    ) as Promise<WhatsappStatusResponseDto>;
  }

  @Delete('instance/disconnect')
  @WhatsappDocs.disconnect()
  async disconnect(@CurrentTenant() tenantId: string) {
    return this.whatsappService.disconnect(tenantId);
  }

  @Delete('instance/delete')
  async deleteInstance(@CurrentTenant() tenantId: string) {
    return this.whatsappService.deleteInstance(tenantId);
  }
}
