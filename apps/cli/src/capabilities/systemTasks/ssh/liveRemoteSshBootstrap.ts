import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { link, mkdtemp, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { installRemoteCli } from '@happier-dev/cli-common/systemTasks/nativeRemoteSshBootstrap';
import type { ManagedMachineEnrollmentIdentityV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import type { ManagedNativeBootstrapIO } from '@/machines/managed/enrollment';
import { ManagedMachineControllerError } from '@/machines/managed/controllerErrors';
import type { MachineProvisionerNativeCauseV1 } from '@happier-dev/protocol/machines/managed/providerFactsV1';

import * as relayHost from '@happier-dev/cli-common/relayHost';
import * as systemTasks from '@happier-dev/cli-common/systemTasks';
import type {
  RemoteFirstPartyCommandResult,
  RemoteHostTrustResolution,
  SystemTaskSshConnectionConfig,
} from '@happier-dev/cli-common/systemTasks';
import type { SystemTaskJsonObject } from '@happier-dev/protocol';
import type { SshCommandFailurePhase } from '@happier-dev/protocol/ssh/commandFailure';
import {
  resolvePublicReleaseRingIdForLabel,
  type PublicReleaseRingLabel,
} from '@happier-dev/release-runtime/releaseRings';

import { approveTerminalAuthRequest } from '@/auth/terminalAuthApproval';
import { presentPhoneApprovalInTerminal } from '@/auth/presentUserApproval';
import {
  parseCliDirectHomeQrTaskStreamEvent,
  presentCliDirectHomeQrInvite,
  type CliDirectHomeQrResult,
} from '@/auth/directHomeQr/runCliDirectHomeQr';
import { findAvailableLoopbackPort, isLoopbackPortAvailable } from '@/cloud/loopbackPort';
import { configuration } from '@/configuration';
import { fetchWithConfiguredHomeTransport } from '@/utils/proxy/resolveHomeTransportForUrl';
import { readActiveServerFromSettingsFile, resolveServerSelection } from '@/configuration/serverSelection';
import { readStoredCredentials } from '@/persistence';
import { isServerIdFilesystemSafe } from '@/server/serverId';
import { isLoopbackServerHost } from '@/server/serverUrlClassification';
import { createLivePersonalHomeOperations } from '../relayRuntime/liveRelayRuntime';

import { buildRemoteBootstrapCommand } from './remoteBootstrapCommandBuilder';
import { sshCommandError, sshCommandFailure } from './sshCommandFailure';
import {
  parseJsonLinesBestEffort,
  safeBashSingleQuote,
  type SshAuth,
} from './sshTransport';
import {
  buildSshKeyscanInvocation,
  OpenSshExecutionError,
  runOpenSshCommand,
  readKnownHostsTextSyncWithFs,
  resolveDefaultKnownHostsPath,
  runOpenSshRemoteCommand,
  transferOpenSshFile as transferOpenSshFileBoundary,
  withOpenSshLocalPortForward,
  type OpenSshAuth,
} from '@happier-dev/cli-common/ssh';

type JsonRecord = Record<string, unknown>;
type RemoteCommandResult = Readonly<{ status: number; stdout: string; stderr: string }>;

async function transferOpenSshFile(params: Parameters<typeof transferOpenSshFileBoundary>[0]): Promise<void> {
  try {
    await transferOpenSshFileBoundary(params);
  } catch (error) {
    params.signal?.throwIfAborted();
    throw sshCommandFailure(error instanceof Error ? error : '');
  }
}

function resolveKnownHostsPath(
  ssh: SystemTaskSshConnectionConfig,
  knownHostsMode: 'app' | 'system',
): string | undefined {
  if (knownHostsMode === 'system') {
    return undefined;
  }
  return String(ssh.knownHostsPath ?? '').trim() || resolveDefaultKnownHostsPath(configuration.happyHomeDir);
}

function readKnownHostsText(knownHostsPath: string | undefined): string {
  return readKnownHostsTextSyncWithFs(knownHostsPath, { readFileSync });
}

function parseSshTarget(target: string): Readonly<{ host: string; port?: number }> {
  const raw = String(target ?? '').trim();
  const withoutUser = raw.includes('@') ? raw.slice(raw.lastIndexOf('@') + 1) : raw;
  const bracketMatch = /^\[(.+)\](?::(\d+))?$/u.exec(withoutUser);
  if (bracketMatch) {
    return {
      host: bracketMatch[1],
      ...(bracketMatch[2] ? { port: Number(bracketMatch[2]) } : {}),
    };
  }
  const colonParts = withoutUser.split(':');
  if (colonParts.length === 2 && /^\d+$/u.test(colonParts[1] ?? '')) {
    return {
      host: colonParts[0] ?? withoutUser,
      port: Number(colonParts[1]),
    };
  }
  return { host: withoutUser };
}

function formatKnownHostsHostToken(params: Readonly<{ host: string; port?: number }>): string {
  const host = String(params.host ?? '').trim();
  const port = params.port;
  if (!host) return host;
  if (!port || !Number.isFinite(port) || port <= 0 || port === 22) return host;
  return `[${host}]:${Math.floor(port)}`;
}

function parseLoopbackPort(url: string | undefined): number | null {
  const normalized = String(url ?? '').trim();
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    if (!isLoopbackServerHost(normalized)) return null;
    if (parsed.port) {
      const port = Number(parsed.port);
      if (Number.isFinite(port) && port > 0 && port <= 65535) return Math.floor(port);
    }
    if (parsed.protocol === 'https:') return 443;
    if (parsed.protocol === 'http:') return 80;
    return null;
  } catch {
    return null;
  }
}

function resolveSshAuthForTunnel(ssh: SystemTaskSshConnectionConfig): OpenSshAuth | null {
  if (ssh.auth === 'keyfile') {
    const identityFile = String(ssh.identityFile ?? '').trim();
    if (!identityFile) {
      return null;
    }
    return { mode: 'keyFile', privateKeyPath: identityFile };
  }
  if (ssh.auth === 'password') {
    return null;
  }
  return { mode: 'agent' };
}

async function resolveLegacyApprovalSelection(
  relay: Readonly<{ relayUrl: string; publicRelayUrl?: string; webappUrl?: string }>,
  useAmbientLocalRoute = true,
): Promise<Required<Pick<Parameters<typeof approveTerminalAuthRequest>[0], 'target' | 'accountCredentials'>>> {
  const relayUrl = relay.relayUrl.trim();
  const publicRelayUrl = relay.publicRelayUrl?.trim();
  const currentPublicUrl = (process.env.HAPPIER_PUBLIC_SERVER_URL ?? '').trim();
  const currentLocalUrl = (process.env.HAPPIER_LOCAL_SERVER_URL ?? '').trim();
  const explicitPublicUrl = publicRelayUrl && publicRelayUrl !== relayUrl ? publicRelayUrl : null;
  const retainCurrentLocalRoute = useAmbientLocalRoute && !explicitPublicUrl && currentPublicUrl && currentLocalUrl && relayUrl === currentPublicUrl;
  let webappUrl = relay.webappUrl?.trim() ?? '';
  if (!webappUrl) {
    try {
      webappUrl = new URL(relayUrl).origin;
    } catch {
      webappUrl = relayUrl;
    }
  }
  const activeServerId = process.env.HAPPIER_ACTIVE_SERVER_ID?.trim();
  const selected = resolveServerSelection({
    envServerUrl: retainCurrentLocalRoute ? currentLocalUrl : relayUrl,
    envPublicServerUrl: explicitPublicUrl ?? (retainCurrentLocalRoute ? currentPublicUrl : null),
    envLocalServerUrl: retainCurrentLocalRoute ? currentLocalUrl : null,
    envWebappUrl: webappUrl,
    envActiveServerId: activeServerId && isServerIdFilesystemSafe(activeServerId) ? activeServerId : null,
    persisted: readActiveServerFromSettingsFile(configuration.settingsFile),
    serversDir: configuration.serversDir,
    organizationPolicy: configuration.organizationPolicy,
  });
  // Preserve the released relay selector's credential source without changing
  // the process's active Home. API-token and Session custody remain owned by
  // the normal credential reader; a different saved Home uses its own files.
  const credentials = await readStoredCredentials({ serverId: selected.activeServerId });
  if (!credentials) throw new Error('Not authenticated. Run `happier auth login` first.');
  return {
    accountCredentials: credentials,
    target: {
      profileId: selected.activeServerId,
      homeServerIdentityId: null,
      descriptor: null,
      canonicalAuthUrl: selected.serverUrl,
      applicationUrl: selected.apiServerUrl,
      webappUrl: selected.webappUrl,
      credentialDestination: null,
      preferredTransport: 'https',
      authority: 'current_connection',
    },
  };
}

async function resolveSshEndpoint(params: Readonly<{
  ssh: SystemTaskSshConnectionConfig;
  signal?: AbortSignal;
}>): Promise<Readonly<{ host: string; port?: number }>> {
  const parsedTarget = parseSshTarget(params.ssh.target);
  const explicitPort = typeof params.ssh.port === 'number' && Number.isFinite(params.ssh.port) && params.ssh.port > 0
    ? Math.floor(params.ssh.port)
    : undefined;
  const baselinePort = explicitPort ?? parsedTarget.port;
  const sshConfigFile = String(params.ssh.sshConfigFile ?? '').trim();
  if (!sshConfigFile) {
    return {
      host: parsedTarget.host,
      ...(typeof baselinePort === 'number' ? { port: baselinePort } : {}),
    };
  }

  let result: RemoteCommandResult;
  try {
    result = await runOpenSshCommand({
      command: 'ssh', args: ['-G', '-F', sshConfigFile, params.ssh.target],
      signal: params.signal, timeoutMs: null, rejectOnNonZero: false,
      errorPrefix: 'SSH configuration failed',
    });
  } catch (error) {
    params.signal?.throwIfAborted();
    throw sshCommandFailure(error instanceof Error ? error : '');
  }
  if ((result.status ?? 1) !== 0) {
    const stdout = result.stdout ?? '';
    const stderr = result.stderr ?? '';
    throw sshCommandFailure(stderr, typeof result.status === 'number'
      ? { status: result.status, stdout, stderr }
      : undefined);
  }

  const values = new Map<string, string>();
  for (const line of String(result.stdout ?? '').split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const splitIndex = trimmed.indexOf(' ');
    if (splitIndex < 0) continue;
    const key = trimmed.slice(0, splitIndex).trim().toLowerCase();
    const value = trimmed.slice(splitIndex + 1).trim();
    if (key && value) {
      values.set(key, value);
    }
  }

  const resolvedPort = Number(values.get('port') ?? '');
  return {
    host: values.get('hostname')?.trim() || parsedTarget.host,
    ...(explicitPort
      ? { port: explicitPort }
      : (Number.isFinite(resolvedPort) && resolvedPort > 0
          ? { port: Math.floor(resolvedPort) }
          : (typeof baselinePort === 'number' ? { port: baselinePort } : {}))),
  };
}

async function runSshCommand(params: Readonly<{
  ssh: SystemTaskSshConnectionConfig;
  auth: SshAuth;
  knownHostsPath?: string;
  knownHostsMode?: 'app' | 'system';
  remoteCommand: readonly string[];
  signal?: AbortSignal;
  timeoutMs?: number | null;
  onStdoutChunk?: (text: string) => void;
  includeStdoutInError?: boolean;
  input?: string;
}>): Promise<string> {
  const result = await runSshCommandResult(params);
  if (result.status !== 0) throw sshCommandFailure(result.stderr || result.stdout, result);
  return result.stdout;
}

async function runSshCommandResult(params: Readonly<{
  ssh: SystemTaskSshConnectionConfig;
  auth: SshAuth;
  knownHostsPath?: string;
  knownHostsMode?: 'app' | 'system';
  remoteCommand: readonly string[];
  phase?: SshCommandFailurePhase;
  signal?: AbortSignal;
  timeoutMs?: number | null;
  onStdoutChunk?: (text: string) => void;
  includeStdoutInError?: boolean;
  input?: string;
  onStderrChunk?: (text: string) => void;
}>): Promise<RemoteCommandResult> {
  if ((params.knownHostsMode ?? 'app') === 'app' && params.knownHostsPath) {
    mkdirSync(dirname(params.knownHostsPath), { recursive: true });
  }
  try {
    const result = await runOpenSshRemoteCommand({
      target: params.ssh.target,
      port: params.ssh.port,
      sshConfigFile: params.ssh.sshConfigFile,
      remoteCommand: params.remoteCommand,
      knownHostsPath: params.knownHostsPath,
      knownHostsMode: params.knownHostsMode,
      auth: params.auth,
      connectTimeoutSec: 10,
      serverAliveIntervalSec: 15,
      serverAliveCountMax: 2,
      signal: params.signal,
      timeoutMs: params.timeoutMs,
      onStdoutChunk: params.onStdoutChunk,
      onStderrChunk: params.onStderrChunk,
      includeStdoutInError: params.includeStdoutInError,
      input: params.input,
      rejectOnNonZero: false,
    });
    if (result.status !== 0) {
      const failure = sshCommandFailure(result.stderr || result.stdout, result, params.phase);
      if (failure.code !== 'ssh_command_failed' || result.status === 255
        || (params.includeStdoutInError !== false && !parseJsonLinesBestEffort(result.stdout))) throw failure;
      // Text results stay internal: the enrollment owner must recognize released
      // unsupported-command output. JSON/text command wrappers close other errors.
    }
    return result;
  } catch (error) {
    params.signal?.throwIfAborted();
    if (error instanceof systemTasks.SystemTaskExecutionError) throw error;
    throw sshCommandFailure(error instanceof Error ? error : '', undefined, params.phase);
  }
}

async function runSshJson<T extends JsonRecord>(params: Readonly<{
  ssh: SystemTaskSshConnectionConfig;
  auth: SshAuth;
  knownHostsPath?: string;
  knownHostsMode?: 'app' | 'system';
  remoteCommand: readonly string[];
  phase?: SshCommandFailurePhase;
  authStatus?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number | null;
}>): Promise<T> {
  const result = await runSshCommandResult(params);
  const stdout = result.stdout;
  const parsed = parseJsonLinesBestEffort<T>(stdout);
  if (parsed && (result.status === 0
    || (params.authStatus === true && systemTasks.readRemoteBootstrapAuthStatusRefusal(parsed, result.status)))) {
    return parsed;
  }
  if (result.status === 0) {
    throw sshCommandError('ssh_invalid_response', result, params.phase);
  }
  throw sshCommandFailure(result.stderr || stdout, result, params.phase);
}

async function runSshPosixJson<T extends JsonRecord>(params: Readonly<{
  ssh: SystemTaskSshConnectionConfig;
  auth: SshAuth;
  knownHostsPath?: string;
  knownHostsMode?: 'app' | 'system';
  shellCommand: string;
  phase?: SshCommandFailurePhase;
  authStatus?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number | null;
}>): Promise<T> {
  return await runSshJson<T>({
    ssh: params.ssh,
    auth: params.auth,
    knownHostsPath: params.knownHostsPath,
    knownHostsMode: params.knownHostsMode,
    remoteCommand: ['bash', '-lc', safeBashSingleQuote(params.shellCommand)],
    phase: params.phase,
    authStatus: params.authStatus,
    signal: params.signal,
    timeoutMs: params.timeoutMs,
  });
}

async function runSshPosixText(params: Readonly<{
  ssh: SystemTaskSshConnectionConfig;
  auth: SshAuth;
  knownHostsPath?: string;
  knownHostsMode?: 'app' | 'system';
  shellCommand: string;
  signal?: AbortSignal;
  timeoutMs?: number | null;
  onStdoutChunk?: (text: string) => void;
  includeStdoutInError?: boolean;
  input?: string;
}>): Promise<RemoteFirstPartyCommandResult> {
  return {
    status: 0,
    stdout: await runSshCommand({
      ssh: params.ssh,
      auth: params.auth,
      knownHostsPath: params.knownHostsPath,
      knownHostsMode: params.knownHostsMode,
      remoteCommand: ['bash', '-lc', safeBashSingleQuote(params.shellCommand)],
      signal: params.signal,
      timeoutMs: params.timeoutMs,
      onStdoutChunk: params.onStdoutChunk,
      includeStdoutInError: params.includeStdoutInError,
      input: params.input,
    }),
    stderr: '',
  };
}

async function runSshPosixCommandResult(params: Readonly<{
  ssh: SystemTaskSshConnectionConfig;
  auth: SshAuth;
  knownHostsPath?: string;
  knownHostsMode?: 'app' | 'system';
  shellCommand: string;
  signal?: AbortSignal;
  timeoutMs?: number | null;
  onStdoutChunk?: (text: string) => void;
  includeStdoutInError?: boolean;
  input?: string;
  onStderrChunk?: (text: string) => void;
}>): Promise<RemoteCommandResult> {
  return await runSshCommandResult({
    ssh: params.ssh,
    auth: params.auth,
    knownHostsPath: params.knownHostsPath,
    knownHostsMode: params.knownHostsMode,
    remoteCommand: ['bash', '-lc', safeBashSingleQuote(params.shellCommand)],
    signal: params.signal,
    timeoutMs: params.timeoutMs,
    onStdoutChunk: params.onStdoutChunk,
    onStderrChunk: params.onStderrChunk,
    includeStdoutInError: params.includeStdoutInError,
    input: params.input,
  });
}

function applyRelayRuntimeUrlOverrides(params: Readonly<{
  relayUrl: string;
  envOverrides?: Record<string, string>;
}>): string {
  const rawHost = String(params.envOverrides?.HAPPIER_SERVER_HOST ?? '').trim();
  const rawPort = String(params.envOverrides?.PORT ?? '').trim();
  try {
    const url = new URL(params.relayUrl);
    if (rawHost) {
      url.hostname = rawHost;
    }
    const port = Number(rawPort);
    if (Number.isFinite(port) && port > 0) {
      url.port = String(Math.floor(port));
    }
    return url.toString().replace(/\/$/u, '');
  } catch {
    return params.relayUrl;
  }
}

async function installRemoteRelayRuntimeUsingSharedEngine(params: Readonly<{
  ssh: SystemTaskSshConnectionConfig;
  auth: SshAuth;
  knownHostsPath?: string;
  knownHostsMode?: 'app' | 'system';
  channel?: systemTasks.RelayRuntimeTaskChannel;
  mode?: 'user' | 'system';
  env?: Record<string, string>;
  selfHostRelayBinaryOverride?: string;
  purpose?: Readonly<{ kind: 'personal-home'; canonicalServerUrl: string }>;
  signal?: AbortSignal;
  onDatabaseUpgradeLine?: (line: string) => void;
}>): Promise<Readonly<{ relayUrl: string; mode: 'user' | 'system' }>> {
  const engineSsh = params.knownHostsMode === 'app' && params.knownHostsPath
    ? { ...params.ssh, knownHostsPath: params.knownHostsPath }
    : params.ssh;

  const engine = relayHost.createRelayHostEngine({
    resolveRemoteReleaseTarget: async ({ ssh, knownHostsMode }) => {
      const transportKnownHostsPath = knownHostsMode === 'app' ? params.knownHostsPath : undefined;
      const preflight = await runSshPosixJson<Readonly<{ platform?: unknown; arch?: unknown }>>({
        ssh,
        auth: params.auth,
        knownHostsPath: transportKnownHostsPath,
        knownHostsMode,
        shellCommand: [
          "printf '{\"platform\":\"%s\",\"arch\":\"%s\"}\\n'",
          '"$(uname -s | tr \'[:upper:]\' \'[:lower:]\')"',
          '"$(uname -m | tr \'[:upper:]\' \'[:lower:]\')"',
        ].join(' '),
        signal: params.signal,
      });
      return {
        os: systemTasks.normalizeRemoteReleaseOs(preflight.platform),
        arch: systemTasks.normalizeRemoteReleaseArch(preflight.arch),
      };
    },
    runRemoteText: async ({ ssh, remoteCommand, knownHostsMode, onStderrChunk, timeoutMs }) => {
      const transportKnownHostsPath = knownHostsMode === 'app' ? params.knownHostsPath : undefined;
      return runSshPosixCommandResult({
        ssh,
        auth: params.auth,
        knownHostsPath: transportKnownHostsPath,
        knownHostsMode,
        shellCommand: remoteCommand,
        signal: params.signal,
        timeoutMs,
        onStderrChunk,
      });
    },
    copyLocalDirectoryToRemote: async ({ ssh, localPath, remotePath, knownHostsMode }) => {
      const transportKnownHostsPath = knownHostsMode === 'app' ? params.knownHostsPath : undefined;
      await transferOpenSshFile({
        direction: 'upload', target: ssh.target, localPath, remotePath, recursive: true,
        sshConfigFile: ssh.sshConfigFile, knownHostsPath: transportKnownHostsPath, knownHostsMode,
        auth: params.auth, port: ssh.port, connectTimeoutSec: 10,
        serverAliveIntervalSec: 15, serverAliveCountMax: 2,
        ...(params.signal ? { signal: params.signal } : {}), timeoutMs: 15 * 60_000,
      });
    },
    installRemoteComponent: async ({ componentId, channel, ssh, knownHostsMode, installerBinaryPath, remoteHomeDir }) => {
      const transportKnownHostsPath = knownHostsMode === 'app' ? params.knownHostsPath : undefined;
      const installed = await systemTasks.installRemoteFirstPartyComponent({
        componentId,
        channel,
        ssh,
        knownHostsMode,
        installerBinaryPath,
        remoteHomeDir,
      }, {
        resolveRemoteReleaseTarget: async () => {
          const preflight = await runSshPosixJson<Readonly<{ platform?: unknown; arch?: unknown }>>({
            ssh,
            auth: params.auth,
            knownHostsPath: transportKnownHostsPath,
            knownHostsMode,
            shellCommand: [
              "printf '{\"platform\":\"%s\",\"arch\":\"%s\"}\\n'",
              '"$(uname -s | tr \'[:upper:]\' \'[:lower:]\')"',
              '"$(uname -m | tr \'[:upper:]\' \'[:lower:]\')"',
              ].join(' '),
              signal: params.signal,
          });
          return {
            os: systemTasks.normalizeRemoteReleaseOs(preflight.platform),
            arch: systemTasks.normalizeRemoteReleaseArch(preflight.arch),
          };
        },
        runRemoteText: async ({ remoteCommand }) => runSshPosixText({
          ssh,
          auth: params.auth,
          knownHostsPath: transportKnownHostsPath,
          knownHostsMode,
          shellCommand: remoteCommand,
          signal: params.signal,
        }),
        copyLocalDirectoryToRemote: async ({ localPath, remotePath }) => {
          await transferOpenSshFile({
            direction: 'upload', target: ssh.target, localPath, remotePath, recursive: true,
            sshConfigFile: ssh.sshConfigFile, knownHostsPath: transportKnownHostsPath, knownHostsMode,
            auth: params.auth, port: ssh.port, connectTimeoutSec: 10,
            serverAliveIntervalSec: 15, serverAliveCountMax: 2,
            ...(params.signal ? { signal: params.signal } : {}), timeoutMs: 15 * 60_000,
          });
        },
      });
      return {
        binaryPath: installed.binaryPath,
        versionId: installed.versionId,
      };
    },
  });

  const installResult = await engine.installOrUpdate({
    target: { kind: 'ssh', ssh: engineSsh },
    channel: params.channel,
    mode: params.mode,
    env: params.env,
    selfHostRelayBinaryOverride: params.selfHostRelayBinaryOverride,
    onDatabaseUpgradeLine: params.onDatabaseUpgradeLine,
    ...(params.purpose ? { purpose: params.purpose } : {}),
  });

  return {
    relayUrl: applyRelayRuntimeUrlOverrides({
      relayUrl: installResult.relayUrl,
      envOverrides: params.env,
    }),
    mode: installResult.mode,
  };
}

export async function resolveLiveRemoteHostTrust(params: Readonly<{
  ssh: SystemTaskSshConnectionConfig;
  knownHostsMode: 'app' | 'system';
  signal?: AbortSignal;
}>): Promise<RemoteHostTrustResolution> {
  params.signal?.throwIfAborted();
  if (params.knownHostsMode === 'system' && !params.ssh.hostKeyEvidence) return { status: 'trusted' };
  const knownHostsPath = resolveKnownHostsPath(params.ssh, params.knownHostsMode);
  const existingKnownHostsText = readKnownHostsText(knownHostsPath);
  const parsedTarget = await resolveSshEndpoint({ ssh: params.ssh, signal: params.signal });
  let scanned: ReturnType<typeof systemTasks.extractFirstScannedSshKnownHostLine>;
  const unavailable = (resultClass: Extract<MachineProvisionerNativeCauseV1, { localCause: 'ssh_keyscan_failed' }>['resultClass']) =>
    new ManagedMachineControllerError('native_ssh_host_key_unavailable', undefined,
      { kind: 'managedNative', nativeCause: { localCause: 'ssh_keyscan_failed', resultClass } });
  const invocation = buildSshKeyscanInvocation({ host: parsedTarget.host, port: parsedTarget.port, timeoutSec: 5, keyType: 'ed25519' });
  let result: RemoteCommandResult;
  try {
    result = await runOpenSshCommand({
      command: invocation.command, args: invocation.args,
      signal: params.signal, timeoutMs: null, rejectOnNonZero: false,
      errorPrefix: 'ssh-keyscan failed',
    });
  } catch (error) {
    params.signal?.throwIfAborted();
    throw unavailable(error instanceof OpenSshExecutionError && error.code === 'spawn_failed'
      ? 'spawn_failed' : 'command_failed');
  }
  params.signal?.throwIfAborted();
  if (result.status !== 0) throw unavailable('command_failed');
  const keyscanOutput = String(result.stdout ?? '');
  try {
    scanned = systemTasks.extractFirstScannedSshKnownHostLine(keyscanOutput);
  } catch {
    params.signal?.throwIfAborted();
    throw unavailable(keyscanOutput.trim() ? 'invalid' : 'empty');
  }
  const normalizedHost = formatKnownHostsHostToken(parsedTarget);
  const scannedHostKeyLine = normalizedHost ? `${normalizedHost} ${scanned.keyType} ${scanned.key}` : scanned.line;
  if (params.ssh.hostKeyEvidence) {
    const evidence = params.ssh.hostKeyEvidence;
    const expected = systemTasks.parseSshKnownHostLine(evidence.hostKey);
    const match = systemTasks.resolveSshKnownHostTrust({ scannedHostKeyLine, trustedHostKey: evidence.hostKey });
    if (!expected || expected.fingerprint !== evidence.fingerprint || match.status !== 'trusted') {
      throw new systemTasks.SystemTaskExecutionError('host_key_evidence_mismatch', 'The SSH host does not match the reported bootstrap evidence.');
    }
  }
  if (params.knownHostsMode === 'system') return { status: 'trusted' };
  const trust = systemTasks.resolveSshKnownHostTrust({
    knownHostsText: existingKnownHostsText,
    scannedHostKeyLine,
    trustedHostKey: params.ssh.trustedHostKey,
  });
  if (trust.status === 'rejected') {
    throw new systemTasks.SystemTaskExecutionError(
      trust.reason === 'invalidTrustedHostKey' ? 'invalid_trusted_host_key' : 'trusted_host_key_mismatch',
      trust.message,
    );
  }
  if (trust.status === 'trusted') {
    systemTasks.persistSshKnownHostTrust({ knownHostsPath, trust, trustedHostKey: params.ssh.trustedHostKey });
    return { status: 'trusted' };
  }
  return {
    status: 'prompt',
    promptKind: trust.promptKind,
    promptMessage: trust.promptKind === 'ssh.replaceHostKey' ? 'Replace the saved SSH host key?' : 'Trust this SSH host?',
    promptData: {
      host: trust.scanned.host,
      keyType: trust.scanned.keyType,
      fingerprint: trust.scanned.fingerprint,
      ...(trust.promptKind === 'ssh.replaceHostKey' ? { existingFingerprint: trust.existingFingerprint ?? null } : {}),
    },
    accept: async () => systemTasks.persistSshKnownHostTrust({ knownHostsPath, trust, trustedHostKey: params.ssh.trustedHostKey }),
  };
}

function createLiveRemoteCliTransport(params: Readonly<{
  ssh: SystemTaskSshConnectionConfig;
  auth: SshAuth;
  knownHostsMode: 'app' | 'system';
  channel: PublicReleaseRingLabel;
  signal?: AbortSignal;
  emit?: Parameters<typeof systemTasks.createOpenSshRemoteCliTransport>[0]['emit'];
}>) {
  const knownHostsPath = resolveKnownHostsPath(params.ssh, params.knownHostsMode);
  const connection = { ssh: params.ssh, auth: params.auth, knownHostsPath, knownHostsMode: params.knownHostsMode };
  const exec: ManagedNativeBootstrapIO['exec'] = async request => {
    params.signal?.throwIfAborted();
    request.signal?.throwIfAborted();
    return await runSshPosixCommandResult({ ...connection, shellCommand: request.command, input: request.input,
      signal: request.signal ?? params.signal, timeoutMs: request.timeoutMs, onStdoutChunk: request.onStdoutChunk,
      includeStdoutInError: false });
  };
  return systemTasks.createOpenSshRemoteCliTransport({ ...params, knownHostsPath, exec, homeFetchImpl: fetchWithConfiguredHomeTransport });
}

export function createLiveRemoteSshManageHostTaskKind() {
  const runPersonalHomeCommand: NonNullable<systemTasks.RemoteSshManageHostDeps['runPersonalHomeCommand']> = async (commandParams) => {
    const { ssh, auth, knownHostsMode, channel, args, input, resultContract, signal } = commandParams;
    const timeoutMs = ('timeoutMs' in commandParams ? commandParams.timeoutMs : undefined) as
      Parameters<typeof runSshPosixText>[0]['timeoutMs'];
    const executor = systemTasks.createOpenSshHappierJsonExecutor({
      ssh,
      auth,
      knownHostsMode,
      channel: resolvePublicReleaseRingIdForLabel(channel),
      runRemoteText: async ({ remoteCommand, signal: commandSignal, timeoutMs, onStdoutChunk, includeStdoutInError, input: commandInput }) => await runSshPosixText({
        ssh, auth: auth as SshAuth, knownHostsPath: resolveKnownHostsPath(ssh, knownHostsMode), knownHostsMode,
        shellCommand: remoteCommand, signal: commandSignal, timeoutMs, onStdoutChunk, includeStdoutInError, input: commandInput,
      }),
    });
    const executionOptions = {
      signal,
      timeoutMs: timeoutMs === undefined ? 15 * 60_000 : timeoutMs,
      input,
    };
    const result = resultContract === 'task'
      ? systemTasks.parseStrictPersonalHomeTaskFinalResult((await executor.runHappierText(args, {
          ...executionOptions,
          includeStdoutInError: false,
        } as Parameters<typeof executor.runHappierText>[1])).stdout).data
      : await executor.runHappierJson(
          args,
          executionOptions as Parameters<typeof executor.runHappierJson>[1],
        );
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      throw new systemTasks.SystemTaskExecutionError('invalid_cli_response', 'Remote Personal Home command returned invalid JSON.');
    }
    return result as SystemTaskJsonObject;
  };
  const transferPersonalHomeArchive: NonNullable<systemTasks.RemoteSshManageHostDeps['transferPersonalHomeArchive']> = async ({
    ssh, auth, knownHostsMode, direction, localPath, remotePath, signal,
  }) => {
    const transfer = async (transferLocalPath: string) => await transferOpenSshFile({
      direction,
      target: ssh.target,
      localPath: transferLocalPath,
      remotePath,
      sshConfigFile: ssh.sshConfigFile,
      knownHostsPath: resolveKnownHostsPath(ssh, knownHostsMode),
      knownHostsMode,
      auth: auth as SshAuth,
      port: ssh.port,
      connectTimeoutSec: 10,
      serverAliveIntervalSec: 15,
      serverAliveCountMax: 2,
      signal,
      timeoutMs: 15 * 60_000,
    });
    if (direction === 'upload') {
      await transfer(localPath);
      return;
    }
    const tempDirectory = await mkdtemp(join(dirname(localPath), '.happier-home-backup-'));
    const tempArchive = join(tempDirectory, basename(localPath));
    try {
      await transfer(tempArchive);
      await link(tempArchive, localPath);
    } finally {
      await rm(tempDirectory, { recursive: true, force: true });
    }
  };
  return systemTasks.createRemoteSshManageHostTaskKind({
    resolveHostTrust: resolveLiveRemoteHostTrust,
    testConnection: async ({ ssh, auth, knownHostsMode, signal }) => {
      await runSshPosixText({
        ssh, auth: auth as SshAuth, knownHostsPath: resolveKnownHostsPath(ssh, knownHostsMode), knownHostsMode,
        shellCommand: 'true', timeoutMs: 15_000, signal,
      });
    },
    installRemoteCli: async ({ ssh, auth, knownHostsMode, channel, purpose, signal }) => {
      await installRemoteCli({ channel, purpose, signal,
        transport: createLiveRemoteCliTransport({ ssh, auth: auth as SshAuth, knownHostsMode, channel, signal }) });
    },
    runDaemonServiceCommand: async () => {
      throw new systemTasks.SystemTaskExecutionError('unsupported', 'Remote daemon management is not available through this coordinator yet.');
    },
    runRelayRuntimeCommand: async () => {
      throw new systemTasks.SystemTaskExecutionError('unsupported', 'Remote runtime management is not available through this coordinator yet.');
    },
    runPersonalHomeCommand,
    transferPersonalHomeArchive,
    runPersonalHomeRelocation: async (params) => {
      const source = await createLivePersonalHomeOperations({ channel: params.channel, mode: params.mode });
      const destination = systemTasks.createRemoteSshPersonalHomeRelocationDestination({
        ssh: params.ssh,
        auth: params.auth,
        knownHostsMode: params.knownHostsMode,
        channel: params.channel,
        mode: params.mode,
        runPersonalHomeCommand,
        transferPersonalHomeArchive,
        ensureRuntime: async (purpose, signal) => {
          await installRemoteRelayRuntimeUsingSharedEngine({
            ssh: params.ssh,
            auth: params.auth as SshAuth,
            knownHostsPath: resolveKnownHostsPath(params.ssh, params.knownHostsMode),
            knownHostsMode: params.knownHostsMode,
            channel: params.channel,
            mode: params.mode,
            purpose,
            ...(signal ? { signal } : {}),
          });
        },
      });
      const result = await source.relocate({
        operationId: params.operationId,
        sourceDescriptorRevision: params.sourceDescriptorRevision,
        destinationMachineId: params.destinationMachineId,
        ...(params.recoveryAction ? { recoveryAction: params.recoveryAction } : {}),
        destination,
        publishDestination: params.publishDestination,
        readPublishedDescriptor: params.readPublishedDescriptor,
        ...(params.signal ? { signal: params.signal } : {}),
        progress: params.progress,
      });
      return { ...result };
    },
    runPersonalHomePairDevice: async ({ ssh, auth, knownHostsMode, channel, homeServerIdentityId, args, signal }) => {
      const executor = systemTasks.createOpenSshHappierJsonExecutor({
        ssh,
        auth,
        knownHostsMode,
        channel: resolvePublicReleaseRingIdForLabel(channel),
        runRemoteText: async ({ remoteCommand, signal: commandSignal, timeoutMs, onStdoutChunk, includeStdoutInError }) => await runSshPosixText({
          ssh, auth: auth as SshAuth, knownHostsPath: resolveKnownHostsPath(ssh, knownHostsMode), knownHostsMode,
          shellCommand: remoteCommand, signal: commandSignal, timeoutMs, onStdoutChunk, includeStdoutInError,
        }),
      });
      let buffered = '';
      let result: CliDirectHomeQrResult | null = null;
      let invalidStream = false;
      const consumeLine = (line: string) => {
        if (!line.trim()) return;
        const event = parseCliDirectHomeQrTaskStreamEvent(line, Date.now(), homeServerIdentityId);
        if (!event || result) {
          invalidStream = true;
          return;
        }
        if (event.kind === 'home_pair_device.invite') {
          presentCliDirectHomeQrInvite({ link: event.link, copyLink: false });
          return;
        }
        result = event.result;
      };
      try {
        await executor.runHappierText(args, {
          signal,
          timeoutMs: 10 * 60_000,
          onStdoutChunk: (text) => {
            buffered += text;
            for (;;) {
              const newline = buffered.indexOf('\n');
              if (newline < 0) break;
              const line = buffered.slice(0, newline).replace(/\r$/u, '');
              buffered = buffered.slice(newline + 1);
              consumeLine(line);
            }
          },
          includeStdoutInError: false,
        });
        consumeLine(buffered.replace(/\r$/u, ''));
      } catch {
        return signal?.aborted ? { kind: 'cancelled' } : { kind: 'failed', status: 502 };
      }
      return invalidStream || !result ? { kind: 'failed', status: 502 } : result;
    },
    enrollInvokingClient: async ({ ssh, auth, knownHostsMode, channel, descriptor, signal }) => {
      const releaseRing = resolvePublicReleaseRingIdForLabel(channel);
      const localExecutor = systemTasks.createLocalHappierJsonExecutor({ releaseRing });
      const remoteExecutor = systemTasks.createOpenSshHappierJsonExecutor({
        ssh,
        auth,
        knownHostsMode,
        channel: releaseRing,
        runRemoteText: async ({ remoteCommand, signal: commandSignal, timeoutMs, onStdoutChunk, includeStdoutInError, input }) => await runSshPosixText({
          ssh,
          auth: auth as SshAuth,
          knownHostsPath: resolveKnownHostsPath(ssh, knownHostsMode),
          knownHostsMode,
          shellCommand: remoteCommand,
          signal: commandSignal,
          timeoutMs,
          onStdoutChunk,
          includeStdoutInError,
          input,
        }),
      });
      try {
        const enrolled = await systemTasks.runRemoteHomeEnrollmentFlow({
          executor: localExecutor,
          homeTargetInput: {
            kind: 'descriptor',
            descriptor,
            authority: 'trusted_enrollment',
          },
          signal,
          approvePairingRequest: async (request) => {
            if (request.homeServerIdentityId !== descriptor.homeServerIdentityId) {
              throw new systemTasks.SystemTaskExecutionError(
                'home_identity_mismatch',
                'Remote enrollment request did not match the created Home identity.',
              );
            }
            await remoteExecutor.runHappierJson(
              ['auth', 'approve', '--public-key', request.publicKey, '--json', '--request-json-stdin'],
              {
                signal,
                timeoutMs: 2 * 60_000,
                input: JSON.stringify(request),
                includeStdoutInError: false,
              },
            );
          },
        });
        return enrolled.homeServerIdentityId === descriptor.homeServerIdentityId
          ? { kind: 'enrolled' }
          : { kind: 'failed' };
      } catch {
        return { kind: 'failed' };
      }
    },
  });
}

export function createLiveRemoteSshBootstrapTaskKind(options: Pick<systemTasks.RemoteSshBootstrapMachineDeps, 'approveAdmittedEnrollmentRequest' | 'reviewedChild' | 'assertManagedEnrollmentCurrent' | 'onEnrollmentDeadline' | 'deliverAuthApproval' | 'resumeMachineId' | 'signInAgain' | 'bootstrapRegistration'> & Readonly<{
  approveLocalAuthRequest?: systemTasks.RemoteSshBootstrapMachineDeps['approveLocalAuthRequest'];
  preparedCliPath?: string;
  prepareDedicatedBootstrap?: (input: Readonly<{ binaryPath: string; exec: ManagedNativeBootstrapIO['exec'];
    context: Pick<systemTasks.InteractiveSystemTaskContext, 'emit' | 'prompt'>; channel: PublicReleaseRingLabel }>) => Promise<void>;
}> = {}) {
  const baseKind = systemTasks.createRemoteSshBootstrapMachineTaskKind({
    ...options,
    materializeIdentityPrivateKey: systemTasks.materializeSshIdentityPrivateKeyToTempFile,
    resolveHostTrust: resolveLiveRemoteHostTrust,
    installRemoteCli: async ({ parsed, auth, knownHostsMode, signal, context }) => {
      const channel = parsed.channel ?? 'stable';
      return await installRemoteCli({ channel, signal,
        transport: createLiveRemoteCliTransport({ ssh: parsed.ssh, auth: auth as SshAuth, knownHostsMode, channel, signal, emit: context?.emit }),
        bootstrap: { parsed, context, createPromptId: randomUUID, preparedCliPath: options.preparedCliPath,
          ...(options.prepareDedicatedBootstrap && options.assertManagedEnrollmentCurrent
            ? { prepareManagedBootstrap: options.prepareDedicatedBootstrap } : {}) },
      });
    },
    createRemoteEnrollmentExecutor: ({ parsed, auth, knownHostsMode, signal }) => createLiveRemoteEnrollmentExecutor({
      ssh: parsed.ssh,
      auth: auth as SshAuth,
      knownHostsMode,
      channel: parsed.channel ?? 'stable',
      enrollmentIdentity: parsed.enrollmentIdentity,
      installedBinaryPath: parsed.installedBinaryPath,
      signal,
    }),
    approveLocalAuthRequest: options.approveLocalAuthRequest ?? (async ({ publicKey, pairing, supportsTokenOnly, parsed, signal }) => {
      const knownHostsMode = parsed.knownHostsMode ?? 'app';
      const knownHostsPath = resolveKnownHostsPath(parsed.ssh, knownHostsMode);
      // Forward the remote request's v3 pairing context verbatim so the
      // approval seals a pairing-secret-bound v3 response. The approval owner
      // is the single validator: absent, malformed, or expired context fails
      // closed there instead of degrading to an unbound legacy response. Only
      // the short-lived pairing context crosses this boundary — never the
      // claim secret or any persisted credential.
      const approvalRequest: Parameters<typeof approveTerminalAuthRequest>[0] = {
        publicKey,
        ...(!configuration.isDaemonProcess
          ? { presentPhoneApproval: presentPhoneApprovalInTerminal }
          : { invocationAuthority: 'account_automation' }),
        ...(pairing !== undefined && pairing !== null
          ? { pairing }
          : {}),
        ...(supportsTokenOnly === true ? { supportsTokenOnly: true } : {}),
        ...(signal ? { signal } : {}),
      };
      if (parsed.homeTarget?.descriptor) {
        await approveTerminalAuthRequest({
          ...approvalRequest,
          target: parsed.homeTarget,
        });
        return;
      }
      const loopbackPort = parseLoopbackPort(parsed.relay.relayUrl);
      if (loopbackPort) {
        const tunnelAuth = resolveSshAuthForTunnel(parsed.ssh);
        if (!tunnelAuth) {
          if (parsed.homeTarget) {
            throw new Error('The selected loopback Home requires an SSH local-forward capable authentication mode.');
          }
          await approveTerminalAuthRequest(approvalRequest);
          return;
        }
        const requestedPort = Number(loopbackPort);
        const localPort = (await isLoopbackPortAvailable(requestedPort))
          ? requestedPort
          : await findAvailableLoopbackPort();
        // A forwarded loopback Home does not inherit the process's public/local split.
        const approvalSelection = parsed.homeTarget
          ? { target: parsed.homeTarget }
          : await resolveLegacyApprovalSelection({ relayUrl: `http://localhost:${localPort}` }, false);
        await withOpenSshLocalPortForward({
          sshBin: 'ssh',
          target: parsed.ssh.target,
          port: parsed.ssh.port,
          sshConfigFile: parsed.ssh.sshConfigFile,
          auth: tunnelAuth,
          knownHostsPath,
          knownHostsMode,
          localPort,
          remotePort: requestedPort,
          connectTimeoutSec: 10,
          serverAliveIntervalSec: 15,
          serverAliveCountMax: 2,
        }, async () => {
          await approveTerminalAuthRequest({
            ...approvalRequest,
            ...approvalSelection,
            target: {
              ...approvalSelection.target,
              applicationUrl: `http://localhost:${localPort}`,
              preferredTransport: 'https',
            },
          });
        });
        return;
      }

      if (parsed.homeTarget) {
        await approveTerminalAuthRequest({
          ...approvalRequest,
          target: parsed.homeTarget,
        });
        return;
      }

      await approveTerminalAuthRequest({
        ...approvalRequest,
        ...await resolveLegacyApprovalSelection(parsed.relay),
      });
    }),
    runRemoteCommand: async ({ label, parsed, auth, knownHostsMode, data, signal, timeoutMs, onDatabaseUpgradeLine }) => {
      const knownHostsPath = resolveKnownHostsPath(parsed.ssh, knownHostsMode);

      if (label === 'relay.runtime.install') {
        const relayInstall = await installRemoteRelayRuntimeUsingSharedEngine({
          ssh: parsed.ssh,
          auth: auth as SshAuth,
          knownHostsPath,
          knownHostsMode,
          channel: systemTasks.readRelayRuntimeTaskChannel(parsed.channel) || 'stable',
          mode: parsed.relayRuntime?.mode ?? 'user',
          env: parsed.relayRuntime?.env,
          selfHostRelayBinaryOverride: parsed.relayRuntime?.selfHostRelayBinaryOverride,
          signal,
          onDatabaseUpgradeLine,
        });
        return {
          ok: true,
          data: {
            relayUrl: relayInstall.relayUrl,
            mode: relayInstall.mode,
          },
        };
      }

      const result = await runSshPosixJson<JsonRecord>({
        ssh: parsed.ssh,
        auth: auth as SshAuth,
        knownHostsPath,
        knownHostsMode,
        authStatus: label === 'auth.status',
        phase: label,
        shellCommand: (() => {
          const localServerUrl = typeof data?.localServerUrl === 'string' ? data.localServerUrl.trim() : '';
          return buildRemoteBootstrapCommand({
            label,
            channel: parsed.channel,
            serverUrl: parsed.relay.relayUrl,
            localServerUrl: localServerUrl || undefined,
            webappUrl: parsed.relay.webappUrl && isLoopbackServerHost(parsed.relay.webappUrl)
              ? undefined
              : parsed.relay.webappUrl,
            daemonServiceMode: parsed.serviceMode,
            enrollmentIdentity: parsed.enrollmentIdentity,
            installedBinaryPath: parsed.installedBinaryPath,
            data,
          });
        })(),
        signal,
        timeoutMs,
      });
      return systemTasks.normalizeRemoteBootstrapCliJsonResult(result, label === 'auth.status');
    },
  });

  return {
    async run(ctx: Parameters<typeof baseKind.run>[0]) {
      return await baseKind.run(ctx);
    },
  };
}

export function createLiveRemoteEnrollmentExecutor(params: Readonly<{
  ssh: SystemTaskSshConnectionConfig;
  auth: SshAuth;
  knownHostsMode: 'app' | 'system';
  channel?: PublicReleaseRingLabel;
  enrollmentIdentity?: ManagedMachineEnrollmentIdentityV1;
  installedBinaryPath?: string;
  happierCommand?: string;
  signal?: AbortSignal;
}>): systemTasks.HappierJsonExecutor {
  return systemTasks.createOpenSshHappierJsonExecutor({
    ssh: params.ssh,
    auth: params.auth,
    knownHostsMode: params.knownHostsMode,
    channel: resolvePublicReleaseRingIdForLabel(params.channel ?? 'stable'),
    enrollmentIdentity: params.enrollmentIdentity,
    installedBinaryPath: params.installedBinaryPath,
    ...(params.happierCommand ? { happierCommand: params.happierCommand } : {}),
    runRemoteText: async ({
      remoteCommand,
      signal: commandSignal,
      timeoutMs,
      onStdoutChunk,
      includeStdoutInError,
      input,
    }) => await runSshPosixCommandResult({
      ssh: params.ssh,
      auth: params.auth,
      knownHostsPath: resolveKnownHostsPath(params.ssh, params.knownHostsMode),
      knownHostsMode: params.knownHostsMode,
      shellCommand: remoteCommand,
      signal: commandSignal ?? params.signal,
      timeoutMs,
      onStdoutChunk,
      includeStdoutInError,
      input,
    }),
  });
}
