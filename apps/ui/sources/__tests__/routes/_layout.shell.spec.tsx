import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { installRootLayoutFixture } from './_layout.init.fixture';

describe('app/_layout shell navigation and Inbox', () => {
    const fixture = installRootLayoutFixture();
    const { options, bootCredentialsState, shellChromeState } = fixture;

    it('shows a person-handled original question once in the shell Inbox and removes it on owner settlement', async () => {
        bootCredentialsState.authenticated = true;
        // WorkspaceProvider owns web destinations; this fixture injects Inbox through the native Expo stack.
        options.mockedPlatformOS = 'android';
        shellChromeState.isTablet = false;
        await fixture.prepareRootFixture();
        const { installDisconnectedServerSocketBoundary, configureConnectedServerSocketBoundary } = await import('@/dev/testkit/harness/serverAccountConnectionHarness');
        installDisconnectedServerSocketBoundary(configureConnectedServerSocketBoundary);
        const [{ createSessionFixture, createSessionViewerFixture, createPlainSessionByIdResponseFixture },
            { createSessionListSourceFixture }, { createRootLayoutFeaturesResponse }, { tryWriteServerEnabledBitInPlace },
            { InboxModelProvider, useInboxModel }, { publishHomeAccountChange }] = await Promise.all([
            import('@/dev/testkit/fixtures/sessionFixtures'),
            import('@/dev/testkit/harness/sessionReadBatchHttpBoundary'),
            import('@/dev/testkit/fixtures/featureFixtures'),
            import('@happier-dev/protocol/features/serverEnabledBit'),
            import('@/hooks/inbox/useInboxModel'),
            import('@/sync/runtime/orchestration/homeAccountChange'),
        ]);
        const features = createRootLayoutFeaturesResponse();
        expect(tryWriteServerEnabledBitInPlace(features, 'sessions.filteredListing', true)).toBe(true);
        const { primeServerFeaturesSnapshot } = await import('@/sync/api/capabilities/serverFeaturesClient');
        primeServerFeaturesSnapshot({ serverId: fixture.homeId, snapshot: { status: 'ready', features } });
        fixture.homes.answer(fixture.homeId, '/v1/features', { body: features });
        fixture.homes.answer(fixture.homeId, '/v1/features/authenticated', { body: features });
        fixture.homes.answer(fixture.homeId, '/v2/sessions', { body: { sessions: [], hasNext: false, nextCursor: null } });
        fixture.homes.answer(fixture.homeId, '/v2/sessions/active', { body: { sessions: [], hasNext: false, nextCursor: null } });
        const requestId = 'original-worker-question';
        const worker = createSessionFixture({ id: 'inbox-worker', serverId: fixture.homeId, encryptionMode: 'plain',
            active: true, activeAt: Date.now(), updatedAt: Date.now(), manager: { sessionId: 'manager' },
            ownerAccountId: 'root-layout-account', latestTurnStatus: 'waiting',
            pendingPermissionRequestCount: 0, pendingUserActionRequestCount: 1,
            viewer: createSessionViewerFixture({ relevance: { relevant: true, reasons: ['owned_by_me'] },
                attention: { needsAttention: true, reasons: ['user_action_required'], primary: 'user_action_required', presentation: 'full' } }),
            agentState: { requests: { [requestId]: { kind: 'user_action', tool: 'AskUserQuestion',
                arguments: { questions: [{ question: 'Which region?' }] }, createdAt: Date.now(),
                questionV1: { mode: 'wait', type: 'decision', lasting: false }, currentHandler: { kind: 'person' } } } } });
        let current = worker;
        const wire = () => ({ ...createPlainSessionByIdResponseFixture(current).session,
            ownerAccountId: current.ownerAccountId, viewer: current.viewer });
        fixture.homes.answer(fixture.homeId, '/v2/sessions/query', { select: () => ({ body: createSessionListSourceFixture({
            sessions: [wire()], hasNext: false, nextCursor: null, attentionHasNext: false, attentionNextCursor: null,
        }) }) });
        fixture.homes.answer(fixture.homeId, `/v2/sessions/${worker.id}`, { select: () => ({ body: { session: wire() } }) });
        fixture.homes.answer(fixture.homeId, `/v1/sessions/${worker.id}/messages`, { body: { messages: [], hasMore: false, nextAfterSeq: null } });
        let inbox: ReturnType<typeof useInboxModel> | null = null;
        function Probe() { inbox = useInboxModel(); return null; }
        options.shellRouteProbe = () => React.createElement(InboxModelProvider, null, React.createElement(Probe));
        await fixture.renderSettledRootLayout();
        const ownRows = () => inbox?.items.filter(item => item.focus.kind === 'session' && item.focus.id === worker.id);
        await vi.waitFor(() => expect(ownRows(), JSON.stringify({
            membership: inbox?.source.personalSessionListMembershipByServerId,
            queries: Object.fromEntries(Object.entries(inbox?.source.personalSessionListQueryStatesByServerId ?? {}).map(([id, value]) =>
                [id, { phase: value?.phase, reason: value?.failureReason, code: value?.failureCode }])),
            calls: fixture.homes.requests.filter(request => request.path.includes('sessions')).map(request => request.path),
        })).toEqual([expect.objectContaining({ view: 'needs_you', type: 'decision',
            question: expect.objectContaining({ requestId, currentHandler: { kind: 'person' } }),
            focus: { kind: 'session', id: worker.id, serverId: 'srv_root_layout' },
        })]));
        const queryReads = () => fixture.homes.requests.filter(request => request.path === '/v2/sessions/query').length;
        const before = queryReads();
        const { act, flushHookEffects } = await import('@/dev/testkit');
        const { resolveServerProfileScopeIdForIdentifier } = await import('@/sync/domains/server/serverProfiles');
        const sourceHomeId = resolveServerProfileScopeIdForIdentifier(fixture.homeId);
        await act(async () => {
            // Mirror the socket owner's accounting-only wake: it cannot move a Session corpus.
            for (let index = 0; index < 100; index++) publishHomeAccountChange(sourceHomeId, [], {
                usageQueryAffects: true, accountSettingsAffects: false, profileCatalogAffects: false, sessionListQueryAffects: false,
            });
        });
        await flushHookEffects();
        expect(queryReads()).toBe(before);
        expect(ownRows()).toHaveLength(1);
        current = createSessionFixture({ ...worker, agentStateVersion: worker.agentStateVersion + 1,
            seq: worker.seq + 1, updatedAt: Date.now(), pendingRequestObservedAt: Date.now(),
            pendingUserActionRequestCount: 0, latestTurnStatus: 'completed', latestTurnStatusObservedAt: Date.now(), agentState: { requests: {}, completedRequests: {
                [requestId]: { ...worker.agentState!.requests![requestId]!, status: 'approved', completedAt: Date.now() },
            } }, viewer: createSessionViewerFixture({ relevance: worker.viewer!.relevance }) });
        await act(async () => publishHomeAccountChange(sourceHomeId, [worker.id], { changeKinds: ['session'], sessionListQueryAffects: true }));
        await vi.waitFor(() => expect(queryReads()).toBeGreaterThan(before));
        await vi.waitFor(() => expect(ownRows()).toEqual([]));
    });

    it('publishes the Sessions tab to the Agent UI context on the phone shell', async () => {
        options.mockedPlatformOS = 'android';
        shellChromeState.isTablet = false;
        const screen = await fixture.renderSettledRootLayout();

        const { readCurrentUiContextActionReader } = await import('@/components/appShell/currentUiContext/currentUiContextActionRuntime');
        const reader = readCurrentUiContextActionReader({ surface: 'ui', signal: new AbortController().signal });
        expect(reader?.readCurrentUiContext()?.navigation).toEqual(expect.objectContaining({ screen: 'tab.sessions' }));
        expect(screen.findAllByType(fixture.components.RealtimeProvider)).toHaveLength(1);
    });

    for (const platform of ['web', 'ios', 'android'] as const) {
        it(`keeps voice dormant until demanded beneath the one AppShell current UI provider on ${platform}`, async () => {
            options.mockedPlatformOS = platform;
            const screen = await fixture.renderSettledRootLayout();

            const currentUiProvider = screen.findByType(fixture.components.CurrentUiContextProvider);
            expect(currentUiProvider.findAllByType(fixture.components.RealtimeProvider)).toHaveLength(1);
            expect(currentUiProvider.findAllByType(fixture.components.VoiceSessionRuntimeHost)).toHaveLength(1);
            expect(currentUiProvider.findAllByType(fixture.components.VoiceSessionRuntime)).toHaveLength(0);

            const { acquireVoiceProviderRuntimeDemand } = await import('@/voice/session/voiceProviderRuntimeDemand');
            const abort = new AbortController();
            try {
                await React.act(async () => {
                    acquireVoiceProviderRuntimeDemand('test.voice/root-layout', abort.signal);
                });
                await vi.waitFor(() => {
                    expect(currentUiProvider.findAllByType(fixture.components.VoiceSessionRuntime)).toHaveLength(1);
                });
            } finally {
                await React.act(async () => { abort.abort(); });
            }
        });
    }

    it('publishes the pre-auth root current UI context without an authenticated reverse Action runtime', async () => {
        const screen = await fixture.renderSettledRootLayout();

        const { readCurrentUiContextActionReader } = await import('@/components/appShell/currentUiContext/currentUiContextActionRuntime');
        const reader = readCurrentUiContextActionReader({ surface: 'ui', signal: new AbortController().signal });
        expect(reader?.readCurrentUiContext()).toEqual(expect.objectContaining({
            navigation: { area: 'app', presentation: 'screen', screen: 'home', title: 'common.home' },
            commands: [],
        }));
        const currentUiProvider = screen.findByType(fixture.components.CurrentUiContextProvider);
        expect(currentUiProvider.findAllByType(fixture.components.ClientActionReverseRuntime)).toHaveLength(0);
    });

    it('wraps the provider stack with AppCrashRecoveryBoundary', async () => {
        options.mockedPlatformOS = 'ios';
        const screen = await fixture.renderSettledRootLayout();

        expect(screen.findAllByType(fixture.components.AppCrashRecoveryBoundary)[0] ?? null).toBeTruthy();
    });

    it('mounts favicon permission signaling inside AppCrashRecoveryBoundary for ordinary routes', async () => {
        options.mockedPlatformOS = 'ios';
        options.mockedPathname = '/';
        const screen = await fixture.renderSettledRootLayout();

        const boundary = screen.findAllByType(fixture.components.AppCrashRecoveryBoundary)[0] ?? null;
        expect(boundary).toBeTruthy();
        expect(boundary!.findAllByType(fixture.components.FaviconPermissionIndicator)).toHaveLength(1);
    });

    it('keeps the shell navigator mounted while hiding the shell Updates entry for terminal-connect routes', async () => {
        options.mockedPathname = '/terminal/connect';
        const screen = await fixture.renderSettledRootLayout();

        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
        expect(screen.findAllByType(fixture.components.UpdatesEntry)).toHaveLength(0);
        expect(screen.findAllByType(fixture.components.FaviconPermissionIndicator)).toHaveLength(0);
    });

    it('adds no floating update chrome on ordinary routes and computes the one shared Updates summary', async () => {
        options.mockedPathname = '/';
        const screen = await fixture.renderSettledRootLayout();

        expect(screen.findAllByType(fixture.components.SidebarNavigator)).toHaveLength(1);
        expect(screen.findAllByType(fixture.components.UpdatesEntry)).toHaveLength(0);
        expect(screen.findAllByType(fixture.components.UpdatesSummaryProvider)).toHaveLength(1);
    });
});
