import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { QuoteController } from './quote.controller';
import { QuoteService } from './quote.service';
import { QuoteCalculationService } from './quote-calculation.service';
import { QuotePdfService } from './quote-pdf.service';
import { AppointmentModule } from '../appointment/appointment.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';
import { QuoteFieldExtractorService } from './engine/quote-field-extractor.service';
import { QuoteMissingFieldResolverService } from './engine/quote-missing-field-resolver.service';
import { QuoteAnswerValidatorService } from './engine/quote-answer-validator.service';
import { QuoteNextQuestionGeneratorService } from './engine/quote-next-question-generator.service';
import {
  QUOTE_APPOINTMENT_QUEUE,
  QUOTE_NOTIFY_QUEUE,
  QUOTE_PDF_QUEUE,
} from './queue/quote-queue.constants';
import { QuotePdfProcessor } from './queue/quote-pdf.processor';
import { QuoteNotifyProcessor } from './queue/quote-notify.processor';
import { QuoteAppointmentProcessor } from './queue/quote-appointment.processor';
import { AiAgentModule } from '../ai-agent/ai-agent.module';

@Module({
  imports: [
    AppointmentModule,
    AiAgentModule,
    WhatsappModule,
    BullModule.registerQueue(
      { name: QUOTE_PDF_QUEUE },
      { name: QUOTE_NOTIFY_QUEUE },
      { name: QUOTE_APPOINTMENT_QUEUE },
    ),
  ],
  controllers: [QuoteController],
  providers: [
    QuoteService,
    QuoteCalculationService,
    QuotePdfService,
    QuoteFieldExtractorService,
    QuoteMissingFieldResolverService,
    QuoteAnswerValidatorService,
    QuoteNextQuestionGeneratorService,
    QuotePdfProcessor,
    QuoteNotifyProcessor,
    QuoteAppointmentProcessor,
  ],
  exports: [QuoteService],
})
export class QuoteModule {}
