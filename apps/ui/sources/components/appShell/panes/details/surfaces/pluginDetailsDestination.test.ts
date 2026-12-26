import * as React from 'react';
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { normalizePluginUiDestinationBindingV1 } from '@happier-dev/protocol/plugins/ui';
import { PluginMachineExecutionOriginV1Schema } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
// Registers the shared react-native mock; it must evaluate before any module that loads plugin-ui, or plugin-ui binds the unmocked stub and
// the Platform this file sets is not the one it reads.
import { installSessionDetailsPanelCommonModuleMocks } from '@/components/sessions/panes/sessionDetailsPanelTestHelpers';
import { installSessionPaneRuntimeTestHarness } from '@/components/sessions/panes/sessionPaneRuntimeTestHarness';

import {
    createPluginSurfaceLaunchAuthority,
    resolvePluginSurfaceLaunchAuthority,
    resolveSelectedPluginSurfaceLaunchAuthority,
} from '@/components/plugins/surfaces/pluginSurfaceLaunchAuthority';
import type { DetailsSurfaceRenderInputV1 } from '@/components/appShell/panes/details/surfaces';
import { HappierPressable } from '@happier-dev/plugin-ui/presentation';
import { createLayoutChangeEvent } from '@/dev/testkit/fixtures/nativeEventFixtures';
import { hitAreaOverlap, readHitArea } from '@/dev/testkit/harness/hitFrameReach';
import { createMachineFixture, renderHook, renderScreen as renderPanelScreen } from '@/dev/testkit';
import { createPluginDeclarativeModelFixture } from '@/dev/testkit/fixtures/pluginDeclarativeModelFixture';
import { storage } from '@/sync/domains/state/storageStore';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import type { DetailsTabState } from '../workspace/detailsWorkspaceTypes';
import {
    EMPTY_PLUGIN_UI_PROJECTION,
    type PluginUiProjectionModel,
    type PluginUiSurfacePlacementProjection,
} from '@/sync/domains/plugins/ui/projection';
import type { BoundPluginSurfaceBinding } from '@/components/plugins/surfaces/boundPluginSurfaceController';
import { readPluginSurfaceHostApiErrorPayload } from '@/components/plugins/surfaces/createPluginSurfaceHostApi';
import { PluginUiSurfaceContextV1Schema } from '@happier-dev/protocol/plugins/ui/surfaceContext';
import type { PluginUiProjectionPhase } from '@/sync/domains/plugins/ui/usePluginUiProjectionCurrentness';
import { PluginSurfacePlacementHost } from '@/components/plugins/surfaces';
import { createPluginSurfaceDestinationNavigationBinding } from '@/components/plugins/surfaces/pluginSurfaceDestinationNavigation';
import { DetailsSurfaceTabLifetimeScope } from '../workspace/detailsTabLifetime';
import { SessionCockpitBottomChromeHeightContext } from '@/components/workspaceCockpit/session/SessionCockpitChromeRegistry';

import {
    createPluginDetailsDestinationResource,
    createPluginDetailsDestinationSurfaceRenderer,
    createPluginDetailsDestinationTab,
    bindPluginDetailsDestinationOpenSurface,
    PluginDetailsDestinationLaunchScope,
    resolvePluginDetailsDestinationPlacement,
    usePluginDetailsDestinationOpenSurfaceHandler,
    usePluginDetailsDestinationLaunchStaging,
    usePluginDetailsPaneLaunch,
    usePluginDetailsPaneLaunchStaging,
} from './pluginDetailsDestination';

installSessionDetailsPanelCommonModuleMocks();
const runtime = installSessionPaneRuntimeTestHarness({ sessionId: 'session-1' });
beforeEach(() => {
    const machine = createMachineFixture({ id: 'machine-1' });
    storage.getState().applyMachines([machine]);
    storage.setState({ machineListByServerId: { ...storage.getState().machineListByServerId, [runtime.serverId]: [machine] } });
});
async function renderScreen(element: React.ReactElement) {
    return renderPanelScreen(element, { wrapper: runtime.Wrapper });
}

function flattenStyle(style: unknown): Record<string, unknown> {
    if (typeof style === 'function') {
        return flattenStyle(style({ pressed: false, hovered: false, focused: false }));
    }
    if (!Array.isArray(style)) return (style ?? {}) as Record<string, unknown>;
    return style.reduce<Record<string, unknown>>((result, entry) => ({
        ...result,
        ...(entry ?? {}),
    }), {});
}

function createDetailsTabProjection() {
    const binding = normalizePluginUiDestinationBindingV1({
        pluginId: 'com.example.viewer',
        destinationId: 'workspace-file',
        rendererId: 'workspace-file-renderer',
        container: 'detailsTab',
        target: { kind: 'session', sessionIdPath: '/session/id' },
        instancePolicy: 'multiple',
    });
    if (!binding) throw new Error('details-tab binding fixture must be admitted');
    const placement = {
        id: 'surfacePlacement:com.example.viewer:workspace-file',
        pluginId: 'com.example.viewer',
        occurrenceId: 'com-example-viewer-occurrence',
        contributionKind: 'surfacePlacement' as const,
        descriptorId: 'workspace-file',
        binding,
        target: binding.target,
        renderer: { kind: 'reactNative', contributionId: 'workspace-file-renderer' },
        display: { developerFallback: 'Workspace file viewer' },
        availability: { state: 'available' as const, reason: 'available', diagnostics: [] },
        // `normalizePluginUiProjection` materializes this required field as an
        // empty readonly list when the daemon placement declares no actions.
        headerActions: [],
        hostOrigin: {
            machineId: 'machine-1',
            serverId: runtime.serverId,
            phase: 'current',
            interactionEnabled: true,
            executionOrigin: {
                serverIdentityId: 'srv_account_one',
                materializationRef: {
                    pluginId: 'com.example.viewer',
                    machineId: 'machine-1',
                    materializationId: 'viewer-install-1',
                },
            },
        },
    } satisfies PluginUiSurfacePlacementProjection;
    return {
        placement,
        projection: {
            ...EMPTY_PLUGIN_UI_PROJECTION,
            generation: 4,
            surfacePlacementsById: { [placement.id]: placement },
        } satisfies PluginUiProjectionModel,
    };
}

function createDetailsPaneProjection(): Readonly<{
    tabPlacement: PluginUiSurfacePlacementProjection;
    panePlacement: PluginUiSurfacePlacementProjection;
    projection: PluginUiProjectionModel;
}> {
    const { placement: tabPlacement, projection } = createDetailsTabProjection();
    const binding = normalizePluginUiDestinationBindingV1({
        pluginId: 'com.example.viewer',
        destinationId: 'activity-log',
        rendererId: 'activity-log-renderer',
        container: 'detailsPane',
        target: { kind: 'session', sessionIdPath: '/session/id' },
        instancePolicy: 'multiple',
    });
    if (!binding) throw new Error('details-pane binding fixture must be admitted');
    const panePlacement = {
        ...tabPlacement,
        id: 'surfacePlacement:com.example.viewer:activity-log',
        descriptorId: 'activity-log',
        binding,
        target: binding.target,
        renderer: { kind: 'hostedWeb' as const, contributionId: 'activity-log-renderer' },
        display: { developerFallback: 'Activity log' },
    } satisfies PluginUiSurfacePlacementProjection;
    return {
        tabPlacement,
        panePlacement,
        projection: {
            ...projection,
            surfacePlacementsById: {
                [tabPlacement.id]: tabPlacement,
                [panePlacement.id]: panePlacement,
            },
        },
    };
}

function createPrivateBinding(): BoundPluginSurfaceBinding {
    return Object.freeze({
        openableContent: Object.freeze({
            ref: Object.freeze({ kind: 'workspaceFile' as const, handle: 'viewer-ref-1' }),
            stat: async () => ({
                status: 'ready' as const,
                mimeType: 'text/plain',
                contentClass: 'text' as const,
                extension: '.txt',
                sizeBytes: 22,
                revision: 'revision-1',
            }),
            read: async () => ({
                status: 'ready' as const,
                content: { kind: 'utf8' as const, text: 'private file data' },
                revision: 'revision-1',
            }),
        }),
    });
}

function createDetailsRenderInput(): DetailsSurfaceRenderInputV1 {
    const tab: DetailsTabState = {
        ...createPluginDetailsDestinationTab({
            destination: { pluginId: 'com.example.viewer', localId: 'workspace-file' },
            instanceKey: 'file-instance-1',
            title: 'Workspace file viewer',
        }),
        isPinned: true,
        isPreview: false,
    };
    return {
        tab,
        descriptor: {
            surfaceId: 'session:session-1:details:plugin-file',
            resourceKey: 'pluginDetailsDestination:plugin-file',
            scope: { kind: 'session', sessionId: 'session-1', serverId: runtime.serverId, machineId: 'machine-1' },
            region: 'details',
            status: 'available',
        },
        scope: { kind: 'session', sessionId: 'session-1', serverId: runtime.serverId, machineId: 'machine-1' },
        region: 'details',
        active: true,
        callbacks: {},
    };
}

describe('pluginDetailsDestination', () => {
    it.each(['private reader', 'selected checkout path'] as const)('keeps a Session File %s across Details presenters', async kind => {
        const { placement, projection } = createDetailsTabProjection();
        const details = createDetailsRenderInput();
        const binding: BoundPluginSurfaceBinding = kind === 'selected checkout path'
            ? { openableWorkspaceFile: { target: { machineId: 'machine-1', serverId: runtime.serverId, rootPath: '/workspace' },
                path: '.happier/designs/hero/work.json' } }
            : createPrivateBinding();
        let stage: ReturnType<typeof usePluginDetailsDestinationLaunchStaging>;
        function Launcher() { stage = usePluginDetailsDestinationLaunchStaging(); return null; }
        const renderer = createPluginDetailsDestinationSurfaceRenderer({ targetKind: 'session', projection,
            mount: { sessionId: 'session-1', machineId: 'machine-1', serverId: runtime.serverId,
                platform: 'web', projectionPhase: 'current', projectionInteractionEnabled: true } });
        const view = (layout: string | null) => React.createElement(PluginDetailsDestinationLaunchScope, null,
            React.createElement(Launcher), layout === null ? null : React.createElement(DetailsSurfaceTabLifetimeScope,
                { scopeId: 'session:session-1', tabKey: details.tab.key },
                React.createElement(React.Fragment, { key: layout }, renderer.render(details))));
        const screen = await renderScreen(view(null));
        await act(async () => {
            runtime.pane.openDetailsTab(details.tab);
            stage?.({ placement, targetKind: 'session', instanceKey: 'file-instance-1',
                input: binding.openableContent?.ref, binding });
        });
        for (const layout of ['desktop-1280', 'phone-390', 'desktop-1280']) {
            await screen.update(view(layout));
            const host = screen.findByType(PluginSurfacePlacementHost);
            const received = host.props.binding as BoundPluginSurfaceBinding;
            if (binding.openableWorkspaceFile) {
                expect(received.openableWorkspaceFile, layout).toBe(binding.openableWorkspaceFile);
                continue;
            }
            const content = received.openableContent;
            expect(content, layout).toBe(binding.openableContent);
            expect(await content?.stat()).toMatchObject({ status: 'ready' });
            expect(await content?.read({ ref: content.ref, expectedRevision: 'revision-1', maxBytes: 22 })).toMatchObject({ status: 'ready' });
        }
    });
    it('retains a pane seed through unavailable authority, but retires it for a known replacement occurrence', async () => {
        const { panePlacement, projection } = createDetailsPaneProjection();
        const mount = { sessionId: 'session-1', machineId: 'machine-1', serverId: runtime.serverId,
            platform: 'web' as const, projectionPhase: 'current' as const, projectionInteractionEnabled: true };
        let staging: ReturnType<typeof usePluginDetailsPaneLaunchStaging> = null;
        let delivered: ReturnType<typeof usePluginDetailsPaneLaunch> = null;
        function Launcher() { staging = usePluginDetailsPaneLaunchStaging(); return null; }
        function Destination(props: Readonly<{ placement: PluginUiSurfacePlacementProjection | null; phase: PluginUiProjectionPhase }>) {
            delivered = usePluginDetailsPaneLaunch({ placement: props.placement,
                projection: props.placement ? projection : EMPTY_PLUGIN_UI_PROJECTION,
                mount: { ...mount, projectionPhase: props.phase, projectionInteractionEnabled: props.phase === 'current' },
                targetKind: 'session', destination: panePlacement.binding.destination, instanceKey: 'activity:run-1' });
            return null;
        }
        const view = (destination: PluginUiSurfacePlacementProjection | null | undefined, phase: PluginUiProjectionPhase = 'current') => React.createElement(
            PluginDetailsDestinationLaunchScope, null, React.createElement(Launcher),
            destination === undefined ? null : React.createElement(Destination, { placement: destination, phase }));
        const screen = await renderScreen(view(undefined));
        await act(async () => {
            expect(staging?.stage({ placement: panePlacement, targetKind: 'session',
                instanceKey: 'activity:run-1', input: { seed: { workflowPath: '.github/workflows/test.yml' } },
                scopedLaunchFacts: { serverId: runtime.serverId, machineId: 'machine-1', interactionEnabled: true } })).not.toBeNull();
        });
        await screen.update(view(null, 'unavailable'));
        expect(delivered).toBeNull();
        await screen.update(view(null, 'retainedOffline'));
        expect(delivered).toBeNull();
        await screen.update(view(null, 'establishing'));
        expect(delivered).toBeNull();
        await screen.update(view(panePlacement));
        expect(delivered).toMatchObject({ input: { seed: { workflowPath: '.github/workflows/test.yml' } } });
        await screen.update(view(null, 'establishing'));
        expect(delivered).toBeNull();
        await screen.update(view(panePlacement));
        expect(delivered, 'A projection refresh must retain input already handed to this overlay')
            .toMatchObject({ input: { seed: { workflowPath: '.github/workflows/test.yml' } } });
        await screen.update(view({ ...panePlacement, occurrenceId: 'replacement-occurrence' }));
        expect(delivered).toBeNull();
        await screen.update(view(panePlacement));
        expect(delivered, 'A replacement retires the original handoff').toBeNull();
        await screen.update(view(undefined));
        await act(async () => {
            expect(staging?.stage({ placement: panePlacement, targetKind: 'session',
                instanceKey: 'activity:run-1', input: { seed: { workflowPath: '.github/workflows/second.yml' } },
                scopedLaunchFacts: { serverId: runtime.serverId, machineId: 'machine-1', interactionEnabled: true } })).not.toBeNull();
        });
        await screen.update(view(null));
        await screen.update(view(panePlacement));
        expect(delivered, 'A missing placement does not establish a different launch authority')
            .toMatchObject({ input: { seed: { workflowPath: '.github/workflows/second.yml' } } });
        await screen.update(view(undefined));
        await act(async () => {
            expect(staging?.stage({ placement: panePlacement, targetKind: 'session',
                instanceKey: 'activity:run-1', input: { seed: { workflowPath: '.github/workflows/third.yml' } },
                scopedLaunchFacts: { serverId: runtime.serverId, machineId: 'machine-1', interactionEnabled: true } })).not.toBeNull();
        });
        await screen.update(view(null, 'unavailable'));
        await screen.update(view({ ...panePlacement, occurrenceId: 'replacement-occurrence' }));
        expect(delivered).toBeNull();
        await screen.update(view(panePlacement));
        expect(delivered, 'A known replacement retires the pending handoff before the original returns').toBeNull();
        await screen.unmount();
    });

    it('keeps a staged phone File holder while its tab projection establishes', async () => {
        // The placement host is demand-loaded: load it first, so the wait judges the mounted File and not a cold import.
        await import('@/components/plugins/surfaces/PluginSurfaceHost');
        const original = createDetailsTabProjection().placement;
        const binding = normalizePluginUiDestinationBindingV1({ pluginId: original.pluginId, destinationId: original.descriptorId,
            rendererId: original.renderer.contributionId, container: 'detailsTab', target: original.binding.target, instancePolicy: 'singleton' });
        if (!binding) throw new Error('File viewer needs a singleton destination');
        const placement = { ...original, binding, renderer: { kind: 'declarative' as const, contributionId: original.renderer.contributionId,
            model: createPluginDeclarativeModelFixture({ pluginId: original.pluginId, localId: original.renderer.contributionId,
                occurrenceId: original.occurrenceId, document: { version: 1, root: { kind: 'text', text: 'Staged phone File body' } } }) } };
        const details = { ...createDetailsRenderInput(), tab: { ...createPluginDetailsDestinationTab({
            destination: binding.destination, title: 'Workspace file viewer' }), isPinned: true, isPreview: false } };
        let stage: ReturnType<typeof usePluginDetailsDestinationLaunchStaging> | null = null;
        function Launcher() { stage = usePluginDetailsDestinationLaunchStaging(); return null; }
        function Destination(props: Readonly<{ phase: 'establishing' | 'current' }>) {
            const renderer = createPluginDetailsDestinationSurfaceRenderer({ targetKind: 'session',
                projection: props.phase === 'establishing' ? EMPTY_PLUGIN_UI_PROJECTION
                    : { ...EMPTY_PLUGIN_UI_PROJECTION, generation: 4, surfacePlacementsById: { [placement.id]: placement } },
                mount: { sessionId: 'session-1', machineId: 'machine-1', serverId: runtime.serverId,
                    platform: 'web', formFactor: 'phone', projectionPhase: props.phase, projectionInteractionEnabled: props.phase === 'current' },
                renderFallback: () => null });
            return renderer.render(details);
        }
        const view = (phase?: 'establishing' | 'current') => React.createElement(PluginDetailsDestinationLaunchScope, null,
            React.createElement(Launcher), phase ? React.createElement(Destination, { phase }) : null);
        const screen = await renderScreen(view());
        await act(async () => {
            if (!stage) throw new Error('Expected scoped Details launcher');
            expect(stage({ placement, targetKind: 'session', input: { openableContent: 'viewer-ref-1' }, binding: createPrivateBinding() })).not.toBeNull();
        });
        await screen.update(view('establishing'));
        expect(screen.getTextContent()).not.toContain('Staged phone File body');
        await screen.update(view('current'));
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('Staged phone File body'));
        expect(screen.root.findByType(PluginSurfacePlacementHost).props.launchInput).toEqual({ openableContent: 'viewer-ref-1' });
        await screen.update(view('establishing'));
        await screen.update(view('current'));
        await vi.waitFor(() => expect(screen.getTextContent()).toContain('Staged phone File body'));
        expect(screen.root.findByType(PluginSurfacePlacementHost).props.launchInput).toEqual({ openableContent: 'viewer-ref-1' });
        await screen.unmount();
    });

    it('retains selected-machine launch authority for an originless app placement', () => {
        const { placement } = createDetailsTabProjection();
        const originlessPlacement = {
            ...placement,
            occurrenceId: 'com-example-viewer-originless-occurrence',
            hostOrigin: {
                ...placement.hostOrigin,
                executionOrigin: null,
            },
        } satisfies PluginUiSurfacePlacementProjection;

        expect(resolveSelectedPluginSurfaceLaunchAuthority({
            placement: originlessPlacement,
            accountLifetime: null,
        })).toEqual({
            serverId: runtime.serverId,
            machineId: 'machine-1',
            occurrenceId: 'com-example-viewer-originless-occurrence',
            accountLifetime: null,
            executionOrigin: null,
        });
    });

    it('creates one durable tab resource from a qualified destination and optional instance identity', async () => {
        const module = await import('./pluginDetailsDestination');
        const createTab = Reflect.get(module, 'createPluginDetailsDestinationTab');

        expect(typeof createTab).toBe('function');
        if (typeof createTab !== 'function') return;

        const tab = Reflect.apply(createTab, undefined, [Object.freeze({
            destination: {
                pluginId: 'com.example.viewer',
                localId: 'workspace-file',
            },
            instanceKey: 'file-instance-1',
            title: 'Workspace file viewer',
            subtitle: 'Plugin viewer',
            // Deliberately hostile extra fields: the factory is the owner of
            // durable tab identity, not a transport for current mount facts.
            launchInput: { opaqueFileRef: 'viewer-ref-1' },
            executionOrigin: { materializationId: 'materialization-1' },
        })]);

        expect(tab).toEqual({
            key: 'plugin-details:com.example.viewer:workspace-file:instance-file-instance-1',
            kind: 'pluginDetailsDestination',
            title: 'Workspace file viewer',
            subtitle: 'Plugin viewer',
            resource: {
                kind: 'pluginDetailsDestination',
                destination: {
                    pluginId: 'com.example.viewer',
                    localId: 'workspace-file',
                },
                instanceKey: 'file-instance-1',
            },
        });
    });

    it('adapts an exact current details-tab placement through the canonical details mount', async () => {
        const module = await import('./pluginDetailsDestination');
        const createRenderer = Reflect.get(module, 'createPluginDetailsDestinationSurfaceRenderer');

        expect(typeof createRenderer).toBe('function');
        if (typeof createRenderer !== 'function') return;

        const { placement, projection } = createDetailsTabProjection();
        const renderInput = createDetailsRenderInput();
        const renderer = createRenderer({
            targetKind: 'session',
            projection,
            mount: {
                machineId: 'machine-1',
                serverId: runtime.serverId,
                sessionId: 'session-1',
                platform: 'web',
                projectionPhase: 'current',
                projectionInteractionEnabled: true,
            },
        });

        expect(renderer.canRender(renderInput)).toBe(true);
        const rendered = renderer.render(renderInput);
        expect(React.isValidElement(rendered)).toBe(true);
        if (!React.isValidElement(rendered)) return;
        // The renderer returns the host-owned Details mount, which resolves a
        // private handoff from the AppPane-scope store only after it is mounted.
        // It must not smuggle launch input through this durable render adapter.
        expect(rendered.props).not.toHaveProperty('launchInput');
        expect(rendered.props).not.toHaveProperty('binding');
        expect(placement.binding.container).toBe('detailsTab');
    });

    // The plugin owns its scrolling, so a control it pins to the bottom (the Database Console's Run) can only be
    // pressed when its host stops above the phone's floating tab bar, as the plugin's own page does.
    it.each([84, 0])('ends a plugin viewer above %s px of floating bottom chrome', async chromeHeight => {
        const { projection } = createDetailsTabProjection();
        const renderer = createPluginDetailsDestinationSurfaceRenderer({ targetKind: 'session', projection,
            mount: { machineId: 'machine-1', serverId: runtime.serverId, sessionId: 'session-1', platform: 'web',
                projectionPhase: 'current', projectionInteractionEnabled: true } });
        const screen = await renderScreen(React.createElement(SessionCockpitBottomChromeHeightContext.Provider,
            { value: chromeHeight }, renderer.render(createDetailsRenderInput())));
        let room = 0;
        for (let node = screen.root.findByType(PluginSurfacePlacementHost).parent; node; node = node.parent) {
            if (typeof node.type === 'string') room += Number(flattenStyle(node.props.style).paddingBottom ?? 0);
        }
        expect(room).toBe(chromeHeight);
    });

    it('routes a Project Details mount through its target binding to the existing right-pane owner', async () => {
        const binding = normalizePluginUiDestinationBindingV1({
            pluginId: 'com.example.viewer',
            destinationId: 'project-companion',
            rendererId: 'project-companion-renderer',
            container: 'rightPane',
            target: { kind: 'project' },
        });
        if (!binding) throw new Error('project right-pane binding fixture must be admitted');
        const rightPlacement = {
            id: 'surfacePlacement:com.example.viewer:project-companion',
            pluginId: 'com.example.viewer',
            occurrenceId: 'com-example-viewer-occurrence',
            contributionKind: 'surfacePlacement' as const,
            descriptorId: 'project-companion',
            binding,
            target: binding.target,
            renderer: { kind: 'hostedWeb' as const, contributionId: 'project-companion-renderer' },
            display: { developerFallback: 'Project companion' },
            availability: { state: 'available' as const, reason: 'available', diagnostics: [] },
            headerActions: [],
            hostOrigin: {
                machineId: 'machine-1',
                serverId: runtime.serverId,
                phase: 'current',
                interactionEnabled: true,
                executionOrigin: {
                    serverIdentityId: 'srv_account_one',
                    materializationRef: {
                        pluginId: 'com.example.viewer',
                        machineId: 'machine-1',
                        materializationId: 'viewer-install-1',
                    },
                },
            },
        } satisfies PluginUiSurfacePlacementProjection;
        const openRight = vi.fn(async () => ({ ok: true as const }));
        const targetBinding = createPluginSurfaceDestinationNavigationBinding({
            placements: [rightPlacement],
            targetKind: 'project',
            runtimeAdmission: { platform: 'web', formFactor: 'tablet' },
        });
        targetBinding.registerOwner({ container: 'rightPane', handler: openRight });

        const detailsBinding = bindPluginDetailsDestinationOpenSurface({
            openSurface: targetBinding.openSurface,
        });
        expect(detailsBinding?.openSurface).toBeTypeOf('function');
        await expect(detailsBinding?.openSurface?.({
            destination: binding.destination,
            input: { source: 'project-details' },
        })).resolves.toEqual({ ok: true });
        expect(openRight).toHaveBeenCalledTimes(1);
    });

    it('admits the same details tab on phone and tablet presentations', () => {
        const { placement, projection } = createDetailsTabProjection();
        const resource = createPluginDetailsDestinationResource({
            destination: placement.binding.destination,
            instanceKey: 'file-instance-1',
        });

        expect(resolvePluginDetailsDestinationPlacement({
            resource,
            targetKind: 'session',
            projection,
            projectionPhase: 'current',
            runtimeAdmission: { platform: 'ios', formFactor: 'phone' },
        })).toMatchObject({
            kind: 'available',
            resource,
            placement,
        });

        expect(resolvePluginDetailsDestinationPlacement({
            resource,
            targetKind: 'session',
            projection,
            projectionPhase: 'current',
            runtimeAdmission: { platform: 'ios', formFactor: 'tablet' },
        })).toMatchObject({
            kind: 'available',
            resource,
            placement,
        });
    });

    it('keeps phone File launch input scoped to its exact occurrence and origin', async () => {
        // The placement host is demand-loaded: load it first, so the wait judges the mounted File and not a cold import.
        await import('@/components/plugins/surfaces/PluginSurfaceHost');
        const initial = createDetailsTabProjection().placement;
        const binding = normalizePluginUiDestinationBindingV1({ pluginId: initial.pluginId, destinationId: initial.descriptorId,
            rendererId: initial.renderer.contributionId, container: 'detailsTab', target: initial.binding.target, instancePolicy: 'singleton' });
        if (!binding) throw new Error('File viewer needs a singleton destination');
        const placement = { ...initial, binding, renderer: { kind: 'declarative' as const, contributionId: 'workspace-file-renderer',
            model: createPluginDeclarativeModelFixture({ pluginId: initial.pluginId, localId: 'workspace-file-renderer', occurrenceId: initial.occurrenceId,
                document: { version: 1, root: { kind: 'text', text: 'Private phone File body' } } }) } };
        const details = { ...createDetailsRenderInput(), tab: { ...createPluginDetailsDestinationTab({
            destination: binding.destination, title: 'Workspace file viewer' }), isPinned: true, isPreview: false } };
        const stagedReceipts: Array<ReturnType<ReturnType<typeof usePluginDetailsDestinationLaunchStaging>>> = [];
        function Scene(props: Readonly<{ current: PluginUiSurfacePlacementProjection; staged?: PluginUiSurfacePlacementProjection }>) {
            const stage = usePluginDetailsDestinationLaunchStaging();
            React.useEffect(() => {
                if (props.staged) stagedReceipts.push(stage({ placement: props.staged, targetKind: 'session',
                    input: { openableContent: 'viewer-ref-1' } }));
            }, [stage, props.staged]);
            const renderer = createPluginDetailsDestinationSurfaceRenderer({ targetKind: 'session',
                projection: { ...EMPTY_PLUGIN_UI_PROJECTION, generation: 4, surfacePlacementsById: { [props.current.id]: props.current } },
                mount: { sessionId: 'session-1', machineId: 'machine-1', serverId: runtime.serverId, platform: 'web', formFactor: 'phone',
                    projectionPhase: 'current', projectionInteractionEnabled: true } });
            return renderer.render(details);
        }
        const view = (current: PluginUiSurfacePlacementProjection, staged?: PluginUiSurfacePlacementProjection) => (
            React.createElement(PluginDetailsDestinationLaunchScope, null, React.createElement(Scene, { current, staged }))
        );
        const screen = await renderScreen(view(placement, placement));
        try {
            expect(stagedReceipts.at(-1)).not.toBeNull();
            expect(screen.getTextContent()).toContain('Private phone File body');
            expect(screen.root.findByType(PluginSurfacePlacementHost).props.launchInput).toEqual({ openableContent: 'viewer-ref-1' });
            const renewed = { ...placement, occurrenceId: 'new-viewer-occurrence', renderer: { ...placement.renderer,
                model: createPluginDeclarativeModelFixture({ pluginId: placement.pluginId, localId: placement.renderer.contributionId,
                    occurrenceId: 'new-viewer-occurrence', document: { version: 1, root: { kind: 'text', text: 'Private phone File body' } } }) } };
            await screen.update(view(renewed));
            expect(screen.root.findByType(PluginSurfacePlacementHost).props.launchInput).toBeUndefined();
            const foreign = { ...placement, hostOrigin: { ...placement.hostOrigin, machineId: 'machine-other',
                executionOrigin: PluginMachineExecutionOriginV1Schema.parse({ ...placement.hostOrigin.executionOrigin,
                    materializationRef: { ...placement.hostOrigin.executionOrigin.materializationRef,
                        machineId: 'machine-other', materializationId: 'other-viewer-install' } }) } };
            await screen.update(view(placement, foreign));
            expect(stagedReceipts.at(-1)).not.toBeNull();
            expect(screen.root.findByType(PluginSurfacePlacementHost).props.launchInput).toBeUndefined();
        } finally { await screen.unmount(); }
    });

    it('routes a window request through the Details window owner with the admitted tab identity', async () => {
        const { placement, projection } = createDetailsTabProjection();
        const opened: DetailsTabState[] = [];
        const hook = await renderHook(() => usePluginDetailsDestinationOpenSurfaceHandler({
            targetKind: 'session', projection,
            mount: { sessionId: 'session-1', machineId: 'machine-1', serverId: runtime.serverId,
                platform: 'web', formFactor: 'tablet', projectionPhase: 'current', projectionInteractionEnabled: true },
            openTab: () => { throw new Error('window requests must use the presentation owner'); },
            openTabWindow: async tab => { opened.push({ ...tab, isPinned: true, isPreview: false }); return { ok: true }; },
        }), { wrapper: ({ children }) => React.createElement(runtime.Wrapper, null,
            React.createElement(PluginDetailsDestinationLaunchScope, null, children)) });
        const handler = hook.getCurrent();
        if (!handler) throw new Error('Details handler must be mounted');
        await expect(handler({ destination: placement.binding.destination, instanceKey: 'file-instance-1',
            presentation: 'window' })).resolves.toEqual({ ok: true });
        expect(opened).toHaveLength(1);
        expect(opened[0].resource).toMatchObject({ destination: placement.binding.destination, instanceKey: 'file-instance-1' });
        await hook.unmount();
    });

    it('refreshes direct Details openSurface admission when the mounted form factor changes', async () => {
        const { placement, projection } = createDetailsTabProjection();
        const openTab = vi.fn();
        const hook = await renderHook(
            ({ formFactor }: Readonly<{ formFactor: 'phone' | 'tablet' }>) => (
                usePluginDetailsDestinationOpenSurfaceHandler({
                    targetKind: 'session',
                    projection,
                    mount: {
                        sessionId: 'session-1',
                        machineId: 'machine-1',
                        serverId: runtime.serverId,
                        platform: 'ios',
                        formFactor,
                        projectionPhase: 'current',
                        projectionInteractionEnabled: true,
                    },
                    openTab,
                })
            ),
            {
                initialProps: { formFactor: 'tablet' },
                wrapper: ({ children }) => React.createElement(runtime.Wrapper, null,
                    React.createElement(PluginDetailsDestinationLaunchScope, null, children ?? null),
                ),
            },
        );

        const tabletHandler = hook.getCurrent();
        if (!tabletHandler) throw new Error('expected mounted Details openSurface handler');
        await expect(tabletHandler({
            destination: placement.binding.destination,
            instanceKey: 'file-instance-1',
        })).resolves.toEqual({ ok: true });
        expect(openTab).toHaveBeenCalledTimes(1);

        await hook.rerender({ formFactor: 'phone' });
        const phoneHandler = hook.getCurrent();
        if (!phoneHandler) throw new Error('expected updated Details openSurface handler');
        await expect(phoneHandler({
            destination: placement.binding.destination,
            instanceKey: 'file-instance-2',
        })).resolves.toEqual({ ok: true });
        expect(openTab).toHaveBeenCalledTimes(2);

        await hook.unmount();
    });

    it('keeps a restored Details destination pending until first describe and unavailable after a current miss', () => {
        const { placement, projection } = createDetailsTabProjection();
        const resource = createPluginDetailsDestinationResource({
            destination: placement.binding.destination,
        });

        expect(resolvePluginDetailsDestinationPlacement({
            resource,
            targetKind: 'session',
            projection,
            projectionPhase: 'establishing',
        })).toEqual({ kind: 'unresolved', resource });
        expect(resolvePluginDetailsDestinationPlacement({
            resource,
            targetKind: 'session',
            projection,
            projectionPhase: 'unavailable',
        })).toEqual({
            kind: 'unavailable',
            resource,
            reason: 'details_destination_projection_unavailable',
        });
    });

    it('offers the current details owner a typed fallback without selecting a different plugin', async () => {
        const module = await import('./pluginDetailsDestination');
        const createRenderer = Reflect.get(module, 'createPluginDetailsDestinationSurfaceRenderer');
        const LaunchScope = Reflect.get(module, 'PluginDetailsDestinationLaunchScope');

        expect(typeof createRenderer).toBe('function');
        expect(typeof LaunchScope).toBe('function');
        if (typeof createRenderer !== 'function' || typeof LaunchScope !== 'function') return;

        const fallbacks: unknown[] = [];
        const renderer = createRenderer({
            targetKind: 'session',
            projection: null,
            mount: { projectionPhase: 'establishing' },
            renderFallback: (fallback: unknown) => {
                fallbacks.push(fallback);
                return 'builtin-file-details-fallback';
            },
        });

        await renderScreen(React.createElement(
            LaunchScope,
            null,
            renderer.render(createDetailsRenderInput()),
        ));
        expect(fallbacks).toEqual([
            expect.objectContaining({
                kind: 'unresolved',
                resource: {
                    kind: 'pluginDetailsDestination',
                    destination: { pluginId: 'com.example.viewer', localId: 'workspace-file' },
                    instanceKey: 'file-instance-1',
                },
            }),
        ]);
    });

    it('rejects a same-destination placement outside the canonical details-tab slot', async () => {
        const module = await import('./pluginDetailsDestination');
        const createRenderer = Reflect.get(module, 'createPluginDetailsDestinationSurfaceRenderer');
        const LaunchScope = Reflect.get(module, 'PluginDetailsDestinationLaunchScope');

        expect(typeof createRenderer).toBe('function');
        expect(typeof LaunchScope).toBe('function');
        if (typeof createRenderer !== 'function' || typeof LaunchScope !== 'function') return;

        const { placement } = createDetailsTabProjection();
        const wrongBinding = normalizePluginUiDestinationBindingV1({
            pluginId: 'com.example.viewer',
            destinationId: 'workspace-file',
            rendererId: 'workspace-file-renderer',
            container: 'rightPane',
            target: { kind: 'session', sessionIdPath: '/session/id' },
        });
        if (!wrongBinding) throw new Error('wrong-slot fixture must still be an admitted binding');
        const wrongPlacement = {
            ...placement,
            id: 'surfacePlacement:com.example.viewer:workspace-file:right-pane',
            binding: wrongBinding,
            target: wrongBinding.target,
        } satisfies PluginUiSurfacePlacementProjection;
        const fallbacks: unknown[] = [];
        const renderer = createRenderer({
            targetKind: 'session',
            projection: {
                ...EMPTY_PLUGIN_UI_PROJECTION,
                generation: 4,
                surfacePlacementsById: { [wrongPlacement.id]: wrongPlacement },
            },
            mount: { projectionPhase: 'current' },
            renderFallback: (fallback: unknown) => {
                fallbacks.push(fallback);
                return 'wrong-slot-fallback';
            },
        });

        await renderScreen(React.createElement(
            LaunchScope,
            null,
            renderer.render(createDetailsRenderInput()),
        ));
        expect(fallbacks).toEqual([
            expect.objectContaining({ kind: 'unavailable' }),
        ]);
    });

    it('does not expose a legacy callback launch path outside the AppPane handoff owner', async () => {
        const module = await import('./pluginDetailsDestination');
        const createRenderer = Reflect.get(module, 'createPluginDetailsDestinationSurfaceRenderer');

        expect(typeof createRenderer).toBe('function');
        if (typeof createRenderer !== 'function') return;

        const { projection } = createDetailsTabProjection();
        const renderInput = createDetailsRenderInput();
        const renderer = createRenderer({
            targetKind: 'session',
            projection,
            mount: { projectionPhase: 'current' },
        });

        const rendered = renderer.render(renderInput);
        expect(React.isValidElement(rendered)).toBe(true);
        if (!React.isValidElement(rendered)) return;
        expect(rendered.props).not.toHaveProperty('resolveLaunch');
    });

    it('stages a private details binding only for its exact current destination, target, and instance, then releases it on retirement', async () => {
        const module = await import('./pluginDetailsDestination');
        const createStore = Reflect.get(module, 'createPluginDetailsDestinationLaunchStore');
        const stage = Reflect.get(module, 'stagePluginDetailsDestinationLaunch');
        const resolve = Reflect.get(module, 'resolvePluginDetailsDestinationLaunch');

        expect(typeof createStore).toBe('function');
        expect(typeof stage).toBe('function');
        expect(typeof resolve).toBe('function');
        if (typeof createStore !== 'function' || typeof stage !== 'function' || typeof resolve !== 'function') return;

        const { placement } = createDetailsTabProjection();
        const authority = resolveSelectedPluginSurfaceLaunchAuthority({
            placement,
            accountLifetime: null,
        });
        expect(authority).not.toBeNull();
        if (!authority) return;

        const store = createStore();
        const privateBinding = createPrivateBinding();
        const viewerChoice = vi.fn(() => ({
            candidates: [{ id: 'builtin', label: 'Built-in', selected: true }],
            selectCandidate: async () => {},
        }));
        // The File page's mode-less header rides the same host-private handoff as the chooser.
        const header = vi.fn(() => null);
        const receipt = stage({
            store,
            accountLifetime: null,
            placement,
            targetKind: 'session',
            instanceKey: 'file-instance-1',
            input: { opaqueFileRef: 'viewer-ref-1' },
            binding: privateBinding,
            viewerChoice,
            header,
        });

        expect(receipt).toEqual({
            resource: {
                kind: 'pluginDetailsDestination',
                destination: { pluginId: 'com.example.viewer', localId: 'workspace-file' },
                instanceKey: 'file-instance-1',
            },
            tabKey: 'plugin-details:com.example.viewer:workspace-file:instance-file-instance-1',
        });
        if (!receipt) throw new Error('current details launch must stage');

        const launch = resolve({
            store,
            authority,
            targetKind: 'session',
            resource: receipt.resource,
            tabKey: receipt.tabKey,
        });
        expect(launch?.input).toEqual({ opaqueFileRef: 'viewer-ref-1' });
        expect(launch?.binding).toBe(privateBinding);
        expect(launch?.viewerChoice).toBe(viewerChoice);
        expect(launch?.header).toBe(header);

        expect(resolve({
            store,
            authority,
            targetKind: 'session',
            resource: { ...receipt.resource, instanceKey: 'other-file' },
            tabKey: receipt.tabKey,
        })).toBeNull();
        expect(resolve({
            store,
            authority: createPluginSurfaceLaunchAuthority({
                serverId: runtime.serverId,
                machineId: 'machine-1',
                occurrenceId: 'viewer-occurrence-replacement',
            }),
            targetKind: 'session',
            resource: receipt.resource,
            tabKey: receipt.tabKey,
        })).toBeNull();

        store.retire();
        expect(resolve({
            store,
            authority,
            targetKind: 'session',
            resource: receipt.resource,
            tabKey: receipt.tabKey,
        })).toBeNull();
    });

    it('accepts a direct Session/Project scope only when its current scoped facts and producer materialization agree', async () => {
        const module = await import('./pluginDetailsDestination');
        const createStore = Reflect.get(module, 'createPluginDetailsDestinationLaunchStore');
        const stage = Reflect.get(module, 'stagePluginDetailsDestinationLaunch');

        expect(typeof createStore).toBe('function');
        expect(typeof stage).toBe('function');
        if (typeof createStore !== 'function' || typeof stage !== 'function') return;

        const { placement } = createDetailsTabProjection();
        const { hostOrigin: _hostOrigin, ...directPlacement } = placement;
        const direct = {
            ...directPlacement,
            executionOrigin: PluginMachineExecutionOriginV1Schema.parse({
                serverIdentityId: 'srv_account_one',
                materializationRef: {
                    pluginId: 'com.example.viewer',
                    machineId: 'machine-1',
                    materializationId: 'viewer-install-1',
                },
            }),
        } satisfies PluginUiSurfacePlacementProjection;
        const scopedLaunchFacts = {
            serverId: runtime.serverId,
            machineId: 'machine-1',
            interactionEnabled: true,
        } as const;
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        if (!accountLifetime) throw new Error('The restored test Home must have a current Account lifetime');
        expect(resolvePluginSurfaceLaunchAuthority({
            placement: direct,
            accountLifetime: null,
            scoped: scopedLaunchFacts,
        })).toBeNull();
        const authority = resolvePluginSurfaceLaunchAuthority({
            placement: direct,
            accountLifetime,
            scoped: scopedLaunchFacts,
        });
        expect(authority).toMatchObject({
            serverId: runtime.serverId,
            machineId: 'machine-1',
            occurrenceId: direct.occurrenceId,
            executionOrigin: {
                materializationRef: {
                    pluginId: 'com.example.viewer',
                    machineId: 'machine-1',
                    materializationId: 'viewer-install-1',
                },
            },
        });

        expect(stage({
            store: createStore(),
            accountLifetime,
            placement: direct,
            targetKind: 'session',
            scopedLaunchFacts: { ...scopedLaunchFacts, machineId: 'machine-2' },
            instanceKey: 'file-instance-1',
            input: { opaqueFileRef: 'must-not-stage' },
        })).toBeNull();
    });

    it('opens an exact qualified details destination through the canonical tab or overlay owner without leaking input into selection', async () => {
        const module = await import('./pluginDetailsDestination');
        const createStore = Reflect.get(module, 'createPluginDetailsDestinationLaunchStore');
        const createHandler = Reflect.get(module, 'createPluginDetailsDestinationOpenSurfaceHandler');
        const resolveTabLaunch = Reflect.get(module, 'resolvePluginDetailsDestinationLaunch');
        const resolvePaneLaunch = Reflect.get(module, 'resolvePluginDetailsPaneLaunch');

        expect(typeof createStore).toBe('function');
        expect(typeof createHandler).toBe('function');
        expect(typeof resolveTabLaunch).toBe('function');
        expect(typeof resolvePaneLaunch).toBe('function');
        if (
            typeof createStore !== 'function'
            || typeof createHandler !== 'function'
            || typeof resolveTabLaunch !== 'function'
            || typeof resolvePaneLaunch !== 'function'
        ) return;

        const { tabPlacement, panePlacement, projection } = createDetailsPaneProjection();
        const accountLifetime = captureActiveServerAccountScopeLifetime();
        if (!accountLifetime) throw new Error('The restored test Home must have a current Account lifetime');
        const openTab = vi.fn();
        const openOverlay = vi.fn(() => true);
        const store = createStore();
        const handler = createHandler({
            store,
            accountLifetime,
            targetKind: 'session',
            projection,
            mount: {
                sessionId: 'session-1',
                machineId: 'machine-1',
                serverId: runtime.serverId,
                platform: 'web',
                projectionPhase: 'current',
                projectionInteractionEnabled: true,
            },
            openTab,
            openOverlay,
        }) as (request: Readonly<{
            destination: { pluginId: string; localId: string };
            input?: unknown;
            instanceKey?: string;
            subPath?: string;
        }>) => Promise<unknown> | unknown;

        await expect(Promise.resolve(handler({
            destination: panePlacement.binding.destination,
            instanceKey: 'activity:run-1',
            input: { opaqueActivityRef: 'activity-ref-1' },
        }))).resolves.toEqual({ ok: true });
        expect(openTab).not.toHaveBeenCalled();
        expect(openOverlay).toHaveBeenCalledWith({
            destination: panePlacement.binding.destination,
            instanceKey: 'activity:run-1',
        });

        const paneAuthority = resolveSelectedPluginSurfaceLaunchAuthority({
            placement: panePlacement,
            accountLifetime,
        });
        expect(resolvePaneLaunch({
            store,
            authority: paneAuthority,
            targetKind: 'session',
            destination: panePlacement.binding.destination,
            instanceKey: 'activity:run-1',
        })).toMatchObject({
            input: { opaqueActivityRef: 'activity-ref-1' },
            destination: panePlacement.binding.destination,
            instanceKey: 'activity:run-1',
        });

        await expect(Promise.resolve(handler({
            destination: tabPlacement.binding.destination,
            instanceKey: 'file-instance-1',
            input: { opaqueFileRef: 'viewer-ref-1' },
        }))).resolves.toEqual({ ok: true });
        // The second argument is the opener column (`main`/`side`); a launch that names none supplies none.
        expect(openTab).toHaveBeenCalledWith(expect.objectContaining({
            resource: {
                kind: 'pluginDetailsDestination',
                destination: tabPlacement.binding.destination,
                instanceKey: 'file-instance-1',
            },
        }), undefined);
        expect(openOverlay).toHaveBeenCalledTimes(1);

        const tabAuthority = resolveSelectedPluginSurfaceLaunchAuthority({
            placement: tabPlacement,
            accountLifetime,
        });
        const tab = openTab.mock.calls[0]?.[0];
        expect(resolveTabLaunch({
            store,
            authority: tabAuthority,
            targetKind: 'session',
            resource: tab.resource,
            tabKey: tab.key,
        })).toMatchObject({ input: { opaqueFileRef: 'viewer-ref-1' } });

        await expect(Promise.resolve(handler({
            destination: panePlacement.binding.destination,
            instanceKey: 'activity:run-2',
            subPath: 'must-not-become-a-details-route',
        }))).resolves.toEqual({
            ok: false,
            code: 'invalid_payload',
            reason: 'plugin_surface_open_sub_path_unsupported',
        });
        expect(openOverlay).toHaveBeenCalledTimes(1);

    });

    it('returns a delivered opaque launch to its original host fallback when its placement disappears', async () => {
        const { placement, projection } = createDetailsTabProjection();
        const originalFallback = vi.fn();
        const genericFallback = vi.fn(() => null);
        const privateBinding = createPrivateBinding();
        let removePlacement: (() => void) | null = null;

        function Harness(): React.ReactElement | null {
            const stageLaunch = usePluginDetailsDestinationLaunchStaging();
            const [showDetails, setShowDetails] = React.useState(false);
            const [placementAvailable, setPlacementAvailable] = React.useState(true);
            removePlacement = () => { setPlacementAvailable(false); };

            React.useEffect(() => {
                const receipt = stageLaunch({
                    placement,
                    targetKind: 'session',
                    instanceKey: 'file-instance-1',
                    input: { opaqueFileRef: 'viewer-ref-1' },
                    binding: privateBinding,
                    unavailableFallback: originalFallback,
                });
                setShowDetails(receipt !== null);
            }, [stageLaunch]);

            if (!showDetails) return null;
            const renderer = createPluginDetailsDestinationSurfaceRenderer({
                targetKind: 'session',
                projection: placementAvailable ? projection : null,
                mount: {
                    machineId: 'machine-1',
                    serverId: runtime.serverId,
                    sessionId: 'session-1',
                    platform: 'web',
                    projectionPhase: 'current',
                    projectionInteractionEnabled: true,
                },
                renderFallback: genericFallback,
            });
            return renderer.render(createDetailsRenderInput()) as React.ReactElement | null;
        }

        await renderScreen(React.createElement(
            PluginDetailsDestinationLaunchScope,
            null,
            React.createElement(Harness),
        ));
        await act(async () => {});

        expect(originalFallback).not.toHaveBeenCalled();
        expect(removePlacement).not.toBeNull();
        await act(async () => { removePlacement?.(); });

        expect(originalFallback).toHaveBeenCalledTimes(1);
        expect(originalFallback).toHaveBeenCalledWith(expect.objectContaining({
            kind: 'unavailable',
            reason: 'details_destination_projection_unavailable',
            resource: {
                kind: 'pluginDetailsDestination',
                destination: { pluginId: 'com.example.viewer', localId: 'workspace-file' },
                instanceKey: 'file-instance-1',
            },
        }));
        expect(genericFallback).toHaveBeenCalledWith(expect.objectContaining({
            kind: 'unavailable',
            reason: 'details_destination_projection_unavailable',
        }));
    });

    it('keeps the host-owned viewer selector reachable and serializes an async viewer change', async () => {
        const module = await import('./pluginDetailsDestination');
        const ViewerChoiceChrome = Reflect.get(module, 'PluginDetailsViewerChoiceChrome');

        expect(typeof ViewerChoiceChrome).toBe('function');
        if (typeof ViewerChoiceChrome !== 'function') return;

        let settleSelection: (() => void) | undefined;
        const selection = new Promise<void>((resolve) => {
            settleSelection = resolve;
        });
        const selectCandidate = vi.fn(() => selection);
        const screen = await renderScreen(React.createElement(ViewerChoiceChrome, {
            model: {
                candidates: [
                    { id: 'builtin', label: 'Built-in', selected: true },
                    {
                        id: 'openableContentViewer:com.example.viewer:markdown',
                        label: 'Markdown viewer',
                        selected: false,
                    },
                    {
                        id: 'openableContentViewer:com.example.viewer:unavailable',
                        label: 'Unavailable viewer',
                        selected: false,
                        disabled: true,
                    },
                ],
                selectCandidate,
            },
        }));

        const builtin = screen.findHostByTestId('plugin-details-viewer-choice:builtin');
        const markdown = screen.findHostByTestId('plugin-details-viewer-choice:openableContentViewer:com.example.viewer:markdown');
        const unavailable = screen.findHostByTestId('plugin-details-viewer-choice:openableContentViewer:com.example.viewer:unavailable');
        expect(builtin?.props.accessibilityState).toMatchObject({ selected: true, disabled: false });
        expect(markdown?.props.accessibilityState).toMatchObject({ selected: false, disabled: false });
        expect(unavailable?.props.accessibilityState).toMatchObject({ selected: false, disabled: true });

        await act(async () => {
            markdown?.props.onPress();
        });

        expect(selectCandidate).toHaveBeenCalledTimes(1);
        expect(selectCandidate).toHaveBeenCalledWith('openableContentViewer:com.example.viewer:markdown');
        expect(builtin?.props.accessibilityState).toMatchObject({ selected: true, disabled: true });
        expect(markdown?.props.accessibilityState).toMatchObject({ selected: false, disabled: true });

        await act(async () => {
            settleSelection?.();
            await selection;
        });

        expect(builtin?.props.accessibilityState).toMatchObject({ selected: true, disabled: false });
        expect(markdown?.props.accessibilityState).toMatchObject({ selected: false, disabled: false });
    });

    // Choices are drawn at their own band; the hit area reaches half the gap to a neighbour and never
    // into it.
    it('draws each chooser choice at its own size and keeps neighbouring hit areas apart', async () => {
        const { Platform } = await import('react-native');
        const previousPlatform = Platform.OS;
        (Platform as { OS: string }).OS = 'android';
        try {
            const module = await import('./pluginDetailsDestination');
            const ViewerChoiceChrome = Reflect.get(module, 'PluginDetailsViewerChoiceChrome');
            expect(typeof ViewerChoiceChrome).toBe('function');
            if (typeof ViewerChoiceChrome !== 'function') return;
            const { HappierUiPlatformProvider } = await import('@happier-dev/plugin-ui/environment');
            const screen = await renderScreen(React.createElement(HappierUiPlatformProvider, {
                platform: { platform: 'android', colorScheme: 'light' },
                children: React.createElement(ViewerChoiceChrome, {
                    model: {
                        candidates: [
                            { id: 'builtin', label: 'Built-in', selected: true },
                            { id: 'markdown', label: 'Markdown viewer', selected: false },
                        ],
                        selectCandidate: async () => undefined,
                    },
                }),
            }));
            try {
                const drawn = { width: 40, height: 30 };
                for (const id of ['builtin', 'markdown']) {
                    const node = screen.findHostByTestId(`plugin-details-viewer-choice:${id}`)!;
                    await act(async () => { node.props.onLayout(createLayoutChangeEvent({ x: 0, y: 0, ...drawn })); });
                    const style = flattenStyle(node.props.style);
                    expect(style.minHeight).toBeUndefined();
                    expect(style.minWidth).toBeUndefined();
                }
                const first = readHitArea(screen.findHostByTestId('plugin-details-viewer-choice:builtin')!, drawn);
                const second = readHitArea(screen.findHostByTestId('plugin-details-viewer-choice:markdown')!, drawn);
                // Free space on the sides is half the gap; above and below it is the band's padding inside the scroller.
                expect(first.height).toBeGreaterThan(drawn.height);
                expect(first.width).toBeGreaterThan(drawn.width);
                expect(hitAreaOverlap(first, second, { axis: 'horizontal', gap: 8 })).toBe(0);
            } finally {
                await screen.unmount();
            }
        } finally {
            (Platform as { OS: string }).OS = previousPlatform;
        }
    });

    it('keeps plugin attribution and unavailable state legible while supporting tab keyboard selection', async () => {
        const { Platform } = await import('react-native');
        const previousPlatform = Platform.OS;
        (Platform as { OS: string }).OS = 'web';
        try {
            const module = await import('./pluginDetailsDestination');
            const ViewerChoiceChrome = Reflect.get(module, 'PluginDetailsViewerChoiceChrome');

            expect(typeof ViewerChoiceChrome).toBe('function');
            if (typeof ViewerChoiceChrome !== 'function') return;

            const selectCandidate = vi.fn(async () => undefined);
            const screen = await renderScreen(React.createElement(ViewerChoiceChrome, {
                model: {
                    candidates: [
                        { id: 'builtin', label: 'Built-in', selected: true },
                        {
                            id: 'openableContentViewer:com.example.viewer:markdown',
                            label: 'Markdown viewer',
                            detail: 'com.example.viewer',
                            selected: false,
                        },
                        {
                            id: 'openableContentViewer:com.example.viewer:unavailable',
                            label: 'Retired viewer',
                            detail: 'Unavailable',
                            selected: false,
                            disabled: true,
                        },
                    ],
                    selectCandidate,
                },
            }));

            const builtin = screen.findHostByTestId('plugin-details-viewer-choice:builtin');
            const markdown = screen.findHostByTestId('plugin-details-viewer-choice:openableContentViewer:com.example.viewer:markdown');
            const unavailable = screen.findHostByTestId('plugin-details-viewer-choice:openableContentViewer:com.example.viewer:unavailable');
            expect(builtin?.props.tabIndex).toBe(0);
            expect(markdown?.props.tabIndex).toBe(-1);
            expect(markdown?.props.accessibilityLabel).toBe('Markdown viewer · com.example.viewer');
            expect(unavailable?.props.accessibilityLabel).toBe('Retired viewer · Unavailable');
            expect(screen.findByTestId('plugin-details-viewer-choice-detail:openableContentViewer:com.example.viewer:markdown')?.props.children)
                .toBe('com.example.viewer');
            expect(screen.findByTestId('plugin-details-viewer-choice-detail:openableContentViewer:com.example.viewer:unavailable')?.props.children)
                .toBe('Unavailable');

            // The shared pressable consumes the key event when the tab owner reports it handled it.
            const tabKeyHandler = screen.root.find((node) => (
                node.props.testID === 'plugin-details-viewer-choice:builtin'
                && node.type === HappierPressable
            )).props.onKeyDown as (key: string) => boolean;
            let handled = false;
            await act(async () => {
                handled = tabKeyHandler('ArrowRight');
            });

            expect(handled).toBe(true);
            expect(tabKeyHandler('a')).toBe(false);
            expect(selectCandidate).toHaveBeenCalledWith('openableContentViewer:com.example.viewer:markdown');
        } finally {
            (Platform as { OS: string }).OS = previousPlatform;
        }
    });
});

// Live 2026-11-11 (Account B, 1440): a message's Create task opened its draft as a Session details tab; when the draft
// ended (Cancel or a successful Create) the plugin had no way to hand the tab back, so the pane kept a page that writes
// a location it does not have. The Details owner closes the tab a one-shot mount settles, like its own close control.
describe('a launched Details tab settling its mount', () => {
    /** One physical mount's handlers, derived once as the controller does. */
    const mountHandlers = (binding: BoundPluginSurfaceBinding | undefined, isCurrent: () => boolean) =>
        binding?.createMountedHostApiHandlers?.({ isCurrent }).handlers;
    const settleOn = (handlers: ReturnType<typeof mountHandlers>, payload: unknown) => handlers?.settleEphemeralInput?.({
        version: 1, requestId: 'settle-1', method: 'settleEphemeralInput',
        surface: PluginUiSurfaceContextV1Schema.parse({ pluginId: 'com.acme.fixture', contributionId: 'surface', surfaceId: 'surface',
            platform: 'web', channel: 'development' }), payload: payload as never });
    const settle = (binding: BoundPluginSurfaceBinding | undefined, isCurrent: () => boolean, payload: unknown) =>
        settleOn(mountHandlers(binding, isCurrent), payload);

    it('closes exactly its own tab once, and refuses a retired mount, an invalid settlement or a second one', async () => {
        const closeTab = vi.fn();
        const binding = bindPluginDetailsDestinationOpenSurface({ closeOwnTab: closeTab });

        expect(await settle(binding, () => false, { kind: 'cancelled' })).toSatisfy(value => readPluginSurfaceHostApiErrorPayload(value) !== null);
        expect(await settle(binding, () => true, { kind: 'unknown' })).toSatisfy(value => readPluginSurfaceHostApiErrorPayload(value) !== null);
        expect(closeTab).not.toHaveBeenCalled();

        const mounted = mountHandlers(binding, () => true);
        expect(await settleOn(mounted, { kind: 'cancelled' })).toBeNull();
        expect(closeTab).toHaveBeenCalledTimes(1);
        expect(await settleOn(mounted, { kind: 'completed', input: null })).toSatisfy(value => readPluginSurfaceHostApiErrorPayload(value) !== null);
        expect(closeTab).toHaveBeenCalledTimes(1);
    });

    it('keeps the staged binding’s own mounted handlers beside the settlement', async () => {
        const closeTab = vi.fn();
        const notify = vi.fn(() => null);
        const staged: BoundPluginSurfaceBinding = { createMountedHostApiHandlers: () => ({ handlers: { notify } }) };
        const binding = bindPluginDetailsDestinationOpenSurface({ binding: staged, closeOwnTab: closeTab });
        const handlers = binding?.createMountedHostApiHandlers?.({ isCurrent: () => true }).handlers;
        expect(handlers?.notify).toBe(notify);
        expect(await settle(binding, () => true, { kind: 'cancelled' })).toBeNull();
        expect(closeTab).toHaveBeenCalledTimes(1);
    });

    it('closes the delivered tab through its Details owner when the mounted surface settles', async () => {
        const { placement, projection } = createDetailsTabProjection();
        const closeTab = vi.fn();
        const details: DetailsSurfaceRenderInputV1 = { ...createDetailsRenderInput(), callbacks: { closeTab } };
        let stage: ReturnType<typeof usePluginDetailsDestinationLaunchStaging> | null = null;
        function Launcher() { stage = usePluginDetailsDestinationLaunchStaging(); return null; }
        function Destination() {
            const renderer = createPluginDetailsDestinationSurfaceRenderer({ targetKind: 'session', projection,
                mount: { machineId: 'machine-1', serverId: runtime.serverId, sessionId: 'session-1', platform: 'web',
                    projectionPhase: 'current', projectionInteractionEnabled: true },
                renderFallback: () => null });
            return renderer.render(details) as React.ReactElement | null;
        }
        const view = (mounted: boolean) => React.createElement(PluginDetailsDestinationLaunchScope, null,
            React.createElement(Launcher), mounted ? React.createElement(Destination) : null);
        const screen = await renderScreen(view(false));
        await act(async () => {
            if (!stage) throw new Error('Expected scoped Details launcher');
            expect(stage({ placement, targetKind: 'session', instanceKey: 'file-instance-1', input: { draftId: 'draft-1' } })).not.toBeNull();
        });
        await screen.update(view(true));
        await act(async () => {});
        // After delivery the same physical mount still holds the launch's settlement.
        const host = screen.root.findByType(PluginSurfacePlacementHost);
        expect(host.props.launchInput).toEqual({ draftId: 'draft-1' });
        const handlers = (host.props.binding as BoundPluginSurfaceBinding | undefined)
            ?.createMountedHostApiHandlers?.({ isCurrent: () => true }).handlers;
        expect(await settleOn(handlers, { kind: 'cancelled' })).toBeNull();
        expect(closeTab).toHaveBeenCalledExactlyOnceWith(details.tab.key);
    });

    it('offers no settlement to a tab that was not opened with a one-shot launch', () => {
        expect(bindPluginDetailsDestinationOpenSurface({})).toBeUndefined();
    });
});
