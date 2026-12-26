import type { SessionTurnMutationV1 } from '@happier-dev/protocol';
import { readSessionInputPromptTitleTextV1 } from '@happier-dev/protocol/sessions/messages/sessionInputPromptFramesV1';
import { expect, it, vi } from 'vitest';

import { withCodexEngine } from './codex';
import { openSession } from './host';
import recording from './recordings/codex.json';

const first = 'Please summarize the failures.';
const second = 'Now suggest a fix.';
const nativeReport = 'self-started-report';

it.each(['completed', 'failed', 'stopped'] as const)(
    'holds the person’s messages while the Agent reports on its own (%s)',
    async ending => {
        await withCodexEngine(async engine => {
            const enteredAdmission = Promise.withResolvers<void>();
            const releaseAdmission = Promise.withResolvers<void>();
            const admissions: string[] = [];
            const session = await openSession(engine, 'Run the tests and report back.', undefined, async witness => {
                admissions.push(witness.inputId);
                if (witness.inputId === 'input-2') {
                    enteredAdmission.resolve();
                    await releaseAdmission.promise;
                }
                return { status: 'admitted' };
            });
            const prompts = () => engine.vendor.prompts.map(({ text }) => readSessionInputPromptTitleTextV1(text));
            const turns = () => (JSON.parse(session.shown()) as SessionTurnMutationV1[])
                .flatMap(row => {
                    if (row?.action === 'begin' || row?.action === 'complete' || row?.action === 'fail'
                        || row?.action === 'cancel') return [{ action: row.action, turnId: row.turnId }];
                    return [];
                });
            try {
                await vi.waitFor(() => expect(prompts()).toHaveLength(1));
                await engine.vendor.say('The tests are running.');
                await engine.vendor.finishTurn();
                expect(await session.outcome()).toMatchObject({ status: 'completed' });

                await session.send(first);
                await enteredAdmission.promise;
                await engine.vendor.replay!([{
                    method: 'turn/started',
                    params: { threadId: '$conversation', turn: { id: nativeReport } },
                }]);
                await vi.waitFor(() => expect(turns().at(-1)?.action).toBe('begin'));
                const reportStart = turns().at(-1)!;
                releaseAdmission.resolve();
                await new Promise<void>(resolve => setImmediate(resolve));
                expect(turns().filter(row => row.turnId === reportStart.turnId).map(row => row.action)).toEqual(['begin']);
                expect(prompts()).toHaveLength(1);

                if (ending === 'stopped') {
                    await session.stop();
                    await vi.waitFor(() => expect(turns().at(-1)?.action).toBe('cancel'));
                    expect(engine.vendor.stops).toBe(1);
                } else {
                    if (ending === 'completed') await session.send(second);
                    const failed = recording.cases['the usage limit is reached'].frames
                        .find(frame => frame.method === 'turn/completed')?.params.turn;
                    if (!failed) throw new Error('Missing recorded Codex turn failure');
                    await engine.vendor.replay!([{
                        method: 'turn/completed',
                        params: { threadId: '$conversation', turn: ending === 'failed'
                            ? { ...failed, id: nativeReport, rootTurnId: nativeReport }
                            : { id: nativeReport, status: 'completed' } },
                    }]);
                }

                const expectedEnd = { completed: 'complete', failed: 'fail', stopped: 'cancel' }[ending];
                await vi.waitFor(() => expect(turns().filter(row => row.turnId === reportStart.turnId)
                    .map(row => row.action)).toEqual(['begin', expectedEnd]));
                if (ending === 'stopped') await session.send(second);
                const expected = ending === 'completed' ? [first, second] : ending === 'failed' ? [first] : [second];
                for (const [index, text] of expected.entries()) {
                    await vi.waitFor(() => expect(prompts()[index + 1]).toBe(text));
                    await engine.vendor.say(`Answer: ${text}`);
                    await engine.vendor.finishTurn();
                }
                expect(await session.outcome()).toMatchObject({ status: 'completed' });
                expect(prompts().slice(1)).toEqual(expected);
                expect(admissions).toEqual(ending === 'failed' ? ['input-1', 'input-2'] : ['input-1', 'input-2', 'input-3']);
            } finally {
                releaseAdmission.resolve();
                await session.dispose();
            }
        });
    },
);
