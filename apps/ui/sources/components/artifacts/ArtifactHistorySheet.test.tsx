import * as React from 'react';
import * as ReactNative from 'react-native';
import { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent} from '@happier-dev/protocol/storage/artifactStoredContent';
import { ArtifactReadBatchHttpInputV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { HappierArtifactRevisionList } from '@happier-dev/plugin-ui/presentation';
import { createDeferred, flushHookEffects, renderScreen } from '@/dev/testkit';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { invalidateAccountEncryptionModeCache } from '@/sync/api/account/apiAccountEncryptionMode';
import { retireActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { getStorage } from '@/sync/domains/state/storage';
import type { DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';

const navigation = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit');
    return createExpoRouterMock({ router: { push: navigation.push } }).module;
});
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit');
    return createModalModuleMock({ renderCustomModals: true, confirmResult: true }).module;
});
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock();
});

import { Modal, ModalProvider } from '@/modal';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { ProseDiffViewer } from '@/components/ui/code/diff/prose/ProseDiffViewer';
import { sync } from '@/sync/sync';
import { showArtifactHistorySheet } from './ArtifactHistorySheet';
import { ArtifactEditProposal } from './ArtifactEditProposal';
import { createArtifactActionsClient } from './artifactActionsClient';
import { setActiveServer, getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { ArtifactRevisionListResponseV1Schema } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { DocEditProposalV1Schema } from '@happier-dev/protocol/artifacts/artifactCollaborationV1';
import { createArtifactReadBatchHttpResponse, createArtifactStoreBoundary } from '@/dev/testkit/harness/artifactStoreBoundary';
import { waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { holdNativeConfirmation } from '@/dev/testkit/harness/nativeConfirmation';

const initialState = getStorage().getState();
const artifact: DecryptedArtifact = { id: 'document', title: 'Notes', isDecrypted: true,
    header: { title: 'Notes' }, rawHeader: { title: 'Notes' }, headerVersion: 3, bodyVersion: 3, seq: 3,
    body: 'Current notes', createdAt: 1, updatedAt: 3, ownerAccountId: 'owner', access: 'owner', storageMode: 'plain' };
/** The Home's stored row: only what it keeps, never the App's opened document. */
const storedHead = { id: 'document', headerVersion: 3, bodyVersion: 3, seq: 3, createdAt: 1, updatedAt: 3, ownerAccountId: 'owner', access: 'owner',
    publicAudience: 'none', header: encodePlainArtifactStoredContent({ title: 'Notes' }),
    body: encodePlainArtifactStoredContent({ body: 'Current notes' }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER, encryptionMode: 'plain' };
const revisions = { retentionCount: 10, revisions: [3, 2, 1].map(bodyVersion => ({ bodyVersion,
    body: encodePlainArtifactStoredContent({ body: `Notes ${bodyVersion}` }), createdAt: bodyVersion, sizeBytes: 20 })) };
let disposeHome: (() => Promise<void>) | undefined;
afterEach(async () => {
    await act(async () => {
        Modal.hideAll();
        await disposeHome?.();
        disposeHome = undefined;
        retireActiveServerAccountScopeLifetime();
        invalidateAccountEncryptionModeCache();
        getStorage().setState(initialState, true);
    });
    vi.restoreAllMocks();
    navigation.push.mockClear();
});

type HomesRoute = Parameters<typeof serveActionHomes>[0]['route'];
/** The Home answers its batched head read and its one-revision read from the same rows as its single reads. */
function withArtifactReads(route: HomesRoute): HomesRoute {
    return async request => {
        const revision = /^(.*\/revisions)\/(\d+)$/.exec(request.path);
        if (revision && request.method === 'GET') {
            const listed = await route({ ...request, path: revision[1]! });
            if (!listed?.ok) return listed;
            const row = ArtifactRevisionListResponseV1Schema.parse(await listed.json()).revisions
                .find(candidate => candidate.bodyVersion === Number(revision[2]));
            return row ? Response.json(row) : Response.json({ error: 'Artifact not found' }, { status: 404 });
        }
        if (request.path !== '/v1/artifacts/read') return await route(request);
        const heads = new Map<string, unknown>();
        for (const artifactId of ArtifactReadBatchHttpInputV1Schema.parse(request.body).artifactIds) {
            const head = await route({ ...request, method: 'GET', path: `/v1/artifacts/${artifactId}`, body: undefined });
            if (head?.ok) heads.set(artifactId, await head.json());
        }
        return createArtifactReadBatchHttpResponse(request.body, artifactId => heads.has(artifactId)
            ? { artifactId, ok: true, artifact: heads.get(artifactId), recipientCensus: null }
            : { artifactId, ok: false, error: 'artifact_not_found', status: 404, retryable: false });
    };
}

async function setup(route: Parameters<typeof serveActionHomes>[0]['route'], settings?: Readonly<Record<string, unknown>>, initialWidth = 900,
    compareFromBodyVersion?: number, acceptedVersions?: ReadonlySet<number>) {
    const served = await serveActionHomes({ homes: [{ key: 'owner', serverUrl: 'https://history.test', accountId: 'owner', currentAccount: true, settings }],
        route: withArtifactReads(request => route(request) ?? (request.path === '/v1/artifacts/document' ? Response.json(storedHead) : undefined)) });
    disposeHome = served.dispose;
    await served.restoreActiveConnection();
    getStorage().getState().addArtifact(artifact);
    let width = initialWidth;
    vi.spyOn(ReactNative, 'useWindowDimensions').mockImplementation(() => ({ width, height: 900, scale: 1, fontScale: 1 }));
    let commits = 0;
    const content = () => <React.Profiler id="history" onRender={() => { commits++; }}><ModalProvider>{null}</ModalProvider></React.Profiler>;
    const screen = await renderScreen(content());
    await act(async () => { showArtifactHistorySheet({ artifactId: artifact.id, name: 'Notes', canRestore: true, compareFromBodyVersion,
        ...(acceptedVersions ? { acceptedVersions } : {}) }); });
    await flushHookEffects();
    return { served, screen, commits: () => commits,
        resize: async (nextWidth: number) => { width = nextWidth; await screen.update(content()); },
        textScale: async (scale: number) => { await act(async () => getStorage().setState(state => ({
            localSettings: { ...state.localSettings, uiFontScale: scale },
        }))); } };
}

describe('Artifact History continuity', () => {
    it('opens the affected Memory facts after Undo encounters a newer revision', async () => {
        const { TranscriptToolResultCard } = await import('@/components/sessions/transcript/references/TranscriptToolResultCard');
        const { createTestSessionTranscriptSource, wrapWithSessionTranscriptSource } = await import('@/dev/testkit/sessionTranscriptSource');
        const { createToolCallMessageFixture } = await import('@/dev/testkit/fixtures/transcriptFixtures');
        const body = (id: string, text: string) => encodePlainArtifactStoredContent({ body: JSON.stringify({ v: 1,
            index: [{ id, text, createdAtMs: 1, sourceSessionRef: null }], topics: [] }) });
        const served = await serveActionHomes({ homes: [{ key: 'owner', serverUrl: 'https://memory-history.test', accountId: 'owner', currentAccount: true }],
            route: withArtifactReads(request => request.path.endsWith('/revisions') ? Response.json({ retentionCount: 10, revisions: [
                { bodyVersion: 3, body: body('newer', 'A later fact'), createdAt: 3, sizeBytes: 100 },
                { bodyVersion: 2, body: body('after', 'Only retest changed packages'), createdAt: 2, sizeBytes: 100 },
                { bodyVersion: 1, body: body('before', 'Retest everything'), createdAt: 1, sizeBytes: 100 },
            ] }) : request.path === '/v1/artifacts/document' ? Response.json(storedHead) : undefined) });
        disposeHome = served.dispose;
        await served.restoreActiveConnection();
        const serverId = served.homes.owner!.id;
        // The Account's inventory already holds this document at its newer version.
        getStorage().getState().addArtifact(artifact);
        const tool = { ...createToolCallMessageFixture().tool, name: 'mcp__happier__action_execute', state: 'completed' as const,
            input: { actionId: 'memory.remember', input: {} }, result: { ok: true, result: {
                ok: true, artifactId: artifact.id, factId: 'after', revision: { headerVersion: 2, bodyVersion: 2 }, receipt: {
                    changes: [{ kind: 'changed', factId: 'after', previousFactId: 'before' }],
                    undo: { artifactId: artifact.id, bodyVersion: 1, expectedRevision: { headerVersion: 2, bodyVersion: 2 } },
                },
            } } };
        const screen = await renderScreen(<ModalProvider>{wrapWithSessionTranscriptSource(
            <TranscriptToolResultCard tool={tool} serverId={serverId} mediaPreviewEnabled={false} />,
            { ...createTestSessionTranscriptSource({ serverId }), kind: 'app' },
        )}</ModalProvider>);
        try {
            await waitForHomeGovernance(() => expect(screen.findByTestId('transcript-memory-receipt-undo')).not.toBeNull());
            await screen.pressByTestIdAsync('transcript-memory-receipt-undo');
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('artifacts.browser.proposal.undoConflict'));
            await screen.pressByTestIdAsync('transcript-memory-receipt-history');
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('Only retest changed packages'));
            expect(screen.getTextContent()).toContain('Retest everything');
            expect(screen.getTextContent()).not.toContain('A later fact');
            expect(served.requests.filter(request => request.path.endsWith('/revisions')).map(request => [request.home, request.accountId]))
                .toEqual([['owner', 'owner']]);
        } finally {
            await screen.unmount();
        }
    });

    it.each(['owner', 'admin', 'edit', 'view', undefined] as const)('uses the scoped retained artifact capability when the caller leaves restore undecided (%s)', async access => {
        const served = await serveActionHomes({ homes: [{ key: 'owner', serverUrl: 'https://history-fallback.test', accountId: 'owner', currentAccount: true }],
            route: request => request.path.endsWith('/revisions') ? Response.json(revisions)
                : request.path === '/v1/artifacts/document' ? Response.json({ ...storedHead, access: access ?? 'owner' }) : undefined });
        disposeHome = served.dispose;
        await served.restoreActiveConnection();
        getStorage().getState().addArtifact({ ...artifact, access });
        const screen = await renderScreen(<ModalProvider>{null}</ModalProvider>);
        try {
            await act(async () => showArtifactHistorySheet({ artifactId: artifact.id, canRestore: undefined }));
            await waitForHomeGovernance(() => expect(screen.findByTestId('artifact-history:loading')).toBeNull());
            await screen.pressByTestIdAsync('artifact-history:version:1');
            expect(screen.findByTestId('artifact-history:restore') !== null).toBe(access !== 'view');
        } finally {
            await screen.unmount();
        }
    });

    it.each([900, 390])('explains unavailable comparison without reading a foreign Home current Doc (%s)', async width => {
        vi.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
        const served = await serveActionHomes({ homes: [
            { key: 'b', serverUrl: 'https://history-unavailable-b.test', accountId: 'reader-b', currentAccount: true },
            { key: 'a', serverUrl: 'https://history-unavailable-a.test', accountId: 'reader-a', currentAccount: true },
        ], route: request => request.path.endsWith('/revisions') ? Response.json({ retentionCount: 10, revisions: [2, 1].map(bodyVersion => ({
            bodyVersion, body: encodePlainArtifactStoredContent({ body: `B earlier prose ${bodyVersion}` }), createdAt: bodyVersion, sizeBytes: 20,
        })) }) : request.path === '/v1/artifacts/document' ? Response.json(storedHead) : undefined });
        disposeHome = served.dispose;
        await served.restoreActiveConnection();
        getStorage().getState().addArtifact({ ...artifact, title: 'Foreign A title', body: 'Foreign A body' });
        const screen = await renderScreen(<ModalProvider>{null}</ModalProvider>);
        await act(async () => showArtifactHistorySheet({ artifactId: 'document', name: 'B notes', canRestore: false,
            compareFromBodyVersion: 1, client: createArtifactActionsClient({ serverId: served.homes.b!.id, accountId: 'reader-b' }) }));
        await waitForHomeGovernance(() => {
            expect(screen.findAllByType(SurfaceStateCard).find(node => node.props.testID === 'artifact-history:compare-unavailable')?.props)
                .toMatchObject({ kind: 'unavailable', title: 'artifacts.browser.history.compareUnavailable',
                    reason: 'artifacts.browser.history.compareCurrentUnavailable' });
        });
        expect(screen.findAllByType(ProseDiffViewer)).toHaveLength(0);
        expect(screen.getTextContent()).toContain('B earlier prose 1');
        expect(screen.getTextContent()).not.toContain('Foreign A');
        // The Action's admission and retained-body reader each read B's head. History adds no Doc read.
        const headReads = served.requests.filter(request => request.path === '/v1/artifacts/document');
        expect(headReads.map(request => [request.home, request.accountId])).toEqual([['b', 'reader-b'], ['b', 'reader-b']]);
        if (width === 390) await screen.pressByTestIdAsync('artifact-history:versions');
        await screen.pressByTestIdAsync('artifact-history:version:2');
        expect(screen.getTextContent()).toContain('B earlier prose 2');
        expect(served.requests.filter(request => request.path === '/v1/artifacts/document')).toEqual(headReads);
        expect(served.requests.filter(request => request.path.endsWith('/revisions')).map(request => [request.home, request.accountId]))
            .toEqual([['b', 'reader-b']]);
    });
    it('does not fetch retained binary History from a different active Home', async () => {
        vi.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({ width: 900, height: 900, scale: 1, fontScale: 1 });
        const reference = { blobId: 'dd983306-d7e5-4ce6-a09c-d33f1a4828a1', mime: 'application/octet-stream', sizeBytes: 1, sha256: 'a'.repeat(64) };
        const served = await serveActionHomes({ homes: [
            { key: 'b', serverUrl: 'https://history-binary-b.test', accountId: 'reader-b', currentAccount: true },
            { key: 'a', serverUrl: 'https://history-binary-a.test', accountId: 'reader-a', currentAccount: true },
        ], route: request => request.path.endsWith('/revisions') ? Response.json({ retentionCount: 10, revisions: [{ bodyVersion: 1,
            body: encodePlainArtifactStoredContent({ body: reference }), createdAt: 1, sizeBytes: 1 }] })
            : request.path === '/v1/artifacts/document' ? Response.json({ ...storedHead, ownerAccountId: `reader-${request.home}`,
                body: encodePlainArtifactStoredContent({ body: reference }) }) : undefined });
        disposeHome = served.dispose;
        await served.restoreActiveConnection();
        const screen = await renderScreen(<ModalProvider>{null}</ModalProvider>);
        await act(async () => showArtifactHistorySheet({ artifactId: 'document', name: 'B file', canRestore: false,
            client: createArtifactActionsClient({ serverId: served.homes.b!.id, accountId: 'reader-b' }) }));
        await waitForHomeGovernance(() => expect(screen.findByTestId('artifact:download')).not.toBeNull());
        await screen.pressByTestIdAsync('artifact:download');
        await vi.waitFor(() => expect(screen.findByTestId('artifact:downloadFailed')).not.toBeNull());
        expect(served.requests.filter(request => request.home === 'a' && request.path.startsWith('/v1/artifacts/document'))).toEqual([]);
        await act(async () => {
            await served.switchAccount('b', 'another-b-account');
            await setActiveServer({ serverId: served.homes.b!.profileId, scope: 'device' });
            const { TokenStorage } = await import('@/auth/storage/tokenStorage');
            const { restoreConnectionToActiveServer } = await import('@/sync/runtime/orchestration/connectionManager');
            const credentials = await TokenStorage.getCredentialsForServerUrl(served.homes.b!.serverUrl);
            if (!credentials) throw new Error('Expected changed B credentials');
            await restoreConnectionToActiveServer(credentials);
        });
        await screen.pressByTestIdAsync('artifact:download');
        await vi.waitFor(() => expect(screen.findByTestId('artifact:downloadFailed')).not.toBeNull());
        expect(served.requests.filter(request => request.home === 'b' && request.accountId === 'another-b-account'
            && request.path.startsWith('/v1/artifacts/document'))).toEqual([]);
    });
    it.each(['restore', 'ask-first'] as const)('keeps direct Discussion Compare, current prose and Restore on captured Home B while ambient A changes (%s)', async mode => {
        vi.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({ width: 900, height: 900, scale: 1, fontScale: 1 });
        let restored = false;
        const persisted = createArtifactStoreBoundary({ ownerAccountId: () => 'reader-b', encryptionMode: 'plain' });
        const served = await serveActionHomes({ homes: [
            { key: 'b', serverUrl: 'https://history-captured-b.test', accountId: 'reader-b', currentAccount: true,
                settings: mode === 'ask-first' ? { actionsSettingsV1: normalizeActionsSettingsV1({ v: 1,
                    actions: { 'artifact.revisions.restore': { approvalRequiredSurfaces: ['ui'] } } }) } : undefined },
            { key: 'c', serverUrl: 'https://history-ambient-c.test', accountId: 'reader-c', currentAccount: true },
            { key: 'a', serverUrl: 'https://history-ambient-a.test', accountId: 'reader-a', currentAccount: true },
        ], route: withArtifactReads(request => {
            if (request.path === '/v1/artifacts/document') return Response.json({ ...storedHead,
                ownerAccountId: `reader-${request.home}`, header: encodePlainArtifactStoredContent({ title: `${request.home.toUpperCase()} notes`, kind: 'markdown' }),
                body: encodePlainArtifactStoredContent({ body: request.home === 'b' ? restored ? 'B original prose' : 'B current prose' : 'Foreign private prose' }),
                headerVersion: restored && request.home === 'b' ? 4 : 3, bodyVersion: restored && request.home === 'b' ? 4 : 3 });
            if (request.path.endsWith('/revisions')) return Response.json({ retentionCount: 10, revisions: [{ bodyVersion: 1,
                body: encodePlainArtifactStoredContent({ body: request.home === 'b' ? 'B original prose' : 'Foreign earlier prose' }), createdAt: 1, sizeBytes: 20 }] });
            if (request.path.endsWith('/restore')) { restored = true; return Response.json({ success: true, headerVersion: 4, bodyVersion: 4 }); }
            if (request.home === 'b') return persisted.handle(request.path, { method: request.method, body: JSON.stringify(request.body) }) ?? undefined;
        }) });
        disposeHome = served.dispose;
        await served.restoreActiveConnection();
        getStorage().getState().addArtifact({ ...artifact, title: 'Foreign A title', body: 'Foreign A body' });
        const scope = { serverId: served.homes.b!.id, accountId: 'reader-b' };
        const client = createArtifactActionsClient(scope);
        const base = { headerVersion: 1, bodyVersion: 1 };
        const proposal = DocEditProposalV1Schema.parse({ target: { ref: { kind: 'doc', serverId: scope.serverId, artifactId: 'document' },
            revision: base, range: { start: 0, end: 16 }, quote: 'B original prose' }, baseRevision: base,
            before: 'B original prose', after: 'B proposed prose', reason: 'Clarify the source' });
        const screen = await renderScreen(<ModalProvider><ArtifactEditProposal testID="captured-proposal" client={client}
            proposalRef={{ kind: 'discussion', discussion: { serverId: scope.serverId, discussionId: 'thread-b' }, messageId: 'proposal-b' }}
            proposal={proposal} disposition={{ state: 'open' }} viewerAccountId={scope.accountId} resolveAccountLabel={() => null} /></ModalProvider>);
        await vi.waitFor(() => expect(screen.findByTestId('captured-proposal.compare')).not.toBeNull());
        await screen.pressByTestIdAsync('captured-proposal.compare');
        await waitForHomeGovernance(() => {
            expect(served.requests.filter(request => request.path.endsWith('/revisions')).map(request => [request.home, request.accountId]))
                .toEqual([['b', 'reader-b']]);
            expect(screen.findAllByType(ProseDiffViewer).find(node => node.props.testID === 'artifact-history:changes')?.props)
                .toMatchObject({ oldText: 'B original prose', newText: 'B current prose' });
        });
        expect(Modal.show).toHaveBeenLastCalledWith(expect.objectContaining({ chrome: expect.objectContaining({ subtitle: 'B notes' }) }));
        expect(screen.getTextContent()).not.toContain('Foreign');
        expect(getActiveServerSnapshot().serverId).toBe(served.homes.a!.id);
        await act(async () => { await setActiveServer({ serverId: served.homes.c!.profileId, scope: 'device' });
            const { TokenStorage } = await import('@/auth/storage/tokenStorage');
            const { restoreConnectionToActiveServer } = await import('@/sync/runtime/orchestration/connectionManager');
            const credentials = await TokenStorage.getCredentialsForServerUrl(served.homes.c!.serverUrl);
            if (!credentials) throw new Error('Expected C credentials');
            await restoreConnectionToActiveServer(credentials);
            getStorage().getState().addArtifact({ ...artifact, title: 'Foreign C title', body: 'Foreign C body', headerVersion: 90, bodyVersion: 90 }); });
        await flushHookEffects();
        expect(screen.findAllByType(ProseDiffViewer).find(node => node.props.testID === 'artifact-history:changes')?.props)
            .toMatchObject({ oldText: 'B original prose', newText: 'B current prose' });
        expect(served.requests.filter(request => request.path.endsWith('/revisions'))).toHaveLength(1);
        const question = mode === 'ask-first' ? holdNativeConfirmation() : null;
        await screen.pressByTestIdAsync('artifact-history:restore');
        if (question) {
            await waitForHomeGovernance(() => expect(question.presented).toEqual(['review']));
            expect(served.requests.some(request => request.path.endsWith('/restore'))).toBe(false);
            expect(persisted.list()).toHaveLength(0);
            await act(async () => question.settle(true));
        }
        await vi.waitFor(() => expect(screen.findByTestId('artifact-history')).toBeNull());
        expect(served.requests.find(request => request.path.endsWith('/restore'))).toMatchObject({ home: 'b', accountId: 'reader-b',
            path: '/v1/artifacts/document/revisions/1/restore', body: { expectedHeaderVersion: 3, expectedBodyVersion: 3 } });
        expect(persisted.list()).toHaveLength(0);
        expect(navigation.push).not.toHaveBeenCalled();
        expect(getActiveServerSnapshot().serverId).toBe(served.homes.c!.id);
        expect(served.requests.filter(request => request.path.startsWith('/v1/artifacts/document')).every(request => request.home === 'b')).toBe(true);
    });
    it.each([900, 390])('withdraws Restore when deletion is pushed to an already readable History (%s)', async width => {
        const { screen, served } = await setup(request => request.path.endsWith('/revisions') ? Response.json(revisions) : undefined,
            undefined, width);
        await screen.pressByTestIdAsync('artifact-history:version:1');
        expect(screen.getTextContent()).toContain('Notes 1');
        expect(screen.findByTestId('artifact-history:restore')).not.toBeNull();
        await act(async () => getStorage().getState().deleteArtifact('document'));
        expect(screen.findByTestId('artifact-history:restore')).toBeNull();
        expect(screen.getTextContent()).toContain('Notes 1');
        if (width === 390) await screen.pressByTestIdAsync('artifact-history:versions');
        await screen.pressByTestIdAsync('artifact-history:version:2');
        expect(screen.getTextContent()).toContain('Notes 2');
        expect(screen.findByTestId('artifact-history:restore')).toBeNull();
        expect(served.requests.filter(request => request.path.endsWith('/revisions'))).toHaveLength(1);
    });

    it('keeps the retained version and the refusal when deletion arrives during Restore', async () => {
        const response = createDeferred<Response>();
        const { screen, served } = await setup(request => request.path.endsWith('/revisions') ? Response.json(revisions)
            : request.path.endsWith('/restore') ? response.promise : undefined);
        await screen.pressByTestIdAsync('artifact-history:version:1');
        const restore = screen.pressByTestIdAsync('artifact-history:restore');
        await waitForHomeGovernance(() => expect(served.requests.some(request => request.path.endsWith('/restore'))).toBe(true));
        await act(async () => getStorage().getState().deleteArtifact('document'));
        try {
            expect(screen.findByTestId('artifact-history:restore')).toBeNull();
        } finally {
            await act(async () => { response.resolve(Response.json({ error: 'Artifact not found' }, { status: 404 })); await restore; });
        }
        await waitForHomeGovernance(() => expect(screen.findByTestId('artifact-history:restore-failed')).not.toBeNull());
        expect(screen.findAllByType(SurfaceStateCard).find(node => node.props.testID === 'artifact-history:restore-failed')?.props.diagnosticCode)
            .toBe('not_found');
        expect(screen.getTextContent()).toContain('Notes 1');
        expect(getStorage().getState().artifacts.document).toBeUndefined();
    });

    it('does not offer Restore for a version whose document is gone', async () => {
        // The document was deleted while History stayed open: the version's bytes answer the Home's typed 404.
        const reference = { blobId: 'dd983306-d7e5-4ce6-a09c-d33f1a4828a2', mime: 'image/png', sizeBytes: 1, sha256: 'b'.repeat(64) };
        const { screen } = await setup(request => request.path.endsWith('/revisions') ? Response.json({ retentionCount: 10, revisions: [{ bodyVersion: 1,
            body: encodePlainArtifactStoredContent({ body: reference }), createdAt: 1, sizeBytes: 1 }] })
            : request.path.includes('/blobs/') ? Response.json({ error: 'Artifact not found' }, { status: 404 }) : undefined);
        await screen.pressByTestIdAsync('artifact-history:version:1');
        await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('artifacts.notFound'));
        expect(screen.findByTestId('artifact-history:restore')).toBeNull();
    });

    it('requests full-page phone chrome and returns from preview to versions without losing its revision data', async () => {
        const { screen, served } = await setup(request => request.path.endsWith('/revisions') ? Response.json(revisions) : undefined, undefined, 390);
        expect(Modal.show).toHaveBeenLastCalledWith(expect.objectContaining({
            chrome: expect.objectContaining({ phonePresentation: 'fullscreen' }),
        }));
        await screen.pressByTestIdAsync('artifact-history:version:1');
        await screen.pressByTestIdAsync('artifact-history:versions');
        expect(screen.findByTestId('artifact-history:preview')).toBeNull();
        expect(screen.findByType(HappierArtifactRevisionList).props.revisions).toHaveLength(2);
        expect(served.requests.filter(request => request.path.endsWith('/revisions'))).toHaveLength(1);
        await screen.pressByTestIdAsync('artifact-history:version:1');
        expect(screen.getTextContent()).toContain('Notes 1');
    });

    it('labels a version made by accepting a suggestion, from the stored disposition', async () => {
        const { screen } = await setup(request => request.path.endsWith('/revisions') ? Response.json(revisions) : undefined, undefined, 900,
            undefined, new Set([2]));
        await waitForHomeGovernance(() => expect(screen.findByTestId('artifact-history:loading')).toBeNull());
        const listed = screen.findByType(HappierArtifactRevisionList).props.revisions as readonly { bodyVersion: number; subtitle?: string }[];
        const subtitle = (n: number) => listed.find(revision => revision.bodyVersion === n)?.subtitle ?? '';
        expect(subtitle(2)).toContain('artifacts.browser.history.acceptedSuggestion');
        expect(subtitle(1)).not.toContain('artifacts.browser.history.acceptedSuggestion');
    });

    it('opened to compare, shows what changed from the reviewed version to the current one, on a phone too', async () => {
        for (const width of [900, 390]) {
            const { screen } = await setup(request => request.path.endsWith('/revisions') ? Response.json(revisions) : undefined, undefined, width, 1);
            expect(screen.findByType(ProseDiffViewer).props).toMatchObject({ oldText: 'Notes 1', newText: 'Notes 3' });
            expect(screen.findAllByType(HappierArtifactRevisionList).map(list => list.props.selectedVersion)).toEqual(width === 900 ? [1] : []);
            await act(async () => { Modal.hideAll(); await disposeHome?.(); disposeHome = undefined; });
        }
    });

    it.each([true, false])('explains when the reviewed version is no longer retained, with other earlier versions: %s', async hasEarlierVersions => {
        const retained = { retentionCount: 2, revisions: revisions.revisions.filter(revision => hasEarlierVersions ? revision.bodyVersion !== 1 : revision.bodyVersion === 3) };
        const { screen } = await setup(request => request.path.endsWith('/revisions') ? Response.json(retained) : undefined, undefined, 900, 1);
        await waitForHomeGovernance(() => expect(screen.findByTestId('artifact-history:loading')).toBeNull());
        expect(screen.findAllByType(SurfaceStateCard).find(node => node.props.testID === 'artifact-history:compare-unavailable')?.props)
            .toMatchObject({ kind: 'unavailable', reason: 'artifacts.browser.history.compareReviewedUnavailable' });
        expect(screen.findAllByType(ProseDiffViewer)).toHaveLength(0);
        if (hasEarlierVersions) expect(screen.getTextContent()).toContain('Notes 2');
        else expect(screen.findByTestId('artifact-history:preview')).toBeNull();
    });

    it('uses the body measured during initial loading at 200% text size and retains the selected revision', async () => {
        const first = createDeferred<Response>();
        const { screen, textScale } = await setup(request => request.path.endsWith('/revisions') ? first.promise : undefined, undefined, 1440);
        // The native/web layout boundary reports the mounted body before the HTTP read settles.
        await act(async () => screen.findHostByTestId('artifact-history')?.props.onLayout?.({
            nativeEvent: { layout: { x: 0, y: 0, width: 860, height: 700 } },
        }));
        first.resolve(Response.json(revisions));
        await flushHookEffects();
        await screen.pressByTestIdAsync('artifact-history:version:1');
        await textScale(2);
        expect(screen.findByTestId('artifact-history:preview')).not.toBeNull();
        expect(screen.findAllByType(HappierArtifactRevisionList)).toHaveLength(0);
        expect(screen.getTextContent()).toContain('Notes 1');
        expect(screen.findByTestId('artifact-history:restore')).not.toBeNull();
        await textScale(1);
        expect(screen.findByType(HappierArtifactRevisionList).props.selectedVersion).toBe(1);
    });

    it('keeps an older selection and its data across the breakpoint without another revision read', async () => {
        const { screen, served, resize, commits } = await setup(request => request.path.endsWith('/revisions') ? Response.json(revisions) : undefined);
        // Selecting a historical version must work even if the server includes the current head.
        const defaultPreview = screen.findByTestId('artifact-history:preview') !== null;
        await screen.pressByTestIdAsync('artifact-history:version:1');
        const before = commits();
        const readsBefore = served.requests.filter(request => request.path.endsWith('/revisions')).length;
        await resize(390);
        const narrowPreview = screen.findByTestId('artifact-history:preview') !== null;
        await resize(900);
        const readsAfter = served.requests.filter(request => request.path.endsWith('/revisions')).length;
        console.info('History resize measurement', { readsBefore, readsAfter, commits: commits() - before });
        expect(readsAfter).toBe(readsBefore);
        expect(defaultPreview).toBe(true);
        expect(narrowPreview).toBe(true);
        expect(screen.findByType(HappierArtifactRevisionList).props.selectedVersion).toBe(1);
        expect(screen.getTextContent()).toContain('Notes 1');
    });

    it('keeps an initial history refusal available in the shared diagnostic disclosure', async () => {
        const { screen } = await setup(request => request.path.endsWith('/revisions')
            ? Response.json({ error: 'artifact_access_forbidden' }, { status: 403 }) : undefined);
        expect(screen.findByTestId('artifact-history:failed-details-code')).toBeNull();
        await screen.pressByTestIdAsync('artifact-history:failed-details-toggle');
        expect(screen.findByTestId('artifact-history:failed-details-code')?.props.children).toBe('artifact_access_forbidden');
        await screen.unmount();
    });

    it.each([
        { error: 'unavailable', reason: 'errors.serverError', code: 'service_unavailable' },
        { error: 'artifact_content_unavailable', reason: 'common.unavailable', code: 'artifact_content_unavailable' },
    ])('reports a $error refusal and reopens owned history on Retry', async ({ error, reason, code }) => {
        let homeAvailable = false;
        const { screen } = await setup(request => request.path.endsWith('/revisions')
            ? homeAvailable ? Response.json(revisions) : Response.json({ error }, { status: 503 })
            : undefined);
        expect(screen.findByType(SurfaceStateCard).props).toMatchObject({
            kind: 'error',
            reason,
            diagnosticCode: code,
        });
        homeAvailable = true;
        await screen.pressByTestIdAsync('artifact-history:failed-action');
        await flushHookEffects();
        expect(screen.findByTestId('artifact-history:preview')).not.toBeNull();
        await screen.unmount();
    });

    it('shows a canonical initial loading state and retains the selected preview during refresh, failure and retry', async () => {
        const first = createDeferred<Response>();
        let response = first.promise;
        let headVersion = 3;
        const { screen, resize } = await setup(request => request.path.endsWith('/revisions') ? response
            : request.path === '/v1/artifacts/document' ? Response.json({ ...storedHead, headerVersion: headVersion, bodyVersion: headVersion }) : undefined);
        expect(screen.findByType(SurfaceStateCard).props.kind).toBe('loading');
        first.resolve(Response.json(revisions));
        await flushHookEffects();
        await screen.pressByTestIdAsync('artifact-history:version:1');
        const refresh = createDeferred<Response>();
        response = refresh.promise;
        headVersion = 4;
        await act(async () => { getStorage().getState().updateArtifact({ ...artifact, headerVersion: 4, bodyVersion: 4 }); });
        await flushHookEffects();
        expect(screen.findByTestId('artifact-history:preview')).not.toBeNull();
        expect(screen.findByTestId('artifact-history:refreshing')).not.toBeNull();
        refresh.resolve(Response.json({ error: 'database_transaction_timeout', statusCode: 503, transactionOutcome: 'rolled_back' }, { status: 503 }));
        await flushHookEffects();
        expect(screen.findByTestId('artifact-history:preview')).not.toBeNull();
        expect(screen.getTextContent()).toContain('Notes 1');
        expect(screen.findByTestId('artifact-history:stale')).not.toBeNull();
        expect(screen.getTextContent()).toContain('approvals.transientFailureTitle');
        await screen.pressByTestIdAsync('artifact-history:stale-action-1');
        expect(Modal.alert).toHaveBeenLastCalledWith('approvals.technicalDetails', expect.stringContaining('database_transaction_timeout'));
        expect(Modal.alert).toHaveBeenLastCalledWith('approvals.technicalDetails', expect.stringContaining('approvals.failureTechnicalLabels.effectAttempted: false'));
        expect(Modal.alert).toHaveBeenLastCalledWith('approvals.technicalDetails', expect.stringContaining('home.database.transaction'));
        expect(Modal.alert).toHaveBeenLastCalledWith('approvals.technicalDetails', expect.stringContaining('approvals.failureTechnicalLabels.requestId:'));
        response = Promise.resolve(Response.json(revisions));
        await screen.pressByTestIdAsync('artifact-history:stale-action');
        await flushHookEffects();
        await resize(900);
        expect(screen.findByType(HappierArtifactRevisionList).props.selectedVersion).toBe(1);
        expect(screen.findByTestId('artifact-history:stale')).toBeNull();
    });

    it('uses the restore acknowledgement already published by the Account Action owner without a second head fetch', async () => {
        await loadSyncSingletonForTests();
        const redundantRead = vi.spyOn(sync, 'fetchArtifactWithBody'); // Measurement only: the implementation runs unchanged.
        let restored = false;
        const { screen, served, commits } = await setup(request => {
            if (request.path.endsWith('/revisions')) return Response.json(revisions);
            if (request.path.endsWith('/restore')) {
                restored = true;
                return Response.json({ success: true, headerVersion: 4, bodyVersion: 4 });
            }
            if (request.path === '/v1/artifacts/document' && restored) return Response.json({ ...storedHead,
                body: encodePlainArtifactStoredContent({ body: 'Notes 1' }), headerVersion: 4, bodyVersion: 4 });
        });
        await screen.pressByTestIdAsync('artifact-history:version:1');
        const before = commits();
        await screen.pressByTestIdAsync('artifact-history:restore');
        await vi.waitFor(() => expect(getStorage().getState().artifacts.document).toMatchObject({ bodyVersion: 4, body: 'Notes 1' }));
        console.info('History restore measurement', { redundantReads: redundantRead.mock.calls.length,
            headReads: served.requests.filter(request => request.path === '/v1/artifacts/document').length, commits: commits() - before });
        await vi.waitFor(() => expect(screen.findByTestId('artifact-history')).toBeNull());
        expect(redundantRead).not.toHaveBeenCalled();
    });

    it('retains the current head after native Ask rejection and restores only after explicit approval', async () => {
        let restored = false;
        const { screen, served } = await setup(request => {
            if (request.path.endsWith('/revisions')) return Response.json(revisions);
            if (request.path.endsWith('/restore')) {
                restored = true;
                return Response.json({ success: true, headerVersion: 4, bodyVersion: 4 });
            }
            if (request.path === '/v1/artifacts/document' && restored) return Response.json({ ...storedHead,
                headerVersion: 4, bodyVersion: 4, body: encodePlainArtifactStoredContent({ body: 'Notes 1' }) });
        }, { actionsSettingsV1: normalizeActionsSettingsV1({ v: 1,
            actions: { 'artifact.revisions.restore': { approvalRequiredSurfaces: ['ui'] } } }) });
        await screen.pressByTestIdAsync('artifact-history:version:1');
        const declined = holdNativeConfirmation();
        await screen.pressByTestIdAsync('artifact-history:restore');
        await waitForHomeGovernance(() => expect(declined.presented).toEqual(['review']));
        expect(restored).toBe(false);
        expect(getStorage().getState().artifacts.document?.bodyVersion).toBe(3);
        await act(async () => declined.settle(false));
        await waitForHomeGovernance(() => expect(screen.findByTestId('artifact-history:restore')?.props.disabled).not.toBe(true));
        expect(restored).toBe(false);
        expect(screen.findByType(HappierArtifactRevisionList).props.selectedVersion).toBe(1);
        // The person's own No is not a failure.
        expect(screen.findByTestId('artifact-history:restore-failed')).toBeNull();
        const approved = holdNativeConfirmation();
        await screen.pressByTestIdAsync('artifact-history:restore');
        await waitForHomeGovernance(() => expect(approved.presented).toEqual(['review']));
        await act(async () => approved.settle(true));
        await waitForHomeGovernance(() => expect(getStorage().getState().artifacts.document).toMatchObject({ bodyVersion: 4, body: 'Notes 1' }));
        expect(served.requests.filter(request => request.path.endsWith('/restore'))).toHaveLength(1);
        expect(served.requests.some(request => request.path === '/v1/artifacts' && request.method === 'POST')).toBe(false);
        expect(navigation.push).not.toHaveBeenCalled();
    });

    it('keeps the selected revision available after a restore conflict settles', async () => {
        const { screen } = await setup(request => request.path.endsWith('/revisions') ? Response.json(revisions)
            : request.path.endsWith('/restore') ? Response.json({ success: false, error: 'version-mismatch' }) : undefined);
        await screen.pressByTestIdAsync('artifact-history:version:1');
        await screen.pressByTestIdAsync('artifact-history:restore');
        await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('artifacts.browser.conflict.title'));
        expect(screen.findByTestId('artifact-history:preview')).not.toBeNull();
        expect(screen.getTextContent()).toContain('Notes 1');
        expect(screen.getTextContent()).toContain('artifacts.browser.conflict.title');
        expect(screen.findByType(HappierArtifactRevisionList).props.selectedVersion).toBe(1);
        expect(getStorage().getState().artifacts.document?.bodyVersion).toBe(3);
        await screen.pressByTestIdAsync('artifact-history:restore-failed-details-toggle');
        expect(screen.findByTestId('artifact-history:restore-failed-details-code')?.props.children).toBe('version_mismatch');
    });

    it('retains the selected revision when a restore times out without claiming rollback', async () => {
        const { screen } = await setup(request => request.path.endsWith('/revisions') ? Response.json(revisions)
            : request.path.endsWith('/restore') ? Response.json({ error: 'database_transaction_timeout' }, { status: 503 }) : undefined);
        await screen.pressByTestIdAsync('artifact-history:version:1');
        await screen.pressByTestIdAsync('artifact-history:restore');
        await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('toolView.pending.unknownDescription'));
        expect(screen.findByTestId('artifact-history:preview')).not.toBeNull();
        expect(screen.findByType(HappierArtifactRevisionList).props.selectedVersion).toBe(1);
    });
});
