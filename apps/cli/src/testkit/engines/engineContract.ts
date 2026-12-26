import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { reloadConfiguration } from '@/configuration';
import { removeTempDir } from '@/testkit/fs/tempDir';
import { logger } from '@/ui/logger';
import { canSteer, openCloudSession, openSession, startRun, withFailingClose, type BusyChoice, type CloudHome, type EngineConversation } from './host';
import { getHappierTempRoot } from '@happier-dev/cli-common/tempDirs';
import type { ConversationRecording, VendorRecording } from './recordings/fill';
import type { CloudEnd, CloudEngine, CloudSituation, SimulatedEngine, WithSimulatedEngine } from './types';

let home: string;
/** Windows can need over a second to save a turn's end and start the next Agent; Vitest's own wait is one second. */
const waitFor = <T>(check: () => T | Promise<T>) => vi.waitFor(check, { timeout: 5_000 });
let logStart = 0;
/** Where the running scenario stands, for the report of one that hangs. */
let readStage: (() => object) | null = null;
const readLog = () => {
  logger.flushSync();
  return existsSync(logger.logFilePath) ? readFileSync(logger.logFilePath, 'utf8') : '';
};
beforeEach(() => {
  // The name stays short, because some Agents put a socket into their temporary folder.
  home = mkdtempSync(join(tmpdir(), 'eng-'));
  vi.stubEnv('HAPPIER_HOME_DIR', home);
  mkdirSync(join(home, 't'));
  for (const name of ['TMPDIR', 'TEMP', 'TMP']) vi.stubEnv(name, join(home, 't'));
  reloadConfiguration();
  logStart = readLog().length;
});
afterEach(async ({ task }) => {
  // A hang that only another computer shows can't be looked at later: say what is known now.
  if (task.result?.state === 'fail') console.error('Left at the failure:', readStage?.(), readLog().slice(logStart).split('\n').slice(-100).join('\n'));
  readStage = null;
  vi.unstubAllEnvs();
  reloadConfiguration();
  await removeTempDir(home);
});

const COMPLETED = { status: 'completed', reason: '' };

const CLOUD_REPLY = 'The complete cloud answer, with both sentences. It ends here.';
const CLOUD_NEXT = 'The second cloud answer has its own text.';

/** Cloud Sessions exercise vendor turns through the computer publisher. */
export function describeCloudEngine(engine: CloudEngine, getHome: () => CloudHome) {
  describe(engine.agentId + ' Cloud Session', () => {
    function check(situation: CloudSituation, name: string, exercise: (journey: Awaited<ReturnType<typeof open>>) => Promise<void>) {
      it(name, async context => {
        const reason = engine.unsupported[situation];
        if (reason) return context.skip(`doesn't apply: ${reason}`);
        const journey = await open(engine.freshSession === true || engine.freshSession === situation);
        try {
          await exercise(journey);
        } finally {
          await journey.close();
        }
      });
    }

    async function open(fresh: boolean) {
      const fixture = await getHome().createSession('', { enqueueImmediately: false });
      const vendor = engine.createVendor();
      const bind = (resume?: string) => openCloudSession(engine, vendor, fixture, resume);
      let active: Awaited<ReturnType<typeof bind>>;
      try {
        active = await bind(fresh ? undefined : engine.retainedId);
      } catch (error) {
        await fixture.close();
        throw error;
      }
      let count = 0;
      const turnId = () => `cloud-turn-${count}`;
      const readTurn = () => active.readTurn(turnId());
      const observe = async () => { await active.observe(); };
      const working = () => waitFor(async () => expect(await readTurn()).toMatchObject({ status: 'in_progress' }));
      const start = async (mayBeRefused = false) => {
        const text = `Cloud question ${++count}`;
        active.send(turnId(), text);
        await waitFor(() => {
          if (!mayBeRefused) expect(active.readSubmitError(), 'core submission error').toBeUndefined();
          expect(vendor.submissions, 'the vendor got each question once').toEqual(
            Array.from({ length: count }, (_, index) => `Cloud question ${index + 1}`));
        });
        if (!mayBeRefused) await working();
      };
      const refused = (code: string) => waitFor(() => {
        expect(active.readRefusal()).toMatchObject({ code });
      });
      const settled = () => waitFor(async () => {
        await observe();
        const row = await readTurn();
        expect(row?.status).toMatch(/^(completed|failed|cancelled)$/);
        return row!;
      });
      const agentMessages = async () => (await fixture.readTranscript()).filter(row => row.messageRole === 'agent');
      const visibleOnce = (text: string) => waitFor(async () => {
        const transcript = (await agentMessages()).map(row => JSON.stringify(row.content)).join('\n');
        expect(transcript.split(text), 'whole assistant reply or explanation, written once').toHaveLength(2);
      });
      const reply = async (text: string) => {
        expect((await settled()).status).toBe('completed');
        await observe();
        await visibleOnce(text);
      };
      const end = (outcome: CloudEnd) => {
        vendor.end(outcome);
        vendor.releaseFinishedStream?.();
      };
      const next = async () => {
        await start();
        end({ text: CLOUD_NEXT });
        await reply(CLOUD_NEXT);
      };
      const restart = async (afterExit?: () => void) => {
        const providerId = active.readProviderId();
        expect(providerId, 'the publishing runtime found the vendor Session').toBe(engine.retainedId);
        await active.waitForTurnPublication(turnId());
        await active.dispose();
        afterExit?.();
        await fixture.restartPublisher({ retireBeforeDispatch: true });
        active = await bind(providerId);
      };
      return { vendor, start, working, refused, settled, agentMessages, reply, visibleOnce, end, next, restart, observe, readTurn,
        stop: () => active.stop(),
        async close() {
          vendor.dispose?.();
          try { await active.dispose(); }
          finally { await fixture.close(); }
        },
      };
    }

    check('paused', 'shows the vendor pause and accepts a later message', async ({ start, working, end, observe, settled, reply, visibleOnce, next }) => {
      await start();
      end('paused');
      const pause = engine.pause!;
      if ('notice' in pause) {
        await observe();
        await visibleOnce(pause.notice);
        await working();
        end({ text: CLOUD_REPLY }); // The person answered the elicitation in Factory.
        await reply(CLOUD_REPLY);
      } else {
        expect(await settled()).toMatchObject({ status: 'failed', lastRuntimeIssue: { code: pause.failure } });
      }
      await next();
    });

    check('credit', 'shows that the account is out of credit and can send after it recovers', async ({ vendor, start, end, reply, settled, refused, next }) => {
      await start();
      end({ text: CLOUD_REPLY });
      await reply(CLOUD_REPLY);
      vendor.exhaust!();
      await start(true);
      if (engine.creditRefusal) await refused(engine.creditRefusal);
      else expect(await settled()).toMatchObject({ status: 'failed', lastRuntimeIssue: { code: 'usage_limit' } });
      await next();
    });

    const empty = engine.emptyOutcome;
    check('empty', empty && 'failure' in empty
      ? 'reports a typed failure when Factory ends without an answer'
      : 'completes vendor success without fabricating an answer or a failure',
    async ({ start, end, settled, next, observe, agentMessages }) => {
      await start();
      await observe();
      const before = await agentMessages();
      end('empty');
      const terminal = await settled();
      if (empty && 'failure' in empty) {
        expect(terminal).toMatchObject({ status: 'failed', lastRuntimeIssue: { code: empty.failure } });
      } else {
        expect(terminal).toMatchObject({ status: 'completed', lastRuntimeIssue: null });
        await observe();
        const expected = empty ? [...before, expect.objectContaining({ localId: expect.stringMatching(empty.statusMessageId) })] : before;
        expect(await agentMessages()).toEqual(expected);
      }
      await next();
    });

    check('quiet', 'handles a stream ending before the work, without leaving the person waiting', async ({ vendor, start, working, end, observe, reply, settled, next }) => {
      await start();
      vendor.quiet!();
      if (engine.quietFailure) {
        expect(await settled()).toMatchObject({ status: 'failed', lastRuntimeIssue: { code: engine.quietFailure } });
      } else {
        await observe();
        await working();
        end({ text: CLOUD_REPLY });
        await reply(CLOUD_REPLY);
      }
      await next();
    });

    check('lateStop', 'keeps the answer and allows the next message when Stop follows the vendor end', async ({ vendor, start, end, reply, stop, next }) => {
      await start();
      if (engine.lateStopRace) {
        vendor.end({ text: CLOUD_REPLY }); // The vendor ended while the publisher still observes the stream.
        await stop();
        expect(vendor.stops).toBe(1);
        vendor.releaseFinishedStream?.();
        await reply(CLOUD_REPLY);
      } else {
        end({ text: CLOUD_REPLY });
        await reply(CLOUD_REPLY);
        await stop();
        await reply(CLOUD_REPLY);
      }
      await next();
    });

    check('stop', 'shows cancellation and accepts another message when stopped while working', async ({ vendor, start, stop, settled, next }) => {
      await start();
      await stop();
      expect(vendor.stops, 'Stop reached the vendor boundary').toBe(1);
      expect((await settled()).status).toBe('cancelled');
      await next();
    });

    check('quick', 'keeps a second message open until its own answer in the same vendor second', async ({ vendor, start, end, reply, observe, readTurn }) => {
      vi.setSystemTime(new Date());
      try {
        await start();
        end({ text: CLOUD_REPLY });
        await reply(CLOUD_REPLY);
        vendor.repeatPriorEnd?.();
        await start();
        await observe();
        expect(await readTurn()).toMatchObject({ status: 'in_progress' });
        end({ text: CLOUD_NEXT });
        await reply(CLOUD_NEXT);
      } finally {
        vi.useRealTimers();
      }
    });

    check('restartRunning', 'closes the turn when its computer publisher exits and recovers the whole answer once', async ({ vendor, start, restart, end, settled, visibleOnce, observe, readTurn, next }) => {
      await start();
      const exactTurn = vendor.turnId;
      const reads = vendor.reads;
      if (reads) await waitFor(async () => expect(await readTurn()).toMatchObject({ agentTurnId: exactTurn }));
      const priorReads = reads?.length ?? 0;
      await restart(() => end({ text: CLOUD_REPLY }));
      await settled();
      await observe();
      await visibleOnce(CLOUD_REPLY);
      expect(vendor.submissions).toEqual(['Cloud question 1']);
      if (reads) expect(new Set(reads.slice(priorReads))).toEqual(new Set([exactTurn]));
      await next();
    });

    check('restartEnded', 'keeps the previous answer once and continues after the computer publisher exits', async ({ start, end, reply, restart, next }) => {
      await start();
      end({ text: CLOUD_REPLY });
      await reply(CLOUD_REPLY);
      await restart();
      await reply(CLOUD_REPLY);
      await next();
    });
  });
}

const TOOL = { name: 'Bash', input: { command: 'ls' } };
const OTHER_TOOL = { name: 'Write', input: { filePath: 'other.txt', command: 'rm other.txt' } };
const conversations = Object.values(import.meta.glob<ConversationRecording>('./recordings/*.conversation.json', { eager: true, import: 'default' }));

/**
 * Faults these scenarios found and their fix has not landed yet, by their row in the engine plan; * is every Agent. Such a
 * scenario must fail; once its fault is fixed it turns that Agent's test red until its line is deleted here.
 */
const OPEN_FAULTS: Readonly<Record<string, string>> = {
  'Claude, background Run: shows a background report and answers the next message': '32',
  // Its plan is a to-do list, a tool call; a Run without a Session keeps no record of its tool calls.
  'Kilo, background Run: shows the drafted plan (conversation recorded': '5',
};

/** The processes that were started for this conversation's folder: the Agent and what holds it. */
const readProcesses = (folder: string) => process.platform === 'win32'
  // Windows refuses to remove a folder a process still works in, so the end of each scenario checks it there.
  ? [] : execFileSync('ps', ['-Aww', '-o', 'args='], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(line => line.includes(folder));

/** Names the process that made a private folder; it lies beside the folder. */
const MARKER = '.owner.json';

/** The folders in the temporary one. Happier's own folder for local connections stays; what is in it must go. */
const readTemporaryFolders = () => {
  const own = basename(getHappierTempRoot());
  return readdirSync(tmpdir(), { withFileTypes: true }).flatMap(entry => !entry.isDirectory() ? []
    : entry.name === own ? readdirSync(join(tmpdir(), own)).filter(name => !name.endsWith(MARKER)) : [entry.name]);
};

/** Every scenario against one engine, as a Session and as a background Run. */
export const describeEngine = (agent: string, withEngine: WithSimulatedEngine, recording?: VendorRecording) => describe(agent, () => {
  describe.each([['Session', openSession], ['background Run', startRun]] as const)('as a %s', (surface, start) => {
    /** `notApplicable` reports a scenario as skipped with its reason, never as passed. */
    const check = (name: string, act: (engine: SimulatedEngine, notApplicable: (why: string) => never) => Promise<void>) => {
      const fault = Object.entries(OPEN_FAULTS).find(([scenarioStart]) => `${agent}, ${surface}: ${name}`.startsWith(scenarioStart.replace('*', agent)))?.[1];
      return (fault ? it.fails : it)(fault ? `${name} [open fault ${fault}]` : name,
        context => withEngine(async engine => {
          const folders = readTemporaryFolders();
          readStage = () => ({ running: engine.vendor.running, messages: engine.vendor.prompts.length, stops: engine.vendor.stops,
            folders: readTemporaryFolders().filter(name => !folders.includes(name)) });
          await act(engine, why => context.skip(`doesn't apply: ${why}`));
          await waitFor(() => expect({ running: engine.vendor.running, processes: readProcesses(engine.cwd), folders: readTemporaryFolders() },
            'left behind after the end').toEqual({ running: 0, processes: [], folders }));
        }));
    };
    /** Starts the conversation with one message and waits until the vendor runs it. */
    const scenario = (name: string, act: (engine: SimulatedEngine, conversation: EngineConversation) => Promise<void>,
      whyNot: (engine: SimulatedEngine) => string | false | Promise<string | false> = () => false,
      input = 'First message') => check(name, async (engine, notApplicable) => {
      const reason = await whyNot(engine);
      if (reason) return notApplicable(reason);
      const conversation = await start(engine, input);
      try {
        await waitFor(async () => {
          if (!engine.vendor.prompts.length) throw new Error('The vendor got no message');
        });
        await act(engine, conversation);
        expect(conversation.openAsks, 'questions nobody can answer any more').toBe(0);
      } finally {
        await conversation.dispose();
      }
    });

    scenario('sends the first message with the chosen model and effort and shows the answer', async ({ vendor, model, effort }, conversation) => {
      await vendor.say('Hello from the vendor');
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
      expect(conversation.shown()).toContain('Hello from the vendor');
      expect(vendor.prompts).toEqual([{ text: expect.stringContaining('First message'), model, effort, conversation: expect.any(String), resumed: null }]);
    });

    check('removes the marker of every private folder with the folder', async engine => {
      const conversation = await start(engine, 'First message');
      await waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
      await engine.vendor.finishTurn();
      await conversation.outcome();
      await conversation.dispose();
      expect(readdirSync(tmpdir(), { recursive: true }).map(String).filter(name => name.endsWith(MARKER))).toEqual([]);
    });

    scenario('shows the model and effort the vendor really ran with', async ({ vendor }, conversation) => {
      await vendor.say('Hello');
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
      const { model, effort } = vendor.prompts[0]!;
      await waitFor(() => expect(conversation.shownChoice()).toEqual({ model, effort }));
    });

    check('shows no effort that neither the person chose nor the vendor named', async engine => {
      const conversation = await start({ ...engine, effort: null }, 'First message');
      try {
        await waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
        await engine.vendor.say('Hello');
        await engine.vendor.finishTurn();
        expect(await conversation.outcome()).toEqual(COMPLETED);
        expect([null, engine.vendor.prompts[0]!.effort]).toContain(conversation.shownChoice().effort);
      } finally {
        await conversation.dispose();
      }
    });

    scenario('asks before allowing a 300 KB tool request', async ({ vendor }, conversation) => {
      // Use the harness's vendor wire adapters with the large-command case from the engine audit.
      const command = "cat > sample.txt <<'END'\n" + 'sample line\n'.repeat(25_000) + 'END';
      const answer = vendor.askForTool({ name: 'Bash', input: { command } });
      await expect(Promise.race([
        waitFor(() => expect(conversation.openAsks).toBe(1)).then(() => 'asked'),
        answer,
      ])).resolves.toBe('asked');
      const pending = JSON.stringify(conversation.pendingAsks);
      expect(pending.includes(JSON.stringify(command).slice(1, -1))).toBe(true);
      await conversation.answer('approved');
      expect(await answer).toBe('allowed');
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
    });

    scenario('asks before allowing a one-line edit sent with both 130 KB file versions', async ({ vendor }, conversation) => {
      // ACP toolCall.content.diff follows the Gemini and Kilo request_permission frames in the engine audit.
      const unchanged = 'sample content\n'.repeat(9_000);
      const oldText = unchanged + 'before\n';
      const newText = unchanged + 'after\n';
      const answer = vendor.askForFileEdit!({ path: '/repo/sample.txt', oldText, newText });
      await expect(Promise.race([
        waitFor(() => expect(conversation.openAsks).toBe(1)).then(() => 'asked'),
        answer,
      ])).resolves.toBe('asked');
      const pending = JSON.stringify(conversation.pendingAsks);
      expect(pending.includes(JSON.stringify(oldText).slice(1, -1))).toBe(true);
      expect(pending.includes(JSON.stringify(newText).slice(1, -1))).toBe(true);
      await conversation.answer('approved');
      expect(await answer).toBe('allowed');
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
    }, ({ vendor }) => vendor.askForFileEdit ? false : 'the vendor does not use the ACP file-diff frame');

    scenario('runs a tool the person allows and refuses one the person denies', async ({ vendor }, conversation) => {
      const allowed = vendor.askForTool(TOOL);
      await conversation.answer('approved');
      expect(await allowed).toBe('allowed');
      const denied = vendor.askForTool(TOOL);
      await conversation.answer('denied');
      expect(await denied).toBe('refused');
      // Refusing one tool leaves the turn to the vendor.
      await vendor.say('Then I leave it.');
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
    });

    scenario('says which refused tool ended the work when the vendor adds no word', async ({ vendor }, conversation) => {
      const denied = vendor.askForTool(TOOL);
      await conversation.answer('denied');
      expect(await denied).toBe('refused');
      await vendor.finishTurn();
      // In a Session the person sees the refused tool; a Run hands on its result, so it must not pass for a finished one.
      // Some simulated vendors always write a line of their own; that line is the Run's answer.
      const outcome = await conversation.outcome();
      const answered = ['Working on it.', '"Done"'].some(line => conversation.shown().includes(line));
      expect(outcome).toEqual(surface === 'Session' || answered ? COMPLETED
        : { status: 'failed', reason: expect.stringMatching(/^\w+ was refused\. The Agent stopped there without an answer\.$/u) });
    });

    scenario('asks only once for a tool the person allows for the whole conversation, and again for another tool', async ({ vendor, grantableTool }, conversation) => {
      const tool = grantableTool ?? TOOL;
      const [first] = await Promise.all([vendor.askForTool(tool), conversation.answer('approved_for_session')]);
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
      const { asked } = conversation;
      await conversation.send('Use the same tool again, then another one');
      await waitFor(() => expect(vendor.prompts).toHaveLength(2));
      if (first !== 'allowed from now on') {
        // The vendor was not told, so the host has to remember the answer.
        expect(first).toBe('allowed');
        const again = vendor.askForTool(tool);
        await waitFor(async () => expect(await Promise.race([again, conversation.asked > asked ? 'asked again' : 'no answer yet'])).not.toBe('no answer yet'));
        expect(conversation.asked).toBe(asked);
        expect(await again).toBe('allowed');
      }
      const other = vendor.askForTool(OTHER_TOOL);
      await waitFor(() => expect(conversation.openAsks, 'the other tool waits for the person').toBe(1));
      await conversation.answer('approved');
      expect(await other).toBe('allowed');
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
    }, engine => engine.grantableTool === null && 'this Agent offers no lasting answer');

    // While the Agent works, what the vendor received decides, never only that the message came through somehow.
    const joinsTurn = async ({ vendor }: SimulatedEngine, conversation: EngineConversation, choice: BusyChoice) => {
      await waitFor(() => expect(conversation.working).toBe(true));
      const sent = conversation.sendWhileBusy('Also this', choice);
      void sent.catch(() => undefined);
      await waitFor(() => expect(vendor.steers).toEqual([expect.stringContaining('Also this')]));
      await vendor.finishTurn();
      await sent;
      expect(await conversation.outcome()).toEqual(COMPLETED);
      expect({ turns: vendor.prompts.length, stops: vendor.stops }).toEqual({ turns: 1, stops: 0 });
    };
    const waitsForTurn = async ({ vendor }: SimulatedEngine, conversation: EngineConversation, choice: BusyChoice) => {
      const sent = conversation.sendWhileBusy('Also this', choice);
      void sent.catch(() => undefined);
      await vendor.say('Still working');
      expect({ turns: vendor.prompts.length, steers: vendor.steers, stops: vendor.stops }).toEqual({ turns: 1, steers: [], stops: 0 });
      await vendor.finishTurn();
      await waitFor(() => expect(vendor.prompts.map(prompt => prompt.text)).toEqual(['First message', 'Also this'].map(text => expect.stringContaining(text))));
      await vendor.finishTurn();
      await sent;
      expect(await conversation.outcome()).toEqual(COMPLETED);
      expect({ steers: vendor.steers, stops: vendor.stops }).toEqual({ steers: [], stops: 0 });
    };

    scenario('adds a message to the running turn', (engine, conversation) => joinsTurn(engine, conversation, 'add to turn'),
      async engine => !(await canSteer(engine)) && 'this Agent takes nothing into a running turn');

    scenario('lets a message wait for the end of the turn when the Agent takes nothing into it', (engine, conversation) => waitsForTurn(engine, conversation, 'add to turn'),
      async engine => await canSteer(engine) && 'this Agent takes messages into a running turn');

    scenario('lets a message wait when the person chose "Wait for turn"', (engine, conversation) => waitsForTurn(engine, conversation, 'wait for turn'));

    scenario('never stops the work for a message sent without a choice, as Agents and Workflows do', async (engine, conversation) =>
      (await canSteer(engine) ? joinsTurn : waitsForTurn)(engine, conversation, null));

    scenario('shows the Agent at work before it has said anything', (_engine, conversation) => waitFor(() => expect(conversation.working).toBe(true)));

    scenario('stops the turn and then sends when the person chose "Stop and send"', async ({ vendor }, conversation) => {
      await vendor.say('Working');
      await waitFor(() => expect(conversation.working).toBe(true));
      await conversation.sendWhileBusy('Do this instead', 'stop and send');
      await waitFor(() => expect(vendor.prompts).toHaveLength(2));
      expect({ steers: vendor.steers, stops: vendor.stops }).toEqual({ steers: [], stops: 1 });
      expect(vendor.prompts[1]).toMatchObject({ text: expect.stringContaining('Do this instead'), conversation: vendor.prompts[0]!.conversation });
      await vendor.say('The replacement answer');
      if (surface === 'background Run') await waitFor(() => expect(conversation.working).toBe(true));
      await vendor.finishTurn();
      await waitFor(() => expect(conversation.shown()).toContain('The replacement answer'));
      if (surface === 'background Run') {
        await waitFor(() => expect(conversation.working).toBe(false));
        expect(await conversation.outcome()).toEqual(COMPLETED);
      }
    });

    scenario('shows the answer to a message sent while the Agent worked', async ({ vendor }, conversation) => {
      const sent = conversation.sendWhileBusy('Also this', 'wait for turn');
      void sent.catch(() => undefined);
      await vendor.finishTurn();
      await waitFor(() => expect(vendor.prompts).toHaveLength(2));
      await vendor.say('The second answer');
      await vendor.finishTurn();
      await waitFor(() => expect(conversation.shown()).toContain('The second answer'));
    });

    scenario('takes "Steer now" into the turn or refuses it with a reason', async (engine, conversation) => {
      if (await canSteer(engine)) return await joinsTurn(engine, conversation, 'steer now');
      const { vendor } = engine;
      await vendor.say('Working');
      await waitFor(() => expect(conversation.working).toBe(true));
      await expect(conversation.sendWhileBusy('Also this', 'steer now')).rejects.toThrow(/steer/i);
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
      expect({ turns: vendor.prompts.length, steers: vendor.steers, stops: vendor.stops }).toEqual({ turns: 1, steers: [], stops: 0 });
    });

    scenario('stops the turn and takes the next message in the same vendor conversation', async ({ vendor }, conversation) => {
      await conversation.stop();
      expect(await conversation.outcome()).toEqual({ ...COMPLETED, status: 'cancelled' });
      await waitFor(() => expect(vendor.stops).toBe(1));
      await conversation.send('Second message');
      await waitFor(() => expect(vendor.prompts).toHaveLength(2));
      await vendor.say('The answer after the stop');
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
      await waitFor(() => expect(conversation.shown()).toContain('The answer after the stop'));
      expect(vendor.prompts[1]!.conversation).toBe(vendor.prompts[0]!.conversation);
    });

    scenario('withdraws an open question when the person stops the turn', async ({ vendor }, conversation) => {
      void vendor.askForTool(TOOL).catch(() => undefined);
      await waitFor(() => expect(conversation.openAsks).toBe(1));
      await conversation.stop();
      expect(await conversation.outcome()).toEqual({ ...COMPLETED, status: 'cancelled' });
      await waitFor(() => expect(conversation.openAsks).toBe(0));
    });

    scenario('says that the usage limit ended the turn and goes on with the next message', async ({ vendor }, conversation) => {
      await vendor.hitUsageLimit();
      expect(await conversation.outcome()).toEqual({ status: 'failed', reason: expect.stringMatching(/limit/i) });
      await conversation.send('Go on');
      await waitFor(() => expect(vendor.prompts).toHaveLength(2));
      await vendor.finishTurn();
      expect(await conversation.outcome()).toEqual(COMPLETED);
    });

    for (const [name, { personReads, frames }] of Object.entries(recording?.cases ?? {})) {
      scenario(`says so and goes on when ${name} (recorded with ${agent} ${recording!.cli})`, async ({ vendor }, conversation) => {
        await vendor.replay!(frames);
        expect(await conversation.outcome()).toEqual({ status: 'failed', reason: expect.stringMatching(new RegExp(personReads, 'i')) });
        await conversation.send('Go on');
        await waitFor(() => expect(vendor.prompts).toHaveLength(2));
        await vendor.finishTurn();
        expect(await conversation.outcome()).toEqual(COMPLETED);
      });
    }

    for (const { name, cli, input, steps } of conversations.filter(record => record.agent === agent)) {
      scenario(`${name} (conversation recorded with ${agent} ${cli})`, async ({ vendor }, conversation) => {
        try {
          const missing: string[] = [];
          for (const step of steps) {
            await vendor.replay!(step.frames, step.onStop);
            if (step.onStop) {
              await waitFor(() => expect(conversation.working).toBe(true));
              const beforeStop = vendor.stops;
              await conversation.stop();
              await waitFor(() => expect(vendor.stops).toBe(beforeStop + 1));
            }
            if (step.status) expect(await conversation.outcome()).toEqual({ ...COMPLETED, status: step.status });
            if (step.shown) {
              const { shown } = step;
              // What a person reads: the conversation, and the question that waits for them.
              await waitFor(() => expect(conversation.shown() + JSON.stringify(conversation.pendingAsks)).toContain(shown)).catch(() => { missing.push(shown); });
            }
            if (step.approve || step.questionAnswers) {
              await waitFor(() => expect(conversation.openAsks).toBe(1));
              if (step.questionAnswers) await conversation.answerQuestions!(step.questionAnswers);
              else await conversation.answer('approved');
              expect(conversation.asked).toBe(1);
            }
            if (step.send) {
              const prior = vendor.prompts.length;
              await conversation.send(step.send);
              await waitFor(() => expect(vendor.prompts).toHaveLength(prior + 1));
            }
          }
          expect(missing, 'recorded output missing from the conversation').toEqual([]);
        } finally {
          vendor.reportUnreadEvents?.();
        }
      }, undefined, input);
    }

    scenario('tells the sender of a waiting message why the turn before it failed', async (engine, conversation) => {
      const sent = conversation.sendWhileBusy('Also this', 'add to turn');
      void sent.catch(() => undefined);
      await engine.vendor.hitUsageLimit();
      await expect(sent).rejects.toThrow(/limit/i);
    }, async engine => (start === openSession && 'a Session keeps the message in its queue') || (await canSteer(engine) && 'the message joins the running turn'));

    for (const reason of ['Your plan does not include this model.', 'Requests for this workspace are under review.']) {
      check(`says why the vendor refused to start (${reason})`, async engine => {
        const secret = 'fake-vendor-secret-token';
        engine.vendor.refuseStart(`${reason} Bearer ${secret}`);
        const conversation = await start(engine, 'First message').catch((error: unknown) => error as Error);
        if (conversation instanceof Error) {
          expect(conversation.message).toContain(reason);
          expect(conversation.message).not.toContain(secret);
        } else {
          try {
            expect(await conversation.outcome()).toEqual({ status: 'failed', reason: expect.stringContaining(reason) });
            expect(conversation.shown()).not.toContain(secret);
          } finally { await conversation.dispose(); }
        }
      });
    }

    check('keeps the reason of a failed turn when closing the engine fails too', async engine => {
      let failedCloses = 0;
      const conversation = await start(withFailingClose(engine, () => { failedCloses++; }), 'First message');
      await waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
      await engine.vendor.hitUsageLimit();
      expect(await conversation.outcome()).toEqual({ status: 'failed', reason: expect.stringMatching(/limit/i) });
      await conversation.dispose().catch(() => undefined);
      await waitFor(() => expect(failedCloses, 'the close that had to fail').toBeGreaterThan(0));
    });

    scenario('never sends a message twice when its answer is lost', async ({ vendor }, conversation) => {
      await vendor.finishTurn();
      await conversation.outcome();
      vendor.loseNextAnswer();
      const sendFailure = await conversation.send('Do this once').then(() => null, (error: unknown) => error);
      if (sendFailure) {
        expect(sendFailure).toMatchObject({ message: expect.stringMatching(/^(execution_run_send_outcome_unknown|pi_input_outcome_unknown):/) });
      } else {
        expect((await conversation.outcome()).status).not.toBe('completed');
      }
      const reopened = await conversation.reopen('And now this');
      try {
        await waitFor(() => expect(vendor.prompts.at(-1)!.text).toContain('And now this'));
        await vendor.finishTurn();
        expect(await reopened.outcome()).toEqual(COMPLETED);
        expect(vendor.prompts.filter(prompt => prompt.text.includes('Do this once'))).toHaveLength(1);
      } finally {
        await reopened.dispose();
      }
    });

    scenario('continues its own vendor conversation, model and effort from what was stored', async ({ vendor, model, effort }, conversation) => {
      await vendor.finishTurn();
      await conversation.outcome();
      const reopened = await conversation.reopen('Second message');
      try {
        await waitFor(() => expect(vendor.prompts).toHaveLength(2));
        await vendor.finishTurn();
        expect(await reopened.outcome()).toEqual(COMPLETED);
        expect(vendor.prompts[1]).toMatchObject({ model, effort, resumed: vendor.prompts[0]!.conversation });
      } finally {
        await reopened.dispose();
      }
    });
  });
});
