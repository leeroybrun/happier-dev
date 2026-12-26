import type { GenerateBackgroundTaskText } from '@/providers/broker/backgroundTaskRequest';
import type { DirectVoiceTurn } from '@/agent/voice/agent/directVoiceTurn';
import type { ExecutionRunHostRuntime, ExecutionRunHostRuntimeMessageHandler } from '../executionRunHostRuntime';

/** A finite Provider response feeds the incumbent bounded Run result profile. */
export function createBackgroundTaskRuntime(
    runId: string,
    generate: GenerateBackgroundTaskText,
    streamDirectVoiceTurn?: DirectVoiceTurn,
): ExecutionRunHostRuntime {
    const lifetime = new AbortController();
    const listeners = new Set<ExecutionRunHostRuntimeMessageHandler>();
    let activeInput: AbortController | undefined;
    return {
        ...(streamDirectVoiceTurn ? {
            streamDirectVoiceTurn: Object.assign(
                (input: Parameters<DirectVoiceTurn>[0]) => streamDirectVoiceTurn({
                    ...input, signal: AbortSignal.any([lifetime.signal, input.signal]),
                }),
                { imageDestination: streamDirectVoiceTurn.imageDestination },
            ),
            canContinueAfterCancellation: async () => !lifetime.signal.aborted,
        } : {}),
        readResumeSupport: async () => false,
        provisionRuntime: async () => ({ runtimeId: runId }),
        getRuntimeLifetimeSignal: () => lifetime.signal,
        async deliverInput(_runtimeId, input) {
            activeInput = streamDirectVoiceTurn ? new AbortController() : lifetime;
            const signal = AbortSignal.any([lifetime.signal, activeInput.signal]);
            try {
                const text = await generate(input.text, signal);
                signal.throwIfAborted();
                for (const listener of listeners) listener({ type: 'model-output', fullText: text });
                return { status: 'admitted' };
            } finally {
                activeInput = undefined;
            }
        },
        subscribeMessages(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        async cancel() {
            if (streamDirectVoiceTurn) activeInput?.abort();
            else lifetime.abort();
        },
        async dispose() { lifetime.abort(); },
    };
}
