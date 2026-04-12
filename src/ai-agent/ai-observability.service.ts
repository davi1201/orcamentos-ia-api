import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class AiObservabilityService {
  private readonly logger = new Logger(AiObservabilityService.name);
  private readonly metricsPrefix = 'ai:v2:metrics';
  private readonly snapshotEnabled: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly configService: ConfigService,
  ) {
    this.snapshotEnabled = this.parseBooleanEnv(
      this.configService.get<string>('AI_STATE_SNAPSHOT_ENABLED') || 'false',
    );
  }

  async incrMetric(
    tenantId: string,
    metric: string,
    amount = 1,
    ttlSeconds = 7 * 24 * 60 * 60,
  ): Promise<void> {
    try {
      const date = new Date().toISOString().slice(0, 10);
      const key = `${this.metricsPrefix}:${tenantId}:${date}:${metric}`;
      for (let i = 0; i < amount; i++) {
        await this.redis.incr(key);
      }
      await this.redis.expire(key, ttlSeconds);
    } catch (error: any) {
      this.logger.warn(
        `Failed to increment metric ${metric}: ${error.message}`,
      );
    }
  }

  async logTurnEvent(params: {
    tenantId: string;
    conversationId?: string;
    phone: string;
    turnId: string;
    cycle: number;
    status?: string;
    machineType?: string;
    intentBefore?: string;
    intentAfter?: string;
    stageBefore?: string;
    stageAfter?: string;
    inputText?: string;
    finalResponse?: string;
    toolsAvailable?: string[];
    toolsCalled?: string[];
    guardActions?: string[];
    isSuppressed?: boolean;
    latencyMs?: number;
    error?: string;
  }): Promise<void> {
    try {
      await this.prisma.aiTurnEvent.create({
        data: {
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          phone: params.phone,
          turnId: params.turnId,
          cycle: params.cycle,
          status: params.status || 'OK',
          machineType: params.machineType,
          intentBefore: params.intentBefore,
          intentAfter: params.intentAfter,
          stageBefore: params.stageBefore,
          stageAfter: params.stageAfter,
          inputText: params.inputText,
          finalResponse: params.finalResponse,
          toolsAvailable: params.toolsAvailable || [],
          toolsCalled: params.toolsCalled || [],
          guardActions: params.guardActions || [],
          isSuppressed: !!params.isSuppressed,
          latencyMs: params.latencyMs,
          error: params.error,
        },
      });
    } catch (error: any) {
      this.logger.warn(`Failed to log turn event: ${error.message}`);
    }
  }

  async snapshotState(params: {
    tenantId: string;
    conversationId?: string;
    phone: string;
    turnId: string;
    stateVersion: number;
    source?: string;
    globalState: any;
    history?: any[];
  }): Promise<void> {
    if (!this.snapshotEnabled) {
      return;
    }

    try {
      await this.prisma.aiStateSnapshot.create({
        data: {
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          phone: params.phone,
          turnId: params.turnId,
          stateVersion: params.stateVersion,
          source: params.source || 'ai-agent',
          globalState: params.globalState,
          history: params.history !== undefined ? params.history : undefined,
        },
      });
    } catch (error: any) {
      this.logger.warn(`Failed to snapshot state: ${error.message}`);
    }
  }

  private parseBooleanEnv(value: unknown): boolean {
    const normalized = String(value || '')
      .trim()
      .toLowerCase();

    return (
      normalized === 'true' ||
      normalized === '1' ||
      normalized === 'yes' ||
      normalized === 'on'
    );
  }
}
