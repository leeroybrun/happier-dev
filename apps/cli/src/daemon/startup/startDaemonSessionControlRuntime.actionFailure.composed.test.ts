import { randomBytes } from 'node:crypto';
import axios from 'axios';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import type { ActionId } from '@happier-dev/protocol';
import { refuseAgentActionWithoutRequesterSignInV1, SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { StrictJsonValueSchema } from '@happier-dev/protocol/json/strictJsonValue';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { rememberRequesterActionChoices } from '@/settings/accountSettings/withheldRequesterAccountSettings';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { sealSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import type { startDaemonControlServer } from '@/daemon/controlServer';
import { hostedSessionFixture } from '@/daemon/testkit/hostedSession.testkit';
import { createInstalledProjectAgentDaemonFixture } from '@/daemon/testkit/installedProjectAgentDaemonFixture';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { readScopedSessionRequester } from '@/daemon/spawn/scopedSessionLaunch';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { logger } from '@/ui/logger';
import { writeDaemonSettingsFixture } from '@/daemon/testkit/fakeDaemonLifecycle.testkit';
import { reloadConfiguration } from '@/configuration';
import { adoptSessionsFromMarkers } from '@/daemon/reattach';
import { readSessionMarker, removeSessionMarker, writeSessionMarker } from '@/daemon/sessionRegistry';
import { reopenScopedSessionAtHomeRequest } from '@/daemon/sessions/reopenScopedSession';
import { buildSessionRunnerRespawnDescriptorV1FromSpawnOptions } from '@/daemon/processSupervision/sessionRunnerRespawnDescriptor';
import type { SpawnSessionOptions } from '@/session/shared/spawnSessionContract';

const boundary = vi.hoisted(() => ({ control: null as Parameters<typeof startDaemonControlServer>[0] | null }));
// Only the private listener and Home HTTP are substituted. Runner custody,
// Session Action dispatch, Account preparation and failure projection are real.
vi.mock('@/daemon/controlServer', () => ({ startDaemonControlServer: async (input: Parameters<typeof startDaemonControlServer>[0]) => {
  boundary.control = input;
  return { port: 43129, stop: async () => {} };
} }));
afterEach(() => { vi.restoreAllMocks(); boundary.control = null; });
afterAll(() => pluginReloadController.shutdown());

it.each(['exception', 'database', 'carried refusal', 'unauthenticated Home', 'Home scope refusal'] as const)(
  'preserves the first cause of a Session Account Action %s instead of inventing a target refusal', async scenario => {
    const home = 'srv_session_action_failure';
    const h = await createInstalledProjectAgentDaemonFixture(() => boundary.control, undefined, true, undefined, undefined, {
      ordinaryAccountSession: true, externalActionAccountId: 'requester', homeServerIdentityId: home,
      resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: home, machineId: 'machine' }),
      agentIsolation: { read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }) },
    });
    const serverId = h.f.bootstrap.attribution.serverId;
    await writeDaemonSettingsFixture(h.f.directory, { activeServerId: serverId,
      servers: { [serverId]: { id: serverId, name: 'Failure Home', serverUrl: 'https://session-home.test',
        webappUrl: 'https://session-home.test', createdAt: 0, updatedAt: 0, lastUsedAt: 0,
        homeConnectionDescriptorAuthority: 'exact', homeConnectionDescriptor: { v: 1, homeServerIdentityId: home,
          canonicalServerUrl: 'https://session-home.test', revision: 1,
          endpoints: [{ kind: 'https', url: 'https://session-home.test' }] },
      } }, machineIdByServerId: { [serverId]: 'machine' }, lastTokenSubByServerId: { [serverId]: 'requester' },
    });
    reloadConfiguration();
    const installed = await h.machine.resolveInstalledAccountObservationRuntime(h.signal);
    expect(installed?.accountId).toBe('requester');
    expect(await installed?.isCurrent()).toBe(true);
    const originalRead = vi.mocked(axios.get).getMockImplementation()!;
    const cause = scenario === 'exception' ? new TypeError('synthetic-private-input')
      : Object.assign(new Error('synthetic-private-query'), { name: 'PrismaClientKnownRequestError', code: 'P2028' });
    const carried = { ok: false as const, errorCode: 'target_unavailable', error: 'target_unavailable',
      details: { requiredFact: 'machine_installation_origin' } };
    const homeRefusal = scenario === 'unauthenticated Home'
      ? { status: 401, responseCode: 'synthetic-private-http-body', code: 'not_authenticated' }
      : scenario === 'Home scope refusal'
        ? { status: 403, responseCode: 'credential_scope_denied', code: 'credential_scope_denied' }
        : undefined;
    let failedRead = false;
    vi.mocked(axios.get).mockImplementation(async (...args) => {
      if (new URL(String(args[0])).pathname === '/v1/account/profile') {
        failedRead = true;
        if (homeRefusal) {
          return { status: homeRefusal.status, data: { error: homeRefusal.responseCode, message: 'synthetic-private-http-message' } };
        }
        throw scenario === 'carried refusal' ? new Error('synthetic-private-wrapper', { cause: carried }) : cause;
      }
      return originalRead(...args);
    });
    const warning = vi.spyOn(logger, 'warnLocalFile');
    const response = await h.dispatch({ kind: 'action.execute', surface: 'agent', actionId: 'artifact.delete',
      requestId: h.operationBase().requestId, input: { artifactId: 'own-draft', expectedRevision: { headerVersion: 1, bodyVersion: 1 } },
      witness: { turnId: 'failure-turn', inputId: 'failure-input', userMessageSeq: 1, userMessageSeqs: [1], workDepth: 0,
        agentStartCaller: { kind: 'session', sessionId: h.sessionId, starterDepth: 0, turnDepth: 0 }, callerPermissionMode: 'default' },
    });
    expect(failedRead, JSON.stringify(response)).toBe(true);
    if (scenario === 'carried refusal') {
      expect(response).toMatchObject({ ok: true, result: { kind: 'action.execution', outcome: carried } });
    } else if (homeRefusal) {
      expect(response).toMatchObject({ ok: true, result: { kind: 'action.execution', outcome: {
        ok: false, errorCode: homeRefusal.code, error: homeRefusal.code,
        failureCause: { phase: 'session_account.credentialed_factory', errorCode: homeRefusal.code, httpStatus: homeRefusal.status },
      } } });
    } else {
      const failureCause = { phase: 'session_account.credentialed_factory',
        errorClass: scenario === 'exception' ? 'TypeError' : 'PrismaClientKnownRequestError',
        errorCode: scenario === 'exception' ? null : 'P2028', httpStatus: null };
      expect(response).toMatchObject({ ok: true, result: { kind: 'action.execution', outcome: {
        ok: false, errorCode: 'internal_error', error: 'internal_error', failureCause,
      } } });
      expect(warning).toHaveBeenCalledWith('[Session Account Action] Failed', expect.objectContaining({ failureCause }));
      expect(JSON.stringify(warning.mock.calls)).not.toContain('synthetic-private');
    }
    expect(JSON.stringify(response)).not.toContain('synthetic-private');
    expect(h.nativeEffects()).toBe(0);
  }, 120_000,
);

it('names the lost requester sign-in of another person’s Session instead of listing the installed Account’s Sessions', async () => {
  const home = 'srv_session_action_lost_requester';
  // The daemon restarted: the Session keeps its requester, whose retained sign-in no longer loads.
  const h = await createInstalledProjectAgentDaemonFixture(() => boundary.control, undefined, true, undefined, undefined, {
    homeServerIdentityId: home, retainIncompleteRequesterCustody: true,
    credentials: { token: `e30.${Buffer.from(JSON.stringify({ sub: 'custodian' })).toString('base64url')}.signature`, encryption: null },
    resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: home, machineId: 'machine' }),
    agentIsolation: { read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }) },
  });
  expect(h.tracked.requesterWorkAttributionV1?.accountId).toBe('requester');
  const homePaths: string[] = [];
  for (const method of ['get', 'post'] as const) {
    const original = vi.mocked(axios[method]).getMockImplementation()!;
    vi.mocked(axios[method]).mockImplementation(async (...args: Parameters<typeof original>) => {
      homePaths.push(new URL(String(args[0])).pathname);
      return await original(...args);
    });
  }
  const response = await h.dispatch({ kind: 'action.execute', surface: 'agent', actionId: 'session.list',
    requestId: h.operationBase().requestId, input: { limit: 10, includeRows: true },
    witness: { turnId: 'list-turn', inputId: 'list-input', userMessageSeq: 1, userMessageSeqs: [1], workDepth: 0,
      agentStartCaller: { kind: 'session', sessionId: h.sessionId, starterDepth: 0, turnDepth: 0 }, callerPermissionMode: 'default' },
  });
  expect(response, JSON.stringify(response)).toMatchObject({ ok: true, result: { kind: 'action.execution', outcome: {
    ok: false, errorCode: expect.stringMatching(/^requester_session_/u), failureCause: { phase: 'session_account.requester_runtime' },
  } } });
  expect(homePaths.filter(path => /^\/v[12]\/sessions(?:\/|$)|^\/v1\/actions\//u.test(path))).toEqual([]);
}, 120_000);

it('refuses the Agent of a Session without its person’s sign-in before the Machine owner’s credentials are used', async () => {
  const home = 'srv_session_action_scoped_guest';
  const h = await createInstalledProjectAgentDaemonFixture(() => boundary.control, undefined, true, undefined, undefined, {
    ordinaryAccountSession: true, externalActionAccountId: 'custodian', homeServerIdentityId: home,
    credentials: { token: `e30.${Buffer.from(JSON.stringify({ sub: 'custodian' })).toString('base64url')}.signature`, encryption: null },
    resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: home, machineId: 'machine' }),
    agentIsolation: { read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }) },
  });
  const homePaths: string[] = [];
  for (const method of ['get', 'post'] as const) {
    const original = vi.mocked(axios[method]).getMockImplementation()!;
    vi.mocked(axios[method]).mockImplementation(async (...args: Parameters<typeof original>) => {
      homePaths.push(new URL(String(args[0])).pathname);
      return await original(...args);
    });
  }
  const runFor = (accountId: string) => {
    h.tracked.scopedSessionRequester = { homeServerIdentityId: home,
      attribution: { ...h.f.bootstrap.attribution, serverId: home, accountId } };
  };
  const targets = [{ ref: 'other-work', expect: { level: 'proven' } }];
  const execute = async (actionId: ActionId, input: unknown) => await h.dispatch({ kind: 'action.execute', surface: 'agent', actionId,
    requestId: h.operationBase().requestId, input: StrictJsonValueSchema.parse(input),
    witness: { turnId: 'stop-turn', inputId: 'stop-input', userMessageSeq: 1, userMessageSeqs: [1], workDepth: 0,
      agentStartCaller: { kind: 'session', sessionId: h.sessionId, starterDepth: 0, turnDepth: 0 }, callerPermissionMode: 'default' },
  });

  runFor('guest');
  for (const [actionId, input] of [
    ['machines.processes.stop', { machineId: 'machine', targets }],
    ['machines.processes.kill', { machineId: 'machine', targets, tree: false }],
    ['machines.processes.leftBehind.cleanUp', { machineId: 'machine', refs: ['other-work'] }],
    ['session.stop', { sessionId: 'guest-other-session' }],
  ] satisfies ReadonlyArray<readonly [ActionId, unknown]>) {
    const response = await execute(actionId, input);
    expect(response, actionId).toMatchObject({ ok: true, result: { kind: 'action.execution', outcome: {
      ok: false, errorCode: 'requester_account_material_unavailable', error: refuseAgentActionWithoutRequesterSignInV1().error,
      effectAttempted: false, failureCause: { nativeErrorReason: SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 },
    } } });
  }
  // The Session's process saves its own title unless its person said no. The start brought what they chose.
  const setTitle = () => execute('session.title.set', { sessionId: h.sessionId, title: 'From the Agent' });
  const choose = (settingsVersion: number, choice: object) => rememberRequesterActionChoices('guest', { settingsVersion,
    settings: normalizeActionsSettingsV1({ v: 1, actions: { 'session.title.set': choice } }) });
  choose(1, {});
  expect(await setTitle()).toMatchObject({ result: { outcome: { ok: false, failureCause: { nativeErrorReason: SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } } } });
  choose(2, { disabledSurfaces: ['agent'] });
  expect(await setTitle()).toMatchObject({ result: { outcome: { ok: false, errorCode: 'action_disabled' } } });
  choose(3, { approvalRequiredSurfaces: ['agent'] });
  expect(await setTitle()).toMatchObject({ result: { outcome: { ok: false, errorCode: 'approvals_not_supported', error: refuseAgentActionWithoutRequesterSignInV1().error } } });
  // Reading a file needs no sign-in of theirs. Their Agent still gets it only past their own choices, and never here.
  const readFile = () => execute('daemon.filesystem.readFile', { rootPath: '/', path: 'note.txt' });
  const chooseReading = (settingsVersion: number, choice: object, allowed = false) => rememberRequesterActionChoices('guest', {
    settingsVersion,
    settings: normalizeActionsSettingsV1({ v: 1, actions: { 'daemon.filesystem.readFile': choice },
      ...(allowed ? { approvalWaivedSurfaces: { 'daemon.filesystem.readFile': ['agent'] } } : {}) }),
  });
  chooseReading(4, { disabledSurfaces: ['agent'] });
  expect(await readFile()).toMatchObject({ result: { outcome: { ok: false, errorCode: 'action_disabled' } } });
  chooseReading(5, { approvalRequiredSurfaces: ['agent'] });
  expect(await readFile()).toMatchObject({ result: { outcome: { ok: false, errorCode: 'approvals_not_supported' } } });
  for (const [version, allowed] of [[6, false], [7, true]] as const) {
    chooseReading(version, {}, allowed);
    expect(await readFile()).toMatchObject({ result: { outcome: { ok: false, errorCode: 'requester_account_material_unavailable',
      failureCause: { nativeErrorReason: SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } } } });
  }
  expect(homePaths).toEqual([]);

  // The Machine owner's own scoped Session still acts as that owner.
  runFor('custodian');
  await execute('session.stop', { sessionId: 'owner-other-session' });
  expect(homePaths).toContain(`/v2/sessions/${h.sessionId}`);
  expect(h.nativeEffects()).toBe(0);
}, 120_000);

it.each([
  ['e2ee', 'session.spawn_new', 'daemon restart with its runner alive'],
  ['e2ee', 'session.spawn_new', 'Stop and a message-only wake'],
  ['e2ee', 'review.start', 'initial start'],
  ['plain', 'session.spawn_new', 'initial start'],
] as const)("runs the tools of a guest's Session with their Approval Profile (%s Account, %s, %s)", async (mode, actionId, lifecycle) => {
  const home = 'srv_session_action_guest_tools';
  let running = false;
  const sealed = sealSessionOwnerMetadataEnvelopeV1({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
    material: { type: 'legacy', secret: randomBytes(32) }, ownerMetadata: { v: 1, workspace: { path: '/repo', host: 'guest' } }, randomBytes });
  const h = await createInstalledProjectAgentDaemonFixture(() => boundary.control, undefined, false, undefined, undefined, {
    externalActionAccountId: 'custodian', homeServerIdentityId: home,
    credentials: { token: `e30.${Buffer.from(JSON.stringify({ sub: 'custodian' })).toString('base64url')}.signature`, encryption: null },
    resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: home, machineId: 'machine' }),
    agentIsolation: { read: () => ({ enabled: false, status: { kind: 'disabled' }, workspaceRoots: [] }) },
    readAdditionalHttpResponse: async url => {
      const { pathname } = new URL(url);
      if (pathname === '/v2/sessions') return { status: 200, data: { sessions: [], nextCursor: null, hasNext: false } };
      // An encrypted guest's own record of the Session opens only on their devices.
      return running && mode === 'e2ee' && pathname === '/v2/sessions/project-session' ? { status: 200, data: { session: createSessionRecordFixture({
        id: 'project-session', encryptionMode: mode, metadata: 'c2VhbGVk', metadataLayoutVersion: 1,
        ownerMetadata: sealed, dataEncryptionKey: 'c2VhbGVk', share: null }) } } : undefined;
    },
  });
  h.tracked.requesterSessionRuntimeContext = { ...h.requester, bootstrap: { ...h.requester.bootstrap, accountEncryptionMode: mode,
    ...(mode === 'e2ee' && actionId === 'session.spawn_new' ? { settingsWithheld: true, getBoundSessionId: () => h.sessionId } : {}) } };
  running = true;
  const { serverId, accountId, machineId, installationId } = h.f.bootstrap.attribution;
  // What this computer keeps of the start the guest's Home signed.
  h.tracked.scopedSessionRequester = readScopedSessionRequester({ token: 'installed-token', options: { spawnActionContext: {
    externalActionExecutionAuthorization: { v: 1, token: 'home-signed-start', binding: { actionId,
      authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: 'plain', accountId, custodianAccountId: 'custodian',
      serverIdentityId: serverId, machineId, installationId, requestId: 'guest-start', requestEnvelopeDigest: 'a'.repeat(43),
      target: { kind: 'machine', machineId }, restrictedTarget: true } } } } });
  if (!h.tracked.scopedSessionRequester) throw new Error('Expected the kept start');
  const firstProfile = { id: '46a7d588-9004-4a56-87cb-fdac75575d30', name: 'First profile' };
  const stricterProfile = { id: '445ad483-db03-4c8f-a7c9-03d1084068f9', name: 'Stricter profile',
    actions: { 'session.list': { enabled: false } } };
  if (mode === 'e2ee' && actionId === 'session.spawn_new') {
    h.tracked.scopedSessionRequester = { ...h.tracked.scopedSessionRequester,
      limits: { ...h.tracked.scopedSessionRequester.limits!, approvalProfileId: firstProfile.id },
      startValues: { approvalProfile: firstProfile } };
  }
  const list = async () => await h.dispatch({ kind: 'action.execute', surface: 'agent', actionId: 'session.list',
    requestId: h.operationBase().requestId, input: { limit: 10 },
    witness: { turnId: 'list-turn', inputId: 'list-input', userMessageSeq: 1, userMessageSeqs: [1], workDepth: 0,
      agentStartCaller: { kind: 'session', sessionId: h.sessionId, starterDepth: 0, turnDepth: 0 }, callerPermissionMode: 'default' },
  });
  const response = await list();
  expect(response, JSON.stringify(response)).toMatchObject({ ok: true, result: { kind: 'action.execution', outcome: { ok: true } } });
  if (mode === 'plain') return;
  if (actionId === 'session.spawn_new') {
    const attribution = h.tracked.scopedSessionRequester.attribution;
    const command = 'happier session-runner';
    const marker = {
      trackingKey: h.tracked.trackingKey, pid: h.runner.pid, processStartTimeMs: h.runner.processStartTimeMs,
      startedBy: 'daemon', happySessionId: h.sessionId, cwd: h.cwd,
      scopedSessionRequester: h.tracked.scopedSessionRequester,
      requesterWorkAttributionV1: h.tracked.requesterWorkAttributionV1,
    };
    const startMarker = { ...marker, respawn: { version: 1, directory: h.cwd } } as const;
    await writeSessionMarker(startMarker);
    h.tracked.hostedSession = hostedSessionFixture();
    const opening = { kind: 'session.open.attest' as const, phase: 'commit' as const,
      request: { kind: 'create' as const, sessionId: h.sessionId, cwd: h.cwd }, providerSessionId: null };
    h.tracked.agentRuntimeDaemonServiceSessionOpenAttestation = { request: opening.request, providerSessionId: null };
    const updated = { ...opening, requestId: 'follow-stricter-profile', ownerRuntimeFacts: { approvalProfile: stricterProfile } };
    expect(await h.dispatch(updated)).toMatchObject({ ok: true, result: { status: 'recorded' } });
    expect(await list()).toMatchObject({ ok: true, result: { outcome: { ok: false, errorCode: 'action_disabled' } } });
    expect(h.tracked.scopedSessionRequester.startValues?.approvalProfile).toEqual(firstProfile);
    // A runner can report its original launch descriptor again after the protected publication.
    await writeSessionMarker(startMarker);
    if (lifecycle === 'Stop and a message-only wake') {
      await removeSessionMarker(marker.trackingKey);
      const launched: SpawnSessionOptions[] = [];
      expect(await reopenScopedSessionAtHomeRequest({
        token: 'machine-bearer', serverId, machineId, serverHttpBaseUrl: 'https://session-home.test',
        // The native launch boundary reports the restarted runner and its launch descriptor.
        spawnSession: async options => {
          launched.push(options);
          const respawn = buildSessionRunnerRespawnDescriptorV1FromSpawnOptions(options);
          if (!respawn) throw new Error('Expected the wake launch descriptor');
          await writeSessionMarker({ ...marker, scopedSessionRequester: options.scopedSessionReopen?.requester, respawn });
          return { type: 'success', sessionId: h.sessionId };
        },
      }, { target: { homeId: attribution.serverId, accountId, sessionId: h.sessionId, machineId, installationId },
        request: { requestId: 'message-only-wake', requestedAt: 5 } })).toBe(true);
      expect(launched).toMatchObject([{ approvalProfileId: stricterProfile.id,
        scopedSessionReopen: { followedApprovalProfile: stricterProfile } }]);
    }
    const kept = await readSessionMarker(marker.trackingKey);
    if (!kept) throw new Error('Expected the runner marker');
    h.trackedSessionsByKey.clear();
    expect(await adoptSessionsFromMarkers({
      markers: [kept], trackedSessionsByKey: h.trackedSessionsByKey,
      happyProcesses: [{ pid: h.runner.pid, command, type: 'daemon-spawned-session' }],
      processIdentityByPid: new Map([[h.runner.pid, { pid: h.runner.pid, processStartTimeMs: h.runner.processStartTimeMs, command }]]),
    })).toMatchObject({ adopted: 1 });
    // The test Home supplies the same admitted requester credentials after daemon adoption.
    const adopted = h.trackedSessionsByKey.get(marker.trackingKey)!;
    adopted.requesterSessionRuntimeContext = h.tracked.requesterSessionRuntimeContext;
    expect(await list()).toMatchObject({ ok: true, result: { outcome: { ok: false, errorCode: 'action_disabled' } } });
    return;
  }
  // A Session this computer kept no start for says what to do.
  h.tracked.scopedSessionRequester = { ...h.tracked.scopedSessionRequester, limits: undefined };
  expect(await list()).toMatchObject({ ok: true, result: { outcome: { ok: false, errorCode: 'approval_context_unavailable',
    error: expect.stringMatching(/start a new session/iu) } } });
}, 120_000);
