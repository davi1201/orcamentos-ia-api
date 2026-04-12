import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { QuoteService } from '../quote.service';
import {
  QUOTE_APPOINTMENT_QUEUE,
  QUOTE_APPOINTMENT_SCHEDULE_JOB,
} from './quote-queue.constants';
import { QuoteScheduleDraftJobPayload } from './quote-queue.types';

@Processor(QUOTE_APPOINTMENT_QUEUE)
export class QuoteAppointmentProcessor extends WorkerHost {
  private readonly logger = new Logger(QuoteAppointmentProcessor.name);

  constructor(private readonly quoteService: QuoteService) {
    super();
  }

  async process(job: Job<QuoteScheduleDraftJobPayload>) {
    if (job.name !== QUOTE_APPOINTMENT_SCHEDULE_JOB) {
      this.logger.warn(`Job nao suportado na fila de agendamento: ${job.name}`);
      return null;
    }

    const startedAt = Date.now();
    this.logger.log(
      `[quote][appointment][job:start] id=${String(job.id)} quote=${job.data.quoteId} attempts=${job.attemptsMade + 1}`,
    );

    try {
      const result = await this.quoteService.processScheduleDraftJob(job.data);
      this.logger.log(
        `[quote][appointment][job:done] id=${String(job.id)} quote=${job.data.quoteId} durationMs=${Date.now() - startedAt}`,
      );
      return result;
    } catch (error: any) {
      this.logger.error(
        `[quote][appointment][job:error] id=${String(job.id)} quote=${job.data.quoteId} durationMs=${Date.now() - startedAt} message=${error?.message || 'unknown'}`,
      );
      throw error;
    }
  }
}
