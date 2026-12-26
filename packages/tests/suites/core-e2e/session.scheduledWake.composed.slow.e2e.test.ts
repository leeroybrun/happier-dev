import { expect, it } from 'vitest';

import { SessionMessageSendResultV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { SessionScheduledWakeV1Schema } from '@happier-dev/protocol/actions/specs/session/control';

import { startProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { createIsolatedFakeClaudeControlShim, readFakeClaudeLogEvents, waitForFakeClaudeUserText } from '../../src/testkit/fakeClaude';
import { fetchJson } from '../../src/testkit/http';
import { startDatabaseWorkbenchPostgres } from '../../src/testkit/process/databaseWorkbenchPostgres';
import { createRunDirs } from '../../src/testkit/runDir';
import { bindSessionMcpAgent } from '../../src/testkit/sessionMcpAgent';
import { fetchSessionV2 } from '../../src/testkit/sessions';
import { waitFor } from '../../src/testkit/timing';

const run = createRunDirs({ runLabel: 'scheduled-wake' });

it('wakes an idle Session for the schedule its admitted agent created', async () => {
  const database = await startDatabaseWorkbenchPostgres({ preloadStatistics: false });
  let home: Awaited<ReturnType<typeof startProjectDaemonFixture>> | undefined;
  try {
    const fixture = home = await startProjectDaemonFixture({
      testDir: run.testDir('home'), dbProvider: 'postgres',
      serverEnv: { DATABASE_URL: database.homeDatabaseUrl },
    });
    const account = await fixture.createAccount('scheduled-wake-owner');
    const vendor = await createIsolatedFakeClaudeControlShim({
      testDir: run.testDir('agent'), scenario: 'session-mcp-tool',
      captureEnvironmentKeys: [], logFullStdin: true,
    });
    const machine = await fixture.enrollDaemon(account, { env: { HAPPIER_CLAUDE_PATH: vendor.executablePath } });
    const { sessionId } = await fixture.assertKnownGoodSessionControl(account, machine, { permissionMode: 'default' });
    const cli = await account.actionsFromEnrolledCli(machine);
    const agent = await bindSessionMcpAgent({
      sessionId, logPath: vendor.logPath,
      executeAsPerson: async (actionId, input) => {
        const result = await cli.execute(actionId, input, { defaultSessionId: sessionId });
        if (result.ok && actionId === 'session.message.send') {
          const delivery = SessionMessageSendResultV1Schema.parse(result.result);
          expect(['accepted', 'replied']).toContain(delivery.status);
          if (delivery.status === 'replied') expect(delivery.outcome.kind).toBe('answer');
        }
        return result;
      },
    });
    const callWake = async (actionId: string, input: unknown) => {
      const result = await agent.execute(actionId, input);
      if (!result.ok) throw new Error(`${actionId} failed (${result.errorCode}): ${result.error ?? ''}`);
      return result.result;
    };
    try {
      const readSession = () => fetchSessionV2(fixture.server.baseUrl, account.auth.token, agent.sessionId);
      const first = SessionScheduledWakeV1Schema.parse(await callWake('session.wake.schedule', { inMinutes: 5, reason: 'cancel this wake' }));
      expect(await callWake('session.wake.list', {})).toEqual({ wakes: [first] });
      expect(await callWake('session.wake.cancel', { wakeId: first.wakeId })).toEqual({ cancelled: true });
      expect(await callWake('session.wake.list', {})).toEqual({ wakes: [] });

      const previousTurn = (await readSession()).latestTurnId;
      const reason = 'scheduled wake proof from a settled Agent turn';
      const scheduled = SessionScheduledWakeV1Schema.parse(await callWake('session.wake.schedule', { inMinutes: 0.25, reason }));
      let schedulingTurn: string | null | undefined;
      await waitFor(async () => {
        const session = await readSession();
        if (typeof session.latestTurnId !== 'string') return false;
        schedulingTurn = session.latestTurnId;
        return schedulingTurn !== previousTurn && session.latestTurnStatus === 'completed';
      }, { timeoutMs: 30_000, context: 'the Agent returns to idle after scheduling its wake' });
      expect(Date.now()).toBeLessThan(Date.parse(scheduled.scheduledAt));

      await waitFor(async () => {
        const session = await readSession();
        return session.latestTurnId !== schedulingTurn && session.latestTurnStatus === 'completed';
      }, { timeoutMs: 60_000, context: 'the due wake turns idle Session input into a completed turn' });
      const response = await fetchJson<{ messages: { localId: string | null; content: unknown }[] }>(
        `${fixture.server.baseUrl}/v1/sessions/${agent.sessionId}/messages?limit=100`,
        { headers: { Authorization: `Bearer ${account.auth.token}` } },
      );
      expect(response.status).toBe(200);
      expect(response.data?.messages.filter(message => message.localId?.startsWith('scheduled-session-wake:'))).toHaveLength(1);
      await waitForFakeClaudeUserText(vendor.logPath, text => text.includes(reason));
      expect(await callWake('session.wake.list', {})).toEqual({ wakes: [] });
    } catch (error) {
      const events = (await readFakeClaudeLogEvents(vendor.logPath)).map(event => {
        const prompt = typeof event.userText === 'string' ? event.userText : '';
        return {
          type: event.type, messageType: event.messageType, controlSubtype: event.controlSubtype,
          hasSessionMcpContext: typeof event.sessionMcpContextFile === 'string',
          hasScheduleCommand: prompt.includes('session.wake.schedule'),
          commandIsLastLine: prompt.trimEnd().split('\n').at(-1)?.includes('session.wake.schedule'),
          failure: event.failure,
        };
      });
      const session = await fetchSessionV2(fixture.server.baseUrl, account.auth.token, agent.sessionId);
      throw new Error(`Scheduled wake journey failed (${session.latestTurnStatus}): ${JSON.stringify(events.slice(-20))}`, { cause: error });
    } finally { await agent.stop(); }
  } finally {
    try { await home?.stop(); } finally { await database.stop(); }
  }
}, 480_000);
