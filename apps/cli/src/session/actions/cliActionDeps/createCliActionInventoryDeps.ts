import { randomUUID } from 'node:crypto';
import type { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { sessionWorkingDirectory } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { buildBackendTargetKeyV2, convertBackendTargetRefV2ToV1, parseBackendTargetKeyV2, readBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { isLegacyConfiguredAcpFlavorCarrier } from '@happier-dev/protocol/backends/targets/compat/customAcp';
import type { AccountProfile, ActionExecutorContext, ActionExecutorDeps, BackendTargetRefV2 } from '@happier-dev/protocol';
import type { configuration } from '@/configuration';
import { DaemonProviderModelProjectionResponseV1Schema } from '@happier-dev/protocol/rpc/providers';
import { AgentModelsProbeObservationSchema, AgentSessionModesProbeObservationSchema,
  AgentConfigOptionsProbeObservationSchema, projectProbedConfigOptionDefinitions } from '@happier-dev/protocol/capabilities';
import type { ActionExecuteFailure, ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { projectAgentModelInventoryLimit } from '@happier-dev/protocol/actions/actionSpecs';
import { MACHINE_LIST_ACTION_ID_V1, REVIEW_ENGINES_LIST_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ReviewEngineInventorySchema } from '@happier-dev/protocol/reviews/reviewEngines';
import { readAcceptedWorkflowRunId } from '@/daemon/sessionEncryption/acceptedWorkflowRunAuthorization';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { DaemonContributionRegistryProjectionDescribeResponseSchema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import type { DaemonProviderModelProjectionResponseV1 } from '@happier-dev/protocol/rpc/providers';
import type { legacyCustomAcpCompat } from '@happier-dev/agents';
import { readAgentTargetReadinessV1 } from '@happier-dev/protocol/actions/executor/agents/agentBackendReadiness';
import { AgentModelSearchRankSchema } from '@happier-dev/protocol/models/descriptor';
import { areSameAgentRoutingIdentity } from '@happier-dev/agents/runtime/identity/routing';
import { readSessionModelCatalogV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';

import type { resolveAccountSettingsHttpBaseUrl } from '@/settings/accountSettings/resolveAccountSettingsHttpBaseUrl';
import { readSettings, type StoredCredentials } from '@/persistence';
import type { ProbedAgentModelsResult } from '@/capabilities/probes/agentModelsProbe';
import { resolveModelProbeRuntimeTarget } from '@/capabilities/probes/resolveModelProbeRuntimeTarget';
import type { ProbedAgentModesResult } from '@/capabilities/probes/agentModesProbe';
import type { ProbedAgentConfigOptionsResult } from '@/capabilities/probes/agentConfigOptionsProbe';
import type { resolveAvailableAccountSettings } from '@/settings/accountSettings/resolveAvailableAccountSettings';
import type { AcpCatalogSnapshotV1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import type { AcpCatalogUnavailableError, requireReadyAcpCatalog } from '@/agent/acp/catalog/configured/resolveBackend';
import type { refreshActiveAcpCatalog } from '@/agent/acp/catalog/hydrateAcpCatalog';
import { resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import type { resolveSessionTransportContext } from '@/session/services/resolveSessionTransportContext';
import { readCliActionBoundSessionId, type createCliBoundSessionMetadataReader } from '../resolveCliActionCallerSession';
import type { listCurrentAccountMachines } from '@/api/machine/resolveCurrentAccountMachineTarget';
import type { listServerProfiles } from '@/server/serverProfiles';
import type { projectProfilesListForActions } from '@/settings/profiles/profileListProjection';
import type { readAccountLaunchProfiles, readProfilesFromAccountSettings } from '@/settings/profiles/readProfilesFromAccountSettings';
import type { ConnectedServicesDefaultUnavailableError, resolveSpawnConnectedServicesDefaults } from '@/session/services/spawnConnectedServicesDefaults';
import type { readActiveConnectedAccountCatalog } from '@/settings/connectedAccounts/hydrateConnectedAccountCatalog';
import type { createCliConnectedAccountCatalogStore } from '@/settings/connectedAccounts/connectedAccountCatalogStore';
import { isOwnedQualifiedConnectedAccountGroupMemberV4 } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { connectedEntitySubjectKeyV1 } from '@happier-dev/protocol/connect/connectedAccountPresentationRowsV1';
import { loadConnectedAccountLabels, nameConnectedAccounts } from '@/settings/connected/connectedAccountNames';
import type { resolveCatalogAgentConnectedAccountServiceIds } from '@/agent/catalog/registry';
import type { SavedSecretOperationContextV1 } from '@/settings/secrets/hydrateSavedSecretCatalog';
import type { getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import type { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import type { projectSpawnMcpServersPreviewInventory } from '@happier-dev/session-core/state';
import type { createCliSettingsCatalogServices } from '../settingsCatalogServices';
import { encodeScmDiffSummaryModelOverride, readScmDiffSummaryRunnerCatalogId, readScmDiffSummaryRunnerChoice, ScmDiffSummaryModelCatalogObservationV1Schema } from '@happier-dev/protocol/actions/settings/scmDiffSummarySettings';
import {
  type SessionMetadataCryptoContext,
} from '@/session/transport/encryption/sessionEncryptionContext';

import { createMachineInventoryProbe } from './probeMachineInventory';
import type { CliOriginalAccountMachineActionDispatch } from './machineTransport';
import { loadCurrentBundledPluginLocatorResult } from '@/plugins/projection/registry/builtIn/locators';
import { readRequesterAccountActionContext, resolveRequesterSavedSecretActionCustody } from '@/daemon/sessionEncryption/requesterAccountActionContext';

type ModelInventoryItem = Readonly<{
  id: string;
  label: string;
  description?: string;
  searchRank?: number;
}>;

type ModeInventoryItem = Readonly<{
  id: string;
  label: string;
  description?: string;
}>;

function normalizeStringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeStringValueOrNull(value: unknown): string | null {
  const normalized = normalizeStringValue(value);
  return normalized.length > 0 ? normalized : null;
}

function modelInventoryItemFromModel(entry: Readonly<{
  id?: unknown;
  name?: unknown;
  description?: unknown;
  searchRank?: unknown;
}>): ModelInventoryItem | null {
  const modelId = normalizeStringValue(entry.id);
  if (!modelId) return null;
  const label = normalizeStringValue(entry.name) || modelId;
  const description = normalizeStringValue(entry.description);
  const searchRank = entry.searchRank === undefined ? undefined : AgentModelSearchRankSchema.safeParse(entry.searchRank).data;
  return {
    id: modelId,
    label,
    ...(description ? { description } : {}),
    ...(searchRank !== undefined ? { searchRank } : {}),
  };
}

function modelInventoryItemsFromProbeResult(result: ProbedAgentModelsResult): readonly ModelInventoryItem[] {
  return result.availableModels
    .map((entry) => modelInventoryItemFromModel(entry))
    .filter((entry): entry is ModelInventoryItem => entry !== null);
}

function modelInventoryItemsFromSessionModels(models: readonly Parameters<typeof modelInventoryItemFromModel>[0][]): readonly ModelInventoryItem[] {
  return [
    { id: 'default', label: 'Default' },
    ...models
      .map((entry) => modelInventoryItemFromModel(entry))
      .filter((entry): entry is ModelInventoryItem => entry !== null),
  ];
}

function modeInventoryItemFromMode(entry: Readonly<{
  id?: unknown;
  name?: unknown;
  description?: unknown;
}>): ModeInventoryItem | null {
  const modeId = normalizeStringValue(entry.id);
  if (!modeId) return null;
  const label = normalizeStringValue(entry.name) || modeId;
  const description = normalizeStringValue(entry.description);
  return {
    id: modeId,
    label,
    ...(description ? { description } : {}),
  };
}

function modeInventoryItemsFromProbeResult(result: Pick<ProbedAgentModesResult, 'availableModes'>): readonly ModeInventoryItem[] {
  return result.availableModes
    .map((entry) => modeInventoryItemFromMode(entry))
    .filter((entry): entry is ModeInventoryItem => entry !== null);
}

function dedupeById<T extends Readonly<{ id: string }>>(items: readonly T[]): readonly T[] {
  return items.filter((entry, index, all) => all.findIndex((candidate) => candidate.id === entry.id) === index);
}

function limitItems<T>(items: readonly T[], limit?: number): readonly T[] {
  return items.slice(0, limit);
}

function readBackendTargetKey(args: Readonly<{ backendTargetKey?: unknown }>): string {
  return typeof args.backendTargetKey === 'string' ? args.backendTargetKey.trim() : '';
}

function readBackendTargetFromKey(backendTargetKey: string): BackendTargetRefV2 | null {
  if (!backendTargetKey) return null;
  try {
    return readBackendTargetRefV2(backendTargetKey);
  } catch {
    return null;
  }
}

async function resolveProbeAgentId(params: Readonly<{
  agentId: string;
  backendTarget: BackendTargetRefV2 | null;
}>): Promise<string> {
  if (params.backendTarget && (params.backendTarget.sourceKind === 'configured' || Boolean(params.backendTarget.configuredBackendId))) {
    const target = parseBackendTargetKeyV2(buildBackendTargetKeyV2(params.backendTarget));
    if (target.kind !== 'agent') return '';
    const { resolveSessionCreationAgentTarget } = await import('@/session/creation/resolveSessionCreationAgentTarget');
    return resolveSessionCreationAgentTarget(target)?.agentId ?? '';
  }
  return params.agentId || normalizeStringValue(params.backendTarget?.backendId);
}

function machineTargetCanUseLocalProbe(params: Readonly<{
  requestedMachineId: unknown;
  rawSession?: Readonly<{
    host?: unknown;
    machineId?: unknown;
  }> | null;
}>): boolean {
  const requestedMachineId = normalizeStringValue(params.requestedMachineId);
  if (!requestedMachineId) return true;

  const sessionMachineId = normalizeStringValue(params.rawSession?.machineId);
  const sessionHost = normalizeStringValue(params.rawSession?.host);
  if (!sessionMachineId && !sessionHost) return true;

  return requestedMachineId === sessionMachineId || requestedMachineId === sessionHost;
}

async function probeActionModelsBestEffort(params: Readonly<{
  args: Parameters<NonNullable<ActionExecutorDeps['agentsModelsList']>>[0];
  agentId: string;
  backendTarget: BackendTargetRefV2 | null;
  rawSession?: Readonly<{
    path?: unknown;
    host?: unknown;
    machineId?: unknown;
  }> | null;
  accountSettings: import('@happier-dev/protocol').AccountSettings | null;
  credentials: StoredCredentials | null;
  acpCatalogSnapshot?: AcpCatalogSnapshotV1;
  savedSecretOperationContext?: SavedSecretOperationContextV1;
}>): Promise<ProbedAgentModelsResult | ActionExecuteFailure | null> {
  const probeAgentId = await resolveProbeAgentId({
    agentId: params.agentId,
    backendTarget: params.backendTarget,
  });
  if (!probeAgentId) return null;
  const modelTarget = resolveModelProbeRuntimeTarget(probeAgentId, params.args.probe);
  if (modelTarget.kind === 'invalid') return { ok: false, errorCode: 'invalid_params', error: modelTarget.message };
  if (modelTarget.kind === 'cloud') return { ok: false, errorCode: 'machine_not_selected', error: 'Select a Machine for the Cloud model catalog.' };
  if (!machineTargetCanUseLocalProbe({
    requestedMachineId: (params.args as { machineId?: unknown }).machineId,
    rawSession: params.rawSession,
  })) {
    return null;
  }

  const probe = params.args.probe;
  const cwd = normalizeStringValue(probe?.cwd) || normalizeStringValue(params.rawSession?.path) || sessionWorkingDirectory();
  try {
    const { probeAgentModelsBestEffort } = await import('./resolveAgentProbeInventoryDeps');
    return await probeAgentModelsBestEffort({
      agentId: probeAgentId,
      ...(params.backendTarget ? { backendTarget: convertBackendTargetRefV2ToV1(params.backendTarget) } : {}),
      cwd,
      ...(probe?.timeoutMs !== undefined ? { timeoutMs: probe.timeoutMs } : {}),
      ...(probe?.runtimeDescriptorV1 ? { runtimeDescriptorV1: probe.runtimeDescriptorV1 } : {}),
      ...(probe?.bypassCache !== undefined ? { bypassCache: probe.bypassCache } : {}),
      accountSettings: params.accountSettings,
      credentials: params.credentials,
      acpCatalogSnapshot: params.acpCatalogSnapshot,
      savedSecretOperationContext: params.savedSecretOperationContext,
    });
  } catch (error) {
    const { AcpCatalogUnavailableError } = await import("@/agent/acp/catalog/configured/resolveBackend");
    if (error instanceof AcpCatalogUnavailableError) throw error;
    return null;
  }
}

async function probeActionModesBestEffort(params: Readonly<{
  args: Parameters<NonNullable<ActionExecutorDeps['agentsSessionModesList']>>[0];
  probeAgentId: string;
  backendTarget: BackendTargetRefV2 | null;
  rawSession?: Readonly<{
    path?: unknown;
  }> | null;
  accountSettings: import('@happier-dev/protocol').AccountSettings | null;
  credentials: StoredCredentials | null;
  acpCatalogSnapshot?: AcpCatalogSnapshotV1;
  savedSecretOperationContext?: SavedSecretOperationContextV1;
}>): Promise<ProbedAgentModesResult | null> {
  const { probeAgentId } = params;
  const { legacyCustomAcpCompat } = await import("@happier-dev/agents");
  if (!legacyCustomAcpCompat.isAgentLookupId(probeAgentId)) return null;

  const probe = params.args.probe;
  const cwd = normalizeStringValue(probe?.cwd) || normalizeStringValue(params.rawSession?.path) || sessionWorkingDirectory();
  try {
    const { probeAgentModesBestEffort } = await import('./resolveAgentProbeInventoryDeps');
    return await probeAgentModesBestEffort({
      agentId: probeAgentId,
      ...(params.backendTarget ? { backendTarget: convertBackendTargetRefV2ToV1(params.backendTarget) } : {}),
      cwd,
      ...(probe?.timeoutMs !== undefined ? { timeoutMs: probe.timeoutMs } : {}),
      ...(probe?.runtimeDescriptorV1 ? { runtimeDescriptorV1: probe.runtimeDescriptorV1 } : {}),
      accountSettings: params.accountSettings,
      credentials: params.credentials,
      acpCatalogSnapshot: params.acpCatalogSnapshot,
      savedSecretOperationContext: params.savedSecretOperationContext,
    });
  } catch (error) {
    const { AcpCatalogUnavailableError } = await import("@/agent/acp/catalog/configured/resolveBackend");
    if (error instanceof AcpCatalogUnavailableError) throw error;
    return null;
  }
}

async function probeActionConfigOptionsBestEffort(params: Readonly<{
  args: Parameters<NonNullable<ActionExecutorDeps['agentsConfigOptionsList']>>[0];
  agentId: string;
  backendTarget: BackendTargetRefV2 | null;
  rawSession?: Readonly<{
    path?: unknown;
    host?: unknown;
    machineId?: unknown;
  }> | null;
  accountSettings: import('@happier-dev/protocol').AccountSettings | null;
  credentials: StoredCredentials | null;
  acpCatalogSnapshot?: AcpCatalogSnapshotV1;
  savedSecretOperationContext?: SavedSecretOperationContextV1;
}>): Promise<ProbedAgentConfigOptionsResult | null> {
  const probeAgentId = await resolveProbeAgentId({
    agentId: params.agentId,
    backendTarget: params.backendTarget,
  });
  if (!probeAgentId) return null;
  if (!machineTargetCanUseLocalProbe({
    requestedMachineId: (params.args as { machineId?: unknown }).machineId,
    rawSession: params.rawSession,
  })) {
    return null;
  }

  const probe = params.args.probe;
  const cwd = normalizeStringValue(probe?.cwd) || normalizeStringValue(params.rawSession?.path) || sessionWorkingDirectory();
  try {
    const { probeAgentConfigOptionsBestEffort } = await import('./resolveAgentProbeInventoryDeps');
    return await probeAgentConfigOptionsBestEffort({
      agentId: probeAgentId,
      ...(params.backendTarget ? { backendTarget: convertBackendTargetRefV2ToV1(params.backendTarget) } : {}),
      cwd,
      ...(probe?.timeoutMs !== undefined ? { timeoutMs: probe.timeoutMs } : {}),
      ...(probe?.runtimeDescriptorV1 ? { runtimeDescriptorV1: probe.runtimeDescriptorV1 } : {}),
      accountSettings: params.accountSettings,
      credentials: params.credentials,
      acpCatalogSnapshot: params.acpCatalogSnapshot,
      savedSecretOperationContext: params.savedSecretOperationContext,
    });
  } catch (error) {
    const { AcpCatalogUnavailableError } = await import("@/agent/acp/catalog/configured/resolveBackend");
    if (error instanceof AcpCatalogUnavailableError) throw error;
    return null;
  }
}

export function createCliActionInventoryDeps(params: Readonly<{
  machineRecipesRead?: ActionExecutorDeps['machineRecipesRead'];
  localMachineId?: string;
  /** Only the computer's own daemon has it; a person's device that names a computer doesn't become it. */
  machineActionDirectTargetTransport?: import('./types').CliActionDepsParams['machineActionDirectTargetTransport'];
  projectModelsForAccount?: import('./types').CliActionDepsParams['projectModelsForAccount'];
  readHomeDomainAction?: () => ActionExecutorDeps['homeDomainAction'];
  /** Lazy because the Machine inventory owner is composed after the Account catalog owner. */
  getReviewReadinessDeps?: (catalog: AcpCatalogSnapshotV1) => Pick<ActionExecutorDeps, 'machinesAgentsList' | 'agentsConnectedDefaultRoutesRead'>;
  token: string;
  serverId?: string;
  /** Portable Home identity: the server id published to Action outputs that other Machines consume. */
  serverIdentityId?: string;
  serverHttpBaseUrl?: string;
  credentials?: StoredCredentials;
  readOwnedMachine?: import('./types').CliActionDepsParams['readOwnedMachine'];
  savedSecretOperationContext?: SavedSecretOperationContextV1;
  getSessionRoleContext?: () => import('@/session/roles/sessionRoleContext').SessionRoleContext;
  authorizeConnectedAccountRequest?: (context: ActionExecutorContext | undefined,
    request: Readonly<{ method: string; path: string; body?: unknown }>) => Readonly<Record<string, string>> | null;
  sessionId: string;
  rawSession?: Readonly<{
    metadata?: unknown;
    metadataLayoutVersion?: unknown;
    path?: unknown;
    host?: unknown;
    machineId?: unknown;
  }> | null;
  readCurrentSessionMetadata?: () => Promise<Record<string, unknown> | null>;
  resolveTransportForSession?: Parameters<typeof createCliBoundSessionMetadataReader>[0]['resolveTransportForSession'];
  /** Existing exact-Machine transport, backed by the daemon's retained Provider services. */
  callMachineAction?: (input: Readonly<{
    machineId: string;
    serverId?: string;
    method: string;
    request: unknown;
    signal?: AbortSignal;
    context?: ActionExecutorContext;
    effectActionId?: string;
    exactMachine?: true;
    timeoutMs?: number | null;
  }>) => Promise<unknown>;
  dispatchOriginalAccountMachineAction?: CliOriginalAccountMachineActionDispatch;
}> & SessionMetadataCryptoContext) {
  const metadataReaders = new Map<string, (signal?: AbortSignal) => Promise<Record<string, unknown> | null>>();
  if (params.readCurrentSessionMetadata) metadataReaders.set(params.sessionId, params.readCurrentSessionMetadata);

  const readSessionMetadataForId = async (
    sessionId: string, signal?: AbortSignal, retain = true,
  ): Promise<Record<string, unknown> | null> => {
    const normalizedSessionId = String(sessionId ?? '').trim();
    if (!normalizedSessionId) return null;

    let read = retain ? metadataReaders.get(normalizedSessionId) : undefined;
    if (!read) {
      const { createCliBoundSessionMetadataReader } = await import("../resolveCliActionCallerSession");
      read = createCliBoundSessionMetadataReader({
        ...(normalizedSessionId === params.sessionId ? params : {
          token: params.token, credentials: params.credentials, mode: 'plain' as const, ctx: null,
        }),
        sessionId: normalizedSessionId,
        resolveTransportForSession: params.resolveTransportForSession ?? (async (id) => {
          const { resolveSessionTransportContext } = await import("@/session/services/resolveSessionTransportContext");
          return params.credentials
          ? resolveSessionTransportContext({ reason: 'session-action', credentials: params.credentials, idOrPrefix: id }) : { ok: false };
        }),
      });
      if (retain) metadataReaders.set(normalizedSessionId, read);
    }
    return await read(signal);
  };

  const acpSnapshotUnavailable = async (
    reason: 'not-authenticated' | 'scope-retired' | 'source-stale' | 'account-settings-unavailable',
  ) => {
    const { AcpCatalogUnavailableError } = await import("@/agent/acp/catalog/configured/resolveBackend");
    const error = new AcpCatalogUnavailableError(reason);
    return Object.assign(error, {
      ok: false, errorCode: error.code, error: error.code,
      failureCause: {
        phase: `acp_catalog.snapshot.${reason.replaceAll('-', '_')}`,
        errorClass: 'Error', errorCode: error.code, httpStatus: null, nativeErrorReason: reason,
      } satisfies ActionFailureCauseV1,
    } satisfies ActionExecuteFailure);
  };

  const readAccountSettings = async (operation = params.savedSecretOperationContext,
    first?: Pick<Parameters<typeof import("@/settings/accountSettings/resolveAvailableAccountSettings").resolveAvailableAccountSettings>[0], 'waitForFirstRead' | 'signal'>): Promise<import('@happier-dev/protocol').AccountSettings | null> => {
    if (operation) {
      if (!await operation.isCurrent()) {
        throw await acpSnapshotUnavailable('scope-retired');
      }
      const snapshot = operation.readSnapshot();
      return snapshot && snapshot.source !== 'none' ? snapshot.settings : null;
    }
    const { resolveAvailableAccountSettings } = await import("@/settings/accountSettings/resolveAvailableAccountSettings");
    return await resolveAvailableAccountSettings({
      credentials: params.credentials ?? null, ...first,
    });
  };

  const probeMachineInventory = createMachineInventoryProbe(params);

  const acpServerHttpBaseUrl = params.savedSecretOperationContext?.serverHttpBaseUrl
    ?? params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl();
  const readAcpCatalogSnapshot = async (signal?: AbortSignal) => runWithServerHttpBaseUrl(acpServerHttpBaseUrl, async () => {
    const operation = params.savedSecretOperationContext;
    const credentials = params.credentials ?? operation?.credentials;
    if (!credentials) throw await acpSnapshotUnavailable('not-authenticated');
    if (operation?.settingsWithheld) {
      // This computer can't open the person's Settings or their own Agent definitions. Its built-in Agents still answer.
      const { createWithheldRequesterAccountSettings } = await import("@/settings/accountSettings/withheldRequesterAccountSettings");
      const assertCurrent = async () => {
        if (!await operation.isCurrent(signal)) throw await acpSnapshotUnavailable('scope-retired');
      };
      await assertCurrent();
      return { account: createWithheldRequesterAccountSettings(credentials, 0), assertCurrent,
        catalog: { status: 'unavailable', reason: 'encryption-material-unavailable' } satisfies AcpCatalogSnapshotV1 };
    }
    // The catalog below refuses without settings, so a process that has just begun waits for its first read.
    await readAccountSettings(operation, { waitForFirstRead: true, ...(signal ? { signal } : {}) });
    const [{ refreshActiveAcpCatalog }, { getActiveAccountSettingsSnapshotLifetimeToken, getActiveAccountSettingsSnapshot }, { resolveAccountSettingsScopeKey }] = await Promise.all([import("@/agent/acp/catalog/hydrateAcpCatalog"), import("@/settings/accountSettings/activeAccountSettingsSnapshot"), import("@/settings/accountSettings/accountSettingsScopeKey")]);
    const scopeKey = resolveAccountSettingsScopeKey(credentials);
    const lifetimeToken = getActiveAccountSettingsSnapshotLifetimeToken();
    const snapshot = () => operation ? operation.readSnapshot() : getActiveAccountSettingsSnapshot();
    let observedCatalog: AcpCatalogSnapshotV1 | undefined;
    const assertCurrent = async () => {
      signal?.throwIfAborted();
      const { getActiveAccountSettingsSnapshotLifetimeToken } = await import("@/settings/accountSettings/activeAccountSettingsSnapshot");
      if (operation && !await operation.isCurrent() || snapshot()?.scopeKey !== scopeKey
        || !operation && getActiveAccountSettingsSnapshotLifetimeToken() !== lifetimeToken) {
        throw await acpSnapshotUnavailable('scope-retired');
      }
      if (observedCatalog && snapshot()?.acpCatalog !== observedCatalog) {
        throw await acpSnapshotUnavailable('source-stale');
      }
    };
    await assertCurrent();
    const catalog = await refreshActiveAcpCatalog({ credentials, signal, operationContext: operation });
    observedCatalog = catalog;
    await assertCurrent();
    const account = snapshot();
    if (!account || account.source === 'none') throw await acpSnapshotUnavailable('account-settings-unavailable');
    return { account, catalog, assertCurrent };
  });
  const readAcpInventorySnapshot = async (signal?: AbortSignal) => {
    const captured = await readAcpCatalogSnapshot(signal);
    const { requireReadyAcpCatalog } = await import("@/agent/acp/catalog/configured/resolveBackend");
    return { ...captured, catalog: requireReadyAcpCatalog(captured.catalog) };
  };

  const readCurrentSessionValue = async (key: 'path' | 'host' | 'machineId'): Promise<string | null> => {
    const readValue = key === 'path' ? readWorkspacePathSpellingV1 : normalizeStringValue;
    const rawValue = params.rawSession?.metadataLayoutVersion === undefined || params.rawSession?.metadataLayoutVersion === 0
      ? params.rawSession?.[key] : undefined;
    const currentValue = readValue(rawValue);
    if (currentValue) return currentValue;
    const metadata = await readSessionMetadataForId(params.sessionId);
    return readValue(metadata?.[key]) || null;
  };

  const readCurrentSessionWorkspace = async () => ({
    path: await readCurrentSessionValue('path'),
    host: await readCurrentSessionValue('host'),
    machineId: await readCurrentSessionValue('machineId'),
  });

  return {
    machineRecipesRead: params.machineRecipesRead ?? (async (args, context) => {
      const unavailable = { ok: false as const, errorCode: 'unavailable', error: 'unavailable' };
      if (args.offerings) {
        context.signal?.throwIfAborted();
        return { entries: loadCurrentBundledPluginLocatorResult().loadedPlugins.flatMap(plugin =>
          (plugin.manifest.contributes.machineRecipes ?? []).map(definition => ({
            id: buildQualifiedPluginContributionKey({ pluginId: plugin.pluginId, localId: definition.id }),
            pluginId: plugin.pluginId, pluginVersion: plugin.manifest.version, definition,
          }))) };
      }
      if (!params.callMachineAction) return unavailable;
      try {
        const raw = await params.callMachineAction({ machineId: args.machineId, serverId: args.homeId,
          method: RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE,
          request: { machineId: args.machineId, selection: 'machineRecipes',
            ...(args.recipeRefs === undefined ? {} : { recipeRefs: args.recipeRefs }) }, context,
          ...(context.signal ? { signal: context.signal } : {}),
        });
        context.signal?.throwIfAborted();
        const response = DaemonContributionRegistryProjectionDescribeResponseSchema.safeParse(raw);
        const family = response.success ? response.data.projection.familiesById.machineRecipes : undefined;
        return family?.family === 'machineRecipes' && response.success
          ? { entries: Object.values(family.entriesById),
            ...(response.data.machineRecipeTarget === undefined ? {} : { target: response.data.machineRecipeTarget }) }
          : unavailable;
      } catch {
        context.signal?.throwIfAborted();
        return unavailable;
      }
    }),
    pathsListRecent: async (args) => {
      const currentPath = await readCurrentSessionValue('path');
      const currentMachineId = await readCurrentSessionValue('machineId');
      const requestedMachineId = normalizeStringValue((args as { machineId?: unknown }).machineId);
      const canUseCurrentPath = Boolean(
        currentPath
        && (!requestedMachineId || !currentMachineId || requestedMachineId === currentMachineId),
      );
      const items = canUseCurrentPath && currentPath
        ? [{
            id: currentPath,
            value: currentPath,
            path: currentPath,
            label: currentPath,
            ...(currentMachineId ? { machineId: currentMachineId } : {}),
            current: true,
          }]
        : [];
      return {
        items: limitItems(items, args.limit),
      };
    },
    machineDetail: async ({ machineId }, context) => {
      return runWithServerHttpBaseUrl(params.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(), async () => {
        const { ApiClient } = await import('@/api/api');
        const { MachineContentKeyUnavailableError } = await import('@/api/machine/machineDataEncryptionKey');
        const { projectMachineDetail } = await import('@happier-dev/protocol/actions/specs/machine/discovery');
        const authorization = context.externalActionExecutionAuthorization;
        const credentials = params.credentials;
        if (!authorization && !params.readOwnedMachine && !credentials) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
        const options = { signal: context.signal };
        try {
          const machine = authorization
            ? await ApiClient.getRequesterMachine(machineId, { ...options, authorization })
            : params.readOwnedMachine
              ? await params.readOwnedMachine(machineId, options)
              : credentials ? await (await ApiClient.create(credentials)).getMachine(machineId, options) : null;
          context.signal?.throwIfAborted();
          if (!machine) return { ok: false, errorCode: 'machine_not_found', error: 'machine_not_found' };
          return projectMachineDetail(machine);
        } catch (error) {
          if (!(error instanceof MachineContentKeyUnavailableError)) throw error;
          return { ok: false, errorCode: error.code, error: error.code };
        }
      });
    },
    machinesList: async (args, context) => {
      const [{ configuration }, { listCurrentAccountMachines }] = await Promise.all([import("@/configuration"), import("@/api/machine/resolveCurrentAccountMachineTarget")]);
      // The listed Machines belong to this credential's Home. Publish its portable identity, not this
      // CLI home's profile id, which another Machine on the same Home spells differently.
      const serverId = params.serverIdentityId ?? args.serverId ?? params.serverId ?? configuration.activeServerId;
      const authorization = context?.externalActionExecutionAuthorization;
      const apiWorkflow = authorization && !('authentication' in authorization.binding) && readAcceptedWorkflowRunId(authorization);
      if (apiWorkflow && !authorization?.requesterHttpProjection) {
        return { ok: false, errorCode: 'requester_account_context_unavailable',
          error: 'requester_account_context_unavailable', effectAttempted: false } satisfies ActionExecuteFailure;
      }
      const credentials = authorization ? readRequesterAccountActionContext(authorization)?.credentials : params.credentials;
      const items = (await listCurrentAccountMachines({ token: params.token, credentials, authorization,
        effectActionId: apiWorkflow ? MACHINE_LIST_ACTION_ID_V1 : authorization?.binding.actionId ?? MACHINE_LIST_ACTION_ID_V1,
        signal: context?.signal,
        serverHttpBaseUrl: params.serverHttpBaseUrl,
        ...(args.sharedWithTeamId ? { sharedWithTeamId: args.sharedWithTeamId } : {}) })).map((machine) => ({
        serverId, id: machine.id, value: machine.id, label: machine.label, machineId: machine.id,
        installationId: machine.installationId,
        kind: machine.kind, active: machine.active,
        ...(machine.activeAt === undefined ? {} : { activeAt: machine.activeAt }),
        revokedAt: machine.revokedAt, replacedByMachineId: machine.replacedByMachineId,
        ...(machine.platform === undefined ? {} : { platform: machine.platform }),
        ...(machine.arch === undefined ? {} : { arch: machine.arch }),
        ...(machine.homeDir === undefined ? {} : { homeDir: machine.homeDir }),
        ...(machine.access ? { access: machine.access } : {}),
        ...(machine.deploymentApp === undefined ? {} : { deploymentApp: machine.deploymentApp }),
        ...(machine.sharedWithTeamScope ? { sharedWithTeamScope: machine.sharedWithTeamScope } : {}),
      }));
      return {
        items: limitItems(items, args.limit),
      };
    },
    deploymentSuggestionTargets: async () => {
      const [{ listDeploymentTargetsV1, projectDeploymentSuggestionTargetsV1 }, { readCurrentContributionRegistry }] = await Promise.all([
        import('@happier-dev/deployments'), import('@/agent/catalog/snapshot'),
      ]);
      const registry = readCurrentContributionRegistry();
      return projectDeploymentSuggestionTargetsV1(listDeploymentTargetsV1(registry.deploymentTargets), registry.activationTargets);
    },
    deploymentSuggestionForges: async (context) => {
      const [{ acquireAuthoritativePluginRuntimeRegistryLease }, { listPublishCapableForgesV1 }] = await Promise.all([
        import('@/plugins/runtime/reload/runtimeLease'), import('@/scm/hostingProviders/hostRegistry'),
      ]);
      context.signal?.throwIfAborted();
      const lease = await acquireAuthoritativePluginRuntimeRegistryLease({});
      try {
        await lease.registry.activateContributionsOnDemand((lease.registry.contributes.scmHostingProviders ?? []).flatMap(entry =>
          entry.pluginId ? [{ pluginId: entry.pluginId, family: 'scmHostingProviders' as const, localId: entry.definition.id }] : []));
        context.signal?.throwIfAborted();
        return listPublishCapableForgesV1(lease.registry);
      } finally { await lease.release(); }
    },
    serversList: async (args) => {
      const { listServerProfiles } = await import("@/server/serverProfiles");
      const profiles = await listServerProfiles();
      const items = profiles
        .map((profile) => ({
          id: profile.id,
          // The option value lands in cross-Machine inputs (`executionTarget.serverId`): use the Home
          // identity an exact descriptor proved; the local profile id stays as `id`.
          value: (profile.homeConnectionDescriptorAuthority === 'exact'
            ? profile.homeConnectionDescriptor?.homeServerIdentityId : undefined) ?? profile.id,
          label: profile.name,
          serverUrl: profile.serverUrl,
          ...(profile.localServerUrl ? { localServerUrl: profile.localServerUrl } : {}),
          webappUrl: profile.webappUrl,
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
      return {
        items: limitItems(items, args.limit),
      };
    },
    readAccountAcpCatalog: async ({ signal }) => {
      try {
        const captured = await readAcpCatalogSnapshot(signal);
        await captured.assertCurrent();
        return captured.catalog;
      } catch (error) {
        const { AcpCatalogUnavailableError } = await import("@/agent/acp/catalog/configured/resolveBackend");
        if (error instanceof AcpCatalogUnavailableError) return { status: 'unavailable', reason: error.reason };
        throw error;
      }
    },
    reviewEnginesList: async (query, context = {}) => {
      const { sessionId, machineId, includeDisabled, engineIds, includeNarrationCapabilities,
        scope, profileSelections, includeExecutionRunProfiles, requireNativeStartReadiness } = query;
      // A person's own device asks the computer that runs the Session: only that one knows its engines.
      const sessionMachineId = sessionId && !context.externalActionExecutionAuthorization
        ? normalizeStringValue((await readSessionMetadataForId(sessionId, context.signal))?.machineId) : '';
      if (sessionMachineId && sessionMachineId !== params.machineActionDirectTargetTransport?.machineId) {
        const answer = await params.dispatchOriginalAccountMachineAction?.({ actionId: REVIEW_ENGINES_LIST_ACTION_ID_V1,
          machineId: sessionMachineId, context: { ...context, actionRequestId: randomUUID() },
          input: { ...query, sessionId: null, machineId: sessionMachineId },
          ...(context.signal ? { signal: context.signal } : {}) });
        if (answer) {
          if (!answer.ok) throw Object.assign(new Error(answer.error), answer);
          return ReviewEngineInventorySchema.parse(answer.result);
        }
      }
      const captured = await readAcpCatalogSnapshot(context.signal);
      const selectedMachineId = machineId ?? params.localMachineId;
      const authorization = context.externalActionExecutionAuthorization;
      const requester = readRequesterAccountActionContext(authorization);
      const projectDirectory = context.externalActionTarget?.kind === 'machine' ? context.externalActionTarget.project?.directory : undefined;
      let sessionPath: Promise<string | null> | undefined;
      const { resolveCliEngineRegistry } = await import('@/agent/runtime/registry/engineRegistry');
      const registry = await resolveCliEngineRegistry();
      const profileCatalog = await registry.resolveExecutionRunProfileCatalog({
        resolveAgentIdentity: agentId => registry.contributions.agentDefinitionsById.get(agentId)?.identity ?? null,
      });
      const inventory = await (await import('./buildReviewEngineInventoryItemsLazy')).buildReviewEngineInventoryItemsLazy({
        includeDisabled,
        engineIds,
        includeNarrationCapabilities,
        requireNativeStartReadiness,
        scope,
        profileSelections,
        accountSettings: captured.account.settings,
        acpCatalogSnapshot: captured.catalog,
        registrySnapshot: registry.contributions,
        profileCatalog,
        signal: context.signal,
        readNativeOfferedModel: async (input, signal) => {
          const request = { ...input, cwd: projectDirectory ?? (sessionId ? await (sessionPath ??= readCurrentSessionValue('path')) : null) ?? input.cwd };
          const [{ resolveExecutionRunRuntimeBackendId }, { findNativeExecutionRunOfferedModel, readNativeExecutionRunOfferedModel }] = await Promise.all([
            import('@/agent/runtime/bridges/executionRun/backendTargets'),
            import('@/agent/runtime/bridges/executionRun/structuredOutputAdmission'),
          ]);
          const agentId = resolveExecutionRunRuntimeBackendId(request.backendTarget);
          if (selectedMachineId && selectedMachineId !== params.localMachineId) {
            const observation = await probeMachineInventory({
              args: { agentId, machineId: selectedMachineId, probe: { cwd: request.cwd }, signal },
              agentId, backendTarget: readBackendTargetRefV2(request.backendTarget), context,
              method: 'probeModels', schema: AgentModelsProbeObservationSchema,
            });
            return observation && !('ok' in observation) && observation.source !== 'unavailable'
              ? findNativeExecutionRunOfferedModel(observation.availableModels, request.modelId) : undefined;
          }
          if (requester?.readNativeOfferedModel) return requester.readNativeOfferedModel(request, signal);
          if (authorization && authorization.binding.accountId !== authorization.binding.custodianAccountId) return undefined;
          const { withAgentPreflightCatalog } = await import('@/capabilities/probes/withAgentPreflightCatalog');
          return await withAgentPreflightCatalog({ agentId, signal }, catalog => readNativeExecutionRunOfferedModel({
            ...request, ...catalog, signal, accountSettings: captured.account.settings,
            promptCredentials: params.savedSecretOperationContext?.credentials ?? params.credentials,
            preflightDependencies: { savedSecretOperationContext: params.savedSecretOperationContext },
          }));
        },
        ...(selectedMachineId ? { readProviderOfferedModel: async (ref) => {
          const request = { machineId: selectedMachineId, agentTargetKey: ref.agentTargetKey,
            sourceConnectionId: ref.providerConnectionId ?? undefined, currentSelection: ref, mode: 'picker' as const,
            refreshPolicy: 'current_only' as const };
          const response = params.projectModelsForAccount && selectedMachineId === params.localMachineId
            ? await params.projectModelsForAccount(request, context)
            : context.externalActionExecutionAuthorization ? undefined : await params.callMachineAction?.({
              machineId: selectedMachineId, serverId: context.serverId ?? undefined, method: RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION,
              request, context, exactMachine: true, signal: context.signal,
            });
          const projection = DaemonProviderModelProjectionResponseV1Schema.safeParse(response);
          if (!projection.success || projection.data.status !== 'success' || projection.data.agentTargetKey !== ref.agentTargetKey) return undefined;
          const row = projection.data.groups.find(group => group.connectionId === ref.providerConnectionId)?.rows
            .find(row => row.ref.modelId === ref.modelId && row.descriptor.id === ref.modelId);
          const compatibility = row?.compatibility.result;
          return row && compatibility && compatibility.status !== 'incompatible'
            ? { model: row.descriptor, endpointProtocol: compatibility.selectedProtocol } : undefined;
        } } : {}),
        ...(selectedMachineId && params.getReviewReadinessDeps ? {
          readReadiness: targets => readAgentTargetReadinessV1(params.getReviewReadinessDeps!(captured.catalog), selectedMachineId,
            targets.map(target => parseBackendTargetKeyV2(target)), context),
        } : {}),
      });
      const executionRunProfiles = includeExecutionRunProfiles
        ? (await import('@/agent/executionRuns/profiles/projectExecutionRunProfileDescriptors'))
          .projectExecutionRunProfileDescriptors(profileCatalog, sessionId)
        : undefined;
      await captured.assertCurrent();
      return { sessionId, ...inventory, ...(executionRunProfiles ? { executionRunProfiles } : {}) };
    },
    agentsBackendsList: async (args) => {
      const credentials = params.credentials;
      const heldCatalog = credentials?.heldWorkflowRun
        ? (await import('../workflowMaterializationHost')).readAdmittedWorkflowAcpCatalog(credentials) : undefined;
      const captured = heldCatalog ? undefined : await readAcpCatalogSnapshot();
      const agentCatalogSnapshot = params.getSessionRoleContext?.().readAgentCatalogSnapshot?.()
        ?? await (await import('@/agent/catalog/snapshot')).readAdmittedAgentCatalogSnapshotForRequest();
      const items = await (await import('./buildAgentBackendInventoryItemsLazy')).buildAgentBackendInventoryItemsLazy({
        limit: args.limit,
        includeDisabled: (args as { includeDisabled?: boolean }).includeDisabled === true,
        sessionCreateOnly: args.sessionCreateOnly,
        accountSettings: captured?.account.settings,
        acpCatalogSnapshot: heldCatalog ?? captured?.catalog,
        agentCatalogSnapshot,
      });
      await captured?.assertCurrent();
      return { items };
    },
    agentsConnectedDefaultRoutesRead: async ({ agentIds, signal }, context) => {
      const settings = await readAccountSettings();
      if (!settings) return {};
      const { readAgentConnectedDefaultRoutes } = await import('@/session/services/agentConnectedDefaultRoutes');
      const { dispositions } = await readAgentConnectedDefaultRoutes({ agentIds,
        credentials: params.savedSecretOperationContext?.credentials ?? params.credentials,
        operationContext: params.savedSecretOperationContext,
        authorizeRequest: params.authorizeConnectedAccountRequest
          ? request => params.authorizeConnectedAccountRequest!(context, request) : undefined,
        ...(signal ? { signal } : {}) });
      return Object.fromEntries([...dispositions].map(([agentId, disposition]) => [agentId, disposition.kind]));
    },
    agentsModelsList: async (args, context) => {
      // Admitted requester custody reads the requester's own launch credential
      // metadata, as Session launch does. Without it, reads stay signed under
      // this root, which Home limits to the default-auth purposes row.
      const requester = readRequesterAccountActionContext(context?.externalActionExecutionAuthorization)?.savedSecretOperationContext;
      const readCatalogSettings = () => readAccountSettings(requester);
      const catalogInput = () => {
        const callMachineAction = params.callMachineAction;
        const callCatalogMachineAction: Parameters<typeof createCliSettingsCatalogServices>[0]['callMachineAction'] =
          callMachineAction ? request => callMachineAction({ ...request, context }) : undefined;
        if (requester) {
          return { credentials: requester.credentials, savedSecretOperationContext: requester,
            serverHttpBaseUrl: requester.serverHttpBaseUrl, machineId: args.machineId,
            serverId: args.serverId ?? params.serverId, signal: args.signal, callMachineAction: callCatalogMachineAction };
        }
        const homeDomainAction = params.readHomeDomainAction?.();
        return {
          credentials: params.savedSecretOperationContext?.credentials ?? params.credentials,
          savedSecretOperationContext: params.savedSecretOperationContext,
          serverHttpBaseUrl: acpServerHttpBaseUrl,
          authorizeConnectedAccountRequest: params.authorizeConnectedAccountRequest
            ? (request: Parameters<NonNullable<typeof params.authorizeConnectedAccountRequest>>[1]) =>
                params.authorizeConnectedAccountRequest!(context, request) : undefined,
          machineId: args.machineId,
          callMachineAction: callCatalogMachineAction,
          ...(homeDomainAction ? { homeDomainAction: ((request) => homeDomainAction({ ...request, context: {
            ...request.context, ...context,
          } })) satisfies NonNullable<ActionExecutorDeps['homeDomainAction']> } : {}),
          serverId: args.serverId ?? params.serverId,
          signal: args.signal,
        };
      };
      if (args.purpose === 'llm_task_runner') {
        if (!args.task || !args.machineId || args.machineId !== params.localMachineId) return { items: [], source: 'unavailable' };
        const { resolveLlmTaskRunnerOnThisMachine, readLlmTaskRunnerCandidatesOnThisMachine } = await import('@/agent/executionRuns/tasks/llmTaskRunner');
        const { projectLlmTaskRunnerResolutionWireV1 } = await import('@happier-dev/protocol/llm/tasks/llmTaskRunnerSelection');
        // Exactly the read a task run makes on this machine, so "Auto — currently X" is what runs.
        const resolution = await resolveLlmTaskRunnerOnThisMachine({ task: args.task, choice: args.choice,
          ...(args.sessionAgentTargetKey ? { sessionAgentTargetKey: args.sessionAgentTargetKey } : {}),
          readCandidates: async () => {
            const settings = await readCatalogSettings();
            return settings ? readLlmTaskRunnerCandidatesOnThisMachine(catalogInput(), settings) : { candidates: [], unavailableAgents: [] };
          }, ...(args.signal ? { signal: args.signal } : {}) });
        return { items: [], llmTaskRunner: projectLlmTaskRunnerResolutionWireV1(resolution) };
      }
      if (args.purpose === 'scm_diff_summary') {
        if (!args.machineId || args.machineId !== params.localMachineId) return { items: [], source: 'unavailable' };
        const settings = await readCatalogSettings();
        if (!settings) return { items: [], source: 'unavailable' };
        const { createCliSettingsCatalogServices } = await import("../settingsCatalogServices");
        const services = createCliSettingsCatalogServices(catalogInput());
        const catalog = await services.readScmDiffSummaryCatalog!(settings,
          args.modelSelector ? encodeScmDiffSummaryModelOverride(args.modelSelector) : readScmDiffSummaryRunnerCatalogId(readScmDiffSummaryRunnerChoice(settings)),
          { includeConfigured: true, discoveryTargetKey: args.discoveryTargetKey });
        const current = await readCatalogSettings();
        if (!catalog || !current || !catalog.isCurrent(current) || !await services.isCurrent()) return { items: [], source: 'unavailable' };
        return { items: [], scmDiffSummaryCatalog: ScmDiffSummaryModelCatalogObservationV1Schema.parse({ profiles: catalog.profiles,
          automaticProfiles: catalog.automaticProfiles, discoveryTargetKeys: catalog.discoveryTargetKeys,
          ...(catalog.unavailableReason ? { unavailableReason: catalog.unavailableReason } : {}),
          ...(catalog.unavailableTargets?.length ? { unavailableTargets: catalog.unavailableTargets } : {}),
          ...(catalog.probeFailures?.length ? { probeFailures: catalog.probeFailures } : {}) }) };
      }
      const agentId = args.agentId;
      const backendTargetKey = typeof (args as { backendTargetKey?: unknown }).backendTargetKey === 'string'
        ? (args as { backendTargetKey?: string }).backendTargetKey?.trim() ?? ''
        : '';
      const normalizedAgentId = String(agentId ?? '').trim();
      const backendTarget = backendTargetKey
        ? (() => {
            try {
              return readBackendTargetRefV2(backendTargetKey);
            } catch {
              return null;
            }
          })()
        : null;
      const usesConfiguredCompatBackend = backendTarget?.sourceKind === 'configured' || Boolean(backendTarget?.configuredBackendId);
      const usesMachineProbe = Boolean(args.machineId);
      const captured = usesConfiguredCompatBackend && !usesMachineProbe ? await readAcpInventorySnapshot(args.signal) : null;
      const sessionId = readCliActionBoundSessionId(params.sessionId)
        ?? readCliActionBoundSessionId(context?.defaultSessionId ?? '');
      const sessionMetadata = !usesMachineProbe && sessionId
        ? await readSessionMetadataForId(sessionId, context?.signal, sessionId === params.sessionId) : null;
      const modelState = readSessionModelCatalogV1(sessionMetadata);
      const sessionModels = modelState && (
          (normalizedAgentId && areSameAgentRoutingIdentity(modelState.agentId, normalizedAgentId))
          || (usesConfiguredCompatBackend && (
            areSameAgentRoutingIdentity(modelState.agentId, 'customAcp')
            || isLegacyConfiguredAcpFlavorCarrier(modelState.agentId)
          ))
      ) ? modelState.availableModels : null;
      const metadataItems = sessionModels
        ? modelInventoryItemsFromSessionModels(sessionModels)
        : [{ id: 'default', label: 'Default' }];

      const probeResult = usesMachineProbe ? await (async (): Promise<ProbedAgentModelsResult | ActionExecuteFailure | null> => {
        // Configured targets have no public runtime id. Match the native
        // observation using the same probe identity as the local catalog path.
        const probeAgentId = await resolveProbeAgentId({ agentId: normalizedAgentId, backendTarget });
        if (!probeAgentId) return null;
        const unavailable: ProbedAgentModelsResult = {
          agentId: probeAgentId, availableModels: [], supportsFreeform: false, source: 'unavailable',
        };
        const observation = await probeMachineInventory({ args, context, agentId: probeAgentId, backendTarget,
          method: 'probeModels', schema: AgentModelsProbeObservationSchema });
        if (!observation) return unavailable;
        if ('ok' in observation) return observation;
        return { ...observation, agentId: probeAgentId, source: observation.source ?? 'dynamic' };
      })() : await probeActionModelsBestEffort({
        args,
        agentId: normalizedAgentId,
        backendTarget,
        rawSession: sessionId === params.sessionId ? await readCurrentSessionWorkspace() : sessionMetadata ?? null,
        accountSettings: captured?.account.settings ?? await readAccountSettings(),
        credentials: params.savedSecretOperationContext?.credentials ?? params.credentials ?? null,
        acpCatalogSnapshot: captured?.catalog,
        savedSecretOperationContext: params.savedSecretOperationContext,
      });
      if (probeResult && 'ok' in probeResult) return probeResult;
      await captured?.assertCurrent();
      const probedItems = probeResult
        ? modelInventoryItemsFromProbeResult(probeResult)
        : null;
      const shouldUseProbeResult = Boolean(
        probeResult && probedItems && (usesMachineProbe || usesConfiguredCompatBackend || probeResult.source === 'dynamic' || !sessionModels),
      );
      const resolvedItems = shouldUseProbeResult && probedItems
        ? probedItems
        : usesConfiguredCompatBackend ? [] : metadataItems;
      const dedupedItems = resolvedItems.filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
        .filter((entry, index, all) => all.findIndex((candidate) => candidate.id === entry.id) === index);
      let providerProjection: Extract<DaemonProviderModelProjectionResponseV1, { status: 'success' }> | null = null;
      if (args.includeProviderProjection && args.machineId && backendTargetKey && params.callMachineAction) {
        try {
          const projection = DaemonProviderModelProjectionResponseV1Schema.safeParse(await params.callMachineAction({
            machineId: args.machineId,
            ...(args.serverId ? { serverId: args.serverId } : {}),
            method: RPC_METHODS.DAEMON_PROVIDERS_MODEL_PROJECTION,
            request: { machineId: args.machineId, agentTargetKey: backendTargetKey, mode: 'picker' },
            ...(args.signal ? { signal: args.signal } : {}),
          }));
          if (projection.success && projection.data.status === 'success'
            && projection.data.agentTargetKey === backendTargetKey) providerProjection = projection.data;
        } catch {
          // Native choices remain usable when the exact Provider producer is unavailable.
        }
      }
      await captured?.assertCurrent();
      return projectAgentModelInventoryLimit({
        ...(normalizedAgentId ? { agentId: normalizedAgentId } : {}),
        items: dedupedItems,
        supportsFreeform: shouldUseProbeResult && probeResult ? probeResult.supportsFreeform : false,
        source: shouldUseProbeResult && probeResult
          ? probeResult.source
          : usesConfiguredCompatBackend ? 'unavailable' : sessionModels ? 'session_metadata' : 'static',
        ...(args.includeProviderProjection ? { providerProjection } : {}),
        ...(args.probe && probeResult ? { probeObservation: AgentModelsProbeObservationSchema.parse(probeResult) } : {}),
      }, args.limit);
    },
    agentsSessionModesList: async (args, context?: ActionExecutorContext) => {
      const normalizedAgentId = normalizeStringValue((args as { agentId?: unknown }).agentId);
      const backendTargetKey = readBackendTargetKey(args as { backendTargetKey?: unknown });
      const backendTarget = readBackendTargetFromKey(backendTargetKey);
      const usesMachineProbe = Boolean(args.machineId);
      const captured = !usesMachineProbe && (backendTarget?.sourceKind === 'configured' || backendTarget?.configuredBackendId)
        ? await readAcpInventorySnapshot() : null;
      const probeAgentId = await resolveProbeAgentId({ agentId: normalizedAgentId, backendTarget });
      if (usesMachineProbe && !probeAgentId) return { items: [], source: 'unavailable' };
      const probeResult = usesMachineProbe
        ? await probeMachineInventory({ args, context, agentId: probeAgentId, backendTarget,
          method: 'probeModes', schema: AgentSessionModesProbeObservationSchema })
        : await probeActionModesBestEffort({
          args,
          probeAgentId,
          backendTarget,
          rawSession: await readCurrentSessionWorkspace(),
          accountSettings: captured?.account.settings ?? await readAccountSettings(),
          credentials: params.savedSecretOperationContext?.credentials ?? params.credentials ?? null,
          acpCatalogSnapshot: captured?.catalog,
          savedSecretOperationContext: params.savedSecretOperationContext,
        });
      if (probeResult && 'ok' in probeResult) return probeResult;
      await captured?.assertCurrent();
      const probedItems = probeResult ? modeInventoryItemsFromProbeResult(probeResult) : [];
      return {
        ...(normalizedAgentId ? { agentId: normalizedAgentId } : {}),
        items: limitItems(dedupeById(probedItems), args.limit),
        source: probeResult?.source ?? 'unavailable',
        ...(args.probe && probeResult ? { probeObservation: AgentSessionModesProbeObservationSchema.parse(probeResult) } : {}),
      };
    },
    agentsConfigOptionsList: async (args, context) => {
      const normalizedAgentId = normalizeStringValue((args as { agentId?: unknown }).agentId);
      const backendTargetKey = readBackendTargetKey(args as { backendTargetKey?: unknown });
      const backendTarget = readBackendTargetFromKey(backendTargetKey);
      const usesMachineProbe = Boolean(args.machineId);
      const captured = !usesMachineProbe && (backendTarget?.sourceKind === 'configured' || backendTarget?.configuredBackendId)
        ? await readAcpInventorySnapshot(args.signal) : null;
      const probeAgentId = await resolveProbeAgentId({ agentId: normalizedAgentId, backendTarget });
      if (usesMachineProbe && !probeAgentId) return { items: [], source: 'unavailable' };
      const probeContext = {
        agentId: normalizedAgentId,
        backendTarget,
        rawSession: usesMachineProbe ? null : await readCurrentSessionWorkspace(),
        accountSettings: usesMachineProbe ? null : captured?.account.settings ?? await readAccountSettings(),
        credentials: params.savedSecretOperationContext?.credentials ?? params.credentials ?? null,
        acpCatalogSnapshot: captured?.catalog,
        savedSecretOperationContext: params.savedSecretOperationContext,
      };
      const probeResult = usesMachineProbe
        ? await probeMachineInventory({ args, context, agentId: probeAgentId, backendTarget,
          method: 'probeConfigOptions', schema: AgentConfigOptionsProbeObservationSchema })
        : await probeActionConfigOptionsBestEffort({ ...probeContext, args });
      if (probeResult && 'ok' in probeResult) return probeResult;
      // Model-scoped controls belong to the selected model's existing native
      // catalog, not the session-wide config probe. Do not combine choices
      // across models or expose their current selections in this public read.
      const modelResult = !args.modelId ? null : usesMachineProbe
        ? await probeMachineInventory({ args, context, agentId: probeAgentId, backendTarget,
          method: 'probeModels', schema: AgentModelsProbeObservationSchema })
        : await probeActionModelsBestEffort({ ...probeContext, args });
      if (modelResult && 'ok' in modelResult) return modelResult;
      await captured?.assertCurrent();
      const { items, source } = projectProbedConfigOptionDefinitions({
        configOptions: probeResult?.configOptions ?? [],
        source: probeResult?.source ?? 'unavailable',
        modelId: args.modelId,
        models: modelResult,
      });
      return {
        ...(normalizedAgentId ? { agentId: normalizedAgentId } : {}),
        items: limitItems(items, args.limit),
        source,
        ...(args.probe && probeResult ? { probeObservation: AgentConfigOptionsProbeObservationSchema.parse(probeResult) } : {}),
      };
    },
    spawnProfilesList: async (args) => {
      const accountSettings = await readAccountSettings();
      const credentials = params.savedSecretOperationContext?.credentials ?? params.credentials;
      const [{ projectProfilesListForActions }, { readAccountLaunchProfiles, readProfilesFromAccountSettings }] = await Promise.all([import("@/settings/profiles/profileListProjection"), import("@/settings/profiles/readProfilesFromAccountSettings")]);
      const profileSnapshot = accountSettings && credentials
        ? await readAccountLaunchProfiles(accountSettings, credentials, undefined, undefined, params.savedSecretOperationContext)
        : accountSettings ? readProfilesFromAccountSettings(accountSettings)
        : readProfilesFromAccountSettings({});
      // Filter, order, bound and completeness all come from the Protocol-owned
      // projection, so which host answered cannot change what a caller reads —
      // and a bounded answer says so rather than looking like a complete one.
      return projectProfilesListForActions(profileSnapshot.visibleProfiles, {
        agentId: normalizeStringValue((args as { agentId?: unknown }).agentId),
        limit: (args as { limit?: unknown }).limit,
        unreadableCount: profileSnapshot.opaqueProfiles.length,
        available: accountSettings !== null,
      });
    },
    spawnConnectedServicesList: async (args, context) => {
      const normalizedAgentId = normalizeStringValue((args as { agentId?: unknown }).agentId);
      const [{ applyProjectedCredentialKindRestrictions }, { resolveSpawnConnectedServicesDefaults }, { readActiveConnectedAccountCatalog }, { fetchAccountProfile }, { resolveCatalogAgentConnectedAccountServiceIds }] = await Promise.all([import("@happier-dev/agents"), import("@/session/services/spawnConnectedServicesDefaults"), import("@/settings/connectedAccounts/hydrateConnectedAccountCatalog"), import("@/api/accountProfile"), import("@/agent/catalog/registry")]);
      const supportedServiceIds = resolveCatalogAgentConnectedAccountServiceIds(normalizedAgentId);
      if (supportedServiceIds.length === 0) {
        return { ...(normalizedAgentId ? { agentId: normalizedAgentId } : {}), supportedServiceIds: [], items: [] };
      }
      const agentId = normalizedAgentId;
      const availableCredentials = params.savedSecretOperationContext?.credentials ?? params.credentials;
      if (!availableCredentials) {
        const { ConnectedServicesDefaultUnavailableError } = await import("@/session/services/spawnConnectedServicesDefaults");
        throw new ConnectedServicesDefaultUnavailableError('connected_account_purpose_catalog_unavailable');
      }
      const custody = resolveRequesterSavedSecretActionCustody({ credentials: availableCredentials,
        authorization: context?.externalActionExecutionAuthorization, operationContext: params.savedSecretOperationContext });
      const operationContext = custody.operation;
      const credentials = custody.credentials;
      const authorize = params.authorizeConnectedAccountRequest;
      const authorizeRequest = authorize ? (request: Readonly<{ method: string; path: string; body?: unknown }>) =>
        authorize(context, request) : undefined;
      const storeInput = { credentials, operationContext, signal: context?.signal, authorizeRequest };
      const store = await runWithServerHttpBaseUrl(acpServerHttpBaseUrl, async () => {
        const { createCliConnectedAccountCatalogStore } = await import("@/settings/connectedAccounts/connectedAccountCatalogStore");
        return createCliConnectedAccountCatalogStore(storeInput);
      });
      const assertCurrent = async () => {
        store.assertCurrent();
        if (operationContext && !await operationContext.isCurrent()) {
          const { ConnectedServicesDefaultUnavailableError } = await import("@/session/services/spawnConnectedServicesDefaults");
          throw new ConnectedServicesDefaultUnavailableError('connected_account_purpose_catalog_unavailable');
        }
        store.assertCurrent();
      };
      await assertCurrent();
      const includeDefaults = args.includeDefaults !== false;
      const purposeCatalog = includeDefaults ? await runWithServerHttpBaseUrl(store.serverHttpBaseUrl, () => readActiveConnectedAccountCatalog({
        ...storeInput, key: 'purposes',
      })) : null;
      await assertCurrent();
      if (purposeCatalog && (purposeCatalog.status !== 'ready' || purposeCatalog.record.key !== 'purposes')) {
        const { ConnectedServicesDefaultUnavailableError } = await import("@/session/services/spawnConnectedServicesDefaults");
        throw new ConnectedServicesDefaultUnavailableError('connected_account_purpose_catalog_unavailable', 'purpose_binding',
          purposeCatalog.status === 'unavailable' ? purposeCatalog.reason : undefined);
      }
      const accountProfile = await runWithServerHttpBaseUrl(store.serverHttpBaseUrl, () => fetchAccountProfile({ token: credentials.token,
          signal: context?.signal, authorizeRequest }));
      await assertCurrent();
      const accountSettings = includeDefaults
        ? operationContext ? operationContext.readSnapshot()?.settings ?? null : await readAccountSettings()
        : null;
      await assertCurrent();
      // Labels are optional display hints. Partial catalogs retain readable
      // neighbors; unavailable metadata must not withdraw credential inventory.
      const labelsByKey = await loadConnectedAccountLabels({ ...storeInput, serverHttpBaseUrl: store.serverHttpBaseUrl });
      await assertCurrent();
      const supported = new Set<string>(supportedServiceIds);
      const profileOptionsByServiceId = (accountProfile?.connectedAccountsV4 ?? []).reduce<
        Record<string, AccountProfile['connectedAccountsV4']>
      >((byServiceId, account) => {
        const serviceId = buildQualifiedPluginContributionKey(account.ref.service);
        if (!supported.has(serviceId)) return byServiceId;
        (byServiceId[serviceId] ??= []).push(account);
        return byServiceId;
      }, {});
      const { readCurrentContributionRegistry } = await import('@/agent/catalog/snapshot');
      const registry = readCurrentContributionRegistry();
      const declaration = registry.agentDefinitionsById.get(agentId);
      const names = nameConnectedAccounts({ accounts: Object.values(profileOptionsByServiceId).flat(), labelsByKey,
        resolveServiceTitle: (service) => {
          const title = registry.connectedAccountDescriptorsById?.get(buildQualifiedPluginContributionKey(service))?.definition.title;
          return typeof title === 'string' ? title : title?.fallback;
        } });
      const { projectAgentConnectedAccounts } = await import('@/plugins/projection/registry/projection/v2');
      const connectedAccounts = declaration ? projectAgentConnectedAccounts(declaration) : [];
      const normalizedProfileOptionsByServiceId = applyProjectedCredentialKindRestrictions({ connectedAccounts, optionsByServiceId: Object.fromEntries(
        Object.entries(profileOptionsByServiceId).map(([serviceId, accounts]) => [
          serviceId,
          (accounts ?? []).map((account) => {
            const name = names.get(connectedEntitySubjectKeyV1({ kind: 'account', account: account.ref }));
            return {
              profileId: account.ref.accountId,
              status: account.status,
              kind: account.kind ?? null,
              providerEmail: account.providerIdentity?.email ?? null,
              label: name?.inlineLabel ?? name?.primaryLabel ?? null,
            };
          }),
        ]),
      ) });
      const groupOptionsByServiceId = Object.fromEntries(
        supportedServiceIds.map((serviceId) => [
          serviceId,
          (accountProfile?.connectedAccountGroupsV4 ?? [])
            .filter((group) => buildQualifiedPluginContributionKey(group.ref.service) === serviceId)
            .map((group) => ({
              groupId: group.ref.groupId,
              label: labelsByKey?.[connectedEntitySubjectKeyV1({ kind: 'group', ...group.ref })]
                ?? group.displayName ?? group.ref.groupId,
              activeProfileId: group.activeConnectedAccountId,
              memberProfileIds: group.members
                .flatMap((member) => member.enabled && isOwnedQualifiedConnectedAccountGroupMemberV4(member) ? [member.connectedAccountId] : []),
              generation: group.generation,
              enabledMemberCount: group.members.filter((member) => member.enabled).length,
              autoSwitch: group.policy.autoSwitch,
              status: group.members.some((member) => member.enabled) ? 'ready' : 'needs_members',
            })),
        ]),
      );
      const defaultBindings = purposeCatalog ? resolveSpawnConnectedServicesDefaults({
        accountSettings,
        agentId,
        purposeCatalog,
      }) : null;
      const includeUnavailable = (args as { includeUnavailable?: unknown }).includeUnavailable === true;
      const profileItems = Object.entries(normalizedProfileOptionsByServiceId).flatMap(([serviceId, options]) => (
        options
          .filter((option) => includeUnavailable || option.status === 'connected')
          .map((option) => ({
            value: `${serviceId}:profile:${option.profileId}`,
            label: option.label,
          }))
      ));
      return {
        agentId,
        supportedServiceIds,
        profileOptionsByServiceId: normalizedProfileOptionsByServiceId,
        groupOptionsByServiceId,
        ...(defaultBindings ? { defaultBindings } : {}),
        items: profileItems,
      };
    },
    spawnMcpServersPreview: async (args, context) => {
      context?.signal?.throwIfAborted();
      const agentId = normalizeStringValue((args as { agentId?: unknown }).agentId);
      const machineId = normalizeStringValue((args as { machineId?: unknown }).machineId)
        || await readCurrentSessionValue('machineId')
        || '';
      const directory = readWorkspacePathSpellingV1(args.directory)
        || await readCurrentSessionValue('path')
        || sessionWorkingDirectory();
      if (!params.callMachineAction || !machineId || !agentId) return { ok: false, items: [], preview: null };
      const { projectSpawnMcpServersPreviewInventory } = await import("@happier-dev/session-core/state");
      return projectSpawnMcpServersPreviewInventory(await params.callMachineAction({ machineId, serverId: context?.serverId ?? params.serverId,
        method: RPC_METHODS.DAEMON_MCP_SERVERS_PREVIEW, request: { machineId, directory, agentId,
          ...((args as { selection?: unknown }).selection !== undefined ? { selection: args.selection } : {}) },
        context, effectActionId: 'sessions.spawn.mcp_servers.preview', timeoutMs: null, signal: context?.signal }), args.limit);
    },
    sessionModesList: async ({ sessionId }) => {
      const { readSessionModesState } = await import('./sessionControlStateReaders');
      const sessionModes = readSessionModesState(await readSessionMetadataForId(sessionId));
      const items = Array.isArray(sessionModes?.availableModes)
        ? sessionModes.availableModes
          .map((entry) => {
            const modeId = typeof entry?.id === 'string' ? entry.id.trim() : '';
            if (!modeId) return null;
            const label = typeof entry?.name === 'string' && entry.name.trim().length > 0
              ? entry.name.trim()
              : modeId;
            const description = typeof entry?.description === 'string' && entry.description.trim().length > 0
              ? entry.description.trim()
              : undefined;
            return {
              id: modeId,
              label,
              ...(description ? { description } : {}),
            };
          })
          .filter(Boolean)
        : [];
      return { sessionId, items };
    },
  } satisfies Pick<
  ActionExecutorDeps,
  | 'pathsListRecent'
  | 'machinesList'
  | 'machineDetail'
  | 'deploymentSuggestionTargets'
  | 'deploymentSuggestionForges'
  | 'machineRecipesRead'
  | 'serversList'
  | 'reviewEnginesList'
  | 'agentsBackendsList'
  | 'agentsConnectedDefaultRoutesRead'
  | 'readAccountAcpCatalog'
  | 'agentsModelsList'
  | 'sessionModesList'
  | 'agentsConfigOptionsList'
  | 'agentsSessionModesList'
  | 'spawnProfilesList'
  | 'spawnConnectedServicesList'
  | 'spawnMcpServersPreview'
> & Required<Pick<ActionExecutorDeps, 'readAccountAcpCatalog' | 'agentsModelsList' | 'machinesList' | 'spawnConnectedServicesList'>>;
}
