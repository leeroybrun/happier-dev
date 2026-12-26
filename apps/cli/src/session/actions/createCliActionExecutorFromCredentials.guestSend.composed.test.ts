import { installationRecipientAnswerFixture } from '../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import axios, { AxiosError } from 'axios';
import tweetnacl from 'tweetnacl';
import { afterEach, expect, it, vi } from 'vitest';
import { accountSettingsParse } from '@happier-dev/protocol';
import { computeExternalActionRequestEnvelopeDigestV1, ExternalActionExecutionAuthorizationRequestV1Schema } from '@happier-dev/protocol/actions';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import { admitAccountWritePolicy, createAccountScopedCryptoMaterialSnapshotV1 } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol/machines/machineStoredContent';
import { SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { buildSessionStopHoldV1 } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { createResourceDataKey } from '@/api/encryption/resourceDataKey';
import { configuration } from '@/configuration';
import { withConfiguredDaemonTestHome } from '@/daemon/testkit/fakeDaemonLifecycle.testkit';
import { buildSessionMetadataEnvelopeFields } from '@/session/metadata/buildSessionMetadataEnvelopeCreateFields';
import { encryptSessionPayload } from '@/session/transport/encryption/sessionEncryptionContext';
import { openSessionStoredContent } from '@/session/transport/encryption/sessionStoredContentCodec';
import { SESSION_OPEN_REQUEST_V1 } from '@happier-dev/protocol/sessions/pending/sessionOpenRequestV1';
import { createApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';
import { answerOtherComputerSignIn } from '@/testkit/http/otherComputerSignIn';
import { createSessionNotificationContextFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { createCliActionExecutorFromCredentials } from './createCliActionExecutorFromCredentials';

const network = vi.hoisted(() => ({ connect: undefined as (() => ReturnType<typeof createApiSessionSocketStub>) | undefined }));
vi.mock('socket.io-client', async importOriginal => {
  const socketIo = await importOriginal<typeof import('socket.io-client')>();
  return { ...socketIo, io: (url: string, options: Parameters<typeof socketIo.io>[1]) => network.connect?.() ?? socketIo.io(url, options) };
});

afterEach(() => { network.connect = undefined; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each(['plain', 'e2ee'] as const)(
  'lets a paired computer send to its person’s own Session on someone else’s Machine and read the answer (%s Account)', async mode => {
    await withConfiguredDaemonTestHome({ prefix: 'happier-cli-guest-send-' }, async () => {
      const home = 'https://home.test', serverIdentityId = 'srv_home', machineId = 'owner-machine';
      const ownSessionId = 'cmwiqxdcs00r2mcnz01awx7f6';
      const sessionId = 'cmwiqxdcs00r2mcnz01awx7f5', localId = 'guest-input', turnId = 'accepted-turn', answerId = 'answer-message';
      const secret = new Uint8Array(32).fill(1);
      const material = { type: 'legacy' as const, secret };
      // Pairing stores a terminal sign-in.
      const token = `header.${Buffer.from(JSON.stringify({ sub: 'guest', tokenEpoch: 4,
        provenance: { v: 1, kind: 'terminal', authority: 'account_automation' } })).toString('base64url')}.signature`;
      const credentials = { token, credentialProvenance: 'stored_session' as const, encryption: mode === 'e2ee' ? material : null };
      const contentKeyFingerprint = mode === 'plain' ? null : convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(
        createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee', material }).contentPublicKeyFingerprint);
      const fields = buildSessionMetadataEnvelopeFields({ writePolicy: admitAccountWritePolicy({ mode, accountScopedWriteV2At: null }),
        credentials, accountEncryptionMode: mode, storedContentMode: mode,
        ...(mode === 'e2ee' ? { encryptionVariant: 'legacy' as const, encryptionKey: secret } : {}),
        metadata: { machineId, path: '/repo', lifecycleState: 'running' }, agentState: null });
      const machineKey = mode === 'e2ee' ? await createResourceDataKey({ suite: 'legacy', purpose: 'machine', credentials: { token, encryption: material }, mode }) : null;
      const session = { ...createSessionNotificationContextFixture(sessionId), active: true, encryptionMode: mode, metadataLayoutVersion: 1,
        metadata: fields.sharedMetadata.ciphertext, ownerMetadata: fields.ownerMetadata, machineId, dataEncryptionKey: null };
      const row = (id: string, seq: number, payload: object, messageLocalId: string | null = null) => ({ id, seq, localId: messageLocalId,
        createdAt: 1, updatedAt: 1, content: mode === 'plain' ? { t: 'plain', v: payload }
          : { t: 'encrypted', c: encryptSessionPayload({ ctx: { encryptionKey: secret, encryptionVariant: 'legacy' }, payload }) } });
      const inputPath = `/v2/sessions/${sessionId}/messages/by-local-id/${localId}`;
      let accepted = false;
      let disposition = 'observing';
      const progress = () => ({ v: 1, mode: 'wait', disposition, acceptedTurnId: turnId,
        outcome: { kind: 'answer', result: { sessionId, messageId: answerId } } });
      const unexpected: string[] = [];
      const waiting: unknown[] = [];
      const signedActions: string[] = [];
      // What the owner's computer does with a start that waits at the Home, and the Session calls that reach it.
      let ownerComputer: 'away' | 'starts' | 'startsDuringCut' | 'refuses' | 'waitingForSignIn' = 'away';
      let homeCut = false;
      let machineOff = false, startsWithoutSignIn = true;
      let queued: string[] = [];
      let heldForSignIn: string | undefined;
      const sockets = new Set<ReturnType<typeof createApiSessionSocketStub>>();
      const routed: Array<{ method: unknown; hostUp: boolean }> = [];
      const answerStart = (requestId: string) => {
        homeCut = ownerComputer === 'startsDuringCut';
        if (ownerComputer === 'waitingForSignIn') heldForSignIn = requestId;
        else if (ownerComputer !== 'refuses') { queued = []; session.active = true; } else Object.assign(session, {
          pendingActivationAuthorization: { status: 'failed', requestId, requestedAt: 1, failureCode: 'runtime_start_failed' },
          pendingActivationFailureDetails: { reason: 'session-directory-missing' } });
        for (const socket of sockets) socket.trigger('update', { id: 'pending-update', seq: 1, createdAt: 1, body: { t: 'pending-changed',
          sid: sessionId, pendingVersion: 1, pendingCount: queued.length, pendingBlockedCount: 0 } });
        if (homeCut) setTimeout(() => { homeCut = false; for (const socket of [...sockets]) socket.trigger('disconnect', 'transport close'); }, 50);
      };
      const notFound = (message: string) => Object.assign(new AxiosError(message), { response: { status: 404, data: { error: message } } });
      vi.spyOn(axios, 'get').mockImplementation(async url => {
        const { pathname } = new URL(String(url), home);
        if (homeCut) throw new AxiosError('socket hang up', 'ECONNRESET');
        if (pathname === `/v2/sessions/${sessionId}`) return { status: 200, data: { session } };
        if (pathname === `/v2/sessions/${ownSessionId}`) return { status: 200, data: { session: {
          ...session, id: ownSessionId, active: true } } };
        if (pathname === '/v1/account/encryption/currentness') return { status: 200, data: { mode, version: 1, updatedAt: 1,
          signingKeyFingerprint: null, contentKeyFingerprint } };
        if (pathname === '/v2/account/settings') return { status: 200, data: { content: null, version: 1 } };
        if (pathname === '/v1/account/encryption') return { status: 200, data: { mode, updatedAt: 1 } };
        if (pathname === `/v1/machines/${machineId}`) return { status: 200, data: { machine: { id: machineId, active: !machineOff, presenceProtocolVersion: 1, kind: 'persistent',
          storageMode: mode, dataEncryptionKey: machineKey?.mode === 'e2ee' ? machineKey.dataEncryptionKey : null, revokedAt: null,
          replacedByMachineId: null, managedMachineRef: null, installationId: 'owner-installation',
          installationPublicKey: Buffer.alloc(32, 9).toString('base64'), accessClass: 'full',
          // The Home's answer for a Machine that runs this person's Sessions without their sign-in.
          access: { custodian: { accountId: 'owner', displayName: 'Owner' }, role: 'use', resourceMode: mode, accessState: 'ready',
            ...(startsWithoutSignIn ? { sessionStart: 'scoped' } : {}) } } } };
        if (pathname.endsWith('/messages/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
        if (pathname === inputPath) {
          if (!accepted) throw notFound('Message not found');
          return { status: 200, data: { message: {
            ...row('input-message', 1, { role: 'user', content: { type: 'text', text: 'Question' } }, localId),
            // The Home joins the Turn that answered this input.
            acceptedTurnId: turnId, turn: { turnId, status: 'completed', startedAt: 1, updatedAt: 3, terminalAt: 3,
              transcriptAnchors: { startSeqInclusive: 1, endSeqInclusive: 2, finalAssistantMessageSeq: 2 } } } } };
        }
        if (pathname === `${inputPath}/reply`) return { status: 200, data: { v: 1, status: 'available', progress: progress() } };
        if (pathname === `/v2/sessions/${sessionId}/pending`) return { status: 200, data: { pending: queued.map(id => ({ localId: id, status: 'queued',
          ...(heldForSignIn === id ? { activationHoldReason: SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } : {}) })) } };
        if (pathname === `/v1/sessions/${sessionId}/messages`) return { status: 200, data: { hasMore: false, messages: [
          row(answerId, 2, { role: 'agent', content: { type: 'text', text: 'The answer' } })] } };
        if (pathname === '/v2/sessions' || pathname === '/v2/sessions/archived') return { status: 200, data: { sessions: [], nextCursor: null, hasNext: false } };
        if (pathname === '/v1/artifacts') return { status: 200, data: { items: [], hasUnclassified: false } };
        unexpected.push(`GET ${pathname}`);
        throw notFound('not found');
      });
      vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
        const { pathname } = new URL(String(url), home);
        if (pathname.startsWith('/v1/actions/')) {
          signedActions.push(pathname);
          if (machineOff) return { status: 409, data: { error: 'invalid_request', code: 'target_unavailable', requestId: Reflect.get(Object(Reflect.get(Object(body), 'envelope')), 'requestId'),
            diagnostic: { reason: 'machine_offline', requiredFact: 'machine_online', remedy: 'reconnect_machine' } } };
          return { status: 409, data: { ok: false, errorCode: 'project_transport_unavailable', error: 'project_transport_unavailable' } };
        }
        if (pathname.endsWith('/lookup-by-tags')) return { status: 200, data: { sessions: [] } };
        if (pathname === `/v2/sessions/${sessionId}/pending`) {
          accepted = true;
          waiting.push(body);
          const requestId = String(Reflect.get(Object(body), 'localId'));
          if (Reflect.get(Object(body), 'resumeWhenAvailable')) {
            queued = [requestId];
            if (ownerComputer !== 'away') setTimeout(answerStart, 20, requestId);
          }
          return { status: 200, data: { didWrite: true, terminal: false } };
        }
        if (pathname === `${inputPath}/reply`) {
          disposition = Reflect.get(Object(body), 'kind') === 'inline' ? 'inline' : 'released';
          return { status: 200, data: { v: 1, ok: true, progress: progress() } };
        }
        unexpected.push(`POST ${pathname}`);
        throw notFound('not found');
      });
      vi.stubGlobal('fetch', async () => Response.json({ features: {}, capabilities: { serverIdentity: { serverIdentityId } } }));
      const answerCall = (event: string, payload: unknown) => {
        if (event !== 'rpc-call') return { ok: true };
        routed.push({ method: Reflect.get(Object(payload), 'method'), hostUp: session.active });
        return { ok: false, error: 'test_host_answered', errorCode: 'test_host_answered' };
      };
      network.connect = () => {
        const socket = createApiSessionSocketStub({ emitWithAck: answerCall, emit: (event, [payload, reply]) => {
          if (typeof reply === 'function') reply(answerCall(event, payload));
        } });
        sockets.add(socket);
        return socket;
      };
      // The guest lets their Agent resume a Run without asking.
      const actionsSettings = normalizeActionsSettingsV1({ v: 1, approvalWaivedSurfaces: { 'execution.run.ensure': ['agent'] } });
      const executor = createCliActionExecutorFromCredentials({ credentials, externalActionClient: true,
        serverId: configuration.activeServerId, serverIdentityId, serverApiUrl: home,
        actionsSettingsProvider: { getActionsSettings: () => actionsSettings,
          getAccountSettings: () => accountSettingsParse({ actionsSettingsV1: actionsSettings }) } });
      const sent = await executor.execute('session.message.send',
        { sessionId, message: 'Question', reply: 'wait', localId, timeoutSeconds: 10 }, { surface: 'cli' });
      const read = await executor.execute('session.input.result.get', { sessionId, localId }, { surface: 'cli' });
      const goal = await executor.execute('session.goal.get', { sessionId }, { surface: 'cli' });
      const goalCalls = routed.splice(0);
      const forked = await executor.execute('session.fork', { sessionId, forkPoint: { type: 'latest' } }, { surface: 'cli', authority: 'present_user' });
      const seen = JSON.stringify({ sent, read, goal, goalCalls, forked, signedActions, unexpected });
      expect.soft(sent, seen).toMatchObject({ ok: true, result: { status: 'replied', localId, outcome: { kind: 'answer', text: 'The answer' } } });
      expect.soft(read, seen).toMatchObject({ ok: true, result: { ok: true, sessionId, localId, result: { kind: 'final_text', text: 'The answer' } } });
      // The goal is the running Session's own, so the Session itself is asked.
      expect.soft(goalCalls, seen).toEqual([{ method: `${sessionId}:session.goal.get`, hostUp: true }]);
      // Work on that Machine itself stays refused.
      expect.soft(forked, seen).toMatchObject({ ok: false, failureCause: { nativeErrorReason: 'session_runs_without_requester_sign_in' } });
      expect.soft(routed, seen).toEqual([]);
      // A person's own message is not automated input.
      expect.soft(waiting.map(entry => Reflect.get(Object(entry), 'automatedInput')), seen).toEqual([undefined]);
      // The Session stopped. A message starts it again, and so does Resume, which waits at the Home without one.
      session.active = false;
      waiting.length = 0;
      const next = await executor.execute('session.message.send', { sessionId, message: 'Go on', reply: 'none', localId: 'next-input' }, { surface: 'cli', authority: 'present_user' });
      const resumed = await executor.execute('session.open', { sessionId, serverId: configuration.activeServerId, intent: 'resume' },
        { surface: 'cli', authority: 'present_user', actionRequestId: 'resume-request' });
      const restarted = JSON.stringify({ next, resumed, signedActions, unexpected, waiting });
      expect.soft(next, restarted).toMatchObject({ ok: true });
      expect.soft(resumed, restarted).toMatchObject({ ok: true, result: { status: 'opened', sessionId } });
      const readEntry = (entry: unknown) => {
        const { content, ciphertext, ...rest } = Object(entry);
        return { ...rest, opened: openSessionStoredContent({ ...(mode === 'plain' ? { mode, ctx: null }
          : { mode, ctx: { encryptionKey: secret, encryptionVariant: 'legacy' as const } }), content: content ?? { t: 'encrypted', c: ciphertext } }) };
      };
      expect.soft(waiting.map(readEntry), restarted).toEqual([
        expect.objectContaining({ localId: 'next-input', opened: expect.objectContaining({ role: 'user' }) }),
        expect.objectContaining({ localId: 'resume-request', resumeWhenAvailable: true, opened: SESSION_OPEN_REQUEST_V1 }),
      ]);
      expect.soft(waiting.map(entry => Reflect.get(Object(entry), 'automatedInput')), restarted).toEqual([undefined, undefined]);

      // With that computer off the message waits too, whether or not it would start with their sign-in, and its sender hears why.
      machineOff = true;
      for (const without of [true, false]) {
        startsWithoutSignIn = without;
        waiting.length = 0;
        const away = await executor.execute('session.message.send', { sessionId, message: 'Later', reply: 'none', localId: 'away-input' }, { surface: 'cli', authority: 'present_user' });
        expect.soft(away, JSON.stringify({ mode, without, away, signedActions, waiting })).toMatchObject({ ok: true, result: { status: 'accepted', localId: 'away-input',
          startFailure: { code: 'machine_offline', message: 'The computer of this Session is offline' } } });
        expect.soft(waiting.map(readEntry)).toEqual([expect.objectContaining({ localId: 'away-input', opened: expect.objectContaining({ role: 'user' }) })]);
        expect.soft(signedActions.splice(0)).toEqual(without ? [] : ['/v1/actions/session.open/execution-authorization']);
      }
      machineOff = false; startsWithoutSignIn = true;

      // Work in that Session starts it the same way and goes on once its host is up. The guest's Agent does as its person.
      const person = { surface: 'cli', authority: 'present_user' } as const;
      const agent = { surface: 'agent', authority: 'account_automation', defaultSessionId: ownSessionId,
        actionCaller: { kind: 'session', sessionId: ownSessionId, starterDepth: 0, turnDepth: 1 },
        causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'yolo' },
        sessionInputSource: { sourceSessionId: ownSessionId, sourceTurnId: 'own-turn', via: 'action' } } as const;
      const resumeRun = ['execution.run.ensure', { sessionId, runId: 'guest-run', resume: true }] as const;
      const work = [
        ['person resumes a Run', ...resumeRun, person],
        ['Agent resumes a Run', ...resumeRun, agent],
        ['person starts a Run', 'execution.run.start', { sessionId, intent: 'agent', backendTarget: { kind: 'builtInAgent', agentId: 'claude' }, instructions: 'Look', permissionMode: 'read_only',
          retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'request_response' }, person],
        // As in the app, their own device makes one Run of this, and only that Run is asked of the Session.
        ['person delegates a task', 'subagents.delegate.start', { sessionId, backendTargetKeys: ['agent:claude'], instructions: 'Look' }, person],
        ['person asks for a plan', 'subagents.plan.start', { sessionId, backendTargetKeys: ['agent:claude'], instructions: 'Look' }, person],
      ] as const;
      const stopSession = (computer: typeof ownerComputer) => {
        Object.assign(session, { active: false, rollbackEligibleTurnStarts: [1], pendingActivationAuthorization: undefined, pendingActivationFailureDetails: undefined });
        ownerComputer = computer;
        queued = []; heldForSignIn = undefined; waiting.length = 0; routed.length = 0;
      };
      for (const [name, actionId, input, context] of work) {
        stopSession('starts');
        const answer = await executor.execute(actionId, input, context);
        const facts = `${name}: ${JSON.stringify({ answer, routed, unexpected })}`;
        expect.soft(waiting.map(readEntry), facts).toEqual([
          expect.objectContaining({ resumeWhenAvailable: true, opened: SESSION_OPEN_REQUEST_V1 })]);
        expect.soft(waiting.map(entry => Reflect.get(Object(entry), 'automatedInput')), facts)
          .toEqual([context.authority === 'account_automation' ? true : undefined]);
        const asked = `${sessionId}:${actionId.startsWith('subagents.') ? 'execution.run.start' : actionId}`;
        expect.soft(routed.filter(call => call.method === asked), facts).toEqual([{ method: asked, hostUp: true }]);
      }
      // Handing off a task keeps who asks: an Agent stays an Agent on this road, and one whose own Session can't be read starts nothing.
      stopSession('starts');
      const byAgent = await executor.execute('subagents.delegate.start', { sessionId, backendTargetKeys: ['agent:claude'], instructions: 'Look' }, agent);
      expect.soft(byAgent).toMatchObject({ ok: false, errorCode: 'target_unavailable', details: { reason: 'caller_agent_unavailable' } });
      expect.soft(routed).toEqual([]);
      // A short cut of the connection just as the Session starts is not an answer; the wait goes on after it.
      stopSession('startsDuringCut');
      const afterCut = await executor.execute(...resumeRun, person);
      expect.soft(routed.filter(call => call.method === `${sessionId}:execution.run.ensure`), JSON.stringify(afterCut)).toEqual([
        { method: `${sessionId}:execution.run.ensure`, hostUp: true }]);
      // Rewind starts the stopped Session the same way and is then asked of the Session.
      stopSession('starts');
      const rewound = await executor.execute('session.rollback', { sessionId, target: { type: 'before_user_message', userMessageSeq: 1 } }, person);
      expect.soft(waiting.map(readEntry), JSON.stringify(rewound)).toEqual([
        expect.objectContaining({ resumeWhenAvailable: true, opened: SESSION_OPEN_REQUEST_V1 })]);
      expect.soft(waiting.map(entry => Reflect.get(Object(entry), 'automatedInput'))).toEqual([true]);
      expect.soft(routed.filter(call => call.method === `${sessionId}:session.rollback`), JSON.stringify(rewound)).toEqual([
        { method: `${sessionId}:session.rollback`, hostUp: true }]);
      // A refused start says so, and nothing is asked of a Session that isn't there.
      stopSession('refuses');
      const refused = await executor.execute(...resumeRun, person);
      expect.soft(refused, JSON.stringify(refused)).toMatchObject({ ok: false, errorCode: 'resume_failed' });
      expect.soft(routed).toEqual([]);
      if (mode === 'e2ee') {
        // Home keeps the accepted request queued while telling the person what their next step is.
        stopSession('waitingForSignIn');
        const releasing = new AbortController();
        const held = executor.execute(...resumeRun, { ...person, signal: releasing.signal }).then(value => value, (error: unknown) => error);
        try {
          await vi.waitFor(() => expect(heldForSignIn).toBeDefined());
          expect(await Promise.race([held, new Promise(resolve => setTimeout(resolve, 300, 'still waiting'))]))
            .toMatchObject({ ok: false, errorCode: 'requester_account_material_unavailable',
              failureCause: { nativeErrorReason: SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } });
          expect(queued).toEqual([heldForSignIn]);
          expect(routed).toEqual([]);
        } finally {
          releasing.abort();
          await held;
        }
      }
      // While the owner's computer is away the wait has no end of its own; the person ends it.
      stopSession('away');
      const stopping = new AbortController();
      const stopped = executor.execute(...resumeRun, { ...person, signal: stopping.signal }).then(value => value, (error: unknown) => error);
      await vi.waitFor(() => expect(waiting).toHaveLength(1));
      const meanwhile = await Promise.race([stopped, new Promise(resolve => setTimeout(resolve, 200, 'still waiting'))]);
      expect(meanwhile, JSON.stringify(meanwhile)).toBe('still waiting');
      stopping.abort();
      expect(await stopped).not.toMatchObject({ ok: true });
      expect.soft(routed).toEqual([]);
      expect.soft(signedActions, seen).toEqual([]);
      // A start in flight settles when its target goes offline, even if Home keeps the queued marker.
      stopSession('away');
      const disconnecting = new AbortController();
      const awaitingStart = executor.execute(...resumeRun, { ...person, signal: disconnecting.signal })
        .then(value => value, (error: unknown) => error);
      try {
        await vi.waitFor(() => expect(waiting).toHaveLength(1));
        machineOff = true;
        for (const socket of sockets) socket.trigger('ephemeral', { type: 'machine-activity',
          id: machineId, active: false, activeAt: Date.now() });
        expect(await Promise.race([awaitingStart, new Promise(resolve => setTimeout(resolve, 300, 'still waiting'))]))
          .toMatchObject({ ok: false, errorCode: 'machine_offline' });
        expect.soft(routed).toEqual([]);
      } finally {
        disconnecting.abort();
        await awaitingStart;
      }
    });
  }, 30_000);

// This person signed in on their own computer, so the other computer's start is theirs to ask for, as with `session.open`.
it.each(['account', 'terminal'] as const)(
  'starts a person’s stopped Session on someone else’s Machine with their own %s sign-in before the work goes on', async signIn => {
    await withConfiguredDaemonTestHome({ prefix: 'happier-cli-guest-start-' }, async () => {
      const home = 'https://home.test', serverIdentityId = 'srv_home', machineId = 'owner-machine', installationId = 'owner-installation';
      const sessionId = 'cmwiqxdcs00r2mcnz01awx7f5', ownSessionId = 'cmwiqxdcs00r2mcnz01awx7f6';
      const key = tweetnacl.sign.keyPair();
      const token = `header.${Buffer.from(JSON.stringify({ sub: 'guest', tokenEpoch: 0, provenance: { v: 1, kind: signIn,
        authority: signIn === 'account' ? 'present_user' : 'account_automation' } })).toString('base64url')}.signature`;
      const credentials = { token, credentialProvenance: 'stored_session' as const, encryption: null };
      const metadata = { machineId, path: '/repo', claudeSessionId: 'native-1', runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} } };
      const session: Record<string, unknown> = { ...createSessionNotificationContextFixture(sessionId), active: false, encryptionMode: 'plain',
        metadataLayoutVersion: 0, metadata: JSON.stringify(metadata), machineId, dataEncryptionKey: null };
      let computerOff: boolean | 'after the start was signed' = false, custodian = 'owner', mintRefusal: object | undefined;
      const keptAtHome: unknown[] = [];
      vi.spyOn(axios, 'get').mockImplementation(async url => {
        const { pathname } = new URL(String(url), home);
        if (pathname === `/v2/sessions/${sessionId}`) return { status: 200, data: { session } };
        if (pathname === `/v2/sessions/${ownSessionId}`) return { status: 200, data: { session: { ...session, id: ownSessionId, active: true } } };
        if (pathname === '/v1/account/encryption/currentness') return { status: 200, data: { mode: 'plain', version: 1, updatedAt: 1,
          signingKeyFingerprint: null, contentKeyFingerprint: null } };
        if (pathname === '/v2/account/settings') return { status: 200, data: { content: null, version: 1 } };
        if (pathname === '/v1/account/encryption') return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
        if (pathname === `/v1/machines/${machineId}`) return { status: 200, data: { machine: { id: machineId, active: !computerOff, presenceProtocolVersion: 1, kind: 'persistent',
          metadata: encodePlainMachineStoredContent({ host: 'studio', platform: 'linux', happyCliVersion: '0.3.0', homeDir: '/home/owner', happyHomeDir: '/home/owner/.happier' }),
          storageMode: 'plain', dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER, revokedAt: null, replacedByMachineId: null, managedMachineRef: null,
          installationId, installationPublicKey: Buffer.from(key.publicKey).toString('base64'), accessClass: 'full',
          access: { custodian: { accountId: custodian, displayName: 'Owner' }, role: 'use', resourceMode: 'plain', accessState: 'ready' } } } };
        throw Object.assign(new AxiosError(`GET ${pathname}`), { response: { status: 404, data: { error: 'not found' } } });
      });
      let refusal: { ok: false; errorCode: string; error: string } | undefined;
      const asked: string[] = [];
      vi.spyOn(axios, 'post').mockImplementation(async (url, body, config) => {
        const { pathname } = new URL(String(url), home);
        const otherSignIn = answerOtherComputerSignIn(String(url), body, config as { headers?: unknown });
        if (otherSignIn) return otherSignIn;
        if (pathname.endsWith('/lookup-by-tags')) return { status: 200, data: { sessions: [] } };
        asked.push(pathname);
        if (pathname === '/v1/actions/session.open/execution-authorization') {
          const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(body);
          if (mintRefusal) return { status: 409, data: { error: 'invalid_request', requestId: envelope.requestId, ...mintRefusal } };
          if (computerOff && computerOff !== 'after the start was signed') return { status: 409, data: { error: 'invalid_request', code: 'target_unavailable', requestId: envelope.requestId,
            diagnostic: { reason: 'machine_offline', requiredFact: 'machine_online', remedy: 'reconnect_machine' } } };
          return { status: 200, data: { v: 1, token: 'signed-start', installationRecipient: installationRecipientAnswerFixture(key, installationId), binding: { accountId: 'guest', custodianAccountId: 'owner', accountEncryptionMode: 'plain',
            admittedMachineRole: 'use', authentication: { kind: signIn, tokenEpoch: 0 }, serverIdentityId, machineId, installationId, actionId: 'session.open',
            requestId: envelope.requestId, target: envelope.target, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) } } };
        }
        if (pathname === '/v1/actions/session.open') {
          // A person's own computer is asked without a signed start.
          const signed = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(body);
          const requestId = signed.success ? signed.data.envelope.requestId : Reflect.get(Object(body), 'requestId');
          // The owner's computer answers once the Session's host has reported; the Home answers for a computer that is off.
          if (!refusal && !computerOff) session.active = true;
          return { status: 200, data: { v: 1, actionId: 'session.open', requestId,
            execution: computerOff ? { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable',
              details: { reason: 'machine_offline', requiredFact: 'machine_online', remedy: 'reconnect_machine' } } : refusal ?? { ok: true, result: { status: 'opened', sessionId, serverId: serverIdentityId } } } };
        }
        if (pathname === `/v2/sessions/${sessionId}/pending`) {
          keptAtHome.push(body);
          return { status: 200, data: { didWrite: true, terminal: false,
            ...(refusal?.errorCode === 'RPC_METHOD_NOT_AVAILABLE' ? {
              pendingActivationAuthorization: { status: 'waiting', requestId: Reflect.get(Object(body), 'localId'), requestedAt: 2 },
            } : {}) } };
        }
        throw Object.assign(new AxiosError(`POST ${pathname}`), { response: { status: 404, data: { error: 'not found' } } });
      });
      vi.stubGlobal('fetch', async () => Response.json({ features: {}, capabilities: { serverIdentity: { serverIdentityId } } }));
      const routed: unknown[] = [];
      const answerCall = (event: string, payload: unknown) => {
        if (event !== 'rpc-call') return { ok: true };
        const method = String(Reflect.get(Object(payload), 'method'));
        // The Home turns a direct call to somebody else's computer away. Nothing answers for a person's own computer that is off.
        if (method.startsWith(`${machineId}:`)) return custodian === 'guest'
          ? { ok: false, error: 'RPC method not available', errorCode: 'RPC_METHOD_NOT_AVAILABLE' } : { ok: false, error: 'Forbidden', errorCode: 'RPC_FORBIDDEN' };
        routed.push({ method, hostUp: session.active });
        return { ok: false, error: 'test_host_answered', errorCode: 'test_host_answered' };
      };
      network.connect = () => createApiSessionSocketStub({ emitWithAck: answerCall, emit: (event, [payload, reply]) => {
        if (typeof reply === 'function') reply(answerCall(event, payload));
      } });
      const executor = createCliActionExecutorFromCredentials({ credentials, externalActionClient: true,
        serverId: configuration.activeServerId, serverIdentityId, serverApiUrl: home,
        // This person lets their Agent resume a Run without asking.
        actionsSettingsProvider: { getActionsSettings: () => normalizeActionsSettingsV1({ v: 1, approvalWaivedSurfaces: { 'execution.run.ensure': ['agent'] } }),
          getAccountSettings: () => accountSettingsParse({}) } });
      const person = { surface: 'cli', authority: 'present_user' } as const;
      const work = [
        ['execution.run.start', { sessionId, intent: 'agent', backendTarget: { kind: 'builtInAgent', agentId: 'claude' }, instructions: 'Look',
          permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'request_response' }],
        ['execution.run.ensure', { sessionId, runId: 'guest-run', resume: true }],
      ] as const;
      // Ended by itself, and stopped by this person.
      const hold = buildSessionStopHoldV1({ rawSession: { id: sessionId }, stopIntent: 'explicit_stop', executionAuthority: 'present_user',
        requestId: 'person-stop', requestedAtMs: 1 });
      if (hold.kind !== 'hold') throw new Error('Expected this person\'s own Stop');
      for (const stopped of [{}, { sessionExplicitStopV1: hold.stop }]) {
        for (const [actionId, input] of work) {
          Object.assign(session, { active: false, metadata: JSON.stringify({ ...metadata, ...stopped }) });
          asked.length = 0; routed.length = 0;
          const answer = await executor.execute(actionId, input, person);
          const facts = JSON.stringify({ actionId, stopped, answer, asked });
          expect.soft(asked, facts).toEqual(['/v1/actions/session.open/execution-authorization', '/v1/actions/session.open']);
          expect.soft(routed, facts).toEqual([{ method: `${sessionId}:${actionId}`, hostUp: true }]);
        }
      }
      // With that computer off, the person hears exactly that, at once, whose computer it is or what stopped the Session. Nothing waits or starts.
      computerOff = true;
      const offline = '"studio" is offline. Nothing was started. Try again when it is on.';
      for (const owner of ['owner', 'guest']) {
        custodian = owner;
        for (const stopped of [{}, { sessionExplicitStopV1: hold.stop }]) {
          for (const [actionId, input, code] of [[...work[0], 'execution_run_target_unavailable'], [...work[1], 'machine_offline'],
            ['session.open', { serverId: serverIdentityId, sessionId, intent: 'resume' }, 'machine_offline']] as const) {
            Object.assign(session, { active: false, metadata: JSON.stringify({ ...metadata, ...stopped }) });
            asked.length = 0; routed.length = 0;
            const answer = await executor.execute(actionId, input, person);
            const facts = JSON.stringify({ owner, actionId, stopped, answer, asked });
            expect.soft(answer, facts).toMatchObject({ ok: false, errorCode: code, error: offline });
            expect.soft({ hostUp: session.active, waiting: asked.filter(path => path.endsWith('/pending')), routed }, facts)
              .toEqual({ hostUp: false, waiting: [], routed: [] });
          }
        }
      }
      // Only a message waits there, the same with this person's own Stop. The Home keeps it once and starts the Session with it
      // later, and its sender reads why nothing answers yet. The computer can also go off between the signed start and its delivery.
      for (const [owner, off, stopped] of [['owner', true, {}], ['owner', true, { sessionExplicitStopV1: hold.stop }],
        ['owner', 'after the start was signed', {}], ['guest', true, {}]] as const) {
        custodian = owner; computerOff = off;
        Object.assign(session, { active: false, metadata: JSON.stringify({ ...metadata, ...stopped }) });
        asked.length = 0; keptAtHome.length = 0;
        const sent = await executor.execute('session.message.send', { sessionId, message: 'Later', reply: 'none', localId: 'later' }, person);
        const facts = JSON.stringify({ owner, off, stopped, sent, asked, keptAtHome });
        expect.soft(sent, facts).toMatchObject({ ok: true, result: { status: 'accepted', localId: 'later',
          startFailure: { kind: 'launch_error', code: 'machine_offline', message: '"studio" is offline' } } });
        expect.soft(keptAtHome, facts).toEqual([expect.objectContaining({ localId: 'later' })]);
        const [kept] = keptAtHome;
        expect.soft(Reflect.get(Object(kept), 'resumeWhenAvailable') === true
          || Reflect.get(Object(Reflect.get(Object(kept), 'requestedAction')), 'kind') === 'send_now', facts).toBe(true);
        expect.soft(asked.filter(path => path.includes('/delivery/') || path.endsWith('/discard')), facts).toEqual([]);
        expect.soft(session.active, facts).toBe(false);
      }
      // Any other refusal stays one, also while that computer is off: the Home keeps nothing.
      computerOff = true; custodian = 'owner'; mintRefusal = { code: 'credential_scope_denied' };
      keptAtHome.length = 0;
      const refused = await executor.execute('session.message.send', { sessionId, message: 'Later', reply: 'none', localId: 'refused' }, person);
      expect.soft(refused, JSON.stringify({ refused, keptAtHome })).toMatchObject({ ok: true, result: { status: 'rejected' } });
      expect.soft(keptAtHome).toEqual([]);
      mintRefusal = undefined;
      computerOff = false; custodian = 'owner';
      // The Home has the message before the computer finishes registering its start endpoint.
      Object.assign(session, { active: false, metadata: JSON.stringify({ ...metadata, sessionExplicitStopV1: hold.stop }) });
      refusal = { ok: false, errorCode: 'RPC_METHOD_NOT_AVAILABLE', error: 'RPC method not available' };
      asked.length = 0;
      keptAtHome.length = 0;
      const reconnectSend = await executor.execute('session.message.send', {
        sessionId, message: 'Send during reconnect', reply: 'none', localId: 'reconnect-input',
      }, person);
      expect.soft(reconnectSend).toMatchObject({ ok: true, result: { status: 'accepted', localId: 'reconnect-input' } });
      expect.soft(reconnectSend.ok && reconnectSend.result).not.toHaveProperty('startFailure');
      expect.soft(keptAtHome).toEqual([expect.objectContaining({ localId: 'reconnect-input',
        requestedAction: { v: 1, kind: 'send_now' } })]);
      expect.soft(asked).toEqual(['/v1/actions/session.open/execution-authorization', `/v2/sessions/${sessionId}/pending`, '/v1/actions/session.open']);
      refusal = undefined;
      // Their Agent can't lift this person's own Stop there: nothing is asked of the Home or of that computer.
      Object.assign(session, { active: false, metadata: JSON.stringify({ ...metadata, sessionExplicitStopV1: hold.stop }) });
      asked.length = 0; routed.length = 0;
      const byAgent = await executor.execute(...work[1], { surface: 'agent', authority: 'account_automation', defaultSessionId: ownSessionId,
        actionCaller: { kind: 'session', sessionId: ownSessionId, starterDepth: 0, turnDepth: 1 },
        causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'yolo' },
        sessionInputSource: { sourceSessionId: ownSessionId, sourceTurnId: 'own-turn', via: 'action' } });
      expect.soft(byAgent, JSON.stringify({ byAgent, asked })).toMatchObject({ ok: false, errorCode: 'held_by_person' });
      expect.soft({ asked, routed }).toEqual({ asked: [], routed: [] });
      // That computer's own refusal reaches the person, and nothing is asked of a Session that isn't there.
      refusal = { ok: false, errorCode: 'agent_signed_out', error: 'Sign in to the Agent on that computer.' };
      Object.assign(session, { active: false, metadata: JSON.stringify(metadata) });
      routed.length = 0;
      expect.soft(await executor.execute(...work[1], person)).toMatchObject({ ok: false, errorCode: 'agent_signed_out', error: refusal.error });
      expect.soft(routed).toEqual([]);
    });
  }, 30_000);

it.each([['plain', true], ['plain', false], ['e2ee', true], ['e2ee', false]] as const)(
  'lets an Agent ask a Session shared with its person and read the answer (%s, running: %s)', async (mode, running) => {
    await withConfiguredDaemonTestHome({ prefix: 'happier-cli-agent-ask-' }, async () => {
      const home = 'https://home.test', serverIdentityId = 'srv_home';
      const ownSessionId = 'cmwiqxdcs00r2mcnz01awx7f8', sessionId = 'cmwiqxdcs00r2mcnz01awx7f9';
      const localId = 'agent-ask', turnId = 'accepted-turn', answerId = 'answer-message';
      const material = { type: 'legacy' as const, secret: new Uint8Array(32).fill(1) };
      const token = `header.${Buffer.from(JSON.stringify({ sub: 'guest', tokenEpoch: 4,
        provenance: { v: 1, kind: 'terminal', authority: 'account_automation' } })).toString('base64url')}.signature`;
      const credentials = { token, credentialProvenance: 'stored_session' as const, encryption: mode === 'e2ee' ? material : null };
      const contentKeyFingerprint = mode === 'plain' ? null : convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(
        createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee', material }).contentPublicKeyFingerprint);
      // The owner's Session key, sealed to the guest, and shared metadata that names no computer.
      const key = await createResourceDataKey({ suite: 'legacy', purpose: 'session', credentials: { token, encryption: material }, mode });
      const ctx = key.mode === 'e2ee' ? { encryptionKey: key.dataKey, encryptionVariant: 'dataKey' as const } : null;
      const stored = (payload: object) => ctx ? { t: 'encrypted', c: encryptSessionPayload({ ctx, payload }) } : { t: 'plain', v: payload };
      const sharedMetadata = { path: '', host: '', flavor: 'codex' };
      const session = createSessionRecordFixture({ id: sessionId, active: running, encryptionMode: mode, dataEncryptionKey: key.dataEncryptionKey,
        share: { accessLevel: 'edit', canApprovePermissions: false },
        metadata: ctx ? encryptSessionPayload({ ctx, payload: sharedMetadata }) : JSON.stringify(sharedMetadata) });
      const own = createSessionRecordFixture({ id: ownSessionId, active: true, encryptionMode: 'plain', metadata: JSON.stringify({ machineId: 'guest-machine' }) });
      const inputPath = `/v2/sessions/${sessionId}/messages/by-local-id/${localId}`;
      const row = (id: string, seq: number, payload: object, messageLocalId: string | null = null) => ({
        id, seq, localId: messageLocalId, createdAt: 1, updatedAt: 1, content: stored(payload) });
      const progress = (disposition = 'observing') => ({ v: 1, mode: 'wait', disposition, acceptedTurnId: turnId,
        outcome: { kind: 'answer', result: { sessionId, messageId: answerId } } });
      const waiting: unknown[] = [], observed: unknown[] = [], unexpected: string[] = [], sourceCalls: unknown[] = [];
      const notFound = (path: string) => Object.assign(new AxiosError(path), { response: { status: 404, data: { error: 'not found' } } });
      vi.spyOn(axios, 'get').mockImplementation(async url => {
        const { pathname } = new URL(String(url), home);
        if (pathname === `/v2/sessions/${sessionId}`) return { status: 200, data: { session } };
        if (pathname === `/v2/sessions/${ownSessionId}`) return { status: 200, data: { session: own } };
        if (pathname === '/v1/account/encryption/currentness') return { status: 200, data: { mode, version: 1, updatedAt: 1,
          signingKeyFingerprint: null, contentKeyFingerprint } };
        if (pathname === '/v2/account/settings') return { status: 200, data: { content: null, version: 1 } };
        if (pathname.endsWith('/messages/reply-capability')) return { status: 200, data: { v: 1, protocolVersions: [1] } };
        if (pathname === inputPath && waiting.length > 0) return { status: 200, data: { message: {
          ...row('input-message', 1, { role: 'user', content: { type: 'text', text: 'Question' } }, localId), acceptedTurnId: turnId,
          turn: { turnId, status: 'completed', startedAt: 1, updatedAt: 3, terminalAt: 3,
            transcriptAnchors: { startSeqInclusive: 1, endSeqInclusive: 2, finalAssistantMessageSeq: 2 } } } } };
        if (pathname === `${inputPath}/reply`) return { status: 200, data: { v: 1, status: 'available', progress: progress() } };
        if (pathname === `/v2/sessions/${sessionId}/pending`) return { status: 200, data: { pending: [] } };
        if (pathname === `/v1/sessions/${sessionId}/messages`) return { status: 200, data: { hasMore: false, messages: [
          row(answerId, 2, { role: 'agent', content: { type: 'text', text: 'On Monday' } })] } };
        unexpected.push(`GET ${pathname}`);
        throw notFound(pathname);
      });
      vi.spyOn(axios, 'post').mockImplementation(async (url, body) => {
        const { pathname } = new URL(String(url), home);
        if (pathname === `/v2/sessions/${sessionId}/pending`) {
          waiting.push(body);
          return { status: 200, data: { didWrite: true, terminal: false } };
        }
        if (pathname === `${inputPath}/reply`) {
          observed.push(body);
          return { status: 200, data: { v: 1, ok: true, progress: progress('inline') } };
        }
        unexpected.push(`POST ${pathname}`);
        throw notFound(pathname);
      });
      vi.stubGlobal('fetch', async () => Response.json({ features: {}, capabilities: { serverIdentity: { serverIdentityId } } }));
      network.connect = () => createApiSessionSocketStub({ emitWithAck: () => ({ ok: true }) });
      const executor = createCliActionExecutorFromCredentials({ credentials, serverId: configuration.activeServerId, serverIdentityId, serverApiUrl: home,
        getCurrentTurnWorkDepth: () => 0, pluginActionExecutionOwner: 'current_process',
        machineAdmissionTransport: async () => { throw new Error('No computer is named for this Session'); },
        // The asking Session holds no reply of a Session that isn't its person's own.
        sessionActionRpcTransport: async request => { sourceCalls.push(request); throw new Error('The asking Session holds no such reply'); },
        actionsSettingsProvider: { getActionsSettings: () => normalizeActionsSettingsV1({ v: 1 }), getAccountSettings: () => accountSettingsParse({}) } });
      const agent = { surface: 'agent', authority: 'account_automation', defaultSessionId: ownSessionId,
        actionCaller: { kind: 'session', sessionId: ownSessionId, starterDepth: 0, turnDepth: 0 },
        causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' },
        sessionInputSource: { sourceSessionId: ownSessionId, sourceTurnId: 'own-turn', via: 'action' } } as const;

      const later = await executor.execute('session.message.send', { sessionId, message: 'Question', reply: 'return', localId }, agent);
      expect.soft(later, JSON.stringify({ later, unexpected })).toMatchObject({ ok: false, errorCode: 'session_reply_return_unavailable', error: expect.stringContaining('"wait"') });
      expect.soft(waiting).toEqual([]);

      const asked = await executor.execute('session.message.send', { sessionId, message: 'Question', reply: 'wait', localId, timeoutSeconds: 5 }, agent);
      const facts = JSON.stringify({ asked, waiting, observed, sourceCalls, unexpected });
      expect.soft(asked, facts).toMatchObject({ ok: true, result: { status: 'replied', localId, outcome: { kind: 'answer', text: 'On Monday' } } });
      // It goes as its person's own message does: nothing names the asking Session, and only a stopped Session is asked to start.
      expect.soft(waiting, facts).toEqual([expect.objectContaining({ localId, reply: { mode: 'wait' } })]);
      expect.soft(Reflect.get(Object(waiting[0]), 'resumeWhenAvailable'), facts).toBe(running ? undefined : true);
      const { content, ciphertext } = Object(waiting[0]);
      const opened = openSessionStoredContent({ ...(ctx ? { mode: 'e2ee' as const, ctx } : { mode: 'plain' as const, ctx: null }),
        content: content ?? { t: 'encrypted', c: ciphertext } });
      expect.soft(opened, facts).toMatchObject({ content: { text: 'Question' } });
      expect.soft(JSON.stringify(opened)).not.toContain(ownSessionId);
      expect.soft(observed, facts).toEqual([{ kind: 'inline' }]);
      expect.soft(sourceCalls, facts).toEqual([]);
    });
  });
