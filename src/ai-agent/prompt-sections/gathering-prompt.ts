// src/ai-agent/prompt-sections/gathering-prompt.ts
import { PromptBuildContext } from '../ai-prompt-builder.service';
import { PipelineManagerService } from '../pipeline-manager.service';

export function buildGatheringState(
  ctx: PromptBuildContext,
  pipelineManager: PipelineManagerService,
): string {
  const { aiConfig, client } = ctx;
  const lines: string[] = [];
  if (aiConfig.collectName) {
    const ok = pipelineManager.hasValidName(client);
    lines.push(`Nome: ${ok ? `✅ ${client.name}` : '⏳ PENDENTE'}`);
  }
  if (aiConfig.collectCpf) {
    lines.push(`CPF: ${client?.cpf ? `✅ ${client.cpf}` : '⏳ PENDENTE'}`);
  }
  if (aiConfig.collectEmail) {
    lines.push(
      `Email: ${client?.email ? `✅ ${client.email}` : '⏳ PENDENTE'}`,
    );
  }
  if (aiConfig.collectBirthDate) {
    lines.push(
      `Data de nascimento: ${client?.birthDate ? `✅ ${new Date(client.birthDate).toLocaleDateString('pt-BR')}` : '⏳ PENDENTE'}`,
    );
  }
  return lines.join('\n');
}

export function buildGatheringFlow(
  ctx: PromptBuildContext,
  pipelineManager: PipelineManagerService,
): string {
  const { aiConfig, client } = ctx;
  const namePending =
    aiConfig.collectName && !pipelineManager.hasValidName(client);
  const cpfPending = aiConfig.collectCpf && !client?.cpf;
  const emailPending = aiConfig.collectEmail && !client?.email;
  const birthDatePending = aiConfig.collectBirthDate && !client?.birthDate;
  const lines: string[] = [];

  if (namePending) {
    lines.push(
      'PASSO ATUAL: Retribua a saudação + peça nome completo DO CONTATO.',
    );
    lines.push(`Mensagem de boas-vindas: "${aiConfig.welcomeMessage || ''}"`);
    lines.push('→ Quando informar o nome: update_client_name.');
    lines.push(
      '→ Se mencionar outra pessoa ("meu marido João"): set_third_party + peça nome do CONTATO.',
    );
  } else if (cpfPending) {
    lines.push('Nome: ✅ CONCLUÍDO');
    lines.push('PASSO ATUAL: Peça o CPF do cliente.');
    lines.push('→ Quando informar: update_client_cpf.');
  } else if (emailPending) {
    lines.push('Nome: ✅ CONCLUÍDO');
    lines.push('PASSO ATUAL: Peça o e-mail do cliente.');
  } else if (birthDatePending) {
    lines.push('Dados anteriores: ✅ CONCLUÍDO');
    if (ctx.isThirdParty) {
      lines.push(
        `PASSO ATUAL: Peça a data de nascimento de *${ctx.client?.name || 'quem está conversando'}* (o CONTATO, NÃO do terceiro ${ctx.attendeeName || ''}).`,
      );
    } else {
      lines.push('PASSO ATUAL: Peça a data de nascimento do cliente.');
    }
    lines.push(
      '→ Quando informar: update_client_birth_date (formato YYYY-MM-DD).',
    );
    lines.push(
      '⚠️ O cliente pode informar no formato DD/MM/AAAA. Converta para YYYY-MM-DD antes de chamar a ferramenta.',
    );
  } else {
    lines.push('Todos os dados coletados: ✅ CONCLUÍDO');
  }
  lines.push(
    'Foco TOTAL em coletar dados pendentes. Preço → diga que logo apresentará tudo.',
  );
  return lines.join('\n');
}
