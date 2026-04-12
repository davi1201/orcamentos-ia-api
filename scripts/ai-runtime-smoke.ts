import { getSalesStageToolNames } from '../src/ai-agent/contracts/sales-stage-tools.contract';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function run(): void {
  const aiConfig = {
    collectCpf: true,
    collectBirthDate: true,
    hasCategories: true,
  };

  const gathering = getSalesStageToolNames('GATHERING', {
    aiConfig,
    nameAlreadySaved: false,
  });
  const qualifying = getSalesStageToolNames('QUALIFYING', { aiConfig });
  const presenting = getSalesStageToolNames('PRESENTING', { aiConfig });
  const booking = getSalesStageToolNames('BOOKING', { aiConfig });

  assert(
    gathering.includes('update_client_name'),
    'GATHERING sem update_client_name',
  );
  assert(
    gathering.includes('set_third_party'),
    'GATHERING sem set_third_party',
  );
  assert(
    qualifying.includes('save_custom_answer'),
    'QUALIFYING sem save_custom_answer',
  );
  assert(
    presenting.includes('list_services') &&
      presenting.includes('select_services'),
    'PRESENTING sem list/select services',
  );
  assert(
    booking.includes('get_available_slots') &&
      booking.includes('select_payment_method'),
    'BOOKING sem fluxo mínimo de disponibilidade + pagamento',
  );
  assert(
    !booking.includes('create_appointment'),
    'BOOKING ainda expõe create_appointment (legado)',
  );
  assert(
    !booking.includes('check_subscription_balance'),
    'BOOKING ainda expõe check_subscription_balance (legado)',
  );
  assert(
    !presenting.includes('check_subscription_balance'),
    'PRESENTING ainda expõe check_subscription_balance (legado)',
  );

  console.log('[ai-runtime-smoke] OK');
  console.log('GATHERING:', gathering.join(', '));
  console.log('QUALIFYING:', qualifying.join(', '));
  console.log('PRESENTING:', presenting.join(', '));
  console.log('BOOKING:', booking.join(', '));
}

run();
