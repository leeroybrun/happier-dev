import { describe, expect, it, vi } from 'vitest';
import { createDeferred } from '@/testkit/async/deferred';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { MessageQueue2 } from '@/agent/runtime/modeMessageQueue';
import { createSessionProviderInputConsumer } from '@/agent/runtime/session/input/sessionProviderInputConsumer';
import { createAgentRuntimeDaemonServiceAuthorityFixture } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceAuthority.testkit';
import { publishAgentRuntimeDaemonServiceAuthority } from '@/daemon/agentRuntime/sessionBridgeAuthorization';
import { authorizeCurrentAgentRuntimeDaemonModelTransition } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceAuthorityClient';
import { AgentRuntimeDaemonServiceResponseV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { createAuthenticationHttpStatusError, createHttpStatusError } from '@/api/client/httpStatusError';

import {
  projectAgentSessionProviderBindingV1,
  ProviderConnectionIdSchema,
  type ProviderConnectionId,
  type ProviderBoundModelRef,
  type TeamCredentialProviderModelSelectionV1,
  type ProviderRuntimeBindingBasisV1,
  type SessionProviderBindingMetadataV1,
  SessionProviderBindingMetadataV1Schema,
} from '@happier-dev/protocol';
import type { SessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import { PluginError } from '@happier-dev/plugin-sdk';
import { toHostConfigurationOutcome } from '@happier-dev/agent-session-host/nativeSessionConfiguration';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import type { AgentSessionModelsSource, AgentSessionProviderBinding, AgentSessionRuntimeContext } from '@happier-dev/plugin-sdk/agents/runtime';
import {
  createEventsFixture,
  createPluginContextFixture,
  createSdkExecFixture,
  createSessionHooksFixture,
  createTerminalHostFixture,
} from '../../../../../packages/plugins/claude/src/agent/runtime/engine.testkit';
import { createClaudeNativeSessionRuntimeFromOperations } from '../../../../../packages/plugins/claude/src/agent/runtime/nativeRuntime';
import { createClaudeAgentSdkTurnOperations } from '../../../../../packages/plugins/claude/src/agent/runtime/remote/sdk/session';
import { SessionModelTransitionResultV1Schema, formatSessionModelTransitionFailureCode } from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import { classifyPrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { createModelIntentMetadataCasCandidate, createModelIntentV2MetadataCasCandidate } from '@happier-dev/agents/session/state/metadataWriters';
import { readSessionModelSelectionV2FromMetadata } from '@happier-dev/agents/session/state/metadataReaders';
import { ConnectedAccountSessionModelRefV2Schema, SessionModelSelectionV2Schema } from '@happier-dev/protocol/providers/selection/v2';

import {
  createSessionModelTransitionAuthorizer,
} from './authorizeSessionModelTransitionTarget';
import {
  createSessionModelTransitionCoordinator,
  mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult,
  type AuthorizedSessionModelTransitionTarget,
  type SessionModelTransitionApplyResult,
} from './sessionModelTransitionCoordinator';

const native = (modelId: string): ProviderBoundModelRef => ({
  agentTargetKey: 'agent:happier.agent.claude/claude',
  providerConnectionId: null,
  modelId,
});
const modelMutationScope = { serverId: 'home', accountId: 'account-1', sessionId: 'session-1' };

const provider = (
  connectionId: string,
  modelId: string,
): ProviderBoundModelRef => ({
  agentTargetKey: 'agent:happier.agent.claude/claude',
  providerConnectionId: ProviderConnectionIdSchema.parse(connectionId),
  modelId,
});

const runtimeBindingBasis = (
  connectionId: ProviderConnectionId,
  normalizedUrl = 'https://provider.example/v1',
  applyPolicy: 'live' | 'restart_session' = 'live',
): ProviderRuntimeBindingBasisV1 => ({
  v: 1,
  deployment: { kind: 'external' },
  agentTargetKey: 'agent:happier.agent.claude/claude',
  connectionId,
  contributionKey: 'provider.test',
  endpoint: {
    endpointTemplateId: 'messages',
    normalizedUrl,
    protocol: 'anthropic',
    publicHeaders: {},
  },
  runtimeCredentialTransport: {
    id: 'bearer',
    protocols: ['anthropic'],
    uses: ['runtime'],
    destination: {
      kind: 'httpHeader',
      name: 'authorization',
      format: 'bearer',
    },
  },
  prepared: { v: 1, materialization: 'spawnEnv' },
  adapterVersion: 1,
  credentialAuthorization: {
    connectionSecurityFingerprint: 'connection-security',
    grantFingerprint: 'grant',
    selectedSecretBindingId: 'secret-a',
    selectedSecretRecordFingerprint: 'secret-record-a',
  },
  agentSupport: {
    acceptsProtocols: ['anthropic'],
    required: { streaming: true },
    credentialSupport: {
      supportsNoAuth: false,
      apiKeyTransports: [{
        protocol: 'anthropic',
        destination: {
          kind: 'httpHeader',
          names: ['authorization'],
          formats: ['bearer'],
        },
      }],
    },
    authIsolation: {
      suppressConnectedServiceIds: [],
      ownedEnvKeys: [],
    },
    materialization: 'spawnEnv',
    applyPolicy,
    supportsFreeformModelIds: true,
  },
});

function managedRuntimeBindingBasis(
  connectionId: ProviderConnectionId,
  purposes: readonly string[],
  applyPolicy: 'live' | 'restart_session' = 'restart_session',
): Extract<
  ProviderRuntimeBindingBasisV1,
  { deployment: { kind: 'managedLocal' } }
> {
  const purposeBindings = {
    v: 1 as const,
    bindings: purposes.map((purpose) => ({
      purpose: {
        consumer: {
          pluginId: 'provider.test',
          localId: 'gateway',
        },
        purpose,
      },
      target: {
        kind: 'account' as const,
        account: {
          service: {
            pluginId: 'connected.test',
            localId: 'account',
          },
          accountId: `account-${purpose}`,
        },
      },
    })),
  };
  return {
    v: 1,
    deployment: {
      kind: 'managedLocal',
      gatewayPlacement: { kind: 'sessionMachine' },
      implementationIdentity: {
        pluginId: 'provider.test',
        localId: 'gateway',
      },
      managedRuntime: {
        kind: 'managed',
        dependencies: [],
        endpointTemplateIds: ['messages'],
        connectedAccounts: purposes.map((purpose) => ({
          purpose,
          service: {
            pluginId: 'connected.test',
            localId: 'account',
          },
          required: true,
          materializationKinds: ['httpHeaders'],
        })),
        requestAuthUses: purposes.map((purpose) => ({
          purpose,
          materialization: {
            kind: 'httpHeaders' as const,
            origin: 'https://api.example.test',
            headerNames: ['authorization'],
          },
        })),
      },
      purposeBindings,
    },
    agentTargetKey: 'agent:happier.agent.claude/claude',
    connectionId,
    contributionKey: 'provider.test',
    endpoint: {
      endpointTemplateId: 'messages',
      protocol: 'anthropic',
      publicHeaders: {},
    },
    runtimeCredentialTransport: {
      id: 'managed-runtime-bearer',
      protocols: ['anthropic'],
      uses: ['runtime'],
      destination: {
        kind: 'httpHeader',
        name: 'authorization',
        format: 'bearer',
      },
    },
    prepared: { v: 1, materialization: 'spawnEnv' },
    adapterVersion: 1,
    credentialAuthorization: {
      connectionSecurityFingerprint: 'connection-security',
      grantFingerprint: 'grant',
    },
    agentSupport: {
      acceptsProtocols: ['anthropic'],
      required: { streaming: true },
      credentialSupport: {
        supportsNoAuth: false,
        apiKeyTransports: [],
      },
      authIsolation: {
        suppressConnectedServiceIds: [],
        ownedEnvKeys: [],
      },
      materialization: 'spawnEnv',
      applyPolicy,
      supportsFreeformModelIds: true,
    },
  };
}

const providerBindingMetadata = (
  connectionId: ProviderConnectionId,
  modelId: string,
): SessionProviderBindingMetadataV1 => ({
  v: 1,
  connectionId,
  contributionKey: 'provider.test',
  connectionRevision: 1,
  model: { id: modelId, name: modelId },
  protocol: 'anthropic',
  materialization: 'spawnEnv',
  compatibilityFingerprint: 'compatible',
  bindingSecurityFingerprint: `security:${modelId}`,
  runtimeBindingBasis: runtimeBindingBasis(connectionId),
  displaySnapshot: {
    providerName: 'Test Provider',
    connectionName: 'Test connection',
    connectionRole: 'default',
    connectionDisplayNameMode: 'automatic',
  },
});

const runtimeBinding = (
  connectionId: ProviderConnectionId,
  modelId: string,
  basis = runtimeBindingBasis(connectionId),
): AgentSessionProviderBinding => projectAgentSessionProviderBindingV1({
  metadata: {
    ...providerBindingMetadata(connectionId, modelId),
    runtimeBindingBasis: basis,
  },
  materialization: { v: 1, kind: 'spawnEnv' },
});

function authorized(
  selection: ProviderBoundModelRef,
  policy: AuthorizedSessionModelTransitionTarget['policy'] = 'live',
): AuthorizedSessionModelTransitionTarget {
  const connectionId = selection.providerConnectionId;
  return {
    selection,
    policy,
    providerBinding: connectionId
      ? runtimeBinding(connectionId, selection.modelId)
      : null,
    sessionBindingMetadata: connectionId
      ? providerBindingMetadata(connectionId, selection.modelId)
      : null,
    runtimeBindingBasis: connectionId
      ? runtimeBindingBasis(connectionId)
      : null,
    revalidateBeforeEffect: async () => true,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function createHarness(params?: Readonly<{
  publishIntent?: Parameters<typeof createSessionModelTransitionCoordinator>[0]['publishIntent'];
  ownerScope?: typeof modelMutationScope;
  authorize?: Parameters<typeof createSessionModelTransitionCoordinator>[0]['authorize'];
  initial?: ProviderBoundModelRef;
  initialTarget?: AuthorizedSessionModelTransitionTarget;
  initialActiveTargetConfirmed?: boolean;
  readModelSelectionIntent?: Parameters<typeof createSessionModelTransitionCoordinator>[0]['readModelSelectionIntent'];
  startLeftAccountOut?: () => boolean;
  getRuntimeLifetimeSignal?: () => AbortSignal;
  authoritativeRuntimeReadback?: boolean;
  checkCurrentPublisherAuthority?: () => Promise<boolean>;
  readRuntimeModelId?: () => Promise<string | null> | string | null;
  subscribeRuntimeModelChanges?: Parameters<typeof createSessionModelTransitionCoordinator>[0]['subscribeRuntimeModelChanges'];
}>) {
  let current =
    params?.initialTarget?.selection
    ?? params?.initial
    ?? provider('pc_work', 'old');
  let currentRun = true;
  const events: string[] = [];
  const authorize = vi.fn(params?.authorize ?? (async (selection: ProviderBoundModelRef) => authorized(selection)));
  const publishIntent = vi.fn<Parameters<typeof createSessionModelTransitionCoordinator>[0]['publishIntent']>(params?.publishIntent ?? (async (selection) => {
    events.push(`intent:${selection.modelId}`);
    return { accepted: true, updatedAt: Date.now() };
  }));
  const applyRuntime = vi.fn<
    (
      target: AuthorizedSessionModelTransitionTarget,
    ) => Promise<SessionModelTransitionApplyResult>
  >(async (target) => {
    events.push(`apply:${target.selection.modelId}`);
    current = target.selection;
    return { status: 'applied' as const };
  });
  const publishActive = vi.fn<Parameters<typeof createSessionModelTransitionCoordinator>[0]['publishActive']>(async (target) => {
    events.push(`active:${target.selection.modelId}`);
  });
  const revokeActiveSelectionProof = vi.fn<Parameters<typeof createSessionModelTransitionCoordinator>[0]['revokeActiveSelectionProof']>(async () => undefined);
  const fence = vi.fn(async () => {
    events.push('fence');
  });
  const unfence = vi.fn(async () => {
    events.push('unfence');
  });
  const transferPromptAdmission = vi.fn(
    async (
      _epochId: string,
      opts: Readonly<{
        abortSignal: AbortSignal;
        dispatch: () => Promise<void>;
      }>,
    ) => {
      events.push('transfer');
      if (opts.abortSignal.aborted) return { status: 'cancelled' as const };
      await opts.dispatch();
      return { status: 'dispatched' as const, value: undefined };
    },
  );
  const coordinator = createSessionModelTransitionCoordinator({
    ...(params?.ownerScope ? { ownerScope: params.ownerScope } : {}),
    runId: 'run-1',
    agentTargetKey: current.agentTargetKey,
    initialActiveTarget: params?.initialTarget ?? authorized(current),
    initialActiveTargetConfirmed: params?.initialActiveTargetConfirmed ?? true,
    readModelSelectionIntent: params?.readModelSelectionIntent ?? (() => null),
    ...(params?.startLeftAccountOut ? { startLeftAccountOut: params.startLeftAccountOut } : {}),
    getRuntimeLifetimeSignal: params?.getRuntimeLifetimeSignal,
    isCurrentRun: () => currentRun,
    checkCurrentPublisherAuthority:
      params?.checkCurrentPublisherAuthority ?? (async () => true),
    authorize,
    publishIntent,
    applyRuntime,
    publishActive,
    revokeActiveSelectionProof,
    fencePromptAdmission: fence,
    clearPromptAdmission: unfence,
    transferPromptAdmission,
    ...(params?.readRuntimeModelId || params?.authoritativeRuntimeReadback
      ? {
          readRuntimeModelId:
            params.readRuntimeModelId ?? (() => current.modelId),
        }
      : {}),
    ...(params?.subscribeRuntimeModelChanges
      ? { subscribeRuntimeModelChanges: params.subscribeRuntimeModelChanges }
      : {}),
  });
  return {
    coordinator,
    authorize,
    publishIntent,
    applyRuntime,
    publishActive,
    revokeActiveSelectionProof,
    fence,
    unfence,
    transferPromptAdmission,
    events,
    readCurrent: () => current,
    retireRun: () => {
      currentRun = false;
    },
  };
}

it.each([
  { code: 'provider_compatibility_unverified', status: 'apply_failed', rejected: true },
  { code: 'provider_binding_changed', status: 'restart_required', rejected: undefined },
  { code: 'provider_switch_unsupported', status: 'restart_required', rejected: undefined },
] as const)('settles $code after a replacement closes the native runtime', async ({ code, status, rejected }) => {
  const initialTarget = authorized(native('old'));
  const selection = provider('pc_replacement', 'next');
  const authorize = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1', agentId: 'claude',
    agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'restart_session', readActiveTarget: () => initialTarget });
  const runtime = new AbortController();
  const { coordinator, publishActive } = createHarness({ initialTarget, authorize, getRuntimeLifetimeSignal: () => runtime.signal });
  const runWithActiveSelection = vi.fn(async () => {
    throw new Error('The refused prompt must never dispatch');
  });
  try {
    const result = await coordinator.submit(selection, {
      source: 'prompt',
      runWithActiveSelection,
      restartRuntime: { required: true, async run() {
        runtime.abort();
        throw new PluginError({
          code, retryable: false, details: { cause: { stage: 'invocation_projection', code } },
          message: `Runner PluginServices preparation failed (invocation_projection: ${code})`,
        });
      } },
    });
    expect(result).toMatchObject({ ok: false, status, reason: code,
      activeSelection: initialTarget.selection,
    });
    expect('promptInputRejectedBeforeDispatch' in result ? result.promptInputRejectedBeforeDispatch : undefined).toBe(rejected);
    expect(coordinator.readArmedSelection()).toEqual(status === 'restart_required' ? selection : null);
    expect(runWithActiveSelection).not.toHaveBeenCalled();
    expect(publishActive).not.toHaveBeenCalled();
  } finally { await coordinator.dispose(); }
});

it('retains the external Agent source-read cause during native model authorization', async () => {
  const failureCause = { phase: 'turn_start', failureReason: 'rate_limit' } as const;
  let sourceReads = 0;
  const initialTarget = { ...authorized(native('old')),
    // The native Agent's opened-source reader is the system boundary.
    readAppliedTeamCredentialModel: () => {
      if (++sourceReads === 1) return null;
      throw Object.assign(new Error('private native source detail'), { failureCause });
    },
  };
  const authorize = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1', agentId: 'claude',
    agentTargetKey: initialTarget.selection.agentTargetKey, nativeModelApplyPolicy: 'live', readActiveTarget: () => initialTarget });
  const unused = async (): Promise<never> => { throw new Error('Authorization failure must precede publication and runtime effects'); };
  const coordinator = createSessionModelTransitionCoordinator({ runId: 'source-read-failure',
    agentTargetKey: initialTarget.selection.agentTargetKey, initialActiveTarget: initialTarget, initialActiveTargetConfirmed: true,
    readModelSelectionIntent: () => null, isCurrentRun: () => true,
    // This is the admitted Home publisher transport response, not model authorization.
    checkCurrentPublisherAuthority: async () => true, authorize,
    publishIntent: unused, applyRuntime: unused, publishActive: unused, revokeActiveSelectionProof: unused,
    fencePromptAdmission: unused, clearPromptAdmission: unused, transferPromptAdmission: unused,
  });
  try {
    await expect(coordinator.submit(native('next'), { source: 'command' })).resolves.toMatchObject({
      ok: false, status: 'unsupported', failureCause,
    });
  } finally { await coordinator.dispose(); }
});

it.each(['withdrawn', 'unavailable'] as const)('retains the Home publisher decision during a stable model effect: %s', async state => {
  const initialTarget = authorized(native('old'));
  const failureCause = { phase: 'turn_start', failureReason: 'rate_limit' } as const;
  const authorize = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1', agentId: 'claude',
    agentTargetKey: initialTarget.selection.agentTargetKey, nativeModelApplyPolicy: 'live', readActiveTarget: () => initialTarget });
  const unused = async (): Promise<never> => { throw new Error('Refused publisher must not perform effects'); };
  const coordinator = createSessionModelTransitionCoordinator({ runId: 'publisher-unavailable',
    agentTargetKey: initialTarget.selection.agentTargetKey, initialActiveTarget: initialTarget, initialActiveTargetConfirmed: true,
    readModelSelectionIntent: () => null, isCurrentRun: () => true, authorize,
    checkCurrentPublisherAuthority: async () => {
      if (state === 'unavailable') throw Object.assign(new Error('private Home transport detail'), { failureCause });
      return false;
    },
    publishIntent: unused, applyRuntime: unused, publishActive: unused, revokeActiveSelectionProof: unused,
    fencePromptAdmission: unused, clearPromptAdmission: unused, transferPromptAdmission: unused,
  });
  try {
    await expect(coordinator.runWithStableActiveTarget(unused)).resolves.toEqual({
      status: 'blocked', ...(state === 'unavailable' ? { failureCause } : {}),
    });
  } finally { await coordinator.dispose(); }
});

it.each([
  ['before', 'changed'], ['before', 'rejected'], ['after', 'changed'], ['after', 'rejected'],
  ['readback', 'rejected'], ['readback_publication', 'rejected'],
] as const)('retains Provider authority diagnostics %s the runtime effect: %s', async (phase, outcome) => {
  const root = await mkdtemp(join(tmpdir(), 'model-transition-currentness-'));
  const authority = await createAgentRuntimeDaemonServiceAuthorityFixture({ happyHomeDir: root,
    runner: { pid: 1234, processStartTimeMs: 1, processCommandHash: 'a'.repeat(64), snapshotIdentity: 'snapshot:fixture' } });
  const admitted = authorized(provider('pc_work', 'old'));
  const metadata = SessionProviderBindingMetadataV1Schema.parse(admitted.sessionBindingMetadata);
  const initial = { ...admitted, sessionBindingMetadata: metadata,
    runtimeBindingBasis: metadata.runtimeBindingBasis ?? null,
    providerBinding: projectAgentSessionProviderBindingV1({ metadata, materialization: { v: 1, kind: 'spawnEnv' } }),
  };
  const selection = provider('pc_work', 'next');
  const failureCause = { phase: 'provider.model_projection', errorClass: 'Error', errorCode: 'ECONNRESET', httpStatus: null } as const;
  let reads = 0;
  // Only the daemon HTTP boundary is replaced. The strict decoder, authorizer,
  // admission proof, transition coordinator and prompt-fence owner stay real.
  const server = createServer((_request, reply) => {
    const next = authorized(selection);
    const unavailable = ++reads >= (phase === 'before' ? 2 : phase === 'readback_publication' ? 4 : 3);
    const response = unavailable && outcome === 'rejected'
      ? { ok: false, error: { code: 'provider_endpoint_unavailable', message: 'provider_endpoint_unavailable', failureCause } }
      : { ok: true, result: { kind: 'model_transition', status: 'authorized', authorization: {
        selection, policy: 'live', model: { id: selection.modelId, name: 'Next' },
        sessionBindingMetadata: { ...next.sessionBindingMetadata,
          ...(unavailable ? { bindingSecurityFingerprint: 'security:changed' } : {}) },
        runtimeBindingBasis: next.runtimeBindingBasis,
      } } };
    AgentRuntimeDaemonServiceResponseV1Schema.parse(response);
    reply.setHeader('content-type', 'application/json');
    reply.end(JSON.stringify(response));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected loopback daemon port');
  await publishAgentRuntimeDaemonServiceAuthority({ ...authority, httpPort: address.port, capability: 'A'.repeat(43) });
  const input = createSessionProviderInputConsumer({
    messageQueue: new MessageQueue2<{ id: string }, string>(() => 'mode'),
    session: { waitForMetadataUpdate: () => new Promise<boolean>(() => {}) },
  });
  let coordinator: ReturnType<typeof createSessionModelTransitionCoordinator> | undefined;
  const authorize = createSessionModelTransitionAuthorizer({ sessionId: authority.sessionId, machineId: 'machine-1', agentId: 'claude',
    agentTargetKey: initial.selection.agentTargetKey, nativeModelApplyPolicy: 'live',
    readActiveTarget: () => coordinator?.readActiveTarget() ?? initial,
    authorizeProviderTarget: (request, signal) => authorizeCurrentAgentRuntimeDaemonModelTransition({
      authority, selection: request.selection, requestId: 'currentness', signal, timeoutMs: null,
    }),
  });
  let runtimeModelId = initial.selection.modelId;
  const unused = async (): Promise<never> => { throw new Error('Unexpected prompt custody transfer'); };
  coordinator = createSessionModelTransitionCoordinator({ runId: 'currentness', agentTargetKey: initial.selection.agentTargetKey,
    initialActiveTarget: initial, initialActiveTargetConfirmed: true, readModelSelectionIntent: () => null,
    isCurrentRun: () => true, checkCurrentPublisherAuthority: async () => true, authorize,
    publishIntent: async () => ({ accepted: true, updatedAt: 1 }),
    applyRuntime: async target => { runtimeModelId = target.selection.modelId;
      return phase.startsWith('readback') ? { status: 'unproven', readbackAfterCompletion: true } : { status: 'applied' }; },
    readRuntimeModelId: () => runtimeModelId,
    publishActive: async () => {}, revokeActiveSelectionProof: async () => {},
    fencePromptAdmission: async epochId => { await input.enforceProviderInputAdmission({ kind: 'action_required',
      reason: 'generation_pending', serviceId: 'host-runtime', groupId: 'model-transition', epochId }); },
    clearPromptAdmission: async epochId => { await input.clearProviderInputAdmission({ serviceId: 'host-runtime', groupId: 'model-transition', epochId }); },
    transferPromptAdmission: unused,
  });
  try {
    const result = await coordinator.submit(selection, { source: 'command' });
    expect(result).toMatchObject({ ok: false, status: phase === 'before' ? 'apply_failed' : 'reconciliation_required' });
    if (outcome === 'rejected') expect(result).toMatchObject({ failureCause: { actionCause: failureCause } });
    else expect(result).not.toMatchObject({ failureCause: { actionCause: { errorCode: 'ECONNRESET' } } });
    expect(runtimeModelId).toBe(phase === 'before' ? 'old' : 'next');
  } finally {
    await coordinator.dispose();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
});

it.each([
  ['a reported model outside the Provider catalog', 'provider_model_not_found', false],
  ['a matching model whose re-authorization is refused', 'provider_compatibility_unverified', false],
  ['a confirmed model that later loses authorization', 'provider_compatibility_unverified', true],
] as const)('reports the daemon\'s Provider refusal code on the unconfirmed applied target: %s', async (scenario, code, confirmed) => {
  const root = await mkdtemp(join(tmpdir(), 'model-confirmation-refusal-'));
  const authority = await createAgentRuntimeDaemonServiceAuthorityFixture({ happyHomeDir: root,
    runner: { pid: 1234, processStartTimeMs: 1, processCommandHash: 'a'.repeat(64), snapshotIdentity: 'snapshot:fixture' } });
  const admitted = authorized(provider('pc_work', 'old'));
  const metadata = SessionProviderBindingMetadataV1Schema.parse(admitted.sessionBindingMetadata);
  const initial = { ...admitted, sessionBindingMetadata: metadata,
    runtimeBindingBasis: metadata.runtimeBindingBasis ?? null,
    providerBinding: projectAgentSessionProviderBindingV1({ metadata, materialization: { v: 1, kind: 'spawnEnv' } }),
  };
  // Only the daemon HTTP boundary is replaced, with the reply the daemon control
  // route sends for a Provider refusal: its code and no cause. The runner client,
  // authorizer, proof binding and coordinator stay real.
  const server = createServer((request, reply) => {
    request.resume();
    const response = { ok: false, error: { code, message: code } };
    AgentRuntimeDaemonServiceResponseV1Schema.parse(response);
    reply.setHeader('content-type', 'application/json');
    reply.end(JSON.stringify(response));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected loopback daemon port');
  await publishAgentRuntimeDaemonServiceAuthority({ ...authority, httpPort: address.port, capability: 'A'.repeat(43) });
  let coordinator: ReturnType<typeof createSessionModelTransitionCoordinator> | undefined;
  const authorize = createSessionModelTransitionAuthorizer({ sessionId: authority.sessionId, machineId: 'machine-1', agentId: 'claude',
    agentTargetKey: initial.selection.agentTargetKey, nativeModelApplyPolicy: 'live',
    readActiveTarget: () => coordinator?.readActiveTarget() ?? initial,
    authorizeProviderTarget: (request, signal) => authorizeCurrentAgentRuntimeDaemonModelTransition({
      authority, selection: request.selection, requestId: 'confirmation-refusal', signal, timeoutMs: null,
    }),
  });
  let reported: string | null = scenario === 'a reported model outside the Provider catalog' ? 'old-20261201' : 'old';
  let observe!: (modelId?: string | null) => void;
  const fence = vi.fn(async () => undefined);
  const unused = async (): Promise<never> => { throw new Error('Unexpected runtime effect'); };
  const live = createSessionModelTransitionCoordinator({ runId: 'confirmation-refusal', agentTargetKey: initial.selection.agentTargetKey,
    initialActiveTarget: authorize.bindCurrentAuthorizationProof(initial), initialActiveTargetConfirmed: confirmed,
    readModelSelectionIntent: () => null, isCurrentRun: () => true, checkCurrentPublisherAuthority: async () => true, authorize,
    publishIntent: unused, applyRuntime: unused, publishActive: async () => {}, revokeActiveSelectionProof: async () => {},
    fencePromptAdmission: fence, clearPromptAdmission: async () => {}, transferPromptAdmission: unused,
    readRuntimeModelId: () => reported,
    subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; },
  });
  coordinator = live;
  try {
    if (!confirmed) observe(reported);
    await vi.waitFor(async () => expect(await live.readAppliedTarget()).toEqual({
      status: 'unavailable', reason: 'runtime_model_unconfirmed',
      failureCause: expect.objectContaining({ errorCode: code }),
    }));
    expect(fence).not.toHaveBeenCalled();
    if (scenario === 'a reported model outside the Provider catalog') {
      // A runtime that reports no model again no longer explains itself with the old refusal.
      reported = null;
      observe(null);
      await vi.waitFor(async () => expect(await live.readAppliedTarget()).toEqual({
        status: 'unavailable', reason: 'runtime_model_unconfirmed',
      }));
    }
  } finally {
    await live.dispose();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  }
});

describe('the model a child Run starts with', () => {
  const launched = provider('pc_work', 'launched-not-the-default');
  function starting(target: AuthorizedSessionModelTransitionTarget = authorized(launched)) {
    let reported: string | null = null;
    let observe!: (modelId?: string | null) => void;
    const harness = createHarness({ initialTarget: target, initialActiveTargetConfirmed: false,
      readRuntimeModelId: () => reported,
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
    return { ...harness, report: (modelId: string) => { reported = modelId; observe(modelId); } };
  }
  async function settled<T>(promise: Promise<T>): Promise<boolean> {
    return await Promise.race([promise.then(() => true, () => true), new Promise<boolean>(resolve => setTimeout(() => resolve(false), 20))]);
  }

  it('waits through startup for the model the runtime reports', async () => {
    const { coordinator, report } = starting();
    try {
      const target = coordinator.readChildStartTarget({ waitForReady: true });
      expect(await settled(target)).toBe(false);
      report('launched-not-the-default');
      await expect(target).resolves.toMatchObject({ status: 'applied', target: { selection: launched } });
    } finally { await coordinator.dispose(); }
  });

  it('uses the launched model once startup settled without a report, and never publishes it as observed', async () => {
    const { coordinator, publishActive } = starting();
    try {
      const target = coordinator.readChildStartTarget({ waitForReady: true });
      expect(await settled(target)).toBe(false);
      coordinator.markStartupSettled();
      await expect(target).resolves.toMatchObject({ status: 'applied', target: { selection: launched } });
      expect(publishActive).not.toHaveBeenCalled();
      await expect(coordinator.readAppliedTarget()).resolves.toEqual({ status: 'unavailable', reason: 'runtime_model_unconfirmed' });
    } finally { await coordinator.dispose(); }
  });

  it('waits while a Session that is already running changes its model, and starts with the new one', async () => {
    const chosen = provider('pc_work', 'chosen-meanwhile');
    const applying = createDeferred<void>();
    const { coordinator, applyRuntime } = createHarness();
    try {
      coordinator.markStartupSettled();
      applyRuntime.mockImplementation(async () => { await applying.promise; return { status: 'applied' as const }; });
      const change = coordinator.submit(chosen, { source: 'command' });
      await vi.waitFor(() => expect(applyRuntime).toHaveBeenCalled());
      const target = coordinator.readChildStartTarget({ waitForReady: true });
      expect(await settled(target)).toBe(false);
      applying.resolve();
      await change;
      await expect(target).resolves.toMatchObject({ status: 'applied', target: { selection: chosen } });
    } finally { applying.resolve(); await coordinator.dispose(); }
  });

  it('answers with the new model when the choice changes while the old one is checked', async () => {
    const chosen = provider('pc_work', 'chosen-meanwhile');
    const checking = createDeferred<void>();
    const checked = createDeferred<void>();
    const { coordinator } = createHarness({ initialTarget: { ...authorized(launched),
      revalidateBeforeEffect: async () => { checking.resolve(); await checked.promise; return true; } } });
    try {
      coordinator.markStartupSettled();
      const target = coordinator.readChildStartTarget({ waitForReady: true });
      await checking.promise;
      await coordinator.submit(chosen, { source: 'command' });
      checked.resolve();
      await expect(target).resolves.toMatchObject({ status: 'applied', target: { selection: chosen } });
    } finally { checked.resolve(); await coordinator.dispose(); }
  });

  it.each(['the runner stops', 'the caller cancels'] as const)('stops waiting when %s', async (ending) => {
    const { coordinator } = starting();
    const caller = new AbortController();
    const target = coordinator.readChildStartTarget({ waitForReady: true, signal: caller.signal });
    try {
      expect(await settled(target)).toBe(false);
      if (ending === 'the caller cancels') {
        caller.abort();
        await expect(target).rejects.toMatchObject({ name: 'AbortError' });
      } else {
        await coordinator.dispose();
        await expect(target).resolves.toMatchObject({ status: 'unavailable', reason: 'not_accepting' });
      }
    } finally { await coordinator.dispose(); }
  });

  it.each(['before its notice arrives', 'while the launched model is checked'] as const)(
    'uses the model an idle Session first reports %s', async (moment) => {
      let reported: string | null = null;
      let observe!: (modelId?: string | null) => void;
      const reportsWhileChecked = moment === 'while the launched model is checked';
      const { coordinator } = createHarness({ initialTarget: authorized(launched), initialActiveTargetConfirmed: false,
        readRuntimeModelId: () => reported,
        subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; },
        checkCurrentPublisherAuthority: async () => {
          if (reportsWhileChecked && reported === null) { reported = launched.modelId; observe(reported); }
          return true;
        } });
      try {
        coordinator.markStartupSettled();
        if (!reportsWhileChecked) reported = launched.modelId;
        await expect(coordinator.readChildStartTarget({ waitForReady: true })).resolves.toMatchObject({
          status: 'applied', target: { selection: launched } });
      } finally { await coordinator.dispose(); }
    });

  it.each([
    { name: 'starts with the chosen model when the Agent moved to another one by itself', allowed: true },
    { name: 'refuses the chosen model after such a move when it is no longer authorized', allowed: false },
  ])('$name', async ({ allowed }) => {
    let current = true;
    const { coordinator, report } = starting({ ...authorized(launched), revalidateBeforeEffect: async () => current });
    try {
      report(launched.modelId);
      coordinator.markStartupSettled();
      await expect(coordinator.readChildStartTarget({ waitForReady: true })).resolves.toMatchObject({ status: 'applied' });
      report('moved-by-the-agent');
      current = allowed;
      await expect(coordinator.readChildStartTarget({ waitForReady: true })).resolves.toMatchObject(allowed
        ? { status: 'applied', target: { selection: launched } } : { status: 'unavailable' });
      // The Session itself still waits for its person to accept the move or choose again.
      await expect(coordinator.readAppliedTarget()).resolves.toMatchObject({ status: 'unavailable', reason: 'reconciliation_required' });
    } finally { await coordinator.dispose(); }
  });

  it('refuses the launched model when it is no longer authorized', async () => {
    const { coordinator } = starting({ ...authorized(launched), revalidateBeforeEffect: async () => false });
    try {
      coordinator.markStartupSettled();
      await expect(coordinator.readChildStartTarget({ waitForReady: true })).resolves.toMatchObject({
        status: 'unavailable', reason: 'runtime_model_unconfirmed' });
    } finally { await coordinator.dispose(); }
  });
});

describe('createSessionModelTransitionCoordinator', () => {
  it('dispatches an exact Connected Account selection and refuses another endpoint for the same model', async () => {
    const selection = native('anthropic/claude-sonnet');
    const ref = ConnectedAccountSessionModelRefV2Schema.parse({
      source: 'connected_account', purpose: {
        consumer: { pluginId: 'provider.test', localId: 'gateway' }, purpose: 'inference',
      }, endpointTemplateId: 'messages', agentTargetKey: selection.agentTargetKey, modelId: selection.modelId,
    });
    const initialTarget = { ...authorized(selection), connectedAccountSelection: ref };
    const harness = createHarness({ initialTarget });
    const dispatch = vi.fn(async () => {});
    const context = {
      source: 'prompt' as const,
      runWithActiveSelection: async (transfer: Parameters<NonNullable<Parameters<typeof harness.coordinator.submit>[1]['runWithActiveSelection']>>[0]) => {
        await transfer({ abortSignal: new AbortController().signal, dispatch });
      },
    };
    try {
      await expect(harness.coordinator.submit(ref, context)).resolves.toMatchObject({ ok: true, status: 'already_active' });
      await expect(harness.coordinator.submit({ ...ref, endpointTemplateId: 'responses' }, context)).resolves.toMatchObject({
        ok: false, status: 'restart_required', reason: 'provider_binding_changed',
      });
      expect(dispatch).toHaveBeenCalledOnce();
    } finally { await harness.coordinator.dispose(); }
  });

  it('reopens the same Connected Account on the next model and dispatches the waiting prompt', async () => {
    const current = native('current');
    const next = native('next');
    const purpose = { consumer: { pluginId: 'provider.test', localId: 'gateway' }, purpose: 'inference' };
    const ref = ConnectedAccountSessionModelRefV2Schema.parse({
      source: 'connected_account', purpose, endpointTemplateId: 'messages',
      agentTargetKey: current.agentTargetKey, modelId: current.modelId,
    });
    const connectedAccountBinding = {
      purpose,
      target: { kind: 'group' as const, service: { pluginId: 'account.test', localId: 'api' }, groupId: 'working' },
    };
    const requested = { ...ref, modelId: next.modelId };
    const harness = createHarness({
      initialTarget: { ...authorized(current, 'restart_session'), connectedAccountSelection: ref, connectedAccountBinding },
    });
    const dispatch = vi.fn(async () => {});
    try {
      await expect(harness.coordinator.submit(requested, { source: 'command', applyTiming: 'next_prompt' }))
        .resolves.toMatchObject({ ok: true, status: 'armed' });
      await expect(harness.coordinator.submit(requested, {
        source: 'prompt',
        restartRuntime: { required: false, run: async () => {
          expect(harness.coordinator.readReplacementPersonalModelSelection()?.ref).toEqual(requested);
          await harness.coordinator.admitReplacementTarget({
            ...authorized(next, 'restart_session'), connectedAccountSelection: requested, connectedAccountBinding,
          });
        } },
        runWithActiveSelection: async transfer => { await transfer({ abortSignal: new AbortController().signal, dispatch }); },
      })).resolves.toMatchObject({ ok: true });
      expect(harness.coordinator.readEffectiveModelSelection()).toEqual(requested);
      expect(dispatch).toHaveBeenCalledOnce();
    } finally { await harness.coordinator.dispose(); }
  });

  it('publishes the admitted Connected Account route when a reopened Claude runtime reports its first model', async () => {
    const current = native('previous-model');
    const next = native('next-model');
    const ref = ConnectedAccountSessionModelRefV2Schema.parse({
      source: 'connected_account',
      purpose: { consumer: { pluginId: 'provider.test', localId: 'gateway' }, purpose: 'inference' },
      endpointTemplateId: 'messages', agentTargetKey: current.agentTargetKey, modelId: current.modelId,
    });
    const connectedAccountBinding = {
      purpose: ref.purpose,
      target: { kind: 'account' as const, account: { service: { pluginId: 'account.test', localId: 'api' }, accountId: 'mine' } },
    };
    const requested = { ...ref, endpointTemplateId: 'next-messages', modelId: next.modelId };
    const successor = { ...authorized(next, 'restart_session'), connectedAccountSelection: requested, connectedAccountBinding };

    const exec = createSdkExecFixture();
    const ctx = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, {
      exec: exec.service, sessionHooks: createSessionHooksFixture().service,
    });
    const operations = createClaudeAgentSdkTurnOperations({
      ctx, directory: '/tmp/claude-project', launchEnv: {}, permissionMode: 'default',
      happierSessionId: 'session-models', initialModelId: next.modelId,
    });
    const bindModels = vi.fn((_source: AgentSessionModelsSource) => ({ dispose() {} }));
    const context = { session: { services: {
      activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: bindModels },
    } } } as unknown as AgentSessionRuntimeContext;
    const configuration = {
      mode: { value: null, updatedAtMs: 1 }, model: { value: next.modelId, updatedAtMs: 1 },
      permissionIntent: { value: 'default', updatedAtMs: 1 }, options: {},
    } as const;
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create', sessionId: 'session-models', cwd: '/tmp/claude-project', configuration,
    }, context);
    const source = bindModels.mock.calls[0]![0];
    const harness = createHarness({
      initialTarget: { ...authorized(current, 'restart_session'), connectedAccountSelection: ref, connectedAccountBinding },
      readRuntimeModelId: () => source.read().currentModelId,
      subscribeRuntimeModelChanges: handler => {
        const subscription = source.subscribe(snapshot => handler(snapshot.currentModelId));
        return () => subscription.dispose();
      },
    });
    harness.applyRuntime.mockImplementation(async () =>
      mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult(
        toHostConfigurationOutcome(await session.updateConfiguration!(configuration)),
      ));
    try {
      await expect(harness.coordinator.submit(requested, { source: 'command', applyTiming: 'next_prompt' }))
        .resolves.toMatchObject({ ok: true, status: 'armed' });
      const prompt = await harness.coordinator.submit(requested, {
        source: 'prompt',
        restartRuntime: { required: false, run: async () => {
          expect(harness.coordinator.readReplacementPersonalModelSelection()?.ref).toEqual(requested);
          await harness.coordinator.admitReplacementTarget(successor);
        } },
        runWithActiveSelection: async transfer => { await transfer({
          abortSignal: new AbortController().signal,
          dispatch: async () => { await operations.sendProviderTurnPrompt('Use the next model'); },
        }); },
      });
      expect(prompt, JSON.stringify(prompt)).toMatchObject({ ok: true });
      expect(harness.publishActive).toHaveBeenLastCalledWith(successor, null);
      expect(source.read()).toMatchObject({ currentModelId: null });

      await exec.emit({ type: 'assistant', message: { id: 'first-reply', role: 'assistant', model: next.modelId, content: [] } });
      expect(source.read()).toMatchObject({ currentModelId: next.modelId, currentModelEvidence: 'provider_observed' });
      await vi.waitFor(() => expect(harness.publishActive).toHaveBeenLastCalledWith(successor, 'runtime_readback'));
    } finally {
      await harness.coordinator.dispose();
      await session.dispose();
    }
  });

  it('requires an explicit restart for a different exact Pool on the same purpose and model', async () => {
    const selection = native('anthropic/claude-sonnet');
    const purpose = { consumer: { pluginId: 'provider.test', localId: 'gateway' }, purpose: 'inference' };
    const ref = ConnectedAccountSessionModelRefV2Schema.parse({
      source: 'connected_account', purpose, endpointTemplateId: 'messages',
      agentTargetKey: selection.agentTargetKey, modelId: selection.modelId,
    });
    const connectedAccountBinding = {
      purpose,
      target: { kind: 'group' as const,
        service: { pluginId: 'account.test', localId: 'subscription' }, groupId: 'alpha',
      },
    };
    const initialTarget = { ...authorized(selection), connectedAccountSelection: ref, connectedAccountBinding };
    const harness = createHarness({ initialTarget });
    try {
      const currentChoice = { source: 'command' as const, connectedAccountBinding };
      await expect(harness.coordinator.submit(ref, currentChoice)).resolves.toMatchObject({ ok: true, status: 'already_active' });
      const differentPool = {
        source: 'command' as const,
        connectedAccountBinding: {
          ...connectedAccountBinding,
          target: { ...connectedAccountBinding.target, groupId: 'beta' },
        },
      };
      await expect(harness.coordinator.submit(ref, differentPool)).resolves.toMatchObject({
        ok: false, status: 'restart_required', reason: 'provider_binding_changed',
      });
      const runWithActiveSelection = vi.fn();
      await expect(harness.coordinator.submit(ref, { source: 'prompt', runWithActiveSelection })).resolves.toMatchObject({
        ok: false, status: 'restart_required', reason: 'provider_binding_changed',
      });
      expect(runWithActiveSelection).not.toHaveBeenCalled();
      expect(harness.applyRuntime).not.toHaveBeenCalled();
    } finally { await harness.coordinator.dispose(); }
  });

  it('opens a restart-only Provider model after next_prompt intent before checking its materialized binding', async () => {
    const selection = provider('pc_work', 'next');
    const initial = authorized(provider('pc_work', 'old'), 'restart_session');
    const input = createSessionProviderInputConsumer({
      messageQueue: new MessageQueue2<{ id: string }, string>(() => 'mode'),
      session: { waitForMetadataUpdate: () => new Promise<boolean>(() => {}) },
    });
    let coordinator!: ReturnType<typeof createSessionModelTransitionCoordinator>;
    const authorize = createSessionModelTransitionAuthorizer({
      sessionId: 'session-1', machineId: 'machine-1', agentId: 'claude',
      agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'restart_session',
      readActiveTarget: () => coordinator.readActiveTarget(),
      // The daemon authorization transport is the boundary. Keep the real
      // authorizer's binding projection, coordinator and input custody below it.
      authorizeProviderTarget: async request => {
        const target = authorized(request.selection, 'restart_session');
        const model = target.sessionBindingMetadata?.model;
        if (!model) throw new Error('Expected the authorized model');
        return { selection: request.selection, policy: 'restart_session', model,
          sessionBindingMetadata: target.sessionBindingMetadata!, runtimeBindingBasis: target.runtimeBindingBasis! };
      },
    });
    let durableIntent = initial.selection;
    let runtimeModelId = initial.selection.modelId;
    let opened = 0;
    let dispatched = false;
    coordinator = createSessionModelTransitionCoordinator({
      runId: 'restart-only-provider', agentTargetKey: selection.agentTargetKey,
      initialActiveTarget: initial, initialActiveTargetConfirmed: true,
      readModelSelectionIntent: () => null, isCurrentRun: () => true,
      checkCurrentPublisherAuthority: async () => true, authorize,
      publishIntent: async ref => {
        if ('source' in ref) throw new Error('Expected Provider tuple');
        durableIntent = ref;
        return { accepted: true, updatedAt: 1 };
      },
      // Native configuration and reopen are external effects.
      applyRuntime: async target => {
        expect(target.providerBinding?.model.id).toBe(selection.modelId);
        runtimeModelId = target.selection.modelId;
        return { status: 'applied' };
      },
      publishActive: async () => {}, revokeActiveSelectionProof: async () => {},
      fencePromptAdmission: async epochId => {
        await input.enforceProviderInputAdmission({ kind: 'action_required', reason: 'generation_pending',
          serviceId: 'host-runtime', groupId: 'model-transition', epochId });
      },
      clearPromptAdmission: async epochId => {
        await input.clearProviderInputAdmission({ serviceId: 'host-runtime', groupId: 'model-transition', epochId });
      },
      transferPromptAdmission: async (epochId, opts) => await input.runProviderInputDispatchFromAdmission({
        admission: { kind: 'action_required', reason: 'generation_pending',
          serviceId: 'host-runtime', groupId: 'model-transition', epochId }, ...opts,
      }),
    });
    try {
      await expect(coordinator.submit(selection, { source: 'command', applyTiming: 'next_prompt' }))
        .resolves.toMatchObject({ ok: false, status: 'restart_required' });
      expect(durableIntent).toEqual(selection);
      await expect(coordinator.submit(durableIntent, {
        source: 'prompt', restartRuntime: { required: false, run: async () => {
          opened++;
          const successor = authorize.bindCurrentAuthorizationProof(authorized(selection, 'restart_session'));
          await coordinator.admitReplacementTarget(successor);
          runtimeModelId = selection.modelId;
        } },
        runWithActiveSelection: async transfer => {
          await transfer({ abortSignal: new AbortController().signal, dispatch: async () => {
            expect(runtimeModelId).toBe(selection.modelId);
            dispatched = true;
          } });
        },
      })).resolves.toMatchObject({ ok: true, activeSelection: selection });
      expect(opened).toBe(1);
      expect(dispatched).toBe(true);
    } finally { await coordinator.dispose(); }
  });

  it.each(['pc_work', null] as const)('leaves a Connected Account for another source only where that source can open (%s)', async connection => {
    const selection = native('meta/muse');
    const descriptor = runtimeBinding(ProviderConnectionIdSchema.parse('pc_fixture'), 'muse');
    const purpose = { consumer: { pluginId: 'provider.test', localId: 'gateway' }, purpose: 'inference' };
    const initialTarget: AuthorizedSessionModelTransitionTarget = {
      ...authorized(selection, 'restart_session'),
      connectedAccountSelection: { source: 'connected_account', purpose, endpointTemplateId: 'messages', agentTargetKey: selection.agentTargetKey, modelId: selection.modelId },
      providerBinding: {
        source: { kind: 'connected_account', purpose,
          account: { service: { pluginId: 'connected.test', localId: 'muse' }, accountId: 'selected' } },
        model: descriptor.model, upstream: descriptor.upstream, materialization: descriptor.materialization,
      },
    };
    const authorize = createSessionModelTransitionAuthorizer({
      sessionId: 'source-session', machineId: 'machine-1', agentId: 'claude',
      agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'live', readActiveTarget: () => initialTarget,
    });
    const harness = createHarness({ initialTarget, authorize });
    const reopen = vi.fn(async () => { throw new Error('Reopened in place'); });
    const dispatch = vi.fn(async () => {});
    const next = connection ? provider(connection, 'next') : native('next');
    try {
      const result = await harness.coordinator.submit(next, { source: 'prompt', restartRuntime: { required: false, run: reopen },
        runWithActiveSelection: async transfer => { await transfer({ abortSignal: new AbortController().signal, dispatch }); } });
      // The Agent's own sign-in is prepared by a full start; a saved connection prepares its own in place.
      expect(reopen).toHaveBeenCalledTimes(connection ? 1 : 0);
      if (!connection) expect(result).toMatchObject({ ok: false, status: 'restart_required', reason: 'provider_binding_changed' });
      expect(dispatch).not.toHaveBeenCalled();
    } finally { await harness.coordinator.dispose(); }
  });

  it('brings back an account the start left out for the Provider only through a full start', async () => {
    const harness = createHarness({ initialTarget: authorized(provider('pc_gateway', 'shared'), 'restart_session'), startLeftAccountOut: () => true });
    const reopen = vi.fn(async () => {});
    const context = { source: 'prompt' as const, restartRuntime: { required: false, run: reopen },
      runWithActiveSelection: async () => { throw new Error('Sent without the account'); } };
    try {
      await expect(harness.coordinator.submit(native('default'), context)).resolves
        .toMatchObject({ ok: false, status: 'restart_required', reason: 'provider_binding_changed' });
      expect(reopen).not.toHaveBeenCalled();
    } finally { await harness.coordinator.dispose(); }
  });

  it('keeps a saved gateway open on its pool\'s shared account and leaves it only through a full start', async () => {
    const selection = provider('pc_gateway', 'shared');
    const team: TeamCredentialProviderModelSelectionV1 = { kind: 'team_credential_provider_model', resourceId: 'resource', teamId: 'team',
      expectedResourceRevision: 2, deliveryMode: 'brokered', agentTargetKey: selection.agentTargetKey, modelId: selection.modelId };
    const harness = createHarness({ initialTarget: { ...authorized(selection), readAppliedTeamCredentialModel: () => team },
      authorize: async () => { throw new Error('The person\'s own accounts of this gateway were asked'); } });
    const dispatch = vi.fn(async () => {});
    const context = { source: 'prompt' as const, runWithActiveSelection: async (
      ...[transfer]: Parameters<NonNullable<Parameters<typeof harness.coordinator.submit>[1]['runWithActiveSelection']>>) => {
      await transfer({ abortSignal: new AbortController().signal, dispatch }); } };
    const fullStart = { ok: false, status: 'restart_required', reason: 'provider_binding_changed' };
    try {
      await expect(harness.coordinator.submit(selection, context)).resolves.toMatchObject({ ok: true, status: 'already_active' });
      expect(dispatch).toHaveBeenCalledOnce();
      await expect(harness.coordinator.submit(provider('pc_gateway', 'another'), context)).resolves.toMatchObject(fullStart);
      await expect(harness.coordinator.submit(native('shared'), context)).resolves.toMatchObject(fullStart);
      expect(dispatch).toHaveBeenCalledOnce();
      expect(harness.applyRuntime).not.toHaveBeenCalled();
    } finally { await harness.coordinator.dispose(); }
  });

  it.each(['metadata', 'prompt'] as const)('retains an admitted Connected Account source when %s echoes its native model intent', async source => {
    const selection = native('meta/muse-spark-1.3-contributor');
    const descriptor = runtimeBinding(ProviderConnectionIdSchema.parse('pc_fixture'), 'muse-spark-1.3-contributor');
    let sourceCurrent = true;
    const initialTarget: AuthorizedSessionModelTransitionTarget = {
      ...authorized(selection, 'restart_session'),
      revalidateBeforeEffect: async () => sourceCurrent,
      providerBinding: {
        source: { kind: 'connected_account',
          purpose: { consumer: { pluginId: 'agent.test', localId: 'coding' }, purpose: 'inference' },
          account: { service: { pluginId: 'connected.test', localId: 'muse' }, accountId: 'selected' } },
        model: descriptor.model, upstream: descriptor.upstream, materialization: descriptor.materialization,
      },
    };
    const authorize = createSessionModelTransitionAuthorizer({
      sessionId: 'source-session', machineId: 'machine-1', agentId: 'claude',
      agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => initialTarget,
    });
    const harness = createHarness({ initialTarget, authorize });
    try {
      await expect(harness.coordinator.submit(selection, { source, reuseInitialAdmission: source === 'metadata',
        runWithActiveSelection: async transfer => {
          await transfer({ abortSignal: new AbortController().signal, dispatch: async () => {
            expect(harness.coordinator.readActiveTarget().providerBinding).toEqual(initialTarget.providerBinding);
          } });
        },
      }))
        .resolves.toMatchObject({ ok: true, status: 'already_active' });
      expect(harness.coordinator.readActiveTarget().providerBinding).toEqual(initialTarget.providerBinding);
      expect(harness.applyRuntime).not.toHaveBeenCalled();
      const replacement = await authorize({ ...selection, modelId: 'meta/another-model' });
      expect(replacement).toMatchObject({ policy: 'restart_session', providerBinding: null });
      sourceCurrent = false;
      expect(await authorize.bindCurrentAuthorizationProof(initialTarget).revalidateBeforeEffect()).toBe(false);
      await expect(harness.coordinator.readAppliedTarget()).resolves.toMatchObject({
        status: 'unavailable', reason: 'runtime_model_unconfirmed',
      });
    } finally { await harness.coordinator.dispose(); }
  });

  it.each(['native refusal', 'spawn policy', 'provider spawn policy'] as const)('reprepares a %s model inside prompt custody before dispatch', async source => {
    const selection = source === 'provider spawn policy' ? provider('pc_next', 'next') : native('next');
    let runtimeModelId = 'old';
    const initial = source === 'provider spawn policy' ? provider('pc_old', 'old') : native('old');
    const harness = createHarness({ initial, authorize: async requested => ({
      ...authorized(requested), policy: source === 'native refusal' ? 'live' : 'restart_session',
    }) });
    // Native configuration/reopen are external effects. The scheduler,
    // authorization, publication and custody transfer below remain real.
    harness.applyRuntime.mockImplementation(async () => runtimeModelId === selection.modelId
      ? { status: 'applied' } : { status: 'requires_restart' });
    let restartCount = 0;
    let dispatched = false;
    const context = {
      source: 'prompt' as const,
      restartRuntime: { required: false, run: async () => {
          restartCount++;
          expect(harness.publishIntent).toHaveBeenCalledWith(selection);
          expect(harness.publishActive).not.toHaveBeenCalled();
          if (source === 'provider spawn policy') {
            const openedTarget = harness.coordinator.readReplacementTarget();
            expect(openedTarget.selection).toEqual(selection);
            await harness.coordinator.admitReplacementTarget(openedTarget);
          }
          runtimeModelId = selection.modelId;
        } },
      runWithActiveSelection: async (...[transfer, change]: Parameters<NonNullable<Parameters<typeof harness.coordinator.submit>[1]['runWithActiveSelection']>>) => {
        await transfer({ abortSignal: new AbortController().signal, dispatch: async () => {
          expect(change).toEqual({ from: initial, to: selection });
          expect(runtimeModelId).toBe(selection.modelId);
          expect(harness.coordinator.readActiveTarget().selection).toEqual(selection);
          dispatched = true;
        } });
      },
    };
    await expect(harness.coordinator.submit(selection, context)).resolves.toMatchObject({ ok: true, activeSelection: selection });
    expect(restartCount).toBe(1);
    expect(dispatched).toBe(true);
    await harness.coordinator.dispose();
  });

  it('reopens a current V2 Team revision carried by the next prompt before dispatch', async () => {
    const selection = native('model');
    let appliedTeam = { kind: 'team_credential_provider_model' as const, resourceId: 'resource', teamId: 'team',
      expectedResourceRevision: 0, deliveryMode: 'brokered' as const, agentTargetKey: selection.agentTargetKey, modelId: selection.modelId };
    const { kind: _kind, ...ref } = appliedTeam;
    const current = SessionModelSelectionV2Schema.parse({ v: 2, updatedAt: 42, ref: {
      source: 'team_resource', ...ref, expectedResourceRevision: 2,
    } });
    const initialTarget = { ...authorized(selection), readAppliedTeamCredentialModel: () => appliedTeam };
    const authorize = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1',
      agentId: 'claude', agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => initialTarget });
    const harness = createHarness({ initialTarget, authorize });
    let dispatched = false;
    try {
      const result = await harness.coordinator.submit(current.ref, { source: 'prompt',
        restartRuntime: { required: false, run: async () => { appliedTeam = { ...appliedTeam, expectedResourceRevision: 2 }; } },
        runWithActiveSelection: async transfer => { await transfer({ abortSignal: new AbortController().signal,
          dispatch: async () => { dispatched = true; expect(appliedTeam.expectedResourceRevision).toBe(2); } }); },
      });
      expect(result).toMatchObject({ ok: true });
      expect(dispatched).toBe(true);
      expect(harness.publishIntent).toHaveBeenCalledWith(current.ref);
    } finally { await harness.coordinator.dispose(); }
  });

  it('clears the opened Team route before dispatching an explicit V2 native choice', async () => {
    const selection = native('same-model');
    let appliedTeam: TeamCredentialProviderModelSelectionV1 | null = {
      kind: 'team_credential_provider_model', resourceId: 'resource', teamId: 'team',
      expectedResourceRevision: 2, deliveryMode: 'brokered', ...selection,
    };
    const initialTarget = { ...authorized(selection), readAppliedTeamCredentialModel: () => appliedTeam };
    const authorize = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1',
      agentId: 'claude', agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => initialTarget });
    const harness = createHarness({ initialTarget, authorize });
    const ref = { source: 'native' as const, agentTargetKey: selection.agentTargetKey, modelId: selection.modelId };
    try {
      await expect(harness.coordinator.submit(ref, { source: 'prompt',
        restartRuntime: { required: true, run: async () => { appliedTeam = null; } },
        runWithActiveSelection: async transfer => { await transfer({ abortSignal: new AbortController().signal,
          dispatch: async () => { expect(appliedTeam).toBeNull(); } }); },
      })).resolves.toMatchObject({ ok: true });
      expect(harness.publishIntent).toHaveBeenCalledWith(ref);
    } finally { await harness.coordinator.dispose(); }
  });

  it("names the own Provider to the reopen that leaves a Team's account, and no personal choice while the Team stays", async () => {
    const selection = native('team-model');
    const opened: TeamCredentialProviderModelSelectionV1 = {
      kind: 'team_credential_provider_model', resourceId: 'resource', teamId: 'team',
      expectedResourceRevision: 2, deliveryMode: 'brokered', ...selection,
    };
    const reopenOn = async (ref: SessionModelRef) => {
      const harness = createHarness({ initialTarget: { ...authorized(selection), readAppliedTeamCredentialModel: () => opened },
        authorize: async next => authorized(next, 'restart_session') });
      const named: unknown[] = [];
      try {
        await harness.coordinator.submit(ref, { source: 'prompt',
          restartRuntime: { required: true, run: async () => { named.push(harness.coordinator.readReplacementPersonalModelSelection()?.ref); } },
          runWithActiveSelection: async transfer => { await transfer({ abortSignal: new AbortController().signal, dispatch: async () => undefined }); } });
      } finally { await harness.coordinator.dispose(); }
      return named;
    };

    const own = provider('pc_own', 'own-model');
    expect(await reopenOn(own)).toEqual([own]);
    expect(await reopenOn({ source: 'team_resource', resourceId: 'resource', teamId: 'team', expectedResourceRevision: 2,
      deliveryMode: 'brokered', agentTargetKey: selection.agentTargetKey, modelId: 'other-team-model' })).toEqual([undefined]);
  });

  it.each([['codex', 'brokered'], ['codex', 'direct'], ['claude', 'direct'],
    ['pi', 'brokered'], ['opencode', 'brokered']] as const)(
    'keeps the %s %s binding opened at revision 4 when startup echoes retained revision 2', async (agentId, deliveryMode) => {
    const selection = { ...native('muse-spark-1.3-contributor'), agentTargetKey: `agent:happier.agent.${agentId}/${agentId}` };
    const opened: TeamCredentialProviderModelSelectionV1 = {
      kind: 'team_credential_provider_model', resourceId: 'muse-resource', teamId: 'muse-team',
      expectedResourceRevision: 4, deliveryMode, agentTargetKey: selection.agentTargetKey, modelId: selection.modelId,
    };
    const intent = SessionModelSelectionV2Schema.parse({ v: 2, updatedAt: 42, ref: {
      source: 'team_resource', resourceId: opened.resourceId, teamId: opened.teamId,
      deliveryMode, expectedResourceRevision: 2, agentTargetKey: selection.agentTargetKey, modelId: selection.modelId,
    } });
    const initialTarget = { ...authorized(selection), readAppliedTeamCredentialModel: () => opened };
    const authorize = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1',
      agentId, agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'restart_session',
      readActiveTarget: () => initialTarget });
    const harness = createHarness({ initialTarget, authorize, readModelSelectionIntent: () => intent });
    try {
      await expect(harness.coordinator.submit(intent.ref, { source: 'metadata', reuseInitialAdmission: true }))
        .resolves.toMatchObject({ ok: true, status: 'already_active' });
      expect(harness.coordinator.readArmedSelection()).toBeNull();
      const dispatch = vi.fn(async () => undefined);
      await expect(harness.coordinator.submit(selection, { source: 'prompt', runWithActiveSelection: async transfer => {
        await transfer({ abortSignal: new AbortController().signal, dispatch });
      } })).resolves.toMatchObject({ ok: true, status: 'already_active' });
      expect(dispatch).toHaveBeenCalledOnce();
    } finally { await harness.coordinator.dispose(); }
  });

  it.each([native('review-model'), provider('pc_review', 'review-model')])(
    'dispatches a first prompt carrying the durable launch selection %j without requiring a second metadata write',
    async selection => {
      const initialTarget = authorized(selection);
      const ref = selection.providerConnectionId === null
        ? { source: 'native' as const, agentTargetKey: selection.agentTargetKey, modelId: selection.modelId }
        : { ...selection, source: 'account_provider_connection' as const };
      const harness = createHarness({
        initialTarget,
        readModelSelectionIntent: () => SessionModelSelectionV2Schema.parse({ v: 2, updatedAt: 1, ref }),
        publishIntent: async () => {
          throw Object.assign(new Error('Owner-private tuple unavailable'), {
            code: 'metadata_privacy_upgrade_required', retryable: false,
          });
        },
      });
      const dispatch = vi.fn(async () => undefined);
      try {
        await expect(harness.coordinator.submit(selection, {
          source: 'prompt',
          runWithActiveSelection: async transfer => {
            await transfer({ abortSignal: new AbortController().signal, dispatch });
          },
        })).resolves.toMatchObject({ ok: true, status: 'already_active' });
        expect(dispatch).toHaveBeenCalledOnce();
      } finally {
        await harness.coordinator.dispose();
      }
    },
  );

  it('reopens a changed Provider binding without rewriting the retained prompt model', async () => {
    const connectionId = ProviderConnectionIdSchema.parse('pc_review');
    const selection = provider(connectionId, 'review-model');
    const intent = SessionModelSelectionV2Schema.parse({ v: 2, updatedAt: 1,
      ref: { ...selection, source: 'account_provider_connection' } });
    const activeBasis = runtimeBindingBasis(connectionId);
    const currentBasis = runtimeBindingBasis(connectionId, 'https://rotated.example/v1');
    const bindingMetadata = providerBindingMetadata(connectionId, selection.modelId);
    const initialTarget = {
      ...authorized(selection),
      providerBinding: runtimeBinding(connectionId, selection.modelId, activeBasis),
      sessionBindingMetadata: { ...bindingMetadata, runtimeBindingBasis: activeBasis },
      runtimeBindingBasis: activeBasis,
    };
    const harness = createHarness({
      initialTarget,
      readModelSelectionIntent: () => intent,
      publishIntent: async () => {
        throw Object.assign(new Error('Owner-private tuple unavailable'), { code: 'metadata_privacy_upgrade_required' });
      },
    });
    const authorizer = createSessionModelTransitionAuthorizer({
      sessionId: 'session-provider-rotation', machineId: 'machine-1', agentId: 'claude',
      agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: harness.coordinator.readActiveTarget,
      authorizeProviderTarget: async () => ({
        selection: { ...selection, providerConnectionId: connectionId },
        policy: 'restart_session',
        model: runtimeBinding(connectionId, selection.modelId, currentBasis).model,
        sessionBindingMetadata: { ...bindingMetadata, runtimeBindingBasis: currentBasis },
        runtimeBindingBasis: currentBasis,
      }),
    });
    harness.authorize.mockImplementation(authorizer);
    const reopen = vi.fn(async () => {
      const target = harness.coordinator.readReplacementTarget();
      expect(target.runtimeBindingBasis).toEqual(currentBasis);
      await harness.coordinator.admitReplacementTarget(authorizer.bindCurrentAuthorizationProof({
        ...target,
        providerBinding: runtimeBinding(connectionId, selection.modelId, currentBasis),
      }));
    });
    const dispatch = vi.fn(async () => undefined);
    try {
      await expect(harness.coordinator.submit(selection, {
        source: 'prompt',
        restartRuntime: { required: false, run: reopen },
        runWithActiveSelection: async transfer => {
          await transfer({ abortSignal: new AbortController().signal, dispatch });
        },
      })).resolves.toMatchObject({ ok: true, status: 'applied', activeSelection: selection });
      expect(reopen).toHaveBeenCalledOnce();
      expect(dispatch).toHaveBeenCalledOnce();
    } finally {
      await harness.coordinator.dispose();
    }
  });

  it('cancels a durable restart-required intent when a prompt selects the still-active model', async () => {
    const active = native('still-active');
    const pending = provider('pc_review', 'requires-restart');
    const pendingRef = { ...pending, source: 'account_provider_connection' as const };
    let metadata = { modelSelectionIntentV2: SessionModelSelectionV2Schema.parse({ v: 2, updatedAt: 1, ref: pendingRef }) };
    const harness = createHarness({
      initialTarget: authorized(active),
      readModelSelectionIntent: () => readSessionModelSelectionV2FromMetadata(metadata),
      authorize: async selection => authorized(selection, selection.modelId === pending.modelId ? 'restart_session' : 'live'),
      publishIntent: async selection => {
        if ('source' in selection) throw new Error('Expected the native model tuple');
        const candidate = createModelIntentMetadataCasCandidate({ selection });
        metadata = candidate.update(metadata);
        return { accepted: candidate.readState().accepted, updatedAt: candidate.readState().updatedAt ?? 0 };
      },
    });
    try {
      await expect(harness.coordinator.submit(pendingRef, { source: 'metadata' }))
        .resolves.toMatchObject({ ok: false, status: 'restart_required' });
      const dispatch = vi.fn(async () => undefined);
      await expect(harness.coordinator.submit(active, {
        source: 'prompt',
        runWithActiveSelection: async transfer => {
          await transfer({ abortSignal: new AbortController().signal, dispatch });
        },
      })).resolves.toMatchObject({ ok: true, status: 'already_active' });
      expect(metadata).toMatchObject({ modelSelectionIntentV1: { selection: active } });
      expect(readSessionModelSelectionV2FromMetadata(metadata)).toBeNull();
      expect(harness.coordinator.readArmedSelection()).toBeNull();
      expect(dispatch).toHaveBeenCalledOnce();
    } finally {
      await harness.coordinator.dispose();
    }
  });

  it('retains the tuple owner cause when a new prompt model requires a refused write', async () => {
    const active = native('still-active');
    const harness = createHarness({
      initial: active,
      publishIntent: async () => {
        throw Object.assign(new Error('Owner-private tuple unavailable'), {
          code: 'metadata_privacy_upgrade_required', retryable: false,
        });
      },
    });
    const dispatch = vi.fn(async () => undefined);
    try {
      await expect(harness.coordinator.submit(native('different-model'), {
        source: 'prompt',
        runWithActiveSelection: async transfer => {
          await transfer({ abortSignal: new AbortController().signal, dispatch });
        },
      })).resolves.toMatchObject({
        ok: false, status: 'apply_failed',
        failureCause: { code: 'metadata_privacy_upgrade_required', phase: 'turn_start',
          failureReason: 'session_configuration_invalid', retryable: false },
      });
      expect(dispatch).not.toHaveBeenCalled();
      expect(harness.readCurrent()).toEqual(active);
    } finally {
      await harness.coordinator.dispose();
    }
  });

  it.each([4, 6])('dispatches a resumed Workflow prompt through opened revision 6 with retained intent at revision %s', async retainedRevision => {
    const selection = { ...native('muse-spark-1.3-contributor'), agentTargetKey: 'agent:happier.agent.codex/codex' };
    const ref = { source: 'team_resource' as const, teamId: 'team-1', resourceId: 'muse-resource',
      deliveryMode: 'brokered' as const, expectedResourceRevision: 4, agentTargetKey: selection.agentTargetKey,
      modelId: selection.modelId };
    const metadata = { v: 2 as const, updatedAt: 42, ref: { ...ref, expectedResourceRevision: retainedRevision } };
    const { source: _source, ...opened } = { ...ref, expectedResourceRevision: 6 };
    const initialTarget = { ...authorized(selection), readAppliedTeamCredentialModel: () => ({
      ...opened, kind: 'team_credential_provider_model' as const,
    }) };
    const harness = createHarness({ initialTarget, readModelSelectionIntent: () => metadata,
      publishIntent: async requested => {
        // Home's metadata commit requires the exact current resource revision.
        if ('source' in requested && requested.source === 'team_resource'
          && requested.expectedResourceRevision !== opened.expectedResourceRevision) {
          throw Object.assign(new Error('Team credential binding was rejected by current Session policy'),
            { code: 'session_team_credential_binding_rejected', reason: 'resource_changed' });
        }
        return { accepted: true, updatedAt: 43 };
      },
    });
    const dispatch = vi.fn(async () => undefined);
    try {
      await expect(harness.coordinator.submit(ref, { source: 'prompt', runWithActiveSelection: async transfer => {
        await transfer({ abortSignal: new AbortController().signal, dispatch });
      } })).resolves.toMatchObject({ ok: true, status: 'already_active' });
      expect(dispatch).toHaveBeenCalledOnce();
      expect(harness.publishIntent).not.toHaveBeenCalled();
    } finally { await harness.coordinator.dispose(); }
  });

  it.each([false, true])('compares the startup Team metadata echo with its opened source (changed: %s)', async changed => {
    const selection = native('same-model');
    const team = { kind: 'team_credential_provider_model' as const,
      resourceId: 'resource-1', teamId: 'team-1', expectedResourceRevision: 4,
      deliveryMode: 'brokered' as const, agentTargetKey: selection.agentTargetKey, modelId: selection.modelId };
    const initialTarget = { ...authorized(selection), readAppliedTeamCredentialModel: () => team };
    const { kind: _kind, ...ref } = team;
    const intent = { v: 2 as const, updatedAt: 42,
      ref: { ...ref, source: 'team_resource' as const, resourceId: changed ? 'resource-2' : team.resourceId } };
    const authorize = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1',
      agentId: 'claude', agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => harness.coordinator.readActiveTarget() });
    const harness = createHarness({ initialTarget, authorize, readModelSelectionIntent: () => intent });
    try {
      const result = await harness.coordinator.submit(selection, { source: 'metadata', reuseInitialAdmission: true });
      expect(result).toMatchObject(changed ? { ok: false, status: 'restart_required' }
        : { ok: true, status: 'already_active', activeSelection: selection });
      expect(harness.coordinator.readActiveTarget().readAppliedTeamCredentialModel?.()).toEqual(team);
    } finally { await harness.coordinator.dispose(); }
  });

  it.each([['brokered', 0, true], ['brokered', 1, false], ['vendor-native', 0, false]] as const)(
    'reopens the same Team broker binding for a carried model change before dispatching the next prompt (%s, revision %s)', async (deliveryMode, expectedResourceRevision, canApply) => {
    const selection = native('muse-spark-1.2');
    const next = native('muse-spark-1.3');
    let appliedTeam = { kind: 'team_credential_provider_model' as const,
      resourceId: 'qa-team-delivery-2-1112-muse', teamId: 'team-1', expectedResourceRevision: 0,
      deliveryMode, agentTargetKey: selection.agentTargetKey, modelId: selection.modelId };
    const initialTarget = { ...authorized(selection), readAppliedTeamCredentialModel: () => appliedTeam };
    const candidate = createModelIntentV2MetadataCasCandidate({ selection: { v: 2, updatedAt: 0, ref: {
      source: 'team_resource', resourceId: appliedTeam.resourceId, teamId: appliedTeam.teamId,
      expectedResourceRevision, deliveryMode, agentTargetKey: selection.agentTargetKey, modelId: next.modelId,
    } } });
    const metadata = candidate.update({});
    const authorize = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1',
      agentId: 'claude', agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => harness.coordinator.readActiveTarget() });
    const harness = createHarness({ initialTarget, authorize,
      readModelSelectionIntent: () => readSessionModelSelectionV2FromMetadata(metadata) });
    let restarts = 0;
    let dispatched = false;
    try {
      const requested = harness.coordinator.readArmedSelection();
      expect(requested).toEqual(next);
      if (!requested) throw new Error('Expected pending Team model intent for the next prompt');
      const result = await harness.coordinator.submit(requested, { source: 'prompt',
        restartRuntime: { required: false, run: async () => {
          restarts++;
          // The process boundary opens the replacement with the requested model.
          expect(harness.coordinator.readReplacementTarget().selection).toEqual(next);
          appliedTeam = { ...appliedTeam, modelId: next.modelId };
        } },
        runWithActiveSelection: async transfer => {
          await transfer({ abortSignal: new AbortController().signal, dispatch: async () => {
            dispatched = true;
            expect(harness.coordinator.readActiveTarget().readAppliedTeamCredentialModel?.())
              .toEqual(appliedTeam);
          } });
        },
      });
      if (!canApply) {
        expect(result).toMatchObject({ ok: false, status: 'restart_required', reason: 'team_resource_binding_changed' });
        expect(restarts).toBe(0);
        expect(dispatched).toBe(false);
        expect(harness.publishIntent).not.toHaveBeenCalled();
        return;
      }
      expect(result).toMatchObject({ ok: true, status: 'applied', activeSelection: next });
      expect(restarts).toBe(1);
      expect(dispatched).toBe(true);
      expect(harness.coordinator.readArmedSelection()).toBeNull();
      expect(harness.publishIntent).not.toHaveBeenCalled();
      expect(readSessionModelSelectionV2FromMetadata(metadata)?.ref).toMatchObject({
        source: 'team_resource', resourceId: appliedTeam.resourceId, modelId: next.modelId,
      });
    } finally { await harness.coordinator.dispose(); }
  });

  it.each(['brokered', 'vendor-native'] as const)('retains a %s Team model intent through repeated carried prompts and a failed turn, while explicit native selection replaces it', async deliveryMode => {
    const selection = native('same-model');
    const nativeDelivery = deliveryMode === 'vendor-native' ? { managedId: 'managed', controllerInstallationId: 'controller-installation',
      guestInstallationId: 'guest-installation', bindingKey: 'binding', placeholderRef: 'placeholder',
      sourceRevision: 'source-v1', providerTicket: 't'.repeat(43) } : undefined;
    const team = { kind: 'team_credential_provider_model' as const, resourceId: 'resource-1', teamId: 'team-1',
      expectedResourceRevision: 7, deliveryMode, agentTargetKey: selection.agentTargetKey, modelId: selection.modelId,
      ...(nativeDelivery ? { nativeDelivery } : {}) };
    const initialTarget = { ...authorized(selection), readAppliedTeamCredentialModel: () => team };
    let metadata = { modelSelectionIntentV2: { v: 2 as const, updatedAt: 10, ref: {
      source: 'team_resource' as const, resourceId: team.resourceId, teamId: team.teamId,
      expectedResourceRevision: team.expectedResourceRevision, deliveryMode: team.deliveryMode,
      agentTargetKey: selection.agentTargetKey, modelId: selection.modelId,
      ...(nativeDelivery ? { nativeDelivery } : {}),
    } } };
    const retained = metadata;
    let intentWrites = 0;
    const authorize = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1',
      agentId: 'claude', agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => initialTarget });
    const harness = createHarness({ initialTarget, authorize,
      readModelSelectionIntent: () => readSessionModelSelectionV2FromMetadata(metadata), publishIntent: async requested => {
      intentWrites++;
      if ('source' in requested) throw new Error('This legacy projection fixture expects a V1 tuple');
      const candidate = createModelIntentMetadataCasCandidate({ selection: requested, nowMs: () => 20 });
      metadata = candidate.update(metadata);
      return { accepted: candidate.readState().accepted, updatedAt: candidate.readState().updatedAt! };
    } });
    try {
      for (let i = 0; i < 3; i++) {
        let dispatched = false;
        const request = harness.coordinator.submit(selection, { source: 'prompt', runWithActiveSelection: async transfer => {
          await transfer({ abortSignal: new AbortController().signal, dispatch: async () => {
            dispatched = true;
            if (i === 1) throw new Error('controlled turn failure');
          } });
        } });
        if (i === 1) await expect(request).rejects.toThrow('controlled turn failure');
        else await expect(request).resolves.toMatchObject({ ok: true });
        expect(dispatched).toBe(true);
        expect(metadata).toBe(retained);
      }
      expect(intentWrites).toBe(0);
      expect(harness.coordinator.readActiveTarget()).toBe(initialTarget);
      if (nativeDelivery) {
        metadata = { ...metadata, modelSelectionIntentV2: { ...metadata.modelSelectionIntentV2,
          ref: { ...metadata.modelSelectionIntentV2.ref, nativeDelivery: { ...nativeDelivery, placeholderRef: 'changed-placeholder' } } } };
        let wrongBindingDispatched = false;
        await expect(harness.coordinator.submit(selection, { source: 'prompt', runWithActiveSelection: async transfer => {
          await transfer({ abortSignal: new AbortController().signal, dispatch: async () => { wrongBindingDispatched = true; } });
        } })).resolves.toMatchObject({ ok: false, status: 'restart_required', reason: 'team_resource_binding_changed' });
        expect(wrongBindingDispatched).toBe(false);
        metadata = retained;
      }
      await expect(harness.coordinator.submit(selection, { source: 'command' }))
        .resolves.toMatchObject({ ok: false, status: 'restart_required' });
      expect(intentWrites).toBe(1);
      expect(metadata).not.toHaveProperty('modelSelectionIntentV2');
      expect(metadata).toMatchObject({ modelSelectionIntentV1: { selection } });
      let reusedTeamAfterNativeSwitch = false;
      await expect(harness.coordinator.submit(selection, { source: 'prompt', runWithActiveSelection: async transfer => {
        await transfer({ abortSignal: new AbortController().signal, dispatch: async () => { reusedTeamAfterNativeSwitch = true; } });
      } })).resolves.toMatchObject({ ok: false, status: 'restart_required' });
      expect(reusedTeamAfterNativeSwitch).toBe(false);
      const replacement = createModelIntentV2MetadataCasCandidate({ selection: { ...retained.modelSelectionIntentV2,
        updatedAt: 30, ref: { ...retained.modelSelectionIntentV2.ref, resourceId: 'resource-2' } }, nowMs: () => 30 });
      metadata = replacement.update(metadata);
      const pendingTeam = metadata;
      const writesBeforePendingTeamPrompt = intentWrites;
      await expect(harness.coordinator.submit(selection, { source: 'prompt', runWithActiveSelection: async transfer => {
        await transfer({ abortSignal: new AbortController().signal, dispatch: async () => { reusedTeamAfterNativeSwitch = true; } });
      } })).resolves.toMatchObject({ ok: false, status: 'restart_required' });
      expect(reusedTeamAfterNativeSwitch).toBe(false);
      expect(metadata).toBe(pendingTeam);
      expect(intentWrites).toBe(writesBeforePendingTeamPrompt);
    } finally { await harness.coordinator.dispose(); }
  });

  it.each(['actual-provider-model', ' model/opaque '])('confirms observed native model identity without inventing proof for an unavailable opened credential source (%s)', async (observedModelId) => {
    let nativeProven = false;
    const initialTarget = { ...authorized(native('default')),
      readAppliedTeamCredentialModel: () => nativeProven ? null : undefined };
    const authorize = createSessionModelTransitionAuthorizer({
      sessionId: 'session-1', machineId: 'machine-1', agentId: 'claude',
      agentTargetKey: initialTarget.selection.agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => initialTarget,
    });
    const harness = createHarness({ initialTarget, initialActiveTargetConfirmed: false, authorize,
      readRuntimeModelId: () => observedModelId,
      subscribeRuntimeModelChanges: handler => { handler(observedModelId); return () => undefined; } });
    try {
      await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget()).toMatchObject({
        status: 'applied', target: { selection: native(observedModelId) },
      }));
      const applied = await harness.coordinator.readAppliedTarget();
      if (applied.status !== 'applied') throw new Error('Observed model must be available');
      expect(applied.target.readAppliedTeamCredentialModel).toBe(initialTarget.readAppliedTeamCredentialModel);
      expect(applied.target.readAppliedTeamCredentialModel?.()).toBeUndefined();
      nativeProven = true;
      expect(applied.target.readAppliedTeamCredentialModel?.()).toBeNull();
      expect(harness.applyRuntime).not.toHaveBeenCalled();
    } finally { await harness.coordinator.dispose(); }
  });
  it('keeps an unavailable opened credential source distinct from native auth and consumes later native proof', async () => {
    let nativeProven = false;
    const initialTarget = { ...authorized(native('old')), readAppliedTeamCredentialModel: () => nativeProven ? null : undefined };
    const authorize = createSessionModelTransitionAuthorizer({
      sessionId: 'session-1', machineId: 'machine-1', agentId: 'claude',
      agentTargetKey: initialTarget.selection.agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => initialTarget,
    });
    const harness = createHarness({ initialTarget, authorize });
    await expect(harness.coordinator.submit(native('old'), { source: 'command' }))
      .resolves.toMatchObject({ ok: false, status: 'restart_required' });
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    nativeProven = true;
    await expect(harness.coordinator.submit(native('next'), { source: 'command' }))
      .resolves.toMatchObject({ ok: true, status: 'applied' });
    await harness.coordinator.dispose();
  });
  it.each(['old', 'next'])('requires restart from Team custody to native model %s, even for the same model id', async modelId => {
    const initialTarget = { ...authorized(native('old')), readAppliedTeamCredentialModel: () => ({
      kind: 'team_credential_provider_model' as const, teamId: 'team-1', resourceId: 'resource-1',
      expectedResourceRevision: 7, deliveryMode: 'brokered' as const,
      agentTargetKey: native('old').agentTargetKey, modelId: 'old',
    }) };
    const authorize = createSessionModelTransitionAuthorizer({
      sessionId: 'session-1', machineId: 'machine-1', agentId: 'claude',
      agentTargetKey: initialTarget.selection.agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => initialTarget,
    });
    const harness = createHarness({ initialTarget, authorize });
    await expect(harness.coordinator.submit(native(modelId), { source: 'command' }))
      .resolves.toMatchObject({ ok: false, status: 'restart_required' });
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    expect(harness.coordinator.readActiveTarget()).toEqual(initialTarget);
    await harness.coordinator.dispose();
  });
  it('dispatches an unconfirmed native startup selector without inferring alias equivalence or restoring it over actual readback', async () => {
    const harness = createHarness({ initial: native('default'), initialActiveTargetConfirmed: false,
      readRuntimeModelId: () => 'actual-provider-model',
      subscribeRuntimeModelChanges: handler => { handler('actual-provider-model'); return () => undefined; } });
    const dispatch = vi.fn(async () => undefined);
    const result = await harness.coordinator.submit(native('default'), { source: 'prompt', runWithActiveSelection: async transfer => {
      await transfer({ abortSignal: new AbortController().signal, dispatch });
    } });
    expect(result.ok).toBe(true);
    expect(dispatch).toHaveBeenCalledOnce();
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied',
      target: { selection: native('actual-provider-model') } }));
    const before = await harness.coordinator.readAppliedTarget();
    const after = await harness.coordinator.readAppliedTarget();
    if (before.status !== 'applied' || after.status !== 'applied') throw new Error('Actual model is unavailable');
    expect(after.target).toBe(before.target);
    expect(harness.coordinator.readActiveTarget().selection).toEqual(native('default'));
    expect(harness.publishActive).toHaveBeenLastCalledWith(expect.objectContaining({ selection: native('actual-provider-model') }), 'runtime_readback');
    await harness.coordinator.dispose();
  });
  it.each([
    { observedModel: 'configured', revokeDuringPublication: false, applied: true,
      events: ['validate:configured', 'publish:configured', 'validate:configured'] },
    { observedModel: 'reported', revokeDuringPublication: false, applied: true,
      events: ['validate:configured', 'validate:reported', 'publish:reported', 'validate:configured', 'validate:reported'] },
    { observedModel: 'configured', revokeDuringPublication: true, applied: false,
      events: ['validate:configured', 'publish:configured', 'validate:configured', 'revoke:configured'] },
  ])('validates each readback target once per phase (observed=$observedModel, revoke=$revokeDuringPublication)', async ({
    observedModel, revokeDuringPublication, applied, events,
  }) => {
    const selectionFor = (modelId: string) => provider('pc_work', modelId);
    const observedEvents: string[] = [];
    let authorizationCurrent = true;
    let observe!: (modelId: string) => void;
    const authorize = (selection: ProviderBoundModelRef): AuthorizedSessionModelTransitionTarget => ({
      ...authorized(selection),
      revalidateBeforeEffect: async () => {
        observedEvents.push(`validate:${selection.modelId}`);
        return authorizationCurrent;
      },
    });
    const harness = createHarness({
      initialTarget: authorize(selectionFor('configured')),
      initialActiveTargetConfirmed: false,
      authorize: async selection => authorize(selection),
      readRuntimeModelId: () => observedModel,
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; },
    });
    harness.publishActive.mockImplementation(async (target, evidence) => {
      expect(evidence).toBe('runtime_readback');
      observedEvents.push(`publish:${target.selection.modelId}`);
      if (revokeDuringPublication) authorizationCurrent = false;
    });
    harness.revokeActiveSelectionProof.mockImplementation(async selection => {
      observedEvents.push(`revoke:${selection.modelId}`);
    });
    try {
      observe(observedModel);
      await vi.waitFor(async () => expect(await harness.coordinator.runWithStableActiveTarget(async () => undefined))
        .toMatchObject({ status: 'completed' }));
      expect(observedEvents).toEqual(events);
      // Reading the applied target has its own authorization check, separate from readback.
      expect(await harness.coordinator.readAppliedTarget()).toMatchObject(applied
        ? { status: 'applied', target: { selection: selectionFor(observedModel) } }
        : { status: 'unavailable', reason: 'runtime_model_unconfirmed' });
      if (applied && observedModel === 'reported') {
        // The Agent reports a different effective model from its configured one.
        // Re-observing that same effective model still checks both bindings once.
        observedEvents.length = 0;
        observe(observedModel);
        await vi.waitFor(async () => expect(await harness.coordinator.runWithStableActiveTarget(async () => undefined))
          .toMatchObject({ status: 'completed' }));
        expect(observedEvents).toEqual(['validate:configured', 'validate:reported']);
        authorizationCurrent = false;
        observedEvents.length = 0;
        observe(observedModel);
        await vi.waitFor(async () => expect(await harness.coordinator.runWithStableActiveTarget(async () => undefined))
          .toMatchObject({ status: 'completed' }));
        expect(observedEvents).toEqual(['validate:configured', 'revoke:reported']);
        expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'unavailable', reason: 'runtime_model_unconfirmed' });
      }
    } finally {
      await harness.coordinator.dispose();
    }
  });
  it('dispatches accepted next-prompt configuration without verifying Running until actual readback', async () => {
    let runtimeModelId = 'old';
    let observe!: (modelId?: string | null) => void;
    const harness = createHarness({
      initial: native('old'),
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; },
    });
    harness.applyRuntime.mockImplementation(async () =>
      mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({ status: 'applied', timing: 'before_next_prompt' }));
    const next = native('next');
    const configured = await harness.coordinator.submit(next, { source: 'command' });
    expect(configured).toMatchObject({ ok: true, status: 'armed', requestedSelection: next });
    await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied',
      target: { selection: native('old') } }));
    expect(harness.publishActive.mock.calls.some(([target, evidence]) => target.selection.modelId === 'next' && evidence !== null)).toBe(false);
    observe('old');
    await harness.coordinator.submit(next, { source: 'prompt', runWithActiveSelection: async transfer => {
      await transfer({ abortSignal: new AbortController().signal, dispatch: async () => {
        harness.events.push('send');
      } });
    } });
    expect(harness.events).toContain('send');
    expect(harness.applyRuntime).toHaveBeenCalledTimes(1);
    expect(harness.coordinator.readActiveTarget().selection).toEqual(next);
    runtimeModelId = 'next';
    observe('next');
    await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied', target: { selection: next } }));
    expect(harness.publishActive).toHaveBeenLastCalledWith(expect.objectContaining({ selection: next }), 'runtime_readback');
    await harness.coordinator.dispose();
  });
  it.each([{ status: 403 as const, retryable: false }])('returns the observed model and Home $status refusal after asynchronous active-model publication fails', async ({ status, retryable }) => {
    let runtimeModelId = 'old';
    let observe!: (modelId: string) => void;
    const old = provider('pc_work', 'old');
    const next = provider('pc_work', 'next');
    const harness = createHarness({
      initial: old,
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; },
    });
    harness.applyRuntime.mockResolvedValue({ status: 'deferred' });
    harness.publishActive.mockImplementation(async (target, evidence) => {
      if (target.selection.modelId === next.modelId && evidence === 'runtime_readback') {
        throw createAuthenticationHttpStatusError(status, 'Unauthorized (403)', { error: 'Forbidden' });
      }
    });
    try {
      expect(await harness.coordinator.submit(next, { source: 'command' })).toMatchObject({ ok: true, status: 'armed' });
      await harness.coordinator.submit(next, { source: 'prompt', runWithActiveSelection: async transfer => {
        await transfer({ abortSignal: new AbortController().signal, dispatch: async () => undefined });
      } });
      runtimeModelId = next.modelId;
      observe(runtimeModelId);
      await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget()).toEqual({
        status: 'unavailable', reason: 'reconciliation_required',
      }));
      expect(await harness.coordinator.submit(next, { source: 'command' })).toMatchObject({
        ok: false, status: 'reconciliation_required', activeSelection: next, requestedSelection: next,
        reason: 'runtime_readback_publication_failed', failureCause: { phase: 'turn_start', httpStatus: status, retryable },
      });
      expect(harness.applyRuntime).toHaveBeenCalledOnce();
    } finally {
      await harness.coordinator.dispose();
    }
  });
  it('keeps a configured route usable after prompt dispatch fails and never publishes proof from the retry', async () => {
    const harness = createHarness({ initial: native('old'), readRuntimeModelId: () => 'old' });
    harness.applyRuntime.mockImplementation(async () =>
      mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({ status: 'applied', timing: 'before_next_prompt' }));
    const next = native('next');
    await expect(harness.coordinator.submit(next, { source: 'prompt', runWithActiveSelection: async transfer => {
      await transfer({ abortSignal: new AbortController().signal, dispatch: async () => { throw new Error('provider unavailable'); } });
    } })).rejects.toThrow('provider unavailable');
    const dispatch = vi.fn(async () => undefined);
    await harness.coordinator.submit(next, { source: 'prompt', runWithActiveSelection: async transfer => {
      await transfer({ abortSignal: new AbortController().signal, dispatch });
    } });
    expect(dispatch).toHaveBeenCalledOnce();
    expect(harness.applyRuntime).toHaveBeenCalledOnce();
    await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied',
      target: { selection: native('old') } }));
    expect(harness.publishActive.mock.calls.some(([target, evidence]) => target.selection.modelId === 'next' && evidence !== null)).toBe(false);
    await harness.coordinator.unarm();
    expect(harness.coordinator.readActiveTarget().selection).toEqual(native('old'));
    await harness.coordinator.dispose();
  });

  it('checks current publisher custody after Provider authorization finishes', async () => {
    const validationStarted = deferred<void>();
    const validation = deferred<boolean>();
    let publisherCurrent = true;
    const harness = createHarness({ initialTarget: { ...authorized(provider('pc_work', 'old')),
      revalidateBeforeEffect: async () => { validationStarted.resolve(); return validation.promise; } },
      checkCurrentPublisherAuthority: async () => publisherCurrent });
    const applied = harness.coordinator.readAppliedTarget();
    await validationStarted.promise;
    publisherCurrent = false;
    validation.resolve(true);
    expect(await applied).toMatchObject({ status: 'unavailable', reason: 'publisher_authority_unavailable' });
    await harness.coordinator.dispose();
  });

  it('retains same-source actual proof while pending, and invalidates unknown or revoked runtime evidence', async () => {
    let runtimeModelId: string | null = 'old';
    let observe!: (modelId?: string | null) => void;
    let authorizationCurrent = true;
    const refusal = { phase: 'provider.model_projection', errorClass: 'Error',
      errorCode: 'provider_model_not_found', httpStatus: null } as const;
    const initial = provider('pc_work', 'old');
    const target = (selection: ProviderBoundModelRef): AuthorizedSessionModelTransitionTarget => ({
      ...authorized(selection), revalidateBeforeEffect: async () => authorizationCurrent,
    });
    const harness = createHarness({ initialTarget: target(initial), ownerScope: modelMutationScope,
      authorize: async selection => {
        if (selection.modelId === 'refused') {
          throw Object.assign(new Error('Model unavailable'), { failureCause: refusal });
        }
        return target(selection);
      }, readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
    let exactProof: ProviderBoundModelRef | null = null;
    harness.publishActive.mockImplementation(async (authorized, evidence) => {
      exactProof = evidence === null ? null : authorized.selection;
    });
    harness.revokeActiveSelectionProof.mockImplementation(async selection => {
      if (exactProof?.modelId === selection.modelId) exactProof = null;
    });
    harness.applyRuntime.mockResolvedValue({ status: 'deferred' });
    await harness.coordinator.submit(provider('pc_work', 'next'), { source: 'command' });
    await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied', target: { selection: initial } }));
    const before = await harness.coordinator.readAppliedTarget();
    observe('old');
    await vi.waitFor(async () => expect((await harness.coordinator.runWithStableActiveTarget(async () => undefined)).status).toBe('completed'));
    const after = await harness.coordinator.readAppliedTarget();
    if (before.status !== 'applied' || after.status !== 'applied') throw new Error('Actual model is unavailable');
    expect(after.target).toBe(before.target);
    expect(exactProof).toEqual(initial);
    runtimeModelId = 'refused';
    observe(runtimeModelId);
    await vi.waitFor(async () => expect(await harness.coordinator.runWithStableActiveTarget(async () => undefined))
      .toMatchObject({ status: 'completed' }));
    expect(exactProof).toBeNull();
    expect(await harness.coordinator.readAppliedTarget()).toEqual({
      status: 'unavailable', reason: 'runtime_model_unconfirmed', failureCause: refusal,
    });
    const available = provider('pc_work', 'available');
    runtimeModelId = available.modelId;
    observe(runtimeModelId);
    await vi.waitFor(async () => expect(await harness.coordinator.runWithStableActiveTarget(async () => undefined))
      .toMatchObject({ status: 'completed' }));
    expect(exactProof).toEqual(available);
    expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied', target: { selection: available } });
    runtimeModelId = null;
    observe(null);
    expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'unavailable' });
    expect(await harness.coordinator.submit(provider('pc_work', 'next'), { source: 'command', captureBefore: true }))
      .toMatchObject({ ok: false, status: 'unsupported', reason: 'exact_model_mutation_requires_confirmed_runtime' });
    runtimeModelId = 'old';
    observe('old');
    await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied' }));
    expect(exactProof).toEqual(initial);
    authorizationCurrent = false;
    expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'unavailable' });
    expect(exactProof).toBeNull();
    await harness.coordinator.dispose();
  });

  it('keeps the successor proof when an earlier applied-target read is refused late', async () => {
    const initial = provider('pc_work', 'old');
    const next = provider('pc_work', 'next');
    let runtimeModelId = initial.modelId;
    let observe!: (modelId: string) => void;
    const revalidationStarted = deferred<void>();
    const releaseRevalidation = deferred<boolean>();
    let delayRead = false;
    const target = (selection: ProviderBoundModelRef): AuthorizedSessionModelTransitionTarget => ({
      ...authorized(selection),
      revalidateBeforeEffect: async () => {
        if (selection.modelId !== initial.modelId || !delayRead) return true;
        delayRead = false;
        revalidationStarted.resolve();
        return releaseRevalidation.promise;
      },
    });
    const harness = createHarness({ initialTarget: target(initial), initialActiveTargetConfirmed: false,
      authorize: async selection => target(selection), readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
    try {
      observe(runtimeModelId);
      await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget()).toMatchObject({
        status: 'applied', target: { selection: initial },
      }));
      expect(harness.publishActive).toHaveBeenLastCalledWith(expect.objectContaining({ selection: initial }), 'runtime_readback');
      delayRead = true;
      const earlierRead = harness.coordinator.readAppliedTarget();
      await revalidationStarted.promise;
      harness.applyRuntime.mockImplementation(async () => {
        runtimeModelId = next.modelId;
        observe(runtimeModelId);
        return { status: 'applied' };
      });
      expect(await harness.coordinator.submit(next, { source: 'command' })).toMatchObject({ ok: true, status: 'applied' });
      releaseRevalidation.resolve(false);
      expect(await earlierRead).toEqual({ status: 'unavailable', reason: 'active_target_changed' });
      expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied', target: { selection: next } });
      expect(harness.revokeActiveSelectionProof).not.toHaveBeenCalled();
    } finally {
      releaseRevalidation.resolve(false);
      await harness.coordinator.dispose();
    }
  });

  it('does not use a model-id-only observation to confirm deferred cross-provider materialization', async () => {
    let observe!: (modelId?: string | null) => void;
    const initial = provider('pc_old', 'shared-model');
    const next = provider('pc_new', 'shared-model');
    const harness = createHarness({ initial, ownerScope: modelMutationScope, readRuntimeModelId: () => 'shared-model',
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
    harness.applyRuntime.mockImplementation(async () =>
      mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({ status: 'applied', timing: 'before_next_prompt' }));
    await harness.coordinator.submit(next, { source: 'command' });
    observe('shared-model');
    await vi.waitFor(async () => expect((await harness.coordinator.runWithStableActiveTarget(async () => undefined)).status).toBe('completed'));
    expect(harness.publishActive).toHaveBeenCalledOnce();
    expect(harness.publishActive).toHaveBeenLastCalledWith(expect.objectContaining({ selection: next }), null);
    expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'unavailable' });
    expect(await harness.coordinator.submit(next, { source: 'command', captureBefore: true }))
      .toMatchObject({ ok: false, status: 'unsupported', reason: 'exact_model_mutation_requires_confirmed_runtime' });
    await harness.coordinator.dispose();
  });
  it('keeps the actual old model and failure when next-prompt configuration publication fails', async () => {
    const harness = createHarness({ initial: native('old'), readRuntimeModelId: () => 'old' });
    harness.applyRuntime.mockImplementation(async () =>
      mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({ status: 'applied', timing: 'before_next_prompt' }));
    harness.publishActive.mockRejectedValueOnce(new Error('publication failed'));
    expect(await harness.coordinator.submit(native('next'), { source: 'command' })).toMatchObject({
      ok: false, status: 'reconciliation_required', activeSelection: native('old'), reason: 'publication failed',
    });
    expect(harness.applyRuntime.mock.calls.map(([target]) => target.selection.modelId)).toEqual(['next']);
    expect(harness.unfence).not.toHaveBeenCalled();
    expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'unavailable' });
    await harness.coordinator.dispose();
  });


  function createNativeHarness() {
    const authorizer = createSessionModelTransitionAuthorizer({
      agentId: 'claude', agentTargetKey: native('old').agentTargetKey,
      sessionId: 'session-1', machineId: 'machine-1', nativeModelApplyPolicy: 'live',
      readActiveTarget: (): AuthorizedSessionModelTransitionTarget => harness.coordinator.readActiveTarget(),
    });
    const harness = createHarness({ initial: native('old'), authorize: authorizer });
    return harness;
  }
  it.each([[true, 'old'], [false, 'old'], [true, 'resolved-old'], [false, 'resolved-old']] as const)('publishes no active model facts for turns that keep the same model (startup confirmed: %s, runtime reports %s)', async (initialActiveTargetConfirmed, reported) => {
    let observe!: (modelId?: string | null) => void;
    const harness = createHarness({ initial: native('old'), initialActiveTargetConfirmed, readRuntimeModelId: () => reported,
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
    const settle = async () => { for (let tick = 0; tick < 20; tick++) await new Promise(resolve => setTimeout(resolve, 0)); };
    // One turn: the prompt carries the Session's model, and the provider reports its model again.
    const turn = async () => {
      await harness.coordinator.submit(native('old'), { source: 'prompt', runWithActiveSelection: async transfer => {
        await transfer({ abortSignal: new AbortController().signal, dispatch: async () => undefined });
      } });
      observe(reported);
      await settle();
    };
    try {
      await turn();
      const actives = harness.publishActive.mock.calls.length;
      await turn();
      await turn();
      expect({ actives: harness.publishActive.mock.calls.length - actives, applies: harness.applyRuntime.mock.calls.length })
        .toEqual({ actives: 0, applies: 0 });
    } finally { await harness.coordinator.dispose(); }
  });

  it('still publishes a readback whose runtime model changed after an unchanged one', async () => {
    let observe!: (modelId?: string | null) => void;
    let reported = 'resolved-old';
    const harness = createHarness({ initial: native('old'), initialActiveTargetConfirmed: false, readRuntimeModelId: () => reported,
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
    const settle = async () => { for (let tick = 0; tick < 20; tick++) await new Promise(resolve => setTimeout(resolve, 0)); };
    try {
      observe(reported);
      await settle();
      observe(reported);
      await settle();
      const actives = harness.publishActive.mock.calls.length;
      reported = 'resolved-new';
      observe(reported);
      await settle();
      expect(harness.publishActive.mock.calls.slice(actives).map(([target, evidence]) => [target.selection.modelId, evidence]))
        .toEqual([['resolved-new', 'runtime_readback']]);
    } finally { await harness.coordinator.dispose(); }
  });

  it('arms a live model at the owner, ignores its metadata echo, and applies only at prompt custody', async () => {
    const harness = createNativeHarness();
    const next = native('next');
    const armed = await harness.coordinator.submit(next, { source: 'command', applyTiming: 'next_prompt' });
    expect(armed).toMatchObject({ ok: true, status: 'armed', activeSelection: native('old'), requestedSelection: next });
    expect(harness.coordinator.readArmedSelection()).toEqual(next);
    expect(harness.readCurrent()).toEqual(native('old'));
    await vi.waitFor(async () => expect((await harness.coordinator.runWithStableActiveTarget(async () => undefined)).status).toBe('completed'));
    await harness.coordinator.submit(next, { source: 'metadata' });
    expect(harness.readCurrent()).toEqual(native('old'));
    await harness.coordinator.submit(next, { source: 'prompt', runWithActiveSelection: async transfer => {
      await transfer({ abortSignal: new AbortController().signal, dispatch: async () => { harness.events.push('send'); } });
    } });
    expect(harness.readCurrent()).toEqual(next);
    expect(harness.coordinator.readArmedSelection()).toBeNull();
    expect(harness.events.indexOf('apply:next')).toBeLessThan(harness.events.indexOf('send'));
    await harness.coordinator.dispose();
  });
  it('un-arms a deferred live model without applying it or sending', async () => {
    const harness = createNativeHarness();
    await harness.coordinator.submit(native('next'), { source: 'command', applyTiming: 'next_prompt' });
    expect(await harness.coordinator.unarm()).toMatchObject({ ok: true, status: 'already_active' });
    expect(harness.coordinator.readArmedSelection()).toBeNull();
    expect(harness.readCurrent()).toEqual(native('old'));
    expect(harness.events).not.toContain('apply:next');
    expect(harness.events).not.toContain('send');
    await harness.coordinator.dispose();
  });
  it.each([
    ['the Agent reports no model yet', null],
    ['the Agent still reports its launch model', 'default'],
    ['the Agent names the chosen model its own way', 'gateway/chosen'],
  ] as const)('takes back only the newer choice while the first message on a chosen model is retried (%s)', async (_case, running) => {
    const harness = createHarness({ initial: native('default'), readRuntimeModelId: () => running });
    harness.applyRuntime.mockImplementation(async () =>
      mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({ status: 'applied', timing: 'before_next_prompt' }));
    const chosen = provider('pc_gateway', 'chosen');
    try {
      await harness.coordinator.submit(chosen, { source: 'prompt', runWithActiveSelection: async transfer => {
        await transfer({ abortSignal: new AbortController().signal, dispatch: async () => undefined });
      } });
      const applied = harness.applyRuntime.mock.calls.length;
      expect(await harness.coordinator.submit(provider('pc_gateway', 'newer'), { source: 'command', applyTiming: 'next_prompt' }))
        .toMatchObject({ ok: true, status: 'armed' });

      expect(await harness.coordinator.unarm()).toMatchObject({ ok: true });
      expect(harness.coordinator.readArmedSelection()).toBeNull();
      expect(harness.publishIntent.mock.calls.at(-1)?.[0]).toEqual(chosen);
      expect(harness.coordinator.readActiveTarget().selection).toEqual(chosen);
      expect(harness.applyRuntime).toHaveBeenCalledTimes(applied);
    } finally { await harness.coordinator.dispose(); }
  });
  it.each([
    ['from its first answer on', ['other']],
    ['after it had answered with the chosen one', ['old', 'other']],
  ] as const)('gives up the choice for the model that runs when the Agent answers with another one (%s)', async (_case, answers) => {
    let observe!: (modelId?: string | null) => void;
    let running: string | null = null;
    const harness = createHarness({ initial: native('old'), initialActiveTargetConfirmed: false, readRuntimeModelId: () => running,
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
    harness.applyRuntime.mockImplementation(async () =>
      mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({ status: 'applied', timing: 'before_next_prompt' }));
    const settle = async () => { for (let tick = 0; tick < 20; tick++) await new Promise(resolve => setTimeout(resolve, 0)); };
    const answer = async (modelId: string) => { running = modelId; observe(modelId); await settle(); };
    const send = async (modelId: string) => {
      const dispatch = vi.fn(async () => undefined);
      const result = harness.coordinator.submit(native(modelId), { source: 'prompt', runWithActiveSelection: async transfer => {
        await transfer({ abortSignal: new AbortController().signal, dispatch });
      } });
      await result;
      return dispatch.mock.calls.length;
    };
    try {
      for (const modelId of answers) await answer(modelId);
      expect(harness.publishIntent).not.toHaveBeenCalled();

      expect(await harness.coordinator.unarm()).toMatchObject({ ok: true });
      await settle();
      expect(harness.publishIntent.mock.calls.map(([selection]) => selection)).toEqual([native('other')]);
      expect(harness.coordinator.readActiveTarget().selection).toEqual(native('other'));
      expect(harness.publishActive.mock.calls.at(-1)).toMatchObject([{ selection: native('other') }, 'runtime_readback']);

      const applied = harness.applyRuntime.mock.calls.length;
      expect(await send('other')).toBe(1);
      expect(harness.applyRuntime).toHaveBeenCalledTimes(applied);

      // Another change by the vendor is shown again; nothing picks a model for the person.
      const intents = harness.publishIntent.mock.calls.length;
      await answer('third');
      expect(harness.publishIntent).toHaveBeenCalledTimes(intents);
      expect(harness.applyRuntime).toHaveBeenCalledTimes(applied);
    } finally { await harness.coordinator.dispose(); }
  });
  it('says why when the model that runs cannot be the choice', async () => {
    let observe!: (modelId?: string | null) => void;
    const harness = createHarness({ initial: provider('pc_work', 'old'), initialActiveTargetConfirmed: false, readRuntimeModelId: () => 'unlisted',
      authorize: async selection => {
        if (selection.modelId === 'unlisted') throw createProviderErrorV1('provider_model_not_found', { connectionId: ProviderConnectionIdSchema.parse('pc_work') });
        return authorized(selection);
      },
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
    try {
      observe('unlisted');
      expect(await harness.coordinator.unarm()).toMatchObject({ ok: false, status: 'unsupported', reason: 'provider_model_not_found' });
      expect(harness.publishIntent).not.toHaveBeenCalled();
      expect(harness.applyRuntime).not.toHaveBeenCalled();
    } finally { await harness.coordinator.dispose(); }
  });
  it('keeps a failed immediate command armed so a metadata echo cannot retry it', async () => {
    const harness = createNativeHarness();
    const next = native('next');
    await harness.coordinator.submit(next, { source: 'command', applyTiming: 'next_prompt' });
    harness.applyRuntime.mockResolvedValueOnce({ status: 'failed', reason: 'provider_unavailable' });
    expect(await harness.coordinator.submit(next, { source: 'command', applyTiming: 'immediate' })).toMatchObject({ ok: false, status: 'apply_failed' });
    await vi.waitFor(async () => expect((await harness.coordinator.runWithStableActiveTarget(async () => undefined)).status).toBe('completed'));
    expect(await harness.coordinator.submit(next, { source: 'metadata' })).toMatchObject({ ok: true, status: 'armed' });
    expect(harness.readCurrent()).toEqual(native('old'));
    await harness.coordinator.dispose();
  });
  it.each(['failed', 'unsupported'] as const)('consumes an armed model after a %s apply so the next prompt can use the active target', async status => {
    const harness = createNativeHarness();
    const next = native('next');
    await harness.coordinator.submit(next, { source: 'command', applyTiming: 'next_prompt' });
    harness.applyRuntime.mockResolvedValueOnce({ status, reason: 'acp_model_not_available' });
    expect(await harness.coordinator.submit(next, { source: 'prompt', runWithActiveSelection: async transfer => {
      await transfer({ abortSignal: new AbortController().signal, dispatch: async () => { harness.events.push('refused-send'); } });
    } })).toMatchObject({ ok: false, status: 'apply_failed', promptInputRejectedBeforeDispatch: true });
    await vi.waitFor(async () => expect((await harness.coordinator.runWithStableActiveTarget(async () => { harness.events.push('later-send'); })).status).toBe('completed'));
    expect(harness.coordinator.readArmedSelection()).toBeNull();
    expect(harness.readCurrent()).toEqual(native('old'));
    expect(harness.publishIntent).toHaveBeenLastCalledWith(native('old'), {
      selection: next, updatedAt: expect.any(Number),
    });
    expect(harness.events).not.toContain('refused-send');
    expect(harness.events).toContain('later-send');
    await harness.coordinator.dispose();
  });
  it.each(['superseded', 'unavailable'] as const)('settles a refused prompt when intent restoration is %s', async scenario => {
    const harness = createNativeHarness();
    const next = native('next');
    await harness.coordinator.submit(next, { source: 'command', applyTiming: 'next_prompt' });
    // The durable intent publisher is the Home transport boundary.
    harness.publishIntent.mockResolvedValueOnce({ accepted: true, updatedAt: 7 });
    if (scenario === 'superseded') harness.publishIntent.mockResolvedValueOnce({ accepted: false, updatedAt: 8 });
    else harness.publishIntent.mockRejectedValueOnce(new Error('Home unavailable'));
    harness.applyRuntime.mockResolvedValueOnce({ status: 'failed', reason: 'acp_model_not_available' });
    const result = await harness.coordinator.submit(next, { source: 'prompt', runWithActiveSelection: async transfer => {
      await transfer({ abortSignal: new AbortController().signal, dispatch: async () => { harness.events.push('refused-send'); } });
    } });
    expect(result).toMatchObject({ ok: false, status: 'apply_failed',
      reason: 'acp_model_not_available' });
    expect(harness.coordinator.readArmedSelection()).toEqual(next);
    await vi.waitFor(async () => expect((await harness.coordinator.runWithStableActiveTarget(async () => undefined)).status).toBe('completed'));
    expect(harness.publishIntent).toHaveBeenLastCalledWith(native('old'), { selection: next, updatedAt: 7 });
    expect(harness.events).not.toContain('refused-send');
    await harness.coordinator.dispose();
  });
  it('reads applied X while Y is only pending, but refuses unknown runtime custody after effect starts', async () => {
    const initialTarget = authorized(native('X'));
    let active = () => initialTarget;
    const authorizer = createSessionModelTransitionAuthorizer({
      agentId: 'claude', agentTargetKey: native('X').agentTargetKey,
      sessionId: 'session-1', machineId: 'machine-1', nativeModelApplyPolicy: 'live',
      readActiveTarget: () => active(),
    });
    // Publication and Agent application are external custody boundaries; the
    // real coordinator and native authorizer own all transition decisions.
    const publicationStarted = deferred<void>();
    const publicationRelease = deferred<void>();
    const applicationStarted = deferred<void>();
    const applicationRelease = deferred<void>();
    let current = true;
    const coordinator = createSessionModelTransitionCoordinator({
      runId: 'run-1', agentTargetKey: native('X').agentTargetKey, initialActiveTarget: initialTarget,
      initialActiveTargetConfirmed: true,
      readModelSelectionIntent: () => null,
      isCurrentRun: () => current, checkCurrentPublisherAuthority: async () => current,
      authorize: authorizer,
      publishIntent: async () => {
        publicationStarted.resolve(); await publicationRelease.promise;
        return { accepted: true, updatedAt: 1 };
      },
      applyRuntime: async () => {
        applicationStarted.resolve(); await applicationRelease.promise;
        return { status: 'applied' };
      },
      publishActive: async () => undefined, revokeActiveSelectionProof: async () => undefined,
      fencePromptAdmission: async () => undefined, clearPromptAdmission: async () => undefined,
      transferPromptAdmission: async (_epoch, input) => { await input.dispatch(); return { status: 'dispatched', value: undefined }; },
    });
    active = coordinator.readActiveTarget;
    try {
      const transition = coordinator.submit(native('Y'), { source: 'command' });
      await publicationStarted.promise;
      expect(await coordinator.readAppliedTarget()).toMatchObject({ status: 'applied', target: { selection: native('X') } });
      publicationRelease.resolve();
      await applicationStarted.promise;
      expect(await coordinator.readAppliedTarget()).toEqual({ status: 'unavailable', reason: 'prompt_admission_fenced' });
      applicationRelease.resolve();
      await expect(transition).resolves.toMatchObject({ ok: true, activeSelection: native('Y') });
      expect(await coordinator.readAppliedTarget()).toMatchObject({ status: 'applied', target: { selection: native('Y') } });
      current = false;
      expect(await coordinator.readAppliedTarget()).toEqual({ status: 'unavailable', reason: 'run_not_current' });
    } finally {
      publicationRelease.resolve(); applicationRelease.resolve(); await coordinator.dispose();
    }
  });
  it('captures and restores configured default intent after actual runtime proof resolves the startup selector', async () => {
    let intent = { modelSelectionIntentV1: { v: 1 as const, updatedAt: 1, selection: native('default') } };
    let order = 10;
    const authorizer = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1',
      agentId: 'claude', agentTargetKey: native('default').agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => harness.coordinator.readActiveTarget() });
    const harness = createHarness({ initial: native('default'), initialActiveTargetConfirmed: false,
      authorize: authorizer, ownerScope: modelMutationScope, readRuntimeModelId: () => 'actual-model',
      subscribeRuntimeModelChanges: handler => { handler('actual-model'); return () => undefined; },
      publishIntent: async (selection, expected, requiredBefore) => {
        if ('source' in selection) throw new Error('This V1 reversal fixture expects a V1 tuple');
        const candidate = createModelIntentMetadataCasCandidate({ selection, nowMs: () => ++order, ownerScope: modelMutationScope,
          ...(requiredBefore ? { captureBefore: true, requiredBefore } : {}),
          ...(expected ? { expected: { owner: 'inactive', scope: modelMutationScope, ...expected } } : {}) });
        intent = candidate.update(intent);
        const state = candidate.readState();
        return { accepted: state.accepted, updatedAt: state.updatedAt ?? 0 };
      } });
    await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied',
      target: { selection: native('actual-model') } }));
    const changed = await harness.coordinator.submit(native('new'), { source: 'command', captureBefore: true });
    expect(changed).toMatchObject({ ok: true, reversal: { before: native('default'), applied: native('new'), updatedAt: 11 } });
    expect(await harness.coordinator.submit(native('default'), { source: 'command',
      expected: { owner: 'active', scope: modelMutationScope, runId: 'run-1', selection: native('new'), updatedAt: 11 } }))
      .toMatchObject({ ok: true });
    expect(intent.modelSelectionIntentV1.selection).toEqual(native('default'));
    await harness.coordinator.dispose();
  });

  it('captures active owner state and conditionally restores it, refusing an intervening model or a replacement run', async () => {
    let intent = { modelSelectionIntentV1: { v: 1 as const, updatedAt: 1, selection: native('old') } };
    let order = 10;
    let publicationPause: { ready: ReturnType<typeof deferred<void>>; release: ReturnType<typeof deferred<void>> } | null = null;
    const authorizer = createSessionModelTransitionAuthorizer({ sessionId: 'session-1', machineId: 'machine-1',
      agentId: 'claude', agentTargetKey: native('old').agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => h.coordinator.readActiveTarget() });
    const h = createHarness({ initial: native('old'), authorize: authorizer, ownerScope: modelMutationScope,
      publishIntent: async (selection, expected, requiredBefore) => {
        if ('source' in selection) throw new Error('This V1 reversal fixture expects a V1 tuple');
        const candidate = createModelIntentMetadataCasCandidate({ selection, nowMs: () => ++order, ownerScope: modelMutationScope,
          ...(requiredBefore ? { captureBefore: true, requiredBefore } : {}),
          ...(expected ? { expected: { owner: 'inactive', scope: modelMutationScope, ...expected } } : {}) });
        intent = candidate.update(intent);
        const state = candidate.readState();
        if (publicationPause) {
          publicationPause.ready.resolve(undefined);
          await publicationPause.release.promise;
        }
        return { accepted: state.accepted, updatedAt: state.updatedAt ?? 0 };
      } });
    const priorIntent = intent;
    expect(await h.coordinator.submit(native('unexpected'), { source: 'command',
      expected: { owner: 'active', scope: modelMutationScope, runId: 'run-1', selection: native('different'), updatedAt: 1 } }))
      .toMatchObject({ ok: false, status: 'superseded' });
    expect(intent).toBe(priorIntent);
    expect(h.coordinator.readActiveTarget().selection).toEqual(native('old'));
    expect(await h.coordinator.submit(native('unexpected'), { source: 'command',
      expected: { owner: 'active', scope: { ...modelMutationScope, serverId: 'other-home' }, runId: 'run-1', selection: native('old'), updatedAt: 1 } }))
      .toMatchObject({ ok: false, status: 'superseded' });
    expect(intent).toBe(priorIntent);
    const applied = await h.coordinator.submit(native('new'), { source: 'command', captureBefore: true });
    expect(applied).toMatchObject({ ok: true, reversal: {
      owner: 'active', scope: modelMutationScope, runId: 'run-1', before: native('old'), applied: native('new'), updatedAt: 11,
    } });
    expect(await h.coordinator.submit(native('old'), { source: 'command',
      expected: { owner: 'active', scope: modelMutationScope, runId: 'run-1', selection: native('new'), updatedAt: 11 } })).toMatchObject({ ok: true });
    expect(await h.coordinator.submit(native('new'), { source: 'command', captureBefore: true }))
      .toMatchObject({ ok: true, reversal: { before: native('old'), applied: native('new'), updatedAt: 13 } });
    // The newer intent has won storage, but its acknowledgement is in flight.
    // A stale Undo must not cancel that real transition before its CAS refuses.
    publicationPause = { ready: deferred<void>(), release: deferred<void>() };
    const intervening = h.coordinator.submit(native('intervening'), { source: 'command' });
    await publicationPause.ready.promise;
    const staleUndo = h.coordinator.submit(native('old'), { source: 'command',
      expected: { owner: 'active', scope: modelMutationScope, runId: 'run-1', selection: native('new'), updatedAt: 13 } });
    publicationPause.release.resolve(undefined);
    expect(await intervening).toMatchObject({ ok: true });
    expect(await staleUndo).toMatchObject({ ok: false, status: 'superseded' });
    publicationPause = null;
    expect(h.coordinator.readActiveTarget().selection).toEqual(native('intervening'));
    // A capture queued behind an ordinary same-target write must obtain its
    // own exact receipt rather than inherit the unreceipted command result.
    publicationPause = { ready: deferred<void>(), release: deferred<void>() };
    const ordinary = h.coordinator.submit(native('coalescing'), { source: 'command' });
    await publicationPause.ready.promise;
    const sameTargetCapture = h.coordinator.submit(native('coalescing'), { source: 'command', captureBefore: true });
    publicationPause.release.resolve(undefined);
    expect(await ordinary).toMatchObject({ ok: true });
    expect(await sameTargetCapture).toMatchObject({ ok: true, reversal: {
      before: native('coalescing'), applied: native('coalescing'), updatedAt: 16,
    } });
    publicationPause = null;
    expect(await h.coordinator.submit(native('old'), { source: 'command',
      expected: { owner: 'active', scope: modelMutationScope, runId: 'retired-run', selection: native('coalescing'), updatedAt: 16 } })).toMatchObject({ ok: false, status: 'superseded' });
    const captured = await h.coordinator.submit(native('new'), { source: 'command', captureBefore: true });
    expect(captured.ok).toBe(true);
    const appliedStamp = intent.modelSelectionIntentV1.updatedAt;
    // A restart-required choice can change durable intent while the live
    // selection remains applied. That newer choice must also defeat Undo.
    intent = { modelSelectionIntentV1: { v: 1, updatedAt: appliedStamp + 1, selection: native('future') } };
    expect(await h.coordinator.submit(native('old'), { source: 'command',
      expected: { owner: 'active', scope: modelMutationScope, runId: 'run-1', selection: native('new'), updatedAt: appliedStamp } })).toMatchObject({ ok: false, status: 'superseded' });
    expect(intent.modelSelectionIntentV1.selection).toEqual(native('future'));
    expect(h.coordinator.readActiveTarget().selection).toEqual(native('new'));
    expect(await h.coordinator.submit(native('different'), { source: 'command', captureBefore: true }))
      .toMatchObject({ ok: false });
    expect(intent.modelSelectionIntentV1.selection).toEqual(native('future'));
    expect(h.coordinator.readActiveTarget().selection).toEqual(native('new'));
    await h.coordinator.dispose();
  });

  it('checks each caller before coalescing an unrestricted native transition', async () => {
    const initial = native('A');
    const requested = native('B');
    const harness = createHarness({
      initial,
      authorize: createSessionModelTransitionAuthorizer({
        agentId: 'claude', agentTargetKey: 'agent:happier.agent.claude/claude', machineId: 'm1', sessionId: 's1', nativeModelApplyPolicy: 'live',
        readActiveTarget: () => authorized(initial),
      }),
    });
    const unrestricted = harness.coordinator.submit(requested, { source: 'command' });
    const restricted = harness.coordinator.submit(requested, {
      source: 'command', callerInputConstraints: { models: [initial], permissionModes: null },
    });
    await expect(restricted).resolves.toMatchObject({ ok: false, reason: 'model_not_granted' });
    await expect(unrestricted).resolves.toMatchObject({ ok: true, activeSelection: requested });
    expect(harness.readCurrent()).toEqual(requested);
    await harness.coordinator.dispose();
  });
  it('does not treat a legacy void runtime outcome as authoritative transition proof', () => {
    expect(
      mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult(
        undefined,
      ),
    ).toEqual({
      status: 'unproven',
      reason: 'runtime_model_transition_outcome_unproven',
      readbackAfterCompletion: true,
      failureCause: { phase: 'turn_start', failureReason: 'unclassified_provider_error' },
    });
    expect(
      mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({
        status: 'applied',
      }),
    ).toEqual({ status: 'applied' });
    for (const timing of ['before_next_prompt', 'scheduled_for_next_prompt', 'queued_until_safe_window', 'next_idle'] as const) {
      expect(mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({ status: 'applied', timing }))
        .toEqual({ status: 'deferred' });
    }
  });

  it('projects a plugin-authored transition reason through the canonical failure redactor', () => {
    // `RuntimeConfigUpdateOutcomeV1.reason` is an open public string. It leaves
    // the daemon through the Session transition result, Action details, and
    // `--json` stdout, so an ordinary runtime that wraps an upstream failure
    // must not carry a credential or a local path with it.
    const result = mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({
      status: 'failed',
      reason: 'upstream rejected token sk-live-0123456789abcdefghij for /Users/alice/private-project',
    });

    if (result.status === 'applied') throw new Error('Expected a failed transition apply result');
    expect(result.status).toBe('failed');
    expect(result.reason).toBeTruthy();
    expect(result.reason).not.toContain('sk-live-0123456789abcdefghij');
    expect(result.reason).not.toContain('/Users/alice/private-project');
  });

  it('keeps a host-owned closed transition reason code exactly', () => {
    expect(
      mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({
        status: 'unsupported',
        reason: 'provider_source_change_requires_restart',
      }),
    ).toEqual({
      status: 'unsupported',
      reason: 'provider_source_change_requires_restart',
      failureCause: { phase: 'turn_start', failureReason: 'unclassified_provider_error' },
    });
    expect(
      mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({
        status: 'failed',
      }),
    ).toEqual({
      status: 'failed',
      reason: 'runtime_model_transition_not_applied',
      failureCause: { phase: 'turn_start', failureReason: 'unclassified_provider_error' },
    });
  });

  it('publishes a complete large plugin transition reason while preserving privacy', () => {
    const message = 'é'.repeat(4_000);
    const result = mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult({
      status: 'failed',
      reason: `client_secret=large-transition-secret path=/Users/alice/private/model.json; ${message}`,
    });

    if (result.status === 'applied') throw new Error('Expected a failed transition apply result');
    expect(result.status).toBe('failed');
    expect(result.reason).toContain(message);
    expect(result.reason).not.toContain('large-transition-secret');
    expect(result.reason).not.toContain('/Users/alice/private/model.json');
    const published = SessionModelTransitionResultV1Schema.parse({
      ok: false,
      status: 'apply_failed',
      activeSelection: native('old'),
      requestedSelection: native('next'),
      reason: result.reason,
    });
    expect(published).toMatchObject({ reason: result.reason });
  });

  it('publishes an admitted same-selection replacement target before making it active', async () => {
    const initial = authorized(provider('pc_work', 'old'));
    const successor = {
      ...initial,
      sessionBindingMetadata: {
        ...initial.sessionBindingMetadata!,
        bindingSecurityFingerprint: 'security:successor',
      },
    } satisfies AuthorizedSessionModelTransitionTarget;
    const harness = createHarness({ initialTarget: initial });

    await harness.coordinator.admitReplacementTarget(successor);

    expect(harness.publishActive).toHaveBeenCalledWith(successor, null);
    expect(harness.coordinator.readActiveTarget()).toBe(successor);
    expect(harness.events).toEqual(['active:old']);

    await harness.coordinator.dispose();
  });

  it.each([
    ['only its catalog model options change', 'applied'],
    ['its binding security fingerprint changes', 'unavailable'],
    ['its runtime binding basis changes', 'unavailable'],
  ] as const)('confirms an unconfirmed Provider launch from a matching model id only when a same-selection refresh keeps its binding (%s)', async (change, expected) => {
    // Blocker 34c: a fresh Provider-bound Claude launch is seeded unconfirmed.
    // A same-binding refresh published the current catalog's effort options.
    let observe!: (modelId?: string | null) => void;
    const launched = authorized(provider('pc_work', 'old'));
    const launchedMetadata = launched.sessionBindingMetadata!;
    const launchedModel = launchedMetadata.model;
    if (!launchedModel) throw new Error('Expected the Provider launch fixture to have a model');
    const effort = (values: readonly string[]) => [{ id: 'reasoning_effort', name: 'Effort', type: 'select',
      currentValue: values[0]!, options: values.map(value => ({ value, name: value })) }];
    const refreshedBasis = change === 'its runtime binding basis changes'
      ? runtimeBindingBasis(ProviderConnectionIdSchema.parse('pc_work'), 'https://moved.example/v1')
      : launchedMetadata.runtimeBindingBasis!;
    const refreshedMetadata: SessionProviderBindingMetadataV1 = {
      ...launchedMetadata,
      model: { ...launchedModel, modelOptions: effort(['none', 'low', 'medium', 'high']) },
      runtimeBindingBasis: refreshedBasis,
      ...(change === 'its binding security fingerprint changes' ? { bindingSecurityFingerprint: 'security:changed' } : {}),
    };
    const launchedWithOptions: AuthorizedSessionModelTransitionTarget = (() => {
      const metadata = { ...launchedMetadata, model: { ...launchedModel, modelOptions: effort(['low', 'medium', 'high']) } };
      return { ...launched, sessionBindingMetadata: metadata,
        providerBinding: projectAgentSessionProviderBindingV1({ metadata, materialization: { v: 1, kind: 'spawnEnv' } }) };
    })();
    const refreshed: AuthorizedSessionModelTransitionTarget = { ...launched, sessionBindingMetadata: refreshedMetadata,
      runtimeBindingBasis: refreshedBasis,
      providerBinding: projectAgentSessionProviderBindingV1({ metadata: refreshedMetadata, materialization: { v: 1, kind: 'spawnEnv' } }) };
    // The runtime model reader is the system boundary; its calls show the readback ran.
    const readRuntimeModelId = vi.fn(() => 'old');
    const harness = createHarness({ initialTarget: launchedWithOptions, initialActiveTargetConfirmed: false,
      ownerScope: modelMutationScope, readRuntimeModelId,
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
    try {
      await vi.waitFor(async () => expect((await harness.coordinator.runWithStableActiveTarget(async () => undefined)).status).toBe('completed'));
      await harness.coordinator.admitReplacementTarget(refreshed);
      const readsBeforeObservation = readRuntimeModelId.mock.calls.length;
      observe('old');
      // Settle only after the readback for this observation ran and its pump is idle.
      await vi.waitFor(() => expect(readRuntimeModelId.mock.calls.length).toBeGreaterThan(readsBeforeObservation));
      await vi.waitFor(async () => expect((await harness.coordinator.runWithStableActiveTarget(async () => undefined)).status).toBe('completed'));
      const applied = await harness.coordinator.readAppliedTarget();
      const readbackPublications = harness.publishActive.mock.calls.filter(([, evidence]) => evidence === 'runtime_readback');
      if (expected === 'applied') {
        if (applied.status !== 'applied') throw new Error(`Expected the refreshed target to be confirmed, got ${JSON.stringify(applied)}`);
        expect(applied.target).toBe(refreshed);
        expect(applied.target.sessionBindingMetadata?.model?.modelOptions?.[0]?.options).toHaveLength(4);
        const [published, evidence] = harness.publishActive.mock.lastCall ?? [];
        expect(published).toBe(refreshed);
        expect(evidence).toBe('runtime_readback');
      } else {
        expect(applied).toMatchObject({ status: 'unavailable', reason: 'runtime_model_unconfirmed' });
        expect(readbackPublications).toEqual([]);
      }
    } finally { await harness.coordinator.dispose(); }
  });

  describe('while the Home is away', () => {
    const away = [
      ['is unreachable', () => Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })],
      ['answers 503', () => createHttpStatusError(503, 'Model publication unavailable')],
    ] as const;
    const send = async (harness: ReturnType<typeof createHarness>, modelId = 'old') => {
      const dispatch = vi.fn(async () => {});
      const result = await harness.coordinator.submit(provider('pc_work', modelId), { source: 'prompt',
        runWithActiveSelection: async transfer => { await transfer({ abortSignal: new AbortController().signal, dispatch }); } });
      return { result, dispatch };
    };

    it.each(away)('restarts the Agent and answers when the running model could not be saved because the Home %s', async (_case, failure) => {
      let observe!: (modelId?: string | null) => void;
      let running: string | null = 'old';
      const initialTarget = authorized(provider('pc_work', 'old'));
      const harness = createHarness({ initialTarget, initialActiveTargetConfirmed: false, readRuntimeModelId: () => running,
        subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
      harness.publishActive.mockImplementation(async () => { throw failure(); });
      try {
        observe('old');
        await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied' }));
        expect(harness.fence).not.toHaveBeenCalled();
        running = null;
        observe(null);
        await harness.coordinator.admitReplacementTarget(initialTarget);
        const during = await send(harness);
        expect(during.result).toMatchObject({ ok: true });
        expect(during.dispatch).toHaveBeenCalledOnce();

        harness.publishActive.mockReset();
        running = 'old';
        observe('old');
        await vi.waitFor(() => expect(harness.publishActive).toHaveBeenCalledWith(
          expect.objectContaining({ selection: provider('pc_work', 'old') }), 'runtime_readback'));
        observe('old');
        await harness.coordinator.reconcileRuntimeModel();
        expect(harness.publishActive).toHaveBeenCalledOnce();
      } finally { await harness.coordinator.dispose(); }
    });

    it('saves the model that runs by then, not the one whose save failed', async () => {
      let observe!: (modelId?: string | null) => void;
      const harness = createHarness({ authoritativeRuntimeReadback: true,
        subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
      harness.publishActive.mockImplementation(async () => { throw away[0][1](); });
      try {
        expect(await harness.coordinator.submit(provider('pc_work', 'next'), { source: 'command' })).toMatchObject({ ok: true });
        expect(await harness.coordinator.submit(provider('pc_work', 'later'), { source: 'command' })).toMatchObject({ ok: true });
        harness.publishActive.mockReset();
        observe('later');
        await vi.waitFor(() => expect(harness.publishActive).toHaveBeenCalled());
        expect(harness.publishActive.mock.calls.map(([target]) => target.selection.modelId)).toEqual(['later']);
        expect(harness.coordinator.readActiveTarget().selection).toEqual(provider('pc_work', 'later'));
      } finally { await harness.coordinator.dispose(); }
    });

    it('sends a message by itself when the choice it carries could not be saved at first', async () => {
      const harness = createHarness();
      harness.publishIntent.mockRejectedValueOnce(away[0][1]());
      try {
        await expect(send(harness, 'next')).rejects.toMatchObject({ status: 'preparation_pending', retryable: true });
        expect(harness.applyRuntime).not.toHaveBeenCalled();
        const again = await send(harness, 'next');
        expect(again.result).toMatchObject({ ok: true, activeSelection: provider('pc_work', 'next') });
        expect(again.dispatch).toHaveBeenCalledOnce();
      } finally { await harness.coordinator.dispose(); }
    });

    it('asks again whether this runner is current after a check without an answer', async () => {
      const check = vi.fn(async () => true);
      const harness = createHarness({ checkCurrentPublisherAuthority: check });
      try {
        check.mockRejectedValueOnce(away[0][1]());
        expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'unavailable' });
        expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied' });

        // The loop keeps a message with this status and sends it again by itself.
        check.mockRejectedValueOnce(away[0][1]());
        await expect(send(harness)).rejects.toMatchObject({ status: 'preparation_pending', retryable: true });
        expect(harness.unfence).toHaveBeenCalledOnce();
        const again = await send(harness);
        expect(again.result).toMatchObject({ ok: true });
        expect(again.dispatch).toHaveBeenCalledOnce();

        check.mockRejectedValueOnce(away[0][1]());
        // The restarted Agent opened with other binding facts, so they are saved again.
        await harness.coordinator.admitReplacementTarget({ ...authorized(provider('pc_work', 'old')), sessionBindingMetadata: null });
        expect(harness.publishActive).toHaveBeenCalledOnce();
        expect((await send(harness)).result).toMatchObject({ ok: true });

        check.mockResolvedValueOnce(false);
        expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ reason: 'publisher_authority_unavailable' });
        expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ reason: 'publisher_authority_unavailable' });
      } finally { await harness.coordinator.dispose(); }
    });
  });

  it('says in plain words that the running model is unknown when a restart is refused', async () => {
    let observe!: (modelId?: string | null) => void;
    const harness = createHarness({ readRuntimeModelId: () => 'changed-on-its-own',
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; } });
    try {
      observe('changed-on-its-own');
      const refusal = await harness.coordinator.admitReplacementTarget(authorized(provider('pc_work', 'old'))).then(() => null, (error: unknown) => error);
      const issue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error: refusal, startupPhase: 'turn_start' });
      expect(issue.code).toBe(formatSessionModelTransitionFailureCode('reconciliation_required'));
      expect(issue.sanitizedPreview).not.toMatch(/_/u);
    } finally { await harness.coordinator.dispose(); }
  });

  it('rejects a replacement admission that changes the active selection', async () => {
    const harness = createHarness();
    const successor = authorized(provider('pc_work', 'next'));

    await expect(
      harness.coordinator.admitReplacementTarget(successor),
    ).rejects.toThrow('replacement_target_selection_mismatch');

    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.coordinator.readActiveTarget().selection).toEqual(
      provider('pc_work', 'old'),
    );

    await harness.coordinator.dispose();
  });

  it('queues transitions while a stable active-target effect is in flight, then applies after release', async () => {
    const harness = createHarness();
    const effectStarted = deferred<void>();
    const releaseEffect = deferred<void>();
    const stable = harness.coordinator.runWithStableActiveTarget(
      async (target) => {
        expect(target.selection).toEqual(provider('pc_work', 'old'));
        effectStarted.resolve();
        await releaseEffect.promise;
        return 'launched';
      },
    );
    await effectStarted.promise;

    const transition = harness.coordinator.submit(
      provider('pc_work', 'next'),
      { source: 'command' },
    );
    await Promise.resolve();
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    expect(harness.publishActive).not.toHaveBeenCalled();

    releaseEffect.resolve();
    await expect(stable).resolves.toEqual({
      status: 'completed',
      value: 'launched',
    });
    await expect(transition).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: provider('pc_work', 'next'),
    });
  });

  it('releases a queued transition when a stable active-target effect fails', async () => {
    const harness = createHarness();
    const effectStarted = deferred<void>();
    const releaseEffect = deferred<void>();
    const stable = harness.coordinator.runWithStableActiveTarget(
      async () => {
        effectStarted.resolve();
        await releaseEffect.promise;
        throw new Error('terminal launch failed');
      },
    );
    await effectStarted.promise;
    const transition = harness.coordinator.submit(
      provider('pc_work', 'next'),
      { source: 'command' },
    );

    releaseEffect.resolve();
    await expect(stable).rejects.toThrow('terminal launch failed');
    await expect(transition).resolves.toMatchObject({
      ok: true,
      status: 'applied',
    });
    expect(harness.applyRuntime).toHaveBeenCalledTimes(1);
    expect(harness.publishActive).toHaveBeenCalledTimes(1);
  });

  it('waits for stable active-target custody before disposing and refuses new transitions', async () => {
    const harness = createHarness();
    const effectStarted = deferred<void>();
    const releaseEffect = deferred<void>();
    const stable = harness.coordinator.runWithStableActiveTarget(
      async () => {
        effectStarted.resolve();
        await releaseEffect.promise;
      },
    );
    await effectStarted.promise;
    const dispose = harness.coordinator.dispose();
    let disposed = false;
    void dispose.then(() => {
      disposed = true;
    });

    await expect(harness.coordinator.submit(
      provider('pc_work', 'next'),
      { source: 'command' },
    )).resolves.toMatchObject({
      ok: false,
      status: 'owner_unavailable',
    });
    await Promise.resolve();
    expect(disposed).toBe(false);

    releaseEffect.resolve();
    await expect(stable).resolves.toMatchObject({ status: 'completed' });
    await dispose;
    expect(disposed).toBe(true);
  });

  it('retains prompt custody when superseded after active publication but before the custody check', async () => {
    const checkCurrentPublisherAuthority = vi.fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const harness = createHarness({ checkCurrentPublisherAuthority });
    const dispatch = vi.fn(async () => {});

    const result = await harness.coordinator.submit(
      provider('pc_work', 'next'),
      {
        source: 'prompt',
        runWithActiveSelection: async (consume) => {
          await consume({
            abortSignal: new AbortController().signal,
            dispatch,
          });
        },
      },
    );

    expect(result).toMatchObject({
      ok: false,
      status: 'owner_unavailable',
    });
    expect(harness.publishActive).toHaveBeenCalledTimes(1);
    expect(checkCurrentPublisherAuthority).toHaveBeenCalledTimes(2);
    expect(harness.unfence).not.toHaveBeenCalled();
    expect(harness.transferPromptAdmission).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not start a runtime effect when superseded before the immediate effect check', async () => {
    const checkCurrentPublisherAuthority = vi.fn(async () => false);
    const harness = createHarness({ checkCurrentPublisherAuthority });

    const result = await harness.coordinator.submit(
      provider('pc_work', 'next'),
      { source: 'command' },
    );

    expect(result).toMatchObject({
      ok: false,
      status: 'owner_unavailable',
    });
    expect(checkCurrentPublisherAuthority).toHaveBeenCalledTimes(1);
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.fence).toHaveBeenCalledTimes(1);
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it('fences, applies the exact structured Provider binding, publishes active facts, then unfences', async () => {
    const harness = createHarness();
    const next = provider('pc_work', 'next');

    await expect(harness.coordinator.submit(next, { source: 'command' })).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: next,
    });

    expect(harness.applyRuntime).toHaveBeenCalledWith(
      expect.objectContaining({
        selection: next,
        providerBinding: expect.objectContaining({
          connectionId: 'pc_work',
          model: expect.objectContaining({ id: 'next' }),
        }),
      }),
    );
    expect(harness.events).toEqual([
      'intent:next',
      'fence',
      'apply:next',
      'active:next',
      'unfence',
    ]);
  });

  it.each([
    [native('native-next'), 'native to Provider', provider('pc_work', 'provider-next')],
    [provider('pc_work', 'old'), 'Provider to native', native('native-next')],
    [provider('pc_work', 'old'), 'Provider A to B', provider('pc_other', 'next')],
  ] as const)(
    'keeps the old active target and publishes only pending intent for restart-required %s',
    async (initial, _label, next) => {
      const harness = createHarness({ initial });
      harness.authorize.mockResolvedValueOnce(authorized(next, 'restart_session'));

      await expect(harness.coordinator.submit(next, { source: 'command' })).resolves.toMatchObject({
        ok: false,
        status: 'restart_required',
        activeSelection: initial,
        requestedSelection: next,
      });

      expect(harness.publishIntent).toHaveBeenCalledWith(next);
      expect(harness.applyRuntime).not.toHaveBeenCalled();
      expect(harness.fence).not.toHaveBeenCalled();
      expect(harness.publishActive).not.toHaveBeenCalled();
    },
  );

  it.each([
    { initial: provider('pc_work', 'old'), next: provider('pc_work', 'next') },
    { initial: native(' old/opaque '), next: native(' next/opaque ') },
  ])('keeps the actual runtime model on publication failure without silently reverting ($initial.modelId)', async ({ initial, next }) => {
    const harness = createHarness({ initial, authoritativeRuntimeReadback: true });
    harness.publishActive.mockRejectedValueOnce(new Error('metadata unavailable'));

    await expect(
      harness.coordinator.submit(next, { source: 'command' }),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: next,
      reason: 'metadata unavailable',
    });

    expect(harness.applyRuntime.mock.calls.map(([target]) => target.selection.modelId))
      .toEqual([next.modelId]);
    expect(harness.readCurrent()).toEqual(next);
    expect(harness.coordinator.readActiveTarget().selection).toEqual(next);
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it('retains the Home refusal when the caller rereads an applied model awaiting reconciliation', async () => {
    const next = native('openai/muse-spark-1.3');
    const harness = createHarness({ initial: native('openai/muse-spark-1.2'), authoritativeRuntimeReadback: true });
    harness.publishActive.mockRejectedValueOnce(createAuthenticationHttpStatusError(403, 'Unauthorized (403)', { error: 'Forbidden' }));

    try {
      const refused = await harness.coordinator.submit(next, { source: 'command' });
      expect(refused).toMatchObject({
        ok: false, status: 'reconciliation_required', activeSelection: next, requestedSelection: next,
        failureCause: { phase: 'turn_start', httpStatus: 403, retryable: false },
      });
      expect(await harness.coordinator.submit(next, { source: 'command' })).toEqual(refused);
      expect(harness.applyRuntime).toHaveBeenCalledOnce();
      expect(harness.unfence).not.toHaveBeenCalled();
    } finally {
      await harness.coordinator.dispose();
    }
  });



  it('does not roll a retired run back when active-fact publication rejects late', async () => {
    const harness = createHarness();
    let rejectActivePublication!: (error: Error) => void;
    const activePublication = new Promise<void>((_resolve, reject) => {
      rejectActivePublication = reject;
    });
    harness.publishActive.mockImplementationOnce(
      async () => await activePublication,
    );

    const result = harness.coordinator.submit(
      provider('pc_work', 'next'),
      { source: 'command' },
    );
    await vi.waitFor(() => expect(harness.publishActive).toHaveBeenCalledTimes(1));
    harness.retireRun();
    rejectActivePublication(new Error('metadata unavailable'));

    await expect(result).resolves.toMatchObject({
      ok: false,
      status: 'owner_unavailable',
    });
    expect(harness.applyRuntime).toHaveBeenCalledTimes(1);
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it('keeps input and later transitions fenced without changing the actual model when publication fails', async () => {
    const harness = createHarness();
    harness.publishActive.mockRejectedValueOnce(new Error('metadata unavailable'));

    await expect(
      harness.coordinator.submit(provider('pc_work', 'next'), { source: 'command' }),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: provider('pc_work', 'next'),
    });
    await expect(
      harness.coordinator.submit(provider('pc_work', 'later'), { source: 'command' }),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: provider('pc_work', 'next'),
    });

    expect(harness.unfence).not.toHaveBeenCalled();
    expect(harness.applyRuntime).toHaveBeenCalledTimes(1);
  });


  it('keeps input fenced when runtime application may have occurred without authoritative proof', async () => {
    const harness = createHarness();
    harness.applyRuntime.mockResolvedValueOnce({
      status: 'unproven',
      reason: 'runtime_model_transition_outcome_unproven',
    } as never);

    await expect(
      harness.coordinator.submit(provider('pc_work', 'next'), { source: 'command' }),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
      reason: 'runtime_model_transition_outcome_unproven',
    });

    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it.each([
    { initial: provider('pc_work', 'old'), next: provider('pc_work', 'next') },
    { initial: native('old'), next: native(' model/opaque ') },
  ])('publishes and unfences only after exact live-runtime model readback proves an unproven apply ($next.modelId)', async ({ initial, next }) => {
    const harness = createHarness({
      initial,
      readRuntimeModelId: () => next.modelId,
    });
    harness.applyRuntime.mockResolvedValueOnce({
      status: 'unproven',
      reason: 'runtime_model_transition_outcome_unproven',
      readbackAfterCompletion: true,
    });

    await expect(
      harness.coordinator.submit(
        next,
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: next,
    });

    expect(harness.publishActive.mock.calls.map(
      ([target]) => target.selection.modelId,
    )).toEqual([next.modelId]);
    expect(harness.unfence).toHaveBeenCalledTimes(1);
    expect(harness.coordinator.readActiveTarget().selection)
      .toEqual(next);
  });

  it('keeps readback recovery fenced when runtime drift arrives during active-fact publication', async () => {
    let runtimeModelId = 'old';
    let notifyRuntimeModelChange: (currentModelId?: string | null) => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const harness = createHarness({
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return () => undefined;
      },
    });
    harness.applyRuntime.mockImplementationOnce(async (target) => {
      runtimeModelId = target.selection.modelId;
      return {
        status: 'unproven',
        reason: 'runtime_model_transition_outcome_unproven',
        readbackAfterCompletion: true,
      };
    });
    harness.publishActive.mockImplementationOnce(async () => {
      runtimeModelId = 'contradictory-runtime-model';
      notifyRuntimeModelChange(runtimeModelId);
    });

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
      reason: 'runtime_model_drift_observed_during_readback_publication',
    });
    expect(harness.publishActive).toHaveBeenCalledTimes(1);
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it('does not publish readback recovery after drift arrives during revalidation', async () => {
    let runtimeModelId = 'old';
    let notifyRuntimeModelChange: (currentModelId?: string | null) => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const harness = createHarness({
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return () => undefined;
      },
    });
    const revalidateBeforeEffect = vi.fn()
      .mockResolvedValueOnce(true)
      .mockImplementationOnce(async () => {
        runtimeModelId = 'contradictory-runtime-model';
        notifyRuntimeModelChange(runtimeModelId);
        return true;
      });
    harness.authorize.mockResolvedValueOnce({
      ...authorized(provider('pc_work', 'next')),
      revalidateBeforeEffect,
    });
    harness.applyRuntime.mockImplementationOnce(async (target) => {
      runtimeModelId = target.selection.modelId;
      return {
        status: 'unproven',
        reason: 'runtime_model_transition_outcome_unproven',
        readbackAfterCompletion: true,
      };
    });

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
      reason: 'runtime_model_drift_observed_during_readback_revalidation',
    });
    expect(revalidateBeforeEffect).toHaveBeenCalledTimes(2);
    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it('keeps readback recovery fenced when authorization changes during publication', async () => {
    let runtimeModelId = 'old';
    const publication = deferred<void>();
    let authorizationCurrent = true;
    const harness = createHarness({
      readRuntimeModelId: () => runtimeModelId,
    });
    const revalidateBeforeEffect = vi.fn(async () => authorizationCurrent);
    harness.authorize.mockResolvedValueOnce({
      ...authorized(provider('pc_work', 'next')),
      revalidateBeforeEffect,
    });
    harness.applyRuntime.mockImplementationOnce(async (target) => {
      runtimeModelId = target.selection.modelId;
      return {
        status: 'unproven',
        reason: 'runtime_model_transition_outcome_unproven',
        readbackAfterCompletion: true,
      };
    });
    harness.publishActive.mockImplementationOnce(
      async () => await publication.promise,
    );

    const result = harness.coordinator.submit(
      provider('pc_work', 'next'),
      { source: 'command' },
    );
    await vi.waitFor(() => expect(harness.publishActive).toHaveBeenCalledTimes(1));
    authorizationCurrent = false;
    publication.resolve();

    await expect(result).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
      reason: 'provider_authorization_changed_during_readback_publication',
    });
    expect(revalidateBeforeEffect).toHaveBeenCalledTimes(3);
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it('re-fences readback recovery when runtime drift arrives during fence release', async () => {
    let runtimeModelId = 'old';
    let notifyRuntimeModelChange: (currentModelId?: string | null) => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const harness = createHarness({
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return () => undefined;
      },
    });
    harness.applyRuntime.mockImplementationOnce(async (target) => {
      runtimeModelId = target.selection.modelId;
      return {
        status: 'unproven',
        reason: 'runtime_model_transition_outcome_unproven',
        readbackAfterCompletion: true,
      };
    });
    harness.unfence.mockImplementationOnce(async () => {
      runtimeModelId = 'contradictory-runtime-model';
      notifyRuntimeModelChange(runtimeModelId);
    });

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
      reason: 'runtime_model_drift_observed_during_readback_fence_release',
    });
    expect(harness.publishActive).toHaveBeenCalledTimes(1);
    expect(harness.fence).toHaveBeenCalledTimes(2);
    expect(harness.unfence).toHaveBeenCalledTimes(1);
  });

  it('treats a thrown runtime application as uncertain and keeps input fenced', async () => {
    const harness = createHarness();
    harness.applyRuntime.mockRejectedValueOnce(
      new Error('runtime control transport disconnected'),
    );

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
      reason: 'runtime control transport disconnected',
    });

    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it('recovers a thrown runtime application only when exact readback proves the target', async () => {
    const harness = createHarness({
      readRuntimeModelId: () => 'next',
    });
    harness.applyRuntime.mockRejectedValueOnce(
      new Error('runtime control transport disconnected'),
    );

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: provider('pc_work', 'next'),
    });

    expect(harness.publishActive).toHaveBeenCalledTimes(1);
    expect(harness.unfence).toHaveBeenCalledTimes(1);
  });

  it('keeps reconciliation fenced until a later exact runtime-model publication proves the target', async () => {
    let runtimeModelId = 'old';
    let notifyRuntimeModelChange: (currentModelId?: string | null) => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const unsubscribe = vi.fn();
    const harness = createHarness({
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return unsubscribe;
      },
    });
    harness.applyRuntime.mockResolvedValueOnce({
      status: 'unproven',
      reason: 'runtime_model_transition_outcome_unproven',
      readbackAfterCompletion: true,
    });

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
    });
    expect(harness.unfence).not.toHaveBeenCalled();

    runtimeModelId = 'next';
    notifyRuntimeModelChange(runtimeModelId);

    await vi.waitFor(() => {
      expect(harness.publishActive).toHaveBeenCalledTimes(1);
      expect(harness.unfence).toHaveBeenCalledTimes(1);
    });
    expect(harness.coordinator.readActiveTarget().selection)
      .toEqual(provider('pc_work', 'next'));

    await harness.coordinator.dispose();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('keeps reconciliation fenced when authorization changes during recovered-target publication', async () => {
    let runtimeModelId = 'old';
    let notifyRuntimeModelChange: (currentModelId?: string | null) => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const publication = deferred<void>();
    let authorizationCurrent = true;
    const harness = createHarness({
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return () => undefined;
      },
    });
    const revalidateBeforeEffect = vi.fn(async () => authorizationCurrent);
    harness.authorize.mockResolvedValueOnce({
      ...authorized(provider('pc_work', 'next')),
      revalidateBeforeEffect,
    });
    harness.applyRuntime.mockResolvedValueOnce({
      status: 'unproven',
      reason: 'runtime_model_transition_outcome_unproven',
      readbackAfterCompletion: true,
    });

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
    });

    harness.publishActive.mockImplementationOnce(
      async () => await publication.promise,
    );
    runtimeModelId = 'next';
    notifyRuntimeModelChange(runtimeModelId);
    await vi.waitFor(() => expect(harness.publishActive).toHaveBeenCalledTimes(1));
    authorizationCurrent = false;
    publication.resolve();

    await vi.waitFor(() => expect(revalidateBeforeEffect).toHaveBeenCalledTimes(3));
    expect(harness.unfence).not.toHaveBeenCalled();
    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'another'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
    });
  });

  it.each([
    ['while it reopens', true],
    ['with its first answer', false],
  ] as const)("goes on when the Agent names the model of its own default (%s)", async (_case, whileReopening) => {
    let running: string | null = 'old';
    let observe!: (modelId?: string | null) => void;
    const harness = createHarness({
      readRuntimeModelId: () => running,
      subscribeRuntimeModelChanges: handler => { observe = handler; return () => undefined; },
    });
    harness.applyRuntime.mockResolvedValueOnce({ status: 'requires_restart' });
    const answer = (modelId: string) => { running = modelId; observe(modelId); };
    const send = async (selection: ProviderBoundModelRef) => await harness.coordinator.submit(selection, { source: 'prompt',
      restartRuntime: { required: false, run: async () => { if (whileReopening) answer('vendor/first'); } },
      runWithActiveSelection: async transfer => { await transfer({ abortSignal: new AbortController().signal, dispatch: async () => undefined }); } });
    try {
      expect(await send(native('default'))).toMatchObject({ ok: true });
      answer('vendor/first');
      await vi.waitFor(async () => expect(await harness.coordinator.readAppliedTarget())
        .toMatchObject({ status: 'applied', target: { selection: native('vendor/first') } }));
      // The choice stays the default, and another model behind it is no surprise either.
      answer('vendor/second');
      await harness.coordinator.reconcileRuntimeModel();
      expect(harness.coordinator.readActiveTarget().selection).toEqual(native('default'));
      expect(await send(native('default'))).toMatchObject({ ok: true });
      expect(await send(provider('pc_work', 'next'))).toMatchObject({ ok: true });
    } finally { await harness.coordinator.dispose(); }
  });

  it('keeps runtime-origin drift visible and fenced without silently restoring the previous model', async () => {
    let runtimeModelId = 'old';
    let notifyRuntimeModelChange: (currentModelId?: string | null) => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const harness = createHarness({
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return () => undefined;
      },
    });
    harness.applyRuntime.mockImplementationOnce(async (target) => {
      runtimeModelId = target.selection.modelId;
      return { status: 'applied' };
    });

    runtimeModelId = 'runtime-observed';
    notifyRuntimeModelChange(runtimeModelId);

    await vi.waitFor(() => {
      expect(harness.fence).toHaveBeenCalledTimes(1);
      expect(harness.revokeActiveSelectionProof).toHaveBeenCalledWith(provider('pc_work', 'old'));
    });
    expect(runtimeModelId).toBe('runtime-observed');
    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.unfence).not.toHaveBeenCalled();

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'old'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
    });
    expect(harness.applyRuntime).not.toHaveBeenCalled();
  });




  it('does not publish or unfence a proposal when runtime drift arrives during its effect', async () => {
    let runtimeModelId = 'old';
    let notifyRuntimeModelChange: (currentModelId?: string | null) => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const harness = createHarness({
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return () => undefined;
      },
    });
    harness.applyRuntime
      .mockImplementationOnce(async () => {
        runtimeModelId = 'unexpected-runtime-model';
        notifyRuntimeModelChange(runtimeModelId);
        return { status: 'applied' };
      })
      .mockImplementationOnce(async (target) => {
        runtimeModelId = target.selection.modelId;
        return { status: 'applied' };
      });

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
    });

    await vi.waitFor(() => expect(harness.revokeActiveSelectionProof).toHaveBeenCalled());
    expect(runtimeModelId).toBe('unexpected-runtime-model');
    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.unfence).not.toHaveBeenCalled();
    expect(harness.applyRuntime).toHaveBeenCalledTimes(1);
  });

  it('keeps the fence when runtime evidence proves an effect after apply reports failure', async () => {
    let runtimeModelId = 'old';
    let notifyRuntimeModelChange: (currentModelId?: string | null) => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const harness = createHarness({
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return () => undefined;
      },
    });
    harness.applyRuntime.mockImplementationOnce(async (target) => {
      runtimeModelId = target.selection.modelId;
      notifyRuntimeModelChange(runtimeModelId);
      return { status: 'failed', reason: 'runtime_reported_failure' };
    });

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
      reason: 'runtime_effect_observed_after_failed_apply',
    });
    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it('re-fences when runtime drift arrives while the transition fence is clearing', async () => {
    let runtimeModelId = 'old';
    let notifyRuntimeModelChange: (currentModelId?: string | null) => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const harness = createHarness({
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return () => undefined;
      },
    });
    harness.applyRuntime
      .mockImplementationOnce(async (target) => {
        runtimeModelId = target.selection.modelId;
        return { status: 'applied' };
      })
      .mockImplementationOnce(async (target) => {
        runtimeModelId = target.selection.modelId;
        return { status: 'applied' };
      });
    harness.unfence.mockImplementationOnce(async () => {
      runtimeModelId = 'unexpected-runtime-model';
      notifyRuntimeModelChange(runtimeModelId);
    });

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
    });
    expect(harness.fence).toHaveBeenCalledTimes(2);

    await vi.waitFor(() => {
      expect(harness.publishActive).toHaveBeenLastCalledWith(
        expect.objectContaining({
          selection: provider('pc_work', 'next'),
        }),
      );
      expect(harness.unfence).toHaveBeenCalledTimes(1);
    });
    expect(runtimeModelId).toBe('unexpected-runtime-model');
    expect(harness.applyRuntime).toHaveBeenCalledTimes(1);
  });

  it('never retries a model switch from repeated runtime drift observations', async () => {
    let notifyRuntimeModelChange: (currentModelId?: string | null) => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const harness = createHarness({
      readRuntimeModelId: () => 'unexpected-runtime-model',
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return () => undefined;
      },
    });
    harness.applyRuntime.mockResolvedValue({ status: 'applied' });

    notifyRuntimeModelChange('unexpected-runtime-model');

    await vi.waitFor(() => {
      expect(harness.revokeActiveSelectionProof).toHaveBeenCalled();
    });
    notifyRuntimeModelChange('unexpected-runtime-model');
    await Promise.resolve();
    await Promise.resolve();
    expect(harness.applyRuntime).not.toHaveBeenCalled();

    expect(harness.revokeActiveSelectionProof).toHaveBeenCalled();
    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.unfence).not.toHaveBeenCalled();
    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
    });
  });





  it('does not strand an exact readback publication at the pump release boundary', async () => {
    let runtimeModelId = 'old';
    let notifyRuntimeModelChange: () => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const harness = createHarness({
      readRuntimeModelId: () => {
        const observed = runtimeModelId;
        if (observed === 'old') {
          queueMicrotask(() => {
            queueMicrotask(() => {
              runtimeModelId = 'next';
              notifyRuntimeModelChange();
            });
          });
        }
        return observed;
      },
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return () => undefined;
      },
    });
    harness.applyRuntime.mockResolvedValueOnce({
      status: 'unproven',
      reason: 'runtime_model_transition_outcome_unproven',
      readbackAfterCompletion: true,
    });

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
    });
    await vi.waitFor(() => {
      expect(harness.publishActive).toHaveBeenCalledTimes(1);
      expect(harness.unfence).toHaveBeenCalledTimes(1);
    });
  });

  it('replaces a not-yet-effectful proposal with the latest accepted proposal', async () => {
    const harness = createHarness();
    const firstAuthorization = deferred<AuthorizedSessionModelTransitionTarget>();
    harness.authorize.mockImplementationOnce(async () => await firstAuthorization.promise);

    const first = harness.coordinator.submit(provider('pc_work', 'first'), { source: 'command' });
    await vi.waitFor(() => expect(harness.authorize).toHaveBeenCalledTimes(1));
    const second = harness.coordinator.submit(provider('pc_work', 'second'), { source: 'command' });
    firstAuthorization.resolve(authorized(provider('pc_work', 'first')));

    await expect(first).resolves.toMatchObject({ ok: false, status: 'superseded' });
    await expect(second).resolves.toMatchObject({ ok: true, status: 'applied' });
    expect(harness.applyRuntime.mock.calls.map(([target]) => target.selection.modelId))
      .toEqual(['second']);
  });

  it('awaits an older durable intent CAS but lets only the newer pending proposal affect runtime', async () => {
    const harness = createHarness();
    const firstPublication = deferred<Readonly<{ accepted: boolean; updatedAt: number }>>();
    harness.publishIntent.mockImplementationOnce(
      async () => await firstPublication.promise,
    );

    const first = harness.coordinator.submit(
      provider('pc_work', 'first'),
      { source: 'command' },
    );
    await vi.waitFor(() => expect(harness.publishIntent).toHaveBeenCalledTimes(1));
    const second = harness.coordinator.submit(
      provider('pc_work', 'second'),
      { source: 'command' },
    );
    let firstSettled = false;
    void first.then(() => {
      firstSettled = true;
    });
    await Promise.resolve();

    expect(firstSettled).toBe(false);
    firstPublication.resolve({ accepted: true, updatedAt: 10 });

    await expect(first).resolves.toMatchObject({ ok: false, status: 'superseded' });
    await expect(second).resolves.toMatchObject({ ok: true, status: 'applied' });
    expect(harness.publishIntent.mock.calls.map(([selection]) => selection.modelId))
      .toEqual(['first', 'second']);
    expect(harness.applyRuntime.mock.calls.map(([target]) => target.selection.modelId))
      .toEqual(['second']);
  });

  it('does not let a late rejected CAS retry apply an older runtime target', async () => {
    const harness = createHarness();
    const firstPublication =
      deferred<Readonly<{ accepted: boolean; updatedAt: number }>>();
    harness.publishIntent.mockImplementationOnce(
      async () => await firstPublication.promise,
    );

    const first = harness.coordinator.submit(
      provider('pc_work', 'first'),
      { source: 'command' },
    );
    await vi.waitFor(() =>
      expect(harness.publishIntent).toHaveBeenCalledTimes(1));
    const second = harness.coordinator.submit(
      provider('pc_work', 'second'),
      { source: 'command' },
    );
    firstPublication.resolve({ accepted: false, updatedAt: 20 });

    await expect(first).resolves.toMatchObject({
      ok: false,
      status: 'superseded',
    });
    await expect(second).resolves.toMatchObject({
      ok: true,
      status: 'applied',
    });
    expect(harness.applyRuntime.mock.calls.map(
      ([target]) => target.selection.modelId,
    )).toEqual(['second']);
  });

  it('retains one prompt fence while a newer proposal supersedes before runtime effect', async () => {
    const harness = createHarness();
    const fence = deferred<void>();
    harness.fence.mockImplementationOnce(async () => await fence.promise);

    const first = harness.coordinator.submit(provider('pc_work', 'first'), { source: 'command' });
    await vi.waitFor(() => expect(harness.fence).toHaveBeenCalledTimes(1));
    const second = harness.coordinator.submit(provider('pc_work', 'second'), { source: 'command' });
    fence.resolve();

    await expect(first).resolves.toMatchObject({ ok: false, status: 'superseded' });
    await expect(second).resolves.toMatchObject({ ok: true, status: 'applied' });
    expect(harness.applyRuntime.mock.calls.map(([target]) => target.selection.modelId))
      .toEqual(['second']);
    expect(harness.fence).toHaveBeenCalledTimes(1);
    expect(harness.unfence).toHaveBeenCalledTimes(1);
  });

  it('holds the coordinator slot through prompt custody so a newer setting cannot replace the selected model before provider acceptance', async () => {
    const harness = createHarness();
    const providerAccepted = deferred<void>();
    const runWithActiveSelection = vi.fn(async (transferPromptAdmission) => {
      harness.events.push('prompt-custody');
      await transferPromptAdmission({
        abortSignal: new AbortController().signal,
        dispatch: async () => {
          await providerAccepted.promise;
        },
      });
      harness.events.push('prompt-accepted');
    });
    const promptSelection = provider('pc_work', 'prompt-model');
    const laterSetting = provider('pc_work', 'later-setting');

    const prompt = harness.coordinator.submit(
      promptSelection,
      {
        source: 'prompt',
        runWithActiveSelection,
      },
    );
    await vi.waitFor(() =>
      expect(runWithActiveSelection).toHaveBeenCalledTimes(1));

    const setting = harness.coordinator.submit(
      laterSetting,
      { source: 'command' },
    );
    let settingSettled = false;
    void setting.then(() => {
      settingSettled = true;
    });
    await Promise.resolve();

    expect(settingSettled).toBe(false);
    expect(harness.applyRuntime.mock.calls.map(
      ([target]) => target.selection.modelId,
    )).toEqual(['prompt-model']);
    expect(harness.events).toEqual([
      'intent:prompt-model',
      'fence',
      'apply:prompt-model',
      'active:prompt-model',
      'prompt-custody',
      'transfer',
    ]);

    providerAccepted.resolve();
    await expect(prompt).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: promptSelection,
    });
    await expect(setting).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: laterSetting,
    });
    expect(harness.applyRuntime.mock.calls.map(
      ([target]) => target.selection.modelId,
    )).toEqual(['prompt-model', 'later-setting']);
  });

  it('fails a prompt proposal closed when canonical custody transfer is absent', async () => {
    const harness = createHarness();
    const selection = provider('pc_work', 'prompt-without-custody');

    await expect(
      harness.coordinator.submit(selection, { source: 'prompt' }),
    ).resolves.toMatchObject({
      ok: false,
      status: 'owner_unavailable',
      requestedSelection: selection,
      reason: 'canonical_prompt_custody_unavailable',
    });
    expect(harness.authorize).not.toHaveBeenCalled();
    expect(harness.publishIntent).not.toHaveBeenCalled();
    expect(harness.applyRuntime).not.toHaveBeenCalled();
  });

  it('never transfers prompt custody for a structured selection superseded before runtime effect', async () => {
    const harness = createHarness();
    const promptAuthorization =
      deferred<AuthorizedSessionModelTransitionTarget>();
    harness.authorize.mockImplementationOnce(
      async () => await promptAuthorization.promise,
    );
    const runWithActiveSelection = vi.fn(async () => {
      throw new Error('superseded prompt must not dispatch');
    });
    const promptSelection = provider('pc_work', 'stale-prompt');
    const latestSelection = provider('pc_work', 'latest-setting');

    const prompt = harness.coordinator.submit(promptSelection, {
      source: 'prompt',
      runWithActiveSelection,
    });
    await vi.waitFor(() =>
      expect(harness.authorize).toHaveBeenCalledTimes(1));
    const latest = harness.coordinator.submit(
      latestSelection,
      { source: 'command' },
    );
    promptAuthorization.resolve(authorized(promptSelection));

    await expect(prompt).resolves.toMatchObject({
      ok: false,
      status: 'superseded',
    });
    await expect(latest).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: latestSelection,
    });
    expect(runWithActiveSelection).not.toHaveBeenCalled();
    expect(harness.transferPromptAdmission).not.toHaveBeenCalled();
    expect(harness.applyRuntime.mock.calls.map(
      ([target]) => target.selection.modelId,
    )).toEqual(['latest-setting']);
  });

  it('reauthorizes after the async prompt fence and refuses runtime effect when facts changed', async () => {
    const harness = createHarness();
    const next = provider('pc_work', 'next');
    const revalidateBeforeEffect = vi.fn(async () => false);
    harness.authorize.mockResolvedValueOnce({
      ...authorized(next),
      revalidateBeforeEffect,
    });

    await expect(
      harness.coordinator.submit(next, { source: 'command' }),
    ).resolves.toMatchObject({
      ok: false,
      status: 'apply_failed',
      reason: 'provider_authorization_changed_before_effect',
    });

    expect(revalidateBeforeEffect).toHaveBeenCalledTimes(1);
    expect(harness.fence).toHaveBeenCalledTimes(1);
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    expect(harness.unfence).toHaveBeenCalledTimes(1);
  });

  it('keeps the real model and failure when authorization changes after apply but before active publication', async () => {
    const harness = createHarness({ authoritativeRuntimeReadback: true });
    const next = provider('pc_work', 'next');
    const revalidateBeforeEffect = vi.fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    harness.authorize.mockResolvedValueOnce({
      ...authorized(next),
      revalidateBeforeEffect,
    });

    await expect(
      harness.coordinator.submit(next, { source: 'command' }),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: provider('pc_work', 'next'),
      reason: 'provider_authorization_changed_before_publication',
    });

    expect(revalidateBeforeEffect).toHaveBeenCalledTimes(2);
    expect(harness.applyRuntime.mock.calls.map(
      ([target]) => target.selection.modelId,
    )).toEqual(['next']);
    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.unfence).not.toHaveBeenCalled();
    expect(harness.coordinator.readActiveTarget().selection)
      .toEqual(provider('pc_work', 'next'));
  });

  it('keeps the real model and failure when authorization changes during active publication', async () => {
    const harness = createHarness({ authoritativeRuntimeReadback: true });
    const next = provider('pc_work', 'next');
    const publication = deferred<void>();
    let authorizationCurrent = true;
    const revalidateBeforeEffect = vi.fn(async () => authorizationCurrent);
    harness.authorize.mockResolvedValueOnce({
      ...authorized(next),
      revalidateBeforeEffect,
    });
    harness.publishActive.mockImplementationOnce(
      async () => await publication.promise,
    );

    const result = harness.coordinator.submit(next, { source: 'command' });
    await vi.waitFor(() => expect(harness.publishActive).toHaveBeenCalledTimes(1));
    authorizationCurrent = false;
    publication.resolve();

    await expect(result).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: provider('pc_work', 'next'),
      reason: 'provider_authorization_changed_during_publication',
    });
    expect(revalidateBeforeEffect).toHaveBeenCalledTimes(3);
    expect(harness.applyRuntime.mock.calls.map(
      ([target]) => target.selection.modelId,
    )).toEqual(['next']);
    expect(harness.publishActive.mock.calls.map(
      ([target]) => target.selection.modelId,
    )).toEqual(['next']);
    expect(harness.unfence).not.toHaveBeenCalled();
  });





  it('does not reconcile or unfence an unvalidated startup target from runtime readback', async () => {
    let runtimeModelId = 'old';
    let notifyRuntimeModelChange: (currentModelId?: string | null) => void = () => {
      throw new Error('Runtime model subscription was not installed');
    };
    const unvalidatedStartupTarget = {
      ...authorized(provider('pc_work', 'old')),
    };
    Reflect.deleteProperty(
      unvalidatedStartupTarget,
      'revalidateBeforeEffect',
    );
    const harness = createHarness({
      initialTarget: unvalidatedStartupTarget,
      readRuntimeModelId: () => runtimeModelId,
      subscribeRuntimeModelChanges: (handler) => {
        notifyRuntimeModelChange = handler;
        return () => undefined;
      },
    });
    harness.authorize.mockResolvedValueOnce({
      ...authorized(provider('pc_work', 'next')),
      revalidateBeforeEffect: async () => true,
    });
    harness.applyRuntime.mockImplementation(async (target) => {
      runtimeModelId = target.selection.modelId;
      return { status: 'applied' };
    });
    harness.publishActive.mockRejectedValueOnce(new Error('target publication failed'));

    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'next'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
    });
    expect(runtimeModelId).toBe('next');
    expect(harness.publishActive).toHaveBeenCalledTimes(1);

    runtimeModelId = 'old';
    notifyRuntimeModelChange(runtimeModelId);
    await Promise.resolve();
    await Promise.resolve();

    expect(harness.publishActive).toHaveBeenCalledTimes(1);
    expect(harness.unfence).not.toHaveBeenCalled();
    await expect(
      harness.coordinator.submit(
        provider('pc_work', 'another'),
        { source: 'command' },
      ),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
    });
  });

  it('does not apply runtime when the run retires during post-fence authorization revalidation', async () => {
    const harness = createHarness();
    const next = provider('pc_work', 'next');
    const revalidation = deferred<boolean>();
    const revalidateBeforeEffect = vi.fn(async () => await revalidation.promise);
    harness.authorize.mockResolvedValueOnce({
      ...authorized(next),
      revalidateBeforeEffect,
    });

    const result = harness.coordinator.submit(next, { source: 'command' });
    await vi.waitFor(() => expect(revalidateBeforeEffect).toHaveBeenCalledTimes(1));
    harness.retireRun();
    revalidation.resolve(true);

    await expect(result).resolves.toMatchObject({
      ok: false,
      status: 'owner_unavailable',
    });
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it('reauthorizes the same structured ref and restarts when exact binding facts changed', async () => {
    const selection = provider('pc_work', 'old');
    const harness = createHarness({ initial: selection });
    harness.authorize.mockResolvedValueOnce({
      ...authorized(selection, 'restart_session'),
      sessionBindingMetadata: {
        ...providerBindingMetadata(ProviderConnectionIdSchema.parse('pc_work'), 'old'),
        connectionRevision: 2,
        protocol: 'openai-responses',
        bindingSecurityFingerprint: 'security:rotated-endpoint',
      },
      runtimeBindingBasis: runtimeBindingBasis(
        ProviderConnectionIdSchema.parse('pc_work'),
        'https://rotated.example/v1',
      ),
    });

    await expect(
      harness.coordinator.submit(selection, { source: 'metadata' }),
    ).resolves.toMatchObject({
      ok: false,
      status: 'restart_required',
      activeSelection: selection,
      // The same admitted selection needs restart only because its binding changed.
      reason: 'provider_binding_changed',
    });

    expect(harness.applyRuntime).not.toHaveBeenCalled();
  });

  it('publishes the already-active selection to cancel a prior restart-required intent', async () => {
    const active = provider('pc_work', 'old');
    const harness = createHarness({ initial: active });

    await expect(
      harness.coordinator.submit(active, { source: 'command' }),
    ).resolves.toMatchObject({
      ok: true,
      status: 'already_active',
      activeSelection: active,
    });

    expect(harness.publishIntent).toHaveBeenCalledWith(active);
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    expect(harness.fence).not.toHaveBeenCalled();
    expect(harness.publishActive).not.toHaveBeenCalled();
  });

  it('un-arms a pending route through the same intent owner without applying a runtime change', async () => {
    const active = native('old');
    const initialTarget = authorized(active);
    let readActiveTarget = () => initialTarget;
    const authorize = createSessionModelTransitionAuthorizer({ sessionId: 'session', machineId: 'machine',
      agentId: 'claude', agentTargetKey: active.agentTargetKey, nativeModelApplyPolicy: 'live',
      readActiveTarget: () => readActiveTarget() });
    const harness = createHarness({ initialTarget, authorize });
    readActiveTarget = () => harness.coordinator.readActiveTarget();
    await expect(harness.coordinator.submit(provider('pc_other', 'new'), { source: 'command' }))
      .resolves.toMatchObject({ status: 'restart_required' });
    await expect(harness.coordinator.unarm()).resolves.toMatchObject({ ok: true, status: 'already_active', activeSelection: active });
    expect(harness.publishIntent.mock.calls.at(-1)?.[0]).toEqual(active);
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    await harness.coordinator.dispose();
  });

  it('dispatches prompts that carry the exact admitted Account Provider model while the daemon transition service is unavailable', async () => {
    const connectionId = ProviderConnectionIdSchema.parse('pc_work');
    const active = { ...provider(connectionId, 'opened-model'), providerConnectionId: connectionId };
    const ref = { source: 'account_provider_connection', ...active } as const;
    const basis = managedRuntimeBindingBasis(connectionId, ['upstream']);
    const initialTarget = {
      ...authorized(active, 'restart_session'),
      providerBinding: runtimeBinding(connectionId, active.modelId, basis),
      sessionBindingMetadata: {
        ...providerBindingMetadata(connectionId, active.modelId),
        managedPurposeBindings: basis.deployment.purposeBindings,
        runtimeBindingBasis: basis,
      },
      runtimeBindingBasis: basis,
    } satisfies AuthorizedSessionModelTransitionTarget;
    const harness = createHarness({
      initialTarget,
      readModelSelectionIntent: () => ({ v: 2, updatedAt: 1, ref }),
    });
    const authorize = createSessionModelTransitionAuthorizer({
      sessionId: 'session-model-echo', machineId: 'machine-a', agentId: 'claude',
      agentTargetKey: active.agentTargetKey, nativeModelApplyPolicy: 'restart_session',
      readActiveTarget: harness.coordinator.readActiveTarget,
      // The daemon transition endpoint is the boundary that fails on the live managed route.
      authorizeProviderTarget: async () => {
        throw new Error('runner_plugin_services_unavailable');
      },
    });
    harness.authorize.mockImplementation(authorize);
    const dispatched: string[] = [];
    try {
      for (const input of ['first', 'retained']) {
        await expect(harness.coordinator.submit(ref, {
          source: 'prompt',
          runWithActiveSelection: async transfer => {
            await transfer({ abortSignal: new AbortController().signal, dispatch: async () => {
              dispatched.push(input);
            } });
          },
        })).resolves.toMatchObject({ ok: true, status: 'already_active', activeSelection: active });
      }
      expect(dispatched).toEqual(['first', 'retained']);
      await expect(harness.coordinator.submit(ref, { source: 'command' }))
        .resolves.toMatchObject({ ok: false, status: 'unsupported' });
    } finally { await harness.coordinator.dispose(); }
  });

  it('reuses the retained External Provider for each prompt and authorizes an explicit model command', async () => {
    const active = provider('pc_work', 'old');
    const connectionId =
      ProviderConnectionIdSchema.parse('pc_work');
    const basis = runtimeBindingBasis(
      connectionId,
      'https://provider.example/v1',
      'restart_session',
    );
    const initialTarget = {
      ...authorized(active),
      providerBinding: runtimeBinding(connectionId, active.modelId, basis),
      sessionBindingMetadata: {
        ...providerBindingMetadata(connectionId, active.modelId),
        runtimeBindingBasis: basis,
      },
      runtimeBindingBasis: basis,
    } satisfies AuthorizedSessionModelTransitionTarget;
    const ref = active.providerConnectionId === null
      ? { source: 'native' as const, agentTargetKey: active.agentTargetKey, modelId: active.modelId }
      : { source: 'account_provider_connection' as const, ...active, providerConnectionId: active.providerConnectionId };
    const harness = createHarness({
      initialTarget,
      readModelSelectionIntent: () => ({ v: 2, updatedAt: 1, ref }),
    });
    const authorizeProviderTarget = vi.fn(async () => ({
      selection: {
        ...active,
        providerConnectionId: connectionId,
      },
      policy: 'restart_session' as const,
      model: initialTarget.providerBinding!.model,
      sessionBindingMetadata: initialTarget.sessionBindingMetadata!,
      runtimeBindingBasis: basis,
    }));
    const authorize =
      createSessionModelTransitionAuthorizer({
        sessionId: 'session-restart-only',
        machineId: 'machine-a',
        agentId: 'restart-only-agent',
        agentTargetKey: active.agentTargetKey,
        nativeModelApplyPolicy: 'restart_session',
        readActiveTarget: harness.coordinator.readActiveTarget,
        authorizeProviderTarget,
      });
    harness.authorize.mockImplementation(authorize);

    const dispatch = vi.fn(async () => {});
    for (let turn = 1; turn <= 2; turn += 1) {
      await expect(harness.coordinator.submit(ref, {
        source: 'prompt',
        runWithActiveSelection: async transfer => {
          await transfer({ abortSignal: new AbortController().signal, dispatch });
        },
      })).resolves.toMatchObject({ ok: true, status: 'already_active', activeSelection: active });
      expect(dispatch).toHaveBeenCalledTimes(turn);
      expect(authorizeProviderTarget).toHaveBeenCalledTimes(0);
    }

    await expect(
      harness.coordinator.submit(active, { source: 'command' }),
    ).resolves.toMatchObject({
      ok: true,
      status: 'already_active',
      activeSelection: active,
    });

    expect(authorizeProviderTarget).toHaveBeenCalledTimes(1);
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    expect(harness.publishActive).not.toHaveBeenCalled();
  });

  it.each(['confirmed by readback', 'already confirmed', 'publisher withdrawn'] as const)(
    'refreshes restart-only Provider catalog facts without restarting the runtime: %s',
    async (readback) => {
      const connectionId = ProviderConnectionIdSchema.parse('pc_restart_only');
      const selection = { ...provider(connectionId, 'current-model'), providerConnectionId: connectionId };
      const basis = runtimeBindingBasis(connectionId, 'https://provider.example/v1', 'restart_session');
      const metadata = { ...providerBindingMetadata(connectionId, selection.modelId), runtimeBindingBasis: basis };
      const initialTarget = {
        ...authorized(selection, 'restart_session'),
        providerBinding: runtimeBinding(connectionId, selection.modelId, basis),
        sessionBindingMetadata: metadata,
        runtimeBindingBasis: basis,
      } satisfies AuthorizedSessionModelTransitionTarget;
      if (!metadata.model) throw new Error('Expected the launched model facts');
      const refreshedModel = { ...metadata.model, name: 'Updated model name' };
      const refreshedMetadata = { ...metadata, model: refreshedModel };
      let publisherCurrent = true;
      let nativeModelId: string | null = selection.modelId;
      const readRuntimeModelId = vi.fn(() => {
        if (readback === 'publisher withdrawn') {
          publisherCurrent = false;
          return null;
        }
        return nativeModelId;
      });
      const harness = createHarness({
        initialTarget, initialActiveTargetConfirmed: false,
        checkCurrentPublisherAuthority: async () => publisherCurrent,
        readRuntimeModelId,
      });
      const authorize = createSessionModelTransitionAuthorizer({
        sessionId: 'session-restart-only', machineId: 'machine-a', agentId: 'claude',
        agentTargetKey: selection.agentTargetKey, nativeModelApplyPolicy: 'restart_session',
        readActiveTarget: harness.coordinator.readActiveTarget,
        authorizeProviderTarget: async () => ({ selection, policy: 'restart_session', model: refreshedModel,
          sessionBindingMetadata: refreshedMetadata, runtimeBindingBasis: basis }),
      });
      harness.authorize.mockImplementation(authorize);
      // ACP accepts the binding at launch and refuses to apply a binding through configuration updates.
      harness.applyRuntime.mockResolvedValue({ status: 'failed', reason: 'acp_provider_binding_update_unsupported' });
      const reopen = vi.fn(async () => {});
      const dispatch = vi.fn(async () => {});
      try {
        if (readback === 'already confirmed') {
          await harness.coordinator.reconcileRuntimeModel();
          expect(await harness.coordinator.readAppliedTarget()).toMatchObject({ status: 'applied' });
          harness.publishActive.mockClear();
          readRuntimeModelId.mockClear();
          nativeModelId = null;
        }
        const result = await harness.coordinator.submit(selection, {
          source: 'prompt',
          restartRuntime: { required: false, run: reopen },
          runWithActiveSelection: async transfer => { await transfer({ abortSignal: new AbortController().signal, dispatch }); },
        });
        if (readback !== 'publisher withdrawn') {
          expect(result).toMatchObject({ ok: true, activeSelection: selection });
          expect(dispatch).toHaveBeenCalledTimes(1);
          expect(harness.publishActive).toHaveBeenCalledWith(
            expect.objectContaining({ sessionBindingMetadata: refreshedMetadata }),
            readback === 'already confirmed' ? 'retained' : 'runtime_readback',
          );
        } else {
          expect(result).toMatchObject({ ok: false, status: 'owner_unavailable' });
          expect(dispatch).not.toHaveBeenCalled();
          expect(harness.publishActive).not.toHaveBeenCalled();
        }
        if (readback === 'already confirmed') expect(readRuntimeModelId).not.toHaveBeenCalled();
        expect(reopen).not.toHaveBeenCalled();
        expect(harness.applyRuntime).not.toHaveBeenCalled();
      } finally { await harness.coordinator.dispose(); }
    },
  );

  it('preserves each active raw managed basis projection when restart-only reauthorization is canonically equal', async () => {
    const active = provider('pc_managed', 'old');
    const connectionId =
      ProviderConnectionIdSchema.parse('pc_managed');
    const activeTargetBasis = managedRuntimeBindingBasis(
      connectionId,
      ['ä-upstream', 'Z-upstream'],
    );
    const activeMetadataBasis = managedRuntimeBindingBasis(
      connectionId,
      ['Z-upstream', 'ä-upstream'],
    );
    const activeMetadata = {
      ...providerBindingMetadata(connectionId, active.modelId),
      managedPurposeBindings:
        activeMetadataBasis.deployment.purposeBindings,
      runtimeBindingBasis: activeMetadataBasis,
    } satisfies SessionProviderBindingMetadataV1;
    const initialTarget = {
      ...authorized(active),
      providerBinding: runtimeBinding(
        connectionId,
        active.modelId,
        activeMetadataBasis,
      ),
      sessionBindingMetadata: activeMetadata,
      runtimeBindingBasis: activeTargetBasis,
    } satisfies AuthorizedSessionModelTransitionTarget;
    const harness = createHarness({ initialTarget });
    const nextBasis = managedRuntimeBindingBasis(
      connectionId,
      ['Z-upstream', 'ä-upstream'],
    );
    const nextMetadata = {
      ...activeMetadata,
      managedPurposeBindings: nextBasis.deployment.purposeBindings,
      runtimeBindingBasis: nextBasis,
    } satisfies SessionProviderBindingMetadataV1;
    const authorizeProviderTarget = vi.fn(async () => ({
      selection: {
        ...active,
        providerConnectionId: connectionId,
      },
      policy: 'restart_session' as const,
      model: initialTarget.providerBinding!.model,
      sessionBindingMetadata: nextMetadata,
      runtimeBindingBasis: nextBasis,
    }));
    const authorize = createSessionModelTransitionAuthorizer({
      sessionId: 'session-managed-restart-only',
      machineId: 'machine-a',
      agentId: 'restart-only-agent',
      agentTargetKey: active.agentTargetKey,
      nativeModelApplyPolicy: 'restart_session',
      readActiveTarget: harness.coordinator.readActiveTarget,
      authorizeProviderTarget,
    });
    const observedTargets:
      AuthorizedSessionModelTransitionTarget[] = [];
    harness.authorize.mockImplementation(async (selection) => {
      const target = await authorize(selection);
      observedTargets.push(target);
      return target;
    });

    await expect(
      harness.coordinator.submit(active, { source: 'command' }),
    ).resolves.toMatchObject({
      ok: true,
      status: 'already_active',
      activeSelection: active,
    });

    const observedTarget = observedTargets[0];
    if (!observedTarget) {
      throw new Error('Expected the composed authorizer target');
    }
    expect(observedTarget.runtimeBindingBasis).toEqual(
      activeTargetBasis,
    );
    expect(
      observedTarget.sessionBindingMetadata?.runtimeBindingBasis,
    ).toEqual(activeMetadataBasis);
    expect(authorizeProviderTarget).toHaveBeenCalledTimes(1);
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    expect(harness.fence).not.toHaveBeenCalled();
    expect(harness.publishActive).not.toHaveBeenCalled();
  });

  it('preserves active raw managed basis and purpose projections when live reauthorization is canonically equal', async () => {
    const active = provider('pc_managed_live', 'old');
    const connectionId =
      ProviderConnectionIdSchema.parse('pc_managed_live');
    const activeBasis = managedRuntimeBindingBasis(
      connectionId,
      ['ä-upstream', 'Z-upstream'],
      'live',
    );
    const activeMetadata = {
      ...providerBindingMetadata(connectionId, active.modelId),
      managedPurposeBindings:
        activeBasis.deployment.purposeBindings,
      runtimeBindingBasis: activeBasis,
    } satisfies SessionProviderBindingMetadataV1;
    const initialTarget = {
      ...authorized(active),
      providerBinding: runtimeBinding(
        connectionId,
        active.modelId,
        activeBasis,
      ),
      sessionBindingMetadata: activeMetadata,
      runtimeBindingBasis: activeBasis,
    } satisfies AuthorizedSessionModelTransitionTarget;
    const harness = createHarness({ initialTarget });
    const nextBasis = managedRuntimeBindingBasis(
      connectionId,
      ['Z-upstream', 'ä-upstream'],
      'live',
    );
    const nextMetadata = {
      ...activeMetadata,
      managedPurposeBindings:
        nextBasis.deployment.purposeBindings,
      runtimeBindingBasis: nextBasis,
    } satisfies SessionProviderBindingMetadataV1;
    const authorizeProviderTarget = vi.fn(async () => ({
      selection: {
        ...active,
        providerConnectionId: connectionId,
      },
      policy: 'live' as const,
      model: initialTarget.providerBinding!.model,
      sessionBindingMetadata: nextMetadata,
      runtimeBindingBasis: nextBasis,
    }));
    const authorize = createSessionModelTransitionAuthorizer({
      sessionId: 'session-managed-live',
      machineId: 'machine-a',
      agentId: 'live-agent',
      agentTargetKey: active.agentTargetKey,
      nativeModelApplyPolicy: 'live',
      readActiveTarget: harness.coordinator.readActiveTarget,
      authorizeProviderTarget,
    });
    const observedTargets:
      AuthorizedSessionModelTransitionTarget[] = [];
    harness.authorize.mockImplementation(async (selection) => {
      const target = await authorize(selection);
      observedTargets.push(target);
      return target;
    });

    await expect(
      harness.coordinator.submit(active, { source: 'command' }),
    ).resolves.toMatchObject({
      ok: true,
      status: 'already_active',
      activeSelection: active,
    });

    const observedTarget = observedTargets[0];
    if (!observedTarget) {
      throw new Error('Expected the composed live authorizer target');
    }
    expect(observedTarget.runtimeBindingBasis).toEqual(activeBasis);
    expect(
      observedTarget.sessionBindingMetadata?.runtimeBindingBasis,
    ).toEqual(activeBasis);
    expect(
      observedTarget.sessionBindingMetadata?.managedPurposeBindings,
    ).toEqual(activeBasis.deployment.purposeBindings);
    expect(authorizeProviderTarget).toHaveBeenCalledTimes(1);
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    expect(harness.fence).not.toHaveBeenCalled();
    expect(harness.publishActive).not.toHaveBeenCalled();
  });

  it('reapplies refreshed binding facts before publishing the same structured selection', async () => {
    const active = provider('pc_work', 'old');
    const harness = createHarness({ initial: active });
    const refreshedTarget = {
      ...authorized(active),
      providerBinding: {
        ...runtimeBinding(
          ProviderConnectionIdSchema.parse('pc_work'),
          'old',
        ),
        model: {
          id: 'old',
          name: 'Refreshed model',
          contextWindowTokens: 200_000,
        },
      },
      sessionBindingMetadata: {
        ...providerBindingMetadata(
          ProviderConnectionIdSchema.parse('pc_work'),
          'old',
        ),
        model: {
          id: 'old',
          name: 'Refreshed model',
          contextWindowTokens: 200_000,
        },
        bindingSecurityFingerprint: 'security:old:refreshed-capabilities',
      },
    } satisfies AuthorizedSessionModelTransitionTarget;
    harness.authorize.mockResolvedValueOnce(refreshedTarget);

    await expect(
      harness.coordinator.submit(active, { source: 'command' }),
    ).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: active,
    });

    expect(harness.fence).toHaveBeenCalledTimes(1);
    expect(harness.applyRuntime).toHaveBeenCalledExactlyOnceWith(
      refreshedTarget,
    );
    expect(harness.publishActive).toHaveBeenCalledExactlyOnceWith(
      refreshedTarget,
    );
    expect(harness.unfence).toHaveBeenCalledTimes(1);
    expect(harness.coordinator.readActiveTarget()).toBe(refreshedTarget);
  });

  it('does not promote refreshed same-model binding facts from model-id-only readback', async () => {
    const active = provider('pc_work', 'old');
    const harness = createHarness({
      initial: active,
      readRuntimeModelId: () => active.modelId,
    });
    const refreshedTarget = {
      ...authorized(active),
      providerBinding: {
        ...runtimeBinding(
          ProviderConnectionIdSchema.parse('pc_work'),
          'old',
        ),
        model: {
          id: 'old',
          name: 'Refreshed model',
          contextWindowTokens: 200_000,
        },
      },
      sessionBindingMetadata: {
        ...providerBindingMetadata(
          ProviderConnectionIdSchema.parse('pc_work'),
          'old',
        ),
        model: {
          id: 'old',
          name: 'Refreshed model',
          contextWindowTokens: 200_000,
        },
        bindingSecurityFingerprint: 'security:old:refreshed-capabilities',
      },
    } satisfies AuthorizedSessionModelTransitionTarget;
    harness.authorize.mockResolvedValueOnce(refreshedTarget);
    harness.applyRuntime.mockResolvedValueOnce({
      status: 'unproven',
      reason: 'runtime_model_transition_outcome_unproven',
      readbackAfterCompletion: true,
    });

    await expect(
      harness.coordinator.submit(active, { source: 'command' }),
    ).resolves.toMatchObject({
      ok: false,
      status: 'reconciliation_required',
      activeSelection: null,
    });
    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it('does not republish an already-persisted metadata-origin selection', async () => {
    const active = provider('pc_work', 'old');
    const harness = createHarness({ initial: active });

    await expect(
      harness.coordinator.submit(active, { source: 'metadata' }),
    ).resolves.toMatchObject({
      ok: true,
      status: 'already_active',
      activeSelection: active,
    });

    expect(harness.publishIntent).not.toHaveBeenCalled();
    expect(harness.applyRuntime).not.toHaveBeenCalled();
  });

  it('coalesces a command publication echo without superseding the command or applying twice', async () => {
    const harness = createHarness();
    const next = provider('pc_work', 'next');
    let metadataEcho: Promise<unknown> | null = null;
    harness.publishIntent.mockImplementationOnce(async (selection) => {
      metadataEcho = harness.coordinator.submit(selection, { source: 'metadata' });
      return { accepted: true, updatedAt: 10 };
    });

    const command = harness.coordinator.submit(next, { source: 'command' });

    await expect(command).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: next,
    });
    await expect(metadataEcho).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: next,
    });
    expect(harness.publishIntent).toHaveBeenCalledTimes(1);
    expect(harness.applyRuntime).toHaveBeenCalledTimes(1);
  });

  it('keeps a model picked while starting when the first message replays the recorded launch model', async () => {
    const harness = createHarness();
    const launched = harness.coordinator.readActiveTarget().selection;
    const picked = provider('pc_work', 'picked');
    const authorization = deferred<AuthorizedSessionModelTransitionTarget>();
    harness.authorize.mockImplementationOnce(async () => await authorization.promise);

    const pick = harness.coordinator.submit(picked, { source: 'command' });
    await vi.waitFor(() => expect(harness.authorize).toHaveBeenCalledTimes(1));
    const launchReplay = harness.coordinator.submit(launched, { source: 'metadata' });
    authorization.resolve(authorized(picked));

    await expect(pick).resolves.toMatchObject({ ok: true, status: 'applied', activeSelection: picked });
    await launchReplay;
    expect(harness.coordinator.readActiveTarget().selection).toEqual(picked);
    expect(harness.publishIntent.mock.calls.map(([selection]) => selection)).toEqual([picked]);
  });

  it('keeps the latest A proposal after a not-yet-effectful A to B to A sequence', async () => {
    const harness = createHarness();
    const firstAuthorization = deferred<AuthorizedSessionModelTransitionTarget>();
    const firstSelection = provider('pc_work', 'first');
    const secondSelection = provider('pc_work', 'second');
    harness.authorize.mockImplementationOnce(
      async () => await firstAuthorization.promise,
    );

    const first = harness.coordinator.submit(firstSelection, { source: 'command' });
    await vi.waitFor(() => expect(harness.authorize).toHaveBeenCalledTimes(1));
    const second = harness.coordinator.submit(secondSelection, { source: 'command' });
    const latest = harness.coordinator.submit(firstSelection, { source: 'command' });
    firstAuthorization.resolve(authorized(firstSelection));

    await expect(first).resolves.toMatchObject({ ok: false, status: 'superseded' });
    await expect(second).resolves.toMatchObject({ ok: false, status: 'superseded' });
    await expect(latest).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: firstSelection,
    });
    expect(harness.applyRuntime.mock.calls.map(([target]) => target.selection.modelId))
      .toEqual(['first']);
  });

  it('finishes reconciliation for an effected proposal without erasing the latest pending proposal', async () => {
    const harness = createHarness();
    const firstApply = deferred<Readonly<{ status: 'applied' }>>();
    harness.applyRuntime.mockImplementationOnce(async (target) => {
      harness.events.push(`apply:${target.selection.modelId}`);
      return await firstApply.promise;
    });

    const first = harness.coordinator.submit(provider('pc_work', 'first'), { source: 'command' });
    await vi.waitFor(() => expect(harness.fence).toHaveBeenCalledTimes(1));
    const second = harness.coordinator.submit(provider('pc_work', 'second'), { source: 'command' });
    firstApply.resolve({ status: 'applied' });

    await expect(first).resolves.toMatchObject({ ok: true, status: 'applied' });
    await expect(second).resolves.toMatchObject({ ok: true, status: 'applied' });
    expect(harness.applyRuntime.mock.calls.map(([target]) => target.selection.modelId))
      .toEqual(['first', 'second']);
    expect(harness.publishActive.mock.calls.map(([target]) => target.selection.modelId))
      .toEqual(['first', 'second']);
  });

  it('finishes an effected live proposal before classifying the latest proposal as restart-required', async () => {
    const harness = createHarness();
    const firstApply = deferred<Readonly<{ status: 'applied' }>>();
    harness.applyRuntime.mockImplementationOnce(async (target) => {
      harness.events.push(`apply:${target.selection.modelId}`);
      return await firstApply.promise;
    });

    const firstSelection = provider('pc_work', 'first');
    const restartSelection = provider('pc_other', 'restart-next');
    const first = harness.coordinator.submit(
      firstSelection,
      { source: 'command' },
    );
    await vi.waitFor(() => expect(harness.applyRuntime).toHaveBeenCalledTimes(1));
    harness.authorize.mockResolvedValueOnce(
      authorized(restartSelection, 'restart_session'),
    );
    const restart = harness.coordinator.submit(
      restartSelection,
      { source: 'command' },
    );
    firstApply.resolve({ status: 'applied' });

    await expect(first).resolves.toMatchObject({
      ok: true,
      status: 'applied',
      activeSelection: firstSelection,
    });
    await expect(restart).resolves.toMatchObject({
      ok: false,
      status: 'restart_required',
      activeSelection: firstSelection,
      requestedSelection: restartSelection,
    });
    expect(harness.applyRuntime.mock.calls.map(
      ([target]) => target.selection.modelId,
    )).toEqual(['first']);
    expect(harness.publishActive.mock.calls.map(
      ([target]) => target.selection.modelId,
    )).toEqual(['first']);
    expect(harness.publishIntent.mock.calls.map(
      ([selection]) => selection.modelId,
    )).toEqual(['first', 'restart-next']);
    expect(harness.events).toEqual([
      'intent:first',
      'fence',
      'apply:first',
      'active:first',
      'intent:restart-next',
      'unfence',
    ]);
    expect(harness.fence).toHaveBeenCalledTimes(1);
    expect(harness.unfence).toHaveBeenCalledTimes(1);
  });

  it('does not publish or unfence a completion from a retired run', async () => {
    const harness = createHarness();
    const apply = deferred<Readonly<{ status: 'applied' }>>();
    harness.applyRuntime.mockImplementationOnce(async () => await apply.promise);

    const result = harness.coordinator.submit(provider('pc_work', 'next'), { source: 'command' });
    await vi.waitFor(() => expect(harness.fence).toHaveBeenCalledTimes(1));
    harness.retireRun();
    apply.resolve({ status: 'applied' });

    await expect(result).resolves.toMatchObject({ ok: false, status: 'owner_unavailable' });
    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.unfence).not.toHaveBeenCalled();
  });

  it('drains an in-flight active-fact publication before retiring the run owner', async () => {
    const harness = createHarness();
    const publication = deferred<void>();
    harness.publishActive.mockImplementationOnce(async (target) => {
      await publication.promise;
      harness.events.push(`active:${target.selection.modelId}`);
    });

    const result = harness.coordinator.submit(
      provider('pc_work', 'next'),
      { source: 'command' },
    );
    await vi.waitFor(() => expect(harness.publishActive).toHaveBeenCalledTimes(1));

    let retirementSettled = false;
    const retirement = harness.coordinator.dispose().then(() => {
      retirementSettled = true;
    });
    await Promise.resolve();

    expect(retirementSettled).toBe(false);
    await expect(harness.coordinator.submit(
      provider('pc_work', 'after-retirement-started'),
      { source: 'command' },
    )).resolves.toMatchObject({ ok: false, status: 'owner_unavailable' });

    publication.resolve();
    await expect(result).resolves.toMatchObject({ ok: true, status: 'applied' });
    await retirement;
    expect(harness.events).toEqual([
      'intent:next',
      'fence',
      'apply:next',
      'active:next',
      'unfence',
    ]);
  });

  it('cancels and clears a pre-runtime fence during disposal without applying', async () => {
    const harness = createHarness();
    const fence = deferred<void>();
    harness.fence.mockImplementationOnce(async () => await fence.promise);

    const result = harness.coordinator.submit(
      provider('pc_work', 'next'),
      { source: 'command' },
    );
    await vi.waitFor(() => expect(harness.fence).toHaveBeenCalledTimes(1));

    const retirement = harness.coordinator.dispose();
    fence.resolve();

    await expect(result).resolves.toMatchObject({
      ok: false,
      status: 'owner_unavailable',
    });
    await retirement;
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    expect(harness.publishActive).not.toHaveBeenCalled();
    expect(harness.unfence).toHaveBeenCalledTimes(1);
  });

  it('clears a retained pre-runtime fence when retirement removes its pending successor', async () => {
    const harness = createHarness();
    const fence = deferred<void>();
    harness.fence.mockImplementationOnce(async () => await fence.promise);

    const first = harness.coordinator.submit(
      provider('pc_work', 'first'),
      { source: 'command' },
    );
    await vi.waitFor(() => expect(harness.fence).toHaveBeenCalledTimes(1));
    const second = harness.coordinator.submit(
      provider('pc_work', 'second'),
      { source: 'command' },
    );
    const retirementAfterFirst = first.then(async (result) => {
      await harness.coordinator.dispose();
      return result;
    });
    fence.resolve();

    await expect(retirementAfterFirst).resolves.toMatchObject({
      ok: false,
      status: 'superseded',
    });
    await expect(second).resolves.toMatchObject({
      ok: false,
      status: 'owner_unavailable',
    });
    expect(harness.applyRuntime).not.toHaveBeenCalled();
    expect(harness.unfence).toHaveBeenCalledTimes(1);
  });
});
