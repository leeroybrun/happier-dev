import * as React from 'react';
import { Platform } from 'react-native';
import { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, decodePlainArtifactStoredContent, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { createDeferred, flushHookEffects, renderHook, renderScreen } from '@/dev/testkit';
import { serveActionHomes, type ServedHomeRequest } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { createArtifactStoreBoundary, createPlainArtifactHttpFixture } from '@/dev/testkit/harness/artifactStoreBoundary';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { TokenStorage, type AuthCredentials } from '@/auth/storage/tokenStorage';
import { resolveAgentCatalogTitle } from '@/agents/backendCatalog/agentCatalogProjection';
import { getStorage } from '@/sync/domains/state/storage';
import { captureActiveServerAccountScopeLifetime, retireActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { getActiveServerSnapshot, upsertAndActivateServer } from '@/sync/domains/server/serverRuntime';
import { publishAppliedActiveServerSnapshot } from '@/sync/runtime/orchestration/appliedActiveServerRuntime';
import { publishHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { setServerReachabilityNetworkAllowed } from '@/sync/runtime/connectivity/serverReachabilitySupervisorPool';
import { encodeBase64 } from '@/encryption/base64';
import { hashArtifactBinaryContent } from '@/sync/domains/artifacts/artifactBinaryContent';
import type { Encryption } from '@/sync/encryption/encryption';
import type { Artifact, DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import { decryptArtifactWithBody } from '@/sync/engine/artifacts/syncArtifacts';
import { sync } from '@/sync/sync';
import { loadSyncTuning } from '@/sync/runtime/syncTuning';
import { AgentInput } from '@/components/sessions/agentInput';
import { PageHeader } from '@/components/ui/layout/PageHeader';
import type { CodeEditorProps } from '@/components/ui/code/editor/codeEditorTypes';
import { buildWidgetSurfaceArtifactHeaderV1, buildWidgetSurfaceArtifactIdV1, projectOverviewPresetV1, WidgetLayoutItemsV1Schema } from '@happier-dev/protocol/widgets';
import { buildReviewCommentFixture, storePlainReviewCommentFixture } from '@/dev/testkit/fixtures/reviewComments';
import { createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createMachineFixture, createPlainMachineRowFixture, createPlainMachineReadHttpResponseFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createSessionMetadataHttpBoundary } from '@/dev/testkit/harness/sessionMetadataHttpBoundary';
import { createEmptyAccountBootstrapHttpResponse } from '@/dev/testkit/fixtures/accountBootstrapHttpBoundary';
import { loadPendingOutboxForSession } from '@/sync/domains/state/pendingOutboxPersistence';
import { createNewSessionComposerDocumentOwner } from '@/components/sessions/composer/newSessionComposerDocumentOwner';
import { readNewSessionDraftFromRepository } from '@/components/sessions/composer/newSessionDraftRepositoryAdapter';
import { prepareSessionDraftPersistenceStorage } from '@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage';
import { PROMPT_DOC_ARTIFACT_KIND_V2 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import type { ArtifactHttpReadV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { openStoredReviewCommentV1 } from '@happier-dev/protocol/reviews/comments/content';
import { deriveReviewCommentStructuralMutationV1, ReviewCommentPrepareMutationRequestV1Schema,
    ReviewCommentPrepareMutationResponseV1Schema, ReviewCommentCommitMutationRequestV1Schema,
    type ReviewCommentPrepareMutationResponseV1 } from '@happier-dev/protocol/reviews/comments/mutation';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1 } from '@happier-dev/deployment-protocol/v1';
import { Modal } from '@/modal';
import { waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { TeamSharedKindScreen } from '@/components/settings/teams/shared/TeamSharedKindScreen';
import { teamCapabilitiesFixture, teamSummaryFixture } from '@/dev/testkit';
import { PluginSurfaceFocusEligibilityProvider } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { useArtifactNetworkEditor } from './useArtifactNetworkEditor';
import { FeaturesResponseSchema } from '@happier-dev/protocol/features/payload/featuresResponseSchema';
import { ExecutionRunPublicStateSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { createScmRunActionHttpBoundary } from '@/dev/testkit/harness/scmActionTransport';
import { setServerProfileIdentityForUrl } from '@/sync/domains/server/serverProfiles';
import type { CustomModalInjectedProps } from '@/modal/types';
import { ReviewStartInputSchema } from '@happier-dev/protocol/reviews/reviewStart';
import { buildReviewStepsWorkflowV1 } from '@happier-dev/protocol/workflows/builtins/reviewAndConverge';
import { materializeWorkflowAcceptedSnapshotV1 } from '@happier-dev/protocol/workflows/materializeWorkflowAcceptedSnapshotV1';
import { actionSpecToActionDefinitionV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { ActionIdSchema } from '@happier-dev/protocol/actions/actionIds';
import { StrictJsonValueSchema } from '@happier-dev/protocol/json/strictJsonValue';
import { sealWorkflowAcceptedSnapshotStoredEnvelopeV1, sealWorkflowProgressStoredEnvelopeV1, serializeWorkflowStoredContentEnvelopeV1 } from '@happier-dev/protocol/workflows/workflowStoredContentV1';
import { WorkflowRunRecipientCensusResponseV1Schema } from '@happier-dev/protocol/workflows/workflowRunKeyV1';
import { createWorkflowInvocationIndexFixture, createWorkflowRunSummaryFixture } from '@/dev/testkit/fixtures/workflowRunFixtures';
import { installSessionActionRpcBoundary } from '@/dev/testkit/harness/sessionActionRpcBoundary';
import { SESSION_RPC_METHODS, RPC_METHODS } from '@happier-dev/protocol/rpc';
import { EXECUTION_RUN_CAPABILITIES_DESCRIBE_FIXTURE } from '@/dev/testkit/fixtures/executionRunCapabilitiesDescribe';
import { reviewViewRoute } from './artifactViewRoute';
import { openReviewArtifactV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { ReviewGetResponseV1Schema } from '@happier-dev/protocol/reviews/reviewListV1';
import { ReviewEngineInventorySchema } from '@happier-dev/protocol/reviews/reviewEngines';
import { createExternalActionAccountHttpBoundary } from '@/dev/testkit/harness/externalActionAccountHttpBoundary';

const reviewDestinationNavigation = vi.hoisted(() => ({ push: vi.fn(), params: {} as Record<string, string> }));
// Native recycler geometry is an OS boundary; keep the real list adapter and a three-row viewport.
vi.mock('@legendapp/list/react-native', async () =>
    (await import('@/dev/testkit/mocks/legendList')).createLegendListModuleMock({ renderItemLimit: 3 }));
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({ router: reviewDestinationNavigation, params: () => reviewDestinationNavigation.params }).module;
});
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock().module;
});
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock();
});
// IndexedDB is device-local storage; the real composer/outbox owners remain in this journey.
vi.mock('@/sync/domains/state/browserRecordStorage', async () =>
    (await import('@/dev/testkit/mocks/browserRecordStorage')).createBrowserRecordStorageModuleMock());
// Monaco/WebView is a platform boundary. Keep the real route, editor draft and
// hydration path; this Node renderer observes the source field's admitted value.
vi.mock('@/components/ui/code/editor/CodeEditor', async () => {
    const React = await import('react');
    return { CodeEditor: React.forwardRef(function SourceField(props: CodeEditorProps, _ref) {
        return React.createElement('CodeEditor', { testID: props.testID, value: props.value, onChangeText: props.onChange });
    }) };
});
import { ArtifactView } from './ArtifactView';
import { useArtifactOperations } from './useArtifactOperations';
import { useDocCollaboration } from './useDocCollaboration';
import { useArtifactTitleProjections } from './useArtifactTitleProjections';
import { ArtifactDetailContent, ArtifactDetailScreen } from '@/app/(app)/artifacts/[id]';
import { EditArtifactContent, EditArtifactScreen } from '@/app/(app)/artifacts/edit/[id]';

const initialState = getStorage().getState();
const platform = Platform.OS;
let disposeHome: (() => Promise<void>) | undefined;
afterEach(async () => {
    await act(async () => {
        sync?.disconnectServer();
        await disposeHome?.();
        disposeHome = undefined;
        retireActiveServerAccountScopeLifetime();
        getStorage().setState(initialState, true);
    });
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
    reviewDestinationNavigation.params = {};
    vi.restoreAllMocks();
});

function OpenView({ id, edit = false }: Readonly<{ id: string; edit?: boolean }>) {
    const artifact = getStorage()(state => state.artifacts[id] ?? null);
    return edit ? <EditArtifactContent id={id} artifact={artifact} /> : <ArtifactDetailContent id={id} artifact={artifact} />;
}

// The shared image preview cache is process-wide and keyed by content, so every setup serves
// distinct bytes: each test then starts from a cold preview rather than a cache hit.
let setupSequence = 0;

async function setup(kind: 'image' | 'html' | 'file' | 'document', delayBlob?: Promise<Response>, warm = false,
    override?: (request: ServedHomeRequest) => Response | Promise<Response> | undefined, cold = false, currentAccount = false,
    serverIdentityId?: string, settings?: Readonly<Record<string, unknown>>) {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    const bytes = new TextEncoder().encode(kind === 'html' ? '<!doctype html><h1>Saved HTML</h1>' : `Private bytes ${++setupSequence}`);
    const reference = { blobId: 'e704b26f-9c31-4728-9590-858378e34ed9', mime: kind === 'html' ? 'text/html' : kind === 'image' ? 'image/png' : 'application/zip',
        sizeBytes: bytes.length, sha256: hashArtifactBinaryContent(bytes) };
    const row: DecryptedArtifact = { id: 'document', title: 'Saved', header: { kind: kind === 'html' ? 'html' : kind === 'document' ? 'markdown' : 'artifact.legacy', title: 'Saved' },
        isDecrypted: true, body: warm ? reference : undefined, storageMode: 'plain', ownerAccountId: 'owner', access: 'owner',
        headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
    const head: Artifact = { id: row.id, ownerAccountId: 'owner', access: 'owner', publicAudience: 'none', encryptionMode: 'plain',
        headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        header: encodePlainArtifactStoredContent(row.header), body: encodePlainArtifactStoredContent({ body: kind === 'document' ? 'The garden keeps one cedar tree.' : reference }),
        dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER };
    const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'owner', encryptionMode: 'plain' });
    artifacts.replaceStoredRow(head);
    const served = await serveActionHomes({ homes: [{ key: 'owner', serverUrl: `https://view-${setupSequence}.test`, accountId: 'owner', currentAccount,
        ...(settings ? { settings } : {}), ...(serverIdentityId ? { serverIdentityId } : {}) }], route: request => {
        const overridden = override?.(request);
        if (overridden !== undefined) return overridden;
        if (request.path === '/v1/artifacts/document') return Response.json(head);
        if (request.path === '/v1/artifacts/read') return artifacts.handle(request.path, { method: request.method,
            ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined;
        if (request.path === '/v1/artifacts/document/access/grants') return artifacts.handle(request.path, { method: request.method }) ?? undefined;
        if (request.path.includes('/blobs/')) return delayBlob ?? Response.json({ blobId: reference.blobId, content: { t: 'plain', v: encodeBase64(bytes) } });
        if (request.path.endsWith('/html-preview')) return Response.json({ error: 'artifact_html_isolation_unavailable' }, { status: 503 });
        return createEmptyAccountBootstrapHttpResponse(request.url.pathname + request.url.search, { method: request.method,
            ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined;
    } });
    disposeHome = served.dispose;
    await loadSyncSingletonForTests();
    // This Node renderer has no browser sessionStorage for a tab-scoped selection.
    await upsertAndActivateServer({ serverUrl: served.homes.owner!.serverUrl, scope: 'device' });
    expect(getActiveServerSnapshot().serverUrl).toBe(served.homes.owner!.serverUrl);
    // Seed the real singleton's authenticated state; no sync or crypto behavior is substituted.
    const initialized = sync as unknown as { credentials: AuthCredentials | null; encryption: Encryption | null };
    initialized.credentials = await TokenStorage.getCredentialsForServerUrl(served.homes.owner!.serverUrl);
    initialized.encryption = null;
    publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
    setServerReachabilityNetworkAllowed(true);
    const storedRow = warm ? await decryptArtifactWithBody({ artifact: head, encryption: null, artifactDataKeys: new Map() }) : row;
    if (!storedRow) throw new Error('Missing warm Artifact');
    if (!cold) getStorage().getState().addArtifact(storedRow);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:private-preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    return { served, head, row, bytes, reference, artifacts };
}

async function serveReviewHome(route: (request: ServedHomeRequest) => Response | Promise<Response | undefined> | undefined) {
    const served = await serveActionHomes({
        homes: [{ key: 'owner', serverUrl: 'https://review-view.test', accountId: 'owner' }],
        route: request => route(request) ?? createEmptyAccountBootstrapHttpResponse(
            request.url.pathname + request.url.search, { method: request.method,
                ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined,
    });
    disposeHome = served.dispose;
    expect(await sync.awaitBootstrapForegroundAcquisition()).toBe(true);
    const scope = captureActiveServerAccountScopeLifetime()?.scope;
    if (!scope) throw new Error('The Review Home must be applied');
    return { served, scope };
}

/** What happens to a reviewer in a new round reads as a line of its own under its name, beside its Agent and model chip. */
function asSentence(words: string) { return `${words.charAt(0).toUpperCase()}${words.slice(1)}`; }

function reviewDetailResponse(artifact: DecryptedArtifact) {
    if (typeof artifact.body !== 'string') throw new Error('Review fixture must have its opened body');
    const record = openReviewArtifactV1({ artifactId: artifact.id, header: artifact.header ?? {}, body: artifact.body });
    const round = record.rounds.at(-1);
    if (!round) throw new Error('Review fixture must have a round');
    return ReviewGetResponseV1Schema.parse({ review: {
        reviewId: record.reviewId, projectSourceId: null, workflowId: null, subjectKind: 'repository', sourceKind: 'direct',
        state: round.state, currentRoundOrdinal: round.ordinal, startedAt: round.startedAt, finishedAt: round.finishedAt ?? null,
        createdAt: artifact.createdAt, updatedAt: artifact.updatedAt, counts: { total: 0, needsDecision: 0 },
    }, human: { reviewId: record.reviewId, roundOrdinal: round.ordinal, requests: [], verdicts: [],
        needsYou: { reviewId: record.reviewId, roundOrdinal: round.ordinal, reason: 'review_needs_you', needsYou: false,
            requestedVerdict: false, pendingDecisions: false, canSubmitVerdict: false } } });
}

describe('Artifact composed view reads', () => {
    it('publishes the addressed Artifact record while reading without carrying its editor commands', async () => {
        const id = 'side-chat-record';
        const body = 'The shared garden keeps two cedar trees.';
        const title = 'Shared garden';
        const saved: Extract<DecryptedArtifact, { isDecrypted: true }> = {
            id, title, header: { kind: 'markdown', title }, isDecrypted: true, body,
            storageMode: 'plain', ownerAccountId: 'reader-owner', access: 'owner',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        };
        const served = await serveActionHomes({
            homes: [
                { key: 'addressed', serverUrl: 'https://addressed-artifact-record.test', accountId: 'reader-owner', currentAccount: true },
                { key: 'active', serverUrl: 'https://active-artifact-record.test', accountId: 'active-owner', currentAccount: true },
            ],
            route: request => {
                if (request.home === 'addressed' && request.method === 'GET' && request.path === `/v1/artifacts/${id}`) {
                    return Response.json(createPlainArtifactHttpFixture(saved, 'reader-owner'));
                }
                return createEmptyAccountBootstrapHttpResponse(request.url.pathname + request.url.search, { method: request.method,
                    ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined;
            },
        });
        disposeHome = served.dispose;
        expect(await sync.awaitBootstrapForegroundAcquisition()).toBe(true);
        const activeScope = { serverId: served.homes.active!.id, accountId: 'active-owner' };
        const addressedScope = { serverId: served.homes.addressed!.id, accountId: 'reader-owner' };
        getStorage().getState().addArtifact({ ...saved, sourceServerId: activeScope.serverId, ownerAccountId: activeScope.accountId,
            title: 'Private garden', header: { kind: 'markdown', title: 'Private garden' }, body: 'Notes from the active Home.' });

        const { createMountedCurrentUiContextWrapper } = await import('@/dev/testkit/harness/mountedCurrentUiContext');
        const { useOptionalCurrentUiContextReader } = await import('@/components/appShell/currentUiContext/CurrentUiContextProvider');
        const { CurrentRouteLocationProvider } = await import('@/components/appShell/workspace/currentRouteLocation');
        const Wrapper = await createMountedCurrentUiContextWrapper();
        let context: ReturnType<typeof useOptionalCurrentUiContextReader> = null;
        function ReadContext() { context = useOptionalCurrentUiContextReader(); return null; }
        const tree = (edit: boolean) => <CurrentRouteLocationProvider value={{
            pathname: edit ? `/artifacts/edit/${id}` : `/artifacts/${id}`, params: reviewDestinationNavigation.params,
        }}><Wrapper><ReadContext />{edit ? <EditArtifactScreen /> : <ArtifactDetailScreen />}</Wrapper></CurrentRouteLocationProvider>;

        reviewDestinationNavigation.params = { id, serverId: addressedScope.serverId };
        const record = { kind: 'artifact', id };
        const screen = await renderScreen(tree(true));
        const current = context as ReturnType<typeof useOptionalCurrentUiContextReader>;
        try {
            if (!current) throw new Error('Expected the mounted context reader');
            await waitForHomeGovernance(() => expect(current.readCurrentUiContext(record, addressedScope)?.commands
                .some(command => command.title === 'common.edit')).toBe(true));
            expect(current.readCurrentRecordRef?.(activeScope)).toBeNull();

            await screen.update(tree(false));
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(body));
            expect(current.readCurrentRecordRef?.(addressedScope), 'the opened reader supplies the Switcher record').toEqual(record);
            expect(current.readCurrentRecordRef?.(activeScope)).toBeNull();
            const read = current.readCurrentUiContext(record, addressedScope);
            expect(read).toMatchObject({ entity: { kind: 'artifact', label: title }, commands: [] });
            expect(JSON.stringify(read)).not.toContain(body);

            reviewDestinationNavigation.params = { id };
            await screen.update(tree(false));
            expect(screen.getTextContent()).toContain('Notes from the active Home.');
            expect(current.readCurrentRecordRef?.(addressedScope)).toBeNull();
            expect(current.readCurrentUiContext(record, activeScope)).toMatchObject({
                entity: { kind: 'artifact', label: 'Private garden' }, commands: [],
            });
        } finally {
            await screen.unmount();
        }
        expect(current?.readCurrentRecordRef?.(activeScope)).toBeNull();
    });

    it('bounds the bodies of 50 closed Artifacts and reads an evicted body only on reopen', async () => {
        const ids = Array.from({ length: 50 }, (_, index) => `retention-doc-${String(index).padStart(2, '0')}`);
        const body = (id: string) => `Document text for ${id}`;
        const retained = 'retention-mounted';
        const home = createArtifactStoreBoundary({ ownerAccountId: () => 'owner', encryptionMode: 'plain' });
        for (const id of [...ids, retained]) home.replaceStoredRow(createPlainArtifactHttpFixture({
            id, title: id, isDecrypted: true, header: { title: id, kind: 'markdown' }, body: body(id),
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        }, 'owner'));
        // Restoring storage after disconnect can rearm a real-clock sweep in the preceding fixture's cleanup.
        sync?.disconnectServer();
        const { served } = await setup('document', undefined, false, request => home.handle(request.path, {
            method: request.method,
            ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
        }) ?? undefined, true);
        getStorage().setState({ profileScope: { serverId: served.homes.owner!.id, accountId: 'owner' } });
        expect(captureActiveServerAccountScopeLifetime()?.isCurrent()).toBe(true);
        const tuning = loadSyncTuning();
        const loaded = () => Object.values(getStorage().getState().artifacts).filter(row => row.body !== undefined);
        const bodyReads = () => served.requests.filter(request => request.method === 'GET'
            && /^\/v1\/artifacts\/retention-(doc-\d+|mounted)$/.test(request.path));
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        const open = async (id: string) => {
            const view = await renderScreen(<OpenView id={id} />);
            await vi.waitFor(() => expect(getStorage().getState().artifacts[id]?.body).toBe(body(id)));
            return view;
        };
        const mounted = await open(retained);
        try {
            for (const id of ids) {
                const view = await open(id);
                await view.unmount();
                await act(async () => { await vi.advanceTimersByTimeAsync(1); });
            }
            expect(loaded()).toHaveLength(51);
            expect(bodyReads()).toHaveLength(51);

            await act(async () => {
                // The first sweep observes release, and a coalesced final sweep may run one debounce later.
                await vi.advanceTimersByTimeAsync(tuning.sessionTranscriptRetentionGraceMs
                    + 2 * tuning.sessionTranscriptRetentionSweepDebounceMs);
            });

            expect(loaded().map(row => row.id).sort()).toEqual([
                ...ids.slice(ids.length - tuning.sessionTranscriptRetentionRecentKeepCount), retained,
            ].sort());
            expect(Object.keys(getStorage().getState().artifacts)).toHaveLength(51);
            expect(getStorage().getState().artifacts[ids[0]!]).toMatchObject({
                title: ids[0], access: 'owner', headerVersion: 1, bodyVersion: 1,
            });
            expect(getStorage().getState().artifacts[ids[0]!]?.body).toBeUndefined();
            expect(bodyReads()).toHaveLength(51);

            const reopened = await open(ids[0]!);
            try {
                expect(bodyReads()).toHaveLength(52);
            } finally {
                await reopened.unmount();
            }
        } finally {
            await mounted.unmount();
            // Drain this fixture's retention work before returning the controller to the real clock.
            getStorage().setState(initialState, true);
            await vi.advanceTimersByTimeAsync(tuning.sessionTranscriptRetentionSweepDebounceMs);
            vi.useRealTimers();
        }
    }, 30_000);

    it.each([false, true])('keeps a cold Artifact refusal in Technical details (edit=%s)', async edit => {
        await setup('document', undefined, false, request => request.path === '/v1/artifacts/document'
            ? Response.json({ error: 'database_transaction_timeout', statusCode: 503, transactionOutcome: 'rolled_back' }, { status: 503 }) : undefined, true);
        const screen = await renderScreen(<OpenView id="document" edit={edit} />);
        try {
            const failedId = edit ? 'artifact-editor:failed' : 'artifact:bodyFailed';
            await vi.waitFor(() => expect(screen.findByTestId(failedId)).not.toBeNull(), { timeout: 10_000 });
            await screen.pressByTestIdAsync(`${failedId}-details-toggle`);
            const content = screen.getTextContent();
            expect(content).toContain('home.database.transaction');
            expect(content).toContain('false');
            expect(content).toContain('database_transaction_timeout');
            expect(content).toMatch(/[0-9a-f]{8}-[0-9a-f-]{27}/);
        } finally { await screen.unmount(); }
    });

    it('retains the typed network editor open refusal and allows another open', async () => {
        const privateTransportMessage = 'Unclassified native failure reading an owner-only file';
        let refusal: 'rollback' | 'unrecognized' | null = 'rollback';
        const { row, head, served } = await setup('html', undefined, false, request => {
            if (request.path !== '/v1/artifacts/document') return undefined;
            if (refusal === 'rollback') {
                return Response.json({ error: 'database_transaction_timeout', statusCode: 503, transactionOutcome: 'rolled_back' }, { status: 503 });
            }
            if (refusal === 'unrecognized') return Response.json({ error: privateTransportMessage }, { status: 400 });
        });
        head.body = encodePlainArtifactStoredContent({ body: '<!doctype html><h1>Saved HTML</h1>' });
        const anchorRef = React.createRef<React.ComponentRef<typeof import('react-native').View>>();
        const hook = await renderHook(() => useArtifactNetworkEditor(row, true, anchorRef));
        try {
        vi.mocked(Modal.alert).mockClear();
        await act(async () => { await hook.getCurrent().open(); });
        await waitForHomeGovernance(() => expect(Modal.alert).toHaveBeenCalled());
        expect(served.requests).toContainEqual(expect.objectContaining({ path: '/v1/artifacts/document', method: 'GET' }));
        const details = vi.mocked(Modal.alert).mock.calls.at(-1)?.[2]?.find(button => button.text === 'approvals.technicalDetails');
        expect(details).toBeDefined();
        await act(async () => { details?.onPress?.(); });
        expect(Modal.alert).toHaveBeenLastCalledWith('approvals.technicalDetails', expect.stringContaining('approvals.failureTechnicalLabels.requestId:'));
        expect(vi.mocked(Modal.alert).mock.calls.at(-1)?.[1]).toContain('home.database.transaction');
        expect(vi.mocked(Modal.alert).mock.calls.at(-1)?.[1]).toContain('approvals.failureTechnicalLabels.effectAttempted: false');
        expect(hook.getCurrent().panel).toBeNull();

        refusal = 'unrecognized';
        vi.mocked(Modal.alert).mockClear();
        await act(async () => { await hook.getCurrent().open(); });
        expect(vi.mocked(Modal.alert).mock.calls.at(-1)?.[1] === privateTransportMessage).toBe(false);
        expect(vi.mocked(Modal.alert).mock.calls.at(-1)?.[1]).toBe('sessionBoard.item.network.failed');
        const unrecognizedDetails = vi.mocked(Modal.alert).mock.calls.at(-1)?.[2]?.find(button => button.text === 'approvals.technicalDetails');
        expect(unrecognizedDetails).toBeDefined();
        await act(async () => { unrecognizedDetails?.onPress?.(); });
        expect(vi.mocked(Modal.alert).mock.calls.at(-1)?.[1]?.includes(privateTransportMessage)).toBe(false);
        expect(hook.getCurrent().panel).toBeNull();

        refusal = null;
        await act(async () => { await hook.getCurrent().open(); });
        expect(hook.getCurrent().panel).not.toBeNull();
        } finally {
            await hook.unmount();
        }
    });

    it('retains the typed network save refusal and keeps the editor open for retry', async () => {
        let refused = true;
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'owner', encryptionMode: 'plain' });
        const { row, head, served } = await setup('html', undefined, false, request => {
            if (request.path !== '/v1/artifacts/document' || request.method === 'GET') return undefined;
            return refused ? Response.json({ error: 'database_transaction_timeout', statusCode: 503, transactionOutcome: 'rolled_back' }, { status: 503 })
                : artifacts.handle(request.path, { method: request.method, body: JSON.stringify(request.body) }) ?? undefined;
        });
        head.body = encodePlainArtifactStoredContent({ body: '<!doctype html><h1>Saved HTML</h1>' });
        artifacts.replaceStoredRow(head);
        const anchorRef = React.createRef<React.ComponentRef<typeof import('react-native').View>>();
        const hook = await renderHook(() => useArtifactNetworkEditor(row, true, anchorRef));
        try {
        await act(async () => { await hook.getCurrent().open(); });
        const panel = hook.getCurrent().panel;
        if (!panel) throw new Error('Expected the opened network editor');
        vi.mocked(Modal.alert).mockClear();
        const choice = { mode: 'origins' as const, origins: ['https://example.com'] };
        await act(async () => {
            await expect(panel.props.children.props.onSave(choice)).resolves.toMatchObject({ ok: false, message: expect.any(String) });
        });
        expect(served.requests).toContainEqual(expect.objectContaining({ path: '/v1/artifacts/document', method: 'POST' }));
        const details = vi.mocked(Modal.alert).mock.calls.at(-1)?.[2]?.find(button => button.text === 'approvals.technicalDetails');
        expect(details).toBeDefined();
        await act(async () => { details?.onPress?.(); });
        expect(Modal.alert).toHaveBeenLastCalledWith('approvals.technicalDetails', expect.stringContaining('approvals.failureTechnicalLabels.requestId:'));
        expect(vi.mocked(Modal.alert).mock.calls.at(-1)?.[1]).toContain('home.database.transaction');
        expect(vi.mocked(Modal.alert).mock.calls.at(-1)?.[1]).toContain('approvals.failureTechnicalLabels.effectAttempted: false');
        expect(hook.getCurrent().panel).not.toBeNull();
        refused = false;
        await act(async () => { await expect(panel.props.children.props.onSave(choice)).resolves.toEqual({ ok: true }); });
        } finally {
            await hook.unmount();
        }
    });

    it('hydrates presented Doc titles only for the current Account scope', async () => {
        const artifactHome = createArtifactStoreBoundary({ ownerAccountId: () => 'owner', encryptionMode: 'plain' });
        const { served, head } = await setup('document', undefined, false, request => request.path === '/v1/artifacts/read'
            ? artifactHome.handle(request.path, { method: request.method, body: JSON.stringify(request.body) }) ?? undefined : undefined, true);
        artifactHome.replaceStoredRow(head);
        const scope = captureActiveServerAccountScopeLifetime()?.scope;
        if (!scope) throw new Error('The test Home must be applied');
        getStorage().setState({ profileScope: scope });
        const artifactIds = ['document'];
        function Presented({ children }: React.PropsWithChildren) {
            return <PluginSurfaceFocusEligibilityProvider active={false} presentationActive>{children}</PluginSurfaceFocusEligibilityProvider>;
        }
        const hook = await renderHook(({ subject }) => useArtifactTitleProjections(subject, artifactIds), {
            initialProps: { subject: { ...scope, accountId: 'retired-owner' } }, wrapper: Presented,
        });
        try {
            expect(hook.getCurrent()).toEqual([null]);
            expect(served.requests.filter(request => request.path === '/v1/artifacts/read')).toHaveLength(0);
            await hook.rerender({ subject: scope });
            await vi.waitFor(() => expect(hook.getCurrent()).toEqual(['Saved']));
            expect(served.requests.filter(request => request.path === '/v1/artifacts/read')).toHaveLength(1);
        } finally {
            await hook.unmount();
        }
    });

    it('requires the addressed Profile consent on the retained Workflow New round', async () => {
        const reviewId = 'review-workflow-new-round';
        const nativeReads = installSessionActionRpcBoundary(request => {
            if (request.method.endsWith(RPC_METHODS.CAPABILITIES_DESCRIBE)) return EXECUTION_RUN_CAPABILITIES_DESCRIBE_FIXTURE;
            if (request.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_GET)
                && request.params && typeof request.params === 'object' && 'includeStructured' in request.params
                && request.params.includeStructured === true) {
                return { ok: false, errorCode: 'run_not_found', error: 'This prior executable leaf is no longer available' };
            }
            throw new Error(`A Workflow repeat must not replay its leaf RPC: ${request.method}`);
        });
        const runId = '11111111-1111-4111-8111-111111111111';
        const profileId = 'plugin.review/paid';
        const profileSourceCustody = { kind: 'development' as const, registeredRootId: 'selected-root' };
        const selected = ReviewStartInputSchema.parse({ profileId, profileSourceCustody, scope: 'repository', instructions: 'Review this repository.', reviewers: [
            { kind: 'engine', engineId: 'codex' },
            { kind: 'session', session: { serverId: 'review-home', sessionId: 'existing-reviewer' } },
            { kind: 'person', principal: { kind: 'account', accountId: 'owner' }, required: false },
        ] });
        const built = buildReviewStepsWorkflowV1(selected, { reviewId, roundOrdinal: 1 });
        const accepted = await materializeWorkflowAcceptedSnapshotV1({ definition: built.definition,
            context: { source: { kind: 'inline' }, inputs: built.inputs, machineId: 'review-machine', executionTarget: { kind: 'session' },
                workspaceTarget: { project: { machineId: 'review-machine', directory: '/repo', checkoutRootPath: '/repo' } },
                origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } } }, admission: { kind: 'user' },
            effects: { resolveTargetAvailability: async () => true,
                resolveSessionTarget: async () => ({ address: { serverId: 'review-home', sessionId: 'existing-reviewer' }, machineId: 'review-machine' }),
                admitSessionAuthority: async () => true,
                readActionContract: async id => {
                    const action = actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)));
                    return { inputSchema: StrictJsonValueSchema.parse(action.inputSchema), outputSchema: StrictJsonValueSchema.parse(action.outputSchema ?? {}) };
                } } });
        if (!accepted.ok) throw new Error(`Review fixture admission failed: ${accepted.error.code}`);
        const run = createWorkflowRunSummaryFixture({ id: runId, ownerAccountId: 'owner', origin: { kind: 'direct' },
            machineId: 'review-machine', state: 'succeeded' });
        const acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
            binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'owner', runId }, acceptedSnapshot: accepted.snapshot }));
        const keyCensus = WorkflowRunRecipientCensusResponseV1Schema.parse({ runId, ownerAccountId: 'owner', access: 'owner',
            encryptionMode: 'plain', dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [], visibleTeamId: null,
            ownerAccountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null } });
        const record: DecryptedArtifact = { id: reviewId, title: 'Composed Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Composed Review' },
            body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2,
                reviewerIds: ['step-1-reviewer-1', 'step-1-reviewer-2'], runs: [{ kind: 'workflow', runId },
                    { kind: 'execution', runId: 'leaf-that-must-not-repeat', machineId: 'review-machine' }],
                reviewerDisplayNames: { 'step-1-reviewer-2': 'Review this change.' },
                reviewerAgentIds: { 'step-1-reviewer-2': 'happier.agent.claude/claude' } }] }),
            ownerAccountId: 'owner', access: 'owner', storageMode: 'plain', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        let http: Pick<Awaited<ReturnType<typeof createExternalActionAccountHttpBoundary>>, 'handle'> | undefined;
        const starts: unknown[] = [];
        const { served, artifacts } = await setup('document', undefined, false, request => {
            if (request.path === '/v1/reviews/get') return Response.json(reviewDetailResponse(record));
            if (request.path === '/v1/reviews/comments') return Response.json({ items: [], cursor: null });
            if (request.path === '/v1/features' || request.path === '/v1/features/authenticated') return Response.json(FeaturesResponseSchema.parse({ features: {
                workflows: { enabled: true }, automations: { enabled: true }, execution: { runs: { enabled: true } },
                encryption: { plaintextStorage: { enabled: true }, accountOptOut: { enabled: true } } },
                capabilities: { serverIdentity: { serverIdentityId: 'srv_review_new_round_workflow' } } }));
            if (request.path === '/v3/automations/runs/workflow-storage') {
                const operation = (request.body as { operation: string }).operation;
                if (operation === 'get') return Response.json({ run, acceptedEnvelope, checkpointEnvelope: null, resultEnvelope: null, keyCensus });
                if (operation === 'invocations.list') {
                    // The started round's first step refuses: nothing records the round on the Review itself.
                    const startedRunId = (request.body as { runId: string }).runId;
                    if (startedRunId === runId) return Response.json({ invocations: [], parentRevision: run.revision, keyCensus, progressEnvelopesByInvocationId: {} });
                    const index = createWorkflowInvocationIndexFixture({ runId: startedRunId, lifecycle: 'failed' });
                    return Response.json({ invocations: [index], parentRevision: run.revision, keyCensus: { ...keyCensus, runId: startedRunId },
                        progressEnvelopesByInvocationId: { [index.id]: serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
                            mode: 'plain', binding: { v: 1, purpose: 'invocation_progress', accountId: 'owner', runId: startedRunId, recordId: index.id, sequence: index.sequence,
                                parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: index.attempt }, progress: { kind: 'happier.workflow-progress.v1', blockKind: 'action',
                                logicalInvocationRecordId: index.id, attempt: index.attempt, invocationPath: { blockId: 'prepare', scope: [] },
                                reason: { code: 'plugin_action_form_connected_account_options_unavailable', message: 'The pull request could not be read' } } })) } });
                }
                if (operation === 'run-key.census') return Response.json(keyCensus);
            }
            if (http && (request.path.startsWith('/v1/actions/') || request.path.startsWith('/v1/machines')))
                return http.handle(request.url, { method: request.method, headers: request.headers,
                    ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }).then(response => {
                    if (!response) throw new Error(`Unserved Workflow boundary: ${request.path}`);
                    return response;
                });
        }, false, true, 'srv_review_new_round_workflow');
        artifacts.replaceStoredRow(createPlainArtifactHttpFixture(record, 'owner'));
        const workflowHttp = await createScmRunActionHttpBoundary({ serverUrl: served.homes.owner!.serverUrl, serverIdentityId: 'srv_review_new_round_workflow',
            accountId: 'owner', machineId: 'review-machine', actionIds: ['workflow.run.start'], execute(_actionId, input) {
                starts.push(input);
                return { run: createWorkflowRunSummaryFixture({ id: (input as { runId: string }).runId,
                    ownerAccountId: 'owner', origin: { kind: 'direct' }, machineId: 'review-machine' }), admission: 'created' };
            } });
        const inventoryHttp = await createExternalActionAccountHttpBoundary({ serverUrl: served.homes.owner!.serverUrl,
            serverIdentityId: 'srv_review_new_round_workflow', accountId: 'owner', machineId: 'review-machine',
            actionId: 'review.engines.list', tokenEpoch: 0, requesterInvocation: 'none', execute(input) {
                expect(input).toMatchObject({ profileSelections: [{ engineId: 'codex', profileId, profileSourceCustody }] });
                const engine = { engineId: 'codex', value: 'codex', label: 'Codex',
                    enabled: true, capabilities: { structuredNarration: false } };
                return ReviewEngineInventorySchema.parse({ items: [engine], selectionItems: [
                    { ...engine, profileId, profileSourceCustody: { kind: 'development', registeredRootId: 'stale-root' },
                        enabled: false, available: false, unavailableCode: 'execution_run_profile_stale' },
                    { ...engine, profileId, profileSourceCustody,
                        costConsent: { optionKey: 'acceptCharge', title: 'Approve paid review' } },
                ] });
            } });
        http = { handle: async (url, init) => await inventoryHttp.handle(url, init) ?? workflowHttp.handle(url, init) };
        const scope = captureActiveServerAccountScopeLifetime()?.scope;
        if (!scope) throw new Error('The test Home must be applied');
        vi.mocked(Modal.show).mockClear();
        vi.mocked(Modal.confirm).mockResolvedValue(true);
        const row = { ...record, sourceServerId: scope.serverId };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={row} presentation="page" />);
        let confirmation: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            expect(served.requests.filter(request => (request.body as { operation?: string })?.operation === 'get')).toHaveLength(0);
            await waitForHomeGovernance(() => expect(screen.tree.root.findByProps({ testID: 'review-detail:header' }).props.pagePrimaryAction?.title)
                .toBe('reviewWalkthrough.detail.newRound'));
            await act(async () => screen.tree.root.findByProps({ testID: 'review-detail:header' }).props.pagePrimaryAction.onPress());
            await waitForHomeGovernance(() => expect(Modal.show).toHaveBeenCalled());
            const dialog = vi.mocked(Modal.show).mock.calls.at(-1)?.[0];
            if (!dialog) throw new Error('Expected New round confirmation');
            const chrome = { current: null as import('@/modal/types').CustomModalChromeCardConfig | null };
            const Component = dialog.component as React.ComponentType<CustomModalInjectedProps>;
            const closed = vi.fn();
            confirmation = await renderScreen(<Component {...dialog.props} onClose={closed}
                setChrome={value => { chrome.current = value as typeof chrome.current; }} />);
            await waitForHomeGovernance(() => expect(confirmation!.findByTestId('review-new-round:reviewer:step-1-reviewer-3')).not.toBeNull());
            const text = JSON.stringify(confirmation.tree.toJSON());
            // The Session reviewer has the name the Review page gives it: its Agent.
            expect(confirmation.getTextContent()).toContain(resolveAgentCatalogTitle('claude'));
            expect(confirmation.getTextContent()).not.toContain('session.collaboration.discussion.participants.session');
            expect(text).toContain(asSentence('reviewWalkthrough.detail.startsFresh'));
            expect(text).toContain(asSentence('reviewWalkthrough.detail.continuesSession'));
            expect(text).toContain('reviewWalkthrough.detail.askedAgain');
            expect(text).toContain('reviewWalkthrough.detail.optional');
            expect(confirmation.findByTestId('review-start-cost-consent')).not.toBeNull();
            if (!chrome.current) throw new Error('Expected confirmation footer');
            const footer = await renderScreen(<>{chrome.current.footer}</>);
            try {
                expect(footer.findHostByTestId('review-new-round:start')?.props.accessibilityState?.disabled).toBe(true);
                await confirmation.pressByTestIdAsync('review-start-cost-consent');
                await waitForHomeGovernance(async () => {
                    await footer.update(<>{chrome.current!.footer}</>);
                    expect(footer.findHostByTestId('review-new-round:start')?.props.accessibilityState?.disabled).toBe(false);
                });
                await footer.pressByTestIdAsync('review-new-round:start');
                await waitForHomeGovernance(() => expect(closed).toHaveBeenCalledOnce());
            } finally { await footer.unmount(); }
            expect(starts).toHaveLength(1);
            expect(starts[0]).toMatchObject({ source: { replay: { runId, intent: 'another_round' } } });
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-detail:new-round-failed')).not.toBeNull());
            expect(screen.getTextContent()).toContain('The pull request could not be read');
            expect(served.requests.filter(request => request.path === '/v1/actions/execution.run.get'
                || request.path === '/v1/actions/execution.run.action')).toHaveLength(0);
            expect(nativeReads.filter(request => request.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_ACTION)
                || request.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_GET) && !(request.params && typeof request.params === 'object'
                    && 'includeStructured' in request.params && request.params.includeStructured === true))).toHaveLength(0);
        } finally { await confirmation?.unmount(); await screen.unmount(); }
    });
    it('retries only a reviewer that did not finish, from its Runs row, as a new round of the same Workflow (lab detail-runs)', async () => {
        const reviewId = 'review-workflow-retry';
        const nativeReads = installSessionActionRpcBoundary(request => {
            if (request.method.endsWith(RPC_METHODS.CAPABILITIES_DESCRIBE)) return EXECUTION_RUN_CAPABILITIES_DESCRIBE_FIXTURE;
            if (request.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_GET)
                && request.params && typeof request.params === 'object' && 'includeStructured' in request.params
                && request.params.includeStructured === true) {
                return { ok: false, errorCode: 'run_not_found', error: 'This prior executable leaf is no longer available' };
            }
            throw new Error(`A Workflow repeat must not replay its leaf RPC: ${request.method}`);
        });
        const runId = '11111111-1111-4111-8111-111111111111';
        const selected = ReviewStartInputSchema.parse({ scope: 'repository', instructions: 'Review this repository.', reviewers: [
            { kind: 'engine', engineId: 'codex' },
            { kind: 'session', session: { serverId: 'review-home', sessionId: 'existing-reviewer' } },
            { kind: 'person', principal: { kind: 'account', accountId: 'owner' }, required: false },
        ] });
        const built = buildReviewStepsWorkflowV1(selected, { reviewId, roundOrdinal: 1 });
        const accepted = await materializeWorkflowAcceptedSnapshotV1({ definition: built.definition,
            context: { source: { kind: 'inline' }, inputs: built.inputs, machineId: 'review-machine', executionTarget: { kind: 'session' },
                workspaceTarget: { project: { machineId: 'review-machine', directory: '/repo', checkoutRootPath: '/repo' } },
                origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' } } }, admission: { kind: 'user' },
            effects: { resolveTargetAvailability: async () => true,
                resolveSessionTarget: async () => ({ address: { serverId: 'review-home', sessionId: 'existing-reviewer' }, machineId: 'review-machine' }),
                admitSessionAuthority: async () => true,
                readActionContract: async id => {
                    const action = actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)));
                    return { inputSchema: StrictJsonValueSchema.parse(action.inputSchema), outputSchema: StrictJsonValueSchema.parse(action.outputSchema ?? {}) };
                } } });
        if (!accepted.ok) throw new Error(`Review fixture admission failed: ${accepted.error.code}`);
        const run = createWorkflowRunSummaryFixture({ id: runId, ownerAccountId: 'owner', origin: { kind: 'direct' },
            machineId: 'review-machine', state: 'succeeded' });
        const acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain',
            binding: { v: 1, purpose: 'accepted_snapshot', accountId: 'owner', runId }, acceptedSnapshot: accepted.snapshot }));
        const keyCensus = WorkflowRunRecipientCensusResponseV1Schema.parse({ runId, ownerAccountId: 'owner', access: 'owner',
            encryptionMode: 'plain', dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [], visibleTeamId: null,
            ownerAccountCurrentness: { mode: 'plain', version: 1, contentKeyFingerprint: null } });
        const record: DecryptedArtifact = { id: reviewId, title: 'Composed Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Composed Review' },
            body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'partial', startedAt: 1, finishedAt: 2,
                reviewerIds: ['step-1-reviewer-1', 'step-1-reviewer-2'], runs: [{ kind: 'workflow', runId },
                    { kind: 'execution', runId: 'leaf-that-must-not-repeat', machineId: 'review-machine' }],
                // The settled round's own per-reviewer results: Codex finished, the Session reviewer did not.
                reviewerOutcomes: [{ reviewerId: 'step-1-reviewer-1', displayName: 'Codex', outcome: 'completed' },
                    { reviewerId: 'step-1-reviewer-2', displayName: 'Existing reviewer', outcome: 'failed' }] }] }),
            ownerAccountId: 'owner', access: 'owner', storageMode: 'plain', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        let http: Pick<Awaited<ReturnType<typeof createExternalActionAccountHttpBoundary>>, 'handle'> | undefined;
        const starts: unknown[] = [];
        const { served, artifacts } = await setup('document', undefined, false, request => {
            if (request.path === '/v1/reviews/get') return Response.json(reviewDetailResponse(record));
            if (request.path === '/v1/reviews/comments') return Response.json({ items: [], cursor: null });
            if (request.path === '/v1/features' || request.path === '/v1/features/authenticated') return Response.json(FeaturesResponseSchema.parse({ features: {
                workflows: { enabled: true }, automations: { enabled: true }, execution: { runs: { enabled: true } },
                encryption: { plaintextStorage: { enabled: true }, accountOptOut: { enabled: true } } },
                capabilities: { serverIdentity: { serverIdentityId: 'srv_review_new_round_workflow' } } }));
            if (request.path === '/v3/automations/runs/workflow-storage') {
                const operation = (request.body as { operation: string }).operation;
                if (operation === 'get') return Response.json({ run, acceptedEnvelope, checkpointEnvelope: null, resultEnvelope: null, keyCensus });
                if (operation === 'invocations.list') return Response.json({ invocations: [], parentRevision: run.revision, keyCensus, progressEnvelopesByInvocationId: {} });
                if (operation === 'run-key.census') return Response.json(keyCensus);
            }
            if (http && (request.path.startsWith('/v1/actions/') || request.path.startsWith('/v1/machines')))
                return http.handle(request.url, { method: request.method, headers: request.headers,
                    ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }).then(response => {
                    if (!response) throw new Error(`Unserved Workflow boundary: ${request.path}`);
                    return response;
                });
        }, false, true, 'srv_review_new_round_workflow');
        artifacts.replaceStoredRow(createPlainArtifactHttpFixture(record, 'owner'));
        const workflowHttp = await createScmRunActionHttpBoundary({ serverUrl: served.homes.owner!.serverUrl, serverIdentityId: 'srv_review_new_round_workflow',
            accountId: 'owner', machineId: 'review-machine', actionIds: ['workflow.run.start'], execute(_actionId, input) {
                starts.push(input);
                return { run: createWorkflowRunSummaryFixture({ id: (input as { runId: string }).runId,
                    ownerAccountId: 'owner', origin: { kind: 'direct' }, machineId: 'review-machine' }), admission: 'created' };
            } });
        const inventoryHttp = await createExternalActionAccountHttpBoundary({ serverUrl: served.homes.owner!.serverUrl,
            serverIdentityId: 'srv_review_new_round_workflow', accountId: 'owner', machineId: 'review-machine',
            actionId: 'review.engines.list', tokenEpoch: 0, requesterInvocation: 'none', execute() {
                return ReviewEngineInventorySchema.parse({ items: [{ engineId: 'codex', value: 'codex', label: 'Codex',
                    enabled: true, capabilities: { structuredNarration: false } }] });
            } });
        http = { handle: async (url, init) => await inventoryHttp.handle(url, init) ?? workflowHttp.handle(url, init) };
        const scope = captureActiveServerAccountScopeLifetime()?.scope;
        if (!scope) throw new Error('The test Home must be applied');
        vi.mocked(Modal.show).mockClear();
        vi.mocked(Modal.confirm).mockResolvedValue(true);
        const row = { ...record, sourceServerId: scope.serverId };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={row} presentation="page" />);
        let confirmation: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            expect(served.requests.filter(request => (request.body as { operation?: string })?.operation === 'get')).toHaveLength(0);
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-detail:tab:runs')).not.toBeNull());
            await screen.pressByTestIdAsync('review-detail:tab:runs');
            // Retry stands only on the reviewer that did not finish.
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-detail:run-retry:step-1-reviewer-2')).not.toBeNull());
            expect(screen.findByTestId('review-detail:run-retry:step-1-reviewer-1')).toBeNull();
            await screen.pressByTestIdAsync('review-detail:run-retry:step-1-reviewer-2');
            await waitForHomeGovernance(() => expect(Modal.show).toHaveBeenCalled());
            const dialog = vi.mocked(Modal.show).mock.calls.at(-1)?.[0];
            if (!dialog) throw new Error('Expected New round confirmation');
            const chrome = { current: null as import('@/modal/types').CustomModalChromeCardConfig | null };
            const Component = dialog.component as React.ComponentType<CustomModalInjectedProps>;
            const closed = vi.fn();
            confirmation = await renderScreen(<Component {...dialog.props} onClose={closed}
                setChrome={value => { chrome.current = value as typeof chrome.current; }} />);
            // The next round names only the retried reviewer.
            await waitForHomeGovernance(() => expect(confirmation!.findByTestId('review-new-round:reviewer:step-1-reviewer-2')).not.toBeNull());
            expect(confirmation.findByTestId('review-new-round:reviewer:step-1-reviewer-1')).toBeNull();
            expect(confirmation.findByTestId('review-new-round:reviewer:step-1-reviewer-3')).toBeNull();
            if (!chrome.current) throw new Error('Expected confirmation footer');
            const footer = await renderScreen(<>{chrome.current.footer}</>);
            try {
                await waitForHomeGovernance(async () => {
                    await footer.update(<>{chrome.current!.footer}</>);
                    expect(footer.findHostByTestId('review-new-round:start')?.props.accessibilityState?.disabled).toBe(false);
                });
                await footer.pressByTestIdAsync('review-new-round:start');
                await waitForHomeGovernance(() => expect(closed).toHaveBeenCalledOnce());
            } finally { await footer.unmount(); }
            expect(starts).toHaveLength(1);
            expect(starts[0]).toMatchObject({ source: { replay: { runId, intent: 'another_round', reviewerIds: ['step-1-reviewer-2'] } } });
            expect(served.requests.filter(request => request.path === '/v1/actions/execution.run.get'
                || request.path === '/v1/actions/execution.run.action')).toHaveLength(0);
            expect(nativeReads.filter(request => request.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_ACTION)
                || request.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_GET) && !(request.params && typeof request.params === 'object'
                    && 'includeStructured' in request.params && request.params.includeStructured === true))).toHaveLength(0);
        } finally { await confirmation?.unmount(); await screen.unmount(); }
    });
    it.each(['session', 'detached', 'ended', 'saved-work'] as const)('previews native Review New round continuity before one explicit start (%s)', async mode => {
        const serverIdentityId = `srv_review_new_round_${mode}`;
        const reviewId = `review-new-round-${mode}`;
        const run = ExecutionRunPublicStateSchema.parse({ runId: 'retained-reviewer', callId: 'call', sidechainId: 'sidechain',
            intent: 'review', backendTarget: { kind: 'builtInAgent', agentId: 'claude' }, display: { title: 'Retained reviewer' },
            permissionMode: 'default', retentionPolicy: mode === 'detached' || mode === 'saved-work' ? 'ephemeral' : 'resumable',
            // A finite engine that resumes an interrupted scan reports saved work on its retained Run.
            ...(mode === 'saved-work' ? { reviewSavedWorkAvailable: true } : {}),
            runClass: 'bounded', ioMode: 'request_response', status: 'succeeded', startedAtMs: 1, finishedAtMs: 2,
            lifecycle: { v: 1, state: mode === 'ended' ? 'unavailable' : 'current' } });
        const reference = { kind: 'execution', runId: run.runId, machineId: 'review-machine',
            ...(mode === 'session' ? { sessionId: 'review-session' } : {}) };
        const record: DecryptedArtifact = { id: reviewId, title: 'Native Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Native Review' },
            body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2,
                reviewerIds: ['step-1-reviewer-1'], runs: [reference] }] }), ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const starts: unknown[] = [];
        let reads = 0;
        const nativeStart = (input: unknown) => {
            starts.push(input);
            return { ok: true, result: { runId: 'next-reviewer', callId: 'next-call', sidechainId: 'next-sidechain',
                reviewRound: { reviewId, roundOrdinal: 2 } } };
        };
        installSessionActionRpcBoundary(request => {
            if (request.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_GET)) {
                if (!(request.params && typeof request.params === 'object' && 'includeStructured' in request.params
                    && request.params.includeStructured === true)) reads++;
                return { run };
            }
            if (request.method.endsWith(RPC_METHODS.CAPABILITIES_DESCRIBE)) return EXECUTION_RUN_CAPABILITIES_DESCRIBE_FIXTURE;
            if (request.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_ACTION)) {
                return nativeStart(request.params);
            }
            throw new Error(`Unexpected native Review RPC: ${request.method}`);
        });
        const reviewerSession = createSessionFixture({ id: 'review-session', active: true,
            metadata: { path: '/repo', host: 'test', machineId: 'review-machine' } });
        const sessions = createSessionMetadataHttpBoundary(() => ({ 'review-session': reviewerSession }));
        let http: Pick<Awaited<ReturnType<typeof createExternalActionAccountHttpBoundary>>, 'handle'> | undefined;
        const { served, artifacts } = await setup('document', undefined, false, request => {
            if (request.path === '/v1/reviews/get') return Response.json(reviewDetailResponse(record));
            if (request.path === '/v1/reviews/comments') return Response.json({ items: [], cursor: null });
            if (request.path === '/v1/features' || request.path === '/v1/features/authenticated') return Response.json(FeaturesResponseSchema.parse({ features: {
                execution: { runs: { enabled: true } }, encryption: { plaintextStorage: { enabled: true }, accountOptOut: { enabled: true } } },
                capabilities: { serverIdentity: { serverIdentityId } } }));
            if (http && (request.path.startsWith('/v1/actions/') || request.path.startsWith('/v1/machines')))
                return http.handle(request.url, { method: request.method, headers: request.headers,
                    ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }).then(response => {
                    if (!response) throw new Error(`Unserved native Review boundary: ${request.path}`);
                    return response;
                });
            const machine = createPlainMachineReadHttpResponseFixture(request.path, { method: request.method,
                ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }, 'owner');
            if (machine) return machine;
            const response = sessions.handle(request.url, { method: request.method,
                ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) });
            if (response) return response;
        }, false, true, serverIdentityId);
        artifacts.replaceStoredRow(createPlainArtifactHttpFixture(record, 'owner'));
        const inventoryHttp = await createExternalActionAccountHttpBoundary({ serverUrl: served.homes.owner!.serverUrl, serverIdentityId,
            accountId: 'owner', machineId: 'review-machine', actionId: 'review.engines.list', tokenEpoch: 0,
            requesterInvocation: 'none', execute() {
                return ReviewEngineInventorySchema.parse({ items: [{ engineId: 'claude', value: 'claude', label: 'Claude',
                    enabled: true, capabilities: { structuredNarration: false } }] });
            } });
        const detachedStartHttp = await createScmRunActionHttpBoundary({ serverUrl: served.homes.owner!.serverUrl, serverIdentityId,
            accountId: 'owner', machineId: 'review-machine', actionIds: ['review.new_round'], execute(_actionId, input) {
                const result = nativeStart(input);
                return result.ok ? result.result : result;
            } });
        http = { handle: async (url, init) => await inventoryHttp.handle(url, init) ?? detachedStartHttp.handle(url, init) };
        const scope = captureActiveServerAccountScopeLifetime()?.scope;
        if (!scope) throw new Error('The test Home must be applied');
        if (mode === 'session') getStorage().getState().applySessions([{ ...reviewerSession, serverId: scope.serverId }]);
        vi.mocked(Modal.show).mockClear();
        vi.mocked(Modal.confirm).mockResolvedValue(true);
        const row = { ...record, sourceServerId: scope.serverId };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={row} presentation="page" />);
        let confirmation: Awaited<ReturnType<typeof renderScreen>> | undefined;
        try {
            expect(reads).toBe(0);
            await waitForHomeGovernance(() => expect(screen.tree.root.findByProps({ testID: 'review-detail:header' }).props.pagePrimaryAction?.title)
                .toBe('reviewWalkthrough.detail.newRound'));
            await act(async () => screen.tree.root.findByProps({ testID: 'review-detail:header' }).props.pagePrimaryAction.onPress());
            await waitForHomeGovernance(() => expect(Modal.show).toHaveBeenCalled());
            const dialog = vi.mocked(Modal.show).mock.calls.at(-1)?.[0];
            if (!dialog) throw new Error('Expected New round confirmation');
            const chrome = { current: null as import('@/modal/types').CustomModalChromeCardConfig | null };
            // Modal hosting is a platform boundary; the confirmation, header demand and Action stay real.
            const Component = dialog.component as React.ComponentType<CustomModalInjectedProps>;
            const closed = vi.fn();
            confirmation = await renderScreen(<Component {...dialog.props} onClose={closed}
                setChrome={value => { chrome.current = value as typeof chrome.current; }} />);
            await waitForHomeGovernance(() => expect(confirmation!.findByTestId(`review-new-round:reviewer:${run.runId}`)).not.toBeNull());
            expect(reads).toBe(1);
            expect(starts).toHaveLength(0);
            expect(JSON.stringify(confirmation.tree.toJSON())).toContain(asSentence(mode === 'session'
                ? 'reviewWalkthrough.detail.continuesSession' : mode === 'saved-work' ? 'reviewWalkthrough.detail.continuesSavedWork'
                : 'reviewWalkthrough.detail.startsFresh'));
            if (!chrome.current) throw new Error('Expected confirmation footer');
            const footer = await renderScreen(<>{chrome.current.footer}</>);
            try {
                await waitForHomeGovernance(async () => {
                    await footer.update(<>{chrome.current!.footer}</>);
                    expect(footer.findHostByTestId('review-new-round:start')?.props.accessibilityState?.disabled).toBe(false);
                });
                await footer.pressByTestIdAsync('review-new-round:start');
                await waitForHomeGovernance(() => expect(starts).toHaveLength(1));
            } finally { await footer.unmount(); }
            await waitForHomeGovernance(() => expect(closed).toHaveBeenCalledOnce());
            if (mode === 'session') {
                expect(starts[0]).toMatchObject({ runId: run.runId, actionId: 'review.new_round', input: {} });
            } else {
                expect(starts[0]).toMatchObject({ runId: run.runId, target: { kind: 'detached' } });
                expect(starts[0]).not.toHaveProperty('fresh');
            }
        } finally { await confirmation?.unmount(); await screen.unmount(); }
    });
    it('leads a completed person-only Review with New round while its verdict remains editable', async () => {
        const reviewId = 'review-people-new-round';
        const runRequests = installSessionActionRpcBoundary(request => {
            throw new Error(`A person-only Review has no executable Run: ${request.method}`);
        });
        const record: DecryptedArtifact = { id: reviewId, title: 'People Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'People Review' },
            body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2,
                reviewerIds: [], runs: [] }] }), ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'owner', encryptionMode: 'plain' });
        artifacts.replaceStoredRow(createPlainArtifactHttpFixture(record, 'owner'));
        const { served } = await setup('document', undefined, false, request => {
            if (request.path === '/v1/reviews/comments') return Response.json({ items: [], cursor: null });
            if (request.path === '/v1/reviews/get') return Response.json({ review: {
                reviewId, projectSourceId: null, workflowId: null, subjectKind: 'repository', sourceKind: 'direct',
                state: 'completed', currentRoundOrdinal: 1, startedAt: 1, finishedAt: 2, createdAt: 1, updatedAt: 2,
                counts: { total: 0, needsDecision: 0 } }, human: { reviewId, roundOrdinal: 1,
                requests: [{ id: 'required-person', roundOrdinal: 1, principal: { kind: 'account', accountId: 'owner' }, required: true, needsAccess: false },
                    { id: 'optional-person', roundOrdinal: 1, principal: { kind: 'account', accountId: 'other' }, required: false, needsAccess: false }],
                verdicts: [{ accountId: 'owner', roundOrdinal: 1, verdict: 'approve', submittedAt: 2, revision: 1 }],
                needsYou: { reviewId, roundOrdinal: 1, reason: 'review_needs_you', needsYou: false,
                    requestedVerdict: false, pendingDecisions: false, canSubmitVerdict: true } } });
            if (request.path.startsWith('/v1/artifacts') && !request.path.includes('/document'))
                return artifacts.handle(request.path, { method: request.method,
                    ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined;
        }, false, true);
        const scope = captureActiveServerAccountScopeLifetime()?.scope;
        if (!scope) throw new Error('The test Home must be applied');
        vi.mocked(Modal.show).mockClear();
        const row = { ...record, sourceServerId: scope.serverId };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={row} presentation="page" />);
        try {
            await waitForHomeGovernance(() => expect(screen.tree.root.findByProps({ testID: 'review-detail:header' }).props.pagePrimaryAction?.title)
                .toBe('reviewWalkthrough.detail.newRound'));
            expect(screen.tree.root.findByProps({ testID: 'review-detail:more' }).props.actions
                .map((action: { id: string }) => action.id)).toContain('submit');
            await act(async () => { await screen.tree.root.findByProps({ testID: 'review-detail:header' }).props.pagePrimaryAction.onPress(); });
            await waitForHomeGovernance(() => expect(Modal.show).toHaveBeenCalled());
            const dialog = vi.mocked(Modal.show).mock.calls.at(-1)?.[0];
            const props = dialog?.props as { previousRound: number; reviewers: readonly { id: string; continuity: string; required: boolean }[];
                onStart(): Promise<{ ok: boolean }> };
            expect(props.previousRound).toBe(1);
            expect(props.reviewers).toEqual([expect.objectContaining({ id: 'required-person', continuity: 'asked_again', required: true }),
                expect.objectContaining({ id: 'optional-person', continuity: 'asked_again', required: false })]);
            await act(async () => { expect(await props.onStart()).toEqual({ ok: true }); });
            const saved = JSON.parse(artifacts.readPlainBody(reviewId) ?? 'null');
            expect(saved.rounds).toHaveLength(2);
            expect(saved.rounds[1]).toMatchObject({ ordinal: 2, state: 'completed', reviewerIds: [], runs: [] });
            expect(runRequests).toHaveLength(0);
            expect(served.requests.filter(request => request.path === '/v3/automations/runs/workflow-storage'
                || request.path.startsWith('/v1/actions/execution.run.') || request.path.startsWith('/v1/actions/workflow.run.'))).toHaveLength(0);
        } finally { await screen.unmount(); }
    });
    it.each(['plain', 'e2ee', 'substituted'] as const)('opens cold Review detail through one exact Artifact body read (%s)', async scenario => {
        const { Encryption } = await import('@/sync/encryption/encryption');
        const { ArtifactEncryption } = await import('@/sync/encryption/artifactEncryption');
        const { readReviewDetail } = await import('@/sync/api/reviews/detail');
        const { createServedHomeAccountToken } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
        const { createLegacyAccountEncryptionCurrentnessFixture } = await import('@/dev/testkit/fixtures/accountEncryptionCurrentness');
        const secret = new Uint8Array(32).fill(17);
        const encryption = await Encryption.create(secret);
        const requestedId = 'requested-review';
        const substitutedId = 'substituted-review';
        const mode = scenario === 'plain' ? 'plain' : 'e2ee';
        const verdictId = scenario === 'substituted' ? substitutedId : requestedId;
        const prose = { reviewId: verdictId, roundOrdinal: 1, accountId: 'owner', revision: 1, body: 'Saved review verdict prose' };
        const record = JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'completed', startedAt: 1,
            finishedAt: 2, reviewerIds: [], runs: [] }] });
        const artifacts = new Map<string, Artifact>();
        const artifactStore = createArtifactStoreBoundary({ ownerAccountId: () => 'owner', encryptionMode: mode });
        let verdictCiphertext = '';
        for (const [id, keyByte] of [[requestedId, 21], [substitutedId, 22]] as const) {
            const key = new Uint8Array(32).fill(keyByte);
            const codec = new ArtifactEncryption(key);
            const header = { kind: 'review.v1', title: id, reviewId: id, v: 1 };
            artifacts.set(id, { id, ownerAccountId: 'owner', access: 'owner', publicAudience: 'none', encryptionMode: mode,
                dataEncryptionKey: mode === 'plain' ? ARTIFACT_PLAIN_DATA_KEY_MARKER : encodeBase64(await encryption.encryptEncryptionKey(key, { suite: 'legacy', purpose: 'artifact' })),
                header: mode === 'plain' ? encodePlainArtifactStoredContent(header) : await codec.encryptHeader(header),
                body: mode === 'plain' ? encodePlainArtifactStoredContent({ body: record }) : await codec.encryptBody({ body: record }), headerVersion: 1, bodyVersion: 1,
                seq: 1, createdAt: 1, updatedAt: 1 });
            if (id === verdictId && mode === 'e2ee') verdictCiphertext = await codec.encryptHeader(prose);
        }
        for (const artifact of artifacts.values()) artifactStore.replaceStoredRow(artifact);
        const served = await serveActionHomes({ homes: [{ key: 'owner', serverUrl: 'https://review-codec-binding.test', accountId: 'owner',
            accountMode: mode,
            ...(mode === 'e2ee' ? { credentials: { token: createServedHomeAccountToken('owner'), secret: encodeBase64(secret, 'base64url') },
                encryptionCurrentness: () => createLegacyAccountEncryptionCurrentnessFixture({ secret }) } : {}) }], route: request => {
            if (request.path.startsWith('/v1/artifacts/')) return artifactStore.handle(request.path,
                { method: request.method, ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined;
            if (request.path === '/v1/reviews/comments') return Response.json({ items: [], cursor: null });
            if (request.path === '/v1/reviews/get') return Response.json({ review: { reviewId: requestedId,
                projectSourceId: null, workflowId: null, subjectKind: 'repository', sourceKind: 'direct', state: 'completed',
                currentRoundOrdinal: 1, startedAt: 1, finishedAt: 2, createdAt: 1, updatedAt: 2, counts: { total: 0, needsDecision: 0 } },
                human: { reviewId: verdictId, roundOrdinal: 1, requests: [], verdicts: [{ accountId: 'owner', roundOrdinal: 1,
                    verdict: 'approve', revision: 1, submittedAt: 2, content: mode === 'plain' ? { t: 'plain', v: prose } : { t: 'encrypted', c: verdictCiphertext } }],
                    needsYou: { reviewId: verdictId, roundOrdinal: 1, reason: 'review_needs_you', requestedVerdict: false,
                        pendingDecisions: false, needsYou: false, canSubmitVerdict: false } } });
            return createEmptyAccountBootstrapHttpResponse(request.url.pathname + request.url.search, { method: request.method }) ?? undefined;
        } });
        disposeHome = served.dispose;
        await loadSyncSingletonForTests();
        await upsertAndActivateServer({ serverUrl: served.homes.owner!.serverUrl, scope: 'device' });
        const initialized = sync as unknown as { credentials: AuthCredentials | null; encryption: Encryption | null };
        initialized.credentials = await TokenStorage.getCredentialsForServerUrl(served.homes.owner!.serverUrl);
        initialized.encryption = mode === 'e2ee' ? encryption : null;
        publishAppliedActiveServerSnapshot(getActiveServerSnapshot());
        const scope = { serverId: served.homes.owner!.id, accountId: 'owner' };
        if (scenario === 'substituted') {
            const result = await readReviewDetail(scope, requestedId, new AbortController().signal);
            expect(result).toMatchObject({ kind: 'failed', failure: { code: 'action_failed' } });
            expect(served.requests.filter(request => request.path === '/v1/artifacts/read').map(request => request.body))
                .toEqual([expect.objectContaining({ artifactIds: [requestedId] })]);
            return;
        }
        const screen = await renderScreen(<OpenView id={requestedId} />);
        try {
            const { getReviewDetailSnapshot, reviewDetailKey } = await import('@/sync/store/domains/reviews/detail');
            await waitForHomeGovernance(() => expect(getReviewDetailSnapshot(reviewDetailKey(scope, requestedId))
                .data?.human.verdicts[0]?.body).toBe(prose.body));
            await waitForHomeGovernance(() => expect(served.requests.filter(request => request.path === '/v1/reviews/comments')).toHaveLength(1));
            const exact = served.requests.filter(request => request.path === '/v1/artifacts/read'
                || request.path === `/v1/artifacts/${requestedId}`);
            expect(exact).toHaveLength(1);
            expect(served.requests.filter(request => request.path === '/v1/reviews/get')).toHaveLength(1);
        } finally { await screen.unmount(); }
    });
    it('keeps a retained human verdict visible after requests move to a later Review round', async () => {
        const reviewId = 'review-retained-human-verdict';
        const record: DecryptedArtifact = { id: reviewId, title: 'Historical people', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Historical people' },
            body: JSON.stringify({ v: 1, rounds: [1, 2, 3].map(ordinal => ({ ordinal, state: 'completed', startedAt: ordinal,
                finishedAt: ordinal + 1, reviewerIds: [], runs: [] })) }), ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 4 };
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'owner', encryptionMode: 'plain' });
        const storedRecord = createPlainArtifactHttpFixture(record, 'owner');
        artifacts.replaceStoredRow(storedRecord);
        const { served, scope } = await serveReviewHome(request => {
            if (request.path === `/v1/artifacts/${reviewId}` || request.path === '/v1/artifacts/read') {
                return artifacts.handle(request.path, { method: request.method,
                    ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined;
            }
            if (request.path === '/v1/reviews/comments') return Response.json({ items: [], cursor: null });
            if (request.path === '/v1/reviews/get') return Response.json({ review: {
                reviewId, projectSourceId: null, workflowId: null, subjectKind: 'repository', sourceKind: 'direct',
                state: 'completed', currentRoundOrdinal: 3, startedAt: 1, finishedAt: 4, createdAt: 1, updatedAt: 4,
                counts: { total: 0, needsDecision: 0 } }, human: { reviewId, roundOrdinal: 3,
                requests: [{ id: 'renewed-person', roundOrdinal: 3, principal: { kind: 'account', accountId: 'owner' },
                    required: true, needsAccess: false }],
                verdicts: [{ accountId: 'owner', roundOrdinal: 1, verdict: 'approve', submittedAt: 2, revision: 1,
                    content: { t: 'plain', v: { reviewId, roundOrdinal: 1, accountId: 'owner', revision: 1,
                        body: 'The original round is ready to merge.' } } }],
                needsYou: { reviewId, roundOrdinal: 3, reason: 'review_needs_you', needsYou: true,
                    requestedVerdict: true, pendingDecisions: false, canSubmitVerdict: true } } });
        });
        const screen = await renderScreen(<ArtifactView artifactId={reviewId}
            artifact={{ ...record, sourceServerId: scope.serverId }} presentation="page" />);
        try {
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('reviewWalkthrough.detail.waitingForYou'));
            expect(screen.getTextContent()).not.toContain('reviewWalkthrough.detail.verdictApproved');
            expect(screen.getTextContent()).not.toContain('The original round is ready to merge.');
            expect(screen.tree.root.findByProps({ testID: 'review-detail:header' }).props.pagePrimaryAction?.title)
                .toBe('reviewWalkthrough.detail.submitReview');
            await screen.pressByTestIdAsync('review-detail:round:1');
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain('The original round is ready to merge.'));
            await waitForHomeGovernance(() => expect(screen.findHostByTestId('review-detail:group:people')).not.toBeNull());
            expect(screen.getTextContent()).toContain('reviewWalkthrough.detail.you');
            expect(screen.getTextContent()).toContain('reviewWalkthrough.detail.verdictApproved');
            expect(screen.getTextContent()).not.toContain('reviewWalkthrough.detail.waitingForYou');
            expect(screen.getTextContent()).not.toContain('reviewWalkthrough.detail.optional');
            expect(screen.tree.root.findByProps({ testID: 'review-detail:header' }).props.pagePrimaryAction?.title)
                .not.toBe('reviewWalkthrough.detail.submitReview');
            await screen.pressByTestIdAsync('review-detail:round:3');
            expect(screen.getTextContent()).toContain('reviewWalkthrough.detail.waitingForYou');
            expect(screen.getTextContent()).not.toContain('reviewWalkthrough.detail.verdictApproved');
            expect(screen.getTextContent()).not.toContain('The original round is ready to merge.');
            expect(served.requests.filter(request => request.method !== 'GET' && request.path.includes('/verdict'))).toEqual([]);
            expect(served.requests.filter(request => request.path === '/v1/reviews/get')).toHaveLength(1);
            expect(served.requests.filter(request => request.path === `/v1/reviews/${reviewId}/human`)).toHaveLength(0);
        } finally { await screen.unmount(); }
    });
    it.each([
        { access: 'owner', canEdit: true, canManage: true, canShare: true },
        { access: 'admin', canEdit: true, canManage: true, canShare: true },
        { access: 'edit', canEdit: true, canManage: false, canShare: false },
        { access: 'view', canEdit: false, canManage: false, canShare: false },
        { access: undefined, canEdit: true, canManage: true, canShare: false },
    ] satisfies ReadonlyArray<{ access: DecryptedArtifact['access']; canEdit: boolean; canManage: boolean; canShare: boolean }>)('reports the document edit capability for $access access', async ({ access, canEdit, canManage, canShare }) => {
        const { row } = await setup('document');
        const hook = await renderHook(() => useArtifactOperations({ ...row, access }));
        try {
            expect(hook.getCurrent().canRead).toBe(true);
            expect(hook.getCurrent()).toMatchObject({ canEdit, canManage, canShare });
        } finally {
            await hook.unmount();
        }
    });

    it('offers Doc comments to a view grantee while withholding edits (signed-in link joiners comment as themselves)', async () => {
        const { row } = await setup('document');
        const viewer: DecryptedArtifact = { ...row, access: 'view', body: 'The garden keeps one cedar tree.' };
        const operations = await renderHook(() => useArtifactOperations(viewer));
        const collaboration = await renderHook(() => useDocCollaboration(viewer, false));
        try {
            expect(operations.getCurrent().canEdit).toBe(false);
            expect(collaboration.getCurrent()?.margin.startComment).toBeTypeOf('function');
        } finally {
            await collaboration.unmount();
            await operations.unmount();
        }
    });

    it('saves and reopens the Team document on its selected Home when a focused Home has the same Artifact id', async () => {
        const id = 'same-document-id';
        const teamId = 'team-a';
        const firstBody = 'The Team garden keeps two cedar trees.';
        const secondBody = 'The Team garden planted one more cedar.';
        const serverIdentityId = 'srv_team_document';
        let stored = {
            id, ownerAccountId: 'original-publisher', access: 'admin',
            publicAudience: 'none', encryptionMode: 'plain', headerVersion: 1, bodyVersion: 1,
            seq: 1, createdAt: 1, updatedAt: 1,
            header: encodePlainArtifactStoredContent({ kind: 'markdown', title: 'Team garden' }),
            body: encodePlainArtifactStoredContent({ body: firstBody }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
        };
        const served = await serveActionHomes({
            homes: [
                { key: 'team', serverUrl: 'https://team-doc-home.test', accountId: 'team-admin', serverIdentityId },
                { key: 'active', serverUrl: 'https://active-doc-home.test', accountId: 'active-owner' },
            ],
            route: request => {
                if (request.home === 'team') {
                    if (request.path === '/v1/features' || request.path === '/v1/features/authenticated') {
                        return Response.json(FeaturesResponseSchema.parse({ features: {
                            teams: { enabled: true }, encryption: { plaintextStorage: { enabled: true }, accountOptOut: { enabled: true } },
                        }, capabilities: { serverIdentity: { serverIdentityId } } }));
                    }
                    if (request.path === '/v1/teams/get') {
                        return Response.json(teamSummaryFixture({ id: teamId, name: 'Team garden',
                            capabilities: teamCapabilitiesFixture({ viewRoster: true }) }));
                    }
                    if (request.path === '/v1/artifacts' && request.method === 'GET') {
                        return Response.json({ items: [stored], hasUnclassified: false,
                            coverage: { status: 'complete', unclassifiedCount: 0 } });
                    }
                    if (request.path === `/v1/artifacts/${id}`) {
                        if (request.method === 'POST') {
                            const update = request.body as { header?: string; body: string; expectedHeaderVersion: number; expectedBodyVersion: number };
                            expect(update).toMatchObject({ expectedHeaderVersion: 1, expectedBodyVersion: 1 });
                            stored = { ...stored, header: update.header ?? stored.header, body: update.body,
                                headerVersion: 2, bodyVersion: 2, seq: 2, updatedAt: 2 };
                            return Response.json({ success: true, headerVersion: 2, bodyVersion: 2 });
                        }
                        return Response.json(stored);
                    }
                }
                return createEmptyAccountBootstrapHttpResponse(request.url.pathname + request.url.search, { method: request.method,
                    ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined;
            },
        });
        disposeHome = served.dispose;
        expect(await sync.awaitBootstrapForegroundAcquisition()).toBe(true);
        const home = served.homes.team!.id;
        const activeDocument: DecryptedArtifact = { id, title: 'Personal notes', header: { kind: 'markdown', title: 'Personal notes' },
            isDecrypted: true, body: 'Private notes from the focused Home.', storageMode: 'plain', ownerAccountId: 'active-owner',
            access: 'owner', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        getStorage().getState().addArtifact(activeDocument);
        getStorage().setState({ settings: { ...getStorage().getState().settings, markdownDefaultEditMode: 'raw' } });

        const lastRoute = () => {
            const href = reviewDestinationNavigation.push.mock.calls.at(-1)?.[0];
            expect(href).toBeDefined();
            const link = new URL(String(href), 'https://route.test');
            expect(link.searchParams.get('serverId')).toBe(home);
            return { id: decodeURIComponent(link.pathname.split('/').at(-1)!), ...Object.fromEntries(link.searchParams) };
        };
        reviewDestinationNavigation.push.mockClear();
        const list = await renderScreen(<TeamSharedKindScreen serverId={home} teamId={teamId} kind="projectDocuments" />);
        let documentParams: Record<string, string>;
        try {
            const rowId = `team-shared-kind-row:${id}`;
            await waitForHomeGovernance(() => expect(list.findHostByTestId(rowId)).toBeTruthy());
            await act(async () => { list.findHostByTestId(rowId)!.props.onPress(); });
            documentParams = lastRoute();
        } finally {
            await list.unmount();
        }

        reviewDestinationNavigation.params = documentParams;
        const document = await renderScreen(<ArtifactDetailScreen />);
        try {
            await waitForHomeGovernance(() => expect(document.getTextContent()).toContain(firstBody));
            reviewDestinationNavigation.push.mockClear();
            await document.pressByTestIdAsync('artifact:edit');
            reviewDestinationNavigation.params = lastRoute();
        } finally {
            await document.unmount();
        }

        const editor = await renderScreen(<EditArtifactScreen />);
        try {
            await waitForHomeGovernance(() => expect(editor.findByTestId('artifact-editor:body:source')?.props.value).toBe(firstBody));
            await act(async () => editor.changeTextByTestId('artifact-editor:body:source', secondBody));
            await editor.pressByTestIdAsync('artifact-editor:save');
            await waitForHomeGovernance(() => expect(decodePlainArtifactStoredContent(stored.body)).toEqual({ body: secondBody }));
        } finally {
            await editor.unmount();
        }

        reviewDestinationNavigation.params = documentParams;
        const reopened = await renderScreen(<ArtifactDetailScreen />);
        try {
            await waitForHomeGovernance(() => expect(reopened.getTextContent()).toContain(secondBody));
            expect(reopened.getTextContent()).not.toContain(firstBody);
            const requests = served.requests.filter(request => request.path === `/v1/artifacts/${id}`);
            expect(requests.filter(request => request.method === 'GET').length).toBeGreaterThanOrEqual(3);
            expect(requests.filter(request => request.method === 'POST')).toEqual([
                expect.objectContaining({ home: 'team', accountId: 'team-admin' }),
            ]);
            expect(requests.every(request => request.home === 'team')).toBe(true);
            expect(getStorage().getState().artifacts[id]?.body).toBe(activeDocument.body);
        } finally {
            await reopened.unmount();
        }
    });

    it('opens Review metadata on the Team Home when the focused Home has the same Artifact id', async () => {
        const reviewId = 'same-review-id';
        const record = JSON.stringify({ v: 1, rounds: [] });
        const served = await serveActionHomes({
            homes: [
                { key: 'team', serverUrl: 'https://team-review-scope.test', accountId: 'team-admin' },
                { key: 'active', serverUrl: 'https://active-review-scope.test', accountId: 'active-owner' },
            ],
            route: request => {
                if (request.home === 'team' && request.path === `/v1/artifacts/${reviewId}`) {
                    return Response.json({ id: reviewId, ownerAccountId: 'team-other-owner', access: 'admin',
                        publicAudience: 'none', encryptionMode: 'plain', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
                        header: encodePlainArtifactStoredContent({ kind: 'review.v1', v: 1, reviewId, title: 'Team Review' }),
                        body: encodePlainArtifactStoredContent({ body: record }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER });
                }
                if (request.path === '/v1/reviews/get') return Response.json({
                    review: { reviewId, projectSourceId: null, workflowId: null, subjectKind: 'repository',
                        sourceKind: 'direct', state: 'completed', currentRoundOrdinal: 1, startedAt: 1, finishedAt: 2,
                        createdAt: 1, updatedAt: 2, counts: { total: 0, needsDecision: 0 } },
                    human: { reviewId, roundOrdinal: 1, requests: [], verdicts: [], needsYou: {
                        reviewId, roundOrdinal: 1, reason: 'review_needs_you', needsYou: false,
                        requestedVerdict: false, pendingDecisions: false, canSubmitVerdict: false,
                    } },
                });
                return createEmptyAccountBootstrapHttpResponse(request.url.pathname + request.url.search, { method: request.method,
                    ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined;
            },
        });
        disposeHome = served.dispose;
        expect(await sync.awaitBootstrapForegroundAcquisition()).toBe(true);
        getStorage().getState().addArtifact({ id: reviewId, title: 'Personal Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Personal Review' }, body: record, storageMode: 'plain',
            ownerAccountId: 'active-owner', sourceServerId: served.homes.active!.id, access: 'owner',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 });
        reviewDestinationNavigation.params = { id: reviewId, serverId: served.homes.team!.id };
        const screen = await renderScreen(<ArtifactDetailScreen />);
        try {
            await waitForHomeGovernance(() => expect(served.requests).toContainEqual(expect.objectContaining({
                home: 'team', path: `/v1/artifacts/${reviewId}`, method: 'GET',
            })));
            await waitForHomeGovernance(() => {
                const reads = served.requests.filter(request => request.path === '/v1/reviews/get');
                expect(reads, `Mounted review: ${screen.getTextContent()}`).toMatchObject([
                    { home: 'team', accountId: 'team-admin', body: { reviewId } },
                ]);
            });
            expect(screen.getTextContent()).not.toContain('Personal Review');
        } finally {
            await screen.unmount();
        }
    });

    it('refuses a cached internal Deployment Artifact even for its owner', async () => {
        const { head, row, served } = await setup('file');
        const header = { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: 'Production' };
        head.header = encodePlainArtifactStoredContent(header);
        head.body = encodePlainArtifactStoredContent({ body: '{}' });
        const artifact = { ...row, title: header.title, header, body: '{}' };
        getStorage().getState().addArtifact(artifact);
        const screen = await renderScreen(<ArtifactDetailContent id={row.id} artifact={artifact} />);
        try {
            await vi.waitFor(() => expect(screen.findByTestId('artifact:bodyFailed')).not.toBeNull());
            expect(screen.findByTestId('artifact:history')).toBeNull();
            expect(screen.findByTestId('artifact:share')).toBeNull();
            expect(served.requests.filter(request => request.path === `/v1/artifacts/${row.id}`
                || request.path === '/v1/artifacts/read')).toHaveLength(0);
        } finally {
            await screen.unmount();
        }
    });
    it.each([false, true])('names a busy body read and safely retries without an inventory reload (edit=%s)', async edit => {
        let busy = true;
        const { served } = await setup('document', undefined, false, request => request.path === '/v1/artifacts/document' && busy
            ? Response.json({ error: 'database_transaction_timeout', statusCode: 503, transactionOutcome: 'rolled_back' }, { status: 503 }) : undefined);
        const screen = await renderScreen(<OpenView id="document" edit={edit} />);
        const failedId = edit ? 'artifact-editor:failed' : 'artifact:bodyFailed';
        try {
            await vi.waitFor(() => expect(screen.findByTestId(failedId)).not.toBeNull(), { timeout: 10_000 });
            expect(screen.getTextContent()).toContain('approvals.transientFailureTitle');
            busy = false;
            await screen.pressByTestIdAsync(`${failedId}-action`);
            await vi.waitFor(() => edit
                ? expect(screen.findByTestId('artifact-editor:body:source')?.props.value).toBe('The garden keeps one cedar tree.')
                : expect(screen.getTextContent()).toContain('The garden keeps one cedar tree.'));
            expect(served.requests.filter(request => request.path === '/v1/artifacts')).toHaveLength(0);
        } finally { await screen.unmount(); }
    });
    it('honors a disabled Artifact get Action before opening the ordinary detail body', async () => {
        const { served } = await setup('document', undefined, false, undefined, true, false, undefined,
            { actionsSettingsV1: { v: 1, actions: { 'artifact.get': { enabled: false } } } });
        const screen = await renderScreen(<OpenView id="document" />);
        try {
            const { t } = await import('@/text');
            await vi.waitFor(() => expect(screen.getTextContent()).toContain(t('actionConfirmations.turnedOffUnnamedMessage')));
            expect(served.requests.filter(request => request.path === '/v1/artifacts/document'
                || request.path === '/v1/artifacts/read')).toHaveLength(0);
        } finally { await screen.unmount(); }
    });
    it('refuses an owned Inbox Notice on a cold ordinary detail read before publishing its body', async () => {
        const { AccountNoticeArtifactBodyV1Schema, AccountNoticeArtifactHeaderV1Schema } =
            await import('@happier-dev/protocol/activity/usageNoticeArtifactV1');
        const content = AccountNoticeArtifactBodyV1Schema.parse({
            v: 1, source: { kind: 'plugin', pluginId: 'acme.review', itemId: 'review-42' },
            type: 'update', resolved: false, page: { pageId: 'reviews', subPath: '42' }, body: 'Inbox-only review update',
        });
        const header = AccountNoticeArtifactHeaderV1Schema.parse({
            ...content, kind: 'account_notice.v1', title: 'Private review update', status: 'open',
        });
        const { head, served } = await setup('document', undefined, false, request => request.path === '/v1/artifacts/document'
            ? Response.json({ ...head, header: encodePlainArtifactStoredContent(header),
                body: encodePlainArtifactStoredContent({ body: JSON.stringify(content) }) }) : undefined, true);
        const screen = await renderScreen(<OpenView id="document" />);
        try {
            await vi.waitFor(() => expect(screen.findByTestId('artifact:bodyFailed')).not.toBeNull());
            expect(served.requests.filter(request => request.path === '/v1/artifacts/document')).toHaveLength(1);
            expect(getStorage().getState().artifacts.document).toBeUndefined();
        } finally { await screen.unmount(); }
    });
    it('keeps one cold edit body read when its inventory header arrives during the opening read', async () => {
        const pending = createDeferred<Response>();
        const { served, head, row } = await setup('document', undefined, false,
            request => request.path === '/v1/artifacts/document' ? pending.promise.then(response => response.clone()) : undefined, true);
        const screen = await renderScreen(<OpenView id="document" edit />);
        try {
            await vi.waitFor(() => expect(served.requests.filter(request => request.path === '/v1/artifacts/document')).toHaveLength(1));
            // The real inventory/socket publisher can deliver the head while the exact
            // body is still in flight. That publication is not another open intent.
            await act(async () => { getStorage().getState().addArtifact(row); });
            await flushHookEffects();
            await act(async () => { pending.resolve(Response.json(head)); });
            await vi.waitFor(() => expect(screen.findByTestId('artifact-editor:body:source')?.props.value).toBe('The garden keeps one cedar tree.'));
            await flushHookEffects();
            expect(served.requests.filter(request => request.path === '/v1/artifacts/document')).toHaveLength(1);
        } finally {
            pending.resolve(Response.json(head));
            await screen.unmount();
        }
    });

    it('reserves the conversations action for a legacy Doc while its text is opening', async () => {
        const pending = createDeferred<Response>();
        const { served, head, row } = await setup('document', undefined, false,
            request => request.path === '/v1/artifacts/document' ? pending.promise.then(response => response.clone()) : undefined, true);
        const legacyHeader = { ...row.header!, kind: 'document' };
        await act(async () => { getStorage().getState().addArtifact({ ...row, header: legacyHeader }); });
        const screen = await renderScreen(<OpenView id="document" />);
        try {
            await vi.waitFor(() => expect(served.requests.some(request => request.path === '/v1/artifacts/document')).toBe(true));
            expect(screen.findByTestId('artifact:comments')).not.toBeNull();
            expect(served.requests.some(request => request.path.includes('anchorDocArtifactId=document'))).toBe(false);
            await act(async () => { pending.resolve(Response.json({ ...head, header: encodePlainArtifactStoredContent(legacyHeader) })); });
            await vi.waitFor(() => expect(screen.findByTestId('artifact:body')).not.toBeNull());
            expect(screen.findByTestId('artifact:comments')).not.toBeNull();
        } finally {
            pending.resolve(Response.json(head));
            await screen.unmount();
        }
    });

    it.each([false, true])('opens an unloaded own Doc with one exact read and no inventory read (edit=%s)', async edit => {
        const pending = createDeferred<Response>();
        const { served, head } = await setup('document', undefined, false,
            request => request.path === '/v1/artifacts/document' ? pending.promise.then(response => response.clone()) : undefined, true);
        const screen = await renderScreen(<OpenView id="document" edit={edit} />);
        try {
            expect(screen.findByTestId(edit ? 'artifact-editor:unavailable' : 'artifact:notFound') === null).toBe(true);
            expect(screen.findByTestId(edit ? 'artifact-editor:loading' : 'artifact:bodyLoading') !== null).toBe(true);
            if (!edit) expect(screen.findByTestId('artifact:bodyLoading-loading-spinner')).not.toBeNull();
            await act(async () => { pending.resolve(Response.json(head)); });
            await vi.waitFor(() => expect(screen.findByTestId(edit ? 'artifact-editor:save' : 'artifact:body') !== null).toBe(true));
            if (edit) expect(screen.findByTestId('artifact-editor:body:source')?.props.value).toBe('The garden keeps one cedar tree.');
            else expect(screen.getTextContent()).toContain('The garden keeps one cedar tree.');
            // A successful audience roster read must not initiate another body read.
            if (!edit) {
                await vi.waitFor(() => expect(screen.findByType(PageHeader).props.meta)
                    .toEqual(expect.arrayContaining([expect.objectContaining({ key: 'audience' })])));
                expect(served.requests.filter(request => request.path.endsWith('/access/grants'))).toHaveLength(1);
            }
            await flushHookEffects();
            expect(served.requests.filter(request => request.path === '/v1/artifacts/document')).toHaveLength(1);
            expect(served.requests.filter(request => request.path === '/v1/artifacts')).toHaveLength(0);
        } finally {
            pending.resolve(Response.json(head));
            await screen.unmount();
        }
    });

    it('re-reads the header audience when the Account wake says the Doc changed, without a reload', async () => {
        let roster: unknown = null;
        const { served } = await setup('document', undefined, false,
            request => request.path === '/v1/artifacts/document/access/grants' && roster !== null ? Response.json(roster) : undefined);
        const screen = await renderScreen(<OpenView id="document" />);
        const audience = () => (screen.findByType(PageHeader).props.meta as readonly { key: string; icon?: string }[])
            .find(fact => fact.key === 'audience')?.icon;
        try {
            await vi.waitFor(() => expect(audience()).toBe('lock'));
            // Sharing it from the sheet: the grant lands, and the Account wake names the Doc (no new revision).
            roster = { artifactId: 'document', ownerAccountId: 'owner', access: 'owner', grants: [{
                principal: { kind: 'account', accountId: 'ana' }, accessLevel: 'view', createdByAccountId: 'owner', createdAt: 2,
                display: { name: 'Ana' } }] };
            await act(async () => {
                publishHomeAccountChange(getActiveServerSnapshot().serverId, ['document'], { changeKinds: ['artifact'] });
            });
            await vi.waitFor(() => expect(audience()).toBe('users'));
            expect(served.requests.filter(request => request.path.endsWith('/access/grants')).length).toBeGreaterThan(1);
        } finally {
            await screen.unmount();
        }
    });

    it.each([
        { edit: false, failure: '503' }, { edit: true, failure: '503' },
        { edit: false, failure: 'network' }, { edit: true, failure: 'network' },
    ])('keeps a cold Doc $failure failure retryable and recovers once (edit=$edit)', async ({ edit, failure }) => {
        let recovered = false;
        const { served } = await setup('document', undefined, false, request => {
            if (request.path !== '/v1/artifacts/document' || recovered) return;
            if (failure === 'network') throw new TypeError('Network request failed');
            return Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
        }, true);
        const screen = await renderScreen(<OpenView id="document" edit={edit} />);
        const failedId = edit ? 'artifact-editor:failed' : 'artifact:bodyFailed';
        try {
            // The API owner exhausts its existing transient-read backoff before this finite opening fails.
            await vi.waitFor(() => expect(screen.findByTestId(failedId) !== null).toBe(true), { timeout: 10_000 });
            expect(screen.findByTestId(edit ? 'artifact-editor:unavailable' : 'artifact:notFound') === null).toBe(true);
            const failedReads = served.requests.filter(request => request.path === '/v1/artifacts/document').length;
            expect(failedReads).toBeGreaterThan(0);
            recovered = true;
            await screen.pressByTestIdAsync(`${failedId}-action`);
            await vi.waitFor(() => expect(screen.findByTestId(edit ? 'artifact-editor:save' : 'artifact:body') !== null).toBe(true));
            await flushHookEffects();
            expect(served.requests.filter(request => request.path === '/v1/artifacts/document')).toHaveLength(failedReads + 1);
            expect(served.requests.filter(request => request.path === '/v1/artifacts')).toHaveLength(0);
        } finally {
            await screen.unmount();
        }
    });

    it('explains why a cold Doc is unavailable after the Home refuses to open its content', async () => {
        await setup('document', undefined, false, request => request.path === '/v1/artifacts/document'
            ? Response.json({ error: 'artifact_content_unavailable' }, { status: 409 }) : undefined, true);
        const { t } = await import('@/text');
        const screen = await renderScreen(<OpenView id="document" />);
        try {
            await vi.waitFor(() => expect(screen.findByTestId('artifact:bodyFailed')).not.toBeNull());
            expect(screen.getTextContent()).toContain(t('artifacts.contentUnavailable'));
            expect(screen.findByTestId('artifact:bodyFailed-action')).toBeNull();
        } finally {
            await screen.unmount();
        }
    });

    it.each([404, 503])('settles a cold Doc-backed widget definition read without treating HTTP %s as a missing definition', async status => {
        await setup('document', undefined, false, request => request.path === '/v1/artifacts/document'
            ? Response.json({ error: status === 404 ? 'not_found' : 'temporarily_unavailable' }, { status }) : undefined, true);
        const scope = captureActiveServerAccountScopeLifetime()?.scope;
        if (!scope) throw new Error('The test Home must be applied');
        const { useWidgetDefinition } = await import('@/sync/domains/widgets/useWidgetDefinition');
        const hook = await renderHook(() => useWidgetDefinition({ ...scope, owner: { kind: 'home' } },
            { kind: 'artifact', artifactId: 'document' }));
        try {
            await vi.waitFor(() => expect(hook.getCurrent()).toEqual({ definition: null, state: 'unavailable',
                reasonCode: status === 404 ? 'widget_definition_not_found' : 'widget_definition_unavailable' }), { timeout: 10_000 });
        } finally {
            await hook.unmount();
        }
    });

    it.each([{ status: 404, state: 'artifacts.notFound', tab: 'artifacts.notFound' }, { status: 403, state: 'artifacts.error', tab: 'artifacts.kind' }] as const)('names the phone header by its kind once a cold Artifact fails to open, and its tab by what settled, never blank (G3b, HTTP $status)', async ({ status, state, tab }) => {
        await setup('document', undefined, false,
            request => request.path === '/v1/artifacts/document'
                ? Response.json({ error: status === 404 ? 'not_found' : 'forbidden' }, { status }) : undefined, true);
        const { NavigationTitleChromeProvider } = await import('@/components/ui/layout/navigationTitleChrome');
        const { t } = await import('@/text');
        const chromeTitles: (string | null | undefined)[] = [];
        const pageTitles: (string | null | undefined)[] = [];
        const publisher = {
            setTitle: (value: string | null | undefined) => { chromeTitles.push(value); },
            setPageTitle: (value: string | null | undefined) => { pageTitles.push(value); },
        };
        const screen = await renderScreen(<NavigationTitleChromeProvider showsTitle publisher={publisher}><OpenView id="document" /></NavigationTitleChromeProvider>);
        try {
            await vi.waitFor(() => expect(chromeTitles.at(-1)).toBe(t('artifacts.kind')), { timeout: 10_000 });
            expect(screen.getTextContent()).toContain(t(state));
            // A desktop tab has no row or census to name a cold missing Artifact; the settled page names it (1440 blank tab).
            expect(pageTitles.at(-1)).toBe(t(tab));
        } finally {
            await screen.unmount();
        }
    });

    it('titles the phone header with a known Review row while its body still loads, never the route\'s "Artifacts" (G3b)', async () => {
        const reviewId = 'review-body-pending';
        // The body read stays open: the row is known, its body is not.
        const bodyPending = new Promise<Response>(() => {});
        const stored: DecryptedArtifact = { id: reviewId, title: 'Pending Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Pending Review' },
            body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2,
                reviewerIds: [], runs: [] }] }), ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const { artifacts } = await setup('document', undefined, false, request => {
            if (request.path === '/v1/reviews/get') return Response.json(reviewDetailResponse(stored));
            if (request.path === `/v1/artifacts/${reviewId}`) return bodyPending;
        });
        artifacts.replaceStoredRow(createPlainArtifactHttpFixture(stored, 'owner'));
        const scope = captureActiveServerAccountScopeLifetime()?.scope;
        if (!scope) throw new Error('The test Home must be applied');
        const row = { id: reviewId, sourceServerId: scope.serverId, title: 'Pending Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Pending Review' }, ownerAccountId: 'owner', access: 'owner',
            storageMode: 'plain', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 } as unknown as DecryptedArtifact;
        const { NavigationTitleChromeProvider } = await import('@/components/ui/layout/navigationTitleChrome');
        const chromeTitles: (string | null | undefined)[] = [];
        const publisher = { setTitle: (value: string | null | undefined) => { chromeTitles.push(value); } };
        const screen = await renderScreen(<NavigationTitleChromeProvider showsTitle publisher={publisher}>
            <ArtifactView artifactId={reviewId} artifact={row} presentation="page" />
        </NavigationTitleChromeProvider>);
        try {
            await vi.waitFor(() => expect(screen.findByTestId('review-detail:loading')).not.toBeNull());
            await vi.waitFor(() => expect(chromeTitles.at(-1)).toBe('Pending Review'));
        } finally {
            await screen.unmount();
        }
    });

    it.each([{ status: 404, edit: false }, { status: 403, edit: false }, { status: 404, edit: true }, { status: 403, edit: true }])('settles an inaccessible cold Doc as unavailable after one exact read (HTTP $status, edit=$edit)', async ({ status, edit }) => {
        const { served } = await setup('document', undefined, false,
            request => request.path === '/v1/artifacts/document'
                ? Response.json({ error: status === 404 ? 'not_found' : 'forbidden' }, { status }) : undefined, true);
        const screen = await renderScreen(<OpenView id="document" edit={edit} />);
        try {
            await vi.waitFor(() => expect(screen.findByTestId(status === 403
                ? edit ? 'artifact-editor:failed' : 'artifact:bodyFailed'
                : edit ? 'artifact-editor:unavailable' : 'artifact:notFound') !== null).toBe(true));
            await flushHookEffects();
            expect(screen.findByTestId('artifact:body') === null).toBe(true);
            expect(served.requests.filter(request => request.path === '/v1/artifacts/document')).toHaveLength(1);
            expect(served.requests.filter(request => request.path === '/v1/artifacts')).toHaveLength(0);
            if (status === 404) {
                // A missing Artifact's own page is not a dead end: it leads back to the Artifacts list.
                const { router } = await import('expo-router');
                vi.mocked(router.push).mockClear();
                await screen.pressByTestIdAsync(edit ? 'artifact-editor:unavailable-action' : 'artifact:notFound-action');
                await vi.waitFor(() => expect(vi.mocked(router.push)).toHaveBeenCalledWith('/artifacts'));
            }
        } finally {
            await screen.unmount();
        }
    });

    it('opens a shared Document whose inventory row is locked after recovery key replacement', async () => {
        const { ACCOUNT_RECOVERY_HISTORY_PATH_V1 } = await import('@happier-dev/protocol/auth/accountRecoveryRotation');
        const { sealEncryptedDataKeyEnvelopeV1 } = await import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1');
        const { deriveAccountContentRootV2 } = await import('@happier-dev/protocol/crypto/keyDerivation');
        const { deriveAccountXWingDraft11PublicKey, loadXWingDraft11 } = await import('@happier-dev/protocol/crypto/xWingDraft11');
        const { createRotatedRecoveryAccountFixture } = await import('@/dev/testkit/fixtures/rotatedRecoveryAccount');
        const { createServedHomeAccountToken } = await import('@/dev/testkit/harness/actionHomesHttpHarness');
        const { ArtifactEncryption } = await import('@/sync/encryption/artifactEncryption');
        const { resolveScopedAccountEncryption } = await import('@/sync/encryption/scopedAccountEncryption');
        const { decryptArtifactListItems } = await import('@/sync/engine/artifacts/syncArtifacts');
        const { getRandomBytes } = await import('@/platform/cryptoRandom');
        const accountId = 'share-recipient';
        const homeId = 'srv_shared_document_recovery';
        const previousSecret = new Uint8Array(32).fill(54);
        const currentSecret = new Uint8Array(32).fill(55);
        const rotated = await createRotatedRecoveryAccountFixture({ homeId, accountId, previousSecret, currentSecret });
        const credentials = { token: createServedHomeAccountToken(accountId, true),
            secret: encodeBase64(currentSecret, 'base64url'), recoveryLocator: rotated.recoveryLocator,
            legacyContentKey: rotated.legacyContentKey };
        const dataKey = getRandomBytes(32);
        const codec = new ArtifactEncryption(dataKey);
        const body = 'The shared garden keeps two cedar trees.';
        const artifact = { id: 'shared-document', access: 'edit', ownerAccountId: 'share-sender', publicAudience: 'none',
            encryptionMode: 'e2ee', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
            header: await codec.encryptHeader({ kind: 'markdown', title: 'Shared garden' }),
            body: await codec.encryptBody({ body }),
            dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'other', purpose: 'artifact',
                dataKey, recipientPublicKey: await deriveAccountXWingDraft11PublicKey(deriveAccountContentRootV2(previousSecret)),
                kem: await loadXWingDraft11(), randomBytes: getRandomBytes })) } satisfies ArtifactHttpReadV1;
        const served = await serveActionHomes({ homes: [{ key: 'recipient', serverUrl: 'https://shared-doc-recovery.test',
            serverIdentityId: homeId, accountId, accountMode: 'e2ee', currentAccount: true, credentials,
            encryptionCurrentness: () => rotated.currentness }], route: request => {
            if (request.path === ACCOUNT_RECOVERY_HISTORY_PATH_V1) return Response.json(rotated.historyResponse);
            if (request.path === '/v1/artifacts/read') return Response.json({ items: [
                { artifactId: artifact.id, ok: true, artifact, recipientCensus: null },
            ] });
            if (request.path === `/v1/artifacts/${artifact.id}`) return Response.json(artifact);
            return createEmptyAccountBootstrapHttpResponse(request.url.pathname + request.url.search, { method: request.method }) ?? undefined;
        } });
        disposeHome = served.dispose;
        expect(await sync.awaitBootstrapForegroundAcquisition()).toBe(true);
        const home = served.homes.recipient!;
        const encryption = await resolveScopedAccountEncryption({ serverId: home.id, serverUrl: home.serverUrl, credentials });
        const [inventory] = await decryptArtifactListItems({ artifacts: [artifact], encryption, artifactDataKeys: new Map(), workClass: 'bulk' });
        expect(inventory).toMatchObject({ isDecrypted: false, availability: { reason: 'decryption_failed' } });
        getStorage().getState().addArtifact(inventory!);

        const screen = await renderScreen(<OpenView id={artifact.id} />);
        try {
            await waitForHomeGovernance(() => expect(screen.getTextContent()).toContain(body));
        } finally { await screen.unmount(); }
    });

    it('displays a workspace copy without fabricating a Session destination', async () => {
        const row: DecryptedArtifact = { id: 'workspace-copy', title: 'Copied note', isDecrypted: true,
            header: { kind: 'published.v1', title: 'Copied note' }, body: 'Frozen workspace bytes',
            ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
            provenance: { savedBy: { kind: 'person', accountId: 'owner' }, source: {
                machineId: 'machine', rootPath: '/repo', path: 'docs/note.txt', sha: 'a'.repeat(64),
            } } };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={row} presentation="page" />);
        expect(screen.findByTestId('artifact:provenance')).not.toBeNull();
        expect(screen.findByTestId('artifact:provenance:open')).toBeNull();
        await screen.unmount();
    });
    it.each(['pane', 'page'] as const)('never mounts cached approval custody as a Document in the %s', async presentation => {
        const row: DecryptedArtifact = { id: 'approval', sourceServerId: 'reading-home', title: 'Review request', isDecrypted: true,
            header: { kind: 'approval_request.v1', title: 'Review request', serverIdentityId: 'unregistered-asking-home' },
            body: 'retained request envelope', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={row} presentation={presentation} />);
        // Keep even a failing privacy assertion from dumping the renderer's custody tree.
        expect(screen.findByTestId('artifact:body') !== null).toBe(false);
        expect(screen.findByTestId('artifact:actions') !== null).toBe(false);
        expect(screen.tree.root.findByType('Redirect').props.href).toBe('/inbox?item=approval%3Areading-home%3Aapproval');
        await screen.unmount();
    });
    it('shows a saved widget as the widget itself, never its stored definition as a document', async () => {
        const definition = { v: 1, id: 'saved-widget', name: 'Tokens per day', sizeDeclaration: { sizes: ['medium'], defaultSize: 'medium' } };
        const row: DecryptedArtifact = { id: 'saved-widget', title: 'Tokens per day', isDecrypted: true,
            header: { kind: 'widget-definition.v1', v: 1, title: 'Tokens per day' },
            body: JSON.stringify(definition), ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={row} presentation="page" />);
        expect(screen.findByTestId('artifact:widget')).not.toBeNull();
        expect(screen.findByTestId('artifact:body') === null).toBe(true);
        // It is a widget, not a text document: named so, and never offered to the text editor.
        expect(screen.tree.root.findByProps({ testID: 'artifact:header' }).props.meta[0]).toMatchObject({ key: 'kind', text: 'artifacts.browser.kindOne.widget' });
        expect(screen.findByTestId('artifact:edit') === null).toBe(true);
        expect(screen.findByTestId('artifact:history') !== null).toBe(true);
        await screen.unmount();
    });
    it.each(['decryption_failed', 'invalid_stored_content'] as const)('does not suggest account recovery for %s', async reason => {
        const { t } = await import('@/text');
        const artifact: DecryptedArtifact = { id: 'unreadable', title: null, header: null, headerVersion: 1, bodyVersion: 1,
            seq: 1, createdAt: 1, updatedAt: 1, kind: 'other', kindHint: null, isDecrypted: false, access: 'owner',
            storageMode: 'e2ee', availability: { kind: 'locked', reason } };
        const screen = await renderScreen(<ArtifactView artifactId={artifact.id} artifact={artifact} presentation="page" />);
        expect(screen.findByTestId('artifact:locked')).toBeTruthy();
        expect(screen.getTextContent()).toContain(t('artifacts.browser.locked.unreadableTitle'));
        expect(screen.getTextContent()).not.toContain(t('settingsAccount.restoreRequiredTitle'));
        expect(screen.getTextContent()).not.toContain(t('artifacts.error'));
        await screen.unmount();
    });

    it('tells a Team member without the key how an encrypted Team item opens, and keeps account recovery for their own item', async () => {
        const { t } = await import('@/text');
        const locked = { id: 'keyless', title: null, header: null, headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
            kind: 'other' as const, kindHint: null, isDecrypted: false as const, storageMode: 'e2ee' as const,
            availability: { kind: 'locked' as const, reason: 'key_not_held' as const } };
        for (const [artifact, title, body] of [
            [{ ...locked, access: 'edit' as const, owner: { kind: 'team' as const, teamId: 'team-1' } }, t('artifacts.browser.locked.title'), t('artifacts.browser.locked.body')],
            [{ ...locked, access: 'edit' as const, owner: { kind: 'team' as const, teamId: 'team-1' }, availability: { kind: 'locked' as const, reason: 'plain_account' as const } },
                t('artifacts.browser.locked.plainTitle'), t('artifacts.browser.locked.plainBody')],
            [{ ...locked, access: 'owner' as const, ownerAccountId: 'account' }, t('settingsAccount.restoreRequiredTitle'), t('settingsAccount.secretKeyMissing')],
            [{ ...locked, access: 'owner' as const, ownerAccountId: 'account', availability: { kind: 'locked' as const, reason: 'question_not_confirmed' as const } },
                t('artifacts.browser.locked.questionTitle'), t('artifacts.browser.locked.questionBody')],
        ] as const) {
            const screen = await renderScreen(<ArtifactView artifactId="keyless" artifact={artifact} presentation="page" />);
            expect(screen.findByTestId('artifact:locked')).toBeTruthy();
            expect(screen.getTextContent()).toContain(title);
            expect(screen.getTextContent()).toContain(body);
            expect(screen.findByTestId('artifact:locked:delete') === null).toBe(true);
        }
        // A phone's row has no menu, so the page of a locked item carries Delete for whoever may use it.
        const screen = await renderScreen(<ArtifactView artifactId="keyless" presentation="page" artifact={{ ...locked, kindHint: PROMPT_DOC_ARTIFACT_KIND_V2,
            access: 'admin', canDelete: true, owner: { kind: 'team', teamId: 'team-1' } }} />);
        expect(screen.findByTestId('artifact:locked:delete') !== null).toBe(true);
    });

    it('retains a known Review body read refusal and retries through its Artifact owner', async () => {
        let refused = true;
        const row: DecryptedArtifact = { id: 'document', title: 'Known Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId: 'document', title: 'Known Review' },
            ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 2 };
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'owner', encryptionMode: 'plain' });
        const storedRow = createPlainArtifactHttpFixture({ ...row, body: JSON.stringify({ v: 1, rounds: [] }) }, 'owner');
        artifacts.replaceStoredRow(storedRow);
        const { served, scope } = await serveReviewHome(request => {
            if (request.path === '/v1/artifacts/document') return refused
                ? Response.json({ error: 'database_transaction_conflict_exhausted', statusCode: 503 }, { status: 503 })
                : Response.json(storedRow);
            if (request.path === '/v1/artifacts/read') return artifacts.handle(request.path, { method: request.method,
                ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined;
            if (request.path === '/v1/reviews/get') return Response.json({
                review: { reviewId: 'document', projectSourceId: null, workflowId: null, subjectKind: 'repository',
                    sourceKind: 'direct', state: 'completed', currentRoundOrdinal: 1, startedAt: 1, finishedAt: 2,
                    createdAt: 1, updatedAt: 2, counts: { total: 0, needsDecision: 0 } },
                human: { reviewId: 'document', roundOrdinal: 1, requests: [], verdicts: [], needsYou: {
                    reviewId: 'document', roundOrdinal: 1, reason: 'review_needs_you', needsYou: false,
                    requestedVerdict: false, pendingDecisions: false, canSubmitVerdict: false } },
            });
        });
        const artifact = { ...row, sourceServerId: scope.serverId };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={artifact} presentation="page" />);
        try {
            const { getReviewDetailSnapshot, reviewDetailKey } = await import('@/sync/store/domains/reviews/detail');
            await waitForHomeGovernance(() => expect(getReviewDetailSnapshot(reviewDetailKey(scope, row.id))).toMatchObject({
                status: 'ready', data: { review: { reviewId: row.id },
                    recordFailure: { code: 'database_transaction_conflict_exhausted', httpStatus: 503, retryable: true } },
            }));
            // ReviewReadFailure has used a common title and the exact typed reason since 148e52e64431.
            const { SurfaceStateCard } = await import('@/components/ui/surfaces/SurfaceStateCard');
            await vi.waitFor(() => expect(screen.findByType(SurfaceStateCard).props).toMatchObject({
                title: 'common.error', reason: 'approvals.transientFailureTitle',
                diagnosticCode: 'database_transaction_conflict_exhausted',
            }));
            await screen.pressByTestIdAsync('review-detail:failed-details-toggle');
            expect(screen.getTextContent()).toContain('database_transaction_conflict_exhausted');
            expect(screen.getTextContent()).toContain('home.database.transaction');
            expect(served.requests.filter(request => request.path === '/v1/reviews/get')).toHaveLength(1);
            refused = false;
            await screen.pressByTestIdAsync('review-detail:failed-action');
            await vi.waitFor(() => expect(screen.findByTestId('review-detail')).not.toBeNull());
            expect(screen.findByTestId('review-detail:failed')).toBeNull();
            await vi.waitFor(() => expect(getReviewDetailSnapshot(reviewDetailKey(scope, row.id)).status).toBe('ready'), { timeout: 10_000 });
            expect(screen.findByTestId('review-detail:metadata-failure')).toBeNull();
            expect(served.requests.some(request => request.path === '/v1/artifacts/document')).toBe(true);
        } finally { await screen.unmount(); }
    });
    // A round that starts writes the Review: leaving the page then would cancel that start and report it as failed.
    it('keeps an opened Review page while its next revision is read', async () => {
        const round = (ordinal: number, reviewerId: string, name: string) => ({ ordinal, state: 'completed', startedAt: ordinal,
            finishedAt: ordinal + 1, reviewerIds: [reviewerId], reviewerDisplayNames: { [reviewerId]: name }, runs: [] });
        const first = round(1, 's0:r0', 'Claude');
        const revision = (version: number, rounds: unknown[]): DecryptedArtifact => ({ id: 'document', title: 'Started Review',
            isDecrypted: true, header: { kind: 'review.v1', v: 1, reviewId: 'document', title: 'Started Review' },
            body: JSON.stringify({ v: 1, rounds }), ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: version, bodyVersion: version, seq: version, createdAt: 1, updatedAt: version });
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => 'owner', encryptionMode: 'plain' });
        let current = revision(1, [first]);
        artifacts.replaceStoredRow(createPlainArtifactHttpFixture(current, 'owner'));
        let nextRead: ReturnType<typeof createDeferred<void>> | undefined;
        const isRead = (request: ServedHomeRequest) => request.path === '/v1/artifacts/read' || request.path === '/v1/artifacts/document';
        const { served } = await setup('document', undefined, false, request => {
            if (request.path === '/v1/reviews/get') return Response.json(reviewDetailResponse(current));
            if (request.path === '/v1/reviews/comments') return Response.json({ items: [], cursor: null });
            if (!isRead(request)) return undefined;
            const read = () => artifacts.handle(request.path, { method: request.method,
                ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) })!;
            return nextRead ? nextRead.promise.then(read) : read();
        }, true);
        const reads = () => served.requests.filter(isRead).length;
        const screen = await renderScreen(<OpenView id="document" />);
        try {
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-detail')).not.toBeNull());
            await screen.pressByTestIdAsync('review-detail:tab:runs');
            expect(screen.findByTestId('review-detail:run:s0:r0')).not.toBeNull();

            const readsBefore = reads();
            nextRead = createDeferred<void>();
            current = revision(2, [first, round(2, 's1:r0', 'Codex')]);
            artifacts.replaceStoredRow(createPlainArtifactHttpFixture(current, 'owner'));
            await act(async () => { getStorage().getState().updateArtifact({ ...current, body: undefined }); });
            await vi.waitFor(() => expect(reads()).toBeGreaterThan(readsBefore));
            expect(screen.findByTestId('review-detail:run:s0:r0'), 'the page stays on the tab the person chose').not.toBeNull();

            await act(async () => { nextRead!.resolve(); });
            await vi.waitFor(() => expect(screen.findByTestId('review-detail:run:s1:r0')).not.toBeNull());
        } finally { nextRead?.resolve(); await screen.unmount(); }
    });
    it('opens a Review as its Review page, never its stored rounds as a document', async () => {
        await setup('document');
        const rounds = [{ ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2, reviewerIds: ['s0:r0', 's0:r1'],
            reviewerDisplayNames: { 's0:r0': 'Claude', 's0:r1': 'Codex' },
            runs: [{ kind: 'execution', runId: 'run-claude', machineId: 'machine-1', sessionId: 'session-1' }] }];
        const row: DecryptedArtifact = { id: 'review-1', title: 'Fix settings modal remount', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId: 'review-1', title: 'Fix settings modal remount' },
            body: JSON.stringify({ v: 1, rounds }), ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={row} presentation="page" />);
        expect(screen.findByTestId('review-detail')).not.toBeNull();
        expect(screen.findByTestId('artifact:body') === null).toBe(true);
        expect(screen.tree.root.findByProps({ testID: 'review-detail:header' }).props.title).toBe('Fix settings modal remount');
        expect(screen.findByTestId('review-detail:run:run-claude')).toBeNull();
        await screen.pressByTestIdAsync('review-detail:tab:runs');
        // 04:20 ruling: historical rounds retain names, with no invented individual outcome or duration.
        for (const [reviewerId, name] of Object.entries(rounds[0].reviewerDisplayNames)) {
            const reviewer = screen.findByTestId(`review-detail:run:${reviewerId}`);
            expect(reviewer).not.toBeNull();
            expect(reviewer?.findAll(node => typeof node.type === 'string').flatMap(node => node.children)
                .filter((child): child is string => typeof child === 'string').join(' ').trim()).toBe(name);
        }
        expect(screen.findByTestId('review-detail:run:run-claude')).toBeNull();
        await screen.unmount();
    });
    it.each([
        { state: 'completed', total: 7, needsDecision: 2, sentence: 'reviewWalkthrough.detail.glanceToDecide(count=2)', countFact: false },
        { state: 'completed', total: 7, needsDecision: 0, sentence: 'reviewWalkthrough.detail.glanceAllDecided', countFact: false },
        { state: 'completed', total: 0, needsDecision: 0, sentence: 'reviewWalkthrough.detail.glanceNoFindings', countFact: false },
        { state: 'running', total: 7, needsDecision: 2, sentence: 'reviewWalkthrough.detail.glanceRunning', countFact: false },
        { state: 'failed', total: 7, needsDecision: 2, sentence: 'reviewWalkthrough.detail.glanceToDecide(count=2)', countFact: false },
        { state: 'completed', total: null, needsDecision: 0, sentence: 'Stored round summary', countFact: false },
    ] as const)('renders the Review owner count verdict for $state ($total findings, $needsDecision undecided)', async testCase => {
        const reviewId = `review-counts-${testCase.state}-${testCase.total}-${testCase.needsDecision}`;
        await setup('document', undefined, false, request => request.path === '/v1/reviews/get'
            ? testCase.total === null ? Response.json({ error: 'temporarily_unavailable' }, { status: 503 })
                : Response.json({ review: { reviewId, projectSourceId: null, workflowId: null,
                    subjectKind: 'repository', sourceKind: 'direct', state: testCase.state, currentRoundOrdinal: 2,
                    startedAt: 1, finishedAt: testCase.state === 'running' ? null : 2, createdAt: 1, updatedAt: 2,
                    counts: { total: testCase.total, needsDecision: testCase.needsDecision } },
                    human: { reviewId, roundOrdinal: 2, requests: [], verdicts: [], needsYou: {
                        reviewId, roundOrdinal: 2, reason: 'review_needs_you', needsYou: testCase.needsDecision > 0,
                        requestedVerdict: false, pendingDecisions: testCase.needsDecision > 0, canSubmitVerdict: false } } }) : undefined);
        const scope = captureActiveServerAccountScopeLifetime()?.scope;
        if (!scope) throw new Error('The test Home must be applied');
        const row: DecryptedArtifact = { id: reviewId, sourceServerId: scope.serverId, title: 'Counted Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Counted Review' },
            body: JSON.stringify({ v: 1, rounds: [
                { ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2, reviewerIds: ['first'], runs: [] },
                { ordinal: 2, state: testCase.state, startedAt: 3, finishedAt: testCase.state === 'running' ? null : 4,
                    reviewerIds: ['second'], runs: [], summary: 'Stored round summary' },
            ] }), ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={row} presentation="page" />);
        try {
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-detail:glance')?.findAll(node =>
                typeof node.type === 'string' && node.children.includes(testCase.sentence)).length).toBeGreaterThan(0));
            const facts = screen.tree.root.findByProps({ testID: 'review-detail:facts' }).props.facts;
            expect(facts.includes(`reviewWalkthrough.detail.findingsCount(count=${testCase.total})`)).toBe(testCase.countFact);
            if (testCase.state === 'completed' && testCase.total !== null) expect(facts).toContain('Stored round summary');
        } finally {
            await screen.unmount();
        }
    });
    it.each([
        ['a linked finding that opens', false], ['a linked finding that is refused', true],
    ] as const)('opens native Review findings, continues their durable window and decides the root without a Session, with %s', async (_name, linkedRefused) => {
        const reviewId = 'review-native-findings';
        const makeComment = (id: string, title: string, identity: string) => buildReviewCommentFixture({ id,
            accountId: 'owner', reviewId, roundOrdinal: 1, findingIdentity: identity.repeat(64),
            body: `Sealed explanation ${id}`,
            appearances: [{ roundOrdinal: 1, reviewerId: 'reviewer', runId: 'run-native' }],
            finding: { id: `finding-${id}`, title, summary: `Sealed explanation ${id}`, category: 'correctness', severity: 'high',
                evidence: 'Verified against the captured code.', patch: '--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new' } });
        let first = makeComment('native-first', 'First durable finding', 'a');
        const second = makeComment('native-second', 'Later durable finding', 'b');
        const cursors: (string | null)[] = [];
        const transitions: Record<string, unknown>[] = [];
        // Shared editable Sessions use the real Account-pending transport; owned Sessions dispatch to their Machine.
        const fixSession = createSessionFixture({ id: 'native-fix-session', accessLevel: 'edit', active: true, pendingVersion: 2 });
        const sessionHttp = createSessionMetadataHttpBoundary(() => ({ [fixSession.id]: fixSession }));
        const fixMachine = createMachineFixture({ id: 'machine-1', active: true, activeAt: Date.now() });
        let preparation: ReviewCommentPrepareMutationResponseV1 | undefined;
        const record: DecryptedArtifact = { id: reviewId, title: 'Native Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Native Review' },
            body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2,
                reviewerIds: ['reviewer'], runs: [] }] }), ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const { served, artifacts } = await setup('document', undefined, false, request => {
            if (request.path.endsWith('/pending') && request.method === 'POST') throw new TypeError('Network unavailable');
            const sessionResponse = sessionHttp.handle(request.url, { method: request.method,
                ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) });
            if (sessionResponse) return sessionResponse;
            if (request.path === '/v1/machines') return Response.json([createPlainMachineRowFixture({ id: fixMachine.id, accountId: 'owner', machine: fixMachine })]);
            const machineResponse = createPlainMachineReadHttpResponseFixture(request.path, { method: request.method,
                ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }, 'owner', fixMachine);
            if (machineResponse) return machineResponse;
            if (request.path === `/v1/artifacts/${reviewId}`) return Response.json(createPlainArtifactHttpFixture(record, 'owner'));
            if (request.path === '/v1/reviews/get') return Response.json({ review: {
                reviewId, projectSourceId: null, workflowId: null, subjectKind: 'repository', sourceKind: 'direct',
                state: 'completed', currentRoundOrdinal: 1, startedAt: 1, finishedAt: 2, createdAt: 1, updatedAt: 2,
                counts: { total: 2, needsDecision: 2 } }, human: { reviewId, roundOrdinal: 1, requests: [], verdicts: [],
                needsYou: { reviewId, roundOrdinal: 1, reason: 'review_needs_you', needsYou: true,
                    requestedVerdict: false, pendingDecisions: true, canSubmitVerdict: false } } });
            if (request.path === '/v1/reviews/comments/native-second' && linkedRefused) return Response.json({ error: 'access_denied' }, { status: 403 });
            if (request.path === '/v1/reviews/comments/native-second') return Response.json({ comment: storePlainReviewCommentFixture(second) });
            if (request.path === '/v1/reviews/comments' && request.method === 'GET') {
                const cursor = request.url.searchParams.get('cursor'); cursors.push(cursor);
                return Response.json(cursor ? { items: [storePlainReviewCommentFixture(second)], cursor: null }
                    : { items: [storePlainReviewCommentFixture(first)], cursor: 'native-next' });
            }
            if (request.path === '/v1/reviews/comments/mutations/prepare') {
                const input = ReviewCommentPrepareMutationRequestV1Schema.parse(request.body);
                const prior = storePlainReviewCommentFixture(first);
                const derived = deriveReviewCommentStructuralMutationV1({ mutation: input.mutation, accountId: 'owner',
                    actor: { kind: 'user', userId: 'owner' }, current: [prior.structural],
                    runtime: { now: () => 3, createId: prefix => `${prefix}-native-decision` } });
                transitions.push(input.mutation.input);
                preparation = ReviewCommentPrepareMutationResponseV1Schema.parse({ v: 1, request: input, receipt: 'native-decision',
                    replayed: false, ...derived, records: derived.records.map(item => ({ ...item,
                        previous: { structural: prior.structural, source: { v: 1, layout: 'canonical_v1', envelope: prior.sensitiveEnvelope } } })) });
                return Response.json(preparation);
            }
            if (request.path === '/v1/reviews/comments/mutations/commit') {
                const input = ReviewCommentCommitMutationRequestV1Schema.parse(request.body);
                const structural = preparation?.records[0]?.structural;
                if (!structural || input.receipt !== preparation?.receipt || !input.records[0]) throw new Error('Missing admitted comment mutation');
                const stored = { v: 1 as const, structural, sensitiveEnvelope: input.records[0].sensitiveEnvelope };
                const opened = openStoredReviewCommentV1({ stored, mode: 'plain' });
                if (opened.status !== 'available') throw new Error('The committed plain fixture must open');
                first = opened.comment;
                return Response.json({ v: 1, comments: [stored], replayed: false, failed: [] });
            }
        });
        artifacts.replaceStoredRow(createPlainArtifactHttpFixture(record, 'owner'));
        const scope = captureActiveServerAccountScopeLifetime()?.scope;
        if (!scope) throw new Error('The test Home must be applied');
        await prepareSessionDraftPersistenceStorage();
        getStorage().getState().applySessions([{ ...fixSession, serverId: scope.serverId }]);
        const row = { ...record, sourceServerId: scope.serverId };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={row} presentation="page" focusThreadId="native-second" />);
        try {
            expect(screen.findByTestId('review-detail:tab:findings')).not.toBeNull();
            await screen.pressByTestIdAsync('review-detail:tab:findings');
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-finding-toggle:native-first')).not.toBeNull());
            // A link reads its own finding ahead of the later pages; a refusal of that one keeps the others.
            if (linkedRefused) expect(screen.findByTestId('review-finding-toggle:native-second')).toBeNull();
            else await waitForHomeGovernance(() => expect(screen.findByTestId('review-finding-toggle:native-second')).not.toBeNull());
            expect(cursors).toEqual([null]);
            await screen.pressByTestIdAsync('review-findings-load-more-comments');
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-finding-toggle:native-second')).not.toBeNull());
            expect(cursors).toEqual([null, 'native-next']);
            expect(screen.findByTestId('review-finding-body:native-second')).not.toBeNull();
            await screen.pressByTestIdAsync('review-finding-toggle:native-first');
            expect(JSON.stringify(screen.tree.toJSON())).toContain('Sealed explanation native-first');
            await screen.pressByTestIdAsync('review-finding-triage:native-first:accept');
            await waitForHomeGovernance(() => expect(transitions).toHaveLength(1));
            expect(transitions[0]).toMatchObject({ reviewId, expectedServerRevision: 1, reviewTriageStatus: 'accept' });
            expect(served.requests.filter(request => request.path.includes('/execution-runs'))).toHaveLength(0);
            // Implement fixes is the page's one primary (header), not a second button inside the tab.
            const implement = () => screen.tree.root.findByProps({ testID: 'review-detail:header' }).props.pagePrimaryAction;
            await waitForHomeGovernance(() => expect(implement()).toMatchObject({ testID: 'review-detail:implement-primary', disabled: false }));
            vi.mocked(Modal.show).mockReturnValue('native-fix-destination');
            let implementing: Promise<void> | undefined;
            await act(async () => { implementing = implement().onPress(); });
            const chooser = vi.mocked(Modal.show).mock.calls.at(-1)?.[0];
            const chooserProps = chooser?.props;
            if (!chooserProps || !('onResolve' in chooserProps) || typeof chooserProps.onResolve !== 'function') throw new Error('Missing Session chooser');
            const resolveDestination = chooserProps.onResolve;
            await act(async () => {
                resolveDestination({ kind: 'existingSession', serverId: scope.serverId, sessionId: 'native-fix-session' });
                await implementing;
            });
            await waitForHomeGovernance(async () => expect(await loadPendingOutboxForSession('native-fix-session', scope),
                `${screen.getTextContent()}\n${JSON.stringify(served.requests.map(request => ({ path: request.path, method: request.method })))}`).toEqual([
                    expect.objectContaining({ text: expect.stringContaining('native-first'), operation: 'enqueue' }),
                ]));
            expect(await loadPendingOutboxForSession('run-native', scope)).toEqual([]);
            reviewDestinationNavigation.push.mockClear();
            await act(async () => { implementing = implement().onPress(); });
            const newChooserProps = vi.mocked(Modal.show).mock.calls.at(-1)?.[0]?.props;
            if (!newChooserProps || !('onResolve' in newChooserProps) || typeof newChooserProps.onResolve !== 'function') throw new Error('Missing New Session chooser');
            const resolveNewDestination = newChooserProps.onResolve;
            await act(async () => {
                resolveNewDestination({ kind: 'newSession' });
                await implementing;
            });
            await waitForHomeGovernance(() => expect(reviewDestinationNavigation.push).toHaveBeenCalledWith(
                expect.objectContaining({ pathname: '/new', params: expect.objectContaining({ draftId: expect.any(String) }) })));
            // Navigation is the OS boundary; the draft and the accepted-findings prompt stay real.
            const opened = reviewDestinationNavigation.push.mock.calls.at(-1)![0];
            // The field holds the person's request; each finding travels as its own card.
            expect(createNewSessionComposerDocumentOwner({ scope,
                ref: { kind: 'newSession', instanceId: opened.params.draftId } }).read().document.text).toBeTruthy();
            expect(JSON.stringify(readNewSessionDraftFromRepository({ scope, draftId: opened.params.draftId })?.composerAttachmentSeeds))
                .toContain('Sealed explanation native-first');
            expect(await loadPendingOutboxForSession('native-fix-session', scope)).toHaveLength(1);
        } finally { await screen.unmount(); }
    });
    it.each([false, true])('reads native Review questions only for presented findings from their retained Machine and Home (Session: %s)', async withSession => {
        const reviewId = 'native-review-questions';
        const run = ExecutionRunPublicStateSchema.parse({ runId: 'question-run', callId: 'question-call', sidechainId: 'sidechain',
            intent: 'review', backendTarget: { kind: 'builtInAgent', agentId: 'claude' }, display: { title: 'Retained reviewer' },
            permissionMode: 'default', retentionPolicy: 'resumable', runClass: 'bounded', ioMode: 'request_response',
            status: 'succeeded', startedAtMs: 1, finishedAtMs: 2 });
        const record: DecryptedArtifact = { id: reviewId, title: 'Questions', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Questions' },
            body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2,
                reviewerIds: ['opaque-participant'], runs: [{ kind: 'execution', runId: run.runId, machineId: 'question-machine', ...(withSession ? { sessionId: 'question-session' } : {}) }] }] }),
            ownerAccountId: 'owner', access: 'owner', storageMode: 'plain', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const reads: unknown[] = [];
        const retained = { run, structuredMeta: { kind: 'review_narration.v1', payload: {} }, reviewFindings: {
            runRef: { runId: run.runId, callId: run.callId, backendId: 'claude', backendTarget: run.backendTarget, retentionPolicy: 'resumable' },
            summary: 'A question remains', overviewMarkdown: 'A question remains', findings: [], assumptions: [], generatedAtMs: 2,
            questions: [{ id: 'retained-question', text: 'Which Account owns this data?', status: 'open', findingIds: [] }],
        } };
        const actions: unknown[] = [];
        const rpc = installSessionActionRpcBoundary((request, context) => {
            if (request.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_GET)) {
                reads.push({ method: request.method, serverUrl: context.serverUrl, input: request.params });
                return retained;
            }
            if (request.method.endsWith(RPC_METHODS.CAPABILITIES_DESCRIBE)) return EXECUTION_RUN_CAPABILITIES_DESCRIBE_FIXTURE;
            if (request.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_ACTION)) {
                actions.push(request.params);
                retained.reviewFindings.questions[0]!.status = 'answered';
                return { ok: true };
            }
            throw new Error(`Unexpected question RPC: ${request.method}`);
        });
        const reviewerSession = createSessionFixture({ id: 'question-session', active: true,
            metadata: { path: '/repo', host: 'test', machineId: 'question-machine' } });
        const sessions = createSessionMetadataHttpBoundary(() => ({ 'question-session': reviewerSession }));
        const { served } = await setup('document', undefined, false, request => {
            if (request.path === `/v1/artifacts/${reviewId}`) return Response.json(createPlainArtifactHttpFixture(record, 'owner'));
            if (request.path === '/v1/features') return Response.json(FeaturesResponseSchema.parse({ features: {
                execution: { runs: { enabled: true } }, encryption: { plaintextStorage: { enabled: true }, accountOptOut: { enabled: true } } },
                capabilities: { serverIdentity: { serverIdentityId: 'question-home' } } }));
            const machine = createPlainMachineReadHttpResponseFixture(request.path, { method: request.method,
                ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }, 'owner');
            if (machine) return machine;
            if (request.path === '/v1/reviews/comments') return Response.json({ items: [], cursor: null });
            return sessions.handle(request.url, { method: request.method,
                ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined;
        });
        await setServerProfileIdentityForUrl(served.homes.owner!.serverUrl, 'question-home');
        const scope = captureActiveServerAccountScopeLifetime()!.scope;
        if (withSession) {
            await prepareSessionDraftPersistenceStorage();
            getStorage().getState().applySessions([{ ...reviewerSession, serverId: scope.serverId }]);
        }
        const page = (active: boolean) => <PluginSurfaceFocusEligibilityProvider active={active} presentationActive={active}>
            <ArtifactView artifactId={reviewId} artifact={{ ...record, sourceServerId: scope.serverId }} presentation="page" />
        </PluginSurfaceFocusEligibilityProvider>;
        const screen = await renderScreen(page(false));
        try {
            await flushHookEffects();
            expect(reads).toEqual([]);
            await act(async () => { screen.update(page(true)); });
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-question:retained-question'),
                `${screen.getTextContent()}\n${JSON.stringify({ reads, requests: served.requests.map(request => ({ path: request.path, method: request.method, body: request.body })) })}`).not.toBeNull());
            expect(screen.getTextContent()).toContain('Which Account owns this data?');
            expect(reads).toEqual([{ method: `${withSession ? 'question-session' : 'question-machine'}:${SESSION_RPC_METHODS.EXECUTION_RUN_GET}`,
                serverUrl: served.homes.owner!.serverUrl,
                input: { runId: 'question-run', includeStructured: true, includeLatestToolResult: false } }]);
            if (withSession) {
                await screen.pressByTestIdAsync('review-question-answer:retained-question');
                await waitForHomeGovernance(() => expect(screen.findByTestId('review-findings-follow-up')).not.toBeNull());
                const input = screen.findByTestId('review-findings-follow-up')!.findByType(AgentInput);
                const { onChangeText, onSend } = input.props;
                if (!onChangeText || !onSend) throw new Error('The question answer must provide an editable submit control');
                await act(async () => onChangeText('The original Account'));
                await act(async () => onSend({ inputTextOverride: 'The original Account' }));
                await waitForHomeGovernance(() => expect(actions).toEqual([{ runId: 'question-run', actionId: 'review.follow_up',
                    input: { findingIds: [], replyToQuestionId: 'retained-question', messageMarkdown: 'The original Account' } }]));
                expect(rpc.filter(request => request.method.endsWith(SESSION_RPC_METHODS.EXECUTION_RUN_ACTION))
                    .map(request => request.method)).toEqual([`question-session:${SESSION_RPC_METHODS.EXECUTION_RUN_ACTION}`]);
                await waitForHomeGovernance(() => {
                    expect(screen.findByTestId('review-question:retained-question')).not.toBeNull();
                    expect(screen.findByTestId('review-question-answer:retained-question')).toBeNull();
                });
            } else {
                // A finished background reviewer answers too, on the Machine it ran on (`ReviewDetailHost.askReviewer.test`).
                expect(screen.findByTestId('review-question-answer:retained-question')).not.toBeNull();
                expect(screen.findByTestId('review-findings-follow-up-unavailable')).toBeNull();
            }
            const readsBeforeActivity = reads.length;
            await screen.pressByTestIdAsync('review-detail:tab:activity');
            await flushHookEffects();
            expect(reads).toHaveLength(readsBeforeActivity);
        } finally { await screen.unmount(); }
    });
    it('keeps an unreadable durable finding visible as unavailable rather than a clean Review', async () => {
        const reviewId = 'review-unreadable-finding';
        const root = buildReviewCommentFixture({ id: 'unreadable-root', reviewId, roundOrdinal: 1,
            findingIdentity: 'c'.repeat(64), body: '' });
        const record: DecryptedArtifact = { id: reviewId, title: 'Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Review' },
            body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2,
                reviewerIds: ['reviewer'], runs: [] }] }), ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const { artifacts } = await setup('document', undefined, false, request => {
            if (request.path === `/v1/artifacts/${reviewId}`) return Response.json(createPlainArtifactHttpFixture(record, 'owner'));
            if (request.path === '/v1/reviews/comments' && request.method === 'GET') return Response.json({ items: [storePlainReviewCommentFixture(root)], cursor: null });
        });
        artifacts.replaceStoredRow(createPlainArtifactHttpFixture(record, 'owner'));
        const scope = captureActiveServerAccountScopeLifetime()!.scope;
        const screen = await renderScreen(<ArtifactView artifactId={reviewId} artifact={{ ...record, sourceServerId: scope.serverId }} presentation="page" />);
        try {
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-detail:unavailable-finding:unreadable-root')).not.toBeNull());
            expect(screen.findByTestId('review-findings:empty')).toBeNull();
            expect(screen.findByTestId('review-finding-triage:unreadable-root:accept')).toBeNull();
        } finally { await screen.unmount(); }
    });
    it('demands exact Seen before for the opened native finding and links its authorized earlier thread', async () => {
        const reviewId = 'review-seen-before';
        const comments = ['a', 'b'].map((identity, index) => buildReviewCommentFixture({
            id: `seen-root-${index}`, accountId: 'owner', reviewId, roundOrdinal: 1, findingIdentity: identity.repeat(64),
            finding: { id: `finding-${index}`, title: `Native finding ${index}`, summary: 'Captured evidence', severity: 'high', category: 'correctness' },
        }));
        const held = createDeferred<Response>();
        let retry = false;
        const earlierMatches = Array.from({ length: 2000 }, (_, index) => ({ reviewId: 'authorized-earlier',
            commentId: index === 0 ? 'earlier-root' : `earlier-root-${index}`, createdAt: 1 }));
        const artifact: DecryptedArtifact = { id: reviewId, title: 'Native history', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId, title: 'Native history' },
            body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2, reviewerIds: [], runs: [] }] }),
            ownerAccountId: 'owner', access: 'view', storageMode: 'plain', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const { served, artifacts } = await setup('document', undefined, false, request => {
            if (request.path === `/v1/artifacts/${reviewId}`) return Response.json(createPlainArtifactHttpFixture(artifact, 'owner'));
            if (request.path === '/v1/reviews/get') return Response.json({ review: { reviewId, projectSourceId: null, workflowId: null,
                subjectKind: 'repository', sourceKind: 'direct', state: 'completed', currentRoundOrdinal: 1,
                startedAt: 1, finishedAt: 2, createdAt: 1, updatedAt: 2, counts: { total: 2, needsDecision: 2 } },
                human: { reviewId, roundOrdinal: 1, requests: [], verdicts: [], needsYou: { reviewId, roundOrdinal: 1,
                    reason: 'review_needs_you', needsYou: false, requestedVerdict: false, pendingDecisions: true, canSubmitVerdict: false } } });
            if (request.path === '/v1/reviews/comments') return Response.json({ items: comments.map(storePlainReviewCommentFixture), cursor: null });
            if (request.path === '/v1/reviews/history/list') {
                const { findingIdentity } = request.body as { findingIdentity: string };
                if (findingIdentity === comments[1]!.findingIdentity) return Response.json({ matches: [] });
                return retry ? Response.json({ matches: earlierMatches }) : held.promise;
            }
        });
        artifacts.replaceStoredRow(createPlainArtifactHttpFixture(artifact, 'owner'));
        const scope = captureActiveServerAccountScopeLifetime()!.scope;
        const screen = await renderScreen(<ArtifactView artifactId={reviewId} artifact={{ ...artifact, sourceServerId: scope.serverId }} presentation="page" />);
        try {
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-finding-toggle:seen-root-0'),
                `${screen.getTextContent()}\n${JSON.stringify(served.requests.map(request => ({ path: request.path, method: request.method })))}`).not.toBeNull());
            expect(served.requests.filter(request => request.path === '/v1/reviews/history/list')).toHaveLength(0);
            await screen.pressByTestIdAsync('review-finding-toggle:seen-root-0');
            await waitForHomeGovernance(() => expect(served.requests.filter(request => request.path === '/v1/reviews/history/list')).toMatchObject([
                { accountId: 'owner', body: { reviewId, findingIdentity: comments[0]!.findingIdentity } },
            ]));
            // Nothing to say yet draws no section: Seen before appears only once it has an earlier Review to name.
            expect(screen.findByTestId('review-finding-seen:seen-root-0')).toBeNull();
            await act(async () => { held.resolve(Response.json({ error: 'history_temporarily_unavailable' }, { status: 503 })); });
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-finding-seen-retry:seen-root-0')).not.toBeNull());
            retry = true;
            await screen.pressByTestIdAsync('review-finding-seen-retry:seen-root-0');
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-finding-seen-link:seen-root-0:earlier-root')).not.toBeNull());
            // The canonical Expo boundary renders Link as an inert native node; its href is the navigation contract.
            expect(screen.findByTestId('review-finding-seen-link:seen-root-0:earlier-root')?.props.href)
                .toBe(reviewViewRoute('authorized-earlier', { thread: 'earlier-root', serverId: scope.serverId }));
            expect(screen.findAll(node => typeof node.type === 'string'
                && String(node.props.testID).startsWith('review-finding-seen-link:seen-root-0:'))).toHaveLength(3);
            // The external recycler retains the complete result; off-screen matches are not truncated.
            expect(screen.findByTestId('review-finding-seen-matches:seen-root-0')?.props.data).toHaveLength(earlierMatches.length);
            await screen.pressByTestIdAsync('review-finding-toggle:seen-root-1');
            await waitForHomeGovernance(() => expect(served.requests.filter(request => request.path === '/v1/reviews/history/list')).toHaveLength(3));
            await waitForHomeGovernance(() => expect(screen.findByTestId('review-finding-body:seen-root-1')).not.toBeNull());
            // A finding never seen before draws no empty "Seen before" section.
            expect(screen.findByTestId('review-finding-seen:seen-root-1')).toBeNull();
            expect(screen.findByTestId('review-finding-seen-link:seen-root-0:earlier-root')).toBeNull();
            expect(served.requests.filter(request => request.path === '/v1/reviews/history/list')).toMatchObject([
                { body: { reviewId, findingIdentity: comments[0]!.findingIdentity } },
                { body: { reviewId, findingIdentity: comments[0]!.findingIdentity } },
                { body: { reviewId, findingIdentity: comments[1]!.findingIdentity } },
            ]);
            await screen.pressByTestIdAsync('review-finding-toggle:seen-root-1');
            await flushHookEffects();
            expect(served.requests.filter(request => request.path === '/v1/reviews/history/list')).toHaveLength(3);
        } finally { held.resolve(Response.json({ matches: [] })); await screen.unmount(); }
    });

    it('reads workflow finding history with the Review Findings and makes no history read for a direct Review', async () => {
        const { served, scope } = await serveReviewHome(request => {
            if (request.path === '/v1/reviews/get') {
                const reviewId = (request.body as { reviewId: string }).reviewId;
                return Response.json({ review: { reviewId, projectSourceId: null,
                    workflowId: reviewId === 'workflow-review-history' ? 'repository-hunt' : null,
                    subjectKind: 'repository', sourceKind: reviewId === 'workflow-review-history' ? 'workflow' : 'direct',
                    state: 'completed', currentRoundOrdinal: 1, startedAt: 1, finishedAt: 2, createdAt: 1, updatedAt: 2,
                    counts: { total: 0, needsDecision: 0 } },
                    human: { reviewId, roundOrdinal: 1, requests: [], verdicts: [], needsYou: {
                        reviewId, roundOrdinal: 1, reason: 'review_needs_you', needsYou: false,
                        requestedVerdict: false, pendingDecisions: false, canSubmitVerdict: false } } });
            }
            if (request.path === '/v1/reviews/history/list') return Response.json({ previousReviewId: 'earlier-review', items: [{
                findingIdentity: 'f'.repeat(64), priorReviewCount: 2, priorRunCount: 4, firstObservedAt: 1,
                inCurrentReview: true, inPreviousReview: true, currentAppearances: [], previousAppearances: [],
                newSincePrevious: false, openReviewCount: 1,
            }] });
        });
        const review = (id: string): DecryptedArtifact => ({ id, sourceServerId: scope.serverId, title: 'Repository Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId: id, title: 'Repository Review' },
            body: JSON.stringify({ v: 1, rounds: [{ ordinal: 1, state: 'completed', startedAt: 1, finishedAt: 2, reviewerIds: [], runs: [] }] }),
            ownerAccountId: 'owner', access: 'view', storageMode: 'plain', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 });
        const screen = await renderScreen(<ArtifactView artifactId="workflow-review-history" artifact={review('workflow-review-history')} presentation="page" />);
        try {
            await waitForHomeGovernance(() => expect(served.requests.filter(request => request.path === '/v1/reviews/get')).toHaveLength(1));
            // A Hunt finding's standing across runs is a fact on its row: one read, with the opened Findings.
            await waitForHomeGovernance(() => expect(served.requests.filter(request => request.path === '/v1/reviews/history/list')).toHaveLength(1));
            await screen.pressByTestIdAsync('review-detail:tab:activity');
            await flushHookEffects();
            expect(served.requests.filter(request => request.path === '/v1/reviews/history/list')).toMatchObject([
                { accountId: 'owner', body: { workflowId: 'repository-hunt', reviewId: 'workflow-review-history' } },
            ]);
            await screen.update(<ArtifactView artifactId="direct-review-history" artifact={review('direct-review-history')} presentation="page" />);
            await waitForHomeGovernance(() => expect(served.requests.filter(request => request.path === '/v1/reviews/get')).toHaveLength(2));
            await flushHookEffects();
            expect(served.requests.filter(request => request.path === '/v1/reviews/history/list')).toHaveLength(1);
        } finally { await screen.unmount(); }
    });
    it('demands Review metadata only in the opened Artifact Home', async () => {
        const served = await serveActionHomes({
            homes: [{ key: 'owner', serverUrl: 'https://review-metadata.test', accountId: 'owner' }],
            route: request => {
                if (request.path === '/v1/reviews/get') return Response.json({ review: { reviewId: 'review-scope', projectSourceId: null, workflowId: null,
                subjectKind: 'repository', sourceKind: 'direct', state: 'completed', currentRoundOrdinal: 1,
                startedAt: 1, finishedAt: 2, createdAt: 1, updatedAt: 2, counts: { total: 0, needsDecision: 0 } },
                human: { reviewId: 'review-scope', roundOrdinal: 1, requests: [], verdicts: [], needsYou: {
                    reviewId: 'review-scope', roundOrdinal: 1, reason: 'review_needs_you', needsYou: false,
                    requestedVerdict: false, pendingDecisions: false, canSubmitVerdict: false } } });
                return createEmptyAccountBootstrapHttpResponse(request.url.pathname + request.url.search, { method: request.method,
                    ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }) }) ?? undefined;
            },
        });
        disposeHome = served.dispose;
        expect(await sync.awaitBootstrapForegroundAcquisition()).toBe(true);
        const scope = captureActiveServerAccountScopeLifetime()?.scope;
        expect(scope).not.toBeNull();
        const row: DecryptedArtifact = { id: 'review-scope', sourceServerId: scope!.serverId, title: 'Scoped Review', isDecrypted: true,
            header: { kind: 'review.v1', v: 1, reviewId: 'review-scope', title: 'Scoped Review' },
            body: JSON.stringify({ v: 1, rounds: [] }), ownerAccountId: 'another-person', access: 'view', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
        const screen = await renderScreen(<ArtifactView artifactId={row.id} artifact={row} presentation="page" />);
        await waitForHomeGovernance(() => expect(served.requests.filter(request => request.path === '/v1/reviews/get')).toHaveLength(1));
        await screen.update(<ArtifactView artifactId="review-other-home" artifact={{ ...row, id: 'review-other-home',
            sourceServerId: 'a-different-home', header: { ...row.header!, reviewId: 'review-other-home' } }} presentation="page" />);
        await flushHookEffects({ cycles: 20 });
        expect(served.requests.filter(request => request.path === '/v1/reviews/get')).toHaveLength(1);
        await screen.unmount();
    });
    it.each([{ kind: 'image', warm: false }, { kind: 'html', warm: false }, { kind: 'image', warm: true }, { kind: 'html', warm: true }] as const)(
        'opens $kind (warm=$warm) through one authenticated head and renders its private preview', async ({ kind, warm }) => {
        const { served } = await setup(kind, undefined, warm);
        const screen = await renderScreen(<OpenView id="document" />);
        await vi.waitFor(() => expect(kind === 'image' ? screen.findByTestId('artifact:viewerBody') : screen.findHostByTestId('artifact:htmlPreview')).not.toBeNull());
        const heads = served.requests.filter(request => request.path === '/v1/artifacts/document');
        console.info('Artifact view measurement', { kind, warm, heads: heads.length,
            blobs: served.requests.filter(request => request.path.includes('/blobs/')).length,
            shells: served.requests.filter(request => request.path.endsWith('/html-preview')).length });
        expect(heads).toHaveLength(1);
        expect(served.requests.filter(request => request.path.endsWith('/html-preview'))).toHaveLength(0);
        // Public feature discovery may be anonymous; every private Artifact operation must authenticate.
        const privateRequests = served.requests.filter(request => request.path === '/v1/artifacts' || request.path.startsWith('/v1/artifacts/'));
        expect(privateRequests.every(request => request.accountId === 'owner')).toBe(true);
        await screen.unmount();
    });

    it('leaves a generic file download deferred and suppresses the retired preview while renewed authority reads again', async () => {
        const { served } = await setup('file');
        const file = await renderScreen(<OpenView id="document" />);
        await flushHookEffects();
        await vi.waitFor(() => expect(file.findByTestId('artifact:download')).not.toBeNull());
        expect(served.requests.some(request => request.path.includes('/blobs/'))).toBe(false);
        await file.unmount();
        await disposeHome?.();
        const pending = createDeferred<Response>();
        const renewed = createDeferred<Response>();
        let blobReads = 0;
        const next = await setup('image', undefined, false, request => request.path.includes('/blobs/')
            ? ++blobReads === 1 ? pending.promise : renewed.promise : undefined);
        const image = await renderScreen(<OpenView id="document" />);
        const response = () => Response.json({ blobId: next.reference.blobId, content: { t: 'plain', v: encodeBase64(next.bytes) } });
        try {
            await vi.waitFor(() => expect(blobReads).toBe(1));
            await act(async () => { retireActiveServerAccountScopeLifetime(); });
            await vi.waitFor(() => expect(blobReads).toBe(2));
            await act(async () => { pending.resolve(response()); });
            await flushHookEffects();
            expect(image.findByTestId('artifact:viewerBody') === null).toBe(true);
            expect(URL.createObjectURL).not.toHaveBeenCalled();
            await act(async () => { renewed.resolve(response()); });
            await vi.waitFor(() => expect(image.findByTestId('artifact:viewerBody')).not.toBeNull());
        } finally {
            pending.resolve(response());
            renewed.resolve(response());
            await image.unmount();
        }
    });

    it('reopens an HTML frame retry through fresh Account authority without repeating a head within either operation', async () => {
        const { served } = await setup('html');
        const screen = await renderScreen(<OpenView id="document" />);
        await vi.waitFor(() => expect(screen.findHostByTestId('artifact:htmlPreview')).not.toBeNull());
        await act(async () => { screen.findHostByTestId('artifact:htmlPreview')!.props.onError(); });
        await screen.pressByTestIdAsync('artifact:htmlPreviewRetry');
        await vi.waitFor(() => expect(screen.findHostByTestId('artifact:htmlPreview')).not.toBeNull());
        expect(served.requests.filter(request => request.path === '/v1/artifacts/document')).toHaveLength(2);
        expect(served.requests.filter(request => request.path.endsWith('/html-preview'))).toHaveLength(0);
        await screen.unmount();
    });

    it('cancels a superseded revision and does not install its late private preview', async () => {
        const pending = createDeferred<Response>();
        let blobReads = 0;
        const { served, head, row, bytes, reference } = await setup('image', undefined, false, request => {
            if (!request.path.includes('/blobs/')) return;
            if (++blobReads === 1) return pending.promise;
            return Response.json({ blobId: reference.blobId, content: { t: 'plain', v: encodeBase64(bytes) } });
        });
        const screen = await renderScreen(<OpenView id="document" />);
        await vi.waitFor(() => expect(blobReads).toBe(1));
        head.headerVersion = 2;
        head.bodyVersion = 2;
        await act(async () => { getStorage().getState().updateArtifact({ ...row, headerVersion: 2, bodyVersion: 2 }); });
        await vi.waitFor(() => expect(screen.findByTestId('artifact:viewerBody')).not.toBeNull());
        expect(getStorage().getState().artifacts.document?.bodyVersion).toBe(2);
        expect(served.requests.filter(request => request.path === '/v1/artifacts/document')).toHaveLength(2);
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
        pending.resolve(Response.json({ blobId: reference.blobId, content: { t: 'plain', v: encodeBase64(bytes) } }));
        await flushHookEffects();
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
        await screen.unmount();
    });
});

describe('dashboard Artifacts', () => {
    const scope = { serverId: 'home', accountId: 'owner' };
    function dashboardRow(owner: Readonly<{ kind: 'project'; projectId: string; layoutId?: string }>, name?: string): DecryptedArtifact {
        const surface = { ...scope, owner };
        const layout = { v: 1 as const, surface, ...(name ? { name } : {}), items: WidgetLayoutItemsV1Schema.parse(projectOverviewPresetV1().items) };
        const header = buildWidgetSurfaceArtifactHeaderV1(layout);
        return { id: buildWidgetSurfaceArtifactIdV1(surface), title: String(header.title), header: { ...header, title: String(header.title) }, rawHeader: header, isDecrypted: true,
            body: JSON.stringify(layout), ownerAccountId: 'owner', access: 'owner', storageMode: 'plain',
            headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
    }
    // A dashboard is browserListed:false and addressedReadAllowed:false: the Artifact view refuses it, held or cold,
    // and offers no toolbar. It is opened and deleted on the page that owns it (its Project, or Usage and the other core pages).
    it('refuses a held dashboard with the typed refusal and offers no toolbar', async () => {
        const row = dashboardRow({ kind: 'project', projectId: 'happier-app', layoutId: 'release' }, 'Release review');
        getStorage().getState().addArtifact(row);
        const screen = await renderScreen(<ArtifactDetailContent id={row.id} artifact={row} />);
        try {
            await vi.waitFor(() => expect(screen.findByTestId('artifact:bodyFailed')).not.toBeNull());
            expect(screen.findByTestId('artifact:bodyFailed-diagnostic-artifact_kind_internal')).not.toBeNull();
            for (const id of ['artifact:actions', 'artifact:delete', 'artifact:share', 'artifact:history', 'artifact:edit', 'artifact:body'])
                expect(screen.findByTestId(id), id).toBeNull();
        } finally {
            await screen.unmount();
        }
    });

    it('sends a typed edit link for a held dashboard to its view, never the text editor', async () => {
        const row = dashboardRow({ kind: 'project', projectId: 'happier-app' });
        const screen = await renderScreen(<EditArtifactContent id={row.id} artifact={row} />);
        try {
            expect(screen.findByTestId('artifact-editor:body:source')).toBeNull();
            expect(screen.tree.root.findByType('Redirect').props.href).toBe(`/artifacts/${row.id}`);
        } finally {
            await screen.unmount();
        }
    });

    it('refuses a dashboard that arrives on a cold read, with no toolbar', async () => {
        const header = { kind: 'widget-area-layout.v1', v: 1, title: 'Overview' };
        const { served } = await setup('document', undefined, false, request => request.path === '/v1/artifacts/document'
            ? Response.json({ id: 'document', ownerAccountId: 'owner', access: 'owner', publicAudience: 'none', encryptionMode: 'plain',
                headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
                header: encodePlainArtifactStoredContent(header), body: encodePlainArtifactStoredContent({ body: '{"v":1}' }),
                dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER })
            : undefined, true);
        const screen = await renderScreen(<OpenView id="document" />);
        try {
            await vi.waitFor(() => expect(served.requests.some(request => request.path === '/v1/artifacts/document')).toBe(true));
            await vi.waitFor(() => expect(screen.findByTestId('artifact:bodyFailed-diagnostic-artifact_kind_internal')).not.toBeNull());
            for (const id of ['artifact:actions', 'artifact:delete', 'artifact:share', 'artifact:body'])
                expect(screen.findByTestId(id), id).toBeNull();
        } finally {
            await screen.unmount();
        }
    });
});
