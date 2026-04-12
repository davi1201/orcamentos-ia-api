import { Injectable } from '@nestjs/common';
import {
  LlmCallOptions,
  LlmProvider,
  LlmResponse,
} from './llm-provider.interface';
import { MastraProvider } from './mastra.provider';

@Injectable()
export class LlmGatewayService implements LlmProvider {
  constructor(private readonly mastraProvider: MastraProvider) {}

  getActiveProviderName(): 'mastra' {
    return 'mastra';
  }

  getActiveModelName(): string {
    return this.mastraProvider.getModelName();
  }

  async call(options: LlmCallOptions): Promise<LlmResponse> {
    if (!this.mastraProvider.isConfigured()) {
      throw new Error(
        '[LlmGateway] MASTRA_API_KEY is required in Mastra-only mode.',
      );
    }

    const response = await this.mastraProvider.call(options);
    return {
      ...response,
      provider: response.provider || 'mastra',
      model: response.model || this.mastraProvider.getModelName(),
    };
  }
}
