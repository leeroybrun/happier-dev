import { isDaemonNativeBuildInput } from '../build/sourceRuntimeNativeInputs.mjs';
/** After a seat's checkout moved: restart its running test computers, but only when they load
 * one of the changed files. Each keeps its identity, its sign-in and its Sessions. */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { directSourceEditsReach } from '../runtime/launch/directSourceRuntime.mjs';
import { isDevRuntimeReloadIgnoredPath } from '../utils/dev/watchSignature.mjs';
import { resolveStackEnvPath } from '../utils/paths/paths.mjs';
import { resolveHappyCliRuntimeInputGroups } from '../utils/proc/cli_runtime_inputs.mjs';

export async function computersLoadChange({ repoDir, stackBaseDir, changed }) {
  if (changed.some(path => isDaemonNativeBuildInput(path.replaceAll('\\', '/')))) return true;
  const inputs = resolveHappyCliRuntimeInputGroups({ cliDir: join(repoDir, 'apps/cli') }).flatMap(group => group.paths);
  const relevant = changed.map(path => resolve(repoDir, path)).filter(path => !isDevRuntimeReloadIgnoredPath(path)
    && inputs.some(input => path === input || path.startsWith(input + sep)));
  if (!relevant.length) return false;
  const lists = join(stackBaseDir, 'cache/direct-source-loaded/daemon');
  const names = existsSync(lists) ? readdirSync(lists) : [];
  if (!names.length) return true;
  const reached = await Promise.all(names.map(name => directSourceEditsReach(
    { loadedSource: { path: join(lists, name), preparedAtMs: 0 } }, async () => relevant)));
  return reached.includes(true);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [stackName, from] = process.argv.slice(2);
  const rootDir = fileURLToPath(new URL('../..', import.meta.url));
  const repoDir = resolve(rootDir, '../..');
  const { baseDir: stackBaseDir } = resolveStackEnvPath(stackName);
  const changed = execFileSync('git', ['-C', repoDir, 'diff', '--name-only', '-z', from, 'HEAD'],
    { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean);
  if (await computersLoadChange({ repoDir, stackBaseDir, changed })) {
    const [{ readRunningStackIdentityDaemons, restartStackIdentityDaemons }, { runStackDaemonCommand }, { withStackEnv },
      { resolveStackServerEndpoint }, { getCliHomeDirFromEnvOrDefault }] = await Promise.all([
      import('../stack/identity_daemon_reload.mjs'), import('../stack/stack_daemon_command.mjs'),
      import('../stack/stack_environment.mjs'), import('../utils/server/urls.mjs'), import('../utils/stack/dirs.mjs')]);
    await withStackEnv({ stackName, fn: async ({ env, runtimeState }) => {
      const { internalServerUrl: serverUrl } = await resolveStackServerEndpoint({ env, stackName, runtimeState });
      const skipped = [];
      const identities = await readRunningStackIdentityDaemons({ runtimeState, stackName, serverUrl, env, skipped,
        cliHomeDir: getCliHomeDirFromEnvOrDefault({ stackBaseDir, env }) });
      const { failures } = await restartStackIdentityDaemons({ rootDir, stackName, identities, skipped, stackBaseDir, env }, {
        startIdentityDaemonImpl: identity => runStackDaemonCommand({ rootDir, stackName, env, json: true, emitResult: false,
          argv: ['restart', `--identity=${identity}`] }),
      });
      if (failures.length) process.exitCode = 1;
    } });
  }
}
