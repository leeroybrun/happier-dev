import { assertQualifiedConnectedAccountLaunchUsesProduced } from '../materialize/materializeQualifiedConnectedAccountLaunchUses';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axios from 'axios';
import { QualifiedConnectedAccountGroupV4Schema, QualifiedConnectedAccountListResponseV4Schema, SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol';
import { ApiClient } from '@/api/api';
import { ConnectedServiceSpawnResumeUnreachableError, resolveConnectedServiceAuthForSpawn } from '../resolveConnectedServiceAuthForSpawn';
import { createDaemonControlApp } from '@/daemon/controlServer';
import { deriveConnectedServiceRunMaterializeToken, isValidConnectedServiceRunMaterializeToken } from './capabilityToken';

import {
    readConnectedAccountRequestAuthCapabilityFile,
} from '@happier-dev/agents/request-auth';
import {
    CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_PATH_ENV,
} from '@happier-dev/plugin-sdk/connected-accounts';
import type {
    QualifiedConnectedAccountPurposeBindingsV1,
} from '@happier-dev/protocol';
import { ConnectedServiceMaterializationBlockedError } from '../materialize/materializeConnectedServicesForSpawn';
import { HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY } from '../connectedServiceChildEnvironment';
import {
    createConnectedAccountPurposeBindingOwner,
} from '../purposeBindings/ConnectedAccountPurposeBindingOwner';
import {
    createConnectedAccountRequestAuthSubjectRegistry,
} from '../requestAuth/ConnectedAccountRequestAuthSubjectRegistry';
import { createExecutionRunConnectedServicesBridge } from './executionRunMaterialization';
import type { CreateExecutionRunConnectedServicesBridgeDeps } from './executionRunMaterialization';
import { createAdoptedExecutionRunRootCleanup } from './createAdoptedExecutionRunRootCleanup';
import { createExecutionRunConnectedServicesRunnerIdentityCapture } from './runnerIdentity';
import { configuration } from '@/configuration';
import type { TrackedSession } from '@/daemon/types';
import { retainExecutionRunState } from '@/daemon/executionRunRegistry';
import { mintSessionTrackingKey, type TrackedSessionMap } from '@/daemon/sessions/sessionTrackingKey';
import { resolveConnectedServiceMaterializedRootDir } from '../materialize/resolveConnectedServiceMaterializedRootDir';
import { logger } from '@/ui/logger';
import { ConnectedServiceRuntimeRegistry } from '../runtimeRegistry/registry';
import { createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator } from '../runtimeAuth/createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator';
import { resolveConnectedServiceAuthForLaunch } from '../resolveConnectedServiceAuthForLaunch';
import { CONNECTED_SERVICE_RUN_BROUGHT_AGENTS_PATH, ConnectedServiceRunMaterializationFailureResponseSchema, ConnectedServiceRunRejectedStartResultSchema } from './materializeContract';
import { RunOwnAgentV1Schema } from '@happier-dev/protocol/sessions/creation/restrictedStartAgentV1';
import { keepSignInsForSessionRuns } from '../sessionGrants/lentConnectedAccounts';
import { CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { resolveExecutionRunPublicBackendId } from '@/agent/runtime/bridges/executionRun/backendTargets';
import { resolveExecutionRunRequesterHome } from '@/agent/runtime/bridges/executionRun/runtime/connectedServicesEnv';
import { getResolvedContributionRegistry } from '@/plugins/projection/registry/builtIn/snapshot';
import { writeProtectedLocalStateFileAtomic } from '@/utils/fs/protectedLocalState';

const fileOpen = vi.hoisted(() => ({
    before: undefined as ((path: unknown) => Promise<void>) | undefined,
    after: undefined as ((path: unknown) => Promise<void>) | undefined,
}));
vi.mock('node:fs/promises', async importOriginal => {
    const fs = await importOriginal<typeof import('node:fs/promises')>();
    return {
        ...fs,
        open: async (...args: Parameters<typeof fs.open>) => {
            await fileOpen.before?.(args[0]);
            const handle = await fs.open(...args);
            await fileOpen.after?.(args[0]);
            return handle;
        },
    };
});

type ResolveAuthForSpawnInput = Parameters<
    CreateExecutionRunConnectedServicesBridgeDeps['resolveAuthForSpawn']
>[0];

const RUN_BINDINGS = {
    v: 2,
    bindingsByServiceId: {
        'openai-codex': { source: 'connected', selection: 'profile', profileId: 'profile_1' },
    },
} as const;

const PERSISTED_RUN_BINDINGS = {
    v: 2,
    bindingsByServiceId: {
        'happier.agent.codex/openai-codex': {
            source: 'connected',
            selection: 'profile',
            profileId: 'profile_1',
        },
    },
} as const;

const MATERIALIZE_INPUT = {
    runId: 'run_abc',
    runnerPid: 4242,
    agentId: 'codex',
    connectedServices: RUN_BINDINGS,
    cwd: '/tmp/project',
} as const;

const REQUEST_AUTH_HTTP_PORT = 42427;

/** The immutable Agent contribution a fixture registry admits, i.e. generation G1. */
const AGENT_CONTRIBUTION_IDENTITY = Object.freeze({
    pluginId: 'happier.agent.codex',
    localId: 'codex',
    sourceCustody: { kind: 'managed' as const, immutableGenerationId: 'gen-1', installSource: 'npm' as const },
});
const UNKNOWN_ACTIVATION_ID = '00000000-0000-4000-8000-000000000000';

const REQUEST_AUTH_CONTRIBUTIONS = {
    agentDefinitionsById: new Map([['codex', {
        identity: {
            pluginId: 'happier.agent.codex',
            localId: 'codex',
        },
        richDefinition: {
            definition: {
                connectedAccounts: [{
                    purpose: 'primary',
                    service: 'openai-codex',
                    materializationKinds: ['httpHeaders'],
                }],
            },
        },
        catalogEntry: {
            connectedAccountRequestAuthUses: [{
                purpose: 'primary',
                materialization: {
                    kind: 'httpHeaders',
                    origin: 'https://api.openai.com',
                    headerNames: ['authorization'],
                },
            }],
        },
    }]]),
} as const;

function createBridge(overrides: Partial<Parameters<typeof createExecutionRunConnectedServicesBridge>[0]> = {}) {
    const cleanupOnExit = vi.fn();
    const resolveAuthForSpawn = vi.fn(async (_input: ResolveAuthForSpawnInput) => ({
        env: { CODEX_HOME: '/materialized/run_abc/codex-home', [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: '[]' },
        cleanupOnFailure: null,
        cleanupOnExit,
        connectedServicesBindings: RUN_BINDINGS,
        targetMaterializedRoot: '/materialized/run_abc/codex',
    }));
    const registerRunTargets = vi.fn();
    const unregisterRunTargets = vi.fn();
    const clearTerminalCleanupReceipt = vi.fn(async () => undefined);
    const runnerIdentity = Object.freeze({ kind: 'tracked-runner' });
    const bridge = createExecutionRunConnectedServicesBridge({
        resolveAuthForSpawn: resolveAuthForSpawn as never,
        registerRunTargets,
        unregisterRunTargets,
        resolveRunMaterializedRoot: () => '/materialized/run_abc/codex',
        createAdoptedRootCleanup: () => null,
        captureRunnerIdentity: () => ({
            identity: runnerIdentity,
            parentSessionId: 'session-1',
            isCurrent: () => true,
        }),
        acquireAgentPurposeContributions: async () => ({
            contributions: { agentDefinitionsById: new Map() },
            isCurrent: () => true,
            release: async () => undefined,
        }),
        purposeBindingOwner: {
            activatePurposeBindings: vi.fn(),
        } as never,
        requestAuthRegistry: {
            activate: vi.fn(),
            retire: vi.fn(),
        } as never,
        resolveRequestAuthHttpPort: () => REQUEST_AUTH_HTTP_PORT,
        createRedactionLease: () => ({
            add: vi.fn(),
            close: vi.fn(),
        }),
        clearTerminalCleanupReceipt,
        ...overrides,
    });
    return {
        bridge,
        resolveAuthForSpawn: overrides.resolveAuthForSpawn ?? resolveAuthForSpawn,
        registerRunTargets,
        unregisterRunTargets,
        clearTerminalCleanupReceipt,
        cleanupOnExit,
        runnerIdentity,
    };
}

describe('createExecutionRunConnectedServicesBridge', () => {
    it('retains the required launch credential cause through the finite Run HTTP boundary', async () => {
        const purpose = { consumer: { pluginId: 'happier.agent.codex', localId: 'codex' }, purpose: 'primary' };
        const service = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
        const { bridge } = createBridge({ resolveAuthForSpawn: async () => {
            assertQualifiedConnectedAccountLaunchUsesProduced({
                snapshot: { purposes: [purpose], bindings: [{ purpose, target: { kind: 'account', account: { service, accountId: 'profile_1' } } }],
                    environmentUses: [{ purpose, serviceRefs: [service], environmentKey: 'REQUIRED_API_KEY' }] },
                producedPurposeKeys: new Set(),
            });
            throw new Error('A missing required credential must refuse launch');
        } });
        const app = createDaemonControlApp({
            getChildren: () => [], machineId: 'machine', stopSession: async () => ({ status: 'not_found' }),
            spawnSession: async () => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED, errorMessage: 'unused' }),
            requestShutdown: () => {}, onHappySessionWebhook: () => {}, controlToken: 'master-token',
            verifyRunMaterializeToken: provided => isValidConnectedServiceRunMaterializeToken(provided, 'master-token'),
            materializeConnectedServicesForExecutionRun: bridge.materialize,
        });
        try {
            const response = await app.inject({ method: 'POST', url: '/connected-service-run/materialize',
                headers: { 'x-happier-daemon-token': deriveConnectedServiceRunMaterializeToken('master-token') },
                payload: { ...MATERIALIZE_INPUT, connectedServices: PERSISTED_RUN_BINDINGS, activationId: randomUUID() } });
            expect(response.statusCode).toBe(403);
            const result: unknown = response.json();
            expect(result).toMatchObject({ ok: false, failureCause: { phase: 'authentication',
                code: 'credential_unavailable', failureReason: 'authentication_required', retryable: false } });
            expect(ConnectedServiceRunMaterializationFailureResponseSchema.parse(result)).toEqual(result);
        } finally { await app.close(); }
    });

    it('retains the profile action-required diagnostic when direct Run materialization is refused', async () => {
        const service = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
        const credentials = { token: 'fixture-home-token', encryption: null };
        const api = await ApiClient.create(credentials);
        const accounts = QualifiedConnectedAccountListResponseV4Schema.parse({ service, accounts: [{
            ref: { service, accountId: 'profile_1' }, status: 'needs_reauth', authenticationModeId: 'oauth',
            revisionSemantics: 'revisioned', credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa',
            configurationReady: true, configurationRevision: null, scopes: [],
        }] });
        const home = vi.spyOn(axios, 'get').mockImplementation(async url => {
            if (new URL(String(url)).pathname === '/v4/connect/qualified/accounts') return { status: 200, data: accounts };
            throw new Error('Profile refusal must precede credential materialization');
        });
        const { bridge, registerRunTargets } = createBridge({
            acquireAgentPurposeContributions: async () => ({
                contributions: REQUEST_AUTH_CONTRIBUTIONS,
                resolveAgentContributionIdentity: async () => AGENT_CONTRIBUTION_IDENTITY,
                isCurrent: () => true, release: async () => undefined,
            }),
            resolveAuthForSpawn: input => resolveConnectedServiceAuthForSpawn({ ...input, api, credentials,
                activateQualifiedPurposeBindings: snapshot => input.activateQualifiedPurposeBindings(snapshot),
                activeServerDir: '/unused-home', baseDir: '/unused-materialization',
            }),
        });
        const app = createDaemonControlApp({
            getChildren: () => [], machineId: 'machine', stopSession: async () => ({ status: 'not_found' }),
            spawnSession: async () => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED, errorMessage: 'unused' }),
            requestShutdown: () => {}, onHappySessionWebhook: () => {}, controlToken: 'master-token',
            verifyRunMaterializeToken: provided => isValidConnectedServiceRunMaterializeToken(provided, 'master-token'),
            materializeConnectedServicesForExecutionRun: bridge.materialize,
        });
        try {
            const response = await app.inject({ method: 'POST', url: '/connected-service-run/materialize',
                headers: { 'x-happier-daemon-token': deriveConnectedServiceRunMaterializeToken('master-token') },
                payload: { ...MATERIALIZE_INPUT, connectedServices: PERSISTED_RUN_BINDINGS, activationId: randomUUID() },
            });
            expect(response.statusCode).toBe(403);
            const result: unknown = response.json();
            expect(result).toMatchObject({ ok: false, uxDiagnostic: {
                code: 'connected_service_credential_reconnect_required', retryable: false,
                serviceId: 'happier.agent.codex/openai-codex', profileId: 'profile_1',
                diagnostics: { reconnectCause: 'listed_needs_reauth' },
            } });
            expect(ConnectedServiceRunMaterializationFailureResponseSchema.parse(result)).toEqual(result);
            expect(registerRunTargets).not.toHaveBeenCalled();
        } finally { await app.close(); home.mockRestore(); }
    });
    it('retains the native checkpoint through credential rematerialization of the exact Run activation', async () => {
        const h = createBridge();
        const first = await h.bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        if (!first.ok) throw new Error(first.errorMessage);
        const second = await h.bridge.materialize({ activationId: randomUUID(), ...MATERIALIZE_INPUT,
            recovery: { activationId: first.activationId, nativeResumeId: 'native-checkpoint' } });
        expect(second.ok).toBe(true);
        expect(h.cleanupOnExit).not.toHaveBeenCalled();
        expect(h.resolveAuthForSpawn).toHaveBeenLastCalledWith(expect.objectContaining({
            vendorResumeId: 'native-checkpoint', resumeReachabilityRequired: true,
        }));
        if (second.ok) await h.bridge.release({ runId: MATERIALIZE_INPUT.runId, runnerPid: MATERIALIZE_INPUT.runnerPid, activationId: second.activationId });
    });
    it.each([true, false])('reports a real terminal root-removal failure at warn and retains cleanup (runner current: %s)', async (runnerCurrent) => {
        const base = await mkdtemp(join(tmpdir(), 'happier-run-cleanup-'));
        const root = resolveConnectedServiceMaterializedRootDir({
            baseDir: base, agentId: MATERIALIZE_INPUT.agentId, materializationKey: MATERIALIZE_INPUT.runId,
        });
        await mkdir(root, { recursive: true });
        // Directory removal and file logging are the system boundaries; root
        // validation, retention and bridge cleanup run their production logic.
        const removeRoot = vi.fn()
            .mockRejectedValueOnce(Object.assign(new Error(`EBUSY: ${root}; accessToken=fixture-private-value`), { code: 'EBUSY' }))
            .mockImplementation(async (path: string) => { await rm(path, { recursive: true, force: true }); });
        const warning = vi.spyOn(logger, 'warn').mockImplementation(() => {});
        const { bridge, clearTerminalCleanupReceipt } = createBridge({
            resolveRunMaterializedRoot: () => root,
            createAdoptedRootCleanup: input => createAdoptedExecutionRunRootCleanup({
                ...input, materializationKey: input.runKey, materializationBaseDir: base, removeRoot,
            }),
            captureRunnerIdentity: () => ({ identity: {}, parentSessionId: 'session-1', isCurrent: () => runnerCurrent }),
        });
        const receipt = {
            v: 1 as const,
            activationId: '33333333-3333-4333-8333-333333333333',
            runKey: MATERIALIZE_INPUT.runId,
            agentId: MATERIALIZE_INPUT.agentId,
        };

        try {
            await expect(bridge.cleanupTerminalMaterialization({
                runId: MATERIALIZE_INPUT.runId,
                runnerPid: MATERIALIZE_INPUT.runnerPid,
                sessionId: 'session-1',
                receipt,
            })).resolves.toBe(false);
            await expect(stat(root)).resolves.toBeDefined();
            expect(warning).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
                runId: MATERIALIZE_INPUT.runId, error: expect.stringContaining('EBUSY'),
            }));
            expect(JSON.stringify(warning.mock.calls)).not.toContain('fixture-private-value');
            expect(JSON.stringify(warning.mock.calls)).not.toContain(root);
            await expect(bridge.cleanupTerminalMaterialization({
                runId: MATERIALIZE_INPUT.runId,
                runnerPid: MATERIALIZE_INPUT.runnerPid,
                sessionId: 'session-1',
                receipt,
            })).resolves.toBe(true);

            await expect(stat(root)).rejects.toMatchObject({ code: 'ENOENT' });
            expect(removeRoot).toHaveBeenCalledTimes(2);
            expect(clearTerminalCleanupReceipt).not.toHaveBeenCalled();
        } finally {
            warning.mockRestore();
            await rm(base, { recursive: true, force: true });
        }
    });

    it.each([
        {
            caseName: 'contributed Agent stays on qualified request-auth authority',
            contributions: REQUEST_AUTH_CONTRIBUTIONS,
            expectsLegacyCompatibility: false,
            parentSessionId: 'session-1',
        },
        {
            caseName: 'detached contributed Agent binds request-auth to its Run without a Session',
            contributions: REQUEST_AUTH_CONTRIBUTIONS,
            expectsLegacyCompatibility: false,
            parentSessionId: null,
        },
        {
            caseName: 'legacy catalog Agent retains service-keyed compatibility',
            contributions: {
                ...REQUEST_AUTH_CONTRIBUTIONS,
                catalogEntriesById: {
                    codex: { connectedServiceIds: ['openai-codex'] as const },
                },
            },
            expectsLegacyCompatibility: true,
            parentSessionId: 'session-1',
        },
    ])('$caseName', async ({
        contributions,
        expectsLegacyCompatibility,
        parentSessionId,
    }) => {
        const materializedRoot = '/materialized/run_abc/codex';
        const capabilityPath = `${materializedRoot}/request-auth/capability.json`;
        const cleanupOrder: string[] = [];
        let activatedRunSubject:
            | Readonly<{ isCurrent(): boolean }>
            | null = null;
        const purposeLease = {
            subjectId: 'execution-run:run_abc/runner:4242/agent:codex',
            isCurrent: () => activatedRunSubject?.isCurrent() ?? true,
            resolvePurposeBinding: vi.fn(() => ({
                purpose: {
                    consumer: {
                        pluginId: 'happier.agent.codex',
                        localId: 'codex',
                    },
                    purpose: 'primary',
                },
                target: {
                    kind: 'account',
                    account: {
                        service: {
                            pluginId: 'happier.agent.codex',
                            localId: 'openai-codex',
                        },
                        accountId: 'profile_1',
                    },
                },
            })),
            listPurposeBindings: vi.fn(() => []),
            dispose: vi.fn(() => {
                cleanupOrder.push('purpose');
            }),
        };
        const activatePurposeBindings = vi.fn((input) => {
            activatedRunSubject = input.subject;
            return { lease: purposeLease };
        });
        const capturedSubject:
            { current:
            | Readonly<{
                subjectId: string;
                legacyServiceKeyedCompatibility?: true;
                isCurrent(): boolean;
                resolvePurposeUse(rawPurpose: unknown): unknown;
            }>
            | null } = { current: null };
        const requestAuthRegistry = {
            activate: vi.fn(async ({ subject }) => {
                capturedSubject.current = subject;
                expect(subject.subjectId).toBe(
                    purposeLease.subjectId,
                );
                return {
                    path: capabilityPath,
                    materializationId: 'run_abc',
                    subjectScopeDigest: 'a'.repeat(64),
                    capabilityDigest: 'b'.repeat(64),
                };
            }),
            retire: vi.fn(async () => {
                cleanupOrder.push('capability');
            }),
        };
        const cleanupOnExit = vi.fn(() => {
            cleanupOrder.push('filesystem');
        });
        const resolveAuthForSpawn = vi.fn(async (input) => {
            const qualifiedPurposeBindingSnapshot =
                input.resolveQualifiedPurposeBindingSnapshot(RUN_BINDINGS);
            const requestAuthPurposeBindings =
                qualifiedPurposeBindingSnapshot?.bindings ?? [];
            return {
                env: {
                    CODEX_HOME: '/materialized/run_abc/codex-home',
                    [CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_PATH_ENV]:
                        capabilityPath,
                },
                cleanupOnFailure: null,
                cleanupOnExit,
                connectedServicesBindings: RUN_BINDINGS,
                targetMaterializedRoot: materializedRoot,
                requestAuthMaterializedRoot: materializedRoot,
                requestAuthPurposeBindings,
                qualifiedPurposeBindingSnapshot,
            };
        });
        let generationCurrent = true;
        const { bridge } = createBridge({
            captureRunnerIdentity: () => ({ identity: contributions, parentSessionId, isCurrent: () => true }),
            resolveAuthForSpawn: resolveAuthForSpawn as never,
            acquireAgentPurposeContributions: async () => ({
                contributions,
                isCurrent: () => generationCurrent,
                release: async () => undefined,
            }),
            purposeBindingOwner: {
                activatePurposeBindings,
            } as never,
            requestAuthRegistry: requestAuthRegistry as never,
        });

        const result = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });

        expect(result).toMatchObject({
            ok: true,
            env: {
                [CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_PATH_ENV]:
                    capabilityPath,
            },
        });
        expect(activatePurposeBindings).toHaveBeenCalledWith({
            subject: expect.objectContaining({
                kind: 'execution_run',
                runId: 'run_abc',
                runnerPid: 4242,
                agentId: 'codex',
                isCurrent: expect.any(Function),
            }),
            purposes: [{
                consumer: {
                    pluginId: 'happier.agent.codex',
                    localId: 'codex',
                },
                purpose: 'primary',
            }],
            bindings: [expect.objectContaining({
                target: expect.objectContaining({ kind: 'account' }),
            })],
        }, { parentSessionId });
        if (parentSessionId === null) expect(capturedSubject.current).not.toHaveProperty('parentSessionId');
        // A refused request of this Run is not one of its parent Session's.
        expect(capturedSubject.current).not.toHaveProperty('modelSourceSessionId');
        expect(requestAuthRegistry.activate).toHaveBeenCalledWith({
            subject: expect.objectContaining({
                subjectId: purposeLease.subjectId,
            }),
            materializedRootDir: materializedRoot,
            materializationId: 'run_abc',
            httpPort: REQUEST_AUTH_HTTP_PORT,
        });
        if (expectsLegacyCompatibility) {
            expect(
                capturedSubject.current?.legacyServiceKeyedCompatibility,
            ).toBe(true);
        } else {
            expect(capturedSubject.current).not.toHaveProperty(
                'legacyServiceKeyedCompatibility',
            );
        }
        expect(capturedSubject.current?.resolvePurposeUse({
            consumer: {
                pluginId: 'happier.agent.codex',
                localId: 'codex',
            },
            purpose: 'primary',
        })).toMatchObject({
            binding: {
                target: {
                    kind: 'account',
                },
            },
        });
        generationCurrent = false;
        expect(capturedSubject.current?.isCurrent()).toBe(false);

        if (!result.ok) throw new Error('expected materialization to succeed');
        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: result.activationId,
        }))
            .resolves.toEqual({ ok: true, released: true });
        expect(purposeLease.dispose).toHaveBeenCalledOnce();
        expect(requestAuthRegistry.retire).toHaveBeenCalledOnce();
        expect(cleanupOrder).toEqual([
            'purpose',
            'capability',
            'filesystem',
        ]);
    });

    it('preserves native run environment while snapshotting the declared purpose as explicitly unbound', async () => {
        const nativeBindings = {
            v: 2 as const,
            bindingsByServiceId: {
                'openai-codex': { source: 'native' as const },
            },
        };
        const activatePurposeBindings = vi.fn(() => ({ lease: {
            subjectId: 'execution-run:run_abc/runner:4242/agent:codex',
            isCurrent: () => true,
            resolvePurposeBinding: () => null,
            listPurposeBindings: () => [],
            dispose: vi.fn(),
        } }));
        const requestAuthRegistry = {
            activate: vi.fn(),
            retire: vi.fn(),
        };
        const resolveAuthForSpawn = vi.fn(async (input) => {
            const qualifiedPurposeBindingSnapshot =
                input.resolveQualifiedPurposeBindingSnapshot(nativeBindings);
            expect(qualifiedPurposeBindingSnapshot?.bindings).toEqual([]);
            return {
                env: { NATIVE_AGENT_ENV: 'unchanged' },
                cleanupOnFailure: null,
                cleanupOnExit: vi.fn(),
                connectedServicesBindings: nativeBindings,
                targetMaterializedRoot: null,
                requestAuthPurposeBindings: [],
                qualifiedPurposeBindingSnapshot,
            };
        });
        const { bridge } = createBridge({
            resolveAuthForSpawn: resolveAuthForSpawn as never,
            acquireAgentPurposeContributions: async () => ({
                contributions: REQUEST_AUTH_CONTRIBUTIONS,
                isCurrent: () => true,
                release: async () => undefined,
            }),
            purposeBindingOwner: {
                activatePurposeBindings,
            } as never,
            requestAuthRegistry: requestAuthRegistry as never,
        });

        const result = await bridge.materialize({ activationId: randomUUID(),
            ...MATERIALIZE_INPUT,
            connectedServices: nativeBindings,
        });

        expect(result).toMatchObject({
            ok: true,
            env: { NATIVE_AGENT_ENV: 'unchanged' },
        });
        expect(activatePurposeBindings).toHaveBeenCalledWith({
            subject: expect.objectContaining({
                kind: 'execution_run',
                runId: 'run_abc',
                runnerPid: 4242,
                agentId: 'codex',
            }),
            purposes: [{
                consumer: {
                    pluginId: 'happier.agent.codex',
                    localId: 'codex',
                },
                purpose: 'primary',
            }],
            bindings: [],
        }, { parentSessionId: 'session-1' });
        expect(requestAuthRegistry.activate).not.toHaveBeenCalled();
    });

    it('resolves via the canonical spawn-auth owner with a run-scoped key and registers run targets', async () => {
        const { bridge, resolveAuthForSpawn, registerRunTargets } = createBridge();

        const result = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });

        expect(result.ok).toBe(true);
        if (!result.ok) throw new Error('expected ok');
        expect(result.env.CODEX_HOME).toBe('/materialized/run_abc/codex-home');
        expect(result.registration).toEqual({
            v: 1,
            activationId: result.activationId,
            runKey: 'run_abc',
            agentId: 'codex',
            materializationKey: 'run_abc',
            connectedServicesBindings: RUN_BINDINGS,
            connectedServiceSelectionsEnv: {
                [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: '[]',
            },
            sessionDirectory: '/tmp/project',
            materializedRoot: '/materialized/run_abc/codex',
        });
        expect(JSON.stringify(result.registration)).not.toContain('codex-home');
        expect(resolveAuthForSpawn).toHaveBeenCalledTimes(1);
        expect(resolveAuthForSpawn).toHaveBeenCalledWith(expect.objectContaining({
            agentId: 'codex',
            materializationKey: 'run_abc',
            connectedServicesBindingsRaw: RUN_BINDINGS,
        }));
        expect(registerRunTargets).toHaveBeenCalledWith({
            runKey: 'run_abc',
            runnerPid: 4242,
            agentId: 'codex',
            materializationKey: 'run_abc',
            connectedServicesBindingsRaw: RUN_BINDINGS,
            sessionDirectory: '/tmp/project',
            sessionId: 'session-1',
            connectedServiceSelectionsEnv: expect.objectContaining({
                [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: '[]',
            }),
        });
    });

    it('returns the materializations\' own secret set to the Run process that writes the Agent\'s results', async () => {
        const { bridge } = createBridge({ resolveAuthForSpawn: (async () => ({
            env: { CODEX_HOME: '/materialized/run_abc/codex-home', [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: '[]' },
            secretValues: ['run-access-secret'],
            cleanupOnFailure: null, cleanupOnExit: vi.fn(), connectedServicesBindings: RUN_BINDINGS,
            targetMaterializedRoot: '/materialized/run_abc/codex',
        })) as never });
        const result = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        expect(result).toMatchObject({ ok: true, secretValues: ['run-access-secret'] });
        expect(JSON.stringify(result.ok ? result.registration : null)).not.toContain('run-access-secret');
    });

    it('fails closed when the agent id is not a catalog agent (no resolver call)', async () => {
        const { bridge, resolveAuthForSpawn, registerRunTargets } = createBridge();

        const result = await bridge.materialize({ activationId: randomUUID(), ...MATERIALIZE_INPUT, agentId: 'not-a-real-agent' });

        expect(result.ok).toBe(false);
        expect(resolveAuthForSpawn).not.toHaveBeenCalled();
        expect(registerRunTargets).not.toHaveBeenCalled();
    });

    it('preserves quota refusal evidence in the materialized Run', async () => {
        const service = { pluginId: 'happier.agent.codex', localId: 'openai-codex' } as const;
        const serviceId = 'happier.agent.codex/openai-codex';
        const credentials = { token: 'fixture-home-token', encryption: null };
        const api = await ApiClient.create(credentials);
        const group = QualifiedConnectedAccountGroupV4Schema.parse({
            v: 1, ref: { service, groupId: 'pool' }, incarnation: 'pool-row', displayName: 'Pool',
            policy: { autoSwitch: true, preTurnProbeMode: 'never' }, activeConnectedAccountId: 'first', generation: 7,
            runtimeStateRevision: 0, state: {}, createdAt: 1, updatedAt: 1,
            members: ['first', 'second'].map((connectedAccountId, priority) => ({
                v: 1, connectedAccountId, priority, enabled: true,
                state: { quotaExhaustedUntilMs: 60_000 }, createdAt: 1, updatedAt: 1,
            })),
        });
        const accounts = QualifiedConnectedAccountListResponseV4Schema.parse({ service,
            accounts: ['first', 'second'].map(accountId => ({
                ref: { service, accountId }, status: 'connected', authenticationModeId: 'oauth',
                revisionSemantics: 'revisioned', credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa',
                configurationReady: true, configurationRevision: null, scopes: [],
            })),
        });
        // Only Home HTTP is substituted. Group selection,
        // spawn resolution and materializer failure projection stay real.
        const home = vi.spyOn(axios, 'get').mockImplementation(async url => {
            const path = new URL(String(url)).pathname;
            if (path === '/v4/connect/qualified/group') return { status: 200, data: { group } };
            if (path === '/v4/connect/qualified/accounts') return { status: 200, data: accounts };
            throw new Error(`Unexpected Home read: ${path}`);
        });
        const unexpected = async (): Promise<never> => { throw new Error('Quota refusal must precede credential materialization'); };
        const purposes = createConnectedAccountPurposeBindingOwner({
            store: { read: async () => ({ v: 1, bindings: [] }), update: async mutate => mutate({ v: 1, bindings: [] }),
                subscribe: () => ({ dispose() {} }) },
            selectTarget: unexpected, resolveTarget: unexpected, materializeAccount: unexpected,
            projectTargetAccounts: unexpected, assertTargetAccountMaterializable: unexpected,
        });
        const registry = new ConnectedServiceRuntimeRegistry();
        const { bridge } = createBridge({
            acquireAgentPurposeContributions: async () => ({
                contributions: REQUEST_AUTH_CONTRIBUTIONS,
                isCurrent: () => true, release: async () => undefined,
            }),
            purposeBindingOwner: { activatePurposeBindings: async input => ({ lease: await purposes.activatePurposeBindings(input) }) },
            requestAuthRegistry: createConnectedAccountRequestAuthSubjectRegistry(),
            registerRunTargets: input => { registry.registerRunTarget({ ...input, pid: input.runnerPid }); },
            unregisterRunTargets: runKey => { registry.unregisterRunKey(runKey); },
            resolveAuthForSpawn: input => resolveConnectedServiceAuthForLaunch({ ...input, api, credentials,
                activateQualifiedPurposeBindings: snapshot => input.activateQualifiedPurposeBindings(snapshot),
                activeServerDir: '/unused-home', baseDir: '/unused-materialization', nowMs: () => 1_000,
            }, async selection => createDaemonQualifiedConnectedAccountAuthGroupSwitchCoordinator({
                token: credentials.token, nowMs: () => 1_000,
                applyGeneration: selection.applyGeneration,
            })),
        });
        const runId = `quota-refusal-${randomUUID()}`;
        try {
            const result = await bridge.materialize({ ...MATERIALIZE_INPUT, runId, activationId: randomUUID(),
                connectedServices: { v: 2, bindingsByServiceId: {
                    [serviceId]: { source: 'connected', selection: 'group', groupId: 'pool' },
                } },
            });
            expect(result).toMatchObject({ ok: false, errorCode: 'no_eligible_member',
                failureCause: { code: 'usage_limit', phase: 'client_start', failureReason: 'usage_limit' } });
            expect(ConnectedServiceRunMaterializationFailureResponseSchema.parse(result)).toEqual(result);
            expect(ConnectedServiceRunRejectedStartResultSchema.parse(result)).toEqual(result);
            expect(registry.getRunTargetByRunKey(runId)).toBeNull();
        } finally {
            home.mockRestore();
        }
    });

    it('maps blocked materialization to a fail-closed blocked result', async () => {
        const { bridge, registerRunTargets } = createBridge({
            resolveAuthForSpawn: (async () => {
                throw new ConnectedServiceMaterializationBlockedError([{
                    code: 'connected_service_credential_missing',
                    providerId: 'openai',
                    serviceId: 'openai-codex',
                    reason: 'credential missing',
                    severity: 'error',
                }] as never);
            }) as never,
        });

        const result = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });

        expect(result).toMatchObject({
            ok: false,
            errorCode: 'connected_service_run_materialization_blocked',
        });
        expect(registerRunTargets).not.toHaveBeenCalled();
    });

    it.each([
        { conversationGone: true, errorCode: 'provider_session_state_unavailable_for_resume' },
        // A failed or unimplemented check proves nothing about the conversation, so it is an ordinary refusal.
        { conversationGone: false, errorCode: 'connected_service_run_materialization_blocked' },
    ])('maps a resume refusal with conversationGone=$conversationGone to $errorCode', async ({ conversationGone, errorCode }) => {
        const { bridge, registerRunTargets } = createBridge({
            resolveAuthForSpawn: (async () => {
                throw new ConnectedServiceSpawnResumeUnreachableError({ agentId: 'codex', vendorResumeId: 'native-session',
                    cwd: '/tmp/project', targetMaterializedRoot: null,
                    reason: conversationGone ? 'codex_session_file_not_found' : 'resume_reachability_check_failed', conversationGone });
            }) as never,
        });

        const result = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });

        expect(result).toMatchObject({ ok: false, errorCode });
        expect(registerRunTargets).not.toHaveBeenCalled();
    });

    it('fails closed when the resolver resolves no connected auth for a connected selection', async () => {
        const { bridge } = createBridge({ resolveAuthForSpawn: (async () => null) as never });

        const result = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });

        expect(result).toMatchObject({
            ok: false,
            errorCode: 'connected_service_run_materialization_blocked',
        });
    });

    it('release unregisters run targets and runs the retained cleanup exactly once', async () => {
        const {
            bridge,
            unregisterRunTargets,
            cleanupOnExit,
            clearTerminalCleanupReceipt,
        } = createBridge();

        const result = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        if (!result.ok) throw new Error('expected materialization to succeed');
        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: result.activationId,
        }))
            .resolves.toEqual({ ok: true, released: true });
        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: result.activationId,
        }))
            .resolves.toEqual({ ok: true, released: false });

        expect(unregisterRunTargets).toHaveBeenCalledWith('run_abc');
        expect(cleanupOnExit).toHaveBeenCalledTimes(1);
        expect(clearTerminalCleanupReceipt).toHaveBeenCalledOnce();
        expect(clearTerminalCleanupReceipt).toHaveBeenCalledWith('run_abc');
    });

    it('does not let a stale runner PID release the current run authority or targets', async () => {
        const { bridge, unregisterRunTargets, cleanupOnExit } = createBridge();

        const result = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        if (!result.ok) throw new Error('expected materialization to succeed');
        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 9999,
            activationId: result.activationId,
        }))
            .resolves.toEqual({ ok: true, released: false });

        expect(unregisterRunTargets).not.toHaveBeenCalled();
        expect(cleanupOnExit).not.toHaveBeenCalled();
        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: result.activationId,
        }))
            .resolves.toEqual({ ok: true, released: true });
    });

    it('retires only the exact tracked runner identity observed at parent exit', async () => {
        const {
            bridge,
            runnerIdentity,
            unregisterRunTargets,
            cleanupOnExit,
        } = createBridge();
        const result = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        if (!result.ok) throw new Error('expected materialization to succeed');

        await bridge.releaseForRunnerExit({
            runnerPid: 4242,
            runnerIdentity: Object.freeze({ kind: 'replacement-runner' }),
        });
        expect(unregisterRunTargets).not.toHaveBeenCalled();
        expect(cleanupOnExit).not.toHaveBeenCalled();

        await bridge.releaseForRunnerExit({
            runnerPid: 4242,
            runnerIdentity,
        });
        expect(unregisterRunTargets).toHaveBeenCalledWith('run_abc');
        expect(cleanupOnExit).toHaveBeenCalledOnce();
        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: result.activationId,
        }))
            .resolves.toEqual({ ok: true, released: false });
    });

    it.each(['agent', 'engine', 'guest side question'] as const)('isolates a hosted Session\'s %s Run authority', async runtime => {
        // Two Sessions in one session host share its pid; each Run belongs to the Session that started it.
        const hostPid = 4242;
        const home = await mkdtemp(join(tmpdir(), 'happier-hosted-run-authority-'));
        const originalHome = Object.getOwnPropertyDescriptor(configuration, 'happyHomeDir')!;
        Object.defineProperty(configuration, 'happyHomeDir', { ...originalHome, value: home });
        try {
            const hosted = (sessionId: string): TrackedSession => ({
                trackingKey: mintSessionTrackingKey(), pid: hostPid, sessionRunnerPid: hostPid,
                processStartTimeMs: 1, startedBy: 'daemon', happySessionId: sessionId,
            });
            const sessionA = hosted('session-a');
            const sessionB = hosted('session-b');
            const trackedSessionsByKey: TrackedSessionMap = new Map([sessionA, sessionB].map(tracked => [tracked.trackingKey, tracked]));
            const guest = runtime === 'guest side question';
            await retainExecutionRunState({ runId: 'run_abc', callId: 'call', sidechainId: 'side', sessionId: 'session-b', depth: 0,
                intent: guest ? 'side_question' : 'review', backendTarget: { kind: 'builtInAgent', agentId: runtime === 'engine' ? 'deepsec' : 'codex' },
                backendId: runtime === 'engine' ? 'deepsec' : 'codex', instructions: 'Review',
                ...(runtime === 'engine' ? { launch: { runnerAgentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } } } : {}),
                ...(guest ? { requesterWorkAttributionV1: { accountId: 'guest', serverId: 'home',
                    machineId: 'machine-test', installationId: 'installation-test' } } : {}),
                permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'request_response',
                status: 'running', startedAtMs: 1 });
            const { bridge, unregisterRunTargets, cleanupOnExit } = createBridge({
                captureRunnerIdentity: createExecutionRunConnectedServicesRunnerIdentityCapture({
                    machineId: 'machine-test', serverId: 'home', externalActionAccountId: 'installed',
                    trackedSessionsByKey, getApiMachineForSessions: () => null, isCurrent: () => true,
                }),
            });
            const result = await bridge.materialize({ ...MATERIALIZE_INPUT, runnerPid: hostPid, activationId: randomUUID() });
            expect(result.ok).toBe(true);

            await bridge.releaseForRunnerExit({ runnerPid: hostPid, runnerIdentity: sessionA });
            expect(unregisterRunTargets).not.toHaveBeenCalled();
            expect(cleanupOnExit).not.toHaveBeenCalled();

            await bridge.releaseForRunnerExit({ runnerPid: hostPid, runnerIdentity: sessionB });
            expect(cleanupOnExit).toHaveBeenCalledOnce();
        } finally {
            Object.defineProperty(configuration, 'happyHomeDir', originalHome);
            await rm(home, { recursive: true, force: true });
        }
    });

    it.each([
        { asks: 'their Session', sessionId: 'guest-session', definitionId: 'mine', gets: true },
        { asks: 'their Session for another Agent', sessionId: 'guest-session', definitionId: 'other', gets: false },
        { asks: 'the Session of somebody else in the same process', sessionId: 'owner-session', definitionId: 'mine', gets: false },
    ])("hands the own Agent a guest's device sent, with its key, to a Run of $asks: $gets", async ({ sessionId, definitionId, gets }) => {
        const home = await mkdtemp(join(tmpdir(), 'happier-run-own-agent-'));
        const originalHome = Object.getOwnPropertyDescriptor(configuration, 'happyHomeDir')!;
        Object.defineProperty(configuration, 'happyHomeDir', { ...originalHome, value: home });
        try {
            const runnerPid = 4242;
            const [guest, owner] = (['guest', 'owner'] as const).map((accountId): TrackedSession => ({
                trackingKey: mintSessionTrackingKey(), pid: runnerPid, sessionRunnerPid: runnerPid, processStartTimeMs: 1, startedBy: 'daemon',
                happySessionId: `${accountId}-session`, requesterWorkAttributionV1: { serverId: 'home', accountId, machineId: 'machine', installationId: 'installation' } }));
            const mine = RunOwnAgentV1Schema.parse({ definition: { id: 'mine', name: 'mine', title: 'Mine', launch: { kind: 'command', command: '/guest/mine' },
                env: {}, createdAt: 1, updatedAt: 1 }, secretEnvironment: { KEY: 'mine-key' } });
            // The start names the Session it is for.
            for (const tracked of [guest!, owner!]) keepSignInsForSessionRuns(tracked, 'guest', { accounts: [], ownAgents: [mine] });
            await retainExecutionRunState({ runId: 'run_abc', callId: 'call', sidechainId: 'side', sessionId, depth: 0, intent: 'delegate',
                backendTarget: { kind: 'configuredAcpBackend', backendId: 'mine' }, backendId: 'mine', instructions: 'Inspect', permissionMode: 'read_only',
                retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response', status: 'running', startedAtMs: 1 });
            const { bridge } = createBridge({ captureRunnerIdentity: createExecutionRunConnectedServicesRunnerIdentityCapture({
                machineId: 'machine', serverId: 'home', externalActionAccountId: 'owner', trackedSessionsByKey: new Map([guest!, owner!].map(tracked => [tracked.trackingKey, tracked])),
                getApiMachineForSessions: () => null, isCurrent: () => true }) });
            const app = createDaemonControlApp({ getChildren: () => [], machineId: 'machine', stopSession: async () => ({ status: 'not_found' }),
                spawnSession: async () => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED, errorMessage: 'unused' }),
                requestShutdown: () => {}, onHappySessionWebhook: () => {}, controlToken: 'master-token',
                verifyRunMaterializeToken: provided => isValidConnectedServiceRunMaterializeToken(provided, 'master-token'),
                readBroughtAgentsForExecutionRun: bridge.readBroughtAgents });
            try {
                const ask = async (token: string) => await app.inject({ method: 'POST', url: CONNECTED_SERVICE_RUN_BROUGHT_AGENTS_PATH,
                    headers: { 'x-happier-daemon-token': token }, payload: { runId: 'run_abc', runnerPid, definitionId } });
                expect((await ask('another-token')).statusCode).toBe(401);
                expect((await ask(deriveConnectedServiceRunMaterializeToken('master-token'))).json())
                    .toEqual({ brought: gets ? { accountId: 'guest', agents: [mine] } : null });
                // Not finding this Run's process is another answer than holding no Agent for it.
                expect((await app.inject({ method: 'POST', url: CONNECTED_SERVICE_RUN_BROUGHT_AGENTS_PATH, headers: { 'x-happier-daemon-token': deriveConnectedServiceRunMaterializeToken('master-token') },
                    payload: { runId: 'run_abc', runnerPid: runnerPid + 1, definitionId } })).json()).toMatchObject({ ok: false, errorCode: 'connected_service_run_materialization_blocked' });
            } finally { await app.close(); }
        } finally {
            Object.defineProperty(configuration, 'happyHomeDir', originalHome);
            await rm(home, { recursive: true, force: true });
        }
    });

    it.each([
        { run: 'their own Agent', backendTarget: { kind: 'configuredAcpBackend' as const, backendId: 'mine' }, runnerAgentTarget: undefined, ok: true },
        { run: 'a Review by their own Agent', backendTarget: { kind: 'builtInAgent' as const, agentId: 'deepsec' }, ok: true,
            runnerAgentTarget: { kind: 'agent' as const, identity: CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1, definitionId: 'mine' } },
        { run: 'Codex', backendTarget: { kind: 'builtInAgent' as const, agentId: 'codex' }, runnerAgentTarget: undefined, ok: false },
    ])("opens a home of its own for a guest's own Agent in the Run of $run: $ok", async ({ backendTarget, runnerAgentTarget, ok }) => {
        const home = await mkdtemp(join(tmpdir(), 'happier-run-own-agent-home-'));
        const originalHome = Object.getOwnPropertyDescriptor(configuration, 'happyHomeDir')!;
        Object.defineProperty(configuration, 'happyHomeDir', { ...originalHome, value: home });
        try {
            await retainExecutionRunState({ runId: 'run_abc', callId: 'call', sidechainId: 'side', sessionId: null, depth: 0, intent: 'delegate',
                backendTarget, backendId: resolveExecutionRunPublicBackendId(backendTarget), ...(runnerAgentTarget ? { launch: { runnerAgentTarget } } : {}),
                instructions: 'Inspect', permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response', status: 'running', startedAtMs: 1 });
            const { bridge } = createBridge({ captureRunnerIdentity: async () => ({ identity: {}, parentSessionId: null, isCurrent: () => true }),
                prepareRequesterHome: async () => ({ env: { HOME: '/guest-home' }, cleanupOnFailure: null, cleanupOnExit: null, targetMaterializedRoot: '/guest-home' }) });
            const [agentId] = [...getResolvedContributionRegistry().agentDefinitionsById.values()]
                .flatMap(agent => agent.identity?.pluginId === CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1.pluginId ? [agent.id] : []);
            const result = await bridge.materialize({ runId: 'run_abc', runnerPid: 4242, agentId: agentId!, cwd: home, activationId: randomUUID(), requesterHome: true, connectedServices: { v: 2, bindingsByServiceId: {} } });
            expect(result, JSON.stringify(result)).toMatchObject({ ok });
        } finally {
            Object.defineProperty(configuration, 'happyHomeDir', originalHome);
            await rm(home, { recursive: true, force: true });
        }
    });

    it('opens the guest Run home while its Session host publishes retained checkpoints', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'happier-guest-run-checkpoint-'));
        const originalKey = Object.getOwnPropertyDescriptor(configuration, 'deviceLocalSecretKeyFile')!;
        const originalHome = Object.getOwnPropertyDescriptor(configuration, 'happyHomeDir')!;
        Object.defineProperty(configuration, 'happyHomeDir', { ...originalHome, value: directory });
        Object.defineProperty(configuration, 'deviceLocalSecretKeyFile', { ...originalKey, value: join(directory, 'key.json') });
        try {
            const runnerPid = MATERIALIZE_INPUT.runnerPid;
            const requesterWorkAttributionV1 = { serverId: 'home', accountId: 'guest', machineId: 'machine', installationId: 'installation' };
            const guest: TrackedSession = {
                trackingKey: mintSessionTrackingKey(), pid: runnerPid, sessionRunnerPid: runnerPid, processStartTimeMs: 1,
                startedBy: 'daemon', happySessionId: 'guest-session', requesterWorkAttributionV1,
            };
            const state = { runId: 'run_abc', callId: 'call', sidechainId: 'side', sessionId: 'guest-session', depth: 0,
                intent: 'agent', backendTarget: { kind: 'builtInAgent', agentId: 'claude' }, backendId: 'claude', instructions: 'Inspect',
                permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'request_response',
                status: 'running', startedAtMs: 1, requesterWorkAttributionV1 } as const;
            await retainExecutionRunState(state);
            const [entry] = (await readdir(directory, { recursive: true, withFileTypes: true }))
                .filter(entry => entry.isFile() && entry.name.endsWith('.sealed'));
            expect(entry).toBeDefined();
            const retainedPath = join(entry!.parentPath, entry!.name);
            const firstCheckpoint = await readFile(retainedPath);
            await retainExecutionRunState({ ...state, summary: 'Session host checkpoint' });
            const nextCheckpoint = `${retainedPath}.checkpoint`;
            const laterCheckpoint = `${retainedPath}.later-checkpoint`;
            await writeProtectedLocalStateFileAtomic(nextCheckpoint, await readFile(retainedPath));
            await writeProtectedLocalStateFileAtomic(laterCheckpoint, await readFile(retainedPath));
            // Replace the writer's observed inode so the daemon reads from disk, as it does across processes.
            await writeProtectedLocalStateFileAtomic(retainedPath, firstCheckpoint);
            const published: string[] = [];
            const publishOnce = (checkpoint: string) => async (path: unknown) => {
                if (path !== retainedPath || published.includes(checkpoint)) return;
                published.push(checkpoint);
                await rename(checkpoint, retainedPath);
            };
            fileOpen.before = publishOnce(nextCheckpoint);
            fileOpen.after = publishOnce(laterCheckpoint);
            const { bridge } = createBridge({
                captureRunnerIdentity: createExecutionRunConnectedServicesRunnerIdentityCapture({
                    machineId: 'machine', serverId: 'home', externalActionAccountId: 'owner',
                    trackedSessionsByKey: new Map([[guest.trackingKey, guest]]), getApiMachineForSessions: () => null, isCurrent: () => true,
                }),
                prepareRequesterHome: async () => ({ env: { CLAUDE_CONFIG_DIR: '/guest-home' },
                    cleanupOnFailure: null, cleanupOnExit: null, targetMaterializedRoot: '/guest-home' }),
            });
            const app = createDaemonControlApp({
                getChildren: () => [], machineId: 'machine', stopSession: async () => ({ status: 'not_found' }),
                spawnSession: async () => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED, errorMessage: 'unused' }),
                requestShutdown: () => {}, onHappySessionWebhook: () => {}, controlToken: 'master-token',
                verifyRunMaterializeToken: provided => isValidConnectedServiceRunMaterializeToken(provided, 'master-token'),
                materializeConnectedServicesForExecutionRun: bridge.materialize,
            });
            try {
                const response = await app.inject({ method: 'POST', url: '/connected-service-run/materialize',
                    headers: { 'x-happier-daemon-token': deriveConnectedServiceRunMaterializeToken('master-token') },
                    payload: { ...MATERIALIZE_INPUT, agentId: 'claude', cwd: directory, activationId: randomUUID(),
                        requesterHome: true, connectedServices: { v: 2, bindingsByServiceId: {} } } });
                expect(published).toEqual([nextCheckpoint, laterCheckpoint]);
                expect(response.json(), response.body).toMatchObject({ ok: true, result: { env: { CLAUDE_CONFIG_DIR: '/guest-home' } } });
            } finally { await app.close(); }
        } finally {
            fileOpen.before = undefined;
            fileOpen.after = undefined;
            Object.defineProperty(configuration, 'deviceLocalSecretKeyFile', originalKey);
            Object.defineProperty(configuration, 'happyHomeDir', originalHome);
            await rm(directory, { recursive: true, force: true });
        }
    });

    it('reports unreadable retained Run state as unavailable before materializing credentials', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'happier-run-state-unavailable-'));
        const originalKey = Object.getOwnPropertyDescriptor(configuration, 'deviceLocalSecretKeyFile')!;
        const originalHome = Object.getOwnPropertyDescriptor(configuration, 'happyHomeDir')!;
        Object.defineProperty(configuration, 'happyHomeDir', { ...originalHome, value: directory });
        Object.defineProperty(configuration, 'deviceLocalSecretKeyFile', { ...originalKey, value: join(directory, 'key.json') });
        try {
            await retainExecutionRunState({ runId: 'run_abc', callId: 'call', sidechainId: 'side', sessionId: 'session-a', depth: 0,
                intent: 'review', backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, backendId: 'codex', instructions: 'Review',
                permissionMode: 'read_only', retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'request_response',
                status: 'running', startedAtMs: 1 });
            // The saved state is still there, but the key that opens it can no longer be read.
            Object.defineProperty(configuration, 'deviceLocalSecretKeyFile', { ...originalKey, value: directory });
            const { bridge, registerRunTargets } = createBridge({
                captureRunnerIdentity: createExecutionRunConnectedServicesRunnerIdentityCapture({
                    machineId: 'machine-test', trackedSessionsByKey: new Map(), getApiMachineForSessions: () => null,
                    isCurrent: () => true,
                }),
            });
            const app = createDaemonControlApp({
                getChildren: () => [], machineId: 'machine-test', stopSession: async () => ({ status: 'not_found' }),
                spawnSession: async () => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED, errorMessage: 'unused' }),
                requestShutdown: () => {}, onHappySessionWebhook: () => {}, controlToken: 'master-token',
                verifyRunMaterializeToken: provided => isValidConnectedServiceRunMaterializeToken(provided, 'master-token'),
                materializeConnectedServicesForExecutionRun: bridge.materialize,
            });
            try {
                const response = await app.inject({ method: 'POST', url: '/connected-service-run/materialize',
                    headers: { 'x-happier-daemon-token': deriveConnectedServiceRunMaterializeToken('master-token') },
                    payload: { ...MATERIALIZE_INPUT, connectedServices: PERSISTED_RUN_BINDINGS, activationId: randomUUID() } });
                const result = ConnectedServiceRunMaterializationFailureResponseSchema.parse(response.json());
                expect(result).toMatchObject({ ok: false, errorCode: 'connected_service_run_materialization_unavailable',
                    failureCause: { phase: 'authentication', retryable: true,
                        actionCause: { phase: 'connected_service.execution_run.retained_state_read' } } });
                expect(response.body).not.toContain(directory);
                expect(registerRunTargets).not.toHaveBeenCalled();
                await expect(resolveExecutionRunRequesterHome({
                    runId: MATERIALIZE_INPUT.runId, agentId: MATERIALIZE_INPUT.agentId, cwd: directory,
                    deps: {
                        runnerPid: MATERIALIZE_INPUT.runnerPid,
                        release: async () => ({ ok: true }),
                        requestMaterialization: async request => {
                            const reply = await app.inject({ method: 'POST', url: '/connected-service-run/materialize',
                                headers: { 'x-happier-daemon-token': deriveConnectedServiceRunMaterializeToken('master-token') },
                                payload: { ...request, activationId: randomUUID() } });
                            return ConnectedServiceRunMaterializationFailureResponseSchema.parse(reply.json());
                        },
                    },
                })).rejects.toMatchObject({ errorCode: result.errorCode, details: { failureCause: result.failureCause } });
            } finally { await app.close(); }
        } finally {
            Object.defineProperty(configuration, 'deviceLocalSecretKeyFile', originalKey);
            Object.defineProperty(configuration, 'happyHomeDir', originalHome);
            await rm(directory, { recursive: true, force: true });
        }
    });

    it('waits for a resolve-pending exited runner attempt and cleans its root and contribution lease', async () => {
        let finishResolution!: () => void;
        let markResolutionStarted!: () => void;
        const resolutionStarted = new Promise<void>((resolve) => {
            markResolutionStarted = resolve;
        });
        const resolutionGate = new Promise<void>((resolve) => {
            finishResolution = resolve;
        });
        const runnerIdentity = Object.freeze({ kind: 'exiting-runner' });
        let runnerCurrent = true;
        const exactRootCleanup = vi.fn();
        const createAdoptedRootCleanup = vi.fn(() => exactRootCleanup);
        const contributionRelease = vi.fn(async () => undefined);
        const { bridge, registerRunTargets } = createBridge({
            captureRunnerIdentity: () => ({
                identity: runnerIdentity,
                parentSessionId: 'session-1',
                isCurrent: () => runnerCurrent,
            }),
            acquireAgentPurposeContributions: async () => ({
                contributions: { agentDefinitionsById: new Map() },
                isCurrent: () => true,
                release: contributionRelease,
            }),
            resolveAuthForSpawn: (async () => {
                markResolutionStarted();
                await resolutionGate;
                return {
                    env: { CODEX_HOME: '/materialized/run_abc/codex-home' },
                    cleanupOnFailure: null,
                    cleanupOnExit: null,
                    connectedServicesBindings: RUN_BINDINGS,
                    targetMaterializedRoot: '/materialized/run_abc/codex',
                };
            }) as never,
            createAdoptedRootCleanup,
        });

        const materialization = bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        await resolutionStarted;
        runnerCurrent = false;
        let exitCleanupSettled = false;
        const exitCleanup = bridge.releaseForRunnerExit({
            runnerPid: 4242,
            runnerIdentity,
        }).then(() => {
            exitCleanupSettled = true;
        });
        await new Promise<void>((resolve) => {
            setTimeout(resolve, 0);
        });
        expect(exitCleanupSettled).toBe(false);

        finishResolution();
        await expect(materialization).resolves.toMatchObject({
            ok: false,
            errorCode: 'connected_service_run_materialization_blocked',
        });
        await exitCleanup;
        expect(createAdoptedRootCleanup).toHaveBeenCalledWith({
            runKey: 'run_abc',
            agentId: 'codex',
            materializedRoot: '/materialized/run_abc/codex',
            parentSessionId: 'session-1',
        });
        expect(exactRootCleanup).toHaveBeenCalledOnce();
        expect(contributionRelease).toHaveBeenCalledOnce();
        expect(registerRunTargets).not.toHaveBeenCalled();
    });

    it('unregisters a possibly-partial target registration and uses failure cleanup before admission', async () => {
        const cleanupOnFailure = vi.fn();
        const cleanupOnExit = vi.fn();
        const contributionRelease = vi.fn(async () => undefined);
        const unregisterRunTargets = vi.fn();
        const { bridge, clearTerminalCleanupReceipt } = createBridge({
            resolveAuthForSpawn: (async () => ({
                env: { CODEX_HOME: '/materialized/run_abc/codex-home' },
                cleanupOnFailure,
                cleanupOnExit,
                connectedServicesBindings: RUN_BINDINGS,
                targetMaterializedRoot: '/materialized/run_abc/codex',
            })) as never,
            registerRunTargets: () => {
                throw new Error('partial registration failed');
            },
            unregisterRunTargets,
            acquireAgentPurposeContributions: async () => ({
                contributions: { agentDefinitionsById: new Map() },
                isCurrent: () => true,
                release: contributionRelease,
            }),
        });

        await expect(bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() })).resolves.toMatchObject({
            ok: false,
            errorCode: 'connected_service_run_materialization_blocked',
        });
        expect(unregisterRunTargets).toHaveBeenCalledWith('run_abc');
        expect(cleanupOnFailure).toHaveBeenCalledOnce();
        expect(cleanupOnExit).not.toHaveBeenCalled();
        expect(contributionRelease).toHaveBeenCalledOnce();
    });

    it('fully cleans prior same-key ownership before starting replacement materialization', async () => {
        let finishOldCleanup!: () => void;
        const oldCleanup = new Promise<void>((resolve) => {
            finishOldCleanup = resolve;
        });
        const resolveAuthForSpawn = vi.fn()
            .mockResolvedValueOnce({
                env: { CODEX_HOME: '/materialized/run_abc/old' },
                cleanupOnFailure: null,
                cleanupOnExit: () => oldCleanup,
                connectedServicesBindings: RUN_BINDINGS,
                targetMaterializedRoot: '/materialized/run_abc/codex',
            })
            .mockResolvedValueOnce({
                env: { CODEX_HOME: '/materialized/run_abc/new' },
                cleanupOnFailure: null,
                cleanupOnExit: vi.fn(),
                connectedServicesBindings: RUN_BINDINGS,
                targetMaterializedRoot: '/materialized/run_abc/codex',
            });
        const { bridge } = createBridge({
            resolveAuthForSpawn: resolveAuthForSpawn as never,
        });
        await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });

        const replacement = bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        await Promise.resolve();
        await Promise.resolve();
        expect(resolveAuthForSpawn).toHaveBeenCalledTimes(1);

        finishOldCleanup();
        await expect(replacement).resolves.toMatchObject({ ok: true });
        expect(resolveAuthForSpawn).toHaveBeenCalledTimes(2);
    });

    it('does not let stale same-PID cleanup retire a replacement activation', async () => {
        const { bridge, unregisterRunTargets } = createBridge();
        const first = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        const second = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        if (!first.ok || !second.ok) {
            throw new Error('expected both materializations to succeed');
        }
        const firstActivationId =
            first.activationId;
        const secondActivationId =
            second.activationId;

        unregisterRunTargets.mockClear();
        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: firstActivationId,
        })).resolves.toEqual({ ok: true, released: false });
        expect(unregisterRunTargets).not.toHaveBeenCalled();

        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: secondActivationId,
        })).resolves.toEqual({ ok: true, released: true });
        expect(unregisterRunTargets).toHaveBeenCalledOnce();
    });

    it('serializes concurrent same-key materialization through one exact activation owner', async () => {
        let releaseFirstResolution!: () => void;
        let markFirstResolutionEntered!: () => void;
        const firstResolutionEntered = new Promise<void>((resolve) => {
            markFirstResolutionEntered = resolve;
        });
        const firstResolutionGate = new Promise<void>((resolve) => {
            releaseFirstResolution = resolve;
        });
        const firstCleanup = vi.fn();
        const secondCleanup = vi.fn();
        const resolveAuthForSpawn = vi.fn(async () => {
            const attempt = resolveAuthForSpawn.mock.calls.length;
            if (attempt === 1) {
                markFirstResolutionEntered();
                await firstResolutionGate;
            }
            return {
                env: {
                    CODEX_HOME:
                        `/materialized/run_abc/attempt-${attempt}`,
                },
                cleanupOnFailure: null,
                cleanupOnExit:
                    attempt === 1 ? firstCleanup : secondCleanup,
                connectedServicesBindings: RUN_BINDINGS,
                targetMaterializedRoot:
                    '/materialized/run_abc/codex',
            };
        });
        const { bridge, unregisterRunTargets } = createBridge({
            resolveAuthForSpawn: resolveAuthForSpawn as never,
        });

        const firstPromise = bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        await firstResolutionEntered;
        const secondPromise = bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        await Promise.resolve();
        await Promise.resolve();
        expect(resolveAuthForSpawn).toHaveBeenCalledTimes(1);

        releaseFirstResolution();
        const first = await firstPromise;
        const second = await secondPromise;
        if (!first.ok || !second.ok) {
            throw new Error('expected both materializations to succeed');
        }
        const firstActivationId =
            first.activationId;
        const secondActivationId =
            second.activationId;
        expect(firstActivationId).not.toBe(secondActivationId);
        expect(firstCleanup).toHaveBeenCalledOnce();
        expect(secondCleanup).not.toHaveBeenCalled();

        unregisterRunTargets.mockClear();
        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: firstActivationId,
        })).resolves.toEqual({ ok: true, released: false });
        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: secondActivationId,
        })).resolves.toEqual({ ok: true, released: true });
        expect(unregisterRunTargets).toHaveBeenCalledOnce();
        expect(secondCleanup).toHaveBeenCalledOnce();
    });

    it('release is a safe no-op for unknown runs', async () => {
        const { bridge, unregisterRunTargets } = createBridge();

        await expect(bridge.release({
            runId: 'run_unknown',
            runnerPid: 1,
            activationId: UNKNOWN_ACTIVATION_ID,
        }))
            .resolves.toEqual({ ok: true, released: false });
        expect(unregisterRunTargets).not.toHaveBeenCalled();
    });

    it('shares concurrent cleanup, retains failure for retry, and deletes only after success', async () => {
        let rejectFirst!: (error: Error) => void;
        const first = new Promise<void>((_resolve, reject) => {
            rejectFirst = reject;
        });
        const cleanup = vi.fn()
            .mockImplementationOnce(() => first)
            .mockResolvedValueOnce(undefined);
        const { bridge, clearTerminalCleanupReceipt } = createBridge({
            resolveAuthForSpawn: (async () => ({
                env: { CODEX_HOME: '/materialized/run_abc/codex-home' },
                cleanupOnFailure: null,
                cleanupOnExit: cleanup,
                connectedServicesBindings: RUN_BINDINGS,
                targetMaterializedRoot: '/materialized/run_abc/codex',
            })) as never,
        });
        const result = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        if (!result.ok) throw new Error('expected materialization to succeed');

        const releaseInput = {
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: result.activationId,
        };
        const releaseOne = bridge.release(releaseInput);
        const releaseTwo = bridge.release(releaseInput);
        rejectFirst(new Error('busy'));
        await expect(Promise.all([releaseOne, releaseTwo])).resolves.toEqual([
            { ok: false, errorCode: 'connected_service_run_cleanup_failed' },
            { ok: true, released: true },
        ]);
        await expect(bridge.release(releaseInput))
            .resolves.toEqual({ ok: true, released: false });
        expect(cleanup).toHaveBeenCalledTimes(2);
        expect(clearTerminalCleanupReceipt).toHaveBeenCalledOnce();
        expect(clearTerminalCleanupReceipt).toHaveBeenCalledWith('run_abc');
    });

    it('passively adopts exact cleanup state without running it', async () => {
        const adoptedCleanup = vi.fn(async () => undefined);
        const { bridge, registerRunTargets } = createBridge({
            createAdoptedRootCleanup: ({ materializedRoot }) =>
                materializedRoot === '/materialized/run_abc/codex' ? adoptedCleanup : null,
        });
        const registration = {
            v: 1 as const,
            activationId: '11111111-1111-4111-8111-111111111111',
            runKey: 'run_abc',
            agentId: 'codex' as const,
            agentContribution: AGENT_CONTRIBUTION_IDENTITY,
            materializationKey: 'run_abc',
            connectedServicesBindings: PERSISTED_RUN_BINDINGS,
            connectedServiceSelectionsEnv: { [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: '[]' },
            sessionDirectory: '/tmp/project',
            materializedRoot: '/materialized/run_abc/codex',
        };

        await expect(bridge.adoptLiveMaterialization({
            runId: 'different-run',
            runnerPid: 4242,
            sessionId: 'session-1',
            persistedLaunch: registration,
        })).resolves.toBe(false);

        await expect(bridge.adoptLiveMaterialization({
            runId: 'run_abc',
            runnerPid: 4242,
            sessionId: 'session-1',
            persistedLaunch: registration,
        })).resolves.toBe(true);
        expect(adoptedCleanup).not.toHaveBeenCalled();
        expect(registerRunTargets).toHaveBeenCalledWith(expect.objectContaining({
            runKey: 'run_abc',
            runnerPid: 4242,
            sessionId: 'session-1',
        }));
    });

    it('bounds and redacts plugin-authored materialization prose at the runner bridge', async () => {
        const secretToken = 'sk-abcdef1234567890';
        const localPath = '/Users/alice/.happier/materialized/run_abc';
        const { bridge, resolveAuthForSpawn } = createBridge({
            resolveAuthForSpawn: vi.fn(async () => {
                throw new ConnectedServiceMaterializationBlockedError([{
                    code: 'connected_service_credential_reconnect_required',
                    severity: 'blocking',
                    reason: `upstream 401 for bearer ${secretToken} at ${localPath}`,
                }]);
            }),
        });

        const result = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });

        if (result.ok !== false) throw new Error('expected a blocked bridge result');
        expect(result.errorCode).toBe('connected_service_run_materialization_blocked');
        // The bridge result is the one payload crossing to the runner process;
        // raw credential/path prose must never survive it un-redacted.
        const serialized = JSON.stringify(result);
        expect(serialized).not.toContain(secretToken);
        expect(serialized).not.toContain(localPath);
        expect(resolveAuthForSpawn).toHaveBeenCalledOnce();

        // An unclassified resolution failure is the same plugin-adjacent prose
        // surface and passes the same Connected Service diagnostic privacy owner.
        const failing = createBridge({
            resolveAuthForSpawn: vi.fn(async () => {
                throw new Error(`credential refresh failed for ${secretToken} under ${localPath}`);
            }),
        });
        const failureResult = await failing.bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        if (failureResult.ok !== false) throw new Error('expected a blocked bridge result');
        const failureSerialized = JSON.stringify(failureResult);
        expect(failureSerialized).not.toContain(secretToken);
        expect(failureSerialized).not.toContain(localPath);
    });

    it('adopts the same live Run after a plugin update, rotates its capability and retires authority on exact release', async () => {
        const materializedRoot = await mkdtemp(
            join(tmpdir(), 'happier-run-request-auth-'),
        );
        const capabilityPath =
            `${materializedRoot}/request-auth/capability.json`;
        const binding = {
            purpose: {
                consumer: {
                    pluginId: 'happier.agent.codex',
                    localId: 'codex',
                },
                purpose: 'primary',
            },
            target: {
                kind: 'account' as const,
                account: {
                    service: {
                        pluginId: 'happier.agent.codex',
                        localId: 'openai-codex',
                    },
                    accountId: 'profile_1',
                },
            },
        };
        const use = {
            purpose: binding.purpose,
            materialization: {
                kind: 'httpHeaders' as const,
                origin: 'https://api.openai.com',
                headerNames: ['authorization'],
            },
        };
        const oldRegistry =
            createConnectedAccountRequestAuthSubjectRegistry();
        const oldDescriptor = await oldRegistry.activate({
            subject: {
                subjectId: 'old-daemon/run_abc',
                isCurrent: () => true,
                registerRedaction: () => undefined,
                resolvePurposeUse: () => ({ binding, use }),
                listPurposeUses: () => [{ binding, use }],
            },
            materializedRootDir: materializedRoot,
            materializationId: 'run_abc',
            httpPort: REQUEST_AUTH_HTTP_PORT,
        });
        const oldDocument =
            await readConnectedAccountRequestAuthCapabilityFile(
                capabilityPath,
            );
        if (!oldDocument) {
            throw new Error('expected old capability');
        }

        let storeValue: QualifiedConnectedAccountPurposeBindingsV1 = {
            v: 1,
            bindings: [],
        };
        const purposeBindingOwner =
            createConnectedAccountPurposeBindingOwner({
                store: {
                    read: async () => storeValue,
                    update: async (mutate) => {
                        storeValue = mutate(storeValue);
                        return storeValue;
                    },
                    subscribe: () => ({ dispose: () => undefined }),
                },
                selectTarget: async () => binding.target,
                resolveTarget: async () => ({
                    displayName: 'Profile 1',
                    account: binding.target.account,
                }),
                materializeAccount: async () => ({
                    kind: 'environment',
                    env: {},
                }),
                async projectTargetAccounts() {
                    throw new Error('target-scoped listing is outside execution-run adoption');
                },
                async assertTargetAccountMaterializable() {
                    throw new Error('listed-account materialization is outside execution-run adoption');
                },
            });
        const restartedRegistry =
            createConnectedAccountRequestAuthSubjectRegistry();
        const adoptedCleanup = vi.fn(async () => undefined);
        const { bridge } = createBridge({
            resolveRunMaterializedRoot: () => materializedRoot,
            createAdoptedRootCleanup: () => adoptedCleanup,
            acquireAgentPurposeContributions: async () => ({
                contributions: REQUEST_AUTH_CONTRIBUTIONS,
                isCurrent: () => true,
                release: async () => undefined,
            }),
            purposeBindingOwner: { activatePurposeBindings: async input => ({ lease: await purposeBindingOwner.activatePurposeBindings(input) }) },
            requestAuthRegistry: restartedRegistry,
        });
        const registration = {
            v: 1 as const,
            activationId: '22222222-2222-4222-8222-222222222222',
            runKey: 'run_abc',
            agentId: 'codex' as const,
            agentContribution: AGENT_CONTRIBUTION_IDENTITY,
            materializationKey: 'run_abc',
            connectedServicesBindings: PERSISTED_RUN_BINDINGS,
            connectedServiceSelectionsEnv: {
                [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: '[]',
            },
            sessionDirectory: '/tmp/project',
            materializedRoot,
        };

        try {
            await expect(bridge.adoptLiveMaterialization({
                runId: 'run_abc',
                runnerPid: 4242,
                sessionId: 'session-1',
                persistedLaunch: registration,
            })).resolves.toBe(true);
            const currentDocument =
                await readConnectedAccountRequestAuthCapabilityFile(
                    capabilityPath,
                );
            expect(currentDocument?.capability).toBeTruthy();
            expect(currentDocument?.capability).not.toBe(
                oldDocument.capability,
            );
            expect(
                restartedRegistry.authenticate(oldDocument.capability),
            ).toBeNull();
            expect(
                restartedRegistry.authenticate(currentDocument?.capability),
            ).toMatchObject({
                subjectId: 'execution-run:run_abc/runner:4242/agent:codex',
            });
            expect(adoptedCleanup).not.toHaveBeenCalled();

            await expect(bridge.release({
                runId: 'run_abc',
                runnerPid: 4242,
                activationId: registration.activationId,
            })).resolves.toEqual({ ok: true, released: true });
            expect(
                restartedRegistry.authenticate(currentDocument?.capability),
            ).toBeNull();
            expect(
                await readConnectedAccountRequestAuthCapabilityFile(
                    capabilityPath,
                ),
            ).toBeNull();
            expect(adoptedCleanup).toHaveBeenCalledOnce();
        } finally {
            await oldRegistry.retire(oldDescriptor).catch(() => undefined);
            await rm(materializedRoot, { recursive: true, force: true });
        }
    });

    it('retains exact adopted-root cleanup when authority activation is rejected', async () => {
        const adoptedCleanup = vi.fn(async () => undefined);
        const activatePurposeBindings = vi.fn(async () => { throw new Error('requester unavailable'); });
        const requestAuthRegistry = { activate: vi.fn(), retire: vi.fn() };
        const release = vi.fn(async () => undefined);
        const {
            bridge,
            registerRunTargets,
            runnerIdentity,
            unregisterRunTargets,
        } = createBridge({
            createAdoptedRootCleanup: ({ materializedRoot }) =>
                materializedRoot === '/materialized/run_abc/codex'
                    ? adoptedCleanup
                    : null,
            acquireAgentPurposeContributions: async () => ({
                contributions: REQUEST_AUTH_CONTRIBUTIONS,
                isCurrent: () => true,
                release,
            }),
            purposeBindingOwner: { activatePurposeBindings } as never,
            requestAuthRegistry: requestAuthRegistry as never,
        });
        const registration = {
            v: 1 as const,
            activationId: '44444444-4444-4444-8444-444444444444',
            runKey: 'run_abc',
            agentId: 'codex' as const,
            agentContribution: AGENT_CONTRIBUTION_IDENTITY,
            materializationKey: 'run_abc',
            connectedServicesBindings: PERSISTED_RUN_BINDINGS,
            connectedServiceSelectionsEnv: {
                [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: '[]',
            },
            sessionDirectory: '/tmp/project',
            materializedRoot: '/materialized/run_abc/codex',
        };

        await expect(bridge.adoptLiveMaterialization({
            runId: 'run_abc',
            runnerPid: 4242,
            sessionId: 'session-1',
            persistedLaunch: registration,
        })).resolves.toBe(false);

        // A rejected purpose activation retains cleanup without publishing targets
        // or fresh request-auth capability state.
        expect(activatePurposeBindings).toHaveBeenCalledOnce();
        expect(requestAuthRegistry.activate).not.toHaveBeenCalled();
        expect(registerRunTargets).not.toHaveBeenCalled();
        expect(adoptedCleanup).not.toHaveBeenCalled();
        expect(release).toHaveBeenCalledOnce();

        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: registration.activationId,
        })).resolves.toEqual({ ok: true, released: true });
        await bridge.releaseForRunnerExit({
            runnerPid: 4242,
            runnerIdentity,
        });

        expect(unregisterRunTargets).not.toHaveBeenCalled();
        expect(adoptedCleanup).toHaveBeenCalledOnce();
    });

    it('restores cleanup-only custody when target registration rejects staged authority', async () => {
        const adoptedCleanup = vi.fn(async () => undefined);
        const registerRunTargets = vi.fn(() => {
            throw new Error('registry unavailable');
        });
        const { bridge, unregisterRunTargets } = createBridge({
            registerRunTargets,
            createAdoptedRootCleanup: () => adoptedCleanup,
        });
        const registration = {
            v: 1 as const,
            activationId: '55555555-5555-4555-8555-555555555555',
            runKey: 'run_abc',
            agentId: 'codex' as const,
            agentContribution: AGENT_CONTRIBUTION_IDENTITY,
            materializationKey: 'run_abc',
            connectedServicesBindings: PERSISTED_RUN_BINDINGS,
            connectedServiceSelectionsEnv: {
                [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: '[]',
            },
            sessionDirectory: '/tmp/project',
            materializedRoot: '/materialized/run_abc/codex',
        };

        await expect(bridge.adoptLiveMaterialization({
            runId: 'run_abc',
            runnerPid: 4242,
            sessionId: 'session-1',
            persistedLaunch: registration,
        })).resolves.toBe(false);
        expect(registerRunTargets).toHaveBeenCalledOnce();
        expect(adoptedCleanup).not.toHaveBeenCalled();

        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: registration.activationId,
        })).resolves.toEqual({ ok: true, released: true });
        expect(unregisterRunTargets).toHaveBeenCalledOnce();
        expect(adoptedCleanup).toHaveBeenCalledOnce();
    });

    it('refuses a conflicting live run key without displacing incumbent cleanup custody', async () => {
        const incumbentCleanup = vi.fn(async () => undefined);
        const createAdoptedRootCleanup = vi.fn(() =>
            vi.fn(async () => undefined),
        );
        const incumbentRunnerIdentity = Object.freeze({
            kind: 'incumbent-runner',
        });
        const conflictingRunnerIdentity = Object.freeze({
            kind: 'conflicting-runner',
        });
        const { bridge } = createBridge({
            captureRunnerIdentity: ({ runnerPid }) => ({
                identity: runnerPid === 4242
                    ? incumbentRunnerIdentity
                    : conflictingRunnerIdentity,
                parentSessionId: 'session-1',
                isCurrent: () => true,
            }),
            createAdoptedRootCleanup,
            resolveAuthForSpawn: async () => ({
                env: {
                    [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: '[]',
                },
                cleanupOnFailure: null,
                cleanupOnExit: incumbentCleanup,
                connectedServicesBindings: RUN_BINDINGS,
                targetMaterializedRoot: null,
                requestAuthPurposeBindings: [],
                qualifiedPurposeBindingSnapshot: null,
            }),
        });
        const incumbent = await bridge.materialize({ ...MATERIALIZE_INPUT, activationId: randomUUID() });
        if (!incumbent.ok) throw new Error('expected incumbent materialization');

        await expect(bridge.adoptLiveMaterialization({
            runId: 'run_abc',
            runnerPid: 4343,
            sessionId: 'session-1',
            persistedLaunch: {
                ...incumbent.registration,
                materializedRoot: '/materialized/conflicting-run/codex',
            },
        })).resolves.toBe(false);

        // The collision cannot safely become a second owner under the same
        // run key. It must neither manufacture an unowned cleanup closure nor
        // evict the incumbent's exact release/exit cleanup.
        expect(createAdoptedRootCleanup).not.toHaveBeenCalled();
        await expect(bridge.release({
            runId: 'run_abc',
            runnerPid: 4242,
            activationId: incumbent.activationId,
        })).resolves.toEqual({ ok: true, released: true });
        expect(incumbentCleanup).toHaveBeenCalledOnce();
    });

    // Plugin source identity does not excuse a mismatched retained Run identity.
    it('refuses a predecessor-shaped record whose Run identity differs', async () => {
        const { bridge, registerRunTargets } = createBridge();
        const predecessorLaunch = {
            v: 1 as const,
            runKey: 'execution_run:11111111-1111-4111-8111-111111111111',
            agentId: 'codex',
            connectedServicesBindings: RUN_BINDINGS,
            runtimeAccountIdentitySelections: [],
            connectedServiceSelectionsJson: JSON.stringify([{
                kind: 'profile',
                serviceId: 'openai-codex',
                profileId: 'profile_1',
            }]),
            sessionDirectory: '/tmp/project',
            materializedRoot: null,
        };

        await expect(bridge.adoptLiveMaterialization({
            runId: 'run_not-a-uuid',
            runnerPid: 4242,
            sessionId: 'session-1',
            persistedLaunch: predecessorLaunch,
        })).resolves.toBe(false);
        await expect(bridge.adoptLiveMaterialization({
            runId: 'run_22222222-2222-4222-8222-222222222222',
            runnerPid: 4242,
            sessionId: 'session-1',
            persistedLaunch: predecessorLaunch,
        })).resolves.toBe(false);
        expect(registerRunTargets).not.toHaveBeenCalled();
    });
});
