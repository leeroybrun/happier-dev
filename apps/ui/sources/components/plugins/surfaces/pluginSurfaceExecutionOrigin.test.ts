import { artifactHtmlBundleFromBodyV1 } from '@happier-dev/protocol/artifacts/artifactHtmlV1';
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-test-renderer';
import { normalizePluginUiDestinationBindingV1, PluginUiDestinationBindingV1Schema } from '@happier-dev/protocol/plugins/ui';
import { EMPTY_PLUGIN_UI_PROJECTION, normalizePluginUiProjection, normalizePluginInstalledUiDeclarations, createPluginUiProjectedActionResolver, isPluginUiDestinationSurfacePlacementProjection, type PluginUiInstalledPackageProjection } from '@/sync/domains/plugins/ui/projection';
import type { PluginProjectedActionV2 } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { mergeInstalledPluginUiProjections, readPluginUiContributionSupplies, unionPluginUiProjections } from '@/sync/domains/plugins/ui/projectionUnion';
import { AppShellPluginUiProjectionValueProvider } from '@/components/appShell/plugins/AppShellPluginUiProjection';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { storage } from '@/sync/domains/state/storageStore';
import { createDeferred, createMachineFixture, flushHookEffects, renderHook, standardCleanup } from '@/dev/testkit';
import {
    DaemonContributionRegistryProjectionDescribeRequestSchema,
    DaemonContributionRegistryProjectionDescribeResponseSchema,
    DaemonPluginUiTargetedContributionsReadResponseSchema,
    PluginDeclaredUiEntryV1Schema,
} from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import * as machineRpcBoundary from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc';
import { readMachineInventoryRowReadiness } from '@/sync/domains/machines/resolveServerScopedMachines';
import { getMachineContributionRegistryProjectionRevision } from '@/sync/ops/machineContributionRegistryProjection';
import { useMountedTargetedContributions } from './mountedTargetedContributions';
import { createHydratedPlainMachineFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { serveAccountHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import {
    PluginAvailabilityActionHttpPathsV1,
    PluginAvailabilityIntentsListActionInputV1Schema,
    PluginAvailabilityIntentsListActionOutputV1Schema,
    PluginAvailabilityMaterializationsReadActionInputV1Schema,
    PluginAvailabilityMaterializationsReadActionOutputV1Schema,
    PluginMachineMaterializationV1Schema,
} from '@happier-dev/protocol/plugins/availability';
import { MachineReadBatchRequestV1Schema } from '@happier-dev/protocol/machines/machineReadBatchV1';
import { createActionExecutorBoundaryFixture } from '@/dev/testkit/fixtures/actionExecutorBoundary';
import { restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { resolvePluginPages } from '../pages/pluginPages';
import { isPluginSurfaceMachineBound, readPluginSurfaceMachineDemand, usePluginSurfaceExecutionOrigin } from './pluginSurfaceExecutionOrigin';
import { createBoundPluginSurfaceController } from './boundPluginSurfaceController';
import { ANALYTICS_VIEW_DETAIL_RENDERER_ID } from '../../../../../../packages/plugins/analytics-views/src/actionIds';
import { plugin as analyticsViewsPlugin } from '../../../../../../packages/plugins/analytics-views/src/manifest';
import { MainAppTabStateProvider } from '@/components/navigation/mobile/chrome/MainAppTabStateProvider';
import { AppPaneProvider } from '@/components/appShell/panes/AppPaneProvider';
import { CurrentUiContextProvider, useOptionalCurrentUiContextReader } from '@/components/appShell/currentUiContext/CurrentUiContextProvider';
import { registerCurrentUiContextActionPort } from '@/components/appShell/currentUiContext/currentUiContextActionRuntime';
import { createPluginExecutionOriginActionDeps } from '@/sync/ops/actions/pluginExecutionOriginActionDeps';
import { InjectedAuthProvider } from '@/auth/context/AuthContext';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { PluginMachineExecutionOriginV1Schema } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import { clearPluginAccountAvailabilityProjection, replacePluginAccountAvailabilityProjection } from '@/sync/domains/plugins/availability/projection';
import { readPluginMachineExecutionLastUsedTarget } from '@/sync/domains/machines/administration/selectionPreferences';
import { clearMachineAdministrationTargetObservation } from '@/sync/domains/state/machineAdministrationUiState';
import { widgetProjectionEntry, widgetProjectionOf } from '@/dev/testkit/fixtures/pluginWidgetProjectionFixtures';
import { machineAdministrationTargetPreferencesFixture, setPluginMachineExecutionOriginPreferenceFixture } from '@/dev/testkit/fixtures/machineAdministrationFixture';

vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({ pathname: '/session/context', segments: ['(app)', 'session', '[id]'] }).module;
});

vi.mock('socket.io-client', async (importOriginal) => {
    const { createSocketIoClientBoundary } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
    return createSocketIoClientBoundary(importOriginal);
});

describe('plugin surface execution requirement', () => {
    afterEach(async () => { await standardCleanup(); });

    it('keeps the mounted wrapper quiet for unrelated Availability and cursor-only publications', async () => {
        const scope = { serverId: 'surface-keyed-server', accountId: 'surface-keyed-account' };
        storage.setState({ profileScope: scope, settingsScope: scope });
        const materialization = { serverIdentityId: 'srv_fixture', machineId: 'machine-a', materializationId: 'surface-keyed',
            pluginId: 'example.surface-keyed', version: '1.0.0', sourceClass: 'localPath' as const, portableRelease: false,
            uiArtifacts: [], enabled: true, trustState: 'trusted' as const, observedAt: 1 };
        const other = { ...materialization, pluginId: 'example.other', materializationId: 'surface-other' };
        const snapshot = { availabilityCursor: 1, intentReads: [], snapshots: [], materializations: [materialization, other] };
        replacePluginAccountAvailabilityProjection({ scope, snapshot });
        let renders = 0;
        const hook = await renderHook(() => {
            renders++;
            return usePluginSurfaceExecutionOrigin({ pluginId: materialization.pluginId,
                projection: EMPTY_PLUGIN_UI_PROJECTION, enabled: true });
        });
        try {
            await flushHookEffects();
            const settledRenders = renders;
            for (let cursor = 2; cursor <= 5; cursor++) {
                await act(async () => replacePluginAccountAvailabilityProjection({ scope, snapshot: { ...snapshot,
                    availabilityCursor: cursor,
                    materializations: [{ ...materialization, observedAt: cursor }, { ...other, enabled: cursor % 2 === 0 }],
                } }));
                expect(renders - settledRenders).toBe(0);
            }
            await act(async () => replacePluginAccountAvailabilityProjection({ scope, snapshot: { ...snapshot,
                availabilityCursor: 6, materializations: [{ ...materialization, enabled: false }, other],
            } }));
            expect(renders).toBeGreaterThan(settledRenders);
            expect(hook.getCurrent().selection).toBeDefined();
        } finally {
            await hook.unmount();
            clearPluginAccountAvailabilityProjection();
        }
    });

    it('keeps an unresolved candidate list pending until the Machine inventory settles', async () => {
        const serverIdentityId = 'srv_surface_pending';
        const connection = await restoreServerAccountForTest({ serverUrl: 'https://surface-pending.example.test',
            serverIdentityId, accountId: 'account-surface-pending', credentials: { token: `e30.${Buffer.from(JSON.stringify({
                sub: 'account-surface-pending', provenance: { v: 1, kind: 'account', authority: 'present_user' }, tokenEpoch: 0,
            })).toString('base64url')}.signature` }, request: async url => new URL(String(url)).pathname === '/v1/machines'
                ? Response.json({ machines: [] }) : null });
        const scope = captureActiveServerAccountScopeLifetime()!.scope;
        const materialization = { serverIdentityId, machineId: 'pending-source', materializationId: 'pending-installation',
            pluginId: 'acme.surface-pending', version: '1.0.0', sourceClass: 'registryPackage' as const, portableRelease: true,
            enabled: true, trustState: 'trusted' as const, observedAt: 1, uiArtifacts: [] };
        replacePluginAccountAvailabilityProjection({ scope, snapshot: {
            availabilityCursor: 1, intentReads: [], materializations: [materialization], snapshots: [],
        } });
        storage.setState({ machines: {}, machineListByServerId: {},
            machineListStatusByServerId: { [connection.home.id]: 'loading', [serverIdentityId]: 'loading' } });
        const hook = await renderHook(() => usePluginSurfaceExecutionOrigin({ pluginId: materialization.pluginId,
            projection: EMPTY_PLUGIN_UI_PROJECTION, enabled: true, includeMachineCandidates: false }));
        try {
            // Publish after cold restoration's census turn, through the real inventory owner.
            await act(async () => storage.setState({ machines: {}, machineListByServerId: {},
                machineListStatusByServerId: { [connection.home.id]: 'loading', [serverIdentityId]: 'loading' } }));
            expect(hook.getCurrent().selection.candidates).toHaveLength(1);
            expect(hook.getCurrent().selection.state).toMatchObject({ kind: 'unavailable', reasons: ['unknown'] });
            expect(hook.getCurrent().selection.loading).toBe(true);
            expect(hook.getCurrent().loading).toBe(true);
            expect(hook.getCurrent().selection.canExecute).toBe(false);
            await act(async () => storage.setState({ machineListByServerId: { [connection.home.id]: [], [serverIdentityId]: [] },
                machineListStatusByServerId: { [connection.home.id]: 'idle', [serverIdentityId]: 'idle' } }));
            expect(hook.getCurrent().selection.loading).toBe(false);
            expect(hook.getCurrent().loading).toBe(false);
            expect(hook.getCurrent().selection.canExecute).toBe(false);
        } finally {
            await hook.unmount();
            clearPluginAccountAvailabilityProjection();
        }
    });

    it.each(['present', 'missing', 'undiscovered'] as const)('reconciles %s Machine inventory on surface Retry', async scenario => {
        const accountId = `surface-retry-${scenario}`;
        const serverIdentityId = `srv_surface_retry_${scenario}`;
        const pluginId = 'acme.surface-retry';
        const siblingPluginId = 'acme.settled-surface';
        const machineId = 'retry-candidate';
        const hasCandidate = scenario !== 'undiscovered';
        const candidate = createPlainMachineRowFixture({ id: machineId, accountId });
        const otherRows = Array.from({ length: scenario === 'present' ? 685 : 1 }, (_, index) =>
            createPlainMachineRowFixture({ id: `unrelated-${index}`, accountId }));
        let rows = hasCandidate ? [candidate, ...otherRows] : otherRows;
        const requests: Array<{ method: string; path: string; machineIds?: readonly string[] }> = [];
        const availabilityReads: { path: string; pluginIds?: readonly string[] }[] = [];
        const materialization = PluginMachineMaterializationV1Schema.parse({
            serverIdentityId, machineId, materializationId: 'retry-installation', pluginId,
            version: '1.0.0', sourceClass: 'localPath', portableRelease: false, enabled: true,
            trustState: 'trusted', observedAt: 1, uiArtifacts: [],
        });
        const home = await serveAccountHomes({ homes: [{ key: 'home', serverUrl: `https://${accountId}.test`,
            serverIdentityId, accountId, accountMode: 'plain' }], route: ({ method, path, body }) => {
            if (path === '/v1/machines') {
                requests.push({ method, path });
                return Response.json(rows);
            }
            if (path === '/v1/machines/read-batch') {
                requests.push({ method, path, machineIds: MachineReadBatchRequestV1Schema.parse(body).machineIds });
                return createMachineReadBatchResponseFixture(body, id => rows.find(row => row.id === id) ?? null);
            }
            if (path === PluginAvailabilityActionHttpPathsV1['account.plugins.availability.materializations.read']) {
                const { pluginIds } = PluginAvailabilityMaterializationsReadActionInputV1Schema.parse(body);
                availabilityReads.push({ path, pluginIds });
                return Response.json(PluginAvailabilityMaterializationsReadActionOutputV1Schema.parse({ availabilityCursor: 1,
                    snapshots: hasCandidate ? [{ serverIdentityId, machineId,
                        materializations: !pluginIds || pluginIds.includes(pluginId) ? [materialization] : [] }] : [] }));
            }
            if (path === PluginAvailabilityActionHttpPathsV1['account.plugins.availability.intents.list']) {
                const { pluginIds } = PluginAvailabilityIntentsListActionInputV1Schema.parse(body);
                availabilityReads.push({ path, pluginIds });
                const ids = pluginIds ?? [siblingPluginId, pluginId];
                return Response.json(PluginAvailabilityIntentsListActionOutputV1Schema.parse({
                    availabilityCursor: 1, pluginIds: ids, failedPluginIds: [],
                    intentReads: ids.map(id => ({ pluginId: id, response: {
                        availabilityCursor: 1, hostingCapability: { enabled: false }, intent: null,
                        release: null, packageAssets: [], uiArtifacts: [],
                    } })),
                }));
            }
            return undefined;
        } });
        try {
            const serverId = home.homes.home!.id;
            const inventory = () => storage.getState().machineRecordsByServerId[serverId];
            await waitForHomeGovernance(() => expect(inventory()?.[rows[0]!.id]).toBeDefined());
            const { sync } = await import('@/sync/sync');
            await sync.refreshPluginAccountAvailability();
            const hook = await renderHook(() => {
                const primary = usePluginSurfaceExecutionOrigin({
                    pluginId, projection: EMPTY_PLUGIN_UI_PROJECTION, enabled: true, includeMachineCandidates: false,
                });
                usePluginSurfaceExecutionOrigin({
                    pluginId: siblingPluginId, projection: EMPTY_PLUGIN_UI_PROJECTION, enabled: true, includeMachineCandidates: false,
                });
                return primary;
            });
            try {
                await flushHookEffects();
                expect(hook.getCurrent().selection.candidates).toHaveLength(hasCandidate ? 1 : 0);
                const retainedOther = inventory()?.['unrelated-0'];
                availabilityReads.length = 0;
                requests.length = 0;
                rows = scenario === 'missing' ? otherRows : [{ ...candidate, metadataVersion: 2 }, ...otherRows];
                await act(async () => hook.getCurrent().retry());
                expect(requests).toEqual([
                    ...(hasCandidate ? [{ method: 'POST', path: '/v1/machines/read-batch', machineIds: [machineId] }] : []),
                    ...(scenario !== 'present' ? [{ method: 'GET', path: '/v1/machines' }] : []),
                ]);

                expect(inventory()?.['unrelated-0']).toBe(retainedOther);
                if (scenario === 'missing') {
                    expect(inventory()?.[machineId]).toBeUndefined();
                    expect(hook.getCurrent().selection.canExecute).toBe(false);
                } else {
                    expect(inventory()?.[machineId]?.metadataVersion).toBe(2);
                }
                expect(availabilityReads).toEqual(expect.arrayContaining([
                    { path: PluginAvailabilityActionHttpPathsV1['account.plugins.availability.materializations.read'], pluginIds: [pluginId] },
                    { path: PluginAvailabilityActionHttpPathsV1['account.plugins.availability.intents.list'], pluginIds: [pluginId] },
                ]));
                expect(availabilityReads).toHaveLength(2);
            } finally {
                await hook.unmount();
            }
        } finally {
            await home.dispose();
        }
    });

    it('publishes the mounted placement’s exact current supplier when the daemon adds Resource capability', () => {
        const pluginId = 'acme.mounted-supply';
        const serverIdentityId = 'srv_mounted_supply';
        const machineId = 'mounted-supply-machine';
        const occurrenceId = 'mounted-supply-occurrence';
        const sourceCustody = { kind: 'development' as const, registeredRootId: 'mounted-supply-root' };
        const executionOrigin = PluginMachineExecutionOriginV1Schema.parse({ serverIdentityId,
            sourceRef: { machineId, pluginId, sourceCustody } });
        const widget = { pluginId, localId: 'home', target: 'app' as const, occurrenceId };
        const { occurrenceId: _occurrenceId, ...declarationFields } = widgetProjectionEntry(widget);
        const entry = PluginDeclaredUiEntryV1Schema.parse(declarationFields);
        const declaration = normalizePluginInstalledUiDeclarations({ [entry.id]: entry }, 'web', {
            id: pluginId, displayName: 'Mounted surface', enabled: true,
            source: { kind: 'bundled', locator: `app-bundle:${pluginId}` },
        });
        const runtime = widgetProjectionOf([{ ...widget, executionOrigin }], {
            [pluginId]: { id: pluginId, displayName: 'Mounted surface', enabled: true, version: '1.0.0', occurrenceId,
                executionOrigin, sourceCustody, source: { kind: 'localPath', locator: sourceCustody.registeredRootId },
                executionTarget: { default: 'installation' } },
        });
        const resourceCapability = { readable: true, dynamic: false };
        const daemonProjection = { ...runtime, surfacePlacementsById: {
            [entry.id]: { ...runtime.surfacePlacementsById[entry.id]!, runtime: { resourceCapability } },
        } };
        const publish = (projection: typeof runtime | null) => unionPluginUiProjections([{
            machineId, serverId: 'mounted-supply-home', serverIdentityId, phase: 'current', interactionEnabled: true, projection,
        }], new Map([[pluginId, executionOrigin]])).pluginUiProjection;
        const mounted = publish(daemonProjection);
        const currentSupply = { occurrenceId, executionOrigin, resourceCapability, phase: 'current', interactionEnabled: true };
        expect(readPluginUiContributionSupplies(mounted?.surfacePlacementsById[entry.id]))
            .toMatchObject([currentSupply]);

        const committed = publish(mergeInstalledPluginUiProjections([declaration], daemonProjection));
        expect(readPluginUiContributionSupplies(committed?.surfacePlacementsById[entry.id]))
            .toMatchObject([currentSupply]);
    });

    it.each(['fixed computer', 'Auto'] as const)('keeps the addressed Account document when the offline installation census replaces its runtime supply (%s)', async choice => {
        const accountId = 'account-held-surface';
        const serverIdentityId = 'srv_held_surface';
        const machineId = 'held-surface-machine';
        const installationId = 'held-surface-installation';
        const pluginId = 'acme.held-surface';
        const occurrenceId = 'held-surface-occurrence';
        const machine = createHydratedPlainMachineFixture({ id: machineId, accountId, machine: {
            installationId, active: true, activeAt: Date.now(), presenceProtocolVersion: 1,
            daemonState: { status: 'running', pid: 17, runtimeId: 'held-surface-runtime', contributionRegistryProjectionRevision: 1 },
        } });
        let row = createPlainMachineRowFixture({ id: machineId, accountId, machine });
        const connection = await restoreServerAccountForTest({ serverUrl: 'https://held-surface.example.test',
            serverIdentityId, accountId, credentials: { token: `e30.${Buffer.from(JSON.stringify({
                sub: accountId, provenance: { v: 1, kind: 'account', authority: 'present_user' }, tokenEpoch: 0,
            })).toString('base64url')}.signature` }, request: async (url, init) => {
                const path = new URL(String(url)).pathname;
                if (path === '/v1/machines') return Response.json({ machines: [row] });
                if (path === '/v1/machines/read-batch') {
                    return createMachineReadBatchResponseFixture(init?.body, id => id === machineId ? row : null);
                }
                return null;
            } });
        const lifetime = captureActiveServerAccountScopeLifetime()!;
        const scope = lifetime.scope;
        const hostAccountOrigin = { serverId: scope.serverId, accountId, custodyId: pluginId,
            sourceCustody: { kind: 'bundled_first_party' as const,
                packagedRuntime: { kind: 'source_declaration' as const, packageName: '@happier-dev/held-surface-fixture' } } };
        const publishMachine = (next: typeof machine) => {
            row = createPlainMachineRowFixture({ id: machineId, accountId, machine: next });
            storage.getState().applyMachines([next], true, { sourceServerId: connection.home.id, sourceAccountId: accountId });
        };
        publishMachine({ ...machine, activeAt: Date.now() });
        const sourceCustody = { kind: 'development' as const, registeredRootId: 'held-surface-root' };
        const executionOrigin = PluginMachineExecutionOriginV1Schema.parse({ serverIdentityId,
            sourceRef: { machineId, pluginId, sourceCustody } });
        const binding = normalizePluginUiDestinationBindingV1({ pluginId, destinationId: 'home', rendererId: 'home',
            container: 'appPage', target: { kind: 'app' } })!;
        const entry = PluginDeclaredUiEntryV1Schema.parse({ id: `surfacePlacement:${pluginId}:home`, pluginId,
            contributionKind: 'surfacePlacement', descriptorId: 'home', binding: PluginUiDestinationBindingV1Schema.parse(binding),
            target: binding.target, renderer: { kind: 'hostedHtml', contributionId: 'home',
                source: artifactHtmlBundleFromBodyV1('<p>Held</p>'), requiredHostMethods: [] }, display: {}, headerActions: [],
            availability: { state: 'available', reason: 'available', diagnostics: [] } });
        const declaration = normalizePluginInstalledUiDeclarations({ [entry.id]: entry }, 'web', {
            id: pluginId, displayName: 'Held surface', enabled: true,
            source: { kind: 'bundled', locator: `app-bundle:${pluginId}` },
        });
        const runtime = normalizePluginUiProjection({ v: 2, generation: 1, agentsById: {}, actionsById: {},
            resourcesById: {}, settingsById: {}, diagnostics: [], installedPackagesById: {
                [pluginId]: { id: pluginId, displayName: 'Held surface', enabled: true, version: '1.0.0', occurrenceId,
                    executionOrigin, sourceCustody, source: { kind: 'localPath', locator: sourceCustody.registeredRootId },
                    executionTarget: { default: 'installation' } },
            }, familiesById: { pluginUi: { family: 'pluginUi', entriesById: {
                [entry.id]: { ...entry, occurrenceId, executionOrigin },
            } } } });
        const mounted = unionPluginUiProjections([{
            machineId, serverId: connection.home.id, serverIdentityId, phase: 'current', interactionEnabled: true, projection: runtime,
        }]).pluginUiProjection!;
        const materialization = { serverIdentityId, machineId, materializationId: 'held-surface-materialization',
            pluginId, version: '1.0.0', sourceClass: 'localPath' as const, portableRelease: false,
            enabled: true, trustState: 'trusted' as const, observedAt: 1, uiArtifacts: [] };
        let projection = mounted;
        function Wrapper({ children }: React.PropsWithChildren) {
            return React.createElement(AppShellPluginUiProjectionValueProvider, { value: {
                pluginUiProjection: projection, pluginBrowserProjection: null, phase: 'current', interactionEnabled: true,
                machineId: null, serverId: null, platform: 'web', accountLifetime: lifetime,
                reloadConnectedAccountProjection() {}, clientExecutableActivation: { status: 'ready' }, reloadClientExecutables() {},
            }, children });
        }
        const contextualTarget = choice === 'Auto' ? undefined : { serverIdentityId, machineId, installationId };
        const hook = await renderHook(() => {
            const mountedEntry = { ...projection.surfacePlacementsById[entry.id]!, hostAccountOrigin };
            return usePluginSurfaceExecutionOrigin({ pluginId, projection, enabled: true, contextualTarget, entry: mountedEntry });
        }, { wrapper: Wrapper });
        try {
            await act(async () => publishMachine({ ...machine, activeAt: Date.now() }));
            await hook.rerender();
            expect(hook.getCurrent().selection.state, JSON.stringify(hook.getCurrent().selection.state)).toMatchObject({ kind: 'selected' });
            expect(hook.getCurrent().selection.canExecute).toBe(true);
            expect(hook.getCurrent().selectedSupply).toMatchObject({ occurrenceId });
            await act(async () => {
                replacePluginAccountAvailabilityProjection({ scope, snapshot: {
                    availabilityCursor: 1, intentReads: [], materializations: [materialization], snapshots: [],
                } });
                publishMachine({ ...machine, seq: 2, active: false, activeAt: Date.now() });
            });
            projection = declaration;
            await hook.rerender();
            expect(hook.getCurrent().selection.state).toMatchObject({ kind: 'unavailable', reasons: [choice === 'Auto' ? 'unknown' : 'offline'] });
            expect(hook.getCurrent().isExecutionOriginCurrent()).toBe(false);
            expect(hook.getCurrent().selectedSupply).toBeNull();
            expect(hook.getCurrent().machinePresentationOrigin).toEqual(executionOrigin);
            if (choice === 'Auto') {
                // The page that stayed gets its computer back; nothing ran in between.
                projection = mounted;
                await act(async () => publishMachine({ ...machine, seq: 3, activeAt: Date.now() }));
                await hook.rerender();
                expect(hook.getCurrent().selection.state).toMatchObject({ kind: 'selected' });
                expect(hook.getCurrent().machinePresentationOrigin).toEqual(executionOrigin);
                expect(hook.getCurrent().isExecutionOriginCurrent()).toBe(true);
                // Switched off on that computer is an answer, not an outage.
                projection = declaration;
                await act(async () => {
                    replacePluginAccountAvailabilityProjection({ scope, snapshot: { availabilityCursor: 2, intentReads: [],
                        materializations: [{ ...materialization, enabled: false, observedAt: 2 }], snapshots: [] } });
                });
                await hook.rerender();
                expect(hook.getCurrent().selection.state).toMatchObject({ kind: 'unavailable',
                    candidates: [{ validation: { kind: 'rejected', reason: 'disabled' } }] });
                expect(hook.getCurrent().machinePresentationOrigin).toBeNull();
                return;
            }
            await act(async () => publishMachine({ ...machine, seq: 3, installationId: 'replacement-installation', active: false, activeAt: Date.now() }));
            expect(hook.getCurrent().machinePresentationOrigin).toBeNull();
        } finally {
            await hook.unmount();
            clearPluginAccountAvailabilityProjection();
            await connection.dispose();
        }
    });

    it('binds through real Account and machine owners and rejects a replaced occurrence before rerender', async () => {
        const accountId = 'account-surface-source';
        const machineId = 'machine-source';
        const machine = createHydratedPlainMachineFixture({ id: machineId, accountId, machine: {
            active: true, activeAt: Date.now(), presenceProtocolVersion: 1,
            daemonState: { status: 'running', pid: 17, runtimeId: 'surface-source-runtime', contributionRegistryProjectionRevision: 55 },
        } });
        const census = [
            createPlainMachineRowFixture({ id: machineId, accountId, machine }),
            createPlainMachineRowFixture({ id: 'machine-other-source', accountId }),
        ];
        const connection = await restoreServerAccountForTest({ serverUrl: 'https://surface-source.example.test',
            serverIdentityId: 'srv_surface_source', accountId: 'account-surface-source', credentials: { token: `e30.${Buffer.from(JSON.stringify({
                sub: 'account-surface-source', provenance: { v: 1, kind: 'account', authority: 'present_user' }, tokenEpoch: 0,
            })).toString('base64url')}.signature` }, request: async (url, init) => {
                const path = new URL(String(url)).pathname;
                if (path === '/v1/machines') return Response.json({ machines: census });
                if (path === '/v1/machines/read-batch') {
                    return createMachineReadBatchResponseFixture(init?.body, id => census.find(row => row.id === id) ?? null);
                }
                return null;
            } });
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) throw new Error('Account restoration did not establish a lifetime');
        const scope = lifetime.scope;
        // Restore the real Account before freezing its clock, as the Home testkit requires.
        // A cold Action import must not age this admitted Machine fixture into an offline one.
        const admittedAtMs = Date.now();
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(admittedAtMs);
        const { TokenStorage } = await import('@/auth/storage/tokenStorage');
        const credentials = (await TokenStorage.getCredentialsForServerUrl(connection.home.serverUrl))!;
        const pluginId = 'acme.surface-source';
        const entryId = `surfacePlacement:${pluginId}:home`;
        const binding = normalizePluginUiDestinationBindingV1({ pluginId, destinationId: 'home', rendererId: 'home',
            container: 'appPage', target: { kind: 'app' } });
        if (!binding) throw new Error('Source fixture must use an admitted destination');
        const sourceCustody = { kind: 'development' as const, registeredRootId: 'surface-source-root' };
        const executionOrigin = PluginMachineExecutionOriginV1Schema.parse({ serverIdentityId: 'srv_surface_source',
            sourceRef: { machineId, pluginId, sourceCustody } });
        const project = (occurrenceId: string, generation: number, phase: 'current' | 'establishing' | 'unavailable' = 'current',
            unavailableReasonCode?: string) => {
            const model = normalizePluginUiProjection({ v: 2, generation, agentsById: {}, actionsById: {}, 
                resourcesById: {}, settingsById: {}, diagnostics: [],
                installedPackagesById: { [pluginId]: { id: pluginId, displayName: 'Source surface', version: '1.0.0',
                    enabled: true, source: { kind: 'localPath', locator: 'surface-source-root' }, occurrenceId, sourceCustody, executionOrigin,
                    declaresContributionPoints: true,
                    executionTarget: { default: 'installation' } } },
                familiesById: { pluginUi: { family: 'pluginUi', entriesById: { [entryId]: {
                    id: entryId, pluginId, occurrenceId, executionOrigin, contributionKind: 'surfacePlacement', descriptorId: 'home', binding: PluginUiDestinationBindingV1Schema.parse(binding), target: binding.target,
                    renderer: { kind: 'hostedHtml', contributionId: 'home', source: artifactHtmlBundleFromBodyV1('<p>Source</p>'), requiredHostMethods: [] },
                    display: {}, headerActions: [], availability: { state: 'available', reason: 'available', diagnostics: [] },
                } } }, composerControls: { family: 'composerControls', entriesById: {
                    [`${pluginId}/review`]: {
                        id: `${pluginId}/review`, pluginId, identity: { pluginId, localId: 'review' }, occurrenceId,
                        definition: { id: 'review', label: 'Review', icon: 'preview', scopes: ['discussion'],
                            interaction: { kind: 'action', action: 'review' } },
                    },
                } } },
            });
            const union = unionPluginUiProjections([{ machineId, serverId: connection.home.id, serverIdentityId: 'srv_surface_source',
                phase, interactionEnabled: phase === 'current', projection: model,
                ...(unavailableReasonCode ? { unavailableReasonCode } : {}) }]).pluginUiProjection;
            if (!union) throw new Error('Source projection failed admission');
            if (!union.surfacePlacementsById[entryId]) throw new Error('Source placement failed canonical admission');
            return union;
        };
        const initialProjection = project('occurrence-a', 1);
        const declarationProjection = normalizePluginInstalledUiDeclarations({ [entryId]: {
            id: entryId, pluginId, contributionKind: 'surfacePlacement', descriptorId: 'home',
            binding: PluginUiDestinationBindingV1Schema.parse(binding), target: binding.target,
            renderer: { kind: 'hostedHtml', contributionId: 'home',
                source: artifactHtmlBundleFromBodyV1('<p>Source</p>'), requiredHostMethods: [] },
            display: {}, headerActions: [], availability: { state: 'available', reason: 'available', diagnostics: [] },
        } }, 'web', { id: pluginId, displayName: 'Source surface', enabled: true,
            source: { kind: 'bundled', locator: 'app-bundle:acme.surface-source' },
            declaredExecution: { daemonActions: true, contributionPoints: true } });
        let committedProjection = initialProjection;
        const machineScope = { sourceServerId: connection.home.id, sourceAccountId: accountId };
        const publishMachine = () => {
            storage.getState().applyMachines([{ ...machine, activeAt: Date.now() }], true, machineScope);
            storage.getState().markMachineListSettled(connection.home.id);
        };
        const publishPresence = (id: string, active: boolean) => {
            vi.setSystemTime(Date.now() + 1);
            storage.getState().applyMachineActivityUpdates([{ id, active, activeAt: Date.now() }], machineScope);
        };
        storage.setState({ profileScope: scope, settingsScope: scope, isDataReady: true });
        function Wrapper({ children }: React.PropsWithChildren) {
            return React.createElement(AppShellPluginUiProjectionValueProvider, { value: {
                pluginUiProjection: committedProjection, pluginBrowserProjection: null, phase: 'current', interactionEnabled: true,
                machineId: null, serverId: null, platform: 'web', accountLifetime: lifetime,
                reloadConnectedAccountProjection() {}, clientExecutableActivation: { status: 'ready' }, reloadClientExecutables() {},
            }, children });
        }
        function ContextPort() {
            const reader = useOptionalCurrentUiContextReader();
            React.useLayoutEffect(() => reader ? registerCurrentUiContextActionPort(() => reader) : undefined, [reader]);
            return null;
        }
        function ContextualWrapper({ children }: React.PropsWithChildren) {
            return React.createElement(InjectedAuthProvider, { credentials, children: React.createElement(MainAppTabStateProvider, null,
                React.createElement(AppPaneProvider, null, React.createElement(CurrentUiContextProvider, null,
                    React.createElement(ContextPort), children))) });
        }
        try {
            committedProjection = declarationProjection;
            let projectionForRender = declarationProjection;
            let pageEntryForRender = declarationProjection.surfacePlacementsById[entryId];
            const hook = await renderHook(() => usePluginSurfaceExecutionOrigin({ pluginId, projection: projectionForRender,
                entry: pageEntryForRender, includeMachineCandidates: false, enabled: isPluginSurfaceMachineBound({
                    pluginId, projection: projectionForRender, surface: pageEntryForRender!,
                }) }), { wrapper: Wrapper });
            // A cold app declaration precedes both the live Machine census and
            // its runtime contribution supply. It is unknown, not a refusal.
            await act(async () => storage.setState({ machines: {}, machineListByServerId: {}, machineRecordsByServerId: {},
                machineListStatusByServerId: { [connection.home.id]: 'loading', srv_surface_source: 'loading' } }));
            expect(Object.keys(projectionForRender.actionsById)).toHaveLength(0);
            expect(readPluginUiContributionSupplies(pageEntryForRender)).toHaveLength(0);
            expect(hook.getCurrent().selection.loading).toBe(true);
            expect(hook.getCurrent().isExecutionOriginCurrent()).toBe(false);
            // The census knows about the installation. Its non-portable
            // materialization cannot supply this surface before Describe.
            const materialization = { serverIdentityId: 'srv_surface_source', machineId,
                materializationId: 'source-installation', pluginId, version: '1.0.0', sourceClass: 'localPath' as const,
                portableRelease: false, enabled: true, trustState: 'trusted' as const, observedAt: 1, uiArtifacts: [] };
            await act(async () => {
                replacePluginAccountAvailabilityProjection({ scope, snapshot: {
                    availabilityCursor: 1, intentReads: [], materializations: [materialization], snapshots: [],
                } });
                publishMachine();
            });
            const coldProjection = (phase: 'establishing' | 'unavailable') => mergeInstalledPluginUiProjections([declarationProjection],
                unionPluginUiProjections([{ machineId, serverId: connection.home.id, serverIdentityId: 'srv_surface_source',
                    phase, interactionEnabled: false, projection: null, materializationsByPluginId: { [pluginId]: materialization } }]).pluginUiProjection)!;
            committedProjection = projectionForRender = coldProjection('establishing');
            pageEntryForRender = projectionForRender.surfacePlacementsById[entryId];
            await hook.rerender();
            expect(readPluginUiContributionSupplies(pageEntryForRender)).toHaveLength(0);
            expect(hook.getCurrent().selection.state).toMatchObject({ kind: 'unavailable', reasons: ['non_portable'] });
            expect(hook.getCurrent().selection.canExecute).toBe(false);
            expect(hook.getCurrent().isExecutionOriginCurrent()).toBe(false);
            await act(async () => storage.setState({ settings: { ...storage.getState().settings,
                ...machineAdministrationTargetPreferencesFixture(setPluginMachineExecutionOriginPreferenceFixture({}, pluginId, {
                    serverIdentityId: 'srv_surface_source', sourceRef: { pluginId, sourceCustody, machineId: 'explicit-other-machine' },
                }))} }));
            expect(hook.getCurrent().selection.loading).toBe(false);
            await act(async () => storage.setState({ settings: { ...storage.getState().settings,
                ...machineAdministrationTargetPreferencesFixture({})} }));
            expect(hook.getCurrent().selection.state).toMatchObject({ kind: 'unavailable', reasons: ['non_portable'] });
            committedProjection = projectionForRender = coldProjection('unavailable');
            pageEntryForRender = projectionForRender.surfacePlacementsById[entryId];
            await hook.rerender();
            expect(hook.getCurrent().selection.loading).toBe(false);
            committedProjection = projectionForRender = initialProjection;
            pageEntryForRender = initialProjection.surfacePlacementsById[entryId];
            await act(async () => publishMachine());
            await hook.rerender();
            let mounted = hook.getCurrent();
            expect(mounted.selectedSupply, JSON.stringify(mounted.selection.state)).toMatchObject({ occurrenceId: 'occurrence-a' });
            expect(mounted.selection.machineCandidates).toHaveLength(0);
            expect(mounted.isExecutionOriginCurrent()).toBe(true);
            // Re-description preserves this exact mounted identity, never its
            // executable authority. A definitive answer with the same refusal
            // reason is not that transient refresh and must withdraw it.
            committedProjection = projectionForRender = project('occurrence-a', 1, 'establishing');
            pageEntryForRender = projectionForRender.surfacePlacementsById[entryId];
            await hook.rerender();
            expect(hook.getCurrent().selectedSupply).toMatchObject({ occurrenceId: 'occurrence-a',
                phase: 'establishing', interactionEnabled: false });
            expect(hook.getCurrent().selection.canExecute).toBe(false);
            expect(hook.getCurrent().isExecutionOriginCurrent()).toBe(false);
            committedProjection = projectionForRender = project('occurrence-a', 1, 'current', 'plugin_source_not_ready');
            pageEntryForRender = projectionForRender.surfacePlacementsById[entryId];
            await hook.rerender();
            expect(hook.getCurrent().selectedSupply).toBeNull();
            expect(hook.getCurrent().selection.canExecute).toBe(false);
            expect(hook.getCurrent().isExecutionOriginCurrent()).toBe(false);
            committedProjection = projectionForRender = initialProjection;
            pageEntryForRender = initialProjection.surfacePlacementsById[entryId];
            await hook.rerender();
            // A published content hint can advance before its opened Machine
            // row. Keep the projection source constant to isolate inventory
            // readiness from genuine registry/occurrence replacement.
            const targetedStarted = createDeferred<void>();
            const targetedReply = createDeferred<unknown>();
            const targetSignals: AbortSignal[] = [];
            const transport = vi.spyOn(machineRpcBoundary, 'machineRpcWithServerScope').mockImplementation(async request => {
                if (request.method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) {
                    const selection = DaemonContributionRegistryProjectionDescribeRequestSchema.parse(request.payload);
                    expect(selection).toMatchObject({ selection: 'mountedActions',
                        callers: [{ pluginId, occurrenceId: 'occurrence-a', sourceCustody }], actions: [] });
                    return DaemonContributionRegistryProjectionDescribeResponseSchema.parse({ protocolVersion: 1,
                        projection: { v: 2, generation: 1, installedPackagesById: {
                            [pluginId]: { id: pluginId, displayName: 'Source surface', version: '1.0.0', enabled: true,
                                source: { kind: 'localPath', locator: 'surface-source-root' },
                                occurrenceId: 'occurrence-a', sourceCustody, executionOrigin },
                        } } });
                }
                if (request.method !== RPC_METHODS.DAEMON_PLUGIN_UI_TARGETED_CONTRIBUTIONS_READ || !request.signal) {
                    throw new Error('The diagnostic expects only a signal-bound targeted Machine read');
                }
                targetSignals.push(request.signal);
                targetedStarted.resolve();
                return targetedReply.promise;
            });
            // Sibling consumers share the mounted AppShell publisher. Creating
            // another provider would replace its process-wide committed reader.
            const targetHook = await renderHook(() => {
                const origin = usePluginSurfaceExecutionOrigin({ pluginId, projection: initialProjection,
                    entry: initialProjection.surfacePlacementsById[entryId], includeMachineCandidates: false, enabled: true });
                const occurrenceId = origin.selectedSupply?.occurrenceId;
                const targeted = useMountedTargetedContributions({ machineId, serverId: connection.home.id, pluginId,
                    accountLifetime: lifetime,
                    mountedOccurrenceId: occurrenceId, enabled: Boolean(occurrenceId) });
                return { origin, targeted };
            });
            try {
                await targetedStarted.promise;
                expect(targetHook.getCurrent().origin.selectedSupply).toMatchObject({ occurrenceId: 'occurrence-a' });
                expect(targetSignals[0]?.aborted).toBe(false);
                const revisionScope = { machineId, serverId: connection.home.id };
                const revisionBefore = getMachineContributionRegistryProjectionRevision(revisionScope);
                const pendingMachine = { ...machine, keyBasis: { metadataVersion: machine.metadataVersion + 1,
                    daemonStateVersion: machine.daemonStateVersion + 1, dataEncryptionKey: machine.dataEncryptionKey ?? null } };
                await act(async () => storage.getState().applyMachines([pendingMachine], false,
                    { sourceServerId: connection.home.id, sourceAccountId: scope.accountId }));
                await flushHookEffects({ cycles: 3, turns: 2 });
                expect(readMachineInventoryRowReadiness(storage.getState().machines[machineId]!)).toBe('pending');
                expect(getMachineContributionRegistryProjectionRevision(revisionScope)).toBe(revisionBefore);
                expect(targetHook.getCurrent().origin.selection.canExecute).toBe(false);
                expect(targetHook.getCurrent().origin.selection.state).toMatchObject({ kind: 'selected' });
                expect(targetHook.getCurrent().origin.selectedSupply).toMatchObject({ occurrenceId: 'occurrence-a' });
                expect(targetSignals[0]?.aborted).toBe(false);
                const openedMachine = { ...pendingMachine, metadataVersion: pendingMachine.keyBasis.metadataVersion,
                    daemonStateVersion: pendingMachine.keyBasis.daemonStateVersion };
                await act(async () => storage.getState().applyMachines([openedMachine], false,
                    { sourceServerId: connection.home.id, sourceAccountId: scope.accountId }));
                await flushHookEffects({ cycles: 3, turns: 2 });
                expect(readMachineInventoryRowReadiness(storage.getState().machines[machineId]!)).toBe('available');
                expect(getMachineContributionRegistryProjectionRevision(revisionScope)).toBe(revisionBefore);
                expect(targetHook.getCurrent().origin.selection.canExecute).toBe(true);
                expect(targetHook.getCurrent().origin.selectedSupply).toMatchObject({ occurrenceId: 'occurrence-a' });
                expect(targetSignals).toHaveLength(1);
                expect(targetSignals[0]?.aborted).toBe(false);
                targetedReply.resolve(DaemonPluginUiTargetedContributionsReadResponseSchema.parse({ status: 'current',
                    targetedContributions: { target: { pluginId, occurrenceId: 'occurrence-a', sourceCustody }, points: [] },
                    targetedSurfaceMounts: [] }));
                await flushHookEffects({ cycles: 3, turns: 2 });
                expect(targetHook.getCurrent().targeted).toMatchObject({ phase: 'ready',
                    targetedContributions: { target: { pluginId, occurrenceId: 'occurrence-a' } } });
            } finally {
                targetedReply.resolve(undefined);
                await targetHook.unmount();
                transport.mockRestore();
                await act(async () => storage.getState().applyMachines([machine], false,
                    { sourceServerId: connection.home.id, sourceAccountId: scope.accountId }));
            }
            // The intentional inventory round-trip above may replace semantic
            // selection facts. The next checks concern unrelated rerenders of
            // the now-settled selection, not its pre-round-trip object identity.
            await hook.rerender();
            mounted = hook.getCurrent();
            const composerEntry = initialProjection.composerControlsById[`${pluginId}/review`];
            expect(composerEntry).toBeDefined();
            const composerOrigin = await renderHook(() => usePluginSurfaceExecutionOrigin({ pluginId,
                projection: initialProjection, entry: composerEntry, enabled: true, includeMachineCandidates: false,
            }));
            expect(composerOrigin.getCurrent().selectedSupply).toMatchObject({ machineId, occurrenceId: 'occurrence-a' });
            expect(composerOrigin.getCurrent().isExecutionOriginCurrent()).toBe(true);
            committedProjection = project('replacement-occurrence', 2);
            await hook.rerender();
            expect(composerOrigin.getCurrent().isExecutionOriginCurrent()).toBe(false);
            await composerOrigin.unmount();
            committedProjection = initialProjection;
            // Restore the source through the same AppShell publication owner.
            await hook.rerender();
            // Currentness is read during controller construction in render.
            // Inspecting authority must not persist a last-use hint or notify
            // other mounted Settings consumers. An actual invocation still does.
            expect(readPluginMachineExecutionLastUsedTarget(scope, pluginId)).toBeNull();
            await act(async () => { expect(mounted.selection.resolveExecutionOrigin()?.origin).toEqual(executionOrigin); });
            expect(readPluginMachineExecutionLastUsedTarget(scope, pluginId))
                .toEqual({ serverIdentityId: executionOrigin.serverIdentityId, machineId });
            // The composer replaced and restored the committed source above,
            // and this invocation deliberately wrote the last-use input. Take
            // the settled baseline after those changes, not before them.
            mounted = hook.getCurrent();
            // Route chrome can rerender while a picker opens. An equivalent
            // page snapshot is not a new plugin selection or resolving state.
            pageEntryForRender = { ...pageEntryForRender! };
            await hook.rerender();
            expect(hook.getCurrent().selection.state).toBe(mounted.selection.state);
            expect(hook.getCurrent().selection.selectedOrigin).toBe(mounted.selection.selectedOrigin);
            // Availability can be settled while this exact Machine's producer
            // is still establishing. An unavailable producer is not pending.
            await act(async () => {
                replacePluginAccountAvailabilityProjection({ scope, snapshot: {
                    availabilityCursor: 1, intentReads: [], materializations: [], snapshots: [],
                } });
            });
            committedProjection = projectionForRender = project('occurrence-a', 1, 'establishing');
            pageEntryForRender = projectionForRender.surfacePlacementsById[entryId];
            await hook.rerender();
            expect(hook.getCurrent().selection.storedTarget).toBeNull();
            // The same selection feeds the page/Settings Run-on chip: an
            // establishing producer cannot be presented as an empty census.
            expect(hook.getCurrent().selection.loading).toBe(true);
            await act(async () => {
                storage.setState({ settings: { ...storage.getState().settings,
                    ...machineAdministrationTargetPreferencesFixture(setPluginMachineExecutionOriginPreferenceFixture({}, pluginId, executionOrigin))} });
            });
            for (const phase of ['establishing', 'unavailable'] as const) {
                committedProjection = projectionForRender = project('occurrence-a', 1, phase);
                pageEntryForRender = projectionForRender.surfacePlacementsById[entryId];
                await hook.rerender();
                expect(hook.getCurrent().selection.loading).toBe(phase === 'establishing');
                expect(hook.getCurrent().selection.canExecute).toBe(false);
            }
            const unavailableSupply = readPluginUiContributionSupplies(pageEntryForRender)[0]!;
            pageEntryForRender = { ...pageEntryForRender!, hostSupplies: [unavailableSupply, {
                ...unavailableSupply, machineId: 'unrelated-establishing-machine', phase: 'establishing',
                executionOrigin: PluginMachineExecutionOriginV1Schema.parse({ serverIdentityId: 'srv_surface_source',
                    sourceRef: { machineId: 'unrelated-establishing-machine', pluginId, sourceCustody } }),
            }] };
            await hook.rerender();
            expect(hook.getCurrent().selection.loading).toBe(false);
            committedProjection = projectionForRender = initialProjection;
            pageEntryForRender = initialProjection.surfacePlacementsById[entryId];
            clearPluginAccountAvailabilityProjection();
            await act(async () => storage.setState({ settings: { ...storage.getState().settings,
                ...machineAdministrationTargetPreferencesFixture({})} }));
            await hook.rerender();
            // A presence flap withdraws executable authority while keeping the mounted producer.
            expect(hook.getCurrent().isExecutionOriginCurrent()).toBe(true);
            // The page's own column is mounted under its own id and runs on the page's Machine.
            const shownPage = pageEntryForRender!;
            if (!isPluginUiDestinationSurfacePlacementProjection(shownPage)) throw new Error('The fixture page is not a destination');
            const column = resolvePluginPages({ target: { kind: 'app' }, placements: [{ ...shownPage, column: {
                binding: shownPage.binding, renderer: shownPage.renderer, availability: shownPage.availability } }],
            })[0]?.columnPlacement;
            if (!column) throw new Error('The page has no column');
            expect(column.id).not.toBe(shownPage.id);
            pageEntryForRender = column;
            await hook.rerender();
            expect(hook.getCurrent().isExecutionOriginCurrent()).toBe(true);
            pageEntryForRender = shownPage;
            await hook.rerender();
            await act(async () => publishPresence(machineId, false));
            await hook.rerender();
            expect(hook.getCurrent().selection.canExecute).toBe(false);
            expect(hook.getCurrent().isExecutionOriginCurrent()).toBe(false);
            expect(hook.getCurrent().selectedSupply).toBe(mounted.selectedSupply);
            // Offline settles the Run-on chip and body even while Account
            // availability has not returned. No daemon read can finish offline.
            committedProjection = projectionForRender = project('occurrence-a', 1, 'establishing');
            pageEntryForRender = projectionForRender.surfacePlacementsById[entryId];
            await hook.rerender();
            expect(hook.getCurrent().selection.state).toMatchObject({ kind: 'unavailable', reasons: ['offline'] });
            expect(hook.getCurrent().selection.loading).toBe(false);
            expect(hook.getCurrent().loading).toBe(false);
            committedProjection = projectionForRender = initialProjection;
            pageEntryForRender = initialProjection.surfacePlacementsById[entryId];
            await act(async () => publishPresence(machineId, true));
            await hook.rerender();
            expect(hook.getCurrent().isExecutionOriginCurrent()).toBe(true);
            // Origin selection belongs to the plugin, not the currently open
            // page. Another current installation may expose a different page.
            const otherMachineId = 'machine-other-source';
            const otherMachine = createHydratedPlainMachineFixture({ id: otherMachineId, accountId,
                machine: { active: true, activeAt: Date.now(), presenceProtocolVersion: 1 } });
            const otherEntryId = `surfacePlacement:${pluginId}:other`;
            const otherEntry = { ...initialProjection.surfacePlacementsById[entryId]!, id: otherEntryId,
                hostOrigin: null, hostSupplies: readPluginUiContributionSupplies(initialProjection.surfacePlacementsById[entryId]).map(supply => ({
                    ...supply, machineId: otherMachineId, executionTargetDefault: false,
                    executionOrigin: { serverIdentityId: 'srv_surface_source', sourceRef: {
                        machineId: otherMachineId, pluginId, sourceCustody: { kind: 'development' as const, registeredRootId: 'other-root' },
                    } },
                })) };
            const pageEntry = { ...initialProjection.surfacePlacementsById[entryId]!, hostSupplies:
                readPluginUiContributionSupplies(initialProjection.surfacePlacementsById[entryId]).map(supply => ({ ...supply, executionTargetDefault: false })) };
            // This page-only neighbor deliberately has no default Composer supply.
            const multiProjection = { ...initialProjection, composerControlsById: {},
                surfacePlacementsById: { [entryId]: pageEntry, [otherEntryId]: otherEntry } };
            await act(async () => {
                storage.getState().applyMachines([otherMachine], false, machineScope);
                storage.setState({ settings: { ...storage.getState().settings, ...machineAdministrationTargetPreferencesFixture({})} });
            });
            committedProjection = multiProjection;
            await hook.rerender();
            const multiHook = await renderHook(() => usePluginSurfaceExecutionOrigin({ pluginId, projection: multiProjection,
                entry: pageEntry, enabled: true }));
            expect(multiHook.getCurrent().selection.state).toMatchObject({ kind: 'selected', selectionSource: 'auto',
                origin: { sourceRef: { machineId } } });
            expect(multiHook.getCurrent().selectedSupply?.machineId).toBe(machineId);
            const savedOtherOrigin = readPluginUiContributionSupplies(otherEntry)[0]?.executionOrigin;
            if (!savedOtherOrigin || !('sourceRef' in savedOtherOrigin)) throw new Error('Other source must have an exact origin');
            // A second mounted consumer shares the incumbent Auto choice. An
            // explicit pin can still select a Machine without this page.
            await act(async () => storage.setState({ settings: { ...storage.getState().settings,
                ...machineAdministrationTargetPreferencesFixture(setPluginMachineExecutionOriginPreferenceFixture({}, pluginId, savedOtherOrigin))} }));
            expect(multiHook.getCurrent().selection.state).toMatchObject({ kind: 'selected', selectionSource: 'pinned',
                origin: savedOtherOrigin });
            expect(multiHook.getCurrent().selectedSupply).toBeNull();
            await multiHook.unmount();
            await act(async () => storage.setState({ settings: { ...storage.getState().settings,
                ...machineAdministrationTargetPreferencesFixture({})} }));
            const savedPreferences = { v: 1 as const, pluginExecutionOriginsByPluginId: { [pluginId]: savedOtherOrigin } };
            const retiredAccountSettings = { machineAdministrationSelectionsV1: savedPreferences };
            await act(async () => storage.setState({ settingsVersion: 1, settings: { ...storage.getState().settings,
                ...retiredAccountSettings } }));
            let contextualMachineId = machineId;
            const contextual = await renderHook(() => usePluginSurfaceExecutionOrigin({ pluginId, projection: multiProjection,
                entry: pageEntry, enabled: true, contextualTarget: { serverIdentityId: 'srv_surface_source', machineId: contextualMachineId } }), { wrapper: ContextualWrapper });
            expect(contextual.getCurrent().selectedSupply?.machineId).toBe(machineId);
            expect(contextual.getCurrent().isExecutionOriginCurrent()).toBe(true);
            const actionAccount = await captureLazyActionAccountContext(connection.home.id);
            const owner = createPluginExecutionOriginActionDeps(actionAccount).pluginExecutionOriginAction!;
            const executor = createActionExecutor(createActionExecutorBoundaryFixture({ pluginExecutionOriginAction: owner }));
            const invoke = async (actionId: Parameters<typeof owner>[0]['actionId'], input: unknown) => {
                const result = await executor.execute(actionId, input, { surface: 'agent', authority: 'account_automation' });
                expect(result.ok).toBe(true);
                return result.ok ? result.result : null;
            };
            const inventory = await invoke('plugins.execution_origin.list', { pluginId, contextual: true });
            expect(inventory).toMatchObject({ status: 'available', contextualTargets: [{ commandId: expect.any(String) }] });
            const target = (inventory as { contextualTargets: readonly { commandId: string }[] }).contextualTargets[0]!;
            const contextualTarget = { commandId: target.commandId };
            expect(await invoke('plugins.execution_origin.list', { pluginId, contextualTarget }))
                .toMatchObject({ status: 'available', storedOrigin: null, selectedOrigin: readPluginUiContributionSupplies(pageEntry)[0]?.executionOrigin });
            await act(async () => { expect(await invoke('plugins.execution_origin.set', { pluginId, contextualTarget, origin: savedOtherOrigin }))
                .toEqual({ status: 'applied' }); });
            expect(contextual.getCurrent().selection.resolveExecutionOrigin()?.machineTarget.target.machineId,
                JSON.stringify({ state: contextual.getCurrent().selection.state, canExecute: contextual.getCurrent().selection.canExecute,
                    lifetimeCurrent: lifetime.isCurrent(), scope, settingsScope: storage.getState().settingsScope,
                    machines: storage.getState().machines })).toBe(otherMachineId);
            expect(storage.getState().settings).toMatchObject(retiredAccountSettings);
            expect(await invoke('plugins.execution_origin.set', { pluginId, contextualTarget,
                origin: { ...savedOtherOrigin, sourceRef: { ...savedOtherOrigin.sourceRef, machineId: 'absent' } } })).toEqual({ status: 'unavailable' });
            await act(async () => { expect(await invoke('plugins.execution_origin.clear', { pluginId, contextualTarget })).toEqual({ status: 'applied' }); });
            expect(contextual.getCurrent().selectedSupply?.machineId).toBe(machineId);
            await act(async () => publishPresence(otherMachineId, false));
            expect(await invoke('plugins.execution_origin.set', { pluginId, contextualTarget, origin: savedOtherOrigin })).toEqual({ status: 'unavailable' });
            await act(async () => publishPresence(otherMachineId, true));
            await act(async () => { expect(await contextual.getCurrent().selection.selectOrigin(savedOtherOrigin)).toMatchObject({ status: 'applied' }); });
            expect(contextual.getCurrent().selection.resolveExecutionOrigin()?.machineTarget.target.machineId).toBe(otherMachineId);
            expect(storage.getState().settings).toMatchObject(retiredAccountSettings);
            await act(async () => { await contextual.getCurrent().selection.clearOrigin(); });
            expect(contextual.getCurrent().selectedSupply?.machineId).toBe(machineId);
            const stalePicker = contextual.getCurrent().selection.selectOrigin;
            contextualMachineId = otherMachineId;
            await contextual.rerender();
            expect(await invoke('plugins.execution_origin.list', { pluginId, contextualTarget })).toEqual({ status: 'unavailable',
                reason: { code: 'contextual_target_unavailable', phase: 'selection', retryable: false } });
            expect(await invoke('plugins.execution_origin.clear', { pluginId, contextualTarget })).toEqual({ status: 'unavailable' });
            expect(await stalePicker(savedOtherOrigin)).toEqual({ status: 'unavailable' });
            await act(async () => { storage.setState({ settingsScope: { ...scope, accountId: 'other-account' } }); });
            expect(await invoke('plugins.execution_origin.list', { pluginId, contextual: true })).toEqual({ status: 'unavailable',
                reason: { code: 'account_scope_unavailable', phase: 'selection', retryable: false } });
            await act(async () => { storage.setState({ settingsScope: scope }); });
            await contextual.unmount();
            expect(await invoke('plugins.execution_origin.set', { pluginId, contextualTarget, origin: savedOtherOrigin })).toEqual({ status: 'unavailable' });
            actionAccount.dispose();
            await act(async () => {
                clearMachineAdministrationTargetObservation(scope, `plugin.lastRunOn:${pluginId}`);
                storage.setState({ settings: { ...storage.getState().settings,
                    ...{ machineAdministrationSelectionsV1: { v: 1, pluginExecutionOriginsByPluginId: {} } } } });
            });
            committedProjection = initialProjection;
            await hook.rerender();
            const supply = mounted.selectedSupply;
            if (!supply?.executionOrigin) throw new Error('Selected source supply must retain its exact origin');
            const action = { id: 'refresh', pluginId, occurrenceId: 'occurrence-a', title: 'Refresh', scopes: ['session'],
                surfaces: ['ui'], execution: { target: 'daemon' }, dangerLevel: 'safe', available: true } satisfies PluginProjectedActionV2;
            const execute = vi.fn(async () => ({ supported: true as const, result: { ok: true as const, result: { refreshed: true } } }));
            const controller = createBoundPluginSurfaceController({ facts: {
                pluginId, contributionId: 'home', surfaceId: entryId, placement: 'appSurface', platform: 'web', channel: 'internal',
                machineId: supply.machineId, serverId: supply.serverId,
                occurrenceId: supply.occurrenceId, executionOrigin: supply.executionOrigin, accountLifetime: lifetime,
                interactionEnabled: true, daemonInteractionEnabled: true,
                resolveContributedAction: createPluginUiProjectedActionResolver({ [`${pluginId}/refresh`]: action }),
            }, binding: { executeContributedAction: execute, isExecutionOriginCurrent: mounted.isExecutionOriginCurrent } });
            expect(controller.hostApi.installedMethods).toContain('executeAction');
            expect(readPluginMachineExecutionLastUsedTarget(scope, pluginId)).toBeNull();
            await act(async () => { await expect(controller.dispatchAction({ pluginId, localId: 'refresh' })).resolves.toEqual({ refreshed: true }); });
            expect(readPluginMachineExecutionLastUsedTarget(scope, pluginId))
                .toEqual({ serverIdentityId: executionOrigin.serverIdentityId, machineId });
            expect(execute).toHaveBeenCalledWith(machineId, expect.objectContaining({ serverId: connection.home.id,
                expectedContributorOccurrenceId: 'occurrence-a', qualifiedActionId: `${pluginId}/refresh`, isCurrent: expect.any(Function),
                invocation: { kind: 'mountedPluginSurface', mountedBinding: {
                    pluginId, contributionLocalId: 'home', occurrenceId: 'occurrence-a', sourceCustody,
                } } }));
            execute.mockClear();
            committedProjection = project('occurrence-b', 2);
            await hook.rerender();
            // Deliberately hold the mounted entry at A: the committed owner has B.
            expect(mounted.isExecutionOriginCurrent()).toBe(false);
            await expect(controller.dispatchAction({ pluginId, localId: 'refresh' })).resolves.toMatchObject({ code: 'unavailable' });
            expect(execute).not.toHaveBeenCalled();
            expect(controller.isCurrent()).toBe(true);
            controller.dispose();
            await act(async () => { storage.setState({ settingsScope: { ...scope, accountId: 'other-account' } }); });
            expect(hook.getCurrent().isExecutionOriginCurrent()).toBe(false);
            await hook.unmount();
        } finally { clearPluginAccountAvailabilityProjection(); await connection.dispose(); }
    });
    it('keeps local presentation machine-free but recognizes packaged renderer daemon methods', () => {
        expect(isPluginSurfaceMachineBound({ pluginId: 'acme.panel', projection: EMPTY_PLUGIN_UI_PROJECTION,
            surface: { renderer: { kind: 'hostedHtml', contributionId: 'home', requiredHostMethods: ['context', 'openSurface'] } } })).toBe(false);
        expect(isPluginSurfaceMachineBound({ pluginId: 'acme.panel', projection: EMPTY_PLUGIN_UI_PROJECTION,
            surface: { renderer: { kind: 'hostedHtml', contributionId: 'home', requiredHostMethods: ['readResource', 'watchResource'] } } })).toBe(false);
        expect(isPluginSurfaceMachineBound({ pluginId: 'acme.panel', projection: EMPTY_PLUGIN_UI_PROJECTION,
            surface: { renderer: { kind: 'hostedHtml', contributionId: 'home', requiredHostMethods: [] },
                runtime: { resourceCapability: { readable: false, dynamic: true } } } })).toBe(false);
        expect(isPluginSurfaceMachineBound({ pluginId: 'acme.panel', projection: EMPTY_PLUGIN_UI_PROJECTION,
            surface: { renderer: { kind: 'hostedHtml', contributionId: 'home', requiredHostMethods: ['selectActionInput'] } } })).toBe(true);
        expect(isPluginSurfaceMachineBound({ pluginId: 'acme.panel', projection: {
            ...EMPTY_PLUGIN_UI_PROJECTION,
            reactNativeBundlesById: { 'reactNativeBundle:acme.panel:home': {
                id: 'reactNativeBundle:acme.panel:home', pluginId: 'acme.panel', contributionKind: 'reactNativeBundle',
                contributionId: 'home', requiredHostMethods: [],
            } },
        }, surface: { renderer: { kind: 'reactNative', contributionId: 'home' },
            runtime: { resourceCapability: { readable: true, dynamic: false } } } })).toBe(true);
    });
    it('recognizes declaration-owned Machine requirements before any runtime supplier or Action arrives', () => {
        const surface = { renderer: { kind: 'hostedHtml', contributionId: 'home', requiredHostMethods: ['executeAction'] } };
        const installed = { id: 'acme.panel', displayName: 'Panel', enabled: true,
            source: { kind: 'bundled', locator: 'app-bundle:acme.panel' },
            declaredExecution: { daemonActions: true, contributionPoints: false } } satisfies PluginUiInstalledPackageProjection;
        const projection = { ...EMPTY_PLUGIN_UI_PROJECTION, installedPackagesById: { 'acme.panel': installed } };
        expect(isPluginSurfaceMachineBound({ pluginId: installed.id, projection, surface })).toBe(true);
        expect(isPluginSurfaceMachineBound({ pluginId: installed.id,
            projection: { ...projection, installedPackagesById: { [installed.id]: { ...installed,
                declaredExecution: { daemonActions: false, contributionPoints: false } } } }, surface })).toBe(false);
        expect(isPluginSurfaceMachineBound({ pluginId: installed.id, projection,
            surface: { renderer: { ...surface.renderer, requiredHostMethods: ['context'] } } })).toBe(false);
        expect(isPluginSurfaceMachineBound({ pluginId: installed.id,
            projection: { ...projection, installedPackagesById: { [installed.id]: { ...installed,
                declaredExecution: { daemonActions: false, contributionPoints: true } } } },
            surface: { renderer: { ...surface.renderer, requiredHostMethods: ['context'] } } })).toBe(true);
    });
    it('requests the supplying Machine for a portable declarative page that uses its daemon Action', async () => {
        const { createStablePluginDeclarativeModel } = await import('@happier-dev/protocol/plugins/contributions/ui');
        const pluginId = 'acme.notebook';
        const installed = { id: pluginId, displayName: 'Notebook', enabled: true,
            source: { kind: 'archive', locator: '/tmp/notebook.tgz' },
            declaredExecution: { daemonActions: true, contributionPoints: false } } satisfies PluginUiInstalledPackageProjection;
        const projection = { ...EMPTY_PLUGIN_UI_PROJECTION, installedPackagesById: { [pluginId]: installed } };
        const root = { kind: 'group', title: 'Notebook', children: [
            { kind: 'text', text: 'Hello from QA notebook' },
            { kind: 'action', action: 'save-note', label: 'Save note', input: { note: 'hello' } },
        ] };
        const forRoot = (root: unknown) => ({
            renderer: { kind: 'declarative', contributionId: 'notebook', model: createStablePluginDeclarativeModel({
                pluginId,
                renderer: { id: 'notebook', kind: 'declarative', root },
                settings: [],
                actions: [{ pluginId, localId: 'save-note' }],
                availability: { visible: true, enabledActions: {} },
            }) },
        });
        expect(readPluginSurfaceMachineDemand({ pluginId, projection,
            surface: forRoot({ kind: 'text', text: 'Hello from QA notebook' }) })).toBe('none');
        expect(readPluginSurfaceMachineDemand({ pluginId, projection, surface: forRoot(root) })).toBe('actions');
    });
    it('binds the reloaded Data View page to a computer before any computer has supplied it', () => {
        const { id, contributes } = analyticsViewsPlugin.manifest;
        const renderer = contributes?.ui?.renderers?.find(candidate => candidate.id === ANALYTICS_VIEW_DETAIL_RENDERER_ID);
        if (renderer?.kind !== 'reactNative') throw new Error('The Data View page is unavailable');
        const installed = { id, displayName: 'Data Views', enabled: true,
            source: { kind: 'bundled', locator: `app-bundle:${id}` },
            declaredExecution: { daemonActions: true, contributionPoints: false } } satisfies PluginUiInstalledPackageProjection;
        expect(isPluginSurfaceMachineBound({ pluginId: id,
            projection: { ...EMPTY_PLUGIN_UI_PROJECTION, installedPackagesById: { [id]: installed } },
            surface: { renderer: { kind: renderer.kind, contributionId: renderer.id, requiredHostMethods: renderer.requiredHostMethods } },
        })).toBe(true);
    });
    it('presents the bundled Environment Workbench before the Home selects its Action carrier', () => {
        const pluginId = 'happier.database';
        const installed = { id: pluginId, displayName: 'Database', enabled: true,
            source: { kind: 'bundled', locator: 'app-bundle:happier.database' },
            declaredExecution: { daemonActions: true, contributionPoints: false } } satisfies PluginUiInstalledPackageProjection;
        const projection = { ...EMPTY_PLUGIN_UI_PROJECTION, installedPackagesById: { [pluginId]: installed } };
        const surface = {
            pluginId,
            binding: { targetKind: 'deploymentEnvironment', destination: { pluginId, localId: 'database-environment-workbench' } },
            renderer: { kind: 'reactNative', contributionId: 'database-workbench-native', requiredHostMethods: ['executeAction', 'actionControl'] },
            hostAccountOrigin: { accountId: 'guest', serverId: 'home', custodyId: 'database-bundled',
                sourceCustody: { kind: 'bundled_first_party', packagedRuntime: { kind: 'source_declaration', packageName: '@happier-dev/plugins-database-workbench' } } },
        };
        expect(readPluginSurfaceMachineDemand({ pluginId, projection, surface })).toBe('none');
        expect(readPluginSurfaceMachineDemand({ pluginId, projection,
            surface: { ...surface, binding: { ...surface.binding, targetKind: 'app' } } })).toBe('actions');
    });

    it('recognizes daemon-projected declaresDaemonActions when actionsById is stripped (warm cache)', () => {
        const surface = { renderer: { kind: 'reactNative', contributionId: 'tickets', requiredHostMethods: ['context', 'executeAction'] } };
        const installed = { id: 'fixture.other-external-tickets', displayName: 'Other Tickets', enabled: true,
            source: { kind: 'localPath', locator: '/tmp/other-tickets' },
            declaresContributionPoints: false,
            declaresDaemonActions: true } satisfies PluginUiInstalledPackageProjection;
        const projection = { ...EMPTY_PLUGIN_UI_PROJECTION, installedPackagesById: { [installed.id]: installed } };
        expect(readPluginSurfaceMachineDemand({ pluginId: installed.id, projection, surface })).toBe('actions');
        expect(isPluginSurfaceMachineBound({ pluginId: installed.id, projection, surface })).toBe(true);
        expect(readPluginSurfaceMachineDemand({
            pluginId: installed.id,
            projection: { ...projection, installedPackagesById: { [installed.id]: { ...installed, declaresDaemonActions: false } } },
            surface,
        })).toBe('none');
    });
    it('tells a surface that reads its own data on a Machine from one bound only by its plugin\'s Actions or contributed sources', () => {
        // Triage's My tasks: Account Actions and contributed task sources; its plugin also has daemon Actions.
        const surface = { renderer: { kind: 'hostedHtml', contributionId: 'tasks', requiredHostMethods: ['executeAction', 'openSurface'] } };
        const installed = { id: 'acme.tasks', displayName: 'Tasks', enabled: true,
            source: { kind: 'bundled', locator: 'app-bundle:acme.tasks' },
            declaredExecution: { daemonActions: false, contributionPoints: true } } satisfies PluginUiInstalledPackageProjection;
        const projection = { ...EMPTY_PLUGIN_UI_PROJECTION, installedPackagesById: { [installed.id]: installed } };
        const withDaemonActions = { ...projection, installedPackagesById: {
            [installed.id]: { ...installed, declaredExecution: { daemonActions: true, contributionPoints: true } } } };
        expect(readPluginSurfaceMachineDemand({ pluginId: installed.id, projection, surface })).toBe('contributionPoints');
        expect(readPluginSurfaceMachineDemand({ pluginId: installed.id, projection: withDaemonActions, surface })).toBe('actions');
        // Still Machine-bound: contributed sources and daemon Actions run on the selected Machine.
        expect(isPluginSurfaceMachineBound({ pluginId: installed.id, projection: withDaemonActions, surface })).toBe(true);
        // Channels' Home widget: it declares the Resources it reads, before any supplier grants the capability.
        expect(readPluginSurfaceMachineDemand({ pluginId: installed.id, projection: withDaemonActions,
            surface: { ...surface, resources: [{ pluginId: installed.id, localId: 'bindings-v1' }] } })).toBe('data');
        expect(readPluginSurfaceMachineDemand({ pluginId: installed.id, projection,
            surface: { ...surface, runtime: { resourceCapability: { readable: true, dynamic: false } } } })).toBe('data');
        // Declared Resources alone never make an unbound surface Machine-bound (Account-owned Resources).
        expect(readPluginSurfaceMachineDemand({ pluginId: installed.id, projection: EMPTY_PLUGIN_UI_PROJECTION,
            surface: { ...surface, resources: [{ pluginId: installed.id, localId: 'bindings-v1' }] } })).toBe('none');
    });
    it('derives Resource execution requirements from the selected surface descriptor', () => {
        const surface = {
            renderer: { kind: 'hostedHtml', contributionId: 'settings', requiredHostMethods: [] },
            runtime: { resourceCapability: { readable: true, dynamic: false } },
        };
        expect(isPluginSurfaceMachineBound({ pluginId: 'acme.panel', projection: EMPTY_PLUGIN_UI_PROJECTION,
            surface })).toBe(true);
    });
    it('leaves malformed host requirements to renderer admission without attempting execution selection', () => {
        expect(isPluginSurfaceMachineBound({ pluginId: 'acme.panel', projection: EMPTY_PLUGIN_UI_PROJECTION,
            surface: { renderer: { kind: 'hostedHtml', contributionId: 'home', requiredHostMethods: ['not-a-host-method'] },
                runtime: { resourceCapability: { readable: true, dynamic: true } } } })).toBe(false);
    });
    it('recognizes a header-only daemon declaration before an execution supplier is selected', () => {
        const action = { id: 'refresh', pluginId: 'acme.panel', occurrenceId: 'header-action-occurrence', title: 'Refresh', scopes: ['session'],
            surfaces: ['ui'], execution: { target: 'daemon' }, dangerLevel: 'safe', available: false } satisfies PluginProjectedActionV2;
        expect(isPluginSurfaceMachineBound({ pluginId: 'acme.panel',
            projection: { ...EMPTY_PLUGIN_UI_PROJECTION, actionsById: { 'acme.panel/refresh': action } },
            surface: { renderer: { kind: 'hostedHtml', contributionId: 'home', requiredHostMethods: ['context'] },
                headerActions: [{ command: { kind: 'executeAction', action: { pluginId: 'acme.panel', localId: 'refresh' } } }] },
        })).toBe(true);
    });
});
