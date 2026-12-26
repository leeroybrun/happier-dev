import 'fake-indexeddb/auto';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountSettingsSchema } from '@happier-dev/protocol/account/settings/accountSettings';
import { AutomationRunCauseSchema } from '@happier-dev/protocol/automations/automationRunCause';
import { openRetainedArmedWorkflowV1, projectArmedWorkflowRunMaterialV1, sealKeptWorkflowStartV1, useArmedWorkflowRunClaimV1 } from '@happier-dev/protocol/automations/automationArmedWorkflowMaterialV1';
import { sealOwnResourceDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { ENCRYPTED_DATA_KEY_OTHER_TAG, readEncryptedDataKeyEnvelopeV1Base64Tag } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createXWingDraft11Recipient, loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';
import { MACHINE_ACCESS_CLASS_HTTP_HEADER_V1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { V2SessionRecordSchema } from '@happier-dev/protocol/sessions/control/contract';
import { projectVerifiedOtherResourceRecipientV1, prepareVerifiedOtherResourceRecipientEnvelopeV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { WORKFLOW_RUN_STORAGE_HTTP_PATH } from '@happier-dev/protocol/workflows/workflowRunStorageV1';
import { sealWorkflowStepSessionBirthV1 } from '@happier-dev/protocol/workflows/workflowStepSessionV1';
import { addSealingAccountHomeForTests, captureFixtureServerCredentialScope } from '@/dev/testkit/harness/accountResourceRecipient';
import { createAccountTokenForTests, createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { createCompactSessionListRowFixture, createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createPlainSessionByIdResponseFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createWorkflowRunSummaryFixture } from '@/dev/testkit/fixtures/workflowRunFixtures';
import { configureConnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createDeferred } from '@/dev/testkit/hooks/createDeferred';
import { renderHook } from '@/dev/testkit/hooks/renderHook';
import { useSessionSearchContentDemand } from '@/components/appShell/search/useSessionSearchInventory';
import { resolveSessionBlockedSurfaceState } from '@/components/sessions/shell/sessionBlockedSurfaceState';
import { createEmptyAccountBootstrapHttpResponse } from '@/dev/testkit/fixtures/accountBootstrapHttpBoundary';
import { decodeBase64, encodeBase64 } from '@/encryption/base64';
import { readSessionContentAvailability } from '@/sync/domains/session/encryptedContentAvailability';
import { isSessionListRowVisible } from '@/sync/domains/session/sessionSurfaceVisibility';
import type { Session } from '@/sync/domains/state/storageTypes';
import { AES256Encryption } from '@/sync/encryption/encryptor';

vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());
vi.mock('react-native-unistyles', async () => (await import('@/dev/testkit/mocks/unistyles')).createUnistylesMock());
vi.mock('expo-router', async () => (await import('@/dev/testkit/mocks/router')).createExpoRouterMock().module);
vi.mock('socket.io-client', async importOriginal =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));

const homes = createHomeGovernanceHarness();
const boundary = { ...homes, request: createSessionReadBatchFetchBoundary(homes.request) };
beforeEach(() => installHomeGovernanceBoundaries(boundary));
afterEach(() => homes.reset());

const bytes = (length: number) => new Uint8Array(randomBytes(length));
const ownerMetadata = { v: 1 as const, workspace: { path: '/work/site', machineId: 'friend-computer' } };
const RUN = 'run-1';
const STEP = 'step-session';

/** A guest's Home that holds one encrypted Run and the step Session a friend's computer started for it. */
async function guestHome(name: string, forge: Readonly<{
    /** Whose Session the friend's key and owner facts were made for. */
    bornAs?: string;
    keptStart?: 'schedule' | 'manual';
    hostedStart?: boolean;
    wrongScheduledMachine?: boolean;
    /** A Home that made up the Session's key, keeping the genuine owner facts. */
    homeChoosesSessionKey?: boolean;
    /** A Home that made up the whole Run and addressed its key to the guest. */
    homeChoosesRunKey?: boolean;
    runGone?: boolean;
    beforeRunKeyRead?: () => Promise<void>;
    /** The Home can't answer, or refuses to. */
    runReadStatus?: 403 | 500;
    /** A key that isn't sealed for the guest. */
    keyForSomebodyElse?: boolean;
    /** Owner facts that name one of the guest's own computers. */
    ownComputer?: 'full' | 'legacy' | 'scoped' | 'run_only';
}> = {}) {
    const accountId = 'guest';
    const secret = bytes(32);
    const credentials = { token: createAccountTokenForTests(accountId, { currentAccount: true }), secret: encodeBase64(secret, 'base64url') };
    const serverUrl = `https://${name}.test`;
    const { serverId, currentness } = await addSealingAccountHomeForTests(homes, { name, serverIdentityId: `srv_step_${name}`,
        serverUrl, accountId, credentials, active: false });
    const { scope } = await captureFixtureServerCredentialScope(serverId);
    const recipient = projectVerifiedOtherResourceRecipientV1(currentness.signedXWingRecipient!.binding);
    const kem = await loadXWingDraft11();
    const { homeId } = currentness.signedXWingRecipient!.binding;
    const automationId = '44444444-4444-4444-8444-444444444444';
    const triggerId = '55555555-5555-4555-8555-555555555555';
    const machineId = ownerMetadata.workspace.machineId;
    const cause = AutomationRunCauseSchema.parse(forge.keptStart === 'manual' ? { kind: 'manual', invokedAt: 1000 }
        : { kind: 'trigger', triggerKind: 'schedule', triggerId, triggerRevision: 1, occurredAt: 1000,
            occurrenceKey: encodeBase64(new Uint8Array(32).fill(9), 'base64url'), evidence: { scheduledFor: 1000 } });
    const birthForRun = (runDataKey: Uint8Array) => sealWorkflowStepSessionBirthV1({
        runDataKey, sessionId: forge.bornAs ?? STEP, recipient,
        ownerMetadata: { ...ownerMetadata, workspace: { ...ownerMetadata.workspace,
            machineId: forge.ownComputer ? 'own-computer' : forge.wrongScheduledMachine ? 'second-friend-computer' : machineId,
        } },
        kem, randomBytes: bytes,
    });
    const addressed = (dataKey: Uint8Array, purpose: 'session' | 'workflow-run') =>
        prepareVerifiedOtherResourceRecipientEnvelopeV1({ recipient, dataKey, purpose, kem, randomBytes: bytes }).encryptedDataKey;
    const { birth, runEnvelope } = await (async () => {
        const contentRoot = deriveAccountContentRootV2(secret);
        const accountCurrentness = { mode: 'e2ee' as const, version: currentness.version, contentKeyFingerprint: currentness.contentKeyFingerprint };
        const armingGrantId = '70111ae5-2285-4afe-b100-1521de365aae';
        const settings = AccountSettingsSchema.parse({});
        const content = { inlineDefinition: { version: 1 as const, inputs: [], defaults: {}, blocks: [{ id: 'step', kind: 'step' as const,
                input: [], document: { text: 'Check the site', references: [], attachments: [] }, result: { kind: 'text' as const } }] },
            workspace: { directory: '/work/site' }, executionTarget: { kind: 'session' as const } };
        const runKeyCensus = { ownerAccountId: accountId, ownerAccountCurrentness: accountCurrentness, ownerWriteRecipient: {
            kind: 'other' as const, publicKey: encodeBase64(recipient.publicKey, 'base64'), bindingFingerprint: recipient.bindingFingerprint,
        } };
        if (forge.hostedStart && !forge.homeChoosesRunKey) {
            const presetId = 'preset-1';
            const material = projectArmedWorkflowRunMaterialV1({ accountId, armingGrantId, contentRoot, settings, runKeyCensus,
                preset: { homeId, id: presetId, revision: 1, setupRevision: 1 },
                definition: { automationId, templateVersion: 1, presetTarget: { homeId, presetId }, content } });
            if (!material) throw new Error('The saved hosted schedule did not project its Run material');
            const created = await useArmedWorkflowRunClaimV1({ material, runId: RUN, accountCurrentness, randomBytes: bytes,
                use: async claim => ({ birth: birthForRun(claim.runDataKey), runEnvelope: claim.recipientKeyEnvelopes[0]!.encryptedDataKey }),
            });
            if (!created) throw new Error('The saved hosted schedule did not start its Run');
            return created;
        }
        if (!forge.keptStart) {
            const runDataKey = bytes(32);
            const runEnvelope = forge.homeChoosesRunKey ? addressed(runDataKey, 'workflow-run')
                : encodeBase64(sealOwnResourceDataKeyEnvelopeV1({ purpose: 'workflow-run', dataKey: runDataKey,
                    contentRoot, randomBytes: bytes }), 'base64');
            return { birth: birthForRun(runDataKey), runEnvelope };
        }
        const holder = { homeId, accountId, automationId, triggerId, machineId, installationId: 'installation' };
        const installationXWingSeed = bytes(32);
        const sealedStart = await sealKeptWorkflowStartV1({ randomBytes: bytes, contentRoot, armingGrantId, settings,
            computer: { ...holder, installationXWingPublicKey: encodeBase64((await createXWingDraft11Recipient(installationXWingSeed)).publicKey, 'base64url') },
            start: { automationId, triggerId, templateVersion: 1, content, workflowCopy: { children: {} } }, runKeyCensus,
        });
        const material = await openRetainedArmedWorkflowV1({ sealedStart, installationXWingSeed, holder });
        if (!material) throw new Error('The saved schedule did not open on its computer');
        if (forge.homeChoosesRunKey) {
            const runDataKey = bytes(32);
            return { birth: birthForRun(runDataKey), runEnvelope: addressed(runDataKey, 'workflow-run') };
        }
        const created = await useArmedWorkflowRunClaimV1({ material, runId: RUN, accountCurrentness, randomBytes: bytes,
            use: async claim => ({ birth: birthForRun(claim.runDataKey), runEnvelope: claim.recipientKeyEnvelopes[0]!.encryptedDataKey }),
        });
        if (!created) throw new Error('The saved schedule did not start its Run');
        return created;
    })();
    const sessionKey = forge.homeChoosesSessionKey ? bytes(32) : decodeBase64(birth.sessionDataKey, 'base64');
    const [metadata] = await new AES256Encryption(sessionKey).encrypt([{ v: 1, summary: { text: 'Check the site', updatedAt: 1 } }]);
    const row = {
        ...createPlainSessionByIdResponseFixture(createSessionFixture({ id: STEP, seq: 0, active: true })).session,
        encryptionMode: 'e2ee' as const,
        metadataLayoutVersion: 1, metadata: encodeBase64(metadata!, 'base64'), metadataVersion: 2, agentState: null, agentStateVersion: 0,
        ownerMetadata: birth.ownerMetadata as unknown, share: null, origin: { kind: 'run_step', runId: RUN },
        dataEncryptionKey: forge.homeChoosesSessionKey ? addressed(sessionKey, 'session') : birth.dataEncryptionKey };
    const ownMachine = createPlainMachineRowFixture({ id: 'own-computer', accountId });
    homes.answer(serverId, '/v1/machines', { body: [ownMachine] });
    homes.answer(serverId, 'POST /v1/machines/read-batch', { select: (input, request) => {
        const { machineIds } = input as { machineIds: string[] };
        const publishesClass = new Headers(request.init?.headers).get(MACHINE_ACCESS_CLASS_HTTP_HEADER_V1) === '1';
        const start = forge.ownComputer;
        const machine = !publishesClass || start === 'legacy' ? ownMachine : start === 'scoped' || start === 'run_only'
            ? { ...ownMachine, accessClass: 'restricted', access: { ...ownMachine.access, sessionStart: start } }
            : { ...ownMachine, accessClass: 'full' };
        return { body: { results: machineIds.map(machineId => machineId === ownMachine.id
            ? { machineId, status: 'found', machine } : { machineId, status: 'not_found' }) } };
    } });
    homes.answer(serverId, `GET /v2/sessions/${STEP}`, { select: () => ({ body: { session: row } }) });
    homes.answer(serverId, `GET /v1/sessions/${STEP}/turns`, { status: 404, body: { error: 'not_found' } });
    if (forge.keyForSomebodyElse) {
        const somebody = projectVerifiedOtherResourceRecipientV1((await addSealingAccountHomeForTests(homes, { name: `${name}-other`,
            serverIdentityId: `srv_step_${name}_other`, serverUrl: `https://${name}-other.test`, accountId: 'somebody',
            credentials: { token: createAccountTokenForTests('somebody', { currentAccount: true }), secret: encodeBase64(bytes(32), 'base64url') },
            active: false })).currentness.signedXWingRecipient!.binding);
        row.dataEncryptionKey = prepareVerifiedOtherResourceRecipientEnvelopeV1({ recipient: somebody, dataKey: sessionKey, purpose: 'session',
            kem, randomBytes: bytes }).encryptedDataKey;
    }
    homes.answer(serverId, `POST ${WORKFLOW_RUN_STORAGE_HTTP_PATH}`, { select: async input => {
        if (forge.runReadStatus) return { status: forge.runReadStatus, body: { error: forge.runReadStatus === 403 ? 'run_access_denied' : 'storage_unavailable' } };
        const { operation } = input as { operation: string };
        if (operation === 'get') {
            return forge.runGone ? { status: 404, body: { error: 'run_not_found' } }
            : { body: { run: createWorkflowRunSummaryFixture({ id: RUN, ownerAccountId: accountId, machineId,
                origin: { kind: 'automation', automationId, ...(forge.keptStart || forge.hostedStart ? { cause } : {}) },
            }) } };
        }
        // Like the real Home: a missing Run gets the census of one that is about to start, without a key.
        await forge.beforeRunKeyRead?.();
        const envelope = forge.runGone ? null : runEnvelope;
        return { body: { runId: RUN, visibleTeamId: null, ownerAccountId: accountId, encryptionMode: 'e2ee', access: 'owner',
            dataEncryptionKey: envelope, callerDataEncryptionKey: envelope, recipients: [],
            ownerAccountCurrentness: { mode: 'e2ee', version: currentness.version, contentKeyFingerprint: currentness.contentKeyFingerprint } } };
    } });
    homes.answer(serverId, `PATCH /v2/sessions/${STEP}`, { select: input => {
        const patch = input as { ownerMetadata: unknown; expectedOwnerMetadata: unknown; sharedMetadata: { ciphertext: string } };
        expect(patch.expectedOwnerMetadata).toEqual(row.ownerMetadata);
        expect(patch.sharedMetadata.ciphertext).toBe(row.metadata);
        row.ownerMetadata = patch.ownerMetadata;
        row.metadataVersion += 1;
        return { body: { success: true, metadataLayoutVersion: 1, sharedMetadata: { version: row.metadataVersion },
            agentState: { version: row.agentStateVersion } } };
    } });
    const sessions = new Map<string, Session>();
    const shown: Array<Session['encryptedContentAvailability']> = [];
    const open = async () => {
        const { fetchSessionByIdWithServerScope } = await import('@/sync/runtime/orchestration/serverScopedRpc/fetchSessionByIdWithServerScope');
        const result = await fetchSessionByIdWithServerScope({ sessionId: STEP, serverId, activeCredentials: { token: 'another-home', secret: '' },
            sessionDataKeys: new Map(), activeRequest: async () => { throw new Error('wrong Home'); },
            applySessions: applied => { for (const session of applied) { sessions.set(session.id, session as Session); shown.push(session.encryptedContentAvailability); } },
            getExistingSession: id => sessions.get(id), log: { log: () => {} } });
        expect(result.errorCode).toBeUndefined();
        return sessions.get(STEP)!;
    };
    const factsForPlain = async () => {
        const { readStepSessionOwnerFactsForPlain } = await import('./claimWorkflowStepSession');
        const { runWithSessionEnvelopeAuthority } = await import('./sessionDataKeyEnvelopeTransport');
        return await runWithSessionEnvelopeAuthority({ scope }, async ({ authority, guard }) =>
            await readStepSessionOwnerFactsForPlain({ scope: authority.scope, credentials: authority.context.credentials!, encryption: authority.context.encryption!,
                request: authority.request, check: guard.check, signal: guard.signal, sessionId: STEP, row }));
    };
    return { open, factsForPlain, row, shown, original: { ...row }, serverId, serverUrl, homeId, credentials,
        writes: () => homes.requests.filter(request => request.method === 'PATCH'
            && new URL(request.path, serverUrl).pathname === `/v2/sessions/${STEP}`).length };
}

describe('a step Session another person’s computer started', () => {
    it.each([false, true])('lets the first route settle a list shell (Run missing: %s)', async runGone => {
        const runReadStarted = createDeferred<void>();
        const releaseRunRead = createDeferred<void>();
        let runReads = 0;
        const fixture = await guestHome(`list-before-open-${runGone}`, { hostedStart: true, runGone,
            beforeRunKeyRead: async () => { runReads += 1; runReadStarted.resolve(); await releaseRunRead.promise; } });
        fixture.row.active = false;
        const routeRequests: string[] = [];
        const connection = await restoreServerAccountForTest({
            serverUrl: fixture.serverUrl, serverIdentityId: fixture.homeId, credentials: fixture.credentials,
            configureSocket: configureConnectedServerSocketBoundary,
            request: async (url, init) => {
                const path = new URL(String(url)).pathname;
                if (path === '/v2/sessions/read-batch' || path === `/v2/sessions/${STEP}` || path.startsWith(`/v2/sessions/${STEP}/`)) {
                    routeRequests.push(`${init?.method ?? 'GET'} ${path}`);
                }
                if (path === '/v2/sessions' || path === '/v2/sessions/active') {
                    return Response.json({ sessions: path === '/v2/sessions' ? [fixture.row] : [], nextCursor: null, hasNext: false });
                }
                const response = await boundary.request(url, init);
                return response?.status === 404 ? createEmptyAccountBootstrapHttpResponse(path, init) ?? response : response;
            },
        });
        try {
            const { sync } = await import('@/sync/sync');
            const { storage } = await import('@/sync/domains/state/storage');
            const { fetchAndApplySessions } = await import('@/sync/engine/sessions/sessionSnapshot');
            const { runWithServerRequestAuthorityForServerAccountScope } = await import('@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope');
            const { serverId } = connection;
            const readSession = () => storage.getState().sessions[STEP];
            const refreshList = () => runWithServerRequestAuthorityForServerAccountScope({
                serverId, activeRequest: async () => { throw new Error('Expected the scoped Home'); },
            }, async authority => fetchAndApplySessions({
                serverId, credentials: fixture.credentials, encryption: authority.context.encryption,
                sessionDataKeys: new Map(), requiredHydrationSessionIds: [STEP], awaitSessionListHydration: true,
                request: async (path, init) => new URL(path, fixture.serverUrl).pathname === '/v2/sessions'
                    ? Response.json({ sessions: [createCompactSessionListRowFixture(V2SessionRecordSchema.parse(fixture.row))],
                        nextCursor: null, hasNext: false })
                    : authority.request(path, init),
                getExistingSession: id => storage.getState().sessions[id],
                getCurrentSessionListRenderable: id => storage.getState().sessionListRowsByServerId[serverId]?.[id],
                applySessionListRenderables: rows => storage.getState().applyServerScopedSessionListRows(serverId, rows,
                    { source: 'ordinary', mode: 'replace' }),
                applySessionListRenderablePatches: patches => storage.getState().applyServerScopedSessionListRowPatches(serverId, patches),
                applySessions: rows => storage.getState().applySessions(rows),
                log: { log: () => {} },
            }));
            await sync.refreshSessions({ awaitSessionListHydration: true });
            await refreshList();
            expect(readSession()).toMatchObject({ origin: fixture.row.origin, metadata: null });
            expect(runReads).toBe(0);
            expect(fixture.writes()).toBe(0);

            const rows = storage.getState().sessionListRowsByServerId;
            const listRow = rows[serverId]?.[STEP];
            if (!listRow) throw new Error('Expected the step Session row after reading the list');
            routeRequests.length = 0;
            const search = await renderHook(() => useSessionSearchContentDemand({
                rows, serverIds: [serverId], discover: true, sourceSessionId: null, displayed: [],
            }));
            try {
                expect({
                    availability: readSessionContentAvailability(listRow),
                    demandedBySearch: isSessionListRowVisible(STEP, serverId),
                    requests: routeRequests,
                }).toEqual({ availability: 'encrypted_content_unavailable', demandedBySearch: false, requests: [] });
            } finally {
                await search.unmount();
            }

            const open = () => sync.ensureSessionVisibleForMessageRoute(STEP, { serverId, hydrateMessages: false });
            routeRequests.length = 0;
            const opening = open();
            try {
                expect(await Promise.race([
                    runReadStarted.promise.then(() => 'claim started'),
                    opening.then(result => ({ result, routeRequests })),
                ])).toBe('claim started');
                expect(resolveSessionBlockedSurfaceState({ authSurfaceState: null, sessionPresent: true,
                    routeHydrationState: { kind: 'loading', sessionId: STEP, serverId, reason: 'cold' },
                    contentAvailability: readSessionContentAvailability(readSession()),
                })).toBeNull();
            } finally {
                releaseRunRead.resolve();
                await opening;
            }
            expect(await opening).toMatchObject({ kind: 'available' });
            if (runGone) {
                expect(readSessionContentAvailability(readSession())).toBe('encrypted_content_unavailable');
                expect(fixture.writes()).toBe(0);
                await refreshList();
                routeRequests.length = 0;
                await open();
                expect(readSessionContentAvailability(readSession())).toBe('encrypted_content_unavailable');
                expect(routeRequests).toEqual([]);
            } else {
                expect(readSession()).toMatchObject({ encryptedContentAvailability: 'ready',
                    ownerMetadataView: { path: '/work/site' }, metadata: { summary: { text: 'Check the site' } } });
                expect(fixture.writes()).toBe(1);
            }
            expect(runReads).toBe(1);
        } finally {
            releaseRunRead.resolve();
            await connection.dispose();
        }
    });

    it('opens in the guest’s App, with a key that still counts as made by somebody else', async () => {
        const { open, row, original, writes, shown } = await guestHome('genuine');
        const session = await open();
        // While the App still takes it over, the page must not say that it can't be opened.
        expect(shown).toEqual(['ready']);
        expect(session.ownerMetadataView).toMatchObject({ path: '/work/site', machineId: 'friend-computer' });
        expect(session.metadata?.summary?.text).toBe('Check the site');
        expect(row.dataEncryptionKey).toBe(original.dataEncryptionKey);
        expect(readEncryptedDataKeyEnvelopeV1Base64Tag(row.dataEncryptionKey)).toBe(ENCRYPTED_DATA_KEY_OTHER_TAG);
        const taken = writes();
        expect(taken).toBe(1);
        expect((await open()).ownerMetadataView).toMatchObject({ path: '/work/site' });
        expect(writes()).toBe(taken);
    });

    it('opens the step Session of a hosted scheduled Run', async () => {
        const { open, row, original, writes, shown } = await guestHome('hosted-start', { hostedStart: true });
        expect(await open()).toMatchObject({ ownerMetadataView: { path: '/work/site', machineId: 'friend-computer' } });
        expect(shown).toEqual(['ready']);
        expect(writes()).toBe(1);
        expect(row.dataEncryptionKey).toBe(original.dataEncryptionKey);
    });

    it.each(['schedule', 'manual'] as const)('opens and reopens the guest’s step Session from a %s Run', async keptStart => {
        const { open, row, original, writes, shown, factsForPlain } = await guestHome(keptStart, { keptStart });
        expect(await factsForPlain()).toEqual(ownerMetadata);
        const opened = { metadata: { summary: { text: 'Check the site' } },
            ownerMetadataView: { path: '/work/site', machineId: 'friend-computer' } };
        expect(await open()).toMatchObject(opened);
        expect(writes()).toBe(1);
        expect(await open()).toMatchObject(opened);
        expect(writes()).toBe(1);
        expect(shown).toEqual(['ready', 'ready']);
        expect(row.dataEncryptionKey).toBe(original.dataEncryptionKey);
        expect(readEncryptedDataKeyEnvelopeV1Base64Tag(row.dataEncryptionKey)).toBe(ENCRYPTED_DATA_KEY_OTHER_TAG);
    });

    it.each([
        ['another step’s key and owner facts', { bornAs: 'step-other' }],
        ['a key the Home chose', { homeChoosesSessionKey: true }],
        ['a Run whose key the Home chose', { homeChoosesRunKey: true }],
        ['a scheduled Run with a mismatched key', { keptStart: 'schedule' as const, homeChoosesRunKey: true }],
        ['a hosted Run with a mismatched key', { hostedStart: true, homeChoosesRunKey: true }],
        ['a hosted Run naming the owner’s Full computer', { hostedStart: true, ownComputer: 'full' as const }],
        ['a scheduled Session naming a different computer', { keptStart: 'schedule' as const, wrongScheduledMachine: true }],
        ['a Run that can no longer be read', { runGone: true }],
        ['owner facts that name the guest’s own Full computer', { ownComputer: 'full' as const }],
        ['owner facts that name the guest’s own computer without a class projection', { ownComputer: 'legacy' as const }],
    ])('stays locked with %s', async (_name, forge) => {
        const { open, row, original, writes, shown } = await guestHome('locked', forge);
        const session = await open();
        expect(shown).toEqual(['encrypted_content_unavailable']);
        expect(session).toMatchObject({ metadata: null, encryptedContentAvailability: 'encrypted_content_unavailable' });
        expect(session.ownerMetadataView ?? null).toBeNull();
        expect(row).toEqual(original);
        expect(readEncryptedDataKeyEnvelopeV1Base64Tag(row.dataEncryptionKey)).toBe(ENCRYPTED_DATA_KEY_OTHER_TAG);
        expect(writes()).toBe(0);
    });

    it.each(['run_only', 'scoped'] as const)('opens and reopens on the Run owner’s own Restricted computer (%s)', async ownComputer => {
        const { open, row, original, writes, shown } = await guestHome(`own-${ownComputer.replace('_', '-')}`, { ownComputer });
        const session = await open();
        expect(shown).toEqual(['ready']);
        expect(session.ownerMetadataView).toMatchObject({ machineId: 'own-computer', path: '/work/site' });
        expect(session.metadata?.summary?.text).toBe('Check the site');
        expect(row.dataEncryptionKey).toBe(original.dataEncryptionKey);
        expect(writes()).toBe(1);
        expect((await open()).ownerMetadataView).toMatchObject({ machineId: 'own-computer', path: '/work/site' });
        expect(writes()).toBe(1);
    });

    it.each([
        ['keeps the facts its Run vouches for', {}, { v: 1, workspace: ownerMetadata.workspace }],
        ['goes on without folder and computer when its Run is gone', { runGone: true }, { v: 1 }],
        ['stops when its Run is gone and its key doesn’t open', { runGone: true, keyForSomebodyElse: true }, null],
        ['stops when its Run is there and doesn’t vouch for it', { bornAs: 'step-other' }, null],
        ['stops when the read of its Run failed', { runReadStatus: 500 }, 'failed'],
        ['stops when the read of its Run is refused', { runReadStatus: 403 }, 'failed'],
    ] as const)('turning encryption off %s', async (_name, forge, expected) => {
        const { factsForPlain } = await guestHome('plain', forge);
        if (expected === 'failed') await expect(factsForPlain()).rejects.toMatchObject({ name: 'AutomationApiError' });
        else if (expected === null) expect(await factsForPlain()).toBeNull();
        else expect(await factsForPlain()).toMatchObject(expected);
        if (expected && expected !== 'failed' && !('workspace' in expected)) expect(await factsForPlain()).toEqual(expected);
    });
});
