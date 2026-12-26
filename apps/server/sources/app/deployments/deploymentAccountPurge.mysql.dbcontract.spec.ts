import { afterAll, beforeAll, describe } from 'vitest';
import { db, initDbMysql } from '@/storage/db';
import { initEncrypt } from '@/modules/encrypt';
import { deploymentAccountPurgeCases } from './deploymentAccountPurge.testkit';

describe('Account deployment purge (MySQL)', () => {
    beforeAll(async () => {
        if (!process.env.HAPPIER_DB_CONTRACT_CONTAINER_ID || !process.env.HAPPIER_TEST_MYSQL_DATABASE_URL
            || process.env.DATABASE_URL !== process.env.HAPPIER_TEST_MYSQL_DATABASE_URL) {
            throw new Error('Requires disposable MySQL DB-contract harness');
        }
        await initDbMysql();
        await db.$connect();
        process.env.HANDY_MASTER_SECRET ??= 'deployment-purge-disposable-contract';
        await initEncrypt();
    });
    afterAll(async () => { await db.$disconnect(); });
    deploymentAccountPurgeCases();
});
