export function normalizeMastraPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits || String(phone || '').trim();
}

export function buildMastraResourceId(
  tenantId: string,
  clientPhone: string,
): string {
  const normalizedPhone = normalizeMastraPhone(clientPhone);
  return `client:${tenantId}:${normalizedPhone}`;
}

export function buildMastraThreadId(
  tenantId: string,
  clientPhone: string,
): string {
  const normalizedPhone = normalizeMastraPhone(clientPhone);
  return `conversation:${tenantId}:${normalizedPhone}`;
}
