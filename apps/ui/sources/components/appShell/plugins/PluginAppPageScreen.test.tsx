import type { PluginUiPresentationHost } from '@happier-dev/plugin-ui/advanced';
import { captureActiveServerAccountScopeLifetime, retireActiveServerAccountScopeLifetime, type ActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import * as React from 'react';
import { StyleSheet } from 'react-native';
import { buildTriageEntryRouteSegmentV1 } from '@happier-dev/triage-protocol/v1';
import { HAPPIER_PAGE_METRICS } from '@happier-dev/plugin-ui/presentation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RenderContext } from '@happier-dev/plugin-sdk/ui';
import {
    PluginProjectionV2Schema,
    DaemonContributionRegistryProjectionDescribeRequestSchema,
    DaemonPluginUiTargetedContributionsReadRequestSchema,
} from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { PluginMachineExecutionOriginV1Schema } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import {
    normalizePluginUiDestinationBindingV1,
    type PluginUiLaunchInputV1,
} from '@happier-dev/protocol/plugins/ui';

import { createDeferred, createMachineFixture, renderScreen, standardCleanup, withPopoverWebGlobals } from '@/dev/testkit';
import { installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { storage } from '@/sync/domains/state/storageStore';
import { getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { clearPluginAccountAvailabilityProjection, replacePluginAccountAvailabilityProjection } from '@/sync/domains/plugins/availability/projection';
import { AppPaneProvider } from '@/components/appShell/panes/AppPaneProvider';
import { DestinationInstanceHost } from '@/components/appShell/workspace/DestinationInstanceHost';
import type {
    StackScreenOptions,
    StackScreenOptionsInput,
} from '@/dev/testkit/runtime/routerRuntime';
import type { CompactAppDestination } from '@/components/appShell/destinations/compactAppDestinationCatalog';
import {
    PluginSurfaceDestinationNavigationBindingProvider,
    usePluginSurfaceDestinationNavigationBindingForScope,
    useRegisterPluginSurfaceDestinationNavigationOwner,
} from '@/components/plugins/surfaces/pluginSurfaceDestinationNavigation';
import { usePluginSettingsPageDestinationHandler } from '@/components/settings/plugins/pluginSettingsPageNavigation';
import {
    EMPTY_PLUGIN_UI_PROJECTION,
    normalizePluginUiProjection,
    type PluginUiProjectionModel,
} from '@/sync/domains/plugins/ui/projection';
import {
    unionPluginUiProjections,
} from '@/sync/domains/plugins/ui/projectionUnion';
import { selectPluginDestinationSurfacePlacements } from '@/sync/domains/plugins/ui/surfacePlacementSelectors';
import type { AppShellClientExecutableActivationState } from './AppShellPluginUiProjection';

import {
    resolvePluginPages,
    selectPluginPagePlacements,
} from '@/components/plugins/pages/pluginPages';
import { usePluginPageDestinationHandler } from '@/components/plugins/pages/pluginPageNavigation';
import { machineAdministrationTargetPreferencesFixture, readMachineAdministrationTargetPreferencesFixture } from '@/dev/testkit/fixtures/machineAdministrationFixture';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const {
    reactNativeSurfaceProps,
    reactNativeSurfaceInstanceRefs,
    routerPushes,
    routerReplacements,
    routerBack,
    routerLocation,
    stackOptions,
} = vi.hoisted(() => ({
    reactNativeSurfaceProps: [] as unknown[],
    reactNativeSurfaceInstanceRefs: [] as unknown[],
    routerPushes: [] as unknown[],
    routerReplacements: [] as unknown[],
    routerBack: vi.fn(),
    stackOptions: [] as StackScreenOptions[],
    // The host route the screen is currently mounted at. Real, because the
    // duplicate-entry guard compares the generated route against it.
    routerLocation: { pathname: '/' },
}));

const targetedContributionsReadMock = vi.hoisted(() => vi.fn<(machineId: string,
    options: Readonly<{ pluginId: string; serverId?: string | null }>) => Promise<unknown>>());
const preparationRpc = vi.hoisted(() => ({ answer: null as null | ((method: string, payload: unknown, machineId: string) => Promise<unknown>) }));
// The daemon answers a target read with its current occurrence: the one the
// most recently built fixture projection names.
const fixtureDaemonGeneration = vi.hoisted(() => ({ value: 9 }));
const contributionProjectionDescribeMock = vi.hoisted(() => vi.fn<(machineId: string,
    options: Readonly<Record<string, unknown>>) => Promise<unknown>>());

const compactDestinationState = vi.hoisted(() => ({
    destinations: [{
        kind: 'plugin',
        container: 'appPage',
        id: 'plugin:acme.notes:notes',
        destination: { pluginId: 'acme.notes', localId: 'notes' },
        title: 'Notes',
        icon: 'note',
        placement: { kind: 'rail', region: 'plugins' },
        activation: 'navigate',
        order: 10,
        routePath: '/plugins/acme.notes/notes',
        availability: 'available',
    }] as const satisfies readonly CompactAppDestination[],
}));

/**
 * The device's own Back, and the platform it is dispatched on.
 *
 * Registration ORDER is the fact under test — React Native dispatches
 * `hardwareBackPress` in reverse registration order — so this keeps the real
 * list rather than a single handler slot.
 */
const nativeBack = vi.hoisted(() => {
    type HardwareBackHandler = () => boolean | null | undefined;
    let handlers: HardwareBackHandler[] = [];
    return {
        platformOS: 'web' as 'web' | 'android',
        addEventListener: (eventName: string, handler: HardwareBackHandler) => {
            if (eventName !== 'hardwareBackPress') {
                throw new Error(`Unexpected native BackHandler event: ${eventName}`);
            }
            handlers = [...handlers, handler];
            return {
                remove: () => { handlers = handlers.filter((candidate) => candidate !== handler); },
            };
        },
        /** `false` means every listener yielded and the host would navigate. */
        press(): boolean {
            for (const handler of [...handlers].reverse()) {
                if (handler() === true) return true;
            }
            return false;
        },
        registeredCount: () => handlers.length,
        reset() {
            handlers = [];
            this.platformOS = 'web';
        },
    };
});

/**
 * React Navigation removing this screen — the ONE fact behind a browser Back
 * button, an iOS header Back and an iOS edge-swipe.
 *
 * `usePreventRemove` is re-invoked on every render, so only the newest pair
 * speaks for the mounted tree; keeping older ones would let a retired render
 * answer a removal.
 */
const routeRemoval = vi.hoisted(() => {
    type RemovalCallback = (event: Readonly<{ data: Readonly<{ action: unknown }> }>) => void;
    let current: Readonly<{ preventRemove: boolean; callback: RemovalCallback }> | null = null;
    return {
        dispatched: [] as unknown[],
        observe(preventRemove: boolean, callback: RemovalCallback) {
            current = { preventRemove, callback };
        },
        /**
         * Perform the removal React Navigation was asked for. Nothing armed, or
         * an armed participant that redispatches, means the user leaves.
         */
        remove(action: unknown) {
            if (current?.preventRemove !== true) {
                this.dispatched.push(action);
                return;
            }
            current.callback({ data: { action } });
        },
        reset() {
            current = null;
            this.dispatched.length = 0;
        },
    };
});

const pluginSurfaceAccountLifetime: { value: ActiveServerAccountScopeLifetime | null } = { value: null };
let pageConnection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | null = null;
let pageAccountEncryptionRead: Promise<Response> | null = null;
let pageProfileRead: Promise<Response> | null = null;
let pageSettingsStatus = 200;
let pageRequestPaths: string[] = [];

function deferPageAccountEncryptionRead() {
    const response = createDeferred<Response>();
    pageAccountEncryptionRead = response.promise;
    // A slow Account-mode read on a reachable Home: the fixture's socket never connects, so state the endpoint
    // verdict the page reads. A connecting Home holds the page behind the shell's own notice instead.
    storage.setState({ endpointStatus: 'online', endpointReason: null });
    return () => {
        pageAccountEncryptionRead = null;
        response.resolve(Response.json(createPlainAccountEncryptionCurrentnessFixture({ version: 1, updatedAt: 1 })));
    };
}
vi.mock('socket.io-client', async (importOriginal) => (
    await import('@/dev/testkit/harness/serverAccountConnectionHarness')
).createSocketIoClientBoundary(importOriginal));
installDisconnectedServerSocketBoundary();

// Only external RPC replies are replaced. Parsing, cached target admission,
// currentness and exact-origin selection use their actual internal owners.
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', async () => {
    const { createServerScopedMachineRpcBoundaryMock } = await import('@/dev/testkit/mocks/serverScopedRpc');
    return createServerScopedMachineRpcBoundaryMock(async params => {
        if (params.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) {
            const payload = DaemonContributionRegistryProjectionDescribeRequestSchema.parse(params.payload);
            return contributionProjectionDescribeMock(params.machineId, { ...payload, serverId: params.serverId });
        }
        if (params.method === RPC_METHODS.DAEMON_PLUGIN_UI_TARGETED_CONTRIBUTIONS_READ) {
            const payload = DaemonPluginUiTargetedContributionsReadRequestSchema.parse(params.payload);
            return targetedContributionsReadMock(params.machineId, { ...payload, serverId: params.serverId });
        }
        if (preparationRpc.answer) return preparationRpc.answer(params.method, params.payload, params.machineId);
        throw new Error(`Unexpected AppPage fixture RPC: ${params.method}`);
    });
});

async function restorePageAccount(serverId = 'server-1') {
    await pageConnection?.dispose();
    pageConnection = await restoreServerAccountForTest({ serverUrl: `https://${serverId}`,
        serverIdentityId: serverId === 'server-1' ? 'srv_account_one' : 'srv_account_two', accountId: 'account-1',
        request: async url => {
            const path = new URL(String(url)).pathname;
            pageRequestPaths.push(path);
            if (path === '/health') return Response.json({ status: 'ok' });
            if (path === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 1 });
            // The page reads its Account mode through currentness; a deferred read holds disclosure.
            if (path === '/v1/account/encryption/currentness') return pageAccountEncryptionRead
                ?? Response.json(createPlainAccountEncryptionCurrentnessFixture({ version: 1, updatedAt: 1 }));
            if (path === '/v1/account/profile' && pageProfileRead) return (await pageProfileRead).clone();
            if (path === '/v2/account/settings') return pageSettingsStatus === 200
                ? Response.json({ content: { t: 'plain', v: {} }, version: 1 })
                : Response.json({ error: 'forbidden' }, { status: pageSettingsStatus });
            if (path === '/v1/features' || path === '/v1/features/authenticated') {
                return Response.json(createRootLayoutFeaturesResponse({ features: {
                    plugins: { enabled: true, ui: { enabled: true,
                        hostedWeb: { enabled: true }, reactNativeBundles: { enabled: true } } },
                } }));
            }
            return Response.json({ error: 'not_found' }, { status: 404 });
        } });
    if (pageConnection.home.id !== serverId) throw new Error('AppPage fixture must route through its restored Home');
    pluginSurfaceAccountLifetime.value = captureActiveServerAccountScopeLifetime();
    if (!pluginSurfaceAccountLifetime.value) throw new Error('AppPage fixture has no applied Account lifetime');
    const machine = createMachineFixture({ id: 'machine-1', active: true, activeAt: 0, daemonStateVersion: 1 });
    storage.setState({ profileScope: pluginSurfaceAccountLifetime.value.scope,
        settingsScope: pluginSurfaceAccountLifetime.value.scope, endpointStatus: 'online', isDataReady: true,
        machines: { 'machine-1': machine }, machineListByServerId: { [serverId]: [machine] },
        machineListStatusByServerId: { [serverId]: 'idle' },
        settings: { ...storage.getState().settings, ...machineAdministrationTargetPreferencesFixture({}, pluginSurfaceAccountLifetime.value.scope)} });
    replacePluginAccountAvailabilityProjection({ scope: pluginSurfaceAccountLifetime.value.scope,
        snapshot: { availabilityCursor: 1, intentReads: [], materializations: [], snapshots: [] } });
}

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({
        View: (props: any) => React.createElement('View', props, props.children),
        // A device Back is the only Back a page can participate in, so the
        // platform has to be switchable inside one fixture rather than forked
        // into a second copy of this whole harness.
        Platform: { get OS() { return nativeBack.platformOS; } },
        BackHandler: { addEventListener: nativeBack.addEventListener },
    });
});

vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});

vi.mock('@/components/ui/lists/Item', () => ({
    Item: (props: Record<string, unknown>) => React.createElement('Item', props),
}));

vi.mock('@/components/ui/lists/ItemGroup', () => ({
    ItemGroup: (props: React.PropsWithChildren) => React.createElement('ItemGroup', props, props.children),
}));

vi.mock('@/components/ui/icons/Icon', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/components/ui/icons/Icon')>()),
    Icon: (props: Record<string, unknown>) => React.createElement('Icon', props),
}));

vi.mock('@/components/appShell/destinations/compactAppDestinationCatalog', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/components/appShell/destinations/compactAppDestinationCatalog')>()),
    useCompactAppDestinations: () => compactDestinationState.destinations,
}));

vi.mock('@/components/appShell/search/UniversalSearchRuntimeContext', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/components/appShell/search/UniversalSearchRuntimeContext')>()),
    useUniversalSearchRuntime: () => ({ open: () => {}, buildCommands: () => [] }),
}));

vi.mock('@/components/ui/text/Text', () => ({
    Text: (props: any) => React.createElement('Text', props, props.children),
    TextInput: (props: any) => React.createElement('TextInput', props),
}));

vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    const { en } = await import('@/text/translations/en');
    const defaultText = createTextModuleMock();
    const translate = (key: string, params?: Record<string, unknown>) => {
        if (key === 'pluginSurfaces.state.namedUnavailable' || key === 'pluginSurfaces.state.namedPageUnavailable') return defaultText.t(key, params);
        if (key !== 'settingsPlugins.managePlugin') return key;
        const value = (en.settingsPlugins as Readonly<Record<string, unknown>>).managePlugin;
        return typeof value === 'string' ? value : key;
    };
    return {
        ...createTextModuleMock({
            translate,
            translateLoose: translate,
            getPreferredLanguage: () => 'en',
        }),
        hasTranslation: () => false,
    };
});

vi.mock('expo-router', async () => {
    const { createExpoRouterRuntime } = await import('@/dev/testkit/runtime/routerRuntime');
    const runtime = createExpoRouterRuntime({
        pathname: () => routerLocation.pathname,
        router: {
            push: (value: unknown) => { routerPushes.push(value); },
            replace: (value: unknown) => { routerReplacements.push(value); },
            back: routerBack,
        },
        stackOptionsCapture: {
            record: (options: StackScreenOptionsInput) => {
                stackOptions.push(typeof options === 'function' ? options() : options);
            },
            reset: () => { stackOptions.length = 0; },
            getRaw: () => stackOptions.at(-1) ?? null,
            getResolved: () => stackOptions.at(-1) ?? null,
        },
    });
    return runtime.module;
});

vi.mock('expo-router/build/react-navigation/native/index', async () => {
    const { createReactNavigationNativeMock } = await import('@/dev/testkit/mocks/reactNavigation');
    return createReactNavigationNativeMock({
        navigation: { dispatch: (action: unknown) => { routeRemoval.dispatched.push(action); } },
        usePreventRemove: (preventRemove, callback) => { routeRemoval.observe(preventRemove, callback); },
    });
});

vi.mock('@/components/plugins/reactNative/PluginReactNativeSurface', async () => {
    const ReactModule = await import('react');
    const { PluginSurfaceInteractionBoundary } = await import('@/components/plugins/shared/PluginSurfaceInteractionBoundary');
    const { PluginUiSurfaceNoticeContext } = await import('@happier-dev/plugin-ui/advanced');
    return {
        PluginReactNativeSurface: (props: any) => {
            const instance = ReactModule.useRef({});
            // Compose the real route controls in this fixture's single root,
            // so its picker shares the addressed page's presentation lifetime.
            const renderHeader = stackOptions.at(-1)?.headerRight as (() => React.ReactNode) | undefined;
            reactNativeSurfaceProps.push(props);
            reactNativeSurfaceInstanceRefs.push(instance.current);
            // Keep the real host availability presentation around the external
            // plugin renderer, including the loaded-module/read-only case.
            return ReactModule.createElement(PluginSurfaceInteractionBoundary, {
                surfaceId: props.surfaceId, snapshotTitle: props.surfaceId,
                enabled: props.interactionEnabled, hasContent: true,
                children: ReactModule.createElement(ReactModule.Fragment, null, renderHeader?.(), ReactModule.createElement(PluginUiSurfaceNoticeContext.Consumer, {
                    // What the host offers a body that has nothing cached to show.
                    children: notice => ReactModule.createElement('PluginReactNativeSurfaceMock', {
                        testID: 'plugin-react-native-surface-proxy', offeredAction: notice?.action?.label,
                    }),
                })),
            });
        },
    };
});

/**
 * EU-5b gate, client half — page catalog -> host navigation -> real renderer ->
 * destination context.
 *
 * The fixture is the WIRE projection shape the daemon half produces
 * (`apps/cli/.../projection/v2.appPage.test.ts` asserts the same
 * `surfacePlacement:<pluginId>:<localId>` entry with its direct Registry
 * binding), fed through the real client normalizer. The
 * observable is the plugin author's own `RenderContext`, taken from the real
 * `PluginSurfacePlacementHost` mount — not a hand-built context.
 */

const PAGE_ARTIFACT_ENTRY = 'react-native/notes-renderer/entry.cjs.bundle';
const PAGE_ARTIFACT_BYTES = new TextEncoder().encode('module.exports.renderSurface = function renderSurface() { return null; };');
const PAGE_FILE_DIGEST = 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const PAGE_ARTIFACT_DIGEST = 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const NOTES_PLUGIN_ID = 'acme.notes';
const JOURNAL_PLUGIN_ID = 'acme.journal';
const NOTES_PAGE_PATH = `/plugins/${NOTES_PLUGIN_ID}/notes`;

function pagePopoverWebGlobals() {
    return { window: {
        addEventListener: vi.fn(), removeEventListener: vi.fn(),
        setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis),
        location: new URL(NOTES_PAGE_PATH, 'https://ui.test'),
        performance: { getEntriesByType: () => [{ type: 'reload' }] },
    } };
}

/**
 * A browser document whose address is the router's current location. On web the
 * plugin page ingress and launch scope read the document address, never a
 * pathname subscription, so a web launch test needs the document to move with
 * the route it navigates.
 */
function withRoutedWebDocument<TResult>(run: () => Promise<TResult>): Promise<TResult> {
    return withPopoverWebGlobals(run, { window: {
        addEventListener: vi.fn(), removeEventListener: vi.fn(),
        setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis),
        location: {
            origin: 'https://ui.test', search: '', hash: '',
            get pathname() { return routerLocation.pathname; },
            get href() { return `https://ui.test${routerLocation.pathname}`; },
        },
    } });
}

const pageCacheIdentity = {
    pluginId: NOTES_PLUGIN_ID,
    contributionId: 'notes-renderer',
    artifactId: 'notes-renderer',
    artifactDigest: PAGE_ARTIFACT_DIGEST,
    platform: 'web',
} as const;

function daemonProjection(input: Readonly<{
    primaryPage?: Readonly<{ pluginId: string; localId: string; label: string }>;
    machineId?: string;
    connectionResource?: boolean;
    reviewContext?: boolean;
    reviewCompanion?: boolean;
    description?: string | Readonly<{ key: string; fallback: string }>;
    headerStyle?: 'page' | 'toolbar' | 'canvas';
    availability?: Readonly<{ state: string; reason: string; diagnostics: readonly string[] }>;
    headerActions?: readonly unknown[];
    refreshAvailable?: boolean;
    secondPlugin?: boolean;
    generation?: number;
    localArtifactDigest?: `sha256:${string}`;
    /** Simulates the plugin being uninstalled while its page is selected. */
    omitPage?: boolean;
    /** The catalog row states the plugin declares no contribution points. */
    withoutContributionPoints?: boolean;
    /** Notes also declares a sibling `tasks` app page, a view the notes page can present a lens apart. */
    tasksView?: boolean;
}> = {}) {
    const primaryPluginId = input.primaryPage?.pluginId ?? NOTES_PLUGIN_ID;
    const primaryLocalId = input.primaryPage?.localId ?? 'notes';
    const generation = input.generation ?? 9;
    fixtureDaemonGeneration.value = generation;
    const sourceCustody = input.localArtifactDigest ? { kind: 'development', registeredRootId: 'plugin-app-page-fixture-root' } as const
        : { kind: 'bundled_first_party',
        packagedRuntime: { kind: 'cli_version_root', versionRootId: 'plugin-app-page-fixture-root' } } as const;
    const artifactDigest = input.localArtifactDigest ?? PAGE_ARTIFACT_DIGEST;
    const serverIdentityId = getServerProfileById(pluginSurfaceAccountLifetime.value!.scope.serverId)?.serverIdentityId;
    const packageEntry = (pluginId: string) => ({
        id: pluginId,
        displayName: pluginId === primaryPluginId ? input.primaryPage?.label ?? 'Notes' : 'Journal',
        version: '1.0.0',
        enabled: true,
        source: input.localArtifactDigest ? { kind: 'localPath', locator: '/fixture' } : { kind: 'bundled', locator: pluginId },
        // The package owner is the sole source of this target identity. It is
        // deliberately distinct from the aggregate projection generation.
        immutableGenerationId: `${pluginId}-generation-${generation}`,
        occurrenceId: `${pluginId}-generation-${generation}`,
        sourceCustody,
        executionOrigin: PluginMachineExecutionOriginV1Schema.parse({ serverIdentityId,
            sourceRef: { machineId: input.machineId ?? 'machine-1', pluginId, sourceCustody } }),
        declaresContributionPoints: input.withoutContributionPoints !== true,
        brand: { state: 'missing' },
    });
    const placementEntry = (pluginId: string, destinationId = 'notes') => {
        const binding = normalizePluginUiDestinationBindingV1({
            pluginId,
            destinationId,
            rendererId: 'notes-renderer',
            container: 'appPage',
            target: { kind: 'app', ...(input.reviewContext ? { context: 'review' } : {}) },
        });
        if (!binding) throw new Error('test fixture must use an admitted V2 page binding');
        return {
            id: `surfacePlacement:${pluginId}:${destinationId}`,
            pluginId,
            occurrenceId: `${pluginId}-generation-${generation}`,
            pluginVersion: '1.0.0',
            contributionKind: 'surfacePlacement',
            descriptorId: destinationId,
            generatedV2: true,
            binding,
            target: binding.target,
            renderer: { kind: 'reactNative', contributionId: 'notes-renderer' },
            ...(input.connectionResource ? { runtime: { resourceCapability: { readable: true, dynamic: false } } } : {}),
            display: { titleKey: destinationId, developerFallback: destinationId === 'tasks' ? 'Tasks'
                : pluginId === primaryPluginId ? input.primaryPage?.label ?? 'Notes' : 'Journal',
                ...(input.description === undefined ? {} : { description: input.description }),
                ...(input.headerStyle === undefined ? {} : { headerStyle: input.headerStyle }) },
            actions: [],
            ...(input.headerActions === undefined ? {} : { headerActions: input.headerActions }),
            availability: input.availability
                ?? { state: 'available', reason: 'available', diagnostics: [] },
        };
    };
    const bundleEntry = (pluginId: string) => ({
        id: `reactNativeBundle:${pluginId}:notes-renderer`,
        pluginId,
        occurrenceId: `${pluginId}-generation-${generation}`,
        pluginVersion: '1.0.0',
        contributionKind: 'reactNativeBundle',
        contributionId: 'notes-renderer',
        generatedV2: true,
        ...(input.localArtifactDigest ? { artifactSelectionOwner: 'daemonProjection' } : {}),
        hostApi: { minVersion: '1.0.0', methods: ['context', ...(input.reviewCompanion ? ['setPageNavigation'] : []),
            ...(input.connectionResource ? ['readResource'] : [])] },
        // This fixture exercises a daemon-backed page (its refresh Action is
        // declared below). The renderer must request that capability before
        // Administration selects an exact Machine and admits its target slice.
        requiredHostMethods: ['executeAction'],
        artifactGraph: {
            artifactId: 'notes-renderer',
            tier: 'reactNative',
            entry: PAGE_ARTIFACT_ENTRY,
            files: [{
                relativePath: PAGE_ARTIFACT_ENTRY,
                digest: PAGE_FILE_DIGEST,
                byteSize: PAGE_ARTIFACT_BYTES.byteLength,
            }],
            digest: artifactDigest,
            builtWith: { bundler: 'esbuild', version: '0.27.2' },
            executable: { exports: ['renderSurface'] },
            hostUiApiRange: '^1.0.0',
        },
        runtime: {
            decision: { state: 'load', reason: 'compatible', diagnostics: [] },
            loadPolicy: { source: 'installedArtifact' },
            cacheKey: `${pluginId}-page-cache-key`,
            cacheIdentity: { artifactDigest },
        },
    });
    const entries: Record<string, unknown> = {
        ...(input.omitPage ? {} : { [`surfacePlacement:${primaryPluginId}:${primaryLocalId}`]: placementEntry(primaryPluginId, primaryLocalId) }),
        [`reactNativeBundle:${primaryPluginId}:notes-renderer`]: bundleEntry(primaryPluginId),
        ...(input.tasksView ? { [`surfacePlacement:${NOTES_PLUGIN_ID}:tasks`]: placementEntry(NOTES_PLUGIN_ID, 'tasks') } : {}),
    };
    if (input.reviewCompanion) {
        const page = placementEntry(NOTES_PLUGIN_ID, 'notes-companion');
        const binding = normalizePluginUiDestinationBindingV1({ pluginId: NOTES_PLUGIN_ID,
            destinationId: 'notes-companion', rendererId: 'notes-renderer', container: 'rightSidebarTab', target: { kind: 'app' } });
        if (!binding) throw new Error('Review companion must use an admitted binding');
        entries[page.id] = { ...page, binding, target: binding.target,
            display: { ...page.display, reach: 'pageItems' }, headerActions: [] };
    }
    if (input.secondPlugin) {
        entries[`surfacePlacement:${JOURNAL_PLUGIN_ID}:notes`] = placementEntry(JOURNAL_PLUGIN_ID);
        entries[`reactNativeBundle:${JOURNAL_PLUGIN_ID}:notes-renderer`] = bundleEntry(JOURNAL_PLUGIN_ID);
    }
    return {
        v: 2,
        generation,
        installedPackagesById: {
            [primaryPluginId]: packageEntry(primaryPluginId),
            ...(input.secondPlugin ? { [JOURNAL_PLUGIN_ID]: packageEntry(JOURNAL_PLUGIN_ID) } : {}),
        },
        agentsById: {},
        // Header Actions execute the daemon-admitted contributed declaration,
        // never a header-local reconstruction, so the page header can only be
        // enabled for an Action this projection actually carries.
        actionsById: {
            [`${primaryPluginId}/refresh`]: {
                id: 'refresh',
                pluginId: primaryPluginId,
                occurrenceId: `${primaryPluginId}-generation-${generation}`,
                title: 'Refresh notes',
                scopes: ['global'],
                surfaces: ['ui'],
                execution: { target: 'daemon' },
                dangerLevel: 'safe',
                available: input.refreshAvailable ?? true,
            },
        },
        resourcesById: input.connectionResource ? {
            [`${NOTES_PLUGIN_ID}/connection`]: { id: 'connection', pluginId: NOTES_PLUGIN_ID,
                occurrenceId: `${NOTES_PLUGIN_ID}-generation-${generation}`,
                resourceKind: 'config', scope: 'surface', execution: { target: 'daemon' }, contentType: 'application/json' },
        } : {},
        settingsById: {},
        familiesById: { pluginUi: { family: 'pluginUi', entriesById: entries } },
        diagnostics: [],
    } as never;
}

function composeAppProjection(rawProjection: unknown, serverId = 'server-1', otherProjection?: unknown): PluginUiProjectionModel {
    const projection = normalizePluginUiProjection(PluginProjectionV2Schema.parse(rawProjection));
    const serverIdentityId = serverId === 'server-1' ? 'srv_account_one' : 'srv_account_two';
    // The shell publishes the union after Administration chooses the exact
    // producer. A declaration-only union deliberately carries no launch authority.
    const origins = new Map(Object.values(projection.installedPackagesById).map(plugin => [plugin.id,
        PluginMachineExecutionOriginV1Schema.parse(plugin.executionOrigin),
    ]));
    const other = otherProjection === undefined ? [] : [{
        machineId: 'machine-a',
        serverId,
        serverIdentityId,
        projection: normalizePluginUiProjection(PluginProjectionV2Schema.parse(otherProjection)),
        phase: 'current' as const,
        interactionEnabled: true,
    }];
    return unionPluginUiProjections([{
        machineId: 'machine-1',
        serverId,
        serverIdentityId,
        projection,
        phase: 'current',
        interactionEnabled: true,
    }, ...other], origins).pluginUiProjection ?? EMPTY_PLUGIN_UI_PROJECTION;
}

async function primePageArtifact(pluginId: string) {
    const { getInstalledPluginReactNativeBundleCache } = await import('@/components/plugins/reactNative/bundleCache');
    getInstalledPluginReactNativeBundleCache().putInstalledArtifact({
        identity: { ...pageCacheIdentity, pluginId } as never,
        bytes: PAGE_ARTIFACT_BYTES,
        entryRelativePath: PAGE_ARTIFACT_ENTRY,
        format: 'plainJs',
        files: [{
            relativePath: PAGE_ARTIFACT_ENTRY,
            digest: PAGE_FILE_DIGEST,
            byteSize: PAGE_ARTIFACT_BYTES.byteLength,
            bytes: PAGE_ARTIFACT_BYTES,
        }],
    });
}

function readRenderContext(): RenderContext {
    const props = reactNativeSurfaceProps.at(-1) as { renderContext?: RenderContext };
    expect(props?.renderContext, 'the page must mount a canonical render context').toBeTruthy();
    return props!.renderContext!;
}

async function createPageRenderer(input: Readonly<{
    reviewId?: string;
    /** The Home the Review belongs to; the shell's Account stays on `server-1`. */
    reviewServerId?: string;
    reviewPageSelected?: boolean;
    reviewCompanion?: boolean;
    pluginId?: string;
    localId?: string;
    subPath?: string | null;
    projection?: unknown;
    /** `null` models a multi-member app projection with no coarse execution origin. */
    machineId?: string | null;
    serverId?: string | null;
    withTargetNavigation?: boolean;
    clientExecutableActivation?: AppShellClientExecutableActivationState;
    reloadClientExecutables?: () => void;
    /** Wraps the page the way a real enclosing pane/underlay would. */
    wrap?: (children: React.ReactNode) => React.ReactElement;
    /** The declared view the route names (`?view=`). */
    view?: string;
}> = {}) {
    const { PluginAppPageScreen } = await import('./PluginAppPageScreen');
    const { ReviewPagePluginContent } = await import('@/components/reviews/plugins/ReviewPluginContent');
    const { AppScopeRightSidebar } = await import('@/components/appShell/rightSidebar/AppScopeRightSidebar');
    const { PresentedDetailNavigationProvider } = await import('@/components/appShell/rightSidebar/usePresentedDetailNavigation');
    const { AppShellPluginUiProjectionValueProvider } = await import('./AppShellPluginUiProjection');
    const wrap = input.wrap ?? ((children: React.ReactNode) => <>{children}</>);
    // The page stands in the app's pane host (its details pane), which the app root provides.
    return (model: PluginUiProjectionModel, subPath = input.subPath) => (
        <AppPaneProvider>
        <AppShellPluginUiProjectionValueProvider
            value={{
                pluginUiProjection: model,
                pluginBrowserProjection: null,
                phase: 'current',
                interactionEnabled: true,
                machineId: input.machineId === undefined ? 'machine-1' : input.machineId,
                serverId: input.serverId === undefined ? 'server-1' : input.serverId,
                platform: 'web',
                accountLifetime: captureActiveServerAccountScopeLifetime(), clientExecutableActivation: input.clientExecutableActivation ?? { status: 'ready' },
                reloadClientExecutables: input.reloadClientExecutables ?? (() => {}),
                reloadConnectedAccountProjection: () => {},
            }}
        >
            <PresentedDetailNavigationProvider><AppTargetNavigationScope model={model} enabled={input.withTargetNavigation !== false}>
                {wrap(
                    input.reviewId ? <ReviewPagePluginContent reviewId={input.reviewId} serverId={input.reviewServerId ?? 'server-1'}
                        selection={input.reviewPageSelected === false ? null : { pluginId: input.pluginId ?? NOTES_PLUGIN_ID, localId: input.localId ?? 'notes', subPath: input.subPath ?? '', view: input.view ?? null }}>
                        {() => <React.Fragment />}
                    </ReviewPagePluginContent> : <PluginAppPageScreen
                        pluginId={input.pluginId ?? NOTES_PLUGIN_ID}
                        localId={input.localId ?? 'notes'}
                        subPath={subPath === undefined ? '' : subPath}
                        {...(input.view === undefined ? {} : { view: input.view })}
                    />,
                )}
                {input.reviewCompanion ? <AppScopeRightSidebar scopeId="app" requestedDestination={{ pluginId: NOTES_PLUGIN_ID,
                    localId: 'notes-companion' }} /> : null}
            </AppTargetNavigationScope></PresentedDetailNavigationProvider>
        </AppShellPluginUiProjectionValueProvider>
        </AppPaneProvider>
    );
}

async function renderPage(input: Parameters<typeof createPageRenderer>[0] = {}) {
    const render = await createPageRenderer(input);
    // Drain Account-mode disclosure and host effects. Tests of daemon-backed
    // capabilities await their target admission separately from page rendering.
    return await renderScreen(render(composeAppProjection(input.projection ?? daemonProjection())));
}

async function renderAndroidPage(input: Parameters<typeof createPageRenderer>[0] = {}) {
    nativeBack.platformOS = 'android';
    // Credentials belong to the device's storage boundary. Restoring on web
    // and then changing OS leaves native SecureStore signed out.
    await restorePageAccount();
    await primePageArtifact(NOTES_PLUGIN_ID);
    await primePageArtifact(JOURNAL_PLUGIN_ID);
    return renderPage(input);
}

async function renderBackHistoryPage(input: Readonly<{
    platform: 'android' | 'web';
    wrap?: (children: React.ReactNode) => React.ReactElement;
}>) {
    const { act } = await import('react-test-renderer');
    nativeBack.platformOS = input.platform;
    if (input.platform === 'android') {
        await restorePageAccount();
        await primePageArtifact(NOTES_PLUGIN_ID);
        await primePageArtifact(JOURNAL_PLUGIN_ID);
    }
    const render = await createPageRenderer(input.wrap ? { wrap: input.wrap } : {});
    const model = composeAppProjection(daemonProjection());
    const screen = await renderScreen(render(model, 'entries'));
    return {
        async openDetail() {
            await act(async () => {
                await readRenderContext().hostApi.replacePageLocation('entries/7', { backLocation: 'entries' });
            });
            await screen.update(render(model, 'entries/7'));
        },
        async committedBack() {
            await screen.update(render(model, 'entries'));
        },
    };
}

type PageHostProps = Readonly<{
    model: PluginUiProjectionModel;
    serverId?: string;
    machineId?: string;
    /** `null` is the user having navigated off the page entirely. */
    location?: Readonly<{ pluginId?: string; localId?: string; subPath?: string }> | null;
    showCompactSidebar?: boolean;
    showCompactCommandPaletteActivation?: boolean;
}>;

function pageModel(
    input: Parameters<typeof daemonProjection>[0] = {},
    serverId = 'server-1',
): PluginUiProjectionModel {
    return composeAppProjection(daemonProjection(input), serverId);
}

function AppTargetNavigationScope(props: React.PropsWithChildren<Readonly<{
    model: PluginUiProjectionModel;
    enabled?: boolean;
}>>): React.ReactElement {
    const pages = React.useMemo(() => resolvePluginPages({ target: { kind: 'app' },
        placements: selectPluginPagePlacements(props.model, { container: 'appPage', targetKind: 'app' }),
    }), [props.model]);
    const binding = usePluginSurfaceDestinationNavigationBindingForScope({
        placements: selectPluginDestinationSurfacePlacements(props.model),
        settingsPages: Object.values(props.model.settingsPagesById),
        targetKind: 'app',
        accountLifetime: pluginSurfaceAccountLifetime.value,
    });
    const openPage = usePluginPageDestinationHandler({ pages });
    const openSettingsPage = usePluginSettingsPageDestinationHandler({ projection: props.model });
    const pageOwner = React.useMemo(() => ({
        container: 'appPage' as const,
        handler: openPage,
    }), [openPage]);
    const settingsOwner = React.useMemo(() => ({
        container: 'settingsPage' as const,
        handler: openSettingsPage,
    }), [openSettingsPage]);
    useRegisterPluginSurfaceDestinationNavigationOwner(
        props.enabled === false ? null : pageOwner,
        binding,
    );
    useRegisterPluginSurfaceDestinationNavigationOwner(
        props.enabled === false ? null : settingsOwner,
        binding,
    );
    return (
        <PluginSurfaceDestinationNavigationBindingProvider binding={props.enabled === false ? null : binding}>
            {props.children}
        </PluginSurfaceDestinationNavigationBindingProvider>
    );
}

/**
 * One app-shell host, re-rendered across authority and location changes.
 *
 * The launch input's lifetime is the thing under test, so it has to be observed
 * across REAL transitions inside one live host — a fresh `renderScreen` per step
 * would start a new app shell and could not tell a retired value from a value
 * that merely never crossed process boundaries.
 */
async function loadPageHost(): Promise<React.ComponentType<PageHostProps>> {
    const { PluginAppPageScreen } = await import('./PluginAppPageScreen');
    const { AppShellPluginUiProjectionValueProvider } = await import('./AppShellPluginUiProjection');
    const { PhoneMainAppTabBar } = await import('@/components/appShell/destinations/PhoneDestinationsMenu');
    const { AuthProvider } = await import('@/auth/context/AuthContext');
    const { InboxSummaryProvider } = await import('@/hooks/inbox/useInboxSummary');
    const { buildCommandPaletteCommands } = await import('@/components/appShell/commandPalette/buildCommandPaletteCommands');
    const { usePluginPageCatalogActivationHandler } = await import('@/components/plugins/pages/pluginPageNavigation');

    function CompactCommandPaletteActivation(): React.ReactElement {
        const activatePage = usePluginPageCatalogActivationHandler();
        const command = React.useMemo(() => {
            // The command builder owns command creation; this is the same host
            // activation boundary the web provider supplies to it.
            const input = {
                sessionsById: {},
                isDev: false,
                activeSessionId: null,
                features: { executionRunsEnabled: false, voiceEnabled: false },
                compactAppDestinations: compactDestinationState.destinations,
                onActivateCompactAppDestination: (destination: CompactAppDestination) => {
                    if (destination.kind !== 'plugin' || destination.container !== 'appPage') {
                        throw new Error('compact activation fixture must address an app page');
                    }
                    activatePage(destination);
                },
                nav: {
                    push: (routePath: string) => { routerPushes.push(routePath); },
                    openNewSession: () => {},
                    navigateToSession: () => {},
                },
                actions: { execute: async () => ({ ok: true, result: {} }) },
                alert: async () => {},
            };
            return buildCommandPaletteCommands(input).find((entry) => (
                entry.id === 'app-destination:plugin:acme.notes:notes'
            ));
        }, [activatePage]);
        if (!command) throw new Error('compact app-page command must be available');
        return React.createElement('CompactCommandPaletteActivation', {
            testID: 'compact-command-palette-app-page-activation',
            onPress: command.action,
        });
    }

    return function PageHost(props: PageHostProps): React.ReactElement {
        return (
            <AppPaneProvider>
            <AppShellPluginUiProjectionValueProvider
                value={{
                    pluginUiProjection: props.model,
                    pluginBrowserProjection: null,
                    phase: 'current',
                    interactionEnabled: true,
                    machineId: props.machineId ?? 'machine-1',
                    serverId: props.serverId ?? 'server-1',
                    platform: 'web',
                    accountLifetime: captureActiveServerAccountScopeLifetime(), clientExecutableActivation: { status: 'ready' },
                    reloadClientExecutables: () => {},
                    reloadConnectedAccountProjection: () => {},
                }}
            >
                <AppTargetNavigationScope model={props.model}>
                    {props.location === null ? null : (
                        <PluginAppPageScreen
                            pluginId={props.location?.pluginId ?? NOTES_PLUGIN_ID}
                            localId={props.location?.localId ?? 'notes'}
                            subPath={props.location?.subPath ?? ''}
                        />
                    )}
                    {/* The phone bar stands inside the signed-in app, as every app chrome does. */}
                    {props.showCompactSidebar ? <AuthProvider initialCredentials={pageConnection!.credentials}><InboxSummaryProvider>
                        <PhoneMainAppTabBar activeTab="sessions" onTabPress={() => {}} />
                    </InboxSummaryProvider></AuthProvider> : null}
                    {props.showCompactCommandPaletteActivation ? <CompactCommandPaletteActivation /> : null}
                </AppTargetNavigationScope>
            </AppShellPluginUiProjectionValueProvider>
            </AppPaneProvider>
        );
    };
}

async function openFromMountedPage(
    input: PluginUiLaunchInputV1 | undefined,
    options?: Readonly<{ subPath?: string }>,
): Promise<void> {
    const { act } = await import('react-test-renderer');
    const hostApi = readRenderContext().hostApi;
    await act(async () => {
        await hostApi.openSurface('notes', input, options);
    });
}

beforeEach(async () => {
    preparationRpc.answer = null;
    reactNativeSurfaceProps.length = 0;
    reactNativeSurfaceInstanceRefs.length = 0;
    routerPushes.length = 0;
    routerReplacements.length = 0;
    routerBack.mockClear();
    nativeBack.reset();
    routeRemoval.reset();
    stackOptions.length = 0;
    routerLocation.pathname = '/';
    await restorePageAccount();
    const { resetServerReachabilitySupervisors } = await import(
        '@/sync/runtime/connectivity/serverReachabilitySupervisorPool'
    );
    await resetServerReachabilitySupervisors();
    const { invalidateAccountEncryptionModeCache } = await import(
        '@/sync/api/account/apiAccountEncryptionMode'
    );
    invalidateAccountEncryptionModeCache();
    // The target snapshot is cached by its exact daemon-owned target key.
    // Isolate each route test so its daemon-boundary assertion cannot inherit a
    // prior route's cached answer.
    const { clearDaemonMergedProjectionCacheForTests } = await import(
        '@/agents/backendCatalog/loadDaemonMergedProjectionInputs'
    );
    clearDaemonMergedProjectionCacheForTests();
    contributionProjectionDescribeMock.mockReset();
    contributionProjectionDescribeMock.mockImplementation(async () => ({
        protocolVersion: 1,
        projection: daemonProjection({ generation: fixtureDaemonGeneration.value }),
    }));
    targetedContributionsReadMock.mockReset();
    targetedContributionsReadMock.mockImplementation(async (_machineId, options) => ({
        status: 'current',
        targetedContributions: {
            target: {
                pluginId: options.pluginId,
                occurrenceId: `${options.pluginId}-generation-${fixtureDaemonGeneration.value}`,
                sourceCustody: {
                    kind: 'bundled_first_party',
                    packagedRuntime: {
                        kind: 'cli_version_root',
                        versionRootId: 'plugin-app-page-fixture-root',
                    },
                },
            },
            points: [],
        },
        targetedSurfaceMounts: [],
    }));
    await primePageArtifact(NOTES_PLUGIN_ID);
    await primePageArtifact(JOURNAL_PLUGIN_ID);
});

afterEach(async () => {
    await standardCleanup();
    clearPluginAccountAvailabilityProjection();
    await pageConnection?.dispose();
    pageConnection = null;
    pageProfileRead = null;
    pageSettingsStatus = 200;
    pluginSurfaceAccountLifetime.value = null;
    const { resetRuntimeFetch } = await import('@/utils/system/runtimeFetch');
    resetRuntimeFetch();
    const { resetServerReachabilitySupervisors } = await import(
        '@/sync/runtime/connectivity/serverReachabilitySupervisorPool'
    );
    await resetServerReachabilitySupervisors();
});

describe('plugin app page host route (EU-5b)', () => {
    it.each([
        { name: 'loads a qualified local page renderer from the Machine that provides its Actions', coldActions: false },
        { name: 'acquires a qualified local page before the shell has read its Actions', coldActions: true },
    ])('$name', async ({ coldActions }) => {
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const fallback = { ...storage.getState().machines['machine-1']!, activeAt: Date.now() };
        const addressed = createMachineFixture({ id: 'machine-a', installationId: 'installation-a', activeAt: Date.now() });
        await publishMachineInventoryForTest(pluginSurfaceAccountLifetime.value!.scope, [fallback, addressed]);
        storage.setState({ settings: { ...storage.getState().settings, ...machineAdministrationTargetPreferencesFixture({
            [`plugin.runOn:${NOTES_PLUGIN_ID}`]: { serverIdentityId: 'srv_account_one', machineId: fallback.id },
        })} });
        const addressedDigest = `sha256:${'c'.repeat(64)}` as const;
        const projectionFor = (machineId: string) => daemonProjection({
            machineId, connectionResource: !coldActions, withoutContributionPoints: true,
            generation: machineId === addressed.id ? 9 : 10,
            localArtifactDigest: machineId === addressed.id ? addressedDigest : PAGE_ARTIFACT_DIGEST,
        });
        contributionProjectionDescribeMock.mockImplementation(async machineId => ({
            protocolVersion: 1, projection: projectionFor(machineId),
        }));
        const resourceMachines: string[] = [];
        preparationRpc.answer = async (method, _payload, machineId) => {
            if (method !== RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ) throw new Error(`Unexpected Resource RPC: ${method}`);
            resourceMachines.push(machineId);
            return { ok: true, resource: { pluginId: NOTES_PLUGIN_ID, localId: 'connection' }, kind: 'config',
                contentType: 'application/json', digest: `sha256:${'a'.repeat(64)}`, bytesBase64: 'e30=' };
        };
        const { parsePluginAppPageRoutePath } = await import('@/components/plugins/pages/pluginPageRoute');
        const { useDestinationVisibilitySignal } = await import('@/components/appShell/workspace/destinationInstanceContext');
        const route = `${NOTES_PAGE_PATH}/~run-on/srv_account_one/${addressed.id}/installation-a`;
        const location = parsePluginAppPageRoutePath(route);
        if (!location) throw new Error('Expected an App page route');
        let visible = true;
        const navigation = { push() {}, replace() {}, back() {} };
        const ref = { kind: `plugin:${NOTES_PLUGIN_ID}:notes`, params: {} };
        let refreshOnReturn: (() => void) | undefined;
        const ReturnProbe = () => {
            const visibility = useDestinationVisibilitySignal();
            React.useEffect(() => visibility.subscribe(() => {
                if (visibility.get()) refreshOnReturn?.();
            }), [visibility]);
            return null;
        };
        const render = await createPageRenderer({ ...location, machineId: null, serverId: null,
            wrap: children => <DestinationInstanceHost tabId="retained-exact-page" ref={ref}
                pathname={route} focused={visible} visible={visible} navigation={navigation}><ReturnProbe />{children}</DestinationInstanceHost>,
        });
        const shellProjectionFor = (machineId: string) => coldActions
            ? { ...(projectionFor(machineId) as object), actionsById: {} }
            : projectionFor(machineId);
        const model = composeAppProjection(shellProjectionFor(fallback.id), 'server-1', shellProjectionFor(addressed.id));
        const screen = await renderScreen(render(model));

        await vi.waitFor(() => expect(readRenderContext().surface.machineExecutionReady).toBe(true));
        if (!coldActions) {
            await expect(readRenderContext().hostApi.readResource('connection', { input: { operation: 'describe' } }))
                .resolves.toMatchObject({ contentType: 'application/json' });
            expect(resourceMachines).toEqual([addressed.id]);
        }
        const renderer = reactNativeSurfaceProps.at(-1) as { loadedRuntimeIdentity?: { artifactDigest: string } };
        expect(renderer.loadedRuntimeIdentity?.artifactDigest).toBe(addressedDigest);
        const originalContext = readRenderContext();
        const originalRenderer = reactNativeSurfaceInstanceRefs.at(-1);
        visible = false;
        await screen.update(render(model));
        expect(originalContext.signal.aborted).toBe(false);
        let refresh: Promise<unknown> | undefined;
        if (!coldActions) {
            await expect(originalContext.hostApi.readResource('connection', { input: { operation: 'describe' } })).rejects.toThrow();
            expect(resourceMachines).toEqual([addressed.id]);
            refreshOnReturn = () => {
                refresh = originalContext.hostApi.readResource('connection', { input: { operation: 'describe' } }).catch(error => error);
            };
        }
        visible = true;
        await screen.update(render(model));
        await vi.waitFor(() => expect(readRenderContext().surface.machineExecutionReady).toBe(true));
        expect(reactNativeSurfaceInstanceRefs.at(-1)).toBe(originalRenderer);
        expect(readRenderContext().hostApi).toBe(originalContext.hostApi);
        expect(originalContext.signal.aborted).toBe(false);
        if (!coldActions) {
            expect(await refresh).toMatchObject({ contentType: 'application/json' });
            expect(resourceMachines).toEqual([addressed.id, addressed.id]);
        }
    });

    it.each([
        { name: 'the addressed Machine', installationId: 'installation-a', revoked: false, ready: true },
        { name: 'a replaced installation', installationId: 'replaced-installation', revoked: false, ready: false },
        { name: 'a revoked Machine', installationId: 'installation-a', revoked: true, ready: false },
        { name: 'a shared resource on a Machine outside the viewer’s inventory', installationId: 'installation-a', revoked: false, ready: false, missing: true },
    ])('honors a cold App page Machine qualifier for $name', async ({ installationId, revoked, ready, missing }) => {
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const { act } = await import('react-test-renderer');
        const fallback = { ...storage.getState().machines['machine-1']!, activeAt: Date.now() };
        const addressed = createMachineFixture({ id: 'machine-a', installationId: 'installation-a', activeAt: Date.now(),
            ...(revoked ? { revokedAt: 1 } : {}) });
        await publishMachineInventoryForTest(pluginSurfaceAccountLifetime.value!.scope, missing ? [fallback] : [fallback, addressed]);
        storage.setState({ settings: { ...storage.getState().settings, ...machineAdministrationTargetPreferencesFixture({ [`plugin.runOn:${NOTES_PLUGIN_ID}`]: {
                serverIdentityId: 'srv_account_one', machineId: fallback.id,
            } })} });
        const projectionFor = (id: string) => daemonProjection({ machineId: id, connectionResource: true,
            generation: id === addressed.id ? 9 : 10,
            refreshAvailable: id === addressed.id,
            headerActions: [{ id: 'refresh-notes', title: 'Refresh notes', command: { kind: 'executeAction',
                action: { pluginId: NOTES_PLUGIN_ID, localId: 'refresh' } } }],
        });
        contributionProjectionDescribeMock.mockImplementation(async id => ({ protocolVersion: 1, projection: projectionFor(id) }));
        const reads: string[] = [];
        preparationRpc.answer = async (method, payload, id) => {
            if (method !== RPC_METHODS.DAEMON_PLUGIN_UI_RESOURCE_READ) throw new Error(`Unexpected Resource RPC: ${method}`);
            expect(payload).toMatchObject({ machineId: id, context: { kind: 'surface', launchInput: { operation: 'describe' } } });
            reads.push(id);
            return { ok: true, resource: { pluginId: NOTES_PLUGIN_ID, localId: 'connection' }, kind: 'config',
                contentType: 'application/json', digest: `sha256:${'a'.repeat(64)}`, bytesBase64: 'e30=' };
        };
        const { parsePluginAppPageRoutePath } = await import('@/components/plugins/pages/pluginPageRoute');
        const route = `${NOTES_PAGE_PATH}/~run-on/srv_account_one/${addressed.id}/${installationId}`;
        const location = parsePluginAppPageRoutePath(`${route}/detail`);
        if (!location) throw new Error('Expected an App page route');
        const render = await createPageRenderer({ ...location, machineId: null, serverId: null });
        const model = composeAppProjection(projectionFor(fallback.id), 'server-1', missing ? undefined : projectionFor(addressed.id));
        expect(model.actionsById[`${NOTES_PLUGIN_ID}/refresh`]).toMatchObject({
            occurrenceId: `${NOTES_PLUGIN_ID}-generation-10`, available: false,
        });
        await renderScreen(render(model));

        await vi.waitFor(() => {
            const context = readRenderContext();
            expect(context.surface.machineConnectionPending).toBe(false);
            if (ready) expect(targetedContributionsReadMock.mock.calls.map(([target]) => target)).toContain(addressed.id);
            expect(context.surface.machineExecutionReady, JSON.stringify({
                projectionRequests: contributionProjectionDescribeMock.mock.calls.map(([id]) => id),
                endpointStatus: storage.getState().endpointStatus,
            })).toBe(ready);
        });
        expect(readRenderContext().subPath).toBe('detail');
        expect(targetedContributionsReadMock.mock.calls.map(([target]) => target)).not.toContain(fallback.id);
        const api = readRenderContext().hostApi;
        const header = await renderScreen((stackOptions.at(-1)?.headerRight as () => React.ReactElement)());
        const headerAction = 'plugin-app-page-header-action:refresh-notes';
        if (ready) {
            await expect(api.readResource('connection', { input: { operation: 'describe' } })).resolves.toMatchObject({
                contentType: 'application/json',
            });
            expect(reads).toEqual([addressed.id]);
            await vi.waitFor(() => expect(header.findByTestId(headerAction)?.props.disabled).toBe(false));
            await act(async () => {
                await expect(api.replacePageLocation('next')).resolves.toEqual({ subPath: 'next' });
            });
            expect(routerReplacements).toEqual([`${route}/next`]);
        } else {
            expect(header.findByTestId(headerAction)?.props.disabled).toBe(true);
            const read = api.readResource('connection', { input: { operation: 'describe' } });
            if (missing) {
                await expect(read).rejects.toMatchObject({ code: 'contextual_target_unavailable',
                    message: 'session.machineNoLongerAvailable', retryable: false,
                    details: { layer: 'executionSelection' } });
            } else {
                await expect(read).rejects.toThrow();
            }
            await expect(api.executeAction('refresh', {})).rejects.toThrow();
            expect(targetedContributionsReadMock).not.toHaveBeenCalled();
            expect(reads).toEqual([]);
        }
    });

    it('lets the page\u2019s own Machine chip say a Machine is connecting, with no notice over the page\u2019s footer', async () => {
        // The Home's Machine census has not answered yet: the selected Machine is connecting, not unavailable.
        storage.setState({ machineListStatusByServerId: { 'server-1': 'loading' } });
        const screen = await renderPage();
        await vi.waitFor(() => expect(readRenderContext().surface.machineConnectionPending).toBe(true));
        expect(screen.findByProps({ testIDPrefix: 'plugin-page-execution' })).toBeTruthy();
        expect(screen.findByTestId('plugin-surface-execution-preparing')).toBeNull();
    });
    it('settles an online Machine with unverified availability into recovery instead of endless loading', () => withPopoverWebGlobals(async () => {
        // The census knows this online Machine, but its scoped content has not
        // been opened: Administration reports unknown execution availability.
        const machine = createMachineFixture({ active: true, activeAt: Date.now(), metadata: null,
            availability: { kind: 'locked', reason: 'content_unpublished' } });
        storage.setState({ machines: {}, machineListByServerId: {} });
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        await publishMachineInventoryForTest(pluginSurfaceAccountLifetime.value!.scope, [machine]);
        const screen = await renderPage({ machineId: null, serverId: null });
        const selection = screen.findByProps({ testIDPrefix: 'plugin-page-execution' }).props.selection;
        expect(selection.state).toMatchObject({ kind: 'unavailable', reasons: expect.arrayContaining(['unknown']) });
        expect(readRenderContext().surface).toMatchObject({ machineConnectionPending: false, machineExecutionReady: false });
        const surface = reactNativeSurfaceProps.at(-1) as { surfaceId: string };
        expect(screen.findByTestId(`plugin-surface-machine-unavailable:${surface.surfaceId}`)).toBeTruthy();
        expect(screen.findByTestId('plugin-app-page-loading')).toBeNull();
        expect(screen.findByTestId('plugin-surface-execution-preparing')).toBeNull();
        expect(screen.getTextContent()).toContain('settingsPlugins.targetSelection.unknown');
        expect(screen.getTextContent()).toContain('common.retry');
        expect(screen.getTextContent()).toContain('settingsPlugins.targetSelection.chooseAnother');
        expect(screen.findByTestId('plugin-react-native-surface-proxy')?.props.offeredAction).toBe('common.retry');
        expect(screen.findByTestId('plugin-page-execution.chip')).toBeTruthy();
        await screen.pressByTestIdAsync(`plugin-surface-machine-unavailable:${surface.surfaceId}-secondary-action`);
        expect(screen.findByTestId('plugin-page-execution.picker-list')).toBeTruthy();
        await screen.unmount();
    }, pagePopoverWebGlobals()));

    it('offers choosing another Machine through the canonical picker when the selected Machine goes offline', () => withPopoverWebGlobals(async () => {
        const render = await createPageRenderer();
        const model = pageModel();
        const screen = await renderScreen(render(model));
        await vi.waitFor(() => expect(reactNativeSurfaceInstanceRefs).not.toHaveLength(0));
        const machine = storage.getState().machines['machine-1']!;
        const offline = { ...machine, active: false, activeAt: 0 };
        const offlineModel = unionPluginUiProjections([{
            machineId: 'machine-1', serverId: 'server-1', serverIdentityId: 'srv_account_one',
            projection: normalizePluginUiProjection(PluginProjectionV2Schema.parse(daemonProjection())),
            phase: 'retainedOffline', interactionEnabled: false,
        }]).pluginUiProjection!;
        const { act } = await import('react-test-renderer');
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const showMachines = (list: readonly typeof machine[]) => act(async () => {
            await publishMachineInventoryForTest(pluginSurfaceAccountLifetime.value!.scope, [...list]);
        });
        await showMachines([offline]);
        await screen.update(render(offlineModel));
        const surface = reactNativeSurfaceProps.at(-1) as { surfaceId: string };
        await vi.waitFor(() => expect(screen.findByTestId(`plugin-surface-machine-unavailable:${surface.surfaceId}`)).toBeTruthy());
        // The only computer is the one that is off: Retry stands alone until there is another to choose.
        expect(screen.getTextContent()).not.toContain('settingsPlugins.targetSelection.chooseAnother');
        await showMachines([offline, { ...machine, id: 'machine-2' }]);
        expect(screen.getTextContent()).toContain('settingsPlugins.targetSelection.chooseAnother');
        await screen.pressByTestIdAsync(`plugin-surface-machine-unavailable:${surface.surfaceId}-secondary-action`);
        expect(screen.findByTestId('plugin-page-execution.picker-list')).toBeTruthy();
        await screen.unmount();
    }, pagePopoverWebGlobals()));

    it('offers Retry, never another Machine, on a page with nothing cached while every Machine of the Home is off', async () => {
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        await publishMachineInventoryForTest(pluginSurfaceAccountLifetime.value!.scope, [
            { ...storage.getState().machines['machine-1']!, active: false, activeAt: 1 },
        ]);
        const screen = await renderPage({ machineId: null, serverId: null });
        await vi.waitFor(() => expect(screen.findByTestId('plugin-react-native-surface-proxy')?.props.offeredAction)
            .toBe('common.retry'));
        // A page whose own Resource failed for the same reason asks here instead (live 2026-12-24: Channels named the computer, no way on).
        const mounted = reactNativeSurfaceProps.at(-1) as {
            privateHostBindings?: { presentationHost?: Pick<PluginUiPresentationHost, 'readMachineResourceRecovery'> };
        };
        expect(mounted.privateHostBindings?.presentationHost?.readMachineResourceRecovery?.()?.action?.label).toBe('common.retry');
        await screen.unmount();
    });

    it('keeps the exact mounted page and context through a selected-origin presence drop', async () => {
        const render = await createPageRenderer();
        const model = pageModel();
        const screen = await renderScreen(render(model));
        await vi.waitFor(() => expect(reactNativeSurfaceInstanceRefs).not.toHaveLength(0));
        expect((reactNativeSurfaceProps.at(-1) as { interactionEnabled: boolean }).interactionEnabled).toBe(true);
        const instance = reactNativeSurfaceInstanceRefs.at(-1);
        const context = readRenderContext();
        const machine = storage.getState().machines['machine-1']!;
        const offline = { ...machine, active: false, activeAt: 0 };
        const offlineModel = unionPluginUiProjections([{
            machineId: 'machine-1', serverId: 'server-1', serverIdentityId: 'srv_account_one',
            projection: normalizePluginUiProjection(PluginProjectionV2Schema.parse(daemonProjection())),
            phase: 'retainedOffline', interactionEnabled: false,
        }]).pluginUiProjection!;
        const { act } = await import('react-test-renderer');
        await act(async () => { storage.setState({ machines: { 'machine-1': offline },
            machineListByServerId: { 'server-1': [offline] } }); });
        await screen.update(render(offlineModel));
        expect(screen.findByTestId('plugin-app-page-loading')).toBeNull();
        expect(screen.findByTestId('plugin-surface-unavailable')).toBeNull();
        expect(screen.findByTestId('plugin-react-native-surface-proxy')).toBeTruthy();
        expect(reactNativeSurfaceInstanceRefs.at(-1)).toBe(instance);
        expect(context.signal.aborted).toBe(false);
        expect(readRenderContext().signal).toBe(context.signal);
        // The Account page remains interactive; only daemon-backed effects stop.
        expect((reactNativeSurfaceProps.at(-1) as { interactionEnabled: boolean }).interactionEnabled).toBe(true);
        await expect(readRenderContext().hostApi.executeAction('refresh', {})).rejects.toMatchObject({ code: 'unavailable' });
        await act(async () => { storage.setState({ endpointStatus: 'online', machines: { 'machine-1': machine },
            machineListByServerId: { 'server-1': [machine] } }); });
        await screen.update(render(model));
        expect(reactNativeSurfaceInstanceRefs.at(-1)).toBe(instance);
        expect(readRenderContext().signal).toBe(context.signal);
        expect((reactNativeSurfaceProps.at(-1) as { interactionEnabled: boolean }).interactionEnabled).toBe(true);
    });

    it('updates Run-on presentation without rendering the page identity again', async () => {
        const { act } = await import('react-test-renderer');
        const identity = await import('@/components/plugins/shared/PluginPageIdentityHeader');
        // Observe real render calls; keep all identity, selection and Machine logic intact.
        const renderIdentity = vi.spyOn(identity, 'PluginPageIdentityHeaderProvider');
        storage.setState({ settings: { ...storage.getState().settings,
            ...machineAdministrationTargetPreferencesFixture({ [`plugin.runOn:${NOTES_PLUGIN_ID}`]: {
                serverIdentityId: 'srv_account_one', machineId: 'machine-1',
            } })} });
        await renderPage();
        const headerRight = stackOptions.at(-1)?.headerRight;
        const header = await renderScreen((headerRight as () => React.ReactElement)());
        await vi.waitFor(() => expect(reactNativeSurfaceProps.length).toBeGreaterThan(0));
        const before = renderIdentity.mock.calls.length;
        const machine = storage.getState().machines['machine-1']!;
        const renamed = { ...machine, updatedAt: machine.updatedAt + 1,
            metadata: { ...machine.metadata!, displayName: 'Renamed execution machine' } };
        await act(async () => { storage.setState({ machines: { 'machine-1': renamed },
            machineListByServerId: { 'server-1': [renamed] } }); });
        await vi.waitFor(() => expect(header.getTextContent()).toContain('Renamed execution machine'));
        expect(renderIdentity.mock.calls.length).toBe(before);
    });

    it('supplies the declaration description to the identity header while the surface is loading', async () => {
        // An unread Account mode blocks disclosure. Optional daemon target reads
        // do not block the Account page and cannot simulate renderer loading.
        const releaseRead = deferPageAccountEncryptionRead();
        try {
            const screen = await renderPage({ projection: daemonProjection({
                description: { key: 'notes.purpose', fallback: 'Review incoming work.' },
            }) });
            const { PageHeader } = await import('@/components/ui/layout/PageHeader');
            expect(screen.findByType(PageHeader).props.description).toBe('Review incoming work.');
            expect(reactNativeSurfaceProps).toHaveLength(0);
        } finally { releaseRead(); }
    });

    it('says a toolbar page\'s identity as its toolbar row, not a page header, while the surface is loading', async () => {
        const releaseRead = deferPageAccountEncryptionRead();
        try {
            const screen = await renderPage({ projection: daemonProjection({ headerStyle: 'toolbar' }) });
            const { PageHeader } = await import('@/components/ui/layout/PageHeader');
            expect(screen.findAllByType(PageHeader)).toHaveLength(0);
            const toolbar = screen.findByTestId(`plugin-page-identity-toolbar:${NOTES_PLUGIN_ID}`);
            expect(StyleSheet.flatten(toolbar?.props.style)?.minHeight).toBe(HAPPIER_PAGE_METRICS.controlHeightPx);
            expect(reactNativeSurfaceProps).toHaveLength(0);
        } finally { releaseRead(); }
    });

    it('leaves a phone toolbar page\'s name to its large title while the surface loads, with no title in the bar', async () => {
        const { NavigationTitleChromeProvider } = await import('@/components/ui/layout/navigationTitleChrome');
        const releaseRead = deferPageAccountEncryptionRead();
        try {
            const screen = await renderPage({ projection: daemonProjection({ headerStyle: 'toolbar' }),
                wrap: (children) => <NavigationTitleChromeProvider showsTitle>{children}</NavigationTitleChromeProvider> });
            const { PageHeader } = await import('@/components/ui/layout/PageHeader');
            // The large title the loaded Collection leads with (lab `merged-list` 390), in its place: no mark.
            const identity = screen.findByType(PageHeader);
            expect(identity.props).toMatchObject({ title: 'Notes', alwaysShowTitle: true });
            expect(identity.props.leading).toBeUndefined();
            expect(stackOptions.at(-1)?.headerTitle).toBe('');
            expect(reactNativeSurfaceProps).toHaveLength(0);
        } finally { releaseRead(); }
    });

    it('draws the parent Back row and Machine control on a cold phone PR entry', async () => {
        const { Dimensions } = await import('react-native');
        const window = vi.spyOn(Dimensions, 'get').mockReturnValue({ width: 390, height: 844, scale: 1, fontScale: 1 });
        const { AuthProvider } = await import('@/auth/context/AuthContext');
        const { DefaultBackButton } = await import('@/components/navigation/Header');
        const releaseRead = deferPageAccountEncryptionRead();
        const pluginId = 'happier.triage';
        const localId = 'triage';
        const root = `/plugins/${pluginId}/${localId}`;
        const subPath = 'e,happier.scm.forge.github,github-forge,pull-request,github%3A1424792902,54';
        const pathname = `${root}/${encodeURIComponent(subPath)}`;
        const projection = daemonProjection({ primaryPage: { pluginId, localId, label: 'PRs & Issues' }, headerStyle: 'toolbar' });
        try {
            const wrap = (path: string) => (children: React.ReactNode) => (
                <AuthProvider initialCredentials={pageConnection!.credentials}>
                <DestinationInstanceHost tabId="phone-triage" ref={{ kind: 'plugin:happier.triage:triage', params: { pluginId, localId } }}
                    pathname={path} phone focused visible
                    navigation={{ push() {}, replace: value => { routerReplacements.push(value); }, back() {} }}>
                    {children}
                </DestinationInstanceHost>
                </AuthProvider>
            );
            const list = await renderPage({ pluginId, localId, projection, wrap: wrap(root) });
            // The Home line is code-split; it arrives once its chunk resolves.
            await vi.waitFor(() => expect(list.findByTestId('main-tab-nav-row')).toBeTruthy());
            await list.unmount();

            const detail = await renderPage({ pluginId, localId, subPath, projection, wrap: wrap(pathname) });
            expect(detail.findByTestId('plugin-app-page-host')).toBeTruthy();
            expect(reactNativeSurfaceProps).toHaveLength(0);
            expect(detail.findByTestId('main-tab-nav-row')).toBeNull();
            const header = detail.findByTestId('workspace-destination-header');
            expect(header).toBeTruthy();
            expect(header!.findAll(node => node.props.testID === 'plugin-page-execution.chip').length).toBeGreaterThan(0);
            const back = header!.findByType(DefaultBackButton);
            expect(back.props.label).toBe('PRs & Issues');
            await back.props.onPress();
            expect(routerReplacements.at(-1)).toBe(root);
        } finally {
            window.mockRestore();
            releaseRead();
        }
    });

    it('draws no Back on a rail page\'s own place, and draws it over a detail the page pushed', async () => {
        // A main screen (the rail destination's own route) is left through the tab bar, never Back (owner 11-10).
        // Its own place is its location's root, wherever its search or lens moved the location; a detail it
        // pushed (a back step) is a page over it, with its bar and Back (owner 11-15, 19ed4b07452).
        const { act } = await import('react-test-renderer');
        routerLocation.pathname = NOTES_PAGE_PATH;
        await renderPage();
        await vi.waitFor(() => expect(stackOptions.at(-1)?.headerBackVisible).toBe(false));

        stackOptions.length = 0;
        routerLocation.pathname = `${NOTES_PAGE_PATH}/entries`;
        await renderPage({ subPath: 'entries' });
        await vi.waitFor(() => expect(stackOptions.length).toBeGreaterThan(0));
        expect(stackOptions.at(-1)?.headerBackVisible).toBe(false);

        await act(async () => {
            await readRenderContext().hostApi.replacePageLocation('entries/7', { backLocation: 'entries' });
        });
        expect(stackOptions.at(-1)?.headerBackVisible).not.toBe(false);
    });

    it('tells a mounted phone toolbar page that its navigation leaves the name to the page\'s large title', async () => {
        const { NavigationTitleChromeProvider } = await import('@/components/ui/layout/navigationTitleChrome');
        const phone = (children: React.ReactNode) => <NavigationTitleChromeProvider showsTitle>{children}</NavigationTitleChromeProvider>;
        const readPageChrome = () => ((reactNativeSurfaceProps.at(-1) as {
            privateHostBindings?: { presentationHost?: { pageChrome?: { showsTitle: boolean; largeTitle?: boolean } } };
        }).privateHostBindings?.presentationHost?.pageChrome);
        await renderPage({ projection: daemonProjection({ headerStyle: 'toolbar' }), wrap: phone });
        await vi.waitFor(() => expect(reactNativeSurfaceProps.length).toBeGreaterThan(0));
        expect(readPageChrome()).toMatchObject({ showsTitle: true, largeTitle: true });
        expect(stackOptions.at(-1)?.headerTitle).toBe('');

        // A phone page with a page header keeps its title in the bar, as before.
        reactNativeSurfaceProps.length = 0;
        stackOptions.length = 0;
        await renderPage({ projection: daemonProjection(), wrap: phone });
        await vi.waitFor(() => expect(reactNativeSurfaceProps.length).toBeGreaterThan(0));
        expect(readPageChrome()?.largeTitle).toBeUndefined();
        expect(stackOptions.at(-1)?.headerTitle).toBe('Notes');

        // A wide layout's toolbar page keeps the name in its toolbar row.
        reactNativeSurfaceProps.length = 0;
        stackOptions.length = 0;
        await renderPage({ projection: daemonProjection({ headerStyle: 'toolbar' }) });
        await vi.waitFor(() => expect(reactNativeSurfaceProps.length).toBeGreaterThan(0));
        expect(readPageChrome()).toMatchObject({ showsTitle: false });
        expect(readPageChrome()?.largeTitle).toBeUndefined();
        expect(stackOptions.at(-1)?.headerTitle).toBe('Notes');
    });

    it('renders a described Account page without an available execution Machine', async () => {
        storage.setState({ machines: {}, machineListByServerId: { 'server-1': [] },
            machineListStatusByServerId: { 'server-1': 'idle' } });
        const screen = await renderPage({ machineId: null, serverId: null });
        expect(screen.findByTestId('plugin-app-page-loading')).toBeNull();
        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeNull();
        expect(readRenderContext().surface.target).toEqual({ kind: 'app' });
        await expect(readRenderContext().hostApi.executeAction('refresh', {})).rejects.toMatchObject({ code: 'unavailable' });
    });

    it('delivers the original prepared composer once after the retained page is hidden for Review', async () => {
        const { act } = await import('react-test-renderer');
        const { createActionOperationStore } = await import('../../../../../cli/src/daemon/actionOperations/actionOperationStore');
        const { createActionOperationRunner } = await import('../../../../../cli/src/daemon/actionOperations/actionOperationRunner');
        const { ACTION_OPERATION_RPC_METHODS_V2 } = await import('@happier-dev/protocol/actions/operations/v1');
        const { DaemonPluginStructuredMessageActionExecuteRequestSchema } = await import('@happier-dev/protocol/plugins/actions/daemonInvocationV1');
        const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
        const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
        await prepareSessionDraftPersistenceStorage();
        // The Action runs on a fresh census row; an unobserved Machine would refuse it before the daemon.
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const machine = storage.getState().machines['machine-1']!;
        await publishMachineInventoryForTest(pluginSurfaceAccountLifetime.value!.scope, [{ ...machine, activeAt: Date.now() }]);
        const wire = PluginProjectionV2Schema.parse(daemonProjection());
        const actionId = `${NOTES_PLUGIN_ID}/refresh`;
        const action = wire.actionsById[actionId]!;
        action.operation = { version: 1, visibility: 'activity', progress: 'indeterminate', presentation: { onStart: 'activity' } };
        const family = wire.familiesById.pluginUi!;
        const bundle = family.entriesById[`reactNativeBundle:${NOTES_PLUGIN_ID}:notes-renderer`]!;
        // The external renderer requests the navigation capability it uses.
        Object.assign(bundle, { hostApi: { minVersion: '1.0.0', methods: ['context', 'executeAction', 'openNewSession'] } });
        contributionProjectionDescribeMock.mockResolvedValue({ protocolVersion: 1, projection: wire });
        const scope = { accountId: pluginSurfaceAccountLifetime.value!.scope.accountId, machineId: 'machine-1' };
        const store = createActionOperationStore();
        const runner = createActionOperationRunner({ store, resolveAction: () => ({ actionId, title: 'Prepare review', operation: action.operation }) });
        const approval = createDeferred<void>();
        let effects = 0;
        preparationRpc.answer = async (method, payload) => {
            if (method === RPC_METHODS.DAEMON_PLUGIN_ACTION_SCHEMAS_READ) return { ok: true, inputSchema: { type: 'object' } };
            if (method === RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE) {
                const request = DaemonPluginStructuredMessageActionExecuteRequestSchema.parse(payload);
                return runner.observe({ actionId, requestId: request.requestId, input: request.input, scope, execute: async context => {
                    effects++;
                    const receipt = { kind: 'approval_request_created', artifactId: 'review-approval', actionId: 'workspace.materialize' } as const;
                    context.updateProgress({ phase: 'waiting_for_approval', label: 'Waiting for approval', approval: receipt });
                    context.operationAcceptance?.accept(receipt);
                    await approval.promise;
                    return { ok: true, result: { kind: 'prepared', repositoryPath: '/workspaces/review-final' } };
                } });
            }
            if (method === ACTION_OPERATION_RPC_METHODS_V2.list) return store.list({ ...scope, ...(payload as { requestIdentity?: { actionId: string; requestId: string } }) });
            if (method === ACTION_OPERATION_RPC_METHODS_V2.get) {
                const request = payload as { operationId: string; waitForTerminal?: boolean };
                const operation = request.waitForTerminal ? await runner.waitForTerminal(scope, request.operationId) : store.get(scope, request.operationId);
                return operation ? { kind: 'found', operation } : { kind: 'not_found' };
            }
            throw new Error(`Unexpected preparation RPC: ${method}`);
        };
        let visible = true;
        // The tab's navigation owner is stable across its focus and visibility, as the workspace provides it.
        const navigation = { push: (value: unknown) => { routerPushes.push(value); }, replace() {}, back() {} };
        const render = await createPageRenderer({ projection: wire, wrap: children => <DestinationInstanceHost
            tabId="review-origin" ref={{ kind: `plugin:${NOTES_PLUGIN_ID}:notes`, params: { pluginId: NOTES_PLUGIN_ID, localId: 'notes' } }}
            pathname={NOTES_PAGE_PATH} focused={visible} visible={visible}
            navigation={navigation}>{children}</DestinationInstanceHost> });
        const model = composeAppProjection(wire);
        const screen = await renderScreen(render(model));
        try {
            await vi.waitFor(() => expect(reactNativeSurfaceProps.length).toBeGreaterThan(0));
            const context = readRenderContext();
            // Use the mounted controller's canonical raw request boundary: the
            // fixture supplies the external renderer's already selected input.
            const mounted = screen.root.findAll(node => node.props.hostApi?.handleRequest && node.props.requestSurface)[0]!;
            const host = mounted.props.hostApi as import('@/components/plugins/surfaces/createPluginSurfaceHostApi').PluginSurfaceHostApiV1;
            const custody = wire.installedPackagesById[NOTES_PLUGIN_ID]!.sourceCustody!;
            const operation = { point: { pointId: 'review', protocol: { id: 'review', version: 1 } },
                contributor: { pluginId: NOTES_PLUGIN_ID, contributionId: 'review-source', occurrenceId: action.occurrenceId!, sourceCustody: custody },
                role: 'prepareReviewWorkspace', action: { pluginId: NOTES_PLUGIN_ID, localId: 'refresh' } } as const;
            let result: unknown;
            const pending = Promise.resolve(host.handleRequest({ version: 1, requestId: 'original-review', method: 'openNewSession',
                surface: mounted.props.requestSurface, payload: { checkoutIntent: 'preparedReviewWorkspace', prompt: 'Review PR #42' } }, {
                targetedOperation: operation, selectedActionInput: { kind: 'submitted', action: operation.action, input: {},
                    selection: { target: { pluginId: NOTES_PLUGIN_ID, sourceCustody: custody }, point: operation.point,
                        contributor: { pluginId: NOTES_PLUGIN_ID, contributionId: 'review-source', sourceCustody: custody } },
                    connectedAccount: { kind: 'none' }, presentation: { connectedAccountLabel: null, machineDisplayName: 'Development' } },
            })).then(value => { result = value; });
            await vi.waitFor(() => expect(effects, JSON.stringify(result)).toBe(1));
            await vi.waitFor(() => expect(screen.findByTestId('plugin-surface-approval-pending')).not.toBeNull());
            // This file's Item stub keeps its trailing control as a prop: press the row's own Review control.
            const openApproval = screen.findByTestId('plugin-surface-approval-pending')!.props.rightElement as
                React.ReactElement<{ testID: string; onPress: () => void }>;
            expect(openApproval.props.testID).toBe('plugin-surface-approval-pending.open');
            await act(async () => { openApproval.props.onPress(); });
            visible = false;
            await screen.update(render(model));
            expect(context.signal.aborted).toBe(false);
            await act(async () => { approval.resolve(); await pending; });
            visible = true;
            await screen.update(render(model));
            const composers = routerPushes.filter((route): route is { pathname: '/new'; params: { draftId: string } } =>
                typeof route === 'object' && route !== null && 'pathname' in route && route.pathname === '/new');
            expect(composers).toHaveLength(1);
            expect(readNewSessionDraftFromRepository({ scope: pluginSurfaceAccountLifetime.value!.scope, draftId: composers[0]!.params.draftId }))
                .toMatchObject({ input: 'Review PR #42', selectedPath: '/workspaces/review-final' });
            expect(effects).toBe(1);
            await screen.unmount();
            expect(context.signal.aborted).toBe(true);
        } finally { approval.resolve(); preparationRpc.answer = null; }
    });

    it('keeps singleton page mount identity shared when hosted in distinct workspace tabs', async () => {
        for (const tabId of ['tab-notes-a', 'tab-notes-b']) {
            await renderPage({
                wrap: (children) => (
                    <DestinationInstanceHost
                        tabId={tabId}
                        ref={{ kind: `plugin:${NOTES_PLUGIN_ID}:notes`, params: { pluginId: NOTES_PLUGIN_ID, localId: 'notes' } }}
                        pathname={NOTES_PAGE_PATH}
                        focused={tabId === 'tab-notes-a'}
                        visible
                        navigation={{ push: () => {}, replace: () => {}, back: () => {} }}
                    >
                        {children}
                    </DestinationInstanceHost>
                ),
            });
            expect(readRenderContext().surface.mount).toEqual({
                kind: 'destination',
                destination: { pluginId: NOTES_PLUGIN_ID, localId: 'notes' },
                container: 'appPage',
            });
        }
        expect(normalizePluginUiDestinationBindingV1({
            pluginId: NOTES_PLUGIN_ID,
            destinationId: 'notes',
            rendererId: 'notes-renderer',
            container: 'appPage',
            target: { kind: 'app' },
            instancePolicy: 'multiple',
        })).toBeNull();
    });

    it('acquires an installed page missing from the settled App Shell projection', async () => {
        const { PluginAppPageScreen } = await import('./PluginAppPageScreen');
        const { AppShellPluginUiProjectionValueProvider } = await import('./AppShellPluginUiProjection');
        const { mountedPluginUiSections } = await import('@/sync/domains/plugins/ui/projectionSections');
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const { flushHookEffects } = await import('@/dev/testkit');
        const lifetime = pluginSurfaceAccountLifetime.value!;
        const machine = { ...storage.getState().machines['machine-1']!, activeAt: Date.now() };
        await publishMachineInventoryForTest(lifetime.scope, [machine]);
        replacePluginAccountAvailabilityProjection({
            scope: lifetime.scope,
            snapshot: {
                availabilityCursor: 2,
                intentReads: [],
                snapshots: [],
                materializations: [{
                    serverIdentityId: 'srv_account_one', machineId: machine.id,
                    materializationId: 'notes-install', pluginId: NOTES_PLUGIN_ID, version: '1.0.0',
                    sourceClass: 'localPath', portableRelease: false, uiArtifacts: [],
                    enabled: true, trustState: 'trusted', observedAt: 1,
                }],
            },
        });
        const unrelatedModel = composeAppProjection(daemonProjection({
            primaryPage: { pluginId: JOURNAL_PLUGIN_ID, localId: 'journal', label: 'Journal' },
        }));
        await renderScreen(
            <AppShellPluginUiProjectionValueProvider value={{
                pluginUiProjection: unrelatedModel, pluginBrowserProjection: null,
                phase: 'current', hasEstablishingMembers: false, interactionEnabled: true,
                machineId: machine.id, serverId: lifetime.scope.serverId, platform: 'web',
                accountLifetime: lifetime, clientExecutableActivation: { status: 'ready' },
                reloadClientExecutables: () => {}, reloadConnectedAccountProjection: () => {},
            }}>
                <PluginAppPageScreen pluginId={NOTES_PLUGIN_ID} localId="notes" subPath="" />
            </AppShellPluginUiProjectionValueProvider>,
        );
        await flushHookEffects();
        expect(contributionProjectionDescribeMock).toHaveBeenCalledWith(
            machine.id, expect.objectContaining({ sectionDemand: [...mountedPluginUiSections(NOTES_PLUGIN_ID)] }),
        );
    });

    it('explains why a cold page is unavailable when its installed Machine is offline', async () => {
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const lifetime = pluginSurfaceAccountLifetime.value!;
        const installedMachine = createMachineFixture({ id: 'notes-machine', active: false, activeAt: 0 });
        const otherMachine = createMachineFixture({ id: 'other-machine', active: true, activeAt: Date.now() });
        await publishMachineInventoryForTest(lifetime.scope, [installedMachine, otherMachine]);
        replacePluginAccountAvailabilityProjection({ scope: lifetime.scope, snapshot: {
            availabilityCursor: 2, intentReads: [], snapshots: [], materializations: [{
                serverIdentityId: 'srv_account_one', machineId: installedMachine.id, materializationId: 'notes-install',
                pluginId: NOTES_PLUGIN_ID, version: '1.0.0', sourceClass: 'localPath', portableRelease: false,
                uiArtifacts: [], enabled: true, trustState: 'trusted', observedAt: 1,
            }],
        } });

        const screen = await renderPage({ projection: daemonProjection({
            machineId: otherMachine.id,
            primaryPage: { pluginId: JOURNAL_PLUGIN_ID, localId: 'journal', label: 'Journal' },
        }) });

        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeTruthy();
        expect(screen.getTextContent()).toContain('pluginSurfaces.state.offline.titleNothingLoaded');
    });

    it('keeps a restored deep link pending until the app projection has described its exact page', async () => {
        const { PluginAppPageScreen } = await import('./PluginAppPageScreen');
        const { AppShellPluginUiProjectionValueProvider } = await import('./AppShellPluginUiProjection');
        // The Machine the union says still owes Notes has Notes installed.
        replacePluginAccountAvailabilityProjection({ scope: pluginSurfaceAccountLifetime.value!.scope, snapshot: {
            availabilityCursor: 2, intentReads: [], snapshots: [], materializations: [{
                serverIdentityId: 'srv_account_one', machineId: 'machine-1', materializationId: 'notes-install',
                pluginId: NOTES_PLUGIN_ID, version: '1.0.0', sourceClass: 'localPath', portableRelease: false,
                uiArtifacts: [], enabled: true, trustState: 'trusted', observedAt: 1,
            }] } });

        const screen = await renderScreen(
            <AppShellPluginUiProjectionValueProvider
                value={{
                    pluginUiProjection: EMPTY_PLUGIN_UI_PROJECTION,
                    pluginBrowserProjection: null,
                    phase: 'current',
                    hasEstablishingMembers: true,
                    establishingExecutionTargetsByPluginId: {
                        [NOTES_PLUGIN_ID]: [{ serverIdentityId: 'srv_account_one', machineId: 'machine-1' }],
                    },
                    interactionEnabled: true,
                    machineId: null,
                    serverId: null,
                    platform: 'web',
                    accountLifetime: captureActiveServerAccountScopeLifetime(), clientExecutableActivation: { status: 'establishing' },
                    reloadClientExecutables: () => {},
                    reloadConnectedAccountProjection: () => {},
                }}
            >
                <PluginAppPageScreen
                    pluginId={NOTES_PLUGIN_ID}
                    localId="notes"
                    subPath="work/ideas.md"
                />
            </AppShellPluginUiProjectionValueProvider>,
        );

        // The route is already user intent. An unpopulated establishment
        // snapshot must not collapse it to the current-missing tombstone.
        expect(screen.findByTestId('plugin-app-page-establishing')).toBeTruthy();
        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeNull();
        expect(reactNativeSurfaceProps).toHaveLength(0);
    });

    it('reserves the saved details width on the first frame of a cold detail route with a pending catalog', async () => {
        const { Dimensions } = await import('react-native');
        const window = vi.spyOn(Dimensions, 'get').mockReturnValue({ width: 1440, height: 900, scale: 1, fontScale: 1 });
        const { PluginAppPageScreen } = await import('./PluginAppPageScreen');
        const { AppShellPluginUiProjectionValueProvider } = await import('./AppShellPluginUiProjection');
        const { MultiPaneHostWithBottom } = await import('@/components/ui/panels/MultiPaneHostWithBottom');
        const { readPaneGeometry, writePaneGeometry } = await import('@/sync/domains/state/paneGeometryUiState');
        const detailsPaneWidthPx = 610;
        const previousWidth = readPaneGeometry('detailsPaneWidthPx');
        const previousSettings = storage.getState().localSettings;
        storage.setState({ localSettings: { ...previousSettings, uiMultiPanePanelsEnabled: true } });
        const selectedEntry = buildTriageEntryRouteSegmentV1({
            source: { pluginId: 'happier.scm.forge.github', localId: 'pull-requests' },
            kindId: 'pull-request', collisionScope: 'repository', entryId: '4',
        });
        try {
            writePaneGeometry('detailsPaneWidthPx', detailsPaneWidthPx);
            const screen = await renderScreen(
                <AppPaneProvider>
                    <AppShellPluginUiProjectionValueProvider value={{
                        pluginUiProjection: EMPTY_PLUGIN_UI_PROJECTION, pluginBrowserProjection: null,
                        phase: 'establishing', interactionEnabled: false, machineId: null, serverId: null, platform: 'web',
                        accountCensusPending: true,
                        accountLifetime: captureActiveServerAccountScopeLifetime(), clientExecutableActivation: { status: 'establishing' },
                        reloadClientExecutables: () => {}, reloadConnectedAccountProjection: () => {},
                    }}>
                        <PluginAppPageScreen pluginId="happier.triage" localId="triage" subPath={`sv,assigned/${selectedEntry}`} />
                    </AppShellPluginUiProjectionValueProvider>
                </AppPaneProvider>,
            );
            expect(screen.findByTestId('plugin-app-page-establishing')).toBeTruthy();
            expect(screen.findByTestId('plugin-app-page-loading-loading-skeleton')).toBeTruthy();
            expect(screen.findByTestId('plugin-app-page-loading-toolbar-search')).toBeTruthy();
            expect(screen.findByTestId('plugin-app-page-loading-detail-skeleton')).toBeTruthy();
            const pane = screen.findByType<typeof MultiPaneHostWithBottom>(MultiPaneHostWithBottom);
            expect(pane.props.layout.details).toBe('docked');
            expect(pane.props.detailsDockWidthPx).toBe(detailsPaneWidthPx);
            expect(reactNativeSurfaceProps).toHaveLength(0);
            await screen.unmount();
        } finally {
            writePaneGeometry('detailsPaneWidthPx', previousWidth);
            storage.setState({ localSettings: previousSettings });
            window.mockRestore();
        }
    });

    it('keeps a cold restored page pending through a held Profile read, then settles on failure', async () => {
        const response = Response.json({ error: 'forbidden' }, { status: 403 });
        const { PluginAppPageScreen } = await import('./PluginAppPageScreen');
        const { AppShellPluginUiProjectionValueProvider } = await import('./AppShellPluginUiProjection');
        const { disconnectActiveServerConnection, restoreConnectionToActiveServer,
            isColdActiveServerRestorePending } = await import(
            '@/sync/runtime/orchestration/connectionManager'
        );
        const renderer = await import('react-test-renderer');
        pageRequestPaths = [];
        await disconnectActiveServerConnection();
        const releaseEncryptionRead = deferPageAccountEncryptionRead();
        const profileAnswer = createDeferred<Response>();
        pageProfileRead = profileAnswer.promise;
        const restore = restoreConnectionToActiveServer(pageConnection!.credentials);
        let tree: import('react-test-renderer').ReactTestRenderer | null = null;
        const hasTestId = (testID: string) => tree?.root.findAll((node) => node.props.testID === testID).length !== 0;
        try {
            expect(isColdActiveServerRestorePending()).toBe(true);
            renderer.act(() => { tree = renderer.create(
                <AppShellPluginUiProjectionValueProvider value={{
                    pluginUiProjection: EMPTY_PLUGIN_UI_PROJECTION,
                    pluginBrowserProjection: null,
                    phase: 'unavailable',
                    interactionEnabled: false,
                    machineId: null,
                    serverId: null,
                    platform: 'web',
                    accountLifetime: null,
                    clientExecutableActivation: { status: 'establishing' },
                    reloadClientExecutables: () => {},
                    reloadConnectedAccountProjection: () => {},
                }}>
                    <PluginAppPageScreen pluginId={NOTES_PLUGIN_ID} localId="notes" subPath="" />
                </AppShellPluginUiProjectionValueProvider>,
            ); });
            expect(isColdActiveServerRestorePending()).toBe(true);
            expect(hasTestId('plugin-app-page-establishing')).toBe(true);
            expect(hasTestId('plugin-app-page-unavailable')).toBe(false);

            releaseEncryptionRead();
            await renderer.act(async () => { await restore; });
            expect(isColdActiveServerRestorePending()).toBe(false);
            expect(storage.getState().isDataReady).toBe(false);
            expect(hasTestId('plugin-app-page-establishing')).toBe(true);
            expect(hasTestId('plugin-app-page-unavailable')).toBe(false);

            await vi.waitFor(() => expect(pageRequestPaths,
                `requests: ${pageRequestPaths.join(', ')}`).toContain('/v1/account/profile'), { timeout: 5000 });
            profileAnswer.resolve(response);
            await vi.waitFor(() => expect(storage.getState().isDataReady,
                `requests: ${pageRequestPaths.join(', ')}`).toBe(true), { timeout: 5000 });
            expect(hasTestId('plugin-app-page-establishing')).toBe(false);
            expect(hasTestId('plugin-app-page-unavailable')).toBe(true);
        } finally {
            releaseEncryptionRead();
            profileAnswer.resolve(response);
            await restore.catch(() => undefined);
            pageProfileRead = null;
            if (tree) renderer.act(() => { tree?.unmount(); });
        }
    });

    it('does not mark core ready when Settings fails before the held Profile first attempt', async () => {
        const { disconnectActiveServerConnection, restoreConnectionToActiveServer } = await import(
            '@/sync/runtime/orchestration/connectionManager'
        );
        await disconnectActiveServerConnection();
        const releaseEncryptionRead = deferPageAccountEncryptionRead();
        const profileAnswer = createDeferred<Response>();
        pageProfileRead = profileAnswer.promise;
        pageSettingsStatus = 403;
        pageRequestPaths = [];
        const restore = restoreConnectionToActiveServer(pageConnection!.credentials);
        try {
            releaseEncryptionRead();
            await restore;
            await vi.waitFor(() => expect(pageRequestPaths).toContain('/v2/account/settings'), { timeout: 5000 });
            await vi.waitFor(() => expect(storage.getState().syncError).not.toBeNull(), { timeout: 5000 });
            expect(pageRequestPaths).toContain('/v1/account/profile');
            expect(storage.getState().isDataReady).toBe(false);
        } finally {
            releaseEncryptionRead();
            profileAnswer.resolve(Response.json({ error: 'forbidden' }, { status: 403 }));
            await restore.catch(() => undefined);
            pageProfileRead = null;
        }
    });

    it('preserves the catalog refusal when a direct-linked page cannot be described', async () => {
        const { PluginAppPageScreen } = await import('./PluginAppPageScreen');
        const { AppShellPluginUiProjectionValueProvider } = await import('./AppShellPluginUiProjection');
        const projection = unionPluginUiProjections([{
            machineId: 'machine-1',
            serverId: 'server-1',
            projection: null,
            phase: 'unavailable',
            unavailableReasonCode: 'plugin_daemon_unsupported',
            interactionEnabled: false,
        }]);
        const screen = await renderScreen(
            <AppShellPluginUiProjectionValueProvider value={{
                ...projection, pluginBrowserProjection: null, platform: 'web',
                accountLifetime: captureActiveServerAccountScopeLifetime(),
                clientExecutableActivation: { status: 'ready' },
                reloadClientExecutables: () => {}, reloadConnectedAccountProjection: () => {},
            }}>
                <PluginAppPageScreen pluginId={NOTES_PLUGIN_ID} localId="notes" subPath="" />
            </AppShellPluginUiProjectionValueProvider>,
        );

        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeTruthy();
        expect(screen.findByTestId('plugin-app-page-unavailable-diagnostic-plugin_daemon_unsupported')).toBeTruthy();
        expect(screen.findByTestId('plugin-app-page-unavailable-action')).toBeNull();
        expect(reactNativeSurfaceProps).toHaveLength(0);
    });

    it('presents a page-bound openSurface header Action through the canonical page destination handler', async () => {
        await renderPage({
            projection: daemonProjection({
                headerActions: [{
                    id: 'open-notes',
                    title: 'Open notes',
                    icon: 'action',
                    command: {
                        kind: 'openSurface',
                        destination: { pluginId: NOTES_PLUGIN_ID, localId: 'notes' },
                        input: { source: 'page-header' },
                    },
                }],
            }),
        });

        const headerRight = stackOptions.at(-1)?.headerRight;
        expect(typeof headerRight).toBe('function');
        expect(React.isValidElement((headerRight as () => React.ReactElement)())).toBe(true);
    });

    it('opens a contextual Review page through its full page header Action owner', async () => {
        const projection = composeAppProjection(daemonProjection({ reviewContext: true, reviewCompanion: true,
            headerActions: [{ id: 'open-notes', title: 'Open notes', command: { kind: 'openSurface',
                destination: { pluginId: NOTES_PLUGIN_ID, localId: 'notes' }, input: { source: 'header' } } }] }));
        const closed = await createPageRenderer({ reviewId: 'review-1', reviewPageSelected: false });
        const screen = await renderScreen(closed(projection));
        expect(reactNativeSurfaceProps).toHaveLength(0);
        const opened = await createPageRenderer({ reviewId: 'review-1', subPath: 'findings', reviewCompanion: true });
        await screen.update(opened(projection));
        expect(readRenderContext().surface.mount.review).toEqual({ kind: 'page', reviewId: 'review-1' });
        await screen.pressByTestIdAsync('plugin-app-page-header-action:open-notes');
        expect(routerPushes).toContain('/reviews/review-1?serverId=server-1&pluginId=acme.notes&localId=notes');
        const pageContext = readRenderContext();
        const { act } = await import('react-test-renderer');
        await act(async () => { await pageContext.hostApi.setPageNavigation({ pageKind: { pluginId: NOTES_PLUGIN_ID, localId: 'notes' },
            value: 'overview', items: [{ value: 'overview', title: 'Overview', kind: 'page', phonePlacement: 'bar' },
                { value: 'companion', title: 'Notes', kind: 'companion', companion: { pluginId: NOTES_PLUGIN_ID, localId: 'notes-companion' }, phonePlacement: 'bar' }] }); });
        await vi.waitFor(() => expect(reactNativeSurfaceProps.some(value => {
            const context = (value as { renderContext: RenderContext }).renderContext;
            return context.surface.mount.kind === 'destination' && context.surface.mount.destination.localId === 'notes-companion';
        })).toBe(true));
        const companion = reactNativeSurfaceProps.map(value => (value as { renderContext: RenderContext }).renderContext)
            .filter(context => context.surface.mount.kind === 'destination' && context.surface.mount.destination.localId === 'notes-companion').at(-1)!;
        expect(companion.surface.mount.review).toEqual({ kind: 'page', reviewId: 'review-1' });
        expect(companion.surface.openedFrom).toMatchObject({ review: { kind: 'page', reviewId: 'review-1' }, subPath: 'findings' });
        await screen.unmount();
    });

    it('shows the canonical unavailable page when a selected Review page belongs to another Home', async () => {
        const screen = await renderPage({ reviewId: 'review-1', reviewServerId: 'another-home',
            projection: daemonProjection({ reviewContext: true }) });
        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeTruthy();
        expect(reactNativeSurfaceProps).toHaveLength(0);
        await screen.unmount();
    });

    it('keeps the Review in place when its selected page belongs to a removed plugin', async () => {
        const screen = await renderPage({ reviewId: 'review-1', pluginId: 'acme.removed',
            projection: daemonProjection({ reviewContext: true }) });
        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeTruthy();
        expect(screen.findByTestId('plugin-app-page-not-found')).toBeNull();
        await screen.unmount();
    });

    it('binds page-header Action dispatch to the mounted Account lifetime', async () => {
        await renderPage({
            projection: daemonProjection({
                headerActions: [{
                    id: 'refresh-notes',
                    title: 'Refresh notes',
                    icon: 'action',
                    command: {
                        kind: 'executeAction',
                        action: { pluginId: NOTES_PLUGIN_ID, localId: 'refresh' },
                    },
                }],
            }),
        });

        const headerRight = stackOptions.at(-1)?.headerRight;
        expect(typeof headerRight).toBe('function');
        const { PluginPageHeaderActions: PluginAppPageHeaderActions } = await import('@/components/plugins/pages/pluginPageHeaderActions');
        const headerScreen = await renderScreen((headerRight as () => React.ReactElement)());
        const header = headerScreen.root.findByType(PluginAppPageHeaderActions);
        expect(header.props.signal?.aborted).toBe(false);
        expect(header.props.isCurrent?.()).toBe(true);

        const { act } = await import('react-test-renderer');
        await act(async () => {
            retireActiveServerAccountScopeLifetime();
        });

        expect(header.props.signal?.aborted).toBe(true);
        expect(header.props.isCurrent?.()).toBe(false);
    });

    it('keeps a page-bound Action enabled from its exact selected origin when the app union has no coarse machine', async () => {
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const machine = storage.getState().machines['machine-1']!;
        await publishMachineInventoryForTest(pluginSurfaceAccountLifetime.value!.scope, [{ ...machine, activeAt: Date.now() }]);
        await renderPage({
            machineId: null,
            serverId: null,
            projection: daemonProjection({
                headerActions: [{
                    id: 'refresh-notes',
                    title: 'Refresh notes',
                    icon: 'action',
                    command: {
                        kind: 'executeAction',
                        action: { pluginId: NOTES_PLUGIN_ID, localId: 'refresh' },
                    },
                }],
            }),
        });

        const headerRight = stackOptions.at(-1)?.headerRight;
        expect(typeof headerRight).toBe('function');
        const header = (headerRight as () => React.ReactElement)();
        const headerScreen = await renderScreen(header);
        const action = headerScreen.findByTestId('plugin-app-page-header-action:refresh-notes');

        await vi.waitFor(() => expect(action?.props.disabled).toBe(false));
    });

    it('runs a declarative page button on the Machine that supplies its daemon Action', async () => {
        routerLocation.pathname = NOTES_PAGE_PATH;
        const { createStablePluginDeclarativeModel } = await import('@happier-dev/protocol/plugins/contributions/ui');
        const { mergeInstalledPluginUiProjections } = await import('@/sync/domains/plugins/ui/projectionUnion');
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const { createPlainMachineRowFixture } = await import('@/dev/testkit/fixtures/machineFixtures');
        const machine = storage.getState().machines['machine-1']!;
        const scope = pluginSurfaceAccountLifetime.value!.scope;
        const { access } = createPlainMachineRowFixture({ id: machine.id, accountId: scope.accountId });
        await publishMachineInventoryForTest(scope, [{ ...machine, access, activeAt: Date.now() }]);
        replacePluginAccountAvailabilityProjection({ scope, snapshot: {
            availabilityCursor: 2, intentReads: [], snapshots: [], materializations: [{
                serverIdentityId: 'srv_account_one', machineId: machine.id, materializationId: 'notes-install',
                pluginId: NOTES_PLUGIN_ID, version: '1.0.0', sourceClass: 'localPath', portableRelease: false,
                uiArtifacts: [], enabled: true, trustState: 'trusted', observedAt: 1,
            }],
        } });
        const wire = PluginProjectionV2Schema.parse(daemonProjection({ withoutContributionPoints: true }));
        const qualifiedActionId = `${NOTES_PLUGIN_ID}/refresh`;
        const key = `surfacePlacement:${NOTES_PLUGIN_ID}:notes`;
        const placement = wire.familiesById.pluginUi!.entriesById[key]!;
        const model = (occurrenceId?: string) => createStablePluginDeclarativeModel({
            pluginId: NOTES_PLUGIN_ID,
            occurrenceId,
            renderer: { id: 'notes-renderer', kind: 'declarative', root: {
                kind: 'group', title: 'Notebook', children: [
                    { kind: 'action', action: 'refresh', label: 'Refresh notes', input: { note: 'hello' } },
                ],
            } },
            settings: [],
            actions: [{ pluginId: NOTES_PLUGIN_ID, localId: 'refresh' }],
            availability: { visible: true, enabledActions: { [qualifiedActionId]: occurrenceId !== undefined } },
        });
        const renderer = { kind: 'declarative', contributionId: 'notes-renderer' } as const;
        Object.assign(placement, { renderer: { ...renderer, model: model(wire.installedPackagesById[NOTES_PLUGIN_ID]!.occurrenceId) } });
        delete wire.familiesById.pluginUi!.entriesById[`reactNativeBundle:${NOTES_PLUGIN_ID}:notes-renderer`];
        contributionProjectionDescribeMock.mockResolvedValue({ protocolVersion: 1, projection: wire });
        const execute = vi.fn(async (_machineId: string, _payload: unknown) => ({ ok: true, result: null }));
        preparationRpc.answer = async (method, payload, machineId) => {
            if (method === RPC_METHODS.DAEMON_PLUGIN_ACTION_SCHEMAS_READ) return { ok: true, inputSchema: { type: 'object' } };
            if (method === RPC_METHODS.DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_EXECUTE) return execute(machineId, payload);
            throw new Error(`Unexpected action RPC: ${method}`);
        };
        const live = composeAppProjection(wire);
        const installed = normalizePluginUiProjection(PluginProjectionV2Schema.parse(wire));
        const declaration = installed.surfacePlacementsById[key]!;
        const projection = mergeInstalledPluginUiProjections([{
            ...installed,
            generation: null,
            surfacePlacementsById: { [key]: {
                ...declaration, occurrenceId: undefined, hostSupplies: [], renderer: { ...renderer, model: model() },
            } },
        }], live)!;
        const render = await createPageRenderer({ machineId: null, serverId: null });
        const screen = await renderScreen(render(projection));
        const buttonId = `plugin-declarative-action:${qualifiedActionId}`;
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('Notebook'));
        await vi.waitFor(() => expect(
            screen.findByTestId(buttonId)?.props.disabled,
            screen.getTextContent(),
        ).toBe(false));
        await screen.pressByTestIdAsync(buttonId);
        await vi.waitFor(() => expect(execute).toHaveBeenCalledWith(machine.id, expect.objectContaining({
            qualifiedActionId, input: { note: 'hello' },
        })));
    });

    it('mounts a page of a plugin without contribution points without a second request', async () => {
        // The page's Machine is a fresh census row: its own installation's custody stamps the empty snapshot.
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const machine = storage.getState().machines['machine-1']!;
        await publishMachineInventoryForTest(pluginSurfaceAccountLifetime.value!.scope, [{ ...machine, activeAt: Date.now() }]);
        await renderPage({ projection: daemonProjection({ withoutContributionPoints: true }) });

        const context = readRenderContext();
        expect(context.plugin.id).toBe(NOTES_PLUGIN_ID);
        // The catalog row already says there is nothing to admit, so the
        // snapshot is empty by definition and no target read is issued.
        expect(context.surface.targetedContributions).toMatchObject({
            target: { pluginId: NOTES_PLUGIN_ID, occurrenceId: `${NOTES_PLUGIN_ID}-generation-9` },
            points: [],
        });
        expect(targetedContributionsReadMock).not.toHaveBeenCalled();
    });

    it('mounts the declared page at its root with one header execution chip and no duplicate body chip', () => withPopoverWebGlobals(async () => {
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const machine = storage.getState().machines['machine-1']!;
        await publishMachineInventoryForTest(pluginSurfaceAccountLifetime.value!.scope, [{ ...machine, activeAt: Date.now() }]);
        const screen = await renderPage();
        expect(screen.findByTestId('plugin-surface-execution.chip')).toBeNull();
        const headerRight = stackOptions.at(-1)?.headerRight;
        const header = await renderScreen((headerRight as () => React.ReactElement)());
        expect(header.findByTestId('plugin-page-execution.chip')).not.toBeNull();

        await vi.waitFor(() => expect(readRenderContext().surface.targetedContributions).toBeDefined());

        const context = readRenderContext();
        const mountedSurface = reactNativeSurfaceInstanceRefs.at(-1);
        const selectedOrigins = readMachineAdministrationTargetPreferencesFixture();
        // The page builds its header controls in its own tree (1f1860cd936): the fixture composes them in the page's
        // root, so the chip the page draws there opens the picker in the page's presentation lifetime.
        await screen.pressByTestIdAsync('plugin-page-execution.chip');
        expect(screen.findHostByTestId('plugin-page-execution.picker-list')).not.toBeNull();
        expect(screen.findByTestId('plugin-app-page-loading')).toBeNull();
        expect(readRenderContext().hostApi).toBe(context.hostApi);
        expect(readRenderContext().signal.aborted).toBe(false);
        await screen.pressByTestIdAsync('plugin-page-execution.chip');
        const chip = screen.findHostByTestId('plugin-page-execution.chip');
        expect(chip?.props.accessibilityState?.expanded ?? chip?.props['aria-expanded']).toBe(false);
        expect(reactNativeSurfaceInstanceRefs.at(-1)).toBe(mountedSurface);
        // The reader projects the scoped preferences (dd4c4b2e865): opening and closing the picker chose nothing.
        expect(readMachineAdministrationTargetPreferencesFixture()).toEqual(selectedOrigins);
        expect(context.plugin.id).toBe(NOTES_PLUGIN_ID);
        expect(context.surface.mount).toEqual({
            kind: 'destination',
            destination: { pluginId: NOTES_PLUGIN_ID, localId: 'notes' },
            container: 'appPage',
        });
        expect(context).not.toHaveProperty('view');
        expect(context.surface.target).toEqual({ kind: 'app' });
        // The mount reads only its target slice, naming the plugin; the
        // daemon tags the answer with its current occurrence.
        expect(targetedContributionsReadMock).toHaveBeenCalledWith('machine-1', expect.objectContaining({
            serverId: 'server-1',
            pluginId: NOTES_PLUGIN_ID,
        }));
        expect(contributionProjectionDescribeMock).not.toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ mountedTarget: expect.anything() }),
        );
        expect(context.surface.targetedContributions).toEqual({
            target: {
                pluginId: NOTES_PLUGIN_ID,
                occurrenceId: `${NOTES_PLUGIN_ID}-generation-9`,
                sourceCustody: {
                    kind: 'bundled_first_party',
                    packagedRuntime: {
                        kind: 'cli_version_root',
                        versionRootId: 'plugin-app-page-fixture-root',
                    },
                },
            },
            points: [],
        });
        expect(context.subPath).toBe('');
    }, pagePopoverWebGlobals()));

    it('leaves a canvas page the only header, and lets it draw the host Machine chip and open its picker', () => withPopoverWebGlobals(async () => {
        const { publishMachineInventoryForTest } = await import('@/dev/testkit/harness/machinePresence');
        const machine = storage.getState().machines['machine-1']!;
        await publishMachineInventoryForTest(pluginSurfaceAccountLifetime.value!.scope, [{ ...machine, activeAt: Date.now() }]);
        const screen = await renderPage({ projection: daemonProjection({ headerStyle: 'canvas' }) });
        await vi.waitFor(() => expect(readRenderContext().surface.page?.machine?.label).toBeTruthy());

        // No host header row, so no second Back, title or Machine chip above the page's own header.
        expect(stackOptions.at(-1)?.headerShown).toBe(false);
        expect(screen.findByTestId('plugin-page-execution.chip')).toBeNull();
        const hostApi = readRenderContext().hostApi;
        expect(hostApi.version().methods).toContain('openPageMachinePicker');
        const mountedSurface = reactNativeSurfaceInstanceRefs.at(-1);
        await hostApi.openPageMachinePicker!({ anchor: { x: 900, y: 12, width: 160, height: 32 } });
        await vi.waitFor(() => expect(screen.findHostByTestId('plugin-page-execution.picker-list')).not.toBeNull());
        expect(reactNativeSurfaceInstanceRefs.at(-1)).toBe(mountedSurface);
    }, pagePopoverWebGlobals()));

    it('keeps a canvas page header clear of the phone Side Chat launcher by the host\u2019s reserve, and asks nothing without one', async () => {
        const { SideChatLauncherReserveContext } = await import('@/components/sessions/sideChat/sideChatLauncherReserve');
        await renderPage({ projection: daemonProjection({ headerStyle: 'canvas' }),
            wrap: children => <SideChatLauncherReserveContext.Provider value={52}>{children}</SideChatLauncherReserveContext.Provider> });
        await vi.waitFor(() => expect(readRenderContext().surface.page?.headerEndInsetPx).toBe(52));
    });

    it('asks no header room of a canvas page when the host places no Side Chat launcher over it', async () => {
        await renderPage({ projection: daemonProjection({ headerStyle: 'canvas' }) });
        await vi.waitFor(() => expect(readRenderContext().surface.page).toBeDefined());
        expect(readRenderContext().surface.page?.headerEndInsetPx).toBeUndefined();
    });

    it('gives a canvas page the host header\u2019s Back over a detail it pushed, and none on its own place', async () => {
        const { act } = await import('react-test-renderer');
        const { NavigationContext } = await import('expo-router/build/react-navigation/native/index');
        const { createNavigationPropMock } = await import('@/dev/testkit/mocks/reactNavigation');
        const goBack = vi.fn();
        const stack = createNavigationPropMock({ canGoBack: () => true, goBack });
        routerLocation.pathname = `${NOTES_PAGE_PATH}/entries`;
        await renderPage({ projection: daemonProjection({ headerStyle: 'canvas' }), subPath: 'entries',
            wrap: children => <NavigationContext.Provider value={stack}>{children}</NavigationContext.Provider> });
        await vi.waitFor(() => expect(readRenderContext().surface.page).toBeDefined());
        // Its own place, wherever its lens moved the location, is a main screen: the host header draws no Back there.
        expect(readRenderContext().surface.page?.back).toBeUndefined();

        await act(async () => {
            await readRenderContext().hostApi.replacePageLocation('entries/7', { backLocation: 'entries' });
        });
        await vi.waitFor(() => expect(readRenderContext().surface.page?.back).toBe(true));
        const hostApi = readRenderContext().hostApi;
        expect(hostApi.version().methods).toContain('pageBack');
        await hostApi.pageBack!();
        expect(goBack).toHaveBeenCalledOnce();
        expect(routerReplacements).toEqual([]);
    });

    it('offers a canvas page no Back on its rail route with nothing under it, as the host header draws none', async () => {
        routerLocation.pathname = NOTES_PAGE_PATH;
        await renderPage({ projection: daemonProjection({ headerStyle: 'canvas' }) });
        await vi.waitFor(() => expect(readRenderContext().surface.page).toBeDefined());
        expect(readRenderContext().surface.page?.back).toBeUndefined();
        await expect(readRenderContext().hostApi.pageBack!()).rejects.toMatchObject({ code: 'unavailable' });
        expect(routerBack).not.toHaveBeenCalled();
    });

    it('gives a phone canvas page opened over another screen its tab\u2019s Back at its own place, and none on a wide screen', async () => {
        // A main screen is left through the tab bar (owner 11-10); a phone canvas page claims the bottom and has
        // none, so opened over another screen (a Project's Studio) it takes the tab's Back, as the hosted header would.
        const { Dimensions } = await import('react-native');
        const { AuthProvider } = await import('@/auth/context/AuthContext');
        const back = vi.fn();
        const wrap = (phone: boolean) => (children: React.ReactNode) => (
            <AuthProvider initialCredentials={pageConnection!.credentials}>
            <DestinationInstanceHost tabId="studio-over-project" ref={{ kind: `plugin:${NOTES_PLUGIN_ID}:notes`, params: {} }}
                pathname={NOTES_PAGE_PATH} phone={phone} focused visible
                navigation={{ push() {}, replace() {}, back, canGoBack: () => true }}>
                {children}
            </DestinationInstanceHost>
            </AuthProvider>
        );
        routerLocation.pathname = NOTES_PAGE_PATH;
        const wide = await renderPage({ projection: daemonProjection({ headerStyle: 'canvas' }), wrap: wrap(false) });
        await vi.waitFor(() => expect(readRenderContext().surface.page).toBeDefined());
        expect(readRenderContext().surface.page?.back).toBeUndefined();
        await wide.unmount();

        const window = vi.spyOn(Dimensions, 'get').mockReturnValue({ width: 390, height: 844, scale: 1, fontScale: 1 });
        try {
            reactNativeSurfaceProps.length = 0;
            await renderPage({ projection: daemonProjection({ headerStyle: 'canvas' }), wrap: wrap(true) });
            await vi.waitFor(() => expect(readRenderContext().surface.page?.back).toBe(true));
            await readRenderContext().hostApi.pageBack!();
            expect(back).toHaveBeenCalledOnce();
            expect(routerBack).not.toHaveBeenCalled();
            expect(routerReplacements).toEqual([]);
        } finally { window.mockRestore(); }
    });

    it('keeps the host header and offers no page Machine chip on an ordinary page', async () => {
        await renderPage();
        await vi.waitFor(() => expect(readRenderContext().surface.page).toBeDefined());
        expect(stackOptions.at(-1)?.headerShown).not.toBe(false);
        expect(readRenderContext().surface.page?.machine).toBeUndefined();
        expect(readRenderContext().hostApi.version().methods).not.toContain('openPageMachinePicker');
        expect(readRenderContext().hostApi.version().methods).not.toContain('pageBack');
        expect(readRenderContext().surface.page?.back).toBeUndefined();
    });

    it('keeps a mounted plugin page through execution availability revalidation', async () => {
        const render = await createPageRenderer();
        const model = pageModel();
        const screen = await renderScreen(render(model));
        try {
            await vi.waitFor(() => expect(reactNativeSurfaceInstanceRefs).not.toHaveLength(0));
            const instance = reactNativeSurfaceInstanceRefs.at(-1);
            const context = readRenderContext();
            const resolving: PluginUiProjectionModel = { ...model, surfacePlacementsById: Object.fromEntries(
                Object.entries(model.surfacePlacementsById).map(([id, placement]) => [id, { ...placement,
                    availability: { state: 'resolving', reason: 'plugin_execution_origin_pending', diagnostics: [] },
                }]),
            ) };
            await screen.update(render(resolving));
            expect(screen.findByTestId('plugin-react-native-surface-proxy')).not.toBeNull();
            expect(context.signal.aborted).toBe(false);
            expect(screen.findByTestId('plugin-surface-unavailable-diagnostic-plugin_execution_origin_pending')).not.toBeNull();
            // The incumbent page is the presentation: revalidating draws no second, page-shaped loading skeleton above it.
            expect(screen.findByTestId('plugin-surface-unavailable')).toBeNull();
            await screen.update(render(model));
            expect(reactNativeSurfaceInstanceRefs.at(-1)).toBe(instance);
            expect(readRenderContext().hostApi).toBe(context.hostApi);
        } finally { await screen.unmount(); }
    });

    it('keeps naming the view its route carries while the page revalidates, before the page settles a location', async () => {
        // Cold load of `…?view=tasks`: the route names the view from the first frame. A page that is briefly not live
        // (its execution origin revalidating) changed no location, so the chrome must not fall back to the page's own
        // name until the plugin settles one (live: "Tasks" → "PRs & Issues" for ~17 s → "Tasks").
        const render = await createPageRenderer({ view: 'tasks' });
        const model = pageModel({ tasksView: true });
        const screen = await renderScreen(render(model));
        try {
            await vi.waitFor(() => expect(stackOptions.at(-1)?.headerTitle).toBe('Tasks'));
            const resolving: PluginUiProjectionModel = { ...model, surfacePlacementsById: Object.fromEntries(
                Object.entries(model.surfacePlacementsById).map(([id, placement]) => [id, { ...placement,
                    availability: { state: 'resolving', reason: 'plugin_execution_origin_pending', diagnostics: [] },
                } satisfies PluginUiProjectionModel['surfacePlacementsById'][string]]),
            ) };
            await screen.update(render(resolving));
            await screen.update(render(model));
            expect(stackOptions.at(-1)?.headerTitle).toBe('Tasks');
        } finally { await screen.unmount(); }
    });

    it('retains execution context in the header when the admitted page is unavailable', async () => {
        const screen = await renderPage({ projection: daemonProjection({ availability: {
            state: 'disabled', reason: 'plugin_disabled', diagnostics: [],
        } }) });
        expect(screen.findByTestId('plugin-app-page-unavailable')).not.toBeNull();
        expect(screen.getTextContent()).toContain('Notes');
        expect(screen.findByTestId('plugin-surface-execution.chip')).toBeNull();
        const headerRight = stackOptions.at(-1)?.headerRight;
        const header = await renderScreen((headerRight as () => React.ReactElement)());
        expect(header.findByTestId('plugin-page-execution.chip')).not.toBeNull();
    });

    it('does not construct a route-local destination binding outside the app target scope', async () => {
        await renderPage({ withTargetNavigation: false });

        expect(readRenderContext().hostApi.version().methods).not.toContain('openSurface');
    });

    it('renders a deep link with the location under the page root', async () => {
        await renderPage({ subPath: 'work/ideas.md' });

        expect(readRenderContext().subPath).toBe('work/ideas.md');
    });

    it('renders localized tombstone copy instead of coercing an invalid deep link to the page root', async () => {
        const screen = await renderPage({ subPath: null });

        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeTruthy();
        expect(screen.getTextContent()).toContain('pluginRuntime.unavailableGeneric');
        expect(screen.getTextContent()).not.toContain('plugin_surface_open_sub_path_invalid');
        expect(reactNativeSurfaceProps).toHaveLength(0);
    });

    it('offers a localized Manage plugin recovery action when the page is missing from the plugin', async () => {
        const screen = await renderPage({ projection: daemonProjection({ omitPage: true }) });

        const action = screen.findByTestId('plugin-app-page-unavailable-action');
        expect(action).toBeTruthy();
        expect(action?.props.accessibilityLabel).toBe('Manage plugin');
        expect(screen.getTextContent()).toContain('Notes');
        expect(screen.getTextContent()).not.toContain(NOTES_PLUGIN_ID);
        expect(stackOptions.at(-1)?.headerTitle).toBe('Notes');
    });

    it('offers no Manage plugin detour for an invalid link, which plugin management cannot fix', async () => {
        const screen = await renderPage({ subPath: null });

        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeTruthy();
        expect(screen.findByTestId('plugin-app-page-unavailable-action')).toBeNull();
    });

    it('keeps page recovery local when one plugin client executable is unavailable', async () => {
        const reloadClientExecutables = vi.fn();
        const screen = await renderPage({
            projection: daemonProjection({ omitPage: true }),
            clientExecutableActivation: { status: 'unavailable', failures: [] },
            reloadClientExecutables,
        });

        const action = screen.findByTestId('plugin-app-page-unavailable-action');
        expect(action?.props.accessibilityLabel).toBe('Manage plugin');
        action?.props.onPress();
        expect(reloadClientExecutables).not.toHaveBeenCalled();
        expect(routerPushes).toEqual([{
            pathname: '/(app)/settings/plugins/[pluginId]',
            params: { pluginId: NOTES_PLUGIN_ID },
        }]);
    });

    it('keeps plugin B interactive when plugin A executable activation failed', async () => {
        await renderPage({
            clientExecutableActivation: {
                status: 'unavailable',
                failures: [{
                    pluginId: 'acme.failed-plugin-a',
                    target: {
                        artifactId: 'failed-runtime',
                        exportName: 'activate',
                        platform: 'web',
                    },
                    executionOrigin: {
                        serverIdentityId: 'srv_failed_a',
                        materializationRef: {
                            pluginId: 'acme.failed-plugin-a',
                            machineId: 'machine-1',
                            materializationId: 'failed-a-install',
                        },
                    },
                    occurrenceId: 'acme-broken-plugin-occurrence-12',
                    code: 'activation_failed',
                }],
            },
        });

        expect(readRenderContext().plugin.id).toBe(NOTES_PLUGIN_ID);
        expect(readRenderContext().signal.aborted).toBe(false);
    });

    it('routes each plugin to its OWN page when both declare the same local id', async () => {
        const projection = daemonProjection({ secondPlugin: true });

        await renderPage({ projection });
        expect(readRenderContext().plugin.id).toBe(NOTES_PLUGIN_ID);

        await renderPage({ pluginId: JOURNAL_PLUGIN_ID, projection });
        expect(readRenderContext().plugin.id).toBe(JOURNAL_PLUGIN_ID);
    });

    it('delivers the launch input a prior openSurface staged, and nothing when there was none', () => withRoutedWebDocument(async () => {
        const PageHost = await loadPageHost();
        const model = pageModel();
        const screen = await renderScreen(<PageHost model={model} />);
        // An open the user started from the catalog carries no argument, and the
        // host must not fabricate one.
        expect(readRenderContext().launchInput).toBeUndefined();
        expect(readRenderContext()).not.toHaveProperty('launch');

        // The real path: a mounted surface opens the page at another location
        // with an argument, and the destination that navigation reaches receives
        // it — the host is not a shared map anyone can write into.
        await openFromMountedPage({ noteId: 'a' }, { subPath: 'work' });
        expect(routerPushes).toEqual([`${NOTES_PAGE_PATH}/work`]);

        routerLocation.pathname = `${NOTES_PAGE_PATH}/work`;
        await screen.update(<PageHost model={model} location={{ subPath: 'work' }} />);

        const context = readRenderContext();
        expect(context.subPath).toBe('work');
        expect(context.launchInput).toEqual({ noteId: 'a' });
        expect(context).toHaveProperty('launch', { kind: 'explicit', input: { noteId: 'a' } });

        // No input still identifies an explicit open. Reload/restoration above
        // carries neither this staged fact nor a fabricated empty input.
        await openFromMountedPage(undefined, { subPath: 'identity-only' });
        routerLocation.pathname = `${NOTES_PAGE_PATH}/identity-only`;
        await screen.update(<PageHost model={model} location={{ subPath: 'identity-only' }} />);
        expect(readRenderContext().launchInput).toBeUndefined();
        expect(readRenderContext()).toHaveProperty('launch', { kind: 'explicit' });
    }));

    it('installs openSurface so the page can navigate its own location through real history', async () => {
        await renderPage();

        const hostApi = readRenderContext().hostApi;
        expect(hostApi.version().methods).toContain('openSurface');

        await hostApi.openSurface('notes', undefined, { subPath: 'work/ideas.md' });
        expect(routerPushes).toEqual([`${NOTES_PAGE_PATH}/work/ideas.md`]);
    });

    it('installs replacePageLocation so an interactive page can change its own location without a history entry', async () => {
        const { act } = await import('react-test-renderer');
        await renderPage();

        const hostApi = readRenderContext().hostApi;
        expect(hostApi.version().methods).toContain('replacePageLocation');

        // An explicit declaration of the mounted page is the route's implicit
        // default view. Replacing that same URL remounts a native page forever
        // when its artifact republishes its current view on every mount.
        await act(async () => {
            await hostApi.replacePageLocation('', { view: 'notes' });
            await hostApi.replacePageLocation('');
            await hostApi.replacePageLocation('', { view: 'notes' });
        });
        expect(routerReplacements).toEqual([]);
        expect(routerPushes).toEqual([]);

        await act(async () => {
            await hostApi.replacePageLocation('', { view: 'tasks' });
            await hostApi.replacePageLocation('', { view: 'notes' });
        });
        expect(routerReplacements).toEqual([`${NOTES_PAGE_PATH}?view=tasks`, NOTES_PAGE_PATH]);
        routerReplacements.length = 0;

        // The page's filter/selection state moved. That is a LOCATION change,
        // not a destination selection: a push here would bury whatever screen
        // the user came from under the page's own interaction trail.
        await act(async () => {
            await expect(hostApi.replacePageLocation('/view/inbox//newest/'))
                .resolves.toEqual({ subPath: 'view/inbox/newest' });
        });
        // The host owns the route: the page is told the canonical location it
        // settled on, which is not the string it asked with.
        expect(routerReplacements).toEqual([`${NOTES_PAGE_PATH}/view/inbox/newest`]);
        expect(routerPushes).toEqual([]);

        // A location outside the page's own namespace is refused before it can
        // become a route, exactly as an open is.
        await act(async () => {
            await expect(hostApi.replacePageLocation('../../settings')).rejects.toThrow();
        });
        expect(routerReplacements).toHaveLength(1);
        expect(routerPushes).toEqual([]);
    });

    it('lets a page consume the device Back once with its declared step and yield on the next press', async () => {
        const journey = await renderBackHistoryPage({ platform: 'android' });
        await journey.openDetail();
        expect(routerPushes).toEqual([`${NOTES_PAGE_PATH}/entries/7`]);

        // First press: the page's own step, not a page exit.
        expect(nativeBack.press()).toBe(true);
        expect(routerBack).toHaveBeenCalledOnce();

        // Second press: the page is out of steps and yields, so ordinary host
        // navigation leaves the page. A participant that stayed armed here
        // would trap the user on a page they cannot Back out of.
        await journey.committedBack();
        expect(nativeBack.press()).toBe(false);
        expect(routerBack).toHaveBeenCalledOnce();
    });

    it('leaves route removal to history after pushing the detail', async () => {
        const { act } = await import('react-test-renderer');
        const { NavigationContext, useNavigation } = await import('expo-router/build/react-navigation/native/index');
        function NavigationProvider({ children }: React.PropsWithChildren): React.ReactElement {
            return <NavigationContext.Provider value={useNavigation()}>{children}</NavigationContext.Provider>;
        }
        const journey = await renderBackHistoryPage({
            platform: 'web',
            wrap: children => <NavigationProvider>{children}</NavigationProvider>,
        });
        await journey.openDetail();
        expect(routerPushes).toEqual([`${NOTES_PAGE_PATH}/entries/7`]);
        await act(async () => { routeRemoval.remove({ type: 'POP' }); });
        expect(routeRemoval.dispatched).toEqual([{ type: 'POP' }]);
        expect(routerReplacements).toEqual([]);
    });

    it('consumes Escape with the page step on desktop and yields when it has none', async () => {
        // Escape is the desktop keyboard's Back and it is deliberately NOT the
        // route participant above: it has to be ordered against overlays,
        // popovers and modals, which only the app's Escape layer stack can do.
        const { act } = await import('react-test-renderer');
        const { dispatchEscapeToLayerStack } = await import('@/keyboard/escape');
        const journey = await renderBackHistoryPage({ platform: 'web' });

        // Nothing declared: the page must not eat a press it cannot act on, or
        // every surface below it stops seeing Escape while a plugin page is up.
        expect(dispatchEscapeToLayerStack({ key: 'Escape' })).toBe(false);

        await journey.openDetail();

        // Escape in a code editor on the page (a database Console) is not a way off the page.
        const editorLine = { tagName: 'DIV', closest: (selector: string) => selector === '[role="textbox"]' ? {} : null };
        expect(dispatchEscapeToLayerStack({ key: 'Escape', target: editorLine })).toBe(false);
        expect(routerBack).not.toHaveBeenCalled();

        await act(async () => { expect(dispatchEscapeToLayerStack({ key: 'Escape' })).toBe(true); });
        expect(routerBack).toHaveBeenCalledOnce();

        // The step was single-shot, so the next press belongs to whatever is
        // under the page again.
        await journey.committedBack();
        expect(dispatchEscapeToLayerStack({ key: 'Escape' })).toBe(false);
        expect(routerBack).toHaveBeenCalledOnce();
    });

    it('gives an overlay first refusal and keeps one stable page registration', async () => {
        const { act } = await import('react-test-renderer');
        await renderAndroidPage({ subPath: 'entries' });
        const pageRegistrations = nativeBack.registeredCount();
        expect(pageRegistrations).toBe(1);

        const hostApi = readRenderContext().hostApi;
        await act(async () => {
            await hostApi.replacePageLocation('entries/7', { backLocation: 'entries' });
        });
        // Declaring a step must not re-register the page listener: React Native
        // dispatches in reverse registration order, so a listener that came and
        // went with plugin state would keep changing its position relative to
        // overlays opened before it.
        expect(nativeBack.registeredCount()).toBe(pageRegistrations);

        // An overlay opened after the page owns its own Back and closes first.
        const overlayCloses: number[] = [];
        const overlay = nativeBack.addEventListener('hardwareBackPress', () => {
            overlayCloses.push(1);
            return true;
        });
        expect(nativeBack.press()).toBe(true);
        expect(overlayCloses).toHaveLength(1);
        expect(routerPushes).toHaveLength(1);
        expect(routerBack).not.toHaveBeenCalled();

        // With the overlay closed, the same press reaches the page's step.
        overlay.remove();
        expect(nativeBack.press()).toBe(true);
        expect(routerBack).toHaveBeenCalledOnce();
    });

    it('participates through the one native Back layer owner when a pane encloses the page', async () => {
        const { NativeBackLayerBoundary } = await import('@/components/ui/overlays/NativeBackLayerBoundary');
        const paneCloses: number[] = [];
        const journey = await renderBackHistoryPage({
            platform: 'android',
            wrap: (children) => (
                <NativeBackLayerBoundary active onRequestClose={() => { paneCloses.push(1); }}>
                    {children}
                </NativeBackLayerBoundary>
            ),
        });

        // The pane boundary is the app's ONE native Back owner here. A page
        // that reached `BackHandler` itself would add a second device
        // registration and race the boundary by mount order instead of
        // participating in it.
        expect(nativeBack.registeredCount()).toBe(1);

        await journey.openDetail();
        expect(nativeBack.registeredCount()).toBe(1);

        // The page's own step wins over closing the pane the page lives in.
        expect(nativeBack.press()).toBe(true);
        expect(routerBack).toHaveBeenCalledOnce();
        expect(paneCloses).toHaveLength(0);

        await journey.committedBack();
        expect(nativeBack.press()).toBe(true);
        expect(routerBack).toHaveBeenCalledOnce();
        expect(paneCloses).toHaveLength(1);
    });

    it('does not answer Back from a suppressed retained underlay', async () => {
        const { act } = await import('react-test-renderer');
        const { NativeBackLayerBoundary } = await import('@/components/ui/overlays/NativeBackLayerBoundary');
        await renderAndroidPage({
            subPath: 'entries',
            wrap: (children) => (
                <NativeBackLayerBoundary active suppressDescendants onRequestClose={() => {}}>
                    {children}
                </NativeBackLayerBoundary>
            ),
        });

        await act(async () => {
            await readRenderContext().hostApi.replacePageLocation('entries/7', { backLocation: 'entries' });
        });

        // A retained underlay is not what the user is looking at. Nothing
        // inside it may consume the device Back aimed at the visible layer.
        expect(nativeBack.registeredCount()).toBe(0);
        expect(nativeBack.press()).toBe(false);
        expect(routerPushes).toEqual([`${NOTES_PAGE_PATH}/entries/7`]);
    });

    it('retires the page Back participant when the page unmounts', async () => {
        const { act } = await import('react-test-renderer');
        const screen = await renderAndroidPage({ subPath: 'entries' });

        await act(async () => {
            await readRenderContext().hostApi.replacePageLocation('entries/7', { backLocation: 'entries' });
        });
        expect(nativeBack.registeredCount()).toBe(1);

        await act(async () => { screen.unmount(); });
        // Nothing of this page may answer for a Back it no longer owns.
        expect(nativeBack.registeredCount()).toBe(0);
        expect(nativeBack.press()).toBe(false);
        expect(routerPushes).toHaveLength(1);
        expect(routerBack).not.toHaveBeenCalled();
    });

    it('updates the mounted render context when the page is reopened with new input', async () => {
        const { act } = await import('react-test-renderer');
        // The user is already AT the page root, which is what makes the reopen a
        // same-location one.
        routerLocation.pathname = NOTES_PAGE_PATH;
        await renderPage();
        expect(readRenderContext().launchInput).toBeUndefined();

        const hostApi = readRenderContext().hostApi;
        await act(async () => {
            await hostApi.openSurface('notes', { noteId: 'z' });
        });

        // §3.7: reopening an ALREADY-SELECTED page with new input updates the
        // render context. A staging map the mounted screen never re-reads would
        // make this a silent no-op — the plugin would keep rendering the
        // argument of a previous open.
        expect(readRenderContext().launchInput).toEqual({ noteId: 'z' });
        // The router owns whether the location adds a history entry. Its Expo
        // mirror can still name this root after the workspace moved deeper.
        expect(routerPushes).toEqual([NOTES_PAGE_PATH]);
    });

    it.each([false, true])('delivers a replacement open when the Expo mirror still names the root (Composer: %s)', async (composer) => {
        const PageHost = await loadPageHost();
        const model = pageModel();
        routerLocation.pathname = NOTES_PAGE_PATH;
        const screen = await renderScreen(<PageHost model={model} />);
        await openFromMountedPage({ entryId: 'a' });
        expect(readRenderContext().launchInput).toEqual({ entryId: 'a' });
        const host = reactNativeSurfaceInstanceRefs.at(-1);
        // The workspace publishes a detail in place while Expo retains its
        // page-root mirror, exactly as a Triage route replacement does.
        await screen.update(<PageHost model={model} location={{ subPath: 'entry/a' }} />);
        expect(readRenderContext().launchInput).toBeUndefined();
        routerPushes.length = 0;
        const replacement = { entryId: 'b', ...(composer ? { originComposer: {
            kind: 'newSession', instanceId: '44444444-4444-4444-8444-444444444444',
        } } : {}) };
        await openFromMountedPage(replacement);
        // An accepted open must reach the router even if its cached Expo path
        // equals the destination. Otherwise the handoff stays stranded.
        expect(routerPushes).toEqual([NOTES_PAGE_PATH]);
        await screen.update(<PageHost model={model} />);
        expect(readRenderContext().launchInput).toEqual(replacement);
        expect(reactNativeSurfaceInstanceRefs.at(-1)).toBe(host);
    });

    it('rejects a location that would address out of the page namespace', async () => {
        await renderPage();

        const hostApi = readRenderContext().hostApi;
        await expect(hostApi.openSurface('notes', undefined, { subPath: '../../settings' }))
            .rejects.toThrow();
        expect(routerPushes).toEqual([]);
    });

    it('navigates to an installed current page of another plugin through the same qualified resolver', async () => {
        // Cross-plugin navigation is intentionally no broader than a normal
        // catalog destination: the target must be installed and currently
        // admitted, and the mounted caller still crosses the same public host
        // request, resolver, launch authority, and host router.
        const projection = daemonProjection({ secondPlugin: true });
        await renderPage({ projection });
        expect(readRenderContext().plugin.id).toBe(NOTES_PLUGIN_ID);

        const hostApi = readRenderContext().hostApi;
        await hostApi.openSurface({ pluginId: JOURNAL_PLUGIN_ID, localId: 'notes' }, { repair: 'provider-setup' });

        expect(routerPushes).toEqual([`/plugins/${JOURNAL_PLUGIN_ID}/notes`]);
    });

    it('rejects an unavailable qualified foreign page instead of falling back to the caller local id', async () => {
        // `acme.notes:notes` is mounted, but the requested qualified identity is
        // absent. A successful local navigation here would prove the page router
        // reselected a destination after the common resolver rejected it.
        await renderPage();

        await expect(readRenderContext().hostApi.openSurface({
            pluginId: JOURNAL_PLUGIN_ID,
            localId: 'notes',
        })).rejects.toMatchObject({ code: 'unavailable' });
        expect(routerPushes).toEqual([]);
    });

    it('survives generation replacement while the page is selected', async () => {
        await renderPage();
        expect(readRenderContext().plugin.id).toBe(NOTES_PLUGIN_ID);

        // A new projection generation replaces the mount; the page must still be
        // reachable at the SAME route. Pinning the catalog to the generation it
        // first saw would silently strand the user on an unavailable page.
        await renderPage({ subPath: 'work', projection: daemonProjection({ generation: 10 }) });

        const context = readRenderContext();
        expect(context.plugin.id).toBe(NOTES_PLUGIN_ID);
        expect(context.subPath).toBe('work');
    });

    it('does not deliver the previous generation launch input after generation replacement', async () => {
        const PageHost = await loadPageHost();
        // The user is already AT the page, so the open updates the mounted
        // context instead of pushing a second entry.
        routerLocation.pathname = NOTES_PAGE_PATH;
        const screen = await renderScreen(<PageHost model={pageModel()} />);
        await openFromMountedPage({ noteId: 'a' });
        expect(readRenderContext().launchInput).toEqual({ noteId: 'a' });

        await screen.update(<PageHost model={pageModel({ generation: 10 })} />);

        // A replacement generation is a DIFFERENT producer of the same page. The
        // route stays reachable (EU-5b) but the argument the previous generation
        // was opened with is not readdressed to it.
        const context = readRenderContext();
        expect(context.plugin.id).toBe(NOTES_PLUGIN_ID);
        expect(context.launchInput).toBeUndefined();
    });

    it('does not revive a launch input when the plugin is uninstalled and reinstalled', async () => {
        const PageHost = await loadPageHost();
        routerLocation.pathname = NOTES_PAGE_PATH;
        const screen = await renderScreen(<PageHost model={pageModel()} />);
        await openFromMountedPage({ noteId: 'a' });
        expect(readRenderContext().launchInput).toEqual({ noteId: 'a' });

        await screen.update(<PageHost model={pageModel({ generation: 10, omitPage: true })} />);
        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeTruthy();

        // Reinstalled under the same plugin id: same qualified page, new install.
        await screen.update(<PageHost model={pageModel({ generation: 11 })} />);

        expect(readRenderContext().launchInput).toBeUndefined();
    });

    it('does not carry a launch input across a server switch', async () => {
        const PageHost = await loadPageHost();
        const model = pageModel();
        routerLocation.pathname = NOTES_PAGE_PATH;
        const screen = await renderScreen(<PageHost model={model} serverId="server-1" />);
        await openFromMountedPage({ noteId: 'a' });
        expect(readRenderContext().launchInput).toEqual({ noteId: 'a' });

        // The active Account lifecycle retires before the successor server
        // renders. Changing only the page projection would leave the old
        // Account current and prove a fixture artifact rather than this
        // cross-server handoff contract.
        const { act } = await import('react-test-renderer');
        await act(async () => {
            retireActiveServerAccountScopeLifetime();
            await restorePageAccount('server-2');
            await screen.update(<PageHost model={pageModel({}, 'server-2')} serverId="server-2" />);
        });

        // Bounded plugin JSON belongs to the account/server it was produced for.
        expect(readRenderContext().launchInput).toBeUndefined();
    });

    it('does not reuse an earlier open input on a later direct navigation to the same location', () => withRoutedWebDocument(async () => {
        const PageHost = await loadPageHost();
        const model = pageModel();
        routerLocation.pathname = NOTES_PAGE_PATH;
        const screen = await renderScreen(<PageHost model={model} />);

        await openFromMountedPage({ noteId: 'a' }, { subPath: 'work' });
        expect(routerPushes).toEqual([`${NOTES_PAGE_PATH}/work`]);

        routerLocation.pathname = `${NOTES_PAGE_PATH}/work`;
        await screen.update(<PageHost model={model} location={{ subPath: 'work' }} />);
        expect(readRenderContext().launchInput).toEqual({ noteId: 'a' });

        // The user leaves the page…
        await screen.update(<PageHost model={model} location={null} />);
        routerLocation.pathname = '/';

        // …and later a deep link addresses the same location again. That
        // navigation carries no argument, so neither does the render context.
        routerLocation.pathname = `${NOTES_PAGE_PATH}/work`;
        await screen.update(<PageHost model={model} location={{ subPath: 'work' }} />);

        expect(readRenderContext().launchInput).toBeUndefined();
    }));

    it('restores the location but not an earlier open input when history returns to the page', () => withRoutedWebDocument(async () => {
        const PageHost = await loadPageHost();
        const model = pageModel();
        routerLocation.pathname = NOTES_PAGE_PATH;
        const screen = await renderScreen(<PageHost model={model} />);

        await openFromMountedPage({ noteId: 'a' }, { subPath: 'work/ideas.md' });
        routerLocation.pathname = `${NOTES_PAGE_PATH}/work/ideas.md`;
        await screen.update(<PageHost model={model} location={{ subPath: 'work/ideas.md' }} />);
        expect(readRenderContext().launchInput).toEqual({ noteId: 'a' });

        // Back to the page root…
        routerLocation.pathname = NOTES_PAGE_PATH;
        await screen.update(<PageHost model={model} location={{ subPath: '' }} />);
        // …and forward again to the deep location.
        routerLocation.pathname = `${NOTES_PAGE_PATH}/work/ideas.md`;
        await screen.update(<PageHost model={model} location={{ subPath: 'work/ideas.md' }} />);

        // §EU-5b restoration is page identity and `subPath` — the retained
        // navigation state — and nothing the plugin did not navigate with.
        const context = readRenderContext();
        expect(context.subPath).toBe('work/ideas.md');
        expect(context.launchInput).toBeUndefined();
    }));

    it('clears the mounted launch input when the page is reopened without one', async () => {
        const PageHost = await loadPageHost();
        const model = pageModel();
        routerLocation.pathname = NOTES_PAGE_PATH;
        await renderScreen(<PageHost model={model} />);

        await openFromMountedPage({ noteId: 'a' });
        expect(readRenderContext().launchInput).toEqual({ noteId: 'a' });

        // §3.7: an open WITHOUT input REPLACES the previous argument.
        await openFromMountedPage(undefined);
        expect(readRenderContext().launchInput).toBeUndefined();
    });

    it('clears an old mounted launch input when the launcher reopens the same page without remounting it', () => withPopoverWebGlobals(async () => {
        const PageHost = await loadPageHost();
        const model = pageModel();
        routerLocation.pathname = NOTES_PAGE_PATH;
        const screen = await renderScreen(<PageHost model={model} showCompactSidebar />);

        await openFromMountedPage({ recordId: 'old' });
        expect(readRenderContext().launchInput).toEqual({ recordId: 'old' });
        expect(routerPushes).toEqual([NOTES_PAGE_PATH]);
        const mountedSurface = reactNativeSurfaceInstanceRefs.at(-1);
        // Plugin destinations live in the launcher's existing More disclosure.
        // A missing row must fail the test rather than silently skip reopening.
        await screen.pressByTestIdAsync('phone-launcher-button');
        // The real dropdown opens on the browser's next frame/task, not in the press callback.
        await vi.waitFor(() => expect(screen.findHostByTestId('compact-app-destination:plugin:acme.notes:notes')).not.toBeNull());
        await screen.pressByTestIdAsync('compact-app-destination:plugin:acme.notes:notes');

        await vi.waitFor(() => expect(readRenderContext().launchInput).toBeUndefined());
        // The outcome is the cleared input on the same mount; how the phone More reaches an open page is its own.
        expect(reactNativeSurfaceInstanceRefs.at(-1)).toBe(mountedSurface);
    }, pagePopoverWebGlobals()));

    it('clears an old mounted launch input when the compact command palette reopens the same page without remounting it', async () => {
        const PageHost = await loadPageHost();
        const model = pageModel();
        routerLocation.pathname = NOTES_PAGE_PATH;
        const screen = await renderScreen(<PageHost model={model} showCompactCommandPaletteActivation />);

        await openFromMountedPage({ recordId: 'old' });
        expect(readRenderContext().launchInput).toEqual({ recordId: 'old' });
        expect(routerPushes).toEqual([NOTES_PAGE_PATH]);
        const mountedSurface = reactNativeSurfaceInstanceRefs.at(-1);
        const command = screen.findByTestId('compact-command-palette-app-page-activation');

        const { act } = await import('react-test-renderer');
        await act(async () => {
            await command?.props.onPress();
        });

        expect(readRenderContext().launchInput).toBeUndefined();
        expect(routerPushes).toEqual([NOTES_PAGE_PATH, NOTES_PAGE_PATH]);
        expect(reactNativeSurfaceInstanceRefs.at(-1)).toBe(mountedSurface);
    });

    it('degrades visibly when the plugin is uninstalled while its page is selected', async () => {
        const screen = await renderPage({ projection: daemonProjection({ omitPage: true }) });

        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeTruthy();
        expect(reactNativeSurfaceProps).toHaveLength(0);
    });

    it('degrades visibly when the page is unknown', async () => {
        const screen = await renderPage({ localId: 'missing' });

        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeTruthy();
        expect(reactNativeSurfaceProps).toHaveLength(0);
    });

    it.each([
        { case: 'a built-in plugin the Account turned off', intent: true, state: 'plugin-app-page-unavailable' },
        { case: 'a plugin the Account has never had', intent: false, state: 'plugin-app-page-not-found' },
    ])('names $case without any Machine installation', async ({ intent, state }) => {
        const pluginId = 'happier.builtin-fixture';
        replacePluginAccountAvailabilityProjection({ scope: pluginSurfaceAccountLifetime.value!.scope, snapshot: {
            availabilityCursor: 2, materializations: [], snapshots: [],
            intentReads: intent ? [{ pluginId, response: { availabilityCursor: 2, release: null,
                intent: { pluginId, desiredVersion: null, enabled: false, offlineUiHosting: 'enabled', writableCollections: [], revision: 'off' },
                hostingCapability: { enabled: false }, packageAssets: [], uiArtifacts: [] } }] : [] } });
        const screen = await renderPage({ pluginId, localId: 'panel' });

        expect(screen.findByTestId(state)).toBeTruthy();
        if (intent) expect(screen.findByTestId('plugin-app-page-unavailable-action')?.props.accessibilityLabel).toBe('Manage plugin');
        await screen.unmount();
    });

    it('degrades visibly with localized plugin-runtime copy when the plugin lost availability', async () => {
        const screen = await renderPage({
            projection: daemonProjection({
                availability: { state: 'disabled', reason: 'plugin_disabled', diagnostics: [] },
            }),
        });

        expect(screen.findByTestId('plugin-app-page-unavailable')).toBeTruthy();
        expect(screen.getTextContent()).toContain('pluginRuntime.disabledByPolicy');
        expect(screen.getTextContent()).not.toContain('plugin_disabled');
        expect(reactNativeSurfaceProps).toHaveLength(0);
    });
});
