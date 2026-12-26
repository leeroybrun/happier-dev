import type {
  AutomationSessionLifecycleTriggerInput,
} from '@happier-dev/protocol/automations/automationTriggerDefinition';
import type { SessionTriggerDefinitionInputV1 } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';

type AuthoredSessionLifecycleTrigger = Exclude<AutomationSessionLifecycleTriggerInput, { triggerDefinitionEnvelope: unknown }>;

export type ExactTurnWorkflowTrigger = AuthoredSessionLifecycleTrigger & {
  subject: Extract<AuthoredSessionLifecycleTrigger['subject'], { kind: 'session' }>;
  policy: Extract<AuthoredSessionLifecycleTrigger['policy'], { kind: 'currentTurn' }>;
};

export function isExactTurnWorkflowTrigger(
  trigger: SessionTriggerDefinitionInputV1 | undefined,
): trigger is ExactTurnWorkflowTrigger {
  return trigger?.kind === 'sessionLifecycle' && !('triggerDefinitionEnvelope' in trigger)
    && trigger.subject?.kind === 'session' && trigger.policy.kind === 'currentTurn';
}
