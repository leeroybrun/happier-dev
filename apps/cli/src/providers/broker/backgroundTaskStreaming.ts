import type { ExecutionRunVoiceTurnImage } from '@happier-dev/protocol/execution/runs/streaming';
import type { PluginJsonValueV2 } from '@happier-dev/protocol';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import type { TeamCredentialRequestProtocolKindV1 } from '@happier-dev/protocol/teams';

import type { ProviderRedactionLease } from '@/providers/spawn/redaction';

type JsonObject = Record<string, unknown>;
type GenerationProtocol = TeamCredentialRequestProtocolKindV1;

export type BackgroundTaskTool = Readonly<{ name: string; description: string; inputSchema: PluginJsonValueV2 }>;
type ToolResult = Readonly<{ id: string; output: string }>;
type ToolCall = Readonly<{ id: string; name: string; args: JsonObject }>;
type ToolArguments = Readonly<{ id: string; name: string; arguments: string }>;

type StreamTurnInput = Readonly<{
    signal: AbortSignal;
    onTextDelta?: (delta: string) => void;
}> & (Readonly<{ text: string; images?: readonly ExecutionRunVoiceTurnImage[] }> | Readonly<{ toolResults: readonly ToolResult[]; followUpInstruction?: string }>);

export type StreamBackgroundTaskTurn = (turn: StreamTurnInput) => Promise<Readonly<{
    text: string;
    toolCalls: readonly ToolCall[];
}>>;

const invalidStream = () => Object.assign(new Error('provider_probe_response_invalid'), {
    code: 'provider_probe_response_invalid',
    details: { providerError: createProviderErrorV1('provider_probe_response_invalid') },
});

function record(value: unknown): JsonObject | undefined {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as JsonObject : undefined;
}

function readJson(value: string): JsonObject {
    let parsed: unknown;
    try { parsed = JSON.parse(value); } catch { throw invalidStream(); }
    const object = record(parsed);
    if (!object) throw invalidStream();
    return object;
}

function readString(value: unknown): string {
    if (typeof value !== 'string') throw invalidStream();
    return value;
}

function readIndex(value: unknown): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw invalidStream();
    return value;
}

async function* readEventData(response: Response, signal: AbortSignal): AsyncGenerator<string> {
    if (!response.body || response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'text/event-stream') {
        await response.body?.cancel().catch(() => undefined);
        throw invalidStream();
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const abort = () => { void reader.cancel(signal.reason).catch(() => undefined); };
    signal.addEventListener('abort', abort, { once: true });
    const pendingLineParts: string[] = [];
    let pendingCr = false;
    let data: string[] = [];
    const takePendingLine = (): string => {
        if (pendingLineParts.length === 0) return '';
        const line = pendingLineParts.length === 1 ? pendingLineParts[0]! : pendingLineParts.join('');
        pendingLineParts.length = 0;
        return line;
    };
    const pushLine = (line: string): string | null => {
        if (line === '' && data.length) {
            const frame = data.join('\n');
            data = [];
            return frame;
        }
        if (line === 'data' || line.startsWith('data:')) {
            const value = line.slice(5);
            data.push(value.startsWith(' ') ? value.slice(1) : value);
        }
        return null;
    };
    try {
        signal.throwIfAborted();
        while (true) {
            const part = await reader.read();
            signal.throwIfAborted();
            const chunk = decoder.decode(part.value, { stream: !part.done });
            let pos = 0;
            if (pendingCr && (chunk.length > 0 || part.done)) {
                pendingCr = false;
                if (chunk.length > 0 && chunk.charCodeAt(0) === 0x0a /* \n */) pos = 1;
                const frame = pushLine(takePendingLine());
                if (frame !== null) {
                    yield frame;
                    signal.throwIfAborted();
                }
            }
            while (pos < chunk.length) {
                const nextLf = chunk.indexOf('\n', pos);
                const nextCr = chunk.indexOf('\r', pos);
                if (nextLf === -1 && nextCr === -1) {
                    pendingLineParts.push(pos === 0 ? chunk : chunk.slice(pos));
                    break;
                }
                const isCr = nextCr !== -1 && (nextLf === -1 || nextCr < nextLf);
                const sep = isCr ? nextCr : nextLf;
                if (isCr && sep + 1 === chunk.length && !part.done) {
                    if (sep > pos) pendingLineParts.push(chunk.slice(pos, sep));
                    pendingCr = true;
                    break;
                }
                const segment = sep === pos ? '' : chunk.slice(pos, sep);
                let line: string;
                if (pendingLineParts.length === 0) {
                    line = segment;
                } else {
                    if (segment.length > 0) pendingLineParts.push(segment);
                    line = takePendingLine();
                }
                pos = isCr && sep + 1 < chunk.length && chunk.charCodeAt(sep + 1) === 0x0a ? sep + 2 : sep + 1;
                const frame = pushLine(line);
                if (frame !== null) {
                    yield frame;
                    signal.throwIfAborted();
                }
            }
            if (part.done) return;
        }
    } finally {
        signal.removeEventListener('abort', abort);
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
    }
}

function projectTurnInput(protocol: GenerationProtocol, input: StreamTurnInput): JsonObject[] {
    if ('text' in input) return [{ role: 'user', content: input.text }];
    const { toolResults, followUpInstruction } = input;
    if (protocol === 'anthropic_messages') {
        const content: JsonObject[] = toolResults.map(result => ({
            type: 'tool_result', tool_use_id: result.id, content: result.output,
        }));
        if (followUpInstruction) content.push({ type: 'text', text: followUpInstruction });
        return [{ role: 'user', content }];
    }
    const messages: JsonObject[] = protocol === 'openai_responses'
        ? toolResults.map(result => ({ type: 'function_call_output', call_id: result.id, output: result.output }))
        : toolResults.map(result => ({ role: 'tool', tool_call_id: result.id, content: result.output }));
    if (followUpInstruction) messages.push({ role: 'user', content: followUpInstruction });
    return messages;
}

function projectPictureQuestion(protocol: GenerationProtocol, text: string, images: readonly ExecutionRunVoiceTurnImage[]): JsonObject {
    const content = [
        { type: protocol === 'openai_responses' ? 'input_text' : 'text', text },
        ...images.map(({ mimeType, base64 }) => {
            if (protocol === 'anthropic_messages') {
                return { type: 'image', source: { type: 'base64', media_type: mimeType, data: base64 } };
            }
            const url = `data:${mimeType};base64,${base64}`;
            return protocol === 'openai_responses' ? { type: 'input_image', image_url: url, detail: 'auto' }
                : { type: 'image_url', image_url: { url } };
        }),
    ];
    return { role: 'user', content };
}

function projectTools(protocol: GenerationProtocol, tools: readonly BackgroundTaskTool[]): JsonObject[] {
    return tools.map(({ name, description, inputSchema }) => {
        if (protocol === 'anthropic_messages') return { name, description, input_schema: inputSchema };
        const definition = { name, description, parameters: inputSchema };
        return protocol === 'openai_responses' ? { type: 'function', ...definition, strict: false }
            : { type: 'function', function: definition };
    });
}

type Round = Readonly<{ continueWith: JsonObject[]; calls: ToolArguments[] }>;

async function readRound(
    protocol: GenerationProtocol,
    frames: AsyncIterable<string>,
    publishText: (delta: string) => void,
): Promise<Round> {
    if (protocol === 'openai_responses') {
        for await (const frame of frames) {
            const event = readJson(frame);
            if (event.type === 'response.output_text.delta') publishText(readString(event.delta));
            if (event.type === 'error' || event.type === 'response.failed' || event.type === 'response.incomplete') throw invalidStream();
            if (event.type !== 'response.completed') continue;
            const output = record(event.response)?.output;
            if (!Array.isArray(output)) throw invalidStream();
            const continueWith = output.map(item => {
                const outputItem = record(item);
                if (!outputItem) throw invalidStream();
                return outputItem;
            });
            const calls = continueWith.filter(item => item.type === 'function_call').map(item => ({
                id: readString(item.call_id), name: readString(item.name), arguments: readString(item.arguments),
            }));
            return { continueWith, calls };
        }
        throw invalidStream();
    }

    if (protocol === 'openai_chat_completions') {
        let text = '';
        let finishReason: unknown = null;
        const pending = new Map<number, { id?: string; name?: string; arguments: string }>();
        for await (const frame of frames) {
            if (frame === '[DONE]') {
                if (finishReason !== 'stop' && finishReason !== 'tool_calls') throw invalidStream();
                if (pending.size > 0 && finishReason !== 'tool_calls') throw invalidStream();
                const calls = [...pending.entries()].sort(([a], [b]) => a - b).map(([, call]) => {
                    return { id: readString(call.id), name: readString(call.name), arguments: call.arguments };
                });
                return { calls, continueWith: [{ role: 'assistant', content: text || null, ...(calls.length ? {
                    tool_calls: calls.map(({ id, name, arguments: args }) => ({ id, type: 'function', function: { name, arguments: args } })),
                } : {}) }] };
            }
            const event = readJson(frame);
            if (event.error) throw invalidStream();
            const choice = Array.isArray(event.choices) ? record(event.choices[0]) : undefined;
            if (!choice) continue;
            finishReason = choice.finish_reason ?? finishReason;
            const delta = record(choice.delta);
            if (typeof delta?.content === 'string') {
                text += delta.content;
                publishText(delta.content);
            }
            if (!Array.isArray(delta?.tool_calls)) continue;
            for (const rawCall of delta.tool_calls) {
                const call = record(rawCall);
                const index = readIndex(call?.index);
                const entry = pending.get(index) ?? { arguments: '' };
                const fn = record(call?.function);
                if (typeof call?.id === 'string') entry.id = call.id;
                if (typeof fn?.name === 'string') entry.name = fn.name;
                if (typeof fn?.arguments === 'string') entry.arguments += fn.arguments;
                pending.set(index, entry);
            }
        }
        throw invalidStream();
    }

    const blocks = new Map<number, JsonObject>();
    const active = new Map<number, { block: JsonObject; args: string }>();
    let stopReason: unknown = null;
    for await (const frame of frames) {
        const event = readJson(frame);
        if (event.type === 'error') throw invalidStream();
        if (event.type === 'message_delta') stopReason = record(event.delta)?.stop_reason ?? stopReason;
        if (event.type === 'message_stop') {
            if (active.size || stopReason === 'max_tokens' || stopReason === 'refusal') throw invalidStream();
            const content = [...blocks.entries()].sort(([a], [b]) => a - b).map(([, block]) => block);
            const calls = content.filter(block => block.type === 'tool_use').map(block => ({
                id: readString(block.id), name: readString(block.name), arguments: JSON.stringify(block.input),
            }));
            return { continueWith: [{ role: 'assistant', content }], calls };
        }
        if (event.type === 'content_block_start') {
            const index = readIndex(event.index);
            const block = record(event.content_block);
            if (!block || active.has(index) || blocks.has(index)) throw invalidStream();
            active.set(index, { block, args: '' });
            if (block.type === 'text') publishText(readString(block.text));
        } else if (event.type === 'content_block_delta') {
            const entry = active.get(readIndex(event.index));
            const delta = record(event.delta);
            if (!entry || !delta) throw invalidStream();
            if (delta.type === 'text_delta') {
                const text = readString(delta.text);
                entry.block.text = readString(entry.block.text) + text;
                publishText(text);
            } else if (delta.type === 'input_json_delta') {
                entry.args += readString(delta.partial_json);
            } else if (delta.type === 'thinking_delta') {
                entry.block.thinking = readString(entry.block.thinking) + readString(delta.thinking);
            } else if (delta.type === 'signature_delta') {
                entry.block.signature = readString(delta.signature);
            }
        } else if (event.type === 'content_block_stop') {
            const index = readIndex(event.index);
            const entry = active.get(index);
            if (!entry) throw invalidStream();
            if (entry.args) entry.block.input = readJson(entry.args);
            blocks.set(index, entry.block);
            active.delete(index);
        }
    }
    throw invalidStream();
}

/** One conversation bound to an already admitted generation request. */
export function createBackgroundTaskStreaming(input: Readonly<{
    protocol: GenerationProtocol;
    tools: readonly BackgroundTaskTool[];
    post(body: JsonObject, signal: AbortSignal, withoutPicture?: JsonObject): Promise<Response>;
    redaction?: Pick<ProviderRedactionLease, 'createStreamingSanitizer' | 'redact'>;
}>): StreamBackgroundTaskTurn {
    const { protocol, redaction } = input;
    const tools = projectTools(protocol, input.tools);
    const history: JsonObject[] = [];
    let pendingTurn: { items: JsonObject[]; toolIds: Set<string> } | null = null;
    let sending = false;
    return async turn => {
        turn.signal.throwIfAborted();
        if (sending) throw invalidStream();
        if ('toolResults' in turn) {
            const ids = new Set(turn.toolResults.map(result => result.id));
            const expected = pendingTurn?.toolIds;
            if (!expected || ids.size !== turn.toolResults.length || ids.size !== expected.size
                || [...ids].some(id => !expected.has(id))) throw invalidStream();
        } else {
            // A new utterance supersedes a tool round left incomplete by barge-in.
            pendingTurn = null;
        }
        sending = true;
        try {
            const next = [...(pendingTurn?.items ?? []), ...projectTurnInput(protocol, turn)];
            // Images belong to this request only. Tool continuations and later turns replay text.
            const pictureQuestion = 'text' in turn && turn.images?.length
                ? projectPictureQuestion(protocol, turn.text, turn.images) : undefined;
            const body = (messages: JsonObject[]) => ({
                ...(protocol === 'openai_responses' ? { input: messages, store: false, include: ['reasoning.encrypted_content'] }
                    : { messages }),
                ...(tools.length ? { tools } : {}),
            });
            const withoutPicture = body([...history, ...next]);
            const response = pictureQuestion
                ? await input.post(body([...history, pictureQuestion]), turn.signal, withoutPicture)
                : await input.post(withoutPicture, turn.signal);
            const sanitizer = redaction?.createStreamingSanitizer();
            let text = '';
            const publish = (delta: string) => {
                if (!delta) return;
                text += delta;
                turn.onTextDelta?.(delta);
            };
            const round = await readRound(protocol, readEventData(response, turn.signal),
                delta => publish(sanitizer?.push(delta) ?? delta)).catch(error => {
                turn.signal.throwIfAborted();
                throw error;
            });
            publish(sanitizer?.flush() ?? '');
            turn.signal.throwIfAborted();
            const toolCalls = round.calls.map(call => {
                if (!call.id || !call.name || (redaction && (redaction.redact(call.id) !== call.id
                    || redaction.redact(call.name) !== call.name
                    || redaction.redact(call.arguments) !== call.arguments))) throw invalidStream();
                const args = readJson(call.arguments);
                if (redaction) {
                    const encoded = JSON.stringify(args);
                    if (redaction.redact(encoded) !== encoded) throw invalidStream();
                }
                return { id: call.id, name: call.name, args };
            });
            const ids = new Set(toolCalls.map(call => call.id));
            if (ids.size !== toolCalls.length || (!text.trim() && ids.size === 0)) throw invalidStream();
            const items = [...next, ...round.continueWith];
            if (ids.size) {
                pendingTurn = { items, toolIds: ids };
            } else {
                history.push(...items);
                pendingTurn = null;
            }
            return { text, toolCalls };
        } finally {
            sending = false;
        }
    };
}
