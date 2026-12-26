import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { runCommandSuite, type CommandSuiteEntry } from './lib/runCommandSuite.ts';
import { runPnpmCommand } from './lib/runPnpmCommand.ts';
import {
  selectSharedPackageTestCommands,
  type SharedPackageTestMode,
  type SharedPackageTestPart,
} from './lib/sharedPackageTestCommands.ts';

export { selectSharedPackageTestCommands, SHARED_PACKAGE_TEST_COMMANDS } from './lib/sharedPackageTestCommands.ts';

export interface RunSharedPackageTestsOptions {
  rootDir?: string;
  commands?: readonly CommandSuiteEntry[];
  mode?: SharedPackageTestMode;
  part?: SharedPackageTestPart;
  maxConcurrent?: number;
  runCommand?: (command: CommandSuiteEntry) => Promise<void>;
}

export async function runSharedPackageTests(
  options: RunSharedPackageTestsOptions = {},
): Promise<readonly CommandSuiteEntry[]> {
  const rootDir = options.rootDir ?? process.cwd();
  return runCommandSuite({
    commands: options.commands ?? selectSharedPackageTestCommands(options.mode ?? 'local', options.part),
    maxConcurrent: options.maxConcurrent,
    suiteName: 'Shared package test suite',
    runCommand: options.runCommand ?? ((command) => runPnpmCommand(command, rootDir)),
  });
}

export function parseSharedPackageTestArgs(
  args: readonly string[],
): { mode: SharedPackageTestMode; part?: SharedPackageTestPart } {
  if (args.length === 0) return { mode: 'local' };
  const [modeFlag, mode, partFlag] = args;
  if (modeFlag === '--mode' && (mode === 'local' || mode === 'ci')) {
    if (args.length === 2) return { mode };
    if (args.length === 3 && mode === 'ci') {
      const match = /^--part=([1-9]\d*)\/([1-9]\d*)$/u.exec(partFlag ?? '');
      if (match) {
        const index = Number(match[1]);
        const count = Number(match[2]);
        if (Number.isSafeInteger(count) && index <= count) return { mode, part: { index, count } };
      }
    }
  }
  throw new Error('Usage: runSharedPackageTests.ts [--mode local|ci [--part=N/M]]');
}

async function main(): Promise<void> {
  await runSharedPackageTests(parseSharedPackageTestArgs(process.argv.slice(2)));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
