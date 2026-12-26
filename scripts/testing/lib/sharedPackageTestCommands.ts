import { partitionByWeight } from '../weightedPartition.mjs';
import type { CommandSuiteEntry } from './runCommandSuite.ts';

export type SharedPackageTestMode = 'local' | 'ci';

export interface SharedPackageTestPart {
  index: number;
  count: number;
}

export interface SharedPackageTestCommand extends CommandSuiteEntry {
  /** The command remains mandatory in CI, whose workflow provisions its external prerequisite. */
  requiresCiProvisioning?: true;
  ciSeconds?: number;
  /** A test and its prerequisite build must run on the same runner. */
  ciGroup?: string;
}

const PUBLIC_SDK_CI_GROUP = 'public-sdk';

/**
 * Canonical command inventory for package-level tests that do not own a dedicated CI job.
 * The executor, test-wiring classifier, and workflow parity checks all consume this list.
 * Weights are rounded seconds from the five-part worker run. Commands that stopped
 * before testing use their measured preparation time, prior estimate, or the earlier sample median.
 */
export const SHARED_PACKAGE_TEST_COMMANDS = [
  { id: 'privacy-kit:test', ciSeconds: 2, args: ['--filter', 'privacy-kit', '--silent', 'run', 'test'] },
  {
    id: 'privacy-kit:bun',
    ciSeconds: 1,
    args: ['--filter', 'privacy-kit', '--silent', 'run', 'test:runtime:bun'],
    requiresCiProvisioning: true,
  },
  { id: 'protocol', args: ['--filter', '@happier-dev/protocol', '--silent', 'run', 'test'] },
  { id: 'peer-mediation', ciGroup: 'peer-mediation', ciSeconds: 19, args: ['--filter', '@happier-dev/peer-mediation', '--silent', 'run', 'test'] },
  { id: 'peer-transport', ciSeconds: 25, args: ['--filter', '@happier-dev/peer-transport', '--silent', 'run', 'test'] },
  { id: 'transfers', ciGroup: 'peer-mediation', args: ['--filter', '@happier-dev/transfers', '--silent', 'run', 'test'] },
  { id: 'model-packs', ciSeconds: 20, args: ['--filter', '@happier-dev/model-packs', '--silent', 'run', 'test'] },
  { id: 'terminal-native', args: ['--filter', '@happier-dev/terminal-native', '--silent', 'run', 'test'] },
  { id: 'sherpa-native', ciSeconds: 10, args: ['--filter', '@happier-dev/sherpa-native', '--silent', 'run', 'test'] },
  { id: 'agents', ciSeconds: 41, args: ['--filter', '@happier-dev/agents', '--silent', 'run', 'test'] },
  { id: 'cli-common', ciGroup: PUBLIC_SDK_CI_GROUP, ciSeconds: 1010, args: ['--filter', '@happier-dev/cli-common', '--silent', 'run', 'test'] },
  { id: 'release-runtime', ciSeconds: 2, args: ['--filter', '@happier-dev/release-runtime', '--silent', 'run', 'test'] },
  { id: 'analytics', ciSeconds: 2, args: ['--filter', '@happier-dev/analytics', '--silent', 'run', 'test'] },
  { id: 'brand', ciSeconds: 2, args: ['--filter', '@happier-dev/brand', '--silent', 'run', 'test'] },
  { id: 'database-protocol', ciSeconds: 9, args: ['--filter', '@happier-dev/database-protocol', '--silent', 'run', 'test'] },
  {
    id: 'databases',
    ciSeconds: 34,
    args: ['--filter', '@happier-dev/databases', '--silent', 'run', 'test'],
    requiresCiProvisioning: true,
  },
  { id: 'deployment-protocol', ciSeconds: 8, args: ['--filter', '@happier-dev/deployment-protocol', '--silent', 'run', 'test'] },
  { id: 'deployments', ciSeconds: 57, args: ['--filter', '@happier-dev/deployments', '--silent', 'run', 'test'] },
  { id: 'forge-ci', ciSeconds: 49, args: ['--filter', '@happier-dev/forge-ci', '--silent', 'run', 'test'] },
  { id: 'sync-client', ciSeconds: 67, args: ['--filter', '@happier-dev/sync-client', '--silent', 'run', 'test'] },
  { id: 'voice-realtime-bridge', ciSeconds: 14, args: ['--filter', '@happier-dev/voice-realtime-bridge', '--silent', 'run', 'test'] },
  { id: 'voice-visual', ciSeconds: 3, args: ['--filter', '@happier-dev/voice-visual', '--silent', 'run', 'test'] },
  { id: 'support', ciSeconds: 3, args: ['--filter', '@happier-dev/support', '--silent', 'run', 'test'] },
  { id: 'connection-supervisor', ciSeconds: 2, args: ['--filter', '@happier-dev/connection-supervisor', '--silent', 'run', 'test'] },
  { id: 'session-core', ciSeconds: 50, args: ['--filter', '@happier-dev/session-core', '--silent', 'run', 'test'] },
  { id: 'bootstrap', ciGroup: PUBLIC_SDK_CI_GROUP, ciSeconds: 48, args: ['--filter', '@happier-dev/bootstrap', '--silent', 'run', 'test:unit:local'] },
  { id: 'bootstrap:scripts', ciSeconds: 1, args: ['--filter', '@happier-dev/bootstrap', '--silent', 'run', 'test:scripts:local'] },
  { id: 'channels-protocol:build', ciGroup: PUBLIC_SDK_CI_GROUP, args: ['--filter', '@happier-dev/channels-protocol', '--silent', 'run', 'build'] },
  { id: 'channels-protocol:test', ciSeconds: 141, ciGroup: PUBLIC_SDK_CI_GROUP, args: ['--filter', '@happier-dev/channels-protocol', '--silent', 'run', 'test'] },
  { id: 'email-transports-protocol:build', ciGroup: PUBLIC_SDK_CI_GROUP, args: ['--filter', '@happier-dev/email-transports-protocol', '--silent', 'run', 'build'] },
  { id: 'email-transports-protocol:test', ciSeconds: 8, ciGroup: PUBLIC_SDK_CI_GROUP, args: ['--filter', '@happier-dev/email-transports-protocol', '--silent', 'run', 'test'] },
  { id: 'triage-protocol', ciGroup: PUBLIC_SDK_CI_GROUP, args: ['--filter', '@happier-dev/triage-protocol', '--silent', 'run', 'test'] },
  { id: 'triage-sources', ciSeconds: 64, args: ['--filter', '@happier-dev/triage-sources', '--silent', 'run', 'test'] },
  { id: 'ssh-native', ciSeconds: 1, args: ['--filter', '@happier-dev/ssh-native', '--silent', 'run', 'test'] },
  { id: 'audio-stream-native', ciSeconds: 1, args: ['--filter', '@happier-dev/audio-stream-native', '--silent', 'run', 'test'] },
  { id: 'desktop', ciSeconds: 4, args: ['--filter', '@happier-dev/desktop', '--silent', 'run', 'test'] },
  { id: 'desktop-native', ciSeconds: 1, args: ['--filter', '@happier-dev/desktop-native', '--silent', 'run', 'test'] },
  { id: 'iroh-native:build', ciGroup: 'iroh-native', ciSeconds: 32, args: ['--filter', '@happier-dev/iroh-native', '--silent', 'run', 'build'] },
  { id: 'iroh-native:test', ciGroup: 'iroh-native', ciSeconds: 38, args: ['--filter', '@happier-dev/iroh-native', '--silent', 'run', 'test'] },
  { id: 'docs:test', ciSeconds: 19, args: ['--filter', 'docs', '--silent', 'run', 'test'] },
  { id: 'docs:content', ciSeconds: 35, args: ['--filter', 'docs', '--silent', 'run', 'check:content'] },
  {
    id: 'website',
    ciSeconds: 240,
    args: ['--filter', '@happier-dev/website', '--silent', 'run', 'test'],
    requiresCiProvisioning: true,
  },
  { id: 'test-harness', ciSeconds: 53, args: ['--filter', '@happier-dev/tests', '--silent', 'run', 'test:scripts:self'] },
  {
    id: 'test-harness:live-fixtures',
    ciSeconds: 57,
    args: ['--filter', '@happier-dev/tests', '--silent', 'run', 'test:testkit:self'],
    requiresCiProvisioning: true,
  },
  { id: 'relay-server', ciSeconds: 10, args: ['--dir', 'packages/relay-server', '--silent', 'run', 'test'] },
  {
    id: 'plugin-ui:browser',
    ciGroup: PUBLIC_SDK_CI_GROUP,
    ciSeconds: 24,
    requiresCiProvisioning: true,
    // Paging loses its reading anchor and ordered Collection loses focus after a host DOM move.
    args: ['exec', 'node', '--test', '--test-concurrency=1', 'packages/plugin-ui/scripts/!(collectionPaging|orderedCollection).browser.test.mjs'],
  },
  {
    id: 'repository-tooling',
    ciGroup: PUBLIC_SDK_CI_GROUP,
    ciSeconds: 66,
    args: [
      'exec', 'node', '--test', '--test-concurrency=2',
      'scripts/pipeline/checks/lib/**/*.test.mjs',
      'scripts/pipeline/release/{lib,publishing,release-notes}/**/*.test.mjs',
      'scripts/landed/*.test.mjs', 'scripts/codemods/*.test.mjs',
      '.claude/hooks/*.test.mjs', '.codex/hooks/*.test.mjs',
    ],
  },
  {
    id: 'test-tooling',
    ciSeconds: 20,
    // These scripts check Node's own module resolution and require the unmodified loader.
    args: [
      'exec', 'node', '--experimental-strip-types', '--test', '--test-concurrency=1',
      'scripts/testing/!(uiActionParity|vitestWorkspacePackageResolution).test.ts',
      'scripts/testing/lib/!(ui*).test.ts',
      'scripts/migrations/extensions/bootstrapExtensionPackage.test.ts',
    ],
  },
  {
    id: 'test-tooling:source',
    ciGroup: PUBLIC_SDK_CI_GROUP,
    ciSeconds: 186,
    // The full UI parity and compiler partition tests need the broader UI validation lane.
    // The library Action parity suite already imports the keyboard reachability suite.
    args: [
      'exec', 'node', '--conditions=happier-source', '--import', './packages/cli-common/registerSourceRuntime.mjs',
      '--test', '--test-concurrency=1',
      'scripts/testing/!(vitestWorkers).test.mjs',
      'scripts/testing/vitestWorkspacePackageResolution.test.ts',
      'scripts/testing/lib/uiActionParity*.test.ts',
      'scripts/testing/lib/compilerBaseline.test.mjs',
      'scripts/testing/migrations/**/*.test.ts',
      'scripts/testing/process/*.test.mjs',
    ],
  },
  {
    id: 'repository-migrations',
    ciSeconds: 7,
    // The scaffolder's ESM entrypoint is covered by the native Node tooling command.
    args: [
      'exec', 'node', '--conditions=happier-source', '--import', './packages/cli-common/registerSourceRuntime.mjs', '--test',
      'scripts/migrations/*.test.ts',
      'scripts/migrations/extensions/!(bootstrapExtensionPackage|syncCliBundledExtensionPackaging).test.ts',
    ],
  },
] as const satisfies readonly SharedPackageTestCommand[];

export function selectSharedPackageTestCommands(
  mode: SharedPackageTestMode,
  part?: SharedPackageTestPart,
): readonly SharedPackageTestCommand[] {
  const commands: readonly SharedPackageTestCommand[] = SHARED_PACKAGE_TEST_COMMANDS;
  if (mode === 'local') return commands.filter((command) => !command.requiresCiProvisioning);
  if (!part) return commands;

  // Part 1 also runs the Public SDK and Plugin Platform steps. Carry forward
  // the latest worker timings for the SDK step (606s) and Platform startup (8s).
  const secondsByGroup = new Map<string, number>([[PUBLIC_SDK_CI_GROUP, 614]]);
  for (const command of commands) {
    if (command.id === 'protocol') continue;
    const group = command.ciGroup ?? command.id;
    secondsByGroup.set(group, (secondsByGroup.get(group) ?? 0) + (command.ciSeconds ?? 20));
  }
  const partitions = partitionByWeight({
    items: secondsByGroup.keys(),
    partitionCount: part.count,
    weightOf: (group: string) => secondsByGroup.get(group)!,
  });
  // The workflow builds the public SDK in part 1 before its dependents run.
  const sdkPartition = partitions.findIndex((groups) => groups.includes(PUBLIC_SDK_CI_GROUP));
  if (sdkPartition > 0) {
    [partitions[0], partitions[sdkPartition]] = [partitions[sdkPartition], partitions[0]];
  }
  const selectedGroups = new Set(partitions[part.index - 1]);
  return commands.flatMap((command) => {
    if (command.id === 'protocol') {
      return [{ ...command, args: [...command.args, `--shard=${part.index}/${part.count}`] }];
    }
    return selectedGroups.has(command.ciGroup ?? command.id) ? [command] : [];
  });
}
