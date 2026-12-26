import { raceWithAbort } from '@happier-dev/cli-common/plugins/http';
import { CONNECTED_ACCOUNT_USAGE_READS_SETTING_KEY } from '@happier-dev/protocol/connect/connectedAccountUsageReads';
import type { ConnectedServiceQuotaEventV1, ConnectedServiceCredentialHealthEventV1 } from '@happier-dev/protocol/plugins/events/machineServiceObservationV1';
import type { AgentPluginAccountSettingsSource } from '@/plugins/runtime/agentPluginSettings';
import { resolveGroupRequiredModelIds } from '../connectedServices/runtimeRegistry/resolveGroupRequiredModelIds';
import type { TargetSecretSourcesV1 } from '@/plugins/runtime/lifecycle/contributions/targetSecretSources';
import type { ProviderAccountUsageUsageIdentityResolver } from '../connectedServices/accountUsage/hydration';
import type { RequesterConnectedAccountObservation } from '@/api/client/accountEncryptionCurrentnessObservation';
import { readQualifiedConnectedAccountCredentialIdentity, readQualifiedConnectedAccountCredentialMaterial } from '../connectedServices/qualifiedConnectedAccountEstablishedRuntimeOwner';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

import type { ApiClient } from '@/api/api';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { serializeAxiosErrorForLog } from '@/api/client/serializeAxiosErrorForLog';
import { createCredentialedAccountArtifactStore, type ArtifactQueryHintBackfillResult, type ArtifactQueryHintFeatures } from '@/api/artifacts/accountArtifactStore';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import type { LiveWorkProducerV1 } from '../lifecycle/managedActivity';
import type { DaemonAdmissionDrain } from '../lifecycle/admissionDrain';
import {
  acquireQualifiedConnectedAccountRefreshLeaseV4,
  listQualifiedConnectedAccountsV4,
  listQualifiedConnectedAccountGroupsV4,
  mutateQualifiedConnectedAccountCredentialV4,
  mutateQualifiedConnectedAccountCredentialHealthV4,
  readQualifiedConnectedAccountGroupV4,
  readQualifiedConnectedAccountCredentialV4,
  readQualifiedProviderAccountUsageRecordV4,
  resolveQualifiedProviderAccountUsageSourceV4,
  updateQualifiedConnectedAccountGroupRuntimeStateV4,
  writeQualifiedProviderAccountUsageV4,
  type QualifiedConnectedAccountPeerClass,
  type QualifiedConnectedAccountPeerOperationTransport,
} from '@/api/client/qualifiedConnectedAccountApi';
import type { DaemonState } from '@/api/types';
import {
  createDirectTransferServerLifecycle,
  type DirectTransferServerLifecycle,
} from '@/machines/transfer/directTransferServerLifecycle';
import { createTailscaleTransferServeLifecycle } from '@/machines/transfer/tailscaleTransferServeLifecycle';
import { resolveMachineTransferRuntimeConfig } from '@/machines/transfer/transferRuntimeConfig';
import { createDaemonTransferRuntimeState, createDaemonTransferRuntimeStatePublisher } from '../transferRuntimeState';
import { resolveTailscaleTransferListenerState } from '../resolveTailscaleTransferListenerState';
import type { RunningCliRuntimeIdentity } from '@/packagedRuntime/resolveRunningCliRuntimeIdentity';
import { resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey } from '@/plugins/projection/registry/connectedAccountPurposeCompatibility';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { createCliRegistryHostV1 } from '@/registries/createCliRegistryHost';
import {
  createActiveDaemonComposerMediaStageStore,
  runActiveDaemonComposerMediaStageStartupMaintenance,
} from '@/transfers/staging/composerMediaStageStore';
import { ConnectedServiceRefreshCoordinator, throwFirstFailedApplication } from '../connectedServices/refresh/ConnectedServiceRefreshCoordinator';
import { createCredentialHealthPoolRotation } from '../connectedServices/runtimeAuth/createCredentialHealthPoolRotation';
import type {
  QualifiedConnectedAccountEstablishedRuntimeOwner,
} from '../connectedServices/qualifiedConnectedAccountEstablishedRuntimeOwner';
import type {
  QualifiedConnectedAccountV4Support,
} from '../connectedServices/qualifiedConnectedAccountV4Support';
import { startConnectedServiceRefreshLoop } from '../connectedServices/refresh/startConnectedServiceRefreshLoop';
import { createConnectedServiceQuotaLoopCoordinator, createConnectedServiceRefreshLoopCoordinator } from './connectedServiceLoopCoordinators';
import { dispatchConnectedServiceCredentialHealthNotificationForTargetsAsync } from '../connectedServices/notifications/dispatchConnectedServiceCredentialHealthNotification';
import { dispatchConnectedServiceAutomaticQuotaResetNotificationAsync, dispatchConnectedServiceQuotaLifecycleNotificationAsync } from '../connectedServices/notifications/dispatchConnectedServiceQuotaLifecycleNotification';
import {
  ConnectedServiceQuotasCoordinator,
  type ConsumeCommittedAuthGroupGeneration,
  type QualifiedConnectedAccountQuotaRuntime,
} from '../connectedServices/quotas/ConnectedServiceQuotasCoordinator';
import { commitConnectedServiceQuotaLifecycleSessionEvents } from '../connectedServices/quotas/commitConnectedServiceQuotaLifecycleSessionEvents';
import type { DaemonSessionMutationCustody } from '../connectedServices/usageLimitRecovery/createDaemonUsageLimitRecoveryMutationCustody';
import { resolveConnectedServiceQuotasDaemonOptions } from '../connectedServices/quotas/resolveConnectedServiceQuotasDaemonOptions';
import { resolveConnectedServicesQuotasDaemonEnabled } from '../connectedServices/quotas/resolveConnectedServicesQuotasDaemonEnabled';
import { startConnectedServiceQuotasLoop } from '../connectedServices/quotas/startConnectedServiceQuotasLoop';
import { createConnectedServiceRuntimeIdentityFanoutReader } from '../connectedServices/quotas/identity/readConnectedServiceRuntimeIdentityForQuotaFanout';
import {
  resolveConnectedServiceCredentialResolutions,
} from '@/cloud/connectedServices/resolveConnectedServiceCredentials';
import { computeConnectedServiceAccessTokenFingerprint } from '../connectedServices/refresh/credentialFreshness/tokenFingerprint';
import { readConnectedServiceCredentialProviderAccountId } from '../connectedServices/shared/connectedServiceCredentialRecord';
import { fetchSessionByIdCompat } from '@/session/transport/http/sessionsHttp';
import { ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore } from '../connectedServices/accountGroups/quotas/ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore';
import { ConnectedServiceRuntimeRegistry } from '../connectedServices/runtimeRegistry/registry';
import { applyConnectedServiceRefreshToSessions } from './connectedServiceRefreshSessionNotifications';
import { createConnectedServiceAuthGenerationApplyFailureError } from '../connectedServices/runtimeAuth/connectedServiceAuthGenerationApplyFailure';
import type { startDaemonSessionControlRuntime } from './startDaemonSessionControlRuntime';
import type { StopSessionResult } from '../sessions/stopSessionContract';
import { resolveConnectedServicesMaterializationBaseDir } from '../connectedServices/materialize/resolveConnectedServicesMaterializationBaseDir';
import type { ProviderAccountUsageStore } from '../connectedServices/accountUsage/store';
import type { MachinePublishedQuotaAutomationStatusV1 } from '@happier-dev/protocol/machines/machinePublishedContentV1';
import { hydrateProviderAccountUsageStoreFromConnectedServiceInventory } from '../connectedServices/accountUsage/currentSourceHydration';
import { activateConnectedServiceQuotaAutomationAfterProviderAccountUsageHydration } from '../connectedServices/accountUsage/startupActivation';
import {
  createDaemonServerWorkBudget,
  createDaemonServerWorkScheduler,
  type DaemonServerWorkScheduler,
} from '../serverWork';
import { parseBooleanEnv } from '@happier-dev/protocol/env/parseBooleanEnv';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import type { BuiltInLegacyConnectedAccountOperation, ConnectedServiceExecutionAuthorityV1, ConnectedServiceId, QualifiedConnectedAccountProfileV4, QualifiedConnectedAccountRef } from '@happier-dev/protocol';
import type {
  AgentSpawnQualifiedPurposeBindingSnapshot,
} from '../connectedServices/requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import { resolveStackDebugDirectPeerStartServer } from './resolveStackDebugDirectPeerStartServer';
import type { FilesystemAccessPolicy } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemAccessPolicy';
import { getActiveAccountSettingsSnapshot, subscribeActiveAccountSettingsKeys, type ActiveAccountSettingsKeys } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { warmActiveAccountSettingsSnapshotBestEffort } from '@/settings/accountSettings/warmActiveAccountSettingsSnapshot';
import { getSessionNotificationTitle } from '@/agent/runtime/notifications/sessionNotificationContext';
import type { CatalogAgentId } from '@/agent/catalog/types';

import type { DaemonLocallyPersistedState, StoredCredentials } from '@/persistence';
import { configuration } from '@/configuration';
import type { DaemonStartupSource } from '../ownership/daemonOwnershipMetadata';
import { isDaemonStartupSourceServiceManaged } from '../ownership/daemonOwnershipMetadata';
import type { TrackedSession } from '../types';
import { createResolveHostedSessionWorkingDirectory } from '../sessions/createLoadLocalSessionMetadataForHandoff';
import { startPublicProfileRefresh } from '../account/publicProfileRefresh';
import { sanitizeConnectedServiceDiagnosticError } from '../connectedServices/runtimeAuth/sanitizeConnectedServiceDiagnosticString';
import type { SingleFlightIntervalLoopHandle } from '../lifecycle/singleFlightIntervalLoop';
import { trackedSessionOnProcess, type SessionTrackingKey, type TrackedSessionMap } from '@/daemon/sessions/sessionTrackingKey';

/** Retained daemon logs carry redacted summaries, never the raw tick error (its message and response can hold credentials and local paths). */
function summarizeConnectedServiceTickError(error: unknown): Readonly<{ error: string; causes?: readonly string[] }> {
  return {
    error: sanitizeConnectedServiceDiagnosticError(error),
    ...(error instanceof AggregateError ? { causes: error.errors.map(cause => sanitizeConnectedServiceDiagnosticError(cause)) } : {}),
  };
}

type LoggerLike = Readonly<{
  debug: (message: string, details?: unknown) => void;
  info: (message: string, details?: unknown) => void;
  warn: (message: string, error?: unknown) => void;
}>;

type ConnectedServiceRefreshLoopHandle = ReturnType<typeof startConnectedServiceRefreshLoop>;
type ConnectedServiceQuotasLoopHandle = ReturnType<typeof startConnectedServiceQuotasLoop>;

function resolvePositiveIntEnv(raw: string | undefined, fallback: number, bounds: { min: number; max: number }): number {
  const value = (raw ?? '').trim();
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(bounds.max, Math.max(bounds.min, parsed));
}

function resolveTrackedSessionNotificationTitle(tracked: TrackedSession | null | undefined): string | null {
  return getSessionNotificationTitle(() => tracked?.happySessionMetadataFromLocalWebhook ?? null);
}

type ConnectedServiceObservation = Omit<ConnectedServiceQuotaEventV1, 'serverId' | 'machineId'> | Omit<ConnectedServiceCredentialHealthEventV1, 'serverId' | 'machineId'>;

export type StartDaemonRuntimeBootstrapParams = Readonly<{
  publishConnectedServiceObservation?(observation: ConnectedServiceObservation): void;
  secretSources?: TargetSecretSourcesV1;
  artifactQueryHints?: Readonly<{ signal: AbortSignal; resolveServerFeaturesSnapshot: ArtifactQueryHintFeatures }>;
  publicProfileRefresh?: Omit<Parameters<typeof startPublicProfileRefresh>[0], 'scheduler'>;
  /** Native daemon lifetime for quota hydration outside Machine registration. */
  quotaStartupSignal?: AbortSignal;
  api: ApiClient;
  credentials: StoredCredentials;
  nativeAccountSettingsReady?: Promise<boolean>;
  daemonSessionMutationCustody?: Pick<DaemonSessionMutationCustody, 'stageTranscriptEvent'>;
  logger: LoggerLike;
  processEnv: NodeJS.ProcessEnv;
  controlPort: number;
  machineId: string;
  machineIdProvider: () => string;
  runtimeId: string;
  cliVersion: string;
  startupSource: DaemonStartupSource;
  serviceLabel: string | undefined;
  daemonLogPath: string;
  controlToken: string;
  /** Verified once by startDaemon; re-verifying would read and hash the whole bundled closure again. */
  runningRuntime: RunningCliRuntimeIdentity;
  publishDaemonState: (state: DaemonLocallyPersistedState) => boolean;
  onDaemonStatePublished?: () => void;
  happyHomeDir: string;
  activeServerDir: string;
  filesystemAccessPolicy: FilesystemAccessPolicy;
  publicReleaseChannel: import('@happier-dev/release-runtime/releaseRings').PublicReleaseRingLabel;
  isDaemonQuiescing?: () => boolean;
  admissionDrain?: DaemonAdmissionDrain;
  connectedServicesRestartRequestedSessions: Set<SessionTrackingKey>;
  trackedSessionsByKey: TrackedSessionMap;
  qualifiedConnectedAccountEstablishedRuntimeOwner?: Pick<
    QualifiedConnectedAccountEstablishedRuntimeOwner,
    'invokeWithReceipt' | 'admitCredentialSeal' | 'invokeScheduledWithReceipts' | 'readQuotaSourceSnapshot'
  >;
  resolveQualifiedConnectedAccountV4Support?: () =>
    QualifiedConnectedAccountV4Support;
  resolveQualifiedConnectedAccountPeerClass?: () =>
    QualifiedConnectedAccountPeerClass;
  resolveQualifiedConnectedAccountPeerOperationTransport?: (
    input: Readonly<{
      service: QualifiedConnectedAccountRef['service'];
      operation: BuiltInLegacyConnectedAccountOperation;
    }>,
  ) => QualifiedConnectedAccountPeerOperationTransport;
  resolveConnectedAccountUsageIdentity?: ProviderAccountUsageUsageIdentityResolver;
  /** The service's declared account-status consent gate, read from the plugin registry. */
  resolveConnectedAccountStatusConsent?: NonNullable<QualifiedConnectedAccountQuotaRuntime['resolveAccountStatusConsent']>;
  listScheduledQualifiedConnectedAccounts?: QualifiedConnectedAccountQuotaRuntime['listScheduledAccounts'];
  subscribeConnectedAccountInvalidations?: (listener: (event?: RequesterConnectedAccountObservation) => void) => () => void;
  listQualifiedConnectedAccountGroupQuotaTargets?: NonNullable<
    ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0]['qualifiedConnectedAccountRuntime']
  >['listGroupQuotaTargets'];
  resolveConnectedServiceQualifiedPurposeBindingSnapshot?: (input: Readonly<{
    agentId: CatalogAgentId;
    connectedServicesBindingsRaw: unknown;
    signal?: AbortSignal;
  }>) => Promise<AgentSpawnQualifiedPurposeBindingSnapshot | null>;
  /** Gives whoever resolves a pool the move away from an account that is already signed out. */
  bindSignedOutPoolMove?: (move: ReturnType<typeof createCredentialHealthPoolRotation>) => void;
  activatePurposeBindings?: ConstructorParameters<
    typeof ConnectedServiceRefreshCoordinator
  >[0]['activatePurposeBindings'];
  onQualifiedConnectedAccountCredentialUpdated?: (
    account: QualifiedConnectedAccountRef,
    options?: Readonly<{ reason?: 'provider_context'; signal?: AbortSignal }>,
  ) => void | Promise<void>;
  stopSession?: (sessionId: string) => Promise<StopSessionResult>;
  /**
   * K2: FSM-routed proactive quota pre-turn switch coordinator, built by
   * startDaemonSessionControlRuntime (where the FSM/deferral/hot-apply primitives live).
   * Wired into the quotas coordinator so proactive usage-limit switches hot-apply in place
   * when eligible (+ X4) or gate a deferred restart-resume, instead of a raw mid-turn SIGTERM.
   */
  connectedServiceAuthGroupPreTurnSwitchCoordinator: Awaited<
    ReturnType<typeof startDaemonSessionControlRuntime>
  >['connectedServiceAuthGroupPreTurnSwitchCoordinator'];
  consumeCommittedAuthGroupGeneration?: ConsumeCommittedAuthGroupGeneration;
  connectedServicePredictiveSwitchGuard?: ConstructorParameters<typeof ConnectedServiceQuotasCoordinator>[0]['predictiveSwitchGuard'];
  /**
   * K2: the single runtime quota-snapshot store, owned by startDaemonSessionControlRuntime.
   * The quotas coordinator must record into the SAME store the proactive pre-turn coordinator
   * reads from, so proactive candidate selection sees probed snapshots (single-store design).
   */
  connectedServiceRuntimeQuotaSnapshots: ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore;
  /**
   * Canonical provider-account usage read model, owned by startDaemonSessionControlRuntime.
   * The quotas coordinator must consume this store directly for switch/fanout authority instead
   * of falling back to runtime quota snapshots when canonical usage evidence exists.
   */
  providerAccountUsageStore: Pick<ProviderAccountUsageStore,
    'recordSnapshot' | 'removeSource' | 'resolveRecordId' | 'resolveBySource' | 'retainSourcesForProfile'>
    & Partial<Pick<ProviderAccountUsageStore, 'publishAdvancedSnapshot'>>;
  connectedServiceRuntimeRegistry?: ConnectedServiceRuntimeRegistry;
}>;

export type StartDaemonRuntimeBootstrapResult = Readonly<{
  artifactQueryHintBackfill: Promise<ArtifactQueryHintBackfillResult> | null;
  publicProfileRefreshHandle: SingleFlightIntervalLoopHandle | null;
  fileState: DaemonLocallyPersistedState;
  initialDaemonState: DaemonState;
  directPeerServerLifecycle: DirectTransferServerLifecycle | null;
  transferLiveWorkProducer: LiveWorkProducerV1;
  directTransferRegistryHost: ReturnType<typeof createCliRegistryHostV1>;
  transferRuntimeStatePublisher: ReturnType<typeof createDaemonTransferRuntimeStatePublisher>;
  connectedServiceRefreshCoordinator: ConnectedServiceRefreshCoordinator | null;
  connectedServiceRefreshLoopHandle: ConnectedServiceRefreshLoopHandle;
  connectedServiceQuotasCoordinator: ConnectedServiceQuotasCoordinator | null;
  connectedServiceQuotaRuntime: ConnectedServiceQuotasCoordinator | null;
  connectedServiceQuotasLoopHandle: ConnectedServiceQuotasLoopHandle;
  quotaAutomationStatus: Promise<MachinePublishedQuotaAutomationStatusV1 | null>;
  daemonServerWorkScheduler: DaemonServerWorkScheduler;
  setDaemonServerWorkOnline: (online: boolean) => void;
  stopDirectPeerServer: () => Promise<void>;
  observeInitialTailscaleTransferState: () => Promise<void>;
  stopTailscaleTransferServeLifecycle: () => Promise<void>;
}>;

export async function startDaemonRuntimeBootstrap(
  params: StartDaemonRuntimeBootstrapParams,
): Promise<StartDaemonRuntimeBootstrapResult> {
  // Completed stages survive daemon restarts. Reclaim expired root-owned entries
  // once at the daemon-lifetime owner, never from hot store construction paths.
  void runActiveDaemonComposerMediaStageStartupMaintenance().catch(() => undefined);
  const directPeerRuntimeConfig = resolveMachineTransferRuntimeConfig();
  const stackDebugDirectPeerStartServer =
    await resolveStackDebugDirectPeerStartServer();
  const directTransferRegistryHost = createCliRegistryHostV1({credentials:params.credentials,secretSources:params.secretSources});
  const directPeerServerEnabled = directPeerRuntimeConfig.directPeer.serverEnabled;
  const tailscaleServeEnabled = directPeerServerEnabled && directPeerRuntimeConfig.tailscaleServe.enabled;
  const directPeerLocalListenerClasses = ['loopback_http' as const];
  const directPeerTransferListenerClasses = [
    ...directPeerLocalListenerClasses,
    ...(tailscaleServeEnabled ? ['tailscale_serve_https' as const] : []),
  ] as const;

  let tailscaleTransferServeLifecycle: ReturnType<typeof createTailscaleTransferServeLifecycle> | null = null;
  let transferRuntimeStatePublisher: ReturnType<typeof createDaemonTransferRuntimeStatePublisher> | null = null;

  const directPeerServerLifecycle = createDirectTransferServerLifecycle({
    admissionDrain: params.admissionDrain,
    attachmentUpload: {
      resolveSessionWorkingDirectory: createResolveHostedSessionWorkingDirectory({
        trackedSessionsByKey: params.trackedSessionsByKey,
        getMachineId: params.machineIdProvider,
      }),
    },
    bindPort: directPeerRuntimeConfig.directPeer.bindPort,
    listenerClasses: directPeerTransferListenerClasses,
    idleStopMs: directPeerRuntimeConfig.directPeer.idleStopMs,
    accessPolicy: params.filesystemAccessPolicy,
    composerMediaStage: {
      executionTarget: {
        serverId: configuration.activeServerId,
        get machineId() { return params.machineId; },
      },
      store: createActiveDaemonComposerMediaStageStore({ get machineId() { return params.machineId; } }),
    },
    ...(stackDebugDirectPeerStartServer
      ? { startServer: stackDebugDirectPeerStartServer }
      : {}),
    resolveTailscaleServeHttpsBaseUrl: () => tailscaleTransferServeLifecycle?.getHttpsBaseUrlWithServePath() ?? null,
    onStateChange: (state) => {
      void transferRuntimeStatePublisher?.publishDirectTransferServerLifecycleState(state);
      return tailscaleTransferServeLifecycle?.observeDirectTransferServerLifecycleState(state);
    },
  });
  // Home's prepared byte owner is independent of optional direct listener publication.
  const transferLiveWorkProducer: LiveWorkProducerV1 = directPeerServerLifecycle.activity;

  const stopDirectPeerServer = async () => { await directPeerServerLifecycle.stop(); };

  const { runningRuntime } = params;
  const accountId = readAccountIdFromToken(params.credentials.token);
  const fileState: DaemonLocallyPersistedState = {
    pid: process.pid,
    httpPort: params.controlPort,
    startedAt: Date.now(),
    startedWithCliVersion: params.cliVersion,
    startedWithPublicReleaseChannel: params.publicReleaseChannel,
    ...(runningRuntime.entrypoint ? { startedWithRuntimeEntrypoint: runningRuntime.entrypoint } : {}),
    ...(runningRuntime.builtAt ? { startedWithRuntimeBuiltAt: runningRuntime.builtAt } : {}),
    runtimeId: params.runtimeId,
    startupSource: params.startupSource,
    serviceLabel: params.serviceLabel,
    machineId: params.machineId,
    ...(accountId ? { accountId } : {}),
    machineControlReady: false,
    daemonLogPath: params.daemonLogPath,
    controlToken: params.controlToken,
  };
  if (!params.publishDaemonState(fileState)) {
    throw new Error('Daemon lifecycle ownership changed before state publication');
  }
  params.logger.debug('[DAEMON RUN] Daemon state written');
  params.onDaemonStatePublished?.();

  // The caller completes the final daemon state before persisting it, so keep the
  // local file state and daemon state assembly together here.
  const initialTransferState = createDaemonTransferRuntimeState({
    directPeer: directPeerRuntimeConfig.directPeer,
    tailscaleServe: { enabled: tailscaleServeEnabled, configured: false, active: false },
  });
  const initialDaemonState: DaemonState = {
    status: 'offline',
    pid: process.pid,
    httpPort: params.controlPort,
    startedAt: Date.now(),
    runtimeId: params.runtimeId,
    cliVersion: params.cliVersion,
    ...(params.publicReleaseChannel === 'alpha' ? {} : { publicReleaseChannel: params.publicReleaseChannel }),
    startupSource: params.startupSource,
    serviceManaged: isDaemonStartupSourceServiceManaged(params.startupSource),
    serviceLabel: params.serviceLabel,
    daemonPendingSessionActivationSupported: true,
    transfer: initialTransferState,
  };
  transferRuntimeStatePublisher = createDaemonTransferRuntimeStatePublisher({
    initialTransferState,
    isDaemonQuiescing: params.isDaemonQuiescing,
    warn: (message, error) => {
      params.logger.warn(message, error);
    },
  });
  const tailscaleObservationCancellation = new AbortController();
  let tailscaleLifecycleStateObserved = false;
  let initialTailscaleObservation: Promise<void> | undefined;
  const observeInitialTailscaleTransferState = (): Promise<void> => {
    if (tailscaleObservationCancellation.signal.aborted || tailscaleLifecycleStateObserved) return Promise.resolve();
    return initialTailscaleObservation ??= (async () => {
      try {
        const state = await resolveTailscaleTransferListenerState({
          enabled: tailscaleServeEnabled,
          transferPort: directPeerRuntimeConfig.directPeer.bindPort,
          servePath: directPeerRuntimeConfig.tailscaleServe.servePath,
          httpsPort: directPeerRuntimeConfig.tailscaleServe.httpsPort,
          env: params.processEnv,
          signal: tailscaleObservationCancellation.signal,
        });
        // Direct listener activity owns newer facts if a transfer started during the probe.
        if (!tailscaleObservationCancellation.signal.aborted && !tailscaleLifecycleStateObserved) {
          void transferRuntimeStatePublisher?.publishTailscaleTransferListenerState(state);
        }
      } catch (error) {
        if (!tailscaleObservationCancellation.signal.aborted) params.logger.warn('[DAEMON RUN] Tailscale transfer startup observation failed', error);
      }
    })();
  };
  if (tailscaleServeEnabled) {
    tailscaleTransferServeLifecycle = createTailscaleTransferServeLifecycle({
      enabled: tailscaleServeEnabled,
      servePath: directPeerRuntimeConfig.tailscaleServe.servePath,
      httpsPort: directPeerRuntimeConfig.tailscaleServe.httpsPort,
      env: params.processEnv,
      onListenerStateChange: (state) => {
        tailscaleLifecycleStateObserved = true;
        void transferRuntimeStatePublisher?.publishTailscaleTransferListenerState(state);
      },
      warn: (message, error) => {
        params.logger.warn(message, error);
      },
    });
  }
  const stopTailscaleTransferServeLifecycle = async () => {
    tailscaleObservationCancellation.abort();
    await initialTailscaleObservation;
    await tailscaleTransferServeLifecycle?.stop();
  };

  const connectedServices = await startDaemonConnectedServiceRuntime(params);
  // This is native Account custody. The reusable Connected Services bootstrap
  // below also serves transient requester Accounts and must not start this work.
  const publicProfileRefreshHandle = params.publicProfileRefresh ? startPublicProfileRefresh({
    ...params.publicProfileRefresh, scheduler: connectedServices.daemonServerWorkScheduler,
  }) : null;
  // Native daemon Account lifetime owns one terminal attempt, never notifications,
  // requester runtimes, store construction or ordinary inventory reads.
  const artifactQueryHintBackfill = params.artifactQueryHints
    ? createCredentialedAccountArtifactStore(params.credentials, {
      resolveServerFeaturesSnapshot: params.artifactQueryHints.resolveServerFeaturesSnapshot,
    }).backfillQueryHints(params.artifactQueryHints) : null;
  // The terminal result has no other consumer: a refused or partial attempt stays visible on the
  // default warn path; complete, unsupported and retired attempts are ordinary outcomes.
  void artifactQueryHintBackfill?.then(result => {
    if (result.status === 'unavailable' || result.status === 'partial') params.logger.warn('[Artifacts] Query-hint backfill incomplete', result);
    else params.logger.debug('[Artifacts] Query-hint backfill finished', result);
  });
  return {
    artifactQueryHintBackfill,
    publicProfileRefreshHandle,
    fileState,
    initialDaemonState,
    directPeerServerLifecycle,
    transferLiveWorkProducer,
    directTransferRegistryHost,
    transferRuntimeStatePublisher,
    ...connectedServices,
    get connectedServiceQuotasCoordinator() { return connectedServices.connectedServiceQuotasCoordinator; },
    stopDirectPeerServer,
    observeInitialTailscaleTransferState,
    stopTailscaleTransferServeLifecycle,
  };
}

/** One Account-bound coordinator composition for daemon and requester Session custody. */
export async function startDaemonConnectedServiceRuntime(
  params: Pick<StartDaemonRuntimeBootstrapParams,
    'publishConnectedServiceObservation' | 'activeServerDir' | 'api' | 'credentials' | 'secretSources' | 'machineId' | 'machineIdProvider' | 'runtimeId'
    | 'happyHomeDir' | 'logger' | 'processEnv' | 'trackedSessionsByKey' | 'isDaemonQuiescing' | 'quotaStartupSignal'
    | 'connectedServiceAuthGroupPreTurnSwitchCoordinator' | 'connectedServicePredictiveSwitchGuard'
    | 'connectedServiceRuntimeQuotaSnapshots'
    | 'connectedServiceRuntimeRegistry' | 'consumeCommittedAuthGroupGeneration'
    | 'daemonSessionMutationCustody' | 'providerAccountUsageStore'
    | 'listQualifiedConnectedAccountGroupQuotaTargets' | 'listScheduledQualifiedConnectedAccounts' | 'subscribeConnectedAccountInvalidations'
    | 'onQualifiedConnectedAccountCredentialUpdated' | 'qualifiedConnectedAccountEstablishedRuntimeOwner'
    | 'resolveConnectedServiceQualifiedPurposeBindingSnapshot' | 'resolveQualifiedConnectedAccountPeerClass'
    | 'resolveQualifiedConnectedAccountPeerOperationTransport' | 'resolveConnectedAccountUsageIdentity'
    | 'resolveConnectedAccountStatusConsent' | 'activatePurposeBindings' | 'bindSignedOutPoolMove'> & Readonly<{
    accountSettingsSnapshot?: () => import('@/settings/accountSettings/activeAccountSettingsSnapshot').ActiveAccountSettingsSnapshot | null;
    nativeAccountSettingsReady?: Promise<boolean>;
    readRequesterQuotaStartupSessionId?: () => string | null;
    savedSecretOperationContext?: import('@/settings/secrets/savedSecretOperationContext').SavedSecretOperationContextV1;
    subscribeAccountSettingsSnapshot?: (listener: () => void, keys: ActiveAccountSettingsKeys) => () => void;
    connectedServicesMaterializationBaseDir?: string;
    isAccountRuntimeCurrent?: (signal?: AbortSignal) => Promise<boolean>;
    runAccountOperation?: <T>(operation: () => Promise<T>, signal?: AbortSignal) => Promise<T>;
    allowNativeAccountState?: boolean;
    accountPluginSettingsSource?: AgentPluginAccountSettingsSource;
    connectedAccountsOwner?: ConstructorParameters<typeof ConnectedServiceRefreshCoordinator>[0]['connectedAccountsOwner'];
  }>,
): Promise<Pick<StartDaemonRuntimeBootstrapResult,
  'connectedServiceRefreshCoordinator' | 'connectedServiceRefreshLoopHandle'
  | 'connectedServiceQuotasCoordinator' | 'connectedServiceQuotaRuntime' | 'connectedServiceQuotasLoopHandle'
  | 'daemonServerWorkScheduler' | 'setDaemonServerWorkOnline' | 'quotaAutomationStatus'>> {
  const accountId = readAccountIdFromToken(params.credentials.token);
  const readAccountSettingsSnapshot = params.accountSettingsSnapshot ?? getActiveAccountSettingsSnapshot;
  const connectedServicesRefreshEnabled =
    parseBooleanEnv(
      params.processEnv.HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED,
      true,
    );
  const connectedServiceRuntimeRegistry = params.connectedServiceRuntimeRegistry ?? new ConnectedServiceRuntimeRegistry();
  const subscribeCoordinatorWake = (listener: (event: RequesterConnectedAccountObservation | undefined, wakeReason: 'registration' | 'invalidation') => void,
    settingsKeys: readonly string[], invalidateInventory?: (event?: RequesterConnectedAccountObservation) => void,
    consentSettingsKeys?: readonly string[]): (() => void) => {
    const onInventoryChanged = (event?: RequesterConnectedAccountObservation) => { invalidateInventory?.(event); listener(event, 'invalidation'); };
    const onConsentChanged = () => onInventoryChanged({ resetQuotaSchedule: true });
    const subscribeSettings = (settings: readonly string[], onChange: () => void) => (
      params.subscribeAccountSettingsSnapshot?.(onChange, { settings })
        ?? (!params.accountSettingsSnapshot ? subscribeActiveAccountSettingsKeys({ settings }, onChange) : undefined)
    );
    const cleanups = [
      connectedServiceRuntimeRegistry.subscribeTargetRegistrations(() => listener(undefined, 'registration')),
      params.subscribeConnectedAccountInvalidations?.(onInventoryChanged),
      subscribeSettings(settingsKeys, () => onInventoryChanged()),
      consentSettingsKeys ? subscribeSettings(consentSettingsKeys, onConsentChanged) : undefined,
      pluginReloadController.subscribe(consentSettingsKeys ? onConsentChanged : () => onInventoryChanged()),
    ];
    return () => { for (const cleanup of cleanups) cleanup?.(); };
  };
  let connectedServiceRefreshCoordinator: ConnectedServiceRefreshCoordinator | null = null;
  let connectedServiceRefreshLoopHandle: ConnectedServiceRefreshLoopHandle = null;
  let startRefreshLoop: ((skipQualified: () => boolean) => void) | undefined;
  if (connectedServicesRefreshEnabled) {
    const refreshTickMs = resolvePositiveIntEnv(
      params.processEnv.HAPPIER_CONNECTED_SERVICES_REFRESH_TICK_MS,
      30_000,
      { min: 5_000, max: 5 * 60_000 },
    );
    const refreshWindowMs = resolvePositiveIntEnv(
      params.processEnv.HAPPIER_CONNECTED_SERVICES_REFRESH_WINDOW_MS,
      10 * 60_000,
      { min: 10_000, max: 60 * 60_000 },
    );
    const refreshLeaseMs = resolvePositiveIntEnv(
      params.processEnv.HAPPIER_CONNECTED_SERVICES_REFRESH_LEASE_MS,
      2 * 60_000,
      { min: 10_000, max: 30 * 60_000 },
    );

    const onAuthUpdated: NonNullable<ConstructorParameters<typeof ConnectedServiceRefreshCoordinator>[0]['onAuthUpdated']> = async (event) => {
      return await applyConnectedServiceRefreshToSessions({
        affectedTargets: event.affectedTargets,
        registry: connectedServiceRuntimeRegistry,
        trackedSessions: params.trackedSessionsByKey,
        async apply(sessionId) {
          if (params.isAccountRuntimeCurrent && !await params.isAccountRuntimeCurrent(event.signal)) {
            throw new Error('connected_account_runtime_not_current');
          }
          const result = await params.connectedServiceAuthGroupPreTurnSwitchCoordinator.applyCredentialUpdate({
            sessionId,
            serviceId: event.binding.serviceId,
            profileId: event.binding.profileId,
            // Both refresh and reconnect report a new revision of the selected
            // credential. Pool generation changes have their own notification.
            reason: 'account_changed',
            ...(event.renewal ? { renewal: event.renewal } : {}),
            executionAuthority: event.executionAuthority,
            signal: event.signal,
          });
          if (result.status === 'failed' && event.executionAuthority !== 'passive_projection') {
            throw createConnectedServiceAuthGenerationApplyFailureError({
              errorCode: result.errorCode ?? 'connected_service_credential_update_application_failed',
              diagnostics: result.diagnostics,
            });
          }
        },
      });
    };

    const onReauthRequired = createCredentialHealthPoolRotation({
      token: params.credentials.token,
      accountScope: accountId ? { serverId: configuration.activeServerId, accountId } : undefined,
      isCurrent: params.isAccountRuntimeCurrent,
      leases: params.connectedServiceAuthGroupPreTurnSwitchCoordinator.credentialHealthSwitchLeases,
      nowMs: () => Date.now(),
      runtimeRegistry: connectedServiceRuntimeRegistry,
      consumeCommittedGeneration: params.consumeCommittedAuthGroupGeneration,
      prepareCandidateForSwitch: async candidate => {
        const serviceId = resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(buildQualifiedPluginContributionKey(candidate.serviceId));
        if (!serviceId) return { status: 'ready' };
        if (!connectedServiceRefreshCoordinator) throw new Error('connected_service_refresh_coordinator_unavailable');
        return await connectedServiceRefreshCoordinator.prepareConnectedServiceAuthGroupCandidateForSwitch({
          serviceId, profileId: candidate.profileId, reason: candidate.reason, signal: candidate.signal,
        });
      },
    });
    params.bindSignedOutPoolMove?.(onReauthRequired);
    connectedServiceRefreshCoordinator = new ConnectedServiceRefreshCoordinator({
      api: params.api,
      credentials: params.credentials,
      machineIdProvider: params.machineIdProvider,
      ownerIdProvider: () => `${params.machineId}:${params.runtimeId}`,
      activeServerDir: params.activeServerDir,
      baseDir: params.connectedServicesMaterializationBaseDir ?? resolveConnectedServicesMaterializationBaseDir(params.happyHomeDir),
      refreshWindowMs,
      refreshLeaseMs,
      healthProbeIntervalMs: refreshTickMs,
      now: () => Date.now(),
      accountSettingsProvider: () => readAccountSettingsSnapshot()?.settings ?? null,
      processEnv: params.processEnv,
      runtimeRegistry: connectedServiceRuntimeRegistry,
      isAccountRuntimeCurrent: params.isAccountRuntimeCurrent,
      runAccountOperation: params.runAccountOperation,
      allowNativeAccountState: params.allowNativeAccountState,
      accountPluginSettingsSource: params.accountPluginSettingsSource,
      connectedAccountsOwner: params.connectedAccountsOwner,
      ...(params.activatePurposeBindings
        ? { activatePurposeBindings: params.activatePurposeBindings }
        : {}),
      ...(params.resolveConnectedServiceQualifiedPurposeBindingSnapshot
        ? {
            resolveQualifiedPurposeBindingSnapshot:
              params.resolveConnectedServiceQualifiedPurposeBindingSnapshot,
          }
        : {}),
      ...(params.qualifiedConnectedAccountEstablishedRuntimeOwner
        && params.resolveQualifiedConnectedAccountPeerClass
        ? {
            qualifiedConnectedAccountRuntime: {
              resolvePeerClass:
                params.resolveQualifiedConnectedAccountPeerClass,
              ...(params.resolveQualifiedConnectedAccountPeerOperationTransport
                ? {
                    resolveOperationTransport:
                      params.resolveQualifiedConnectedAccountPeerOperationTransport,
                  }
                : {}),
              establishedRuntimeOwner:
                params.qualifiedConnectedAccountEstablishedRuntimeOwner,
              mutateCredentialHealth:
                mutateQualifiedConnectedAccountCredentialHealthV4,
              onReauthRequired,
              onCredentialHealthChanged: params.publishConnectedServiceObservation,
              readCredential:
                readQualifiedConnectedAccountCredentialV4,
              readGroup: ({ service, groupId, signal }) =>
                readQualifiedConnectedAccountGroupV4({
                  token: params.credentials.token,
                  group: { service, groupId },
                  signal,
                }),
              acquireRefreshLease:
                acquireQualifiedConnectedAccountRefreshLeaseV4,
              mutateCredential:
                mutateQualifiedConnectedAccountCredentialV4,
              ...(params.listScheduledQualifiedConnectedAccounts
                ? {
                    listScheduledAccounts:
                      params.listScheduledQualifiedConnectedAccounts,
                  }
                : {}),
              onCredentialUpdated: async (account, options) => {
                await params.onQualifiedConnectedAccountCredentialUpdated?.(account, options);
                if (options?.reason === 'provider_context') return;
                const serviceId = buildQualifiedPluginContributionKey(account.service);
                const affectedTargets = connectedServiceRuntimeRegistry.listRefreshTargets().filter((target) =>
                  target.bindings.some((binding) => binding.serviceId === serviceId && binding.profileId === account.accountId));
                if (affectedTargets.length === 0) return;
                const failedApplications = await onAuthUpdated({
                  binding: { serviceId, profileId: account.accountId },
                  affectedTargets,
                  trigger: 'refresh_triggered_restart',
                  ...(options?.renewal ? { renewal: options.renewal } : {}),
                  executionAuthority: 'runtime_recovery',
                  signal: options?.signal,
                });
                throwFirstFailedApplication(failedApplications);
              },
            },
          }
        : {}),
      onAuthUpdated,
      onCredentialHealthNotification: async ({ diagnostic, healthStatus, affectedTargets, signal }) => {
        const settingsSnapshot = readAccountSettingsSnapshot();
        await dispatchConnectedServiceCredentialHealthNotificationForTargetsAsync({
            signal,
            settings: settingsSnapshot?.settings ?? null,
            secretSources: params.secretSources,
            operationContext: params.savedSecretOperationContext,
            settingsSecretsReadKeys: settingsSnapshot?.settingsSecretsReadKeys ?? [],
            expoPushSender: params.api.push(),
            listQualifiedConnectedAccounts: (selection) => listQualifiedConnectedAccountsV4({ token: params.credentials.token, ...selection }),
            targets: affectedTargets.map((target) => ({
              sessionId: target.sessionId,
              sessionTitle: resolveTrackedSessionNotificationTitle(
                trackedSessionOnProcess(params.trackedSessionsByKey, target.pid, target.sessionId) ?? null),
            })),
            source: {
              serviceId: diagnostic.serviceId,
              profileId: diagnostic.profileId,
              status: healthStatus,
              reason: diagnostic.category ?? diagnostic.status,
              providerStatus: diagnostic.providerStatus ?? null,
              providerErrorCode: diagnostic.providerErrorCode ?? null,
            },
            nowMs: () => Date.now(),
            dedupeWindowMs: resolvePositiveIntEnv(
              params.processEnv.HAPPIER_CONNECTED_SERVICES_CREDENTIAL_HEALTH_NOTIFICATION_DEDUPE_MS,
              60_000,
              { min: 0, max: 24 * 60 * 60_000 },
            ),
          });
      },
    });

    startRefreshLoop = (skipQualified) => { connectedServiceRefreshLoopHandle = startConnectedServiceRefreshLoop({
      enabled: true,
      tickMs: refreshTickMs,
      subscribeWake: listener => subscribeCoordinatorWake(() => listener(), ['connectedServicesProviderStateSharingSettingsV1']),
      coordinator: createConnectedServiceRefreshLoopCoordinator({ coordinator: connectedServiceRefreshCoordinator!,
        get skipQualified() { return skipQualified(); }, runAccountOperation: params.runAccountOperation }),
      runImmediately: true,
      onTickError: (error) => {
        params.logger.debug('[DAEMON RUN] Connected services refresh tick failed (non-fatal)', summarizeConnectedServiceTickError(error));
      },
    }); };
  }

  const connectedServicesQuotasEnabled =
    await resolveConnectedServicesQuotasDaemonEnabled({
      env: params.processEnv,
      serverUrl: resolveServerHttpBaseUrl(),
    });
  let connectedServiceQuotasCoordinator: ConnectedServiceQuotasCoordinator | null = null;
  let connectedServiceQuotaRuntime: ConnectedServiceQuotasCoordinator | null = null;
  let connectedServiceQuotasLoopHandle: ConnectedServiceQuotasLoopHandle = null;
  let quotaAutomationStatus: Promise<MachinePublishedQuotaAutomationStatusV1 | null> = Promise.resolve(null);
  // K2: share the single runtime quota-snapshot store owned by the session-control runtime
  // (do NOT create a second store — the proactive pre-turn coordinator reads from this one).
  const connectedServiceQuotaRuntimeSnapshots = params.connectedServiceRuntimeQuotaSnapshots;
  let onQuotaStartupWake: (() => void) | undefined;
  let daemonServerWorkOnline = true;
  const setDaemonServerWorkOnline = (online: boolean) => {
    const reconnected = online && !daemonServerWorkOnline;
    daemonServerWorkOnline = online;
    if (reconnected) onQuotaStartupWake?.();
  };
  const daemonServerWorkScheduler = createDaemonServerWorkScheduler({
    budget: createDaemonServerWorkBudget({
      maxConcurrentWrites: resolvePositiveIntEnv(
        params.processEnv.HAPPIER_DAEMON_SERVER_WORK_MAX_CONCURRENT_WRITES,
        1,
        { min: 1, max: 16 },
      ),
    }),
    gate: () => daemonServerWorkOnline
      ? { status: 'open' }
      : { status: 'deferred', reason: 'offline' },
    logger: {
      debug: (message, ...args) => params.logger.debug(message, args.length === 1 ? args[0] : args),
      warn: (message, ...args) => params.logger.warn(message, args.length === 1 ? args[0] : args),
    },
  });
  const readRequesterSessionId = params.readRequesterQuotaStartupSessionId;
  // A cold requester can see sibling Sessions. Only its own live target demands automation.
  const hasStartupDemand = readRequesterSessionId && (() => {
    const sessionId = readRequesterSessionId();
    return sessionId !== null && connectedServiceRuntimeRegistry.listQuotaTargets().some(target => target.sessionId === sessionId);
  });
  const hasQualifiedQuotaOwner = params.qualifiedConnectedAccountEstablishedRuntimeOwner !== undefined
    && params.listScheduledQualifiedConnectedAccounts !== undefined;
  let quotaOwnsQualifiedRefresh = connectedServicesQuotasEnabled;
  const releaseQualifiedRefresh = () => {
    if (!quotaOwnsQualifiedRefresh) return;
    quotaOwnsQualifiedRefresh = false;
    connectedServiceRefreshLoopHandle?.wake();
  };
  if (connectedServicesQuotasEnabled) {
    const {
      fetchTimeoutMs,
      probeIntervalMs: quotasTickMs,
      quotaPersistenceMaxConsecutiveFailures,
    } = resolveConnectedServiceQuotasDaemonOptions(params.processEnv);
    const groupSwitchCheckMinIntervalMs = resolvePositiveIntEnv(
      params.processEnv.HAPPIER_CONNECTED_SERVICES_QUOTA_GROUP_SWITCH_CHECK_MIN_INTERVAL_MS,
      60_000,
      { min: 0, max: 30 * 60_000 },
    );


    const signal = params.quotaStartupSignal;
    const restoreQuotaInBackground = signal !== undefined || readRequesterSessionId !== undefined;
    const subscribeQuotaWake = (
      coordinator: ConnectedServiceQuotasCoordinator,
      listener: Parameters<typeof subscribeCoordinatorWake>[0],
    ) => subscribeCoordinatorWake(listener, ['usageQuotaNotificationsV1'],
      event => coordinator.invalidateInventory(event),
      [CONNECTED_ACCOUNT_USAGE_READS_SETTING_KEY, 'connectedAccountStatusEnabledByTargetKey']);
    const startQuotaLoop = (coordinator: ConnectedServiceQuotasCoordinator, readiness?: Promise<boolean>) => startConnectedServiceQuotasLoop({
      enabled: true,
      runImmediately: !params.accountSettingsSnapshot || readRequesterSessionId !== undefined,
      readiness,
      tickMs: quotasTickMs,
      subscribeWake: listener => subscribeQuotaWake(coordinator, (event, cause) => {
        onQuotaStartupWake?.();
        listener(event, cause);
      }),
      coordinator: createConnectedServiceQuotaLoopCoordinator({ coordinator,
        isAccountRuntimeCurrent: params.isAccountRuntimeCurrent, runAccountOperation: params.runAccountOperation }),
      startupWakeReason: params.accountSettingsSnapshot ? 'requester-startup' : 'daemon-startup',
      onTickError: (error, wakeReason) => {
        params.logger.debug('[DAEMON RUN] Connected services quotas tick failed (non-fatal)', {
          ...summarizeConnectedServiceTickError(error),
          ...(error instanceof Error && error.name === 'AbortError' ? { wakeReason } : {}),
        });
      },
    });
    const activation = activateConnectedServiceQuotaAutomationAfterProviderAccountUsageHydration({
      enabled: true,
      signal,
      isCurrent: () => !params.isDaemonQuiescing?.(),
      hasStartupDemand,
      subscribeInventoryChanges: (coordinator, listener) => {
        const unsubscribe = connectedServiceQuotasLoopHandle ? undefined : subscribeQuotaWake(coordinator, listener);
        onQuotaStartupWake = listener;
        return () => {
          onQuotaStartupWake = undefined;
          unsubscribe?.();
        };
      },
      retryIntervalMs: quotasTickMs,
      awaitReadiness: async () => {
        const settingsReady = params.accountSettingsSnapshot
          ? readAccountSettingsSnapshot() !== null
          : await raceWithAbort(params.nativeAccountSettingsReady ?? warmActiveAccountSettingsSnapshotBestEffort({
              credentials: params.credentials,
              logger: params.logger,
              signal,
            }), signal);
        if (!settingsReady) {
          throw new Error('Connected-service account settings are unavailable during quota startup');
        }
      },
      hydrate: async ({ accounts }) => {
        const result = await hydrateProviderAccountUsageStoreFromConnectedServiceInventory({
          accounts,
          signal,
          api: {
            listAccounts: async ({ service }) => await listQualifiedConnectedAccountsV4({
              token: params.credentials.token,
              service,
              signal,
              requestPurpose: 'connected-accounts:startup-hydration',
            }),
            listGroups: async ({ service }) => await listQualifiedConnectedAccountGroupsV4({
              token: params.credentials.token,
              service,
              signal,
            }),
            resolveSource: async ({ source }) => await resolveQualifiedProviderAccountUsageSourceV4({
              token: params.credentials.token,
              source,
              signal,
              requestPurpose: 'connected-accounts:startup-hydration',
            }),
            readProviderAccountUsageRecord: async ({ recordId }) =>
              await readQualifiedProviderAccountUsageRecordV4({
                token: params.credentials.token,
                recordId,
                signal,
                requestPurpose: 'connected-accounts:startup-hydration',
              }),
          },
          credentials: params.credentials,
          store: params.providerAccountUsageStore,
          nowMs: Date.now(),
          resolveUsageIdentity: params.resolveConnectedAccountUsageIdentity,
          resolveCurrentProviderAccountIdentityForSource: async (source) => {
            const material = await readQualifiedConnectedAccountCredentialMaterial({
              credentials: params.credentials, account: source.ref,
              requestPurpose: 'connected-accounts:startup-hydration',
              signal,
              getAccountEncryptionMode: (signal) => params.api.getAccountEncryptionMode({ signal }),
            });
            return material ? readQualifiedConnectedAccountCredentialIdentity(material) : null;
          },
        });
        return { skippedSourceReason: result.skippedSources[0]?.code };
      },
      createCoordinator: () => new ConnectedServiceQuotasCoordinator({
      qualifiedHealth: connectedServiceRefreshCoordinator,
      readAccountSettings: () => readAccountSettingsSnapshot()?.settings ?? null,
      api: params.api,
      credentials: params.credentials,
      // No Agent contributes a legacy quota fetcher; account quota reads go through the
      // connected-account runtime `quota()` owner.
      fetchTimeoutMs,
      probeIntervalMs: quotasTickMs,
      runtimeQuotaSnapshots: connectedServiceQuotaRuntimeSnapshots,
      accountUsageStore: params.providerAccountUsageStore,
      runtimeRegistry: connectedServiceRuntimeRegistry,
      resolveRequiredModelIds: input => resolveGroupRequiredModelIds({ ...input,
        targets: connectedServiceRuntimeRegistry.listTargets(), trackedSessions: params.trackedSessionsByKey.values() }),
      ...(params.qualifiedConnectedAccountEstablishedRuntimeOwner
        && params.resolveQualifiedConnectedAccountPeerClass
        && params.listScheduledQualifiedConnectedAccounts
        ? {
            qualifiedConnectedAccountRuntime: {
              resolvePeerClass:
                params.resolveQualifiedConnectedAccountPeerClass,
              ...(params.resolveQualifiedConnectedAccountPeerOperationTransport
                ? {
                    resolveOperationTransport:
                      params.resolveQualifiedConnectedAccountPeerOperationTransport,
                  }
                : {}),
              establishedRuntimeOwner:
                params.qualifiedConnectedAccountEstablishedRuntimeOwner,
              listScheduledAccounts:
                params.listScheduledQualifiedConnectedAccounts,
              resolveUsageIdentity: params.resolveConnectedAccountUsageIdentity,
              resolveAccountStatusConsent: params.resolveConnectedAccountStatusConsent,
              listGroups: async ({ service, signal }) => (await listQualifiedConnectedAccountGroupsV4({
                token: params.credentials.token, service, ...(signal ? { signal } : {}),
              })).groups,
              resolveCurrentCredentialProof: async (account, signal) => {
                const serviceKey = buildQualifiedPluginContributionKey(account.service);
                const legacyServiceId = resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(serviceKey);
                if (!legacyServiceId) return null;
                const resolutions = await resolveConnectedServiceCredentialResolutions({ credentials: params.credentials,
                  api: params.api, signal, bindings: [{ serviceId: legacyServiceId, profileId: account.accountId }] });
                const resolution = resolutions.get(legacyServiceId);
                if (resolution?.revisionSemantics !== 'revisioned') return null;
                return { providerAccountId: readConnectedServiceCredentialProviderAccountId(resolution.record),
                  providerOrganizationId: resolution.providerOrganizationId ?? null,
                  credentialFingerprint: resolution.record.kind === 'oauth'
                    ? computeConnectedServiceAccessTokenFingerprint(resolution.record.oauth.accessToken) : null };
              },
              enrichCredentialContext: async (input) => connectedServiceRefreshCoordinator
                ? await connectedServiceRefreshCoordinator.enrichQualifiedConnectedAccountCredentialContext(input)
                : { status: 'unavailable' as const },
              listAccounts: async ({ service, signal }) => (
                await listQualifiedConnectedAccountsV4({
                  token: params.credentials.token,
                  service,
                  requestPurpose: 'connected-accounts:quota-qualification',
                  ...(signal ? { signal } : {}),
                })
              ).accounts,
              ...(params.listQualifiedConnectedAccountGroupQuotaTargets
                ? { listGroupQuotaTargets: params.listQualifiedConnectedAccountGroupQuotaTargets }
                : {}),
              readGroup: async ({ service, groupId, signal }) =>
                await readQualifiedConnectedAccountGroupV4({
                  token: params.credentials.token,
                  group: { service, groupId },
                  ...(signal ? { signal } : {}),
                }),
              updateGroupRuntimeState: async ({
                service,
                groupId,
                expectedGeneration,
                expectedIncarnation,
                expectedRuntimeStateRevision,
                runtimeState,
              }) => await updateQualifiedConnectedAccountGroupRuntimeStateV4({
                token: params.credentials.token,
                patch: {
                  service,
                  groupId,
                  expectedGeneration,
                  expectedIncarnation,
                  expectedRuntimeStateRevision,
                  runtimeState,
                },
              }),
              writeProviderAccountUsage:
                writeQualifiedProviderAccountUsageV4,
            },
          }
        : {}),
      serverWorkScheduler: daemonServerWorkScheduler,
      quotaPersistenceServerScope: params.activeServerDir,
      quotaPersistenceMaxConsecutiveFailures,
      groupSwitchCheckMinIntervalMs,
      onAutomaticQuotaResetConsumed: async (event) => {
        const settingsSnapshot = readAccountSettingsSnapshot();
        await dispatchConnectedServiceAutomaticQuotaResetNotificationAsync({
          settings: settingsSnapshot?.settings ?? null,
          secretSources: params.secretSources,
          operationContext: params.savedSecretOperationContext,
          settingsSecretsReadKeys: settingsSnapshot?.settingsSecretsReadKeys ?? [],
          expoPushSender: params.api.push(), event,
        });
      },
      onQuotaLifecycleTransition: async (transition, signal) => {
        params.publishConnectedServiceObservation?.({ kind: 'connected_service_quota', serviceId: transition.serviceId,
          groupId: transition.groupId, profileId: transition.activeProfileId, phase: transition.phase, cycleId: transition.cycleId ?? null,
          issueFingerprint: transition.issueFingerprint, occurredAt: Date.now(), limitCategory: 'usage_limit' });
        const settingsSnapshot = readAccountSettingsSnapshot();
        await dispatchConnectedServiceQuotaLifecycleNotificationAsync({
          signal,
          settings: settingsSnapshot?.settings ?? null,
          secretSources: params.secretSources,
          operationContext: params.savedSecretOperationContext,
          settingsSecretsReadKeys: settingsSnapshot?.settingsSecretsReadKeys ?? [],
          expoPushSender: params.api.push(),
          transition,
        }).catch((error) => {
          if (signal?.aborted && error === signal.reason) throw error;
          params.logger.debug('[DAEMON RUN] Connected-service quota lifecycle notification failed (non-fatal)', error);
        });
        if (!params.daemonSessionMutationCustody) {
          throw new Error('daemon_session_mutation_custody_unavailable');
        }
        await commitConnectedServiceQuotaLifecycleSessionEvents({
          mutationCustody: params.daemonSessionMutationCustody,
          transition,
        });
      },
      readUsageQuotaNotifications: () => readAccountSettingsSnapshot()?.settings.usageQuotaNotificationsV1,
      onAccountUsageSnapshotAccepted: async (transition, signal) => {
        const settingsSnapshot = readAccountSettingsSnapshot();
        await dispatchConnectedServiceQuotaLifecycleNotificationAsync({
          signal,
          settings: settingsSnapshot?.settings ?? null,
          secretSources: params.secretSources,
          operationContext: params.savedSecretOperationContext,
          settingsSecretsReadKeys: settingsSnapshot?.settingsSecretsReadKeys ?? [],
          ...(params.accountSettingsSnapshot ? {
            notificationChannelCatalog: settingsSnapshot?.notificationChannelCatalog ?? { status: 'loading' as const },
            isCurrent: params.isAccountRuntimeCurrent,
          } : {}),
          expoPushSender: params.api.push(), transition,
          ...(accountId ? { usageNoticeArtifactStore: { accountId,
            store: createCredentialedAccountArtifactStore(params.credentials) } } : {}),
        }).catch((error) => {
          if (signal?.aborted && error === signal.reason) throw error;
          params.logger.debug('[DAEMON RUN] Connected-service usage notification failed (non-fatal)', error);
        });
      },
      // K2 (cmpn4hhdi fix): the proactive quota pre-turn switch coordinator is built by
      // startDaemonSessionControlRuntime (where the FSM/deferral/hot-apply primitives live)
      // and injected here. It routes the proactive usage-limit switch through the FSM
      // hot-apply/gated-apply path (no raw mid-turn SIGTERM); the previous raw coordinator
      // that bypassed the FSM/deferral/reachability gate has been removed.
      authGroupSwitchCoordinator: params.connectedServiceAuthGroupPreTurnSwitchCoordinator,
      consumeCommittedAuthGroupGeneration: params.consumeCommittedAuthGroupGeneration ?? null,
      predictiveSwitchGuard: params.connectedServicePredictiveSwitchGuard ?? null,
      sameAccountFanoutStrategyResolver: async ({ agentId }) => {
        const catalogAgentId = typeof agentId === 'string' && agentId.trim()
          ? agentId.trim() as CatalogAgentId
          : null;
        // The host already requires an exact runtime/persisted account-identity
        // proof before fanout. That proof, not an Agent-authored strategy flag,
        // is the authority for applying same-account quota state.
        return catalogAgentId ? 'provider_account_id' : 'none';
      },
      readRuntimeAccountIdentityForFanout: createConnectedServiceRuntimeIdentityFanoutReader({
        credentials: params.credentials,
      }),
      // Durable same-account fanout fallback (codex): when the live runtime-identity probe cannot
      // verify a sibling's account, prove it from PERSISTED artifacts that survive daemon restarts —
      // the session's persisted metadata (canonical session read proves durability) plus the persisted
      // profile's credential provider-account id (canonical resolver). The canonical transports
      // own their request lifetimes; the quota fanout owner suppresses candidates on read failure.
      readPersistedSessionAccountIdentity: async (input) => {
        const token = typeof params.credentials.token === 'string' ? params.credentials.token.trim() : '';
        if (!token) return null;
        // Require durable evidence the session persists (canonical session read) before trusting a
        // persisted-identity fanout proof; do NOT introduce a second metadata reader.
        const persistedSession = await fetchSessionByIdCompat({ reason: 'session-control', token, sessionId: input.sessionId });
        if (!persistedSession) return null;
        // The native credential projection takes a scalar binding and delegates to the current
        // qualified credential reader. Only its binding/map lookup uses the scalar id; the
        // returned proof keeps the qualified identity.
        const legacyServiceId = resolveFirstPartyLegacyConnectedServiceIdForQualifiedServiceKey(input.serviceId);
        if (!legacyServiceId) return null;
        const byServiceId = await resolveConnectedServiceCredentialResolutions({
          credentials: params.credentials,
          api: params.api,
          bindings: [{ serviceId: legacyServiceId, profileId: input.profileId }],
        });
        const resolution = byServiceId.get(legacyServiceId) ?? null;
        if (resolution?.revisionSemantics !== 'revisioned') return null;
        const record = resolution.record;
        const providerAccountId = readConnectedServiceCredentialProviderAccountId(record);
        if (!providerAccountId) return null;
        return {
          providerAccountId,
          serviceId: input.serviceId,
          groupId: input.groupId,
          profileId: input.profileId,
          groupGeneration: input.expectedGroupGeneration,
        };
      },
      now: () => Date.now(),
      randomBytes: (length) => randomBytes(length),
      }),
      onCoordinatorReady: coordinator => { connectedServiceQuotaRuntime = coordinator; },
      startLoop: (coordinator) => restoreQuotaInBackground ? null : startQuotaLoop(coordinator),
      onHydrationTimeout: (error) => {
        params.logger.warn('[DAEMON RUN] Connected-service quota automation waiting for a startup hydration wake after a Home timeout',
          serializeAxiosErrorForLog(error));
      },
      onActivationError: (error) => {
        if (!signal?.aborted) {
          params.logger.warn('[DAEMON RUN] Connected-service quota automation disabled because startup hydration failed',
            serializeAxiosErrorForLog(error));
        }
      },
    });
    quotaAutomationStatus = activation.then(result => result.status === 'disabled' ? null : result.automationStatus);
    if (restoreQuotaInBackground && connectedServiceQuotaRuntime) {
      // The loops use their existing pause, resume, and stop lifetime while
      // activation restores Usage independently of Machine registration.
      const quotaReadiness = activation.then(result => {
        if (result.status !== 'active' || !connectedServiceQuotasLoopHandle) {
          releaseQualifiedRefresh();
          return false;
        }
        connectedServiceQuotasCoordinator = result.coordinator;
        return true;
      });
      try {
        connectedServiceQuotasLoopHandle = startQuotaLoop(connectedServiceQuotaRuntime, quotaReadiness);
      } catch (error) {
        releaseQualifiedRefresh();
        params.logger.warn('[DAEMON RUN] Connected-service quota loop failed to start', error);
        quotaAutomationStatus = Promise.resolve({ status: 'unavailable', reason: 'quota_start_failed' });
      }
    } else {
      const result = await activation;
      if (result.status === 'active') {
        connectedServiceQuotasCoordinator = result.coordinator;
        connectedServiceQuotasLoopHandle = result.loopHandle;
      } else {
        releaseQualifiedRefresh();
      }
    }
  }
  // The quota owner keeps qualified inventory while it hydrates. Bound refresh
  // can run independently, and dormant requester contexts do no qualified scan.
  startRefreshLoop?.(() => hasQualifiedQuotaOwner && (quotaOwnsQualifiedRefresh || hasStartupDemand?.() === false));

  return { connectedServiceRefreshCoordinator, connectedServiceRefreshLoopHandle,
    get connectedServiceQuotasCoordinator() { return connectedServiceQuotasCoordinator; },
    connectedServiceQuotaRuntime, connectedServiceQuotasLoopHandle,
    daemonServerWorkScheduler, setDaemonServerWorkOnline, quotaAutomationStatus };
}
