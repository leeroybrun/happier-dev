import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { compiledWebVadFixture, prepareWebVadDependencyFixture, webVadModelFixture } from '../../../apps/stack/scripts/testkit/core/web_vad_dependency_fixture.mjs';
import cliDistBuildManifest from '../cliDistBuildManifest.cjs';
test('CLI dist manifests validate closures beyond five thousand runtime modules', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'happier-cli-large-dist-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const entrypoint = join(root, 'index.mjs');
  const dependencies = Array.from({ length: 5_000 }, (_, index) => `chunk-${index}.mjs`);
  for (const dependency of dependencies) {
    writeFileSync(join(root, dependency), 'export {};\n');
  }
  writeFileSync(entrypoint, dependencies.map((dependency) => `import "./${dependency}";\n`).join(''));

  const { manifest } = cliDistBuildManifest.writeCliDistBuildManifest(entrypoint);
  assert.equal(manifest.fileCount, dependencies.length + 1);
  const verified = cliDistBuildManifest.readCliDistBuildManifest(entrypoint);
  assert.equal(verified.ok, true);
  assert.deepEqual(verified.manifest, manifest);
  assert.equal(cliDistBuildManifest.readCliDistClosure(entrypoint, { maxFiles: 5_000 }).reason,
    'closure_limit_exceeded:5000');
  assert.equal(cliDistBuildManifest.readCliDistClosure(entrypoint, { maxFiles: manifest.fileCount }).ok, true);
});

test('CLI dist dependency extraction ignores generated module source after a regular expression literal', () => {
  const emittedScaffoldChunk = String.raw`
const quotePattern = /["']/;
const generatedPluginSource = [
  "import { createSessionAgentRuntime } from './agent/sessionAgent.js';",
].join('\n');
export { generatedPluginSource, quotePattern };
`;

  assert.deepEqual(
    cliDistBuildManifest.extractRelativeModuleSpecifiers(emittedScaffoldChunk),
    [],
  );
  assert.deepEqual(
    cliDistBuildManifest.extractRelativeModuleSpecifiers(
      `${emittedScaffoldChunk}\nimport './real-runtime-module.js';\n`,
    ),
    ['./real-runtime-module.js'],
  );
});

const SERVER_PRISMA_QUERY_COMPILER_FIXTURE = 'query_compiler_fast_bg.wasm-base64.js';

/** Prisma 7 generated clients: the embedded query compiler a staged client must carry. */
function writeServerPrismaClientFixtures({
  sqliteClientDir,
  mysqlClientDir,
  postgresClientDir,
  providers = ['sqlite'],
}) {
  if (providers.includes('sqlite') && sqliteClientDir) {
    writeFileSync(join(sqliteClientDir, SERVER_PRISMA_QUERY_COMPILER_FIXTURE), 'sqlite-compiler\n', 'utf8');
  }
  if (providers.includes('mysql') && mysqlClientDir) {
    writeFileSync(join(mysqlClientDir, SERVER_PRISMA_QUERY_COMPILER_FIXTURE), 'mysql-compiler\n', 'utf8');
  }
  if (postgresClientDir) {
    writeFileSync(join(postgresClientDir, SERVER_PRISMA_QUERY_COMPILER_FIXTURE), 'postgres-compiler\n', 'utf8');
  }
}

/**
 * The server's real Prisma install-layout and migration-schema owners, an installed
 * `@prisma/client` (with its runtime-utils dependency), the 6.19.2 migration CLI alias and
 * provider-only datasource blocks for any migration schema the fixture declared.
 */
function writeServerPrismaInstallFixture(repoRoot) {
  const realServerScripts = join(import.meta.dirname, '..', '..', '..', 'apps', 'server', 'scripts');
  const serverScripts = join(repoRoot, 'apps', 'server', 'scripts');
  mkdirSync(join(serverScripts, 'runtime'), { recursive: true });
  writeFileSync(join(serverScripts, 'prismaInstallLayout.mjs'), readFileSync(join(realServerScripts, 'prismaInstallLayout.mjs')));
  writeFileSync(
    join(serverScripts, 'runtime', 'prepareFullRuntimeMigrationSchema.mjs'),
    readFileSync(join(realServerScripts, 'runtime', 'prepareFullRuntimeMigrationSchema.mjs')),
  );
  const serverPackageJson = join(repoRoot, 'apps', 'server', 'package.json');
  if (!existsSync(serverPackageJson)) writeFileSync(serverPackageJson, '{"name":"@happier-dev/server"}\n', 'utf8');
  const clientDir = join(repoRoot, 'node_modules', '@prisma', 'client');
  mkdirSync(clientDir, { recursive: true });
  writeFileSync(join(clientDir, 'package.json'), JSON.stringify({
    name: '@prisma/client',
    dependencies: { '@prisma/client-runtime-utils': '7.10.1' },
  }), 'utf8');
  const runtimeUtilsDir = join(repoRoot, 'node_modules', '@prisma', 'client-runtime-utils');
  mkdirSync(runtimeUtilsDir, { recursive: true });
  writeFileSync(join(runtimeUtilsDir, 'package.json'), '{"name":"@prisma/client-runtime-utils"}\n', 'utf8');
  const migrationCliBuild = join(repoRoot, 'node_modules', 'prisma-migrate-cli', 'build');
  mkdirSync(migrationCliBuild, { recursive: true });
  writeFileSync(join(migrationCliBuild, '..', 'package.json'), '{"name":"prisma","version":"6.19.2"}\n', 'utf8');
  writeFileSync(join(migrationCliBuild, 'prisma_schema_build_bg.wasm'), 'schema wasm\n', 'utf8');
  mkdirSync(join(repoRoot, 'node_modules', 'node-fetch-native', 'dist'), { recursive: true });
  writeFileSync(join(repoRoot, 'node_modules', 'node-fetch-native', 'dist', 'proxy-stub.mjs'), 'export {};\n', 'utf8');
  for (const [path, provider] of [
    [join(repoRoot, 'apps', 'server', 'prisma', 'schema.prisma'), 'postgresql'],
    [join(repoRoot, 'apps', 'server', 'prisma', 'mysql', 'schema.prisma'), 'mysql'],
  ]) {
    if (existsSync(path)) writeFileSync(path, `datasource db {\n    provider = "${provider}"\n}\n`, 'utf8');
  }
}

function writeServerSharpRuntimeFixture({ repoRoot, platform = 'linux', arch = 'x64' }) {
  const packagePlatform = platform === 'windows' ? 'win32' : platform;
  const sharpDir = join(repoRoot, 'node_modules', 'sharp');
  const sharpPlatformDir = join(repoRoot, 'node_modules', '@img', `sharp-${packagePlatform}-${arch}`);
  const sharpLibvipsDir = join(repoRoot, 'node_modules', '@img', `sharp-libvips-${packagePlatform}-${arch}`);
  mkdirSync(sharpDir, { recursive: true });
  mkdirSync(sharpPlatformDir, { recursive: true });
  writeFileSync(
    join(sharpDir, 'package.json'),
    JSON.stringify({ name: 'sharp', version: '0.0.0', dependencies: {} }),
    'utf8',
  );
  writeFileSync(join(sharpDir, 'index.js'), 'module.exports = {};\n', 'utf8');
  writeFileSync(
    join(sharpPlatformDir, 'package.json'),
    JSON.stringify({ name: `@img/sharp-${packagePlatform}-${arch}`, os: [packagePlatform], cpu: [arch], dependencies: {} }),
    'utf8',
  );
  writeFileSync(join(sharpPlatformDir, 'binding.node'), 'sharp binding\n', 'utf8');
  if (platform !== 'windows') {
    mkdirSync(sharpLibvipsDir, { recursive: true });
    writeFileSync(
      join(sharpLibvipsDir, 'package.json'),
      JSON.stringify({ name: `@img/sharp-libvips-${packagePlatform}-${arch}`, os: [packagePlatform], cpu: [arch], dependencies: {} }),
      'utf8',
    );
    writeFileSync(join(sharpLibvipsDir, 'libvips.so'), 'libvips\n', 'utf8');
  }
}

function writeIrohNativeRuntimeFixture(repoRoot) {
  const packageDir = join(repoRoot, 'packages', 'iroh-native');
  for (const dir of ['dist', 'scripts']) {
    mkdirSync(join(packageDir, dir), { recursive: true });
    writeFileSync(join(packageDir, dir, 'fixture.mjs'), 'export {}\n', 'utf8');
  }
  writeFileSync(
    join(packageDir, 'package.json'),
    JSON.stringify({ name: '@happier-dev/iroh-native', version: '0.0.0', type: 'module' }),
    'utf8',
  );
}

function writeServerPackagedMigrationFixtures({ repoRoot, targetKey = 'linux-x64', schemaEngineName = 'schema-engine-debian-openssl-3.0.x' }) {
  const serverRoot = join(repoRoot, 'apps', 'server');
  for (const dir of [
    join(serverRoot, 'scripts', 'runtime'),
    join(serverRoot, 'prisma', 'migrations'),
    join(serverRoot, 'prisma', 'mysql', 'migrations'),
    join(serverRoot, 'generated', 'runtime-migration-engines', targetKey),
    join(repoRoot, 'node_modules', 'prisma', 'build'),
  ]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(serverRoot, 'scripts', 'runtime', 'migrateFullRuntime.ts'), 'export {};\n');
  writeFileSync(join(serverRoot, 'prisma', 'schema.prisma'), '// postgres\n');
  writeFileSync(join(serverRoot, 'prisma', 'migrations', 'migration_lock.toml'), 'provider = "postgresql"\n');
  writeFileSync(join(serverRoot, 'prisma', 'mysql', 'schema.prisma'), '// mysql\n');
  writeFileSync(join(serverRoot, 'prisma', 'mysql', 'migrations', 'migration_lock.toml'), 'provider = "mysql"\n');
  writeFileSync(join(serverRoot, 'generated', 'runtime-migration-engines', targetKey, schemaEngineName), 'schema engine\n');
  writeFileSync(join(repoRoot, 'node_modules', 'prisma', 'build', 'prisma_schema_build_bg.wasm'), 'schema wasm\n');
}

test('resolveCurrentBinaryTarget maps the current platform to a supported binary target', async () => {
  const artifacts = await import('../dist/componentArtifacts/index.js');
  assert.equal(typeof artifacts.resolveCurrentBinaryTarget, 'function');

  const linux = artifacts.resolveCurrentBinaryTarget({
    availableTargets: artifacts.CLI_BINARY_TARGETS,
    platform: 'linux',
    arch: 'x64',
  });
  assert.deepEqual(linux, {
    bunTarget: 'bun-linux-x64-baseline',
    os: 'linux',
    arch: 'x64',
    exeExt: '',
  });

  const windows = artifacts.resolveCurrentBinaryTarget({
    availableTargets: artifacts.CLI_BINARY_TARGETS,
    platform: 'win32',
    arch: 'x64',
  });
  assert.deepEqual(windows, {
    bunTarget: 'bun-windows-x64',
    os: 'windows',
    arch: 'x64',
    exeExt: '.exe',
  });
});

test('resolvePrismaSchemaEngineTarget covers every released server binary target', async () => {
  const artifacts = await import('../dist/componentArtifacts/index.js');
  assert.deepEqual(
    artifacts.SERVER_BINARY_TARGETS.map((target) => [
      `${target.os}-${target.arch}`,
      artifacts.resolvePrismaSchemaEngineTarget(target).binaryTarget,
      artifacts.resolveExecutableName({ baseName: 'happier-server-migrate', target }),
    ]),
    [
      ['linux-x64', 'debian-openssl-3.0.x', 'happier-server-migrate'],
      ['linux-arm64', 'linux-arm64-openssl-3.0.x', 'happier-server-migrate'],
      ['darwin-x64', 'darwin', 'happier-server-migrate'],
      ['darwin-arm64', 'darwin-arm64', 'happier-server-migrate'],
      ['windows-x64', 'windows', 'happier-server-migrate.exe'],
    ],
  );
});

test('commandExists does not execute shell metacharacters on Unix', async () => {
  if (process.platform === 'win32') return;

  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-command-exists-'));
  try {
    const probePath = join(tempRoot, 'probe');
    const artifacts = await import('../dist/componentArtifacts/index.js');
    assert.equal(artifacts.commandExists(`missing-command; touch ${JSON.stringify(probePath)}`), false);
    assert.equal(existsSync(probePath), false);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('resolveRequestedServerDbProviders accepts canonical pipe-delimited provider values', async () => {
  const artifacts = await import('../dist/componentArtifacts/index.js');

  assert.deepEqual(
    artifacts.resolveRequestedServerDbProviders('pglite|sqlite|mysql'),
    ['sqlite', 'mysql'],
  );
  assert.deepEqual(
    artifacts.resolveRequestedServerDbProviders('postgres|mysql'),
    ['mysql'],
  );
  assert.throws(
    () => artifacts.resolveRequestedServerDbProviders('postgres|unknown'),
    /unsupported HAPPIER_BUILD_DB_PROVIDERS token/i,
  );
});

test('buildServerBinaryArtifactPayload stages and finalizes self-contained runtime sidecars', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-server-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const serverSourcesDir = join(repoRoot, 'apps', 'server', 'sources');
    const uiDistDir = join(repoRoot, 'apps', 'ui', 'dist');
    const sqliteClientDir = join(repoRoot, 'apps', 'server', 'generated', 'sqlite-client');
    const mysqlClientDir = join(repoRoot, 'apps', 'server', 'generated', 'mysql-client');
    const sqliteMigrationsDir = join(repoRoot, 'apps', 'server', 'prisma', 'sqlite', 'migrations');
    const postgresClientDir = join(repoRoot, 'node_modules', '.prisma', 'client');
    const prismaClientPackageDir = join(repoRoot, 'node_modules', '@prisma', 'client');
    const sharpDir = join(repoRoot, 'node_modules', 'sharp');
    const sharpLinuxX64Dir = join(repoRoot, 'node_modules', '@img', 'sharp-linux-x64');
    const sharpLibvipsLinuxX64Dir = join(repoRoot, 'node_modules', '@img', 'sharp-libvips-linux-x64');
    const serverRuntimeScriptsDir = join(repoRoot, 'apps', 'server', 'scripts', 'runtime');
    const runtimeMigrationEngineDir = join(repoRoot, 'apps', 'server', 'generated', 'runtime-migration-engines', 'linux-x64');
    const postgresMigrationsDir = join(repoRoot, 'apps', 'server', 'prisma', 'migrations');
    const mysqlMigrationsDir = join(repoRoot, 'apps', 'server', 'prisma', 'mysql', 'migrations');
    const prismaBuildDir = join(repoRoot, 'node_modules', 'prisma', 'build');

    mkdirSync(serverSourcesDir, { recursive: true });
    mkdirSync(uiDistDir, { recursive: true });
    mkdirSync(sqliteClientDir, { recursive: true });
    mkdirSync(mysqlClientDir, { recursive: true });
    mkdirSync(sqliteMigrationsDir, { recursive: true });
    mkdirSync(postgresClientDir, { recursive: true });
    mkdirSync(prismaClientPackageDir, { recursive: true });
    mkdirSync(sharpDir, { recursive: true });
    mkdirSync(sharpLinuxX64Dir, { recursive: true });
    mkdirSync(sharpLibvipsLinuxX64Dir, { recursive: true });
    mkdirSync(serverRuntimeScriptsDir, { recursive: true });
    mkdirSync(runtimeMigrationEngineDir, { recursive: true });
    mkdirSync(postgresMigrationsDir, { recursive: true });
    mkdirSync(mysqlMigrationsDir, { recursive: true });
    mkdirSync(prismaBuildDir, { recursive: true });

    writeFileSync(join(serverSourcesDir, 'main.light.ts'), 'export {};\n', 'utf8');
    writeFileSync(join(serverRuntimeScriptsDir, 'migrateFullRuntime.ts'), 'export {};\n', 'utf8');
    writeFileSync(join(uiDistDir, 'index.html'), '<html>ui</html>\n', 'utf8');
    writeFileSync(join(sqliteClientDir, 'schema.prisma'), '// sqlite\n', 'utf8');
    writeFileSync(join(mysqlClientDir, 'schema.prisma'), '// mysql\n', 'utf8');
    writeFileSync(join(sqliteMigrationsDir, 'migration.sql'), '-- sql\n', 'utf8');
    writeFileSync(join(repoRoot, 'apps', 'server', 'prisma', 'schema.prisma'), '// postgres\n', 'utf8');
    writeFileSync(join(postgresMigrationsDir, 'migration_lock.toml'), 'provider = "postgresql"\n', 'utf8');
    writeFileSync(join(repoRoot, 'apps', 'server', 'prisma', 'mysql', 'schema.prisma'), '// mysql\n', 'utf8');
    writeFileSync(join(mysqlMigrationsDir, 'migration_lock.toml'), 'provider = "mysql"\n', 'utf8');
    writeFileSync(join(runtimeMigrationEngineDir, 'schema-engine-debian-openssl-3.0.x'), 'schema engine\n', 'utf8');
    writeFileSync(join(prismaBuildDir, 'prisma_schema_build_bg.wasm'), 'schema wasm\n', 'utf8');
    writeServerPrismaClientFixtures({
      sqliteClientDir,
      mysqlClientDir,
      postgresClientDir,
      providers: ['sqlite', 'mysql'],
    });
    writeFileSync(join(prismaClientPackageDir, 'index.js'), 'module.exports = { PrismaClient: class PrismaClient {} };\n', 'utf8');
    writeFileSync(join(sharpDir, 'package.json'), JSON.stringify({ name: 'sharp', version: '0.0.0', dependencies: {} }), 'utf8');
    writeFileSync(join(sharpDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(sharpLinuxX64Dir, 'package.json'),
      JSON.stringify({ name: '@img/sharp-linux-x64', os: ['linux'], cpu: ['x64'], dependencies: {} }),
      'utf8',
    );
    writeFileSync(join(sharpLinuxX64Dir, 'binding.node'), 'sharp binding\n', 'utf8');
    writeFileSync(
      join(sharpLibvipsLinuxX64Dir, 'package.json'),
      JSON.stringify({ name: '@img/sharp-libvips-linux-x64', os: ['linux'], cpu: ['x64'], dependencies: {} }),
      'utf8',
    );
    writeFileSync(join(sharpLibvipsLinuxX64Dir, 'libvips.so'), 'libvips\n', 'utf8');
    writeIrohNativeRuntimeFixture(repoRoot);
    writeServerPrismaInstallFixture(repoRoot);
    if (process.platform !== 'win32') {
      const externalBinTarget = join(tempRoot, 'external-server-bin-target.js');
      const nestedBinDir = join(prismaClientPackageDir, 'node_modules', '.bin');
      writeFileSync(externalBinTarget, 'console.log("external server bin target");\n', 'utf8');
      mkdirSync(nestedBinDir, { recursive: true });
      symlinkSync(externalBinTarget, join(nestedBinDir, 'external-server-bin'));
    }

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const compileCalls = [];
    const runCalls = [];
    const result = await artifacts.buildServerBinaryArtifactPayload({
      repoRoot,
      // Fixture repositories carry no server face list (staged from apps/server in real builds).
      readPublicProfileAssetFiles: async () => [],
      payloadDir,
      uiWebDistPath: uiDistDir,
      serverComponent: 'happier-server-light',
      entrypoint: join(serverSourcesDir, 'main.light.ts'),
      buildDbProviders: 'all',
      target: artifacts.resolveCurrentBinaryTarget({
        availableTargets: artifacts.SERVER_BINARY_TARGETS,
        platform: 'linux',
        arch: 'x64',
      }),
      commandProbe: () => true,
      runCommand: (cmd, args) => {
        runCalls.push({ cmd, args });
      },
      compileBinary: async ({ outfile }) => {
        compileCalls.push(outfile);
        writeFileSync(outfile, '#!/bin/sh\necho happier-server\n', 'utf8');
        if (process.platform !== 'win32' && outfile.endsWith('happier-server')) {
          const runtimeAssetsDir = join(payloadDir, 'runtime-assets');
          const runtimeLinksDir = join(payloadDir, 'runtime-links');
          mkdirSync(runtimeAssetsDir, { recursive: true });
          mkdirSync(runtimeLinksDir, { recursive: true });
          writeFileSync(join(runtimeAssetsDir, 'inside.txt'), 'inside\n', 'utf8');
          symlinkSync(join('..', 'runtime-assets', 'inside.txt'), join(runtimeLinksDir, 'internal-link'));
        }
      },
      compilePrismaBinary: async ({ outfile }) => writeFileSync(outfile, 'prisma migrate\n', 'utf8'),
    });

    assert.equal(result.executableName, 'happier-server');
    assert.equal(result.entrypoint, 'happier-server');
    assert.equal(result.migrationEntrypoint, 'happier-server-migrate');
    assert.equal(compileCalls.length, 2);
    assert.deepEqual(runCalls, [
      {
        cmd: 'pnpm',
        args: ['--dir', 'apps/server', '--silent', 'run', 'generate:providers'],
      },
      {
        cmd: process.execPath,
        args: [
          'apps/server/scripts/runtime/prepareFullRuntimeMigrationEngine.mjs',
          '--binary-target',
          'debian-openssl-3.0.x',
          '--out-dir',
          runtimeMigrationEngineDir,
        ],
      },
    ]);
    assert.equal(readFileSync(join(payloadDir, 'happier-server'), 'utf8'), '#!/bin/sh\necho happier-server\n');
    assert.equal(readFileSync(join(payloadDir, 'generated', 'sqlite-client', 'schema.prisma'), 'utf8'), '// sqlite\n');
    assert.equal(readFileSync(join(payloadDir, 'generated', 'mysql-client', 'schema.prisma'), 'utf8'), '// mysql\n');
    assert.equal(readFileSync(join(payloadDir, 'prisma', 'sqlite', 'migrations', 'migration.sql'), 'utf8'), '-- sql\n');
    assert.equal(existsSync(join(payloadDir, 'happier-server-migrate')), true);
    assert.equal(existsSync(join(payloadDir, 'prisma', 'schema.prisma')), true);
    assert.equal(readFileSync(join(payloadDir, 'ui-web', 'current', 'index.html'), 'utf8'), '<html>ui</html>\n');
    assert.equal(
      readFileSync(join(payloadDir, 'node_modules', '.prisma', 'client', SERVER_PRISMA_QUERY_COMPILER_FIXTURE), 'utf8'),
      'postgres-compiler\n',
    );
    assert.equal(
      readFileSync(join(payloadDir, 'node_modules', '@prisma', 'client', 'index.js'), 'utf8'),
      'module.exports = { PrismaClient: class PrismaClient {} };\n'
    );
    if (process.platform !== 'win32') {
      assert.equal(readFileSync(join(payloadDir, 'runtime-links', 'internal-link'), 'utf8'), 'inside\n');
      assert.equal(
        existsSync(join(payloadDir, 'node_modules', '@prisma', 'client', 'node_modules', '.bin')),
        false,
        'the completed server payload must not retain nested package-manager shims',
      );
      const externalRuntimeTarget = join(tempRoot, 'external-server-runtime-target.js');
      writeFileSync(externalRuntimeTarget, 'console.log("external server runtime target");\n', 'utf8');
      for (const [linkName, linkTarget] of [
        ['absolute-link', externalRuntimeTarget],
        ['escaping-relative-link', join('..', '..', 'external-server-runtime-target.js')],
      ]) {
        await assert.rejects(
          artifacts.buildServerBinaryArtifactPayload({
            repoRoot,
            // Fixture repositories carry no server face list (staged from apps/server in real builds).
            readPublicProfileAssetFiles: async () => [],
            payloadDir,
            uiWebDistPath: uiDistDir,
            entrypoint: join(serverSourcesDir, 'main.light.ts'),
            buildDbProviders: 'all',
            target: artifacts.resolveCurrentBinaryTarget({
              availableTargets: artifacts.SERVER_BINARY_TARGETS,
              platform: 'linux',
              arch: 'x64',
            }),
            commandProbe: () => true,
            runCommand: () => {},
            compilePrismaBinary: async ({ outfile }) => writeFileSync(outfile, 'prisma migrate\n', 'utf8'),
            compileBinary: async ({ outfile }) => {
              writeFileSync(outfile, '#!/bin/sh\necho happier-server\n', 'utf8');
              if (!outfile.endsWith('happier-server')) return;
              const runtimeLinksDir = join(payloadDir, 'runtime-links');
              mkdirSync(runtimeLinksDir, { recursive: true });
              symlinkSync(linkTarget, join(runtimeLinksDir, linkName));
            },
          }),
          /runtime payload symlink escapes the artifact/i,
        );
      }
    }
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('buildServerBinaryArtifactPayload builds managed server code without UI or stable sidecars', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-server-code-only-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const serverSourcesDir = join(repoRoot, 'apps', 'server', 'sources');
    mkdirSync(serverSourcesDir, { recursive: true });
    mkdirSync(join(repoRoot, 'apps', 'server', 'scripts', 'runtime'), { recursive: true });
    writeFileSync(join(serverSourcesDir, 'main.light.ts'), 'export {};\n', 'utf8');
    writeFileSync(join(repoRoot, 'apps', 'server', 'scripts', 'runtime', 'migrateFullRuntime.ts'), 'export {};\n', 'utf8');

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const runCalls = [];
    await artifacts.buildServerBinaryArtifactPayload({
      repoRoot,
      // Fixture repositories carry no server face list (staged from apps/server in real builds).
      readPublicProfileAssetFiles: async () => [],
      payloadDir,
      includeRuntimeSupport: false,
      serverComponent: 'happier-server-light',
      entrypoint: join(serverSourcesDir, 'main.light.ts'),
      target: artifacts.resolveCurrentBinaryTarget({
        availableTargets: artifacts.SERVER_BINARY_TARGETS,
        platform: 'linux',
        arch: 'x64',
      }),
      commandProbe: () => true,
      runCommand: (cmd, args) => runCalls.push({ cmd, args }),
      compileBinary: async ({ outfile }) => writeFileSync(outfile, '#!/bin/sh\necho happier-server\n', 'utf8'),
    });

    assert.deepEqual(runCalls, []);
    assert.equal(existsSync(join(payloadDir, 'happier-server')), true);
    assert.equal(existsSync(join(payloadDir, 'happier-server-migrate')), true);
    assert.equal(existsSync(join(payloadDir, 'ui-web')), false);
    assert.equal(existsSync(join(payloadDir, 'generated')), false);
    assert.equal(existsSync(join(payloadDir, 'node_modules')), false);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('buildServerRuntimeSupportPayload keeps provider migration runtime in support for every preset', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-server-full-support-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const postgresClientDir = join(repoRoot, 'node_modules', '.prisma', 'client');
    const mysqlClientDir = join(repoRoot, 'apps', 'server', 'generated', 'mysql-client');
    const runtimeDir = join(repoRoot, 'apps', 'server', 'generated', 'runtime');
    for (const dir of [postgresClientDir, mysqlClientDir, runtimeDir]) {
      mkdirSync(dir, { recursive: true });
    }
    writeFileSync(join(postgresClientDir, SERVER_PRISMA_QUERY_COMPILER_FIXTURE), 'postgres compiler\n', 'utf8');
    writeFileSync(join(mysqlClientDir, SERVER_PRISMA_QUERY_COMPILER_FIXTURE), 'mysql compiler\n', 'utf8');
    writeFileSync(join(runtimeDir, 'schema-engine'), 'schema engine\n', 'utf8');
    writeFileSync(join(runtimeDir, 'prisma_schema_build_bg.wasm'), 'schema wasm\n', 'utf8');

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const target = artifacts.resolveCurrentBinaryTarget({
      availableTargets: artifacts.SERVER_BINARY_TARGETS,
      platform: 'linux',
      arch: 'x64',
    });
    await artifacts.buildServerRuntimeSupportPayload({
      repoRoot,
      payloadDir,
      entries: [
        { sourcePath: postgresClientDir, targetPath: join('node_modules', '.prisma', 'client') },
        { sourcePath: mysqlClientDir, targetPath: join('generated', 'mysql-client') },
        { sourcePath: runtimeDir, targetPath: 'runtime' },
      ],
      target,
      buildDbProviders: 'mysql',
      serverComponent: 'happier-server-light',
      commandProbe: () => true,
      compilePrismaBinary: async ({ outfile }) => writeFileSync(outfile, 'prisma migrate\n', 'utf8'),
    });

    assert.equal(readFileSync(join(payloadDir, 'runtime', 'prisma-migrate'), 'utf8'), 'prisma migrate\n');
    assert.equal(readFileSync(join(payloadDir, 'runtime', 'schema-engine'), 'utf8'), 'schema engine\n');
    assert.equal(readFileSync(join(payloadDir, 'runtime', 'prisma_schema_build_bg.wasm'), 'utf8'), 'schema wasm\n');
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('buildServerBinaryArtifactPayload packages PostgreSQL and MySQL migration capability independently of the preset', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-full-server-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const serverRoot = join(repoRoot, 'apps', 'server');
    const targetEngine = SERVER_PRISMA_QUERY_COMPILER_FIXTURE;
    for (const dir of [
      join(serverRoot, 'sources'),
      join(serverRoot, 'scripts', 'runtime'),
      join(serverRoot, 'generated', 'mysql-client'),
      join(serverRoot, 'generated', 'runtime-migration-engines', 'linux-x64'),
      join(serverRoot, 'prisma', 'migrations', 'pg-sentinel'),
      join(serverRoot, 'prisma', 'mysql', 'migrations', 'mysql-sentinel'),
      join(repoRoot, 'apps', 'ui', 'dist'),
      join(repoRoot, 'node_modules', '.prisma', 'client'),
      join(repoRoot, 'node_modules', '@prisma', 'client'),
      join(repoRoot, 'node_modules', 'prisma', 'build'),
    ]) mkdirSync(dir, { recursive: true });
    writeFileSync(join(serverRoot, 'sources', 'main.ts'), 'export {};\n');
    writeFileSync(join(serverRoot, 'scripts', 'runtime', 'migrateFullRuntime.ts'), 'export {};\n');
    writeFileSync(join(serverRoot, 'generated', 'mysql-client', targetEngine), 'mysql engine\n');
    writeFileSync(join(serverRoot, 'generated', 'mysql-client', 'schema.prisma'), '// generated mysql\n');
    writeFileSync(join(serverRoot, 'generated', 'runtime-migration-engines', 'linux-x64', 'schema-engine-debian-openssl-3.0.x'), 'schema engine\n');
    writeFileSync(join(serverRoot, 'prisma', 'schema.prisma'), '// pg schema\n');
    writeFileSync(join(serverRoot, 'prisma', 'migrations', 'migration_lock.toml'), 'provider = "postgresql"\n');
    writeFileSync(join(serverRoot, 'prisma', 'migrations', 'pg-sentinel', 'migration.sql'), '-- pg migration\n');
    writeFileSync(join(serverRoot, 'prisma', 'mysql', 'schema.prisma'), '// mysql schema\n');
    writeFileSync(join(serverRoot, 'prisma', 'mysql', 'migrations', 'migration_lock.toml'), 'provider = "mysql"\n');
    writeFileSync(join(serverRoot, 'prisma', 'mysql', 'migrations', 'mysql-sentinel', 'migration.sql'), '-- mysql migration\n');
    writeFileSync(join(repoRoot, 'apps', 'ui', 'dist', 'index.html'), '<html>full</html>\n');
    writeFileSync(join(repoRoot, 'node_modules', '.prisma', 'client', targetEngine), 'pg engine\n');
    writeFileSync(join(repoRoot, 'node_modules', '@prisma', 'client', 'index.js'), 'module.exports = {};\n');
    writeFileSync(join(repoRoot, 'node_modules', 'prisma', 'build', 'prisma_schema_build_bg.wasm'), 'schema wasm\n');
    writeServerSharpRuntimeFixture({ repoRoot });
    writeIrohNativeRuntimeFixture(repoRoot);
    writeServerPrismaInstallFixture(repoRoot);

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const result = await artifacts.buildServerBinaryArtifactPayload({
      repoRoot,
      // Fixture repositories carry no server face list (staged from apps/server in real builds).
      readPublicProfileAssetFiles: async () => [],
      payloadDir,
      uiWebDistPath: join(repoRoot, 'apps', 'ui', 'dist'),
      serverComponent: 'happier-server',
      entrypoint: join(serverRoot, 'sources', 'main.ts'),
      buildDbProviders: 'postgresql,mysql',
      target: artifacts.resolveCurrentBinaryTarget({ availableTargets: artifacts.SERVER_BINARY_TARGETS, platform: 'linux', arch: 'x64' }),
      commandProbe: () => true,
      runCommand: () => undefined,
      compileBinary: async ({ outfile }) => writeFileSync(outfile, 'compiled\n'),
      compilePrismaBinary: async ({ outfile }) => writeFileSync(outfile, 'prisma runner\n'),
    });

    assert.equal(result.migrationEntrypoint, 'happier-server-migrate');
    assert.equal(readFileSync(join(payloadDir, 'prisma', 'migrations', 'pg-sentinel', 'migration.sql'), 'utf8'), '-- pg migration\n');
    assert.equal(readFileSync(join(payloadDir, 'prisma', 'mysql', 'migrations', 'mysql-sentinel', 'migration.sql'), 'utf8'), '-- mysql migration\n');
    assert.equal(readFileSync(join(payloadDir, 'runtime', 'schema-engine'), 'utf8'), 'schema engine\n');
    assert.equal(readFileSync(join(payloadDir, 'runtime', 'prisma_schema_build_bg.wasm'), 'utf8'), 'schema wasm\n');
    assert.equal(readFileSync(join(payloadDir, 'runtime', 'prisma-migrate'), 'utf8'), 'prisma runner\n');
    // The packaged Prisma 6 migration CLI reads the URL from the schema; the server's source
    // schemas stay URL-less for Prisma 7.
    for (const [schema, provider] of [[join('prisma', 'schema.prisma'), 'postgresql'], [join('prisma', 'mysql', 'schema.prisma'), 'mysql']]) {
      assert.equal(
        readFileSync(join(payloadDir, schema), 'utf8'),
        `datasource db {\n    provider = "${provider}"\n    url      = env("DATABASE_URL")\n}\n`,
      );
      assert.doesNotMatch(readFileSync(join(serverRoot, schema), 'utf8'), /url/);
    }
    assert.equal(readFileSync(join(payloadDir, 'node_modules', '@prisma', 'client-runtime-utils', 'package.json'), 'utf8'), '{"name":"@prisma/client-runtime-utils"}\n');
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('buildServerBinaryArtifactPayload stages sharp runtime sidecars for the server binary target', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-server-sharp-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const serverSourcesDir = join(repoRoot, 'apps', 'server', 'sources');
    const uiDistDir = join(repoRoot, 'apps', 'ui', 'dist');
    const sqliteClientDir = join(repoRoot, 'apps', 'server', 'generated', 'sqlite-client');
    const sqliteMigrationsDir = join(repoRoot, 'apps', 'server', 'prisma', 'sqlite', 'migrations');
    const postgresClientDir = join(repoRoot, 'node_modules', '.prisma', 'client');
    const prismaClientPackageDir = join(repoRoot, 'node_modules', '@prisma', 'client');
    const sharpDir = join(repoRoot, 'node_modules', 'sharp');
    const sharpLinuxX64Dir = join(repoRoot, 'node_modules', '@img', 'sharp-linux-x64');
    const sharpLibvipsLinuxX64Dir = join(repoRoot, 'node_modules', '@img', 'sharp-libvips-linux-x64');
    const sharpDarwinArm64Dir = join(repoRoot, 'node_modules', '@img', 'sharp-darwin-arm64');

    mkdirSync(serverSourcesDir, { recursive: true });
    mkdirSync(uiDistDir, { recursive: true });
    mkdirSync(sqliteClientDir, { recursive: true });
    mkdirSync(sqliteMigrationsDir, { recursive: true });
    mkdirSync(postgresClientDir, { recursive: true });
    mkdirSync(prismaClientPackageDir, { recursive: true });
    mkdirSync(sharpDir, { recursive: true });
    mkdirSync(sharpLinuxX64Dir, { recursive: true });
    mkdirSync(sharpLibvipsLinuxX64Dir, { recursive: true });
    mkdirSync(sharpDarwinArm64Dir, { recursive: true });

    writeFileSync(join(serverSourcesDir, 'main.light.ts'), 'export {};\n', 'utf8');
    writeFileSync(join(uiDistDir, 'index.html'), '<html>ui</html>\n', 'utf8');
    writeFileSync(join(sqliteClientDir, 'schema.prisma'), '// sqlite\n', 'utf8');
    writeFileSync(join(sqliteMigrationsDir, 'migration.sql'), '-- sql\n', 'utf8');
    writeServerPrismaClientFixtures({ sqliteClientDir, postgresClientDir });
    writeFileSync(join(prismaClientPackageDir, 'index.js'), 'module.exports = { PrismaClient: class PrismaClient {} };\n', 'utf8');
    writeFileSync(
      join(sharpDir, 'package.json'),
      JSON.stringify({
        name: 'sharp',
        version: '0.0.0',
        dependencies: {
          '@img/sharp-linux-x64': '0.0.0',
        },
        optionalDependencies: {
          '@img/sharp-libvips-linux-x64': '0.0.0',
          '@img/sharp-darwin-arm64': '0.0.0',
        },
      }),
      'utf8',
    );
    writeFileSync(join(sharpDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(sharpLinuxX64Dir, 'package.json'),
      JSON.stringify({ name: '@img/sharp-linux-x64', os: ['linux'], cpu: ['x64'] }),
      'utf8',
    );
    writeFileSync(join(sharpLinuxX64Dir, 'binding.node'), 'linux sharp binding\n', 'utf8');
    writeFileSync(
      join(sharpLibvipsLinuxX64Dir, 'package.json'),
      JSON.stringify({ name: '@img/sharp-libvips-linux-x64', os: ['linux'], cpu: ['x64'] }),
      'utf8',
    );
    writeFileSync(join(sharpLibvipsLinuxX64Dir, 'libvips.so'), 'linux libvips\n', 'utf8');
    writeFileSync(
      join(sharpDarwinArm64Dir, 'package.json'),
      JSON.stringify({ name: '@img/sharp-darwin-arm64', os: ['darwin'], cpu: ['arm64'] }),
      'utf8',
    );
    writeFileSync(join(sharpDarwinArm64Dir, 'binding.node'), 'darwin sharp binding\n', 'utf8');
    writeIrohNativeRuntimeFixture(repoRoot);
    writeServerPrismaInstallFixture(repoRoot);

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const compileCalls = [];
    await artifacts.buildServerBinaryArtifactPayload({
      repoRoot,
      // Fixture repositories carry no server face list (staged from apps/server in real builds).
      readPublicProfileAssetFiles: async () => [],
      payloadDir,
      uiWebDistPath: uiDistDir,
      entrypoint: join(serverSourcesDir, 'main.light.ts'),
      buildDbProviders: 'sqlite',
      target: artifacts.resolveCurrentBinaryTarget({
        availableTargets: artifacts.SERVER_BINARY_TARGETS,
        platform: 'linux',
        arch: 'x64',
      }),
      commandProbe: () => true,
      runCommand: () => {},
      compileBinary: async ({ outfile, externals, buildRunnerEntrypoint }) => {
        compileCalls.push({ externals, buildRunnerEntrypoint });
        writeFileSync(outfile, '#!/bin/sh\necho happier-server\n', 'utf8');
      },
    });

    assert.deepEqual(compileCalls, [{
      externals: ['redis'],
      buildRunnerEntrypoint: join(repoRoot, 'packages', 'cli-common', 'scripts', 'buildServerBunBinary.mjs'),
    }]);
    assert.equal(readFileSync(join(payloadDir, 'node_modules', 'sharp', 'index.js'), 'utf8'), 'module.exports = {};\n');
    assert.equal(
      readFileSync(join(payloadDir, 'node_modules', '@img', 'sharp-linux-x64', 'binding.node'), 'utf8'),
      'linux sharp binding\n',
    );
    assert.equal(
      readFileSync(join(payloadDir, 'node_modules', '@img', 'sharp-libvips-linux-x64', 'libvips.so'), 'utf8'),
      'linux libvips\n',
    );
    assert.equal(existsSync(join(payloadDir, 'node_modules', '@img', 'sharp-darwin-arm64')), false);

    rmSync(sharpLibvipsLinuxX64Dir, { recursive: true, force: true });
    await assert.rejects(
      artifacts.buildServerBinaryArtifactPayload({
        repoRoot,
        // Fixture repositories carry no server face list (staged from apps/server in real builds).
        readPublicProfileAssetFiles: async () => [],
        payloadDir: join(tempRoot, 'payload-missing-sharp'),
        uiWebDistPath: uiDistDir,
        entrypoint: join(serverSourcesDir, 'main.light.ts'),
        buildDbProviders: 'sqlite',
        target: artifacts.resolveCurrentBinaryTarget({
          availableTargets: artifacts.SERVER_BINARY_TARGETS,
          platform: 'linux',
          arch: 'x64',
        }),
        commandProbe: () => true,
        runCommand: () => {},
        compileBinary: async ({ outfile }) => writeFileSync(outfile, '#!/bin/sh\necho happier-server\n', 'utf8'),
      }),
      { code: 'MODULE_NOT_FOUND', message: /@img\/sharp-libvips-linux-x64/u },
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('buildServerBinaryArtifactPayload delegates provider freshness to generate:providers before staging server sidecars', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-server-provider-freshness-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const serverSourcesDir = join(repoRoot, 'apps', 'server', 'sources');
    const uiDistDir = join(repoRoot, 'apps', 'ui', 'dist');
    const sqliteClientDir = join(repoRoot, 'apps', 'server', 'generated', 'sqlite-client');
    const mysqlClientDir = join(repoRoot, 'apps', 'server', 'generated', 'mysql-client');
    const sqliteMigrationsDir = join(repoRoot, 'apps', 'server', 'prisma', 'sqlite', 'migrations');
    const sqliteSchemaPath = join(repoRoot, 'apps', 'server', 'prisma', 'sqlite', 'schema.prisma');
    const postgresSchemaPath = join(repoRoot, 'apps', 'server', 'prisma', 'schema.prisma');
    const postgresClientDir = join(repoRoot, 'node_modules', '.prisma', 'client');
    const prismaClientPackageDir = join(repoRoot, 'node_modules', '@prisma', 'client');

    mkdirSync(serverSourcesDir, { recursive: true });
    mkdirSync(uiDistDir, { recursive: true });
    mkdirSync(sqliteClientDir, { recursive: true });
    mkdirSync(mysqlClientDir, { recursive: true });
    mkdirSync(sqliteMigrationsDir, { recursive: true });
    mkdirSync(join(repoRoot, 'apps', 'server', 'prisma'), { recursive: true });
    mkdirSync(postgresClientDir, { recursive: true });
    mkdirSync(prismaClientPackageDir, { recursive: true });

    writeFileSync(join(serverSourcesDir, 'main.light.ts'), 'export {};\n', 'utf8');
    writeFileSync(join(uiDistDir, 'index.html'), '<html>ui</html>\n', 'utf8');
    writeFileSync(postgresSchemaPath, '// canonical postgres schema\n', 'utf8');
    writeFileSync(sqliteSchemaPath, '// canonical sqlite schema\n', 'utf8');
    writeFileSync(join(sqliteClientDir, 'schema.prisma'), '// stale sqlite schema\n', 'utf8');
    writeFileSync(join(mysqlClientDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(join(sqliteMigrationsDir, 'migration.sql'), '-- sql\n', 'utf8');
    writeServerPrismaClientFixtures({
      sqliteClientDir,
      mysqlClientDir,
      postgresClientDir,
      providers: ['sqlite', 'mysql'],
    });
    writeFileSync(join(sqliteClientDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(join(postgresClientDir, 'schema.prisma'), '// stale postgres schema\n', 'utf8');
    writeFileSync(join(postgresClientDir, 'default.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(join(prismaClientPackageDir, 'index.js'), 'module.exports = { PrismaClient: class PrismaClient {} };\n', 'utf8');
    writeServerSharpRuntimeFixture({ repoRoot });
    writeIrohNativeRuntimeFixture(repoRoot);
    writeServerPackagedMigrationFixtures({ repoRoot });
    writeServerPrismaInstallFixture(repoRoot);

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const runCalls = [];

    await artifacts.buildServerBinaryArtifactPayload({
      repoRoot,
      // Fixture repositories carry no server face list (staged from apps/server in real builds).
      readPublicProfileAssetFiles: async () => [],
      payloadDir,
      uiWebDistPath: uiDistDir,
      entrypoint: join(serverSourcesDir, 'main.light.ts'),
      buildDbProviders: 'all',
      target: artifacts.resolveCurrentBinaryTarget({
        availableTargets: artifacts.SERVER_BINARY_TARGETS,
        platform: 'linux',
        arch: 'x64',
      }),
      commandProbe: () => true,
      runCommand: (cmd, args) => {
        runCalls.push({ cmd, args });
        if (cmd === 'pnpm' && args.join(' ') === '--dir apps/server --silent run generate:providers') {
          writeFileSync(join(sqliteClientDir, 'schema.prisma'), '// canonical sqlite schema\n', 'utf8');
          writeFileSync(join(postgresClientDir, 'schema.prisma'), '// canonical postgres schema\n', 'utf8');
        }
      },
      compileBinary: async ({ outfile }) => {
        writeFileSync(outfile, '#!/bin/sh\necho happier-server\n', 'utf8');
      },
      compilePrismaBinary: async ({ outfile }) => writeFileSync(outfile, 'prisma runner\n', 'utf8'),
    });

    assert.deepEqual(runCalls, [
      {
        cmd: 'pnpm',
        args: ['--dir', 'apps/server', '--silent', 'run', 'generate:providers'],
      },
      {
        cmd: process.execPath,
        args: [
          'apps/server/scripts/runtime/prepareFullRuntimeMigrationEngine.mjs',
          '--binary-target',
          'debian-openssl-3.0.x',
          '--out-dir',
          join(repoRoot, 'apps', 'server', 'generated', 'runtime-migration-engines', 'linux-x64'),
        ],
      },
    ]);
    assert.equal(
      readFileSync(join(payloadDir, 'generated', 'sqlite-client', 'schema.prisma'), 'utf8'),
      '// canonical sqlite schema\n',
    );
    assert.equal(
      readFileSync(join(payloadDir, 'node_modules', '.prisma', 'client', 'schema.prisma'), 'utf8'),
      '// canonical postgres schema\n',
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('buildServerBinaryArtifactPayload fails an artifact whose generated Prisma client lacks its query compiler', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-server-darwin-engine-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const serverSourcesDir = join(repoRoot, 'apps', 'server', 'sources');
    const uiDistDir = join(repoRoot, 'apps', 'ui', 'dist');
    const sqliteClientDir = join(repoRoot, 'apps', 'server', 'generated', 'sqlite-client');
    const sqliteMigrationsDir = join(repoRoot, 'apps', 'server', 'prisma', 'sqlite', 'migrations');
    const postgresClientDir = join(repoRoot, 'node_modules', '.prisma', 'client');
    const prismaClientPackageDir = join(repoRoot, 'node_modules', '@prisma', 'client');

    mkdirSync(serverSourcesDir, { recursive: true });
    mkdirSync(uiDistDir, { recursive: true });
    mkdirSync(sqliteClientDir, { recursive: true });
    mkdirSync(sqliteMigrationsDir, { recursive: true });
    mkdirSync(postgresClientDir, { recursive: true });
    mkdirSync(prismaClientPackageDir, { recursive: true });

    writeFileSync(join(serverSourcesDir, 'main.light.ts'), 'export {};\n', 'utf8');
    writeFileSync(join(uiDistDir, 'index.html'), '<html>ui</html>\n', 'utf8');
    writeFileSync(join(sqliteClientDir, 'schema.prisma'), '// sqlite\n', 'utf8');
    writeFileSync(join(sqliteClientDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(join(sqliteMigrationsDir, 'migration.sql'), '-- sql\n', 'utf8');
    writeServerPrismaClientFixtures({
      sqliteClientDir: null,
      mysqlClientDir: null,
      postgresClientDir,
      providers: [],
    });
    writeFileSync(join(prismaClientPackageDir, 'index.js'), 'module.exports = { PrismaClient: class PrismaClient {} };\n', 'utf8');
    writeServerSharpRuntimeFixture({ repoRoot, platform: 'darwin', arch: 'arm64' });
    writeIrohNativeRuntimeFixture(repoRoot);
    writeServerPrismaInstallFixture(repoRoot);

    const artifacts = await import('../dist/componentArtifacts/index.js');
    await assert.rejects(
      artifacts.buildServerBinaryArtifactPayload({
        repoRoot,
        // Fixture repositories carry no server face list (staged from apps/server in real builds).
        readPublicProfileAssetFiles: async () => [],
        payloadDir,
        uiWebDistPath: uiDistDir,
        entrypoint: join(serverSourcesDir, 'main.light.ts'),
        buildDbProviders: 'sqlite',
        target: artifacts.resolveCurrentBinaryTarget({
          availableTargets: artifacts.SERVER_BINARY_TARGETS,
          platform: 'darwin',
          arch: 'arm64',
        }),
        commandProbe: () => true,
        runCommand: () => {},
        compileBinary: async ({ outfile }) => {
          writeFileSync(outfile, '#!/bin/sh\necho happier-server\n', 'utf8');
        },
      }),
      /missing sqlite Prisma query compiler: generated\/sqlite-client\/query_compiler_fast_bg\.wasm-base64\.js/i,
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('buildServerBinaryArtifactPayload retries transient ENOENT failures while copying sidecars', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-server-retry-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const serverSourcesDir = join(repoRoot, 'apps', 'server', 'sources');
    const uiDistDir = join(repoRoot, 'apps', 'ui', 'dist');
    const sqliteClientDir = join(repoRoot, 'apps', 'server', 'generated', 'sqlite-client');
    const sqliteMigrationsDir = join(repoRoot, 'apps', 'server', 'prisma', 'sqlite', 'migrations');
    const postgresClientDir = join(repoRoot, 'node_modules', '.prisma', 'client');
    const prismaClientPackageDir = join(repoRoot, 'node_modules', '@prisma', 'client');

    mkdirSync(serverSourcesDir, { recursive: true });
    mkdirSync(uiDistDir, { recursive: true });
    mkdirSync(sqliteClientDir, { recursive: true });
    mkdirSync(sqliteMigrationsDir, { recursive: true });
    mkdirSync(postgresClientDir, { recursive: true });
    mkdirSync(prismaClientPackageDir, { recursive: true });

    writeFileSync(join(serverSourcesDir, 'main.light.ts'), 'export {};\n', 'utf8');
    writeFileSync(join(uiDistDir, 'index.html'), '<html>ui</html>\n', 'utf8');
    writeFileSync(join(sqliteClientDir, 'schema.prisma'), '// sqlite\n', 'utf8');
    writeFileSync(join(sqliteMigrationsDir, 'migration.sql'), '-- sql\n', 'utf8');
    writeFileSync(join(postgresClientDir, 'client.d.ts'), 'export {};\n', 'utf8');
    writeServerPrismaClientFixtures({ sqliteClientDir, postgresClientDir });
    writeFileSync(join(prismaClientPackageDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeServerSharpRuntimeFixture({ repoRoot });
    writeIrohNativeRuntimeFixture(repoRoot);
    writeServerPrismaInstallFixture(repoRoot);

    const artifacts = await import('../dist/componentArtifacts/index.js');
    let copyAttempts = 0;
    await artifacts.buildServerBinaryArtifactPayload({
      repoRoot,
      // Fixture repositories carry no server face list (staged from apps/server in real builds).
      readPublicProfileAssetFiles: async () => [],
      payloadDir,
      uiWebDistPath: uiDistDir,
      buildDbProviders: 'sqlite',
      target: artifacts.resolveCurrentBinaryTarget({
        availableTargets: artifacts.SERVER_BINARY_TARGETS,
        platform: 'linux',
        arch: 'x64',
      }),
      commandProbe: () => true,
      runCommand: () => {},
      compileBinary: async ({ outfile }) => {
        writeFileSync(outfile, '#!/bin/sh\necho happier-server\n', 'utf8');
      },
      copyPath: async ({ sourcePath, destPath, recursive }, fallbackCopyPath) => {
        copyAttempts += 1;
        if (copyAttempts === 1) {
          const error = new Error(`ENOENT: no such file or directory, lstat '${sourcePath}'`);
          error.code = 'ENOENT';
          throw error;
        }
        return await fallbackCopyPath({ sourcePath, destPath, recursive });
      },
    });

    assert.ok(copyAttempts >= 2);
    assert.equal(readFileSync(join(payloadDir, 'node_modules', '.prisma', 'client', 'client.d.ts'), 'utf8'), 'export {};\n');
    assert.equal(readFileSync(join(payloadDir, 'node_modules', '@prisma', 'client', 'index.js'), 'utf8'), 'module.exports = {};\n');
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('prepareUiWebDist refreshes an existing ui-web dist before server sidecars copy it', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-server-ui-build-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const serverSourcesDir = join(repoRoot, 'apps', 'server', 'sources');
    const uiDistDir = join(repoRoot, 'apps', 'ui', 'dist');
    const sqliteClientDir = join(repoRoot, 'apps', 'server', 'generated', 'sqlite-client');
    const sqliteMigrationsDir = join(repoRoot, 'apps', 'server', 'prisma', 'sqlite', 'migrations');
    const postgresClientDir = join(repoRoot, 'node_modules', '.prisma', 'client');
    const prismaClientPackageDir = join(repoRoot, 'node_modules', '@prisma', 'client');

    mkdirSync(serverSourcesDir, { recursive: true });
    mkdirSync(uiDistDir, { recursive: true });
    mkdirSync(sqliteClientDir, { recursive: true });
    mkdirSync(sqliteMigrationsDir, { recursive: true });
    mkdirSync(postgresClientDir, { recursive: true });
    mkdirSync(prismaClientPackageDir, { recursive: true });

    writeFileSync(join(serverSourcesDir, 'main.light.ts'), 'export {};\n', 'utf8');
    writeFileSync(join(uiDistDir, 'index.html'), '<html>stale ui</html>\n', 'utf8');
    writeFileSync(join(sqliteClientDir, 'schema.prisma'), '// sqlite\n', 'utf8');
    writeFileSync(join(sqliteMigrationsDir, 'migration.sql'), '-- sql\n', 'utf8');
    writeFileSync(join(postgresClientDir, 'client.d.ts'), 'export {};\n', 'utf8');
    writeServerPrismaClientFixtures({ sqliteClientDir, postgresClientDir });
    writeFileSync(join(prismaClientPackageDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeServerSharpRuntimeFixture({ repoRoot });
    writeIrohNativeRuntimeFixture(repoRoot);
    writeServerPrismaInstallFixture(repoRoot);

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const detectorDirectory = prepareWebVadDependencyFixture(join(repoRoot, 'apps', 'ui'));
    let precompressed = false;
    const uiWebDistPath = await artifacts.prepareUiWebDist({
      repoRoot,
      commandProbe: () => true,
      runCommand: (cmd, args, options) => {
        if (cmd === 'pnpm' && args.includes('expo') && args.includes('export')) {
          writeFileSync(join(uiDistDir, 'index.html'), '<html>fresh ui</html>\n', 'utf8');
        }
        if (args[0] === 'apps/ui/tools/voice/webVadAssets.cjs') {
          execFileSync(cmd, args, { cwd: options.cwd, env: options.env });
        }
        if (args[0] === 'scripts/pipeline/release/precompress-ui-web-assets.mjs') {
          assert.equal(readFileSync(join(uiDistDir, detectorDirectory, 'voice-vad.mjs'), 'utf8'), compiledWebVadFixture);
          precompressed = true;
        }
      },
    });
    await artifacts.buildServerBinaryArtifactPayload({
      repoRoot,
      // Fixture repositories carry no server face list (staged from apps/server in real builds).
      readPublicProfileAssetFiles: async () => [],
      payloadDir,
      uiWebDistPath,
      buildDbProviders: 'sqlite',
      target: artifacts.resolveCurrentBinaryTarget({
        availableTargets: artifacts.SERVER_BINARY_TARGETS,
        platform: 'linux',
        arch: 'x64',
      }),
      commandProbe: () => true,
      runCommand: () => {},
      compileBinary: async ({ outfile }) => {
        writeFileSync(outfile, '#!/bin/sh\necho happier-server\n', 'utf8');
      },
    });

    assert.equal(precompressed, true);
    assert.equal(uiWebDistPath, uiDistDir);
    assert.equal(readFileSync(join(payloadDir, 'ui-web', 'current', 'index.html'), 'utf8'), '<html>fresh ui</html>\n');
    assert.equal(readFileSync(join(payloadDir, 'ui-web', 'current', detectorDirectory, 'voice-vad.mjs'), 'utf8'), compiledWebVadFixture);
    assert.equal(readFileSync(join(payloadDir, 'ui-web', 'current', detectorDirectory, 'silero_vad_v5.onnx'), 'utf8'), webVadModelFixture);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
