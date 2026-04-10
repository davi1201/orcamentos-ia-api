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
import { ConversationService } from './conversation.service';
import { CreateConversationDto } from './dto/create-conversation.dto';
import { UpdateConversationDto } from './dto/update-conversation.dto';
import { CurrentTenant } from '../auth/current-tenant.decorator';
import { ClerkAuthGuard } from '../auth/clerk.guard';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { ConversationDocs } from './conversation.docs';

@ApiTags('Conversas / Chat')
@ApiBearerAuth()
@Controller('conversations')
@UseGuards(ClerkAuthGuard)
export class ConversationController {
  constructor(private readonly conversationService: ConversationService) {}

  @Post()
  @ConversationDocs.create()
  create(
    @CurrentTenant() tenantId: string,
    @Body() createDto: CreateConversationDto,
  ) {
    return this.conversationService.create(tenantId, createDto);
  }

  @Get()
  @ConversationDocs.findAll()
  findAll(@CurrentTenant() tenantId: string, @Query('status') status?: string) {
    return this.conversationService.findAll(tenantId, status);
  }

  @Get(':id')
  @ConversationDocs.findOne()
  findOne(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.conversationService.findOne(tenantId, id);
  }

  @Get('phone/:phone')
  @ConversationDocs.findByPhone()
  findByPhone(
    @CurrentTenant() tenantId: string,
    @Param('phone') phone: string,
  ) {
    return this.conversationService.findByPhone(tenantId, phone);
  }

  @Patch(':id')
  @ConversationDocs.update()
  update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() updateDto: UpdateConversationDto,
  ) {
    return this.conversationService.update(tenantId, id, updateDto);
  }

  @Patch(':id/status')
  @ConversationDocs.updateStatus()
  updateStatus(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body('status') status: string,
  ) {
    return this.conversationService.updateStatus(tenantId, id, status);
  }

  @Post(':id/messages')
  @ConversationDocs.sendMessage()
  sendMessage(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body('content') content: string,
  ) {
    return this.conversationService.sendMessage(tenantId, id, content);
  }

  @Delete(':id')
  @ConversationDocs.remove()
  remove(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.conversationService.remove(tenantId, id);
  }
}
