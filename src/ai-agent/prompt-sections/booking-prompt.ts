// src/ai-agent/prompt-sections/booking-prompt.ts
import { PromptBuildContext } from '../ai-prompt-builder.service';
import { professionalIcon } from './prompt-helpers';

function formatServicePrice(value: unknown): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 'valor a confirmar';
  if (Math.abs(numeric) < 0.000001) return 'Gratuito';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 2,
  }).format(numeric);
}

export function buildBookingState(ctx: PromptBuildContext): string {
  const {
    selectedServiceIds,
    selectedServiceDetails,
    selectedDate,
    selectedTime,
    selectedProfessionalId,
    availableProfessionals,
    hasConfirmedSummary,
  } = ctx;

  const svcInfo = selectedServiceDetails?.length
    ? selectedServiceDetails.map((sv) => sv.name).join(', ')
    : 'nenhum';

  let fmtDate = selectedDate;
  if (selectedDate) {
    const [y, m, d] = selectedDate.split('-');
    const dateObj = new Date(`${selectedDate}T12:00:00`);
    const weekday = dateObj.toLocaleDateString('pt-BR', {
      weekday: 'long',
      timeZone: 'America/Sao_Paulo',
    });
    fmtDate = `${d}/${m}/${y} (${weekday})`;
  }

  const profName =
    availableProfessionals?.find((p) => p.id === selectedProfessionalId)
      ?.name || '';

  const lines = [
    `Serviço: ${selectedServiceIds?.length ? `✅ ${svcInfo}` : '⏳'}`,
    `Profissional: ${selectedProfessionalId ? `✅ ${profName}` : '⏳'}`,
    `Data: ${fmtDate ? `✅ ${fmtDate}` : '⏳'} | Horário: ${selectedTime ? `✅ ${selectedTime}` : '⏳'}`,
    `Pagamento: ${ctx.hasActivePackageForService ? '📦 Incluso no pacote' : '💵 Pagamento no local'}`,
    `Resumo: ${selectedTime ? (hasConfirmedSummary ? '✅' : '⏳ Apresentar') : '---'} | Confirmado: ${hasConfirmedSummary ? '✅' : '⏳'}`,
  ];

  if (ctx.isThirdParty) {
    lines.push(
      `👥 Terceiro: ${ctx.attendeeName || '⏳'} | Tel: ${ctx.attendeePhone || '⏳ Perguntar'}`,
    );
  }

  if (availableProfessionals?.length) {
    lines.push(
      '',
      'Profissionais:',
      ...availableProfessionals.map(
        (p) =>
          `  ${professionalIcon(p.sex)} ${p.name} (ID: ${p.id})${p.description ? ` — ${p.description}` : ''}`,
      ),
    );
    if (ctx.lastProfessionalForService) {
      lines.push(
        `⭐ Último deste serviço: ${ctx.lastProfessionalForService.name}`,
      );
    }
  }

  if (selectedServiceDetails?.length) {
    lines.push(
      '',
      'Serviços (use estes IDs):',
      ...selectedServiceDetails.map(
        (sv) =>
          `  ${sv.name} | ${ctx.hasActivePackageForService ? 'Pacote' : formatServicePrice(sv.price)} | ${sv.durationMin}min | ID: ${sv.id}`,
      ),
    );
  }
  return lines.join('\n');
}

export function buildBookingFlow(ctx: PromptBuildContext): string {
  const {
    selectedDate,
    selectedServiceDetails,
    availableProfessionals,
    hasConfirmedSummary,
    selectedProfessionalId,
  } = ctx;
  const lines: string[] = [];

  const multiProf =
    (availableProfessionals?.length ?? 0) > 1 && !selectedProfessionalId;

  if (!availableProfessionals?.length && !selectedProfessionalId) {
    lines.push(
      '⚠️ Nenhum profissional disponível. Informe o cliente e ofereça outro serviço ou contato posterior.',
    );
    return lines.join('\n');
  }

  // Current step
  if (multiProf) {
    lines.push('PASSO ATUAL: ESCOLHA DO PROFISSIONAL');
    if (ctx.lastProfessionalForService) {
      lines.push(
        `Cliente já foi atendido por *${ctx.lastProfessionalForService.name}*. Pergunte se quer repetir ou outro.`,
      );
    } else {
      lines.push('Apresente profissionais e pergunte com qual deseja agendar.');
    }
  } else if (!selectedDate) {
    lines.push('PASSO ATUAL: DATA E HORÁRIO');
    lines.push(
      'Se cliente já informou dia+hora → get_available_slots → se disponível, apresente resumo + "Posso confirmar?" (NÃO peça confirmação do horário separadamente).',
    );
    lines.push(
      `Se não especificou → pergunte data e período (${(ctx.availablePeriods ?? ['manhã', 'tarde']).join('/')}) → get_available_slots com period.`,
    );
    lines.push(
      '"Próximo horário" → get_available_slots com data de HOJE. Máx 6 horários por vez.',
    );
    lines.push(
      '⚠️ OTIMIZAÇÃO: Quando o horário solicitado está disponível, inclua o resumo completo NA MESMA resposta + "Posso confirmar?".',
    );
  } else if (!hasConfirmedSummary) {
    lines.push('PASSO ATUAL: RESUMO + CONFIRMAÇÃO');
    lines.push(
      'RESUMO OBRIGATÓRIO (inclua TODOS os campos):',
      '  👤 Profissional: nome',
      '  📅 Data: dia da semana, DD de mês às HH:mm',
      '  💼 Serviço(s): nome(s)',
    );
    if (ctx.hasActivePackageForService) {
      lines.push(
        '  💰 Valor: *Incluso no pacote* (informe sessões usadas/restantes via get_client_active_packages)',
      );
    } else {
      lines.push(
        '  💰 Valor: total do(s) serviço(s) (se valor for 0, escreva *Gratuito*)',
      );
    }
    lines.push(
      'Pergunte: "Posso confirmar?"',
      'Quando confirmar → create_appointment IMEDIATAMENTE com datetime ISO EXATO do slot.',
      '⚠️ SÓ diga "confirmado" DEPOIS de chamar create_appointment e receber sucesso com código.',
      'Após criação → mostre resumo final com o *código do agendamento* retornado pela ferramenta.',
    );
  } else {
    lines.push(
      'Agendamento confirmado. Agradeça e pergunte se precisa de algo mais.',
    );
  }

  // Full flow summary
  lines.push('');
  if ((availableProfessionals?.length ?? 0) > 1) {
    lines.push('- Profissional → apresente opções');
  }
  lines.push('- Data/período → get_available_slots → apresente');
  if (selectedServiceDetails?.length) {
    const ids = selectedServiceDetails.map((sv) => `"${sv.id}"`).join(', ');
    lines.push(`   serviceIds: [${ids}]`);
  }
  if (availableProfessionals?.length === 1) {
    lines.push(
      `   professionalId: ${availableProfessionals[0].id} (${availableProfessionals[0].name})`,
    );
  }
  lines.push('- Resumo → confirmar → create_appointment');

  // Rules
  lines.push(
    '',
    'REGRAS:',
    '- Nunca verbalize bastidores do fluxo (ex: "vamos direto aos serviços", "agora estamos na etapa X").',
    '- Horários SOMENTE de get_available_slots. Esses slots já excluem bloqueios e pausas do profissional. Indisponível → ofereça 3 mais próximos.',
    '- datetime para create_appointment: COPIE LITERALMENTE o campo ISO do slot.',
    '- SLOT_CONFLICT → busque novamente → apresente novas opções.',
    '- Urgência → busque hoje sem filtro. Sem vagas hoje → register_urgent_queue + próximo dia.',
    '- "Pacote" mencionado → list_service_packages antes de confirmar.',
  );

  // Deviation + complaint inline
  lines.push(
    '',
    `Off-topic → responda brevemente → retome agendamento. Nunca abandone o fluxo.`,
    'Reclamação → register_complaint(category, description) IMEDIATAMENTE.',
  );

  return lines.join('\n');
}

export function buildBookingInstruction(ctx: PromptBuildContext): string {
  const lines: string[] = [];
  if (ctx.isGreeting) {
    lines.push(
      'Retribua saudação na primeira linha + prossiga com agendamento.',
    );
  }

  const multiProf =
    (ctx.availableProfessionals?.length ?? 0) > 1 &&
    !ctx.selectedProfessionalId;

  if (multiProf) {
    lines.push(
      'AGORA: Apresente profissionais e pergunte com qual agendar. ⛔ Não pergunte data antes.',
    );
  } else if (!ctx.selectedDate) {
    lines.push(
      'AGORA: Busque horários com get_available_slots. Se o cliente já pediu data+hora e está disponível → mostre resumo + "Posso confirmar?" em UMA resposta. NÃO confirme horário separado.',
    );
  } else if (!ctx.hasConfirmedSummary) {
    lines.push(
      'AGORA: Apresente resumo e pergunte "Posso confirmar?". Ao confirmar → chame create_appointment. SÓ confirme ao cliente APÓS receber o código da ferramenta.',
    );
  } else {
    lines.push('Agendamento confirmado. Agradeça.');
  }

  lines.push(
    'Use dados do ESTADO ATUAL. Não peça info que já tem. ⛔ NUNCA invente dados.',
  );
  if (!ctx.hasActivePackageForService) {
    lines.push(
      'PAGAMENTO: Serviço avulso → select_payment_method. Pacote novo → perguntar "local ou link" (se link: CPF → buy_package).',
    );
  }
  if (ctx.isThirdParty) {
    lines.push(
      `Terceiro: inclua "${ctx.attendeeName}" no resumo. Pergunte telefone se não informado.`,
    );
  }
  return lines.join('\n');
}
