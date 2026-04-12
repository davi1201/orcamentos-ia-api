// src/ai-agent/contracts/sales-stage-tools.contract.ts
import { resolveSalesStageToolNames } from '../../workflow-engine/tool-registry.service';

export type SalesStage =
  | 'GATHERING'
  | 'QUALIFYING'
  | 'EDUCATING'
  | 'PRESENTING'
  | 'BOOKING';

interface SalesStageToolOptions {
  aiConfig?: {
    collectCpf?: boolean;
    collectBirthDate?: boolean;
    hasCategories?: boolean;
  } | null;
  nameAlreadySaved?: boolean;
}

export function getSalesStageToolNames(
  stageInput: string,
  options: SalesStageToolOptions = {},
): string[] {
  return resolveSalesStageToolNames(stageInput, options);
}
