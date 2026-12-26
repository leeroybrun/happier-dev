// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { View } from 'react-native';
import { expect, it, vi } from 'vitest';

import { HappierUiPlatformProvider } from '@happier-dev/plugin-ui/environment';
import { installWebLayoutBridge, measureWebLayout } from '@/dev/testkit/render/measureWebLayout';
import type { SessionTerminalDescriptor } from '../presentation/describeSessionTerminal';

vi.mock('react-native', async () => vi.importActual('react-native-web'));
vi.mock('react-native-unistyles', async () =>
    (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock());

installWebLayoutBridge();
const { SessionTerminalStrip } = await import('./SessionTerminalStrip');
const noop = () => {};

it.each([
    { width: 650, narrow: false },
    { width: 390, narrow: true },
])('keeps the shared terminal tab pointer-accessible at $width px beside trust, live link, and checkout path', async ({ width, narrow }) => {
    const terminal: SessionTerminalDescriptor = {
        terminalId: 'borrowed-web', title: 'Development checkout web service', mark: { kind: 'shell' }, status: 'running',
        detail: null, borrowed: true, url: 'http://127.0.0.1:42051/',
        place: 'Read only · /home/happier/team-projects/development/accepted-workspace/worktrees/checkout-with-a-long-name',
    };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    try {
        await act(async () => root.render(
            <HappierUiPlatformProvider platform={{ platform: 'web', colorScheme: 'light' }}>
                <View style={{ width }}>
                    <SessionTerminalStrip
                        tabs={[{ tabId: 'web', title: terminal.title, mark: terminal.mark, status: terminal.status, members: [terminal] }]}
                        activeTabId="web" listShowing={false} activeTerminal={terminal}
                        notice={{ lead: 'Runs as the Machine user', detail: 'This terminal is shared.' }}
                        narrow={narrow}
                        onActivateTab={noop} onCloseTab={noop} onTabMenu={noop} onNewShell={noop}
                        newMenuOpen={false} onNewMenuOpenChange={noop} newMenuItems={[]} onNewMenuSelect={noop}
                        canSplit={false} onSplit={noop} paneMenuItems={[]} onPaneMenuSelect={noop} onHide={noop} onOpenUrl={noop}
                    />
                </View>
            </HappierUiPlatformProvider>,
        ));
        const layout = await measureWebLayout(host, {
            viewport: { width, height: 100 }, settle: replay => act(replay),
        });
        expect(layout.rect('terminal-strip-tab-web').receivesPointer).toBe(true);
        expect(layout.rect('terminal-strip-live-pill-open').receivesPointer).toBe(true);
        expect(layout.rect('terminal-strip-hide').receivesPointer).toBe(true);
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});

it('fits a long address above the phone canvas and key rail with a reachable 44 px Open target', async () => {
    const { SessionTerminalPageView } = await import('../../panes/terminal/SessionTerminalPage');
    const terminal: SessionTerminalDescriptor = {
        terminalId: 'web', title: 'Shell', mark: { kind: 'shell' }, status: 'running',
        detail: null, borrowed: false, place: null,
        url: 'http://127.0.0.1:42051/a-path-longer-than-fifty-terminal-columns/with-another-long-segment',
    };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    try {
        await act(async () => root.render(
            <HappierUiPlatformProvider platform={{ platform: 'web', colorScheme: 'light' }}>
                <View style={{ width: 390, height: 700 }}>
                    <SessionTerminalPageView
                        workspace={{ v: 1, activeTabId: 'web', showList: false, tabs: [{
                            id: 'web', focusedTerminalId: 'web',
                            terminals: [{ id: 'web', target: { kind: 'workspace_shell' } }],
                            root: { kind: 'leaf', terminalId: 'web' },
                        }] }}
                        tabs={[{ tabId: 'web', title: terminal.title, mark: terminal.mark, status: terminal.status, members: [terminal] }]}
                        context={{ agentId: null, agentName: null, agentAsking: false, agentTerminalHost: null,
                            sessionMachineId: null, sessionMachineName: null, machineName: () => null }}
                        onAction={noop}
                        onOpenUrl={noop}
                        renderTerminal={() => <View style={{ flex: 1 }}><View testID="phone-canvas" style={{ flex: 1 }} />
                            <View testID="phone-key-rail" style={{ height: 44 }} /></View>}
                        testIdPrefix="phone-terminal"
                    />
                </View>
            </HappierUiPlatformProvider>,
        ));
        const layout = await measureWebLayout(host, { viewport: { width: 390, height: 700 }, settle: replay => act(replay) });
        const open = layout.rect('phone-terminal-live-open');
        const pill = layout.rect('phone-terminal-live');
        expect(open.height).toBeGreaterThanOrEqual(44);
        expect(open.receivesPointer).toBe(true);
        expect(pill.left).toBeGreaterThanOrEqual(0);
        expect(pill.right).toBeLessThanOrEqual(390);
        expect(open.bottom).toBeLessThanOrEqual(layout.rect('phone-canvas').top);
        expect(layout.rect('phone-canvas').bottom).toBeLessThanOrEqual(layout.rect('phone-key-rail').top);
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});
