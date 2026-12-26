import { join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';

import { presentUiProviderRuntimeIssue } from '@happier-tests/ui-provider-failure-presentation';
import { writeFakeCodexAppServerScript } from '../../src/testkit/codexAppServerRemoteHarness';
import { startProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { startDatabaseWorkbenchPostgres } from '../../src/testkit/process/databaseWorkbenchPostgres';
import { waitForAssistantMessageContaining } from '../../src/testkit/providers/scenarios/sessionRuntime';
import { createRunDirs } from '../../src/testkit/runDir';
import { fetchSessionV2 } from '../../src/testkit/sessions';
import { waitFor } from '../../src/testkit/timing';

const run = createRunDirs({ runLabel: 'core' });

it('retains the native Codex model refusal in Home and offers Choose model', async () => {
  const testDir = run.testDir('codex-app-server-model-refusal');
  const refuseModelForPrompt = 'Trigger the native model lookup refusal.';
  const assistantReply = 'The native Codex control answered.';
  const nativeExecutable = await writeFakeCodexAppServerScript({ dir: testDir,
    requestLogPath: join(testDir, 'native-requests.jsonl'), refuseModelForPrompt, assistantReply });
  const postgres = await startDatabaseWorkbenchPostgres({ preloadStatistics: false });
  onTestFinished(() => postgres.stop());
  const fixture = await startProjectDaemonFixture({ testDir, dbProvider: 'postgres',
    serverEnv: { DATABASE_URL: postgres.homeDatabaseUrl } });
  onTestFinished(() => fixture.stop());
  const account = await fixture.createAccount('codex-model-refusal');
  const machine = await fixture.enrollDaemon(account, { env: {
    HAPPIER_CODEX_PATH: nativeExecutable, HAPPIER_CODEX_APP_SERVER_BIN: nativeExecutable, HAPPIER_CODEX_BACKEND_MODE: 'appServer',
  } });
  const spawn = await account.execute('session.spawn_new', {
    executionTarget: machine.target, directory: { kind: 'path', path: machine.workspaceDir },
    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
    terminal: { mode: 'plain' }, connectedServices: { v: 2, bindingsByServiceId: {} },
  });
  if (!spawn.ok) {
    const details = SessionSpawnNewActionResultV1Schema.safeParse(spawn.details);
    const launchCode = details.success && details.data.type === 'error'
      ? ('launchError' in details.data ? details.data.launchError?.code : undefined) ?? details.data.code
      : undefined;
    throw new Error(`Fixture Codex Session launch refused: ${spawn.errorCode}${launchCode ? ` (${launchCode})` : ''}`);
  }
  const session = SessionSpawnNewActionResultV1Schema.parse(spawn.result);
  if (session.type !== 'success') throw new Error(`Fixture Codex Session launch returned ${session.type}`);
  const { sessionId } = session;
  const { baseUrl } = fixture.server;
  const { token } = account.auth;
  const crypto = await account.readSessionCrypto(sessionId);
  if (!crypto.selectedSecret) throw new Error('Missing fixture Session content key');
  const send = async (message: string) => {
    expect(await account.execute('session.message.send', { sessionId, message, reply: 'none' }))
      .toMatchObject({ ok: true, result: { status: 'accepted' } });
  };

  await send('Verify the native Codex control.');
  await waitForAssistantMessageContaining({ baseUrl, token, sessionId, secret: crypto.selectedSecret,
    encryptionVariant: crypto.selectedUsesDataKeyVariant ? 'dataKey' : 'legacy', requiredSubstring: assistantReply, timeoutMs: 45_000 });

  await send(refuseModelForPrompt);
  let issue: Awaited<ReturnType<typeof fetchSessionV2>>['lastRuntimeIssue'] = null;
  await waitFor(async () => {
    const observed = await fetchSessionV2(baseUrl, token, sessionId);
    issue = observed.lastRuntimeIssue;
    return observed.latestTurnStatus === 'failed' && issue !== null;
  }, { timeoutMs: 45_000, context: 'Home publishes the failed native Codex turn' });
  expect(issue).toMatchObject({
    code: 'provider_model_not_found',
    failureCause: { phase: 'turn', failureReason: 'model_selection_required', providerErrorCode: 'model_not_found' },
  });
  const presentation = presentUiProviderRuntimeIssue(issue);
  expect(presentation).toMatchObject({ recoveryAction: 'choose_model', unexplained: false });
  expect(JSON.stringify({ issue, presentation })).not.toContain('Private model lookup detail');
});
