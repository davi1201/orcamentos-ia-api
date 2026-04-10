// src/ai-agent/prompt-sections/index.ts
export { buildGatheringState, buildGatheringFlow } from './gathering-prompt';

export { buildQualifyingState, buildQualifyingFlow } from './qualifying-prompt';

export { buildPresentingState, buildPresentingFlow } from './presenting-prompt';

export {
  buildBookingState,
  buildBookingFlow,
  buildBookingInstruction,
} from './booking-prompt';

export {
  buildIdentity,
  buildDateTime,
  buildClient,
  buildGreetingCore,
  buildGreeting,
  buildPreExtracted,
  buildTools,
  buildRules,
  buildEstablishment,
  buildInstruction,
  buildComplaint,
  buildAppointments,
} from './shared-prompt';

export { professionalIcon, getTimePeriod } from './prompt-helpers';
