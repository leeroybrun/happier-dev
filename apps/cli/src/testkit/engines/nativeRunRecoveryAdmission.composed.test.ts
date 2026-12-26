import type { PluginServices } from '@happier-dev/plugin-sdk';
import { expect, it, vi } from 'vitest';

import { createLazyExecutionRunHostRuntime } from '@/agent/runtime/bridges/executionRun/hostRuntime/lazy';
import { withExecutionRunHostRuntimeCleanup } from '@/agent/runtime/bridges/executionRun/hostRuntime/cleanup';
import { createNativeAgentSessionInteractionHostRuntime } from '@/agent/runtime/bridges/executionRun/nativeAgentExecutionRun';
import { createVoiceSessionContextLease } from '@/agent/runtime/bridges/executionRun/testkit/nativeSessionContext';
import { VoiceAgentManager } from '@/agent/voice/agent/VoiceAgentManager';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';

import { withCodexEngine } from './codex';
import { withOpenCodeEngine } from './opencode';

it.each([
    { agentId: 'codex', withEngine: withCodexEngine },
    { agentId: 'opencode', withEngine: withOpenCodeEngine },
] as const)('settles another Voice request while $agentId recovers from a usage limit', async ({ agentId, withEngine }) => {
    await withEngine(async engine => {
        const { vendor } = engine;
        const runId = `voice-quota-${agentId}`;
        const pluginId = `happier.agent.${agentId}`;
        const quotaReset = Promise.withResolvers<void>();
        const host = createNativeAgentSessionInteractionHostRuntime({
            runtime: engine.runtime,
            services: Promise.resolve({ ...createUnavailablePluginServices(), ...engine.services } as PluginServices),
            lease: { pluginId, pluginVersion: '0.0.0', agentId, localAgentId: agentId, occurrenceId: runId, isCurrent: () => true },
            options: {
                cwd: engine.cwd, runId, scope: 'session_owned', backendId: agentId, permissionMode: 'default',
                modelId: engine.model, isolation: { env: { ...engine.env } },
                async prepareRuntimeFailureRecovery({ onRecoveryWaiting }) {
                    const now = Date.now();
                    onRecoveryWaiting?.({
                        v: 1, status: 'waiting', resumePromptMode: 'standard', issueFingerprint: runId,
                        armedAtMs: now, resetAtMs: now, nextCheckAtMs: now,
                        attemptCount: 0, maxAttempts: 1, lastProbeError: null, selectedAuth: { kind: 'native' },
                    });
                    await quotaReset.promise;
                    return { status: 'continue', input: 'Continue the original question', prepareResume: async () => undefined };
                },
            },
            sessionCapabilities: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: true },
            createSessionContext: ({ services, signal }) => createVoiceSessionContextLease({ services, signal, async dispose() {} }),
        });
        const voice = new VoiceAgentManager({ createRuntime: () => withExecutionRunHostRuntimeCleanup(
            createLazyExecutionRunHostRuntime({ resolveRuntime: async () => host }), async () => {},
        ) });
        try {
            const { voiceAgentId } = await voice.start({ backendTarget: { kind: 'builtInAgent', agentId },
                chatModelId: engine.model, commitModelId: engine.model, permissionIntent: 'default',
                idleTtlSeconds: 60, initialContext: '' });
            const startTurn = (userText: string) => voice.startTurnStream({ voiceAgentId, userText });
            const readTurn = (streamId: string) => voice.readTurnStream({ voiceAgentId, streamId, cursor: 0, waitForEvents: false });
            const first = await startTurn('First question');
            await vi.waitFor(() => expect(vendor.prompts).toHaveLength(1));
            await vi.waitFor(() => expect(voice.readCurrentRuntimeAuthority(voiceAgentId)?.runtimeState).toBe('active_turn'));
            await vendor.hitUsageLimit();
            await vi.waitFor(async () => expect(await readTurn(first.streamId)).toMatchObject({
                done: true, events: expect.arrayContaining([expect.objectContaining({ t: 'error', errorCode: 'usage_limit' })]),
            }));
            quotaReset.resolve();
            await vi.waitFor(() => expect(vendor.prompts[1]).toMatchObject({
                text: 'Continue the original question', conversation: vendor.prompts[0]!.conversation,
            }));
            const overlapping = await startTurn('Are you working now?');
            await vi.waitFor(async () => expect(await readTurn(overlapping.streamId)).toMatchObject({
                done: true, events: expect.arrayContaining([expect.objectContaining({
                    t: 'error', errorCode: 'agent_runtime_turn_already_active',
                })]),
            }));
            expect(vendor.prompts).toHaveLength(2);
        } finally {
            quotaReset.resolve();
            await voice.dispose();
        }
    });
});
