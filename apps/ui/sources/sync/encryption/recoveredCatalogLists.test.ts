import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { APPROVAL_PROFILE_ARTIFACT_KIND_V1, buildApprovalProfileArtifactHeaderV1 } from '@happier-dev/protocol/actions/approvalProfileArtifactV1';
import { ARTIFACT_LIST_PAGE_MAX_ITEMS_V1 } from '@happier-dev/protocol/artifacts/artifactListSelectionV1';
import { deriveArtifactStoredKindV1, PROMPT_DOC_ARTIFACT_KIND_V2 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { workflowDefinitionArtifactSharingAdapterV1 } from '@happier-dev/protocol/artifacts/artifactSharingV1';
import { ACCOUNT_RECOVERY_HISTORY_PATH_V1 } from '@happier-dev/protocol/auth/accountRecoveryRotation';

import { TokenStorage } from '@/auth/storage/tokenStorage';
import { installWebLockManagerMock } from '@/auth/storage/tokenStorage.web.testHelpers';
import { createAccountTokenForTests } from '@/dev/testkit/fixtures/accountToken';
import { createLegacyAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createRotatedRecoveryAccountFixture } from '@/dev/testkit/fixtures/rotatedRecoveryAccount';
import { createArtifactStoreBoundary, projectArtifactStoredKind } from '@/dev/testkit/harness/artifactStoreBoundary';
import { encodeBase64 } from '@/encryption/base64';
import { invalidateAccountEncryptionModeCache } from '@/sync/api/account/apiAccountEncryptionMode';
import type { Artifact, DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import { adoptHomeProfile } from '@/sync/domains/server/serverProfiles';
import { fetchAndApplyArtifactsList } from '@/sync/engine/artifacts/syncArtifacts';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { resetRuntimeFetch, setRuntimeFetch } from '@/utils/system/runtimeFetch';
import { ArtifactEncryption } from './artifactEncryption';
import { Encryption } from './encryption';
import { resolveScopedAccountEncryption } from './scopedAccountEncryption';

vi.mock('react-native', async () => (await import('@/dev/testkit/mocks/reactNative')).createReactNativeWebMock());

const { initializeRealAppRuntimeForTests } = await import('@/dev/testkit/harness/realAppRuntimeHarness');
await initializeRealAppRuntimeForTests();
const { readApprovalProfileCatalog } = await import('@/sync/engine/settings/approvalProfileCatalog');

afterEach(() => {
    resetRuntimeFetch();
    invalidateAccountEncryptionModeCache();
});

const accountId = 'catalog-reader';
const homeId = 'srv_01jbr9mpvxt8a3h4nq6y7k5w2z';
const workflowKind = workflowDefinitionArtifactSharingAdapterV1.kind;
const profile = { kind: APPROVAL_PROFILE_ARTIFACT_KIND_V1,
    profile: { name: 'Earlier approvals', actions: {}, unlistedDefault: 'off' as const } };

async function withCatalog(name: string, rotated: boolean, read: (fixture: Awaited<ReturnType<typeof catalogFixture>>) => Promise<void>) {
    const locks = installWebLockManagerMock();
    try {
        const fixture = await catalogFixture(name, rotated);
        try { await read(fixture); } finally { await fixture.dispose(); }
    } finally { locks.restore(); }
}

async function catalogFixture(name: string, rotated: boolean) {
    const url = `https://catalog-${name}.example.test`;
    const previousSecret = new Uint8Array(32).fill(54);
    const currentSecret = rotated ? new Uint8Array(32).fill(55) : previousSecret;
    const recovery = rotated ? await createRotatedRecoveryAccountFixture({ homeId, accountId, previousSecret, currentSecret }) : null;
    const credentials = { token: createAccountTokenForTests(accountId, { currentAccount: true }),
        secret: encodeBase64(currentSecret, 'base64url'),
        ...(recovery ? { recoveryLocator: recovery.recoveryLocator, legacyContentKey: recovery.legacyContentKey } : {}) };
    const previous = await Encryption.create(previousSecret);
    const foreign = await Encryption.create(new Uint8Array(32).fill(56));
    const build = async (id: string, seq: number, header: Readonly<Record<string, unknown>>, body: string,
        writer = previous): Promise<Artifact> => {
        const dataKey = new Uint8Array(32).fill(seq);
        const artifact = new ArtifactEncryption(dataKey);
        return {
            id, ownerAccountId: accountId, access: 'owner', publicAudience: 'none', encryptionMode: 'e2ee',
            ...projectArtifactStoredKind(deriveArtifactStoredKindV1(header)),
            dataEncryptionKey: encodeBase64(await writer.encryptEncryptionKey(dataKey, { suite: 'legacy', purpose: 'artifact' })),
            header: await artifact.encryptHeader(header),
            body: await artifact.encryptBody({ body }),
            headerVersion: 1, bodyVersion: 1, seq, createdAt: seq, updatedAt: seq,
        };
    };
    const rows = await Promise.all([
        build('older-workflow', 5, { kind: workflowKind, title: 'Earlier workflow' }, ''),
        build('older-document-a', 4, { kind: PROMPT_DOC_ARTIFACT_KIND_V2, title: 'Earlier notes A' }, ''),
        build('unavailable-document', 3, { kind: PROMPT_DOC_ARTIFACT_KIND_V2, title: 'Unavailable notes' }, '', foreign),
        build('older-document-b', 2, { kind: PROMPT_DOC_ARTIFACT_KIND_V2, title: 'Earlier notes B' }, ''),
        build('older-profile', 1, buildApprovalProfileArtifactHeaderV1(profile), JSON.stringify(profile)),
    ]);
    if (name === 'rotated' || name === 'unchanged') {
        // Fill the Home's first physical page so the consumer must open a second page.
        const firstDocument = rows.find(row => row.id === 'older-document-a')!;
        for (let index = 0; index < ARTIFACT_LIST_PAGE_MAX_ITEMS_V1 - 2; index++) {
            rows.push({ ...firstDocument, id: `document-${index}` });
        }
    }
    const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => accountId, encryptionMode: 'e2ee' });
    for (const row of rows) artifacts.replaceStoredRow(row);
    const requests: string[] = [];
    const currentness = recovery?.currentness ?? createLegacyAccountEncryptionCurrentnessFixture({ secret: previousSecret });
    const request = async (path: string, init?: RequestInit): Promise<Response> => {
        const requestUrl = new URL(path, url);
        requests.push(requestUrl.pathname);
        if (requestUrl.pathname === '/v1/account/encryption/currentness') return Response.json(currentness);
        if (requestUrl.pathname === ACCOUNT_RECOVERY_HISTORY_PATH_V1 && recovery) {
            const historyRead = requests.filter(path => path === ACCOUNT_RECOVERY_HISTORY_PATH_V1).length;
            if (name === 'outage' && historyRead === 1) return new Response(null, { status: 503 });
            if (name === 'outage' && historyRead === 2) throw new TypeError('Network request failed');
            return Response.json(recovery.historyResponse);
        }
        return await artifacts.handle(requestUrl.href, init) ?? new Response(null, { status: 404 });
    };
    setRuntimeFetch((input, init) => request(String(input), init));
    const home = await adoptHomeProfile({ source: 'manual', descriptor: { v: 1, revision: 1, homeServerIdentityId: homeId,
        canonicalServerUrl: url, endpoints: [{ kind: 'https', url }] } });
    const stored = await TokenStorage.setCredentialsForServerUrlWithRollback(url, { serverId: home.id }, credentials);
    if (!stored) throw new Error('Could not establish the catalog sign-in');
    return { request, requests, credentials, home, url, dispose: () => stored.rollback() };
}

it('lists an earlier Workflow title on first open with the replacement key', async () => {
    await withCatalog('workflow', true, async ({ home, requests }) => {
        const account = await captureLazyActionAccountContext(home.id);
        try {
            const result = await account.workflowArtifacts.list({ kind: workflowKind });
            expect(result.items.map(item => item.header.title)).toEqual(['Earlier workflow']);
            expect(requests.filter(path => path === ACCOUNT_RECOVERY_HISTORY_PATH_V1)).toHaveLength(1);
        } finally { account.dispose(); }
    });
});

it.each([{ name: 'rotated', rotated: true, reads: 1 }, { name: 'unchanged', rotated: false, reads: 0 }])(
    'lists earlier Document titles on multiple pages with $reads history requests after $name sign-in',
    async ({ name, rotated, reads }) => {
        await withCatalog(name, rotated, async ({ request, requests, credentials, home, url }) => {
            const encryption = await resolveScopedAccountEncryption({ serverId: home.id, serverUrl: url, credentials });
            if (!encryption) throw new Error('Expected the signed-in Account reader');
            const rows = new Map<string, DecryptedArtifact>();
            const readList = () => fetchAndApplyArtifactsList({
                credentials, request, encryption, artifactDataKeys: new Map(),
                kinds: [PROMPT_DOC_ARTIFACT_KIND_V2],
                applyArtifacts: artifacts => artifacts.forEach(row => rows.set(row.id, row)),
            });
            await readList();
            expect(rows.get('older-document-a')).toMatchObject({ title: 'Earlier notes A', isDecrypted: true });
            expect(rows.get('older-document-b')).toMatchObject({ title: 'Earlier notes B', isDecrypted: true });
            expect(rows.get('unavailable-document')).toMatchObject({ isDecrypted: false });
            expect(requests.filter(path => path === '/v1/artifacts').length).toBeGreaterThan(1);
            // The one unavailable envelope must not cause another Home read on refresh.
            await readList();
            expect(requests.filter(path => path === ACCOUNT_RECOVERY_HISTORY_PATH_V1)).toHaveLength(reads);
        });
    },
);

it('opens earlier Documents on the next read after the history could not be fetched', async () => {
    await withCatalog('outage', true, async ({ request, credentials, home, url }) => {
        const encryption = await resolveScopedAccountEncryption({ serverId: home.id, serverUrl: url, credentials });
        if (!encryption) throw new Error('Expected the signed-in Account reader');
        const rows = new Map<string, DecryptedArtifact>();
        const readList = () => fetchAndApplyArtifactsList({
            credentials, request, encryption, artifactDataKeys: new Map(), kinds: [PROMPT_DOC_ARTIFACT_KIND_V2],
            applyArtifacts: artifacts => artifacts.forEach(row => rows.set(row.id, row)),
        });
        for (let read = 0; read < 3; read++) await readList().catch(() => undefined);
        expect(rows.get('older-document-a')).toMatchObject({ title: 'Earlier notes A', isDecrypted: true });
    });
});

it('loads the earlier approval profile in Actions Settings on first open with the replacement key', async () => {
    await withCatalog('profile', true, async ({ home, requests }) => {
        const account = await captureLazyActionAccountContext(home.id);
        try {
            const rows = await readApprovalProfileCatalog(account);
            expect(rows.map(row => row.profile.name)).toEqual(['Earlier approvals']);
            expect(requests.filter(path => path === ACCOUNT_RECOVERY_HISTORY_PATH_V1)).toHaveLength(1);
        } finally { account.dispose(); }
    });
});
