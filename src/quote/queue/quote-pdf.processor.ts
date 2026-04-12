import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { QuoteService } from '../quote.service';
import {
  QUOTE_PDF_GENERATE_JOB,
  QUOTE_PDF_QUEUE,
} from './quote-queue.constants';
import { QuotePdfJobPayload } from './quote-queue.types';

@Processor(QUOTE_PDF_QUEUE)
export class QuotePdfProcessor extends WorkerHost {
  private readonly logger = new Logger(QuotePdfProcessor.name);

  constructor(private readonly quoteService: QuoteService) {
    super();
  }

  async process(job: Job<QuotePdfJobPayload>) {
    if (job.name !== QUOTE_PDF_GENERATE_JOB) {
      this.logger.warn(`Job nao suportado na fila de PDF: ${job.name}`);
      return null;
    }

    const startedAt = Date.now();
    this.logger.log(
      `[quote][pdf][job:start] id=${String(job.id)} quote=${job.data.quoteId} attempts=${job.attemptsMade + 1}`,
    );

    try {
      const result = await this.quoteService.processGeneratePdfJob(job.data);
      this.logger.log(
        `[quote][pdf][job:done] id=${String(job.id)} quote=${job.data.quoteId} durationMs=${Date.now() - startedAt}`,
      );
      return result;
    } catch (error: any) {
      this.logger.error(
        `[quote][pdf][job:error] id=${String(job.id)} quote=${job.data.quoteId} durationMs=${Date.now() - startedAt} message=${error?.message || 'unknown'}`,
      );
      throw error;
    }
  }
}
