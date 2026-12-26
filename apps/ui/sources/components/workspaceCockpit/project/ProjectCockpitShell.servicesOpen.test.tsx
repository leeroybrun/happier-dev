import * as React from 'react';
import { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { BrowserOpenViewCommandV1Schema } from '@happier-dev/protocol/browser/control/v1';
import { RPC_ERROR_CODES, RPC_METHODS } from '@happier-dev/protocol/rpc';
import { RpcError } from '@happier-dev/protocol/rpcErrors';
import type { LocalServiceLaunchTargetV1 } from '@happier-dev/protocol/local/services/launcher/v1';
import { renderScreen } from '@/dev/testkit';
import { useAppPaneScope, type AppPaneScopeApi } from '@/components/appShell/panes/hooks/useAppPaneScope';
import { requestWorkspaceBrowserOpen } from '@/components/browser/surfaces/openBrowserTargetInWorkspace';
import { useServerCredentialAccountScopeBinding } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { createAccountTokenForTests } from '@/dev/testkit/fixtures/accountToken';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createHydratedPlainMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createExternalActionAccountHttpBoundary } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';
import { applyProjectAccountRowsFixture } from '@/dev/testkit/fixtures/projectAccountRows';
import { installSessionDetailsPanelNonRnModuleMocks } from '@/components/sessions/panes/sessionDetailsPanelNonRnModuleMocks';
import { installSessionPaneRuntimeTestHarness } from '@/components/sessions/panes/sessionPaneRuntimeTestHarness';
import { storage } from '@/sync/domains/state/storage';
import { readLocalServiceActionOutcome } from '@/components/sessions/localServices/localServiceActionOutcome';

installSessionDetailsPanelNonRnModuleMocks();
const viewport = vi.hoisted(() => ({ width: 1440 }));
vi.mock('react-native', async () => {
    const windowDimensions = () => ({ width: viewport.width, height: 1000, scale: 1, fontScale: 1 });
    const native = await (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock({
        useWindowDimensions: windowDimensions,
    });
    return { ...native, Dimensions: { ...native.Dimensions, get: windowDimensions } };
});
// The Machine opens the view and lists it; everything else is real.
let openedView: ReturnType<typeof BrowserOpenViewCommandV1Schema.parse> | undefined;
let browserOpen: Awaited<ReturnType<typeof createExternalActionAccountHttpBoundary>> | undefined;
const runtime = installSessionPaneRuntimeTestHarness({ scopeId: 'project:wr_services',
    credentials: { token: createAccountTokenForTests('account-a', { currentAccount: true }) },
    rpc: async method => {
        if (method === RPC_METHODS.DAEMON_LOCAL_SERVICES_LAUNCHER_SNAPSHOT) {
            return { protocolVersion: 1, snapshot: { v: 1, machineId: 'm1', updatedAt: 1, targets: [] } };
        }
        if (method !== RPC_METHODS.DAEMON_BROWSER_VIEW_LIST) throw new RpcError('Method not found', RPC_ERROR_CODES.METHOD_NOT_FOUND);
        return { protocolVersion: 1, views: openedView ? [{ browserSessionId: openedView.browserSessionId, viewId: openedView.viewId,
            sourceId: 'service-view', target: openedView.target, platform: openedView.platform, adapterKind: 'chromiumSidecar', events: [],
            captureSource: { v: 1, sourceId: 'service-view', sourceKind: 'browser', supportedCodecs: ['image.mjpeg'],
                inputMode: 'shared', health: { status: 'available' } },
        }] : [] };
    },
    features: () => createRootLayoutFeaturesResponse({ features: { browser: { enabled: true } } }),
    request: async (url, init) => await browserOpen?.handle(new URL(String(url)), init) ?? (new URL(String(url)).pathname === '/v2/account/settings' ? Response.json({ version: 1,
        content: { t: 'plain', v: { actionsSettingsV1: { v: 1, actions: {},
            approvalWaivedSurfaces: { 'browser.workspace.open': ['ui'] } } } },
    }) : null),
});

describe('Project Services Browser destination', () => {
    it.each([
        { surface: 'services', width: 1440 },
        { surface: 'scripts', width: 1440 },
        { surface: 'scripts', width: 390 },
    ] as const)('opens from $surface at $width px before mounting Browser or Details', async fixture => {
        const { surface } = fixture;
        viewport.width = fixture.width;
        let phonePane: AppPaneScopeApi;
        let openFromTerminal: (() => ReturnType<typeof requestWorkspaceBrowserOpen>) | undefined;
        function TerminalOpenProbe() {
            phonePane = useAppPaneScope('project:wr_services:browser');
            const { binding: accountLifetime } = useServerCredentialAccountScopeBinding(runtime.serverId);
            openFromTerminal = accountLifetime ? () => requestWorkspaceBrowserOpen({
                scopeId: 'project:wr_services', accountLifetime, machineId: 'm1', engineOverride: 'managed',
                target: { kind: 'externalUrl', targetId: 'terminal', url: 'http://127.0.0.1:42511/' },
            }) : undefined;
            return null;
        }
        openedView = undefined;
        const { ProjectCockpitShell } = await import('./ProjectCockpitShell');
        const { ProjectRightPanelServicesView } = await import('@/components/projects/detail/services/ProjectRightPanelServicesView');
        browserOpen = await createExternalActionAccountHttpBoundary({ serverUrl: 'https://session-pane.test',
            serverIdentityId: 'srv_session_pane', accountId: 'account-a', machineId: 'm1', actionId: 'browser.view.open',
            tokenEpoch: 0, requesterInvocation: 'optional',
            execute: input => {
                openedView = BrowserOpenViewCommandV1Schema.parse(input);
                return { v: 1, commandId: openedView.commandId, status: 'dispatched', adapterKind: 'chromiumSidecar', events: [] };
            } });
        const workspaceRef = { id: 'wr_services', serverId: runtime.serverId, machineId: 'm1', rootPath: '/repo', createdAtMs: 1 };
        applyProjectAccountRowsFixture(storage, { workspaceRefs: [workspaceRef] });
        storage.getState().applyMachines([createHydratedPlainMachineFixture({ id: 'm1', accountId: 'account-a', machine: { activeAt: Date.now() } })], true,
            { sourceServerId: runtime.serverId, sourceAccountId: 'account-a' });
        storage.getState().markMachineListSettled(runtime.serverId);
        const screen = await renderScreen(<runtime.Wrapper><ProjectCockpitShell
            workspaceRef={workspaceRef}
            scopeId="project:wr_services" activeRootPath="/repo" surface={surface} isFocused onSelectRootPath={() => {}}
        /><TerminalOpenProbe /></runtime.Wrapper>);
        const target: LocalServiceLaunchTargetV1 = { id: 'service', source: 'terminal_url', machineId: 'm1',
            title: 'Web app', subtitle: 'localhost:42511', confidence: 'high', state: 'available', actions: [],
            browserTarget: { kind: 'externalUrl', targetId: 'service', url: 'https://service.test/' } };
        await act(async () => {
            if (surface === 'services') {
                const result = await screen.tree.findByType(ProjectRightPanelServicesView).props.onOpenServiceInBrowser(target);
                expect(readLocalServiceActionOutcome(result)).toEqual({ kind: 'succeeded' });
            } else {
                const result = await openFromTerminal?.();
                expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { outcome: 'workspaceTab' } });
            }
        });
        const openedPane = fixture.width === 390 ? phonePane! : runtime.pane;
        const otherPane = fixture.width === 390 ? runtime.pane : phonePane!;
        expect(openedPane.scopeState?.details.tabs).toEqual([expect.objectContaining({ kind: 'browser-view',
            resource: expect.objectContaining({ target: expect.objectContaining({ kind: 'streamedBrowser', targetId: 'service-view' }) }) })]);
        expect(otherPane.scopeState?.details.tabs ?? []).toEqual([]);
        expect(openedView?.target).toMatchObject(surface === 'services' ? target.browserTarget! : { url: 'http://127.0.0.1:42511/' });
        screen.unmount();
        viewport.width = 1440;
    });

    it.each(['services', 'scripts'] as const)('says a folder on a server has no %s, and names the terminal', async surface => {
        const { ProjectCockpitShell } = await import('./ProjectCockpitShell');
        const workspaceRef = { v: 2 as const, kind: 'managed' as const, id: 'wr_server', serverId: runtime.serverId, managedId: 'attached', projectKey: 'project',
            controller: { machineId: 'm1', installationId: 'installation' }, rootPath: '/home/coder/repo', createdAtMs: 1 };
        applyProjectAccountRowsFixture(storage, { workspaceRefs: [workspaceRef] });
        const screen = await renderScreen(<runtime.Wrapper><ProjectCockpitShell
            workspaceRef={workspaceRef}
            scopeId="project:wr_server" activeRootPath="/home/coder/repo" surface={surface} isFocused onSelectRootPath={() => {}}
        /></runtime.Wrapper>);
        expect(screen.findByTestId('project-server-folder-unavailable')).toBeTruthy();
    });
});
