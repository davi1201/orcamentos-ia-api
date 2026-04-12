import { Injectable } from '@nestjs/common';
import { AiAgentService } from '../ai-agent/ai-agent.service';

type IncomingTextMessageParams = {
  from: string;
  text: string;
  pushName?: string;
  phoneNumberId?: string;
  instanceName?: string;
  receivedAt?: Date;
  messageId?: string;
  remoteJid?: string;
};

type IncomingAudioMessageParams = {
  from: string;
  messageId: string;
  rawMessage: unknown;
  pushName?: string;
  phoneNumberId?: string;
  instanceName?: string;
  receivedAt?: Date;
  remoteJid?: string;
};

@Injectable()
export class WhatsappMessageOrchestratorService {
  constructor(private readonly aiAgentService: AiAgentService) {}

  async processText(params: IncomingTextMessageParams): Promise<void> {
    await this.aiAgentService.processMessage(params);
  }

  async processAudio(params: IncomingAudioMessageParams): Promise<void> {
    // Mantemos o fluxo de áudio atual (transcrição + processamento da IA).
    await this.aiAgentService.processAudio(params as any);
  }
}
