import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';

import { encodeBase64 } from '@/encryption/base64';
import { ArtifactEncryption } from '@/sync/encryption/artifactEncryption';
import { DataKeyOpeningCancelledError, isDataKeyOpeningCancelled } from '@/sync/encryption/dataKeyOpenings';
import { Encryption } from '@/sync/encryption/encryption';
import { createFakeCryptoWorker } from '@/sync/encryption/nativeCryptoWorker/fakeCryptoWorker';
import { resetNativeCryptoWorkerQueueLifecycleForTests } from '@/sync/encryption/nativeCryptoWorker/nativeCryptoWorkerQueue';
import { resetNativeCryptoWorkerCapabilityCacheForTests } from '@/sync/encryption/nativeCryptoWorker/nativeCryptoWorkerRouting';
import { resetDefaultNativeCryptoWorkerRoutingForTests } from '@/sync/encryption/nativeCryptoWorker/nativeCryptoWorkerRoutingConfig';
import type { NativeCryptoWorker, NativeCryptoWorkerDataKeyEnvelopeRequest } from '@/sync/encryption/nativeCryptoWorker/types';
import { createArtifactsDomain, type ArtifactsDomain } from '@/sync/store/domains/artifacts';
import type { Artifact, DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import { ACCOUNT_NOTICE_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/activity/accountNoticeArtifactKindsV1';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { deriveAccountXWingSeedV1 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createXWingDraft11Recipient, loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';

import {
    decryptArtifactListItem,
    decryptArtifactListItems,
    fetchAndApplyArtifactsList,
    openArtifactsWithBodiesFromApi,
    resolveArtifactProvenanceDataKey,
    type ArtifactDataKeyCache,
} from './syncArtifacts';

vi.mock('@/log', () => ({
    log: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

type RecordedEnvelopeBatch = Readonly<{
    serverId: string | null;
    accountId: string;
    itemCount: number;
    purpose: string | null;
    recipientSeedBase64: string | null;
}>;

function createRecordingCryptoWorker(): Readonly<{
    worker: NativeCryptoWorker;
    batches: RecordedEnvelopeBatch[];
}> {
    const inner = createFakeCryptoWorker();
    const batches: RecordedEnvelopeBatch[] = [];
    return {
        batches,
        worker: {
            probe: () => inner.probe(),
            decryptDataKeyEnvelopeV1: async (request: NativeCryptoWorkerDataKeyEnvelopeRequest) => {
                batches.push({
                    serverId: request.scope.serverId,
                    accountId: request.scope.accountId,
                    itemCount: request.items.length,
                    purpose: request.other?.purpose ?? null,
                    recipientSeedBase64: request.other?.recipientSeedBase64 ?? null,
                });
                return await inner.decryptDataKeyEnvelopeV1(request);
            },
            decryptSecretboxJson: (request) => inner.decryptSecretboxJson(request),
            decryptAesGcmJson: (request) => inner.decryptAesGcmJson(request),
        },
    };
}

function deterministicBytes(seed: number, length: number): Uint8Array {
    const out = new Uint8Array(length);
    for (let index = 0; index < length; index += 1) {
        out[index] = (seed * 31 + index * 17 + 13) & 0xff;
    }
    return out;
}

async function sealOtherEnvelope(params: Readonly<{
    recipientPublicKey: Uint8Array;
    purpose: 'artifact' | 'account-notice';
    dataKey: Uint8Array;
    seed: number;
}>): Promise<string> {
    const kem = await loadXWingDraft11();
    let offset = 0;
    const envelope = sealEncryptedDataKeyEnvelopeV1({
        suite: 'other',
        purpose: params.purpose,
        dataKey: params.dataKey,
        recipientPublicKey: params.recipientPublicKey,
        kem,
        randomBytes: (length) => {
            offset += 1;
            return deterministicBytes(params.seed + offset, length);
        },
    });
    return encodeBase64(envelope, 'base64');
}

async function buildEncryptedArtifact(params: Readonly<{
    id: string;
    ownerAccountId: string;
    envelope: string;
    dataKey: Uint8Array;
    title: string;
    kindHint?: string;
    updatedAt?: number;
}>): Promise<Artifact> {
    const artifactEncryption = new ArtifactEncryption(params.dataKey);
    return {
        id: params.id,
        ownerAccountId: params.ownerAccountId,
        access: 'owner',
        encryptionMode: 'e2ee',
        ...(params.kindHint !== undefined ? { kindHint: params.kindHint } : {}),
        header: await artifactEncryption.encryptHeader({
            v: 1,
            kind: params.kindHint ?? 'artifact.legacy',
            title: params.title,
        } as never),
        headerVersion: 1,
        body: undefined,
        bodyVersion: undefined,
        dataEncryptionKey: params.envelope,
        seq: 1,
        createdAt: 0,
        updatedAt: params.updatedAt ?? 1,
    };
}

describe('resolveArtifactDataKeys real-boundary account-notice batching and currentness contract', () => {
    beforeEach(() => {
        resetDefaultNativeCryptoWorkerRoutingForTests();
        resetNativeCryptoWorkerCapabilityCacheForTests();
        resetNativeCryptoWorkerQueueLifecycleForTests();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('opens a SELF-protected private attribution envelope through the provenance purpose', async () => {
        const encryption = await Encryption.create(deterministicBytes(7, 32));
        try {
            const dataKey = deterministicBytes(8, 32);
            const envelope = encodeBase64(await encryption.encryptEncryptionKey(dataKey, {
                suite: 'self', purpose: 'artifact-provenance',
            }), 'base64');

            await expect(resolveArtifactProvenanceDataKey({
                artifact: { id: 'private-self', provenanceDataEncryptionKey: envelope },
                encryption,
                artifactDataKeys: new Map(),
            })).resolves.toEqual(dataKey);
        } finally {
            encryption.retireAccountMaterial();
        }
    });

    it('batches N real X-Wing account-notice opens into 1 worker dispatch with exact single-item projection parity', async () => {
        const secretA = deterministicBytes(11, 32);
        const encryption = await Encryption.create(secretA);
        const parityEncryption = await Encryption.create(secretA);
        const recording = createRecordingCryptoWorker();
        encryption.configureNativeCryptoWorker({
            worker: recording.worker,
            routing: { mode: 'auto', minBatchSize: 1, minPayloadBytes: 0, maxBatchSize: 64 },
            scope: { accountId: 'owner-a', serverId: 'home-a', generation: 1 },
        });
        parityEncryption.configureNativeCryptoWorker({ routing: { mode: 'off' } });

        try {
            const xWingPublicKey = await encryption.readOwnAccountXWingPublicKey();
            expect(xWingPublicKey).toBeInstanceOf(Uint8Array);

            const legacyArtifacts = await Promise.all(Array.from({ length: 3 }, async (_, index) => {
                const dataKey = deterministicBytes(20 + index, 32);
                const envelope = encodeBase64(
                    await encryption.encryptEncryptionKey(dataKey, { suite: 'legacy', purpose: 'artifact' }),
                    'base64',
                );
                return await buildEncryptedArtifact({
                    id: `legacy-${index}`,
                    ownerAccountId: 'owner-a',
                    envelope,
                    dataKey,
                    title: `Legacy ${index}`,
                    updatedAt: 100 + index,
                });
            }));

            const regularOtherArtifacts = await Promise.all(Array.from({ length: 4 }, async (_, index) => {
                const dataKey = deterministicBytes(40 + index, 32);
                const envelope = await sealOtherEnvelope({
                    recipientPublicKey: xWingPublicKey!,
                    purpose: 'artifact',
                    dataKey,
                    seed: 200 + index,
                });
                return await buildEncryptedArtifact({
                    id: `other-${index}`,
                    ownerAccountId: 'owner-a',
                    envelope,
                    dataKey,
                    title: `Regular Other ${index}`,
                    updatedAt: 200 + index,
                });
            }));

            const noticeCount = 12;
            const noticeArtifacts = await Promise.all(Array.from({ length: noticeCount }, async (_, index) => {
                const dataKey = deterministicBytes(80 + index, 32);
                const envelope = await sealOtherEnvelope({
                    recipientPublicKey: xWingPublicKey!,
                    purpose: 'account-notice',
                    dataKey,
                    seed: 400 + index,
                });
                return await buildEncryptedArtifact({
                    id: `notice-${index}`,
                    ownerAccountId: 'owner-a',
                    envelope,
                    dataKey,
                    title: `Account Notice ${index}`,
                    kindHint: ACCOUNT_NOTICE_ARTIFACT_KIND_V1,
                    updatedAt: 300 + index,
                });
            }));

            const allArtifacts = [...legacyArtifacts, ...regularOtherArtifacts, ...noticeArtifacts];
            const singularSpy = vi.spyOn(encryption, 'decryptEncryptionKey');
            const batchSpy = vi.spyOn(encryption, 'decryptEncryptionKeys');
            const store = createStore<ArtifactsDomain>((set, get) => createArtifactsDomain({ set, get }));
            const artifactDataKeys: ArtifactDataKeyCache = new Map();

            await fetchAndApplyArtifactsList({
                credentials: { token: 'token-a', secret: 'secret-a' } as never,
                serverId: 'home-a',
                encryption,
                artifactDataKeys,
                request: async () => Response.json(allArtifacts),
                applyArtifacts: (rows, source) => {
                    store.getState().applyArtifacts(rows, undefined, undefined, source);
                },
            });

            // The Artifact reader supplies the purpose once per canonical purpose.
            // Encryption owns the legacy/OTHER envelope partition within each call.
            expect(singularSpy).toHaveBeenCalledTimes(0);
            expect(batchSpy).toHaveBeenCalledTimes(2);
            expect(batchSpy.mock.calls.map(([values, scope]) => ({
                values,
                dataKeyPurpose: scope?.dataKeyPurpose,
                workClass: scope?.workClass,
            }))).toEqual([
                {
                    values: [...legacyArtifacts, ...regularOtherArtifacts].map(artifact => artifact.dataEncryptionKey),
                    dataKeyPurpose: 'artifact',
                    workClass: 'interactive',
                },
                {
                    values: noticeArtifacts.map(artifact => artifact.dataEncryptionKey),
                    dataKeyPurpose: 'account-notice',
                    workClass: 'interactive',
                },
            ]);
            const noticeWorkerBatches = recording.batches.filter((batch) => batch.purpose === 'account-notice');
            expect(noticeWorkerBatches).toHaveLength(1);
            expect(noticeWorkerBatches[0]).toMatchObject({
                serverId: 'home-a',
                accountId: 'owner-a',
                itemCount: noticeCount,
                purpose: 'account-notice',
            });
            expect(recording.batches).toHaveLength(3);

            // Real Artifact projection owner: every row decrypted and stamped with sourceServerId='home-a'.
            const projectedById = store.getState().artifacts;
            expect(Object.keys(projectedById)).toHaveLength(allArtifacts.length);
            for (const artifact of allArtifacts) {
                expect(projectedById[artifact.id]).toMatchObject({
                    id: artifact.id,
                    isDecrypted: true,
                    sourceServerId: 'home-a',
                });
            }

            // Exact decrypted projection parity with unchanged single-item decryptArtifactListItem path.
            const batchedDirect = await decryptArtifactListItems({
                artifacts: noticeArtifacts,
                encryption: parityEncryption,
                artifactDataKeys: new Map(),
            });
            const singleItemDirect = await Promise.all(noticeArtifacts.map(async (artifact) =>
                await decryptArtifactListItem({
                    artifact,
                    encryption: parityEncryption,
                    artifactDataKeys: new Map(),
                }),
            ));
            expect(batchedDirect).toEqual(singleItemDirect);
            for (let index = 0; index < noticeArtifacts.length; index += 1) {
                const notice = noticeArtifacts[index]!;
                const expectedSingle = singleItemDirect[index]!;
                expect(projectedById[notice.id]).toMatchObject({
                    id: expectedSingle.id,
                    title: expectedSingle.title,
                    header: expectedSingle.header,
                    rawHeader: expectedSingle.rawHeader,
                    isDecrypted: expectedSingle.isDecrypted,
                    storageMode: expectedSingle.storageMode,
                    sourceServerId: 'home-a',
                });
            }

            // Refresh with identical envelopes reuses cached keys with zero additional worker dispatches.
            await fetchAndApplyArtifactsList({
                credentials: { token: 'token-a', secret: 'secret-a' } as never,
                serverId: 'home-a',
                encryption,
                artifactDataKeys,
                request: async () => Response.json(allArtifacts),
                applyArtifacts: (rows, source) => {
                    store.getState().applyArtifacts(rows, undefined, undefined, source);
                },
            });
            expect(recording.batches).toHaveLength(3);
        } finally {
            encryption.retireAccountMaterial();
            parityEncryption.retireAccountMaterial();
        }
    });

    it('batches rotated-root and predecessor-history account-notice opens (2 batches total) and evicts stale keys on rotation or foreign envelopes', async () => {
        const currentRoot = deterministicBytes(51, 32);
        const predecessorRoot = deterministicBytes(52, 32);
        const foreignRoot = deterministicBytes(53, 32);

        const currentRecipient = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(currentRoot));
        const predecessorRecipient = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(predecessorRoot));
        const foreignRecipient = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(foreignRoot));

        const encryption = Encryption.createForRotatedAccount({
            readContentRoot: async () => currentRoot.slice(),
            readHistory: {
                readContent: async () => ({
                    legacyContentKey: new Uint8Array(32),
                    predecessorContentRoots: [predecessorRoot.slice()],
                }),
            },
        });
        const recording = createRecordingCryptoWorker();
        encryption.configureNativeCryptoWorker({
            worker: recording.worker,
            routing: { mode: 'auto', minBatchSize: 1, minPayloadBytes: 0, maxBatchSize: 64 },
            scope: { accountId: 'owner-rot', serverId: 'home-rot', generation: 1 },
        });

        try {
            const currentNotices = await Promise.all(Array.from({ length: 4 }, async (_, index) => {
                const dataKey = deterministicBytes(10 + index, 32);
                const envelope = await sealOtherEnvelope({
                    recipientPublicKey: currentRecipient.publicKey,
                    purpose: 'account-notice',
                    dataKey,
                    seed: 600 + index,
                });
                return await buildEncryptedArtifact({
                    id: `notice-cur-${index}`,
                    ownerAccountId: 'owner-rot',
                    envelope,
                    dataKey,
                    title: `Current Notice ${index}`,
                    kindHint: ACCOUNT_NOTICE_ARTIFACT_KIND_V1,
                    updatedAt: 10 + index,
                });
            }));

            const predecessorNotices = await Promise.all(Array.from({ length: 4 }, async (_, index) => {
                const dataKey = deterministicBytes(30 + index, 32);
                const envelope = await sealOtherEnvelope({
                    recipientPublicKey: predecessorRecipient.publicKey,
                    purpose: 'account-notice',
                    dataKey,
                    seed: 700 + index,
                });
                return await buildEncryptedArtifact({
                    id: `notice-prev-${index}`,
                    ownerAccountId: 'owner-rot',
                    envelope,
                    dataKey,
                    title: `Predecessor Notice ${index}`,
                    kindHint: ACCOUNT_NOTICE_ARTIFACT_KIND_V1,
                    updatedAt: 20 + index,
                });
            }));

            const foreignNotices = await Promise.all(Array.from({ length: 2 }, async (_, index) => {
                const dataKey = deterministicBytes(70 + index, 32);
                const envelope = await sealOtherEnvelope({
                    recipientPublicKey: foreignRecipient.publicKey,
                    purpose: 'account-notice',
                    dataKey,
                    seed: 800 + index,
                });
                return await buildEncryptedArtifact({
                    id: `notice-foreign-${index}`,
                    ownerAccountId: 'owner-rot',
                    envelope,
                    dataKey,
                    title: `Foreign Notice ${index}`,
                    kindHint: ACCOUNT_NOTICE_ARTIFACT_KIND_V1,
                    updatedAt: 30 + index,
                });
            }));

            const initialRows = [...currentNotices, ...predecessorNotices, ...foreignNotices];
            const store = createStore<ArtifactsDomain>((set, get) => createArtifactsDomain({ set, get }));
            const artifactDataKeys: ArtifactDataKeyCache = new Map();

            await fetchAndApplyArtifactsList({
                credentials: { token: 'token-rot', secret: 'secret-rot' } as never,
                serverId: 'home-rot',
                encryption,
                artifactDataKeys,
                request: async () => Response.json(initialRows),
                applyArtifacts: (rows, source) => {
                    store.getState().applyArtifacts(rows, undefined, undefined, source);
                },
            });

            // 10 notices (4 current + 4 predecessor + 2 foreign):
            // 1 current-root batch (10 items) + 1 predecessor-history batch (6 misses) = 2 batches total (vs 16 sequential).
            const noticeBatches = recording.batches.filter((batch) => batch.purpose === 'account-notice');
            expect(noticeBatches).toHaveLength(2);
            expect(noticeBatches.map((batch) => batch.itemCount)).toEqual([10, 6]);
            expect(noticeBatches[0]!.recipientSeedBase64).not.toBe(noticeBatches[1]!.recipientSeedBase64);

            for (const notice of [...currentNotices, ...predecessorNotices]) {
                expect(store.getState().artifacts[notice.id]).toMatchObject({
                    id: notice.id,
                    isDecrypted: true,
                    sourceServerId: 'home-rot',
                });
            }
            for (const foreign of foreignNotices) {
                expect(store.getState().artifacts[foreign.id]).toMatchObject({
                    id: foreign.id,
                    isDecrypted: false,
                    availability: { kind: 'locked', reason: 'decryption_failed' },
                    sourceServerId: 'home-rot',
                });
                expect(artifactDataKeys.has(foreign.id)).toBe(false);
            }

            // Rotate notice-cur-0 to a fresh key/envelope, replace notice-cur-1 with a foreign-Home envelope,
            // and keep notice-cur-2 / notice-cur-3 unchanged.
            const rotatedDataKey = deterministicBytes(99, 32);
            const rotatedEnvelope = await sealOtherEnvelope({
                recipientPublicKey: currentRecipient.publicKey,
                purpose: 'account-notice',
                dataKey: rotatedDataKey,
                seed: 901,
            });
            const rotatedNotice0 = await buildEncryptedArtifact({
                id: 'notice-cur-0',
                ownerAccountId: 'owner-rot',
                envelope: rotatedEnvelope,
                dataKey: rotatedDataKey,
                title: 'Rotated Fresh Title',
                kindHint: ACCOUNT_NOTICE_ARTIFACT_KIND_V1,
                updatedAt: 50,
            });
            const foreignReplacedKey = deterministicBytes(101, 32);
            const foreignReplacedEnvelope = await sealOtherEnvelope({
                recipientPublicKey: foreignRecipient.publicKey,
                purpose: 'account-notice',
                dataKey: foreignReplacedKey,
                seed: 902,
            });
            const foreignReplacedNotice1 = await buildEncryptedArtifact({
                id: 'notice-cur-1',
                ownerAccountId: 'owner-rot',
                envelope: foreignReplacedEnvelope,
                dataKey: foreignReplacedKey,
                title: 'Should Never Decrypt',
                kindHint: ACCOUNT_NOTICE_ARTIFACT_KIND_V1,
                updatedAt: 51,
            });

            const beforeSecondBatches = recording.batches.length;
            await fetchAndApplyArtifactsList({
                credentials: { token: 'token-rot', secret: 'secret-rot' } as never,
                serverId: 'home-rot',
                encryption,
                artifactDataKeys,
                request: async () => Response.json([
                    rotatedNotice0,
                    foreignReplacedNotice1,
                    currentNotices[2]!,
                    currentNotices[3]!,
                ]),
                applyArtifacts: (rows, source) => {
                    store.getState().applyArtifacts(rows, undefined, undefined, source);
                },
            });

            const secondPassBatches = recording.batches
                .slice(beforeSecondBatches)
                .filter((batch) => batch.purpose === 'account-notice');
            // Only the 2 changed envelopes hit current-root (1 batch of 2); only the 1 foreign miss checks predecessor (1 batch of 1).
            expect(secondPassBatches.map((batch) => batch.itemCount)).toEqual([2, 1]);
            expect(store.getState().artifacts['notice-cur-0']).toMatchObject({
                isDecrypted: true,
                title: 'Rotated Fresh Title',
            });
            expect(artifactDataKeys.get('notice-cur-0')?.envelope).toBe(rotatedEnvelope);
            // Stale cached key for notice-cur-1 is evicted and row fails closed.
            expect(artifactDataKeys.has('notice-cur-1')).toBe(false);
            expect(store.getState().artifacts['notice-cur-1']).toMatchObject({
                isDecrypted: false,
                availability: { kind: 'locked', reason: 'decryption_failed' },
            });
            expect(store.getState().artifacts['notice-cur-2']).toMatchObject({
                isDecrypted: true,
                title: 'Current Notice 2',
            });
        } finally {
            encryption.retireAccountMaterial();
        }
    });

    it('opens older content that a page brought along with a new recovery key', async () => {
        const [currentRoot, predecessorRoot] = [deterministicBytes(61, 32), deterministicBytes(62, 32)];
        const predecessor = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(predecessorRoot));
        const encryption = Encryption.createForRotatedAccount({
            readContentRoot: async () => currentRoot.slice(),
            readHistory: { readContent: async () => ({ legacyContentKey: new Uint8Array(32), predecessorContentRoots: [predecessorRoot.slice()] }) },
        });
        try {
            const dataKey = deterministicBytes(63, 32);
            const row = { ...await buildEncryptedArtifact({
                id: 'older-item', ownerAccountId: 'owner-rot', dataKey, title: 'Older item',
                envelope: await sealOtherEnvelope({ recipientPublicKey: predecessor.publicKey, purpose: 'artifact', dataKey, seed: 900 }),
            }), body: await new ArtifactEncryption(dataKey).encryptBody({ body: 'older text' }), bodyVersion: 1 };
            const opened = await openArtifactsWithBodiesFromApi({ credentials: { token: 'token-rot', secret: 'secret-rot' } as never,
                serverId: 'home-rot', encryption, artifactDataKeys: new Map(), artifacts: [row as never] });
            expect(opened).toEqual([{ status: 'fulfilled', value: expect.objectContaining({
                artifact: expect.objectContaining({ isDecrypted: true, body: 'older text' }) }) }]);
        } finally {
            encryption.retireAccountMaterial();
        }
    });

    it('isolates account-notice key batches across Home switches and fails closed on foreign-Home notices', async () => {
        const encryptionA = await Encryption.create(deterministicBytes(121, 32));
        const encryptionB = await Encryption.create(deterministicBytes(122, 32));
        const recordingA = createRecordingCryptoWorker();
        const recordingB = createRecordingCryptoWorker();
        encryptionA.configureNativeCryptoWorker({
            worker: recordingA.worker,
            routing: { mode: 'auto', minBatchSize: 1, minPayloadBytes: 0, maxBatchSize: 64 },
            scope: { accountId: 'owner-a', serverId: 'home-a', generation: 1 },
        });
        encryptionB.configureNativeCryptoWorker({
            worker: recordingB.worker,
            routing: { mode: 'auto', minBatchSize: 1, minPayloadBytes: 0, maxBatchSize: 64 },
            scope: { accountId: 'owner-b', serverId: 'home-b', generation: 1 },
        });

        try {
            const pubA = (await encryptionA.readOwnAccountXWingPublicKey())!;
            const pubB = (await encryptionB.readOwnAccountXWingPublicKey())!;

            const homeANotices = await Promise.all(Array.from({ length: 4 }, async (_, index) => {
                const dataKey = deterministicBytes(140 + index, 32);
                const envelope = await sealOtherEnvelope({
                    recipientPublicKey: pubA,
                    purpose: 'account-notice',
                    dataKey,
                    seed: 1100 + index,
                });
                return await buildEncryptedArtifact({
                    id: `home-a-notice-${index}`,
                    ownerAccountId: 'owner-a',
                    envelope,
                    dataKey,
                    title: `Home A Notice ${index}`,
                    kindHint: ACCOUNT_NOTICE_ARTIFACT_KIND_V1,
                    updatedAt: 10 + index,
                });
            }));

            const homeBNotices = await Promise.all(Array.from({ length: 4 }, async (_, index) => {
                const dataKey = deterministicBytes(160 + index, 32);
                const envelope = await sealOtherEnvelope({
                    recipientPublicKey: pubB,
                    purpose: 'account-notice',
                    dataKey,
                    seed: 1200 + index,
                });
                return await buildEncryptedArtifact({
                    id: `home-b-notice-${index}`,
                    ownerAccountId: 'owner-b',
                    envelope,
                    dataKey,
                    title: `Home B Notice ${index}`,
                    kindHint: ACCOUNT_NOTICE_ARTIFACT_KIND_V1,
                    updatedAt: 20 + index,
                });
            }));

            const store = createStore<ArtifactsDomain>((set, get) => createArtifactsDomain({ set, get }));
            const artifactDataKeys: ArtifactDataKeyCache = new Map();

            // Sync Home A.
            await fetchAndApplyArtifactsList({
                credentials: { token: 'token-a', secret: 'secret-a' } as never,
                serverId: 'home-a',
                encryption: encryptionA,
                artifactDataKeys,
                request: async () => Response.json(homeANotices),
                applyArtifacts: (rows, source) => {
                    store.getState().applyArtifacts(rows, undefined, undefined, source);
                },
            });

            expect(recordingA.batches).toHaveLength(1);
            expect(recordingA.batches[0]).toMatchObject({
                serverId: 'home-a',
                itemCount: 4,
                purpose: 'account-notice',
            });
            for (const notice of homeANotices) {
                expect(store.getState().artifacts[notice.id]).toMatchObject({
                    isDecrypted: true,
                    sourceServerId: 'home-a',
                });
            }

            // Switch Home: SyncEngine clears artifactDataKeys on scope switch (syncEngine.ts:3950).
            // Home B serves its own 4 notices plus a foreign Home A notice.
            artifactDataKeys.clear();
            const homeBPayload = [...homeBNotices, homeANotices[0]!];
            await fetchAndApplyArtifactsList({
                credentials: { token: 'token-b', secret: 'secret-b' } as never,
                serverId: 'home-b',
                encryption: encryptionB,
                artifactDataKeys,
                request: async () => Response.json(homeBPayload),
                applyArtifacts: (rows, source) => {
                    store.getState().applyArtifacts(rows, undefined, undefined, source);
                },
            });

            // Home A worker was never touched again; Home B opened its entire 5-item batch in 1 dispatch.
            expect(recordingA.batches).toHaveLength(1);
            expect(recordingB.batches).toHaveLength(1);
            expect(recordingB.batches[0]).toMatchObject({
                serverId: 'home-b',
                itemCount: 5,
                purpose: 'account-notice',
            });

            for (const notice of homeBNotices) {
                expect(store.getState().artifacts[notice.id]).toMatchObject({
                    isDecrypted: true,
                    sourceServerId: 'home-b',
                });
            }
            // Foreign Home A notice fails closed on Home B and is never cached.
            expect(store.getState().artifacts[homeANotices[0]!.id]).toMatchObject({
                isDecrypted: false,
                availability: { kind: 'locked', reason: 'decryption_failed' },
                sourceServerId: 'home-b',
            });
            expect(artifactDataKeys.has(homeANotices[0]!.id)).toBe(false);
        } finally {
            encryptionA.retireAccountMaterial();
            encryptionB.retireAccountMaterial();
        }
    });

    it('rejects cleanly with DataKeyOpeningCancelledError when Account material currentness is withdrawn mid-read without publishing locked rows', async () => {
        const encryption = await Encryption.create(deterministicBytes(191, 32));
        const recording = createRecordingCryptoWorker();
        encryption.configureNativeCryptoWorker({
            worker: recording.worker,
            routing: { mode: 'auto', minBatchSize: 1, minPayloadBytes: 0, maxBatchSize: 64 },
            scope: { accountId: 'owner-curr', serverId: 'home-curr', generation: 1 },
        });
        let materialCurrent = true;
        encryption.bindAccountMaterialCurrentness(() => materialCurrent);

        try {
            const pubKey = (await encryption.readOwnAccountXWingPublicKey())!;
            const notices = await Promise.all(Array.from({ length: 6 }, async (_, index) => {
                const dataKey = deterministicBytes(200 + index, 32);
                const envelope = await sealOtherEnvelope({
                    recipientPublicKey: pubKey,
                    purpose: 'account-notice',
                    dataKey,
                    seed: 1500 + index,
                });
                return await buildEncryptedArtifact({
                    id: `notice-curr-${index}`,
                    ownerAccountId: 'owner-curr',
                    envelope,
                    dataKey,
                    title: `Currentness Notice ${index}`,
                    kindHint: ACCOUNT_NOTICE_ARTIFACT_KIND_V1,
                    updatedAt: index,
                });
            }));

            const store = createStore<ArtifactsDomain>((set, get) => createArtifactsDomain({ set, get }));

            // Initial sync succeeds in 1 batch and populates last-good projections.
            await fetchAndApplyArtifactsList({
                credentials: { token: 'token-curr', secret: 'secret-curr' } as never,
                serverId: 'home-curr',
                encryption,
                artifactDataKeys: new Map(),
                request: async () => Response.json(notices),
                applyArtifacts: (rows, source) => {
                    store.getState().applyArtifacts(rows, undefined, undefined, source);
                },
            });
            expect(recording.batches).toHaveLength(1);
            expect(recording.batches[0]?.itemCount).toBe(6);

            const countDecrypted = (): Readonly<{ decrypted: number; locked: number }> => {
                const all = Object.values(store.getState().artifacts) as DecryptedArtifact[];
                return {
                    decrypted: all.filter((row) => row.isDecrypted).length,
                    locked: all.filter((row) => row.availability?.kind === 'locked').length,
                };
            };
            expect(countDecrypted()).toEqual({ decrypted: 6, locked: 0 });

            // Withdraw Account material currentness while a cold read is in flight.
            const cancelledKeys: ArtifactDataKeyCache = new Map();
            let caught: unknown;
            try {
                await fetchAndApplyArtifactsList({
                    credentials: { token: 'token-curr', secret: 'secret-curr' } as never,
                    serverId: 'home-curr',
                    encryption,
                    artifactDataKeys: cancelledKeys,
                    request: async () => {
                        materialCurrent = false;
                        return Response.json(notices);
                    },
                    applyArtifacts: (rows, source) => {
                        store.getState().applyArtifacts(rows, undefined, undefined, source);
                    },
                });
            } catch (error) {
                caught = error;
            }

            expect(caught).toBeInstanceOf(DataKeyOpeningCancelledError);
            expect(isDataKeyOpeningCancelled(caught)).toBe(true);
            expect(cancelledKeys.size).toBe(0);
            // Last-good projections remain intact with zero locked rows published.
            expect(countDecrypted()).toEqual({ decrypted: 6, locked: 0 });

            // Restoring currentness allows the next read to recover cleanly.
            materialCurrent = true;
            const recoveredKeys: ArtifactDataKeyCache = new Map();
            await fetchAndApplyArtifactsList({
                credentials: { token: 'token-curr', secret: 'secret-curr' } as never,
                serverId: 'home-curr',
                encryption,
                artifactDataKeys: recoveredKeys,
                request: async () => Response.json(notices),
                applyArtifacts: (rows, source) => {
                    store.getState().applyArtifacts(rows, undefined, undefined, source);
                },
            });
            expect(recoveredKeys.size).toBe(6);
            expect(countDecrypted()).toEqual({ decrypted: 6, locked: 0 });
        } finally {
            encryption.retireAccountMaterial();
        }
    });
});
