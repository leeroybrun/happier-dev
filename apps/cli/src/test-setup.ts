/**
 * Test setup file for vitest
 *
 * Global setup that runs ONCE before all tests
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { execOrThrow, type RunCommand } from '@happier-dev/cli-common/componentArtifacts'
import { prepareNativeCustody, readStaleNativeCustody } from '../scripts/prepareNativeCustody'

export {
  assertSessionTargetArtifactsCurrent,
  prepareNativeCustody,
  readStaleNativeCustody,
  resolveNativeCustodyTarget,
  resolveSessionHolderSourcePath,
  type NativeCustodyPreparationOptions,
} from '../scripts/prepareNativeCustody'

import { resolvePnpmCommandInvocation } from '../../../scripts/workspaces/execPnpmCommand.mjs'
import { createWorkspaceChildBuildEnv } from '../../../scripts/workspaces/workspaceChildBuildEnv.mjs'
import { ensureBuildArtifactsReadyOnce } from './testSetupBuildCoordinator'
import { isCliTestBuildSkipped } from '../scripts/vitestPreparation.mjs'

/** A list names workspace packages: they and what they depend on are built, and nothing else. */
export type CliTestBuildMode = 'none' | 'full' | readonly string[]

type CliTestSetupDependencies = {
  platform: NodeJS.Platform
  resolveProjectRoot: () => string
  ensureDistBuiltOnce: (projectRoot: string) => Promise<void>
  buildPackages: (projectRoot: string, packages: readonly string[]) => void
  runCommand: RunCommand
}

type CliTestSetupOptions = {
  buildMode?: CliTestBuildMode
  dependencies?: Partial<CliTestSetupDependencies>
}

function resolveCliProjectRoot(): string {
  const __dirname = dirname(fileURLToPath(import.meta.url))
  return resolve(__dirname, '..')
}

function resolveRepoRoot(projectRoot: string): string {
  let dir = resolve(projectRoot)
  for (let index = 0; index < 5; index += 1) {
    if (existsSync(join(dir, 'package.json')) && existsSync(join(dir, 'pnpm-lock.yaml')) && existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      return dir
    }
    const parent = resolve(dir, '..')
    if (parent === dir) break
    dir = parent
  }
  return resolve(projectRoot, '..', '..')
}

function resolveDistEntrypointPath(projectRoot: string): string {
  return join(projectRoot, 'dist', 'index.mjs')
}

function resolveBuildLockPath(projectRoot: string): string {
  return join(resolveRepoRoot(projectRoot), '.project', 'tmp', 'cli-dist-build.lock')
}

function spawnPnpmSync(args: readonly string[], cwd: string, env = process.env) {
  const invocation = resolvePnpmCommandInvocation(args, { npmExecPath: env.npm_execpath })
  return spawnSync(invocation.command, invocation.args, {
    cwd,
    env,
    stdio: 'pipe',
    encoding: 'utf8',
    ...(invocation.windowsVerbatimArguments
      ? { windowsVerbatimArguments: invocation.windowsVerbatimArguments }
      : {}),
  })
}

function runCliTestBuildScript(script: 'build:shared' | 'prebuild' | 'build:prepared', projectRoot: string, env: NodeJS.ProcessEnv, args: readonly string[] = []) {
  const buildResult = spawnPnpmSync(['run', script, ...args], projectRoot, env)

  if (buildResult.error) {
    throw new Error(`CLI test globalSetup failed to run ${script}: ${buildResult.error.message}`)
  }

  if ((buildResult.status ?? 1) !== 0) {
    const exitCode = typeof buildResult.status === 'number' ? buildResult.status : 'unknown'
    const stdout = typeof buildResult.stdout === 'string' ? buildResult.stdout.trim() : ''
    const stderr = typeof buildResult.stderr === 'string' ? buildResult.stderr.trim() : ''
    const details = [stdout ? `stdout:\n${stdout}` : '', stderr ? `stderr:\n${stderr}` : '']
      .filter(Boolean)
      .join('\n\n')

    throw new Error(
      `CLI test globalSetup ${script} failed (exit ${exitCode})${details ? `\n\n${details}` : ''}`,
    )
  }
}

function buildPackages(projectRoot: string, packages: readonly string[]): void {
  runCliTestBuildScript('build:shared', projectRoot, {
    ...createWorkspaceChildBuildEnv({ heldLockValue: process.env.HAPPIER_WORKSPACE_DIST_BUILD_LOCK_HELD }),
    HAPPIER_SOURCE_DEV_SHARED_DEPS_WORKSPACES: packages.join(','),
  }, ['--source-dev'])
}

async function ensureDistBuiltOnce(projectRoot: string): Promise<void> {
  // Native/source-only preparation imports this module too. Load the compiled
  // dist owners only for a consumer that actually needs the compiled payload.
  const inputOwnerUrl = new URL('../../stack/scripts/utils/proc/cli_runtime_inputs.mjs', import.meta.url).href
  const readinessOwnerUrl = new URL('../../stack/scripts/utils/proc/pm.mjs', import.meta.url).href
  const [{ readHappyCliRuntimeInputFreshness }, { isCliDistFreshForInputs }] = await Promise.all([
    import(inputOwnerUrl) as Promise<typeof import('../../stack/scripts/utils/proc/cli_runtime_inputs.mjs')>,
    import(readinessOwnerUrl) as Promise<typeof import('../../stack/scripts/utils/proc/pm.mjs')>,
  ])
  const distEntrypoint = resolveDistEntrypointPath(projectRoot)
  await ensureBuildArtifactsReadyOnce({
    lockPath: resolveBuildLockPath(projectRoot),
    markerPaths: [distEntrypoint],
    lockLabel: 'CLI dist build',
    isReady: async () => isCliDistFreshForInputs(
      distEntrypoint,
      await readHappyCliRuntimeInputFreshness(projectRoot),
    ),
    prepareBuild: () => runCliTestBuildScript('prebuild', projectRoot, createWorkspaceChildBuildEnv({
      heldLockValue: process.env.HAPPIER_WORKSPACE_DIST_BUILD_LOCK_HELD,
    })),
    runBuild: ({ heldLockValue }) => {
      runCliTestBuildScript('build:prepared', projectRoot, createWorkspaceChildBuildEnv({ heldLockValue }))

      if (!existsSync(distEntrypoint)) {
        throw new Error(`CLI test globalSetup build completed, but dist entrypoint is missing: ${distEntrypoint}`)
      }
    },
  })
}

async function assertNativeCustodyBuilt(projectRoot: string): Promise<void> {
  const stale = await readStaleNativeCustody(projectRoot)
  if (!stale.length) return
  const build = `node --import ./packages/cli-common/registerSourceRuntime.mjs --input-type=module -e 'await (await import(process.cwd() + "/apps/cli/src/test-setup.ts")).prepareNativeCustody(process.cwd() + "/apps/cli", undefined, { sessionTargets: false })'`
  const missing = stale.filter(path => !existsSync(path))
  if (missing.length) {
    throw new Error(`CLI source tests need native programs that are not built: ${missing.join(', ')}\nBuild them in the repository root: ${build}`)
  }
  // Few tests start these programs, and in a shared checkout the open edit is mostly somebody else's.
  console.warn(`[native-custody] older than their sources: ${stale.join(', ')}\nA test that starts them runs the older program. Whoever changed the sources builds them in the repository root: ${build}`)
}

export async function setup(options: CliTestSetupOptions = {}) {
  // Extend test timeout for integration tests
  process.env.VITEST_POOL_TIMEOUT = '60000'

  const dependencies: CliTestSetupDependencies = {
    platform: process.platform,
    resolveProjectRoot: resolveCliProjectRoot,
    ensureDistBuiltOnce,
    buildPackages,
    runCommand: execOrThrow,
    ...options.dependencies,
  }

  const buildSkipped = isCliTestBuildSkipped()
  const buildMode = buildSkipped ? 'none' : options.buildMode ?? 'full'
  const projectRoot = dependencies.resolveProjectRoot()

  // POSIX public dispatch prepares current native source before charging the
  // test payload. Windows has no such preflight by default; full/artifact setup
  // retains its producer phase unless a caller explicitly says preparation was
  // skipped. Source collection itself must not compile after that handoff.
  if (buildSkipped || (buildMode === 'none' && dependencies.platform !== 'win32')) {
    await assertNativeCustodyBuilt(projectRoot)
  } else {
    // Integration tests, which name their packages, place no Session in a container.
    await prepareNativeCustody(projectRoot, dependencies.runCommand, { sessionTargets: typeof buildMode === 'string' })
  }
  if (buildMode === 'none') return

  if (buildMode === 'full') {
    // Public validation prepares workspace dependencies before admission.
    // A cold/stale dist still goes through build's canonical prebuild; current
    // artifacts must not start another workspace publisher inside the reader.
    await dependencies.ensureDistBuiltOnce(projectRoot)
  } else if (buildMode.length > 0) {
    dependencies.buildPackages(projectRoot, buildMode)
  }
}

export default async function globalSetup() {
  await setup()
}
