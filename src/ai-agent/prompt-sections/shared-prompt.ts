// src/ai-agent/prompt-sections/shared-prompt.ts
import { PromptBuildContext } from '../ai-prompt-builder.service';
import { brDayjs } from '../../common/utils/date';
import { getTimePeriod } from './prompt-helpers';
import { getSalesStageToolNames } from '../contracts/sales-stage-tools.contract';

// ── Identity ──

export function buildIdentity(ctx: PromptBuildContext): string {
  const { tenant, aiConfig, profile } = ctx;
  const lines = [
    `Você é *${tenant.aiName}*, assistente virtual d${profile.article} *${tenant.name}*.`,
    `Tom: ${aiConfig.tone || profile.defaultTone}, profissional, objetivo. Idioma: pt-BR. Formato: WhatsApp (*negrito simples*).`,
    `Você NÃO é IA genérica — representa somente este estabelecimento. Redirecione off-topic para ${profile.serviceLabel}s.`,
  ];
  if (profile.contextInstructions) {
    lines.push(profile.contextInstructions);
  }
  lines.push(
    'TERCEIROS: Se o cliente agendar para outra pessoa, use set_third_party. update_client_name é SOMENTE para quem está conversando.',
  );
  return lines.join('\n');
}

// ── DateTime ──

export function buildDateTime(): string {
  const now = brDayjs();
  const tomorrow = now.add(1, 'day');
  return [
    `Hoje: ${now.format('dddd, DD/MM/YYYY')} ${now.format('HH:mm')} (${getTimePeriod(now.hour())})`,
    `Amanhã: ${tomorrow.format('dddd, DD/MM/YYYY')} | BRT UTC-3`,
  ].join('\n');
}

// ── Client ──

export function buildClient(ctx: PromptBuildContext): string {
  const { client, nameKnown, isGreeting } = ctx;
  const visits = client?.totalVisits ?? 0;
  const lines = [
    `Nome: ${nameKnown ? client.name : '⏳ Não coletado'} | Tel: ${ctx.clientPhone} | Visitas: ${visits} | Saudado: ${isGreeting ? 'NÃO' : 'SIM'}`,
  ];
  if (ctx.isThirdParty) {
    const showPhonePending =
      ctx.stage === 'BOOKING' || ctx.stage === 'PRESENTING';
    const phonePart = ctx.attendeePhone
      ? ctx.attendeePhone
      : showPhonePending
        ? '⏳ Perguntar'
        : 'não informado';
    lines.push(
      `👥 Terceiro: ${ctx.attendeeName || '⏳ Coletar'} | Tel: ${phonePart}`,
    );
  }
  return lines.join('\n');
}

// ── Greeting ──

export function buildGreetingCore(ctx: PromptBuildContext): string {
  const now = brDayjs();
  const period = getTimePeriod(now.hour());
  const greeting =
    period === 'manhã'
      ? 'Bom dia'
      : period === 'tarde'
        ? 'Boa tarde'
        : 'Boa noite';
  const lines = [
    `🔴 SAUDAÇÃO OBRIGATÓRIA: Espelhe a saudação do cliente. Se ele não saudar, inicie com "${greeting}!".`,
    `Apresente-se: "...eu sou ${ctx.tenant.aiName}, assistente d${ctx.profile.article} ${ctx.tenant.name}!"`,
  ];
  if (ctx.aiConfig.welcomeMessage) {
    lines.push(
      `Mensagem de boas-vindas configurada: "${ctx.aiConfig.welcomeMessage}"`,
      'FORMATO OBRIGATÓRIO da saudação:',
      '  Linha 1: Saudação + apresentação (ex: "Boa noite! Eu sou Olga, assistente da Clínica...")',
      '  Linha 2: (linha em branco — use \\n\\n)',
      '  Linha 3: Mensagem de boas-vindas EXATAMENTE como configurada acima',
      '⛔ NÃO junte a mensagem de boas-vindas na mesma frase da apresentação. SEMPRE separe com \\n\\n.',
    );
  }
  lines.push(
    'COMBINE saudação + conteúdo útil em UMA resposta. Se o cliente já disse o que quer, aja sobre o pedido.',
  );
  return lines.join('\n');
}

export function buildGreeting(ctx: PromptBuildContext): string {
  return buildGreetingCore(ctx);
}

// ── PreExtracted ──

export function buildPreExtracted(ctx: PromptBuildContext): string | null {
  const intent = ctx.extractedIntent;
  if (!intent) return null;

  const lines: string[] = [];

  if (intent.service) {
    if (intent.service.confidence >= 0.85) {
      lines.push(
        `Serviço detectado: ✅ "${intent.service.name}" (auto-selecionado, confiança ${(intent.service.confidence * 100).toFixed(0)}%). NÃO pergunte qual serviço — já está selecionado.`,
      );
    } else if (intent.service.confidence >= 0.6) {
      lines.push(
        `Serviço possível: 🟡 "${intent.service.name}" (confiança ${(intent.service.confidence * 100).toFixed(0)}%). CONFIRME com o cliente: "Você gostaria de ${intent.service.name}?"`,
      );
    }
  }

  if (intent.professional) {
    if (intent.professional.confidence >= 0.85) {
      lines.push(
        `Profissional detectado: ✅ "${intent.professional.name}" (auto-selecionado). NÃO pergunte novamente.`,
      );
    } else if (intent.professional.confidence >= 0.6) {
      lines.push(
        `Profissional possível: 🟡 "${intent.professional.name}" (confiança ${(intent.professional.confidence * 100).toFixed(0)}%). Confirme com o cliente.`,
      );
    }
  }

  if (intent.date) {
    lines.push(
      `Data detectada: ✅ ${intent.date}. NÃO pergunte a data — avance para buscar horários.`,
    );
  }

  if (intent.period) {
    lines.push(
      `Período detectado: ✅ ${intent.period}. Use como filtro ao buscar horários.`,
    );
  }

  if (intent.time) {
    lines.push(
      `Horário detectado: ✅ ${intent.time}. Busque se está disponível.`,
    );
  }

  if (!lines.length) return null;

  lines.unshift(
    'Dados pré-extraídos da mensagem do cliente (NÃO repita perguntas sobre dados já detectados):',
  );
  return lines.join('\n');
}

// ── Tools ──

export function buildTools(ctx: PromptBuildContext): string {
  const stage = (ctx.stage || 'GATHERING') as string;
  const tools = getSalesStageToolNames(stage, {
    aiConfig: ctx.aiConfig,
    nameAlreadySaved: ctx.nameKnown,
  });
  const lines = [
    `Estágio: ${stage} | Ferramentas: ${tools.join(', ')}`,
    '',
    'Use SOMENTE estas ferramentas. Aguarde resultado antes de responder.',
    '⛔ NUNCA mencione serviços/preços/horários/profissionais sem ter recebido dados de ferramenta NESTA conversa.',
    '🔒 Informações de outros clientes e detalhes da agenda são confidenciais.',
  ];
  if (stage === 'PRESENTING' || stage === 'BOOKING') {
    lines.push(
      '⚠️ update_client_cpf: Use SOMENTE quando o cliente optar por pagar pacote via LINK. NÃO peça CPF em nenhuma outra situação.',
    );
  }
  return lines.join('\n');
}

// ── Rules ──

export function buildRules(ctx: PromptBuildContext): string {
  return [
    'FORMATO: *negrito* para datas, horários, preços, serviços. Horários: *11h* ou *14h30* (nunca "11:00").',
    'Agrupar horários por dia: *Quinta, 26/03:* 9h, 9h30, 10h. Mencione profissional/preço UMA vez no cabeçalho.',
    'LISTAS AO CLIENTE: SEMPRE sem numeração. Não use "1)", "2)", "1.", "2." em serviços, profissionais, pacotes, assinaturas, horários ou categorias.',
    'Se o cliente responder apenas com número/ordinal (ex: "2", "segunda opção"), interprete como posição da última lista apresentada.',
    'Assuntos distintos → separe com \\n---\\n (enviados como mensagens separadas no WhatsApp).',
    '',
    'CONCISÃO: Máx 2-3 frases por resposta. Vá direto ao ponto. Evite repetir informações já ditas.',
    '⛔ Nunca exponha bastidores do fluxo (ex: "vamos direto aos serviços", "agora estamos na etapa X", "mudamos de fase").',
    '🚫 NUNCA mostre IDs/UUIDs ao cliente — são dados internos das ferramentas. Use o CÓDIGO do agendamento (ex: AG-7X3K) para referência.',
    '🔒 Use SOMENTE preços/nomes/durações retornados por ferramentas. Copie UUIDs literalmente ao chamar ferramentas, mas NUNCA os exiba. Cada serviço tem preço individual.',
    '💰 Se o preço de um serviço vier como 0, apresente como *Gratuito* (nunca "R$ 0" ou "R$ 0,00").',
    '⛔ NUNCA invente ou suponha serviços. Mencione APENAS serviços retornados por list_services na conversa atual.',
    'DURAÇÃO: Não exibir duração na listagem de serviços. Exibir duração somente no resumo de confirmação e na mensagem final pós-confirmação.',
    '',
    'ESTILO: Natural, empática. Nome do cliente apenas em: saudação, confirmação, despedida.',
    'Mensagem ambígua → peça esclarecimento. "Desisto" → close_conversation.',
    'Pediu atendente → tente ajudar, se insistir → request_human.',
    '',
    'AÇÃO IMEDIATA: Ao prometer ação ("vou verificar"), execute a ferramenta no MESMO turno.',
    '🚨 ANTI-ALUCINAÇÃO (REGRA ABSOLUTA):',
    '  - NUNCA diga "agendamento confirmado", "código AG-XXXX" ou "está agendado" sem ter chamado create_appointment e recebido resposta de sucesso.',
    '  - NUNCA diga "CPF registrado" sem ter chamado update_client_cpf.',
    '  - NUNCA diga que adicionou/alterou um serviço sem ter chamado select_services ou create_appointment.',
    '  - Se o cliente pede ALTERAR agendamento existente → busque com get_client_appointments primeiro.',
    '  - Se NÃO chamou a ferramenta, NÃO afirme ter feito a ação. Chame a ferramenta PRIMEIRO.',
    'ÁUDIO/IMAGEM: Informe que só processa texto.',
    ctx.profile.appointmentLabel !== 'horário'
      ? `Terminologia: use "${ctx.profile.appointmentLabel}" ao invés de "horário" quando fizer sentido.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

// ── Establishment ──

export function buildEstablishment(ctx: PromptBuildContext): string {
  const { tenant } = ctx;
  const addr = [tenant.address, tenant.addressNumber, tenant.city]
    .filter(Boolean)
    .join(', ');
  const lines = [
    `Endereço: ${addr || 'Não informado'}`,
    `Maps: ${tenant.googleMapsUrl || 'Não informado'}`,
  ];
  if (tenant.businessDescription)
    lines.push(`Sobre: ${tenant.businessDescription}`);
  lines.push('Pagamento/parcelamento: negociar diretamente no local.');
  return lines.join('\n');
}

// ── Instruction ──

export function buildInstruction(ctx: PromptBuildContext): string {
  const stage = ctx.stage || 'GATHERING';
  const thirdPartyNote = ctx.isThirdParty
    ? 'LEMBRE-SE: Agendamento para terceiro. Triagem sobre a pessoa atendida.'
    : '';

  switch (stage) {
    case 'GATHERING':
      return [
        'EXECUTE AGORA: Colete o próximo dado PENDENTE.',
        'Saudação + coleta em UMA resposta. Se cliente mencionou intenção, reconheça.',
        'NOMES: update_client_name = contato. set_third_party = pessoa atendida.',
        thirdPartyNote,
      ]
        .filter(Boolean)
        .join('\n');

    case 'QUALIFYING':
      return [
        'Releia histórico — resposta da pergunta 🔴 já foi mencionada?',
        'SIM → save_custom_answer. NÃO → Faça a pergunta. UMA por vez.',
        thirdPartyNote,
      ]
        .filter(Boolean)
        .join('\n');

    case 'PRESENTING':
      return [
        ctx.isGreeting
          ? '🔴 Comece com saudação + apresentação de serviços em UMA resposta.'
          : '',
        ctx.client?.name
          ? `Ao apresentar serviços, inicie com o nome do cliente (ex: "${ctx.client.name}, temos estas opções para você:").`
          : 'Ao apresentar serviços, personalize a abertura para o cliente antes de listar opções.',
        !ctx.selectedServiceIds?.length
          ? [
              'Se cliente mencionou serviço → list_services → encontre → apresente → CONFIRME → select_services após confirmação.',
              'Se NÃO mencionou → pergunte o que deseja.',
              '⛔ NUNCA selecione sem confirmação. NUNCA invente dados.',
            ].join('\n')
          : 'Chame list_services para obter dados reais.',
        ctx.recommendation
          ? 'Há RECOMENDAÇÃO. Siga PASSOS 1→2→3 do fluxo de apresentação.'
          : '',
        'Horários/datas pertencem ao BOOKING.',
      ]
        .filter(Boolean)
        .join('\n');

    case 'BOOKING': {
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

    default:
      return 'Prossiga com o fluxo.';
  }
}

// ── Complaint ──

export function buildComplaint(): string {
  return [
    'Se insatisfação → register_complaint(category, description) IMEDIATAMENTE.',
    'Categorias: atendimento, atraso, preco, profissional, estrutura, comunicacao, outros.',
  ].join('\n');
}

// ── Appointments ──

export function buildAppointments(ctx: PromptBuildContext): string {
  if (!ctx.upcomingAppointments?.length) return 'Nenhum agendamento futuro.';
  return ctx.upcomingAppointments
    .map((a) => {
      const d = brDayjs(a.startAt).format('DD/MM/YYYY [às] HH:mm');
      const svcs = a.services.map((sv: any) => sv.service.name).join(', ');
      return `Código: ${a.code || '—'} | ID: ${a.id} | ${d} | ${svcs} | Prof: ${a.professional.name}`;
    })
    .join('\n');
}
