import { lazyZodSchema } from '../../lazyZodSchema.js';
import { z } from '../../zodRuntimePolicy.js';

import { TeamCredentialProviderModelSelectionV1Schema } from '../../teams/credentials/providerModelSelectionV1.js';
import { ConnectedAccountSessionModelRefV2Schema } from './schemas.js';
import { SessionActiveModelSelectionV1Schema } from './v1.js';

const TeamSessionActiveModelSelectionV2Schema = lazyZodSchema(() => z.strictObject({
  ...SessionActiveModelSelectionV1Schema.shape,
  v: z.literal(2),
  teamCredentialModel: TeamCredentialProviderModelSelectionV1Schema,
}).check(z.superRefine((fact, context) => {
  if (fact.selection.providerConnectionId !== null
    || fact.selection.agentTargetKey !== fact.teamCredentialModel.agentTargetKey
    || fact.selection.modelId !== fact.teamCredentialModel.modelId) {
    context.addIssue({ code: 'custom', path: ['teamCredentialModel'], message: 'Applied Team source must match the active model' });
  }
})));
const ConnectedAccountSessionActiveModelSelectionV2Schema = lazyZodSchema(() => z.strictObject({
  ...SessionActiveModelSelectionV1Schema.shape,
  v: z.literal(2),
  connectedAccountSelection: ConnectedAccountSessionModelRefV2Schema,
}).check(z.superRefine((fact, context) => {
  if (fact.selection.providerConnectionId !== null
    || fact.selection.agentTargetKey !== fact.connectedAccountSelection.agentTargetKey
    || fact.selection.modelId !== fact.connectedAccountSelection.modelId) {
    context.addIssue({ code: 'custom', path: ['connectedAccountSelection'], message: 'Applied Connected Account source must match the active model' });
  }
})));
/** The second epoch records exactly one qualified source observed by the runner. */
export const SessionActiveModelSelectionV2Schema = lazyZodSchema(() => z.union([
  TeamSessionActiveModelSelectionV2Schema, ConnectedAccountSessionActiveModelSelectionV2Schema,
]));
export type SessionActiveModelSelectionV2 = z.infer<typeof SessionActiveModelSelectionV2Schema>;
export const SessionActiveModelSelectionSchema = lazyZodSchema(() => z.union([
  SessionActiveModelSelectionV2Schema, SessionActiveModelSelectionV1Schema,
]));
export type SessionActiveModelSelection = z.infer<typeof SessionActiveModelSelectionSchema>;
