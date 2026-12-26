import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { confirmDeploymentRestoreV1, prepareDeploymentRestoreV1,
  type DeploymentRestoreNativeResultV1, type DeploymentRestorePrepareInputV1 } from '@happier-dev/deployments';

import { startDatabaseWorkbenchPostgres } from '../../src/testkit/process/databaseWorkbenchPostgres';

const AMCHECK_SQL = "SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'amcheck')";
const completed = (stdout = '') => ({ kind: 'completed', exitCode: 0, stdout, stdoutTruncated: false } as const);

describe('own-server archive restore on PostgreSQL 16.16', () => {
  let pg: Awaited<ReturnType<typeof startDatabaseWorkbenchPostgres>>;
  beforeAll(async () => {
    pg = await startDatabaseWorkbenchPostgres({ image: 'postgres:16.16' });
    const version = await pg.sql('postgres', 'SHOW server_version_num');
    if (version !== '160016') throw new Error(`Expected PostgreSQL 16.16, got ${version}`);
  });
  afterAll(async () => { await pg?.stop(); });

  it.each(['verified', 'missing', 'denied'] as const)('settles the %s archive while keeping PostgreSQL import privileges restricted', async scenario => {
    const sourceDatabase = `source_${scenario}`;
    const database = scenario === 'verified' ? "incumbent's verified backup" : `incumbent_${scenario}`;
    const stagingDatabase = `stage_${scenario}`;
    const recoveryDatabase = `recovery_${scenario}`;
    await pg.sql('postgres', `CREATE DATABASE ${sourceDatabase}; CREATE DATABASE "${database}";`);
    await pg.sql(sourceDatabase, `CREATE EXTENSION amcheck;
      CREATE TABLE restored_record(id int PRIMARY KEY);
      COMMENT ON TABLE restored_record IS 'Snapshot table comment';
      COMMENT ON COLUMN restored_record.id IS 'Snapshot column comment';
      INSERT INTO restored_record VALUES (7);`);
    if (scenario === 'denied') await pg.sql(sourceDatabase, 'CREATE EXTENSION file_fdw;');
    const databaseIdentity = 'SELECT oid FROM pg_database WHERE datname = current_database()';
    const incumbentOid = await pg.sql(database, databaseIdentity);
    expect(incumbentOid).toMatch(/^\d+$/);
    if (scenario !== 'missing') await pg.sql(database, 'CREATE EXTENSION amcheck;');
    const user = new URL(pg.homeDatabaseUrl).username;
    const native = (argv: readonly string[], input?: string | Buffer, environment?: Readonly<Record<string, string>>) =>
      spawnSync('docker', ['exec', '-i', '-e', `PGUSER=${user}`,
        ...Object.entries(environment ?? {}).flatMap(([key, value]) => ['-e', `${key}=${value}`]), pg.containerId, ...argv], { input });
    const archive = native(['pg_dump', '-Fc', '--no-owner', '--no-acl', '--dbname', sourceDatabase]);
    if (archive.status !== 0) throw new Error(`PostgreSQL fixture dump failed (${archive.status})`);
    if (scenario === 'verified') await pg.sql(database, 'CREATE TABLE after_snapshot(id int);');
    const digest = createHash('sha256').update(archive.stdout).digest('hex');
    const capture: DeploymentRestorePrepareInputV1['source'] = {
      schemaVersion: 1, environmentId: 'source', sourceId: 'main', kind: 'dump', configRevision: 1,
      repositoryId: 'c'.repeat(64), snapshot: { snapshotId: 'a'.repeat(64), treeId: 'b'.repeat(64),
        hostname: 'happier-env-source', time: '2026-11-26T00:00:00Z', paths: ['/db.dump'],
        tags: ['happier', 'env:source', 'src:main', 'kind:dump'] }, totalBytesProcessed: archive.stdout.length,
      totalFilesProcessed: 1, producerChecksumSha256: digest };
    const readCommand = (argv: readonly string[], stdin?: string | Buffer,
      environment?: Readonly<Record<string, string>>, sensitiveValues: readonly string[] = []) => {
      const process = native(argv, stdin, environment);
      if (process.error || process.status === null) throw new Error(`PostgreSQL fixture process failed to launch (${argv[0]})`);
      const secrets = [...sensitiveValues, ...Object.values(environment ?? {})];
      const stderr = secrets.reduce((output, value) => output.replaceAll(value, '[REDACTED]'), process.stderr.toString());
      return { ...completed(process.stdout.toString()), exitCode: process.status, stderr, stderrTruncated: false };
    };
    const checks: string[] = [];
    let restrictedLogin: string | undefined;
    const input: DeploymentRestorePrepareInputV1 = {
      operationId: `postgres-${scenario}`, source: capture, sourceFormat: 'postgresCustom',
      destination: { environmentId: 'target', revision: 1, service: 'database', adapter: 'postgres-v1', database,
        stagingDatabase, recoveryDatabase, databaseExists: true, hasMeaningfulData: false, writerServices: [] },
      access: { repository: '/fixture-repository', passwordFilePath: '/fixture-password', credentialFiles: [], environmentVariableNames: [] },
      signal: new AbortController().signal,
      async execute(request): Promise<DeploymentRestoreNativeResultV1> {
        switch (request.kind) {
          case 'restic': {
            const argv = request.request.argv;
            if (argv.includes('config')) return completed(JSON.stringify({ id: capture.repositoryId, version: 2 }));
            if (argv.includes('snapshots')) return completed(JSON.stringify([{ id: capture.snapshot.snapshotId,
              tree: capture.snapshot.treeId, hostname: capture.snapshot.hostname, time: capture.snapshot.time,
              paths: capture.snapshot.paths, tags: capture.snapshot.tags }]));
            if (argv.includes('blob')) return completed(JSON.stringify({ nodes: [{ name: 'db.dump', type: 'file', size: archive.stdout.length }] }));
            if (argv.includes('dump')) return { ...completed(), stdoutChecksumSha256: digest, stdoutBytes: archive.stdout.length };
            throw new Error('Unexpected repository verification request');
          }
          case 'service': return readCommand(request.argv, request.stdin, request.environmentOverrides, request.sensitiveValues);
          case 'restoreStream': {
            restrictedLogin = await pg.sql('postgres', `SELECT rolsuper, rolinherit, rolcreatedb, rolcreaterole, rolreplication,
              rolbypassrls FROM pg_catalog.pg_roles WHERE rolname = '${stagingDatabase}';`);
            return { ...readCommand(request.consumer.argv, archive.stdout, request.consumer.environmentOverrides),
              producer: { exitCode: 0, checksumSha256: digest, bytes: archive.stdout.length } };
          }
          case 'integrity': {
            checks.push(request.database);
            return readCommand(['pg_amcheck', '--no-password', request.database]);
          }
          case 'health': return { kind: 'health', status: 'healthy' };
          default: throw new Error(`Unexpected restore request ${request.kind}`);
        }
      },
    };
    const prepare = await prepareDeploymentRestoreV1(input);
    const outcome = await confirmDeploymentRestoreV1({ ...input, prepare, runProtectedStage: effect => effect() });
    // It inherits, as PostgreSQL 15 needs to restore; the test's other checks show it still can't create a refused extension.
    expect(restrictedLogin).toBe('f|t|f|f|f|f');
    expect(await pg.sql('postgres', `SELECT rolcanlogin FROM pg_catalog.pg_roles WHERE rolname = '${stagingDatabase}'`)).toBe('f');
    if (scenario === 'verified') {
      expect(outcome).toMatchObject({ kind: 'restored', verified: true, nextAction: 'none' });
      expect(checks).toEqual([stagingDatabase, database]);
      expect(await pg.sql(database, 'SELECT id FROM restored_record')).toBe('7');
      expect(await pg.sql(database, "SELECT obj_description('restored_record'::regclass), col_description('restored_record'::regclass, 1)"))
        .toBe('Snapshot table comment|Snapshot column comment');
      expect(await pg.sql(database, "SELECT to_regclass('after_snapshot') IS NULL")).toBe('t');
      expect(await pg.sql(recoveryDatabase, "SELECT to_regclass('after_snapshot') IS NOT NULL")).toBe('t');
      expect(await pg.sql(database, "SELECT tableowner FROM pg_tables WHERE tablename = 'restored_record'")).toBe(stagingDatabase);
      expect(await pg.sql(recoveryDatabase, databaseIdentity)).toBe(incumbentOid);
      expect(await pg.sql(database, AMCHECK_SQL)).toBe('t');
    } else {
      const extension = scenario === 'missing' ? 'amcheck' : 'file_fdw';
      expect(outcome).toMatchObject({ kind: 'notActivated', verified: false, code: 'restore_failed', nativeFailure: { exitCode: 1 } });
      expect(outcome.nativeFailure?.stderr).toContain(`permission denied to create extension "${extension}"`);
      if (scenario === 'missing') expect(outcome.failureCause).toMatchObject({ nativeErrorReason: 'postgresql_amcheck_create_denied' });
      expect(checks).toEqual([]);
      expect(await pg.sql(stagingDatabase, "SELECT to_regclass('public.restored_record') IS NULL")).toBe('t');
      expect(await pg.sql(database, databaseIdentity)).toBe(incumbentOid);
    }
  });
});
