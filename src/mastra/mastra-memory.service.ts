import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AgentMemoryOption } from '@mastra/core/agent';
import { Memory } from '@mastra/memory';
import {
  buildMastraResourceId,
  buildMastraThreadId,
} from './mastra-memory-scope.util';

const DEFAULT_WORKING_MEMORY_TEMPLATE = [
  '# Contexto do Cliente',
  '- Nome do contato:',
  '- Documento (CPF/CNPJ):',
  '- Servico de interesse:',
  '- Dados tecnicos coletados:',
  '- Pendencias para concluir o atendimento:',
].join('\n');

@Injectable()
export class MastraMemoryService {
  private readonly memory: Memory;

  constructor(private readonly config: ConfigService) {
    const lastMessages = Math.max(
      10,
      Number(this.config.get<string>('MASTRA_MEMORY_LAST_MESSAGES') || 40),
    );
    const workingMemoryTemplate =
      this.config.get<string>('MASTRA_WORKING_MEMORY_TEMPLATE') ||
      DEFAULT_WORKING_MEMORY_TEMPLATE;

    this.memory = new Memory({
      options: {
        lastMessages,
        workingMemory: {
          enabled: true,
          // Escopo por cliente para reaproveitar dados entre sessões.
          scope: 'resource',
          template: workingMemoryTemplate,
        },
        // Observational memory ajuda em conversas longas.
        observationalMemory: true,
      },
    });
  }

  getMemory(): Memory {
    return this.memory;
  }

  buildExecutionMemory(
    tenantId: string,
    clientPhone: string,
  ): AgentMemoryOption {
    return {
      resource: buildMastraResourceId(tenantId, clientPhone),
      thread: buildMastraThreadId(tenantId, clientPhone),
    };
  }
}
