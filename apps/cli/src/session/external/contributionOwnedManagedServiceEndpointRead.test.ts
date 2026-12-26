import { homedir } from 'node:os';

import { createUnavailableManagedServices } from '@/plugins/runtime/invocation/services/managedServicesAdapter';
import { describe, expect, it, vi } from 'vitest';

import type {
    AgentExternalSessionsContribution,
    AgentLocalHistoryManagedEndpointDelete,
} from '@happier-dev/plugin-sdk/sessions/external';
import type {
    ManagedServiceHandle,
    ManagedServiceSpec,
} from '@happier-dev/plugin-sdk/managed-services';
import type { PluginServices } from '@happier-dev/plugin-sdk';

import type { CreateAgentInvocationServices } from '@/plugins/runtime/invocation/services/types';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import { createBoundedAgentExternalSessionsContribution } from './agentExternalSessionsInvocation';

import {
    createContributionOwnedManagedServiceEndpointReadHost,
} from './contributionOwnedManagedServiceEndpointRead';

const ATTACH_SPEC: ManagedServiceSpec = Object.freeze({
    id: 'external-sessions-server',
    mode: Object.freeze({ kind: 'attach', baseUrl: 'http://127.0.0.1:4096' }),
}) as ManagedServiceSpec;

const SPAWN_SPEC: ManagedServiceSpec = Object.freeze({
    id: 'external-sessions-server',
    mode: Object.freeze({
        kind: 'spawn',
        launch: Object.freeze({ executable: Object.freeze({ kind: 'managedDependency', id: 'opencode' }), args: ['serve'] }),
        endpoint: Object.freeze({ kind: 'detectAfterLaunch' }),
    }),
}) as unknown as ManagedServiceSpec;

function createHandle(): ManagedServiceHandle {
    return {
        snapshot: () => ({
            id: 'external-sessions-server',
            state: 'healthy',
            mode: 'attach',
            baseUrl: 'http://127.0.0.1:4096',
            startedAtMs: 1,
            lastHealthyAtMs: 1,
            diagnostics: [],
            diagnosticsTruncated: false,
        }),
        observe: () => ({ dispose: () => {} }),
        waitUntilHealthy: async () => ({
            id: 'external-sessions-server',
            state: 'healthy',
            mode: 'attach',
            baseUrl: 'http://127.0.0.1:4096',
            startedAtMs: 1,
            lastHealthyAtMs: 1,
            diagnostics: [],
            diagnosticsTruncated: false,
        }),
        request: async () => ({
            ok: true,
            status: 200,
            statusText: 'OK',
            headers: {},
            body: null,
        }),
        stop: async () => ({ status: 'stopped' as const }),
        dispose: async () => {},
    } as unknown as ManagedServiceHandle;
}

function createServices(supervise: (spec: ManagedServiceSpec) => Promise<ManagedServiceHandle>): PluginServices {
    return {
        managedServices: {
            ...createUnavailableManagedServices(),
            dependencies: {},
            supervise,
        },
    } as unknown as PluginServices;
}

function createContribution(spec: ManagedServiceSpec | null): AgentExternalSessionsContribution {
    return {
        resolveManagedEndpointService: () => spec,
    } as unknown as AgentExternalSessionsContribution;
}

const IDENTITY = Object.freeze({
    pluginId: 'happier.agent.opencode',
    pluginVersion: '1.0.0',
    agentId: 'opencode',
    occurrenceId: 'occurrence-1',
});

const READ_INPUT = Object.freeze({
    identity: Object.freeze({
        pluginId: IDENTITY.pluginId,
        agentId: IDENTITY.agentId,
        occurrenceId: IDENTITY.occurrenceId,
        contributionQualifiedId: 'happier.agent.opencode/agents/opencode',
        sourceCustody: {
            kind: 'development' as const,
            registeredRootId: 'test-source-root',
        },
    }),
    source: Object.freeze({ kind: 'opencode' }),
    signal: new AbortController().signal,
});

describe('contribution-owned managed endpoint read host', () => {
    it('stamps database DELETE on removal only and retires the callback when removal settles', async () => {
        const methodLog: string[] = [];
        const handle: ManagedServiceHandle = {
            ...createHandle(),
            request: async request => {
                methodLog.push(`${request.method} ${request.pathAndQuery}`);
                return { ok: true, status: request.method === 'DELETE' ? 204 : 200, statusText: 'OK', headers: {}, body: null };
            },
        };
        const retirementSignal = new AbortController().signal;
        const issuedCallbacks: Array<() => ReturnType<AgentLocalHistoryManagedEndpointDelete>> = [];
        const contribution: AgentExternalSessionsContribution = {
            ...createContribution(ATTACH_SPEC),
            async listCandidates(request) {
                expect(request).not.toHaveProperty('managedEndpointDelete');
                await request.managedEndpointRead({ pathAndQuery: '/session/test' });
                return { ok: true, value: { candidates: [], nextCursor: null } };
            },
            localHistory: {
                storage: 'database',
                async describeLogs() { return { ok: true, value: { logs: [] } }; },
                async remove({ managedEndpointDelete }) {
                    if (!managedEndpointDelete) throw new Error('Missing DELETE authority');
                    const remove = () => managedEndpointDelete({ pathAndQuery: '/session/test' });
                    issuedCallbacks.push(remove);
                    const removed = await remove();
                    return { ok: true, value: { removed: removed.status === 204 } };
                },
            },
        };
        const host = createContributionOwnedManagedServiceEndpointReadHost({
            contribution, identity: IDENTITY, cwd: '/tmp', isOccurrenceActive: () => true, retirementSignal,
            createAgentInvocationServices: async () => createServices(async () => handle),
        });
        const bounded = createBoundedAgentExternalSessionsContribution({
            contribution, identity: READ_INPUT.identity, isCurrent: () => true, retirementSignal,
            createInvocationExec: async () => createUnavailablePluginServices().exec,
            managedEndpointRead: host?.demand, managedEndpointDelete: host?.deleteSession,
        });
        const input = { source: READ_INPUT.source, signal: READ_INPUT.signal };
        expect(await bounded.listCandidates({ ...input, maxItems: 1, maxSerializedBytes: 1_048_576 })).toMatchObject({ ok: true, value: { candidates: [] } });
        expect(await bounded.localHistory?.remove?.({ ...input, remoteSessionId: 'test' })).toEqual({ ok: true, value: { removed: true } });
        expect(issuedCallbacks).toHaveLength(1);
        await expect(issuedCallbacks[0]!()).rejects.toThrow('invocation settled');
        expect(methodLog).toEqual(['GET /session/test', 'DELETE /session/test']);
    });

    it('reads the retained Session from its own materialized store and releases the scoped server', async () => {
        const nativeHome = { environmentKey: 'XDG_DATA_HOME', root: '/fixture/retained-store' };
        const disposed: string[] = [];
        const supervise = async (spec: ManagedServiceSpec): Promise<ManagedServiceHandle> => {
            // Process boundary: installed OpenCode answers 404 for this ID in its default store.
            const scope = spec.mode.kind === 'spawn' ? spec.mode.launch.env?.XDG_DATA_HOME : undefined;
            const found = scope === nativeHome.root;
            return {
                ...createHandle(),
                request: async () => ({ ok: found, status: found ? 200 : 404, statusText: '', headers: {}, body: null }),
                dispose: async () => { disposed.push(scope ?? 'default'); },
            };
        };
        const host = createContributionOwnedManagedServiceEndpointReadHost({
            contribution: createContribution(SPAWN_SPEC), identity: IDENTITY, cwd: '/tmp',
            isOccurrenceActive: () => true, retirementSignal: new AbortController().signal,
            createAgentInvocationServices: async () => createServices(supervise),
        });
        const cleanups: Array<Readonly<{ dispose(): Promise<void> }>> = [];
        const retained = {
            ...READ_INPUT, nativeHome, retainCleanup: (cleanup: Readonly<{ dispose(): Promise<void> }>) => {
                cleanups.push(cleanup);
            },
        };
        const defaultRead = await host!.demand(READ_INPUT);
        expect((await defaultRead({ pathAndQuery: '/session/retained' })).status).toBe(404);
        const retainedRead = await host!.demand(retained);
        expect((await retainedRead({ pathAndQuery: '/session/retained' })).status).toBe(200);
        for (const cleanup of cleanups) await cleanup.dispose();
        expect(disposed).toEqual([nativeHome.root]);
    });

    it('reads the history stored by Sessions under the daemon home and data directory', async () => {
        const homeKey = process.platform === 'win32' ? 'USERPROFILE' : 'HOME';
        vi.stubEnv(homeKey, '/fixture/another-home');
        vi.stubEnv('XDG_DATA_HOME', '/fixture/another-data-directory');
        try {
            // Process boundary: without a home folder in its environment, a child looks one up in the user database.
            const supervise = async (spec: ManagedServiceSpec): Promise<ManagedServiceHandle> => {
                const found = spec.mode.kind === 'spawn'
                    && spec.mode.launch.env?.[homeKey] === homedir()
                    && spec.mode.launch.env?.XDG_DATA_HOME === '/fixture/another-data-directory';
                return {
                    ...createHandle(),
                    request: async () => ({ ok: found, status: found ? 200 : 404, statusText: '', headers: {}, body: null }),
                };
            };
            const host = createContributionOwnedManagedServiceEndpointReadHost({
                contribution: createContribution(SPAWN_SPEC), identity: IDENTITY, cwd: '/tmp',
                isOccurrenceActive: () => true, retirementSignal: new AbortController().signal,
                createAgentInvocationServices: async () => createServices(supervise),
            });
            const read = await host!.demand(READ_INPUT);
            expect((await read({ pathAndQuery: '/session/started-here' })).status).toBe(200);
        } finally {
            vi.unstubAllEnvs();
        }
    });

    it('does not retain a failed acquisition for the rest of the generation', async () => {
        const supervise = vi.fn(async () => createHandle());
        const createAgentInvocationServices = vi.fn(async () => createServices(supervise)) as unknown as
            ReturnType<typeof vi.fn> & CreateAgentInvocationServices;
        let attempt = 0;
        const failingThenWorking: CreateAgentInvocationServices = async (params) => {
            attempt += 1;
            if (attempt === 1) throw new Error('plugin runtime lease unavailable');
            return await (createAgentInvocationServices as CreateAgentInvocationServices)(params);
        };

        const host = createContributionOwnedManagedServiceEndpointReadHost({
            contribution: createContribution(ATTACH_SPEC),
            identity: IDENTITY,
            createAgentInvocationServices: failingThenWorking,
            cwd: '/tmp',
            isOccurrenceActive: () => true,
            retirementSignal: new AbortController().signal,
        });
        expect(host).not.toBeNull();

        await expect(host!.demand(READ_INPUT)).rejects.toThrow('plugin runtime lease unavailable');

        const read = await host!.demand(READ_INPUT);
        const response = await read({ pathAndQuery: '/session' });
        expect(response.status).toBe(200);
        expect(attempt).toBe(2);
    });

    it('admits a user-owned attached server for passive following but never an owned spawn', async () => {
        const supervise = vi.fn(async () => createHandle());
        const services = createServices(supervise);
        const host = createContributionOwnedManagedServiceEndpointReadHost({
            contribution: createContribution(ATTACH_SPEC),
            identity: IDENTITY,
            createAgentInvocationServices: async () => services,
            cwd: '/tmp',
            isOccurrenceActive: () => true,
            retirementSignal: new AbortController().signal,
        });
        const attachedRead = await host!.attachedOnly(READ_INPUT);
        expect(attachedRead).not.toBeNull();
        expect((await attachedRead!({ pathAndQuery: '/global/event' })).status).toBe(200);
        expect(supervise).toHaveBeenCalledWith(ATTACH_SPEC, expect.anything());

        const spawnSupervise = vi.fn(async () => createHandle());
        const spawnHost = createContributionOwnedManagedServiceEndpointReadHost({
            contribution: createContribution(SPAWN_SPEC),
            identity: IDENTITY,
            createAgentInvocationServices: async () => createServices(spawnSupervise),
            cwd: '/tmp',
            isOccurrenceActive: () => true,
            retirementSignal: new AbortController().signal,
        });
        expect(await spawnHost!.attachedOnly(READ_INPUT)).toBeNull();
        expect(spawnSupervise).not.toHaveBeenCalled();
        // Explicit demand still owns the declared spawn.
        await spawnHost!.demand(READ_INPUT);
        expect(spawnSupervise).toHaveBeenCalledWith(expect.objectContaining({ id: SPAWN_SPEC.id }), expect.anything());
    });
});
