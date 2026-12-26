import { describe, expect, it, vi } from 'vitest';
import { PluginError } from '@happier-dev/plugin-sdk';
import { ExecutionRunPublicStateSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  const { createBundledPluginPublicationFsFixture } = await import('@/plugins/projection/registry/builtIn/locators.testkit');
  return createBundledPluginPublicationFsFixture(actual);
});

import { createActionOperationSetupReview } from '@/daemon/actionOperations/actionOperationSetupReview';
import { authorizeResolvedAgentNativeExecLaunchForHost } from '@/plugins/runtime/invocation/services/exec';
import type { ProjectSetupOperationContext } from '@/workspaces/projectSetup/projectSetupExecution';
import type { ExecutionRunPublicState } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { createRunSetupQuestion } from './executionRunProjectSetup';
import { withAdmittedSessionRun } from './testkit/admittedSessionRun.composed';

/** The daemon's own question, held by its real review owner; only the Project behind it is left out. */
function heldSetup() {
  const lifetime = new AbortController();
  const question = createRunSetupQuestion();
  const review = createActionOperationSetupReview({ signal: lifetime.signal, publish: details => question.set(details !== undefined) });
  return {
    answer: () => review.resume(),
    watchQuestion: question.watch,
    async prepare(signal: AbortSignal) {
      signal.addEventListener('abort', () => lifetime.abort(signal.reason), { once: true });
      await review.operationReview.waitForResume({ kind: 'pendingApproval', code: 'project_setup_consent_required',
        reviewedEffectDigest: 'setup', reviewedEffect: { commands: ['install'] } });
    },
  };
}

describe("a Session's background Run whose setup question is open in the daemon", () => {
  it.each([
    { exitCode: 23, signal: null },
    { exitCode: null, signal: 15 },
  ])('keeps the daemon Setup failure on a later Run read (%j)', async outcome => {
    const details = { kind: 'finiteCommand', phase: 'setup', step: 0, ...outcome };
    await withAdmittedSessionRun({ directOwner: true, projectSetup: {
      watchQuestion: createRunSetupQuestion().watch,
      async prepare() {
        // The native Setup owner has already settled the process in the daemon.
        throw new PluginError({ code: 'project_setup_step_failed', message: 'Setup failed', details });
      },
    }, run: async fixture => {
      const openAgent = fixture.nativeOpen.getMockImplementation()!;
      fixture.nativeOpen.mockImplementation(async (request, context) => {
        const launch = await authorizeResolvedAgentNativeExecLaunchForHost(context.services.exec,
          { command: process.execPath, args: ['--version'], cwd: fixture.directory, env: {} }, undefined, undefined, 'exec');
        await launch.release();
        return await openAgent(request, context);
      });
      const { runId } = await fixture.start();
      await expect.poll(() => fixture.bridge!.getPublic(runId)?.status).toBe('failed');
      const reopened = ExecutionRunPublicStateSchema.parse(fixture.bridge!.getPublic(runId));
      expect(reopened.error).toMatchObject({ code: 'project_setup_step_failed', finiteCommandFailure: details });
    } });
  });

  it.each(['answered', 'stopped', 'daemon restarted'] as const)('says so until it is %s', async ending => {
    const setup = heldSetup();
    const published: ExecutionRunPublicState[] = [];
    await withAdmittedSessionRun({ directOwner: true, projectSetup: setup,
      observePublicRunState: run => { published.push(run); }, run: async fixture => {
        const openAgent = fixture.nativeOpen.getMockImplementation()!;
        fixture.nativeOpen.mockImplementation(async (request, context) => {
          const launch = await authorizeResolvedAgentNativeExecLaunchForHost(context.services.exec,
            { command: process.execPath, args: ['--version'], cwd: fixture.directory, env: {} }, undefined, undefined, 'exec');
          await launch.release();
          return await openAgent(request, context);
        });
        const { runId } = await fixture.start();
        const read = () => fixture.bridge!.getPublic(runId)!;
        await expect.poll(() => read().waitingFor).toBe('project_setup_answer');
        expect(read().status).toBe('running');
        expect(fixture.bridge!.listPublic()).toEqual([expect.objectContaining({ runId, waitingFor: 'project_setup_answer' })]);
        expect(published.at(-1)).toMatchObject({ runId, waitingFor: 'project_setup_answer' });

        if (ending === 'answered') setup.answer();
        else if (ending === 'stopped') await fixture.bridge!.stop(runId);
        else await fixture.restartDaemon();

        await expect.poll(() => read().waitingFor).toBeUndefined();
        if (ending === 'answered') expect(read().status).toBe('running');
        if (ending === 'stopped') expect(read().status).toBe('cancelled');
        await expect.poll(() => published.at(-1)?.waitingFor).toBeUndefined();
      } });
  });
});

describe('a Run without a Session, whose setup question this process holds itself', () => {
  it('says so through the same field until its person answers', async () => {
    await withAdmittedSessionRun({ directOwner: true, machineRunOwner: true,
      machineRunAgentIsolation: requester => ({ requesterIdentity: { kind: 'isolated', requester, separationRequired: false }, read: () => undefined }),
      run: async fixture => {
        const bridge = fixture.bridge!;
        const { accountId, machineId } = fixture.requesterWorkAttributionV1;
        const workspace = { serverId: 'home', machineId, workspaceId: 'workspace', rootPath: fixture.directory };
        const registry = fixture.admittedRuntime.registry;
        const createServices = registry.createAgentInvocationServices;
        let operation: ProjectSetupOperationContext | undefined;
        vi.spyOn(registry, 'createAgentInvocationServices').mockImplementation(async input => {
          operation = input.projectSetupOperation;
          return await createServices.call(registry, input);
        });
        const openAgent = fixture.nativeDetachedOpen.getMockImplementation()!;
        fixture.nativeDetachedOpen.mockImplementation(async (request, context) => {
          operation!.operationOwnerUpdate!.update({ domainRef: { kind: 'projectCommand', purpose: 'setup', serverId: workspace.serverId,
            machineId, workspaceRefId: workspace.workspaceId, cwd: workspace.rootPath } });
          await operation!.operationReview!.waitForResume({ kind: 'pendingApproval', code: 'project_setup_consent_required',
            reviewedEffectDigest: 'setup', reviewedEffect: { commands: ['install'] } }, { review: async () => null });
          return await openAgent(request, context);
        });
        const { runId } = await fixture.start({ sessionId: null, intent: 'agent', requesterWorkAttributionV1: fixture.requesterWorkAttributionV1 });
        const read = () => bridge.getPublic(runId)!;
        await expect.poll(() => read().waitingFor).toBe('project_setup_answer');
        expect(bridge.listPublic()).toEqual([expect.objectContaining({ runId, waitingFor: 'project_setup_answer' })]);
        await bridge.projectSetupOperations.decideSetupReview!({ accountId, machineId }, runId, workspace, 'setup',
          { reviewedEffectDigest: 'setup', skipForInvocation: true });
        expect(read()).not.toHaveProperty('waitingFor');
        expect(read().status).toBe('running');
      } });
  });
});
