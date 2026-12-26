import type { AgentPluginAccountSettingsSource } from '@/plugins/runtime/agentPluginSettings';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { buildQualifiedPluginContributionKey, parseQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { isQualifiedConnectedAccountProfileActiveV4 } from '@happier-dev/protocol/connect/qualified-connected-account-projections';
import { isConnectedServiceQuotaObservationFresh } from '@happier-dev/protocol/connect/quotaObservationTime';
import type { AccountSettings, ConnectedAccountServiceKey, ConnectedServiceCredentialRecordV1, ConnectedServiceCredentialRevisionV1, ConnectedServiceId, QualifiedConnectedAccountGroupV4, QualifiedConnectedAccountProfileV4, QualifiedConnectedAccountServiceRef, QualifiedConnectedAccountPurposeBindingV1, RuntimeDescriptorV1 } from '@happier-dev/protocol';
import { isOwnedQualifiedConnectedAccountGroupMemberV4 } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import type { TeamCredentialResourceRefV1 } from '@happier-dev/protocol/teams/credentials/resourceRefV1';
import type { ConnectedServiceCredentialReconnectCauseV1 } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';

import type { CatalogAgentId } from '@/agent/catalog/ids';
import type { ApiClient } from '@/api/api';
import { logger } from '@/ui/logger';
import { reconcileMemberRuntimeStateWithFreshQuotaEvidence } from './accountGroups/state/memberRuntimeState';
import type { StoredCredentials } from '@/persistence';
import { ConnectedServiceCredentialResolutionError } from '@/cloud/connectedServices/connectedServiceCredentialResolutionErrors';
import { createSpawnBindingAccountApi, type ConnectedServiceQualifiedAuthGroupApi } from './spawnBindingAccountApi';
import type { createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator } from './runtimeAuth/createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator';

type PrepareSpawnGroupCandidate = Parameters<typeof createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator>[0]['prepareCandidateForSwitch'];
type PreparedSpawnProfile = Extract<QualifiedConnectedAccountSpawnPreflightResult, { status: 'ready' }>['profile'];

import {
  parseConnectedServiceBindingSelections,
  ConnectedServicesBindingsIngressSchema,
  type ConnectedServiceBindingSelection,
  type ConnectedServicesBindingsV2,
} from './parseConnectedServicesBindings';
import {
  ConnectedServiceMaterializationBlockedError,
  materializeConnectedServicesForSpawn,
} from './materialize/materializeConnectedServicesForSpawn';
import { serializeConnectedServiceChildSelections } from './connectedServiceChildEnvironment';
import { resolveConnectedServiceTargetMaterializedRoot } from './materialize/resolveConnectedServiceTargetMaterializedRoot';
import { observeConnectedServiceMaterializationPhase, observeCurrentConnectedServiceMaterializationPhase } from './materialize/materializationPhase';
import { verifySpawnResumeReachability } from './verifySpawnResumeReachability';
import { resolveNativeAgentLaunchEnvironment } from '@/agent/runtime/launchEnvironment';
import { readWithheldHostEnvironmentNames } from '@/daemon/spawn/withheldHostEnvironment';
import { getConnectedServiceStateSharingDescriptor } from './catalogHooks';
import type {
  ConnectedServiceResolvedSelection,
  ConnectedServicesMaterializationAuthority,
  ConnectedServicesMaterialization,
  ConnectedServicesMaterializationDiagnostic,
  ConnectedServiceMaterializedStateObservationBinding,
} from './materialization/materializer';
import { resolveConnectedServiceAuthGroupPreTurnQuotaProbeProfileIds } from './accountGroups/selection/resolveConnectedServiceAuthGroupPreTurnQuotaProbeProfileIds';
import { selectConnectedServiceAuthGroupCandidate, resolveConnectedServiceAuthGroupModelEligibilityBlocker, projectConnectedServiceAuthGroupQuotaSnapshot } from './accountGroups/selection/selectConnectedServiceAuthGroupCandidate';
import { CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES } from './runs/materializeContract';
import { ConnectedServiceSpawnNoEligibleMemberError } from './accountGroups/selection/ConnectedServiceSpawnNoEligibleMemberError';
export { ConnectedServiceSpawnNoEligibleMemberError } from './accountGroups/selection/ConnectedServiceSpawnNoEligibleMemberError';
import {
  buildQualifiedConnectedAccountAuthGroupSwitchState,
  readActiveTeamCredentialGroupMember,
} from './accountGroups/switching/buildConnectedServiceAuthGroupSwitchState';
import {
  buildConnectedServiceAuthGroupSwitchStateFromAccountUsage,
  type AccountUsageStoreForAuthGroupSwitchState,
} from './accountGroups/switching/buildConnectedServiceAuthGroupSwitchStateFromAccountUsage';
import {
  resolveEarliestRetryAtMs,
  type ConnectedServiceAuthGroupMemberRuntimeStateOverride,
  type ConnectedServiceAuthGroupSwitchResult,
  type ConnectedServiceAuthGroupSwitchState,
} from './accountGroups/switching/ConnectedServiceAuthGroupSwitchCoordinator';
type ConnectedServiceSpawnSwitchResult = Partial<Pick<
  Extract<ConnectedServiceAuthGroupSwitchResult, { status: 'observed_generation' }>,
  'activeProfileId' | 'generation' | 'credentialRevision'
>> & (
  | Pick<Extract<ConnectedServiceAuthGroupSwitchResult, { status: 'quota_proof_unavailable' }>, 'status' | 'retryAtMs'>
  | Pick<Extract<ConnectedServiceAuthGroupSwitchResult, { status: 'no_eligible_member' }>, 'status' | 'excluded' | 'retryAtMs'>
  | Pick<Exclude<ConnectedServiceAuthGroupSwitchResult, { status: 'quota_proof_unavailable' | 'no_eligible_member' }>, 'status'>
  | Readonly<{ status: 'session_not_found' | 'qualified_connected_account_v4_unavailable' }>
);
type ConnectedServiceAuthGroupMemberRuntimeState =
  ConnectedServiceAuthGroupSwitchState['memberStatesByProfileId'] extends ReadonlyMap<string, infer T>
    ? T
    : never;
import { isConnectedServiceAuthGroupQuotaSnapshotExhausted } from './accountGroups/quotas/quotaUsability';
import {
  persistConnectedServiceCredentialHealthForMaterializationFailure,
  type ConnectedServiceCredentialRefreshResult,
  type QualifiedConnectedAccountSpawnPreflightResult,
} from './refresh/ConnectedServiceRefreshCoordinator';
import type {
  ConnectedServicePredictiveSwitchGuardInput,
  ConnectedServicePredictiveSwitchGuardResult,
} from './accountGroups/switching/connectedServicePredictiveSwitchGuard';
import {
  resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey,
  resolveFirstPartyQualifiedConnectedAccountServiceForLegacyServiceId,
} from '@/plugins/projection/registry/connectedAccountPurposeCompatibility';
import {
  resolveQualifiedRequestAuthPurposeBindingsFromSnapshot,
  type AgentSpawnQualifiedPurposeBindingSnapshot,
} from './requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import {
  assertQualifiedPurposeAuthorityForSelections,
  assertQualifiedPurposeCredentialCompatibility,
  ConnectedServiceQualifiedPurposeAuthorityError,
} from './requestAuth/qualifiedPurposeAuthority';

export { ConnectedServiceQualifiedPurposeAuthorityError } from './requestAuth/qualifiedPurposeAuthority';
export type { ConnectedServiceQualifiedAuthGroupApi } from './spawnBindingAccountApi';

type ConnectedServiceProfileStatus =
  | 'connected'
  | 'refreshing'
  | 'needs_reauth'
  | 'refresh_failed_retryable';

type ConnectedServiceProfileProjection = Readonly<{
  status: ConnectedServiceProfileStatus;
  kind?: ConnectedServiceCredentialRecordV1['kind'] | null;
  credentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
}>;

type ConnectedServiceAuthGroupPreTurnSwitchCoordinator = Readonly<{
  switchBeforeTurn(params: Readonly<{
    modelId?: string;
    signal?: AbortSignal;
    sessionId?: string;
    serviceId: ConnectedAccountServiceKey;
    groupId: string;
    reason: 'usage_limit' | 'soft_threshold' | 'same_provider_account_exhausted' | 'auth_expired' | 'account_changed' | 'refresh_failed' | 'plan';
    allowCurrentProfileRetry?: boolean;
    observedProfileId?: string | null;
    providerLimitId?: string | null;
    memberStateOverridesByProfileId?: ReadonlyArray<ConnectedServiceAuthGroupMemberRuntimeStateOverride>;
    prepareCandidateForSwitch?: PrepareSpawnGroupCandidate;
  }>): Promise<ConnectedServiceSpawnSwitchResult>;
  switchAfterClassifiedFailure?(params: Readonly<{
    sessionId?: string;
    serviceId: ConnectedAccountServiceKey;
    groupId: string;
    reason: 'refresh_failed';
    observedProfileId?: string | null;
  }>): Promise<Readonly<{
    status: string;
    activeProfileId?: string | null;
    generation?: number;
    credentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
  }>>;
}>;

type ConnectedServiceSpawnCredentialRefreshErrorKind =
  | 'reconnect_required'
  | 'transient_refresh_failed';

type ConnectedServiceSpawnCredentialRefreshService = Pick<
  import('./refresh/ConnectedServiceRefreshCoordinator').ConnectedServiceRefreshCoordinator,
  'refreshQualifiedConnectedAccountCredentialForSpawnPreflight'
> & Partial<Pick<import('./refresh/ConnectedServiceRefreshCoordinator').ConnectedServiceRefreshCoordinator, 'publishCredentialHealthTransition'>>;

type ConnectedServicePredictiveSwitchGuard = (
  input: ConnectedServicePredictiveSwitchGuardInput,
) => ConnectedServicePredictiveSwitchGuardResult | Promise<ConnectedServicePredictiveSwitchGuardResult>;

const CONNECTED_SERVICE_PROFILE_REAUTH_BLOCK_UNTIL_MS = Number.MAX_SAFE_INTEGER;

export class ConnectedServiceSpawnCredentialRefreshError extends Error {
  readonly kind: ConnectedServiceSpawnCredentialRefreshErrorKind;
  readonly serviceId: ConnectedAccountServiceKey;
  readonly profileId: string;
  readonly diagnostic: ConnectedServiceCredentialRefreshResult['diagnostic'] | undefined;
  readonly reason: QualifiedConnectedAccountSpawnPreflightResult['reason'];
  readonly reconnectCause: ConnectedServiceCredentialReconnectCauseV1 | undefined;

  constructor(params: Readonly<{
    kind: ConnectedServiceSpawnCredentialRefreshErrorKind;
    diagnostic: ConnectedServiceCredentialRefreshResult['diagnostic'];
  }> | Readonly<{
    kind: ConnectedServiceSpawnCredentialRefreshErrorKind;
    serviceId: ConnectedAccountServiceKey;
    profileId: string;
    reason?: QualifiedConnectedAccountSpawnPreflightResult['reason'];
    reconnectCause?: ConnectedServiceCredentialReconnectCauseV1;
  }>) {
    const serviceId = 'diagnostic' in params ? params.diagnostic.serviceId : params.serviceId;
    const profileId = 'diagnostic' in params ? params.diagnostic.profileId : params.profileId;
    super(
      params.kind === 'reconnect_required'
        ? `Connected service credential needs reconnect (${serviceId}/${profileId})`
        : `Connected service credential refresh failed transiently (${serviceId}/${profileId})`,
    );
    this.name = 'ConnectedServiceSpawnCredentialRefreshError';
    this.kind = params.kind;
    this.serviceId = serviceId;
    this.profileId = profileId;
    this.diagnostic = 'diagnostic' in params ? params.diagnostic : undefined;
    this.reason = 'reason' in params ? params.reason : undefined;
    this.reconnectCause = 'reconnectCause' in params ? params.reconnectCause : undefined;
  }
}

export class ConnectedServiceSpawnProfileActionRequiredError extends Error {
  readonly kind = 'profile_action_required' as const;
  readonly action = 'reconnect_connected_service_profile' as const;
  readonly serviceId: ConnectedAccountServiceKey;
  readonly profileId: string;
  readonly status: ConnectedServiceProfileStatus;

  constructor(params: Readonly<{
    serviceId: ConnectedAccountServiceKey;
    profileId: string;
    status: ConnectedServiceProfileStatus;
  }>) {
    super(`Connected service profile requires action (${params.serviceId}/${params.profileId})`);
    this.name = 'ConnectedServiceSpawnProfileActionRequiredError';
    this.serviceId = params.serviceId;
    this.profileId = params.profileId;
    this.status = params.status;
  }
}

export class ConnectedServiceRequestAuthCredentialRevisionRequiredError extends Error {
  readonly kind = 'request_auth_credential_revision_required' as const;
  readonly serviceId: ConnectedAccountServiceKey;

  constructor(serviceId: ConnectedAccountServiceKey) {
    super(`Connected Account request auth requires a revisioned credential (${serviceId})`);
    this.name = 'ConnectedServiceRequestAuthCredentialRevisionRequiredError';
    this.serviceId = serviceId;
  }
}

export class ConnectedServiceAuthGroupSwitchCoordinatorUnavailableError extends Error {
  readonly code: `connected_service_auth_group_switch_unavailable_${ConnectedServiceAuthGroupSwitchCoordinatorUnavailableError['reason']}`;
  readonly kind = 'switch_coordinator_unavailable' as const;
  readonly serviceId: ConnectedAccountServiceKey;
  readonly groupId: string;
  readonly activeProfileId: string | null;
  readonly selectedProfileId: string;
  readonly reason: 'usage_limit' | 'soft_threshold' | 'auth_expired' | 'plan';

  constructor(params: Readonly<{
    serviceId: ConnectedAccountServiceKey;
    groupId: string;
    activeProfileId: string | null;
    selectedProfileId: string;
    reason: 'usage_limit' | 'soft_threshold' | 'auth_expired' | 'plan';
  }>) {
    super(`Connected service auth group switch coordinator unavailable (${params.serviceId}/${params.groupId})`);
    this.name = 'ConnectedServiceAuthGroupSwitchCoordinatorUnavailableError';
    this.code = `connected_service_auth_group_switch_unavailable_${params.reason}`;
    this.serviceId = params.serviceId;
    this.groupId = params.groupId;
    this.activeProfileId = params.activeProfileId;
    this.selectedProfileId = params.selectedProfileId;
    this.reason = params.reason;
  }
}

/**
 * Thrown by the spawn-path post-materialization resume reachability RE-VERIFY gate (K1 §2) when the
 * resumed session is genuinely unreachable in the REAL materialized target the vendor will read.
 *
 * This is the load-bearing fail-closed: rather than returning a materialized env the vendor would
 * crash resuming ("Pi process exited" by a different door, after the daemon already respawned), the
 * spawn fails BEFORE the vendor launches with a concrete structured reason. `errorCode` reuses the
 * shared continuity vocabulary (`provider_session_state_unavailable_for_resume`) and `failurePhase`
 * is `continuity`, matching the switch-FSM taxonomy so callers/observability can treat both doors
 * identically. No provider knowledge lives here — `agentId` is a typed value.
 */
export class ConnectedServiceSpawnResumeUnreachableError extends Error {
  readonly errorCode = 'provider_session_state_unavailable_for_resume' as const;
  readonly failurePhase = 'continuity' as const;
  readonly agentId: CatalogAgentId;
  readonly vendorResumeId: string;
  readonly cwd: string;
  readonly targetMaterializedRoot: string | null;
  readonly reason: string;
  /** The Agent's verifier proved the conversation is not in its store; any other refusal proves nothing about it. */
  readonly conversationGone: boolean;

  constructor(params: Readonly<{
    agentId: CatalogAgentId;
    vendorResumeId: string;
    cwd: string;
    targetMaterializedRoot: string | null;
    reason: string;
    conversationGone?: boolean;
  }>) {
    super(
      `Connected service resume state unreachable for ${params.agentId} resume '${params.vendorResumeId}' (reason ${params.reason})`,
    );
    this.name = 'ConnectedServiceSpawnResumeUnreachableError';
    this.agentId = params.agentId;
    this.vendorResumeId = params.vendorResumeId;
    this.cwd = params.cwd;
    this.targetMaterializedRoot = params.targetMaterializedRoot;
    this.reason = params.reason;
    this.conversationGone = params.conversationGone === true;
  }
}

function readProfileId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

type ConnectedServiceSpawnSwitchAuthority =
  | Readonly<{
      kind: 'authoritative';
      activeProfileId: string;
      generation: number;
      credentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
    }>
  | Readonly<{ kind: 'none' }>;

function readConnectedServiceSpawnSwitchAuthority(
  result: Awaited<ReturnType<ConnectedServiceAuthGroupPreTurnSwitchCoordinator['switchBeforeTurn']>>,
): ConnectedServiceSpawnSwitchAuthority {
  if (
    result.status !== 'switched'
    && result.status !== 'observed_generation'
    && result.status !== 'superseded_after_apply'
    && result.status !== 'generation_apply_failed'
    && result.status !== 'predictive_apply_unavailable'
  ) {
    return { kind: 'none' };
  }
  if (!Number.isInteger(result.generation) || (result.generation as number) < 0) {
    return { kind: 'none' };
  }
  const activeProfileId = readProfileId(result.activeProfileId);
  if (!activeProfileId) return { kind: 'none' };
  return {
    kind: 'authoritative',
    activeProfileId,
    generation: result.generation as number,
    ...(result.credentialRevision === undefined
      ? {}
      : { credentialRevision: result.credentialRevision }),
  };
}

export class ConnectedServiceSpawnAuthGroupAuthorityError extends Error {
  readonly code: `connected_service_auth_group_authority_${ConnectedServiceSpawnAuthGroupAuthorityError['kind']}`;
  readonly kind: 'resolution_unavailable' | 'resolution_failed' | 'group_missing' | 'active_profile_missing';
  readonly serviceId: ConnectedAccountServiceKey;
  readonly groupId: string;

  constructor(params: Readonly<{
    kind: ConnectedServiceSpawnAuthGroupAuthorityError['kind'];
    serviceId: ConnectedAccountServiceKey;
    groupId: string;
    cause?: unknown;
  }>) {
    super(`Connected service auth group authority ${params.kind} (${params.serviceId}/${params.groupId})`);
    this.name = 'ConnectedServiceSpawnAuthGroupAuthorityError';
    this.code = `connected_service_auth_group_authority_${params.kind}`;
    this.kind = params.kind;
    this.serviceId = params.serviceId;
    this.groupId = params.groupId;
    if (params.cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = params.cause;
    }
  }
}

type ConnectedServiceSpawnQualifiedGroupState = ConnectedServiceAuthGroupSwitchState<QualifiedConnectedAccountServiceRef>;

export class ConnectedServiceSpawnModelUnavailableError extends Error {
  readonly code = CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES.modelUnavailable;
  constructor(readonly modelId: string) {
    super(`No enabled pool member can serve model '${modelId}'`);
    this.name = 'ConnectedServiceSpawnModelUnavailableError';
  }
}

async function resolveGroupAfterSpawnSwitchResult(params: Readonly<{
  group: ConnectedServiceSpawnQualifiedGroupState;
  serviceId: ConnectedAccountServiceKey;
  groupId: string;
  result: Awaited<ReturnType<ConnectedServiceAuthGroupPreTurnSwitchCoordinator['switchBeforeTurn']>>;
}>): Promise<ConnectedServiceSpawnQualifiedGroupState | null> {
  const authority = readConnectedServiceSpawnSwitchAuthority(params.result);
  if (authority.kind === 'none') return null;
  if (authority.kind === 'authoritative') {
    return {
      ...params.group,
      activeProfileId: authority.activeProfileId,
      generation: authority.generation,
      ...(authority.credentialRevision === undefined
        ? {}
        : { credentialRevision: authority.credentialRevision }),
    };
  }
  throw new ConnectedServiceSpawnAuthGroupAuthorityError({
    kind: 'resolution_unavailable',
    serviceId: params.serviceId,
    groupId: params.groupId,
  });
}

async function readQualifiedSpawnProfile(params: Readonly<{
  serviceId: ConnectedAccountServiceKey;
  profileId: string;
  api: ConnectedServiceQualifiedAuthGroupApi;
}>): Promise<QualifiedConnectedAccountProfileV4 & { revisionSemantics: 'revisioned'; credentialRevision: ConnectedServiceCredentialRevisionV1 }> {
  const service = parseQualifiedPluginContributionKey(params.serviceId);
  if (!service) {
    throw new ConnectedServiceCredentialResolutionError(params, 'unknown');
  }
  const listed = await params.api.listAccounts({ service });
  const profile = listed.accounts.find((candidate) => candidate.ref.accountId === params.profileId
    && candidate.ref.service.pluginId === service.pluginId
    && candidate.ref.service.localId === service.localId);
  if (listed.service.pluginId !== service.pluginId || listed.service.localId !== service.localId) {
    throw new ConnectedServiceCredentialResolutionError(params, 'unknown');
  }
  if (!profile) throw new ConnectedServiceCredentialResolutionError(params, 'confirmed_missing');
  if (profile.revisionSemantics !== 'revisioned') {
    throw new ConnectedServiceCredentialResolutionError(params, 'present_but_unusable');
  }
  if (profile.status === 'needs_reauth') {
    throw new ConnectedServiceSpawnProfileActionRequiredError({
      serviceId: params.serviceId, profileId: params.profileId, status: profile.status,
    });
  }
  return profile;
}

function resolveActiveGroupProfileIssueReason(
  state: Pick<
    ConnectedServiceAuthGroupSwitchState<unknown>,
    'activeProfileId' | 'memberStatesByProfileId' | 'policy'
  >,
  memberStatesByProfileId: ReadonlyMap<string, ConnectedServiceAuthGroupMemberRuntimeState>,
  nowMs: number,
): 'usage_limit' | 'soft_threshold' | 'auth_expired' {
  const rememberedState = state.activeProfileId
    ? memberStatesByProfileId.get(state.activeProfileId) ?? null
    : null;
  // A fresh snapshot newer than a remembered limiter failure that shows headroom (for example after
  // a plan upgrade) clears that cooldown through the same evidence owner candidate selection uses.
  const activeState = reconcileMemberRuntimeStateWithFreshQuotaEvidence({
    state: rememberedState,
    quotaSnapshot: rememberedState?.quotaSnapshot ?? null,
    policy: state.policy,
    nowMs,
  });
  const activeSnapshot = activeState?.quotaSnapshot;
  const freshSnapshot = activeSnapshot && isConnectedServiceQuotaObservationFresh({
    observedAtMs: activeSnapshot.capturedAtMs,
    nowMs,
    maxAgeMs: activeSnapshot.staleAfterMs,
  }) ? activeSnapshot : null;
  const activeAuthInvalid =
    typeof activeState?.authInvalidUntilMs === 'number'
    && activeState.authInvalidUntilMs > nowMs;
  // Quota evidence goes through the canonical usability owner, so an account still served by
  // provider credits is not treated as a hard limit; recorded provider limit failures stay authoritative.
  const activeExhausted =
    (freshSnapshot ? isConnectedServiceAuthGroupQuotaSnapshotExhausted(freshSnapshot) : false)
    || (typeof activeState?.quotaExhaustedUntilMs === 'number' && activeState.quotaExhaustedUntilMs > nowMs)
    || (typeof activeState?.rateLimitedUntilMs === 'number' && activeState.rateLimitedUntilMs > nowMs);
  return activeAuthInvalid ? 'auth_expired' : activeExhausted ? 'usage_limit' : 'soft_threshold';
}

function buildSpawnSwitchState(params: Readonly<{
  modelId?: string;
  group: QualifiedConnectedAccountGroupV4;
  state: ConnectedServiceSpawnQualifiedGroupState;
  serviceId: ConnectedAccountServiceKey;
  accountUsageStore: AccountUsageStoreForAuthGroupSwitchState | null;
}>): ConnectedServiceSpawnQualifiedGroupState {
  const usageState = params.accountUsageStore ? buildConnectedServiceAuthGroupSwitchStateFromAccountUsage({
    group: {
      serviceId: params.serviceId,
      groupId: params.group.ref.groupId,
      activeProfileId: params.state.activeProfileId,
      lastSwitchReason: params.state.lastSwitchReason,
      lastSwitchAt: params.state.lastSwitchAt,
      generation: params.state.generation,
      policy: params.state.policy,
      members: params.group.members.filter(isOwnedQualifiedConnectedAccountGroupMemberV4).map((member) => ({
        profileId: member.connectedAccountId,
        priority: member.priority,
        enabled: member.enabled,
        state: member.state,
        createdAt: member.createdAt,
      })),
    },
    accountUsageStore: params.accountUsageStore,
  })?.state : null;
  const resolved = usageState
    ? { ...params.state, memberStatesByProfileId: usageState.memberStatesByProfileId }
    : params.state;
  if (!params.modelId) return resolved;
  return {
    ...resolved,
    memberStatesByProfileId: new Map([...resolved.memberStatesByProfileId].map(([profileId, state]) => [profileId, {
      ...state,
      quotaSnapshot: projectConnectedServiceAuthGroupQuotaSnapshot(
        state.quotaSnapshot ?? null, resolved.policy, params.modelId,
      ),
    }])),
  };
}

async function maybeSelectGroupActiveProfileForSpawn(params: Readonly<{
  agentId: CatalogAgentId;
  modelId?: string;
  group: QualifiedConnectedAccountGroupV4;
  state: ConnectedServiceSpawnQualifiedGroupState;
  serviceId: ConnectedAccountServiceKey;
  groupId: string;
  accountUsageStore: AccountUsageStoreForAuthGroupSwitchState | null;
  profileStatusByProfileId: ReadonlyMap<string, ConnectedServiceProfileProjection> | null;
  nowMs: number;
  sessionId?: string;
  authGroupSwitchCoordinator?: ConnectedServiceAuthGroupPreTurnSwitchCoordinator | null;
  predictiveSwitchGuard?: ConnectedServicePredictiveSwitchGuard | null;
  prepareCandidateForSwitch?: PrepareSpawnGroupCandidate;
  observeOnly?: true;
}>): Promise<ConnectedServiceSpawnQualifiedGroupState> {
  const state = buildSpawnSwitchState({
    ...(params.modelId ? { modelId: params.modelId } : {}),
    group: params.group,
    state: params.state,
    serviceId: params.serviceId,
    accountUsageStore: params.accountUsageStore,
  });
  const modelBlocked = resolveConnectedServiceAuthGroupModelEligibilityBlocker({
    state: state.memberStatesByProfileId.get(state.activeProfileId ?? ''), modelId: params.modelId, nowMs: params.nowMs,
  });
  const selectCandidates = (memberStatesByProfileId = state.memberStatesByProfileId) =>
    selectConnectedServiceAuthGroupCandidate({
      activeProfileId: state.activeProfileId, policy: state.policy, members: state.members,
      lastSwitchReason: state.lastSwitchReason, lastSwitchAt: state.lastSwitchAt,
      memberStatesByProfileId, nowMs: params.nowMs,
      allowCurrentProfileRetry: true, providerLimitId: params.modelId,
      modelId: params.modelId,
    });
  if (modelBlocked && params.modelId) {
    const candidates = selectCandidates();
    if (candidates.reason === 'no_eligible_members') throw new ConnectedServiceSpawnModelUnavailableError(params.modelId);
    if (!state.policy.autoSwitch || candidates.reason === 'manual_strategy') {
      throw new ConnectedServiceSpawnAuthGroupAuthorityError({ kind: 'resolution_unavailable', serviceId: params.serviceId, groupId: params.groupId });
    }
  }
  if (!state.policy.autoSwitch) return state;
  const userSelectedActiveProfile = state.userSelectedActiveProfile?.profileId === readProfileId(state.activeProfileId)
    ? state.userSelectedActiveProfile
    : null;
  if (userSelectedActiveProfile?.overriddenRetryAtMs != null && userSelectedActiveProfile.overriddenRetryAtMs > params.nowMs) {
    logger.info('[ConnectedServices] User-selected pool member overrides its remembered cooldown', {
      serviceId: params.serviceId,
      groupId: params.groupId,
      profileId: userSelectedActiveProfile.profileId,
      overriddenRetryAtMs: userSelectedActiveProfile.overriddenRetryAtMs,
    });
  }
  const memberStatesByProfileId = new Map(state.memberStatesByProfileId);
  const memberStateOverridesByProfileId: ConnectedServiceAuthGroupMemberRuntimeStateOverride[] = [];
  for (const member of state.members) {
    const status =
      params.profileStatusByProfileId?.get(member.profileId)?.status ?? null;
    if (status !== 'needs_reauth') continue;
    const existingState = memberStatesByProfileId.get(member.profileId) ?? {};
    const nextState = {
      ...existingState,
      authInvalidUntilMs: CONNECTED_SERVICE_PROFILE_REAUTH_BLOCK_UNTIL_MS,
    };
    memberStatesByProfileId.set(member.profileId, nextState);
    memberStateOverridesByProfileId.push({
      profileId: member.profileId,
      state: nextState,
    });
  }

  const activeIssueReason = modelBlocked ? 'plan' : resolveActiveGroupProfileIssueReason(state, memberStatesByProfileId, params.nowMs);
  if (activeIssueReason === 'soft_threshold' && !params.accountUsageStore) return state;
  if (params.observeOnly) {
    // The option read can prove a route from current evidence. Only the spawn
    // admission below may probe, refresh material or change the active member.
    const projected = selectCandidates(memberStatesByProfileId);
    if (projected.reason === 'no_eligible_members') {
      throw new ConnectedServiceSpawnNoEligibleMemberError(projected.excluded, params.serviceId, resolveEarliestRetryAtMs(projected.excluded));
    }
    return projected.selected ? { ...state, activeProfileId: projected.selected.profileId } : state;
  }
  const currentActiveProfileId = readProfileId(state.activeProfileId);
  if (activeIssueReason !== 'plan' && params.sessionId && params.predictiveSwitchGuard && currentActiveProfileId) {
    const guardResult = await params.predictiveSwitchGuard({
      sessionId: params.sessionId,
      serviceId: params.serviceId,
      groupId: params.groupId,
      activeProfileId: currentActiveProfileId,
      agentId: params.agentId,
      reason: activeIssueReason,
    });
    if (guardResult.status === 'suppress') return state;
  }
  const needsPreTurnProbe = resolveConnectedServiceAuthGroupPreTurnQuotaProbeProfileIds({
    activeProfileId: state.activeProfileId,
    members: state.members,
    memberStatesByProfileId,
    policy: state.policy,
    nowMs: params.nowMs,
    allowCurrentProfileRetry: true,
  }).length > 0;
  const activeRemaining = memberStatesByProfileId.get(currentActiveProfileId)?.quotaSnapshot?.effectiveRemainingPercent;
  const activeBelowSoftThreshold =
    typeof activeRemaining === 'number'
    && Number.isFinite(activeRemaining)
    && activeRemaining <= state.policy.softSwitchRemainingPercent;
  if (!needsPreTurnProbe && !activeBelowSoftThreshold && activeIssueReason === 'soft_threshold') return state;

  if (params.authGroupSwitchCoordinator) {
    const switched = await params.authGroupSwitchCoordinator.switchBeforeTurn({
      ...(params.modelId ? { modelId: params.modelId } : {}),
      ...(params.sessionId ? { sessionId: params.sessionId } : {}),
      serviceId: params.serviceId,
      groupId: params.groupId,
      reason: activeIssueReason,
      prepareCandidateForSwitch: params.prepareCandidateForSwitch,
      // A new process can share the active member; this is not a switch-away.
      allowCurrentProfileRetry: true,
      observedProfileId: state.activeProfileId,
      ...(params.modelId ? { providerLimitId: params.modelId } : {}),
      ...(memberStateOverridesByProfileId.length > 0 ? { memberStateOverridesByProfileId } : {}),
    });
    if (switched.status === 'quota_proof_unavailable') {
      // Unknown usage doesn't prove an account empty. Every launch goes on with the current member;
      // a limit it then meets goes through the ordinary limit handling.
      logger.info('[ConnectedServices] Launching on the current pool member without a usage reading', {
        serviceId: params.serviceId,
        groupId: params.groupId,
        profileId: currentActiveProfileId || null,
      });
      return state;
    }
    const selectedState = await resolveGroupAfterSpawnSwitchResult({
      group: state,
      serviceId: params.serviceId,
      groupId: params.groupId,
      result: switched,
    }) ?? state;
    if (modelBlocked && resolveConnectedServiceAuthGroupModelEligibilityBlocker({
      state: state.memberStatesByProfileId.get(selectedState.activeProfileId ?? ''), modelId: params.modelId, nowMs: params.nowMs,
    })) {
      if (switched.status === 'no_eligible_member' && params.modelId) throw new ConnectedServiceSpawnModelUnavailableError(params.modelId);
      throw new ConnectedServiceSpawnAuthGroupAuthorityError({ kind: 'resolution_unavailable', serviceId: params.serviceId, groupId: params.groupId });
    }
    if (switched.status === 'no_eligible_member') {
      throw new ConnectedServiceSpawnNoEligibleMemberError(switched.excluded ?? [], params.serviceId, switched.retryAtMs);
    }
    return selectedState;
  }

  const selectedProfileId = state.members.find((member) => member.profileId !== state.activeProfileId)?.profileId ?? null;
  if (!selectedProfileId) return state;
  throw new ConnectedServiceAuthGroupSwitchCoordinatorUnavailableError({
    serviceId: params.serviceId,
    groupId: params.groupId,
    activeProfileId: currentActiveProfileId || null,
    selectedProfileId,
    reason: activeIssueReason,
  });
}

type TeamGroupMemberAdmission = (input: Readonly<{
  resource: TeamCredentialResourceRefV1;
  service: QualifiedConnectedAccountServiceRef;
}>) => Promise<Readonly<{
  selection: Extract<ConnectedServiceBindingSelection, { kind: 'team_resource' }>;
  purposes: AgentSpawnQualifiedPurposeBindingSnapshot | null;
}>>;

async function resolveCredentialBindings(params: Readonly<{
  signal?: AbortSignal;
  admitTeamGroupMember?: TeamGroupMemberAdmission;
  agentId: CatalogAgentId;
  modelId?: string;
  credentials: StoredCredentials;
  selections: ReadonlyArray<ConnectedServiceBindingSelection>;
  accountUsageStore: AccountUsageStoreForAuthGroupSwitchState | null;
  qualifiedConnectedAccountApi?: ConnectedServiceQualifiedAuthGroupApi;
  nowMs: number;
  qualifiedPurposeBindingSnapshot: AgentSpawnQualifiedPurposeBindingSnapshot | null;
  sessionId?: string;
  authGroupSwitchCoordinator?: ConnectedServiceAuthGroupPreTurnSwitchCoordinator | null;
  predictiveSwitchGuard?: ConnectedServicePredictiveSwitchGuard | null;
  credentialRefreshService?: ConnectedServiceSpawnCredentialRefreshService | null;
  observeOnly?: true;
}>): Promise<Readonly<{
  credentialBindings: ReadonlyArray<{
    serviceId: ConnectedAccountServiceKey;
    profileId: string;
    credentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
  }>;
  groupSelections: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceResolvedGroupSelection>;
  admittedProfiles: ReadonlyMap<ConnectedAccountServiceKey, Awaited<ReturnType<typeof readQualifiedSpawnProfile>>>;
  preparedProfiles: ReadonlyMap<ConnectedAccountServiceKey, PreparedSpawnProfile>;
  qualifiedAccountApi: ConnectedServiceQualifiedAuthGroupApi;
  teamGroupMember: Awaited<ReturnType<TeamGroupMemberAdmission>> | undefined;
}>> {
  let teamGroupMember: Awaited<ReturnType<TeamGroupMemberAdmission>> | undefined;
  const credentialBindings: Array<{
    serviceId: ConnectedAccountServiceKey;
    profileId: string;
    credentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
  }> = [];
  const groupSelections = new Map<ConnectedAccountServiceKey, ConnectedServiceResolvedGroupSelection>();
  const admittedProfiles = new Map<ConnectedAccountServiceKey, Awaited<ReturnType<typeof readQualifiedSpawnProfile>>>();
  const preparedProfiles = new Map<ConnectedAccountServiceKey, PreparedSpawnProfile>();
  const qualifiedAccountApi = createSpawnBindingAccountApi({
    token: params.credentials.token,
    api: params.qualifiedConnectedAccountApi,
  });

  type ResolvedSelectionOutcome = Readonly<{
    credentialBinding?: {
      serviceId: ConnectedAccountServiceKey;
      profileId: string;
      credentialRevision?: ConnectedServiceCredentialRevisionV1 | null;
    };
    groupSelection?: Readonly<{ serviceId: ConnectedAccountServiceKey; selection: ConnectedServiceResolvedGroupSelection }>;
    admittedProfile?: Readonly<{ serviceId: ConnectedAccountServiceKey; profile: Awaited<ReturnType<typeof readQualifiedSpawnProfile>> }>;
    preparedProfile?: Readonly<{ serviceId: ConnectedAccountServiceKey; profile: PreparedSpawnProfile }>;
    teamGroupMember?: Awaited<ReturnType<TeamGroupMemberAdmission>>;
  }>;

  const resolveSelection = async (
    selection: (typeof params.selections)[number],
  ): Promise<ResolvedSelectionOutcome> => {
    const qualifiedService = parseQualifiedPluginContributionKey(selection.serviceId);
    if (!qualifiedService) {
      throw new ConnectedServiceSpawnAuthGroupAuthorityError({
        kind: 'resolution_unavailable',
        serviceId: selection.serviceId,
        groupId: selection.kind === 'group' ? selection.groupId : '',
      });
    }

    if (selection.kind === 'profile') {
      const profile = await readQualifiedSpawnProfile({
        serviceId: selection.serviceId, profileId: selection.profileId, api: qualifiedAccountApi,
      });
      assertQualifiedPurposeCredentialCompatibility({ snapshot: params.qualifiedPurposeBindingSnapshot, profile });
      if (!isQualifiedConnectedAccountProfileActiveV4(profile, params.nowMs)) {
        throw new ConnectedServiceCredentialResolutionError(selection, 'present_but_unusable');
      }
      return {
        credentialBinding: {
          serviceId: selection.serviceId,
          profileId: selection.profileId,
          credentialRevision: profile.credentialRevision,
        },
        admittedProfile: { serviceId: selection.serviceId, profile },
      };
    }

    if (selection.kind === 'team_resource') {
      // Direct material is opened by the launch-scoped purpose owner. It must
      // never be translated into, or fetched through, the recipient's owned
      // Account/Pool inventory.
      return {};
    }

    const group = await qualifiedAccountApi.readGroup({
      service: qualifiedService,
      groupId: selection.groupId,
      ...(params.signal ? { signal: params.signal } : {}),
    });
    params.signal?.throwIfAborted();
    if (
      !group
      || group.ref.service.pluginId !== qualifiedService.pluginId
      || group.ref.service.localId !== qualifiedService.localId
      || group.ref.groupId !== selection.groupId
    ) {
      throw new ConnectedServiceSpawnAuthGroupAuthorityError({
        kind: group ? 'resolution_failed' : 'group_missing',
        serviceId: selection.serviceId,
        groupId: selection.groupId,
      });
    }
    if (group.members.length === 0) {
      throw new ConnectedServiceSpawnNoEligibleMemberError([], selection.serviceId);
    }
    const teamMember = params.admitTeamGroupMember && readActiveTeamCredentialGroupMember(group);
    if (teamMember && 'teamCredential' in teamMember) {
      const state = buildQualifiedConnectedAccountAuthGroupSwitchState({
        group, profiles: [], includeBorrowedForSelectionRead: true,
      });
      // The Home selected this Team source. Evaluate eligibility before asking
      // the Team to deliver it, even when the pool uses manual ordering.
      const selected = selectConnectedServiceAuthGroupCandidate({
        ...state,
        policy: state.policy.strategy === 'manual' ? { ...state.policy, strategy: 'priority' } : state.policy,
        modelId: params.modelId,
        providerLimitId: params.modelId,
        nowMs: params.nowMs,
        allowCurrentProfileRetry: true,
      });
      if (!selected.decisionTrace.orderedEligibleCandidates.some(candidate => candidate.profileId === state.activeProfileId)) {
        const activeExclusion = selected.excluded.find(member => member.profileId === state.activeProfileId);
        if (selected.reason === 'no_eligible_members') {
          if (activeExclusion?.reason === 'plan_unavailable' && params.modelId
            && resolveConnectedServiceAuthGroupModelEligibilityBlocker({
              state: state.activeProfileId ? state.memberStatesByProfileId.get(state.activeProfileId) : null,
              modelId: params.modelId,
              nowMs: params.nowMs,
            })) {
            throw new ConnectedServiceSpawnModelUnavailableError(params.modelId);
          }
          throw new ConnectedServiceSpawnNoEligibleMemberError(
            selected.excluded, selection.serviceId, resolveEarliestRetryAtMs(selected.excluded),
          );
        }
        throw new ConnectedServiceSpawnAuthGroupAuthorityError({
          kind: 'resolution_unavailable', serviceId: selection.serviceId, groupId: selection.groupId,
        });
      }
      const admittedTeamMember = await params.admitTeamGroupMember!({ resource: teamMember.teamCredential, service: qualifiedService });
      params.signal?.throwIfAborted();
      return { teamGroupMember: admittedTeamMember };
    }
    const listedAccounts = await qualifiedAccountApi.listAccounts({
      service: qualifiedService,
      ...(params.signal ? { signal: params.signal } : {}),
    });
    params.signal?.throwIfAborted();
    if (
      listedAccounts.service.pluginId !== qualifiedService.pluginId
      || listedAccounts.service.localId !== qualifiedService.localId
    ) {
      throw new ConnectedServiceSpawnAuthGroupAuthorityError({
        kind: 'resolution_failed',
        serviceId: selection.serviceId,
        groupId: selection.groupId,
      });
    }
    const state = buildQualifiedConnectedAccountAuthGroupSwitchState({
      group,
      profiles: listedAccounts.accounts,
    });
    const profileStatusByProfileId = new Map<string, ConnectedServiceProfileProjection>(
      listedAccounts.accounts.map((profile) => [profile.ref.accountId, {
        status: profile.status,
        ...(profile.kind === undefined || profile.kind === null ? {} : { kind: profile.kind }),
        credentialRevision: profile.credentialRevision,
      }]),
    );

    const preparedCandidates = new Map<string, PreparedSpawnProfile>();
    const credentialRefreshService = params.credentialRefreshService;
    const selectedGroup = await observeCurrentConnectedServiceMaterializationPhase('group_selection', () => maybeSelectGroupActiveProfileForSpawn({
      agentId: params.agentId,
      ...(params.modelId ? { modelId: params.modelId } : {}),
      group,
      state,
      serviceId: selection.serviceId,
      groupId: selection.groupId,
      accountUsageStore: params.accountUsageStore,
      observeOnly: params.observeOnly,
      profileStatusByProfileId,
      nowMs: params.nowMs,
      ...(params.sessionId ? { sessionId: params.sessionId } : {}),
      authGroupSwitchCoordinator: params.authGroupSwitchCoordinator ?? null,
      predictiveSwitchGuard: params.predictiveSwitchGuard ?? null,
      ...(credentialRefreshService ? { prepareCandidateForSwitch: (async (candidate) => {
        candidate.signal?.throwIfAborted();
        const profile = listedAccounts.accounts.find(profile => profile.ref.accountId === candidate.profileId)
          ?? await readQualifiedSpawnProfile({ serviceId: selection.serviceId, profileId: candidate.profileId, api: qualifiedAccountApi });
        assertQualifiedPurposeCredentialCompatibility({ snapshot: params.qualifiedPurposeBindingSnapshot, profile });
        const result = await credentialRefreshService.refreshQualifiedConnectedAccountCredentialForSpawnPreflight({ profile });
        if (result.status !== 'ready') return { status: 'ineligible' as const, memberState: {
          credentialHealthStatus: result.status === 'reconnect_required' ? 'needs_reauth' as const : 'refresh_failed_retryable' as const,
        } };
        if (result.profile.kind !== profile.kind) {
          assertQualifiedPurposeCredentialCompatibility({ snapshot: params.qualifiedPurposeBindingSnapshot, profile: result.profile });
        }
        preparedCandidates.set(candidate.profileId, result.profile);
        return { status: 'ready' as const };
      }) satisfies NonNullable<PrepareSpawnGroupCandidate> } : {}),
    }));
    const activeProfileId = readProfileId(selectedGroup.activeProfileId);
    if (!activeProfileId) {
      throw new ConnectedServiceSpawnAuthGroupAuthorityError({
        kind: 'active_profile_missing',
        serviceId: selection.serviceId,
        groupId: selection.groupId,
      });
    }
    const activeProfile = preparedCandidates.get(activeProfileId) ?? listedAccounts.accounts.find((profile) => (
      profile.ref.accountId === activeProfileId
      && profile.ref.service.pluginId === qualifiedService.pluginId
      && profile.ref.service.localId === qualifiedService.localId
    ));
    if (!activeProfile || !isQualifiedConnectedAccountProfileActiveV4(activeProfile, params.nowMs)) {
      if (activeProfile?.status === 'needs_reauth') {
        throw new ConnectedServiceSpawnProfileActionRequiredError({
          serviceId: selection.serviceId,
          profileId: activeProfileId,
          status: activeProfile.status,
        });
      }
      throw new ConnectedServiceSpawnAuthGroupAuthorityError({
        kind: 'resolution_failed',
        serviceId: selection.serviceId,
        groupId: selection.groupId,
      });
    }
    let admittedProfile: ResolvedSelectionOutcome['admittedProfile'];
    if (params.observeOnly || selectedGroup.credentialRevision === activeProfile.credentialRevision) {
      // The canonical active-profile predicate above proves revisioned semantics.
      if (!preparedCandidates.has(activeProfileId)) {
        assertQualifiedPurposeCredentialCompatibility({ snapshot: params.qualifiedPurposeBindingSnapshot, profile: activeProfile });
      }
      admittedProfile = { serviceId: selection.serviceId, profile: activeProfile as Awaited<ReturnType<typeof readQualifiedSpawnProfile>> };
    }
    const preparedCandidate = preparedCandidates.get(activeProfileId);
    const preparedProfile = preparedCandidate && preparedCandidate.credentialRevision === (selectedGroup.credentialRevision ?? activeProfile.credentialRevision)
      ? { serviceId: selection.serviceId, profile: preparedCandidate }
      : undefined;
    return {
      credentialBinding: {
        serviceId: selection.serviceId,
        profileId: activeProfileId,
        credentialRevision:
          selectedGroup.credentialRevision ?? activeProfile.credentialRevision,
      },
      groupSelection: {
        serviceId: selection.serviceId,
        selection: {
          groupId: selection.groupId,
          activeProfileId,
          fallbackProfileId: selection.fallbackProfileId ?? activeProfileId,
          generation: selectedGroup.generation,
          policy: selectedGroup.policy,
          memberProfileIds: group.members.filter(isOwnedQualifiedConnectedAccountGroupMemberV4).map(member => member.connectedAccountId),
        },
      },
      ...(admittedProfile ? { admittedProfile } : {}),
      ...(preparedProfile ? { preparedProfile } : {}),
    };
  };

  // Resolve independent per-service selections concurrently while preserving deterministic
  // selection order for bindings and first-error precedence.
  const settledSelections = await Promise.allSettled(params.selections.map((selection) => resolveSelection(selection)));
  for (const settled of settledSelections) {
    if (settled.status === 'rejected') throw settled.reason;
    const outcome = settled.value;
    if (outcome.teamGroupMember !== undefined) teamGroupMember = outcome.teamGroupMember;
    if (outcome.admittedProfile) admittedProfiles.set(outcome.admittedProfile.serviceId, outcome.admittedProfile.profile);
    if (outcome.preparedProfile) preparedProfiles.set(outcome.preparedProfile.serviceId, outcome.preparedProfile.profile);
    if (outcome.credentialBinding) credentialBindings.push(outcome.credentialBinding);
    if (outcome.groupSelection) groupSelections.set(outcome.groupSelection.serviceId, outcome.groupSelection.selection);
  }

  return { credentialBindings, groupSelections, admittedProfiles, preparedProfiles, qualifiedAccountApi, teamGroupMember };
}

type ConnectedServiceResolvedGroupSelection = Readonly<{
  groupId: string;
  activeProfileId: string;
  fallbackProfileId: string;
  generation: number;
  policy: unknown;
  memberProfileIds: readonly string[];
}>;

async function maybeRecoverGroupAfterSpawnPreflightRefreshFailure(params: Readonly<{
  error: ConnectedServiceSpawnCredentialRefreshError;
  groupSelections: Map<ConnectedAccountServiceKey, ConnectedServiceResolvedGroupSelection>;
  credentialRevisionsByServiceId: Map<ConnectedAccountServiceKey, ConnectedServiceCredentialRevisionV1>;
  credentials: StoredCredentials;
  api: ApiClient;
  qualifiedAccountApi: ConnectedServiceQualifiedAuthGroupApi;
  sessionId?: string;
  authGroupSwitchCoordinator?: ConnectedServiceAuthGroupPreTurnSwitchCoordinator | null;
}>): Promise<boolean> {
  if (params.error.kind !== 'reconnect_required') return false;
  const serviceId = [...params.groupSelections.keys()].find((candidate) => (
    candidate === params.error.serviceId || resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(candidate)
      === params.error.serviceId
  ));
  if (!serviceId) return false;
  const group = params.groupSelections.get(serviceId);
  if (!group || group.activeProfileId !== params.error.profileId) return false;
  return applyCanonicalSpawnFailureSwitch({
    serviceId,
    observedProfileId: params.error.profileId,
    groupSelections: params.groupSelections,
    credentialRevisionsByServiceId: params.credentialRevisionsByServiceId,
    credentials: params.credentials,
    api: params.api,
    qualifiedAccountApi: params.qualifiedAccountApi,
    ...(params.sessionId ? { sessionId: params.sessionId } : {}),
    authGroupSwitchCoordinator: params.authGroupSwitchCoordinator ?? null,
  });
}

async function applyCanonicalSpawnFailureSwitch(params: Readonly<{
  serviceId: ConnectedAccountServiceKey;
  observedProfileId: string;
  groupSelections: Map<ConnectedAccountServiceKey, ConnectedServiceResolvedGroupSelection>;
  credentialRevisionsByServiceId: Map<ConnectedAccountServiceKey, ConnectedServiceCredentialRevisionV1>;
  credentials: StoredCredentials;
  api: ApiClient;
  qualifiedAccountApi: ConnectedServiceQualifiedAuthGroupApi;
  sessionId?: string;
  authGroupSwitchCoordinator: ConnectedServiceAuthGroupPreTurnSwitchCoordinator | null;
}>): Promise<boolean> {
  const group = params.groupSelections.get(params.serviceId);
  const switchAfterFailure = params.authGroupSwitchCoordinator?.switchAfterClassifiedFailure;
  if (!group || typeof switchAfterFailure !== 'function') return false;

  const result = await switchAfterFailure.call(params.authGroupSwitchCoordinator, {
    ...(params.sessionId ? { sessionId: params.sessionId } : {}),
    serviceId: params.serviceId,
    groupId: group.groupId,
    reason: 'refresh_failed',
    observedProfileId: params.observedProfileId,
  });
  if (!result) return false;
  const activeProfileId = readProfileId(result.activeProfileId);
  const generation = typeof result.generation === 'number' && Number.isFinite(result.generation)
    ? result.generation
    : group.generation;
  if (!activeProfileId || activeProfileId === params.observedProfileId) return false;

  const profile = await readQualifiedSpawnProfile({
    serviceId: params.serviceId,
    profileId: activeProfileId,
    api: params.qualifiedAccountApi,
  });
  const credentialRevision = profile.credentialRevision;
  params.credentialRevisionsByServiceId.set(
    params.serviceId,
    credentialRevision,
  );
  params.groupSelections.set(params.serviceId, {
    ...group,
    activeProfileId,
    generation,
  });
  return true;
}

/**
 * CS-FIX-2: the spawn-path materialization-failure health write must PROPAGATE the real failure
 * category from the diagnostic instead of fabricating `provider_403`/`needs_reauth` for every
 * blocking diagnostic. A non-auth blocking failure (e.g. a shared-state link/disk/manifest class)
 * would otherwise silently mis-latch the profile `needs_reauth` with a synthesized HTTP 403 that no
 * provider ever returned — the exact silent wrong-latch class that hides healthy accounts.
 *
 * This routes through the single canonical health-write owner
 * (`persistConnectedServiceCredentialHealthForMaterializationFailure`), which classifies the
 * diagnostic via the shared taxonomy and only latches `needs_reauth` for genuinely auth/permission
 * diagnostics; other blocking reasons keep their true category as a non-latching
 * `refresh_failed_retryable` status.
 */
export async function persistMaterializationFailureCredentialHealthForSpawn(params: Readonly<{
  api: ApiClient;
  serviceId: ConnectedServiceId;
  profileId: string;
  diagnostic: ConnectedServicesMaterializationDiagnostic;
  nowMs: number;
  qualifiedCredential?: Parameters<typeof persistConnectedServiceCredentialHealthForMaterializationFailure>[0]['qualifiedCredential'];
  onCredentialHealthChanged?: Parameters<typeof persistConnectedServiceCredentialHealthForMaterializationFailure>[0]['onCredentialHealthChanged'];
}>): Promise<void> {
  await persistConnectedServiceCredentialHealthForMaterializationFailure({
    onCredentialHealthChanged: params.onCredentialHealthChanged,
    binding: { serviceId: params.serviceId, profileId: params.profileId },
    diagnostic: params.diagnostic,
    now: params.nowMs,
    ...(params.qualifiedCredential ? { qualifiedCredential: params.qualifiedCredential } : {}),
  });
}

async function maybeRecoverGroupAfterSpawnMaterializationFailure(params: Readonly<{
  onCredentialHealthChanged?: Parameters<typeof persistConnectedServiceCredentialHealthForMaterializationFailure>[0]['onCredentialHealthChanged'];
  error: ConnectedServiceMaterializationBlockedError;
  groupSelections: Map<ConnectedAccountServiceKey, ConnectedServiceResolvedGroupSelection>;
  credentialRevisionsByServiceId: Map<ConnectedAccountServiceKey, ConnectedServiceCredentialRevisionV1>;
  credentials: StoredCredentials;
  api: ApiClient;
  qualifiedAccountApi: ConnectedServiceQualifiedAuthGroupApi;
  sessionId?: string;
  authGroupSwitchCoordinator?: ConnectedServiceAuthGroupPreTurnSwitchCoordinator | null;
  nowMs: number;
}>): Promise<boolean> {
  const diagnostic = params.error.diagnostics.find((candidate) => (
    candidate.serviceId
      ? params.groupSelections.has(candidate.serviceId)
      : false
  ));
  if (!diagnostic?.serviceId) return false;

  const serviceId = diagnostic.serviceId;
  const group = params.groupSelections.get(serviceId);
  if (!group) return false;
  const legacyServiceId =
    resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(
      serviceId,
    );
  if (legacyServiceId) {
    const profile = await readQualifiedSpawnProfile({
      serviceId, profileId: group.activeProfileId, api: params.qualifiedAccountApi,
    });
    // Do not attach an older launch failure to a replacement credential.
    if (profile.credentialRevision === params.credentialRevisionsByServiceId.get(serviceId)) {
      await persistMaterializationFailureCredentialHealthForSpawn({
        onCredentialHealthChanged: params.onCredentialHealthChanged,
        api: params.api,
        serviceId: legacyServiceId,
        profileId: group.activeProfileId,
        diagnostic,
        nowMs: params.nowMs,
        qualifiedCredential: {
          token: params.credentials.token,
          ref: profile.ref,
          expectedCredentialRevision: profile.credentialRevision,
          expectedConfigurationRevision: profile.configurationRevision,
          previousStatus: profile.status,
          previousReason: profile.statusReason,
        },
      });
    }
  }

  return applyCanonicalSpawnFailureSwitch({
    serviceId,
    observedProfileId: group.activeProfileId,
    groupSelections: params.groupSelections,
    credentialRevisionsByServiceId: params.credentialRevisionsByServiceId,
    credentials: params.credentials,
    api: params.api,
    qualifiedAccountApi: params.qualifiedAccountApi,
    ...(params.sessionId ? { sessionId: params.sessionId } : {}),
    authGroupSwitchCoordinator: params.authGroupSwitchCoordinator ?? null,
  });
}

function buildCurrentSpawnCredentialBindings(params: Readonly<{
  selections: ReadonlyArray<ConnectedServiceBindingSelection>;
  groupSelections: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceResolvedGroupSelection>;
  credentialRevisionsByServiceId: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceCredentialRevisionV1>;
}>): ReadonlyArray<{
  serviceId: ConnectedAccountServiceKey;
  profileId: string;
  credentialRevision?: ConnectedServiceCredentialRevisionV1;
}> {
  return params.selections.flatMap((selection) => {
    if (selection.kind === 'team_resource') return [];
    if (selection.kind === 'profile') {
      const credentialRevision = params.credentialRevisionsByServiceId.get(
        selection.serviceId,
      );
      return [{
        serviceId: selection.serviceId,
        profileId: selection.profileId,
        ...(credentialRevision ? { credentialRevision } : {}),
      }];
    }
    const group = params.groupSelections.get(selection.serviceId);
    const profileId = group?.activeProfileId ?? selection.fallbackProfileId;
    if (!profileId) {
      throw new Error(`Connected-service group ${selection.groupId} has no resolved active profile`);
    }
    const credentialRevision = params.credentialRevisionsByServiceId.get(selection.serviceId);
    return [{
      serviceId: selection.serviceId,
      profileId,
      ...(credentialRevision ? { credentialRevision } : {}),
    }];
  });
}

function buildSelectionsByServiceIdForSpawn(params: Readonly<{
  selections: ReadonlyArray<ConnectedServiceBindingSelection>;
  credentialRevisionsByServiceId: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceCredentialRevisionV1>;
  groupSelections: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceResolvedGroupSelection>;
}>): ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceResolvedSelection> {
  const selectionsByServiceId = new Map<ConnectedAccountServiceKey, ConnectedServiceResolvedSelection>();

  for (const selection of params.selections) {
    if (selection.kind === 'profile') {
      const credentialRevision = params.credentialRevisionsByServiceId.get(
        selection.serviceId,
      );
      selectionsByServiceId.set(selection.serviceId, {
        kind: 'profile',
        serviceId: selection.serviceId,
        profileId: selection.profileId,
        ...(credentialRevision ? { credentialRevision } : {}),
      });
      continue;
    }
    if (selection.kind === 'team_resource') continue;
    const group = params.groupSelections.get(selection.serviceId);
    if (!group) continue;
    const credentialRevision = params.credentialRevisionsByServiceId.get(selection.serviceId);
    selectionsByServiceId.set(selection.serviceId, {
      kind: 'group',
      serviceId: selection.serviceId,
      groupId: group.groupId,
      activeProfileId: group.activeProfileId,
      fallbackProfileId: group.fallbackProfileId,
      generation: group.generation,
      ...(credentialRevision ? { credentialRevision } : {}),
      policy: group.policy,
    });
  }

  return selectionsByServiceId;
}

function assertRequestAuthCredentialRevisions(input: Readonly<{
  purposeBindings: readonly QualifiedConnectedAccountPurposeBindingV1[];
  credentialRevisionsByServiceId: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceCredentialRevisionV1>;
}>): void {
  for (const binding of input.purposeBindings) {
    const service = binding.target.kind === 'account'
      ? binding.target.account.service
      : binding.target.service;
    const serviceId = buildQualifiedPluginContributionKey(service);
    if (!input.credentialRevisionsByServiceId.get(serviceId)) {
      throw new ConnectedServiceRequestAuthCredentialRevisionRequiredError(
        serviceId,
      );
    }
  }
}

function buildCanonicalConnectedServicesBindingsForSpawn(params: Readonly<{
  selections: ReadonlyArray<ConnectedServiceBindingSelection>;
  groupSelections: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceResolvedGroupSelection>;
}>): ConnectedServicesBindingsV2 {
  const bindingsByServiceId: ConnectedServicesBindingsV2['bindingsByServiceId'] = {};

  for (const selection of params.selections) {
    if (selection.kind === 'profile') {
      bindingsByServiceId[selection.serviceId] = {
        source: 'connected',
        selection: 'profile',
        profileId: selection.profileId,
      };
      continue;
    }
    if (selection.kind === 'team_resource') {
      bindingsByServiceId[selection.serviceId] = selection.deliveryMode === 'direct'
        ? {
            source: 'team_resource',
            resourceId: selection.resourceId,
            deliveryMode: 'direct',
            disclosedMember: selection.disclosedMember,
          }
        : {
            source: 'team_resource',
            resourceId: selection.resourceId,
            deliveryMode: 'brokered',
          };
      continue;
    }
    const group = params.groupSelections.get(selection.serviceId);
    if (!group) continue;
    bindingsByServiceId[selection.serviceId] = {
      source: 'connected',
      selection: 'group',
      groupId: group.groupId,
    };
  }

  return {
    v: 2,
    bindingsByServiceId,
  };
}

function resolveSpawnMaterializationAttemptLimit(
  groupSelections: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceResolvedGroupSelection>,
): number {
  const groupMemberAttemptCount = [...groupSelections.values()]
    .reduce((total, group) => total + Math.max(1, group.memberProfileIds.length), 0);
  return Math.max(2, groupMemberAttemptCount + 1);
}

async function materializeAndVerifyConnectedServiceAuthForSpawn(params: Readonly<{
  agentLaunchTarget?: Parameters<typeof materializeConnectedServicesForSpawn>[0]['agentLaunchTarget'];
  signal?: AbortSignal;
  retainCleanup?: (cleanup: () => Promise<void>) => Promise<() => void>;
  agentId: CatalogAgentId;
  materializationKey: string;
  requesterWorkAttributionV1?: Parameters<typeof materializeConnectedServicesForSpawn>[0]['requesterWorkAttributionV1'];
  probePurpose?: 'probe';
  activeServerDir: string;
  baseDir: string;
  sessionDirectory: string | null;
  recordsByServiceId: ReadonlyMap<ConnectedServiceId, ConnectedServiceCredentialRecordV1>;
  selectionsByServiceId: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceResolvedSelection>;
  connectedAccountMaterializationAuthority: ConnectedServicesMaterializationAuthority;
  qualifiedPurposeBindingSnapshot?: AgentSpawnQualifiedPurposeBindingSnapshot | null;
  exactPurposeBindingSubjectId?: string;
  accountSettings: AccountSettings | Readonly<Record<string, unknown>> | null;
  processEnv: NodeJS.ProcessEnv;
  allowNativeAccountState?: boolean;
  accountPluginSettingsSource?: AgentPluginAccountSettingsSource;
  connectedAccountsOwner?: Parameters<typeof materializeConnectedServicesForSpawn>[0]['connectedAccountsOwner'];
  isAccountRuntimeCurrent?: () => Promise<boolean>;
  vendorResumeId: string | null;
  resumeReachabilityRequired: boolean;
  candidatePersistedSessionFile?: string | null;
  runtimeDescriptorV1?: RuntimeDescriptorV1;
}>): Promise<ConnectedServicesMaterialization | null> {
  params.signal?.throwIfAborted();
  const materialized = await materializeConnectedServicesForSpawn({
    agentLaunchTarget: params.agentLaunchTarget,
    signal: params.signal,
    retainCleanup: params.retainCleanup,
    agentId: params.agentId,
    materializationKey: params.materializationKey,
    requesterWorkAttributionV1: params.requesterWorkAttributionV1,
    probePurpose: params.probePurpose,
    activeServerDir: params.activeServerDir,
    baseDir: params.baseDir,
    sessionDirectory: params.sessionDirectory,
    recordsByServiceId: params.recordsByServiceId,
    selectionsByServiceId: params.selectionsByServiceId,
    connectedAccountMaterializationAuthority:
      params.connectedAccountMaterializationAuthority,
    qualifiedPurposeBindingSnapshot:
      params.qualifiedPurposeBindingSnapshot ?? null,
    ...(params.exactPurposeBindingSubjectId
      ? { exactPurposeBindingSubjectId: params.exactPurposeBindingSubjectId }
      : {}),
    accountSettings: params.accountSettings,
    processEnv: params.processEnv,
    allowNativeAccountState: params.allowNativeAccountState,
    accountPluginSettingsSource: params.accountPluginSettingsSource,
    connectedAccountsOwner: params.connectedAccountsOwner,
    isAccountRuntimeCurrent: params.isAccountRuntimeCurrent,
    runtimeDescriptorV1: params.runtimeDescriptorV1,
    vendorResumeId: params.vendorResumeId,
    candidatePersistedSessionFile: params.candidatePersistedSessionFile,
  });

  if (!materialized) return null;

  try {
    await assertSpawnResumeReachable({
      agentId: params.agentId,
      materializedEnv: resolveNativeAgentLaunchEnvironment({
        processEnv: params.processEnv,
        environmentVariables: materialized.env,
        // A guest's own Session is looked up as it will start: without the owner's values.
        unsetEnvironmentVariables: [...materialized.unsetEnvKeys ?? [], ...params.allowNativeAccountState === false
          ? readWithheldHostEnvironmentNames({ processEnv: params.processEnv, launchEnvironment: materialized.env }) : []],
      }).values,
      vendorResumeId: params.vendorResumeId,
      cwd: params.sessionDirectory,
      signal: params.signal,
      candidatePersistedSessionFile: params.candidatePersistedSessionFile,
      // The materializer owns whether authentication relocated native Session storage.
      resumeReachabilityRequired: params.resumeReachabilityRequired && materialized.targetMaterializedRoot !== null,
      ...(params.runtimeDescriptorV1 ? { runtimeDescriptorV1: params.runtimeDescriptorV1 } : {}),
    });
  } catch (error) {
    // Surface a materialized-root cleanup failure without losing the causal
    // spawn-auth failure that triggered it.
    await Promise.resolve(materialized.cleanupOnFailure?.()).catch(
      (cleanupError: unknown) => {
        throw new AggregateError(
          [error, cleanupError],
          'Connected-service spawn auth and materialized-root cleanup failed',
        );
      },
    );
    throw error;
  }
  return materialized;
}

type SpawnAuthInput = Readonly<{
  agentLaunchTarget?: Parameters<typeof materializeConnectedServicesForSpawn>[0]['agentLaunchTarget'];
  signal?: AbortSignal;
  retainCleanup?: (cleanup: () => Promise<void>) => Promise<() => void>;
  agentId: CatalogAgentId;
  modelId?: string;
  connectedServicesBindingsRaw: unknown;
  materializationKey: string;
  requesterWorkAttributionV1?: Parameters<typeof materializeConnectedServicesForSpawn>[0]['requesterWorkAttributionV1'];
  probePurpose?: 'probe';
  activeServerDir: string;
  baseDir: string;
  sessionDirectory?: string | null;
  credentials: StoredCredentials;
  api: ApiClient;
  allowGroupBindingProfileFallback?: boolean;
  accountUsageStore?: AccountUsageStoreForAuthGroupSwitchState | null;
  qualifiedConnectedAccountApi?: ConnectedServiceQualifiedAuthGroupApi;
  nowMs?: () => number;
  sessionId?: string;
  authGroupSwitchCoordinator?: ConnectedServiceAuthGroupPreTurnSwitchCoordinator | null;
  predictiveSwitchGuard?: ConnectedServicePredictiveSwitchGuard | null;
  accountSettings?: AccountSettings | Readonly<Record<string, unknown>> | null;
  processEnv?: NodeJS.ProcessEnv;
  allowNativeAccountState?: boolean;
  accountPluginSettingsSource?: AgentPluginAccountSettingsSource;
  connectedAccountsOwner?: Parameters<typeof materializeConnectedServicesForSpawn>[0]['connectedAccountsOwner'];
  isAccountRuntimeCurrent?: () => Promise<boolean>;
  credentialRefreshService?: ConnectedServiceSpawnCredentialRefreshService | null;
  /**
   * The vendor `--resume` reference the spawned process will resume from. Required for the §2
   * post-materialization reachability re-verify; null/absent means this is a fresh (non-resume)
   * spawn and the gate is skipped.
   */
  vendorResumeId?: string | null;
  /**
   * Whether shared-state continuity was requested for this spawn. When true (and a `vendorResumeId`
   * is present), the reachability gate runs against the REAL materialized target before the vendor
   * launches; when false the spawn is not continuity-gated (e.g. isolated state).
   */
  resumeReachabilityRequired?: boolean;
  /**
   * Host-owned current resume evidence. The strict spawn gate deliberately
   * proves the materialized target instead of exposing this path to the Agent.
   */
  candidatePersistedSessionFile?: string | null;
  runtimeDescriptorV1?: RuntimeDescriptorV1;
  resolveQualifiedPurposeBindingSnapshot?: (
    bindings: ConnectedServicesBindingsV2,
  ) => AgentSpawnQualifiedPurposeBindingSnapshot | null;
  activateQualifiedPurposeBindings?: (
    snapshot: AgentSpawnQualifiedPurposeBindingSnapshot,
    selectionsByServiceId: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceResolvedSelection>,
  ) => Readonly<{
    subjectId: string;
    dispose(): void | Promise<void>;
  }> | Promise<Readonly<{ subjectId: string; dispose(): void | Promise<void> }>>;
}>;

type SpawnAuthAdmissionInput = Pick<SpawnAuthInput,
  'signal' | 'agentId' | 'modelId' | 'connectedServicesBindingsRaw' | 'materializationKey' |
  'credentials' | 'api' | 'accountUsageStore' | 'qualifiedConnectedAccountApi' | 'nowMs' |
  'sessionId' | 'authGroupSwitchCoordinator' | 'predictiveSwitchGuard' | 'credentialRefreshService' |
  'resolveQualifiedPurposeBindingSnapshot'
> & Readonly<{ admitTeamGroupMember?: TeamGroupMemberAdmission }>;

export type ConnectedServiceSpawnAdmission = NonNullable<Awaited<ReturnType<typeof admitConnectedServiceAuthForSpawn>>>;

type SpawnAuthObservationInput = Omit<SpawnAuthAdmissionInput, 'api' | 'materializationKey' | 'authGroupSwitchCoordinator' |
  'predictiveSwitchGuard' | 'credentialRefreshService'>;

/** Prove the observable part of the same binding admission without opening credentials or switching the pool. */
export async function observeConnectedServiceAuthForSpawn(params: SpawnAuthObservationInput): Promise<boolean> {
  return await resolveConnectedServiceSpawnBindings({ ...params, observeOnly: true }) !== null;
}

async function resolveConnectedServiceSpawnBindings(params: Omit<SpawnAuthAdmissionInput, 'api' | 'materializationKey'> & Readonly<{
  observeOnly?: true;
}>) {
  params.signal?.throwIfAborted();
  const admittedBindings = ConnectedServicesBindingsIngressSchema.parse(params.connectedServicesBindingsRaw);
  const authoredSelections = parseConnectedServiceBindingSelections(admittedBindings);
  if (authoredSelections.length === 0) return null;
  // Declared purposes authorize selection before any Account credential lookup.
  const authoredPurposeSnapshot = admittedBindings
    ? params.resolveQualifiedPurposeBindingSnapshot?.(admittedBindings) ?? null : null;
  assertQualifiedPurposeAuthorityForSelections({
    selections: authoredSelections,
    snapshot: authoredPurposeSnapshot,
  });
  const nowMs = (params.nowMs ?? (() => Date.now()))();
  const resolvedBindings = await resolveCredentialBindings({
    agentId: params.agentId,
    qualifiedPurposeBindingSnapshot: authoredPurposeSnapshot,
    signal: params.signal,
    admitTeamGroupMember: params.admitTeamGroupMember,
    ...(params.modelId ? { modelId: params.modelId } : {}),
    observeOnly: params.observeOnly,
    credentials: params.credentials,
    selections: authoredSelections,
    accountUsageStore: params.accountUsageStore ?? null,
    ...(params.qualifiedConnectedAccountApi
      ? { qualifiedConnectedAccountApi: params.qualifiedConnectedAccountApi }
      : {}),
    nowMs,
    ...(params.sessionId ? { sessionId: params.sessionId } : {}),
    authGroupSwitchCoordinator: params.authGroupSwitchCoordinator ?? null,
    predictiveSwitchGuard: params.predictiveSwitchGuard ?? null,
    credentialRefreshService: params.credentialRefreshService,
  });

  const borrowed = resolvedBindings.teamGroupMember;
  const selections = borrowed ? authoredSelections.map(selection =>
    selection.serviceId === borrowed.selection.serviceId ? borrowed.selection : selection) : authoredSelections;
  const qualifiedPurposeBindingSnapshot = borrowed ? borrowed.purposes : authoredPurposeSnapshot;
  assertQualifiedPurposeAuthorityForSelections({ selections, snapshot: qualifiedPurposeBindingSnapshot });
  return { selections, qualifiedPurposeBindingSnapshot, resolvedBindings };
}

export async function admitConnectedServiceAuthForSpawn(params: SpawnAuthAdmissionInput) {
  const observed = await observeConnectedServiceMaterializationPhase(params, 'credential_binding_resolution',
    () => resolveConnectedServiceSpawnBindings(params));
  if (!observed) return null;
  const { selections, resolvedBindings, qualifiedPurposeBindingSnapshot } = observed;

  const credentialRevisionsByServiceId = new Map<
    ConnectedAccountServiceKey,
    ConnectedServiceCredentialRevisionV1
  >(resolvedBindings.credentialBindings.flatMap((binding) => (
    binding.credentialRevision
      ? [[binding.serviceId, binding.credentialRevision] as const]
      : []
  )));
  const groupSelections = new Map(resolvedBindings.groupSelections);
  const maxPreflightAttempts = resolveSpawnMaterializationAttemptLimit(groupSelections);
  for (let attempt = 0; attempt < maxPreflightAttempts; attempt += 1) {
    const credentialBindings = buildCurrentSpawnCredentialBindings({
      selections,
      groupSelections,
      credentialRevisionsByServiceId,
    });
    try {
      const settledPreflights = await Promise.allSettled(credentialBindings.map(async (binding) => {
        const service = parseQualifiedPluginContributionKey(binding.serviceId);
        const phaseContext = {
          agentId: params.agentId, materializationKey: params.materializationKey,
          ...(service ? { service } : {}),
        };
        // Binding resolution already read and admitted this exact profile/revision.
        // Refresh returns the resulting profile from its own settlement.
        // A changed credential or recovery attempt requires its own observation.
        const preparedProfile = attempt === 0 ? resolvedBindings.preparedProfiles.get(binding.serviceId) : undefined;
        const admittedProfile = attempt === 0 ? resolvedBindings.admittedProfiles.get(binding.serviceId) : undefined;
        const profile = preparedProfile ?? admittedProfile
          ?? await observeConnectedServiceMaterializationPhase(phaseContext, 'credential_read',
            () => readQualifiedSpawnProfile({ ...binding, api: resolvedBindings.qualifiedAccountApi }));
        if (!preparedProfile && !admittedProfile) {
          assertQualifiedPurposeCredentialCompatibility({ snapshot: qualifiedPurposeBindingSnapshot, profile });
        }
        let current = profile;
        const credentialRefreshService = params.credentialRefreshService;
        if (credentialRefreshService && !preparedProfile) {
          const result = await observeConnectedServiceMaterializationPhase(phaseContext, 'credential_refresh',
            () => credentialRefreshService.refreshQualifiedConnectedAccountCredentialForSpawnPreflight({ profile }));
          if (result.status !== 'ready') {
            throw new ConnectedServiceSpawnCredentialRefreshError({
              kind: result.status === 'reconnect_required' ? 'reconnect_required' : 'transient_refresh_failed',
              serviceId: binding.serviceId, profileId: binding.profileId,
              ...(result.reason ? { reason: result.reason } : {}),
              ...(result.reconnectCause ? { reconnectCause: result.reconnectCause } : {}),
            });
          }
          current = result.profile;
          if (current.kind !== profile.kind) {
            assertQualifiedPurposeCredentialCompatibility({ snapshot: qualifiedPurposeBindingSnapshot, profile: current });
          }
        }
        if (!isQualifiedConnectedAccountProfileActiveV4(current, (params.nowMs ?? Date.now)())) {
          throw new ConnectedServiceSpawnCredentialRefreshError({ kind: 'transient_refresh_failed', serviceId: binding.serviceId, profileId: binding.profileId });
        }
        return { serviceId: binding.serviceId, credentialRevision: current.credentialRevision } as const;
      }));
      let firstFailure: { reason: unknown } | null = null;
      for (const settled of settledPreflights) {
        if (settled.status === 'fulfilled') {
          credentialRevisionsByServiceId.set(settled.value.serviceId, settled.value.credentialRevision);
        } else if (firstFailure === null) {
          firstFailure = { reason: settled.reason };
        }
      }
      if (firstFailure !== null) throw firstFailure.reason;
      break;
    } catch (error) {
      if (!(error instanceof ConnectedServiceSpawnCredentialRefreshError)) throw error;
      if (attempt >= maxPreflightAttempts - 1) throw error;
      const recovered = await maybeRecoverGroupAfterSpawnPreflightRefreshFailure({
        error,
        groupSelections,
        credentialRevisionsByServiceId,
        credentials: params.credentials,
        api: params.api,
        qualifiedAccountApi: resolvedBindings.qualifiedAccountApi,
        ...(params.sessionId ? { sessionId: params.sessionId } : {}),
        authGroupSwitchCoordinator: params.authGroupSwitchCoordinator ?? null,
      });
      if (!recovered) throw error;
    }
  }
  return {
    selections,
    groupSelections,
    credentialRevisionsByServiceId,
    qualifiedPurposeBindingSnapshot,
    credentialBindings: buildCurrentSpawnCredentialBindings({ selections, groupSelections, credentialRevisionsByServiceId }),
  };
}

export function serializeAdmittedConnectedServiceSelections(
  admitted: ConnectedServiceSpawnAdmission,
): string | null {
  return serializeConnectedServiceChildSelections(
    buildSelectionsByServiceIdForSpawn({
      selections: admitted.selections,
      credentialRevisionsByServiceId: admitted.credentialRevisionsByServiceId,
      groupSelections: admitted.groupSelections,
    }),
  );
}

/**
 * A Restricted Session's picked connected accounts arrive as its own grants, each
 * carrying the credential revision it was read at. Admission is the purpose
 * authority check alone: no Account is listed or read, and no Pool is resolved.
 */
function admitGrantedConnectedServiceAuthForSpawn(params: Pick<SpawnAuthInput,
  'connectedServicesBindingsRaw' | 'resolveQualifiedPurposeBindingSnapshot'> & Readonly<{
  grantedCredentialRevisionsByServiceId: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceCredentialRevisionV1>;
}>): ConnectedServiceSpawnAdmission | null {
  const admittedBindings = ConnectedServicesBindingsIngressSchema.parse(params.connectedServicesBindingsRaw);
  const selections = parseConnectedServiceBindingSelections(admittedBindings);
  if (selections.length === 0) return null;
  const qualifiedPurposeBindingSnapshot = admittedBindings
    ? params.resolveQualifiedPurposeBindingSnapshot?.(admittedBindings) ?? null : null;
  assertQualifiedPurposeAuthorityForSelections({ selections, snapshot: qualifiedPurposeBindingSnapshot });
  const groupSelections = new Map<ConnectedAccountServiceKey, ConnectedServiceResolvedGroupSelection>();
  const credentialRevisionsByServiceId = new Map(params.grantedCredentialRevisionsByServiceId);
  return {
    selections,
    groupSelections,
    credentialRevisionsByServiceId,
    qualifiedPurposeBindingSnapshot,
    credentialBindings: buildCurrentSpawnCredentialBindings({ selections, groupSelections, credentialRevisionsByServiceId }),
  };
}

export async function resolveConnectedServiceAuthForSpawn(params: SpawnAuthInput & Readonly<{
  admittedAuth?: ConnectedServiceSpawnAdmission;
  retainAdmittedAccount?: boolean;
  /** The Session's own granted credential revisions; set only together with the grant-backed `connectedAccountsOwner`. */
  grantedCredentialRevisionsByServiceId?: ReadonlyMap<ConnectedAccountServiceKey, ConnectedServiceCredentialRevisionV1>;
}>): Promise<Readonly<{
  env: Record<string, string>;
  /** Secret values this launch's Connected Account materializations injected or wrote. */
  secretValues?: ConnectedServicesMaterialization['secretValues'];
  modelContextWindows?: ConnectedServicesMaterialization['modelContextWindows'];
  producedConnectedAccountPurposes?: ConnectedServicesMaterialization['producedConnectedAccountPurposes'];
  agentLaunchMaterials?: ConnectedServicesMaterialization['agentLaunchMaterials'];
  unsetEnvKeys?: readonly string[];
  sessionConnectedAccounts?: ConnectedServicesMaterialization['sessionConnectedAccounts'];
  cleanupOnFailure: (() => void | Promise<void>) | null;
  cleanupOnExit: (() => void | Promise<void>) | null;
  connectedServicesBindings: ConnectedServicesBindingsV2;
  targetMaterializedRoot?: string | null;
  requestAuthMaterializedRoot?: string | null;
  materializedStateObservationBinding?: ConnectedServiceMaterializedStateObservationBinding;
  diagnostics?: readonly ConnectedServicesMaterializationDiagnostic[];
  requestAuthPurposeBindings?: readonly QualifiedConnectedAccountPurposeBindingV1[];
  qualifiedPurposeBindingSnapshot: AgentSpawnQualifiedPurposeBindingSnapshot | null;
  materializationPurposeLease?: Readonly<{
    subjectId: string;
    dispose(): void | Promise<void>;
  }>;
}> | null> {
  params.signal?.throwIfAborted();
  const granted = params.grantedCredentialRevisionsByServiceId;
  const admitted = params.admittedAuth ?? (granted
    ? admitGrantedConnectedServiceAuthForSpawn({ ...params, grantedCredentialRevisionsByServiceId: granted })
    : await admitConnectedServiceAuthForSpawn(params));
  if (!admitted) return null;
  const { selections, qualifiedPurposeBindingSnapshot } = admitted;
  const groupSelections = new Map(admitted.groupSelections);
  const credentialRevisionsByServiceId = new Map(admitted.credentialRevisionsByServiceId);
  const qualifiedAccountApi = createSpawnBindingAccountApi({
    token: params.credentials.token,
    api: params.qualifiedConnectedAccountApi,
  });
  const recordsByServiceId = new Map<ConnectedServiceId, ConnectedServiceCredentialRecordV1>();
  const maxMaterializationAttempts = resolveSpawnMaterializationAttemptLimit(groupSelections);
  for (let attempt = 0; attempt < maxMaterializationAttempts; attempt += 1) {
    const selectionsByServiceId = buildSelectionsByServiceIdForSpawn({
      selections,
      credentialRevisionsByServiceId,
      groupSelections,
    });
    const connectedServicesBindings = buildCanonicalConnectedServicesBindingsForSpawn({
      selections,
      groupSelections,
    });
    const requestAuthPurposeBindings = resolveQualifiedRequestAuthPurposeBindingsFromSnapshot(
      qualifiedPurposeBindingSnapshot,
    );
    assertRequestAuthCredentialRevisions({
      purposeBindings: requestAuthPurposeBindings,
      credentialRevisionsByServiceId,
    });

    const materializationPurposeLease = qualifiedPurposeBindingSnapshot
      ? await observeConnectedServiceMaterializationPhase(params, 'purpose_activation', async () => await params.activateQualifiedPurposeBindings?.(
          qualifiedPurposeBindingSnapshot,
          selectionsByServiceId,
        ) ?? null)
      : null;
    let retainMaterializationPurposeLease = false;
    try {
      if (materializationPurposeLease && params.retainCleanup) {
        await params.retainCleanup(async () => { await materializationPurposeLease.dispose(); });
      }
      params.signal?.throwIfAborted();
      const materialized = await materializeAndVerifyConnectedServiceAuthForSpawn({
        candidatePersistedSessionFile: params.candidatePersistedSessionFile,
        agentLaunchTarget: params.agentLaunchTarget,
        signal: params.signal,
        retainCleanup: params.retainCleanup,
        agentId: params.agentId,
        materializationKey: params.materializationKey,
        requesterWorkAttributionV1: params.requesterWorkAttributionV1,
        probePurpose: params.probePurpose,
        activeServerDir: params.activeServerDir,
        baseDir: params.baseDir,
        sessionDirectory: params.sessionDirectory ?? null,
        recordsByServiceId,
        selectionsByServiceId,
        connectedAccountMaterializationAuthority: {
          kind: 'qualified',
          purposeBindings:
            qualifiedPurposeBindingSnapshot?.bindings
            ?? Object.freeze([]),
          requestAuthPurposeBindings,
        },
        qualifiedPurposeBindingSnapshot,
        ...(materializationPurposeLease
          ? {
              exactPurposeBindingSubjectId:
                materializationPurposeLease.subjectId,
            }
          : {}),
        accountSettings: params.accountSettings ?? null,
        processEnv: params.processEnv ?? process.env,
        allowNativeAccountState: params.allowNativeAccountState,
        accountPluginSettingsSource: params.accountPluginSettingsSource,
        connectedAccountsOwner: params.connectedAccountsOwner,
        isAccountRuntimeCurrent: params.isAccountRuntimeCurrent,
        vendorResumeId: params.vendorResumeId ?? null,
        resumeReachabilityRequired: params.resumeReachabilityRequired ?? false,
        ...(params.runtimeDescriptorV1 ? { runtimeDescriptorV1: params.runtimeDescriptorV1 } : {}),
      });
      if (materialized === null) return null;
      retainMaterializationPurposeLease = materializationPurposeLease !== null;
      return {
        ...materialized,
        connectedServicesBindings,
        requestAuthPurposeBindings,
        qualifiedPurposeBindingSnapshot,
        ...(materializationPurposeLease
          ? { materializationPurposeLease }
          : {}),
      };
    } catch (error) {
      if (!(error instanceof ConnectedServiceMaterializationBlockedError)) throw error;
      if (params.retainAdmittedAccount || attempt >= maxMaterializationAttempts - 1) throw error;
      const recovered = await maybeRecoverGroupAfterSpawnMaterializationFailure({
        onCredentialHealthChanged: event => params.credentialRefreshService?.publishCredentialHealthTransition?.(event),
        error,
        groupSelections,
        credentialRevisionsByServiceId,
        credentials: params.credentials,
        api: params.api,
        qualifiedAccountApi,
        ...(params.sessionId ? { sessionId: params.sessionId } : {}),
        authGroupSwitchCoordinator: params.authGroupSwitchCoordinator ?? null,
        nowMs: (params.nowMs ?? Date.now)(),
      });
      if (!recovered) throw error;
    } finally {
      if (!retainMaterializationPurposeLease) {
        await materializationPurposeLease?.dispose();
      }
    }
  }

  return null;
}

/**
 * The §2 hard post-materialization re-verify gate. Runs ONLY for a resume-continuity spawn — i.e.
 * shared-state continuity was requested AND a vendor resume reference is present. Proves the target
 * the vendor will actually read (from the REAL materialized env) via the central reachability
 * dispatcher; on a genuine miss it fails closed with a concrete structured reason BEFORE the vendor
 * launches, instead of letting the spawned process crash resuming a missing file.
 *
 * A fresh (no-resume) spawn and an isolated (no continuity) spawn are not gated. Per D8 the
 * cross-machine fallback is preserved by the provider probe itself (a stale absolute hint degrades to
 * the id+cwd native search), so this gate only fires when state is genuinely unreachable.
 *
 */
async function assertSpawnResumeReachable(params: Readonly<{
  agentId: CatalogAgentId;
  materializedEnv: Readonly<Record<string, string>>;
  vendorResumeId: string | null;
  cwd: string | null;
  signal?: AbortSignal;
  resumeReachabilityRequired: boolean;
  candidatePersistedSessionFile?: string | null;
  runtimeDescriptorV1?: RuntimeDescriptorV1;
}>): Promise<void> {
  if (!params.resumeReachabilityRequired) return;
  const vendorResumeId = readNonBlankOpaqueIdentifier(params.vendorResumeId) ?? '';
  // No vendor resume reference => this is a fresh (non-resume) spawn; the continuity gate does not
  // apply (see the `vendorResumeId` param contract). A fresh spawn is never gated.
  if (!vendorResumeId) return;

  const stateSharing = await getConnectedServiceStateSharingDescriptor(params.agentId);
  // Credential-only launches leave native Session storage with the Agent runtime.
  // File proof applies to a relocated native home, not the request-auth directory.
  if (stateSharing?.authIsolation.mode === 'process_env' && !stateSharing.nativeHome) return;

  const reachability = await verifySpawnResumeReachability({
    agentId: params.agentId,
    vendorResumeId,
    materializedEnv: params.materializedEnv,
    cwd: params.cwd,
    signal: params.signal,
    candidatePersistedSessionFile: params.candidatePersistedSessionFile,
    ...(params.runtimeDescriptorV1 ? { runtimeDescriptorV1: params.runtimeDescriptorV1 } : {}),
  });
  if (reachability.ok) return;

  throw new ConnectedServiceSpawnResumeUnreachableError({
    agentId: params.agentId,
    vendorResumeId,
    cwd: typeof params.cwd === 'string' ? params.cwd.trim() : '',
    targetMaterializedRoot: resolveConnectedServiceTargetMaterializedRoot({
      agentId: params.agentId,
      targetMaterializedEnv: params.materializedEnv,
    }),
    reason: reachability.reason,
    conversationGone: reachability.proof === 'conversation_gone',
  });
}
