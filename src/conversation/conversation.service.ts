import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateConversationDto } from './dto/create-conversation.dto';
import { UpdateConversationDto } from './dto/update-conversation.dto';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { PusherService } from '../chat/pusher.service';

@Injectable()
export class ConversationService {
  constructor(
    private prisma: PrismaService,
    private whatsappService: WhatsappService,
    private pusherService: PusherService,
  ) {}

  async create(tenantId: string, createDto: CreateConversationDto) {
    const conversation = await this.prisma.conversation.create({
      data: {
        ...createDto,
        tenantId,
      },
    });

    this.pusherService.emitToTenant(tenantId, 'new_conversation', conversation);

    return conversation;
  }

  async findAll(tenantId: string, status?: string) {
    return this.prisma.conversation.findMany({
      where: {
        tenantId,
        ...(status && { status: status as any }),
        client: { deletedAt: null }, // Ocultar conversas de clientes deletados
      },
      include: {
        messages: {
          orderBy: { sentAt: 'desc' },
          take: 1,
        },
        client: {
          select: {
            name: true,
          },
        },
      },
      orderBy: { lastMessageAt: 'desc' },
    });
  }

  async findOne(tenantId: string, id: string) {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id, tenantId },
      include: {
        messages: {
          orderBy: { sentAt: 'asc' },
        },
        client: {
          select: {
            name: true,
          },
        },
      },
    });

    if (!conversation) {
      throw new NotFoundException(`Conversa #${id} não encontrada`);
    }

    return conversation;
  }

  async findByPhone(tenantId: string, phone: string) {
    return this.prisma.conversation.findFirst({
      where: { tenantId, clientPhone: phone },
      include: {
        messages: {
          orderBy: { sentAt: 'asc' },
        },
      },
    });
  }

  async update(tenantId: string, id: string, updateDto: UpdateConversationDto) {
    await this.findOne(tenantId, id);

    return this.prisma.conversation.update({
      where: { id },
      data: updateDto,
    });
  }

  async updateStatus(tenantId: string, id: string, status: string) {
    const conv = await this.findOne(tenantId, id);

    const updated = await this.prisma.conversation.update({
      where: { id },
      data: { status: status as any },
    });

    this.pusherService.emitToTenant(tenantId, 'conversation_status_updated', {
      conversationId: id,
      clientPhone: conv.clientPhone,
      status,
    });

    return updated;
  }

  async sendMessage(tenantId: string, id: string, content: string) {
    const conversation = await this.findOne(tenantId, id);

    // 1. Enviar pelo WhatsApp
    await this.whatsappService.sendText(
      conversation.clientPhone,
      content,
      tenantId,
    );

    // 2. Salvar no banco
    const message = await this.prisma.message.create({
      data: {
        conversationId: id,
        direction: 'OUTBOUND',
        content,
        isFromBot: false, // É um humano enviando pelo painel
        sentAt: new Date(),
      },
    });

    // 3. Atualizar data da última mensagem
    await this.prisma.conversation.update({
      where: { id },
      data: { lastMessageAt: new Date() },
    });

    // 4. Emitir via WebSocket para outros usuários do mesmo tenant
    this.pusherService.emitToTenant(tenantId, 'new_message', {
      conversationId: id,
      messages: [message],
    });

    return message;
  }

  async remove(tenantId: string, id: string) {
    await this.findOne(tenantId, id);

    await this.prisma.message.deleteMany({
      where: { conversationId: id },
    });

    return this.prisma.conversation.delete({
      where: { id },
    });
  }
}
