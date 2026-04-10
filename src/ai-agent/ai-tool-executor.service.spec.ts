import { AiToolExecutorService } from './ai-tool-executor.service';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

describe('AiToolExecutorService', () => {
  let service: AiToolExecutorService;
  let prisma: any;
  let aiDebug: any;

  beforeEach(() => {
    prisma = {
      businessHour: { findMany: jest.fn() },
      professional: { findMany: jest.fn() },
      client: { findFirst: jest.fn() },
      appointment: { findFirst: jest.fn() },
      service: { findMany: jest.fn() },
      serviceCategory: { findFirst: jest.fn() },
    };

    aiDebug = {
      logToolExecution: jest.fn(async () => undefined),
    };

    service = new AiToolExecutorService(
      prisma,
      { del: jest.fn() } as any,
      {} as any,
      {} as any,
      { sendText: jest.fn() } as any,
      {} as any,
      aiDebug,
      {
        globalState: jest.fn(),
        history: jest.fn(),
        legacyGlobalState: jest.fn(),
        legacyHistory: jest.fn(),
      } as any,
    );
  });

  it('deve listar apenas profissionais elegíveis (serviço + horário configurado)', async () => {
    prisma.businessHour.findMany.mockResolvedValue([{ id: 'bh-global' }]);
    prisma.professional.findMany.mockResolvedValue([
      {
        id: 'prof-1',
        name: 'Ana',
        sex: 'F',
        description: null,
        businessHours: [{ isOpen: true }],
      },
      {
        id: 'prof-2',
        name: 'Bruno',
        sex: 'M',
        description: null,
        businessHours: [{ isOpen: false }],
      },
      {
        id: 'prof-3',
        name: 'Carla',
        sex: 'F',
        description: null,
        businessHours: [],
      },
    ]);
    prisma.client.findFirst.mockResolvedValue(null);

    const raw = await service.execute(
      'tenant-1',
      '5511999999999',
      'list_professionals',
      {},
    );

    const result = JSON.parse(raw);

    expect(Array.isArray(result)).toBe(true);
    expect(result.map((p: any) => p.professionalId)).toEqual([
      'prof-1',
      'prof-3',
    ]);
    expect(result.some((p: any) => p.professionalId === 'prof-2')).toBe(false);
  });

  it('deve filtrar list_services por profissionais elegíveis', async () => {
    prisma.businessHour.findMany.mockResolvedValue([{ id: 'bh-global' }]);
    prisma.professional.findMany.mockResolvedValue([
      {
        id: 'prof-1',
        name: 'Ana',
        sex: 'F',
        description: null,
        businessHours: [{ isOpen: true }],
      },
    ]);
    prisma.client.findFirst.mockResolvedValue(null);
    prisma.service.findMany.mockResolvedValue([
      {
        id: 'svc-1',
        name: 'Liberação miofacial',
        description: null,
        price: 140,
        durationMin: 60,
      },
    ]);

    const raw = await service.execute(
      'tenant-1',
      '5511999999999',
      'list_services',
      {},
    );

    const result = JSON.parse(raw);

    expect(Array.isArray(result)).toBe(true);
    expect(prisma.service.findMany).toHaveBeenCalled();

    const callArg = prisma.service.findMany.mock.calls[0][0];
    expect(callArg.where.professionals.some.professionalId.in).toEqual([
      'prof-1',
    ]);
  });

  it('deve retornar vazio quando professionalId informado não for elegível', async () => {
    prisma.businessHour.findMany.mockResolvedValue([{ id: 'bh-global' }]);
    prisma.professional.findMany.mockResolvedValue([
      {
        id: 'prof-1',
        name: 'Ana',
        sex: 'F',
        description: null,
        businessHours: [{ isOpen: true }],
      },
    ]);

    const raw = await service.execute(
      'tenant-1',
      '5511999999999',
      'list_services',
      { professionalId: 'prof-invalido' },
    );

    expect(JSON.parse(raw)).toEqual([]);
    expect(prisma.service.findMany).not.toHaveBeenCalled();
  });
});
