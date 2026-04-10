import { IntentType } from '../machines/machine.interface';
import { IntentRouterService } from './intent-router.service';

describe('IntentRouterService', () => {
  let service: IntentRouterService;

  beforeEach(() => {
    service = new IntentRouterService({ call: jest.fn() } as any);
  });

  it('roteia pergunta de parcelamento para FAQ mesmo após gerenciamento', async () => {
    const intent = await service.determineIntent(
      'Vocês parcelam no cartão?\n?',
      [],
      IntentType.MANAGE_APPOINTMENT,
      undefined,
      true,
    );

    expect(intent).toBe(IntentType.FAQ_SUPPORT);
  });

  it('mantém gerenciamento para confirmação curta contextual', async () => {
    const intent = await service.determineIntent(
      'Sim',
      [],
      IntentType.MANAGE_APPOINTMENT,
      undefined,
      true,
    );

    expect(intent).toBe(IntentType.MANAGE_APPOINTMENT);
  });

  it('mantém gerenciamento para pergunta explícita sobre agendamento existente', async () => {
    const intent = await service.determineIntent(
      'Qual é o meu horário?',
      [],
      IntentType.MANAGE_APPOINTMENT,
      undefined,
      true,
    );

    expect(intent).toBe(IntentType.MANAGE_APPOINTMENT);
  });
});
