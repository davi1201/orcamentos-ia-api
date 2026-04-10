import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AutomationService } from './automation.service';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../redis/redis.service';

describe('AutomationService', () => {
  let service: AutomationService;
  let prisma: any;
  let whatsapp: any;
  let config: any;
  let redis: any;

  beforeEach(async () => {
    prisma = {
      professional: { findMany: jest.fn() },
      conversation: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        updateMany: jest.fn(),
      },
      message: { findFirst: jest.fn() },
      automationLog: { create: jest.fn() },
      appointment: { findUnique: jest.fn() },
    };

    whatsapp = {
      sendText: jest.fn(),
      sendRatingRequest: jest.fn(),
    };

    config = {
      get: jest.fn((key: string) => {
        const values: Record<string, string> = {
          ABANDON_THRESHOLD_MINUTES: '120',
          ABANDON_MAX_AGE_HOURS: '6',
          ABANDON_POST_SERVICE_GRACE_HOURS: '24',
        };
        return values[key];
      }),
    };

    redis = {
      get: jest.fn(),
      set: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AutomationService,
        { provide: PrismaService, useValue: prisma },
        { provide: WhatsappService, useValue: whatsapp },
        { provide: ConfigService, useValue: config },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();

    service = module.get<AutomationService>(AutomationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('deve buscar abandono apenas com filtros de segurança', async () => {
    prisma.professional.findMany.mockResolvedValue([]);
    prisma.conversation.findMany.mockResolvedValue([]);

    await (service as any).processAbandonedConversations();

    expect(prisma.conversation.findMany).toHaveBeenCalledTimes(1);
    const findManyArg = prisma.conversation.findMany.mock.calls[0][0];

    expect(findManyArg.where.messages.some.direction).toBe('INBOUND');
    expect(findManyArg.where.client.AND).toHaveLength(3);
  });

  it('não deve enviar recuperação quando cliente está aguardando avaliação', async () => {
    prisma.professional.findMany.mockResolvedValue([]);
    prisma.conversation.findMany.mockResolvedValue([
      {
        id: 'conv-1',
        tenantId: 'tenant-1',
        clientPhone: '554499999999',
        tenant: { aiName: 'Bia', name: 'Clínica X', businessTypeId: null },
        messages: [{ direction: 'OUTBOUND' }],
      },
    ]);
    redis.get.mockResolvedValue('1');

    await (service as any).processAbandonedConversations();

    expect(whatsapp.sendText).not.toHaveBeenCalled();
    expect(prisma.conversation.updateMany).not.toHaveBeenCalled();
  });

  it('deve enviar recuperação e encerrar conversa quando elegível', async () => {
    prisma.professional.findMany.mockResolvedValue([]);
    prisma.conversation.findMany.mockResolvedValue([
      {
        id: 'conv-1',
        tenantId: 'tenant-1',
        clientPhone: '554499999999',
        tenant: { aiName: 'Bia', name: 'Clínica X', businessTypeId: null },
        messages: [{ direction: 'OUTBOUND' }],
      },
    ]);
    redis.get.mockResolvedValue(null);
    prisma.conversation.findUnique.mockResolvedValue({
      status: 'BOT',
      closedAt: null,
      lastMessageAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
    });
    prisma.message.findFirst.mockResolvedValue({ direction: 'OUTBOUND' });
    prisma.conversation.updateMany.mockResolvedValue({ count: 1 });
    prisma.automationLog.create.mockResolvedValue({ id: 'log-1' });

    await (service as any).processAbandonedConversations();

    expect(whatsapp.sendText).toHaveBeenCalledTimes(1);
    expect(prisma.conversation.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.automationLog.create).toHaveBeenCalledTimes(1);
  });
});
