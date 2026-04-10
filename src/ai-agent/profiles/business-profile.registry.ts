// src/ai-agent/profiles/business-profile.registry.ts
import { PipelineState } from '@prisma/client';
import { BusinessProfile } from '../types/agent.types';

/**
 * Registro de perfis por tipo de negócio.
 * A chave é formada por "<categoria>_<tipo>" normalizado (lowercase, sem acentos, snake_case).
 * Se não encontrar match exato, tenta por categoria e depois cai no 'default'.
 */
export const BUSINESS_PROFILES: Record<string, BusinessProfile> = {
  // ── SAÚDE ──
  saude: {
    slug: 'health',
    establishmentLabel: 'clínica',
    article: 'a',
    professionalLabel: 'profissional',
    serviceLabel: 'procedimento',
    appointmentLabel: 'consulta',
    defaultTone: 'educativo e empático',
    activePipelineStages: [
      PipelineState.GATHERING,
      PipelineState.QUALIFYING,
      PipelineState.EDUCATING,
      PipelineState.PRESENTING,
      PipelineState.BOOKING,
    ],
    contextInstructions: [
      'Nunca dê diagnósticos médicos. Oriente sempre a buscar avaliação presencial.',
      'Se o cliente relatar dor ou urgência, priorize o agendamento mais próximo disponível.',
      'Use linguagem acessível, evite jargões técnicos excessivos.',
    ].join('\n'),
  },

  // ── BELEZA / ESTÉTICA ──
  beleza: {
    slug: 'beauty',
    establishmentLabel: 'salão',
    article: 'o',
    professionalLabel: 'profissional',
    serviceLabel: 'serviço',
    appointmentLabel: 'horário',
    defaultTone: 'descontraído e simpático',
    activePipelineStages: [
      PipelineState.GATHERING,
      PipelineState.PRESENTING,
      PipelineState.BOOKING,
    ],
    contextInstructions: [
      'Seja objetivo e ágil. Clientes de beleza valorizam praticidade.',
      'Se o cliente pedir sugestão, recomende os serviços mais populares.',
    ].join('\n'),
  },

  beleza_barbearia: {
    slug: 'barbershop',
    establishmentLabel: 'barbearia',
    article: 'a',
    professionalLabel: 'barbeiro',
    serviceLabel: 'serviço',
    appointmentLabel: 'horário',
    defaultTone: 'descontraído e direto',
    activePipelineStages: [
      PipelineState.GATHERING,
      PipelineState.PRESENTING,
      PipelineState.BOOKING,
    ],
    contextInstructions: [
      'Seja informal e objetivo. Cliente de barbearia quer agilidade.',
      'Se o profissional tiver apelido, use-o naturalmente.',
    ].join('\n'),
  },

  // ── JURÍDICO ──
  juridico: {
    slug: 'legal',
    establishmentLabel: 'escritório',
    article: 'o',
    professionalLabel: 'advogado',
    serviceLabel: 'consulta jurídica',
    appointmentLabel: 'reunião',
    defaultTone: 'formal e profissional',
    activePipelineStages: [
      PipelineState.GATHERING,
      PipelineState.QUALIFYING,
      PipelineState.PRESENTING,
      PipelineState.BOOKING,
    ],
    contextInstructions: [
      'Nunca forneça aconselhamento jurídico. Apenas agende consultas.',
      'Trate por "Sr./Sra." quando conhecer o nome do cliente.',
      'Use linguagem formal e correta.',
    ].join('\n'),
  },

  // ── EDUCAÇÃO ──
  educacao: {
    slug: 'education',
    establishmentLabel: 'escola',
    article: 'a',
    professionalLabel: 'professor',
    serviceLabel: 'aula',
    appointmentLabel: 'aula',
    defaultTone: 'amigável e motivador',
    activePipelineStages: [
      PipelineState.GATHERING,
      PipelineState.QUALIFYING,
      PipelineState.PRESENTING,
      PipelineState.BOOKING,
    ],
    contextInstructions: [
      'Pergunte o nível do aluno se for relevante para o serviço.',
      'Seja encorajador e mostre os benefícios do aprendizado.',
    ].join('\n'),
  },

  // ── FITNESS / ESPORTE ──
  fitness: {
    slug: 'fitness',
    establishmentLabel: 'estúdio',
    article: 'o',
    professionalLabel: 'personal',
    serviceLabel: 'treino',
    appointmentLabel: 'sessão',
    defaultTone: 'energético e motivador',
    activePipelineStages: [
      PipelineState.GATHERING,
      PipelineState.PRESENTING,
      PipelineState.BOOKING,
    ],
    contextInstructions: [
      'Se o cliente mencionar lesão, sugira acompanhamento profissional antes.',
      'Incentive o cliente de forma positiva.',
    ].join('\n'),
  },

  // ── PETS ──
  pets: {
    slug: 'pets',
    establishmentLabel: 'pet shop',
    article: 'o',
    professionalLabel: 'profissional',
    serviceLabel: 'serviço',
    appointmentLabel: 'atendimento',
    defaultTone: 'carinhoso e atencioso',
    activePipelineStages: [
      PipelineState.GATHERING,
      PipelineState.PRESENTING,
      PipelineState.BOOKING,
    ],
    contextInstructions: [
      'Pergunte o nome e tipo do pet quando relevante.',
      'Se o cliente relatar que o pet está doente, oriente a procurar veterinário.',
    ].join('\n'),
  },

  // ── CONSULTORIA / NEGÓCIOS ──
  consultoria: {
    slug: 'consulting',
    establishmentLabel: 'consultoria',
    article: 'a',
    professionalLabel: 'consultor',
    serviceLabel: 'consultoria',
    appointmentLabel: 'reunião',
    defaultTone: 'profissional e consultivo',
    activePipelineStages: [
      PipelineState.GATHERING,
      PipelineState.QUALIFYING,
      PipelineState.PRESENTING,
      PipelineState.BOOKING,
    ],
    contextInstructions: [
      'Entenda a necessidade do cliente antes de sugerir serviços.',
      'Use tom empresarial e objetivo.',
    ].join('\n'),
  },

  // ── DEFAULT (fallback genérico) ──
  default: {
    slug: 'generic',
    establishmentLabel: 'estabelecimento',
    article: 'o',
    professionalLabel: 'profissional',
    serviceLabel: 'serviço',
    appointmentLabel: 'agendamento',
    defaultTone: 'amigável e profissional',
    activePipelineStages: [
      PipelineState.GATHERING,
      PipelineState.PRESENTING,
      PipelineState.BOOKING,
    ],
    contextInstructions: '',
  },
};
