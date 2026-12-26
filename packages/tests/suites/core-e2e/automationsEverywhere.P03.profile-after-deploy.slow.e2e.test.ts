import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AutomationV3RunListResponseSchema,
  buildAccountStoredContentCompatibilityHttpHeadersV1, CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION } from '@happier-dev/protocol';
import { ActionPolicyOutputSchemas } from '@happier-dev/protocol/actions/actionPolicyActionFamily';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { DEPLOYMENT_DEPLOY_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { DeploymentReceiptGetResultV1Schema, DeploymentReceiptListResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { ProjectSourcesReadOutputV1Schema } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { WorkflowTriggerWriteResultV1Schema } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { createOwnServerDockerBoundary } from '../../../../apps/cli/src/deployments/targets/ownServer/ownServerDeployment.testkit';
import { prepareAutomationsEverywhereDeployment, startAutomationsEverywhereDeploymentFixture } from '../../src/testkit/automationsEverywhereDeployment';
import { createIsolatedFakeClaudeControlShim } from '../../src/testkit/fakeClaude';
import { fetchJson } from '../../src/testkit/http';
import { fetchSessionV2 } from '../../src/testkit/sessions';
import { startTeamSetupFFixture, type TeamSetupFFixture } from '../../src/testkit/teamSetupF';
import { waitFor } from '../../src/testkit/timing';

describe('AE.P03 profile-scoped After Deploy triggers', () => {
  let fixture: TeamSetupFFixture | undefined;
  afterEach(async () => { await fixture?.stop(); fixture = undefined; }, 120_000);

  async function listAutomationRuns(baseUrl: string, token: string, automationId: string) {
    const response = await fetchJson<unknown>(`${baseUrl}/v3/automations/${encodeURIComponent(automationId)}/runs`, {
      headers: {
        Authorization: `Bearer ${token}`,
        ...buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION),
      },
    });
    expect(response.status).toBe(200);
    return AutomationV3RunListResponseSchema.parse(response.data).runs;
  }

  async function createWaivingProfile(
    executeAsPerson: Parameters<Parameters<Awaited<ReturnType<TeamSetupFFixture['createAccount']>>['withPersonActionClient']>[0]>[0],
    name: string,
  ): Promise<string> {
    const created = await executeAsPerson('actions.policy.set', {
      profileChange: {
        kind: 'create',
        profile: {
          name,
          actions: { [DEPLOYMENT_DEPLOY_ACTION_ID_V1]: { approvalRequiredSurfaces: [] } },
          approvalWaivedSurfaces: { [DEPLOYMENT_DEPLOY_ACTION_ID_V1]: ['agent', 'mcp'] },
        },
      },
    });
    expect(created.ok, JSON.stringify(created)).toBe(true);
    if (!created.ok) throw createActionExecuteFailureError(created);
    const parsed = ActionPolicyOutputSchemas['actions.policy.set'].parse(created.result);
    if (!('profileChange' in parsed) || parsed.profileChange.kind !== 'create') {
      throw new Error('Expected created profile id');
    }
    return parsed.profileChange.id;
  }

  async function attachProfileAfterDeployTrigger(params: Readonly<{
    account: Awaited<ReturnType<TeamSetupFFixture['createAccount']>>;
    executeAsPerson: Parameters<Parameters<Awaited<ReturnType<TeamSetupFFixture['createAccount']>>['withPersonActionClient']>[0]>[0];
    machine: Readonly<{ target: Readonly<{ machineId: string }>; workspaceDir: string }>;
    serverId: string;
    profileId: string;
    visibleTeamId?: string;
  }>) {
    const added = await params.account.executeReviewed('workflow.trigger.add', {
      actionApproval: 'automatic',
      ...(params.visibleTeamId ? { visibleTeamId: params.visibleTeamId } : {}),
      project: { machineId: params.machine.target.machineId, directory: params.machine.workspaceDir },
      target: {
        kind: 'inline',
        definition: {
          version: 1,
          blocks: [{
            kind: 'action',
            id: 'after-deploy',
            actionId: 'machines.command.run',
            input: { command: { kind: 'literal', value: 'exit 0' } },
          }],
        },
      },
      trigger: {
        kind: 'action',
        enabled: true,
        phase: 'after',
        actionIds: [DEPLOYMENT_DEPLOY_ACTION_ID_V1],
        subject: { kind: 'approvalProfile', serverId: params.serverId, profileId: params.profileId },
      },
    }, {}, params.executeAsPerson);
    expect(added.ok, JSON.stringify(added)).toBe(true);
    if (!added.ok) throw createActionExecuteFailureError(added);
    return WorkflowTriggerWriteResultV1Schema.parse(added.result);
  }

  it('produces 0 Runs at Deploy acceptance, 1 Run at settlement for matching Profile, and 0 Runs for another Profile', async () => {
    const testDir = await mkdtemp(join(tmpdir(), 'ae-p03-after-deploy-'));
    const agent = await createIsolatedFakeClaudeControlShim({
      testDir: join(testDir, 'agent'),
      invocationId: 'profile-after-deploy',
      captureEnvironmentKeys: [],
      logFullStdin: false,
    });
    const deployment = await startAutomationsEverywhereDeploymentFixture(testDir, {
      daemonEnv: { HAPPIER_CLAUDE_PATH: agent.executablePath },
    });
    fixture = deployment.fixture;
    const { actor: owner, machine, deployInput, docker } = deployment;
    const session = await fixture.assertKnownGoodSessionControl(owner, machine);

    const { matchingProfileId, matchingTrigger, otherTrigger } = await owner.withPersonActionClient(async asPerson => {
      for (const audience of ['agent', 'mcp'] as const) {
        const policy = await asPerson('actions.policy.set', {
          actionId: DEPLOYMENT_DEPLOY_ACTION_ID_V1,
          audience,
          mode: 'allowed',
        });
        expect(policy, JSON.stringify(policy)).toMatchObject({ ok: true });
      }

      const matchingId = await createWaivingProfile(asPerson, 'Deploy profile A');
      const otherId = await createWaivingProfile(asPerson, 'Deploy profile B');

      const storedSession = await fetchSessionV2(fixture!.server.baseUrl, owner.credentials.token, session.sessionId);
      const bound = await asPerson('session.approval_profile.set', {
        sessionId: session.sessionId,
        serverId: fixture!.serverId,
        expectedMetadataRevision: storedSession.metadataVersion,
        approvalProfileId: matchingId,
      });
      expect(bound, JSON.stringify(bound)).toMatchObject({ ok: true });
      const permission = await asPerson('session.permission_mode.set', {
        sessionId: session.sessionId,
        permissionMode: 'default',
        applyTiming: 'immediate',
      });
      expect(permission, JSON.stringify(permission)).toMatchObject({ ok: true, result: { ok: true } });
      expect(await owner.readSessionMetadata(session.sessionId)).toMatchObject({
        permissionMode: 'default',
        approvalProfileId: matchingId,
      });

      const first = await attachProfileAfterDeployTrigger({
        account: owner, executeAsPerson: asPerson, machine, serverId: fixture!.serverId, profileId: matchingId,
      });
      const second = await attachProfileAfterDeployTrigger({
        account: owner, executeAsPerson: asPerson, machine, serverId: fixture!.serverId, profileId: otherId,
      });
      return { matchingProfileId: matchingId, matchingTrigger: first, otherTrigger: second };
    }, { surface: 'coreAction' });

    await waitFor(async () => {
      const held = await fixture!.executeSessionMcpAction(
        owner,
        { sessionId: session.sessionId, logPath: agent.logPath },
        'actions.policy.get',
        { profiles: true },
      );
      if (!held.ok) return false;
      const parsed = ActionPolicyOutputSchemas['actions.policy.get'].parse(held.result);
      return 'profiles' in parsed && parsed.profiles.some(profile => profile.id === matchingProfileId);
    }, { context: 'Session requester sees bound approval profile before deploy' });

    await docker.holdActivationReply(true);
    const deployPromise = fixture.executeSessionMcpAction(
      owner,
      { sessionId: session.sessionId, logPath: agent.logPath },
      DEPLOYMENT_DEPLOY_ACTION_ID_V1,
      deployInput,
    );
    let deploymentId = '';
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          docker.waitForActivationReplyHeld(),
          deployPromise.then(result => {
            throw new Error(`Deploy settled before Docker activation was held: ${JSON.stringify(result)}`);
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Timed out waiting for Docker activation reply held')), 90_000);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }

      const inProgress = await owner.execute('deployments.receipts.list', {
        serverId: fixture.serverId,
        environmentId: deployInput.environmentId,
        inProgressOnly: true,
      });
      expect(inProgress.ok, JSON.stringify(inProgress)).toBe(true);
      if (!inProgress.ok) throw createActionExecuteFailureError(inProgress);
      const runningReceipt = DeploymentReceiptListResultV1Schema.parse(inProgress.result);
      expect(runningReceipt.ok && runningReceipt.items).toHaveLength(1);
      expect(runningReceipt.ok ? runningReceipt.items[0] : null).toMatchObject({
        state: 'running',
        approvalProfileId: matchingProfileId,
      });
      deploymentId = runningReceipt.ok ? runningReceipt.items[0]!.id : '';

      expect(await listAutomationRuns(fixture.server.baseUrl, owner.credentials.token, matchingTrigger.set.automationId)).toEqual([]);
      expect(await listAutomationRuns(fixture.server.baseUrl, owner.credentials.token, otherTrigger.set.automationId)).toEqual([]);
    } catch (error) {
      await docker.holdActivationReply(false).catch(() => {});
      await deployPromise.catch(() => {});
      throw error;
    } finally {
      await docker.holdActivationReply(false).catch(() => {});
    }

    const deployed = await deployPromise;
    expect(deployed.ok, JSON.stringify(deployed)).toBe(true);
    const receiptRead = await owner.execute('deployments.receipts.get', {
      serverId: fixture.serverId,
      environmentId: deployInput.environmentId,
      deploymentId,
    });
    expect(receiptRead.ok, JSON.stringify(receiptRead)).toBe(true);
    if (receiptRead.ok) {
      expect(DeploymentReceiptGetResultV1Schema.parse(receiptRead.result)).toMatchObject({
        ok: true,
        deployment: { id: deploymentId, state: 'succeeded', approvalProfileId: matchingProfileId },
      });
    }

    await waitFor(async () => {
      const runs = await listAutomationRuns(fixture!.server.baseUrl, owner.credentials.token, matchingTrigger.set.automationId);
      expect(runs.length).toBeLessThanOrEqual(1);
      return runs.length === 1 && runs[0]!.state === 'succeeded';
    }, { failFast: true, context: 'Profile-scoped After Deploy fires once after terminal settlement' });

    const matchedRuns = await listAutomationRuns(fixture.server.baseUrl, owner.credentials.token, matchingTrigger.set.automationId);
    expect(matchedRuns).toHaveLength(1);
    expect(matchedRuns[0]!.cause).toMatchObject({
      kind: 'trigger',
      triggerKind: 'action',
      triggerId: matchingTrigger.triggerId,
      evidence: {
        actionId: DEPLOYMENT_DEPLOY_ACTION_ID_V1,
        phase: 'after',
        status: 'succeeded',
        outcome: 'succeeded',
        machineId: machine.target.machineId,
      },
    });
    expect(await listAutomationRuns(fixture.server.baseUrl, owner.credentials.token, otherTrigger.set.automationId)).toEqual([]);
  }, 600_000);

  it('delivers After Deploy completion only to the deploying Team member and never triggers another audience daemon', async () => {
    const testDir = await mkdtemp(join(tmpdir(), 'ae-p03-after-deploy-team-'));
    const toolsDir = join(testDir, 'tools');
    const docker = await createOwnServerDockerBoundary(toolsDir);
    fixture = await startTeamSetupFFixture({
      testDir,
      serverEnv: { HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1' },
    });
    const author = await fixture.createAccount('author');
    const deployer = await fixture.createAccount('deployer');
    await fixture.claimHomeOwner(author);
    const authorMachine = await fixture.enrollDaemon(author, { env: { HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1' } });
    const deployerAgent = await createIsolatedFakeClaudeControlShim({
      testDir: join(testDir, 'deployer-agent'),
      invocationId: 'team-profile-after-deploy',
      captureEnvironmentKeys: [],
      logFullStdin: false,
    });
    const deployerMachine = await fixture.enrollDaemon(deployer, {
      env: {
        HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1',
        HAPPIER_CLAUDE_PATH: deployerAgent.executablePath,
        PATH: `${toolsDir}${delimiter}${process.env.PATH ?? ''}`,
      },
    });
    await fixture.assertKnownGoodMachineControl(author, authorMachine);
    await fixture.assertKnownGoodMachineControl(deployer, deployerMachine);

    const { teamId, sourceId, profileId, authorTrigger } = await author.withPersonActionClient(async authorPerson => {
      const teamCreated = await authorPerson('teams.create', {
        v: 1,
        initialOwnerAccountId: readAccountIdFromToken(author.credentials.token),
        name: 'After Deploy Team',
        requestKey: randomUUID(),
      }, { presentUserConfirmation: { actionId: 'teams.create' } });
      expect(teamCreated.ok, JSON.stringify(teamCreated)).toBe(true);
      if (!teamCreated.ok) throw createActionExecuteFailureError(teamCreated);
      const id = TeamSummaryV1Schema.parse(teamCreated.result).id;
      const memberAdded = await authorPerson('teams.members.add', {
        v: 1,
        teamId: id,
        accountId: readAccountIdFromToken(deployer.credentials.token),
        role: 'admin',
        historyAccess: 'from_membership',
      }, { presentUserConfirmation: { actionId: 'teams.members.add' } });
      expect(memberAdded, JSON.stringify(memberAdded)).toMatchObject({ ok: true });

      const sourceCreated = await authorPerson('projects.sources.create', {
        serverId: fixture!.serverId,
        name: 'Team Deployment Source',
        owner: { kind: 'team', teamId: id },
        requestKey: randomUUID(),
      });
      expect(sourceCreated.ok, JSON.stringify(sourceCreated)).toBe(true);
      if (!sourceCreated.ok) throw createActionExecuteFailureError(sourceCreated);
      const source = ProjectSourcesReadOutputV1Schema.parse(sourceCreated.result);
      if (!source.ok) throw new Error(source.error);

      const sharedProfileId = await createWaivingProfile(authorPerson, 'Shared deploy profile');
      const sharedProfileGrant = await author.executeReviewed('artifact.access.grants.set', {
        artifactId: sharedProfileId,
        principal: { kind: 'team', teamId: id },
        accessLevel: 'view',
      }, {}, authorPerson);
      expect(sharedProfileGrant, JSON.stringify(sharedProfileGrant)).toMatchObject({ ok: true });

      const trigger = await attachProfileAfterDeployTrigger({
        account: author, executeAsPerson: authorPerson, machine: authorMachine,
        serverId: fixture!.serverId, profileId: sharedProfileId,
      });
      return { teamId: id, sourceId: source.source.id, profileId: sharedProfileId, authorTrigger: trigger };
    }, { surface: 'coreAction' });

    const { deployInput, deployerTrigger, deployerSession } = await deployer.withPersonActionClient(async deployerPerson => {
      const teamMachineGrant = await deployerPerson('machines.access.grant.set', {
        ...deployerMachine.target,
        principal: { kind: 'team', teamId },
        level: 'admin',
      });
      expect(teamMachineGrant, JSON.stringify(teamMachineGrant)).toMatchObject({ ok: true });

      const preparedDeployInput = await prepareAutomationsEverywhereDeployment({
        serverId: fixture!.serverId,
        projectSourceId: sourceId,
        name: 'Team After Deploy Env',
        machine: deployerMachine,
        docker,
        async invoke(actionId, input) {
          const result = await deployer.executeReviewed(actionId, input, {
            externalActionTarget: { kind: 'machine', machineId: deployerMachine.target.machineId },
          }, deployerPerson);
          if (!result.ok) throw new Error(`${actionId}: ${JSON.stringify(result)}`);
          return result.result;
        },
      });

      for (const audience of ['agent', 'mcp'] as const) {
        const policy = await deployerPerson('actions.policy.set', {
          actionId: DEPLOYMENT_DEPLOY_ACTION_ID_V1,
          audience,
          mode: 'allowed',
        });
        expect(policy, JSON.stringify(policy)).toMatchObject({ ok: true });
      }

      const trigger = await attachProfileAfterDeployTrigger({
        account: deployer, executeAsPerson: deployerPerson, machine: deployerMachine,
        serverId: fixture!.serverId, profileId,
      });

      const session = await fixture!.assertKnownGoodSessionControl(deployer, deployerMachine);
      const storedDeployerSession = await fetchSessionV2(fixture!.server.baseUrl, deployer.credentials.token, session.sessionId);
      const picked = await deployerPerson('session.approval_profile.set', {
        sessionId: session.sessionId,
        serverId: fixture!.serverId,
        expectedMetadataRevision: storedDeployerSession.metadataVersion,
        approvalProfileId: profileId,
      });
      expect(picked, JSON.stringify(picked)).toMatchObject({ ok: true });
      const permission = await deployerPerson('session.permission_mode.set', {
        sessionId: session.sessionId,
        permissionMode: 'default',
        applyTiming: 'immediate',
      });
      expect(permission, JSON.stringify(permission)).toMatchObject({ ok: true, result: { ok: true } });
      expect(await deployer.readSessionMetadata(session.sessionId)).toMatchObject({
        permissionMode: 'default',
        approvalProfileId: profileId,
      });
      return { deployInput: preparedDeployInput, deployerTrigger: trigger, deployerSession: session };
    }, { surface: 'coreAction' });

    await waitFor(async () => {
      const held = await fixture!.executeSessionMcpAction(
        deployer,
        { sessionId: deployerSession.sessionId, logPath: deployerAgent.logPath },
        'actions.policy.get',
        { profiles: true },
      );
      if (!held.ok) return false;
      const parsed = ActionPolicyOutputSchemas['actions.policy.get'].parse(held.result);
      return 'profiles' in parsed && parsed.profiles.some(profile => profile.id === profileId);
    }, { context: 'Deploying Team member session sees shared approval profile before deploy' });

    const deployed = await fixture.executeSessionMcpAction(
      deployer,
      { sessionId: deployerSession.sessionId, logPath: deployerAgent.logPath },
      DEPLOYMENT_DEPLOY_ACTION_ID_V1,
      deployInput,
    );
    expect(deployed.ok, JSON.stringify(deployed)).toBe(true);

    await waitFor(async () => {
      const runs = await listAutomationRuns(fixture!.server.baseUrl, deployer.credentials.token, deployerTrigger.set.automationId);
      expect(runs.length).toBeLessThanOrEqual(1);
      return runs.length === 1 && runs[0]!.state === 'succeeded';
    }, { failFast: true, context: 'Deploying Team member After Deploy trigger fires once' });

    expect(await listAutomationRuns(fixture.server.baseUrl, author.credentials.token, authorTrigger.set.automationId)).toEqual([]);
  }, 600_000);
});
