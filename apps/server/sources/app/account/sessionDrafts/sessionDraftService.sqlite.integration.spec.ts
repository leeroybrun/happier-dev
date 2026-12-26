import { storedPlainPrivateLabel } from "@/testkit/privateLabelFixture";
import { randomBytes, randomUUID } from 'node:crypto';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyRequest } from 'fastify';
import { decodeBase64 } from 'privacy-kit';
import type { Prisma } from '@prisma/client';
import { ZodTypeProvider } from 'fastify-type-provider-zod';

import {
    SESSION_DRAFT_V2_SOCKET_EVENT,
    SessionDraftChangeHintV1Schema,
    SessionDraftListResponseV2Schema,
    SessionDraftPrivatePayloadV2Schema,
    type SessionDraftAddressV2,
} from '@happier-dev/protocol';

import { ACCOUNT_OWNED_DRAFT_ADDRESS_KINDS_V2 } from '@happier-dev/protocol/drafts/sessionDraftsV2';
import { admitAccountWritePolicy, sealAccountScopedBlobCiphertext } from '@happier-dev/protocol/crypto/accountScopedCipher';

import { db } from '@/storage/db';
import { createSignedAccountContentBinding } from '@/testkit/accountEncryption';
import { enableSchemaValidation } from '@/app/api/utils/enableSchemaValidation';
import { createLightSqliteHarness, type LightSqliteHarness } from '@/testkit/lightSqliteHarness';
import { eventRouter } from '@/app/events/connectionEventRouter';

// Observe the canonical socket boundary without cloning the router singleton
// while its barrel and production consumers are still being initialized.
const emitEphemeral = vi.spyOn(eventRouter, 'emitEphemeral');

import { inTx } from '@/storage/inTx';
import { AccountScopedKvReservedKeyError } from '@/app/kv/accountScopedKv';
import { kvGet } from '@/app/kv/kvGet';
import { registerSessionDraftRoutes } from './registerSessionDraftRoutes';
import {
    listSessionDrafts as listSessionDraftsWithAuthentication,
    decodeSessionDraftContentFromKv,
    encodeSessionDraftContentForKv,
    matchNewSessionDraftsAccountMigrationPostStateInTx,
    migrateNewSessionDraftsForAccountModeInTx,
    mutateSessionDraft as mutateSessionDraftWithAuthentication,
    readSessionDraft as readSessionDraftWithAuthentication,
    tombstoneSessionDraftForLifecycleInTx,
} from './sessionDraftService';
import { ACCOUNT_SESSION_DRAFT_KV_PREFIX, sessionDraftPhysicalKey } from './sessionDraftPhysicalKey';

const draftSql = vi.hoisted(() => ({ queries: [] as string[] }));
// Count genuine reads on SQLite's separate snapshot connection.
vi.mock('../../../../generated/sqlite-client/index.js', async importOriginal => {
    const original = await importOriginal<typeof import('@prisma/client')>();
    return { ...original, PrismaClient: class extends original.PrismaClient<Prisma.PrismaClientOptions, 'query'> {
        constructor(options: Prisma.PrismaClientOptions) {
            super({ ...options, log: [{ emit: 'event', level: 'query' }] });
            this.$on('query', ({ query }) => { draftSql.queries.push(query); });
        }
    } };
});

const mutationId = '00000000-0000-4000-8000-000000000001';
const defaultAuthentication = {
    env: process.env,
    authority: 'present_user' as const,
    authenticationEvidence: undefined,
};

type MutateSessionDraftParams = Parameters<typeof mutateSessionDraftWithAuthentication>[0];
function mutateSessionDraft(params: Omit<MutateSessionDraftParams, 'authentication'> & Partial<Pick<MutateSessionDraftParams, 'authentication'>>) {
    return mutateSessionDraftWithAuthentication({ ...params, authentication: params.authentication ?? defaultAuthentication });
}

type ReadSessionDraftParams = Parameters<typeof readSessionDraftWithAuthentication>[0];
function readSessionDraft(params: Omit<ReadSessionDraftParams, 'authentication'> & Partial<Pick<ReadSessionDraftParams, 'authentication'>>) {
    return readSessionDraftWithAuthentication({ ...params, authentication: params.authentication ?? defaultAuthentication });
}

type ListSessionDraftsParams = Parameters<typeof listSessionDraftsWithAuthentication>[0];
function listSessionDrafts(params: Omit<ListSessionDraftsParams, 'authentication'> & Partial<Pick<ListSessionDraftsParams, 'authentication'>>) {
    return listSessionDraftsWithAuthentication({ ...params, authentication: params.authentication ?? defaultAuthentication });
}

function plainContent(address: { kind: 'newSession'; draftId: string } | { kind: 'session'; sessionId: string }) {
    return {
        t: 'plain' as const,
        v: {
            v: 1 as const,
            address,
            document: {
                v: 1 as const,
                composer: {
                    text: { mutationId, value: 'draft' },
                    mentions: { mutationId, value: [] },
                    attachments: { mutationId, value: [] },
                },
                target: address.kind === 'newSession'
                    ? { kind: 'newSession' as const, authoring: {} }
                    : {
                        kind: 'session' as const,
                        routing: {
                            recipient: { mutationId, value: null },
                            agentContinuation: { mutationId, value: null },
                            executionRunDelivery: { mutationId, value: null },
                        },
                    },
                extensions: {},
            },
        },
    };
}

function draftKvBytes(content: Parameters<typeof encodeSessionDraftContentForKv>[0]) {
    const encoded = encodeSessionDraftContentForKv(content);
    return encoded === null ? null : decodeBase64(encoded);
}

function plainContentV2(address: Exclude<SessionDraftAddressV2, { kind: 'projectOpen' }>) {
    if (address.kind === 'newSession' || address.kind === 'session') return plainContent(address);
    if (address.kind === 'run') {
        return {
            t: 'plain' as const,
            v: {
                v: 2 as const,
                address,
                document: {
                    v: 1 as const,
                    composer: {
                        text: { mutationId, value: 'run draft' },
                        mentions: { mutationId, value: [] },
                        attachments: { mutationId, value: [] },
                    },
                    target: {
                        kind: 'session' as const,
                        routing: {
                            recipient: {
                                mutationId,
                                value: {
                                    mode: 'manual' as const,
                                    recipient: { kind: 'execution_run' as const, runId: address.runId },
                                },
                            },
                            agentContinuation: { mutationId, value: null },
                            executionRunDelivery: { mutationId, value: null },
                        },
                    },
                    extensions: {},
                },
            },
        };
    }
    return {
        t: 'plain' as const,
        v: {
            v: 2 as const,
            address,
            document: {
                v: 2 as const,
                target: { kind: address.kind },
                composer: {
                    text: { mutationId, value: 'human draft' },
                    mentions: { mutationId, value: [] },
                    attachments: { mutationId, value: [] },
                },
            },
        },
    };
}

describe('sessionDraftService (SQLite integration)', () => {
    let harness: LightSqliteHarness;

    beforeAll(async () => {
        harness = await createLightSqliteHarness({ tempDirPrefix: 'happier-session-drafts-' });
    }, 120_000);

    afterEach(async () => {
        emitEphemeral.mockClear();
        harness.resetEnv();
        await db.sessionGrant.deleteMany({ where: { principalKind: 'account' } });
        await db.session.deleteMany();
        await db.team.deleteMany();
        await db.account.deleteMany();
    });

    afterAll(async () => { emitEphemeral.mockRestore(); await harness.close(); });

    it('keeps predecessor drafts readable but accepts only current Account draft writes after rotation', async () => {
        const { id: accountId } = await db.account.create({
            data: { ...createSignedAccountContentBinding(), encryptionMode: 'e2ee' },
        });
        const address = { kind: 'newSession' as const, draftId: mutationId };
        const payload = plainContent(address).v;
        const predecessorPolicy = admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null });
        const oldContent = {
            t: 'encrypted' as const,
            c: sealAccountScopedBlobCiphertext({ kind: 'account_session_draft_private_payload',
                material: { type: 'dataKey', machineKey: randomBytes(32) }, payload, randomBytes,
                writePolicy: predecessorPolicy }),
        };
        expect(await mutateSessionDraft({ accountId, address, expectedRevision: 'absent', content: oldContent }))
            .toMatchObject({ status: 'updated', record: { revision: 0 } });
        const activatedAt = new Date();
        await db.account.update({ where: { id: accountId }, data: { accountScopedWriteV2At: activatedAt } });

        expect(await readSessionDraft({ accountId, address })).toMatchObject({ record: { revision: 0, content: oldContent } });
        expect(await mutateSessionDraft({ accountId, address, expectedRevision: 0, content: oldContent }))
            .toMatchObject({ status: 'account_scoped_write_policy_changed' });
        expect(await readSessionDraft({ accountId, address })).toMatchObject({ record: { revision: 0, content: oldContent } });

        const currentContent = {
            t: 'encrypted' as const,
            c: sealAccountScopedBlobCiphertext({ kind: 'account_session_draft_private_payload',
                material: { type: 'contentRoot', contentRoot: randomBytes(32) }, payload, randomBytes,
                writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: activatedAt.getTime() }) }),
        };
        expect(await mutateSessionDraft({ accountId, address, expectedRevision: 0, content: currentContent }))
            .toMatchObject({ status: 'updated', record: { revision: 1, content: currentContent } });
    });

    it('pages only New Session draft rows when Home asks for that collection', async () => {
        const account = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const session = await db.session.create({ data: { accountId: account.id, tag: randomUUID(), metadata: '{}', encryptionMode: 'plain' } });
        const addresses = [
            { kind: 'newSession' as const, draftId: '00000000-0000-4000-8000-000000000001' },
            { kind: 'newSession' as const, draftId: '00000000-0000-4000-8000-000000000002' },
            { kind: 'session' as const, sessionId: session.id },
        ];
        for (const address of addresses) {
            expect(await mutateSessionDraft({ accountId: account.id, address, expectedRevision: 'absent',
                content: plainContent(address), epoch: 'v2' })).toMatchObject({ status: 'updated' });
        }
        const seededSessions = Array.from({ length: 100 }, () => ({ id: randomUUID(), accountId: account.id,
            tag: randomUUID(), metadata: '{}', encryptionMode: 'plain' }));
        await db.session.createMany({ data: seededSessions });
        await db.userKVStore.createMany({ data: seededSessions.map(({ id }) => {
            const address = { kind: 'session' as const, sessionId: id };
            return { accountId: account.id, key: sessionDraftPhysicalKey(address)!, version: 0,
                value: draftKvBytes(plainContent(address)) };
        }) });
        const filter = { accountId: account.id, epoch: 'v2' as const, addressKinds: ['newSession'] as const, limit: 1 };
        draftSql.queries.length = 0;
        const first = await listSessionDrafts(filter);
        expect(first).toMatchObject({ items: [{ address: addresses[0] }], nextAfter: expect.any(String) });
        const second = await listSessionDrafts({ ...filter, after: first.nextAfter });
        expect(second).toMatchObject({ items: [{ address: addresses[1] }] });
        expect(second.nextAfter).toBeUndefined();
        const draftReads = draftSql.queries.filter(query => /^SELECT\s/i.test(query) && /\bUserKVStore\b/i.test(query));
        expect(draftReads, JSON.stringify(draftSql.queries)).toHaveLength(2);
    });

    it('admits only the retained Account draft census for an eligible sign-in when draft sync is disabled', async () => {
        vi.stubEnv('HAPPIER_FEATURE_SESSIONS_DRAFTS__ENABLED', '0');
        const app = Fastify({ logger: false });
        try {
            const account = await db.account.create({ data: { encryptionMode: 'plain' } });
            const other = await db.account.create({ data: { encryptionMode: 'plain' } });
            const address = { kind: 'newSession' as const, draftId: randomUUID() };
            const otherAddress = { kind: 'newSession' as const, draftId: randomUUID() };
            for (const [owner, ownedAddress] of [[account, address], [other, otherAddress]] as const) {
                await mutateSessionDraft({
                    accountId: owner.id, address: ownedAddress, expectedRevision: 'absent', content: plainContent(ownedAddress),
                });
            }
            const runAddress = { kind: 'run' as const, sessionId: randomUUID(), runId: randomUUID() };
            await db.userKVStore.create({ data: {
                accountId: account.id, key: sessionDraftPhysicalKey(runAddress)!, version: 0,
                value: draftKvBytes(plainContentV2(runAddress)),
            } });
            enableSchemaValidation(app);
            const typed = app.withTypeProvider<ZodTypeProvider>() as unknown as Parameters<typeof registerSessionDraftRoutes>[0];
            typed.decorate('authenticate', async (request: FastifyRequest) => {
                request.userId = account.id;
                request.authTokenKind = 'account';
                request.authAuthority = 'present_user';
                request.authTokenLegacy = false;
                request.authMachineId = request.headers['x-machine'] ? randomUUID() : null;
            });
            registerSessionDraftRoutes(typed);
            const list = (payload: { addressKinds: string[] }, headers?: Record<string, string>) => app.inject({
                method: 'POST', url: '/v2/account/session-drafts/list', payload, headers,
            });
            const addressKinds = [...ACCOUNT_OWNED_DRAFT_ADDRESS_KINDS_V2];
            const response = await list({ addressKinds });
            expect(response.statusCode).toBe(200);
            expect(response.json()).toMatchObject({ items: [{ address, revision: 0 }] });
            expect(response.json().items).toHaveLength(1);
            expect((await list({ addressKinds: ['newSession'] })).statusCode).toBe(404);
            expect((await list({ addressKinds: [...addressKinds, 'run'] })).statusCode).toBe(404);
            expect((await list({ addressKinds }, { 'x-machine': '1' })).statusCode).toBe(403);
        } finally {
            await app.close();
            vi.unstubAllEnvs();
        }
    });

    it('reads the requested Session drafts with one exact KV query and the existing Session access check', async () => {
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        const other = await db.account.create({ data: { encryptionMode: 'plain' } });
        const owners = [account, account, account, other, account];
        const sessionRows = owners.map(owner => ({
            id: randomUUID(), accountId: owner.id, tag: randomUUID(), metadata: '{}', encryptionMode: 'plain',
        }));
        await db.session.createMany({ data: sessionRows });
        const [present, deleted, offscreen, inaccessible, absent] = sessionRows.map(({ id }) =>
            ({ kind: 'session' as const, sessionId: id }));
        await db.userKVStore.createMany({
            data: [present!, deleted!, offscreen!, inaccessible!].map(address => ({
                accountId: account.id, key: sessionDraftPhysicalKey(address)!, version: 3,
                value: draftKvBytes(address === deleted ? null : plainContent(address)),
            })),
        });
        const app = Fastify({ logger: false });
        enableSchemaValidation(app);
        const typed = app.withTypeProvider<ZodTypeProvider>() as unknown as Parameters<typeof registerSessionDraftRoutes>[0];
        typed.decorate('authenticate', async (request: { userId: string; authAuthority: 'present_user' }) => {
            request.userId = account.id;
            request.authAuthority = 'present_user';
        });
        registerSessionDraftRoutes(typed);
        try {
            draftSql.queries.length = 0;
            const response = await app.inject({
                method: 'POST',
                url: '/v2/account/session-drafts/list',
                payload: { sessionIds: [present!.sessionId, deleted!.sessionId, inaccessible!.sessionId, absent!.sessionId, present!.sessionId] },
            });
            expect(response.statusCode).toBe(200);
            expect(response.json()).toMatchObject({
                items: [
                    { address: present, revision: 3, content: { t: 'plain' } },
                    { address: deleted, revision: 3, content: null },
                ],
            });
            expect(response.json().items).toHaveLength(2);
            const reads = draftSql.queries.filter(query => /^SELECT\s/i.test(query) && /\bUserKVStore\b/i.test(query));
            expect(reads).toHaveLength(1);
            expect(reads[0]).toMatch(/\bIN\s*\(/i);
        } finally {
            await app.close();
        }
    });

    it('converts both Discussion draft families with complete coverage and exact replay in both directions', async () => {
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        const addresses = [{ kind: 'discussion' as const, discussionId: randomUUID() }, { kind: 'newDiscussion' as const },
            { kind: 'newDiscussion' as const, draftId: randomUUID() }];
        const contents = addresses.map(address => ({ t: 'plain' as const,
            v: SessionDraftPrivatePayloadV2Schema.parse(plainContentV2(address).v) }));
        for (const [index, address] of addresses.entries()) {
            expect(await mutateSessionDraft({ accountId: account.id, address, expectedRevision: 'absent', content: contents[index]!, epoch: 'v2' }))
                .toMatchObject({ status: 'updated' });
        }
        expect(await inTx(tx => migrateNewSessionDraftsForAccountModeInTx(tx, { accountId: account.id, toMode: 'e2ee' })))
            .toEqual({ status: 'requires_upgrade' });
        const directive = { v: 2 as const, items: addresses.map((address, index) => ({ address, expectedRevision: 0,
            content: { t: 'encrypted' as const, v: 2 as const, c: `discussion-ciphertext-${index}` } })) };
        expect(await inTx(tx => migrateNewSessionDraftsForAccountModeInTx(tx, { accountId: account.id, toMode: 'e2ee',
            directive: { ...directive, items: directive.items.slice(0, 1) } }))).toEqual({ status: 'migration_incomplete' });
        expect(await inTx(tx => migrateNewSessionDraftsForAccountModeInTx(tx, { accountId: account.id, toMode: 'e2ee', directive })))
            .toMatchObject({ status: 'applied', records: expect.arrayContaining(addresses.map(address => expect.objectContaining({ address, revision: 1 }))) });
        expect(await inTx(tx => matchNewSessionDraftsAccountMigrationPostStateInTx(tx, { accountId: account.id, toMode: 'e2ee', directive })))
            .toMatchObject({ status: 'matched', records: expect.arrayContaining(addresses.map(address => expect.objectContaining({ address, revision: 1 }))) });
        const reverse = { v: 2 as const, items: addresses.map((address, index) => ({ address, expectedRevision: 1, content: contents[index]! })) };
        expect(await inTx(tx => migrateNewSessionDraftsForAccountModeInTx(tx, { accountId: account.id, toMode: 'plain', directive: reverse })))
            .toMatchObject({ status: 'applied', records: expect.arrayContaining(contents.map(content => expect.objectContaining({ content, revision: 2 }))) });
        expect(await inTx(tx => matchNewSessionDraftsAccountMigrationPostStateInTx(tx, { accountId: account.id, toMode: 'plain', directive: reverse })))
            .toMatchObject({ status: 'matched' });
    });

    it('keeps Project Open drafts Account-owned across CAS, V1 filtering, Session deletion and mode conversion', async () => {
        const account = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const other = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const address = { kind: 'projectOpen' as const, draftId: randomUUID() };
        const document = {
            v: 2, target: { kind: 'projectOpen' },
            selection: { mutationId, value: null }, uncertainInputs: { mutationId, value: [] },
            result: { mutationId, value: null }, retiredAttempt: { mutationId, value: null },
        };
        const content = { t: 'plain' as const, v: SessionDraftPrivatePayloadV2Schema.parse({ v: 2, address, document }) };
        const storedBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
        expect(decodeSessionDraftContentFromKv(storedBytes({
            ...content, futureEnvelope: true, v: { ...content.v, futurePayload: true, document: { ...document, futureDocument: true } },
        }))).toEqual(content);
        expect(() => decodeSessionDraftContentFromKv(storedBytes({
            ...content, v: { ...content.v, document: { ...document, uncertainInputs: { mutationId, value: 'invalid' } } },
        }))).toThrow();
        expect(await mutateSessionDraft({ accountId: account.id, address, expectedRevision: 'absent', content, epoch: 'v2' }))
            .toMatchObject({ status: 'updated', record: { revision: 0, content } });
        expect(await mutateSessionDraft({ accountId: account.id, address, expectedRevision: 'absent', content, epoch: 'v2' }))
            .toMatchObject({ status: 'conflict', current: { revision: 0 } });
        expect(await mutateSessionDraft({
            accountId: account.id, address, expectedRevision: 0,
            content: { t: 'encrypted', v: 2, c: 'wrong-Account-mode' }, epoch: 'v2',
        })).toEqual({ status: 'invalidContentMode' });
        expect(await readSessionDraft({ accountId: other.id, address, epoch: 'v2' })).toEqual({ status: 'absent' });
        expect(await listSessionDrafts({ accountId: account.id, epoch: 'v1' })).toEqual({ items: [] });
        expect(await listSessionDrafts({ accountId: account.id, epoch: 'v2', addressKinds: ['projectOpen'] }))
            .toMatchObject({ items: [{ address, content }] });
        expect(await mutateSessionDraft({ accountId: account.id, address, expectedRevision: 0, content: null, epoch: 'v1' }))
            .toEqual({ status: 'epochUnavailable' });
        expect(emitEphemeral).toHaveBeenCalledWith(expect.objectContaining({ recipientFilter: { type: 'user-scoped-only' } }));
        const session = await db.session.create({ data: { accountId: account.id, tag: randomUUID(), metadata: '{}', encryptionMode: 'plain' } });
        await inTx(tx => tombstoneSessionDraftForLifecycleInTx(tx, { accountId: account.id, sessionId: session.id }));
        expect(await readSessionDraft({ accountId: account.id, address, epoch: 'v2' })).toMatchObject({ status: 'present' });
        expect(await inTx(tx => migrateNewSessionDraftsForAccountModeInTx(tx, { accountId: account.id, toMode: 'e2ee' })))
            .toEqual({ status: 'requires_upgrade' });
        const directive = { v: 2 as const, items: [{ address, expectedRevision: 0, content: { t: 'encrypted' as const, v: 2 as const, c: 'project-open-ciphertext' } }] };
        expect(await inTx(tx => migrateNewSessionDraftsForAccountModeInTx(tx, { accountId: account.id, toMode: 'e2ee', directive })))
            .toMatchObject({ status: 'applied', records: [{ address, revision: 1 }] });
        expect(await inTx(tx => matchNewSessionDraftsAccountMigrationPostStateInTx(tx, { accountId: account.id, toMode: 'e2ee', directive })))
            .toMatchObject({ status: 'matched', records: [{ address, revision: 1 }] });
        expect(await inTx(tx => migrateNewSessionDraftsForAccountModeInTx(tx, {
            accountId: account.id, toMode: 'plain', directive: { v: 2, items: [{ address, expectedRevision: 1, content }] },
        }))).toMatchObject({ status: 'applied', records: [{ address, revision: 2, content }] });
    });

    it.each(['plain', 'e2ee'] as const)('isolates V2 exact-Machine newSession content from V1 reads, writes, conflicts and hints (%s)', async (encryptionMode) => {
        const account = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode } });
        const address = { kind: 'newSession' as const, draftId: randomUUID() };
        const siblingAddress = { kind: 'newSession' as const, draftId: randomUUID() };
        const legacyContent = encryptionMode === 'plain'
            ? plainContent(address)
            : { t: 'encrypted' as const, c: 'legacy-ciphertext' };
        const successorContent = encryptionMode === 'plain'
            ? {
                t: 'plain' as const,
                v: {
                    v: 2,
                    address,
                    document: {
                        ...plainContent(address).v.document,
                        v: 2,
                        target: {
                            kind: 'newSession',
                            authoring: {
                                executionTarget: { mutationId, value: {
                                    kind: 'machine', target: {
                                        serverId: 'home-a', machineId: 'machine-a',
                                    },
                                } },
                            },
                        },
                    },
                },
            }
            : { t: 'encrypted' as const, v: 2, c: 'successor-ciphertext' };
        await mutateSessionDraft({
            accountId: account.id, address: siblingAddress, expectedRevision: 'absent',
            content: encryptionMode === 'plain' ? plainContent(siblingAddress) : legacyContent,
        });
        const app = Fastify({ logger: false });
        enableSchemaValidation(app);
        // Fastify authentication is the transport boundary; the real route/service/DB path remains intact.
        const typed = app.withTypeProvider<ZodTypeProvider>() as unknown as Parameters<typeof registerSessionDraftRoutes>[0];
        typed.decorate('authenticate', async (request: { userId: string; authAuthority: 'present_user' }) => {
            request.userId = account.id;
            request.authAuthority = 'present_user';
        });
        registerSessionDraftRoutes(typed);
        await app.ready();
        try {
            const created = await app.inject({
                method: 'POST', url: '/v2/account/session-drafts/mutate',
                payload: { address, expectedRevision: 'absent', content: successorContent },
            });
            expect(created.statusCode).toBe(200);
            expect(created.json()).toMatchObject({ status: 'updated', record: { revision: 0 } });
            const change = await db.accountChange.findFirst({
                where: { accountId: account.id, entityId: `session-draft:new-session/${address.draftId}` },
            });
            expect(change?.hint).toMatchObject({ v: 2, sessionDraftV2: true, address });
            expect(SessionDraftChangeHintV1Schema.safeParse(change?.hint).success).toBe(false);
            expect(emitEphemeral.mock.calls.at(-1)?.[0].payload.type).toBe(SESSION_DRAFT_V2_SOCKET_EVENT);

            const read = await app.inject({ method: 'POST', url: '/v1/account/session-drafts/read', payload: { address } });
            expect(read.statusCode).toBe(409);
            expect(read.json()).toEqual({ error: 'session_draft_epoch_unavailable' });
            const list = await app.inject({ method: 'POST', url: '/v1/account/session-drafts/list', payload: { limit: 1 } });
            expect(list.statusCode).toBe(200);
            expect(list.json()).toMatchObject({ items: [{ address: siblingAddress }] });
            expect(list.json().nextAfter).toBeUndefined();
            for (const expectedRevision of ['absent', 0] as const) {
                const rewrite = await app.inject({
                    method: 'POST', url: '/v1/account/session-drafts/mutate',
                    payload: { address, expectedRevision, content: legacyContent },
                });
                expect(rewrite.statusCode).toBe(409);
                expect(rewrite.json()).toEqual({ error: 'session_draft_epoch_unavailable' });
            }
            const staleDelete = await app.inject({
                method: 'POST', url: '/v1/account/session-drafts/mutate',
                payload: { address, expectedRevision: 'absent', content: null },
            });
            expect(staleDelete.statusCode).toBe(409);
            expect(staleDelete.json()).toEqual({ error: 'session_draft_epoch_unavailable' });
            expect(await inTx((tx) => migrateNewSessionDraftsForAccountModeInTx(tx, {
                accountId: account.id, toMode: 'e2ee', directive: { items: [
                    { address, expectedRevision: 0, content: { t: 'encrypted', c: 'lossy-legacy-migration' } },
                    { address: siblingAddress, expectedRevision: 0, content: { t: 'encrypted', c: 'sibling' } },
                ] },
            }))).toEqual({ status: 'requires_upgrade' });
            const current = await app.inject({ method: 'POST', url: '/v2/account/session-drafts/read', payload: { address } });
            expect(current.json()).toMatchObject({ status: 'present', record: { revision: 0, content: successorContent } });
            const removed = await app.inject({
                method: 'POST', url: '/v1/account/session-drafts/mutate',
                payload: { address, expectedRevision: 0, content: null },
            });
            expect(removed.statusCode).toBe(200);
            expect(removed.json()).toMatchObject({ status: 'updated', record: { content: null, revision: 1 } });
        } finally {
            await app.close();
        }
    });

    it.each(['plain', 'e2ee'] as const)('migrates successor newSession drafts through the capable directive and exact replay (%s)', async (toMode) => {
        const account = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: toMode === 'plain' ? 'e2ee' : 'plain' } });
        const address = { kind: 'newSession' as const, draftId: randomUUID() };
        const plain = {
            t: 'plain' as const,
            v: { v: 2 as const, address, document: {
                ...plainContent(address).v.document, v: 2 as const,
                target: { kind: 'newSession' as const, authoring: {
                    executionTarget: { mutationId, value: {
                        kind: 'temporary_computer', serverId: 'home-a', artifactTarget: 'linux-x64', workspace: { kind: 'endpoint_home' },
                    } },
                } },
            } },
        };
        const encrypted = { t: 'encrypted' as const, v: 2 as const, c: 'successor-ciphertext' };
        const source = toMode === 'plain' ? encrypted : plain;
        const content = toMode === 'plain' ? plain : encrypted;
        await mutateSessionDraft({ accountId: account.id, address, expectedRevision: 'absent', content: source });
        const directive = { v: 2 as const, items: [{ address, expectedRevision: 0, content }] };
        const result = await inTx((tx) => migrateNewSessionDraftsForAccountModeInTx(tx, { accountId: account.id, toMode, directive }));
        expect(result).toMatchObject({ status: 'applied', records: [{ address, revision: 1, content }] });
        const replay = await inTx((tx) => matchNewSessionDraftsAccountMigrationPostStateInTx(tx, { accountId: account.id, toMode, directive }));
        expect(replay).toMatchObject({ status: 'matched', records: [{ address, revision: 1, content }] });
        expect(await inTx((tx) => matchNewSessionDraftsAccountMigrationPostStateInTx(tx, {
            accountId: account.id, toMode, directive: { ...directive, items: [{ ...directive.items[0]!, expectedRevision: 1 }] },
        }))).toEqual({ status: 'mismatch' });
    });

    it('owns create, conflict, tombstone, recreate, exact read and active-only paging over UserKVStore', async () => {
        const account = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const address = { kind: 'newSession' as const, draftId: randomUUID() };

        expect(await mutateSessionDraft({ accountId: account.id, address, expectedRevision: 'absent', content: plainContent(address) }))
            .toMatchObject({ status: 'updated', record: { revision: 0 } });
        expect(await mutateSessionDraft({ accountId: account.id, address, expectedRevision: 'absent', content: plainContent(address) }))
            .toMatchObject({ status: 'conflict', current: { revision: 0 } });
        expect(await mutateSessionDraft({ accountId: account.id, address, expectedRevision: 0, content: null }))
            .toMatchObject({ status: 'updated', record: { revision: 1, content: null } });
        expect(await readSessionDraft({ accountId: account.id, address }))
            .toMatchObject({ status: 'deleted', record: { revision: 1 } });
        expect((await listSessionDrafts({ accountId: account.id, limit: 10 })).items).toEqual([]);
        expect(await mutateSessionDraft({ accountId: account.id, address, expectedRevision: 1, content: plainContent(address) }))
            .toMatchObject({ status: 'updated', record: { revision: 2 } });

        expect(await db.accountChange.findFirst({ where: { accountId: account.id, kind: 'account' } })).toMatchObject({
            entityId: expect.stringContaining('session-draft:new-session/'),
            hint: expect.objectContaining({ sessionDraft: true, revision: 2, status: 'present' }),
        });
        expect(emitEphemeral).toHaveBeenCalledTimes(3);
    });

    it('keeps reserved rows unreachable through generic KV', async () => {
        const account = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const address = { kind: 'newSession' as const, draftId: randomUUID() };
        await mutateSessionDraft({ accountId: account.id, address, expectedRevision: 'absent', content: plainContent(address) });
        await expect(kvGet({ uid: account.id }, `${ACCOUNT_SESSION_DRAFT_KV_PREFIX}new-session/${address.draftId}`))
            .rejects.toBeInstanceOf(AccountScopedKvReservedKeyError);
    });

    it('rejects inaccessible Sessions, wrong modes, and substituted plain addresses', async () => {
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const other = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const session = await db.session.create({
            data: { accountId: owner.id, tag: `s-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' },
        });
        const address = { kind: 'session' as const, sessionId: session.id };

        expect(await mutateSessionDraft({ accountId: other.id, address, expectedRevision: 'absent', content: plainContent(address) }))
            .toEqual({ status: 'sessionUnavailable' });
        expect(await mutateSessionDraft({
            accountId: owner.id,
            address,
            expectedRevision: 'absent',
            content: { t: 'encrypted', c: 'opaque' },
        })).toEqual({ status: 'invalidContentMode' });
        expect(await mutateSessionDraft({
            accountId: owner.id,
            address,
            expectedRevision: 'absent',
            content: plainContent({ kind: 'session', sessionId: `${session.id}-other` }),
        })).toEqual({ status: 'invalidAddressBinding' });
    });

    it('hides a private draft and refuses writes when its shared Session loses publication or access', async () => {
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const recipient = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const session = await db.session.create({ data: { accountId: owner.id, tag: `s-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' } });
        const share = await db.sessionGrant.create({ data: { principalKind: 'account', sessionId: session.id, accountId: recipient.id, createdByAccountId: owner.id, accessLevel: 'view' } });
        const address = { kind: 'session' as const, sessionId: session.id };
        expect(await mutateSessionDraft({ accountId: recipient.id, address, expectedRevision: 'absent', content: plainContent(address) })).toMatchObject({ status: 'updated' });
        await db.session.update({ where: { id: session.id }, data: { currentStorageState: 'legacy_external_unknown' } });
        expect((await listSessionDrafts({ accountId: recipient.id, limit: 10 })).items).toEqual([]);
        expect(await readSessionDraft({ accountId: recipient.id, address })).toEqual({ status: 'absent' });
        expect(await mutateSessionDraft({ accountId: recipient.id, address, expectedRevision: 0, content: null })).toEqual({ status: 'sessionUnavailable' });
        await db.session.update({ where: { id: session.id }, data: { currentStorageState: 'hosted' } });
        await db.sessionGrant.delete({ where: { principalKind: 'account', id: share.id } });
        expect((await listSessionDrafts({ accountId: recipient.id, limit: 10 })).items).toEqual([]);
        expect(await readSessionDraft({ accountId: recipient.id, address })).toEqual({ status: 'absent' });
    });

    it('CAS-tombstones an existing Session draft in a lifecycle transaction', async () => {
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const session = await db.session.create({
            data: { accountId: owner.id, tag: `s-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' },
        });
        const address = { kind: 'session' as const, sessionId: session.id };
        await mutateSessionDraft({ accountId: owner.id, address, expectedRevision: 'absent', content: plainContent(address) });
        emitEphemeral.mockClear();
        expect(await inTx((tx) => tombstoneSessionDraftForLifecycleInTx(tx, {
            accountId: owner.id,
            sessionId: session.id,
        }))).toBe(true);
        expect(await readSessionDraft({ accountId: owner.id, address }))
            .toMatchObject({ status: 'deleted', record: { revision: 1 } });
        expect(emitEphemeral).toHaveBeenCalledTimes(1);
    });

    it('atomically migrates complete new-session coverage and excludes Session-owned drafts', async () => {
        const account = await db.account.create({
            data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' },
        });
        const newAddress = { kind: 'newSession' as const, draftId: randomUUID() };
        await mutateSessionDraft({
            accountId: account.id,
            address: newAddress,
            expectedRevision: 'absent',
            content: plainContent(newAddress),
        });
        const session = await db.session.create({
            data: { accountId: account.id, tag: `s-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' },
        });
        const sessionAddresses = [
            { kind: 'session', sessionId: session.id },
            { kind: 'run', sessionId: session.id, runId: 'run-a' },
        ] as const;
        for (const address of sessionAddresses) {
            expect(await mutateSessionDraft({
                accountId: account.id, address, expectedRevision: 'absent', content: plainContentV2(address),
            })).toMatchObject({ status: 'updated' });
        }

        expect(await inTx((tx) => migrateNewSessionDraftsForAccountModeInTx(tx, {
            accountId: account.id,
            toMode: 'e2ee',
            directive: {
                items: [{
                    address: newAddress,
                    expectedRevision: 0,
                    content: { t: 'encrypted', c: 'migrated-new-session-draft' },
                }],
            },
        }))).toMatchObject({
            status: 'applied',
            records: [{ address: newAddress, revision: 1 }],
        });
        expect(await readSessionDraft({ accountId: account.id, address: newAddress }))
            .toMatchObject({ record: { revision: 1, content: { t: 'encrypted' } } });
        for (const address of sessionAddresses) {
            expect(await readSessionDraft({ accountId: account.id, address }))
                .toMatchObject({ record: { revision: 0, content: plainContentV2(address) } });
        }
        expect(await inTx((tx) => matchNewSessionDraftsAccountMigrationPostStateInTx(tx, {
            accountId: account.id,
            toMode: 'e2ee',
            directive: {
                items: [{
                    address: newAddress,
                    expectedRevision: 0,
                    content: { t: 'encrypted', c: 'migrated-new-session-draft' },
                }],
            },
        }))).toMatchObject({
            status: 'matched',
            records: [{ address: newAddress, revision: 1 }],
        });
        expect(await inTx((tx) => matchNewSessionDraftsAccountMigrationPostStateInTx(tx, {
            accountId: account.id,
            toMode: 'e2ee',
        }))).toEqual({ status: 'requires_upgrade' });
    });

    it('fails closed on omitted, incomplete, stale, or address-substituted Account migration coverage', async () => {
        const account = await db.account.create({
            data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' },
        });
        const addressA = { kind: 'newSession' as const, draftId: randomUUID() };
        const addressB = { kind: 'newSession' as const, draftId: randomUUID() };
        await mutateSessionDraft({ accountId: account.id, address: addressA, expectedRevision: 'absent', content: plainContent(addressA) });
        await mutateSessionDraft({ accountId: account.id, address: addressB, expectedRevision: 'absent', content: plainContent(addressB) });

        expect(await inTx((tx) => migrateNewSessionDraftsForAccountModeInTx(tx, {
            accountId: account.id,
            toMode: 'plain',
        }))).toEqual({ status: 'requires_upgrade' });
        expect(await inTx((tx) => migrateNewSessionDraftsForAccountModeInTx(tx, {
            accountId: account.id,
            toMode: 'plain',
            directive: { items: [{ address: addressA, expectedRevision: 0, content: plainContent(addressA) }] },
        }))).toEqual({ status: 'migration_incomplete' });
        expect(await inTx((tx) => migrateNewSessionDraftsForAccountModeInTx(tx, {
            accountId: account.id,
            toMode: 'plain',
            directive: { items: [
                { address: addressA, expectedRevision: 9, content: plainContent(addressA) },
                { address: addressB, expectedRevision: 0, content: plainContent(addressB) },
            ] },
        }))).toMatchObject({ status: 'source_mismatch' });
        expect(await inTx((tx) => migrateNewSessionDraftsForAccountModeInTx(tx, {
            accountId: account.id,
            toMode: 'plain',
            directive: { items: [
                { address: addressA, expectedRevision: 0, content: plainContent(addressB) },
                { address: addressB, expectedRevision: 0, content: plainContent(addressB) },
            ] },
        }))).toEqual({ status: 'migration_incomplete' });
        expect(await readSessionDraft({ accountId: account.id, address: addressA }))
            .toMatchObject({ record: { revision: 0 } });
        expect(await readSessionDraft({ accountId: account.id, address: addressB }))
            .toMatchObject({ record: { revision: 0 } });
    });

    it('registers the authenticated typed route contract', async () => {
        const account = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const address = { kind: 'newSession' as const, draftId: randomUUID() };
        const app = Fastify({ logger: false });
        enableSchemaValidation(app);
        const typed = app.withTypeProvider<ZodTypeProvider>() as any;
        typed.decorate('authenticate', async (request: any) => {
            request.userId = account.id;
            request.authAuthority = 'present_user';
        });
        registerSessionDraftRoutes(typed);
        await app.ready();

        const mutate = await app.inject({
            method: 'POST',
            url: '/v1/account/session-drafts/mutate',
            payload: { address, expectedRevision: 'absent', content: plainContent(address) },
        });
        expect(mutate.statusCode).toBe(200);
        expect(mutate.json()).toMatchObject({ status: 'updated', record: { revision: 0 } });
        expect((await app.inject({
            method: 'POST',
            url: '/v1/account/session-drafts/list',
            payload: { limit: 10 },
        })).json().items).toHaveLength(1);
        await app.close();
    });

    it('serves run, discussion and new-discussion drafts from the same rows while V1 readers stay isolated', async () => {
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const session = await db.session.create({
            data: { accountId: owner.id, tag: `s-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' },
        });
        const sessionAddress = { kind: 'session' as const, sessionId: session.id };
        const runAddress = { kind: 'run' as const, sessionId: session.id, runId: `run-${randomUUID()}` };
        const discussionAddress = { kind: 'discussion' as const, discussionId: `d-${randomUUID()}` };
        const newDiscussionAddress = { kind: 'newDiscussion' as const };

        for (const address of [sessionAddress, runAddress, discussionAddress, newDiscussionAddress]) {
            expect(await mutateSessionDraft({
                accountId: owner.id,
                address,
                expectedRevision: 'absent',
                content: plainContentV2(address),
            })).toMatchObject({ status: 'updated', record: { revision: 0 } });
        }

        expect(await readSessionDraft({ accountId: owner.id, address: runAddress }))
            .toMatchObject({ status: 'present', record: { address: runAddress } });

        const v1List = await listSessionDrafts({ accountId: owner.id, limit: 10 });
        expect(v1List.items.map((item) => item.address)).toEqual([sessionAddress]);
        expect(v1List.nextAfter).toBeUndefined();

        const v2List = SessionDraftListResponseV2Schema.parse(
            await listSessionDrafts({ accountId: owner.id, limit: 10, epoch: 'v2' }),
        );
        expect(v2List.items.map((item) => item.address)).toEqual(expect.arrayContaining([
            sessionAddress,
            runAddress,
            discussionAddress,
            newDiscussionAddress,
        ]));
        expect(v2List.items).toHaveLength(4);

        const selected = await listSessionDrafts({
            accountId: owner.id,
            limit: 10,
            epoch: 'v2',
            addressKinds: ['run', 'newDiscussion'],
        });
        expect(selected.items.map((item) => item.address)).toEqual(expect.arrayContaining([
            runAddress,
            newDiscussionAddress,
        ]));
        expect(selected.items).toHaveLength(2);
    });

    it('keeps V1 paging cursors on V1 addresses when V2 rows sort between them', async () => {
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const sessions = [];
        for (let index = 0; index < 3; index += 1) {
            sessions.push(await db.session.create({
                data: { accountId: owner.id, tag: `s-${index}-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' },
            }));
        }
        for (const session of sessions) {
            const sessionAddress = { kind: 'session' as const, sessionId: session.id };
            const runAddress = { kind: 'run' as const, sessionId: session.id, runId: 'r1' };
            await mutateSessionDraft({ accountId: owner.id, address: sessionAddress, expectedRevision: 'absent', content: plainContentV2(sessionAddress) });
            await mutateSessionDraft({ accountId: owner.id, address: runAddress, expectedRevision: 'absent', content: plainContentV2(runAddress) });
        }

        const first = await listSessionDrafts({ accountId: owner.id, limit: 2 });
        expect(first.items).toHaveLength(2);
        expect(first.items.every((item) => item.address.kind === 'session')).toBe(true);
        expect(first.nextAfter).toMatch(/^session\/[^/]+$/);
        const second = await listSessionDrafts({ accountId: owner.id, limit: 2, after: first.nextAfter });
        expect(second.items).toHaveLength(1);
        expect(second.items[0]!.address.kind).toBe('session');
        expect(second.nextAfter).toBeUndefined();
    });

    it('publishes V2-only hints and events that no released V1 reader can parse', async () => {
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const session = await db.session.create({
            data: { accountId: owner.id, tag: `s-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' },
        });
        const runAddress = { kind: 'run' as const, sessionId: session.id, runId: 'r1' };
        emitEphemeral.mockClear();
        await mutateSessionDraft({
            accountId: owner.id,
            address: runAddress,
            expectedRevision: 'absent',
            content: plainContentV2(runAddress),
        });

        const change = await db.accountChange.findFirst({ where: { accountId: owner.id, kind: 'account' } });
        expect(change).toMatchObject({
            entityId: `session-draft:session/${session.id}/run/r1`,
            hint: expect.objectContaining({ v: 2, sessionDraftV2: true, revision: 0, status: 'present' }),
        });
        expect(SessionDraftChangeHintV1Schema.safeParse(change!.hint).success).toBe(false);
        expect(emitEphemeral).toHaveBeenCalledTimes(1);
        expect(emitEphemeral.mock.calls[0]![0].payload).toMatchObject({
            type: SESSION_DRAFT_V2_SOCKET_EVENT,
            sessionDraftV2: true,
        });
        expect(emitEphemeral.mock.calls[0]![0].recipientFilter).toEqual({
            type: 'all-interested-in-session',
            sessionId: session.id,
        });
    });

    it.each(['team', 'group'] as const)('uses current %s access for private V2 drafts and rejects revoked membership', async (grantKind) => {
        harness.resetEnv({
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
        });
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const actor = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const session = await db.session.create({ data: {
            accountId: owner.id, tag: randomUUID(), metadata: '{}', encryptionMode: 'plain',
        } });
        const team = await db.team.create({ data: { name: 'Draft access' } });
        const membership = await db.teamMembership.create({ data: {
            teamId: team.id, accountId: actor.id, role: grantKind === 'group' ? 'guest' : 'member',
        } });
        if (grantKind === 'team') {
            await db.sessionGrant.create({ data: { principalKind: 'team', teamId: team.id, sessionId: session.id, effectiveAt: new Date() } });
        } else {
            const group = await db.teamGroup.create({ data: { teamId: team.id, name: storedPlainPrivateLabel('Authors') } });
            await db.teamGroupMembership.create({ data: {
                teamId: team.id, teamGroupId: group.id, teamMembershipId: membership.id, nativeContribution: true,
            } });
            await db.sessionGrant.create({ data: { principalKind: 'group', teamGroupId: group.id, sessionId: session.id, effectiveAt: new Date() } });
        }
        const address = { kind: 'run' as const, sessionId: session.id, runId: 'run-a' };
        expect(await mutateSessionDraft({
            accountId: actor.id, address, expectedRevision: 'absent', content: plainContentV2(address),
        })).toMatchObject({ status: 'updated', record: { revision: 0 } });
        expect(await readSessionDraft({ accountId: actor.id, address })).toMatchObject({ status: 'present' });
        expect((await listSessionDrafts({ accountId: actor.id, epoch: 'v2' })).items.map(item => item.address))
            .toContainEqual(address);
        expect(await readSessionDraft({ accountId: owner.id, address })).toEqual({ status: 'absent' });
        await db.teamMembership.delete({ where: { id: membership.id } });
        expect(await readSessionDraft({ accountId: actor.id, address })).toEqual({ status: 'absent' });
        expect(await mutateSessionDraft({
            accountId: actor.id, address, expectedRevision: 0, content: null,
        })).toEqual({ status: 'sessionUnavailable' });
    });

    it('qualifies restricted Team draft read, list, and mutation with the exact credential', async () => {
        harness.resetEnv({
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
            HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED: '1',
        });
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        // `key_challenge` is a keyed factor, so only an e2ee Account can hold it
        // (`effectiveAccountLoginMethods` matches the Account's own mode). A plain
        // actor could never satisfy this Team, which is not what is under test.
        const actor = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'e2ee' } });
        const session = await db.session.create({ data: { accountId: owner.id, tag: randomUUID(), metadata: '{}', encryptionMode: 'plain' } });
        const team = await db.team.create({ data: {
            name: 'Restricted drafts',
            authenticationPolicy: { v: 1, mode: 'restricted', accepted: [{ kind: 'home_method', methodId: 'key_challenge' }] },
        } });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: actor.id, role: 'member' } });
        await db.sessionGrant.create({ data: { principalKind: 'team', teamId: team.id, sessionId: session.id, effectiveAt: new Date() } });
        const address = { kind: 'run' as const, sessionId: session.id, runId: 'qualified-run' };
        const authentication = {
            env: process.env,
            authority: 'present_user' as const,
            authenticationEvidence: [{ kind: 'home_method' as const, methodId: 'key_challenge' }],
        };
        expect(await mutateSessionDraft({
            accountId: actor.id,
            address,
            expectedRevision: 'absent',
            content: plainContentV2(address),
            authentication: { ...authentication, authenticationEvidence: [] },
        })).toEqual({ status: 'sessionUnavailable' });
        expect(await mutateSessionDraft({
            accountId: actor.id,
            address,
            expectedRevision: 'absent',
            content: plainContentV2(address),
            authentication,
        })).toMatchObject({ status: 'updated' });
        expect(await readSessionDraft({ accountId: actor.id, address, authentication })).toMatchObject({ status: 'present' });
        expect((await listSessionDrafts({ accountId: actor.id, epoch: 'v2', authentication })).items.map(item => item.address))
            .toContainEqual(address);
        expect(await readSessionDraft({
            accountId: actor.id,
            address,
            authentication: { ...authentication, authenticationEvidence: [] },
        })).toEqual({ status: 'absent' });
    });

    it('qualifies each granting Team separately so one satisfied credential cannot list another restricted Team draft', async () => {
        harness.resetEnv({
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
            HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED: '1',
        });
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        // `key_challenge` is a keyed factor, so only an e2ee Account can hold it
        // (`effectiveAccountLoginMethods` matches the Account's own mode). A plain
        // actor could never satisfy this Team, which is not what is under test.
        const actor = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'e2ee' } });
        const createGrantedSession = async (team: { id: string }) => {
            const session = await db.session.create({ data: {
                accountId: owner.id, tag: randomUUID(), metadata: '{}', encryptionMode: 'plain',
            } });
            await db.teamMembership.create({ data: { teamId: team.id, accountId: actor.id, role: 'member' } });
            await db.sessionGrant.create({ data: { principalKind: 'team', teamId: team.id, sessionId: session.id, effectiveAt: new Date() } });
            return session;
        };
        const openTeam = await db.team.create({ data: { name: 'Open drafts' } });
        const restrictedTeam = await db.team.create({ data: {
            name: 'Restricted drafts',
            authenticationPolicy: { v: 1, mode: 'restricted', accepted: [{ kind: 'home_method', methodId: 'key_challenge' }] },
        } });
        const openSession = await createGrantedSession(openTeam);
        const restrictedSession = await createGrantedSession(restrictedTeam);
        const openAddress = { kind: 'run' as const, sessionId: openSession.id, runId: 'open-run' };
        const restrictedAddress = { kind: 'run' as const, sessionId: restrictedSession.id, runId: 'restricted-run' };
        const qualified = {
            env: process.env,
            authority: 'present_user' as const,
            authenticationEvidence: [{ kind: 'home_method' as const, methodId: 'key_challenge' }],
        };
        const unqualified = { ...qualified, authenticationEvidence: [] };

        for (const address of [openAddress, restrictedAddress]) {
            expect(await mutateSessionDraft({
                accountId: actor.id, address, expectedRevision: 'absent',
                content: plainContentV2(address), authentication: qualified,
            })).toMatchObject({ status: 'updated' });
        }
        // The open Team stays satisfied without the restricted credential, so a
        // per-Team decision must still withhold the restricted Team's draft
        // rather than admitting every Team once any one of them qualifies.
        expect((await listSessionDrafts({ accountId: actor.id, epoch: 'v2', authentication: unqualified })).items
            .map(item => item.address)).toEqual([openAddress]);
        expect(await readSessionDraft({ accountId: actor.id, address: restrictedAddress, authentication: unqualified }))
            .toEqual({ status: 'absent' });
        expect(await mutateSessionDraft({
            accountId: actor.id, address: restrictedAddress, expectedRevision: 0,
            content: null, authentication: unqualified,
        })).toEqual({ status: 'sessionUnavailable' });

        expect((await listSessionDrafts({ accountId: actor.id, epoch: 'v2', authentication: qualified })).items
            .map(item => item.address)).toEqual(expect.arrayContaining([openAddress, restrictedAddress]));
    });

    it('binds a run draft payload to its own run and refuses inaccessible V2 Sessions', async () => {
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const other = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const session = await db.session.create({
            data: { accountId: owner.id, tag: `s-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' },
        });
        const runAddress = { kind: 'run' as const, sessionId: session.id, runId: 'r1' };

        expect(await mutateSessionDraft({
            accountId: owner.id,
            address: runAddress,
            expectedRevision: 'absent',
            content: plainContentV2({ kind: 'run', sessionId: session.id, runId: 'r2' }),
        })).toEqual({ status: 'invalidAddressBinding' });
        expect(await mutateSessionDraft({
            accountId: owner.id,
            address: runAddress,
            expectedRevision: 'absent',
            content: { t: 'encrypted', c: 'opaque' },
        })).toEqual({ status: 'invalidContentMode' });
        expect(await mutateSessionDraft({
            accountId: other.id,
            address: runAddress,
            expectedRevision: 'absent',
            content: plainContentV2(runAddress),
        })).toEqual({ status: 'sessionUnavailable' });
        expect(await readSessionDraft({ accountId: other.id, address: runAddress })).toEqual({ status: 'absent' });
    });

    it('refuses an unrepresentable V2 address instead of truncating it into another row', async () => {
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const session = await db.session.create({
            data: { accountId: owner.id, tag: `s-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' },
        });
        const runAddress = { kind: 'run' as const, sessionId: session.id, runId: 'r'.repeat(191) };
        expect(await mutateSessionDraft({
            accountId: owner.id,
            address: runAddress,
            expectedRevision: 'absent',
            content: plainContentV2(runAddress),
        })).toEqual({ status: 'sessionUnavailable' });
        expect(await readSessionDraft({ accountId: owner.id, address: runAddress })).toEqual({ status: 'absent' });
    });

    it('tombstones every V2 address of the deleted Session without touching a sibling Session prefix', async () => {
        const owner = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const session = await db.session.create({
            data: { accountId: owner.id, tag: `s-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' },
        });
        const sibling = await db.session.create({
            data: { accountId: owner.id, tag: `s-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' },
        });
        const addresses = [
            { kind: 'session' as const, sessionId: session.id },
            { kind: 'run' as const, sessionId: session.id, runId: 'r1' },
        ];
        const accountAddresses = [
            { kind: 'discussion' as const, discussionId: 'd1' },
            { kind: 'newDiscussion' as const },
        ];
        const siblingAddress = { kind: 'run' as const, sessionId: sibling.id, runId: 'r1' };
        for (const address of [...addresses, ...accountAddresses, siblingAddress]) {
            await mutateSessionDraft({ accountId: owner.id, address, expectedRevision: 'absent', content: plainContentV2(address) });
        }

        expect(await inTx((tx) => tombstoneSessionDraftForLifecycleInTx(tx, {
            accountId: owner.id,
            sessionId: session.id,
        }))).toBe(true);
        for (const address of addresses) {
            expect(await readSessionDraft({ accountId: owner.id, address }))
                .toMatchObject({ status: 'deleted', record: { revision: 1 } });
        }
        expect(await readSessionDraft({ accountId: owner.id, address: siblingAddress }))
            .toMatchObject({ status: 'present', record: { revision: 0 } });
        for (const address of accountAddresses) {
            expect(await readSessionDraft({ accountId: owner.id, address }))
                .toMatchObject({ status: 'present', record: { address, revision: 0 } });
        }
    });

    it('registers the V2 route epoch and keeps V2 addresses unrepresentable on V1 routes', async () => {
        const account = await db.account.create({ data: { publicKey: `pk-${randomUUID()}`, encryptionMode: 'plain' } });
        const session = await db.session.create({
            data: { accountId: account.id, tag: `s-${randomUUID()}`, metadata: '{}', encryptionMode: 'plain' },
        });
        const runAddress = { kind: 'run' as const, sessionId: session.id, runId: 'r1' };
        const app = Fastify({ logger: false });
        enableSchemaValidation(app);
        const typed = app.withTypeProvider<ZodTypeProvider>() as any;
        typed.decorate('authenticate', async (request: any) => {
            request.userId = account.id;
            request.authAuthority = 'present_user';
        });
        registerSessionDraftRoutes(typed);
        await app.ready();

        const v1Mutate = await app.inject({
            method: 'POST',
            url: '/v1/account/session-drafts/mutate',
            payload: { address: runAddress, expectedRevision: 'absent', content: plainContentV2(runAddress) },
        });
        expect(v1Mutate.statusCode).not.toBe(200);
        expect(await readSessionDraft({ accountId: account.id, address: runAddress }))
            .toEqual({ status: 'absent' });

        const v2Mutate = await app.inject({
            method: 'POST',
            url: '/v2/account/session-drafts/mutate',
            payload: { address: runAddress, expectedRevision: 'absent', content: plainContentV2(runAddress) },
        });
        expect(v2Mutate.statusCode).toBe(200);
        expect(v2Mutate.json()).toMatchObject({ status: 'updated', record: { revision: 0 } });
        expect((await app.inject({
            method: 'POST',
            url: '/v2/account/session-drafts/read',
            payload: { address: runAddress },
        })).json()).toMatchObject({ status: 'present' });
        expect((await app.inject({
            method: 'POST',
            url: '/v2/account/session-drafts/list',
            payload: { limit: 10, addressKinds: ['run'] },
        })).json().items).toHaveLength(1);
        expect((await app.inject({
            method: 'POST',
            url: '/v1/account/session-drafts/list',
            payload: { limit: 10 },
        })).json().items).toEqual([]);
        await app.close();
    });
});
