/**
 * @vitest-environment jsdom
 */
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Socket } from 'socket.io-client';
import { AccountSettingsV2GetResponseSchema } from '@happier-dev/protocol/account/settings/accountSettingsApiV2';
import { projectSessionAccessCapabilitiesV1, type SessionEffectiveAccessV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { SessionOrganizationSnapshotResponseSchema } from '@happier-dev/protocol/sessions/organization/snapshot';
import { SESSION_ORGANIZATION_SNAPSHOT_VERSION } from '@happier-dev/protocol/sessions/organization/constants';
import { normalizeSessionListFilterV1 } from '@happier-dev/protocol/sessions/listFilter/sessionListFilterV1';
import { finishLaunchCurtain, holdLaunchCurtain, useLaunchCurtainState } from '@/boot/launchCurtain';
import { useSessionListViewFilterController } from '@/components/sessions/shell/search/useSessionListViewFilterController';
import { useSessionListPaneProjection } from '@/components/sessions/shell/useSessionListPaneProjection';
import { useAccountInventoryDemand } from '@/sync/domains/state/storage';
import { selectCollectionSpace } from '@/sync/domains/session/listing/sessionListSpaces';

import {
    createPlainSessionCurrentProjectionRecordFixture,
    createSessionFixture,
    createSessionOwnerViewerFixture,
} from '@/dev/testkit/fixtures/sessionFixtures';
import { createRootLayoutFeaturesResponse } from '@/dev/testkit/fixtures/featureFixtures';
import { createEmptyAccountBootstrapHttpResponse } from '@/dev/testkit/fixtures/accountBootstrapHttpBoundary';
import { createPlainAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { initializeRealAppRuntimeForTests } from '@/dev/testkit/harness/realAppRuntimeHarness';
import { configureConnectedServerSocketBoundary, installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { getServerFeaturesSnapshot } from '@/sync/api/capabilities/serverFeaturesClient';
import { storage } from '@/sync/domains/state/storageStore';
import { sync } from '@/sync/sync';
import {
    ActivityPersonalSessionMembershipProvider,
    useActivityPersonalSessionMembership,
    type ActivityPersonalSessionMembership,
} from '@/activity/source/activityPersonalSessionMembership';

// Each cold load is a fresh Home, so no features snapshot or list state carries over between loads.
let homeUrl = '';
let coldLoads = 0;
const features = createRootLayoutFeaturesResponse({ features: {
    sessions: { enabled: true, filteredListing: { enabled: true } },
    workflows: { enabled: false }, automations: { enabled: false },
    social: { friends: { enabled: false } },
    encryption: { plaintextStorage: { enabled: true } },
} });

/**
 * One Home's Sessions as its server would rank them (newest first). The ordinary GET
 * sees owner-or-direct rows; the personal query sees `my_work` over effective access,
 * where newer Team-shared rows displace the oldest owned rows from page one.
 */
const OWNED = Array.from({ length: 55 }, (_, index) => `owned-${String(index).padStart(2, '0')}`);
const OWNER_VIEWER = createSessionOwnerViewerFixture(createSessionFixture({ id: 'viewer-template' }));
const recipientAccess = (level: 'view' | 'edit', sources: SessionEffectiveAccessV1['sources']): SessionEffectiveAccessV1 => ({
    v: 1, level, sources,
    capabilities: projectSessionAccessCapabilitiesV1({ owner: false,
        grants: [{ accessLevel: level, canApprovePermissions: false }] }),
});

function row(id: string, activity: number, overrides: Readonly<{ effectiveAccess?: SessionEffectiveAccessV1; archivedAt?: number }> = {}) {
    const record = createPlainSessionCurrentProjectionRecordFixture({ id, createdAt: activity, updatedAt: activity,
        activeAt: activity, archivedAt: overrides.archivedAt ?? null, metadata: { path: "/workspace", host: "host", name: `Session ${id}` } });
    if (!overrides.effectiveAccess) return { ...record, viewer: OWNER_VIEWER };
    // A recipient reads the shared projection only; the owner-private envelope is never sent to it.
    const { ownerMetadata: _ownerMetadata, ...shared } = record;
    return { ...shared, effectiveAccess: overrides.effectiveAccess, viewer: OWNER_VIEWER,
        share: { accessLevel: overrides.effectiveAccess.level === 'edit' ? 'edit' : 'view', canApprovePermissions: false } };
}

const owned = OWNED.map((id, index) => row(id, 100_000 - index));
const direct = row('direct-share', 197_000, { effectiveAccess: recipientAccess('view', [{ kind: 'direct', shareId: 'share-direct' }]) });
// Directly shared and Team-shared: each reader projects its own access facts for the same Session.
const bothOrdinary = row('direct-and-team', 198_000, { effectiveAccess: recipientAccess('view', [{ kind: 'direct', shareId: 'share-both' }]) });
const bothQuery = row('direct-and-team', 198_000, { effectiveAccess: recipientAccess('edit', [
    { kind: 'direct', shareId: 'share-both' }, { kind: 'team', teamId: 'team-1', requiredByTeamPolicy: false }]) });
const teamFollowed = row('team-followed', 200_000, { effectiveAccess: recipientAccess('view', [{ kind: 'team', teamId: 'team-1', requiredByTeamPolicy: false }]) });
const teamMentioned = row('team-mentioned', 199_000, { effectiveAccess: recipientAccess('view', [{ kind: 'team', teamId: 'team-1', requiredByTeamPolicy: false }]) });
const pinnedOld = owned[54]!;
const activeOld = { ...owned[53]!, active: true };

// Page one of each reader, including the pinned row each initial page adds.
const ORDINARY_PAGE = {
    sessions: [bothOrdinary, direct, ...owned.slice(0, 48), pinnedOld],
    observationCursor: 7, nextCursor: 'ordinary-page-2', hasNext: true,
    attentionNextCursor: null, attentionHasNext: false,
};
const QUERY_PAGE = {
    sessions: [teamFollowed, teamMentioned, bothQuery, direct, ...owned.slice(0, 46), pinnedOld],
    nextCursor: 'query-page-2', hasNext: true, attentionNextCursor: null, attentionHasNext: false,
};

const accountId = 'cold-page-one';
const spaceId = 'saved-space';
const spaceTagId = 'manual-member';
const spaceRow = row('space-only', 200_500);
const retainedSpaceSessionId = OWNED[0];
let savedSpaceSettings: Record<string, unknown> | null = null;
let heldSpacePage: ReturnType<typeof createDeferred<void>> | null = null;
let advertiseOrdinaryPage: boolean | 'active' = false;
let standaloneActiveReads = 0;
let changesCursorReads = 0;
const listReads: string[] = [];
let heldBoot: Readonly<{
    cursor: ReturnType<typeof createDeferred<void>>;
    settings: Readonly<{
        started: ReturnType<typeof createDeferred<void>>;
        response: ReturnType<typeof createDeferred<void>>;
    }> | null;
    firstPage: ReturnType<typeof createDeferred<void>>;
    replacement: ReturnType<typeof createDeferred<void>>;
}> | null = null;

/** The server's rule: an ordinary row identical to the query row of the same Session is sent once. */
function carryOrdinaryPage(includeActive: boolean) {
    const queryRows = new Map(QUERY_PAGE.sessions.map(session => [session.id, JSON.stringify(session)]));
    const { sessions: ordinaryRows, ...members } = ORDINARY_PAGE;
    const sessions = includeActive ? [activeOld, ...ordinaryRows] : ordinaryRows;
    return { ...QUERY_PAGE, ordinary: { ...members, ...(includeActive ? { includedActive: true } : {}),
        sessionIds: sessions.map(session => session.id),
        sessions: sessions.filter(session => queryRows.get(session.id) !== JSON.stringify(session)) } };
}

async function respond(url: Parameters<typeof fetch>[0], init?: RequestInit) {
    const target = new URL(String(url));
    if (target.origin !== homeUrl) throw new Error('Unexpected Home');
    if (target.pathname === '/v2/sessions/read-batch') return null;
    if (target.pathname === '/health' || target.pathname === '/v1/auth/ping') return Response.json({});
    if (target.pathname === '/v1/features' || target.pathname === '/v1/features/authenticated') return Response.json({
        ...features, features: { ...features.features, sessions: { ...features.features.sessions,
            filteredListing: { ...(advertiseOrdinaryPage === 'active' ? { ordinaryPageIncludesActive: true } : {}),
                enabled: true, membershipSelectorVersion: 1,
                ...(advertiseOrdinaryPage ? { ordinaryPageVersion: 1 } : {}) } } },
    });
    if (target.pathname === '/v1/account/profile') return Response.json({ id: accountId });
    if (target.pathname === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 1 });
    if (target.pathname === '/v1/account/encryption/currentness') return Response.json(createPlainAccountEncryptionCurrentnessFixture());
    if (target.pathname === '/v2/account/settings') {
        if (heldBoot?.settings) {
            heldBoot.settings.started.resolve();
            await heldBoot.settings.response.promise;
        }
        return Response.json(AccountSettingsV2GetResponseSchema.parse({
            content: { t: 'plain', v: savedSpaceSettings ?? {} }, version: 1,
        }));
    }
    if (target.pathname === '/v2/cursor') {
        changesCursorReads++;
        await heldBoot?.cursor.promise;
        return Response.json({ cursor: 0, changesFloor: 0 });
    }
    if (target.pathname === '/v2/session-organization') return Response.json(SessionOrganizationSnapshotResponseSchema.parse({
        snapshot: { schemaVersion: SESSION_ORGANIZATION_SNAPSHOT_VERSION, version: 0, pins: [], folders: [],
            folderAssignments: [],
            tags: savedSpaceSettings ? [{
                tagId: spaceTagId, tagKey: spaceTagId, sortKey: null, display: { t: 'plain', v: { label: 'Member' } },
                archivedAt: null, createdAt: 1, updatedAt: 1,
            }] : [],
            tagAssignments: savedSpaceSettings ? [retainedSpaceSessionId, spaceRow.id].map(sessionId => ({
                sessionId, tagIds: [spaceTagId],
            })) : [],
            orderEntries: [], labels: [] },
    }));
    if (target.pathname === '/v1/machines') return Response.json([]);
    if (target.pathname === '/v2/sessions/active') {
        standaloneActiveReads++;
        return Response.json({
            sessions: [activeOld], nextCursor: null, hasNext: false, attentionNextCursor: null, attentionHasNext: false,
        });
    }
    if (target.pathname === '/v2/sessions/query') {
        const body = JSON.parse(String(init?.body)) as { cursor?: string; ordinaryPage?: { includeActive?: true }; membership?: unknown };
        if (body.cursor) throw new Error('Cold load must not page the query');
        if (body.membership) {
            listReads.push('POST /v2/sessions/query+membership');
            expect(body.membership).toMatchObject({ mode: 'manual_only', tagIds: [spaceTagId] });
            await heldSpacePage?.promise;
            return Response.json({ sessions: [{ ...spaceRow, viewer: { ...spaceRow.viewer, tagIds: [spaceTagId] } }],
                nextCursor: null, hasNext: false, attentionNextCursor: null, attentionHasNext: false });
        }
        listReads.push(body.ordinaryPage ? 'POST /v2/sessions/query+ordinary' : 'POST /v2/sessions/query');
        if (heldBoot) await (listReads.length === 1 ? heldBoot.firstPage : heldBoot.replacement).promise;
        return Response.json(body.ordinaryPage ? carryOrdinaryPage(body.ordinaryPage.includeActive === true) : QUERY_PAGE);
    }
    if (target.pathname === '/v2/sessions') {
        if (target.searchParams.get('cursor')) throw new Error('Cold load must not page the ordinary list');
        listReads.push('GET /v2/sessions');
        return Response.json(ORDINARY_PAGE);
    }
    return createEmptyAccountBootstrapHttpResponse(target.pathname, init) ?? new Response('{}', { status: 404 });
}

type ColdLoadResult = Readonly<{
    listReads: readonly string[];
    standaloneActiveReads: number;
    changesCursorReads: number;
    ordinaryMembership: readonly string[] | undefined;
    activityMembership: readonly string[] | undefined;
    frontier: unknown;
    rows: Record<string, unknown>;
    visibleQueryPageCommits: readonly string[];
    readsBeforeUsableHome?: readonly string[];
    spacePhase?: string;
    firstVisibleSpaceRows?: readonly (string | null)[];
}>;

let dispose: (() => Promise<void>) | null = null;

/** The app's cold load on one Home: Sync's restore plus the personal list a mounted Activity surface reads. */
async function coldLoad(advertise: boolean | 'active', holdResponses: boolean | 'settings' = false, withSavedSpace = false): Promise<ColdLoadResult> {
    const boot = holdResponses ? {
        cursor: createDeferred<void>(),
        settings: holdResponses === 'settings' ? { started: createDeferred<void>(), response: createDeferred<void>() } : null,
        firstPage: createDeferred<void>(), replacement: createDeferred<void>(),
    } : null;
    heldBoot = boot;
    advertiseOrdinaryPage = advertise;
    homeUrl = `https://cold-page-one-${++coldLoads}.test`;
    listReads.length = 0;
    standaloneActiveReads = 0;
    changesCursorReads = 0;
    storage.setState(storage.getInitialState(), true);
    const connected = new Promise<void>((resolve) => {
        installDisconnectedServerSocketBoundary((socket) => {
            vi.spyOn(socket, 'connect').mockImplementation(() => {
                socket.connected = true;
                for (const listener of socket.listeners('connect')) listener();
                resolve();
                return socket;
            });
        });
    });
    const connection = await restoreServerAccountForTest({ serverUrl: homeUrl, accountId, request: respond });
    await connected;
    const serverId = connection.home.id;
    let releaseLaunch: (() => void) | undefined;
    const spacePage = withSavedSpace ? createDeferred<void>() : null;
    heldSpacePage = spacePage;
    if (withSavedSpace) {
        document.documentElement.classList.add('launch-planet');
        releaseLaunch = holdLaunchCurtain();
        selectCollectionSpace({ serverId, accountId }, 'sessionWork', spaceId);
        savedSpaceSettings = { collectionSpacesEnabled: true, sessionSpacesEnabled: true, collectionSpacesV1: {
            v: 1, spaces: [{ entityKind: 'sessionWork', id: spaceId, name: 'Saved space',
                icon: { kind: 'icon', name: 'filter' },
                filter: normalizeSessionListFilterV1({ homeServerIds: [serverId], scope: 'all_accessible', show: ['sessions'] }),
                includeNeedsYouEverywhere: false,
                membership: { mode: 'manual_only', tags: [{ serverId, accountId, tagId: spaceTagId }] } }],
        } };
    }
    const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const membership: { current: ActivityPersonalSessionMembership | null } = { current: null };
    const visibleQueryPageCommits: string[] = [];
    function Observer() {
        useAccountInventoryDemand(['sessions']);
        membership.current = useActivityPersonalSessionMembership();
        return <ul>{membership.current.membershipByServerId[serverId]?.map(id => <li key={id}>{id}</li>)}</ul>;
    }
    let spaceQueryKey: string | undefined;
    let spacePhase: string | undefined;
    function SavedSpacePane() {
        const curtain = useLaunchCurtainState();
        const controller = useSessionListViewFilterController('active', undefined, undefined, {
            holdSpaceQuery: curtain !== 'gone',
        });
        const home = controller.queryHomes[0];
        spaceQueryKey = controller.activeSpace?.id === spaceId && home?.query.membership ? home.queryKey : undefined;
        const pane = useSessionListPaneProjection('persisted', controller);
        spacePhase = pane.query?.statesByServerId[serverId]?.phase;
        return <ol>{pane.visibleSessionListIndex?.map(item => item.type === 'session'
            ? <li key={item.sessionId}>{item.sessionId}</li>
            : null)}</ol>;
    }
    let firstVisibleSpaceRows: readonly (string | null)[] | undefined;
    const readSpaceRows = () => Array.from(container.querySelectorAll('ol li'), row => row.textContent);
    function onCommit() {
        if (spacePage && !document.documentElement.classList.contains('launch-planet')) {
            firstVisibleSpaceRows ??= readSpaceRows();
        }
        const phase = membership.current?.statesByServerId[serverId]?.phase;
        if (phase && container.querySelector('ul li')) visibleQueryPageCommits.push(phase);
    }
    dispose = async () => {
        await act(async () => {
            root.unmount();
            boot?.cursor.resolve();
            boot?.settings?.response.resolve();
            boot?.firstPage.resolve();
            boot?.replacement.resolve();
            spacePage?.resolve();
        });
        if (releaseLaunch) {
            finishLaunchCurtain();
            releaseLaunch();
        }
        savedSpaceSettings = null;
        heldSpacePage = null;
        heldBoot = null;
        container.remove();
        actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
        await connection.dispose();
        storage.setState(storage.getInitialState(), true);
        vi.restoreAllMocks();
        dispose = null;
    };
    if (boot?.settings) {
        const snapshot = await getServerFeaturesSnapshot({ serverId, force: true });
        expect(snapshot.status).toBe('ready');
    }
    await act(async () => root.render(
        <React.Profiler id="cold-session-list" onRender={onCommit}>
            <ActivityPersonalSessionMembershipProvider enabled><Observer /></ActivityPersonalSessionMembershipProvider>
            {withSavedSpace && <SavedSpacePane />}
        </React.Profiler>,
    ));
    if (boot) {
        await vi.waitFor(async () => {
            await act(async () => {});
            expect(membership.current?.statesByServerId[serverId]).toMatchObject({ phase: 'loading' });
            expect(storage.getState().isDataReady).toBe(false);
            expect(listReads).toHaveLength(0);
        });
        await act(async () => boot.cursor.resolve());
        if (boot.settings) {
            await boot.settings.started.promise;
            await vi.waitFor(() => expect(listReads).toEqual(['POST /v2/sessions/query+ordinary']));
        } else {
            await vi.waitFor(() => expect(listReads[0]).toBe('POST /v2/sessions/query+ordinary'));
        }
        await act(async () => boot.firstPage.resolve());
        if (boot.settings) {
            expect(container.querySelector('ul li')).toBeNull();
            expect(storage.getState().ordinarySessionListMembershipByServerId[serverId]).toBeUndefined();
            expect(storage.getState().sessionListRowsByServerId[serverId] ?? {}).toEqual({});
            const settings = boot.settings;
            await act(async () => settings.response.resolve());
        }
    }
    await vi.waitFor(async () => {
        await act(async () => {});
        if (boot) {
            expect(Array.from(container.querySelectorAll('ul li'), row => row.textContent)).toEqual(QUERY_PAGE.sessions.map(row => row.id));
        } else {
            expect(membership.current?.statesByServerId[serverId]).toMatchObject({ phase: 'ready' });
        }
        expect(storage.getState().ordinarySessionListMembershipByServerId[serverId]?.length).toBeGreaterThan(0);
        expect(sync.readOrdinarySessionListLifecycle().fetchInFlight).toBe(false);
    });
    let readsBeforeUsableHome: string[] | undefined;
    if (spacePage) {
        expect(readSpaceRows()).toEqual([]);
        const queryKey = spaceQueryKey;
        if (!queryKey) throw new Error('Saved Space did not resolve to a membership query');
        await act(async () => storage.getState().commitSessionListQueryMembership(queryKey, {
            serverId,
            accountId,
            sessionIds: [retainedSpaceSessionId],
            lastKnown: true,
        }));
        await vi.waitFor(async () => {
            await act(async () => {});
            expect(readSpaceRows()).toEqual([retainedSpaceSessionId]);
        });
        readsBeforeUsableHome = [...listReads];
        await act(async () => finishLaunchCurtain());
        await act(async () => spacePage.resolve());
        await vi.waitFor(async () => {
            await act(async () => {});
            expect(readSpaceRows()).toEqual([spaceRow.id]);
        });
    }
    const ids = new Set([activeOld, ...ORDINARY_PAGE.sessions, ...QUERY_PAGE.sessions].map(session => session.id));
    const rows = storage.getState().sessionListRowsByServerId[serverId] ?? {};
    const result: ColdLoadResult = {
        listReads: [...listReads],
        standaloneActiveReads,
        changesCursorReads,
        visibleQueryPageCommits,
        readsBeforeUsableHome,
        spacePhase,
        firstVisibleSpaceRows,
        ordinaryMembership: storage.getState().ordinarySessionListMembershipByServerId[serverId],
        activityMembership: membership.current?.membershipByServerId[serverId],
        frontier: sync.readOrdinarySessionListLifecycle().frontier,
        // Every field of every row; only the per-load Home identity is set aside.
        rows: JSON.parse(JSON.stringify(Object.fromEntries([...ids].map(id => [id, rows[id]])),
            (key, value: unknown) => key === 'serverId' && value === serverId ? 'HOME' : value)) as Record<string, unknown>,
    };
    await dispose();
    return result;
}

describe('cold Session-list page one', () => {
    beforeAll(async () => {
        vi.stubGlobal('__DEV__', true);
        vi.stubGlobal('self', globalThis);
        await initializeRealAppRuntimeForTests();
    });
    afterEach(async () => { await dispose?.(); });

    it.each([1, 10, 50])('publishes %i missing pinned Sessions together before the mounted Home is usable', async count => {
        const records = Array.from({ length: count }, (_, index) => row(`fallback-${index}`, 200_000 - index));
        const ids = records.map(record => record.id);
        const firstRow = row('visible-page-row', 100_000);
        const pins = ids.map((sessionId, index) => ({
            sessionId, sortKey: String(index).padStart(2, '0'), pinnedAt: index + 1, listPinned: true, railPinned: false,
        }));
        const organization = SessionOrganizationSnapshotResponseSchema.parse({
            snapshot: { schemaVersion: SESSION_ORGANIZATION_SNAPSHOT_VERSION, version: 1, pins,
                folders: [], folderAssignments: [], tags: [], tagAssignments: [], orderEntries: [], labels: [] },
        });
        const openCursor = createDeferred<void>();
        const releaseFallback = createDeferred<void>();
        const fallbackRequested = createDeferred<void>();
        storage.setState(storage.getInitialState(), true);
        const connection = await restoreServerAccountForTest({
            serverUrl: `https://cold-fallback-${count}.test`, accountId, configureSocket: configureConnectedServerSocketBoundary,
            request: async (input, init) => {
                const { pathname } = new URL(String(input));
                if (pathname === '/v2/cursor') await openCursor.promise;
                if (pathname === '/v1/account/profile') return Response.json({ id: accountId });
                if (pathname === '/v1/account/encryption') return Response.json({ mode: 'plain', updatedAt: 1 });
                if (pathname === '/v1/account/encryption/currentness') return Response.json(createPlainAccountEncryptionCurrentnessFixture());
                if (pathname === '/v2/account/settings') return Response.json({ content: { t: 'plain', v: {} }, version: 1 });
                if (pathname === '/v2/session-organization') return Response.json(organization);
                if (pathname === '/v2/sessions') {
                    return Response.json({ sessions: [firstRow], observationCursor: 0, hasNext: false, nextCursor: null });
                }
                const record = records.find(record => pathname === `/v2/sessions/${record.id}`);
                if (record) {
                    fallbackRequested.resolve();
                    await releaseFallback.promise;
                    return Response.json({ session: record });
                }
                return createEmptyAccountBootstrapHttpResponse(pathname, init);
            },
        });
        const serverId = connection.home.id;
        const container = document.createElement('div');
        const root = createRoot(container);
        document.body.appendChild(container);
        const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
        const previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
        actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
        const readRows = () => storage.getState().sessionListRowsByServerId[serverId];
        const readReady = () => storage.getState().isDataReady;
        const publications: string[][] = [];
        const readHydratedIds = (state: ReturnType<typeof storage.getState>) => ids.filter(id => state.sessions[id]);
        const stop = storage.subscribe((next, previous) => {
            if (next.sessions !== previous.sessions) {
                const hydrated = readHydratedIds(next);
                if (hydrated.length !== readHydratedIds(previous).length) publications.push(hydrated);
            }
        });
        let commits = 0;
        let usableCommit: number | undefined;
        function HomeRows() {
            useAccountInventoryDemand(['sessions']);
            const rows = React.useSyncExternalStore(storage.subscribe, readRows);
            const ready = React.useSyncExternalStore(storage.subscribe, readReady);
            const usable = ready && Boolean(rows?.[firstRow.id]?.metadata?.name)
                && ids.every(id => Boolean(rows?.[id]?.metadata?.name));
            return <div data-usable={usable}><ul>{[firstRow.id, ...ids].flatMap(id => {
                const name = rows?.[id]?.metadata?.name;
                return name ? [<li key={id}>{name}</li>] : [];
            })}</ul></div>;
        }
        dispose = async () => {
            stop();
            await act(async () => {
                root.unmount();
                openCursor.resolve();
                releaseFallback.resolve();
            });
            container.remove();
            actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
            await connection.dispose();
            storage.setState(storage.getInitialState(), true);
            dispose = null;
        };

        await act(async () => {
            root.render(<React.Profiler id="cold-fallback-home" onRender={() => {
                commits++;
                if (container.querySelector('[data-usable="true"]')) usableCommit ??= commits;
            }}><HomeRows /></React.Profiler>);
            openCursor.resolve();
        });
        await fallbackRequested.promise;
        await act(async () => {});
        expect(Array.from(container.querySelectorAll('li'), node => node.textContent)).toEqual([`Session ${firstRow.id}`]);
        expect(usableCommit).toBeUndefined();
        expect(publications).toEqual([]);
        const beforeFallback = commits;
        await act(async () => {
            releaseFallback.resolve();
        });
        await vi.waitFor(async () => {
            await act(async () => {});
            expect(usableCommit).toBeDefined();
        });
        expect(Array.from(container.querySelectorAll('li'), node => node.textContent)).toEqual(
            [firstRow.id, ...ids].map(id => `Session ${id}`));
        expect.soft(usableCommit! - beforeFallback, `root commits while applying ${count} required rows`).toBe(1);
        expect.soft(publications.map(batch => batch.length), `store publications while applying ${count} required rows`).toEqual([count]);
        await dispose();
    });

    it('reads own and Team-shared page one once on a Home that carries the ordinary page', async () => {
        const after = await coldLoad(true);
        expect(after.listReads).toEqual(['POST /v2/sessions/query+ordinary']);
    });

    it('uses the carried active roster without a second HTTP request', async () => {
        const previous = await coldLoad(true);
        expect(previous.standaloneActiveReads).toBe(1);
        const current = await coldLoad('active');
        expect(current.listReads).toEqual(['POST /v2/sessions/query+ordinary']);
        expect(current.standaloneActiveReads).toBe(0);
        expect(current.ordinaryMembership).toContain(activeOld.id);
        expect(current.ordinaryMembership).toContain(pinnedOld.id);
        expect(current.ordinaryMembership?.slice().sort()).toEqual(previous.ordinaryMembership?.slice().sort());
        expect(current.rows).toEqual(previous.rows);
    });

    it('starts one shared page before Settings and publishes both parts after Settings', async () => {
        const observed = await coldLoad(true, 'settings');
        expect(observed.ordinaryMembership).toContain(OWNED[47]);
        expect.soft(observed.changesCursorReads).toBe(1);
        expect({
            reads: observed.listReads,
            firstVisiblePhase: observed.visibleQueryPageCommits[0],
            refreshingCommits: observed.visibleQueryPageCommits.filter(phase => phase === 'refreshing').length,
        }).toEqual({
            reads: ['POST /v2/sessions/query+ordinary'],
            firstVisiblePhase: 'ready',
            refreshingCommits: 0,
        });
    });

    it('reads the personal page once before Home is usable with a saved membership Space', async () => {
        const observed = await coldLoad(true, true, true);
        expect({
            before: observed.readsBeforeUsableHome,
            all: observed.listReads,
            spacePhase: observed.spacePhase,
            firstVisibleSpaceRows: observed.firstVisibleSpaceRows,
        }).toEqual({
            before: ['POST /v2/sessions/query+ordinary'],
            all: ['POST /v2/sessions/query+ordinary', 'POST /v2/sessions/query+membership'],
            spacePhase: 'ready',
            firstVisibleSpaceRows: [retainedSpaceSessionId],
        });
    });

    it('leaves every membership, row, access fact and frontier exactly as the two reads did', async () => {
        const before = await coldLoad(false);
        expect(before.listReads.slice().sort()).toEqual(['GET /v2/sessions', 'POST /v2/sessions/query']);
        const after = await coldLoad(true);
        expect(after.listReads).toEqual(['POST /v2/sessions/query+ordinary']);
        // First-page truncation: the oldest owned rows on the ordinary page are absent from the query page.
        expect(before.ordinaryMembership).toEqual(expect.arrayContaining(['owned-46', 'owned-47', 'direct-and-team']));
        expect(before.activityMembership).not.toContain('owned-47');
        expect(after.ordinaryMembership).toEqual(before.ordinaryMembership);
        expect(after.activityMembership).toEqual(before.activityMembership);
        expect(after.frontier).toEqual(before.frontier);
        expect(after.rows).toEqual(before.rows);
    });
});
