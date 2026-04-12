import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class AiRuntimeKeysService {
  private readonly ns = 'ai:v2';
  private readonly legacyKeysEnabled: boolean;

  constructor(private readonly configService: ConfigService) {
    const rawValue = (
      this.configService.get<string>('AI_LEGACY_REDIS_KEYS_ENABLED') || ''
    )
      .trim()
      .toLowerCase();

    // Corte direto: por padrão, namespace legado fica desativado.
    this.legacyKeysEnabled = ['1', 'true', 'yes', 'on'].includes(rawValue);
  }

  lock(phone: string): string {
    return `${this.ns}:lock:${phone}`;
  }

  lockKeys(phone: string): string[] {
    return this.uniqueKeys(this.lock(phone), this.legacyLock(phone));
  }

  legacyLock(phone: string): string {
    if (!this.legacyKeysEnabled) {
      return this.lock(phone);
    }
    return `lock:${phone}`;
  }

  typing(phone: string): string {
    return `${this.ns}:typing:${phone}`;
  }

  typingKeys(phone: string): string[] {
    return this.uniqueKeys(this.typing(phone), this.legacyTyping(phone));
  }

  legacyTyping(phone: string): string {
    if (!this.legacyKeysEnabled) {
      return this.typing(phone);
    }
    return `typing:${phone}`;
  }

  pendingMessages(phone: string): string {
    return `${this.ns}:pending_msgs:${phone}`;
  }

  pendingMessagesKeys(phone: string): string[] {
    return this.uniqueKeys(
      this.pendingMessages(phone),
      this.legacyPendingMessages(phone),
    );
  }

  legacyPendingMessages(phone: string): string {
    if (!this.legacyKeysEnabled) {
      return this.pendingMessages(phone);
    }
    return `pending_msgs:${phone}`;
  }

  debounceCount(phone: string): string {
    return `${this.ns}:debounce_count:${phone}`;
  }

  debounceCountKeys(phone: string): string[] {
    return this.uniqueKeys(
      this.debounceCount(phone),
      this.legacyDebounceCount(phone),
    );
  }

  legacyDebounceCount(phone: string): string {
    if (!this.legacyKeysEnabled) {
      return this.debounceCount(phone);
    }
    return `debounce_count:${phone}`;
  }

  lastMessage(phone: string): string {
    return `${this.ns}:last_msg:${phone}`;
  }

  lastMessageKeys(phone: string): string[] {
    return this.uniqueKeys(
      this.lastMessage(phone),
      this.legacyLastMessage(phone),
    );
  }

  legacyLastMessage(phone: string): string {
    if (!this.legacyKeysEnabled) {
      return this.lastMessage(phone);
    }
    return `last_msg:${phone}`;
  }

  globalState(tenantId: string, phone: string): string {
    return `${this.ns}:globalState:${tenantId}:${phone}`;
  }

  globalStateKeys(tenantId: string, phone: string): string[] {
    return this.uniqueKeys(
      this.globalState(tenantId, phone),
      this.legacyGlobalState(tenantId, phone),
    );
  }

  legacyGlobalState(tenantId: string, phone: string): string {
    if (!this.legacyKeysEnabled) {
      return this.globalState(tenantId, phone);
    }
    return `globalState:${tenantId}:${phone}`;
  }

  history(tenantId: string, phone: string): string {
    return `${this.ns}:history:${tenantId}:${phone}`;
  }

  historyKeys(tenantId: string, phone: string): string[] {
    return this.uniqueKeys(
      this.history(tenantId, phone),
      this.legacyHistory(tenantId, phone),
    );
  }

  legacyHistory(tenantId: string, phone: string): string {
    if (!this.legacyKeysEnabled) {
      return this.history(tenantId, phone);
    }
    return `history:${tenantId}:${phone}`;
  }

  pendingConfirmation(tenantId: string, phone: string): string {
    return `${this.ns}:pendingConfirmation:${tenantId}:${phone}`;
  }

  pendingConfirmationKeys(tenantId: string, phone: string): string[] {
    return this.uniqueKeys(
      this.pendingConfirmation(tenantId, phone),
      this.legacyPendingConfirmation(tenantId, phone),
    );
  }

  legacyPendingConfirmation(tenantId: string, phone: string): string {
    if (!this.legacyKeysEnabled) {
      return this.pendingConfirmation(tenantId, phone);
    }
    return `pendingConfirmation:${tenantId}:${phone}`;
  }

  tenantCache(tenantId: string): string {
    return `${this.ns}:cache:tenant_full_config:${tenantId}`;
  }

  tenantCacheKeys(tenantId: string): string[] {
    return this.uniqueKeys(
      this.tenantCache(tenantId),
      this.legacyTenantCache(tenantId),
    );
  }

  legacyTenantCache(tenantId: string): string {
    if (!this.legacyKeysEnabled) {
      return this.tenantCache(tenantId);
    }
    return `cache:tenant_full_config:${tenantId}`;
  }

  turnDedup(tenantId: string, phone: string, fingerprint: string): string {
    return `${this.ns}:turn:${tenantId}:${phone}:${fingerprint}`;
  }

  inboundMessageId(phone: string, messageId: string): string {
    return `${this.ns}:inbound_msg:${phone}:${messageId}`;
  }

  allSessionStateKeys(tenantId: string, phone: string): string[] {
    return this.uniqueKeys(
      ...this.globalStateKeys(tenantId, phone),
      ...this.historyKeys(tenantId, phone),
    );
  }

  private uniqueKeys(...keys: string[]): string[] {
    return Array.from(new Set(keys));
  }
}
