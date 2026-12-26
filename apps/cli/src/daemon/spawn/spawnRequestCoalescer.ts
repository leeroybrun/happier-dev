import { createHash } from 'node:crypto';

import { AcpConfigOptionOverridesV1Schema } from '@happier-dev/protocol/sessions/metadata/overrides';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { readRuntimeDescriptorV1 } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor';
import { SessionCapabilitySelectionV1Schema } from '@happier-dev/protocol/reach/sessionCapabilitySelectionV1';
import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { SessionModelSelectionSchema } from '@happier-dev/protocol/providers/selection/v2';

import { readCanonicalSpawnRuntimeSelection } from '@/rpc/handlers/spawnRuntimeSelection';
import { SPAWN_SESSION_ERROR_CODES, type SpawnSessionOptions, type SpawnSessionResult } from '@/session/shared/spawnSessionContract';
import { pickSessionCreateOriginFields } from '@/session/shared/sessionCreateOrigin';
import { stableJsonStringify, toStableJsonValue, type StableJson } from '@/utils/stableJsonIdentity';

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function normalizeNonEmptyString(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  return s.length > 0 ? s : null;
}

function existingSessionSerializationKey(sessionId: string): string {
  return `existing:${sessionId}`;
}

function hashRecordValues(record: Record<string, string> | undefined): Record<string, string> | null {
  if (!record || typeof record !== 'object') return null;
  const keys = Object.keys(record).sort();
  if (keys.length === 0) return null;
  const out: Record<string, string> = {};
  for (const k of keys) {
    out[k] = sha256Hex(String(record[k] ?? ''));
  }
  return out;
}

function normalizeCapabilitySelectionForFingerprint(value: SpawnSessionOptions['capabilitySelection']): StableJson {
  if (value === undefined) return null;
  const parsed = SessionCapabilitySelectionV1Schema.safeParse(value);
  if (!parsed.success) return null;

  const { mcp, skills } = parsed.data;
  return {
    ...(mcp ? { mcp: {
      v: mcp.v,
      managedServersEnabled: mcp.managedServersEnabled,
      happierToolsEnabled: mcp.happierToolsEnabled ?? true,
      forceIncludeServerIds: [...mcp.forceIncludeServerIds].sort(),
      forceExcludeServerIds: [...mcp.forceExcludeServerIds].sort(),
    } } : {}),
    ...(skills ? { skills: {
      v: skills.v,
      forceIncludeSkillIds: [...skills.forceIncludeSkillIds].sort(),
      forceExcludeSkillIds: [...skills.forceExcludeSkillIds].sort(),
      excludeNativeSkillNames: [...skills.excludeNativeSkillNames].sort(),
    } } : {}),
  };
}

function normalizeModelSelectionForFingerprint(value: SpawnSessionOptions['modelSelection']): StableJson {
  if (value === undefined) return null;
  const parsed = SessionModelSelectionSchema.safeParse(value);
  if (!parsed.success) return null;

  return {
    v: parsed.data.v,
    ref: toStableJsonValue(parsed.data.ref),
  };
}

function normalizeSessionConfigOptionOverridesForFingerprint(
  value: SpawnSessionOptions['sessionConfigOptionOverrides'],
): StableJson {
  if (value === undefined) return null;
  const parsed = AcpConfigOptionOverridesV1Schema.safeParse(value);
  if (!parsed.success) return null;

  return {
    v: parsed.data.v,
    overrides: Object.fromEntries(
      Object.entries(parsed.data.overrides)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, override]) => [key, override.value]),
    ),
  };
}

function normalizeRuntimeDescriptorForFingerprint(
  value: SpawnSessionOptions['runtimeDescriptorV1'],
): StableJson {
  const parsed = readRuntimeDescriptorV1(value);
  if (!parsed) return null;
  return toStableJsonValue(parsed);
}

function buildSpawnSemanticFingerprint(options: SpawnSessionOptions): StableJson {
  const runtimeSelection = readCanonicalSpawnRuntimeSelection(options);
  const transcriptStorage = normalizeNonEmptyString(options.transcriptStorage) === 'direct' ? 'direct' : null;
  const initialTranscriptAfterSeq = typeof options.initialTranscriptAfterSeq === 'number'
    && Number.isSafeInteger(options.initialTranscriptAfterSeq)
    && options.initialTranscriptAfterSeq >= 0
    ? options.initialTranscriptAfterSeq
    : null;

  return {
    machineId: normalizeNonEmptyString(options.machineId),
    directory: readWorkspacePathSpellingV1(options.directory) ?? '',
    directoryKind: options.directoryKind ?? 'path',
    agentTarget: options.agentTarget === undefined
      ? null
      : toStableJsonValue(options.agentTarget),
    backendTarget: options.backendTarget === undefined
      ? null
      : toStableJsonValue(options.backendTarget),
    runtimeDescriptor: normalizeRuntimeDescriptorForFingerprint(runtimeSelection.runtimeDescriptorV1),
    approvedNewDirectoryCreation: options.approvedNewDirectoryCreation === true,
    profileId: options.profileId !== undefined ? String(options.profileId ?? '') : null,
    terminal: toStableJsonValue(options.terminal ?? null),
    windowsRemoteSessionLaunchMode: normalizeNonEmptyString(options.windowsRemoteSessionLaunchMode),
    windowsRemoteSessionConsole: normalizeNonEmptyString(options.windowsRemoteSessionConsole),
    windowsTerminalWindowName: normalizeNonEmptyString(options.windowsTerminalWindowName),
    permissionMode: normalizeNonEmptyString(options.permissionMode),
    nativeSandbox: options.nativeSandbox ?? null,
    agentModeId: normalizeNonEmptyString(options.agentModeId),
    modelSelection: normalizeModelSelectionForFingerprint(options.modelSelection),
    teamCredentialBindingsHash: options.teamCredentialBindings === undefined
      ? null
      : sha256Hex(stableJsonStringify(options.teamCredentialBindings)),
    // The Agent's own opaque session id: two requests that differ only in its
    // whitespace name different sessions and must not share one spawn.
    resume: readNonBlankOpaqueIdentifier(options.resume),
    initialAccessHash: options.initialAccess === undefined
      ? null
      : sha256Hex(stableJsonStringify(options.initialAccess)),
    primaryTeamId: options.primaryTeamId === undefined ? null : [options.primaryTeamId],
    manager: options.manager ?? null,
    identity: options.identity ?? null,
    memoryEnabled: options.memoryEnabled ?? null,
    approvalProfileId: options.approvalProfileId ?? null,
    approvalProfileTeamOrGroupDerived: options.approvalProfileTeamOrGroupDerived ?? false,
    authoringOriginHash: options.authoringOrigin === undefined ? null : sha256Hex(stableJsonStringify(options.authoringOrigin)),
    initialSessionRolesHash: options.initialSessionRolesV1 === undefined
      ? null
      : sha256Hex(stableJsonStringify(options.initialSessionRolesV1)),
    creationOrigin: options.existingSessionId ? null : toStableJsonValue(pickSessionCreateOriginFields(options)),
    initialGoalHash: options.initialGoal === undefined
      ? null
      : sha256Hex(stableJsonStringify(options.initialGoal)),
    initialTranscriptAfterSeq,
    attachMetadataIdentityPolicy: normalizeNonEmptyString(options.attachMetadataIdentityPolicy),
    envValueHashes: hashRecordValues(options.environmentVariables),
    connectedServicesHash: options.connectedServices === undefined
      ? null
      : sha256Hex(stableJsonStringify(options.connectedServices)),
    connectedServiceMaterializationIdentity: options.connectedServiceMaterializationIdentityV1 === undefined
      ? null
      : toStableJsonValue(options.connectedServiceMaterializationIdentityV1),
    providerBindingMetadata: options.providerBindingMetadataV1 === undefined
      ? null
      : toStableJsonValue(options.providerBindingMetadataV1),
    capabilitySelection: normalizeCapabilitySelectionForFingerprint(options.capabilitySelection),
    sessionConfigOptionOverrides: normalizeSessionConfigOptionOverridesForFingerprint(
      options.sessionConfigOptionOverrides,
    ),
    ...(transcriptStorage ? { transcriptStorage } : {}),
  };
}

export type DaemonSpawnRequestKey =
  | Readonly<{ kind: 'existing'; key: string; serializationKey: string; authorizationKey?: string }>
  | Readonly<{ kind: 'new'; key: string }>;

export function computeDaemonSpawnRequestKey(
  options: SpawnSessionOptions,
  admission?: Readonly<{ pendingActivation: boolean }>,
): DaemonSpawnRequestKey {
  const existingSessionId = normalizeNonEmptyString(options.existingSessionId);
  if (existingSessionId) {
    const serializationKey = existingSessionSerializationKey(existingSessionId);
    const { executionAuthorization, persistedTakeoverAdmission } = options;
    const authorizationKey = executionAuthorization
      ? executionAuthorization.requestedAt === undefined
        ? `${serializationKey}:authorization:${sha256Hex(executionAuthorization.requestId)}`
        : `${serializationKey}:authorization-revision:${sha256Hex(stableJsonStringify({
            requestId: executionAuthorization.requestId,
            requestedAt: executionAuthorization.requestedAt,
          }))}`
      : null;
    // The verified Pending owner can observe newer Session state while the same
    // input is already waking its runner. That state does not identify a new wake.
    if (admission?.pendingActivation && authorizationKey) {
      return { kind: 'existing', key: `${authorizationKey}:pending`, serializationKey, authorizationKey };
    }
    const requestKey = `:request:${sha256Hex(stableJsonStringify({
      ...(executionAuthorization ? { executionAuthorization } : {}),
      ...(persistedTakeoverAdmission ? { persistedTakeoverAdmission } : {}),
      spawnSemantics: buildSpawnSemanticFingerprint(options),
    }))}`;
    return {
      kind: 'existing',
      key: `${serializationKey}${requestKey}`,
      serializationKey,
      ...(authorizationKey
        ? { authorizationKey }
        : {}),
    };
  }

  const spawnNonce = normalizeNonEmptyString(options.spawnNonce);
  if (spawnNonce) {
    return { kind: 'new', key: `new:nonce:${sha256Hex(spawnNonce)}` };
  }

  return { kind: 'new', key: `new:${sha256Hex(stableJsonStringify(buildSpawnSemanticFingerprint(options)))}` };
}

// Caller cancellation ends speculative host work only. The accepted spawn
// still settles through the existing durable Session creation owner.
function createFreshSpawnCallerDemand(firstSignal?: AbortSignal) {
  const demand = new AbortController();
  const callers = new Set<() => void>();
  const addCaller = (signal?: AbortSignal) => {
    if (demand.signal.aborted || signal?.aborted) return;
    const disconnect = () => signal?.removeEventListener('abort', cancel);
    const cancel = () => {
      disconnect();
      callers.delete(disconnect);
      if (callers.size === 0) demand.abort();
    };
    callers.add(disconnect);
    signal?.addEventListener('abort', cancel, { once: true });
  };
  addCaller(firstSignal);
  if (callers.size === 0) demand.abort();
  return {
    signal: demand.signal,
    addCaller,
    dispose() {
      for (const disconnect of callers) disconnect();
      callers.clear();
    },
  };
}

export type SessionLaunchActivity = Pick<ReturnType<typeof createSpawnRequestCoalescer>,
  'hasInFlightRequests' | 'subscribeChanges' | 'settleExistingSessionLaunch' | 'settleMessageSends'>;

export function createSpawnRequestCoalescer() {
  const inFlightByKey = new Map<string, {
    promise: Promise<SpawnSessionResult>;
    isAdmissionCurrent?: () => boolean;
    freshCallerDemand?: ReturnType<typeof createFreshSpawnCallerDemand>;
  }>();
  const changeListeners = new Set<() => void>();
  const notifyChanged = () => { for (const listener of changeListeners) listener(); };
  let requesterSettlements = 0;
  const inFlightKeyByAuthorizationKey = new Map<string, string>();
  const serializationTailByKey = new Map<string, Promise<SpawnSessionResult>>();
  const messageSends = new Set<Readonly<{ sessionId: string; settled: Promise<unknown> }>>();

  return {
    hasInFlightRequests: () => inFlightByKey.size > 0 || requesterSettlements > 0,
    async settleExistingSessionLaunch(sessionId: string): Promise<void> {
      const launch = serializationTailByKey.get(existingSessionSerializationKey(sessionId));
      // The launch reports its own failure. The caller only needs to know whether a runner registered.
      await launch?.catch(() => undefined);
    },
    /** A message sent through this computer starts its Session itself, after the Home has stored it. */
    async runMessageSend<T>(sessionId: string, work: () => Promise<T>): Promise<T> {
      const result = work();
      const send = { sessionId, settled: result.catch(() => undefined) };
      messageSends.add(send);
      try { return await result; } finally { messageSends.delete(send); }
    },
    async settleMessageSends(sessionId: string): Promise<boolean> {
      const sends = [...messageSends].flatMap(send => send.sessionId === sessionId ? [send.settled] : []);
      await Promise.all(sends);
      return sends.length > 0;
    },
    async runWithRequesterSettlement<T>(work: () => Promise<T>): Promise<T> {
      requesterSettlements += 1;
      try {
        notifyChanged();
        return await work();
      } finally {
        requesterSettlements -= 1;
        notifyChanged();
      }
    },
    readInFlightRequests: () => [...inFlightByKey.values()].map(request => request.promise),
    subscribeChanges(listener: () => void) {
      changeListeners.add(listener);
      return () => { changeListeners.delete(listener); };
    },
    run: async (
      key: DaemonSpawnRequestKey,
      work: (freshCallerDemand?: AbortSignal) => Promise<SpawnSessionResult>,
      isAdmissionCurrent?: () => boolean,
      callerSignal?: AbortSignal,
    ): Promise<SpawnSessionResult> => {
      const existing = inFlightByKey.get(key.key);
      // A fresh Resume must wait for retired work through the existing Session
      // lane, then run with its own admission instead of inheriting a refusal.
      if (existing && (existing.isAdmissionCurrent?.() ?? true)) {
        existing.freshCallerDemand?.addCaller(callerSignal);
        return await existing.promise;
      }

      if (key.kind === 'existing' && key.authorizationKey) {
        const activeKey = inFlightKeyByAuthorizationKey.get(key.authorizationKey);
        if (activeKey && activeKey !== key.key) {
          return {
            type: 'error',
            errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST,
            errorMessage: 'Conflicting exact execution authorization is already in flight for this pending input',
          };
        }
      }

      const previousInSerializationLane = key.kind === 'existing'
        ? serializationTailByKey.get(key.serializationKey)
        : undefined;
      const freshCallerDemand = key.kind === 'new' ? createFreshSpawnCallerDemand(callerSignal) : undefined;
      let promise!: Promise<SpawnSessionResult>;
      promise = (async () => {
        try {
          if (previousInSerializationLane) {
            try {
              await previousInSerializationLane;
            } catch {
              // A failed predecessor must not poison subsequent exact requests.
            }
          }
          return await work(freshCallerDemand?.signal);
        } finally {
          freshCallerDemand?.dispose();
          const ownsInFlightKey = inFlightByKey.get(key.key)?.promise === promise;
          if (ownsInFlightKey) {
            inFlightByKey.delete(key.key);
            notifyChanged();
          }
          if (
            key.kind === 'existing'
            && serializationTailByKey.get(key.serializationKey) === promise
          ) {
            serializationTailByKey.delete(key.serializationKey);
          }
          if (
            key.kind === 'existing'
            && key.authorizationKey
            && ownsInFlightKey
            && inFlightKeyByAuthorizationKey.get(key.authorizationKey) === key.key
          ) {
            inFlightKeyByAuthorizationKey.delete(key.authorizationKey);
          }
        }
      })();
      inFlightByKey.set(key.key, { promise, isAdmissionCurrent, freshCallerDemand });
      notifyChanged();
      if (key.kind === 'existing') {
        serializationTailByKey.set(key.serializationKey, promise);
        if (key.authorizationKey) {
          inFlightKeyByAuthorizationKey.set(key.authorizationKey, key.key);
        }
      }
      return await promise;
    },
  };
}
