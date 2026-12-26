import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { decodeExternalActionHttpBodyV1 } from '@happier-dev/protocol/actions/externalActionHttpTransportV1';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { AiLaunchProfileV1Schema } from '@happier-dev/protocol/profiles/read';
import { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } from '@happier-dev/protocol/profiles/v2/schema';
import { BUILT_IN_ROLES_V1 } from '@happier-dev/protocol/prompts/roles/builtInRolesV1';
import { resolveRolesSnapshotV1 } from '@happier-dev/protocol/prompts/roles/resolveRoleSelectionV1';
import { projectRequesterRolesV1, readRequesterRoleSourcesV1 } from '@happier-dev/protocol/prompts/roles/requesterRolesV1';
import { RoleArtifactV1Schema } from '@happier-dev/protocol/prompts/roles/roleArtifactV1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SessionCreationKeyV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationIdentityV1';
import { PendingRequestedActionV1Schema } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { MACHINE_ACCESS_LOSS_SERVER_ORIGIN } from '@happier-dev/protocol/socketRpc';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RpcHandler, RpcHandlerContext } from '@/api/rpc/types';
import type { ScopedSessionRequester } from '@/daemon/spawn/scopedSessionLaunch';
import type { SessionRunnerRespawnDescriptorV1 } from '@/daemon/processSupervision/sessionRunnerRespawnDescriptor';
import { legacyPidSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { SPAWN_SESSION_ERROR_CODES, type SpawnSessionOptions, type SpawnSessionResult } from '@/session/shared/spawnSessionContract';
import { createReplayMessagesPage } from '@/session/replay/replayMessagesFixture.testkit';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';

describe('reopening a stopped Session of another person', () => {
  const sessionId = 'guest-session';
  const typedPresetValue = 'typed-into-the-preset';
  const previousHome = process.env.HAPPIER_HOME_DIR;
  let home: Server;
  let homeDir: string;
  let answer: () => Readonly<{ status: number; body: unknown }>;
  /** The newest message of the Agent, which only the Session's own signed read gets. */
  let agentAnsweredAt: number | undefined;
  /** What waits in the Session, which only its own signed read gets as well. */
  let pending: readonly unknown[];
  let reportAnswer: Readonly<{ status: number; body: unknown }>;
  let asked: string[];
  let started: SpawnSessionOptions[];
  /** What this Machine told the Home about a start that failed. */
  let reported: unknown[];
  /** The Sessions whose waiting start this Machine gave back to the Home as its own answer. */
  let refusedStarts: string[];

  beforeEach(async () => {
    asked = [];
    reportAnswer = { status: 200, body: { didFail: true } };
    started = [];
    reported = [];
    refusedStarts = [];
    agentAnsweredAt = undefined;
    pending = [];
    homeDir = await mkdtemp(join(tmpdir(), 'happier-scoped-reopen-'));
    process.env.HAPPIER_HOME_DIR = homeDir;
    home = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', chunk => chunks.push(chunk));
      request.on('end', () => {
        const { pathname } = new URL(request.url ?? '', 'http://home.test');
        asked.push(pathname);
        if (pathname === `/v2/sessions/${sessionId}/pending/activation/fail`) {
          reported.push(decodeExternalActionHttpBodyV1(JSON.parse(Buffer.concat(chunks).toString('utf8')))?.body);
          response.writeHead(reportAnswer.status, { 'content-type': 'application/json' });
          response.end(JSON.stringify(reportAnswer.body));
          return;
        }
        // The Home shows this Session only beside the start it signed.
        const signed = chunks.length > 0 && decodeExternalActionHttpBodyV1(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        const messages = signed && agentAnsweredAt !== undefined && pathname === `/v1/sessions/${sessionId}/messages`;
        const { status, body } = signed && pathname === `/v2/sessions/${sessionId}/pending` ? { status: 200, body: { pending } } : messages ? { status: 200, body: createReplayMessagesPage({ hasMore: true, messages: [{ seq: agentAnsweredAt, localId: null,
          sidechainId: null, messageRole: 'agent', createdAt: 1, updatedAt: 1, content: { t: 'encrypted', c: 'sealed' } }] }) } : signed ? answer() : { status: 404, body: { error: 'Session not found' } };
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(body));
      });
    });
    await new Promise<void>(resolve => home.listen(0, '127.0.0.1', resolve));
    vi.resetModules();
  });

  afterEach(async () => {
    await new Promise(resolve => home.close(resolve));
    if (previousHome === undefined) delete process.env.HAPPIER_HOME_DIR; else process.env.HAPPIER_HOME_DIR = previousHome;
    await rm(homeDir, { recursive: true, force: true });
  });

  /** Two runners of the Session ended: one is settled, the other left its marker behind. A third may still be there. */
  async function stopGuestSession({ exiting = false, place = {}, movedAtSeq, copies = false, role, startValues, sealsSignIn = false }: { exiting?: boolean; movedAtSeq?: number; copies?: boolean;
    role?: ScopedSessionRequester['role']; startValues?: ScopedSessionRequester['startValues']; sealsSignIn?: boolean; place?: Partial<SessionRunnerRespawnDescriptorV1> } = {}) {
    const { readOrCreateInstallationIdentitySync } = await import('@/daemon/identity/store');
    const { removeSessionMarker, writeSessionMarker } = await import('@/daemon/sessionRegistry');
    const { installationId } = readOrCreateInstallationIdentitySync();
    const attribution = { serverId: 'home', accountId: 'guest', machineId: 'machine', installationId };
    const { readCurrentProcessIdentity } = await import('@/daemon/processIdentity');
    const present = exiting ? [(await readCurrentProcessIdentity())!] : [];
    for (const { pid, processStartTimeMs } of [...[12_351, 12_352].map(pid => ({ pid, processStartTimeMs: 1 })), ...present]) {
      await writeSessionMarker({ trackingKey: legacyPidSessionTrackingKey(pid), pid, processStartTimeMs, happySessionId: sessionId,
        respawn: { version: 1, directory: '/stored/folder', permissionMode: 'read-only', vendorResumeId: 'stored-conversation', ...place },
        scopedSessionRequester: { homeServerIdentityId: 'home', attribution,
          sessionKeyDigest: 'c'.repeat(64),
          startValues: { ...(copies ? { recap: { copies: { sessionId: 'source', upToSeqInclusive: 40, sessionKeyDigest: 'd'.repeat(64) } } } : {}), launchProfile: AiLaunchProfileV1Schema.parse({ id: 'preset', name: 'Preset',
            environmentVariables: [{ name: 'NOTE', value: typedPresetValue }] }), ...startValues },
          ...(role ? { role } : {}),
          picks: { secretReferenceOverlay: { v: 1, bindings: { PROJECT_KEY: { ref: 'happier:shared-secret:v1:project-key', revision: 2 } } } },
          start: { v: 1, token: 'signed-start', binding: {
            actionId: 'session.spawn_new', authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: 'plain',
            accountId: 'guest', custodianAccountId: 'owner', serverIdentityId: 'home', machineId: 'machine', installationId,
            requestId: 'start', requestEnvelopeDigest: 'a'.repeat(43), restrictedTarget: true, target: { kind: 'machine', machineId: 'machine' },
            ...(sealsSignIn ? { accountEncryptionMode: 'e2ee' as const, restrictedSessionSpawnCodec: true as const, restrictedSpawnBeforeActionSelection: [], sealsRequesterSignIn: true as const } : {}),
            ...(movedAtSeq === undefined ? {} : { accountEncryptionMode: 'e2ee' as const, restrictedSessionSpawnCodec: true as const, restrictedSpawnBeforeActionSelection: [], movesSession: { sessionId, fromMachineId: 'before', fromInstallationId: 'instance-before', atSeq: movedAtSeq } }) } } } });
    }
    await removeSessionMarker(legacyPidSessionTrackingKey(12_351));
    expect(await readKeptText()).toContain(typedPresetValue);
    return attribution;
  }

  async function readKeptText(): Promise<string> {
    const files = (await readdir(homeDir, { recursive: true })).filter(name => /(?:daemon-sessions|daemon-scoped-sessions)[^/\\]*[/\\].+\.json$/u.test(name));
    return (await Promise.all(files.map(name => readFile(join(homeDir, name), 'utf8')))).join('\n');
  }

  async function machine(result: SpawnSessionResult = { type: 'success', sessionId },
    activity?: { settleMessageSends: (id: string) => Promise<boolean>; onSpawn: () => void }) {
    const reopening = await import('./reopenScopedSession');
    const host = { token: 'machine-bearer', serverId: 'local-home', machineId: 'machine',
      serverHttpBaseUrl: `http://127.0.0.1:${(home.address() as AddressInfo).port}`,
      ...(activity ? { settleMessageSends: activity.settleMessageSends } : {}),
      spawnSession: async (options: SpawnSessionOptions) => { started.push(options); activity?.onSpawn(); return result; },
      refuseStart: async (id: string) => { refusedStarts.push(id); } };
    return { reconnect: () => reopening.reopenWaitingScopedSessions(host),
      ended: (startedFor?: Parameters<typeof reopening.reopenEndedScopedSession>[2]) => reopening.reopenEndedScopedSession(host, sessionId, startedFor),
      hint: (target: Parameters<typeof reopening.reopenScopedSessionAtHomeRequest>[1]['target']) =>
        reopening.reopenScopedSessionAtHomeRequest(host, { target, request: { requestId: 'waiting-message', requestedAt: 5 } }) };
  }

  const waitingRow = (localId: string, createdAt: number, { status = 'queued', requestedAction = { v: 1, kind: 'enqueue' } }: { status?: string; requestedAction?: unknown } = {}) =>
    ({ localId, createdAt, status, deliveryStatus: { status }, requestedAction });

  const detail = (session: Partial<Parameters<typeof createSessionRecordFixture>[0]>) => ({ status: 200, body: {
    session: createSessionRecordFixture({ id: sessionId, encryptionMode: 'plain', metadataLayoutVersion: 1, share: null,
      ownerMetadata: { t: 'plain', v: { v: 1 } }, ...session }),
    accessKey: { machineEnvelope: null }, restrictedRuntimeAdmission: { v: 1 } } });

  it.each([true, false])('waits for the exact direct Plain send before using the kept start (direct delivered: %s)', async delivered => {
    const attribution = await stopGuestSession();
    const target = { homeId: attribution.serverId, accountId: attribution.accountId, sessionId,
      machineId: attribution.machineId, installationId: attribution.installationId };
    const { createSpawnRequestCoalescer } = await import('../spawn/spawnRequestCoalescer');
    const launches = createSpawnRequestCoalescer();
    const releaseDirect = Promise.withResolvers<void>();
    const observed = Promise.withResolvers<'waiting' | 'scoped start'>();
    const waiting = { status: 'waiting' as const, requestId: 'waiting-message', requestedAt: 5, admittedTarget: target };
    let consumed = false;
    answer = () => detail(consumed ? { active: true } : { pendingActivationAuthorization: waiting });
    const f = await machine(undefined, {
      settleMessageSends: id => {
        observed.resolve('waiting');
        return launches.settleMessageSends(id);
      },
      onSpawn: () => observed.resolve('scoped start'),
    });
    const direct = launches.runMessageSend(sessionId, async () => {
      await releaseDirect.promise;
      consumed = delivered;
    });
    const hint = f.hint(target);
    try {
      expect(await observed.promise).toBe('waiting');
    } finally {
      releaseDirect.resolve();
      await Promise.all([hint, direct]);
    }
    expect(started).toHaveLength(delivered ? 0 : 1);
    expect(reported).toEqual([]);
  });

  // Somebody else's message may start it, and the person may have chosen a lower mode meanwhile. Their own message names theirs.
  it.each([['yolo', 'default'], ['safe-yolo', 'default'], ['default', 'default'], [undefined, 'default'], ['read-only', 'read-only'], ['plan', 'plan']] as const)(
    'kept %s, starts again in %s', async (permissionMode, startsIn) => {
      const { installationId } = await stopGuestSession({ place: { permissionMode } });
      answer = () => detail({ pendingActivationAuthorization: { status: 'waiting', requestId: 'waiting-message', requestedAt: 5,
        admittedTarget: { homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId } } });
      await (await machine()).reconnect();
      expect(started.map(options => options.permissionMode)).toEqual([startsIn]);
      // Whatever their own message or App then says is newer.
      expect(started[0]?.permissionModeUpdatedAt).toBe(0);
    });

  it("starts again in the mode of the person's Preset when the start named none, whoever's message starts it", async () => {
    const { projectSessionSpawnStartV1 } = await import('@happier-dev/protocol/sessions/creation/projectSessionSpawnStartV1');
    const { buildSessionRunnerRespawnDescriptorV1FromSpawnOptions } = await import('@/daemon/processSupervision/sessionRunnerRespawnDescriptor');
    const agentTarget = { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } as const;
    const key = buildBackendTargetKeyV2(agentTarget);
    const preset = LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: 'preset', name: 'Only reads', createdAt: 1, updatedAt: 1,
      preferredAgentTargetKey: key, defaultPermissionModeByTargetKey: { [key]: 'read-only' } });
    const prepared = projectSessionSpawnStartV1({ creationKey: SessionCreationKeyV1Schema.parse('start'), executionTarget: { serverId: 'home', machineId: 'machine' },
      directory: { kind: 'path', path: '/stored/folder' }, agentTarget, profileId: 'preset' },
    { documents: { preset }, managed: {}, routingFor: candidate => candidate === key ? { target: agentTarget, key } : undefined });
    if (!prepared.ok) throw new Error('start refused');
    const kept = buildSessionRunnerRespawnDescriptorV1FromSpawnOptions({ directory: '/stored/folder', agentTarget,
      profileId: 'preset', permissionMode: prepared.input.permissionMode });
    const { installationId } = await stopGuestSession({ place: { permissionMode: undefined, ...kept } });
    answer = () => detail({ pendingActivationAuthorization: { status: 'waiting', requestId: 'waiting-message', requestedAt: 5,
      admittedTarget: { homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId } } });
    await (await machine()).reconnect();
    expect(started.map(options => options.permissionMode)).toEqual(['read-only']);
  });

  it('starts again no higher than the mode its person chose while it ran', async () => {
    const { installationId } = await stopGuestSession({ place: { permissionMode: 'yolo' }, exiting: true });
    const { keepScopedSessionPermissionMode, removeSessionMarker, listSessionMarkers } = await import('@/daemon/sessionRegistry');
    await keepScopedSessionPermissionMode(sessionId, 'read-only');
    for (const { trackingKey } of await listSessionMarkers()) await removeSessionMarker(trackingKey);
    answer = () => detail({ pendingActivationAuthorization: { status: 'waiting', requestId: 'waiting-message', requestedAt: 5,
      admittedTarget: { homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId } } });
    await (await machine()).reconnect();
    expect(started.map(options => options.permissionMode)).toEqual(['read-only']);
  });

  // With their sign-in the start already keeps the text of all their Roles, so it isn't stored a second time.
  it.each(['without their sign-in', 'with their sign-in'] as const)('starts it with the Role and notes its person started it with, %s', async sent => {
    const brought = projectRequesterRolesV1({ overrides: { status: 'ready', overrides: { 'own-guide': { roleId: 'own-guide', secondOpinion: 'encouraged' } } },
      inventory: { status: 'ready', diagnostics: [], entries: [{ roleId: 'own-guide', shared: false, viewOnly: false, migratedFromV0_2: false,
        role: RoleArtifactV1Schema.parse({ ...BUILT_IN_ROLES_V1.scout, name: 'Own Guide',
          instructions: [{ kind: 'inline', id: 'intro', scope: 'session', text: 'own-role-text' }] }) }] } });
    const sessionRoles = resolveRolesSnapshotV1({ roleSourceInventory: readRequesterRoleSourcesV1(brought),
      settingsOverrides: { 'own-guide': { roleId: 'own-guide', secondOpinion: 'encouraged' } } });
    const role = { roleId: 'own-guide', overrides: {}, notes: 'own notes' };
    const withSignIn = sent === 'with their sign-in';
    const { installationId } = await stopGuestSession({ role: { ...role, sessionRoles: withSignIn ? {} : sessionRoles },
      ...(withSignIn ? { startValues: { roles: brought } } : {}) });
    answer = () => detail({ pendingActivationAuthorization: { status: 'waiting', requestId: 'waiting-message', requestedAt: 5,
      admittedTarget: { homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId } } });
    await (await machine()).reconnect();
    expect(started).toHaveLength(1);
    expect(started[0]?.initialSessionRolesV1).toEqual({ ...role, sessionRoles });
    expect(JSON.stringify(started[0]?.initialSessionRolesV1)).toContain('own-role-text');
  });

  it.each([false, true])('keeps the admitted Approval Profile when a stopped guest Session wakes without a new client start (carried sign-in: %s)', async sealsSignIn => {
    const approvalProfile = { id: 'guest-approvals', name: 'Guest approvals',
      actions: { 'notifications.notify_me': { enabled: false } } };
    const { installationId } = await stopGuestSession({ startValues: { approvalProfile }, sealsSignIn });
    answer = () => detail({ pendingActivationAuthorization: { status: 'waiting', requestId: 'waiting-message', requestedAt: 5,
      admittedTarget: { homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId } } });
    await (await machine()).reconnect();
    expect(started).toHaveLength(1);
    expect(started[0]?.scopedSessionReopen?.requester.startValues?.approvalProfile).toEqual(approvalProfile);
  });

  it('starts it from what this Machine stored, whatever else the Home answers', async () => {
    // The start owner decides about a sandbox, so a Session that names one is never handed over as one of the Machine itself.
    const place = { managedTargetPlacement: { managedId: 'stored-sandbox', workspaceRoot: '/workspace' } };
    const { installationId } = await stopGuestSession({ place });
    answer = () => detail({ metadata: JSON.stringify({ v: 1, path: '/home/says', claudeSessionId: 'home-conversation', permissionMode: 'yolo' }),
      pendingActivationAuthorization: { status: 'waiting', requestId: 'waiting-message', requestedAt: 5,
        admittedTarget: { homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId } } });
    await (await machine()).reconnect();
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({ directory: '/stored/folder', ...place, permissionMode: 'read-only', resume: 'stored-conversation',
      secretReferenceOverlay: { bindings: { PROJECT_KEY: { revision: 2 } } },
      scopedSessionReopen: { sessionId, waitingMessageId: 'waiting-message', requester: { sessionKeyDigest: 'c'.repeat(64) } } });
    expect(JSON.stringify(started[0])).not.toMatch(/home\/says|home-conversation|yolo/u);
    // One request to the Home for each stopped Session.
    expect(asked).toEqual([`/v2/sessions/${sessionId}`]);
  });

  it.each([
    ['moved here', 'with the conversation its Agent has here', 'answered', { movedAtSeq: 8 }, 9, 'stored-conversation'],
    ['moved here', 'from the messages again', 'not answered', { movedAtSeq: 8 }, 8, undefined],
    ['is a copy', 'with the conversation its Agent has here', 'answered', { copies: true }, 2, 'stored-conversation'],
    ['is a copy', 'from the messages again', 'not answered', { copies: true }, 0, undefined],
  ] as const)('starts a Session that %s %s once stopped after its Agent had %s', async (_began, _from, _answered, began, lastAnswer, resume) => {
    const { installationId } = await stopGuestSession(began);
    agentAnsweredAt = lastAnswer;
    answer = () => detail({ pendingActivationAuthorization: { status: 'waiting', requestId: 'waiting-message', requestedAt: 5,
      admittedTarget: { homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId } } });
    await (await machine()).reconnect();
    expect(started).toHaveLength(1);
    expect(started[0]?.resume).toBe(resume);
  });

  it.each([
    { label: "the Preset of its Crew row", profileId: undefined, row: true },
    { label: "the Preset of its Crew row beside its lead's", profileId: 'lead-preset', row: true },
    { label: 'the Preset the person chose', profileId: 'preset', row: false },
  ])('starts it on $label', async ({ profileId, row }) => {
    const { installationId } = await stopGuestSession({ place: { ...(profileId ? { profileId } : {}) } });
    answer = () => detail({ pendingActivationAuthorization: { status: 'waiting', requestId: 'waiting-message', requestedAt: 5,
      admittedTarget: { homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId } } });
    await (await machine()).reconnect();
    expect(started).toHaveLength(1);
    expect(started[0]?.profileId).toBe(profileId);
    expect(started[0]?.spawnActionContext?.admittedPresetSecretBindingsV1)
      .toEqual(row ? { presetId: 'preset', requirements: [], bindings: {} } : undefined);
  });

  it.each([
    ['the person has no access', { status: 403, body: { error: 'credential_scope_denied' } }, true],
    ['the Session is gone', { status: 404, body: { error: 'Session not found' } }, false],
    ['the Session is archived', { status: 409, body: { error: 'session_archived' } }, true],
    ['the Home is not answering', { status: 503, body: { error: 'unavailable' } }, true],
    ['something in between refuses', { status: 403, body: '<html>Forbidden</html>' }, true],
  ] as const)('after a reconnect while %s', async (_name, refusal, kept) => {
    await stopGuestSession();
    answer = () => refusal;
    await (await machine()).reconnect();
    expect(started).toEqual([]);
    const text = await readKeptText();
    expect(text.includes(typedPresetValue)).toBe(kept);
    expect(text.includes('signed-start')).toBe(kept);
  });

  it.each([
    ['starts it for a message that waited when its process ended', undefined, 'waited'],
    ['starts it for the next message, not for the one its process was already started for', { requestId: 'waited', requestedAt: 20 }, 'next'],
    ['starts nothing when only that message is left', { requestId: 'next', requestedAt: 30 }, undefined],
  ] as const)('%s', async (_name, startedFor, expected) => {
    await stopGuestSession();
    // The person's App saw a running Session, so none of these messages asked for a start.
    pending = [waitingRow('held', 10, { status: 'delivering' }), waitingRow('waited', 20), waitingRow('next', 30)];
    answer = () => detail({});
    const { ended, reconnect } = await machine();
    // Coming back alone starts nothing: only a process that ended here by itself does.
    await reconnect();
    expect(started).toEqual([]);
    await ended(startedFor);
    expect(started.map(options => options.scopedSessionReopen?.waitingMessageId)).toEqual(expected ? [expected] : []);
  });

  it.each([
    ['held until the usage limit resets', { v: 1, kind: 'reset_start', reset: { recordId: 'paug_v1_guest-usage', meterId: 'window',
      source: { ref: { service: { pluginId: 'example.usage', localId: 'quota' }, accountId: 'account' }, bindingKind: 'account' },
      witness: { id: 'history', observedAtMs: 1 }, resetAtMs: 999 } }],
    ['that only resumes a Run', { v: 2, kind: 'recover_execution_run' }],
  ])('starts nothing for a message %s, and starts for the ordinary one behind it', async (_name, requestedAction) => {
    // The list drops an action it can't read, so the row must be a real one.
    expect(PendingRequestedActionV1Schema.safeParse(requestedAction).success).toBe(true);
    await stopGuestSession();
    answer = () => detail({});
    const { ended } = await machine();
    pending = [waitingRow('not-now', 20, { requestedAction })];
    await ended();
    expect(started).toEqual([]);
    pending = [...pending, waitingRow('ordinary', 30)];
    await ended();
    expect(started.map(options => options.scopedSessionReopen?.waitingMessageId)).toEqual(['ordinary']);
  });

  it('hands a message that arrives while its runner is still there to the start owner, which knows that process', async () => {
    const { installationId } = await stopGuestSession({ exiting: true });
    const target = { homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId };
    expect(await (await machine()).hint(target)).toBe(true);
    expect(started).toEqual([expect.objectContaining({ resume: 'stored-conversation',
      scopedSessionReopen: expect.objectContaining({ sessionId, waitingMessageId: 'waiting-message' }) })]);
    expect(await readKeptText()).toContain(typedPresetValue);
  });

  it.each([
    ['keeps it', 'lost access', { status: 403, body: { error: 'credential_scope_denied' } }, true],
    ['forgets it', 'deleted the Session', { status: 404, body: { error: 'Session not found' } }, false],
  ] as const)('%s when a reopening finds that the person %s', async (_name, _cause, refusal, kept) => {
    const attribution = await stopGuestSession();
    answer = () => refusal;
    const refused = await machine({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED, errorMessage: 'credential_scope_denied' });
    expect(await refused.hint({ homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId: attribution.installationId })).toBe(true);
    expect(started).toHaveLength(1);
    expect((await readKeptText()).includes(typedPresetValue)).toBe(kept);
  });

  it.each([
    ['still answers', () => detail({})],
    ['fails to answer the look at the Session', () => ({ status: 503, body: { error: 'unavailable' } })],
  ] as const)('tells the person that their Session was refused a start when the Home %s', async (_name, reply) => {
    const { installationId } = await stopGuestSession();
    answer = reply;
    const refused = await machine({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED, errorMessage: 'refused' });
    await refused.hint({ homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId });
    // Named exactly, so that the Home leaves a newer request alone.
    expect(reported).toEqual([{ requestId: 'waiting-message', requestedAt: 5, failureCode: 'runtime_start_failed' }]);
    expect(await readKeptText()).toContain(typedPresetValue);
  });

  it.each([
    ['ends the wait when its signed start is no longer valid', false, 'principal', true],
    ['keeps waiting for the sign-in their App can bring again', true, 'principal', false],
    ['keeps waiting when the Home refuses for another reason', false, 'machine_admission', false],
  ] as const)('%s', async (_name, sealsSignIn, authorizationRefusal, refuses) => {
    const { installationId } = await stopGuestSession({ sealsSignIn });
    answer = () => ({ status: 403, body: { v: 1, error: 'credential_scope_denied', authorizationRefusal } });
    const { reconnect, hint } = await machine({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED, errorMessage: 'credential_scope_denied' });
    await reconnect();
    expect(started).toEqual([]);
    expect(refusedStarts).toEqual(refuses ? [sessionId] : []);
    reportAnswer = answer();
    await hint({ homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId });
    expect(refusedStarts).toEqual(refuses ? [sessionId, sessionId] : []);
    expect(await readKeptText()).toContain('signed-start');
  });

  it('goes on with it when the owner removes the person and lets them in again', async () => {
    const { installationId } = await stopGuestSession();
    const { registerMachineAccessLossReceiver } = await import('../externalActions/registerMachineAccessLossReceiver');
    const handlers = new Map<string, RpcHandler>();
    registerMachineAccessLossReceiver({ registerHandler: (method: string, handler: RpcHandler) => { handlers.set(method, handler); } },
      { serverId: 'local-home', machineId: 'machine', resolveInstallationId: () => installationId });
    const remove = (subjectAccountId: string) => handlers.get(RPC_METHODS.DAEMON_MACHINE_ACCESS_LOSS)!({ v: 1, subjectAccountId }, {
      authorization: MACHINE_ACCESS_LOSS_SERVER_ORIGIN, signal: new AbortController().signal,
      machineAdmission: { actorAccountId: 'owner', custodianAccountId: 'owner', machineId: 'machine', installationId,
        role: 'manage', encryptionMode: 'plain' } } satisfies RpcHandlerContext);
    expect(await remove('guest')).toEqual({ kind: 'settled' });
    // While they have no access, the Home refuses the start and nothing runs.
    answer = () => ({ status: 403, body: { error: 'credential_scope_denied' } });
    const { reconnect, hint } = await machine();
    await reconnect();
    expect(started).toEqual([]);
    expect(await hint({ homeId: 'home', accountId: 'guest', sessionId, machineId: 'machine', installationId })).toBe(true);
    expect(started).toEqual([expect.objectContaining({ directory: '/stored/folder', resume: 'stored-conversation' })]);
  });
});
