// @happier-test-preparation source-condition
// Self-host release QA runs this file with Node source resolution, HAPPIER_STACK_RUN_REAL_INTEGRATION_TESTS=1 and Docker for disposable PostgreSQL.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';

import {
  buildDatabaseUrlForContainer,
  buildDbContainerPlan,
  parseDockerPortLine,
  sanitizeDockerEnv,
} from '../../../packages/tests/scripts/extended-db-docker.plan.mjs';
import { runCommandCapture, runNodeCapture } from './testkit/core/run_node_capture.mjs';
import { readEnvObjectFromFile } from './utils/env/read.mjs';
import { applyHappyServerMigrations } from './utils/server/infra/happy_server_infra.mjs';
import { runServerDatabaseTask } from './utils/server/server_database_task.mjs';
import { sanitizeStackTestRunnerEnv } from './utils/test/test_env.mjs';

const serverDir = join(import.meta.dirname, '../../server');

const docker = args => runCommandCapture('docker', args, { env: sanitizeDockerEnv(process.env) });

async function checkedDocker(args) {
  const result = await docker(args);
  assert.equal(result.code, 0, result.stderr);
  return result.stdout.trim();
}

async function waitForContainer(args) {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const ready = await docker(args);
    if (ready.code === 0) return;
    assert.ok(Date.now() < deadline, ready.stderr || ready.stdout);
    await delay(250);
  }
}

async function startDisposablePostgres(t) {
  const plan = buildDbContainerPlan({ db: 'postgres' });
  const container = await checkedDocker([
    'run', '-d', '--rm', '--name', plan.name, '-p', plan.ports.publishSpec,
    ...Object.entries(plan.env).flatMap(([key, value]) => ['-e', `${key}=${value}`]),
    'postgres:17.12-alpine',
  ]);
  t.after(() => checkedDocker(['rm', '-f', '-v', container]));
  const exec = args => ['exec', container, ...args];
  const connection = ['-h', '127.0.0.1', '-U', plan.env.POSTGRES_USER, '-d', plan.env.POSTGRES_DB];
  await waitForContainer(exec(['pg_isready', ...connection]));
  const binding = parseDockerPortLine(await checkedDocker(['port', container, `${plan.ports.containerPort}/tcp`]));
  return {
    url: buildDatabaseUrlForContainer({ db: 'postgres', ...binding }),
    sql: query => checkedDocker(exec(['psql', ...connection, '-At', '-v', 'ON_ERROR_STOP=1', '-c', query])),
  };
}

test('Light database copy to PostgreSQL commits all rows together', {
  skip: process.env.HAPPIER_STACK_RUN_REAL_INTEGRATION_TESTS !== '1',
}, async t => {
  const temp = await mkdtemp(join(tmpdir(), 'happier-light-postgres-copy-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const pgliteDbDir = join(temp, 'pglite');
  const target = await startDisposablePostgres(t);
  const version = await target.sql('SHOW server_version');
  t.diagnostic(version);
  assert.match(version, /^17\.12\b/);
  await applyHappyServerMigrations({
    serverDir, dbProvider: 'postgres', quiet: true,
    env: { ...process.env, DATABASE_URL: target.url, DIRECT_URL: target.url },
  });
  await applyHappyServerMigrations({
    serverDir, dbProvider: 'pglite', quiet: true,
    env: { ...process.env, HAPPY_SERVER_LIGHT_DATA_DIR: temp, HAPPY_SERVER_LIGHT_DB_DIR: pgliteDbDir,
      HAPPIER_SERVER_LIGHT_DATA_DIR: temp, HAPPIER_SERVER_LIGHT_DB_DIR: pgliteDbDir },
  });
  const { PGlite } = createRequire(join(serverDir, 'package.json'))('@electric-sql/pglite');
  const writeSource = async (sql, directory = pgliteDbDir) => {
    const source = await PGlite.create(directory);
    try { await source.exec(sql); }
    finally { await source.close(); }
  };
  await writeSource(`
    INSERT INTO "Account" ("id", "publicKey", "updatedAt") VALUES ('account-id', 'account-key', now());
    INSERT INTO "Session" ("id", "accountId", "tag", "metadata", "seq", "updatedAt")
      VALUES ('session-id', 'account-id', 'tag', '{}', 1, now());
    INSERT INTO "SessionDataKeyEnvelope" ("sessionId", "recipientAccountId", "encryptedDataKey")
      VALUES ('session-id', 'account-id', decode('010203', 'hex'));
    INSERT INTO "SessionMessage" ("id", "sessionId", "seq", "content", "updatedAt")
      VALUES ('message-id', 'session-id', 1, '{"t":"encrypted","c":"YWJj"}', now());
  `);
  const copy = ({ directory = pgliteDbDir, recovery, force } = {}) => runServerDatabaseTask({
    serverDir, provider: 'postgres', task: 'copy-light-to-server',
    source: { provider: 'pglite', pgliteDbDir: directory },
    target: { provider: 'postgres', databaseUrl: target.url },
    recovery, force,
  });
  const counts = () => target.sql(`SELECT
    (SELECT count(*) FROM "Account"),
    (SELECT count(*) FROM "Session"),
    (SELECT count(*) FROM "SessionMessage"),
    (SELECT count(*) FROM "Machine"),
    (SELECT count(*) FROM "AccessKey")`);

  await t.test('rejects a concurrent copy before it can replace the admitted source recovery key', async () => {
    const otherDir = join(temp, 'other-pglite');
    await cp(pgliteDbDir, otherDir, { recursive: true });
    await writeSource(`
      TRUNCATE "Account" CASCADE;
      INSERT INTO "Account" ("id", "publicKey", "updatedAt") VALUES ('other-account', 'other-key', now());
    `, otherDir);
    const keyPath = join(temp, 'master-secret');
    const targetEnvPath = join(temp, 'target-env');
    await writeFile(targetEnvPath, [
      'HAPPIER_STACK_SERVER_COMPONENT=happier-server',
      `DATABASE_URL=${target.url}`,
      `HAPPIER_STACK_HANDY_MASTER_SECRET_FILE=${keyPath}`,
      '',
    ].join('\n'));
    const recovery = sourceSecret => ({
      sourceSecret,
      baseDir: temp,
      envPath: targetEnvPath,
      keyrings: [],
    });
    const readKey = async () => await readFile(keyPath, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    const waitFor = async predicate => {
      const deadline = Date.now() + 30_000;
      while (!await predicate()) {
        assert.ok(Date.now() < deadline, 'copy did not reach the expected database boundary');
        await delay(50);
      }
    };
    const { Client } = createRequire(join(serverDir, 'package.json'))('pg');
    const blocker = new Client({ connectionString: target.url });
    await blocker.connect();
    let first;
    let second;
    try {
      // Allow the admission reads, then hold the first copy at its first insert.
      await blocker.query('BEGIN; LOCK TABLE "Account" IN SHARE MODE');
      first = copy({ recovery: recovery('first-source-secret') }).catch(error => error);
      await waitFor(async () => await readKey() === 'first-source-secret\n');

      let contenderFinished = false;
      second = copy({ directory: otherDir, recovery: recovery('other-source-secret') })
        .catch(error => error).finally(() => { contenderFinished = true; });
      await waitFor(async () => contenderFinished || await readKey() === 'other-source-secret\n');
    } finally {
      await blocker.end();
      await Promise.all([first, second]);
    }

    try {
      assert.equal((await first).accounts, 1);
      assert.equal((await second).code, 'EMIGRATIONTARGETBUSY');
      assert.equal(await readKey(), 'first-source-secret\n');
      assert.equal(await target.sql('SELECT "id" FROM "Account" ORDER BY "id"'), 'account-id');
    } finally {
      await target.sql('TRUNCATE "Account" CASCADE');
    }
  });

  for (const [kind, link] of [
    ['primary Team', `UPDATE "Session" SET "primaryTeamId" = 'team-id' WHERE "id" = 'session-id';`],
    ['Team grant only', `INSERT INTO "SessionShare" ("id", "sessionId", "principalKind", "teamId", "effectiveAt", "updatedAt")
      VALUES ('team-grant-id', 'session-id', 'team', 'team-id', now(), now());`],
    ['Team Group grant only', `
      INSERT INTO "TeamGroup" ("id", "teamId", "name", "updatedAt") VALUES ('group-id', 'team-id', 'Group', now());
      INSERT INTO "SessionShare" ("id", "sessionId", "principalKind", "teamGroupId", "effectiveAt", "updatedAt")
        VALUES ('group-grant-id', 'session-id', 'group', 'group-id', now(), now());`],
  ]) await t.test(`refuses Sessions with ${kind} before publishing recovery or inserting any rows, even with force`, async () => {
    const directory = join(temp, `team-pglite-${kind}`);
    await cp(pgliteDbDir, directory, { recursive: true });
    await writeSource(`
      INSERT INTO "Team" ("id", "name", "externalSharingPolicy", "updatedAt")
        VALUES ('team-id', 'Team', 'disabled', now());
      ${link}
    `, directory);
    const envPath = join(directory, 'team-target-env');
    const keyPath = join(directory, 'team-target-master-secret');
    const originalEnv = [
      'HAPPIER_STACK_SERVER_COMPONENT=happier-server',
      `DATABASE_URL=${target.url}`,
      `HAPPIER_STACK_HANDY_MASTER_SECRET_FILE=${keyPath}`,
      '',
    ].join('\n');
    await writeFile(envPath, originalEnv);
    // A nontransactional sequence exposes an Account insert attempt even if the copy rolls back.
    await target.sql(`
      CREATE SEQUENCE copy_account_attempts;
      CREATE FUNCTION record_copy_account_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN PERFORM nextval('copy_account_attempts'); RETURN NEW; END
      $$;
      CREATE TRIGGER record_copy_account_attempt BEFORE INSERT ON "Account"
        FOR EACH ROW EXECUTE FUNCTION record_copy_account_attempt();
    `);
    try {
      const error = await copy({
        directory,
        force: true,
        recovery: { sourceSecret: 'team-source-secret', baseDir: temp, envPath, keyrings: [] },
      }).then(() => null, cause => cause);
      assert.equal(error?.code, 'EMIGRATIONTEAMSESSIONS', error?.message);
      assert.match(error.message, /Team-linked Sessions.*keep.*source stack/i);
      assert.equal(await target.sql('SELECT is_called FROM copy_account_attempts'), 'f');
      assert.equal(await counts(), '0|0|0|0|0');
      assert.equal(await readFile(envPath, 'utf8'), originalEnv);
      await assert.rejects(readFile(keyPath), { code: 'ENOENT' });
    } finally {
      await target.sql(`
        DROP TRIGGER record_copy_account_attempt ON "Account";
        DROP FUNCTION record_copy_account_attempt();
        DROP SEQUENCE copy_account_attempts;
        TRUNCATE "Account" CASCADE;
      `);
    }
  });

  await t.test('clears provenance FKs and copies the Session, Message, and envelope', async () => {
    await writeSource(`
      INSERT INTO "AccountApiToken" ("id", "accountId", "displayPrefix", "secretDigest", "label")
        VALUES ('token-id', 'account-id', 'fixture', 'fixture-digest', 'Fixture token');
      INSERT INTO "ManagedMachine" ("id", "homeId", "custodianAccountId", "admittedActionRequestId",
        "admittedInput", "launch", "retention", "wakeOnAcceptedMessage", "updatedAt")
        VALUES ('birth-id', 'home-id', 'account-id', 'request-id', '{}', '{}', '{}', false, now());
      UPDATE "Session" SET "createdByApiTokenId" = 'token-id', "managedCreationId" = 'birth-id'
        WHERE "id" = 'session-id';
    `);
    assert.deepEqual(await copy(), { accounts: 1, machines: 0, sessions: 1, accessKeys: 0, messages: 1 });
    assert.equal(await counts(), '1|1|1|0|0');
    assert.equal(await target.sql(`SELECT "createdByApiTokenId" IS NULL, "managedCreationId" IS NULL
      FROM "Session" WHERE "id" = 'session-id'`), 't|t');
    assert.equal(await target.sql(`SELECT (SELECT count(*) FROM "AccountApiToken"),
      (SELECT count(*) FROM "ManagedMachine")`), '0|0');
    assert.equal(await target.sql(`SELECT "content"->>'c' FROM "SessionMessage" WHERE "id" = 'message-id'`), 'YWJj');
    assert.equal(await target.sql(`SELECT encode("encryptedDataKey", 'hex') FROM "SessionDataKeyEnvelope"
      WHERE "sessionId" = 'session-id' AND "recipientAccountId" = 'account-id'`), '010203');
  });

  await t.test('rolls back earlier writes on a late failure and can safely retry', async () => {
    await target.sql(`TRUNCATE "Account" CASCADE;
      ALTER TABLE "SessionMessage" ADD CONSTRAINT "copy_regression_refusal" CHECK ("id" <> 'message-id')`);
    await writeSource(`
      INSERT INTO "Machine" ("id", "accountId", "metadata", "updatedAt")
        VALUES ('machine-id', 'account-id', '{}', now());
      INSERT INTO "AccessKey" ("id", "accountId", "machineId", "sessionId", "data", "updatedAt")
        VALUES ('access-key-id', 'account-id', 'machine-id', 'session-id', 'test-key', now());
    `);
    const error = await copy().then(() => null, cause => cause);
    assert.equal(await counts(), '0|0|0|0|0');
    assert.match(error?.message ?? '', /copy_regression_refusal/);
    await target.sql(`ALTER TABLE "SessionMessage" DROP CONSTRAINT "copy_regression_refusal"`);
    assert.deepEqual(await copy(), { accounts: 1, machines: 1, sessions: 1, accessKeys: 1, messages: 1 });
    assert.equal(await counts(), '1|1|1|1|1');
  });

  await t.test('reopens the migrated Account and transcript on a freshly started PostgreSQL server', async () => {
    await target.sql('TRUNCATE "Account" CASCADE');
    const stackDir = join(temp, 'stacks');
    const toStack = basename(temp).toLowerCase();
    const repoDir = join(serverDir, '../..');
    const fixtureEnv = {
      ...sanitizeStackTestRunnerEnv(process.env, { isolatedStackRoot: temp, repoDir }),
      DATABASE_URL: '',
      DIRECT_URL: '',
      REDIS_URL: '',
      HAPPIER_DB_CONTRACT_CONTAINER_ID: '',
      HAPPIER_STACK_STORAGE_DIR: stackDir,
      HAPPIER_STACK_ENV_FILE: join(stackDir, 'no-active-stack'),
      HAPPIER_FEATURE_AUTH_EMAIL_PASSWORD__ENABLED: 'true',
      GITHUB_CLIENT_ID: 'disposable-migration-client',
      GITHUB_CLIENT_SECRET: 'disposable-migration-client-secret',
      GITHUB_REDIRECT_URL: 'https://migration.example.test/v1/oauth/github/callback',
      HAPPIER_FEATURE_AUTH_OAUTH__KEYLESS_ENABLED: '1',
      HAPPIER_FEATURE_AUTH_OAUTH__KEYLESS_PROVIDERS: 'github',
      HAPPIER_FEATURE_AUTH_OAUTH__KEYLESS_AUTO_PROVISION: '0',
      HAPPIER_FEATURE_E2EE__KEYLESS_ACCOUNTS_ENABLED: '1',
      HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
      HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'e2ee',
      HAPPIER_CANONICAL_SERVER_URL: 'https://migration.example.test',
      HAPPIER_SERVER_IDENTITY_ID: 'srv_migration_test',
      AUTH_REQUIRED_LOGIN_PROVIDERS: '',
    };
    const masterSecret = 'disposable-migration-sign-in-fixture';
    const sourceStack = {
      HAPPIER_STACK_REPO_DIR: repoDir,
      HAPPIER_STACK_SERVER_COMPONENT: 'happier-server-light',
      HAPPIER_DB_PROVIDER: 'pglite',
      HAPPIER_SERVER_LIGHT_DATA_DIR: temp,
      HAPPIER_SERVER_LIGHT_DB_DIR: pgliteDbDir,
      HANDY_MASTER_SECRET: masterSecret,
      HAPPIER_SERVER_AUTH_KEYRING: JSON.stringify({ active: { id: 'auth-current', secret: 'auth-current-fixture-key' },
        previous: [{ id: 'auth-prior', secret: 'auth-prior-fixture-key' }] }),
      HAPPIER_SERVER_STORAGE_KEYRING: JSON.stringify({ active: { id: 'storage-current', secret: 'storage-current-fixture-key' },
        previous: [{ id: 'storage-prior', secret: 'storage-prior-fixture-key' }] }),
    };
    const destinationStack = {
      HAPPIER_STACK_REPO_DIR: repoDir,
      HAPPIER_STACK_SERVER_COMPONENT: 'happier-server',
      HAPPIER_STACK_MANAGED_INFRA: '0',
      HAPPIER_DB_PROVIDER: 'postgres',
      HAPPIER_FILES_BACKEND: 'local',
      HAPPIER_SERVER_LIGHT_DATA_DIR: join(temp, 'target-data'),
      DATABASE_URL: target.url,
      DIRECT_URL: target.url,
      HANDY_MASTER_SECRET: masterSecret,
    };
    const writeStack = async (name, env) => {
      const directory = join(stackDir, name);
      await mkdir(directory, { recursive: true });
      const envPath = join(directory, 'env');
      await writeFile(envPath, Object.entries(env).map(([key, value]) => `${key}=${value}\n`).join(''), { mode: 0o600 });
      return envPath;
    };
    await writeStack('light', sourceStack);
    const destinationEnvPath = await writeStack(toStack, destinationStack);
    const signIn = async (provider, stackEnv, baseUrl) => {
      const { code, stdout, stderr } = await runNodeCapture([
        'scripts/runTsx.mjs', '--tsconfig', './tsconfig.exec.json',
        'sources/testkit/migrationAccountSignIn.ts', provider, join(temp, 'auth-fixture-custody'),
        ...(baseUrl ? [baseUrl] : []),
      ], {
        cwd: serverDir,
        env: { ...fixtureEnv, ...stackEnv },
      });
      const failure = stderr.match(/^Migration sign-in fixture failed: \w+$/m)?.[0];
      assert.equal(code, 0, `${provider} sign-in fixture failed to run${failure ? ` (${failure})` : ''}`);
      const result = stdout.split('\n').find(line => line.startsWith('migration-sign-in '));
      assert.ok(result, `${provider} sign-in fixture did not produce a result`);
      return JSON.parse(result.slice('migration-sign-in '.length));
    };
    const source = await signIn('pglite', sourceStack);
    const password = { statusCode: 200, accountId: 'native-password-account' };
    const external = { statusCode: 200, accountId: 'external-identity-account' };
    const transcript = { statusCode: 200, messageId: 'migrated-password-message', text: 'Before migration' };
    assert.deepEqual(source.password, password);
    assert.deepEqual(source.external, external);
    assert.equal(source.keyed.statusCode, 200);
    assert.ok(source.keyed.accountId);
    assert.deepEqual(source.e2eePassword, source.keyed);
    assert.deepEqual(source.transcript, transcript);
    const migrate = () => runNodeCapture([join(import.meta.dirname, 'migrate.mjs'), 'light-to-server',
      '--from-stack=light', `--to-stack=${toStack}`, '--json'], { cwd: join(serverDir, '..', 'stack'), env: fixtureEnv });
    await writeStack('light', { ...sourceStack, HAPPIER_SERVER_STORAGE_KEYRING: '{unreadable' });
    const unreadable = await migrate();
    assert.equal(unreadable.code, 1);
    assert.match(unreadable.stderr, /HAPPIER_SERVER_STORAGE_KEYRING contains invalid JSON/);
    const afterRefusal = await readEnvObjectFromFile(destinationEnvPath);
    assert.equal(afterRefusal.HAPPIER_SERVER_AUTH_KEYRING, undefined);
    assert.equal(afterRefusal.HAPPIER_SERVER_STORAGE_KEYRING, undefined);
    assert.equal(await counts(), '0|0|0|0|0');

    await writeStack('light', sourceStack);
    await target.sql(`ALTER TABLE "SessionMessage" ADD CONSTRAINT "named_copy_rollback" CHECK ("id" <> 'migrated-encrypted-message')`);
    try {
      const rolledBack = await migrate();
      assert.equal(rolledBack.code, 1);
      assert.match(rolledBack.stderr, /named_copy_rollback/);
      assert.equal(await counts(), '0|0|0|0|0');
    } finally {
      await target.sql('ALTER TABLE "SessionMessage" DROP CONSTRAINT "named_copy_rollback"');
    }

    const migrated = await migrate();
    assert.equal(migrated.code, 0, migrated.stderr);
    assert.equal(JSON.parse(migrated.stdout).migrated.accounts, 4);
    const bootEnv = await readEnvObjectFromFile(destinationEnvPath);
    assert.ok(bootEnv.DATABASE_URL === target.url, 'The named target must retain its disposable database');
    await import('../../../packages/cli-common/registerSourceRuntime.mjs');
    const { startServerLight } = await import('../../../packages/tests/src/testkit/process/serverLight.ts');
    const full = await startServerLight({ testDir: join(temp, 'boot'), dbProvider: 'postgres',
      extraEnv: { ...fixtureEnv, ...bootEnv, HAPPIER_E2E_PROVIDER_USE_SERVER_SOURCE_ENTRYPOINT: '1' } });
    try {
      assert.ok(full.databaseUrl === target.url, 'The full server must reopen the migrated fixture');
      assert.deepEqual(await signIn('postgres', bootEnv, full.baseUrl), {
        password, keyed: source.keyed, e2eePassword: source.keyed, external, refresh: password, transcript,
        encryptedTranscript: { messageId: 'migrated-encrypted-message', text: 'Encrypted before migration' },
      });
    } finally {
      await full.stop();
    }
    assert.equal(await target.sql(`SELECT "accountId" FROM "AccountEmail" WHERE "normalizedEmail" = 'migration@example.test'`),
      'native-password-account');
    assert.equal(await target.sql(`SELECT "profile" IS NULL FROM "AccountIdentity" WHERE "providerUserId" = 'migration@example.test'`), 't');
    assert.equal(await target.sql(`SELECT bool_and("refreshCredentialHistory" IS NULL) FROM "AccountSignIn"
      WHERE "accountId" = 'external-identity-account'`), 't');
  });

  await t.test('a forced merge with a conflicting identity leaves the target unchanged', async () => {
    await target.sql(`
      TRUNCATE "Account" CASCADE;
      INSERT INTO "Account" ("id", "encryptionMode", "updatedAt") VALUES ('target-account', 'plain', now());
      INSERT INTO "AccountIdentity" ("id", "accountId", "provider", "providerUserId", "updatedAt")
      VALUES ('target-identity', 'target-account', 'email', 'migration@example.test', now());
    `);
    const sourceSecret = 'disposable-migration-sign-in-fixture';
    const envPath = join(temp, 'auth-merge-target-env');
    await writeFile(envPath, [
      'HAPPIER_STACK_SERVER_COMPONENT=happier-server',
      `DATABASE_URL=${target.url}`,
      `HANDY_MASTER_SECRET=${sourceSecret}`,
      '',
    ].join('\n'));
    await assert.rejects(copy({ force: true, recovery: { sourceSecret, baseDir: temp, envPath, keyrings: [] } }),
      /account sign-in|AccountIdentity/i);
    assert.equal(await target.sql('SELECT "id" FROM "Account"'), 'target-account');
    assert.equal(await target.sql('SELECT "accountId" FROM "AccountIdentity"'), 'target-account');
  });

  await t.test('a forced merge cannot give a different keyed Account ownership of copied Sessions', async () => {
    await target.sql(`
      TRUNCATE "Account" CASCADE;
      INSERT INTO "Account" ("id", "publicKey", "updatedAt") VALUES ('account-id', 'different-key', now());
    `);
    const sourceSecret = 'disposable-migration-sign-in-fixture';
    const envPath = join(temp, 'keyed-merge-target-env');
    await writeFile(envPath, [
      'HAPPIER_STACK_SERVER_COMPONENT=happier-server',
      `DATABASE_URL=${target.url}`,
      `HANDY_MASTER_SECRET=${sourceSecret}`,
      '',
    ].join('\n'));
    await assert.rejects(copy({ force: true, recovery: { sourceSecret, baseDir: temp, envPath, keyrings: [] } }),
      { code: 'EMIGRATIONAUTHCONFLICT' });
    assert.equal(await target.sql('SELECT "publicKey" FROM "Account" WHERE "id" = \'account-id\''), 'different-key');
    assert.equal(await target.sql('SELECT count(*) FROM "Session"'), '0');
  });
});

test('named migration preserves recovery proofs for the original Home and refuses a different Home', {
  skip: process.env.HAPPIER_STACK_RUN_REAL_INTEGRATION_TESTS !== '1',
}, async t => {
  const temp = await mkdtemp(join(tmpdir(), 'happier-migration-home-identity-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const repoDir = join(serverDir, '../..');
  const stackDir = join(temp, 'stacks');
  const env = {
    ...sanitizeStackTestRunnerEnv(process.env, { isolatedStackRoot: temp, repoDir }),
    HAPPIER_STACK_STORAGE_DIR: stackDir,
    HAPPIER_STACK_ENV_FILE: join(stackDir, 'no-active-stack'),
    HAPPIER_SERVER_IDENTITY_ID: '',
    HAPPIER_STACK_SHARED_DB_SOURCE_STACK: '',
    DATABASE_URL: '',
    DIRECT_URL: '',
    REDIS_URL: '',
    HAPPIER_DB_CONTRACT_CONTAINER_ID: '',
    HAPPIER_E2E_PROVIDER_USE_SERVER_SOURCE_ENTRYPOINT: '1',
    HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'e2ee',
    HANDY_MASTER_SECRET: 'disposable-migration-home-identity',
    AUTH_REQUIRED_LOGIN_PROVIDERS: '',
  };
  await import('../../../packages/cli-common/registerSourceRuntime.mjs');
  const { startServerLight } = await import('../../../packages/tests/src/testkit/process/serverLight.ts');
  const { createMigrationHomeAccount, readMigrationHomeIdentity, reopenMigrationHomeAccount } =
    await import('../../server/sources/testkit/migrationHomeIdentity.ts');
  const sourceKeyring = JSON.stringify({ active: { id: 'auth-current', secret: 'auth-current-fixture-key' } });
  const light = await startServerLight({ testDir: join(temp, 'light'), dbProvider: 'pglite',
    extraEnv: { ...env, HAPPIER_SERVER_AUTH_KEYRING: sourceKeyring } });
  let account;
  try {
    account = await createMigrationHomeAccount(light.baseUrl);
    assert.equal(await readMigrationHomeIdentity(light.baseUrl), account.scope.homeId);
    await reopenMigrationHomeAccount(light.baseUrl, account);
  } finally {
    await light.stop();
  }

  const writeStack = async (name, config) => {
    const directory = join(stackDir, name);
    await mkdir(directory, { recursive: true });
    const path = join(directory, 'env');
    await writeFile(path, Object.entries({
      HAPPIER_STACK_REPO_DIR: repoDir,
      HANDY_MASTER_SECRET: env.HANDY_MASTER_SECRET,
      ...config,
    }).map(([key, value]) => `${key}=${value}\n`).join(''), { mode: 0o600 });
    return path;
  };
  await writeStack('light', {
    HAPPIER_STACK_SERVER_COMPONENT: 'happier-server-light',
    HAPPIER_DB_PROVIDER: 'pglite',
    HAPPIER_SERVER_LIGHT_DATA_DIR: light.dataDir,
    HAPPIER_SERVER_AUTH_KEYRING: sourceKeyring,
  });
  const destinationConfig = target => ({
    HAPPIER_STACK_SERVER_COMPONENT: 'happier-server',
    HAPPIER_STACK_MANAGED_INFRA: '0',
    HAPPIER_DB_PROVIDER: 'postgres',
    HAPPIER_FILES_BACKEND: 'local',
    DATABASE_URL: target.url,
    DIRECT_URL: target.url,
  });
  const migrate = (target, flags = []) => runNodeCapture([
    '--conditions=happier-source', '--import', join(repoDir, 'packages/cli-common/registerSourceRuntime.mjs'),
    join(import.meta.dirname, 'migrate.mjs'), 'light-to-server',
    '--from-stack=light', `--to-stack=${target}`, '--json', ...flags,
  ], { cwd: join(serverDir, '..', 'stack'), env });
  const bootTarget = (name, config) => startServerLight({
    testDir: join(temp, name), dbProvider: 'postgres', extraEnv: { ...env, ...config },
  });

  await t.test('fresh destination boots as the source Home and reopens current recipient and signed history', async () => {
    const target = await startDisposablePostgres(t);
    const envPath = await writeStack('fresh-target', destinationConfig(target));
    const migrated = await migrate('fresh-target');
    assert.equal(migrated.code, 0, migrated.stderr);
    assert.equal(JSON.parse(migrated.stdout).migrated.accounts, 1);
    const full = await bootTarget('fresh-target', await readEnvObjectFromFile(envPath));
    try {
      assert.equal(full.databaseUrl, target.url);
      await reopenMigrationHomeAccount(full.baseUrl, account);
      assert.equal(await readMigrationHomeIdentity(full.baseUrl), account.scope.homeId);
    } finally {
      await full.stop();
    }
  });

  await t.test('an independently booted destination keeps its own identity and refuses before publication', async () => {
    const target = await startDisposablePostgres(t);
    const config = destinationConfig(target);
    const envPath = await writeStack('wrong-target', config);
    const before = await readFile(envPath, 'utf8');
    const full = await bootTarget('wrong-target', config);
    let wrongHome;
    try {
      wrongHome = await readMigrationHomeIdentity(full.baseUrl);
      assert.notEqual(wrongHome, account.scope.homeId);
    } finally {
      await full.stop();
    }
    const denied = await migrate('wrong-target', ['--force']);
    assert.equal(denied.code, 1, 'A successful copy into the independently booted Home would strand Account proofs');
    assert.match(denied.stderr, /different Home identity/i);
    assert.equal(await readFile(envPath, 'utf8'), before);
    assert.equal(await target.sql('SELECT count(*) FROM "Account"'), '0');
    const reopened = await bootTarget('wrong-target', config);
    try {
      assert.equal(await readMigrationHomeIdentity(reopened.baseUrl), wrongHome);
    } finally {
      await reopened.stop();
    }
  });
});
