// src/ai-agent/prompt-sections/presenting-prompt.ts
import { PromptBuildContext } from '../ai-prompt-builder.service';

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

export function buildPresentingState(ctx: PromptBuildContext): string {
  const lines: string[] = [];
  if (ctx.evaluationService) {
    const accepted = ctx.selectedServiceIds?.includes(ctx.evaluationService.id);
    lines.push(
      `Avaliação de entrada (sugestão): ${accepted ? '✅ Aceita' : '💡 Opcional'} — ${ctx.evaluationService.name} ${formatServicePrice(ctx.evaluationService.price)}`,
    );
  }
  if (ctx.recommendation) {
    const prof = ctx.recommendation.professionalName
      ? ` (por ${ctx.recommendation.professionalName})`
      : '';
    lines.push(`Recomendação: 🎯 ${ctx.recommendation.serviceName}${prof}`);
    if (ctx.hasActivePackageForRecommendation) {
      lines.push('Pacote Ativo: ✅ sessões disponíveis para este serviço');
    }
  }
  if (ctx.hasCategories) lines.push('Categorias: ✅ ativas');
  if (ctx.selectedCategoryName) {
    lines.push(`Categoria escolhida: ✅ ${ctx.selectedCategoryName}`);
  }
  lines.push(
    `Serviço escolhido: ${ctx.selectedServiceIds?.length ? '✅ Definido' : '⏳ AGUARDANDO'}`,
  );
  if (ctx.selectedServiceDetails?.length) {
    ctx.selectedServiceDetails.forEach((sv) =>
      lines.push(
        `  → ${sv.name} | ${formatServicePrice(sv.price)} | ${sv.durationMin}min`,
      ),
    );
  }
  return lines.join('\n');
}

export function buildPresentingFlow(ctx: PromptBuildContext): string {
  const lines: string[] = [];
  const customerName = ctx.client?.name?.trim();
  const customerIntro = customerName
    ? `${customerName}, temos estas opções para você:`
    : 'Temos estas opções para você:';

  if (ctx.aiConfig.explainFirst) {
    lines.push(
      `📋 MÉTODO (use SOMENTE se cliente perguntar): "${ctx.aiConfig.explainFirst}"`,
      '',
    );
  }

  if (ctx.evaluationService) {
    lines.push(
      `💡 NOVO CLIENTE: você PODE sugerir *${ctx.evaluationService.name}* (${formatServicePrice(ctx.evaluationService.price)}) como melhor porta de entrada, mas NÃO é obrigatório.`,
      'Se o cliente preferir outro serviço, respeite e siga o fluxo normalmente.',
    );
    lines.push('');
  }

  // 2 paths principais: recommendation, normal
  if (ctx.recommendation) {
    const prof = ctx.recommendation.professionalName
      ? `*${ctx.recommendation.professionalName}*`
      : 'O profissional';
    lines.push(
      `🎯 RECOMENDAÇÃO de ${prof}: *${ctx.recommendation.serviceName}*`,
      '- Apresente a recomendação e aguarde SIM/NÃO.',
    );
    if (ctx.hasActivePackageForRecommendation) {
      lines.push(
        '- Se SIM → get_client_active_packages → informe sessões disponíveis → select_services.',
      );
    } else {
      lines.push(
        `- Se SIM → list_service_packages("${ctx.recommendation.serviceId}") → ofereça pacote se houver → resolva antes de selecionar o serviço.`,
      );
    }
    lines.push(
      `- Depois: select_services(["${ctx.recommendation.serviceId}"])`,
      '- Se NÃO quiser → list_services e ofereça outras opções.',
    );
  } else {
    if (ctx.hasCategories) {
      lines.push(
        '- list_service_categories OBRIGATORIAMENTE → apresente categorias primeiro.',
      );
      lines.push(
        '- Formato recomendado ao cliente (sem numeração): "📂 *Categoria* — X serviços".',
      );
      lines.push(
        '- ⛔ NUNCA invente categoria. Use apenas os nomes retornados por list_service_categories.',
      );
      lines.push(
        '- Se houver categoria "Outros serviços", trate como serviços sem categoria.',
      );
      lines.push(
        '- Se list_service_categories retornar vazio, chame list_services imediatamente e apresente os serviços reais do banco.',
      );
      lines.push(
        '- Após escolha da categoria, chame list_services com categoryId e mostre só os serviços da categoria.',
      );
    } else {
      lines.push(
        '- list_services OBRIGATORIAMENTE. ⛔ NUNCA apresente serviços sem chamá-la.',
      );
    }
    lines.push(
      'ATALHO: Se cliente já mencionou serviço → encontre no resultado → apresente → CONFIRME → select_services APÓS confirmação.',
      `INTRODUÇÃO OBRIGATÓRIA ao listar serviços: "${customerIntro}"`,
      'FORMATO: lista sem numeração com Nome + preço. Não mostrar duração na listagem. Descrição SOMENTE se pedir.',
      'MÚLTIPLOS: select_services(["id1", "id2"]) em UMA chamada.',
      'Se o cliente responder apenas com número (ex: "2" ou "segunda opção"), interprete como posição da ÚLTIMA lista apresentada.',
    );
  }

  // Packages
  lines.push(
    '',
    '📦 PACOTES:',
    '- Apresente pacotes ao cliente SEM numeração (use bullets ou blocos).',
    'Após select_services → chame list_service_packages(serviceId).',
    'Se retornar lista VAZIA ou o serviço for de avaliação/triagem → NÃO mencione pacotes, prossiga normalmente.',
    'Se existir pacote → OBRIGATORIAMENTE apresente com economia antes de prosseguir.',
    'Aguarde resposta do cliente:',
    '  ✅ ACEITOU pacote → pergunte: "Prefere pagar no local ou via link?"',
    '    → Link: pedir CPF (se não tem) → update_client_cpf → buy_package → enviar link.',
    '    → Local: registre e prossiga para agendamento do primeiro atendimento.',
    '  ❌ RECUSOU pacote → siga fluxo normal de agendamento avulso.',
    '⚠️ CPF: Solicite SOMENTE se o cliente optar por pagar pacote via link. NÃO peça CPF em nenhuma outra situação.',
  );

  // Subscriptions
  lines.push(
    '',
    '🔄 ASSINATURAS:',
    '- Apresente opções/saldos de assinatura SEM numeração.',
    'Após select_services → chame check_subscription_balance.',
    'Se cliente tem assinatura ativa com sessões disponíveis → informe quantas sessões restam no mês e prossiga direto para BOOKING.',
    'Se não tem assinatura → ignore e siga fluxo normal (pacotes/avulso).',
  );

  lines.push(
    '',
    '⛔ Qualquer lista ao cliente deve ser sem numeração (serviços, profissionais, pacotes, assinaturas, horários e categorias).',
    '⛔ get_available_slots e create_appointment pertencem ao BOOKING — não use aqui.',
  );
  return lines.join('\n');
}
