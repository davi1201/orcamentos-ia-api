// src/ai-agent/router/intent-router.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { LlmProvider } from '../llm/index';
import { LlmGatewayService } from '../llm/llm-gateway.service';
import { IntentType } from '../machines/machine.interface';
import { BOT_DICTIONARY } from '../constants/bot-dictionary';
import { BusinessProfile } from '../types/agent.types';

interface RouterContext {
  currentIntent: IntentType;
  pipelineState?: string;
  hasUpcoming: boolean;
}

@Injectable()
export class IntentRouterService {
  private readonly logger = new Logger(IntentRouterService.name);
  private llm: LlmProvider;

  constructor(private llmGateway: LlmGatewayService) {
    this.llm = llmGateway;
  }

  async determineIntent(
    lastMessage: string,
    history: any[],
    currentIntent: IntentType,
    pipelineState?: string,
    hasUpcomingAppointments = false,
    profile?: BusinessProfile,
  ): Promise<IntentType> {
    const ctx: RouterContext = {
      currentIntent,
      pipelineState,
      hasUpcoming: hasUpcomingAppointments,
    };

    // PASSO 1: Tentar resolver por heurística (0 tokens)
    const heuristic = this.resolveByHeuristic(lastMessage, ctx);
    if (heuristic) {
      this.logger.debug(`[Router] Heuristic resolved: ${heuristic}`);
      return heuristic;
    }

    // PASSO 2: Fallback para LLM apenas em casos ambíguos
    return this.resolveByLlm(
      lastMessage,
      history,
      currentIntent,
      pipelineState,
      hasUpcomingAppointments,
      profile,
    );
  }

  /**
   * Classificação por heurísticas (regex + dicionário).
   * Resolve ~70% dos casos sem gastar tokens.
   */
  private resolveByHeuristic(
    message: string,
    ctx: RouterContext,
  ): IntentType | null {
    const normalized = message
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

    const words = normalized.split(/\s+/);
    const hasBreakWord = BOT_DICTIONARY.BREAK_WORDS.some((bw) =>
      normalized.includes(bw.normalize('NFD').replace(/[\u0300-\u036f]/g, '')),
    );

    // ── Confirmações no fluxo de vendas → MANTER vendas ──
    if (ctx.currentIntent === IntentType.NEW_SALES) {
      // ── Cancelamento/gerenciamento TEM PRIORIDADE mesmo dentro de vendas ──
      const hasCancellation = BOT_DICTIONARY.CANCELLATIONS.some((c) =>
        normalized.includes(c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')),
      );
      const hasManagement = this.hasManagementKeyword(normalized);
      if ((hasCancellation || hasManagement) && ctx.hasUpcoming) {
        return IntentType.MANAGE_APPOINTMENT;
      }

      const isConfirmation = BOT_DICTIONARY.CONFIRMATIONS.some((c) => {
        const norm = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return (
          normalized === norm ||
          normalized.startsWith(norm + ' ') ||
          normalized.endsWith(' ' + norm)
        );
      });
      if (isConfirmation && !hasBreakWord) {
        return IntentType.NEW_SALES;
      }

      // Datas/horários enquanto em vendas = continuar vendas
      const hasDate = BOT_DICTIONARY.DATES.some((d) =>
        normalized.includes(d.normalize('NFD').replace(/[\u0300-\u036f]/g, '')),
      );
      if (
        hasDate &&
        ['BOOKING', 'PRESENTING'].includes(ctx.pipelineState || '')
      ) {
        return IntentType.NEW_SALES;
      }

      // Se está em BOOKING e fala de mudar/trocar horário = continuar vendas
      // (quer trocar a proposta, não gerenciar agendamento existente)
      if (
        ctx.pipelineState === 'BOOKING' &&
        /mudar|trocar|outro\s+hor[aá]rio|alterar|diferente/.test(normalized)
      ) {
        return IntentType.NEW_SALES;
      }

      // Resposta curta durante pipeline ativo = continuar vendas
      if (
        words.length <= 5 &&
        !this.hasManagementKeyword(normalized) &&
        ctx.pipelineState
      ) {
        return IntentType.NEW_SALES;
      }
    }

    // ── Respostas contextuais no fluxo de gerenciamento → MANTER gerenciamento ──
    if (ctx.currentIntent === IntentType.MANAGE_APPOINTMENT) {
      // Intenção explícita de NOVO agendamento → sair do gerenciamento
      const wantsNewBooking =
        /quero\s+(agendar|marcar)\s+(novo|outr)|novo\s+agendamento|agendar\s+(outro|novo)|marcar\s+(outro|novo)/.test(
          normalized,
        );
      if (wantsNewBooking) {
        return IntentType.NEW_SALES;
      }

      // Menções explícitas ao agendamento existente devem manter gerenciamento
      if (this.hasManagementKeyword(normalized)) {
        return IntentType.MANAGE_APPOINTMENT;
      }

      // Perguntas gerais sobre pagamento/convênio/endereço/etc.
      // não devem ficar presas no intent anterior de gerenciamento.
      if (this.looksLikeFaqQuestion(message, normalized)) {
        return IntentType.FAQ_SUPPORT;
      }

      // Confirmações → manter gerenciamento
      const isConfirmation = BOT_DICTIONARY.CONFIRMATIONS.some((c) => {
        const norm = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return (
          normalized === norm ||
          normalized.startsWith(norm + ' ') ||
          normalized.endsWith(' ' + norm)
        );
      });
      if (isConfirmation && !hasBreakWord) {
        return IntentType.MANAGE_APPOINTMENT;
      }

      // Datas/horários enquanto em gerenciamento = continuar gerenciamento
      const hasDate = BOT_DICTIONARY.DATES.some((d) =>
        normalized.includes(d.normalize('NFD').replace(/[\u0300-\u036f]/g, '')),
      );
      if (hasDate) {
        return IntentType.MANAGE_APPOINTMENT;
      }

      // Resposta curta (≤5 palavras) sem intenção de novo agendamento → manter
      if (words.length <= 5 && !wantsNewBooking) {
        return IntentType.MANAGE_APPOINTMENT;
      }
    }

    // ── Cancelamento explícito → MANAGEMENT ──
    if (
      BOT_DICTIONARY.CANCELLATIONS.some((c) =>
        normalized.includes(c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')),
      )
    ) {
      return ctx.hasUpcoming
        ? IntentType.MANAGE_APPOINTMENT
        : IntentType.FAQ_SUPPORT;
    }

    // ── Gerenciamento explícito ──
    if (this.hasManagementKeyword(normalized) && ctx.hasUpcoming) {
      return IntentType.MANAGE_APPOINTMENT;
    }

    // ── Solicitação de atendente humano → FAQ (onde o tool request_human está disponível) ──
    const wantsHuman = BOT_DICTIONARY.HUMAN_REQUEST.some((h) =>
      normalized.includes(h.normalize('NFD').replace(/[\u0300-\u036f]/g, '')),
    );
    if (wantsHuman) {
      return IntentType.FAQ_SUPPORT;
    }

    // ── Perguntas gerais explícitas do negócio → FAQ ──
    if (this.looksLikeFaqQuestion(message, normalized)) {
      return IntentType.FAQ_SUPPORT;
    }

    // ── Intenção explícita de agendar (NOVO agendamento) ──
    const wantsBooking =
      /quero\s+(agendar|marcar)|agendar\s+(novo|outr)|marcar\s+(um|uma|horario|novo|outr)|quero\s+ir|tem\s+(vaga|horario)/.test(
        normalized,
      );
    if (wantsBooking) {
      return IntentType.NEW_SALES;
    }

    // ── Saudação simples ──
    const isGreeting = BOT_DICTIONARY.GREETINGS.some((g) => {
      const norm = g.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return (
        normalized === norm ||
        normalized.startsWith(norm + ' ') ||
        normalized.startsWith(norm + ',')
      );
    });
    // Saudação pura (1-3 palavras, sem intenção de ação)
    if (isGreeting && words.length <= 4) {
      const hasAction = BOT_DICTIONARY.ACTION_INTENTS.some((a) =>
        normalized.includes(a.normalize('NFD').replace(/[\u0300-\u036f]/g, '')),
      );
      if (!hasAction) {
        // Se já tem agendamento = FAQ, senão = SALES para iniciar fluxo
        return ctx.hasUpcoming ? IntentType.FAQ_SUPPORT : IntentType.NEW_SALES;
      }
    }

    // ── Perguntas sobre preço/serviço enquanto não está em fluxo ──
    const askingAboutServices =
      /pre[cç]o|quanto\s+custa|valor|servi[cç]o|procedimento|o\s+que\s+voc[eê]s\s+faz/.test(
        normalized,
      );
    if (askingAboutServices && !ctx.pipelineState) {
      return IntentType.FAQ_SUPPORT;
    }

    // Ambíguo: retorna null para LLM decidir
    return null;
  }

  private hasManagementKeyword(msg: string): boolean {
    return /desmarcar|remarcar|reagendar|meu\s+(horario|agendamento)|quando\s+[eé]\s+o\s+meu|qual\s+[eé]\s+o\s+meu|qual\s+[eé]\s+minh[ao]|mudar\s+meu|alterar\s+meu|minha\s+consulta|meu\s+atendimento|tenho\s+(consulta|agendamento)/.test(
      msg,
    );
  }

  private looksLikeFaqQuestion(
    rawMessage: string,
    normalized: string,
  ): boolean {
    const hasFaqTopic =
      /parcel|cartao|credito|debito|pix|pagamento|convenio|convenios|odontologico|estacionamento|enderec|localiza|mapa|horario\s+de\s+(funcionamento|atendimento)|que\s+horas\s+(voces|voc[ee]s|a\s+empresa|o\s+estabelecimento)|abre|fecha|desconto|fidelidade|estudante|idoso|crianca|criancas|emergencia|urgencia|biosseguranca|esterilizacao|primeira\s+consulta/.test(
        normalized,
      );
    if (!hasFaqTopic) {
      return false;
    }

    const isQuestionLike =
      rawMessage.includes('?') ||
      /^(voces|voc[ee]s|aceita|aceitam|tem|qual|quais|como|onde|quando|quanto|posso|funciona|oferece|oferecem|trabalham\s+com|atende|abrem|abre|fecham|fecha)/.test(
        normalized,
      ) ||
      /\b(parcela|parcelam|aceita|aceitam|tem|oferece|oferecem|trabalham\s+com|atende|funciona)\b/.test(
        normalized,
      );

    return isQuestionLike;
  }

  /**
   * Fallback para LLM — chamado apenas quando heurísticas não resolverem.
   */
  private async resolveByLlm(
    lastMessage: string,
    history: any[],
    currentIntent: IntentType,
    pipelineState?: string,
    hasUpcomingAppointments = false,
    profile?: BusinessProfile,
  ): Promise<IntentType> {
    const lastAssistantMessage = [...history]
      .reverse()
      .find((m) => m.role === 'assistant')?.content;

    const label = profile?.establishmentLabel || 'estabelecimento';

    const prompt = `You are an Intent Router for an AI assistant of a ${label}.
Analyze the user's latest message AND the last response from the AI to classify the user's intent into ONE of these categories:
1. "NEW_SALES": Wants to book a new appointment, asks about prices, asks about services, is answering screening/booking questions, or is CONFIRMING a new booking he just started.
2. "MANAGE_APPOINTMENT": Wants to cancel, reschedule, or check their EXISTING/FUTURE appointments that were ALREADY created in the past.
3. "FAQ_SUPPORT": Asks general questions (address, parking, payment methods), says generic greetings ("Oi", "Bom dia") when they already have something booked, explicitly asks to talk to a human, or asks for an attendant/person/manager.

CONTEXT:
- CURRENT ACTIVE INTENT: ${currentIntent}
- PIPELINE STAGE: ${pipelineState || 'NONE'}
- CLIENT HAS UPCOMING APPOINTMENTS: ${hasUpcomingAppointments ? 'YES' : 'NO'}
- LAST AI RESPONSE TO USER: "${lastAssistantMessage || 'None'}"

ROUTING RULES:
- If the AI just sent a list of available slots and the user asks for other slots, KEEP intent as "NEW_SALES".
- If the user is in "NEW_SALES" and says confirmatory words, KEEP the intent as "NEW_SALES".
- If the user is in "MANAGE_APPOINTMENT" and gives a short contextual answer (date, time, confirmation, "hoje", "amanhã", "pode ser"), KEEP as "MANAGE_APPOINTMENT". The user is answering questions about their existing appointment.
- If the user says a generic greeting and HAS upcoming appointments, use "FAQ_SUPPORT".
- ONLY switch to "MANAGE_APPOINTMENT" if the user explicitly mentions an existing appointment.
- ONLY switch AWAY from "MANAGE_APPOINTMENT" if the user explicitly asks for a NEW booking (e.g. "quero agendar novo").
- If the user is describing symptoms, complaints, or needs (e.g. "estou com dor", "preciso de ajuda"), treat as "NEW_SALES".
- When in doubt, keep the current intent: ${currentIntent}.

LAST USER MESSAGE: "${lastMessage}"

Output ONLY a raw JSON object: {"intent": "INTENT_NAME"}`;

    try {
      const response = await this.llm.call({
        messages: [
          {
            role: 'system',
            content:
              'You are an intent classification assistant. Output ONLY raw JSON.',
          },
          { role: 'user', content: prompt },
        ],
        temperature: 0,
        tools: [],
        metadata: {
          intent: 'INTENT_ROUTER',
        },
      });

      const raw = (response.content || '').trim();
      // Strip markdown code fences if present (e.g. ```json ... ```)
      const cleaned = raw
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '');
      const parsed = JSON.parse(cleaned || '{}');
      if (parsed.intent && Object.values(IntentType).includes(parsed.intent)) {
        return parsed.intent as IntentType;
      }
    } catch (e) {
      this.logger.error(
        `Router LLM failed: ${e.message}. Falling back to ${currentIntent}`,
      );
    }

    return currentIntent;
  }
}
