import { posix, resolve, win32 } from 'node:path';
import { isHomeDirPath } from '@happier-dev/cli-common/path';

import { resolveRequestedSessionDirectoryIntent } from '@/agent/runtime/resolveRequestedSessionDirectory';
import { readFlagValue, readRawFlagValue } from '@/cli/commands/shared/argvFlags';
import { readActiveMachineId } from '@/daemon/machineIdentity/machineRegistrationStore';
import { normalizeBackendTargetKeysFromCsv } from './normalizeBackendTargetKeys';

export function readSessionTargetFlags(argv: readonly string[]) {
  const backendRaw = readFlagValue(argv, '--backend') ?? readFlagValue(argv, '--agent') ?? '';
  const targets = normalizeBackendTargetKeysFromCsv(backendRaw);
  return {
    backendRaw,
    backendTargetKey: targets.length === 1 ? targets[0]! : null,
    machineId: readFlagValue(argv, '--machine-id'),
    requestedDirectory: readRawFlagValue(argv, '--path'),
  };
}

export async function resolveSessionCliPath(path: string, machineId: string | null | undefined): Promise<string> {
  if (posix.isAbsolute(path) || win32.isAbsolute(path) || isHomeDirPath(path)) return path;
  if (machineId && machineId !== await readActiveMachineId()) return path;

  return resolve(resolveRequestedSessionDirectoryIntent(), path);
}
