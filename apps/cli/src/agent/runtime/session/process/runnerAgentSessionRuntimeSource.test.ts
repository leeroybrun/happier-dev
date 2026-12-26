import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import { createExternalContributionFixtures, createLease, createNativeAgentRuntimeSessionPlanFixture, createNativeSessionClientTestPort,
    createSessionHostServiceOwners } from '@/agent/runtime/registry/engineRegistry/nativeAgentSession.composed.testkit';
import { createTurnRequester } from '@/agent/runtime/session/turn/turnRequester';
import { authorizeRunnerAgentTurnAdmission } from '@/daemon/agentRuntime/runnerAgentTurnAdmission';
import { buildPluginSessionBindingInput } from '@/plugins/runtime/runtimeCore/plugin/sessionLaunch';
import { sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { gitTurnIdentityFile, removeGitTurnIdentity, withGitTurnIdentity, writeGitTurnIdentity } from '@/scm/gitTurnIdentity';
import { SESSION_TARGET_PLACEMENT_ENV_KEY, connectSessionTarget, serveSessionTargetRelay } from '@/subprocess/supervision/sessionTargetRelay';

import {
    ProviderConnectionIdSchema,
    type ProviderRuntimeBindingBasisV1,
} from '@happier-dev/protocol';
import type {
    AgentRuntime,
} from '@happier-dev/plugin-sdk/agents/runtime';
import type {
    ManagedServiceHandle,
    ManagedServiceSnapshot,
    ManagedServices,
} from '@happier-dev/plugin-sdk/managed-services';

const mocks = vi.hoisted(() => ({
    readAuthority: vi.fn(),
    loadFactory: vi.fn(),
    externalSessionsCompanion: null as unknown,
    dispatch: vi.fn(),
    resolveTurnContributions: vi.fn(),
    admitSessionInput: vi.fn(),
    authorizeModelTransition: vi.fn(),
    createOperationServices: vi.fn(),
    createRunnerManagedServiceInvocationOwner: vi.fn(),
    verifiedAgentProvenance: 'first_party' as 'first_party' | 'external',
    bindManagedServicesCustodyRequestPort: vi.fn(),
    bindManagedServices: vi.fn(),
    resolveAuthorizedManagedProviderServices: vi.fn(),
    readCurrentProviderPluginHardRevocationRevision: vi.fn(),
    projectManagedProviderEndpointAccess: vi.fn(),
    bindAgentExternalSessionsManagedEndpoint: vi.fn(),
    managedEndpointRead: vi.fn(),
    updateSessionMarkerRunnerManagedProviderAuthority: vi.fn(),
    findSessionMarkerTrackingKey: vi.fn(async ({ pid }: { pid: number }) => `pid-${pid}`),
    attachExactRunnerRetainedPluginGenerations: vi.fn(),
    readCurrentPluginImmutableGenerationIntegrityCurrentness: vi.fn(),
    readPrivateBearerFile: vi.fn(),
    createRunnerAgentDaemonFacets: vi.fn(),
    facetBindSession: vi.fn(),
    facetVoiceResolveDeclaration: vi.fn(),
    disposeDaemonFacets: vi.fn(),
    disposeInvocationServices: vi.fn(),
    prepareRunnerDaemonPluginServices: vi.fn(),
}));

vi.mock('@/daemon/agentRuntime/sessionBridgeAuthorization', () => ({
    readCurrentRunnerAgentRuntimeDaemonServiceAuthority:
        mocks.readAuthority,
}));

vi.mock('@/daemon/sessionRegistry', () => ({
    updateSessionMarkerRunnerManagedProviderAuthority:
        mocks.updateSessionMarkerRunnerManagedProviderAuthority,
    findSessionMarkerTrackingKey: mocks.findSessionMarkerTrackingKey,
}));
vi.mock('@/plugins/store/registry/generationCustodyRetirement', () => ({
    attachExactRunnerRetainedPluginGenerations:
        mocks.attachExactRunnerRetainedPluginGenerations,
}));
vi.mock('@/plugins/store/registry/generationStore', () => ({
    readCurrentPluginImmutableGenerationIntegrityCurrentness:
        mocks
            .readCurrentPluginImmutableGenerationIntegrityCurrentness,
}));
vi.mock('@/plugins/runtime/runner/loadRetainedAgentRuntimeLeaf', () => ({
    loadRetainedAgentRuntimeLeaf: async (...args: readonly unknown[]) => ({
        factory: await mocks.loadFactory(...args),
        catalogEntry: null,
        dispose: async () => {},
        ...(mocks.externalSessionsCompanion
            ? { externalSessions: mocks.externalSessionsCompanion }
            : {}),
    }),
}));
vi.mock('./agentRuntimeDaemonServiceAuthorityClient', async importOriginal => ({
    ...await importOriginal<typeof import('./agentRuntimeDaemonServiceAuthorityClient')>(),
    dispatchCurrentAgentRuntimeDaemonServiceRequest: mocks.dispatch,
    dispatchCurrentRunnerDaemonPluginService: mocks.dispatch,
    isCurrentRunnerAgentRuntimeDaemonServiceAuthorityTransition:
        vi.fn(() => false),
    resolveCurrentAgentRuntimeDaemonTurnContributions:
        mocks.resolveTurnContributions,
    admitCurrentRunnerSessionInput: mocks.admitSessionInput,
    authorizeCurrentAgentRuntimeDaemonModelTransition:
        mocks.authorizeModelTransition,
}));
vi.mock('@/plugins/runtime/invocation/services/createRunnerManagedServiceInvocationOwner', () => ({
    createRunnerManagedServiceInvocationOwner:
        mocks.createRunnerManagedServiceInvocationOwner,
}));
vi.mock('@/daemon/privateBearerFile', () => ({
    readPrivateBearerFile: mocks.readPrivateBearerFile,
}));
vi.mock('./runnerAgentDaemonFacets', () => ({
    createRunnerAgentDaemonFacets:
        mocks.createRunnerAgentDaemonFacets,
}));
vi.mock('./runnerDaemonPluginServices', () => ({
    prepareRunnerDaemonPluginServices:
        mocks.prepareRunnerDaemonPluginServices,
}));

import {
    createRunnerAgentSessionRuntimeBootstrap,
    createRunnerAgentSessionRuntimeSource,
} from './runnerAgentSessionRuntimeSource';
import {
    AgentRuntimeDaemonServiceRequestV1Schema,
} from './agentRuntimeDaemonServiceProtocol';
import { logger } from '@/ui/logger';
import type {
    RunnerManagedProviderCustodyScopeV1,
} from './runnerManagedServicesCustody';

const daemonWitness = Object.freeze({
    inputId: 'input-1',
    turnId: 'turn-1',
    userMessageSeq: 7,
    userMessageSeqs: Object.freeze([7]),
    causalPermissionAuthority: Object.freeze({
        kind: 'admittedSessionInputV1' as const,
        admittedPermissionCeiling: 'read-only',
    }),
});
const witness = daemonWitness;

function exactAgentDeclaration(id = 'codex') {
    return {
        id,
        title: {
            key: 'agents.codex.title',
            fallback: 'Codex',
        },
        runtime: { kind: 'custom' as const },
        primary: 'sessions' as const,
        capabilities: {
            sessions: {
                open: ['create' as const],
                delivery: ['newTurn' as const],
                cancel: true,
            },
        },
    };
}

function exactAgentDescriptorDeclaration(id = 'codex') {
    return {
        provenance: 'first_party' as const,
        source: { kind: 'bundled' as const },
        definition: exactAgentDeclaration(id),
    };
}

function authority() {
    return {
        v: 2 as const,
        sessionId: 'session-1',
        runner: {
            pid: process.pid,
            processStartTimeMs: 1,
            processCommandHash: 'a'.repeat(64),
            snapshotIdentity: 'runner-snapshot',
        },
        retainedAgent: {
            v: 1 as const,
            pluginId: 'happier.agent.codex',
            pluginVersion: '1.0.0',
            agentId: 'codex',
            localAgentId: 'codex',
            sourceCustody: {
                kind: 'managed' as const,
                immutableGenerationId: 'immutable-generation-1',
                installSource: 'localPath' as const,
            },
            locator: {
                module: './agent/runtime.js',
                export: 'createRuntime',
                runtimeApiVersion: 1 as const,
            },
            normalizedModulePath: 'agent/runtime.js',
            loadMode: 'immutable-js' as const,
        },
        httpPort: 40123,
        capability: 'A'.repeat(43),
    };
}

function managedProviderRuntimeBindingBasis(
    connectionId: string,
): ProviderRuntimeBindingBasisV1 {
    return {
        v: 1,
        agentTargetKey: 'agent:happier.agent.claude/claude',
        connectionId: ProviderConnectionIdSchema.parse(connectionId),
        contributionKey: 'acme.providers/gateway',
        runtimeCredentialTransport: null,
        prepared: { v: 1, materialization: 'spawnEnv' },
        adapterVersion: 1,
        agentSupport: {
            acceptsProtocols: ['anthropic'],
            required: { streaming: true },
            credentialSupport: {
                supportsNoAuth: true,
                apiKeyTransports: [],
            },
            authIsolation: {
                suppressConnectedServiceIds: [],
                ownedEnvKeys: [],
            },
            materialization: 'spawnEnv',
            applyPolicy: 'restart_session',
            supportsFreeformModelIds: true,
        },
        deployment: {
            kind: 'managedLocal',
            gatewayPlacement: { kind: 'sessionMachine' },
            implementationIdentity: {
                pluginId: 'acme.providers',
                localId: 'gateway',
            },
            managedRuntime: {
                kind: 'managed',
                dependencies: [],
                endpointTemplateIds: ['messages'],
                connectedAccounts: [],
                requestAuthUses: [],
            },
            purposeBindings: { v: 1, bindings: [] },
        },
        endpoint: {
            endpointTemplateId: 'messages',
            protocol: 'anthropic',
            publicHeaders: {},
        },
        credentialAuthorization: {
            connectionSecurityFingerprint: 'connection-security',
            grantFingerprint: 'grant',
        },
    };
}

function managedProviderScope(
    immutableGenerationId: string,
    manifestAuthority: 'external' | 'bundled_first_party' = 'external',
): RunnerManagedProviderCustodyScopeV1 {
    return Object.freeze({
        v: 1,
        sessionId: 'session-1',
        runtimeBindingBasis:
            managedProviderRuntimeBindingBasis(
                `connection-${immutableGenerationId}`,
            ),
        pluginId: 'acme.providers',
        providerLocalId: 'gateway',
        occurrenceId: `occurrence-${immutableGenerationId}`,
        sourceCustody: {
            kind: 'managed' as const,
            immutableGenerationId,
            installSource: 'npm' as const,
        },
        manifestAuthority,
        operationClaimId:
            `session-demand:session-1:${immutableGenerationId}`,
    });
}

function managedCustodyGeneration(
    scope: RunnerManagedProviderCustodyScopeV1,
): string {
    if (scope.sourceCustody.kind !== 'managed') {
        throw new Error('Expected managed provider custody');
    }
    return scope.sourceCustody.immutableGenerationId;
}

function managedProviderSnapshot(): ManagedServiceSnapshot {
    return Object.freeze({
        id: 'provider-wrapper',
        state: 'healthy',
        mode: 'attach',
        baseUrl: 'http://127.0.0.1:4312',
        startedAtMs: 1_000,
        lastHealthyAtMs: 1_001,
        diagnostics: Object.freeze([]),
        diagnosticsTruncated: false,
    });
}

function cleanupDeferred(): Readonly<{
    promise: Promise<void>;
    resolve(): void;
    reject(error: unknown): void;
}> {
    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<void>((settle, fail) => {
        resolve = settle;
        reject = fail;
    });
    return Object.freeze({ promise, resolve, reject });
}

describe('runner Agent session runtime source', () => {
    beforeEach(() => {
        mocks.verifiedAgentProvenance = 'first_party';
        vi.clearAllMocks();
        mocks.externalSessionsCompanion = null;
        mocks.readAuthority.mockResolvedValue(authority());
        mocks.readPrivateBearerFile.mockResolvedValue(JSON.stringify({
            v: 1,
            descriptor: {
                v: 1,
                pluginId: 'happier.agent.codex',
                pluginVersion: '1.0.0',
                agentId: 'codex',
                backendId: 'codex',
                occurrenceId: 'occurrence:happier.agent.codex:1',
                sourceCustody: {
                    kind: 'managed',
                    immutableGenerationId: 'immutable-generation-1',
                    installSource: 'localPath',
                },
                agentDeclaration:
                    exactAgentDescriptorDeclaration(),
                runtimeAuthority: {
                    runtimeCapabilities: ['sessionHooks'],
                },
            },
        }));
        mocks.createOperationServices.mockReturnValue({
            availability: () => ({ status: 'unavailable' }),
        });
        mocks.prepareRunnerDaemonPluginServices
            .mockResolvedValue({
                availability: () => ({
                    status: 'unavailable',
                }),
            });
        mocks.createRunnerManagedServiceInvocationOwner.mockImplementation(
            async (input) => ({
            owners: {
                createOperationServices:
                    mocks.createOperationServices,
                dispose:
                    mocks.disposeInvocationServices,
            },
            verifiedAgentDeclaration: {
                definition: exactAgentDeclaration((input as Readonly<{
                    retainedAgent: Readonly<{ localAgentId: string }>;
                }>).retainedAgent.localAgentId),
                provenance: mocks.verifiedAgentProvenance,
            },
            hostAccessRequests: [],
            clearEndpointAuth: vi.fn(),
            bindManagedServices: mocks.bindManagedServices,
            bindManagedServicesCustodyRequestPort:
                mocks.bindManagedServicesCustodyRequestPort,
            resolveAuthorizedManagedProviderServices:
                mocks.resolveAuthorizedManagedProviderServices,
            readCurrentProviderPluginHardRevocationRevision:
                mocks
                    .readCurrentProviderPluginHardRevocationRevision,
            projectManagedProviderEndpointAccess:
                mocks.projectManagedProviderEndpointAccess,
            bindAgentExternalSessionsManagedEndpoint:
                mocks.bindAgentExternalSessionsManagedEndpoint,
            }),
        );
        mocks.managedEndpointRead.mockResolvedValue({
            ok: true,
            status: 200,
            statusText: 'OK',
            headers: Object.freeze({}),
            body: null,
        });
        mocks.bindAgentExternalSessionsManagedEndpoint
            .mockReturnValue(mocks.managedEndpointRead);
        mocks.readCurrentProviderPluginHardRevocationRevision
            .mockResolvedValue(4);
        mocks.updateSessionMarkerRunnerManagedProviderAuthority
            .mockResolvedValue(true);
        mocks.attachExactRunnerRetainedPluginGenerations
            .mockImplementation(async (input) => await input.attach());
        mocks.readCurrentPluginImmutableGenerationIntegrityCurrentness
            .mockResolvedValue(true);
        mocks.createRunnerAgentDaemonFacets
            .mockImplementation(async ({ authority: input }) => ({
                externalSessionHostOperations:
                    { bindSession: mocks.facetBindSession },
                agentSessionRealtimeVoiceAuthority:
                    {
                        generation:
                            input.retainedAgent
                                .sourceCustody.immutableGenerationId,
                        policyAgentRef: {
                            pluginId:
                                input.retainedAgent.pluginId,
                            localId:
                                input.retainedAgent.localAgentId,
                        },
                        resolveDeclaration:
                            mocks.facetVoiceResolveDeclaration,
                        isCurrent: vi.fn(() => true),
                        resolveProviderOccurrenceId:
                            vi.fn(() => 'voice-generation-1'),
                        resolveRetirementSignal:
                            vi.fn(() => null),
                        resolveConversation:
                            vi.fn(() => null),
                    },
                dispose: mocks.disposeDaemonFacets,
            }));
        mocks.facetBindSession.mockReturnValue({
            executeFollow: vi.fn(),
            executeProviderSessionFollow: vi.fn(),
            retire: vi.fn(),
        });
    });

    it.each([false, true])('isolates restarted Session invocations and delayed close (early preparation=%s)', async early => {
        const { createRunnerDaemonPluginServicesHost } = await import('@/daemon/agentRuntime/runnerDaemonPluginServicesHost');
        const { createUnavailablePluginServices } = await import('@/plugins/runtime/invocation/services/unavailable');
        const { decodeRunnerDaemonPluginServiceWireValueV1 } = await import('./agentRuntimeDaemonPluginServicesProtocol');
        const { prepareRunnerDaemonPluginServices } = await vi.importActual<typeof import('./runnerDaemonPluginServices')>('./runnerDaemonPluginServices');
        const services = createUnavailablePluginServices();
        const disposed: string[] = [];
        const host = createRunnerDaemonPluginServicesHost({ async createInvocation({ invocationId }) {
            return { services, resourceDescriptors: {},
                subscriptionCapabilities: { settingsWatch: false, eventSubscriptions: [], resourceWatches: [], notificationPreferencesWatch: false },
                dispose() { disposed.push(invocationId); }, authorizeOperation: () => true,
                executeCurrentGlobalAction: services.actions.execute,
                currentGlobalMcp: services.mcp, currentGlobalExternalSessions: services.sessions.external };
        } });
        // The existing source fixture supplies retained loader/OS custody. Keep
        // preparation, service protocol and daemon invocation lifecycle real.
        mocks.createOperationServices.mockReturnValue(services);
        mocks.bindManagedServices.mockReturnValue(services.managedServices);
        mocks.prepareRunnerDaemonPluginServices.mockImplementation(prepareRunnerDaemonPluginServices);
        mocks.dispatch.mockImplementation(async ({ operation }) => decodeRunnerDaemonPluginServiceWireValueV1(
            (await host.dispatch({ sessionId: authority().sessionId, runner: authority().runner,
                retainedAgent: authority().retainedAgent, operation })).value));
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source', publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
        });
        const old = new AbortController();
        const current = new AbortController();
        const session = { id: 'session-1', current: {} as never };
        const open = (signal: AbortSignal) => source!.createInvocationServices({
            pluginId: 'happier.agent.codex', pluginVersion: '1.0.0', agentId: 'codex',
            occurrenceId: 'immutable-generation-1', correlationId: session.id, cwd: '/repo', environment: {},
            providerBindingActive: false, signal, session, isOccurrenceCurrent: () => true,
        });
        try {
            if (early) {
                await expect(source!.prepareManagedProviderBinding!({ sessionId: session.id, cwd: '/repo',
                    environment: {}, signal: old.signal, session, readActiveTurnAdmissionWitness: () => witness })).resolves.toBeNull();
            } else {
                await open(old.signal);
            }
            const currentServices = await open(current.signal);
            old.abort();
            await vi.waitFor(() => expect(disposed).toHaveLength(1));
            // Query through the newer service bag after the old close: it must
            // still belong to its own lifetime, without resurrection/reprepare.
            await expect(currentServices.sessions.external.capabilities()).resolves.toBeDefined();
            expect(disposed).toHaveLength(1);
            expect(mocks.prepareRunnerDaemonPluginServices).toHaveBeenCalledTimes(2);
        } finally {
            old.abort(); current.abort();
            await source!.retire?.(); await host.dispose();
        }
    });

    it.each(['current', 'legacy'] as const)('reattaches %s Run PluginServices and keeps live lifetimes distinct', async (version) => {
        const { createRunnerDaemonPluginServicesHost } = await import('@/daemon/agentRuntime/runnerDaemonPluginServicesHost');
        const { createUnavailablePluginServices } = await import('@/plugins/runtime/invocation/services/unavailable');
        const { RunnerDaemonPluginServiceOperationV1Schema, decodeRunnerDaemonPluginServiceWireValueV1 } =
            await import('./agentRuntimeDaemonPluginServicesProtocol');
        const { prepareRunnerDaemonPluginServices } = await vi.importActual<typeof import('./runnerDaemonPluginServices')>('./runnerDaemonPluginServices');
        const services = createUnavailablePluginServices();
        const runId = 'run_shared_by_chat_and_commit';
        const daemonCustody = () => {
            const disposed: string[] = [];
            const correlations: unknown[] = [];
            const host = createRunnerDaemonPluginServicesHost({
                async createInvocation(params) {
                    const { invocationId } = params;
                    correlations.push('correlationId' in params ? params.correlationId : invocationId);
                    return { services, resourceDescriptors: {},
                        subscriptionCapabilities: { settingsWatch: false, eventSubscriptions: [],
                            resourceWatches: [], notificationPreferencesWatch: false },
                        dispose() { disposed.push(invocationId); }, authorizeOperation: () => true,
                        executeCurrentGlobalAction: services.actions.execute,
                        currentGlobalMcp: services.mcp, currentGlobalExternalSessions: services.sessions.external };
                },
            });
            return { host, disposed, correlations };
        };
        const before = daemonCustody();
        const after = daemonCustody();
        let daemon = before;
        const preparedIds = new Map([[before, [] as string[]], [after, [] as string[]]]);
        const parent = authority();
        mocks.createOperationServices.mockReturnValue(services);
        mocks.bindManagedServices.mockReturnValue(services.managedServices);
        mocks.prepareRunnerDaemonPluginServices.mockImplementation(prepareRunnerDaemonPluginServices);
        // Keep the runner and its admitted parent alive while swapping the
        // daemon's PluginServices custody at the private transport boundary.
        const dispatch: Parameters<typeof prepareRunnerDaemonPluginServices>[0]['dispatch'] = async sent => {
            const operation = RunnerDaemonPluginServiceOperationV1Schema.parse(JSON.parse(JSON.stringify(sent)));
            const { value } = await daemon.host.dispatch({ sessionId: parent.sessionId, runner: parent.runner,
                retainedAgent: parent.retainedAgent, runnerRetainedAgent: parent.retainedAgent,
                executionRunSnapshotId: '4fdff73a-35d8-470c-a228-ddfcaf39ec20', operation });
            if (operation.kind === 'plugin_services.prepare_v1') preparedIds.get(daemon)!.push(operation.invocationId);
            return decodeRunnerDaemonPluginServiceWireValueV1(value);
        };
        mocks.dispatch.mockImplementation(({ operation }) => dispatch(operation));
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source', publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
        });
        if (!source) throw new Error('Missing claimed runner source');
        const chatLifetime = new AbortController();
        const commitLifetime = new AbortController();
        const open = (signal: AbortSignal) => version === 'legacy'
            // Pre-fix runnerAgentSessionRuntimeSource passed the Run ID as the
            // invocation ID and the private prepare frame had no executionRunId.
            ? prepareRunnerDaemonPluginServices({ invocationId: runId, signal, dispatch, local: services })
            : source.createInvocationServices({
                pluginId: 'happier.agent.codex', pluginVersion: '1.0.0', agentId: 'codex',
                occurrenceId: 'immutable-generation-1', correlationId: runId, cwd: '/repo', environment: {},
                processOwner: { kind: 'run', runId, sessionId: parent.sessionId },
                providerBindingActive: false, signal, isOccurrenceCurrent: () => true,
            });
        try {
            const chat = await open(chatLifetime.signal);
            const commit = open(commitLifetime.signal);
            if (version === 'legacy') {
                await expect(commit).rejects.toMatchObject({ code: 'plugin_services_invocation_duplicate' });
                await expect(chat.sessions.external.capabilities()).resolves.toBeDefined();
            } else {
                await expect(commit).resolves.toBeDefined();
                const [chatId, commitId] = preparedIds.get(before)!;
                expect(chatId).not.toBe(commitId);
            }
            await before.host.dispose();
            daemon = after;
            await expect(chat.sessions.external.capabilities()).resolves.toBeDefined();
            if (version === 'current') {
                const commitServices = await commit;
                await expect(commitServices.sessions.external.capabilities()).resolves.toBeDefined();
                commitLifetime.abort();
                const commitId = preparedIds.get(before)![1];
                await vi.waitFor(() => expect(after.disposed).toEqual([commitId]));
                await expect(chat.sessions.external.capabilities()).resolves.toBeDefined();
            }
            expect(preparedIds.get(after)).toEqual(preparedIds.get(before));
            const expectedCorrelations = version === 'current' ? [runId, runId] : [runId];
            expect(before.correlations).toEqual(expectedCorrelations);
            expect(after.correlations).toEqual(expectedCorrelations);
        } finally {
            chatLifetime.abort();
            commitLifetime.abort();
            await source.retire?.();
            await after.host.dispose();
            await before.host.dispose();
        }
    });

    it('forwards connected-account observations through the admitted daemon service and surfaces refusal', async () => {
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source', publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
        });
        const observation = { kind: 'connected-account-identity-observed' as const, sequence: 1,
            sessionId: 'session-1', emittedAtMs: 100, observedAtMs: 99,
            service: { pluginId: 'happier.claude', localId: 'claude-subscription' },
            nativeSessionId: 'native-1', providerOrganizationId: 'org-1' };
        const requests: unknown[] = [];
        mocks.dispatch.mockImplementation(async input => {
            requests.push(AgentRuntimeDaemonServiceRequestV1Schema.parse(input.createRequest('B'.repeat(43))));
            return { ok: true, result: { kind: 'connected_account.identity.observed' } };
        });
        try {
            await source!.daemonTurnContributionsBridge!.observeConnectedAccountIdentity!(observation);
            expect(requests).toEqual([expect.objectContaining({ context: expect.objectContaining({ sessionId: 'session-1' }),
                operation: { kind: 'connected_account.identity.observe', observation } })]);
            mocks.dispatch.mockResolvedValue({ ok: false, error: { code: 'agent_runtime_daemon_service_forbidden', message: 'refused' } });
            await expect(source!.daemonTurnContributionsBridge!.observeConnectedAccountIdentity!(observation))
                .rejects.toThrow('agent_runtime_daemon_service_forbidden');
            let transportEntered!: (signal: AbortSignal) => void;
            const entered = new Promise<AbortSignal>(resolve => { transportEntered = resolve; });
            mocks.dispatch.mockImplementation(async input => await new Promise((resolve, reject) => {
                if (!input.signal) throw new Error('Daemon read has no cancellation');
                const signal = input.signal;
                transportEntered(signal);
                signal.addEventListener('abort', () => reject(signal.reason), { once: true });
            }));
            const loopLifetime = new AbortController();
            const pending = source!.daemonTurnContributionsBridge!.observeConnectedAccountIdentity!(observation, { signal: loopLifetime.signal });
            const transportSignal = await entered;
            const cancelled = expect(pending).rejects.toThrow('Runner loop ended');
            loopLifetime.abort(new Error('Runner loop ended'));
            await cancelled;
            expect(transportSignal.aborted).toBe(true);
        } finally { await source!.retire?.(); }
    });

    it.each([false, true])('records an unsupported refusal read without private reads or dispatch (logging failed=%s)', async loggingFailed => {
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source', publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
        });
        expect(source).not.toBeNull();
        const log = vi.spyOn(logger, 'infoFile').mockImplementation(() => {
            if (loggingFailed) throw new Error('PRIVATE_LOG_FAILURE');
        });
        mocks.readAuthority.mockClear();
        mocks.readPrivateBearerFile.mockClear();
        try {
            await expect(source!.daemonTurnContributionsBridge!.readTeamCredentialFailureEvidence!({
                sessionId: 'session-1', turnId: 'turn-1',
            })).resolves.toBeNull();
            expect(mocks.dispatch).not.toHaveBeenCalled();
            expect(mocks.readAuthority).not.toHaveBeenCalled();
            expect(mocks.readPrivateBearerFile).not.toHaveBeenCalled();
            expect(log.mock.calls.filter(([message]) => message === '[provider-broker-application]')).toEqual([
                ['[provider-broker-application]', { stage: 'runner-refusal-read', sessionId: 'session-1', turnId: 'turn-1',
                    pid: process.pid, processStartTimeMs: 1, outcome: 'miss', reason: 'unsupported' }],
            ]);
        } finally { log.mockRestore(); await source!.retire?.(); }
    });

    it.each(['agent_runtime_daemon_service_forbidden', 'private_dispatch_value'])('retains only a safe private MCP dispatch cause across the runner port (%s)', async code => {
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source', publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
        });
        expect(source).not.toBeNull();
        mocks.dispatch.mockResolvedValue({ ok: false, error: {
            code: 'native_agent_privileged_effect_authority_unavailable', message: 'private-response-body',
            cause: { code, stage: 'dispatch' },
        } });
        try {
            await expect(source!.daemonTurnContributionsBridge!.mcpRequestAuth!.open({
                serverId: 'own-oauth', resource: 'https://private-resource.example.test/mcp', materializationId: 'own-oauth',
            })).rejects.toMatchObject({ message: 'native_agent_privileged_effect_authority_unavailable',
                cause: code === 'agent_runtime_daemon_service_forbidden' ? { code, stage: 'dispatch' } : undefined });
        } finally { await source!.retire?.(); }
    });

    it('preserves a typed daemon refusal when reading admitted Session facts', async () => {
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
        });
        const refusal = {
            code: 'requester_admitted_facts_unavailable',
            message: 'Requester Session Home is unavailable',
        };
        mocks.dispatch.mockResolvedValueOnce({ ok: false, error: refusal });

        try {
            await expect(
                source!.daemonTurnContributionsBridge!.readAdmittedFacts!({ kind: 'session_home' }),
            ).rejects.toMatchObject({ name: 'PluginError', ...refusal });
        } finally {
            await source!.retire?.();
        }
    });

    it('keeps a mismatched successful admitted-facts response typed', async () => {
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
        });
        mocks.dispatch.mockResolvedValueOnce({ ok: true, result: {
            kind: 'admitted_facts',
            facts: { kind: 'session_home', homeServerIdentityId: 'home', serverHttpBaseUrl: 'https://home.test' },
        } });

        try {
            await expect(
                source!.daemonTurnContributionsBridge!.readAdmittedFacts!({ kind: 'session_project_prompt' }),
            ).rejects.toMatchObject({ name: 'PluginError', code: 'requester_admitted_facts_unavailable' });
        } finally {
            await source!.retire?.();
        }
    });

    it('keeps an interrupted admitted Project read retryable', async () => {
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
        });
        const interrupted = 'native_agent_privileged_effect_outcome_unknown';
        mocks.dispatch.mockResolvedValueOnce({ ok: false, error: {
            code: interrupted, message: 'Daemon connection interrupted',
            failureCause: { phase: 'agent_runtime.daemon_response', errorClass: 'Error',
                errorCode: 'ECONNRESET', httpStatus: null },
        } });
        try {
            await expect(
                source!.daemonTurnContributionsBridge!.readAdmittedFacts!({ kind: 'session_project_prompt' }),
            ).rejects.toMatchObject({ code: interrupted, retryable: true });
        } finally {
            await source!.retire?.();
        }
    });

    it('loads only the retained factory leaf and keeps one local runtime across daemon authority rotation', async () => {
        const runtime = { sessions: { open: vi.fn() } };
        const reported: string[] = [];
        const factory = vi.fn(async () => {
            reported.push('factory');
            return runtime;
        });
        const admissionRequests: unknown[] = [];
        mocks.loadFactory.mockResolvedValue(factory);
        mocks.dispatch.mockImplementation(async (input) => {
            const request = input.createRequest('B'.repeat(43));
            admissionRequests.push(request);
            return {
                ok: true,
                result: {
                    kind: 'turn.admission',
                    status: 'admitted',
                    witness: request.operation.witness,
                },
            };
        });
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
        });
        expect(source).not.toBeNull();
        expect(mocks.bindManagedServicesCustodyRequestPort)
            .toHaveBeenCalledWith(expect.objectContaining({
                request: expect.any(Function),
                isCurrent: expect.any(Function),
            }));
        expect(source!.identity).not.toHaveProperty('runtimeAuthority');
        expect(source!.externalSessionHostOperations)
            .toBeDefined();
        expect(source!.retainedExternalSessionProviderOps)
            .toBeDefined();
        expect(source!.agentSessionRealtimeVoiceAuthority)
            .toMatchObject({
                generation: 'immutable-generation-1',
            });
        expect(mocks.createRunnerAgentDaemonFacets)
            .toHaveBeenCalledWith({
                authority: expect.objectContaining({
                    sessionId: 'session-1',
                    retainedAgent: authority().retainedAgent,
                }),
                readActiveTurnAdmissionWitness:
                    expect.any(Function),
                resolveRetainedExternalSessionProviderOps:
                    expect.any(Function),
            });
        const facetInput =
            mocks.createRunnerAgentDaemonFacets.mock.calls[0]?.[0] as
                | Readonly<{
                    readActiveTurnAdmissionWitness?(): unknown;
                    resolveRetainedExternalSessionProviderOps?(): Promise<unknown>;
                }>
                | undefined;
        expect(
            facetInput?.readActiveTurnAdmissionWitness?.(),
        ).toBeNull();
        await expect(
            facetInput?.resolveRetainedExternalSessionProviderOps?.(),
        ).resolves.toBeNull();

        const controller = new AbortController();
        const signal = controller.signal;
        const factoryInput = { signal, onFactoryInvoked: () => { reported.push('invoked'); } };
        await expect(source!.createRuntime(factoryInput)).resolves.toBe(runtime);
        await expect(source!.createRuntime(factoryInput)).resolves.toBe(runtime);
        expect(reported).toEqual(['invoked', 'factory']);
        await source!.createInvocationServices({
            pluginId: 'happier.agent.codex',
            pluginVersion: '1.0.0',
            agentId: 'codex',
            occurrenceId: 'immutable-generation-1',
            correlationId: 'session-1',
            cwd: '/repo',
            environment: { LATE: 'yes' },
            providerBindingActive: true,
            signal,
            session: {
                id: 'session-1',
                current: {} as never,
            },
            readActiveTurnAdmissionWitness: () => witness,
            isOccurrenceCurrent: () => true,
        });
        expect(
            mocks.prepareRunnerDaemonPluginServices,
        ).toHaveBeenCalledWith(
            expect.objectContaining({
                invocationId: expect.any(String),
                signal,
                readActiveTurnAdmissionWitness:
                    expect.any(Function),
                local: expect.objectContaining({
                    availability: expect.any(Function),
                }),
            }),
        );
        expect(
            facetInput?.readActiveTurnAdmissionWitness?.(),
        ).toEqual(witness);
        expect(mocks.loadFactory).toHaveBeenCalledOnce();
        expect(factory).toHaveBeenCalledWith({
            plugin: {
                id: 'happier.agent.codex',
                version: '1.0.0',
            },
            agent: { id: 'codex' },
            signal,
        });

        await source!.authorizeNewTurn(witness, { signal });
        await source!.authorizeNewTurn({
            ...witness,
            sealedGitIdentityV1: 'sealed-name',
            inputId: 'input-2',
            turnId: 'turn-2',
        }, { signal });
        expect(factory).toHaveBeenCalledOnce();
        expect(mocks.dispatch).toHaveBeenCalledTimes(2);
        expect(admissionRequests.every((request) => (
            AgentRuntimeDaemonServiceRequestV1Schema.safeParse(request).success
        ))).toBe(true);
        expect(admissionRequests).toContainEqual(expect.objectContaining({
            operation: expect.objectContaining({
                kind: 'turn.admission.authorize',
                witness: daemonWitness,
            }),
        }));
        // For the daemon alone: the witness itself is repeated by later operations of the turn.
        expect(admissionRequests[1]).toMatchObject({ operation: { sealedGitIdentityV1: 'sealed-name' } });
        expect(JSON.stringify(admissionRequests[1]).match(/sealed-name/g)).toHaveLength(1);
    });

    it.skipIf(process.platform === 'win32')('names whose turn it is in the Git commands of an Agent in another computer', async () => {
        const root = await mkdtemp('/tmp/git-target-');
        const session = new AbortController();
        const commands: string[] = [];
        let connection = Promise.resolve();
        // This host's shell stands in for the other computer; its provider's `exec` is the boundary.
        const { socketPath } = await serveSessionTargetRelay({ lifetime: session.signal, readTrustedCallerPid: () => process.pid,
            socketPath: join(root, 'relay.sock'), operations: {
                exec: async command => { commands.push(command);
                    await connection;
                    const ran = spawnSync('sh', ['-c', command], { encoding: 'utf8' });
                    return { status: ran.status ?? 1, stdout: ran.stdout, stderr: ran.stderr }; },
                openChannel: () => { throw new Error('not used'); } } });
        const runtimeHome = join(root, 'target');
        const repository = join(root, 'repository');
        mkdirSync(runtimeHome);
        spawnSync('git', ['init', '-q', repository]);
        spawnSync('git', ['-C', repository, 'config', 'user.name', 'Repository Owner']);
        spawnSync('git', ['-C', repository, 'config', 'user.email', 'repository@example.test']);
        const placement = { id: 'managed:git', holderPath: '/holder', socketDirectory: root, relaySocketPath: socketPath,
            launch: { runtimeHome, executables: { agent: '/target/agent' }, env: { HOME: runtimeHome },
                workspace: { hostRoot: '/host/work', targetRoot: '/target/work' } } };
        sessionProcessEnvironment()[SESSION_TARGET_PLACEMENT_ENV_KEY] = JSON.stringify(placement);
        let turn: Parameters<typeof writeGitTurnIdentity>[1] = 'own';
        mocks.dispatch.mockImplementation(async input => {
            await writeGitTurnIdentity('session-1', turn, { isolated: false });
            return { ok: true, result: { kind: 'turn.admission', status: 'admitted',
                witness: input.createRequest('B'.repeat(43)).operation.witness } };
        });
        const source = await createRunnerAgentSessionRuntimeSource({ happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable', authorityFilePath: '/tmp/happier-runner-source/authority.json' });
        try {
            const owner = { GIT_AUTHOR_NAME: 'Settings Owner', GIT_AUTHOR_EMAIL: 'owner@example.test',
                GIT_COMMITTER_NAME: 'Settings Owner', GIT_COMMITTER_EMAIL: 'owner@example.test' };
            const launch = (env: Record<string, string>) => connectSessionTarget(placement).prepareLaunch!({ command: 'agent', args: [], env });
            const { env } = await launch({ ...withGitTurnIdentity({ ...owner,
                GIT_CONFIG_PARAMETERS: "'http.extraheader=host-only' 'user.name'='Newer Git notation'" }, gitTurnIdentityFile('session-1')), HOST_ONLY: 'host-only' });
            expect(JSON.stringify(env)).not.toContain('host-only');
            expect((await launch(owner)).env).toMatchObject(owner);
            const author = () => spawnSync('git', ['-C', repository, 'var', 'GIT_AUTHOR_IDENT'], { encoding: 'utf8',
                env: { ...env, PATH: process.env.PATH } });
            const start = async (next: typeof turn, signal = new AbortController().signal) => {
                turn = next;
                await source!.authorizeNewTurn(witness, { signal });
            };
            await start('own');
            expect(author().stdout).toContain('Settings Owner <owner@example.test>');
            await start({ person: null });
            expect(author()).toMatchObject({ status: 128, stdout: '' });
            await start({ person: null });
            expect(commands).toHaveLength(2);
            await start({ accountId: 'guest', person: { name: "Guest O'Turn", email: 'guest@example.test' } });
            expect(author().stdout).toContain("Guest O'Turn <guest@example.test>");
            // Whatever the Agent goes on with by itself is nobody's.
            await source!.endTurn!('admitted');
            await vi.waitFor(() => expect(author()).toMatchObject({ status: 128, stdout: '' }));
            // A connection that hangs holds up no turn's end; the next turn waits for its own name, or doesn't start.
            await start({ accountId: 'guest', person: { name: 'First Guest', email: 'first@example.test' } });
            let answer!: () => void;
            connection = new Promise(resolve => { answer = resolve; });
            await source!.endTurn!('admitted');
            const stopped = new AbortController();
            const abandoned = start({ accountId: 'other', person: { name: 'Second Guest', email: 'second@example.test' } }, stopped.signal);
            const refused = expect(abandoned).rejects.toMatchObject({ name: 'AbortError' });
            setImmediate(() => stopped.abort());
            await refused;
            const waiting = start({ accountId: 'third', person: { name: 'Third Guest', email: 'third@example.test' } });
            answer();
            await waiting;
            expect(author().stdout).toContain('Third Guest <third@example.test>');
            await source!.endTurn!('admitted');
            await start('own');
            await source!.endTurn!('admitted');
            expect(author().stdout).toContain('Settings Owner <owner@example.test>');
            // The Agent goes on by itself for somebody else: nobody is named there either, until that turn ends.
            await source!.nameSelfStartedTurn!('by-itself', 'nobody');
            await vi.waitFor(() => expect(author()).toMatchObject({ status: 128, stdout: '' }));
            await source!.endTurn!('by-itself');
            await vi.waitFor(() => expect(author().stdout).toContain('Settings Owner <owner@example.test>'));
            session.abort();
            // Out of reach, another person's turn must not start under the owner's name.
            await expect(start({ person: null })).rejects.toMatchObject({ failureCause: { code: 'session_target_unavailable' } });
        } finally {
            session.abort();
            delete sessionProcessEnvironment()[SESSION_TARGET_PLACEMENT_ENV_KEY];
            await removeGitTurnIdentity('session-1');
            await source?.retire?.();
            rmSync(root, { recursive: true, force: true });
        }
    });

    // The Agent's background work ends and it goes on by itself: no message was admitted for that turn.
    it.each([
        { starter: 'guest', between: 'owner', named: 'nobody' },
        { starter: 'owner', between: 'guest', named: 'owner' },
        { starter: 'owner', between: 'owner', named: 'owner' },
    ] as const)('names $named in Git when the Agent goes on by itself with work of the $starter after a message of the $between', async ({ starter, between, named }) => {
        const root = await mkdtemp('/tmp/git-self-started-');
        const repository = join(root, 'repository');
        spawnSync('git', ['init', '-q', repository]);
        const env = withGitTurnIdentity({ GIT_AUTHOR_NAME: 'Session Owner', GIT_AUTHOR_EMAIL: 'owner@example.test',
            GIT_COMMITTER_NAME: 'Session Owner', GIT_COMMITTER_EMAIL: 'owner@example.test' }, gitTurnIdentityFile('session-1'));
        const author = () => spawnSync('git', ['-C', repository, 'var', 'GIT_AUTHOR_IDENT'], { encoding: 'utf8',
            env: { ...env, PATH: process.env.PATH, HOME: root } });
        const own = { status: 0, stdout: expect.stringContaining('Session Owner <owner@example.test>') };
        const refused = { status: 128, stdout: '' };
        // The daemon is another process; it writes the file while it admits a turn.
        mocks.dispatch.mockImplementation(async input => {
            const { witness: turn, keepsGitName } = input.createRequest('B'.repeat(43)).operation;
            const admitted = await authorizeRunnerAgentTurnAdmission({ retainedAgent: authority().retainedAgent, witness: turn, keepsGitName,
                session: { sessionId: 'session-1', accountId: 'owner', readHomeId: async () => null } });
            // The only guest here whose message brought a name.
            if (turn.turnId === 'waiting-guest' && !keepsGitName) {
                await writeGitTurnIdentity('session-1', { accountId: 'guest', person: { name: 'Waiting Guest', email: 'waiting@example.test' } }, { isolated: false });
            }
            return admitted;
        });
        const source = (await createRunnerAgentSessionRuntimeSource({ happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable', authorityFilePath: '/tmp/happier-runner-source/authority.json' }))!;
        const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
        let sequence = 0;
        const emit = (event: Record<string, unknown>) => {
            for (const listener of listeners) listener({ sessionId: 'session-1', emittedAtMs: 1, sequence: ++sequence, ...event } as AgentSessionRuntimeEvent);
        };
        const { backend, agent } = createExternalContributionFixtures('acme-self-started');
        const waiting = Promise.withResolvers<void>();
        const sent = Promise.withResolvers<void>();
        const guestSent = Promise.withResolvers<void>();
        const guestWaiting = Promise.withResolvers<void>();
        const closing = Promise.withResolvers<void>();
        const settled: string[] = [];
        const plan = await createNativeAgentRuntimeSessionPlanFixture({
            runtime: { sessions: { open: async () => ({
                runtimeCapabilities: { providerContinuations: { supported: true } },
                async send(request) {
                    const { turnId } = request.delivery;
                    if (turnId === 'waiting') { sent.resolve(); await waiting.promise; }
                    if (turnId === 'waiting-guest') { guestSent.resolve(); await guestWaiting.promise; }
                    emit({ kind: 'input-accepted', inputIds: request.inputIds, delivery: request.delivery });
                    emit({ kind: 'turn-start', turnId, startedBy: 'host' });
                    return { status: 'admitted' };
                },
                watch(listener) { listeners.add(listener); return { dispose: () => { listeners.delete(listener); } }; },
                dispose() {},
            }) } },
            lease: createLease('acme-self-started'), backend, agent, createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            authorizeNewTurn: source.authorizeNewTurn, endTurn: async turnId => { await source.endTurn!(turnId); settled.push(turnId); }, nameSelfStartedTurn: source.nameSelfStartedTurn,
            sessionInput: buildPluginSessionBindingInput({
                credentials: { token: 'test-token', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
                directory: root, backendTarget: { kind: 'backend', backendId: 'acme-self-started' },
                resolveLateEnvironment: async () => ({ environmentVariables: {}, unsetEnvironmentVariables: [],
                    sensitiveEnvironmentVariableNames: [], sessionConnectedAccounts: [] }),
            }),
        });
        const created = await plan.config.createSessionRuntime!({
            directory: root, metadata: {}, machineId: 'machine-1',
            session: createNativeSessionClientTestPort('session-1', { ownAccountId: 'owner' }),
            transcriptSession: {}, messageBuffer: {}, mcpServers: {}, permissionHandler: {
                cancelByPluginTurn: async (_plugin: string, turnId: string) => { if (turnId === 'waiting') await closing.promise; } },
            getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
        } as never);
        const { operations, nativeRuntime } = created;
        if (!nativeRuntime?.setSelfStartedTurnLimit) throw new Error('The native Session cannot limit turns it starts itself');
        const requester = createTurnRequester({ sessionId: 'session-1', ownAccountId: 'owner', createdHere: true, readLastTypedSender: async () => null, didOthersWrite: async () => false });
        nativeRuntime.setSelfStartedTurnLimit(requester.limit);
        const events: string[] = [];
        const unsubscribe = operations.subscribeRuntimeEvents(event => { events.push(`${event.kind}:${'turnId' in event ? event.turnId : ''}`); });
        const ask = (turnId: string, accountId: 'owner' | 'guest', seq: number) => {
            const actionRequestAttributionV1 = { requestRef: turnId, requester: { serverId: 'home', accountId },
                persona: { serverId: 'home', sessionId: 'session-1' }, origin: null };
            requester.observe({ role: 'user', localId: turnId, content: { type: 'text', text: turnId }, meta: {}, actionRequestAttributionV1,
                inputAdmissionReceipt: { v: 1, issuer: 'authenticatedAccount', actorAccountId: accountId,
                    sessionRelationship: accountId === 'owner' ? 'owner' : 'sharedEditor' } });
            return operations.sendTurnPrompt(turnId, { localId: turnId, turnId, userMessageSeq: seq, userMessageSeqs: [seq], actionRequestAttributionV1 });
        };
        const end = async (turnId: string) => {
            emit({ kind: 'turn-complete', turnId });
            await vi.waitFor(() => expect(events).toContain(`turn-complete:${turnId}`));
        };
        try {
            await ask('starts-work', starter, 1);
            for (const work of ['one', 'two', 'overlap', 'stopped', 'failed', 'before-guest', 'last']) {
                emit({ kind: 'tool-call', turnId: 'starts-work', toolCallId: work, toolName: 'Bash', input: {} });
                emit({ kind: 'provider-continuation-registered', continuationId: work, parentTurnId: 'starts-work', parentToolCallId: work });
            }
            await end('starts-work');
            await ask('between', between, 2);
            await end('between');
            // Nobody named so far: a guest who only steered a running turn leaves no file, nor its folder.
            if (starter === 'guest') rmSync(join(gitTurnIdentityFile('session-1'), '..'), { recursive: true, force: true });
            emit({ kind: 'turn-start', turnId: 'by-itself', startedBy: 'provider', causedByTurnId: 'starts-work', continuationId: 'one' });
            await vi.waitFor(() => expect(author()).toMatchObject(named === 'owner' ? own : refused));
            await end('by-itself');
            // A message of the owner that was already let in when the Agent went on by itself keeps the owner's name.
            const sending = ask('waiting', 'owner', 3);
            await sent.promise;
            emit({ kind: 'turn-start', turnId: 'again', startedBy: 'provider', causedByTurnId: 'starts-work', continuationId: 'two' });
            await vi.waitFor(() => expect(author()).toMatchObject(starter === 'owner' ? own : refused));
            await end('again');
            waiting.resolve();
            await sending;
            expect(author()).toMatchObject(own);
            // The Agent goes on by itself while the owner's turn is still being closed: that end isn't the new turn's.
            emit({ kind: 'turn-complete', turnId: 'waiting' });
            emit({ kind: 'turn-start', turnId: 'overlap', startedBy: 'provider', causedByTurnId: 'starts-work', continuationId: 'overlap' });
            await vi.waitFor(() => expect(author()).toMatchObject(starter === 'owner' ? own : refused));
            closing.resolve();
            await vi.waitFor(() => expect(settled).toContain('waiting'));
            expect(author()).toMatchObject(starter === 'owner' ? own : refused);
            await end('overlap');
            await vi.waitFor(() => expect(author()).toMatchObject(own));
            const byItself = async (work: string) => {
                emit({ kind: 'turn-start', turnId: `turn-${work}`, startedBy: 'provider', causedByTurnId: 'starts-work', continuationId: work });
                await vi.waitFor(() => expect(author()).toMatchObject(starter === 'owner' ? own : refused));
            };
            // Stop and a failure give the file back like an ordinary end.
            await byItself('stopped');
            emit({ kind: 'turn-cancelled', turnId: 'turn-stopped', cause: 'user' });
            await vi.waitFor(() => expect(author()).toMatchObject(own));
            await byItself('failed');
            emit({ kind: 'turn-failed', turnId: 'turn-failed', diagnostic: { code: 'agent_failed', severity: 'error' } });
            await vi.waitFor(() => expect(author()).toMatchObject(own));
            // A guest's message waits: the running turn isn't theirs, and theirs has their name again.
            const guestSending = ask('waiting-guest', 'guest', 4);
            await guestSent.promise;
            expect(author().stdout).toContain('Waiting Guest');
            emit({ kind: 'turn-start', turnId: 'turn-before-guest', startedBy: 'provider', causedByTurnId: 'starts-work', continuationId: 'before-guest' });
            await vi.waitFor(() => expect(author()).toMatchObject(starter === 'owner' ? own : refused));
            await end('turn-before-guest');
            await vi.waitFor(() => expect(author().stdout).toContain('Waiting Guest'));
            guestWaiting.resolve();
            await guestSending;
            expect(author().stdout).toContain('Waiting Guest');
            await end('waiting-guest');
            await ask('owner-again', 'owner', 5);
            await end('owner-again');
            // A message sent meanwhile isn't let in yet, so the running turn gets no name from it.
            await byItself('last');
            const meanwhile = ask('meanwhile', 'owner', 6).then(() => 'sent', () => 'refused');
            await vi.waitFor(() => expect(author()).toMatchObject(starter === 'owner' ? own : refused));
            // The Agent's process is gone, and with it the end of that turn: the next message brings its sender's own name.
            emit({ kind: 'runtime-ended', cause: 'processExited', retryable: true });
            await vi.waitFor(() => expect(events).toContain('runtime-ended:'));
            await expect(meanwhile).resolves.toBe('refused');
            const next = (accountId: string) => source.authorizeNewTurn({ ...witness, inputId: `next-${accountId}`, turnId: `next-${accountId}`,
                actionRequestAttributionV1: { requestRef: 'next', requester: { serverId: 'home', accountId }, persona: { serverId: 'home', sessionId: 'session-1' }, origin: null } },
            { signal: new AbortController().signal });
            await next('owner');
            expect(author()).toMatchObject(own);
            await next('guest');
            await source.endTurn!('next-guest');
            expect(author()).toMatchObject(refused);
        } finally {
            waiting.resolve();
            guestWaiting.resolve();
            closing.resolve();
            unsubscribe();
            await operations.resetOrDisposeRuntime('session_closed');
            await source.retire?.();
            await removeGitTurnIdentity('session-1');
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('passes the daemon-attested occurrence to development leaf opening and reports missing current source as typed unavailable', async () => {
        const developmentAuthority = {
            ...authority(),
            retainedAgent: {
                ...authority().retainedAgent,
                pluginId: 'acme.development-agent',
                agentId: 'acme.development-agent/codex',
                sourceCustody: {
                    kind: 'development' as const,
                    registeredRootId: '/trusted/development/acme-agent',
                },
                loadMode: 'source-ts' as const,
            },
        };
        mocks.readAuthority.mockResolvedValue(developmentAuthority);
        mocks.loadFactory.mockRejectedValue(
            new Error('current development root is missing'),
        );

        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
            occurrenceId: 'occurrence:development-agent:current',
        });
        expect(source).not.toBeNull();
        expect(mocks.createRunnerManagedServiceInvocationOwner)
            .toHaveBeenCalledWith(expect.objectContaining({
                retainedAgent: developmentAuthority.retainedAgent,
                developmentOccurrenceId:
                    'occurrence:development-agent:current',
            }));

        await expect(source!.createRuntime({
            signal: new AbortController().signal,
        })).rejects.toMatchObject({
            code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
            message: 'current development root is missing',
        });
        expect(mocks.loadFactory).toHaveBeenCalledWith(expect.objectContaining({
            binding: developmentAuthority.retainedAgent,
            developmentOccurrenceId: 'occurrence:development-agent:current',
        }));
    });

    it('reports a development leaf that fails to evaluate as a plugin load failure naming its entry', async () => {
        const { PluginModuleLoadError } = await import('@/plugins/runtime/moduleFailure');
        const developmentAuthority = {
            ...authority(),
            retainedAgent: {
                ...authority().retainedAgent,
                pluginId: 'acme.development-agent',
                agentId: 'acme.development-agent/codex',
                sourceCustody: { kind: 'development' as const, registeredRootId: '/trusted/development/acme-agent' },
                loadMode: 'source-ts' as const,
            },
        };
        mocks.readAuthority.mockResolvedValue(developmentAuthority);
        const evaluation = new TypeError('evaluation exploded');
        mocks.loadFactory.mockRejectedValue(new PluginModuleLoadError('PLUGIN_DAEMON_MODULE_LOAD_FAILED',
            "Failed to load plugin daemon entry '/trusted/development/acme-agent/src/index.ts': evaluation exploded", evaluation));

        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
            occurrenceId: 'occurrence:development-agent:current',
        });

        const failure = await source!.createRuntime({ signal: new AbortController().signal }).catch((error: unknown) => error);
        expect(failure).toMatchObject({
            code: 'PLUGIN_DAEMON_MODULE_LOAD_FAILED',
            message: expect.stringContaining('/trusted/development/acme-agent/src/index.ts'),
            cause: evaluation,
        });
    });

    it('does not mint runner-local currentness for a development authority without a daemon occurrence', async () => {
        mocks.readAuthority.mockResolvedValue({
            ...authority(),
            retainedAgent: {
                ...authority().retainedAgent,
                sourceCustody: {
                    kind: 'development' as const,
                    registeredRootId: '/trusted/development/acme-agent',
                },
                loadMode: 'source-ts' as const,
            },
        });

        await expect(createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
        })).resolves.toBeNull();
        expect(mocks.loadFactory).not.toHaveBeenCalled();
    });

    it('keeps installed Agents with one local id distinct through runner construction', async () => {
        mocks.verifiedAgentProvenance = 'external';
        const localAgentId = 'assistant';
        const entries = [
            {
                pluginId: 'acme.alpha',
                routingId: 'acme.alpha/assistant',
                qualifiedAgentId: 'acme.alpha/agents/assistant',
                generation: 'immutable-alpha',
                path: '/tmp/happier-runner-source/alpha.json',
            },
            {
                pluginId: 'acme.beta',
                routingId: 'acme.beta/assistant',
                qualifiedAgentId: 'acme.beta/agents/assistant',
                generation: 'immutable-beta',
                path: '/tmp/happier-runner-source/beta.json',
            },
        ] as const;
        const authorities = new Map(
            entries.map((entry) => {
                const base = authority();
                return [entry.path, {
                    ...base,
                    sessionId: `${entry.pluginId}-session`,
                    retainedAgent: {
                        ...base.retainedAgent,
                        pluginId: entry.pluginId,
                        agentId: entry.routingId,
                        localAgentId,
                        sourceCustody: {
                            kind: 'managed' as const,
                            immutableGenerationId: entry.generation,
                            installSource: 'localPath' as const,
                        },
                    },
                }];
            }),
        );
        mocks.readAuthority.mockImplementation(async (input) =>
            authorities.get(input.path) ?? null);

        const runtimes = new Map<string, AgentRuntime>();
        const factories = new Map<string, ReturnType<typeof vi.fn>>();
        for (const entry of entries) {
            const runtime = Object.freeze({
                sessions: Object.freeze({ open: vi.fn() }),
            });
            const factory = vi.fn(async () => runtime);
            runtimes.set(entry.routingId, runtime);
            factories.set(entry.routingId, factory);
        }
        mocks.loadFactory.mockImplementation(async (input) => {
            const binding = (input as Readonly<{
                binding: Readonly<{ agentId: string }>;
            }>).binding;
            const factory = factories.get(binding.agentId);
            if (!factory) throw new Error(`Missing factory for ${binding.agentId}`);
            return factory;
        });

        const sources = await Promise.all(entries.map((entry) =>
            createRunnerAgentSessionRuntimeSource({
                happyHomeDir: '/tmp/happier-runner-source',
                publicReleaseRing: 'stable',
                authorityFilePath: entry.path,
            }),
        ));
        expect(sources.every((source) => source !== null)).toBe(true);
        // `identity.agentId` is the canonical host routing id; the qualified
        // `/agents/` caller grammar stays confined to invocation seeds.
        expect(sources.map((source) => source?.identity.agentId)).toEqual([
            entries[0].routingId,
            entries[1].routingId,
        ]);
        expect(new Set(sources.map((source) => source?.identity.agentId)).size)
            .toBe(2);

        const signal = new AbortController().signal;
        for (const [index, source] of sources.entries()) {
            const entry = entries[index];
            if (!source) throw new Error('Missing runner source');
            await expect(source.createRuntime({ signal }))
                .resolves.toBe(runtimes.get(entry.routingId));
            await source.createInvocationServices({
                pluginId: entry.pluginId,
                pluginVersion: '1.0.0',
                agentId: entry.qualifiedAgentId,
                occurrenceId: entry.generation,
                correlationId: `${entry.pluginId}-session`,
                cwd: '/repo',
                environment: {},
                providerBindingActive: false,
                signal,
                session: {
                    id: `${entry.pluginId}-session`,
                    current: {} as never,
                },
                isOccurrenceCurrent: () => true,
            });
        }

        for (const entry of entries) {
            expect(factories.get(entry.routingId)).toHaveBeenCalledWith({
                plugin: {
                    id: entry.pluginId,
                    version: '1.0.0',
                },
                agent: { id: localAgentId },
                signal,
            });
        }
        expect(mocks.createOperationServices.mock.calls.map(([seed]) => seed))
            .toEqual(expect.arrayContaining(entries.map((entry) =>
                expect.objectContaining({
                    plugin: {
                        id: entry.pluginId,
                        version: '1.0.0',
                    },
                    contribution: {
                        id: localAgentId,
                        qualifiedId: entry.qualifiedAgentId,
                    },
                }),
            )));
    });

    it('binds the exact loader companion into the retained follow resolver and fences it on retirement', async () => {
        const runtime = { sessions: { open: vi.fn() } };
        mocks.loadFactory.mockResolvedValue(async () => runtime);
        const pageTranscript = vi.fn(async (request: Readonly<{
            managedEndpointRead(input: Readonly<{
                pathAndQuery: string;
                headers?: Readonly<Record<string, string>>;
            }>): Promise<unknown>;
        }>) => {
            await request.managedEndpointRead({
                pathAndQuery: '/session/remote-g/message',
                headers: { accept: 'application/json' },
            });
            return {
                ok: true as const,
                value: {
                    items: [],
                    nextCursor: null,
                    tailCursor: 'cursor-g',
                    hasMore: false,
                    truncated: false,
                },
            };
        });
        mocks.externalSessionsCompanion = Object.freeze({
            resolveSource: async (request: Readonly<{ source: unknown }>) => ({
                ok: true as const,
                value: { source: request.source },
            }),
            listCandidates: async () => ({
                ok: true as const,
                value: { candidates: [], nextCursor: null },
            }),
            resolveLinkIdentity: async (request: Readonly<{
                source: unknown;
                remoteSessionId: string;
            }>) => ({
                ok: true as const,
                value: {
                    source: request.source,
                    remoteSessionId: request.remoteSessionId,
                },
            }),
            resolveLinkedIdentity: async (request: Readonly<{
                source: unknown;
                remoteSessionId: string;
            }>) => ({
                ok: true as const,
                value: {
                    source: request.source,
                    remoteSessionId: request.remoteSessionId,
                },
            }),
            pageTranscript,
            readAfterTranscript: async () => ({
                ok: true as const,
                value: { outcome: 'already_current' as const },
            }),
        });
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });
        const facetInput =
            mocks.createRunnerAgentDaemonFacets.mock.calls[0]?.[0];
        const retainedOps = await facetInput
            ?.resolveRetainedExternalSessionProviderOps?.();
        expect(retainedOps).not.toBeNull();
        await expect(retainedOps?.pageTranscript({
            source: {
                kind: 'testSource',
                baseUrl: 'http://127.0.0.1:4312',
            },
            remoteSessionId: 'remote-g',
            direction: 'older',
            maxBytes: 524_288,
            maxItems: 1,
        })).resolves.toMatchObject({
            tailCursor: expect.stringMatching(
                /^happier_external_cursor_v1:/u,
            ),
        });
        expect(pageTranscript).toHaveBeenCalledOnce();
        expect(
            mocks.bindAgentExternalSessionsManagedEndpoint,
        ).toHaveBeenCalledWith({
            identity: {
                pluginId: 'happier.agent.codex',
                agentId: 'codex',
                occurrenceId: expect.any(String),
                contributionQualifiedId:
                    'happier.agent.codex/agents/codex',
                sourceCustody: {
                    kind: 'managed',
                    immutableGenerationId: 'immutable-generation-1',
                    installSource: 'localPath',
                },
            },
            signal: expect.anything(),
        });
        expect(mocks.managedEndpointRead).toHaveBeenCalledWith({
            pathAndQuery: '/session/remote-g/message',
            headers: { accept: 'application/json' },
        });
        // The retained Session's own private composition surface reads the
        // same exact companion; a separate case below proves that directly.
        const privateComposition =
            source!.retainedExternalSessionProviderOps!;

        await source?.retire?.();
        await expect(retainedOps?.pageTranscript({
            source: {
                kind: 'testSource',
                baseUrl: 'http://127.0.0.1:4312',
            },
            remoteSessionId: 'remote-g',
            direction: 'older',
            maxBytes: 524_288,
            maxItems: 1,
        })).rejects.toMatchObject({
            code: 'unavailable',
        });
        await expect(privateComposition.pageTranscript!({
            source: {
                kind: 'testSource',
                baseUrl: 'http://127.0.0.1:4312',
            },
            remoteSessionId: 'remote-g',
            direction: 'older',
            maxBytes: 524_288,
            maxItems: 1,
        })).rejects.toMatchObject({
            code: 'unavailable',
        });
        expect(pageTranscript).toHaveBeenCalledOnce();
        expect(
            mocks.bindAgentExternalSessionsManagedEndpoint,
        ).toHaveBeenCalledOnce();
        expect(mocks.managedEndpointRead).toHaveBeenCalledOnce();
    });

    it('composes the retained private External Sessions surface from the exact loader companion, never the daemon current-global facet', async () => {
        const runtime = { sessions: { open: vi.fn() } };
        mocks.loadFactory.mockResolvedValue(async () => runtime);
        const resolveSource = vi.fn(async (request: Readonly<{
            source: unknown;
        }>) => ({
            ok: true as const,
            // The exact generation is the only authority allowed to normalize
            // this Session's source. After G->H the current generation may
            // normalize differently, so a normalization only G performs is the
            // discriminating witness that H never answered.
            value: {
                source: {
                    ...(request.source as Record<string, unknown>),
                    normalizedBy: 'immutable-generation-1',
                },
            },
        }));
        mocks.externalSessionsCompanion = Object.freeze({
            resolveSource,
            listCandidates: async () => ({
                ok: true as const,
                value: { candidates: [], nextCursor: null },
            }),
            resolveLinkIdentity: async () => ({
                ok: false as const,
                code: 'candidate_not_found',
            }),
            resolveLinkedIdentity: async () => ({
                ok: false as const,
                code: 'candidate_not_found',
            }),
            pageTranscript: async () => ({
                ok: false as const,
                code: 'candidate_not_found',
            }),
            readAfterTranscript: async () => ({
                ok: true as const,
                value: { outcome: 'already_current' as const },
            }),
        });
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });

        await expect(
            source!.retainedExternalSessionProviderOps!.validateSource!({
                source: { kind: 'testSource' },
            }),
        ).resolves.toMatchObject({
            ok: true,
            source: {
                kind: 'testSource',
                normalizedBy: 'immutable-generation-1',
            },
        });
        expect(resolveSource).toHaveBeenCalledOnce();
        // Nothing crossed the runner-to-daemon service boundary: the private
        // composition never asks the daemon's current generation to answer for
        // this Session.
        expect(mocks.dispatch).not.toHaveBeenCalled();
    });

    it('fails the retained private composition closed when the retained generation has no External Sessions companion', async () => {
        const runtime = { sessions: { open: vi.fn() } };
        mocks.loadFactory.mockResolvedValue(async () => runtime);
        mocks.externalSessionsCompanion = null;
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });

        await expect(
            source!.retainedExternalSessionProviderOps!.validateSource!({
                source: { kind: 'testSource' },
            }),
        ).rejects.toMatchObject({
            code: 'plugin_external_sessions_companion_unavailable',
        });
        expect(mocks.dispatch).not.toHaveBeenCalled();
    });

    it('retries early managed Provider preparation only after a proven before-effect refusal', async () => {
        const refused = Object.assign(
            new Error('daemon A had no invocation'),
            { code: 'plugin_services_invocation_unavailable' },
        );
        mocks.prepareRunnerDaemonPluginServices
            .mockRejectedValueOnce(refused)
            .mockResolvedValueOnce({
                availability: () => ({ status: 'unavailable' }),
            });
        mocks.dispatch.mockResolvedValue(null);
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });
        const signal = new AbortController().signal;
        const input = {
            sessionId: 'session-1',
            cwd: '/repo',
            environment: Object.freeze({ BASE: 'public' }),
            signal,
            session: {
                id: 'session-1',
                current: {} as never,
            },
            readActiveTurnAdmissionWitness: () => witness,
        } as const;

        await expect(source!.prepareManagedProviderBinding!(input))
            .rejects.toBe(refused);
        await expect(source!.prepareManagedProviderBinding!(input))
            .resolves.toBeNull();
        expect(mocks.prepareRunnerDaemonPluginServices)
            .toHaveBeenCalledTimes(2);
        expect(mocks.createOperationServices)
            .toHaveBeenNthCalledWith(
                2,
                expect.objectContaining({
                    correlationId: 'session-1',
                }),
                expect.objectContaining({
                    environment: { BASE: 'public' },
                }),
            );
    });

    it('binds only daemon-produced exact Provider bootstrap facts into runner-local SVC09', async () => {
        const agentConnectedAccounts = Object.freeze({ agent: true });
        const providerConnectedAccounts = Object.freeze({ provider: true });
        const runnerLocalExec = Object.freeze({ runner: true });
        const scope = managedProviderScope('provider-p');
        const isCurrent = vi.fn(() => true);
        mocks.createOperationServices.mockReturnValue({
            availability: () => ({ status: 'unavailable' }),
            exec: runnerLocalExec,
        });
        mocks.bindManagedServices.mockReturnValue(
            Object.freeze({ dependencies: {} as never }),
        );
        mocks.prepareRunnerDaemonPluginServices.mockImplementationOnce(
            async (input) => {
                input.bindManagedServices?.({
                    connectedAccounts: agentConnectedAccounts,
                    exec: runnerLocalExec,
                    managedProvider: Object.freeze({
                        bootstrap: Object.freeze({
                            v: 1,
                            scope,
                            requestAuth: null,
                            providerPluginHardRevocationRevisionAtAdmission:
                                4,
                        }),
                        connectedAccounts: providerConnectedAccounts,
                        exec: runnerLocalExec,
                        isCurrent,
                    }),
                });
                return Object.freeze({
                    availability: () => ({ status: 'unavailable' }),
                });
            },
        );
        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });
        const signal = new AbortController().signal;

        await source!.createInvocationServices({
            pluginId: 'happier.agent.codex',
            pluginVersion: '1.0.0',
            agentId: 'codex',
            occurrenceId: 'immutable-generation-1',
            correlationId: 'session-1',
            cwd: '/repo',
            environment: {},
            providerBindingActive: true,
            signal,
            session: {
                id: 'session-1',
                current: {} as never,
            },
            isOccurrenceCurrent: () => true,
        });

        expect(mocks.bindManagedServices).toHaveBeenCalledOnce();
        expect(mocks.bindManagedServices).toHaveBeenCalledWith({
            seed: expect.objectContaining({
                occurrenceId: expect.any(String),
                sourceCustody: {
                    kind: 'managed',
                    immutableGenerationId: 'immutable-generation-1',
                    installSource: 'localPath',
                },
                contribution: expect.objectContaining({
                    qualifiedId:
                        'happier.agent.codex/agents/codex',
                }),
            }),
            agent: {
                connectedAccounts: agentConnectedAccounts,
                exec: runnerLocalExec,
            },
            managedProvider: {
                bootstrap: {
                    v: 1,
                    scope,
                    requestAuth: null,
                    providerPluginHardRevocationRevisionAtAdmission:
                        4,
                },
                connectedAccounts: providerConnectedAccounts,
                exec: runnerLocalExec,
                isCurrent,
            },
        });
    });

    it('composes exact adopted Provider custody through the claimed source and retires it once', async () => {
        const current = managedProviderSnapshot();
        const dispose = vi.fn(async () => undefined);
        const managedHandle: ManagedServiceHandle = Object.freeze({
            snapshot: () => current,
            observe: () => Object.freeze({ dispose() {} }),
            waitUntilHealthy: async () => current,
            async request() {
                throw new Error('Unexpected managed service request');
            },
            stop: async () => Object.freeze({
                status: 'stopped' as const,
            }),
            dispose,
        });
        const supervise = vi.fn<ManagedServices['supervise']>(
            async () => managedHandle,
        );
        mocks.resolveAuthorizedManagedProviderServices
            .mockResolvedValue(Object.freeze({
                services: Object.freeze({
                    dependencies: {} as never,
                    supervise,
                }),
                providerPluginHardRevocationRevisionAtAdmission: 4,
            }));
        const projectionCleanup = vi.fn(async () => undefined);
        mocks.projectManagedProviderEndpointAccess.mockResolvedValue(
            Object.freeze({
                access: Object.freeze({
                    endpointUrl: (endpointTemplateId: string) =>
                        endpointTemplateId === 'chat'
                            ? 'http://127.0.0.1:4312/v1/chat/completions'
                            : null,
                    fetch: vi.fn(async () => new Response()),
                }),
                isCurrent: () => true,
                cleanup: projectionCleanup,
            }),
        );
        mocks.loadFactory.mockResolvedValue(
            vi.fn(async () => ({ sessions: { open: vi.fn() } })),
        );

        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });
        const custody = source?.managedServicesCustodyPort;
        expect(custody).toBeDefined();
        mocks.readCurrentPluginImmutableGenerationIntegrityCurrentness
            .mockResolvedValue(true);
        const scopeP = managedProviderScope(
            'provider-p',
            'bundled_first_party',
        );
        const spec = Object.freeze({
            id: 'provider-wrapper',
            mode: Object.freeze({
                kind: 'attach' as const,
                baseUrl: 'http://127.0.0.1:4312',
            }),
            healthCheck: Object.freeze({ kind: 'none' as const }),
        });

        await expect(custody!.dispatch({
            v: 1,
            kind: 'supervise',
            scope: scopeP,
            spec,
        })).resolves.toMatchObject({
            kind: 'handle',
            custodyScope: scopeP,
        });
        await expect(custody!.dispatch({
            v: 1,
            kind: 'projectEndpointAccess',
            claim: scopeP,
            serviceId: spec.id,
            endpoints: [{
                endpointTemplateId: 'chat',
                servicePath: '/v1/chat/completions',
            }],
        })).resolves.toMatchObject({ kind: 'projected' });
        await expect(custody!.dispatch({
            v: 1,
            kind: 'commitAdoption',
            claim: scopeP,
            serviceId: spec.id,
        })).resolves.toMatchObject({ kind: 'adopted' });
        expect(
            mocks.updateSessionMarkerRunnerManagedProviderAuthority,
        ).toHaveBeenCalledWith({
            trackingKey: `pid-${process.pid}`,
            pid: process.pid,
            sessionId: 'session-1',
            processCommandHash: 'a'.repeat(64),
            processStartTimeMs: 1,
            authority: {
                pluginId: scopeP.pluginId,
                sourceCustody: scopeP.sourceCustody,
                manifestAuthority: scopeP.manifestAuthority,
                hardRevocationRevisionAtAdmission: 4,
            },
        });
        await expect(custody!.dispatch({
            v: 1,
            kind: 'readAdoptedPublicOutcome',
            claim: scopeP,
        })).resolves.toEqual({
            v: 1,
            kind: 'adoptedPublicOutcome',
            outcome: {
                operationClaimId: scopeP.operationClaimId,
                serviceId: spec.id,
                endpointTemplateIds: ['chat'],
                endpoints: [{
                    endpointTemplateId: 'chat',
                    servicePath: '/v1/chat/completions',
                    endpointUrl:
                        'http://127.0.0.1:4312/v1/chat/completions',
                }],
                endpointAccess: 'runnerProjected',
            },
        });
        await expect(custody!.dispatch({
            v: 1,
            kind: 'adopt',
            claim: scopeP,
            serviceId: spec.id,
        })).resolves.toMatchObject({
            kind: 'handle',
            custodyScope: scopeP,
        });
        await expect(custody!.dispatch({
            v: 1,
            kind: 'supervise',
            scope: managedProviderScope('provider-q'),
            spec,
        })).rejects.toMatchObject({
            code: 'plugin_managed_service_unavailable',
        });
        expect(supervise).toHaveBeenCalledOnce();
        expect(
            mocks.resolveAuthorizedManagedProviderServices,
        ).toHaveBeenCalledOnce();
        expect(
            mocks.resolveAuthorizedManagedProviderServices,
        ).toHaveBeenCalledWith(scopeP);
        expect(
            mocks.readCurrentProviderPluginHardRevocationRevision,
        ).toHaveBeenCalledWith(scopeP.pluginId);
        expect(
            mocks.readCurrentPluginImmutableGenerationIntegrityCurrentness,
        ).toHaveBeenCalledWith({
            paths: expect.any(Object),
            pluginId: scopeP.pluginId,
            immutableGenerationId: managedCustodyGeneration(scopeP),
        });
        expect(
            mocks.projectManagedProviderEndpointAccess,
        ).toHaveBeenCalledWith(expect.objectContaining({
            scope: scopeP,
            service: managedHandle,
        }));

        await source!.retire?.();
        await source!.retire?.();
        expect(
            mocks.updateSessionMarkerRunnerManagedProviderAuthority,
        ).toHaveBeenLastCalledWith({
            trackingKey: `pid-${process.pid}`,
            pid: process.pid,
            sessionId: 'session-1',
            processCommandHash: 'a'.repeat(64),
            processStartTimeMs: 1,
            authority: null,
            expectedAuthority: {
                pluginId: scopeP.pluginId,
                sourceCustody: scopeP.sourceCustody,
                manifestAuthority: scopeP.manifestAuthority,
                hardRevocationRevisionAtAdmission: 4,
            },
        });
        expect(dispose).toHaveBeenCalledOnce();
        expect(projectionCleanup).toHaveBeenCalledOnce();
        expect(mocks.disposeInvocationServices)
            .toHaveBeenCalledOnce();
    });

    it('waits for every retirement owner, aggregates failures, and retries rejected cleanup', async () => {
        const daemonCleanup = cleanupDeferred();
        const invocationCleanup = cleanupDeferred();
        const daemonFailure = new Error('daemon cleanup failed');
        const invocationFailure = new Error(
            'invocation cleanup failed',
        );
        mocks.disposeDaemonFacets
            .mockImplementationOnce(async () =>
                await daemonCleanup.promise)
            .mockResolvedValueOnce(undefined);
        mocks.disposeInvocationServices
            .mockImplementationOnce(async () =>
                await invocationCleanup.promise)
            .mockResolvedValueOnce(undefined);

        const source = await createRunnerAgentSessionRuntimeSource({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });
        expect(source).not.toBeNull();

        let retirementSettled = false;
        const retirement = source!.retire!().then(
            () => Object.freeze({ status: 'fulfilled' as const }),
            (error: unknown) => Object.freeze({
                status: 'rejected' as const,
                error,
            }),
        ).finally(() => {
            retirementSettled = true;
        });
        daemonCleanup.reject(daemonFailure);
        await Promise.resolve();
        await Promise.resolve();
        expect(retirementSettled).toBe(false);
        expect(mocks.disposeInvocationServices).toHaveBeenCalledOnce();

        invocationCleanup.reject(invocationFailure);
        const outcome = await retirement;
        expect(outcome).toMatchObject({
            status: 'rejected',
            error: expect.any(AggregateError),
        });
        if (
            outcome.status !== 'rejected'
            || !(outcome.error instanceof AggregateError)
        ) {
            throw new Error('Expected aggregate retirement failure');
        }
        expect(outcome.error.errors).toEqual([
            daemonFailure,
            invocationFailure,
        ]);

        await expect(source!.retire!()).resolves.toBeUndefined();
        expect(mocks.disposeDaemonFacets).toHaveBeenCalledTimes(2);
        expect(mocks.disposeInvocationServices).toHaveBeenCalledTimes(2);
    });

    it('admits the exact immutable runner when activation and immutable generations differ', async () => {
        const runtime = { sessions: { open: vi.fn() } };
        mocks.loadFactory.mockResolvedValue(
            vi.fn(async () => runtime),
        );
        const source =
            await createRunnerAgentSessionRuntimeBootstrap({
                happyHomeDir: '/tmp/happier-runner-source',
                publicReleaseRing: 'stable',
                bootstrapFilePath:
                    '/tmp/happier-runner-source/bootstrap.json',
                authorityFilePath:
                    '/tmp/happier-runner-source/authority.json',
            });
        expect(source).not.toBeNull();
        expect(source!.identity.isCurrent()).toBe(false);
        expect(() => source!.identity.occurrenceId)
            .toThrow('canonical session authority has not been claimed');
        expect(() => source!.identity.sourceCustody)
            .toThrow('canonical session authority has not been claimed');
        expect(source!.externalSessionHostOperations)
            .toBeDefined();
        expect(source!.agentSessionRealtimeVoiceAuthority)
            .toMatchObject({
                policyAgentRef: {
                    pluginId: 'happier.agent.codex',
                    localId: 'codex',
                },
            });
        expect(
            source!.agentSessionRealtimeVoiceAuthority!
                .isCurrent({
                    pluginId: 'happier.voice.elevenlabs',
                    localId: 'conversation',
                }),
        ).toBe(false);
        expect(mocks.readAuthority).not.toHaveBeenCalled();
        await expect(source!.createRuntime({
            signal: new AbortController().signal,
        })).rejects.toMatchObject({
            code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
        });
        expect(mocks.loadFactory).not.toHaveBeenCalled();

        const signalController = new AbortController();
        const signal = signalController.signal;
        await source!.prepareForSession?.({
            sessionId: 'session-1',
            signal,
        });
        expect(mocks.readAuthority).toHaveBeenCalledWith(
            expect.objectContaining({
                expectedSessionId: 'session-1',
            }),
        );
        expect(source!.identity.isCurrent()).toBe(true);
        expect(source!.identity.occurrenceId)
            .toEqual(expect.any(String));
        expect(source!.identity.sourceCustody).toEqual({
            kind: 'managed',
            immutableGenerationId: 'immutable-generation-1',
            installSource: 'localPath',
        });
        expect(
            source!.agentSessionRealtimeVoiceAuthority!
                .isCurrent({
                    pluginId: 'happier.voice.elevenlabs',
                    localId: 'conversation',
                }),
        ).toBe(true);
        await expect(source!.createRuntime({ signal }))
            .resolves.toBe(runtime);
        await expect(source!.prepareForSession?.({
            sessionId: 'session-other',
            signal,
        })).rejects.toMatchObject({
            code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
        });
        signalController.abort();
        await vi.waitFor(() => {
            expect(mocks.disposeDaemonFacets)
                .toHaveBeenCalledOnce();
            expect(mocks.disposeInvocationServices)
                .toHaveBeenCalledOnce();
        });
    });

    it('claims an attested runner snapshot after the daemon bootstrap used another snapshot', async () => {
        const runner = authority();
        const runnerCustody = {
            kind: 'bundled_first_party' as const,
            packagedRuntime: {
                kind: 'pinned_runner_snapshot' as const,
                snapshotId: 'runner-a',
            },
        };
        mocks.readAuthority.mockResolvedValue({
            ...runner,
            runner: { ...runner.runner, snapshotIdentity: 'snapshot:runner-a' },
            retainedAgent: {
                ...runner.retainedAgent,
                pluginVersion: '0.0.0',
                sourceCustody: runnerCustody,
            },
        });
        mocks.readPrivateBearerFile.mockResolvedValue(JSON.stringify({
            v: 1,
            descriptor: {
                v: 1,
                pluginId: 'happier.agent.codex',
                pluginVersion: '1.0.0',
                agentId: 'codex',
                backendId: 'codex',
                occurrenceId: 'occurrence:happier.agent.codex:1',
                sourceCustody: {
                    kind: 'bundled_first_party',
                    packagedRuntime: {
                        kind: 'pinned_runner_snapshot',
                        snapshotId: 'daemon-b',
                    },
                },
                agentDeclaration: exactAgentDescriptorDeclaration(),
                runtimeAuthority: { runtimeCapabilities: ['sessionHooks'] },
            },
        }));
        const source = await createRunnerAgentSessionRuntimeBootstrap({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            bootstrapFilePath: '/tmp/happier-runner-source/bootstrap.json',
            authorityFilePath: '/tmp/happier-runner-source/authority.json',
        });
        await expect(source!.prepareForSession?.({
            sessionId: 'session-1',
            signal: new AbortController().signal,
        })).resolves.toBeUndefined();
        expect(source!.identity.pluginVersion).toBe('0.0.0');
        expect(source!.identity.sourceCustody).toEqual(runnerCustody);
    });

    it('forwards Composer reference resolution through the claimed runner authority', async () => {
        const resolution = {
            id: 'issue-1',
            label: 'Issue 1',
            context: 'Issue 1 is ready for review.',
        };
        mocks.resolveTurnContributions.mockResolvedValue({
            kind: 'composerReference',
            resolution,
        });
        const source = await createRunnerAgentSessionRuntimeBootstrap({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            bootstrapFilePath:
                '/tmp/happier-runner-source/bootstrap.json',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });
        const signal = new AbortController().signal;
        const request = {
            sessionId: 'session-1',
            reference: {
                pluginId: 'acme.providers',
                localId: 'gateway',
            },
            candidateId: 'issue-1',
            signal,
        };

        await expect(
            source!.daemonTurnContributionsBridge!
                .resolveComposerReference(request),
        ).rejects.toMatchObject({
            code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
        });

        await source!.prepareForSession?.({
            sessionId: 'session-1',
            signal,
        });

        await expect(
            source!.daemonTurnContributionsBridge!
                .resolveComposerReference(request),
        ).resolves.toEqual(resolution);
        expect(mocks.resolveTurnContributions)
            .toHaveBeenCalledWith(expect.objectContaining({
                authority: expect.objectContaining({
                    sessionId: 'session-1',
                }),
                request: {
                    kind: 'composerReference',
                    reference: {
                        pluginId: 'acme.providers',
                        localId: 'gateway',
                    },
                    candidateId: 'issue-1',
                },
                signal,
            }));
    });

    it('forwards Composer attachment dispatch resolution through the claimed runner authority', async () => {
        const result = {
            attachments: [{
                instanceId: 'review-1',
                status: 'ready' as const,
                context: 'Fresh review context.',
                data: { refreshed: true },
            }],
        };
        mocks.resolveTurnContributions.mockResolvedValue({
            kind: 'composerAttachment',
            result,
        });
        const source = await createRunnerAgentSessionRuntimeBootstrap({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            bootstrapFilePath:
                '/tmp/happier-runner-source/bootstrap.json',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });
        const signal = new AbortController().signal;
        const request = {
            sessionId: 'session-1',
            attachment: {
                pluginId: 'acme.review',
                localId: 'review-comment',
            },
            request: {
                sessionId: 'session-1',
                localId: 'local-1',
                attachments: [{
                    instanceId: 'review-1',
                    key: 'review-1',
                    value: { reviewId: '42' },
                }],
            },
            signal,
        } as const;
        const attachmentBridge = source!
            .daemonTurnContributionsBridge as unknown as {
                resolveComposerAttachment(
                    input: typeof request,
                ): Promise<typeof result>;
            };

        await expect(
            attachmentBridge.resolveComposerAttachment(request),
        ).rejects.toMatchObject({
            code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
        });

        await source!.prepareForSession?.({
            sessionId: 'session-1',
            signal,
        });

        await expect(
            attachmentBridge.resolveComposerAttachment(request),
        ).resolves.toEqual(result);
        expect(mocks.resolveTurnContributions)
            .toHaveBeenCalledWith(expect.objectContaining({
                authority: expect.objectContaining({
                    sessionId: 'session-1',
                }),
                request: {
                    kind: 'composerAttachment',
                    attachment: {
                        pluginId: 'acme.review',
                        localId: 'review-comment',
                    },
                    request: {
                        sessionId: 'session-1',
                        localId: 'local-1',
                        attachments: [{
                            instanceId: 'review-1',
                            key: 'review-1',
                            value: { reviewId: '42' },
                        }],
                    },
                },
                signal,
            }));
    });

    it('forwards Composer attachment post-acceptance notification through the claimed runner authority', async () => {
        mocks.resolveTurnContributions.mockResolvedValue({
            kind: 'composerAttachmentAccepted',
        });
        const source = await createRunnerAgentSessionRuntimeBootstrap({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            bootstrapFilePath:
                '/tmp/happier-runner-source/bootstrap.json',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });
        const signal = new AbortController().signal;
        const request = {
            sessionId: 'session-1',
            attachment: {
                pluginId: 'acme.review',
                localId: 'review-comment',
            },
            event: {
                sessionId: 'session-1',
                localId: 'local-1',
                attachments: [{
                    instanceId: 'review-1',
                    key: 'review-1',
                    value: { reviewId: '42' },
                }],
            },
            signal,
        } as const;
        const attachmentBridge = source!
            .daemonTurnContributionsBridge as unknown as {
                afterComposerAttachmentMessageAccepted(
                    input: typeof request,
                ): Promise<void>;
            };

        await expect(
            attachmentBridge.afterComposerAttachmentMessageAccepted(request),
        ).rejects.toMatchObject({
            code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
        });

        await source!.prepareForSession?.({
            sessionId: 'session-1',
            signal,
        });

        await expect(
            attachmentBridge.afterComposerAttachmentMessageAccepted(request),
        ).resolves.toBeUndefined();
        expect(mocks.resolveTurnContributions)
            .toHaveBeenCalledWith(expect.objectContaining({
                authority: expect.objectContaining({
                    sessionId: 'session-1',
                }),
                request: {
                    kind: 'composerAttachmentAccepted',
                    attachment: {
                        pluginId: 'acme.review',
                        localId: 'review-comment',
                    },
                    event: {
                        sessionId: 'session-1',
                        localId: 'local-1',
                        attachments: [{
                            instanceId: 'review-1',
                            key: 'review-1',
                            value: { reviewId: '42' },
                        }],
                    },
                },
                signal,
            }));
    });

    it('forwards exact Session machine admission only after the runner claims the same Session authority', async () => {
        mocks.admitSessionInput.mockResolvedValue({
            status: 'accepted',
            localId: 'local-1',
        });
        const source = await createRunnerAgentSessionRuntimeBootstrap({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            bootstrapFilePath:
                '/tmp/happier-runner-source/bootstrap.json',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });
        const signal = new AbortController().signal;
        const request = {
            v: 1 as const,
            sessionId: 'session-1',
            targetMachineId: 'machine-1',
            localId: 'local-1',
            content: {
                t: 'plain' as const,
                v: { role: 'user' as const },
            },
            requestedAction: { v: 1 as const, kind: 'enqueue' as const },
        };

        await expect(source!.daemonTurnContributionsBridge!.admitSessionInput?.({
            sessionId: 'session-1',
            request,
            signal,
        })).rejects.toMatchObject({
            code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
        });

        await source!.prepareForSession?.({ sessionId: 'session-1', signal });
        await expect(source!.daemonTurnContributionsBridge!.admitSessionInput?.({
            sessionId: 'session-1',
            request,
            signal,
        })).resolves.toEqual({ status: 'accepted', localId: 'local-1' });
        expect(mocks.admitSessionInput).toHaveBeenCalledWith(expect.objectContaining({
            authority: expect.objectContaining({ sessionId: 'session-1' }),
            request,
            signal,
        }));

        await expect(source!.daemonTurnContributionsBridge!.admitSessionInput?.({
            sessionId: 'session-wrong',
            request: { ...request, sessionId: 'session-wrong' },
            signal,
        })).resolves.toEqual({
            status: 'rejected',
            code: 'session_input_source_authority_mismatch',
        });
        expect(mocks.admitSessionInput).toHaveBeenCalledOnce();
    });

    it('forwards next-turn Agent composition through the claimed runner authority', async () => {
        const composition = {
            kind: 'composition' as const,
            managedPluginIds: ['example.agent-context-companion'],
            selectedTools: [],
            selectedToolBindings: [],
            promptAssetBlocks: [],
            toolPromptContributions: [],
            additionalInstructions: [{
                pluginId: 'example.agent-context-companion',
                text: 'Use the bounded companion context for this turn.',
            }],
        };
        mocks.resolveTurnContributions.mockResolvedValue(composition);
        const source = await createRunnerAgentSessionRuntimeBootstrap({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            bootstrapFilePath:
                '/tmp/happier-runner-source/bootstrap.json',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });
        const signal = new AbortController().signal;
        const request = {
            sessionId: 'session-1',
            runtimeFamily: 'hostSession' as const,
            machineId: 'machine-1',
            featureIds: ['execution.runs'],
            signal,
        };
        const compositionBridge = source!.daemonTurnContributionsBridge as unknown as {
            resolveAgentComposition(input: typeof request): Promise<typeof composition>;
        };

        await expect(
            compositionBridge.resolveAgentComposition(request),
        ).rejects.toMatchObject({
            code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
        });

        await source!.prepareForSession?.({
            sessionId: 'session-1',
            signal,
        });

        await expect(
            compositionBridge.resolveAgentComposition(request),
        ).resolves.toEqual(composition);
        expect(mocks.resolveTurnContributions)
            .toHaveBeenCalledWith(expect.objectContaining({
                authority: expect.objectContaining({
                    sessionId: 'session-1',
                }),
                request: {
                    kind: 'composition',
                    runtimeFamily: 'hostSession',
                    machineId: 'machine-1',
                    featureIds: ['execution.runs'],
                },
                signal,
            }));
    });

    it('claims an OhMyPi-style local Agent id against its separate catalog backend id', async () => {
        const baseAuthority = authority();
        mocks.readAuthority.mockResolvedValue({
            ...baseAuthority,
            retainedAgent: {
                ...baseAuthority.retainedAgent,
                pluginId: 'happier.agent.ohmypi',
                agentId: 'ohMyPi',
                localAgentId: 'ohmypi',
            },
        });
        mocks.readPrivateBearerFile.mockResolvedValue(JSON.stringify({
            v: 1,
            descriptor: {
                v: 1,
                pluginId: 'happier.agent.ohmypi',
                pluginVersion: '1.0.0',
                agentId: 'ohMyPi',
                backendId: 'ohMyPi',
                occurrenceId: 'occurrence:happier.agent.ohmypi:1',
                sourceCustody: {
                    kind: 'managed',
                    immutableGenerationId: 'immutable-generation-1',
                    installSource: 'localPath',
                },
                agentDeclaration:
                    exactAgentDescriptorDeclaration('ohmypi'),
                runtimeAuthority: {
                    runtimeCapabilities: ['sessionHooks'],
                },
            },
        }));
        const source = await createRunnerAgentSessionRuntimeBootstrap({
            happyHomeDir: '/tmp/happier-runner-source',
            publicReleaseRing: 'stable',
            bootstrapFilePath:
                '/tmp/happier-runner-source/bootstrap.json',
            authorityFilePath:
                '/tmp/happier-runner-source/authority.json',
        });

        expect(source?.identity).toMatchObject({
            agentId: 'ohMyPi',
            backendId: 'ohMyPi',
        });
        expect(source?.agentContribution.id).toBe('ohMyPi');
        expect(source?.agentContribution.identity).toEqual({ pluginId: 'happier.agent.ohmypi', localId: 'ohmypi' });
        await expect(source?.prepareForSession?.({
            sessionId: 'session-1',
            signal: new AbortController().signal,
        })).resolves.toBeUndefined();
        expect(source?.identity).toMatchObject({
            agentId: 'ohMyPi',
            backendId: 'ohMyPi',
        });
        expect(source?.agentContribution.id).toBe('ohMyPi');
    });

    it.each([
        {
            identityField: 'plugin-local Agent',
            descriptorIdentity: { agentId: 'ohMyPi-other' },
        },
        {
            identityField: 'catalog backend',
            descriptorIdentity: { backendId: 'ohMyPi-other' },
        },
    ])(
        'rejects an OhMyPi-style bootstrap whose $identityField differs from the exact runner',
        async ({ descriptorIdentity }) => {
            const baseAuthority = authority();
            mocks.readAuthority.mockResolvedValue({
                ...baseAuthority,
                retainedAgent: {
                    ...baseAuthority.retainedAgent,
                    pluginId: 'happier.agent.ohmypi',
                    agentId: 'ohMyPi',
                    localAgentId: 'ohmypi',
                },
            });
            mocks.readPrivateBearerFile.mockResolvedValue(JSON.stringify({
                v: 1,
                descriptor: {
                    v: 1,
                    pluginId: 'happier.agent.ohmypi',
                    pluginVersion: '1.0.0',
                    agentId: 'ohMyPi',
                    backendId: 'ohMyPi',
                    occurrenceId: 'occurrence:happier.agent.ohmypi:1',
                    sourceCustody: {
                        kind: 'managed',
                        immutableGenerationId:
                            'immutable-generation-1',
                        installSource: 'localPath',
                    },
                    ...descriptorIdentity,
                    agentDeclaration:
                        exactAgentDescriptorDeclaration('ohmypi'),
                    runtimeAuthority: {
                        runtimeCapabilities: ['sessionHooks'],
                    },
                },
            }));
            const source =
                await createRunnerAgentSessionRuntimeBootstrap({
                    happyHomeDir: '/tmp/happier-runner-source',
                    publicReleaseRing: 'stable',
                    bootstrapFilePath:
                        '/tmp/happier-runner-source/bootstrap.json',
                    authorityFilePath:
                        '/tmp/happier-runner-source/authority.json',
                });

            await expect(source?.prepareForSession?.({
                sessionId: 'session-1',
                signal: new AbortController().signal,
            })).rejects.toMatchObject({
                code:
                    'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
            });
            expect(source?.identity.isCurrent()).toBe(false);
        },
    );

    it.each([
        {
            identityField: 'plugin version',
            descriptorIdentity: {
                pluginVersion: '2.0.0',
            },
        },
        {
            identityField: 'plugin',
            descriptorIdentity: {
                pluginId: 'happier.agent.other',
            },
        },
        {
            identityField: 'Agent',
            descriptorIdentity: {
                agentId: 'other',
            },
        },
    ])(
        'rejects a bootstrap whose $identityField identity differs from the exact runner',
        async ({ descriptorIdentity }) => {
            mocks.readPrivateBearerFile.mockResolvedValue(
                JSON.stringify({
                    v: 1,
                    descriptor: {
                        v: 1,
                        pluginId: 'happier.agent.codex',
                        pluginVersion: '1.0.0',
                        agentId: 'codex',
                        backendId: 'codex',
                        occurrenceId: 'occurrence:happier.agent.codex:1',
                        sourceCustody: {
                            kind: 'managed',
                            immutableGenerationId:
                                'immutable-generation-1',
                            installSource: 'localPath',
                        },
                        ...descriptorIdentity,
                        agentDeclaration:
                            exactAgentDescriptorDeclaration(),
                        runtimeAuthority: {
                            runtimeCapabilities: ['sessionHooks'],
                        },
                    },
                }),
            );
            const source =
                await createRunnerAgentSessionRuntimeBootstrap({
                    happyHomeDir:
                        '/tmp/happier-runner-source',
                    publicReleaseRing: 'stable',
                    bootstrapFilePath:
                        '/tmp/happier-runner-source/bootstrap.json',
                    authorityFilePath:
                        '/tmp/happier-runner-source/authority.json',
                });

            await expect(source!.prepareForSession?.({
                sessionId: 'session-1',
                signal: new AbortController().signal,
            })).rejects.toMatchObject({
                code:
                    'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
            });
            expect(mocks.disposeDaemonFacets)
                .toHaveBeenCalledOnce();
            expect(mocks.disposeInvocationServices)
                .toHaveBeenCalledOnce();
            expect(source!.identity.isCurrent()).toBe(false);
        },
    );

    it('retires an exact claimed source when the bootstrap G declaration differs from verified authority', async () => {
        mocks.readPrivateBearerFile.mockResolvedValue(
            JSON.stringify({
                v: 1,
                descriptor: {
                    v: 1,
                    pluginId: 'happier.agent.codex',
                    pluginVersion: '1.0.0',
                    agentId: 'codex',
                    backendId: 'codex',
                    occurrenceId:
                        'occurrence:happier.agent.codex:1',
                    sourceCustody: {
                        kind: 'managed',
                        immutableGenerationId:
                            'immutable-generation-1',
                        installSource: 'localPath',
                    },
                    agentDeclaration: {
                        ...exactAgentDescriptorDeclaration(),
                        definition: {
                            ...exactAgentDeclaration(),
                            capabilities: {
                                sessions: {
                                    open: ['resume'],
                                    delivery: ['newTurn'],
                                    cancel: true,
                                },
                            },
                        },
                    },
                    runtimeAuthority: {
                        runtimeCapabilities: [
                            'sessionHooks',
                        ],
                    },
                },
            }),
        );
        const source =
            await createRunnerAgentSessionRuntimeBootstrap({
                happyHomeDir:
                    '/tmp/happier-runner-source',
                publicReleaseRing: 'stable',
                bootstrapFilePath:
                    '/tmp/happier-runner-source/bootstrap.json',
                authorityFilePath:
                    '/tmp/happier-runner-source/authority.json',
            });

        await expect(source!.prepareForSession?.({
            sessionId: 'session-1',
            signal: new AbortController().signal,
        })).rejects.toMatchObject({
            code:
                'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
        });
        expect(mocks.disposeDaemonFacets)
            .toHaveBeenCalledOnce();
        expect(mocks.disposeInvocationServices)
            .toHaveBeenCalledOnce();
        expect(source!.identity.isCurrent()).toBe(false);
    });

    it('keeps retained G1 and G2 isolated while a new Session selects H', async () => {
        const generationInputs = [
            {
                generation: 'immutable-generation-g1',
                sessionId: 'session-g1',
                pluginVersion: '1.0.0',
            },
            {
                generation: 'immutable-generation-g2',
                sessionId: 'session-g2',
                pluginVersion: '1.1.0',
            },
            {
                generation: 'immutable-generation-h',
                sessionId: 'session-new-h',
                pluginVersion: '2.0.0',
            },
        ] as const;
        const authorities = new Map<
            string,
            ReturnType<typeof authority>
        >(
            generationInputs.map((input) => {
                const base = authority();
                return [
                    `/tmp/happier-runner-source/${input.generation}.json`,
                    {
                        ...base,
                        sessionId: input.sessionId,
                        retainedAgent: {
                            ...base.retainedAgent,
                            pluginVersion: input.pluginVersion,
                            sourceCustody: {
                                kind: 'managed' as const,
                                immutableGenerationId: input.generation,
                                installSource: 'localPath' as const,
                            },
                        },
                    },
                ] as const;
            }),
        );
        mocks.readAuthority.mockImplementation(async (input) => {
            const request = input as Readonly<{
                path: string;
                expectedSessionId?: string;
            }>;
            const exact = authorities.get(request.path) ?? null;
            return exact?.sessionId === request.expectedSessionId
                ? exact
                : null;
        });

        const runtimes = new Map<string, AgentRuntime>();
        const factories = new Map<string, ReturnType<typeof vi.fn>>();
        for (const input of generationInputs) {
            const runtime: AgentRuntime = Object.freeze({
                sessions: Object.freeze({
                    open: vi.fn(async () => {
                        throw new Error('not opened by the source test');
                    }),
                }),
            });
            runtimes.set(input.generation, runtime);
            factories.set(
                input.generation,
                vi.fn(async () => runtime),
            );
        }
        mocks.loadFactory.mockImplementation(async (input) => {
            const sourceCustody = (
                input as Readonly<{
                    binding: Readonly<{
                        sourceCustody: Readonly<{
                            kind: 'managed';
                            immutableGenerationId: string;
                        }>;
                    }>;
                }>
            ).binding.sourceCustody;
            const generation = sourceCustody.immutableGenerationId;
            const factory = factories.get(generation);
            if (!factory) {
                throw new Error(`Missing factory for ${generation}`);
            }
            return factory;
        });

        const privateFacets = new Map<string, Readonly<{
            externalSessionHostOperations: Readonly<{
                bindSession: ReturnType<typeof vi.fn>;
            }>;
            voiceAuthority: Readonly<{
                generation: string;
                resolveDeclaration: ReturnType<typeof vi.fn>;
            }>;
            dispose: ReturnType<typeof vi.fn>;
        }>>();
        mocks.createRunnerAgentDaemonFacets.mockImplementation(
            async (input) => {
                const generation = (
                    input as Readonly<{
                        authority: Readonly<{
                            retainedAgent: Readonly<{
                                sourceCustody: Readonly<{
                                    kind: 'managed';
                                    immutableGenerationId: string;
                                }>;
                                pluginId: string;
                                localAgentId: string;
                            }>;
                        }>;
                    }>
                ).authority.retainedAgent
                    .sourceCustody.immutableGenerationId;
                const bindSession = vi.fn();
                const resolveDeclaration = vi.fn();
                const dispose = vi.fn(async () => undefined);
                const externalSessionHostOperations =
                    Object.freeze({ bindSession });
                const voiceAuthority = Object.freeze({
                    generation,
                    policyAgentRef: Object.freeze({
                        pluginId: 'happier.agent.codex',
                        localId: 'codex',
                    }),
                    resolveDeclaration,
                    isCurrent: vi.fn(() => true),
                    resolveProviderOccurrenceId: vi.fn(() => null),
                    resolveRetirementSignal: vi.fn(() => null),
                    resolveConversation: vi.fn(() => null),
                });
                privateFacets.set(generation, {
                    externalSessionHostOperations,
                    voiceAuthority,
                    dispose,
                });
                return {
                    externalSessionHostOperations,
                    agentSessionRealtimeVoiceAuthority:
                        voiceAuthority,
                    dispose,
                };
            },
        );

        mocks.prepareRunnerDaemonPluginServices.mockImplementation(
            async (input) => {
                const invocation = input as Readonly<{
                    invocationId: string;
                }>;
                const service = Object.freeze({
                    invocationId: invocation.invocationId,
                    availability: () => ({
                        status: 'unavailable' as const,
                    }),
                });
                return service;
            },
        );

        const createSource = async (
            input: typeof generationInputs[number],
        ) => {
            const source = await createRunnerAgentSessionRuntimeSource({
                happyHomeDir: '/tmp/happier-runner-source',
                publicReleaseRing: 'stable',
                authorityFilePath:
                    `/tmp/happier-runner-source/${input.generation}.json`,
                expectedSessionId: input.sessionId,
            });
            if (!source) {
                throw new Error(`Missing source for ${input.generation}`);
            }
            return source;
        };
        const createServices = async (
            source: Awaited<ReturnType<typeof createSource>>,
            input: typeof generationInputs[number],
            signal: AbortSignal,
        ) => await source.createInvocationServices({
            pluginId: 'happier.agent.codex',
            pluginVersion: input.pluginVersion,
            agentId: 'codex',
            occurrenceId: input.generation,
            correlationId: `invocation-${input.generation}`,
            cwd: '/repo',
            environment: {},
            providerBindingActive: false,
            signal,
            session: {
                id: input.sessionId,
                current: {} as never,
            },
            readActiveTurnAdmissionWitness: () => witness,
            isOccurrenceCurrent: () => true,
        });

        const signal = new AbortController().signal;
        const g1 = await createSource(generationInputs[0]);
        const g2 = await createSource(generationInputs[1]);
        const g1Runtime = await g1.createRuntime({ signal });
        const g2Runtime = await g2.createRuntime({ signal });
        const g1Services = await createServices(
            g1,
            generationInputs[0],
            signal,
        );
        const g2Services = await createServices(
            g2,
            generationInputs[1],
            signal,
        );

        // H is admitted only for the newly created Session. G1 and G2 stay
        // bound to their exact sources after H exists.
        const h = await createSource(generationInputs[2]);
        const hRuntime = await h.createRuntime({ signal });
        const hServices = await createServices(
            h,
            generationInputs[2],
            signal,
        );

        expect(new Set([
            g1.identity.occurrenceId,
            g2.identity.occurrenceId,
            h.identity.occurrenceId,
        ]).size).toBe(3);
        expect(g1.identity.sourceCustody).toEqual({
            kind: 'managed',
            immutableGenerationId: 'immutable-generation-g1',
            installSource: 'localPath',
        });
        expect(g2.identity.sourceCustody).toEqual({
            kind: 'managed',
            immutableGenerationId: 'immutable-generation-g2',
            installSource: 'localPath',
        });
        expect(h.identity.sourceCustody).toEqual({
            kind: 'managed',
            immutableGenerationId: 'immutable-generation-h',
            installSource: 'localPath',
        });
        expect([g1Runtime, g2Runtime, hRuntime])
            .toEqual([
                runtimes.get('immutable-generation-g1'),
                runtimes.get('immutable-generation-g2'),
                runtimes.get('immutable-generation-h'),
            ]);
        expect(new Set([g1Runtime, g2Runtime, hRuntime]).size)
            .toBe(3);
        expect(new Set([g1Services, g2Services, hServices]).size)
            .toBe(3);
        expect(new Set([
            g1Services,
            g2Services,
            hServices,
        ].map((service) => (
            service as unknown as Readonly<{ invocationId: string }>
        ).invocationId)).size).toBe(3);

        const g1Private = privateFacets.get(
            'immutable-generation-g1',
        );
        const g2Private = privateFacets.get(
            'immutable-generation-g2',
        );
        const hPrivate = privateFacets.get(
            'immutable-generation-h',
        );
        expect(g1Private).toBeDefined();
        expect(g2Private).toBeDefined();
        expect(hPrivate).toBeDefined();
        expect(new Set([
            g1Private!.externalSessionHostOperations,
            g2Private!.externalSessionHostOperations,
            hPrivate!.externalSessionHostOperations,
        ]).size).toBe(3);
        expect(new Set([
            g1Private!.voiceAuthority.resolveDeclaration,
            g2Private!.voiceAuthority.resolveDeclaration,
            hPrivate!.voiceAuthority.resolveDeclaration,
        ]).size).toBe(3);
        // Each retained generation composes External Sessions from its own
        // exact authority. One shared current-global object here would mean a
        // G Session reading H's source normalization and link identity.
        expect(new Set([
            g1.retainedExternalSessionProviderOps,
            g2.retainedExternalSessionProviderOps,
            h.retainedExternalSessionProviderOps,
        ]).size).toBe(3);
        for (const retained of [
            g1.retainedExternalSessionProviderOps,
            g2.retainedExternalSessionProviderOps,
            h.retainedExternalSessionProviderOps,
        ]) {
            expect(retained).toBeDefined();
        }

        await expect(g1.createRuntime({ signal }))
            .resolves.toBe(g1Runtime);
        await expect(g2.createRuntime({ signal }))
            .resolves.toBe(g2Runtime);
        await expect(h.createRuntime({ signal }))
            .resolves.toBe(hRuntime);
        for (const input of generationInputs) {
            expect(factories.get(input.generation))
                .toHaveBeenCalledOnce();
        }
        expect(mocks.loadFactory).toHaveBeenCalledTimes(3);
        expect(mocks.createRunnerAgentDaemonFacets)
            .toHaveBeenCalledTimes(3);

        await Promise.all([
            g1.retire?.(),
            g2.retire?.(),
            h.retire?.(),
        ]);
        for (const input of generationInputs) {
            expect(privateFacets.get(input.generation)?.dispose)
                .toHaveBeenCalledOnce();
        }
    });

    it('does not expose an ordinary-update terminal successor transition', async () => {
        const runtimeG = { sessions: { open: vi.fn() } };
        const factoryG = vi.fn(async () => runtimeG);
        mocks.loadFactory.mockResolvedValue(factoryG);
        const source =
            await createRunnerAgentSessionRuntimeBootstrap({
                happyHomeDir: '/tmp/happier-runner-source',
                publicReleaseRing: 'stable',
                bootstrapFilePath:
                    '/tmp/happier-runner-source/bootstrap.json',
                authorityFilePath:
                    '/tmp/happier-runner-source/authority.json',
            });
        const controller = new AbortController();
        const signal = controller.signal;
        await source!.prepareForSession?.({ sessionId: 'session-1', signal });
        await expect(source!.createRuntime({ signal })).resolves.toBe(runtimeG);

        expect(source).not.toHaveProperty(
            'resolveTerminalGenerationTransition',
        );
        expect(factoryG).toHaveBeenCalledTimes(1);
        controller.abort();
        const nextSignal = new AbortController().signal;
        await source!.prepareForSession?.({ sessionId: 'session-1', signal: nextSignal });
        await expect(source!.createRuntime({ signal: nextSignal })).resolves.toBe(runtimeG);
        expect(factoryG).toHaveBeenCalledTimes(2);
        expect(source!.identity.pluginVersion).toBe('1.0.0');
        expect(source!.identity.sourceCustody).toEqual({
            kind: 'managed',
            immutableGenerationId: 'immutable-generation-1',
            installSource: 'localPath',
        });
        await expect(source!.createRuntime({ signal: nextSignal }))
            .resolves.toBe(runtimeG);
        expect(factoryG).toHaveBeenCalledTimes(2);
        await source!.retire?.();
    });
});
