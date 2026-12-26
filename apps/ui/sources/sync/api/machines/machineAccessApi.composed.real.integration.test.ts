import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import nacl from 'tweetnacl';
import { createActionExecutor} from '@happier-dev/protocol/actions/actionExecutor';
import { getActionSpec} from '@happier-dev/protocol/actions/actionSpecs';
import { type ActionExecutorDeps} from '@happier-dev/protocol/actions/executor/types';
import { type ApprovalRequest,
    ApprovalRequestSchema} from '@happier-dev/protocol/approvals/approvalRequestV1';
import { buildApprovalRequestArtifactHeaderV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { createMachineDataEncryptionKeyV1 } from '@happier-dev/protocol/machines/machineStoredContent';
import { ActionsSettingsV1Schema } from '@happier-dev/protocol/actions/actionSettings';
import { allowRealServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { resolveServerProfileForPortableIdentity } from '@/sync/domains/server/serverProfiles';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { createDefaultActionExecutor, isApprovalExecutionOriginCurrentForAccountContext } from '@/sync/ops/actions/defaultActionExecutor';
import { createAccountTokenForTests, createLightSqliteHarness, type LightSqliteHarness } from '../../../../../server/sources/testkit/lightSqliteHarness';
import { createAuthenticatedTestApp } from '../../../../../server/sources/app/api/testkit/sqliteFastify';
import { createEnrolledE2eeFixtureAccount } from '../../../../../server/sources/testkit/accountEncryption';
import { registerAccountEncryptionRoutes } from '../../../../../server/sources/app/api/routes/account/registerAccountEncryptionRoutes';
import { createMachineTerminalTokenForTests } from '../../../../../server/sources/testkit/machineTerminal.testkit';
import { createMachineContentCodec } from '../../../../../cli/src/api/machine/machineStoredContent';
import { makeShareEligibleForTest } from '../../../../../server/sources/testkit/shareEligibility.testkit';
import { db } from '../../../../../server/sources/storage/db';
import { eventRouter } from '../../../../../server/sources/app/events/eventRouter';
import { featuresRoutes } from '../../../../../server/sources/app/api/routes/features/featuresRoutes';
import { registerAuthPingRoute } from '../../../../../server/sources/app/api/routes/auth/registerAuthPingRoute';
import { startSocket } from '../../../../../server/sources/app/api/socket';
import { machinesRoutes } from '../../../../../server/sources/app/api/routes/machines/machinesRoutes';
import { artifactsRoutes } from '../../../../../server/sources/app/api/routes/artifacts/artifactsRoutes';

describe('Machine share approval across device Home profiles (real SQLite)', () => {
    let database: LightSqliteHarness;
    beforeAll(async () => {
        database = await createLightSqliteHarness({ tempDirPrefix: 'happier-r34-machine-approval-', initAuth: true, initEncrypt: true,
            env: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_SOCKET_ADAPTER: 'memory' } });
    }, 180_000);
    afterAll(async () => { if (database) await database.close(); });

    it.each(['creator-profile', 'decider-profile', 'portable-home', 'other-home', 'other-origin'] as const)(
        'replays %s arguments only at the verified Home and continues recipient key preparation', async targetKind => {
        const owner = await createEnrolledE2eeFixtureAccount();
        const recipient = await createEnrolledE2eeFixtureAccount();
        await makeShareEligibleForTest(owner.id, recipient.id);
        const app = createAuthenticatedTestApp({ authentication: 'real' });
        machinesRoutes(app);
        artifactsRoutes(app);
        registerAccountEncryptionRoutes(app);
        featuresRoutes(app);
        registerAuthPingRoute(app);
        const stopSocket = startSocket(app);
        onTestFinished(async () => {
            await stopSocket();
            eventRouter.clearIo();
            await app.close();
        });
        const origin = await app.listen({ host: '127.0.0.1', port: 0 });
        const realSocket = allowRealServerSocketBoundary(origin);
        onTestFinished(() => realSocket.dispose());
        const machineKey = createMachineDataEncryptionKeyV1({ contentRoot: owner.cliEncryption.contentRoot, randomBytes });
        const codec = createMachineContentCodec({ encryptionMode: 'e2ee', ...machineKey });
        const installation = nacl.sign.keyPair();
        const machine = await db.machine.create({ data: {
            id: randomUUID(), accountId: owner.id, active: true,
            installationId: randomUUID(), installationPublicKey: installation.publicKey,
            metadata: codec.encodeStored({ host: 'r34-host', platform: 'linux', happyCliVersion: 'test',
                homeDir: '/home/test', happyHomeDir: '/home/test/.happier' }),
            dataEncryptionKey: new Uint8Array(machineKey.dataEncryptionKey),
        } });
        await createMachineTerminalTokenForTests({ accountId: owner.id, machineId: machine.id });
        const token = await createAccountTokenForTests(owner.id, { kind: 'account', authority: 'present_user', signIn: 'new' });
        // Only network/device credentials are adapted. Requests enter the real strict HTTP
        // routes and disposable SQLite; approval, grant and key lifecycle owners stay real.
        const homes = await serveActionHomes({ homes: [{ key: 'home', serverUrl: origin,
            serverIdentityId: owner.homeId, accountId: owner.id, accountMode: 'e2ee',
            credentials: { token, encryption: {
                publicKey: encodeBase64(owner.cliEncryption.publicKey),
                machineKey: encodeBase64(owner.cliEncryption.machineKey),
                contentRoot: encodeBase64(owner.cliEncryption.contentRoot),
            } } }],
            route: async request => {
                const response = await app.inject({ method: request.method, url: request.url.pathname + request.url.search,
                    headers: Object.fromEntries(request.headers),
                    ...(request.body === undefined ? {} : { payload: request.body }) });
                return new Response(response.body, { status: response.statusCode, headers: { 'Content-Type': 'application/json' } });
            } });
        const home = homes.homes.home!;
        const account = await captureLazyActionAccountContext(home.id);
        const creatorProfile = 'stack_agent-qa-find-search__id_default';
        const originIdentity = targetKind === 'other-origin' ? 'srv_r34_other' : owner.homeId;
        const input = getActionSpec('machines.access.grant.set').inputSchema.parse({
            serverId: targetKind === 'portable-home' ? owner.homeId : targetKind === 'decider-profile' ? home.id
                : targetKind === 'other-home' ? 'srv_r34_other' : creatorProfile,
            machineId: machine.id, principal: { kind: 'account', accountId: recipient.id }, level: 'view' });
        const policy = ActionsSettingsV1Schema.parse({ v: 1 });
        let produced: ApprovalRequest | undefined;
        const producerDeps = {
            readActionsSettings: () => policy,
            approvalsCreate: async ({ request }) => {
                produced = ApprovalRequestSchema.parse(request);
                const artifactId = await account.createArtifact(buildApprovalRequestArtifactHeaderV1(request), JSON.stringify(request));
                return { artifactId };
            },
        } satisfies Pick<ActionExecutorDeps, 'readActionsSettings' | 'approvalsCreate'>;
        const producer = createActionExecutor(producerDeps as unknown as ActionExecutorDeps);
        try {
            const proposed = await producer.execute('machines.access.grant.set', input, { surface: 'cli',
                authority: 'account_automation', serverId: creatorProfile, serverIdentityId: originIdentity,
                runtimeAccountId: owner.id, actionRequestId: `share-${machine.id}`, actionCaller: { kind: 'host' } });
            expect(proposed, proposed.ok ? undefined : proposed.errorCode).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
            if (!proposed.ok || !proposed.result || typeof proposed.result !== 'object' || !('artifactId' in proposed.result)
                || typeof proposed.result.artifactId !== 'string') throw new Error('Approval was not created');
            expect(produced).toMatchObject({ v: 2, actionArgs: input,
                executionOriginV1: { serverId: creatorProfile, serverIdentityId: originIdentity } });
            expect(await db.machineGrant.count({ where: { principalKind: 'account', machineId: machine.id } })).toBe(0);
            const original = ApprovalRequestSchema.parse(produced);
            if (original.v !== 2) throw new Error('Approval origin missing');
            const decidingAccount = await captureLazyActionAccountContext(home.id);
            try {
                const resolution = resolveServerProfileForPortableIdentity(originIdentity);
                const current = isApprovalExecutionOriginCurrentForAccountContext({ origin: original.executionOriginV1,
                    accountServerId: decidingAccount.serverId, accountId: decidingAccount.accountId });
                expect({ current, originalAccount: original.executionOriginV1.accountId, decidingAccount: decidingAccount.accountId,
                    expectedAccount: owner.id, originalHome: original.executionOriginV1.serverIdentityId,
                    decidingHome: decidingAccount.serverId, resolution: resolution.kind,
                    resolvedHome: resolution.kind === 'resolved' ? resolution.profile.serverIdentityId : null,
                    accountCurrent: decidingAccount.accountLifetime.isCurrent() }).toMatchObject({
                    current: targetKind !== 'other-origin', originalAccount: owner.id, decidingAccount: owner.id,
                    accountCurrent: true,
                });
            } finally { decidingAccount.dispose(); }
            const decided = await createDefaultActionExecutor().execute('approval.request.decide',
                { artifactId: proposed.result.artifactId, decision: 'approve' }, { surface: 'ui', serverId: home.id });
            if (targetKind === 'other-home' || targetKind === 'other-origin') {
                if (targetKind === 'other-origin') {
                    expect(decided, JSON.stringify(decided)).toMatchObject({ ok: false, errorCode: 'approval_stale' });
                } else {
                    expect(decided).toMatchObject({ ok: true, result: { status: 'failed', execution: { ok: false,
                        errorCode: 'server_target_mismatch' } } });
                }
                expect(await db.machineGrant.count({ where: { principalKind: 'account', machineId: machine.id } })).toBe(0);
                expect(await db.machineKeyEnvelope.count({ where: { machineId: machine.id } })).toBe(0);
                expect(homes.requests.some(request => request.path.endsWith('/access'))).toBe(false);
                return;
            }
            expect(decided, JSON.stringify(decided)).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
            expect(await db.machineGrant.findUniqueOrThrow({ where: { principalKind: 'account', machineId_accountId: { machineId: machine.id, accountId: recipient.id } } }))
                .toMatchObject({ accessLevel: 'view', createdByAccountId: owner.id });
            const retained = await db.machine.findUniqueOrThrow({ where: { id: machine.id } });
            const delivered = await db.machineKeyEnvelope.findFirstOrThrow({ where: { machineId: machine.id, recipientAccountId: recipient.id } });
            expect(Buffer.from(retained.dataEncryptionKey ?? []).equals(machineKey.dataEncryptionKey)).toBe(true);
            const recipientDataKey = await recipient.openDataKey(delivered.encryptedDataKey, 'machine');
            expect(recipientDataKey !== null && Buffer.from(recipientDataKey).equals(machineKey.encryptionKey)).toBe(true);
            const stored = await account.fetchArtifact(proposed.result.artifactId);
            if (typeof stored?.body !== 'string') throw new Error('Approval body is unavailable');
            expect(ApprovalRequestSchema.parse(JSON.parse(stored.body))).toMatchObject({
                status: 'executed', actionArgs: input, executionOriginV1: { serverId: creatorProfile } });
        } finally { account.dispose(); await homes.dispose(); }
    });
});
