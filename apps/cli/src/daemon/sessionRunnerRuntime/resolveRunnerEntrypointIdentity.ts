import { lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { resolveInstalledCliRuntimeRootPath } from '@happier-dev/cli-common/firstPartyRuntime/resolveSelfContainedCliRuntimeRoot';

import type { HappyCliSubprocessLaunchSpec } from '../../utils/spawnHappyCLI';
import { buildHappyCliSubprocessLaunchSpec } from '../../utils/spawnHappyCLI';
import { readNpmInstalledCliBuild } from '../../packagedRuntime/npmInstalledCliBuild';
import { normalizeProcessCommandPathValue } from '../../subprocess/processCommandPathMatch';
import { isAgentIsolationMemberCliRuntimeRoot, resolveAgentIsolationMemberCliVersionRoot } from '../agentIsolation/memberCliRuntime';
import type { TrackedSession } from '../types';

import type {
  SessionRunnerEntrypointIdentity,
  SessionRunnerEntrypointIdentitySource,
  UnknownSessionRunnerEntrypointIdentity,
} from './types';

function unknownIdentity(reason: UnknownSessionRunnerEntrypointIdentity['reason']): SessionRunnerEntrypointIdentity {
  return { status: 'unknown', source: 'unknown', reason };
}

/** Runtime facts belong to the reported runner; physical signal custody can remain on its launcher. */
export function readTrackedSessionRunnerProcessCommand(
  tracked: Pick<TrackedSession, 'pid' | 'sessionRunnerPid' | 'processCommand' | 'runnerProcessIdentity'>,
): string | undefined {
  const runnerPid = tracked.sessionRunnerPid ?? tracked.pid;
  if (tracked.runnerProcessIdentity?.pid === runnerPid && tracked.runnerProcessIdentity.processCommand) {
    return tracked.runnerProcessIdentity.processCommand;
  }
  return runnerPid === tracked.pid ? tracked.processCommand : undefined;
}

function normalizePathLike(value: string): string {
  const separatorNormalized = value.trim().replaceAll('\\', '/');
  const isUncPath = separatorNormalized.startsWith('//');
  const collapsed = separatorNormalized.replace(/\/+/g, '/');
  return isUncPath ? `/${collapsed}` : collapsed;
}

function normalizeComparablePath(value: string): string {
  return normalizeProcessCommandPathValue(normalizePathLike(value));
}

function tokenizeCommandLine(command: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (const char of command) {
    if ((char === '"' || char === "'") && (!quote || quote === char)) {
      quote = quote ? null : char;
      continue;
    }
    if (!quote && /\s/.test(char)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += char;
  }

  if (current) tokens.push(current);
  return tokens;
}

function isMutableEntrypointPointer(pathLike: string): boolean {
  const normalized = normalizePathLike(pathLike).toLowerCase();
  return /(?:^|\/)(current|previous)(?:\/|$)/.test(normalized);
}

function isCliEntrypointPath(pathLike: string): boolean {
  const normalized = normalizePathLike(pathLike).toLowerCase();
  return (
    normalized.endsWith('/package-dist/index.mjs') ||
    normalized.endsWith('/dist/index.mjs') ||
    normalized.endsWith('/src/index.mjs') ||
    normalized.endsWith('/src/index.ts')
    || /\/\.runner-snapshots\/[^/]+\/(?:(?:dist|package-dist)\/)?index\.mjs$/i.test(normalized)
  );
}

function isCliBinaryPath(pathLike: string): boolean {
  const base = normalizePathLike(pathLike).split('/').at(-1)?.toLowerCase() ?? '';
  return base === 'happier' || base === 'happier.exe';
}

function resolveVersion(pathLike: string): string | null {
  const normalized = normalizePathLike(pathLike);
  const match = /(?:^|\/)versions\/([^/]+)(?:\/|$)/i.exec(normalized);
  const version = match?.[1]?.trim() ?? '';
  return version || null;
}

function resolveSnapshotFingerprint(pathLike: string): string | null {
  const normalized = normalizePathLike(pathLike);
  const match = /(?:^|\/)\.runner-snapshots\/([^/]+)\/(?:(?:dist|package-dist)\/)?index\.mjs$/i.exec(normalized);
  const fingerprint = match?.[1]?.trim() ?? '';
  return fingerprint || null;
}

export function isGenerationAttestedComparableId(comparableId: string): boolean {
  return comparableId.startsWith('version:') || comparableId.startsWith('snapshot:');
}

function resolveRuntimeRoot(pathLike: string): string | null {
  const normalized = normalizeComparablePath(pathLike);
  // The marker nearest the entrypoint: a checkout may itself live under a `src` or `dist` directory.
  const index = Math.max(...['/package-dist/', '/dist/', '/src/'].map(marker => normalized.lastIndexOf(marker)));
  if (index > 0) return normalized.slice(0, index);
  if (isCliBinaryPath(normalized)) {
    const parts = normalized.split('/');
    parts.pop();
    return parts.join('/') || null;
  }
  return null;
}

function resolveEntrypointPathIdentity(
  pathLike: string,
  source: Exclude<SessionRunnerEntrypointIdentitySource, 'structured_state' | 'unknown'>,
): SessionRunnerEntrypointIdentity {
  const normalized = normalizePathLike(pathLike);
  if (!normalized) return unknownIdentity('entrypoint_not_found');
  const runtimeRoot = dirname(normalized);
  if (isCliBinaryPath(normalized) && isAgentIsolationMemberCliRuntimeRoot(runtimeRoot)) {
    const version = resolveAgentIsolationMemberCliVersionRoot(runtimeRoot);
    if (!version) return unknownIdentity('entrypoint_not_found');
    try {
      const executable = lstatSync(join(version.root, basename(normalized)));
      if (!executable.isFile() || executable.uid !== 0 || (executable.mode & 0o022) !== 0 || (executable.mode & 0o111) === 0) {
        return unknownIdentity('entrypoint_not_found');
      }
    } catch {
      return unknownIdentity('entrypoint_not_found');
    }
    return {
      status: 'known',
      source,
      comparableId: `version:${version.versionRootId}`,
      entrypointVersion: version.versionRootId,
    };
  }
  if (isMutableEntrypointPointer(normalized)) return unknownIdentity('mutable_entrypoint_pointer');

  const snapshotFingerprint = resolveSnapshotFingerprint(normalized);
  if (snapshotFingerprint) {
    return {
      status: 'known',
      source,
      comparableId: `snapshot:${snapshotFingerprint}`,
      entrypointVersion: null,
    };
  }

  const root = resolveRuntimeRoot(normalized);
  // npm first: nvm keeps its global packages under versions/node/<Node version>, which isn't our version folder.
  const npmBuild = root ? readNpmInstalledCliBuild(root) : null;
  const version = npmBuild?.id ?? resolveVersion(normalized);
  if (version) {
    return {
      status: 'known',
      source,
      comparableId: `version:${version}`,
      entrypointVersion: version,
      ...(npmBuild ? { npmVersion: npmBuild.version } : {}),
    };
  }

  if (!root) return unknownIdentity('entrypoint_not_found');
  return {
    status: 'known',
    source,
    comparableId: `path:${root}`,
    entrypointVersion: null,
  };
}

function findEntrypointToken(tokens: readonly string[]): string | null {
  const candidates = tokens.filter((token) => isCliEntrypointPath(token) || isCliBinaryPath(token));
  return candidates.at(-1) ?? null;
}

/** An installed CLI is often started by its bare name or a link; the program that runs names its version. */
function resolveInstalledCliExecutableIdentity(executablePath: string): SessionRunnerEntrypointIdentity | null {
  let physicalPath = executablePath;
  // macOS reports the path as it was typed.
  try { physicalPath = realpathSync(executablePath); } catch { /* The reported path still names its version. */ }
  // A Windows shortcut is a hard link or a copy, so only its installation knows the version.
  const installedRoot = resolveInstalledCliRuntimeRootPath(physicalPath);
  if (!installedRoot && !isCliBinaryPath(physicalPath)) return null;
  const identity = resolveEntrypointPathIdentity(installedRoot ? join(installedRoot, 'happier') : physicalPath, 'process_command');
  return identity.status === 'known' ? identity : null;
}

export function resolveSessionRunnerEntrypointIdentityFromProcessCommand(
  processCommand: string | null | undefined,
  executablePath?: string,
): SessionRunnerEntrypointIdentity {
  const command = typeof processCommand === 'string' ? processCommand.trim() : '';
  if (!command) return unknownIdentity('empty_command');

  const entrypoint = findEntrypointToken(tokenizeCommandLine(command));
  const typed = entrypoint ? resolveEntrypointPathIdentity(entrypoint, 'process_command') : unknownIdentity('entrypoint_not_found');
  if (!executablePath || (typed.status === 'known' && isGenerationAttestedComparableId(typed.comparableId))) return typed;
  return resolveInstalledCliExecutableIdentity(executablePath) ?? typed;
}

export function resolveEntrypointIdentityFromLaunchSpec(
  launchSpec: HappyCliSubprocessLaunchSpec | null | undefined,
): SessionRunnerEntrypointIdentity {
  if (!launchSpec) return unknownIdentity('empty_launch_spec');
  const entrypoint = findEntrypointToken([launchSpec.filePath, ...launchSpec.args]);
  if (!entrypoint) return unknownIdentity('entrypoint_not_found');
  return resolveEntrypointPathIdentity(entrypoint, 'launch_spec');
}

export function resolveCurrentSessionRunnerLaunchIdentity(): SessionRunnerEntrypointIdentity {
  try {
    return resolveEntrypointIdentityFromLaunchSpec(buildHappyCliSubprocessLaunchSpec(['daemon', 'start-sync']));
  } catch {
    return unknownIdentity('unsupported_launch_spec');
  }
}
