import { readActionFailureDetails } from '@/dev/testkit/fixtures/actionFailureDetails';
import 'fake-indexeddb/auto';
import * as React from 'react';
import { createReactNavigationNativeMock } from '@/dev/testkit/mocks/reactNavigation';
import renderer from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen as renderCanonicalScreen } from '@/dev/testkit/render/renderScreen';
import { createSessionAccessFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createMachineFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { settingsDefaults } from '@/sync/domains/settings/settings';
import type { PluginUiHostApiRequestEnvelopeV1 } from '@happier-dev/protocol/plugins/ui';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).__DEV__ = false;
vi.mock('socket.io-client', async (importOriginal) =>
  (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));
const sessionState = vi.hoisted(() => ({
  session: {
    id: 's1',
        serverId: 'server-1',
    metadata: null,
    accessLevel: 'edit',
    canApprovePermissions: true,
    agentState: { controlledByUser: true },
  } as any,
}));
sessionState.session = createSessionFixture({
  id: 's1', serverId: 'server-1', metadata: null, accessLevel: 'edit',
  canApprovePermissions: true, agentState: { controlledByUser: true },
});

const attachmentsTransferAvailableState = vi.hoisted(() => ({ value: true }));
const attachmentsFeatureScopeState = vi.hoisted(() => ({ enabledForServerId: null as string | null }));
const modalAlertSpy = vi.hoisted(() => vi.fn());

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({
      View: 'View',
      Text: 'Text',
      Pressable: 'Pressable',
      ActivityIndicator: 'ActivityIndicator',
      Easing: {
        bezier: vi.fn(() => ({})),
      },
      AccessibilityInfo: {
        isReduceMotionEnabled: vi.fn(async () => false),
        addEventListener: vi.fn(() => ({ remove: vi.fn() })),
      },
      Dimensions: {
        get: () => ({ width: 800, height: 600, scale: 2, fontScale: 1 }),
      },
      useWindowDimensions: () => ({ width: 1440, height: 900 }),
      Platform: {
        OS: 'ios',
        select: (spec: Record<string, unknown>) =>
          spec && Object.prototype.hasOwnProperty.call(spec, 'ios') ? (spec as any).ios : (spec as any).default,
      },
    });
});
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key) => key });
});
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({
      spies: {
        alert: modalAlertSpy,
        confirm: vi.fn(),
        prompt: vi.fn(),
      },
    }).module;
});
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({
      router: { push: vi.fn(), back: vi.fn() },
      pathname: '/',
    }).module;
});

vi.mock('expo-linear-gradient', () => ({
  LinearGradient: 'LinearGradient',
}));
vi.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));
vi.mock('react-native-safe-area-context', async () =>
  (await import('@/dev/testkit/mocks/safeAreaContext')).createSafeAreaContextMock(),
);

vi.mock('expo-router/build/react-navigation/native/index', () => ({
    ...createReactNavigationNativeMock(),
  useFocusEffect: () => {},
  useIsFocused: () => true,
}));

vi.mock('@/components/sessions/transcript/AgentContentView', () => ({
  AgentContentView: (props: any) => React.createElement('AgentContentView', props, props.input ?? null),
}));
vi.mock('@/components/sessions/shell/view/SessionPaneHeader', () => ({
  SessionPaneHeader: () => null,
}));
vi.mock('@/components/sessions/transcript/ChatList', () => ({
  ChatList: () => null,
}));
vi.mock('@/components/ui/empty/EmptyMessages', () => ({
  EmptyMessages: () => null,
}));
vi.mock('@/components/ui/forms/Deferred', () => ({
  Deferred: (props: any) => React.createElement(React.Fragment, null, props.children),
}));
vi.mock('@/components/sessions/actions/SessionHeaderActionMenu', () => ({
  SessionHeaderActionMenu: () => null,
}));

vi.mock('@/components/sessions/attachments/AttachmentFilePicker', () => ({
  AttachmentFilePicker: () => null,
}));

vi.mock('@/components/sessions/files/useSessionFileUploadAvailability', () => ({
  useSessionFileUploadAvailability: () => attachmentsTransferAvailableState.value,
}));

const featureEnabledState: Record<string, boolean> = {
  voice: false,
  'files.reviewComments': false,
  'execution.runs': false,
  'attachments.uploads': false,
};
vi.mock('@/hooks/server/useFeatureEnabled', () => ({
  useFeatureEnabled: (featureId: string, scope?: { scopeKind?: string; serverId?: string | null }) => {
    if (featureId === 'attachments.uploads' && attachmentsFeatureScopeState.enabledForServerId != null) {
      return scope?.scopeKind === 'spawn' && scope.serverId === attachmentsFeatureScopeState.enabledForServerId;
    }
    return featureEnabledState[featureId] === true;
  },
}));

vi.mock('@/utils/platform/responsive', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/utils/platform/responsive')>(),
  getDeviceType: () => 'phone',
  useDeviceType: () => 'phone',
  useHeaderHeight: () => 0,
  useIsLandscape: () => false,
  useIsTablet: () => false,
}));
vi.mock('@/components/sessions/model/inactiveSessionUi', () => ({
  getInactiveSessionUiState: () => ({ noticeKind: 'none', inactiveStatusTextKey: null, shouldShowInput: true }),
}));
vi.mock('@/components/sessions/model/resolveSessionMachineReachability', () => ({
  resolveSessionMachineReachability: () => true,
}));
vi.mock(
  '@/components/sessions/model/useSessionMachineReachability',
  async (importOriginal) => {
    const {
      createReachableSessionMachineReachability,
      createSessionMachineReachabilityModuleMock,
    } = await import('@/dev/testkit/mocks/sessionMachineReachability');
    return createSessionMachineReachabilityModuleMock({
      importOriginal,
      overrides: {
        useSessionMachineReachability: createReachableSessionMachineReachability,
        useSessionReachableMachineTarget: () => ({ machineId: 'm1', basePath: '/tmp' }),
      },
    });
  },
);

vi.mock('@/voice/session/voiceSession', () => ({
  useVoiceSessionSnapshot: () => ({ status: 'disconnected' }),
  voiceSessionManager: {},
}));

vi.mock('@/components/sessions/agentInput', () => ({
  AgentInput: (props: any) => React.createElement('AgentInput', props),
}));

vi.mock('@/hooks/server/useAutomationsSupport', () => ({
  useAutomationsSupport: () => ({ enabled: false }),
}));


vi.mock('@/utils/sessions/sessionUtils', async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    shouldShowAbortButtonForSessionState: () => false,
    getSessionAvatarId: () => '1',
    getSessionName: () => 'Session',
    listPendingPermissionRequests: () => [],
    listPendingUserActionRequests: () => [],
    formatPathRelativeToHome: () => '',
    getSessionSubtitle: () => '',
  };
});
vi.mock('@/utils/platform/platform', () => ({
  isRunningOnMac: () => false,
}));
vi.mock('@/sync/domains/session/control/submitMode', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/sync/domains/session/control/submitMode')>(),
  chooseSubmitMode: () => 'direct',
}));
vi.mock('@/sync/domains/session/control/localControlSwitch', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/sync/domains/session/control/localControlSwitch')>(),
  shouldRenderChatTimelineForSession: () => true,
}));
vi.mock('@/sync/domains/automations/automationSessionLink', () => ({
  countEnabledAutomationDefinitionsLinkedToSession: () => 0,
}));
vi.doUnmock('@/sync/domains/state/storage');
vi.doUnmock('@/hooks/session/useDraft');
vi.doUnmock('@/agents/registry/registryUiBehavior');
const { storage: shellStorage } = await import('@/sync/domains/state/storage');
const { installSessionPaneRuntimeTestHarness } = await import('../panes/sessionPaneRuntimeTestHarness');
const accountRuntime = installSessionPaneRuntimeTestHarness();
const { SessionView } = await import('./SessionView');
const { SessionInPane } = await import('../panes/SessionInPane');
const { getFocusedSessionAddress } = await import('@/sync/domains/session/sessionSurfaceVisibility');
const { NewSessionShellHostProvider, useNewSessionShellHost } = await import('../new/navigation/newSessionEntry');
const { Pressable } = await import('react-native');
const {
  createComposerPresentationHostHandlers,
  readComposerPresentationSnapshot,
  readSessionComposerPresentationTargetAtAddress,
} = await import('@/components/sessions/presentation/sessionComposerPresentationTargets');

const sessionRef = { kind: 'session', sessionId: 's1' } as const;

function createForeignSurfaceHandlers() {
  return createComposerPresentationHostHandlers({
    owner: {
      identity: { pluginId: 'acme.fixture', localId: 'composer-tools' },
      occurrenceId: 'generation-1',
      surfaceInstanceKey: 'foreign-surface-1',
    },
  });
}

// The canonical envelope a foreign mounted plugin surface sends, so this test
// exercises the real host-API contract rather than a shape the handlers ignore.
function hostRequest(
  method: PluginUiHostApiRequestEnvelopeV1['method'],
  payload?: unknown,
): PluginUiHostApiRequestEnvelopeV1 {
  return {
    version: 1,
    requestId: `request:${method}`,
    surface: {
      pluginId: 'acme.fixture',
      contributionId: 'composer-tools',
      surfaceId: 'composer-tools:foreign-surface-1',
      placement: 'composerSurface',
      platform: 'web',
      channel: 'internal',
      resourceScope: [],
      diagnostics: [],
    },
    method,
    ...(payload === undefined
      ? {}
      : { payload: payload as PluginUiHostApiRequestEnvelopeV1['payload'] }),
  };
}

async function renderSessionSurface(input: Readonly<{ surfaceFocused: boolean }>) {
  return await renderScreen(surfaceElement(input));
}

function surfaceElement(input: Readonly<{ surfaceFocused: boolean }>) {
  return <SessionView id="s1" routeServerId={accountRuntime.serverId} surfaceFocusedOverride={input.surfaceFocused} surfaceVisibleOverride />;
}

async function renderScreen(element: Parameters<typeof renderCanonicalScreen>[0]) {
  return renderCanonicalScreen(element, { wrapper: accountRuntime.Wrapper });
}

describe('SessionView composer surface focus', () => {
  beforeEach(async () => {
    sessionState.session = createSessionFixture({
      id: 's1', serverId: accountRuntime.serverId, active: true,
      metadata: { machineId: 'm1', host: 'test-home', flavor: 'codex', path: '/tmp', homeDir: '/tmp',
        sideChatUiRouteV1: { rendererId: 'previous-renderer' } },
      agentState: { controlledByUser: true },
    });
    shellStorage.setState({
      settings: { ...settingsDefaults, experiments: true },
      localSettings: { ...shellStorage.getState().localSettings, uiMultiPanePanelsEnabled: false },
    });
    shellStorage.getState().applySessions([sessionState.session]);
    shellStorage.getState().applyMachines([createMachineFixture({ id: 'm1', activeAt: Date.now() })], true, { sourceServerId: accountRuntime.serverId });
    const { sync } = await import('@/sync/sync');
    expect((await sync.ensureSessionVisibleForMessageRoute('s1', {
      serverId: accountRuntime.serverId, forceRefresh: true, hydrateMessages: false,
    })).kind).toBe('available');
  });
  it('offers the Browser Action code and content-free cause in deliberate Technical details', async () => {
    const { SessionBrowserContextRuntimeProvider } = await import('@/components/sessions/browser/sessionBrowserContextRuntime');
    const oldContext = featureEnabledState['browser.context'];
    featureEnabledState['browser.context'] = true;
    let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
    try {
      screen = await renderScreen(
        <SessionView id="s1" routeServerId={accountRuntime.serverId} surfaceFocusedOverride surfaceVisibleOverride
          contentOverride={<React.Fragment />} />
      );
      const runtime = screen.tree.findByType(SessionBrowserContextRuntimeProvider).props.runtime as
        import('@/components/sessions/browser/sessionBrowserContextRuntime').SessionBrowserContextRuntime;
      const reportUnavailable = runtime.browserShellContext.onAttachUnavailable;
      if (!reportUnavailable) throw new Error('Session Browser failure presenter did not mount');
      modalAlertSpy.mockClear();
      reportUnavailable({ ok: false, errorCode: 'runtime_action_disabled',
        error: 'private transport text', details: { reasonCode: 'browser_context_annotation_unavailable', path: '/private/path' },
        failureCause: { phase: 'browser.context.annotation.start', errorClass: 'Error', errorCode: 'machine_socket_unavailable', httpStatus: null } });
      const initialAlert = modalAlertSpy.mock.calls.at(-1)!;
      expect(initialAlert[1]).toBe('browserContext.composer.contextUnavailable');
      const buttons = initialAlert[2] as ReadonlyArray<{ text: string; onPress?: () => void }>;
      const details = buttons?.find(button => button.text === 'approvals.technicalDetails');
      expect(details).toBeDefined();
      details?.onPress?.();
      const revealed = readActionFailureDetails(modalAlertSpy.mock.calls.at(-1)![1]);
      expect(revealed).toMatchObject({ code: 'runtime_action_disabled', phase: 'browser.context.annotation.start',
        errorClass: 'Error', causeCode: 'machine_socket_unavailable', reasonCode: 'browser_context_annotation_unavailable' });
      expect(revealed).not.toHaveProperty('path');
      expect(JSON.stringify(revealed)).not.toContain('private transport text');
      modalAlertSpy.mockClear();
      reportUnavailable({ lifecycleState: 'adapterUnavailable', reasonCode: 'browser_context_adapter_unavailable',
        message: 'private page text' });
      const domainAlert = modalAlertSpy.mock.calls.at(-1)!;
      expect(domainAlert[1]).toBe('browserContext.composer.contextUnavailable');
      const domainButtons = domainAlert[2] as ReadonlyArray<{ text: string; onPress?: () => void }>;
      const domainDetails = domainButtons.find(button => button.text === 'approvals.technicalDetails');
      expect(domainDetails).toBeDefined();
      domainDetails?.onPress?.();
      const domainRevealed = readActionFailureDetails(modalAlertSpy.mock.calls.at(-1)![1]);
      expect(domainRevealed).toEqual({ code: 'browser_context_adapter_unavailable', lifecycleState: 'adapterUnavailable' });
      expect(JSON.stringify(domainRevealed)).not.toContain('private page text');
    } finally {
      await screen?.unmount();
      featureEnabledState['browser.context'] = oldContext;
    }
  });
  it.each([
    ['available', true, true, true],
    ['uploads disabled', false, true, false],
    ['transport unavailable', true, false, false],
  ] as const)('admits Browser annotation only when the composer upload path is available (%s)', async (_label, featureEnabled, available, shouldStart) => {
    const { SessionBrowserContextRuntimeProvider } = await import('@/components/sessions/browser/sessionBrowserContextRuntime');
    const { createBrowserContextAnnotationAdapter } = await import('@/sync/domains/browser/context/annotationAdapter');
    const { createBrowserAnnotationCaptureProvider } = await import('@/sync/domains/browser/context/captureProvider');
    const { applyBrowserControlEvent, createBrowserControlState } = await import('@/sync/domains/browser/control');
    const { buildBrowserAdapterCapabilities } = await import('@/sync/domains/browser/adapters/capabilities');
    const oldContext = featureEnabledState['browser.context'];
    const oldUploads = featureEnabledState['attachments.uploads'];
    const oldTransfer = attachmentsTransferAvailableState.value;
    featureEnabledState['browser.context'] = true;
    featureEnabledState['attachments.uploads'] = featureEnabled;
    attachmentsTransferAvailableState.value = available;
    let screen: Awaited<ReturnType<typeof renderScreen>> | undefined;
    try {
      // This production root entry retains the Browser provider while a caller supplies the
      // body; the unrelated loaded composer does not own the Browser runtime binding.
      screen = await renderScreen(
        <SessionView id="s1" routeServerId={accountRuntime.serverId} surfaceFocusedOverride surfaceVisibleOverride
          contentOverride={<React.Fragment />} />
      );
      const runtime = screen.tree.findByType(SessionBrowserContextRuntimeProvider).props.runtime as
        import('@/components/sessions/browser/sessionBrowserContextRuntime').SessionBrowserContextRuntime | null;
      expect(runtime).not.toBeNull();
      if (!runtime) throw new Error('Session Browser runtime did not mount');
      const state = applyBrowserControlEvent(createBrowserControlState(), {
        kind: 'viewOpened', eventId: 'opened', occurredAt: 1, browserSessionId: 's1', viewId: 'view',
        platform: 'web', target: { kind: 'externalUrl', targetId: 'fixture', url: 'https://fixture.test/' },
        adapterKind: 'chromiumSidecar', engineKind: 'streamedSurface',
        adapterCapabilities: buildBrowserAdapterCapabilities({ adapterKind: 'chromiumSidecar',
          supportedTargetKinds: ['externalUrl'], supportedRenderEngines: ['streamedSurface'] }),
      });
      const shell = runtime.browserShellContext;
      const captureScreenshot = vi.fn(() => ({ ok: true as const, snapshot: {
        bytes: new Uint8Array([1]), mimeType: 'image/png' as const, width: 100, height: 100, scale: 1, sizeBytes: 1,
      } }));
      const adapter = createBrowserContextAnnotationAdapter({
        resolveBinding: () => ({ ...shell, view: state.viewsById.view ?? null, browserContextEnabled: shell.enabled === true,
          captureProvider: createBrowserAnnotationCaptureProvider({ captureScreenshot }) }),
        onStateChange: shell.onStateChange,
      });
      let result: Awaited<ReturnType<typeof adapter.dispatch>> | undefined;
      await renderer.act(async () => { result = await adapter.dispatch({ kind: 'start' }); });
      expect(result).toMatchObject(shouldStart
        ? { status: 'started' }
        : { status: 'unavailable', reason: { reasonCode: 'browser_context_attachment_uploads_disabled' } });
      expect(captureScreenshot).toHaveBeenCalledTimes(shouldStart ? 1 : 0);
    } finally {
      await screen?.unmount();
      featureEnabledState['browser.context'] = oldContext;
      featureEnabledState['attachments.uploads'] = oldUploads;
      attachmentsTransferAvailableState.value = oldTransfer;
    }
  });

  it('keeps a full same-address composer targeted while a later transcript-only view is mounted', async () => {
    const full = await renderSessionSurface({ surfaceFocused: true });
    const address = { serverId: accountRuntime.serverId, sessionId: 's1' };
    const target = readSessionComposerPresentationTargetAtAddress(address);
    expect(target).not.toBeNull();
    expect(target?.readSnapshot).toBeTypeOf('function');
    const transcript = await renderScreen(
      <SessionView id="s1" routeServerId={accountRuntime.serverId} surfaceFocusedOverride surfaceVisibleOverride
        presentation={{ kind: 'embedded', composer: 'none' }} />
    );
    // Reads allocate an invocation projection; its snapshot reader belongs to
    // the mounted composer and must still be the original owner's reader.
    expect(readSessionComposerPresentationTargetAtAddress(address)?.readSnapshot).toBe(target?.readSnapshot);
    await transcript.unmount();
    expect(readSessionComposerPresentationTargetAtAddress(address)?.readSnapshot).toBe(target?.readSnapshot);
    await full.unmount();
    expect(readSessionComposerPresentationTargetAtAddress(address)).toBeNull();
  });

  it('moves one writable composer and its draft between Side Chat, the route and Peek', async () => {
    const address = { serverId: accountRuntime.serverId, sessionId: 's1' };
    shellStorage.getState().applySessions([{
      ...sessionState.session,
      pendingPermissionRequestCount: 1,
      agentStateVersion: sessionState.session.agentStateVersion + 1,
      agentState: {
        controlledByUser: true,
        requests: { 'side-chat-permission': { tool: 'Read', arguments: {}, createdAt: 1 } },
      },
    }]);
    function Presentations({ main, peek = false }: { main: false | 'chat' | 'files'; peek?: boolean }) {
      return <>
        {main ? <SessionView id={address.sessionId} routeServerId={address.serverId} surfaceFocusedOverride surfaceVisibleOverride
          contentOverride={main === 'files' ? <React.Fragment /> : undefined} /> : null}
        {peek ? <SessionInPane {...address} active composer /> : null}
        <SessionInPane {...address} active composer placement="sideChat" focused={!peek} />
      </>;
    }
    const screen = await renderScreen(<Presentations main={false} />);
    const composers = () => screen.tree.findAllByType('AgentInput' as never);
    const composer = () => {
      expect(composers()).toHaveLength(1);
      return composers()[0]!;
    };
    try {
      expect(screen.findByTestId('session-in-pane:s1')).not.toBeNull();
      expect(composer().props.canApprovePermissions).toBe(true);
      expect(composer().props.permissionRequests).toEqual([expect.objectContaining({ id: 'side-chat-permission' })]);
      await renderer.act(async () => composer().props.onChangeText('Draft written in Side Chat'));
      const sideChatTarget = readSessionComposerPresentationTargetAtAddress(address);
      expect(sideChatTarget?.submitDraft).toBeTypeOf('function');

      await screen.update(<Presentations main="chat" />);
      expect(screen.findByTestId('session-in-pane:s1')).toBeNull();
      expect(composer().props.value.getPrompt()).toBe('Draft written in Side Chat');
      expect(composer().props.canApprovePermissions).toBe(true);
      expect(composer().props.permissionRequests).toEqual([expect.objectContaining({ id: 'side-chat-permission' })]);
      await expect(sideChatTarget?.submitDraft?.(undefined)).resolves.toMatchObject({
        ok: false, errorCode: 'session_input_target_unavailable',
      });

      await screen.update(<Presentations main="chat" peek />);
      expect(composer().props.value.getPrompt()).toBe('Draft written in Side Chat');

      await screen.update(<Presentations main={false} peek />);
      expect(composer().props.value.getPrompt()).toBe('Draft written in Side Chat');

      await screen.update(<Presentations main={false} />);
      expect(screen.findByTestId('session-in-pane:s1')).not.toBeNull();
      expect(composer().props.value.getPrompt()).toBe('Draft written in Side Chat');

      await screen.update(<Presentations main="files" />);
      expect(screen.findByTestId('session-in-pane:s1')).not.toBeNull();
      expect(composer().props.value.getPrompt()).toBe('Draft written in Side Chat');
    } finally {
      await screen.unmount();
    }
  });

  it('keeps local Side Chat focus out of the foreground Session identity', async () => {
    const address = { serverId: accountRuntime.serverId, sessionId: 's1' };
    const screen = await renderScreen(<SessionInPane {...address} active composer placement="sideChat" />);
    try {
      // The pane is open and can receive input, but the foreground reader has no Session route.
      expect(screen.tree.findAllByType('AgentInput' as never)).toHaveLength(1);
      expect(getFocusedSessionAddress()).toBeNull();
      await screen.update(surfaceElement({ surfaceFocused: true }));
      expect(getFocusedSessionAddress()).toEqual(address);
    } finally {
      await screen.unmount();
    }
  });

  it('lets a Team viewer read the Side Chat without providing a writable composer', async () => {
    const address = { serverId: accountRuntime.serverId, sessionId: 's1' };
    shellStorage.getState().applySessions([{
      ...sessionState.session,
      access: {
        ...createSessionAccessFixture('view'),
        sources: [{ kind: 'team', teamId: 'team-viewers', requiredByTeamPolicy: true }],
      },
    }]);
    const screen = await renderScreen(<SessionInPane {...address} active composer placement="sideChat" />);
    try {
      expect(screen.tree.findAllByType('AgentContentView' as never)).toHaveLength(1);
      expect(screen.tree.findAllByType('AgentInput' as never)).toHaveLength(0);
      expect(readSessionComposerPresentationTargetAtAddress(address)?.submitDraft).toBeUndefined();
    } finally {
      await screen.unmount();
    }
  });

  it('stops being the active composer once its mounted surface is no longer focused', async () => {
    const screen = await renderSessionSurface({ surfaceFocused: true });
    await renderer.act(async () => {
      screen.tree.findByType('AgentInput' as any).props.onComposerFocusChange(true);
    });

    const handlers = createForeignSurfaceHandlers();
    expect(readComposerPresentationSnapshot(sessionRef)?.state.focused).toBe(true);
    expect(handlers.activeComposer!(hostRequest('activeComposer'))).toEqual(sessionRef);

    await screen.update(surfaceElement({ surfaceFocused: false }));

    expect(readComposerPresentationSnapshot(sessionRef)?.state.focused).toBe(false);
    expect(handlers.activeComposer!(hostRequest('activeComposer'))).toBeNull();

    await screen.update(surfaceElement({ surfaceFocused: true }));

    // The retained draft owner is unchanged: refocusing the surface restores it.
    expect(handlers.activeComposer!(hostRequest('activeComposer'))).toEqual(sessionRef);
    handlers.dispose();
    await screen.unmount();
  });

  it('keeps the Session composer and attachments mounted while the dock owns focus', async () => {
    function DockControls() {
      const host = useNewSessionShellHost()!;
      return <>
        <Pressable testID="open-dock" onPress={() => host.open()} />
        <Pressable testID="fold-dock" onPress={host.collapse} />
      </>;
    }
    shellStorage.getState().applySettingsLocal({ newSessionPresentationModeV1: 'docked' });
    const oldUploads = featureEnabledState['attachments.uploads'];
    featureEnabledState['attachments.uploads'] = true;
    const screen = await renderScreen(<NewSessionShellHostProvider>
      <DockControls />
      {surfaceElement({ surfaceFocused: true })}
    </NewSessionShellHostProvider>);
    const handlers = createForeignSurfaceHandlers();
    const composer = () => screen.tree.findByType('AgentInput' as never);
    try {
      await renderer.act(async () => {
        composer().props.onChangeText('Keep this Session draft');
        composer().props.onAttachmentsAdded([
          { name: 'notes.txt', size: 1, type: 'text/plain', slice: () => new Blob(['a']) },
        ]);
        composer().props.onComposerFocusChange(true);
      });
      const attachments = () => composer().props.attachmentRowItems.map((item: { label: string }) => item.label);
      expect(attachments()).toContain('notes.txt');
      expect(handlers.activeComposer!(hostRequest('activeComposer'))).toEqual(sessionRef);

      const pageComposer = composer();
      await screen.pressByTestIdAsync('open-dock');
      expect(composer()).toBe(pageComposer);
      expect(composer().props.value.getPrompt()).toBe('Keep this Session draft');
      expect(attachments()).toContain('notes.txt');
      expect(handlers.activeComposer!(hostRequest('activeComposer'))).toBeNull();

      await screen.pressByTestIdAsync('fold-dock');
      expect(composer().props.value.getPrompt()).toBe('Keep this Session draft');
      expect(attachments()).toContain('notes.txt');
      expect(readComposerPresentationSnapshot(sessionRef)?.state.focused).toBe(false);
    } finally {
      handlers.dispose();
      await screen.unmount();
      featureEnabledState['attachments.uploads'] = oldUploads;
    }
  });

  it('refuses semantic focus while the mounted surface is not focused', async () => {
    const focusVisualInput = vi.fn();
    const screen = await renderSessionSurface({ surfaceFocused: true });
    await renderer.act(async () => {
      screen.tree.findByType('AgentInput' as any).props.onComposerFocusRequestChange(focusVisualInput);
    });

    const handlers = createForeignSurfaceHandlers();
    expect(handlers.focusComposer!(hostRequest('focusComposer', { ref: sessionRef })))
      .toEqual({ status: 'focused' });
    expect(focusVisualInput).toHaveBeenCalledTimes(1);

    await screen.update(surfaceElement({ surfaceFocused: false }));

    expect(handlers.focusComposer!(hostRequest('focusComposer', { ref: sessionRef })))
      .not.toEqual({ status: 'focused' });
    expect(focusVisualInput).toHaveBeenCalledTimes(1);
    handlers.dispose();
    await screen.unmount();
  });
});
