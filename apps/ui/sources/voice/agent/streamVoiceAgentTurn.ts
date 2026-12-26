import { encodeBase64 } from '@/encryption/base64';
import { storage } from '@/sync/domains/state/storage';
import { daemonSpeechStreamDiagnostics } from '@/voice/runtime/daemonInference/daemonSpeechStreamDiagnostics';
import { isRpcMethodNotAvailableError, isRpcMethodNotFoundError, type RpcErrorCarrier } from '@/sync/runtime/rpcErrors';

import { createAbortRacer } from './voiceAgentAbort';
import { resolveVoiceTurnStreamReadConfig } from './resolveVoiceTurnStreamReadConfig';
import {
  attachVoiceAgentActionEffectId,
  type VoiceAgentHandle,
  type VoiceAgentSendTurnOptions,
  type VoiceAgentSpokenPicture,
  type VoiceAgentStartParams,
} from './types';
import { createVoiceTextTurnRejectedBeforeEffectError } from '@/voice/session/types';
import { readLocalConversationSettingsFromAccountSettings } from '@/voice/local/localVoiceSettings';
import { createLegacyVoiceOutputAdapter } from './legacyVoiceOutputAdapter';
import { sanitizeVoiceOutputEventForDisplay } from './sanitizeVoiceOutputEventForDisplay';
import {
    createVoiceAgentOutputTurnV1,
    ingestVoiceAgentOutputEventV1,
    type VoiceAgentOutputEffectV1,
} from '@happier-dev/protocol/voice/outputEvents';

export async function streamVoiceAgentTurn(params: Readonly<{
    sessionId: string;
    handle: Pick<VoiceAgentHandle, 'client' | 'voiceAgentId' | 'rpcSessionId'>;
    userText: string;
    displayUserText: string;
    resume?: boolean;
    picture?: VoiceAgentSpokenPicture;
    options?: VoiceAgentSendTurnOptions;
    onStreamStarted?: (streamId: string) => void | Promise<void>;
    onStreamFinished?: () => void | Promise<void>;
}>): Promise<Readonly<{ assistantText: string; actions: NonNullable<Awaited<ReturnType<VoiceAgentHandle['client']['sendTurn']>>['actions']> }>> {
    const abort = createAbortRacer(params.options?.signal);
    const voiceCfg = readLocalConversationSettingsFromAccountSettings(storage.getState().settings);
    const streamCfg = resolveVoiceTurnStreamReadConfig(voiceCfg);
    const speechSegmentTargetChars = voiceCfg.streaming.ttsChunkChars;

    let started: { streamId: string } | null = null;
    let terminalCancellationObserved = false;
    try {
        abort.throwIfAborted();
        const picture = params.picture;
        const images = picture && !picture.source.signal.aborted && picture.source.isCurrent?.() !== false
            ? picture.images.map(({ kind, mimeType, bytes }) => ({ kind, mimeType, base64: encodeBase64(bytes) }))
            : undefined;
        started = await params.handle.client.startTurnStream({
            sessionId: params.handle.rpcSessionId,
            voiceAgentId: params.handle.voiceAgentId,
            userText: params.userText,
            displayUserText: params.displayUserText,
            speechSegmentTargetChars,
            ...(images?.length ? { images } : {}),
            signal: params.options?.signal,
            ...(params.resume === true ? { resume: true } : {}),
            ...(params.options?.userTranscript ? { userTranscript: params.options.userTranscript } : {}),
        });
        if (daemonSpeechStreamDiagnostics.isLatencyObserved()) {
            daemonSpeechStreamDiagnostics.recordLatency({ phase: 'agent_stream_join', sessionId: params.sessionId, streamId: started.streamId });
        }
        await abort.race(Promise.resolve(params.options?.onUserTranscriptAccepted?.()));
        await abort.race(Promise.resolve(params.onStreamStarted?.(started.streamId)));
        abort.throwIfAborted();

        let cursor = 0;
        const outputAdapter = createLegacyVoiceOutputAdapter({ streamId: started.streamId, speechSegmentTargetChars });
        let mergedDeltaText = '';
        let doneAssistantText: string | null = null;
        let doneActions: NonNullable<Awaited<ReturnType<VoiceAgentHandle['client']['sendTurn']>>['actions']> = [];
        let outputTurn = createVoiceAgentOutputTurnV1(started.streamId);
        let preparedInstructionsPublished = false;

        while (true) {
            abort.throwIfAborted();
            const read = await abort.race(
                params.handle.client.readTurnStream({
                    sessionId: params.handle.rpcSessionId,
                    voiceAgentId: params.handle.voiceAgentId,
                    streamId: started.streamId,
                    cursor,
                    maxEvents: streamCfg.maxEvents,
                    waitForEvents: true,
                    signal: params.options?.signal,
                }),
            );

            abort.throwIfAborted();
            if (read.streamId !== started.streamId) throw new Error('invalid_rpc_response');
            if (!preparedInstructionsPublished && read.preparedInstructionsFor) {
                preparedInstructionsPublished = true;
                await abort.race(Promise.resolve(params.options?.onPreparedInstructionsFor?.(read.preparedInstructionsFor)));
            }

            const sourceCursorStart = cursor;
            cursor = read.nextCursor;

            for (const [eventIndex, event] of read.events.entries()) {
                const outputEvents = outputAdapter.ingest(sourceCursorStart + eventIndex, event);
                for (const rawOutputEvent of outputEvents) {
                    const ingested = ingestVoiceAgentOutputEventV1(outputTurn, rawOutputEvent);
                    outputTurn = ingested.state;
                    if (ingested.effects.length === 0) continue;
                    const outputEvent = sanitizeVoiceOutputEventForDisplay(rawOutputEvent);
                    const presentedEffects: readonly VoiceAgentOutputEffectV1[] = outputEvent.kind === 'display_status'
                        ? ingested.effects.map((effect) => effect.kind === 'display_status'
                            ? { ...effect, text: outputEvent.text }
                            : effect)
                        : ingested.effects;
                    await abort.race(Promise.resolve(params.options?.onOutputEvent?.({
                        event: outputEvent,
                        effects: presentedEffects,
                    })));
                    for (const effect of presentedEffects) {
                        if (effect.kind === 'speak') {
                            mergedDeltaText += effect.text;
                        } else if (effect.kind === 'execute_side_effect') {
                            doneActions.push(attachVoiceAgentActionEffectId(effect.action, effect.effectId));
                        } else if (effect.kind === 'persist_final') {
                            doneAssistantText = effect.text;
                        } else if (effect.kind === 'cancel_turn') {
                            terminalCancellationObserved = true;
                            throw Object.assign(new Error('stream_cancelled'), {
                                rpcErrorCode: 'cancelled' as const,
                            });
                        }
                    }
                }
                if (event.t !== 'error') continue;
                if (event.t === 'error') {
                    throw Object.assign(new Error(event.error || 'stream_failed'), {
                        rpcErrorCode: event.errorCode,
                        runtimeIssueV1: event.runtimeIssueV1,
                        usageLimitRecovery: event.usageLimitRecovery,
                        usageLimitResetAtMs: event.usageLimitResetAtMs,
                    });
                }
            }

            if (read.done) {
                return { assistantText: (doneAssistantText ?? mergedDeltaText).trim(), actions: doneActions };
            }

        }
    } catch (error) {
        if (!started) {
            const carrier: RpcErrorCarrier = error && typeof error === 'object'
                ? error as RpcErrorCarrier
                : { message: typeof error === 'string' ? error : undefined };
            if (isRpcMethodNotAvailableError(carrier) || isRpcMethodNotFoundError(carrier)) {
                throw createVoiceTextTurnRejectedBeforeEffectError(
                    error,
                    'provider_unavailable_before_acceptance',
                );
            }
        }
        if (started && !terminalCancellationObserved) {
            await abort.race(params.handle.client
                .cancelTurnStream({
                    sessionId: params.handle.rpcSessionId,
                    voiceAgentId: params.handle.voiceAgentId,
                    streamId: started.streamId,
                })
                .catch(() => {})).catch(() => {});
        }
        throw error;
    } finally {
        if (started) {
            await Promise.resolve(params.onStreamFinished?.()).catch(() => {});
        }
        abort.dispose();
    }
}
