import { describe, expect, it, vi } from 'vitest';
import { setImmediate } from 'node:timers/promises';

import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import type { Metadata } from '@/api/types';
import type { NormalizedRuntimeIdentityPublicationV1 } from '@/agent/runtime/events/createNormalizedRuntimeEventWriter';
import { createSessionOwnerMetadataV1, SessionOwnerMetadataV1Schema } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { readRuntimeDescriptorV1 } from '@happier-dev/protocol/sessions/metadata/runtimeDescriptorV1';
import { readSessionCapabilityAgentFactsV1 } from '@happier-dev/protocol/reach/capabilityApplyTimingV1';
import { createCliRuntimeSessionStateBridge } from '@/agent/runtime/state/bridge';
import { createAgentSessionRuntimeEventStream } from '@happier-dev/agent-session-host/agentSessionRuntimeEventStream';

import { applySessionOwnerRuntimeFacts, SessionOwnerRuntimeFactsSchema, type SessionOwnerRuntimeFacts } from './ownerRuntimeFacts';
import { subscribeSessionRuntimePublicationToMetadata } from './subscription';

type RuntimePublicationMetadata = Metadata & Readonly<{
  runtimeDescriptorV1?: unknown;
  agentRuntimeDescriptorV1?: unknown;
  agentRuntimeCapabilitiesV1?: unknown;
  agentRuntimeFacetsV1?: unknown;
}>;

function createRuntimePublicationMetadata(
  overrides?: Partial<RuntimePublicationMetadata>,
): RuntimePublicationMetadata {
  return {
    ...createTestMetadata(),
    ...overrides,
  };
}

type IdentityPublicationHandler = (publication: NormalizedRuntimeIdentityPublicationV1) => void;

function createHarness(options?: Readonly<{ providerSessionId?: string | null }>) {
  let identityHandler: IdentityPublicationHandler | null = null;

  const session = {
    sessionId: 'session-1',
    updateMetadata: vi.fn(async (updater: (metadata: RuntimePublicationMetadata) => RuntimePublicationMetadata) => {
      void updater(createRuntimePublicationMetadata());
    }),
  };
  const sessionState = {
    writeHappierField: vi.fn(async (): Promise<
      | { ok: true; version: number }
      | { ok: false; reason: 'unknown_error' }
    > => ({ ok: true, version: 1 })),
  };
  const runtime = {
    readSessionIdentity: vi.fn(() => ({ sessionId: options?.providerSessionId ?? null })),
    subscribeRuntimeIdentityPublication: vi.fn((handler: IdentityPublicationHandler) => {
      identityHandler = handler;
      return () => {
        if (identityHandler === handler) {
          identityHandler = null;
        }
      };
    }),
  };

  return {
    session,
    sessionState,
    runtime,
    publish(publication: NormalizedRuntimeIdentityPublicationV1) {
      identityHandler?.(publication);
    },
  };
}

describe('subscribeSessionRuntimePublicationToMetadata', () => {
  it.each(['publish', 'runtime-ended', 'dispose'] as const)(
    'settles a native Fork awaiting its first identity (%s)',
    async outcome => {
      const { session, runtime } = createHarness();
      const stream = createAgentSessionRuntimeEventStream();
      let metadata = createTestMetadata();
      const state = createCliRuntimeSessionStateBridge({
        session, credentials: { token: 'test-home', encryption: null },
        metadataPort: { update: async (_sessionId, updater) => {
          metadata = createTestMetadata(updater(metadata));
          return { ok: true, version: 1 };
        } },
      });
      const publication = subscribeSessionRuntimePublicationToMetadata({
        session, sessionState: state.engine, runtime, providerSessionMetadataKey: 'claudeSessionId',
      });
      const controller = new AbortController();
      try {
        const stamp = { sequence: 1, sessionId: session.sessionId, emittedAtMs: 1 };
        if (outcome === 'publish') {
          await stream.publish({ ...stamp, kind: 'provider-session-id', providerSessionId: 'native-fork-child' });
        }
        // The Agent's opening event is buffered before watch and drains asynchronously.
        stream.watch(publication.observeRuntimeEvent);
        const waiting = publication.waitForProviderSessionIdPublication(null, controller.signal);
        let settled = false;
        void waiting.then(() => { settled = true; }, () => { settled = true; });
        if (outcome === 'publish') {
          await waiting;
          expect(metadata.claudeSessionId).toBe('native-fork-child');
        } else {
          await setImmediate();
          expect(settled).toBe(false);
          if (outcome === 'runtime-ended') {
            await stream.publish({ ...stamp, kind: 'runtime-ended', cause: 'processExited', retryable: false });
          } else {
            publication();
          }
          await expect(waiting).rejects.toMatchObject({ code: 'native_agent_identity_publication_unavailable' });
        }
      } finally {
        controller.abort();
        publication();
        await stream.dispose();
      }
    },
  );

  it('waits for the current matched native identity when its transcript path is promoted during publication', async () => {
    const harness = createHarness();
    const writes: Array<{ finish: () => void; completed: Promise<void> }> = [];
    let metadata = createTestMetadata({ flavor: 'claude' });
    const state = createCliRuntimeSessionStateBridge({
      session: harness.session, credentials: { token: 'guest-home', encryption: null },
      // Metadata persistence is the boundary: identity binding, state updates,
      // and the publication wait use their production implementations.
      metadataPort: { update: async (_sessionId, updater) => {
        let finish!: () => void;
        const completed = new Promise<void>(resolve => { finish = resolve; });
        writes.push({ finish, completed });
        await completed;
        metadata = createTestMetadata(updater(metadata));
        return { ok: true, version: writes.length };
      } },
    });
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session, sessionState: state.engine, runtime: harness.runtime,
      providerSessionMetadataKey: 'claudeSessionId',
    });
    const controller = new AbortController();
    const outcomes: string[] = [];
    try {
      publication.observeRuntimeEvent({ kind: 'provider-session-id', sequence: 1,
        sessionId: 'session-1', emittedAtMs: 1, providerSessionId: 'native-session' });
      const waiting = publication.waitForProviderSessionIdPublication('native-session', controller.signal);
      void waiting.then(() => outcomes.push('published'), () => outcomes.push('refused'));
      publication.observeRuntimeEvent({ kind: 'provider-session-id', sequence: 2,
        sessionId: 'session-1', emittedAtMs: 2, providerSessionId: 'native-session',
        nativeSessionLogPath: '/native/session.jsonl' });
      expect(writes).toHaveLength(2);
      writes[0]!.finish();
      await setImmediate();
      expect(outcomes).toEqual([]);
      writes[1]!.finish();
      await waiting;
      expect(outcomes).toEqual(['published']);
      expect(metadata).toMatchObject({ claudeSessionId: 'native-session', claudeTranscriptPath: '/native/session.jsonl' });
    } finally {
      controller.abort();
      for (const write of writes) write.finish();
      publication();
    }
  });

  it.each(['before announcement', 'during first write'] as const)(
    'admits an exact source follow after Home recovers when it asked %s',
    async (when) => {
      const harness = createHarness();
      const homeSaving = new Set<() => void>();
      let metadata = createTestMetadata({ flavor: 'claude' });
      let available = false;
      const session = { ...harness.session, subscribeToHomeSaving(listener: () => void) {
        homeSaving.add(listener);
        return () => { homeSaving.delete(listener); };
      } };
      const { engine } = createCliRuntimeSessionStateBridge({
        session, credentials: { token: 'test-home', encryption: null },
        metadataPort: { update: async (_sessionId, updater) => {
          if (!available) return { ok: false, reason: 'unknown_error' };
          metadata = createTestMetadata(updater(metadata));
          return { ok: true, version: 1 };
        } },
      });
      const publication = subscribeSessionRuntimePublicationToMetadata({
        session, sessionState: engine, runtime: harness.runtime, providerSessionMetadataKey: 'claudeSessionId',
      });
      const observe = () => publication.observeRuntimeEvent({ kind: 'provider-session-id', sequence: 1,
        sessionId: session.sessionId, emittedAtMs: 1, providerSessionId: 'native-session',
        nativeSessionLogPath: '/native/session.jsonl' });
      const controller = new AbortController();
      try {
        if (when === 'during first write') observe();
        const waiting = publication.waitForProviderSessionIdPublication('native-session', controller.signal);
        let outcome: 'admitted' | 'refused' | undefined;
        void waiting.then(() => { outcome = 'admitted'; }, () => { outcome = 'refused'; });
        if (when === 'before announcement') {
          await setImmediate();
          expect(outcome).toBeUndefined();
          observe();
        }
        await setImmediate();
        expect(metadata.claudeSessionId).toBeUndefined();
        expect(outcome).toBeUndefined();

        available = true;
        for (const listener of homeSaving) listener();
        await waiting;
        expect(metadata).toMatchObject({ claudeSessionId: 'native-session', claudeTranscriptPath: '/native/session.jsonl' });
      } finally {
        controller.abort();
        publication();
      }
    },
  );

  it('fences lifecycle events after metadata observation is disposed', () => {
    const harness = createHarness({ providerSessionId: 'initial-native-session' });
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session, sessionState: harness.sessionState, runtime: harness.runtime,
    });
    expect(harness.sessionState.writeHappierField).toHaveBeenCalledTimes(1);
    publication();
    publication.observeRuntimeEvent({ kind: 'provider-session-id', providerSessionId: 'late-native-session',
      sessionId: harness.session.sessionId, sequence: 1, emittedAtMs: 1 });
    expect(harness.sessionState.writeHappierField).toHaveBeenCalledTimes(1);
  });

  it.each(['commit', 'refuse', 'abort', 'supersede'] as const)('waits for its exact native identity write before source follow (%s)', async outcome => {
    const harness = createHarness();
    let finishWrite!: () => void;
    const writing = new Promise<void>(resolve => { finishWrite = resolve; });
    let metadata = createTestMetadata({ flavor: 'claude' });
    const sessionState = createCliRuntimeSessionStateBridge({
      session: harness.session, credentials: { token: 'test-home', encryption: null },
      // Home metadata persistence is the system boundary; the state engine,
      // identity binding and subscriber all run unchanged beneath it.
      metadataPort: { update: async (_sessionId, updater) => {
        await writing;
        if (outcome === 'refuse') return { ok: false, reason: 'unknown_error' };
        metadata = createTestMetadata(updater(metadata));
        return { ok: true, version: 1 };
      } },
    }).engine;
    const subscription = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session, sessionState, runtime: harness.runtime, providerSessionMetadataKey: 'claudeSessionId',
    });
    const controller = new AbortController();
    try {
      subscription.observeRuntimeEvent({ kind: 'provider-session-id', sequence: 1, sessionId: 'session-1', emittedAtMs: 1,
        providerSessionId: 'native-session', nativeSessionLogPath: '/native/session.jsonl' });
      let settled = false;
      const waiting = subscription.waitForProviderSessionIdPublication('native-session', controller.signal);
      void waiting.then(() => { settled = true; }, () => { settled = true; });
      await setImmediate();
      expect(settled).toBe(false);
      expect(metadata.claudeSessionId).toBeUndefined();
      if (outcome === 'abort') {
        const reason = new Error('follow invocation retired');
        controller.abort(reason);
        await expect(waiting).rejects.toBe(reason);
      } else {
        if (outcome === 'supersede') subscription.observeRuntimeEvent({ kind: 'provider-session-id', sequence: 2,
          sessionId: 'session-1', emittedAtMs: 2, providerSessionId: 'successor-session' });
        finishWrite();
        if (outcome === 'commit') {
          await waiting;
          expect(metadata).toMatchObject({ claudeSessionId: 'native-session', claudeTranscriptPath: '/native/session.jsonl' });
        } else {
          await expect(waiting).rejects.toMatchObject({ code: 'native_agent_identity_publication_unavailable',
            ...(outcome === 'refuse' ? { cause: { ok: false, reason: 'unknown_error' } } : {}) });
        }
      }
    } finally { finishWrite(); subscription(); }
  });
  it('contains a refused capability metadata transport publication and accepts a later native publication', async () => {
    const harness = createHarness();
    let metadata = createRuntimePublicationMetadata();
    let refused = false;
    const session = { ...harness.session, updateMetadata: async (updater: (metadata: Metadata) => Metadata) => {
      if (!refused) { refused = true; throw new Error('metadata transport refused'); }
      metadata = updater(metadata);
    } };
    const unhandled: unknown[] = [];
    const observeUnhandled = (error: unknown) => { unhandled.push(error); };
    process.on('unhandledRejection', observeUnhandled);
    const facts = { vendorResume: 'unsupported', skillsLiveReload: 'supported' } as const;
    const unsubscribe = subscribeSessionRuntimePublicationToMetadata({ session,
      sessionState: harness.sessionState, runtime: harness.runtime as never, capabilitySelection: facts });
    try {
      await setImmediate();
      harness.publish({ fact: 'runtimeCapabilities', value: { localControl: { supported: false } } });
      await setImmediate();
      expect(readSessionCapabilityAgentFactsV1(metadata)).toEqual(facts);
      expect(unhandled).toEqual([]);
    } finally { unsubscribe(); process.off('unhandledRejection', observeUnhandled); }
  });
  it('publishes the synchronous startup capability and facet snapshots in one owner tuple', () => {
    const harness = createHarness();
    const writes: RuntimePublicationMetadata[] = [];
    let metadata = createRuntimePublicationMetadata();
    harness.session.updateMetadata.mockImplementation(async updater => {
      metadata = updater(metadata);
      writes.push(metadata);
    });
    const nativeCapabilities = { localControl: { supported: false } };
    const facets = { v: 1, transcriptSource: { supported: true, followLeaseSupported: true } } as const;
    const facts = { vendorResume: 'unsupported', skillsLiveReload: 'supported' } as const;
    const subscribe = harness.runtime.subscribeRuntimeIdentityPublication.getMockImplementation()!;
    harness.runtime.subscribeRuntimeIdentityPublication.mockImplementation(handler => {
      const unsubscribe = subscribe(handler);
      handler({ fact: 'runtimeCapabilities', value: nativeCapabilities });
      handler({ fact: 'runtimeFacets', value: facets });
      return unsubscribe;
    });
    const stop = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session, sessionState: harness.sessionState, runtime: harness.runtime,
      capabilitySelection: facts,
    });
    try {
      expect(writes).toEqual([expect.objectContaining({
        agentRuntimeCapabilitiesV1: { ...nativeCapabilities, capabilitySelection: facts },
        agentRuntimeFacetsV1: facets,
      })]);
      const updatedFacets = { v: 1 } as const;
      harness.publish({ fact: 'runtimeFacets', value: updatedFacets });
      expect(writes).toHaveLength(2);
      expect(writes[1]?.agentRuntimeFacetsV1).toEqual(updatedFacets);
      expect(readSessionCapabilityAgentFactsV1(writes[1])).toEqual(facts);
    } finally { stop(); }
  });

  it('publishes the other capabilities of an Agent that can continue background work by itself', () => {
    const harness = createHarness();
    let metadata = createRuntimePublicationMetadata();
    harness.session.updateMetadata.mockImplementation(async updater => { metadata = updater(metadata); });
    const stop = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session, sessionState: harness.sessionState, runtime: harness.runtime,
    });
    try {
      // The Agent tells its host this; it is no fact of the Session.
      harness.publish({ fact: 'runtimeCapabilities', value: {
        localControl: { supported: false }, providerContinuations: { supported: true },
      } });
      expect(metadata).toMatchObject({ agentRuntimeCapabilitiesV1: { localControl: { supported: false } } });
      expect(metadata).not.toHaveProperty('agentRuntimeCapabilitiesV1.providerContinuations');
    } finally { stop(); }
  });

  it('publishes the protected startup capability and facet snapshots through daemon custody', async () => {
    const harness = createHarness({ providerSessionId: 'native-open' });
    const nativeCapabilities = { localControl: { supported: false } };
    const facets = { v: 1, transcriptSource: { supported: true, followLeaseSupported: true } } as const;
    const selection = { vendorResume: 'unsupported', skillsLiveReload: 'supported' } as const;
    const subscribe = harness.runtime.subscribeRuntimeIdentityPublication.getMockImplementation()!;
    harness.runtime.subscribeRuntimeIdentityPublication.mockImplementation(handler => {
      const stop = subscribe(handler);
      handler({ fact: 'runtimeCapabilities', value: nativeCapabilities });
      handler({ fact: 'runtimeFacets', value: facets });
      return stop;
    });
    const writes: Metadata[] = [];
    let metadata: Metadata = createRuntimePublicationMetadata();
    const publishOwnerRuntimeFacts = async (facts: SessionOwnerRuntimeFacts) => {
      metadata = applySessionOwnerRuntimeFacts(metadata, SessionOwnerRuntimeFactsSchema.parse(facts));
      writes.push(metadata);
    };
    const params = {
      session: harness.session, sessionState: harness.sessionState, runtime: harness.runtime,
      publishOwnerMetadata: false, daemonOpenIdentityPublication: 'create' as const,
      capabilitySelection: selection, publishOwnerRuntimeFacts,
    };
    const stop = subscribeSessionRuntimePublicationToMetadata(params);
    try {
      await setImmediate();
      expect(writes).toEqual([expect.objectContaining({
        agentRuntimeCapabilitiesV1: { ...nativeCapabilities, capabilitySelection: selection },
        agentRuntimeFacetsV1: facets,
      })]);
      harness.publish({ fact: 'runtimeCapabilities', value: { localControl: { supported: true } } });
      await setImmediate();
      expect(writes[1]).toMatchObject({
        agentRuntimeCapabilitiesV1: { localControl: { supported: true }, capabilitySelection: selection },
        agentRuntimeFacetsV1: facets,
      });
      expect(harness.session.updateMetadata).not.toHaveBeenCalled();
      expect(harness.sessionState.writeHappierField).not.toHaveBeenCalled();
    } finally { stop(); }
  });

  it('keeps host-resolved capability apply facts through native capability publications and strict owner envelopes', async () => {
    const harness = createHarness();
    const updates: RuntimePublicationMetadata[] = [];
    let metadata = createRuntimePublicationMetadata();
    harness.session.updateMetadata.mockImplementation(async updater => { metadata = updater(metadata); updates.push(metadata); });
    const facts = { vendorResume: 'unsupported', skillsLiveReload: 'supported' } as const;
    const unsubscribe = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session, sessionState: harness.sessionState, runtime: harness.runtime as never,
      capabilitySelection: facts,
    });
    harness.publish({ fact: 'runtimeCapabilities', value: { localControl: { supported: false },
      capabilitySelection: { vendorResume: 'supported', skillsLiveReload: 'unsupported' } } });
    await Promise.resolve();
    expect(readSessionCapabilityAgentFactsV1(metadata)).toEqual(facts);
    expect(metadata.agentRuntimeCapabilitiesV1).toMatchObject({ localControl: { supported: false } });
    const owner = createSessionOwnerMetadataV1({ metadata });
    if (!owner.ok) throw new Error(`Published capability facts rejected: ${JSON.stringify(owner)}`);
    expect(SessionOwnerMetadataV1Schema.parse(owner.ownerMetadata)).toEqual(owner.ownerMetadata);
    expect(updates.length).toBeGreaterThan(0);
    unsubscribe();
  });
  it('publishes the runtime provider session identity through the declared vendor metadata field', () => {
    const harness = createHarness({ providerSessionId: 'grok-provider-session-1' });
    subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: 'grokSessionId',
    });

    expect(harness.sessionState.writeHappierField).toHaveBeenCalledWith({
      sessionId: 'session-1',
      fieldId: 'identity.providerSessionId',
      value: {
        metadataKey: 'grokSessionId',
        value: 'grok-provider-session-1',
        // Explicit: an id published with no log path CLEARS any stale slot.
        nativeSessionLogPath: null,
      },
      reason: 'reconciliation',
      metadataReason: 'runtime-provider-session-id',
      mirrorToProvider: false,
    });
  });

  it('publishes canonical provider-session-id events through the declared vendor metadata field', () => {
    const harness = createHarness();
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: 'grokSessionId',
    });

    publication.observeRuntimeEvent({
      kind: 'provider-session-id',
      sequence: 1,
      sessionId: 'session-1',
      emittedAtMs: 1,
      providerSessionId: 'grok-provider-session-1',
    });

    expect(harness.sessionState.writeHappierField).toHaveBeenCalledWith({
      sessionId: 'session-1',
      fieldId: 'identity.providerSessionId',
      value: {
        metadataKey: 'grokSessionId',
        value: 'grok-provider-session-1',
        // Explicit: an id published with no proof CLEARS any stale proof slot.
        nativeSessionLogPath: null,
      },
      reason: 'reconciliation',
      metadataReason: 'runtime-provider-session-id',
      mirrorToProvider: false,
    });
  });

  it('publishes an opaque provider session id byte-exact', () => {
    // The Agent minted these bytes; whitespace, newline and base64 punctuation
    // are identity. Publishing a trimmed value makes the successor runtime ask
    // the Agent for a session it never issued.
    const opaqueProviderSessionId = '  provider\nses/AB+cd==  ';
    const harness = createHarness({ providerSessionId: opaqueProviderSessionId });
    subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: 'grokSessionId',
    });

    expect(harness.sessionState.writeHappierField).toHaveBeenCalledWith(
      expect.objectContaining({
        fieldId: 'identity.providerSessionId',
        value: {
          metadataKey: 'grokSessionId',
          value: opaqueProviderSessionId,
          nativeSessionLogPath: null,
        },
      }),
    );
  });

  it('does not publish a whitespace-only provider session id', () => {
    const harness = createHarness({ providerSessionId: '   \n  ' });
    subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: 'grokSessionId',
    });

    expect(harness.sessionState.writeHappierField).not.toHaveBeenCalled();
  });

  it('routes each typed runtime publication fact to its single writer and dedupes equal facets', () => {
    const harness = createHarness();
    const unsubscribe = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
    });

    harness.publish({
      fact: 'runtimeDescriptor',
      value: {
        v: 1,
        agentId: 'acme.provider',
        agent: {
          backendMode: 'native',
        },
      },
    });
    harness.publish({
      fact: 'runtimeCapabilities',
      value: {
        executionRun: {
          supported: true,
        },
      },
    });
    harness.publish({
      fact: 'runtimeFacets',
      value: {
        v: 1,
        transcriptSource: {
          supported: true,
          followLeaseSupported: true,
        },
      },
    });
    harness.publish({
      fact: 'runtimeFacets',
      value: {
        v: 1,
        transcriptSource: {
          supported: true,
          followLeaseSupported: true,
        },
      },
    });
    unsubscribe();

    expect(harness.sessionState.writeHappierField).toHaveBeenCalledWith({
      sessionId: 'session-1',
      fieldId: 'identity.runtimeDescriptor',
      value: {
        v: 1,
        agentId: 'acme.provider',
        agent: {
          backendMode: 'native',
        },
      },
      reason: 'reconciliation',
      metadataReason: 'runtime-identity-publication',
    });

    const updates = harness.session.updateMetadata.mock.calls.map(([updater]) =>
      updater(createRuntimePublicationMetadata()),
    );

    expect(updates).toEqual([
      createRuntimePublicationMetadata({
        agentRuntimeCapabilitiesV1: {
          executionRun: {
            supported: true,
          },
        },
      }),
      createRuntimePublicationMetadata({
        agentRuntimeFacetsV1: {
          v: 1,
          transcriptSource: {
            supported: true,
            followLeaseSupported: true,
          },
        },
      }),
    ]);
  });

  it('never routes host-owned identity facts through the canonical Agent Session event stream', () => {
    const harness = createHarness();
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
    });

    // A pseudo-event is no longer a member of the canonical union, so even a
    // hand-forged one must not be interpreted as a host identity publication.
    publication.observeRuntimeEvent({
      type: 'event',
      name: 'runtime.descriptor',
      payload: { v: 1, agentId: 'codex', agent: { backendMode: 'appServer' } },
    } as never);

    expect(harness.sessionState.writeHappierField).not.toHaveBeenCalled();
    expect(harness.session.updateMetadata).not.toHaveBeenCalled();
  });

  it('retains session-state identity publication but suppresses owner metadata for a shared-editor runtime', () => {
    const harness = createHarness();
    subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      publishOwnerMetadata: false,
    });

    harness.publish({
      fact: 'runtimeDescriptor',
      value: { v: 1, agentId: 'external-agent', agent: { backendMode: 'appServer' } },
    });
    harness.publish({ fact: 'runtimeCapabilities', value: { v: 1 } });
    harness.publish({ fact: 'runtimeFacets', value: { v: 1 } });

    expect(harness.sessionState.writeHappierField).toHaveBeenCalledWith(expect.objectContaining({
      fieldId: 'identity.runtimeDescriptor',
    }));
    expect(harness.session.updateMetadata).not.toHaveBeenCalled();
  });

  it('leaves protected Create descriptor publication with the daemon even when the Agent emits a different descriptor', () => {
    const harness = createHarness();
    const descriptor = { v: 1, agentId: 'codex', agent: { backendMode: 'appServer' } } as const;
    const update = vi.fn(async () => ({ ok: false as const, reason: 'forbidden' as const }));
    const state = createCliRuntimeSessionStateBridge({
      session: harness.session,
      credentials: { token: 'test-home', encryption: null },
      metadataPort: { update },
    });
    const params = {
      session: harness.session,
      sessionState: state.engine,
      runtime: harness.runtime as never,
      daemonOpenIdentityPublication: 'create' as const,
    };
    const unsubscribe = subscribeSessionRuntimePublicationToMetadata(params);
    try {
      harness.publish({ fact: 'runtimeDescriptor', value: descriptor });
      harness.publish({
        fact: 'runtimeDescriptor',
        value: { ...descriptor, agent: { ...descriptor.agent, providerSessionId: 'native-upstream' } },
      });
      harness.publish({ fact: 'runtimeCapabilities', value: { v: 1 } });
      expect(update).not.toHaveBeenCalled();
      expect(harness.session.updateMetadata).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it('leaves protected Create identity publication to the daemon on open and runtime events', async () => {
    const harness = createHarness({ providerSessionId: 'native-open' });
    const update = vi.fn(async () => ({ ok: false as const, reason: 'forbidden' as const }));
    const state = createCliRuntimeSessionStateBridge({
      session: harness.session,
      credentials: { token: 'test-home', encryption: null },
      metadataPort: { update },
    });
    const params = {
      session: harness.session,
      sessionState: state.engine,
      runtime: harness.runtime,
      daemonOpenIdentityPublication: 'create' as const,
    };
    const publication = subscribeSessionRuntimePublicationToMetadata(params);
    try {
      await publication.observeRuntimeEvent({
        kind: 'provider-session-id',
        providerSessionId: 'native-event',
        sequence: 1,
        sessionId: harness.session.sessionId,
        emittedAtMs: 1,
      });
      expect(update).not.toHaveBeenCalled();
      await expect(publication.waitForProviderSessionIdPublication('native-open', new AbortController().signal))
        .rejects.toMatchObject({ code: 'native_agent_identity_publication_unavailable' });
    } finally {
      publication();
    }
  });

  it.each(['persisted', 'runtime-ended', 'dispose'] as const)(
    'settles every protected Create identity wait with the daemon write or its runtime (%s)', async outcome => {
    const harness = createHarness();
    let persist!: (result: { ok: true }) => void;
    const result = new Promise<{ ok: true }>(resolve => { persist = resolve; });
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session, sessionState: harness.sessionState, runtime: harness.runtime,
      daemonOpenIdentityPublication: 'create',
      readDaemonIdentityPublication: () => ({ providerSessionId: 'native-open', result }),
    });
    const stamp = { sessionId: harness.session.sessionId, emittedAtMs: 1 };
    const signal = new AbortController().signal;
    const settled: string[] = [];
    const first = publication.waitForProviderSessionIdPublication(null, signal);
    publication.observeRuntimeEvent({ ...stamp, kind: 'provider-session-id', providerSessionId: 'native-open', sequence: 1 });
    const exact = publication.waitForProviderSessionIdPublication('native-open', signal);
    for (const wait of [first, exact]) void wait.then(() => settled.push('resolved'), () => settled.push('refused'));
    try {
      await setImmediate();
      expect(settled).toEqual([]);
      if (outcome === 'persisted') persist({ ok: true });
      else if (outcome === 'dispose') publication();
      else publication.observeRuntimeEvent({ ...stamp, kind: 'runtime-ended', cause: 'processExited', retryable: false, sequence: 2 });
      await setImmediate();
      expect(settled).toEqual(outcome === 'persisted' ? ['resolved', 'resolved'] : ['refused', 'refused']);
      expect(harness.sessionState.writeHappierField).not.toHaveBeenCalled();
    } finally { persist({ ok: true }); publication(); }
  });

  it.each(['ok', 'forbidden'] as const)(
    'accepts the saved native identity of a reopened Session until a different one is published (%s write)', async outcome => {
    const harness = createHarness();
    const state = createCliRuntimeSessionStateBridge({
      session: harness.session, credentials: { token: 'test-home', encryption: null },
      metadataPort: { update: async () => outcome === 'ok' ? { ok: true, version: 1 } : { ok: false, reason: 'forbidden' } },
    });
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session, sessionState: state.engine, runtime: harness.runtime,
      providerSessionMetadataKey: 'claudeSessionId', daemonOpenIdentityPublication: 'descriptor',
      readSavedProviderSessionId: () => 'native-saved',
    });
    const wait = (id: string) => publication.waitForProviderSessionIdPublication(id, new AbortController().signal);
    const announce = (providerSessionId: string, sequence: number) => publication.observeRuntimeEvent({
      kind: 'provider-session-id', providerSessionId, sequence, sessionId: harness.session.sessionId, emittedAtMs: sequence });
    const unavailable = { code: 'native_agent_identity_publication_unavailable' };
    try {
      await wait('native-saved');
      await expect(wait('native-other')).rejects.toMatchObject(unavailable);
      // A runner without the owner key is refused this repeat, but the id stays saved.
      announce('native-saved', 1);
      await wait('native-saved');
      announce('native-newer', 2);
      await expect(wait('native-saved')).rejects.toMatchObject(unavailable);
      if (outcome === 'ok') await wait('native-newer');
      else await expect(wait('native-newer')).rejects.toMatchObject({ ...unavailable, cause: { ok: false, reason: 'forbidden' } });
    } finally { publication(); }
  });

  it('stops accepting the opening identity of a protected Create once the Agent announces a newer one', async () => {
    const harness = createHarness();
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session, sessionState: harness.sessionState, runtime: harness.runtime,
      daemonOpenIdentityPublication: 'create',
      readDaemonIdentityPublication: () => ({ providerSessionId: 'native-open', result: Promise.resolve({ ok: true }) }),
    });
    const wait = (id: string) => publication.waitForProviderSessionIdPublication(id, new AbortController().signal);
    const announce = (providerSessionId: string, sequence: number) => publication.observeRuntimeEvent({
      kind: 'provider-session-id', providerSessionId, sequence, sessionId: harness.session.sessionId, emittedAtMs: sequence });
    try {
      announce('native-open', 1);
      await wait('native-open');
      announce('native-cleared', 2);
      for (const id of ['native-open', 'native-cleared']) {
        await expect(wait(id)).rejects.toMatchObject({ code: 'native_agent_identity_publication_unavailable' });
      }
    } finally { publication(); }
  });

  it('republishes an earlier provider session id after its write and a later overlapping write both fail', async () => {
    const harness = createHarness();
    const writes: Array<{ id: unknown; settle: (result: { ok: false; reason: 'unknown_error' } | { ok: true; version: number }) => void }> = [];
    harness.sessionState.writeHappierField.mockImplementation((input?: unknown) => new Promise((resolve) => {
      writes.push({ id: (input as { value: { value: unknown } }).value.value, settle: resolve });
    }));
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: 'codexSessionId',
    });
    const observe = (providerSessionId: string, sequence: number) => publication.observeRuntimeEvent({
      kind: 'provider-session-id', sequence, sessionId: 'session-1', emittedAtMs: sequence, providerSessionId,
    });
    try {
      observe('thread-a', 1);
      observe('thread-b', 2);
      writes[0]!.settle({ ok: false, reason: 'unknown_error' });
      await setImmediate();
      writes[1]!.settle({ ok: false, reason: 'unknown_error' });
      await setImmediate();
      observe('thread-a', 3);
      expect(writes.map(write => write.id)).toEqual(['thread-a', 'thread-b', 'thread-a']);
    } finally {
      publication();
    }
  });

  it.each([
    { cause: 'Home is away', reason: 'unknown_error', writes: ['native-1', 'native-1'] },
    { cause: 'Home refuses it', reason: 'forbidden', writes: ['native-1'] },
  ] as const)('writes the native identity again when the Home saves again if $cause', async ({ reason, writes }) => {
    const harness = createHarness();
    const connection = new Set<() => void>();
    const written: unknown[] = [];
    harness.sessionState.writeHappierField.mockImplementation((async (input: { value: { value: unknown } }) => {
      written.push(input.value.value);
      return written.length === 1 ? { ok: false, reason } : { ok: true, version: 2 };
    }) as never);
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: { ...harness.session, subscribeToHomeSaving: listener => {
        connection.add(listener);
        return () => { connection.delete(listener); };
      } },
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: 'claudeSessionId',
    });
    const homeSaves = async () => { for (const listener of [...connection]) listener(); await setImmediate(); };
    publication.observeRuntimeEvent({ kind: 'provider-session-id', sequence: 1, sessionId: 'session-1', emittedAtMs: 1,
      providerSessionId: 'native-1' });
    await setImmediate();
    expect(written).toEqual(['native-1']);
    await homeSaves();
    await homeSaves();
    expect(written).toEqual(writes);
    publication();
    expect(connection.size).toBe(0);
  });

  it('republishes an earlier runtime descriptor after its write and a later overlapping write both fail', async () => {
    const harness = createHarness();
    const writes: Array<(result: { ok: false; reason: 'unknown_error' }) => void> = [];
    harness.sessionState.writeHappierField.mockImplementation(() => new Promise((resolve) => { writes.push(resolve); }));
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
    });
    const descriptor = (providerSessionId: string) => ({
      v: 1, agentId: 'codex', agent: { backendMode: 'appServer', providerSessionId },
    } as const);
    try {
      harness.publish({ fact: 'runtimeDescriptor', value: descriptor('thread-a') });
      harness.publish({ fact: 'runtimeDescriptor', value: descriptor('thread-b') });
      writes[0]!({ ok: false, reason: 'unknown_error' });
      await setImmediate();
      writes[1]!({ ok: false, reason: 'unknown_error' });
      await setImmediate();
      harness.publish({ fact: 'runtimeDescriptor', value: descriptor('thread-a') });
      expect(harness.sessionState.writeHappierField).toHaveBeenCalledTimes(3);
    } finally {
      publication();
    }
  });

  it('retries an unchanged runtime descriptor after a failed session-state write', async () => {
    const harness = createHarness();
    harness.sessionState.writeHappierField
      .mockResolvedValueOnce({ ok: false as const, reason: 'unknown_error' })
      .mockResolvedValueOnce({ ok: true as const, version: 2 });
    subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
    });

    const descriptor = {
      v: 1,
      agentId: 'codex',
      agent: {
        backendMode: 'appServer',
        providerSessionId: 'thread-1',
      },
    } as const;
    harness.publish({ fact: 'runtimeDescriptor', value: descriptor });
    await Promise.resolve();
    harness.publish({ fact: 'runtimeDescriptor', value: descriptor });

    expect(harness.sessionState.writeHappierField).toHaveBeenCalledTimes(2);
  });

  it('publishes legacy runtime facets through metadata while runtime identity stays session-state routed', () => {
    const harness = createHarness();
    subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
    });

    harness.publish({
      fact: 'runtimeFacets',
      value: {
        v: 1,
        transcriptSource: {
          supported: true,
        },
      },
    });

    const updates = harness.session.updateMetadata.mock.calls.map(([updater]) =>
      updater(createRuntimePublicationMetadata({
        runtimeDescriptorV1: {
          v: 1,
          agentId: 'codex',
          provider: {
            backendMode: 'appServer',
          },
        },
      })),
    );

    expect(updates).toEqual([
      createRuntimePublicationMetadata({
        runtimeDescriptorV1: {
          v: 1,
          agentId: 'codex',
          provider: {
            backendMode: 'appServer',
          },
        },
        agentRuntimeFacetsV1: {
          v: 1,
          transcriptSource: {
            supported: true,
          },
        },
      }),
    ]);
  });

  it('replaces a stale runtime facets publication with the newest published value', () => {
    const harness = createHarness();
    subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
    });

    harness.publish({
      fact: 'runtimeFacets',
      value: {
        v: 1,
        transcriptSource: {
          supported: true,
          followLeaseSupported: true,
        },
      },
    });
    harness.publish({
      fact: 'runtimeFacets',
      value: {
        v: 1,
        transcriptSource: {
          supported: true,
        },
      },
    });

    const updates = harness.session.updateMetadata.mock.calls.map(([updater]) =>
      updater(createRuntimePublicationMetadata({
        agentRuntimeFacetsV1: {
          v: 1,
          transcriptSource: {
            supported: true,
            followLeaseSupported: true,
          },
        },
      })),
    );

    expect(updates).toEqual([
      createRuntimePublicationMetadata({
        agentRuntimeFacetsV1: {
          v: 1,
          transcriptSource: {
            supported: true,
            followLeaseSupported: true,
          },
        },
      }),
      createRuntimePublicationMetadata({
        agentRuntimeFacetsV1: {
          v: 1,
          transcriptSource: {
            supported: true,
          },
        },
      }),
    ]);
  });
});

describe('subscribeSessionRuntimePublicationToMetadata — matched native resume identity', () => {
  it('carries a runtime-published continuity proof into the same metadata write as its id', () => {
    const harness = createHarness();
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: 'claudeSessionId',
    });

    publication.observeRuntimeEvent({
      kind: 'provider-session-id',
      providerSessionId: 'claude-1',
      nativeSessionLogPath: '/home/u/.claude/x/claude-1.jsonl',
    } as never);

    expect(harness.sessionState.writeHappierField).toHaveBeenCalledWith(expect.objectContaining({
      fieldId: 'identity.providerSessionId',
      value: {
        metadataKey: 'claudeSessionId',
        value: 'claude-1',
        nativeSessionLogPath: '/home/u/.claude/x/claude-1.jsonl',
      },
    }));
  });

  it('republishes when a later generation learns the log path of an already-published id', () => {
    // The runtime knows its id before the conversation materializes. An id-keyed
    // dedupe would swallow the update that carries the path, and the successor
    // Agent would be offered no log to read.
    const harness = createHarness();
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: 'claudeSessionId',
    });

    publication.observeRuntimeEvent({ kind: 'provider-session-id', providerSessionId: 'claude-1' } as never);
    publication.observeRuntimeEvent({
      kind: 'provider-session-id',
      providerSessionId: 'claude-1',
      nativeSessionLogPath: '/home/u/.claude/x/claude-1.jsonl',
    } as never);

    expect(harness.sessionState.writeHappierField).toHaveBeenCalledTimes(2);
    expect(harness.sessionState.writeHappierField).toHaveBeenLastCalledWith(expect.objectContaining({
      value: expect.objectContaining({
        nativeSessionLogPath: '/home/u/.claude/x/claude-1.jsonl',
      }),
    }));
  });

  it('still dedupes an unchanged id/log-path pair', () => {
    const harness = createHarness();
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: 'claudeSessionId',
    });

    publication.observeRuntimeEvent({ kind: 'provider-session-id', providerSessionId: 'claude-1' } as never);
    publication.observeRuntimeEvent({ kind: 'provider-session-id', providerSessionId: 'claude-1' } as never);

    expect(harness.sessionState.writeHappierField).toHaveBeenCalledTimes(1);
  });

  it('publishes a null log path so a retracted one clears the persisted slot', () => {
    const harness = createHarness();
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: 'claudeSessionId',
    });

    publication.observeRuntimeEvent({
      kind: 'provider-session-id',
      providerSessionId: 'claude-1',
      nativeSessionLogPath: '/home/u/.claude/x/claude-1.jsonl',
    } as never);
    publication.observeRuntimeEvent({ kind: 'provider-session-id', providerSessionId: 'claude-1' } as never);

    expect(harness.sessionState.writeHappierField).toHaveBeenLastCalledWith(expect.objectContaining({
      value: { metadataKey: 'claudeSessionId', value: 'claude-1', nativeSessionLogPath: null },
    }));
  });

  it('clears a recorded transcript address when the same native log is retracted', async () => {
    const { session, runtime } = createHarness();
    let metadata = createTestMetadata({
      flavor: 'claude', machineId: 'owner-machine',
      runtimeDescriptorV1: { v: 1, agentId: 'claude', provider: {} },
    });
    const state = createCliRuntimeSessionStateBridge({
      session, credentials: { token: 'test-home', encryption: null },
      metadataPort: { update: async (_sessionId, updater) => {
        metadata = createTestMetadata(updater(metadata));
        return { ok: true, version: 1 };
      } },
    });
    const source = { kind: 'claudeConfig' as const, configDir: '/home/u/.claude', projectId: 'project' };
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session, sessionState: state.engine, providerSessionMetadataKey: 'claudeSessionId',
      runtime: { ...runtime, describeExternalTranscriptSource: ({ nativeSessionLogPath }) => nativeSessionLogPath ? source : undefined },
    });
    const identity = { kind: 'provider-session-id' as const, providerSessionId: 'claude-1',
      sequence: 1, sessionId: session.sessionId, emittedAtMs: 1 };
    const { signal } = new AbortController();
    try {
      publication.observeRuntimeEvent({ ...identity, nativeSessionLogPath: '/home/u/.claude/projects/project/claude-1.jsonl' });
      await publication.waitForProviderSessionIdPublication(identity.providerSessionId, signal);
      expect(readRuntimeDescriptorV1(metadata.runtimeDescriptorV1)?.nativeExternalTranscriptSource).toHaveProperty('source', source);
      publication.observeRuntimeEvent({ ...identity, sequence: 2 });
      await publication.waitForProviderSessionIdPublication(identity.providerSessionId, signal);
      expect(metadata.claudeSessionId).toBe(identity.providerSessionId);
      expect(readRuntimeDescriptorV1(metadata.runtimeDescriptorV1)?.nativeExternalTranscriptSource).toBeUndefined();
    } finally {
      publication();
    }
  });

  it('ignores a non-string log path rather than trusting it', () => {
    const harness = createHarness();
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: 'claudeSessionId',
    });

    publication.observeRuntimeEvent({
      kind: 'provider-session-id',
      providerSessionId: 'claude-1',
      nativeSessionLogPath: { kind: 'sessionFile', value: '/tmp/x' },
    } as never);

    expect(harness.sessionState.writeHappierField).toHaveBeenCalledWith(expect.objectContaining({
      value: { metadataKey: 'claudeSessionId', value: 'claude-1', nativeSessionLogPath: null },
    }));
  });
});

/**
 * An external (manifest-contributed) Agent has no catalog-declared flat
 * `<vendor>SessionId` slot, so the host resolves no `providerSessionMetadataKey`
 * for it. The documented `provider-session-id` channel must still reach session
 * state — the binding decides where the id lands — or the Agent's native
 * conversation is never recorded and a later resume silently starts fresh.
 */
describe('subscribeSessionRuntimePublicationToMetadata — Agent with no catalog-declared slot', () => {
  it('publishes the native id with no metadata key instead of dropping the event', () => {
    const harness = createHarness();
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: null,
    });

    publication.observeRuntimeEvent({
      kind: 'provider-session-id',
      sequence: 1,
      sessionId: 'session-1',
      emittedAtMs: 1,
      // The external Agent minted these bytes; they are published verbatim.
      providerSessionId: ' acme-native-1 ',
    });

    expect(harness.sessionState.writeHappierField).toHaveBeenCalledWith({
      sessionId: 'session-1',
      fieldId: 'identity.providerSessionId',
      value: {
        metadataKey: null,
        value: ' acme-native-1 ',
        nativeSessionLogPath: null,
      },
      reason: 'reconciliation',
      metadataReason: 'runtime-provider-session-id',
      mirrorToProvider: false,
    });
  });

  it('still refuses to publish an empty native id', () => {
    const harness = createHarness();
    const publication = subscribeSessionRuntimePublicationToMetadata({
      session: harness.session,
      sessionState: harness.sessionState,
      runtime: harness.runtime as never,
      providerSessionMetadataKey: null,
    });

    publication.observeRuntimeEvent({
      kind: 'provider-session-id',
      sequence: 1,
      sessionId: 'session-1',
      emittedAtMs: 1,
      providerSessionId: '   ',
    });

    expect(harness.sessionState.writeHappierField).not.toHaveBeenCalled();
  });
});
