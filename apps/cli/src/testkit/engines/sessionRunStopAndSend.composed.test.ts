import { withSessionInputRequestV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { expect, it, vi } from 'vitest';

import { withAdmittedSessionRun } from '@/agent/runtime/bridges/executionRun/testkit/admittedSessionRun.composed';
import { withCodexEngine } from './codex';
import recording from './recordings/codex.json';

it.each(['accepted', 'refused'] as const)(
    'sends a replacement to a Session-owned kept Run only when Stop is %s',
    { timeout: 90_000 },
    async stop => {
        await withCodexEngine(async engine => {
            const { vendor } = engine;
            await withAdmittedSessionRun({
                parentRuntime: true,
                directOwner: true,
                resume: true,
                verifiedRunPendingSender: 'authenticatedAccount',
                async run({ bridge, credentials, nativeOpen, requesterWorkAttributionV1, serverHttpBaseUrl, session, start }) {
                    if (!bridge) throw new Error('Expected the Session Run host');
                    const refuseStop = vi.fn(async () => ({
                        status: 'unavailable' as const,
                        diagnostic: { code: 'cancel_refused', severity: 'error' as const },
                    }));
                    nativeOpen.mockImplementation(async (request, context) => {
                        const runtime = await engine.runtime.sessions!.open({
                            ...request, cwd: engine.cwd,
                            launchEnvironment: { ...request.launchEnvironment, values: { ...engine.env } },
                        }, { ...context, services: { ...context.services, ...engine.services } });
                        return stop === 'refused' ? { ...runtime, cancel: refuseStop } : runtime;
                    });
                    const unsubscribe = session.subscribeExecutionRunPendingTarget(id => bridge.reconcilePendingExecutionRunTarget(id));
                    const { runId } = await start({ instructions: '', runClass: 'long_lived', retentionPolicy: 'resumable' });
                    const pendingUrl = `${serverHttpBaseUrl}/v2/sessions/${session.sessionId}/execution-runs/${runId}/pending`;
                    const headers = { authorization: `Bearer ${credentials.token}`, 'content-type': 'application/json' };
                    const send = async (text: string, action: 'enqueue' | 'send_now') => {
                        const response = await fetch(pendingUrl, { method: 'POST', headers, body: JSON.stringify({
                            v: 1, localId: text, targetMachineId: requesterWorkAttributionV1.machineId,
                            requestedAction: { v: 1, kind: action },
                            content: { t: 'plain', v: { role: 'user', content: { type: 'text', text },
                                meta: withSessionInputRequestV1({}, { v: 1, producer: 'happierApp', caller: { kind: 'host' }, permission: {} }) } },
                        }) });
                        expect(response.status, await response.text()).toBe(200);
                    };
                    const original = 'Check the build';
                    const replacement = 'Check only the changelog';
                    try {
                        await send(original, 'enqueue');
                        await vi.waitFor(() => expect(bridge.getPublic(runId)?.inputTurns?.current?.inputIds).toContain(original));
                        if (stop === 'accepted') {
                            await vendor.replay(recording.cases['the usage limit is reached'].frames, true);
                        }
                        await send(replacement, 'send_now');
                        if (stop === 'refused') {
                            await vi.waitFor(async () => expect((await (await fetch(pendingUrl, { headers })).json()).pending).toMatchObject([
                                { localId: replacement, deliveryStatus: { status: 'blocked', reason: 'provider_rejected_before_acceptance' } },
                            ]));
                            expect(refuseStop).toHaveBeenCalledOnce();
                            expect(vendor.prompts.map(prompt => prompt.text)).toEqual([expect.stringContaining(original)]);
                            expect(bridge.getPublic(runId)?.inputTurns?.current?.inputIds).toContain(original);
                        } else {
                            await vi.waitFor(async () => expect(
                                await session.readDurableProviderInputAcceptanceV1(replacement, runId),
                            ).toBe('accepted'));
                            expect(vendor.stops).toBe(1);
                            expect(vendor.prompts.map(prompt => prompt.text)).toEqual([
                                expect.stringContaining(original), expect.stringContaining(replacement),
                            ]);
                            expect(vendor.prompts[1]?.conversation).toBe(vendor.prompts[0]?.conversation);
                            expect(bridge.getPublic(runId)?.inputTurns?.last).toMatchObject({
                                state: 'failed', error: { code: 'usage_limit' },
                            });
                        }
                        await vendor.finishTurn();
                    } finally {
                        unsubscribe();
                        await bridge.stop(runId);
                    }
                },
            });
        });
    },
);
