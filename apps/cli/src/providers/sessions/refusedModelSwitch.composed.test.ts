import { describe, expect, it } from 'vitest';

import type { SessionMetadata } from '@happier-dev/agents/session/state/types';
import { readSessionModelSelectionV2FromMetadata, resolveModelSelectionIntentFromSessionMetadata } from '@happier-dev/agents/session/state/metadataReaders';
import { createModelIntentMetadataCasCandidate, createModelIntentV2MetadataCasCandidate } from '@happier-dev/agents/session/state/metadataWriters';
import type { ProviderBoundModelRef, TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol';
import { PluginError } from '@happier-dev/plugin-sdk';
import { ProviderConnectionIdSchema } from '@happier-dev/protocol/providers/ids';
import { projectSessionModelTransitionRequestedSelectionV1 } from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import type { SessionModelRef, SessionModelSelection } from '@happier-dev/protocol/providers/selection/v2';

import { createSessionModelIntentCandidate } from '@/agent/runtime/identity/metadata/ownerRuntimeFacts';
import { resolveSessionRuntimeSnapshot } from '@/daemon/sessions/runtimeSnapshot/resolveSessionRuntimeSnapshot';

import { createSessionModelTransitionCoordinator, type AuthorizedSessionModelTransitionTarget } from './sessionModelTransitionCoordinator';

const agentTargetKey = 'agent:happier.agent.claude/claude' as const;
const native = (modelId: string): ProviderBoundModelRef => ({ agentTargetKey, providerConnectionId: null, modelId });
const own = (connectionId: string, modelId: string): ProviderBoundModelRef => ({
  agentTargetKey, providerConnectionId: ProviderConnectionIdSchema.parse(connectionId), modelId });
const team = (modelId: string): Extract<SessionModelRef, { source: 'team_resource' }> => ({
  source: 'team_resource', resourceId: 'resource', teamId: 'team', expectedResourceRevision: 2, deliveryMode: 'brokered',
  agentTargetKey, modelId });
/** A Team account installed on a managed computer as the vendor's own sign-in. */
const vendorNative = (modelId: string): Extract<SessionModelRef, { source: 'team_resource' }> => ({ ...team(modelId), deliveryMode: 'vendor-native',
  nativeDelivery: { managedId: 'managed', controllerInstallationId: 'controller', guestInstallationId: 'guest', bindingKey: 'binding',
    placeholderRef: 'placeholder', sourceRevision: 'source', providerTicket: 't'.repeat(43) } });
const account = (modelId: string): Extract<SessionModelRef, { source: 'connected_account' }> => ({
  source: 'connected_account', purpose: { consumer: { pluginId: 'provider.test', localId: 'gateway' }, purpose: 'inference' },
  endpointTemplateId: 'messages', agentTargetKey, modelId });
const scope = { serverId: 'home', accountId: 'account-1', sessionId: 'session-1' };

const save = (metadata: SessionMetadata, ref: SessionModelRef, at: number): SessionMetadata => ('source' in ref
  ? createModelIntentV2MetadataCasCandidate({ selection: { v: 2, updatedAt: 0, ref }, nowMs: () => at })
  : createModelIntentMetadataCasCandidate({ selection: ref, nowMs: () => at })).update(metadata);

const readSaved = (metadata: SessionMetadata): SessionModelSelection | null => {
  const v2 = readSessionModelSelectionV2FromMetadata(metadata);
  if (v2) return v2;
  const intent = resolveModelSelectionIntentFromSessionMetadata(metadata, agentTargetKey);
  return intent?.selection ? { v: 1, updatedAt: intent.updatedAt, ref: intent.selection } : null;
};

/** What the daemon starts a stopped Session on. */
const startOn = (metadata: SessionMetadata) => {
  const { snapshot, spawnOptions } = resolveSessionRuntimeSnapshot({
    incomingOptions: { directory: '/tmp/work', existingSessionId: 'session-1',
      backendTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } }, persistedMetadata: metadata });
  return { ref: spawnOptions.modelSelection?.ref, team: snapshot.teamCredentialBindings?.[0]?.resourceId ?? null };
};

/** A Session that runs on `working`, whose Agent closes for good when it reopens on another model. */
function runOn(working: SessionModelRef, policy: 'live' | 'restart_session' = 'restart_session',
  conversation?: Readonly<{ agentId: 'fx' | 'claude'; hasMessages: boolean }>) {
  let metadata = save({}, working, 10);
  let closed = false;
  const lifetime = new AbortController();
  const applied: TeamCredentialProviderModelSelectionV1 | null = 'source' in working && working.source === 'team_resource'
    ? (({ source: _source, ...route }) => ({ kind: 'team_credential_provider_model' as const, ...route }))(working) : null;
  const target = (selection: ProviderBoundModelRef): AuthorizedSessionModelTransitionTarget => ({ selection, policy,
    providerBinding: null, sessionBindingMetadata: null, runtimeBindingBasis: null, revalidateBeforeEffect: async () => true,
    // A closed Agent no longer says which account it had opened.
    readAppliedTeamCredentialModel: () => closed ? undefined : applied });
  const coordinator = createSessionModelTransitionCoordinator({
    ownerScope: scope, runId: 'run-1', agentTargetKey,
    initialActiveTarget: { ...target(projectSessionModelTransitionRequestedSelectionV1(working)),
      ...('source' in working && working.source === 'connected_account' ? { connectedAccountSelection: working } : {}) },
    initialActiveTargetConfirmed: true,
    getRuntimeLifetimeSignal: () => lifetime.signal,
    ...(conversation ? { conversation } : {}),
    readModelSelectionIntent: () => readSaved(metadata),
    isCurrentRun: () => true, checkCurrentPublisherAuthority: async () => true,
    authorize: async selection => target(selection),
    publishIntent: async (selection, expected, requiredBefore) => {
      // Home installs a vendor sign-in only for a new Session; choosing anything else released this one.
      if ('source' in selection && selection.source === 'team_resource' && selection.deliveryMode === 'vendor-native') {
        throw new Error('session_team_credential_binding_rejected');
      }
      const candidate = createSessionModelIntentCandidate({ selection, ...(expected ? { expected } : {}),
        ...(requiredBefore ? { requiredBefore } : {}), notBefore: 0 }, scope);
      metadata = candidate.update(metadata);
      const state = candidate.readState();
      return { accepted: state.accepted, updatedAt: state.updatedAt ?? 0 };
    },
    applyRuntime: async next => next.selection.modelId === working.modelId ? { status: 'applied' } : { status: 'failed', reason: 'model_not_available' },
    publishActive: async () => undefined, revokeActiveSelectionProof: async () => undefined,
    fencePromptAdmission: async () => undefined, clearPromptAdmission: async () => undefined,
    transferPromptAdmission: async (_epoch, input) => { await input.dispatch(); return { status: 'dispatched', value: undefined }; },
  });
  return {
    coordinator,
    /** Between two messages the Agent opens again on the model it had. */
    reopen: async () => {
      await new Promise(resolve => setImmediate(resolve));
      await coordinator.admitReplacementTarget({ ...target(projectSessionModelTransitionRequestedSelectionV1(working)),
        sessionBindingMetadata: { opened: 'again' } as never });
    },
    readMetadata: () => metadata,
    send: async (ref: SessionModelRef) => await coordinator.submit(ref, { source: 'prompt', runWithActiveSelection: async transfer => {
      await transfer({ abortSignal: new AbortController().signal, dispatch: async () => undefined }); } }),
    pickElsewhere: (ref: SessionModelRef) => { metadata = save(metadata, ref, Date.now() + 60_000); },
    refuse: async (ref: SessionModelRef, whileReopening?: () => void, outcome: 'refused' | 'unknown' | Error = 'refused') => await coordinator.submit(ref, { source: 'prompt',
      restartRuntime: { run: async () => {
        whileReopening?.();
        if (outcome === 'unknown') throw new Error('The open Agent did not confirm that it closed');
        closed = true;
        lifetime.abort();
        throw outcome instanceof Error ? outcome : new Error('The model source refused the connection');
      } },
      runWithActiveSelection: async transfer => { await transfer({ abortSignal: new AbortController().signal, dispatch: async () => undefined }); } }),
  };
}

const cases = [
  ["a Team's shared account", team('shared'), own('pc_broken', 'broken')],
  ['a connected account', account('personal'), own('pc_broken', 'broken')],
  ['an own provider', own('pc_work', 'working'), own('pc_broken', 'broken')],
  ["the Agent's own sign-in", native('working'), own('pc_broken', 'broken')],
  ["an own provider, after picking a Team's account", own('pc_work', 'working'), team('broken')],
] as const satisfies readonly (readonly [string, SessionModelRef, SessionModelRef])[];

describe('a refused model switch', () => {
  it.each(cases.flatMap(([name, working, broken]) => (['in the message', 'before the message'] as const)
    .map(when => [name, when, working, broken] as const)))(
    'leaves the Session on %s, picked %s, running and after a stop', async (_name, when, working, broken) => {
      const session = runOn(working);
      try {
        const before = startOn(session.readMetadata());
        expect(before.ref).toEqual(working);
        if (when === 'before the message') await session.coordinator.submit(broken, { source: 'command' });
        expect(await session.refuse(broken)).toMatchObject({ ok: false });

        // Running: the next message reopens the Agent on the source that worked.
        expect(session.coordinator.readArmedSelection()).toBeNull();
        expect(session.coordinator.readReplacementPersonalModelSelection()?.ref).toEqual('source' in working ? undefined : working);
        // Stopped: the next start uses the same model and account as before.
        expect(startOn(session.readMetadata())).toEqual(before);
        // Another model picked while stopped is the one that starts.
        const next = own('pc_other', 'other');
        expect(startOn(save(session.readMetadata(), next, Date.now() + 60_000))).toEqual({ ref: next, team: null });
      } finally { await session.coordinator.dispose(); }
    });

  it.each(['command', 'prompt'] as const)('leaves the saved choice alone when the open Agent refuses the model at once (%s)', async source => {
    const session = runOn(native('working'), 'live');
    try {
      const before = startOn(session.readMetadata());
      expect(source === 'prompt' ? await session.refuse(native('broken'))
        : await session.coordinator.submit(native('broken'), { source })).toMatchObject({ ok: false, status: 'apply_failed' });
      expect(startOn(session.readMetadata())).toEqual(before);
    } finally { await session.coordinator.dispose(); }
  });

  it("keeps the own provider when the Agent has no model of its own to go back to", async () => {
    const session = runOn(own('pc_work', 'working'));
    try {
      expect(await session.refuse(native('default'), undefined, new PluginError({ code: 'agent_own_model_unavailable', retryable: false,
        message: 'OpenCode has no model it can use without a sign-in or a Provider.', details: { failureCause: {
          code: 'agent_own_model_unavailable', phase: 'client_start', failureReason: 'model_selection_required', retryable: false } } }))).toMatchObject({ ok: false, status: 'apply_failed',
        reason: 'OpenCode has no model it can use without a sign-in or a Provider.', failureCause: { code: 'agent_own_model_unavailable' },
        promptInputRejectedBeforeDispatch: true });
      expect(session.coordinator.readReplacementPersonalModelSelection()?.ref).toEqual(own('pc_work', 'working'));
      expect(startOn(session.readMetadata()).ref).toEqual(own('pc_work', 'working'));
    } finally { await session.coordinator.dispose(); }
  });

  describe('when the Agent keeps its conversation with the Provider', () => {
    const stays = { ok: false, status: 'unsupported', failureCause: { code: 'agent_conversation_stays_with_provider' } };
    const ran = { agentId: 'fx', hasMessages: true } as const;

    it.each([['a Provider', own('pc_work', 'working')], ['a connected account', account('personal')]])(
      "refuses the own sign-in when it is chosen on %s, before anything closes", async (_name, working) => {
        const session = runOn(working, 'restart_session', ran);
        try {
          const before = startOn(session.readMetadata());
          for (const applyTiming of ['next_prompt', 'immediate'] as const) {
            expect(await session.coordinator.submit(native('default'), { source: 'command', applyTiming })).toMatchObject(stays);
          }
          // A message on a connected account names only the model; the saved account stays its source.
          if (!('source' in working)) {
            expect(await session.refuse(native('default'), () => { throw new Error('The Agent was closed'); })).toMatchObject(stays);
          }
          expect(session.coordinator.readArmedSelection()).toBeNull();
          expect(startOn(session.readMetadata())).toEqual(before);
        } finally { await session.coordinator.dispose(); }
      });

    it('changes between Providers and from the own sign-in to a Provider', async () => {
      for (const [working, next] of [[own('pc_work', 'working'), own('pc_other', 'other')], [native('working'), own('pc_work', 'other')]] as const) {
        const session = runOn(working, 'restart_session', ran);
        try {
          expect(await session.coordinator.submit(next, { source: 'command' })).toMatchObject({ status: 'restart_required' });
          expect(session.coordinator.readArmedSelection()).toEqual(next);
        } finally { await session.coordinator.dispose(); }
      }
    });

    it('changes freely before the first message, and no longer after it', async () => {
      const fresh = { agentId: 'fx', hasMessages: false } as const;
      for (const talked of [false, true]) {
        const session = runOn(own('pc_work', 'working'), 'live', fresh);
        try {
          if (talked) expect(await session.send(own('pc_work', 'working'))).toMatchObject({ ok: true });
          expect(await session.coordinator.submit(native('default'), { source: 'command', applyTiming: 'next_prompt' }))
            .toMatchObject(talked ? stays : { ok: true, status: 'armed' });
        } finally { await session.coordinator.dispose(); }
      }
    });

    it('leaves every other Agent alone', async () => {
      const session = runOn(own('pc_work', 'working'), 'restart_session', { agentId: 'claude', hasMessages: true });
      try {
        expect(await session.coordinator.submit(native('default'), { source: 'command' })).toMatchObject({ status: 'restart_required' });
      } finally { await session.coordinator.dispose(); }
    });
  });

  it.each([['another model of the Provider', own('pc_work', 'third')], ["another Provider's model", own('pc_other', 'other')]])(
    'keeps %s picked after a refused choice when the Agent opens again first', async (_name, next) => {
      const session = runOn(own('pc_work', 'working'));
      try {
        await session.refuse(native('default'));
        expect(await session.coordinator.submit(next, { source: 'command' })).toMatchObject({ status: 'restart_required' });
        await session.reopen();
        expect(session.coordinator.readArmedSelection()).toEqual(next);
      } finally { await session.coordinator.dispose(); }
    });

  it('starts on the picked model after a stop when nobody knows how the reopening ended', async () => {
    const session = runOn(team('shared'));
    const picked = own('pc_other', 'other');
    try {
      expect(await session.refuse(picked, undefined, 'unknown')).toMatchObject({ ok: false, status: 'reconciliation_required' });
      expect(startOn(session.readMetadata())).toEqual({ ref: picked, team: null });
      // The way back is a pick like any other: it brings the Team's account along.
      expect(startOn(save(session.readMetadata(), team('shared'), Date.now() + 60_000))).toEqual({ ref: team('shared'), team: 'resource' });
    } finally { await session.coordinator.dispose(); }
  });

  it('does not report the last Provider as already active while its Agent is closed', async () => {
    const working = account('personal');
    const session = runOn(working);
    try {
      const broken = own('pc_broken', 'broken');
      expect(await session.coordinator.submit(broken, { source: 'command' })).toMatchObject({ status: 'restart_required' });
      expect(await session.refuse(broken)).toMatchObject({ ok: false, status: 'apply_failed' });
      expect(await session.coordinator.submit(working, { source: 'command' })).toMatchObject({ ok: true, status: 'armed' });
    } finally { await session.coordinator.dispose(); }
  });

  it("names the refusal when a Team account delivered as the vendor's own sign-in can't be put back", async () => {
    const session = runOn(vendorNative('shared'));
    try {
      expect(await session.refuse(own('pc_broken', 'broken'))).toMatchObject({ ok: false, status: 'team_account_not_restored',
        reason: 'The model source refused the connection', promptInputRejectedBeforeDispatch: true });
      const next = own('pc_other', 'other');
      expect(startOn(save(session.readMetadata(), next, Date.now() + 60_000))).toEqual({ ref: next, team: null });
    } finally { await session.coordinator.dispose(); }
  });

  it('keeps a newer choice that was saved while the refused one was still opening', async () => {
    const session = runOn(team('shared'));
    const newer = own('pc_newer', 'newer');
    try {
      await session.refuse(own('pc_broken', 'broken'), () => session.pickElsewhere(newer));
      expect(startOn(session.readMetadata())).toEqual({ ref: newer, team: null });
    } finally { await session.coordinator.dispose(); }
  });
});
