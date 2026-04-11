import { AiAgentService } from './ai-agent.service';

describe('AiAgentService', () => {
  let service: AiAgentService;
  let prismaMock: { tenantFaqInfo: { findMany: jest.Mock } };

  beforeEach(() => {
    prismaMock = {
      tenantFaqInfo: {
        findMany: jest.fn(),
      },
    };

    service = new AiAgentService(
      prismaMock as any,
      {} as any,
      {} as any,
      {} as any,
      { getActiveModelName: jest.fn(() => 'claude-haiku-4-5-20251001') } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { classify: jest.fn(() => ({ type: 'ALLOW' })) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { get: jest.fn(() => '6500') } as any,
      null, // MASTRA_ORCHESTRATOR
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('deve detectar cenário de objeto esquecido para escalonamento humano', () => {
    const result = (service as any).detectForcedHumanEscalation(
      'Acho que esqueci meu celular no estabelecimento',
    );

    expect(result).toBeTruthy();
    expect(result.reason).toContain('objeto pessoal');
  });

  it('deve detectar cenário de emergência para escalonamento humano', () => {
    const result = (service as any).detectForcedHumanEscalation(
      'Estou com falta de ar e dor no peito depois do atendimento',
    );

    expect(result).toBeTruthy();
    expect(result.customerMessage).toContain('SAMU 192');
  });

  it('não deve escalar automaticamente em pergunta comum de agenda', () => {
    const result = (service as any).detectForcedHumanEscalation(
      'Quais horarios tem para hoje?',
    );

    expect(result).toBeNull();
  });

  it('deve escalar para humano quando pergunta de FAQ não tem cobertura ativa', async () => {
    prismaMock.tenantFaqInfo.findMany.mockResolvedValue([]);

    const result = await (service as any).detectFaqWithoutCoverageEscalation(
      'tenant-1',
      'Vocês aceitam pix e cartão?',
    );

    expect(prismaMock.tenantFaqInfo.findMany).toHaveBeenCalled();
    expect(result).toBeTruthy();
    expect(result.reason).toContain('sem nenhuma cobertura ativa');
  });

  it('não deve escalar quando existe FAQ ativo na categoria detectada', async () => {
    prismaMock.tenantFaqInfo.findMany.mockResolvedValue([
      {
        category: 'PAYMENT_METHODS',
        title: 'Formas de pagamento',
        content: 'Aceitamos pix, cartão de crédito e débito.',
      },
    ]);

    const result = await (service as any).detectFaqWithoutCoverageEscalation(
      'tenant-1',
      'Quais formas de pagamento vocês aceitam?',
    );

    expect(result).toBeNull();
  });

  it('não deve consultar FAQ coverage para mensagem de agendamento', async () => {
    const result = await (service as any).detectFaqWithoutCoverageEscalation(
      'tenant-1',
      'Quero agendar para amanhã às 10h',
    );

    expect(result).toBeNull();
    expect(prismaMock.tenantFaqInfo.findMany).not.toHaveBeenCalled();
  });
});
