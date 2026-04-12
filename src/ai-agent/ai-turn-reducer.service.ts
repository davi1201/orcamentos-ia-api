import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BusinessProfile } from './types/agent.types';
import { IntentType } from './types/orchestrator.types';
import { IntentRouterService } from './router/intent-router.service';
import { PipelineManagerService } from './pipeline-manager.service';

interface ReduceInput {
  currentText: string;
  history: any[];
  currentIntent: IntentType;
  salesPipelineState?: string;
  hasUpcoming: boolean;
  profile?: BusinessProfile;
  adminBypass?: boolean;
}

interface ReduceOutput {
  activeIntent: IntentType;
}

@Injectable()
export class AiTurnReducerService {
  constructor(
    private readonly intentRouter: IntentRouterService,
    private readonly pipelineManager: PipelineManagerService,
    private readonly config: ConfigService,
  ) {}

  async reduceIntent(input: ReduceInput): Promise<ReduceOutput> {
    if (input.adminBypass) {
      return { activeIntent: IntentType.ADMIN_COMMAND };
    }

    const activeIntent = await this.intentRouter.determineIntent(
      input.currentText,
      input.history,
      input.currentIntent,
      input.salesPipelineState,
      input.hasUpcoming,
      input.profile,
    );

    return { activeIntent };
  }

  validateMachineStateForIntent(
    machineState: any,
    intent: IntentType,
  ): { machineState: any; corrected: boolean; validatedStage?: string } {
    const workflowEngineEnabled =
      (this.config.get<string>('WORKFLOW_ENGINE_ENABLED') || 'true') !==
      'false';

    if (workflowEngineEnabled && machineState?.workflowPhaseKey) {
      return { machineState: machineState || {}, corrected: false };
    }

    if (!machineState?.pipelineState) {
      return { machineState: machineState || {}, corrected: false };
    }

    const validatedStage = this.pipelineManager.validateStageForIntent(
      machineState.pipelineState,
      intent,
    );

    if (validatedStage === machineState.pipelineState) {
      return {
        machineState,
        corrected: false,
        validatedStage,
      };
    }

    return {
      machineState: {
        pipelineState: validatedStage,
        greeted: machineState.greeted,
      },
      corrected: true,
      validatedStage,
    };
  }
}
