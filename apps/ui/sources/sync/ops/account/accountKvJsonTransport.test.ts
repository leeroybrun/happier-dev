import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import { bindAccountEncryptionObservation } from '@/sync/http/accountEncryptionObservationBinding';
import { createServerFetchAtEndpoint, type ServerFetch } from '@/sync/http/client';
import { decodeBase64StoredJsonContentEnvelope, encodeBase64StoredJsonContentEnvelope } from '@/sync/encryption/base64StoredJsonContent';
import { createAccountKvJsonTransport } from './accountKvJsonTransport';
import { Encryption } from '@/sync/encryption/encryption';
import { createUiAccountKvCipher } from '@/sync/encryption/accountKvCipher';
import { createEncryptionFromAuthCredentials } from '@/auth/encryption/createEncryptionFromAuthCredentials';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { createAccountKvCipher } from '@happier-dev/protocol/crypto/accountKvCipher';
import { executeItemShareActionV1 } from '@happier-dev/protocol/actions/executor/itemShares';
import { admitItemRecipientsV1, buildItemSharesKvKeyV1, createItemShareStoreV1, emptyItemSharesV1,
    itemShareAudienceOfV1, setItemShareAudiencesV1 } from '@happier-dev/protocol/teams/itemShareRecordV1';
import { createSessionDataKeyCipher as createCliSessionDataKeyCipher } from '../../../../../../apps/cli/src/api/encryption';
import { deriveAccountContentRootV2, deriveAccountXWingSeedV1 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createXWingDraft11Recipient } from '@happier-dev/protocol/crypto/xWingDraft11';
import { encodeBase64 } from '@/encryption/base64';
import { ACCOUNT_SCOPED_BLOB_V2_PREFIX, ACCOUNT_SCOPED_RAW_KV_KIND_BYTE, readAccountScopedCiphertextKindByte } from '@happier-dev/protocol/crypto/accountScopedCipherEnvelope';
import { legacyAccountKvVectors } from '../../../../../../packages/protocol/src/crypto/fixtures/accountKvLegacyV0';
import { createAccountEncryptionCurrentnessFixtureForCredentials } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { createAccountKvHttpFixture } from '@/dev/testkit/fixtures/accountKvHttpFixture';
import { createAccountTokenForTests } from '@/dev/testkit/harness/homeGovernanceHarness';
import { getVitestNodeBuiltin } from '@/dev/vitestNodeBuiltins';
import { createSocketAccountEncryptionObservation } from '@/sync/api/account/apiAccountEncryptionMode';
import { parseToken } from '@/utils/auth/parseToken';
import { resetRuntimeFetch, setRuntimeFetch } from '@/utils/system/runtimeFetch';
import { createOperationAccountCurrentnessSource } from '@/sync/runtime/orchestration/serverScopedRpc/fetchSessionByIdWithServerScope';
import { TODO_INDEX_KEY } from '@/sync/domains/todos/todoStoredContent';
import type { AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol/account/encryptionMode';
import {
    createAccountScopedCryptoMaterialSnapshotV1} from '@happier-dev/protocol/crypto/accountScopedCipher';
import {
    computeAccountEncryptionMigrateKeyFingerprintV1,
    convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1,
} from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';

import { installApprovalCommonModuleMocks } from '@/components/approvals/approvalsTestHelpers';
import { installDisconnectedServerSocketBoundary, restoreServerAccountForTest } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { getSyncSingleton } from '@/sync/runtime/getSyncSingleton';

installApprovalCommonModuleMocks();
vi.mock('socket.io-client', async importOriginal =>
    (await import('@/dev/testkit/harness/serverAccountConnectionHarness')).createSocketIoClientBoundary(importOriginal));
installDisconnectedServerSocketBoundary();
const { loadSyncSingletonForTests } = await import('@/dev/testkit/harness/syncSingletonLoader');
await loadSyncSingletonForTests();
let connection: Awaited<ReturnType<typeof restoreServerAccountForTest>> | null = null;
async function mountAccount(accountCredentials: AuthCredentials) {
    await connection?.dispose();
    connection = await restoreServerAccountForTest({
        serverUrl: 'https://account-kv.test', credentials: accountCredentials,
        request: async (input) => new URL(String(input)).pathname === '/v1/account/encryption/currentness'
            ? Response.json(createAccountEncryptionCurrentnessFixtureForCredentials(accountCredentials)) : null,
    });
}
afterEach(async () => { await connection?.dispose(); connection = null; });

const key = 'workspace:tabs:v1';
const credentials: AuthCredentials = { token: createAccountTokenForTests('Account-A') };
const plain = (value: unknown) => encodeBase64StoredJsonContentEnvelope({ t: 'plain', v: value });
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const currentness = { mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 };

describe('Account KV JSON transport', () => {
    beforeEach(async () => { vi.clearAllMocks(); await mountAccount(credentials); });

    async function encryptedAccount() {
        const secret = new Uint8Array(32).fill(7);
        const encryption = await Encryption.create(secret);
        const material = createAccountScopedCryptoMaterialSnapshotV1({
            accountEncryptionMode: 'e2ee', material: { type: 'legacy', secret },
        });
        const accountCredentials = { token: credentials.token, secret: encodeBase64(secret, 'base64url') };
        await mountAccount(accountCredentials);
        return {
            credentials: accountCredentials,
            currentness: { ...currentness, mode: 'e2ee' as const, signingKeyFingerprint: 'current-signing',
                contentKeyFingerprint: convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(material.contentPublicKeyFingerprint) },
            encryption,
            secret,
        };
    }

    async function observedKvBoundary(accountCredentials: AuthCredentials, initial: AccountEncryptionCurrentnessResponse) {
        const kv = createAccountKvHttpFixture();
        const { createServer } = getVitestNodeBuiltin<typeof import('node:http')>('node:http');
        let fact = initial;
        let currentnessReads = 0;
        const server = createServer((request, response) => {
            if (request.url === '/v1/account/encryption/currentness') {
                currentnessReads++;
                response.setHeader('Content-Type', 'application/json');
                response.end(JSON.stringify(fact));
                return;
            }
            void kv.handle(request, response).then(handled => {
                if (!handled) { response.statusCode = 404; response.end(); }
            }).catch((error: unknown) => response.destroy(error instanceof Error ? error : undefined));
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('KV fixture did not bind');
        const endpointUrl = `http://127.0.0.1:${address.port}`;
        setRuntimeFetch((input, init) => fetch(input, init));
        const freshRequest = createServerFetchAtEndpoint({ endpointUrl, credentials: accountCredentials });
        const observation = createSocketAccountEncryptionObservation({
            credentials: accountCredentials, endpointUrl, runtimeOrigin: endpointUrl,
            homeCarrierEndpointId: null, request: freshRequest, isCurrent: () => true,
        });
        observation.connected();
        await observation.binding.read();
        const request = createServerFetchAtEndpoint({ endpointUrl, credentials: accountCredentials,
            accountEncryptionObservation: observation.binding });
        return {
            kv, request, readCount: () => currentnessReads,
            binding: observation.binding,
            commitModeWithoutPush: (next: AccountEncryptionCurrentnessResponse) => { fact = next; },
            commitMode: (next: AccountEncryptionCurrentnessResponse) => {
                fact = next;
                expect(observation.binding.peek()).not.toBeNull();
                observation.update({ id: 'account-change', seq: 1, createdAt: 1,
                    body: { t: 'update-account', id: parseToken(accountCredentials.token), encryptionCurrentness: next } });
            },
            seed: async (rowKey: string, value: string) => {
                const response = await fetch(`${endpointUrl}/v1/kv`, { method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mutations: [{ key: rowKey, value, version: -1 }] }) });
                expect(response.status).toBe(200);
            },
            close: async () => {
                observation.dispose();
                resetRuntimeFetch();
                server.closeAllConnections();
                await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
            },
        };
    }

    it('preserves HTTP 401 for a current bulk-backed read', async () => {
        const request: ServerFetch = async path => path === '/v1/account/encryption/currentness'
            ? json(currentness) : json({ error: 'Invalid token' }, 401);
        const transport = createAccountKvJsonTransport({ key, credentials, request, encryption: null, shouldContinue: () => true });
        await expect(transport.read()).rejects.toMatchObject({ status: 401, code: 'not_authenticated' });
    });

    it('preserves a scoped HTTP 403 refusal for a current bulk-backed read', async () => {
        const request: ServerFetch = async path => path === '/v1/account/encryption/currentness'
            ? json(currentness) : json({ error: 'credential_scope_denied' }, 403);
        const transport = createAccountKvJsonTransport({ key, credentials, request, encryption: null, shouldContinue: () => true });
        await expect(transport.read()).rejects.toMatchObject({ ok: false, errorCode: 'credential_scope_denied' });
    });

    it('classifies a recognized fetch outage during the bulk-backed KV read', async () => {
        const request: ServerFetch = async path => {
            if (path === '/v1/account/encryption/currentness') return json(currentness);
            throw new TypeError('Failed to fetch');
        };
        const transport = createAccountKvJsonTransport({ key, credentials, request, encryption: null, shouldContinue: () => true });
        await expect(transport.read()).rejects.toMatchObject({ code: 'account_kv_unavailable' });
    });

    it('withdraws a CLI-sealed Document share when the App cannot read its record, then shares again', async () => {
        const account = await encryptedAccount();
        const boundary = await observedKvBoundary(account.credentials, account.currentness);
        try {
            const artifactId = 'document';
            const friend = { kind: 'account', accountId: 'friend' } as const;
            const other = { kind: 'account', accountId: 'other' } as const;
            const recordKey = buildItemSharesKvKeyV1('artifact');
            const cliCipher = createAccountKvCipher({
                mode: 'e2ee', material: { type: 'legacy', secret: account.secret },
                dataKeyCipher: createCliSessionDataKeyCipher,
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
            });
            const initial = setItemShareAudiencesV1(emptyItemSharesV1('artifact'), [{ id: artifactId, audience: itemShareAudienceOfV1([friend]) }]);
            await boundary.seed(recordKey, await cliCipher.seal(initial));
            let readUnavailable = false;
            const request: ServerFetch = (path, init, options) => readUnavailable && path === '/v1/kv/bulk'
                ? Promise.resolve(json({ error: 'unavailable' }, 503)) : boundary.request(path, init, options);
            const transport = createAccountKvJsonTransport({ key: recordKey, credentials: account.credentials,
                request, encryption: account.encryption, shouldContinue: () => true });
            const store = createItemShareStoreV1('artifact', transport);
            expect(admitItemRecipientsV1(await store.read(), artifactId)(friend.accountId)).toBe(true);

            const openRecord = async () => ({ mode: 'e2ee' as const, accountId: 'Account-A', store });
            const grant = { artifactId, principal: friend };
            const addAccess = vi.fn(async () => ({ changed: true }));
            readUnavailable = true;
            await expect(transport.read()).rejects.toMatchObject({ name: 'AccountKvReadUnavailableError', code: 'account_kv_unavailable' });
            await expect(executeItemShareActionV1({ actionId: 'artifact.access.grants.set',
                input: { ...grant, accessLevel: 'view' }, openRecord, callHome: addAccess,
            })).resolves.toMatchObject({ errorCode: 'share_record_unavailable' });
            expect(addAccess).not.toHaveBeenCalled();
            await expect(executeItemShareActionV1({ actionId: 'artifact.access.grants.remove', input: grant, openRecord,
                callHome: async shares => {
                    expect(shares).toMatchObject({ unread: true });
                    const admit = admitItemRecipientsV1(shares ?? null, artifactId);
                    expect(admit(friend.accountId)).toBe(false);
                    expect(admit(other.accountId)).toBe(false);
                    return { changed: true };
                },
            })).resolves.toEqual({ changed: true });
            const retained = boundary.kv.read(recordKey);
            expect(retained?.version).toBe(0);

            // The outage ends while the Home answers, so the record follows the withdrawal.
            await expect(executeItemShareActionV1({ actionId: 'artifact.access.grants.remove', input: grant, openRecord,
                callHome: async () => { readUnavailable = false; return { changed: true }; },
            })).resolves.toEqual({ changed: true });
            expect(admitItemRecipientsV1(await store.read(), artifactId)(friend.accountId)).toBe(false);

            await expect(executeItemShareActionV1({ actionId: 'artifact.access.grants.set',
                input: { artifactId, principal: other, accessLevel: 'view' }, openRecord, callHome: addAccess,
            })).resolves.toEqual({ changed: true });
            const written = boundary.kv.read(recordKey);
            if (!written) throw new Error('Expected the App to save the share record');
            await expect(cliCipher.open(written.value)).resolves.toEqual({ value: setItemShareAudiencesV1(initial,
                [{ id: artifactId, audience: itemShareAudienceOfV1([other]) }]) });
        } finally { await boundary.close(); }
    });

    it('borrows one owned identity for repeated current-format KV reads while readable writes ask the Home first', async () => {
        const boundary = await observedKvBoundary(credentials, { ...currentness, mode: 'plain' });
        const admission = createOperationAccountCurrentnessSource({ credentials, request: boundary.request });
        try {
            await boundary.seed(key, plain({ tabs: ['remote'] }));
            const transport = createAccountKvJsonTransport({ key, credentials, request: boundary.request,
                encryption: null, shouldContinue: () => true, readIdentity: admission.read });
            for (let index = 0; index < 3; index++) {
                await expect(transport.read()).resolves.toEqual({ value: { tabs: ['remote'] }, version: 0 });
            }
            expect(boundary.readCount()).toBe(1);
            await expect(transport.compareAndSet({ tabs: ['local'] }, 0)).resolves.toEqual({ success: true, version: 1 });
            expect(boundary.readCount()).toBe(2);
        } finally { admission.dispose(); await boundary.close(); }
    });

    it('round-trips E2EE reads and CAS writes with the mounted real Account cipher', async () => {
        const account = await encryptedAccount();
        const encrypted = await account.encryption.encryptRaw({ tabs: ['remote'] });
        const request = vi.fn<ServerFetch>().mockResolvedValueOnce(json(account.currentness))
            .mockResolvedValueOnce(json({ values: [{ key, value: encrypted, version: 4 }] }))
            .mockResolvedValueOnce(json(account.currentness))
            .mockResolvedValueOnce(json({ success: true, results: [{ key, version: 5 }] }));
        const transport = createAccountKvJsonTransport({ key, credentials: account.credentials, request, shouldContinue: () => true });
        await expect(transport.read()).resolves.toEqual({ value: { tabs: ['remote'] }, version: 4 });
        await expect(transport.compareAndSet({ tabs: ['local', 'é🚀'], future: [null, false, 0, ''] }, 4)).resolves.toEqual({ success: true, version: 5 });
        const body = JSON.parse(String(request.mock.calls.at(-1)?.[1]?.body));
        await expect(account.encryption.decryptRaw(body.mutations[0].value)).resolves.toEqual({ tabs: ['local', 'é🚀'], future: [null, false, 0, ''] });
    });

    it('seals repeated encrypted writes with the held Account identity without asking the Home again', async () => {
        const account = await encryptedAccount();
        const boundary = await observedKvBoundary(account.credentials, account.currentness);
        try {
            const transport = createAccountKvJsonTransport({ key, credentials: account.credentials, request: boundary.request,
                encryption: account.encryption, shouldContinue: () => true });
            for (let version = 0; version < 3; version++) {
                await expect(transport.compareAndSet({ tabs: [version] }, version - 1)).resolves.toEqual({ success: true, version });
            }
            expect(boundary.readCount()).toBe(1);
            await expect(account.encryption.decryptRaw(boundary.kv.read(key)?.value ?? '')).resolves.toEqual({ tabs: [2] });
        } finally { await boundary.close(); }
    });

    it('asks the Home before readable content leaves when the held encrypted identity gives way to an older Plain answer', async () => {
        const account = await encryptedAccount();
        const boundary = await observedKvBoundary(account.credentials, account.currentness);
        try {
            // The socket observation is withdrawn between the held fact and its use.
            const request = bindAccountEncryptionObservation(
                createServerFetchAtEndpoint({ endpointUrl: boundary.binding.endpointUrl, credentials: account.credentials }),
                { ...boundary.binding, read: async () => ({ mode: 'plain', signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 0 }) });
            const transport = createAccountKvJsonTransport({ key, credentials: account.credentials, request,
                encryption: account.encryption, shouldContinue: () => true });
            await expect(transport.compareAndSet({ tabs: ['private'] }, -1)).resolves.toEqual({ success: true, version: 0 });
            expect(boundary.readCount()).toBe(2);
            await expect(account.encryption.decryptRaw(boundary.kv.read(key)?.value ?? '')).resolves.toEqual({ tabs: ['private'] });
        } finally { await boundary.close(); }
    });

    it.each([1, 2])('asks the Home once and seals again when it refuses the held write form (%i refusals)', async refusals => {
        const account = await encryptedAccount();
        const boundary = await observedKvBoundary(account.credentials, account.currentness);
        try {
            const next = { ...account.currentness, version: account.currentness.version + 1, accountScopedWriteV2At: 5 };
            boundary.commitModeWithoutPush(next);
            const sent: string[] = [];
            const request: ServerFetch = async (path, init, options) => {
                if (path !== '/v1/kv') return await boundary.request(path, init, options);
                sent.push(JSON.parse(String(init?.body)).mutations[0].value);
                return sent.length <= refusals
                    ? json({ error: 'account_scoped_write_policy_changed', currentness: next }, 409)
                    : await boundary.request(path, init, options);
            };
            const transport = createAccountKvJsonTransport({ key, credentials: account.credentials,
                request: bindAccountEncryptionObservation(request, boundary.binding), encryption: account.encryption, shouldContinue: () => true });
            const write = transport.compareAndSet({ tabs: ['local'] }, -1);
            if (refusals === 1) await expect(write).resolves.toEqual({ success: true, version: 0 });
            else await expect(write).rejects.toMatchObject({ code: 'account_scoped_write_policy_changed' });
            expect(sent).toHaveLength(2);
            expect(boundary.readCount()).toBe(2);
            // The second attempt carries the write form the Home named, not the refused one.
            expect(decodeBase64StoredJsonContentEnvelope(sent[1])).toEqual({ t: 'encrypted',
                c: expect.stringMatching(new RegExp(`^${ACCOUNT_SCOPED_BLOB_V2_PREFIX}`)) });
        } finally { await boundary.close(); }
    });

    it('updates a predecessor row using the newly admitted Account write policy', async () => {
        const account = await encryptedAccount();
        const boundary = await observedKvBoundary(account.credentials, account.currentness);
        try {
            const previous = { tabs: ['released'] };
            const next = { tabs: ['current'] };
            await boundary.seed(key, await account.encryption.encryptRaw(previous));
            const transport = createAccountKvJsonTransport({
                key, credentials: account.credentials, request: boundary.request,
                encryption: account.encryption, shouldContinue: () => true,
            });
            await expect(transport.read()).resolves.toEqual({ value: previous, version: 0 });

            boundary.commitMode({ ...account.currentness, version: account.currentness.version + 1, accountScopedWriteV2At: 5 });
            await expect(transport.compareAndSet(next, 0)).resolves.toEqual({ success: true, version: 1 });
            const updated = boundary.kv.read(key);
            expect(updated?.version).toBe(1);
            const content = decodeBase64StoredJsonContentEnvelope(updated?.value ?? '');
            expect(content).toEqual({ t: 'encrypted', c: expect.stringMatching(new RegExp(`^${ACCOUNT_SCOPED_BLOB_V2_PREFIX}`)) });
            if (content?.t !== 'encrypted') throw new Error('Expected an encrypted Account KV row');
            expect(readAccountScopedCiphertextKindByte(content.c, 'canonical')).toBe(ACCOUNT_SCOPED_RAW_KV_KIND_BYTE);
            await expect(transport.read()).resolves.toEqual({ value: next, version: 1 });
        } finally { await boundary.close(); }
    });

    it('opens and replaces current KV with rotated custody that holds no predecessor key', async () => {
        const previousAccount = await encryptedAccount();
        const secret = new Uint8Array(32).fill(17);
        const locator = new Uint8Array(32).fill(29);
        const seed = deriveAccountXWingSeedV1(deriveAccountContentRootV2(secret));
        const recipient = await createXWingDraft11Recipient(seed);
        seed.fill(0);
        recipient.secretKey.fill(0);
        const signingKeyFingerprint = computeAccountEncryptionMigrateKeyFingerprintV1(locator);
        const rotatedContentKeyFingerprint = computeAccountEncryptionMigrateKeyFingerprintV1(recipient.publicKey);
        const rotatedCredentials = {
            token: credentials.token,
            secret: encodeBase64(secret, 'base64url'),
            recoveryLocator: encodeBase64(locator, 'base64url'),
        };
        const fact = { ...previousAccount.currentness, signingKeyFingerprint, rotatedContentKeyFingerprint, accountScopedWriteV2At: 12 };
        const encryption = await createEncryptionFromAuthCredentials(rotatedCredentials, {
            signingKeyFingerprint, contentKeyFingerprint: rotatedContentKeyFingerprint,
            readHistory: { readContent: async () => { throw new Error('Current KV requires no predecessor custody'); } },
        });
        const boundary = await observedKvBoundary(rotatedCredentials, fact);
        try {
            const transport = createAccountKvJsonTransport({
                key, credentials: rotatedCredentials, request: boundary.request, encryption, shouldContinue: () => true,
            });
            await expect(transport.compareAndSet({ tabs: ['current'] }, -1)).resolves.toEqual({ success: true, version: 0 });
            await expect(transport.read()).resolves.toEqual({ value: { tabs: ['current'] }, version: 0 });

            boundary.commitMode({ ...fact, version: fact.version + 1, rotatedContentKeyFingerprint: signingKeyFingerprint });
            await expect(transport.compareAndSet({ tabs: ['foreign'] }, 0)).rejects.toMatchObject({
                reason: 'encryption-material-unavailable',
            });
            expect(boundary.kv.read(key)?.version).toBe(0);
        } finally {
            encryption.retireAccountMaterial();
            await boundary.close();
        }
    });

    it('opens the preserved Task index after rotation and updates it with the current root', async () => {
        const previousAccount = await encryptedAccount();
        const previousSecret = new Uint8Array(32).fill(7);
        const previousRoot = deriveAccountContentRootV2(previousSecret);
        const previousCipher = createUiAccountKvCipher('e2ee', {
            type: 'legacy', secret: previousSecret, contentRoot: previousRoot,
        }, { writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 12 }) });
        const previousIndex = { undoneOrder: ['task-a'], completedOrder: [] };
        const nextIndex = { undoneOrder: ['task-a', 'task-b'], completedOrder: [] };
        const beforeRotation = await previousCipher.seal(previousIndex);

        const secret = new Uint8Array(32).fill(17);
        const locator = new Uint8Array(32).fill(29);
        const currentRoot = deriveAccountContentRootV2(secret);
        const seed = deriveAccountXWingSeedV1(currentRoot);
        const recipient = await createXWingDraft11Recipient(seed);
        seed.fill(0);
        recipient.secretKey.fill(0);
        const signingKeyFingerprint = computeAccountEncryptionMigrateKeyFingerprintV1(locator);
        const rotatedContentKeyFingerprint = computeAccountEncryptionMigrateKeyFingerprintV1(recipient.publicKey);
        const rotatedCredentials = {
            token: credentials.token,
            secret: encodeBase64(secret, 'base64url'),
            recoveryLocator: encodeBase64(locator, 'base64url'),
        };
        const fact = { ...previousAccount.currentness, signingKeyFingerprint, rotatedContentKeyFingerprint, accountScopedWriteV2At: 12 };
        const encryption = await createEncryptionFromAuthCredentials(rotatedCredentials, {
            signingKeyFingerprint, contentKeyFingerprint: rotatedContentKeyFingerprint,
            readHistory: {
                readContent: async () => ({ legacyContentKey: new Uint8Array(32), predecessorContentRoots: [previousRoot.slice()] }),
                readSelected: async () => ({ legacyContentKey: new Uint8Array(32), predecessorContentRoots: [previousRoot.slice()] }),
            },
        });
        const boundary = await observedKvBoundary(rotatedCredentials, fact);
        try {
            await boundary.seed(TODO_INDEX_KEY, beforeRotation);
            const transport = createAccountKvJsonTransport({ key: TODO_INDEX_KEY, credentials: rotatedCredentials,
                request: boundary.request, encryption, shouldContinue: () => true });
            await expect(transport.read()).resolves.toEqual({ value: previousIndex, version: 0 });
            expect(boundary.kv.read(TODO_INDEX_KEY)?.value).toBe(beforeRotation);
            await expect(transport.compareAndSet(nextIndex, 0)).resolves.toEqual({ success: true, version: 1 });
            const afterRotation = boundary.kv.read(TODO_INDEX_KEY)?.value;
            if (!afterRotation) throw new Error('Expected the committed Task index');
            await expect(previousCipher.open(afterRotation)).rejects.toMatchObject({ code: 'account_kv_content_unreadable' });
            const currentCipher = createUiAccountKvCipher('e2ee', { type: 'contentRoot', contentRoot: currentRoot });
            await expect(currentCipher.open(afterRotation)).resolves.toEqual({ value: nextIndex });
        } finally {
            encryption.retireAccountMaterial();
            await boundary.close();
        }
    });

    it('opens a pinned predecessor row without fetching fresh write authority or mutating storage', async () => {
        const account = await encryptedAccount();
        const fixture = legacyAccountKvVectors[0];
        const boundary = await observedKvBoundary(account.credentials, { ...account.currentness, mode: 'e2ee' });
        try {
            await boundary.seed(fixture.key, fixture.encoded);
            const transport = createAccountKvJsonTransport({ key: fixture.key, credentials: account.credentials,
                request: boundary.request, encryption: account.encryption, shouldContinue: () => true });
            await expect(transport.read()).resolves.toEqual({ value: fixture.value, version: 0 });
            expect(boundary.kv.read(fixture.key)).toEqual({ key: fixture.key, value: fixture.encoded, version: 0 });
            expect(boundary.kv.readRequests().filter(request => request.path === '/v1/kv' && request.method === 'POST')).toHaveLength(1);
            expect(boundary.readCount()).toBe(1);
        } finally { await boundary.close(); }
    });

    it('uses the explicitly captured E2EE Account cipher while another Home is mounted', async () => {
        const account = await encryptedAccount();
        const encoded = await account.encryption.encryptRaw({ boards: ['target'] });
        await mountAccount({ token: createAccountTokenForTests('Other-Account'), secret: encodeBase64(new Uint8Array(32).fill(9), 'base64url') });
        const request = vi.fn<ServerFetch>().mockResolvedValueOnce(json(account.currentness))
            .mockResolvedValueOnce(json({ values: [{ key, value: encoded, version: 4 }] }));
        const transport = createAccountKvJsonTransport({ key, credentials: account.credentials, request,
            encryption: account.encryption, shouldContinue: () => true });
        await expect(transport.read()).resolves.toEqual({ value: { boards: ['target'] }, version: 4 });
    });

    it('rejects unavailable or mismatched E2EE material before fetching or mutating KV', async () => {
        const account = await encryptedAccount();
        const request = vi.fn<ServerFetch>().mockImplementation(async () => json({ ...account.currentness, contentKeyFingerprint: 'other-key' }));
        const transport = createAccountKvJsonTransport({ key, credentials: account.credentials, request, shouldContinue: () => true });
        await expect(transport.read()).rejects.toMatchObject({ code: 'account_storage_currentness_unavailable' });
        getSyncSingleton().encryption = null;
        await expect(transport.compareAndSet({}, -1)).rejects.toMatchObject({ code: 'account_storage_currentness_unavailable' });
        expect(request.mock.calls.map(call => call[0])).toEqual(['/v1/account/encryption/currentness', '/v1/account/encryption/currentness']);
    });

    it('rejects unreadable E2EE records rather than interpreting them as absence', async () => {
        const account = await encryptedAccount();
        const request = vi.fn<ServerFetch>().mockResolvedValueOnce(json(account.currentness))
            .mockResolvedValueOnce(json({ values: [{ key, value: 'corrupt-ciphertext', version: 4 }] }));
        await expect(createAccountKvJsonTransport({ key, credentials: account.credentials, request, shouldContinue: () => true }).read())
            .rejects.toMatchObject({ code: 'account_kv_content_unreadable' });
    });

    it('rejects another mounted Account cipher before writing with the newly published credentials', async () => {
        const account = await encryptedAccount();
        await mountAccount({ token: createAccountTokenForTests('Previous-Account'), secret: encodeBase64(new Uint8Array(32).fill(9), 'base64url') });
        const request = vi.fn<ServerFetch>().mockResolvedValueOnce(json(account.currentness))
            .mockResolvedValueOnce(json({ success: true, results: [{ key, version: 0 }] }));
        const transport = createAccountKvJsonTransport({ key, credentials: account.credentials, request, shouldContinue: () => true });
        await expect(transport.compareAndSet({ tabs: ['local'] }, -1))
            .rejects.toMatchObject({ code: 'account_storage_currentness_unavailable' });
        expect(request.mock.calls.map(call => call[0])).toEqual(['/v1/account/encryption/currentness']);
    });

    it('opens keyless plain records and the authoritative CAS conflict record', async () => {
        const remote = { tabs: ['remote'] };
        const request = vi.fn<ServerFetch>().mockResolvedValueOnce(json(currentness))
            .mockResolvedValueOnce(json({ values: [{ key, value: plain(remote), version: 4 }] }))
            .mockResolvedValueOnce(json(currentness))
            .mockResolvedValueOnce(json({ success: false, errors: [{ key, error: 'version-mismatch', value: plain(remote), version: 5 }] }, 409));
        const transport = createAccountKvJsonTransport({ key, credentials, request, shouldContinue: () => true });
        await expect(transport.read()).resolves.toEqual({ value: remote, version: 4 });
        await expect(transport.compareAndSet({ tabs: ['local'] }, 4)).resolves.toEqual({ success: false, value: remote, version: 5 });
        const mutationBody = JSON.parse(String(request.mock.calls.at(-1)?.[1]?.body));
        expect(mutationBody.mutations).toEqual([{ key, value: plain({ tabs: ['local'] }), version: 4 }]);
    });

    it('rejects ciphertext in a plain Account before returning its value', async () => {
        const request = vi.fn<ServerFetch>().mockResolvedValueOnce(json(currentness))
            .mockResolvedValueOnce(json({ values: [{ key, value: 'encrypted-record', version: 4 }] }));
        await expect(createAccountKvJsonTransport({ key, credentials, request, shouldContinue: () => true }).read())
            .rejects.toMatchObject({ code: 'account_stored_json_mode_mismatch' });
    });

    it('keeps tombstone conflict versions distinct from explicit JSON null records', async () => {
        const request = vi.fn<ServerFetch>().mockResolvedValueOnce(json(currentness))
            .mockResolvedValueOnce(json({ success: false, errors: [{ key, error: 'version-mismatch', value: null, version: 7 }] }, 409))
            .mockResolvedValueOnce(json(currentness))
            .mockResolvedValueOnce(json({ values: [{ key, value: plain(null), version: 7 }] }));
        const transport = createAccountKvJsonTransport({ key, credentials, request, shouldContinue: () => true });
        await expect(transport.compareAndSet({}, -1)).resolves.toEqual({ success: false, value: null, version: 7, tombstone: true });
        await expect(transport.read()).resolves.toEqual({ value: null, version: 7 });
    });

    it('suppresses an in-flight read when its captured Account retires', async () => {
        let current = true;
        const request = vi.fn<ServerFetch>().mockResolvedValueOnce(json(currentness))
            .mockImplementationOnce(async () => { current = false; return json({ values: [{ key, value: plain({ secret: 'Account-A' }), version: 4 }] }); });
        await expect(createAccountKvJsonTransport({ key, credentials, request, shouldContinue: () => current }).read())
            .rejects.toMatchObject({ code: 'account_kv_scope_retired' });
    });

});
