import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { compiledWebVadFixture, prepareWebVadDependencyFixture, webVadModelFixture } from '../../../apps/stack/scripts/testkit/core/web_vad_dependency_fixture.mjs';
import cliDistBuildManifest from '../cliDistBuildManifest.cjs';
import { readCliNodeWorkspaceRuntimeIdentity } from '../dist/componentArtifacts/copyCliNodeRuntimePayload.js';
import {
  bundleWorkspacePackageWithRuntimeDependencies,
  resolveWorkspaceBundlesFromPackageJson,
} from '../dist/workspaces/index.js';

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

function writeWorkspacePackageFixture({ repoRoot, packageName, relativeDir }) {
  const packageDir = join(repoRoot, ...relativeDir);
  const distDir = join(packageDir, 'dist');
  mkdirSync(distDir, { recursive: true });
  writeFileSync(
    join(packageDir, 'package.json'),
    JSON.stringify(
      {
        name: packageName,
        version: '0.0.0',
        type: 'module',
        exports: {
          '.': {
            import: {
              default: './dist/index.mjs',
            },
          },
        },
        dependencies: {},
      },
      null,
      2,
    ),
    'utf8',
  );
  writeFileSync(join(distDir, 'index.mjs'), `export const packageName = ${JSON.stringify(packageName)};\n`, 'utf8');
}

function writeWorkspaceBuildOwnerFixture(repoRoot) {
  const scriptsDir = join(repoRoot, 'scripts', 'workspaces');
  mkdirSync(scriptsDir, { recursive: true });
  writeFileSync(
    join(scriptsDir, 'ensureWorkspacePackagesBuilt.mjs'),
    `export async function ensureWorkspacePackagesBuiltByName(_repoRoot, packageNames) {
  return { ok: true, built: [], skipped: [...packageNames] };
}
`,
    'utf8',
  );
}

function writeCliArtifactClosureOwnerFixture(repoRoot) {
  const scriptPath = join(repoRoot, 'apps', 'cli', 'scripts', 'buildSharedDeps.mjs');
  mkdirSync(join(scriptPath, '..'), { recursive: true });
  writeFileSync(scriptPath, `
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function buildBundledWorkspaceDependenciesForCli({
  repoRoot,
  publicationMode,
  ensureWorkspacePackagesBuiltByNameImpl,
}) {
  if (publicationMode !== 'artifact') throw new Error('expected artifact publication');
  const cliDir = join(repoRoot, 'apps', 'cli');
  const cliPackage = JSON.parse(await readFile(join(cliDir, 'package.json'), 'utf8'));
  const packageNames = cliPackage.bundledDependencies ?? [];
  await ensureWorkspacePackagesBuiltByNameImpl?.(repoRoot, packageNames, {
    includeDevDependencies: false,
    publicationMode: 'artifact',
  });
}
`, 'utf8');
}

function writeCliToolUnpackFixture(repoRoot) {
  const cliDir = join(repoRoot, 'apps', 'cli');
  const cliScriptsDir = join(cliDir, 'scripts');
  const cliToolsArchivesDir = join(cliDir, 'tools', 'archives');
  mkdirSync(cliScriptsDir, { recursive: true });
  mkdirSync(cliToolsArchivesDir, { recursive: true });
  writeFileSync(join(cliToolsArchivesDir, 'checksums.sha256'), '', 'utf8');
  writeFileSync(join(cliToolsArchivesDir, 'zellij-no-web-x86_64-unknown-linux-musl.tar.gz'), 'fake zellij archive\n', 'utf8');
  writeFileSync(join(cliToolsArchivesDir, 'zellij-LICENSE'), 'fake zellij license\n', 'utf8');
  writeFileSync(join(cliScriptsDir, 'unpack-tools.cjs'), `
const fs = require('fs');
const path = require('path');

async function unpackTools(options = {}) {
  const platformDir = options.platformDir || 'unknown';
  const toolsDir = options.toolsDir || path.resolve(__dirname, '..', 'tools');
  const requestedTools = options.tools || ['ripgrep', 'zellij'];
  const unpackedPath = path.join(toolsDir, 'unpacked');
  fs.mkdirSync(unpackedPath, { recursive: true });
  if (requestedTools.includes('ripgrep')) {
    fs.writeFileSync(path.join(unpackedPath, platformDir === 'x64-win32' ? 'rg.exe' : 'rg'), 'ripgrep for ' + platformDir + '\\n');
  }
  if (requestedTools.includes('zellij')) {
    const binaryName = platformDir === 'x64-win32' ? 'zellij.exe' : 'zellij';
    fs.writeFileSync(path.join(unpackedPath, binaryName), 'zellij 0.44.3 for ' + platformDir + '\\n');
    fs.writeFileSync(path.join(unpackedPath, 'zellij-LICENSE'), 'fake zellij license\\n');
  }
  fs.writeFileSync(path.join(unpackedPath, '.happier-tools-manifest.json'), JSON.stringify({
    platformDir,
    tools: Object.fromEntries(requestedTools.map((tool) => [tool, { version: tool === 'zellij' ? '0.44.3' : '0' }])),
  }, null, 2) + '\\n');
  return { success: true, alreadyUnpacked: false };
}

module.exports = { unpackTools };
`, 'utf8');
}

function writeCliRuntimePackageFixture(
  repoRoot,
  bundledDependencies = [
    '@happier-dev/agents',
    '@happier-dev/cli-common',
    '@happier-dev/connection-supervisor',
    '@happier-dev/protocol',
    '@happier-dev/release-runtime',
  ],
) {
  const cliDir = join(repoRoot, 'apps', 'cli');
  const cliScriptsDir = join(cliDir, 'scripts');
  mkdirSync(cliDir, { recursive: true });
  mkdirSync(cliScriptsDir, { recursive: true });
  writeWorkspaceBuildOwnerFixture(repoRoot);
  writeCliArtifactClosureOwnerFixture(repoRoot);
  writeFileSync(
    join(cliDir, 'package.json'),
    JSON.stringify(
      {
        name: '@happier-dev/cli',
        version: '0.0.0',
        dependencies: {
          '@huggingface/transformers': '1.0.0',
          'ffmpeg-static': '1.0.0',
          'sherpa-onnx-node': '1.0.0',
          'node-pty': '1.0.0',
          '@homebridge/node-pty-prebuilt-multiarch': '1.0.0',
        },
        bundledDependencies,
      },
      null,
      2,
    ),
    'utf8',
  );

  writeWorkspacePackageFixture({ repoRoot, packageName: '@happier-dev/agents', relativeDir: ['packages', 'agents'] });
  writeWorkspacePackageFixture({ repoRoot, packageName: '@happier-dev/cli-common', relativeDir: ['packages', 'cli-common'] });
  writeWorkspacePackageFixture({ repoRoot, packageName: '@happier-dev/connection-supervisor', relativeDir: ['packages', 'connection-supervisor'] });
  writeWorkspacePackageFixture({ repoRoot, packageName: '@happier-dev/protocol', relativeDir: ['packages', 'protocol'] });
  writeWorkspacePackageFixture({ repoRoot, packageName: '@happier-dev/release-runtime', relativeDir: ['packages', 'release-runtime'] });
  writeFileSync(join(cliScriptsDir, 'ripgrep_runtime_paths.cjs'), 'module.exports = { resolvePackagedRipgrepBinaryPath: () => undefined };\n', 'utf8');
  writeFileSync(join(cliScriptsDir, 'statusline_forwarder.cjs'), 'console.log("statusline");\n', 'utf8');
  writeFileSync(join(cliScriptsDir, 'terminal_launch_spec_runner.cjs'), 'console.log("terminal launch spec");\n', 'utf8');
  writeFileSync(join(cliScriptsDir, 'node_pty_relay.cjs'), 'console.log("node pty relay");\n', 'utf8');
  writeCliToolUnpackFixture(repoRoot);
}

function writeFixtureCliDistWorkspaceRuntimeManifest({ repoRoot, cliDistDir }) {
  const cliDir = join(repoRoot, 'apps', 'cli');
  const workspaceRuntime = readCliNodeWorkspaceRuntimeIdentity({
    repoRoot,
    hostPackageDir: cliDir,
  });
  cliDistBuildManifest.writeCliDistBuildManifest(join(cliDistDir, 'index.mjs'), {
    workspaceRuntimeIdentity: workspaceRuntime.fingerprint,
    workspaceRuntimePackages: workspaceRuntime.packageNames,
  });
}

function materializeFixtureCliWorkspaceRuntime({ repoRoot, cliDistDir }) {
  const cliDir = join(repoRoot, 'apps', 'cli');
  for (const { packageName, srcDir } of resolveWorkspaceBundlesFromPackageJson({
    repoRoot,
    hostPackageDir: cliDir,
  })) {
    bundleWorkspacePackageWithRuntimeDependencies({
      packageName,
      srcDir,
      destDir: join(cliDir, 'node_modules', ...packageName.split('/')),
      dereferenceRootDir: repoRoot,
    });
  }
  writeFixtureCliDistWorkspaceRuntimeManifest({ repoRoot, cliDistDir });
}

function materializeProcessCustodyRuntimeFromGoBuild(cmd, args) {
  if (cmd !== 'go') return;
  const outputFlagIndex = args.indexOf('-o');
  if (outputFlagIndex < 0 || outputFlagIndex === args.length - 1) {
    throw new Error('process custody fixture expected go build -o <path>');
  }
  const executablePath = args[outputFlagIndex + 1];
  mkdirSync(join(executablePath, '..'), { recursive: true });
  writeFileSync(executablePath, 'signed process custody runtime\n', 'utf8');
}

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

function writePackagedVoiceRuntimeFixture({ cliDistDir }) {
  mkdirSync(join(cliDistDir, 'daemon', 'voiceInference', 'runtime'), { recursive: true });
  writeFileSync(
    join(cliDistDir, 'daemon', 'voiceInference', 'runtime', 'packagedVoiceInferenceRuntime.mjs'),
    'export const voiceInferenceRuntimeEngine = { warmModel: async () => {}, synthesizeTts: async () => ({ bytes: Buffer.from("wav"), output: { codec: "wav", mimeType: "audio/wav" }, name: "runtime.wav" }), transcribeAudio: async () => ({ text: "runtime", language: "en" }) };\n',
    'utf8',
  );
}

function writeSherpaRuntimePackageFixture(repoRoot) {
  const sherpaOnnxNodeDir = join(repoRoot, 'node_modules', 'sherpa-onnx-node');
  const sherpaOnnxLinuxX64Dir = join(repoRoot, 'node_modules', 'sherpa-onnx-linux-x64');
  mkdirSync(sherpaOnnxNodeDir, { recursive: true });
  mkdirSync(sherpaOnnxLinuxX64Dir, { recursive: true });
  writeFileSync(
    join(sherpaOnnxNodeDir, 'package.json'),
    JSON.stringify({ name: 'sherpa-onnx-node', version: '1.0.0', optionalDependencies: { 'sherpa-onnx-linux-x64': '1.0.0' } }, null, 2),
    'utf8',
  );
  writeFileSync(join(sherpaOnnxNodeDir, 'sherpa-onnx.js'), 'module.exports = { version: "1.0.0" };\n', 'utf8');
  writeFileSync(
    join(sherpaOnnxLinuxX64Dir, 'package.json'),
    JSON.stringify({ name: 'sherpa-onnx-linux-x64', version: '1.0.0', dependencies: {} }, null, 2),
    'utf8',
  );
  writeFileSync(join(sherpaOnnxLinuxX64Dir, 'index.js'), 'module.exports = { platformBinary: true };\n', 'utf8');
}

function writeFfmpegStaticPackageFixture(repoRoot) {
  const ffmpegStaticDir = join(repoRoot, 'node_modules', 'ffmpeg-static');
  mkdirSync(ffmpegStaticDir, { recursive: true });
  writeFileSync(
    join(ffmpegStaticDir, 'package.json'),
    JSON.stringify({ name: 'ffmpeg-static', version: '1.0.0', main: './index.js', dependencies: {} }, null, 2),
    'utf8',
  );
  writeFileSync(join(ffmpegStaticDir, 'index.js'), 'module.exports = "/runtime/ffmpeg";\n', 'utf8');
  writeFileSync(join(ffmpegStaticDir, 'ffmpeg'), '#!/bin/sh\nexit 0\n', 'utf8');
}

function resolveHostCliBinaryTarget(artifacts) {
  return artifacts.resolveCurrentBinaryTarget({
    availableTargets: artifacts.CLI_BINARY_TARGETS,
  });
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

test('buildCliBinaryArtifactPayload compiles and finalizes a self-contained runtime payload', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-cli-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const cliDistDir = join(repoRoot, 'apps', 'cli', 'dist');
    const cliScriptsDir = join(repoRoot, 'apps', 'cli', 'scripts');
    const cliShimsDir = join(cliScriptsDir, 'shims');
    const cliRuntimeDir = join(cliScriptsDir, 'runtime');
    const transformersDir = join(repoRoot, 'node_modules', '@huggingface', 'transformers');
    const ortDir = join(repoRoot, 'node_modules', 'onnxruntime-node');
    const ortCommonDir = join(repoRoot, 'node_modules', 'onnxruntime-common');
    const sherpaOnnxNodeDir = join(repoRoot, 'node_modules', 'sherpa-onnx-node');
    const sherpaOnnxLinuxX64Dir = join(repoRoot, 'node_modules', 'sherpa-onnx-linux-x64');
    const nodePtyDir = join(repoRoot, 'node_modules', 'node-pty');
    const homebridgePtyDir = join(repoRoot, 'node_modules', '@homebridge', 'node-pty-prebuilt-multiarch');

    mkdirSync(cliDistDir, { recursive: true });
    mkdirSync(cliShimsDir, { recursive: true });
    mkdirSync(cliRuntimeDir, { recursive: true });
    mkdirSync(transformersDir, { recursive: true });
    mkdirSync(ortDir, { recursive: true });
    mkdirSync(ortCommonDir, { recursive: true });
    mkdirSync(nodePtyDir, { recursive: true });
    mkdirSync(homebridgePtyDir, { recursive: true });
    writeFileSync(join(repoRoot, 'package.json'), JSON.stringify({ name: 'repo', private: true }, null, 2));
    writeCliRuntimePackageFixture(repoRoot);
    writeFileSync(join(cliDistDir, 'index.mjs'), 'console.log("cli");\n', 'utf8');
    writePackagedVoiceRuntimeFixture({ cliDistDir, cliRuntimeDir });
    writeFileSync(join(cliScriptsDir, 'childProcessOptions.cjs'), 'module.exports = { withWindowsHide: (input) => input };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_version_utils.cjs'), 'module.exports = { getClaudeCliPath: () => "claude", runClaudeCli: () => {} };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_local_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_remote_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'session_hook_forwarder.cjs'), 'console.log("session");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'permission_hook_forwarder.cjs'), 'console.log("permission");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'ripgrep_launcher.cjs'), 'require("./childProcessOptions.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'terminal_launch_spec_runner.cjs'), 'console.log("terminal launch spec");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'node_pty_relay.cjs'), 'console.log("node pty relay");\n', 'utf8');
    writeFileSync(join(cliRuntimeDir, 'loadTransformersFromRuntime.mjs'), 'export const env = {}; export async function pipeline() { return () => null; }\n', 'utf8');
    writeFileSync(join(cliShimsDir, 'git'), '#!/bin/sh\nexit 0\n', 'utf8');
    writeFileSync(join(cliShimsDir, 'rg'), '#!/bin/sh\nexit 0\n', 'utf8');
    writeFileSync(
      join(transformersDir, 'package.json'),
      JSON.stringify({ name: '@huggingface/transformers', version: '1.0.0', dependencies: { 'onnxruntime-node': '1.0.0' } }, null, 2),
    );
    writeFileSync(join(transformersDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(ortDir, 'package.json'),
      JSON.stringify({ name: 'onnxruntime-node', version: '1.0.0', dependencies: { 'onnxruntime-common': '1.0.0' } }, null, 2),
    );
    writeFileSync(join(ortDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(ortCommonDir, 'package.json'),
      JSON.stringify({ name: 'onnxruntime-common', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(ortCommonDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeSherpaRuntimePackageFixture(repoRoot);
    writeFfmpegStaticPackageFixture(repoRoot);
    writeFileSync(
      join(nodePtyDir, 'package.json'),
      JSON.stringify({ name: 'node-pty', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(nodePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    if (process.platform !== 'win32') {
      const containedBinTarget = join(nodePtyDir, 'contained-cli-bin-target.js');
      const nestedBinDir = join(nodePtyDir, 'node_modules', '.bin');
      writeFileSync(containedBinTarget, 'console.log("contained cli bin target");\n', 'utf8');
      mkdirSync(nestedBinDir, { recursive: true });
      symlinkSync(containedBinTarget, join(nestedBinDir, 'contained-cli-bin'));
    }
    writeFileSync(
      join(homebridgePtyDir, 'package.json'),
      JSON.stringify({ name: '@homebridge/node-pty-prebuilt-multiarch', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(homebridgePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    materializeFixtureCliWorkspaceRuntime({ repoRoot, cliDistDir });

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const compileCalls = [];
    const runCalls = [];
    const target = resolveHostCliBinaryTarget(artifacts);
    const result = await artifacts.buildCliBinaryArtifactPayload({
      repoRoot,
      payloadDir,
      target,
      processCustodyRuntimeExecutablePath: writeProcessCustodyRuntimeFixture(repoRoot, target),
      commandProbe: () => true,
      runCommand: (cmd, args) => {
        materializeProcessCustodyRuntimeFromGoBuild(cmd, args);
        runCalls.push({ cmd, args });
        mkdirSync(cliDistDir, { recursive: true });
        writeFileSync(join(cliDistDir, 'index.mjs'), 'console.log("cli");\n', 'utf8');
      },
      compileBinary: async ({ outfile, target: compiledTarget }) => {
        compileCalls.push({ outfile, target: compiledTarget });
        writeFileSync(outfile, '#!/bin/sh\necho happier\n', 'utf8');
        if (process.platform !== 'win32') {
          const runtimeAssetsDir = join(payloadDir, 'runtime-assets');
          const runtimeLinksDir = join(payloadDir, 'runtime-links');
          mkdirSync(runtimeAssetsDir, { recursive: true });
          mkdirSync(runtimeLinksDir, { recursive: true });
          writeFileSync(join(runtimeAssetsDir, 'inside.txt'), 'inside\n', 'utf8');
          symlinkSync(join('..', 'runtime-assets', 'inside.txt'), join(runtimeLinksDir, 'internal-link'));
        }
      },
    });

    assert.equal(result.executableName, artifacts.resolveExecutableName({ baseName: 'happier', target }));
    assert.equal(result.entrypoint, artifacts.resolveExecutableName({ baseName: 'happier', target }));
    assert.deepEqual(runCalls.map(({ cmd }) => cmd), ['go']);
    assert.equal(compileCalls.length, 1);
    assert.deepEqual(compileCalls[0].target, target);
    assert.equal(readFileSync(join(payloadDir, result.executableName), 'utf8'), '#!/bin/sh\necho happier\n');
    assert.equal(readFileSync(join(payloadDir, 'package-dist', 'index.mjs'), 'utf8'), 'console.log("cli");\n');
    assert.equal(
      readFileSync(join(payloadDir, 'node_modules', '@happier-dev', 'protocol', 'dist', 'index.mjs'), 'utf8'),
      'export const packageName = "@happier-dev/protocol";\n',
    );
    assert.equal(
      readFileSync(join(payloadDir, 'node_modules', '@happier-dev', 'connection-supervisor', 'dist', 'index.mjs'), 'utf8'),
      'export const packageName = "@happier-dev/connection-supervisor";\n',
    );
    assert.equal(readFileSync(join(payloadDir, 'node_modules', 'node-pty', 'index.js'), 'utf8'), 'module.exports = { spawn() {} };\n');
    assert.equal(
      readFileSync(join(payloadDir, 'node_modules', '@homebridge', 'node-pty-prebuilt-multiarch', 'index.js'), 'utf8'),
      'module.exports = { spawn() {} };\n',
    );
    assert.equal(existsSync(join(payloadDir, 'node_modules', 'ffmpeg-static')), true);
    assert.equal(existsSync(join(payloadDir, 'node_modules', '@huggingface', 'transformers')), false);
    assert.equal(existsSync(join(payloadDir, 'node_modules', 'sherpa-onnx-node')), false);
    assert.equal(existsSync(join(payloadDir, 'node_modules', `sherpa-onnx-${target.os === 'windows' ? 'win' : target.os}-${target.arch}`)), false);
    assert.equal(
      existsSync(join(payloadDir, 'tools', 'archives', `voice-inference-runtime-${target.os}-${target.arch}.tar.gz`)),
      false,
    );
    const zellijBinaryName = target.os === 'windows' ? 'zellij.exe' : 'zellij';
    assert.equal(existsSync(join(payloadDir, 'tools', 'unpacked', zellijBinaryName)), target.os !== 'windows');
    if (target.os !== 'windows') {
      assert.equal(
        readFileSync(join(payloadDir, 'tools', 'unpacked', zellijBinaryName), 'utf8'),
        `zellij 0.44.3 for ${target.arch}-${target.os}\n`,
      );
    }
    for (const gatewayFile of [
      `happier-cliproxyapi-managed${target.exeExt}`,
      'CLIProxyAPI-LICENSE',
      'CLIProxyAPI-THIRD-PARTY-NOTICES',
    ]) {
      assert.equal(existsSync(join(payloadDir, 'tools', 'unpacked', gatewayFile)), false);
    }
    assert.deepEqual(
      JSON.parse(readFileSync(join(payloadDir, 'tools', 'unpacked', '.happier-tools-manifest.json'), 'utf8')),
      {
        platformDir: `${target.arch}-${target.os === 'windows' ? 'win32' : target.os}`,
        tools: { zellij: { version: '0.44.3' } },
      },
    );
    assert.equal(
      readFileSync(join(payloadDir, 'scripts', 'claude_version_utils.cjs'), 'utf8'),
      'module.exports = { getClaudeCliPath: () => "claude", runClaudeCli: () => {} };\n',
    );
    assert.equal(
      readFileSync(join(payloadDir, 'scripts', 'claude_local_launcher.cjs'), 'utf8'),
      'require("./claude_version_utils.cjs");\n',
    );
    assert.equal(
      readFileSync(join(payloadDir, 'scripts', 'childProcessOptions.cjs'), 'utf8'),
      'module.exports = { withWindowsHide: (input) => input };\n',
    );
    assert.equal(
      readFileSync(join(payloadDir, 'scripts', 'runtime', 'loadTransformersFromRuntime.mjs'), 'utf8'),
      'export const env = {}; export async function pipeline() { return () => null; }\n',
    );
    assert.equal(existsSync(join(payloadDir, 'scripts', 'runtime', 'loadVoiceInferenceRuntime.mjs')), false);
    assert.equal(
      readFileSync(join(payloadDir, 'package-dist', 'daemon', 'voiceInference', 'runtime', 'packagedVoiceInferenceRuntime.mjs'), 'utf8'),
      'export const voiceInferenceRuntimeEngine = { warmModel: async () => {}, synthesizeTts: async () => ({ bytes: Buffer.from("wav"), output: { codec: "wav", mimeType: "audio/wav" }, name: "runtime.wav" }), transcribeAudio: async () => ({ text: "runtime", language: "en" }) };\n',
    );
    assert.equal(readFileSync(join(payloadDir, 'scripts', 'shims', 'git'), 'utf8'), '#!/bin/sh\nexit 0\n');
    if (process.platform !== 'win32') {
      assert.equal(readFileSync(join(payloadDir, 'runtime-links', 'internal-link'), 'utf8'), 'inside\n');
      assert.equal(
        existsSync(join(payloadDir, 'node_modules', 'node-pty', 'node_modules', '.bin')),
        false,
        'the completed CLI payload must not retain nested package-manager shims',
      );
      const externalRuntimeTarget = join(tempRoot, 'external-cli-runtime-target.js');
      writeFileSync(externalRuntimeTarget, 'console.log("external cli runtime target");\n', 'utf8');
      for (const [linkName, linkTarget] of [
        ['absolute-link', externalRuntimeTarget],
        ['escaping-relative-link', join('..', '..', 'external-cli-runtime-target.js')],
      ]) {
        await assert.rejects(
          artifacts.buildCliBinaryArtifactPayload({
            repoRoot,
            payloadDir,
            target,
            processCustodyRuntimeExecutablePath: writeProcessCustodyRuntimeFixture(repoRoot, target),
            commandProbe: () => true,
            runCommand: (cmd, args) => materializeProcessCustodyRuntimeFromGoBuild(cmd, args),
            compileBinary: async ({ outfile }) => {
              writeFileSync(outfile, '#!/bin/sh\necho happier\n', 'utf8');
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

test('buildCliBinaryArtifactPayload removes compile-generated node_modules before staging canonical runtime packages', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-cli-compile-node-modules-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const cliDistDir = join(repoRoot, 'apps', 'cli', 'dist');
    const cliScriptsDir = join(repoRoot, 'apps', 'cli', 'scripts');
    const cliRuntimeDir = join(cliScriptsDir, 'runtime');
    const transformersDir = join(repoRoot, 'node_modules', '@huggingface', 'transformers');
    const ortDir = join(repoRoot, 'node_modules', 'onnxruntime-node');
    const nodePtyDir = join(repoRoot, 'node_modules', 'node-pty');
    const homebridgePtyDir = join(repoRoot, 'node_modules', '@homebridge', 'node-pty-prebuilt-multiarch');
    const tarDir = join(repoRoot, 'node_modules', 'tar');
    const chownrDir = join(repoRoot, 'node_modules', 'chownr');

    mkdirSync(cliDistDir, { recursive: true });
    mkdirSync(join(cliScriptsDir, 'shims'), { recursive: true });
    mkdirSync(cliRuntimeDir, { recursive: true });
    mkdirSync(transformersDir, { recursive: true });
    mkdirSync(ortDir, { recursive: true });
    mkdirSync(nodePtyDir, { recursive: true });
    mkdirSync(homebridgePtyDir, { recursive: true });
    mkdirSync(tarDir, { recursive: true });
    mkdirSync(chownrDir, { recursive: true });
    writeFileSync(join(repoRoot, 'package.json'), JSON.stringify({ name: 'repo', private: true }, null, 2));
    writeCliRuntimePackageFixture(repoRoot);
    writeFileSync(
      join(repoRoot, 'apps', 'cli', 'package.json'),
      JSON.stringify(
        {
          name: '@happier-dev/cli',
          version: '0.0.0',
          dependencies: {
            '@huggingface/transformers': '1.0.0',
            'ffmpeg-static': '1.0.0',
            'sherpa-onnx-node': '1.0.0',
            'node-pty': '1.0.0',
            '@homebridge/node-pty-prebuilt-multiarch': '1.0.0',
            tar: '7.0.0',
          },
          bundledDependencies: [
            '@happier-dev/agents',
            '@happier-dev/cli-common',
            '@happier-dev/protocol',
            '@happier-dev/release-runtime',
          ],
        },
        null,
        2,
      ),
      'utf8',
    );
    writeFileSync(join(cliDistDir, 'index.mjs'), 'console.log("cli");\n', 'utf8');
    writePackagedVoiceRuntimeFixture({ cliDistDir, cliRuntimeDir });
    writeFileSync(join(cliScriptsDir, 'childProcessOptions.cjs'), 'module.exports = { withWindowsHide: (input) => input };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_version_utils.cjs'), 'module.exports = { getClaudeCliPath: () => "claude", runClaudeCli: () => {} };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_local_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_remote_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'session_hook_forwarder.cjs'), 'console.log("session");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'permission_hook_forwarder.cjs'), 'console.log("permission");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'ripgrep_launcher.cjs'), 'require("./childProcessOptions.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'terminal_launch_spec_runner.cjs'), 'console.log("terminal launch spec");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'node_pty_relay.cjs'), 'console.log("node pty relay");\n', 'utf8');
    writeFileSync(join(cliRuntimeDir, 'loadTransformersFromRuntime.mjs'), 'export const env = {}; export async function pipeline() { return () => null; }\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'shims', 'git'), '#!/bin/sh\nexit 0\n', 'utf8');
    writeSherpaRuntimePackageFixture(repoRoot);
    writeFfmpegStaticPackageFixture(repoRoot);
    writeFileSync(
      join(transformersDir, 'package.json'),
      JSON.stringify({ name: '@huggingface/transformers', version: '1.0.0', dependencies: { 'onnxruntime-node': '1.0.0' } }, null, 2),
    );
    writeFileSync(join(transformersDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(ortDir, 'package.json'),
      JSON.stringify({ name: 'onnxruntime-node', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(ortDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(nodePtyDir, 'package.json'),
      JSON.stringify({ name: 'node-pty', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(nodePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    writeFileSync(
      join(homebridgePtyDir, 'package.json'),
      JSON.stringify({ name: '@homebridge/node-pty-prebuilt-multiarch', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(homebridgePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    writeFileSync(
      join(tarDir, 'package.json'),
      JSON.stringify({ name: 'tar', version: '7.0.0', type: 'module', dependencies: { chownr: '^3.0.0' } }, null, 2),
      'utf8',
    );
    writeFileSync(join(tarDir, 'index.js'), 'export {};\n', 'utf8');
    writeFileSync(
      join(chownrDir, 'package.json'),
      JSON.stringify({ name: 'chownr', version: '3.0.0', type: 'module' }, null, 2),
      'utf8',
    );
    writeFileSync(join(chownrDir, 'index.js'), 'export const chownr = () => {};\n', 'utf8');
    materializeFixtureCliWorkspaceRuntime({ repoRoot, cliDistDir });

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const target = resolveHostCliBinaryTarget(artifacts);
    await artifacts.buildCliBinaryArtifactPayload({
      repoRoot,
      payloadDir,
      target,
      processCustodyRuntimeExecutablePath: writeProcessCustodyRuntimeFixture(repoRoot, target),
      commandProbe: () => true,
      runCommand: (cmd, args) => {
        materializeProcessCustodyRuntimeFromGoBuild(cmd, args);
        mkdirSync(cliDistDir, { recursive: true });
        writeFileSync(join(cliDistDir, 'index.mjs'), 'console.log("cli");\n', 'utf8');
      },
      compileBinary: async ({ outfile }) => {
        const compileChownrDir = join(payloadDir, 'node_modules', 'chownr');
        const compileTarFsDir = join(payloadDir, 'node_modules', 'tar-fs');
        mkdirSync(compileChownrDir, { recursive: true });
        mkdirSync(compileTarFsDir, { recursive: true });
        writeFileSync(outfile, '#!/bin/sh\necho happier\n', 'utf8');
        writeFileSync(
          join(compileChownrDir, 'package.json'),
          JSON.stringify({ name: 'chownr', version: '1.1.4', main: 'index.js' }, null, 2),
          'utf8',
        );
        writeFileSync(join(compileChownrDir, 'index.js'), 'module.exports = { legacy: true };\n', 'utf8');
        writeFileSync(
          join(compileTarFsDir, 'package.json'),
          JSON.stringify({ name: 'tar-fs', version: '2.1.4', main: 'index.js' }, null, 2),
          'utf8',
        );
        writeFileSync(join(compileTarFsDir, 'index.js'), 'module.exports = { tarFs: true };\n', 'utf8');
      },
    });

    assert.equal(existsSync(join(payloadDir, 'node_modules', 'chownr', 'package.json')), false);
    assert.equal(existsSync(join(payloadDir, 'node_modules', 'tar-fs', 'package.json')), false);
    assert.equal(
      JSON.parse(readFileSync(join(payloadDir, 'node_modules', 'tar', 'node_modules', 'chownr', 'package.json'), 'utf8')).version,
      '3.0.0',
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('buildCliBinaryArtifactPayload snapshots CLI dist before compile/copy so later live-dist churn does not break packaging', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-cli-dist-snapshot-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const cliDistDir = join(repoRoot, 'apps', 'cli', 'dist');
    const cliScriptsDir = join(repoRoot, 'apps', 'cli', 'scripts');
    const cliRuntimeDir = join(cliScriptsDir, 'runtime');
    const cliShimsDir = join(cliScriptsDir, 'shims');
    const transformersDir = join(repoRoot, 'node_modules', '@huggingface', 'transformers');
    const ortDir = join(repoRoot, 'node_modules', 'onnxruntime-node');
    const ortCommonDir = join(repoRoot, 'node_modules', 'onnxruntime-common');
    const nodePtyDir = join(repoRoot, 'node_modules', 'node-pty');
    const homebridgePtyDir = join(repoRoot, 'node_modules', '@homebridge', 'node-pty-prebuilt-multiarch');

    mkdirSync(cliScriptsDir, { recursive: true });
    mkdirSync(cliRuntimeDir, { recursive: true });
    mkdirSync(cliShimsDir, { recursive: true });
    mkdirSync(transformersDir, { recursive: true });
    mkdirSync(ortDir, { recursive: true });
    mkdirSync(ortCommonDir, { recursive: true });
    mkdirSync(nodePtyDir, { recursive: true });
    mkdirSync(homebridgePtyDir, { recursive: true });

    writeFileSync(join(repoRoot, 'package.json'), JSON.stringify({ name: 'repo', private: true }, null, 2));
    writeCliRuntimePackageFixture(repoRoot);
    writePackagedVoiceRuntimeFixture({ cliDistDir, cliRuntimeDir });
    writeFileSync(join(cliScriptsDir, 'childProcessOptions.cjs'), 'module.exports = { withWindowsHide: (input) => input };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_version_utils.cjs'), 'module.exports = { getClaudeCliPath: () => "claude", runClaudeCli: () => {} };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_local_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_remote_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'session_hook_forwarder.cjs'), 'console.log("session");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'permission_hook_forwarder.cjs'), 'console.log("permission");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'ripgrep_launcher.cjs'), 'require("./childProcessOptions.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'terminal_launch_spec_runner.cjs'), 'console.log("terminal launch spec");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'node_pty_relay.cjs'), 'console.log("node pty relay");\n', 'utf8');
    writeFileSync(join(cliRuntimeDir, 'loadTransformersFromRuntime.mjs'), 'export const env = {}; export async function pipeline() { return () => null; }\n', 'utf8');
    writeFileSync(join(cliShimsDir, 'git'), '#!/bin/sh\nexit 0\n', 'utf8');
    writeFileSync(join(cliShimsDir, 'rg'), '#!/bin/sh\nexit 0\n', 'utf8');
    writeSherpaRuntimePackageFixture(repoRoot);
    writeFfmpegStaticPackageFixture(repoRoot);
    writeFileSync(
      join(transformersDir, 'package.json'),
      JSON.stringify({ name: '@huggingface/transformers', version: '1.0.0', dependencies: { 'onnxruntime-node': '1.0.0' } }, null, 2),
    );
    writeFileSync(join(transformersDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(ortDir, 'package.json'),
      JSON.stringify({ name: 'onnxruntime-node', version: '1.0.0', dependencies: { 'onnxruntime-common': '1.0.0' } }, null, 2),
    );
    writeFileSync(join(ortDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(ortCommonDir, 'package.json'),
      JSON.stringify({ name: 'onnxruntime-common', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(ortCommonDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(nodePtyDir, 'package.json'),
      JSON.stringify({ name: 'node-pty', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(nodePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    writeFileSync(
      join(homebridgePtyDir, 'package.json'),
      JSON.stringify({ name: '@homebridge/node-pty-prebuilt-multiarch', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(homebridgePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    writeFileSync(join(cliDistDir, 'index.mjs'), 'export {};\n', 'utf8');
    materializeFixtureCliWorkspaceRuntime({ repoRoot, cliDistDir });
    rmSync(join(cliDistDir, 'index.mjs'));

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const target = resolveHostCliBinaryTarget(artifacts);
    await artifacts.buildCliBinaryArtifactPayload({
      repoRoot,
      payloadDir,
      target,
      processCustodyRuntimeExecutablePath: writeProcessCustodyRuntimeFixture(repoRoot, target),
      commandProbe: () => true,
      runCommand: async (cmd, args) => {
        materializeProcessCustodyRuntimeFromGoBuild(cmd, args);
        mkdirSync(cliDistDir, { recursive: true });
        writeFileSync(join(cliDistDir, 'index.mjs'), 'export { detect } from "./detect-BwxnBwvx.mjs";\n', 'utf8');
        writeFileSync(join(cliDistDir, 'detect-BwxnBwvx.mjs'), 'export const detect = true;\n', 'utf8');
        writeFixtureCliDistWorkspaceRuntimeManifest({ repoRoot, cliDistDir });
      },
      compileBinary: async ({ outfile }) => {
        rmSync(cliDistDir, { recursive: true, force: true });
        writeFileSync(outfile, '#!/bin/sh\necho happier\n', 'utf8');
      },
    });

    assert.equal(readFileSync(join(payloadDir, 'package-dist', 'index.mjs'), 'utf8'), 'export { detect } from "./detect-BwxnBwvx.mjs";\n');
    assert.equal(readFileSync(join(payloadDir, 'package-dist', 'detect-BwxnBwvx.mjs'), 'utf8'), 'export const detect = true;\n');
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('buildCliBinaryArtifactPayload derives bundled workspace packages from apps/cli package.json', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-cli-bundle-manifest-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const cliDistDir = join(repoRoot, 'apps', 'cli', 'dist');
    const cliScriptsDir = join(repoRoot, 'apps', 'cli', 'scripts');
    const cliRuntimeDir = join(cliScriptsDir, 'runtime');
    const transformersDir = join(repoRoot, 'node_modules', '@huggingface', 'transformers');
    const nodePtyDir = join(repoRoot, 'node_modules', 'node-pty');
    const homebridgePtyDir = join(repoRoot, 'node_modules', '@homebridge', 'node-pty-prebuilt-multiarch');

    mkdirSync(cliDistDir, { recursive: true });
    mkdirSync(join(cliScriptsDir, 'shims'), { recursive: true });
    mkdirSync(cliRuntimeDir, { recursive: true });
    mkdirSync(transformersDir, { recursive: true });
    mkdirSync(nodePtyDir, { recursive: true });
    mkdirSync(homebridgePtyDir, { recursive: true });
    writeFileSync(join(repoRoot, 'package.json'), JSON.stringify({ name: 'repo', private: true }, null, 2));
    writeCliRuntimePackageFixture(repoRoot, [
      '@happier-dev/agents',
      '@happier-dev/cli-common',
      '@happier-dev/protocol',
      '@happier-dev/release-runtime',
    ]);
    writeFileSync(join(cliDistDir, 'index.mjs'), 'console.log("cli");\n', 'utf8');
    writePackagedVoiceRuntimeFixture({ cliDistDir, cliRuntimeDir });
    writeFileSync(join(cliScriptsDir, 'childProcessOptions.cjs'), 'module.exports = { withWindowsHide: (input) => input };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_version_utils.cjs'), 'module.exports = { getClaudeCliPath: () => "claude", runClaudeCli: () => {} };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_local_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_remote_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'session_hook_forwarder.cjs'), 'console.log("session");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'permission_hook_forwarder.cjs'), 'console.log("permission");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'ripgrep_launcher.cjs'), 'require("./childProcessOptions.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'terminal_launch_spec_runner.cjs'), 'console.log("terminal launch spec");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'node_pty_relay.cjs'), 'console.log("node pty relay");\n', 'utf8');
    writeFileSync(join(cliRuntimeDir, 'loadTransformersFromRuntime.mjs'), 'export const env = {}; export async function pipeline() { return () => null; }\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'shims', 'git'), '#!/bin/sh\nexit 0\n', 'utf8');
    writeSherpaRuntimePackageFixture(repoRoot);
    writeFfmpegStaticPackageFixture(repoRoot);
    writeFileSync(
      join(transformersDir, 'package.json'),
      JSON.stringify({ name: '@huggingface/transformers', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(transformersDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(nodePtyDir, 'package.json'),
      JSON.stringify({ name: 'node-pty', version: '1.0.0', dependencies: {} }, null, 2),
      'utf8',
    );
    writeFileSync(join(nodePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    writeFileSync(
      join(homebridgePtyDir, 'package.json'),
      JSON.stringify({ name: '@homebridge/node-pty-prebuilt-multiarch', version: '1.0.0', dependencies: {} }, null, 2),
      'utf8',
    );
    writeFileSync(join(homebridgePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    materializeFixtureCliWorkspaceRuntime({ repoRoot, cliDistDir });

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const target = resolveHostCliBinaryTarget(artifacts);
    await artifacts.buildCliBinaryArtifactPayload({
      repoRoot,
      payloadDir,
      target,
      processCustodyRuntimeExecutablePath: writeProcessCustodyRuntimeFixture(repoRoot, target),
      commandProbe: () => true,
      runCommand: (cmd, args) => {
        materializeProcessCustodyRuntimeFromGoBuild(cmd, args);
        mkdirSync(cliDistDir, { recursive: true });
        writeFileSync(join(cliDistDir, 'index.mjs'), 'console.log("cli");\n', 'utf8');
      },
      compileBinary: async ({ outfile }) => {
        writeFileSync(outfile, '#!/bin/sh\necho happier\n', 'utf8');
      },
    });

    assert.equal(existsSync(join(payloadDir, 'node_modules', '@happier-dev', 'connection-supervisor')), false);
    assert.equal(existsSync(join(payloadDir, 'node_modules', '@happier-dev', 'protocol')), true);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('buildCliBinaryArtifactPayload restores runtime sidecars after compile rewrites the payload dir', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-cli-sidecars-after-compile-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const cliDistDir = join(repoRoot, 'apps', 'cli', 'dist');
    const cliScriptsDir = join(repoRoot, 'apps', 'cli', 'scripts');
    const cliRuntimeDir = join(cliScriptsDir, 'runtime');
    const transformersDir = join(repoRoot, 'node_modules', '@huggingface', 'transformers');
    const ortDir = join(repoRoot, 'node_modules', 'onnxruntime-node');
    const nodePtyDir = join(repoRoot, 'node_modules', 'node-pty');
    const homebridgePtyDir = join(repoRoot, 'node_modules', '@homebridge', 'node-pty-prebuilt-multiarch');

    mkdirSync(cliDistDir, { recursive: true });
    mkdirSync(join(cliScriptsDir, 'shims'), { recursive: true });
    mkdirSync(cliRuntimeDir, { recursive: true });
    mkdirSync(transformersDir, { recursive: true });
    mkdirSync(ortDir, { recursive: true });
    mkdirSync(nodePtyDir, { recursive: true });
    mkdirSync(homebridgePtyDir, { recursive: true });
    writeFileSync(join(repoRoot, 'package.json'), JSON.stringify({ name: 'repo', private: true }, null, 2));
    writeCliRuntimePackageFixture(repoRoot);
    writeFileSync(join(cliDistDir, 'index.mjs'), 'console.log("cli");\n', 'utf8');
    writePackagedVoiceRuntimeFixture({ cliDistDir, cliRuntimeDir });
    writeFileSync(join(cliScriptsDir, 'childProcessOptions.cjs'), 'module.exports = { withWindowsHide: (input) => input };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_version_utils.cjs'), 'module.exports = { getClaudeCliPath: () => "claude", runClaudeCli: () => {} };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_local_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_remote_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'session_hook_forwarder.cjs'), 'console.log("session");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'permission_hook_forwarder.cjs'), 'console.log("permission");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'ripgrep_launcher.cjs'), 'require("./childProcessOptions.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'terminal_launch_spec_runner.cjs'), 'console.log("terminal launch spec");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'node_pty_relay.cjs'), 'console.log("node pty relay");\n', 'utf8');
    writeFileSync(join(cliRuntimeDir, 'loadTransformersFromRuntime.mjs'), 'export const env = {}; export async function pipeline() { return () => null; }\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'shims', 'git'), '#!/bin/sh\nexit 0\n', 'utf8');
    writeSherpaRuntimePackageFixture(repoRoot);
    writeFfmpegStaticPackageFixture(repoRoot);
    writeFileSync(
      join(transformersDir, 'package.json'),
      JSON.stringify({ name: '@huggingface/transformers', version: '1.0.0', dependencies: { 'onnxruntime-node': '1.0.0' } }, null, 2),
    );
    writeFileSync(join(transformersDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(ortDir, 'package.json'),
      JSON.stringify({ name: 'onnxruntime-node', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(ortDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(nodePtyDir, 'package.json'),
      JSON.stringify({ name: 'node-pty', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(nodePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    writeFileSync(
      join(homebridgePtyDir, 'package.json'),
      JSON.stringify({ name: '@homebridge/node-pty-prebuilt-multiarch', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(homebridgePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    materializeFixtureCliWorkspaceRuntime({ repoRoot, cliDistDir });

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const target = resolveHostCliBinaryTarget(artifacts);
    await artifacts.buildCliBinaryArtifactPayload({
      repoRoot,
      payloadDir,
      target,
      processCustodyRuntimeExecutablePath: writeProcessCustodyRuntimeFixture(repoRoot, target),
      commandProbe: () => true,
      runCommand: (cmd, args) => {
        materializeProcessCustodyRuntimeFromGoBuild(cmd, args);
        mkdirSync(cliDistDir, { recursive: true });
        writeFileSync(join(cliDistDir, 'index.mjs'), 'console.log("cli");\n', 'utf8');
      },
      compileBinary: async ({ outfile }) => {
        rmSync(payloadDir, { recursive: true, force: true });
        mkdirSync(payloadDir, { recursive: true });
        writeFileSync(outfile, '#!/bin/sh\necho happier\n', 'utf8');
      },
    });

    assert.equal(readFileSync(join(payloadDir, 'scripts', 'claude_local_launcher.cjs'), 'utf8'), 'require("./claude_version_utils.cjs");\n');
    assert.equal(
      readFileSync(join(payloadDir, 'scripts', 'runtime', 'loadTransformersFromRuntime.mjs'), 'utf8'),
      'export const env = {}; export async function pipeline() { return () => null; }\n',
    );
    assert.equal(readFileSync(join(payloadDir, 'scripts', 'shims', 'git'), 'utf8'), '#!/bin/sh\nexit 0\n');
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('buildCliBinaryArtifactPayload stages embeddings runtime packages and externalizes transformers', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'component-artifacts-cli-embeddings-'));
  try {
    const repoRoot = join(tempRoot, 'repo');
    const payloadDir = join(tempRoot, 'payload');
    const cliDistDir = join(repoRoot, 'apps', 'cli', 'dist');
    const cliScriptsDir = join(repoRoot, 'apps', 'cli', 'scripts');
    const cliShimsDir = join(cliScriptsDir, 'shims');
    const cliRuntimeDir = join(cliScriptsDir, 'runtime');
    const transformersDir = join(repoRoot, 'node_modules', '@huggingface', 'transformers');
    const ortDir = join(repoRoot, 'node_modules', 'onnxruntime-node');
    const ortCommonDir = join(repoRoot, 'node_modules', 'onnxruntime-common');
    const nodePtyDir = join(repoRoot, 'node_modules', 'node-pty');
    const homebridgePtyDir = join(repoRoot, 'node_modules', '@homebridge', 'node-pty-prebuilt-multiarch');

    mkdirSync(cliDistDir, { recursive: true });
    mkdirSync(cliShimsDir, { recursive: true });
    mkdirSync(cliRuntimeDir, { recursive: true });
    mkdirSync(transformersDir, { recursive: true });
    mkdirSync(ortDir, { recursive: true });
    mkdirSync(ortCommonDir, { recursive: true });
    mkdirSync(nodePtyDir, { recursive: true });
    mkdirSync(homebridgePtyDir, { recursive: true });
    writeFileSync(join(repoRoot, 'package.json'), JSON.stringify({ name: 'repo', private: true }, null, 2));
    writeCliRuntimePackageFixture(repoRoot);
    writeFileSync(join(cliDistDir, 'index.mjs'), 'console.log("cli");\n', 'utf8');
    writePackagedVoiceRuntimeFixture({ cliDistDir, cliRuntimeDir });
    writeFileSync(join(cliScriptsDir, 'childProcessOptions.cjs'), 'module.exports = { withWindowsHide: (input) => input };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_version_utils.cjs'), 'module.exports = { getClaudeCliPath: () => "claude", runClaudeCli: () => {} };\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_local_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'claude_remote_launcher.cjs'), 'require("./claude_version_utils.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'session_hook_forwarder.cjs'), 'console.log("session");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'permission_hook_forwarder.cjs'), 'console.log("permission");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'ripgrep_launcher.cjs'), 'require("./childProcessOptions.cjs");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'terminal_launch_spec_runner.cjs'), 'console.log("terminal launch spec");\n', 'utf8');
    writeFileSync(join(cliScriptsDir, 'node_pty_relay.cjs'), 'console.log("node pty relay");\n', 'utf8');
    writeFileSync(join(cliRuntimeDir, 'loadTransformersFromRuntime.mjs'), 'export const env = {}; export async function pipeline() { return () => null; }\n', 'utf8');
    writeFileSync(join(cliShimsDir, 'git'), '#!/bin/sh\nexit 0\n', 'utf8');
    writeSherpaRuntimePackageFixture(repoRoot);
    writeFfmpegStaticPackageFixture(repoRoot);
    writeFileSync(
      join(transformersDir, 'package.json'),
      JSON.stringify({ name: '@huggingface/transformers', version: '1.0.0', dependencies: { 'onnxruntime-node': '1.0.0' } }, null, 2),
    );
    writeFileSync(join(transformersDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(ortDir, 'package.json'),
      JSON.stringify({ name: 'onnxruntime-node', version: '1.0.0', dependencies: { 'onnxruntime-common': '1.0.0' } }, null, 2),
    );
    writeFileSync(join(ortDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(ortCommonDir, 'package.json'),
      JSON.stringify({ name: 'onnxruntime-common', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(ortCommonDir, 'index.js'), 'module.exports = {};\n', 'utf8');
    writeFileSync(
      join(nodePtyDir, 'package.json'),
      JSON.stringify({ name: 'node-pty', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(nodePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    writeFileSync(
      join(homebridgePtyDir, 'package.json'),
      JSON.stringify({ name: '@homebridge/node-pty-prebuilt-multiarch', version: '1.0.0', dependencies: {} }, null, 2),
    );
    writeFileSync(join(homebridgePtyDir, 'index.js'), 'module.exports = { spawn() {} };\n', 'utf8');
    materializeFixtureCliWorkspaceRuntime({ repoRoot, cliDistDir });

    const artifacts = await import('../dist/componentArtifacts/index.js');
    const compileCalls = [];
    const target = resolveHostCliBinaryTarget(artifacts);
    await artifacts.buildCliBinaryArtifactPayload({
      repoRoot,
      payloadDir,
      target,
      processCustodyRuntimeExecutablePath: writeProcessCustodyRuntimeFixture(repoRoot, target),
      commandProbe: () => true,
      runCommand: (cmd, args) => {
        materializeProcessCustodyRuntimeFromGoBuild(cmd, args);
        mkdirSync(cliDistDir, { recursive: true });
        writeFileSync(join(cliDistDir, 'index.mjs'), 'console.log("cli");\n', 'utf8');
      },
      compileBinary: async (args) => {
        compileCalls.push(args);
        writeFileSync(args.outfile, '#!/bin/sh\necho happier\n', 'utf8');
      },
    });

    assert.equal(compileCalls.length, 1);
    assert.equal(existsSync(join(payloadDir, 'node_modules', '@huggingface', 'transformers')), false);
    assert.equal(existsSync(join(payloadDir, 'node_modules', 'ffmpeg-static')), true);
    assert.equal(existsSync(join(payloadDir, 'node_modules', 'sherpa-onnx-node')), false);
    assert.equal(existsSync(join(payloadDir, 'node_modules', `sherpa-onnx-${target.os === 'windows' ? 'win' : target.os}-${target.arch}`)), false);
    assert.equal(
      existsSync(join(payloadDir, 'tools', 'archives', `voice-inference-runtime-${target.os}-${target.arch}.tar.gz`)),
      false,
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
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
