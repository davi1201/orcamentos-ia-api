import { Module } from '@nestjs/common';
import { ConversationService } from './conversation.service';
import { ConversationController } from './conversation.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { ChatModule } from '../chat/chat.module';

@Module({
  imports: [PrismaModule, WhatsappModule, ChatModule],
  providers: [ConversationService],
  controllers: [ConversationController],
})
export class ConversationModule {}
