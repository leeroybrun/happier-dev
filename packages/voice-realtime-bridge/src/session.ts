import { randomUUID } from 'node:crypto';
import { batchSpeechTextForSynthesis, createStreamingSpeechTextChunker, normalizeVoiceSpeechTextChunk, type VoiceSpeechTextState } from '@happier-dev/protocol/voice/speechText';
import type { HostedVoiceConversationStopCause, HostedVoicePurpose } from '@happier-dev/protocol/voice/hostedVoice';
import { VOICE_ACTION_EXECUTE_TOOL_NAME } from '@happier-dev/protocol/voice/actions';
import { COMPUTER_NORMALIZED_COORDINATE_SPACE_V1 } from '@happier-dev/protocol/computer/v1';
import WebSocket from 'ws';
import { conversationPcmBytesPerSecond, createIngressBudget, geminiAudioTokensPerSecond, geminiHighImageResolution, type VoiceBridgeLimits } from './limits.js';
import { LlmProviderRejection, record, string, TtsProviderRejection, type Llm, type LlmIncompleteReason, type Message, type Stt, type SttEvent, type Tool, type ToolCall, type TtsSession, type VoiceInputAudio, type VoiceInputImage, type VoiceInputPart } from './adapters.js';
import { accumulateLlmUsage, createProviderUsage, providerBudgetRefusal, usedProviderTokens, type LlmUsage, type VoiceProviderBudget, type VoiceProviderUsage } from './usage.js';

export type Providers = { stt: Stt; llm: Llm; tts: TtsSession | null };
type ToolMessage = Extract<Message, { role: 'tool' }>;
type MediaMessage = Extract<Message, { role: 'user' | 'tool' }>;
type Output = { id: string; message: Extract<Message, { role: 'assistant' }>; segments: { endMs: number; text: string }[] };
type Send = (type: string, fields?: object) => void;

// Stay below the OpenAI speech fallback's 4,096-character request limit.
const synthesisInputLimits = { maxInputCharacters: 4000 };

const BASE64_VALUE_TABLE = (() => {
  const table = new Int8Array(128).fill(-1);
  for (let i = 0; i < 26; i += 1) table[65 + i] = i;
  for (let i = 0; i < 26; i += 1) table[97 + i] = 26 + i;
  for (let i = 0; i < 10; i += 1) table[48 + i] = 52 + i;
  table[43] = 62; // +
  table[47] = 63; // /
  return table;
})();

function isCanonicalPaddedBase64(value: string): boolean {
  const length = value.length;
  if (length === 0 || (length & 3) !== 0) return false;
  const padding = value.charCodeAt(length - 1) === 61
    ? (value.charCodeAt(length - 2) === 61 ? 2 : 1)
    : 0;
  const dataEnd = length - padding;
  for (let i = 0; i < dataEnd; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 128 || BASE64_VALUE_TABLE[code]! < 0) return false;
  }
  if (padding === 2) {
    return (BASE64_VALUE_TABLE[value.charCodeAt(dataEnd - 1)]! & 0x0f) === 0;
  }
  if (padding === 1) {
    return (BASE64_VALUE_TABLE[value.charCodeAt(dataEnd - 1)]! & 0x03) === 0;
  }
  return true;
}
function readInputImage(part: Record<string, unknown>): VoiceInputImage {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(string(part.image_url));
  if (part.type !== 'input_image' || !match || !isCanonicalPaddedBase64(match[2]!)) throw new Error();
  return { type: 'image', mimeType: match[1]!, data: match[2]! };
}

function encodeToolArguments(call: ToolCall, nativeGemini: boolean): string {
  const { name, arguments: args } = call.function;
  if (!nativeGemini || name !== VOICE_ACTION_EXECUTE_TOOL_NAME) return args;
  try {
    const request = record(JSON.parse(args));
    if (request.actionId === 'computer.input') {
      return JSON.stringify({ ...request, input: { ...record(request.input), coordinateSpace: COMPUTER_NORMALIZED_COORDINATE_SPACE_V1 } });
    }
  } catch {
    // Let the client report malformed tool arguments through its normal path.
  }
  return args;
}

function pcmByteLength(pcm: string): number {
  return pcm.length / 4 * 3 - (pcm.endsWith('==') ? 2 : pcm.endsWith('=') ? 1 : 0);
}

function readInputAudio(part: Record<string, unknown>): VoiceInputAudio {
  const pcm = string(part.audio);
  if (!isCanonicalPaddedBase64(pcm) || pcmByteLength(pcm) % 2 !== 0) throw new Error();
  return { type: 'audio', pcm };
}

// {"messages":,"tools":} is 22 ASCII bytes; used for exact byte-length context budgeting.
const CONTEXT_ENVELOPE_OVERHEAD_BYTES = 22;

const hasContext = (item: Message) => item.role === 'tool' || Boolean(item.content ||
  (item.role === 'assistant' && item.tool_calls) || (item.role === 'user' && item.parts?.length));
const toBufferView = (bytes: Uint8Array): Buffer =>
  Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Whether an `output_modalities` value asks for text only; undefined when the event leaves it out. */
function readTextOutput(value: unknown): boolean | undefined {
  return Array.isArray(value) ? value.length === 1 && value[0] === 'text' : undefined;
}

export function openVoiceSession(socket: WebSocket, sessionId: string, purpose: HostedVoicePurpose, providers: Providers, limits: VoiceBridgeLimits, send: Send,
  stop: (code: HostedVoiceConversationStopCause, diagnostic?: { status: number }) => void,
  usage: VoiceProviderUsage = createProviderUsage(), budget: VoiceProviderBudget = {},
  gemini?: { imageInput: boolean; audioInput: boolean }) {
  const dictation = purpose === 'dictation';
  const history: Message[] = [];
  const outputs = new Map<string, Output>();
  const messageBytesCache = new WeakMap<Message, number>();
  const session = { id: sessionId, type: 'realtime', instructions: '', tools: [] as Tool[] };
  let serializedToolsBytes = 2; // "[]"
  let serializedSystemMessageBytes = 0;
  let cachedInstructions = '';
  const messageJsonBytes = (item: Message): number => {
    const cached = messageBytesCache.get(item);
    if (cached !== undefined) return cached;
    const text = item.role === 'user' && item.parts ? { role: item.role, content: item.content } :
      item.role === 'tool' && item.image ? { ...item, image: undefined } : item;
    const size = Buffer.byteLength(JSON.stringify(text));
    messageBytesCache.set(item, size);
    return size;
  };
  const systemMessageJsonBytes = (): number => {
    if (!session.instructions) return 0;
    if (cachedInstructions !== session.instructions) {
      cachedInstructions = session.instructions;
      serializedSystemMessageBytes = Buffer.byteLength(JSON.stringify({ role: 'system', content: session.instructions }));
    }
    return serializedSystemMessageBytes;
  };
  let autoResponse = true;
  let detectTurns = !dictation;
  let sttDetectsTurns = detectTurns;
  let interruptResponse = true;
  let active: { id: string; abort: AbortController; awaitingUsage: boolean; reserveInterruptedUsage: () => boolean } | undefined;
  let playingResponseId: string | undefined;
  let stt: ReturnType<Stt> | undefined;
  let input: { id: string; speaking: boolean; committed: boolean; requested: boolean; partial: string } | undefined;
  let pendingTools: {
    responseId: string; calls: ToolCall[]; results: Map<string, ToolMessage>; requested: boolean; historyIndex: number; mediaRetired: boolean;
  } | undefined;
  let closed = false;
  let responseReady = false;
  let responseRequested = false;
  let sessionTextOutput = false;
  let textOutputRequested = false;
  /** Words the client puts in Voice's mouth. The next reply says exactly these and asks no model. */
  let exactSpeech: Readonly<{ id: string; text: string }> | undefined;
  const requireUsage = budget.maxTokens !== undefined || budget.maxDollars !== undefined;
  let uncommittedAudioBytes = 0;
  let pendingContextBytes = 0;
  const turnMedia = new Map<MediaMessage, { bytes: number; imageTokens: number; audioTokens: number; queued: boolean }>();
  const admitMessage = createIngressBudget(limits.maxMessagesPerSecond);
  const admitAudio = createIngressBudget(limits.maxAudioBytesPerSecond);

  function admitContextMessage(message: Message): boolean {
    const attached = message.role === 'user' ? message.parts : message.role === 'tool' ? message.image : undefined;
    const mediaBytes = attached === undefined ? 0 : Buffer.byteLength(JSON.stringify(attached)) + (
      message.role === 'user' ? ',"parts":'.length : ',"image":'.length
    );
    pendingContextBytes += messageJsonBytes(message) + 1 + mediaBytes;
    if (pendingContextBytes > limits.maxContextBytes) {
      stop('voice_context_limit');
      return false;
    }
    if (attached && (message.role === 'user' || message.role === 'tool')) {
      let imageTokens = 0;
      let audioTokens = 0;
      for (const part of Array.isArray(attached) ? attached : [attached]) {
        if (part.type === 'image') imageTokens += geminiHighImageResolution.tokens;
        if (part.type === 'audio') {
          audioTokens += Math.ceil(pcmByteLength(part.pcm) * geminiAudioTokensPerSecond / conversationPcmBytesPerSecond);
        }
      }
      turnMedia.set(message, { bytes: mediaBytes, imageTokens, audioTokens, queued: true });
    }
    return true;
  }

  function releaseTurnMedia() {
    for (const [message, media] of turnMedia) {
      if (media.queued) pendingContextBytes -= media.bytes;
      if (message.role === 'tool') delete message.image;
      else delete message.parts;
    }
    turnMedia.clear();
  }

  function cancel(responseId?: string, includeQueued = false) {
    if (!responseId || responseId === active?.id) exactSpeech = undefined;
    const id = active?.id ?? playingResponseId;
    const turnId = active?.id ?? pendingTools?.responseId;
    if (responseId ? responseId === turnId : turnId !== undefined || includeQueued) {
      if (pendingTools) pendingTools.mediaRetired = true;
      releaseTurnMedia();
    }
    if (!id || (responseId && responseId !== id)) return;
    active?.reserveInterruptedUsage();
    const abort = active?.abort;
    active = undefined;
    playingResponseId = undefined;
    abort?.abort();
    send('output_audio_buffer.cleared', { response_id: id });
    if (abort) send('response.done', { response: { id, status: 'cancelled', output: [] } });
  }

  async function respond() {
    const { tts } = providers;
    if (!tts || closed) return;
    const refusal = providerBudgetRefusal(usage, budget);
    if (refusal) return stop(refusal);
    // Exact words need no result, so a running tool doesn't hold them back.
    if (pendingTools && !(exactSpeech && pendingTools.results.size !== pendingTools.calls.length)) {
      pendingTools.requested = true;
      if (pendingTools.results.size !== pendingTools.calls.length) return;
      if (active) return;
      const { calls, results, historyIndex } = pendingTools;
      history.splice(historyIndex, 0, ...calls.map(call => results.get(call.id)!));
      pendingTools = undefined;
      responseReady = true;
    }
    if (!responseReady && !exactSpeech) return;
    responseRequested = true;
    if (active) return;

    const remainingTokens = budget.maxTokens === undefined ? Infinity : budget.maxTokens - usedProviderTokens(usage);
    const toolTokens = session.tools.length === 0 ? 0 : Math.ceil(serializedToolsBytes / 4);
    const systemBytes = systemMessageJsonBytes();
    const hasSystem = session.instructions.length > 0;
    const itemHasContext: boolean[] = new Array(history.length);
    const itemBytes: number[] = new Array(history.length);
    let contextCount = 0;
    let contextBytesSum = 0;
    let mediaBytes = 0;
    let imageTokens = 0;
    let audioTokens = 0;
    let firstMediaIndex = Infinity;
    for (let i = 0; i < history.length; i++) {
      const item = history[i]!;
      if (item.role === 'user' || item.role === 'tool') {
        const media = turnMedia.get(item);
        if (media) {
          mediaBytes += media.bytes;
          imageTokens += media.imageTokens;
          audioTokens += media.audioTokens;
          firstMediaIndex = Math.min(firstMediaIndex, i);
        }
      }
      const included = hasContext(item);
      itemHasContext[i] = included;
      if (included) {
        const size = messageJsonBytes(item);
        itemBytes[i] = size;
        contextCount += 1;
        contextBytesSum += size;
      } else {
        itemBytes[i] = 0;
      }
    }
    let startIndex = 0;
    let inputTokens = 0;
    for (;;) {
      const totalCount = contextCount + (hasSystem ? 1 : 0);
      const totalSum = contextBytesSum + systemBytes;
      const messagesBytes = totalCount === 0 ? 2 : 2 + totalSum + (totalCount - 1);
      inputTokens = (totalCount === 0 ? 0 : Math.ceil(messagesBytes / 4)) + toolTokens + imageTokens + audioTokens;
      const fitsContext = CONTEXT_ENVELOPE_OVERHEAD_BYTES + messagesBytes + mediaBytes + serializedToolsBytes <= limits.maxContextBytes;
      if (exactSpeech || fitsContext && inputTokens < remainingTokens) break;
      let nextTurn = -1;
      for (let i = startIndex + 1; i < history.length; i++) {
        if (history[i]!.role === 'user') {
          nextTurn = i;
          break;
        }
      }
      if (nextTurn < 0 || nextTurn > firstMediaIndex) return stop(fitsContext ? 'voice_provider_token_limit' : 'voice_context_limit');
      for (let i = startIndex; i < nextTurn; i++) {
        if (itemHasContext[i]) {
          contextCount -= 1;
          contextBytesSum -= itemBytes[i]!;
        }
      }
      startIndex = nextTurn;
    }
    if (startIndex > 0) {
      const dropped = new Set(history.splice(0, startIndex));
      for (const [itemId, output] of outputs) if (dropped.has(output.message)) outputs.delete(itemId);
    }
    const hasMedia = imageTokens > 0 || audioTokens > 0;
    if (hasMedia) {
      const refusal = providerBudgetRefusal({ ...usage, inputTokens: usage.inputTokens + inputTokens }, budget);
      if (refusal) return stop(refusal);
    }
    const messages: Message[] = history.filter(hasContext);
    if (hasSystem) messages.unshift({ role: 'system', content: session.instructions });
    responseReady = false;
    responseRequested = false;
    pendingContextBytes = 0;
    for (const media of turnMedia.values()) media.queued = false;
    const exact = exactSpeech;
    exactSpeech = undefined;
    const textOnly = textOutputRequested && !exact;
    textOutputRequested = sessionTextOutput;

    const id = randomUUID();
    const item_id = exact?.id ?? randomUUID();
    const abort = new AbortController();
    const { signal } = abort;
    const outputTokens = Math.min(limits.maxLlmOutputTokens, remainingTokens - inputTokens);
    let turnUsage: LlmUsage = { input: 0, output: 0, cached: 0 };
    let streaming = !exact;
    const turn = {
      id, abort, awaitingUsage: !exact,
      reserveInterruptedUsage() {
        if (!streaming) return false;
        // Providers may omit the final usage frame when an active stream is aborted.
        // Account for the prompt and authorized output separately from reported usage.
        usage.interruptedInputTokens = (usage.interruptedInputTokens ?? 0) + Math.max(0, inputTokens - turnUsage.input);
        usage.interruptedOutputTokens = (usage.interruptedOutputTokens ?? 0) + Math.max(0, outputTokens - turnUsage.output);
        return true;
      },
    };
    active = turn;
    const fields = { response_id: id, item_id, output_index: 0, content_index: 0 };
    const chunker = createStreamingSpeechTextChunker({ firstClauseTargetChars: 1 });
    const message: Output['message'] = { role: 'assistant', content: '' };
    const segments: Output['segments'] = [];
    let calls: ToolCall[] = [];
    let providerParts: Output['message']['providerParts'];
    let incomplete: LlmIncompleteReason | 'max_speech_characters' | undefined;
    let bytes = 0;
    let ttsCharsRemaining = limits.maxTtsCharsPerTurn ?? Infinity;
    let audio: Promise<void> = Promise.resolve();
    let audioFailure: unknown;
    // LLM retrieval continues while each ready clause synthesizes. Only one clause owns the PCM stream.
    const queue = (text: string, continuedWord = false) => {
      audio = audio.then(async () => {
        if (signal.aborted || audioFailure) return;
        const refusal = providerBudgetRefusal(usage, budget, text.length);
        if (refusal) return stop(refusal);
        usage.ttsCharacters += text.length;
        const transcript = (segments.length && !continuedWord ? ' ' : '') + text;
        const startBytes = bytes;
        const segment = { endMs: startBytes / 48, text: transcript };
        send('response.output_audio_transcript.delta', { ...fields, delta: transcript });
        for await (const pcm of tts.synthesize(text, signal)) {
          if (signal.aborted) break;
          if (pcm.byteLength === 0) continue;
          if (bytes === startBytes) segments.push(segment);
          bytes += pcm.byteLength;
          segment.endMs = bytes / 48;
          playingResponseId = id;
          send('response.output_audio.delta', { ...fields, delta: toBufferView(pcm).toString('base64') });
        }
      }).catch(error => {
        if (signal.aborted) return;
        if (error instanceof TtsProviderRejection) return stop(error.code);
        // Fail this response, while letting the model finish reporting its usage.
        audioFailure = error;
      });
    };
    const queueSpeech = (text: string) => {
      if (text.length <= synthesisInputLimits.maxInputCharacters) {
        queue(text);
        return;
      }
      let end = 0;
      for (const batch of batchSpeechTextForSynthesis(text, synthesisInputLimits)) {
        const start = text.indexOf(batch, end);
        queue(batch, end > 0 && start === end);
        end = start + batch.length;
      }
    };

    if (!textOnly) outputs.set(item_id, { id, message, segments });
    const output = { type: 'message', id: item_id, role: 'assistant', content: [{ type: textOnly ? 'output_text' : 'output_audio' }] };
    // Words said while a tool runs stand before its call: the results follow the call, and the request must end with them.
    if (pendingTools) history.splice(pendingTools.historyIndex++ - 1, 0, message);
    else history.push(message);
    const toolResultsIndex = history.length;
    send('response.created', { response: { id, status: 'in_progress' } });
    send('response.output_item.added', { response_id: id, output_index: 0, item: output });
    try {
      if (exact) chunker.push(exact.text).forEach(queueSpeech);
      // The model sometimes ends a reply without a word or a tool call. The person would wait in silence, so ask it once more.
      let answered = false;
      let finish = 'unknown';
      for (let attempt = 1; !exact; attempt += 1) {
        for await (const event of providers.llm(messages, session.tools, signal, outputTokens)) {
          if (signal.aborted) break;
          if ('text' in event && event.text.trim() || 'calls' in event && event.calls.length) answered = true;
          if ('usage' in event) {
            const value = accumulateLlmUsage(usage, turnUsage, event.usage);
            if (!value) {
              usage.llmUsageIncomplete = true;
              if (requireUsage) {
                streaming = false;
                return stop('voice_provider_usage_unavailable');
              }
              continue;
            }
            turnUsage = value;
            turn.awaitingUsage = (imageTokens > 0 && !value.imageInputTokens) || (audioTokens > 0 && !value.audioInputTokens);
            const refusal = providerBudgetRefusal(usage, budget);
            if (refusal) return stop(refusal);
          }
          if ('text' in event && textOnly) {
            message.content += event.text;
            send('response.output_text.delta', { ...fields, delta: event.text });
          } else if ('text' in event) {
            const text = event.text.slice(0, ttsCharsRemaining);
            const truncated = text.length < event.text.length;
            if (truncated) incomplete = 'max_speech_characters';
            ttsCharsRemaining -= text.length;
            chunker.push(truncated ? text.replace(/[\uD800-\uDBFF]$/, '') : text).forEach(queueSpeech);
          }
          if ('calls' in event) {
            calls = event.calls;
            providerParts = event.providerParts;
          }
          if ('incomplete' in event) incomplete = event.incomplete;
          if ('finish' in event) finish = event.finish;
        }
        if (answered || attempt === 2 || incomplete || signal.aborted || turn.awaitingUsage || providerBudgetRefusal(usage, budget)
          || (budget.maxTokens !== undefined && usedProviderTokens(usage) + inputTokens + outputTokens > budget.maxTokens)) break;
        turnUsage = { input: 0, output: 0, cached: 0 };
        turn.awaitingUsage = true;
      }
      streaming = false;
      if (turn.awaitingUsage && !signal.aborted) {
        usage.llmUsageIncomplete = true;
        if (requireUsage) return stop('voice_provider_usage_unavailable');
      }
      if (signal.aborted || active !== turn) return;
      if (!exact && !answered && !incomplete) throw new Error('voice_upstream_failed', { cause: `empty reply, finish ${finish}` });
      if (incomplete) calls = [];
      if (calls.length) {
        const allowed = new Set(session.tools.map(tool => tool.function.name));
        if (calls.some(call => !allowed.has(call.function.name)) || new Set(calls.map(call => call.id)).size !== calls.length) {
          throw new Error('voice_upstream_invalid_tool_call');
        }
        // The model stream is settled. Abort any optional speech still in
        // flight and bind the complete tool group before publishing it.
        abort.abort();
        message.tool_calls = calls;
        if (providerParts) {
          let speechState: VoiceSpeechTextState | null = null;
          message.providerParts = textOnly ? providerParts : providerParts.map(part => {
            if (part.thought || typeof part.text !== 'string' || !part.text) return part;
            const spoken = normalizeVoiceSpeechTextChunk(part.text, speechState);
            speechState = spoken.state;
            return { ...part, text: spoken.text };
          });
        }
        pendingTools = { responseId: id, calls, results: new Map(), requested: false, historyIndex: toolResultsIndex, mediaRetired: false };
        active = undefined;
      } else if (!textOnly) {
        chunker.flush().forEach(queueSpeech);
        await audio;
        if (audioFailure) throw audioFailure;
        if (signal.aborted || active !== turn) return;
      }
      if (!textOnly) message.content = exact?.text ?? segments.map(segment => segment.text).join('');
      messageBytesCache.delete(message);
      const content = textOnly
        ? (message.content ? { type: 'output_text', text: message.content } : null)
        : (bytes ? { type: 'output_audio', transcript: message.content } : null);
      const toolItems = calls.map(call => ({
        type: 'function_call', id: randomUUID(), call_id: call.id, name: call.function.name, arguments: encodeToolArguments(call, gemini !== undefined),
      }));
      toolItems.forEach((item, index) => {
        send('response.function_call_arguments.done', {
          response_id: id, item_id: item.id, output_index: index + Number(content !== null),
          call_id: item.call_id, name: item.name, arguments: item.arguments,
        });
      });
      if (textOnly && content) send('response.output_text.done', { ...fields, text: message.content });
      if (bytes) send('response.output_audio_transcript.done', { ...fields, transcript: message.content });
      const outcome = incomplete
        ? { status: 'incomplete', status_details: { type: 'incomplete', reason: incomplete } }
        : { status: 'completed' };
      send('response.done', { response: { id, ...outcome, output: [
        ...(content ? [{ ...output, content: [content] }] : []), ...toolItems,
      ] } });
    } catch (error) {
      if (active?.id === id) {
        // Count an interrupted reply at its authorized size.
        turn.reserveInterruptedUsage();
        if (error instanceof LlmProviderRejection) return stop(error.code, { status: error.status });
        streaming = false;
        // A parse error quotes the provider's frame, so only its code is logged.
        if (error instanceof Error) console.warn('[voice-bridge] reply failed:', error instanceof SyntaxError ? 'voice_upstream_failed' : error.message, error.cause ?? '');
        abort.abort();
        // The client lets the model answer instead.
        if (exact) responseReady = true;
        send('response.done', { response: { id, status: 'failed', output: [], status_details: { error: { code: 'voice_upstream_failed' } } } });
      }
    } finally {
      if (active === turn) {
        active = undefined;
        // A picture of this turn still belongs to the reply after its tools.
        if (!pendingTools) releaseTurnMedia();
      }
      if (responseRequested) void respond();
    }
  }

  function onStt(event: SttEvent) {
    if (closed) return;
    if (event.type === 'error') {
      console.warn('[voice-bridge] speech recognition failed:', 'voice_stt_failed', event.cause ?? '');
      stt?.close();
      stt = undefined;
      if (input) send('conversation.item.input_audio_transcription.failed', { item_id: input.id, error: { code: 'voice_stt_failed' } });
      input = undefined;
      uncommittedAudioBytes = 0;
      return;
    }
    if (!input) return;
    const item_id = input.id;
    // Deepgram can transcribe a short utterance without reporting its start. The client answers only between these edges.
    if (detectTurns && !input.speaking && !input.committed && (event.type === 'start' || event.text)) {
      input.speaking = true;
      send('input_audio_buffer.speech_started', { item_id });
      if (interruptResponse) cancel();
    }
    if (event.type === 'start') return;
    if (event.type === 'partial') {
      // Interim hypotheses can revise words. The append-only ladder can reconcile a revision at completion.
      if (event.text.startsWith(input.partial) && event.text.length > input.partial.length) {
        send('conversation.item.input_audio_transcription.delta', { item_id, delta: event.text.slice(input.partial.length) });
        input.partial = event.text;
      }
    } else if (detectTurns || input.committed) {
      const { requested, committed, speaking } = input;
      if (!event.text && !speaking && !committed && !input.partial) return;
      input = undefined;
      uncommittedAudioBytes = 0;
      if (!committed) send('input_audio_buffer.committed', { item_id });
      send('conversation.item.input_audio_transcription.completed', { item_id, transcript: event.text });
      // Hosted has the final at this endpoint. Let client turn admission use it before asking for a reply.
      if (speaking) send('input_audio_buffer.speech_stopped', { item_id });
      if (dictation) {
        stt?.close();
        stt = undefined;
        return;
      }
      if (event.text) {
        const message = { role: 'user', content: event.text } as const;
        if (!admitContextMessage(message)) return;
        history.push(message);
        responseReady = true;
      }
      if ((autoResponse && event.text) || (requested && (event.text || history.some(item => item.role === 'user')))) {
        void respond();
      }
    }
  }

  socket.on('message', data => {
    if (closed) return;
    if (!admitMessage(1)) return stop('voice_message_rate_limit');
    try {
      const event = record(JSON.parse(data.toString()));
      if (dictation) {
        switch (event.type) {
          case 'session.update':
            send('session.updated', { session });
            return;
          case 'response.cancel':
            event.type = 'input_audio_buffer.clear';
            break;
          case 'input_audio_buffer.append':
          case 'input_audio_buffer.commit':
          case 'input_audio_buffer.clear':
            break;
          default:
            throw new Error();
        }
      }
      const item = record(event.item);
      switch (event.type) {
        case 'session.update': {
          const update = record(event.session);
          if (typeof update.instructions === 'string') session.instructions = update.instructions;
          if (Array.isArray(update.tools)) {
            session.tools = update.tools.flatMap((raw: unknown) => {
              const tool = record(raw);
              const name = string(tool.name);
              if (tool.type !== 'function' || !name) return [];
              const description = string(tool.description);
              return [{ type: 'function' as const, function: { name, ...(description ? { description } : {}), parameters: record(tool.parameters) } }];
            });
            serializedToolsBytes = Buffer.byteLength(JSON.stringify(session.tools));
          }
          sessionTextOutput = readTextOutput(update.output_modalities) ?? sessionTextOutput;
          textOutputRequested = sessionTextOutput;
          const audioInput = record(record(update.audio).input);
          const detection = 'turn_detection' in audioInput ? audioInput.turn_detection : update.turn_detection;
          if (detection !== undefined) {
            if (!input && detectTurns !== (detection !== null)) {
              stt?.close();
              stt = undefined;
            }
            detectTurns = detection !== null;
            autoResponse = detectTurns && record(detection).create_response !== false;
            interruptResponse = detectTurns && record(detection).interrupt_response !== false;
          }
          send('session.updated', { session: { ...session, tools: session.tools.map(tool => ({ type: tool.type, ...tool.function })) } });
          break;
        }
        case 'input_audio_buffer.append': {
          if (dictation && input?.committed) throw new Error();
          const audio = string(event.audio);
          if (!isCanonicalPaddedBase64(audio)) throw new Error();
          const pcm = Buffer.from(audio, 'base64');
          if (pcm.length === 0 || pcm.length % 2 !== 0) throw new Error();
          if (!admitAudio(pcm.length)) return stop('voice_audio_rate_limit');
          const bufferedBytes = stt?.bufferedBytes?.() ?? 0;
          if (Math.max(bufferedBytes, uncommittedAudioBytes) + pcm.length > limits.maxBufferedAudioBytes) {
            return stop('voice_audio_buffer_limit');
          }
          // Automatic turns can stream silence indefinitely. Only an open turn
          // retains an uncommitted budget after the STT transport drains.
          if (!detectTurns || input?.speaking || input?.partial || input?.committed) uncommittedAudioBytes += pcm.length;
          usage.sttAudioBytes += pcm.length;
          const refusal = providerBudgetRefusal(usage, budget);
          if (refusal) {
            usage.sttAudioBytes -= pcm.length;
            return stop(refusal);
          }
          if (!input && sttDetectsTurns !== detectTurns) {
            // The last turn was still open when its detection changed. A new turn needs the new kind.
            stt?.close();
            stt = undefined;
          }
          input ??= { id: randomUUID(), speaking: false, committed: false, requested: false, partial: '' };
          stt ??= providers.stt(onStt, { detectTurns: sttDetectsTurns = detectTurns, finishOnCommit: dictation });
          stt.append(pcm);
          break;
        }
        case 'input_audio_buffer.commit':
          if (dictation && !input) {
            const item_id = randomUUID();
            send('input_audio_buffer.committed', { item_id });
            send('conversation.item.input_audio_transcription.completed', { item_id, transcript: '' });
          } else if (input && !input.committed) {
            input.committed = true;
            send('input_audio_buffer.committed', { item_id: input.id });
            stt?.commit();
          }
          break;
        case 'input_audio_buffer.clear':
          stt?.close();
          stt = undefined;
          input = undefined;
          uncommittedAudioBytes = 0;
          send('input_audio_buffer.cleared');
          break;
        case 'conversation.item.create': {
          if (item.type === 'function_call_output') {
            const callId = string(item.call_id);
            const call = pendingTools?.calls.find(candidate => candidate.id === callId);
            if (!pendingTools || !call || typeof item.output !== 'string') throw new Error();
            if (pendingTools.results.has(callId)) break;
            const message: ToolMessage = {
              role: 'tool', tool_call_id: callId, content: item.output,
              ...(gemini ? { name: call.function.name } : {}),
              ...(call.providerId === undefined ? {} : { providerId: call.providerId }),
            };
            if (item.image !== undefined && !pendingTools.mediaRetired) {
              if (!gemini?.imageInput) {
                send('error', { error: { code: 'voice_image_input_unavailable' } });
                return;
              }
              message.image = readInputImage(record(item.image));
              // Only the newest picture shows what the tools act on. Keeping every step's picture would fill the call.
              for (const [earlier, media] of turnMedia) {
                if (earlier.role !== 'tool' || media.queued) continue;
                delete earlier.image;
                turnMedia.delete(earlier);
              }
            }
            if (!admitContextMessage(message)) return;
            pendingTools.results.set(callId, message);
            if (pendingTools.requested) void respond();
          } else if (item.type === 'message' && (item.role === 'user' || item.role === 'system' || item.role === 'assistant')
            && Array.isArray(item.content)) {
            const parts = item.content.map(record);
            const hasImage = parts.some(part => part.type === 'input_image');
            const hasAudio = parts.some(part => part.type === 'input_audio');
            if (hasImage && (item.role !== 'user' || !gemini?.imageInput)) {
              send('error', { error: { code: 'voice_image_input_unavailable' } });
              return;
            }
            if (hasAudio && (item.role !== 'user' || !gemini?.audioInput)) {
              send('error', { error: { code: 'voice_audio_input_unavailable' } });
              return;
            }
            // Settled tools wait only for the next reply, which this turn asks for.
            const toolsRunning = pendingTools !== undefined && pendingTools.results.size !== pendingTools.calls.length;
            if ((hasImage || hasAudio) && (active || toolsRunning)) {
              send('error', { error: { code: hasImage ? 'voice_image_turn_started' : 'voice_audio_turn_started' } });
              return;
            }
            const firstImage = parts.findIndex(part => part.type === 'input_image');
            const spokenParts = firstImage < 0 ? parts : parts.slice(0, firstImage);
            const content = spokenParts.map(part => string(part.text)).filter(Boolean).join(' ');
            if (!content && !hasImage && !hasAudio) throw new Error();
            const message: Message = item.role === 'system' ? { role: gemini ? 'context' : 'system', content }
              : item.role === 'assistant' ? { role: 'assistant', content } : { role: 'user', content };
            if (message.role === 'user' && (hasImage || hasAudio)) {
              message.parts = parts.flatMap<VoiceInputPart>(part => {
                if (part.type === 'input_image') return [readInputImage(part)];
                if (part.type === 'input_audio') return [readInputAudio(part)];
                const text = string(part.text);
                return text ? [{ type: 'text', text }] : [];
              });
            }
            if (!admitContextMessage(message)) return;
            history.push(message);
            if (item.role === 'user') responseReady = true;
          } else if (item.type === 'force_message' && providers.tts && !dictation) {
            const text = Array.isArray(item.content) ? item.content.map(part => string(record(part).text)).join('') : '';
            const id = string(item.id);
            if (!id || !text) throw new Error();
            exactSpeech = { id, text };
            void respond();
          } else throw new Error();
          break;
        }
        case 'response.create': {
          textOutputRequested = readTextOutput(record(event.response).output_modalities) ?? sessionTextOutput;
          if (input?.committed) input.requested = true;
          else void respond();
          break;
        }
        case 'response.cancel':
          cancel(string(event.response_id), true);
          break;
        case 'output_audio_buffer.clear':
          send('output_audio_buffer.cleared');
          break;
        case 'conversation.item.truncate': {
          const output = outputs.get(string(event.item_id));
          const endMs = event.audio_end_ms;
          if (!output || typeof endMs !== 'number' || !Number.isInteger(endMs) || endMs < 0 || event.content_index !== 0) throw new Error();
          if (active?.id === output.id) cancel(output.id);
          output.segments = output.segments.filter(segment => segment.endMs <= endMs);
          output.message.content = output.segments.map(segment => segment.text).join('');
          messageBytesCache.delete(output.message);
          send('conversation.item.truncated', { item_id: event.item_id, content_index: 0, audio_end_ms: endMs });
          break;
        }
        default:
          throw new Error();
      }
    } catch {
      send('error', { error: { code: 'voice_invalid_event' } });
    }
  });

  send('session.created', { session: { ...session, ...(gemini?.imageInput ? { happier_image_tool_results: true } : {}),
    ...(providers.tts && !dictation ? { happier_exact_speech: true } : {}) } });
  const initialRefusal = providerBudgetRefusal(usage, budget);
  if (initialRefusal) stop(initialRefusal);
  return dispose;

  function dispose() {
    if (closed) return;
    closed = true;
    if (active && !active.reserveInterruptedUsage() && active.awaitingUsage) {
      usage.llmUsageIncomplete = true;
    }
    active?.abort.abort();
    active = undefined;
    releaseTurnMedia();
    providers.tts?.close?.();
    stt?.close();
  }
}
