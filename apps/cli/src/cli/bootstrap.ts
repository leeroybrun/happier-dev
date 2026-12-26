import { dirname } from 'node:path';
import * as tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import packageJson from '../../package.json' with { type: 'json' };
import { resolveManagedCliReleaseChannelSync } from '@happier-dev/cli-common/firstPartyRuntime/resolveManagedCliReleaseChannel';
import { resolveNpmPackageNameOverride } from '@happier-dev/cli-common/update';
import { CLI_API_TOKEN_ENV, CLI_API_TOKEN_HANDOFF_ENV } from '@/auth/cliApiTokenEnvironmentCore';
import { readCliProcessArgs } from '@/cli/processArgs';
import { maybeReexecToRuntime } from '@/cli/runtime/update/runtimeReexec';
import { resolveCliHappyHomeDir } from '@/configuration/resolveCliHappyHomeDir';
import { applyDaemonAutostartEnvForInvocation } from '@/daemon/daemonAutostartPolicy';
import { applyRuntimeContextPrefixEnv, parseRuntimeContextPrefixArgs } from '@/utils/env/runtimeContextArgv';
import { applyStackSessionPriority } from '@/utils/process/applyStackSessionPriority';
import { installConsoleWriteErrorGuards, shouldInstallConsoleWriteErrorGuards } from '@/utils/writeConsoleBestEffort';

function isToolTraceEnvEnabled(raw: string | undefined): boolean {
  const normalized = raw?.trim().toLowerCase();
  if (!normalized) return false;
  return normalized !== '0' && normalized !== 'false' && normalized !== 'no' && normalized !== 'off';
}

function hasTerminalRuntimeFlagArg(args: readonly string[]): boolean {
  for (const arg of args) {
    if (arg === '--') return false;
    if (arg.startsWith('--happy-')) return true;
  }
  return false;
}

function hasAmbientCliApiTokenEnv(env: NodeJS.ProcessEnv): boolean {
  return Object.keys(env).some((key) => {
    const name = key.toUpperCase();
    return name === CLI_API_TOKEN_ENV || name === CLI_API_TOKEN_HANDOFF_ENV;
  });
}

function isDirectLocalDaemonStatusArgs(args: readonly string[]): boolean {
  if (args[0] !== 'daemon' || args[1] !== 'status') return false;
  for (let index = 2; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === '--json' || arg === '--all' || arg === '-h' || arg === '--help') continue;
    if (arg === '--desktop-bundle-id') {
      const value = args[index + 1];
      if (typeof value !== 'string' || value.length === 0 || value.startsWith('-')) return false;
      index += 1;
      continue;
    }
    return false;
  }
  return true;
}

function isDirectLocalDaemonStopArgs(args: readonly string[]): boolean {
  if (args[0] !== 'daemon' || args[1] !== 'stop') return false;
  for (let index = 2; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === '--json' || arg === '--all' || arg === '--kill-sessions' || arg === '-h' || arg === '--help') continue;
    return false;
  }
  return true;
}

function isDirectLocalAuthStatusArgs(args: readonly string[]): boolean {
  if (args[0] !== 'auth' || args[1] !== 'status') return false;
  for (let index = 2; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === '--json') continue;
    return false;
  }
  return true;
}

function isDirectPluginsPackArgs(args: readonly string[]): boolean {
  if (args[0] !== 'plugins' || args[1] !== 'pack') return false;
  for (let index = 2; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === '--') return true;
    if (arg === '--json' || arg === '-h' || arg === '--help') continue;
    if (arg === '--out' || arg === '--sdk-registry') {
      const value = args[index + 1];
      if (typeof value !== 'string' || value.length === 0) return false;
      index += 1;
      continue;
    }
    if (arg.startsWith('--out=') || arg.startsWith('--sdk-registry=')) continue;
    if (arg.startsWith('-')) return false;
  }
  return true;
}

let defaultTlsCaCertificatesApplied = false;
export function ensureDefaultTlsCaCertificates(): void {
  if (defaultTlsCaCertificatesApplied) return;
  defaultTlsCaCertificatesApplied = true;
  // Extend process defaults before dispatch opens HTTPS or WebSocket connections.
  // The bundled Node supports this API. Older system Node runtimes retain their defaults.
  if (typeof tls.setDefaultCACertificates === 'function') {
    tls.setDefaultCACertificates([...tls.getCACertificates('default'), ...tls.getCACertificates('system')]);
  }
}

export async function runCliBootstrap(entrypointUrl: string): Promise<void> {
  try {
    if (process.platform === 'win32') {
      const [{ joinCurrentWindowsSessionProcessCustody }, { ensureWindowsUtf8CodePage }] = await Promise.all([
        import('@/subprocess/supervision/processCustody'),
        import('@/utils/platform/windows/ensureWindowsUtf8CodePage'),
      ]);
      const custody = await joinCurrentWindowsSessionProcessCustody();
      if (custody?.state === 'unavailable') {
        const { logger } = await import('@/ui/logger');
        logger.debug('[process-custody] session Job join unavailable');
      }
      // Best-effort Windows console hardening for Unicode output (workaround for upstream reports of mojibake when
      // launching via npm-generated wrappers). Opt-out via HAPPIER_WINDOWS_UTF8_CODEPAGE=0.
      ensureWindowsUtf8CodePage();
    }
    applyStackSessionPriority();
    if (shouldInstallConsoleWriteErrorGuards({ processVersions: process.versions })) {
      installConsoleWriteErrorGuards();
    }
    if (isToolTraceEnvEnabled(process.env.HAPPIER_STACK_TOOL_TRACE)) {
      const { initToolTraceIfEnabled } = await import('@/agent/tools/trace/toolTrace');
      initToolTraceIfEnabled();
    }
    const cliRootDir = dirname(dirname(fileURLToPath(entrypointUrl)));
    const normalizedArgv = readCliProcessArgs();
    applyRuntimeContextPrefixEnv(normalizedArgv, process.env);
    const publicReleaseRing = resolveManagedCliReleaseChannelSync({
      processEnv: process.env,
      argv: process.argv,
    }).ringId;
    const happyHomeDir = resolveCliHappyHomeDir(process.env, publicReleaseRing);
    const updatePackageName = resolveNpmPackageNameOverride({
      envValue: process.env.HAPPIER_CLI_UPDATE_PACKAGE_NAME,
      fallback: packageJson.name,
    });
    await maybeReexecToRuntime({
      argv: normalizedArgv,
      cliRootDir,
      homeDir: happyHomeDir,
      publicReleaseRing,
      packageName: updatePackageName,
      env: process.env,
    });
    const runtimeContextParsed = parseRuntimeContextPrefixArgs(normalizedArgv);
    const localCandidateArgs = runtimeContextParsed.args;
    const noAmbientApiToken = !hasAmbientCliApiTokenEnv(process.env);
    if (noAmbientApiToken && isDirectLocalDaemonStatusArgs(localCandidateArgs)) {
      if (localCandidateArgs.includes('--all')) {
        ensureDefaultTlsCaCertificates();
      }
      if (process.stderr.isTTY && !localCandidateArgs.includes('--json')) {
        const { maybeAutoUpdateNotice } = await import('@/cli/runtime/update/autoUpdateNotice');
        maybeAutoUpdateNotice({
          argv: normalizedArgv,
          isTTY: true,
          homeDir: happyHomeDir,
          cliRootDir,
          env: process.env,
          publicReleaseRing,
        });
      }
      const { handleDaemonStatusCommand } = await import('@/cli/commands/daemonStatus');
      await handleDaemonStatusCommand(localCandidateArgs);
      return;
    }
    if (noAmbientApiToken && isDirectLocalDaemonStopArgs(localCandidateArgs)) {
      if (process.stderr.isTTY && !localCandidateArgs.includes('--json')) {
        const { maybeAutoUpdateNotice } = await import('@/cli/runtime/update/autoUpdateNotice');
        maybeAutoUpdateNotice({
          argv: normalizedArgv,
          isTTY: true,
          homeDir: happyHomeDir,
          cliRootDir,
          env: process.env,
          publicReleaseRing,
        });
      }
      const { handleDaemonControlCliCommand } = await import('@/cli/commands/daemonControl');
      await handleDaemonControlCliCommand({ args: localCandidateArgs, rawArgv: process.argv, terminalRuntime: null });
      return;
    }
    if (noAmbientApiToken && isDirectLocalAuthStatusArgs(localCandidateArgs)) {
      const {
        hasStoredCredentialsFileSync,
        resolveLightweightActiveServerContext,
      } = await import('@/daemon/lightweightLocalState');
      const lightCtx = resolveLightweightActiveServerContext(process.env, process.argv);
      if (lightCtx && !hasStoredCredentialsFileSync(lightCtx)) {
        const json = localCandidateArgs.includes('--json');
        if (process.stderr.isTTY && !json) {
          const { maybeAutoUpdateNotice } = await import('@/cli/runtime/update/autoUpdateNotice');
          maybeAutoUpdateNotice({
            argv: normalizedArgv,
            isTTY: true,
            homeDir: happyHomeDir,
            cliRootDir,
            env: process.env,
            publicReleaseRing,
          });
        }
        if (json) {
          const { printJsonEnvelope } = await import('@/cli/output/jsonEnvelope');
          await printJsonEnvelope({
            ok: false,
            kind: 'auth_status',
            error: { code: 'not_authenticated', credentialState: 'missing' },
          });
          return;
        }
        const { cmd, fail, gray, sectionTitle } = await import('@happier-dev/cli-common/output');
        console.log(sectionTitle('Authentication'));
        console.log(fail('Not authenticated'));
        console.log(gray(`  Run ${cmd('happier auth login')} to sign in.`));
        return;
      }
    }
    if (noAmbientApiToken && isDirectPluginsPackArgs(localCandidateArgs)) {
      const hasHttpsSdkRegistry = localCandidateArgs.some((arg, idx) => (
        (arg === '--sdk-registry' && (localCandidateArgs[idx + 1] ?? '').startsWith('https://'))
        || arg.startsWith('--sdk-registry=https://')
      ));
      if (hasHttpsSdkRegistry) ensureDefaultTlsCaCertificates();
      if (process.stderr.isTTY && !localCandidateArgs.includes('--json')) {
        const { maybeAutoUpdateNotice } = await import('@/cli/runtime/update/autoUpdateNotice');
        maybeAutoUpdateNotice({
          argv: normalizedArgv,
          isTTY: true,
          homeDir: happyHomeDir,
          cliRootDir,
          env: process.env,
          publicReleaseRing,
        });
      }
      const { handlePluginsCliCommand } = await import('@/cli/commands/plugins');
      await handlePluginsCliCommand({ args: localCandidateArgs, rawArgv: process.argv, terminalRuntime: null });
      return;
    }
    if (noAmbientApiToken && localCandidateArgs[0] === 'session-host' && localCandidateArgs.length !== 1) {
      const { fail } = await import('@happier-dev/cli-common/output');
      console.error(fail('session-host takes no arguments'));
      process.exitCode = 1;
      return;
    }
    ensureDefaultTlsCaCertificates();
    const isDirectSessionHostCandidate = normalizedArgv.length === 1
      && normalizedArgv[0] === 'session-host'
      && !process.stderr.isTTY
      && noAmbientApiToken;
    if (isDirectSessionHostCandidate) {
      const [, { configuration }] = await Promise.all([
        import('../configureZodLocale'),
        import('@/configuration'),
      ]);
      if (configuration.organizationPolicy.status !== 'invalid') {
        // The daemon supplies the Home and the host endpoint checks its process birth.
        // Runner CLI dispatch belongs to the first authorized add, or intent preload.
        const { handleSessionHostCliCommand } = await import('@/cli/commands/sessionHost');
        applyDaemonAutostartEnvForInvocation({ args: normalizedArgv, env: process.env });
        if (process.env.DEBUG) {
          const { logger } = await import('@/ui/logger');
          logger.debug('Starting happy CLI: session-host');
        }
        await handleSessionHostCliCommand({ args: normalizedArgv, rawArgv: process.argv, terminalRuntime: null });
        return;
      }
    }
    const needsTerminalRuntimeFlagParsing = hasTerminalRuntimeFlagArg(runtimeContextParsed.args);
    const [, { maybeAutoUpdateNotice }, { dispatchCli }, parseArgsModule] = await Promise.all([
      import('../configureZodLocale'),
      import('@/cli/runtime/update/autoUpdateNotice'),
      import('@/cli/dispatch'),
      needsTerminalRuntimeFlagParsing ? import('@/cli/parseArgs') : Promise.resolve(null),
    ]);
    maybeAutoUpdateNotice({
      argv: normalizedArgv,
      isTTY: Boolean(process.stderr.isTTY),
      homeDir: happyHomeDir,
      cliRootDir,
      env: process.env,
      publicReleaseRing,
    });
    const { args, terminalRuntime } = parseArgsModule
      ? parseArgsModule.parseCliArgs(normalizedArgv)
      : { args: runtimeContextParsed.args, terminalRuntime: null };
    await dispatchCli({ args, terminalRuntime, rawArgv: process.argv });
  } catch (error) {
    const [{ logger }, { fail }] = await Promise.all([
      import('@/ui/logger'),
      import('@happier-dev/cli-common/output'),
    ]);
    logger.fatal(error);
    console.error(fail(error instanceof Error ? error.message : 'Unknown error'));
    if (process.env.DEBUG) {
      console.error(error);
    }
    process.exitCode = 1;
  }
}
