import { TeamResourceSessionModelSelectionV2Schema, SessionModelSelectionV2Schema, type ConnectedAccountSessionModelRefV2, type ConnectedAccountSessionModelSelectionV2, type PersonalSessionModelRef, type SessionModelRef, type SessionModelSelectionV2, type SessionModelSelection } from './schemas.js';
export { NativeSessionModelRefV2Schema, AccountProviderConnectionSessionModelRefV2Schema, ConnectedAccountSessionModelRefV2Schema, TeamResourceSessionModelRefV2Schema, PersonalSessionModelRefSchema, SessionModelRefV2Schema, SessionModelRefSchema, SessionModelSelectionV2Schema, SessionModelSelectionSchema, type ConnectedAccountSessionModelRefV2, type PersonalSessionModelRef, type SessionModelRefV2, type SessionModelRef, type SessionModelSelectionV2, type SessionModelSelection } from './schemas.js';
export { readSessionModelSelectionProviderConnectionId, readSessionModelRefProviderConnectionId, projectSessionModelSelectionV2ToV1 } from './projection.js';
import { decodeBase64, encodeBase64 } from '../../crypto/base64.js';
import { qualifiedPurposeKey } from '../../connect/connectedAccountPurposeBindings.js';

import { serializeSessionModelSelectionV1, deserializeSessionModelSelectionV1, type SessionActiveModelSelectionV1, type SessionModelSelectionV1 } from './v1.js';
import { type TeamCredentialProviderModelSelectionV1 } from '../../teams/credentials/providerModelSelectionV1.js';
import { type SessionTeamCredentialBindingIntentV1, type SessionTeamCredentialProviderModelSelectionV1 } from '../../teams/credentials/sessionBindingIntentV1.js';

import { SessionActiveModelSelectionSchema, type SessionActiveModelSelection } from './activeSelectionSchema.js';
export { SessionActiveModelSelectionSchema, SessionActiveModelSelectionV2Schema, type SessionActiveModelSelection, type SessionActiveModelSelectionV2 } from './activeSelectionSchema.js';

export function connectedAccountSessionModelRefKey(ref: ConnectedAccountSessionModelRefV2): string {
  return JSON.stringify([ref.source, qualifiedPurposeKey(ref.purpose), ref.endpointTemplateId, ref.agentTargetKey, ref.modelId]);
}

export function areConnectedAccountSessionModelRefsEqual(
  left: ConnectedAccountSessionModelRefV2 | null | undefined,
  right: ConnectedAccountSessionModelRefV2 | null | undefined,
): boolean {
  if (left === right || (!left && !right)) return true;
  return Boolean(left && right && connectedAccountSessionModelRefKey(left) === connectedAccountSessionModelRefKey(right));
}

/** Only accepted native-open facts can qualify the model tuple; intent never supplies its source. */
export function createSessionActiveModelSelection(input: Readonly<{
  selection: SessionActiveModelSelectionV1['selection'];
  source: SessionActiveModelSelectionV1['source'];
  runner: SessionActiveModelSelectionV1['runner'];
  teamCredentialModel: TeamCredentialProviderModelSelectionV1 | null | undefined;
  connectedAccountSelection?: ConnectedAccountSessionModelRefV2 | null;
}>): SessionActiveModelSelection | null {
  const { teamCredentialModel, connectedAccountSelection, ...fact } = input;
  if (teamCredentialModel === undefined || (teamCredentialModel && connectedAccountSelection)) return null;
  const candidate = connectedAccountSelection
    ? { ...fact, v: 2, connectedAccountSelection }
    : teamCredentialModel ? { ...fact, v: 2, teamCredentialModel } : { ...fact, v: 1 };
  const parsed = SessionActiveModelSelectionSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/** Native Execution Actions retain their existing split model selectors. */
export function projectSessionModelRefToExecutionModelSelection(ref: SessionModelRef):
  | Readonly<{ modelSelection: PersonalSessionModelRef; teamCredentialModel?: never }>
  | Readonly<{ teamCredentialModel: TeamCredentialProviderModelSelectionV1; modelSelection?: never }> {
  if (!('source' in ref)) return { modelSelection: ref };
  if (ref.source === 'connected_account') return { modelSelection: ref };
  if (ref.source === 'team_resource') {
    const { source: _source, ...teamRef } = ref;
    return { teamCredentialModel: { kind: 'team_credential_provider_model', ...teamRef } };
  }
  return { modelSelection: {
    agentTargetKey: ref.agentTargetKey,
    providerConnectionId: ref.source === 'native' ? null : ref.providerConnectionId,
    modelId: ref.modelId,
  } };
}

/** Stamp a personal picker or Execution Action operand with its authored selection version. */
export function createPersonalSessionModelSelection(ref: PersonalSessionModelRef, updatedAt: number): SessionModelSelectionV1 | ConnectedAccountSessionModelSelectionV2 {
  return 'source' in ref ? { v: 2, ref, updatedAt } : { v: 1, ref, updatedAt };
}

const modelSelectionEncoder = new TextEncoder();
const modelSelectionDecoder = new TextDecoder('utf-8', { fatal: true });

/** Process transport preserves the authored source; the retained V1 encoding is unchanged. */
export function serializeSessionModelSelection(value: SessionModelSelection): string {
  if (value.v === 1) return serializeSessionModelSelectionV1(value);
  const selection = SessionModelSelectionV2Schema.parse(value);
  return `sms2:${encodeBase64(modelSelectionEncoder.encode(JSON.stringify(selection)), 'base64url').replace(/=+$/u, '')}`;
}

export function deserializeSessionModelSelection(value: string): SessionModelSelection {
  if (value.startsWith('sms1:')) return deserializeSessionModelSelectionV1(value);
  if (!value.startsWith('sms2:')) throw new Error('Invalid session model selection transport');
  try {
    const selection = SessionModelSelectionV2Schema.parse(JSON.parse(
      modelSelectionDecoder.decode(decodeBase64(value.slice(5), 'base64url')),
    ) as unknown);
    if (serializeSessionModelSelection(selection) !== value) throw new Error('Invalid session model selection transport');
    return selection;
  } catch {
    throw new Error('Invalid session model selection transport');
  }
}

/** Connected Accounts and Team resources are source-bound without a Provider Connection id. */
export function isSessionModelRefSourceBound(ref: SessionModelRef): boolean {
  return 'source' in ref ? ref.source !== 'native' : ref.providerConnectionId !== null;
}

/** Sidecar consumed by the canonical Session create/configuration transaction. */
export function sessionModelSelectionV2TeamBindingIntent(
  value: SessionModelSelectionV2,
  context?: Pick<SessionTeamCredentialProviderModelSelectionV1, 'application' | 'executionMachineId' | 'nativeSource'>,
): SessionTeamCredentialBindingIntentV1 & Readonly<{ slot: Readonly<{ kind: 'provider_model' }> }> {
  const selection = SessionModelSelectionV2Schema.parse(value);
  if (selection.ref.source !== 'team_resource') {
    return { v: 1, slot: { kind: 'provider_model' }, resourceId: null };
  }
  const teamSelection = TeamResourceSessionModelSelectionV2Schema.parse(selection);
  return {
    v: 1,
    slot: { kind: 'provider_model' },
    resourceId: teamSelection.ref.resourceId,
    expectedResourceRevision: teamSelection.ref.expectedResourceRevision,
    deliveryMode: teamSelection.ref.deliveryMode,
    teamId: teamSelection.ref.teamId,
    providerModelSelection: { agentTargetKey: teamSelection.ref.agentTargetKey, modelId: teamSelection.ref.modelId, ...context },
    ...(teamSelection.ref.nativeDelivery ? { nativeDelivery: teamSelection.ref.nativeDelivery } : {}),
  };
}
