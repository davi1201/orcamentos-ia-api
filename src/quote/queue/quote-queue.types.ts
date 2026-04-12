import { GenerateQuotePdfDto } from '../dto/generate-quote-pdf.dto';
import { ScheduleQuoteDraftDto } from '../dto/schedule-quote-draft.dto';

export type QuotePdfJobPayload = {
  tenantId: string;
  quoteId: string;
  dto: GenerateQuotePdfDto;
};

export type QuoteNotifyApprovedJobPayload = {
  tenantId: string;
  quoteId: string;
  clientMessage?: string;
};

export type QuoteNotifyScheduledJobPayload = {
  tenantId: string;
  quoteId: string;
  startAt: string;
};

export type QuoteScheduleDraftJobPayload = {
  tenantId: string;
  quoteId: string;
  dto: ScheduleQuoteDraftDto;
};
