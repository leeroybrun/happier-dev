import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { buildPackageDistAtomically } from './build.mjs';

it('builds production dist unchanged when test-only dependencies are unavailable', async () => {
  const packageDir = mkdtempSync(join(tmpdir(), 'cli-common-dist-tests-'));
  try {
    const packageJson = { name: '@fixture/dist-tests', type: 'module', exports: { '.': './dist/index.js' } };
    mkdirSync(join(packageDir, 'src'));
    writeFileSync(join(packageDir, 'package.json'), JSON.stringify(packageJson));
    writeFileSync(join(packageDir, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler',
        strict: true, rootDir: 'src', declaration: true, declarationMap: true, sourceMap: true, types: [] },
      include: ['src/**/*.ts'],
    }));
    writeFileSync(join(packageDir, 'src/index.ts'), 'export const value = 42;\n');
    const build = () => buildPackageDistAtomically({ packageDir, packageJson,
      lockPath: join(packageDir, '.dist-build.lock'),
      // Real compiler/process boundary; bypass only the outer worker indirection.
      runCommandImpl: spawnSync,
      env: { ...process.env, HAPPIER_WORKSPACE_BUILD_MODE: 'strict' },
    });
    await build();
    const snapshot = () => Object.fromEntries(readdirSync(join(packageDir, 'dist'), { recursive: true })
      .map(name => [name, readFileSync(join(packageDir, 'dist', name), 'utf8')]));
    const baseline = snapshot();
    for (const name of ['unit.test.ts', 'unit.spec.ts', 'unit.testSupport.ts', 'contract.test-d.ts',
      'test/support.ts', 'testSupport/support.ts', 'test-d/support.ts']) {
      const path = join(packageDir, 'src', name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, "import { missing } from '@unresolvable/test-only'; export const test = missing;\n");
    }
    await build();
    expect(snapshot()).toEqual(baseline);
    const projectPath = join(packageDir, 'tsconfig.json');
    const config = JSON.parse(readFileSync(projectPath, 'utf8'));
    config.files = ['src/index.ts', 'src/unit.test.ts', 'src/test/support.ts'];
    writeFileSync(projectPath, JSON.stringify(config));
    await build();
    expect(snapshot()).toEqual(baseline);
    // The normal typecheck project still includes tests and reports their missing dependency.
    const { resolveTypeScriptBuildInvocation } = await import('./packageDistBuildPhases.mjs');
    const invocation = resolveTypeScriptBuildInvocation({ packageDir,
      repoRoot: resolve(import.meta.dirname, '../../..'), outDir: join(packageDir, 'checked'),
      env: { ...process.env, HAPPIER_WORKSPACE_BUILD_MODE: 'strict' } });
    const checked = spawnSync(invocation.command, invocation.args, { cwd: packageDir,
      env: { ...process.env, ...invocation.compilerThreadEnv }, encoding: 'utf8' });
    expect(checked.status).not.toBe(0);
    expect(`${checked.stdout}${checked.stderr}`).toContain('@unresolvable/test-only');
  } finally {
    rmSync(packageDir, { recursive: true, force: true });
  }
}, 120_000);
