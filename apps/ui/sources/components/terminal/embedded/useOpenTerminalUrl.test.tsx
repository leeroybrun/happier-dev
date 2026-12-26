import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderHook } from '@/dev/testkit';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { primeServerFeaturesSnapshot } from '@/sync/api/capabilities/serverFeaturesClient';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';

const homes = createHomeGovernanceHarness();
installHomeGovernanceBoundaries(homes);
const boundary = vi.hoisted(() => ({ alert: vi.fn(), openUrl: vi.fn(async () => true) }));
vi.mock('@/modal', async () => (await import('@/dev/testkit/mocks/modal')).createModalModuleMock({ spies: { alert: boundary.alert } }).module);
// The device's own browser is the platform boundary.
vi.mock('@/utils/url/requestOpenExternalUrl', () => ({ requestOpenExternalUrl: boundary.openUrl }));

import { useOpenTerminalUrl } from './useOpenTerminalUrl';

let account: Awaited<ReturnType<typeof captureLazyActionAccountContext>>;
beforeEach(async () => {
    boundary.alert.mockClear(); boundary.openUrl.mockClear();
    await homes.reset();
    account = await captureLazyActionAccountContext(await homes.addHome({ name: 'Terminal Home', serverUrl: 'https://terminal.example.test',
        accountId: 'terminal_account', serverIdentityId: 'srv_terminal_home', currentAccount: true }));
});
afterEach(async () => { account.dispose(); await homes.reset(); });

it("says why the computer's own address didn't open instead of sending it to this device", async () => {
    await homes.setActionPolicy(account.serverId, ['browser.workspace.open'], 'ui', 'allowed');
    const features = createRootLayoutFeaturesResponse({ features: { browser: { enabled: true,
        internal: { enabled: true }, viewTargets: { enabled: true }, sidecar: { enabled: true } } } });
    homes.answer(account.serverId, '/v1/features', { body: features });
    homes.answer(account.serverId, '/v1/features/authenticated', { body: features });
    primeServerFeaturesSnapshot({ serverId: account.serverId, snapshot: { status: 'ready', features } });
    const hook = await renderHook(() => useOpenTerminalUrl('project:without-a-browser', account.accountLifetime));
    await hook.getCurrent()('http://localhost:45645/', 'computer');
    expect(boundary.openUrl).not.toHaveBeenCalled();
    expect(boundary.alert).toHaveBeenCalledTimes(1);
    expect(boundary.alert.mock.calls[0]![1]).not.toMatch(/browser_view_unavailable|runtime_action_disabled/);
});

it('keeps the browser of this device where the Browser is turned off', async () => {
    const hook = await renderHook(() => useOpenTerminalUrl('project:without-a-browser', account.accountLifetime));
    await hook.getCurrent()('http://localhost:45645/', 'computer');
    expect(boundary.openUrl).toHaveBeenCalledWith('http://localhost:45645/');
    expect(boundary.alert).not.toHaveBeenCalled();
});

it('opens an ordinary web address in the browser of this device', async () => {
    const hook = await renderHook(() => useOpenTerminalUrl('project:without-a-browser', account.accountLifetime));
    await hook.getCurrent()('https://example.com/docs', 'computer');
    expect(boundary.openUrl).toHaveBeenCalledWith('https://example.com/docs');
    expect(boundary.alert).not.toHaveBeenCalled();
});
