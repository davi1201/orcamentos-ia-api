import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { QuoteService } from '../quote.service';
import {
  QUOTE_NOTIFY_APPROVED_JOB,
  QUOTE_NOTIFY_QUEUE,
  QUOTE_NOTIFY_SCHEDULED_JOB,
} from './quote-queue.constants';
import {
  QuoteNotifyApprovedJobPayload,
  QuoteNotifyScheduledJobPayload,
} from './quote-queue.types';

@Processor(QUOTE_NOTIFY_QUEUE)
export class QuoteNotifyProcessor extends WorkerHost {
  private readonly logger = new Logger(QuoteNotifyProcessor.name);

  constructor(private readonly quoteService: QuoteService) {
    super();
  }

  async process(
    job: Job<QuoteNotifyApprovedJobPayload | QuoteNotifyScheduledJobPayload>,
  ) {
    const quoteId = (job.data as any)?.quoteId || 'n/a';
    const startedAt = Date.now();
    this.logger.log(
      `[quote][notify][job:start] name=${job.name} id=${String(job.id)} quote=${quoteId} attempts=${job.attemptsMade + 1}`,
    );

    if (job.name === QUOTE_NOTIFY_APPROVED_JOB) {
      try {
        const result = await this.quoteService.processApprovedNotificationJob(
          job.data as QuoteNotifyApprovedJobPayload,
        );
        this.logger.log(
          `[quote][notify][job:done] name=${job.name} id=${String(job.id)} quote=${quoteId} durationMs=${Date.now() - startedAt}`,
        );
        return result;
      } catch (error: any) {
        this.logger.error(
          `[quote][notify][job:error] name=${job.name} id=${String(job.id)} quote=${quoteId} durationMs=${Date.now() - startedAt} message=${error?.message || 'unknown'}`,
        );
        throw error;
      }
    }

    if (job.name === QUOTE_NOTIFY_SCHEDULED_JOB) {
      try {
        const result = await this.quoteService.processScheduledNotificationJob(
          job.data as QuoteNotifyScheduledJobPayload,
        );
        this.logger.log(
          `[quote][notify][job:done] name=${job.name} id=${String(job.id)} quote=${quoteId} durationMs=${Date.now() - startedAt}`,
        );
        return result;
      } catch (error: any) {
        this.logger.error(
          `[quote][notify][job:error] name=${job.name} id=${String(job.id)} quote=${quoteId} durationMs=${Date.now() - startedAt} message=${error?.message || 'unknown'}`,
        );
        throw error;
      }
    }

    this.logger.warn(`Job nao suportado na fila de notificacao: ${job.name}`);
    return null;
  }
}
