// @happier-test-required-tools docker
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { connectUiPersonActionClient, installPersonFirstUseAnswerBoundary, installPersonTransientConfirmationBoundary } from '@happier-tests/ui-action-client';
import { ActionApprovalRequestCreatedResultSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ApprovalRequestGetResultV1Schema } from '@happier-dev/protocol/approvals/approvalRequestPublicRead';
import { ACTION_INVOKE_ACTION_ID_V1, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import { SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/account/settings/personalSavedSecretActionsV1';
import { DATABASE_CAPTURE_CONFIGURE_ACTION_ID_V1, DATABASE_CAPTURE_STATUS_ACTION_ID_V1,
  DATABASE_PLUGIN_ID_V1, DATABASE_TARGETS_CONNECT_ACTION_ID_V1, DATABASE_TARGETS_LIST_ACTION_ID_V1,
  databaseActionLocalIdV1 } from '@happier-dev/database-protocol';
import { DatabaseDescriptorV1Schema } from '@happier-dev/plugin-sdk/database';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { OpenProjectResultV1Schema } from '@happier-dev/protocol/projects/openProjectV1';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { TELEMETRY_ACCOUNT_EXECUTION } from '../../../plugins/telemetry/src/exceptions/sourceActions';
import { PLUGIN_MANIFEST } from '../../../plugins/telemetry/src/manifest';
import { PLUGIN_MANIFEST as DATABASE_MANIFEST } from '../../../plugins/database-workbench/src/manifest';
import { installAppPluginAccountRuntime } from '../../src/testkit/appPluginAccountRuntime';
import { enrollAtAppSignIn } from '../../src/testkit/enrollAtAppSignIn';
import { createIsolatedFakeClaudeControlShim } from '../../src/testkit/fakeClaude';
import { createTempDirHandle } from '../../src/testkit/fs/tempDir';
import { joinSessionStart } from '../../src/testkit/joinSessionStart';
import { selectOwnAgentKey, SYNTHETIC_CREDENTIAL_MARKER } from '../../src/testkit/ownAgentKey';
import { startDatabaseWorkbenchPostgres } from '../../src/testkit/process/databaseWorkbenchPostgres';
import { createRunDirs } from '../../src/testkit/runDir';
import { startTeamSetupFFixture } from '../../src/testkit/teamSetupF';
import { waitFor } from '../../src/testkit/timing';

it('uses an encrypted guest’s Capture choices and saved databases in a Session on a shared computer', async () => {
  const testDir = createRunDirs({ runLabel: 'core' }).testDir(`guest-capture-${randomUUID()}`);
  const workspace = await createTempDirHandle({ prefix: 'guest-capture-' });
  onTestFinished(() => workspace.cleanup());
  await mkdir(join(workspace.path, '.happier'));
  await writeFile(join(workspace.path, '.happier/project.json'), JSON.stringify({ version: 1,
    environmentVariables: [{ name: 'DATABASE_URL', kind: 'config', required: true }] }));
  await writeFile(join(workspace.path, '.env'), 'DATABASE_URL=postgresql://dev@127.0.0.1:5432/guest_project\n');
  onTestFinished(installPersonFirstUseAnswerBoundary());
  onTestFinished(installPersonTransientConfirmationBoundary());
  onTestFinished(await installAppPluginAccountRuntime({ manifest: PLUGIN_MANIFEST, target: TELEMETRY_ACCOUNT_EXECUTION.account,
    projectPath: 'packages/plugins/telemetry', entryPath: 'packages/plugins/telemetry/src/exceptions/accountRuntime.ts',
    packageName: '@happier-dev/plugins-telemetry' },
    { manifest: DATABASE_MANIFEST,
    target: { artifactId: 'database-account-runtime', exportName: 'activate' },
    projectPath: 'packages/plugins/database-workbench', entryPath: 'packages/plugins/database-workbench/src/accountRuntime.ts',
    additionalArtifacts: [
      { target: { artifactId: 'database-panel-native', exportName: 'renderSurface' }, entryPath: 'packages/plugins/database-workbench/src/ui/surface/DatabasesPanel.tsx' },
      { target: { artifactId: 'database-workbench-native', exportName: 'renderSurface' }, entryPath: 'packages/plugins/database-workbench/src/ui/surface/WorkbenchPage.tsx' },
      { target: { artifactId: 'database-rail-native', exportName: 'renderSurface' }, entryPath: 'packages/plugins/database-workbench/src/ui/surface/DatabaseRailTab.tsx' },
      { target: { artifactId: 'saved-database-query-migrations', exportName: 'collectionMigrations' }, entryPath: 'packages/plugins/database-workbench/src/savedQueryMigrationArtifact.ts' },
    ],
    packageName: '@happier-dev/plugins-database-workbench' }));
  const fixture = await startTeamSetupFFixture({ testDir, dbProvider: 'sqlite',
    observeActionRequests: true, advertiseRequestObservationEndpoint: true, captureUpgradedMessages: true });
  onTestFinished(() => fixture.stop());

  type Person = Awaited<ReturnType<typeof fixture.createAccount>>;
  const settle = async (pending: ReturnType<Person['executeAsPerson']>, label: string) => {
    const settled = await pending;
    if (!settled.ok) throw new Error(`${label} refused (${settled.errorCode}): ${settled.error}`);
    return settled.result;
  };
  const accountIdOf = (person: Person) => {
    const accountId = readAccountIdFromToken(person.credentials.token);
    if (!accountId) throw new Error('Fixture credential omitted its Account');
    return accountId;
  };
  const owner = await fixture.createAccount('owner');
  const guest = await fixture.createAccount('guest', { encryption: 'predecessor' });
  await enrollAtAppSignIn(fixture.server.baseUrl, guest);
  await fixture.claimHomeOwner(owner);
  const team = TeamSummaryV1Schema.parse(await settle(owner.executeAsPerson('teams.create', { v: 1, name: 'Shared computer',
    initialOwnerAccountId: accountIdOf(owner), requestKey: randomUUID() }), 'Team creation'));
  await settle(owner.executeAsPerson('teams.members.add', { v: 1, teamId: team.id,
    accountId: accountIdOf(guest), role: 'member', historyAccess: 'all_existing' }), 'Team join');
  const vendor = await createIsolatedFakeClaudeControlShim({ testDir, scenario: 'session-mcp-tool',
    captureEnvironmentKeys: [], logFullStdin: false });
  const machine = await fixture.enrollDaemon(owner, { workspaceDir: workspace.path,
    env: { HAPPIER_CLAUDE_PATH: vendor.executablePath } });
  await settle(owner.executeAsPerson('machines.access.grant.set', { ...machine.target,
    principal: { kind: 'account', accountId: accountIdOf(guest) }, level: 'admin', accessClass: 'full' }), 'Full share');
  await settle(owner.executeAsPerson('machines.access.prepareKeys', machine.target), 'Machine key delivery');

  const opened = OpenProjectResultV1Schema.parse(await settle(guest.executeAsPerson('projects.open', { ...machine.target,
    source: { kind: 'folder', path: machine.workspaceDir }, materialization: { kind: 'attach' } }), 'Project open'));
  if (opened.kind !== 'opened' || !opened.facts?.projectKey) throw new Error(`Project open: ${opened.kind}`);
  const project = { ...machine.target, projectId: opened.facts.projectKey };

  // Every press is a newly signed-in App with the Capture page open, so each one also shows what a reopened page gets.
  const press = (localId: string, input: unknown) => guest.pressInPluginPage('insights', input,
    { action: { pluginId: PLUGIN_MANIFEST.id, localId }, machineId: machine.target.machineId });
  const statusInput = { source: { kind: 'worktree', ...project, workspaceId: opened.workspace.workspaceId } };
  const statusLocalId = databaseActionLocalIdV1(DATABASE_CAPTURE_STATUS_ACTION_ID_V1);
  const status = () => press(statusLocalId, statusInput);

  expect(await press('capture/configure', { project, enabled: true })).toMatchObject({ ok: true, enabled: true });
  expect(await status()).toMatchObject({ enabled: true });
  // The computer kept nothing of it: after a restart of Happier there it is still the guest's own saved choice.
  await machine.restart();
  expect(await status()).toMatchObject({ enabled: true });
  expect(await press('capture/configure', { project, enabled: false })).toMatchObject({ ok: true, enabled: false });
  expect(await status()).toMatchObject({ enabled: false });

  const configure = { pluginId: PLUGIN_MANIFEST.id, localId: databaseActionLocalIdV1(DATABASE_CAPTURE_CONFIGURE_ACTION_ID_V1) };
  const setPolicy = (actionId: string, mode: 'allowed' | 'ask_first') => settle(guest.executeAsPerson('actions.policy.set', {
    actionId, audience: 'agent', mode,
  }), `Save the guest's choice (${mode})`);
  await setPolicy(DATABASE_CAPTURE_CONFIGURE_ACTION_ID_V1, 'allowed');
  const ownAgentKey = await selectOwnAgentKey(guest, `${SYNTHETIC_CREDENTIAL_MARKER}${randomUUID()}`);
  const startGuestSession = async () => {
    const spawn = await guest.withPersonActionClient(async execute => SessionSpawnNewActionResultV1Schema.parse(await settle(
      joinSessionStart({ executeAsPerson: execute }, fixture.serverId, await execute('session.spawn_new', {
        ...ownAgentKey, executionTarget: machine.target, directory: { kind: 'path', path: machine.workspaceDir },
        projectContext: { projectRef: { serverId: fixture.serverId, projectKey: project.projectId } },
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
        permissionMode: 'default', approvalProfileId: null, connectedServices: { v: 2, bindingsByServiceId: {} }, terminal: { mode: 'plain' },
      })), 'Start a guest Session in the Project')));
    if (spawn.type !== 'success') throw new Error(`Guest Session did not start (${spawn.type})`);
    return { sessionId: spawn.sessionId, logPath: vendor.logPath };
  };
  const fullSession = await startGuestSession();

  const invokeResult = (session: typeof fullSession, action: { pluginId: string; localId: string }, input: unknown,
    sendPrompt: Person['executeAsPerson']) =>
    fixture.executeSessionMcpAction(guest, session, ACTION_INVOKE_ACTION_ID_V1, { action, input }, { sendPrompt });

  type GuestApp = Readonly<{
    act: (actionId: ActionId, input: unknown) => Promise<unknown>;
    invoke: (action: { pluginId: string; localId: string }, input: unknown) => Promise<unknown>;
    invokeResult: (action: { pluginId: string; localId: string }, input: unknown) => ReturnType<typeof invokeResult>;
    captureStatus: () => Promise<unknown>;
    readStoredApproval: Awaited<ReturnType<typeof connectUiPersonActionClient>>['readStoredApproval'];
  }>;
  const inGuestApp = async (run: (app: GuestApp) => Promise<void>, session = fullSession,
    action: Parameters<typeof invokeResult>[1] = { pluginId: PLUGIN_MANIFEST.id, localId: statusLocalId }) => {
    const ui = await connectUiPersonActionClient({ serverUrl: fixture.actionServerApiUrl, addressAnchorUrl: fixture.server.baseUrl,
      accountSecret: guest.auth.accountSigningSeed, withRequesterMachineNoticeRuntime: true,
      presentedMachineAction: { action, target: { serverIdentityId: fixture.serverId, machineId: machine.target.machineId } } });
    const send: Person['executeAsPerson'] = (actionId, input) => ui.executeConfirmed(actionId, input, {
      surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
      serverId: ui.serverId, serverIdentityId: fixture.serverId, actionRequestId: randomUUID(),
    });
    let page: Awaited<ReturnType<typeof ui.openSession>> | undefined;
    try {
      page = await ui.openSession(session.sessionId);
      await run({
        act: (id, input) => settle(send(id, input), id),
        readStoredApproval: ui.readStoredApproval,
        invoke: (action, input) => settle(invokeResult(session, action, input, send), action.localId),
        invokeResult: (action, input) => invokeResult(session, action, input, send),
        captureStatus: async () => {
          await waitFor(ui.isPresentedMachineActionReady, { context: 'The guest App opens Capture' });
          return await ui.pressInOwnPage('insights', statusInput);
        },
      });
    } finally {
      try { page?.close(); } finally { await ui.close(); }
    }
  };

  const waitForSettingsAnswer = async ({ act, readStoredApproval }: GuestApp, artifactId: string) => {
    let result: unknown;
    await waitFor(async () => {
      const { request } = ApprovalRequestGetResultV1Schema.parse(await act('approval.request.get', { artifactId }));
      if (request.status === 'failed') throw new Error(`Saved-data request failed (${request.execution?.errorCode})`);
      if (request.status !== 'executed') return false;
      expect((await readStoredApproval(artifactId))?.decision).toMatchObject({ kind: 'approve', decidedVia: 'settings' });
      expect(request.execution).toMatchObject({ ok: true });
      result = request.execution?.result;
      return true;
    }, { context: 'The open App answers the saved-data question from the allowed choice', failFast: true });
    return result;
  };

  const configureInput = { project, enabled: false };
  expect(await press(configure.localId, { project, enabled: true })).toMatchObject({ ok: true, enabled: true });
  await inGuestApp(async app => {
    const { invoke, captureStatus } = app;
    const receipt = ActionApprovalRequestCreatedResultSchema.parse(await invoke(configure, configureInput));
    await expect.soft(waitForSettingsAnswer(app, receipt.artifactId), 'Allowed completes without a person’s answer')
      .resolves.toMatchObject({ ok: true, enabled: false });
    // The computer can publish the approval result before the open App finishes saving the Account row.
    await expect.soft(waitFor(async () => {
      const status = await captureStatus();
      return typeof status === 'object' && status !== null && 'enabled' in status && status.enabled === false;
    }, { context: 'The open App saves the new Capture setting', failFast: true })).resolves.toBeUndefined();
  });
  expect.soft(await status(), 'Reopening Capture shows the result of Allowed').toMatchObject({ enabled: false });

  expect(await press(configure.localId, { project, enabled: true })).toMatchObject({ ok: true, enabled: true });
  await setPolicy(DATABASE_CAPTURE_CONFIGURE_ACTION_ID_V1, 'ask_first');
  await expect.soft(inGuestApp(async ({ act, invoke, captureStatus }) => {
    const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(await invoke(configure, configureInput));
    const { request } = ApprovalRequestGetResultV1Schema.parse(await act('approval.request.get', { artifactId }));
    expect(request.status).toBe('open');
    expect(request.decision).toBeUndefined();
    expect(await captureStatus()).toMatchObject({ enabled: true });
    expect(await act('approval.request.decide', { artifactId, decision: 'approve' })).toMatchObject({ status: 'executed', execution: { ok: true } });
  }), 'Ask first waits for the guest and completes after their yes').resolves.toBeUndefined();
  expect.soft(await status(), 'Reopening Capture shows the result of Ask first').toMatchObject({ enabled: false });

  const dbAction = (id: Parameters<typeof databaseActionLocalIdV1>[0]) => ({ pluginId: DATABASE_PLUGIN_ID_V1, localId: databaseActionLocalIdV1(id) });
  const list = dbAction(DATABASE_TARGETS_LIST_ACTION_ID_V1);
  const acceptedProjectTargets = { targets: expect.arrayContaining([expect.objectContaining({
    target: expect.objectContaining({ kind: 'worktree', projectKey: project.projectId,
      source: expect.objectContaining({ kind: 'env_file', variable: 'DATABASE_URL' }) }),
  })]) };
  await setPolicy(DATABASE_TARGETS_LIST_ACTION_ID_V1, 'allowed');
  await inGuestApp(async ({ invoke }) => {
    await expect.soft(invoke(list, { scope: { kind: 'session' } }), 'The guest Session can list its accepted Project’s databases')
      .resolves.toMatchObject(acceptedProjectTargets);
  }, fullSession, list);

  const postgres = await startDatabaseWorkbenchPostgres();
  onTestFinished(() => postgres.stop());
  const secret = PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1['secrets.create'].parse(await settle(guest.executeAsPerson(
    'secrets.create', { name: 'Guest database', kind: 'other', value: postgres.selectedDatabaseUrl }), 'Save a database login'));
  // The guest already has a connection of their own when they ask the Agent on their friend's computer.
  const guestMachine = await fixture.enrollDaemon(guest);
  const cli = await guest.actionsFromEnrolledCli(guestMachine);
  const connection = DatabaseDescriptorV1Schema.parse(await settle(cli.executeReviewed('action.invoke', {
    action: dbAction(DATABASE_TARGETS_CONNECT_ACTION_ID_V1),
    input: {
      scope: { kind: 'machine', serverId: fixture.serverId, accountId: accountIdOf(guest) },
      savedSecretRef: secret.secretRef, label: 'Guest database',
    },
  }, {
    externalActionTarget: { kind: 'machine', machineId: guestMachine.target.machineId },
    presentUserConfirmation: { actionId: 'action.invoke' },
  }), 'Connect the guest’s database'));
  expect(connection.target).toMatchObject({ kind: 'connection', ownerAccountId: accountIdOf(guest) });
  await setPolicy(DATABASE_TARGETS_LIST_ACTION_ID_V1, 'ask_first');
  await expect.soft(inGuestApp(async ({ act, invoke }) => {
    const { artifactId } = ActionApprovalRequestCreatedResultSchema.parse(await invoke(list, { scope: { kind: 'catalog' } }));
    const { request } = ApprovalRequestGetResultV1Schema.parse(await act('approval.request.get', { artifactId }));
    expect(request.status).toBe('open');
    expect(await act('approval.request.decide', { artifactId, decision: 'approve' })).toMatchObject({
      status: 'executed',
      execution: { ok: true, result: {
        targets: expect.arrayContaining([expect.objectContaining({ target: connection.target })]),
      } },
    });
  }, fullSession, list), 'The Full guest can list their own saved database').resolves.toBeUndefined();

  await settle(guest.executeAsPerson('session.stop', { sessionId: fullSession.sessionId }), 'Stop the Full guest Session');
  expect(await settle(owner.executeAsPerson('machines.access.grant.set', { ...machine.target,
    principal: { kind: 'account', accountId: accountIdOf(guest) }, level: 'view', accessClass: 'restricted' }), 'Restricted share'))
    .toMatchObject({ kind: 'saved', grant: { accessClass: 'restricted' } });
  await settle(owner.executeAsPerson('machines.access.prepareKeys', machine.target), 'Restricted Machine key delivery');
  await setPolicy(DATABASE_TARGETS_LIST_ACTION_ID_V1, 'allowed');
  const restrictedSession = await startGuestSession();
  await inGuestApp(async ({ invokeResult: invoke }) => {
    const refused = await invoke(list, { scope: { kind: 'session' } });
    expect(refused).toMatchObject({
      ok: false, errorCode: 'requester_account_material_unavailable', effectAttempted: false,
      failureCause: { nativeErrorReason: SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1 },
    });
  }, restrictedSession, list);

  // The guest's Account key never crossed the Home readably.
  const crossed = fixture.requestProxy!.upgradedMessages().join('\n');
  for (const secret of [guest.auth.accountSigningSeed, deriveAccountContentRootV2(guest.auth.accountSigningSeed)]) {
    for (const encoding of ['base64', 'base64url', 'hex'] as const) expect(crossed.includes(Buffer.from(secret).toString(encoding))).toBe(false);
  }
});
