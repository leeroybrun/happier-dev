// Load the Account fixture before modules that depend on its platform boundaries.
import { ACCOUNT_ID, ACCOUNT_TOKEN, type SyncAccountChangeCatchUpHarness, type SyncAccountChangeWakeSchedulingHarness, account, accountChangeWake, changesResponse, domainHttp, jsonResponse, prepareAccountChangeWakeSchedulingHarness, restoreTestAccount, sockets, syncRuntime } from './accountChangeCatchUpTestFixture';
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react-test-renderer';
import { createPlainSessionCurrentProjectionRecordFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { waitForHomeGovernance } from '@/dev/testkit/harness/homeGovernanceHarness';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { renderHook } from '@/dev/testkit/hooks/renderHook';
import * as React from 'react';
import { renderScreen } from '@/dev/testkit/render/renderScreen';
import { flushHookEffects } from '@/dev/testkit/hooks/flushHookEffects';
import { ArtifactAccessGrantsListResponseV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { deriveArtifactStoredKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import type { ArtifactSharingResourceV1 } from '@happier-dev/protocol/artifacts/artifactSharingV1';
import { REVIEW_ARTIFACT_KIND_V1, ReviewArtifactHeaderV1Schema } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { createArtifactStoreBoundary, createPlainArtifactHttpFixture } from '@/dev/testkit/harness/artifactStoreBoundary';
import { ReviewCommentChangesHintV1Schema } from '@happier-dev/protocol/reviews/comments/v1';
import { HOME_GOVERNANCE_ACCOUNT_CHANGE_ENTITY_ID_V1, TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1, type ChangeEntry } from '@happier-dev/protocol/changes';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { createAccountEncryptionCurrentnessFixtureForCredentials } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { homeGovernancePolicyProjectionFixture, homeGovernanceProjectionFixture } from '@/dev/testkit/fixtures/homeGovernanceFixtures';
import { HomeGovernanceEligibilityV1Schema } from '@happier-dev/protocol/home/governance';

function governanceEligibilityResponse(): Response {
    return jsonResponse(HomeGovernanceEligibilityV1Schema.parse({
        teamsEnabled: true, createTeam: false, createTeamForChosenAccount: false, homeAdministration: true,
    }));
}

describe('sync AccountChange catch-up projection · Home wake and reconnect', () => {
    it('refreshes observed Session records from a Home wake before detailed catch-up can publish', async () => {
        const sessionId = 'mounted-board-session';
        let revision = 'ssr1.AAAACHN5c3JlY18xAAAAAQ';
        let recordReads = 0;
        await restoreTestAccount({ runtimeRequest: path => {
            if (path === `/v2/sessions/${sessionId}`) return jsonResponse({
                session: createPlainSessionCurrentProjectionRecordFixture({ id: sessionId }),
            });
            if (path === `/v2/sessions/${sessionId}/system-records`) {
                recordReads++;
                return jsonResponse({ records: [{ id: 'sysrec_1', revision,
                    address: { owner: 'host', namespace: 'surface', kind: 'layout.v1', localId: 'layout' },
                    content: { t: 'plain', v: { v: 1, tabs: [] } },
                    createdAt: '2026-09-05T00:00:00.000Z', updatedAt: '2026-09-05T00:00:00.000Z',
                }], nextCursor: null, hasNext: false });
            }
            return undefined;
        } });
        const { sync } = await import('./syncEngine');
        const { getActiveServerAccountScope } = await import('./domains/scope/activeServerAccountScope');
        const { publishHomeAccountChange } = await import('./runtime/orchestration/homeAccountChange');
        const scope = getActiveServerAccountScope();
        if (!scope) throw new Error('Expected restored Account scope');
        const address = { serverId: scope.serverId, sessionId };
        const acquired = await sync.withSessionSystemRecordRuntime(address, async runtime => runtime.repository);
        expect(acquired.status).toBe('ok');
        if (acquired.status !== 'ok') throw new Error('Expected Session record authority');
        const repository = acquired.value;
        const query = { type: 'list', namespace: 'surface' } as const;
        const stop = repository.subscribe(address, query, () => {});
        try {
            await waitForHomeGovernance(() => expect(repository.getSnapshot(address, query).data?.records[0]?.revision).toBe(revision));
            const initialReads = recordReads;
            publishHomeAccountChange('another-home', undefined, { source: 'catch-up-pending' });
            publishHomeAccountChange(scope.serverId, ['self'], { changeKinds: ['account'] });
            expect(recordReads).toBe(initialReads);
            // A focused socket wake asks the canonical feed what changed. It
            // carries no record/access fact yet; unrelated Account traffic must
            // not keep an admitted Board stale while that feed is in flight.
            for (let wake = 0; wake < 1_000; wake++) {
                publishHomeAccountChange(scope.serverId, undefined, { source: 'catch-up-pending' });
            }
            expect(repository.getSnapshot(address, query)).toMatchObject({ freshness: 'fresh', loading: 'idle' });
            expect(recordReads).toBe(initialReads);
            for (const source of ['catch-up-pending', 'socket'] as const) {
                publishHomeAccountChange(scope.serverId, [sessionId], { source, changeKinds: ['session'], sessionSystemRecords: [] });
                expect(repository.getSnapshot(address, query).freshness).toBe('fresh');
            }
            expect(recordReads).toBe(initialReads);
            revision = 'ssr1.AAAACHN5c3JlY18xAAAAAg';
            publishHomeAccountChange(scope.serverId, ['session-record:sysrec_1'], { source: 'socket', changeKinds: ['account'],
                sessionSystemRecords: [{ sessionId, address: { owner: 'host', namespace: 'surface', kind: 'layout.v1', localId: 'layout' } }] });
            expect(repository.getSnapshot(address, query).freshness).toBe('stale');
            await waitForHomeGovernance(() => expect(repository.getSnapshot(address, query).data?.records[0]?.revision).toBe(revision));
            expect(repository.getSnapshot(address, query)).toMatchObject({ freshness: 'fresh', loading: 'idle' });
            revision = 'ssr1.AAAACHN5c3JlY18xAAAAAw';
            publishHomeAccountChange(scope.serverId);
            expect(repository.getSnapshot(address, query).freshness).toBe('stale');
            await waitForHomeGovernance(() => expect(repository.getSnapshot(address, query).data?.records[0]?.revision).toBe(revision));
            // Known access changes still withdraw freshness before a reread,
            // even when the detailed feed is pending.
            publishHomeAccountChange(scope.serverId, [sessionId], { source: 'catch-up-pending', changeKinds: ['share'] });
            expect(repository.getSnapshot(address, query).freshness).toBe('stale');
            await waitForHomeGovernance(() => expect(repository.getSnapshot(address, query).freshness).toBe('fresh'));
        } finally { stop(); }
    });

    it('publishes one broad revalidation per blocked cursor and connection, not one per catch-up', async () => {
        const { PROJECT_ACCOUNT_ROWS_KV_PREFIX_V1 } = await import('@happier-dev/protocol/projects/projectAccountRowsV1');
        const { subscribeHomeAccountChange } = await import('./runtime/orchestration/homeAccountChange');
        await restoreTestAccount({});
        const runtime = syncRuntime as unknown as SyncAccountChangeWakeSchedulingHarness;
        const broad: unknown[] = [];
        const release = subscribeHomeAccountChange(event => {
            if (event.source === 'catch-up-pending' && event.changeKinds === undefined) broad.push(event);
        }, { includeCatchUpPending: true });
        const blockedPage = (cursor: number) => ({ changes: [{ cursor, changedAt: 1, kind: 'account',
            entityId: `${PROJECT_ACCOUNT_ROWS_KV_PREFIX_V1}unrecognized`, hint: null }], nextCursor: cursor });
        let feedReads = 0;
        try {
            // Every read re-serves the blocked row; a catch-up spin fails here.
            changesResponse.mockImplementation(async () => {
                feedReads++;
                if (feedReads > 50) throw new Error('Catch-up kept reading the feed');
                return blockedPage(1);
            });
            for (let catchUp = 0; catchUp < 3; catchUp++) await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            expect(broad).toHaveLength(1);
            await syncRuntime!.resumeSync('manual');
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            expect(broad).toHaveLength(2);
        } finally { release(); changesResponse.mockImplementation(async () => ({ changes: [], nextCursor: 1 })); }
    });

    it.each(['blocked', 'held'] as const)('revalidates mounted skill reach while the focused catch-up is %s', async phase => {
        const { createPromptLibraryCatalogBoundary } = await import('@/dev/testkit/harness/promptLibraryCatalogBoundary');
        const { PROJECT_ACCOUNT_ROWS_KV_PREFIX_V1 } = await import('@happier-dev/protocol/projects/projectAccountRowsV1');
        const catalog = createPromptLibraryCatalogBoundary({ records: [{ key: 'skill-rules', value: { v: 1,
            rules: [{ id: 'built-in-on', skillId: 'happier:happier', target: { t: 'allMachines' }, enabled: true,
                createdAt: 1, updatedAt: 1 }] } }] });
        const work: string[] = [];
        let measuring = false;
        const ruleResponseGate = createDeferred<void>();
        let ruleRequested = false;
        domainHttp.mockImplementation(async ({ url, init }) => {
            const path = new URL(url).pathname;
            const response = await catalog.handle(path, init);
            if (measuring && path.endsWith('/prompt-library/skill-rules') && (init?.method ?? 'GET') === 'GET') {
                ruleRequested = true;
                await ruleResponseGate.promise;
            }
            return response ?? Response.json({}, { status: 404 });
        });
        await restoreTestAccount({ onRequest: path => { if (measuring) work.push(path); } });
        const rowCodec = await import('@happier-dev/protocol/prompts/library/promptLibraryRowsV1');
        const decrypts = vi.spyOn(rowCodec, 'openPromptLibraryContentV1');
        const readers = await import('./api/account/apiPromptLibraryCatalog');
        const catalogReads = vi.spyOn(readers, 'readPromptLibraryCatalogProjection');
        const rowReads = vi.spyOn(readers, 'readPromptLibraryCatalogRowsProjection');
        const { useSkillsLibrary } = await import('./domains/skills/useSkillsLibrary');
        const { buildSkillsReach } = await import('@/components/settings/skills/skillsCollectionModel');
        const { resetPromptLibraryCatalogEngineForTests } = await import('./engine/settings/promptLibraryCatalogEngine');
        const { resetPromptLibraryCatalogSnapshotsForTests } = await import('./store/settings/promptLibraryCatalogSnapshot');
        const hook = await renderHook(() => useSkillsLibrary());
        const runtime = syncRuntime as unknown as SyncAccountChangeWakeSchedulingHarness;
        const responseGate = createDeferred<void>();
        let requestedChanges = false;
        const reachesMachine = () => buildSkillsReach(hook.getCurrent().items, [{ machineId: 'online', name: 'Online',
            platform: 'posix', agentIds: ['codex'], online: true, offline: false, lastSeenAt: null }])
            .machines.some(machine => machine.skillIds.includes('happier:happier'));
        try {
            await vi.waitFor(() => expect(hook.getCurrent().items.find(item => item.skillId === 'happier:happier')?.rules[0]?.enabled).toBe(true));
            expect(reachesMachine()).toBe(true);
            const record = catalog.read('skill-rules');
            if (record.key !== 'skill-rules') throw new Error('Expected rules');
            const response = await catalog.handle('/v1/account/entity-rows/prompt-library/skill-rules', {
                method: 'POST', body: JSON.stringify({ expectedRevision: catalog.revision('skill-rules'), content: { t: 'plain',
                    v: { ...record, value: { ...record.value, rules: record.value.rules.map(rule => ({ ...rule, enabled: false, updatedAt: 2 })) } } } }),
            });
            expect(await response?.json()).toMatchObject({ status: 'updated', revision: 2 });
            // This real ChangeEntry is an unmaterializable historical row. The newer reach
            // write lies beyond this short page, so it cannot supply an exact row wake.
            changesResponse.mockImplementationOnce(async () => {
                requestedChanges = true;
                if (phase === 'held') await responseGate.promise;
                return { changes: [{ cursor: 1, changedAt: 1, kind: 'account',
                    entityId: `${PROJECT_ACCOUNT_ROWS_KV_PREFIX_V1}unrecognized`, hint: null }], nextCursor: 1 };
            });
            const cursorBefore = runtime.changesCursor;
            measuring = true;
            decrypts.mockClear(); catalogReads.mockClear(); rowReads.mockClear();
            await act(async () => {
                if (phase === 'held') await runtime.handleUpdate(accountChangeWake('reach-changed-during-catch-up'));
                else await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            });
            await vi.waitFor(() => expect(requestedChanges).toBe(true));
            await vi.waitFor(() => expect(ruleRequested).toBe(true));
            const { publishHomeAccountChange } = await import('./runtime/orchestration/homeAccountChange');
            const entityId = rowCodec.buildPromptLibraryPhysicalKeyV1('skill-rules');
            // The detailed wake can arrive before the early read answers. It must
            // not cause a second request for the revision that read then receives.
            publishHomeAccountChange(account!.serverId, [entityId], { entityRevisions: { [entityId]: 2 } });
            ruleResponseGate.resolve();
            await vi.waitFor(() => expect(hook.getCurrent().items.find(item => item.skillId === 'happier:happier')?.rules[0]?.enabled).toBe(false));
            expect(reachesMachine()).toBe(false);
            expect(runtime.changesCursor).toBe(cursorBefore);
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(work.filter(path => path.includes('prompt-library') || path.includes('/artifacts') || path.includes('/account/settings')))
                .toEqual(['/v1/account/entity-rows/prompt-library/skill-rules']);
            expect(decrypts).toHaveBeenCalledTimes(1);
            expect(catalogReads).not.toHaveBeenCalled();
            expect(rowReads).toHaveBeenCalledTimes(1);
            console.info(JSON.stringify({ phase, requests: work, rowDecrypts: decrypts.mock.calls.length,
                catalogRefreshes: catalogReads.mock.calls.length, scopedRowRefreshes: rowReads.mock.calls.length }));
        } finally {
            ruleResponseGate.resolve();
            responseGate.resolve();
            await runtime.resumeInFlight;
            await hook.unmount(); resetPromptLibraryCatalogEngineForTests(); resetPromptLibraryCatalogSnapshotsForTests();
        }
    });

    it('scopes Team refreshes across feed checkpoints and recovers after a missed Team publication', async () => {
        await restoreTestAccount({});
        const runtime = syncRuntime as unknown as SyncAccountChangeCatchUpHarness;
        const { isTeamHomeAccountChange, subscribeHomeAccountChange } = await import('./runtime/orchestration/homeAccountChange');
        const changesSeen: Array<{ teamIds: readonly string[] | undefined; refreshTeamA: boolean }> = [];
        const release = subscribeHomeAccountChange(event => {
            if (event.feedPageConsumed && event.entityIds?.includes(TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1)) {
                changesSeen.push({ teamIds: event.teamIds, refreshTeamA: isTeamHomeAccountChange(event, 'team-a') });
            }
        });
        const teamChange = (cursor: number, teamId: string, previousCursor: number | null) => ({
            kind: 'account', entityId: TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1, cursor, changedAt: cursor,
            hint: { teamId, previousCursor },
        });
        let page: { changes: ChangeEntry[]; nextCursor: number } = { changes: [], nextCursor: 0 };
        changesResponse.mockImplementation(async ({ url }) => {
            const after = Number(new URL(url).searchParams.get('after'));
            return { changes: page.changes.filter(change => change.cursor > after), nextCursor: Math.max(after, page.nextCursor) };
        });
        try {
            page = { changes: [teamChange(1, 'team-a', null)], nextCursor: 1 };
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            page = { changes: [{ kind: 'account', entityId: 'public-profile', cursor: 2, changedAt: 2 }], nextCursor: 2 };
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            page = { changes: [teamChange(3, 'team-b', 1)], nextCursor: 3 };
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            page = { changes: [{ kind: 'account', entityId: 'public-profile', cursor: 5, changedAt: 5 }], nextCursor: 5 };
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            page = { changes: [teamChange(6, 'team-b', 4)], nextCursor: 6 };
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            expect(changesSeen).toEqual([
                { teamIds: ['team-a'], refreshTeamA: true },
                { teamIds: ['team-b'], refreshTeamA: false },
                { teamIds: undefined, refreshTeamA: true },
            ]);
        } finally { release(); }
    });

    it('reconciles an admitted grant roster after a merged Review feed change while retained', async () => {
        const runtime = await prepareAccountChangeWakeSchedulingHarness();
        await import('@/sync/ops/actions/defaultActionExecutor');
        const { useArtifactAudience } = await import('@/components/artifacts/useArtifactAudience');
        const { PluginSurfaceFocusEligibilityProvider } = await import('@/components/ui/presentation/PluginSurfaceFocusEligibility');
        const { subscribeHomeAccountChange } = await import('./runtime/orchestration/homeAccountChange');
        if (!account) throw new Error('Expected restored Home');
        const serverId = account.serverId;
        const artifactId = 'retained-audience';
        const header = ReviewArtifactHeaderV1Schema.parse({ v: 1, kind: REVIEW_ARTIFACT_KIND_V1, reviewId: artifactId, title: 'Review' });
        const resource: ArtifactSharingResourceV1 = {
            artifactId, header, ownerAccountId: ACCOUNT_ID, access: 'owner', publicAudience: 'none',
        };
        const grantPath = `/v1/artifacts/${artifactId}/access/grants`;
        const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => ACCOUNT_ID, encryptionMode: 'plain' });
        artifacts.replaceStoredRow(createPlainArtifactHttpFixture({ id: artifactId, title: header.title, isDecrypted: true,
            header, body: JSON.stringify({ v: 1, rounds: [] }), ownerAccountId: ACCOUNT_ID, access: 'owner',
            storageMode: 'plain', headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1,
        }, ACCOUNT_ID));
        let reads = 0;
        let team: 'studio' | 'delivery' | null = 'studio';
        domainHttp.mockImplementation(async ({ url, init }) => {
            const address = new URL(url);
            if (address.pathname !== grantPath) {
                return artifacts.handle(`${address.pathname}${address.search}`, init) ?? Response.json({}, { status: 404 });
            }
            reads++;
            return jsonResponse(ArtifactAccessGrantsListResponseV1Schema.parse({
                artifactId, ownerAccountId: ACCOUNT_ID, access: 'owner', writtenByOthers: false,
                grants: team === null ? [] : [{ principal: { kind: 'team', teamId: team }, accessLevel: 'edit',
                    createdByAccountId: ACCOUNT_ID, createdAt: 1, display: { name: team } }],
            }));
        });
        let audience: ReturnType<typeof useArtifactAudience> = null;
        function AudienceHeader() {
            audience = useArtifactAudience(resource, serverId);
            return null;
        }
        const page = (presented: boolean) => React.createElement(PluginSurfaceFocusEligibilityProvider,
            { active: true, presentationActive: presented, children: React.createElement(AudienceHeader) });
        const findingRevisions: number[] = [];
        const stop = subscribeHomeAccountChange(event => {
            if (event.feedPageConsumed) for (const change of event.reviewCommentChanges ?? []) {
                if (change.reviewId === artifactId) findingRevisions.push(change.serverRevision);
            }
        }, { serverIds: [serverId] });
        const publishFeedPage = async (cursor: number) => {
            const change: ChangeEntry = { cursor, changedAt: cursor, kind: 'artifact', entityId: artifactId, hint: {
                artifactKinds: [deriveArtifactStoredKindV1(header)],
                reviewComments: ReviewCommentChangesHintV1Schema.parse({ v: 1, changes: [
                    { commentId: 'finding', serverRevision: cursor, state: 'dismissed' },
                ] }),
            } };
            changesResponse.mockImplementation(async ({ url }) => {
                const after = Number(new URL(url).searchParams.get('after'));
                return { changes: after < cursor ? [change] : [], nextCursor: Math.max(cursor, after) };
            });
            await act(async () => { await runtime.resumeViaChanges({ accountId: ACCOUNT_ID }); });
            expect(runtime.changesCursor).toBe(String(cursor));
            expect(findingRevisions.at(-1)).toBe(cursor);
        };
        const screen = await renderScreen(page(true));
        const currentAudience = () => audience;
        try {
            await waitForHomeGovernance(() => expect(currentAudience()?.team).toBe('studio'));
            const initial = currentAudience();
            expect(reads).toBe(1);
            await publishFeedPage(1);
            await waitForHomeGovernance(() => expect(reads).toBe(2));
            await flushHookEffects();
            expect(currentAudience()).toBe(initial);
            team = 'delivery';
            await publishFeedPage(2);
            await waitForHomeGovernance(() => expect(currentAudience()?.grants?.[0]?.principal).toEqual({ kind: 'team', teamId: 'delivery' }));
            expect(reads).toBe(3);

            await act(async () => { screen.update(page(false)); });
            const beforeHideWake = reads;
            team = null;
            await publishFeedPage(3);
            await flushHookEffects();
            const beforeReveal = reads;
            await act(async () => { screen.update(page(true)); });
            await waitForHomeGovernance(() => expect(currentAudience()).toMatchObject({ grants: [], shared: false, team: null }));
            const cost = [1, beforeReveal - beforeHideWake, reads - beforeReveal];
            console.info('retained_artifact_audience_feed_cost', { coldHiddenReveal: cost, findingRevisions });
            expect(cost).toEqual([1, 0, 1]);
        } finally {
            stop();
            await screen.unmount();
        }
    });

    it('keeps mounted Account readers quiet when a committed send holds its own Session cursor', async () => {
        const sessionId = 'outbound-session';
        let sessionReads = 0;
        let sessionAvailable = false;
        let governanceRevision = 1;
        await restoreTestAccount({ connectedSocket: true, physicalRequest: url => {
            if (new URL(url).pathname !== '/v2/sessions/read-batch' || sessionAvailable) return undefined;
            sessionReads++;
            return Promise.resolve(Response.json({ error: 'temporarily_unavailable' }, { status: 503 }));
        } });
        if (!syncRuntime || !account) throw new Error('Expected restored Sync');
        const sync = syncRuntime;
        const runtime = sync as unknown as SyncAccountChangeCatchUpHarness;
        const { storage } = await import('./domains/state/storage');
        const { getActiveServerAccountScope } = await import('./domains/scope/activeServerAccountScope');
        const { observeTeamsDirectory } = await import('./engine/teams/teamsDirectoryEngine');
        const { getTeamsDirectorySnapshot } = await import('./store/teams/teamsSnapshots');
        const { observeHomeGovernance } = await import('./engine/home/governance/homeGovernanceEngine');
        const { getHomeGovernanceSnapshot } = await import('./store/home/governance/homeGovernanceSnapshots');
        const { NO_HOME_CAPABILITIES_V1 } = await import('@happier-dev/protocol/home/governance');
        const { teamDirectoryQueryKeyV1 } = await import('@happier-dev/protocol/teams');
        const scope = getActiveServerAccountScope();
        if (!scope) throw new Error('Expected restored Account scope');
        const session = createSessionFixture({ id: sessionId, serverId: account.serverId, seq: 0, active: true });
        if (!session.metadata) throw new Error('Expected Session metadata');
        // This runtime uses the acknowledged message transport for direct sends.
        storage.getState().applySessions([{ ...session, metadata: { ...session.metadata, version: '0.0.1' } }]);
        const reads: string[] = [];
        domainHttp.mockImplementation(async ({ url }) => {
            const path = new URL(url).pathname;
            if (path === '/v1/teams/list') {
                reads.push(path);
                return jsonResponse({ items: [], nextCursor: null });
            }
            if (path === '/v1/home/governance/eligibility/get') return governanceEligibilityResponse();
            if (path === '/v1/home/governance/get') {
                reads.push(path);
                return jsonResponse(homeGovernanceProjectionFixture({
                    viewer: { accountId: ACCOUNT_ID, homeRole: 'owner', status: 'active' },
                    capabilities: { ...NO_HOME_CAPABILITIES_V1, viewAdministration: true },
                    policy: homeGovernancePolicyProjectionFixture({ revision: governanceRevision }),
                    activeOwnerCount: 1,
                }));
            }
            if (path === `/v2/sessions/${sessionId}`) {
                return jsonResponse({ session: createPlainSessionCurrentProjectionRecordFixture({ id: sessionId, seq: 1 }) });
            }
            return Response.json({}, { status: 404 });
        });
        const input = { v: 1, scope: 'member', archived: 'active' } as const;
        const stopTeams = observeTeamsDirectory(scope, input);
        const stopHome = observeHomeGovernance(scope);
        const beforeCursor = runtime.changesCursor;
        const feedCursor = Number(beforeCursor) + 1;
        // The socket boundary commits the message and makes its exact Session change readable.
        sync.setMessageTransport({
            emitWithAck: async <T,>(event: string, payload: unknown) => {
                expect(event).toBe('message');
                expect(payload).toMatchObject({ sid: sessionId, localId: 'outbound-local-id' });
                changesResponse.mockResolvedValue({
                    changes: [{ cursor: feedCursor, changedAt: 1, kind: 'session', entityId: sessionId,
                        hint: { lastMessageSeq: 1, lastMessageId: 'outbound-message' } }],
                    nextCursor: feedCursor,
                });
                return { ok: true, id: 'outbound-message', seq: 1, localId: 'outbound-local-id', didWrite: true } as T;
            },
            send: () => { throw new Error('Expected acknowledged send'); },
        });
        try {
            await waitForHomeGovernance(() => {
                expect(getTeamsDirectorySnapshot(scope, teamDirectoryQueryKeyV1(input))?.status).toBe('ready');
                expect(getHomeGovernanceSnapshot(scope)?.status).toBe('ready');
            });
            expect(reads).toHaveLength(2);
            reads.length = 0;
            sessionReads = 0;
            await expect(sync.sendMessage(sessionId, 'hello', undefined, undefined, { localId: 'outbound-local-id' }))
                .resolves.toMatchObject({ persistence: 'transcript_committed', seq: 1 });
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            expect(sessionReads).toBeGreaterThan(0);
            expect(runtime.changesCursor).toBe(beforeCursor);
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(reads).toEqual([]);

            governanceRevision = 2;
            changesResponse.mockResolvedValue({
                changes: [
                    { cursor: feedCursor, changedAt: 1, kind: 'session', entityId: sessionId,
                        hint: { lastMessageSeq: 1, lastMessageId: 'outbound-message' } },
                    { cursor: feedCursor + 1, changedAt: 2, kind: 'account', entityId: HOME_GOVERNANCE_ACCOUNT_CHANGE_ENTITY_ID_V1 },
                ],
                nextCursor: feedCursor + 1,
            });
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            await waitForHomeGovernance(() => {
                expect(getHomeGovernanceSnapshot(scope)).toMatchObject({
                    status: 'ready',
                    data: { policy: { revision: 2 } },
                });
            });
            expect(reads).toEqual(['/v1/home/governance/get']);
            expect(runtime.changesCursor).toBe(beforeCursor);

            sessionAvailable = true;
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            expect(runtime.changesCursor).toBe(String(feedCursor + 1));
        } finally {
            sync.resetMessageTransport();
            stopTeams();
            stopHome();
        }
    });

    it('retries a blocked Saved Secret catalog row and keeps its recovery wake', async () => {
        let available = true;
        let catalogReads = 0;
        await restoreTestAccount({ physicalRequest: url => {
            if (new URL(url).pathname !== '/v1/account/saved-secrets/resources') return undefined;
            catalogReads++;
            return Promise.resolve(available
                ? jsonResponse({ resources: [] })
                : Response.json({ error: 'temporarily_unavailable' }, { status: 503 }));
        } });
        const runtime = syncRuntime as unknown as SyncAccountChangeCatchUpHarness;
        const { getActiveServerAccountScope } = await import('./domains/scope/activeServerAccountScope');
        const { observeSavedSecretCatalog } = await import('./engine/settings/savedSecretCatalogEngine');
        const { getSavedSecretCatalogSnapshot } = await import('./store/settings/savedSecretCatalogSnapshot');
        const { subscribeHomeAccountChange } = await import('./runtime/orchestration/homeAccountChange');
        const scope = getActiveServerAccountScope();
        if (!scope) throw new Error('Expected restored Account scope');
        const stopCatalog = observeSavedSecretCatalog(scope, { includeMaterial: false });
        let broadWakes = 0;
        const stopWakes = subscribeHomeAccountChange(event => {
            if (event.source === 'catch-up-pending' && event.entityIds === undefined) broadWakes++;
        }, { includeCatchUpPending: true });
        try {
            await waitForHomeGovernance(() => expect(getSavedSecretCatalogSnapshot(scope)?.status).toBe('ready'));
            const beforeCursor = runtime.changesCursor;
            const feedCursor = Number(beforeCursor) + 1;
            changesResponse.mockResolvedValue({ changes: [{ cursor: feedCursor, changedAt: 1,
                kind: 'savedSecretResource', entityId: 'updated-saved-secret', hint: null }], nextCursor: feedCursor });
            const beforeFailure = catalogReads;
            available = false;
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            expect(catalogReads).toBeGreaterThan(beforeFailure);
            expect(runtime.changesCursor).toBe(beforeCursor);
            expect(broadWakes).toBe(1);

            const beforeRetry = catalogReads;
            available = true;
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            expect(catalogReads).toBeGreaterThan(beforeRetry);
            expect(broadWakes).toBe(1);
            expect(getSavedSecretCatalogSnapshot(scope)?.status).toBe('ready');
            expect(runtime.changesCursor).toBe(String(feedCursor));
        } finally {
            stopWakes();
            stopCatalog();
        }
    });

    it('does not reread Teams, Home or the label census across ten held-cursor replays', async () => {
        let labelReads = 0;
        const credentials = { token: ACCOUNT_TOKEN, secret: encodeBase64(new Uint8Array(32).fill(74), 'base64url') };
        await restoreTestAccount({ credentials, accountMode: 'e2ee', physicalRequest: url => {
            if (new URL(url).pathname === '/v1/account/encryption/currentness') {
                return Promise.resolve(jsonResponse(createAccountEncryptionCurrentnessFixtureForCredentials(credentials)));
            }
            if (new URL(url).pathname !== '/v2/teams/label-envelopes') return undefined;
            labelReads++;
            return Promise.resolve(jsonResponse({ teams: [] }));
        } });
        const { getActiveServerAccountScope } = await import('./domains/scope/activeServerAccountScope');
        const { observeTeamsDirectory, resetTeamsDirectoryEngineForTests } = await import('./engine/teams/teamsDirectoryEngine');
        const { getTeamsDirectorySnapshot, resetTeamsSnapshotsForTests } = await import('./store/teams/teamsSnapshots');
        const { observeHomeGovernance, resetHomeGovernanceEngineForTests } = await import('./engine/home/governance/homeGovernanceEngine');
        const { getHomeGovernanceSnapshot, resetHomeGovernanceSnapshotsForTests } = await import('./store/home/governance/homeGovernanceSnapshots');
        const { NO_HOME_CAPABILITIES_V1 } = await import('@happier-dev/protocol/home/governance');
        const { teamDirectoryQueryKeyV1 } = await import('@happier-dev/protocol/teams');
        const { TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1, HOME_GOVERNANCE_ACCOUNT_CHANGE_ENTITY_ID_V1 } = await import('@happier-dev/protocol/changes');
        const scope = getActiveServerAccountScope();
        if (!scope) throw new Error('Expected restored Account scope');
        const reads: string[] = [];
        let sessionAvailable = false;
        domainHttp.mockImplementation(async ({ url }) => {
            const path = new URL(url).pathname;
            if (path === '/v1/teams/list') {
                reads.push(path);
                return jsonResponse({ items: [], nextCursor: null });
            }
            if (path === '/v1/home/governance/eligibility/get') return governanceEligibilityResponse();
            if (path === '/v1/home/governance/get') {
                reads.push(path);
                return jsonResponse(homeGovernanceProjectionFixture({
                    viewer: { accountId: ACCOUNT_ID, homeRole: 'owner', status: 'active' },
                    capabilities: { ...NO_HOME_CAPABILITIES_V1, viewAdministration: true },
                    policy: homeGovernancePolicyProjectionFixture({ revision: 3 }),
                    activeOwnerCount: 1,
                }));
            }
            if (path === '/v2/sessions/held-session') return sessionAvailable
                ? jsonResponse({ session: createPlainSessionCurrentProjectionRecordFixture({ id: 'held-session' }) })
                : Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
            return Response.json({}, { status: 404 });
        });
        const input = { v: 1, scope: 'member', archived: 'active' } as const;
        const stopTeams = observeTeamsDirectory(scope, input);
        const stopHome = observeHomeGovernance(scope);
        const runtime = syncRuntime as unknown as SyncAccountChangeCatchUpHarness & {
            teamLabelEnvelopeSync: { awaitQueue(): Promise<void> };
        };
        let teamCursor = 2;
        changesResponse.mockImplementation(async ({ url }) => {
            const after = Number(new URL(url).searchParams.get('after'));
            const changes = [
                { cursor: 1, changedAt: 1, kind: 'share', entityId: 'held-session' },
                { cursor: teamCursor, changedAt: teamCursor, kind: 'account', entityId: TEAMS_ACCOUNT_CHANGE_ENTITY_ID_V1 },
                { cursor: 3, changedAt: 3, kind: 'account', entityId: HOME_GOVERNANCE_ACCOUNT_CHANGE_ENTITY_ID_V1 },
            ].filter(change => change.cursor > after).sort((a, b) => a.cursor - b.cursor);
            return { changes, nextCursor: Math.max(after, teamCursor, 3) };
        });
        try {
            await waitForHomeGovernance(() => {
                expect(getTeamsDirectorySnapshot(scope, teamDirectoryQueryKeyV1(input))?.status).toBe('ready');
                expect(getHomeGovernanceSnapshot(scope)?.status).toBe('ready');
            });
            await waitForHomeGovernance(() => expect(labelReads).toBe(1));
            await runtime.teamLabelEnvelopeSync.awaitQueue();
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            await runtime.teamLabelEnvelopeSync.awaitQueue();
            expect(labelReads).toBe(2);
            // Let the first blocked-cursor recovery finish revalidating the mounted
            // snapshots before counting requests from further replays of that cursor.
            await waitForHomeGovernance(() => {
                expect(reads.length).toBeGreaterThanOrEqual(4);
                expect(getTeamsDirectorySnapshot(scope, teamDirectoryQueryKeyV1(input))).toMatchObject({ status: 'ready', stale: false });
                expect(getHomeGovernanceSnapshot(scope)).toMatchObject({ status: 'ready', stale: false });
            });
            const heldCursor = runtime.changesCursor;
            reads.length = 0;
            for (let wake = 0; wake < 10; wake++) await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            await new Promise<void>(resolve => setImmediate(resolve));
            expect(runtime.changesCursor).toBe(heldCursor);
            await runtime.teamLabelEnvelopeSync.awaitQueue();
            expect(reads).toEqual([]);
            expect(labelReads).toBe(2);

            // A newer change for the same family must still reach its mounted reader.
            teamCursor = 4;
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            await waitForHomeGovernance(() => expect(reads).toEqual(['/v1/teams/list']));
            expect(runtime.changesCursor).toBe(heldCursor);
            await runtime.teamLabelEnvelopeSync.awaitQueue();
            expect(labelReads).toBe(3);
            sessionAvailable = true;
            await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            expect(runtime.changesCursor).toBe('4');
        } finally {
            stopTeams(); stopHome();
            resetTeamsDirectoryEngineForTests(); resetTeamsSnapshotsForTests();
            resetHomeGovernanceEngineForTests(); resetHomeGovernanceSnapshotsForTests();
        }
    });

    it('revalidates mounted Home governance once for a missed policy change on focused reconnect', async () => {
        await restoreTestAccount({ connectedSocket: true });
        if (!syncRuntime) throw new Error('Expected restored Sync');
        const runtime = syncRuntime as unknown as SyncAccountChangeCatchUpHarness;
        const { getActiveServerAccountScope } = await import('./domains/scope/activeServerAccountScope');
        const { observeHomeGovernance, resetHomeGovernanceEngineForTests } = await import('./engine/home/governance/homeGovernanceEngine');
        const { getHomeGovernanceSnapshot, resetHomeGovernanceSnapshotsForTests } = await import('./store/home/governance/homeGovernanceSnapshots');
        const { NO_HOME_CAPABILITIES_V1 } = await import('@happier-dev/protocol/home/governance');
        const scope = getActiveServerAccountScope();
        if (!scope) throw new Error('Expected restored Account scope');
        const { apiSocket } = await import('./api/session/apiSocket');
        for (const [index, transport] of sockets.entries()) transport.id = `fixture-socket-${index}`;
        const socket = sockets.find(transport => transport.id === apiSocket.getSocketId());
        if (!socket?.connected) throw new Error('Expected the installed, connected Account transport');
        const { subscribeHomeAccountChange } = await import('./runtime/orchestration/homeAccountChange');
        const wakes: Array<{ serverId: string; source?: string }> = [];
        const unsubscribe = subscribeHomeAccountChange(event => wakes.push(event), { reconnect: 'refresh' });
        let revision = 1;
        let reads = 0;
        domainHttp.mockImplementation(async ({ url }) => {
            const path = new URL(url).pathname;
            if (path === '/v1/home/governance/eligibility/get') return governanceEligibilityResponse();
            if (path !== '/v1/home/governance/get') return Response.json({}, { status: 404 });
            reads++;
            return jsonResponse(homeGovernanceProjectionFixture({
                viewer: { accountId: ACCOUNT_ID, homeRole: 'owner', status: 'active' },
                capabilities: { ...NO_HOME_CAPABILITIES_V1, viewAdministration: true },
                policy: homeGovernancePolicyProjectionFixture({ revision }),
                activeOwnerCount: 1,
            }));
        });
        const release = observeHomeGovernance(scope);
        try {
            await waitForHomeGovernance(() => expect(getHomeGovernanceSnapshot(scope)?.data?.policy.revision).toBe(1));
            for (let wake = 0; wake < 10; wake++) await runtime.resumeViaChanges({ accountId: ACCOUNT_ID });
            expect(reads).toBe(1);
            expect(wakes.filter(event => event.source === 'connected')).toEqual([]);
            revision = 2;
            changesResponse.mockResolvedValueOnce({
                changes: [{ cursor: 1, kind: 'account', entityId: HOME_GOVERNANCE_ACCOUNT_CHANGE_ENTITY_ID_V1, changedAt: 1 }],
                nextCursor: 1,
            });
            socket.connected = false;
            for (const listener of socket.listeners('disconnect')) listener('transport close');
            socket.connected = true;
            for (const listener of socket.listeners('connect')) listener();
            await waitForHomeGovernance(() => expect(wakes.filter(event => event.source === 'connected')).toEqual([
                expect.objectContaining({ serverId: scope.serverId, source: 'connected', changesCatchUp: true }),
            ]));
            await waitForHomeGovernance(() => expect(getHomeGovernanceSnapshot(scope)?.data?.policy.revision).toBe(2));
            expect(reads).toBe(2);
        } finally {
            unsubscribe();
            release();
            resetHomeGovernanceEngineForTests();
            resetHomeGovernanceSnapshotsForTests();
        }
    });
});
