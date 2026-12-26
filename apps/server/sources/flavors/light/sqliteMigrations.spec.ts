import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { qualifiedConnectedAccountsV4PreparationDirective } from './qualifiedConnectedAccountsV4SqliteMigration';
import { SESSION_SYSTEM_RECORD_EXPAND_MIGRATION } from '@/app/session/systemRecords/sessionSystemRecordMigrationDeployment';

import {
  applySqliteMigrationsFromEnvironment,
  applySqliteMigrationsIfNeeded,
  listSqliteMigrations,
  resolveSqliteDatabaseFilePath,
  resolveSqliteMigrationsDir,
} from './sqliteMigrations';

type SqliteState = {
  tables: Set<string>;
  applied: Map<string, string>;
  closeCount: number;
  execStatements: string[];
  hasAccount?: boolean;
};

const sqliteStore = new Map<string, SqliteState>();

function getSqliteState(databasePath: unknown): SqliteState {
  const key = String(databasePath ?? '');
  if (!sqliteStore.has(key)) {
    sqliteStore.set(key, {
      tables: new Set(),
      applied: new Map(),
      closeCount: 0,
      execStatements: [],
    });
  }
  return sqliteStore.get(key)!;
}

function extractCreatedTableNames(sql: unknown): string[] {
  const result: string[] = [];
  const text = String(sql ?? '');
  const regex = /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+["'`[]?([A-Za-z0-9_]+)["'`\]]?/gi;
  let match: RegExpExecArray | null;
  // eslint-disable-next-line no-cond-assign
  while ((match = regex.exec(text))) {
    const name = match[1] ?? '';
    if (name) result.push(name);
  }
  return result;
}

class FakeDatabase {
  databasePath: string;
  state: SqliteState;

  constructor(databasePath: unknown) {
    this.databasePath = String(databasePath ?? '');
    this.state = getSqliteState(this.databasePath);
  }

  exec(sql: unknown): void {
    const text = String(sql ?? '').trim();
    const executableText = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*--.*$/gm, '').trim();
    if (!executableText) throw new Error('Query contained no valid SQL statement; likely empty query.');
    this.state.execStatements.push(text);
    const upper = text.toUpperCase();
    if (upper === 'BEGIN' || upper === 'COMMIT' || upper === 'ROLLBACK') return;
    const isCreateTableIfNotExists = upper.includes('CREATE TABLE IF NOT EXISTS');
    for (const table of extractCreatedTableNames(text)) {
      if (this.state.tables.has(table)) {
        if (isCreateTableIfNotExists) {
          continue;
        }
        throw new Error(`table ${table} already exists`);
      }
      this.state.tables.add(table);
    }
  }

  query(queryText: unknown): {
    all?: () => Array<{ name?: string; migration_name?: string; checksum?: string }>;
    run?: (...args: unknown[]) => void;
  } {
    const text = String(queryText ?? '');
    if (text.includes("FROM sqlite_master")) {
      return {
        all: () => Array.from(this.state.tables).map((name) => ({ name })),
      };
    }
    if (text.includes('FROM _prisma_migrations')) {
      return {
        all: () =>
          Array.from(this.state.applied.entries()).map(([migration_name, checksum]) => ({
            migration_name,
            checksum,
          })),
      };
    }
    if (text.startsWith('INSERT INTO _prisma_migrations')) {
      return {
        run: (_id: unknown, checksum: unknown, name: unknown) => {
          this.state.applied.set(String(name ?? '').trim(), String(checksum ?? '').trim());
        },
      };
    }
    if (/FROM "(ServiceAccountToken|ConnectedServiceAuthGroup|ConnectedServiceAuthGroupMember|ConnectedServiceUsageSource)"/.test(text)) {
      return { all: () => [] };
    }
    throw new Error(`Unexpected bun:sqlite query: ${text}`);
  }

  close(): void {
    this.state.closeCount += 1;
  }
}

vi.mock('bun:sqlite', () => ({ Database: FakeDatabase }));

// The Bun fixture tests ledger admission. The maintenance connection sees the
// same ledger and no Session System Records, as on a newly bootstrapped database.
function createMaintenanceClient(_provider: string, databaseUrl: string) {
  const state = getSqliteState(resolveSqliteDatabaseFilePath(databaseUrl));
  const transaction = {
    $queryRawUnsafe: async () => [],
    sessionSystemRecord: { findMany: async () => [] },
  };
  return {
    $connect: async () => undefined,
    $disconnect: async () => undefined,
    $transaction: async (run: (tx: typeof transaction) => Promise<unknown>) => run(transaction),
    $queryRawUnsafe: async (query: string) => query.includes('FROM "Account"')
      ? state.hasAccount ? [{ present: 1 }] : []
      : [...state.applied.keys()]
      .filter(name => query.includes(`'${name}'`))
      .map(migration_name => ({ migration_name })),
  };
}

vi.mock('@/storage/prismaClientConstruction', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/storage/prismaClientConstruction')>(),
  createDbMaintenanceClient: createMaintenanceClient,
}));
vi.mock('@/storage/db', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/storage/db')>(),
  createDbMaintenanceClient: createMaintenanceClient,
}));

async function writeExpansionFixture(directory: string): Promise<void> {
  const expand = join(directory, SESSION_SYSTEM_RECORD_EXPAND_MIGRATION);
  await mkdir(expand);
  await writeFile(join(expand, 'migration.sql'), qualifiedConnectedAccountsV4PreparationDirective);
  await writeFile(join(directory, 'migration_lock.toml'), 'provider = "sqlite"\n');
}

describe('light sqlite migrations (unit)', () => {
  beforeEach(() => {
    sqliteStore.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reports the pending steps of a populated Home once and stays quiet on the next start', async () => {
    vi.stubGlobal('Bun', {});
    const dataDir = await mkdtemp(join(tmpdir(), 'happier-sqlite-upgrade-progress-'));
    const migrationsDir = join(dataDir, 'migrations');
    await mkdir(migrationsDir);
    const databasePath = join(dataDir, 'home.sqlite');
    const env = { DATABASE_URL: `file:${databasePath}`, HAPPIER_SQLITE_MIGRATIONS_DIR: migrationsDir };
    async function addMigration(name: string, sql: string) {
      const directory = join(migrationsDir, name);
      await mkdir(directory);
      await writeFile(join(directory, 'migration.sql'), sql);
    }

    await addMigration('20260101000000_initial', 'CREATE TABLE "Account" (id TEXT);');
    const output = vi.spyOn(console, 'error').mockImplementation(() => {});
    await applySqliteMigrationsFromEnvironment({ env, dataDir });
    expect(output).not.toHaveBeenCalled();

    const state = getSqliteState(databasePath);
    state.hasAccount = true;
    await addMigration('20260102000000_second', 'CREATE TABLE "Second" (id TEXT);');
    await addMigration('20260103000000_third', 'CREATE TABLE "Third" (id TEXT);');
    const stepsAtAnnouncement: boolean[] = [];
    output.mockImplementation((line: string) => {
      if (line.includes('step 1')) stepsAtAnnouncement.push(state.tables.has('Second'));
      if (line.includes('step 2')) stepsAtAnnouncement.push(state.tables.has('Third'));
    });
    await applySqliteMigrationsFromEnvironment({ env, dataDir });
    expect(output.mock.calls.map(([line]) => line)).toEqual([
      'Upgrading the database. Large Homes can take a while. If stopped, the upgrade resumes at the next start.',
      'Database upgrade: step 1 of 2.',
      'Database upgrade: step 2 of 2.',
      'Database upgrade complete.',
    ]);
    expect(stepsAtAnnouncement).toEqual([false, false]);

    output.mockClear();
    await applySqliteMigrationsFromEnvironment({ env, dataDir });
    expect(output).not.toHaveBeenCalled();
  });

  it('resolveSqliteDatabaseFilePath parses file: DATABASE_URL values', () => {
    expect(resolveSqliteDatabaseFilePath('file:/tmp/happier.sqlite')).toBe('/tmp/happier.sqlite');
    expect(resolveSqliteDatabaseFilePath('file:///tmp/happier.sqlite')).toBe('/tmp/happier.sqlite');
    expect(resolveSqliteDatabaseFilePath('file:///tmp/happy%20server%20%23light/happier.sqlite')).toBe('/tmp/happy server #light/happier.sqlite');
    expect(resolveSqliteDatabaseFilePath('file:relative.sqlite')).toBe('relative.sqlite');
    expect(resolveSqliteDatabaseFilePath('file:relative.sqlite?socket_timeout=30')).toBe('relative.sqlite');
    expect(resolveSqliteDatabaseFilePath('file:/tmp/%zz.sqlite?socket_timeout=30#fragment')).toBe('/tmp/%zz.sqlite');
  });

  it('listSqliteMigrations returns migration.sql entries in directory name order', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-migrations-test-'));
    const m1 = join(dir, '20260101000000_first');
    const m2 = join(dir, '20260201000000_second');
    await mkdir(m2, { recursive: true });
    await mkdir(m1, { recursive: true });
    await writeFile(join(m1, 'migration.sql'), 'CREATE TABLE one(id INTEGER);\n', 'utf8');
    await writeFile(join(m2, 'migration.sql'), 'CREATE TABLE two(id INTEGER);\n', 'utf8');

    const migrations = await listSqliteMigrations(dir);
    expect(migrations.map((m) => m.name)).toEqual(['20260101000000_first', '20260201000000_second']);
    expect(migrations[0]?.sql).toContain('CREATE TABLE one');
    expect(migrations[1]?.sql).toContain('CREATE TABLE two');
  });

  it('listSqliteMigrations rejects migration directories with missing or empty SQL', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-migrations-invalid-'));
    const missing = join(dir, '20260101000000_missing');
    const empty = join(dir, '20260201000000_empty');
    await mkdir(missing, { recursive: true });

    await expect(listSqliteMigrations(dir)).rejects.toThrow(/missing migration\.sql/i);

    await writeFile(join(missing, 'migration.sql'), 'SELECT 1;\n', 'utf8');
    await mkdir(empty, { recursive: true });
    await writeFile(join(empty, 'migration.sql'), ' \n', 'utf8');

    await expect(listSqliteMigrations(dir)).rejects.toThrow(/empty migration\.sql/i);
  });

  it('resolveSqliteMigrationsDir expands ~/ overrides against HOME', () => {
    expect(resolveSqliteMigrationsDir({
      HOME: '/scoped/home',
      HAPPIER_SQLITE_MIGRATIONS_DIR: '~/migrations/sqlite',
    }, '/fallback')).toBe('/scoped/home/migrations/sqlite');
  });

  it('applySqliteMigrationsIfNeeded applies missing migrations when auto-migrate is enabled', async () => {
    vi.stubGlobal('Bun', {});
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-migrations-apply-'));
    const m1 = join(dir, '20260101000000_first');
    const m2 = join(dir, '20260201000000_second');
    await mkdir(m1, { recursive: true });
    await mkdir(m2, { recursive: true });
    await writeFile(join(m1, 'migration.sql'), 'CREATE TABLE Account(id INTEGER);\n', 'utf8');
    await writeFile(join(m2, 'migration.sql'), 'CREATE TABLE Widget(id INTEGER);\n', 'utf8');

    const dataDir = await mkdtemp(join(tmpdir(), 'happier-sqlite-data-'));
    const dbPath = join(dataDir, 'happier.sqlite');
    const env = {
      HAPPIER_SQLITE_AUTO_MIGRATE: '1',
      HAPPIER_SQLITE_MIGRATIONS_DIR: dir,
      DATABASE_URL: `file:${dbPath}?socket_timeout=7`,
    };

    const res = await applySqliteMigrationsIfNeeded({ env, dataDir });
    expect(res.applied).toEqual(['20260101000000_first', '20260201000000_second']);
    const state = getSqliteState(dbPath);
    expect(state.tables.has('Account')).toBe(true);
    expect(state.tables.has('Widget')).toBe(true);
    expect(state.applied.has('20260101000000_first')).toBe(true);
    expect(state.applied.has('20260201000000_second')).toBe(true);
    expect(state.execStatements.slice(0, 2)).toEqual([
      'PRAGMA busy_timeout=7000;',
      'PRAGMA auto_vacuum=INCREMENTAL;',
    ]);
  });

  it('records comments-only compatibility markers without executing an empty SQL statement', async () => {
    vi.stubGlobal('Bun', {});
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-migrations-marker-'));
    const marker = join(dir, '20260908130000_fixture_marker');
    await mkdir(marker, { recursive: true });
    await writeFile(
      join(marker, 'migration.sql'),
      '-- Compatibility prepare marker only.\n-- The actual contract is owned by a later migration.\n',
      'utf8',
    );

    const dataDir = await mkdtemp(join(tmpdir(), 'happier-sqlite-data-marker-'));
    const dbPath = join(dataDir, 'happier.sqlite');
    const env = {
      HAPPIER_SQLITE_AUTO_MIGRATE: '1',
      HAPPIER_SQLITE_MIGRATIONS_DIR: dir,
      DATABASE_URL: `file:${dbPath}`,
    };

    const res = await applySqliteMigrationsIfNeeded({ env, dataDir });

    expect(res.applied).toEqual(['20260908130000_fixture_marker']);
    expect(getSqliteState(dbPath).applied.has('20260908130000_fixture_marker')).toBe(true);
    expect(getSqliteState(dbPath).execStatements).not.toContain('');
  });

  it('applySqliteMigrationsIfNeeded closes the Bun sqlite connection before Prisma starts', async () => {
    vi.stubGlobal('Bun', {});
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-migrations-close-'));
    const m1 = join(dir, '20260101000000_first');
    await mkdir(m1, { recursive: true });
    await writeFile(join(m1, 'migration.sql'), 'CREATE TABLE Account(id INTEGER);\n', 'utf8');

    const dataDir = await mkdtemp(join(tmpdir(), 'happier-sqlite-data-close-'));
    const dbPath = join(dataDir, 'happier.sqlite');
    const env = {
      HAPPIER_SQLITE_AUTO_MIGRATE: '1',
      HAPPIER_SQLITE_MIGRATIONS_DIR: dir,
      DATABASE_URL: `file:${dbPath}`,
    };

    await applySqliteMigrationsIfNeeded({ env, dataDir });

    expect(getSqliteState(dbPath).closeCount).toBe(1);
  });

  it('applySqliteMigrationsIfNeeded applies new migrations even when core tables already exist', async () => {
    vi.stubGlobal('Bun', {});
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-migrations-upgrade-'));
    const m1 = join(dir, '20260101000000_first');
    await mkdir(m1, { recursive: true });
    await writeFile(join(m1, 'migration.sql'), 'CREATE TABLE Account(id INTEGER);\n', 'utf8');

    const dataDir = await mkdtemp(join(tmpdir(), 'happier-sqlite-data-upgrade-'));
    const dbPath = join(dataDir, 'happier.sqlite');

    const env = {
      HAPPIER_SQLITE_AUTO_MIGRATE: '1',
      HAPPIER_SQLITE_MIGRATIONS_DIR: dir,
      DATABASE_URL: `file:${dbPath}`,
    };

    await applySqliteMigrationsIfNeeded({ env, dataDir });

    const m2 = join(dir, '20260201000000_second');
    await mkdir(m2, { recursive: true });
    await writeFile(join(m2, 'migration.sql'), 'CREATE TABLE Widget(id INTEGER);\n', 'utf8');

    const state = getSqliteState(dbPath);
    state.tables.add('Account');

    const res = await applySqliteMigrationsIfNeeded({ env, dataDir });
    expect(res.applied).toEqual(['20260201000000_second']);
    expect(state.tables.has('Widget')).toBe(true);
    expect(state.applied.has('20260201000000_second')).toBe(true);
  });

  it('keeps the normal-start auto-migration gate while explicit migrate-only invocation bypasses it', async () => {
    vi.stubGlobal('Bun', {});
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-migrations-explicit-'));
    const migration = join(dir, '20260101000000_first');
    await mkdir(migration, { recursive: true });
    await writeFile(join(migration, 'migration.sql'), 'CREATE TABLE Account(id INTEGER);\n', 'utf8');

    const dataDir = await mkdtemp(join(tmpdir(), 'happier-sqlite-data-explicit-'));
    const dbPath = join(dataDir, 'happier.sqlite');
    const env = {
      HAPPIER_SQLITE_AUTO_MIGRATE: '0',
      HAPPIER_SQLITE_MIGRATIONS_DIR: dir,
      DATABASE_URL: `file:${dbPath}`,
    };

    await expect(applySqliteMigrationsIfNeeded({ env, dataDir })).resolves.toEqual({ applied: [] });
    expect(sqliteStore.has(dbPath)).toBe(false);

    await expect(applySqliteMigrationsFromEnvironment({ env, dataDir })).resolves.toMatchObject({
      applied: ['20260101000000_first'],
    });
    expect(getSqliteState(dbPath).applied.has('20260101000000_first')).toBe(true);
  });

  it.each([
    '20261220000100_v03_consolidated',
    '20261220000200_v03_consolidated_contract',
    '20261220000200_v03_consolidated_contract',
    '20261220000200_v03_consolidated_contract',
  ])('refuses %s on an existing database before migration writes without updater handoff', async (boundaryMigration) => {
    vi.stubGlobal('Bun', {});
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-migrations-v4-admission-'));
    const migrationDir = join(dir, boundaryMigration);
    await mkdir(migrationDir, { recursive: true });
    // Candidate bytes are the current migration; the immutable cli-v0.2.11
    // updater (98ea8fb76733b1dd785d38c31360179cafa84824) supplied no capability.
    await writeFile(
      join(migrationDir, 'migration.sql'),
      await readFile(join(process.cwd(), 'prisma', 'migrations', boundaryMigration, 'migration.sql')),
    );
    const dbPath = join(dir, 'happier.sqlite');
    const state = getSqliteState(dbPath);
    state.tables.add('_prisma_migrations');
    state.applied.set('20260101000000_existing', 'existing-checksum');

    await expect(applySqliteMigrationsFromEnvironment({
      env: {
        HAPPIER_SQLITE_MIGRATIONS_DIR: dir,
        DATABASE_URL: `file:${dbPath}`,
      },
      dataDir: dir,
    })).rejects.toThrow(/Update Happier on this computer first/u);
    expect(state.applied).toEqual(new Map([['20260101000000_existing', 'existing-checksum']]));
    expect(state.execStatements.every((sql) => sql.startsWith('PRAGMA '))).toBe(true);
  });

  it.each([false, true])('bootstraps an irreversible migration without updater handoff with an empty ledger (present=%s)', async (ledgerPresent) => {
    vi.stubGlobal('Bun', {});
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-fresh-admission-'));
    const boundary = '20261220000200_v03_consolidated_contract';
    await mkdir(join(dir, boundary), { recursive: true });
    await writeFile(join(dir, boundary, 'migration.sql'), 'CREATE TABLE Account(id INTEGER);\n');
    await writeExpansionFixture(dir);
    const dbPath = join(dir, 'happier.sqlite');
    const state = getSqliteState(dbPath);
    if (ledgerPresent) state.tables.add('_prisma_migrations');

    await expect(applySqliteMigrationsFromEnvironment({
      env: { DATABASE_URL: `file:${dbPath}`, HAPPIER_SQLITE_MIGRATIONS_DIR: dir },
      dataDir: dir,
    })).resolves.toMatchObject({ applied: [SESSION_SYSTEM_RECORD_EXPAND_MIGRATION, boundary] });
    expect(state.tables.has('Account')).toBe(true);
    expect(state.applied.has(boundary)).toBe(true);
    expect(state.closeCount).toBe(1);
  }, 60_000);

  it('keeps a legacy database without a ledger protected and skips shared-DB auto-migration', async () => {
    vi.stubGlobal('Bun', {});
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-legacy-admission-'));
    const boundary = '20261220000200_v03_consolidated_contract';
    await mkdir(join(dir, boundary), { recursive: true });
    await writeFile(join(dir, boundary, 'migration.sql'), 'CREATE TABLE Widget(id INTEGER);\n');
    await writeExpansionFixture(dir);
    const dbPath = join(dir, 'happier.sqlite');
    const state = getSqliteState(dbPath);
    state.tables.add('Account');
    const env = {
      DATABASE_URL: `file:${dbPath}`,
      HAPPIER_SQLITE_MIGRATIONS_DIR: dir,
      HAPPIER_SQLITE_AUTO_MIGRATE: '0',
    };

    await expect(applySqliteMigrationsIfNeeded({ env, dataDir: dir })).resolves.toEqual({ applied: [] });
    expect(state.execStatements).toEqual([]);
    await expect(applySqliteMigrationsFromEnvironment({ env, dataDir: dir })).rejects.toThrow(/Update Happier on this computer first/u);
    expect(state.tables).toEqual(new Set(['Account']));
    expect(state.applied.size).toBe(0);
  });

  it('starts an existing database after the capable updater has recorded the irreversible migration', async () => {
    vi.stubGlobal('Bun', {});
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-capable-admission-'));
    const boundary = '20261220000200_v03_consolidated_contract';
    await mkdir(join(dir, boundary), { recursive: true });
    await writeFile(join(dir, boundary, 'migration.sql'), 'CREATE TABLE Widget(id INTEGER);\n');
    await writeExpansionFixture(dir);
    const dbPath = join(dir, 'happier.sqlite');
    const state = getSqliteState(dbPath);
    state.tables.add('_prisma_migrations');
    state.applied.set('20260101000000_existing', 'existing-checksum');

    const startupEnv = {
      DATABASE_URL: `file:${dbPath}`,
      HAPPIER_SQLITE_MIGRATIONS_DIR: dir,
      HAPPIER_SQLITE_AUTO_MIGRATE: '1',
    };
    await expect(applySqliteMigrationsFromEnvironment({ env: startupEnv, dataDir: dir }))
      .rejects.toThrow(/Update Happier on this computer first/u);
    await expect(applySqliteMigrationsFromEnvironment({
      env: { ...startupEnv, HAPPIER_UPDATER_FORWARD_RECOVERY_CAPABILITY: 'personal-home-update-record-v1' },
      dataDir: dir,
    })).resolves.toMatchObject({ applied: [SESSION_SYSTEM_RECORD_EXPAND_MIGRATION, boundary] });
    expect(state.tables.has('Widget')).toBe(true);
    expect(state.applied.get('20260101000000_existing')).toBe('existing-checksum');

    await expect(applySqliteMigrationsIfNeeded({ env: startupEnv, dataDir: dir })).resolves.toMatchObject({ applied: [] });
    expect(state.tables.has('Widget')).toBe(true);
  });

  it('applySqliteMigrationsIfNeeded rejects checksum drift for already-applied migrations', async () => {
    vi.stubGlobal('Bun', {});
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-migrations-drift-'));
    const migration = join(dir, '20260101000000_first');
    await mkdir(migration, { recursive: true });
    await writeFile(join(migration, 'migration.sql'), 'CREATE TABLE Account(id INTEGER);\n', 'utf8');

    const dataDir = await mkdtemp(join(tmpdir(), 'happier-sqlite-data-drift-'));
    const dbPath = join(dataDir, 'happier.sqlite');
    const env = {
      HAPPIER_SQLITE_AUTO_MIGRATE: '1',
      HAPPIER_SQLITE_MIGRATIONS_DIR: dir,
      DATABASE_URL: `file:${dbPath}`,
    };

    await applySqliteMigrationsIfNeeded({ env, dataDir });
    await writeFile(join(migration, 'migration.sql'), 'CREATE TABLE Account(id INTEGER, name TEXT);\n', 'utf8');

    await expect(applySqliteMigrationsIfNeeded({ env, dataDir })).rejects.toThrow(/checksum mismatch/i);
  });

  it('applySqliteMigrationsIfNeeded rejects legacy schema inference from duplicate table names', async () => {
    vi.stubGlobal('Bun', {});
    const dir = await mkdtemp(join(tmpdir(), 'happier-sqlite-migrations-legacy-'));
    const m1 = join(dir, '20260101000000_first');
    const m2 = join(dir, '20260201000000_second');
    await mkdir(m1, { recursive: true });
    await mkdir(m2, { recursive: true });
    await writeFile(join(m1, 'migration.sql'), 'CREATE TABLE Account(id INTEGER);\n', 'utf8');
    await writeFile(join(m2, 'migration.sql'), 'CREATE TABLE Widget(id INTEGER);\n', 'utf8');

    const dataDir = await mkdtemp(join(tmpdir(), 'happier-sqlite-data-legacy-'));
    const dbPath = join(dataDir, 'happier.sqlite');
    const state = getSqliteState(dbPath);
    state.tables.add('Account');

    const env = {
      HAPPIER_SQLITE_AUTO_MIGRATE: '1',
      HAPPIER_SQLITE_MIGRATIONS_DIR: dir,
      DATABASE_URL: `file:${dbPath}`,
    };

    await expect(applySqliteMigrationsIfNeeded({ env, dataDir })).rejects.toThrow(
      /cannot be marked applied safely/i,
    );
    expect(state.tables.has('Widget')).toBe(false);
    expect(state.applied.has('20260101000000_first')).toBe(false);
    expect(state.applied.has('20260201000000_second')).toBe(false);
  });
});
