import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'smol-toml';

import {
    createConnectedAccountEstablishedRuntimeOwner,
    createConnectedAccountPurposeMaterializer,
} from '@happier-dev/cli-common/connectedAccounts';
import type { ConnectedAccountMaterialization, ConnectedAccountRuntime } from '@happier-dev/plugin-sdk/connected-accounts';
import type {
    PluginConnectedAccountDescriptorContributionV2,
    QualifiedConnectedAccountPurposeBindingV1,
    QualifiedConnectedAccountRef,
    QualifiedConnectedAccountServiceRef,
} from '@happier-dev/protocol';
import { QualifiedConnectedAccountCredentialSnapshotV4Schema } from '@happier-dev/protocol/connect/qualified-connected-account-projections';
import {
    openQualifiedConnectedAccountContentEnvelope,
    sealQualifiedConnectedAccountContentEnvelope,
} from '@happier-dev/protocol/connect/qualifiedConnectedAccountContentEnvelope';
import { QualifiedConnectedAccountPurposeBindingsV1Schema } from '@happier-dev/protocol';

import * as establishedAccountRead from '@/daemon/connectedServices/establishedAccountRead';
import { createEstablishedAccountReadScope } from '@/daemon/connectedServices/establishedAccountRead';
import {
    createConnectedAccountPurposeBindingOwner,
    type ConnectedAccountPurposeBindingOwnerDependencies,
} from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import { resolveQualifiedPurposeDeclarationSnapshotForAgentSpawn } from '@/daemon/connectedServices/requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import { createResolvedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import { loadEnabledBundledPluginLocatorResult } from '@/plugins/projection/registry/builtIn/locators';
import { projectBuiltInContributionInputs } from '@/plugins/projection/registry/builtIn/project';
import { projectLoadedPluginContributes } from '@/plugins/projection/registry/fullProjection';
import { createConnectedAccountHostRuntimeInvoker } from '@/plugins/runtime/connectedAccounts/runtimeInvoker';
import type { HostConnectedAccountRuntime } from '@/plugins/runtime/connectedAccounts/hostRuntime';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { createPluginRuntimeOccurrenceId } from '@/plugins/runtime/runtimeSlots';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { createActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { xaiPortableConnectedAccountRuntime, XAI_CREDENTIAL_KEY } from '../../../../../../packages/plugins/grok/src/connectedAccounts/portableRuntime';
import { GROK_XAI_ISSUER } from '../../../../../../packages/plugins/grok/src/connectedAccounts/service';
import { GROK_CONNECTED_ACCOUNT_MODE_ENV, GROK_OAUTH2_ISSUER_ENV } from '../../../../../../packages/plugins/grok/src/agent/connectedAccount';
import { createKimiNativeConnectedAccountRuntime } from '../../../../../../packages/plugins/kimi/src/connectedAccounts/nativeRuntime';
import { KIMI_ACCESS_TOKEN_EXPIRY_ENV } from '../../../../../../packages/plugins/kimi/src/connectedAccounts/service';
import { materializeConnectedServicesForSpawn } from './materializeConnectedServicesForSpawn';

type Quota = Awaited<ReturnType<NonNullable<ConnectedAccountRuntime['quota']>>>;

const randomBytes = (length: number) => new Uint8Array(length).fill(5);

type SnapshotFixtureEntry = Readonly<{
    credentialRevision: string;
    configurationRevision?: string | null;
    configurationValues?: Readonly<Record<string, string>>;
    exportProjection?: Readonly<{
        directExportContract: string | null;
        contributionContractVersion: string;
    }>;
    values: Readonly<Record<string, string>>;
}>;

function createEstablishedOwnerFixture(input: Readonly<{
    service: QualifiedConnectedAccountServiceRef;
    descriptor: PluginConnectedAccountDescriptorContributionV2;
    runtime: HostConnectedAccountRuntime;
    authenticationModeId: string;
    snapshotsByAccountId: Map<string, SnapshotFixtureEntry>;
    enableExportProjectionWrites?: boolean;
}>) {
    const establishedReads: QualifiedConnectedAccountRef[] = [];
    let materializationInvocations = 0;
    let exportProjectionWrites = 0;

    const lease = {
        owner: 'host' as const,
        ref: input.service,
        descriptor: input.descriptor,
        runtime: input.runtime,
        occurrenceId: createPluginRuntimeOccurrenceId(`${input.service.pluginId}-${input.service.localId}`),
        sourceCustody: { kind: 'host' as const },
        isCurrent: () => true,
    };
    const invoker = createConnectedAccountHostRuntimeInvoker({
        resolveRuntime: async () => lease,
        resolvePlugin: () => null,
        resolveHostPolicy: () => { throw new Error('Host runtime has no plugin policy'); },
        createServices: () => { throw new Error('Host runtime has no plugin services'); },
        registerRawForRedaction() {},
    });
    const registry = {
        resolveConnectedAccountRuntime: async () => lease,
        connectedAccountRuntimeInvoker: invoker,
    };

    const establishedOwner = createConnectedAccountEstablishedRuntimeOwner<Quota, typeof registry>({
        reloadController: {
            acquireRuntimeRegistry: async () => ({ registry, async release() {} }),
            isRuntimeRegistryCurrent: candidate => candidate === registry,
        },
        readScope: createEstablishedAccountReadScope({}),
        getAccountEncryptionMode: async () => 'plain',
        readCredential: async ({ ref }) => {
            establishedReads.push(ref);
            const entry = input.snapshotsByAccountId.get(ref.accountId);
            if (!entry) return null;
            return QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({
                ref,
                authenticationModeId: input.authenticationModeId,
                revisionSemantics: 'revisioned',
                credentialRevision: entry.credentialRevision,
                configurationRevision: entry.configurationRevision ?? null,
                ...(entry.exportProjection ? { exportProjection: entry.exportProjection } : {}),
                metadata: { scopes: [] },
                content: sealQualifiedConnectedAccountContentEnvelope({
                    kind: 'credential',
                    accountMode: 'plain',
                    randomBytes,
                    payload: { v: 1, values: { ...entry.values } },
                }),
            });
        },
        ...(input.enableExportProjectionWrites ? {
            publishCredentialHealth: async ({ patch }) => {
                const snapshot = input.snapshotsByAccountId.get(patch.ref.accountId);
                if (!snapshot) throw new Error('Missing established credential snapshot in fixture');
                exportProjectionWrites += 1;
                return {
                    credentialRevision: snapshot.credentialRevision,
                    configurationRevision: snapshot.configurationRevision ?? null,
                };
            },
        } : {}),
        readConfiguration: async ({ target }) => {
            if (target.kind !== 'account') return null;
            const entry = input.snapshotsByAccountId.get(target.ref.accountId);
            if (!entry?.configurationRevision || !entry.configurationValues) return null;
            return {
                target,
                authenticationModeId: input.authenticationModeId,
                revisionSemantics: 'revisioned' as const,
                credentialRevision: entry.credentialRevision,
                configurationRevision: entry.configurationRevision,
                configurationContent: sealQualifiedConnectedAccountContentEnvelope({
                    kind: 'configuration',
                    accountMode: 'plain',
                    randomBytes,
                    payload: { values: { ...entry.configurationValues }, secretRefs: {} },
                }),
            };
        },
        configuration: {
            read: async target => {
                if (target.kind !== 'account') return null;
                const entry = input.snapshotsByAccountId.get(target.account.accountId);
                if (!entry?.configurationRevision || !entry.configurationValues) return null;
                return {
                    revision: entry.configurationRevision,
                    values: { ...entry.configurationValues },
                    secretRefs: {},
                };
            },
            secrets: {
                async admit() {},
                has: async () => false,
                read: async () => null,
            },
        },
        openContent: openInput => openQualifiedConnectedAccountContentEnvelope({
            ...openInput,
            accountMode: 'plain',
        }),
        sealCredentialContent: (_accountMode, replacement) => sealQualifiedConnectedAccountContentEnvelope({
            kind: 'credential',
            accountMode: 'plain',
            payload: replacement,
            randomBytes,
        }),
    });

    const baseMaterializer = createConnectedAccountPurposeMaterializer(establishedOwner);
    const createPurposeOwner = (
        bindings: readonly QualifiedConnectedAccountPurposeBindingV1[],
        options?: Readonly<{
            onBeforeMaterialize?: (input: Parameters<typeof baseMaterializer>[0]) => Promise<void> | void;
        }>,
    ) => {
        let stored = QualifiedConnectedAccountPurposeBindingsV1Schema.parse({ v: 1, bindings: [...bindings] });
        const listeners = new Set<() => void>();
        const store: ConnectedAccountPurposeBindingOwnerDependencies['store'] = {
            read: async () => stored,
            update: async mutate => {
                stored = QualifiedConnectedAccountPurposeBindingsV1Schema.parse(mutate(stored));
                for (const listener of listeners) listener();
                return stored;
            },
            subscribe: listener => {
                listeners.add(listener);
                return { dispose: () => { listeners.delete(listener); } };
            },
        };
        return createConnectedAccountPurposeBindingOwner({
            store,
            selectTarget: async () => { throw new Error('Unexpected target selection'); },
            resolveTarget: async target => target.kind === 'account'
                ? { displayName: target.account.accountId, account: target.account }
                : null,
            materializeAccount: async materializeInput => {
                materializationInvocations += 1;
                await options?.onBeforeMaterialize?.(materializeInput);
                return await baseMaterializer(materializeInput);
            },
            projectTargetAccounts: async () => { throw new Error('Unexpected target account listing'); },
            assertTargetAccountMaterializable: async () => { throw new Error('Unexpected listed account materialization'); },
        });
    };

    return {
        establishedOwner,
        createPurposeOwner,
        establishedReads,
        resetMetrics() {
            establishedReads.length = 0;
            materializationInvocations = 0;
            exportProjectionWrites = 0;
        },
        metrics() {
            return {
                materializationInvocations,
                establishedReads: establishedReads.length,
                establishedReadAccountIds: establishedReads.map(ref => ref.accountId),
                exportProjectionWrites,
            };
        },
    };
}

describe('materializeConnectedServicesForSpawn invocation-local established_credential_read reuse', () => {
    let runtime: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>>;
    let runtimeHome: string;
    const cleanupDirs: string[] = [];
    const cleanupFns: Array<() => Promise<void> | void> = [];

    beforeAll(async () => {
        runtimeHome = await mkdtemp(join(tmpdir(), 'happier-cred-reuse-runtime-'));
        const bundled = loadEnabledBundledPluginLocatorResult({
            pluginIds: ['happier.agent.grok', 'happier.agent.kimi'],
        });
        const contributes = createResolvedContributionRegistry(projectBuiltInContributionInputs(projectLoadedPluginContributes({
            loadResult: { loadedPlugins: bundled.loadedPlugins, diagnosticsByPluginId: {} },
            provenance: 'first_party',
            admittedGraph: bundled.admittedGraph,
        })));
        runtime = await createAdmittedPluginRuntimeFixture({
            controller: pluginReloadController,
            happyHomeDir: runtimeHome,
            runtimeOptions: {
                pluginIds: ['happier.agent.grok', 'happier.agent.kimi'],
                contributes,
                scopedActionRuntime: { credentials: null, actionsSettingsProvider: createActionSettingsProvider() },
            },
        });
    });

    afterEach(async () => {
        for (const fn of cleanupFns.splice(0)) await fn();
        for (const dir of cleanupDirs.splice(0)) await rm(dir, { recursive: true, force: true });
    });

    afterAll(async () => {
        await runtime?.dispose();
        await rm(runtimeHome, { recursive: true, force: true });
    });

    it('Grok non-durable probe (no native_home_queue): reduces established reads 4->1 and export-projection writes 4->1 while producing all 3 env vars and auth.json', async () => {
        const root = await mkdtemp(join(tmpdir(), 'happier-grok-probe-cred-reuse-'));
        cleanupDirs.push(root);
        const nativeHome = join(root, 'native-grok');
        await mkdir(nativeHome, { recursive: true });
        await writeFile(join(nativeHome, 'config.toml'), '[auth]\n');

        const declaration = resolveQualifiedPurposeDeclarationSnapshotForAgentSpawn({
            agentId: 'grok',
            contributions: runtime.registry.contributes,
        });
        if (!declaration) throw new Error('Grok purpose declaration unavailable');
        const scope = declaration.fileMaterializationPurposes[0];
        const service = scope?.serviceRefs[0];
        if (!scope || !service) throw new Error('Grok native materialization declaration unavailable');
        const descriptor = runtime.registry.contributes.connectedAccountDescriptors?.find(
            entry => entry.pluginId === service.pluginId && entry.definition.id === service.localId,
        )?.definition;
        if (!descriptor) throw new Error('Grok connected account descriptor unavailable');

        const account: QualifiedConnectedAccountRef = { service, accountId: 'grok-account-1' };
        const binding: QualifiedConnectedAccountPurposeBindingV1 = {
            purpose: scope.purpose,
            target: { kind: 'account', account },
        };
        const credentialPayload = {
            mode: 'subscription' as const,
            accessToken: 'grok-access-v1',
            refreshToken: 'grok-refresh-v1',
            issuer: GROK_XAI_ISSUER,
            clientId: 'grok-client-v1',
            subject: 'sub-grok-1',
            email: 'grok1@example.test',
        };
        const established = createEstablishedOwnerFixture({
            service,
            descriptor,
            runtime: xaiPortableConnectedAccountRuntime as unknown as HostConnectedAccountRuntime,
            authenticationModeId: 'device',
            enableExportProjectionWrites: true,
            snapshotsByAccountId: new Map([[account.accountId, {
                credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQR1',
                exportProjection: {
                    directExportContract: 'happier.team-credential-manual-connected-account-direct.v1',
                    contributionContractVersion: 'stale-contract-v0',
                },
                values: { [XAI_CREDENTIAL_KEY]: JSON.stringify(credentialPayload) },
            }]]),
        });
        const owner = established.createPurposeOwner([binding]);
        const sessionId = 'sess-grok-probe-cred-reuse';
        const lease = owner.activateSessionPurposeBindings({
            sessionId,
            purposes: declaration.purposes,
            bindings: [binding],
        });
        cleanupFns.push(() => lease.dispose());

        const materialized = await materializeConnectedServicesForSpawn({
            agentId: 'grok',
            materializationKey: sessionId,
            purposeBindingSessionId: sessionId,
            probePurpose: 'probe',
            activeServerDir: join(root, 'server'),
            baseDir: join(root, 'materialized'),
            recordsByServiceId: new Map(),
            connectedAccountsOwner: owner,
            connectedAccountMaterializationAuthority: {
                kind: 'qualified',
                purposeBindings: [binding],
                requestAuthPurposeBindings: [],
            },
            qualifiedPurposeBindingSnapshot: { ...declaration, bindings: [binding] },
            processEnv: { GROK_HOME: nativeHome },
            accountSettings: {
                connectedServicesProviderStateSharingSettingsV1: {
                    v: 1,
                    defaults: { configMode: 'copied', stateMode: 'isolated' },
                    byAgentId: {},
                    acknowledgedRisksByAgentId: {},
                },
            },
        });

        expect(materialized).toBeTruthy();
        if (materialized?.cleanupOnExit) cleanupFns.push(() => materialized.cleanupOnExit!());

        expect(materialized!.env[GROK_CONNECTED_ACCOUNT_MODE_ENV]).toBe('subscription');
        expect(materialized!.env[GROK_OAUTH2_ISSUER_ENV]).toBe(GROK_XAI_ISSUER);
        expect(materialized!.env.GROK_OAUTH2_CLIENT_ID).toBe('grok-client-v1');
        expect(await readFile(join(materialized!.targetMaterializedRoot!, 'auth.json'), 'utf8')).toContain('grok-access-v1');

        // Without native_home_queue: all 4 sibling projections share 1 read and 1 export-projection write (HEAD: 4 / 4).
        expect(established.metrics()).toEqual({
            materializationInvocations: 4,
            establishedReads: 1,
            establishedReadAccountIds: ['grok-account-1'],
            exportProjectionWrites: 1,
        });
    }, 30_000);

    it('Grok durable Session spawn (with native_home_queue): collapses launch_credentials 3->1 and opens a fresh post-queue read for native_home_credentials (4->2 reads, 4->2 export writes)', async () => {
        const root = await mkdtemp(join(tmpdir(), 'happier-grok-durable-cred-reuse-'));
        cleanupDirs.push(root);
        const nativeHome = join(root, 'native-grok');
        await mkdir(nativeHome, { recursive: true });
        await writeFile(join(nativeHome, 'config.toml'), '[auth]\n');

        const declaration = resolveQualifiedPurposeDeclarationSnapshotForAgentSpawn({
            agentId: 'grok',
            contributions: runtime.registry.contributes,
        });
        if (!declaration) throw new Error('Grok purpose declaration unavailable');
        const scope = declaration.fileMaterializationPurposes[0];
        const service = scope?.serviceRefs[0];
        if (!scope || !service) throw new Error('Grok native materialization declaration unavailable');
        const descriptor = runtime.registry.contributes.connectedAccountDescriptors?.find(
            entry => entry.pluginId === service.pluginId && entry.definition.id === service.localId,
        )?.definition;
        if (!descriptor) throw new Error('Grok connected account descriptor unavailable');

        const account: QualifiedConnectedAccountRef = { service, accountId: 'grok-account-1' };
        const binding: QualifiedConnectedAccountPurposeBindingV1 = {
            purpose: scope.purpose,
            target: { kind: 'account', account },
        };
        const established = createEstablishedOwnerFixture({
            service,
            descriptor,
            runtime: xaiPortableConnectedAccountRuntime as unknown as HostConnectedAccountRuntime,
            authenticationModeId: 'device',
            enableExportProjectionWrites: true,
            snapshotsByAccountId: new Map([[account.accountId, {
                credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQR1',
                exportProjection: {
                    directExportContract: 'happier.team-credential-manual-connected-account-direct.v1',
                    contributionContractVersion: 'stale-contract-v0',
                },
                values: {
                    [XAI_CREDENTIAL_KEY]: JSON.stringify({
                        mode: 'subscription' as const,
                        accessToken: 'grok-access-v1',
                        refreshToken: 'grok-refresh-v1',
                        issuer: GROK_XAI_ISSUER,
                        clientId: 'grok-client-v1',
                        subject: 'sub-grok-1',
                        email: 'grok1@example.test',
                    }),
                },
            }]]),
        });
        const owner = established.createPurposeOwner([binding]);
        const sessionId = 'sess-grok-durable-cred-reuse';
        const lease = owner.activateSessionPurposeBindings({
            sessionId,
            purposes: declaration.purposes,
            bindings: [binding],
        });
        cleanupFns.push(() => lease.dispose());

        const materialized = await materializeConnectedServicesForSpawn({
            agentId: 'grok',
            materializationKey: sessionId,
            purposeBindingSessionId: sessionId,
            activeServerDir: join(root, 'server'),
            baseDir: join(root, 'materialized'),
            recordsByServiceId: new Map(),
            connectedAccountsOwner: owner,
            connectedAccountMaterializationAuthority: {
                kind: 'qualified',
                purposeBindings: [binding],
                requestAuthPurposeBindings: [],
            },
            qualifiedPurposeBindingSnapshot: { ...declaration, bindings: [binding] },
            processEnv: { GROK_HOME: nativeHome },
            accountSettings: {
                connectedServicesProviderStateSharingSettingsV1: {
                    v: 1,
                    defaults: { configMode: 'copied', stateMode: 'isolated' },
                    byAgentId: {},
                    acknowledgedRisksByAgentId: {},
                },
            },
        });

        expect(materialized).toBeTruthy();
        if (materialized?.cleanupOnExit) cleanupFns.push(() => materialized.cleanupOnExit!());
        expect(materialized!.env[GROK_CONNECTED_ACCOUNT_MODE_ENV]).toBe('subscription');
        expect(materialized!.env[GROK_OAUTH2_ISSUER_ENV]).toBe(GROK_XAI_ISSUER);
        expect(materialized!.env.GROK_OAUTH2_CLIENT_ID).toBe('grok-client-v1');
        expect(await readFile(join(materialized!.targetMaterializedRoot!, 'auth.json'), 'utf8')).toContain('grok-access-v1');

        // Safe implementation across native_home_queue: 3 launch_credentials -> 1 read + 1 fresh post-queue read = 2 total (HEAD: 4).
        expect(established.metrics()).toEqual({
            materializationInvocations: 4,
            establishedReads: 2,
            establishedReadAccountIds: ['grok-account-1', 'grok-account-1'],
            exportProjectionWrites: 2,
        });
    }, 30_000);

    it('Kimi shape: reduces established reads 2->1 for non-durable probe and reads safely across native_home_queue for durable spawn', async () => {
        const root = await mkdtemp(join(tmpdir(), 'happier-kimi-cred-reuse-'));
        cleanupDirs.push(root);
        const nativeHome = join(root, 'native-kimi');
        await mkdir(nativeHome, { recursive: true });
        await writeFile(join(nativeHome, 'config.toml'), '[mcp]\n');

        const declaration = resolveQualifiedPurposeDeclarationSnapshotForAgentSpawn({
            agentId: 'kimi',
            contributions: runtime.registry.contributes,
        });
        if (!declaration) throw new Error('Kimi purpose declaration unavailable');
        const scope = declaration.fileMaterializationPurposes[0];
        const service = scope?.serviceRefs[0];
        if (!scope || !service) throw new Error('Kimi native materialization declaration unavailable');
        const descriptor = runtime.registry.contributes.connectedAccountDescriptors?.find(
            entry => entry.pluginId === service.pluginId && entry.definition.id === service.localId,
        )?.definition;
        if (!descriptor) throw new Error('Kimi connected account descriptor unavailable');

        const account: QualifiedConnectedAccountRef = { service, accountId: 'kimi-account-1' };
        const binding: QualifiedConnectedAccountPurposeBindingV1 = {
            purpose: scope.purpose,
            target: { kind: 'account', account },
        };
        const kimiRuntime = createKimiNativeConnectedAccountRuntime();
        const unavailableServices = createUnavailablePluginServices();
        type KimiAccountContext = Parameters<ConnectedAccountRuntime['materialize']>[1];
        const hostKimiRuntime: HostConnectedAccountRuntime = {
            authentication: { modes: {} },
            status: async () => ({ status: 'connected' }),
            refresh: async () => ({ status: 'connected' }),
            revoke: async () => ({ status: 'remoteUnsupported' }),
            materialize: async (request, context, options) => {
                const fullContext: KimiAccountContext = {
                    ...context,
                    plugin: { id: service.pluginId, version: '0.0.0' },
                    contribution: { id: service.localId, qualifiedId: `${service.pluginId}/${service.localId}` },
                    surface: 'background',
                    services: {
                        ...unavailableServices,
                        http: {
                            ...unavailableServices.http,
                            async request(httpInput) {
                                return {
                                    status: 200,
                                    headers: {},
                                    finalUrl: httpInput.url,
                                    body: new TextEncoder().encode(JSON.stringify({
                                        data: [{ id: 'kimi-k2-selected', limit: { context: 65536 } }],
                                    })),
                                };
                            },
                        },
                    },
                };
                return await kimiRuntime.materialize(request, fullContext, options);
            },
        };

        const expiresAtMs = '2000000000000';
        const established = createEstablishedOwnerFixture({
            service,
            descriptor,
            runtime: hostKimiRuntime,
            authenticationModeId: 'device',
            snapshotsByAccountId: new Map([[account.accountId, {
                credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRK',
                configurationRevision: 'cfg-kimi-1',
                configurationValues: { region: 'global' },
                values: {
                    accessToken: 'kimi-access-v1',
                    refreshToken: 'kimi-refresh-v1',
                    expiresAtMs,
                    credentialKind: 'oauth',
                    apiBase: 'https://api.kimi.ai/coding/v1',
                    deviceId: 'kimi-device-1',
                },
            }]]),
        });
        const owner = established.createPurposeOwner([binding]);
        const sessionId = 'sess-kimi-cred-reuse';
        const lease = owner.activateSessionPurposeBindings({
            sessionId,
            purposes: declaration.purposes,
            bindings: [binding],
        });
        cleanupFns.push(() => lease.dispose());

        // The token, expiry and native config share one read during a non-durable probe.
        const probeMaterialized = await materializeConnectedServicesForSpawn({
            agentId: 'kimi',
            materializationKey: `${sessionId}-probe`,
            purposeBindingSessionId: sessionId,
            probePurpose: 'probe',
            activeServerDir: join(root, 'server'),
            baseDir: join(root, 'materialized'),
            recordsByServiceId: new Map(),
            connectedAccountsOwner: owner,
            connectedAccountMaterializationAuthority: {
                kind: 'qualified',
                purposeBindings: [binding],
                requestAuthPurposeBindings: [],
            },
            qualifiedPurposeBindingSnapshot: { ...declaration, bindings: [binding] },
            processEnv: { KIMI_CODE_HOME: nativeHome },
            accountSettings: {
                connectedServicesProviderStateSharingSettingsV1: {
                    v: 1,
                    defaults: { configMode: 'copied', stateMode: 'isolated' },
                    byAgentId: {},
                    acknowledgedRisksByAgentId: {},
                },
            },
        });
        expect(probeMaterialized).toBeTruthy();
        if (probeMaterialized?.cleanupOnExit) cleanupFns.push(() => probeMaterialized.cleanupOnExit!());
        expect(probeMaterialized!.env.HAPPIER_KIMI_ACCESS_TOKEN).toBe('kimi-access-v1');
        expect(probeMaterialized!.env[KIMI_ACCESS_TOKEN_EXPIRY_ENV]).toBe(expiresAtMs);
        const probeConfig = parse(await readFile(join(probeMaterialized!.targetMaterializedRoot!, 'config.toml'), 'utf8')) as Record<string, unknown>;
        expect(JSON.stringify(probeConfig)).toContain('kimi-k2-selected');
        expect(established.metrics()).toEqual({
            materializationInvocations: 3,
            establishedReads: 1,
            establishedReadAccountIds: ['kimi-account-1'],
            exportProjectionWrites: 0,
        });

        // 2. Durable Session spawn (with native_home_queue): fresh post-queue read for native_home_credentials.
        established.resetMetrics();
        const durableMaterialized = await materializeConnectedServicesForSpawn({
            agentId: 'kimi',
            materializationKey: `${sessionId}-durable`,
            purposeBindingSessionId: sessionId,
            activeServerDir: join(root, 'server'),
            baseDir: join(root, 'materialized'),
            recordsByServiceId: new Map(),
            connectedAccountsOwner: owner,
            connectedAccountMaterializationAuthority: {
                kind: 'qualified',
                purposeBindings: [binding],
                requestAuthPurposeBindings: [],
            },
            qualifiedPurposeBindingSnapshot: { ...declaration, bindings: [binding] },
            processEnv: { KIMI_CODE_HOME: nativeHome },
            accountSettings: {
                connectedServicesProviderStateSharingSettingsV1: {
                    v: 1,
                    defaults: { configMode: 'copied', stateMode: 'isolated' },
                    byAgentId: {},
                    acknowledgedRisksByAgentId: {},
                },
            },
        });
        expect(durableMaterialized).toBeTruthy();
        if (durableMaterialized?.cleanupOnExit) cleanupFns.push(() => durableMaterialized.cleanupOnExit!());
        expect(durableMaterialized!.env.HAPPIER_KIMI_ACCESS_TOKEN).toBe('kimi-access-v1');
        expect(durableMaterialized!.env[KIMI_ACCESS_TOKEN_EXPIRY_ENV]).toBe(expiresAtMs);
        expect(established.metrics()).toEqual({
            materializationInvocations: 3,
            establishedReads: 2,
            establishedReadAccountIds: ['kimi-account-1', 'kimi-account-1'],
            exportProjectionWrites: 0,
        });
    }, 30_000);

    it('observes credential rotation while waiting on native_home_queue and never writes a superseded credential', async () => {
        const root = await mkdtemp(join(tmpdir(), 'happier-grok-queue-rotation-'));
        cleanupDirs.push(root);
        const nativeHome = join(root, 'native-grok');
        await mkdir(nativeHome, { recursive: true });
        await writeFile(join(nativeHome, 'config.toml'), '[auth]\n');

        const declaration = resolveQualifiedPurposeDeclarationSnapshotForAgentSpawn({
            agentId: 'grok',
            contributions: runtime.registry.contributes,
        });
        if (!declaration) throw new Error('Grok purpose declaration unavailable');
        const scope = declaration.fileMaterializationPurposes[0];
        const service = scope?.serviceRefs[0];
        if (!scope || !service) throw new Error('Grok native materialization declaration unavailable');
        const descriptor = runtime.registry.contributes.connectedAccountDescriptors?.find(
            entry => entry.pluginId === service.pluginId && entry.definition.id === service.localId,
        )?.definition;
        if (!descriptor) throw new Error('Grok connected account descriptor unavailable');

        const accountA: QualifiedConnectedAccountRef = { service, accountId: 'grok-account-queue' };
        const snapshotsByAccountId = new Map<string, SnapshotFixtureEntry>([
            [accountA.accountId, {
                credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQQ1',
                values: {
                    [XAI_CREDENTIAL_KEY]: JSON.stringify({
                        mode: 'subscription',
                        accessToken: 'token-before-queue-v1',
                        refreshToken: 'refresh-v1',
                        issuer: GROK_XAI_ISSUER,
                        clientId: 'client-queue-v1',
                    }),
                },
            }],
        ]);
        const established = createEstablishedOwnerFixture({
            service,
            descriptor,
            runtime: xaiPortableConnectedAccountRuntime as unknown as HostConnectedAccountRuntime,
            authenticationModeId: 'device',
            snapshotsByAccountId,
        });
        const bindingA: QualifiedConnectedAccountPurposeBindingV1 = {
            purpose: scope.purpose,
            target: { kind: 'account', account: accountA },
        };

        const holderEnteredNativeHome = Promise.withResolvers<void>();
        const releaseHolder = Promise.withResolvers<void>();
        let waiterEnvCalls = 0;
        const waiterFinishedLaunchUses = Promise.withResolvers<void>();
        let holderHeld = false;

        const owner = established.createPurposeOwner([bindingA], {
            onBeforeMaterialize: async (materializeInput) => {
                if (materializeInput.request.kind === 'files' && !holderHeld) {
                    holderHeld = true;
                    holderEnteredNativeHome.resolve();
                    await releaseHolder.promise;
                } else if (materializeInput.request.kind === 'environment' && holderHeld) {
                    waiterEnvCalls += 1;
                    if (waiterEnvCalls >= 3) {
                        waiterFinishedLaunchUses.resolve();
                    }
                }
            },
        });
        const holderSessionId = 'sess-queue-holder';
        const waiterSessionId = 'sess-queue-waiter';
        const leaseHolder = owner.activateSessionPurposeBindings({
            sessionId: holderSessionId,
            purposes: declaration.purposes,
            bindings: [bindingA],
        });
        const leaseWaiter = owner.activateSessionPurposeBindings({
            sessionId: waiterSessionId,
            purposes: declaration.purposes,
            bindings: [bindingA],
        });
        cleanupFns.push(() => leaseHolder.dispose());
        cleanupFns.push(() => leaseWaiter.dispose());

        const buildInput = (sessionId: string) => ({
            agentId: 'grok' as const,
            materializationKey: sessionId,
            purposeBindingSessionId: sessionId,
            activeServerDir: join(root, 'server'),
            baseDir: join(root, 'materialized'),
            recordsByServiceId: new Map(),
            connectedAccountsOwner: owner,
            connectedAccountMaterializationAuthority: {
                kind: 'qualified' as const,
                purposeBindings: [bindingA],
                requestAuthPurposeBindings: [],
            },
            qualifiedPurposeBindingSnapshot: { ...declaration, bindings: [bindingA] },
            processEnv: { GROK_HOME: nativeHome },
            accountSettings: {
                connectedServicesProviderStateSharingSettingsV1: {
                    v: 1 as const,
                    defaults: { configMode: 'copied' as const, stateMode: 'isolated' as const },
                    byAgentId: {},
                    acknowledgedRisksByAgentId: {},
                },
            },
        });

        // 1. Holder enters native_home_queue and holds the durable native-home lock.
        const holderPromise = materializeConnectedServicesForSpawn(buildInput(holderSessionId));
        await holderEnteredNativeHome.promise;

        // 2. Waiter runs launch_credentials (reads v1 once for all 3 env uses) and blocks on native_home_queue.
        const waiterPromise = materializeConnectedServicesForSpawn(buildInput(waiterSessionId));
        await waiterFinishedLaunchUses.promise;
        // Let the waiter settle into runSerializedMaterialization(nativeRoot, ...).
        await new Promise(resolve => setTimeout(resolve, 25));

        // 3. Rotate the credential WHILE the waiter is queued on native_home_queue!
        snapshotsByAccountId.set(accountA.accountId, {
            credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQQ2',
            values: {
                [XAI_CREDENTIAL_KEY]: JSON.stringify({
                    mode: 'subscription',
                    accessToken: 'token-rotated-while-queued-v2',
                    refreshToken: 'refresh-v2',
                    issuer: GROK_XAI_ISSUER,
                    clientId: 'client-queue-v2',
                }),
            },
        });

        // 4. Release holder so waiter enters native_home_queue and materializes auth.json.
        releaseHolder.resolve();
        const [holderResult, waiterResult] = await Promise.all([holderPromise, waiterPromise]);
        if (holderResult?.cleanupOnExit) cleanupFns.push(() => holderResult.cleanupOnExit!());
        if (waiterResult?.cleanupOnExit) cleanupFns.push(() => waiterResult.cleanupOnExit!());

        // Waiter's post-queue native_home_credentials MUST observe the rotated v2 credential, NEVER superseded v1!
        const authJson = await readFile(join(waiterResult!.targetMaterializedRoot!, 'auth.json'), 'utf8');
        expect(authJson).toContain('token-rotated-while-queued-v2');
        expect(authJson).not.toContain('token-before-queue-v1');
    }, 30_000);

    it('reads anew on Session rematerialization for the same sessionId and materializationKey (zero cross-invocation reuse)', async () => {
        const root = await mkdtemp(join(tmpdir(), 'happier-grok-cred-remat-'));
        cleanupDirs.push(root);
        const nativeHome = join(root, 'native-grok');
        await mkdir(nativeHome, { recursive: true });
        await writeFile(join(nativeHome, 'config.toml'), '[auth]\n');

        const declaration = resolveQualifiedPurposeDeclarationSnapshotForAgentSpawn({
            agentId: 'grok',
            contributions: runtime.registry.contributes,
        });
        if (!declaration) throw new Error('Grok purpose declaration unavailable');
        const scope = declaration.fileMaterializationPurposes[0];
        const service = scope?.serviceRefs[0];
        if (!scope || !service) throw new Error('Grok native materialization declaration unavailable');
        const descriptor = runtime.registry.contributes.connectedAccountDescriptors?.find(
            entry => entry.pluginId === service.pluginId && entry.definition.id === service.localId,
        )?.definition;
        if (!descriptor) throw new Error('Grok connected account descriptor unavailable');

        const accountA: QualifiedConnectedAccountRef = { service, accountId: 'grok-account-a' };
        const snapshotsByAccountId = new Map<string, SnapshotFixtureEntry>([
            [accountA.accountId, {
                credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQA1',
                values: {
                    [XAI_CREDENTIAL_KEY]: JSON.stringify({
                        mode: 'subscription',
                        accessToken: 'token-a-v1',
                        refreshToken: 'refresh-a-v1',
                        issuer: GROK_XAI_ISSUER,
                        clientId: 'client-a',
                    }),
                },
            }],
        ]);
        const established = createEstablishedOwnerFixture({
            service,
            descriptor,
            runtime: xaiPortableConnectedAccountRuntime as unknown as HostConnectedAccountRuntime,
            authenticationModeId: 'device',
            snapshotsByAccountId,
        });
        const bindingA: QualifiedConnectedAccountPurposeBindingV1 = {
            purpose: scope.purpose,
            target: { kind: 'account', account: accountA },
        };
        const ownerSingle = established.createPurposeOwner([bindingA]);

        const sessionId = 'sess-grok-spawn-and-remat';
        const lease = ownerSingle.activateSessionPurposeBindings({
            sessionId,
            purposes: declaration.purposes,
            bindings: [bindingA],
        });
        cleanupFns.push(() => lease.dispose());

        const spawnInput = () => ({
            agentId: 'grok' as const,
            materializationKey: sessionId,
            purposeBindingSessionId: sessionId,
            activeServerDir: join(root, 'server'),
            baseDir: join(root, 'materialized'),
            recordsByServiceId: new Map(),
            connectedAccountsOwner: ownerSingle,
            connectedAccountMaterializationAuthority: {
                kind: 'qualified' as const,
                purposeBindings: [bindingA],
                requestAuthPurposeBindings: [],
            },
            qualifiedPurposeBindingSnapshot: { ...declaration, bindings: [bindingA] },
            processEnv: { GROK_HOME: nativeHome },
            accountSettings: {
                connectedServicesProviderStateSharingSettingsV1: {
                    v: 1 as const,
                    defaults: { configMode: 'copied' as const, stateMode: 'isolated' as const },
                    byAgentId: {},
                    acknowledgedRisksByAgentId: {},
                },
            },
        });

        const first = await materializeConnectedServicesForSpawn(spawnInput());
        expect(first).toBeTruthy();
        if (first?.cleanupOnExit) cleanupFns.push(() => first.cleanupOnExit!());
        expect(await readFile(join(first!.targetMaterializedRoot!, 'auth.json'), 'utf8')).toContain('token-a-v1');
        const spawnMetrics = established.metrics();

        snapshotsByAccountId.set(accountA.accountId, {
            credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQA2',
            values: {
                [XAI_CREDENTIAL_KEY]: JSON.stringify({
                    mode: 'subscription',
                    accessToken: 'token-a-v2',
                    refreshToken: 'refresh-a-v2',
                    issuer: GROK_XAI_ISSUER,
                    clientId: 'client-a',
                }),
            },
        });
        established.resetMetrics();

        const rematerialized = await materializeConnectedServicesForSpawn(spawnInput());
        expect(rematerialized).toBeTruthy();
        expect(await readFile(join(rematerialized!.targetMaterializedRoot!, 'auth.json'), 'utf8')).toContain('token-a-v2');
        const rematMetrics = established.metrics();

        expect({
            spawn: { materializationInvocations: spawnMetrics.materializationInvocations, establishedReads: spawnMetrics.establishedReads },
            remat: { materializationInvocations: rematMetrics.materializationInvocations, establishedReads: rematMetrics.establishedReads },
        }).toEqual({
            spawn: { materializationInvocations: 4, establishedReads: 2 },
            remat: { materializationInvocations: 4, establishedReads: 2 },
        });
    }, 30_000);

    it('does not share credential reads across different qualified purposes bound to the same account in one invocation', async () => {
        const root = await mkdtemp(join(tmpdir(), 'happier-grok-cred-iso-purpose-'));
        cleanupDirs.push(root);
        const nativeHome = join(root, 'native-grok');
        await mkdir(nativeHome, { recursive: true });
        await writeFile(join(nativeHome, 'config.toml'), '[auth]\n');

        const declaration = resolveQualifiedPurposeDeclarationSnapshotForAgentSpawn({
            agentId: 'grok',
            contributions: runtime.registry.contributes,
        });
        if (!declaration) throw new Error('Grok purpose declaration unavailable');
        const scope = declaration.fileMaterializationPurposes[0];
        const service = scope?.serviceRefs[0];
        if (!scope || !service) throw new Error('Grok native materialization declaration unavailable');
        const descriptor = runtime.registry.contributes.connectedAccountDescriptors?.find(
            entry => entry.pluginId === service.pluginId && entry.definition.id === service.localId,
        )?.definition;
        if (!descriptor) throw new Error('Grok connected account descriptor unavailable');

        const accountA: QualifiedConnectedAccountRef = { service, accountId: 'grok-account-a' };
        const established = createEstablishedOwnerFixture({
            service,
            descriptor,
            runtime: xaiPortableConnectedAccountRuntime as unknown as HostConnectedAccountRuntime,
            authenticationModeId: 'device',
            snapshotsByAccountId: new Map([[accountA.accountId, {
                credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQA1',
                values: {
                    [XAI_CREDENTIAL_KEY]: JSON.stringify({
                        mode: 'subscription',
                        accessToken: 'token-a-v1',
                        refreshToken: 'refresh-a-v1',
                        issuer: GROK_XAI_ISSUER,
                        clientId: 'client-a',
                    }),
                },
            }]]),
        });

        const secondaryPurpose = { consumer: scope.purpose.consumer, purpose: 'secondary' } as const;
        const bindingPrimary: QualifiedConnectedAccountPurposeBindingV1 = {
            purpose: scope.purpose,
            target: { kind: 'account', account: accountA },
        };
        const bindingSecondary: QualifiedConnectedAccountPurposeBindingV1 = {
            purpose: secondaryPurpose,
            target: { kind: 'account', account: accountA },
        };
        const ownerTwoPurposes = established.createPurposeOwner([bindingPrimary, bindingSecondary]);
        const sessionId = 'sess-grok-iso-two-purposes';
        const lease = ownerTwoPurposes.activateSessionPurposeBindings({
            sessionId,
            purposes: [scope.purpose, secondaryPurpose],
            bindings: [bindingPrimary, bindingSecondary],
        });
        cleanupFns.push(() => lease.dispose());

        const twoPurposes = await materializeConnectedServicesForSpawn({
            agentId: 'grok',
            materializationKey: sessionId,
            purposeBindingSessionId: sessionId,
            probePurpose: 'probe',
            activeServerDir: join(root, 'server'),
            baseDir: join(root, 'materialized'),
            recordsByServiceId: new Map(),
            connectedAccountsOwner: ownerTwoPurposes,
            connectedAccountMaterializationAuthority: {
                kind: 'qualified',
                purposeBindings: [bindingPrimary, bindingSecondary],
                requestAuthPurposeBindings: [],
            },
            qualifiedPurposeBindingSnapshot: {
                ...declaration,
                purposes: [scope.purpose, secondaryPurpose],
                bindings: [bindingPrimary, bindingSecondary],
                environmentUses: [
                    { purpose: scope.purpose, serviceRefs: scope.serviceRefs, environmentKey: GROK_CONNECTED_ACCOUNT_MODE_ENV },
                    { purpose: scope.purpose, serviceRefs: scope.serviceRefs, environmentKey: GROK_OAUTH2_ISSUER_ENV },
                    { purpose: secondaryPurpose, serviceRefs: scope.serviceRefs, environmentKey: 'GROK_OAUTH2_CLIENT_ID' },
                ],
            },
            processEnv: { GROK_HOME: nativeHome },
            accountSettings: {
                connectedServicesProviderStateSharingSettingsV1: {
                    v: 1,
                    defaults: { configMode: 'copied', stateMode: 'isolated' },
                    byAgentId: {},
                    acknowledgedRisksByAgentId: {},
                },
            },
        });
        expect(twoPurposes).toBeTruthy();
        if (twoPurposes?.cleanupOnExit) cleanupFns.push(() => twoPurposes.cleanupOnExit!());
        expect(twoPurposes!.env[GROK_CONNECTED_ACCOUNT_MODE_ENV]).toBe('subscription');
        expect(twoPurposes!.env[GROK_OAUTH2_ISSUER_ENV]).toBe(GROK_XAI_ISSUER);
        expect(twoPurposes!.env.GROK_OAUTH2_CLIENT_ID).toBe('client-a');
        // Primary has 2 env uses + 1 native home (collapsed to 1 read); secondary has 1 env use (must stay separate = 1 read). Total = 2 (HEAD: 4).
        expect(established.metrics().establishedReads).toBe(2);
    }, 30_000);

    it('does not share credential reads across different accounts in one invocation', async () => {
        const root = await mkdtemp(join(tmpdir(), 'happier-grok-cred-iso-acct-'));
        cleanupDirs.push(root);
        const nativeHome = join(root, 'native-grok');
        await mkdir(nativeHome, { recursive: true });
        await writeFile(join(nativeHome, 'config.toml'), '[auth]\n');

        const declaration = resolveQualifiedPurposeDeclarationSnapshotForAgentSpawn({
            agentId: 'grok',
            contributions: runtime.registry.contributes,
        });
        if (!declaration) throw new Error('Grok purpose declaration unavailable');
        const scope = declaration.fileMaterializationPurposes[0];
        const service = scope?.serviceRefs[0];
        if (!scope || !service) throw new Error('Grok native materialization declaration unavailable');
        const descriptor = runtime.registry.contributes.connectedAccountDescriptors?.find(
            entry => entry.pluginId === service.pluginId && entry.definition.id === service.localId,
        )?.definition;
        if (!descriptor) throw new Error('Grok connected account descriptor unavailable');

        const accountA: QualifiedConnectedAccountRef = { service, accountId: 'grok-account-a' };
        const accountB: QualifiedConnectedAccountRef = { service, accountId: 'grok-account-b' };
        const established = createEstablishedOwnerFixture({
            service,
            descriptor,
            runtime: xaiPortableConnectedAccountRuntime as unknown as HostConnectedAccountRuntime,
            authenticationModeId: 'device',
            snapshotsByAccountId: new Map([
                [accountA.accountId, {
                    credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQA1',
                    values: {
                        [XAI_CREDENTIAL_KEY]: JSON.stringify({
                            mode: 'subscription',
                            accessToken: 'token-a-v1',
                            refreshToken: 'refresh-a-v1',
                            issuer: GROK_XAI_ISSUER,
                            clientId: 'client-a',
                        }),
                    },
                }],
                [accountB.accountId, {
                    credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQB1',
                    values: {
                        [XAI_CREDENTIAL_KEY]: JSON.stringify({
                            mode: 'subscription',
                            accessToken: 'token-b-v1',
                            refreshToken: 'refresh-b-v1',
                            issuer: GROK_XAI_ISSUER,
                            clientId: 'client-b',
                        }),
                    },
                }],
            ]),
        });

        const secondaryPurpose = { consumer: scope.purpose.consumer, purpose: 'secondary' } as const;
        const bindingA: QualifiedConnectedAccountPurposeBindingV1 = {
            purpose: scope.purpose,
            target: { kind: 'account', account: accountA },
        };
        const bindingB: QualifiedConnectedAccountPurposeBindingV1 = {
            purpose: secondaryPurpose,
            target: { kind: 'account', account: accountB },
        };
        const ownerTwoAccounts = established.createPurposeOwner([bindingA, bindingB]);
        const sessionId = 'sess-grok-iso-two-accounts';
        const lease = ownerTwoAccounts.activateSessionPurposeBindings({
            sessionId,
            purposes: [scope.purpose, secondaryPurpose],
            bindings: [bindingA, bindingB],
        });
        cleanupFns.push(() => lease.dispose());

        const twoAccounts = await materializeConnectedServicesForSpawn({
            agentId: 'grok',
            materializationKey: sessionId,
            purposeBindingSessionId: sessionId,
            probePurpose: 'probe',
            activeServerDir: join(root, 'server'),
            baseDir: join(root, 'materialized'),
            recordsByServiceId: new Map(),
            connectedAccountsOwner: ownerTwoAccounts,
            connectedAccountMaterializationAuthority: {
                kind: 'qualified',
                purposeBindings: [bindingA, bindingB],
                requestAuthPurposeBindings: [],
            },
            qualifiedPurposeBindingSnapshot: {
                ...declaration,
                purposes: [scope.purpose, secondaryPurpose],
                bindings: [bindingA, bindingB],
                environmentUses: [
                    { purpose: scope.purpose, serviceRefs: scope.serviceRefs, environmentKey: GROK_CONNECTED_ACCOUNT_MODE_ENV },
                    { purpose: scope.purpose, serviceRefs: scope.serviceRefs, environmentKey: GROK_OAUTH2_ISSUER_ENV },
                    { purpose: secondaryPurpose, serviceRefs: scope.serviceRefs, environmentKey: 'GROK_OAUTH2_CLIENT_ID' },
                ],
            },
            processEnv: { GROK_HOME: nativeHome },
            accountSettings: {
                connectedServicesProviderStateSharingSettingsV1: {
                    v: 1,
                    defaults: { configMode: 'copied', stateMode: 'isolated' },
                    byAgentId: {},
                    acknowledgedRisksByAgentId: {},
                },
            },
        });
        expect(twoAccounts).toBeTruthy();
        if (twoAccounts?.cleanupOnExit) cleanupFns.push(() => twoAccounts.cleanupOnExit!());
        expect(twoAccounts!.env[GROK_CONNECTED_ACCOUNT_MODE_ENV]).toBe('subscription');
        expect(twoAccounts!.env[GROK_OAUTH2_ISSUER_ENV]).toBe(GROK_XAI_ISSUER);
        expect(twoAccounts!.env.GROK_OAUTH2_CLIENT_ID).toBe('client-b');
        expect(established.metrics().establishedReadAccountIds).toEqual(['grok-account-a', 'grok-account-b']);
    }, 30_000);

    it('prevents both established and Team direct runtime callbacks from borrowing the enclosing attempt snapshot', async () => {
        const runWithSnapshotReuse = (establishedAccountRead as {
            runWithConnectedAccountMaterializationSnapshotReuse?: <T>(work: () => Promise<T>) => Promise<T>;
        }).runWithConnectedAccountMaterializationSnapshotReuse;
        const runWithPurposeScope = (establishedAccountRead as {
            runWithConnectedAccountMaterializationPurposeScope?: <T>(purposeKey: string, work: () => Promise<T>) => Promise<T>;
        }).runWithConnectedAccountMaterializationPurposeScope;
        expect(typeof runWithSnapshotReuse).toBe('function');
        expect(typeof runWithPurposeScope).toBe('function');

        const declaration = resolveQualifiedPurposeDeclarationSnapshotForAgentSpawn({
            agentId: 'grok',
            contributions: runtime.registry.contributes,
        });
        if (!declaration) throw new Error('Grok purpose declaration unavailable');
        const scope = declaration.fileMaterializationPurposes[0];
        const service = scope?.serviceRefs[0];
        if (!scope || !service) throw new Error('Grok native materialization declaration unavailable');
        const descriptor = runtime.registry.contributes.connectedAccountDescriptors?.find(
            entry => entry.pluginId === service.pluginId && entry.definition.id === service.localId,
        )?.definition;
        if (!descriptor) throw new Error('Grok connected account descriptor unavailable');

        const account: QualifiedConnectedAccountRef = { service, accountId: 'grok-callback-iso' };
        const snapshotsByAccountId = new Map<string, SnapshotFixtureEntry>();
        let reentrantTrigger: (() => Promise<void>) | null = null;
        let reentrantObservedToken: string | null = null;

        const callbackProbingRuntime: HostConnectedAccountRuntime = {
            authentication: { modes: {} },
            status: async () => ({ status: 'connected' }),
            refresh: async () => ({ status: 'connected' }),
            revoke: async () => ({ status: 'remoteUnsupported' }),
            materialize: async (request, context): Promise<ConnectedAccountMaterialization> => {
                const raw = await context.credentials.get(XAI_CREDENTIAL_KEY);
                const parsed = raw ? JSON.parse(raw) as { accessToken?: string } : {};
                if (reentrantTrigger) {
                    const trigger = reentrantTrigger;
                    reentrantTrigger = null;
                    await trigger();
                }
                if (request.kind === 'environment') {
                    return { kind: 'environment', env: { ACME_TOKEN: parsed.accessToken ?? 'missing' } };
                }
                return { kind: 'environment', env: {} };
            },
        };

        const established = createEstablishedOwnerFixture({
            service,
            descriptor,
            runtime: callbackProbingRuntime,
            authenticationModeId: 'device',
            snapshotsByAccountId,
        });

        const setStoredToken = (rev: string, token: string) => {
            snapshotsByAccountId.set(account.accountId, {
                credentialRevision: rev,
                values: {
                    [XAI_CREDENTIAL_KEY]: JSON.stringify({
                        mode: 'subscription',
                        accessToken: token,
                        refreshToken: `refresh-${token}`,
                        issuer: GROK_XAI_ISSUER,
                        clientId: 'client-cb',
                    }),
                },
            });
        };

        // Case 1: Established callback path (`invokeWithReceipt`) CANNOT borrow enclosing attempt snapshot.
        setStoredToken('csr_0123456789ABCDEFGHJKMNPCB1', 'token-attempt-v1');
        const establishedResult = await runWithSnapshotReuse!(() => runWithPurposeScope!('primary', async () => {
            // Seed attempt snapshot with v1 (1st read).
            const first = await established.establishedOwner.invokeWithReceipt({
                account,
                operation: { kind: 'materialize', request: { kind: 'environment', keys: ['ACME_TOKEN'] } },
            });
            expect((first.result as { env: Record<string, string> }).env.ACME_TOKEN).toBe('token-attempt-v1');
            expect(established.metrics().establishedReads).toBe(1);

            // Rotate stored credential to v2 while attempt scope is still open.
            setStoredToken('csr_0123456789ABCDEFGHJKMNPCB2', 'token-reentrant-v2');

            // Sibling projection reuses v1, but a reentrant call from INSIDE its plugin callback MUST read v2 anew.
            reentrantTrigger = async () => {
                const reentrant = await established.establishedOwner.invokeWithReceipt({
                    account,
                    operation: { kind: 'materialize', request: { kind: 'environment', keys: ['ACME_TOKEN'] } },
                });
                reentrantObservedToken = (reentrant.result as { env: Record<string, string> }).env.ACME_TOKEN ?? null;
            };
            const sibling = await established.establishedOwner.invokeWithReceipt({
                account,
                operation: { kind: 'materialize', request: { kind: 'environment', keys: ['ACME_TOKEN'] } },
            });
            return { siblingToken: (sibling.result as { env: Record<string, string> }).env.ACME_TOKEN, reentrantObservedToken };
        }));
        expect(establishedResult).toEqual({
            siblingToken: 'token-attempt-v1',
            reentrantObservedToken: 'token-reentrant-v2',
        });
        expect(established.metrics().establishedReads).toBe(2);

        // Case 2: Team direct callback path (`invokeDirectMaterial`) CANNOT borrow enclosing attempt snapshot.
        established.resetMetrics();
        reentrantObservedToken = null;
        setStoredToken('csr_0123456789ABCDEFGHJKMNPCB3', 'token-attempt-team-v1');
        const teamDirectResult = await runWithSnapshotReuse!(() => runWithPurposeScope!('primary', async () => {
            // Seed attempt snapshot with v1 (1st read).
            const seeded = await established.establishedOwner.invokeWithReceipt({
                account,
                operation: { kind: 'materialize', request: { kind: 'environment', keys: ['ACME_TOKEN'] } },
            });
            expect((seeded.result as { env: Record<string, string> }).env.ACME_TOKEN).toBe('token-attempt-team-v1');
            expect(established.metrics().establishedReads).toBe(1);

            // Rotate stored credential to v2 while attempt scope is still open.
            setStoredToken('csr_0123456789ABCDEFGHJKMNPCB4', 'token-team-reentrant-v2');

            // Invoke Team direct materialization whose plugin callback triggers a reentrant established read.
            reentrantTrigger = async () => {
                const reentrant = await established.establishedOwner.invokeWithReceipt({
                    account,
                    operation: { kind: 'materialize', request: { kind: 'environment', keys: ['ACME_TOKEN'] } },
                });
                reentrantObservedToken = (reentrant.result as { env: Record<string, string> }).env.ACME_TOKEN ?? null;
            };
            const direct = await established.establishedOwner.invokeDirectMaterial({
                account,
                sourceVersion: 'team-source-v1',
                material: {
                    kind: 'qualified_connected_account',
                    authenticationModeId: 'device',
                    configuration: null,
                    credential: {
                        v: 1,
                        values: {
                            [XAI_CREDENTIAL_KEY]: JSON.stringify({
                                mode: 'subscription',
                                accessToken: 'token-team-direct-payload',
                                refreshToken: 'refresh-team',
                                issuer: GROK_XAI_ISSUER,
                                clientId: 'client-team',
                            }),
                        },
                    },
                },
                operation: { kind: 'materialize', request: { kind: 'environment', keys: ['ACME_TOKEN'] } },
                isCurrent: () => true,
            });
            return { directToken: (direct as { env: Record<string, string> }).env.ACME_TOKEN, reentrantObservedToken };
        }));
        expect(teamDirectResult).toEqual({
            directToken: 'token-team-direct-payload',
            reentrantObservedToken: 'token-team-reentrant-v2',
        });
        expect(established.metrics().establishedReads).toBe(2);
    }, 30_000);
});
