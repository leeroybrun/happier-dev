import { unexpectedProjectNativeAdapterResolution } from "@/plugins/testkit/unexpectedProjectNativeAdapterResolution";
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import * as credentialPersistence from '@/persistence';
import { access, mkdtemp, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axios from 'axios';
import { resolveMessageActionReferenceSnapshotV1 } from '@/api/session/messageActionReference';
import { buildAcpAgentMessageEnvelope } from '@/api/session/acpMessageEnvelope';

import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';

import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { connectedAccountActionFormSelectionV1JsonSchema } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import { QualifiedConnectedAccountRefJsonSchema } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import { DaemonPluginActionSchemasReadResponseSchema, DaemonPluginSecretStatusResponseSchema, DaemonPluginUiTargetedContributionsReadResponseSchema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { createPluginActionInvocation } from '@happier-dev/protocol/plugins/actions/invocation';
import { createPluginEventAutomationSetupResultV1JsonSchema } from '@happier-dev/protocol/automations/event-setup-result';
import {
    PluginEventAutomationHistoryGapResetActionInputV1JsonSchema,
    PluginEventAutomationHistoryGapResetActionResultV1JsonSchema,
} from '@happier-dev/protocol/automations/event-history-gap-reset-action';
import {
    createFeatureDecision,
    DaemonContributionRegistryProjectionDescribeResponseSchema,
    type DaemonReactNativeHostRuntimeIdentityV1,
    FeaturesResponseSchema,
    type MessageActionResolutionV1,
    normalizePluginBackendCapabilitiesV1,
    createPluginContributionIdentity,
    type ComposerAttachmentDraftV1,
    type ComposerAttachmentInputV1,
    type PluginAgentContributionV2,
    type PluginContributionPointV1,
    type PluginTargetedContributionV1,
    type PluginUiArtifactDigestV1,
} from '@happier-dev/protocol';
import {
    computePluginUiArtifactFileSetSha256DigestV1,
    computePluginUiArtifactSha256DigestV1,
    PluginUiArtifactsManifestEntryV2Schema,
} from '@happier-dev/protocol/plugins/ui';
import type { SecretsService } from '@happier-dev/plugin-sdk/secrets';
import type { ScopedSettingsService } from '@happier-dev/plugin-sdk/settings';
import { definePlugin, PluginError, type JsonValue } from '@happier-dev/plugin-sdk';
import { createPluginRuntimeOccurrenceId, type PluginRuntimeOccurrenceId } from '@/plugins/runtime/runtimeSlots';
import {
    defineContributionPoint,
    defineContributionProtocol,
} from '@happier-dev/plugin-sdk/contributions';
import {
    defineProtocolObject,
    defineProtocolString,
} from '@happier-dev/plugin-sdk/protocol';

import { configuration } from '@/configuration';
import { createRequesterSessionAccountContextCustody } from '@/daemon/sessionEncryption/requesterSessionAccountContextCustody';
import type { RequesterSessionRuntimeContext } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import type { RpcHandler, RpcHandlerRegistrar } from '@/api/rpc/types';
import { createResolvedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import { loadBundledPluginLocatorResult } from '@/plugins/projection/registry/builtIn/locators';
import { projectLoadedPluginContributes } from '@/plugins/projection/registry/fullProjection';
import { BUNDLED_FIRST_PARTY_PLUGIN_LOCATORS } from '@/plugins/projection/registry/sources/generatedBundledPluginManifests';
import { buildPluginContributionRegistry } from '@/plugins/projection/registry/normalize/package';
import { normalizePluginManifestV2, readCanonicalPluginManifest } from '@/plugins/manifest/normalize';
import { createPluginManifestV2Fixture } from '@/plugins/testkit/manifestV2Fixture';
import { projectAutomationEligibleEventsCatalogV1 } from '@happier-dev/protocol/daemon/automationEligibleEvents';
import type { PluginCatalogEntry } from '@/plugins/projection/catalog/installed';
import { projectPluginCatalogEntryIntrospection } from '@/plugins/projection/introspection/catalogEntry';

import type {
    ResolvedContributionInputs,
    ResolvedActionContribution,
} from '@/plugins/projection/registry/types';
import { createPluginStorageOwner } from '@/plugins/runtime/context/storage';
import { createStablePluginEventsBroker } from '@/plugins/runtime/invocation/services/events';
import {
    createDaemonPluginSecretCustodyRouter,
    createDeclaredPluginSecretsService,
    createPluginSecretCustodyRouter,
    createStableDeclaredPluginSecretsHost,
} from '@/plugins/runtime/context/secrets';
import {
    createPluginStorageBackedSettingsRecordStore,
    createStablePluginSettingsModel,
    createStablePluginSettingsOwner,
} from '@/plugins/runtime/invocation/services/settings';
import { resolvePluginStorePaths } from '@/plugins/store/paths';
import type { ResolvedExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import { createTargetActionHostBindingResolver } from '@/plugins/runtime/hostAccess/resolve';
import { createTargetActionInvocationRegistry } from '@/plugins/runtime/invocation/targetActionRegistry';
import { createUnavailablePluginServicesFactory } from '@/plugins/runtime/invocation/services/factory';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import { createPluginReloadController } from '@/plugins/runtime/reload/controller';
import type { DaemonConnectedAccountPurposeBindingRuntime } from '@/daemon/connectedServices/purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime';

const executePluginActionIfAvailableMock = vi.hoisted(() => vi.fn());

let managedServicesFixture: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>>;
beforeAll(async () => {
    // Credential persistence is the system boundary; no ambient Account is admitted by this fixture.
    const credentials = vi.spyOn(credentialPersistence, 'readStoredCredentials').mockResolvedValue(null);
    try {
        managedServicesFixture = await createAdmittedPluginRuntimeFixture({ runtimeOptions: {
            contributes: createResolvedContributionRegistry({}), pluginIds: [],
        } });
    } finally { credentials.mockRestore(); }
});
afterAll(async () => { await managedServicesFixture?.dispose(); });

vi.mock('@/plugins/runtime/invocation/actions/executeContributedAction', () => ({
    executeContributedAction: executePluginActionIfAvailableMock,
}));

/**
 * This spec resets Vite's module cache for a reload-singleton fixture. A later
 * handler import can therefore hold a different `@/configuration` singleton
 * than this module's static import. Scope HOME changes through the dynamic
 * instance the handler will share, and clear its projection cache on both
 * sides of the test boundary.
 */
async function createHappyHomeDirScopeForTest(prefix: string): Promise<Readonly<{
    happyHomeDir: string;
    configuration: typeof configuration;
    restore: () => Promise<void>;
}>> {
    const previousHappyHomeDir = process.env.HAPPIER_HOME_DIR;
    const happyHomeDir = await mkdtemp(join(tmpdir(), prefix));
    process.env.HAPPIER_HOME_DIR = happyHomeDir;
    const configurationModule = await import('@/configuration');
    configurationModule.reloadConfiguration();
    const projectionModule = await import('./daemonContributionRegistryProjection');
    projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();

    return Object.freeze({
        happyHomeDir,
        configuration: configurationModule.configuration,
        restore: async () => {
            if (previousHappyHomeDir === undefined) {
                delete process.env.HAPPIER_HOME_DIR;
            } else {
                process.env.HAPPIER_HOME_DIR = previousHappyHomeDir;
            }
            configurationModule.reloadConfiguration();
            projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        },
    });
}

function createRegistrar() {
    const handlers = new Map<string, RpcHandler>();
    const registrar: RpcHandlerRegistrar = {
        registerHandler(method, handler) {
            handlers.set(method, handler);
        },
    };
    return {
        handlers,
        registrar,
    };
}

it('preserves the native host slot after registered NEXT rejects a different full reference', async () => {
    const owner = managedServicesFixture.registry.uiResourceWatches;
    if (!owner) throw new Error('Missing admitted runtime Resource owner');
    const resource = { hostRead: 'machines.services.logs' as const,
        input: { serverId: 'home', machineId: 'machine-1', serviceId: 'worker' },
        expectedGeneration: 'generation', sourceRevision: 'source' };
    const initialDigest = `sha256:${'a'.repeat(64)}` as const;
    let notify: (digest: string) => void = () => {};
    let disposals = 0;
    await owner.openHost({ accountId: 'account', subscriptionId: 'native', resource,
        // Native watch installation/disposal is the system boundary. The slot
        // owner and registered handler below both run their real logic.
        bind: async (_signal, emit) => {
            notify = emit;
            return { digest: initialDigest, dispose() { disposals++; } };
        } });
    const { handlers, registrar } = createRegistrar();
    const { registerDaemonContributionRegistryProjectionHandler } = await import('./daemonContributionRegistryProjection');
    registerDaemonContributionRegistryProjectionHandler(registrar, {
        resolveRuntimeRegistry: async () => managedServicesFixture.registry,
        resolveInstalledPackages: async () => [],
        readHostResourceAccountId: () => 'account',
    });
    const context = { signal: new AbortController().signal, localActionContext: { surface: 'ui' as const } };
    try {
        const next = handlers.get(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_NEXT);
        const request = { machineId: 'machine-1', subscriptionId: 'native', resource };
        await expect(next?.({ ...request, resource: { ...resource, sourceRevision: 'substituted' } }, context))
            .resolves.toMatchObject({ ok: false, code: 'plugin_resource_subscription_unknown' });
        expect(disposals).toBe(0);
        notify(`sha256:${'b'.repeat(64)}`);
        await expect(next?.(request, context)).resolves.toMatchObject({ ok: true, status: 'event' });
        expect(await owner.close({ hostAccountId: 'account', subscriptionId: 'native', resource })).toBe(true);
        expect(disposals).toBe(1);
    } finally {
        await owner.close({ hostAccountId: 'account', subscriptionId: 'native', resource });
    }
});

it('answers a host Resource whose backing plugin was just replaced as an interrupted transport', async () => {
    const replaced = async () => { throw new PluginError({ code: 'plugin_generation_stale', message: 'Plugin occurrenceId is stale' }); };
    const { handlers, registrar } = createRegistrar();
    const { registerDaemonContributionRegistryProjectionHandler } = await import('./daemonContributionRegistryProjection');
    registerDaemonContributionRegistryProjectionHandler(registrar, {
        resolveRuntimeRegistry: async () => ({ ...managedServicesFixture.registry, readPluginOccurrenceId: () => createPluginRuntimeOccurrenceId('current'),
            openUiResourceWatch: replaced, readUiResource: replaced }),
        resolveInstalledPackages: async () => [],
        readHostResourceAccountId: () => 'account',
    });
    const context = { signal: new AbortController().signal, localActionContext: { surface: 'ui' as const } };
    const request = { machineId: 'machine-1', resource: { hostRead: 'telemetry.capture' as const, windowMs: 60_000,
        input: { action: { pluginId: 'happier.telemetry', localId: 'capture/endpoints/list' },
            input: { source: { kind: 'environment', serverId: 'home', environmentId: 'preview' }, page: { limit: 20 } } } } };
    const interrupted = { ok: false, code: 'service_transport_unavailable', reason: 'unavailable' };
    await expect(handlers.get(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ)?.(request, context)).resolves.toEqual(interrupted);
    await expect(handlers.get(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_OPEN)?.({ ...request, subscriptionId: 'capture' }, context))
        .resolves.toEqual(interrupted);
});

function createRuntimeRegistry(
    contributes: ResolvedExecutablePluginRuntimeRegistry['contributes'],
    overrides: Partial<ResolvedExecutablePluginRuntimeRegistry> = {},
): ResolvedExecutablePluginRuntimeRegistry {
    const occurrenceIdsByPluginId = contributes.occurrenceIdsByPluginId ?? Object.fromEntries(
        (contributes.actions ?? []).map((action) => [action.pluginId, '7']),
    );
    const currentContributes = { ...contributes, occurrenceIdsByPluginId };
    return {
        ...managedServicesFixture.registry,
        contributes: currentContributes,
        declarationContributes: currentContributes,
        projectManagedServices: managedServicesFixture.registry.projectManagedServices,
        claimReleaseLessDeclarations: async () => undefined,
        startConfiguredActivation: async () => undefined,
        activatePluginsForValidation: async () => [],
        recordPluginActivationFailure: () => { throw new Error('Activation failure is outside this fixture'); },
        prepareDaemonDatabases: async () => { throw new Error('Daemon databases are outside this fixture'); },
        quiesceDaemonDatabases: async () => { throw new Error('Daemon databases are outside this fixture'); },
        hookHandlersByHookId: new Map(),
        agentRuntimesByAgentId: new Map(),
        scmHostingProvidersById: new Map(),
        pluginDiagnosticsByPluginId: {},
        activatedPluginIds: new Set(),
        activateContributionsOnDemand: async () => [],
        resolveCaptureSource: async () => null,
        resolveProjectNativeAdapter: unexpectedProjectNativeAdapterResolution,
        addRuntimeDisposable: (_pluginId, disposable) => disposable,
        createAgentInvocationServices: async () => createUnavailablePluginServices(),
        readPluginOccurrenceId: (pluginId) => occurrenceIdsByPluginId[pluginId] ?? null,
        isPluginOccurrenceCurrent: (pluginId, occurrenceId) => (
            occurrenceIdsByPluginId[pluginId] === occurrenceId
        ),
        resolvePromptAssetBlocks: async () => [],
        resolveStructuredMessage: async () => {
            throw new Error('Structured-message resolution is unavailable in this fixture');
        },
        dispose: async () => {},
        ...overrides,
        retireConsumers: overrides.retireConsumers ?? (() => {}),
    };
}

function createStructuredActionFixture(input: Readonly<{
    id: string;
    placementBindings: NonNullable<ResolvedActionContribution['definition']['placementBindings']>;
    executionTarget?: 'daemon' | 'client';
    operation?: NonNullable<ResolvedActionContribution['definition']['operation']>;
}>): ResolvedActionContribution {
    return {
        provenance: 'external',
        source: { kind: 'path' },
        pluginId: 'acme.preview',
        definition: {
            kindVersion: 1,
            id: input.id,
            title: input.id,
            description: null,
            safety: 'safe',
            dangerLevel: 'safe',
            execution: { target: input.executionTarget ?? 'daemon' },
            scopes: ['session', 'message'],
            placements: [],
            slash: null,
            bindings: null,
            examples: null,
            surfaces: {
                ui: true,
                voice: false,
                agent: false,
                mcp: false,
                cli: false,
                rpc: false,
                api: false,
                plugin: false,
            },
            inputHints: null,
            inputSchema: { type: 'object', additionalProperties: true },
            outputSchema: { type: 'object', additionalProperties: true },
            contributionSurfaces: ['ui'],
            placementBindings: [...input.placementBindings],
            ...(input.operation ? { operation: input.operation } : {}),
        },
    };
}

const sessionComposerInvocation = {
    kind: 'hostPresentedComposer',
    currentComposerIntent: {
        composer: { kind: 'session', sessionId: 'session-1' },
        revision: 1,
    },
} as const;

function createExternalAgentDefinition(params: Readonly<{
    id: string;
    title: string;
    description?: string;
}>) {
    return {
        id: params.id,
        title: params.title,
        ...(params.description ? { description: params.description } : {}),
        runtime: { kind: 'custom' },
        primary: 'sessions',
        capabilities: {
            sessions: {
                open: ['create'],
                delivery: ['newTurn'],
                cancel: true,
            },
        },
    } satisfies PluginAgentContributionV2;
}

const rnDisplay = {
    titleKey: 'title',
    descriptionKey: 'description',
    iconToken: 'browser',
    tone: 'info',
} as const;

function createEnabledReactNativeBundlesFeatureDecision() {
    return createFeatureDecision({
        featureId: 'plugins.ui.reactNativeBundles',
        state: 'enabled',
        blockedBy: null,
        blockerCode: 'none',
        diagnostics: [],
        evaluatedAt: 0,
        scope: { scopeKind: 'runtime' },
    });
}

function createDisabledReactNativeBundlesFeatureDecision() {
    return createFeatureDecision({
        featureId: 'plugins.ui.reactNativeBundles',
        state: 'disabled',
        blockedBy: 'local_policy',
        blockerCode: 'feature_disabled',
        diagnostics: ['feature_disabled'],
        evaluatedAt: 0,
        scope: { scopeKind: 'runtime' },
    });
}

function createEnabledHostedWebFeatureDecision() {
    return createFeatureDecision({
        featureId: 'plugins.ui.hostedWeb',
        state: 'enabled',
        blockedBy: null,
        blockerCode: 'none',
        diagnostics: [],
        evaluatedAt: 0,
        scope: { scopeKind: 'runtime' },
    });
}

const readyReactNativeBackendOpts = {
    reactNativeHostRuntime: {
        platform: 'ios',
        channel: 'internal',
        hostUiApiVersion: '1.0.0',
    },
} as const;

function createActionFormConnectedAccountManifest(input: Readonly<{
    optional?: boolean;
    secondSelect?: boolean;
    pluginOnly?: boolean;
    useOnly?: boolean;
    acceptsTeamResource?: boolean;
    eventSource?: boolean;
}> = {}) {
    const primaryAccess = {
        id: 'select-account',
        capability: 'connectedAccounts' as const,
        reason: 'Select an account for this Action form',
        scope: {
            serviceRefs: ['account'],
            operations: input.useOnly ? ['use' as const] : ['select' as const, 'use' as const],
        },
    };
    const secondAccess = {
        id: 'second-select-account',
        capability: 'connectedAccounts' as const,
        reason: 'Select a second account for this Action form',
        scope: {
            serviceRefs: ['account'],
            operations: ['select' as const],
        },
    };
    const credentialSchema = input.acceptsTeamResource
        ? connectedAccountActionFormSelectionV1JsonSchema()
        : QualifiedConnectedAccountRefJsonSchema;
    const credentialMapping = { path: 'credentialRef', purpose: primaryAccess.id };
    const sourceConfigSchema = { type: 'object' as const, properties: { credentialRef: credentialSchema },
        required: ['credentialRef'], additionalProperties: false };
    return normalizePluginManifestV2(createPluginManifestV2Fixture({
        id: 'acme.action-form',
        hostAccess: {
            required: input.optional ? [] : [primaryAccess, ...(input.secondSelect ? [secondAccess] : [])],
            optional: input.optional ? [primaryAccess, ...(input.secondSelect ? [secondAccess] : [])] : [],
        },
        contributes: {
            connectedAccountDescriptors: [{
                id: 'account',
                title: 'Account',
                authentication: {
                    defaultModeId: 'manual',
                    modes: [{
                        id: 'manual',
                        kind: 'manual',
                        outcomeReconciliation: 'none',
                        fields: [{ id: 'token', title: 'Token', schema: { type: 'string' }, secret: true }],
                    }],
                },
            }],
            actions: [{
                id: 'run',
                title: 'Run',
                scopes: ['global'],
                surfaces: input.pluginOnly ? ['plugin'] : input.eventSource ? ['ui', 'plugin'] : ['ui'],
                ...(input.pluginOnly ? {} : { placementBindings: ['commandPalette'] as const }),
                dangerLevel: 'safe',
                execution: { target: 'daemon' },
                hostAccess: [primaryAccess.id, ...(input.secondSelect ? [secondAccess.id] : [])],
                connectedAccountPurposeBindings: [credentialMapping],
                inputSchema: sourceConfigSchema,
                ...(input.eventSource ? { resultSchema: createPluginEventAutomationSetupResultV1JsonSchema(1, sourceConfigSchema) } : {}),
                inputHints: {
                    fields: [{
                        path: 'credentialRef',
                        title: 'Connected Account',
                        widget: 'select',
                        connectedAccountOptions: true,
                    }],
                },
            }, ...(input.eventSource ? [{
                id: 'resume-watch',
                title: 'Resume watching',
                scopes: ['global'],
                surfaces: ['plugin'],
                dangerLevel: 'writesLocal',
                execution: { target: 'daemon' },
                inputSchema: PluginEventAutomationHistoryGapResetActionInputV1JsonSchema,
                resultSchema: PluginEventAutomationHistoryGapResetActionResultV1JsonSchema,
            }] : [])],
            ...(input.eventSource ? { events: [{
                id: 'watch', kind: 'event', title: 'Watch changes',
                payloadSchema: { type: 'object', additionalProperties: false },
                automation: {
                    v: 1, eligible: true, source: {
                        sourceContractVersion: 1, supportedObservationTransports: ['checkpointedPull'],
                        sourceConfigSchema, setupActionRef: { pluginId: 'acme.action-form', localId: 'run' },
                        historyGapResetActionRef: { pluginId: 'acme.action-form', localId: 'resume-watch' },
                        connectedAccountPurposeBindings: [credentialMapping],
                    },
                },
            }] } : {}),
        },
    }));
}

function createActionFormRegistry(manifest: ReturnType<typeof createActionFormConnectedAccountManifest>) {
    const normalized = buildPluginContributionRegistry({ loadedPlugins: [{
        pluginId: manifest.id,
        pluginRootPath: `/plugins/${manifest.id}`,
        manifestPath: `/plugins/${manifest.id}/.happier-plugin/plugin.json`,
        daemonEntryPath: `/plugins/${manifest.id}/daemon.mjs`,
        devDaemonEntryPath: null,
        sourceSpec: { kind: 'path', locator: `/plugins/${manifest.id}`, trustPolicy: 'local_trusted', installPolicy: 'link' },
        manifest,
    }] });
    return createResolvedContributionRegistry({
        occurrenceIdsByPluginId: { [manifest.id]: ACTION_FORM_OCCURRENCE_ID },
        actions: normalized.actions.map((action): ResolvedActionContribution => ({
            ...action, provenance: 'external', source: { kind: 'path' },
        })),
        events: normalized.events.map(event => ({ ...event, provenance: 'external', source: { kind: 'path' } })),
        activationTargets: [{
            provenance: 'external',
            source: { kind: 'path' },
            pluginId: manifest.id,
            manifestPath: `/plugins/${manifest.id}/.happier-plugin/plugin.json`,
            daemonEntryPath: `/plugins/${manifest.id}/daemon.mjs`,
            sourceSpec: {
                kind: 'path',
                locator: `/plugins/${manifest.id}`,
                trustPolicy: 'local_trusted',
                installPolicy: 'link',
            },
            activationEvents: ['startup'],
            manifest,
        }],
    });
}

type TargetActionInvocationRuntime = NonNullable<
    ResolvedExecutablePluginRuntimeRegistry['targetActionInvocations']
>;

function unexpectedManagedGithubRepositoryHook(): TargetActionInvocationRuntime['writeManagedGithubRepositoryHook'] {
    return async () => { throw new Error('unexpected_managed_github_repository_hook'); };
}

const unexpectedCurrentGithubPreviewSource: TargetActionInvocationRuntime['readCurrentGithubPreviewSource'] = async () => {
    throw new Error('unexpected_current_github_preview_source');
};

function createActionFormTargetInvocationRuntime(input: Readonly<{
    current?: boolean;
    isCurrent?: () => boolean;
    visible?: boolean;
}> = {}): TargetActionInvocationRuntime {
    return {
        expects: (pluginId: string, localId: string) => (
            (input.isCurrent?.() ?? input.current !== false)
            && pluginId === 'acme.action-form'
            && localId === 'run'
        ),
        has: (pluginId: string, localId: string) => (
            (input.isCurrent?.() ?? input.current !== false)
            && pluginId === 'acme.action-form'
            && localId === 'run'
        ),
        evaluateCatalogPolicy: () => ({
            outcome: input.visible === false ? 'unavailable' as const : 'visible' as const,
            code: input.visible === false ? 'plugin_contribution_not_applicable' : 'plugin_action_available',
            requiresCurrentIntent: false,
        }),
        prepare: vi.fn<TargetActionInvocationRuntime['prepare']>(async () => ({
            kind: 'settled',
            result: { status: 'executed', value: null },
        })),
        invoke: vi.fn<TargetActionInvocationRuntime['invoke']>(async () => ({
            status: 'executed',
            value: null,
        })),
        readCurrentGithubPreviewSource: unexpectedCurrentGithubPreviewSource,
        writeManagedGithubRepositoryHook: unexpectedManagedGithubRepositoryHook(),
        refresh: vi.fn<TargetActionInvocationRuntime['refresh']>(),
        dispose: vi.fn<TargetActionInvocationRuntime['dispose']>(),
    };
}

type ActionFormOptionsResolve = DaemonConnectedAccountPurposeBindingRuntime['listActionFormConnectedAccountOptions'];
const ACTION_FORM_OCCURRENCE_ID = createPluginRuntimeOccurrenceId('acme.action-form');

async function registerActionFormOptionsHandler(input: Readonly<{
    manifest: ReturnType<typeof createActionFormConnectedAccountManifest>;
    resolveGeneration: () => Promise<number>;
    runtimeGeneration?: number;
    targetActionInvocations: TargetActionInvocationRuntime;
    listActionFormConnectedAccountOptions: ActionFormOptionsResolve;
}>) {
    const projectionModule = await import('./daemonContributionRegistryProjection');
    const { handlers, registrar } = createRegistrar();
    projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar, {
        resolveRuntimeRegistry: async () => createRuntimeRegistry(
            createActionFormRegistry(input.manifest),
            {
                generation: input.runtimeGeneration ?? 7,
                targetActionInvocations: input.targetActionInvocations,
            },
        ),
        resolveGeneration: input.resolveGeneration,
        resolveConnectedAccountPurposeBindingRuntime: () => ({
            listActionFormConnectedAccountOptions: input.listActionFormConnectedAccountOptions,
        }),
    });
    const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_ACTION_FORM_CONNECTED_ACCOUNT_OPTIONS_RESOLVE);
    if (!handler) throw new Error('Expected Connected Account Action-form options handler');
    return handler;
}

function createHostedWebPreviewProjectionRegistry() {
    const digest = `sha256:${'a'.repeat(64)}` as PluginUiArtifactDigestV1;
    return createResolvedContributionRegistry({
        agents: [],
        occurrenceIdsByPluginId: {
            'runtime.plugin': createPluginRuntimeOccurrenceId('runtime.plugin'),
        },
        uiRenderersV2: [{
            provenance: 'external',
            source: { kind: 'path' },
            pluginId: 'runtime.plugin',
            identity: { pluginId: 'runtime.plugin', localId: 'preview-web' },
            manifestPath: '/plugins/runtime/plugin.json',
            pluginRootPath: '/plugins/runtime',
            generatedUiArtifactsManifest: {
                version: 2,
                entries: [{
                    artifactId: 'preview-web',
                    tier: 'hostedWeb',
                    entry: 'hosted-web/preview-web/index.html',
                    files: [{
                        relativePath: 'hosted-web/preview-web/index.html',
                        digest,
                        byteSize: 1,
                    }],
                    digest,
                    builtWith: { staging: 'staticDirectory' },
                    hostUiApiRange: '^1.0.0',
                }],
            },
            definition: {
                id: 'preview-web',
                kind: 'hostedWeb',
                source: { kind: 'artifact', artifact: 'preview-web' },
            },
        }],
    });
}

describe('daemon contribution registry projection rpc handler', () => {
    it('reads the Agent selection without projecting unrelated contribution families', async () => {
        const loaded = loadBundledPluginLocatorResult(BUNDLED_FIRST_PARTY_PLUGIN_LOCATORS);
        expect(loaded.pluginFailures).toEqual([]);
        const registry = createResolvedContributionRegistry(projectLoadedPluginContributes({
            loadResult: { loadedPlugins: loaded.loadedPlugins, diagnosticsByPluginId: {} },
            provenance: 'first_party',
            admittedGraph: loaded.admittedGraph,
        }));
        const runtime = await createAdmittedPluginRuntimeFixture({ runtimeOptions: { contributes: registry } });
        let currentRuntime = runtime.registry;
        let successor: typeof runtime | undefined;
        onTestFinished(async () => {
            try { await successor?.dispose(); }
            finally { await runtime.dispose(); }
        });
        const { registerDaemonContributionRegistryProjectionHandler } = await import('./daemonContributionRegistryProjection');
        const { handlers, registrar } = createRegistrar();
        let serverFeatureReads = 0;
        registerDaemonContributionRegistryProjectionHandler(registrar, {
            resolveGeneration: async () => currentRuntime.generation,
            resolveRuntimeRegistry: async () => currentRuntime,
            resolveInstalledPackages: async () => [],
            // The Home feature fetch is a network boundary. Roster discovery
            // must remain independent of UI-feature availability and latency.
            resolveServerFeaturesSnapshot: async () => { serverFeatureReads += 1; return undefined; },
        });
        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)!;
        const full = DaemonContributionRegistryProjectionDescribeResponseSchema.parse(await handler({ machineId: 'm1' }));
        expect(Object.keys(full.projection.agentsById)).toEqual(expect.arrayContaining(['claude', 'codex']));
        expect(Object.keys(full.projection.familiesById).length).toBeGreaterThan(0);
        expect(serverFeatureReads).toBe(1);
        serverFeatureReads = 0;
        const selected = DaemonContributionRegistryProjectionDescribeResponseSchema.parse(await handler({
            machineId: 'm1', selection: 'agents',
        }));
        expect(selected.projection.agentsById).toEqual(full.projection.agentsById);
        expect(selected.projection.familiesById).toEqual({});
        expect(selected.automationEligibleEvents).toBeUndefined();
        expect(selected.composerSurfaceCatalog).toBeUndefined();
        expect(serverFeatureReads).toBe(0);
        successor = await createAdmittedPluginRuntimeFixture({
            happyHomeDir: runtime.happyHomeDir, controller: runtime.controller,
            runtimeOptions: { contributes: createResolvedContributionRegistry({ agents: [] }), pluginIds: [] },
        });
        currentRuntime = successor.registry;
        const empty = DaemonContributionRegistryProjectionDescribeResponseSchema.parse(await handler({
            machineId: 'm1', selection: 'agents',
        }));
        expect(empty.projection.agentsById).toEqual({});
        expect(empty.projection.generation).toBe(2);
    });

    it('describes the admitted bundled Triage app page', async () => {
        const locator = BUNDLED_FIRST_PARTY_PLUGIN_LOCATORS.find((entry) => entry.pluginId === 'happier.triage');
        expect(locator).toBeDefined();
        const loaded = loadBundledPluginLocatorResult([locator!]);
        expect(loaded.pluginFailures).toEqual([]);
        const inputs = projectLoadedPluginContributes({
            loadResult: { loadedPlugins: loaded.loadedPlugins, diagnosticsByPluginId: {} },
            provenance: 'first_party',
        });
        const registry = createResolvedContributionRegistry({
            ...inputs,
            occurrenceIdsByPluginId: {
                'happier.triage': createPluginRuntimeOccurrenceId('happier.triage'),
            },
        });
        const { registerDaemonContributionRegistryProjectionHandler } = await import('./daemonContributionRegistryProjection');
        const { handlers, registrar } = createRegistrar();
        registerDaemonContributionRegistryProjectionHandler(registrar, {
            resolveGeneration: async () => 1,
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            resolveInstalledPackages: async () => [],
        });

        const describe = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        expect(describe).toBeDefined();
        const response = DaemonContributionRegistryProjectionDescribeResponseSchema.parse(await describe!({ machineId: 'm1' }));
        expect(response.projection.familiesById.pluginUi?.entriesById['surfacePlacement:happier.triage:triage'])
            .toMatchObject({
                pluginId: 'happier.triage',
                descriptorId: 'triage',
                binding: {
                    kind: 'destination',
                    container: 'appPage',
                    targetKind: 'app',
                    destination: { pluginId: 'happier.triage', localId: 'triage' },
                },
            });
    });

    it('derives and returns only the current Action-form Connected Account purpose scope', async () => {
        const listActionFormConnectedAccountOptions = vi.fn<ActionFormOptionsResolve>(async () => [{
            value: {
                service: { pluginId: 'acme.action-form', localId: 'account' },
                accountId: 'account-1',
            },
            label: 'Account one',
        }]);
        const handler = await registerActionFormOptionsHandler({
            manifest: createActionFormConnectedAccountManifest(),
            resolveGeneration: async () => 7,
            targetActionInvocations: createActionFormTargetInvocationRuntime(),
            listActionFormConnectedAccountOptions,
        });

        await expect(handler({
            machineId: 'machine-1',
            expectedOccurrenceId: ACTION_FORM_OCCURRENCE_ID,
            qualifiedActionId: 'acme.action-form/run',
            fieldPath: 'credentialRef',
        })).resolves.toEqual({
            ok: true,
            options: [{
                value: {
                    service: { pluginId: 'acme.action-form', localId: 'account' },
                    accountId: 'account-1',
                },
                label: 'Account one',
            }],
            // The scope the daemon derived is carried so a caller can offer connecting that service.
            service: { pluginId: 'acme.action-form', localId: 'account' },
        });
        expect(listActionFormConnectedAccountOptions).toHaveBeenCalledWith({
            purpose: {
                consumer: { pluginId: 'acme.action-form', localId: 'run' },
                purpose: 'select-account',
            },
            serviceRefs: [{ pluginId: 'acme.action-form', localId: 'account' }],
            signal: expect.any(AbortSignal),
        });
    });

    it.each(['personal only', 'finite Team Action', 'Team Event source'] as const)('offers only usable Connected Accounts for a %s declaration', async (declaration) => {
        const personal = {
            value: { service: { pluginId: 'acme.action-form', localId: 'account' }, accountId: 'account-1' },
            label: 'Personal GitHub',
        };
        const team = {
            value: { teamId: 'team-1', selection: { source: 'team_resource', resourceId: 'resource-1', deliveryMode: 'brokered' } },
            label: 'Shared GitHub',
        } as const;
        const direct = { value: { teamId: 'team-1', selection: { source: 'team_resource', resourceId: 'resource-2',
            deliveryMode: 'direct', disclosedMember: personal.value } }, label: 'Direct Team GitHub' } as const;
        const acceptsTeamResource = declaration !== 'personal only';
        const eventSource = declaration === 'Team Event source';
        const handler = await registerActionFormOptionsHandler({
            manifest: createActionFormConnectedAccountManifest({ acceptsTeamResource, eventSource }),
            resolveGeneration: async () => 7,
            targetActionInvocations: createActionFormTargetInvocationRuntime(),
            listActionFormConnectedAccountOptions: async () => [personal, team, direct],
        });

        await expect(handler({
            machineId: 'machine-1', expectedOccurrenceId: ACTION_FORM_OCCURRENCE_ID,
            qualifiedActionId: 'acme.action-form/run', fieldPath: 'credentialRef',
        })).resolves.toEqual({ ok: true, options: [personal, ...(acceptsTeamResource ? [team] : []),
            ...(declaration === 'finite Team Action' ? [direct] : [])], service: { pluginId: 'acme.action-form', localId: 'account' } });
    });

    it('uses the target Action occurrence rather than the aggregate projection generation for Action-form Connected Account options', async () => {
        const projectionGeneration = 5;
        const listActionFormConnectedAccountOptions = vi.fn<ActionFormOptionsResolve>(async () => []);
        const handler = await registerActionFormOptionsHandler({
            manifest: createActionFormConnectedAccountManifest(),
            resolveGeneration: async () => projectionGeneration,
            runtimeGeneration: 1,
            targetActionInvocations: createActionFormTargetInvocationRuntime(),
            listActionFormConnectedAccountOptions,
        });
        const request = {
            machineId: 'machine-1',
            expectedOccurrenceId: ACTION_FORM_OCCURRENCE_ID,
            qualifiedActionId: 'acme.action-form/run',
            fieldPath: 'credentialRef',
        };

        await expect(handler(request)).resolves.toEqual({ ok: true, options: [], service: { pluginId: 'acme.action-form', localId: 'account' } });
        expect(listActionFormConnectedAccountOptions).toHaveBeenCalledOnce();

        await expect(handler({ ...request, expectedOccurrenceId: 'retired-occurrence' })).resolves.toEqual({
            ok: false,
            code: 'plugin_occurrence_stale',
        });
        expect(listActionFormConnectedAccountOptions).toHaveBeenCalledOnce();
    });

    it('resolves a present-user core form option source for a current plugin-only target Action', async () => {
        const listActionFormConnectedAccountOptions = vi.fn<ActionFormOptionsResolve>(async () => []);
        const targetActionInvocations = createActionFormTargetInvocationRuntime({ visible: false });
        const handler = await registerActionFormOptionsHandler({
            manifest: createActionFormConnectedAccountManifest({ pluginOnly: true }),
            resolveGeneration: async () => 7,
            targetActionInvocations,
            listActionFormConnectedAccountOptions,
        });

        await expect(handler({
            machineId: 'machine-1',
            expectedOccurrenceId: ACTION_FORM_OCCURRENCE_ID,
            qualifiedActionId: 'acme.action-form/run',
            fieldPath: 'credentialRef',
        })).resolves.toEqual({ ok: true, options: [], service: { pluginId: 'acme.action-form', localId: 'account' } });
        expect(listActionFormConnectedAccountOptions).toHaveBeenCalledWith({
            purpose: {
                consumer: { pluginId: 'acme.action-form', localId: 'run' },
                purpose: 'select-account',
            },
            serviceRefs: [{ pluginId: 'acme.action-form', localId: 'account' }],
            signal: expect.any(AbortSignal),
        });
        expect(targetActionInvocations.invoke).not.toHaveBeenCalled();
    });

    it('does not invoke Action-form inventory for stale, unavailable, or ungranted declarations, while honoring an explicit field mapping', async () => {
        const request = {
            machineId: 'machine-1',
            expectedOccurrenceId: ACTION_FORM_OCCURRENCE_ID,
            qualifiedActionId: 'acme.action-form/run',
            fieldPath: 'credentialRef',
        };

        const staleList = vi.fn<ActionFormOptionsResolve>(async () => []);
        const stale = await registerActionFormOptionsHandler({
            manifest: createActionFormConnectedAccountManifest(),
            resolveGeneration: async () => 8,
            targetActionInvocations: createActionFormTargetInvocationRuntime(),
            listActionFormConnectedAccountOptions: staleList,
        });
        await expect(stale(request)).resolves.toEqual({ ok: true, options: [], service: { pluginId: 'acme.action-form', localId: 'account' } });
        expect(staleList).toHaveBeenCalledOnce();

        const unmaterializedList = vi.fn<ActionFormOptionsResolve>(async () => []);
        const unmaterialized = await registerActionFormOptionsHandler({
            manifest: createActionFormConnectedAccountManifest(),
            resolveGeneration: async () => 7,
            targetActionInvocations: createActionFormTargetInvocationRuntime({ current: false }),
            listActionFormConnectedAccountOptions: unmaterializedList,
        });
        await expect(unmaterialized(request)).resolves.toEqual({
            ok: false,
            code: 'plugin_action_form_connected_account_options_unavailable',
        });
        expect(unmaterializedList).not.toHaveBeenCalled();

        const optionalList = vi.fn<ActionFormOptionsResolve>(async () => []);
        const optional = await registerActionFormOptionsHandler({
            manifest: createActionFormConnectedAccountManifest({ optional: true }),
            resolveGeneration: async () => 7,
            targetActionInvocations: createActionFormTargetInvocationRuntime(),
            listActionFormConnectedAccountOptions: optionalList,
        });
        await expect(optional(request)).resolves.toEqual({
            ok: false,
            code: 'plugin_action_form_connected_account_options_unavailable',
        });
        expect(optionalList).not.toHaveBeenCalled();

        const multipleSelectList = vi.fn<ActionFormOptionsResolve>(async () => []);
        const multipleSelect = await registerActionFormOptionsHandler({
            manifest: createActionFormConnectedAccountManifest({ secondSelect: true }),
            resolveGeneration: async () => 7,
            targetActionInvocations: createActionFormTargetInvocationRuntime(),
            listActionFormConnectedAccountOptions: multipleSelectList,
        });
        await expect(multipleSelect(request)).resolves.toEqual({ ok: true, options: [], service: { pluginId: 'acme.action-form', localId: 'account' } });
        expect(multipleSelectList).toHaveBeenCalledOnce();

        const zeroSelectList = vi.fn<ActionFormOptionsResolve>(async () => []);
        const zeroSelect = await registerActionFormOptionsHandler({
            manifest: createActionFormConnectedAccountManifest({ useOnly: true }),
            resolveGeneration: async () => 7,
            targetActionInvocations: createActionFormTargetInvocationRuntime(),
            listActionFormConnectedAccountOptions: zeroSelectList,
        });
        await expect(zeroSelect(request)).resolves.toEqual({
            ok: false,
            code: 'plugin_action_form_connected_account_options_unavailable',
        });
        expect(zeroSelectList).not.toHaveBeenCalled();
    });

    it('keeps an Action-form inventory result if only a peer projection generation changes while it resolves', async () => {
        let generation = 7;
        const listActionFormConnectedAccountOptions = vi.fn<ActionFormOptionsResolve>(async () => {
            generation = 8;
            return [];
        });
        const handler = await registerActionFormOptionsHandler({
            manifest: createActionFormConnectedAccountManifest(),
            resolveGeneration: async () => generation,
            targetActionInvocations: createActionFormTargetInvocationRuntime(),
            listActionFormConnectedAccountOptions,
        });

        await expect(handler({
            machineId: 'machine-1',
            expectedOccurrenceId: ACTION_FORM_OCCURRENCE_ID,
            qualifiedActionId: 'acme.action-form/run',
            fieldPath: 'credentialRef',
        })).resolves.toEqual({ ok: true, options: [], service: { pluginId: 'acme.action-form', localId: 'account' } });
        expect(listActionFormConnectedAccountOptions).toHaveBeenCalledOnce();
    });

    it('drops an Action-form inventory result if its target registration retires while it resolves', async () => {
        let current = true;
        const listActionFormConnectedAccountOptions = vi.fn<ActionFormOptionsResolve>(async () => {
            current = false;
            return [];
        });
        const handler = await registerActionFormOptionsHandler({
            manifest: createActionFormConnectedAccountManifest(),
            resolveGeneration: async () => 7,
            targetActionInvocations: createActionFormTargetInvocationRuntime({
                isCurrent: () => current,
            }),
            listActionFormConnectedAccountOptions,
        });

        await expect(handler({
            machineId: 'machine-1',
            expectedOccurrenceId: ACTION_FORM_OCCURRENCE_ID,
            qualifiedActionId: 'acme.action-form/run',
            fieldPath: 'credentialRef',
        })).resolves.toEqual({ ok: false, code: 'plugin_occurrence_stale' });
        expect(listActionFormConnectedAccountOptions).toHaveBeenCalledOnce();
    });

    it('stamps projection entries from the current lease materialization, not merely its machine', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache();
        const registry = createResolvedContributionRegistry({
            agents: [],
            actions: [],
            resources: [],
            activationTargets: [],
            materializationIdsByPluginId: { 'acme.materialized': 'materialization-b' },
            occurrenceIdsByPluginId: {
                'acme.materialized': createPluginRuntimeOccurrenceId('acme.materialized'),
            },
            uiRenderersV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.materialized',
                identity: { pluginId: 'acme.materialized', localId: 'renderer' },
                manifestPath: '/plugins/acme-materialized/.happier-plugin/plugin.json',
                definition: {
                    id: 'renderer',
                    kind: 'declarative',
                    root: { kind: 'text', text: 'Materialized' },
                },
            }],
            uiViewsV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.materialized',
                identity: { pluginId: 'acme.materialized', localId: 'overview' },
                manifestPath: '/plugins/acme-materialized/.happier-plugin/plugin.json',
                definition: {
                    id: 'overview',
                    container: 'detailsTab',
                    target: { kind: 'session' },
                    renderer: 'renderer',
                    title: 'Overview',
                    instancePolicy: 'singleton',
                    headerActions: [],
                },
            }],
        });
        const { handlers, registrar } = createRegistrar();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_projection_fixture',
                machineId: 'machine_projection_fixture',
            }),
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        const raw = await handler!({ machineId: 'machine_projection_fixture' });

        expect(raw).toMatchObject({
            projection: {
                familiesById: {
                    pluginUi: {
                        entriesById: {
                            'surfacePlacement:acme.materialized:overview': {
                                executionOrigin: {
                                    serverIdentityId: 'srv_projection_fixture',
                                    materializationRef: {
                                        machineId: 'machine_projection_fixture',
                                        materializationId: 'materialization-b',
                                        pluginId: 'acme.materialized',
                                    },
                                },
                            },
                        },
                    },
                },
            },
        });
    });

    it('projects current plugin SCM registrations and their canonical connected-service auth through describe', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache();

        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            occurrenceIdsByPluginId: {
                'acme.scm': createPluginRuntimeOccurrenceId('acme.scm'),
            },
                        connectedAccountDescriptors: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.scm',
                definition: {
                    id: 'forge-account',
                    title: 'Acme Forge account',
                    authentication: {
                        defaultModeId: 'manual',
                        modes: [{
                            id: 'manual',
                            kind: 'manual',
                            outcomeReconciliation: 'none',
                            fields: [{
                                id: 'token',
                                title: 'Token',
                                schema: { type: 'string' },
                                secret: true,
                            }],
                        }],
                    },
                },
            }],
            scmBackends: [{
                id: 'stacked',
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.scm',
                definition: {
                    id: 'stacked',
                    title: 'Acme Stacked',
                    kind: 'stacked',
                    capabilities: ['detect', 'status'],
                },
            }],
            scmHostingProviders: [
                {
                    id: 'forge-cloud',
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId: 'acme.scm',
                    definition: {
                        id: 'forge-cloud',
                        title: 'Acme Forge Cloud',
                        kind: 'acme',
                        capabilities: ['detect', 'clone'],
                        authService: 'forge-account',
                    },
                },
                {
                    id: 'forge-enterprise',
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId: 'acme.scm',
                    definition: {
                        id: 'forge-enterprise',
                        title: 'Acme Forge Enterprise',
                        kind: 'acme',
                        capabilities: ['detect', 'clone'],
                        authService: 'forge-account',
                    },
                },
            ],
        });
        const activateContributionsOnDemand = vi.fn(async () => []);
        const runtimeRegistry = createRuntimeRegistry(registry, {
            generation: 41,
            scmBackendsById: new Map([
                ['acme.scm/stacked', {} as never],
            ]),
            scmHostingProvidersById: new Map([
                ['acme.scm/forge-cloud', {} as never],
                ['acme.scm/forge-enterprise', {} as never],
            ]),
            activateContributionsOnDemand,
        });
        const { handlers, registrar } = createRegistrar();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 41,
            resolveInstalledPackages: async () => [],
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        expect(handler).toEqual(expect.any(Function));
        const raw = await handler!({ machineId: 'machine-1' });

        // SCM registrations project from admitted release facts; describing never activates a plugin.
        expect(activateContributionsOnDemand).not.toHaveBeenCalled();
        expect(raw).toMatchObject({
            protocolVersion: 1,
            projection: {
                v: 2,
                generation: 41,
                familiesById: {
                    connectedAccounts: {
                        entriesById: {
                            'acme.scm/forge-account': {
                                id: 'forge-account',
                                serviceId: 'forge-cloud',
                                pluginId: 'acme.scm',
                                authentication: {
                                    defaultModeId: 'manual',
                                    modes: [{
                                        id: 'manual',
                                        kind: 'manual',
                                        outcomeReconciliation: 'none',
                                        fields: [{ id: 'token', title: 'Token', secret: true }],
                                    }],
                                },
                            },
                        },
                    },
                    scmBackends: {
                        entriesById: {
                            'acme.scm/stacked': {
                                id: 'acme.scm/stacked',
                                localId: 'stacked',
                                pluginId: 'acme.scm',
                                displayName: 'Acme Stacked',
                            },
                        },
                    },
                    scmHostingProviders: {
                        entriesById: {
                            'acme.scm/forge-cloud': {
                                id: 'acme.scm/forge-cloud',
                                localId: 'forge-cloud',
                                pluginId: 'acme.scm',
                                authService: { pluginId: 'acme.scm', localId: 'forge-account' },
                            },
                            'acme.scm/forge-enterprise': {
                                id: 'acme.scm/forge-enterprise',
                                localId: 'forge-enterprise',
                                pluginId: 'acme.scm',
                                authService: { pluginId: 'acme.scm', localId: 'forge-account' },
                            },
                        },
                    },
                },
            },
        });
    });

    it('reads a packaged plugin UI resource through the leased per-plugin resource owner', async () => {
        const registry = createResolvedContributionRegistry({ agents: Object.freeze([]) });
        const occurrenceId = createPluginRuntimeOccurrenceId('acme.preview-current');
        const readUiResource = vi.fn(async (params: Readonly<{
            expectedCallerOccurrenceId: string;
            callerPluginId: string;
            resourceId: string;
        }>) => {
            if (params.resourceId !== 'preview-icon') {
                throw new PluginError({
                    code: 'plugin_resource_not_found',
                    message: 'Resource is not declared for this plugin',
                });
            }
            return {
                kind: 'asset' as const,
                contentType: 'image/png',
                digest: `sha256:${'a'.repeat(64)}`,
                bytes: new Uint8Array([1, 2, 3]),
            };
        });
        const runtimeRegistry = {
            ...createRuntimeRegistry(registry),
            generation: 7,
            readPluginOccurrenceId: (pluginId: string) => (
                pluginId === 'acme.preview' ? occurrenceId : null
            ),
            isPluginOccurrenceCurrent: (pluginId: string, candidate: string) => (
                pluginId === 'acme.preview' && candidate === occurrenceId
            ),
            readUiResource,
        };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ);
        expect(handler).toEqual(expect.any(Function));

        await expect(handler?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: occurrenceId,
            callerPluginId: 'acme.preview',
            resource: { pluginId: 'acme.preview', localId: 'preview-icon' },
        })).resolves.toMatchObject({
            ok: true,
            kind: 'asset',
            contentType: 'image/png',
            bytesBase64: 'AQID',
        });
        expect(readUiResource).toHaveBeenCalledWith(expect.objectContaining({
            callerPluginId: 'acme.preview',
            resourceId: 'preview-icon',
            expectedCallerOccurrenceId: occurrenceId,
        }));

        // A reference naming another plugin never reaches the resource owner:
        // the service binds per plugin, so it is not declared for this caller.
        readUiResource.mockClear();
        await expect(handler?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: occurrenceId,
            callerPluginId: 'acme.preview',
            resource: { pluginId: 'other.plugin', localId: 'preview-icon' },
        })).resolves.toMatchObject({ ok: false, code: 'plugin_resource_not_found', reason: 'not_found' });
        expect(readUiResource).not.toHaveBeenCalled();

        // An undeclared resource for the owning plugin still fails through the
        // same taxonomy — the rejection above is not "cross-plugin is special".
        await expect(handler?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: occurrenceId,
            callerPluginId: 'acme.preview',
            resource: { pluginId: 'acme.preview', localId: 'not-declared' },
        })).resolves.toMatchObject({ ok: false, code: 'plugin_resource_not_found', reason: 'not_found' });

        // A replaced caller occurrence is refused before any read.
        await expect(handler?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: 'acme.preview-retired',
            callerPluginId: 'acme.preview',
            resource: { pluginId: 'acme.preview', localId: 'preview-icon' },
        })).resolves.toMatchObject({ ok: false, reason: 'stale_occurrence' });
    });

    it('uses caller occurrence currentness while aggregate projection changes remain private', async () => {
        const registry = createResolvedContributionRegistry({ agents: Object.freeze([]) });
        let projectionGeneration = 7;
        let advanceProjectionAfterRead = false;
        let replaceOccurrenceAfterRead = false;
        const expectedOccurrenceId = createPluginRuntimeOccurrenceId('resource-occurrence');
        let currentOccurrenceId = expectedOccurrenceId;
        const readUiResource = vi.fn(async (params: Readonly<{
            expectedCallerOccurrenceId: string;
            callerPluginId: string;
            resourceId: string;
        }>) => {
            if (params.expectedCallerOccurrenceId !== expectedOccurrenceId) {
                throw new PluginError({
                    code: 'plugin_generation_stale',
                    message: 'Plugin occurrence is stale',
                });
            }
            if (advanceProjectionAfterRead) projectionGeneration = 8;
            if (replaceOccurrenceAfterRead) {
                currentOccurrenceId = createPluginRuntimeOccurrenceId('replacement-during-resource-read');
            }
            return {
                kind: 'asset' as const,
                contentType: 'image/png',
                digest: `sha256:${'a'.repeat(64)}`,
                bytes: new Uint8Array([1, 2, 3]),
            };
        });
        const runtimeRegistry = {
            ...createRuntimeRegistry(registry),
            generation: 8,
            readPluginOccurrenceId: () => currentOccurrenceId,
            isPluginOccurrenceCurrent: (_pluginId: string, candidate: string) => candidate === currentOccurrenceId,
            readUiResource,
        };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => projectionGeneration,
            resolveInstalledPackages: async () => [],
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ);
        await expect(handler?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            resource: { pluginId: 'acme.preview', localId: 'preview-icon' },
        })).resolves.toMatchObject({
            ok: true,
            kind: 'asset',
            bytesBase64: 'AQID',
        });
        expect(readUiResource).toHaveBeenCalledWith(expect.objectContaining({
            expectedCallerOccurrenceId: expectedOccurrenceId,
        }));

        projectionGeneration = 7;
        advanceProjectionAfterRead = false;
        replaceOccurrenceAfterRead = true;
        await expect(handler?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            resource: { pluginId: 'acme.preview', localId: 'preview-icon' },
        })).resolves.toMatchObject({ ok: false, reason: 'stale_occurrence' });

        currentOccurrenceId = expectedOccurrenceId;
        replaceOccurrenceAfterRead = false;
        advanceProjectionAfterRead = true;
        await expect(handler?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            resource: { pluginId: 'acme.preview', localId: 'preview-icon' },
        })).resolves.toMatchObject({
            ok: true,
            kind: 'asset',
        });

        currentOccurrenceId = createPluginRuntimeOccurrenceId('replacement-resource-occurrence');
        readUiResource.mockClear();
        await expect(handler?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            resource: { pluginId: 'acme.preview', localId: 'preview-icon' },
        })).resolves.toMatchObject({
            ok: false,
            code: 'plugin_occurrence_stale',
            reason: 'stale_occurrence',
        });
        expect(readUiResource).not.toHaveBeenCalled();
    });

    it('searches one current composer-reference provider through the leased registration owner', async () => {
        const occurrenceId = createPluginRuntimeOccurrenceId('acme.issues-current');
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            occurrenceIdsByPluginId: { 'acme.issues': occurrenceId },
        });
        let projectionGeneration = 7;
        let advanceProjectionAfterSearch = false;
        let replaceOccurrenceAfterSearch = false;
        let currentOccurrenceId = occurrenceId;
        const search = vi.fn(async (input: Readonly<{
            reference: Readonly<{ pluginId: string; localId: string }>;
            query: string;
            trigger: '$' | '@' | '/';
            signal: AbortSignal;
        }>) => {
            if (advanceProjectionAfterSearch) projectionGeneration = 8;
            if (replaceOccurrenceAfterSearch) {
                currentOccurrenceId = createPluginRuntimeOccurrenceId('replacement-during-composer-search');
            }
            return [{ id: 'issue:42', label: 'Issue 42', description: 'Open incident' }];
        });
        let runtimeGeneration = 7;
        let composerReferences: ResolvedExecutablePluginRuntimeRegistry['composerReferences'] = {
            list: () => [{ pluginId: 'acme.issues', localId: 'issues' }],
            search,
            resolve: vi.fn(),
        };
        const runtimeRegistry = {
            ...createRuntimeRegistry(registry),
            readPluginOccurrenceId: (pluginId: string) => (
                pluginId === 'acme.issues' ? currentOccurrenceId : null
            ),
            isPluginOccurrenceCurrent: (pluginId: string, candidate: string) => (
                pluginId === 'acme.issues' && candidate === currentOccurrenceId
            ),
            get generation() {
                return runtimeGeneration;
            },
            get composerReferences() {
                return composerReferences;
            },
        };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => projectionGeneration,
            resolveInstalledPackages: async () => [],
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_COMPOSER_REFERENCE_SEARCH);
        expect(handler).toEqual(expect.any(Function));

        const signal = new AbortController().signal;
        await expect(handler?.({
            machineId: 'machine-1',
            expectedOccurrenceId: occurrenceId,
            reference: { pluginId: 'acme.issues', localId: 'issues' },
            trigger: '$',
            query: 'e\u0301',
        }, { signal })).resolves.toEqual({
            ok: true,
            reference: { pluginId: 'acme.issues', localId: 'issues' },
            page: [{ id: 'issue:42', label: 'Issue 42', description: 'Open incident' }],
        });
        expect(search).toHaveBeenCalledWith({
            reference: { pluginId: 'acme.issues', localId: 'issues' },
            query: 'é',
            trigger: '$',
            signal,
            approvalContext: expect.objectContaining({ authority: 'account_automation' }),
        });

        await expect(handler?.({
            machineId: 'machine-1',
            expectedOccurrenceId: occurrenceId,
            reference: { pluginId: 'acme.issues', localId: 'issues' },
            query: 'issue',
        }, { signal })).resolves.toMatchObject({ ok: true });
        expect(search).toHaveBeenLastCalledWith({
            reference: { pluginId: 'acme.issues', localId: 'issues' },
            query: 'issue',
            trigger: '@',
            signal,
            approvalContext: expect.objectContaining({ authority: 'account_automation' }),
        });
        expect(search).toHaveBeenCalledTimes(2);

        await expect(handler?.({
            machineId: 'machine-1',
            expectedOccurrenceId: occurrenceId,
            provider: { pluginId: 'acme.issues', localId: 'issues' },
            trigger: '$',
            query: 'issue',
        })).resolves.toMatchObject({ ok: false, reason: 'invalid_payload' });
        expect(search).toHaveBeenCalledTimes(2);

        search.mockClear();
        await expect(handler?.({
            machineId: 'machine-1',
            expectedOccurrenceId: 'acme.issues-retired',
            reference: { pluginId: 'acme.issues', localId: 'issues' },
            trigger: '$',
            query: 'issue',
        })).resolves.toMatchObject({ ok: false, reason: 'stale_occurrence' });
        expect(search).not.toHaveBeenCalled();

        // A retained activation generation is private to the lease. A current
        // public projection call remains valid after an unrelated peer update.
        runtimeGeneration = 8;
        await expect(handler?.({
            machineId: 'machine-1',
            expectedOccurrenceId: occurrenceId,
            reference: { pluginId: 'acme.issues', localId: 'issues' },
            trigger: '$',
            query: 'issue',
        })).resolves.toMatchObject({ ok: true });
        expect(search).toHaveBeenCalledOnce();

        advanceProjectionAfterSearch = true;
        await expect(handler?.({
            machineId: 'machine-1',
            expectedOccurrenceId: occurrenceId,
            reference: { pluginId: 'acme.issues', localId: 'issues' },
            trigger: '$',
            query: 'peer-update',
        })).resolves.toMatchObject({ ok: true });
        expect(search).toHaveBeenCalledTimes(2);

        projectionGeneration = 7;
        replaceOccurrenceAfterSearch = true;
        await expect(handler?.({
            machineId: 'machine-1',
            expectedOccurrenceId: occurrenceId,
            reference: { pluginId: 'acme.issues', localId: 'issues' },
            trigger: '$',
            query: 'replacement-during-search',
        })).resolves.toMatchObject({ ok: false, reason: 'stale_occurrence' });

        projectionGeneration = 7;
        currentOccurrenceId = occurrenceId;
        replaceOccurrenceAfterSearch = false;
        runtimeGeneration = 7;
        composerReferences = undefined;
        await expect(handler?.({
            machineId: 'machine-1',
            expectedOccurrenceId: occurrenceId,
            reference: { pluginId: 'acme.issues', localId: 'issues' },
            trigger: '$',
            query: 'issue',
        })).resolves.toMatchObject({ ok: false, code: 'composer_reference_unavailable', reason: 'unavailable' });
    });

    it('does not register the retired daemon-owned Composer attachment prepare RPC', async () => {
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(
                createResolvedContributionRegistry({ agents: Object.freeze([]) }),
            ),
            resolveGeneration: async () => 1,
            resolveInstalledPackages: async () => [],
        });

        expect(Reflect.has(RPC_METHODS, 'DAEMON_PLUGIN_COMPOSER_ATTACHMENT_PREPARE')).toBe(false);
        expect([...handlers.keys()]).not.toContain('daemon.plugins.composerAttachments.prepare');
    });

    it('carries a live resource invalidation over the watch triple and keeps its failures in one taxonomy', async () => {
        // The transport adapter's own decisions: a cross-plugin reference is
        // refused before the owner is asked, every owner failure lands in one
        // coarse reason vocabulary, and retirement is idempotent. The producing
        // vertical underneath is proven composed in
        // `resolveExecutablePluginRuntimeRegistry.dynamicResources.test.ts`.
        const registry = createResolvedContributionRegistry({ agents: Object.freeze([]) });
        let projectionGeneration = 5;
        let advanceProjectionAfterOpen = false;
        let advanceProjectionAfterPoll = false;
        const expectedOccurrenceId = createPluginRuntimeOccurrenceId('watch-occurrence');
        let currentOccurrenceId = expectedOccurrenceId;
        let replaceOccurrenceAfterOpen = false;
        const openUiResourceWatch = vi.fn<NonNullable<
            ResolvedExecutablePluginRuntimeRegistry['openUiResourceWatch']
        >>(async (params) => {
            if (params.expectedCallerOccurrenceId !== expectedOccurrenceId) {
                throw new PluginError({ code: 'plugin_generation_stale', message: 'stale' });
            }
            if (params.resourceId !== 'live-status') {
                throw new PluginError({ code: 'plugin_resource_not_found', message: 'not declared' });
            }
            if (advanceProjectionAfterOpen) projectionGeneration = 6;
            if (replaceOccurrenceAfterOpen) currentOccurrenceId = createPluginRuntimeOccurrenceId('replacement-occurrence');
            return { subscriptionId: params.subscriptionId, digest: `sha256:${'b'.repeat(64)}` };
        });
        const pollUiResourceWatch = vi.fn<NonNullable<
            ResolvedExecutablePluginRuntimeRegistry['pollUiResourceWatch']
        >>(async (params) => {
            if (params.expectedCallerOccurrenceId !== expectedOccurrenceId) {
                throw new PluginError({ code: 'plugin_generation_stale', message: 'stale' });
            }
            if (params.subscriptionId !== 'surface-1') {
                throw new PluginError({
                    code: 'plugin_resource_subscription_unknown',
                    message: 'not established',
                });
            }
            if (advanceProjectionAfterPoll) projectionGeneration = 6;
            return {
                status: 'event' as const,
                event: {
                    version: 1 as const,
                    subscriptionId: 'surface-1',
                    kind: 'invalidated' as const,
                    digest: `sha256:${'c'.repeat(64)}`,
                },
            };
        });
        const closeUiResourceWatch = vi.fn<NonNullable<
            ResolvedExecutablePluginRuntimeRegistry['closeUiResourceWatch']
        >>(() => true);
        const runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry = {
            ...createRuntimeRegistry(registry),
            generation: 1,
            readPluginOccurrenceId: () => currentOccurrenceId,
            isPluginOccurrenceCurrent: (_pluginId, candidate) => candidate === currentOccurrenceId,
            openUiResourceWatch,
            pollUiResourceWatch,
            closeUiResourceWatch,
        };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => projectionGeneration,
            resolveInstalledPackages: async () => [],
        });

        const open = handlers.get(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_OPEN);
        const next = handlers.get(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_NEXT);
        const close = handlers.get(RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_WATCH_CLOSE);

        await expect(open?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            subscriptionId: 'surface-1',
            resource: { pluginId: 'acme.preview', localId: 'live-status' },
        })).resolves.toMatchObject({
            ok: true,
            subscriptionId: 'surface-1',
            digest: `sha256:${'b'.repeat(64)}`,
        });

        // The signal carries a digest and no bytes: `readResource` stays the
        // single snapshot authority.
        await expect(next?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            subscriptionId: 'surface-1',
        })).resolves.toEqual({
            ok: true,
            status: 'event',
            event: {
                version: 1,
                subscriptionId: 'surface-1',
                kind: 'invalidated',
                digest: `sha256:${'c'.repeat(64)}`,
            },
        });

        openUiResourceWatch.mockClear();
        await expect(open?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            subscriptionId: 'surface-2',
            resource: { pluginId: 'other.plugin', localId: 'live-status' },
        })).resolves.toMatchObject({ ok: false, code: 'plugin_resource_not_found', reason: 'not_found' });
        expect(openUiResourceWatch).not.toHaveBeenCalled();

        await expect(open?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: '4',
            callerPluginId: 'acme.preview',
            subscriptionId: 'surface-3',
            resource: { pluginId: 'acme.preview', localId: 'live-status' },
        })).resolves.toMatchObject({ ok: false, reason: 'stale_occurrence' });
        expect(openUiResourceWatch).not.toHaveBeenCalled();

        pollUiResourceWatch.mockClear();
        await expect(next?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: '4',
            callerPluginId: 'acme.preview',
            subscriptionId: 'surface-1',
        })).resolves.toMatchObject({ ok: false, reason: 'stale_occurrence' });
        expect(pollUiResourceWatch).not.toHaveBeenCalled();

        await expect(next?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            subscriptionId: 'never-opened',
        })).resolves.toMatchObject({ ok: false, reason: 'unknown_subscription' });

        // A poll budget outside the protocol bounds is a client mistake, not an
        // instruction to park for an arbitrary time.
        await expect(next?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            subscriptionId: 'surface-1',
            waitMs: 10,
        })).resolves.toMatchObject({ ok: false, reason: 'invalid_payload' });

        advanceProjectionAfterOpen = true;
        openUiResourceWatch.mockClear();
        await expect(open?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            subscriptionId: 'surface-after-peer-update',
            resource: { pluginId: 'acme.preview', localId: 'live-status' },
        })).resolves.toMatchObject({ ok: true });
        expect(openUiResourceWatch).toHaveBeenCalledWith(expect.objectContaining({
            expectedCallerOccurrenceId: expectedOccurrenceId,
        }));

        projectionGeneration = 5;
        advanceProjectionAfterOpen = false;
        advanceProjectionAfterPoll = true;
        pollUiResourceWatch.mockClear();
        await expect(next?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            subscriptionId: 'surface-1',
        })).resolves.toMatchObject({ ok: true });
        expect(pollUiResourceWatch).toHaveBeenCalledWith(expect.objectContaining({
            expectedCallerOccurrenceId: expectedOccurrenceId,
        }));

        projectionGeneration = 5;
        advanceProjectionAfterOpen = false;
        replaceOccurrenceAfterOpen = true;
        await expect(open?.({
            machineId: 'machine-1',
            expectedCallerOccurrenceId: expectedOccurrenceId,
            callerPluginId: 'acme.preview',
            subscriptionId: 'surface-replaced-during-open',
            resource: { pluginId: 'acme.preview', localId: 'live-status' },
        })).resolves.toMatchObject({ ok: false, reason: 'stale_occurrence' });

        await expect(close?.({
            machineId: 'machine-1',
            callerPluginId: 'acme.preview',
            subscriptionId: 'surface-1',
        })).resolves.toEqual({ ok: true, closed: true });
    });

    it('keeps the public projection revision current while retained activation leases preserve their internal generation', async () => {
        const pluginId = 'acme.retained';
        const retainedOccurrenceId = createPluginRuntimeOccurrenceId(pluginId);
        const manifest = readCanonicalPluginManifest(createPluginManifestV2Fixture({
            schemaVersion: 2,
            id: pluginId,
            version: '1.0.0',
            displayName: 'Retained plugin',
            description: 'Retained activation generation fixture',
            engines: { happier: '^0.3.0' },
            runtime: { apiVersion: 1 },
            entrypoints: { daemon: './daemon.mjs' },
            activation: { events: [{ kind: 'startup' }] },
            hostAccess: { required: [], optional: [] },
            contributes: {
                actions: [{
                    id: 'roundtrip',
                    title: 'Roundtrip',
                    scopes: ['global'],
                    surfaces: ['ui'],
                    placementBindings: ['composer.primary'],
                    dangerLevel: 'safe',
                    execution: { target: 'daemon' },
                }],
            },
        }));
        if (!manifest) throw new Error('Expected retained activation manifest fixture to normalize');
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [{
                ...createStructuredActionFixture({ id: 'roundtrip', placementBindings: ['composer.primary'] }),
                pluginId,
            }],
            occurrenceIdsByPluginId: { [pluginId]: retainedOccurrenceId },
            activationTargets: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId,
                manifestPath: '/plugins/acme.retained/.happier-plugin/plugin.json',
                daemonEntryPath: '/plugins/acme.retained/daemon.mjs',
                sourceSpec: {
                    kind: 'path',
                    locator: '/plugins/acme.retained',
                    trustPolicy: 'local_trusted',
                    installPolicy: 'link',
                },
                activationEvents: ['startup'],
                manifest,
            }],
            introspectionContributions: [{
                pluginId,
                pluginVersion: '1.0.0',
                source: 'localPath',
                // The describe's lifecycle table carries the family a client
                // reads (composer references); the retained lease is observed there.
                family: 'composerReferences',
                identity: { kind: 'localId', localId: 'roundtrip' },
                registration: 'required',
                consumer: 'composer-reference-host',
                platforms: ['cli'],
            }],
        });
        const runtimeRegistry = createRuntimeRegistry(registry, {
            generation: 1,
            targetActivationFacts: [{
                pluginId,
                pluginVersion: '1.0.0',
                source: 'localPath',
                occurrenceId: retainedOccurrenceId,
                host: 'daemon',
                platform: 'darwin',
                occurredAtMs: 10,
                status: 'active',
                required: [{ family: 'composerReferences', localId: 'roundtrip' }],
                bound: [{ family: 'composerReferences', localId: 'roundtrip' }],
                diagnostics: [],
            }],
        });
        executePluginActionIfAvailableMock.mockResolvedValueOnce({
            matched: true,
            result: { ok: true, result: { retained: true } },
        });
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 5,
            resolveInstalledPackages: async () => [],
        });

        const describe = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        await expect(describe?.({ machineId: 'machine-1' })).resolves.toMatchObject({
            projection: {
                generation: 5,
                contributionIntrospection: {
                    contributions: [{
                        contribution: { qualifiedId: `${pluginId}/composerReferences/roundtrip` },
                        registration: { requirement: 'required', state: 'bound', occurrenceId: retainedOccurrenceId },
                        activation: { state: 'active', occurrenceId: retainedOccurrenceId },
                    }],
                    diagnostics: [],
                },
            },
        });

        const executeAction = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        await expect(executeAction?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: retainedOccurrenceId,
            qualifiedActionId: `${pluginId}/roundtrip`,
            input: { operation: 'retained' },
            executionSurface: 'ui',
            sessionId: 'session-1',
            invocation: sessionComposerInvocation,
        })).resolves.toEqual({
            ok: true,
            result: { retained: true },
        });
    });

    it('does not reject a structured-message Action when only the aggregate projection generation differs', async () => {
        const action = createStructuredActionFixture({ id: 'open-preview', placementBindings: ['composer.primary'] });
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [action],
                    });
        const runtimeRegistry = {
            ...createRuntimeRegistry(registry),
            generation: 7,
        };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
        });
        executePluginActionIfAvailableMock.mockResolvedValueOnce({
            matched: true,
            result: { ok: true, result: { opened: true } },
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/open-preview',
            input: { previewId: 'preview-1' },
            sessionId: 'session-1',
            executionSurface: 'ui',
            invocation: sessionComposerInvocation,
        })).resolves.toEqual({ ok: true, result: { opened: true } });
    });

    it('reads one current Action\'s declared schemas for its exact projected occurrence', async () => {
        const action = createStructuredActionFixture({ id: 'open-preview', placementBindings: [] });
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [action],
            occurrenceIdsByPluginId: { [action.pluginId!]: '7' as PluginRuntimeOccurrenceId },
        });
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
        });
        const read = handlers.get(RPC_METHODS.DAEMON_PLUGIN_ACTION_SCHEMAS_READ);
        if (!read) throw new Error('Expected the Action schema read handler');

        await expect(read({
            machineId: 'machine-1',
            expectedOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/open-preview',
        })).resolves.toEqual({
            ok: true,
            inputSchema: action.definition.inputSchema,
            outputSchema: action.definition.outputSchema,
        });
        // A reloaded plugin answers only for its new occurrence.
        await expect(read({
            machineId: 'machine-1',
            expectedOccurrenceId: '8',
            qualifiedActionId: 'acme.preview/open-preview',
        })).resolves.toEqual({ ok: false, code: 'plugin_occurrence_stale' });
        await expect(read({
            machineId: 'machine-1',
            expectedOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/missing',
        })).resolves.toEqual({ ok: false, code: 'plugin_action_schemas_unavailable' });
        await expect(read({ machineId: 'machine-1' })).resolves.toEqual({
            ok: false,
            code: 'plugin_action_schemas_request_invalid',
        });
    });

    it('preserves absent versus declared input schemas from manifest through RPC and client invocation', async () => {
        for (const inputSchema of [undefined, {}]) {
            const pluginId = 'acme.inputless';
            const manifest = readCanonicalPluginManifest(createPluginManifestV2Fixture({
                id: pluginId,
                contributes: { actions: [{
                    id: 'check', title: 'Check', scopes: ['global'], surfaces: ['plugin'],
                    dangerLevel: 'safe', execution: { target: 'daemon' },
                    ...(inputSchema === undefined ? {} : { inputSchema }),
                }] },
            }));
            if (!manifest) throw new Error('Expected inputless manifest');
            const [action] = buildPluginContributionRegistry({ loadedPlugins: [{
                pluginId, pluginRootPath: '/plugins/inputless',
                manifestPath: '/plugins/inputless/.happier-plugin/plugin.json',
                daemonEntryPath: '/plugins/inputless/daemon.mjs', devDaemonEntryPath: null,
                sourceSpec: { kind: 'path', locator: '/plugins/inputless', trustPolicy: 'local_trusted', installPolicy: 'link' },
                manifest,
            }] }).actions;
            if (!action) throw new Error('Expected normalized Action');
            const registry = createResolvedContributionRegistry({
                agents: [], actions: [{ ...action, provenance: 'external', source: { kind: 'path' } }],
                occurrenceIdsByPluginId: { [pluginId]: '7' as PluginRuntimeOccurrenceId },
            });
            const { handlers, registrar } = createRegistrar();
            const projectionModule = await import('./daemonContributionRegistryProjection');
            projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
                resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
                resolveGeneration: async () => 7, resolveInstalledPackages: async () => [],
            });
            const read = handlers.get(RPC_METHODS.DAEMON_PLUGIN_ACTION_SCHEMAS_READ);
            if (!read) throw new Error('Expected registered schema reader');
            const schemas = DaemonPluginActionSchemasReadResponseSchema.parse(await read({
                machineId: 'machine-1', expectedOccurrenceId: '7', qualifiedActionId: `${pluginId}/check`,
            }));
            if (!schemas.ok) throw new Error('Expected current Action schemas');
            expect(schemas.inputSchema).toEqual(inputSchema);
            const invocation = createPluginActionInvocation({
                pluginId, localId: 'check', inputSchema: schemas.inputSchema,
                declaration: action.definition,
                occurrenceSignal: new AbortController().signal, isCurrent: () => true,
            });
            const outcome = await invocation.invoke(undefined, { handler: ({ input }) => ({ received: input }) });
            expect(outcome).toEqual(inputSchema === undefined
                ? { status: 'executed', value: { received: null } }
                : { status: 'invalid', code: 'plugin_action_input_schema_invalid', message: expect.any(String) });
        }
    });

    it('projects only canonical PluginError recovery facts across structured Action RPC', async () => {
        const action = createStructuredActionFixture({ id: 'setup-source', placementBindings: ['composer.primary'] });
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [action],
        });
        const runtimeRegistry = { ...createRuntimeRegistry(registry), generation: 7 };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
        });
        executePluginActionIfAvailableMock.mockResolvedValueOnce({
            matched: true,
            result: {
                ok: false,
                errorCode: 'channels_connection_required',
                error: 'Set up Channels first',
                retryable: false,
                data: {
                    details: { setupRequired: true },
                    privateProviderFact: 'must-not-cross',
                    remediation: {
                        kind: 'openSettings',
                        path: '/settings/plugins/happier.channels/connections',
                    },
                },
            },
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/setup-source',
            input: {},
            executionSurface: 'ui',
            sessionId: 'session-1',
            invocation: sessionComposerInvocation,
        })).resolves.toEqual({
            ok: false,
            code: 'channels_connection_required',
            message: 'Set up Channels first',
            retryable: false,
            details: { setupRequired: true },
            remediation: {
                kind: 'openSettings',
                path: '/settings/plugins/happier.channels/connections',
            },
        });
    });

    it('observes the normal tracked daemon Action invocation with stable request correlation', async () => {
        const occurrenceId = createPluginRuntimeOccurrenceId('contributor-occurrence-current');
        const trackedAction = createStructuredActionFixture({
            id: 'publish',
            placementBindings: ['composer.primary'],
            operation: { version: 1, visibility: 'activity', progress: 'reported', presentation: { onStart: 'detail' } },
        });
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [trackedAction],
            immutableGenerationIdsByPluginId: {
                'acme.preview': 'contributor-generation-current',
            },
            occurrenceIdsByPluginId: { 'acme.preview': occurrenceId },
        });
        const run = vi.fn(async () => ({ published: true }));
        const targetActionInvocations: TargetActionInvocationRuntime = {
            ...createTargetActionInvocationRegistry({ readMachineLocalDatabaseAgentLevel: async () => undefined,
            actions: [{
                pluginId: 'acme.preview',
                pluginVersion: '1.0.0',
                occurrenceId,
                sourceCustody: {
                    kind: 'managed',
                    immutableGenerationId: 'contributor-generation-current',
                    installSource: 'archive',
                },
                localId: 'publish',
                definition: {
                    id: 'publish',
                    dangerLevel: 'safe',
                    scopes: ['session', 'message'],
                    surfaces: ['ui'],
                    inputSchema: trackedAction.definition.inputSchema!,
                    resultSchema: trackedAction.definition.outputSchema!,
                    operation: trackedAction.definition.operation,
                },
                handler: run,
            }],
            resolveAuthorizationFacts: () => ({
                generation: {
                    targetGeneration: 'contributor-generation-current',
                    desiredGeneration: 'contributor-generation-current',
                    appliedGeneration: 'contributor-generation-current',
                },
                resourceSelections: [],
                scopedGrants: [],
                operatingSystemAuthorization: [],
            }),
            resolveHostBinding: createTargetActionHostBindingResolver(),
            createServices: createUnavailablePluginServicesFactory(),
            readCurrentPluginOccurrenceId: () => occurrenceId,
            }),
            readCurrentGithubPreviewSource: unexpectedCurrentGithubPreviewSource,
            writeManagedGithubRepositoryHook: unexpectedManagedGithubRepositoryHook(),
        };
        const runtimeRegistry = { ...createRuntimeRegistry(registry), generation: 7, targetActionInvocations };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        const observePluginExecution = vi.fn(async ({ execute }) => await execute({
            signal: new AbortController().signal,
            operationProgress: { update: vi.fn() },
        }));
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
            observePluginExecution,
        });
        executePluginActionIfAvailableMock.mockReset();
        const realExecutor = await vi.importActual<typeof import('@/plugins/runtime/invocation/actions/executeContributedAction')>(
            '@/plugins/runtime/invocation/actions/executeContributedAction',
        );
        executePluginActionIfAvailableMock.mockImplementationOnce(realExecutor.executeContributedAction);
        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        const signal = new AbortController().signal;
        const request = {
            machineId: 'machine-1',
            qualifiedActionId: 'acme.preview/publish',
            input: { title: 'Ready' },
            executionSurface: 'ui',
            expectedContributorOccurrenceId: occurrenceId,
            sessionId: 'session-1',
            requestId: 'request-1',
            invocation: sessionComposerInvocation,
        } as const;

        await expect(handler?.(request, { signal })).resolves.toEqual({
            ok: true,
            result: { published: true },
        });
        expect(executePluginActionIfAvailableMock).toHaveBeenCalledTimes(1);
        expect(run).toHaveBeenCalledTimes(1);
        expect(observePluginExecution).toHaveBeenCalledWith(expect.objectContaining({
            actionId: 'acme.preview/publish',
            requestId: 'request-1',
        }));
    });

    it('forwards operation progress only through the host-local execution context', async () => {
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [createStructuredActionFixture({ id: 'publish', placementBindings: ['composer.primary'] })],
        });
        const runtimeRegistry = { ...createRuntimeRegistry(registry), generation: 7 };
        const operationProgress = { update: vi.fn() };
        executePluginActionIfAvailableMock.mockReset();
        executePluginActionIfAvailableMock.mockResolvedValueOnce({
            matched: true,
            result: { ok: true, result: { published: true } },
        });
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
        });
        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        const signal = new AbortController().signal;

        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/publish',
            input: { title: 'Ready' },
            executionSurface: 'ui',
            sessionId: 'session-1',
            invocation: sessionComposerInvocation,
        }, { signal, localActionContext: { operationProgress } })).resolves.toEqual({
            ok: true,
            result: { published: true },
        });
        expect(executePluginActionIfAvailableMock).toHaveBeenCalledWith(expect.objectContaining({
            context: expect.objectContaining({ operationProgress }),
        }));
    });

    // UI-D26: the execution surface decides target-action authorization
    // (`evaluateTargetActionPolicy` compares it against the action's declared
    // `surfaces`). An omitted field previously defaulted to `'agent'` — a value
    // the wire enum cannot even express — which BOTH denied `surfaces:['ui']`
    // actions and falsely admitted agent-only ones. The front door now requires
    // the caller to state its surface; there is nothing left to default.
    it('rejects a structured-message action request that states no execution surface', async () => {
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
                    });
        const runtimeRegistry = {
            ...createRuntimeRegistry(registry),
            generation: 7,
        };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
        });

        executePluginActionIfAvailableMock.mockClear();
        // Queued so a request that WRONGLY reaches the executor settles instead of
        // throwing: the failure then reports the real defect (the executor was
        // reached, on a fabricated surface) rather than a mock artefact.
        executePluginActionIfAvailableMock.mockResolvedValueOnce({
            matched: true,
            result: { ok: true, result: { opened: true } },
        });
        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        await expect(handler?.({
            machineId: 'machine-1',
            qualifiedActionId: 'acme.preview/open-preview',
            input: { previewId: 'preview-1' },
        })).resolves.toEqual({
            ok: false,
            code: 'plugin_structured_message_action_request_invalid',
        });
        expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();
    });

    it('requires matching host-presented arms for Composer and Message Actions and refuses missing provenance before execution or message lookup', async () => {
        const hybrid = createStructuredActionFixture({
            id: 'hybrid',
            placementBindings: ['commandPalette', 'composer.primary', 'message.menu'],
        });
        const composerOnly = createStructuredActionFixture({
            id: 'composer-only',
            placementBindings: ['composer.more'],
        });
        const messageOnly = createStructuredActionFixture({
            id: 'message-only',
            placementBindings: ['message.menu'],
        });
        const multiComposer = createStructuredActionFixture({
            id: 'multi-composer',
            placementBindings: ['composer.primary', 'composer.slash'],
        });
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [hybrid, composerOnly, messageOnly, multiComposer],
        });
        const runtimeRegistry = { ...createRuntimeRegistry(registry), generation: 7 };
        const reference = {
            v: 1 as const,
            sessionId: 'session-1',
            messageId: 'message-1',
            observedRevision: 'message-updated-at:1',
        };
        const messageSnapshot = {
            sessionId: 'session-1',
            messageId: 'message-1',
            observedRevision: 'message-updated-at:1',
            role: 'agent' as const,
            contentCategory: 'text' as const,
            seq: 7,
            visibleText: 'Current message text',
            structuredPresentationSummary: null,
            provenanceCategory: 'owner' as const,
        };
        const resolveMessageActionReference = vi.fn(async (): Promise<MessageActionResolutionV1> => ({
            status: 'available',
            snapshot: messageSnapshot,
        }));
        executePluginActionIfAvailableMock.mockReset();
        executePluginActionIfAvailableMock.mockResolvedValue({
            matched: true,
            result: { ok: true, result: { opened: true } },
        });
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
            resolveMessageActionReference,
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/hybrid',
            executionSurface: 'ui',
        })).resolves.toEqual({ ok: false, code: 'plugin_action_unavailable' });
        expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();
        expect(resolveMessageActionReference).not.toHaveBeenCalled();

        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/composer-only',
            executionSurface: 'ui',
        })).resolves.toEqual({ ok: false, code: 'plugin_action_unavailable' });
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/hybrid',
            sessionId: 'session-1',
            executionSurface: 'ui',
            invocation: {
                kind: 'hostPresentedComposer',
                currentComposerIntent: {
                    composer: { kind: 'session', sessionId: 'session-1' },
                    revision: 4,
                },
                mountedBinding: {
                    contributionLocalId: 'not-a-host-presented-caller',
                },
            },
        })).resolves.toEqual({
            ok: false,
            code: 'plugin_structured_message_action_request_invalid',
        });
        expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();

        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/hybrid',
            sessionId: 'session-1',
            executionSurface: 'ui',
            invocation: {
                kind: 'hostPresentedComposer',
                currentComposerIntent: {
                    composer: { kind: 'session', sessionId: 'session-1' },
                    revision: 4,
                },
            },
        })).resolves.toEqual({ ok: true, result: { opened: true } });
        const composerExecution = executePluginActionIfAvailableMock.mock.calls[0]?.[0];
        expect(composerExecution).toEqual(expect.objectContaining({
            requestCurrentIntent: expect.any(Function),
            context: { surface: 'ui', invocationSurface: 'ui', initiatingActionCaller: { kind: 'host' }, defaultSessionId: 'session-1' },
        }));
        expect(composerExecution?.context).not.toHaveProperty('caller');

        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/hybrid',
            sessionId: 'session-1',
            messageActionReference: reference,
            executionSurface: 'ui',
        })).resolves.toEqual({ ok: false, code: 'plugin_action_unavailable' });
        expect(executePluginActionIfAvailableMock).toHaveBeenCalledTimes(1);
        expect(resolveMessageActionReference).not.toHaveBeenCalled();

        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/hybrid',
            sessionId: 'session-1',
            messageActionReference: reference,
            executionSurface: 'ui',
            invocation: {
                kind: 'hostPresentedMessage',
                currentMessageIntent: reference,
            },
        })).resolves.toEqual({ ok: true, result: { opened: true } });
        const messageExecution = executePluginActionIfAvailableMock.mock.calls[1]?.[0];
        expect(messageExecution).toEqual(expect.objectContaining({
            requestCurrentIntent: expect.any(Function),
            context: expect.objectContaining({
                surface: 'ui',
                invocationSurface: 'ui',
                defaultSessionId: 'session-1',
                messageAction: messageSnapshot,
            }),
        }));
        expect(messageExecution?.context).not.toHaveProperty('caller');
        expect(resolveMessageActionReference).toHaveBeenCalledTimes(1);

        executePluginActionIfAvailableMock.mockClear();
        resolveMessageActionReference.mockClear();
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/message-only',
            sessionId: 'session-1',
            messageActionReference: reference,
            executionSurface: 'ui',
        })).resolves.toEqual({ ok: false, code: 'plugin_action_unavailable' });
        expect(resolveMessageActionReference).not.toHaveBeenCalled();
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/message-only',
            sessionId: 'session-1',
            executionSurface: 'ui',
            invocation: {
                kind: 'hostPresentedComposer',
                currentComposerIntent: {
                    composer: { kind: 'session', sessionId: 'session-1' },
                    revision: 4,
                },
            },
        })).resolves.toEqual({ ok: false, code: 'plugin_action_unavailable' });
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/composer-only',
            sessionId: 'session-1',
            messageActionReference: reference,
            executionSurface: 'ui',
            invocation: {
                kind: 'hostPresentedMessage',
                currentMessageIntent: reference,
            },
        })).resolves.toEqual({ ok: false, code: 'plugin_action_unavailable' });
        expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();

        // The exact Composer placement set is an allowlist, not a cardinality
        // limit: an Action may be presented at more than one Composer control
        // without a second selected-placement carrier on this RPC.
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/multi-composer',
            sessionId: 'session-1',
            executionSurface: 'ui',
            invocation: {
                kind: 'hostPresentedComposer',
                currentComposerIntent: {
                    composer: { kind: 'session', sessionId: 'session-1' },
                    revision: 4,
                },
            },
        })).resolves.toEqual({ ok: true, result: { opened: true } });
        const multiComposerExecution = executePluginActionIfAvailableMock.mock.calls[0]?.[0];
        expect(multiComposerExecution).toEqual(expect.objectContaining({
            requestCurrentIntent: expect.any(Function),
            context: { surface: 'ui', invocationSurface: 'ui', initiatingActionCaller: { kind: 'host' }, defaultSessionId: 'session-1' },
        }));
        expect(multiComposerExecution?.context).not.toHaveProperty('caller');
    });

    it('forwards omitted action input as absence and explicit null unchanged to the canonical executor', async () => {
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [createStructuredActionFixture({ id: 'open-preview', placementBindings: ['composer.primary'] })],
        });
        const runtimeRegistry = {
            ...createRuntimeRegistry(registry),
            generation: 7,
        };
        executePluginActionIfAvailableMock.mockReset();
        executePluginActionIfAvailableMock.mockResolvedValue({
            matched: true,
            result: { ok: true, result: { applied: true } },
        });
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/open-preview',
            executionSurface: 'ui',
            sessionId: 'session-1',
            invocation: sessionComposerInvocation,
        })).resolves.toEqual({ ok: true, result: { applied: true } });
        const omitted = executePluginActionIfAvailableMock.mock.calls[0]?.[0] as Readonly<Record<string, unknown>> | undefined;
        expect(omitted).toBeDefined();
        expect(Object.prototype.hasOwnProperty.call(omitted, 'input')).toBe(false);

        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/open-preview',
            input: null,
            executionSurface: 'ui',
            sessionId: 'session-1',
            invocation: sessionComposerInvocation,
        })).resolves.toEqual({ ok: true, result: { applied: true } });
        const explicitNull = executePluginActionIfAvailableMock.mock.calls[1]?.[0] as Readonly<Record<string, unknown>> | undefined;
        expect(explicitNull).toBeDefined();
        expect(Object.prototype.hasOwnProperty.call(explicitNull, 'input')).toBe(true);
        expect(explicitNull?.input).toBeNull();
    });

    it.each(['cli', 'ui', 'voice'] as const)(
        'refuses a raw structured-message Action on %s before acquiring the runtime',
        async (executionSurface) => {
            const resolveRuntimeRegistry = vi.fn(async () => managedServicesFixture.registry);
            executePluginActionIfAvailableMock.mockReset();
            const { handlers, registrar } = createRegistrar();
            const projectionModule = await import('./daemonContributionRegistryProjection');
            projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
                resolveRuntimeRegistry,
                resolveGeneration: async () => 7,
                resolveInstalledPackages: async () => [],
            });

            const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
            await expect(handler?.({
                machineId: 'machine-1',
                expectedContributorOccurrenceId: '7',
                qualifiedActionId: 'acme.preview/open-preview',
                input: { previewId: 'preview-1' },
                sessionId: 'session-1',
                executionSurface,
            })).resolves.toEqual({ ok: false, code: 'plugin_action_unavailable' });
            expect(resolveRuntimeRegistry).not.toHaveBeenCalled();
            expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();
        },
    );

    it('forwards the host-stamped targeted contributor occurrence to the canonical action executor', async () => {
        const contributorOccurrenceId = createPluginRuntimeOccurrenceId('contributor-occurrence-a');
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [createStructuredActionFixture({ id: 'open-preview', placementBindings: ['composer.primary'] })],
            occurrenceIdsByPluginId: { 'acme.preview': contributorOccurrenceId },
        });
        const runtimeRegistry = { ...createRuntimeRegistry(registry), generation: 7 };
        executePluginActionIfAvailableMock.mockReset();
        executePluginActionIfAvailableMock.mockResolvedValueOnce({
            matched: true,
            result: { ok: false, errorCode: 'plugin_action_generation_retired', error: 'retired' },
        });
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        await expect(handler?.({
            machineId: 'machine-1',
            qualifiedActionId: 'acme.preview/open-preview',
            input: { previewId: 'preview-1' },
            executionSurface: 'ui',
            expectedContributorOccurrenceId: contributorOccurrenceId,
            sessionId: 'session-1',
            invocation: sessionComposerInvocation,
        })).resolves.toEqual({
            ok: false,
            code: 'plugin_action_generation_retired',
            message: 'retired',
        });
        expect(executePluginActionIfAvailableMock).toHaveBeenCalledWith({
            runtimeRegistry,
            actionId: 'acme.preview/open-preview',
            input: { previewId: 'preview-1' },
            daemonHoldsApprovalWaiter: true,
            expectedContributorOccurrenceId: contributorOccurrenceId,
            requestCurrentIntent: expect.any(Function),
            approvalContext: { authority: 'account_automation', surface: 'rpc', defaultSessionId: 'session-1' },
            context: {
                surface: 'ui',
                invocationSurface: 'ui',
                initiatingActionCaller: { kind: 'host' },
                defaultSessionId: 'session-1',
            },
        });
    });

    it('rejects raw caller JSON and derives an originless plugin target capability from the exact mounted occurrence', async () => {
        let currentMachineId = 'machine-1';
        let currentOccurrenceId = createPluginRuntimeOccurrenceId('mounted-occurrence-current');
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [createStructuredActionFixture({
                id: 'composer-only-action',
                placementBindings: ['composer.primary'],
            })],
            materializationIdsByPluginId: {},
            immutableGenerationIdsByPluginId: { 'acme.mounted': 'mounted-generation-current' },
            occurrenceIdsByPluginId: {
                'acme.mounted': currentOccurrenceId,
            },
            uiViewsV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.mounted',
                identity: { pluginId: 'acme.mounted', localId: 'dashboard' },
                manifestPath: '/plugins/acme.mounted/.happier-plugin/plugin.json',
                definition: {
                    id: 'dashboard',
                    container: 'detailsTab',
                    target: { kind: 'session' },
                    renderer: 'renderer',
                    title: 'Dashboard',
                    instancePolicy: 'singleton',
                    headerActions: [],
                },
            }],
        });
        const runtimeRegistry = {
            ...createRuntimeRegistry(registry),
            generation: 7,
            readPluginOccurrenceId: () => currentOccurrenceId,
            isPluginOccurrenceCurrent: (_pluginId: string, candidate: string) => (
                candidate === currentOccurrenceId
            ),
            readPluginSourceCustody: () => ({
                kind: 'managed' as const,
                immutableGenerationId: 'mounted-generation-current',
                installSource: 'archive' as const,
            }),
        };
        executePluginActionIfAvailableMock.mockReset();
        executePluginActionIfAvailableMock.mockResolvedValue({
            matched: true,
            result: { ok: true, result: { published: true } },
        });
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_action_fixture',
                machineId: currentMachineId,
            }),
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/composer-only-action',
            input: { title: 'Ready' },
            executionSurface: 'ui',
            // A modified authenticated client can send this arbitrary JSON. It
            // must never become an Action caller at the daemon boundary.
            caller: {
                kind: 'plugin',
                pluginId: 'acme.mounted',
                contributionLocalId: 'dashboard',
            },
        })).resolves.toEqual({
            ok: false,
            code: 'plugin_structured_message_action_request_invalid',
        });
        expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();

        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            // A mounted plugin surface is a separate current, daemon-validated
            // producer. It remains legal to invoke an Action whose host
            // presentation placement is semantic Composer-only; only a
            // host-presented invocation needs the matching host arm.
            qualifiedActionId: 'acme.preview/composer-only-action',
            input: { title: 'Ready' },
            executionSurface: 'ui',
            invocation: {
                kind: 'mountedPluginSurface',
                mountedBinding: {
                    pluginId: 'acme.mounted',
                    contributionLocalId: 'dashboard',
                    occurrenceId: currentOccurrenceId,
                },
            },
        })).resolves.toEqual({ ok: true, result: { published: true } });

        expect(executePluginActionIfAvailableMock).toHaveBeenCalledWith({
            runtimeRegistry,
            actionId: 'acme.preview/composer-only-action',
            daemonHoldsApprovalWaiter: true,
            expectedContributorOccurrenceId: '7',
            input: { title: 'Ready' },
            requestCurrentIntent: expect.any(Function),
            approvalContext: { authority: 'account_automation', surface: 'rpc' },
            context: {
                surface: 'ui',
                invocationSurface: 'ui',
                initiatingActionCaller: { kind: 'host' },
                caller: {
                    kind: 'plugin',
                    pluginId: 'acme.mounted',
                    contribution: {
                        id: 'dashboard',
                        qualifiedId: 'acme.mounted/dashboard',
                    },
                    occurrenceId: currentOccurrenceId,
                    sourceCustody: {
                        kind: 'managed',
                        immutableGenerationId: 'mounted-generation-current',
                        installSource: 'archive',
                    },
                    originSurface: 'ui',
                    executionOrigin: {
                        serverIdentityId: 'srv_action_fixture',
                        sourceRef: {
                            machineId: 'machine-1',
                            pluginId: 'acme.mounted',
                            sourceCustody: {
                                kind: 'managed',
                                immutableGenerationId: 'mounted-generation-current',
                                installSource: 'archive',
                            },
                        },
                    },
                },
                isMountedCallerCurrent: expect.any(Function),
            },
        });
        const execution = executePluginActionIfAvailableMock.mock.calls[0]?.[0] as
            | Readonly<{
                context?: Readonly<{ isMountedCallerCurrent?: () => Promise<boolean> }>;
            }>
            | undefined;
        const isMountedCallerCurrent = execution?.context?.isMountedCallerCurrent;
        if (!isMountedCallerCurrent) throw new Error('expected mounted-caller revalidation callback');
        currentOccurrenceId = createPluginRuntimeOccurrenceId('mounted-occurrence-replaced');
        await expect(isMountedCallerCurrent()).resolves.toBe(false);
        currentOccurrenceId = createPluginRuntimeOccurrenceId('mounted-occurrence-current');
        currentMachineId = 'machine-2';
        await expect(isMountedCallerCurrent()).resolves.toBe(false);
    });

    it.each(['mountedPluginSurface', 'clientPluginAction'] as const)('admits a selected settlement only from its exact current %s caller before outer Action dispatch', async (callerKind) => {
        const mountedOccurrenceId = createPluginRuntimeOccurrenceId('acme.mounted');
        const inputSchema = { type: 'object', properties: { kind: { type: 'string' } }, additionalProperties: false };
        const resultSchema = {
            type: 'object',
            properties: { prepared: { type: 'boolean' } },
            required: ['prepared'],
            additionalProperties: false,
        };
        const outerAction = (pluginId: string): ResolvedActionContribution => ({
            provenance: 'external',
            source: { kind: 'path' },
            pluginId,
            definition: {
                kindVersion: 1,
                id: 'connection/create',
                title: 'Create connection',
                description: null,
                safety: 'safe',
                dangerLevel: 'safe',
                execution: { target: 'daemon' },
                scopes: ['global'],
                placements: [],
                slash: null,
                bindings: null,
                examples: null,
                surfaces: {
                    ui: true,
                    voice: false,
                    agent: false,
                    mcp: false,
                    cli: false,
                    rpc: false,
                    api: false,
                    plugin: true,
                },
                inputHints: null,
                inputSchema,
                outputSchema: resultSchema,
                contributionSurfaces: ['ui', 'plugin'],
            },
        });
        const clientAction: ResolvedActionContribution = {
            ...outerAction('acme.mounted'),
            definition: {
                ...outerAction('acme.mounted').definition,
                id: 'client-select',
                execution: { target: 'client', client: { artifactId: 'client-action-artifact', exportName: 'activate' }, platforms: ['web'] },
            },
        };
        const callerBinding = {
            pluginId: 'acme.mounted',
            contributionLocalId: callerKind === 'mountedPluginSurface' ? 'dashboard' : 'client-select',
            occurrenceId: mountedOccurrenceId,
            materializationRef: {
                machineId: 'machine-1',
                materializationId: 'materialization-current',
                pluginId: 'acme.mounted',
            },
        };
        const invocation = callerKind === 'mountedPluginSurface'
            ? { kind: callerKind, mountedBinding: callerBinding }
            : { kind: callerKind, clientActionBinding: callerBinding };
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [outerAction('acme.mounted'), outerAction('acme.other'), clientAction],
            materializationIdsByPluginId: { 'acme.mounted': 'materialization-current' },
            immutableGenerationIdsByPluginId: { 'acme.mounted': 'mounted-generation-a' },
            occurrenceIdsByPluginId: { 'acme.mounted': mountedOccurrenceId },
            uiViewsV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.mounted',
                identity: { pluginId: 'acme.mounted', localId: 'dashboard' },
                manifestPath: '/plugins/acme.mounted/.happier-plugin/plugin.json',
                definition: {
                    id: 'dashboard',
                    container: 'detailsTab',
                    target: { kind: 'session' },
                    renderer: 'renderer',
                    title: 'Dashboard',
                    instancePolicy: 'singleton',
                    headerActions: [],
                },
            }],
        });
        let callerCurrent = true;
        const runtimeRegistry = {
            ...createRuntimeRegistry(registry),
            generation: 7,
            readPluginOccurrenceId: (pluginId: string) => (
                pluginId === 'acme.mounted' ? mountedOccurrenceId : null
            ),
            readPluginSourceCustody: (pluginId: string) => (
                pluginId === 'acme.mounted'
                    ? {
                        kind: 'managed' as const,
                        immutableGenerationId: 'mounted-generation-a',
                        installSource: 'archive' as const,
                    }
                    : null
            ),
            isPluginOccurrenceCurrent: (pluginId: string, occurrenceId: string) => (
                callerCurrent && pluginId === 'acme.mounted' && occurrenceId === mountedOccurrenceId
            ),
            resolveAdmittedPluginMaterializationRef: (pluginId: string) => (
                pluginId === 'acme.mounted'
                    ? {
                        machineId: 'machine-1',
                        materializationId: 'materialization-current',
                        pluginId,
                    }
                    : null
            ),
        };
        const selectedActionInputCarrier = {
            operation: {
                point: { pointId: 'providers', protocol: { id: 'acme.providers/provider', version: 1 } },
                contributor: {
                    pluginId: 'acme.provider',
                    contributionId: 'github',
                    occurrenceId: 'provider-occurrence-a',
                    sourceCustody: {
                        kind: 'managed' as const,
                        immutableGenerationId: 'provider-generation-a',
                        installSource: 'archive' as const,
                    },
                },
                role: 'setup',
                action: { pluginId: 'acme.provider', localId: 'connection/setup' },
            },
            result: {
                kind: 'submitted' as const,
                action: { pluginId: 'acme.provider', localId: 'connection/setup' },
                input: { repository: 'happier-dev/happier' },
                selection: {
                    target: {
                        pluginId: 'acme.mounted',
                        sourceCustody: {
                            kind: 'managed' as const,
                            immutableGenerationId: 'mounted-generation-a',
                            installSource: 'archive' as const,
                        },
                    },
                    point: { pointId: 'providers', protocol: { id: 'acme.providers/provider', version: 1 } },
                    contributor: {
                        pluginId: 'acme.provider',
                        contributionId: 'github',
                        sourceCustody: {
                            kind: 'managed' as const,
                            immutableGenerationId: 'provider-generation-a',
                            installSource: 'archive' as const,
                        },
                    },
                },
                connectedAccount: {
                    kind: 'selected' as const,
                    fieldPath: 'credentialRef',
                    ref: {
                        service: { pluginId: 'acme.github', localId: 'github' },
                        accountId: 'account-a',
                    },
                },
                presentation: {
                    connectedAccountLabel: null,
                    machineDisplayName: null,
                },
            },
        };
        const outerHandler = vi.fn(async () => ({ prepared: true }));
        const targetActionInvocations: TargetActionInvocationRuntime = {
            ...createTargetActionInvocationRegistry({ readMachineLocalDatabaseAgentLevel: async () => undefined,
            actions: [{
                pluginId: 'acme.mounted',
                pluginVersion: '1.0.0',
                occurrenceId: mountedOccurrenceId,
                sourceCustody: {
                    kind: 'managed',
                    immutableGenerationId: 'mounted-generation-a',
                    installSource: 'archive',
                },
                localId: 'connection/create',
                definition: {
                    id: 'connection/create',
                    dangerLevel: 'safe',
                    scopes: ['global'],
                    surfaces: ['ui', 'plugin'],
                    inputSchema,
                    resultSchema,
                },
                handler: outerHandler,
            }],
            resolveAuthorizationFacts: () => ({
                generation: {
                    targetGeneration: 'mounted-generation-a',
                    desiredGeneration: 'mounted-generation-a',
                    appliedGeneration: 'mounted-generation-a',
                },
                resourceSelections: [],
                scopedGrants: [],
                operatingSystemAuthorization: [],
            }),
            resolveHostBinding: createTargetActionHostBindingResolver(),
            createServices: createUnavailablePluginServicesFactory(),
            readCurrentPluginOccurrenceId: () => mountedOccurrenceId,
            }),
            readCurrentGithubPreviewSource: unexpectedCurrentGithubPreviewSource,
            writeManagedGithubRepositoryHook: unexpectedManagedGithubRepositoryHook(),
        };
        const executableRegistry = { ...runtimeRegistry, targetActionInvocations };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => executableRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_action_fixture',
                machineId: 'machine-1',
            }),
        });
        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        executePluginActionIfAvailableMock.mockReset();
        const realExecutor = await vi.importActual<typeof import('@/plugins/runtime/invocation/actions/executeContributedAction')>(
            '@/plugins/runtime/invocation/actions/executeContributedAction',
        );
        executePluginActionIfAvailableMock.mockImplementation(realExecutor.executeContributedAction);

        const request = {
            machineId: 'machine-1',
            expectedContributorOccurrenceId: mountedOccurrenceId,
            qualifiedActionId: 'acme.mounted/connection/create',
            input: { kind: 'create' },
            executionSurface: 'ui',
            selectedActionInputCarrier,
        } as const;
        await expect(handler?.(request)).resolves.toEqual({
            ok: false, code: 'plugin_structured_message_action_request_invalid',
        });
        await expect(handler?.({ ...request, executionSurface: 'voice', invocation })).resolves.toEqual({
            ok: false, code: 'plugin_structured_message_action_request_invalid',
        });
        expect(outerHandler).not.toHaveBeenCalled();

        const staleSelectedActionInputCarrier = {
            ...selectedActionInputCarrier,
            result: {
                ...selectedActionInputCarrier.result,
                selection: {
                    ...selectedActionInputCarrier.result.selection,
                    target: {
                        ...selectedActionInputCarrier.result.selection.target,
                        sourceCustody: {
                            kind: 'managed' as const,
                            immutableGenerationId: 'mounted-generation-stale',
                            installSource: 'archive' as const,
                        },
                    },
                },
            },
        };
        await expect(handler?.({
            ...request,
            selectedActionInputCarrier: staleSelectedActionInputCarrier,
            invocation,
        })).resolves.toEqual({ ok: false, code: 'plugin_selected_action_input_unavailable' });
        expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();

        await expect(handler?.({
            ...request,
            qualifiedActionId: 'acme.other/connection/create',
            invocation,
        })).resolves.toEqual({ ok: false, code: 'plugin_selected_action_input_unavailable' });
        expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();

        await expect(handler?.({ ...request, invocation })).resolves.toEqual({ ok: true, result: { prepared: true } });
        expect(executePluginActionIfAvailableMock).toHaveBeenCalledWith(expect.objectContaining({
            context: expect.objectContaining({ selectedActionInputCarrier }),
        }));
        expect(outerHandler).toHaveBeenCalledWith({ kind: 'create' }, expect.anything(), expect.objectContaining({ surface: 'rpc' }));

        outerHandler.mockClear();
        callerCurrent = false;
        await expect(handler?.({ ...request, invocation })).resolves.toEqual({
            ok: false, code: 'plugin_mounted_caller_unavailable',
        });
        expect(outerHandler).not.toHaveBeenCalled();
    });

    it('rejects a retired mounted caller binding before target Action dispatch', async () => {
        executePluginActionIfAvailableMock.mockReset();
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            materializationIdsByPluginId: { 'acme.mounted': 'materialization-current' },
            uiViewsV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.mounted',
                identity: { pluginId: 'acme.mounted', localId: 'dashboard' },
                manifestPath: '/plugins/acme.mounted/.happier-plugin/plugin.json',
                definition: {
                    id: 'dashboard',
                    container: 'detailsTab',
                    target: { kind: 'session' },
                    renderer: 'renderer',
                    title: 'Dashboard',
                    instancePolicy: 'singleton',
                    headerActions: [],
                },
            }],
        });
        const runtimeRegistry = { ...createRuntimeRegistry(registry), generation: 7 };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_action_fixture',
                machineId: 'machine-1',
            }),
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.target/publish',
            input: { title: 'Ready' },
            executionSurface: 'ui',
            invocation: {
                kind: 'mountedPluginSurface',
                mountedBinding: {
                    pluginId: 'acme.mounted',
                    contributionLocalId: 'dashboard',
                    occurrenceId: createPluginRuntimeOccurrenceId('retired-mounted-binding'),
                    materializationRef: {
                        machineId: 'machine-1',
                        materializationId: 'materialization-retired',
                        pluginId: 'acme.mounted',
                    },
                },
            },
        })).resolves.toEqual({
            ok: false,
            code: 'plugin_mounted_caller_unavailable',
        });
        expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();
    });


    it('admits a UI present intent carried on the Action RPC without a durable approval artifact', async () => {
        const mountedOccurrenceId = createPluginRuntimeOccurrenceId('acme.mounted');
        const targetOccurrenceId = createPluginRuntimeOccurrenceId('acme.target');
        const mountedSourceCustody = { kind: 'development' as const, registeredRootId: 'test:acme.mounted' };
        const targetHandler = vi.fn(async () => ({ published: true }));
        const targetActionInvocations: TargetActionInvocationRuntime = {
            ...createTargetActionInvocationRegistry({ readMachineLocalDatabaseAgentLevel: async () => undefined,
            actions: [{
                pluginId: 'acme.target',
                pluginVersion: '1.0.0',
                occurrenceId: targetOccurrenceId,
                sourceCustody: { kind: 'development', registeredRootId: 'test:acme.target' },
                localId: 'publish',
                definition: {
                    id: 'publish',
                    dangerLevel: 'writesRemote',
                    scopes: ['global'],
                    surfaces: ['ui'],
                    inputSchema: {
                        type: 'object',
                        properties: { title: { type: 'string' } },
                        required: ['title'],
                        additionalProperties: false,
                    },
                    resultSchema: {
                        type: 'object',
                        properties: { published: { type: 'boolean' } },
                        required: ['published'],
                        additionalProperties: false,
                    },
                },
                handler: targetHandler,
            }],
            resolveAuthorizationFacts: (action) => ({
                generation: {
                    targetGeneration: 'managed-generation-7',
                    desiredGeneration: 'managed-generation-7',
                    appliedGeneration: 'managed-generation-7',
                },
                resourceSelections: [],
                scopedGrants: [],
                operatingSystemAuthorization: [],
            }),
            resolveHostBinding: createTargetActionHostBindingResolver(),
            createServices: createUnavailablePluginServicesFactory(),
            readCurrentPluginOccurrenceId: (pluginId) => pluginId === 'acme.target' ? targetOccurrenceId : null,
            }),
            readCurrentGithubPreviewSource: unexpectedCurrentGithubPreviewSource,
            writeManagedGithubRepositoryHook: unexpectedManagedGithubRepositoryHook(),
        };
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [{
                ...createStructuredActionFixture({ id: 'publish', placementBindings: [] }),
                pluginId: 'acme.target',
                definition: {
                    ...createStructuredActionFixture({ id: 'publish', placementBindings: [] }).definition,
                    dangerLevel: 'writesRemote', scopes: ['global'],
                    inputSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'], additionalProperties: false },
                },
            }],
            materializationIdsByPluginId: {
                'acme.mounted': 'materialization-current',
                'acme.target': 'target-materialization-current',
            },
            occurrenceIdsByPluginId: { 'acme.mounted': mountedOccurrenceId, 'acme.target': targetOccurrenceId },
            uiViewsV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.mounted',
                identity: { pluginId: 'acme.mounted', localId: 'dashboard' },
                manifestPath: '/plugins/acme.mounted/.happier-plugin/plugin.json',
                definition: {
                    id: 'dashboard',
                    container: 'detailsTab',
                    target: { kind: 'session' },
                    renderer: 'renderer',
                    title: 'Dashboard',
                    instancePolicy: 'singleton',
                    headerActions: [],
                },
            }],
        });
        const resolveMaterializationRef = (pluginId: string) => (
            pluginId === 'acme.target'
                ? {
                    machineId: 'machine-1',
                    materializationId: 'target-materialization-current',
                    pluginId,
                }
                : pluginId === 'acme.mounted'
                ? {
                    machineId: 'machine-1',
                    materializationId: 'materialization-current',
                    pluginId,
                }
                : null
        );
        const runtimeRegistry = {
            ...createRuntimeRegistry(registry),
            generation: 7,
            targetActionInvocations,
            readPluginOccurrenceId: (pluginId: string) => (
                pluginId === 'acme.target' ? targetOccurrenceId : mountedOccurrenceId
            ),
            readPluginSourceCustody: () => mountedSourceCustody,
            retirePluginConsumers: async () => undefined,
            resolveCurrentPluginMaterializationRef: resolveMaterializationRef,
            resolveAdmittedPluginMaterializationRef: resolveMaterializationRef,
        };
        const controller = createPluginReloadController({
            resolveRuntimeRegistry: async () => runtimeRegistry,
        });
        const bootstrapLease = await controller.acquireRuntimeRegistry();
        await bootstrapLease.release();
        vi.resetModules();
        vi.doMock('@/plugins/runtime/reload/singleton', () => ({ pluginReloadController: controller }));
        executePluginActionIfAvailableMock.mockReset();
        const realExecutor = await vi.importActual<typeof import('@/plugins/runtime/invocation/actions/executeContributedAction')>(
            '@/plugins/runtime/invocation/actions/executeContributedAction',
        );
        executePluginActionIfAvailableMock.mockImplementation(realExecutor.executeContributedAction);
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        vi.doUnmock('@/plugins/runtime/reload/singleton');
        vi.resetModules();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_action_fixture',
                machineId: 'machine-1',
            }),
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        const request = {
            machineId: 'machine-1',
            expectedContributorOccurrenceId: targetOccurrenceId,
            qualifiedActionId: 'acme.target/publish',
            input: { title: 'Ready' },
            executionSurface: 'ui',
            invocation: {
                kind: 'mountedPluginSurface',
                mountedBinding: {
                    pluginId: 'acme.mounted',
                    contributionLocalId: 'dashboard',
                    occurrenceId: mountedOccurrenceId,
                    materializationRef: {
                        machineId: 'machine-1',
                        materializationId: 'materialization-current',
                        pluginId: 'acme.mounted',
                    },
                },
            },
        } as const;

        // No present intent: the UI asked nobody, so a non-safe Action refuses
        // before its handler instead of creating an approval for later.
        await expect(handler?.(request)).resolves.toEqual({
            ok: false,
            code: 'plugin_action_current_intent_unavailable',
            actionHandlerInvocation: 'notStarted',
        });
        expect(targetHandler).not.toHaveBeenCalled();

        // The person confirmed in the UI: the daemon admits that settled
        // intent directly, with no durable approval requester configured.
        await expect(handler?.({ ...request, presentUserIntent: 'confirmed' }, {
            signal: new AbortController().signal, callerAuthority: 'present_user',
        })).resolves.toEqual({
            ok: true,
            result: { published: true },
        });
        expect(targetHandler).toHaveBeenCalledTimes(1);
    });



    it('prepares client message context on the existing Action carrier without executing a daemon handler', async () => {
        const registry = createResolvedContributionRegistry({ agents: Object.freeze([]), occurrenceIdsByPluginId: { 'acme.preview': '7' as PluginRuntimeOccurrenceId }, actions: [
            ...['client-preview', 'client-without-message'].map(id => {
                const action = createStructuredActionFixture({ id, executionTarget: 'client',
                    placementBindings: id === 'client-preview' ? ['message.menu', 'commandPalette'] : ['commandPalette'] });
                return { ...action, definition: { ...action.definition, surfaces: { ...action.definition.surfaces, cli: true } } };
            }),
            createStructuredActionFixture({ id: 'daemon-preview', placementBindings: ['message.menu'] }),
        ] });
        const runtimeRegistry = createRuntimeRegistry(registry, { readPluginSourceCustody: () => ({ kind: 'development', registeredRootId: 'fixture:client-message' }) });
        const reference = { v: 1 as const, sessionId: 'session-1', messageId: 'message-1', observedRevision: 'revision-1' };
        const snapshot = { sessionId: reference.sessionId, messageId: reference.messageId, observedRevision: reference.observedRevision,
            role: 'agent' as const, contentCategory: 'text' as const, seq: 7,
            visibleText: `  Selected answer\n${'Long ACP reply café 🦊\n'.repeat(700)}Final suffix\n  `,
            structuredPresentationSummary: null, provenanceCategory: 'owner' as const };
        let currentRevision = reference.observedRevision;
        const post = vi.spyOn(axios, 'post').mockResolvedValue({ status: 200, data: { status: 'available', message: {
            sessionId: reference.sessionId, messageId: reference.messageId, observedRevision: reference.observedRevision,
            seq: snapshot.seq, messageRole: 'agent',
        } } });
        // HTTP and the decrypted-row reader are system boundaries; access,
        // revision and disclosure decisions use the real daemon resolver.
        const resolveMessageActionReference = vi.fn(async (params: Readonly<{ reference: typeof reference; signal?: AbortSignal }>) =>
            resolveMessageActionReferenceSnapshotV1({ ...params, token: 'fixture-token', serverUrl: 'https://home.example',
                readCurrentMessage: async () => ({ sessionId: reference.sessionId, messageId: reference.messageId,
                    observedRevision: currentRevision, seq: snapshot.seq, messageRole: 'agent',
                    decryptedContent: buildAcpAgentMessageEnvelope({ provider: 'acme.agent',
                        body: { type: 'message', message: snapshot.visibleText },
                        meta: { happierProvenanceV1: { v: 1, kind: 'happierApp', actor: { kind: 'owner' } } } }),
                }),
            }));
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry, resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [], resolveMessageActionReference,
            resolvePluginProjectionExecutionOriginContext: async () => ({ serverIdentityId: 'srv_action_fixture', machineId: 'machine-1' }),
        });
        executePluginActionIfAvailableMock.mockClear();
        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE)!;
        const request = { machineId: 'machine-1', expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/client-preview', executionSurface: 'ui',
            resolveClientMessageContext: true, messageActionReference: reference,
            invocation: { kind: 'hostPresentedMessage', currentMessageIntent: reference } };
        try {
            await expect(handler(request)).resolves.toEqual({ ok: true, result: snapshot });
            const automated = { ...request, executionSurface: 'cli', invocation: { kind: 'clientPluginAction',
                clientActionBinding: { pluginId: 'acme.preview', contributionLocalId: 'client-preview', occurrenceId: '7' } } };
            await expect(handler(automated)).resolves.toEqual({ ok: true, result: snapshot });
            await expect(handler({ ...automated, invocation: { ...automated.invocation, clientActionBinding: {
                ...automated.invocation.clientActionBinding, occurrenceId: 'retired' } } }))
                .resolves.toEqual({ ok: false, code: 'plugin_mounted_caller_unavailable' });
            await expect(handler({ ...automated, invocation: { ...automated.invocation, clientActionBinding: {
                ...automated.invocation.clientActionBinding, contributionLocalId: 'client-without-message' } } }))
                .resolves.toEqual({ ok: false, code: 'plugin_action_unavailable' });
            await expect(handler({ ...automated, qualifiedActionId: 'acme.preview/client-without-message', invocation: {
                ...automated.invocation, clientActionBinding: { ...automated.invocation.clientActionBinding, contributionLocalId: 'client-without-message' } } }))
                .resolves.toEqual({ ok: false, code: 'plugin_action_unavailable' });
            expect(resolveMessageActionReference).toHaveBeenCalledTimes(2);
            currentRevision = 'changed';
            await expect(handler(request)).resolves.toEqual({ ok: false, code: 'plugin_message_action_unavailable' });
            await expect(handler({ ...request, expectedContributorOccurrenceId: 'retired' })).resolves.toEqual({ ok: false, code: 'plugin_occurrence_stale' });
            await expect(handler({ ...request, qualifiedActionId: 'acme.preview/daemon-preview' })).resolves.toEqual({ ok: false, code: 'plugin_action_unavailable' });
            await expect(handler({ ...request, invocation: undefined })).resolves.toEqual({ ok: false, code: 'plugin_structured_message_action_request_invalid' });
            expect(resolveMessageActionReference).toHaveBeenCalledTimes(3);
            expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();
        } finally { post.mockRestore(); }
    });

    it('reads the selected message as the person its Session runs for, but never for the owner of the computer', async () => {
        const fixture = createStructuredActionFixture({
            id: 'guest-message', executionTarget: 'client', placementBindings: ['message.menu'],
        });
        const registry = createRuntimeRegistry(createResolvedContributionRegistry({
            agents: Object.freeze([]),
            occurrenceIdsByPluginId: { 'acme.preview': '7' as PluginRuntimeOccurrenceId },
            actions: [fixture],
        }));
        const serverId = 'message-home';
        const serverUrl = 'https://message-home.example';
        const machineId = 'machine-1';
        const [owner, guest, editor] = ['message-owner', 'message-guest', 'message-editor'];
        const [ownerSession, guestSession] = ['owner-session', 'guest-session'];
        const { withSessionAccountContext } = createRequesterSessionAccountContextCustody({
            trackedSessions: new Map(), serverId, machineId, externalActionAccountId: owner, isRetired: () => false,
            // Substitutes only the opener of the credentials kept since the Session started.
            resolveRequesterSessionRuntimeContext: async sessionId => sessionId === guestSession ? {
                bootstrap: {
                    attribution: { serverId, machineId, installationId: 'message-installation', accountId: guest },
                    credentials: { token: guest, encryption: null }, serverHttpBaseUrl: serverUrl,
                },
            } as unknown as RequesterSessionRuntimeContext : null,
        });
        const { handlers, registrar } = createRegistrar();
        // The Home answers only the Account that can read the Session.
        const post = vi.spyOn(axios, 'post').mockImplementation(async (_url, data, config) => {
            const { sessionId, messageId, observedRevision } = data as { sessionId: string; messageId: string; observedRevision: string };
            return config?.headers?.Authorization === `Bearer ${sessionId === guestSession ? guest : owner}`
                ? { status: 200, data: { status: 'available', message: { sessionId, messageId, observedRevision, seq: 1, messageRole: 'agent' } } }
                : { status: 404, data: { error: 'not_found' } };
        });
        onTestFinished(() => { post.mockRestore(); });
        const projection = await import('./daemonContributionRegistryProjection');
        projection.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => registry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
            sessionAccountContext: { serverId, withSessionAccountContext },
            resolveMessageActionReference: async ({ reference, requester }) => resolveMessageActionReferenceSnapshotV1({
                reference, token: requester?.credentials.token ?? owner, serverUrl: requester?.serverHttpBaseUrl ?? serverUrl,
                readCurrentMessage: async () => ({
                    ...reference, seq: 1, messageRole: 'agent',
                    decryptedContent: buildAcpAgentMessageEnvelope({ provider: 'acme.agent',
                        body: { type: 'message', message: reference.sessionId } }),
                }),
            }),
        });
        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE)!;
        const read = async (actorAccountId: string, sessionId: string) => {
            const reference = { v: 1, sessionId, messageId: 'message-1', observedRevision: 'revision-1' };
            return await handler({
                machineId, expectedContributorOccurrenceId: '7', qualifiedActionId: 'acme.preview/guest-message',
                executionSurface: 'ui', resolveClientMessageContext: true, messageActionReference: reference,
                invocation: { kind: 'hostPresentedMessage', currentMessageIntent: reference },
            }, {
                signal: new AbortController().signal,
                machineAdmission: { machineId, installationId: 'message-installation', actorAccountId, custodianAccountId: owner,
                    role: actorAccountId === owner ? 'manage' : 'use', encryptionMode: 'plain' },
            });
        };
        await expect(read(owner, ownerSession)).resolves.toMatchObject({ ok: true, result: { visibleText: ownerSession } });
        await expect(read(guest, guestSession)).resolves.toMatchObject({ ok: true, result: { visibleText: guestSession } });
        // The Home admitted both only because they may write to this exact Session.
        await expect(read(editor, guestSession)).resolves.toMatchObject({ ok: true, result: { visibleText: guestSession } });
        await expect(read(editor, ownerSession)).resolves.toMatchObject({ ok: true, result: { visibleText: ownerSession } });
        // The computer's owner can call without the Home's check, so the guest's credentials are never lent to them.
        await expect(read(owner, guestSession)).resolves.toEqual({ ok: false, code: 'plugin_message_action_unavailable' });
    });

    it('resolves a whole-message action reference before dispatch and makes its Session snapshot authoritative', async () => {
        const registry = createResolvedContributionRegistry({
            agents: Object.freeze([]),
            actions: [createStructuredActionFixture({
                id: 'open-preview',
                placementBindings: ['message.menu'],
            })],
        });
        const runtimeRegistry = {
            ...createRuntimeRegistry(registry),
            generation: 7,
        };
        const reference = {
            v: 1 as const,
            sessionId: 'session-1',
            messageId: 'message-1',
            observedRevision: 'message-updated-at:1',
        };
        const snapshot = Object.freeze({
            sessionId: 'session-1',
            messageId: 'message-1',
            observedRevision: 'message-updated-at:1',
            role: 'agent' as const,
            contentCategory: 'text' as const,
            seq: 7,
            visibleText: 'Current message text',
            structuredPresentationSummary: null,
            provenanceCategory: 'owner' as const,
        });
        const resolveMessageActionReference = vi.fn(async (): Promise<MessageActionResolutionV1> => ({
            status: 'available' as const,
            snapshot,
        }));
        executePluginActionIfAvailableMock.mockReset();
        executePluginActionIfAvailableMock.mockResolvedValue({
            matched: true,
            result: { ok: true, result: { opened: true } },
        });
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 7,
            resolveInstalledPackages: async () => [],
            resolveMessageActionReference,
        } as never);

        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE);
        const operation = new AbortController();
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/open-preview',
            input: { previewId: 'preview-1' },
            messageActionReference: reference,
            executionSurface: 'ui',
            invocation: {
                kind: 'hostPresentedMessage',
                currentMessageIntent: reference,
            },
        }, { signal: operation.signal })).resolves.toEqual({
            ok: true,
            result: { opened: true },
        });
        expect(resolveMessageActionReference).toHaveBeenCalledWith({
            reference,
            signal: operation.signal,
        });
        expect(executePluginActionIfAvailableMock).toHaveBeenCalledWith({
            runtimeRegistry,
            actionId: 'acme.preview/open-preview',
            expectedContributorOccurrenceId: '7',
            daemonHoldsApprovalWaiter: true,
            input: { previewId: 'preview-1' },
            requestCurrentIntent: expect.any(Function),
            approvalContext: {
                authority: 'account_automation', surface: 'rpc',
                defaultSessionId: 'session-1', signal: operation.signal,
            },
            context: {
                operationRpcContext: { signal: operation.signal },
                surface: 'ui',
                invocationSurface: 'ui',
                initiatingActionCaller: { kind: 'host' },
                defaultSessionId: 'session-1',
                messageAction: snapshot,
                signal: operation.signal,
            },
        });

        executePluginActionIfAvailableMock.mockClear();
        resolveMessageActionReference.mockResolvedValueOnce({ status: 'stale' });
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/open-preview',
            input: { previewId: 'preview-1' },
            messageActionReference: reference,
            executionSurface: 'ui',
            invocation: {
                kind: 'hostPresentedMessage',
                currentMessageIntent: reference,
            },
        })).resolves.toEqual({
            ok: false,
            code: 'plugin_message_action_unavailable',
        });
        expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();

        resolveMessageActionReference.mockResolvedValueOnce({
            status: 'available' as const,
            snapshot,
        });
        await expect(handler?.({
            machineId: 'machine-1',
            expectedContributorOccurrenceId: '7',
            qualifiedActionId: 'acme.preview/open-preview',
            input: { previewId: 'preview-1' },
            sessionId: 'different-session',
            messageActionReference: reference,
            executionSurface: 'ui',
            invocation: {
                kind: 'hostPresentedMessage',
                currentMessageIntent: reference,
            },
        })).resolves.toEqual({
            ok: false,
            code: 'plugin_structured_message_action_request_invalid',
        });
        expect(executePluginActionIfAvailableMock).not.toHaveBeenCalled();
    });

    it('selects the declared daemon scope and redacts declared secret presence from UI snapshots', async () => {
        const { happyHomeDir, restore } = await createHappyHomeDirScopeForTest('happier-plugin-settings-rpc-');

        try {
            const registry = createResolvedContributionRegistry({
                agents: Object.freeze([]),
                                settings: Object.freeze([
                    {
                        provenance: 'external',
                        source: { kind: 'path' },
                        pluginId: 'acme.hooks',
                        manifestPath: '/plugins/acme.hooks/plugin.json',
                        daemonEntryPath: '/plugins/acme.hooks/daemon.mjs',
                        definition: {
                            id: 'settings',
                            version: 1,
                            title: 'Acme settings',
                            target: { kind: 'plugin' },
                            scope: 'daemon',
                            fields: [
                                {
                                    id: 'endpoint',
                                    title: 'Endpoint',
                                    schema: { type: 'string', minLength: 1 },
                                },
                                {
                                    id: 'api-token',
                                    title: 'API token',
                                    schema: { type: 'string', minLength: 8, pattern: '^token-' },
                                    secret: { custody: 'daemon' },
                                },
                                {
                                    id: 'optional-token',
                                    title: 'Optional token',
                                    schema: { type: 'string' },
                                    secret: { custody: 'daemon' },
                                },
                                {
                                    id: 'enabled',
                                    title: 'Enabled',
                                    schema: { type: 'boolean' },
                                    default: true,
                                },
                            ],
                            presentation: { sections: [], subagentSections: [] },
                        },
                    },
                ]),
            });
            const [settingsDeclaration] = registry.settings ?? [];
            if (!settingsDeclaration) throw new Error('Expected settings declaration');
            const settingsPaths = resolvePluginStorePaths({ happyHomeDir });
            const stableSettingsService = createStablePluginSettingsOwner({
                recordStore: createPluginStorageBackedSettingsRecordStore({
                    storageForPlugin: (pluginId) => createPluginStorageOwner({
                        pluginId,
                        paths: settingsPaths,
                    }).daemon,
                }),
                broker: createStablePluginEventsBroker(),
            }).bind({
                model: createStablePluginSettingsModel({
                    pluginId: 'acme.hooks',
                    contribution: settingsDeclaration.definition,
                }),
                seed: Object.freeze({
                    plugin: Object.freeze({ id: 'acme.hooks', version: '1.0.0' }),
                    contribution: Object.freeze({
                        id: settingsDeclaration.definition.id,
                        qualifiedId: 'acme.hooks/settings/settings',
                    }),
                    occurrenceId: 'occurrence-1',
                    correlationId: 'settings-rpc',
                    surface: 'ui',
                    signal: new AbortController().signal,
                    isOccurrenceCurrent: () => true,
                }),
            });
            const deriveSecretKey = vi.fn(() => new Uint8Array(32).fill(7));
            const daemonSecretCustody = createDaemonPluginSecretCustodyRouter({
                paths: settingsPaths,
                resolveDeviceLocalSecretStorage: async () => ({ deriveSecretKey }),
            });
            const secretCustody = createPluginSecretCustodyRouter({
                daemon: daemonSecretCustody.resolve,
            });
            const daemonSecretAdministrationHost = createStableDeclaredPluginSecretsHost({
                declarations: [{
                    pluginId: 'acme.hooks',
                    declaration: { id: 'api-token', custody: 'daemon' },
                }, {
                    pluginId: 'acme.hooks',
                    declaration: { id: 'optional-token', custody: 'daemon' },
                }],
                resolveCustody: secretCustody.resolve,
            });
            let generationCurrent = true;
            const { handlers, registrar } = createRegistrar();
            const projectionModule = await import('./daemonContributionRegistryProjection');
            projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
            projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
                resolveRuntimeRegistry: async () => createRuntimeRegistry(registry, {
                    createPluginSettingsService: ({ scope }) => (
                        scope.kind === 'daemon' ? stableSettingsService : null
                    ),
                    createPluginSecretsService: ({ pluginId, signal }) => (
                        pluginId === 'acme.hooks'
                            ? createDeclaredPluginSecretsService({
                                pluginId,
                                declarations: [
                                    { id: 'api-token', custody: 'daemon' },
                                    { id: 'optional-token', custody: 'daemon' },
                                ],
                                resolveCustody: secretCustody.resolve,
                                signal: signal ?? new AbortController().signal,
                                isOccurrenceCurrent: () => generationCurrent,
                                registerRawForRedaction: () => {},
                            })
                            : null
                    ),
                    createDaemonPluginSecretAdministrationPort: ({ pluginId, signal }) => (
                        pluginId === 'acme.hooks'
                            ? daemonSecretAdministrationHost.bindDaemonPluginSecretAdministrationPort({
                                pluginId,
                                signal: signal ?? new AbortController().signal,
                                isOccurrenceCurrent: () => generationCurrent,
                            })
                            : null
                    ),
                }),
                resolveGeneration: async () => 1,
                resolveInstalledPackages: async () => [],
                resolvePluginProjectionExecutionOriginContext: async () => ({
                    serverIdentityId: 'srv_settings_fixture',
                    machineId: 'machine-1',
                }),
            });

            const setHandler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_SET);
            const getHandler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_GET);
            const secretStatusHandler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_SECRET_STATUS);
            const secretDeleteHandler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_SECRET_DELETE);
            const secretSetHandler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_SECRET_SET);
            expect(setHandler).toEqual(expect.any(Function));
            expect(getHandler).toEqual(expect.any(Function));
            expect(secretStatusHandler).toEqual(expect.any(Function));
            expect(secretDeleteHandler).toEqual(expect.any(Function));

            await setHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                scope: { kind: 'daemon' },
                fieldId: 'endpoint',
                mutation: { kind: 'set', value: 'https://api.example.test' },
            });
            // Secret fields have one writer: the secret administration port.
            await expect(setHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                scope: { kind: 'daemon' },
                fieldId: 'api-token',
                mutation: { kind: 'set', value: 'token-via-settings-must-not-land' },
            })).rejects.toMatchObject({ code: 'PLUGIN_SETTINGS_SECRET_FIELD_REQUIRES_SECRET_WRITE' });
            await expect(secretStatusHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                secretId: 'api-token',
            })).resolves.toMatchObject({ state: 'missing' });
            await secretSetHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                secretId: 'api-token',
                value: 'token-raw-secret',
            });
            const safeConfiguredSecret = await secretStatusHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                secretId: 'api-token',
            });
            expect(safeConfiguredSecret).toMatchObject({
                protocolVersion: 1,
                pluginId: 'acme.hooks',
                secretId: 'api-token',
                state: 'configured',
                revision: expect.any(String),
            });
            expect(JSON.stringify(safeConfiguredSecret)).not.toContain('token-raw-secret');
            const staleSecretTarget = {
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                secretId: 'api-token',
                expectedRevision: 'stale-secret-revision',
            };
            const conflict = {
                name: 'PluginError', code: 'plugin_secret_revision_conflict',
                details: { kind: 'secret_snapshot', custody: 'daemon', localId: staleSecretTarget.secretId,
                    target: { kind: 'daemon', serverIdentityId: staleSecretTarget.serverIdentityId, machineId: staleSecretTarget.machineId },
                    state: 'configured', revision: DaemonPluginSecretStatusResponseSchema.parse(safeConfiguredSecret).revision },
            };
            await expect(secretSetHandler?.({ ...staleSecretTarget, value: 'token-must-not-replay' }))
                .resolves.toMatchObject(conflict);
            await expect(secretDeleteHandler?.(staleSecretTarget)).resolves.toMatchObject(conflict);
            const safeConfiguredSecretAfterConflict = await secretStatusHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                secretId: 'api-token',
            });
            expect(safeConfiguredSecretAfterConflict).toEqual(safeConfiguredSecret);
            await expect(secretStatusHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                secretId: 'not-declared',
            })).resolves.toMatchObject({ state: 'missing' });
            await setHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                scope: { kind: 'daemon' },
                fieldId: 'enabled',
                mutation: { kind: 'set', value: false },
            });
            await expect(setHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                scope: { kind: 'daemon' },
                fieldId: 'not-declared',
                mutation: { kind: 'set', value: 'not visible' },
            })).rejects.toMatchObject({ code: 'PLUGIN_SETTINGS_UNKNOWN_KEY' });

            const firstSnapshot = await getHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                scope: { kind: 'daemon' },
            });
            expect(firstSnapshot).toMatchObject({
                protocolVersion: 1,
                pluginId: 'acme.hooks',
                scope: { kind: 'daemon' },
                revision: '2',
                values: {
                    endpoint: 'https://api.example.test',
                    enabled: false,
                },
                redactedKeys: ['api-token'],
            });
            expect(JSON.stringify(firstSnapshot)).not.toContain('token-raw-secret');

            const secondSnapshot = await getHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                scope: { kind: 'daemon' },
            });
            expect(secondSnapshot).toMatchObject({
                values: {
                    endpoint: 'https://api.example.test',
                    enabled: false,
                },
                redactedKeys: ['api-token'],
            });
            await secretSetHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                secretId: 'optional-token',
                value: '',
            });
            const emptyStringSnapshot = await getHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                scope: { kind: 'daemon' },
            });
            expect(emptyStringSnapshot).toMatchObject({ redactedKeys: ['api-token', 'optional-token'] });
            await secretDeleteHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                secretId: 'optional-token',
            });
            const deletedSnapshot = await getHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                scope: { kind: 'daemon' },
            });
            expect(deletedSnapshot).toMatchObject({ redactedKeys: ['api-token'] });
            const paths = resolvePluginStorePaths({ happyHomeDir });
            const localSettings = await createPluginStorageOwner({
                pluginId: 'acme.hooks',
                paths,
            }).daemon.get<Record<string, unknown>>('settings');
            expect(JSON.stringify(localSettings)).not.toContain('token-raw-secret');
            expect(deriveSecretKey).toHaveBeenCalledWith({ purpose: 'plugin_secrets' });
            await expect(access(join(settingsPaths.secretsDir, 'plugin-secrets-key.v1'))).rejects.toMatchObject({
                code: 'ENOENT',
            });
            const deletedSecret = await secretDeleteHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                secretId: 'api-token',
            });
            expect(deletedSecret).toMatchObject({
                protocolVersion: 1,
                pluginId: 'acme.hooks',
                secretId: 'api-token',
                state: 'missing',
                revision: expect.any(String),
            });
            generationCurrent = false;
            await expect(secretStatusHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.hooks',
                secretId: 'api-token',
            })).rejects.toMatchObject({ code: 'plugin_generation_stale' });
        } finally {
            await restore();
        }
    });

    it('routes an Account-declared origin-bound daemon secret through secret custody without a daemon Settings service', async () => {
        let configured = false;
        let revision = 'secret-r1:missing';
        const daemonSecretPort = Object.freeze({
            status: vi.fn(async () => Object.freeze({
                state: configured ? 'configured' as const : 'missing' as const,
                revision,
            })),
            set: vi.fn(async () => {
                configured = true;
                revision = 'secret-r1:configured';
                return Object.freeze({ revision });
            }),
            delete: vi.fn(async () => {
                configured = false;
                revision = 'secret-r1:missing-after-delete';
                return Object.freeze({ revision });
            }),
        });
        const registry = createResolvedContributionRegistry({
            settings: Object.freeze([{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.attached-service',
                definition: {
                    id: 'attached-service',
                    version: 1,
                    title: 'Attached service',
                    target: { kind: 'plugin' },
                    scope: 'account',
                    fields: [{
                        id: 'endpoint',
                        title: 'Endpoint',
                        schema: { type: 'string' },
                    }, {
                        id: 'password',
                        title: 'Password',
                        schema: { type: 'string' },
                        secret: {
                            custody: 'daemon',
                            managedServiceOrigin: { endpointSettingId: 'endpoint' },
                        },
                    }],
                    presentation: { sections: [], subagentSections: [] },
                },
            }]),
        });
        const createPluginSettingsService = vi.fn();
        const createPluginSecretsService = vi.fn();
        const createDaemonPluginSecretAdministrationPort = vi.fn(() => daemonSecretPort);
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry, {
                createPluginSettingsService,
                createPluginSecretsService,
                createDaemonPluginSecretAdministrationPort,
            }),
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
            }),
        });

        const statusHandler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_SECRET_STATUS);
        const setHandler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_SECRET_SET);
        expect(statusHandler).toEqual(expect.any(Function));
        expect(setHandler).toEqual(expect.any(Function));

        await expect(statusHandler?.({
            serverIdentityId: 'srv_settings_fixture',
            machineId: 'machine-1',
            pluginId: 'acme.attached-service',
            secretId: 'password',
            canonicalOrigin: 'https://api.example.test',
        })).resolves.toMatchObject({ state: 'missing', revision: 'secret-r1:missing' });

        const setResult = await setHandler?.({
            serverIdentityId: 'srv_settings_fixture',
            machineId: 'machine-1',
            pluginId: 'acme.attached-service',
            secretId: 'password',
            canonicalOrigin: 'https://api.example.test',
            value: 'must-not-return-over-the-secret-rpc',
            expectedRevision: 'secret-r1:missing',
        });
        expect(setResult).toMatchObject({ state: 'configured', revision: 'secret-r1:configured' });
        expect(JSON.stringify(setResult)).not.toContain('must-not-return-over-the-secret-rpc');
        expect(daemonSecretPort.set).toHaveBeenCalledWith(expect.objectContaining({
            secretId: 'password',
            canonicalOrigin: 'https://api.example.test',
            expectedRevision: 'secret-r1:missing',
        }));
        expect(createPluginSettingsService).not.toHaveBeenCalled();
        expect(createPluginSecretsService).not.toHaveBeenCalled();
    });

    it('releases each exact daemon Settings watch lease before a replacement registry reports an external revision', async () => {
        type SettingsListener = Parameters<ScopedSettingsService['watch']>[0];
        const registry = createResolvedContributionRegistry({
            settings: Object.freeze([{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.watch',
                definition: {
                    id: 'settings',
                    version: 1,
                    title: 'Settings',
                    target: { kind: 'plugin' },
                    scope: 'daemon',
                    fields: [{ id: 'endpoint', title: 'Endpoint', schema: { type: 'string' } }],
                    presentation: { sections: [], subagentSections: [] },
                },
            }]),
        });
        const createSettingsService = (revision: string) => {
            let listener: SettingsListener | null = null;
            const dispose = vi.fn();
            const watch = vi.fn<ScopedSettingsService['watch']>((next) => {
                listener = next;
                return { dispose };
            });
            const service: ScopedSettingsService = {
                async snapshot() {
                    return { scope: { kind: 'daemon' }, revision, values: { endpoint: 'private-value' } };
                },
                async get<T extends JsonValue = JsonValue>() {
                    return null as T | null;
                },
                async set() {
                    return { scope: { kind: 'daemon' }, revision };
                },
                async reset() {
                    return { scope: { kind: 'daemon' }, revision };
                },
                describe: () => [],
                watch,
            };
            return {
                service,
                watch,
                dispose,
                notify(change: Parameters<SettingsListener>[0]) {
                    listener?.(change);
                },
            };
        };
        const first = createSettingsService('settings-r1');
        const second = createSettingsService('settings-r1');
        const resolveRuntimeRegistry = vi.fn()
            .mockResolvedValueOnce(createRuntimeRegistry(registry, {
                createPluginSettingsService: () => first.service,
            }))
            .mockResolvedValueOnce(createRuntimeRegistry(registry, {
                createPluginSettingsService: () => second.service,
            }));
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry,
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_settings_current',
                machineId: 'machine-1',
            }),
        });
        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_WATCH);
        if (!handler) throw new Error('Expected exact daemon Settings watch handler');

        await expect(handler({
            serverIdentityId: 'srv_settings_current',
            machineId: 'machine-1',
            pluginId: 'acme.watch',
            scope: { kind: 'daemon' },
        })).resolves.toEqual({ status: 'ready', revision: 'settings-r1' });
        expect(first.watch).toHaveBeenCalledOnce();
        expect(first.dispose).toHaveBeenCalledOnce();

        const pending = handler({
            serverIdentityId: 'srv_settings_current',
            machineId: 'machine-1',
            pluginId: 'acme.watch',
            scope: { kind: 'daemon' },
            knownRevision: 'settings-r1',
        });
        await vi.waitFor(() => {
            expect(second.watch).toHaveBeenCalledOnce();
        });
        second.notify({
            scope: { kind: 'daemon' },
            revision: 'settings-r2',
            changedIds: ['endpoint'],
            values: { endpoint: 'must-not-cross-the-watch' },
        });

        const changed = await pending;
        expect(changed).toEqual({ status: 'changed', revision: 'settings-r2' });
        expect(JSON.stringify(changed)).not.toContain('must-not-cross-the-watch');
        expect(second.dispose).toHaveBeenCalledOnce();
        expect(resolveRuntimeRegistry).toHaveBeenCalledTimes(2);
    });

    it.each([
        [
            RPC_METHODS.DAEMON_PLUGIN_SETTINGS_GET,
            {
                serverIdentityId: 'srv_settings_stale',
                machineId: 'machine-1',
                pluginId: 'acme.settings',
                scope: { kind: 'daemon' },
            },
        ],
        [
            RPC_METHODS.DAEMON_PLUGIN_SETTINGS_SET,
            {
                serverIdentityId: 'srv_settings_stale',
                machineId: 'machine-1',
                pluginId: 'acme.settings',
                scope: { kind: 'daemon' },
                fieldId: 'enabled',
                mutation: { kind: 'set', value: true },
            },
        ],
        [
            RPC_METHODS.DAEMON_PLUGIN_SETTINGS_WATCH,
            {
                serverIdentityId: 'srv_settings_stale',
                machineId: 'machine-1',
                pluginId: 'acme.settings',
                scope: { kind: 'daemon' },
            },
        ],
        [
            RPC_METHODS.DAEMON_PLUGIN_SECRET_STATUS,
            {
                serverIdentityId: 'srv_settings_stale',
                machineId: 'machine-1',
                pluginId: 'acme.settings',
                secretId: 'api-token',
            },
        ],
        [
            RPC_METHODS.DAEMON_PLUGIN_SECRET_SET,
            {
                serverIdentityId: 'srv_settings_stale',
                machineId: 'machine-1',
                pluginId: 'acme.settings',
                secretId: 'api-token',
                value: 'must-not-reach-stale-custody',
            },
        ],
        [
            RPC_METHODS.DAEMON_PLUGIN_SECRET_DELETE,
            {
                serverIdentityId: 'srv_settings_stale',
                machineId: 'machine-1',
                pluginId: 'acme.settings',
                secretId: 'api-token',
            },
        ],
    ])('rejects a stale exact Settings target before %s can receive authority', async (method, request) => {
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(createResolvedContributionRegistry({})),
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_settings_current',
                machineId: 'machine-1',
            }),
        });

        await expect(handlers.get(method)?.(request)).rejects.toMatchObject({
            code: 'plugin_settings_target_not_current',
        });
    });

    it('fails closed when safe daemon-secret custody has no current runtime owner', async () => {
        const registry = createResolvedContributionRegistry({});
        const createDaemonPluginSecretAdministrationPort = vi.fn(() => null);
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry, {
                createDaemonPluginSecretAdministrationPort,
            }),
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
            }),
        });

        await expect(handlers.get(RPC_METHODS.DAEMON_PLUGIN_SECRET_STATUS)?.({
            serverIdentityId: 'srv_settings_fixture',
            machineId: 'machine-1',
            pluginId: 'acme.unavailable',
            secretId: 'token',
        })).rejects.toMatchObject({ code: 'PLUGIN_SETTINGS_SECRET_CUSTODY_UNAVAILABLE' });
        expect(createDaemonPluginSecretAdministrationPort).toHaveBeenCalledWith(expect.objectContaining({
            pluginId: 'acme.unavailable',
            signal: expect.any(AbortSignal),
        }));
    });

    it('keeps synthesized Account notification settings outside the selected-machine RPC', async () => {
        const registry = createResolvedContributionRegistry({
            notificationChannels: Object.freeze([{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.notifications',
                definition: {
                    id: 'webhook',
                    kind: 'webhook',
                    title: 'Webhook',
                    configurable: true,
                    settings: [{
                        id: 'endpoint',
                        title: 'Endpoint',
                        schema: { type: 'string', minLength: 1 },
                    }, {
                        id: 'token',
                        title: 'Token',
                        schema: { type: 'string', minLength: 8 },
                        secret: true,
                    }],
                },
            }]),
        });
        const createPluginSettingsService = vi.fn();
        const createPluginSecretsService = vi.fn();
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry, {
                createPluginSettingsService,
                createPluginSecretsService,
            }),
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
            }),
        });

        await expect(handlers.get(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_GET)?.({
            serverIdentityId: 'srv_settings_fixture',
            machineId: 'machine-1',
            pluginId: 'acme.notifications',
            scope: { kind: 'daemon' },
        })).rejects.toMatchObject({ code: 'PLUGIN_SETTINGS_SCOPE_UNAVAILABLE' });
        expect(createPluginSettingsService).not.toHaveBeenCalled();
        expect(createPluginSecretsService).not.toHaveBeenCalled();
    });

    it('forwards optional settings compare-and-set revisions to the canonical runtime owner', async () => {
        const registry = createResolvedContributionRegistry({
            settings: Object.freeze([{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.cas',
                definition: {
                    id: 'settings',
                    version: 1,
                    title: 'Settings',
                    target: { kind: 'plugin' },
                    scope: 'daemon',
                    fields: [{ id: 'enabled', title: 'Enabled', schema: { type: 'boolean' }, default: true }],
                    presentation: { sections: [], subagentSections: [] },
                },
            }]),
        });
        let revision = 0;
        const values: Record<string, JsonValue> = {};
        const stableService: ScopedSettingsService = {
            async snapshot() {
                return {
                    scope: { kind: 'daemon' as const },
                    revision: String(revision),
                    values: { ...values },
                };
            },
            async get<T extends JsonValue = JsonValue>(id: string) {
                return Object.prototype.hasOwnProperty.call(values, id) ? values[id]! as T : null;
            },
            async set(id: string, value: JsonValue, options?: { expectedRevision?: string }) {
                if (options?.expectedRevision !== undefined && options.expectedRevision !== String(revision)) {
                    throw new PluginError({
                        code: 'plugin_settings_revision_conflict',
                        message: 'revision conflict',
                    });
                }
                values[id] = value;
                revision += 1;
                return { scope: { kind: 'daemon' as const }, revision: String(revision) };
            },
            async reset(id: string, options?: { expectedRevision?: string }) {
                if (options?.expectedRevision !== undefined && options.expectedRevision !== String(revision)) {
                    throw new PluginError({
                        code: 'plugin_settings_revision_conflict',
                        message: 'revision conflict',
                    });
                }
                delete values[id];
                revision += 1;
                return { scope: { kind: 'daemon' as const }, revision: String(revision) };
            },
            describe: () => [],
            watch: () => ({ dispose() {} }),
        };
        const { handlers, registrar } = createRegistrar();
        const requestSignals: Array<AbortSignal | undefined> = [];
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry, {
                createPluginSettingsService: ({ signal, scope }) => {
                    requestSignals.push(signal);
                    return scope.kind === 'daemon' ? stableService : null;
                },
            }),
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
            }),
        });
        const setHandler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_SET);
        const getHandler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_GET);

        const setController = new AbortController();
        await expect(setHandler?.({
            serverIdentityId: 'srv_settings_fixture',
            machineId: 'machine-1',
            pluginId: 'acme.cas',
            scope: { kind: 'daemon' },
            fieldId: 'enabled',
            mutation: { kind: 'set', value: false },
            expectedRevision: '0',
        }, { signal: setController.signal })).resolves.toMatchObject({
            status: 'applied',
            snapshot: {
                revision: '1',
                values: { enabled: false },
            },
        });
        expect(requestSignals.at(-1)).not.toBe(setController.signal);
        expect(requestSignals.at(-1)?.aborted).toBe(true);
        expect(setController.signal.aborted).toBe(false);

        const requestControllers = Array.from({ length: 20 }, () => new AbortController());
        for (const controller of requestControllers) {
            await getHandler?.({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
                pluginId: 'acme.cas',
                scope: { kind: 'daemon' },
            }, { signal: controller.signal });
            expect(requestSignals.at(-1)).not.toBe(controller.signal);
            expect(requestSignals.at(-1)?.aborted).toBe(true);
            expect(controller.signal.aborted).toBe(false);
        }
        expect(requestSignals.slice(-20).every((signal) => signal?.aborted === true)).toBe(true);

        const abortedController = new AbortController();
        const cancellationReason = new Error('request cancelled');
        abortedController.abort(cancellationReason);
        await expect(getHandler?.({
            serverIdentityId: 'srv_settings_fixture',
            machineId: 'machine-1',
            pluginId: 'acme.cas',
            scope: { kind: 'daemon' },
        }, { signal: abortedController.signal })).rejects.toBe(cancellationReason);
        expect(requestSignals).toHaveLength(21);

        await expect(setHandler?.({
            serverIdentityId: 'srv_settings_fixture',
            machineId: 'machine-1',
            pluginId: 'acme.cas',
            scope: { kind: 'daemon' },
            fieldId: 'enabled',
            mutation: { kind: 'set', value: true },
            expectedRevision: '0',
        }, { signal: new AbortController().signal })).resolves.toMatchObject({
            status: 'conflict',
            snapshot: {
                revision: '1',
                values: { enabled: false },
            },
        });
    });

    it('rejects Account scope at the exact-daemon RPC instead of choosing a daemon as Account transport', async () => {
        const registry = createResolvedContributionRegistry({
            settings: Object.freeze([{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.scopes',
                definition: {
                    id: 'account-settings',
                    version: 1,
                    title: 'Account settings',
                    target: { kind: 'plugin' },
                    scope: 'account',
                    fields: [{ id: 'account-enabled', title: 'Enabled', schema: { type: 'boolean' } }],
                    presentation: { sections: [], subagentSections: [] },
                },
            }, {
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.scopes',
                definition: {
                    id: 'daemon-settings',
                    version: 1,
                    title: 'Daemon settings',
                    target: { kind: 'plugin' },
                    scope: 'daemon',
                    fields: [{ id: 'daemon-enabled', title: 'Enabled', schema: { type: 'boolean' } }],
                    presentation: { sections: [], subagentSections: [] },
                },
            }]),
        });
        const createPluginSettingsService = vi.fn();
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry, { createPluginSettingsService }),
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
            }),
        });

        await expect(handlers.get(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_GET)?.({
            serverIdentityId: 'srv_settings_fixture',
            machineId: 'machine-1',
            pluginId: 'acme.scopes',
            scope: { kind: 'account' },
        })).rejects.toMatchObject({ code: 'PLUGIN_SETTINGS_SCOPE_UNAVAILABLE' });
        expect(createPluginSettingsService).not.toHaveBeenCalled();
    });

    it('fails closed instead of falling back across declared Settings scopes', async () => {
        const registry = {
            ...createResolvedContributionRegistry({}),
            settings: Object.freeze([{
                provenance: 'external' as const,
                source: { kind: 'path' as const },
                pluginId: 'acme.scope-missing',
                definition: {
                    id: 'settings',
                    version: 1 as const,
                    title: 'Settings',
                    target: { kind: 'plugin' as const },
                    scope: 'daemon' as const,
                    fields: [{ id: 'enabled', title: 'Enabled', schema: { type: 'boolean' as const } }],
                    presentation: { sections: [], subagentSections: [] },
                },
            }]),
        };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
            }),
        });

        await expect(handlers.get(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_GET)?.({
            serverIdentityId: 'srv_settings_fixture',
            machineId: 'machine-1',
            pluginId: 'acme.scope-missing',
            scope: { kind: 'account' },
        })).rejects.toMatchObject({
            code: 'PLUGIN_SETTINGS_SCOPE_UNAVAILABLE',
            message: "Exact-daemon settings RPC does not serve Account scope for 'acme.scope-missing'",
        });
    });

    it('fails closed when RPC settings access encounters unevaluated availability conditions', async () => {
        const registry = {
            ...createResolvedContributionRegistry({}),
            settings: Object.freeze([{
                provenance: 'external' as const,
                source: { kind: 'path' as const },
                pluginId: 'acme.conditional',
                definition: {
                    id: 'settings',
                    version: 1 as const,
                    title: 'Settings',
                    target: { kind: 'plugin' as const },
                    scope: 'daemon' as const,
                    fields: [{
                        id: 'enabled',
                        title: 'Enabled',
                        schema: { type: 'boolean' as const },
                        availability: {
                            when: { fact: 'session.state' as const, operator: 'equals' as const, value: 'active' },
                        },
                    }],
                    presentation: { sections: [], subagentSections: [] },
                },
            }]),
        };
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_settings_fixture',
                machineId: 'machine-1',
            }),
        });

        await expect(handlers.get(RPC_METHODS.DAEMON_PLUGIN_SETTINGS_GET)?.({
            serverIdentityId: 'srv_settings_fixture',
            machineId: 'machine-1',
            pluginId: 'acme.conditional',
            scope: { kind: 'daemon' },
        })).rejects.toMatchObject({
            code: 'PLUGIN_SETTINGS_AVAILABILITY_UNAVAILABLE',
            pluginId: 'acme.conditional',
            contributionId: 'settings',
            fieldId: 'enabled',
            policyCode: 'plugin_contribution_policy_fact_unavailable',
        });
    });

    it('projects metadata-only contributions without forcing executable plugin activation when no runtime registry is active', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const { registerDaemonContributionRegistryProjectionHandler } = projectionModule;

        const pluginRoot = await mkdtemp(join(tmpdir(), 'happier-projection-metadata-only-'));
        const registry = createResolvedContributionRegistry({
            agents: [
                {
                    id: 'metadata.provider',
                    identity: { pluginId: 'metadata.plugin', localId: 'metadata-provider' },
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId: 'metadata.plugin',
                    manifestPath: join(pluginRoot, 'plugin.json'),
                    daemonEntryPath: join(pluginRoot, 'missing-daemon.mjs'),
                    sourceSpec: {
                        kind: 'path',
                        locator: pluginRoot,
                        trustPolicy: 'local_trusted',
                        installPolicy: 'link',
                    },
                    definition: {
                        kindVersion: 1,
                        id: 'metadata.provider',
                        ownedBackendIds: [],
                    },
                    richDefinition: {
                        provenance: 'external',
                        definition: createExternalAgentDefinition({
                            id: 'metadata.provider',
                            title: 'Metadata Provider',
                        }),
                    },
                },
            ],
                        activationTargets: [
                {
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId: 'metadata.plugin',
                    manifestPath: join(pluginRoot, 'plugin.json'),
                    daemonEntryPath: join(pluginRoot, 'missing-daemon.mjs'),
                    sourceSpec: {
                        kind: 'path',
                        locator: pluginRoot,
                        trustPolicy: 'local_trusted',
                        installPolicy: 'link',
                    },
                    manifest: readCanonicalPluginManifest(createPluginManifestV2Fixture({
                        id: 'metadata.plugin',
                        displayName: 'Metadata Plugin',
                    }))!,
                },
            ],
        });

        const { handlers, registrar } = createRegistrar();
        registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRegistry: async () => registry,
            resolveGeneration: async () => 0,
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        expect(handler).toBeDefined();

        const raw = await handler!({ machineId: 'm1' });
        expect(raw).toEqual(expect.objectContaining({
            protocolVersion: 1,
            projection: expect.objectContaining({
                agentsById: expect.objectContaining({
                    'metadata.provider': expect.objectContaining({
                        id: 'metadata.provider',
                        title: 'Metadata Provider',
                    }),
                }),
                diagnostics: [],
            }),
        }));
    });

    it('does not activate a runtime registry while projecting cold Composer declarations', async () => {
        const pluginId = 'acme.composer';
        const rendererId = 'summary-renderer';
        const regionId = 'summary';
        const registry = createResolvedContributionRegistry({
            agents: [],
            occurrenceIdsByPluginId: {
                [pluginId]: createPluginRuntimeOccurrenceId(pluginId),
            },
            uiRenderersV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId,
                identity: createPluginContributionIdentity({ pluginId, localId: rendererId }),
                manifestPath: '/plugins/acme.composer/.happier-plugin/plugin.json',
                definition: {
                    id: rendererId,
                    kind: 'declarative',
                    root: { kind: 'text', text: 'Cold Composer summary' },
                },
            }],
            composerRegions: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId,
                identity: createPluginContributionIdentity({ pluginId, localId: regionId }),
                manifestPath: '/plugins/acme.composer/.happier-plugin/plugin.json',
                definition: {
                    id: regionId,
                    placement: 'beforeComposer',
                    renderer: { renderer: rendererId },
                },
            }],
            immutableGenerationIdsByPluginId: { [pluginId]: 'composer-generation' },
            materializationIdsByPluginId: { [pluginId]: 'composer-materialization' },
            activationTargets: [],
        });
        const getPluginUiResourceCapability = vi.fn(() => Object.freeze({ readable: true, dynamic: true }));
        const runtimeRegistry = createRuntimeRegistry(registry, {
            generation: 23,
            readAdmittedTargetedContributions: registry.readAdmittedTargetedContributions,
            getPluginUiResourceCapability,
        });
        const resolveRuntimeRegistry = vi.fn(async () => runtimeRegistry);
        const resolvePluginProjectionExecutionOriginContext = vi.fn(async () => ({
            serverIdentityId: 'srv_composer',
            machineId: 'machine-composer',
        }));
        const controller = createPluginReloadController({ resolveRuntimeRegistry });
        const previousHappyHomeDir = process.env.HAPPIER_HOME_DIR;
        process.env.HAPPIER_HOME_DIR = await mkdtemp(join(tmpdir(), 'happier-cold-composer-projection-'));

        vi.resetModules();
        vi.doMock('@/plugins/runtime/reload/singleton', () => ({ pluginReloadController: controller }));
        try {
            const configurationModule = await import('@/configuration');
            configurationModule.reloadConfiguration();
            const projectionModule = await import('./daemonContributionRegistryProjection');
            projectionModule.invalidateDaemonContributionRegistryProjectionCache();
            const { handlers, registrar } = createRegistrar();
            projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
                resolveRegistry: async () => registry,
                resolveInstalledPackages: async () => [],
                resolveGeneration: async () => 23,
                resolvePluginProjectionExecutionOriginContext,
            });
            const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
            if (!handler) throw new Error('cold_composer_projection_handler_missing');

            const raw = await handler({ machineId: 'machine-composer' });

            expect(resolveRuntimeRegistry).not.toHaveBeenCalled();
            expect(getPluginUiResourceCapability).not.toHaveBeenCalled();
            expect(raw.composerSurfaceCatalog).toBeUndefined();
        } finally {
            await controller.shutdown({ timeoutMs: 0 });
            if (previousHappyHomeDir === undefined) delete process.env.HAPPIER_HOME_DIR;
            else process.env.HAPPIER_HOME_DIR = previousHappyHomeDir;
            vi.doUnmock('@/plugins/runtime/reload/singleton');
            vi.resetModules();
        }
    });

    it('projects the current cold Event Automation composer snapshot without activating a plugin', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const eventOccurrenceId = createPluginRuntimeOccurrenceId('acme.events');
        const registry = createResolvedContributionRegistry({
            pluginDeclarations: [{ pluginId: 'acme.events', pluginRootPath: '/plugins/acme.events',
                manifestPath: '/plugins/acme.events/plugin.json', daemonEntryPath: null, devDaemonEntryPath: null,
                sourceSpec: { kind: 'path', locator: '/plugins/acme.events', trustPolicy: 'local_trusted', installPolicy: 'link' },
                manifest: normalizePluginManifestV2(createPluginManifestV2Fixture({ id: 'acme.events', contributes: {
                    webhooks: [{ id: 'delivery', title: 'Delivery', verifier: { kind: 'capabilityUrl_v1', routing: 'accountEndpoint' },
                        delivery: 'recordReceiptOnly' }],
                } })),
            }],
            agents: [],
            actions: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.events',
                definition: {
                    kindVersion: 1,
                    id: 'configure-source',
                    title: 'Configure source',
                    description: 'Choose a repository',
                    safety: 'safe',
                    dangerLevel: 'safe',
                    execution: { target: 'daemon' },
                    scopes: ['global'],
                    placements: [],
                    slash: null,
                    bindings: null,
                    examples: null,
                    surfaces: {
                        ui: false,
                        voice: false,
                        agent: false,
                        mcp: false,
                        cli: false,
                        rpc: false,
                        api: false,
                        plugin: true,
                    },
                    inputHints: null,
                    inputSchema: { type: 'object', additionalProperties: false },
                    outputSchema: createPluginEventAutomationSetupResultV1JsonSchema(
                        1,
                        { type: 'object', additionalProperties: false },
                    ),
                },
            }, {
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.events',
                definition: {
                    kindVersion: 1,
                    id: 'baseline-history-gap',
                    title: 'Resume source',
                    description: 'Baseline the current source head',
                    safety: 'safe',
                    dangerLevel: 'writesLocal',
                    execution: { target: 'daemon' },
                    scopes: ['global'],
                    placements: [],
                    slash: null,
                    bindings: null,
                    examples: null,
                    surfaces: {
                        ui: false,
                        voice: false,
                        agent: false,
                        mcp: false,
                        cli: false,
                        rpc: false,
                        api: false,
                        plugin: true,
                    },
                    inputHints: null,
                    inputSchema: PluginEventAutomationHistoryGapResetActionInputV1JsonSchema,
                    outputSchema: PluginEventAutomationHistoryGapResetActionResultV1JsonSchema,
                },
            }],
            events: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.events',
                definition: {
                    id: 'acme.events/repository/updated',
                    localId: 'repository/updated',
                    kind: 'event',
                    title: 'Repository updated',
                    description: 'A repository changed',
                    payloadSchema: { type: 'object', additionalProperties: false },
                    automation: {
                        v: 1,
                        eligible: true,
                        source: {
                            sourceContractVersion: 1,
                            supportedObservationTransports: ['checkpointedPull', 'durablePush'],
                            webhookContributionRef: { pluginId: 'acme.events', localId: 'delivery' },
                            sourceConfigSchema: { type: 'object', additionalProperties: false },
                            setupActionRef: {
                                pluginId: 'acme.events',
                                localId: 'configure-source',
                            },
                            historyGapResetActionRef: {
                                pluginId: 'acme.events',
                                localId: 'baseline-history-gap',
                            },
                        },
                    },
                },
            }],
            immutableGenerationIdsByPluginId: {
                'acme.events': 'event-generation-a',
            },
            occurrenceIdsByPluginId: {
                'acme.events': eventOccurrenceId,
            },
        });
        const sourceCustody = {
            kind: 'managed' as const,
            immutableGenerationId: 'event-generation-a',
            installSource: 'archive' as const,
        };
        const runtimeRegistry = createRuntimeRegistry(registry, {
            readPluginOccurrenceId: (pluginId) => (
                pluginId === 'acme.events' ? eventOccurrenceId : null
            ),
            readPluginSourceCustody: (pluginId) => (
                pluginId === 'acme.events' ? sourceCustody : null
            ),
            isPluginOccurrenceCurrent: (pluginId, occurrenceId) => (
                pluginId === 'acme.events' && occurrenceId === eventOccurrenceId
            ),
        });
        const { handlers, registrar } = createRegistrar();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 11,
            resolveInstalledPackages: async () => [],
        });

        const raw = await handlers
            .get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)!({ machineId: 'm1' });

        expect(raw).toMatchObject({
            protocolVersion: 1,
            automationEligibleEvents: [{
                event: {
                    id: 'acme.events/repository/updated',
                    identity: { pluginId: 'acme.events', localId: 'repository/updated' },
                    occurrenceId: eventOccurrenceId,
                    sourceCustody,
                },
                setupAction: {
                    id: 'acme.events/configure-source',
                    identity: { pluginId: 'acme.events', localId: 'configure-source' },
                    occurrenceId: eventOccurrenceId,
                },
                historyGapResetAction: {
                    id: 'acme.events/baseline-history-gap',
                    identity: { pluginId: 'acme.events', localId: 'baseline-history-gap' },
                    occurrenceId: eventOccurrenceId,
                },
            }],
        });
        expect(projectAutomationEligibleEventsCatalogV1(raw.automationEligibleEvents ?? [])[0],
            'the public setup and reset Action IDs must both use the invocation grammar').toMatchObject({
                setupAction: { id: 'acme.events/actions/configure-source', occurrenceId: eventOccurrenceId },
                historyGapResetAction: { id: 'acme.events/actions/baseline-history-gap', occurrenceId: eventOccurrenceId },
                webhookEndpointSetup: { kind: 'capabilityUrlV1' },
            });
    });

    it.each(['materialization', 'source'] as const)('projects one exact ephemeral setup-surface mount and observer binding from %s custody', async (custodyKind) => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const pluginId = 'acme.events';
        const immutableGenerationId = 'event-generation-a';
        const occurrenceId = createPluginRuntimeOccurrenceId('event-occurrence-a');
        const sourceCustody = custodyKind === 'source' ? { kind: 'development' as const, registeredRootId: 'event-root-a' } : {
            kind: 'managed' as const,
            immutableGenerationId,
            installSource: 'archive' as const,
        };
        const rendererManifestPath = `/plugins/${pluginId}/.happier-plugin/plugin.json`;
        const registry = createResolvedContributionRegistry({
            agents: [],
            inputTypes: [{
                provenance: 'external', source: { kind: 'path' }, pluginId, pluginVersion: '1.0.0',
                manifestPath: rendererManifestPath,
                identity: createPluginContributionIdentity({ pluginId, localId: 'repository' }),
                definition: { id: 'repository', title: 'Repository', semantic: 'repository',
                    valueSchema: { type: 'string' }, picker: { pluginId, localId: 'repository-picker' } },
            }],
            actions: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId,
                definition: {
                    kindVersion: 1,
                    id: 'configure-source',
                    title: 'Configure source',
                    description: 'Choose a repository',
                    safety: 'safe',
                    dangerLevel: 'safe',
                    execution: { target: 'daemon' },
                    scopes: ['global'],
                    placements: [],
                    slash: null,
                    bindings: null,
                    examples: null,
                    surfaces: {
                        ui: false,
                        voice: false,
                        agent: false,
                        mcp: false,
                        cli: false,
                        rpc: false,
                        api: false,
                        plugin: true,
                    },
                    inputHints: null,
                    inputSchema: { type: 'object', additionalProperties: false },
                    outputSchema: createPluginEventAutomationSetupResultV1JsonSchema(
                        1,
                        { type: 'object', additionalProperties: false },
                    ),
                },
            }],
            events: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId,
                definition: {
                    id: `${pluginId}/repository/updated`,
                    localId: 'repository/updated',
                    kind: 'event',
                    title: 'Repository updated',
                    description: 'A repository changed',
                    payloadSchema: { type: 'object', additionalProperties: false },
                    automation: {
                        v: 1,
                        eligible: true,
                        source: {
                            sourceContractVersion: 1,
                            supportedObservationTransports: ['checkpointedPull'],
                            sourceConfigSchema: { type: 'object', additionalProperties: false },
                            setupActionRef: { pluginId, localId: 'configure-source' },
                            setupSurface: {
                                renderer: 'repository-picker',
                                fallbackRenderers: ['repository-picker-web', 'repository-picker-native'],
                            },
                        },
                    },
                },
            }],
            uiRenderersV2: [
                {
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId,
                    identity: createPluginContributionIdentity({ pluginId, localId: 'repository-picker' }),
                    manifestPath: rendererManifestPath,
                    definition: {
                        id: 'repository-picker',
                        kind: 'declarative',
                        root: { kind: 'text', text: 'Pick a repository' },
                    },
                },
                {
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId,
                    identity: createPluginContributionIdentity({ pluginId, localId: 'repository-picker-web' }),
                    manifestPath: rendererManifestPath,
                    definition: {
                        id: 'repository-picker-web',
                        kind: 'hostedWeb',
                        source: { kind: 'artifact', artifact: 'repository-picker-web' },
                        requiredHostMethods: ['context', 'settleEphemeralInput'],
                    },
                },
                {
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId,
                    identity: createPluginContributionIdentity({ pluginId, localId: 'repository-picker-native' }),
                    manifestPath: rendererManifestPath,
                    definition: {
                        id: 'repository-picker-native',
                        kind: 'reactNative',
                        artifact: 'repository-picker-native',
                        requiredHostMethods: ['context'],
                    },
                },
            ],
            immutableGenerationIdsByPluginId: { [pluginId]: immutableGenerationId },
            occurrenceIdsByPluginId: { [pluginId]: occurrenceId },
            materializationIdsByPluginId: custodyKind === 'materialization' ? { [pluginId]: 'events-materialization' } : {},
        });
        const getPluginUiResourceCapability = vi.fn(() => Object.freeze({ readable: true, dynamic: true }));
        const runtimeRegistry = createRuntimeRegistry(registry, {
            generation: 23,
            getPluginUiResourceCapability,
            readAdmittedTargetedContributions: registry.readAdmittedTargetedContributions,
            readPluginOccurrenceId: () => occurrenceId,
            readPluginSourceCustody: () => sourceCustody,
            readReleaseLessMaterializations: () => custodyKind === 'source' ? [{
                pluginId, materializationId: 'events-materialization',
                version: '1.0.0', sourceClass: 'localPath', portableRelease: false, enabled: true,
                trustState: 'trusted', uiArtifacts: [], observedAt: 1,
            }] : [],
        });
        const { handlers, registrar } = createRegistrar();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveInstalledPackages: async () => [],
            resolveGeneration: async () => 23,
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_events',
                machineId: 'machine-events',
            }),
        });

        const raw = await handlers
            .get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)!({ machineId: 'machine-events', supportedEventObservationBindingVersions: [1] });

        const expectedOrigin = { serverIdentityId: 'srv_events', ...(custodyKind === 'source'
            ? { sourceRef: { machineId: 'machine-events', pluginId, sourceCustody } }
            : { materializationRef: { machineId: 'machine-events', pluginId, materializationId: 'events-materialization' } }) };
        expect(raw.automationEligibleEvents?.[0]).toMatchObject({ observationBinding: {
            executionOrigin: expectedOrigin,
            materializationRef: { machineId: 'machine-events', pluginId, materializationId: 'events-materialization' },
        } });
        const unoffered = await handlers
            .get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)!({ machineId: 'machine-events' });
        const { observationBinding: _binding, ...olderReaderEntry } = raw.automationEligibleEvents![0]!;
        expect(unoffered.automationEligibleEvents?.[0]).toEqual(olderReaderEntry);
        expect(unoffered.automationEligibleEvents?.[0]).not.toHaveProperty('observationBinding');

        // The optional surface rides beside the unchanged setup Action binding.
        expect(raw.projection.familiesById.inputTypes?.entriesById[`${pluginId}/repository`]).toMatchObject({
            occurrenceId,
            pickerSurface: {
                contribution: { pluginId, localId: 'repository' }, occurrenceId, projectionGeneration: 23,
                rendererChain: [{ pluginId, localId: 'repository-picker' }],
                selectedRenderer: { identity: { pluginId, localId: 'repository-picker' } },
                executionOrigin: { serverIdentityId: 'srv_events' },
                contributorTargetedContributions: { target: { pluginId, occurrenceId, sourceCustody } },
            },
        });
        expect(getPluginUiResourceCapability).toHaveBeenCalledWith(pluginId);
        expect(raw.automationEligibleEvents).toEqual([
            expect.objectContaining({
                event: expect.objectContaining({
                    identity: { pluginId, localId: 'repository/updated' },
                    occurrenceId,
                    sourceCustody,
                }),
                setupAction: expect.objectContaining({
                    identity: { pluginId, localId: 'configure-source' },
                    occurrenceId,
                }),
                setupSurface: expect.objectContaining({
                    contribution: { pluginId, localId: 'repository/updated' },
                    occurrenceId,
                    projectionGeneration: 23,
                    rendererChain: [
                        { pluginId, localId: 'repository-picker' },
                        { pluginId, localId: 'repository-picker-web' },
                        { pluginId, localId: 'repository-picker-native' },
                    ],
                    // The daemon selects the one available chain member and
                    // never falls back inside the consumer.
                    selectedRenderer: expect.objectContaining({
                        identity: { pluginId, localId: 'repository-picker' },
                        renderer: expect.objectContaining({
                            kind: 'declarative',
                            contributionId: 'repository-picker',
                        }),
                        availability: expect.objectContaining({ state: 'available' }),
                    }),
                    executionOrigin: expectedOrigin,
                    resourceCapability: { readable: true, dynamic: true },
                    // The child snapshot is the contributor's own cold view at
                    // its exact generation, never synthesized target membership.
                    contributorTargetedContributions: {
                        target: { pluginId, occurrenceId, sourceCustody },
                        points: [],
                    },
                }),
            }),
        ]);
        expect(
            DaemonContributionRegistryProjectionDescribeResponseSchema.parse(raw).automationEligibleEvents?.[0]?.setupSurface,
        ).toBeDefined();
        const parsed = DaemonContributionRegistryProjectionDescribeResponseSchema.parse(raw);
        const inputTypes = parsed.projection.familiesById.inputTypes!;
        const inputType = inputTypes.entriesById[`${pluginId}/repository`]!;
        expect(inputType.occurrenceId).toBe(occurrenceId);
        expect(inputType.pickerSurface).toBeDefined();
        expect(inputType.pickerSurface?.rendererChain[0]).toEqual({ pluginId, localId: 'repository-picker' });
        const tampered = { ...parsed, projection: { ...parsed.projection, familiesById: {
            ...parsed.projection.familiesById, inputTypes: { ...inputTypes, entriesById: {
                [`${pluginId}/repository`]: { ...inputType, pickerSurface: { ...inputType.pickerSurface!, occurrenceId: 'another-occurrence' } },
            } },
        } } };
        const rejectedMount = DaemonContributionRegistryProjectionDescribeResponseSchema.parse(tampered);
        expect(rejectedMount.projection.familiesById.inputTypes?.entriesById[`${pluginId}/repository`]).toBeUndefined();
        expect(rejectedMount.projection.diagnostics).toContainEqual(expect.objectContaining({
            data: expect.objectContaining({ code: 'plugin_compatibility_projection_invalid',
                details: expect.objectContaining({ family: 'inputTypes', entryId: `${pluginId}/repository` }) }),
        }));
        const wrongDeclaredPicker = { ...parsed, projection: { ...parsed.projection, familiesById: {
            ...parsed.projection.familiesById, inputTypes: { ...inputTypes, entriesById: {
                [`${pluginId}/repository`]: { ...inputType,
                    definition: { ...inputType.definition, picker: 'repository-picker-web' } },
            } },
        } } };
        const rejectedPicker = DaemonContributionRegistryProjectionDescribeResponseSchema.parse(wrongDeclaredPicker);
        expect(rejectedPicker.projection.familiesById.inputTypes?.entriesById[`${pluginId}/repository`]).toBeUndefined();
        expect(rejectedPicker.projection.diagnostics).toContainEqual(expect.objectContaining({
            data: expect.objectContaining({ code: 'plugin_compatibility_projection_invalid',
                details: expect.objectContaining({ family: 'inputTypes', entryId: `${pluginId}/repository` }) }),
        }));
        const selectedFallback = { ...parsed, projection: { ...parsed.projection, familiesById: {
            ...parsed.projection.familiesById, inputTypes: { ...inputTypes, entriesById: {
                [`${pluginId}/repository`]: { ...inputType,
                    definition: { ...inputType.definition, picker: { pluginId, localId: 'repository-picker-native' } },
                    pickerSurface: { ...inputType.pickerSurface!, rendererChain: [
                        { pluginId, localId: 'repository-picker-native' },
                        { pluginId, localId: 'repository-picker' },
                    ] } },
            } },
        } } };
        expect(DaemonContributionRegistryProjectionDescribeResponseSchema.safeParse(selectedFallback).success).toBe(true);
    });

    it('drops the optional setup-surface mount fail-closed while keeping the eligible Event and setup Action', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const pluginId = 'acme.events';
        const immutableGenerationId = 'event-generation-a';
        const occurrenceId = createPluginRuntimeOccurrenceId('event-occurrence-a');
        const sourceCustody = {
            kind: 'managed' as const,
            immutableGenerationId,
            installSource: 'archive' as const,
        };
        const createEventRegistry = (renderers: readonly unknown[]) => createResolvedContributionRegistry({
            agents: [],
            inputTypes: [{
                provenance: 'external', source: { kind: 'path' }, pluginId, pluginVersion: '1.0.0',
                manifestPath: `/plugins/${pluginId}/.happier-plugin/plugin.json`,
                identity: createPluginContributionIdentity({ pluginId, localId: 'repository' }),
                definition: { id: 'repository', title: 'Repository', semantic: 'repository',
                    valueSchema: { type: 'string' }, picker: 'repository-picker' },
            }],
            actions: [{
                provenance: 'external' as const,
                source: { kind: 'path' as const },
                pluginId,
                definition: {
                    kindVersion: 1,
                    id: 'configure-source',
                    title: 'Configure source',
                    description: null,
                    safety: 'safe',
                    dangerLevel: 'safe',
                    execution: { target: 'daemon' },
                    scopes: ['global'],
                    placements: [],
                    slash: null,
                    bindings: null,
                    examples: null,
                    surfaces: {
                        ui: false,
                        voice: false,
                        agent: false,
                        mcp: false,
                        cli: false,
                        rpc: false,
                        api: false,
                        plugin: true,
                    },
                    inputHints: null,
                    inputSchema: { type: 'object', additionalProperties: false },
                    outputSchema: createPluginEventAutomationSetupResultV1JsonSchema(
                        1,
                        { type: 'object', additionalProperties: false },
                    ),
                },
            }],
            events: [{
                provenance: 'external' as const,
                source: { kind: 'path' as const },
                pluginId,
                definition: {
                    id: `${pluginId}/repository/updated`,
                    localId: 'repository/updated',
                    kind: 'event',
                    title: 'Repository updated',
                    description: 'A repository changed',
                    payloadSchema: { type: 'object', additionalProperties: false },
                    automation: {
                        v: 1,
                        eligible: true,
                        source: {
                            sourceContractVersion: 1,
                            supportedObservationTransports: ['checkpointedPull'],
                            sourceConfigSchema: { type: 'object', additionalProperties: false },
                            setupActionRef: { pluginId, localId: 'configure-source' },
                            setupSurface: { renderer: 'repository-picker' },
                        },
                    },
                },
            }],
            uiRenderersV2: renderers as never,
            immutableGenerationIdsByPluginId: { [pluginId]: immutableGenerationId },
            occurrenceIdsByPluginId: { [pluginId]: occurrenceId },
            materializationIdsByPluginId: { [pluginId]: 'events-materialization' },
        });
        const registerWith = (params: Readonly<{ registry: ReturnType<typeof createEventRegistry> }>) => {
            projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
            const runtimeRegistry = createRuntimeRegistry(params.registry, {
                generation: 23,
                readAdmittedTargetedContributions: params.registry.readAdmittedTargetedContributions,
                readPluginOccurrenceId: () => occurrenceId,
                readPluginSourceCustody: () => sourceCustody,
            });
            const local = createRegistrar();
            projectionModule.registerDaemonContributionRegistryProjectionHandler(local.registrar, {
                resolveRuntimeRegistry: async () => runtimeRegistry,
                resolveInstalledPackages: async () => [],
                resolveGeneration: async () => 23,
            });
            return local.handlers;
        };

        // No execution origin: the optional mount is removed, never fabricated
        // from a local or coarse-machine substitute.
        const withoutOrigin = registerWith({
            registry: createEventRegistry([{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId,
                identity: createPluginContributionIdentity({ pluginId, localId: 'repository-picker' }),
                manifestPath: `/plugins/${pluginId}/.happier-plugin/plugin.json`,
                definition: { id: 'repository-picker', kind: 'declarative', root: { kind: 'text', text: 'Pick' } },
            }]),
        });
        const originless = await withoutOrigin
            .get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)!({ machineId: 'machine-events' });
        expect(originless.automationEligibleEvents).toHaveLength(1);
        expect(originless.automationEligibleEvents?.[0]?.setupAction).toMatchObject({
            identity: { pluginId, localId: 'configure-source' },
        });
        expect(originless.automationEligibleEvents?.[0]?.setupSurface).toBeUndefined();
        expect(originless.projection.familiesById.inputTypes?.entriesById[`${pluginId}/repository`]?.pickerSurface).toBeUndefined();

        // Unresolvable renderer chain: the mount is removed, never invented.
        const withoutRenderer = registerWith({ registry: createEventRegistry([]) });
        const rendererless = await withoutRenderer
            .get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)!({ machineId: 'machine-events' });
        expect(rendererless.automationEligibleEvents).toHaveLength(1);
        expect(rendererless.automationEligibleEvents?.[0]?.setupSurface).toBeUndefined();
        expect(rendererless.projection.familiesById.inputTypes?.entriesById[`${pluginId}/repository`]?.pickerSurface).toBeUndefined();
    });

    it('projects the authoritative executable runtime snapshot instead of the manifest-only registry snapshot', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const { registerDaemonContributionRegistryProjectionHandler } = projectionModule;

        const manifestOnlyRegistry = createResolvedContributionRegistry({
            agents: [
                {
                    id: 'manifest-only',
                    identity: { pluginId: 'manifest.only', localId: 'manifest-only' },
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId: 'manifest.only',
                    manifestPath: '/plugins/manifest.only/plugin.json',
                    daemonEntryPath: '/plugins/manifest.only/daemon.mjs',
                    sourceSpec: {
                        kind: 'path',
                        locator: '/plugins/manifest.only',
                        trustPolicy: 'local_trusted',
                        installPolicy: 'link',
                    },
                    definition: {
                        kindVersion: 1,
                        id: 'manifest-only',
                        ownedBackendIds: [],
                    },
                },
            ],
                    });
        const runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry = {
            ...createRuntimeRegistry(createResolvedContributionRegistry({
                agents: [
                    {
                        id: 'runtime-provider',
                        identity: { pluginId: 'runtime.plugin', localId: 'runtime-provider' },
                        provenance: 'external',
                        source: { kind: 'path' },
                        pluginId: 'runtime.plugin',
                        manifestPath: '/plugins/runtime/plugin.json',
                        daemonEntryPath: '/plugins/runtime/daemon.mjs',
                        sourceSpec: {
                            kind: 'path',
                            locator: '/plugins/runtime',
                            trustPolicy: 'local_trusted',
                            installPolicy: 'link',
                        },
                        definition: {
                            kindVersion: 1,
                            id: 'runtime-provider',
                            ownedBackendIds: ['runtime-backend'],
                        },
                        richDefinition: {
                            provenance: 'external',
                            definition: createExternalAgentDefinition({
                                id: 'runtime-provider',
                                title: 'Runtime Provider',
                                description: 'Activated contribution',
                            }),
                        },
                    },
                ],
                resources: [
                    {
                        provenance: 'external',
                        source: { kind: 'path' },
                        pluginId: 'runtime.plugin',
                        manifestPath: '/plugins/runtime/plugin.json',
                        daemonEntryPath: '/plugins/runtime/daemon.mjs',
                        sourceSpec: {
                            kind: 'path',
                            locator: '/plugins/runtime',
                            trustPolicy: 'local_trusted',
                            installPolicy: 'link',
                        },
                        definition: {
                            kindVersion: 1,
                            id: 'runtime-prompt',
                            type: 'prompt',
                            title: 'Runtime Prompt',
                            path: 'resources/runtime.md',
                            digest: 'sha256:9999999999999999999999999999999999999999999999999999999999999999',
                            contentType: 'text/markdown',
                        },
                    },
                ],
            })),
            pluginDiagnosticsByPluginId: Object.freeze({
                'runtime.plugin': Object.freeze([
                    {
                        code: 'plugin_activation_failed' as const,
                        message: 'Activation failed once before recovering',
                    },
                ]),
            }),
        };

        const { handlers, registrar } = createRegistrar();
        registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRegistry: async () => manifestOnlyRegistry,
            resolveRuntimeRegistry: async () => runtimeRegistry,
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        expect(handler).toBeDefined();

        const raw = await handler!({ machineId: 'm1' });
        expect(raw).toEqual(expect.objectContaining({
            projection: expect.objectContaining({
                v: 2,
                generation: expect.any(Number),
                installedPackagesById: expect.objectContaining({
                    'runtime.plugin': expect.objectContaining({
                        id: 'runtime.plugin',
                        displayName: 'Runtime Provider',
                        enabled: true,
                        source: expect.objectContaining({
                            kind: 'path',
                            locator: '/plugins/runtime',
                        }),
                    }),
                }),
                agentsById: expect.objectContaining({
                    'runtime-provider': expect.objectContaining({
                        title: 'Runtime Provider',
                    }),
                }),
                resourcesById: expect.objectContaining({
                    'runtime.plugin/runtime-prompt': expect.objectContaining({
                        path: 'resources/runtime.md',
                    }),
                }),
            }),
        }));
        expect((raw as { projection: { agentsById: Record<string, unknown> } }).projection.agentsById.manifest).toBeUndefined();
        expect((raw as { projection: { agentsById: Record<string, unknown> } }).projection.agentsById['manifest.only']).toBeUndefined();
    });

    it('projects a renderer graph without inferring Collection migration authority from it', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const { registerDaemonContributionRegistryProjectionHandler } = projectionModule;
        const pluginRoot = await mkdtemp(join(tmpdir(), 'happier-rn-migration-module-missing-'));
        const installedRoot = join(pluginRoot, 'dist', 'happier-plugin-ui');
        const entryPath = 'react-native/panel/entry.cjs.bundle';
        await mkdir(join(installedRoot, 'react-native', 'panel'), { recursive: true });
        const entryBytes = new TextEncoder().encode('export function renderSurface() { return null; }');
        await writeFile(join(installedRoot, entryPath), entryBytes);
        const artifactDigest = computePluginUiArtifactFileSetSha256DigestV1([
            { relativePath: entryPath, bytes: entryBytes },
        ]);
        const artifactGraph = PluginUiArtifactsManifestEntryV2Schema.parse({
            artifactId: 'panel',
            tier: 'reactNative' as const,
            entry: entryPath,
            files: [{
                relativePath: entryPath,
                digest: computePluginUiArtifactSha256DigestV1(entryBytes),
                byteSize: entryBytes.byteLength,
            }],
            digest: artifactDigest,
            builtWith: { bundler: 'esbuild' as const, version: '0.27.2' },
            executable: { exports: ['renderSurface'] },
            hostUiApiRange: '^1.0.0',
        });
        const registry = createResolvedContributionRegistry({
            agents: [],
            occurrenceIdsByPluginId: {
                'runtime.plugin': createPluginRuntimeOccurrenceId('runtime.plugin'),
            },
            uiRenderersV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'runtime.plugin',
                identity: { pluginId: 'runtime.plugin', localId: 'panel-renderer' },
                manifestPath: join(pluginRoot, '.happier-plugin', 'plugin.json'),
                pluginRootPath: pluginRoot,
                generatedUiArtifactsManifest: { version: 2, entries: [artifactGraph] },
                definition: {
                    id: 'panel-renderer',
                    kind: 'reactNative',
                    artifact: 'panel',
                },
            }],
            uiViewsV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'runtime.plugin',
                identity: { pluginId: 'runtime.plugin', localId: 'panel' },
                manifestPath: join(pluginRoot, '.happier-plugin', 'plugin.json'),
                definition: {
                    id: 'panel',
                    container: 'appPage',
                    target: { kind: 'app' },
                    renderer: 'panel-renderer',
                    title: 'Panel',
                    instancePolicy: 'singleton',
                    headerActions: [],
                },
            }],
        });
        const { handlers, registrar } = createRegistrar();
        registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveGeneration: async () => 67,
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            resolveReactNativeBundlesFeatureDecision: async () => createEnabledReactNativeBundlesFeatureDecision(),
            ...readyReactNativeBackendOpts,
        });
        const projectionHandler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        expect(projectionHandler).toBeDefined();
        const projection = await projectionHandler!({ machineId: 'm1' }) as {
            projection: {
                familiesById?: Record<string, {
                    entriesById?: Record<string, { runtime?: Record<string, unknown> }>;
                }>;
            };
        };
        const cacheIdentity = projection.projection.familiesById?.pluginUi?.entriesById
            ?.['reactNativeBundle:runtime.plugin:panel-renderer']?.runtime?.cacheIdentity;
        expect(cacheIdentity).toEqual({ artifactDigest });
    });

    it('preserves static-artifact correlation but fails closed until the hosted-web frame adapter has an exact endpoint', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const { registerDaemonContributionRegistryProjectionHandler } = projectionModule;

        const registry = createHostedWebPreviewProjectionRegistry();

        const { handlers, registrar } = createRegistrar();
        registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            processEnv: {
                HAPPIER_FEATURE_PLUGINS_UI_HOSTED_WEB__ENABLED: '1',
            } as NodeJS.ProcessEnv,
            resolveGeneration: async () => 42,
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            // G-RC4: the hosted-web client tier depends on the server-represented plugins.ui gate,
            // so the projection needs the server snapshot to resolve the tier loadable.
            resolveServerFeaturesSnapshot: () => ({
                status: 'ready',
                features: FeaturesResponseSchema.parse({
                    features: {
                        plugins: {
                            enabled: true,
                            ui: {
                                enabled: true,
                                hostedWeb: { enabled: true },
                            },
                        },
                    },
                }),
            }),
        });

        const projectionHandler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        expect(projectionHandler).toBeDefined();
        const projectionRaw = await projectionHandler!({ machineId: 'm1' });
        type PluginUiProjectionFamily = Readonly<{
            entriesById?: Record<string, Readonly<Record<string, unknown>>>;
        }>;
        const entry = (projectionRaw as {
            projection: {
                familiesById?: Record<string, PluginUiProjectionFamily>;
            };
        }).projection.familiesById?.pluginUi
            ?.entriesById?.['hostedWeb:runtime.plugin:preview-web'];

        expect(entry).toMatchObject({
            service: {
                kind: 'staticAssets',
                assetRootId: 'hosted-web/preview-web',
            },
            artifactGraph: {
                artifactId: 'preview-web',
                tier: 'hostedWeb',
            },
            runtime: {
                state: 'fallback',
                diagnostics: ['hosted_web_frame_adapter_unavailable'],
                decision: {
                    state: 'fallback',
                    reason: 'hosted_web_frame_adapter_unavailable',
                    diagnostics: ['hosted_web_frame_adapter_unavailable'],
                },
            },
        });
        expect(entry).not.toHaveProperty('runtimeMode');

        const readyProjectionRaw = await projectionHandler!({
            machineId: 'm1',
            hostedWebFrameCapability: {
                platform: 'web',
                adapter: 'domIframe',
            },
        });
        const readyEntry = (readyProjectionRaw as {
            projection: {
                familiesById?: Record<string, PluginUiProjectionFamily>;
            };
        }).projection.familiesById?.pluginUi
            ?.entriesById?.['hostedWeb:runtime.plugin:preview-web'];

        expect(readyEntry).toMatchObject({
            runtime: {
                state: 'available',
                diagnostics: [],
                decision: {
                    state: 'render',
                    reason: 'available',
                    diagnostics: [],
                },
            },
        });
    });

    it('refuses hosted-web runtime projection when the server disables the parent plugins.ui gate (D-RC3)', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const { registerDaemonContributionRegistryProjectionHandler } = projectionModule;

        const registry = createHostedWebPreviewProjectionRegistry();

        const { handlers, registrar } = createRegistrar();
        registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            processEnv: {
                // The daemon-local opt-in is set, but a server-disabled parent plugins.ui gate
                // must cascade to refuse the client-represented hosted-web child tier.
                HAPPIER_FEATURE_PLUGINS_UI_HOSTED_WEB__ENABLED: '1',
            } as NodeJS.ProcessEnv,
            resolveGeneration: async () => 42,
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            resolveServerFeaturesSnapshot: () => ({
                status: 'ready',
                features: FeaturesResponseSchema.parse({ features: { plugins: { enabled: true, ui: { enabled: false } } } }),
            }),
        });

        const projectionHandler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        expect(projectionHandler).toBeDefined();
        const projectionRaw = await projectionHandler!({ machineId: 'm1' });
        type PluginUiProjectionFamily = Readonly<{
            entriesById?: Record<string, Readonly<Record<string, unknown>>>;
        }>;
        const entry = (projectionRaw as {
            projection: {
                familiesById?: Record<string, PluginUiProjectionFamily>;
            };
        }).projection.familiesById?.pluginUi
            ?.entriesById?.['hostedWeb:runtime.plugin:preview-web'];

        const runtime = entry?.runtime as { state?: string; decision?: { state?: string } } | undefined;
        expect(runtime?.state).not.toBe('available');
        expect(runtime?.decision?.state).not.toBe('render');
    });

    it('serves a generated hosted-web renderer from its exact projected artifact graph', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const { registerDaemonContributionRegistryProjectionHandler } = projectionModule;

        const pluginRoot = await mkdtemp(join(tmpdir(), 'happier-generated-hosted-web-artifact-'));
        const installedRoot = join(pluginRoot, 'dist', 'happier-plugin-ui');
        const entryPath = 'hosted-web/panel/index.html';
        const scriptPath = 'hosted-web/panel/assets/panel.js';
        await mkdir(join(installedRoot, 'hosted-web', 'panel', 'assets'), { recursive: true });
        const entryBytes = new TextEncoder().encode('<!doctype html><script type="module" src="./assets/panel.js"></script>');
        const scriptBytes = new TextEncoder().encode('document.body.textContent = "Hosted plugin";');
        await writeFile(join(installedRoot, entryPath), entryBytes);
        await writeFile(join(installedRoot, scriptPath), scriptBytes);
        const artifactDigest = computePluginUiArtifactFileSetSha256DigestV1([
            { relativePath: entryPath, bytes: entryBytes },
            { relativePath: scriptPath, bytes: scriptBytes },
        ]);
        const artifactGraph = PluginUiArtifactsManifestEntryV2Schema.parse({
            artifactId: 'panel',
            tier: 'hostedWeb' as const,
            entry: entryPath,
            files: [
                {
                    relativePath: entryPath,
                    digest: computePluginUiArtifactSha256DigestV1(entryBytes),
                    byteSize: entryBytes.byteLength,
                },
                {
                    relativePath: scriptPath,
                    digest: computePluginUiArtifactSha256DigestV1(scriptBytes),
                    byteSize: scriptBytes.byteLength,
                },
            ],
            digest: artifactDigest,
            builtWith: { staging: 'staticDirectory' as const },
            hostUiApiRange: '^1.0.0',
        });
        const registry = createResolvedContributionRegistry({
            agents: [],
            occurrenceIdsByPluginId: {
                'runtime.plugin': createPluginRuntimeOccurrenceId('runtime.plugin'),
            },
            uiRenderersV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'runtime.plugin',
                identity: { pluginId: 'runtime.plugin', localId: 'hosted-renderer' },
                manifestPath: join(pluginRoot, '.happier-plugin', 'plugin.json'),
                pluginRootPath: pluginRoot,
                generatedUiArtifactsManifest: { version: 2, entries: [artifactGraph] },
                definition: {
                    id: 'hosted-renderer',
                    kind: 'hostedWeb',
                    source: { kind: 'artifact', artifact: 'panel' },
                },
            }],
        });

        const { handlers, registrar } = createRegistrar();
        registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveGeneration: async () => 59,
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            readArtifactFile: readFile,
            resolveHostedWebFeatureDecision: async () => createEnabledHostedWebFeatureDecision(),
        });

        const projectionHandler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        const projectionRaw = await projectionHandler!({ machineId: 'm1' });
        const runtime = (projectionRaw as {
            projection: { familiesById?: Record<string, { entriesById?: Record<string, { runtime?: Record<string, unknown> }> }> };
        }).projection.familiesById?.pluginUi
            ?.entriesById?.['hostedWeb:runtime.plugin:hosted-renderer']?.runtime;
        expect(runtime).toMatchObject({
            state: 'fallback',
            artifactReadIdentity: { artifactDigest },
        });

        expect(handlers.has(RPC_METHODS.DAEMON_PLUGIN_UI_ARTIFACT_BYTES_READ)).toBe(false);
        const artifactBytesHandler = (raw: unknown) => projectionModule.readDaemonPluginUiArtifactBytes(raw, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry), readArtifactFile: readFile,
        });
        await expect(artifactBytesHandler!({
            artifactFamily: 'hostedWeb',
            machineId: 'm1',
            cacheIdentity: runtime?.artifactReadIdentity,
        })).resolves.toEqual({
            ok: true,
            artifactFamily: 'hostedWeb',
            cacheIdentity: runtime?.artifactReadIdentity,
            artifact: {
                artifactKind: 'hostedWebAsset',
                digest: artifactDigest,
                byteSize: entryBytes.byteLength,
            },
            files: [
                {
                    relativePath: entryPath,
                    digest: computePluginUiArtifactSha256DigestV1(entryBytes),
                    byteSize: entryBytes.byteLength,
                    bytesBase64: Buffer.from(entryBytes).toString('base64'),
                },
                {
                    relativePath: scriptPath,
                    digest: computePluginUiArtifactSha256DigestV1(scriptBytes),
                    byteSize: scriptBytes.byteLength,
                    bytesBase64: Buffer.from(scriptBytes).toString('base64'),
                },
            ],
        });

        await writeFile(join(installedRoot, scriptPath), new TextEncoder().encode('document.body.textContent = "tampered";'));
        await expect(artifactBytesHandler!({
            artifactFamily: 'hostedWeb',
            machineId: 'm1',
            cacheIdentity: runtime?.artifactReadIdentity,
        })).resolves.toEqual({
            ok: false,
            code: 'artifact_integrity_failed',
            diagnostics: ['hosted_web_artifact_file_integrity_failed'],
        });

    });

    it('serves a generated native Voice provider client from its exact universal artifact graph', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const { registerDaemonContributionRegistryProjectionHandler } = projectionModule;

        const pluginRoot = await mkdtemp(join(tmpdir(), 'happier-generated-voice-artifact-'));
        const installedRoot = join(pluginRoot, 'dist', 'happier-plugin-ui');
        const entryPath = 'react-native/voice-runtime-ios/entry.cjs.bundle';
        await mkdir(join(installedRoot, 'react-native', 'voice-runtime-ios'), { recursive: true });
        const entryBytes = new TextEncoder().encode('export function activate(api) { api.voiceProviders.register("conversation", {}); }');
        await writeFile(join(installedRoot, entryPath), entryBytes);
        const artifactDigest = computePluginUiArtifactFileSetSha256DigestV1([
            { relativePath: entryPath, bytes: entryBytes },
        ]);
        const artifactGraph = PluginUiArtifactsManifestEntryV2Schema.parse({
            artifactId: 'voice-runtime-ios',
            tier: 'reactNative' as const,
            entry: entryPath,
            files: [{
                relativePath: entryPath,
                digest: computePluginUiArtifactSha256DigestV1(entryBytes),
                byteSize: entryBytes.byteLength,
            }],
            digest: artifactDigest,
            builtWith: { bundler: 'esbuild' as const, version: '0.27.2' },
            executable: { exports: ['activate'] },
            hostUiApiRange: '^1.0.0',
        });
        const registry = createResolvedContributionRegistry({
            agents: [],
            occurrenceIdsByPluginId: {
                'runtime.voice-plugin': createPluginRuntimeOccurrenceId('runtime.voice-plugin'),
            },
            voiceProviders: [{
                provenance: 'external',
                source: { kind: 'package' },
                pluginId: 'runtime.voice-plugin',
                pluginVersion: '1.0.0',
                identity: { pluginId: 'runtime.voice-plugin', localId: 'conversation' },
                manifestPath: join(pluginRoot, '.happier-plugin', 'plugin.json'),
                pluginRootPath: pluginRoot,
                generatedUiArtifactsManifest: { version: 2, entries: [artifactGraph] },
                definition: {
                    id: 'conversation',
                    title: 'Conversation',
                    kind: 'conversation',
                    roles: ['realtime_conversation', 'turn_control'],
                    platforms: ['ios'],
                    capabilities: {
                        turn: { cancelResponse: true, bargeIn: false },

                    },
                    client: {
                        artifactId: artifactGraph.artifactId,
                        exportName: 'activate',
                    },
                },
            }],
        });

        const { handlers, registrar } = createRegistrar();
        registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveGeneration: async () => 52,
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            resolveReactNativeBundlesFeatureDecision: async () => createEnabledReactNativeBundlesFeatureDecision(),
            ...readyReactNativeBackendOpts,
        });
        const projectionHandler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        const projectionRaw = await projectionHandler!({ machineId: 'm1' });
        const runtime = (projectionRaw as {
            projection: { familiesById?: Record<string, { entriesById?: Record<string, { runtime?: Record<string, unknown> }> }> };
        }).projection.familiesById?.pluginUi
            ?.entriesById?.['reactNativeBundle:runtime.voice-plugin:conversation']?.runtime;
        expect(runtime).toMatchObject({
            state: 'loadable',
            cacheIdentity: { artifactDigest },
        });

        const artifactBytesHandler = (raw: unknown) => projectionModule.readDaemonPluginUiArtifactBytes(raw, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
        });
        expect(await artifactBytesHandler!({
            artifactFamily: 'reactNative',
            machineId: 'm1',
            cacheIdentity: runtime?.cacheIdentity,
        })).toEqual({
            ok: true,
            artifactFamily: 'reactNative',
            cacheIdentity: runtime?.cacheIdentity,
            artifact: {
                artifactKind: 'reactNativeBundle',
                digest: artifactDigest,
                format: 'plainJs',
                byteSize: entryBytes.byteLength,
            },
            files: [{
                relativePath: entryPath,
                digest: computePluginUiArtifactSha256DigestV1(entryBytes),
                byteSize: entryBytes.byteLength,
                bytesBase64: Buffer.from(entryBytes).toString('base64'),
            }],
        });

        await writeFile(join(installedRoot, entryPath), new TextEncoder().encode('tampered'));
        expect(await artifactBytesHandler!({
            artifactFamily: 'reactNative',
            machineId: 'm1',
            cacheIdentity: runtime?.cacheIdentity,
        })).toEqual({
            ok: false,
            code: 'artifact_integrity_failed',
            diagnostics: ['react_native_artifact_file_integrity_failed'],
        });
    });

    it('projects authorization for a current client Action without a daemon handler registration', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();

        const pluginId = 'runtime.client-action-policy';
        const actionId = 'open-preview';
        const occurrenceId = createPluginRuntimeOccurrenceId(pluginId);
        const authorization = {
            generation: {
                targetGeneration: 'generation-7',
                desiredGeneration: 'generation-7',
                appliedGeneration: 'generation-7',
                targetGenerationMode: 'current' as const,
            },
            resourceSelections: [],
            scopedGrants: [],
            serviceAvailability: [],
            operatingSystemAuthorization: [],
        } as const;
        const registry = createResolvedContributionRegistry({
            occurrenceIdsByPluginId: { [pluginId]: occurrenceId },
            actions: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId,
                definition: {
                    kindVersion: 1,
                    id: actionId,
                    title: 'Open preview',
                    description: null,
                    safety: 'safe',
                    placements: [],
                    slash: null,
                    bindings: null,
                    examples: null,
                    surfaces: {
                        ui: true,
                        voice: false,
                        agent: false,
                        mcp: false,
                        cli: false,
                        rpc: false,
                        api: false,
                        plugin: false,
                    },
                    inputHints: null,
                    inputSchema: {},
                    execution: {
                        target: 'client',
                        client: {
                            artifactId: 'client-action-artifact',
                            exportName: 'activate',
                        },
                        platforms: ['web'],
                    },
                    scopes: ['session'],
                    contributionSurfaces: ['ui'],
                    placementBindings: ['detailsPanel'],
                    dangerLevel: 'safe',
                },
            }],
        });
        const resolveActionPresentUserGatePolicy = vi.fn((candidatePluginId: string, candidateActionId: string) => (
            candidatePluginId === pluginId && candidateActionId === actionId
                ? {
                    qualifiedId: `${pluginId}/actions/${actionId}`,
                    occurrenceId,
                    dangerLevel: 'safe' as const,
                    scopes: ['session'],
                    surfaces: ['ui'],
                    authorization,
                }
                : null
        ));
        const { handlers, registrar } = createRegistrar();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveGeneration: async () => 7,
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry, {
                generation: 7,
                pluginFinalPolicyCurrentRuntimesById: new Map([[pluginId, {
                    occurrenceId,
                    sourceCustody: { kind: 'managed', immutableGenerationId: 'generation-7', installSource: 'localPath' },
                    desiredOccurrenceId: occurrenceId,
                    appliedOccurrenceId: occurrenceId,
                    applied: true,
                    selectedAccess: [],
                }]]),
                resolveActionPresentUserGatePolicy,
            }),
        });

        const describe = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        await expect(describe!({ machineId: 'm1' })).resolves.toMatchObject({
            projection: {
                actionsById: {
                    [`${pluginId}/${actionId}`]: { authorization },
                },
            },
        });
        expect(resolveActionPresentUserGatePolicy).toHaveBeenCalledWith(pluginId, actionId);
    });

    it.each(['client', 'account'] as const)('serves a %s Action generated Artifact through its current byte owner', async (target) => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const { registerDaemonContributionRegistryProjectionHandler } = projectionModule;

        const pluginId = 'runtime.client-action';
        const actionId = 'open-preview';
        const pluginRoot = await mkdtemp(join(tmpdir(), 'happier-generated-client-action-artifact-'));
        const installedRoot = join(pluginRoot, 'dist', 'happier-plugin-ui');
        const entryPath = 'react-native/client-action-ios/entry.cjs.bundle';
        await mkdir(join(installedRoot, 'react-native', 'client-action-ios'), { recursive: true });
        const entryBytes = new TextEncoder().encode('export function activate() {}');
        await writeFile(join(installedRoot, entryPath), entryBytes);
        const artifactDigest = computePluginUiArtifactFileSetSha256DigestV1([
            { relativePath: entryPath, bytes: entryBytes },
        ]);
        const artifactGraph = PluginUiArtifactsManifestEntryV2Schema.parse({
            artifactId: 'client-action-ios',
            tier: 'reactNative' as const,
            entry: entryPath,
            files: [{
                relativePath: entryPath,
                digest: computePluginUiArtifactSha256DigestV1(entryBytes),
                byteSize: entryBytes.byteLength,
            }],
            digest: artifactDigest,
            builtWith: { bundler: 'esbuild' as const, version: '0.27.2' },
            executable: { exports: ['activate'] },
            hostUiApiRange: '^1.0.0',
        });
        const registry = createResolvedContributionRegistry({
            agents: [],
            materializationIdsByPluginId: { [pluginId]: 'client-action-materialization-a' },
            actions: [{
                provenance: 'external',
                source: { kind: 'package' },
                pluginId,
                pluginVersion: '1.0.0',
                identity: { pluginId, localId: actionId },
                pluginRootPath: pluginRoot,
                manifestPath: join(pluginRoot, '.happier-plugin', 'plugin.json'),
                generatedUiArtifactsManifest: { version: 2, entries: [artifactGraph] },
                definition: {
                    kindVersion: 1,
                    id: actionId,
                    title: 'Open preview',
                    description: null,
                    safety: 'safe',
                    placements: [],
                    slash: null,
                    bindings: null,
                    examples: null,
                    surfaces: {
                        ui: true,
                        voice: false,
                        agent: false,
                        mcp: false,
                        cli: false,
                        rpc: false,
                        api: false,
                        plugin: false,
                    },
                    inputHints: null,
                    inputSchema: {},
                    execution: target === 'account' ? {
                        target: 'account',
                        account: { artifactId: artifactGraph.artifactId, exportName: 'activate' },
                    } : {
                        target: 'client',
                        client: {
                            artifactId: artifactGraph.artifactId,
                            exportName: 'activate',
                        },
                        platforms: ['ios'],
                    },
                    scopes: ['session'],
                    contributionSurfaces: ['ui'],
                    placementBindings: ['detailsPanel'],
                    dangerLevel: 'safe',
                },
            }],
        });
        const { handlers, registrar } = createRegistrar();
        registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveGeneration: async () => 75,
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            resolveReactNativeBundlesFeatureDecision: async () => createEnabledReactNativeBundlesFeatureDecision(),
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_client_action',
                machineId: 'm1',
            }),
            ...readyReactNativeBackendOpts,
        });
        const artifactBytesHandler = (raw: unknown) => projectionModule.readDaemonPluginUiArtifactBytes(raw, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
        });
        const cacheIdentity = {
            artifactDigest,
        } as const;

        await expect(artifactBytesHandler!({
            artifactFamily: 'reactNative',
            machineId: 'm1',
            cacheIdentity,
        })).resolves.toEqual({
            ok: true,
            artifactFamily: 'reactNative',
            cacheIdentity,
            artifact: {
                artifactKind: 'reactNativeBundle',
                digest: artifactDigest,
                format: 'plainJs',
                byteSize: entryBytes.byteLength,
            },
            files: [{
                relativePath: entryPath,
                digest: computePluginUiArtifactSha256DigestV1(entryBytes),
                byteSize: entryBytes.byteLength,
                bytesBase64: Buffer.from(entryBytes).toString('base64'),
            }],
        });

    });

    it('returns a versioned projection that includes plugin provider display fields', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const { registerDaemonContributionRegistryProjectionHandler } = projectionModule;

        const inputs: ResolvedContributionInputs = {
            agents: [
                {
                    id: 'plugin-provider',
                    identity: { pluginId: 'plugin.fixture', localId: 'plugin-provider' },
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId: 'plugin.fixture',
                    definition: {
                        kindVersion: 1,
                        id: 'plugin-provider',
                        ownedBackendIds: ['plugin-backend'],
                    },
                    richDefinition: {
                        provenance: 'external',
                        definition: createExternalAgentDefinition({
                            id: 'plugin-provider',
                            title: 'Plugin Provider',
                            description: 'Plugin subtitle',
                        }),
                    },
                },
            ],
        };

        const registry = createResolvedContributionRegistry(inputs);

        const { handlers, registrar } = createRegistrar();
        registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRegistry: async () => registry,
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        expect(handler).toBeDefined();

        const raw = await handler!({ machineId: 'm1' });
        expect(raw).toEqual(expect.objectContaining({
            protocolVersion: 1,
            projection: expect.objectContaining({
                v: 2,
                agentsById: expect.objectContaining({
                    'plugin-provider': expect.objectContaining({
                        id: 'plugin-provider',
                        title: 'Plugin Provider',
                        subtitle: 'Plugin subtitle',
                    }),
                }),
            }),
        }));
    });

    it('projects declarative views from the current applied runtime lease across retained activation generations', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache();
        const formsOccurrenceId = createPluginRuntimeOccurrenceId('acme.forms');
        const registry = createResolvedContributionRegistry({
            agents: [],
            occurrenceIdsByPluginId: {
                'acme.forms': formsOccurrenceId,
            },
            uiRenderersV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.forms',
                identity: { pluginId: 'acme.forms', localId: 'preferences-renderer' },
                manifestPath: '/plugins/acme.forms/.happier-plugin/plugin.json',
                definition: {
                    id: 'preferences-renderer',
                    kind: 'declarative',
                    root: {
                        kind: 'stack',
                        children: [
                            { kind: 'field', label: 'Enabled', control: { kind: 'toggle', settingId: 'enabled' } },
                            { kind: 'action', action: 'save', label: 'Save' },
                        ],
                    },
                },
            }],
            uiViewsV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.forms',
                identity: { pluginId: 'acme.forms', localId: 'preferences-view' },
                manifestPath: '/plugins/acme.forms/.happier-plugin/plugin.json',
                definition: {
                    id: 'preferences-view',
                    container: 'rightPane',
                    target: { kind: 'session' },
                    renderer: 'preferences-renderer',
                    title: 'Preferences',
                    instancePolicy: 'singleton',
                    headerActions: [],
                },
            }],
            settings: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.forms',
                definition: {
                    id: 'preferences',
                    version: 1,
                    title: 'Preferences',
                    target: { kind: 'plugin' },
                    scope: 'daemon',
                    fields: [{ id: 'enabled', title: 'Enabled', schema: { type: 'boolean' }, default: false }],
                    presentation: { sections: [], subagentSections: [] },
                },
            }],
            actions: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: 'acme.forms',
                definition: {
                    kindVersion: 1,
                    id: 'save',
                    title: 'Save',
                    description: 'Save preferences',
                    safety: 'safe',
                    dangerLevel: 'safe',
                    execution: { target: 'daemon' },
                    placements: [],
                    scopes: ['settings'],
                    placementBindings: ['detailsPanel'],
                    slash: null,
                    bindings: null,
                    examples: null,
                    surfaces: {
                        ui: true,
                        voice: false,
                        agent: false,
                        mcp: false,
                        cli: false,
                        rpc: false,
                        api: false,
                        plugin: false,
                    },
                    inputHints: null,
                    inputSchema: {},
                },
            }],
        });
        const actionRuntime: TargetActionInvocationRuntime = {
            expects: () => true,
            has: (pluginId: string, localId: string) => pluginId === 'acme.forms' && localId === 'save',
            evaluateCatalogPolicy: () => ({
                outcome: 'visible' as const,
                code: 'plugin_action_available',
                requiresCurrentIntent: false,
            }),
            prepare: vi.fn<TargetActionInvocationRuntime['prepare']>(async () => ({
                kind: 'settled',
                result: { status: 'executed', value: null },
            })),
            invoke: vi.fn(async () => ({ status: 'executed' as const, value: null })),
            readCurrentGithubPreviewSource: unexpectedCurrentGithubPreviewSource,
            writeManagedGithubRepositoryHook: unexpectedManagedGithubRepositoryHook(),
            refresh: vi.fn(),
            dispose: vi.fn(),
        };
        const { handlers, registrar } = createRegistrar();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveGeneration: async () => 52,
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry, {
                generation: 52,
                targetActionInvocations: actionRuntime,
                getPluginUiResourceCapability: (pluginId) => pluginId === 'acme.forms'
                    ? Object.freeze({ readable: true, dynamic: true })
                    : Object.freeze({ readable: false, dynamic: false }),
            }),
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        const raw = await handler!({ machineId: 'm1' });
        const entry = (raw as {
            projection: { familiesById?: Record<string, { entriesById?: Record<string, unknown> }> };
        }).projection.familiesById?.pluginUi?.entriesById?.['surfacePlacement:acme.forms:preferences-view'];

        expect(entry).toMatchObject({
            generatedV2: true,
            availability: { state: 'available', reason: 'available' },
            runtime: {
                resourceCapability: { readable: true, dynamic: true },
            },
            renderer: {
                kind: 'declarative',
                contributionId: 'preferences-renderer',
                model: {
                    identity: { pluginId: 'acme.forms', localId: 'preferences-renderer' },
                    root: {
                        children: [
                            { kind: 'field', setting: { id: 'enabled' } },
                            { kind: 'action', enabled: true, action: { occurrenceId: formsOccurrenceId } },
                        ],
                    },
                },
            },
        });

        projectionModule.invalidateDaemonContributionRegistryProjectionCache();
        const retainedRegistrar = createRegistrar();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(retainedRegistrar.registrar as never, {
            resolveGeneration: async () => 52,
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry, {
                generation: 51,
                targetActionInvocations: actionRuntime,
            }),
        });
        const retainedRaw = await retainedRegistrar.handlers
            .get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)!({ machineId: 'm1' });
        const retainedEntry = (retainedRaw as {
            projection: { familiesById?: Record<string, { entriesById?: Record<string, unknown> }> };
        }).projection.familiesById?.pluginUi?.entriesById?.['surfacePlacement:acme.forms:preferences-view'];
        expect(retainedEntry).toMatchObject({
            availability: { state: 'available', reason: 'available' },
            renderer: {
                kind: 'declarative',
                contributionId: 'preferences-renderer',
                model: {
                    identity: { pluginId: 'acme.forms', localId: 'preferences-renderer' },
                },
            },
        });
    });

    it('projects the current Composer surface catalog with daemon-selected renderer and execution facts', async () => {
        const pluginId = 'acme.composer';
        const generation = 'composer-generation';
        const occurrenceId = createPluginRuntimeOccurrenceId('composer-occurrence');
        const sourceCustody = {
            kind: 'managed' as const,
            immutableGenerationId: generation,
            installSource: 'archive' as const,
        };
        const rendererId = 'incident-region';
        const regionId = 'incident';
        const registry = createResolvedContributionRegistry({
            agents: [],
            uiRenderersV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId,
                identity: createPluginContributionIdentity({ pluginId, localId: rendererId }),
                manifestPath: '/plugins/acme.composer/.happier-plugin/plugin.json',
                definition: {
                    id: rendererId,
                    kind: 'declarative',
                    root: { kind: 'text', text: 'Current incident' },
                },
            }],
            composerRegions: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId,
                identity: createPluginContributionIdentity({ pluginId, localId: regionId }),
                manifestPath: '/plugins/acme.composer/.happier-plugin/plugin.json',
                definition: {
                    id: regionId,
                    placement: 'beforeComposer',
                    renderer: { renderer: rendererId },
                },
            }],
            immutableGenerationIdsByPluginId: { [pluginId]: generation },
            occurrenceIdsByPluginId: { [pluginId]: occurrenceId },
            materializationIdsByPluginId: { [pluginId]: 'composer-materialization' },
            activationTargets: [],
        });
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveGeneration: async () => 52,
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry, {
                generation: 52,
                getPluginUiResourceCapability: () => Object.freeze({ readable: true, dynamic: true }),
                readPluginOccurrenceId: () => occurrenceId,
                readPluginSourceCustody: () => sourceCustody,
            }),
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_composer',
                machineId: 'machine-composer',
            }),
        });
        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        if (!handler) throw new Error('composer_surface_catalog_handler_missing');

        const raw = await handler({ machineId: 'machine-composer' });

        expect(raw).toMatchObject({
            composerSurfaceCatalog: [{
                contribution: { pluginId, localId: regionId },
                occurrenceId,
                projectionGeneration: 52,
                role: 'region',
                rendererChain: [{ pluginId, localId: rendererId }],
                selectedRenderer: {
                    identity: { pluginId, localId: rendererId },
                    renderer: {
                        kind: 'declarative',
                        contributionId: rendererId,
                        model: expect.objectContaining({ visible: true }),
                    },
                    availability: { state: 'available', reason: 'available', diagnostics: [] },
                },
                executionOrigin: {
                    serverIdentityId: 'srv_composer',
                    materializationRef: {
                        machineId: 'machine-composer',
                        materializationId: 'composer-materialization',
                        pluginId,
                    },
                },
                resourceCapability: { readable: true, dynamic: true },
                contributorTargetedContributions: {
                    target: { pluginId, occurrenceId, sourceCustody },
                    points: [],
                },
            }],
        });
    });

    it('includes current target custody in a source declaration read even when the target contributes no provider', async () => {
        const pluginId = 'external.target';
        const manifest = readCanonicalPluginManifest(definePlugin({ id: pluginId, version: '1.0.0',
            contributionPoints: { sources: defineContributionProtocol({ id: 'external-providers', version: 1, operations: {
                inspect: { required: true, input: { kind: 'contributorDefined' },
                    resultSchema: defineProtocolObject({}, { policy: 'closed' }),
                    action: { surfaces: ['plugin'], dangerLevel: 'safe' } },
            } }).point() },
        }).manifest);
        if (!manifest) throw new Error('Expected target manifest');
        const occurrenceId = createPluginRuntimeOccurrenceId('external-target-current');
        const sourceCustody = { kind: 'development' as const, registeredRootId: 'external-target-root' };
        const registry = createResolvedContributionRegistry({ pluginDeclarations: [{
            pluginId, pluginRootPath: '/plugins/target', manifestPath: '/plugins/target/.happier-plugin/plugin.json',
            daemonEntryPath: '/plugins/target/daemon.mjs', devDaemonEntryPath: null,
            sourceSpec: { kind: 'path', locator: '/plugins/target', trustPolicy: 'local_trusted', installPolicy: 'link' },
            manifest,
        }] });
        const runtime = createRuntimeRegistry(registry, { generation: 19,
            readPluginOccurrenceId: id => id === pluginId ? occurrenceId : null,
            readPluginSourceCustody: id => id === pluginId ? sourceCustody : null,
        });
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveGeneration: async () => 19, resolveRuntimeRegistry: async () => runtime,
        });
        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_UI_TARGETED_CONTRIBUTIONS_READ);
        if (!handler) throw new Error('Expected targeted source declaration handler');
        const response = await handler({ machineId: 'm1', pluginId, readMode: 'sourceDeclarations' });
        expect(DaemonPluginUiTargetedContributionsReadResponseSchema.parse(response)).toEqual({
            status: 'sourceDeclarations', pluginId, sourceRevision: expect.any(String), sourceDeclarations: [{ occurrenceId, sourceCustody,
                manifest: { id: pluginId, contributes: { actions: [], pluginContributionPoints: [],
                    targetedPluginContributions: [], ui: { renderers: [] } } },
            }],
        });
    });

    it('reads only the current target slice, tagged with its occurrence, without the machine projection', async () => {
        const targetA = 'acme.target-a';
        const targetB = 'acme.target-b';
        const contributor = 'acme.contributor';
        const targetAOccurrenceId = createPluginRuntimeOccurrenceId('target-a-occurrence');
        const targetBOccurrenceId = createPluginRuntimeOccurrenceId('target-b-occurrence');
        const contributorOccurrenceId = createPluginRuntimeOccurrenceId('contributor-occurrence');
        const targetASourceCustody = {
            kind: 'development' as const,
            registeredRootId: 'target-a-root',
        };
        const targetBSourceCustody = {
            kind: 'bundled_first_party' as const,
            packagedRuntime: {
                kind: 'cli_version_root' as const,
                versionRootId: 'target-b-version-root',
            },
        };
        const contributorSourceCustody = {
            kind: 'managed' as const,
            immutableGenerationId: 'contributor-generation',
            installSource: 'archive' as const,
        };
        const providerProtocol = { id: 'provider', version: 1 } as const;
        const providerProtocolV2 = { id: 'provider', version: 2 } as const;
        const actionResult = defineProtocolObject({}, { policy: 'closed' });
        const descriptor = defineProtocolObject({
            name: defineProtocolString(),
        }, { policy: 'closed' });
        const detailInput = defineProtocolObject({}, { policy: 'closed' });
        const targetADefinition = definePlugin({
            id: targetA,
            version: '1.0.0',
            contributionPoints: {
                providers: defineContributionPoint([
                    defineContributionProtocol({
                        ...providerProtocol,
                        descriptor,
                        operations: {
                            setup: {
                                required: true,
                                input: { kind: 'contributorDefined' },
                                resultSchema: actionResult,
                                action: { surfaces: ['plugin'], dangerLevel: 'safe' },
                            },
                        },
                        surfaces: {
                            detail: {
                                required: true,
                                inputSchema: detailInput,
                                presentation: 'content',
                            },
                        },
                    }),
                    defineContributionProtocol({
                        ...providerProtocolV2,
                        operations: {
                            setup: {
                                required: true,
                                input: { kind: 'contributorDefined' },
                                resultSchema: actionResult,
                                action: { surfaces: ['plugin'], dangerLevel: 'safe' },
                            },
                        },
                    }),
                ], { maxContributionsPerContributor: 2 }),
            },
        });
        const targetAManifest = readCanonicalPluginManifest(targetADefinition.manifest);
        const targetAPoint = targetAManifest?.contributes.pluginContributionPoints?.[0];
        if (!targetAPoint) throw new Error('Expected target contribution point');
        const targetBPoint: PluginContributionPointV1 = {
            id: 'tools',
            maxContributionsPerContributor: 1,
            protocols: [{
                ...providerProtocol,
                operations: {
                    setup: {
                        required: true,
                        input: { kind: 'contributorDefined' },
                        resultSchema: { type: 'object' },
                        action: { surfaces: ['plugin'], dangerLevel: 'safe' },
                    },
                },
            }],
        };
        const contribution: PluginTargetedContributionV1 = {
            id: 'provider-a',
            target: { pluginId: targetA, pointId: targetAPoint.id },
            protocol: providerProtocol,
            descriptor: { name: 'Provider A' },
            operations: { setup: 'setup' },
            surfaces: { detail: { renderer: 'provider-detail' } },
        };
        const contributionWithoutSurfaces: PluginTargetedContributionV1 = {
            id: 'provider-v2',
            target: { pluginId: targetA, pointId: targetAPoint.id },
            protocol: providerProtocolV2,
            operations: { setup: 'setup' },
        };
        const contributorManifest = readCanonicalPluginManifest(createPluginManifestV2Fixture({
            id: contributor,
            contributes: {
                actions: [{
                    id: 'setup',
                    title: 'Setup',
                    scopes: ['global'],
                    surfaces: ['plugin'],
                    dangerLevel: 'safe',
                    execution: { target: 'daemon' },
                    resultSchema: { type: 'object' },
                }],
            },
        }));
        if (!contributorManifest) throw new Error('Expected targeted contributor fixture to normalize');
        const [contributorAction] = buildPluginContributionRegistry({
            loadedPlugins: [{
                pluginId: contributor,
                pluginRootPath: '/plugins/contributor',
                manifestPath: '/plugins/contributor/.happier-plugin/plugin.json',
                daemonEntryPath: '/plugins/contributor/daemon.mjs',
                devDaemonEntryPath: null,
                sourceSpec: {
                    kind: 'path',
                    locator: '/plugins/contributor',
                    trustPolicy: 'local_trusted',
                    installPolicy: 'link',
                },
                manifest: contributorManifest,
            }],
        }).actions;
        if (!contributorAction) throw new Error('Expected targeted contributor Action fixture to project');
        const registry = createResolvedContributionRegistry({
            actions: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: contributor,
                manifestPath: '/plugins/contributor/.happier-plugin/plugin.json',
                definition: contributorAction.definition,
            }],
            uiRenderersV2: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: contributor,
                identity: createPluginContributionIdentity({ pluginId: contributor, localId: 'provider-detail' }),
                manifestPath: '/plugins/contributor/.happier-plugin/plugin.json',
                definition: {
                    id: 'provider-detail',
                    kind: 'declarative',
                    root: { kind: 'text', text: 'Provider detail' },
                },
            }],
            pluginContributionPoints: [
                {
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId: targetA,
                    identity: createPluginContributionIdentity({ pluginId: targetA, localId: targetAPoint.id }),
                    manifestPath: '/plugins/target-a/.happier-plugin/plugin.json',
                    definition: targetAPoint,
                },
                {
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId: targetB,
                    identity: createPluginContributionIdentity({ pluginId: targetB, localId: targetBPoint.id }),
                    manifestPath: '/plugins/target-b/.happier-plugin/plugin.json',
                    definition: targetBPoint,
                },
            ],
            targetedPluginContributions: [{
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: contributor,
                identity: createPluginContributionIdentity({ pluginId: contributor, localId: contribution.id }),
                manifestPath: '/plugins/contributor/.happier-plugin/plugin.json',
                definition: contribution,
            }, {
                provenance: 'external',
                source: { kind: 'path' },
                pluginId: contributor,
                identity: createPluginContributionIdentity({
                    pluginId: contributor,
                    localId: contributionWithoutSurfaces.id,
                }),
                manifestPath: '/plugins/contributor/.happier-plugin/plugin.json',
                definition: contributionWithoutSurfaces,
            }],
            immutableGenerationIdsByPluginId: {
                [targetA]: 'target-a-generation',
                [targetB]: 'target-b-generation',
                [contributor]: 'contributor-generation',
            },
            occurrenceIdsByPluginId: {
                [targetA]: targetAOccurrenceId,
                [targetB]: targetBOccurrenceId,
                [contributor]: contributorOccurrenceId,
            },
            materializationIdsByPluginId: {
                [contributor]: 'contributor-materialization',
            },
            activationTargets: [],
        });
        const activateContributionsOnDemand = vi.fn(async () => []);
        let currentRuntime: ResolvedExecutablePluginRuntimeRegistry | null = null;
        const runtime = createRuntimeRegistry(registry, {
            activateContributionsOnDemand,
            readAdmittedTargetedContributions: registry.readAdmittedTargetedContributions,
            readPluginOccurrenceId: (pluginId) => registry.occurrenceIdsByPluginId?.[pluginId] ?? null,
            readPluginSourceCustody: (pluginId) => {
                if (pluginId === targetA) return targetASourceCustody;
                if (pluginId === targetB) return targetBSourceCustody;
                if (pluginId === contributor) return contributorSourceCustody;
                return null;
            },
            generation: 19,
            getPluginUiResourceCapability: () => Object.freeze({ readable: true, dynamic: true }),
        });
        currentRuntime = runtime;
        let currentGeneration = 19;
        const { handlers, registrar } = createRegistrar();
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveGeneration: async () => currentGeneration,
            resolveRuntimeRegistry: async () => currentRuntime!,
            resolvePluginProjectionExecutionOriginContext: async () => ({
                serverIdentityId: 'srv_targeted',
                machineId: 'm1',
            }),
        });
        const handler = handlers.get(RPC_METHODS.DAEMON_PLUGIN_UI_TARGETED_CONTRIBUTIONS_READ);
        if (!handler) throw new Error('targeted_contributions_read_handler_missing');

        // The read names the plugin only; the daemon answers with its current
        // occurrence. It never carries the machine-wide projection.
        const targetAResponse = DaemonPluginUiTargetedContributionsReadResponseSchema.parse(await handler({ machineId: 'm1', pluginId: targetA }));
        if (targetAResponse.status !== 'current') throw new Error('Expected current target contributions');
        expect(targetAResponse).not.toHaveProperty('projection');
        expect(Object.keys(targetAResponse).sort()).toEqual(['resourceDeclarationsByPluginId', 'status', 'targetedContributions', 'targetedSurfaceMounts']);
        expect(targetAResponse).toMatchObject({
            status: 'current',
            targetedContributions: {
                target: {
                    pluginId: targetA,
                    occurrenceId: targetAOccurrenceId,
                    sourceCustody: targetASourceCustody,
                },
                points: [{
                    pointId: 'providers',
                    protocols: [
                        {
                            protocol: providerProtocol,
                            contributions: [{
                                contributor: {
                                    pluginId: contributor,
                                    contributionId: 'provider-a',
                                    occurrenceId: contributorOccurrenceId,
                                    sourceCustody: contributorSourceCustody,
                                },
                                descriptor: { name: 'Provider A' },
                                operations: [{
                                    point: { pointId: 'providers', protocol: providerProtocol },
                                    contributor: {
                                        pluginId: contributor,
                                        contributionId: 'provider-a',
                                        occurrenceId: contributorOccurrenceId,
                                        sourceCustody: contributorSourceCustody,
                                    },
                                    role: 'setup',
                                    action: { pluginId: contributor, localId: 'setup' },
                                }],
                                surfaces: [{
                                    point: { pointId: 'providers', protocol: providerProtocol },
                                    contributor: {
                                        pluginId: contributor,
                                        contributionId: 'provider-a',
                                        occurrenceId: contributorOccurrenceId,
                                        sourceCustody: contributorSourceCustody,
                                    },
                                    role: 'detail',
                                    presentation: 'content',
                                }],
                            }],
                        },
                        {
                            protocol: providerProtocolV2,
                            contributions: [{
                                contributor: {
                                    pluginId: contributor,
                                    contributionId: 'provider-v2',
                                    occurrenceId: contributorOccurrenceId,
                                    sourceCustody: contributorSourceCustody,
                                },
                                operations: [{
                                    point: { pointId: 'providers', protocol: providerProtocolV2 },
                                    contributor: {
                                        pluginId: contributor,
                                        contributionId: 'provider-v2',
                                        occurrenceId: contributorOccurrenceId,
                                        sourceCustody: contributorSourceCustody,
                                    },
                                    role: 'setup',
                                    action: { pluginId: contributor, localId: 'setup' },
                                }],
                                surfaces: [],
                            }],
                        },
                    ],
                }],
            },
        });
        const projectedDetail = targetAResponse.targetedContributions
            ?.points[0]?.protocols[0]?.contributions[0]?.surfaces?.[0];
        expect(projectedDetail).not.toHaveProperty('inputSchema');
        expect(projectedDetail).not.toHaveProperty('rendererChain');
        expect(projectedDetail).not.toHaveProperty('materializationId');
        expect(targetAResponse).toMatchObject({
            targetedSurfaceMounts: [{
                kind: 'targetedSurface',
                target: {
                    pluginId: targetA,
                    occurrenceId: targetAOccurrenceId,
                    sourceCustody: targetASourceCustody,
                },
                point: { pointId: 'providers', protocol: providerProtocol },
                contributor: {
                    pluginId: contributor,
                    contributionId: 'provider-a',
                    occurrenceId: contributorOccurrenceId,
                    sourceCustody: contributorSourceCustody,
                },
                role: 'detail',
                presentation: 'content',
                inputSchema: { type: 'object' },
                rendererChain: [{ pluginId: contributor, localId: 'provider-detail' }],
                selectedRenderer: {
                    identity: { pluginId: contributor, localId: 'provider-detail' },
                    renderer: {
                        kind: 'declarative',
                        contributionId: 'provider-detail',
                        model: expect.objectContaining({ visible: true }),
                    },
                    availability: { state: 'available', reason: 'available', diagnostics: [] },
                },
                executionOrigin: {
                    serverIdentityId: 'srv_targeted',
                    materializationRef: {
                        machineId: 'm1',
                        materializationId: 'contributor-materialization',
                        pluginId: contributor,
                    },
                },
                resourceCapability: { readable: true, dynamic: true },
                contributorTargetedContributions: {
                    target: {
                        pluginId: contributor,
                        occurrenceId: contributorOccurrenceId,
                        sourceCustody: contributorSourceCustody,
                    },
                    points: [],
                },
            }],
        });
        expect(targetAResponse.targetedSurfaceMounts?.[0]).not.toHaveProperty('descriptor');
        expect(targetAResponse.targetedSurfaceMounts?.[0]).not.toHaveProperty('operations');

        const targetBResponse = await handler({ machineId: 'm1', pluginId: targetB });
        expect(targetBResponse).toMatchObject({
            targetedContributions: {
                target: {
                    pluginId: targetB,
                    occurrenceId: targetBOccurrenceId,
                    sourceCustody: targetBSourceCustody,
                },
                points: [{
                    pointId: 'tools',
                    protocols: [{ protocol: providerProtocol, contributions: [] }],
                }],
            },
        });

        const targetAAgain = await handler({ machineId: 'm1', pluginId: targetA });
        expect(targetAAgain).toMatchObject({
            targetedContributions: {
                target: {
                    pluginId: targetA,
                    occurrenceId: targetAOccurrenceId,
                    sourceCustody: targetASourceCustody,
                },
            },
        });
        expect(activateContributionsOnDemand).not.toHaveBeenCalled();

        // A reload of the target publishes a new occurrence. A read is not
        // fenced: it answers with the current snapshot and its new tag, so the
        // client remounts instead of failing on a stale occurrence.
        const reloadedOccurrenceId = createPluginRuntimeOccurrenceId('target-a-reloaded');
        const reloadedOccurrences = {
            ...registry.occurrenceIdsByPluginId,
            [targetA]: reloadedOccurrenceId,
        };
        currentRuntime = createRuntimeRegistry({ ...registry, occurrenceIdsByPluginId: reloadedOccurrences }, {
            activateContributionsOnDemand,
            readAdmittedTargetedContributions: (input) => {
                const snapshot = registry.readAdmittedTargetedContributions?.(input);
                return snapshot && input.targetPluginId === targetA
                    ? { ...snapshot, target: { ...snapshot.target, occurrenceId: reloadedOccurrenceId } }
                    : snapshot ?? null;
            },
            readPluginOccurrenceId: (pluginId) => (
                (reloadedOccurrences as Readonly<Record<string, PluginRuntimeOccurrenceId>>)[pluginId] ?? null
            ),
            readPluginSourceCustody: (pluginId) => {
                if (pluginId === targetA) return targetASourceCustody;
                if (pluginId === targetB) return targetBSourceCustody;
                if (pluginId === contributor) return contributorSourceCustody;
                return null;
            },
            generation: 20,
            getPluginUiResourceCapability: () => Object.freeze({ readable: true, dynamic: true }),
        });
        currentGeneration = 20;
        const afterReload = await handler({ machineId: 'm1', pluginId: targetA });
        expect(afterReload).toMatchObject({
            status: 'current',
            targetedContributions: { target: { pluginId: targetA, occurrenceId: reloadedOccurrenceId } },
        });

        // A plugin with no current occurrence is a typed answer, not a throw.
        expect(await handler({ machineId: 'm1', pluginId: 'acme.absent' })).toEqual({
            status: 'unavailable',
            code: 'plugin_targeted_contributions_target_unavailable',
        });
    });

    it('exposes explicit cache invalidation for plugin reload', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection') as typeof import('./daemonContributionRegistryProjection') & {
            invalidateDaemonContributionRegistryProjectionCache?: () => void;
        };
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        const inputs: ResolvedContributionInputs = {
            agents: [],
        };
        let suffix = 'one';
        const { handlers, registrar } = createRegistrar();

        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(
                createResolvedContributionRegistry({
                    ...inputs,
                    agents: [
                        {
                            id: `plugin-provider-${suffix}`,
                            identity: {
                                pluginId: 'plugin.fixture',
                                localId: `plugin-provider-${suffix}`,
                            },
                            provenance: 'external',
                            source: { kind: 'path' },
                            pluginId: 'plugin.fixture',
                            definition: {
                                kindVersion: 1,
                                id: `plugin-provider-${suffix}`,
                                ownedBackendIds: [],
                            },
                        },
                    ],
                }),
            ),
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        expect(handler).toBeDefined();

        const first = await handler!({ machineId: 'm1' });
        suffix = 'two';
        const stale = await handler!({ machineId: 'm1' });
        expect(stale).toBe(first);

        expect(projectionModule.invalidateDaemonContributionRegistryProjectionCache).toEqual(expect.any(Function));
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();

        const refreshed = await handler!({ machineId: 'm1' });
        expect(refreshed).not.toBe(first);
        expect(refreshed).toEqual(expect.objectContaining({
            projection: expect.objectContaining({
                agentsById: expect.objectContaining({
                    'plugin-provider-two': expect.objectContaining({
                        id: 'plugin-provider-two',
                    }),
                }),
            }),
        }));
    });

    it('keeps a built projection for its generation without a timer and builds nothing on a hit', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache();

        const registry = createResolvedContributionRegistry({
            agents: [],
            actions: [],
            resources: [],
            activationTargets: [],
            occurrenceIdsByPluginId: { 'plugin.fixture': createPluginRuntimeOccurrenceId('plugin.fixture') },
            uiRenderersV2: [{
                pluginId: 'plugin.fixture',
                identity: { pluginId: 'plugin.fixture', localId: 'dashboard' },
                manifestPath: '/plugins/fixture/plugin.json',
                definition: {
                    id: 'dashboard',
                    kind: 'declarative',
                    root: { kind: 'state', state: 'empty', title: 'Nothing yet' },
                },
            }],
        } as unknown as ResolvedContributionInputs);
        let generation = 13;
        const readPluginOccurrenceId = vi.fn((pluginId: string) => (
            registry.occurrenceIdsByPluginId?.[pluginId] ?? null
        ));
        const runtimes = new Map<number, ResolvedExecutablePluginRuntimeRegistry>();
        const runtimeFor = (current: number) => {
            let runtime = runtimes.get(current);
            if (!runtime) {
                runtime = createRuntimeRegistry(registry, { generation: current, readPluginOccurrenceId });
                runtimes.set(current, runtime);
            }
            return runtime;
        };
        let nowMs = 1_000;
        const resolveInstalledPackages = vi.fn(async () => []);
        const dateNow = vi.spyOn(Date, 'now').mockImplementation(() => nowMs);

        try {
            const { handlers, registrar } = createRegistrar();
            projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
                resolveRuntimeRegistry: async () => runtimeFor(generation),
                resolveGeneration: async () => generation,
                resolveInstalledPackages,
            });
            const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
            expect(handler).toBeDefined();

            const request = () => ({
                machineId: 'machine-generation-cache',
                locale: 'en',
                hostedWebFrameCapability: { platform: 'web', adapter: 'domIframe' },
            });
            const first = await handler!(request());
            const modelReadsAfterBuild = readPluginOccurrenceId.mock.calls.length;
            expect(modelReadsAfterBuild).toBeGreaterThan(0);
            nowMs += 3_600_000;
            const later = await handler!(request());

            // Same generation and client: the same body, with no catalog read
            // and no declarative-model rebuild however much time has passed.
            expect(later).toBe(first);
            expect(resolveInstalledPackages).toHaveBeenCalledOnce();
            expect(readPluginOccurrenceId.mock.calls.length).toBe(modelReadsAfterBuild);

            generation = 14;
            const next = await handler!(request());
            expect(next).not.toBe(first);
            expect(resolveInstalledPackages).toHaveBeenCalledTimes(2);
        } finally {
            dateNow.mockRestore();
            projectionModule.invalidateDaemonContributionRegistryProjectionCache();
        }
    });

    // Translation bundles are the largest part of this response and now depend on the
    // caller's locale, so the TTL cache must not answer one client with another client's
    // language. This is the failure the narrowing could plausibly introduce.
    it('answers each locale with its own translation bundles rather than a cached other-locale body', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();

        const registry = createResolvedContributionRegistry({
            agents: [],
            occurrenceIdsByPluginId: {
                'plugin.fixture': createPluginRuntimeOccurrenceId('plugin.fixture'),
            },
            uiTranslationsV2: (['en', 'fr', 'ja'] as const).map((locale) => ({
                pluginId: 'plugin.fixture',
                localeIdentity: { pluginId: 'plugin.fixture', locale },
                manifestPath: `/plugins/fixture/${locale}.plugin.json`,
                definition: { locale, messages: { title: `title-${locale}` } },
            })),
        } as unknown as ResolvedContributionInputs);

        const { handlers, registrar } = createRegistrar();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => createRuntimeRegistry(registry),
            resolveGeneration: async () => 3,
            resolveInstalledPackages: async () => [],
        });
        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);

        const readBundles = (response: unknown) => (
            (response as {
                projection: {
                    familiesById: {
                        pluginUi?: { entriesById: Record<string, { bundles?: Record<string, unknown> }> };
                    };
                };
            }).projection.familiesById.pluginUi?.entriesById['translations:plugin.fixture']?.bundles
        );

        const french = await handler!({ machineId: 'm-locale', locale: 'fr' });
        const japanese = await handler!({ machineId: 'm-locale', locale: 'ja' });

        expect(Object.keys(readBundles(french) ?? {})).toEqual(['en', 'fr']);
        expect(Object.keys(readBundles(japanese) ?? {})).toEqual(['en', 'ja']);
    });

    // A TTL cache only helps callers that arrive after a computation finished. The regime that
    // needs help is the opposite one: callers arriving *while* a projection is being computed,
    // which is what turned this RPC into 137,870 ms of concurrent work at 100 % CPU. Hold the
    // registry boundary open so every caller is inside the cold window, then assert that the
    // expensive work ran once.
    it('runs one projection for concurrent describe callers inside a single cold window', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();

        const registry = createResolvedContributionRegistry({
            agents: [],
            actions: [],
            resources: [],
            activationTargets: [],
        });
        let releaseRuntimeRegistry: () => void = () => {};
        const runtimeRegistryGate = new Promise<void>((resolve) => {
            releaseRuntimeRegistry = resolve;
        });
        const runtime = createRuntimeRegistry(registry);
        const resolveInstalledPackages = vi.fn(async () => {
            await runtimeRegistryGate;
            return [];
        });

        const { handlers, registrar } = createRegistrar();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtime,
            resolveGeneration: async () => 11,
            resolveInstalledPackages,
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        const concurrent = [
            handler!({ machineId: 'machine-coalescing' }),
            handler!({ machineId: 'machine-coalescing' }),
            handler!({ machineId: 'machine-coalescing' }),
            handler!({ machineId: 'machine-coalescing' }),
        ];
        // Drain microtasks so every caller is past dispatch and inside the projection before
        // any of them is allowed to finish it.
        await new Promise((resolve) => setImmediate(resolve));
        releaseRuntimeRegistry();
        const responses = await Promise.all(concurrent);

        expect(resolveInstalledPackages).toHaveBeenCalledOnce();
        for (const response of responses) {
            expect(response).toBe(responses[0]);
        }
    });

    it('starts a fresh projection for a caller that arrives after the coalesced window settled', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();

        const registry = createResolvedContributionRegistry({
            agents: [],
            actions: [],
            resources: [],
            activationTargets: [],
        });
        let runtimeRegistryResolutions = 0;

        const { handlers, registrar } = createRegistrar();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => {
                runtimeRegistryResolutions += 1;
                return createRuntimeRegistry(registry);
            },
            resolveGeneration: async () => 12,
            resolveInstalledPackages: async () => [],
        });

        const handler = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE);
        await handler!({ machineId: 'machine-coalescing-sequential' });
        // Coalescing must not become a second cache: once the shared computation settles,
        // the in-flight entry is gone and only the generation cache may answer.
        projectionModule.invalidateDaemonContributionRegistryProjectionCache?.();
        await handler!({ machineId: 'machine-coalescing-sequential' });

        expect(runtimeRegistryResolutions).toBe(2);
    });

    it('reuses cached full and workflowMaterialization projections when a non-composerReferences plugin activates cleanly, while rebuilding on failure, recovery, and composerReferences activation', async () => {
        const projectionModule = await import('./daemonContributionRegistryProjection');
        projectionModule.invalidateDaemonContributionRegistryProjectionCache();

        const workflowPluginId = 'acme.workflow-lazy';
        const composerPluginId = 'acme.composer-lazy';
        const workflowAction = {
            ...createStructuredActionFixture({ id: 'run-panel', placementBindings: ['composer.primary'] }),
            pluginId: workflowPluginId,
        };
        const workflowManifest = normalizePluginManifestV2(createPluginManifestV2Fixture({ id: workflowPluginId, version: '1.0.0' }));
        const composerManifest = normalizePluginManifestV2(createPluginManifestV2Fixture({ id: composerPluginId, version: '1.0.0' }));
        const registry = createResolvedContributionRegistry({
            agents: [],
            actions: [workflowAction],
            resources: [],
            occurrenceIdsByPluginId: {
                [workflowPluginId]: createPluginRuntimeOccurrenceId(workflowPluginId),
                [composerPluginId]: createPluginRuntimeOccurrenceId(composerPluginId),
            },
            activationTargets: [
                {
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId: workflowPluginId,
                    manifestPath: '/tmp/acme-wf/.happier-plugin/plugin.json',
                    daemonEntryPath: '/tmp/acme-wf/daemon.mjs',
                    sourceSpec: { kind: 'path', locator: '/tmp/acme-wf', trustPolicy: 'local_trusted', installPolicy: 'link' },
                    activationEvents: ['startup'],
                    manifest: workflowManifest,
                },
                {
                    provenance: 'external',
                    source: { kind: 'path' },
                    pluginId: composerPluginId,
                    manifestPath: '/tmp/acme-comp/.happier-plugin/plugin.json',
                    daemonEntryPath: '/tmp/acme-comp/daemon.mjs',
                    sourceSpec: { kind: 'path', locator: '/tmp/acme-comp', trustPolicy: 'local_trusted', installPolicy: 'link' },
                    activationEvents: ['startup'],
                    manifest: composerManifest,
                },
            ],
            introspectionContributions: [
                {
                    pluginId: workflowPluginId,
                    pluginVersion: '1.0.0',
                    source: 'localPath',
                    family: 'actions',
                    identity: { kind: 'localId', localId: 'run-panel' },
                    registration: 'required',
                    consumer: 'action-dispatch',
                    platforms: ['cli'],
                },
                {
                    pluginId: composerPluginId,
                    pluginVersion: '1.0.0',
                    source: 'localPath',
                    family: 'composerReferences',
                    identity: { kind: 'localId', localId: 'issues' },
                    registration: 'required',
                    consumer: 'composer-reference-host',
                    platforms: ['cli'],
                },
            ],
        });

        const targetActivationFacts: NonNullable<ResolvedExecutablePluginRuntimeRegistry['targetActivationFacts']> = [];
        const runtimeRegistry = createRuntimeRegistry(registry, { generation: 21, targetActivationFacts });
        const resolveInstalledPackages = vi.fn(async () => []);
        const { handlers, registrar } = createRegistrar();
        projectionModule.registerDaemonContributionRegistryProjectionHandler(registrar as never, {
            resolveRuntimeRegistry: async () => runtimeRegistry,
            resolveGeneration: async () => 21,
            resolveInstalledPackages,
        });
        const describe = handlers.get(RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE)!;

        // 1. Cold full + workflowMaterialization reads.
        const fullInitial = await describe({ machineId: 'machine-lazy-act' }) as {
            projection: {
                actionsById: Record<string, { available: boolean }>;
                diagnostics: unknown[];
                contributionIntrospection?: {
                    contributions: Array<{
                        contribution: { qualifiedId: string };
                        registration: { state: string };
                        activation: { state: string };
                    }>;
                };
            };
        };
        const wfInitial = await describe({ machineId: 'machine-lazy-act', selection: 'workflowMaterialization' });
        expect(resolveInstalledPackages).toHaveBeenCalledTimes(1);
        expect(fullInitial.projection.actionsById[`${workflowPluginId}/run-panel`]?.available).toBe(true);

        // 2. Clean lazy activation of workflow plugin (no composerReferences): must hit cache for both full and workflowMaterialization.
        (targetActivationFacts as unknown[]).push({
            pluginId: workflowPluginId, pluginVersion: '1.0.0', source: 'localPath',
            occurrenceId: 'occ-wf-1', host: 'daemon', platform: 'linux', occurredAtMs: 100,
            status: 'active', required: [{ family: 'actions', localId: 'run-panel' }],
            bound: [{ family: 'actions', localId: 'run-panel' }], diagnostics: [],
        });
        const fullAfterCleanWorkflowActivation = await describe({ machineId: 'machine-lazy-act' });
        const wfAfterCleanWorkflowActivation = await describe({ machineId: 'machine-lazy-act', selection: 'workflowMaterialization' });
        expect(resolveInstalledPackages).toHaveBeenCalledTimes(1);
        expect(fullAfterCleanWorkflowActivation).toBe(fullInitial);
        expect(wfAfterCleanWorkflowActivation).toBe(wfInitial);

        // 3. Failure transition (unavailable): must invalidate cache and mark action unavailable + emit diagnostic.
        (targetActivationFacts as unknown[])[0] = {
            pluginId: workflowPluginId, pluginVersion: '1.0.0', source: 'localPath',
            occurrenceId: 'occ-wf-1', host: 'daemon', platform: 'linux', occurredAtMs: 200,
            status: 'unavailable', required: [{ family: 'actions', localId: 'run-panel' }],
            bound: [], diagnostics: [{ code: 'plugin_load_failed', message: 'boom' }],
        };
        const fullAfterFailure = await describe({ machineId: 'machine-lazy-act' }) as typeof fullInitial;
        const wfAfterFailure = await describe({ machineId: 'machine-lazy-act', selection: 'workflowMaterialization' }) as typeof fullInitial;
        expect(resolveInstalledPackages).toHaveBeenCalledTimes(2);
        expect(fullAfterFailure.projection.actionsById[`${workflowPluginId}/run-panel`]?.available).toBe(false);
        expect(wfAfterFailure.projection.actionsById[`${workflowPluginId}/run-panel`]?.available).toBe(false);
        expect(fullAfterFailure.projection.diagnostics.length).toBeGreaterThan(0);

        // 4. Recovery transition back to clean active: must invalidate cache and restore available: true.
        (targetActivationFacts as unknown[])[0] = {
            pluginId: workflowPluginId, pluginVersion: '1.0.0', source: 'localPath',
            occurrenceId: 'occ-wf-1', host: 'daemon', platform: 'linux', occurredAtMs: 300,
            status: 'active', required: [{ family: 'actions', localId: 'run-panel' }],
            bound: [{ family: 'actions', localId: 'run-panel' }], diagnostics: [],
        };
        const fullAfterRecovery = await describe({ machineId: 'machine-lazy-act' }) as typeof fullInitial;
        const wfAfterRecovery = await describe({ machineId: 'machine-lazy-act', selection: 'workflowMaterialization' }) as typeof fullInitial;
        expect(resolveInstalledPackages).toHaveBeenCalledTimes(3);
        expect(fullAfterRecovery.projection.actionsById[`${workflowPluginId}/run-panel`]?.available).toBe(true);
        expect(wfAfterRecovery.projection.actionsById[`${workflowPluginId}/run-panel`]?.available).toBe(true);
        expect(fullAfterRecovery.projection.diagnostics).toEqual([]);

        // 5. Clean activation of a composerReferences plugin: must invalidate full projection (updates contributionIntrospection), while workflowMaterialization still hits cache.
        (targetActivationFacts as unknown[]).push({
            pluginId: composerPluginId, pluginVersion: '1.0.0', source: 'localPath',
            occurrenceId: 'occ-comp-1', host: 'daemon', platform: 'linux', occurredAtMs: 400,
            status: 'active', required: [{ family: 'composerReferences', localId: 'issues' }],
            bound: [{ family: 'composerReferences', localId: 'issues' }], diagnostics: [],
        });
        const fullAfterComposerActivation = await describe({ machineId: 'machine-lazy-act' }) as typeof fullInitial;
        const wfAfterComposerActivation = await describe({ machineId: 'machine-lazy-act', selection: 'workflowMaterialization' });
        expect(resolveInstalledPackages).toHaveBeenCalledTimes(4);
        expect(fullAfterComposerActivation.projection.contributionIntrospection?.contributions).toEqual(expect.arrayContaining([
            expect.objectContaining({
                contribution: expect.objectContaining({ qualifiedId: `${composerPluginId}/composerReferences/issues` }),
                registration: expect.objectContaining({ state: 'bound' }),
                activation: expect.objectContaining({ state: 'active' }),
            }),
        ]));
        expect(wfAfterComposerActivation).toBe(wfAfterRecovery);
    });
});
