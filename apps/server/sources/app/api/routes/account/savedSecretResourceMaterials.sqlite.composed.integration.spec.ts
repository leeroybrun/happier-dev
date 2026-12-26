import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
    AIBackendProfileSchema,
    ENCRYPTED_DATA_KEY_ENVELOPE_V1_BYTES,
    DEFAULT_PROVIDER_SETTINGS_V1,
    formatSharedSavedSecretRefV1,
    promotePersonalSavedSecretReference,
    sealSavedSecretResourceStoredContentV1,
    ProviderSettingsV1Schema,
    SavedSecretResourceMaterialsResponseV1Schema,
    SharedSavedSecretListOutputV1Schema,
    SharedSavedSecretPromoteInputV1Schema,
    VoiceCredentialBindingIdentityV1Schema,
} from "@happier-dev/protocol";
import pino from "pino";
import tweetnacl from "tweetnacl";
import { savedSecretDisclosureActivityEntityIdV1 } from "@happier-dev/protocol/account/settings/savedSecretReferenceV1";
import { createAuthenticatedTestApp } from "@/app/api/testkit/sqliteFastify";
import { homeDomainActionPathForMethod } from "@/app/api/routes/actions/homeDomainActionRoute";
import { hashPasswordMaterial } from "@/app/auth/password/passwordMaterialVerifier";
import {
    createSavedSecretResourceInTx,
    promoteSavedSecretResourceInTx,
    readOwnedHostedCredentialPinInTx,
    setSavedSecretResourceGrantsInTx,
} from "@/app/account/savedSecrets/savedSecretResourceService";
import { HAPPIER_CLOUD_TERMS_VERSION } from "@happier-dev/protocol/auth/hostedTermsAcceptance";
import { db } from "@/storage/db";
import { inTx } from "@/storage/inTx";
import { createLightSqliteHarness, type LightSqliteHarness } from "@/testkit/lightSqliteHarness";
import { observeSqliteRequests } from "@/testkit/observeSqliteRequests";
import { createSavedSecretWriteRecipient, SAVED_SECRET_FIXTURE_DATA_KEY } from "@/testkit/savedSecretWriteRecipient";
import { createRotatedE2eeAccount } from "@/testkit/rotatedAccount";
import { readCurrentAccountResourceRecipientsInTx } from "@/app/encryption/accountContentKeyAdmission";
import { sealAccountRecipientDataKey } from "@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1";
import { savedSecretMaterialsPredecessorReadV1 } from "@happier-dev/protocol/account/settings/savedSecretCatalogV1";
import { registerSavedSecretResourceRoutes } from "./registerSavedSecretResourceRoutes";
import { registerAccountEncryptionRoutes } from "./registerAccountEncryptionRoutes";
import { registerAccountSettingsRoutes } from "./registerAccountSettingsRoutes";
import { registerAccountSettingsHistoryRoutes } from "./registerAccountSettingsHistoryRoutes";
import { registerConnectedAccountConfigurationRowsRoutes } from "@/app/account/connectedAccounts/registerConfigurationRowsRoutes";
import { registerPromptLibraryRoutes } from "@/app/account/prompts/registerPromptLibraryRoutes";
import { accountSettingsSnapshotToContent } from "@/app/accountSettings/accountSettingsHistoryContent";
import type { PromptLibraryCatalogSnapshotV1 } from '@happier-dev/protocol/prompts/library/promptLibraryCatalogV1';
import { readProfileReferenceGuardInTx } from '@/app/account/profiles/profileRows';
import type { FastifyRequest } from "fastify";
import { sealPromptLibraryContentV1, PromptLibraryRowReadResponseV1Schema } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { RegistrySourcesRecordV1Schema } from '@happier-dev/protocol/registries';
import { deriveSavedSecretImportResourceIdV1 } from '@happier-dev/protocol/account/settings/savedSecretMutationOwner';
import { mutatePromptLibraryRowInTx, readPromptLibraryRowInTx } from '@/app/account/prompts/promptLibraryRows';

async function importCliTestModule<T>(specifier: string): Promise<T> {
    // This composition deliberately crosses the server/CLI workspace boundary.
    // Keep server compilation rooted locally while Vitest loads the real consumers.
    return import(specifier) as Promise<T>;
}

function sealTestResource(resourceId: string) {
    return sealSavedSecretResourceStoredContentV1({
        resourceId,
        mode: "e2ee",
        resourceDataKey: SAVED_SECRET_FIXTURE_DATA_KEY,
        content: { v: 1, name: "Shared token", kind: "token", value: "secret-value" },
        randomBytes: (length) => new Uint8Array(length).fill(8),
    });
}

describe("Saved Secret material route (SQLite integration)", () => {
    let harness: LightSqliteHarness;

    beforeAll(async () => {
        harness = await createLightSqliteHarness({
            tempDirPrefix: "happier-saved-secret-material-route-",
            env: { HAPPIER_FEATURE_TEAMS__ENABLED: "1" },
            initEncrypt: true,
        });
    }, 180_000);

    afterEach(async () => {
        harness.resetEnv();
        await harness.resetDbTables([
            () => db.accountChange.deleteMany(),
            () => db.teamCredentialActivityEvent.deleteMany(),
            () => db.savedSecretResourceKeyEnvelope.deleteMany(),
            () => db.savedSecretGroupGrant.deleteMany(),
            () => db.savedSecretTeamGrant.deleteMany(),
            () => db.savedSecretAccountGrant.deleteMany(),
            () => db.savedSecretResource.deleteMany(),
            () => db.accountSettingsSnapshot.deleteMany(),
            () => db.teamGroupMembership.deleteMany(),
            () => db.teamGroup.deleteMany(),
            () => db.teamMembership.deleteMany(),
            () => db.team.deleteMany(),
            () => db.accountPasswordCredential.deleteMany(),
            () => db.accountIdentity.deleteMany(),
            () => db.managedMachine.deleteMany(),
            () => db.machine.deleteMany(),
            () => db.account.deleteMany(),
        ]);
    });

    afterAll(async () => harness.close());

    it('lets a grantee Reveal and Copy at the exact revision without management, and refuses the next read after withdrawal', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const recipient = await db.account.create({ data: { encryptionMode: 'plain' } });
        const outsider = await db.account.create({ data: { encryptionMode: 'plain' } });
        await db.userRelationship.create({ data: { fromUserId: owner.id, toUserId: recipient.id, status: 'friend' } });
        const resourceId = 'give-value-disclosure';
        expect(await inTx(tx => createSavedSecretResourceInTx(tx, {
            accountId: owner.id, resourceId, displayName: 'Shared login', kind: 'password', encryptionMode: 'plain',
            accountGrants: [recipient.id],
            storedContent: { t: 'plain', v: { v: 1, name: 'Shared login', kind: 'password', value: 'give-value-fixture-sentinel' } },
        }))).toMatchObject({ ok: true });
        let accountId = recipient.id;
        const app = createAuthenticatedTestApp();
        app.addHook('onRequest', async request => { request.headers['x-test-user-id'] = accountId; });
        registerSavedSecretResourceRoutes(app);
        const input = { ref: formatSharedSavedSecretRefV1(resourceId), expectedRevision: 1, deviceId: 'recipient-device' };
        const materialPath = `/v1/account/saved-secrets/resources/materials?resourceId=${resourceId}&expectedRevision=1`;
        const record = (outcome: string, historyEntryId?: string) => app.inject({ method: 'POST',
            url: '/v1/account/saved-secrets/resources/activity', payload: { ...input, outcome, ...(historyEntryId ? { historyEntryId } : {}) } });
        try {
            const requested = await record('requested');
            expect(requested.statusCode).toBe(200);
            expect(requested.body).not.toContain('give-value-fixture-sentinel');
            const historyEntryId = requested.json().historyEntryId;
            const material = await app.inject({ method: 'GET', url: materialPath });
            expect(material.statusCode).toBe(200);
            expect(material.json().resources[0]).toMatchObject({
                storedContent: { t: 'plain', v: { value: 'give-value-fixture-sentinel' } },
                entry: { capabilities: { reveal: true, manageAccess: false, rename: false, rotate: false, delete: false } },
            });
            expect((await record('displayed', historyEntryId)).statusCode).toBe(200);
            const copied = await app.inject({ method: 'POST', url: '/v1/account/saved-secrets/resources/activity/copy',
                payload: { ...input, historyEntryId, outcome: 'succeeded' } });
            expect(copied.statusCode).toBe(200);
            expect(copied.body).not.toContain('give-value-fixture-sentinel');
            const historyChanges = await db.accountChange.findMany({ where: { kind: 'account',
                entityId: savedSecretDisclosureActivityEntityIdV1(resourceId) }, select: { accountId: true } });
            expect(new Set(historyChanges.map(change => change.accountId))).toEqual(new Set([owner.id]));
            const managed = await app.inject({ method: 'GET', url: `${materialPath}&requireManage=true` });
            expect(managed.statusCode).toBe(403);
            expect((await app.inject({ method: 'POST', url: '/v1/account/saved-secrets/resources/activity/read', payload: { resourceId } })).statusCode).toBe(403);
            expect((await record('requested')).statusCode).toBe(200);
            const stale = await app.inject({ method: 'POST', url: '/v1/account/saved-secrets/resources/activity',
                payload: { ...input, expectedRevision: 2, outcome: 'requested' } });
            expect(stale.statusCode).toBe(409);
            accountId = outsider.id;
            expect((await record('requested')).statusCode).toBe(404);
            expect((await app.inject({ method: 'GET', url: materialPath })).body).not.toContain('give-value-fixture-sentinel');
            expect(await inTx(tx => setSavedSecretResourceGrantsInTx(tx, { accountId: owner.id, resourceId,
                expectedRevision: 1, accountGrants: [], teamGrants: [], groupGrants: [] }))).toMatchObject({ ok: true });
            accountId = recipient.id;
            expect((await record('requested')).statusCode).toBe(404);
            const withdrawn = await app.inject({ method: 'GET', url: materialPath });
            expect(withdrawn.body).not.toContain('give-value-fixture-sentinel');
        } finally { await app.close(); }
    });

    it('returns a predecessor envelope for an admitted exact Reveal', async () => {
        const owner = await createSavedSecretWriteRecipient(124);
        const resourceId = 'predecessor-reveal';
        let predecessorEnvelope = '';
        const recipient = await createRotatedE2eeAccount({ beforeRotation: async accountId => {
            const current = await inTx(async tx => (await readCurrentAccountResourceRecipientsInTx(tx, [accountId])).get(accountId));
            if (!current) throw new Error('Expected the signed binding before rotation');
            await db.userRelationship.create({ data: { fromUserId: owner.id, toUserId: accountId, status: 'friend' } });
            const wrapped = await sealAccountRecipientDataKey({ recipient: { kind: 'other', recipient: current.recipient },
                purpose: 'saved-secret', dataKey: SAVED_SECRET_FIXTURE_DATA_KEY, randomBytes: tweetnacl.randomBytes });
            predecessorEnvelope = wrapped.encryptedDataKey;
            const keyEnvelopes = [await owner.seal(), { recipientAccountId: accountId,
                encryptedDataKey: Buffer.from(wrapped.encryptedDataKey, 'base64'),
                recipientContentPublicKeyFingerprint: wrapped.recipientContentPublicKeyFingerprint }];
            expect(await inTx(tx => createSavedSecretResourceInTx(tx, {
                accountId: owner.id, resourceId, displayName: 'Shared token', kind: 'token', encryptionMode: 'e2ee',
                storedContent: sealTestResource(resourceId), accountGrants: [accountId], keyEnvelopes,
            }))).toMatchObject({ ok: true });
        } });
        const app = createAuthenticatedTestApp();
        registerSavedSecretResourceRoutes(app);
        const { headerName, headerValue } = savedSecretMaterialsPredecessorReadV1;
        const read = (expectedRevision: number, predecessor = false) => app.inject({ method: 'GET',
            url: `/v1/account/saved-secrets/resources/materials?resourceId=${resourceId}&expectedRevision=${expectedRevision}`,
            headers: { 'x-test-user-id': recipient.accountId, ...(predecessor ? { [headerName]: headerValue } : {}) } });
        try {
            const ordinary = await read(1, true);
            expect(ordinary.statusCode, ordinary.body).toBe(200);
            expect(ordinary.json().resources[0].recipientEnvelope?.encryptedDataKey === predecessorEnvelope).toBe(true);
            const catalog = await app.inject({ method: 'GET', url: homeDomainActionPathForMethod('secrets.shared.list', 'GET'),
                headers: { 'x-test-user-id': recipient.accountId } });
            expect(catalog.statusCode).toBe(200);
            expect(catalog.json().resources[0].capabilities).toMatchObject({ reveal: true, use: false });
            const current = await read(1);
            expect(current.statusCode).toBe(200);
            expect(current.json().resources[0].recipientEnvelope).toBeNull();
            expect((await read(2, true)).statusCode).toBe(409);
        } finally { await app.close(); }
    });

    it('returns only the selected reference batch while the unselected inventory stays complete, and drops a withdrawn grant at the next read', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const recipient = await db.account.create({ data: { encryptionMode: 'plain' } });
        await db.userRelationship.create({ data: { fromUserId: owner.id, toUserId: recipient.id, status: 'friend' } });
        const unrelated = Array.from({ length: 6 }, (_, index) => `batch-unrelated-${index}`);
        for (const resourceId of ['batch-a', 'batch-b', ...unrelated]) {
            expect(await inTx(tx => createSavedSecretResourceInTx(tx, {
                accountId: owner.id, resourceId, displayName: resourceId, kind: 'token', encryptionMode: 'plain',
                accountGrants: [recipient.id],
                storedContent: { t: 'plain', v: { v: 1, name: resourceId, kind: 'token', value: `${resourceId}-sentinel` } },
            }))).toMatchObject({ ok: true });
        }
        const app = createAuthenticatedTestApp();
        app.addHook('onRequest', async request => { request.headers['x-test-user-id'] = recipient.id; });
        registerSavedSecretResourceRoutes(app);
        const read = async (query: string) => {
            const response = await app.inject({ method: 'GET', url: `/v1/account/saved-secrets/resources/materials${query}` });
            expect(response.statusCode, response.body).toBe(200);
            return SavedSecretResourceMaterialsResponseV1Schema.parse(response.json()).resources
                .map(row => ('resourceId' in row ? row.resourceId : null)).sort();
        };
        try {
            expect(await read('?resourceIds=batch-a&resourceIds=batch-b')).toEqual(['batch-a', 'batch-b']);
            expect(await read('?resourceIds=batch-b')).toEqual(['batch-b']);
            expect(await read('')).toEqual(['batch-a', 'batch-b', ...unrelated].sort());
            expect(await inTx(tx => setSavedSecretResourceGrantsInTx(tx, { accountId: owner.id, resourceId: 'batch-a',
                expectedRevision: 1, accountGrants: [], teamGrants: [], groupGrants: [] }))).toMatchObject({ ok: true });
            expect(await read('?resourceIds=batch-a&resourceIds=batch-b')).toEqual(['batch-b']);
        } finally { await app.close(); }
    });

    it('selects one exact managed revision and refuses grantees without management', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const recipient = await db.account.create({ data: { encryptionMode: 'plain' } });
        await db.userRelationship.create({ data: { fromUserId: owner.id, toUserId: recipient.id, status: 'friend' } });
        for (const resourceId of ['managed-reveal', 'unrelated-reveal']) {
            expect(await inTx(tx => createSavedSecretResourceInTx(tx, {
                accountId: owner.id, resourceId, displayName: resourceId, kind: 'password', encryptionMode: 'plain',
                accountGrants: [recipient.id],
                storedContent: { t: 'plain', v: { v: 1, name: resourceId, kind: 'password', value: `${resourceId}-sentinel` } },
            }))).toMatchObject({ ok: true });
        }
        let accountId = owner.id;
        const app = createAuthenticatedTestApp();
        app.addHook('onRequest', async request => { request.headers['x-test-user-id'] = accountId; });
        registerSavedSecretResourceRoutes(app);
        try {
            const path = '/v1/account/saved-secrets/resources/materials?resourceId=managed-reveal&expectedRevision=1&requireManage=true';
            // R8: the qualified loader is the one resource decision for management and currentness.
            const resourceReads: string[] = [];
            const stopObserving = observeSqliteRequests({ before: request => {
                if (request.model === 'SavedSecretResource' && request.action.startsWith('find')) resourceReads.push(request.action);
            } });
            let current: Awaited<ReturnType<typeof app.inject>>;
            try {
                current = await app.inject({ method: 'GET', url: path });
                expect(current.statusCode).toBe(200);
                expect(resourceReads).toHaveLength(1);
                resourceReads.length = 0;
                accountId = recipient.id;
                const useCurrent = await app.inject({ method: 'GET', url: path.replace('&requireManage=true', '') });
                expect(useCurrent.statusCode).toBe(200);
                expect(resourceReads).toHaveLength(1);
                accountId = owner.id;
            } finally { stopObserving(); }
            expect(current.json().resources.map((row: { resourceId: string }) => row.resourceId)).toEqual(['managed-reveal']);
            expect(current.body).not.toContain('unrelated-reveal-sentinel');
            const stale = await app.inject({ method: 'GET', url: path.replace('expectedRevision=1', 'expectedRevision=2') });
            expect(stale.statusCode).toBe(409);
            expect(stale.json()).toEqual({ error: 'resource_changed' });
            accountId = recipient.id;
            const useOnly = await app.inject({ method: 'GET', url: path });
            expect(useOnly.statusCode).toBe(403);
            expect(useOnly.body).not.toContain('managed-reveal-sentinel');
        } finally { await app.close(); }
    });

    it('answers an unauthorized revision probe exactly like a nonexistent resource while owners keep currentness', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const stranger = await db.account.create({ data: { encryptionMode: 'plain' } });
        expect(await inTx(tx => createSavedSecretResourceInTx(tx, {
            accountId: owner.id, resourceId: 'probe-target', displayName: 'probe-target', kind: 'password', encryptionMode: 'plain',
            storedContent: { t: 'plain', v: { v: 1, name: 'probe-target', kind: 'password', value: 'probe-target-sentinel' } },
        }))).toMatchObject({ ok: true, value: { revision: 1 } });
        let accountId = stranger.id;
        const app = createAuthenticatedTestApp();
        app.addHook('onRequest', async request => { request.headers['x-test-user-id'] = accountId; });
        registerSavedSecretResourceRoutes(app);
        const probe = (resourceId: string, revision: number) => app.inject({ method: 'GET',
            url: `/v1/account/saved-secrets/resources/materials?resourceId=${resourceId}&expectedRevision=${revision}` });
        try {
            const probes = await Promise.all([probe('probe-target', 1), probe('probe-target', 2), probe('probe-missing', 1)]);
            const observed = probes.map(response => ({ status: response.statusCode, body: response.body }));
            expect(observed[0]).toEqual(observed[2]);
            expect(observed[1]).toEqual(observed[2]);
            expect(observed[2]).toEqual({ status: 404, body: JSON.stringify({ error: 'resource_not_found' }) });
            accountId = owner.id;
            const current = await probe('probe-target', 1);
            expect(current.statusCode).toBe(200);
            expect(current.json().resources.map((row: { resourceId: string }) => row.resourceId)).toEqual(['probe-target']);
            const stale = await probe('probe-target', 2);
            expect(stale.statusCode).toBe(409);
            expect(stale.json()).toEqual({ error: 'resource_changed' });
            expect((await probe('probe-missing', 1)).json()).toEqual({ error: 'resource_not_found' });
        } finally { await app.close(); }
    });

    it('answers no-access management probes like a missing resource and keeps forbidden for use-only recipients', async () => {
        Object.assign(process.env, { HAPPIER_FEATURE_AUTH_EMAIL_PASSWORD__ENABLED: '1',
            HAPPIER_FEATURE_E2EE__KEYLESS_ACCOUNTS_ENABLED: '1', HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional' });
        const emailPassword = { kind: 'home_method' as const, methodId: 'email_password' };
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const stranger = await db.account.create({ data: { encryptionMode: 'plain' } });
        const recipient = await db.account.create({ data: { encryptionMode: 'plain' } });
        const member = await db.account.create({ data: { encryptionMode: 'plain' } });
        await db.userRelationship.create({ data: { fromUserId: owner.id, toUserId: recipient.id, status: 'friend' } });
        const team = await db.team.create({ data: { name: 'Restricted audience',
            authenticationPolicy: { v: 1, mode: 'restricted', accepted: [emailPassword] } } });
        await db.teamMembership.createMany({ data: [
            { teamId: team.id, accountId: owner.id, role: 'owner' },
            { teamId: team.id, accountId: member.id, role: 'member' },
        ] });
        for (const accountId of [owner.id, member.id]) {
            await db.accountIdentity.create({ data: { accountId, provider: 'email', providerUserId: `${accountId}@example.test`, profile: {} } });
            await db.accountPasswordCredential.create({ data: { accountId, credential: { v: 1, kind: 'plain_password_hash',
                hash: await hashPasswordMaterial(new TextEncoder().encode(`${accountId} password factor`)) } } });
        }
        expect(await inTx(tx => createSavedSecretResourceInTx(tx, {
            accountId: owner.id, resourceId: 'managed-target', displayName: 'managed-target', kind: 'password', encryptionMode: 'plain',
            authentication: { env: process.env, authenticationAuthority: 'present_user', authenticationEvidence: [emailPassword] },
            accountGrants: [recipient.id], teamGrants: [team.id],
            storedContent: { t: 'plain', v: { v: 1, name: 'managed-target', kind: 'password', value: 'managed-target-sentinel' } },
        }))).toMatchObject({ ok: true, value: { revision: 1 } });
        let headers: Record<string, string> = {};
        const app = createAuthenticatedTestApp();
        app.addHook('onRequest', async request => { Object.assign(request.headers, headers); });
        registerSavedSecretResourceRoutes(app);
        const as = (accountId: string, evidence?: readonly unknown[]) => {
            headers = { 'x-test-user-id': accountId, ...(evidence ? { 'x-test-authentication-evidence': JSON.stringify(evidence) } : {}) };
        };
        const ask = async (resourceId: string) => {
            const responses = await Promise.all([
                app.inject({ method: 'GET', url: `/v1/account/saved-secrets/resources/envelope-census?resourceId=${resourceId}` }),
                app.inject({ method: 'GET', url: `/v1/account/saved-secrets/resources/materials?resourceId=${resourceId}&expectedRevision=1&requireManage=true` }),
                app.inject({ method: 'GET', url: `/v1/account/saved-secrets/resources/materials?resourceId=${resourceId}&expectedRevision=1` }),
            ]);
            return responses.map(response => ({ status: response.statusCode, body: response.body }));
        };
        try {
            as(stranger.id);
            const missing = await ask('managed-missing');
            expect(missing.map(row => row.status)).toEqual([404, 404, 404]);
            expect(await ask('managed-target')).toEqual(missing);
            // A Team member whose credential does not qualify for the restricted Team grant has no access.
            as(member.id);
            expect(await ask('managed-target')).toEqual(missing);
            // Callers with use access already know the resource exists; they lack only management.
            as(member.id, [emailPassword]);
            expect((await ask('managed-target')).map(row => row.status)).toEqual([403, 403, 200]);
            as(recipient.id);
            expect((await ask('managed-target')).map(row => row.status)).toEqual([403, 403, 200]);
            as(owner.id, [emailPassword]);
            expect((await ask('managed-target')).map(row => row.status)).toEqual([400, 200, 200]);
        } finally { await app.close(); }
    });

    it('answers no-access owner mutations like a missing resource and keeps forbidden for recipients', async () => {
        const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
        const stranger = await db.account.create({ data: { encryptionMode: 'plain' } });
        const recipient = await db.account.create({ data: { encryptionMode: 'plain' } });
        await db.userRelationship.create({ data: { fromUserId: owner.id, toUserId: recipient.id, status: 'friend' } });
        expect(await inTx(tx => createSavedSecretResourceInTx(tx, {
            accountId: owner.id, resourceId: 'mutation-target', displayName: 'mutation-target', kind: 'password', encryptionMode: 'plain',
            accountGrants: [recipient.id],
            storedContent: { t: 'plain', v: { v: 1, name: 'mutation-target', kind: 'password', value: 'mutation-target-sentinel' } },
        }))).toMatchObject({ ok: true, value: { revision: 1 } });
        let accountId = stranger.id;
        const app = createAuthenticatedTestApp();
        app.addHook('onRequest', async request => { request.headers['x-test-user-id'] = accountId; });
        registerSavedSecretResourceRoutes(app);
        const envelope = { recipientAccountId: owner.id, encryptedDataKey: Buffer.alloc(ENCRYPTED_DATA_KEY_ENVELOPE_V1_BYTES, 1).toString('base64'),
            recipientContentPublicKeyFingerprint: 'probe-fingerprint' };
        const attempt = async (resourceId: string) => {
            const responses = await Promise.all([
                app.inject({ method: 'POST', url: homeDomainActionPathForMethod('secrets.shared.grants.set', 'POST'),
                    payload: { resourceId, expectedRevision: 1, accountGrants: [], teamGrants: [], groupGrants: [] } }),
                app.inject({ method: 'POST', url: '/v1/account/saved-secrets/resources/envelopes/repair',
                    payload: { resourceId, expectedRevision: 1, keyEnvelopes: [envelope] } }),
                app.inject({ method: 'POST', url: homeDomainActionPathForMethod('secrets.shared.update', 'POST'),
                    payload: { resourceId, expectedRevision: 1, displayName: 'renamed', kind: 'password',
                        storedContent: { t: 'plain', v: { v: 1, name: 'renamed', kind: 'password', value: 'probe-value' } } } }),
                app.inject({ method: 'POST', url: homeDomainActionPathForMethod('secrets.shared.delete', 'POST'),
                    payload: { resourceId, expectedRevision: 1, expectedSettingsVersion: 0,
                        referenceCensus: { accountMode: 'plain', profiles: { referenceGuardRevision: 'absent', rows: [] } } } }),
            ]);
            return responses.map(response => ({ status: response.statusCode, body: response.body }));
        };
        try {
            const missing = await attempt('mutation-missing');
            expect(missing.map(row => row.body)).toEqual(Array(4).fill(JSON.stringify({ error: 'resource_not_found' })));
            expect(await attempt('mutation-target')).toEqual(missing);
            accountId = recipient.id;
            expect((await attempt('mutation-target')).map(row => row.status)).toEqual([403, 403, 403, 403]);
            expect(await db.savedSecretResource.findUnique({ where: { id: 'mutation-target' }, select: { revision: true, displayName: true } }))
                .toEqual({ revision: 1, displayName: 'mutation-target' });
        } finally { await app.close(); }
    });

    it('keeps unresolved predecessor registry configuration and history through the real CLI loader and HTTP rows', async () => {
        const retained = { v: 1, sources: [{ id: 'custom', adapterId: 'custom-adapter', title: 'Custom', enabled: true,
            config: { endpoint: 'https://registry.example', customOption: 'retain' } }] };
        const raw = { promptRegistrySourcesV1: retained, promptFoldersV1: { v: 1, folders: [{ id: 'retained', name: 'Retained' }] } };
        const owner = await db.account.create({ data: { encryptionMode: 'plain', settings: JSON.stringify({ t: 'plain', v: raw }) } });
        const token = `e30.${Buffer.from(JSON.stringify({ sub: owner.id })).toString('base64url')}.signature`;
        const app = createAuthenticatedTestApp();
        app.addHook('onRequest', async (request: FastifyRequest) => { request.headers['x-test-user-id'] = owner.id; });
        registerAccountEncryptionRoutes(app);
        registerAccountSettingsRoutes(app);
        registerAccountSettingsHistoryRoutes(app);
        registerPromptLibraryRoutes(app);
        await app.listen({ host: '127.0.0.1', port: 0 });
        const activeSnapshot = await importCliTestModule<{
            setActiveAccountSettingsSnapshot(input: unknown): void;
            resetActiveAccountSettingsSnapshotForTests(): void;
        }>('../../../../../../cli/src/settings/accountSettings/activeAccountSettingsSnapshot');
        try {
            const address = app.server.address();
            if (!address || typeof address === 'string') throw new Error('Expected TCP test address');
            const { runWithServerHttpBaseUrl } = await importCliTestModule<{
                runWithServerHttpBaseUrl<T>(baseUrl: string, operation: () => Promise<T>): Promise<T>;
            }>('../../../../../../cli/src/api/client/serverHttpBaseUrl');
            const { resolveAccountSettingsScopeKeyForToken } = await importCliTestModule<{
                resolveAccountSettingsScopeKeyForToken(token: string): string;
            }>('../../../../../../cli/src/settings/accountSettings/accountSettingsScopeKey');
            const { createCliPromptLibraryStore } = await importCliTestModule<{
                createCliPromptLibraryStore(input: { credentials: { token: string; encryption: null } }): {
                    readPromptLibraryCatalog(): Promise<PromptLibraryCatalogSnapshotV1>;
                };
            }>('../../../../../../cli/src/settings/prompts/promptLibraryStore');
            await runWithServerHttpBaseUrl(`http://127.0.0.1:${address.port}`, async () => {
                activeSnapshot.setActiveAccountSettingsSnapshot({ source: 'network',
                    scopeKey: resolveAccountSettingsScopeKeyForToken(token), settingsVersion: 0, loadedAtMs: 1,
                    settingsSecretsReadKeys: [], settings: {}, rawSettings: raw });
                for (let attempt = 0; attempt < 2; attempt++) {
                    const catalog = await createCliPromptLibraryStore({ credentials: { token, encryption: null } }).readPromptLibraryCatalog();
                    expect(catalog).toMatchObject({ status: 'partial', diagnostics: expect.arrayContaining([
                        { key: 'registry-sources', revision: 'absent', reason: 'invalid-stored-content' },
                    ]), cleanup: { status: 'cleanup-pending' }, rows: expect.arrayContaining([
                        expect.objectContaining({ record: { key: 'folders', value: raw.promptFoldersV1 } }),
                    ]) });
                }
            });
            expect(await inTx(tx => readPromptLibraryRowInTx(tx, { accountId: owner.id, key: 'registry-sources' })))
                .toEqual({ status: 'absent' });
            const current = (await app.inject({ method: 'GET', url: '/v2/account/settings' })).json();
            expect(current.content).toEqual({ t: 'plain', v: { promptRegistrySourcesV1: retained } });
            const history = await db.accountSettingsSnapshot.findMany({ where: { accountId: owner.id } });
            expect(history.length).toBeGreaterThan(0);
            for (const snapshot of history) expect(accountSettingsSnapshotToContent(snapshot))
                .toMatchObject({ t: 'plain', v: { promptRegistrySourcesV1: retained } });
        } finally { activeSnapshot.resetActiveAccountSettingsSnapshotForTests(); await app.close(); }
    });

    it.each([true, false])('promotes a personal registry token through the real Action route and refuses its deletion (explicit mapping: %s)', async explicitMapping => {
        const personal = { id: 'registry-personal', name: 'Registry token', kind: 'token' as const,
            encryptedValue: { _isSecretValue: true as const, value: 'private-registry-token' }, createdAt: 1, updatedAt: 1 };
        const raw = { secrets: [personal] };
        const owner = await db.account.create({ data: { encryptionMode: 'plain', settings: JSON.stringify({ t: 'plain', v: raw }) } });
        const registrySources = RegistrySourcesRecordV1Schema.parse({ v: 2, disabledSourceIds: [], sources: [{
            id: 'registry:private', title: 'Private', format: 'git', kinds: ['skill'], url: 'https://github.com/acme/private',
            enabled: true, addedAt: 1, token: { secretRef: personal.id } }] });
        const content = sealPromptLibraryContentV1({ writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }), mode: 'plain', material: null, record: { key: 'registry-sources', value: registrySources } });
        expect(await inTx(tx => mutatePromptLibraryRowInTx(tx, { accountId: owner.id, key: 'registry-sources',
            expectedRevision: 'absent', sourceSettingsVersion: 0, content,
            referencedSavedSecretIds: [personal.id] }))).toMatchObject({ status: 'updated', revision: 0 });
        const resourceId = deriveSavedSecretImportResourceIdV1({ accountId: owner.id,
            source: { kind: 'personal-saved-secret', secretId: personal.id } });
        const ref = formatSharedSavedSecretRefV1(resourceId);
        const promoted = promotePersonalSavedSecretReference(raw, { secretId: personal.id, expectedUpdatedAt: 1,
            sharedSecretRef: ref }, { profileRecords: [], registrySources });
        const input = SharedSavedSecretPromoteInputV1Schema.parse({ resourceId, displayName: personal.name, kind: personal.kind,
            encryptionMode: 'plain', storedContent: { t: 'plain', v: { v: 1, name: personal.name, kind: personal.kind, value: personal.encryptedValue.value } },
            expectedSettingsVersion: 0, nextSettings: { t: 'plain', v: promoted.settings }, profileMutations: [],
            ...(explicitMapping ? {
                personalSecretPromotions: [{ personalSecretId: personal.id, resourceId }],
                // This keyholder has opened every visible Preset/managed snapshot and found none to rewrite.
                opaquePresetRewrites: { presets: [], snapshots: [] },
            } : {}),
            referenceCensus: { accountMode: 'plain', profiles: { referenceGuardRevision: 'absent', rows: [] },
                catalogs: { mcp: 'absent', acp: 'absent', providerConnections: 'absent', connectedConfigurations: 'absent',
                    connectedPurposes: 'absent', registrySources: 0 } },
            catalogMutations: { registrySources: { expectedRevision: 0, referencedSavedSecretIds: [ref],
                savedSecretRevisions: [{ resourceId, expectedRevision: 1 }],
                content: sealPromptLibraryContentV1({ writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }), mode: 'plain', material: null,
                    record: { key: 'registry-sources', value: RegistrySourcesRecordV1Schema.parse(promoted.registrySources) } }) } } });
        const app = createAuthenticatedTestApp();
        registerSavedSecretResourceRoutes(app);
        await app.ready();
        try {
            const omitted = await app.inject({ method: 'POST', url: '/v1/account/saved-secrets/resources/promote',
                headers: { 'x-test-user-id': owner.id }, payload: { ...input, catalogMutations: undefined } });
            expect(omitted.statusCode).toBe(400);
            expect(omitted.json()).toMatchObject({ error: 'references_invalid' });
            expect(await db.savedSecretResource.count()).toBe(0);
            const uncaptured = await app.inject({ method: 'POST', url: '/v1/account/saved-secrets/resources/promote',
                headers: { 'x-test-user-id': owner.id }, payload: { ...input, nextSettings: null,
                    personalSecretPromotions: undefined, opaquePresetRewrites: undefined,
                    referenceCensus: { scope: 'catalogs', accountMode: 'plain', catalogs: { registrySources: 0 } },
                    catalogMutations: { registrySources: { expectedRevision: 0, content: input.catalogMutations?.registrySources?.content } } } });
            expect(uncaptured.statusCode).toBe(400);
            expect(uncaptured.json()).toMatchObject({ error: 'references_invalid' });
            expect(await db.savedSecretResource.count()).toBe(0);
            const promote = await app.inject({ method: 'POST', url: '/v1/account/saved-secrets/resources/promote',
                headers: { 'x-test-user-id': owner.id }, payload: input });
            expect(promote.statusCode).toBe(200);
            expect(promote.json()).toMatchObject({ resourceId, settingsVersion: 1, catalogRevisions: { registrySources: 1 } });
            const read = PromptLibraryRowReadResponseV1Schema.parse(await inTx(tx => readPromptLibraryRowInTx(tx,
                { accountId: owner.id, key: 'registry-sources' })));
            expect(read).toMatchObject({ status: 'present', revision: 1, content: { t: 'plain', v: { key: 'registry-sources',
                value: { sources: [{ token: { secretRef: ref } }] } } } });
            const guard = await inTx(tx => readProfileReferenceGuardInTx(tx, { accountId: owner.id }));
            if (guard.status !== 'ready') throw new Error('Committed promotion must leave the guard readable');
            expect(guard.revision).toBe(0);
            const deleted = await app.inject({ method: 'POST', url: '/v1/account/saved-secrets/resources/delete',
                headers: { 'x-test-user-id': owner.id }, payload: { resourceId, expectedRevision: 1, expectedSettingsVersion: 1,
                    referenceCensus: { ...input.referenceCensus, catalogs: { ...input.referenceCensus.catalogs, registrySources: 1 },
                        profiles: { referenceGuardRevision: guard.revision, rows: [] } } } });
            expect(deleted.statusCode, deleted.body).toBe(400);
            expect(deleted.json()).toMatchObject({ error: 'resource_in_use' });
            expect(await db.savedSecretResource.count()).toBe(1);
        } finally { await app.close(); }
    });

    it("reviews retained managed bootstrap custody before deleting a Saved Secret without claiming native deletion", async () => {
        const owner = await db.account.create({ data: { encryptionMode: "plain" } });
        const resourceId = "managed-bootstrap-secret";
        await inTx((tx) => createSavedSecretResourceInTx(tx, {
            accountId: owner.id, resourceId, displayName: "Bootstrap", kind: "other", encryptionMode: "plain",
            storedContent: { t: "plain", v: { v: 1, name: "Bootstrap", kind: "other", value: "private-bootstrap-value" } },
        }));
        const controller = await db.machine.create({ data: {
            id: "bootstrap-review-controller", accountId: owner.id, metadata: '{"t":"plain","v":{}}', installationId: "bootstrap-review-installation",
        } });
        const provider = { pluginId: "fixture.compute", localId: "cloud" };
        const managed = await db.managedMachine.create({ data: {
            homeId: "bootstrap-review-home", custodianAccountId: owner.id,
            controllerMachineId: controller.id, controllerInstallationId: controller.installationId!,
            admittedActionRequestId: "bootstrap-review-request", admittedInput: {},
            launch: { provider, schemaVersion: 1, name: "Retained", choices: {} },
            allocation: "bound", resource: { contributionRef: provider, schemaVersion: 1, value: { id: "native-bootstrap" } },
            bootstrapCredentialRef: { kind: "shared_resource", resourceId },
            retention: { kind: "until-delete" }, wakeOnAcceptedMessage: false,
            recovery: { reference: "native-bootstrap", reason: "manual_recovery" },
        } });
        const app = createAuthenticatedTestApp();
        registerSavedSecretResourceRoutes(app);
        await app.ready();
        try {
            const payload = { resourceId, expectedRevision: 1, expectedSettingsVersion: 0,
                referenceCensus: { accountMode: "plain", profiles: { referenceGuardRevision: "absent", rows: [] } } };
            const review = await app.inject({ method: "POST", url: "/v1/account/saved-secrets/resources/delete",
                headers: { "x-test-user-id": owner.id }, payload });
            expect(review.statusCode).toBe(409);
            expect(review.json()).toMatchObject({ error: "managed_resources_review_required", resources: [{ managedId: managed.id,
                recovery: { reference: "native-bootstrap" }, resource: { value: { id: "native-bootstrap" } } }] });
            expect(JSON.stringify(review.json())).not.toContain("private-bootstrap-value");
            expect(await db.savedSecretResource.findUnique({ where: { id: resourceId } })).not.toBeNull();
            const removed = await app.inject({ method: "POST", url: "/v1/account/saved-secrets/resources/delete",
                headers: { "x-test-user-id": owner.id }, payload: { ...payload, managedResourceDispositions: [{
                    managedId: managed.id, expectedIntentRevision: 0, responsibility: "manual",
                    expectedAllocation: 'bound', expectedResource: { contributionRef: provider, schemaVersion: 1, value: { id: 'native-bootstrap' } },
                    expectedRecovery: { reference: 'native-bootstrap', reason: 'manual_recovery' },
                }] } });
            expect(removed.statusCode).toBe(200);
            expect(await db.savedSecretResource.findUnique({ where: { id: resourceId } })).toBeNull();
            expect(await db.managedMachine.findUniqueOrThrow({ where: { id: managed.id } })).toMatchObject({ allocation: "bound" });
        } finally {
            await app.close();
        }
    });

    it("projects the exact resource id through the authenticated HTTP schema", async () => {
        const owner = await db.account.create({
            data: { encryptionMode: "plain" },
            select: { id: true },
        });
        const resourceId = "resource_route_identity";
        const created = await inTx((tx) => createSavedSecretResourceInTx(tx, {
            accountId: owner.id,
            resourceId,
            displayName: "Shared API key",
            kind: "apiKey",
            encryptionMode: "plain",
            storedContent: {
                t: "plain",
                v: { v: 1, name: "Shared API key", kind: "apiKey", value: "provider-secret" },
            },
        }));
        expect(created.ok).toBe(true);

        const app = createAuthenticatedTestApp();
        registerSavedSecretResourceRoutes(app);
        await app.ready();

        try {
            const response = await app.inject({
                method: "GET",
                url: "/v1/account/saved-secrets/resources/materials",
                headers: { "x-test-user-id": owner.id },
            });
            expect(response.statusCode).toBe(200);
            const parsed = SavedSecretResourceMaterialsResponseV1Schema.parse(response.json());
            expect(parsed.resources).toEqual([
                expect.objectContaining({
                    resourceId,
                    entry: expect.objectContaining({ ref: formatSharedSavedSecretRefV1(resourceId) }),
                }),
            ]);
        } finally {
            await app.close();
        }
    });

    it("returns owner-repairable and recipient-safe corrupt rows without blanking healthy catalog siblings", async () => {
        const owner = await db.account.create({ data: { encryptionMode: "plain" }, select: { id: true } });
        const recipient = await db.account.create({ data: { encryptionMode: "plain" }, select: { id: true } });
        await db.userRelationship.create({
            data: { fromUserId: owner.id, toUserId: recipient.id, status: "friend" },
        });
        await inTx((tx) => createSavedSecretResourceInTx(tx, {
            accountId: owner.id,
            resourceId: "resource_route_healthy_sibling",
            displayName: "Healthy sibling",
            kind: "token",
            encryptionMode: "plain",
            storedContent: {
                t: "plain",
                v: { v: 1, name: "Healthy sibling", kind: "token", value: "healthy-secret" },
            },
            accountGrants: [recipient.id],
        }));
        const malformedResourceId = ` ${"malformed-route-id".repeat(10)}`;
        await db.savedSecretResource.create({
            data: {
                id: malformedResourceId,
                ownerAccountId: owner.id,
                displayName: "Unsafe retained metadata",
                kind: "token",
                encryptionMode: "plain",
                revision: 4,
                storedContent: "malformed-at-rest-container",
                accountGrants: {
                    create: { accountId: recipient.id, createdByAccountId: owner.id },
                },
            },
        });

        const app = createAuthenticatedTestApp();
        registerSavedSecretResourceRoutes(app);
        await app.ready();
        try {
            for (const [accountId, relationship] of [[recipient.id, "recipient"], [owner.id, "owner"]] as const) {
                const listResponse = await app.inject({
                    method: "GET",
                    url: "/v1/account/saved-secrets/resources",
                    headers: { "x-test-user-id": accountId },
                });
                expect(listResponse.statusCode).toBe(200);
                const list = SharedSavedSecretListOutputV1Schema.parse(listResponse.json());
                expect(list.resources).toHaveLength(2);
                const corruptListRow = list.resources.find((row) => row.materialStatus === "resource_corrupt");
                expect(corruptListRow).toEqual(relationship === "owner"
                    ? {
                        materialStatus: "resource_corrupt",
                        relationship: "owner",
                        repair: {
                            kind: "delete_resource",
                            resourceId: malformedResourceId,
                            expectedRevision: 4,
                        },
                    }
                    : { materialStatus: "resource_corrupt", relationship: "recipient", repair: null });

                const materialsResponse = await app.inject({
                    method: "GET",
                    url: "/v1/account/saved-secrets/resources/materials",
                    headers: { "x-test-user-id": accountId },
                });
                expect(materialsResponse.statusCode).toBe(200);
                const materials = SavedSecretResourceMaterialsResponseV1Schema.parse(materialsResponse.json());
                expect(materials.resources).toHaveLength(2);
                const corruptMaterial = materials.resources.find((row) => row.entry.materialStatus === "resource_corrupt");
                expect(corruptMaterial).toEqual({ entry: corruptListRow });
                if (relationship === "recipient") {
                    expect(JSON.stringify(corruptMaterial)).not.toContain(malformedResourceId);
                    expect(JSON.stringify(corruptMaterial)).not.toContain("Unsafe retained metadata");
                }
            }

            const deleteResponse = await app.inject({
                method: "POST",
                url: "/v1/account/saved-secrets/resources/delete",
                headers: { "x-test-user-id": owner.id },
                payload: { resourceId: malformedResourceId, expectedRevision: 4, expectedSettingsVersion: 0,
                    referenceCensus: { accountMode: 'plain', profiles: { referenceGuardRevision: 'absent', rows: [] } } },
            });
            expect(deleteResponse.statusCode).toBe(200);
            expect(await db.savedSecretResource.findUnique({ where: { id: malformedResourceId } })).toBeNull();
        } finally {
            await app.close();
        }
    });

    it('lets only the person allow one encrypted key, on a Home that requires encryption too, and keeps the copy sealed until the next save', async () => {
        harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'required_e2ee' });
        const owner = await createSavedSecretWriteRecipient(124);
        const resourceId = 'resource_home_copy', value = 'home-copy-fixture-sentinel';
        const seal = (allowHomeUse?: boolean) => sealSavedSecretResourceStoredContentV1({ resourceId, mode: 'e2ee', resourceDataKey: SAVED_SECRET_FIXTURE_DATA_KEY,
            randomBytes: length => new Uint8Array(length).fill(8), content: { v: 1, name: 'My key', kind: 'apiKey', value }, ...(allowHomeUse ? { allowHomeUse } : {}) });
        const secret = { resourceId, displayName: 'My key', kind: 'apiKey' as const };
        const keyEnvelopes = [await owner.seal()];
        expect(await inTx(tx => createSavedSecretResourceInTx(tx, { ...secret, accountId: owner.id, encryptionMode: 'e2ee', storedContent: seal(), keyEnvelopes })))
            .toMatchObject({ ok: true });
        const readColumn = async () => (await db.savedSecretResource.findUniqueOrThrow({ where: { id: resourceId } })).storedContent;
        const readPin = (purpose: 'cloud_session' | 'telegram_automation_result' = 'cloud_session') =>
            inTx(tx => readOwnedHostedCredentialPinInTx(tx, { requesterAccountId: owner.id, resourceId, purpose }));

        const logged: string[] = [];
        const app = createAuthenticatedTestApp({ loggerInstance: pino({ level: 'trace' }, { write: (line: string) => { logged.push(line); } }) });
        registerSavedSecretResourceRoutes(app);
        await app.ready();
        const save = (expectedRevision: number, change: object, headers: Record<string, string> = {}) => app.inject({ method: 'POST',
            url: homeDomainActionPathForMethod('secrets.shared.update', 'POST'), headers: { 'x-test-user-id': owner.id, ...headers },
            payload: { ...secret, expectedRevision, termsAcceptance: { version: HAPPIER_CLOUD_TERMS_VERSION }, ...change } });
        try {
            // An Agent or a Run signs in as its computer, a script with a token: none of them hands over a key.
            for (const headers of [{ 'x-test-auth-token-kind': 'terminal' }, { 'x-test-auth-machine-id': 'machine-of-a-run' }]) {
                const refused = await save(1, { storedContent: seal(true) }, headers);
                expect([refused.statusCode, refused.json()]).toEqual([403, { error: 'forbidden' }]);
            }
            expect((await save(1, { storedContent: seal(true) }, { 'x-test-auth-token-kind': 'api_token', 'x-test-api-token-account-id': owner.id,
                'x-test-api-token-principal-id': 'principal', 'x-test-api-token-credential-id': 'credential' })).statusCode).toBe(403);
            expect(await readPin()).toMatchObject({ ok: false });

            const allowed = await save(1, { storedContent: seal(true) });
            expect(allowed.statusCode, allowed.body).toBe(200);
            const column = await readColumn();
            for (const text of [value, Buffer.from(value).toString('base64').slice(0, 24), 'homeCopy']) expect(column).not.toContain(text);
            expect(await readPin()).toMatchObject({ ok: true });
            // No other use of the Home gets it.
            expect(await readPin('telegram_automation_result')).toMatchObject({ ok: false });
            const served = await app.inject({ method: 'GET', url: `/v1/account/saved-secrets/resources/materials?resourceIds=${resourceId}`, headers: { 'x-test-user-id': owner.id } });
            expect(SavedSecretResourceMaterialsResponseV1Schema.parse(served.json()).resources).toMatchObject([{ resourceId, storedContent: { t: 'encrypted' } }]);
            for (const text of [value, 'homeCopy']) expect(`${allowed.body}${served.body}`).not.toContain(text);

            // Letting the Home manage the whole secret stays under its storage policy.
            const converted = await save(2, { toMode: 'plain', storedContent: { t: 'plain', v: { v: 1, name: 'My key', kind: 'apiKey', value } } });
            expect([converted.statusCode, converted.json()]).toEqual([403, { error: 'forbidden' }]);

            // Taking the Allow back, a new name and a new key all come without the copy, and the Home doesn't carry the old one over.
            const withdrawn = await save(2, { displayName: 'New name', storedContent: seal() });
            expect(withdrawn.statusCode, withdrawn.body).toBe(200);
            expect(await readPin()).toEqual({ ok: false, error: 'hosted_worker_use_not_allowed' });
            expect(logged.length).toBeGreaterThan(0);
            expect(logged.join('')).not.toContain(value);
        } finally { await app.close(); }
    });

    it("delivers healthy material beside a row whose stored envelope cannot be parsed", async () => {
        const owner = await createSavedSecretWriteRecipient(124);
        const storedOwnerEnvelope = await owner.seal();
        for (const resourceId of ["resource_route_damaged_envelope", "resource_route_intact_envelope"]) {
            const created = await inTx((tx) => createSavedSecretResourceInTx(tx, {
                accountId: owner.id,
                resourceId,
                displayName: resourceId,
                kind: "token",
                encryptionMode: "e2ee",
                storedContent: sealTestResource(resourceId),
                keyEnvelopes: [storedOwnerEnvelope],
            }));
            expect(created.ok).toBe(true);
        }
        await db.savedSecretResourceKeyEnvelope.update({
            where: {
                resourceId_recipientAccountId: {
                    resourceId: "resource_route_damaged_envelope",
                    recipientAccountId: owner.id,
                },
            },
            data: { encryptedDataKey: Buffer.from([1, 2, 3]) },
        });

        const app = createAuthenticatedTestApp();
        registerSavedSecretResourceRoutes(app);
        await app.ready();
        try {
            const response = await app.inject({
                method: "GET",
                url: "/v1/account/saved-secrets/resources/materials",
                headers: { "x-test-user-id": owner.id },
            });
            expect(response.statusCode).toBe(200);
            const materials = SavedSecretResourceMaterialsResponseV1Schema.parse(response.json());
            const damaged = materials.resources.find((row) => "resourceId" in row
                && row.resourceId === "resource_route_damaged_envelope");
            const intact = materials.resources.find((row) => "resourceId" in row
                && row.resourceId === "resource_route_intact_envelope");
            expect(damaged).toEqual(expect.objectContaining({
                entry: expect.objectContaining({ materialStatus: "update_required" }),
                recipientEnvelope: null,
            }));
            expect(intact).toEqual(expect.objectContaining({
                entry: expect.objectContaining({ materialStatus: "ready" }),
                recipientEnvelope: expect.objectContaining({
                    recipientContentPublicKeyFingerprint: storedOwnerEnvelope.recipientContentPublicKeyFingerprint,
                }),
            }));
        } finally {
            await app.close();
        }
    });

    it("promotes one Saved Secret, publishes its AccountChange, hydrates it over HTTP, and serves real CLI consumers", async () => {
        const token = "saved-secret-composed-token";
        const resourceId = "resource_promoted_composed";
        const sharedRef = formatSharedSavedSecretRefV1(resourceId);
        const personalSecretId = "personal_secret_before_promotion";
        const voiceContribution = { pluginId: "happier.voice.test", localId: "speech" } as const;
        const personalSettings = {
            secrets: [{
                id: personalSecretId,
                name: "Promoted API key",
                kind: "apiKey",
                encryptedValue: { _isSecretValue: true, value: "shared-provider-secret" },
                createdAt: 1,
                updatedAt: 7,
            }],
            secretBindingsByProfileId: {
                shared: { SHARED_API_KEY: personalSecretId },
            },
            providerSettingsV1: ProviderSettingsV1Schema.parse({
                ...DEFAULT_PROVIDER_SETTINGS_V1,
                connections: [{
                    v: 1,
                    id: "pc_shared",
                    source: { kind: "contribution", contributionKey: "happier.provider.test/main" },
                    role: "default",
                    displayName: "Shared Provider",
                    displayNameMode: "automatic",
                    revision: 0,
                    createdAt: 1,
                    updatedAt: 1,
                }],
                secretBindingsByConnectionId: {
                    pc_shared: { account: { apiKey: personalSecretId }, byMachineId: {} },
                },
            }),
            voiceSettingsV1: {
                credentialBindings: [{
                    contribution: voiceContribution,
                    credentialSlotId: "api_key",
                    credentialSource: { kind: "savedSecret" },
                    credentialBindings: { account: { api_key: personalSecretId } },
                }],
            },
        };
        const promotedSettings = promotePersonalSavedSecretReference(personalSettings, {
            secretId: personalSecretId,
            expectedUpdatedAt: 7,
            sharedSecretRef: sharedRef,
        }).settings;
        const owner = await db.account.create({
            data: {
                encryptionMode: "plain",
                settingsVersion: 1,
                settings: JSON.stringify({ t: "plain", v: personalSettings }),
            },
            select: { id: true },
        });
        const promoted = await inTx((tx) => promoteSavedSecretResourceInTx(tx, {
            accountId: owner.id,
            resourceId,
            displayName: "Promoted API key",
            kind: "apiKey",
            encryptionMode: "plain",
            storedContent: {
                t: "plain",
                v: { v: 1, name: "Promoted API key", kind: "apiKey", value: "shared-provider-secret" },
            },
            expectedSettingsVersion: 1,
            nextSettings: { t: "plain", v: promotedSettings },
            referenceCensus: { accountMode: 'plain', profiles: { referenceGuardRevision: 'absent', rows: [] } },
            profileMutations: [],
        }));
        expect(promoted).toEqual({ ok: true, value: { resourceId, settingsVersion: 2 } });
        await expect(db.accountChange.findFirst({
            where: { kind: "savedSecretResource", entityId: resourceId },
            select: { accountId: true },
        })).resolves.toEqual({ accountId: owner.id });

        const app = createAuthenticatedTestApp();
        app.addHook("onRequest", async (request: FastifyRequest) => {
            request.headers["x-test-user-id"] = owner.id;
        });
        registerSavedSecretResourceRoutes(app);
        registerAccountEncryptionRoutes(app);
        registerAccountSettingsRoutes(app);
        registerAccountSettingsHistoryRoutes(app);
        registerConnectedAccountConfigurationRowsRoutes(app);
        await app.listen({ host: "127.0.0.1", port: 0 });

        const activeSnapshot = await importCliTestModule<{
            setActiveAccountSettingsSnapshot(input: unknown): void;
            getActiveAccountSettingsSnapshot(): Readonly<{
                settings: Readonly<Record<string, unknown>>;
                savedSecretResources?: readonly unknown[];
            }> | null;
            resetActiveAccountSettingsSnapshotForTests(): void;
        }>("../../../../../../cli/src/settings/accountSettings/activeAccountSettingsSnapshot");
        try {
            const address = app.server.address();
            if (!address || typeof address === "string") throw new Error("expected TCP test address");
            const { resolveAccountSettingsScopeKeyForToken } = await importCliTestModule<{
                resolveAccountSettingsScopeKeyForToken(token: string): string;
            }>("../../../../../../cli/src/settings/accountSettings/accountSettingsScopeKey");
            const { runWithServerHttpBaseUrl } = await importCliTestModule<{
                runWithServerHttpBaseUrl<T>(baseUrl: string, operation: () => Promise<T>): Promise<T>;
            }>("../../../../../../cli/src/api/client/serverHttpBaseUrl");
            const { hydrateSavedSecretCatalog } = await importCliTestModule<{
                hydrateSavedSecretCatalog(input: Readonly<{
                    token: string;
                }>): Promise<void>;
            }>("../../../../../../cli/src/settings/secrets/hydrateSavedSecretCatalog");
            const { refreshActiveConnectedAccountCatalog } = await importCliTestModule<{
                refreshActiveConnectedAccountCatalog(input: Readonly<{
                    credentials: Readonly<{ token: string; encryption: null }>;
                    key: "purposes";
                }>): Promise<unknown>;
            }>("../../../../../../cli/src/settings/connectedAccounts/hydrateConnectedAccountCatalog");

            activeSnapshot.setActiveAccountSettingsSnapshot({
                source: "network",
                scopeKey: resolveAccountSettingsScopeKeyForToken(token),
                settingsVersion: 2,
                loadedAtMs: 1,
                settingsSecretsReadKeys: [],
                settings: promotedSettings,
            });
            await runWithServerHttpBaseUrl(`http://127.0.0.1:${address.port}`, async () => {
                // Voice source selection needs the opened purpose authority. An Account that saved none answers ready and empty.
                await expect(refreshActiveConnectedAccountCatalog({
                    credentials: { token, encryption: null },
                    key: "purposes",
                })).resolves.toMatchObject({
                    status: "ready",
                    record: { key: "purposes" },
                    revision: "absent",
                });
                await hydrateSavedSecretCatalog({
                    token,
                });
            });
            const snapshot = activeSnapshot.getActiveAccountSettingsSnapshot();
            expect(snapshot?.savedSecretResources).toHaveLength(1);
            if (!snapshot) throw new Error("expected hydrated Account snapshot");

            const { createSavedSecretMaterializerFromSnapshotV1 } = await importCliTestModule<{
                createSavedSecretMaterializerFromSnapshotV1(input: NonNullable<typeof snapshot>): Readonly<{
                    inspect(ref: string): Readonly<{ status: string; fingerprint?: string }>;
                }>;
            }>("../../../../../../cli/src/settings/secrets/savedSecretCatalog");
            const materializer = createSavedSecretMaterializerFromSnapshotV1(snapshot);
            const inspected = materializer.inspect(sharedRef);
            expect(inspected.status).toBe("ready");
            if (!inspected.fingerprint) throw new Error("expected hydrated material fingerprint");

            const { resolveForegroundProfileSavedSecretEnvironment } = await importCliTestModule<{
                resolveForegroundProfileSavedSecretEnvironment(input: unknown): Readonly<Record<string, string>>;
            }>("../../../../../../cli/src/daemon/agentRuntime/resolveForegroundProfileSavedSecretEnvironment");
            const profile = AIBackendProfileSchema.parse({
                id: "shared",
                name: "Shared",
                envVarRequirements: [{ name: "SHARED_API_KEY", kind: "secret", required: true }],
                environmentVariables: [],
                defaultPermissionModeByTargetKey: {},
                compatibilityByTargetKey: {},
                isBuiltIn: false,
                createdAt: 1,
                updatedAt: 1,
                version: "1.0.0",
            });
            expect(resolveForegroundProfileSavedSecretEnvironment({
                profile,
                accountSettings: snapshot.settings,
                savedSecretMaterializer: materializer,
                settingsSecretsReadKeys: [],
                foregroundSatisfiedSecretRequirementNames: [],
            })).toEqual({ SHARED_API_KEY: "shared-provider-secret" });

            const { resolveValueRefPlaintext } = await importCliTestModule<{
                resolveValueRefPlaintext(input: unknown): Readonly<{ status: string; value?: string }>;
            }>("../../../../../../cli/src/settings/valueRefs/resolveValueRefPlaintext");
            expect(resolveValueRefPlaintext({
                valueRef: { t: "savedSecret", secretId: sharedRef },
                savedSecretMaterializer: materializer,
                processEnv: {},
            })).toEqual({ status: "ready", value: "shared-provider-secret" });

            const { materializeConfiguredAcpEnvironment } = await importCliTestModule<{
                materializeConfiguredAcpEnvironment(input: unknown): Record<string, string>;
            }>("../../../../../../cli/src/agent/acp/catalog/configured/materializeEnvironment");
            expect(materializeConfiguredAcpEnvironment({
                backend: { env: { ACP_TOKEN: { t: "savedSecret", secretId: sharedRef } } },
                accountSettings: snapshot.settings,
                savedSecretMaterializer: materializer,
                credentials: { token, encryption: null },
                processEnv: {},
            })).toEqual({ ACP_TOKEN: "shared-provider-secret" });

            const provider = await importCliTestModule<{
                resolveProviderCredentialReference(input: unknown): Readonly<{
                    ok: boolean;
                    reference?: unknown;
                }>;
                resolveProviderCredentialPlaintext(input: unknown): unknown;
            }>("../../../../../../cli/src/providers/spawn/credentials");
            const providerReference = provider.resolveProviderCredentialReference({
                providerSettings: snapshot.settings.providerSettingsV1,
                accountSettings: snapshot.settings,
                savedSecretMaterializer: materializer,
                connectionId: "pc_shared",
                machineId: "machine",
                credentialSlotId: "apiKey",
                required: true,
            });
            expect(providerReference).toMatchObject({
                ok: true,
                reference: { kind: "apiKey", secretId: sharedRef },
            });
            if (!providerReference.ok || !providerReference.reference) throw new Error("expected Provider credential reference");
            expect(provider.resolveProviderCredentialPlaintext({
                reference: providerReference.reference,
                accountSettings: snapshot.settings,
                savedSecretMaterializer: materializer,
                settingsSecretsReadKeys: [],
                connectionId: "connection",
                machineId: "machine",
            })).toEqual({ ok: true, credential: { kind: "apiKey", value: "shared-provider-secret" } });

            const { createActiveAccountSettingsConnectedAccountSecrets } = await importCliTestModule<{
                createActiveAccountSettingsConnectedAccountSecrets(input: Readonly<{ expectedScopeKey: string }>): Readonly<{
                    has(ref: string): Promise<boolean>;
                    read(ref: string): Promise<string | null>;
                }>;
            }>("../../../../../../cli/src/daemon/connectedServices/qualifiedConnectedAccountDaemonPersistence");
            const connectedSecrets = createActiveAccountSettingsConnectedAccountSecrets({ expectedScopeKey: resolveAccountSettingsScopeKeyForToken(token) });
            await expect(connectedSecrets.has(sharedRef)).resolves.toBe(true);
            await expect(connectedSecrets.read(sharedRef)).resolves.toBe("shared-provider-secret");

            const { createVoiceCredentialResolver } = await importCliTestModule<{
                createVoiceCredentialResolver(input: Readonly<{
                    machineId: string | null;
                    refreshForOperation?: (input: Readonly<{
                        expectedScopeKey: string;
                        references?: readonly Readonly<{ ref: string; revision?: number }>[];
                    }>) => Promise<unknown>;
                }>): Readonly<{
                    withSecret<T>(input: Readonly<{ identity: unknown; use(secret: string): Promise<T> }>): Promise<T>;
                }>;
            }>("../../../../../../cli/src/daemon/voice/credentials/resolver");
            const voiceIdentity = VoiceCredentialBindingIdentityV1Schema.parse({
                contribution: voiceContribution,
                credentialSlotId: "api_key",
                purpose: { consumer: voiceContribution, purpose: "voice.client-auth" },
            });
            // A new Voice operation is admitted against Home-current material
            // before any plaintext, so this leg performs a real second read of
            // the live materials route. The daemon reads its stored credential
            // inside the admission owner; this server-side process holds none,
            // so the test supplies the same token it hydrated with and the
            // canonical hydration still does the Home round trip.
            const admittedReferences: string[] = [];
            const voiceResolver = createVoiceCredentialResolver({
                machineId: null,
                refreshForOperation: async ({ references }) => {
                    for (const reference of references ?? []) admittedReferences.push(reference.ref);
                    await runWithServerHttpBaseUrl(`http://127.0.0.1:${address.port}`, async () => {
                        await hydrateSavedSecretCatalog({
                            token,
                        });
                    });
                    return activeSnapshot.getActiveAccountSettingsSnapshot();
                },
            });
            await expect(voiceResolver.withSecret({
                identity: voiceIdentity,
                use: async (secret: string) => secret,
            })).resolves.toBe("shared-provider-secret");
            expect(admittedReferences).toEqual([sharedRef]);
        } finally {
            activeSnapshot.resetActiveAccountSettingsSnapshotForTests();
            await app.close();
        }
    });
    it("promotes a restricted Team audience for a caller whose request credential qualifies", async () => {
        const HOME_OFFERS_EMAIL_PASSWORD = {
            HAPPIER_FEATURE_AUTH_EMAIL_PASSWORD__ENABLED: "1",
            HAPPIER_FEATURE_E2EE__KEYLESS_ACCOUNTS_ENABLED: "1",
            HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional",
        };
        for (const [key, value] of Object.entries(HOME_OFFERS_EMAIL_PASSWORD)) process.env[key] = value;
        const owner = await db.account.create({
            data: {
                encryptionMode: "plain",
                settingsVersion: 1,
                settings: JSON.stringify({ t: "plain", v: { secrets: [] } }),
            },
            select: { id: true },
        });
        await db.accountIdentity.create({
            data: { accountId: owner.id, provider: "email", providerUserId: "promote@example.test", profile: {} },
        });
        await db.accountPasswordCredential.create({
            data: {
                accountId: owner.id,
                credential: {
                    v: 1,
                    kind: "plain_password_hash",
                    hash: await hashPasswordMaterial(new TextEncoder().encode("promote password factor")),
                },
            },
        });
        const team = await db.team.create({
            data: {
                name: "Promote restricted",
                authenticationPolicy: {
                    v: 1,
                    mode: "restricted",
                    accepted: [{ kind: "home_method", methodId: "email_password" }],
                },
            },
            select: { id: true },
        });
        await db.teamMembership.create({ data: { teamId: team.id, accountId: owner.id, role: "owner" } });

        const body = (resourceId: string) => SharedSavedSecretPromoteInputV1Schema.parse({
            resourceId,
            displayName: "Promoted team key",
            kind: "apiKey" as const,
            encryptionMode: "plain" as const,
            storedContent: {
                t: "plain" as const,
                v: { v: 1 as const, name: "Promoted team key", kind: "apiKey" as const, value: "promoted-value" },
            },
            teamGrants: [team.id],
            expectedSettingsVersion: 1,
            nextSettings: { t: "plain" as const, v: { secrets: [] } },
            referenceCensus: { accountMode: 'plain', profileTransferRevision: 'absent',
                profiles: { referenceGuardRevision: 'absent', rows: [] } },
        });

        const app = createAuthenticatedTestApp();
        registerSavedSecretResourceRoutes(app);
        await app.ready();
        try {
            const url = homeDomainActionPathForMethod("secrets.shared.promote", "POST");
            // The request proves the Team's accepted method, exactly as the
            // create and grants-set routes already forward it.
            const qualified = await app.inject({
                method: "POST",
                url,
                headers: {
                    "x-test-user-id": owner.id,
                    "x-test-authentication-evidence": JSON.stringify([{ kind: "home_method", methodId: "email_password" }]),
                },
                payload: body("resource_promote_qualified"),
            });
            expect({ status: qualified.statusCode, body: qualified.json() }).toEqual({
                status: 200,
                body: { resourceId: "resource_promote_qualified", settingsVersion: 2 },
            });
            expect(await db.savedSecretTeamGrant.count({ where: { resourceId: "resource_promote_qualified" } })).toBe(1);

            // The same request without that evidence still fails closed and
            // writes nothing.
            const currentAccount = await db.account.findUniqueOrThrow({
                where: { id: owner.id }, select: { settingsVersion: true, settings: true },
            });
            const currentGuard = await inTx(tx => readProfileReferenceGuardInTx(tx, { accountId: owner.id }));
            if (currentGuard.status !== 'ready') throw new Error('Expected a current reference census');
            const unqualifiedBody = body("resource_promote_unqualified");
            const unqualified = await app.inject({
                method: "POST",
                url,
                headers: { "x-test-user-id": owner.id },
                payload: { ...unqualifiedBody, expectedSettingsVersion: currentAccount.settingsVersion,
                    referenceCensus: { ...unqualifiedBody.referenceCensus,
                        profiles: { ...unqualifiedBody.referenceCensus.profiles, referenceGuardRevision: currentGuard.revision } } },
            });
            expect({ status: unqualified.statusCode, body: unqualified.json() }).toEqual({
                status: 403,
                body: { error: "forbidden" },
            });
            expect(await db.savedSecretResource.count({ where: { id: "resource_promote_unqualified" } })).toBe(0);
            await expect(db.account.findUniqueOrThrow({
                where: { id: owner.id }, select: { settingsVersion: true, settings: true },
            })).resolves.toEqual(currentAccount);
            await expect(inTx(tx => readProfileReferenceGuardInTx(tx, { accountId: owner.id })))
                .resolves.toEqual(currentGuard);
        } finally {
            await app.close();
        }
    });

    it("carries an explicit mode conversion through the strict update route in both directions", async () => {
        const owner = await createSavedSecretWriteRecipient(124);
        const storedOwnerEnvelope = await owner.seal();
        const resourceId = "resource_route_mode_conversion";
        const ownerEnvelope = {
            ...storedOwnerEnvelope,
            encryptedDataKey: storedOwnerEnvelope.encryptedDataKey.toString("base64"),
        };
        const created = await inTx((tx) => createSavedSecretResourceInTx(tx, {
            accountId: owner.id,
            resourceId,
            displayName: "Shared token",
            kind: "token",
            encryptionMode: "e2ee",
            storedContent: sealTestResource(resourceId),
            keyEnvelopes: [storedOwnerEnvelope],
        }));
        expect(created.ok).toBe(true);

        const app = createAuthenticatedTestApp();
        registerSavedSecretResourceRoutes(app);
        await app.ready();
        const url = homeDomainActionPathForMethod("secrets.shared.update", "POST");
        const readOwnerMaterial = async () => {
            const response = await app.inject({
                method: "GET",
                url: "/v1/account/saved-secrets/resources/materials",
                headers: { "x-test-user-id": owner.id },
            });
            expect(response.statusCode).toBe(200);
            return SavedSecretResourceMaterialsResponseV1Schema.parse(response.json()).resources[0];
        };
        const toPlainPayload = {
            resourceId,
            expectedRevision: 1,
            displayName: "Shared token",
            kind: "token",
            toMode: "plain",
            storedContent: {
                t: "plain",
                v: { v: 1, name: "Shared token", kind: "token", value: "secret-value" },
            },
        };
        try {
            // A Home whose storage policy requires E2EE refuses the conversion
            // into Plain and keeps the resource exactly as it was.
            harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "required_e2ee" });
            const refusedByPolicy = await app.inject({
                method: "POST",
                url,
                headers: { "x-test-user-id": owner.id },
                payload: toPlainPayload,
            });
            expect({ status: refusedByPolicy.statusCode, body: refusedByPolicy.json() }).toEqual({
                status: 403,
                body: { error: "forbidden" },
            });
            expect(await readOwnerMaterial()).toEqual(expect.objectContaining({
                entry: expect.objectContaining({ encryptionMode: "e2ee", revision: 1 }),
            }));

            harness.resetEnv({ HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: "optional" });
            const toPlain = await app.inject({
                method: "POST",
                url,
                headers: { "x-test-user-id": owner.id },
                payload: toPlainPayload,
            });
            expect({ status: toPlain.statusCode, body: toPlain.json() }).toEqual({
                status: 200,
                body: { resourceId, revision: 2 },
            });
            expect(await readOwnerMaterial()).toEqual(expect.objectContaining({
                resourceId,
                entry: expect.objectContaining({ encryptionMode: "plain", materialStatus: "ready", revision: 2 }),
            }));

            const withoutOwnerEnvelope = await app.inject({
                method: "POST",
                url,
                headers: { "x-test-user-id": owner.id },
                payload: {
                    resourceId,
                    expectedRevision: 2,
                    displayName: "Shared token",
                    kind: "token",
                    toMode: "e2ee",
                    storedContent: sealTestResource(resourceId),
                },
            });
            expect({ status: withoutOwnerEnvelope.statusCode, body: withoutOwnerEnvelope.json() }).toEqual({
                status: 400,
                body: { error: "invalid_resource" },
            });

            const toE2ee = await app.inject({
                method: "POST",
                url,
                headers: { "x-test-user-id": owner.id },
                payload: {
                    resourceId,
                    expectedRevision: 2,
                    displayName: "Shared token",
                    kind: "token",
                    toMode: "e2ee",
                    storedContent: sealTestResource(resourceId),
                    keyEnvelopes: [ownerEnvelope],
                },
            });
            expect({ status: toE2ee.statusCode, body: toE2ee.json() }).toEqual({
                status: 200,
                body: { resourceId, revision: 3 },
            });
            expect(await readOwnerMaterial()).toEqual(expect.objectContaining({
                resourceId,
                entry: expect.objectContaining({ encryptionMode: "e2ee", materialStatus: "ready", revision: 3 }),
                recipientEnvelope: expect.objectContaining({
                    recipientContentPublicKeyFingerprint: storedOwnerEnvelope.recipientContentPublicKeyFingerprint,
                }),
            }));
        } finally {
            await app.close();
        }
    });

});
