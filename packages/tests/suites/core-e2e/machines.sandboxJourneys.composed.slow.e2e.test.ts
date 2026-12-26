// @happier-test-required-tools docker,cc
import { readIndexedBundledDeclarationManifest } from '../../../../apps/cli/src/plugins/projection/registry/builtIn/declarationAssetFormat.mjs';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ActionOperationGetV1ResponseSchema, ActionOperationListV1ResponseSchema } from '@happier-dev/protocol/actions/operations/v1';
import { ApprovalRequestPublicSettlementSchema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { SessionTranscriptGetSemanticSuccessSchema } from '@happier-dev/protocol/actions/specs/session/transcript';
import { MachinePresetActionOutputSchemasV1 } from '@happier-dev/protocol/machines/managed/machinePresetActionsV1';
import { ManagedMachinePresetRecipientCensusResultV1Schema } from '@happier-dev/protocol/machines/managed/managedMachinePresetV1';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { deriveAccountXWingDraft11PublicKey } from '@happier-dev/protocol/crypto/xWingDraft11';
import { sealManagedMachinePresetContentV1, type ManagedMachinePresetContentV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentV1';
import { MachineIsolationGetResultV1Schema } from '@happier-dev/protocol/machines/machineIsolationPolicyV1';
import { ManagedListOutputV1Schema, unwrapManagedMachineReadV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { MANAGED_ACQUIRE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { ManagedIntentResultSchema } from '@happier-dev/protocol/machines/managed/managedIntentV1';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { SessionWorkspaceReturnPreviewV1Schema } from '@happier-dev/protocol/actions/specs/session/projectFilesReturn';
import { AutomationV3RunListResponseSchema } from '@happier-dev/protocol/automations/automationApiV3';
import { WorkflowInvocationListResultV1Schema, WorkflowRunGetResultV1Schema, WorkflowRunListResultV1Schema, WorkflowRunWaitResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { WorkflowTriggerWriteResultV1Schema } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { MachineInstallationBindingV1Schema } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { readStoredMachineRegistration, resolveMachineRegistrationPath } from '@happier-dev/cli-common/firstPartyRuntime/cliMachineRegistration';
import { PluginAvailabilityActionHttpPathsV1, PluginAvailabilityCollectionWritersClaimActionInputV1Schema } from '@happier-dev/protocol/plugins/availability/actions';
import { SERVER_HTTP_REQUEST_MAX_BODY_UTF8_BYTES_V1 } from '@happier-dev/protocol/server/http/requestBodyBoundsV1';
import { PluginManifestV2LoadSchema } from '@happier-dev/protocol/plugins/manifest';
import { projectBundledPluginUiDeclaration } from '../../../../apps/cli/scripts/build-owned/bundledPlugins/uiDeclarations.mjs';
import { installBundledPluginUiDeclarationsForTests } from '@happier-tests/ui-action-client';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { assertSessionTargetArtifactsCurrent } from '../../../../apps/cli/src/test-setup';
import { startTeamSetupFFixture, type TeamSetupFFixture } from '../../src/testkit/teamSetupF';
import { createTestAccountRecoveryAuth } from '../../src/testkit/auth';
import { buildTestAccountCliAuthCredentials } from '../../src/testkit/cliAuth';
import { startDatabaseWorkbenchPostgres } from '../../src/testkit/process/databaseWorkbenchPostgres';
import { shouldUseCliSourceEntrypoint } from '../../src/testkit/process/providerSourcePreparation.mjs';
import { repoRootDir } from '../../src/testkit/paths';
import { createRunDirs } from '../../src/testkit/runDir';
import { createTempDirHandle, type TempDirHandle } from '../../src/testkit/fs/tempDir';
import { waitFor } from '../../src/testkit/timing';

const run = createRunDirs({ runLabel: 'core' });
const testDir = run.testDir(`sandbox-journeys-${randomUUID()}`);
const contribution = { pluginId: 'happier.devcontainer', localId: 'devcontainer' };
const declarationClaimPath = PluginAvailabilityActionHttpPathsV1['account.plugins.availability.collectionWriters.claim'];
let fixture: TeamSetupFFixture | undefined;
let workspace: TempDirHandle | undefined;
let database: Awaited<ReturnType<typeof startDatabaseWorkbenchPostgres>> | undefined;
let account: Awaited<ReturnType<TeamSetupFFixture['createAccount']>>;
let machine: Awaited<ReturnType<TeamSetupFFixture['enrollDaemon']>>;
let controller: { machineId: string; installationId: string };
let ui: Awaited<ReturnType<typeof import('@happier-tests/ui-action-client').connectUiPersonActionClient>> | undefined;
const sessionIds = new Set<string>();
let restorePackagedDeclarations: (() => void) | undefined;

beforeAll(async () => {
  const databaseUrl = process.env.HAPPIER_TEST_POSTGRES_DATABASE_URL;
  if (!process.env.HAPPIER_TEST_SANDBOX_IMAGE) throw new Error('Supply a Docker image with glibc, git, sh and tar');
  if (shouldUseCliSourceEntrypoint(process.env)) {
    await assertSessionTargetArtifactsCurrent(resolve(repoRootDir(), 'apps/cli'));
  }
  // The Node UI harness replaces Expo assets; use the app build's declaration producer.
  const manifest = PluginManifestV2LoadSchema.parse(readIndexedBundledDeclarationManifest(resolve(repoRootDir(),
    'apps/cli/assets/bundled-plugin-manifests/devcontainer.json')));
  restorePackagedDeclarations = installBundledPluginUiDeclarationsForTests([await projectBundledPluginUiDeclaration({
    packageName: '@happier-dev/plugins-devcontainer', packageVersion: manifest.version, manifest, artifactGraphs: [],
  })]);
  await mkdir(testDir, { recursive: true });
  const fakeAgent = join(testDir, 'sandbox-claude');
  execFileSync('cc', [resolve(repoRootDir(), 'packages/tests/fixtures/machines/sandbox-claude.c'), '-o', fakeAgent]);
  // The chosen Docker guest reaches the disposable Home over its normal bridge.
  const guestHomeHost = execFileSync('docker', ['network', 'inspect', 'bridge',
    '--format', '{{(index .IPAM.Config 0).Gateway}}'], { encoding: 'utf8' }).trim();
  if (!guestHomeHost) throw new Error('The Docker bridge must expose its Home gateway');
  database = databaseUrl ? undefined : await startDatabaseWorkbenchPostgres({ preloadStatistics: false });
  fixture = await startTeamSetupFFixture({ testDir, guestReachableHome: { host: guestHomeHost },
    serverEnv: { DATABASE_URL: databaseUrl ?? database!.homeDatabaseUrl, HAPPIER_DEV_GUEST_CLI_EXPORT: '1' },
    requestBodyMaxBytes: SERVER_HTTP_REQUEST_MAX_BODY_UTF8_BYTES_V1,
    captureRequestBody: request => request.method === 'POST' && request.path === declarationClaimPath });
  account = await fixture.createAccount('sandbox-owner');
  expect((await fixture.claimHomeOwner(account)).result.status).toBe('claimed');
  // The folder journeys exercise Project files with no surrounding Git repository.
  workspace = await createTempDirHandle({ prefix: 'sandbox-journeys-workspace-' });
  machine = await fixture.enrollDaemon(account, { workspaceDir: workspace.path, env: { HAPPIER_CLAUDE_PATH: fakeAgent } });
}, 0);

beforeEach(async () => {
  if (!fixture) throw new Error('Fixture not started');
  // One person keeps the same App Account lifetime throughout the journey.
  const { connectUiPersonActionClient } = await import('@happier-tests/ui-action-client');
  const person = await connectUiPersonActionClient({ serverUrl: fixture.server.baseUrl, accountSecret: account.auth.accountSigningSeed });
  ui = person;
  try {
    await waitFor(() => person.isAccountReady() && person.isMachineControlReady(machine.target.machineId),
      { timeoutMs: 60_000, context: 'App Account and enrolled controller ready' });
    const execution = await person.executeConfirmed('machines.list', { serverId: fixture.serverId }, {
      surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, serverId: person.serverId,
      serverIdentityId: fixture.serverId, actionRequestId: randomUUID(),
    });
    expect(execution, JSON.stringify(execution)).toMatchObject({ ok: true });
    if (!execution.ok) throw new Error(`machines.list: ${execution.errorCode}`);
    const outputSchema = getActionSpec('machines.list').outputSchema;
    if (!outputSchema) throw new Error('Machine list has no canonical output schema');
    const listed = outputSchema.parse(execution.result);
    if (!listed || typeof listed !== 'object' || !('items' in listed) || !Array.isArray(listed.items)) {
      throw new Error('Machine list has no items array');
    }
    const items: unknown[] = listed.items;
    const row = items.find(value => value && typeof value === 'object' && 'machineId' in value
      && value.machineId === machine.target.machineId);
    if (!row || typeof row !== 'object' || !('installationId' in row)
      || typeof row.installationId !== 'string' || !row.installationId) {
      throw new Error(`Enrolled Machine inventory mismatch: ${JSON.stringify({ listed,
        expectedMachineId: machine.target.machineId, requestedServerId: fixture.serverId, uiServerId: person.serverId,
        expectedAccountId: readAccountIdFromToken(account.credentials.token),
      })}`);
    }
    controller = { machineId: machine.target.machineId, installationId: row.installationId };
    await person.waitForPluginAccountAvailability();
  } catch (error) {
    await person.close();
    ui = undefined;
    throw error;
  }
}, 0);

afterEach(async () => {
  try {
    if (fixture && account && ui) {
      for (const sessionId of sessionIds) await action('session.stop', { sessionId });
      for (const managed of await resources()) {
        if (managed.allocation === 'confirmed-absent' && managed.desired === 'delete') continue;
        await action('machines.managed.delete', { homeId: fixture.serverId, managedId: managed.id, when: 'now',
          expectedRevision: managed.intentRevision, intent: 'delete', reviewedDependencies: true });
      }
    }
  } finally {
    try { await ui?.close(); }
    finally {
      ui = undefined;
      sessionIds.clear();
    }
  }
}, 0);

afterAll(async () => {
  try {
    try { await fixture?.stop(); }
    finally {
      try { await database?.stop(); }
      finally { await workspace?.cleanup(); }
    }
  }
  finally {
      const requests = fixture?.requestProxy?.entries() ?? [];
      for (const request of requests) {
        if (request.method !== 'POST' || request.path !== declarationClaimPath || !request.body) continue;
        const { byteLength, complete, truncated, text } = request.body;
        if (!complete || truncated) {
          console.log('MACH-J8 declaration claim', JSON.stringify({ byteLength, complete, truncated, pluginId: null,
            issues: [{ code: complete ? 'capture_truncated' : 'capture_incomplete', path: [] }] }));
          continue;
        }
        let body: unknown;
        try { body = JSON.parse(text); }
        catch {
          console.log('MACH-J8 declaration claim', JSON.stringify({ byteLength, complete, truncated, pluginId: null,
            issues: [{ code: 'invalid_json', path: [] }] }));
          continue;
        }
        const parsed = PluginAvailabilityCollectionWritersClaimActionInputV1Schema.safeParse(body);
        const manifest = body && typeof body === 'object' && 'manifest' in body ? body.manifest : null;
        const pluginId = manifest && typeof manifest === 'object' && 'id' in manifest && typeof manifest.id === 'string'
          ? manifest.id : body && typeof body === 'object' && 'pluginId' in body && typeof body.pluginId === 'string'
            ? body.pluginId : null;
        console.log('MACH-J8 declaration claim', JSON.stringify({ byteLength, complete, truncated, pluginId,
          issues: parsed.success ? [] : parsed.error.issues.flatMap(issue => issue.code === 'invalid_union'
            ? issue.errors.flat().map(({ code, path }) => ({ code, path }))
            : [{ code: issue.code, path: issue.path }]) }));
      }
      fixture?.requestProxy?.clear();
      restorePackagedDeclarations?.();
  }
}, 0);

async function executeUiAction(id: ActionId, input: unknown) {
  if (!ui || !fixture) throw new Error('Person UI client not connected');
  return ui.executeConfirmed(id, input, {
    surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, serverId: ui.serverId,
    serverIdentityId: fixture.serverId, actionRequestId: randomUUID(),
  });
}

async function action(id: ActionId, input: unknown) {
  const result = await executeUiAction(id, input);
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
  if (!result.ok) throw new Error(`${id}: ${result.errorCode}`);
  return result.result;
}

async function resources(presetId?: string) {
  const listed = ManagedListOutputV1Schema.parse(await action('machines.managed.list', { homeId: fixture!.serverId,
    ...(presetId ? { presetId } : {}) }));
  return listed.machines.map(unwrapManagedMachineReadV1);
}

function containerId(managedId: string) {
  const ids = execFileSync('docker', ['ps', '--all', '--filter', `label=happier.managed-machine=${managedId}`,
    '--format', '{{.ID}}'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
  expect(ids).toHaveLength(1);
  return ids[0]!;
}

async function createPreset(name: string, extra: Partial<ManagedMachinePresetContentV1> = {}, target = controller) {
  if (!fixture) throw new Error('Fixture not started');
  const id = randomUUID();
  const owner = { kind: 'account' as const, accountId: readAccountIdFromToken(account.credentials.token)! };
  const response = await fetch(`${fixture.server.baseUrl}/v1/machines/presets/recipient-census`, {
    method: 'POST', headers: { Authorization: `Bearer ${account.credentials.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ homeId: fixture.serverId, owner, controller: target }),
  });
  expect(response.status).toBe(200);
  const census = ManagedMachinePresetRecipientCensusResultV1Schema.parse(await response.json());
  if (census.kind !== 'ready') throw new Error(`Preset census refused: ${census.code}`);
  const content: ManagedMachinePresetContentV1 = { v: 1, name, launch: { provider: contribution, schemaVersion: 1, name,
    choices: { runtime: 'docker', configuration: { kind: 'image', image: process.env.HAPPIER_TEST_SANDBOX_IMAGE! } } }, ...extra };
  const actor = {
    accountId: owner.accountId,
    readXWingPublicKey: () => deriveAccountXWingDraft11PublicKey(deriveAccountContentRootV2(account.auth.accountSigningSeed)),
  };
  const sealed = await sealManagedMachinePresetContentV1({ presetId: id, mode: 'e2ee', content, recipientCensus: census.recipients,
    homeId: fixture.serverId, actor, randomBytes: length => new Uint8Array(randomBytes(length)) });
  const saved = MachinePresetActionOutputSchemasV1['machines.presets.create'].parse(await action('machines.presets.create', {
    id, homeId: fixture.serverId, owner, controller: target, contentEncryptionMode: 'e2ee', ...sealed,
  }));
  expect(saved.kind).toBe('saved');
  if (saved.kind !== 'saved') throw new Error(`Preset save refused: ${JSON.stringify(saved)}`);
  return { preset: saved.preset, content, census, actor };
}

async function configure(presetId: string, lifecycle: 'fresh' | 'shared-kept' = 'fresh') {
  const current = MachineIsolationGetResultV1Schema.parse(await action('machines.isolation.get', machine.target));
  if (current.status !== 'ready') throw new Error(`Isolation read: ${current.status}`);
  expect(await action('machines.isolation.set', { ...machine.target, expectedPolicy: current.policy,
    expectedMetadataVersion: current.metadataVersion, policy: { ...current.policy,
      configuredSandboxes: { journey: { provisioner: contribution, presetId } },
      workKinds: { ...current.policy.workKinds, sessions: { kind: 'sandbox', configuredSandboxId: 'journey', lifecycle } },
    } })).toMatchObject({ status: expect.stringMatching(/^(applied|satisfied|unchanged)$/) });
}

async function updatePreset(saved: Awaited<ReturnType<typeof createPreset>>, content: ManagedMachinePresetContentV1) {
  const sealed = await sealManagedMachinePresetContentV1({ presetId: saved.preset.id, mode: 'e2ee', content,
    homeId: fixture!.serverId, actor: saved.actor, recipientCensus: saved.census.recipients,
    randomBytes: length => new Uint8Array(randomBytes(length)) });
  const result = MachinePresetActionOutputSchemasV1['machines.presets.update'].parse(await action('machines.presets.update', {
    homeId: fixture!.serverId, id: saved.preset.id, expectedRevision: saved.preset.revision,
    patch: { content: sealed.content, recipients: sealed.recipients },
  }));
  expect(result.kind).toBe('saved');
  if (result.kind !== 'saved') throw new Error(`Preset update: ${JSON.stringify(result)}`);
  return { ...saved, preset: result.preset, content };
}

async function archiveSession(sessionId: string) {
  await action('session.stop', { sessionId });
  await action('session.archive', { sessionId });
  sessionIds.delete(sessionId);
}

async function spawn(directory: string, prompt = 'Observe the Project files and make the fixture edit.') {
  const created = SessionSpawnNewActionResultV1Schema.parse(await action('session.spawn_new', { executionTarget: machine.target,
    directory: { kind: 'path', path: directory }, terminal: { mode: 'plain' },
    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
    initialInput: { text: prompt },
    sessionPlacement: { kind: 'machine', target: machine.target, projectFiles: { kind: 'copy_once' } },
  }));
  expect(created, JSON.stringify(created)).toMatchObject({ type: 'success' });
  if (created.type !== 'success') throw new Error(`Session creation: ${JSON.stringify(created)}`);
  sessionIds.add(created.sessionId);
  return created.sessionId;
}

it('MACH-J1 adds a Docker sandbox, copies uncommitted Project files and brings back only reviewed work', async () => {
  const { preset } = await createPreset('Copy once journey', { setup: {
    scripts: [{ body: 'printf setup-complete > /tmp/journey-setup', affects: 'none' }],
  } });
  await configure(preset.id);
  const project = join(machine.workspaceDir, 'copy-once');
  await mkdir(project, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: project });
  execFileSync('git', ['config', 'user.name', 'Journey'], { cwd: project });
  execFileSync('git', ['config', 'user.email', 'journey@example.test'], { cwd: project });
  await writeFile(join(project, 'README.md'), 'committed\n');
  execFileSync('git', ['add', 'README.md'], { cwd: project });
  execFileSync('git', ['commit', '-qm', 'baseline'], { cwd: project });
  const hostConfig = await readFile(join(project, '.git/config'), 'utf8');
  await writeFile(join(project, 'host-sentinel.txt'), 'uncommitted sentinel\n');
  const receipt = `WAKE_J1_${randomUUID()}`;
  const prompt = `Observe the Project files and make the fixture edit. Reply with ${receipt}.`;
  const sessionId = await spawn(project, prompt);
  await waitFor(async () => {
    const transcript = SessionTranscriptGetSemanticSuccessSchema.parse(
      await action('session.transcript.get', { sessionId, roles: ['user', 'assistant'] }));
    const sent = transcript.items.filter(item => item.role === 'user' && item.text?.includes(receipt));
    const replies = transcript.items.filter(item => item.role === 'assistant' && item.text?.includes(receipt));
    expect(sent.map(item => item.seq), 'first Send transcript sequences').toEqual([expect.any(Number)]);
    expect(replies.map(item => item.seq), 'first reply transcript sequences').toEqual([expect.any(Number)]);
    expect(replies[0]!.seq!).toBeGreaterThan(sent[0]!.seq!);
    return true;
  }, { timeoutMs: 60_000, context: 'first Send reaches the placed Agent exactly once and yields its reply' });
  const preview = SessionWorkspaceReturnPreviewV1Schema.parse(await action('session.workspace.return.prepare', {
    sessionId, machineId: machine.target.machineId,
  }));
  expect(preview.paths.map(path => path.path)).toEqual(expect.arrayContaining(['agent-observed.txt', 'agent-edit.txt']));
  expect(preview.paths.every(path => path.path !== '.git' && !path.path.startsWith('.git/'))).toBe(true);
  const managedResources = await resources(preset.id);
  expect(managedResources).toHaveLength(1);
  const [managed] = managedResources;
  expect(execFileSync('docker', ['exec', containerId(managed!.id), 'cat', '/tmp/journey-setup'], { encoding: 'utf8' }))
    .toBe('setup-complete');
  // This native Agent fixture needs no JavaScript runtime. Inspect executables,
  // since the holder's Agent arguments include daemon-related MCP permissions.
  const processExecutables = execFileSync('docker', ['top', containerId(managed!.id), '-eo', 'pid,exe'], { encoding: 'utf8' })
    .trim().split('\n').slice(1).map(line => line.trim().replace(/^\d+\s+/, ''));
  expect(processExecutables).not.toEqual(expect.arrayContaining([
    expect.stringMatching(/(?:^|\/)(?:happier|happier-session-runner|ephemeralRunner|node|bun)(?:\.exe)?$/),
  ]));
  const applied = await action('session.workspace.return.apply', { sessionId, machineId: machine.target.machineId,
    returnId: preview.returnId, paths: ['agent-observed.txt', 'agent-edit.txt'] });
  expect(applied).toMatchObject({ appliedPaths: expect.arrayContaining(['agent-observed.txt', 'agent-edit.txt']), conflicts: [] });
  expect(await readFile(join(project, 'agent-observed.txt'), 'utf8')).toBe('uncommitted sentinel\n');
  expect(await readFile(join(project, 'agent-edit.txt'), 'utf8')).toBe('edit from the sandbox agent\n');
  expect(await readFile(join(project, '.git/config'), 'utf8')).toBe(hostConfig);
  await expect(readFile(join(project, '.git/hooks/pre-commit'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('MACH-J9 routes the Git panel directory request into its placed Session without executing host git', async () => {
  const { preset } = await createPreset('Directory Git journey');
  await configure(preset.id);
  const project = join(machine.workspaceDir, 'directory-git');
  await mkdir(project, { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: project });
  execFileSync('git', ['config', 'user.name', 'Journey'], { cwd: project });
  execFileSync('git', ['config', 'user.email', 'journey@example.test'], { cwd: project });
  await writeFile(join(project, 'README.md'), 'committed\n');
  execFileSync('git', ['add', 'README.md'], { cwd: project });
  execFileSync('git', ['commit', '-qm', 'baseline'], { cwd: project });
  await writeFile(join(project, 'host-sentinel.txt'), 'directory-only source\n');
  const sessionId = await spawn(project);
  await waitFor(async () => {
    const preview = SessionWorkspaceReturnPreviewV1Schema.parse(await action('session.workspace.return.prepare', {
      sessionId, machineId: machine.target.machineId }));
    return preview.paths.some(path => path.path === 'agent-edit.txt');
  }, { timeoutMs: 60_000, context: 'directory Git Session primary Agent holder ready' });
  const monitor = join(project, '.git/hooks/host-monitor');
  await writeFile(monitor, '#!/bin/sh\nprintf host > .git/host-git-ran\n');
  await chmod(monitor, 0o755);
  execFileSync('git', ['config', 'core.fsmonitor', monitor], { cwd: project });
  // This is the Git panel's directory-keyed request: there is deliberately no
  // Session operand for the daemon to use as a shortcut.
  const result = await account.execute('scm.status.snapshot', { cwd: project }, {
    externalActionTarget: { kind: 'machine', machineId: machine.target.machineId },
  });
  expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { success: true } });
  expect(JSON.stringify(result)).toContain('agent-edit.txt');
  await expect(readFile(join(project, '.git/host-git-ran'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('MACH-J3 reuses a shared-kept guest after rename and never borrows the intermediate B guest for C', async () => {
  let saved = await createPreset('Shared A');
  await configure(saved.preset.id, 'shared-kept');
  const project = join(machine.workspaceDir, 'shared-kept');
  await mkdir(project, { recursive: true });
  await writeFile(join(project, 'host-sentinel.txt'), 'shared-kept sentinel\n');
  const first = await spawn(project);
  const [a] = await resources(saved.preset.id);
  expect(a).toBeDefined();
  const aContainer = containerId(a!.id);
  await archiveSession(first);

  saved = await updatePreset(saved, { ...saved.content, name: 'Renamed A' });
  const renamed = await spawn(project);
  expect(await resources(saved.preset.id)).toMatchObject([{ id: a!.id }]);
  expect(containerId(a!.id)).toBe(aContainer);
  await archiveSession(renamed);

  saved = await updatePreset(saved, { ...saved.content, setup: {
    scripts: [{ body: 'printf B > /tmp/journey-configuration', affects: 'none' }],
  } });
  const second = await spawn(project);
  const b = (await resources(saved.preset.id)).find(row => row.id !== a!.id);
  expect(b).toBeDefined();
  const bContainer = containerId(b!.id);
  await archiveSession(second);

  saved = await updatePreset(saved, { ...saved.content, setup: {
    scripts: [{ body: 'printf C > /tmp/journey-configuration', affects: 'none' }],
  } });
  await spawn(project);
  const all = await resources(saved.preset.id);
  expect(all).toHaveLength(3);
  const c = all.find(row => row.id !== a!.id && row.id !== b!.id);
  expect(c).toBeDefined();
  expect(containerId(c!.id)).not.toBe(bContainer);
});

/** The public CLI Action executor owns signing/admission; approval is settled
 * through the person's real UI executor, never by a test dispatcher. */
async function publicAction(id: ActionId, input: unknown) {
  const execution = await account.execute(id, input);
  const approval = execution.ok ? ActionApprovalRequestCreatedResultSchema.safeParse(execution.result) : null;
  if (approval?.success) {
    await action('approval.request.decide', { artifactId: approval.data.artifactId, decision: 'approve' });
    const outputSchema = getActionSpec('approval.request.get').outputSchema;
    if (!outputSchema) throw new Error('Approval read has no canonical output schema');
    const stored = outputSchema.parse(await action('approval.request.get', { artifactId: approval.data.artifactId }));
    if (!stored || typeof stored !== 'object' || !('request' in stored)) throw new Error('Approval settlement missing');
    return ApprovalRequestPublicSettlementSchema.parse(stored.request).execution;
  }
  return execution;
}

it.each([
  { ingress: 'UI Action', execute: executeUiAction },
  { ingress: 'public Action', execute: publicAction },
])('MACH-J8 $ingress stops, starts and deletes the same native Docker sandbox', async ({ ingress, execute }) => {
  const startedAt = performance.now();
  const saved = await createPreset(`Ingress parity ${ingress}`);
  await configure(saved.preset.id, 'shared-kept');
  const project = join(machine.workspaceDir, `ingress-${randomUUID()}`);
  await mkdir(project, { recursive: true });
  await writeFile(join(project, 'host-sentinel.txt'), 'ingress parity sentinel\n');
  const sessionId = await spawn(project);
  const managed = await resources(saved.preset.id);
  expect(managed).toHaveLength(1);
  const [initial] = managed;
  if (!initial) throw new Error('Session placement did not create its managed resource');
  expect(initial.controller).toEqual(controller);
  // Native isolated Sessions use a holder on Docker. The enrolled guest and
  // queued Send wake contract are exercised by machines.managedJourney.
  expect(initial.enrolledMachineId).toBeUndefined();
  const nativeId = containerId(initial.id);
  const target = { homeId: fixture!.serverId, managedId: initial.id };
  const read = async () => {
    const rows = await resources(saved.preset.id);
    const row = rows.find(candidate => candidate.id === initial.id);
    if (!row) throw new Error('Managed owner disappeared before explicit Delete');
    return row;
  };
  const running = () => execFileSync('docker', ['inspect', '--format', '{{.State.Running}}', nativeId],
    { encoding: 'utf8' }).trim() === 'true';
  const power = async (intent: 'start' | 'stop') => {
    const row = await read();
    const execution = await execute('machines.managed.power.set', { ...target, when: 'now', intent,
      expectedRevision: row.intentRevision });
    expect(execution, JSON.stringify(execution)).toMatchObject({
      ok: true, result: { kind: 'accepted', managedId: initial.id },
    });
    if (!execution.ok) throw new Error(`${ingress} ${intent} refused: ${execution.errorCode}`);
    const accepted = ManagedIntentResultSchema.parse(execution.result);
    if (accepted.kind === 'accepted' && accepted.operation) {
      const operation = ActionOperationGetV1ResponseSchema.parse(await action('action.operations.get', {
        serverId: ui!.serverId, machineId: controller.machineId, operationId: accepted.operation.operationId,
        waitForTerminal: true,
      }));
      expect(operation, JSON.stringify(operation)).toMatchObject({ kind: 'found', operation: { state: 'succeeded' } });
    }
    await waitFor(() => running() === (intent === 'start'),
      { timeoutMs: 60_000, context: `${ingress} native sandbox ${intent} settles` });
    expect(running()).toBe(intent === 'start');
    return row.intentRevision;
  };
  const transcript = async () => SessionTranscriptGetSemanticSuccessSchema.parse(
    await action('session.transcript.get', { sessionId, roles: ['user', 'assistant'] }));

  await waitFor(async () => (await transcript()).items.some(item => item.role === 'assistant'),
    { timeoutMs: 60_000, context: `${ingress} initial sandbox reply` });
  const staleRevision = await power('stop');
  await power('start');
  const beforeStale = await read();
  expect(await execute('machines.managed.power.set', { ...target, when: 'now', intent: 'stop',
    expectedRevision: staleRevision })).toMatchObject({ ok: false, errorCode: 'intent_changed' });
  expect((await read()).intentRevision).toBe(beforeStale.intentRevision);
  expect(running()).toBe(true);
  expect(containerId(initial.id)).toBe(nativeId);
  await archiveSession(sessionId);
  const beforeDelete = await read();
  expect(await execute('machines.managed.delete', { ...target, when: 'now', intent: 'delete',
    expectedRevision: beforeDelete.intentRevision, reviewedDependencies: true }))
    .toMatchObject({ ok: true, result: { kind: 'accepted', managedId: initial.id } });
  await waitFor(async () => {
    const nativeExists = execFileSync('docker', ['container', 'ls', '--all', '--quiet', '--no-trunc', '--filter', `id=${nativeId}`],
      { encoding: 'utf8' }).trim() !== '';
    const managed = await read();
    return !nativeExists && managed.allocation === 'confirmed-absent' && managed.desired === 'delete';
  }, { timeoutMs: 60_000, context: `${ingress} native sandbox deletion and Home result settle` });
  expect(await read()).toMatchObject({ allocation: 'confirmed-absent', desired: 'delete' });
  console.info(JSON.stringify({ journey: 'MACH-J8', ingress, runtimeMs: Math.round(performance.now() - startedAt), testDir }));
});

it('opens a due Run armed to an own preset controller and reopens it after restart', async () => {
  if (!fixture || !ui || !workspace) throw new Error('Own controller and App Account are required');
  const approver = await createTestAccountRecoveryAuth(fixture.server.baseUrl, account.auth, 'ml-dsa-65');
  const armedMachine = await fixture.enrollDaemon({ ...account,
    uiCredentials: buildTestAccountCliAuthCredentials({ auth: approver, mode: 'legacy' }),
  }, { workspaceDir: workspace.path, env: { HAPPIER_CLAUDE_PATH: join(testDir, 'sandbox-claude') } });
  const registration = await readStoredMachineRegistration(resolveMachineRegistrationPath(join(armedMachine.homeDir, 'servers'), armedMachine.cliServerId));
  expect(registration?.confirmedByServer).toBe(true);
  const binding = MachineInstallationBindingV1Schema.parse(registration?.installationBindingByMachineId?.[armedMachine.target.machineId]);
  expect(binding).toMatchObject({ homeId: fixture.serverId, machineId: armedMachine.target.machineId,
    accountId: readAccountIdFromToken(account.credentials.token) });
  await waitFor(() => ui?.isMachineControlReady(armedMachine.target.machineId) === true,
    { timeoutMs: 60_000, context: 'the App can reach the controller paired by the active recovery device' });
  const armedController = { machineId: binding.machineId, installationId: binding.installationId };
  if (!fixture.guestHomeCaCertificatePath) throw new Error('The native guest needs the disposable Home public CA');
  const homeCa = (await readFile(fixture.guestHomeCaCertificatePath)).toString('base64');
  const fakeAgent = (await readFile(join(testDir, 'sandbox-claude'))).toString('base64');
  const presetName = 'Own unattended preset';
  const guestProjectDirectory = '/workspace/own-unattended-run';
  const { preset } = await createPreset(presetName, { launch: { provider: contribution, schemaVersion: 1, name: presetName,
    choices: { runtime: 'docker', configuration: { kind: 'image', image: process.env.HAPPIER_TEST_SANDBOX_IMAGE!,
      setupScript: [
        'apt-get update && apt-get install -y --no-install-recommends libatomic1',
        `mkdir -p ${guestProjectDirectory}`,
        `printf '%s' '${homeCa}' | base64 -d > /usr/local/share/ca-certificates/happier-fixture.crt`,
        'update-ca-certificates',
        `printf '%s' '${fakeAgent}' | base64 -d > /usr/local/bin/claude`,
        'chmod 0755 /usr/local/bin/claude',
      ].join(' && ') } } } }, armedController);
  const receipt = `WAKE_B9_${randomUUID()}`;
  const prompt = `Reply with exactly ${receipt}.`;
  const scheduledAt = Date.now() + 60_000;
  const { set, triggerId } = WorkflowTriggerWriteResultV1Schema.parse(await action('workflow.trigger.add', {
    armingCustody: 'device',
    project: { machineId: armedMachine.target.machineId, directory: guestProjectDirectory,
      sessionPlacement: { kind: 'preset', homeId: preset.homeId, presetId: preset.id } },
    target: { kind: 'inline', definition: { version: 1,
      defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        conversation: { kind: 'fresh' }, permissionMode: 'read-only', terminal: { mode: 'plain' } },
      blocks: [{ kind: 'step', id: 'own-unattended-step',
        document: { text: prompt, references: [], attachments: [] }, input: [], result: { kind: 'text' } }],
    } },
    trigger: { kind: 'schedule', enabled: true, schedule: { kind: 'once', scheduledAt } },
  }));
  expect(set).toMatchObject({ arming: { kind: 'device', scope: 'own' },
    triggers: [{ id: triggerId, nextRunAt: scheduledAt }] });
  const historyUrl = `${fixture.server.baseUrl}/v3/automations/${encodeURIComponent(set.automationId)}/runs`;
  const history = async () => {
    // Occurrence history is available while the controller is still acquiring a guest for the Run.
    const response = await fetch(historyUrl, { headers: { Authorization: `Bearer ${approver.token}` } });
    expect(response.status).toBe(200);
    return AutomationV3RunListResponseSchema.parse(await response.json()).runs;
  };
  expect(await history()).toEqual([]);
  await waitFor(async () => (await history()).length > 0,
    { timeoutMs: 130_000, intervalMs: 1_000, failFast: true, context: 'the Home admits the due own-preset occurrence' });
  const runs = await history();
  expect(runs).toHaveLength(1);
  const [due] = runs;
  if (!due) throw new Error('Scheduled Run is missing from its history');
  expect(due).toMatchObject({ automationId: set.automationId, triggerId, dueAt: scheduledAt,
    cause: { kind: 'trigger', triggerId, triggerKind: 'schedule', evidence: { scheduledFor: scheduledAt } } });

  const acquisition = async () => ActionOperationListV1ResponseSchema.parse(await action('action.operations.list', {
    ...armedMachine.target, requestIdentity: { actionId: MANAGED_ACQUIRE_ACTION_ID_V1, requestId: due.id },
  })).items[0];
  // Admission is observable promptly; bootstrap settles on the operation owner's lifecycle.
  await waitFor(async () => (await acquisition()) !== undefined,
    { timeoutMs: 180_000, intervalMs: 1_000, failFast: true, context: 'the controller admits the Run’s guest acquisition' });
  const admitted = await acquisition();
  if (!admitted) throw new Error('The admitted guest acquisition is missing');
  const acquired = ActionOperationGetV1ResponseSchema.parse(await action('action.operations.get', {
    ...armedMachine.target, operationId: admitted.operationId, waitForTerminal: true,
  }));
  expect(acquired, JSON.stringify(acquired)).toMatchObject({ kind: 'found', operation: { state: 'succeeded' } });
  const placed = await resources(preset.id);
  expect(placed).toMatchObject([{ controller: armedController, preset: { id: preset.id }, allocation: 'bound' }]);
  const [guest] = placed;
  if (!guest?.enrolledMachineId) throw new Error('The acquired preset has no enrolled guest');

  await waitFor(async () => (await history()).some(run => run.id === due.id && run.finishedAt !== null),
    { timeoutMs: 60_000, intervalMs: 1_000, failFast: true, context: 'the armed Workflow reaches a terminal result' });
  expect(await history()).toMatchObject([{ id: due.id, workflowRunState: 'succeeded', errorCode: null }]);
  const invocation = WorkflowInvocationListResultV1Schema.parse(await action('workflow.run.invocations.list',
    { runId: due.id, includeContent: true })).invocationDetails?.find(row => row.progress.blockKind === 'step');
  const execution = invocation?.progress.execution;
  if (execution?.kind !== 'session' && execution?.kind !== 'session_ready') throw new Error('The armed Workflow has no Session');
  sessionIds.add(execution.sessionId);
  const transcript = SessionTranscriptGetSemanticSuccessSchema.parse(await action('session.transcript.get', {
    sessionId: execution.sessionId, roles: ['user', 'assistant'],
  }));
  expect(transcript.items.filter(item => item.role === 'user' && item.text?.includes(receipt))).toHaveLength(1);
  expect(transcript.items.filter(item => item.role === 'assistant' && item.text?.includes(receipt))).toHaveLength(1);

  await armedMachine.restart();
  const { connectUiPersonActionClient } = await import('@happier-tests/ui-action-client');
  await ui.close();
  ui = await connectUiPersonActionClient({ serverUrl: fixture.server.baseUrl, accountSecret: account.auth.accountSigningSeed });
  await waitFor(() => ui?.isAccountReady() === true, { context: 'the fresh App opens the same Account' });
  const reopened = WorkflowRunGetResultV1Schema.parse(await action('workflow.run.get', { runId: due.id }));
  expect(reopened).toMatchObject({ run: { id: due.id, state: 'succeeded', machineId: guest.enrolledMachineId },
    authoredDefinition: { blocks: [{ id: 'own-unattended-step', document: { text: prompt } }] } });
});

it('J6 uses the unattended Workflow Sandbox default when the saved trigger has no placement', async () => {
  const saved = await createPreset('Workflow default');
  const current = MachineIsolationGetResultV1Schema.parse(await action('machines.isolation.get', machine.target));
  if (current.status !== 'ready') throw new Error(`Isolation read: ${current.status}`);
  expect(await action('machines.isolation.set', { ...machine.target, expectedPolicy: current.policy,
    expectedMetadataVersion: current.metadataVersion, policy: { ...current.policy,
      configuredSandboxes: { workflow: { provisioner: contribution, presetId: saved.preset.id } },
      workKinds: { sessions: { kind: 'directly' }, botsChannels: { kind: 'directly' },
        automationsWorkflows: { kind: 'sandbox', configuredSandboxId: 'workflow', lifecycle: 'fresh' } },
    } })).toMatchObject({ status: expect.stringMatching(/^(applied|satisfied|unchanged)$/) });
  expect(await resources(saved.preset.id)).toEqual([]);

  const { set } = WorkflowTriggerWriteResultV1Schema.parse(await action('workflow.trigger.add', {
    project: { machineId: machine.target.machineId, directory: machine.workspaceDir },
    target: { kind: 'inline', definition: { version: 1,
      defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        conversation: { kind: 'fresh' }, permissionMode: 'read-only', terminal: { mode: 'plain' } },
      blocks: [{ kind: 'step', id: 'defaulted-session', inputMode: 'none',
        document: { text: '', references: [], attachments: [] }, input: [], result: { kind: 'text' } }],
    } },
    trigger: { kind: 'schedule', enabled: true,
      schedule: { kind: 'cron', scheduleExpr: '0 0 1 1 *', everyMs: null, timezone: 'UTC' } },
  }));
  await action('workflow.trigger.run_now', { automationId: set.automationId });
  const runs = () => action('workflow.run.list', { automationId: set.automationId })
    .then(result => WorkflowRunListResultV1Schema.parse(result).runs);
  await waitFor(async () => (await runs()).length > 0,
    { timeoutMs: 60_000, context: 'Workflow Run publication for the no-placement trigger' });
  const [run] = await runs();
  if (!run) throw new Error('Workflow Run is unavailable');
  const settled = WorkflowRunWaitResultV1Schema.parse(await action('workflow.run.wait', {
    runId: run.id, conditions: ['terminal'],
  }));
  expect(settled.observation).toBe('terminal');
  const invocation = WorkflowInvocationListResultV1Schema.parse(await action('workflow.run.invocations.list',
    { runId: run.id, includeContent: true })).invocationDetails?.find(row => row.progress.blockKind === 'step');
  const execution = invocation?.progress.execution;
  if (execution?.kind !== 'session' && execution?.kind !== 'session_ready') {
    const cause = invocation?.progress.reason?.failureCause;
    throw new Error(`Workflow Session did not start: ${JSON.stringify({
      runState: settled.run.state,
      runErrorCode: settled.run.errorCode,
      executionKind: execution?.kind,
      failurePhase: cause?.phase,
      errorCode: cause?.errorCode,
      httpStatus: cause?.httpStatus,
    })}`);
  }
  sessionIds.add(execution.sessionId);
  const placed = await resources(saved.preset.id);
  expect(placed).toMatchObject([{ controller, preset: { id: saved.preset.id }, allocation: 'bound' }]);
  containerId(placed[0]!.id);
});
