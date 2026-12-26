import { expect, it } from 'vitest';
import { createDeploymentEnvironmentDetailV1, createDeploymentReceiptDetailV1 } from '@happier-dev/deployments/testing/v1';
import { DeploymentOwnServerContentV1Schema, type DeploymentOwnServerContentV1 } from '@happier-dev/deployments/contracts/v1';
import { createOwnServerTeardownForHost } from './teardown';

it.each([undefined, ['machine-b']])('prepares exactly the selected fleet members, retaining installation custody (%j)', async machines => {
    const environment = createDeploymentEnvironmentDetailV1();
    const link = environment.targetLinks[0].targetLink;
    link.members = [
        { machineId: 'machine-a', installationId: 'installation-a', state: 'active' },
        { machineId: 'machine-b', installationId: 'installation-b', state: 'active' },
    ];
    link.machines = link.members.map(member => member.machineId);
    const prior = createDeploymentReceiptDetailV1();
    let candidate: DeploymentOwnServerContentV1 | undefined;
    // Home records and Artifact publication are IO boundaries. Preparation and
    // admission run through their real owners; no native effect is authorized.
    const teardown = createOwnServerTeardownForHost({ serverId: 'home', machineId: 'machine-a',
        credentials: { token: 'test-token', encryption: null }, serverHttpBaseUrl: 'https://unused-home.test',
        runtime: { async acquire() { throw new Error('No deployment is admitted'); },
            async acquireTeardown() { throw new Error('Preparation must not remove workloads'); } },
        async readEnvironment() { return environment; },
        async *readBuildHistory() { yield prior; },
        async *readHistoryHeaders() { yield prior.deployment; },
        async readReceipt() { throw new Error('No teardown receipt exists yet'); },
        async writeTransition() { throw new Error('Preparation cannot settle a receipt'); },
        async findReceipt() { return null; },
        async createCandidate(_environment, content) {
            candidate = DeploymentOwnServerContentV1Schema.parse(content);
            return { contentArtifactId: 'fleet-teardown-content', contentHeaderVersion: 1, contentBodyVersion: 1 };
        },
    });
    const prepared = await teardown.prepare({ readWorkflowInvocation: async () => { throw new Error('This teardown must not read a Workflow invocation'); }, input: { serverId: 'home', environmentId: environment.environment.id,
        targetLinkId: link.id, reason: 'manual', requestKey: 'fleet-teardown', ...(machines ? { machines } : {}) }, context: {} });
    expect(prepared, JSON.stringify(prepared)).toHaveProperty('input');
    if (!('input' in prepared) || 'nothingDeployed' in prepared.input || !candidate) throw new Error('Expected admitted fleet review');
    const selected = link.members.filter(member => !machines || machines.includes(member.machineId));
    expect(candidate.teardown?.machines).toEqual(selected.map(({ machineId, installationId }) => ({ machineId, installationId })));
    expect(candidate.teardown?.resources).toEqual(selected.map(({ machineId }) => ({ id: environment.environment.id,
        kind: 'workload', machineId, ownership: 'owned', disposition: 'remove' })));
    const duplicate = structuredClone(candidate);
    duplicate.teardown!.resources.push({ ...duplicate.teardown!.resources[0] });
    expect(DeploymentOwnServerContentV1Schema.safeParse(duplicate).success).toBe(false);
    expect(await teardown.admit(environment, link.id, candidate, prepared.input, {})).toBeNull();
    const missingMember = structuredClone(candidate);
    missingMember.teardown!.resources.pop();
    expect(await teardown.admit(environment, link.id, missingMember, prepared.input, {})).toMatchObject({ ok: false });
});

it('prepares a different disposition for each Machine with the same volume name', async () => {
    const environment = createDeploymentEnvironmentDetailV1();
    const link = environment.targetLinks[0].targetLink;
    link.activeDeploymentId = 'deploy-1';
    link.members = [
        { machineId: 'machine-a', installationId: 'installation-a', state: 'active' },
        { machineId: 'machine-b', installationId: 'installation-b', state: 'active' },
        { machineId: 'machine-c', installationId: 'installation-c', state: 'active' },
    ];
    link.machines = link.members.map(member => member.machineId);
    const prior = createDeploymentReceiptDetailV1();
    prior.deployment = { ...prior.deployment, id: 'deploy-1', targetLinkId: link.id };
    let historyReads = 0;
    let inFlight = 0;
    let maxInFlight = 0;
    let candidate: DeploymentOwnServerContentV1 | undefined;
    const teardown = createOwnServerTeardownForHost({ serverId: 'home', machineId: 'machine-a',
        credentials: { token: 'test-token', encryption: null }, serverHttpBaseUrl: 'https://unused-home.test',
        runtime: {
            async acquire() { throw new Error('No deployment is admitted'); },
            async acquireTeardown() { throw new Error('Preparation must not remove workloads'); },
            async acquireTeardownReview() {
                return {
                    deploymentRoot: '/tmp',
                    exec: { systemTools: { resolve: async () => ({ executable: 'docker' }) } },
                    nativeIo: { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) },
                    async assertCurrent() {},
                    async release() {},
                } as never;
            },
        },
        async readEnvironment() { return environment; },
        async *readBuildHistory() { historyReads += 1; yield prior; },
        async *readHistoryHeaders() { yield prior.deployment; },
        async readReceipt() { return prior; },
        async writeTransition() { throw new Error('Preparation cannot settle a receipt'); },
        async findReceipt() { return null; },
        async sendChild(job) {
            if (job.kind !== 'prepare') throw new Error(`Unexpected child kind: ${job.kind}`);
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            await new Promise<void>(resolve => setTimeout(resolve, 25));
            inFlight -= 1;
            return {
                ok: true,
                kind: 'preview',
                volumes: [{ name: 'fleet-data', machineId: job.machineId }],
            };
        },
        async createCandidate(_environment, content) {
            candidate = DeploymentOwnServerContentV1Schema.parse(content);
            return { contentArtifactId: 'fleet-teardown-content', contentHeaderVersion: 1, contentBodyVersion: 1 };
        },
    });
    const prepared = await teardown.prepare({
        readWorkflowInvocation: async () => { throw new Error('No workflow'); },
        input: {
            serverId: 'home', environmentId: environment.environment.id,
            targetLinkId: link.id, reason: 'manual', requestKey: 'fleet-volumes',
            machines: ['machine-b', 'machine-c'],
            volumes: [
                { name: 'fleet-data', machineId: 'machine-b', disposition: 'keep' },
                { name: 'fleet-data', machineId: 'machine-c', disposition: 'delete', confirmation: 'fleet-data' },
            ],
        },
        context: {},
    });
    expect(prepared, JSON.stringify(prepared)).toHaveProperty('input');
    expect(historyReads).toBe(1);
    expect(maxInFlight).toBe(2);
    expect(candidate?.teardown?.resources.filter(r => r.kind === 'data')).toEqual([
        { id: 'fleet-data', kind: 'data', machineId: 'machine-b', ownership: 'owned', disposition: 'retain' },
        { id: 'fleet-data', kind: 'data', machineId: 'machine-c', ownership: 'owned', disposition: 'remove' },
    ]);
    if (!('input' in prepared) || 'nothingDeployed' in prepared.input || !candidate) throw new Error('Expected native teardown receipt');
    expect(await teardown.admit(environment, link.id, candidate, prepared.input, {})).toBeNull();
});
