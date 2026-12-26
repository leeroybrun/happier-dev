import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import type { HTTPMethods } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import tweetnacl from 'tweetnacl';
import * as privacyKit from 'privacy-kit';

import { ACCOUNT_PASSWORD_CHANGE_PATH_V1, ACCOUNT_PASSWORD_MUTATION_CHALLENGE_PATH_V1 } from '@happier-dev/protocol/auth/accountSecurity';
import { buildE2eeAccountPasswordChangeRequestV1 } from '@happier-dev/protocol/auth/accountSecurityCrypto';
import {
    createPasswordEnvelopeAadV1, createPasswordEnvelopeAadV2,
    type PasswordWrappedRecoverySecret, type PasswordWrappedRecoverySecretV2,
} from '@happier-dev/protocol/auth/accountPasswordCredential';
import { TaskResourceV1Schema } from '@happier-dev/protocol/actions/internalTaskActions';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { ENCRYPTED_DATA_KEY_OTHER_TAG } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { frameSessionDataKeyBundleV0 } from '@happier-dev/protocol/crypto/sessionDataKeyBundleV0';
import { openSessionDataKeyBundleV0, sealAesGcmPayloadWebCrypto, sealSessionDataKeyBundleV0 } from '@happier-dev/protocol/crypto/sessionDataKeyBundleWebCrypto';
import { buildDiscussionMutationRequestBodyV1, DISCUSSION_EXACT_MESSAGE_KEY_CONTEXT_ACCEPT_V1, DISCUSSION_HTTP_PATHS_V1,
    DiscussionCreateResponseV1Schema, DiscussionMessagesResponseV1Schema } from '@happier-dev/protocol/discussions/api';
import { DiscussionAttachmentReadResponseV1Schema } from '@happier-dev/protocol/discussions/attachments';
import { DiscussionMessageContentV1Schema } from '@happier-dev/protocol/discussions/content';
import { deriveDiscussionMutationEqualityTagV1, serializeDiscussionMutationEqualityIntentV1 } from '@happier-dev/protocol/discussions/equality';
import { prepareTaskDiscussionKeyV1 } from '@happier-dev/protocol/discussions/taskKeys';
import { INTERNAL_TASK_SOURCE_V1, internalTaskLocalRefV1 } from '@happier-dev/protocol/tasks/entryRefV1';
import { bindTaskResourcePathV1, type TaskResourceClientOptionsV1 } from '@happier-dev/protocol/todos/taskResourceClientV1';
import { DISCUSSION_UPLOAD_CONTENT_TYPE_V1 } from '@happier-dev/transfers';
import {
    ACCOUNT_RECOVERY_HISTORY_PATH_V1,
    AccountRecoveryHistoryReadResponseV1Schema,
    AccountRecoveryRotationResponseV1Schema,
    computeAccountRecoveryHistoryDigestV1,
    computeAccountRecoveryPasswordEnvelopeDigestV1,
    createAccountRecoveryRotationContinuationV1,
    createAccountRecoveryRotationPossessionSigningInputV1,
    type AccountRecoveryRotationFactsV1,
} from '@happier-dev/protocol/auth/accountRecoveryRotation';
import { createKeyChallengeProofSigningInputV3, KeyChallengeV2IssueResponseSchema, type KeyChallengeV2IssueResponse } from '@happier-dev/protocol/auth/keyChallenge';
import { NativeEmailPasswordUnlockResponseV1Schema } from '@happier-dev/protocol/auth/nativeAuthEmailRoutes';
import { openAccountRecoveryHistoryLegacySecretV1, openAccountRecoveryHistoryV1, sealAccountRecoveryHistoryV1 } from '@happier-dev/protocol/auth/recoveryHistoryV1';
import { formatRecoveryKey, parseRecoveryKey } from '@happier-dev/protocol/auth/recoveryKey';
import { signAccountContentKeyBindingV1 } from '@happier-dev/protocol/crypto/accountContentKeyBindingV1';
import { deriveAccountMlDsa65PublicKey, signAccountMlDsa65 } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { createAccountPqEnrollmentSigningInput, createAccountPqPossessionSigningInput } from '@happier-dev/protocol/crypto/accountPqEnrollment';
import { deriveAccountContentRootV2, deriveAccountSigningSeedV2, deriveAccountXWingSeedV1 } from '@happier-dev/protocol/crypto/keyDerivation';
import { projectPrivateLabelForRecipientV1, sealPrivateLabelV1, type PrivateLabelBindingV1, type PrivateLabelReadV1 } from '@happier-dev/protocol/crypto/privateLabelV1';
import { openEncryptedDataKeyEnvelopeV1, sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { computeContentPublicKeyFingerprint } from '@happier-dev/protocol/machines/identity/contentPublicKeyFingerprint';
import { signMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { createMachineDataEncryptionKeyV1 } from '@happier-dev/protocol/machines/machineStoredContent';
import {
    buildMachineContentRootUpgradePathV1,
    computeMachineContentRootRequestIdV1,
    createMachineContentRootDirectAcknowledgementInputV1,
    signMachineContentRootRequestV1,
    type MachineContentRootUpgradeDirectAckV1,
    type MachineContentRootUpgradeRequestV1,
} from '@happier-dev/protocol/machines/identity/contentRootUpgradeV1';
import { projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { sealExternalActionRequestV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { bindExternalActionExecutionAuthorizationHttpPathV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { computeAccountPqBindingDigest, createAccountPqCurrentBindingSigningInput } from '@happier-dev/protocol/crypto/accountPqCurrentBinding';
import { sealMachineInstallationKeySelfBindingV1, signMachineInstallationBindingV1, signMachineInstallationBindingV3, tagMachineInstallationPairingCandidateV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { readCurrentAccountPqBindingInTx } from '@/app/encryption/accountContentKeyAdmission';
import * as terminalProvisioning from '@happier-dev/protocol/crypto/terminalProvisioningV2';
import { createXWingDraft11Recipient, deriveAccountXWingDraft11PublicKey, loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';
import { openMachineInstallationDataKeyEnvelopeV1, sealMachineInstallationDataKeyEnvelopeV1 } from '@happier-dev/protocol/machines/identity/machineInstallationDataKeyV1';
import { requireOwnAccountSealRecipientV1, sealAccountRecipientDataKey } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { registerAccountDirectoryRoutes } from '@/app/accountDirectory/accountDirectoryRoutes';
import { registerDiscussionRoutes } from '@/app/api/routes/discussions/registerDiscussionRoutes';
import { taskRoutes } from '@/app/api/routes/todos/taskRoutes';
import { auth } from '@/app/auth/auth';
import { createPresentUserSessionAccessAuthentication } from '@/app/session/access/sessionAccessAuthentication.testkit';
import { listTaskResourcesInTx } from '@/app/todos/taskResourceService';
import { transitionMachineContentKeyInTx } from '@/app/machines/transitionMachineContentKeyInTx';
import { readOwnSessionContentRootTargetInTx } from '@/app/session/create/readOwnSessionContentRootTargetInTx';
import { createPluginInstallationManifestPublisherSigningInputV1, PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1, stringifyPluginInstallationManifestCanonicalJsonV1 } from '@happier-dev/protocol/plugins/installations/manifests';
import { hashPasswordMaterial } from '@/app/auth/password/passwordMaterialVerifier';
import { storeOpaquePresetLaunch } from '@/app/machines/managed/managedMachineProjection';
import { createEnrolledE2eeFixtureAccount, registerLegacyFullMachine } from '@/testkit/accountEncryption';
import { createRotatedE2eeAccount } from '@/testkit/rotatedAccount';
import { db } from '@/storage/db';
import { inReadSnapshot, inTx } from '@/storage/inTx';
import { createLightSqliteHarness, type LightSqliteHarness } from '@/testkit/lightSqliteHarness';
import { observePrismaReads } from '@/testkit/observePrismaReads';
import { plainPrivateLabel, prepareCurrentE2eeAccountApiTokenLabel } from '@/testkit/privateLabelFixture';
import { withAuthenticatedTestApp } from '../../testkit/sqliteFastify';
import { registerTerminalAuthRequestRoutes } from '../auth/registerTerminalAuthRequestRoutes';
import { resolveTerminalAuthRequestPolicyFromEnv } from '../auth/terminalAuthRequestPolicy';
import { registerNativeEmailPasswordRoutes } from '../auth/registerNativeEmailPasswordRoutes';
import { registerKeyChallengeAuthRoute } from '../auth/registerKeyChallengeAuthRoute';
import { machinesRoutes } from '../machines/machinesRoutes';
import { registerExternalActionRoutes } from '../actions/registerExternalActionRoutes';
import { registerAccountEncryptionRoutes } from './registerAccountEncryptionRoutes';


const rotationPath = '/v1/account/encryption/recovery/rotation';
const homeId = 'srv_recovery_rotation';

const toWire = (bytes: Uint8Array) => encodeBase64(bytes, 'base64url');

async function createRotationAccountFixture(withPassword = true) {
    const recoverySecret = new Uint8Array(randomBytes(32));
    const incumbent = tweetnacl.sign.keyPair.fromSeed(recoverySecret);
    const legacySecret = new Uint8Array(32).fill(42);
    const contentPublicKey = tweetnacl.box.keyPair.fromSecretKey(legacySecret).publicKey;
    const contentPublicKeySig = signAccountContentKeyBindingV1({ accountSigningSecretKey: incumbent.secretKey, contentPublicKey });
    const account = await db.account.create({ data: {
        publicKey: privacyKit.encodeHex(new Uint8Array(incumbent.publicKey)), encryptionMode: 'e2ee',
        contentPublicKey: new Uint8Array(contentPublicKey), contentPublicKeySig,
    } });
    const accountId = account.id;
    const accountSigningPublicKey = toWire(incumbent.publicKey);
    const passwordAuthKey = new Uint8Array(32).fill(43);
    const wrappingKey = new Uint8Array(32).fill(44);
    const nonce = new Uint8Array(12).fill(45);
    const encryption = createCipheriv('aes-256-gcm', wrappingKey, nonce);
    const envelope = { v: 1 as const, accountSigningPublicKey,
        kdf: { algorithm: 'argon2id13' as const, salt: toWire(new Uint8Array(16).fill(46)), opsLimit: 3, memLimitBytes: 67108864, outputBytes: 32 as const },
        cipher: { algorithm: 'aes256gcm' as const, nonce: toWire(nonce) },
    };
    encryption.setAAD(createPasswordEnvelopeAadV1(envelope));
    const ciphertext = Buffer.concat([encryption.update(recoverySecret), encryption.final(), encryption.getAuthTag()]);
    const passwordEnvelope = { ...envelope, cipher: { ...envelope.cipher, ciphertext: toWire(ciphertext) } };
    const email = `rotation-${accountId}@example.test`;
    if (withPassword) {
        await db.accountIdentity.create({ data: { accountId, provider: 'email', providerUserId: email, profile: {} } });
        await db.accountPasswordCredential.create({ data: { accountId, credential: {
            v: 1, kind: 'e2ee_password_envelope', authVerifier: { v: 1, hash: await hashPasswordMaterial(passwordAuthKey) },
            envelope: passwordEnvelope,
        } } });
    }
    const seed = deriveAccountSigningSeedV2(recoverySecret);
    const contentRoot = deriveAccountContentRootV2(recoverySecret);
    const recipient = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(contentRoot));
    const binding = { v: 1 as const, homeId, accountId, ed25519Pk: accountSigningPublicKey, predecessorInstallations: [],
        mlDsa65Pk: toWire(await deriveAccountMlDsa65PublicKey(seed)), xWingDraft11Pk: toWire(recipient.publicKey) };
    const enrollment = { operation: 'enroll_pq' as const, mlDsa65Pk: binding.mlDsa65Pk, xWingDraft11Pk: binding.xWingDraft11Pk,
        incumbentSignature: toWire(tweetnacl.sign.detached(createAccountPqEnrollmentSigningInput(binding), incumbent.secretKey)),
        possessionSignature: toWire(await signAccountMlDsa65(createAccountPqPossessionSigningInput(binding), seed, randomBytes)),
    };
    const token = await auth.createToken(accountId, undefined, { signIn: 'new', kind: 'account', authority: 'present_user' });
    return { accountId, accountSigningPublicKey, token, enrollment, recoverySecret, contentRoot, legacySecret, passwordAuthKey, passwordEnvelope, wrappingKey, email, kdf: envelope.kdf };
}

describe('Account recovery key rotation', () => {
    let harness: LightSqliteHarness;
    beforeAll(async () => {
        harness = await createLightSqliteHarness({ tempDirPrefix: 'account-recovery-rotation-', initAuth: true, initFiles: true, env: {
            HAPPIER_SERVER_IDENTITY_ID: homeId,
            HAPPIER_PUBLIC_SERVER_URL: 'https://rotation.example.test',
            HAPPIER_FEATURE_AUTH_LOGIN__KEY_CHALLENGE_ENABLED: '1',
            HAPPIER_FEATURE_AUTH_EMAIL_PASSWORD__ENABLED: 'true',
            HAPPIER_FEATURE_SESSIONS__ENABLED: '1',
            HAPPIER_FEATURE_SESSIONS_CONVERSATIONS__ENABLED: '1',
            AUTH_REQUIRED_LOGIN_PROVIDERS: '',
        } });
    }, 120_000);
    afterEach(() => { harness.resetEnv(); });
    afterAll(async () => { await harness?.close(); });

    it('prepares exact rotation for a signed-in password-backed E2EE Account', async () => {
        const { accountId, accountSigningPublicKey, token, enrollment } = await createRotationAccountFixture();
        const headers = { authorization: `Bearer ${token}` };
        await withAuthenticatedTestApp(app => {
            registerAccountEncryptionRoutes(app);
            registerKeyChallengeAuthRoute(app);
        }, async app => {
            const enrolled = await app.inject({ method: 'PATCH', url: '/v1/account/encryption', headers, payload: enrollment });
            expect(enrolled.statusCode, enrolled.body).toBe(200);
            const read = await app.inject({ method: 'POST', url: rotationPath, headers, payload: { operation: 'read' } });
            expect(read.statusCode, read.body).toBe(200);
            expect(read.json()).toMatchObject({ status: 'ready', homeId, accountId, locator: accountSigningPublicKey,
                passwordRevision: 1, historyCapsule: null });
            const signInId = (await auth.verifyToken(token))?.signIn?.id;
            expect(signInId).toBeTruthy();
            await db.machine.create({ data: { id: randomUUID(), accountId, signInId, metadata: 'test' } });
            const machineRead = await app.inject({ method: 'POST', url: rotationPath, headers, payload: { operation: 'read' } });
            expect(machineRead.statusCode).toBe(403);
            expect(machineRead.json()).toEqual({ error: 'present_user_required' });
        }, { authentication: 'real' });
    });

    it('keeps serving the recovery history to its own person after the Account turns encryption off', async () => {
        const rotated = await createRotatedE2eeAccount();
        const enrolled = await createEnrolledE2eeFixtureAccount();
        // Turning encryption off changes the mode and keeps the binding and its sealed history.
        await db.account.updateMany({ where: { id: { in: [rotated.accountId, enrolled.id] } }, data: { encryptionMode: 'plain' } });
        const signIn = async (accountId: string) => ({ authorization: `Bearer ${await auth.createToken(accountId, undefined, {
            signIn: 'new', kind: 'account', authority: 'present_user' })}` });
        const own = await signIn(rotated.accountId);
        const other = await signIn(enrolled.id);
        const limited = await auth.createApiToken({ accountId: rotated.accountId, tokenId: randomUUID(), label: plainPrivateLabel('Limited') });
        await withAuthenticatedTestApp(registerAccountEncryptionRoutes, async app => {
            const read = (headers: Record<string, string>, accountId: string) => app.inject({ method: 'POST',
                url: ACCOUNT_RECOVERY_HISTORY_PATH_V1, headers, payload: { homeId, accountId } });
            const history = await read(own, rotated.accountId);
            expect(history.statusCode, history.body).toBe(200);
            const { binding, historyCapsule } = AccountRecoveryHistoryReadResponseV1Schema.parse(history.json());
            expect(openAccountRecoveryHistoryV1({ contentRoot: rotated.rotatedRoot, capsule: decodeBase64(historyCapsule, 'base64url'),
                scope: { homeId, accountId: rotated.accountId, locator: decodeBase64(binding.ed25519Pk, 'base64url') } }))
                .toMatchObject({ legacyContentKey: new Uint8Array(rotated.retiredContent.secretKey) });

            expect((await read(other, rotated.accountId)).statusCode).toBe(404);
            expect((await read(other, enrolled.id)).statusCode, 'no rotation ever happened').toBe(404);
            expect((await read({ authorization: `Bearer ${limited.token}` }, rotated.accountId)).statusCode).toBe(403);
        }, { authentication: 'real' });
    });

    it('rejoins a retained Full Machine and registers its hybrid replacement before the Home content switch', async () => {
        const f = await createRotationAccountFixture(false);
        const headers = { authorization: `Bearer ${f.token}` };
        await withAuthenticatedTestApp(app => { machinesRoutes(app); registerAccountEncryptionRoutes(app); }, async app => {
            const incumbent = await registerLegacyFullMachine(app, f);
            expect(incumbent.signInId).toBeTruthy();
            const enrolled = await app.inject({ method: 'PATCH', url: '/v1/account/encryption', headers, payload: f.enrollment });
            expect(enrolled.statusCode, enrolled.body).toBe(200);
            expect(await db.account.findUniqueOrThrow({ where: { id: f.accountId },
                select: { accountScopedWriteV2At: true } })).toEqual({ accountScopedWriteV2At: null });

            const rejoined = await app.inject({ method: 'POST', url: '/v1/machines', headers: incumbent.headers, payload: incumbent.payload });
            expect(rejoined.statusCode, rejoined.body).toBe(200);
            expect(rejoined.json()).toMatchObject({ machine: { id: incumbent.payload.id, metadata: incumbent.payload.metadata,
                dataEncryptionKey: incumbent.payload.dataEncryptionKey, contentPublicKeyFingerprint: incumbent.payload.contentPublicKeyFingerprint } });
            const { id: replacesMachineId, installationId, installationPublicKey } = incumbent.payload;
            const machineId = randomUUID();
            const contentPublicKeyFingerprint = computeContentPublicKeyFingerprint(decodeBase64(f.enrollment.xWingDraft11Pk, 'base64url'));
            const machineKey = new Uint8Array(randomBytes(32));
            const envelope = sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'machine', dataKey: machineKey,
                contentRoot: f.contentRoot, randomBytes });
            const payload = {
                id: machineId, installationId, installationPublicKey, contentPublicKeyFingerprint, replacesMachineId,
                dataEncryptionKey: encodeBase64(envelope), metadata: 'encrypted-replacement-metadata', replacementReason: 'reauth',
                installationProof: signMachineInstallationProof({ payload: { version: 1, accountId: f.accountId,
                    machineId, installationId, contentPublicKeyFingerprint, replacesMachineId, replacementReason: 'reauth' },
                privateKey: toWire(incumbent.installation.secretKey) }),
            };
            const replace = () => app.inject({ method: 'POST', url: '/v1/machines', headers: incumbent.headers, payload });
            const replacement = await replace();
            expect(replacement.statusCode, replacement.body).toBe(200);
            expect(replacement.json()).toMatchObject({ machine: { id: machineId, contentPublicKeyFingerprint },
                machineReplacement: { status: 'applied', replacesMachineId } });
            const opened = await app.inject({ method: 'GET', url: `/v1/machines/${machineId}`, headers });
            expect(opened.statusCode, opened.body).toBe(200);
            expect(openEncryptedDataKeyEnvelopeV1({ envelope: decodeBase64(opened.json().machine.dataEncryptionKey),
                contentRoot: f.contentRoot, purpose: 'machine' })).toEqual(machineKey);
            expect(await db.machine.findUniqueOrThrow({ where: { id: machineId }, select: { signInId: true } }))
                .toEqual({ signInId: incumbent.signInId });
            const retained = await db.machine.findUniqueOrThrow({ where: { id: replacesMachineId } });
            expect(retained).toMatchObject({ replacedByMachineId: machineId, signInId: null,
                contentPublicKeyFingerprint: incumbent.payload.contentPublicKeyFingerprint,
                dataEncryptionKey: decodeBase64(incumbent.payload.dataEncryptionKey) });
            const replay = await replace();
            expect(replay.statusCode, replay.body).toBe(200);
            expect(replay.json()).toMatchObject({ machineReplacement: { status: 'alreadyApplied', replacesMachineId } });
            expect(await db.machine.findUniqueOrThrow({ where: { id: replacesMachineId } })).toEqual(retained);
        }, { authentication: 'real' });
    });

    it('claims Restricted installation custody only after explicit binding admission', async () => {
        const f = await createRotationAccountFixture(false);
        const headers = { authorization: `Bearer ${f.token}` };
        await withAuthenticatedTestApp(app => {
            machinesRoutes(app);
            registerAccountEncryptionRoutes(app);
            registerTerminalAuthRequestRoutes(app, {
                terminalAuthPolicy: resolveTerminalAuthRequestPolicyFromEnv(process.env),
                isTerminalAuthExpired: () => false,
            });
        }, async app => {
            await registerLegacyFullMachine(app, f);
            const enrolled = await app.inject({ method: 'PATCH', url: '/v1/account/encryption', headers, payload: f.enrollment });
            expect(enrolled.statusCode, enrolled.body).toBe(200);
            const pqBinding = await inTx(tx => readCurrentAccountPqBindingInTx(tx, f.accountId));
            if (!pqBinding) throw new Error('Expected the enrolled Account binding');
            const terminal = tweetnacl.box.keyPair();
            const claimSecret = randomBytes(32);
            const publicKey = encodeBase64(terminal.publicKey);
            const machineId = randomUUID();
            const installationId = randomUUID();
            const installation = tweetnacl.sign.keyPair();
            const xwing = await createXWingDraft11Recipient(randomBytes(32));
            const candidate = {
                v: 1 as const, machineId, installationId, supportsRestrictedMachine: true as const,
                installationEd25519Pk: toWire(installation.publicKey), installationXWingPk: toWire(xwing.publicKey),
            };
            const pairing = { terminalEphemeralPublicKey: terminal.publicKey, pairingSecret: new Uint8Array(randomBytes(32)),
                createdAtMs: 1, expiresAtMs: 100, randomBytes };
            const scope = { v: 1 as const, homeId, machineId, installationId };
            const installationBinding = await signMachineInstallationBindingV1({
                payload: { ...scope, accountId: f.accountId, installationEd25519Pk: candidate.installationEd25519Pk,
                    installationXWingPk: candidate.installationXWingPk },
                accountMlDsa65Pk: f.enrollment.mlDsa65Pk, recoverySecret: f.recoverySecret, randomBytes,
            });
            expect(installationBinding).toBeTruthy();
            const start = await app.inject({ method: 'POST', url: '/v1/auth/request', payload: {
                publicKey, supportsV2: true, claimSecretHash: createHash('sha256').update(claimSecret).digest('base64url'),
                installationBindingCandidate: tagMachineInstallationPairingCandidateV1({
                    candidate, pairingSecret: pairing.pairingSecret, terminalPublicKey: terminal.publicKey,
                }),
            } });
            expect(start.statusCode, start.body).toBe(200);
            const accountPqBindingDigest = new Uint8Array(createHash('sha256')
                .update(createAccountPqCurrentBindingSigningInput(pqBinding.binding)).digest());
            const response = terminalProvisioning.sealTerminalProvisioningV3Response(pairing, {
                type: 'restricted', accountPqBindingDigest,
            });
            const approve = (accessClass: string, binding: unknown) => app.inject({
                method: 'POST', url: '/v1/auth/response', headers,
                payload: { publicKey, response: encodeBase64(response), responseKind: 'restricted', accessClass, installationBinding: binding },
            });
            const missing = await approve('restricted', undefined);
            expect.soft(missing.statusCode, missing.body).toBe(409);
            expect.soft(missing.json()).toEqual({ error: 'installation_binding_invalid' });
            const full = await approve('full', installationBinding);
            expect.soft(full.statusCode).toBe(409);
            const approved = await approve('restricted', installationBinding);
            expect(approved.statusCode, approved.body).toBe(200);

            const claim = () => app.inject({ method: 'POST', url: '/v1/auth/request/claim',
                payload: { publicKey, claimSecret: toWire(claimSecret) } });
            const claimed = await claim();
            expect(claimed.statusCode, claimed.body).toBe(200);
            const wire = claimed.json<{ token: string; response: string }>();
            expect(wire).toMatchObject({ accessClass: 'restricted', installationBinding, accountPqBinding: pqBinding.proof });
            expect(terminalProvisioning.openTerminalProvisioningV3Response({
                ...pairing, payload: decodeBase64(wire.response), recipientSecretKey: terminal.secretKey,
                supportsRestrictedMachine: true, nowMs: 2,
            })).toEqual({ type: 'restricted', accountPqBindingDigest });
            const verified = await auth.verifyTokenForRoute(wire.token);
            expect(verified).toMatchObject({ userId: f.accountId, authTokenKind: 'restricted_machine',
                authority: 'account_automation', restrictedMachine: scope, extras: { restrictedMachine: scope } });
            expect(verified?.extras).not.toHaveProperty('terminalPairingClaimConsumedV1');
            expect((await claim()).statusCode).toBe(410);
            const readAsInstallation = (url: string) => app.inject({
                method: 'GET', url, headers: { authorization: `Bearer ${wire.token}` },
            });
            const machinePath = `/v1/machines/${machineId}`;
            const installationKeyPath = `${machinePath}/installation-data-key`;
            for (const url of [machinePath, installationKeyPath]) {
                const pending = await readAsInstallation(url);
                expect.soft(pending.statusCode, `before registration: ${url}`).toBe(403);
                expect.soft(pending.json()).toEqual({ error: 'present_user_required' });
            }
            const forbidden = await app.inject({ method: 'GET', url: '/v1/account/encryption',
                headers: { authorization: `Bearer ${wire.token}` } });
            expect(forbidden.statusCode).toBe(403);

            const account = await db.account.findUniqueOrThrow({ where: { id: f.accountId },
                select: { accountScopedWriteV2At: true } });
            expect(account.accountScopedWriteV2At).toBeNull();
            if (!installationBinding) throw new Error('Expected the signed installation binding');
            const machineKey = randomBytes(32);
            const accountRecipient = decodeBase64(pqBinding.binding.xWingDraft11Pk, 'base64url');
            const contentPublicKeyFingerprint = computeContentPublicKeyFingerprint(accountRecipient);
            const accountEnvelope = sealEncryptedDataKeyEnvelopeV1({ suite: 'other', purpose: 'machine', dataKey: machineKey,
                recipientPublicKey: accountRecipient, randomBytes, kem: await loadXWingDraft11() });
            const machineEnvelope = await sealMachineInstallationDataKeyEnvelopeV1({ binding: installationBinding,
                expected: { ...scope, accountId: f.accountId, installationEd25519Pk: candidate.installationEd25519Pk,
                    installationXWingPk: candidate.installationXWingPk },
                accountMlDsa65Pk: pqBinding.binding.mlDsa65Pk, dataKey: machineKey, scope: { purpose: 'machine' }, randomBytes });
            if (!machineEnvelope) throw new Error('Expected a Machine key sealed to its installation');
            const registration = async (targetMachineId = machineId, targetInstallationId = installationId) => app.inject({
                method: 'POST', url: '/v1/machines', headers: { authorization: `Bearer ${wire.token}` }, payload: {
                    id: targetMachineId, installationId: targetInstallationId, metadata: 'encrypted-metadata',
                    installationPublicKey: candidate.installationEd25519Pk,
                    installationXWingPublicKey: candidate.installationXWingPk, installationBinding,
                    installationProof: signMachineInstallationProof({ payload: { version: 1, accountId: f.accountId,
                        machineId: targetMachineId, installationId: targetInstallationId,
                        installationXWingPublicKey: candidate.installationXWingPk, contentPublicKeyFingerprint },
                    privateKey: toWire(installation.secretKey) }),
                    dataEncryptionKey: encodeBase64(accountEnvelope), installationDataEncryptionKey: encodeBase64(machineEnvelope),
                    contentPublicKeyFingerprint,
                },
            });
            expect((await registration(randomUUID())).statusCode).toBe(403);
            expect((await registration(machineId, randomUUID())).statusCode).toBe(403);
            const registered = await registration();
            expect(registered.statusCode, registered.body).toBe(200);
            expect((await registration()).statusCode).toBe(200);
            const machine = await db.machine.findUniqueOrThrow({ where: { id: machineId } });
            expect(machine).toMatchObject({ accountId: f.accountId, accessClass: 'restricted', installationId,
                signInId: verified?.signIn?.id, dataEncryptionKey: accountEnvelope, installationDataEncryptionKey: machineEnvelope });
            expect((await auth.verifyTokenForRoute(wire.token))?.signIn?.machineId).toBe(machineId);

            const ownDetail = await readAsInstallation(machinePath);
            expect.soft(ownDetail.statusCode, ownDetail.body).toBe(200);
            expect.soft(ownDetail.json()).toMatchObject({ machine: { id: machineId, metadata: 'encrypted-metadata' } });
            const ownKey = await readAsInstallation(installationKeyPath);
            expect.soft(ownKey.statusCode, ownKey.body).toBe(200);
            expect.soft(ownKey.json()).toEqual({ installationDataEncryptionKey: encodeBase64(machineEnvelope) });
            if (ownKey.statusCode === 200) {
                const { installationDataEncryptionKey } = ownKey.json<{ installationDataEncryptionKey: string }>();
                const key = await openMachineInstallationDataKeyEnvelopeV1({ envelope: decodeBase64(installationDataEncryptionKey),
                    recipient: { ...scope, accountId: f.accountId }, scope: { purpose: 'machine' }, installationXWing: xwing });
                expect(key).toEqual(new Uint8Array(machineKey));
            }

            const foreignAccount = await db.account.create({ data: { encryptionMode: 'e2ee' } });
            const [sibling, foreignMachine] = await Promise.all([f.accountId, foreignAccount.id].map(accountId =>
                db.machine.create({ data: { id: randomUUID(), accountId, metadata: 'encrypted-metadata' } })));
            for (const otherMachine of [sibling, foreignMachine]) {
                const otherPath = `/v1/machines/${otherMachine!.id}`;
                for (const url of [otherPath, `${otherPath}/installation-data-key`]) {
                    const denied = await readAsInstallation(url);
                    expect(denied.statusCode, url).toBe(403);
                    expect(denied.json()).toEqual({ error: 'present_user_required' });
                }
            }
            const accountListPath = '/v1/machines';
            const accountList = await app.inject({ method: 'GET', url: accountListPath, headers });
            expect(accountList.statusCode, accountList.body).toBe(200);
            expect(accountList.json()).toContainEqual(expect.objectContaining({ id: sibling!.id }));
            const refusedList = await readAsInstallation(accountListPath);
            expect(refusedList.statusCode).toBe(403);
            expect(refusedList.json()).toEqual({ error: 'present_user_required' });
            xwing.secretKey.fill(0);
            machineKey.fill(0);
        }, { authentication: 'real' });
    });

    // The member's app signs with the recovery key, the member's daemon with its own paired computer's key.
    it.each(['app', 'daemon'] as const)('signs a computer somebody else manages in restricted for an encrypted member and keeps it the same computer with full access (answered by the %s)', async (answeredBy) => {
        const f = await createRotationAccountFixture(false);
        const headers = { authorization: `Bearer ${f.token}` };
        const { accountId } = f;
        await db.account.update({ where: { id: accountId }, data: { cloudMachineDefaultAccess: 'full' } });
        const managingPerson = await db.account.create({ data: { encryptionMode: 'plain' } });
        const requestId = randomUUID();
        const computer = await db.managedMachine.create({ data: { homeId, custodianAccountId: managingPerson.id, admittedActionRequestId: requestId,
            admittedInput: { enrollmentAccountId: accountId }, presetId: randomUUID(), presetRevision: 1, presetConfigurationRevision: 1, presetSetupRevision: 1, allocation: 'bound', wakeOnAcceptedMessage: false, retention: { kind: 'until-delete' },
            launch: storeOpaquePresetLaunch({ contentEncryptionMode: 'plain', content: { t: 'plain', v: {} }, recipients: [] }) } });
        await withAuthenticatedTestApp(app => {
            machinesRoutes(app);
            registerAccountEncryptionRoutes(app);
            registerTerminalAuthRequestRoutes(app, { terminalAuthPolicy: resolveTerminalAuthRequestPolicyFromEnv(process.env), isTerminalAuthExpired: () => false });
            registerExternalActionRoutes(app, { dispatch: async () => { throw new Error('The start is only admitted here'); } });
        }, async app => {
            const own = await registerLegacyFullMachine(app, f);
            expect((await app.inject({ method: 'PATCH', url: '/v1/account/encryption', headers, payload: f.enrollment })).statusCode).toBe(200);
            const pqBinding = await inTx(tx => readCurrentAccountPqBindingInTx(tx, accountId));
            if (!pqBinding) throw new Error('Expected the enrolled Account binding');
            const accountRecipient = decodeBase64(pqBinding.binding.xWingDraft11Pk, 'base64url');
            const machineId = randomUUID();
            const installationId = randomUUID();
            const installation = tweetnacl.sign.keyPair();
            const xwing = await createXWingDraft11Recipient(randomBytes(32));
            const facts = { v: 1 as const, homeId, accountId, machineId, installationId,
                installationEd25519Pk: toWire(installation.publicKey), installationXWingPk: toWire(xwing.publicKey) };
            const signWithRecoveryKey = (payload: Parameters<typeof signMachineInstallationBindingV1>[0]['payload']) => signMachineInstallationBindingV1({ payload,
                accountMlDsa65Pk: f.enrollment.mlDsa65Pk, recoverySecret: f.recoverySecret, randomBytes });
            let installationBinding: unknown = await signWithRecoveryKey(facts);
            if (answeredBy === 'daemon') {
                const approverKeys = tweetnacl.sign.keyPair();
                const approver = await signWithRecoveryKey({ ...facts, machineId: own.payload.id, installationId: own.payload.installationId,
                    installationEd25519Pk: toWire(approverKeys.publicKey) });
                if (!approver) throw new Error('Expected the paired computer binding');
                installationBinding = signMachineInstallationBindingV3({ payload: facts, approver, approverEd25519SecretKey: approverKeys.secretKey });
            }
            const pair = async () => {
                const terminal = tweetnacl.box.keyPair();
                const claimSecret = randomBytes(32);
                const publicKey = encodeBase64(terminal.publicKey);
                const pairing = { terminalEphemeralPublicKey: terminal.publicKey, pairingSecret: new Uint8Array(randomBytes(32)),
                    createdAtMs: 1, expiresAtMs: 100, randomBytes };
                expect((await app.inject({ method: 'POST', url: '/v1/auth/request', payload: { publicKey, supportsV2: true,
                    claimSecretHash: createHash('sha256').update(claimSecret).digest('base64url'),
                    installationBindingCandidate: tagMachineInstallationPairingCandidateV1({ pairingSecret: pairing.pairingSecret, terminalPublicKey: terminal.publicKey,
                        candidate: { v: 1, machineId, installationId, supportsRestrictedMachine: true,
                            installationEd25519Pk: facts.installationEd25519Pk, installationXWingPk: facts.installationXWingPk } }) } })).statusCode).toBe(200);
                return {
                    answer: (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/v1/auth/response', headers, payload: { publicKey, ...payload } }),
                    seal: (material: Parameters<typeof terminalProvisioning.sealTerminalProvisioningV3Response>[1]) =>
                        encodeBase64(terminalProvisioning.sealTerminalProvisioningV3Response(pairing, material)),
                    claim: async () => {
                        const claimed = await app.inject({ method: 'POST', url: '/v1/auth/request/claim', payload: { publicKey, claimSecret: toWire(claimSecret) } });
                        expect(claimed.statusCode, claimed.body).toBe(200);
                        return claimed.json<{ token: string; accessClass?: string }>();
                    },
                };
            };
            const admittedManagedMachine = { homeId, managedId: computer.id };
            const contentPublicKeyFingerprint = computeContentPublicKeyFingerprint(accountRecipient);
            const register = (token: string, extra: Record<string, unknown>, rePairSignInId?: string) => app.inject({ method: 'POST', url: '/v1/machines',
                headers: { authorization: `Bearer ${token}` }, payload: { id: machineId, installationId, metadata: 'encrypted-metadata',
                    installationPublicKey: facts.installationEd25519Pk, installationXWingPublicKey: facts.installationXWingPk, installationBinding, contentPublicKeyFingerprint,
                    installationProof: signMachineInstallationProof({ payload: { version: 1, accountId, machineId, installationId,
                        installationXWingPublicKey: facts.installationXWingPk, contentPublicKeyFingerprint,
                        ...(rePairSignInId ? { rePairSignInId } : {}) }, privateKey: toWire(installation.secretKey) }), ...extra } });

            const first = await pair();
            const accountKey = { type: 'dataKey' as const, key: f.legacySecret, contentRoot: f.contentRoot };
            const unattendedFull = await first.answer({ responseKind: 'dataKey', response: first.seal(accountKey), admittedManagedMachine });
            expect(unattendedFull.statusCode, unattendedFull.body).toBe(403);
            expect(unattendedFull.json()).toEqual({ error: 'present_user_required' });
            const seal = sealMachineInstallationKeySelfBindingV1({ contentRoot: f.contentRoot, randomBytes, restricted: true,
                target: { homeId, accountId, machineId, installationId, installationPublicKey: installation.publicKey, installationXWingPublicKey: xwing.publicKey } });
            const restrictedAnswer = { responseKind: 'restricted', accessClass: 'restricted', installationBinding,
                response: first.seal({ type: 'restricted', accountPqBindingDigest: computeAccountPqBindingDigest(pqBinding.binding) }),
                admittedManagedMachine: { ...admittedManagedMachine, installationKeySelfBindingV1: seal } };
            if (answeredBy === 'daemon') {
                // Home admits only the pairing it holds for the answering computer.
                const stranger = await first.answer(restrictedAnswer);
                expect(stranger.statusCode, stranger.body).toBe(409);
                const { approver } = installationBinding as { approver: object };
                await db.machine.update({ where: { id: own.payload.id }, data: { installationBinding: approver } });
            }
            const restricted = await first.answer(restrictedAnswer);
            expect(restricted.statusCode, restricted.body).toBe(200);
            const restrictedSignIn = await first.claim();
            expect(restrictedSignIn.accessClass).toBe('restricted');
            const dataKey = new Uint8Array(randomBytes(32));
            const machineEnvelope = await sealMachineInstallationDataKeyEnvelopeV1({ binding: installationBinding, expected: facts,
                accountMlDsa65Pk: pqBinding.binding.mlDsa65Pk, dataKey, scope: { purpose: 'machine' }, randomBytes });
            if (!machineEnvelope) throw new Error('Expected a Machine key sealed to its installation');
            const dataEncryptionKey = encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'other', purpose: 'machine', dataKey,
                recipientPublicKey: accountRecipient, randomBytes, kem: await loadXWingDraft11() }));
            const registered = await register(restrictedSignIn.token, { dataEncryptionKey, installationDataEncryptionKey: encodeBase64(machineEnvelope),
                managedEnrollment: { homeId, managedId: computer.id, requestId, expectedIntentRevision: 0 } });
            expect(registered.statusCode, registered.body).toBe(200);
            const machine = await db.machine.findUniqueOrThrow({ where: { id: machineId } });
            expect(machine).toMatchObject({ accountId, accessClass: 'restricted', installationId });
            expect(encodeBase64(new Uint8Array(machine.installationKeySelfBindingV1!))).toBe(seal);
            expect((await db.managedMachine.findUniqueOrThrow({ where: { id: computer.id } })).enrolledMachineId).toBe(machineId);

            // The member's app may start an ordinary Session there, as one that holds no key of theirs.
            await db.machine.update({ where: { id: machineId }, data: { active: true, lastActiveAt: new Date(), operationProtocolCapabilitiesRevision: 1,
                operationProtocolCapabilities: { externalActionExecutionAuthorization: { protocolVersions: [1] }, requesterExecutionIsolation: { protocolVersions: [1] } } } });
            const start = await app.inject({ method: 'POST', url: bindExternalActionExecutionAuthorizationHttpPathV1(SESSION_SPAWN_NEW_ACTION_ID_V1), headers,
                payload: { v: 1, machineId, restrictedSpawnBeforeActionSelection: [], envelope: sealExternalActionRequestV2({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
                    projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, randomBytes, material: { type: 'dataKey', machineKey: f.legacySecret },
                    input: { directory: { kind: 'path', path: '/workspace' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } },
                    binding: { serverIdentityId: homeId, accountId, actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, requestId: randomUUID(), target: { kind: 'machine', machineId },
                        authentication: { kind: 'account', tokenEpoch: (await db.account.findUniqueOrThrow({ where: { id: accountId } })).tokenEpoch } } }) } });
            expect(start.statusCode, start.body).toBe(200);
            expect(start.json().binding).toMatchObject({ accountId, custodianAccountId: accountId, machineId, restrictedTarget: true });

            // "Give full access" pairs the same computer once more. Until that succeeded, the restricted sign-in stays.
            const second = await pair();
            const pressed = await second.answer({ responseKind: 'dataKey', response: second.seal(accountKey), installationBinding });
            expect(pressed.statusCode, pressed.body).toBe(200);
            const full = await second.claim();
            expect(await auth.verifyTokenForRoute(restrictedSignIn.token)).toMatchObject({ authTokenKind: 'restricted_machine' });
            const rePaired = await register(full.token, { dataEncryptionKey, rePairSignIn: true }, (await auth.verifyToken(full.token))?.signIn?.id);
            expect(rePaired.statusCode, rePaired.body).toBe(200);
            expect(await db.machine.findUniqueOrThrow({ where: { id: machineId } })).toMatchObject({ accountId, accessClass: 'full', installationId });
            expect((await db.managedMachine.findUniqueOrThrow({ where: { id: computer.id } })).enrolledMachineId).toBe(machineId);
            expect(await auth.verifyTokenForRoute(restrictedSignIn.token)).toBeNull();
        }, { authentication: 'real' });
    });

    it.each([
        'https://rotation.example.test',
        '',
    ])('preserves admitted Task and Discussion reads after replacing a passwordless Account recovery key at the address "%s"', async (address) => {
        harness.resetEnv({ HAPPIER_PUBLIC_SERVER_URL: address });
        const fixture = await createRotationAccountFixture(false);
        const { accountId, accountSigningPublicKey, token, enrollment, recoverySecret, contentRoot, legacySecret } = fixture;
        const locator = decodeBase64(accountSigningPublicKey, 'base64url');
        const headers = { authorization: `Bearer ${token}` };
        await withAuthenticatedTestApp(app => {
            registerAccountEncryptionRoutes(app);
            registerKeyChallengeAuthRoute(app);
            taskRoutes(app);
            registerDiscussionRoutes(app);
        }, async app => {
            const enrolled = await app.inject({ method: 'PATCH', url: '/v1/account/encryption', headers, payload: enrollment });
            expect(enrolled.statusCode, enrolled.body).toBe(200);
            const seal = async (value: unknown, key: Uint8Array) => encodeBase64(await sealSessionDataKeyBundleV0(value, key));
            const open = async (ciphertext: string, key: Uint8Array) => {
                const result = await openSessionDataKeyBundleV0(decodeBase64(ciphertext), key);
                if (result.status !== 'authenticated') throw new Error('Expected authenticated fixture content');
                return result.value;
            };
            const taskClient: TaskResourceClientOptionsV1 = {
                accountId, readHomeId: () => homeId, requireCurrent: () => {},
                request: async ({ method, path, body }) => {
                    const response = await app.inject({ method, url: path,
                        ...(body === undefined ? { headers } : { headers: { ...headers, 'content-type': 'application/json' }, payload: JSON.stringify(body) }) });
                    return { status: response.statusCode, body: response.json() };
                },
                crypto: { randomBytes, seal, open, sealAccount: value => seal(value, legacySecret),
                    openAccount: async ciphertext => ({ value: await open(ciphertext, legacySecret) }), openKey: async () => null,
                    readOwnXWingPublicKey: async () => await deriveAccountXWingDraft11PublicKey(contentRoot) },
            };
            const todo = (title: string) => ({ id: randomUUID(), title, done: false, createdAt: 1, updatedAt: 1 });
            const prePromotion = Array.from({ length: 20 }, (_, index) => todo(`Reopened Task ${index + 1}`));
            const blobId = randomUUID();
            const attachmentBytes = new TextEncoder().encode('Retained Task Discussion attachment');
            await db.userKVStore.createMany({ data: await Promise.all(prePromotion.map(async value => ({
                accountId, key: `todo.${value.id}`, version: 1,
                value: await sealSessionDataKeyBundleV0(value, legacySecret),
            }))) });
            const promoted = [];
            for (const value of prePromotion) {
                const anchor = { kind: 'task' as const, entry: { source: INTERNAL_TASK_SOURCE_V1, ...internalTaskLocalRefV1(value.id, accountId) } };
                const prepared = await prepareTaskDiscussionKeyV1(anchor.entry, taskClient);
                if (prepared.mode !== 'e2ee') throw new Error('Expected an encrypted Task Discussion');
                const { dataKey, taskKey } = prepared;
                const promotion = taskKey.promotion;
                if (!promotion) throw new Error('Expected Task promotion with the first comment');
                try {
                    const title = { v: 1 as const, title: value.title };
                    const hasAttachment = value === prePromotion[0];
                    const content = DiscussionMessageContentV1Schema.parse({ v: 1, parts: [
                        { t: 'text', text: `First comment on ${value.title}` },
                        ...(hasAttachment ? [{ t: 'attachment', attachment: { kind: 'file', id: blobId, name: 'retained.txt',
                            file: { blobId, mime: 'text/plain', sizeBytes: attachmentBytes.byteLength,
                                sha256: createHash('sha256').update(attachmentBytes).digest('hex') } } }] : []),
                    ] });
                    const firstMessage = { localId: randomUUID(), content, mentionedAccountIds: [],
                        ...(hasAttachment ? { attachments: [{ blobId, t: 'encrypted' as const }] } : {}) };
                    const evidence = (canonicalIntent: string) => ({ kind: 'e2eeTag' as const,
                        tag: deriveDiscussionMutationEqualityTagV1({ dataKey, canonicalIntent }) });
                    const request = buildDiscussionMutationRequestBodyV1({
                        kind: 'create', creationLocalId: randomUUID(), anchor, taskKey,
                        titleContent: { t: 'encrypted', c: await seal(title, dataKey) },
                        creationEqualityEvidenceV1: evidence(serializeDiscussionMutationEqualityIntentV1({ kind: 'create', title, firstMessage, anchor })),
                        firstMessage: { ...firstMessage, authoredContent: content, content: { t: 'encrypted', c: await seal(content, dataKey) },
                            requestEqualityEvidenceV1: evidence(serializeDiscussionMutationEqualityIntentV1({ kind: 'post', ...firstMessage })) },
                    });
                    const sealedAttachment = hasAttachment ? frameSessionDataKeyBundleV0(await sealAesGcmPayloadWebCrypto(attachmentBytes, dataKey)) : null;
                    const created = sealedAttachment === null
                        ? await app.inject({ method: 'POST', url: DISCUSSION_HTTP_PATHS_V1.collection, headers, payload: request })
                        : await app.inject({ method: 'POST', url: DISCUSSION_HTTP_PATHS_V1.upload, headers: { ...headers,
                            'content-type': DISCUSSION_UPLOAD_CONTENT_TYPE_V1 }, payload: Buffer.concat([
                            Buffer.from(JSON.stringify({ operation: 'create', input: request,
                                attachments: [{ blobId, t: 'encrypted', storedSizeBytes: sealedAttachment.byteLength }] }) + '\n'),
                            sealedAttachment,
                        ]) });
                    expect(created.statusCode, created.statusCode === 200 ? undefined : created.body).toBe(200);
                    const { discussion, firstMessage: createdMessage } = DiscussionCreateResponseV1Schema.parse(created.json());
                    const address = { ownerAccountId: accountId, taskId: value.id };
                    const path = bindTaskResourcePathV1(address);
                    const before = await app.inject({ method: 'GET', url: path, headers });
                    expect(before.statusCode, before.statusCode === 200 ? undefined : before.body).toBe(200);
                    const resource = TaskResourceV1Schema.parse(before.json());
                    const envelope = promotion.ownerKeyEnvelope.encryptedDataKey;
                    expect(decodeBase64(envelope)[0]).toBe(ENCRYPTED_DATA_KEY_OTHER_TAG);
                    expect(resource.encryptedDataKey === envelope).toBe(true);
                    promoted.push({ address, path, resource, envelope, discussionId: discussion.id,
                        wrappedDiscussionKey: taskKey.wrappedDiscussionKey, firstMessage: request.firstMessage,
                        messageId: createdMessage.id, sealedAttachment });
                } finally { dataKey.fill(0); }
            }
            const first = promoted[0]!;
            // Replay the stored BOX shape produced before the OTHER Task writer was activated.
            const old = todo('BOX Task from the previous writer');
            const oldDataKey = randomBytes(32);
            const legacyPublicKey = tweetnacl.box.keyPair.fromSecretKey(legacySecret).publicKey;
            const oldEnvelope = sealEncryptedDataKeyEnvelopeV1({ suite: 'legacy', purpose: 'task', recipientPublicKey: legacyPublicKey,
                dataKey: oldDataKey, randomBytes });
            await db.userKVStore.create({ data: { accountId, key: `todo.${old.id}`, version: 2,
                value: new TextEncoder().encode(JSON.stringify({ t: 'encrypted', k: 'task', c: await seal(old, oldDataKey) })),
                keyEnvelopes: { create: { recipientAccountId: accountId, encryptedDataKey: oldEnvelope,
                    recipientContentPublicKeyFingerprint: computeContentPublicKeyFingerprint(legacyPublicKey) } } } });
            oldDataKey.fill(0);

            const postRotation = (payload: object) => app.inject({ method: 'POST', url: rotationPath, headers, payload });
            const read = await postRotation({ operation: 'read' });
            expect(read.statusCode, read.body).toBe(200);
            const prepared = AccountRecoveryRotationResponseV1Schema.parse(read.json());
            if (prepared.status !== 'ready') throw new Error('Expected rotation preparation');
            expect(prepared.passwordRevision).toBeNull();

            const replacement = new Uint8Array(randomBytes(32));
            const seed = deriveAccountSigningSeedV2(replacement);
            const recipient = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(deriveAccountContentRootV2(replacement)));
            const history = sealAccountRecoveryHistoryV1({
                scope: { homeId, accountId, locator }, recoverySecret: replacement, legacyContentKey: legacySecret,
                legacySecretboxKey: recoverySecret, predecessorContentRoots: [contentRoot], randomBytes,
            });
            const facts: AccountRecoveryRotationFactsV1 = {
                v: 2, homeId, accountId, ed25519Pk: accountSigningPublicKey,
                mlDsa65Pk: toWire(await deriveAccountMlDsa65PublicKey(seed)), xWingDraft11Pk: toWire(recipient.publicKey),
                previousBindingDigest: prepared.bindingDigest, historyDigest: computeAccountRecoveryHistoryDigestV1(history),
                expectedPasswordRevision: null, passwordEnvelopeDigest: null,
            };
            const issued = await postRotation({ operation: 'challenge', facts });
            expect(issued.statusCode, issued.body).toBe(200);
            const challenge = KeyChallengeV2IssueResponseSchema.parse(issued.json().challenge);
            expect(challenge.audience).toEqual({ origin: address || null, serverIdentityId: homeId });
            const operation = createAccountRecoveryRotationContinuationV1(facts);
            const signingInput = createKeyChallengeProofSigningInputV3({
                proofSuite: 'ml-dsa-65', purpose: operation.kind, credentialKind: 'account', locator,
                continuation: operation.digest, challenge: { ...challenge, expectedAccountId: accountId },
            });
            const committed = await postRotation({
                operation: 'commit', binding: facts, challengeId: challenge.challengeId,
                historyCapsule: toWire(history), passwordEnvelope: null,
                signature: toWire(await signAccountMlDsa65(signingInput, deriveAccountSigningSeedV2(recoverySecret), randomBytes)),
                possessionSignature: toWire(await signAccountMlDsa65(createAccountRecoveryRotationPossessionSigningInputV1(facts), seed, randomBytes)),
            });
            expect(committed.statusCode, committed.body).toBe(200);
            expect(committed.json()).toEqual({ status: 'rotated' });

            const issuedSignIn = await app.inject({ method: 'POST', url: '/v1/auth/challenge', payload: { expectedAccountId: accountId } });
            expect(issuedSignIn.statusCode).toBe(200);
            const signInChallenge = KeyChallengeV2IssueResponseSchema.parse(issuedSignIn.json());
            const signature = await signAccountMlDsa65(createKeyChallengeProofSigningInputV3({
                proofSuite: 'ml-dsa-65', purpose: 'account', credentialKind: 'account', locator,
                challenge: { ...signInChallenge, expectedAccountId: accountId, requireExistingAccount: true },
            }), seed, randomBytes);
            const signedIn = await app.inject({ method: 'POST', url: '/v1/auth', payload: {
                challengeId: signInChallenge.challengeId, expectedAccountId: accountId, requireExistingAccount: true,
                proofSuite: 'ml-dsa-65', publicKey: encodeBase64(locator), signature: encodeBase64(signature),
            } });
            expect(signedIn.statusCode).toBe(200);
            const reopenedHeaders = { authorization: `Bearer ${signedIn.json<{ token: string }>().token}` };
            const messagesUrl = DISCUSSION_HTTP_PATHS_V1.messages.replace(':discussionId', first.discussionId);
            const outsider = await createRotationAccountFixture(false);
            const outsideHeaders = { authorization: `Bearer ${outsider.token}` };
            const hiddenTask = await app.inject({ method: 'GET', url: first.path, headers: outsideHeaders });
            expect(hiddenTask.statusCode).toBe(404);
            expect(hiddenTask.json()).toEqual({ error: 'task_not_found' });
            const hiddenDiscussion = await app.inject({ method: 'GET', url: messagesUrl, headers: outsideHeaders });
            expect(hiddenDiscussion.statusCode).toBe(404);
            expect(hiddenDiscussion.json()).toEqual({ error: 'discussion_not_found' });

            const taskEdit = await app.inject({ method: 'PUT', url: first.path, headers: reopenedHeaders,
                payload: { content: first.resource.content, expectedVersion: first.resource.version } });
            expect(taskEdit.statusCode).toBe(409);
            expect(taskEdit.json()).toEqual({ error: 'task_content_unavailable' });
            const second = promoted[1]!;
            const post = await app.inject({ method: 'POST', headers: reopenedHeaders,
                url: DISCUSSION_HTTP_PATHS_V1.messages.replace(':discussionId', second.discussionId),
                payload: { ...second.firstMessage, localId: randomUUID() } });
            expect(post.statusCode).toBe(409);
            expect(post.json()).toEqual({ error: 'discussion_content_unavailable' });

            const oldRead = await app.inject({ method: 'GET',
                url: bindTaskResourcePathV1({ ownerAccountId: accountId, taskId: old.id }), headers: reopenedHeaders });
            expect(oldRead.statusCode).toBe(200);
            expect(TaskResourceV1Schema.parse(oldRead.json()).encryptedDataKey === encodeBase64(oldEnvelope)).toBe(true);

            const taskRead = await app.inject({ method: 'GET', url: first.path, headers: reopenedHeaders });
            expect.soft(taskRead.statusCode, taskRead.statusCode === 200 ? undefined : taskRead.body).toBe(200);
            if (taskRead.statusCode === 200) {
                const resource = TaskResourceV1Schema.parse(taskRead.json());
                expect(resource.encryptedDataKey === first.envelope).toBe(true);
                expect(resource.version).toBe(first.resource.version);
            }
            const discussionRead = await app.inject({ method: 'GET', url: messagesUrl,
                headers: { ...reopenedHeaders, accept: DISCUSSION_EXACT_MESSAGE_KEY_CONTEXT_ACCEPT_V1 } });
            expect.soft(discussionRead.statusCode, discussionRead.statusCode === 200 ? undefined : discussionRead.body).toBe(200);
            if (discussionRead.statusCode === 200) {
                const messages = DiscussionMessagesResponseV1Schema.parse(discussionRead.json());
                expect.soft(messages.keyContext?.keyReadiness, 'historical Task Discussion key readiness').toBe(true);
                expect.soft(messages.keyContext?.taskKey?.encryptedTaskKey === first.envelope, 'historical Task Discussion envelope').toBe(true);
                expect.soft(messages.keyContext?.taskKey?.wrappedDiscussionKey === first.wrappedDiscussionKey, 'preserved Discussion key wrap').toBe(true);
                expect(messages.messages.map(message => message.localId)).toEqual([first.firstMessage.localId]);
            }
            const attachmentUrl = DISCUSSION_HTTP_PATHS_V1.attachment.replace(':discussionId', first.discussionId)
                .replace(':messageId', first.messageId).replace(':blobId', blobId);
            const attachment = await app.inject({ method: 'GET', url: attachmentUrl, headers: reopenedHeaders });
            expect.soft(attachment.statusCode, 'historical Task Discussion attachment').toBe(200);
            if (attachment.statusCode === 200) {
                expect(DiscussionAttachmentReadResponseV1Schema.parse(attachment.json()))
                    .toEqual({ blobId, content: { t: 'encrypted', c: encodeBase64(first.sealedAttachment!) } });
            }

            const queryCounts: string[][] = [];
            const authentication = createPresentUserSessionAccessAuthentication();
            for (const count of [2, 20]) {
                await inReadSnapshot(async tx => {
                    const observed = observePrismaReads(tx, ['account']);
                    const expected = promoted.slice(0, count);
                    const selected = await listTaskResourcesInTx(observed.tx, accountId,
                        { kind: 'ids', tasks: expected.map(row => row.address) }, authentication);
                    if (!selected.ok) throw new Error(selected.error);
                    expect.soft(selected.value.tasks.length, `historical Task envelope set of size ${count}`).toBe(count);
                    const byId = new Map(selected.value.tasks.map(resource => [resource.taskId, resource.encryptedDataKey]));
                    expect.soft(expected.every(row => byId.get(row.address.taskId) === row.envelope)).toBe(true);
                    queryCounts.push(observed.reads);
                });
            }
            expect(queryCounts[1]).toEqual(queryCounts[0]);
        }, { authentication: 'real' });
    });

    it('rotates twice, invalidates the outgoing proof, and recovers the latest backup and earlier content', async () => {
        const fixture = await createRotationAccountFixture();
        const { accountId, accountSigningPublicKey, legacySecret, contentRoot, recoverySecret, wrappingKey } = fixture;
        const locator = decodeBase64(accountSigningPublicKey, 'base64url');
        const legacyPublicLocator = privacyKit.encodeHex(locator);
        const scope = { homeId, accountId, locator };
        const headers = (token: string) => ({ authorization: `Bearer ${token}` });

        await withAuthenticatedTestApp(app => {
            registerAccountEncryptionRoutes(app);
            registerAccountDirectoryRoutes(app);
            registerKeyChallengeAuthRoute(app);
            machinesRoutes(app);
            registerTerminalAuthRequestRoutes(app, {
                terminalAuthPolicy: resolveTerminalAuthRequestPolicyFromEnv(process.env),
                isTerminalAuthExpired: () => false,
            });
            registerNativeEmailPasswordRoutes(app, { isEmailDeliveryReady: () => true });
        }, async app => {
            const enrolled = await app.inject({ method: 'PATCH', url: '/v1/account/encryption',
                headers: headers(fixture.token), payload: fixture.enrollment });
            expect(enrolled.statusCode, enrolled.body).toBe(200);

            const signIn = async (challenge: KeyChallengeV2IssueResponse, secret: Uint8Array, credentialKind: 'account' | 'terminal' = 'account') => {
                const signature = await signAccountMlDsa65(createKeyChallengeProofSigningInputV3({
                    proofSuite: 'ml-dsa-65', purpose: 'account', credentialKind, locator,
                    challenge: { ...challenge, expectedAccountId: accountId, requireExistingAccount: true },
                }), deriveAccountSigningSeedV2(secret), randomBytes);
                return app.inject({ method: 'POST', url: '/v1/auth', payload: {
                    challengeId: challenge.challengeId, expectedAccountId: accountId, requireExistingAccount: true,
                    ...(credentialKind === 'terminal' ? { credentialKind } : {}),
                    proofSuite: 'ml-dsa-65', publicKey: privacyKit.encodeBase64(locator), signature: privacyKit.encodeBase64(signature),
                } });
            };
            const issue = async () => {
                const response = await app.inject({ method: 'POST', url: '/v1/auth/challenge', payload: { expectedAccountId: accountId } });
                expect(response.statusCode, response.body).toBe(200);
                return KeyChallengeV2IssueResponseSchema.parse(response.json());
            };
            const prepare = async (token: string) => {
                const response = await app.inject({ method: 'POST', url: rotationPath, headers: headers(token), payload: { operation: 'read' } });
                expect(response.statusCode, response.body).toBe(200);
                const prepared = AccountRecoveryRotationResponseV1Schema.parse(response.json());
                if (prepared.status !== 'ready') throw new Error('Expected rotation preparation');
                return prepared;
            };
            const postRotation = (token: string, payload: object) => app.inject({
                method: 'POST', url: rotationPath, headers: headers(token), payload,
            });

            const readAccountRecipient = async (token: string, machineId: string): Promise<unknown> => {
                const response = await app.inject({ method: 'GET', url: `/v1/machines/${machineId}/content-key/transition`, headers: headers(token) });
                expect(response.statusCode, response.body).toBe(200);
                return response.json().accountRecipient?.signedXWingRecipient;
            };
            // A Machine key conversion sealed as clients seal it: to the signed recipient the Home returned, which
            // must name the key derived from the root this client holds.
            const convertMachineKey = async (input: Readonly<{ token: string; machineId: string; root: Uint8Array;
                signedXWingRecipient?: unknown; unnamedRecipient?: true }>) => {
                const sealed = await sealAccountRecipientDataKey({ purpose: 'machine', randomBytes, dataKey: new Uint8Array(randomBytes(32)),
                    recipient: await requireOwnAccountSealRecipientV1({ homeId,
                        signedXWingRecipient: input.signedXWingRecipient ?? await readAccountRecipient(input.token, input.machineId),
                        own: { accountId, xWingPublicKey: await deriveAccountXWingDraft11PublicKey(input.root) } }) });
                const row = await db.machine.findUniqueOrThrow({ where: { id: input.machineId } });
                const response = await app.inject({ method: 'POST', url: `/v1/machines/${input.machineId}/content-key/transition`,
                    headers: headers(input.token), payload: { machineId: input.machineId,
                        expected: { dataEncryptionKey: Buffer.from(row.dataEncryptionKey!).toString('base64'),
                            metadataVersion: row.metadataVersion, daemonStateVersion: row.daemonStateVersion },
                        next: { dataEncryptionKey: sealed.encryptedDataKey, metadata: 'encrypted-metadata-next', daemonState: null },
                        ...(input.unnamedRecipient ? {} : {
                            recipientContentPublicKeyFingerprint: sealed.recipientContentPublicKeyFingerprint }) } });
                expect(response.statusCode, response.body).toBe(200);
                return response.json().kind;
            };

            // The person's own Cloud Machine: a pairing approved by a device holding `root`, its registration, and the
            // daemon's own read and readiness report signed by its installation. Managed creation is outside this
            // route harness, so the Cloud Machine link and its access are the row facts under test.
            type CloudPairing = Readonly<{ approverToken: string; root: Uint8Array; recoveryLocator: Uint8Array; accountXWingPk: string;
                recoverySecret: Uint8Array; accountMlDsa65Pk: string }>;
            const claimCloudSignIn = async ({ approverToken, root, recoveryLocator }: CloudPairing) => {
                const terminal = tweetnacl.box.keyPair();
                const claim = randomBytes(32);
                const publicKey = encodeBase64(terminal.publicKey);
                const started = await app.inject({ method: 'POST', url: '/v1/auth/request', payload: {
                    publicKey, supportsV2: true, claimSecretHash: createHash('sha256').update(claim).digest('base64url') } });
                expect(started.statusCode, started.body).toBe(200);
                const keys = { terminalEphemeralPublicKey: terminal.publicKey, pairingSecret: new Uint8Array(randomBytes(32)),
                    createdAtMs: 1, expiresAtMs: 100, randomBytes };
                const approved = await app.inject({ method: 'POST', url: '/v1/auth/response', headers: headers(approverToken), payload: {
                    publicKey, responseKind: 'rotatedContent', response: encodeBase64(terminalProvisioning.sealTerminalProvisioningV3Response(
                        keys, { type: 'rotatedContent', contentRoot: root, recoveryLocator })) } });
                expect(approved.statusCode, approved.body).toBe(200);
                const claimed = await app.inject({ method: 'POST', url: '/v1/auth/request/claim', payload: {
                    publicKey, claimSecret: toWire(claim) } });
                expect(claimed.statusCode, claimed.body).toBe(200);
                const token = claimed.json<{ token: string }>().token;
                const signInId = (await auth.verifyToken(token))?.signIn?.id;
                if (!signInId) throw new Error('Expected claimed terminal sign-in provenance');
                return { token, signInId };
            };
            const pairCloudMachine = async (input: CloudPairing & Readonly<{ name: string; computer?: true;
                row?: Readonly<{ accessClass?: 'restricted'; deploymentAppDeploymentId?: string }> }>) => {
                let pairing: CloudPairing = input;
                let signIn = await claimCloudSignIn(pairing);
                const machineId = `${input.name}-${accountId}`;
                const installationId = `${input.name}-installation-${accountId}`;
                const installation = tweetnacl.sign.keyPair();
                const recipient = await createXWingDraft11Recipient(randomBytes(32));
                const xwingPk = toWire(recipient.publicKey);
                recipient.secretKey.fill(0);
                const register = async (rePair?: Readonly<{ metadata: string; dataEncryptionKey: string | null;
                    installation?: tweetnacl.SignKeyPair; accountXWingPk?: string }>) => {
                    const key = rePair?.installation ?? installation;
                    const contentPublicKeyFingerprint = computeContentPublicKeyFingerprint(
                        decodeBase64(rePair?.accountXWingPk ?? pairing.accountXWingPk, 'base64url'));
                    // The approving device signs the installation binding under the Account's current key.
                    const installationBinding = rePair ? await signMachineInstallationBindingV1({ payload: { v: 1, homeId, accountId, machineId,
                        installationId, installationEd25519Pk: toWire(key.publicKey), installationXWingPk: xwingPk },
                        recoverySecret: pairing.recoverySecret, accountMlDsa65Pk: pairing.accountMlDsa65Pk,
                        randomBytes: length => new Uint8Array(randomBytes(length)) }) : undefined;
                    return await app.inject({ method: 'POST', url: '/v1/machines', headers: headers(signIn.token), payload: {
                        id: machineId, installationId, installationPublicKey: toWire(key.publicKey),
                        installationXWingPublicKey: xwingPk, contentPublicKeyFingerprint,
                        metadata: rePair?.metadata ?? 'encrypted-metadata',
                        dataEncryptionKey: rePair ? rePair.dataEncryptionKey : encodeBase64(
                            createMachineDataEncryptionKeyV1({ contentRoot: pairing.root, randomBytes }).dataEncryptionKey),
                        installationProof: signMachineInstallationProof({ privateKey: toWire(key.secretKey), payload: {
                            version: 1, accountId, machineId, installationId, installationXWingPublicKey: xwingPk, contentPublicKeyFingerprint,
                            ...(rePair ? { rePairSignInId: signIn.signInId } : {}) } }),
                        ...(rePair ? { rePairSignIn: true, installationBinding } : {}),
                    } });
                };
                const registered = await register();
                expect(registered.statusCode, registered.body).toBe(200);
                if (!input.computer) await db.managedMachine.create({ data: { homeId, custodianAccountId: accountId, enrolledMachineId: machineId,
                    admittedActionRequestId: randomUUID(), admittedInput: {}, allocation: 'bound', wakeOnAcceptedMessage: false,
                    launch: { provider: { pluginId: 'fixture.compute', localId: 'compute' }, schemaVersion: 1, name: input.name, choices: {} },
                    retention: { kind: 'until-delete' } } });
                if (input.row) await db.machine.update({ where: { id: machineId }, data: input.row });
                const path = buildMachineContentRootUpgradePathV1(machineId);
                const readiness = () => {
                    const request: MachineContentRootUpgradeRequestV1 = { v: 1, homeId, accountId, machineId, installationId,
                        signInId: signIn.signInId, installationEd25519Pk: toWire(installation.publicKey), xwingPk };
                    const ack: MachineContentRootUpgradeDirectAckV1 = { v: 1, requestId: computeMachineContentRootRequestIdV1(request),
                        accountXWingPk: pairing.accountXWingPk, source: 'paired' };
                    return { request, ack };
                };
                return {
                    machineId,
                    // The daemon's first step: read the upgrade state with its installation proof.
                    read: () => {
                        const proof = { v: 1 as const, alg: 'ed25519-machine-installation-v1' as const, machineId, installationId,
                            issuedAt: Date.now(), nonce: randomUUID(), method: 'GET' as const, path,
                            bodySha256Base64Url: createHash('sha256').update(stringifyPluginInstallationManifestCanonicalJsonV1(null)).digest('base64url') };
                        const signatureBase64Url = toWire(tweetnacl.sign.detached(
                            createPluginInstallationManifestPublisherSigningInputV1({ proof }), installation.secretKey));
                        return app.inject({ method: 'GET', url: path, headers: { ...headers(signIn.token),
                            [PLUGIN_INSTALLATION_MANIFEST_PUBLISHER_HEADER_V1]: Buffer.from(JSON.stringify({ proof: {
                                ...proof, signatureBase64Url } })).toString('base64url') } });
                    },
                    acknowledge: () => {
                        const { request, ack } = readiness();
                        return app.inject({ method: 'POST', url: path, headers: headers(signIn.token), payload: {
                            op: 'acknowledge', request: { op: 'request', request,
                                installationSignature: signMachineContentRootRequestV1(request, installation.secretKey) },
                            ack, installationSignature: toWire(tweetnacl.sign.detached(
                                createMachineContentRootDirectAcknowledgementInputV1(ack), installation.secretKey)) } });
                    },
                    target: (target: Readonly<{ installationId?: string }> = {}) => inTx(tx => readOwnSessionContentRootTargetInTx(tx, {
                        accountId, machineId, installationId: target.installationId ?? installationId })),
                    convertKey: () => convertMachineKey({ token: signIn.token, machineId, root: pairing.root }),
                    // Approve again: a device holding the current root approves a new pairing, and the same Machine re-pairs.
                    approveAgain: async (next: CloudPairing, change: Readonly<{ installation?: tweetnacl.SignKeyPair;
                        accountXWingPk?: string }> = {}) => {
                        pairing = next;
                        signIn = await claimCloudSignIn(next);
                        const current = await db.machine.findUniqueOrThrow({ where: { id: machineId } });
                        return await register({ metadata: current.metadata, ...change,
                            dataEncryptionKey: current.dataEncryptionKey ? encodeBase64(current.dataEncryptionKey) : null });
                    },
                    stored: () => db.machine.findUniqueOrThrow({ where: { id: machineId },
                        select: { signInId: true, installationBinding: true, contentPublicKeyFingerprint: true } }),
                    signInId: () => signIn.signInId,
                };
            };

            const rotate = async (args: {
                token: string; currentSecret: Uint8Array; newSecret: Uint8Array;
                roots: Uint8Array[]; expectedRevision: number; beforeCommit?: () => Promise<void>;
            }) => {
                const prepared = await prepare(args.token);
                expect(prepared).toMatchObject({ locator: accountSigningPublicKey, passwordRevision: args.expectedRevision });
                const newSeed = deriveAccountSigningSeedV2(args.newSecret);
                const newRoot = deriveAccountContentRootV2(args.newSecret);
                const mlDsa65Pk = toWire(await deriveAccountMlDsa65PublicKey(newSeed));
                const recipient = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(newRoot));
                const nonce = new Uint8Array(randomBytes(12));
                const nextEnvelope = { v: 2 as const, homeId, accountId, mlDsa65Pk,
                    accountSigningPublicKey, kdf: fixture.kdf, cipher: { algorithm: 'aes256gcm' as const, nonce: toWire(nonce) } };
                const encrypt = createCipheriv('aes-256-gcm', wrappingKey, nonce);
                encrypt.setAAD(createPasswordEnvelopeAadV2(nextEnvelope));
                const passwordEnvelope = { ...nextEnvelope, cipher: { ...nextEnvelope.cipher,
                    ciphertext: toWire(Buffer.concat([encrypt.update(args.newSecret), encrypt.final(), encrypt.getAuthTag()])) } };

                const history = sealAccountRecoveryHistoryV1({ scope, recoverySecret: args.newSecret,
                    legacyContentKey: legacySecret, legacySecretboxKey: recoverySecret, predecessorContentRoots: args.roots, randomBytes });
                const facts: AccountRecoveryRotationFactsV1 = { v: 2, homeId, accountId, ed25519Pk: accountSigningPublicKey,
                    mlDsa65Pk, xWingDraft11Pk: toWire(recipient.publicKey), previousBindingDigest: prepared.bindingDigest,
                    historyDigest: computeAccountRecoveryHistoryDigestV1(history), expectedPasswordRevision: args.expectedRevision,
                    passwordEnvelopeDigest: computeAccountRecoveryPasswordEnvelopeDigestV1(passwordEnvelope) };
                const staleRevision = await postRotation(args.token, { operation: 'challenge', facts: {
                    ...facts, expectedPasswordRevision: args.expectedRevision + 1,
                } });
                expect(staleRevision.statusCode, staleRevision.body).toBe(409);
                const missingPassword = await postRotation(args.token, { operation: 'challenge', facts });
                expect(missingPassword.statusCode, missingPassword.body).toBe(403);
                expect(missingPassword.json()).toEqual({ error: 'rotation_password_required' });
                const wrongPassword = await postRotation(args.token, {
                    operation: 'challenge', facts, passwordAuthKey: toWire(new Uint8Array(32)),
                });
                expect(wrongPassword.statusCode, wrongPassword.body).toBe(403);
                expect(wrongPassword.json()).toEqual({ error: 'rotation_password_required' });
                const issued = await postRotation(args.token, {
                    operation: 'challenge', facts, passwordAuthKey: toWire(fixture.passwordAuthKey),
                });
                expect(issued.statusCode, issued.body).toBe(200);
                const challenge = KeyChallengeV2IssueResponseSchema.parse(issued.json().challenge);
                const operation = createAccountRecoveryRotationContinuationV1(facts);
                const signingInput = createKeyChallengeProofSigningInputV3({ proofSuite: 'ml-dsa-65',
                    purpose: operation.kind, credentialKind: 'account', locator, continuation: operation.digest,
                    challenge: { ...challenge, expectedAccountId: accountId } });
                const commit = { operation: 'commit', binding: facts, challengeId: challenge.challengeId, historyCapsule: toWire(history),
                    passwordEnvelope, signature: toWire(await signAccountMlDsa65(signingInput, deriveAccountSigningSeedV2(args.currentSecret), randomBytes)),
                    possessionSignature: toWire(await signAccountMlDsa65(createAccountRecoveryRotationPossessionSigningInputV1(facts), newSeed, randomBytes)) };
                // A challenge the public issuer minted for the same exact replacement carries no password confirmation.
                const publicIssue = await app.inject({ method: 'POST', url: '/v1/auth/challenge',
                    payload: { expectedAccountId: accountId, continuation: operation } });
                expect(publicIssue.statusCode, publicIssue.body).toBe(200);
                const unconfirmed = KeyChallengeV2IssueResponseSchema.parse(publicIssue.json());
                const unconfirmedSignature = await signAccountMlDsa65(createKeyChallengeProofSigningInputV3({ proofSuite: 'ml-dsa-65',
                    purpose: operation.kind, credentialKind: 'account', locator, continuation: operation.digest,
                    challenge: { ...unconfirmed, expectedAccountId: accountId } }), deriveAccountSigningSeedV2(args.currentSecret), randomBytes);
                const skipped = await postRotation(args.token, { ...commit, challengeId: unconfirmed.challengeId,
                    signature: toWire(unconfirmedSignature) });
                expect(skipped.statusCode, skipped.body).toBe(403);
                expect(skipped.json()).toEqual({ error: 'rotation_password_required' });
                const forged = await postRotation(args.token, { ...commit, possessionSignature: commit.signature });
                expect(forged.statusCode, forged.body).toBe(403);
                if (args.beforeCommit) {
                    await args.beforeCommit();
                    const refused = await postRotation(args.token, commit);
                    expect(refused.statusCode, refused.body).toBe(409);
                    expect(refused.json()).toEqual({ error: 'credential_revision_conflict' });
                    expect(await prepare(args.token)).toMatchObject({ bindingDigest: prepared.bindingDigest,
                        passwordRevision: args.expectedRevision + 1, historyCapsule: prepared.historyCapsule });
                    return { newRoot, history, mlDsa65Pk, xWingDraft11Pk: facts.xWingDraft11Pk };
                }
                const committed = await postRotation(args.token, commit);
                expect(committed.statusCode, committed.body).toBe(200);
                expect(committed.json()).toEqual({ status: 'rotated' });
                // Losing the success response cannot prevent the already-saved backup from signing in normally.
                const replay = await postRotation(args.token, commit);
                expect(replay.statusCode, replay.body).toBe(401);
                return { newRoot, history, mlDsa65Pk, xWingDraft11Pk: facts.xWingDraft11Pk };
            };

            const stableLabel = { entity: 'account_directory_home', field: 'label', id: 'srv_existing' } as const;
            const labelValue = 'Existing Directory Home';
            const publicLabelKey = tweetnacl.box.keyPair.fromSecretKey(legacySecret).publicKey;
            const labelDataKey = randomBytes(32);
            const oldLabel = sealPrivateLabelV1({ mode: 'e2ee', binding: stableLabel, value: labelValue, dataKey: labelDataKey,
                recipients: [{ accountId, envelope: {
                    encryptedDataKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ purpose: 'session', suite: 'legacy', dataKey: labelDataKey,
                        recipientPublicKey: publicLabelKey, randomBytes })),
                    recipientContentPublicKeyFingerprint: computeContentPublicKeyFingerprint(publicLabelKey),
                } }], randomBytes });
            labelDataKey.fill(0);

            const apiTokenId = randomUUID();
            const apiToken = await auth.createApiToken({
                accountId, tokenId: apiTokenId,
                label: await prepareCurrentE2eeAccountApiTokenLabel(accountId, apiTokenId, 'Automated deployment'),
            });
            expect((await auth.verifyPat(apiToken.token)).ok).toBe(true);
            const pendingBeforeRotation = await issue();
            // Machine key conversions prepared for the pre-rotation key, one Machine per attempt so that
            // each credential class gets its own verdict.
            const retiredContentPublicKey = tweetnacl.box.keyPair.fromSecretKey(legacySecret).publicKey;
            const wire = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
            const prepareRetiredKeyConversion = async (name: string, nextKey?: Uint8Array) => {
                const sealForRetiredKey = () => sealEncryptedDataKeyEnvelopeV1({ purpose: 'machine', suite: 'legacy', dataKey: randomBytes(32),
                    recipientPublicKey: retiredContentPublicKey, randomBytes });
                const machine = await db.machine.create({ data: { id: `${name}-${accountId}`, accountId,
                    metadata: 'encrypted-metadata', dataEncryptionKey: sealForRetiredKey() } });
                const input = { machineId: machine.id,
                    expected: { dataEncryptionKey: wire(machine.dataEncryptionKey!),
                        metadataVersion: machine.metadataVersion, daemonStateVersion: machine.daemonStateVersion },
                    next: { dataEncryptionKey: wire(nextKey ?? sealForRetiredKey()), metadata: 'encrypted-metadata-next', daemonState: null } };
                return { machine, input, post: (token: string) => app.inject({ method: 'POST',
                    url: `/v1/machines/${machine.id}/content-key/transition`, headers: headers(token), payload: input }) };
            };
            const conversions = {
                revoked: await prepareRetiredKeyConversion('revoked-credentials'),
                inFlight: await prepareRetiredKeyConversion('in-flight-request'),
                reissuedDevice: await prepareRetiredKeyConversion('reissued-device'),
                reissuedTerminal: await prepareRetiredKeyConversion('reissued-terminal'),
                retiredRoot: await prepareRetiredKeyConversion('retired-root',
                    createMachineDataEncryptionKeyV1({ contentRoot, randomBytes }).dataEncryptionKey),
            };
            const preRotationTerminalToken = await auth.createToken(accountId, undefined,
                { signIn: 'new', kind: 'terminal', authority: 'account_automation' });
            // Before the commit both pre-rotation credentials reach the owner (a mismatched basis is a conflict, never a 401).
            const probe = { ...conversions.revoked.input, expected: { ...conversions.revoked.input.expected, metadataVersion: 99 } };
            for (const token of [fixture.token, preRotationTerminalToken]) {
                const reached = await app.inject({ method: 'POST', url: `/v1/machines/${conversions.revoked.machine.id}/content-key/transition`,
                    headers: headers(token), payload: probe });
                expect(reached.statusCode, reached.body).toBe(200);
                expect(reached.json().kind).toBe('conflict');
            }
            const nextSecret = new Uint8Array(32).fill(58);
            await rotate({ token: fixture.token, currentSecret: recoverySecret,
                newSecret: nextSecret, roots: [contentRoot], expectedRevision: 1, beforeCommit: async () => {
                    const preparePassword = await app.inject({ method: 'POST', url: ACCOUNT_PASSWORD_MUTATION_CHALLENGE_PATH_V1,
                        headers: headers(fixture.token), payload: { v: 1, action: 'change', expectedCredentialRevision: 1,
                            normalizedNativeEmail: fixture.email, newE2eePassword: { authKey: toWire(fixture.passwordAuthKey), envelope: fixture.passwordEnvelope } } });
                    expect(preparePassword.statusCode, preparePassword.body).toBe(200);
                    const change = await buildE2eeAccountPasswordChangeRequestV1({ randomBytes: randomBytes, action: 'change', accountId,
                        normalizedNativeEmail: fixture.email, expectedCredentialRevision: 1, recoverySecret,
                        expectedAudience: { origin: 'https://rotation.example.test', serverIdentityId: homeId },
                        expectedEnvelope: fixture.passwordEnvelope, preparation: preparePassword.json() });
                    const edited = await app.inject({ method: 'POST', url: ACCOUNT_PASSWORD_CHANGE_PATH_V1,
                        headers: headers(fixture.token), payload: change });
                    expect(edited.statusCode, edited.body).toBe(200);
                } });
            expect((await auth.verifyPat(apiToken.token)).ok).toBe(true);
            const first = await rotate({ token: fixture.token, currentSecret: recoverySecret,
                newSecret: nextSecret, roots: [contentRoot], expectedRevision: 2 });
            expect((await auth.verifyPat(apiToken.token)).ok).toBe(false);
            const staleProof = await signIn(pendingBeforeRotation, recoverySecret);
            expect(staleProof.statusCode, staleProof.body).toBe(401);

            const loginAfterFirst = await signIn(await issue(), nextSecret);
            expect(loginAfterFirst.statusCode, loginAfterFirst.body).toBe(200);
            const activeAfterFirst = loginAfterFirst.json().token;
            // After the commit, no credential may have a write accepted that was prepared for the retired key.
            const terminalAfterFirst = await signIn(await issue(), nextSecret, 'terminal');
            expect(terminalAfterFirst.statusCode, terminalAfterFirst.body).toBe(200);
            const verdict = async (response: Awaited<ReturnType<typeof conversions.revoked.post>>) =>
                response.statusCode === 200 ? response.json().kind : response.statusCode;
            const outcomes = {
                revokedDeviceToken: await verdict(await conversions.revoked.post(fixture.token)),
                revokedTerminalToken: await verdict(await conversions.revoked.post(preRotationTerminalToken)),
                revokedApiToken: await verdict(await conversions.revoked.post(apiToken.token)),
                // Authenticated before the commit, applied after it: the route has nothing left to check but its owner.
                requestInFlightAcrossCommit: (await inTx(tx => transitionMachineContentKeyInTx({
                    tx, accountId, input: conversions.inFlight.input }))).kind,
                reissuedDeviceToken: await verdict(await conversions.reissuedDevice.post(activeAfterFirst)),
                reissuedTerminalToken: await verdict(await conversions.reissuedTerminal.post(terminalAfterFirst.json().token)),
                reissuedDeviceTokenRetiredRoot: await verdict(await conversions.retiredRoot.post(activeAfterFirst)),
            };
            expect(outcomes).toEqual({
                revokedDeviceToken: 401, revokedTerminalToken: 401, revokedApiToken: 401,
                requestInFlightAcrossCommit: 'refused', reissuedDeviceToken: 'refused',
                reissuedTerminalToken: 'refused', reissuedDeviceTokenRetiredRoot: 'refused',
            });
            for (const { machine } of Object.values(conversions)) {
                expect(await db.machine.findUniqueOrThrow({ where: { id: machine.id } })).toEqual(machine);
            }
            expect((await prepare(activeAfterFirst)).historyCapsule).toBe(toWire(first.history));
            // A Cloud Machine set up and ready before the next replacement; it must be approved again after it.
            const afterFirst = { approverToken: activeAfterFirst, root: first.newRoot, accountXWingPk: first.xWingDraft11Pk,
                recoveryLocator: locator, recoverySecret: nextSecret, accountMlDsa65Pk: first.mlDsa65Pk };
            const earlierMachines = [await pairCloudMachine({ ...afterFirst, name: 'cloud-earlier' }),
                await pairCloudMachine({ ...afterFirst, name: 'computer-earlier', computer: true })];
            for (const earlier of earlierMachines) {
                expect((await earlier.acknowledge()).statusCode).toBe(200);
                expect(await earlier.target()).toBe('ready');
            }

            const firstRecipient = await readAccountRecipient(activeAfterFirst, earlierMachines[0].machineId);
            const newestSecret = new Uint8Array(32).fill(59);
            const second = await rotate({ token: activeAfterFirst, currentSecret: nextSecret,
                newSecret: newestSecret, roots: [contentRoot, first.newRoot], expectedRevision: 3 });
            const stored = await db.account.findUniqueOrThrow({ where: { id: accountId }, select: {
                publicKey: true, tokenEpoch: true, pqSigningPublicKey: true, accountScopedWriteV2At: true, legacySignInsRevoked: true,
            } });
            expect(stored).toMatchObject({ publicKey: legacyPublicLocator, tokenEpoch: 2,
                pqSigningPublicKey: decodeBase64(second.mlDsa65Pk, 'base64url'), legacySignInsRevoked: true });
            expect(stored.accountScopedWriteV2At).toBeInstanceOf(Date);
            const parsed = parseRecoveryKey(formatRecoveryKey(newestSecret, locator));
            if (!parsed.ok || !parsed.locator) throw new Error('Expected tagged recovery backup');
            const currentSignIn = await signIn(await issue(), parsed.bytes);
            expect(currentSignIn.statusCode, currentSignIn.body).toBe(200);
            const currentToken = currentSignIn.json().token;
            const prepareOldWrapper = await app.inject({ method: 'POST', url: ACCOUNT_PASSWORD_MUTATION_CHALLENGE_PATH_V1,
                headers: headers(currentToken), payload: { v: 1, action: 'change', expectedCredentialRevision: 4,
                    normalizedNativeEmail: fixture.email, newE2eePassword: { authKey: toWire(fixture.passwordAuthKey), envelope: fixture.passwordEnvelope } } });
            expect(prepareOldWrapper.statusCode, prepareOldWrapper.body).toBe(409);
            expect(prepareOldWrapper.json()).toEqual({ error: 'credential_inconsistent' });

            // The test runner loads the CLI fixture with its own aliases. The Server
            // compiler sees only the parity contracts at this process boundary.
            const cliTestkitPath = '../../../../../../cli/src/auth/accountService/testkit/recoveryRotationParity';
            const cli = await import(cliTestkitPath) as {
                readDirectoryLabelAfterRecoveryRotation(input: {
                    endpoint: string;
                    homeId: string;
                    recoveryKey: string;
                    binding: PrivateLabelBindingV1;
                    label: PrivateLabelReadV1 | null;
                    request: (path: string, init?: RequestInit) => Promise<Response>;
                }): Promise<{ token: string; label: string | null }>;
                createReplacementPasswordAfterRecoveryRotation(input: {
                    password: string;
                    secret: Uint8Array;
                    homeId: string;
                    accountId: string;
                    locator: Uint8Array;
                }): Promise<{ authKey: string; envelope: PasswordWrappedRecoverySecret }>;
                openPasswordAfterRecoveryRotation(password: string, envelope: PasswordWrappedRecoverySecretV2): Promise<Uint8Array>;
            };
            const directory = await cli.readDirectoryLabelAfterRecoveryRotation({
                endpoint: 'https://rotation.example.test', homeId,
                recoveryKey: formatRecoveryKey(newestSecret, locator), binding: stableLabel,
                label: projectPrivateLabelForRecipientV1({ stored: oldLabel, recipientAccountId: accountId }),
                request: async (url, init) => {
                    const method = (init?.method ?? 'GET') as HTTPMethods;
                    const response = await app.inject({
                        method, url, headers: Object.fromEntries(new Headers(init?.headers).entries()),
                        ...(init?.body == null ? {} : { payload: String(init.body) }),
                    });
                    return new Response(response.body, { status: response.statusCode });
                },
            });
            expect(directory.label).toBe(labelValue);
            const directoryRead = await app.inject({ method: 'POST', url: ACCOUNT_RECOVERY_HISTORY_PATH_V1,
                headers: headers(directory.token), payload: { homeId, accountId, locator: accountSigningPublicKey } });
            expect(directoryRead.statusCode, directoryRead.body).toBe(403);

            const pairedTerminal = tweetnacl.box.keyPair();
            const claimSecret = randomBytes(32);
            const pairedPublicKey = encodeBase64(pairedTerminal.publicKey);
            const pairingStart = await app.inject({ method: 'POST', url: '/v1/auth/request', payload: {
                publicKey: pairedPublicKey, supportsV2: true,
                claimSecretHash: createHash('sha256').update(claimSecret).digest('base64url'),
            } });
            expect(pairingStart.statusCode, pairingStart.body).toBe(200);
            const pairing = { terminalEphemeralPublicKey: pairedTerminal.publicKey, pairingSecret: new Uint8Array(randomBytes(32)),
                createdAtMs: 1, expiresAtMs: 100, randomBytes };
            const oldProfile = terminalProvisioning.sealTerminalProvisioningV3Payload({
                ...pairing, contentPrivateKey: legacySecret, contentRoot: second.newRoot,
            });
            const approve = async (response: Uint8Array, responseKind: 'rotatedContent' | 'dataKey') => await app.inject({
                method: 'POST', url: '/v1/auth/response', headers: headers(currentToken),
                payload: { publicKey: pairedPublicKey, response: encodeBase64(response), responseKind },
            });
            const staleProfile = await approve(oldProfile, 'dataKey');
            expect(staleProfile.statusCode, staleProfile.body).toBe(409);
            const currentProfile = terminalProvisioning.sealTerminalProvisioningV3Response(pairing, {
                type: 'rotatedContent', contentRoot: second.newRoot, recoveryLocator: locator,
            });
            const approvedProfile = await approve(currentProfile, 'rotatedContent');
            expect(approvedProfile.statusCode, approvedProfile.body).toBe(200);
            const pairedClaim = await app.inject({ method: 'POST', url: '/v1/auth/request/claim', payload: {
                publicKey: pairedPublicKey, claimSecret: toWire(claimSecret),
            } });
            expect(pairedClaim.statusCode, pairedClaim.body).toBe(200);
            const pairedWire = pairedClaim.json<{ token: string; response: string }>();
            const openedPairing = terminalProvisioning.claimTerminalProvisioningV3Response({
                ...pairing, recipientSecretKey: pairedTerminal.secretKey,
                payload: decodeBase64(pairedWire.response), nowMs: 2,
            });
            expect(openedPairing).toEqual({ ok: true, material: {
                type: 'rotatedContent', contentRoot: second.newRoot, recoveryLocator: locator,
            } });
            expect((await auth.verifyTokenForRoute(pairedWire.token))?.extras)
                .toMatchObject({ terminalPairingClaimConsumedV1: true });
            const pairedHistory = await app.inject({ method: 'POST', url: ACCOUNT_RECOVERY_HISTORY_PATH_V1,
                headers: headers(pairedWire.token), payload: { homeId, accountId, locator: accountSigningPublicKey } });
            expect(pairedHistory.statusCode, pairedHistory.body).toBe(200);
            const pairedCapsule = decodeBase64(pairedHistory.json<{ historyCapsule: string }>().historyCapsule, 'base64url');
            expect(openAccountRecoveryHistoryV1({ scope, contentRoot: second.newRoot, capsule: pairedCapsule }))
                .toEqual({ legacyContentKey: legacySecret, predecessorContentRoots: [contentRoot, first.newRoot] });
            expect(openAccountRecoveryHistoryLegacySecretV1({ scope, recoverySecret: second.newRoot, capsule: pairedCapsule })).toBeNull();

            const terminalLogin = await signIn(await issue(), parsed.bytes, 'terminal');
            expect(terminalLogin.statusCode, terminalLogin.body).toBe(200);
            const terminalToken = terminalLogin.json().token;
            const signInId = (await auth.verifyToken(terminalToken))?.signIn?.id;
            if (!signInId) throw new Error('Expected fresh terminal sign-in provenance');
            const installation = tweetnacl.sign.keyPair();
            const installationRecipient = await createXWingDraft11Recipient(randomBytes(32));
            const { id: machineId, installationId } = await db.machine.create({ data: {
                id: `rotated-machine-${accountId}`, accountId, signInId, metadata: 'encrypted-metadata',
                installationId: `rotated-installation-${accountId}`, installationPublicKey: installation.publicKey,
            } });
            if (!installationId) throw new Error('Expected registered installation');
            const request: MachineContentRootUpgradeRequestV1 = { v: 1, homeId, accountId, machineId, installationId, signInId,
                installationEd25519Pk: toWire(installation.publicKey), xwingPk: toWire(installationRecipient.publicKey) };
            const ack: MachineContentRootUpgradeDirectAckV1 = { v: 1, requestId: computeMachineContentRootRequestIdV1(request),
                accountXWingPk: second.xWingDraft11Pk, source: 'local-recovery' };
            const ackInput = createMachineContentRootDirectAcknowledgementInputV1(ack);
            const acknowledge = async (signingSecret: Uint8Array) => app.inject({
                method: 'POST', url: buildMachineContentRootUpgradePathV1(machineId), headers: headers(terminalToken), payload: {
                    op: 'acknowledge', request: { op: 'request', request,
                        installationSignature: signMachineContentRootRequestV1(request, installation.secretKey) },
                    ack, installationSignature: toWire(tweetnacl.sign.detached(ackInput, installation.secretKey)),
                    accountSignature: toWire(await signAccountMlDsa65(ackInput, deriveAccountSigningSeedV2(signingSecret), randomBytes)),
                },
            });
            const oldAcknowledgement = await acknowledge(nextSecret);
            expect(oldAcknowledgement.statusCode, oldAcknowledgement.body).toBe(403);
            const currentAcknowledgement = await acknowledge(parsed.bytes);
            expect(currentAcknowledgement.statusCode, currentAcknowledgement.body).toBe(200);
            expect(currentAcknowledgement.json()).toEqual({ phase: 'ready' });
            const pairedSignInId = (await auth.verifyToken(pairedWire.token))?.signIn?.id;
            if (!pairedSignInId) throw new Error('Expected claimed terminal sign-in provenance');
            const pairedMachineId = `paired-rotated-machine-${accountId}`;
            const pairedInstallationId = `paired-rotated-installation-${accountId}`;
            const pairedInstallation = tweetnacl.sign.keyPair();
            const pairedInstallationRecipient = await createXWingDraft11Recipient(randomBytes(32));
            const installationXWingPublicKey = toWire(pairedInstallationRecipient.publicKey);
            pairedInstallationRecipient.secretKey.fill(0);
            const installationEd25519Pk = toWire(pairedInstallation.publicKey);
            const machineKey = createMachineDataEncryptionKeyV1({ contentRoot: second.newRoot, randomBytes });
            const registerPairedMachine = async (xwingPk: string) => {
                const contentPublicKeyFingerprint = computeContentPublicKeyFingerprint(decodeBase64(xwingPk, 'base64url'));
                const installationProof = signMachineInstallationProof({
                    payload: { version: 1, accountId, machineId: pairedMachineId, installationId: pairedInstallationId,
                        installationXWingPublicKey, contentPublicKeyFingerprint },
                    privateKey: toWire(pairedInstallation.secretKey),
                });
                return await app.inject({ method: 'POST', url: '/v1/machines', headers: headers(pairedWire.token), payload: {
                    id: pairedMachineId, metadata: 'encrypted-metadata', dataEncryptionKey: encodeBase64(machineKey.dataEncryptionKey),
                    installationId: pairedInstallationId, installationPublicKey: installationEd25519Pk,
                    installationXWingPublicKey, installationProof, contentPublicKeyFingerprint,
                } });
            };
            const staleRegistration = await registerPairedMachine(first.xWingDraft11Pk);
            expect(staleRegistration.statusCode, staleRegistration.body).toBe(400);
            const pairedRegistration = await registerPairedMachine(second.xWingDraft11Pk);
            expect(pairedRegistration.statusCode, pairedRegistration.body).toBe(200);
            // A wrap under the current root is admitted only once this installation acknowledged the current binding,
            // and only from a proposal that names that binding: a root of an earlier generation is refused.
            const paired = { token: pairedWire.token, machineId: pairedMachineId };
            expect(await convertMachineKey({ ...paired, root: second.newRoot })).toBe('refused');
            const pairedRequest = { ...request, machineId: pairedMachineId, installationId: pairedInstallationId,
                installationEd25519Pk, signInId: pairedSignInId, xwingPk: installationXWingPublicKey };
            const pairedAck = { ...ack, requestId: computeMachineContentRootRequestIdV1(pairedRequest), source: 'paired' as const };
            const pairedAcknowledgement = await app.inject({
                method: 'POST', url: buildMachineContentRootUpgradePathV1(pairedMachineId),
                headers: headers(pairedWire.token), payload: {
                    op: 'acknowledge', request: { op: 'request', request: pairedRequest,
                        installationSignature: signMachineContentRootRequestV1(pairedRequest, pairedInstallation.secretKey) },
                    ack: pairedAck, installationSignature: toWire(tweetnacl.sign.detached(
                        createMachineContentRootDirectAcknowledgementInputV1(pairedAck), pairedInstallation.secretKey)),
                },
            });
            expect(pairedAcknowledgement.statusCode, pairedAcknowledgement.body).toBe(200);
            expect(pairedAcknowledgement.json()).toEqual({ phase: 'ready' });
            // A proposal from the previous generation waits out rotation and re-acknowledgement: it is still refused.
            expect(await convertMachineKey({ ...paired, root: first.newRoot, signedXWingRecipient: firstRecipient, unnamedRecipient: true })).toBe('refused');
            expect(await convertMachineKey({ ...paired, root: first.newRoot, signedXWingRecipient: firstRecipient })).toBe('refused');
            expect(await convertMachineKey({ ...paired, root: second.newRoot, unnamedRecipient: true })).toBe('refused');
            expect(await convertMachineKey({ ...paired, root: second.newRoot })).toBe('committed');

            const current = { approverToken: currentToken, root: second.newRoot, recoveryLocator: locator,
                accountXWingPk: second.xWingDraft11Pk, recoverySecret: newestSecret, accountMlDsa65Pk: second.mlDsa65Pk };
            const cloud = await pairCloudMachine({ ...current, name: 'cloud-full' });
            expect(await cloud.target()).toBe('upgrade-pending');
            expect(await cloud.convertKey()).toBe('refused');
            expect((await cloud.read()).statusCode).toBe(200);
            const cloudAcknowledgement = await cloud.acknowledge();
            expect(cloudAcknowledgement.statusCode, cloudAcknowledgement.body).toBe(200);
            expect(cloudAcknowledgement.json()).toEqual({ phase: 'ready' });
            expect(await cloud.target()).toBe('ready');
            expect(await cloud.target({ installationId: `replaced-installation-${accountId}` })).toBe('upgrade-pending');
            expect(await cloud.convertKey()).toBe('committed');
            for (const excluded of [await pairCloudMachine({ ...current, name: 'cloud-restricted', row: { accessClass: 'restricted' } }),
                await pairCloudMachine({ ...current, name: 'cloud-deployment-app', row: { deploymentAppDeploymentId: `deployment-${accountId}` } })]) {
                expect((await excluded.read()).statusCode).toBe(403);
                expect((await excluded.acknowledge()).statusCode).toBe(403);
                expect(await excluded.target()).toBe('unavailable');
            }
            // Approving again stays as strict as ordinary registration for a different installation key, a content key
            // that isn't the Account's current one, and an Account whose older sign-ins were never revoked.
            const [refusedEarlier] = earlierMachines;
            const beforeRefusals = await refusedEarlier.stored();
            const otherInstallation = await refusedEarlier.approveAgain(current, { installation: tweetnacl.sign.keyPair() });
            expect(otherInstallation.statusCode, otherInstallation.body).not.toBe(200);
            const previousContentKey = await refusedEarlier.approveAgain(current, { accountXWingPk: first.xWingDraft11Pk });
            expect(previousContentKey.statusCode, previousContentKey.body).toBe(409);
            expect(previousContentKey.json()).toMatchObject({ reason: 'machine_sign_in_re_pair_unavailable' });
            await db.account.update({ where: { id: accountId }, data: { legacySignInsRevoked: false } });
            const liveOlderSignIns = await refusedEarlier.approveAgain(current);
            expect(liveOlderSignIns.statusCode, liveOlderSignIns.body).not.toBe(200);
            await db.account.update({ where: { id: accountId }, data: { legacySignInsRevoked: true } });
            expect(await refusedEarlier.stored()).toEqual(beforeRefusals);
            // Approved before this replacement: not ready until the person approves the same Machine again.
            for (const earlier of earlierMachines) {
                expect(await earlier.target()).toBe('upgrade-pending');
                const approvedAgain = await earlier.approveAgain(current);
                expect(approvedAgain.statusCode, approvedAgain.body).toBe(200);
                expect(approvedAgain.json()).toMatchObject({ machine: { id: earlier.machineId }, machineSignInRePair: true });
                expect(await earlier.stored()).toEqual({ signInId: earlier.signInId(), installationBinding: expect.anything(),
                    contentPublicKeyFingerprint: computeContentPublicKeyFingerprint(decodeBase64(second.xWingDraft11Pk, 'base64url')) });
                expect((await earlier.read()).statusCode).toBe(200);
                expect((await earlier.acknowledge()).statusCode).toBe(200);
                expect(await earlier.target()).toBe('ready');
                expect(await earlier.convertKey()).toBe('committed');
            }


            const unlocked = await app.inject({ method: 'POST', url: '/v1/auth/email/unlock', payload: {
                v: 1, email: fixture.email, authKey: toWire(fixture.passwordAuthKey),
            } });
            expect(unlocked.statusCode, unlocked.body).toBe(200);
            const password = NativeEmailPasswordUnlockResponseV1Schema.parse(unlocked.json());
            if (password.envelope.v !== 2) throw new Error('Expected rotated password envelope');
            expect(password.envelope).toMatchObject({ accountSigningPublicKey, mlDsa65Pk: second.mlDsa65Pk });
            const wrapped = decodeBase64(password.envelope.cipher.ciphertext, 'base64url');
            const unwrap = createDecipheriv('aes-256-gcm', wrappingKey, decodeBase64(password.envelope.cipher.nonce, 'base64url'));
            unwrap.setAAD(createPasswordEnvelopeAadV2(password.envelope));
            unwrap.setAuthTag(wrapped.subarray(-16));
            const unwrapped = new Uint8Array(Buffer.concat([unwrap.update(wrapped.subarray(0, -16)), unwrap.final()]));
            expect(unwrapped).toEqual(newestSecret);
            expect(await signIn(password.challenge, unwrapped)).toMatchObject({ statusCode: 200 });

            const replacementPassword = 'new password after recovery rotation';
            const replacement = await cli.createReplacementPasswordAfterRecoveryRotation({
                password: replacementPassword, secret: parsed.bytes, homeId, accountId, locator: parsed.locator,
            });
            const preparedReplacement = await app.inject({ method: 'POST', url: ACCOUNT_PASSWORD_MUTATION_CHALLENGE_PATH_V1,
                headers: headers(currentToken), payload: { v: 1, action: 'recover', expectedCredentialRevision: 4,
                    normalizedNativeEmail: fixture.email, newE2eePassword: replacement } });
            expect(preparedReplacement.statusCode, preparedReplacement.body).toBe(200);
            const recoverPassword = await buildE2eeAccountPasswordChangeRequestV1({ randomBytes: randomBytes, action: 'recover', accountId,
                normalizedNativeEmail: fixture.email, expectedCredentialRevision: 4,
                recoverySecret: parsed.bytes, recoveryLocator: parsed.locator,
                expectedAudience: { origin: 'https://rotation.example.test', serverIdentityId: homeId },
                expectedEnvelope: replacement.envelope, preparation: preparedReplacement.json() });
            const recoveredPassword = await app.inject({ method: 'POST', url: ACCOUNT_PASSWORD_CHANGE_PATH_V1,
                headers: headers(currentToken), payload: recoverPassword });
            expect(recoveredPassword.statusCode, recoveredPassword.body).toBe(200);
            const freshPasswordUnlock = await app.inject({ method: 'POST', url: '/v1/auth/email/unlock', payload: {
                v: 1, email: fixture.email, authKey: replacement.authKey,
            } });
            expect(freshPasswordUnlock.statusCode, freshPasswordUnlock.body).toBe(200);
            const updated = NativeEmailPasswordUnlockResponseV1Schema.parse(freshPasswordUnlock.json());
            if (updated.envelope.v !== 2) throw new Error('Expected the current binding after password recovery');
            const unlockedRecovery = await cli.openPasswordAfterRecoveryRotation(replacementPassword, updated.envelope);
            expect(unlockedRecovery).toEqual(newestSecret);
            expect(await signIn(updated.challenge, unlockedRecovery)).toMatchObject({ statusCode: 200 });

            const history = openAccountRecoveryHistoryV1({ scope, contentRoot: second.newRoot, capsule: second.history });
            expect(history).toEqual({ legacyContentKey: legacySecret, predecessorContentRoots: [contentRoot, first.newRoot] });
            expect(openAccountRecoveryHistoryV1({ scope, contentRoot: first.newRoot, capsule: second.history })).toBeNull();
            expect(openAccountRecoveryHistoryLegacySecretV1({ scope, recoverySecret: second.newRoot, capsule: second.history })).toBeNull();
            expect(openAccountRecoveryHistoryLegacySecretV1({ scope, recoverySecret: newestSecret, capsule: second.history })).toEqual(recoverySecret);
        }, { authentication: 'real' });
    });
});
