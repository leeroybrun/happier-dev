import { installationXWingPublicKeyFixture } from '../../../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, beforeEach, vi } from 'vitest';
import type { Socket } from 'socket.io';
import nacl from 'tweetnacl';
import { decodeBase64 } from 'privacy-kit';
import { MACHINE_PLAIN_DATA_KEY_MARKER, SESSION_PENDING_ENQUEUE_BY_MACHINE_EVENT_V1, SessionPendingEnqueueByMachineRequestV1Schema,
    SessionPendingEnqueueByMachineResponseV1Schema, encodePlainMachineStoredContent, signExternalActionMachineRpcRequestV1, signMachineInstallationProof } from '@happier-dev/protocol';
import { buildSessionSpawnInitialInputLocalIdV1 } from '@happier-dev/protocol/sessions/messages/spawnedFirstTurn';
import { EXTERNAL_ACTION_EFFECT_ACTION_HEADER, EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER, EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER,
    EXTERNAL_ACTION_RESOLVED_TARGET_HEADER, encodeExternalActionResolvedTargetV1, signExternalActionMachineRequestV1 } from '@happier-dev/protocol/actions';
import { APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { isApprovalDecisionReviewerBindingV1 } from '@happier-dev/protocol/actions/externalActionBindingAuthority';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { createExternalActionDaemonDispatchResponse, ExternalActionDaemonDispatchRequestSchema, prepareExternalActionResponseEnvelopeV1,
    ExternalActionExecutionAuthorizationV1Schema, type ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { OTHER_COMPUTER_SIGN_IN_METHOD_V1 } from '@happier-dev/protocol/auth/accountSignIns';
import { API_TOKEN_FULL_GRANT_V1, type ApiTokenGrantV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { sealExternalActionRequestV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { createXWingDraft11Recipient } from '@happier-dev/protocol/crypto/xWingDraft11';
import { computeSessionSecretGrantRequestDigestV1, openMachineSessionSecretGrantV1, SessionSecretGrantResultV1Schema,
    type SessionSecretGrantMachineBodyV1 } from '@happier-dev/protocol/deployments/machineSessionSecretGrantV1';
import { createSavedSecretResourceInTx } from '@/app/account/savedSecrets/savedSecretResourceService';
import { bindRestrictedSessionSocketSigningPathV1, deriveRestrictedSpawnSessionCreationTagV1, publishRestrictedSpawnSessionV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { auth } from '@/app/auth/auth';
import { verifyExternalActionMachineRpcExecution } from '@/app/auth/externalActionExecutionAuthorization';
import { currentAccountStoredContentCompatibilityHeaders } from '@/app/api/testkit/accountStoredContentCompatibility';
import { createExternalActionDaemonDispatcher, type ExternalActionForwardRpcCall } from '@/app/api/socket/externalActionDispatcher';
import { VERIFIED_MACHINE_INSTALLATION_ID_SOCKET_DATA_KEY } from '@/app/api/socket/machineSocketInstallationProof';
import { machineUpdateHandler } from '@/app/api/socket/machineUpdateHandler';
import { createAuthenticatedFakeSocket, createSocketRoomDiscoveryHarness, getSocketHandler } from '@/app/api/testkit/socketHarness';
import { removeMachineAccessGrantInTx } from '@/app/machines/machineAccess';
import { db } from '@/storage/db';
import { getOrCreateServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { inTx } from '@/storage/inTx';
import { createDatabaseIntegrationHarness } from '@/testkit/databaseIntegrationHarness';
import { setEligibleMachineAccessGrantInTx } from '@/testkit/machineAccessGrant.testkit';
import { preparePlainAccountApiTokenLabel } from '@/testkit/privateLabelFixture';
import { matchesInstalledRestrictedSpawnScope } from '../../../../../../cli/src/auth/restrictedMachineCredentialScope';
import { createAuthenticatedTestApp } from '../../testkit/sqliteFastify';
import { accessKeysRoutes } from '../accessKeys/accessKeysRoutes';
import { registerSessionArchiveRoutes } from '../session/registerSessionArchiveRoutes';
import { registerSessionCreateOrLoadRoute } from '../session/registerSessionCreateOrLoadRoute';
import { registerSessionListingRoutes } from '../session/registerSessionListingRoutes';
import { registerSessionMessageRoutes } from '../session/registerSessionMessageRoutes';
import { registerSessionSecretGrantRoutes } from '../session/registerSessionSecretGrantRoutes';
import { registerExternalActionRoutes } from './registerExternalActionRoutes';
import * as installationStore from '../../../../../../cli/src/daemon/identity/store';
import { readMachineSecretGrantTestSeedForIdentity } from '../../../../../../cli/src/deployments/secrets/machineSecretGrant.testkit';

beforeEach(() => { vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity); });

const actionId = SESSION_SPAWN_NEW_ACTION_ID_V1;
let harness: Awaited<ReturnType<typeof createDatabaseIntegrationHarness>>;
beforeAll(async () => {
    harness = await createDatabaseIntegrationHarness({ tempDirPrefix: 'guest-token-start-', initAuth: true, initEncrypt: true,
        env: { AUTH_REQUIRED_LOGIN_PROVIDERS: '', HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional' } });
}, 120_000);
afterAll(async () => { await harness?.close(); });

/** A person's own API key and somebody else's computer that is shared with them. The socket to that computer is the boundary. */
async function createGuestJourney(accessClass: 'full' | 'restricted', options: Readonly<{ shared?: false; starter?: 'guest' | 'owner' }> = {}) {
    const owner = await db.account.create({ data: { encryptionMode: 'plain' } });
    const guest = options.starter === 'owner' ? owner : await db.account.create({ data: { encryptionMode: 'plain' } });
    const keys = nacl.sign.keyPair();
    const installationId = randomUUID();
    const machineId = randomUUID();
    await db.machine.create({ data: { id: machineId, accountId: owner.id, accessClass, active: true, lastActiveAt: new Date(),
        installationId, installationPublicKey: keys.publicKey, installationXWingPublicKey: installationXWingPublicKeyFixture(keys.publicKey),
        metadata: encodePlainMachineStoredContent({ host: 'shared', platform: 'linux', happyCliVersion: 'test',
            homeDir: '/home/shared', happyHomeDir: '/home/shared/.happier' }),
        dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64'),
        operationProtocolCapabilitiesRevision: 1,
        operationProtocolCapabilities: { externalActionExecutionAuthorization: { protocolVersions: [1] },
            requesterExecutionIsolation: { protocolVersions: [1] }, sessionInputAdmission: { protocolVersions: [1] } } } });
    if (options.shared !== false && guest !== owner) {
        expect(await inTx(tx => setEligibleMachineAccessGrantInTx(tx, { actorAccountId: owner.id, machineId,
            principal: { kind: 'account', accountId: guest.id }, level: 'view' }))).toMatchObject({ kind: 'saved' });
    }
    const received: Array<ReturnType<typeof ExternalActionDaemonDispatchRequestSchema.parse>> = [];
    const forwardRpc: ExternalActionForwardRpcCall = async request => {
        const packet = ExternalActionDaemonDispatchRequestSchema.parse(request.callParams);
        received.push(packet);
        return { ok: true, result: createExternalActionDaemonDispatchResponse(prepareExternalActionResponseEnvelopeV1({ v: 1, actionId: packet.actionId,
            ...(packet.envelope.requestId ? { requestId: packet.envelope.requestId } : {}), execution: { ok: true, result: { type: 'started' } } })) };
    };
    const app = createAuthenticatedTestApp({ authentication: 'real' });
    registerExternalActionRoutes(app, { dispatch: createExternalActionDaemonDispatcher({ io: createSocketRoomDiscoveryHarness(async () => []), forwardRpc }) });
    registerSessionCreateOrLoadRoute(app);
    registerSessionListingRoutes(app);
    registerSessionSecretGrantRoutes(app);
    registerSessionArchiveRoutes(app);
    accessKeysRoutes(app);
    const createKey = async (grant: Partial<ApiTokenGrantV1> = {}, parentTokenId?: string) => auth.createApiToken({ accountId: guest.id,
        tokenId: randomUUID(), label: await preparePlainAccountApiTokenLabel(guest.id, 'Guest key'),
        grant: { ...API_TOKEN_FULL_GRANT_V1, ...grant }, ...(parentTokenId ? { parentTokenId, expiresAt: new Date(Date.now() + 60_000) } : {}) });
    const start = (bearer: string, input: Readonly<Record<string, unknown>> = {}, target = machineId) => app.inject({ method: 'POST',
        url: `/v1/actions/${actionId}`, headers: { authorization: `Bearer ${bearer}` },
        payload: { v: 1, requestId: randomUUID(), target: { kind: 'machine', machineId: target }, input: {
            directory: { kind: 'path', path: '/workspace' },
            agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } }, ...input } } });
    // A Restricted computer sends its own sign-in with every signed call.
    let installedBearer: string | undefined;
    if (accessClass === 'restricted') {
        const signIn = await db.accountSignIn.create({ data: { accountId: owner.id, kind: 'terminal', method: 'approval' } });
        await db.machine.update({ where: { id: machineId }, data: { signInId: signIn.id } });
        installedBearer = await auth.createToken(owner.id, { restrictedMachine: { v: 1, homeId: await getOrCreateServerIdentityId(), machineId, installationId } },
            { kind: 'restricted_machine', authority: 'account_automation', signIn: { existing: signIn.id } });
    }
    /** The shared computer carrying out the signed start it received. */
    const sign = (signed: ExternalActionExecutionAuthorizationV1, method: 'GET' | 'POST', path: string, body?: Record<string, unknown>) => ({
        [EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER]: signed.token, [EXTERNAL_ACTION_EFFECT_ACTION_HEADER]: actionId,
        [EXTERNAL_ACTION_RESOLVED_TARGET_HEADER]: encodeExternalActionResolvedTargetV1(signed.binding.target),
        [EXTERNAL_ACTION_MACHINE_SIGNATURE_HEADER]: signExternalActionMachineRequestV1({ authorizationToken: signed.token,
            effectActionId: actionId, target: signed.binding.target, installationId, requestId: signed.binding.requestId,
            method, path, body, privateKey: keys.secretKey }) });
    const installed = (signed: ExternalActionExecutionAuthorizationV1) => (method: 'GET' | 'POST', path: string, body?: Record<string, unknown>) =>
        app.inject({ method, url: path, ...(body ? { payload: body } : {}), headers: { ...currentAccountStoredContentCompatibilityHeaders,
            ...(installedBearer ? { authorization: `Bearer ${installedBearer}` } : {}), ...sign(signed, method, path, body) } });
    /** The computer's own sign-in, which it sends beside the proof of a Session's running process. */
    const machineBearer = async () => {
        if (installedBearer) return installedBearer;
        const signIn = await db.accountSignIn.create({ data: { accountId: owner.id, kind: 'terminal', method: 'approval' } });
        await db.machine.update({ where: { id: machineId }, data: { signInId: signIn.id } });
        return await auth.createToken(owner.id, undefined, { kind: 'terminal', authority: 'account_automation', signIn: { existing: signIn.id } });
    };
    const readGrants = (signed: ExternalActionExecutionAuthorizationV1, sessionId: string) => {
        const body: SessionSecretGrantMachineBodyV1 = { operation: 'read', sessionId, machineId, installationId };
        return installed(signed)('POST', `/v1/sessions/${sessionId}/machine-secret-grants`, { ...body, proof: signMachineInstallationProof({
            payload: { version: 1, accountId: owner.id, machineId, installationId,
                sessionSecretGrant: { requestBodyDigest: computeSessionSecretGrantRequestDigestV1(body) } }, privateKey: keys.secretKey }) });
    };
    const bear = (signed: ExternalActionExecutionAuthorizationV1) => installed(signed)('POST', '/v1/sessions', {
        tag: deriveRestrictedSpawnSessionCreationTagV1(signed.binding), metadataLayoutVersion: 1,
        sharedMetadata: { ciphertext: JSON.stringify({ v: 1 }) }, ownerMetadata: { t: 'plain', v: { v: 1 } },
        dataEncryptionKey: null, encryptionMode: 'plain' });
    const signedStart = () => {
        const signed = received.at(-1)?.executionAuthorization;
        if (!signed) throw new Error('The shared computer received no signed start');
        return signed;
    };
    /** The computer hands a message for the new Session to Home, over its own socket and with the start it holds. */
    const hand = async (signed: ExternalActionExecutionAuthorizationV1, sessionId: string, localId: string, text: string) => {
        const socket = Object.assign(createAuthenticatedFakeSocket({ nsp: { server: createSocketRoomDiscoveryHarness(async () => []) },
            data: { clientType: 'machine-scoped', machineId, [VERIFIED_MACHINE_INSTALLATION_ID_SOCKET_DATA_KEY]: installationId } }),
        { handshake: { auth: { token: await machineBearer() } } });
        machineUpdateHandler(owner.id, socket as unknown as Socket, { operationSocketBatchLimits: { ok: true, limits: { maxItems: 200, maxSerializedBytes: 524_288 } },
            restrictedInstallationOnly: accessClass === 'restricted', resolveCurrentSessionMachine: async () => machineId });
        const params = SessionPendingEnqueueByMachineRequestV1Schema.parse({ v: 1, sessionId, targetMachineId: machineId, localId,
            requestedAction: { v: 1, kind: 'send_now' }, content: { t: 'plain', v: { role: 'user', content: { type: 'text', text } } } });
        const effect = { effectActionId: SESSION_MESSAGE_SEND_ACTION_ID_V1, installationId, target: { kind: 'session' as const, sessionId } };
        const event = SESSION_PENDING_ENQUEUE_BY_MACHINE_EVENT_V1;
        let response: unknown;
        await getSocketHandler(socket, event)({ ...params, externalAction: { v: 1, authorization: signed, ...effect,
            machineSignature: signExternalActionMachineRpcRequestV1({ ...effect, authorizationToken: signed.token, requestId: signed.binding.requestId,
                event, method: event, params, privateKey: keys.secretKey }) } }, (value: unknown) => { response = value; });
        return SessionPendingEnqueueByMachineResponseV1Schema.parse(response).result;
    };
    /** Whether Home lets the computer spend the start it holds on one of its own calls. */
    const spend = (signed: ExternalActionExecutionAuthorizationV1, effectActionId: string, name: string, params: Readonly<Record<string, unknown>>) => {
        const effect = { effectActionId, installationId, target: signed.binding.target };
        const request = { method: `${machineId}:${name}`, requestId: randomUUID(), params };
        return verifyExternalActionMachineRpcExecution({ v: 1, authorization: signed, ...effect,
            machineSignature: signExternalActionMachineRpcRequestV1({ ...effect, ...request, authorizationToken: signed.token,
                event: SOCKET_RPC_EVENTS.CALL, privateKey: keys.secretKey }) }, request);
    };
    return { app, hand, spend, owner, guest, machineId, received, createKey, start, installed, sign, machineBearer, readGrants, bear, signedStart };
}

it.each(['full', 'restricted'] as const)("starts a person's Session on a %s computer shared with them by their own API key", async accessClass => {
    const j = await createGuestJourney(accessClass);
    try {
        const key = await j.createKey();
        const answer = await j.start(key.token);
        expect(answer.json(), answer.body).toMatchObject({ execution: { ok: true } });

        // The computer gets the person's work there, never their key, its rights or a sign-in.
        const packet = j.received[0]!;
        const signed = j.signedStart();
        expect(signed.binding).toMatchObject({ accountId: j.guest.id, custodianAccountId: j.owner.id, machineId: j.machineId,
            authentication: { kind: 'terminal' }, restrictedTarget: true });
        expect(signed.binding).not.toHaveProperty('grant');
        expect(packet.principal).toMatchObject({ accountId: j.guest.id, authority: 'account_automation', authentication: { kind: 'terminal' } });
        expect(JSON.stringify(packet)).not.toContain(key.token);
        expect(signed.requesterAccountContext).toBeUndefined();
        expect(matchesInstalledRestrictedSpawnScope(undefined, signed)).toBe(true);

        const born = await j.bear(signed);
        expect(born.statusCode, born.body).toBe(200);
        const sessionId: string = born.json().session.id;
        expect(await db.session.findUniqueOrThrow({ where: { id: sessionId }, select: { accountId: true, createdByApiTokenId: true } }))
            .toEqual({ accountId: j.guest.id, createdByApiTokenId: null });

        // No device of the person follows a start by key. The computer reads at once that nothing was picked and goes on.
        const read = await j.readGrants(signed, sessionId);
        expect(read.statusCode, read.body).toBe(200);
        expect(read.json()).toEqual({ ok: true, grants: [] });

        // Nothing here is the person: neither the key nor the computer with this start can hand out their secrets.
        const { installationId } = await db.machine.findUniqueOrThrow({ where: { id: j.machineId }, select: { installationId: true } });
        const publish = { path: `/v1/sessions/${sessionId}/machine-secret-grants`,
            body: { operation: 'set', sessionId, machineId: j.machineId, installationId, grants: [] } };
        const byKey = await j.app.inject({ method: 'POST', url: publish.path, headers: { authorization: `Bearer ${key.token}` }, payload: publish.body });
        expect(byKey.statusCode, byKey.body).toBe(403);
        const byStart = await j.installed(signed)('POST', publish.path, publish.body);
        expect(byStart.statusCode, byStart.body).toBe(403);

        // A second start uses the same row in the person's list of sign-ins.
        expect((await j.start(key.token)).json()).toMatchObject({ execution: { ok: true } });
        const signIns = await db.accountSignIn.findMany({ where: { accountId: j.guest.id }, select: { id: true, method: true } });
        expect(signIns).toEqual([{ id: expect.any(String), method: `${OTHER_COMPUTER_SIGN_IN_METHOD_V1}:${j.machineId}` }]);

        // Deleting the key ends nothing that runs and starts nothing new.
        await db.accountApiToken.delete({ where: { id: key.tokenId } });
        const running = await j.installed(signed)('GET', `/v2/sessions/${sessionId}`);
        expect(running.statusCode, running.body).toBe(200);
        expect((await j.start(key.token)).statusCode).toBe(401);
        expect(j.received).toHaveLength(2);

        // Taking the computer away does end it. On a full one the sign-in the Home made for it ends too.
        expect(await inTx(tx => removeMachineAccessGrantInTx(tx, { actorAccountId: j.owner.id, machineId: j.machineId,
            principal: { kind: 'account', accountId: j.guest.id } }))).toMatchObject({ kind: 'removed' });
        expect((await j.installed(signed)('GET', `/v2/sessions/${sessionId}`)).statusCode).toBe(accessClass === 'full' ? 401 : 403);
        expect((await j.readGrants(signed, sessionId)).statusCode).toBe(accessClass === 'full' ? 401 : 403);
    } finally { await j.app.close(); }
});

it.each(['full', 'restricted'] as const)('brings the first message of a start by key into its Session on a %s shared computer', async accessClass => {
    const j = await createGuestJourney(accessClass);
    try {
        const key = await j.createKey();
        const begin = async (input: Readonly<Record<string, unknown>>) => {
            expect((await j.start(key.token, input)).json()).toMatchObject({ execution: { ok: true } });
            const signed = j.signedStart();
            const born = await j.bear(signed);
            expect(born.statusCode, born.body).toBe(200);
            const sessionId: string = born.json().session.id;
            return { signed, sessionId };
        };
        const { signed, sessionId } = await begin({ initialInput: { text: 'Start here' } });
        const other = await begin({ initialInput: { text: 'Something else' } });
        const silent = await begin({});

        const tag = signed.binding.verifiedPresentSessionSpawnCreationTag;
        if (!tag) throw new Error('Home signed the start without its first message');
        const localId = buildSessionSpawnInitialInputLocalIdV1({ sessionCreationTag: tag });
        // Only this one message of this one start. The computer can't say anything else in the person's name.
        expect(await j.hand(signed, sessionId, 'a-later-message', 'Start here')).toMatchObject({ status: 'rejected' });
        expect(await j.hand(signed, other.sessionId, localId, 'Start here')).toMatchObject({ status: 'rejected' });
        expect(silent.signed.binding.verifiedPresentSessionSpawnCreationTag).toBeUndefined();
        expect(await j.hand(silent.signed, silent.sessionId, localId, 'Start here')).toMatchObject({ status: 'rejected' });
        expect(await db.sessionPendingMessage.count({ where: { session: { accountId: j.guest.id } } })).toBe(0);

        expect(await j.hand(signed, sessionId, localId, 'Start here')).toEqual({ status: 'accepted', localId });
        const { inputAdmissionReceipt } = await db.sessionPendingMessage.findUniqueOrThrow({
            where: { sessionId_localId: { sessionId, localId } }, select: { inputAdmissionReceipt: true } });
        // A key sent it: nobody confirmed anything at a screen.
        expect(inputAdmissionReceipt).not.toHaveProperty('verifiedPresentUser');
    } finally { await j.app.close(); }
});

it.each(['full', 'restricted'] as const)("never lets a start by key decide its person's approval on a %s shared computer", async accessClass => {
    const j = await createGuestJourney(accessClass);
    try {
        // Even a key that may approve: the start it began still isn't the person's decision.
        const key = await j.createKey({ approve: true });
        expect((await j.start(key.token, { initialInput: { text: 'Start here' } })).json()).toMatchObject({ execution: { ok: true } });
        const signed = j.signedStart();
        expect(await j.spend(signed, actionId, RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT, {})).not.toBeNull();
        expect(await j.spend(signed, APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, RPC_METHODS.APPROVAL_REQUEST_DECIDE,
            { artifactId: 'request', decision: 'approve' })).toBeNull();
        expect(isApprovalDecisionReviewerBindingV1(signed.binding)).toBe(false);
        // The same start from the person's own sign-in would count as theirs.
        expect(isApprovalDecisionReviewerBindingV1({ ...signed.binding, authentication: { kind: 'account', tokenEpoch: 0 } })).toBe(true);
    } finally { await j.app.close(); }
});

/** One saved secret as its person keeps it, in their plain Account. */
const saveSecret = async (accountId: string, value: string) => {
    const resourceId = randomUUID();
    expect(await inTx(tx => createSavedSecretResourceInTx(tx, { accountId, resourceId, displayName: value, kind: 'token', encryptionMode: 'plain',
        storedContent: { t: 'plain', v: { v: 1, name: value, kind: 'token', value } } }))).toMatchObject({ ok: true });
    return resourceId;
};
const naming = (resourceId: string, revision = 1) => ({ secretReferenceOverlay: { v: 1, bindings: {
    API_KEY: { ref: `happier:shared-secret:v1:${resourceId}`, revision } } } });

it.each(['full', 'restricted'] as const)('gives a %s shared computer the saved secret a start by key names, and only while the key stands', async accessClass => {
    const j = await createGuestJourney(accessClass);
    try {
        const seed = new Uint8Array(randomBytes(32));
        const { installationId } = await db.machine.update({ where: { id: j.machineId }, data: {
            installationXWingPublicKey: Buffer.from((await createXWingDraft11Recipient(seed)).publicKey) } });
        const homeId = await getOrCreateServerIdentityId();
        const named = await saveSecret(j.guest.id, 'named-secret');
        await saveSecret(j.guest.id, 'secret-nobody-named');
        const key = await j.createKey();
        const begin = async (input: Record<string, unknown>) => {
            const answer = await j.start(key.token, input);
            expect(answer.json(), answer.body).toMatchObject({ execution: { ok: true } });
            const signed = j.signedStart();
            const born = await j.bear(signed);
            expect(born.statusCode, born.body).toBe(200);
            return { signed, sessionId: String(born.json().session.id) };
        };
        const readValues = async ({ signed, sessionId }: Awaited<ReturnType<typeof begin>>) => {
            const read = await j.readGrants(signed, sessionId);
            expect(read.statusCode, read.body).toBe(200);
            expect(read.body).not.toContain('named-secret');
            const result = SessionSecretGrantResultV1Schema.parse(read.json());
            return result.ok ? await Promise.all(result.grants.map(grant => openMachineSessionSecretGrantV1({ sessionCipher: null, grant, sessionId,
                machineId: j.machineId, installationId: installationId!, installationXWingSeed: seed, issuer: { homeId, accountId: j.guest.id } }))) : result;
        };
        const started = await begin(naming(named));
        const secret = [{ kind: 'savedSecret', value: 'named-secret' }];
        expect(await readValues(started)).toEqual(secret);
        expect(await readValues(started)).toEqual(secret);
        expect(await db.machineSecretGrant.count({ where: { sessionId: started.sessionId } })).toBe(1);

        // Another start of the same key names nothing, and its proof opens no other Session.
        const bare = await begin({});
        expect(await readValues(bare)).toEqual([]);
        expect((await j.readGrants(bare.signed, started.sessionId)).statusCode).toBe(403);
        // What the Home signed can't be changed to name another secret.
        const [head, , tail] = bare.signed.token.split('.');
        const forged = { ...bare.signed, token: [head, started.signed.token.split('.')[1], tail].join('.') };
        expect((await j.readGrants(forged, bare.sessionId)).statusCode).not.toBe(200);
        expect(await db.machineSecretGrant.count({ where: { sessionId: bare.sessionId } })).toBe(0);

        // Taken away between the start and the read: the key, then the computer.
        const late = await begin(naming(named));
        await db.accountApiToken.delete({ where: { id: key.tokenId } });
        expect(await readValues(late)).toEqual([]);
        expect(await inTx(tx => removeMachineAccessGrantInTx(tx, { actorAccountId: j.owner.id, machineId: j.machineId,
            principal: { kind: 'account', accountId: j.guest.id } }))).toMatchObject({ kind: 'removed' });
        expect((await j.readGrants(started.signed, started.sessionId)).statusCode).toBe(accessClass === 'full' ? 401 : 403);
    } finally { await j.app.close(); }
});

it("refuses a start by key at once when a saved secret it names isn't the person's own or has changed", async () => {
    const j = await createGuestJourney('full');
    try {
        const key = await j.createKey();
        const own = await saveSecret(j.guest.id, 'own-secret');
        for (const input of [naming(await saveSecret(j.owner.id, 'owner-secret')), naming(own, 2), naming(randomUUID())]) {
            const refused = await j.start(key.token, input);
            expect(refused.json(), refused.body).toMatchObject({ execution: { ok: false, errorCode: 'invalid_parameters', error: expect.stringContaining('API_KEY') } });
        }
        expect(j.received).toEqual([]);
    } finally { await j.app.close(); }
});

it.each(['full', 'restricted'] as const)('lets a %s shared computer put away a Session whose start failed there, and no other one', async accessClass => {
    const j = await createGuestJourney(accessClass);
    try {
        await j.start((await j.createKey()).token);
        const signed = j.signedStart();
        const sessionId: string = (await j.bear(signed)).json().session.id;
        const other = await db.session.create({ data: { accountId: j.guest.id, tag: randomUUID(), encryptionMode: 'plain', metadata: '{}' } });
        const bearer = await j.machineBearer();
        const archive = (id: string) => j.app.inject({ method: 'POST', url: `/v2/sessions/${id}/archive`, payload: {}, headers: {
            ...currentAccountStoredContentCompatibilityHeaders, ...j.sign(signed, 'GET', bindRestrictedSessionSocketSigningPathV1(id)), authorization: `Bearer ${bearer}` } });
        expect((await archive(other.id)).statusCode).toBe(403);
        const archived = await archive(sessionId);
        expect(archived.statusCode, archived.body).toBe(200);
        expect(await db.session.findMany({ where: { accountId: j.guest.id, archivedAt: null }, select: { id: true } })).toEqual([{ id: other.id }]);
    } finally { await j.app.close(); }
});

it('says at once what an encrypted Account needs instead of a key, before a Session is made', async () => {
    const j = await createGuestJourney('full');
    try {
        const key = await j.createKey();
        await db.account.update({ where: { id: j.guest.id }, data: { encryptionMode: 'e2ee', accountScopedWriteV2At: new Date() } });
        const refused = await j.start(key.token);
        expect(refused.json(), refused.body).toMatchObject({ execution: { ok: false, errorCode: 'requester_account_material_unavailable',
            error: expect.stringContaining('encrypted') } });
        expect(j.received).toEqual([]);
        expect(await db.session.count({ where: { accountId: j.guest.id } })).toBe(0);
    } finally { await j.app.close(); }
});

it.each(['account', 'terminal'] as const)("starts an Agent's Session on a Full computer shared with its person without that person's %s sign-in", async kind => {
    const j = await createGuestJourney('full');
    try {
        const bearer = await auth.createToken(j.guest.id, undefined, kind === 'account'
            ? { kind, authority: 'present_user', signIn: 'new' } : { kind, authority: 'account_automation', signIn: 'new' });
        // The Agent runs on the person's own computer, and Home checks which computers it may reach from there.
        const signIn = await db.accountSignIn.findFirstOrThrow({ where: { accountId: j.guest.id } });
        await db.machine.create({ data: { id: randomUUID(), accountId: j.guest.id, active: true, lastActiveAt: new Date(), signInId: signIn.id,
            installationId: randomUUID(), installationPublicKey: nacl.sign.keyPair().publicKey,
            metadata: encodePlainMachineStoredContent({ host: 'own', platform: 'linux', happyCliVersion: 'test', homeDir: '/home/own', happyHomeDir: '/home/own/.happier' }),
            dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64') } });
        const envelope = { v: 1, requestId: randomUUID(), target: { kind: 'machine', machineId: j.machineId }, input: {
            directory: { kind: 'path', path: '/workspace' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } } };
        const ask = async (extra: Record<string, unknown>) => {
            const answer = await j.app.inject({ method: 'POST', url: `/v1/actions/${actionId}/execution-authorization`,
                headers: { authorization: `Bearer ${bearer}` }, payload: { v: 1, machineId: j.machineId, envelope, ...extra } });
            expect(answer.statusCode, answer.body).toBe(200);
            return ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: answer.json().token, binding: answer.json().binding });
        };
        // The person's own start on a Full computer isn't held to one Session. Their Agent's is.
        expect((await ask({})).binding).not.toHaveProperty('restrictedTarget');
        const signed = await ask({ startsWithoutSignIn: true });
        expect(signed.binding).toMatchObject({ accountId: j.guest.id, custodianAccountId: j.owner.id, restrictedTarget: true });
        expect(matchesInstalledRestrictedSpawnScope(undefined, signed)).toBe(true);
        const born = await j.bear(signed);
        expect(born.statusCode, born.body).toBe(200);
        expect(await db.session.findUniqueOrThrow({ where: { id: born.json().session.id }, select: { accountId: true } })).toEqual({ accountId: j.guest.id });
    } finally { await j.app.close(); }
});

it('moves the guest’s plain Session to a Full computer using its signed placement and no data key', async () => {
    const j = await createGuestJourney('full');
    registerSessionMessageRoutes(j.app);
    try {
        const bearer = await auth.createToken(j.guest.id, undefined, { kind: 'account', authority: 'present_user', signIn: 'new' });
        const homeId = await getOrCreateServerIdentityId();
        const from = { machineId: randomUUID(), installationId: randomUUID() };
        await db.machine.create({ data: { id: from.machineId, installationId: from.installationId, accountId: j.guest.id,
            metadata: encodePlainMachineStoredContent({ host: 'own', platform: 'linux', happyCliVersion: 'test',
                homeDir: '/home/own', happyHomeDir: '/home/own/.happier' }),
            dataEncryptionKey: decodeBase64(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64') } });
        const createSession = (accountId: string, currentStorageState?: 'machine_only') => {
            const id = randomUUID();
            return db.session.create({ data: { id, accountId, tag: randomUUID(), encryptionMode: 'plain', metadata: '{}', seq: 1,
                ...(currentStorageState ? { currentStorageState } : {}),
                runtimeMachineTarget: { homeId, accountId, sessionId: id, ...from } } });
        };
        const session = await createSession(j.guest.id);
        const content = { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'words-before-move' } } };
        await db.sessionMessage.create({ data: { sessionId: session.id, seq: 1, messageRole: 'user', content } });
        const other = await createSession(j.owner.id);
        const direct = await createSession(j.guest.id, 'machine_only');
        const mint = (id: string) => j.app.inject({ method: 'POST', url: `/v1/actions/${actionId}/execution-authorization`,
            headers: { authorization: `Bearer ${bearer}` },
            payload: { v: 1, machineId: j.machineId, startsWithoutSignIn: true, movesSessionId: id,
                envelope: { v: 1, requestId: randomUUID(), target: { kind: 'machine', machineId: j.machineId }, input: {
                    directory: { kind: 'path', path: '/workspace' },
                    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } } } } });
        const response = await mint(session.id);
        expect(response.statusCode, response.body).toBe(200);
        const signed = ExternalActionExecutionAuthorizationV1Schema.parse(response.json());
        expect(signed.binding).toMatchObject({ accountEncryptionMode: 'plain', restrictedTarget: true,
            movesSession: { sessionId: session.id, fromMachineId: from.machineId, fromInstallationId: from.installationId } });
        expect(matchesInstalledRestrictedSpawnScope(undefined, signed)).toBe(true);
        expect((await mint(other.id)).json()).toMatchObject({ code: 'target_unavailable' });
        expect((await mint(direct.id)).json()).toMatchObject({ code: 'target_unavailable' });
        await publishRestrictedSpawnSessionV1({ authorization: signed, installation: signed.installationRecipient!,
            sessionId: session.id, dataKey: undefined, selected: [], randomBytes, checkCurrent: () => {},
            createSessionCipher: () => { throw new Error('A plain Session has no data key'); },
            request: async (method, path, body, headers) => {
                const answer = await j.app.inject({ method, url: path, payload: body, headers: { ...headers, authorization: `Bearer ${bearer}` } });
                return { ok: answer.statusCode < 300, status: answer.statusCode, body: answer.json() };
            } });
        expect(await db.accessKey.findFirst({ where: { sessionId: session.id, machineId: j.machineId },
            select: { machineEnvelope: true } })).toEqual({ machineEnvelope: null });
        const moved = await db.session.findUniqueOrThrow({ where: { id: session.id } });
        expect(moved.runtimeMachineTarget).toMatchObject({ machineId: j.machineId, installationId: signed.binding.installationId });
        const machineBearer = await j.machineBearer();
        const headers = { ...currentAccountStoredContentCompatibilityHeaders, authorization: `Bearer ${machineBearer}`,
            ...j.sign(signed, 'GET', bindRestrictedSessionSocketSigningPathV1(session.id)) };
        const read = (id: string) => j.app.inject({ method: 'GET', url: `/v1/sessions/${id}/messages?scope=main&limit=10`, headers });
        const transcript = await read(session.id);
        expect(transcript.statusCode, transcript.body).toBe(200);
        expect(transcript.json()).toMatchObject({ messages: [{ seq: 1, content }] });
        expect((await read(direct.id)).statusCode).toBe(403);
    } finally { await j.app.close(); }
});

it('ends the work when the person signs out of that computer', async () => {
    const j = await createGuestJourney('full');
    try {
        await j.start((await j.createKey()).token);
        const signed = j.signedStart();
        const sessionId: string = (await j.bear(signed)).json().session.id;
        await db.accountSignIn.deleteMany({ where: { accountId: j.guest.id } });
        expect((await j.installed(signed)('GET', `/v2/sessions/${sessionId}`)).statusCode).toBe(401);
    } finally { await j.app.close(); }
});

it('keeps the key that started the Session as its starter', async () => {
    const j = await createGuestJourney('full');
    try {
        const parent = await j.createKey();
        const create = { directory: 'managed' as const, machineId: j.machineId, agentTargetKey: 'agent:happier.agent.codex/codex', placement: { folderId: null, tagIds: [] } };
        const child = await j.createKey({ actions: { families: [], ids: [actionId] }, targets: { sessions: [], machines: [j.machineId] }, create }, parent.tokenId);
        const input = { directory: { kind: 'managed' }, organizationPlacement: { sectionId: null, tagIds: [] } };
        const answer = await j.start(child.token, input);
        expect(answer.json(), answer.body).toMatchObject({ execution: { ok: true } });
        const born = await j.bear(j.signedStart());
        expect(born.statusCode, born.body).toBe(200);
        expect(await db.session.findUniqueOrThrow({ where: { id: born.json().session.id }, select: { createdByApiTokenId: true } }))
            .toEqual({ createdByApiTokenId: child.tokenId });
        // That is what lets the key's holder ask for a key to this Session, and to no other Session of the same person.
        const other = await db.session.create({ data: { accountId: j.guest.id, tag: randomUUID(), encryptionMode: 'plain', metadata: '{}' } });
        const principal = await auth.verifyPat(parent.token);
        if (!principal.ok) throw new Error('The parent key must verify');
        const limits = { models: [{ agentTargetKey: create.agentTargetKey, providerConnectionId: null, modelId: 'small' }], permissionModes: ['read-only' as const] };
        const keyFor = async (sessionId: string) => auth.createChildApiToken({ principal, tokenId: randomUUID(),
            label: await preparePlainAccountApiTokenLabel(j.guest.id, 'Session key'), expiresAt: new Date(Date.now() + 60_000),
            grant: { ...API_TOKEN_FULL_GRANT_V1, ...limits, actions: { families: [], ids: [SESSION_MESSAGE_SEND_ACTION_ID_V1] },
                targets: { sessions: [sessionId], machines: [] } }, requireCreatedByChildTokenId: child.tokenId });
        const sessionId: string = born.json().session.id;
        const sessionKey = await keyFor(sessionId);
        // A later message by that key is the key's own request again, with the key's limits, and only to this Session.
        // The computer records where a Session runs once it is up; the fixture does that in its place.
        const { installationId } = await db.machine.findUniqueOrThrow({ where: { id: j.machineId }, select: { installationId: true } });
        const homeId = await getOrCreateServerIdentityId();
        for (const id of [sessionId, other.id]) {
            await db.session.update({ where: { id }, data: { runtimeMachineTarget: { homeId, accountId: j.guest.id, sessionId: id,
                machineId: j.machineId, installationId } } });
            if (id === other.id) await db.accessKey.create({ data: { accountId: j.guest.id, sessionId: id, machineId: j.machineId, data: 'plain-fixture' } });
        }
        const send = (target: string) => j.app.inject({ method: 'POST', url: `/v1/actions/${SESSION_MESSAGE_SEND_ACTION_ID_V1}`,
            headers: { authorization: `Bearer ${sessionKey.token}` }, payload: { v: 1, requestId: randomUUID(),
                target: { kind: 'session', sessionId: target }, input: { sessionId: target, localId: randomUUID(), message: 'And then?', requestedAction: { v: 1, kind: 'enqueue' }, reply: 'none' } } });
        const sent = await send(sessionId);
        expect(sent.json(), sent.body).toMatchObject({ execution: { ok: true } });
        expect(j.received.at(-1)?.executionAuthorization?.binding).toMatchObject({ credentialId: sessionKey.tokenId, grant: limits });
        expect((await send(other.id)).body).toContain('credential_scope_denied');
        await expect(keyFor(other.id)).rejects.toMatchObject({ code: 'api_token_child_invalid' });
        // The key's own folder limit is read before anything reaches the computer.
        expect((await j.start(child.token, { ...input, directory: { kind: 'path', path: '/elsewhere' } })).body).toContain('credential_scope_denied');
        expect(j.received).toHaveLength(2);
    } finally { await j.app.close(); }
});

it.each([
    { name: 'a key for another computer', grant: { targets: { sessions: [], machines: [randomUUID()] } }, code: 'credential_scope_denied' },
    { name: 'a key without this Action', grant: { actions: { families: [], ids: [SESSION_MESSAGE_SEND_ACTION_ID_V1] } }, code: 'credential_scope_denied' },
    // The start is no longer the key's own request behind this Home, so a limit read on the computer would be lost.
    { name: 'a key limited to some models', grant: { models: [{ agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'small' }] }, code: 'credential_scope_denied' },
    { name: 'a key limited to some permission modes', grant: { permissionModes: ['read-only'] }, code: 'credential_scope_denied' },
    { name: 'a key that must ask first', grant: { actionPolicy: { [actionId]: { approvalRequiredSurfaces: ['api'] } } }, code: 'approval_required' },
] as const)('refuses $name before anything reaches the shared computer', async ({ grant, code }) => {
    const j = await createGuestJourney('full');
    try {
        const refused = await j.start((await j.createKey(structuredClone(grant) as Partial<ApiTokenGrantV1>)).token);
        expect(refused.body).toContain(code);
        expect(j.received).toEqual([]);
        expect(await db.accountSignIn.count({ where: { accountId: j.guest.id } })).toBe(0);
    } finally { await j.app.close(); }
});

it("refuses a start the person's own Action settings hold for their answer", async () => {
    const j = await createGuestJourney('full');
    try {
        await db.account.update({ where: { id: j.guest.id }, data: { settings: JSON.stringify({ t: 'plain', v: {
            actionsSettingsV1: { v: 1, actions: { [actionId]: { approvalRequiredSurfaces: ['api'] } } } } }) } });
        expect((await j.start((await j.createKey()).token)).json()).toMatchObject({ execution: { ok: false, errorCode: 'approval_required' } });
        expect(j.received).toEqual([]);
    } finally { await j.app.close(); }
});

it.each([
    { name: 'a start without its Agent', input: { agentTarget: undefined }, names: 'agentTarget' },
    // Only the person's own device can open these. The shared computer would have to look in its owner's settings.
    { name: 'a start with a Preset', input: { profileId: 'my-preset' }, names: 'profileId' },
    { name: 'a start with a Role', input: { roleId: 'my-role' }, names: 'roleId' },
    { name: 'a start with a connected account', input: { connectedServices: { v: 2, bindingsByServiceId: {
        'happier.agent.codex/openai': { source: 'connected', selection: 'profile', profileId: 'my-account' } } } }, names: 'connectedServices' },
    { name: "a start with the person's own Provider", input: { modelSelection: { v: 1, updatedAt: 1, ref: {
        agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: 'pc_mine', modelId: 'my-model' } } }, names: 'modelSelection' },
])('refuses $name by its field', async ({ input, names }) => {
    const j = await createGuestJourney('full');
    try {
        const refused = await j.start((await j.createKey()).token, input);
        expect(refused.json(), refused.body).toMatchObject({ execution: { ok: false, errorCode: 'invalid_parameters', error: expect.stringContaining(names) } });
        expect(j.received).toHaveLength(0);
    } finally { await j.app.close(); }
});

it('refuses a start in an Environment on that computer by its field', async () => {
    const j = await createGuestJourney('full');
    try {
        const { installationId } = await db.machine.findUniqueOrThrow({ where: { id: j.machineId }, select: { installationId: true } });
        const refused = await j.start((await j.createKey()).token, { sessionPlacement: { kind: 'in_place', workspace: { v: 2, kind: 'managed',
            serverId: await getOrCreateServerIdentityId(), workspaceId: 'workspace', managedId: 'environment',
            controller: { machineId: j.machineId, installationId }, rootPath: '/workspace' } } });
        expect(refused.json(), refused.body).toMatchObject({ execution: { ok: false, errorCode: 'invalid_parameters', error: expect.stringContaining('sessionPlacement') } });
        expect(j.received).toEqual([]);
    } finally { await j.app.close(); }
});

it('answers a person without access as if the computer did not exist', async () => {
    const j = await createGuestJourney('full', { shared: false });
    try {
        const key = await j.createKey();
        const existing = await j.start(key.token);
        const missingId = randomUUID();
        const missing = await j.start(key.token, {}, missingId);
        expect(existing.json()).toMatchObject({ execution: { ok: false, errorCode: 'target_not_local' } });
        expect({ ...missing.json(), requestId: null }).toEqual({ ...existing.json(), requestId: null });
        expect(j.received).toEqual([]);
    } finally { await j.app.close(); }
});

it("refuses a start the person's own check must allow first", async () => {
    const j = await createGuestJourney('full');
    try {
        const automationId = randomUUID();
        await db.automation.create({ data: { id: automationId, accountId: j.guest.id, name: 'Check a start', enabled: true,
            templateVersion: 1, templateCiphertext: 'workflow', triggers: { create: { id: randomUUID(), kind: 'action', enabled: true,
                actionIdsJson: JSON.stringify([actionId]), phase: 'before', mode: 'wait', onFailure: 'refuse', definitionEnvelope: JSON.stringify({ t: 'plain', v: {
                    kind: 'action', phase: 'before', actionIds: [actionId], mode: 'wait', onFailure: 'refuse' } }) } } } });
        expect((await j.start((await j.createKey()).token)).json()).toMatchObject({ execution: { ok: false,
            failureCause: { nativeErrorReason: 'action_automation_selection_unavailable' } } });
        expect(j.received).toEqual([]);
    } finally { await j.app.close(); }
});

it("starts a person's Session on their own Restricted computer by their own API key", async () => {
    const j = await createGuestJourney('restricted', { starter: 'owner' });
    try {
        const key = await j.createKey();
        expect((await j.start(key.token)).json()).toMatchObject({ execution: { ok: true } });
        const signed = j.signedStart();
        expect(signed.binding).toMatchObject({ accountId: j.owner.id, custodianAccountId: j.owner.id, restrictedTarget: true,
            authentication: { kind: 'terminal' } });
        expect(JSON.stringify(j.received[0])).not.toContain(key.token);
        expect(matchesInstalledRestrictedSpawnScope({ v: 1, homeId: signed.binding.serverIdentityId, machineId: j.machineId,
            installationId: signed.binding.installationId }, signed)).toBe(true);
        const born = await j.bear(signed);
        expect(born.statusCode, born.body).toBe(200);
    } finally { await j.app.close(); }
});

it('refuses a start by API key on a computer that a Run made for itself, before anything reaches it', async () => {
    const j = await createGuestJourney('restricted', { starter: 'owner' });
    try {
        // A Run's own computer is the one whose installation is signed for that Run.
        await db.machine.update({ where: { id: j.machineId }, data: { installationBinding: { v: 2 } } });
        const refused = await j.start((await j.createKey()).token);
        expect(refused.json(), refused.body).toMatchObject({ execution: { ok: false, errorCode: 'target_unavailable',
            details: { reason: 'machine_serves_run_only', requiredFact: 'admitted_run', remedy: 'start_from_run' } } });
        expect(j.received).toEqual([]);
    } finally { await j.app.close(); }
});

it("leaves a start on the person's own computer with their key", async () => {
    const j = await createGuestJourney('full');
    try {
        const ownKey = await auth.createApiToken({ accountId: j.owner.id, tokenId: randomUUID(),
            label: await preparePlainAccountApiTokenLabel(j.owner.id, 'Own key'), grant: API_TOKEN_FULL_GRANT_V1 });
        expect((await j.start(ownKey.token)).json()).toMatchObject({ execution: { ok: true } });
        expect(j.signedStart().binding).toMatchObject({ accountId: j.owner.id, credentialId: ownKey.tokenId });
        expect(j.signedStart().binding).not.toHaveProperty('startedByApiTokenId');
        expect(await db.accountSignIn.count({ where: { accountId: j.owner.id } })).toBe(0);
    } finally { await j.app.close(); }
});

/** A guest who signs in as a person, and a Restricted computer that registered its keys while its plain owner signed nothing. */
async function createUnsignedRestrictedJourney(starter: 'guest' | 'owner' = 'guest') {
    const j = await createGuestJourney('restricted', { starter });
    const { createSessionDataKeyCipher } = await import('../../../../../../cli/src/api/encryption');
    const seed = new Uint8Array(randomBytes(32));
    await db.machine.update({ where: { id: j.machineId }, data: {
        installationXWingPublicKey: Buffer.from((await createXWingDraft11Recipient(seed)).publicKey) } });
    const signIn = (accountId: string) => auth.createToken(accountId, undefined, { kind: 'account', authority: 'present_user', signIn: 'new' });
    const bearer = await signIn(j.guest.id);
    const request = () => ({ requestId: randomUUID(), target: { kind: 'machine' as const, machineId: j.machineId }, input: {
        directory: { kind: 'path', path: '/workspace' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } } });
    const ask = (as = bearer, envelope: Record<string, unknown> = { v: 1, ...request() }) => j.app.inject({ method: 'POST',
        url: `/v1/actions/${actionId}/execution-authorization`, headers: { authorization: `Bearer ${as}` },
        payload: { v: 1, machineId: j.machineId, envelope } });
    const askEncrypted = async (accountId: string, as: string) => {
        const { input, ...bound } = request();
        const { tokenEpoch } = await db.account.findUniqueOrThrow({ where: { id: accountId } });
        return ask(as, sealExternalActionRequestV2({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
            projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, randomBytes,
            material: { type: 'dataKey', machineKey: new Uint8Array(randomBytes(32)) }, input, binding: { serverIdentityId: await getOrCreateServerIdentityId(),
                accountId, authentication: { kind: 'account', tokenEpoch }, actionId, ...bound } }));
    };
    const published: { path: string; status: number }[] = [];
    const publish = (signed: ExternalActionExecutionAuthorizationV1, sessionId: string, dataKey: Uint8Array | undefined,
        selected: Parameters<typeof publishRestrictedSpawnSessionV1>[0]['selected']) => publishRestrictedSpawnSessionV1({
        authorization: signed, installation: signed.installationRecipient!, sessionId, dataKey, selected, randomBytes, checkCurrent: () => {},
        createSessionCipher: createSessionDataKeyCipher,
        request: async (method, path, payload, headers) => {
            const sent = await j.app.inject({ method, url: path, payload: payload as Record<string, unknown>,
                headers: { authorization: `Bearer ${bearer}`, ...headers } });
            published.push({ path, status: sent.statusCode });
            return { status: sent.statusCode, ok: sent.statusCode === 200, body: sent.json() };
        } });
    return { ...j, seed, bearer, signIn, ask, askEncrypted, publish, published };
}

it.each([
    { starter: 'guest', picked: 'a picked secret' }, { starter: 'guest', picked: 'nothing picked' },
    { starter: 'owner', picked: 'a picked secret' }, { starter: 'owner', picked: 'nothing picked' },
] as const)("runs the $starter's Session with $picked on a Restricted computer whose plain owner signed nothing", async ({ starter, picked }) => {
    const j = await createUnsignedRestrictedJourney(starter);
    try {
        const { installationId } = await db.machine.findUniqueOrThrow({ where: { id: j.machineId } });
        const homeId = await getOrCreateServerIdentityId();
        expect(await inTx(tx => createSavedSecretResourceInTx(tx, { accountId: j.guest.id, resourceId: `secret-${j.guest.id}`, displayName: 'Token',
            kind: 'token', encryptionMode: 'plain', storedContent: { t: 'plain', v: { v: 1, name: 'Token', kind: 'token', value: 'guest-secret' } } })))
            .toMatchObject({ ok: true });
        const answer = await j.ask();
        expect(answer.statusCode, answer.body).toBe(200);
        const signed = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, ...answer.json() });
        // The computer takes it as a start that brings no sign-in, whoever it belongs to.
        expect(signed.binding).toMatchObject({ accountId: j.guest.id, custodianAccountId: j.owner.id, restrictedTarget: true });
        const scope = { v: 1 as const, homeId, machineId: j.machineId, installationId: installationId! };
        expect(matchesInstalledRestrictedSpawnScope(scope, signed)).toBe(true);
        const born = await j.bear(signed);
        expect(born.statusCode, born.body).toBe(200);
        const sessionId: string = born.json().session.id;
        // The computer records where a Session runs once it is up; the fixture does that in its place.
        await db.session.update({ where: { id: sessionId }, data: { runtimeMachineTarget: { homeId, accountId: j.guest.id, sessionId, machineId: j.machineId, installationId } } });

        await j.publish(signed, sessionId, undefined, picked === 'nothing picked' ? [] : [
            { credential: { kind: 'savedSecret', resourceId: `secret-${j.guest.id}`, resourceRevision: 1 },
                open: async () => ({ kind: 'savedSecret', value: 'guest-secret' }) }]);

        // This start has a device of the person, and on somebody else's computer it alone binds it: it never meets a row of the Home.
        // A birth on the person's own computer has always bound it, which their device accepts.
        expect(j.published.filter(({ path }) => path.startsWith('/v1/access-keys/'))).toEqual([{ path: `/v1/access-keys/${sessionId}/${j.machineId}`,
            status: starter === 'guest' ? 200 : 409 }]);
        expect(await db.accessKey.count({ where: { sessionId } })).toBe(1);

        const running = await j.installed(signed)('GET', `/v2/sessions/${sessionId}`);
        expect(running.statusCode, running.body).toBe(200);
        const read = await j.readGrants(signed, sessionId);
        expect(read.statusCode, read.body).toBe(200);
        const received = SessionSecretGrantResultV1Schema.parse(read.json());
        if (!received.ok) throw new Error('The computer must read the grants of its Session');
        expect(await Promise.all(received.grants.map(grant => openMachineSessionSecretGrantV1({ sessionCipher: null, grant, sessionId,
            machineId: j.machineId, installationId: installationId!, installationXWingSeed: j.seed, issuer: { homeId, accountId: j.guest.id } }))))
            .toEqual(picked === 'nothing picked' ? [] : [{ kind: 'savedSecret', value: 'guest-secret' }]);

        // Once the owner turned encryption on, this computer has no signature: neither person can create a Session there.
        const owner = await j.signIn(j.owner.id);
        await db.account.update({ where: { id: j.owner.id }, data: { encryptionMode: 'e2ee' } });
        await db.machine.update({ where: { id: j.machineId }, data: { metadata: 'encrypted', dataEncryptionKey: null } });
        if (starter === 'guest') expect((await j.ask()).json()).toMatchObject({ failureCause: { errorCode: 'recipient_encryption_incompatible' } });
        expect((await j.askEncrypted(j.owner.id, owner)).json()).toMatchObject({ code: 'requester_account_material_unavailable' });
    } finally { await j.app.close(); }
});

it('gives an encrypted guest no way to seal a key to a Restricted computer whose plain owner signed nothing', async () => {
    const j = await createUnsignedRestrictedJourney();
    try {
        const signed = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, ...(await j.ask()).json() });
        const sessionId: string = (await j.bear(signed)).json().session.id;
        await db.account.update({ where: { id: j.guest.id }, data: { encryptionMode: 'e2ee' } });
        expect((await j.askEncrypted(j.guest.id, j.bearer)).statusCode).not.toBe(200);
        // The guest's own program decides for itself, whatever the Home would sign.
        const encrypted = { ...signed, binding: { ...signed.binding, accountEncryptionMode: 'e2ee' as const } };
        await expect(j.publish(encrypted, sessionId, new Uint8Array(randomBytes(32)), [])).rejects.toThrow('Session Machine recipient unavailable');
        expect(await db.accessKey.count({ where: { sessionId, machineEnvelope: { not: null } } })).toBe(0);
    } finally { await j.app.close(); }
});
