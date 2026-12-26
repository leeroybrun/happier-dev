// @happier-test-required-tools docker
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { installPersonFirstUseAnswerBoundary } from '@happier-tests/ui-action-client';
import { PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/account/settings/personalSavedSecretActionsV1';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { MachineAccessGrantsListResponseV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { ProviderConnectionIdSchema, normalizeCustomProviderTemplateV1 } from '@happier-dev/protocol/providers';
import { DaemonProviderConnectionsDescribeResponseV1Schema, DaemonProviderModelProjectionResponseV1Schema } from '@happier-dev/protocol/rpc/providers';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { enrollAtAppSignIn } from '../../src/testkit/enrollAtAppSignIn';
import { createIsolatedFakeClaudeControlShim, FAKE_CLAUDE_OBSERVATION_TIMEOUT_MS, waitForFakeClaudeInvocation, waitForFakeClaudeUserText } from '../../src/testkit/fakeClaude';
import { createTempDirHandle } from '../../src/testkit/fs/tempDir';
import { joinSessionStart } from '../../src/testkit/joinSessionStart';
import { createRunDirs } from '../../src/testkit/runDir';
import { fetchSessionV2 } from '../../src/testkit/sessions';
import { startTeamSetupFFixture } from '../../src/testkit/teamSetupF';
import { waitFor } from '../../src/testkit/timing';

const MODEL_ID = 'guest-model';
const SECOND_MODEL_ID = 'guest-second-model';
const PUBLIC_BASE_URL = 'https://1.1.1.1';
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const AGENT = { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } as const;
const AGENT_TARGET_KEY = `agent:${AGENT.identity.pluginId}/${AGENT.identity.localId}`;

/** A Provider that lists its models to whoever presents the guest's key. */
async function startProviderStandIn(key: string) {
  const listed: string[] = [];
  const server = createServer((request, response) => {
    const authorization = request.headers.authorization;
    listed.push(authorization === `Bearer ${key}` ? 'guest-key' : 'other');
    if (authorization !== `Bearer ${key}`) return void response.writeHead(401).end();
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      data: [MODEL_ID, SECOND_MODEL_ID].map(id => ({ type: 'model', id, display_name: id, created_at: '2026-01-01T00:00:00Z' })),
      has_more: false, first_id: MODEL_ID, last_id: SECOND_MODEL_ID }));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Provider stand-in has no port');
  return { baseUrl: `http://127.0.0.1:${address.port}`, listed };
}

async function filesContaining(directory: string, value: string) {
  const files = (await readdir(directory, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile());
  const found = await Promise.all(files.map(async entry => {
    const path = join(entry.parentPath, entry.name);
    return (await readFile(path).catch(() => Buffer.alloc(0))).includes(value) ? path : null;
  }));
  return found.filter(path => path !== null);
}

it.each(['plain', 'encrypted'] as const)('uses a guest\'s own Provider on a computer shared with them (%s)', async mode => {
  const plain = mode === 'plain';
  const testDir = createRunDirs({ runLabel: 'core' }).testDir(`guest-provider-${randomUUID()}`);
  const workspace = await createTempDirHandle({ prefix: 'guest-provider-' });
  onTestFinished(() => workspace.cleanup());
  const fixture = await startTeamSetupFFixture({ testDir, dbProvider: 'sqlite',
    serverEnv: { HAPPIER_FEATURE_PROVIDERS__ENABLED: '1',
      ...(plain ? { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'plain' } : {}) },
    observeActionRequests: true, advertiseRequestObservationEndpoint: true, captureUpgradedMessages: true });
  onTestFinished(() => fixture.stop());
  const vendor = await createIsolatedFakeClaudeControlShim({ testDir, logFullStdin: true,
    captureEnvironmentKeys: ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'HAPPIER_SESSION_PROVIDER_KEY_1'] });

  type Person = Awaited<ReturnType<typeof fixture.createAccount>>;
  const settle = async (pending: ReturnType<Person['executeAsPerson']>, label: string) => {
    const settled = await pending;
    if (!settled.ok) throw new Error(`${label} refused: ${JSON.stringify(settled)}`);
    return settled.result;
  };
  const accountIdOf = (person: Person) => {
    const accountId = readAccountIdFromToken(person.credentials.token);
    if (!accountId) throw new Error('Fixture credential omitted its Account');
    return accountId;
  };
  const plainAccount = plain ? { encryptionMode: 'plain' as const } : undefined;
  const owner = await fixture.createAccount('owner', plainAccount);
  const guest = await fixture.createAccount('guest', plainAccount ?? { encryption: 'predecessor' });
  const stranger = await fixture.createAccount('stranger', plainAccount ?? { encryption: 'predecessor' });
  if (!plain) for (const person of [guest, stranger]) await enrollAtAppSignIn(fixture.server.baseUrl, person);
  onTestFinished(installPersonFirstUseAnswerBoundary());
  await fixture.claimHomeOwner(owner);
  const team = TeamSummaryV1Schema.parse(await settle(owner.executeAsPerson('teams.create', { v: 1, name: 'Shared computer',
    initialOwnerAccountId: accountIdOf(owner), requestKey: randomUUID() }), 'Team creation'));
  for (const person of [guest, stranger]) await settle(owner.executeAsPerson('teams.members.add', { v: 1, teamId: team.id,
    accountId: accountIdOf(person), role: 'member', historyAccess: 'all_existing' }), 'Team join');
  const machine = await fixture.enrollDaemon(owner, { workspaceDir: workspace.path, preserveRuntimeOnRestart: true, env: { HAPPIER_CLAUDE_PATH: vendor.executablePath } });
  const { machineId } = machine.target;
  await settle(owner.executeAsPerson('machines.access.grant.set', { ...machine.target,
    principal: { kind: 'account', accountId: accountIdOf(guest) }, level: 'view', accessClass: 'full' }), 'Full share');
  if (!plain) await settle(owner.executeAsPerson('machines.access.prepareKeys', machine.target), 'Machine key delivery');
  expect(MachineAccessGrantsListResponseV1Schema.parse(await settle(guest.executeAsPerson('machines.access.grants.list',
    { ...machine.target, includeAccessClass: true }), 'Guest access')).access).toMatchObject({ accessState: 'ready', effectiveAccessClass: 'full' });

  const key = `guest-provider-key-${randomUUID()}`;
  const provider = await startProviderStandIn(key);
  const connectionId = ProviderConnectionIdSchema.parse('pc_guest_own');
  const { secretRef } = PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1['secrets.create'].parse(
    await settle(guest.executeAsPerson('secrets.create', { name: 'Guest Provider key', kind: 'apiKey', value: key }), 'Key save'));
  // The guest saved this Provider earlier, for their own use and without any computer.
  expect(await settle(guest.executeAsPerson('providers.connections.create_custom', { action: 'createCustom', connectionId,
    savedSecretId: secretRef, enable: false, template: normalizeCustomProviderTemplateV1({ name: 'Guest own Provider',
      protocol: 'anthropic', baseUrl: provider.baseUrl, credentialStyle: 'bearer', catalog: 'probe' }) }), 'Provider save'))
    .toMatchObject({ status: 'success' });
  // One with a public address, on for all of the guest's own computers. Its models are typed in, so nothing calls the address.
  const publicConnectionId = ProviderConnectionIdSchema.parse('pc_guest_public');
  expect(await settle(guest.executeAsPerson('providers.connections.create_custom', { action: 'createCustom', connectionId: publicConnectionId,
    savedSecretId: secretRef, enable: true, manualModels: [{ id: MODEL_ID }], template: normalizeCustomProviderTemplateV1({ name: 'Guest public Provider',
      protocol: 'anthropic', baseUrl: PUBLIC_BASE_URL, credentialStyle: 'bearer', catalog: 'manual' }) }), 'Public Provider save'))
    .toMatchObject({ status: 'success' });

  const listConnections = async (person: Person, execute = person.executeAsPerson) => {
    const described = DaemonProviderConnectionsDescribeResponseV1Schema.parse(
      await settle(execute('providers.connections.describe', { machineId }), 'Provider list'));
    if (described.status !== 'success') throw new Error(`Provider list returned ${JSON.stringify(described.error)}`);
    return described.connections;
  };
  const readRows = async (execute: Person['executeAsPerson'], sourceConnectionId: typeof connectionId) => {
    const projection = DaemonProviderModelProjectionResponseV1Schema.parse(await settle(execute('providers.models.projection',
      { machineId, agentTargetKey: AGENT_TARGET_KEY, sourceConnectionId }), 'Model list'));
    if (projection.status !== 'success') throw new Error(`Model list returned ${JSON.stringify(projection.error)}`);
    return projection.groups.flatMap(group => group.rows.map(row => ({ ...row, connectionRevision: group.connectionRevision })))
      .filter(row => 'providerConnectionId' in row.ref && row.ref.providerConnectionId === sourceConnectionId);
  };
  const readModels = async (execute: Person['executeAsPerson'], sourceConnectionId = connectionId) =>
    (await readRows(execute, sourceConnectionId)).map(row => row.ref.modelId);
  /** The Agent that was given this address. It has the model and, in exactly one variable, the guest's key. */
  const agentWithProvider = async (baseUrl: string, ...exceptInvocationIds: string[]) => {
    const address = sha256(new URL(baseUrl).href);
    const invocation = await waitForFakeClaudeInvocation(vendor.logPath, candidate => candidate.mode === 'sdk'
      && typeof candidate.invocationId === 'string' && !exceptInvocationIds.includes(candidate.invocationId) && JSON.stringify(candidate).includes(address));
    if (!invocation.invocationId) throw new Error('Provider invocation has no id');
    expect(invocation.argv).toContain(MODEL_ID);
    expect(JSON.stringify(invocation).split(sha256(key))).toHaveLength(2);
    return { ...invocation, invocationId: invocation.invocationId };
  };
  const send = async (execute: Person['executeAsPerson'], sessionId: string, message: string) =>
    expect(await settle(execute('session.message.send', { sessionId, message, reply: 'none' }), message)).toMatchObject({ status: 'accepted' });
  const start = async (execute: Person['executeAsPerson'], providerConnectionId: typeof connectionId) => {
    const started = SessionSpawnNewActionResultV1Schema.parse(await settle(joinSessionStart({ executeAsPerson: execute }, machine.target.serverId,
      await execute('session.spawn_new', { executionTarget: machine.target, directory: { kind: 'path', path: machine.workspaceDir },
        agentTarget: AGENT, permissionMode: 'read-only', approvalProfileId: null,
        modelSelection: { v: 2, updatedAt: Date.now(), ref: { source: 'account_provider_connection',
          agentTargetKey: AGENT_TARGET_KEY, providerConnectionId, modelId: MODEL_ID } },
        connectedServices: { v: 2, bindingsByServiceId: {} }, terminal: { mode: 'plain' } })), 'Start'));
    if (started.type !== 'success') throw new Error(`Start returned ${JSON.stringify(started)}`);
    return started.sessionId;
  };
  /** What the computer itself wrote down about a refused start. */
  const refusalLog = async () => {
    const logs = join(machine.homeDir, 'logs');
    const texts = await Promise.all((await readdir(logs)).filter(name => name.endsWith('.log')).map(name => readFile(join(logs, name), 'utf8')));
    return texts.flatMap(text => text.split('\n').flatMap((line, index, lines) =>
      /selection unavailable|daemon service request failed/.test(line) ? [lines.slice(index, index + 12).join('\n')] : [])).slice(-4);
  };
  /** A background Agent of the guest's Session works on the guest's own Provider: the Session's, or the one chosen for it. */
  const delegate = async (execute: Person['executeAsPerson'], sessionId: string, seen: readonly string[], chosen?: typeof connectionId) => {
    const task = `Task for a background Agent ${randomUUID()}`;
    const started = await settle(execute('subagents.delegate.start', { sessionId, backendTargetKeys: ['agent:claude'], instructions: task,
      ...(chosen ? { modelSelection: { agentTargetKey: AGENT_TARGET_KEY, providerConnectionId: chosen, modelId: MODEL_ID } } : {}) }), 'Delegate');
    try {
      const { invocationId } = await agentWithProvider(provider.baseUrl, ...seen);
      await waitForFakeClaudeUserText(vendor.logPath, text => text.includes(task), { invocationId });
      return invocationId;
    } catch (cause) {
      // Say what the start and the Run themselves reported.
      throw new Error(`The background Agent never got the task: ${JSON.stringify({ started, refused: await refusalLog(),
        runs: await execute('execution.run.list', { sessionId }) })}`, { cause });
    }
  };
  const stop = async (execute: Person['executeAsPerson'], stoppedSessionId: string) => {
    await settle(execute('session.stop', { sessionId: stoppedSessionId }), 'Stop');
    await waitFor(async () => !(await fetchSessionV2(fixture.server.baseUrl, guest.auth.token, stoppedSessionId)).active,
      { timeoutMs: FAKE_CLAUDE_OBSERVATION_TIMEOUT_MS, context: 'guest Session stops at Home' });
  };

  const { sessionId, first, seen } = await guest.withPersonActionClient(async execute => {
    // The picker for that computer: the Provider is there and not enabled yet.
    expect((await listConnections(guest, execute)).find(row => row.connectionId === connectionId))
      .toMatchObject({ displayName: 'Guest own Provider', grants: { enabledMachineIds: [] } });
    // Looking at it, or testing it, before enabling it there uses no key there.
    expect(await readModels(execute).catch(() => [])).toEqual([]);
    expect(await settle(execute('providers.probe', { connectionId, machineId }), 'Test before enabling')).toMatchObject({ status: 'error' });
    expect(provider.listed).toEqual([]);
    expect(await settle(execute('providers.connections.enabled.set', { action: 'setEnabled', scope: 'machine', enabled: true,
      connectionId, machineId }), 'Enable')).toMatchObject({ status: 'success' });
    expect((await listConnections(guest, execute)).find(row => row.connectionId === connectionId)).toMatchObject({ grants: { enabledMachineIds: [machineId] } });
    // The guest's own computers don't include this one, so it says off until the guest turns it on here.
    const readPublic = async () => (await listConnections(guest, execute)).find(row => row.connectionId === publicConnectionId);
    expect(await readPublic()).toMatchObject({ scope: 'machine', authorized: false, grants: { accountEnabled: false, enabledMachineIds: [] } });
    expect(await settle(execute('providers.probe', { connectionId: publicConnectionId, machineId }), 'Test public Provider before enabling'))
      .toMatchObject({ status: 'error', error: { code: 'provider_not_enabled_on_machine' } });
    expect(await settle(execute('providers.connections.enabled.set', { action: 'setEnabled', scope: 'machine', enabled: true,
      connectionId: publicConnectionId, machineId }), 'Enable public Provider')).toMatchObject({ status: 'success' });
    expect(await readPublic()).toMatchObject({ authorized: true, grants: { enabledMachineIds: [machineId] } });
    expect(await settle(execute('providers.probe', { connectionId, machineId }), 'Test'))
      .toMatchObject({ status: 'success', models: [{ id: MODEL_ID }, { id: SECOND_MODEL_ID }] });
    expect(provider.listed.length).toBeGreaterThan(0);
    expect(provider.listed).not.toContain('other');
    expect(await readModels(execute)).toContain(MODEL_ID);

    // The stand-in Agent calls nobody, so the public address only has to reach it.
    expect(await readModels(execute, publicConnectionId)).toContain(MODEL_ID);
    const publicSessionId = await start(execute, publicConnectionId);
    await send(execute, publicSessionId, 'Message with my public Provider');
    await agentWithProvider(PUBLIC_BASE_URL);
    await stop(execute, publicSessionId);

    const sessionId = await start(execute, connectionId);
    await send(execute, sessionId, 'First message with my own Provider');
    const first = await agentWithProvider(provider.baseUrl);
    await waitForFakeClaudeUserText(vendor.logPath, text => text.includes('First message with my own Provider'));
    if (!plain) await fixture.assertSessionAgentOutput(guest, sessionId);
    const inherited = await delegate(execute, sessionId, [first.invocationId]);
    const seen = [first.invocationId, inherited, await delegate(execute, sessionId, [first.invocationId, inherited], connectionId)];
    // The computer keeps the running Session across a restart of Happier there, and keeps the key in no file for it.
    expect(await filesContaining(testDir, key)).toEqual([]);
    const oldRecordValue = `old-record-${randomUUID()}`;
    await machine.restart(async () => {
      // A record from before kept what the Agent was started with. The next start of Happier drops that.
      const records = join(machine.homeDir, 'tmp', 'daemon-sessions');
      for (const name of await readdir(records)) {
        const record = JSON.parse(await readFile(join(records, name), 'utf8'));
        if (record.happySessionId !== sessionId) continue;
        record.agentRuntimeDaemonServiceSessionOpenAttestation.request.launchEnvironment = { values: { PROVIDER_KEY: oldRecordValue }, unset: [] };
        await writeFile(join(records, name), JSON.stringify(record));
      }
      expect(await filesContaining(testDir, oldRecordValue)).not.toEqual([]);
    });
    expect(await filesContaining(testDir, oldRecordValue)).toEqual([]);
    // The same Agent goes on: it still holds what it was started with.
    await send(execute, sessionId, 'Message after a restart');
    await waitForFakeClaudeUserText(vendor.logPath, text => text.includes('Message after a restart'), { invocationId: first.invocationId });
    // The key an encrypted guest sent went with the restart. A new background Agent says how to go on.
    if (!plain) expect(JSON.stringify(await execute('subagents.delegate.start', { sessionId, backendTargetKeys: ['agent:claude'],
      instructions: 'Task after a restart' }))).toContain('Stop this Session and send a message to continue it');
    await stop(execute, sessionId);
    return { sessionId, first, seen };
  });

  // A new App connection opens the same conversation again.
  await guest.withPersonActionClient(async (execute, _compose, openSession) => {
    // An encrypted guest can't press Resume on somebody else's computer yet; their next message starts the Session again.
    if (plain) await settle(execute('session.open', { sessionId, intent: 'resume' }), 'Reopen');
    await send(execute, sessionId, 'Second message after reopening');
    const reopened = await agentWithProvider(provider.baseUrl, ...seen);
    await waitForFakeClaudeUserText(vendor.logPath, text => text.includes('Second message after reopening'),
      { invocationId: reopened.invocationId });
    // The model is changed on the open page of the Session.
    const page = await openSession(sessionId);
    // Only what an encrypted guest started the Session with is there. Another Provider needs a restart with it.
    if (!plain) expect(JSON.stringify(await execute('session.model.set', { sessionId, modelId: MODEL_ID, providerConnectionId: publicConnectionId })))
      .toContain('provider_switch_unsupported');
    // In the middle of the Session the guest picks another model of the same Provider. The next message goes to that one.
    const agentLog = () => readFile(vendor.logPath, 'utf8');
    expect(await agentLog()).not.toContain(SECOND_MODEL_ID);
    const changed = await settle(execute('session.model.set', { sessionId, modelId: SECOND_MODEL_ID, providerConnectionId: connectionId }), 'Model change');
    await send(execute, sessionId, 'Message on my second model');
    await waitForFakeClaudeUserText(vendor.logPath, text => text.includes('Message on my second model'))
      .catch(cause => { throw new Error(`The message never came on the second model: ${JSON.stringify(changed)}`, { cause }); });
    expect(await agentLog()).toContain(SECOND_MODEL_ID);
    page.close();
    // After the refusals, and while the Agent the key was handed to still runs: no Session record, hand-over file or log has it.
    expect(await filesContaining(testDir, key)).toEqual([]);
  });

  // The computer's owner neither sees nor may use it, and somebody who was not chosen reaches nothing there.
  expect(await listConnections(owner)).toEqual([]);
  const requestsSoFar = provider.listed.length;
  const ownerTest = await owner.executeAsPerson('providers.probe', { connectionId, machineId });
  expect(ownerTest.ok && (ownerTest.result as { status?: unknown }).status === 'success').toBe(false);
  expect(provider.listed).toHaveLength(requestsSoFar);
  expect(await stranger.executeAsPerson('providers.connections.describe', { machineId })).toMatchObject({ ok: false });

  // Each key was for one request: once the guest turns the Provider off there, nothing there can use it any more.
  expect(await settle(guest.executeAsPerson('providers.connections.enabled.set', { action: 'setEnabled', scope: 'machine', enabled: false,
    connectionId, machineId }), 'Turn off')).toMatchObject({ status: 'success' });
  expect(await settle(guest.executeAsPerson('providers.probe', { connectionId, machineId }), 'Test after turning off')).toMatchObject({ status: 'error' });
  expect(provider.listed).toHaveLength(requestsSoFar);

  // Neither the guest's Provider key nor their Account key crossed the Home readably.
  // The key was for those uses only: no file, log or transcript on the computer or at the Home has it.
  expect(await filesContaining(testDir, key)).toEqual([]);
  const crossed = fixture.requestProxy!.upgradedMessages().join('\n');
  expect(crossed).not.toContain(key);
  if (!plain) {
    for (const secret of [guest.auth.accountSigningSeed, deriveAccountContentRootV2(guest.auth.accountSigningSeed)]) {
      for (const encoding of ['base64', 'base64url', 'hex'] as const) expect(crossed).not.toContain(Buffer.from(secret).toString(encoding));
    }
  }
});
