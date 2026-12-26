import { randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import nacl from 'tweetnacl';
import { openEncryptedDataKeyEnvelopeV1, sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, decodePlainArtifactStoredContent, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { decryptWithDataKey, encryptWithDataKey } from '../../../cli/src/api/encryption';

import { createQualifiedConnectedAccountGroupDigest, createQualifiedConnectedAccountIdentityDigest } from '../../sources/app/api/routes/connect/qualifiedConnectedAccounts/identity';
import { createDbMaintenanceClient, type PrismaClientType } from '../../sources/storage/prisma';
import { runPostgresMigrationDeploy } from '../migrate.full.deploy';
import { runMysqlMigrationDeployMain } from '../migrate.mysql.deploy';
import { runSqliteMigrationDeploy } from '../migrate.sqlite.deploy';
import { applySqliteMigrations } from '../prismaMigrations';
import { runPrismaMigrateCli } from '../prismaMigrateCli';
import { assertRetiredDeploymentContentUpgrade } from './deploymentStorage.testkit';
import released from '../migrationsConsistency.released.json';

type Provider = keyof typeof released.providers;
const serverRoot = join(import.meta.dirname, '../..');

function providerRoot(provider: Provider): string {
    return join(serverRoot, 'prisma', ...(provider === 'postgres' ? [] : [provider]));
}

async function listMigrations(provider: Provider): Promise<string[]> {
    return (await readdir(join(providerRoot(provider), 'migrations'), { withFileTypes: true }))
        .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
}

async function copyMigration(provider: Provider, stage: string, name: string): Promise<void> {
    await mkdir(join(stage, 'migrations', name));
    await copyFile(join(providerRoot(provider), 'migrations', name, 'migration.sql'), join(stage, 'migrations', name, 'migration.sql'));
}

async function stageMigrations(provider: Provider, stage: string, names: readonly string[]): Promise<void> {
    const source = providerRoot(provider);
    const migrations = join(stage, 'migrations');
    await mkdir(migrations);
    await copyFile(join(source, 'schema.prisma'), join(stage, 'schema.prisma'));
    await copyFile(join(source, 'migrations', 'migration_lock.toml'), join(migrations, 'migration_lock.toml'));
    for (const name of names) await copyMigration(provider, stage, name);
}

async function proveUpgrade(provider: Provider, client: PrismaClientType, deploy: () => Promise<unknown>): Promise<void> {
    const quote = (name: string) => provider === 'mysql' ? '`' + name + '`' : '"' + name + '"';
    const account = quote('Account');
    const session = quote('Session');
    const columns = (...names: string[]) => names.map(quote).join(', ');
    await client.$executeRawUnsafe(`INSERT INTO ${account} (${columns('id', 'publicKey', 'username', 'firstName', 'lastName', 'updatedAt')})
        VALUES ('released-owner', 'released-public-key', 'release_owner', '  Ada ', ' Lovelace  ', CURRENT_TIMESTAMP),
        ('released-empty', 'released-empty-key', NULL, NULL, NULL, CURRENT_TIMESTAMP),
        ('released-underscore', 'released-underscore-key', 'Old_Name', NULL, NULL, CURRENT_TIMESTAMP),
        ('released-hyphen', 'released-hyphen-key', 'old-name', NULL, NULL, CURRENT_TIMESTAMP),
        ('released-reserved', 'released-reserved-key', 'admin', NULL, NULL, CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${session} (${columns('id', 'accountId', 'tag', 'metadata', 'updatedAt')})
        VALUES ('released-session', 'released-owner', 'released-tag', 'released-metadata', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('SessionSystemRecord')}
        (${columns('id', 'accountId', 'sessionId', 'namespace', 'kind', 'localId', 'content', 'updatedAt')})
        VALUES ('released-record', 'released-owner', 'released-session', 'fixture', 'note', 'one', '{"text":"retained record"}', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('SupporterRecord')}
        (${columns('id', 'accountId', 'code', 'publicNameSource', 'discordUserId', 'updatedAt')})
        VALUES ('released-supporter', 'released-owner', 'supporter-code', 'custom', '123456789', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('ContributorRecord')}
        (${columns('number', 'code', 'githubLogin', 'updatedAt')})
        VALUES (7, 'detached-contributor-code', 'original-contributor', CURRENT_TIMESTAMP)`);
    // 0.2.24 kept merged-pull-request grants in SupporterRecord: contributor-only ones, and one beside a purchase.
    await client.$executeRawUnsafe(`INSERT INTO ${quote('SupporterRecord')}
        (${columns('id', 'accountId', 'code', 'number', 'kind', 'contributor', 'grantedAt', 'updatedAt')})
        VALUES ('legacy-attached', 'released-hyphen', 'legacy-attached-code', 40, 'contributor', TRUE, '2026-11-29 12:00:00', CURRENT_TIMESTAMP),
        ('legacy-detached', NULL, 'legacy-detached-code', 41, 'contributor', TRUE, '2026-11-29 13:00:00', CURRENT_TIMESTAMP),
        ('legacy-paid', NULL, 'legacy-paid-code', 42, 'supporter_once', TRUE, '2026-11-29 14:00:00', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('ContributorRecord')}
        (${columns('number', 'accountId', 'updatedAt')}) VALUES (8, 'released-hyphen', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('AccountPushToken')}
        (${columns('id', 'accountId', 'token', 'androidActionPresentationV1', 'updatedAt')})
        VALUES ('released-push-token', 'released-owner', 'test-push-token', TRUE, CURRENT_TIMESTAMP)`);
    const token = provider === 'postgres' ? "decode('01', 'hex')" : "X'01'";
    await client.$executeRawUnsafe(`INSERT INTO ${quote('ServiceAccountToken')}
        (${columns('id', 'accountId', 'vendor', 'profileId', 'token', 'metadata', 'updatedAt')})
        VALUES ('released-credential', 'released-owner', 'openai-codex', 'work', ${token}, '{"v":2,"kind":"oauth"}', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('ConnectedServiceAuthGroup')}
        (${columns('id', 'accountId', 'vendor', 'groupId', 'policyJson', 'activeProfileId', 'updatedAt')})
        VALUES ('released-group', 'released-owner', 'openai-codex', 'primary', '{}', 'work', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('ConnectedServiceAuthGroupMember')}
        (${columns('id', 'groupDbId', 'accountId', 'vendor', 'groupId', 'profileId', 'updatedAt')})
        VALUES ('released-member', 'released-group', 'released-owner', 'openai-codex', 'primary', 'work', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('ServiceAccountToken')}
        (${columns('id', 'accountId', 'vendor', 'profileId', 'token', 'metadata', 'updatedAt')})
        VALUES ('released-antigravity', 'released-owner', 'antigravity', 'work', ${token}, '{"v":2,"kind":"oauth"}', CURRENT_TIMESTAMP),
        ('released-openai', 'released-owner', 'openai', 'work', ${token}, '{"v":2,"kind":"oauth"}', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('ConnectedServiceAuthGroup')}
        (${columns('id', 'accountId', 'vendor', 'groupId', 'policyJson', 'activeProfileId', 'updatedAt')})
        VALUES ('released-cleared-group', 'released-owner', 'openai', 'primary', '{}', 'removed', CURRENT_TIMESTAMP)`);
    // Sign-in state, plan and computer of a Home that has been in use.
    await client.$executeRawUnsafe(`UPDATE ${account} SET ${quote('signInEpoch')} = 3, ${quote('plan')} = 'pro', ${quote('planSource')} = 'manual',
        ${quote('planEndsAt')} = '2030-01-01 00:00:00' WHERE ${quote('id')} = 'released-owner'`);
    await client.$executeRawUnsafe(`UPDATE ${account} SET ${quote('plan')} = 'pro', ${quote('planSource')} = 'polar' WHERE ${quote('id')} = 'released-hyphen'`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('Machine')} (${columns('id', 'accountId', 'metadata', 'updatedAt')})
        VALUES ('released-machine', 'released-owner', '{}', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('TerminalAuthRequest')} (${columns('id', 'publicKey', 'response', 'responseAccountId', 'updatedAt')})
        VALUES ('released-open', 'terminal-open', NULL, NULL, CURRENT_TIMESTAMP),
        ('released-answered', 'terminal-answered', 'answer', 'released-owner', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('AccountAuthRequest')} (${columns('id', 'publicKey', 'response', 'responseAccountId', 'updatedAt')})
        VALUES ('released-answered', 'account-answered', 'answer', 'released-owner', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('AuthPairingSession')} (${columns('id', 'accountId', 'secretHash', 'expiresAt', 'updatedAt')})
        VALUES ('released-pairing', 'released-owner', 'hash', '2030-01-01 00:00:00', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${session} (${columns('id', 'accountId', 'tag', 'metadata', 'cloudCopyLeftAt', 'updatedAt')})
        VALUES ('released-linked', 'released-owner', 'direct:v1:linked', '{}', NULL, CURRENT_TIMESTAMP),
        ('released-left', 'released-owner', 'left', '{}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`);
    // Conversations linked in 0.2: only opened, copy removed later, taken over and read, taken over and partly read.
    await client.$executeRawUnsafe(`INSERT INTO ${session} (${columns('id', 'accountId', 'tag', 'metadata', 'seq', 'lastViewedSessionSeq', 'unreadSince', 'cloudCopyLeftAt', 'updatedAt')})
        VALUES ('released-linked-left', 'released-owner', 'direct:v1:linked-left', '{}', 4, 4, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
        ('released-linked-read', 'released-owner', 'direct:v1:linked-read', '{}', 2, 2, NULL, NULL, CURRENT_TIMESTAMP),
        ('released-linked-unread', 'released-owner', 'direct:v1:linked-unread', '{}', 2, 1, '2026-08-27 10:00:00', NULL, CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('SessionMessage')} (${columns('id', 'sessionId', 'seq', 'content', 'updatedAt')})
        VALUES ('released-read-1', 'released-linked-read', 1, '{}', CURRENT_TIMESTAMP), ('released-read-2', 'released-linked-read', 2, '{}', CURRENT_TIMESTAMP),
        ('released-unread-1', 'released-linked-unread', 1, '{}', CURRENT_TIMESTAMP), ('released-unread-2', 'released-linked-unread', 2, '{}', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('SessionPendingMessage')} (${columns('id', 'sessionId', 'localId', 'content', 'requestedAction', 'position', 'updatedAt')})
        VALUES ('released-waiting-linked', 'released-linked', 'waiting', '{}', '{}', 1, CURRENT_TIMESTAMP),
        ('released-waiting-read', 'released-linked-read', 'waiting', '{}', '{}', 1, CURRENT_TIMESTAMP)`);
    const key = (hex: string) => provider === 'postgres' ? `decode('${hex}', 'hex')` : `X'${hex}'`;
    await client.$executeRawUnsafe(`UPDATE ${session} SET ${quote('dataEncryptionKey')} = ${key('0a')} WHERE ${quote('id')} = 'released-session'`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('SessionShare')}
        (${columns('id', 'sessionId', 'sharedByUserId', 'sharedWithUserId', 'encryptedDataKey', 'updatedAt')})
        VALUES ('released-share-back', 'released-session', 'released-hyphen', 'released-owner', ${key('0b')}, CURRENT_TIMESTAMP),
        ('released-share', 'released-session', 'released-owner', 'released-hyphen', ${key('0c')}, CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('Automation')}
        (${columns('id', 'accountId', 'name', 'scheduleKind', 'everyMs', 'targetType', 'templateCiphertext', 'nextRunAt', 'updatedAt')})
        VALUES ('released-automation', 'released-owner', 'Nightly', 'interval', 3600000, 'new_session', '{}', '2026-08-27 10:00:00', CURRENT_TIMESTAMP)`);
    await client.$executeRawUnsafe(`INSERT INTO ${quote('AutomationRun')}
        (${columns('id', 'automationId', 'accountId', 'state', 'scheduledAt', 'dueAt', 'startedAt', 'updatedAt')})
        VALUES ('released-begun', 'released-automation', 'released-owner', 'running', '2026-08-27 09:00:00', '2026-08-27 10:00:00', '2026-08-27 10:00:00', CURRENT_TIMESTAMP),
        ('released-waiting', 'released-automation', 'released-owner', 'claimed', '2026-08-27 09:00:00', '2026-08-27 11:00:00', NULL, CURRENT_TIMESTAMP)`);
    const readLedger = () => client.$queryRawUnsafe<{ migration_name: string; checksum: string }[]>(
        'SELECT migration_name, checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name',
    );
    const originalLedger = await readLedger();
    expect(Object.fromEntries(originalLedger.map(row => [row.migration_name, row.checksum]))).toEqual(released.providers[provider]);

    await deploy();

    const upgradedLedger = await readLedger();
    expect(upgradedLedger.map(row => row.migration_name)).toEqual(await listMigrations(provider));
    expect(upgradedLedger.filter(row => Object.hasOwn(released.providers[provider], row.migration_name))).toEqual(originalLedger);
    expect(await client.account.findUniqueOrThrow({ where: { id: 'released-owner' }, select: {
        publicKey: true, pluginCollectionRows: true, legacySignInsRevoked: true, username: true, firstName: true, lastName: true, name: true,
    } })).toEqual({ publicKey: 'released-public-key', pluginCollectionRows: 0n, legacySignInsRevoked: false,
        username: 'release_owner', firstName: '  Ada ', lastName: ' Lovelace  ', name: 'Ada Lovelace' });
    expect(await client.session.findUniqueOrThrow({ where: { id: 'released-session' }, select: {
        accountId: true, metadata: true,
    } })).toEqual({ accountId: 'released-owner', metadata: 'released-metadata' });
    expect(await client.sessionSystemRecord.findUniqueOrThrow({ where: { id: 'released-record' }, select: {
        sessionId: true, ownerKind: true, version: true, content: true,
    } })).toEqual({ sessionId: 'released-session', ownerKind: 'host', version: 1, content: { text: 'retained record' } });
    expect(await client.$queryRawUnsafe(`SELECT ${columns('accountId', 'publicNameSource', 'discordUserId')}
        FROM ${quote('SupporterRecord')} WHERE ${quote('id')} = 'released-supporter'`))
        .toEqual([{ accountId: 'released-owner', publicNameSource: 'custom', discordUserId: '123456789' }]);
    expect(await client.$queryRawUnsafe(`SELECT ${columns('accountId', 'code', 'githubLogin')}
        FROM ${quote('ContributorRecord')} WHERE ${quote('number')} = 7`))
        .toEqual([{ accountId: null, code: 'detached-contributor-code', githubLogin: 'original-contributor' }]);
    // Contributor-only grants are no paid support; each keeps its code and has one Contributor number.
    expect(await client.supporterRecord.findMany({ where: { code: { startsWith: 'legacy-' } }, orderBy: { code: 'asc' },
        select: { code: true, number: true, kind: true } })).toEqual([
        { code: 'legacy-attached-code', number: null, kind: null },
        { code: 'legacy-detached-code', number: null, kind: null },
        { code: 'legacy-paid-code', number: 42, kind: 'supporter_once' },
    ]);
    expect((await client.contributorRecord.findMany({ orderBy: { number: 'asc' }, select: { accountId: true, code: true } }))).toEqual([
        { accountId: null, code: 'detached-contributor-code' }, { accountId: 'released-hyphen', code: null },
        { accountId: null, code: 'legacy-detached-code' }, { accountId: null, code: 'legacy-paid-code' },
    ]);
    expect(await client.$queryRawUnsafe(`SELECT ${columns('accountId', 'token')}
        FROM ${quote('AccountPushToken')} WHERE ${quote('id')} = 'released-push-token' AND ${quote('androidActionPresentationV1')} = TRUE`))
        .toEqual([{ accountId: 'released-owner', token: 'test-push-token' }]);
    const codex = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
    const credentialIdentity = createQualifiedConnectedAccountIdentityDigest({ service: codex, accountId: 'work' });
    const credential = await client.serviceAccountToken.findUniqueOrThrow({ where: { id: 'released-credential' } });
    expect(credential).toMatchObject({ servicePluginId: codex.pluginId, serviceLocalId: codex.localId, connectedAccountId: 'work',
        qualifiedIdentityDigest: credentialIdentity, authenticationModeId: 'oauth' });
    expect(Buffer.from(credential.token).toString('hex')).toBe('01');
    expect(await client.connectedServiceAuthGroupMember.findUniqueOrThrow({ where: { id: 'released-member' } })).toMatchObject({
        groupDbId: 'released-group', credentialId: 'released-credential', qualifiedIdentityDigest: credentialIdentity,
        qualifiedGroupDigest: createQualifiedConnectedAccountGroupDigest({ service: codex, groupId: 'primary' }),
    });
    expect(await client.serviceAccountToken.findMany({ where: { id: { in: ['released-antigravity', 'released-openai'] } }, orderBy: { id: 'asc' },
        select: { servicePluginId: true, authenticationModeId: true } })).toEqual([
        { servicePluginId: 'happier.agent.antigravity', authenticationModeId: 'oauth-personal' },
        { servicePluginId: 'happier.voice.openai', authenticationModeId: 'legacy-oauth-unsupported' },
    ]);
    expect((await client.connectedServiceAuthGroup.findUniqueOrThrow({ where: { id: 'released-cleared-group' } })).activeConnectedAccountId).toBeNull();
    // The sign-in state after the upgrade.
    expect((await client.account.findMany({ orderBy: { id: 'asc' }, select: { tokenEpoch: true } })).map(row => row.tokenEpoch)).toEqual([0, 0, 3, 0, 0]);
    expect(await client.terminalAuthRequest.count()).toBe(0);
    expect(await client.accountAuthRequest.count()).toBe(0);
    expect(await client.authPairingSession.count()).toBe(0);
    expect(await client.machine.findUniqueOrThrow({ where: { id: 'released-machine' }, select: { installationKeyIsPredecessor: true } }))
        .toEqual({ installationKeyIsPredecessor: true });
    expect(await client.planGrant.findMany({ select: { id: true, accountId: true, planId: true, source: true, endsAt: true } })).toEqual([
        { id: 'legacy:released-owner', accountId: 'released-owner', planId: 'pro', source: 'legacy', endsAt: new Date('2030-01-01T00:00:00.000Z') },
    ]);
    const unpublished = { acceptedThroughServerSeq: null, materializationPublicationId: null, materializedThroughSourceAt: null, publishedThroughServerSeq: null };
    const viewed = (lastViewedSessionSeq: number, unreadSince: string | null = null) =>
        [{ accountId: 'released-owner', lastViewedSessionSeq, unreadSince: unreadSince ? new Date(unreadSince) : null }];
    expect(await client.session.findMany({ orderBy: { id: 'asc' }, select: { id: true, currentStorageState: true, seq: true,
        acceptedThroughServerSeq: true, materializationPublicationId: true, materializedThroughSourceAt: true, publishedThroughServerSeq: true,
        accountReadStates: { select: { accountId: true, lastViewedSessionSeq: true, unreadSince: true } },
        _count: { select: { messages: true, pendingMessages: true } },
    } })).toEqual([
        { id: 'released-left', currentStorageState: 'machine_only', seq: 0, ...unpublished, accountReadStates: viewed(0), _count: { messages: 0, pendingMessages: 0 } },
        { id: 'released-linked', currentStorageState: 'machine_only', seq: 0, ...unpublished, accountReadStates: viewed(0), _count: { messages: 0, pendingMessages: 1 } },
        { id: 'released-linked-left', currentStorageState: 'machine_only', seq: 4, ...unpublished, accountReadStates: viewed(0), _count: { messages: 0, pendingMessages: 0 } },
        { id: 'released-linked-read', currentStorageState: 'hosted', seq: 2, ...unpublished, accountReadStates: viewed(2), _count: { messages: 2, pendingMessages: 1 } },
        { id: 'released-linked-unread', currentStorageState: 'hosted', seq: 2, ...unpublished, accountReadStates: viewed(1, '2026-08-27T10:00:00.000Z'), _count: { messages: 2, pendingMessages: 0 } },
        { id: 'released-session', currentStorageState: 'hosted', seq: 0, ...unpublished, accountReadStates: viewed(0), _count: { messages: 0, pendingMessages: 0 } },
    ]);
    expect((await client.sessionDataKeyEnvelope.findMany({ orderBy: { recipientAccountId: 'asc' } }))
        .map(row => [row.recipientAccountId, Buffer.from(row.encryptedDataKey).toString('hex')])).toEqual([['released-hyphen', '0c'], ['released-owner', '0a']]);
    expect(await client.automationRun.findMany({ orderBy: { id: 'asc' }, select: { id: true, state: true, errorMessage: true } })).toEqual([
        { id: 'released-begun', state: 'failed', errorMessage: 'Interrupted by the update to 0.3' },
        { id: 'released-waiting', state: 'claimed', errorMessage: null },
    ]);
    await deploy();
    expect(await readLedger()).toEqual(upgradedLedger);

    expect(await client.account.findMany({
        orderBy: { id: 'asc' }, select: { id: true, username: true, usernameAutoFillEnabled: true },
    })).toEqual([
        { id: 'released-empty', username: null, usernameAutoFillEnabled: true },
        { id: 'released-hyphen', username: 'old-name', usernameAutoFillEnabled: false },
        { id: 'released-owner', username: 'release_owner', usernameAutoFillEnabled: false },
        { id: 'released-reserved', username: 'admin', usernameAutoFillEnabled: false },
        { id: 'released-underscore', username: 'Old_Name', usernameAutoFillEnabled: false },
    ]);
    const newAccount = await client.account.create({ data: { publicKey: 'fresh-key' } });
    expect(newAccount.usernameAutoFillEnabled).toBe(true);

}

function deploySqlite(stage: string, databaseUrl: string) {
    return runSqliteMigrationDeploy({
        serverRoot,
        env: {
            DATABASE_URL: databaseUrl,
            HAPPY_SERVER_LIGHT_DATA_DIR: stage,
            HAPPIER_SQLITE_MIGRATIONS_DIR: join(providerRoot('sqlite'), 'migrations'),
        },
        runSchemaSync: async () => {},
    });
}

it('retains the original personal Artifact IDs, versions and content in both Account modes', async () => {
    const stage = await mkdtemp(join(tmpdir(), 'happier-released-artifacts-sqlite-'));
    const databasePath = join(stage, 'home.sqlite');
    const databaseUrl = 'file:' + databasePath;
    const client = await createDbMaintenanceClient('sqlite', databaseUrl);
    try {
        await stageMigrations('sqlite', stage, Object.keys(released.providers.sqlite));
        await applySqliteMigrations({ databasePath, migrationsDir: join(stage, 'migrations') });
        const keyPair = nacl.box.keyPair();
        const dataKey = randomBytes(32);
        const header = { v: 1, kind: 'artifact.legacy', title: 'Release notes' };
        const body = { body: 'Retained personal notes' };
        const e2eeEnvelope = sealEncryptedDataKeyEnvelopeV1({ suite: 'legacy', purpose: 'artifact',
            dataKey, recipientPublicKey: keyPair.publicKey, randomBytes });
        const fixtures = [
            { mode: 'e2ee', header: encryptWithDataKey(header, dataKey), body: encryptWithDataKey(body, dataKey), dataEncryptionKey: e2eeEnvelope },
            { mode: 'plain', header: Buffer.from(encodePlainArtifactStoredContent(header), 'base64'),
                body: Buffer.from(encodePlainArtifactStoredContent(body), 'base64'),
                dataEncryptionKey: Buffer.from(ARTIFACT_PLAIN_DATA_KEY_MARKER, 'base64') },
        ] as const;
        const retained = [];
        for (const fixture of fixtures) {
            const id = randomUUID();
            const accountId = `released-${fixture.mode}-owner`;
            const headerVersion = 2;
            const bodyVersion = 4;
            const seq = 6;
            await client.$executeRaw`INSERT INTO "Account" ("id", "encryptionMode", "updatedAt")
                VALUES (${accountId}, ${fixture.mode}, CURRENT_TIMESTAMP)`;
            await client.$executeRaw`INSERT INTO "Artifact"
                ("id", "accountId", "header", "body", "dataEncryptionKey", "headerVersion", "bodyVersion", "seq", "updatedAt")
                VALUES (${id}, ${accountId}, ${fixture.header}, ${fixture.body}, ${fixture.dataEncryptionKey},
                    ${headerVersion}, ${bodyVersion}, ${seq}, CURRENT_TIMESTAMP)`;
            retained.push({ id, accountId, headerVersion, bodyVersion, seq, fixture });
        }

        await deploySqlite(stage, databaseUrl);

        for (const { id, accountId, headerVersion, bodyVersion, seq, fixture } of retained) {
            const artifact = await client.artifact.findUniqueOrThrow({ where: { id }, select: {
                id: true, accountId: true, header: true, body: true, dataEncryptionKey: true,
                headerVersion: true, bodyVersion: true, seq: true, writtenByOthers: true, account: { select: { encryptionMode: true } },
            } });
            expect(artifact).toMatchObject({ id, accountId, headerVersion, bodyVersion, seq,
                writtenByOthers: false, account: { encryptionMode: fixture.mode } });
            expect(Buffer.from(artifact.header)).toEqual(Buffer.from(fixture.header));
            expect(Buffer.from(artifact.body)).toEqual(Buffer.from(fixture.body));
            expect(Buffer.from(artifact.dataEncryptionKey)).toEqual(Buffer.from(fixture.dataEncryptionKey));
            if (fixture.mode === 'plain') {
                expect(decodePlainArtifactStoredContent(artifact.header)).toEqual(header);
                expect(decodePlainArtifactStoredContent(artifact.body)).toEqual(body);
            } else {
                const opened = openEncryptedDataKeyEnvelopeV1({ envelope: artifact.dataEncryptionKey,
                    recipientSecretKeyOrSeed: keyPair.secretKey });
                if (!opened) throw new Error('The released Artifact data key did not open');
                expect(decryptWithDataKey(artifact.header, opened)).toEqual(header);
                expect(decryptWithDataKey(artifact.body, opened)).toEqual(body);
            }
        }
    } finally {
        await client.$disconnect();
        await rm(stage, { recursive: true, force: true });
    }
}, 120_000);

it('upgrades a populated released Home through SQLite deploy and preserves its data', async () => {
    const stage = await mkdtemp(join(tmpdir(), 'happier-released-home-sqlite-'));
    const databasePath = join(stage, 'home.sqlite');
    const databaseUrl = 'file:' + databasePath;
    const client = await createDbMaintenanceClient('sqlite', databaseUrl);
    try {
        await stageMigrations('sqlite', stage, Object.keys(released.providers.sqlite));
        await applySqliteMigrations({ databasePath, migrationsDir: join(stage, 'migrations') });
        await proveUpgrade('sqlite', client, () => deploySqlite(stage, databaseUrl));
        expect(await client.$queryRawUnsafe('PRAGMA foreign_key_check')).toEqual([]);
    } finally {
        await client.$disconnect();
        await rm(stage, { recursive: true, force: true });
    }
}, 120_000);

/** A released database on the native server, before its upgrade. */
async function withReleasedDatabase(
    provider: 'postgres' | 'mysql',
    databaseUrl: string,
    run: (client: PrismaClientType, env: NodeJS.ProcessEnv, stage: string) => Promise<void>,
    beforeNames: readonly string[] = Object.keys(released.providers[provider]),
): Promise<void> {
    const stage = await mkdtemp(join(tmpdir(), 'happier-released-home-' + provider + '-'));
    const name = 'released_home_' + randomUUID().replaceAll('-', '');
    const fixtureUrl = new URL(databaseUrl);
    // The sequential fixture can have several maintenance pools open against the same MySQL server.
    if (provider === 'mysql') fixtureUrl.searchParams.set('connection_limit', '1');
    // Prisma gives up after five seconds; a busy test machine can need longer to accept a connection.
    else for (const limit of ['connect_timeout', 'pool_timeout']) fixtureUrl.searchParams.set(limit, '60');
    const admin = await createDbMaintenanceClient(provider, fixtureUrl.toString());
    const scoped = new URL(fixtureUrl);
    if (provider === 'postgres') scoped.searchParams.set('schema', name);
    else scoped.pathname = '/' + name;
    const client = await createDbMaintenanceClient(provider, scoped.toString());
    const env = { ...process.env, DATABASE_URL: scoped.toString(), DIRECT_URL: '', HAPPIER_DB_PROVIDER: provider };
    let created = false;
    try {
        await admin.$executeRawUnsafe(provider === 'postgres' ? `CREATE SCHEMA "${name}"`
            : `CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        created = true;
        await stageMigrations(provider, stage, beforeNames);
        await runPrismaMigrateCli({ serverRoot, schemaPath: join(stage, 'schema.prisma'), args: ['deploy'], env, quiet: true });
        await run(client, env, stage);
    } finally {
        await client.$disconnect();
        if (created) await admin.$executeRawUnsafe(provider === 'postgres' ? `DROP SCHEMA "${name}" CASCADE`
            : `DROP DATABASE \`${name}\``);
        await admin.$disconnect();
        await rm(stage, { recursive: true, force: true });
    }
}

for (const provider of ['postgres', 'mysql'] as const) {
    const databaseUrl = process.env[provider === 'postgres' ? 'HAPPIER_TEST_POSTGRES_DATABASE_URL' : 'HAPPIER_TEST_MYSQL_DATABASE_URL'];
    (databaseUrl ? it : it.skip)(`upgrades a populated released Home through native ${provider} deploy and preserves its data`, () =>
        withReleasedDatabase(provider, databaseUrl!, (client, env) => proveUpgrade(provider, client, async () => {
            if (provider === 'postgres') return runPostgresMigrationDeploy(env);
            vi.stubEnv('DATABASE_URL', env.DATABASE_URL);
            try {
                await runMysqlMigrationDeployMain();
            } finally {
                vi.unstubAllEnvs();
            }
        })), provider === 'mysql' ? 300_000 : 120_000);
}

const retiredContentStep = '20261226150300_deployment_retired_content';

for (const provider of ['sqlite', 'postgres', 'mysql'] as const) {
    const url = provider === 'sqlite' ? undefined
        : process.env[provider === 'postgres' ? 'HAPPIER_TEST_POSTGRES_DATABASE_URL' : 'HAPPIER_TEST_MYSQL_DATABASE_URL'];
    (provider === 'sqlite' || url ? it : it.skip)(`preserves the populated Target and Domain graph through the ${provider} retirement migration`, async () => {
        const previous = (await listMigrations(provider)).filter(name => name < retiredContentStep);
        const stepOnly = (stage: string) => copyMigration(provider, stage, retiredContentStep);
        const storage = (client: PrismaClientType) => ({
            execute: (sql: string) => client.$executeRawUnsafe(sql),
            query: (sql: string) => client.$queryRawUnsafe<Record<string, unknown>[]>(sql),
        });
        if (provider === 'sqlite') {
            const stage = await mkdtemp(join(tmpdir(), 'happier-retired-content-'));
            const databasePath = join(stage, 'home.sqlite');
            const migrate = () => applySqliteMigrations({ databasePath, migrationsDir: join(stage, 'migrations') });
            const client = await createDbMaintenanceClient('sqlite', 'file:' + databasePath);
            try {
                await stageMigrations(provider, stage, previous);
                await migrate();
                await assertRetiredDeploymentContentUpgrade(provider, storage(client), async () => {
                    await stepOnly(stage);
                    await migrate();
                });
            } finally {
                await client.$disconnect();
                await rm(stage, { recursive: true, force: true });
            }
        } else {
            await withReleasedDatabase(provider, url!, (client, env, stage) =>
                assertRetiredDeploymentContentUpgrade(provider, storage(client), async () => {
                    await stepOnly(stage);
                    await runPrismaMigrateCli({ serverRoot, schemaPath: join(stage, 'schema.prisma'), args: ['deploy'], env, quiet: true });
                }), previous);
        }
    }, provider === 'mysql' ? 300_000 : 120_000);
}

const postgresUrl = process.env.HAPPIER_TEST_POSTGRES_DATABASE_URL;
(postgresUrl ? it : it.skip).each(['before', 'after'])('goes on at the next start when PostgreSQL was stopped %s the commit of the contract step', async when => {
    await withReleasedDatabase('postgres', postgresUrl!, async (client, env) => {
        await client.$executeRawUnsafe(`INSERT INTO "Account" ("id", "updatedAt") VALUES ('owner', CURRENT_TIMESTAMP)`);
        await client.$executeRawUnsafe(`INSERT INTO "Session" ("id", "accountId", "tag", "metadata", "updatedAt") VALUES ('session', 'owner', 'tag', '{}', CURRENT_TIMESTAMP)`);
        await client.$executeRawUnsafe(`INSERT INTO "SessionSystemRecord" ("id", "accountId", "sessionId", "namespace", "kind", "localId", "content", "updatedAt")
            VALUES ('record', 'owner', 'session', 'fixture', 'note', 'one', '{"text":"kept"}', CURRENT_TIMESTAMP)`);
        // A stopped migrator can't write down how the step ended. Before its commit PostgreSQL also takes the step back.
        await client.$executeRawUnsafe(`CREATE FUNCTION stop_the_record() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
            IF NEW.migration_name = '20261220000200_v03_consolidated_contract' THEN RAISE EXCEPTION 'stopped'; END IF; RETURN NEW; END $$`);
        await client.$executeRawUnsafe('CREATE TRIGGER stop_the_record BEFORE UPDATE ON _prisma_migrations FOR EACH ROW EXECUTE FUNCTION stop_the_record()');
        if (when === 'before') await client.$executeRawUnsafe('CREATE TABLE "AutomationTrigger" ("id" TEXT)');
        await expect(runPostgresMigrationDeploy(env)).rejects.toThrow();
        await client.$executeRawUnsafe('DROP TRIGGER stop_the_record ON _prisma_migrations');
        await client.$executeRawUnsafe('DROP FUNCTION stop_the_record()');
        const openRecords = () => client.$queryRawUnsafe('SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL');
        expect(await openRecords()).toEqual([{ name: '20261220000200_v03_consolidated_contract' }]);
        if (when === 'before') {
            // A step that keeps failing leaves no open record, so the version before it still starts.
            await expect(runPostgresMigrationDeploy(env)).rejects.toThrow();
            expect(await openRecords()).toEqual([]);
            await client.$executeRawUnsafe('DROP TABLE "AutomationTrigger"');
        }

        await runPostgresMigrationDeploy(env);

        expect((await client.$queryRawUnsafe<{ name: string }[]>(
            'SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1',
        )).map(row => row.name)).toEqual(await listMigrations('postgres'));
        expect(await client.sessionSystemRecord.findUniqueOrThrow({ where: { id: 'record' }, select: { ownerKind: true, content: true } }))
            .toEqual({ ownerKind: 'host', content: { text: 'kept' } });
        expect((await client.account.create({ data: { publicKey: 'new-key' } })).tokenEpoch).toBe(0);
    });
}, 900_000);
