import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccountSignIn } from '@happier-dev/protocol/auth/accountSignIns';

import {
  findTestInstanceByTypeWithProps,
  renderScreen,
  standardCleanup,
} from '@/dev/testkit';

vi.mock('react-native', async () =>
  (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock(
    {},
  ),
);
vi.mock('react-native-unistyles', async () =>
  (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock(),
);
// The OS list boundary: the canonical virtualized list's backend, capturing what it is asked to mount.
const listCapture = vi.hoisted(() => ({ props: null as Record<string, unknown> | null, renderedItems: 0 }));
vi.mock('@legendapp/list/react-native', async (importOriginal) => {
  const { createCapturingLegendListMock } = await import('@/dev/testkit/mocks/legendList');
  const legendList = createCapturingLegendListMock({
    original: await importOriginal<Record<string, unknown>>(),
    renderItems: true,
    memoizeItems: true,
    onRenderItem: () => { listCapture.renderedItems += 1; },
  });
  return { ...legendList.module, LegendList: (props: Record<string, unknown>) => {
    listCapture.props = props;
    return React.createElement(legendList.module.LegendList, props);
  } };
});

afterEach(() => standardCleanup());

const { AccountDevicesPageList, AccountDevicesSection } = await import('./AccountDevicesSection');
const { Item } = await import('@/components/ui/lists/Item');
const { ItemGroup } = await import('@/components/ui/lists/ItemGroup');
const { RoundButton } = await import('@/components/ui/buttons/RoundButton');
const { Icon } = await import('@/components/ui/icons/Icon');
const { getMachineDisplayName } = await import('@/utils/sessions/machineDisplayNames');
const { t } = await import('@/text');

const now = Date.now();
const signIns: readonly AccountSignIn[] = [
  {
    id: 'here',
    kind: 'account',
    method: 'key_challenge',
    label: 'Safari',
    createdAt: now - 3_600_000,
    lastSeenAt: now - 5 * 60_000,
    machineId: null,
    current: true,
  },
  {
    id: 'unnamed',
    kind: 'account',
    method: 'key_challenge',
    label: null,
    createdAt: now - 3_600_000,
    lastSeenAt: null,
    machineId: null,
    current: false,
  },
];

describe('Account → Devices', () => {
  it('renders the Devices loading state while the account scope is unavailable', async () => {
    const screen = await renderScreen(
      <AccountDevicesSection
        scope={null}
        addDevice={null}
        onLogout={async () => {}}
        header={<React.Fragment />}
        footer={<React.Fragment />}
      />,
    );
    expect(screen.findByTestId('settings-account-devices-loading')).not.toBeNull();
  });

  it('names the specific Machine blocking the upgrade even without a recorded sign-in', async () => {
    const screen = await renderScreen(
      <AccountDevicesPageList
        signIns={[]}
        legacySignIns="possible"
        upgradeBlockingMachineIds={['offline-incumbent']}
        machineNames={{ 'offline-incumbent': 'Home workstation' }}
        onSignOutLegacy={vi.fn(async () => {})}
        onLogout={vi.fn()}
        onSignOut={vi.fn(async () => {})}
      />,
    );
    const blocker = findTestInstanceByTypeWithProps(screen, Item, { testID: 'settings-account-upgrade-blocker:offline-incumbent' });
    expect(blocker?.props.title).toBe('Home workstation');
    expect(blocker?.props.subtitle).toContain('encryption upgrade');
  });

  it('uses the Machine inventory label when a blocking Machine is unlisted', async () => {
    const machineId = 'offline-incumbent';
    const screen = await renderScreen(
      <AccountDevicesPageList
        signIns={[]}
        legacySignIns="possible"
        upgradeBlockingMachineIds={[machineId]}
        onSignOutLegacy={vi.fn(async () => {})}
        onLogout={vi.fn()}
        onSignOut={vi.fn(async () => {})}
      />,
    );
    const blocker = findTestInstanceByTypeWithProps(screen, Item, { testID: `settings-account-upgrade-blocker:${machineId}` });
    expect(blocker?.props.title).toBe(getMachineDisplayName({ id: machineId, absence: 'unlisted' }));
  });

  it('lets this device repair encrypted access when it has no recorded sign-in', async () => {
    const onRelink = vi.fn();
    const screen = await renderScreen(
      <AccountDevicesPageList
        signIns={[]}
        legacySignIns="none"
        onRelink={onRelink}
        onSignOutLegacy={vi.fn(async () => {})}
        onLogout={vi.fn()}
        onSignOut={vi.fn(async () => {})}
      />,
    );
    const repair = findTestInstanceByTypeWithProps(screen, Item, { testID: 'settings-account-device-relink' });
    expect(repair?.props.title).toBe(t('status.encryptedRepairNeeded'));
    repair?.props.onPress();
    expect(onRelink).toHaveBeenCalledOnce();
  });

  it('reads like its sibling sections: plain title, one verb, a named row and ages rather than dates', async () => {
    const screen = await renderScreen(
      <AccountDevicesPageList
        signIns={signIns}
        legacySignIns="none"
        onSignOutLegacy={vi.fn(async () => {})}
        onLogout={vi.fn()}
        onSignOut={vi.fn(async () => {})}
      />,
    );
    const group = screen.findAllByType(ItemGroup as never)[0]!;
    expect(group.props.title).toBe(t('settingsAccount.devices'));
    // Every row's action is the same verb, this device's included.
    const actions = screen.findAllByType(RoundButton as never)
      .map((node) => node.props.title);
    expect(actions).toEqual([
      t('settingsAccount.deviceSignIns.signOut'),
      t('settingsAccount.deviceSignIns.signOut'),
    ]);
    // A sign-in without a name is titled by what it is; how it signed in is detail, never part of its name.
    const unnamed = findTestInstanceByTypeWithProps(screen, Item, {
      testID: 'settings-account-device:unnamed',
    });
    expect(unnamed?.props.title).toBe(
      t('settingsAccount.deviceSignIns.kinds.app'),
    );
    expect(unnamed?.props.subtitle).toContain(
      t('settingsAccount.deviceSignIns.methods.recoveryKey'),
    );
    const here = findTestInstanceByTypeWithProps(screen, Item, {
      testID: 'settings-account-device:here',
    });
    expect(here?.props.subtitle).toContain(
      t('settingsAccount.deviceSignIns.lastSeen', {
        date: t('time.minutesAgo', { count: 5 }),
      }),
    );
    // This device on the web is a browser, not a phone.
    const hereIcon = here?.props.icon as React.ReactElement<{ name: string }>;
    expect(hereIcon.type).toBe(Icon);
    expect(hereIcon.props.name).toBe('browsers');
  });
  it('gives a CLI on a Machine one control and the older sign-ins a history glyph', async () => {
    const cli: AccountSignIn = {
      id: 'cli', kind: 'terminal', method: 'terminal_pairing', label: 'devbox', createdAt: now - 3_600_000,
      lastSeenAt: now - 60_000, machineId: 'machine-1', current: false,
    };
    const screen = await renderScreen(
      <AccountDevicesPageList
        signIns={[cli]}
        legacySignIns="possible"
        machineNames={{ 'machine-1': 'devbox' }}
        onSignOutLegacy={vi.fn(async () => {})}
        onLogout={vi.fn()}
        onSignOut={vi.fn(async () => {})}
      />,
    );
    // One row, one control: the row is not also a way to the Machine.
    const row = findTestInstanceByTypeWithProps(screen, Item, { testID: 'settings-account-device:cli' });
    expect(row?.props.onPress).toBeUndefined();
    expect(row?.props.showChevron).toBe(false);
    const legacy = findTestInstanceByTypeWithProps(screen, Item, { testID: 'settings-account-legacy-sign-ins' });
    expect((legacy?.props.icon as React.ReactElement<{ name: string }>).props.name).toBe('clock-counter-clockwise');
  });
  it('says how many devices are signed in beside the title, and an age once when signed in and last seen agree', async () => {
    const sameSpan: AccountSignIn = { id: 'phone', kind: 'account', method: 'qr', label: 'iPhone',
      createdAt: now - 6 * 3_600_000 - 20 * 60_000, lastSeenAt: now - 6 * 3_600_000 - 19 * 60_000, machineId: null, current: false };
    const screen = await renderScreen(
      <AccountDevicesPageList
        signIns={[...signIns, sameSpan]}
        legacySignIns="none"
        onSignOutLegacy={vi.fn(async () => {})}
        onLogout={vi.fn()}
        onSignOut={vi.fn(async () => {})}
      />,
    );
    const group = screen.findAllByType(ItemGroup as never)[0]!;
    // The quiet count beside the title says how many devices hold a sign-in.
    expect((group.props.titleAccessory as React.ReactElement<{ count: number }>).props.count).toBe(3);
    const phone = findTestInstanceByTypeWithProps(screen, Item, { testID: 'settings-account-device:phone' });
    const age = t('time.hoursAgo', { count: 6 });
    expect(phone?.props.subtitle).toContain(t('settingsAccount.deviceSignIns.lastSeen', { date: age }));
    expect(phone?.props.subtitle).not.toContain(t('settingsAccount.deviceSignIns.signedInAt', { date: age }));
    // A device seen after it signed in keeps both facts.
    const here = findTestInstanceByTypeWithProps(screen, Item, { testID: 'settings-account-device:here' });
    expect(here?.props.subtitle).toContain(t('settingsAccount.deviceSignIns.signedInAt', { date: t('time.hoursAgo', { count: 1 }) }));
  });
  it('keeps mounted device cells out of list-wide redraws across logout handler churn while sign-out uses the latest handler', async () => {
    const onSignOutLegacy = vi.fn(async () => {});
    const onSignOut = vi.fn(async () => {});
    const firstLogout = vi.fn(async () => {});
    const visibleSignIns = [signIns[0]!] as const;
    const renderList = (onLogout: () => void | Promise<void>) => (
      <AccountDevicesPageList
        signIns={visibleSignIns}
        legacySignIns="none"
        onSignOutLegacy={onSignOutLegacy}
        onLogout={onLogout}
        onSignOut={onSignOut}
      />
    );
    const screen = await renderScreen(renderList(firstLogout));
    const initialExtraData = listCapture.props?.extraData;
    const renderedItemsAfterInitialMount = listCapture.renderedItems;
    const secondLogout = vi.fn(async () => {});
    const latestLogout = vi.fn(async () => {});

    const invalidations: boolean[] = [];
    for (const onLogout of [secondLogout, latestLogout]) {
      await screen.update(renderList(onLogout));
      invalidations.push(listCapture.props?.extraData !== initialExtraData);
    }

    // Legend redraws mounted cells when `extraData` changes: two Account-route handler replacements must cause none.
    expect(invalidations.filter(Boolean)).toHaveLength(0);
    expect(listCapture.renderedItems - renderedItemsAfterInitialMount).toBe(0);
    await screen.pressByTestIdAsync('settings-account-device-action:here');
    expect(firstLogout).not.toHaveBeenCalled();
    expect(secondLogout).not.toHaveBeenCalled();
    expect(latestLogout).toHaveBeenCalledOnce();
  });
  it('lists every device through the virtualized page list, the sheet cut into segments, app sign-ins under one neutral glyph', async () => {
    // QA A's volume: 239 sign-ins, this browser first, then by last seen (the server's order).
    const many: AccountSignIn[] = [signIns[0]!, ...Array.from({ length: 238 }, (_, index): AccountSignIn => ({
      id: `device-${index}`, kind: 'account', method: 'qr', label: index % 2 ? 'Chrome' : 'iPhone',
      createdAt: now - (index + 2) * 3_600_000, lastSeenAt: now - (index + 1) * 3_600_000, machineId: null, current: false,
    }))];
    const screen = await renderScreen(
      <AccountDevicesPageList
        signIns={many}
        legacySignIns="possible"
        header={null}
        footer={null}
        onSignOutLegacy={vi.fn(async () => {})}
        onLogout={vi.fn()}
        onSignOut={vi.fn(async () => {})}
      />,
    );
    const data = listCapture.props?.data as readonly { signIns: readonly AccountSignIn[]; first: boolean; last: boolean }[];
    // Each list cell is a cut of the one Devices sheet; every device stays in the list (nothing folds).
    expect(data.length).toBeGreaterThan(1);
    expect(data.flatMap((segment) => segment.signIns.map((row) => row.id))).toEqual(many.map((row) => row.id));
    expect(data.map((segment) => [segment.first, segment.last])).toEqual(
      data.map((_, index) => [index === 0, index === data.length - 1]));
    expect(Math.max(...data.map((segment) => segment.signIns.length))).toBeLessThan(many.length);
    // Only the first cut carries the section head; the cuts join into one sheet.
    const groups = screen.findAllByType(ItemGroup as never);
    expect(groups.filter((group) => group.props.title !== undefined)).toHaveLength(1);
    expect(groups.every((group) => group.props.virtualizedSegment !== undefined)).toBe(true);
    // An app sign-in on another device has no reported platform: one neutral app glyph, never a phone.
    const other = findTestInstanceByTypeWithProps(screen, Item, { testID: 'settings-account-device:device-1' });
    expect((other?.props.icon as React.ReactElement<{ name: string }>).props.name).toBe('squares-four');
    // The older sign-ins close the sheet, after the last device.
    expect(findTestInstanceByTypeWithProps(screen, Item, { testID: 'settings-account-legacy-sign-ins' })).toBeTruthy();
  });
});
