import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LlmCallOptions,
  LlmProvider,
  LlmResponse,
} from './llm-provider.interface';
import { ClaudeProvider } from './claude.provider';
import { MastraProvider } from './mastra.provider';

type ProviderName = 'claude' | 'mastra';

@Injectable()
export class LlmGatewayService implements LlmProvider {
  private readonly logger = new Logger(LlmGatewayService.name);
  private readonly configuredProvider: ProviderName;
  private readonly fallbackEnabled: boolean;

  constructor(
    private readonly configService: ConfigService,
    private readonly claudeProvider: ClaudeProvider,
    private readonly mastraProvider: MastraProvider,
  ) {
    this.configuredProvider = this.normalizeProviderName(
      this.configService.get<string>('AI_LLM_PROVIDER'),
    );
    this.fallbackEnabled =
      (this.configService.get<string>('AI_LLM_FALLBACK_ENABLED') || 'true') !==
      'false';
  }

  getActiveProviderName(): ProviderName {
    return this.resolvePrimaryProvider().name;
  }

  getActiveModelName(): string {
    const activeProvider = this.resolvePrimaryProvider();
    return this.getModelForProvider(activeProvider.name);
  }

  async call(options: LlmCallOptions): Promise<LlmResponse> {
    const primary = this.resolvePrimaryProvider();

    try {
      const response = await primary.provider.call(options);
      return this.ensureMetadata(response, primary.name);
    } catch (error: any) {
      const fallback = this.resolveFallbackProvider(primary.name, options);
      if (!fallback) {
        throw error;
      }

      this.logger.warn(
        `[LlmGateway] primary provider ${primary.name} failed: ${error?.message || 'unknown error'}. Falling back to ${fallback.name}.`,
      );

      const fallbackResponse = await fallback.provider.call({
        ...options,
        allowFallback: false,
      });

      return this.ensureMetadata(fallbackResponse, fallback.name);
    }
  }

  private ensureMetadata(
    response: LlmResponse,
    provider: ProviderName,
  ): LlmResponse {
    return {
      ...response,
      provider: response.provider || provider,
      model: response.model || this.getModelForProvider(provider),
    };
  }

  private resolvePrimaryProvider(): {
    name: ProviderName;
    provider: LlmProvider;
  } {
    if (this.configuredProvider === 'mastra') {
      if (this.mastraProvider.isConfigured()) {
        return { name: 'mastra', provider: this.mastraProvider };
      }

      this.logger.warn(
        '[LlmGateway] AI_LLM_PROVIDER=mastra but MASTRA_API_KEY is missing. Using Claude provider.',
      );
      return { name: 'claude', provider: this.claudeProvider };
    }

    return { name: 'claude', provider: this.claudeProvider };
  }

  private resolveFallbackProvider(
    primaryName: ProviderName,
    options: LlmCallOptions,
  ): { name: ProviderName; provider: LlmProvider } | null {
    if (options.allowFallback === false || !this.fallbackEnabled) {
      return null;
    }

    if (primaryName === 'mastra' && this.claudeProvider.isConfigured()) {
      return { name: 'claude', provider: this.claudeProvider };
    }

    if (primaryName === 'claude' && this.mastraProvider.isConfigured()) {
      return { name: 'mastra', provider: this.mastraProvider };
    }

    return null;
  }

  private getModelForProvider(provider: ProviderName): string {
    if (provider === 'mastra') {
      return this.mastraProvider.getModelName();
    }

    return this.claudeProvider.getModelName();
  }

  private normalizeProviderName(value: string | undefined): ProviderName {
    return (value || 'claude').toLowerCase() === 'mastra' ? 'mastra' : 'claude';
  }
}
