import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isRecord } from '@happier-dev/protocol/common/records';
import { db } from '@/storage/db';
import { inTx } from '@/storage/inTx';
import { createLightSqliteHarness, type LightSqliteHarness } from '@/testkit/lightSqliteHarness';
import { purgeRetiredAccountDeploymentGraphInTx } from './deploymentAccountPurge';
import { deploymentAccountPurgeCases } from './deploymentAccountPurge.testkit';

describe('Account deployment purge (SQLite)', () => {
    let harness: LightSqliteHarness;
    beforeAll(async () => { harness = await createLightSqliteHarness({ tempDirPrefix: 'deployment-purge-',
        initAuth: false, initEncrypt: false, initFiles: false }); }, 120_000);
    afterAll(async () => { await harness?.close(); });

    it('visits each owned Source identity once for purge preflight with retained Defaults', async () => {
        const account = await db.account.create({ data: { encryptionMode: 'plain' } });
        const sourceIds = new Set<string>(Array.from({ length: 24 }, () => randomUUID()));
        await db.projectSource.createMany({ data: [...sourceIds].map(id => ({
            id, name: 'Retained Source with cleared Defaults', createdByAccountId: account.id,
            owner: { kind: 'account', accountId: account.id }, attachments: [], audience: [],
        })) });
        await db.projectDeploymentDefaults.createMany({ data: [...sourceIds].map(projectSourceId => ({
            projectSourceId, revision: 2,
        })) });

        let ownedIdentitiesVisited = 0;
        const decision = await inTx(tx => purgeRetiredAccountDeploymentGraphInTx(new Proxy(tx, {
            get(target, property, receiver) {
                if (property !== '$queryRaw') return Reflect.get(target, property, receiver);
                return async (...args: Parameters<typeof tx.$queryRaw>) => {
                    const rows: unknown = await tx.$queryRaw(...args);
                    // Count visits to the real DB result for this Account's owned Source inventory.
                    if (!Array.isArray(rows) || rows.length !== sourceIds.size
                        || !rows.every((row): row is { id: string } =>
                            isRecord(row) && typeof row.id === 'string' && sourceIds.has(row.id))) return rows;
                    return rows.map(({ id }: { id: string }) => ({
                        get id() { ownedIdentitiesVisited++; return id; },
                    }));
                };
            },
        }), { accountId: account.id, preflight: true }));

        expect(decision).toEqual({ status: 'ok', retiringEnvironments: [], retiringEnvironmentControllerIds: [],
            remainingDeployments: [], retiringSetups: new Map() });
        expect(ownedIdentitiesVisited).toBe(sourceIds.size);
    });

    deploymentAccountPurgeCases();
});
