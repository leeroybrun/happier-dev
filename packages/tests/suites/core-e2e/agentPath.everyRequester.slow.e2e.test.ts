// @happier-test-preparation host-native

import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installBundledPluginUiDeclarationsForTests, installPersonFirstUseAnswerBoundary, installPersonTransientConfirmationBoundary } from '@happier-tests/ui-action-client';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { formatSharedSavedSecretRefV1, parseSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { ExecutionRunGetResponseSchema, ExecutionRunStartResponseSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { HomeGovernancePolicyProjectionV1Schema, HomeGovernanceProjectionV1Schema } from '@happier-dev/protocol/home/governance/projection';
import { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } from '@happier-dev/protocol/profiles/v2/schema';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { WorkflowInvocationListResultV1Schema, WorkflowRunStartResultV1Schema, WorkflowRunWaitResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/account/settings/personalSavedSecretActionsV1';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { prepareSavedSecretResourceCreateForOperation } from '../../../../apps/cli/src/settings/secrets/hydrateSavedSecretCatalog';
import { startProjectDaemonFixture, type ProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { createIsolatedFakeClaudeControlShim, fakeClaudeEchoResponseText, readFakeClaudeLogEvents, waitForFakeClaudeUserText } from '../../src/testkit/fakeClaude';
import { connectEncryptedClaudeAccount, readClaudeSignInDeclaration } from '../../src/testkit/encryptedClaudeAccount';
import { joinSessionStart } from '../../src/testkit/joinSessionStart';
import { selectOwnAgentKey, SYNTHETIC_CREDENTIAL_MARKER } from '../../src/testkit/ownAgentKey';
import { createRunDirs } from '../../src/testkit/runDir';
import { waitFor } from '../../src/testkit/timing';
import { bindSessionMcpAgent } from '../../src/testkit/sessionMcpAgent';
import { createUserScopedSocketCollector } from '../../src/testkit/socketClient';
import { createEncryptedRpcClient, createLegacyRpcClient } from '../../src/testkit/syntheticAgent/rpcClient';
import { decryptDataKeyBase64, encryptDataKeyBase64 } from '../../src/testkit/rpcCrypto';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';

const FEATURES = { HAPPIER_FEATURE_WORKFLOWS__ENABLED: '1', HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1' };
const agentTarget = { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } as const;
const modes = ['plain', 'encrypted'] as const;
const ways = ['Session', 'attached Run', 'attached Run with an own key', 'background Run', 'Workflow step'] as const;
type Way = typeof ways[number];
type Person = Awaited<ReturnType<ProjectDaemonFixture['createAccount']>>;
type Execute = Parameters<Parameters<Person['withPersonActionClient']>[0]>[0];
/** What a person starts, and how they read its answer or stop it. */
type Call = readonly [ActionId, unknown, Parameters<Execute>[2]?];
type Work = Readonly<{ sessionId?: string; read: Call; stop: Call }>;
/** To anyone else this work doesn't exist. */
const unknownToOthers: Record<Way, string> = { Session: 'not_found', 'attached Run': 'session_not_found',
  'attached Run with an own key': 'session_not_found', 'background Run': 'execution_run_not_found', 'Workflow step': 'run_not_found' };
/** What the owner exported on their computer. Only their own work may get it. */
const OWNER_EXPORTS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'OWNER_EXPORTED_VALUE'] as const;
function workflowStartInput(credential: Awaited<ReturnType<typeof selectOwnAgentKey>> | {
  connectedServices: Awaited<ReturnType<typeof connectEncryptedClaudeAccount>>;
}, instructions: string) {
  return { runId: randomUUID(), executionTarget: { kind: 'session' }, source: { kind: 'inline', definition: { version: 1, inputs: [],
    defaults: { ...credential, agentTarget, conversation: { kind: 'fresh' } },
    roles: [{ roleId: 'helper', name: 'Helper', instructions: [], engine: { agentTargetKey: buildBackendTargetKeyV2(agentTarget) },
      runsAs: { kind: 'background_run', intent: 'task' } }],
    blocks: [{ kind: 'step', id: 'ask', document: { text: instructions, references: [], attachments: [] }, input: [],
      execution: { roleId: 'helper' }, result: { kind: 'text' } }] } } };
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

async function filesContaining(directory: string, value: string) {
  const found: string[] = [];
  for (const entry of await readdir(directory, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const bytes = await readFile(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (bytes?.includes(value)) found.push(path);
  }
  return found;
}
const absentExports = Object.fromEntries(OWNER_EXPORTS.map(name => [name, { present: false }]));
const { OWNER_EXPORTED_VALUE: _setting, ...absentSignIns } = absentExports;
const ownerExports = (exported: Readonly<Record<string, string>>) => Object.fromEntries(OWNER_EXPORTS.map(name =>
  [name, expect.objectContaining({ sha256: sha256(exported[name]!) })]));

/** An owner with their computer and fake Agent, and another person who may use that computer. */
async function startComputer(fixture: ProjectDaemonFixture, testDir: string, mode: typeof modes[number], owner: Person, member: Person) {
  const asker = async (person: Person, name: string) => {
    const key = `${SYNTHETIC_CREDENTIAL_MARKER}${name}-${randomUUID()}`;
    return { person, key, selectedKey: await selectOwnAgentKey(person, key) };
  };
  const agent = await createIsolatedFakeClaudeControlShim({ testDir: join(testDir, `agent-${mode}`),
    captureEnvironmentKeys: OWNER_EXPORTS, logFullStdin: true,
    scenario: mode === 'encrypted' ? 'echo-user-text-with-session-mcp' : 'echo-user-text' });
  const exported = Object.fromEntries(OWNER_EXPORTS.map(name => [name, `${SYNTHETIC_CREDENTIAL_MARKER}computer-${randomUUID()}`]));
  // The sign-ins of whoever runs this test must not reach the fake Agent.
  const runnerSignIns = Object.fromEntries(Object.keys(process.env).filter(name => /^(?:ANTHROPIC|CLAUDE)/u.test(name)).map(name => [name, undefined]));
  const machine = await fixture.enrollDaemon(owner, { env: { ...runnerSignIns, ...exported, ...FEATURES, HAPPIER_CLAUDE_PATH: agent.executablePath } });
  await accept(owner, 'machines.access.grant.set', { ...machine.target, level: 'view', accessClass: 'full',
    principal: { kind: 'account', accountId: accountIdOf(member) } });
  const ownConnectedKey = mode === 'encrypted' ? `sk-ant-synthetic-${randomUUID()}` : undefined;
  if (ownConnectedKey) await accept(owner, 'machines.access.prepareKeys', machine.target);
  const ownConnectedAccount = ownConnectedKey ? {
    key: ownConnectedKey,
    connectedServices: await connectEncryptedClaudeAccount(fixture.server.baseUrl, member, ownConnectedKey),
  } : undefined;
  return { agent, machine, exported, ownConnectedAccount, askers: {
    owner: await asker(owner, 'owner'),
    'another person': await asker(member, 'member'),
  } };
}

function accountIdOf(person: Person) {
  const accountId = readAccountIdFromToken(person.credentials.token);
  if (!accountId) throw new Error('Fixture credential omitted its Account');
  return accountId;
}

async function accept(person: Person, actionId: ActionId, input: unknown, context?: Parameters<Execute>[2]) {
  const settled = await person.executeAsPerson(actionId, input, context);
  if (!settled.ok) throw new Error(`${actionId} refused: ${JSON.stringify(settled)}`);
  return settled.result;
}

/** Columns of the Home's database that hold one of these texts readably, as text or base64. */
function readableColumns(dataDir: string, texts: readonly string[]) {
  const forms = texts.flatMap(text => [text, ...[0, 1, 2].map(offset =>
    Buffer.from(' '.repeat(offset) + text).toString('base64').slice(offset ? 4 : 0, -4))]);
  const database = new DatabaseSync(join(dataDir, 'happier-server-light.sqlite'), { readOnly: true });
  try {
    const found = new Set<string>();
    for (const { name } of database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
      for (const row of database.prepare(`SELECT * FROM "${String(name)}"`).iterate()) {
        for (const [column, value] of Object.entries(row)) {
          const stored = value instanceof Uint8Array ? Buffer.from(value).toString('latin1') : String(value);
          if (forms.some(form => stored.includes(form))) found.add(`${String(name)}.${column}`);
        }
      }
    }
    return [...found].sort();
  } finally { database.close(); }
}

/** Whose Session the Home keeps, and how it stores each of its messages. */
function storedSession(dataDir: string, sessionId: string) {
  const database = new DatabaseSync(join(dataDir, 'happier-server-light.sqlite'), { readOnly: true });
  try {
    return { accountId: database.prepare('SELECT accountId FROM Session WHERE id = ?').get(sessionId)?.accountId,
      // An encrypted message is stored as its bytes, a plain one as JSON.
      forms: database.prepare('SELECT content, contentBytes FROM SessionMessage WHERE sessionId = ?').all(sessionId)
        .map(row => row.contentBytes ? 'encrypted' : (JSON.parse(String(row.content)) as { t?: unknown }).t) };
  } finally { database.close(); }
}

describe('one message from the person who asks to the Agent and back', () => {
  let fixture: ProjectDaemonFixture;
  let computers: Record<typeof modes[number], Awaited<ReturnType<typeof startComputer>>>;
  const ownerWork = new Map<string, Work>();
  const sessions = new Map<Person, string>();
  const delivered: { logPath: string; message: string }[] = [];
  const restore: (() => void)[] = [];

  beforeAll(async () => {
    const startedAt = performance.now();
    restore.push(installPersonFirstUseAnswerBoundary(), installPersonTransientConfirmationBoundary());
    restore.push(installBundledPluginUiDeclarationsForTests([await readClaudeSignInDeclaration()]));
    const testDir = createRunDirs({ runLabel: 'core' }).testDir(`agent-path-${randomUUID()}`);
    fixture = await startProjectDaemonFixture({ testDir, dbProvider: 'sqlite', personActionSurface: 'coreAction',
      serverEnv: { ...FEATURES, HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_API_RATE_LIMITS_ENABLED: '0' } });
    const encrypted = { owner: await fixture.createAccount('encrypted-owner'), member: await fixture.createAccount('encrypted-member') };
    await fixture.claimHomeOwner(encrypted.owner);
    // The Home owner's recommendation decides whether the next new Accounts are encrypted.
    const home = HomeGovernanceProjectionV1Schema.parse(await accept(encrypted.owner, 'home.governance.get', {}));
    HomeGovernancePolicyProjectionV1Schema.parse(await accept(encrypted.owner, 'home.policy.set', {
      expectedRevision: home.policy.revision, confirmWidening: true,
      authenticationPolicy: { v: 1, permittedAccountModes: ['e2ee', 'plain'], recommendedProvisioningMode: 'plain' } }));
    const plain = { owner: await fixture.createAccount('plain-owner', { encryptionMode: 'plain' }),
      member: await fixture.createAccount('plain-member', { encryptionMode: 'plain' }) };
    const team = TeamSummaryV1Schema.parse(await accept(encrypted.owner, 'teams.create', { v: 1, name: 'Agent path',
      initialOwnerAccountId: accountIdOf(encrypted.owner), requestKey: randomUUID() }));
    for (const person of [encrypted.member, plain.owner, plain.member]) {
      await accept(encrypted.owner, 'teams.members.add', { v: 1, teamId: team.id, accountId: accountIdOf(person),
        role: 'member', historyAccess: 'all_existing' });
    }
    computers = {
      plain: await startComputer(fixture, testDir, 'plain', plain.owner, plain.member),
      encrypted: await startComputer(fixture, testDir, 'encrypted', encrypted.owner, encrypted.member),
    };
    console.info(`[agent-path] bed ready after ${Math.round(performance.now() - startedAt)} ms`);
  }, 600_000);
  afterAll(async () => { for (const undo of restore) undo(); await fixture?.stop(); }, 180_000);

  describe.each(modes)('%s Account', mode => {
    describe.each(['owner', 'another person'] as const)('%s', asker => {
      for (const way of ways) {
        it(way, async () => {
          const { agent, machine, exported, ownConnectedAccount, askers } = computers[mode];
          const { person, key, selectedKey } = askers[asker];
          const { machineId } = machine.target;
          const onMachine = { executionRunTargetMachineId: machineId,
            externalActionTarget: { kind: 'machine', machineId, project: { machineId, directory: machine.workspaceDir } } } as const;
          const message = `path-message-${randomUUID()}`;
          const encryptedGuest = mode === 'encrypted' && asker === 'another person';
          const attachedToInheritedSession = encryptedGuest && way === 'attached Run';
          const connected = encryptedGuest && way !== 'Session' && way !== 'attached Run' ? ownConnectedAccount : undefined;
          const sendsSavedKey = !encryptedGuest && way !== 'Session' && way !== 'attached Run';
          const expectedKey = connected?.key ?? (sendsSavedKey || encryptedGuest ? key : undefined);

          const answeredWork = await person.withPersonActionClient(async execute => {
            const act = async (actionId: ActionId, input: unknown, context: Parameters<Execute>[2] = {}) => {
              const settled = await execute(actionId, input, context);
              if (!settled.ok) throw new Error(`${actionId} refused: ${JSON.stringify(settled)}`);
              return settled.result;
            };
            const openSession = async () => {
              const started = SessionSpawnNewActionResultV1Schema.parse(await joinSessionStart({ executeAsPerson: execute }, machine.target.serverId,
                await execute('session.spawn_new', { ...(encryptedGuest ? selectedKey : {}), executionTarget: machine.target,
                  directory: { kind: 'path', path: machine.workspaceDir }, agentTarget, permissionMode: encryptedGuest ? 'default' : 'read-only',
                  approvalProfileId: null, connectedServices: { v: 2, bindingsByServiceId: {} }, terminal: { mode: 'plain' } }))
                .then(settled => settled.ok ? settled.result : Promise.reject(new Error(`Session start refused: ${JSON.stringify(settled)}`))));
              if (started.type !== 'success') throw new Error(`Session start: ${JSON.stringify(started)}`);
              sessions.set(person, started.sessionId);
              return started.sessionId;
            };
            const start: Record<Way, () => Promise<Work>> = {
              Session: async () => {
                const sessionId = await openSession();
                await act('session.message.send', { sessionId, message, reply: 'none' });
                return { sessionId, read: ['session.transcript.get', { sessionId, roles: ['assistant'] }], stop: ['session.stop', { sessionId }] };
              },
              'attached Run': () => startRun(sessions.get(person) ?? null),
              'attached Run with an own key': () => startRun(sessions.get(person) ?? null),
              'background Run': () => startRun(null),
              'Workflow step': async () => {
                const { run } = WorkflowRunStartResultV1Schema.parse(await act('workflow.run.start',
                  workflowStartInput(connected ? { connectedServices: connected.connectedServices } : selectedKey, message), onMachine));
                return { read: ['workflow.run.invocations.list', { runId: run.id, includeContent: true }, onMachine],
                  stop: ['workflow.run.cancel', { runId: run.id, expectedRevision: run.revision }, onMachine] };
              },
            };
            const startRun = async (sessionId: string | null): Promise<Work> => {
              if (way !== 'background Run') sessionId ??= await openSession();
              const target = sessionId ? {} : onMachine;
              const input = {
                sessionId, ...(sessionId ? {} : { cwd: machine.workspaceDir }), intent: 'agent', backendTarget: agentTarget, instructions: message,
                ...(attachedToInheritedSession ? {} : { modelSelection: null }), permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'request_response',
              };
              const { runId } = ExecutionRunStartResponseSchema.parse(await act('execution.run.start', { ...input,
                ...(sendsSavedKey ? selectedKey : {}), ...(connected ? { connectedServices: connected.connectedServices } : {}) }, target));
              return { ...(sessionId ? { sessionId } : {}), read: ['execution.run.get', { sessionId, runId, includeStructured: true }, target],
                stop: ['execution.run.stop', { sessionId, runId }, target] };
            };

            const answered = async () => {
              const work = await start[way]();
              if (asker === 'owner') ownerWork.set(`${mode} ${way}`, work);
              let seen: unknown;
              const received = await waitForFakeClaudeUserText(agent.logPath, text => text.includes(message)).catch(async cause => {
                throw new Error(`The Agent never got the message: ${JSON.stringify(await execute(...work.read))}`, { cause });
              });
              const answer = fakeClaudeEchoResponseText(received);
              await waitFor(async () => {
                seen = await execute(...work.read);
                return JSON.stringify(seen).includes(answer);
              }, { timeoutMs: 60_000, context: 'the asker reads the answer' }).catch(cause => {
                throw new Error(`The asker can't read the answer: ${JSON.stringify(seen)}`, { cause });
              });

              const events = await readFakeClaudeLogEvents(agent.logPath);
              const deliveries = events.filter(event => event.type === 'sdk_stdin' && String(event.userText).includes(message));
              expect(deliveries).toHaveLength(1);
              delivered.push({ logPath: agent.logPath, message });
              const environment = events.find(event => event.type === 'invocation' && event.invocationId === deliveries[0]!.invocationId)?.environmentAttestation;
              expect(environment).toEqual({ ...(asker === 'owner' ? ownerExports(exported) : absentExports),
                // A picked key is the Agent's only sign-in: nothing exported competes with it or moves it elsewhere.
                ...(expectedKey ? { ...absentSignIns, ANTHROPIC_API_KEY: expect.objectContaining({ sha256: sha256(expectedKey) }) } : {}) });

              const readable = readableColumns(fixture.server.dataDir, [message, answer, ...(mode === 'encrypted' && expectedKey ? [expectedKey] : [])]);
              if (mode === 'encrypted') expect(readable).toEqual([]);
              console.info(`[agent-path] ${mode}, ${asker}, ${way}: readable at Home in ${readable.join(', ') || 'nothing'}`);
              if (way === 'Session') {
                if (mode === 'plain') expect(readable).not.toEqual([]);
                const stored = storedSession(fixture.server.dataDir, work.sessionId!);
                expect(stored.accountId).toBe(accountIdOf(person));
                expect(stored.forms.length).toBeGreaterThan(1);
                expect(new Set(stored.forms)).toEqual(new Set([mode]));
              }
              return { work, answer };
            };
            const settled = await answered();

            if (asker === 'owner') return undefined;
            const foreign = ownerWork.get(`${mode} ${way}`);
            if (!foreign) throw new Error(`Run the owner's ${way} case first`);
            for (const attempt of [foreign.read, foreign.stop]) {
              const refused = await execute(...attempt);
              expect(refused, attempt[0]).toMatchObject({ ok: false, errorCode: unknownToOthers[way] });
            }
            return settled;
          });
          if (!answeredWork) return;
          // Nor is another person's work open to the owner of the computer it runs on. One App is one person, so theirs opens after.
          const { work, answer } = answeredWork;
          await askers.owner.person.withPersonActionClient(async execute => {
            for (const attempt of [work.read, work.stop]) {
              const refused = await execute(...attempt);
              expect(refused, `the owner's ${attempt[0]}`).toMatchObject({ ok: false, errorCode: unknownToOthers[way] });
            }
          });
          expect(JSON.stringify(await person.executeAsPerson(...work.read)), 'its own person still reads it').toContain(answer);
        });
      }
    });
  });

  async function verifySelectedKey(read: Call, person: Person, instructions: string, key: string) {
    const { machine, agent } = computers.encrypted;
    const received = await waitForFakeClaudeUserText(agent.logPath, text => text.includes(instructions)).catch(async cause => {
      const current = await person.executeAsPerson(...read);
      const record = current.ok ? ExecutionRunGetResponseSchema.safeParse(current.result) : null;
      const run = record?.success ? record.data.run : undefined;
      const diagnostic = current.ok ? { status: run?.status, errorCode: run?.error?.code, lifecycle: run?.lifecycle }
        : { errorCode: current.errorCode };
      throw new Error(`The Agent never got the message (${JSON.stringify(diagnostic)})`, { cause });
    });
    const answer = fakeClaudeEchoResponseText(received);
    await waitFor(async () => {
      const record = JSON.stringify(await accept(person, ...read));
      expect(record.includes(key), 'Run record').toBe(false);
      return record.includes(answer);
    }, { timeoutMs: 60_000, context: 'the person reads the Run answer' });
    const events = await readFakeClaudeLogEvents(agent.logPath);
    const invocationId = events.find(event => event.type === 'sdk_stdin' && String(event.userText).includes(instructions))?.invocationId;
    expect(invocationId).toBeDefined();
    expect(events.find(event => event.type === 'invocation' && event.invocationId === invocationId)?.environmentAttestation)
      .toEqual({ ...absentExports, ANTHROPIC_API_KEY: expect.objectContaining({ sha256: sha256(key) }) });
    expect((await readFile(agent.logPath)).includes(key), 'Agent log').toBe(false);
    expect(readableColumns(fixture.server.dataDir, [key]), 'Home database').toEqual([]);
    for (const directory of new Set([machine.homeDir, fixture.server.dataDir, dirname(fixture.server.proc.stdoutPath)])) {
      expect(await filesContaining(directory, key)).toEqual([]);
    }
    delivered.push({ logPath: agent.logPath, message: instructions });
  }

  async function saveBoundPreset(person: Person, key: string, name: string) {
    const resourceId = randomUUID();
    await accept(person, 'secrets.shared.create', await prepareSavedSecretResourceCreateForOperation({
      credentials: person.credentials, accountId: accountIdOf(person), accountMode: 'e2ee',
      resourceId, displayName: 'Own Agent key', kind: 'token', value: key, serverHttpBaseUrl: fixture.server.baseUrl,
    }));
    const profile = LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: randomUUID(), name,
      preferredAgentTargetKey: buildBackendTargetKeyV2(agentTarget), createdAt: Date.now(), updatedAt: Date.now(),
      envVarRequirements: [{ name: 'ANTHROPIC_API_KEY', kind: 'secret', required: true }] });
    const created = await accept(person, 'launch_profiles.create', { profile, expectedRevision: 'absent' });
    if (!created || typeof created !== 'object' || !('revision' in created) || typeof created.revision !== 'number') {
      throw new Error('Preset creation omitted its revision');
    }
    await accept(person, 'launch_profiles.save', { id: profile.id, expectedRevision: created.revision, profile,
      secretBindings: { ANTHROPIC_API_KEY: formatSharedSavedSecretRefV1(resourceId) } });
    return { presetId: profile.id };
  }

  it.each(['attached with a picked Saved Secret', 'attached with a Preset binding', 'attached without a selection', 'detached with a picked Saved Secret'] as const)(
    'resumes the guest Run %s', async variant => {
      const { askers, machine } = computers.encrypted;
      const { person, key: sessionKey } = askers['another person'];
      const attached = !variant.startsWith('detached');
      const sessionId = attached ? sessions.get(person) : null;
      expect(sessionId).toBeDefined();
      const { machineId } = machine.target;
      const target = attached ? undefined : { executionRunTargetMachineId: machineId,
        externalActionTarget: { kind: 'machine', machineId, project: { machineId, directory: machine.workspaceDir } } } as const;
      const inherits = variant === 'attached without a selection';
      const key = inherits ? sessionKey : `${SYNTHETIC_CREDENTIAL_MARKER}${randomUUID()}`;
      const selectedKey = inherits ? {} : variant === 'attached with a Preset binding'
        ? await saveBoundPreset(person, key, 'Attached Agent Preset') : await selectOwnAgentKey(person, key);
      const instructions = `path-message-${randomUUID()}`;
      const { runId } = ExecutionRunStartResponseSchema.parse(await accept(person, 'execution.run.start', {
        ...selectedKey, sessionId, ...(!attached ? { cwd: machine.workspaceDir } : {}),
        intent: 'agent', backendTarget: agentTarget, instructions, ...(!inherits ? { modelSelection: null } : {}),
        permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'request_response',
      }, target));
      const read: Call = ['execution.run.get', { sessionId, runId, includeStructured: true }, target];
      await verifySelectedKey(read, person, instructions, key);
      if (attached) {
        const transcript = await accept(person, 'session.transcript.get', { sessionId });
        expect(JSON.stringify(transcript).includes(key), 'Session transcript').toBe(false);
      }
      const files = await readdir(machine.homeDir, { recursive: true, withFileTypes: true });
      expect(files.filter(entry => entry.isFile() && entry.parentPath.split(/[\\/]/u).includes('review-keys'))).toEqual([]);
      expect(await accept(person, 'execution.run.wait', { sessionId, runId, timeoutSeconds: 60 }, target))
        .toMatchObject({ ok: true, status: 'succeeded' });
      await waitFor(async () => {
        const { run } = ExecutionRunGetResponseSchema.parse(await accept(person, ...read));
        expect({ lifecycle: run.lifecycle?.state, retention: run.retentionPolicy, handle: run.resumeHandle?.kind })
          .toEqual({ lifecycle: 'recoverable_with_input', retention: 'resumable', handle: 'provider_session.v1' });
        return true;
      }, { timeoutMs: 20_000, context: 'the finished Run becomes ready for Resume' });
      if (variant === 'attached with a picked Saved Secret' && sessionId) {
        const { selectedSecret, selectedUsesDataKeyVariant } = await person.readSessionCrypto(sessionId);
        if (!selectedSecret) throw new Error('The guest cannot open their Session');
        const socket = createUserScopedSocketCollector(fixture.server.baseUrl, person.auth.token);
        socket.connect();
        try {
          await waitFor(() => socket.isConnected(), { timeoutMs: 20_000 });
          const rpc = selectedUsesDataKeyVariant ? createEncryptedRpcClient(socket, {
            encryptRaw: async value => encryptDataKeyBase64(value, selectedSecret),
            decryptRaw: async value => decryptDataKeyBase64(value, selectedSecret),
          }, 'session') : createLegacyRpcClient(socket, selectedSecret, 'session');
          const refusal = await rpc.call(`${sessionId}:${SESSION_RPC_METHODS.EXECUTION_RUN_SEND}`, {
            sessionId, runId, message: 'Continue from an older page', delivery: 'prompt', resume: true, localInputId: randomUUID(),
          });
          expect(refusal).toMatchObject({ ok: true, result: { ok: false, errorCode: 'saved_secret_unavailable',
            error: "The saved secret for 'ANTHROPIC_API_KEY' is unavailable." } });
        } finally {
          socket.disconnect();
        }
        await person.withPersonActionClient(async (execute, compose) => {
          const agent = await bindSessionMcpAgent({ sessionId, executeAsPerson: execute,
            logPath: computers.encrypted.agent.logPath, alreadyWarmed: true });
          const refusal = await agent.execute('execution.run.send', {
            sessionId, runId, message: 'Continue from an Agent', delivery: 'prompt', resume: true, localInputId: randomUUID(),
          }, async message => {
            await compose(sessionId, message);
          });
          expect(refusal).toMatchObject({ ok: false, errorCode: 'saved_secret_unavailable',
            error: "The saved secret for 'ANTHROPIC_API_KEY' is unavailable." });
        });
      }
      let resumeKey = key;
      let rotatedSecret: { secretId: string; updatedAt: number } | undefined;
      if ('secretReferenceOverlay' in selectedKey && selectedKey.secretReferenceOverlay) {
        const binding = selectedKey.secretReferenceOverlay.bindings.ANTHROPIC_API_KEY;
        if (!binding) throw new Error('Picked Saved Secret is absent');
        const parsed = parseSavedSecretRefV1(binding.ref);
        if (parsed.kind !== 'shared_resource') throw new Error('Picked Saved Secret has no resource');
        resumeKey = `${SYNTHETIC_CREDENTIAL_MARKER}${randomUUID()}`;
        rotatedSecret = PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1['secrets.update'].parse(await accept(person, 'secrets.update', {
          secretId: parsed.resourceId, expectedUpdatedAt: binding.revision, value: resumeKey, storage: 'encrypted',
        }));
      }
      const second = `path-message-${randomUUID()}`;
      await accept(person, 'execution.run.send', { sessionId, runId, message: second,
        delivery: 'prompt', resume: true, localInputId: randomUUID() }, target);
      await verifySelectedKey(read, person, second, resumeKey);
      if (attached) {
        const transcript = JSON.stringify(await accept(person, 'session.transcript.get', { sessionId }));
        expect(transcript.includes(resumeKey), 'Session transcript').toBe(false);
      }
      if (attached && rotatedSecret) {
        expect(await accept(person, 'execution.run.wait', { sessionId, runId, timeoutSeconds: 60 }))
          .toMatchObject({ ok: true, status: 'succeeded' });
        await accept(person, 'secrets.delete', { secretId: rotatedSecret.secretId, expectedUpdatedAt: rotatedSecret.updatedAt });
        const refusal = await person.executeAsPerson('execution.run.send', {
          sessionId, runId, message: 'Continue after deletion', delivery: 'prompt', resume: true, localInputId: randomUUID(),
        });
        expect(refusal).toMatchObject({ ok: false, errorCode: 'saved_secret_unavailable',
          error: "The saved secret for 'ANTHROPIC_API_KEY' is unavailable." });
      }
      const remaining = await readdir(machine.homeDir, { recursive: true, withFileTypes: true });
      expect(remaining.filter(entry => entry.isFile() && entry.parentPath.split(/[\\/]/u).includes('review-keys'))).toEqual([]);
    },
  );

  it("uses the guest's selected Saved Secret for a Workflow Role's Run", async () => {
    const { askers, machine } = computers.encrypted;
    const { person } = askers['another person'];
    const { machineId } = machine.target;
    const onMachine = { executionRunTargetMachineId: machineId,
      externalActionTarget: { kind: 'machine', machineId, project: { machineId, directory: machine.workspaceDir } } } as const;
    const key = `${SYNTHETIC_CREDENTIAL_MARKER}${randomUUID()}`;
    const selectedKey = await selectOwnAgentKey(person, key);
    const instructions = `path-message-${randomUUID()}`;
    const { run } = WorkflowRunStartResultV1Schema.parse(await accept(person, 'workflow.run.start',
      workflowStartInput(selectedKey, instructions), onMachine));
    const waited = WorkflowRunWaitResultV1Schema.parse(await accept(person, 'workflow.run.wait', {
      runId: run.id, conditions: ['terminal', 'attention', 'paused'], timeoutSeconds: 120,
    }, onMachine));
    if (waited.run.state !== 'succeeded') {
      const page = WorkflowInvocationListResultV1Schema.parse(await accept(person, 'workflow.run.invocations.list',
        { runId: run.id, includeContent: true }, onMachine));
      throw new Error(`The Workflow ended as ${waited.run.state}: ${JSON.stringify(page).replaceAll(key, '[redacted]')}`);
    }
    expect(JSON.stringify(waited).includes(key), 'Workflow record').toBe(false);
    await verifySelectedKey(['workflow.run.invocations.list', { runId: run.id, includeContent: true }, onMachine], person, instructions, key);
  });

  it("uses the guest's Preset binding for a detached Run", async () => {
    const { askers, machine } = computers.encrypted;
    const { person } = askers['another person'];
    const { machineId } = machine.target;
    const onMachine = { executionRunTargetMachineId: machineId,
      externalActionTarget: { kind: 'machine', machineId, project: { machineId, directory: machine.workspaceDir } } } as const;
    const key = `${SYNTHETIC_CREDENTIAL_MARKER}${randomUUID()}`;
    const preset = await saveBoundPreset(person, key, 'Own Agent Preset');
    const instructions = `path-message-${randomUUID()}`;
    const { runId } = ExecutionRunStartResponseSchema.parse(await accept(person, 'execution.run.start', {
      sessionId: null, cwd: machine.workspaceDir, ...preset, intent: 'agent', backendTarget: agentTarget, instructions,
      modelSelection: null, permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'request_response',
    }, onMachine));
    await verifySelectedKey(['execution.run.get', { sessionId: null, runId, includeStructured: true }, onMachine], person, instructions, key);
  });

  it.each(modes)("keeps the owner's Session going after another person tried to stop it, %s Account", async mode => {
    const { agent, askers } = computers[mode];
    const message = `path-message-${randomUUID()}`;
    await accept(askers.owner.person, 'session.message.send', { sessionId: ownerWork.get(`${mode} Session`)!.sessionId, message, reply: 'none' });
    await waitForFakeClaudeUserText(agent.logPath, text => text.includes(message));
    delivered.push({ logPath: agent.logPath, message });
  });

  it.each(modes)("gives the owner's reopened Session what they exported, %s Account", async mode => {
    const { agent, askers, exported } = computers[mode];
    const { sessionId } = ownerWork.get(`${mode} Session`)!;
    const message = `path-message-${randomUUID()}`;
    await accept(askers.owner.person, 'session.stop', { sessionId });
    await accept(askers.owner.person, 'session.open', { sessionId, intent: 'resume' });
    await accept(askers.owner.person, 'session.message.send', { sessionId, message, reply: 'none' });
    await waitForFakeClaudeUserText(agent.logPath, text => text.includes(message));
    delivered.push({ logPath: agent.logPath, message });
    const events = await readFakeClaudeLogEvents(agent.logPath);
    const { invocationId } = events.find(event => event.type === 'sdk_stdin' && String(event.userText).includes(message))!;
    expect(events.find(event => event.type === 'invocation' && event.invocationId === invocationId)?.environmentAttestation)
      .toEqual(ownerExports(exported));
  });

  it('brought no message to an Agent a second time later', async () => {
    expect(delivered).not.toEqual([]);
    for (const { logPath, message } of delivered) {
      expect((await readFakeClaudeLogEvents(logPath)).filter(event => event.type === 'sdk_stdin' && String(event.userText).includes(message))).toHaveLength(1);
    }
  });
});
