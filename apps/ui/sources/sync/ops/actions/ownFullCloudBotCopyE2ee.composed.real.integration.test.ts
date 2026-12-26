// App release QA runs this test with vitest.cloud-bot-copy.config.ts on a worker that can prepare and start the real daemon.
import { randomBytes, randomUUID } from 'node:crypto';
import { redactBugReportSensitiveText } from '@happier-dev/protocol/bugs/reports/redaction';
import { expect, it, onTestFinished, vi } from 'vitest';
import tweetnacl from 'tweetnacl';
import { resolveAccountContentSecretKey } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { encodeBase64, decodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { MACHINE_ACCESS_CLASS_HTTP_HEADER_V1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { MachineContentRootUpgradeSlotV1Schema } from '@happier-dev/protocol/machines/identity/contentRootUpgradeV1';
import { projectBotTemplateArtifactHeaderV1, type BotTemplateArtifactV1 } from '@happier-dev/protocol/bots/templates/botTemplateV1';
import { SessionMessageV1Schema } from '@happier-dev/protocol/sessions/messages/sessionMessagesPageV1';
import { readSessionMessageByLocalId } from '@/sync/api/session/readSessionMessageByLocalId';
import { BotTemplateInstantiateResultV1Schema } from '@happier-dev/protocol/bots/templates/botTemplateActionsV1';
// Load the SQLite Home module during collection, before the startup test budget.
import '../../../../../server/sources/testkit/workflowApprovedOperationServer.testkit';
import { startInstalledDaemonFixture } from '../../../../../cli/src/daemon/testkit/installedDaemon.composed.testkit';
import { createSessionSpawnConversationFixture } from './sessionSpawnConversation.testkit';
import { resolveSessionStartupTimeoutMs } from '../../../../../cli/src/daemon/spawn/waitForSessionWebhook';
import { runWithServerRequestAuthorityForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { readSessionSnapshotForAuthority } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { encrypt, decrypt } from '../../../../../cli/src/api/encryption';
import { writeCredentialsLegacy } from '../../../../../cli/src/persistence';
import { createRotatedE2eeAccount } from '../../../../../server/sources/testkit/rotatedAccount';
import { openEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { sealAccountRecipientDataKey } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { readCurrentAccountResourceRecipientsInTx } from '../../../../../server/sources/app/encryption/accountContentKeyAdmission';
import { inTx } from '../../../../../server/sources/storage/inTx';
import { db } from '../../../../../server/sources/storage/db';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { resolveSessionMachineId } from '@/sync/domains/session/external/resolveSessionMachineId';
import { disconnectActiveServerConnection } from '@/sync/runtime/orchestration/connectionManager';
import { captureLazyActionAccountContext } from './actionAccountContext';
import { createDefaultActionExecutor } from './defaultActionExecutor';

// The sole substituted provider is the external Agent. Home, daemon startup,
// signed root ACK, template copy, Pending activation and transcript owners run.
it('copies a Bot to the exact own Full Cloud installation after recovery-key replacement and its daemon ACK and auto-resumes one onboarding Pending', async () => {
    const seed = 41;
    const recoverySecret = new Uint8Array(32).fill(seed);
    const rotatedSecret = new Uint8Array(32).fill(seed + 12);
    const recoveryLocator = tweetnacl.sign.keyPair.fromSeed(recoverySecret).publicKey;
    let rotatedRoot: Uint8Array | undefined;
    const keys = tweetnacl.box.keyPair.fromSecretKey(resolveAccountContentSecretKey({ type: 'legacy', secret: recoverySecret }));
    const conversation = await createSessionSpawnConversationFixture({ ownAccount: true, disconnectNativeReplyEvents: false, fixedDefaultPermission: true });
    const guest = await startInstalledDaemonFixture({
        plugins: [conversation],
        onStartupPhase: phase => console.info('OWN_FULL_CLOUD_COPY startup', phase),
        env: { HAPPIER_FEATURE_BOTS__ENABLED: '1' },
        accountContent: {
            e2ee: {
                contentPublicKey: keys.publicKey,
                encodeMachine: (key, value) => encodeBase64(encrypt(key, 'dataKey', value)),
                decodeMachine: (key, value) => decrypt(key, 'dataKey', decodeBase64(value)),
            },
            initialize: async (home, installation, machineId) => {
                const row = await db.machine.findUniqueOrThrow({ where: { id: machineId } });
                const dataKey = row.dataEncryptionKey && openEncryptedDataKeyEnvelopeV1({
                    envelope: new Uint8Array(row.dataEncryptionKey), recipientSecretKeyOrSeed: keys.secretKey });
                if (!dataKey) throw new Error('Existing Machine data key is unavailable');
                const rotated = await createRotatedE2eeAccount({ seed, existingAccountId: home.accountId });
                rotatedRoot = rotated.rotatedRoot;
                // Recovery-key replacement starts from the completed current-write
                // transition; the key-only fixture does not set that marker.
                await db.account.update({ where: { id: home.accountId }, data: { accountScopedWriteV2At: new Date() } });
                const current = await inTx(async tx => (await readCurrentAccountResourceRecipientsInTx(tx, [home.accountId])).get(home.accountId));
                if (!current) throw new Error('Rotated Account recipient is unavailable');
                const sealed = await sealAccountRecipientDataKey({ purpose: 'machine', dataKey, randomBytes,
                    recipient: { kind: 'other', recipient: current.recipient } });
                await db.machine.update({ where: { id: machineId }, data: {
                    dataEncryptionKey: Buffer.from(sealed.encryptedDataKey, 'base64') } });
                if (!home.installedToken) throw new Error('Missing installed credential');
                await writeCredentialsLegacy({ token: home.installedToken, secret: rotatedSecret, recoveryLocator,
                    legacyContentKey: rotated.retiredContent.secretKey });
                // A retained managed target, not a second Session or a fabricated
                // upgrade receipt. The daemon must produce the ACK after startup.
                await db.managedMachine.create({ data: {
                    homeId: home.homeId, custodianAccountId: home.accountId,
                    controllerMachineId: machineId, controllerInstallationId: installation.installationId,
                    admittedActionRequestId: randomUUID(), admittedInput: {},
                    launch: { provider: { pluginId: conversation.manifest.id, localId: 'vm' },
                        schemaVersion: 1, name: 'Retained Full Cloud guest', choices: {} },
                    resource: { contributionRef: { pluginId: conversation.manifest.id, localId: 'vm' },
                        schemaVersion: 1, value: {} },
                    retention: { kind: 'until-delete' }, creationState: 'active', desired: 'start',
                    observation: { availability: 'present', power: 'running', storage: 'retained', observedAt: Date.now() },
                    wakeOnAcceptedMessage: true, allocation: 'bound', enrolledMachineId: machineId,
                } });
                await db.machine.update({ where: { id: machineId }, data: { accessClass: 'full' } });
            },
        },
    });
    const headers = { authorization: `Bearer ${guest.home.token}`, 'x-happier-account-stored-content-protocol': '4',
        [MACHINE_ACCESS_CLASS_HTTP_HEADER_V1]: '1' };
    const request = async (path: string, init?: RequestInit) => fetch(`${guest.home.baseUrl}${path}`, {
        ...init, headers: { ...headers, ...Object.fromEntries(new Headers(init?.headers)) },
    });
    // Observe Home's accepted persistence. This fixture never creates an ACK.
    const readAck = async () => {
        const row = await db.machine.findUniqueOrThrow({ where: { id: guest.machineId },
            select: { contentRootUpgradeV1: true } });
        return row.contentRootUpgradeV1 ? MachineContentRootUpgradeSlotV1Schema.parse(row.contentRootUpgradeV1) : null;
    };
    await vi.waitFor(async () => expect(await readAck()).toMatchObject({ phase: 'ready' }),
        { timeout: resolveSessionStartupTimeoutMs() });
    const ack = await readAck();
    expect(ack).toMatchObject({ phase: 'ready', request: { request: {
        machineId: guest.machineId, installationId: guest.installation.installationId,
    } }, acknowledgement: { source: 'local-recovery' } });
    console.info('OWN_FULL_CLOUD_COPY daemon signed ACK accepted', JSON.stringify({
        machineId: guest.machineId, installationId: guest.installation.installationId, phase: ack?.phase,
    }));

    const target = await request(`/v1/machines/${guest.machineId}`).then(response => response.json());
    expect(target).toMatchObject({ machine: { id: guest.machineId, accessClass: 'full',
        managedMachineRef: { homeId: guest.home.homeId, managedId: expect.any(String) } } });
    console.info('OWN_FULL_CLOUD_COPY exact own Full Cloud target observed', guest.machineId);

    if (!rotatedRoot) throw new Error('Rotated Account fixture did not initialize');
    const credentials = { token: guest.home.token, rotatedContent: {
        contentRoot: encodeBase64(rotatedRoot), recoveryLocator: encodeBase64(recoveryLocator) } };
    const homes = await serveActionHomes({ homes: [{ key: 'cloud', serverUrl: guest.home.baseUrl,
        accountId: guest.home.accountId, serverIdentityId: guest.home.homeId, accountMode: 'e2ee', credentials,
        currentAccount: true }], route: async incoming => {
            const response = await fetch(incoming.url, { method: incoming.method,
                headers: incoming.headers,
                ...(incoming.body === undefined ? {} : { body: JSON.stringify(incoming.body) }),
                signal: incoming.signal });
            return response;
        } });
    onTestFinished(homes.dispose);
    const serverId = homes.homes.cloud.id;
    const account = await captureLazyActionAccountContext(serverId);
    onTestFinished(account.dispose);
    const artifactId = randomUUID();
    const released = { v: 1, state: 'released', release: { v: 1, version: '1.0.0', changelog: '', releasedAtMs: 1,
        content: { v: 1, identity: { name: 'Cloud helper', description: 'First Cloud conversation' },
            instructions: { markdown: 'Help carefully.' }, memoryRules: [], skills: [],
            needs: { software: [], connectedAccounts: [], mcpServers: [] }, firstTask: conversation.firstInput } } } satisfies BotTemplateArtifactV1;
    const source = await account.homeHubArtifactTransport.create({ artifactId,
        header: projectBotTemplateArtifactHeaderV1(released), body: JSON.stringify(released) });
    console.info('OWN_FULL_CLOUD_COPY released source created');
    const executor = createDefaultActionExecutor();
    const result = await executor.execute('template.instantiate', {
        source: { kind: 'artifact', serverId, artifactId }, expectedVersion: '1.0.0', expectedRevision: source.revision,
        creation: { creationKey: randomUUID(), executionTarget: { serverId, machineId: guest.machineId },
            directory: { kind: 'managed' }, agentTarget: { kind: 'agent', identity: {
                pluginId: conversation.manifest.id, localId: 'agent' } } },
        setup: { software: [], accounts: [], mcpServers: [] },
    }, { surface: 'ui', authority: 'present_user', serverId });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    if (!result.ok) throw new Error('Template copy was refused');
    const birth = BotTemplateInstantiateResultV1Schema.parse(result.result);
    expect(birth).toMatchObject({ type: 'success', initialInput: { status: 'accepted' },
        executionTarget: { serverId, machineId: guest.machineId } });
    if (birth.type !== 'success') throw new Error('Template copy did not create its addressed Session');
    const acceptedInput = birth.initialInput;
    if (acceptedInput.status !== 'accepted') throw new Error('Onboarding Pending was not accepted');
    expect(await db.session.count({ where: { accountId: guest.home.accountId } })).toBe(1);
    expect(homes.httpRequests.filter(request => request.method === 'POST'
        && request.path === `/v2/sessions/${birth.sessionId}/pending/template-onboarding`))
        .toMatchObject([{ body: { request: { targetMachineId: guest.machineId } } }]);
    console.info('OWN_FULL_CLOUD_COPY one onboarding Pending accepted', birth.sessionId);
    const turn = await vi.waitFor(async () => {
        const turns = await db.sessionTurn.findMany({ where: { sessionId: birth.sessionId },
            select: { status: true, transcriptAnchorsJson: true, lastRuntimeIssueJson: true } });
        expect(turns).toHaveLength(1);
        expect(['completed', 'failed', 'canceled']).toContain(turns[0]?.status);
        return turns[0]!;
    }, { timeout: resolveSessionStartupTimeoutMs() });
    console.info('OWN_FULL_CLOUD_COPY first turn terminal', redactBugReportSensitiveText(JSON.stringify(turn)));
    expect(turn, JSON.stringify(turn)).toMatchObject({ status: 'completed', transcriptAnchorsJson: expect.any(String) });
    {
        const effects = await guest.home.readWorkflowSessionEffects();
        expect(effects.messages.some(message => message.sessionId === birth.sessionId && message.messageRole === 'agent')).toBe(true);
        expect(effects.pending.filter(pending => pending.sessionId === birth.sessionId)).toHaveLength(0);
        expect(effects.messages.filter(message => message.sessionId === birth.sessionId && message.messageRole === 'user'))
            .toMatchObject([{ localId: acceptedInput.localId }]);
    }
    account.dispose();
    console.info('OWN_FULL_CLOUD_COPY App disconnect');
    await disconnectActiveServerConnection();
    await homes.restoreActiveConnection();
    console.info('OWN_FULL_CLOUD_COPY App restored');
    const reopenedAccount = await captureLazyActionAccountContext(serverId);
    try {
        const reopened = await runWithServerRequestAuthorityForServerAccountScope({
            scope: reopenedAccount.accountLifetime.scope, activeRequest: reopenedAccount.request,
            ...(reopenedAccount.prepareRequest ? { prepareRequest: reopenedAccount.prepareRequest } : {}),
        }, async authority => {
            const snapshot = await readSessionSnapshotForAuthority({ authority, sessionId: birth.sessionId, requireTurns: true,
                isCurrent: reopenedAccount.accountLifetime.isCurrent });
            const response = await readSessionMessageByLocalId(authority.request, birth.sessionId, `${acceptedInput.localId}:assistant`);
            expect(response.status).toBe(200);
            const reply = SessionMessageV1Schema.parse((await response.json()).message);
            expect(reply).toMatchObject({ messageRole: 'agent', content: { t: 'encrypted' } });
            if (reply.content.t !== 'encrypted') throw new Error('E2EE reply was stored as plaintext');
            const sessionEncryption = authority.context.encryption?.getSessionEncryption(birth.sessionId);
            if (!sessionEncryption) throw new Error('Reopened App has no Session decryption context');
            expect(await sessionEncryption.decryptRaw(reply.content.c)).toMatchObject({ content: { data: {
                message: expect.stringMatching(/^git version \S+/),
            } } });
            expect(snapshot.session.sessionTurns?.turns).toMatchObject([{ transcriptAnchors: {
                finalAssistantMessageSeq: reply.seq,
            } }]);
            return snapshot;
        });
        expect(reopened.session.id).toBe(birth.sessionId);
        const ownerMetadata = readSessionOwnerMetadataView(reopened.session);
        expect(ownerMetadata).not.toBeNull();
        expect(resolveSessionMachineId(ownerMetadata)).toBe(guest.machineId);
        expect(ownerMetadata?.bot).toEqual({ kind: 'bot' });
        expect(ownerMetadata?.createdAsBot).toBe(true);
        expect(reopened.session.sessionTurns?.turns.map(turn => turn.status)).toEqual(['completed']);
    } finally { reopenedAccount.dispose(); }
    expect(await db.session.count({ where: { accountId: guest.home.accountId } })).toBe(1);
    console.info('OWN_FULL_CLOUD_COPY completed', JSON.stringify({ sessionId: birth.sessionId,
        machineId: guest.machineId, installationId: guest.installation.installationId,
        onboardingPendingAccepted: 1, completedTurns: 1 }));
// Cold source imports share this case; daemon and turn waits retain their owner budgets.
}, 0);
