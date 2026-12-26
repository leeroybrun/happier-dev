import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { logger } from '@/ui/logger';
import { MessageQueue2 } from '@/agent/runtime/modeMessageQueue';
import { classifyPrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { SESSION_TEAM_ACCOUNT_NOT_RESTORED_PREVIEW } from '@/agent/runtime/session/errors/sessionRuntimeIssuePreview';
import { projectRuntimeIssueForServer } from '@/api/session/client/transport/mutations/projectRuntimeIssueForServer';
import type { Metadata } from '@/api/types';
import { createMutableApiSessionClientFixture } from '@/testkit/backends/sessionFixtures';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { MessageBuffer } from '@/ui/ink/messageBuffer';
import { runPermissionModePromptLoop } from './runPermissionModePromptLoop';
import { ProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/handler';
import { ServerBoundPermissionRpcHandlerManager } from '@/agent/permissions/testkit/serverBoundPermissionRpcHandlerManager';
import { resetActiveAccountSettingsSnapshotForTests, setActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { createUnsettledReplaySeedRetirement } from './replaySeed/unsettledReplaySeedRetirement';
import {
  combinePermissionModeQueuedPrompts,
  type PermissionModeQueuedPrompt,
  type PermissionModeQueuedPromptMode,
} from '@/agent/runtime/permissions/queuedPrompt';
import { createRuntimeOverrideSynchronizers } from './createRuntimeOverrideSynchronizers';
import { formatProviderPromptErrorMessage } from './formatProviderPromptErrorMessage';
import {
  createRuntimeTurnFailureAlreadySurfacedError,
  type RuntimeTurnOperations,
} from '@happier-dev/agent-session-host/runtimeTurnOperations';
import type { StructuredInputComposerReferenceResolver } from '@/agent/runtime/turns/resolveStructuredInputProviderContext';
import { createDeferred } from '@/testkit/async/deferred';
import { createSessionProviderInputConsumer } from '@/agent/runtime/session/input/sessionProviderInputConsumer';
import { applyAcpConfigOptionIntentSessionMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import { projectSessionModelTransitionRequestedSelectionV1 } from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import {
  MENTION_KIND_V1,
  ProviderConnectionIdSchema,
  accountSettingsParse,
  buildComposerReferenceMentionPayloadV1,
  buildMentionRefForKindV1,
} from '@happier-dev/protocol';

type PromptLoopMetadata = Metadata & {
  replaySeedV1?: any;
  forkV1?: any;
};

function createPromptLoopSession() {
  return createMutableApiSessionClientFixture<PromptLoopMetadata>({
    overrides: {
      async enqueueAgentMessageCommitted() {
        return { persisted: true, delivered: false };
      },
    },
  });
}

function createPromptLoopMetadata(overrides: Partial<PromptLoopMetadata> = {}): PromptLoopMetadata {
  return {
    ...createTestMetadata(overrides as Partial<Metadata>),
    ...overrides,
  };
}

function createModeQueue() {
  return new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(
    (mode) => JSON.stringify(mode),
    {
      batcher: (messages) => combinePermissionModeQueuedPrompts(messages),
    },
  );
}

function createRuntime() {
  const operations = {
    beginTurnLifecycle: vi.fn(),
    sendTurnPrompt: vi.fn<RuntimeTurnOperations['sendTurnPrompt']>(async () => {}),
    steerInFlightTurn: vi.fn(async () => {}),
    waitForTurnCompletion: vi.fn(async () => {}),
    subscribeRuntimeEvents: vi.fn<RuntimeTurnOperations['subscribeRuntimeEvents']>(() => () => {}),
    respondToPermission: vi.fn<NonNullable<RuntimeTurnOperations['respondToPermission']>>(async () => ({ delivered: true })),
    cancelTurn: vi.fn(async () => {}),
    readSessionIdentity: vi.fn(() => ({ sessionId: 'resume-from-runtime' })),
    updateSessionRuntimeConfig: vi.fn<RuntimeTurnOperations['updateSessionRuntimeConfig']>(async () => {}),
    resetOrDisposeRuntime: vi.fn(async () => {}),
    compactContext: undefined as undefined | ((command: string) => Promise<void>),
    shouldResumeAfterPermissionModeChange: vi.fn(() => true),
  };
  return operations;
}

function localIdentityMeta(localId: string) {
  return { localId, localIds: [localId] };
}

function createProviderAcceptanceHarness() {
  const effects = new Map<string, () => void>();
  return {
    registerProviderAcceptedEffect(localId: string, onAccepted: (() => void) | null) {
      if (onAccepted) effects.set(localId, onAccepted);
      else effects.delete(localId);
    },
    accept(localId: string) {
      effects.get(localId)?.();
    },
  };
}

describe('runPermissionModePromptLoop', () => {
  it.each(['native automatic', 'current model B', 'override model B', 'permission bypass'])('rejects restricted %s input but admits an unrestricted input in the same session', async (scenario) => {
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }));
    const queue = createModeQueue();
    const runtime = createRuntime();
    const modelA = { agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'A' };
    const modelB = { ...modelA, modelId: 'B' };
    const active = scenario === 'native automatic' ? undefined : scenario === 'current model B' ? modelB : modelA;
    queue.pushIsolate({ text: 'restricted', localId: 'restricted' }, {
      permissionMode: scenario === 'permission bypass' ? 'bypassPermissions' : 'default',
      ...(scenario === 'override model B' ? { modelSelection: modelB } : {}),
      callerInputConstraints: { models: [modelA], permissionModes: ['default'] },
    });
    queue.pushIsolate({ text: 'unrestricted', localId: 'unrestricted' }, { permissionMode: 'default' });
    let ready = 0;
    const published = vi.spyOn(session, 'enqueueAgentMessageCommitted');
    const observed = vi.spyOn(session, 'observeProviderInputSettlement');
    const providerAcceptance = createProviderAcceptanceHarness();
    await runPermissionModePromptLoop({
      providerName: 'Test', agentMessageType: 'codex', explicitPermissionMode: undefined,
      session, messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as never,
      runtime: runtime as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      ...(active ? { readActiveModelSelection: () => active } : {}),
      createOverrideSynchronizer: (isStarted) => createRuntimeOverrideSynchronizers({
        agentTargetKey: modelA.agentTargetKey, session, isStarted,
        // These setters are the provider/process boundary; synchronizer logic stays real.
        runtime: { setSessionMode: async () => {}, setSessionModelSelection: async () => {}, setSessionConfigOption: async () => {} },
      }),
      messageBuffer: new MessageBuffer(), shouldExit: () => ready === 2,
      getAbortSignal: () => new AbortController().signal, keepAlive: () => {}, setThinking: () => {},
      sendReady: () => { ready += 1; }, currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {}, setCurrentPermissionModeUpdatedAt: () => {},
      registerProviderAcceptedEffect: providerAcceptance.registerProviderAcceptedEffect,
      formatPromptErrorMessage: String,
    });
    expect(runtime.sendTurnPrompt.mock.calls.map(([prompt]) => prompt)).toEqual(['unrestricted']);
    expect(observed).toHaveBeenCalledWith(expect.objectContaining({
      localId: 'restricted', kind: 'rejected_before_effect',
      reason: scenario === 'permission bypass' ? 'permission_mode_not_granted' : 'model_not_granted',
      diagnostic: expect.objectContaining({ code: scenario === 'permission bypass' ? 'permission_mode_not_granted' : 'model_not_granted' }),
    }));
    // The sender reads a sentence, not the code.
    const refusals = published.mock.calls.map(call => JSON.stringify(call));
    expect(refusals.some(text => text.includes('Message not sent.'))).toBe(true);
    expect(refusals.join()).not.toMatch(/(model|permission_mode)_not_granted/u);
    expect(runtime.updateSessionRuntimeConfig).not.toHaveBeenCalledWith(expect.objectContaining({ permissionMode: 'bypassPermissions' }));
  });

  it('reopens the Team binding for fresh input after a refused Turn completes', async () => {
    const session = createPromptLoopSession();
    const runtime = createRuntime();
    const queue = createModeQueue();
    queue.pushIsolate({ text: 'withdrawn', localId: 'old-input' }, { permissionMode: 'default' });
    runtime.waitForTurnCompletion.mockRejectedValueOnce(Object.assign(new Error('Team binding refused'), {
      failureCause: {
        code: 'session_team_credential_binding_rejected', phase: 'turn_start',
        failureReason: 'permission_denied', providerErrorCode: 'access_removed',
      },
    }));
    let renewed = false;
    const sends: { prompt: string; renewed: boolean }[] = [];
    runtime.resetOrDisposeRuntime.mockImplementation(async () => { renewed = true; });
    runtime.sendTurnPrompt.mockImplementation(async prompt => { sends.push({ prompt, renewed }); });
    let ready = 0;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider', agentMessageType: 'claude', explicitPermissionMode: undefined,
      session, runtime: runtime as RuntimeTurnOperations, messageQueue: queue,
      permissionHandler: { setPermissionMode() {}, reset() {} },
      createOverrideSynchronizer: () => ({ syncFromMetadata() {}, async flushPendingAfterStart() {} }),
      messageBuffer: new MessageBuffer(), shouldExit: () => ready === 2,
      getAbortSignal: () => new AbortController().signal, keepAlive() {}, setThinking() {},
      sendReady() {
        ready += 1;
        if (ready === 1) queue.pushIsolate({ text: 'fresh after regrant', localId: 'fresh-input' }, { permissionMode: 'default' });
      },
      currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode() {}, setCurrentPermissionModeUpdatedAt() {},
      registerProviderAcceptedEffect() {}, formatPromptErrorMessage: String,
    });
    expect(sends).toEqual([
      { prompt: 'withdrawn', renewed: false }, { prompt: 'fresh after regrant', renewed: true },
    ]);
  });

  it('applies replay seed exactly once to the first real user prompt', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata({
        permissionMode: 'default',
        permissionModeUpdatedAt: 0,
      }),
      replaySeedV1: {
        v: 1,
        seedText: 'SEED',
        sourceSessionId: 'parent',
        sourceCutoffSeqInclusive: 3,
        createdAtMs: 123,
      },
    });
    const queue = createModeQueue();
    const runtime = createRuntime();
    const providerAcceptance = createProviderAcceptanceHarness();
    runtime.sendTurnPrompt.mockImplementation(async (_prompt, meta) => {
      if (meta?.localId) providerAcceptance.accept(meta.localId);
    });
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    let readyCount = 0;
    const readySpy = vi.fn(() => {
      readyCount += 1;
      if (readyCount === 1) {
        queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default' });
        return;
      }
      shouldExit = true;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: providerAcceptance.registerProviderAcceptedEffect,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(1, 'SEED\n\nhello', localIdentityMeta('local-1'));
    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(2, 'second', localIdentityMeta('local-2'));

    const finalMetadata = session.__getMetadata();
    expect(finalMetadata?.replaySeedV1?.appliedToLocalId).toBe('local-1');
    expect(finalMetadata?.replaySeedV1?.seedText).toBe('');
  });

  it.each([
    {
      title: 'retires the replay seed on confirmed delivery even when the turn then fails',
      failFirstSendBeforeAcceptance: false,
      expectedSecondPrompt: 'second',
      expectedSeedTextAfter: '',
    },
    {
      title: 'keeps the replay seed live when the first prompt never reached the provider',
      failFirstSendBeforeAcceptance: true,
      expectedSecondPrompt: 'SEED\n\nsecond',
      expectedSeedTextAfter: 'SEED',
    },
  ])('$title', async ({ failFirstSendBeforeAcceptance, expectedSecondPrompt, expectedSeedTextAfter }) => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata({
        permissionMode: 'default',
        permissionModeUpdatedAt: 0,
      }),
      replaySeedV1: {
        v: 1,
        seedText: 'SEED',
        sourceSessionId: 'parent',
        sourceCutoffSeqInclusive: 3,
        createdAtMs: 123,
      },
    });
    const queue = createModeQueue();
    const runtime = createRuntime();
    const providerAcceptance = createProviderAcceptanceHarness();
    let sendCount = 0;
    const seedTextAtEachSend: unknown[] = [];
    runtime.sendTurnPrompt = vi.fn<RuntimeTurnOperations['sendTurnPrompt']>(async () => {
      sendCount += 1;
      seedTextAtEachSend.push(session.__getMetadata()?.replaySeedV1?.seedText);
      // A prompt the provider never took custody of keeps its seed; anything the
      // provider accepted has already delivered it.
      if (sendCount === 1 && failFirstSendBeforeAcceptance) {
        throw new Error('provider rejected the prompt before acceptance');
      }
      providerAcceptance.accept(sendCount === 1 ? 'local-1' : 'local-2');
    });
    // The provider accepted the prompt and the turn then died — the shape of the
    // observed incident. A genuinely abort-like failure tears the loop down (see the
    // abort case below), so the surviving-loop observable uses a plain turn failure.
    runtime.waitForTurnCompletion = vi.fn(async () => {
      if (sendCount === 1 && !failFirstSendBeforeAcceptance) {
        throw new Error('provider turn died after acceptance');
      }
    });
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    let readyCount = 0;

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        readyCount += 1;
        if (readyCount === 1) {
          queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default' });
          return;
        }
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: providerAcceptance.registerProviderAcceptedEffect,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(1, 'SEED\n\nhello', localIdentityMeta('local-1'));
    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(2, expectedSecondPrompt, localIdentityMeta('local-2'));
    expect(seedTextAtEachSend[1]).toBe(expectedSeedTextAfter);
  });

  it('has already retired the replay seed when a user abort tears the loop down', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata({
        permissionMode: 'default',
        permissionModeUpdatedAt: 0,
      }),
      replaySeedV1: {
        v: 1,
        seedText: 'SEED',
        sourceSessionId: 'parent',
        sourceCutoffSeqInclusive: 3,
        createdAtMs: 123,
      },
    });
    const queue = createModeQueue();
    const runtime = createRuntime();
    const providerAcceptance = createProviderAcceptanceHarness();
    runtime.sendTurnPrompt.mockImplementation(async (_prompt, meta) => {
      if (meta?.localId) providerAcceptance.accept(meta.localId);
    });
    runtime.waitForTurnCompletion = vi.fn(async () => {
      throw new DOMException('Cancelled by user', 'AbortError');
    });

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default' });

    await expect(runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => false,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {},
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: providerAcceptance.registerProviderAcceptedEffect,
    })).rejects.toThrow('Cancelled by user');

    expect(runtime.sendTurnPrompt).toHaveBeenCalledExactlyOnceWith('SEED\n\nhello', localIdentityMeta('local-1'));
    // Retirement is scoped to the exact provider-acceptance witness emitted before
    // turn completion failed, so the abort cannot leave the seed live for the next prompt.
    expect(session.__getMetadata()?.replaySeedV1?.appliedToLocalId).toBe('local-1');
    expect(session.__getMetadata()?.replaySeedV1?.seedText).toBe('');
  });

  // A runtime whose send stays pending for the whole turn (the ACP seam awaits the
  // provider's response after acceptance) surfaces a user abort as a rejected send. The
  // provider already has the seed in its context, so the abort must not leave the seed
  // live — that is exactly how one session received the same seed twice.
  it.each([
    {
      title: 'retires the replay seed when a turn-spanning send confirms acceptance and is then aborted',
      confirmAcceptanceBeforeAbort: true,
      expectedSecondPrompt: 'second',
      expectedSeedTextAtSecondSend: '',
    },
    {
      title: 'keeps the replay seed live when a turn-spanning send is aborted without confirming acceptance',
      confirmAcceptanceBeforeAbort: false,
      expectedSecondPrompt: 'SEED\n\nsecond',
      expectedSeedTextAtSecondSend: 'SEED',
    },
  ])('$title', async ({ confirmAcceptanceBeforeAbort, expectedSecondPrompt, expectedSeedTextAtSecondSend }) => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata({
        permissionMode: 'default',
        permissionModeUpdatedAt: 0,
      }),
      replaySeedV1: {
        v: 1,
        seedText: 'SEED',
        sourceSessionId: 'parent',
        sourceCutoffSeqInclusive: 3,
        createdAtMs: 123,
      },
    });
    const queue = createModeQueue();
    const runtime = createRuntime();
    const sentTexts: string[] = [];
    const seedTextAtEachSend: unknown[] = [];
    const acceptanceByLocalId = new Map<string, () => void>();
    runtime.sendTurnPrompt = vi.fn(async (text: string) => {
      sentTexts.push(text);
      seedTextAtEachSend.push(session.__getMetadata()?.replaySeedV1?.seedText);
      if (sentTexts.length > 1) return;
      if (confirmAcceptanceBeforeAbort) {
        acceptanceByLocalId.get('local-1')?.();
      }
      // The send only settles when the turn does, so the abort arrives here rather than
      // through waitForTurnCompletion.
      throw new DOMException('Cancelled by user', 'AbortError');
    });

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    let readyCount = 0;

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        readyCount += 1;
        if (readyCount === 1) {
          queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default' });
          return;
        }
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      registerProviderAcceptedEffect: (localId, onAccepted) => {
        if (onAccepted) acceptanceByLocalId.set(localId, onAccepted);
        else acceptanceByLocalId.delete(localId);
      },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
    });

    expect(sentTexts[0]).toBe('SEED\n\nhello');
    expect(sentTexts[1]).toBe(expectedSecondPrompt);
    expect(seedTextAtEachSend[1]).toBe(expectedSeedTextAtSecondSend);
  });

  it('keeps the replay seed live when the runtime returns before exact provider acceptance', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata({
        permissionMode: 'default',
        permissionModeUpdatedAt: 0,
      }),
      replaySeedV1: {
        v: 1,
        seedText: 'SEED',
        sourceSessionId: 'parent',
        sourceCutoffSeqInclusive: 3,
        createdAtMs: 123,
      },
    });
    const queue = createModeQueue();
    const runtime = createRuntime();
    const sentTexts: string[] = [];
    const acceptanceByLocalId = new Map<string, () => void>();
    runtime.sendTurnPrompt = vi.fn(async (text: string) => {
      sentTexts.push(text);
      // Native terminal custody can return before the provider decides whether it
      // accepted the injected input. Absence of the exact callback is intentionally
      // ambiguous and must keep the seed available for a later accepted prompt.
    });

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    let readyCount = 0;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        readyCount += 1;
        if (readyCount === 1) {
          queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default' });
          return;
        }
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      registerProviderAcceptedEffect: (localId, onAccepted) => {
        if (onAccepted) acceptanceByLocalId.set(localId, onAccepted);
        else acceptanceByLocalId.delete(localId);
      },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
    });

    expect(sentTexts).toEqual(['SEED\n\nhello', 'SEED\n\nsecond']);
    expect(session.__getMetadata()?.replaySeedV1?.seedText).toBe('SEED');
  });

  it('releases the durable replay-seed association when prompt preparation fails before dispatch', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }),
      replaySeedV1: {
        v: 1,
        seedText: 'SEED',
        sourceSessionId: 'parent',
        sourceCutoffSeqInclusive: 3,
        createdAtMs: 123,
      },
    });
    Object.assign(session, {
      readDurableProviderInputAcceptanceV1: async () => 'not_accepted' as const,
    });
    const queue = createModeQueue();
    const runtime = createRuntime();
    queue.push({ text: 'hello', localId: 'local-preparation-failure' }, { permissionMode: 'default' });
    let shouldExit = false;

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      resolveAgentCompositionBeforeDispatch: async () => {
        throw new Error('composition unavailable before provider dispatch');
      },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).not.toHaveBeenCalled();
    expect(session.__getMetadata()?.replaySeedV1).toMatchObject({
      seedText: 'SEED',
    });
    expect(session.__getMetadata()?.replaySeedV1?.dispatchedToLocalId).toBeUndefined();
  });

  it('blocks the next queued prompt while an accepted seed retirement keeps failing, then dispatches it without the seed', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata({
        permissionMode: 'default',
        permissionModeUpdatedAt: 0,
      }),
      replaySeedV1: {
        v: 1,
        seedText: 'SEED',
        sourceSessionId: 'parent',
        sourceCutoffSeqInclusive: 3,
        createdAtMs: 123,
      },
    });
    // The provider accepted prompt #1, but retiring its seed fails on acceptance and again at
    // each admission boundary while the write is down. Only after the write recovers — proven
    // by the next queued prompt's own admission event — may the retained prompt #2 dispatch.
    let retirementWriteFailures = 3;
    let retirementWriteAttempts = 0;
    session.updateMetadata = ((updater: (current: PromptLoopMetadata | null) => PromptLoopMetadata | null) => {
      retirementWriteAttempts += 1;
      if (retirementWriteFailures > 0) {
        retirementWriteFailures -= 1;
        throw new Error('metadata unavailable');
      }
      session.__setMetadata(updater(session.__getMetadata()));
    }) as typeof session.updateMetadata;
    // Isolate the queue-growth wake: this Session never signals a metadata wake, so the only
    // recovery path exercised here is a new input arriving at the admission boundary.
    session.waitForMetadataUpdate = (async () =>
      await new Promise<boolean>(() => {})) as typeof session.waitForMetadataUpdate;

    const queue = createModeQueue();
    const runtime = createRuntime();
    const acceptanceByLocalId = new Map<string, () => void>();
    runtime.sendTurnPrompt = vi.fn<RuntimeTurnOperations['sendTurnPrompt']>(async (_prompt, meta) => {
      const localId = meta?.localId ?? null;
      if (localId) acceptanceByLocalId.get(localId)?.();
    });
    const registerProviderAcceptedEffect = vi.fn((localId: string, onAccepted: (() => void) | null) => {
      if (onAccepted) acceptanceByLocalId.set(localId, onAccepted);
      else acceptanceByLocalId.delete(localId);
    });

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default' });

    const waitFor = async (predicate: () => boolean, message: string): Promise<void> => {
      for (let i = 0; i < 500 && !predicate(); i += 1) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      expect(predicate(), message).toBe(true);
    };

    let shouldExit = false;
    let readyCount = 0;
    const runPromise = runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        readyCount += 1;
        if (readyCount === 1) {
          queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default' });
          return;
        }
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      registerProviderAcceptedEffect,
      replaySeedRetirement: createUnsettledReplaySeedRetirement(),
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
    });

    // Prompt #1 was accepted and its retirement failed once; the loop retried the same
    // settler once at the admission boundary and then parked WITHOUT consuming the queued
    // prompt: one metadata attempt per wake, input custody left in the queue.
    await waitFor(
      () => runtime.sendTurnPrompt.mock.calls.length === 1 && retirementWriteAttempts >= 2,
      'expected prompt #1 accepted, its retirement and the admission-boundary retry to have failed, and the loop to be parked',
    );
    expect(runtime.sendTurnPrompt).toHaveBeenCalledTimes(1);
    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('SEED\n\nhello', localIdentityMeta('local-1'));
    expect(session.__getMetadata()?.replaySeedV1?.seedText).toBe('SEED');
    // No consumption-driven retries beyond the acceptance settlement and the single boundary
    // retry, and the queued prompt is still in the queue, not buffered in loop state.
    expect(retirementWriteAttempts).toBe(2);
    expect(queue.size()).toBe(1);

    // Recovery is triggered by the next queued prompt itself — the natural admission event.
    // Its arrival wakes the park, the retirement retry now succeeds, and only the then
    // retired seed lets the still-queued prompt #2 dispatch first — carrying plain user text.
    retirementWriteFailures = 0;
    queue.push({ text: 'third', localId: 'local-3' }, { permissionMode: 'default' });
    await waitFor(
      () => runtime.sendTurnPrompt.mock.calls.length === 2,
      'expected the parked prompt #2 to dispatch once the retirement retry succeeded at the queue-growth wake',
    );
    await runPromise;

    // The incumbent queue batches same-mode prompts. The retained prompt remains first and the
    // later wake-up prompt follows it in the one canonical batch; both identities are preserved.
    expect(runtime.sendTurnPrompt).toHaveBeenCalledTimes(2);
    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(2, 'second\nthird', {
      localId: 'local-2',
      localIds: ['local-2', 'local-3'],
    });
    expect(retirementWriteAttempts).toBeGreaterThanOrEqual(3);
    const finalMetadata = session.__getMetadata();
    expect(finalMetadata?.replaySeedV1?.seedText).toBe('');
    expect(finalMetadata?.replaySeedV1?.appliedToLocalId).toBe('local-1');
  });

  it('retries a failed retirement on the metadata wake and dispatches the already-queued prompt', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata({
        permissionMode: 'default',
        permissionModeUpdatedAt: 0,
      }),
      replaySeedV1: {
        v: 1,
        seedText: 'SEED',
        sourceSessionId: 'parent',
        sourceCutoffSeqInclusive: 3,
        createdAtMs: 123,
      },
    });
    // Retirement fails on acceptance and again at the admission boundary, leaving prompt #2
    // already queued behind the block. Nothing more will ever be queued, so the queue-growth
    // wake alone can never recover: the incumbent metadata/reconnect wake has to.
    let retirementWriteFailures = 2;
    let retirementWriteAttempts = 0;
    session.updateMetadata = ((updater: (current: PromptLoopMetadata | null) => PromptLoopMetadata | null) => {
      retirementWriteAttempts += 1;
      if (retirementWriteFailures > 0) {
        retirementWriteFailures -= 1;
        throw new Error('metadata unavailable');
      }
      session.__setMetadata(updater(session.__getMetadata()));
    }) as typeof session.updateMetadata;

    let metadataWake: (() => void) | null = null;
    session.waitForMetadataUpdate = (async () =>
      await new Promise<boolean>((resolve) => {
        metadataWake = () => resolve(true);
      })) as typeof session.waitForMetadataUpdate;

    const queue = createModeQueue();
    const runtime = createRuntime();
    const acceptanceByLocalId = new Map<string, () => void>();
    runtime.sendTurnPrompt = vi.fn<RuntimeTurnOperations['sendTurnPrompt']>(async (_prompt, meta) => {
      const localId = meta?.localId ?? null;
      if (localId) acceptanceByLocalId.get(localId)?.();
    });

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default' });

    const waitFor = async (predicate: () => boolean, message: string): Promise<void> => {
      for (let i = 0; i < 500 && !predicate(); i += 1) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      expect(predicate(), message).toBe(true);
    };

    let shouldExit = false;
    let readyCount = 0;
    const runPromise = runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        readyCount += 1;
        if (readyCount === 1) {
          queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default' });
          return;
        }
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      registerProviderAcceptedEffect: (localId, onAccepted) => {
        if (onAccepted) acceptanceByLocalId.set(localId, onAccepted);
        else acceptanceByLocalId.delete(localId);
      },
      replaySeedRetirement: createUnsettledReplaySeedRetirement(),
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
    });

    await waitFor(
      () => runtime.sendTurnPrompt.mock.calls.length === 1 && metadataWake !== null,
      'expected the loop to park on the unsettled retirement and arm the metadata wake',
    );
    expect(retirementWriteAttempts).toBe(2);
    expect(queue.size()).toBe(1);

    // The metadata/reconnect wake grants exactly one further retry, which now succeeds, and the
    // prompt already sitting in the queue dispatches without a third prompt ever arriving.
    metadataWake!();
    await waitFor(
      () => runtime.sendTurnPrompt.mock.calls.length === 2,
      'expected the queued prompt to dispatch after the metadata wake retried the retirement',
    );
    await runPromise;

    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(2, 'second', localIdentityMeta('local-2'));
    const finalMetadata = session.__getMetadata();
    expect(finalMetadata?.replaySeedV1?.seedText).toBe('');
    expect(finalMetadata?.replaySeedV1?.appliedToLocalId).toBe('local-1');
  });

  it('keeps blocked admission parked and exits cleanly when shutdown aborts while a retirement keeps failing', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata({
        permissionMode: 'default',
        permissionModeUpdatedAt: 0,
      }),
      replaySeedV1: {
        v: 1,
        seedText: 'SEED',
        sourceSessionId: 'parent',
        sourceCutoffSeqInclusive: 3,
        createdAtMs: 123,
      },
    });
    let retirementWriteFailures = 3;
    let retirementWriteAttempts = 0;
    session.updateMetadata = ((updater: (current: PromptLoopMetadata | null) => PromptLoopMetadata | null) => {
      retirementWriteAttempts += 1;
      if (retirementWriteFailures > 0) {
        retirementWriteFailures -= 1;
        throw new Error('metadata unavailable');
      }
      session.__setMetadata(updater(session.__getMetadata()));
    }) as typeof session.updateMetadata;
    // No metadata wake fires here: shutdown, not recovery, is the transition under test.
    session.waitForMetadataUpdate = (async () =>
      await new Promise<boolean>(() => {})) as typeof session.waitForMetadataUpdate;

    const queue = createModeQueue();
    const runtime = createRuntime();
    const acceptanceByLocalId = new Map<string, () => void>();
    runtime.sendTurnPrompt = vi.fn<RuntimeTurnOperations['sendTurnPrompt']>(async (_prompt, meta) => {
      const localId = meta?.localId ?? null;
      if (localId) acceptanceByLocalId.get(localId)?.();
    });
    const registerProviderAcceptedEffect = vi.fn((localId: string, onAccepted: (() => void) | null) => {
      if (onAccepted) acceptanceByLocalId.set(localId, onAccepted);
      else acceptanceByLocalId.delete(localId);
    });

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default' });

    const waitFor = async (predicate: () => boolean, message: string): Promise<void> => {
      for (let i = 0; i < 500 && !predicate(); i += 1) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      expect(predicate(), message).toBe(true);
    };

    const abortController = new AbortController();
    let shouldExit = false;
    let readyCount = 0;
    const runPromise = runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => abortController.signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        readyCount += 1;
        if (readyCount === 1) {
          queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default' });
          return;
        }
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      registerProviderAcceptedEffect,
      replaySeedRetirement: createUnsettledReplaySeedRetirement(),
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
    });

    await waitFor(
      () => runtime.sendTurnPrompt.mock.calls.length === 1 && retirementWriteAttempts >= 2,
      'expected the loop to be parked on the unsettled retirement before shutdown',
    );
    // The park consumed nothing: one metadata attempt per wake (acceptance settlement plus
    // the single admission-boundary retry), and the queued prompt is still in the queue.
    expect(retirementWriteAttempts).toBe(2);
    expect(queue.size()).toBe(1);

    // Shutdown aborts the park; the retained prompt must not dispatch on the way out.
    shouldExit = true;
    abortController.abort();
    await runPromise;

    expect(runtime.sendTurnPrompt).toHaveBeenCalledTimes(1);
    expect(retirementWriteAttempts).toBe(2);
    // Shutdown custody: the park consumed nothing, so the queued prompt stays in the queue —
    // the single custody holder — instead of being buffered in loop state and dropped.
    expect(queue.size()).toBe(1);
    expect(session.__getMetadata()?.replaySeedV1?.seedText).toBe('SEED');
  });

  // OWNERSHIP PIN. Provider ACCEPTANCE is normalized once by the host and correlated to the
  // replay effect by Pending localId; the runtime keeps only its ordinary send contract.
  it('drains host acceptance arriving during turn completion before reading the next prompt', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata({
        permissionMode: 'default',
        permissionModeUpdatedAt: 0,
      }),
      replaySeedV1: {
        v: 1,
        seedText: 'SEED',
        sourceSessionId: 'parent',
        sourceCutoffSeqInclusive: 3,
        createdAtMs: 123,
      },
    });
    const queue = createModeQueue();
    const runtime = createRuntime();
    const sentTexts: string[] = [];
    const seedTextAtEachSend: unknown[] = [];
    const acceptanceByLocalId = new Map<string, () => void>();
    runtime.sendTurnPrompt = vi.fn(async (text: string) => {
      sentTexts.push(text);
      seedTextAtEachSend.push(session.__getMetadata()?.replaySeedV1?.seedText);
    });
    runtime.waitForTurnCompletion = vi.fn(async () => {
      if (sentTexts.length === 1) acceptanceByLocalId.get('local-1')?.();
    });

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    let readyCount = 0;

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        readyCount += 1;
        if (readyCount === 1) {
          queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default' });
          return;
        }
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      registerProviderAcceptedEffect: (localId, onAccepted) => {
        if (onAccepted) acceptanceByLocalId.set(localId, onAccepted);
        else acceptanceByLocalId.delete(localId);
      },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
    });

    expect(sentTexts[0]).toBe('SEED\n\nhello');
    expect(sentTexts[1]).toBe('second');
    expect(seedTextAtEachSend[1]).toBe('');
  });

  it('replays already-resolved provider prompts literally with their transcript anchor and without echo or command parsing', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata({
        permissionMode: 'default',
        permissionModeUpdatedAt: 0,
      }),
      replaySeedV1: {
        v: 1,
        seedText: 'SEED',
        sourceSessionId: 'parent',
        sourceCutoffSeqInclusive: 3,
        createdAtMs: 123,
      },
    });
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push(
      { text: 'RESOLVED\n\n/clear', localId: null, userMessageSeq: 77 },
      { permissionMode: 'default', suppressUserEcho: true, providerPromptAlreadyResolved: true },
    );

    let shouldExit = false;
    const readySpy = vi.fn(() => {
      shouldExit = true;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.resetOrDisposeRuntime).not.toHaveBeenCalled();
    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('RESOLVED\n\n/clear', {
      userMessageSeq: 77,
      userMessageSeqs: [77],
    });
    expect(messageBuffer.getMessages().some((message) => message.type === 'user')).toBe(false);
    expect(session.__getMetadata()?.replaySeedV1?.seedText).toBe('SEED');
  });

  it('starts runtime, sends prompt, and emits ready', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    const readySpy = vi.fn(() => {
      shouldExit = true;
    });
    const syncFromMetadata = vi.fn();
    const flushPendingAfterStart = vi.fn(async () => {});
    const onAfterLoopBoundary = vi.fn(async () => {});

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata, flushPendingAfterStart }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      onAfterLoopBoundary,
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('hello', localIdentityMeta('local-1'));
    expect(readySpy).toHaveBeenCalledTimes(1);
    expect(flushPendingAfterStart).toHaveBeenCalled();
    expect(syncFromMetadata).toHaveBeenCalled();
    expect(permissionHandler.setPermissionMode).toHaveBeenCalled();
    expect(onAfterLoopBoundary).toHaveBeenCalledWith({ reason: 'turn_completed' });
  });

  it('surfaces a non-abort turn-completion failure and keeps looping instead of escaping fatally', async () => {
    // A classified terminal runtime issue (e.g. Claude unified injection/acceptance failure)
    // thrown from waitForTurnCompletion must NOT propagate out of the loop into a process-killing
    // fatal. It surfaces to the transcript and the loop re-enters on the next queued message.
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = { setPermissionMode: vi.fn(), reset: vi.fn() } as any;

    const enqueueAgentMessageCommitted = vi.spyOn(session, 'enqueueAgentMessageCommitted');

    let completionCalls = 0;
    runtime.waitForTurnCompletion = vi.fn(async () => {
      completionCalls += 1;
      if (completionCalls === 1) {
        throw new Error('Claude unified terminal prompt is awaiting provider acceptance: injection_failed');
      }
    });

    queue.push({ text: 'first', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    let readyCount = 0;
    const readySpy = vi.fn(() => {
      readyCount += 1;
      if (readyCount === 1) {
        // Re-enter on a new message after the surfaced failure.
        queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default' });
        return;
      }
      shouldExit = true;
    });

    await expect(runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    })).resolves.toBeUndefined();

    // The failure was surfaced to the transcript and the loop continued to the second prompt.
    expect(enqueueAgentMessageCommitted).toHaveBeenCalledWith(
      'qwen',
      expect.objectContaining({
        type: 'message',
        message: expect.stringContaining('awaiting provider acceptance'),
      }),
      expect.objectContaining({ provenance: { kind: 'non_dependent', source: 'external' } }),
    );
    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(2, 'second', localIdentityMeta('local-2'));
  });

  it('does not duplicate a turn-completion failure already surfaced by a runtime event', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = { setPermissionMode: vi.fn(), reset: vi.fn() } as any;

    const enqueueAgentMessageCommitted = vi.spyOn(session, 'enqueueAgentMessageCommitted');

    runtime.waitForTurnCompletion = vi.fn(async () => {
      throw createRuntimeTurnFailureAlreadySurfacedError({
        message: 'Plugin session runtime turn failed: OpenCode permission request was denied.',
        event: {
          kind: 'turn-failed',
          sequence: 1,
          sessionId: session.sessionId,
          emittedAtMs: 2,
          turnId: 'turn-1',
          diagnostic: {
            code: 'opencode_permission_denied',
            severity: 'error',
            message: 'OpenCode permission request was denied.',
            details: {
              source: 'permission_blocked',
              occurredAt: 2,
              agentId: 'opencode',
            },
          },
        },
      });
    });

    queue.push({ text: 'first', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    const readySpy = vi.fn(() => {
      shouldExit = true;
    });

    await expect(runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    })).resolves.toBeUndefined();

    expect(enqueueAgentMessageCommitted).not.toHaveBeenCalledWith('qwen', expect.objectContaining({
      type: 'message',
      message: expect.stringContaining('OpenCode permission request was denied'),
    }), expect.anything());
    expect(runtime.sendTurnPrompt).toHaveBeenCalledTimes(1);
    expect(readySpy).toHaveBeenCalledTimes(1);
  });

  it('parks a CLASSIFIED steer-acceptance injection failure and relaunches on the next message (incident pid-82626, T2b)', async () => {
    // Incident shape: a ui_pending steer was injected, provider acceptance never arrived, the
    // ambiguous retry was exhausted and the runtime rejected the turn with a CLASSIFIED error
    // (stable code + failureState). Classification must not read as abort-like: the loop surfaces
    // the failure, parks on the queue, and delivers the NEXT message in the same loop — never a
    // process-killing fatal.
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = { setPermissionMode: vi.fn(), reset: vi.fn() } as any;

    const enqueueAgentMessageCommitted = vi.spyOn(session, 'enqueueAgentMessageCommitted');

    class ClassifiedInjectionFailureError extends Error {
      readonly code = 'claude_unified_terminal_injection_failed';
      readonly failureState = 'failed_terminal';

      constructor() {
        super('Claude unified terminal prompt is awaiting provider acceptance: ambiguous_provider_acceptance');
        this.name = 'ClaudeUnifiedTerminalInjectionFailureError';
      }
    }

    let completionCalls = 0;
    runtime.waitForTurnCompletion = vi.fn(async () => {
      completionCalls += 1;
      if (completionCalls === 1) {
        throw new ClassifiedInjectionFailureError();
      }
    });

    queue.push({ text: 'steer that never got accepted', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    let readyCount = 0;
    let dispatchCountAtRelaunchWake = 0;
    const readySpy = vi.fn(() => {
      readyCount += 1;
      if (readyCount === 1) {
        // Parked: no eager relaunch happened before the next message arrived.
        dispatchCountAtRelaunchWake = (runtime.sendTurnPrompt as ReturnType<typeof vi.fn>).mock.calls.length;
        queue.push({ text: 'next message after the park', localId: 'local-2' }, { permissionMode: 'default' });
        return;
      }
      shouldExit = true;
    });

    await expect(runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    })).resolves.toBeUndefined();

    // Surfaced (not silent, not fatal), parked (1 dispatch when the next message arrived),
    // and the next message relaunched the turn in the SAME loop.
    expect(enqueueAgentMessageCommitted).toHaveBeenCalledWith(
      'qwen',
      expect.objectContaining({
        type: 'message',
        message: expect.stringContaining('awaiting provider acceptance'),
      }),
      expect.objectContaining({ provenance: { kind: 'non_dependent', source: 'external' } }),
    );
    expect(dispatchCountAtRelaunchWake).toBe(1);
    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(2, 'next message after the park', localIdentityMeta('local-2'));
  });

  it('still propagates an abort-like turn-completion failure (shutdown path)', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = { setPermissionMode: vi.fn(), reset: vi.fn() } as any;

    runtime.waitForTurnCompletion = vi.fn(async () => {
      const abortError = new Error('aborted');
      abortError.name = 'AbortError';
      throw abortError;
    });

    queue.push({ text: 'first', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    const readySpy = vi.fn(() => {
      shouldExit = true;
    });

    // Abort-like errors are the shutdown signal and must not be swallowed into a surfaced message;
    // the loop simply does not surface them as a turn failure.
    const enqueueAgentMessageCommitted = vi.spyOn(session, 'enqueueAgentMessageCommitted');
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    }).catch(() => undefined);

    expect(enqueueAgentMessageCommitted).not.toHaveBeenCalledWith('qwen', expect.objectContaining({
      message: expect.stringContaining('aborted'),
    }), expect.anything());
  });

  it('sends already-echoed queued prompts without duplicating the user transcript row', async () => {
    const session = createPromptLoopSession();
    const queue = new MessageQueue2<
      { permissionMode: any; appendSystemPrompt?: string | null; suppressUserEcho?: boolean },
      PermissionModeQueuedPrompt
    >(
      (mode) => mode.permissionMode,
      {
        batcher: (messages) => combinePermissionModeQueuedPrompts(messages),
      },
    );
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push(
      { text: 'recover as a new turn', localId: 'local-already-echoed' },
      { permissionMode: 'default', suppressUserEcho: true },
    );

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['messageQueue'],
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('recover as a new turn', localIdentityMeta('local-already-echoed'));
    expect(messageBuffer.getMessages().filter((message) => message.type === 'user')).toEqual([]);
  });


  it('runs checkpoint lifecycle hooks without blocking prompt dispatch or turn completion', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    let runtimeMessageHandler: Parameters<RuntimeTurnOperations['subscribeRuntimeEvents']>[0] | null = null;
    runtime.subscribeRuntimeEvents.mockImplementation((handler) => {
      runtimeMessageHandler = handler;
      return () => {
        runtimeMessageHandler = null;
      };
    });
    runtime.sendTurnPrompt = vi.fn(async () => {
      runtimeMessageHandler?.({
        kind: 'turn-start',
        sequence: 1,
        sessionId: 'session-1',
        emittedAtMs: 1,
        turnId: 'turn-checkpoint-1',
        startedBy: 'host',
      });
      runtimeMessageHandler?.({
        kind: 'turn-complete',
        sequence: 2,
        sessionId: 'session-1',
        emittedAtMs: 2,
        turnId: 'turn-checkpoint-1',
      });
    });
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;
    const calls: string[] = [];

    queue.push({ text: 'hello', localId: 'local-checkpoint-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      checkpointLifecycle: {
        onBeforePromptDispatch: async ({ messageId }) => {
          calls.push(`message-start:${messageId}`);
          throw new Error('checkpoint unavailable');
        },
        onTurnStarted: async ({ messageId, turnId }) => {
          calls.push(`turn-start:${messageId}:${turnId}`);
        },
        onTurnFinal: async ({ messageId, turnId, status }) => {
          calls.push(`turn-final:${messageId}:${turnId}:${status}`);
        },
      },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('hello', localIdentityMeta('local-checkpoint-1'));
    expect(calls).toEqual([
      'message-start:local-checkpoint-1',
      'turn-start:local-checkpoint-1:turn-checkpoint-1',
      'turn-final:local-checkpoint-1:turn-checkpoint-1:completed',
    ]);
  });

  it('maps canonical runtime turn events into checkpoint lifecycle status', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    let runtimeMessageHandler: Parameters<RuntimeTurnOperations['subscribeRuntimeEvents']>[0] | null = null;
    runtime.subscribeRuntimeEvents.mockImplementation((handler) => {
      runtimeMessageHandler = handler;
      return () => {
        runtimeMessageHandler = null;
      };
    });
    runtime.sendTurnPrompt = vi.fn(async () => {
      runtimeMessageHandler?.({
        kind: 'turn-start',
        sequence: 1,
        sessionId: 'session-1',
        emittedAtMs: 1,
        turnId: 'codex-turn-1',
        startedBy: 'host',
      });
      runtimeMessageHandler?.({
        kind: 'turn-complete',
        sequence: 2,
        sessionId: 'session-1',
        emittedAtMs: 2,
        turnId: 'codex-turn-1',
      });
    });
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;
    const calls: string[] = [];

    queue.push({ text: 'hello', localId: 'local-canonical-runtime' }, { permissionMode: 'default' });

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      checkpointLifecycle: {
        onBeforePromptDispatch: async ({ messageId }) => {
          calls.push(`message-start:${messageId}`);
        },
        onTurnStarted: async ({ messageId, turnId }) => {
          calls.push(`turn-start:${messageId}:${turnId}`);
        },
        onTurnFinal: async ({ messageId, turnId, status }) => {
          calls.push(`turn-final:${messageId}:${turnId}:${status}`);
        },
      },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(calls).toEqual([
      'message-start:local-canonical-runtime',
      'turn-start:local-canonical-runtime:codex-turn-1',
      'turn-final:local-canonical-runtime:codex-turn-1:completed',
    ]);
  });

  it('does not let turn finalization or session cleanup overtake an in-flight checkpoint turn start', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    let runtimeMessageHandler: Parameters<RuntimeTurnOperations['subscribeRuntimeEvents']>[0] | null = null;
    runtime.subscribeRuntimeEvents.mockImplementation((handler) => {
      runtimeMessageHandler = handler;
      return () => {
        runtimeMessageHandler = null;
      };
    });
    runtime.sendTurnPrompt = vi.fn(async () => {
      runtimeMessageHandler?.({
        kind: 'turn-start',
        sequence: 1,
        sessionId: 'session-1',
        emittedAtMs: 1,
        turnId: 'turn-deferred-start',
        startedBy: 'host',
      });
      runtimeMessageHandler?.({
        kind: 'turn-complete',
        sequence: 2,
        sessionId: 'session-1',
        emittedAtMs: 2,
        turnId: 'turn-deferred-start',
      });
    });
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;
    const calls: string[] = [];
    let releaseTurnStart!: () => void;
    const turnStartReleased = new Promise<void>((resolve) => {
      releaseTurnStart = resolve;
    });

    queue.push({ text: 'hello', localId: 'local-deferred-start' }, { permissionMode: 'default' });

    let shouldExit = false;
    const loop = runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      checkpointLifecycle: {
        onBeforePromptDispatch: ({ messageId }) => {
          calls.push(`message-start:${messageId}`);
        },
        onTurnStarted: async ({ messageId, turnId }) => {
          calls.push(`turn-start-enter:${messageId}:${turnId}`);
          await turnStartReleased;
          calls.push(`turn-start-exit:${messageId}:${turnId}`);
        },
        onTurnFinal: ({ messageId, turnId, status }) => {
          calls.push(`turn-final:${messageId}:${turnId}:${status}`);
        },
        onSessionEnd: () => {
          calls.push('session-end');
        },
      },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    await vi.waitFor(() => expect(calls).toContain(
      'turn-start-enter:local-deferred-start:turn-deferred-start',
    ));
    expect(calls).not.toContain('turn-final:local-deferred-start:turn-deferred-start:completed');
    expect(calls).not.toContain('session-end');

    releaseTurnStart();
    await loop;

    expect(calls).toEqual([
      'message-start:local-deferred-start',
      'turn-start-enter:local-deferred-start:turn-deferred-start',
      'turn-start-exit:local-deferred-start:turn-deferred-start',
      'turn-final:local-deferred-start:turn-deferred-start:completed',
      'session-end',
    ]);
  });

  it('finalizes checkpoint lifecycle with the prompt message id when runtime emits no turn events', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;
    const calls: string[] = [];

    queue.push({ text: 'hello', localId: 'local-checkpoint-fallback' }, { permissionMode: 'default' });

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      checkpointLifecycle: {
        onBeforePromptDispatch: async ({ messageId }) => {
          calls.push(`message-start:${messageId}`);
        },
        onTurnStarted: async ({ messageId, turnId }) => {
          calls.push(`turn-start:${messageId}:${turnId}`);
        },
        onTurnFinal: async ({ messageId, turnId, status }) => {
          calls.push(`turn-final:${messageId}:${turnId}:${status}`);
        },
        onTurnAbortedBeforeStart: ({ messageId }) => {
          calls.push(`aborted:${messageId}`);
        },
      },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(calls).toEqual([
      'message-start:local-checkpoint-fallback',
      'turn-start:local-checkpoint-fallback:local-checkpoint-fallback',
      'turn-final:local-checkpoint-fallback:local-checkpoint-fallback:unknown',
    ]);
  });

  // OWNERSHIP PIN. The idle input-consumer wait must not materialize pending rows once local
  // queue custody exists or before any dispatch; the canonical active-turn Pending pump is the
  // only expected post-dispatch materializer and is preserved by this contract.
  it('does not attempt idle pending materialization after a local queue wake already established custody', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;
    let metadataWaitCount = 0;
    session.waitForMetadataUpdate = vi.fn(async () => {
      metadataWaitCount += 1;
      if (metadataWaitCount === 1) {
        queue.push({ text: 'after-gate', localId: 'local-gate' }, { permissionMode: 'default' });
        return true;
      }
      return false;
    });
    const materializeNextPendingMessageSafely = vi.fn(async () => {
      queue.push({ text: 'should-not-materialize', localId: 'local-materialize' }, { permissionMode: 'default' });
      return {
        type: 'materialized' as const,
        localId: 'local-materialize',
        seq: 1,
        content: null,
      };
    });
    session.materializeNextPendingMessageSafely = materializeNextPendingMessageSafely;
    const beforePendingMaterialize = vi.fn(async () => false);

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      beforePendingMaterialize,
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(beforePendingMaterialize).not.toHaveBeenCalled();
    // Idle-path provenance: beforePendingMaterialize is consulted only by the idle wait's
    // materialize step, so zero calls proves the idle wait never attempted materialization.
    // Any materialization that did run must be the canonical active-turn Pending pump, which
    // is armed only after provider dispatch — assert that ordering instead of a raw count.
    const firstDispatchOrder = runtime.sendTurnPrompt.mock.invocationCallOrder[0];
    expect(firstDispatchOrder).toBeDefined();
    for (const materializeOrder of materializeNextPendingMessageSafely.mock.invocationCallOrder) {
      expect(materializeOrder).toBeGreaterThan(firstDispatchOrder!);
    }
    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('after-gate', localIdentityMeta('local-gate'));
  });

  it('surfaces eager pending drain auth failures before parking idle', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata());
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;
    const enqueueAgentMessageCommittedSpy = vi.spyOn(session, 'enqueueAgentMessageCommitted');
    session.materializeNextPendingMessageSafely = vi.fn(async () => ({
      type: 'deferred' as const,
      reason: 'supervisor_auth_failed' as const,
    }));

    let shouldExit = false;
    const onAfterStart = vi.fn(() => {
      shouldExit = true;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {},
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      initialResumeId: 'resume-123',
      strictInitialResume: true,
      onAfterStart,
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(messageBuffer.getMessages()).toContainEqual(expect.objectContaining({
      type: 'status',
      content: 'Pending prompts could not be restored after startup because session authentication failed; reconnect and retry.',
    }));
    expect(enqueueAgentMessageCommittedSpy).toHaveBeenCalledWith(
      'qwen',
      {
        type: 'message',
        message: 'Pending prompts could not be restored after startup because session authentication failed; reconnect and retry.',
      },
      expect.objectContaining({
        localId: expect.any(String),
        provenance: { kind: 'non_dependent', source: 'external' },
      }),
    );
  });

  it('parks after an idle pending materialization auth failure and continues with later input', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata());
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;
    session.materializeNextPendingMessageSafely = vi.fn(async () => {
      queueMicrotask(() => {
        queue.push({ text: 'after auth park', localId: 'local-after-auth' }, { permissionMode: 'default' });
      });
      return {
        type: 'deferred' as const,
        reason: 'supervisor_auth_failed' as const,
      };
    });

    let shouldExit = false;
    await expect(runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    })).resolves.toBeUndefined();

    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith(
      'after auth park',
      localIdentityMeta('local-after-auth'),
    );
  });

  it('uses a preloaded resume metadata snapshot instead of refreshing session detail before eager start', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    }));
    session.refreshSessionSnapshotFromServerBestEffort = vi.fn(async () => {});

    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {},
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      initialResumeId: 'resume-123',
      strictInitialResume: true,
      onAfterStart: () => {
        shouldExit = true;
      },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(session.refreshSessionSnapshotFromServerBestEffort).not.toHaveBeenCalled();
  });

  it('can eagerly start the runtime before the first prompt arrives', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    let shouldExit = false;
    const readySpy = vi.fn();
    const onAfterStart = vi.fn(async () => {
      shouldExit = true;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      onAfterStart,
      startRuntimeBeforeFirstPrompt: true,
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(onAfterStart).toHaveBeenCalledTimes(1);
    expect(runtime.sendTurnPrompt).not.toHaveBeenCalled();
    expect(readySpy).not.toHaveBeenCalled();
  });

  it.each([true, false])('settles startup before the first prompt, whether the runtime starts first or not (%s)', async (startRuntimeBeforeFirstPrompt) => {
    const session = createPromptLoopSession();
    const runtime = createRuntime();
    const steps: string[] = [];

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: createModeQueue(),
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => steps.includes('settled'),
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {},
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      onAfterStart: () => { steps.push('started'); },
      onStartupSettled: () => { steps.push('settled'); },
      startRuntimeBeforeFirstPrompt,
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(steps).toEqual(startRuntimeBeforeFirstPrompt ? ['started', 'settled'] : ['settled']);
    expect(runtime.sendTurnPrompt).not.toHaveBeenCalled();
  });

  it('reports a generic strict initial-resume failure from eager startup before rethrowing it', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;
    const resumeFailure = new Error('resume transport unavailable');
    const onStrictInitialResumeFailure = vi.fn(async () => undefined);

    await expect(runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => false,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {},
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      initialResumeId: 'resume-123',
      strictInitialResume: true,
      onStrictInitialResumeFailure,
      onAfterStart: async () => {
        throw resumeFailure;
      },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    })).rejects.toBe(resumeFailure);

    expect(onStrictInitialResumeFailure).toHaveBeenCalledOnce();
    expect(onStrictInitialResumeFailure).toHaveBeenCalledWith({
      resumeId: 'resume-123',
      error: resumeFailure,
    });
  });

  it('preserves the fresh-session system prompt when eager startup happens before the first prompt', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    let shouldExit = false;
    const readySpy = vi.fn(() => {
      if (runtime.sendTurnPrompt.mock.calls.length === 0) return;
      shouldExit = true;
    });
    const onAfterStart = vi.fn(async () => {
      queue.push(
        { text: 'hello', localId: 'local-eager-1' },
        { permissionMode: 'default', appendSystemPrompt: 'APPEND' } as any,
      );
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue as any,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      onAfterStart,
      startRuntimeBeforeFirstPrompt: true,
      resolveFreshSessionSystemPrompt: async ({ baseOverride }) => baseOverride === undefined ? 'FALLBACK' : baseOverride ?? '',
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('APPEND\n\nhello', localIdentityMeta('local-eager-1'));
  });

  it('registers replay retirement by localId while using the ordinary runtime send owner', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const acceptanceByLocalId = new Map<string, () => void>();
    runtime.sendTurnPrompt = vi.fn(async () => {
      acceptanceByLocalId.get('local-1')?.();
    });
    const registerProviderAcceptedEffect = vi.fn((localId: string, onAccepted: (() => void) | null) => {
      if (onAccepted) acceptanceByLocalId.set(localId, onAccepted);
      else acceptanceByLocalId.delete(localId);
    });
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    const readySpy = vi.fn(() => {
      shouldExit = true;
    });
    const onBeforeReset = vi.fn(async () => {});
    const onAfterReset = vi.fn(async () => {});
    const onAfterLoopBoundary = vi.fn(async () => {});

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      onBeforeReset,
      onAfterReset,
      onAfterLoopBoundary,
      registerProviderAcceptedEffect,
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
    });

    expect(registerProviderAcceptedEffect.mock.calls[0]?.[0]).toBe('local-1');
    expect(registerProviderAcceptedEffect.mock.calls[0]?.[1]).toBeTypeOf('function');
    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('hello', localIdentityMeta('local-1'));
  });

  it('passes queued structured input through the runtime prompt metadata', async () => {
    const session = createPromptLoopSession();
    // The Session persistence/transport boundary admits this protected input.
    session.reconcileSessionInputForProviderDispatch = async () => 'admitted';
    const queue = createModeQueue();
    const runtime = createRuntime();
    const structuredInput = {
      v: 1 as const,
      imageInputs: [{
        id: 'image-1',
        kind: 'localImage' as const,
        path: '.happier/uploads/messages/message-1/image.png',
        mimeType: 'image/png',
        sizeBytes: 4,
        sha256: 'a'.repeat(64),
        provenance: { kind: 'sessionAttachmentUpload' as const },
      }],
    };
    const causalPermissionAuthority = {
      kind: 'admittedSessionInputV1' as const,
      admittedPermissionCeiling: 'read-only' as const,
      sourceAuthority: {
        kind: 'mediatedExternal' as const,
        mediatorPluginId: 'acme.plugin',
        sourceRef: 'message-1',
        sourceRevisionOrEpoch: 'revision-1',
        admittedPermissionCeiling: 'read-only' as const,
        remoteApprovalMaxScope: 'request' as const,
      },
    };
    queue.push({
      text: 'inspect this image',
      localId: 'local-image-1',
      structuredInput,
      causalPermissionAuthority,
    } as PermissionModeQueuedPrompt, { permissionMode: 'default' });

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => { shouldExit = true; },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('inspect this image', {
      ...localIdentityMeta('local-image-1'),
      structuredInput,
      causalPermissionAuthority,
    });
  });

  it('applies a queued structured model selection before provider prompt dispatch', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    }));

    const queue = createModeQueue();
    const runtime = createRuntime();
    const events: string[] = [];
    const configUpdates: unknown[] = [];
    runtime.updateSessionRuntimeConfig = vi.fn<RuntimeTurnOperations['updateSessionRuntimeConfig']>(async (update) => {
      configUpdates.push(update);
    });
    runtime.sendTurnPrompt = vi.fn(async () => {
      events.push('provider-dispatch');
    });

    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push(
      { text: 'hello with selected model', localId: 'local-model-1' },
      {
        permissionMode: 'default',
        modelSelection: {
          agentTargetKey: 'agent:happier.agent.codex/codex',
          providerConnectionId: ProviderConnectionIdSchema.parse('pc_openrouter'),
          modelId: 'openrouter/model',
        },
      },
    );

    let shouldExit = false;
    const readySpy = vi.fn(() => {
      shouldExit = true;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: (isStarted) =>
        createRuntimeOverrideSynchronizers({
          agentTargetKey: 'agent:happier.agent.codex/codex',
          session,
          runtime: {
            setSessionMode: async () => {},
            setSessionModelSelection: async () => {},
            setSessionConfigOption: async () => {},
          },
          isStarted,
        }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      transitionModelSelectionBeforePrompt: async (
        selection,
        runWithActiveSelection,
      ) => {
        events.push('model-transition');
        expect(selection).toEqual({
          agentTargetKey: 'agent:happier.agent.codex/codex',
          providerConnectionId: 'pc_openrouter',
          modelId: 'openrouter/model',
        });
        expect(runWithActiveSelection).toBeTypeOf('function');
        await runWithActiveSelection!(async ({ dispatch }) => {
          await dispatch();
          return { status: 'dispatched', value: undefined };
        });
        return {
          ok: true,
          status: 'applied',
          activeSelection: projectSessionModelTransitionRequestedSelectionV1(selection),
        };
      },
      readActiveModelSelection: () => ({
        agentTargetKey: 'agent:happier.agent.codex/codex',
        providerConnectionId: ProviderConnectionIdSchema.parse('pc_openrouter'),
        modelId: 'openrouter/model',
      }),
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(events).toEqual(['model-transition', 'provider-dispatch']);
    expect(runtime.updateSessionRuntimeConfig).not.toHaveBeenCalledWith({
      modelId: 'openrouter/model',
    });
    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith(
      'hello with selected model',
      localIdentityMeta('local-model-1'),
    );
  });

  it.each([
    [
      'restart_required',
      'provider_rejected_before_acceptance',
      false,
    ],
    [
      'owner_unavailable',
      'provider_unavailable_before_acceptance',
      true,
    ],
  ] as const)(
    'settles every batched prompt before provider effect when its structured model transition is %s',
    async (transitionStatus, settlementReason, retryable) => {
    const session = createPromptLoopSession();
    const observeProviderInputSettlement = vi.spyOn(
      session,
      'observeProviderInputSettlement',
    );
    session.__setMetadata(createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    }));
    const queue = createModeQueue();
    const runtime = createRuntime();
    const requestedSelection = {
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: ProviderConnectionIdSchema.parse('pc_other'),
      modelId: 'other/model',
    } as const;
    queue.push(
      { text: 'must remain in host custody', localId: 'local-model-failed' },
      { permissionMode: 'default', modelSelection: requestedSelection },
    );
    queue.push(
      { text: 'second prompt in the same custody batch', localId: 'local-model-failed-2' },
      { permissionMode: 'default', modelSelection: requestedSelection },
    );

    let shouldExit = false;
    let thinking = false;
    const thinkingAtReady: boolean[] = [];
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: {
        setPermissionMode: vi.fn(),
        reset: vi.fn(),
      } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({
        syncFromMetadata: () => {},
        flushPendingAfterStart: async () => {},
      }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: value => { thinking = value; },
      sendReady: () => {
        thinkingAtReady.push(thinking);
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      transitionModelSelectionBeforePrompt: async () =>
        transitionStatus === 'owner_unavailable'
          ? {
              ok: false,
              status: transitionStatus,
              activeSelection: null,
              requestedSelection,
            }
          : {
              ok: false,
              status: transitionStatus,
              activeSelection: {
                agentTargetKey: 'agent:happier.agent.codex/codex',
                providerConnectionId:
                  ProviderConnectionIdSchema.parse('pc_work'),
                modelId: 'current/model',
              },
              requestedSelection,
            },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).not.toHaveBeenCalled();
    expect(runtime.beginTurnLifecycle).not.toHaveBeenCalled();
    expect(thinkingAtReady).toEqual([false]);
    expect(observeProviderInputSettlement).toHaveBeenNthCalledWith(1, {
      kind: 'rejected_before_effect',
      localId: 'local-model-failed',
      userMessageSeq: null,
      reason: settlementReason,
      diagnostic: {
        code: `session_model_transition_${transitionStatus}`,
        severity: 'error',
        message: `Structured model transition failed: ${transitionStatus}`,
      },
      retryable,
      retireLocalCustodyAfterDurableBlock: true,
    });
    expect(observeProviderInputSettlement).toHaveBeenNthCalledWith(2, {
      kind: 'rejected_before_effect',
      localId: 'local-model-failed-2',
      userMessageSeq: null,
      reason: settlementReason,
      diagnostic: {
        code: `session_model_transition_${transitionStatus}`,
        severity: 'error',
        message: `Structured model transition failed: ${transitionStatus}`,
      },
      retryable,
      retireLocalCustodyAfterDurableBlock: true,
    });
  });

  it.each(['unanswered runner check', 'unknown model'] as const)('sends a message again by itself or says why it was refused (%s)', async cause => {
    const session = createPromptLoopSession();
    const observeProviderInputSettlement = vi.spyOn(session, 'observeProviderInputSettlement');
    session.__setMetadata(createPromptLoopMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }));
    const queue = createModeQueue();
    const runtime = createRuntime();
    const selection = { agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: ProviderConnectionIdSchema.parse('pc_work'), modelId: 'current/model' } as const;
    queue.push({ text: 'keep me', localId: 'kept' }, { permissionMode: 'default', modelSelection: selection });
    const issues: ReturnType<typeof classifyPrimarySessionRuntimeIssue>[] = [];
    let attempts = 0;
    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider', agentMessageType: 'qwen', explicitPermissionMode: undefined, session, messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(), shouldExit: () => shouldExit, getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {}, setThinking: () => {}, sendReady: () => { shouldExit = true; },
      currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode: () => {}, setCurrentPermissionModeUpdatedAt: () => {},
      transitionModelSelectionBeforePrompt: async (_selection, runWithActiveSelection) => {
        attempts += 1;
        if (cause === 'unknown model') {
          return { ok: false, status: 'reconciliation_required', activeSelection: null, requestedSelection: selection,
            reason: 'runtime_model_drift_observed' };
        }
        if (attempts === 1) throw Object.assign(new Error('no answer'), { status: 'preparation_pending', retryable: true });
        await runWithActiveSelection!(async ({ dispatch }) => { await dispatch(); return { status: 'dispatched', value: undefined }; });
        return { ok: true, status: 'already_active', activeSelection: selection };
      },
      formatPromptErrorMessage: String, registerProviderAcceptedEffect: () => undefined,
      onPromptFailure: async (error, context) => { issues.push(classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error, ...context })); },
    });
    if (cause === 'unknown model') {
      expect(issues).toMatchObject([{ code: 'session_model_transition_reconciliation_required' }]);
      expect(issues[0]!.sanitizedPreview).not.toMatch(/_/u);
      expect(runtime.sendTurnPrompt).not.toHaveBeenCalled();
      return;
    }
    expect(issues).toEqual([]);
    expect(attempts).toBe(2);
    expect(runtime.sendTurnPrompt).toHaveBeenCalledExactlyOnceWith('keep me', localIdentityMeta('kept'));
    expect(observeProviderInputSettlement).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'rejected_before_effect' }));
  }, 30_000);

  it.each([
    { held: 'a message the Agent never got', undispatched: true, handover: 'settled' },
    { held: 'a message it may have got', undispatched: false, handover: 'active' },
  ] as const)('lets a host hand over while it only waits to prepare again: $held', async ({ undispatched, handover }) => {
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }));
    const queue = createModeQueue();
    const runtime = createRuntime();
    const selection = { agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: ProviderConnectionIdSchema.parse('pc_work'), modelId: 'current/model' } as const;
    queue.push({ text: 'keep me', localId: 'kept' }, { permissionMode: 'default', modelSelection: selection });
    const pending = { known: true as const, pendingCount: 1, pendingBlockedCount: 0, pendingVersion: 1 };
    const inputConsumer = createSessionProviderInputConsumer({ messageQueue: queue, session: {
      waitForMetadataUpdate: signal => session.waitForMetadataUpdate(signal),
      getPendingQueueState: () => pending, readPendingQueueStateForLiveWork: async () => pending,
      holdsOnlyUndispatchedProviderInput: localIds => undispatched && localIds.join() === 'kept',
    } });
    const reads: Array<Promise<{ input: string }>> = [];
    const unsubscribe = inputConsumer.subscribeLiveWork(() => { reads.push(inputConsumer.readLiveWork({ forHandover: true })); });
    let attempts = 0;
    let shouldExit = false;
    let preparing: { input: string } | undefined;
    const waiting = createDeferred<void>();
    const loop = runPermissionModePromptLoop({
      providerName: 'Test Provider', agentMessageType: 'qwen', explicitPermissionMode: undefined, session, messageQueue: queue, inputConsumer,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(), shouldExit: () => shouldExit, getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {}, setThinking: () => {}, sendReady: () => { shouldExit = true; },
      currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode: () => {}, setCurrentPermissionModeUpdatedAt: () => {},
      transitionModelSelectionBeforePrompt: async (_selection, runWithActiveSelection) => {
        attempts += 1;
        preparing = await inputConsumer.readLiveWork({ forHandover: true });
        if (attempts === 1) {
          setTimeout(() => waiting.resolve(), 50);
          throw Object.assign(new Error('no answer'), { status: 'preparation_pending', retryable: true });
        }
        await runWithActiveSelection!(async ({ dispatch }) => { await dispatch(); return { status: 'dispatched', value: undefined }; });
        return { ok: true, status: 'already_active', activeSelection: selection };
      },
      formatPromptErrorMessage: String, registerProviderAcceptedEffect: () => undefined, onPromptFailure: async () => {},
    });
    await waiting.promise;
    expect(attempts).toBe(1);
    expect(preparing).toMatchObject({ input: 'active' });
    await expect(inputConsumer.readLiveWork({ forHandover: true })).resolves.toMatchObject({ input: handover });
    // A waiting hand-over hears of it; for every other reader the message is still work.
    if (undispatched) await expect(reads.at(-1)).resolves.toMatchObject({ input: 'settled' });
    await expect(inputConsumer.readLiveWork()).resolves.toMatchObject({ input: 'active' });
    await loop;
    expect(attempts).toBe(2);
    expect(preparing).toMatchObject({ input: 'active' });
    expect(runtime.sendTurnPrompt).toHaveBeenCalledExactlyOnceWith('keep me', localIdentityMeta('kept'));
    unsubscribe();
  }, 30_000);

  it.each([
    ['a known Provider refusal', 'provider_endpoint_unauthorized', 'provider_endpoint_unauthorized'],
    ["the Agent's own words", 'The model source refused the connection', undefined],
  ])('says that the session cannot go back to its Team model, and how to go on, after %s', async (_name, reason, causeCode) => {
    const session = createPromptLoopSession();
    const observeProviderInputSettlement = vi.spyOn(session, 'observeProviderInputSettlement');
    session.__setMetadata(createPromptLoopMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }));
    const queue = createModeQueue();
    const runtime = createRuntime();
    const selection = { agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: ProviderConnectionIdSchema.parse('pc_work'), modelId: 'current/model' } as const;
    queue.push({ text: 'use my own model', localId: 'local-team-gone' }, { permissionMode: 'default', modelSelection: selection });
    const failures: unknown[] = [];
    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider', agentMessageType: 'qwen', explicitPermissionMode: undefined, session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(), shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal, keepAlive: () => {}, setThinking: () => {},
      sendReady: () => { shouldExit = true; },
      currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode: () => {}, setCurrentPermissionModeUpdatedAt: () => {},
      transitionModelSelectionBeforePrompt: async () => ({ ok: false, status: 'team_account_not_restored',
        activeSelection: selection, requestedSelection: selection, reason, promptInputRejectedBeforeDispatch: true }),
      onPromptFailure: (error) => { failures.push(error); },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(observeProviderInputSettlement).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'rejected_before_effect', reason: 'session_model_transition_apply_failed' }));
    // What the Home publishes is what the command line and the App read.
    const published = projectRuntimeIssueForServer(classifyPrimarySessionRuntimeIssue({
      cause: 'session_error', error: failures[0], provider: 'codex', startupPhase: 'turn_start' }));
    expect(published).toMatchObject({ code: 'session_model_transition_team_account_not_restored',
      sanitizedPreview: SESSION_TEAM_ACCOUNT_NOT_RESTORED_PREVIEW });
    expect(published.failureCause?.code).toBe(causeCode);
  });

  it('refuses a prompt whose admitted Provider binding changed with the typed Provider recovery, not a generic Agent failure', async () => {
    const session = createPromptLoopSession();
    const observeProviderInputSettlement = vi.spyOn(session, 'observeProviderInputSettlement');
    session.__setMetadata(createPromptLoopMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }));
    const queue = createModeQueue();
    const runtime = createRuntime();
    const selection = {
      agentTargetKey: 'agent:happier.agent.codex/codex',
      providerConnectionId: ProviderConnectionIdSchema.parse('pc_work'),
      modelId: 'current/model',
    } as const;
    queue.push({ text: 'next turn after endpoint re-consent', localId: 'local-binding-changed' },
      { permissionMode: 'default', modelSelection: selection });
    const failures: unknown[] = [];
    const log = vi.spyOn(logger, 'infoFile').mockImplementation(() => undefined);
    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider', agentMessageType: 'qwen', explicitPermissionMode: undefined, session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(), shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal, keepAlive: () => {}, setThinking: () => {},
      sendReady: () => { shouldExit = true; },
      currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode: () => {}, setCurrentPermissionModeUpdatedAt: () => {},
      transitionModelSelectionBeforePrompt: async () => ({ ok: false, status: 'restart_required',
        activeSelection: selection, requestedSelection: selection, reason: 'provider_binding_changed',
        failureCause: { code: 'session_error', phase: 'turn_start', failureReason: 'unknown', retryable: false,
          actionCause: { phase: 'turn_start', errorClass: 'Error', errorCode: 'session_model_transition_daemon_authority_mismatch', httpStatus: null } } }),
      onPromptFailure: (error) => { failures.push(error); },
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    const logged = log.mock.calls.filter(([label]) => label === '[PermissionModePromptLoop] Prompt failed');
    log.mockRestore();
    expect(logged).toEqual([[expect.any(String), expect.objectContaining({ errorCode: 'provider_binding_changed',
      modelTransitionFailure: { reason: 'provider_binding_changed', phase: 'turn_start',
        errorCode: 'session_model_transition_daemon_authority_mismatch' } })]]);
    expect(runtime.sendTurnPrompt).not.toHaveBeenCalled();
    expect(observeProviderInputSettlement).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'rejected_before_effect', localId: 'local-binding-changed', retryable: false,
      diagnostic: expect.objectContaining({ code: 'provider_binding_changed' }),
    }));
    expect(failures).toHaveLength(1);
    expect(classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error: failures[0], provider: 'codex' }))
      .toMatchObject({ code: 'provider_binding_changed' });
  });

  it('resolves selected attachments immediately before dispatch and settles a failed resolution without retiring durable custody', async () => {
    const session = createPromptLoopSession();
    const observeProviderInputSettlement = vi.spyOn(session, 'observeProviderInputSettlement').mockImplementation(
      (() => Promise.resolve(false)) as typeof session.observeProviderInputSettlement,
    );
    session.__setMetadata(createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    }));
    const queue = createModeQueue();
    const runtime = createRuntime();
    const resolveComposerAttachmentForDispatch = vi.fn(async () => ({
      attachments: [{
        instanceId: 'review-comment-1',
        status: 'failed',
        retryable: false,
        message: 'The selected review comment no longer exists.',
      }],
    }));
    queue.push({
      text: 'Review this selected comment.',
      localId: 'local-attachment-preparation-unavailable',
      userMessageSeq: 42,
      userMessageSeqs: [42],
      structuredInput: {
        v: 1,
        composerAttachments: [{
          v: 1,
          instanceId: 'review-comment-1',
          attachment: { pluginId: 'acme.review-comments', localId: 'review-comment' },
          key: 'comment-1',
          value: { reviewId: 'review-1' },
          presentation: { label: 'Review comment', typeLabel: 'Review comment' },
        }],
      },
    }, { permissionMode: 'default' });

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: {
        setPermissionMode: vi.fn(),
        reset: vi.fn(),
      } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({
        syncFromMetadata: () => {},
        flushPendingAfterStart: async () => {},
      }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      resolveComposerAttachmentForDispatch,
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    } as Parameters<typeof runPermissionModePromptLoop>[0]);

    expect(runtime.beginTurnLifecycle).not.toHaveBeenCalled();
    expect(runtime.sendTurnPrompt).not.toHaveBeenCalled();
    expect(resolveComposerAttachmentForDispatch).toHaveBeenCalledWith({
      sessionId: session.sessionId,
      attachment: { pluginId: 'acme.review-comments', localId: 'review-comment' },
      request: {
        sessionId: session.sessionId,
        localId: 'local-attachment-preparation-unavailable',
        attachments: [{
          instanceId: 'review-comment-1',
          key: 'comment-1',
          value: { reviewId: 'review-1' },
        }],
      },
      signal: expect.any(AbortSignal),
    });
    expect(observeProviderInputSettlement).toHaveBeenCalledWith({
      kind: 'rejected_before_effect',
      localId: 'local-attachment-preparation-unavailable',
      userMessageSeq: 42,
      reason: 'attachment_unavailable',
      diagnostic: {
        code: 'composer_attachment_resolution_failed',
        severity: 'error',
        message: expect.any(String),
        details: { v: 1, source: 'dependency_failure',
          failureCause: { phase: 'turn_start', failureReason: 'unknown',
            code: 'composer_attachment_resolution_failed', retryable: false } },
      },
      retryable: false,
      retireLocalCustodyAfterDurableBlock: true,
    });
  });

  it('applies a queued permission mode override before dispatching the prompt', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    }));

    const queue = createModeQueue();
    const runtime = createRuntime();
    const configUpdates: unknown[] = [];
    runtime.updateSessionRuntimeConfig = vi.fn<RuntimeTurnOperations['updateSessionRuntimeConfig']>(async (update) => {
      configUpdates.push(update);
    });
    runtime.sendTurnPrompt = vi.fn(async () => {
      expect(configUpdates).toContainEqual({ permissionMode: 'read-only' });
    });

    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push(
      { text: 'hello read-only', localId: 'local-permission-1' },
      { permissionMode: 'read-only' },
    );

    let shouldExit = false;
    const readySpy = vi.fn(() => {
      shouldExit = true;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: (isStarted) =>
        createRuntimeOverrideSynchronizers({
          agentTargetKey: 'agent:happier.agent.codex/codex',
          session,
          runtime: {
            setSessionMode: async () => {},
            setSessionModelSelection: async () => {},
            setSessionConfigOption: async () => {},
          },
          isStarted,
        }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.updateSessionRuntimeConfig).toHaveBeenCalledWith({ permissionMode: 'read-only' });
    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith(
      'hello read-only',
      localIdentityMeta('local-permission-1'),
    );
  });

  it('hands an object-shaped prompt error to the Session lifecycle without publishing its own transcript text', async () => {
    const session = createPromptLoopSession();
    const enqueueAgentMessageCommittedSpy = vi.spyOn(session, 'enqueueAgentMessageCommitted');
    const queue = createModeQueue();
    const runtime = createRuntime();
    runtime.sendTurnPrompt = vi.fn(async () => {
      throw {
        code: -32603,
        message: 'Internal error',
        data: 'Prompt already in progress',
      };
    }) as any;
    const onPromptFailure = vi.fn();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-object-error' }, { permissionMode: 'default' });

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: formatProviderPromptErrorMessage,
      registerProviderAcceptedEffect: () => undefined,
      onPromptFailure,
    });

    // The Session lifecycle classifies the raw error and owns the single failed-turn publication.
    expect(onPromptFailure).toHaveBeenCalledWith(expect.objectContaining({ code: -32603, data: 'Prompt already in progress' }), {
      preparingPrompt: false, startupPhase: 'turn',
    });
    expect(enqueueAgentMessageCommittedSpy).not.toHaveBeenCalled();
  });

  it('hands a runtime startup failure before prompt dispatch to the Session lifecycle for the queued turn', async () => {
    const session = createPromptLoopSession();
    const enqueueAgentMessageCommittedSpy = vi.spyOn(session, 'enqueueAgentMessageCommitted');
    const queue = createModeQueue();
    const runtime = createRuntime();
    runtime.sendTurnPrompt = vi.fn(async () => {
      throw new ReferenceError('Qwen CLI (qwen) is not available from any configured source.');
    });
    const onPromptFailure = vi.fn();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-start-error' }, { permissionMode: 'default' });

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Qwen',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: formatProviderPromptErrorMessage,
      registerProviderAcceptedEffect: () => undefined,
      onPromptFailure,
    });

    // The Session lifecycle owns the single message and failed-turn marker for this input.
    // This adapter fails inside sendTurnPrompt; the loop cannot prove it was pre-dispatch.
    expect(onPromptFailure).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Qwen CLI (qwen) is not available') }), {
      preparingPrompt: false, startupPhase: 'turn',
    });
    expect(enqueueAgentMessageCommittedSpy).not.toHaveBeenCalled();
  });

  it('does not surface abort-like prompt failures as agent messages', async () => {
    const session = createPromptLoopSession();
    const enqueueAgentMessageCommittedSpy = vi.spyOn(session, 'enqueueAgentMessageCommitted');
    const queue = createModeQueue();
    const runtime = createRuntime();
    runtime.sendTurnPrompt = vi.fn(async () => {
      throw new DOMException('OpenCode session aborted', 'AbortError');
    });
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-abort-error' }, { permissionMode: 'default' });

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'opencode',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: formatProviderPromptErrorMessage,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(enqueueAgentMessageCommittedSpy).not.toHaveBeenCalledWith('opencode', expect.objectContaining({
      type: 'message',
    }), expect.anything());
  });

  it('refreshes the session snapshot and re-syncs metadata overrides before sending the next queued prompt when queue delivery wins the race', async () => {
    const session = createPromptLoopSession();
    const initialMetadata = createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    });
    let serverMetadata: PromptLoopMetadata = initialMetadata;
    session.__setMetadata(initialMetadata);
    const refreshSessionSnapshotSpy = vi.fn(async () => {
      session.__setMetadata(serverMetadata);
    });
    session.refreshSessionSnapshotFromServerBestEffort = refreshSessionSnapshotSpy;

    const queue = createModeQueue();
    const runtime = createRuntime() as any;
    const promptSnapshots: Array<{ modeId: string | null; modelId: string | null }> = [];
    let selectedModeId: string | null = null;
    let selectedModelId: string | null = null;
    runtime.sendTurnPrompt = vi.fn(async () => {
      promptSnapshots.push({ modeId: selectedModeId, modelId: selectedModelId });
    });

    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'first', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    let readyCount = 0;
    const readySpy = vi.fn(() => {
      readyCount += 1;
      if (readyCount === 1) {
        serverMetadata = createPromptLoopMetadata({
          permissionMode: 'default',
          permissionModeUpdatedAt: 0,
          acpSessionModeOverrideV1: { v: 1, updatedAt: 10, modeId: 'plan' },
          modelOverrideV1: { v: 1, updatedAt: 11, modelId: 'openai/gpt-5.2' },
        });
        queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default' });
        return;
      }
      shouldExit = true;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: (isStarted) =>
        createRuntimeOverrideSynchronizers({
          agentTargetKey: 'agent:happier.agent.codex/codex',
          session,
          runtime: {
            setSessionMode: async (modeId: string) => {
              await new Promise((resolve) => setTimeout(resolve, 0));
              selectedModeId = modeId;
            },
            setSessionModelSelection: async (selection) => {
              await new Promise((resolve) => setTimeout(resolve, 0));
              selectedModelId = selection.modelId;
            },
            setSessionConfigOption: async () => {},
          },
          isStarted,
        }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(promptSnapshots).toEqual([
      { modeId: null, modelId: null },
      { modeId: 'plan', modelId: 'openai/gpt-5.2' },
    ]);
    expect(refreshSessionSnapshotSpy).toHaveBeenCalledTimes(2);
  });

  it('does not refresh the session snapshot twice for the same queued prompt boundary after runtime startup', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    }));
    const refreshSessionSnapshotSpy = vi.fn(async () => {});
    session.refreshSessionSnapshotFromServerBestEffort = refreshSessionSnapshotSpy;

    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'first', localId: 'local-1' }, { permissionMode: 'default' });

    let shouldExit = false;
    let readyCount = 0;
    const readySpy = vi.fn(() => {
      readyCount += 1;
      if (readyCount === 1) {
        refreshSessionSnapshotSpy.mockClear();
        queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default' });
        return;
      }
      shouldExit = true;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: (isStarted) =>
        createRuntimeOverrideSynchronizers({
          agentTargetKey: 'agent:happier.agent.codex/codex',
          session,
          runtime: {
            setSessionMode: async () => {},
            setSessionModelSelection: async () => {},
            setSessionConfigOption: async () => {},
          },
          isStarted,
        }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenCalledTimes(2);
    expect(refreshSessionSnapshotSpy).toHaveBeenCalledTimes(1);
  });

  it('does not re-read the session snapshot for a metadata wake followed by a queued prompt', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    }));

    const queue = createModeQueue();
    let auditActive = false;
    let didQueuePrompt = false;
    const refreshSessionSnapshotSpy = vi.fn(async () => {});
    session.refreshSessionSnapshotFromServerBestEffort = refreshSessionSnapshotSpy;
    // Like the real session client: the wake resolves once per applied change, here a pushed
    // update followed by queued input; later waits stay parked.
    session.waitForMetadataUpdate = vi.fn(async () => {
      if (!auditActive || didQueuePrompt) return await new Promise<boolean>(() => {});
      didQueuePrompt = true;
      queue.push({ text: 'after metadata', localId: 'local-1' }, { permissionMode: 'default' });
      return true;
    });

    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    let shouldExit = false;
    const readySpy = vi.fn(() => {
      shouldExit = true;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: (isStarted) =>
        createRuntimeOverrideSynchronizers({
          agentTargetKey: 'agent:happier.agent.codex/codex',
          session,
          runtime: {
            setSessionMode: async () => {},
            setSessionModelSelection: async () => {},
            setSessionConfigOption: async () => {},
          },
          isStarted,
        }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      startRuntimeBeforeFirstPrompt: true,
      onAfterStart: () => {
        auditActive = true;
        refreshSessionSnapshotSpy.mockClear();
      },
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenCalledTimes(1);
    expect(refreshSessionSnapshotSpy).toHaveBeenCalledTimes(0);
  });

  it('applies a pushed metadata override while idle without re-reading the session snapshot it already holds', async () => {
    // The real session client emits `metadata-updated` only after the pushed (or tuple-refreshed)
    // state is applied to its snapshot, so the wake itself carries the data.
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }));
    const refreshes = vi.fn(async () => {});
    session.refreshSessionSnapshotFromServerBestEffort = refreshes;
    const waiters = new Set<(ok: boolean) => void>();
    session.waitForMetadataUpdate = vi.fn(async (signal?: AbortSignal) => await new Promise<boolean>((resolve) => {
      waiters.add(resolve);
      signal?.addEventListener('abort', () => { waiters.delete(resolve); resolve(false); }, { once: true });
    }));
    const pushMetadataOverride = () => {
      session.__setMetadata(createPromptLoopMetadata({
        permissionMode: 'default',
        permissionModeUpdatedAt: 0,
        acpSessionModeOverrideV1: { v: 1, updatedAt: 10, modeId: 'plan' },
      }));
      for (const resolve of [...waiters]) { waiters.delete(resolve); resolve(true); }
    };

    const queue = createModeQueue();
    const runtime = createRuntime() as any;
    queue.push({ text: 'first', localId: 'local-1' }, { permissionMode: 'default' });
    const abortController = new AbortController();
    let shouldExit = false;
    let refreshesAfterFirstTurn = -1;
    const applied = new Promise<void>((resolve) => {
      runtime.__setAppliedMode = (modeId: string) => {
        if (modeId !== 'plan') return;
        refreshesAfterFirstTurn = refreshes.mock.calls.length;
        shouldExit = true;
        abortController.abort();
        resolve();
      };
    });

    await Promise.race([
      runPermissionModePromptLoop({
        providerName: 'Test Provider',
        agentMessageType: 'qwen',
        explicitPermissionMode: undefined,
        session,
        messageQueue: queue,
        permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
        runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
        createOverrideSynchronizer: (isStarted) =>
          createRuntimeOverrideSynchronizers({
            agentTargetKey: 'agent:happier.agent.codex/codex',
            session,
            runtime: {
              setSessionMode: async (modeId: string) => { runtime.__setAppliedMode(modeId); },
              setSessionModelSelection: async () => {},
              setSessionConfigOption: async () => {},
            },
            isStarted,
          }),
        messageBuffer: new MessageBuffer(),
        shouldExit: () => shouldExit,
        getAbortSignal: () => abortController.signal,
        keepAlive: () => {},
        setThinking: () => {},
        sendReady: () => {
          refreshes.mockClear();
          setTimeout(pushMetadataOverride, 0);
        },
        currentPermissionModeUpdatedAt: 0,
        setCurrentPermissionMode: () => {},
        setCurrentPermissionModeUpdatedAt: () => {},
        formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
        registerProviderAcceptedEffect: () => undefined,
      }),
      applied,
    ]);

    expect(runtime.sendTurnPrompt).toHaveBeenCalledTimes(1);
    expect(refreshesAfterFirstTurn).toBe(0);
  });

  it('applies a metadata override projected after turn finalization but before the next metadata wait is armed', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    }));

    const queue = createModeQueue();
    queue.push({ text: 'first', localId: 'local-1' }, { permissionMode: 'default' });
    const runtime = createRuntime();

    const abortController = new AbortController();
    session.waitForMetadataUpdate = vi.fn(async (signal?: AbortSignal) => await new Promise<boolean>((resolve) => {
      signal?.addEventListener('abort', () => resolve(false), { once: true });
    }));

    const applied = createDeferred<void>();
    const setSessionConfigOption = vi.fn(async () => {
      applied.resolve();
      return { status: 'applied' as const };
    });
    let shouldExit = false;
    let projectedBetweenBoundaries = false;

    const loopPromise = runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn() } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: (isStarted) => createRuntimeOverrideSynchronizers({
        agentTargetKey: 'agent:happier.agent.grok/grok',
        session,
        runtime: {
          setSessionMode: async () => {},
          setSessionModelSelection: async () => {},
          setSessionConfigOption,
        },
        isStarted,
      }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => shouldExit,
      getAbortSignal: () => abortController.signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {},
      onAfterLoopBoundary: async ({ reason }) => {
        if (reason !== 'turn_completed' || projectedBetweenBoundaries) return;
        projectedBetweenBoundaries = true;
        await new Promise((resolve) => setTimeout(resolve, 0));
        session.__setMetadata(applyAcpConfigOptionIntentSessionMetadata(
          session.getMetadataSnapshot() ?? {},
          { v: 1, configId: 'reasoning_effort', value: 'medium', updatedAt: 10 },
        ) as PromptLoopMetadata);
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    try {
      await Promise.race([
        applied.promise,
        new Promise<never>((_, reject) => setTimeout(
          () => reject(new Error('Timed out waiting for the between-boundaries metadata override')),
          250,
        )),
      ]);
    } finally {
      shouldExit = true;
      abortController.abort();
      await loopPromise;
    }

    expect(setSessionConfigOption).toHaveBeenCalledWith('reasoning_effort', 'medium');
  });

  it('applies metadata overrides pushed during the turn before waiting again', async () => {
    const session = createPromptLoopSession();
    const initialMetadata = createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    });
    let serverMetadata: PromptLoopMetadata = initialMetadata;
    session.__setMetadata(initialMetadata);
    session.refreshSessionSnapshotFromServerBestEffort = vi.fn(async () => {});
    session.waitForMetadataUpdate = vi.fn(async () => serverMetadata !== initialMetadata);

    const queue = createModeQueue();
    const runtime = createRuntime() as any;
    let resolvePromptSend: (() => void) | undefined;
    const promptStarted = new Promise<void>((resolve) => {
      runtime.sendTurnPrompt = vi.fn(
        () =>
          new Promise<void>((sendResolve) => {
            resolvePromptSend = sendResolve;
            resolve();
          }),
      );
    });

    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'first', localId: 'local-1' }, { permissionMode: 'default' });

    const abortController = new AbortController();
    let shouldExit = false;
    let appliedModeId: string | null = null;
    let appliedModelId: string | null = null;
    const readySpy = vi.fn();

    const appliedPromise = new Promise<void>((resolve) => {
      const maybeResolve = () => {
        if (appliedModeId !== 'plan' || appliedModelId !== 'openai/gpt-5.2') return;
        shouldExit = true;
        abortController.abort();
        resolve();
      };

      runtime.__setAppliedMode = (modeId: string) => {
        appliedModeId = modeId;
        maybeResolve();
      };
      runtime.__setAppliedModel = (modelId: string) => {
        appliedModelId = modelId;
        maybeResolve();
      };
    });

    const loopPromise = runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: (isStarted) =>
        createRuntimeOverrideSynchronizers({
          agentTargetKey: 'agent:happier.agent.codex/codex',
          session,
          runtime: {
            setSessionMode: async (modeId: string) => {
              await new Promise((resolve) => setTimeout(resolve, 0));
              runtime.__setAppliedMode(modeId);
            },
            setSessionModelSelection: async (selection) => {
              await new Promise((resolve) => setTimeout(resolve, 0));
              runtime.__setAppliedModel(selection.modelId);
            },
            setSessionConfigOption: async () => {},
          },
          isStarted,
        }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => abortController.signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    await promptStarted;
    serverMetadata = createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
      acpSessionModeOverrideV1: { v: 1, updatedAt: 10, modeId: 'plan' },
      modelOverrideV1: { v: 1, updatedAt: 11, modelId: 'openai/gpt-5.2' },
    });
    session.__setMetadata(serverMetadata);
    const releasePromptSend = resolvePromptSend;
    if (!releasePromptSend) {
      throw new Error('Expected prompt send to be waiting');
    }
    releasePromptSend();

    await appliedPromise;
    await loopPromise;

    expect(runtime.sendTurnPrompt).toHaveBeenCalledTimes(1);
    expect(appliedModeId).toBe('plan');
    expect(appliedModelId).toBe('openai/gpt-5.2');
  });

  it('prepends appendSystemPrompt on the first fresh-session prompt only', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const providerAcceptance = createProviderAcceptanceHarness();
    runtime.sendTurnPrompt.mockImplementation(async (_prompt, meta) => {
      if (meta?.localId) providerAcceptance.accept(meta.localId);
    });
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default', appendSystemPrompt: 'APPEND' } as any);

    let shouldExit = false;
    let readyCount = 0;
    const readySpy = vi.fn(() => {
      readyCount += 1;
      if (readyCount === 1) {
        queue.push({ text: 'second', localId: 'local-2' }, { permissionMode: 'default', appendSystemPrompt: 'APPEND' } as any);
        return;
      }
      shouldExit = true;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue as any,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      resolveFreshSessionSystemPrompt: async ({ baseOverride }) => baseOverride === undefined ? 'FALLBACK' : baseOverride ?? '',
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: providerAcceptance.registerProviderAcceptedEffect,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(1, 'APPEND\n\nhello', localIdentityMeta('local-1'));
    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(2, 'second', localIdentityMeta('local-2'));
  });

  it('does not repeat the native-accepted startup plan when resuming an existing provider session', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const startupInstructions = { v: 1, id: 'happier.coding_session_plan', revision: 1, instructions: 'APPEND' } as const;
    const runtime = {
      ...createRuntime(),
      readSessionStartupInstructions: () => startupInstructions,
    };
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-1' }, { permissionMode: 'default', appendSystemPrompt: 'APPEND' } as any);

    let shouldExit = false;
    const readySpy = vi.fn(() => {
      shouldExit = true;
    });
    const onBeforeReset = vi.fn(async () => {});
    const onAfterReset = vi.fn(async () => {});
    const onAfterLoopBoundary = vi.fn(async () => {});

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue as any,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      initialResumeId: 'resume-1',
      readSessionPromptPlanDeliveryState: () => ({ startupInstructionsSupported: true, marker: startupInstructions }),
      resolveFreshSessionSystemPrompt: async ({ baseOverride }) => baseOverride === undefined ? 'FALLBACK' : baseOverride ?? '',
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('hello', localIdentityMeta('local-1'));
  });

  it('does not leak unsupported /compact commands as normal prompts', async () => {
    const session = createPromptLoopSession();
    const enqueueAgentMessageCommitted = vi.spyOn(session, 'enqueueAgentMessageCommitted');
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: '/compact keep latest task details', localId: 'local-compact' }, { permissionMode: 'default' });

    let shouldExit = false;
    const readySpy = vi.fn(() => {
      shouldExit = true;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.compactContext).toBeUndefined();
    expect(runtime.sendTurnPrompt).not.toHaveBeenCalled();
    expect(enqueueAgentMessageCommitted).toHaveBeenCalledWith(
      'qwen',
      expect.objectContaining({
        type: 'message',
        message: expect.stringContaining('/compact'),
      }),
      expect.objectContaining({ provenance: { kind: 'non_dependent', source: 'external' } }),
    );
    expect(readySpy).toHaveBeenCalledTimes(1);
  });

  it.each(['current_window', 'before_next_prompt'] as const)(
    'keeps one runtime across permission changes applied in %s', async timing => {
      const session = createPromptLoopSession();
      const queue = createModeQueue();
      const runtime = createRuntime();
      runtime.updateSessionRuntimeConfig.mockResolvedValue({ status: 'applied', timing });
      const permissionHandler = { setPermissionMode: vi.fn(), reset: vi.fn() };
      for (const [index, permissionMode] of (['default', 'read-only', 'yolo'] as const).entries()) {
        queue.push({ text: `prompt-${index}`, localId: `permission-${index}` }, { permissionMode });
      }
      let completed = 0;
      await runPermissionModePromptLoop({
        providerName: 'Test Provider', agentMessageType: 'codex', explicitPermissionMode: undefined,
        session, messageQueue: queue, runtime,
        permissionHandler, messageBuffer: new MessageBuffer(),
        createOverrideSynchronizer: () => ({ syncFromMetadata() {}, async flushPendingAfterStart() {} }),
        shouldExit: () => completed === 3, getAbortSignal: () => new AbortController().signal,
        keepAlive() {}, setThinking() {}, sendReady: () => { completed += 1; },
        currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode() {}, setCurrentPermissionModeUpdatedAt() {},
        formatPromptErrorMessage: String, registerProviderAcceptedEffect: () => undefined,
      });
      expect(runtime.sendTurnPrompt.mock.calls.map(([text]) => text)).toEqual(['prompt-0', 'prompt-1', 'prompt-2']);
      expect(runtime.updateSessionRuntimeConfig.mock.calls).toEqual([
        [{ permissionMode: 'default' }], [{ permissionMode: 'read-only' }], [{ permissionMode: 'yolo' }],
      ]);
      expect(runtime.resetOrDisposeRuntime).not.toHaveBeenCalled();
      expect(permissionHandler.reset).not.toHaveBeenCalled();
    },
  );

  it.each([
    { name: 'legacy permission update', outcome: undefined, appendSystemPrompt: undefined },
    { name: 'unsupported permission update', outcome: { status: 'unsupported' } as const, appendSystemPrompt: undefined },
    { name: 'restart-required permission update', outcome: { status: 'requires_restart' } as const, appendSystemPrompt: undefined },
    { name: 'permission update deferred past this prompt', outcome: { status: 'applied', timing: 'next_idle' } as const, appendSystemPrompt: undefined },
    { name: 'system-prompt change despite supported permission updates', outcome: { status: 'applied', timing: 'current_window' } as const, appendSystemPrompt: 'New instructions' },
  ])('restarts for $name and replays the pending message', async ({ outcome, appendSystemPrompt }) => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    runtime.updateSessionRuntimeConfig.mockResolvedValue(outcome);
    const messageBuffer = new MessageBuffer();
    const permissionReset = createDeferred<void>();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(() => permissionReset.promise),
    } as any;

    queue.push({ text: 'first', localId: 'local-3' }, { permissionMode: 'default' });
    queue.push({ text: 'second', localId: 'local-4' }, { permissionMode: 'read-only', appendSystemPrompt });

    let readyCount = 0;
    const readySpy = vi.fn(() => {
      readyCount += 1;
    });
    const onBeforeReset = vi.fn(async () => {});
    const onAfterReset = vi.fn(async () => {});
    const onAfterLoopBoundary = vi.fn(async () => {});

    const loop = runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => readyCount >= 2,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      onBeforeReset,
      onAfterReset,
      onAfterLoopBoundary,
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    await vi.waitFor(() => {
      expect(permissionHandler.reset).toHaveBeenCalledTimes(1);
    });
    expect(runtime.sendTurnPrompt).toHaveBeenCalledTimes(1);
    expect(runtime.resetOrDisposeRuntime).not.toHaveBeenCalled();
    permissionReset.resolve();
    await loop;

    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(1, 'first', localIdentityMeta('local-3'));
    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(2, 'second', localIdentityMeta('local-4'));
    expect(runtime.resetOrDisposeRuntime).toHaveBeenCalledTimes(1);
    expect(runtime.resetOrDisposeRuntime).toHaveBeenCalledWith(undefined, {
      kind: 'resume',
      providerSessionId: 'resume-from-runtime',
      importHistory: false,
      admittedPermissionMode: 'read-only',
    });
    expect(onBeforeReset).toHaveBeenCalledWith({ reason: 'mode_change' });
    expect(onAfterReset).toHaveBeenCalledWith({ reason: 'mode_change' });
    expect(onAfterLoopBoundary).toHaveBeenCalledWith({ reason: 'mode_change_reset' });
  });

  it('restarts for new instructions with the next message when the Agent refused that restart before', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    runtime.resetOrDisposeRuntime.mockRejectedValueOnce(new Error('not now'));
    const instructed = { permissionMode: 'default' as const, appendSystemPrompt: 'New instructions' };
    queue.push({ text: 'first', localId: 'local-1' }, { permissionMode: 'default' });
    let readyCount = 0;

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler: { setPermissionMode: vi.fn(), reset: vi.fn(async () => {}) } as any,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(),
      shouldExit: () => readyCount >= 3,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        readyCount += 1;
        if (readyCount === 1) queue.push({ text: 'refused', localId: 'local-2' }, instructed);
        if (readyCount === 2) queue.push({ text: 'next', localId: 'local-3' }, instructed);
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt.mock.calls.map(([text]) => text)).toEqual(['first', 'next']);
    // The Agent only gets instructions when it is opened, so the next message has to open it again.
    expect(runtime.resetOrDisposeRuntime).toHaveBeenCalledTimes(2);
  });

  it('keeps a Session answer when a permission mode change restarts the Agent, and forgets it on /clear', async () => {
    setActiveAccountSettingsSnapshot({ scopeKey: 'prompt-loop-test', source: 'network', settingsVersion: 1, settings: accountSettingsParse({}),
      rawSettings: {}, settingsSecretsReadKeys: [], loadedAtMs: 1,
      promptLibraryCatalog: { status: 'ready', rows: [], tombstones: [], diagnostics: [] } });
    onTestFinished(() => resetActiveAccountSettingsSnapshotForTests());
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0 }));
    const queue = createModeQueue();
    const runtime = createRuntime();
    const rpc = new ServerBoundPermissionRpcHandlerManager(session.sessionId);
    const permissionHandler = new ProviderEnforcedPermissionHandler(
      Object.assign(session, { rpcHandlerManager: rpc as never }), { logPrefix: '[Test]' });
    const asked: string[] = [];
    const answers: string[] = [];
    // The Agent process is the boundary: every message makes it ask for the same command.
    runtime.sendTurnPrompt = vi.fn(async (text: string) => {
      const answer = permissionHandler.handleToolCall(`ask-${text}`, 'Bash', { command: 'touch note.txt' });
      let settled = false;
      void answer.then(() => { settled = true; });
      const isOpen = () => Boolean(session.getAgentStateSnapshot()?.requests?.[`ask-${text}`]);
      await vi.waitFor(() => expect(settled || isOpen()).toBe(true));
      if (isOpen()) {
        asked.push(text);
        await rpc.handlers.get('permission')?.(text === 'first'
          ? { id: `ask-${text}`, approved: true, decision: 'approved_for_session' }
          : { id: `ask-${text}`, approved: false, decision: 'denied' });
      }
      answers.push((await answer).decision);
    });
    queue.push({ text: 'first', localId: 'first' }, { permissionMode: 'default' });
    queue.push({ text: 'reading', localId: 'reading' }, { permissionMode: 'read-only' });
    queue.push({ text: 'back', localId: 'back' }, { permissionMode: 'default' });
    queue.pushIsolate({ text: '/clear', localId: 'clear' }, { permissionMode: 'default' });
    queue.push({ text: 'cleared', localId: 'cleared' }, { permissionMode: 'default' });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider', agentMessageType: 'qwen', explicitPermissionMode: undefined,
      session, messageQueue: queue, permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer: new MessageBuffer(), shouldExit: () => runtime.sendTurnPrompt.mock.calls.length >= 4,
      getAbortSignal: () => new AbortController().signal, keepAlive: () => {}, setThinking: () => {}, sendReady: () => {},
      currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode: () => {}, setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`, registerProviderAcceptedEffect: () => undefined,
    });

    // Two mode changes and one /clear each replaced the Agent.
    expect(runtime.resetOrDisposeRuntime).toHaveBeenCalledTimes(3);
    expect(asked).toEqual(['first', 'reading', 'cleared']);
    expect(answers).toEqual(['approved_for_session', 'denied', 'approved_for_session', 'denied']);
  });

  it('drops vendor resume when permission settings change on a runtime that requires a fresh session', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    runtime.shouldResumeAfterPermissionModeChange = vi.fn(() => false);
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'first', localId: 'local-3b' }, { permissionMode: 'default' });
    queue.push({ text: 'second', localId: 'local-4b' }, { permissionMode: 'read-only' });

    let readyCount = 0;
    const readySpy = vi.fn(() => {
      readyCount += 1;
    });

    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => readyCount >= 2,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: readySpy,
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(1, 'first', localIdentityMeta('local-3b'));
    expect(runtime.sendTurnPrompt).toHaveBeenNthCalledWith(2, 'second', localIdentityMeta('local-4b'));
    expect(runtime.resetOrDisposeRuntime).toHaveBeenCalledTimes(1);
    expect(runtime.resetOrDisposeRuntime).toHaveBeenCalledWith(undefined, {
      kind: 'create',
      admittedPermissionMode: 'read-only',
    });
  });

  it('disables ACP replay history import when resuming a forked session (acp_fork_latest)', async () => {
    const session = createPromptLoopSession();
    session.__setMetadata({
      ...createPromptLoopMetadata(),
      forkV1: {
        v: 1,
        parentSessionId: 'sess_parent',
        parentCutoffSeqInclusive: 19,
        createdAtMs: 1,
        strategy: 'acp_fork_latest',
      },
    });
    const queue = createModeQueue();
    const runtime = createRuntime();
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-fork' }, { permissionMode: 'default' });

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      initialResumeId: 'resume-id',
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('hello', localIdentityMeta('local-fork'));
  });

  it('keeps a generic initial-resume turn failure on the ordinary loop path', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    runtime.sendTurnPrompt = vi.fn(async () => {
      throw new Error('resume failed');
    });
    runtime.waitForTurnCompletion = vi.fn(async () => {
      throw new Error('flush failed');
    }) as any;
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;
    const onStrictInitialResumeFailure = vi.fn(async () => undefined);

    queue.push({ text: 'hello', localId: 'local-6' }, { permissionMode: 'default' });

    let shouldExit = false;
    await expect((runPermissionModePromptLoop as unknown as (params: any) => Promise<void>)({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      initialResumeId: 'resume-id',
      strictInitialResume: true,
      onStrictInitialResumeFailure,
      formatPromptErrorMessage: (error: unknown) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: createProviderAcceptanceHarness().registerProviderAcceptedEffect,
    })).resolves.toBeUndefined();

    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('hello', localIdentityMeta('local-6'));
    expect(onStrictInitialResumeFailure).not.toHaveBeenCalled();
    expect(messageBuffer.getMessages()).not.toContainEqual(expect.objectContaining({
      content: expect.stringContaining('Resume failed; cannot continue'),
    }));
  });

  it('surfaces a generic completion failure without invalidating the requested native identity', async () => {
    // Prompt transport and a later generic completion error say nothing about
    // whether this particular provider identity was accepted. Only a provider
    // classified identity mismatch may invalidate the local native-return
    // record; otherwise a transient turn failure would erase continuity.
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    }));
    expect(session.__getMetadata()?.replaySeedV1).toBeUndefined();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const identityMismatch = new Error('requested provider session did not resume');
    let shouldExit = false;
    runtime.sendTurnPrompt = vi.fn(async () => undefined);
    runtime.waitForTurnCompletion = vi.fn(async () => {
      shouldExit = true;
      throw identityMismatch;
    }) as any;
    const onStrictInitialResumeFailure = vi.fn(async () => undefined);
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-strict-completion' }, { permissionMode: 'default' });

    const outcome = await (runPermissionModePromptLoop as unknown as (params: any) => Promise<void>)({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      initialResumeId: 'resume-id',
      strictInitialResume: true,
      onStrictInitialResumeFailure,
      formatPromptErrorMessage: (error: unknown) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: createProviderAcceptanceHarness().registerProviderAcceptedEffect,
    });

    expect(outcome).toBeUndefined();
    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith('hello', localIdentityMeta('local-strict-completion'));
    expect(onStrictInitialResumeFailure).not.toHaveBeenCalled();
  });

  it('invalidates a provider-classified native identity mismatch after prompt acceptance', async () => {
    const session = createPromptLoopSession();
    const queue = createModeQueue();
    const runtime = createRuntime();
    const identityMismatch = Object.assign(
      new Error('requested provider session did not resume'),
      { happierNativeResumeIdentityMismatch: true },
    );
    let shouldExit = false;
    runtime.sendTurnPrompt = vi.fn(async () => undefined);
    runtime.waitForTurnCompletion = vi.fn(async () => {
      shouldExit = true;
      throw identityMismatch;
    }) as any;
    const onStrictInitialResumeFailure = vi.fn(async () => undefined);
    const messageBuffer = new MessageBuffer();
    const permissionHandler = {
      setPermissionMode: vi.fn(),
      reset: vi.fn(),
    } as any;

    queue.push({ text: 'hello', localId: 'local-strict-mismatch' }, { permissionMode: 'default' });

    const error = await (runPermissionModePromptLoop as unknown as (params: any) => Promise<void>)({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      initialResumeId: 'resume-id',
      strictInitialResume: true,
      onStrictInitialResumeFailure,
      formatPromptErrorMessage: (error: unknown) => `Error: ${String(error)}`,
    }).catch((caught: unknown) => caught as Error);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe('StrictInitialResumeError');
    expect((error as Error & { cause?: unknown }).cause).toBe(identityMismatch);
    expect(onStrictInitialResumeFailure).toHaveBeenCalledWith({
      resumeId: 'resume-id',
      error: identityMismatch,
    });
  });

  it('resolves composer references into provider context at the dispatch choke point (EU-5, R-10)', async () => {
    // The wiring gate. The resolver being correct in isolation proves nothing if dispatch
    // never calls it, and a `structuredInput` pass-through is exactly the shape that looks
    // right while carrying identity-only references no provider can use.
    const session = createPromptLoopSession();
    session.__setMetadata(createPromptLoopMetadata({
      permissionMode: 'default',
      permissionModeUpdatedAt: 0,
    }));
    const queue = createModeQueue();
    const runtime = createRuntime() as ReturnType<typeof createRuntime> & {
      listSkills?: () => Promise<unknown>;
      listVendorPlugins?: () => Promise<unknown>;
      resolveComposerReference?: StructuredInputComposerReferenceResolver['resolve'];
    };
    runtime.listSkills = vi.fn(async () => ({
      skills: [{
        name: 'review',
        displayName: 'Review',
        path: '/w/.codex/skills/review/SKILL.md',
        enabled: true,
        origin: 'codex_native',
      }],
    }));
    runtime.listVendorPlugins = vi.fn(async () => ({
      vendorPlugins: [{
        vendorPluginRef: 'plugin://linear@happier',
        name: 'linear',
        displayName: 'Linear',
        installed: true,
        enabled: true,
      }],
    }));
    runtime.resolveComposerReference = vi.fn(async () => ({
      id: 'issue:42',
      label: 'Issue 42 (current)',
      description: 'Fresh issue summary',
      context: 'The issue is ready for review.',
    }));
    const messageBuffer = new MessageBuffer();
    const permissionHandler = { setPermissionMode: vi.fn(), reset: vi.fn() } as any;

    queue.push({
      text: 'run $review with @linear on @issue',
      localId: 'local-1',
      structuredInput: {
        v: 1,
        mentions: [
          {
            kind: MENTION_KIND_V1.skill,
            ref: buildMentionRefForKindV1(MENTION_KIND_V1.skill, 'vendor:codex:review'),
            token: '$review',
            start: 4,
            end: 11,
          },
          {
            kind: MENTION_KIND_V1.vendorPlugin,
            ref: buildMentionRefForKindV1(MENTION_KIND_V1.vendorPlugin, 'plugin://linear@happier'),
            token: '@linear',
            start: 17,
            end: 24,
          },
          {
            ...buildComposerReferenceMentionPayloadV1({
              reference: { pluginId: 'acme.issues', localId: 'issues' },
              candidate: { id: 'issue:42', label: 'Issue 42' },
            }),
            token: '@issue',
            start: 28,
            end: 34,
          },
        ],
      },
    }, { permissionMode: 'default' });

    let shouldExit = false;
    await runPermissionModePromptLoop({
      providerName: 'Test Provider',
      agentMessageType: 'qwen',
      explicitPermissionMode: undefined,
      session,
      messageQueue: queue,
      permissionHandler,
      runtime: runtime as unknown as Parameters<typeof runPermissionModePromptLoop>[0]['runtime'],
      createOverrideSynchronizer: () => ({ syncFromMetadata: () => {}, flushPendingAfterStart: async () => {} }),
      messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => new AbortController().signal,
      keepAlive: () => {},
      setThinking: () => {},
      sendReady: () => {
        shouldExit = true;
      },
      currentPermissionModeUpdatedAt: 0,
      setCurrentPermissionMode: () => {},
      setCurrentPermissionModeUpdatedAt: () => {},
      formatPromptErrorMessage: (error) => `Error: ${String(error)}`,
      registerProviderAcceptedEffect: () => undefined,
    });

    expect(runtime.resolveComposerReference).toHaveBeenCalledWith({
      reference: { pluginId: 'acme.issues', localId: 'issues' },
      candidateId: 'issue:42',
      signal: expect.any(AbortSignal),
    });
    expect(runtime.sendTurnPrompt).toHaveBeenCalledTimes(1);
    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith(expect.stringContaining('run $review with @linear on @issue'), {
      ...localIdentityMeta('local-1'),
      structuredInput: {
        v: 1,
        skillMentions: [{
          id: 'vendor:codex:review',
          idSource: 'generated',
          name: 'review',
          path: '/w/.codex/skills/review/SKILL.md',
          displayName: 'Review',
          origin: 'vendor',
          backendId: 'codex',
        }],
        vendorPluginMentions: [{ vendorPluginRef: 'plugin://linear@happier', label: 'Linear' }],
      },
    });
    expect(runtime.sendTurnPrompt).toHaveBeenCalledWith(expect.stringContaining('<happier_references v="1">'), expect.anything());
    expect(JSON.stringify(runtime.sendTurnPrompt.mock.calls[0]?.[1])).not.toContain('The issue is ready for review.');
  });

});
