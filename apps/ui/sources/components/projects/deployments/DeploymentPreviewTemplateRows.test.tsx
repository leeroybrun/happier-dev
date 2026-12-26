import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDeploymentReadControllerV1 } from '@happier-dev/deployments';
import { createDeploymentEnvironmentDetailV1 } from '@happier-dev/deployments/testing/v1';
import { act, createDeferred, renderScreen, standardCleanup } from '@/dev/testkit';

vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());
vi.mock('react-native-unistyles', async () => (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock());
vi.mock('@/utils/web/radixCjs', async () => (await import('@/dev/testkit/mocks/radixCjs')).createRadixCjsModuleMock());
vi.mock('@/components/ui/popover', async importOriginal => (await import('@/dev/testkit/mocks/popover'))
  .createInlinePopoverModuleMock(importOriginal, { maxHeight: 640, maxWidth: 280, placement: 'bottom' }));
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock().module);
vi.mock('@/components/projects/sources/useProjectSources', () => ({
  useProjectSource: () => ({
    status: 'ready',
    source: {
      source: {
        id: 'source-1',
        name: 'App',
        repository: {
          provider: { kind: 'github', baseUrl: 'https://github.com' },
          repository: { nameWithOwner: 'owner/app' },
        },
      },
    },
  }),
}));

const { PreviewTemplateRows } = await import('./DeploymentPreviewTemplateRows');
const { Switch } = await import('@/components/ui/forms/Switch');
const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
const { t } = await import('@/text');

afterEach(standardCleanup);

function makeProps(overrides: Partial<React.ComponentProps<typeof PreviewTemplateRows>> = {}): React.ComponentProps<typeof PreviewTemplateRows> {
  const base = createDeploymentEnvironmentDetailV1();
  const runtimeTargetLinkId = base.targetLinks[0]!.targetLink.id;
  const detail = {
    ...base,
    environment: { ...base.environment, runtimeTargetLinkId },
    runtimeTargetLink: null,
    memberVersions: {},
    secretRevisions: [],
    builtInUrls: [],
  };
  const controller = createDeploymentReadControllerV1({
    scope: { serverId: detail.environment.serverId, accountId: 'owner', projectSourceId: detail.environment.projectSourceId },
    transport: {
      listEnvironments: async () => ({ ok: true, value: { items: [], nextCursor: null } }),
      readEnvironment: async () => ({ ok: true, value: detail }),
      listHistory: async () => ({ ok: true, value: { ok: true, items: [], nextCursor: null } }),
      readReceipt: async () => { throw new Error('Unexpected Preview setup receipt read'); },
    },
  });
  return {
    detail,
    controller,
    demand: { mounted: true, visible: true, focused: true },
    machineName: id => id,
    onSave: vi.fn(),
    saving: false,
    inspect: null,
    prepareDefaults: vi.fn(async () => ({ values: {}, sources: {} }) as never),
    prepareWatcher: vi.fn(async () => ({
      service: { pluginId: 'happier.github', localId: 'github' },
      options: [{ label: 'octocat', value: { kind: 'account', accountId: 'acct-1' } }],
    }) as never),
    lifetime: { scope: { serverId: 'srv-1', accountId: 'owner' }, isCurrent: () => true, onRetire: () => ({ dispose() {} }) },
    testID: 'preview',
    ...overrides,
  };
}

async function turnOnPreviews(screen: Awaited<ReturnType<typeof renderScreen>>) {
  const { onValueChange } = screen.root.findByType(Switch).props;
  if (!onValueChange) throw new Error('Expected the Preview setup switch to be interactive');
  await act(async () => { onValueChange(true); });
}

describe('PreviewTurnOnRow.start concurrency', () => {
  it('runs prepareWatcher and prepareDefaults concurrently via Promise.allSettled', async () => {
    const watcherGate = createDeferred<void>();
    const defaultsGate = createDeferred<void>();
    let inFlight = 0;
    let maxInFlight = 0;
    const prepareWatcher = vi.fn(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await watcherGate.promise;
      inFlight--;
      return {
        service: { pluginId: 'happier.github', localId: 'github' },
        options: [{ label: 'octocat', value: { kind: 'account', accountId: 'acct-1' } }],
      } as never;
    });
    const prepareDefaults = vi.fn(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await defaultsGate.promise;
      inFlight--;
      return { values: {}, sources: {} } as never;
    });
    const screen = await renderScreen(<PreviewTemplateRows {...makeProps({ prepareWatcher, prepareDefaults })} />);
    await turnOnPreviews(screen);
    await vi.waitFor(() => expect(maxInFlight).toBe(2));
    expect(prepareWatcher).toHaveBeenCalledTimes(1);
    expect(prepareDefaults).toHaveBeenCalledTimes(1);
    await act(async () => {
      watcherGate.resolve();
      defaultsGate.resolve();
    });
    await vi.waitFor(() => expect(screen.findByTestId('preview.setup.save')).not.toBeNull());
  });

  it('returns early without opening draft when watcher has zero options', async () => {
    const prepareWatcher = vi.fn(async () => ({
      service: { pluginId: 'happier.github', localId: 'github' },
      options: [],
    }) as never);
    const prepareDefaults = vi.fn(async () => ({ values: {}, sources: {} }) as never);
    const screen = await renderScreen(<PreviewTemplateRows {...makeProps({ prepareWatcher, prepareDefaults })} />);
    await turnOnPreviews(screen);
    await vi.waitFor(() => expect(screen.findByTestId('preview.watcher.connect')).not.toBeNull());
    expect(screen.findByTestId('preview.setup.save')).toBeNull();
    expect(screen.findAllByType(SurfaceStateCard)).toHaveLength(0);
  });

  it('preserves watcher-vs-defaults error attribution', async () => {
    const watcherReject = vi.fn(async () => { throw new Error('watcher_down'); });
    const defaultsReject = vi.fn(async () => { throw new Error('defaults_down'); });
    const screen1 = await renderScreen(<PreviewTemplateRows {...makeProps({ prepareWatcher: watcherReject, prepareDefaults: defaultsReject })} />);
    await turnOnPreviews(screen1);
    await vi.waitFor(() => expect(screen1.findAllByType(SurfaceStateCard).map(card => card.props.title)).toEqual([
      t('projects.deployments.settingsSections.previewEditor.watcherUnavailable'),
    ]));
    await screen1.unmount();

    const screen2 = await renderScreen(<PreviewTemplateRows {...makeProps({ prepareDefaults: defaultsReject })} />);
    await turnOnPreviews(screen2);
    await vi.waitFor(() => expect(screen2.findAllByType(SurfaceStateCard).map(card => card.props.title)).toEqual([
      t('projects.deployments.settingsSections.previewsDataUnavailable'),
    ]));
  });
});
