import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { deriveAutomationOccurrenceKeyV1 } from '@happier-dev/protocol/automations/automationOccurrenceV1';

import { acquireAccountSessionOwnerMetadataFenceInTx } from '@/app/encryption/accountSessionOwnerMetadataFence';
import { acquireSessionManagerHomeFenceInTx } from '@/app/session/follow/sessionManagerFence';
import { db, initDbMysql, initDbPostgres } from '@/storage/db';
import { inTx, type Tx } from '@/storage/inTx';
import { claimNextCloudAutomationRun, startCloudAutomationRun } from './automationCloudClaimService';

const provider = process.env.HAPPIER_DB_PROVIDER;

/** Pass the real transaction through, calling `signal` when it issues a HomeSettings statement. */
function signalHomeSettingsStatement(tx: Tx, signal: () => void): Tx {
    return new Proxy(tx, { get(owner, property, receiver) {
        const member: unknown = Reflect.get(owner, property, receiver);
        if (property === 'homeSettings') signal();
        if ((property === '$executeRawUnsafe' || property === '$queryRawUnsafe') && typeof member === 'function') {
            return (sql: string, ...values: unknown[]) => {
                if (sql.includes('HomeSettings')) signal();
                return Reflect.apply(member, owner, [sql, ...values]);
            };
        }
        return member;
    } });
}

describe.skipIf(provider !== 'postgres' && provider !== 'mysql')('Hosted SQL admission across workers (real database)', () => {
    const accountIds: string[] = [];

    beforeAll(async () => {
        const url = provider === 'mysql' ? process.env.HAPPIER_TEST_MYSQL_DATABASE_URL
            : process.env.HAPPIER_TEST_POSTGRES_DATABASE_URL;
        if (!url || process.env.DATABASE_URL !== url) throw new Error('Use the disposable database contract harness');
        if (provider === 'mysql') await initDbMysql();
        else initDbPostgres();
        await db.$connect();
    });

    afterEach(async () => {
        vi.unstubAllEnvs();
        await db.automationRunEvent.deleteMany({ where: { run: { accountId: { in: accountIds } } } });
        await db.automationRun.deleteMany({ where: { accountId: { in: accountIds } } });
        await db.automation.deleteMany({ where: { accountId: { in: accountIds } } });
        await db.dataView.deleteMany({ where: { accountId: { in: accountIds } } });
        await db.account.deleteMany({ where: { id: { in: accountIds } } });
        await db.homeSettings.deleteMany({});
        accountIds.length = 0;
    });

    afterAll(async () => { await db.$disconnect(); });

    async function seedRun(accountId: string, dueAt: Date) {
        const view = await db.dataView.create({ data: {
            accountId, viewArtifactId: randomUUID(), sourceKind: 'database_query',
            sourceRef: { kind: 'database_query', id: randomUUID() }, revision: 1,
            hostedSourceCiphertext: Buffer.from('sealed'), rowLimit: 1000, outputBytesLimit: 65536,
        } });
        const automation = await db.automation.create({ data: {
            accountId, name: 'Hosted SQL', templateCiphertext: 'opaque', templateVersion: 1,
            cloudJobKind: 'data_view_run', cloudDataViewId: view.id, cloudDataViewRevision: 1,
            triggers: { create: { kind: 'schedule', enabled: true, scheduleKind: 'once',
                scheduledAt: dueAt, nextRunAt: dueAt } },
        }, include: { triggers: true } });
        const trigger = automation.triggers[0]!;
        return db.automationRun.create({ data: {
            accountId, linkedAccountId: accountId, automationId: automation.id, cloudJobKind: 'data_view_run',
            cloudDataViewId: view.id, cloudDataViewRevision: 1,
            triggerId: trigger.id, causeKind: 'trigger', causeTriggerKind: 'schedule',
            causeTriggerRevision: trigger.revision, causeOccurredAt: dueAt,
            causeScheduledFor: dueAt,
            occurrenceKey: deriveAutomationOccurrenceKeyV1({ triggerId: trigger.id,
                evidence: { v: 1, kind: 'schedule', scheduledFor: dueAt.getTime() } }),
            scheduledAt: dueAt, dueAt,
        } });
    }

    it('serializes competing workers at one SQL query per tenant and the Home cap', async () => {
        vi.stubEnv('HAPPIER_HOSTED_SQL_CONCURRENCY', '2');
        const first = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: 'plain' } });
        const second = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: 'plain' } });
        const third = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: 'plain' } });
        accountIds.push(first.id, second.id, third.id);
        const dueAt = new Date(Date.now() - 1_000);
        const firstRun = await seedRun(first.id, dueAt);
        const sameTenant = await seedRun(first.id, new Date(dueAt.getTime() + 1));
        const otherTenant = await seedRun(second.id, new Date(dueAt.getTime() + 2));
        const overflow = await seedRun(third.id, new Date(dueAt.getTime() + 3));

        const claims = await Promise.all([claimNextCloudAutomationRun({ workerId: randomUUID() }),
            claimNextCloudAutomationRun({ workerId: randomUUID() })]);
        expect(new Set(claims.filter(Boolean).map(claim => claim!.runId)))
            .toEqual(new Set([firstRun.id, otherTenant.id]));
        expect(await claimNextCloudAutomationRun({ workerId: randomUUID() })).toBeNull();
        expect(await db.automationRun.count({ where: { id: { in: [sameTenant.id, overflow.id] }, state: 'queued' } })).toBe(2);

    });

    it('starts a claimed Run that has no execution input of its own', async () => {
        vi.stubEnv('HAPPIER_HOSTED_SQL_CONCURRENCY', '2');
        const tenant = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: 'plain' } });
        accountIds.push(tenant.id);
        const run = await seedRun(tenant.id, new Date(Date.now() - 1_000));
        const workerId = randomUUID();
        const claim = await claimNextCloudAutomationRun({ workerId });
        expect(claim?.runId).toBe(run.id);

        expect(await startCloudAutomationRun({ runId: run.id, workerId, attempt: claim!.attempt })).toBe(true);
        expect(await db.automationRun.findUniqueOrThrow({ where: { id: run.id }, select: { state: true } }))
            .toEqual({ state: 'running' });
    });

    it.skipIf(provider !== 'mysql')('takes the Home mutex before the run Account, like every Home writer', async () => {
        vi.stubEnv('HAPPIER_HOSTED_SQL_CONCURRENCY', '2');
        const tenant = await db.account.create({ data: { publicKey: randomUUID(), encryptionMode: 'plain' } });
        accountIds.push(tenant.id);
        const run = await seedRun(tenant.id, new Date(Date.now() - 1_000));
        const original = db.$transaction;
        let attempts = 0;
        let claimStarted = false;
        let claimReachedHome = false;
        let reachHome!: () => void;
        const claimAtHome = new Promise<void>(resolve => { reachHome = resolve; });
        // Count every real transaction attempt; a deadlock victim replays and is counted again.
        // A transaction started after the fence is held belongs to the claim; it signals when it
        // issues its first HomeSettings statement.
        db.$transaction = new Proxy(original, { apply(target, receiver, args: unknown[]) {
            const callback = args[0];
            if (typeof callback !== 'function') return Reflect.apply(target, receiver, args);
            const observed = claimStarted;
            return Reflect.apply(target, receiver, [async (tx: Tx) => {
                attempts += 1;
                return await callback(observed ? signalHomeSettingsStatement(tx, () => { claimReachedHome = true; reachHome(); }) : tx);
            }, ...args.slice(1)]);
        } });
        let fenced!: () => void;
        const fenceHeld = new Promise<void>(resolve => { fenced = resolve; });
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        let homeWriter: Promise<void> | undefined;
        let claim: ReturnType<typeof claimNextCloudAutomationRun> | undefined;
        try {
            // The canonical HomeSettings → Account writer: the Home fence, then the tenant Account.
            homeWriter = inTx(async tx => {
                await acquireSessionManagerHomeFenceInTx(tx);
                fenced();
                await gate;
                await acquireAccountSessionOwnerMetadataFenceInTx(tx, tenant.id, 'content');
            });
            await fenceHeld;
            claimStarted = true;
            claim = claimNextCloudAutomationRun({ workerId: randomUUID() });
            // Once the claim issues its HomeSettings statement, an Account-first claim already
            // holds the tenant Account, so opening the fence deadlocks; a Home-first claim holds none.
            await Promise.race([claimAtHome, claim]);
            expect(claimReachedHome).toBe(true);
            release();
            await homeWriter;
            expect((await claim)?.runId).toBe(run.id);
            expect(attempts).toBe(2);
        } finally {
            release();
            await Promise.allSettled([homeWriter, claim]);
            db.$transaction = original;
        }
    });
});
