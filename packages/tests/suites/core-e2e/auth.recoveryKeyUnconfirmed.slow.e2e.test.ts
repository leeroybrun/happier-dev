import { expect, it } from 'vitest';
import { formatRecoveryKey } from '@happier-dev/protocol/auth/recoveryKey';
import {
  SESSION_CONTENT_ROOT_UPGRADE_COMMAND,
  SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE,
} from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';

import { startProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { readEnrolledProjectDaemonHome } from '../../src/testkit/daemon/projectDaemonEnrollment';
import { createIsolatedFakeClaudeControlShim } from '../../src/testkit/fakeClaude';
import { createRunDirs } from '../../src/testkit/runDir';
import { runCliJson } from '../../src/testkit/uiE2e/cliJson';

const run = createRunDirs({ runLabel: 'recovery-key-unconfirmed' });

it('starts Sessions on a computer whose recovery-key sign-in could not confirm its key, once the named command ran', async () => {
  let homeUnreachable = true;
  const fixture = await startProjectDaemonFixture({
    testDir: run.testDir('home'), dbProvider: 'sqlite',
    beforeHttpRequest: request => {
      if (homeUnreachable && request.method === 'POST' && request.path.endsWith('/content-root-upgrade')) {
        throw new Error('The Home did not answer');
      }
    },
  });
  try {
    const account = await fixture.createAccount('recovery-key-owner');
    const vendor = await createIsolatedFakeClaudeControlShim({ testDir: run.testDir('agent'), captureEnvironmentKeys: [], logFullStdin: false });
    const homeDir = run.testDir('computer');
    // This computer knows the Home by its own address and reaches it through the observer.
    const throughObserver = { HAPPIER_PUBLIC_SERVER_URL: fixture.server.baseUrl, HAPPIER_SERVER_URL: fixture.actionServerApiUrl };
    // The person's own shell: Happier has it whether it was started there or by the command.
    const shell = { ...throughObserver, HAPPIER_CLAUDE_PATH: vendor.executablePath, HAPPIER_CLAUDE_CONFIG_DIR: `${homeDir}/.claude` };
    const signIn = (label: string, args: readonly string[]) => runCliJson({
      testDir: run.testDir(label), cliHomeDir: homeDir, serverUrl: fixture.actionServerApiUrl,
      webappUrl: fixture.server.baseUrl, label, acceptedExitCodes: [1], env: { ...process.env, ...shell, NODE_OPTIONS: fixture.sourceOptions },
      launchOptions: { preferSourceEntrypoint: true, skipSharedDepsBuild: true },
      args: [...args, '--secrets-json-stdin', '--json'],
      stdin: JSON.stringify({ v: 1, secrets: { recoveryKey: formatRecoveryKey(account.auth.accountSigningSeed) } }),
    });

    const signedIn = await signIn('sign-in', ['auth', 'recovery-key', 'login', '--server-url', fixture.server.baseUrl,
      '--local-server-url', fixture.actionServerApiUrl, '--persist']);
    expect(signedIn, JSON.stringify(signedIn)).toMatchObject({ ok: true, data: { warning: {
      code: SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE,
      message: expect.stringContaining(SESSION_CONTENT_ROOT_UPGRADE_COMMAND),
    } } });
    homeUnreachable = false;
    const pairedHome = await readEnrolledProjectDaemonHome({ homeDir, serverId: fixture.serverId, accountToken: account.auth.token });
    const computer = await fixture.enrollDaemon(account, { pairedHome, env: shell });
    const start = () => fixture.assertKnownGoodSessionControl(account, computer);
    // The computer's own sign-in can't make up for the lost confirmation, not even with the Home back and a fresh start.
    await expect(start()).rejects.toThrow(SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE);

    const finished = await signIn('finish', SESSION_CONTENT_ROOT_UPGRADE_COMMAND.split(' ').slice(1));
    expect(finished, JSON.stringify(finished)).toMatchObject({ ok: true, data: { machineId: computer.target.machineId } });
    expect(finished.data).not.toHaveProperty('warning');
    // Happier was running there, so the command started it again with the new sign-in; nothing else is needed.
    expect((await start()).metadata.machineId).toBe(computer.target.machineId);
  } finally {
    await fixture.stop();
  }
}, 480_000);
