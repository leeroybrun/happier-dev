import { afterAll, describe, expect, it, vi } from 'vitest';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { EXTERNAL_ACTION_RESOLVED_TARGET_HEADER } from '@happier-dev/protocol/actions/externalActionApi';
import { decodeExternalActionResolvedTargetV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { ProjectDefinitionInspectOutputSchema } from '@happier-dev/protocol/actions/projectDefinitionActionFamily';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createProjectAccountRowCipherV1 } from '@happier-dev/protocol/projects/projectAccountRowCipherV1';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { computeWorkspaceSyncPolicyDigest, type WorkspaceSyncRelationshipV1 } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { ProjectServiceRelocateInputV1Schema } from '@happier-dev/protocol/workspaces/projectServiceRelocationV1';
import { WORKSPACE_EXECUTION_CONFIG_ROUTE_V1 } from '@happier-dev/protocol/workspaces/workspaceExecutionConfigRowV1';

import { createEncryptionFromAuthCredentials } from '@/auth/encryption/createEncryptionFromAuthCredentials';
import { createEmptyAccountBootstrapHttpResponse } from '@/dev/testkit/fixtures/accountBootstrapHttpBoundary';
import { createAccountEncryptionCurrentnessFixtureForCredentials } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createExternalActionAccountHttpBoundary, type ExternalActionAccountHttpBoundary } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { installRealActionExecutorModuleLoader } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { createAccountTokenForTests } from '@/dev/testkit/harness/homeGovernanceHarness';
import { createMachineReadBatchResponseFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { encodeBase64 } from '@/encryption/base64';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';

// Only the Home and both computers are replaced: the App signs, seals and orders every request itself.
const machineRpc = vi.hoisted(() => vi.fn());
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', async () =>
    (await import('@/dev/testkit/mocks/serverScopedRpc')).createServerScopedMachineRpcBoundaryMock(machineRpc));
await loadSyncSingletonForTests();
const restoreExecutorModuleLoader = await installRealActionExecutorModuleLoader();
afterAll(restoreExecutorModuleLoader);
const { createDefaultActionExecutor } = await import('./defaultActionExecutor');
const { sync } = await import('@/sync/sync');

const serverUrl = 'https://move-from-device.example.test';
const serverIdentityId = 'srv_move_from_device';
const accountId = 'guest';
const FROM = 'bens-laptop';
const TO = 'bens-server';
const secret = new Uint8Array(32).fill(31);
const setupReview = { reviewedEffect: { runs: 'nothing' }, reviewedEffectDigest: 'setup-1' };
const selection = { kind: 'manifest' as const, name: 'web' };

type Fault = 'copy_conflict' | 'stop_refused' | 'start_refused' | 'start_failed' | 'left_the_page' | undefined;

async function moveWeb(fault?: Fault, setupChoice?: 'accept' | 'decline') {
    const credentials = { token: createAccountTokenForTests(accountId, { currentAccount: true }), secret: encodeBase64(secret, 'base64url') };
    const encryption = await createEncryptionFromAuthCredentials(credentials);
    const projects = createProjectAccountRowCipherV1({ mode: 'e2ee', randomBytes: getRandomBytes,
        material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secret) },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }) });
    const [from, to] = [FROM, TO].map(machineId => ({ id: `folder-${machineId}`, serverId: serverIdentityId, machineId, rootPath: `/${machineId}/shop`, createdAtMs: 1 })) as [Ref, Ref];
    const policy = { v: 1 as const, selection: 'all_files' as const, extraIgnorePatterns: [], extraIncludePatterns: [] };
    const link: WorkspaceSyncRelationshipV1 = { v: 1, relationshipId: 'link-1', controllerMachineId: FROM, alphaWorkspaceRefId: from.id, betaWorkspaceRefId: to.id,
        mode: 'keep_synced', enabled: true, contentPolicy: { ...policy, policyDigest: computeWorkspaceSyncPolicyDigest(policy) }, createdAtMs: 1, updatedAtMs: 1,
        provenance: { kind: 'worker_clean_copy', sourceWorkspaceRefId: from.id, targetWorkspaceRefId: to.id } };
    const service = (ref: Ref, managedServiceId: string) => ({ kind: 'managed_service' as const, managedServiceId, machineId: ref.machineId,
        workspaceId: ref.id, cwd: ref.rootPath, declaration: { workspaceRefId: ref.id, selection } });
    const steps: string[] = [];
    const readable = new Map<string, unknown>();
    const page = new AbortController();
    const endpoint = { connected: true, scanned: true, scanProblemCount: 0, transitionProblemCount: 0 };
    const startResult = () => {
        if (fault === 'start_refused') return { status: 'denied', reasonCode: 'launcher_start_denied' };
        if (fault === 'start_failed') return {
            status: 'failed',
            reasonCode: 'plugin_managed_service_establishment_failed',
            establishmentFailure: { cause: 'process_exited', exitCode: 3, lastStderrLine: 'destination exited' },
        };
        return { status: 'succeeded', currentTarget: service(to, 'web-2') };
    };
    const answers: Readonly<Partial<Record<ActionId, (input: Record<string, unknown>, machineId: string) => unknown>>> = {
        'workspace.sync.relationship.flush': () => ({ v: 1, relationshipId: link.relationshipId, status: { relationshipId: link.relationshipId,
            controllerMachineId: FROM, state: fault === 'copy_conflict' ? 'conflicted' : 'watching', alphaPath: from.rootPath, betaPath: to.rootPath,
            mode: 'keep_synced', endpointStates: { alpha: endpoint, beta: endpoint }, conflictCount: fault === 'copy_conflict' ? 1 : 0, lastCycleObservedAtMs: 1 } }),
        'projects.inspect': (_input, machineId) => ProjectDefinitionInspectOutputSchema.parse({ definition: { basis: { kind: 'absent' }, document: null }, importCandidates: [], setupReview,
            detection: { entries: [], toolchains: [], devcontainers: [], coverage: 'complete', diagnostics: [] },
            setupReadiness: { kind: setupChoice ? 'unprepared' : 'notRequired', reviewedEffectDigest: setupReview.reviewedEffectDigest },
            setupConsent: setupChoice && machineId === TO
                ? { kind: 'required', code: 'project_setup_consent_required' } : { kind: 'admitted' } }),
        'localServices.actions.stopManaged': input => {
            if (fault === 'left_the_page') page.abort();
            return { v: 1, requestId: input.requestId, action: 'stop_managed', status: fault === 'stop_refused' ? 'failed' : 'succeeded',
                ...(fault === 'stop_refused' ? { reasonCode: 'termination_incomplete' } : {}) };
        },
        'localServices.launcher.start': input => ({ protocolVersion: 1, machineId: TO, targetId: input.targetId, snapshot: { v: 1, machineId: TO, updatedAt: 2, targets: [] },
            ...startResult() }),
    };
    machineRpc.mockImplementation(async (request: { method: string; machineId: string }) => {
        if (request.method !== RPC_METHODS.DAEMON_LOCAL_SERVICES_LAUNCHER_SNAPSHOT) throw new Error(`Unexpected ${request.method} at ${request.machineId}`);
        return { protocolVersion: 1, snapshot: { v: 1, machineId: FROM, updatedAt: 1, targets: [{ id: 'web', source: 'managed_service',
            sourceClass: { kind: 'managed_service', managedServiceId: 'web-1' }, machineId: FROM, workspaceId: from.id, cwd: from.rootPath,
            declaration: { workspaceRefId: from.id, selection }, execution: 'portable', serviceState: 'healthy', title: 'web', state: 'available',
            confidence: 'high', actions: ['manage'] }] } };
    });
    const computers: ExternalActionAccountHttpBoundary[] = [];
    for (const machineId of [FROM, TO]) for (const actionId of Object.keys(answers) as ActionId[]) {
        computers.push(await createExternalActionAccountHttpBoundary({ serverUrl, serverIdentityId, accountId, machineId, actionId, tokenEpoch: 0, encryption,
            custodian: { accountId: 'ben', displayName: 'Ben' }, sharedMachineRole: 'manage', accessClass: 'full', sessionStart: 'scoped',
            requesterInvocation: 'optional', execute: (input, { invocation }) => {
                steps.push(`${actionId} @ ${machineId}`);
                readable.set(`${actionId} @ ${machineId}`, invocation?.requesterPolicy?.projectRows);
                return answers[actionId]!(input as Record<string, unknown>, machineId);
            } }));
    }
    const rows = () => [...[from, to].map(value => ({ key: { kind: 'workspace-ref' as const, serverId: serverIdentityId, id: value.id }, value })),
        { key: { kind: 'relationship-graph' as const }, value: { relationships: [link] } }];
    const unexpected: string[] = [];
    const saved = new Map<string, unknown>();
    const readSettingsRequest = (init?: RequestInit) => JSON.parse(String(init?.body)) as { address: { refId: string }; content?: unknown };
    const connection = await restoreServerAccountForTest({ serverUrl, serverIdentityId, accountId, credentials,
        request: createSessionReadBatchFetchBoundary(async (input, init) => {
            const url = new URL(String(input));
            const machineRow = (id: string) => computers.find(computer => computer.machine.id === id)?.projectMachineRow(init) ?? null;
            if (url.pathname === '/v2/account/settings') return Response.json({ content: null, version: 0 });
            if (url.pathname === '/v1/account/encryption') return Response.json({ mode: 'e2ee', updatedAt: 1 });
            if (url.pathname === '/v1/account/encryption/currentness') return Response.json(createAccountEncryptionCurrentnessFixtureForCredentials(credentials));
            if (url.pathname === '/v1/machines') return Response.json([FROM, TO].map(machineRow));
            if (url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) return Response.json({ status: 'listed', coverage: 'complete',
                rows: rows().map(row => ({ key: row.key, revision: 0, content: projects.seal(row as Parameters<typeof projects.seal>[0]) })) });
            if (url.pathname === `${WORKSPACE_EXECUTION_CONFIG_ROUTE_V1}/read`) {
                const content = saved.get(readSettingsRequest(init).address.refId);
                return Response.json(content ? { status: 'present', revision: 1, content } : { status: 'absent' });
            }
            if (url.pathname === `${WORKSPACE_EXECUTION_CONFIG_ROUTE_V1}/mutate`) {
                const { address, content } = readSettingsRequest(init);
                saved.set(address.refId, content);
                steps.push('place saved');
                return Response.json({ status: 'updated', revision: 1, cursor: 1 });
            }
            if (url.pathname === '/v1/machines/read-batch') return createMachineReadBatchResponseFixture(init?.body, machineRow);
            for (const computer of computers) {
                const target = readTargetMachineId(init);
                if (target && target !== computer.machine.id) continue;
                const answer = await computer.handle(url, init);
                if (answer) return answer;
            }
            if (!url.pathname.startsWith('/v1/account')) unexpected.push(`${init?.method ?? 'GET'} ${url.pathname}`);
            return createEmptyAccountBootstrapHttpResponse(url.pathname, init);
        }) });
    try {
        const scope = captureActiveServerAccountScopeLifetime()!.scope;
        await sync.refreshMachines();
        const workspace = { serverId: scope.serverId, refId: from.id };
        const destination = { kind: 'workers' as const, destination: { kind: 'machine' as const, machineId: TO } };
        const move = ProjectServiceRelocateInputV1Schema.parse({ workspace, serviceName: 'web', sourceMachineId: FROM, requestId: 'move-web',
            currentTarget: service(from, 'web-1'), destination, selectedTarget: { machineId: TO }, setupReview,
            desiredPlacement: { workspace, serviceName: 'web', expectedRevision: 'absent', expected: { kind: 'absent' }, value: { runsOn: destination, unavailable: 'fail' } } });
        const result = await createDefaultActionExecutor({
            reviewProjectServiceMoveSetup: async ({ workspace }) => {
                steps.push(`review @ ${workspace.machineId}`);
                return setupChoice === 'accept';
            },
        }).executeConfirmed('projects.service.relocate', move,
            { surface: 'ui', authority: 'present_user', serverId: scope.serverId, signal: page.signal });
        return { result, steps, readable, unexpected, from, to, link };
    } finally {
        await connection.dispose();
    }
}
type Ref = Readonly<{ id: string; serverId: string; machineId: string; rootPath: string; createdAtMs: number }>;

/** The computer a request names: in its signed target, or in its own body before it has one. */
function readTargetMachineId(init?: RequestInit): string | undefined {
    const signed = new Headers(init?.headers).get(EXTERNAL_ACTION_RESOLVED_TARGET_HEADER);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as { envelope?: { target?: unknown }; target?: unknown } : undefined;
    const target = signed ? decodeExternalActionResolvedTargetV1(signed) : body?.envelope?.target ?? body?.target;
    return target !== null && typeof target === 'object' && 'machineId' in target && typeof target.machineId === 'string' ? target.machineId : undefined;
}

describe("an encrypted person moves a service between somebody else's computers", () => {
    it('reviews setup at the destination before stopping the origin and starts only after the person agrees', async () => {
        const { result, steps } = await moveWeb(undefined, 'accept');
        expect(result).toMatchObject({ ok: true, result: { status: 'moved', currentTarget: { machineId: TO } } });
        expect(steps).toEqual([
            `workspace.sync.relationship.flush @ ${FROM}`, `projects.inspect @ ${TO}`, `review @ ${TO}`, 'place saved',
            `localServices.actions.stopManaged @ ${FROM}`, `workspace.sync.relationship.flush @ ${FROM}`,
            `localServices.launcher.start @ ${TO}`,
        ]);
    });

    it('leaves the running service and its placement alone when the person declines setup', async () => {
        const { result, steps } = await moveWeb(undefined, 'decline');
        expect(result).toMatchObject({ ok: false, errorCode: 'cancelled' });
        expect(steps).toEqual([`workspace.sync.relationship.flush @ ${FROM}`, `projects.inspect @ ${TO}`, `review @ ${TO}`]);
    });

    it('copies, stops, and starts it there, and shows each computer only its own folder', async () => {
        const { result, steps, readable, unexpected, from, to } = await moveWeb();
        expect(result, JSON.stringify({ result, steps, unexpected })).toMatchObject({ ok: true, result: { status: 'moved', currentTarget: { machineId: TO, managedServiceId: 'web-2' } } });
        expect(steps.slice(steps.indexOf('place saved'))).toEqual(['place saved', `localServices.actions.stopManaged @ ${FROM}`,
            `workspace.sync.relationship.flush @ ${FROM}`, `localServices.launcher.start @ ${TO}`]);
        // The Move itself never went to a computer: none can read the link between the folders.
        expect(steps.filter(step => step.startsWith('projects.service.relocate'))).toEqual([]);
        expect(readable.get(`localServices.launcher.start @ ${TO}`)).toMatchObject({ workspaceRefs: [to] });
        expect(JSON.stringify(readable.get(`localServices.launcher.start @ ${TO}`))).not.toContain(from.rootPath);
    });

    it.each([
        ['copy_conflict', false, 'workspace_sync_not_clean'],
        ['stop_refused', false, 'termination_incomplete'],
        ['start_refused', true, 'launcher_start_denied'],
    ] as const)('says which step ended it and whether the service still runs: %s', async (fault, serviceStopped, reason) => {
        const { result, steps } = await moveWeb(fault);
        expect(result, JSON.stringify({ result, steps })).toMatchObject({ ok: false, errorCode: reason });
        expect(!result.ok && (result.details as { serviceStopped?: boolean } | undefined)?.serviceStopped === true).toBe(serviceStopped);
        expect(steps.some(step => step.startsWith('localServices.launcher.start '))).toBe(serviceStopped);
    });

    it('starts it there also when the person leaves the page after it stopped', async () => {
        const { steps } = await moveWeb('left_the_page');
        expect(steps.at(-1)).toBe(`localServices.launcher.start @ ${TO}`);
    });

    it('reports the confirmed origin stop and the failed destination start together', async () => {
        const { result } = await moveWeb('start_failed');
        expect(result).toMatchObject({
            ok: false,
            errorCode: 'outcome_uncertain',
            failureCause: { errorCode: 'plugin_managed_service_establishment_failed' },
            details: {
                serviceStopped: true,
                establishmentFailure: { cause: 'process_exited', exitCode: 3, lastStderrLine: 'destination exited' },
            },
        });
    });
});
