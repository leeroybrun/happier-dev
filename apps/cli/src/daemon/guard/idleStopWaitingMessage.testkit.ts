import { randomBytes, randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tweetnacl from 'tweetnacl';
import { expect, vi } from 'vitest';
import { SessionSpawnNewActionResultV1Schema, SessionSpawnNewInputV2Schema,
  projectSessionSpawnNewActionInputV2 } from '@happier-dev/protocol';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { resolveAccountContentSecretKey } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { openEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { MachineGuardViewV1Schema } from '@happier-dev/protocol/machines/guard/guardRpcV1';
import { MachineResourcesPolicyGetResultV1Schema, MachineResourcesPolicyMutationResultV1Schema } from '@happier-dev/protocol/machines/resources/machineResourcesPolicyV1';
import { sealAccountRecipientDataKey } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { decrypt, encrypt } from '@/api/encryption';
import { recordInstalledMachineKey } from '@/api/machine/installedMachineKey';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { startInstalledDaemonFixture } from '@/daemon/testkit/installedDaemon.composed.testkit';
import { createFirstConversationAgentFixture } from '@/daemon/testkit/firstConversationAgent.testkit';
import { configuration } from '@/configuration';
import { writeCredentialsLegacy, type Credentials } from '@/persistence';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import { logger } from '@/ui/logger';

/** An encrypted Account after its recovery key was replaced: the state every current Account write uses. */
function createEncryptedAccount() {
  const seed = 41;
  const recoverySecret = new Uint8Array(32).fill(seed);
  const keys = tweetnacl.box.keyPair.fromSecretKey(resolveAccountContentSecretKey({ type: 'legacy', secret: recoverySecret }));
  let encryption: Extract<Credentials['encryption'], { type: 'legacy' }> | undefined;
  return {
    readEncryption() {
      if (!encryption) throw new Error('Encrypted Account was not prepared');
      return encryption;
    },
    accountContent: {
      e2ee: { contentPublicKey: keys.publicKey,
        encodeMachine: (key: Uint8Array, value: unknown) => encodeBase64(encrypt(key, 'dataKey', value)),
        decodeMachine: (key: Uint8Array, value: string) => decrypt(key, 'dataKey', decodeBase64(value)) },
      initialize: async (home, _installation, machineId) => {
        // Home modules resolve against the server package at run time only.
        const server = '../../../../server/sources';
        const [{ createRotatedE2eeAccount }, { readCurrentAccountResourceRecipientsInTx }, { inTx }, { db }]: [
          { createRotatedE2eeAccount(input: Readonly<{ seed: number; existingAccountId: string }>): Promise<Readonly<{
            retiredContent: Readonly<{ secretKey: Uint8Array }> }>> },
          { readCurrentAccountResourceRecipientsInTx(tx: unknown, accountIds: readonly string[]): Promise<ReadonlyMap<string, Readonly<{
            recipient: Extract<Parameters<typeof sealAccountRecipientDataKey>[0]['recipient'], { kind: 'other' }>['recipient'] }>>> },
          { inTx<T>(run: (tx: unknown) => Promise<T>): Promise<T> },
          { db: Readonly<{
            machine: Readonly<{ findUniqueOrThrow(query: unknown): Promise<Readonly<{ dataEncryptionKey: Uint8Array | null }>>;
              update(query: unknown): Promise<unknown> }>;
            account: Readonly<{ update(query: unknown): Promise<unknown> }> }> },
        ] = await Promise.all([
          import(`${server}/testkit/rotatedAccount`), import(`${server}/app/encryption/accountContentKeyAdmission`),
          import(`${server}/storage/inTx`), import(`${server}/storage/db`),
        ]);
        const row = await db.machine.findUniqueOrThrow({ where: { id: machineId } });
        const dataKey = row.dataEncryptionKey && openEncryptedDataKeyEnvelopeV1({
          envelope: new Uint8Array(row.dataEncryptionKey), recipientSecretKeyOrSeed: keys.secretKey });
        if (!dataKey) throw new Error('Machine data key is unavailable');
        const rotated = await createRotatedE2eeAccount({ seed, existingAccountId: home.accountId });
        await db.account.update({ where: { id: home.accountId }, data: { accountScopedWriteV2At: new Date() } });
        const current = await inTx(async tx => (await readCurrentAccountResourceRecipientsInTx(tx, [home.accountId])).get(home.accountId));
        if (!current) throw new Error('Rotated Account recipient is unavailable');
        const sealed = await sealAccountRecipientDataKey({ purpose: 'machine', dataKey, randomBytes,
          recipient: { kind: 'other', recipient: current.recipient } });
        await db.machine.update({ where: { id: machineId }, data: { dataEncryptionKey: Buffer.from(sealed.encryptedDataKey, 'base64') } });
        await recordInstalledMachineKey({ activeServerDir: configuration.activeServerDir, accountId: home.accountId, machineId, key: dataKey });
        if (!home.installedToken) throw new Error('Missing installed credential');
        encryption = { type: 'legacy', secret: new Uint8Array(32).fill(seed + 12),
          recoveryLocator: tweetnacl.sign.keyPair.fromSeed(recoverySecret).publicKey, legacyContentKey: rotated.retiredContent.secretKey };
        await writeCredentialsLegacy({ token: home.installedToken, ...encryption });
      },
    } satisfies NonNullable<NonNullable<Parameters<typeof startInstalledDaemonFixture>[0]>['accountContent']>,
  };
}

/**
 * One computer whose Guard stops an idle Session after a minute, with a native Agent that records what
 * it receives. Files that use it present `/proc/self/cgroup` of an ordinary computer.
 */
export async function startIdleStopComputer(options: Readonly<{
  encrypted?: true;
  beforeSavePolicy?(revision: number): Promise<void>;
  registerCleanup(cleanup: () => Promise<void>): void;
}>) {
  const captureDirectory = await mkdtemp(join(tmpdir(), 'idle-stop-waiting-'));
  let stopDaemon: (() => Promise<void>) | undefined;
  options.registerCleanup(async () => {
    try { await stopDaemon?.(); }
    finally { await rm(captureDirectory, { recursive: true, force: true }); }
  });
  const capturePath = join(captureDirectory, 'native-inputs.jsonl');
  const releasePath = join(captureDirectory, 'release');
  // External native Agent; its copy avoids the runtime names SystemTool refuses.
  const nativeAgent = join(captureDirectory, process.platform === 'win32' ? 'idle-stop-agent.exe' : 'idle-stop-agent');
  await cp(process.execPath, nativeAgent);
  const program = `const { appendFileSync, existsSync } = require('node:fs');
    appendFileSync(${JSON.stringify(capturePath)}, JSON.stringify({ open: JSON.parse(process.argv[1]),
      inputIds: JSON.parse(process.argv[2]), input: process.argv[3] }) + '\\n');
    const finish = () => process.stdout.write('Native input completed.');
    if (!process.argv[3].includes('IDLE_STOP_HOLD')) finish();
    else { const held = setInterval(() => { if (existsSync(${JSON.stringify(releasePath)})) { clearInterval(held); finish(); } }, 100); }`;
  const encrypted = options.encrypted ? createEncryptedAccount() : null;
  const fixture = await startInstalledDaemonFixture({
    registerCleanup: cleanup => { stopDaemon = cleanup; },
    ...(encrypted ? { accountContent: encrypted.accountContent } : {}),
    plugins: [createFirstConversationAgentFixture('IDLE_STOP', {
      fixedDefaultPermission: true,
      nativeSession: { providerSessionId: 'idle-stop-native' },
      nativeReply: { executableNames: [nativeAgent], args: ['-e', program, '--'] },
    })],
  });
  const inMachine = { surface: 'ui' as const, externalActionTarget: { kind: 'machine' as const, machineId: fixture.machineId,
    project: { machineId: fixture.machineId, directory: fixture.directory } } };
  const cli = createCliActionExecutorFromCredentials({ credentials: encrypted
    ? { token: fixture.home.token, encryption: encrypted.readEncryption(), credentialProvenance: 'stored_session' }
    : { ...fixture.ownerCredentials, credentialProvenance: 'stored_session' },
    externalActionClient: true, serverId: 'requester-profile',
    serverIdentityId: fixture.home.homeId, serverApiUrl: fixture.home.baseUrl,
    actionsSettingsProvider: { getActionsSettings: () => ActionsSettingsV1Schema.parse({ v: 1 }) } });
  /** The person's own command line, on this computer. */
  const person = (actionId: Parameters<typeof cli.execute>[0], input: unknown) =>
    runWithServerHttpBaseUrl(fixture.home.baseUrl, () => cli.execute(actionId, input,
      { surface: 'cli', externalActionTarget: { kind: 'machine', machineId: fixture.machineId } }));
  const app = encrypted ? { execute: (actionId: Parameters<typeof cli.execute>[0], input: unknown) =>
    runWithServerHttpBaseUrl(fixture.home.baseUrl, () => cli.execute(actionId, input, { ...inMachine, surface: 'cli' })) }
    : { execute: (actionId: string, input: unknown) => fixture.createActionExecutor().execute(actionId, input, inMachine) };

  const read = await app.execute('machines.resources.policy.get', { machineId: fixture.machineId });
  if (!read.ok) throw new Error(JSON.stringify(read));
  const policy = MachineResourcesPolicyGetResultV1Schema.parse(read.result);
  if (policy.status !== 'ready') throw new Error(JSON.stringify(policy));
  await options.beforeSavePolicy?.(policy.revision);
  // Startup facts can advance the shared revision. This fixture is the only writer of the policy.
  const idleSessions = { enabled: true, afterMs: 60_000 };
  let expectedRevision = policy.revision;
  for (;;) {
    const saved = await app.execute('machines.resources.policy.set', { machineId: fixture.machineId,
      expectedRevision, patch: { guard: { idleSessions } } });
    if (!saved.ok) throw new Error(JSON.stringify(saved));
    const receipt = MachineResourcesPolicyMutationResultV1Schema.parse(saved.result);
    if (receipt.status === 'conflict') {
      expect(receipt.revision).toBeGreaterThan(expectedRevision);
      expectedRevision = receipt.revision;
      continue;
    }
    expect(receipt).toMatchObject({ status: expect.stringMatching(/^(applied|unchanged)$/),
      policy: { guard: { idleSessions } } });
    break;
  }

  return {
    fixture, person,
    releaseHeldAgent: () => writeFile(releasePath, ''),
    async startSession(text: string): Promise<string> {
      const birth = await app.execute('session.spawn_new', projectSessionSpawnNewActionInputV2(SessionSpawnNewInputV2Schema.parse({
        creationKey: randomUUID(), executionTarget: { serverId: fixture.home.homeId, machineId: fixture.machineId },
        directory: { kind: 'path', path: fixture.directory }, organizationPlacement: { folderId: null, tagIds: [] },
        agentTarget: { kind: 'agent', identity: { pluginId: 'acme.project-launch', localId: 'agent' } },
        connectedServices: { v: 2, bindingsByServiceId: {} }, initialInput: { text },
      })));
      if (!birth.ok) throw new Error(JSON.stringify(birth));
      const created = SessionSpawnNewActionResultV1Schema.parse(birth.result);
      if (created.type !== 'success') throw new Error('Session did not start');
      return created.sessionId;
    },
    /** Observe the daemon's own log to act in the window between Stop and proven exit. */
    observeStops(act: (sessionId: string, moment: 'signal' | 'person_stop' | 'exit') => void) {
      const infoFile = logger.infoFile.bind(logger);
      return vi.spyOn(logger, 'infoFile').mockImplementation((message, ...args) => {
        infoFile(message, ...args);
        const detail = args[0] as { sessionId?: string; phase?: string; requestTransport?: string } | undefined;
        if (!detail?.sessionId) return;
        if (message === '[DAEMON STOP] Physical Stop phase started' && detail.phase === 'signal_request') act(detail.sessionId, 'signal');
        if (message === '[DAEMON STOP] Received Stop' && detail.requestTransport === 'machine_rpc') act(detail.sessionId, 'person_stop');
        if (message === '[DAEMON STOP] Runner exit proven') act(detail.sessionId, 'exit');
      });
    },
    async waitForIdleStop(sessionId: string, observedStop: () => boolean) {
      try {
        await vi.waitFor(() => expect(observedStop(), 'idle stop signal').toBe(true), { timeout: 150_000, interval: 250 });
      } catch (error) {
        try {
          const result = await app.execute('machines.guard.get', { machineId: fixture.machineId });
          if (result.ok) {
            const guard = MachineGuardViewV1Schema.parse(result.result);
            const idle = guard.idle.find(item => item.sessionRef === sessionId);
            const activity = guard.recentActivity.filter(item =>
              item.rule === 'idle_sessions' && item.subject?.kind === 'session' && item.subject.sessionId === sessionId)
              .map(({ kind, outcome, note }) => ({ kind, outcome, note }));
            console.error('Guard after missing idle stop signal', {
              policy: guard.policy.idleSessions,
              session: idle ? { status: idle.status, reason: idle.reason, idleMs: idle.idleMs } : null,
              activity,
            });
          } else {
            console.error('Guard view refused after missing idle stop signal', result.errorCode);
          }
        } catch {
          console.error('Guard view unavailable after missing idle stop signal');
        }
        throw error;
      }
    },
    async readNative() {
      return (await readFile(capturePath, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as {
        open: { kind: string }; inputIds: string[]; input: string;
      }).map(row => ({ ...row, text: row.input, input: row.input.split('\n').at(-1) }));
    },
    async readSession(sessionId: string) {
      const effects = await fixture.home.readWorkflowSessionEffects();
      return { turns: effects.turns.filter(turn => turn.sessionId === sessionId), pending: effects.pending.filter(row => row.sessionId === sessionId),
        messages: effects.messages.filter(message => message.sessionId === sessionId),
        session: effects.sessions.find(session => session.id === sessionId) };
    },
  };
}

/** The person writes while Guard is ending the idle runner; the message is answered once, without another action. */
export async function answersMessageSentDuringIdleStop(computer: Awaited<ReturnType<typeof startIdleStopComputer>>): Promise<string> {
  const localId = randomUUID();
  let sessionId = '';
  let sent: Promise<unknown> | undefined;
  const observed = computer.observeStops((stopping, moment) => {
    if (sent || moment !== 'signal' || stopping !== sessionId) return;
    sent = computer.person('session.message.send', { sessionId, localId, message: 'IDLE_STOP_SECOND',
      requestedAction: { v: 1, kind: 'enqueue' }, reply: 'none' });
  });
  try {
    sessionId = await computer.startSession('IDLE_STOP_FIRST');
    await computer.waitForIdleStop(sessionId, () => sent !== undefined);
    const accepted = await sent;
    expect(accepted, JSON.stringify(accepted)).toMatchObject({ ok: true, result: { status: 'accepted', localId } });
    await vi.waitFor(async () => expect((await computer.readSession(sessionId)).turns)
      .toMatchObject([{ status: 'completed' }, { status: 'completed' }]), { timeout: 45_000, interval: 250 });
  } finally { observed.mockRestore(); }
  expect((await computer.readNative()).filter(row => row.input === 'IDLE_STOP_FIRST' || row.input === 'IDLE_STOP_SECOND')).toMatchObject([
    { open: { kind: 'create' }, input: 'IDLE_STOP_FIRST' },
    { open: { kind: 'resume' }, input: 'IDLE_STOP_SECOND', inputIds: [localId] },
  ]);
  expect(await computer.readSession(sessionId)).toMatchObject({ pending: [], session: { pendingCount: 0, pendingBlockedCount: 0 } });
  return sessionId;
}
