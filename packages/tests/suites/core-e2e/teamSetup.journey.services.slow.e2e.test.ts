import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DATABASE_CAPTURE_CONFIGURE_ACTION_ID_V1, DATABASE_CAPTURE_RESOURCE_REF_V1,
  DatabaseCaptureConfigureResultV1Schema, databaseActionLocalIdV1 } from '@happier-dev/database-protocol';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { OpenProjectResultV1Schema } from '@happier-dev/protocol/projects/openProjectV1';
import { parseLocalServiceDeclarationPreviewLandingUrlV1 } from '@happier-dev/protocol/local/services/preview/v1';
import { computeWorkspaceSyncPolicyDigest, WorkspaceSyncRelationshipCreateResultV1Schema,
  WorkspaceSyncRelationshipsListActionOutputV1Schema } from '@happier-dev/protocol';
import { createProjectServiceDeclarationTargetIdV1, type LocalServiceManagedServiceActionTargetV1 } from '@happier-dev/protocol/local/services/actions/v1';
import { DaemonLocalServiceLauncherStartResponseV1Schema,
  LocalServiceLauncherSnapshotV1Schema, LocalServiceStartApprovalReviewV1Schema, isLocalServiceStateRunningV1 } from '@happier-dev/protocol/local/services/launcher/v1';
import { buildUiServiceStartRequest, connectUiPersonActionClient, readUiServiceStartReview } from '@happier-tests/ui-action-client';
import { ProjectServicePlacementGetResultV1Schema, ProjectServicePlacementMutationResultV1Schema } from '@happier-dev/protocol/workspaces/projectServicePlacementV1';
import { ProjectWorkerCopyInspectResultV1Schema } from '@happier-dev/protocol/actions/specs/projectWorkers';
import { ProjectServiceRelocateResultV1Schema } from '@happier-dev/protocol/workspaces/projectServiceRelocationV1';
import { ActionOperationGetV1ResponseSchema } from '@happier-dev/protocol/actions/operations/v1';
import { startProjectDaemonFixture, type ProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { execGit, initGitRepo } from '../../src/testkit/uiE2e/gitRepoFixtures';
import { waitFor } from '../../src/testkit/timing';
import { createRunDirs } from '../../src/testkit/runDir';
import { applyTrustedLocalPluginFixture } from '../../src/testkit/externalSessionLiveLifecycleFixture';
import { repoRootDir } from '../../src/testkit/paths';

const run = createRunDirs({ runLabel: 'core' });
let fixture: ProjectDaemonFixture | undefined;
let account: Awaited<ReturnType<ProjectDaemonFixture['createAccount']>>;
const running = new Map<string, LocalServiceManagedServiceActionTargetV1>();
const lockedDirectories: string[] = [];

async function action(id: ActionId, input: unknown): Promise<unknown> {
  const result = await account.executeAsPerson(id, input);
  expect(result, `${id} must succeed as the signed-in person`).toMatchObject({ ok: true });
  if (!result.ok) throw new Error(`${id}: ${result.errorCode}`);
  return result.result;
}

async function bindLoopback(port: number): Promise<() => Promise<void>> {
  const socket = createServer();
  await new Promise<void>((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(port, '127.0.0.1', resolve);
  });
  return () => new Promise<void>((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
}

afterAll(async () => {
  const failures: unknown[] = [];
  for (const directory of lockedDirectories) await chmod(directory, 0o755);
  for (const target of running.values()) {
    try { await action('localServices.actions.stopManaged', { requestId: randomUUID(), target, action: 'stop_managed' }); }
    catch (error) { failures.push(error); }
  }
  await fixture?.stop();
  if (failures.length) throw new AggregateError(failures, 'Service journey cleanup failed');
}, 0);

async function prepareWorkerService() {
  const databaseUrl = process.env.HAPPIER_TEST_POSTGRES_DATABASE_URL;
  if (!databaseUrl) throw new Error('Service journey requires the disposable PostgreSQL harness');
  const testDir = run.testDir(`team-journey-services-${randomUUID()}`);
  fixture = await startProjectDaemonFixture({ testDir, serverEnv: { DATABASE_URL: databaseUrl,
    HAPPIER_E2E_PROVIDER_SKIP_SERVER_GENERATE: '1' } });
  account = await fixture.createAccount('service-owner');
  const source = await fixture.enrollDaemon(account);
  const worker = await fixture.enrollDaemon({ ...account, name: 'service-worker' });
  const root = join(source.workspaceDir, 'python-project');
  const targetRoot = join(worker.workspaceDir, 'python-copy');
  await initGitRepo({ repoDir: root });
  await mkdir(join(root, '.happier'), { recursive: true });
  await mkdir(join(root, '.venv/bin'), { recursive: true });
  const python = execFileSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).trim();
  const interpreter = (label: string) => `#!/bin/sh\n# ${label} Machine interpreter\nexec '${python.replaceAll("'", "'\\''")}' "$@"\n`;
  const sourcePython = join(source.workspaceDir, 'machine-python');
  await writeFile(sourcePython, interpreter('SOURCE'), { mode: 0o755 });
  await symlink(sourcePython, join(root, '.venv/bin/python'));
  await writeFile(join(root, '.gitignore'), '.venv/\nlocked/\n');
  const script = (marker: string) => `import http.server, os, urllib.parse, urllib.request
class Handler(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  db = urllib.parse.urlsplit(os.getenv('DATABASE_URL', ''))
  collector = os.getenv('OTEL_EXPORTER_OTLP_ENDPOINT', '')
  capture = None
  if collector:
   trace = urllib.request.Request(collector + '/v1/traces', data=b'{}', headers={'Content-Type': 'application/json'})
   with urllib.request.urlopen(trace, timeout=5) as response:
    capture = response.status
  self.send_response(200)
  self.send_header('X-Process-Port', os.environ['PORT'])
  self.send_header('X-Worktree-Port', os.environ['HAPPIER_WORKTREE_PORT'])
  self.send_header('X-Worktree-Url', os.environ['HAPPIER_WORKTREE_URL'])
  if db.hostname:
   self.send_header('X-Database-Port', str(db.port or 5432))
  if capture is not None:
   self.send_header('X-Collector-Port', str(urllib.parse.urlsplit(collector).port))
   self.send_header('X-Collector-Status', str(capture))
  self.end_headers()
  self.wfile.write(b'${marker}')
http.server.HTTPServer(('127.0.0.1', int(os.environ['PORT'])), Handler).serve_forever()
`;
  await writeFile(join(root, 'server.py'), script('first-worker'));
  await writeFile(join(root, '.happier/project.json'), JSON.stringify({ version: 1,
    worktreePorts: { enabled: true, slots: 1 }, services: { web: { execution: 'portable',
      source: { kind: 'command', command: '.venv/bin/python server.py || sh locked/fallback.sh' },
      runtime: { primary: true, portSlot: 0 } } } }));
  execGit(root, ['add', '.']);
  execGit(root, ['commit', '-m', 'test: portable Python Service fixture']);
  const opened = OpenProjectResultV1Schema.parse(await action('projects.open', { ...source.target,
    source: { kind: 'folder', path: root }, materialization: { kind: 'attach' } }));
  if (opened.kind !== 'opened') throw new Error(`Source open: ${opened.kind}`);
  const workspace = opened.workspace;
  const address = { serverId: fixture.serverId, refId: workspace.workspaceId };
  const policy = { v: 1 as const, selection: 'git_worktree' as const, extraIgnorePatterns: [], extraIncludePatterns: [] };
  const copy = WorkspaceSyncRelationshipCreateResultV1Schema.parse(await action('workspace.sync.relationship.create', {
    v: 1, sourceWorkspaceRefId: workspace.workspaceId, targetMachineId: worker.target.machineId,
    targetPath: targetRoot, mode: 'keep_synced', destinationIntent: 'materialize_from_source_workspace',
    purpose: 'worker_clean_copy', contentPolicy: { ...policy, policyDigest: computeWorkspaceSyncPolicyDigest(policy) },
  }));
  expect(copy.created).toBe(true);
  expect(await readFile(join(targetRoot, 'server.py'), 'utf8')).toBe(script('first-worker'));
  await mkdir(join(targetRoot, '.venv/bin'), { recursive: true });
  const workerPython = join(worker.workspaceDir, 'machine-python');
  await writeFile(workerPython, interpreter('WORKER'), { mode: 0o755 });
  await symlink(workerPython, join(targetRoot, '.venv/bin/python'));
  const upstream = new URL(databaseUrl);
  await writeFile(join(targetRoot, '.env'), `DATABASE_URL=${upstream.href}\n`);
  // bfec9da58e0: only SOURCE owns executed-file review. Reading this worker-only
  // fallback again fails, although the first command is valid and never uses it.
  const locked = join(targetRoot, 'locked');
  await mkdir(locked);
  await writeFile(join(locked, 'fallback.sh'), 'exit 1\n');
  await chmod(locked, 0o000);
  lockedDirectories.push(locked);

  const placementRead = ProjectServicePlacementGetResultV1Schema.parse(await action('projects.service.placement.get', { workspace: address, serviceName: 'web' }));
  expect(placementRead.status).toBe('ready');
  if (placementRead.status !== 'ready') throw new Error('Placement unavailable');
  const placement = { runsOn: { kind: 'workers' as const, destination: { kind: 'machine' as const, machineId: worker.target.machineId } }, unavailable: 'fail' as const };
  expect(ProjectServicePlacementMutationResultV1Schema.parse(await action('projects.service.placement.set', {
    workspace: address, serviceName: 'web', expectedRevision: placementRead.revision,
    expected: { kind: 'absent' }, value: placement,
  })).status).toBe('applied');
  const selectedPlacement = ProjectServicePlacementGetResultV1Schema.parse(await action('projects.service.placement.get', {
    workspace: address, serviceName: 'web',
  }));
  expect(selectedPlacement).toMatchObject({ status: 'ready', placement });
  if (selectedPlacement.status !== 'ready') throw new Error('Selected Service placement unavailable');

  const selection = { kind: 'manifest' as const, name: 'web' };
  if (workspace.kind === 'managed') throw new Error('Expected the machine-attached Source Workspace');
  const targetId = createProjectServiceDeclarationTargetIdV1({ serverId: workspace.serverId,
    machineId: workspace.machineId, id: workspace.workspaceId }, selection);
  const discovery = LocalServiceLauncherSnapshotV1Schema.parse(await action('localServices.launcher.snapshot', {
    machineId: source.target.machineId, workspaceRoot: root,
  }));
  const target = discovery.targets.find(candidate => candidate.id === targetId);
  if (!target) throw new Error('Source Service declaration is absent from ordinary launcher discovery');
  const request = await buildUiServiceStartRequest({ target, choice: selectedPlacement.placement.runsOn });
  const review = async () => {
    // Use the same scoped UI RPC as the ordinary Start approval preview.
    const person = await connectUiPersonActionClient({ serverUrl: fixture!.actionServerApiUrl,
      addressAnchorUrl: fixture!.server.baseUrl, accountSecret: account.auth.accountSigningSeed });
    try {
      await waitFor(() => person.isAccountReady() && person.isMachineActive(request.machineId),
        { context: 'Start reviewer sees the receiving Machine' });
      const result = await readUiServiceStartReview(person.serverId, request);
      if (result && 'ok' in result && !result.ok) {
        throw new Error(`Native Service Start review refused (${result.errorCode}); diagnostics=${testDir}`);
      }
      return LocalServiceStartApprovalReviewV1Schema.parse(result);
    } finally { await person.close(); }
  };
  const start = async (expectedEffectDigest: string, marker: string,
    verifyCapture?: (response: Response, listeners: readonly number[]) => void | Promise<void>) => {
    const started = DaemonLocalServiceLauncherStartResponseV1Schema.parse(await action('localServices.launcher.start', { ...request, expectedEffectDigest }));
    if (started.currentTarget) running.set(started.currentTarget.managedServiceId, started.currentTarget);
    expect(started, 'Portable copied Service must start with its Machine-local interpreter').toMatchObject({ status: 'succeeded', machineId: worker.target.machineId });
    const target = started.snapshot.targets.find(value => value.source === 'managed_service');
    expect(target?.endpointUrl).toEqual(expect.any(String));
    if (!target?.endpointUrl || !started.currentTarget) throw new Error('Started Service omitted its address/control target');
    const url = target.endpointUrl;
    await waitFor(async () => (await fetch(url)).status === 200, { context: 'worker Service healthy address' });
    const response = await fetch(url);
    expect(response.headers.get('X-Process-Port')).toBe(new URL(url).port);
    expect(response.headers.get('X-Worktree-Port')).toBe(new URL(url).port);
    expect(parseLocalServiceDeclarationPreviewLandingUrlV1(response.headers.get('X-Worktree-Url') ?? '')).toEqual({
      serverId: fixture!.serverId, machineId: worker.target.machineId, targetId: target.id,
    });
    expect(target.portSource).toBe('assigned');
    const workspaceSnapshot = LocalServiceLauncherSnapshotV1Schema.parse(await action('localServices.launcher.snapshot', {
      machineId: worker.target.machineId, scope: 'workspace', workspaceRoot: targetRoot,
    }));
    expect(workspaceSnapshot.worktreePorts).toMatchObject({ rootPath: targetRoot,
      result: { kind: 'ready', assignment: { ports: [Number(new URL(url).port)] } } });
    const ports = workspaceSnapshot.worktreePorts?.result;
    if (ports?.kind !== 'ready') throw new Error('Worker checkout omitted its port assignment');
    await verifyCapture?.(response, Object.values(ports.assignment.listenerPorts));
    expect(await response.text()).toBe(marker);
    await action('localServices.actions.stopManaged', { requestId: randomUUID(), target: started.currentTarget, action: 'stop_managed' });
    running.delete(started.currentTarget.managedServiceId);
    await waitFor(async () => { try { await fetch(url); return false; } catch { return true; } }, { context: 'stopped worker Service endpoint retired' });
  };
  return { address, copy, locked, opened, placement, request, review, root, script, source, start, targetRoot,
    upstreamPort: Number(upstream.port || 5432), worker };
}

let service: Awaited<ReturnType<typeof prepareWorkerService>>;
beforeAll(async () => { if (process.platform !== 'win32') service = await prepareWorkerService(); }, 0);

it.skipIf(process.platform === 'win32')('TS.J.services: cold Worker capture starts the native marker and releases a partially bound listener', async () => {
  const { opened, review, start, upstreamPort, worker } = service;
  await start((await review()).reviewedEffectDigest, 'first-worker', (response, listeners) => {
    expect(listeners).toEqual([]);
    expect(response.headers.get('X-Database-Port')).toBe(String(upstreamPort));
    expect(response.headers.get('X-Collector-Port')).toBeNull();
  });

  const projectId = opened.facts?.projectKey;
  if (!projectId) throw new Error('Source checkout omitted its Project key');
  const pluginId = DATABASE_CAPTURE_RESOURCE_REF_V1.pluginId;
  const captureProject = { serverId: fixture!.serverId, machineId: worker.target.machineId, projectId };
  await applyTrustedLocalPluginFixture({ daemonPort: worker.daemon.state.httpPort, controlToken: worker.daemon.state.controlToken,
    pluginRoot: join(repoRootDir(), 'packages/plugins/telemetry'), pluginId, interactionId: randomUUID() });
  const configureCapture = async (enabled: boolean) => {
    const configured = await account.execute('action.invoke',
      { action: { pluginId, localId: databaseActionLocalIdV1(DATABASE_CAPTURE_CONFIGURE_ACTION_ID_V1) },
        input: { project: captureProject, enabled } },
      { externalActionTarget: { kind: 'machine', machineId: worker.target.machineId },
        presentUserConfirmation: { actionId: 'action.invoke' } });
    if (!configured.ok) throw new Error(`Worker capture configuration refused (${configured.errorCode})`);
    expect(DatabaseCaptureConfigureResultV1Schema.parse(configured.result)).toMatchObject({ ok: true, enabled });
  };
  await configureCapture(true);

  let proxyPort = 0, collectorPort = 0;
  const captureReview = await review();
  await start(captureReview.reviewedEffectDigest, 'first-worker', (response, listeners) => {
    proxyPort = Number(response.headers.get('X-Database-Port'));
    collectorPort = Number(response.headers.get('X-Collector-Port'));
    expect(proxyPort).toBeGreaterThan(0);
    expect(proxyPort).not.toBe(upstreamPort);
    expect(collectorPort).toBeGreaterThan(0);
    expect(collectorPort).not.toBe(proxyPort);
    expect(listeners).toEqual(expect.arrayContaining([proxyPort, collectorPort]));
    expect(listeners).toHaveLength(2);
    expect(response.headers.get('X-Collector-Status')).toBe('200');
  });
  // Retain the assignment while forcing the second bind to fail. The native app still runs
  // with its original input, and the first listener must already be gone while the app is live.
  const closeCollector = await bindLoopback(collectorPort);
  try {
    const occupiedReview = await review();
    await start(occupiedReview.reviewedEffectDigest, 'first-worker', async (response, listeners) => {
      expect(listeners).toHaveLength(2);
      expect(response.headers.get('X-Database-Port')).toBe(String(upstreamPort));
      expect(response.headers.get('X-Collector-Port')).toBeNull();
      const closeProxy = await bindLoopback(proxyPort);
      await closeProxy();
    });
  } finally { await closeCollector(); }
  await configureCapture(false);
});

it.skipIf(process.platform === 'win32')('TS.J.services: copied worker Python Start, changed-script review, address and Stop', async () => {
  const { address, copy, locked, placement, request, review, root, script, source, start, targetRoot, worker } = service;
  const firstReview = await review();
  await start(firstReview.reviewedEffectDigest, 'first-worker');
  await writeFile(join(root, 'server.py'), script('edited-worker'));
  const editedReview = await review();
  expect(editedReview.reviewedEffectDigest, 'Editing a copied script must re-prompt review').not.toBe(firstReview.reviewedEffectDigest);
  expect(DaemonLocalServiceLauncherStartResponseV1Schema.parse(await action('localServices.launcher.start', {
    ...request, expectedEffectDigest: firstReview.reviewedEffectDigest,
  }))).toMatchObject({ status: 'denied', reasonCode: 'project_service_effect_changed' });
  const afterDenial = LocalServiceLauncherSnapshotV1Schema.parse(await action('localServices.launcher.snapshot', {
    machineId: worker.target.machineId, workspaceRoot: targetRoot, projection: 'managed_bindings',
  }));
  expect(afterDenial.targets.filter(target => isLocalServiceStateRunningV1(target.serviceState))).toHaveLength(0);
  await start(editedReview.reviewedEffectDigest, 'edited-worker');
  // Move's receiving Start reviews the exact prepared checkout, including the fallback.
  await chmod(locked, 0o755);
  // Move starts with a real primary occurrence, then uses the same prepared copy.
  const primary = DaemonLocalServiceLauncherStartResponseV1Schema.parse(await action('localServices.launcher.start', {
    ...request, machineId: source.target.machineId, choice: { kind: 'primary' },
  }));
  if (primary.currentTarget) running.set(primary.currentTarget.managedServiceId, primary.currentTarget);
  expect(primary).toMatchObject({ status: 'succeeded', machineId: source.target.machineId });
  if (!primary.currentTarget) throw new Error('Primary Service omitted its control target');
  const currentPlacement = ProjectServicePlacementGetResultV1Schema.parse(await action('projects.service.placement.get', {
    workspace: address, serviceName: 'web',
  }));
  if (currentPlacement.status !== 'ready') throw new Error('Move placement unavailable');
  const move = ProjectServiceRelocateResultV1Schema.parse(await action('projects.service.relocate', {
    workspace: address, serviceName: 'web', requestId: randomUUID(), sourceMachineId: source.target.machineId,
    currentTarget: primary.currentTarget, selectedTarget: { machineId: worker.target.machineId }, destination: placement.runsOn,
    desiredPlacement: { workspace: address, serviceName: 'web', expectedRevision: currentPlacement.revision,
      expected: { kind: 'value', value: placement }, value: placement },
  }));
  expect(move).toMatchObject({ status: 'accepted' });
  if (move.status !== 'accepted') throw new Error(`Move did not start: ${move.status}`);
  const moved = ActionOperationGetV1ResponseSchema.parse(await action('action.operations.get', {
    serverId: address.serverId, machineId: move.operation.scope.machineId,
    operationId: move.operation.operationId, waitForTerminal: true,
  }));
  const moveFailure = moved.kind === 'found' ? moved.operation.error?.errorCode : moved.kind;
  expect(moved, moveFailure).toMatchObject({ kind: 'found', operation: { state: 'succeeded', domainRef: {
    kind: 'projectService', currentTarget: { machineId: worker.target.machineId },
  } } });
  if (moved.kind !== 'found' || moved.operation.domainRef?.kind !== 'projectService'
    || !moved.operation.domainRef.currentTarget) throw new Error('Moved Service omitted its new control target');
  running.delete(primary.currentTarget.managedServiceId);
  const movedTarget = moved.operation.domainRef.currentTarget;
  running.set(movedTarget.managedServiceId, movedTarget);
  const movedSnapshot = LocalServiceLauncherSnapshotV1Schema.parse(await action('localServices.launcher.snapshot', {
    machineId: worker.target.machineId, workspaceRoot: targetRoot, projection: 'managed_bindings',
  }));
  const sourceAfterMove = LocalServiceLauncherSnapshotV1Schema.parse(await action('localServices.launcher.snapshot', {
    machineId: source.target.machineId, workspaceRoot: root, projection: 'managed_bindings',
  }));
  expect(sourceAfterMove.targets.filter(value => isLocalServiceStateRunningV1(value.serviceState)),
    'Move must stop the incumbent before replacing it on the worker').toHaveLength(0);
  const liveReplacement = movedSnapshot.targets.filter(value => isLocalServiceStateRunningV1(value.serviceState));
  expect(liveReplacement, 'Move must leave exactly one live replacement').toHaveLength(1);
  expect(liveReplacement[0]?.sourceClass).toMatchObject({ kind: 'managed_service', managedServiceId: movedTarget.managedServiceId });
  const movedUrl = movedSnapshot.targets.find(value => value.sourceClass?.kind === 'managed_service'
    && value.sourceClass.managedServiceId === movedTarget.managedServiceId)?.endpointUrl;
  if (!movedUrl) throw new Error('Moved Service omitted its address');
  await waitFor(async () => (await fetch(movedUrl)).status === 200, { context: 'moved Service healthy address' });
  expect(await (await fetch(movedUrl)).text()).toBe('edited-worker');
  await action('localServices.actions.stopManaged', { requestId: randomUUID(), target: movedTarget, action: 'stop_managed' });
  running.delete(movedTarget.managedServiceId);
  await waitFor(async () => { try { await fetch(movedUrl); return false; } catch { return true; } },
    { context: 'moved Service endpoint retired' });
  const relationships = WorkspaceSyncRelationshipsListActionOutputV1Schema.parse(await action('workspace.sync.relationships.list', { controllerMachineId: copy.controllerMachineId }));
  const relationship = relationships.relationships.find(value => value.definition.relationshipId === copy.relationshipId)?.definition;
  if (!relationship) throw new Error('Committed worker copy missing');
  const inspect = { workspace: address, machineId: copy.controllerMachineId, expectedRelationship: relationship,
    kind: 'preview' as const, targetMachineId: worker.target.machineId, targetWorkspaceRefId: copy.targetWorkspaceRefId };
  expect(ProjectWorkerCopyInspectResultV1Schema.parse(await action('projects.worker.copy.inspect', inspect))).toMatchObject({ ok: true });
  expect(await account.executeAsPerson('projects.worker.copy.inspect', {
    ...inspect, expectedRelationship: { ...relationship, relationshipId: randomUUID() },
  })).toMatchObject({ ok: false, errorCode: 'bootstrap_definition_conflict' });
});
