import { Module, forwardRef } from '@nestjs/common';
import { AppointmentService } from './appointment.service';
import { AppointmentController } from './appointment.controller';
import { ChatModule } from '../chat/chat.module';
import { AutomationModule } from '../automation/automation.module';
import { AiAgentModule } from '../ai-agent/ai-agent.module';
import { PrismaModule } from '../prisma/prisma.module';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { CommissionModule } from '../commission/commission.module';

@Module({
  imports: [
    PrismaModule,
    ChatModule,
    AutomationModule,
    GoogleCalendarModule,
    CommissionModule,
    forwardRef(() => AiAgentModule),
    forwardRef(() => WhatsappModule),
  ],
  providers: [AppointmentService],
  controllers: [AppointmentController],
  exports: [AppointmentService],
})
export class AppointmentModule {}
