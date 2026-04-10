// src/ai-agent/prompt-sections/prompt-helpers.ts
// Standalone utility functions extracted from the class hierarchy
// so that prompt-section builders can use them without a class reference.

export function professionalIcon(sex?: string | null): string {
  if (sex === 'F') return '👩';
  if (sex === 'M') return '👨';
  return '🧑';
}

export function getTimePeriod(hour: number): string {
  if (hour >= 5 && hour < 12) return 'manhã';
  if (hour >= 12 && hour < 18) return 'tarde';
  return 'noite';
}

export function buildFirstTimeQuestion(profile?: {
  article?: string;
  appointmentLabel?: string;
  establishmentLabel?: string;
}): string {
  const article = profile?.article === 'a' ? 'a' : 'o';
  const inEstablishment = article === 'a' ? 'na' : 'no';
  const establishment = (
    profile?.establishmentLabel || 'estabelecimento'
  ).toLowerCase();
  const appointmentLabel = (profile?.appointmentLabel || '').toLowerCase();

  if (appointmentLabel.includes('consulta')) {
    return `É sua primeira consulta ${inEstablishment} ${establishment}?`;
  }

  if (
    appointmentLabel.includes('sessao') ||
    appointmentLabel.includes('sessão')
  ) {
    return `É sua primeira sessão ${inEstablishment} ${establishment}?`;
  }

  return `É a primeira vez que você vem ${inEstablishment} ${establishment}?`;
}
