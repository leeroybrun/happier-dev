import { CustodySchema, WorkspaceSyncManagedTargetCustodySchema, readRequesterCredentialCustodyRecord,
  type RequesterSessionCredentialBinding, type RequesterCredentialCustodyBinding, type ManagedWorkspaceSyncCredentialCustodyBinding,
  requesterSessionReviewKeyDirectory,
  requesterSessionCredentialPath, requesterSessionCredentialDirectory, isPublishedRequesterSessionCredentialFileName,
  readRequesterSessionCredentialFileSessionId,
  type WorkspaceSyncSourceStandingAdmission } from './requesterSessionCustody';
import type { ReadonlyTrackedSessionMap } from '@/daemon/sessions/sessionTrackingKey';
export { REQUESTER_SESSION_CREDENTIAL_FILE_ENV, REQUESTER_SESSION_ID_ENV, type RequesterSessionCredentialBinding, requesterSessionCredentialPath, readRequesterSessionCredentialsForChild } from './requesterSessionCustody';
import { readRequesterHomeWithinActionLifetime, recordRequesterCurrentnessRefusal, rethrowRequesterHomeReadFailure,
  type RequesterSessionCustodyRefusalCode } from './requesterCurrentness';
import { admitCliReportedAccountMode } from '@/api/client/accountModeAdmission';
import { admitOwnMachineAccount, attachOwnMachineAccountKeys, holdsCurrentAccountKeys, type OwnMachineRequestEvidence } from './ownMachineAccountKeys';
import { createOwnMachineAccountKeysFailure } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';

import { basename, dirname, join } from 'node:path';
import { readdir, rm } from 'node:fs/promises';
import { AsyncLocalStorage } from 'node:async_hooks';
import { isDeepStrictEqual } from 'node:util';
import { readProvenSessionRequesterRequestV1, type ProvenRequesterRequestV1, openSessionRequesterBootstrapRpcRequestV1, type ExternalActionRequesterInvocationV1, type RequesterActionChoicesV1, type SessionRequesterBootstrapV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { withInstallationXWing } from '@/daemon/externalActions/openInstalledControllerCodec';
import { decodeBase64 } from '@happier-dev/protocol/crypto/base64';
import type { SessionPendingRequesterBootstrapV1 } from '@happier-dev/protocol/sessions/messages/sessionPendingMachineAdmissionV1';
import type { ManagedWorkspaceRefV2 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import type { WorkspaceSyncRequestRowsV1 } from '@happier-dev/protocol/workspaces/workspaceSyncRequestRowsV1';
import { deriveWorkspaceSyncRelationshipId } from '@happier-dev/protocol/workspaces/workspaceSyncAdmissionV1';
import { readSessionAccessProjectionRoleV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { configuration } from '@/configuration';
import { encodeRequesterCustodyCredentials, bindHeldWorkflowRun, bindRequesterSessionCredentialScope, decodeStoredCredentials, preserveStoredCredentialsHostContext, readAccountE2eeCustody, readStoredCredentialsForServerId, sameStoredCredentials, withoutHistoricalAccountKeys, type StoredCredentials } from '@/persistence';
import { fetchAccountProfile } from '@/api/accountProfile';
import { fetchAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentness';
import { acquireRequesterAccountEncryptionCurrentness, readRequesterAccountEncryptionCurrentness, waitForObservation,
  isRequesterAccountEncryptionCurrentnessObserved, sameRequesterAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentnessObservation';
import { normalizeServerHttpBaseUrl, resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import { fetchSessionById, type RawSessionRecord } from '@/session/transport/http/sessionsHttp';
import { ensureSessionMachineAccessKeyBinding } from '@/api/session/ensureSessionMachineAccessKeyBinding';
import type { SessionOwnerMetadataEnvelopeV1, SessionOwnerMetadataV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { SessionCreationCorrespondenceV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { readPrivateOwnerFile, writePrivateOwnerFile, replacePrivateBearerFile, removePrivateBearerFile } from '../privateBearerFile';
import { RequesterWorkAttributionV1Schema, isCustodianMachineAdmission, type RequesterWorkAttributionV1 } from '../lifecycle/requesterWorkAttribution';
import type { RpcHandlerContext } from '@/api/rpc/types';
import { bootstrapAccountSettingsContext, type AccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import type { ApiClient } from '@/api/api';
import type { ExecuteSpawnSessionRequestParams } from '../startup/executeSpawnSessionRequest';
import type { startDaemonConnectedServiceRuntime } from '../startup/startDaemonRuntimeBootstrap';
import type { ActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { createInvocationSavedSecretOperationContextV1, type SavedSecretOperationContextV1, type RequesterLaunchCatalogRevisions } from "@/settings/secrets/savedSecretOperationContext";
import { createRequesterApprovalProfilePublication } from '@/settings/profiles/hydrateProfileCatalog';
import { createRequesterAccountSettingsPublication } from '@/settings/accountSettings/requesterAccountSettingsPublication';
import { subscribeProtectedSessionLiveSettings, type ProtectedSessionLiveSettings } from '@/agent/runtime/lifecycle/sessionHostRequesterSettings';
import { createWithheldRequesterAccountSettings, readRequesterActionChoices, rememberRequesterActionChoices, subscribeRequesterActionChoices } from '@/settings/accountSettings/withheldRequesterAccountSettings';
import type { ConnectedServiceQualifiedAuthGroupApi } from '../connectedServices/resolveConnectedServiceAuthForSpawn';
import type { QualifiedConnectedAccountEstablishedRuntimeOwner } from '../connectedServices/qualifiedConnectedAccountEstablishedRuntimeOwner';
import type { RequesterAccountActionAuthorizationInput } from './requesterAccountActionProjection';
import type { RequesterAccountActionContext } from './requesterAccountActionContext';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { createActionExecuteFailureError, readUnexpectedActionErrorDiagnosticV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readPublishedMachineRow } from '@/api/machine/readPublishedMachineRow';
import { readMachineRpcAdmissionCurrentOrThrow } from '@/api/machine/machineRpcAuthorization';
import { listProtectedLocalStateDirectory } from '@/utils/fs/protectedLocalState';
import { logger } from '@/utils/logger';
import { resolveServerProfileHomeIdentityId } from '@/server/serverProfiles';
import { performance } from 'node:perf_hooks';
import { PluginError } from '@happier-dev/plugin-sdk/errors';

import type { TrackedSession } from '../types';
import { releaseUnretainedRequesterSessionRuntimeContext } from './requesterSessionRuntimeContextLifetime';
import { resolveRequesterSessionRuntimeDirectories } from './requesterSessionRuntimeDirectories';
import { resolveConnectedServicesMaterializationBaseDir } from '../connectedServices/materialize/resolveConnectedServicesMaterializationBaseDir';
import { normalizeMaterializationKeyForPath } from '../connectedServices/materialize/normalizeMaterializationKeyForPath';
import { isContainedMaterializedHomeDirectory } from '../connectedServices/materialize/cleanup/ConnectedServiceMaterializedHomeCleanupScheduler';
export { releaseUnretainedRequesterSessionRuntimeContext } from './requesterSessionRuntimeContextLifetime';
import { readHostAccountExecutionIdentity, type AdmittedSessionOwnerRead } from '@/daemon/agentIsolation/agentIsolationAccountCustody';
import { resolveMachineAgentExecutionPlacementV1 } from '@happier-dev/protocol/machines/agentIsolationV1';
import { isHostAgentIsolationPolicyUnread, selectHostRequesterExecutionIdentity, type HostAgentIsolationLaunchContext,
  type HostAgentIsolationLaunchSnapshot, type HostRequesterExecutionIdentity } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { readSettledMachineIsolationPolicy } from '@/daemon/agentIsolation/sessionPreparation';

/** The existing custody owner distinguishes absent private birth from an
 * unreadable/historical source. Current Account ownership never rewrites birth. */
export async function resolveRequesterSessionExecutionIdentityForHost(input: Readonly<{
  happyHomeDir: string; serverId: string; serverHttpBaseUrl: string; sessionId: string; machineId: string;
  hostHomeServerIdentityId: string | null; sessionCustodianAccountId?: string | null;
  credentials: StoredCredentials; attribution?: RequesterWorkAttributionV1;
  runtimeContext: RequesterSessionRuntimeContext | null | undefined;
  admittedSessionOwnerRead?: AdmittedSessionOwnerRead;
  isCurrent(): boolean | Promise<boolean>; signal?: AbortSignal;
}>): Promise<HostRequesterExecutionIdentity> {
  const unavailable = (): HostRequesterExecutionIdentity => ({ kind: 'unknown', reason: 'session_requester_unavailable' });
  input.signal?.throwIfAborted();
  try {
    if (!input.hostHomeServerIdentityId || !await input.isCurrent()) return unavailable();
    const runtime = input.runtimeContext;
    if (runtime) {
      const birth = runtime.bootstrap;
      if (birth.getBoundSessionId() !== input.sessionId || input.attribution && !isDeepStrictEqual(input.attribution, birth.attribution)
        || !await runtime.isCurrent(input.signal) || !await input.isCurrent()) return unavailable();
      return selectHostRequesterExecutionIdentity({ sessionRequester: birth.attribution,
        sessionRequesterHomeServerIdentityId: birth.homeServerIdentityId,
        hostHomeServerIdentityId: input.hostHomeServerIdentityId, sessionCustodianAccountId: input.sessionCustodianAccountId });
    }
    if ('requesterSessionCredentialScope' in input.credentials) return unavailable();
    const identity = await readHostAccountExecutionIdentity({ credentials: input.credentials, catalogCredentials: input.credentials,
      kind: 'agent', machineId: input.machineId, hostHomeServerIdentityId: input.hostHomeServerIdentityId,
      serverHttpBaseUrl: input.serverHttpBaseUrl,
      exactSession: { sessionId: input.sessionId, serverId: input.serverId, happyHomeDir: input.happyHomeDir,
        admittedOwnerRead: input.admittedSessionOwnerRead },
      isCurrent: input.isCurrent, signal: input.signal });
    if (identity.kind !== 'isolated' || identity.separationRequired) return unavailable();
    // A public owner launch can retain the original Machine attribution without
    // a private requester birth. It must match the independently qualified
    // physical owner and exact Session; attribution alone never grants custody.
    if (input.attribution && !isDeepStrictEqual(input.attribution, {
      ...identity.requester, serverId: input.serverId,
    })) return unavailable();
    return identity;
  } catch (error) { input.signal?.throwIfAborted(); rethrowRequesterHomeReadFailure(error); return unavailable(); }
}
import { timeWebLatencyPhase } from "../externalActions/webLatencyTrace";

/** Existing requester projection owner; private Account ports stay on the admitted authorization carrier. */
export async function projectRequesterAccountActionAuthorization(
  input: RequesterAccountActionAuthorizationInput,
): Promise<ExternalActionExecutionAuthorizationV1 | null> {
  const projection = await import('./requesterAccountActionProjection');
  return await projection.projectRequesterAccountActionAuthorization(input);
}
import type { DaemonSessionMutationCustody } from '../connectedServices/usageLimitRecovery/createDaemonUsageLimitRecoveryMutationCustody';
import type { ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore } from '../connectedServices/accountGroups/quotas/ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore';
import type { StablePluginConnectedAccountsOwner } from '@/plugins/runtime/invocation/services/connectedAccounts';
import type { DaemonConnectedAccountPurposeBindingRuntime } from '../connectedServices/purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime';
import type { ProviderAccountUsagePersistenceScheduler } from '../connectedServices/accountUsage/persistence';
import type { createProviderAccountUsageStore } from '../connectedServices/accountUsage/store';
import type { ConnectedServiceRuntimeRegistry } from '../connectedServices/runtimeRegistry/registry';

/** Exact live Session Account ports; owned by ordinary daemon Session lifecycle, never serialized. */
export type RequesterSessionRuntimeContext = Readonly<{
  bootstrap: AdmittedRequesterSessionBootstrap;
  /** One observation of admission, custody and retirement; signal cancels, never selects retry policy. */
  isCurrent(signal?: AbortSignal): Promise<boolean>;
  api: ApiClient;
  sessionFollowRuleCache: ReturnType<typeof import('@/agent/runtime/session/follow/accountSessionFollowRuleCache').createAccountSessionFollowRuleCache>;
  sessionFollowRunRoutes: ReturnType<typeof import('@/agent/runtime/session/follow/accountRunFollowRoutes').createAccountRunFollowRoutes>;
  /** The incumbent daemon observer binds the exact destination's source wake. */
  bindSessionFollowSourceReconciliation(reconcile: (sourceSessionId: string | null) => Promise<void>, signal: AbortSignal): void;
  readAccountSettingsSnapshot(): ActiveAccountSettingsSnapshot;
  readAccountLaunchProfiles(): Promise<Awaited<ReturnType<typeof import('@/settings/profiles/readProfilesFromAccountSettings').readAccountLaunchProfiles>>>;
  subscribeAccountSettingsSnapshot: SavedSecretOperationContextV1['subscribeAccountSettings'];
  qualifiedConnectedAccountApi: ConnectedServiceQualifiedAuthGroupApi;
  qualifiedConnectedAccountEstablishedRuntimeOwner: QualifiedConnectedAccountEstablishedRuntimeOwner;
  connectedAccountsOwner: StablePluginConnectedAccountsOwner;
  invokeConnectedAccountNativeModels?: import('@/providers/modelManagement/connectedAccountModelObservation').InvokeConnectedAccountNativeModels;
  readSessionPurposeBindingSnapshot: import('../connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner').ConnectedAccountPurposeBindingOwner['readSessionPurposeBindingSnapshot'];
  createManagedProviderAccountAuthority(operationAuthority: import('@/plugins/runtime/providerBindings/runtimeTypes').ManagedProviderInvocationAccountAuthority['operationAuthority']): import('@/plugins/runtime/providerBindings/runtimeTypes').ManagedProviderInvocationAccountAuthority;
  resolveCurrentRequestAuthBinding: DaemonConnectedAccountPurposeBindingRuntime['resolveCurrentRequestAuthBinding'];
  materializeRequestAuthBearer: DaemonConnectedAccountPurposeBindingRuntime['materializeRequestAuthBearer'];
  resolveCurrentSessionPurposeBindingSnapshot: DaemonConnectedAccountPurposeBindingRuntime['resolveCurrentSessionPurposeBindingSnapshot'];
  daemonSessionMutationCustody: DaemonSessionMutationCustody;
  refreshAccountSettings(minSettingsVersion?: number, signal?: AbortSignal): Promise<boolean>;
  activeServerDir: string;
  connectedServicesMaterializationBaseDir: string;
  connectedServiceRuntimeQuotaSnapshots: ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore;
  providerAccountUsagePersistence: ProviderAccountUsagePersistenceScheduler;
  providerAccountUsageStore: ReturnType<typeof createProviderAccountUsageStore>;
  connectedServiceRuntimeRegistry: ReturnType<ConnectedServiceRuntimeRegistry['scopeToRequester']>;
  authGroupSwitchCoordinator?: Parameters<typeof startDaemonConnectedServiceRuntime>[0]['connectedServiceAuthGroupPreTurnSwitchCoordinator'] | null;
  dispose(): Promise<void>;
}> & Pick<ExecuteSpawnSessionRequestParams,
  'connectedServiceRefreshCoordinator' | 'connectedServiceQuotasCoordinator'
  | 'predictiveSwitchGuard' | 'resolveManagedPurposeBindingIntent' | 'resolveManagedPurposeBindingIntentSelection'
  | 'activateSessionPurposeBindings' | 'activatePurposeBindings'>;

/** Protected bearer custody can report a refusal; it grants no executable authority. */
export type RequesterSessionRecoveryRefusal = Readonly<{
  sessionId: string; attribution: RequesterWorkAttributionV1; credentials: StoredCredentials; serverHttpBaseUrl: string;
  signal?: AbortSignal;
}>;

/** Returns only a context whose currentness was read by this resolution; consumers do not re-read it. */
export type ResolveRequesterSessionRuntimeContext = (
  sessionId: string, attribution?: RequesterWorkAttributionV1, signal?: AbortSignal,
  onPreparationRefused?: (refusal: RequesterSessionRecoveryRefusal) => Promise<void>,
  pendingBootstrap?: RequesterPendingSessionBootstrapRecovery,
  observeAuthorizedSessionSnapshot?: ObserveAuthorizedRequesterSessionSnapshot,
) => Promise<RequesterSessionRuntimeContext | null>;

/** The exact owner Session row authorized for this resolution. */
export type AuthorizedRequesterSessionSnapshot = Readonly<{
  session: RawSessionRecord;
  accountEncryptionMode: AdmittedRequesterSessionBootstrap['accountEncryptionMode'];
}>;
export type ObserveAuthorizedRequesterSessionSnapshot = (snapshot: AuthorizedRequesterSessionSnapshot) => void;

function readRequesterOwnedSessionRow(session: RawSessionRecord | null, sessionId: string): RawSessionRecord | null {
  return session?.id === sessionId && readSessionAccessProjectionRoleV1(session) === 'owner' ? session : null;
}

/** The admitted Pending row lends its existing sealed box until protected local custody exists. */
export type RequesterPendingSessionBootstrapRecovery = Readonly<{
  descriptor: SessionPendingRequesterBootstrapV1;
  consume(): Promise<void>;
}>;

async function consumeRequesterPendingBootstrap(bootstrap: AdmittedRequesterSessionBootstrap,
  pendingBootstrap?: RequesterPendingSessionBootstrapRecovery): Promise<void> {
  if (!pendingBootstrap) return;
  const target = pendingBootstrap.descriptor.target;
  const attribution = bootstrap.attribution;
  if (target.sessionId !== bootstrap.getBoundSessionId() || target.homeId !== bootstrap.homeServerIdentityId
    || target.accountId !== attribution.accountId || target.machineId !== attribution.machineId
    || target.installationId !== attribution.installationId) return;
  try { await pendingBootstrap.consume(); }
  catch { logger.warn('[DAEMON RUN] Pending requester bootstrap consumption unconfirmed; local custody retained', { sessionId: target.sessionId }); }
}

type RequesterInstallationAttribution = Omit<RequesterWorkAttributionV1, 'accountId'>;

function readRequesterInstallationMismatch(retained: RequesterInstallationAttribution, admitted: RequesterInstallationAttribution):
  RequesterSessionCustodyRefusalCode | undefined {
  if (retained.serverId !== admitted.serverId) return 'requester_session_custody_server_profile_mismatch';
  if (retained.machineId !== admitted.machineId) return 'requester_session_custody_machine_mismatch';
  if (retained.installationId !== admitted.installationId) return 'requester_session_custody_installation_mismatch';
  return undefined;
}

function readRequesterAttributionMismatch(retained: RequesterWorkAttributionV1, admitted: RequesterWorkAttributionV1):
  RequesterSessionCustodyRefusalCode | undefined {
  return retained.accountId !== admitted.accountId ? 'requester_session_custody_account_mismatch'
    : readRequesterInstallationMismatch(retained, admitted);
}

/** The daemon's one tracked/recovered requester selection and publication owner. */
export function createRequesterSessionRuntimeContextResolver(input: Readonly<{
  trackedSessions: ReadonlyTrackedSessionMap;
  getCreateRuntime(): ((bootstrap: AdmittedRequesterSessionBootstrap, signal?: AbortSignal) => Promise<RequesterSessionRuntimeContext | null>) | null;
  /**
   * Settles once `getCreateRuntime` can answer (the daemon finished starting) or the daemon
   * stops. Until then a missing factory means "not yet", not "no custody": a Session the
   * daemon must recover while starting (a host update hands its Sessions over then) waits.
   */
  whenRuntimeCreatable?(signal?: AbortSignal): Promise<void>;
  onRecoveryRefused?: (refusal: RequesterSessionRecoveryRefusal) => Promise<void>;
  recoverBootstrap(input: Readonly<{ sessionId: string; attribution?: RequesterWorkAttributionV1; tracked: boolean; signal?: AbortSignal;
    onRecoveryRefused?: (refusal: RequesterSessionRecoveryRefusal) => Promise<void>;
    pendingBootstrap?: RequesterPendingSessionBootstrapRecovery;
    observeAuthorizedSessionSnapshot?: ObserveAuthorizedRequesterSessionSnapshot }>): Promise<AdmittedRequesterSessionBootstrap | null>;
}>): ResolveRequesterSessionRuntimeContext {
  const trackedSessionsByKey = input.trackedSessions;
  const resolve = async (runnerMayEnd: boolean, ...request: Parameters<ResolveRequesterSessionRuntimeContext>): Promise<RequesterSessionRuntimeContext | null> => {
    const [sessionId, attribution, signal, onPreparationRefused, pendingBootstrap, observeAuthorizedSessionSnapshot] = request;
    if (signal?.aborted) return null;
    // Exited runners no longer lend requester authority. Inactive operations
    // still recover their own temporary context through the same custody path.
    const tracked = [...trackedSessionsByKey.values()].find(candidate => candidate.happySessionId === sessionId
      && candidate.reportMarkerCustody?.retiring !== true);
    const context = tracked?.requesterSessionRuntimeContext;
    const readCreateRuntime = async () => {
      if (!input.getCreateRuntime() && input.whenRuntimeCreatable && !signal?.aborted) await input.whenRuntimeCreatable(signal);
      return signal?.aborted ? null : input.getCreateRuntime();
    };
    if (!context && !await readCreateRuntime()) {
      if (!signal?.aborted) recordRequesterCurrentnessRefusal('requester_session_custody_runtime_unavailable');
      return null;
    }
    let stamp = tracked?.requesterWorkAttributionV1 ?? tracked?.spawnOptions?.requesterWorkAttributionV1
      ?? context?.bootstrap.attribution ?? attribution;
    if (stamp && attribution && !isDeepStrictEqual(stamp, attribution)) {
      recordRequesterCurrentnessRefusal(readRequesterAttributionMismatch(stamp, attribution) ?? 'requester_session_custody_binding_mismatch');
      return null;
    }
    const onRecoveryRefused = onPreparationRefused ?? input.onRecoveryRefused;
    const observed: { snapshot?: AuthorizedRequesterSessionSnapshot } | undefined = observeAuthorizedSessionSnapshot ? {} : undefined;
    const recoverBootstrap = () => input.recoverBootstrap({ sessionId, ...(stamp ? { attribution: stamp } : {}), tracked: tracked !== undefined,
      ...(signal ? { signal } : {}),
      ...(pendingBootstrap ? { pendingBootstrap } : {}),
      ...(observed ? {
        observeAuthorizedSessionSnapshot: snapshot => { observed.snapshot = snapshot; },
      } : {}),
      ...(onRecoveryRefused ? { onRecoveryRefused } : {}) });
    const coldBootstrap = !context ? await recoverBootstrap() : null;
    stamp ??= coldBootstrap?.attribution;
    if (!stamp) return null;
    const stillTracked = () => tracked !== undefined && tracked.reportMarkerCustody?.retiring !== true
      && [...trackedSessionsByKey.values()].some(candidate => candidate === tracked && candidate.happySessionId === sessionId);
    // The runner picked above ended while this was being prepared: pick once more, now without it, for the same person.
    const withoutEndedRunner = async () => runnerMayEnd && tracked && !stillTracked() && !signal?.aborted
      ? await resolve(false, sessionId, stamp, signal, onPreparationRefused, pendingBootstrap, observeAuthorizedSessionSnapshot) : null;
    const stillOwnsTrackedContext = (expected: RequesterSessionRuntimeContext | undefined): boolean => {
      const currentStamp = tracked?.requesterWorkAttributionV1 ?? tracked?.spawnOptions?.requesterWorkAttributionV1;
      return stillTracked() && tracked?.requesterSessionRuntimeContext === expected
        && (!currentStamp || isDeepStrictEqual(currentStamp, stamp));
    };
    const useWarmContext = async (warm: RequesterSessionRuntimeContext) => {
      const { credentials, serverHttpBaseUrl, accountEncryptionMode } = warm.bootstrap;
      const session = observeAuthorizedSessionSnapshot ? readRequesterOwnedSessionRow(await fetchSessionById({
        reason: 'requester-binding', token: credentials.token, serverUrl: serverHttpBaseUrl, sessionId,
        ...(signal ? { signal } : {}),
      }), sessionId) : null;
      if (signal?.aborted || !stillOwnsTrackedContext(warm)) return await withoutEndedRunner();
      if (session) observeAuthorizedSessionSnapshot?.({ session, accountEncryptionMode });
      if (tracked) tracked.requesterWorkAttributionV1 = stamp;
      return warm;
    };
    if (context) {
      const mismatch = readRequesterAttributionMismatch(context.bootstrap.attribution, stamp);
      if (mismatch || context.bootstrap.getBoundSessionId() !== sessionId) {
        recordRequesterCurrentnessRefusal(mismatch ?? 'requester_session_custody_session_mismatch');
        return null;
      }
      if (await context.isCurrent(signal)) {
        return await useWarmContext(context);
      }
    }
    if (signal?.aborted) return null;
    const createRequesterRuntime = await readCreateRuntime();
    if (!createRequesterRuntime) {
      if (!signal?.aborted) recordRequesterCurrentnessRefusal('requester_session_custody_runtime_unavailable');
      return null;
    }
    const bootstrap = context ? await recoverBootstrap() : coldBootstrap;
    if (!bootstrap) return null;
    const recovered = await createRequesterRuntime(bootstrap, signal);
    if (!recovered) {
      if (!signal?.aborted) recordRequesterCurrentnessRefusal('requester_session_custody_runtime_unavailable');
      bootstrap.savedSecretOperationContext.withdrawCatalog();
      return null;
    }
    if (tracked) {
      // Another caller can publish custody while this candidate checks its Home binding.
      const recoveredCurrent = await recovered.isCurrent(signal);
      if (!stillTracked() || signal?.aborted) { await recovered.dispose(); return await withoutEndedRunner(); }
      const incumbent = tracked.requesterSessionRuntimeContext;
      if (incumbent && incumbent !== context) {
        await recovered.dispose();
        const incumbentStamp = incumbent.bootstrap.attribution;
        return incumbentStamp.serverId === stamp.serverId && incumbentStamp.accountId === stamp.accountId
          && incumbentStamp.machineId === stamp.machineId && incumbentStamp.installationId === stamp.installationId
          && incumbent.bootstrap.getBoundSessionId() === sessionId
          && await incumbent.isCurrent(signal) ? await useWarmContext(incumbent) : await withoutEndedRunner();
      }
      if (!recoveredCurrent || !stillOwnsTrackedContext(context)) {
        await recovered.dispose(); return await withoutEndedRunner();
      }
      tracked.requesterSessionRuntimeContext = recovered;
      tracked.requesterWorkAttributionV1 = stamp;
      if (context) await releaseUnretainedRequesterSessionRuntimeContext(context,
        [...trackedSessionsByKey.values()].map(candidate => candidate.requesterSessionRuntimeContext));
    }
    const snapshot = observed?.snapshot;
    if (snapshot && snapshot.session.id === sessionId && snapshot.accountEncryptionMode === recovered.bootstrap.accountEncryptionMode) {
      observeAuthorizedSessionSnapshot?.(snapshot);
    }
    return recovered;
  };
  return (...request) => resolve(true, ...request);
}

export type ReleaseRequesterSessionRuntimeContext = (context: RequesterSessionRuntimeContext) => Promise<void>;

/** Recovery can return a borrowed tracked runtime or a temporary operation owner. */
export type RequesterSessionRuntimeContextPorts =
  | Readonly<{
    resolveRequesterSessionRuntimeContext: ResolveRequesterSessionRuntimeContext;
    releaseRequesterSessionRuntimeContext: ReleaseRequesterSessionRuntimeContext;
  }>
  | Readonly<{
    resolveRequesterSessionRuntimeContext?: undefined;
    releaseRequesterSessionRuntimeContext?: undefined;
  }>;

/** Canonical Session Account assertion used by the daemon's captured operation context. */
export async function assertRequesterSessionAccountContextCurrent(input: Readonly<{
  expected: RequesterSessionRuntimeContext | null;
  signal?: AbortSignal;
  resolveCurrent(): Promise<RequesterSessionRuntimeContext | null>;
  readTrackedContext(): RequesterSessionRuntimeContext | null;
}>): Promise<void> {
  if (input.expected) {
    // Resolution already selected this Session's admitted requester. A cold
    // operation may retain it while resume publishes a separate runner context;
    // that publication does not retire the operation's Account authority.
    if (!await input.expected.isCurrent(input.signal)) {
      throw new Error('requester_session_not_current');
    }
    return;
  }
  const current = await input.resolveCurrent();
  if (!current) return;
  await releaseUnretainedRequesterSessionRuntimeContext(current, [input.readTrackedContext()]);
  throw new Error('requester_session_not_current');
}

export type OpenedBirthOwnerMetadata = Readonly<{
  accountEncryptionMode: 'plain' | 'e2ee';
  sharedMetadataCiphertext: string;
  sessionKeyEnvelope: string | null;
  ownerMetadata: SessionOwnerMetadataV1;
  ownerMetadataEnvelope: SessionOwnerMetadataEnvelopeV1;
}>;

/** Created by the receiving host after admission; never accepted from decrypted caller input. */
type RequesterSessionBirth = Readonly<{
  sessionCreatedByCaller: true;
  machineAccessBindingCommittedFor?: string;
  openedBirthMetadata?: OpenedBirthOwnerMetadata;
}>;

export type AdmittedRequesterSessionBootstrap = Readonly<{
  /** This installation holds no key to the requester's Settings; `accountSettingsContext` carries only the withheld policy. */
  settingsWithheld?: true;
  credentials: StoredCredentials;
  /** Host-verified Machine custodian identity; caller origin never grants native credentials. */
  allowNativeAccountCredentials: boolean;
  preparedSessionId?: string;
  attribution: RequesterWorkAttributionV1;
  /** Retained actual Home at birth; attribution.serverId remains the saved profile. */
  homeServerIdentityId?: string;
  serverHttpBaseUrl: string;
  /** The Account encryption mode admitted with this bootstrap; its currentness owner retires a change. */
  accountEncryptionMode: import('@happier-dev/protocol').AccountEncryptionCurrentnessResponse['mode'];
  accountSettingsContext: AccountSettingsContext;
  savedSecretOperationContext: SavedSecretOperationContextV1;
  readLaunchCatalogRevisions?(): RequesterLaunchCatalogRevisions;
  syncLaunchCatalogChanges?: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness>['syncLaunchCatalogChanges'];
  ensureAccountSettingsCurrent(signal?: AbortSignal): Promise<boolean>;
  refreshAccountSettings(minSettingsVersion?: number, signal?: AbortSignal): Promise<boolean>;
  subscribeAccountSettings: SavedSecretOperationContextV1['subscribeAccountSettings'];
  subscribeSessionFollowRules: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness>['subscribeSessionFollowRules'];
  readHomeSessionDefaults?: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness>['readHomeSessionDefaults'];
  subscribeConnectedAccounts: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness>['subscribeConnectedAccounts'];
  subscribeEncryptionCurrentness?: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness>['subscribeWitness'];
  subscribeLiveSessionSettings?(listener: (settings: ProtectedSessionLiveSettings | null) => void): () => void;
  hasCurrentConnectedAccountChangesObserver: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness>['hasCurrentConnectedAccountChangesObserver'];
  subscribeSessionFollowSources: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness>['subscribeSessionFollowSources'];
  /** Admitted custody, local Home and encryption identity; never a Machine re-admission. */
  isCurrent(signal?: AbortSignal): Promise<boolean>;
  /** Retires this bootstrap's observation when its ordinary runtime lifetime ends. */
  dispose(): Promise<void>;
  /** Present when a finite call lent this bootstrap: work that outlives the call holds it until it ends. */
  retain?(): () => Promise<void>;
  /** A dispatched hosted launch owns cleanup even if its cancelled caller returns first. */
  transferLaunchCleanup(): void;
  getBoundSessionId(): string | null;
  /** Installed by the ordinary daemon runtime owner, never by transported caller input. */
  bindRuntimeMachineAdmissionCurrentness(verify: (signal?: AbortSignal) => Promise<boolean>,
    isHomeIdentityCurrent?: () => boolean | Promise<boolean>): void;
  /** The Home's current answer through the bound runtime verifier; false while none is bound. */
  verifyRuntimeMachineAdmissionCurrent?(signal?: AbortSignal): Promise<boolean>;
  projectExternalActionAuthorization(authorization: ExternalActionExecutionAuthorizationV1,
    observedServerIdentityId: string, signal?: AbortSignal,
    invocation?: ExternalActionRequesterInvocationV1): Promise<ExternalActionExecutionAuthorizationV1 | null>;
  /** Host-local Action facet using the Session's admitted Account facts. */
  projectRetainedActionAccountContext(authorization: ExternalActionExecutionAuthorizationV1,
    observedServerIdentityId: string, signal?: AbortSignal, release?: () => Promise<void>): Promise<import('./requesterAccountActionContext').RequesterAccountActionContext | null>;
  /** `materializationKey` names the Session's Agent home, removed when the Session is deleted. */
  bindSession(sessionId: string, sessionCreationTag: string, materializationKey?: string,
    birth?: RequesterSessionBirth): Promise<Readonly<{ path: string; cleanup(): Promise<void> }> | null>;
  /** Existing-Session adoption retains the original immutable creation recipe. */
  bindExistingSession(sessionId: string, materializationKey?: string): Promise<Readonly<{ path: string; cleanup(): Promise<void> }> | null>;
}>;

export async function admitRequesterSessionBootstrap(input: Readonly<{
  bootstrap: SessionRequesterBootstrapV1;
  /** The opened request that carried the bootstrap, with its proof. */
  provenRequest: ProvenRequesterRequestV1;
  boundary: Readonly<{ serverId: string; serverHttpBaseUrl: string; happyHomeDir: string; installedCredentials?: StoredCredentials;
    getObservedServerIdentityId?(): string | null | Promise<string | null> }>;
  context: RpcHandlerContext;
  /** Custody saves return the result of preparation to the pending edit. */
  waitForHome?: false;
  /** Existing ordinary Session received by the host handoff ingress, never a creation recipe rewrite. */
  existingSessionId?: string;
}>): Promise<Readonly<{ admitted: AdmittedRequesterSessionBootstrap; cleanupOnFailure(): Promise<void> }> | null> {
  const admission = input.context.machineAdmission;
  const verify = input.context.verifyMachineAdmissionCurrent;
  const credentials = decodeStoredCredentials(input.bootstrap.credentials);
  if (!admission || !verify || !credentials || input.context.signal.aborted) return null;
  const signedHome = input.context.callerInputAuthorization?.binding.serverIdentityId;
  const homeServerIdentityId = input.boundary.getObservedServerIdentityId
    ? await input.boundary.getObservedServerIdentityId() : signedHome;
  if (signedHome && homeServerIdentityId !== signedHome) return null;
  const attribution = RequesterWorkAttributionV1Schema.parse({ serverId: input.boundary.serverId,
    accountId: admission.actorAccountId, machineId: admission.machineId, installationId: admission.installationId });
  const preparedSessionId = 'sessionId' in input.bootstrap ? input.bootstrap.sessionId : undefined;
  const prepare = () => prepareRequesterSessionBootstrap({ credentials, attribution, boundary: input.boundary,
    ownRequestEvidence: { kind: 'request', proven: input.provenRequest },
    ...(input.boundary.installedCredentials ? { readInstalledAccountCredentials: async () => input.boundary.installedCredentials ?? null } : {}),
    machineAdmission: admission, ...(homeServerIdentityId ? { homeServerIdentityId } : {}),
    verifyMachineAdmissionCurrent: verify, signal: input.context.signal,
    ...(input.existingSessionId ? { preparedSessionId: input.existingSessionId, boundSessionId: input.existingSessionId } : {}),
    ...(preparedSessionId ? { preparedSessionId } : {}) });
  return input.waitForHome === false ? await prepare() : await readRequesterHomeWithinActionLifetime(prepare, input.context.signal);
}

type RequesterSessionBootstrapInput = Readonly<{
  machineAdmission?: SavedSecretOperationContextV1['machineAdmission'] | null;
  credentials: StoredCredentials;
  attribution: RequesterWorkAttributionV1;
  admittedAccount?: RequesterAccountActionContext;
  homeServerIdentityId?: string;
  /** Incoming requests and private records supply evidence. Local callers carry an admission already made. */
  ownRequestEvidence: OwnMachineRequestEvidence | Readonly<{ kind: 'admitted' }>;
  /** This Machine's own stored sign-in; read from the boundary's Home when absent. */
  readInstalledAccountCredentials?: () => Promise<StoredCredentials | null>;
  boundary: Readonly<{ serverId: string; serverHttpBaseUrl: string; happyHomeDir: string;
    getObservedServerIdentityId?(): string | null | Promise<string | null> }>;
  verifyMachineAdmissionCurrent(signal?: AbortSignal): Promise<boolean>;
  signal?: AbortSignal;
  preparedSessionId?: string;
  boundSessionId?: string;
  /** The person's saved Off and Ask choices, as this Session's own record kept them. */
  actionChoices?: RequesterActionChoicesV1;
}>;

type PreparedRequesterSessionBootstrap = Readonly<{
  admitted: AdmittedRequesterSessionBootstrap;
  cleanupOnFailure(): Promise<void>;
}>;

/** Lends a prepared requester to one finite call. Work that outlives the call holds it until that work ends. */
export function lendRequesterSessionBootstrap(prepared: PreparedRequesterSessionBootstrap, onReleased?: () => Promise<void>,
): Readonly<{ bootstrap: AdmittedRequesterSessionBootstrap; release(): Promise<void> }> {
  let holds = 0;
  const retain = () => {
    holds++;
    let held = true;
    return async () => {
      if (!held) return;
      held = false;
      if (--holds > 0) return;
      try { await prepared.cleanupOnFailure(); } finally { await onReleased?.(); }
    };
  };
  return { bootstrap: Object.freeze({ ...prepared.admitted, retain }), release: retain() };
}

export async function prepareRequesterSessionBootstrap(input: RequesterSessionBootstrapInput): Promise<PreparedRequesterSessionBootstrap | null> {
  return await prepareRequesterSessionBootstrapForAccount(input);
}

// Custody recovery supplies the identity authenticated for these exact credentials and Home.
async function prepareRequesterSessionBootstrapForAccount(
  input: RequesterSessionBootstrapInput,
  authenticatedAccountId?: string,
): Promise<PreparedRequesterSessionBootstrap | null> {
  const { attribution, preparedSessionId } = input;
  // Session custody borrows the installed/parent credential. Its private
  // scope must not mutate that owner's identity, and an existing private
  // scope must remain binding on the borrowed copy.
  let credentials = Object.defineProperties({ ...input.credentials }, Object.getOwnPropertyDescriptors(input.credentials));
  const machineAdmission = input.machineAdmission ? Object.freeze({
    actorAccountId: input.machineAdmission.actorAccountId, custodianAccountId: input.machineAdmission.custodianAccountId,
    role: input.machineAdmission.role,
  }) : input.machineAdmission;
  const verify = input.verifyMachineAdmissionCurrent;
  let bound: Readonly<{ sessionId: string; sessionCreationTag?: string }> | null = input.boundSessionId
    ? { sessionId: input.boundSessionId } : null;
  let verifyRuntime = input.boundSessionId ? verify : null;
  let isRuntimeHomeIdentityCurrent: (() => boolean | Promise<boolean>) | undefined;
  let observation: ReturnType<typeof acquireRequesterAccountEncryptionCurrentness> | undefined;
  let admitted = false;
  let live = true;
  const lifetime = new AbortController();
  // A bound Session outlives its launch RPC, but never its bootstrap.
  const launchSignal = input.signal ? AbortSignal.any([lifetime.signal, input.signal]) : lifetime.signal;
  const currentnessSignal = () => bound ? lifetime.signal : launchSignal;
  const observationScope = { accountId: attribution.accountId, token: credentials.token,
    serverBaseUrl: input.boundary.serverHttpBaseUrl };
  try {
    // The receiving host supplies the held Home for a new birth. Retained
    // custody supplies its original Home explicitly; never replace it here.
    const homeServerIdentityId = input.homeServerIdentityId ?? (input.boundary.getObservedServerIdentityId
      ? await input.boundary.getObservedServerIdentityId()
      : input.boundSessionId ? undefined : await resolveServerProfileHomeIdentityId(input.boundary.serverId));
    input.signal?.throwIfAborted();
    if (input.boundary.getObservedServerIdentityId && !homeServerIdentityId) return null;
    const readAccountCurrentness = async (signal = currentnessSignal()) => await runWithServerHttpBaseUrl(input.boundary.serverHttpBaseUrl, async () => {
      if (!live || signal.aborted || !await verify(signal)) return null;
      const accountId = authenticatedAccountId
        ?? (await fetchAccountProfile({ token: credentials.token, projection: 'self', signal })).id;
      if (accountId !== attribution.accountId || !live || signal.aborted) return null;
      observation ??= acquireRequesterAccountEncryptionCurrentness(observationScope);
      const currentness = await observation.read(signal);
      return (currentness.mode === 'e2ee' || readAccountE2eeCustody(credentials) !== 'active')
        && live && !signal.aborted
        && observation.isCurrent(currentness) ? currentness : null;
    });
    // An immediate birth on the same receiver can start from the invocation's
    // authenticated snapshot. The Session still owns its observation lifetime.
    const account = input.admittedAccount;
    const binding = account?.authorization.binding;
    let admittedSettings: AccountSettingsContext | undefined;
    if (account?.accountSettingsContext && binding && !input.boundSessionId && account.credentials === input.credentials
      && binding.accountId === attribution.accountId && binding.machineId === attribution.machineId
      && binding.installationId === attribution.installationId && binding.serverIdentityId === homeServerIdentityId
      && input.boundary.serverId === attribution.serverId
      && account.authorization.requesterAccountProjection?.serverId === attribution.serverId
      && normalizeServerHttpBaseUrl(account.serverHttpBaseUrl) === normalizeServerHttpBaseUrl(input.boundary.serverHttpBaseUrl)
      && await verify(launchSignal) && await account.refreshAccountSettings(launchSignal)) {
      observation = acquireRequesterAccountEncryptionCurrentness(observationScope);
      const snapshot = account.savedSecretOperationContext.readSnapshot();
      if (snapshot?.source === 'network' && snapshot.settingsVersion >= (account.accountEncryptionCurrentness.settingsVersion ?? 0)
        && !launchSignal.aborted && observation.isCurrent(account.accountEncryptionCurrentness)) {
        // Borrow only the network Settings projection. Each holder owns its
        // derived catalogs and retires their private material independently.
        admittedSettings = {
          source: snapshot.source, settings: snapshot.settings, rawSettings: snapshot.rawSettings,
          settingsVersion: snapshot.settingsVersion, loadedAtMs: snapshot.loadedAtMs,
          scopeKey: snapshot.scopeKey, settingsSecretsReadKeys: snapshot.settingsSecretsReadKeys,
          whenRefreshed: null,
        };
      }
    }
    const admittedCurrentness = admittedSettings && account ? account.accountEncryptionCurrentness : null;
    const currentness = admittedCurrentness ?? await readAccountCurrentness(launchSignal);
    if (!currentness || !observation) return null;
    if (currentness.mode === 'plain') credentials = withoutHistoricalAccountKeys(credentials);
    const accountObservation = observation;
    const evidence = input.ownRequestEvidence;
    const installed = evidence.kind !== 'admitted' && machineAdmission
      ? await (input.readInstalledAccountCredentials?.() ?? readStoredCredentialsForServerId(input.boundary.serverId))
      : null;
    const ownMachine = !!machineAdmission && (evidence.kind === 'admitted'
      ? isCustodianMachineAdmission(machineAdmission)
      : admitOwnMachineAccount(installed, attribution.accountId, machineAdmission.custodianAccountId));
    if (evidence.kind !== 'admitted' && ownMachine) {
      await admitCliReportedAccountMode(currentness.mode, installed ?? { encryption: null });
      if (currentness.mode === 'e2ee') {
        credentials = await attachOwnMachineAccountKeys({ requester: credentials, requesterAccountId: attribution.accountId,
          installed, evidence });
        if (credentials.encryption && !await holdsCurrentAccountKeys(currentness, credentials, launchSignal)) {
          throw createActionExecuteFailureError(createOwnMachineAccountKeysFailure());
        }
      }
    }
    if (currentness.mode === 'e2ee' && !credentials.encryption
      && (!machineAdmission || ownMachine)) return null;
    bindRequesterSessionCredentialScope(credentials, { serverId: attribution.serverId,
      serverHttpBaseUrl: normalizeServerHttpBaseUrl(input.boundary.serverHttpBaseUrl) });
    let cleanup: (() => Promise<void>) | null = async () => undefined;
    // Admission already reads a fresh authority witness. Retain its Settings
    // minimum only until bootstrap; an idle encryption identity has no cursor.
    const initializationSettingsWitness = admittedCurrentness ?? await fetchAccountEncryptionCurrentness({
      credentials, token: credentials.token, serverBaseUrl: input.boundary.serverHttpBaseUrl, signal: currentnessSignal(),
    });
    const settingsVersionFloor = admittedSettings ? admittedSettings.settingsVersion : initializationSettingsWitness.settingsVersion;
    if (!sameRequesterAccountEncryptionCurrentness(initializationSettingsWitness, currentness)) return null;
    const isObservationCurrent = async () => {
      if (!live || currentnessSignal().aborted) return false;
      if (isRuntimeHomeIdentityCurrent
        && (!await isRuntimeHomeIdentityCurrent() || !live || currentnessSignal().aborted)) return false;
      if (isRequesterAccountEncryptionCurrentnessObserved(observationScope, currentness)) return true;
      // Missing live evidence is not revocation. The observation owner
      // distinguishes unavailable transport from a known changed Account fact.
      const observed = await accountObservation.read(currentnessSignal());
      return live && !currentnessSignal().aborted && sameRequesterAccountEncryptionCurrentness(observed, currentness);
    };
    // Machine authority was admitted once. Readers retain local lifetime, Home
    // and encryption identity; later requests enter their own admission boundary.
    const isCurrent = async (signal?: AbortSignal) => {
      signal?.throwIfAborted();
      return await (signal ? waitForObservation(isObservationCurrent(), signal) : isObservationCurrent());
    };
    const readPreparationCurrentness = () => isCurrent(input.signal);
    if (!await readPreparationCurrentness()) return null;
    // Birth and recovery share this decision: another person's installation holds no key to these Settings.
    const settingsWithheld = !!machineAdmission && !ownMachine
      && currentness.mode === 'e2ee';
    if (settingsWithheld && input.actionChoices) rememberRequesterActionChoices(attribution.accountId, input.actionChoices);
    const createWithheldSettings = () => runWithServerHttpBaseUrl(input.boundary.serverHttpBaseUrl, () =>
      createWithheldRequesterAccountSettings(credentials, settingsVersionFloor ?? 0));
    const accountSettingsContext = settingsWithheld ? createWithheldSettings()
      : admittedSettings ?? await runWithServerHttpBaseUrl(input.boundary.serverHttpBaseUrl,
      () => bootstrapAccountSettingsContext({ credentials, mode: 'blocking', refresh: 'force', publication: 'invocation',
        caller: 'requester_session_admission',
        signal: launchSignal, allowCacheFallback: false,
        expectedAccountEncryptionMode: currentness.mode, honorAccountSettingsModeEnv: false,
        minSettingsVersion: settingsVersionFloor,
        shouldCommit: () => !input.signal?.aborted }));
    if (accountSettingsContext.source !== 'network' || !await readPreparationCurrentness()) return null;
    // A running Session follows the choices its person's App sent last.
    let followed = { choices: readRequesterActionChoices(attribution.accountId), settings: accountSettingsContext };
    const readFollowedSettings = () => {
      const choices = readRequesterActionChoices(attribution.accountId);
      if (choices !== followed.choices) followed = { choices, settings: createWithheldSettings() };
      return followed.settings;
    };
    const savedSecretOperationContext = createInvocationSavedSecretOperationContextV1({ credentials,
      machineAdmission, ...(settingsWithheld ? { readSourceSnapshot: readFollowedSettings } : {}),
      snapshot: accountSettingsContext, settingsWithheld, serverHttpBaseUrl: input.boundary.serverHttpBaseUrl, isCurrent,
      captureLaunchCatalogRead: accountObservation.captureLaunchCatalogRead,
      retainLaunchCatalogObservation: accountObservation.retainLaunchCatalogObservation });
    const readLaunchCatalogRevisions = (): RequesterLaunchCatalogRevisions => {
      if (!live || currentnessSignal().aborted || !accountObservation.isCurrent(currentness)) return {};
      const snapshot = savedSecretOperationContext.readSnapshot();
      if (!snapshot) return {};
      const current = savedSecretOperationContext.readLaunchCatalogRevisions?.();
      const borrowed = admittedSettings ? account?.savedSecretOperationContext.readLaunchCatalogRevisions?.() : undefined;
      // A catalog read by this Session owns its withdrawal as well.
      return {
        mcp: snapshot.mcpServerCatalog ? current?.mcp : borrowed?.mcp,
        skillRules: snapshot.promptLibraryCatalog ? current?.skillRules : borrowed?.skillRules,
      };
    };
    const isWithheldCurrent = async (signal?: AbortSignal) => !signal?.aborted && await isCurrent(signal);
    const followChoices = (listener: () => void) => {
      const release = subscribeRequesterActionChoices(attribution.accountId, listener);
      lifetime.signal.addEventListener('abort', release, { once: true });
      return release;
    };
    const settingsPublication: ReturnType<typeof createRequesterAccountSettingsPublication> = settingsWithheld
      // A newer version is just as unreadable here, so only the Account and Home identity can change,
      // and the Off and Ask choices the person's App sends.
      ? { ensureCurrent: isWithheldCurrent, refresh: async (_minSettingsVersion, signal) => await isWithheldCurrent(signal),
        subscribe: (listener, keys) => keys.settings?.includes('actionsSettingsV1') ? followChoices(listener) : () => undefined,
        subscribeConvergence: listener => {
          const publish = () => listener(readFollowedSettings().settingsVersion);
          publish();
          return followChoices(publish);
        }, dispose: () => undefined }
      : createRequesterAccountSettingsPublication({ observation: accountObservation, currentness, operationContext: savedSecretOperationContext });
    const approvalProfilePublication = createRequesterApprovalProfilePublication({ observation: accountObservation,
      operationContext: savedSecretOperationContext, signal: lifetime.signal });
    const dispose = async () => {
      live = false;
      lifetime.abort();
      settingsPublication.dispose();
      approvalProfilePublication.dispose();
      savedSecretOperationContext.withdrawCatalog();
      await savedSecretOperationContext.isCurrent();
      await observation?.dispose();
    };
    const persistVerifiedCustody = async (binding: Parameters<typeof verifyRequesterSessionCredentialBinding>[0],
      materializationKey: string | undefined, birth?: RequesterSessionBirth) => {
      if (birth?.machineAccessBindingCommittedFor !== binding.attribution.machineId) {
        await bindRequesterSessionMachineControl({ ...binding, sessionCreatedByCaller: birth?.sessionCreatedByCaller });
      }
      const verified = await readRequesterSessionCredentialBinding({
        ...binding, ...(birth?.openedBirthMetadata ? { openedBirthMetadata: birth.openedBirthMetadata } : {}),
      }, {
        caller: 'custody_after_machine_binding',
        authenticatedAccountId: attribution.accountId,
      });
      if (!verified || verified === 'session_absent') return null;
      const actionChoices = settingsWithheld ? readRequesterActionChoices(attribution.accountId) : undefined;
      return await createRequesterSessionCredentialCustody({ ...binding, happyHomeDir: input.boundary.happyHomeDir,
        ...(actionChoices ? { actionChoices } : {}),
        ...(materializationKey ? { materializationKey } : {}),
        ...(machineAdmission ? { machineAdmission } : {}),
        ...(homeServerIdentityId ? { homeServerIdentityId } : {}) });
    };
    const bindSession: AdmittedRequesterSessionBootstrap['bindSession'] = async (
      sessionId, sessionCreationTag, materializationKey, birth,
    ) => {
      if (!verifyRuntime || preparedSessionId && preparedSessionId !== sessionId || bound && (bound.sessionId !== sessionId
        || bound.sessionCreationTag !== undefined && bound.sessionCreationTag !== sessionCreationTag) || !await isCurrent()) return null;
      const binding = { credentials, sessionId, attribution, serverHttpBaseUrl: input.boundary.serverHttpBaseUrl,
        verifyMachineAdmissionCurrent: bound ? verifyRuntime : verify,
        signal: currentnessSignal(), expectedSessionCreationTag: sessionCreationTag };
      const custody = await persistVerifiedCustody(binding, materializationKey, !bound ? birth : undefined);
      if (!custody) return null;
      bound = { sessionId, sessionCreationTag };
      if (cleanup) cleanup = custody.cleanup;
      if (!await isCurrent()) { await custody.cleanup(); return null; }
      return { path: custody.path, cleanup: custody.cleanup };
    };
    const bindExistingSession: AdmittedRequesterSessionBootstrap['bindExistingSession'] = async (sessionId, materializationKey) => {
      if (!bound || bound.sessionId !== sessionId || !verifyRuntime || !await isCurrent()) return null;
      const binding = { credentials, sessionId, attribution, serverHttpBaseUrl: input.boundary.serverHttpBaseUrl,
        verifyMachineAdmissionCurrent: verifyRuntime, signal: currentnessSignal() };
      const custody = await persistVerifiedCustody(binding, materializationKey);
      if (!custody) return null;
      if (cleanup) cleanup = custody.cleanup;
      if (!await isCurrent()) { await custody.cleanup(); return null; }
      return { path: custody.path, cleanup: custody.cleanup };
    };
    const projectionBootstrap = {
      credentials, attribution, serverHttpBaseUrl: input.boundary.serverHttpBaseUrl, isCurrent,
      getBoundSessionId: () => bound?.sessionId ?? null,
      ...(!settingsWithheld ? { async readAccountSettings(signal?: AbortSignal) {
        return await settingsPublication.ensureCurrent(signal)
          ? savedSecretOperationContext.readSnapshot()?.rawSettings ?? null : null;
      } } : {}),
    } satisfies RequesterAccountActionAuthorizationInput['bootstrap'];
    const projectExternalActionAuthorization: AdmittedRequesterSessionBootstrap['projectExternalActionAuthorization'] =
      async (authorization, observedServerIdentityId, signal, invocation) => await projectRequesterAccountActionAuthorization({
        authorization, serverIdentityId: observedServerIdentityId, bootstrap: projectionBootstrap,
        ...(invocation ? { invocation } : {}),
        ...(signal ? { signal } : {}),
      });
    admitted = true;
    return { admitted: Object.freeze({ credentials, ...(preparedSessionId ? { preparedSessionId } : {}),
      allowNativeAccountCredentials: ownMachine && machineAdmission?.actorAccountId === attribution.accountId,
      attribution, ...(homeServerIdentityId ? { homeServerIdentityId } : {}),
      serverHttpBaseUrl: input.boundary.serverHttpBaseUrl, accountEncryptionMode: currentness.mode, accountSettingsContext,
      ...(settingsWithheld ? { settingsWithheld: true as const } : {}),
      savedSecretOperationContext, readLaunchCatalogRevisions, isCurrent, dispose, getBoundSessionId: () => bound?.sessionId ?? null, bindSession, bindExistingSession,
      transferLaunchCleanup: () => { cleanup = null; },
      ensureAccountSettingsCurrent: async signal => await settingsPublication.ensureCurrent(signal)
        && await approvalProfilePublication.ensureCurrent(signal), subscribeAccountSettings: settingsPublication.subscribe,
      subscribeSessionFollowRules: accountObservation.subscribeSessionFollowRules,
      readHomeSessionDefaults: accountObservation.readHomeSessionDefaults,
      syncLaunchCatalogChanges: accountObservation.syncLaunchCatalogChanges,
        subscribeConnectedAccounts: accountObservation.subscribeConnectedAccounts,
      subscribeEncryptionCurrentness: accountObservation.subscribeWitness,
      subscribeLiveSessionSettings: (listener: (settings: ProtectedSessionLiveSettings | null) => void) =>
        subscribeProtectedSessionLiveSettings(settingsPublication, savedSecretOperationContext.readSnapshot, listener,
          settingsWithheld || undefined),
      hasCurrentConnectedAccountChangesObserver: accountObservation.hasCurrentConnectedAccountChangesObserver,
      subscribeSessionFollowSources: accountObservation.subscribeSessionFollowSources,
      refreshAccountSettings: settingsPublication.refresh,
      bindRuntimeMachineAdmissionCurrentness: (current: (signal?: AbortSignal) => Promise<boolean>,
        isHomeIdentityCurrent?: () => boolean | Promise<boolean>) => {
        verifyRuntime = current;
        isRuntimeHomeIdentityCurrent = isHomeIdentityCurrent;
      },
      verifyRuntimeMachineAdmissionCurrent: async (signal?: AbortSignal) => verifyRuntime ? await verifyRuntime(signal) : false,
      projectExternalActionAuthorization,
      projectRetainedActionAccountContext: async (authorization, serverIdentityId, signal, release) => {
        const { projectRetainedRequesterSessionActionAccountContext } = await import('./requesterAccountActionProjection');
        return await projectRetainedRequesterSessionActionAccountContext({ authorization, serverIdentityId, release,
          bootstrap: projectionBootstrap, ...(signal ? { signal } : {}), currentness: initializationSettingsWitness,
          accountSettingsContext, savedSecretOperationContext, settingsPublication, settingsWithheld, observation: accountObservation });
      },
    }),
      cleanupOnFailure: async () => {
        if (!cleanup) return;
        const retire = cleanup;
        await dispose();
        await retire();
      } };
  } catch (error) {
    rethrowRequesterHomeReadFailure(error);
    throw error;
  } finally {
    if (!admitted) { live = false; lifetime.abort(); await observation?.dispose(); }
  }
}

/** Daemon credentials sign installation proofs only; requester content always uses the protected requester bearer. */
export type RequesterSessionMachineAdmissionBoundary = Readonly<{
  machineId: string;
  daemonToken: string;
  signal?: AbortSignal;
  isHomeCurrent(): boolean;
  getObservedServerIdentityId?(): string | null | Promise<string | null>;
  readInstallation(): Readonly<{ installationId: string; privateKey: string | Uint8Array }> | null;
  readAgentIsolation?: () => Pick<HostAgentIsolationLaunchSnapshot, 'enabled' | 'memberProvisioning' | 'status'> | undefined;
  awaitAgentIsolationReadable?: HostAgentIsolationLaunchContext['awaitReadable'];
}>;

// Discovery belongs to one binding invocation, including opaque ingress
// callbacks that reach this same Machine owner. It never retains authority:
// the Machine check signs and asks Home, and every later binding discovers
// its context anew. Exact identity matching prevents another callback borrowing it.
type RequesterBindingDiscovery = {
  active: boolean;
  binding: Readonly<{ credentials: StoredCredentials; sessionId: string;
    attribution: RequesterWorkAttributionV1; serverHttpBaseUrl: string }>;
  context?: NonNullable<RpcHandlerContext['machineAdmission']>;
};
const requesterBindingDiscovery = new AsyncLocalStorage<RequesterBindingDiscovery>();

/** Runtime authority follows custody binding, not a prepared Session id or the completed launch RPC. */
export function bindRequesterSessionRuntimeMachineAdmissionCurrentness(input: Readonly<{
  bootstrap: AdmittedRequesterSessionBootstrap;
  boundary: RequesterSessionMachineAdmissionBoundary;
}>): void {
  const { bootstrap, boundary } = input;
  // Retained Home identity is a local custody fact, not a new Machine admission.
  const isHomeIdentityCurrent = async () => boundary.isHomeCurrent()
    && (!bootstrap.homeServerIdentityId || !boundary.getObservedServerIdentityId
      || bootstrap.homeServerIdentityId === await boundary.getObservedServerIdentityId());
  bootstrap.bindRuntimeMachineAdmissionCurrentness(async signal => {
    const sessionId = bootstrap.getBoundSessionId();
    if (sessionId === null || !await isHomeIdentityCurrent()) return false;
    return await verifyRequesterSessionMachineAdmissionCurrent({
      credentials: bootstrap.credentials, attribution: bootstrap.attribution, sessionId,
      serverHttpBaseUrl: bootstrap.serverHttpBaseUrl, boundary, signal,
    });
  }, isHomeIdentityCurrent);
}

/** Account-authenticated Machine admission has no Session dependency. The optional
 * id only correlates discovery within the existing custody binding invocation. */
export async function readRequesterMachineAdmissionCurrent(input: Readonly<{
  credentials: StoredCredentials;
  sessionId?: string;
  attribution: RequesterWorkAttributionV1;
  serverHttpBaseUrl: string;
  boundary: RequesterSessionMachineAdmissionBoundary;
  signal?: AbortSignal;
}>): Promise<NonNullable<RpcHandlerContext['machineAdmission']> | null | undefined> {
  return await timeWebLatencyPhase('requester.machine_verification', async () => {
    try {
      const signal = input.signal && input.boundary.signal
        ? AbortSignal.any([input.signal, input.boundary.signal]) : input.signal ?? input.boundary.signal;
      if (signal?.aborted) return undefined;
      const installation = input.boundary.readInstallation();
      if (!input.boundary.isHomeCurrent() || input.attribution.machineId !== input.boundary.machineId
        || installation?.installationId !== input.attribution.installationId) return undefined;
      const scope = requesterBindingDiscovery.getStore();
      const discovery = scope?.active && scope.binding.credentials.token === input.credentials.token
        && scope.binding.sessionId === input.sessionId && isDeepStrictEqual(scope.binding.attribution, input.attribution)
        && normalizeServerHttpBaseUrl(scope.binding.serverHttpBaseUrl) === normalizeServerHttpBaseUrl(input.serverHttpBaseUrl)
        ? scope : undefined;
      let context = discovery?.context;
      if (!context) {
        const [profile, machine] = await runWithServerHttpBaseUrl(input.serverHttpBaseUrl, () => Promise.all([
          timeWebLatencyPhase('requester.machine_profile', () => fetchAccountProfile({ token: input.credentials.token, projection: 'self', signal })),
          timeWebLatencyPhase('requester.machine_access', () => readPublishedMachineRow(input.attribution.machineId, input.credentials, { signal })),
        ]));
        const access = machine?.access;
        if (profile.id !== input.attribution.accountId || !machine
          || machine.id !== input.attribution.machineId
          || machine.installationId !== installation.installationId || machine.revokedAt != null || machine.replacedByMachineId != null) return null;
        if (access?.accessState === 'refused') return null;
        if (!access || access.accessState !== 'ready') return undefined;
        if (!input.boundary.isHomeCurrent()
          || input.boundary.readInstallation()?.installationId !== installation.installationId) return undefined;
        context = { actorAccountId: profile.id,
          custodianAccountId: access.custodian.accountId, machineId: input.attribution.machineId,
          installationId: installation.installationId, role: access.role,
          encryptionMode: access.resourceMode };
      }
      if (signal?.aborted || !input.boundary.isHomeCurrent()
        || input.boundary.readInstallation()?.installationId !== installation.installationId) return undefined;
      if (discovery) discovery.context = context;
      return context;
    } catch (error) {
      rethrowRequesterHomeReadFailure(error);
      return classifyServerEndpointError(error).kind === 'auth_failed' ? null : undefined;
    }
  });
}

/** Session custody additionally proves its actual Session/AccessKey binding. */
async function readRequesterSessionMachineAdmissionCurrent(input: Parameters<typeof readRequesterMachineAdmissionCurrent>[0]
  & Readonly<{ sessionId: string }>): Promise<NonNullable<RpcHandlerContext['machineAdmission']> | null | undefined> {
  try {
    const signal = input.signal && input.boundary.signal
      ? AbortSignal.any([input.signal, input.boundary.signal]) : input.signal ?? input.boundary.signal;
    const installation = input.boundary.readInstallation();
    if (!installation || signal?.aborted) return undefined;
    const context = await readRequesterMachineAdmissionCurrent(input);
    if (context == null) return context;
    const current = await timeWebLatencyPhase('requester.machine_signed_verification', () => readMachineRpcAdmissionCurrentOrThrow({ context,
      purpose: { kind: 'requester_session_currentness', sessionId: input.sessionId },
      privateKey: installation.privateKey, daemonToken: input.boundary.daemonToken, serverHttpBaseUrl: input.serverHttpBaseUrl, signal }));
    if (signal?.aborted || !input.boundary.isHomeCurrent()
      || input.boundary.readInstallation()?.installationId !== installation.installationId) return undefined;
    // Signed admission also refuses unavailable operation support and daemon
    // readiness. It must deny this recovery without erasing private birth;
    // authenticated Account, Machine and Session reads own withdrawal evidence.
    return current === null ? undefined : context;
  } catch (error) {
    rethrowRequesterHomeReadFailure(error);
    return classifyServerEndpointError(error).kind === 'auth_failed' ? null : undefined;
  }
}

export async function verifyRequesterSessionMachineAdmissionCurrent(
  input: Parameters<typeof readRequesterSessionMachineAdmissionCurrent>[0],
): Promise<boolean> {
  return await readRequesterSessionMachineAdmissionCurrent(input) != null;
}

async function readWorkspaceSyncMachineAdmissionCurrent(input: Parameters<typeof readRequesterSessionMachineAdmissionCurrent>[0]) {
  const current = await readRequesterMachineAdmissionCurrent(input);
  if (current === undefined) throw new PluginError({ code: 'project_requester_home_unavailable', retryable: true,
    message: 'Requester Home is temporarily unavailable. Retry when it is available.' });
  return current;
}

/** A captured native TARGET needs current Machine access, never a fictional Session proof. */
export async function verifyWorkspaceSyncRelationshipMachineAdmissionCurrent(
  input: Parameters<typeof readRequesterSessionMachineAdmissionCurrent>[0],
): Promise<boolean> {
  return await readWorkspaceSyncMachineAdmissionCurrent(input) !== null;
}

/** SOURCE has no captured native member. A fresh boundary must still permit
 * this exact requester to execute through the installed daemon. */
export async function verifyWorkspaceSyncSourceMachineAdmissionCurrent(
  input: Parameters<typeof readRequesterSessionMachineAdmissionCurrent>[0]
    & Readonly<{ sourceAdmission?: WorkspaceSyncSourceStandingAdmission }>,
): Promise<boolean> {
  const current = await readWorkspaceSyncMachineAdmissionCurrent(input);
  if (!current) return false;
  if (isCustodianMachineAdmission(current) || current.role === 'manage') return true;
  // Only a link originally admitted with Use can reconnect with Use, and only
  // while this Machine's isolation policy still places guest work on the daemon.
  const admitted = input.sourceAdmission;
  if (admitted?.authorization.binding.admittedMachineRole !== 'use'
    || admitted.routing.sourceContext?.machineAdmission.role !== 'use'
    || admitted.routing.sourceContext.machineAdmission.custodianAccountId !== current.custodianAccountId) return false;
  const readPolicy = input.boundary.readAgentIsolation;
  if (!readPolicy) return false;
  const snapshot = await readSettledMachineIsolationPolicy({
    read: readPolicy,
    isUnread: isHostAgentIsolationPolicyUnread,
    awaitReadable: input.boundary.awaitAgentIsolationReadable,
    signal: input.signal ?? input.boundary.signal,
  });
  if (!snapshot || isHostAgentIsolationPolicyUnread(snapshot)) {
    throw new PluginError({ code: 'project_requester_home_unavailable', retryable: true,
      message: 'This Machine is still starting. Retry when it is available.' });
  }
  return resolveMachineAgentExecutionPlacementV1({ policy: snapshot, platform: process.platform }) === 'daemon';
}

/** Reconstructs Account ports for this exact Session; protected custody is data, never an authority witness. */
export async function resolveRequesterSessionBootstrap(input: RequesterSessionCredentialBinding & Readonly<{
  serverHttpBaseUrl: string;
  machineAdmissionBoundary: RequesterSessionMachineAdmissionBoundary;
  readInstalledAccountCredentials?: () => Promise<StoredCredentials | null>;
  signal?: AbortSignal;
  onRecoveryRefused?: (refusal: RequesterSessionRecoveryRefusal) => Promise<void>;
  observeAuthorizedSessionSnapshot?: ObserveAuthorizedRequesterSessionSnapshot;
}>): Promise<AdmittedRequesterSessionBootstrap | null> {
  try {
    let machineAdmission: NonNullable<RpcHandlerContext['machineAdmission']> | undefined;
    let refusalCredentials: StoredCredentials | undefined;
    let refused = false;
    const stored = await resolveRequesterSessionCustody({ ...input, onSessionReadRefused: () => { refused = true; } },
      async (candidate, signal) => {
        if (!candidate.homeServerIdentityId) {
          recordRequesterCurrentnessRefusal('requester_session_custody_home_unavailable');
          return undefined;
        }
        refusalCredentials = candidate.credentials;
        const current = await readRequesterSessionMachineAdmissionCurrent({ credentials: candidate.credentials, sessionId: input.sessionId,
          attribution: input.attribution, serverHttpBaseUrl: input.serverHttpBaseUrl, boundary: input.machineAdmissionBoundary, signal });
        machineAdmission = current ?? undefined;
        if (current === null) refused = true;
        return current;
      });
    const reportRefusal = async () => {
      const signal = input.signal && input.machineAdmissionBoundary.signal
        ? AbortSignal.any([input.signal, input.machineAdmissionBoundary.signal]) : input.signal ?? input.machineAdmissionBoundary.signal;
      if (refused && refusalCredentials && !signal?.aborted) await input.onRecoveryRefused?.({ sessionId: input.sessionId,
        attribution: input.attribution, credentials: refusalCredentials, serverHttpBaseUrl: input.serverHttpBaseUrl, ...(signal ? { signal } : {}) });
    };
    if (!stored?.homeServerIdentityId) { await reportRefusal(); return null; }
    const boundary = input.machineAdmissionBoundary;
    const signal = input.signal && boundary.signal
      ? AbortSignal.any([input.signal, boundary.signal]) : input.signal ?? boundary.signal;
    const result = await prepareRequesterSessionBootstrapForAccount({ ownRequestEvidence: { kind: 'custody' }, credentials: stored.credentials, attribution: input.attribution, machineAdmission,
      ...(input.readInstalledAccountCredentials ? { readInstalledAccountCredentials: input.readInstalledAccountCredentials } : {}),
      homeServerIdentityId: stored.homeServerIdentityId,
      ...(stored.actionChoices ? { actionChoices: stored.actionChoices } : {}),
      boundary: { serverId: input.attribution.serverId, serverHttpBaseUrl: input.serverHttpBaseUrl, happyHomeDir: input.happyHomeDir },
      // Recovery already admitted this exact Machine above. Bootstrap consumes
      // that decision; later runtime admissions use the ordinary owner below.
      preparedSessionId: input.sessionId, boundSessionId: input.sessionId,
      verifyMachineAdmissionCurrent: async signal => { signal?.throwIfAborted(); return machineAdmission !== undefined; }, signal: input.signal },
    machineAdmission?.actorAccountId);
    if (!result) await reportRefusal();
    if (result) bindRequesterSessionRuntimeMachineAdmissionCurrentness({ bootstrap: result.admitted, boundary: input.machineAdmissionBoundary });
    return result?.admitted ?? null;
  } catch (error) { rethrowRequesterHomeReadFailure(error); return null; }
}

/** Cold recovery retains original protected Home custody. An ordinary legacy
 * Session without birth can qualify separately as an Account Agent, not acquire birth here. */
export async function resolveRequesterSessionBootstrapFromCustody(input: Readonly<{
  happyHomeDir: string; serverId: string; sessionId: string; serverHttpBaseUrl: string;
  machineAdmissionBoundary: RequesterSessionMachineAdmissionBoundary;
  readInstalledAccountCredentials?: () => Promise<StoredCredentials | null>;
  legacyOwnerCredentials?: StoredCredentials;
  expectedAttribution?: RequesterWorkAttributionV1;
  signal?: AbortSignal;
  onRecoveryRefused?: (refusal: RequesterSessionRecoveryRefusal) => Promise<void>;
  pendingBootstrap?: RequesterPendingSessionBootstrapRecovery;
  observeAuthorizedSessionSnapshot?: ObserveAuthorizedRequesterSessionSnapshot;
}>): Promise<AdmittedRequesterSessionBootstrap | null> {
  const boundary = input.machineAdmissionBoundary;
  const installation = boundary.readInstallation();
  const expected = input.expectedAttribution;
  if (!installation) {
    recordRequesterCurrentnessRefusal('requester_session_custody_installation_unavailable');
    return null;
  }
  if (!boundary.isHomeCurrent()) {
    recordRequesterCurrentnessRefusal('requester_session_custody_home_unavailable');
    return null;
  }
  if (expected) {
    const mismatch = readRequesterInstallationMismatch(expected, { serverId: input.serverId,
      machineId: boundary.machineId, installationId: installation.installationId });
    if (mismatch) {
      recordRequesterCurrentnessRefusal(mismatch);
      return null;
    }
    // Known custody remains an exact read. Unrelated unreadable references
    // cannot withdraw this Session's authority or trigger a credential fallback.
    try {
      await readPrivateOwnerFile(requesterSessionCredentialPath({ ...input, attribution: expected }));
      const recovered = await resolveRequesterSessionBootstrap({ ...input, attribution: expected });
      if (recovered) await consumeRequesterPendingBootstrap(recovered, input.pendingBootstrap);
      return recovered;
    } catch (error) {
      rethrowRequesterHomeReadFailure(error);
      if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') {
        recordRequesterCurrentnessRefusal('requester_session_custody_record_read_failed');
        return null;
      }
    }
  } else {
    const existing = await listRequesterSessionCredentialBindings({ happyHomeDir: input.happyHomeDir,
      serverId: input.serverId, machineId: boundary.machineId, installationId: installation.installationId });
    const custody = findRequesterSessionCredentialBinding(existing, input.sessionId);
    if (custody.status === 'unavailable'
      || !boundary.isHomeCurrent() || boundary.readInstallation()?.installationId !== installation.installationId) return null;
    if (custody.status === 'bound') {
      const recovered = await resolveRequesterSessionBootstrap({ ...input, attribution: custody.binding.attribution });
      if (recovered) await consumeRequesterPendingBootstrap(recovered, input.pendingBootstrap);
      return recovered;
    }
  }
  if (input.pendingBootstrap) {
    const { descriptor } = input.pendingBootstrap;
    const target = descriptor.target;
    const attribution = { serverId: input.serverId, accountId: target.accountId,
      machineId: boundary.machineId, installationId: installation.installationId };
    if (target.sessionId !== input.sessionId || target.machineId !== boundary.machineId
      || target.installationId !== installation.installationId
      || target.homeId !== await boundary.getObservedServerIdentityId?.()
      || expected && !isDeepStrictEqual(expected, attribution)) return null;
    if (descriptor.requesterBootstrap.kind !== 'installation_sealed_v1') return null;
    const privateKey = typeof installation.privateKey === 'string'
      ? decodeBase64(installation.privateKey, 'base64url') : installation.privateKey;
    const opened = await withInstallationXWing({ installationId: installation.installationId,
      installationPrivateKey: privateKey }, installationXWing =>
      openSessionRequesterBootstrapRpcRequestV1({ request: descriptor.requesterBootstrap,
        machineId: boundary.machineId, installationId: installation.installationId, installationXWing }));
    if (!opened || opened.scope === 'workflow_trigger' || !('sessionId' in opened.requesterBootstrap)
      || opened.requesterBootstrap.sessionId !== input.sessionId) return null;
    const credentials = decodeStoredCredentials(opened.requesterBootstrap.credentials);
    if (!credentials) return null;
    const machineAdmission = await readRequesterSessionMachineAdmissionCurrent({ credentials, sessionId: input.sessionId,
      attribution, serverHttpBaseUrl: input.serverHttpBaseUrl, boundary, signal: input.signal });
    if (!machineAdmission) return null;
    const prepared = await prepareRequesterSessionBootstrap({ credentials, attribution, machineAdmission,
      ownRequestEvidence: { kind: 'request', proven: readProvenSessionRequesterRequestV1(opened) },
      homeServerIdentityId: target.homeId, readInstalledAccountCredentials: input.readInstalledAccountCredentials,
      boundary: { serverId: input.serverId,
        serverHttpBaseUrl: input.serverHttpBaseUrl, happyHomeDir: input.happyHomeDir },
      preparedSessionId: input.sessionId, boundSessionId: input.sessionId, signal: input.signal,
      verifyMachineAdmissionCurrent: async signal => { signal?.throwIfAborted(); return machineAdmission !== undefined; },
    });
    if (!prepared) return null;
    try {
      if (!await prepared.admitted.bindExistingSession(input.sessionId)) {
        await prepared.cleanupOnFailure();
        return null;
      }
      bindRequesterSessionRuntimeMachineAdmissionCurrentness({ bootstrap: prepared.admitted, boundary });
      await consumeRequesterPendingBootstrap(prepared.admitted, input.pendingBootstrap);
      return prepared.admitted;
    } catch (error) { await prepared.cleanupOnFailure(); throw error; }
  }
  if (!input.legacyOwnerCredentials) return null;
  try {
    const credentials = preserveStoredCredentialsHostContext(input.legacyOwnerCredentials, { ...input.legacyOwnerCredentials });
    const scope = credentials.requesterSessionCredentialScope;
    const retainedBirth = scope?.requesterSession;
    if (!retainedBirth?.homeServerIdentityId || retainedBirth.sessionId !== input.sessionId
      || scope?.serverId !== input.serverId || retainedBirth.attribution.serverId !== input.serverId
      || normalizeServerHttpBaseUrl(scope.serverHttpBaseUrl) !== normalizeServerHttpBaseUrl(input.serverHttpBaseUrl)
      || boundary.getObservedServerIdentityId && retainedBirth.homeServerIdentityId !== await boundary.getObservedServerIdentityId()
      || expected && !isDeepStrictEqual(expected, retainedBirth.attribution)) return null;
    const profile = await runWithServerHttpBaseUrl(input.serverHttpBaseUrl,
      () => fetchAccountProfile({ token: credentials.token, projection: 'self', signal: input.signal }));
    const attribution = { serverId: input.serverId, accountId: profile.id,
      machineId: boundary.machineId, installationId: installation.installationId };
    if (!isDeepStrictEqual(retainedBirth.attribution, attribution)
      || expected && !isDeepStrictEqual(expected, attribution)) return null;
    // An existing foreign/stale reference is not absence and cannot be replaced by
    // the daemon's credentials. Only a genuinely missing legacy reference qualifies.
    const path = requesterSessionCredentialPath({ ...input, attribution });
    try { await readPrivateOwnerFile(path); return null; }
    catch (error) { if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') return null; }
    const machineAdmission = await readRequesterSessionMachineAdmissionCurrent({ credentials,
      sessionId: input.sessionId, attribution, serverHttpBaseUrl: input.serverHttpBaseUrl, boundary, signal: input.signal });
    if (!machineAdmission) return null;
    const verifyMachineAdmissionCurrent = (signal?: AbortSignal) => verifyRequesterSessionMachineAdmissionCurrent({ credentials,
      sessionId: input.sessionId, attribution, serverHttpBaseUrl: input.serverHttpBaseUrl, boundary, signal });
    const prepared = await prepareRequesterSessionBootstrap({ ownRequestEvidence: { kind: 'admitted' }, credentials, attribution, machineAdmission,
      homeServerIdentityId: retainedBirth.homeServerIdentityId,
      boundary: { serverId: input.serverId, serverHttpBaseUrl: input.serverHttpBaseUrl, happyHomeDir: input.happyHomeDir },
      boundSessionId: input.sessionId, verifyMachineAdmissionCurrent, signal: input.signal });
    return prepared?.admitted ?? null;
  } catch (error) { rethrowRequesterHomeReadFailure(error); return null; }
}

export async function isAdmittedRequesterSessionBootstrapCurrent(context: Pick<RpcHandlerContext,
  'requesterSessionBootstrap' | 'machineAdmission'> & Readonly<{ signal?: AbortSignal }> | undefined): Promise<boolean> {
  const bootstrap = context?.requesterSessionBootstrap;
  const admission = context?.machineAdmission;
  if (!bootstrap || context?.signal?.aborted
    || admission && (bootstrap.attribution.accountId !== admission.actorAccountId
      || bootstrap.attribution.machineId !== admission.machineId
      || bootstrap.attribution.installationId !== admission.installationId)) return false;
  try { return await bootstrap.isCurrent() && !context.signal?.aborted; }
  catch { return false; }
}

async function readBoundCustody(path: string, expected: Pick<RequesterCredentialCustodyBinding, 'happyHomeDir' | 'sessionId' | 'attribution' | 'scope' | 'endpointRole'>
  & Readonly<{ workspace?: ManagedWorkspaceRefV2 }>, reportRefusal?: (reason: RequesterSessionCustodyRefusalCode) => void) {
  const value = await readRequesterCredentialCustodyRecord(path, expected.happyHomeDir);
  const refuse = (reason: RequesterSessionCustodyRefusalCode): null => {
    reportRefusal?.(reason);
    return null;
  };
  if (!value) return refuse('requester_session_custody_record_read_failed');
  if (value.scope !== expected.scope || value.endpointRole !== expected.endpointRole) {
    return refuse('requester_session_custody_scope_mismatch');
  }
  if (value.sessionId !== expected.sessionId) return refuse('requester_session_custody_session_mismatch');
  if (!isDeepStrictEqual(value.attribution, expected.attribution)) {
    return refuse(readRequesterAttributionMismatch(value.attribution, expected.attribution) ?? 'requester_session_custody_binding_mismatch');
  }
  if (value.v === 2 && !isDeepStrictEqual(value.workspace, expected.workspace)) return null;
  const credentials = decodeStoredCredentials(value.credentials);
  if (credentials && value.v === 1 && value.workflowRunBirth) bindHeldWorkflowRun(credentials, { runId: value.sessionId, birth: value.workflowRunBirth });
  return credentials ? { credentials, homeServerIdentityId: value.homeServerIdentityId,
    executionIdentity: value.v === 1 ? value.executionIdentity : undefined,
    materializationKey: value.v === 1 ? value.materializationKey : undefined,
    workspaceSyncRows: value.v === 1 ? value.workspaceSyncRows : undefined,
    actionChoices: value.v === 1 ? value.actionChoices : undefined,
    armedWorkflow: value.v === 1 ? value.armedWorkflow : undefined,
    workspace: value.v === 2 ? value.workspace : undefined,
    sourceExecutionIdentity: value.v === 2 ? value.sourceExecutionIdentity : undefined,
    sourceAdmission: value.v === 1 ? value.sourceAdmission : undefined }
    : refuse('requester_session_custody_record_read_failed');
}

/** Constrain an independently authenticated Account/Session source. Only ENOENT
 * is absence; retained birth must agree with that exact original source. A
 * different bearer needs successful canonical recovery, never this fallback. */
export async function readRequesterSessionExecutionCustodyForHost(input: RequesterSessionCredentialBinding & Readonly<{
  credentials: StoredCredentials;
  homeServerIdentityId: string;
}>): Promise<'absent' | 'retained' | 'unavailable'> {
  try {
    const stored = await readBoundCustody(requesterSessionCredentialPath(input), input, recordRequesterCurrentnessRefusal);
    if (!stored) return 'unavailable';
    if (stored.homeServerIdentityId !== input.homeServerIdentityId) {
      recordRequesterCurrentnessRefusal(stored.homeServerIdentityId
        ? 'requester_session_custody_home_mismatch' : 'requester_session_custody_home_unavailable');
      return 'unavailable';
    }
    if (!sameStoredCredentials(stored.credentials, input.credentials)) {
      recordRequesterCurrentnessRefusal('requester_session_custody_credential_mismatch');
      return 'unavailable';
    }
    return 'retained';
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return 'absent';
    recordRequesterCurrentnessRefusal('requester_session_custody_record_read_failed');
    return 'unavailable';
  }
}

type RequesterSessionCredentialReference = Pick<RequesterSessionCredentialBinding, 'sessionId' | 'attribution' | 'scope' | 'endpointRole'>
  & Readonly<{ automationId?: string; workspace?: never }>
  | Omit<ManagedWorkspaceSyncCredentialCustodyBinding, 'happyHomeDir'> & Readonly<{ automationId?: never }>;

/** A published custody file this installation cannot use; it stays on disk for repair or re-admission. */
export type UnreadableRequesterSessionCredentialReference = Readonly<{
  sessionId: string;
  reason: 'requester_session_custody_unavailable';
}>;

export type RequesterSessionCredentialBindingsResult =
  | Readonly<{ status: 'ready'; bindings: readonly RequesterSessionCredentialReference[];
    unreadable?: readonly UnreadableRequesterSessionCredentialReference[] }>
  | Readonly<{ status: 'unavailable'; reason: 'requester_session_custody_unavailable' }>;

/** Discovers existing private custody references only; current Home admission still gates every recovery. */
export async function listRequesterSessionCredentialBindings(input: Readonly<{
  happyHomeDir: string;
  serverId: string;
  machineId: string;
  installationId: string;
  sessionId?: string;
  scope?: RequesterSessionCredentialBinding['scope'];
  endpointRole?: RequesterCredentialCustodyBinding['endpointRole'];
}>): Promise<RequesterSessionCredentialBindingsResult> {
  const directory = requesterSessionCredentialDirectory({ ...input, attribution: { serverId: input.serverId } });
  let names: readonly string[];
  try {
    names = input.sessionId === undefined ? await listProtectedLocalStateDirectory(directory)
      : [basename(requesterSessionCredentialPath({ ...input, sessionId: input.sessionId, attribution: { serverId: input.serverId } }))];
  }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return { status: 'ready', bindings: [] };
    return { status: 'unavailable', reason: 'requester_session_custody_unavailable' };
  }
  const unavailable = { status: 'unavailable', reason: 'requester_session_custody_unavailable' } as const;
  try {
    const bindings: RequesterSessionCredentialReference[] = [];
    const unreadable: UnreadableRequesterSessionCredentialReference[] = [];
    // An exact read still refuses. In an inventory, one file another Workflow left
    // unreadable stays named and on disk without withdrawing every other scope.
    const leaveUnreadable = (name: string) => {
      if (input.sessionId !== undefined) return false;
      const sessionId = readRequesterSessionCredentialFileSessionId(name, input);
      unreadable.push({ sessionId, reason: unavailable.reason });
      const path = join(directory, name);
      if (!loggedUnreadableCustodyPaths.has(path)) {
        loggedUnreadableCustodyPaths.add(path);
        logger.warn('[REQUESTER CUSTODY] Unreadable custody left in place', { scope: input.scope ?? 'session', sessionId });
      }
      return true;
    };
    for (const name of names) {
      if (!isPublishedRequesterSessionCredentialFileName(name, input)) continue;
      const path = join(directory, name);
      let value: Awaited<ReturnType<typeof readRequesterCredentialCustodyRecord>>;
      try { value = await readRequesterCredentialCustodyRecord(path, input.happyHomeDir, {
        skipRetiredRecoverySecret: input.sessionId === undefined,
      }); }
      catch (error) {
        // A file retired after the directory listing is simply gone.
        if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
          if (input.sessionId !== undefined) return { status: 'ready', bindings: [] };
          continue;
        }
        if (leaveUnreadable(name)) continue;
        throw error;
      }
      if (!value) continue;
      if (value.attribution.serverId !== input.serverId
        || path !== requesterSessionCredentialPath({ happyHomeDir: input.happyHomeDir,
          sessionId: value.sessionId, attribution: value.attribution, scope: value.scope, endpointRole: value.endpointRole }) || value.scope !== input.scope
        || !decodeStoredCredentials(value.credentials)) {
        if (leaveUnreadable(name)) continue;
        return unavailable;
      }
      if (value.endpointRole !== input.endpointRole) continue;
      if (value.attribution.machineId === input.machineId && value.attribution.installationId === input.installationId) {
        bindings.push(value.v === 2 ? { sessionId: value.sessionId, attribution: value.attribution,
          scope: value.scope, endpointRole: value.endpointRole, workspace: value.workspace }
          : { sessionId: value.sessionId, attribution: value.attribution, ...(value.scope ? { scope: value.scope } : {}),
            ...(value.endpointRole ? { endpointRole: value.endpointRole } : {}),
            ...(value.automationId ? { automationId: value.automationId } : {}) });
      }
    }
    return unreadable.length > 0 ? { status: 'ready', bindings, unreadable } : { status: 'ready', bindings };
  } catch { return unavailable; }
}

/** Each unreadable file is logged once per process, not on every inventory read. */
const loggedUnreadableCustodyPaths = new Set<string>();

/**
 * One Session's requester custody in an inventory. `unavailable` (its own file is
 * unreadable, or the inventory is) means the requester is unknown: that Session's
 * work waits or is refused and never runs as the Machine custodian. Only `absent`
 * means the Session has no requester custody here.
 */
export type RequesterSessionCredentialLookup =
  | Readonly<{ status: 'bound'; binding: RequesterSessionCredentialReference }>
  | Readonly<{ status: 'unavailable' }>
  | Readonly<{ status: 'absent' }>;

export function findRequesterSessionCredentialBinding(
  inventory: RequesterSessionCredentialBindingsResult, sessionId: string,
): RequesterSessionCredentialLookup {
  if (inventory.status !== 'ready' || inventory.unreadable?.some(entry => entry.sessionId === sessionId)) {
    return { status: 'unavailable' };
  }
  const binding = inventory.bindings.find(candidate => candidate.sessionId === sessionId);
  return binding ? { status: 'bound', binding } : { status: 'absent' };
}

let nextBindingDiagnosticId = 0;

/** The ordinary bearer is proven by the existing authenticated Home owners, not a decoded JWT or body Account id. */
export async function verifyRequesterSessionCredentialBinding(input: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  attribution: RequesterWorkAttributionV1;
  scope?: RequesterSessionCredentialBinding['scope'];
  serverHttpBaseUrl: string;
  verifyMachineAdmissionCurrent(signal?: AbortSignal): Promise<boolean>;
  signal?: AbortSignal;
  expectedSessionCreationTag?: string;
  openedBirthMetadata?: OpenedBirthOwnerMetadata;
  onSessionReadRefused?: () => void;
}>, caller: 'direct_binding'
  | 'custody_after_machine_binding' | 'custody_recovery' = 'direct_binding'): Promise<boolean> {
  const binding = await readRequesterSessionCredentialBinding(input, { caller });
  return !!binding && binding !== 'session_absent';
}

type RequesterCredentialBindingResult = Readonly<{ accountEncryptionMode: 'plain' | 'e2ee' }>
  | 'session_absent' | null | undefined;

async function readRequesterSessionCredentialBinding(
  input: Parameters<typeof verifyRequesterSessionCredentialBinding>[0],
  { readMachineAdmissionCurrent, caller = 'direct_binding', observeAuthorizedSessionSnapshot, authenticatedAccountId }: Readonly<{
    readMachineAdmissionCurrent?: (signal?: AbortSignal) => ReturnType<typeof readRequesterSessionMachineAdmissionCurrent>;
    caller?: 'direct_binding' | 'custody_after_machine_binding' | 'custody_recovery';
    observeAuthorizedSessionSnapshot?: ObserveAuthorizedRequesterSessionSnapshot;
    authenticatedAccountId?: string;
  }> = {},
): Promise<RequesterCredentialBindingResult> {
  // Workspace's Machine verifier throws unavailable reads and returns false
  // only for a definite refusal. Other callers' opaque false stays unknown.
  const readMachineCurrent = async (signal?: AbortSignal) => readMachineAdmissionCurrent
    ? await readMachineAdmissionCurrent(signal)
    : await input.verifyMachineAdmissionCurrent(signal) ? true
      : input.scope === 'workspace_sync_relationship' ? null : undefined;
  // Correlate the existing record, without retaining authority, request data or a stack.
  const bindingDiagnostic = { bindingId: ++nextBindingDiagnosticId,
    // This owner holds no operation identity; do not infer one from a detached
    // latency/materialization trace.
    caller, operationId: null };
  return await timeWebLatencyPhase('requester.credential_binding', async (): Promise<RequesterCredentialBindingResult> => {
    let sessionReadRefused = false;
    const observe = async <T>(phase: 'machine_before' | 'profile' | 'encryption' | 'session', work: () => Promise<T>): Promise<T> => {
      const startedAt = performance.now();
      let status: 'completed' | 'failed' = 'failed';
      let diagnostic: ReturnType<typeof readUnexpectedActionErrorDiagnosticV1> | undefined;
      try { const result = await timeWebLatencyPhase(`requester.${phase}`, work); status = 'completed'; return result; }
      catch (error) {
        diagnostic = readUnexpectedActionErrorDiagnosticV1(error);
        if (phase === 'session') {
          if (classifyServerEndpointError(error).kind === 'auth_failed') sessionReadRefused = true;
          if (!input.signal?.aborted) recordRequesterCurrentnessRefusal('requester_session_custody_record_read_failed');
        }
        throw error;
      }
      finally { logger.debug('[PluginExec] Requester currentness phase', {
        phase, status, sessionId: input.sessionId, durationMs: Math.round(performance.now() - startedAt),
        ...bindingDiagnostic,
        ...diagnostic,
      }); }
    };
    const discovery: RequesterBindingDiscovery = { active: true, binding: input };
    return await requesterBindingDiscovery.run(discovery, async () => {
      try {
        if (input.signal?.aborted) return undefined;
        const before = await observe('machine_before', () => readMachineCurrent(input.signal));
        if (before == null) return before;
        return await runWithServerHttpBaseUrl(input.serverHttpBaseUrl, async () => {
          const correspondenceRead = Promise.all([
            observe('profile', async () => discovery.context?.actorAccountId ?? authenticatedAccountId
              ?? (await fetchAccountProfile({ token: input.credentials.token, projection: 'self',
                ...(input.signal ? { signal: input.signal } : {}) })).id),
            input.scope ? Promise.resolve(null)
              : observe('session', () => fetchSessionById({ reason: 'requester-binding', token: input.credentials.token, serverUrl: input.serverHttpBaseUrl, sessionId: input.sessionId,
                ...(input.signal ? { signal: input.signal } : {}) })),
          ]);
          // Recovery reads its own protected record, so it holds this exact credential's observation for its own
          // finite read. The start that saved the record may end meanwhile.
          const [, current] = await Promise.all([
            correspondenceRead,
            observe('encryption', () => readRequesterAccountEncryptionCurrentness({ accountId: input.attribution.accountId,
              token: input.credentials.token, serverBaseUrl: input.serverHttpBaseUrl,
              retainCredentialReference: before === true && caller !== 'custody_recovery' ? undefined : true,
              ...(input.signal ? { signal: input.signal } : {}) }, async (currentness): Promise<RequesterCredentialBindingResult> => {
              const [accountId, session] = await correspondenceRead;
              // Another person's custody holds no key here; a Plain Account never holds one.
              const modeCurrent = currentness.mode === 'e2ee' || input.credentials.encryption === null;
              const ownedSession = readRequesterOwnedSessionRow(session, input.sessionId);
              let correspondence: ReturnType<typeof SessionCreationCorrespondenceV1Schema.safeParse> | undefined;
              if (input.expectedSessionCreationTag !== undefined && ownedSession) {
                const ownerRead = { credentials: input.credentials, accountEncryptionMode: currentness.mode, rawSession: ownedSession };
                const birth = input.openedBirthMetadata;
                // The authenticated row still carries the exact Session key and metadata bytes admitted at birth.
                if (birth && ownedSession.metadataLayoutVersion === 1
                  && birth.accountEncryptionMode === currentness.mode
                  && ownedSession.dataEncryptionKey === birth.sessionKeyEnvelope
                  && ownedSession.metadata === birth.sharedMetadataCiphertext
                  && isDeepStrictEqual(ownedSession.ownerMetadata, birth.ownerMetadataEnvelope)) {
                  correspondence = SessionCreationCorrespondenceV1Schema.safeParse(
                    birth.ownerMetadata.system?.sessionCreationCorrespondenceV1,
                  );
                } else {
                  const owner = tryDecryptSessionOwnerMetadataView(ownerRead);
                  correspondence = SessionCreationCorrespondenceV1Schema.safeParse(owner?.sessionCreationCorrespondenceV1);
                }
              }
              if (!input.scope && !session && !input.signal?.aborted) {
                recordRequesterCurrentnessRefusal('requester_session_custody_record_read_failed');
              }
              const bound = accountId === input.attribution.accountId
                && (input.scope !== undefined || ownedSession !== null)
                && modeCurrent
                && (input.expectedSessionCreationTag === undefined
                  || correspondence?.success === true && correspondence.data.sessionCreationTag === input.expectedSessionCreationTag
                    && correspondence.data.recipe.execution.machineId === input.attribution.machineId);
              if (input.signal?.aborted) return undefined;
              if (bound) {
                if (ownedSession) observeAuthorizedSessionSnapshot?.({ session: ownedSession, accountEncryptionMode: currentness.mode });
                return { accountEncryptionMode: currentness.mode };
              }
              // The requester's own Session is gone from its Home while this Machine still admits them.
              return !input.scope && session === null && accountId === input.attribution.accountId && modeCurrent
                ? 'session_absent' : null;
            })),
          ]);
          return current;
        });
      } catch (error) {
        rethrowRequesterHomeReadFailure(error);
        // Preserve the existing Workspace recovery error contract.
        if (caller === 'custody_recovery' && input.scope === 'workspace_sync_relationship'
          && classifyServerEndpointError(error).kind !== 'auth_failed') throw error;
        if (sessionReadRefused && !input.signal?.aborted) input.onSessionReadRefused?.();
        if (input.signal?.aborted) return undefined;
        return classifyServerEndpointError(error).kind === 'auth_failed' ? null : undefined;
      }
      finally { discovery.active = false; discovery.context = undefined; }
    });
  });
}

export async function createRequesterSessionCredentialCustody(input: RequesterSessionCredentialBinding & Readonly<{
  credentials: StoredCredentials;
  homeServerIdentityId?: string;
  automationId?: string;
  automationScopePending?: true;
  machineAdmission?: Readonly<{ custodianAccountId: string; role?: 'use' | 'manage'; encryptionMode?: 'plain' | 'e2ee' }>;
  executionIdentity?: Extract<HostRequesterExecutionIdentity, { kind: 'isolated' }>;
  sourceAdmission?: WorkspaceSyncSourceStandingAdmission;
  materializationKey?: string;
  workspaceSyncRows?: WorkspaceSyncRequestRowsV1;
  actionChoices?: RequesterActionChoicesV1;
  armedWorkflow?: string;
}>): Promise<Readonly<{ path: string; created: boolean; cleanup(): Promise<void> }>> {
  const heldRun = input.scope === 'workflow_trigger' && !input.automationId ? input.credentials.heldWorkflowRun : undefined;
  const contents = JSON.stringify(CustodySchema.parse({ v: 1, sessionId: input.sessionId,
    ...(input.materializationKey ? { materializationKey: input.materializationKey } : {}),
    ...(input.workspaceSyncRows ? { workspaceSyncRows: input.workspaceSyncRows } : {}),
    ...(input.actionChoices ? { actionChoices: input.actionChoices } : {}),
    ...(input.scope ? { scope: input.scope } : {}),
    ...(heldRun?.runId === input.sessionId ? { workflowRunBirth: heldRun.birth } : {}),
    ...(input.armedWorkflow ? { armedWorkflow: input.armedWorkflow } : {}),
    ...(input.endpointRole ? { endpointRole: input.endpointRole } : {}),
    ...(input.executionIdentity ? { executionIdentity: input.executionIdentity } : {}),
    ...(input.automationId ? { automationId: input.automationId } : {}),
    ...(input.automationScopePending ? { automationScopePending: true } : {}),
    attribution: input.attribution,
    credentials: await encodeRequesterCustodyCredentials(input.credentials,
      input.machineAdmission?.custodianAccountId === input.attribution.accountId),
    ...(input.homeServerIdentityId ? { homeServerIdentityId: input.homeServerIdentityId } : {}),
    ...(input.machineAdmission ? { machineAdmission: { custodianAccountId: input.machineAdmission.custodianAccountId,
      ...(input.machineAdmission.role ? { role: input.machineAdmission.role } : {}),
      ...(input.machineAdmission.encryptionMode ? { encryptionMode: input.machineAdmission.encryptionMode } : {}) } } : {}),
    // Token and binding only: the in-memory carrier may also hold sealed requester context.
    ...(input.sourceAdmission ? { sourceAdmission: { authorization: { v: 1, token: input.sourceAdmission.authorization.token,
      binding: input.sourceAdmission.authorization.binding }, routing: input.sourceAdmission.routing } } : {}) }));
  return await writeRequesterCredentialCustody(input, contents);
}

async function writeRequesterCredentialCustody(input: RequesterCredentialCustodyBinding & Readonly<{
  homeServerIdentityId?: string;
  executionIdentity?: Extract<HostRequesterExecutionIdentity, { kind: 'isolated' }>;
  sourceExecutionIdentity?: Extract<HostRequesterExecutionIdentity, { kind: 'isolated' }>;
}>, contents: string): Promise<Readonly<{ path: string; created: boolean; cleanup(): Promise<void> }>> {
  const path = requesterSessionCredentialPath(input);
  let created = true;
  try { await writePrivateOwnerFile({ path, contents }); }
  catch (error) {
    if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'EEXIST') throw error;
    // Rejoin may refresh this exact requester's sign-in; never adopt a file
    // from a different Account, Home, Machine, or installation.
    const existing = await readBoundCustody(path, input);
    if (!existing || existing.homeServerIdentityId !== input.homeServerIdentityId
      || !isDeepStrictEqual(existing.executionIdentity, input.executionIdentity)
      || !isDeepStrictEqual(existing.sourceExecutionIdentity, input.sourceExecutionIdentity)) throw new Error('requester_session_custody_mismatch');
    created = false;
    // A rejoin without them (recovery, adoption) keeps the Session's recorded Agent home, Action choices and the link's rows.
    // A schedule's Workflow isn't kept: only its person's save writes that record, and the save decides.
    const merged = JSON.stringify({
      ...(existing.materializationKey ? { materializationKey: existing.materializationKey } : {}),
      ...(existing.workspaceSyncRows ? { workspaceSyncRows: existing.workspaceSyncRows } : {}),
      ...(existing.actionChoices ? { actionChoices: existing.actionChoices } : {}),
      ...JSON.parse(contents) });
    await replacePrivateBearerFile({ path, contents: existing.credentials.heldWorkflowRun
      ? keepWorkflowRunBirth(existing, merged) : merged });
  }
  return { path, created, cleanup: async () => { if (created) await removePrivateBearerFile(path); } };
}

/** Keeps the rows of an encrypted guest's Sync link beside the sign-in that already runs it. */
export async function replaceWorkspaceSyncCustodyRows(input: RequesterSessionCredentialBinding
  & Readonly<{ rows: WorkspaceSyncRequestRowsV1 }>): Promise<void> {
  const path = requesterSessionCredentialPath(input);
  if (!await readBoundCustody(path, input)) throw new Error('requester_session_custody_mismatch');
  const record: unknown = JSON.parse(await readPrivateOwnerFile(path));
  await replacePrivateBearerFile({ path, contents: JSON.stringify(CustodySchema.parse({ ...Object(record), workspaceSyncRows: input.rows })) });
}

/**
 * An encrypted guest's own App sent newer Off and Ask choices with a request. Their running Sessions here follow them
 * at once, and each Session's own record keeps them for a restart.
 */
export async function retainRequesterActionChoices(input: Readonly<{ happyHomeDir: string;
  attribution: RequesterWorkAttributionV1; choices: RequesterActionChoicesV1 }>): Promise<void> {
  if (!rememberRequesterActionChoices(input.attribution.accountId, input.choices)) return;
  try {
    const inventory = await listRequesterSessionCredentialBindings({ happyHomeDir: input.happyHomeDir, ...input.attribution });
    for (const { sessionId, attribution } of inventory.status === 'ready' ? inventory.bindings : []) {
      if (attribution.accountId !== input.attribution.accountId) continue;
      const path = requesterSessionCredentialPath({ happyHomeDir: input.happyHomeDir, sessionId, attribution });
      const record: unknown = JSON.parse(await readPrivateOwnerFile(path));
      await replacePrivateBearerFile({ path, contents: JSON.stringify(CustodySchema.parse({ ...Object(record), actionChoices: input.choices })) });
    }
  } catch (error) {
    // The running Sessions already follow them; after a restart one keeps the choices it had until the next request.
    logger.warn('[REQUESTER CUSTODY] Newer Action choices were not kept for a restart', {
      code: error && typeof error === 'object' && 'code' in error ? error.code : undefined });
  }
}

/**
 * Takes the choices a sealed request brought. Only the person's own App or CLI renews them, never an Agent, a Workflow or
 * a program. While none are known here, as after a restart, any of the person's requests brings them.
 */
export async function retainActionChoicesOfRequest(input: Readonly<{ happyHomeDir: string; serverId: string;
  binding: ExternalActionExecutionAuthorizationV1['binding']; invocation: ExternalActionRequesterInvocationV1 | undefined }>): Promise<void> {
  const { binding } = input;
  const choices = input.invocation?.requesterPolicy?.actionChoices;
  if (!choices || binding.accountId === binding.custodianAccountId) return;
  const renews = 'authentication' in binding && binding.authentication.kind === 'account'
    && !binding.sessionActionOrigin && !binding.workflowActionOrigin;
  if (!renews && readRequesterActionChoices(binding.accountId)) return;
  await retainRequesterActionChoices({ happyHomeDir: input.happyHomeDir, choices, attribution: { serverId: input.serverId,
    accountId: binding.accountId, machineId: binding.machineId, installationId: binding.installationId } });
}

/** The guest's device chose the Run key and named its Account's key once, in the sealed start. Neither changes later. */
function keepWorkflowRunBirth(existing: Readonly<{ credentials: StoredCredentials }>, contents: string): string {
  const birth = existing.credentials.heldWorkflowRun?.birth;
  const next = CustodySchema.parse({ workflowRunBirth: birth, ...JSON.parse(contents) });
  if (!isDeepStrictEqual(next.workflowRunBirth, { ...birth })
    || !isDeepStrictEqual(decodeStoredCredentials(next.credentials)?.accountXWingPublicKey, existing.credentials.accountXWingPublicKey)) throw new Error('requester_session_custody_mismatch');
  return JSON.stringify(next);
}

/** The guest Session's Agent home lives exactly as long as the Session: kept at exit for resume. */
async function removeRequesterSessionMaterializedHome(input: Readonly<{ happyHomeDir: string;
  attribution: Pick<RequesterWorkAttributionV1, 'accountId'>; materializationKey: string }>): Promise<void> {
  const storeRoot = resolveConnectedServicesMaterializationBaseDir(input.happyHomeDir);
  const { connectedServicesMaterializationBaseDir } = resolveRequesterSessionRuntimeDirectories({
    activeServerDir: input.happyHomeDir, attribution: input.attribution, connectedServicesMaterializationBaseDir: storeRoot });
  const home = join(connectedServicesMaterializationBaseDir, normalizeMaterializationKeyForPath(input.materializationKey));
  // Never through a link: the home must sit physically inside this daemon's store.
  if (!await isContainedMaterializedHomeDirectory(home, storeRoot)) return;
  await rm(home, { recursive: true, force: true });
}

/** A home named by its Session rather than by a recorded identity. A Session started without the
 * requester's sign-in has no custody record, so its Account folder is found by that name. */
async function removeSessionNamedMaterializedHomes(input: Readonly<{ happyHomeDir: string; sessionId: string }>): Promise<void> {
  const requesterAccounts = join(resolveConnectedServicesMaterializationBaseDir(input.happyHomeDir), 'requester-accounts');
  const accounts = await readdir(requesterAccounts).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const account of accounts.filter(name => name.startsWith('account-'))) {
    const home = join(requesterAccounts, account, normalizeMaterializationKeyForPath(input.sessionId));
    if (await isContainedMaterializedHomeDirectory(home, dirname(requesterAccounts))) await rm(home, { recursive: true, force: true });
  }
}

/** Explicit custody retirement; a resumable Session's physical exit retains birth.
 * Only a deleted Session also ends its Agent home. */
export async function retireRequesterSessionCredentialCustody(input: RequesterCredentialCustodyBinding
  | Readonly<{ happyHomeDir: string; serverId: string; sessionId: string }>,
  cause?: 'session_deleted'): Promise<boolean> {
  const retired = await retireRequesterCredentialCustodyRecord(input, cause);
  if (cause === 'session_deleted') {
    await removeSessionNamedMaterializedHomes(input).catch((error: unknown) => {
      logger.warn('[REQUESTER CUSTODY] Deleted Session Agent home was not removed', { sessionId: input.sessionId,
        code: error && typeof error === 'object' && 'code' in error ? error.code : undefined });
    });
  }
  return retired;
}

async function retireRequesterCredentialCustodyRecord(input: RequesterCredentialCustodyBinding
  | Readonly<{ happyHomeDir: string; serverId: string; sessionId: string }>,
  cause?: 'session_deleted'): Promise<boolean> {
  const path = requesterSessionCredentialPath('attribution' in input ? input
    : { ...input, attribution: { serverId: input.serverId } });
  try {
    // An observed deletion names the exact Home and Session. Its stored birth
    // supplies attribution even if the original installation is no longer live.
    const observed = 'attribution' in input ? undefined : await readRequesterCredentialCustodyRecord(path, input.happyHomeDir);
    if (observed === null) return true;
    const binding = 'attribution' in input ? input : observed && { happyHomeDir: input.happyHomeDir, sessionId: input.sessionId,
      attribution: { ...observed.attribution, serverId: input.serverId } };
    if (!binding) return false;
    const stored = await readBoundCustody(path, binding);
    if (!stored) return false;
    // Credential retirement never waits on a directory removal; a leftover home is removable by hand.
    await removePrivateBearerFile(path);
    await rm(requesterSessionReviewKeyDirectory(path, binding.sessionId), { recursive: true, force: true });
    if (cause === 'session_deleted' && stored.materializationKey) {
      await removeRequesterSessionMaterializedHome({ happyHomeDir: binding.happyHomeDir,
        attribution: binding.attribution, materializationKey: stored.materializationKey }).catch((error: unknown) => {
        logger.warn('[REQUESTER CUSTODY] Deleted Session Agent home was not removed', { sessionId: binding.sessionId,
          code: error && typeof error === 'object' && 'code' in error ? error.code : undefined });
      });
    }
    return true;
  } catch (error) {
    return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT');
  }
}

/** Rejoin/recovery consumes existing custody only after the current C41 owner permits it. */
export async function resolveRequesterSessionCredentials(input: RequesterSessionCredentialBinding & Readonly<{
  serverHttpBaseUrl: string;
  verifyMachineAdmissionCurrent(signal?: AbortSignal): Promise<boolean>;
  signal?: AbortSignal;
  onSessionReadRefused?: () => void;
}>): Promise<StoredCredentials | null> {
  return (await resolveRequesterSessionCredentialContext(input))?.credentials ?? null;
}

/** Keeps the Account mode that was admitted for this exact retained sign-in. */
export async function resolveRequesterSessionCredentialContext(input: Parameters<typeof resolveRequesterSessionCredentials>[0]) {
  const custody = await resolveRequesterSessionCustody(input);
  return custody && { credentials: custody.credentials, accountEncryptionMode: custody.accountEncryptionMode };
}

type RequesterCustodyRecoveryCurrentness =
  | Readonly<{ verifyMachineAdmissionCurrent(signal?: AbortSignal): Promise<boolean>; machineAdmissionBoundary?: never }>
  | Readonly<{ machineAdmissionBoundary: RequesterSessionMachineAdmissionBoundary; verifyMachineAdmissionCurrent?: never }>;

async function resolveRequesterSessionCustody(input: RequesterCredentialCustodyBinding
  & Omit<Parameters<typeof resolveRequesterSessionCredentials>[0], keyof RequesterSessionCredentialBinding | 'verifyMachineAdmissionCurrent'>
  & RequesterCustodyRecoveryCurrentness
  & Readonly<{ observeAuthorizedSessionSnapshot?: ObserveAuthorizedRequesterSessionSnapshot }>,
  readMachineAdmissionCurrent?: (custody: NonNullable<Awaited<ReturnType<typeof readBoundCustody>>>,
    signal?: AbortSignal) => ReturnType<typeof readRequesterSessionMachineAdmissionCurrent>,
) {
  try {
    if (input.signal?.aborted) return null;
    // Sync currentness belongs to the authenticated Machine reader. A caller
    // closure could accidentally substitute a Session proof or stale admission.
    if (input.scope === 'workspace_sync_relationship' && !input.machineAdmissionBoundary) return null;
    // An opaque callback never supplies a reason to delete protected custody.
    if (input.scope !== 'workspace_sync_relationship' && !readMachineAdmissionCurrent
      && input.verifyMachineAdmissionCurrent && !await input.verifyMachineAdmissionCurrent(input.signal)) return null;
    const stored = await readBoundCustody(requesterSessionCredentialPath(input), input,
      input.scope ? undefined : recordRequesterCurrentnessRefusal).catch((error: unknown) => {
      const absent = error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT';
      if (!absent && !input.scope && !input.signal?.aborted) {
        recordRequesterCurrentnessRefusal('requester_session_custody_record_read_failed');
      }
      throw error;
    });
    const boundary = input.machineAdmissionBoundary;
    if (!stored) return null;
    if (boundary && stored.homeServerIdentityId && boundary.getObservedServerIdentityId) {
      const observedHome = await boundary.getObservedServerIdentityId();
      if (stored.homeServerIdentityId !== observedHome) {
        if (!input.scope) recordRequesterCurrentnessRefusal(observedHome
          ? 'requester_session_custody_home_mismatch' : 'requester_session_custody_home_unavailable');
        return null;
      }
    }
    const standing = stored.sourceAdmission;
    const sourceAdmission = standing
      && deriveWorkspaceSyncRelationshipId(standing.routing.operationId) === input.sessionId
      && standing.routing.sourceMachineId === input.attribution.machineId
      && standing.authorization.binding.machineId === input.attribution.machineId
      && standing.authorization.binding.installationId === input.attribution.installationId
      && standing.authorization.binding.accountId === input.attribution.accountId ? standing : undefined;
    const callerVerifier = input.scope === 'workspace_sync_relationship' ? undefined : input.verifyMachineAdmissionCurrent;
    const verifyMachineAdmissionCurrent = callerVerifier ?? ((signal?: AbortSignal) =>
      (input.endpointRole === 'source' ? verifyWorkspaceSyncSourceMachineAdmissionCurrent
        : input.scope === 'workspace_sync_relationship' ? verifyWorkspaceSyncRelationshipMachineAdmissionCurrent
          : verifyRequesterSessionMachineAdmissionCurrent)({
        credentials: stored.credentials, sessionId: input.sessionId, attribution: input.attribution,
        serverHttpBaseUrl: input.serverHttpBaseUrl, boundary: boundary!, signal, sourceAdmission }));
    const current = await readRequesterSessionCredentialBinding({ ...input, credentials: stored.credentials,
      verifyMachineAdmissionCurrent }, {
      readMachineAdmissionCurrent: readMachineAdmissionCurrent && (signal => readMachineAdmissionCurrent(stored, signal)),
      caller: 'custody_recovery',
      observeAuthorizedSessionSnapshot: input.observeAuthorizedSessionSnapshot,
    });
    if (current && current !== 'session_absent') return { ...stored, ...current, sourceAdmission };
    // Missing live Home evidence is not missing private custody. Preserve the
    // worker's existing retry/parking disposition instead of failing the Run.
    if (input.scope === 'workflow_trigger' && current === undefined && !input.signal?.aborted) {
      throw new PluginError({ code: 'project_requester_home_unavailable', retryable: true,
        message: 'Requester Home is temporarily unavailable. Retry when it is available.' });
    }
    // readBoundCustody above has already matched the exact persisted scope,
    // Account, Session/trigger id and installation attribution. Only a definite
    // refusal retires custody; unavailable currentness preserves every scope.
    if (!input.signal?.aborted && (current === null || current === 'session_absent')) {
      await retireRequesterSessionCredentialCustody(input, current === 'session_absent' ? 'session_deleted' : undefined);
    }
    return null;
  } catch (error) { rethrowRequesterHomeReadFailure(error); return null; }
}

/** The existing custody id slot holds the relationship id, never a fictional Session. */
export type WorkspaceSyncRelationshipCredentialBinding = Omit<RequesterSessionCredentialBinding, 'sessionId' | 'scope' | 'endpointRole'>
  & Readonly<{ relationshipId: string }>;

export type WorkspaceSyncManagedTargetCredentialBinding = WorkspaceSyncRelationshipCredentialBinding
  & Readonly<{ workspace: ManagedWorkspaceRefV2 }>;

/** Native receivers retain their real locator; only a real local SOURCE has a host identity. */
export async function createWorkspaceSyncManagedTargetCredentialCustody(input: WorkspaceSyncManagedTargetCredentialBinding
  & Readonly<{ credentials: StoredCredentials; homeServerIdentityId?: string;
    machineAdmission?: Readonly<{ custodianAccountId: string }>;
    sourceExecutionIdentity?: Extract<HostRequesterExecutionIdentity, { kind: 'isolated' }> }>
): ReturnType<typeof createRequesterSessionCredentialCustody> {
  const binding: ManagedWorkspaceSyncCredentialCustodyBinding = { happyHomeDir: input.happyHomeDir,
    sessionId: input.relationshipId, attribution: input.attribution, workspace: input.workspace,
    scope: 'workspace_sync_relationship', endpointRole: 'managed_target' };
  const contents = JSON.stringify(WorkspaceSyncManagedTargetCustodySchema.parse({ v: 2,
    sessionId: binding.sessionId, attribution: binding.attribution, workspace: binding.workspace,
    scope: binding.scope, endpointRole: binding.endpointRole, credentials: await encodeRequesterCustodyCredentials(input.credentials,
      input.machineAdmission?.custodianAccountId === input.attribution.accountId),
    ...(input.homeServerIdentityId ? { homeServerIdentityId: input.homeServerIdentityId } : {}),
    ...(input.sourceExecutionIdentity ? { sourceExecutionIdentity: input.sourceExecutionIdentity } : {}) }));
  return await writeRequesterCredentialCustody({ ...binding,
    homeServerIdentityId: input.homeServerIdentityId, sourceExecutionIdentity: input.sourceExecutionIdentity }, contents);
}

/** The relationship owner consumes current Account/Machine admission before reopening this native locator. */
export async function resolveWorkspaceSyncManagedTargetCredentialCustody(input: WorkspaceSyncManagedTargetCredentialBinding
  & Readonly<{ serverHttpBaseUrl: string; machineAdmissionBoundary: RequesterSessionMachineAdmissionBoundary; signal?: AbortSignal }>
): Promise<Readonly<{ credentials: StoredCredentials; workspace: ManagedWorkspaceRefV2;
  sourceExecutionIdentity?: Extract<HostRequesterExecutionIdentity, { kind: 'isolated' }> }> | null> {
  const stored = await resolveRequesterSessionCustody({ ...input, sessionId: input.relationshipId,
    scope: 'workspace_sync_relationship', endpointRole: 'managed_target' });
  return stored?.workspace ? { credentials: stored.credentials, workspace: stored.workspace,
    ...(stored.sourceExecutionIdentity ? { sourceExecutionIdentity: stored.sourceExecutionIdentity } : {}) } : null;
}

/** Open captures the admitted requester once; recovery reuses this exact identity. */
export async function createWorkspaceSyncRelationshipCredentialCustody(input: WorkspaceSyncRelationshipCredentialBinding
  & Omit<Parameters<typeof createRequesterSessionCredentialCustody>[0], keyof RequesterSessionCredentialBinding | 'executionIdentity' | 'automationId'>
  & Readonly<{ executionIdentity: Extract<HostRequesterExecutionIdentity, { kind: 'isolated' }> }>
): ReturnType<typeof createRequesterSessionCredentialCustody> {
  return await createRequesterSessionCredentialCustody({ ...input, sessionId: input.relationshipId,
    scope: 'workspace_sync_relationship' });
}

/** The relationship owner validates its graph; this owner verifies Account and Machine on reconnect. */
export async function resolveWorkspaceSyncRelationshipCredentialCustody(input: WorkspaceSyncRelationshipCredentialBinding
  & Omit<Parameters<typeof resolveRequesterSessionCredentials>[0], keyof RequesterSessionCredentialBinding | 'onSessionReadRefused' | 'verifyMachineAdmissionCurrent'>
  & Readonly<{ machineAdmissionBoundary: RequesterSessionMachineAdmissionBoundary }>
): Promise<Readonly<{ credentials: StoredCredentials;
  executionIdentity: Extract<HostRequesterExecutionIdentity, { kind: 'isolated' }>; sourceAdmission?: WorkspaceSyncSourceStandingAdmission;
  workspaceSyncRows?: WorkspaceSyncRequestRowsV1 }> | null> {
  const stored = await resolveRequesterSessionCustody({ ...input, sessionId: input.relationshipId,
    scope: 'workspace_sync_relationship' });
  return stored?.executionIdentity ? { credentials: stored.credentials, executionIdentity: stored.executionIdentity,
    ...(stored.sourceAdmission ? { sourceAdmission: stored.sourceAdmission } : {}),
    ...(stored.workspaceSyncRows ? { workspaceSyncRows: stored.workspaceSyncRows } : {}) } : null;
}

/** SOURCE retains its actual requester Account admission; it has no target native identity. */
export async function createWorkspaceSyncSourceCredentialCustody(input: WorkspaceSyncRelationshipCredentialBinding
  & Omit<Parameters<typeof createRequesterSessionCredentialCustody>[0], keyof RequesterSessionCredentialBinding | 'executionIdentity' | 'automationId'>
): ReturnType<typeof createRequesterSessionCredentialCustody> {
  return await createRequesterSessionCredentialCustody({ ...input, sessionId: input.relationshipId,
    scope: 'workspace_sync_relationship', endpointRole: 'source' });
}

/** The private record leaves the Account key out. A person's own link on their own computer gets it from that computer's sign-in. */
export async function resolveWorkspaceSyncSourceCredentialCustody(input: WorkspaceSyncRelationshipCredentialBinding
  & Omit<Parameters<typeof resolveRequesterSessionCredentials>[0], keyof RequesterSessionCredentialBinding | 'onSessionReadRefused' | 'verifyMachineAdmissionCurrent'>
  & Readonly<{ machineAdmissionBoundary: RequesterSessionMachineAdmissionBoundary }>
): Promise<Readonly<{ credentials: StoredCredentials; sourceAdmission?: WorkspaceSyncSourceStandingAdmission;
  workspaceSyncRows?: WorkspaceSyncRequestRowsV1 }> | null> {
  const stored = await resolveRequesterSessionCustody({ ...input, sessionId: input.relationshipId,
    scope: 'workspace_sync_relationship', endpointRole: 'source' });
  if (!stored) return null;
  let { credentials } = stored;
  if (stored.accountEncryptionMode === 'e2ee') {
    const { accountId, serverId } = input.attribution;
    const installed = await readStoredCredentialsForServerId(serverId);
    // A cloud computer Home provides holds no Account keys; its link keeps the sign-in it was made with.
    if (installed?.encryption && admitOwnMachineAccount(installed, accountId, undefined)) {
      credentials = await attachOwnMachineAccountKeys({ requester: credentials, requesterAccountId: accountId,
        installed, evidence: { kind: 'custody' } });
    }
  }
  return { credentials, ...(stored.sourceAdmission ? { sourceAdmission: stored.sourceAdmission } : {}),
    ...(stored.workspaceSyncRows ? { workspaceSyncRows: stored.workspaceSyncRows } : {}) };
}

export async function bindRequesterSessionMachineControl(input: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  attribution: RequesterWorkAttributionV1;
  serverHttpBaseUrl: string;
  sessionCreatedByCaller?: true;
}>): Promise<void> {
  await ensureSessionMachineAccessKeyBinding({ serverUrl: input.serverHttpBaseUrl,
    token: input.credentials.token, sessionId: input.sessionId, machineId: input.attribution.machineId,
    sessionCreatedByCaller: input.sessionCreatedByCaller });
}

export { rethrowRequesterHomeReadFailure } from '@/daemon/sessionEncryption/requesterCurrentness';
