import { randomUUID } from 'node:crypto';
import { on } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { TextDecoder } from 'node:util';
import { HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE, type HostedVoiceTtsStopCause } from '@happier-dev/protocol/voice/hostedVoice';
import WebSocket from 'ws';
import { conversationPcmBytesPerSecond, conversationPcmSampleRate, defaultVoiceBridgeLimits, geminiFlashLiteModel, geminiHighImageResolution } from './limits.js';
import { promptTokenFieldsByModality, type LlmUsage } from './usage.js';

export type ToolCall = { id: string; type: 'function'; function: { name: string; arguments: string }; extra_content?: unknown; providerId?: string };
export type Tool = { type: 'function'; function: { name: string; description?: string; parameters?: Record<string, unknown> } };
export type VoiceInputImage = { type: 'image'; mimeType: string; data: string };
export type VoiceInputAudio = { type: 'audio'; pcm: string };
export type VoiceInputPart = { type: 'text'; text: string } | VoiceInputImage | VoiceInputAudio;
export type Message =
  | { role: 'system' | 'context'; content: string }
  | { role: 'user'; content: string; parts?: VoiceInputPart[] }
  | { role: 'assistant'; content: string; tool_calls?: ToolCall[]; providerParts?: Record<string, unknown>[] }
  | { role: 'tool'; content: string; tool_call_id: string; name?: string; providerId?: string; image?: VoiceInputImage };
export type LlmIncompleteReason = 'max_output_tokens' | 'content_filter';
export type LlmEvent = { text: string } | { firstToolDelta: true } | { calls: ToolCall[]; providerParts?: Record<string, unknown>[] } |
  { incomplete: LlmIncompleteReason } | { finish: string } | { usage: LlmUsage };
export type Llm = (messages: Message[], tools: Tool[], signal: AbortSignal, maxOutputTokens?: number) => AsyncIterable<LlmEvent>;
export type Tts = (text: string, signal: AbortSignal) => AsyncIterable<Uint8Array>;
export type TtsSession = { synthesize: Tts; close?(): void };
export type SttEvent = { type: 'start' } | { type: 'partial' | 'final'; text: string } | { type: 'error'; cause?: string };
export type Stt = (emit: (event: SttEvent) => void, options?: { detectTurns: boolean; finishOnCommit?: boolean }) =>
  { append: (pcm: Buffer) => void; commit: () => void; close: () => void; bufferedBytes?: () => number };

export const record = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
export const string = (value: unknown) => typeof value === 'string' ? value : '';
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const number = (value: unknown) => typeof value === 'number' ? value : 0;

type HttpOptions = { url: string; apiKey?: string; apiKeyHeader?: 'x-goog-api-key' };
async function post(options: HttpOptions, body: object, signal: AbortSignal, readFailure?: (response: Response) => Error | Promise<Error | undefined> | undefined) {
  const response = await fetch(options.url, {
    method: 'POST', signal, redirect: 'error', body: JSON.stringify(body),
    headers: {
      'content-type': 'application/json',
      ...(options.apiKey ? options.apiKeyHeader
        ? { [options.apiKeyHeader]: options.apiKey }
        : { authorization: 'Bearer ' + options.apiKey } : {}),
    },
  });
  if (!response.ok || !response.body) {
    const failure = await readFailure?.(response);
    if (!response.bodyUsed) await response.body?.cancel().catch(() => {});
    throw failure ?? new Error('voice_upstream_failed', { cause: `status ${response.status}` });
  }
  return response.body;
}

function extractSseEventData(buffer: string, start: number, end: number): string {
  let data = '';
  let hasData = false;
  let lineStart = start;
  while (lineStart <= end) {
    const nl = buffer.indexOf('\n', lineStart);
    const rawLineEnd = nl === -1 || nl > end ? end : nl;
    const lineEnd = rawLineEnd > lineStart && buffer.charCodeAt(rawLineEnd - 1) === 13 ? rawLineEnd - 1 : rawLineEnd;
    if (
      lineEnd - lineStart >= 5
      && buffer.charCodeAt(lineStart) === 100
      && buffer.charCodeAt(lineStart + 1) === 97
      && buffer.charCodeAt(lineStart + 2) === 116
      && buffer.charCodeAt(lineStart + 3) === 97
      && buffer.charCodeAt(lineStart + 4) === 58
    ) {
      let valueStart = lineStart + 5;
      if (valueStart < lineEnd && buffer.charCodeAt(valueStart) === 32) valueStart += 1;
      const value = buffer.slice(valueStart, lineEnd);
      data = hasData ? `${data}\n${value}` : value;
      hasData = true;
    }
    if (nl === -1 || nl >= end) break;
    lineStart = nl + 1;
  }
  return data;
}

// Process complete SSE records across transport chunks, including CRLF and multi-line data.
async function* sse(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let pending = '';
  for await (const chunk of stream) {
    pending += decoder.decode(chunk, { stream: true });
    let cursor = 0;
    let scan = 0;
    const len = pending.length;
    while (scan < len) {
      const nl = pending.indexOf('\n', scan);
      if (nl === -1) break;
      let nextCursor = -1;
      if (nl + 1 < len && pending.charCodeAt(nl + 1) === 10) {
        nextCursor = nl + 2;
      } else if (nl + 2 < len && pending.charCodeAt(nl + 1) === 13 && pending.charCodeAt(nl + 2) === 10) {
        nextCursor = nl + 3;
      } else {
        scan = nl + 1;
        continue;
      }
      const blockEnd = nl > cursor && pending.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
      const data = extractSseEventData(pending, cursor, blockEnd);
      cursor = nextCursor;
      scan = nextCursor;
      if (data === '[DONE]') { yield null; return; }
      if (data) yield record(JSON.parse(data));
    }
    if (cursor > 0) {
      pending = cursor >= len ? '' : pending.slice(cursor);
    }
  }
}

export class LlmProviderRejection extends Error {
  readonly code = HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE;

  constructor(readonly status: number) {
    super(HOSTED_VOICE_LLM_PROVIDER_UNAVAILABLE);
  }
}

function readLlmProviderRejection({ status }: Response): LlmProviderRejection | undefined {
  if (status === 401 || status === 402 || status === 403) return new LlmProviderRejection(status);
}

export function createOpenAiCompatibleLlm(options: HttpOptions & { model: string; includeUsage?: boolean }): Llm {
  return async function* (messages, tools, signal, maxOutputTokens = defaultVoiceBridgeLimits.maxLlmOutputTokens) {
    const body = await post(options, {
      model: options.model, messages, stream: true,
      max_tokens: maxOutputTokens,
      ...(options.includeUsage ? { stream_options: { include_usage: true } } : {}),
      ...(tools.length ? { tools } : {}),
    }, signal, readLlmProviderRejection);
    const calls = new Map<number, ToolCall>();
    let completedTurn = false;
    let finishReason = '';
    let incomplete: LlmIncompleteReason | undefined;
    for await (const frame of sse(body)) {
      if (frame === null) { completedTurn = true; break; }
      if (frame.error) throw new Error('voice_upstream_failed');
      const usage = record(frame.usage);
      if (typeof usage.prompt_tokens === 'number' && typeof usage.completion_tokens === 'number') {
        yield { usage: { input: usage.prompt_tokens, output: usage.completion_tokens,
          cached: number(record(usage.prompt_tokens_details).cached_tokens) } };
      }
      const choice = record(array(frame.choices)[0]);
      finishReason = [choice.finish_reason, choice.native_finish_reason].map(string).filter(Boolean).join(' ') || finishReason;
      if (choice.finish_reason === 'tool_calls') completedTurn = true;
      if (choice.finish_reason === 'length') incomplete = 'max_output_tokens';
      if (choice.finish_reason === 'content_filter') incomplete = 'content_filter';
      const delta = record(choice.delta);
      if (typeof delta.content === 'string' && delta.content) yield { text: delta.content };
      const fragments = array(delta.tool_calls);
      if (fragments.length && !calls.size) yield { firstToolDelta: true };
      for (const [fragIdx, raw] of fragments.entries()) {
        const part = record(raw);
        const index = Number.isInteger(part.index) ? number(part.index) : fragIdx;
        const call = calls.get(index) ?? { id: '', type: 'function', function: { name: '', arguments: '' } };
        if (typeof part.id === 'string') call.id = part.id;
        if (part.extra_content !== undefined) call.extra_content = part.extra_content;
        call.function.name += string(record(part.function).name);
        call.function.arguments += string(record(part.function).arguments);
        calls.set(index, call);
      }
    }
    if (incomplete) {
      yield { incomplete };
      return;
    }
    if (calls.size && !completedTurn) throw new Error('voice_upstream_invalid_tool_call');
    if (!completedTurn && !finishReason) throw new Error('voice_upstream_failed');
    const completed = [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call);
    for (const call of completed) {
      if (!call.id || !call.function.name) throw new Error('voice_upstream_invalid_tool_call');
      const args: unknown = JSON.parse(call.function.arguments);
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('voice_upstream_invalid_tool_call');
    }
    if (completed.length) yield { calls: completed };
    if (finishReason) yield { finish: finishReason };
  };
}

function pcmAsWav(pcmBase64: string): string {
  const pcm = Buffer.from(pcmBase64, 'base64');
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // Linear PCM
  header.writeUInt16LE(1, 22); // Mono
  header.writeUInt32LE(conversationPcmSampleRate, 24);
  header.writeUInt32LE(conversationPcmBytesPerSecond, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString('base64');
}

function emittedTextForPart(emittedText: string, offset: number, partText: string): string {
  if (emittedText.startsWith(partText, offset)) return partText;
  // Synthesis trims each batch and rejoins the transcript with spaces.
  let end = offset;
  for (const char of partText) {
    if (end === emittedText.length) break;
    if (/\s/u.test(char)) {
      if (/\s/u.test(emittedText.charAt(end))) end++;
      continue;
    }
    while (/\s/u.test(emittedText.charAt(end))) end++;
    if (!emittedText.startsWith(char, end)) break;
    end += char.length;
  }
  return emittedText.slice(offset, end);
}

function geminiContents(messages: Message[], useImageResolution: boolean) {
  const contents: { role: 'user' | 'model'; parts: Record<string, unknown>[] }[] = [];
  for (const message of messages) {
    if (message.role === 'system') continue;
    if (message.role === 'assistant') {
      // The session records emitted text. Provider parts carry Gemini's continuation metadata.
      const parts: Record<string, unknown>[] = [];
      const emittedText = message.content;
      let offset = 0;
      for (const part of message.providerParts ?? []) {
        if (part.thought || typeof part.text !== 'string') {
          parts.push(part);
          continue;
        }
        const text = emittedTextForPart(emittedText, offset, part.text);
        offset += text.length;
        if (text || Object.keys(part).length > 1) parts.push({ ...part, text });
      }
      if (offset < emittedText.length) parts.push({ text: emittedText.slice(offset) });
      const model = contents.at(-1);
      if (model?.role === 'model') model.parts.push(...parts);
      else contents.push({ role: 'model', parts });
      continue;
    }
    let user = contents.at(-1);
    if (user?.role !== 'user') {
      user = { role: 'user', parts: [] };
      contents.push(user);
    }
    if (message.role === 'tool') {
      let output: unknown = message.content;
      try { output = JSON.parse(message.content); } catch { /* Tool output may be plain text. */ }
      const image = message.image;
      user.parts.push({ functionResponse: {
        name: message.name,
        ...(message.providerId === undefined ? {} : { id: message.providerId }),
        response: { output, ...(image ? { image: { $ref: 'observation' } } : {}) },
        ...(image ? { parts: [{ inlineData: { mimeType: image.mimeType, data: image.data, displayName: 'observation' } }] } : {}),
      } });
    } else if (message.role === 'user' && message.parts) {
      for (const part of message.parts) {
        if (part.type === 'text') user.parts.push({ text: part.text });
        else if (part.type === 'audio') user.parts.push({ inlineData: { mimeType: 'audio/wav', data: pcmAsWav(part.pcm) } });
        else user.parts.push({
          inlineData: { mimeType: part.mimeType, data: part.data },
          ...(useImageResolution ? { mediaResolution: { level: geminiHighImageResolution.level } } : {}),
        });
      }
    } else if (message.content) user.parts.push({ text: message.content });
  }
  return contents;
}

function addGeminiModalityUsage(usage: LlmUsage, details: unknown, cached: boolean) {
  if (!Array.isArray(details) && !(cached && usage.cached === 0)) return;
  for (const fields of Object.values(promptTokenFieldsByModality)) usage[fields[Number(cached) as 0 | 1]] = 0;
  for (const raw of array(details)) {
    const detail = record(raw);
    const modality = detail.modality;
    if (modality !== 'TEXT' && modality !== 'IMAGE' && modality !== 'AUDIO') continue;
    const field = promptTokenFieldsByModality[modality][cached ? 1 : 0];
    const count = detail.tokenCount;
    usage[field] = (usage[field] ?? 0) + (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : NaN);
  }
}

export function createGeminiLlm(options: { model: string; apiKey: string }): Llm {
  const model = options.model.replace(/^models\//, '');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  return async function* (messages, tools, signal, maxOutputTokens = defaultVoiceBridgeLimits.maxLlmOutputTokens) {
    const instructions = messages.filter(message => message.role === 'system').map(message => ({ text: message.content }));
    const body = await post({ url, apiKey: options.apiKey, apiKeyHeader: 'x-goog-api-key' }, {
      contents: geminiContents(messages, model === geminiFlashLiteModel),
      ...(instructions.length ? { systemInstruction: { parts: instructions } } : {}),
      ...(tools.length ? { tools: [{ functionDeclarations: tools.map(({ function: tool }) => ({
        name: tool.name,
        ...(tool.description ? { description: tool.description } : {}),
        ...(tool.parameters ? { parametersJsonSchema: tool.parameters } : {}),
      })) }] } : {}),
      generationConfig: { maxOutputTokens },
    }, signal, readLlmProviderRejection);
    const calls: ToolCall[] = [];
    const providerParts: Record<string, unknown>[] = [];
    let finishReason = '';
    for await (const frame of sse(body)) {
      if (frame === null) break;
      if (frame.error) throw new Error('voice_upstream_failed');
      const metadata = record(frame.usageMetadata);
      if (typeof metadata.promptTokenCount === 'number') {
        const usage: LlmUsage = {
          input: metadata.promptTokenCount,
          output: number(metadata.candidatesTokenCount) + number(metadata.thoughtsTokenCount),
          cached: number(metadata.cachedContentTokenCount),
        };
        addGeminiModalityUsage(usage, metadata.promptTokensDetails, false);
        addGeminiModalityUsage(usage, metadata.cacheTokensDetails, true);
        yield { usage };
      }
      const candidate = record(array(frame.candidates)[0]);
      finishReason = string(candidate.finishReason) || finishReason;
      if (record(frame.promptFeedback).blockReason) finishReason = 'SAFETY';
      for (const rawPart of array(record(candidate.content).parts)) {
        const part = record(rawPart);
        providerParts.push(part);
        if (!part.thought && typeof part.text === 'string' && part.text) yield { text: part.text };
        if (!part.functionCall) continue;
        const call = record(part.functionCall);
        const name = string(call.name);
        const providerId = string(call.id) || undefined;
        if (!name || (call.args !== undefined && (!call.args || typeof call.args !== 'object' || Array.isArray(call.args)))) {
          throw new Error('voice_upstream_invalid_tool_call');
        }
        if (!calls.length) yield { firstToolDelta: true };
        calls.push({
          id: providerId ?? randomUUID(),
          ...(providerId === undefined ? {} : { providerId }),
          type: 'function',
          function: { name, arguments: JSON.stringify(call.args ?? {}) },
        });
      }
    }
    if (finishReason === 'MAX_TOKENS') yield { incomplete: 'max_output_tokens' };
    else if (['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'MODEL_ARMOR', 'IMAGE_SAFETY'].includes(finishReason)) {
      yield { incomplete: 'content_filter' };
    } else if (finishReason !== 'STOP') {
      throw new Error('voice_upstream_failed', { cause: `finish ${finishReason}` });
    } else if (calls.length) {
      yield { calls, providerParts };
    } else yield { finish: finishReason };
  };
}

export class TtsProviderRejection extends Error {
  constructor(readonly code: HostedVoiceTtsStopCause) {
    super(code);
  }
}

function ttsStatusRejection(status: unknown) {
  switch (status) {
    case 401:
    case 403: return new TtsProviderRejection('voice_tts_provider_unauthorized');
    case 402: return new TtsProviderRejection('voice_tts_provider_payment_required');
    case 404: return new TtsProviderRejection('voice_tts_provider_configuration_invalid');
  }
}

async function readHttpTtsRejection(response: Response) {
  if (response.status !== 400 && response.status !== 429) return ttsStatusRejection(response.status);
  const failure = record(record(await response.json().catch(() => undefined)).error);
  if (failure.code === 'insufficient_quota') return new TtsProviderRejection('voice_tts_provider_payment_required');
  if (response.status === 400 && (failure.param === 'voice' || failure.param === 'model')) {
    return new TtsProviderRejection('voice_tts_provider_configuration_invalid');
  }
}

function readCartesiaTtsRejection(event: Record<string, unknown>) {
  switch (event.error_code) {
    case 'quota_exceeded': return new TtsProviderRejection('voice_tts_provider_payment_required');
    case 'voice_not_found':
    case 'voice_model_mismatch':
    case 'model_not_found': return new TtsProviderRejection('voice_tts_provider_configuration_invalid');
    default: return ttsStatusRejection(event.status_code);
  }
}

function pcmSpeech(options: HttpOptions & { model: string; voice: string }): Tts {
  return async function* (input, signal) {
    const body = await post(options, { model: options.model, voice: options.voice, input, response_format: 'pcm' }, signal, readHttpTtsRejection);
    let tail: Uint8Array = Buffer.alloc(0);
    for await (const bytes of body) {
      const pcm = tail.length
        ? Buffer.concat([tail, bytes])
        : Buffer.isBuffer(bytes)
          ? bytes
          : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const end = pcm.length - pcm.length % 2;
      if (end) yield pcm.subarray(0, end);
      tail = pcm.subarray(end);
    }
    if (tail.length) throw new Error('voice_upstream_invalid_pcm');
  };
}

export function createOpenAiTts(options: { apiKey: string; voice: string; url?: string; model?: string }): Tts {
  return pcmSpeech({ ...options, model: options.model ?? 'gpt-4o-mini-tts', url: options.url ?? 'https://api.openai.com/v1/audio/speech' });
}

export function createKokoroTts(options: HttpOptions & { voice: string }): Tts {
  return pcmSpeech({ ...options, model: 'kokoro' });
}

export function createCartesiaTts(options: { apiKey: string; voiceId: string; url?: string; model?: string }): TtsSession {
  let socket: WebSocket | undefined;

  function close() {
    const connection = socket;
    socket = undefined;
    connection?.terminate();
  }

  function connect() {
    if (socket?.readyState === WebSocket.OPEN) return socket;
    close();
    const connection = new WebSocket(options.url ?? 'wss://api.cartesia.ai/tts/websocket?cartesia_version=2024-06-10', {
      headers: { 'X-API-Key': options.apiKey },
    });
    socket = connection;
    // An idle connection has no active synthesis iterator to receive its error.
    const handleIdleError = () => {};
    connection.on('error', handleIdleError);
    connection.once('close', () => {
      if (socket === connection) socket = undefined;
      connection.off('error', handleIdleError);
    });
    return connection;
  }

  async function* synthesize(transcript: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const context_id = randomUUID();
    const connection = connect();
    const messages = on(connection, 'message', { signal, close: ['close'] });
    let upgradeStatus: number | undefined;
    let settled = false;
    const rejectUpgrade = (_request: ClientRequest, response: IncomingMessage) => {
      upgradeStatus = response.statusCode;
      connection.terminate();
    };
    const start = () => connection.send(JSON.stringify({
      model_id: options.model ?? 'sonic-latest', transcript, context_id, continue: false,
      voice: { mode: 'id', id: options.voiceId },
      output_format: { container: 'raw', encoding: 'pcm_s16le', sample_rate: 24_000 },
    }));
    try {
      if (connection.readyState === WebSocket.OPEN) start();
      else {
        connection.once('unexpected-response', rejectUpgrade);
        connection.once('open', start);
      }
      for await (const [data] of messages) {
        const event = record(JSON.parse(String(data)));
        if (event.type === 'error' && (event.context_id === context_id || event.context_id == null)) {
          settled = true;
          throw readCartesiaTtsRejection(event) ?? new Error('voice_upstream_failed');
        }
        if (event.context_id !== context_id) continue;
        if (event.type === 'chunk') yield Buffer.from(string(event.data), 'base64');
        if (event.type === 'done') {
          settled = true;
          return;
        }
      }
      throw new Error('voice_upstream_disconnected');
    } catch (error) {
      throw ttsStatusRejection(upgradeStatus) ?? error;
    } finally {
      connection.off('open', start);
      connection.off('unexpected-response', rejectUpgrade);
      if (connection.readyState === WebSocket.CONNECTING) connection.terminate();
      else if (!settled && connection.readyState === WebSocket.OPEN) {
        connection.send(JSON.stringify({ context_id, cancel: true }));
      }
    }
  }

  return { synthesize, close };
}

type SttOptions = { apiKey: string; url?: string };
function streamingStt(url: string, authorization: string, commit: string, end: string,
  decode: (event: Record<string, unknown>) => SttEvent[], keepAlive?: string, finishOnCommit = false): Stt {
  return emit => {
    const socket = new WebSocket(url, { headers: { authorization } });
    const queued: Array<Buffer | string> = [];
    let queuedBytes = 0;
    let closed = false;
    let finishing = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const send = (data: Buffer | string) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(data);
      else if (socket.readyState === WebSocket.CONNECTING) {
        queued.push(data);
        queuedBytes += typeof data === 'string' ? Buffer.byteLength(data) : data.length;
      }
    };
    socket.on('error', () => {}); // A transport error settles on close.
    let refusal: string | undefined;
    socket.once('unexpected-response', (_request, response) => {
      refusal = `status ${response.statusCode}`;
      socket.terminate();
    });
    socket.once('open', () => {
      queuedBytes = 0;
      for (const data of queued.splice(0)) send(data);
      // Deepgram requires a KeepAlive every 3–5 s when no audio is being sent.
      if (keepAlive && !finishing) timer = setInterval(() => send(keepAlive), 4000);
    });
    socket.on('message', data => {
      if (closed) return;
      try {
        for (const event of decode(record(JSON.parse(data.toString())))) emit(event);
      } catch {
        if (!closed) emit({ type: 'error' });
      }
    });
    socket.once('close', code => {
      clearInterval(timer);
      if (!closed) emit({ type: 'error', cause: refusal ?? `close ${code}` });
    });
    return {
      append: send,
      bufferedBytes: () => queuedBytes + socket.bufferedAmount,
      commit: () => {
        if (finishOnCommit) {
          finishing = true;
          clearInterval(timer);
        }
        send(JSON.stringify({ type: commit }));
      },
      close: () => {
        closed = true;
        queued.length = 0;
        queuedBytes = 0;
        clearInterval(timer);
        if (!finishOnCommit && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: end }));
        socket.close();
      },
    };
  };
}

export function createDeepgramStt(options: SttOptions & { keyterms?: readonly string[] }): Stt {
  const url = new URL(options.url ??
    'wss://api.deepgram.com/v1/listen?model=nova-3&language=multi&encoding=linear16&sample_rate=24000&interim_results=true&vad_events=true&smart_format=true&endpointing=300');
  url.searchParams.set('mip_opt_out', 'true');
  for (const term of options.keyterms ?? []) url.searchParams.append('keyterm', term);
  return (emit, config) => {
    let final = '';
    const detectTurns = config?.detectTurns !== false;
    const finishOnCommit = config?.finishOnCommit === true;
    const endpoint = new URL(url);
    if (finishOnCommit) endpoint.searchParams.set('endpointing', 'false');
    else if (detectTurns && !endpoint.searchParams.has('utterance_end_ms')) endpoint.searchParams.set('utterance_end_ms', '1000');
    return streamingStt(endpoint.href, 'Token ' + options.apiKey, finishOnCommit ? 'CloseStream' : 'Finalize', 'CloseStream', event => {
      if (event.type === 'SpeechStarted') return [{ type: 'start' }];
      if (event.type === 'Error') return [{ type: 'error' }];
      if (finishOnCommit && event.type === 'Metadata') return [{ type: 'final', text: final }];
      if (!finishOnCommit && detectTurns && event.type === 'UtteranceEnd') {
        if (!final) return [];
        const text = final;
        final = '';
        return [{ type: 'final', text }];
      }
      if (event.type !== 'Results') return [];
      const text = string(record(array(record(event.channel).alternatives)[0]).transcript);
      const combined = [final, text].filter(Boolean).join(' ');
      if (!finishOnCommit && ((detectTurns && event.speech_final) || event.from_finalize)) {
        final = '';
        return [{ type: 'final', text: combined }];
      }
      if (event.is_final || event.speech_final) final = combined;
      return text ? [{ type: 'partial', text: combined }] : [];
    }, '{"type":"KeepAlive"}', finishOnCommit)(emit);
  };
}

export function createAssemblyAiStt(options: SttOptions): Stt {
  return streamingStt(options.url ??
    'wss://streaming.assemblyai.com/v3/ws?sample_rate=24000&speech_model=universal-streaming-multilingual&encoding=pcm_s16le',
  options.apiKey, 'ForceEndpoint', 'Terminate', event => {
    if (event.type === 'SpeechStarted') return [{ type: 'start' }];
    if (event.type === 'error' || event.error) return [{ type: 'error' }];
    if (event.type !== 'Turn') return [];
    return [{ type: event.end_of_turn ? 'final' : 'partial', text: string(event.transcript) }];
  });
}
