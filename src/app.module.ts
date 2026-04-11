import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { TenantModule } from './tenant/tenant.module';
import { AuthModule } from './auth/auth.module';
import { ProfessionalModule } from './professional/professional.module';
import { ServiceModule } from './service/service.module';
import { AppointmentModule } from './appointment/appointment.module';
import { ClientModule } from './client/client.module';
import { ScheduleModule } from './schedule/schedule.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';
import { AiAgentModule } from './ai-agent/ai-agent.module';
import { AutomationModule } from './automation/automation.module';
import { ConversationModule } from './conversation/conversation.module';
import { CampaignModule } from './campaign/campaign.module';
import { PaymentModule } from './payment/payment.module';
import { ClerkModule } from './clerk/clerk.module';
import { PrismaModule } from './prisma/prisma.module';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { BullModule } from '@nestjs/bullmq';
import { ScheduleModule as NestScheduleModule } from '@nestjs/schedule';
import { RedisModule } from './redis/redis.module';

import { ChatModule } from './chat/chat.module';
import { ServicePackageModule } from './service-package/service-package.module';
import { ClientPackageModule } from './client-package/client-package.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { BusinessInfoModule } from './business-info/business-info.module';
import { GoogleCalendarModule } from './google-calendar/google-calendar.module';
import { ServiceCategoryModule } from './service-category/service-category.module';
import { CommissionModule } from './commission/commission.module';
import { SubscriptionPlanModule } from './subscription-plan/subscription-plan.module';
import { ClientSubscriptionModule } from './client-subscription/client-subscription.module';
import { TenantFaqInfoModule } from './tenant-faq-info/tenant-faq-info.module';
import { PublicBookingModule } from './public-booking/public-booking.module';
import { QuoteModule } from './quote/quote.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: process.env.NODE_ENV === 'test' ? '.env.test' : '.env',
    }),
    TenantModule,
    AuthModule,
    ProfessionalModule,
    ServiceModule,
    AppointmentModule,
    ServicePackageModule,
    ClientPackageModule,
    DashboardModule,
    BusinessInfoModule,
    GoogleCalendarModule,
    ServiceCategoryModule,
    ClientModule,
    ScheduleModule,
    NestScheduleModule.forRoot(),
    EventEmitterModule.forRoot(),
    RedisModule,
    BullModule.forRoot({
      connection: { url: process.env.REDIS_URL },
    }),
    WhatsappModule,
    AiAgentModule,
    AutomationModule,
    ConversationModule,
    CampaignModule,
    PaymentModule,
    PrismaModule,
    ClerkModule,
    ChatModule,
    CommissionModule,
    SubscriptionPlanModule,
    ClientSubscriptionModule,
    TenantFaqInfoModule,
    PublicBookingModule,
    QuoteModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
