import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { applyPostgresMigrations } from '../../../../scripts/prismaMigrations';

const serverRoot = fileURLToPath(new URL('../../../../', import.meta.url));
let root: string;
let databaseDir: string;

async function withHomeDatabase<T>(run: (database: PGlite) => Promise<T>): Promise<T> {
    const database = new PGlite(databaseDir);
    try {
        await database.waitReady;
        return await run(database);
    } finally {
        await database.close();
    }
}

beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'happier-claim-pglite-'));
    databaseDir = join(root, 'pglite');
    await withHomeDatabase(db => applyPostgresMigrations({ db, migrationsDir: join(serverRoot, 'prisma/migrations') }));
}, 600_000);
afterAll(async () => await rm(root, { recursive: true, force: true }));

it('recovers an owned Light Home in its configured database', async () => {
    const existingOwnerId = randomUUID();
    const accountId = randomUUID();
    await withHomeDatabase(db => db.query(
        `INSERT INTO "Account" ("id", "publicKey", "encryptionMode", "homeRole", "updatedAt")
         VALUES ($1, $2, 'plain', 'member', now()), ($3, $4, 'plain', 'owner', now())`,
        [accountId, `pk_${accountId}`, existingOwnerId, `pk_${existingOwnerId}`],
    ));
    const env: NodeJS.ProcessEnv = { ...process.env, HAPPIER_DB_PROVIDER: 'pglite', HAPPY_DB_PROVIDER: 'pglite',
        HAPPIER_SERVER_LIGHT_DATA_DIR: root, HAPPIER_SERVER_LIGHT_DB_DIR: databaseDir };
    delete env.DATABASE_URL;

    const run = spawnSync(process.execPath, ['./scripts/runTsx.mjs', '--tsconfig', './tsconfig.exec.json',
        './sources/main.light.ts', `--claim-home-owner=${accountId}`, '--recover-lost-owner'], { cwd: serverRoot, env, encoding: 'utf8', timeout: 180_000 });

    expect(run.status, run.stderr).toBe(0);
    const roles = await withHomeDatabase(db => db.query<{ id: string }>(
        `SELECT "id" FROM "Account" WHERE "homeRole" = 'owner' AND "status" = 'active'`));
    expect(roles.rows.map(({ id }) => id).sort()).toEqual([existingOwnerId, accountId].sort());
}, 240_000);
