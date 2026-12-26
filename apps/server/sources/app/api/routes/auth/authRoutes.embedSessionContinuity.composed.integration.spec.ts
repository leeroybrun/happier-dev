import { randomBytes, randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { type ZodTypeProvider } from 'fastify-type-provider-zod';
import { enableSchemaValidation } from '@/app/api/utils/enableSchemaValidation';
import tweetnacl from 'tweetnacl';
import { SESSION_OPEN_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { evaluateApiTokenGrantV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
    ACCOUNT_API_TOKENS_CREATE_HTTP_PATH_V1, ACCOUNT_API_TOKENS_REVOKE_HTTP_PATH_V1, ACCOUNT_API_TOKENS_UPDATE_HTTP_PATH_V1,
    AccountApiTokensCreateActionOutputV1Schema, AccountApiTokenSelfV1Schema, ACCOUNT_API_TOKEN_SELF_HTTP_PATH_V1,
    formatAccountApiTokenCredentialV1,
} from '@happier-dev/protocol/auth/accountApiTokens';
import { ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1, AccountEncryptionCurrentnessResponseSchema } from '@happier-dev/protocol/account/encryptionMode';
import {
    buildAccountStoredContentCompatibilityHttpHeadersV1,
    CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION,
} from '@happier-dev/protocol/clientCompatibility/accountStoredContentCompatibilityV1';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { sealEmbedSessionRecipientBindingV1, verifyEmbedSessionRecipientBindingV1 } from '@happier-dev/protocol/embed/embedSessionRecipientBindingV1';
import { createApiTokenEmbedSessionRecipientV1, wrapApiTokenEncryptionAccessV1, wrapApiTokenEncryptionAccessV2 } from '@happier-dev/protocol/crypto/apiTokenEncryptionAccess';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { openEncryptedDataKeyEnvelopeV1, sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { deriveAccountContentRootV2, deriveAccountXWingSeedV1 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createXWingDraft11Recipient, loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';
import { buildEmbedParentGrantV1, EmbedConfigV1Schema, EmbedSessionKeyV1Schema, projectEmbedCredentialV1 } from '@happier-dev/protocol/embed';
import { sealSessionOwnerMetadataEnvelopeV1, SessionOwnerMetadataV1Schema } from '@happier-dev/protocol/sessions';
import { V2SessionByIdResponseSchema } from '@happier-dev/protocol/sessions/control/contract';
import {
    PatchSessionDataKeyEnvelopesResultV1Schema,
    SESSION_DATA_KEY_ENVELOPE_DUE_PATH_V1,
    SESSION_DETAIL_EMBED_RECIPIENT_HEADER,
    SessionDataKeyEnvelopeBytesV1Schema,
    SessionDataKeyEnvelopeDuePageV1Schema,
} from '@happier-dev/protocol/sessions/encryption/sessionDataKeyEnvelopes';
import { sealCurrentSessionAccountRecipientV1, sealSessionEmbedRecipientEnvelopeV1 } from '@happier-dev/protocol/sessions/encryption/prepareSessionDataKeyEnvelopeItemV1';
import {
    buildManagedSessionBirthProofPayloadV1, MANAGED_SESSION_BIRTH_HEADER_V1, SESSION_LAUNCH_HEADER_V1,
} from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { signMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { prepareVerifiedOtherResourceRecipientEnvelopeV1, refreshOwnResourceKeyCopyV1, requireOwnAccountSealRecipientV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';

import { startSocket } from '@/app/api/socket';
import type { Fastify as AppFastify } from '@/app/api/types';
import { enableAuthentication } from '@/app/api/utils/enableAuthentication';
import { auth } from '@/app/auth/auth';
import { readCurrentAccountResourceRecipientsInTx } from '@/app/encryption/accountContentKeyAdmission';
import { pruneAgedAccountChangesOnce } from '@/app/retention/rules/accountChangeRetentionRule';
import { getOrCreateServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { createPresentUserSessionAccessAuthentication } from '@/app/session/access/sessionAccessAuthentication.testkit';
import { deleteSessionAccessGrantInTx, putSessionAccessGrantInTx } from '@/app/session/access/sessionAccessGrantService';
import { db } from '@/storage/db';
import { inTx } from '@/storage/inTx';
import { createSignedAccountContentBinding, enrollE2eeFixtureAccount } from '@/testkit/accountEncryption';
import { createLightSqliteHarness, type LightSqliteHarness } from '@/testkit/lightSqliteHarness';
import { observeSqliteRequests } from '@/testkit/observeSqliteRequests';
import { plainPrivateLabel, prepareCurrentE2eeAccountApiTokenLabel } from '@/testkit/privateLabelFixture';
import { createReadyMachineContentRootSlot, createRotatedE2eeAccount } from '@/testkit/rotatedAccount';

import { connect } from '../../../../../../../packages/sdk/src/index.js';
import { ApiSessionClient } from '../../../../../../cli/src/api/session/sessionClient';
import { createSessionSocketTransport } from '../../../../../../cli/src/api/session/connection/createSessionSocketTransport';
import { createInitialHostRuntimeActivityMutation } from '../../../../../../cli/src/agent/runtime/session/activity/createHostRuntimeActivityProjection';
import { createTestMetadata } from '../../../../../../cli/src/testkit/backends/sessionMetadata';
import { createPermissionModeQueueState } from '../../../../../../cli/src/agent/runtime/createPermissionModeQueueState';
import { createSessionProviderInputConsumer } from '../../../../../../cli/src/agent/runtime/session/input/sessionProviderInputConsumer';
import { createSessionProviderInputConsumerSessionAdapter } from '../../../../../../cli/src/agent/runtime/waitForNextPermissionModeMessage';
import { applySessionTurnMutation } from '@/app/session/sessionWriteService';
import { featuresRoutes } from '../features/featuresRoutes';
import { sessionPendingRoutes } from '../session/pendingRoutes';
import { createSessionContentEncryption } from '../../../../../../../packages/sdk/src/live/openSessionDataKey.js';
import { registerAccountEncryptionRoutes } from '../account/registerAccountEncryptionRoutes';
import { changesRoutes } from '../changes/changesRoutes';
import { registerSessionCreateOrLoadRoute } from '../session/registerSessionCreateOrLoadRoute';
import { registerSessionDataKeyEnvelopeRoutes } from '../session/registerSessionDataKeyEnvelopeRoutes';
import { registerSessionListingRoutes } from '../session/registerSessionListingRoutes';
import { registerSessionMessageRoutes } from '../session/registerSessionMessageRoutes';
import { registerAccountApiTokenManagementRoutes } from './registerAccountApiTokenManagementRoutes';

function bearer(token: string): Readonly<{ authorization: string }> {
    return { authorization: `Bearer ${token}` };
}

describe('authRoutes (API-token Session and Embed continuity) (integration)', () => {
    let harness: LightSqliteHarness;

    beforeAll(async () => {
        harness = await createLightSqliteHarness({
            tempDirPrefix: 'happier-api-token-session-continuity-',
            initAuth: true,
            env: {
                AUTH_REQUIRED_LOGIN_PROVIDERS: '',
                AUTH_LOGIN_ELIGIBILITY_CACHE_TTL_MS: '0',
                HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
                HAPPIER_FEATURE_SHARING__SESSION__ENABLED: '1',
            },
        });
    }, 120_000);

    // Keep the enrolled Account for the lifetime of this disposable database.
    afterAll(async () => { await harness?.close(); });

    function createTestApp() {
        const fastify = Fastify({ logger: false });
        enableSchemaValidation(fastify);
        const app = fastify.withTypeProvider<ZodTypeProvider>() as unknown as AppFastify;
        enableAuthentication(app);
        registerAccountApiTokenManagementRoutes(app);
        registerSessionCreateOrLoadRoute(app);
        registerSessionDataKeyEnvelopeRoutes(app);
        registerSessionListingRoutes(app);
        return app;
    }

    it.each([false, true])('opens a Home-written Plain Session with a frame child (Send: %s)', async send => {
        const app = createTestApp();
        const account = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: 'plain' } });
        const signed = await auth.createToken(account.id, undefined, { kind: 'account', authority: 'present_user', signIn: 'new' });
        const embedConfig = EmbedConfigV1Schema.parse({
            v: 1, ui: { attachments: false }, newChat: null,
            organization: { folderId: null, tagIds: [] }, style: null,
        });
        const origin = 'https://embed.test';
        const contentHeaders = buildAccountStoredContentCompatibilityHttpHeadersV1(
            CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION,
        );
        let client: ReturnType<typeof connect> | undefined;
        const frame = tweetnacl.box.keyPair();
        try {
            await getOrCreateServerIdentityId();
            const endpoint = await app.listen({ host: '127.0.0.1', port: 0 });
            const written = await app.inject({
                method: 'POST', url: '/v1/sessions', headers: { ...bearer(signed), ...contentHeaders },
                payload: { tag: randomUUID(), encryptionMode: 'plain', metadataLayoutVersion: 1,
                    sharedMetadata: { ciphertext: '{"v":1}' }, ownerMetadata: { t: 'plain', v: { v: 1 } },
                    agentState: null, dataEncryptionKey: null },
            });
            expect(written.statusCode).toBe(200);
            const { id: sessionId } = V2SessionByIdResponseSchema.parse({ session: written.json().session }).session;
            const issued = await app.inject({
                method: 'POST', url: ACCOUNT_API_TOKENS_CREATE_HTTP_PATH_V1, headers: bearer(signed),
                payload: {
                    tokenId: randomUUID(), label: plainPrivateLabel('Synthetic Plain Embed'),
                    embedConfig, grant: buildEmbedParentGrantV1({
                        send, approve: false, changeModel: false, models: null,
                        permissionModes: null, sites: [origin], create: null,
                    }, embedConfig),
                },
            });
            expect(issued.statusCode).toBe(200);
            const { token } = AccountApiTokensCreateActionOutputV1Schema.parse(issued.json());
            client = connect({ endpoint, token });
            const issuedChild = await client.embed.createCredential({ sessionId, expiresInSeconds: 900,
                embedPublicKey: encodeBase64(frame.publicKey, 'base64url') });
            const bridge = projectEmbedCredentialV1(issuedChild);
            expect(bridge.sessionKey).toBeUndefined();
            expect('sessionOptions' in bridge).toBe(false);
            const self = await app.inject({ method: 'GET', url: ACCOUNT_API_TOKEN_SELF_HTTP_PATH_V1,
                headers: { ...bearer(bridge.token), origin } });
            expect(self.statusCode).toBe(200);
            const grant = AccountApiTokenSelfV1Schema.parse(self.json()).grant;
            expect(evaluateApiTokenGrantV1({ grant, actionId: SESSION_OPEN_ACTION_ID_V1,
                target: { kind: 'session', sessionId } }).ok).toBe(send);
            expect(evaluateApiTokenGrantV1({ grant, actionId: SESSION_OPEN_ACTION_ID_V1,
                target: { kind: 'session', sessionId: randomUUID() } }).ok).toBe(false);
            const reopened = await app.inject({ method: 'GET', url: '/v2/sessions/' + sessionId,
                headers: { ...bearer(bridge.token), origin, ...contentHeaders } });
            expect(reopened.statusCode).toBe(200);
            expect(V2SessionByIdResponseSchema.parse(reopened.json()).session).toMatchObject({
                id: sessionId, encryptionMode: 'plain', dataEncryptionKey: null, metadata: '{"v":1}',
            });
        } finally {
            frame.secretKey.fill(0);
            try { await client?.close(); }
            finally { await app.close(); }
        }
    });

    it('recovers current Session delivery beyond change retention, opens and renews the Embed and refuses outside scope', async () => {
        const app = createTestApp();
        registerSessionMessageRoutes(app);
        registerAccountEncryptionRoutes(app);
        changesRoutes(app);
        sessionPendingRoutes(app);
        featuresRoutes(app);
        const closeSockets = startSocket(app);
        const clients: ReturnType<typeof connect>[] = [];
        const keys: Uint8Array[] = [];
        const recoverySeed = 67;
        const previousRoot = deriveAccountContentRootV2(new Uint8Array(32).fill(recoverySeed));
        keys.push(previousRoot);

        const contentHeaders = buildAccountStoredContentCompatibilityHttpHeadersV1(
            CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION,
        );
        const createSession = async (
            signed: string,
            writer: { suite: 'legacy'; recipientPublicKey: Uint8Array; recipientSecretKey: Uint8Array }
                | { suite: 'self'; contentRoot: Uint8Array; launch?: { machineId: string; installationId: string } },
        ) => {
            const policy = await app.inject({
                method: 'GET', url: ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1, headers: bearer(signed),
            });
            expect(policy.statusCode).toBe(200);
            const currentness = AccountEncryptionCurrentnessResponseSchema.parse(policy.json());
            const dataKey = randomBytes(32);
            keys.push(dataKey);
            const content = createSessionContentEncryption(dataKey);
            const response = await app.inject({
                method: 'POST', url: '/v1/sessions',
                headers: {
                    ...bearer(signed), ...contentHeaders,
                    ...(writer.suite === 'self' && writer.launch
                        ? { [SESSION_LAUNCH_HEADER_V1]: JSON.stringify(writer.launch) } : {}),
                },
                payload: {
                    tag: randomUUID(), encryptionMode: 'e2ee', metadataLayoutVersion: 1,
                    sharedMetadata: { ciphertext: await content.encryptRaw({ v: 1 }) },
                    ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({
                        writePolicy: admitAccountWritePolicy({
                            mode: currentness.mode, accountScopedWriteV2At: currentness.accountScopedWriteV2At ?? null,
                        }),
                        material: writer.suite === 'legacy'
                            ? { type: 'dataKey', machineKey: writer.recipientSecretKey }
                            : { type: 'contentRoot', contentRoot: writer.contentRoot },
                        ownerMetadata: SessionOwnerMetadataV1Schema.parse({ v: 1 }), randomBytes,
                    }),
                    agentState: null,
                    dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({
                        purpose: 'session', dataKey, randomBytes,
                        ...(writer.suite === 'legacy'
                            ? { suite: 'legacy', recipientPublicKey: writer.recipientPublicKey }
                            : { suite: 'self', contentRoot: writer.contentRoot }),
                    }), 'base64'),
                },
            });
            expect(response.statusCode).toBe(200);
            return V2SessionByIdResponseSchema.parse({ session: response.json().session }).session.id;
        };

        try {
            const serverIdentityId = await getOrCreateServerIdentityId();
            const endpoint = await app.listen({ host: '127.0.0.1', port: 0 });
            const retained: { legacy?: string; predecessor?: string } = {};
            const fixture = await createRotatedE2eeAccount({
                seed: recoverySeed,
                beforeEnrollment: async (accountId, retainedContent) => {
                    const signed = await auth.createToken(accountId, undefined, {
                        kind: 'account', authority: 'present_user', signIn: 'new',
                    });
                    retained.legacy = await createSession(signed, {
                        suite: 'legacy', recipientPublicKey: retainedContent.publicKey,
                        recipientSecretKey: retainedContent.secretKey,
                    });
                },
                beforeRotation: async (accountId, _retainedContentPublicKey, predecessorRecipient) => {
                    keys.push(predecessorRecipient.secretKey);
                    // Before rotation, Home admits a SELF write only from an owned, ready installation.
                    const launch = { machineId: randomUUID(), installationId: randomUUID() };
                    const installation = tweetnacl.sign.keyPair();
                    keys.push(installation.secretKey);
                    await db.machine.create({ data: {
                        id: launch.machineId, accountId, metadata: '{}', installationId: launch.installationId,
                        installationPublicKey: Buffer.from(installation.publicKey),
                        contentRootUpgradeV1: await createReadyMachineContentRootSlot({
                            ...launch, accountId, installation, currentRecipient: predecessorRecipient,
                        }),
                    } });
                    const signed = await auth.createToken(accountId, undefined, {
                        kind: 'account', authority: 'present_user', signIn: 'new',
                    });
                    retained.predecessor = await createSession(signed, { suite: 'self', contentRoot: previousRoot, launch });
                },
            });
            const { accountId, retiredContent, rotatedRoot, currentRecipient } = fixture;
            keys.push(retiredContent.secretKey, rotatedRoot, currentRecipient.secretKey);
            const { legacy, predecessor } = retained;
            if (!legacy || !predecessor) throw new Error('Expected the two Sessions written before rotation');

            const signed = await auth.createToken(accountId, undefined, {
                kind: 'account', authority: 'present_user', signIn: 'new',
            });
            const { seq: oldCursor } = await db.account.findUniqueOrThrow({ where: { id: accountId }, select: { seq: true } });
            const unshared = await createSession(signed, { suite: 'self', contentRoot: rotatedRoot });
            const current = await createSession(signed, { suite: 'self', contentRoot: rotatedRoot });
            const issue = async (mode: 'current-sdk' | 'embed') => {
                const embed = mode === 'embed';
                const tokenId = randomUUID();
                const wrappingSecret = randomBytes(32);
                keys.push(wrappingSecret);
                const context = { tokenId, accountId, serverIdentityId, contentPublicKey: encodeBase64(retiredContent.publicKey, 'base64') };
                const currentContext = { ...context, accountXWingPublicKey: encodeBase64(currentRecipient.publicKey, 'base64url') };
                const embedConfig = EmbedConfigV1Schema.parse({
                    v: 1, ui: { attachments: false }, newChat: null,
                    organization: { folderId: null, tagIds: [] }, style: null,
                });
                const grant = buildEmbedParentGrantV1({
                    send: embed, approve: false, changeModel: false, models: null,
                    permissionModes: embed ? ['default'] : null, sites: ['https://embed.test'], create: null,
                }, embedConfig);
                const embedRecipient = embed ? await createApiTokenEmbedSessionRecipientV1(wrappingSecret) : null;
                if (embedRecipient) keys.push(embedRecipient.secretKey);
                const access = embedRecipient
                    ? { v: 3 as const, serverIdentityId, contentPublicKey: context.contentPublicKey,
                        embedSessionRecipientPublicKey: encodeBase64(embedRecipient.publicKey, 'base64url'),
                        embedSessionRecipientBinding: sealEmbedSessionRecipientBindingV1({ contentRoot: rotatedRoot, randomBytes, target: {
                            homeId: serverIdentityId, accountId, embedTokenId: tokenId, targets: { sessions: [legacy], machines: [] },
                            recipientPublicKey: encodeBase64(embedRecipient.publicKey, 'base64url') } }) }
                    : await wrapApiTokenEncryptionAccessV2({ context: currentContext, wrappingSecret,
                        contentPrivateKey: retiredContent.secretKey, contentRoot: rotatedRoot, randomBytes });
                const issued = await app.inject({
                    method: 'POST', url: ACCOUNT_API_TOKENS_CREATE_HTTP_PATH_V1, headers: bearer(signed),
                    payload: {
                        tokenId, label: await prepareCurrentE2eeAccountApiTokenLabel(accountId, tokenId, 'Synthetic integration grant'),
                        encryption: { access },
                        ...(embed ? { embedConfig, grant: { ...grant, targets: { sessions: [legacy], machines: [] } } } : {}),
                    },
                });
                expect(issued.statusCode, 'Settings can issue the restricted Session recipient').toBe(200);
                const { token } = AccountApiTokensCreateActionOutputV1Schema.parse(issued.json());
                const client = connect({ endpoint, token: formatAccountApiTokenCredentialV1({
                    bearer: token, accountId, serverIdentityId, contentPublicKey: context.contentPublicKey,
                    ...(embed ? {} : { accountXWingPublicKey: currentContext.accountXWingPublicKey }),
                    wrappingSecret: encodeBase64(wrappingSecret, 'base64url'),
                }) });
                clients.push(client);
                return { client, token, tokenId, recipientPublicKey: embedRecipient?.publicKey, grant };
            };

            const { client: sdk } = await issue('current-sdk');
            for (const [label, sessionId] of [['current', current], ['retained standalone', legacy]] as const) {
                const live = await sdk.sessions.get(sessionId).live();
                try {
                    expect(live.getSnapshot().lockedReason, label).toBeNull();
                    expect(live.getSnapshot().metadata, label).not.toBeNull();
                } finally { await live.close(); }
            }
            await expect(sdk.sessions.get(predecessor).live()).rejects.toMatchObject({ code: 'session_content_locked' });

            const { client: embed, token: embedBearer, tokenId: embedParentId, recipientPublicKey, grant } = await issue('embed');
            if (!recipientPublicKey) throw new Error('Settings did not create an Embed recipient');
            const frame = tweetnacl.box.keyPair();
            keys.push(frame.secretKey);
            const frameInput = { embedPublicKey: encodeBase64(frame.publicKey, 'base64url'), expiresInSeconds: 900 };
            const input = { ...frameInput, sessionId: current };
            await expect(embed.embed.createCredential(input)).rejects.toMatchObject({ code: 'api_token_child_invalid' });

            const proofTarget = (sessions: string[]) => ({ homeId: serverIdentityId, accountId, embedTokenId: embedParentId,
                recipientPublicKey: encodeBase64(recipientPublicKey, 'base64url'), targets: { sessions, machines: [] } });
            const updateScope = async (sessions: string[], proof: Readonly<{ embedSessionRecipientBinding?: string | null }> = {
                embedSessionRecipientBinding: sealEmbedSessionRecipientBindingV1({ contentRoot: rotatedRoot, randomBytes, target: proofTarget(sessions) }),
            }) => app.inject({
                method: 'POST', url: ACCOUNT_API_TOKENS_UPDATE_HTTP_PATH_V1, headers: bearer(signed),
                payload: { tokenId: embedParentId, grant: { ...grant, targets: { sessions, machines: [] } }, ...proof },
            });
            const unproven = await updateScope([legacy, current], {});
            expect(unproven.statusCode, 'new targets need the owner’s proof').toBe(409);
            expect(unproven.json()).toEqual({ error: 'embed_session_binding_required' });
            expect((await updateScope([legacy, current])).statusCode).toBe(200);
            await expect(embed.embed.createCredential(input)).rejects.toMatchObject({ code: 'session_key_pending' });

            const layout0 = await createSession(signed, { suite: 'self', contentRoot: rotatedRoot });
            // Preserve a real owner envelope while projecting the retained layout.
            await db.session.update({ where: { id: layout0 }, data: { metadataLayoutVersion: 0, ownerMetadata: null } });
            expect((await updateScope([legacy, current, layout0])).statusCode).toBe(200);
            const retainedDetail = await app.inject({
                method: 'GET', url: '/v2/sessions/' + layout0,
                headers: { ...bearer(embedBearer), ...contentHeaders, [SESSION_DETAIL_EMBED_RECIPIENT_HEADER]: '1' },
            });
            expect(retainedDetail.statusCode).toBe(200);
            expect(V2SessionByIdResponseSchema.parse(retainedDetail.json()).session.metadataLayoutVersion).toBe(0);
            expect((await updateScope([legacy, current])).statusCode).toBe(200);

            await pruneAgedAccountChangesOnce({ cutoff: new Date(), batchSize: 1_000, dryRun: false });
            const oldChanges = await app.inject({ method: 'GET', url: `/v2/changes?after=${oldCursor}`, headers: bearer(signed) });
            expect(oldChanges.statusCode).toBe(410);
            expect(oldChanges.json()).toMatchObject({ error: 'cursor-gone' });
            const readDue = async () => {
                const response = await app.inject({ method: 'GET', url: SESSION_DATA_KEY_ENVELOPE_DUE_PATH_V1, headers: bearer(signed) });
                expect(response.statusCode, 'recovery can read due envelopes after change retention').toBe(200);
                return SessionDataKeyEnvelopeDuePageV1Schema.parse(response.json());
            };
            const { items, embeds, nextCursor } = await readDue();
            const recipient = { kind: 'embed', embedTokenId: embedParentId, recipientPublicKey: encodeBase64(recipientPublicKey, 'base64url') };
            expect(items).toHaveLength(2);
            expect(items, 'an older owner copy waits for a delivery like any other').toEqual(expect.arrayContaining([
                { sessionId: legacy, recipient }, { sessionId: current, recipient },
            ]));
            expect(nextCursor).toBeNull();
            expect(embeds).toHaveLength(1);
            expect(embeds[0]).toMatchObject({ embedTokenId: embedParentId, targets: { sessions: [legacy, current], machines: [] } });
            expect(verifyEmbedSessionRecipientBindingV1({ binding: embeds[0]!.binding, contentRoot: rotatedRoot,
                expected: proofTarget([legacy, current]) }), 'the Home returns the owner’s proof unchanged').toBe(true);
            const pending = items[0]?.recipient;
            if (pending?.kind !== 'embed') throw new Error('Recovery omitted the active Embed recipient');
            const sealToEmbed = async (sessionId: string, openOwnerCopy: (envelope: Uint8Array) => Uint8Array | null) => {
                const target = await app.inject({ method: 'GET', url: '/v2/sessions/' + sessionId,
                    headers: { ...bearer(signed), ...contentHeaders } });
                expect(target.statusCode).toBe(200);
                const ownerSession = V2SessionByIdResponseSchema.parse(target.json()).session;
                const sessionDataKey = openOwnerCopy(decodeBase64(SessionDataKeyEnvelopeBytesV1Schema.parse(ownerSession.dataEncryptionKey)));
                if (!sessionDataKey) throw new Error('The owner could not open the Session');
                keys.push(sessionDataKey);
                return (await sealSessionEmbedRecipientEnvelopeV1({
                    ...pending, serverIdentityId, accountId, sessionId, sessionDataKey, randomBytes,
                })).encryptedDataKey;
            };
            const encryptedDataKey = await sealToEmbed(current, envelope =>
                openEncryptedDataKeyEnvelopeV1({ envelope, contentRoot: rotatedRoot, purpose: 'session' }));
            const publish = (sessionId: string, sealed = encryptedDataKey) => app.inject({ method: 'PATCH', url: `/v2/sessions/${sessionId}/data-key/envelopes`,
                headers: bearer(signed), payload: { delivery: pending, encryptedDataKey: sealed } });
            const outside = await publish(unshared);
            expect(outside.statusCode).toBe(409);
            expect(outside.json()).toEqual({ error: 'recipient_changed' });
            const shared = await publish(current);
            expect(shared.statusCode, 'the shared envelope collection accepts the selected recipient').toBe(200);
            expect(PatchSessionDataKeyEnvelopesResultV1Schema.parse(shared.json())).toEqual({ appliedCount: 1 });
            await expect(embed.embed.createCredential({ ...frameInput, sessionId: legacy })).rejects.toMatchObject({ code: 'session_key_pending' });
            expect((await readDue()).items).toEqual([{ sessionId: legacy, recipient }]);
            expect((await publish(legacy, await sealToEmbed(legacy, envelope =>
                openEncryptedDataKeyEnvelopeV1({ envelope, recipientSecretKeyOrSeed: retiredContent.secretKey })))).statusCode).toBe(200);
            expect(await readDue()).toEqual({ items: [], embeds: [], nextCursor: null });
            const recipientDetail = await app.inject({
                method: 'GET', url: '/v2/sessions/' + current,
                headers: { ...bearer(embedBearer), ...contentHeaders, [SESSION_DETAIL_EMBED_RECIPIENT_HEADER]: '1' },
            });
            expect(recipientDetail.statusCode, 'the scoped recipient detail serializes after delivery').toBe(200);
            const scopedSession = V2SessionByIdResponseSchema.parse(recipientDetail.json()).session;
            expect(scopedSession).toMatchObject({ id: current, agentState: null, share: { accessLevel: 'view' } });
            expect(Object.hasOwn(scopedSession, 'ownerMetadata')).toBe(false);
            expect(scopedSession.effectiveAccess).toBeUndefined();
            await expect(embed.embed.createCredential({ ...frameInput, sessionId: unshared }))
                .rejects.toMatchObject({ code: 'api_token_child_invalid' });
            let previousTokenId: string | undefined;
            for (const reason of ['initial', 'renewal']) {
                const credential = await embed.embed.createCredential(input);
                expect(credential.tokenId, reason).not.toBe(previousTokenId);
                previousTokenId = credential.tokenId;
                const bridge = projectEmbedCredentialV1(credential);
                const frameKey = openEncryptedDataKeyEnvelopeV1({
                    envelope: decodeBase64(EmbedSessionKeyV1Schema.parse(bridge.sessionKey)),
                    recipientSecretKeyOrSeed: frame.secretKey,
                });
                if (!frameKey) throw new Error('Frame could not open the delivered key');
                keys.push(frameKey);
                const response = await app.inject({
                    method: 'GET', url: '/v2/sessions/' + current,
                    headers: { ...bearer(bridge.token), origin: 'https://embed.test', ...contentHeaders },
                });
                expect(response.statusCode).toBe(200);
                const row = V2SessionByIdResponseSchema.parse(response.json()).session;
                await expect(createSessionContentEncryption(frameKey).decryptRaw(row.metadata)).resolves.toEqual({ v: 1 });
            }
            await expect(embed.embed.createCredential({ ...frameInput, sessionId: legacy })).resolves.toMatchObject({
                sessionKey: expect.any(String),
            });
            const credential = projectEmbedCredentialV1(await embed.embed.createCredential(input));
            const frameKey = openEncryptedDataKeyEnvelopeV1({
                envelope: decodeBase64(EmbedSessionKeyV1Schema.parse(credential.sessionKey)),
                recipientSecretKeyOrSeed: frame.secretKey,
            });
            if (!frameKey) throw new Error('The frame could not open this Session');
            keys.push(frameKey);
            const sessionDataKey = keys.find(key => key !== frameKey && Buffer.from(key).equals(frameKey));
            if (!sessionDataKey) throw new Error('The runner did not have the same Session key');
            const metadata = createTestMetadata({ path: harness.baseDir });
            const machine = await db.machine.create({ data: { id: randomUUID(), accountId, metadata: '{}' } });
            await db.accessKey.create({ data: { accountId, machineId: machine.id, sessionId: current, data: 'fixture' } });
            const credentials = { token: signed, encryption: { type: 'dataKey' as const,
                publicKey: retiredContent.publicKey, machineKey: retiredContent.secretKey, contentRoot: rotatedRoot,
                accountXWingPublicKey: currentRecipient.publicKey } };
            const runner = new ApiSessionClient(signed, { id: current, seq: 0, encryptionMode: 'e2ee',
                encryptionKey: sessionDataKey, encryptionVariant: 'dataKey', metadata, metadataVersion: 0,
                agentState: null, agentStateVersion: 0 }, {
                metadataAuthority: { kind: 'owner', credentials, readCurrentCredentials: async () => credentials },
                localMachineId: machine.id,
                initialRegisteredSessionStateFieldMutations: [createInitialHostRuntimeActivityMutation({
                    sessionId: current, agentRuntimeApplicability: 'supported',
                })],
                transport: { serverId: serverIdentityId, serverUrl: endpoint, resolveToken: async () => signed,
                    createSessionSocketTransport: binding => createSessionSocketTransport({ ...binding, token: signed,
                        serverUrl: endpoint, accessKeyBinding: 'preestablished' }) },
            });
            try {
                const { messageQueue } = createPermissionModeQueueState({
                    session: runner, agentTargetKey: 'agent:happier.agent.claude/claude', initialPermissionMode: 'default',
                });
                const consumer = createSessionProviderInputConsumer({ messageQueue,
                    session: createSessionProviderInputConsumerSessionAdapter(runner),
                    pendingQueueDeliveryTiming: 'after_foreground_ready' });
                const signal = AbortSignal.timeout(15_000);
                const capabilities = await app.inject({ method: 'GET', url: '/v1/features' });
                expect(capabilities.statusCode, capabilities.body).toBe(200);
                expect(capabilities.json().capabilities.session).toMatchObject({ publisherAuthority: { protocolVersion: 1 } });
                const claim = await runner.claimCurrentSessionPublisherAuthorityForStartup(signal).catch((cause: unknown) => {
                    throw new Error('The runner did not claim live publication', { cause });
                });
                expect(claim).toMatchObject({ status: 'claimed' });
                await runner.updateRuntimeActivityProjection({ runtimeActivityState: 'idle', runtimeActivityActiveCount: 0 });
                const localId = randomUUID();
                const text = 'Private Embed input';
                const ciphertext = await createSessionContentEncryption(frameKey).encryptRaw({
                    role: 'user', content: { type: 'text', text },
                });
                const sent = await app.inject({ method: 'POST', url: `/v2/sessions/${current}/pending`,
                    headers: { ...bearer(credential.token), ...contentHeaders, origin: 'https://embed.test' },
                    payload: { localId, ciphertext, messageRole: 'user', requestedAction: { v: 1, kind: 'enqueue' } },
                });
                expect(sent.statusCode, sent.body).toBe(200);
                expect(sent.json()).toMatchObject({ pending: { localId } });
                const input = await consumer.waitForNextInput({ abortSignal: signal }).catch((cause: unknown) => {
                    throw new Error('The provider runner did not receive admitted Embed input', { cause });
                });
                expect(input).toMatchObject({ message: { text, localId, actionRequestAttributionV1: {
                    // An Embed's visitor is another person, whom the Home can't name.
                    requester: null, fromAnotherPerson: true, persona: { sessionId: current, serverId: serverIdentityId },
                } } });
                const key = { sessionId_localId: { sessionId: current, localId } };
                const stored = await db.sessionMessage.findUniqueOrThrow({ where: key });
                expect(JSON.stringify(stored.content)).not.toContain(text);
                const turnId = randomUUID();
                expect(await applySessionTurnMutation({ actorUserId: accountId, authentication: createPresentUserSessionAccessAuthentication(),
                    mutation: { v: 1, sessionId: current, turnId, action: 'begin', startingInputId: localId,
                        mutationId: randomUUID(), observedAt: Date.now() } })).toMatchObject({ ok: true });
                await runner.observeProviderInputSettlement({ kind: 'accepted', localId, userMessageSeq: stored.seq,
                    providerTurnId: turnId, providerDeliveryKind: 'newTurn', acceptedAtMs: Date.now() });
                expect(await db.sessionMessage.findUnique({ where: key })).toMatchObject({ acceptedTurnId: turnId });
            } finally {
                await runner.close();
            }
            const fullFormatTokenId = randomUUID();
            const encryptionAccess = wrapApiTokenEncryptionAccessV1({ wrappingSecret: randomBytes(32), randomBytes, contentPrivateKey: retiredContent.secretKey,
                context: { tokenId: fullFormatTokenId, accountId, serverIdentityId, contentPublicKey: encodeBase64(retiredContent.publicKey, 'base64') } });
            const withAccountKey = await app.inject({ method: 'POST', url: ACCOUNT_API_TOKENS_CREATE_HTTP_PATH_V1, headers: bearer(signed), payload: {
                tokenId: fullFormatTokenId, label: await prepareCurrentE2eeAccountApiTokenLabel(accountId, fullFormatTokenId, 'Synthetic integration grant'),
                encryption: { access: encryptionAccess }, grant,
                embedConfig: { v: 1, ui: { attachments: false }, newChat: null, organization: { folderId: null, tagIds: [] }, style: null } } });
            expect(withAccountKey.json().error, 'an Embed never receives an Account key').toBe('credential_scope_denied');
            expect((await updateScope([legacy])).statusCode).toBe(200);
            await expect(embed.embed.createCredential(input)).rejects.toMatchObject({ code: 'api_token_child_invalid' });
            const narrowed = await publish(current);
            expect(narrowed.statusCode).toBe(409);
            expect(narrowed.json()).toEqual({ error: 'recipient_changed' });

            // The owner refreshes their own copy after replacing the recovery key. The Embed keeps the copy it received.
            const readOwned = async () => {
                const response = await app.inject({ method: 'GET', url: '/v2/sessions/' + legacy, headers: { ...bearer(signed), ...contentHeaders } });
                expect(response.statusCode, response.body).toBe(200);
                return V2SessionByIdResponseSchema.parse(response.json()).session;
            };
            const owned = await readOwned();
            const openedCopy = SessionDataKeyEnvelopeBytesV1Schema.parse(owned.dataEncryptionKey);
            const legacyKey = openEncryptedDataKeyEnvelopeV1({ envelope: decodeBase64(openedCopy), recipientSecretKeyOrSeed: retiredContent.secretKey });
            if (!legacyKey) throw new Error('Expected the owner to open the old-format Session');
            keys.push(legacyKey);
            const { signedXWingRecipient } = AccountEncryptionCurrentnessResponseSchema.parse((await app.inject({ method: 'GET',
                url: `${ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1}?recipient=seal`, headers: bearer(signed) })).json());
            const refreshedCopy = await refreshOwnResourceKeyCopyV1({
                purpose: 'session', dataKey: legacyKey, openedDataEncryptionKey: openedCopy, randomBytes,
                opensContent: async key => await createSessionContentEncryption(key).decryptRaw(owned.metadata) !== null,
                ownRecipient: await requireOwnAccountSealRecipientV1({ homeId: serverIdentityId, signedXWingRecipient,
                    own: { accountId, xWingPublicKey: currentRecipient.publicKey } }),
                commit: async ({ expectedDataEncryptionKey, recipientKeyEnvelopes }) => {
                    const response = await app.inject({ method: 'PATCH', url: `/v2/sessions/${legacy}/data-key/envelopes`, headers: bearer(signed),
                        payload: { entries: recipientKeyEnvelopes, expectedOwnerDataEncryptionKey: expectedDataEncryptionKey } });
                    expect(response.statusCode, response.body).toBe(200);
                    expect(response.json()).toEqual({ appliedCount: 1 });
                    return { appliedRecipientAccountIds: [accountId], skippedRecipientAccountIds: [] };
                },
            });
            expect((await readOwned()).dataEncryptionKey === refreshedCopy).toBe(true);
            expect(Boolean((await embed.embed.createCredential({ ...frameInput, sessionId: legacy })).sessionKey)).toBe(true);
            expect(await readDue()).toEqual({ items: [], embeds: [], nextCursor: null });

            // A managed guest seals the owner's copy to the owner's public recipient at birth.
            const managedKey = new Uint8Array(randomBytes(32));
            keys.push(managedKey);
            const guestKeys = tweetnacl.sign.keyPair();
            const [guest, controller] = await Promise.all([guestKeys.publicKey, tweetnacl.sign.keyPair().publicKey].map(publicKey =>
                db.machine.create({ data: { id: randomUUID(), accountId, metadata: '{}', installationId: randomUUID(),
                    installationPublicKey: Buffer.from(publicKey) } })));
            const resource = await db.managedMachine.create({ data: { homeId: serverIdentityId, custodianAccountId: accountId,
                enrolledMachineId: guest!.id, controllerMachineId: controller!.id, controllerInstallationId: controller!.installationId!,
                admittedActionRequestId: randomUUID(), admittedInput: { enrollmentAccountId: accountId }, launch: {}, retention: {},
                wakeOnAcceptedMessage: false, allocation: 'bound' } });
            const kem = await loadXWingDraft11();
            const ownerRecipient = (await inTx(tx => readCurrentAccountResourceRecipientsInTx(tx, [accountId]))).get(accountId)?.recipient;
            if (!ownerRecipient) throw new Error('Expected the owner’s current recipient');
            const ownerCopy = prepareVerifiedOtherResourceRecipientEnvelopeV1({ recipient: ownerRecipient, dataKey: managedKey, kem, purpose: 'session', randomBytes });
            const { accountScopedWriteV2At } = await db.account.findUniqueOrThrow({ where: { id: accountId }, select: { accountScopedWriteV2At: true } });
            const birth = {
                tag: randomUUID(), encryptionMode: 'e2ee', metadataLayoutVersion: 1,
                sharedMetadata: { ciphertext: await createSessionContentEncryption(managedKey).encryptRaw({ v: 1 }) },
                ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({ ownerMetadata: { v: 1 }, randomBytes,
                    material: { type: 'contentRoot', contentRoot: rotatedRoot },
                    writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: accountScopedWriteV2At?.getTime() ?? null }) }),
                managedCreation: { homeId: serverIdentityId, managedId: resource.id,
                    controller: { machineId: controller!.id, installationId: controller!.installationId! } },
                dataEncryptionKey: ownerCopy.encryptedDataKey,
                ownerRecipientContentPublicKeyFingerprint: ownerCopy.recipientContentPublicKeyFingerprint,
            };
            const born = await app.inject({ method: 'POST', url: '/v1/sessions', payload: birth, headers: { ...bearer(signed), ...contentHeaders,
                [MANAGED_SESSION_BIRTH_HEADER_V1]: JSON.stringify({ machineId: guest!.id, proof: signMachineInstallationProof({
                    privateKey: guestKeys.secretKey, payload: buildManagedSessionBirthProofPayloadV1({ accountId, machineId: guest!.id,
                        installationId: guest!.installationId!, body: birth }) }) }) } });
            expect(born.statusCode, born.body).toBe(200);
            const managed: string = born.json().session.id;

            const personSecret = new Uint8Array(randomBytes(32));
            keys.push(personSecret);
            const person = await db.account.create({ data: { encryptionMode: 'e2ee',
                ...createSignedAccountContentBinding(undefined, tweetnacl.sign.keyPair.fromSeed(personSecret)) } });
            await db.userRelationship.create({ data: { fromUserId: accountId, toUserId: person.id, status: 'friend' } });
            const authentication = createPresentUserSessionAccessAuthentication();
            const access = { actorAccountId: accountId, sessionId: managed, subject: { kind: 'account', accountId: person.id }, authentication } as const;
            expect(await inTx(tx => putSessionAccessGrantInTx(tx, { ...access, grant: { accessLevel: 'view', canApprovePermissions: false } })))
                .toMatchObject({ ok: true, changed: true });
            await enrollE2eeFixtureAccount(person.id, personSecret);
            const personToken = await auth.createToken(person.id, undefined, { kind: 'account', authority: 'present_user', signIn: 'new' });

            const managedInput = { ...frameInput, sessionId: managed };
            // Without a proof the owner's App never delivers, so the Embed isn't told to wait.
            expect((await updateScope([managed], { embedSessionRecipientBinding: null })).statusCode).toBe(200);
            await expect(embed.embed.createCredential(managedInput)).rejects.not.toMatchObject({ code: 'session_key_pending' });
            expect((await readDue()).items.filter(({ recipient: due }) => due.kind === 'embed')).toEqual([]);
            expect((await updateScope([managed])).statusCode).toBe(200);
            await expect(embed.embed.createCredential(managedInput)).rejects.toMatchObject({ code: 'session_key_pending' });
            const managedDue = (await readDue()).items;
            expect(managedDue).toEqual([
                { sessionId: managed, recipient: expect.objectContaining({ kind: 'account', accountId: person.id }) },
                { sessionId: managed, recipient },
            ]);
            const personDue = managedDue[0]?.recipient;
            if (personDue?.kind !== 'account') throw new Error('Expected the waiting person');
            const personCopy = await sealCurrentSessionAccountRecipientV1({ actor: null, currentRecipient: personDue.currentRecipient,
                accountId: person.id, homeId: serverIdentityId, sessionDataKey: managedKey, randomBytes });
            if (personCopy.kind !== 'prepared') throw new Error('Expected a sealed key for the waiting person');
            const deliver = (payload: object) => app.inject({ method: 'PATCH', url: `/v2/sessions/${managed}/data-key/envelopes`, headers: bearer(signed), payload });
            const personDelivery = { delivery: { kind: 'account', directGrantId: personDue.directGrantId }, entries: [personCopy.entry] };
            const embedCopy = await sealSessionEmbedRecipientEnvelopeV1({ ...pending, serverIdentityId, accountId, sessionId: managed, sessionDataKey: managedKey, randomBytes });
            for (const payload of [personDelivery, { delivery: pending, encryptedDataKey: embedCopy.encryptedDataKey }]) {
                const delivered = await deliver(payload);
                expect(delivered.statusCode, delivered.body).toBe(200);
                expect(delivered.json()).toEqual({ appliedCount: 1 });
            }
            expect(await readDue()).toEqual({ items: [], embeds: [], nextCursor: null });
            const managedFrameKey = openEncryptedDataKeyEnvelopeV1({ recipientSecretKeyOrSeed: frame.secretKey,
                envelope: decodeBase64(EmbedSessionKeyV1Schema.parse(projectEmbedCredentialV1(await embed.embed.createCredential(managedInput)).sessionKey)) });
            expect(managedFrameKey).toEqual(managedKey);
            const readAsPerson = () => app.inject({ method: 'GET', url: '/v2/sessions/' + managed, headers: { ...bearer(personToken), ...contentHeaders } });
            const personRow = await readAsPerson();
            expect(personRow.statusCode, personRow.body).toBe(200);
            expect(openEncryptedDataKeyEnvelopeV1({ purpose: 'session', kem,
                envelope: decodeBase64(V2SessionByIdResponseSchema.parse(personRow.json()).session.dataEncryptionKey ?? ''),
                recipient: await createXWingDraft11Recipient(deriveAccountXWingSeedV1(deriveAccountContentRootV2(personSecret))) })).toEqual(managedKey);
            expect(await inTx(tx => deleteSessionAccessGrantInTx(tx, access))).toMatchObject({ ok: true, changed: true });
            expect((await readAsPerson()).statusCode).toBe(404);
            const late = await deliver(personDelivery);
            expect(late.statusCode).toBe(409);
            expect(late.json()).toEqual({ error: 'recipient_changed' });

            const pendingSessions = [unshared];
            for (let index = 1; index < 20; index += 1) {
                pendingSessions.push(await createSession(signed, { suite: 'self', contentRoot: rotatedRoot }));
            }
            const readBatch = async (sessionIds: string[]) => {
                expect((await updateScope(sessionIds)).statusCode).toBe(200);
                let sessionLookups = 0;
                const stop = observeSqliteRequests({ before: ({ model, action }) => {
                    if (model === 'Session' && action === 'findMany') sessionLookups += 1;
                } });
                try {
                    const page = await readDue();
                    expect(page.nextCursor).toBeNull();
                    expect(page.items.map(({ sessionId }) => sessionId).sort()).toEqual([...sessionIds].sort());
                    return sessionLookups;
                } finally { stop(); }
            };
            expect(await readBatch(pendingSessions.slice(0, 2))).toBe(1);
            expect(await readBatch(pendingSessions)).toBe(1);
            const revoked = await app.inject({ method: 'POST', url: ACCOUNT_API_TOKENS_REVOKE_HTTP_PATH_V1,
                headers: bearer(signed), payload: { tokenId: embedParentId } });
            expect(revoked.statusCode).toBe(200);
            expect(revoked.json()).toMatchObject({ revoked: true });
            await expect(embed.embed.createCredential(input)).rejects.toMatchObject({ status: 401 });
        } finally {
            try { await Promise.all(clients.map(client => client.close())); }
            finally {
                for (const key of keys) key.fill(0);
                try { await closeSockets(); }
                finally { await app.close(); }
            }
        }
    });
});
