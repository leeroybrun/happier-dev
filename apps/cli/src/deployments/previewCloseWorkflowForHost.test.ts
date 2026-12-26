import { expect, it } from 'vitest';
import { createDeploymentEnvironmentDetailV1, createDeploymentTargetLinkHeaderV1, createDeploymentReceiptDetailV1 } from '@happier-dev/deployments/testing/v1';
import { WorkflowInvocationListResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { readPreviewCloseWorkflowForHost } from './previewCloseWorkflowForHost';
import { DeploymentOwnServerContentV1Schema } from '@happier-dev/deployments/contracts/v1';
import { DeploymentEnvironmentDeleteInputV1Schema, DeploymentTeardownInputV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentTeardownRequestInputV1Schema } from '@happier-dev/protocol/deployments/deploymentTeardownRequestV1';
import { evaluateWorkflowCondition, resolveWorkflowActionFieldBinding, type WorkflowValueResolutionRuntime } from '@/daemon/workflows/input';
import { createOwnServerTeardownForHost } from './targets/ownServer/teardown';
import { settleOwnServerTeardownVolumes } from './targets/ownServer/teardownVolumes';

it.each([false, true])('closes the main preview before removing its catalog companion and exact volume (main already removed: %s)', async alreadyRemoved => {
    const main = createDeploymentEnvironmentDetailV1();
    main.environment.id = 'main-preview';
    main.environment.purpose = 'preview';
    main.environment.runtimeTargetLinkId = 'main-runtime';
    if (alreadyRemoved) main.environment.deletedAtMs = 1;
    const companion = createDeploymentEnvironmentDetailV1();
    companion.environment.id = 'data-companion';
    companion.environment.purpose = 'standard';
    companion.environment.runtimeTargetLinkId = 'data-runtime';
    companion.content.previewCreationRunId = 'shared-creation-run';
    const index = { id: 'companion-provision', runId: 'shared-creation-run', sequence: '0', parentRecordId: null,
        memberOrdinal: '0', attempt: '0', contentRevision: '0', lifecycle: 'completed',
        createdAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-11-10T00:00:01.000Z' };
    const cleanup = { machines: ['machine-a'], volumes: [{ machineId: 'machine-a', name: 'companion_pg_data', disposition: 'delete', confirmation: 'companion_pg_data' }] };
    const page = WorkflowInvocationListResultV1Schema.parse({ invocations: [index], parentRevision: 1,
        invocationDetails: [{ index, parentRevision: 1, progress: { kind: 'happier.workflow-progress.v1', blockKind: 'action',
            invocationPath: { blockId: index.id, scope: [] }, attempt: '0', logicalInvocationRecordId: index.id,
            execution: { kind: 'action', actionId: 'deployments.deploy', actionRequestId: 'request', localInputId: 'local',
                input: { serverId: companion.environment.serverId, environmentId: companion.environment.id, targetLinkId: 'data-runtime', services: ['database'] },
                output: { ok: true, environmentId: companion.environment.id, revision: 2, deploymentId: 'data-receipt',
                    deploymentRevision: 1, state: 'succeeded', previewCleanup: cleanup } } } }] });
    const definition = await readPreviewCloseWorkflowForHost({ readEnvironments: async () => [main.environment],
        readCompanions: async environmentId => environmentId === main.environment.id ? [companion.environment] : [],
        readEnvironment: async id => id === companion.environment.id ? companion : main, readInvocations: async () => page });
    const actions = definition?.blocks.filter(block => block.kind === 'action');
    expect(actions).toMatchObject([
        ...(!alreadyRemoved ? [
            { actionId: 'deployments.teardown', input: { environmentId: { kind: 'literal', value: main.environment.id } } },
            { actionId: 'deployments.environments.delete', input: { environmentId: { kind: 'literal', value: main.environment.id } } },
        ] : []),
        { actionId: 'deployments.teardown', input: { environmentId: { kind: 'literal', value: companion.environment.id },
            volumes: { kind: 'literal', value: cleanup.volumes } } },
        { actionId: 'deployments.environments.delete', input: { environmentId: { kind: 'literal', value: companion.environment.id } } },
    ]);
    for (const action of actions ?? []) {
        if (action.actionId === 'deployments.teardown') expect(action.input).not.toHaveProperty('removeEnvironment');
    }
    expect(actions).toHaveLength(alreadyRemoved ? 2 : 4);
});

it.each(['reviewed', 'omitted', 'approval-pending', 'approval-completed', 'pre-effect-refusal', 'foreign', 'other-child', 'other-target'] as const)('closes native previews through existing exact-volume teardown: %s', async selection => {
    const child = createDeploymentEnvironmentDetailV1();
    child.environment.purpose = 'preview';
    child.environment.controllerMachineId = 'controller-machine';
    const link = child.targetLinks[0].targetLink;
    link.machines = ['machine-a'];
    link.members = [{ machineId: 'machine-a', installationId: 'installation-a', state: 'active' }];
    const selectedName = selection === 'foreign' ? 'template_pg_data' : 'preview_pg_data';
    child.content.previewCreationRunId = 'native-creation-run';
    const cleanup = { machines: ['machine-a'], volumes: [{ machineId: 'machine-a', name: selectedName, disposition: 'delete', confirmation: selectedName }] };
    const index = { id: 'native-provision', runId: 'native-creation-run', sequence: '0', parentRecordId: null,
        memberOrdinal: '0', attempt: '0', contentRevision: '0', lifecycle: selection === 'approval-pending' ? 'waiting_for_approval'
            : selection === 'pre-effect-refusal' ? 'failed' : 'completed',
        createdAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-11-10T00:00:01.000Z' };
    const page = WorkflowInvocationListResultV1Schema.parse({ invocations: [index], parentRevision: 1,
        invocationDetails: [{ index, parentRevision: 1, progress: { kind: 'happier.workflow-progress.v1', blockKind: 'action',
            invocationPath: { blockId: 'native-provision', scope: [] }, attempt: '0', logicalInvocationRecordId: index.id,
            // A reviewed result is deliberately different: cleanup must consume the immutable effect output.
            result: { previewCleanup: { ...cleanup, volumes: [{ machineId: 'machine-a', name: 'template_pg_data', disposition: 'delete', confirmation: 'template_pg_data' }] } },
            execution: { kind: 'action', actionId: 'deployments.deploy', actionRequestId: 'request', localInputId: 'local',
                input: { serverId: child.environment.serverId, environmentId: selection === 'other-child' ? 'another-child' : child.environment.id,
                    targetLinkId: selection === 'other-target' ? 'another-runtime' : link.id, services: ['postgres'] },
                ...(selection === 'omitted' ? {} : selection === 'approval-pending' || selection === 'approval-completed'
                    ? { output: { kind: 'approval_request_created', artifactId: 'deploy-approval', actionId: 'deployments.deploy' } }
                    : selection === 'pre-effect-refusal'
                    ? { output: { ok: false, errorCode: 'deployment_source_checkout_required', error: 'checkout required', effectAttempted: false } }
                    : { output: { ok: true, environmentId: child.environment.id,
                    revision: child.environment.revision, deploymentId: 'native-receipt', deploymentRevision: 1,
                    state: 'succeeded', previewCleanup: cleanup } }) } } }] });
    const definition = await readPreviewCloseWorkflowForHost({ readEnvironments: async () => [child.environment],
        readEnvironment: async () => child, readInvocations: async () => page });
    const block = definition?.blocks[0];
    if (block?.kind !== 'action') throw new Error('Expected runtime teardown');
    const request = DeploymentTeardownRequestInputV1Schema.parse(Object.fromEntries(await Promise.all(Object.entries(block.input)
        .map(async ([name, binding]) => [name, await resolveWorkflowActionFieldBinding(binding,
            { inputs: {}, resolveResult: async () => { throw new Error('Unexpected result reference'); },
                resolveWorkspace: async () => { throw new Error('Unexpected workspace reference'); } })]))));
    const retained = selection === 'omitted' || selection === 'approval-pending' || selection === 'approval-completed' || selection === 'pre-effect-refusal'
        || selection === 'other-child' || selection === 'other-target';
    expect(request.volumes).toEqual(retained ? undefined
        : [{ machineId: 'machine-a', name: selectedName, disposition: 'delete', confirmation: selectedName }]);
    expect(request.machines).toEqual(retained ? undefined : ['machine-a']);
    let candidate: ReturnType<typeof DeploymentOwnServerContentV1Schema.parse> | undefined;
    // Home records/Artifacts and the remote Machine transport are genuine IO boundaries.
    const teardown = createOwnServerTeardownForHost({ serverId: child.environment.serverId, machineId: 'controller-machine',
        credentials: { token: 'test-token', encryption: null }, serverHttpBaseUrl: 'https://unused-home.test',
        runtime: { async acquire() { throw new Error('Controller cannot acquire workload'); },
            async acquireTeardown() { throw new Error('Controller cannot acquire remote native target'); } },
        async readEnvironment() { return child; },
        async *readBuildHistory() { yield createDeploymentReceiptDetailV1(); },
        async *readHistoryHeaders() { yield createDeploymentReceiptDetailV1().deployment; },
        async readReceipt() { throw new Error('No receipt read required during preparation'); },
        async writeTransition() { throw new Error('No receipt transition during preparation'); },
        async findReceipt() { return null; },
        async createCandidate(_environment, content) {
            candidate = DeploymentOwnServerContentV1Schema.parse(content);
            return { contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 };
        },
        async sendChild() { return { ok: true, kind: 'preview', volumes: [
            { name: 'preview_pg_data', machineId: 'machine-a' }, { name: 'preview_logs', machineId: 'machine-a' },
        ] }; },
    });
    const prepared = await teardown.prepare({ input: request, context: {},
        readWorkflowInvocation: async () => { throw new Error('This teardown has no Workflow caller'); } });
    if (selection === 'foreign') {
        expect(prepared).toMatchObject({ ok: false, errorCode: 'deployment_conflict' });
        expect(candidate).toBeUndefined();
        return;
    }
    if (!('input' in prepared) || !candidate) throw new Error(`Expected teardown candidate: ${JSON.stringify(prepared)}`);
    expect(await teardown.admit(child, link.id, candidate, DeploymentTeardownInputV1Schema.parse(prepared.input), {})).toBeNull();
    const present = new Set(['preview_pg_data', 'preview_logs', 'template_pg_data']);
    // Docker commands are the native OS boundary; native selection/settlement remain real.
    expect(await settleOwnServerTeardownVolumes({ resources: candidate.teardown?.resources ?? [], run: async args => {
        if (args[0] === 'volume' && args[1] === 'ls') return { exitCode: 0, stdout: [...present].join('\n'), stderr: '' };
        if (args[0] === 'volume' && args[1] === 'rm') {
            for (const name of args.slice(2)) present.delete(name);
            return { exitCode: 0, stdout: '', stderr: '' };
        }
        throw new Error(`Unexpected native command ${args.join(' ')}`);
    } })).toBeNull();
    expect([...present]).toEqual(retained ? ['preview_pg_data', 'preview_logs', 'template_pg_data']
        : ['preview_logs', 'template_pg_data']);
});

it('closes a PR using its saved creation Run and exact native capture before removing its Environment', async () => {
    const child = createDeploymentEnvironmentDetailV1();
    child.environment.purpose = 'preview';
    child.content.previewCreationRunId = 'creation-run';
    const source = { pluginId: 'happier.deploy.supabase', localId: 'database' };
    const dataLink = createDeploymentTargetLinkHeaderV1({ id: 'child-data', environmentId: child.environment.id,
        role: 'data', source: { kind: 'plugin', contribution: source }, targetKind: 'supabase', machines: [], members: [] });
    child.targetLinks.push({ targetLink: dataLink, content: {} });
    const credentialRef = { service: { pluginId: source.pluginId, localId: 'supabase' }, accountId: 'connected-A' };
    const input = { v: 1, serverId: child.environment.serverId, environmentId: child.environment.id,
        expectedRevision: 1, targetLinkId: dataLink.id, expectedTargetLinkRevision: 1, credentialRef,
        credentialPrincipal: { kind: 'account', accountId: 'account-A',
            purpose: { consumer: { pluginId: source.pluginId, localId: 'projects-link' }, purpose: 'deploy-manage' },
            target: { kind: 'account', account: credentialRef } },
        providerIdentity: { providerAccountId: 'organization-A', providerResourceId: 'parent', providerEnvironment: 'parent' },
        providerEnvironment: { kind: 'native', selection: { branchId: 'parent' } }, name: 'pr-17', withData: false };
    const index = { id: 'branch-invocation', runId: 'creation-run', sequence: '0', parentRecordId: null,
        memberOrdinal: '0', attempt: '0', contentRevision: '0', lifecycle: 'completed',
        createdAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-11-10T00:00:01.000Z' };
    const page = WorkflowInvocationListResultV1Schema.parse({ invocations: [index], parentRevision: 1,
        invocationDetails: [{ index, parentRevision: 1, progress: { kind: 'happier.workflow-progress.v1', blockKind: 'action',
            invocationPath: { blockId: 'data', scope: [] }, attempt: '0', logicalInvocationRecordId: index.id,
            execution: { kind: 'action', actionId: `${source.pluginId}/actions/branches-create`, actionRequestId: 'request',
                localInputId: 'local', input, output: { kind: 'deployment_data_created', v: 1, source,
                    deleteAction: { pluginId: source.pluginId, localId: 'branches-delete' }, operands: {},
                    providerIdentity: { ...input.providerIdentity, providerEnvironment: 'child' },
                    providerEnvironment: { kind: 'native', selection: { branchId: 'child' } } } } } }] });
    const reads: string[] = [];
    const definition = await readPreviewCloseWorkflowForHost({ readEnvironments: async () => [child.environment],
        readEnvironment: async () => child,
        readInvocations: async ({ runId }) => { reads.push(runId); return page; } });
    expect(reads).toEqual(['creation-run']);
    expect(definition?.blocks).toMatchObject([
        { kind: 'action', actionId: 'deployments.teardown', input: {
            environmentId: { kind: 'literal', value: child.environment.id },
            targetLinkId: { kind: 'literal', value: dataLink.id },
            dataCreation: { kind: 'literal', value: { runId: 'creation-run', invocationId: index.id } },
        } },
        { kind: 'action', actionId: 'deployments.teardown', input: { environmentId: { kind: 'literal', value: child.environment.id } } },
        { kind: 'action', actionId: 'deployments.environments.delete', input: { environmentId: { kind: 'literal', value: child.environment.id } } },
    ]);
    for (const block of definition?.blocks ?? []) {
        if (block.kind === 'action' && block.actionId === 'deployments.teardown') expect(block.input).not.toHaveProperty('removeEnvironment');
    }
});

it('reads preview companions and candidate environments concurrently while preserving block order', async () => {
    const p1 = createDeploymentEnvironmentDetailV1();
    p1.environment.id = 'preview-1';
    p1.environment.purpose = 'preview';
    const p2 = createDeploymentEnvironmentDetailV1();
    p2.environment.id = 'preview-2';
    p2.environment.purpose = 'preview';
    let inFlight = 0;
    let maxInFlight = 0;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });
    const definition = await readPreviewCloseWorkflowForHost({
        readEnvironments: async () => [p1.environment, p2.environment],
        readCompanions: async () => [],
        readEnvironment: async id => {
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            if (inFlight >= 2) releaseFirst();
            if (id === 'preview-1') {
                await Promise.race([firstGate, new Promise(resolve => setTimeout(resolve, 25))]);
            }
            inFlight -= 1;
            return id === 'preview-1' ? p1 : p2;
        },
        readInvocations: async () => WorkflowInvocationListResultV1Schema.parse({ invocations: [], parentRevision: 1, invocationDetails: [] }),
    });
    expect(maxInFlight).toBe(2);
    expect(definition?.blocks.map(block => block.kind === 'action' ? [block.actionId, block.input.environmentId] : null)).toEqual([
        ['deployments.teardown', { kind: 'literal', value: 'preview-1' }],
        ['deployments.environments.delete', { kind: 'literal', value: 'preview-1' }],
        ['deployments.teardown', { kind: 'literal', value: 'preview-2' }],
        ['deployments.environments.delete', { kind: 'literal', value: 'preview-2' }],
    ]);
});

it.each(['runtime-only', 'data-only', 'data-and-runtime'] as const)('gates separate Environment delete on proved teardown success without removeEnvironment (%s)', async shape => {
    const child = createDeploymentEnvironmentDetailV1();
    child.environment.id = `preview-${shape}`;
    child.environment.purpose = 'preview';
    child.environment.revision = 4;
    if (shape === 'data-only') child.environment.runtimeTargetLinkId = undefined;
    const hasData = shape !== 'runtime-only';
    const hasRuntime = shape !== 'data-only';
    const source = { pluginId: 'happier.deploy.supabase', localId: 'database' };
    const dataLink = createDeploymentTargetLinkHeaderV1({ id: 'child-data', environmentId: child.environment.id,
        role: 'data', source: { kind: 'plugin', contribution: source }, targetKind: 'supabase', machines: [], members: [] });
    let page = WorkflowInvocationListResultV1Schema.parse({ invocations: [], parentRevision: 1, invocationDetails: [] });
    if (hasData) {
        child.content.previewCreationRunId = 'creation-run';
        child.targetLinks.push({ targetLink: dataLink, content: {} });
        const credentialRef = { service: { pluginId: source.pluginId, localId: 'supabase' }, accountId: 'connected-A' };
        const input = { v: 1, serverId: child.environment.serverId, environmentId: child.environment.id,
            expectedRevision: 1, targetLinkId: dataLink.id, expectedTargetLinkRevision: 1, credentialRef,
            credentialPrincipal: { kind: 'account', accountId: 'account-A',
                purpose: { consumer: { pluginId: source.pluginId, localId: 'projects-link' }, purpose: 'deploy-manage' },
                target: { kind: 'account', account: credentialRef } },
            providerIdentity: { providerAccountId: 'organization-A', providerResourceId: 'parent', providerEnvironment: 'parent' },
            providerEnvironment: { kind: 'native', selection: { branchId: 'parent' } }, name: 'pr-17', withData: false };
        const index = { id: 'branch-invocation', runId: 'creation-run', sequence: '0', parentRecordId: null,
            memberOrdinal: '0', attempt: '0', contentRevision: '0', lifecycle: 'completed',
            createdAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-11-10T00:00:01.000Z' };
        page = WorkflowInvocationListResultV1Schema.parse({ invocations: [index], parentRevision: 1,
            invocationDetails: [{ index, parentRevision: 1, progress: { kind: 'happier.workflow-progress.v1', blockKind: 'action',
                invocationPath: { blockId: 'data', scope: [] }, attempt: '0', logicalInvocationRecordId: index.id,
                execution: { kind: 'action', actionId: `${source.pluginId}/actions/branches-create`, actionRequestId: 'request',
                    localInputId: 'local', input, output: { kind: 'deployment_data_created', v: 1, source,
                        deleteAction: { pluginId: source.pluginId, localId: 'branches-delete' }, operands: {},
                        providerIdentity: { ...input.providerIdentity, providerEnvironment: 'child' },
                        providerEnvironment: { kind: 'native', selection: { branchId: 'child' } } } } } }] });
    }
    const definition = await readPreviewCloseWorkflowForHost({
        readEnvironments: async () => [child.environment],
        readEnvironment: async () => child,
        readInvocations: async () => page,
    });
    const actions = definition?.blocks.filter(block => block.kind === 'action') ?? [];
    const expectedTeardownCount = (hasData ? 1 : 0) + (hasRuntime ? 1 : 0);
    expect(actions).toHaveLength(expectedTeardownCount + 1);
    const teardowns = actions.slice(0, expectedTeardownCount);
    const deleteAction = actions.at(-1)!;
    for (const teardown of teardowns) {
        expect(teardown.actionId).toBe('deployments.teardown');
        expect(teardown.input).not.toHaveProperty('removeEnvironment');
    }
    expect(deleteAction.actionId).toBe('deployments.environments.delete');
    expect(deleteAction.onlyWhen).toBeDefined();

    const makeRuntime = (results: Record<string, { revision: number; state?: string; deploymentId?: string;
        nothingDeployed?: true; environmentRemoved?: true }>): WorkflowValueResolutionRuntime => ({
        inputs: {},
        resolveResult: async producer => {
            const entry = results[producer.blockId];
            if (!entry) throw new Error(`Unexpected producer ${producer.blockId}`);
            return entry;
        },
        resolveWorkspace: async () => { throw new Error('Unexpected workspace reference'); },
    });

    const succeededResults = Object.fromEntries(teardowns.map((block, index) => [block.id, {
        state: 'succeeded', revision: 5 + index, deploymentId: `teardown-receipt-${index}`,
    }]));
    await expect(evaluateWorkflowCondition(deleteAction.onlyWhen!, makeRuntime(succeededResults))).resolves.toBe(true);
    const resolvedDelete = DeploymentEnvironmentDeleteInputV1Schema.parse(Object.fromEntries(await Promise.all(
        Object.entries(deleteAction.input).map(async ([name, binding]) => [name, await resolveWorkflowActionFieldBinding(binding, makeRuntime(succeededResults))]),
    )));
    expect(resolvedDelete).toMatchObject({
        serverId: child.environment.serverId,
        environmentId: child.environment.id,
        expectedRevision: 5 + teardowns.length - 1,
        teardownDeploymentIds: teardowns.map((_, index) => `teardown-receipt-${index}`),
    });

    for (const badState of ['failed', 'outcome_unknown', 'cancelled'] as const) {
        for (const failedBlock of teardowns) {
            const badResults = { ...succeededResults, [failedBlock.id]: { ...succeededResults[failedBlock.id]!, state: badState } };
            await expect(evaluateWorkflowCondition(deleteAction.onlyWhen!, makeRuntime(badResults))).resolves.toBe(false);
        }
    }
    if (shape === 'runtime-only') {
        await expect(evaluateWorkflowCondition(deleteAction.onlyWhen!, makeRuntime({
            [teardowns[0]!.id]: { revision: 5, nothingDeployed: true, environmentRemoved: true },
        }))).resolves.toBe(false);
    }
});

it('deletes an empty preview directly with header revision and valid requestKey', async () => {
    const empty = createDeploymentEnvironmentDetailV1();
    empty.environment.id = 'preview-empty';
    empty.environment.purpose = 'preview';
    empty.environment.revision = 7;
    empty.environment.runtimeTargetLinkId = undefined;
    const definition = await readPreviewCloseWorkflowForHost({
        readEnvironments: async () => [empty.environment],
        readEnvironment: async () => empty,
        readInvocations: async () => WorkflowInvocationListResultV1Schema.parse({ invocations: [], parentRevision: 1, invocationDetails: [] }),
    });
    const actions = definition?.blocks.filter(block => block.kind === 'action') ?? [];
    expect(actions).toHaveLength(1);
    const deleteAction = actions[0]!;
    expect(deleteAction.actionId).toBe('deployments.environments.delete');
    expect(deleteAction.onlyWhen).toBeUndefined();
    const resolvedDelete = DeploymentEnvironmentDeleteInputV1Schema.parse(Object.fromEntries(await Promise.all(
        Object.entries(deleteAction.input).map(async ([name, binding]) => [name, await resolveWorkflowActionFieldBinding(binding, {
            inputs: {},
            resolveResult: async () => { throw new Error('Unexpected result reference'); },
            resolveWorkspace: async () => { throw new Error('Unexpected workspace reference'); },
        })]),
    )));
    expect(resolvedDelete).toMatchObject({
        serverId: empty.environment.serverId,
        environmentId: empty.environment.id,
        expectedRevision: 7,
    });
    expect(resolvedDelete.teardownDeploymentIds).toBeUndefined();
});

it('shares one paginated creation-run invocation traversal across a preview and its native data companion', async () => {
    const app = createDeploymentEnvironmentDetailV1();
    app.environment.id = 'preview-app';
    app.environment.purpose = 'preview';
    app.environment.revision = 3;
    app.content.previewCreationRunId = 'shared-creation-run';

    const companion = createDeploymentEnvironmentDetailV1();
    companion.environment.id = 'preview-db-companion';
    companion.environment.purpose = 'preview';
    companion.environment.revision = 2;
    companion.environment.runtimeTargetLinkId = undefined;
    companion.content.previewCreationRunId = 'shared-creation-run';

    const source = { pluginId: 'happier.deploy.supabase', localId: 'database' };
    const dataLink = createDeploymentTargetLinkHeaderV1({
        id: 'companion-data-link',
        environmentId: companion.environment.id,
        role: 'data',
        source: { kind: 'plugin', contribution: source },
        targetKind: 'supabase',
        machines: [],
        members: [],
    });
    companion.targetLinks = [{ targetLink: dataLink, content: {} }];

    const deployIndex = {
        id: 'deploy-invocation',
        runId: 'shared-creation-run',
        sequence: '0',
        parentRecordId: null,
        memberOrdinal: '0',
        attempt: '0',
        contentRevision: '0',
        lifecycle: 'completed' as const,
        createdAt: '2026-11-10T00:00:00.000Z',
        updatedAt: '2026-11-10T00:00:01.000Z',
    };
    const dataIndex = {
        id: 'data-invocation',
        runId: 'shared-creation-run',
        sequence: '1',
        parentRecordId: null,
        memberOrdinal: '0',
        attempt: '0',
        contentRevision: '0',
        lifecycle: 'completed' as const,
        createdAt: '2026-11-10T00:00:01.000Z',
        updatedAt: '2026-11-10T00:00:02.000Z',
    };
    const credentialRef = { service: { pluginId: source.pluginId, localId: 'supabase' }, accountId: 'connected-A' };
    const dataInput = {
        v: 1,
        serverId: companion.environment.serverId,
        environmentId: companion.environment.id,
        expectedRevision: 1,
        targetLinkId: dataLink.id,
        expectedTargetLinkRevision: 1,
        credentialRef,
        credentialPrincipal: {
            kind: 'account',
            accountId: 'account-A',
            purpose: { consumer: { pluginId: source.pluginId, localId: 'projects-link' }, purpose: 'deploy-manage' },
            target: { kind: 'account', account: credentialRef },
        },
        providerIdentity: { providerAccountId: 'organization-A', providerResourceId: 'parent', providerEnvironment: 'parent' },
        providerEnvironment: { kind: 'native', selection: { branchId: 'parent' } },
        name: 'pr-17',
        withData: false,
    };

    const page1 = WorkflowInvocationListResultV1Schema.parse({
        invocations: [deployIndex],
        parentRevision: 1,
        nextCursor: 'page-2',
        invocationDetails: [{
            index: deployIndex,
            parentRevision: 1,
            progress: {
                kind: 'happier.workflow-progress.v1',
                blockKind: 'action',
                invocationPath: { blockId: 'deploy', scope: [] },
                attempt: '0',
                logicalInvocationRecordId: deployIndex.id,
                execution: {
                    kind: 'action',
                    actionId: 'deployments.deploy',
                    actionRequestId: 'deploy-req',
                    localInputId: 'deploy-local',
                    input: {
                        serverId: app.environment.serverId,
                        environmentId: app.environment.id,
                        targetLinkId: app.environment.runtimeTargetLinkId,
                        requestKey: 'deploy-req-key',
                    },
                    output: {
                        ok: true,
                        environmentId: app.environment.id,
                        revision: 3,
                        deploymentId: 'dep-1',
                        deploymentRevision: 2,
                        state: 'succeeded',
                        previewCleanup: {
                            volumes: [{ machineId: 'machine-a', name: 'preview_app_vol', disposition: 'delete', confirmation: 'preview_app_vol' }],
                            machines: ['machine-a'],
                        },
                    },
                },
            },
        }],
    });
    const page2 = WorkflowInvocationListResultV1Schema.parse({
        invocations: [dataIndex],
        parentRevision: 1,
        invocationDetails: [{
            index: dataIndex,
            parentRevision: 1,
            progress: {
                kind: 'happier.workflow-progress.v1',
                blockKind: 'action',
                invocationPath: { blockId: 'data', scope: [] },
                attempt: '0',
                logicalInvocationRecordId: dataIndex.id,
                execution: {
                    kind: 'action',
                    actionId: `${source.pluginId}/actions/branches-create`,
                    actionRequestId: 'data-req',
                    localInputId: 'data-local',
                    input: dataInput,
                    output: {
                        kind: 'deployment_data_created',
                        v: 1,
                        source,
                        deleteAction: { pluginId: source.pluginId, localId: 'branches-delete' },
                        operands: {},
                        providerIdentity: { ...dataInput.providerIdentity, providerEnvironment: 'child' },
                        providerEnvironment: { kind: 'native', selection: { branchId: 'child' } },
                    },
                },
            },
        }],
    });

    const invocationRequests: Array<{ runId: string; cursor?: string }> = [];
    const definition = await readPreviewCloseWorkflowForHost({
        readEnvironments: async () => [app.environment],
        readCompanions: async envId => (envId === app.environment.id ? [companion.environment] : []),
        readEnvironment: async id => (id === app.environment.id ? app : companion),
        readInvocations: async req => {
            invocationRequests.push(req);
            return req.cursor === 'page-2' ? page2 : page1;
        },
    });

    // 2 pages walked once for shared-creation-run (instead of 2 pages x 2 candidates = 4 calls).
    expect(invocationRequests).toEqual([
        { runId: 'shared-creation-run' },
        { runId: 'shared-creation-run', cursor: 'page-2' },
    ]);
    const actions = definition?.blocks.filter(block => block.kind === 'action') ?? [];
    expect(actions.map(block => [block.actionId, block.input.environmentId])).toEqual([
        ['deployments.teardown', { kind: 'literal', value: app.environment.id }],
        ['deployments.environments.delete', { kind: 'literal', value: app.environment.id }],
        ['deployments.teardown', { kind: 'literal', value: companion.environment.id }],
        ['deployments.environments.delete', { kind: 'literal', value: companion.environment.id }],
    ]);
    // Both targets preserved their exact proofs from pages 1 and 2.
    expect(actions[0]!.input.volumes).toEqual({
        kind: 'literal',
        value: [{ machineId: 'machine-a', name: 'preview_app_vol', disposition: 'delete', confirmation: 'preview_app_vol' }],
    });
    expect(actions[2]!.input.dataCreation).toEqual({
        kind: 'literal',
        value: { runId: 'shared-creation-run', invocationId: 'data-invocation' },
    });
});
