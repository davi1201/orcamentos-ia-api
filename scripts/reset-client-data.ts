import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import Redis from 'ioredis';

type ResetResult = {
  tenantId: string;
  requestedPhone: string;
  resolvedPhone: string;
  clientId: string;
  conversationId: string | null;
  db: {
    deletedMessages: number;
    deletedQuoteConversationStates: number;
    deletedQuoteDrafts: number;
    deletedClientAnswers: number;
    deletedAiTurnEvents: number;
    deletedAiStateSnapshots: number;
  };
  redis: {
    enabled: boolean;
    deletedExactKeys: number;
    deletedPatternKeys: number;
    errors: string[];
  };
};

function usage(): string {
  return [
    'Uso:',
    '  npm run client:reset:data -- <tenantId> <phone> --confirm',
    '',
    'Exemplo:',
    '  npm run client:reset:data -- 032fc160-93fb-4d43-9d0a-8600b7c9a0ef 554299771597 --confirm',
  ].join('\n');
}

function normalizePhone(phone: string): string {
  return String(phone || '').replace(/\D/g, '');
}

async function deleteByPattern(redis: Redis, pattern: string): Promise<number> {
  // Usa SCAN para evitar bloqueio do Redis com KEYS em bases grandes.
  let cursor = '0';
  let deleted = 0;

  do {
    const [nextCursor, keys] = await redis.scan(
      cursor,
      'MATCH',
      pattern,
      'COUNT',
      '200',
    );
    cursor = nextCursor;

    if (keys.length > 0) {
      deleted += keys.length;
      await redis.del(...keys);
    }
  } while (cursor !== '0');

  return deleted;
}

async function clearRedisSessionState(
  tenantId: string,
  phone: string,
): Promise<ResetResult['redis']> {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    return {
      enabled: false,
      deletedExactKeys: 0,
      deletedPatternKeys: 0,
      errors: ['REDIS_URL não configurado; limpeza de cache ignorada.'],
    };
  }

  const redis = new Redis(redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
  });

  const result: ResetResult['redis'] = {
    enabled: true,
    deletedExactKeys: 0,
    deletedPatternKeys: 0,
    errors: [],
  };

  try {
    await redis.connect();

    const exactKeys = [
      `ai:v2:lock:${phone}`,
      `lock:${phone}`,
      `ai:v2:typing:${phone}`,
      `typing:${phone}`,
      `ai:v2:pending_msgs:${phone}`,
      `pending_msgs:${phone}`,
      `ai:v2:debounce_count:${phone}`,
      `debounce_count:${phone}`,
      `ai:v2:last_msg:${phone}`,
      `last_msg:${phone}`,
      `ai:v2:globalState:${tenantId}:${phone}`,
      `globalState:${tenantId}:${phone}`,
      `ai:v2:history:${tenantId}:${phone}`,
      `history:${tenantId}:${phone}`,
      `ai:v2:pendingConfirmation:${tenantId}:${phone}`,
      `pendingConfirmation:${tenantId}:${phone}`,
      `rating:awaiting:${phone}`,
      `debug:ai:${tenantId}:${phone}:latest`,
      `debug:ai:${tenantId}:${phone}:rounds`,
      `debug:ai:${tenantId}:${phone}:summary`,
      `debug:ai:${tenantId}:${phone}:tools`,
    ];

    const exactDeleted = await redis.del(...exactKeys);
    result.deletedExactKeys = exactDeleted;

    const patterns = [
      `ai:v2:turn:${tenantId}:${phone}:*`,
      `ai:v2:inbound_msg:${phone}:*`,
      `debug:ai:${tenantId}:${phone}:*`,
    ];

    for (const pattern of patterns) {
      result.deletedPatternKeys += await deleteByPattern(redis, pattern);
    }
  } catch (error: any) {
    result.errors.push(
      `Falha ao limpar Redis: ${error?.message || 'erro desconhecido'}`,
    );
  } finally {
    try {
      await redis.quit();
    } catch {
      // noop
    }
  }

  return result;
}

async function main() {
  const tenantId = process.argv[2];
  const phoneArg = process.argv[3];
  const confirmed = process.argv.includes('--confirm');

  if (!tenantId || !phoneArg || !confirmed) {
    throw new Error(`Parâmetros inválidos.\n\n${usage()}`);
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL não definido no ambiente atual.');
  }

  const requestedPhone = String(phoneArg).trim();
  const normalizedPhone = normalizePhone(requestedPhone);

  const pool = new Pool({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool as any) });

  try {
    const clientByExact = await prisma.client.findFirst({
      where: {
        tenantId,
        phone: requestedPhone,
        deletedAt: null,
      },
      select: {
        id: true,
        phone: true,
      },
    });

    const clientByNormalized =
      clientByExact || normalizedPhone === requestedPhone
        ? null
        : await prisma.client.findFirst({
            where: {
              tenantId,
              phone: normalizedPhone,
              deletedAt: null,
            },
            select: {
              id: true,
              phone: true,
            },
          });

    const client = clientByExact || clientByNormalized;

    if (!client) {
      throw new Error(
        `Cliente não encontrado para tenant ${tenantId} com telefone ${requestedPhone}.`,
      );
    }

    const resolvedPhone = client.phone;

    const conversation = await prisma.conversation.findUnique({
      where: {
        tenantId_clientPhone: {
          tenantId,
          clientPhone: resolvedPhone,
        },
      },
      select: {
        id: true,
      },
    });

    const dbResult = await prisma.$transaction(async (tx) => {
      const deletedMessages = conversation
        ? (
            await tx.message.deleteMany({
              where: {
                conversationId: conversation.id,
              },
            })
          ).count
        : 0;

      const deletedQuoteConversationStates = (
        await tx.quoteConversationState.deleteMany({
          where: {
            tenantId,
            clientId: client.id,
          },
        })
      ).count;

      const deletedQuoteDrafts = (
        await tx.quoteDraft.deleteMany({
          where: {
            tenantId,
            clientId: client.id,
          },
        })
      ).count;

      const deletedClientAnswers = (
        await tx.clientAnswer.deleteMany({
          where: {
            clientId: client.id,
          },
        })
      ).count;

      const deletedAiTurnEvents = (
        await tx.aiTurnEvent.deleteMany({
          where: {
            tenantId,
            OR: [
              { phone: resolvedPhone },
              ...(conversation ? [{ conversationId: conversation.id }] : []),
            ],
          },
        })
      ).count;

      const deletedAiStateSnapshots = (
        await tx.aiStateSnapshot.deleteMany({
          where: {
            tenantId,
            OR: [
              { phone: resolvedPhone },
              ...(conversation ? [{ conversationId: conversation.id }] : []),
            ],
          },
        })
      ).count;

      await tx.client.update({
        where: {
          id: client.id,
        },
        data: {
          name: resolvedPhone,
          email: null,
          cpfCnpj: null,
          birthDate: null,
          notes: null,
          tags: [],
          optOut: false,
        },
      });

      if (conversation) {
        await tx.conversation.update({
          where: {
            id: conversation.id,
          },
          data: {
            clientName: resolvedPhone,
            status: 'BOT',
            pipelineState: 'GATHERING',
            lastDecisionId: null,
            lastMessageAt: null,
            closedAt: null,
            closedReason: null,
            stateVersion: 0,
          },
        });
      }

      return {
        deletedMessages,
        deletedQuoteConversationStates,
        deletedQuoteDrafts,
        deletedClientAnswers,
        deletedAiTurnEvents,
        deletedAiStateSnapshots,
      };
    });

    const redisResult = await clearRedisSessionState(tenantId, resolvedPhone);

    const output: ResetResult = {
      tenantId,
      requestedPhone,
      resolvedPhone,
      clientId: client.id,
      conversationId: conversation?.id || null,
      db: dbResult,
      redis: redisResult,
    };

    console.log(JSON.stringify(output, null, 2));
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('[reset-client-data] Falha ao resetar dados do cliente.');
  console.error(error);
  process.exitCode = 1;
});
