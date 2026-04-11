import { Module } from '@nestjs/common';
import { QuoteController } from './quote.controller';
import { QuoteService } from './quote.service';
import { QuoteCalculationService } from './quote-calculation.service';
import { QuotePdfService } from './quote-pdf.service';
import { AppointmentModule } from '../appointment/appointment.module';
import { WhatsappModule } from '../whatsapp/whatsapp.module';

@Module({
  imports: [AppointmentModule, WhatsappModule],
  controllers: [QuoteController],
  providers: [QuoteService, QuoteCalculationService, QuotePdfService],
  exports: [QuoteService],
})
export class QuoteModule {}
