import { Injectable } from '@nestjs/common';

@Injectable()
export class AiRuntimeKeysService {
  private readonly ns = 'ai:v2';

  lock(phone: string): string {
    return `${this.ns}:lock:${phone}`;
  }

  legacyLock(phone: string): string {
    return `lock:${phone}`;
  }

  typing(phone: string): string {
    return `${this.ns}:typing:${phone}`;
  }

  legacyTyping(phone: string): string {
    return `typing:${phone}`;
  }

  pendingMessages(phone: string): string {
    return `${this.ns}:pending_msgs:${phone}`;
  }

  legacyPendingMessages(phone: string): string {
    return `pending_msgs:${phone}`;
  }

  debounceCount(phone: string): string {
    return `${this.ns}:debounce_count:${phone}`;
  }

  legacyDebounceCount(phone: string): string {
    return `debounce_count:${phone}`;
  }

  lastMessage(phone: string): string {
    return `${this.ns}:last_msg:${phone}`;
  }

  legacyLastMessage(phone: string): string {
    return `last_msg:${phone}`;
  }

  globalState(tenantId: string, phone: string): string {
    return `${this.ns}:globalState:${tenantId}:${phone}`;
  }

  legacyGlobalState(tenantId: string, phone: string): string {
    return `globalState:${tenantId}:${phone}`;
  }

  history(tenantId: string, phone: string): string {
    return `${this.ns}:history:${tenantId}:${phone}`;
  }

  legacyHistory(tenantId: string, phone: string): string {
    return `history:${tenantId}:${phone}`;
  }

  pendingConfirmation(tenantId: string, phone: string): string {
    return `${this.ns}:pendingConfirmation:${tenantId}:${phone}`;
  }

  legacyPendingConfirmation(tenantId: string, phone: string): string {
    return `pendingConfirmation:${tenantId}:${phone}`;
  }

  tenantCache(tenantId: string): string {
    return `${this.ns}:cache:tenant_full_config:${tenantId}`;
  }

  legacyTenantCache(tenantId: string): string {
    return `cache:tenant_full_config:${tenantId}`;
  }

  turnDedup(tenantId: string, phone: string, fingerprint: string): string {
    return `${this.ns}:turn:${tenantId}:${phone}:${fingerprint}`;
  }

  inboundMessageId(phone: string, messageId: string): string {
    return `${this.ns}:inbound_msg:${phone}:${messageId}`;
  }

  allSessionStateKeys(tenantId: string, phone: string): string[] {
    return [
      this.globalState(tenantId, phone),
      this.history(tenantId, phone),
      this.legacyGlobalState(tenantId, phone),
      this.legacyHistory(tenantId, phone),
    ];
  }
}
