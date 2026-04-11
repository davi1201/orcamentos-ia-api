import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosError } from 'axios';

export type MastraGatewayResponse = {
  text: string | null;
  raw: any;
};

@Injectable()
export class MastraGatewayClientService {
  private readonly logger = new Logger(MastraGatewayClientService.name);
  private readonly baseUrl: string;
  private readonly fallbackBaseUrl =
    'https://gateway-api.mastra.ai/v1/chat/completions';
  private readonly apiKey?: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(private readonly configService: ConfigService) {
    this.baseUrl =
      this.configService.get<string>('MASTRA_GATEWAY_URL') ||
      this.fallbackBaseUrl;
    this.apiKey = this.configService.get<string>('MASTRA_API_KEY');
    this.model =
      this.configService.get<string>('MASTRA_MODEL') || 'gemini-2.5-flash';
    this.timeoutMs = Number(
      this.configService.get('MASTRA_TIMEOUT_MS') || 10000,
    );
    this.maxRetries = Number(this.configService.get('MASTRA_MAX_RETRIES') || 2);
  }

  isConfigured(): boolean {
    return !!this.apiKey;
  }

  async generate(args: {
    resourceId: string;
    threadId: string;
    message: string;
  }): Promise<MastraGatewayResponse> {
    let attempt = 0;
    let lastError: unknown;
    let currentUrl = this.baseUrl;

    while (attempt <= this.maxRetries) {
      try {
        const response = await axios.post(
          currentUrl,
          {
            model: this.model,
            messages: [{ role: 'user', content: args.message }],
          },
          {
            timeout: this.timeoutMs,
            headers: {
              Authorization: `Bearer ${this.apiKey}`,
              'Content-Type': 'application/json',
              'x-resource-id': args.resourceId,
              'x-thread-id': args.threadId,
            },
          },
        );

        return {
          text: this.extractAssistantText(response.data),
          raw: response.data,
        };
      } catch (error: unknown) {
        lastError = error;

        if (this.shouldFallbackToCloud(currentUrl, error)) {
          this.logger.warn(
            `[MastraGateway] Gateway local indisponível em ${currentUrl}. Usando gateway cloud ${this.fallbackBaseUrl}.`,
          );
          currentUrl = this.fallbackBaseUrl;
          continue;
        }

        const shouldRetry = this.shouldRetry(error);

        if (!shouldRetry || attempt === this.maxRetries) {
          throw error;
        }

        const backoffMs = 250 * Math.pow(2, attempt);
        this.logger.warn(
          `[MastraGateway] tentativa ${attempt + 1} falhou, retry em ${backoffMs}ms`,
        );

        await this.delay(backoffMs);
      }

      attempt += 1;
    }

    throw lastError;
  }

  private shouldRetry(error: unknown): boolean {
    if (!axios.isAxiosError(error)) {
      return false;
    }

    const axiosError = error as AxiosError;
    if (!axiosError.response) {
      return true;
    }

    const status = axiosError.response.status;
    return status >= 500 || status === 429;
  }

  private shouldFallbackToCloud(url: string, error: unknown): boolean {
    return (
      url !== this.fallbackBaseUrl &&
      this.isLocalGatewayUrl(url) &&
      this.isConnectionFailure(error)
    );
  }

  private isLocalGatewayUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      const isLocalHost =
        host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
      return isLocalHost || parsed.port === '4111';
    } catch {
      return false;
    }
  }

  private isConnectionFailure(error: unknown): boolean {
    if (!axios.isAxiosError(error)) {
      return false;
    }

    const axiosError = error as AxiosError;
    if (axiosError.response) {
      return false;
    }

    const code = (axiosError as any)?.code;
    return [
      'ECONNREFUSED',
      'ENOTFOUND',
      'ECONNRESET',
      'EAI_AGAIN',
      'ETIMEDOUT',
    ].includes(code);
  }

  private extractAssistantText(payload: any): string | null {
    const content = payload?.choices?.[0]?.message?.content;

    if (typeof content === 'string') {
      return content.trim() || null;
    }

    if (Array.isArray(content)) {
      const text = content
        .map((chunk: any) => {
          if (typeof chunk === 'string') return chunk;
          if (chunk?.type === 'text' && typeof chunk?.text === 'string') {
            return chunk.text;
          }
          return '';
        })
        .join(' ')
        .trim();

      return text || null;
    }

    return null;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
