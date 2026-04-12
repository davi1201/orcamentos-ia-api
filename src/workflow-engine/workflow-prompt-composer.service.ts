import { Injectable } from '@nestjs/common';
import { CompiledWorkflowTemplate } from './workflow-engine.types';

@Injectable()
export class WorkflowPromptComposerService {
  compose(params: {
    basePrompt: string;
    activeWorkflow: CompiledWorkflowTemplate | null;
    activePhaseKey?: string | null;
    allowedTools?: string[];
    inferredTools?: string[];
  }): string {
    const {
      basePrompt,
      activeWorkflow,
      activePhaseKey,
      allowedTools,
      inferredTools,
    } = params;

    if (!activeWorkflow) {
      return basePrompt;
    }

    const phase = activeWorkflow.phases.find(
      (item) => item.key === activePhaseKey,
    );

    const lines: string[] = [];
    lines.push('[WORKFLOW_ENGINE_RUNTIME]');
    lines.push(
      `Workflow ativo: ${activeWorkflow.name} (v${activeWorkflow.version})`,
    );
    lines.push(`Fase atual: ${phase?.name || activePhaseKey || 'n/a'}`);

    if (phase?.purposePrompt) {
      lines.push(`Objetivo da fase: ${phase.purposePrompt}`);
    }

    if (phase?.availableTools?.length) {
      lines.push(`Ferramentas da fase: ${phase.availableTools.join(', ')}`);
    }

    if (inferredTools?.length) {
      lines.push(
        `Ferramentas sugeridas para o step atual: ${inferredTools.join(', ')}`,
      );
    }

    if (allowedTools?.length) {
      lines.push(
        `Whitelist efetiva de ferramentas neste turno: ${allowedTools.join(', ')}`,
      );
    }

    lines.push(
      'Nunca invente perguntas, etapas ou transicoes fora da configuracao do workflow ativo.',
    );

    return `${basePrompt}\n\n${lines.join('\n')}`;
  }
}
