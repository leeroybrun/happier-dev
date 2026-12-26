import { createServer, type RequestListener } from 'node:http';
import { spawn } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { createDeferred } from '@/testkit/async/deferred';

import { createStreamingSpeechTextChunker } from '@happier-dev/protocol/voice/speechText';

import { bindBackgroundTaskBrokerRequest, bindBackgroundTaskGeneration, bindBackgroundTaskStreamingGeneration, bindManagedBackgroundTaskBrokerRequest } from './backgroundTaskRequest';
import { readProviderBrokerGenerationRouteV1 } from './requestPolicyV1';

vi.mock('node:child_process', { spy: true });

async function withUpstream(handler: RequestListener, test: (endpointUrl: string) => Promise<void>) {
    const server = createServer(handler);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        const address = server.address();
        if (!address || typeof address === 'string') throw new Error('Loopback address unavailable');
        await test(`http://127.0.0.1:${address.port}/v1`);
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
}

const sse = (value: object | '[DONE]') => `data: ${typeof value === 'string' ? value : JSON.stringify(value)}\r\n\r\n`;
const chat = (delta: object, finish_reason: string | null = null) => ({ choices: [{ index: 0, delta, finish_reason }] });
const claudeDelta = (index: number, delta: object) => ({ type: 'content_block_delta', index, delta });
const claudeStart = (index: number, content_block: object) => ({ type: 'content_block_start', index, content_block });
const call = { type: 'function_call', id: 'item_1', call_id: 'call_1', name: 'action_execute', arguments: '' };
const tool = { name: 'action_execute', description: 'Execute a voice tool', inputSchema: { type: 'object' } };
const picture = { kind: 'image', mimeType: 'image/png', base64: 'AQID' } as const;
const followUpInstruction = 'Report the actual tool outcome.';
const fixtures = [
    {
        protocol: 'openai-chat', path: '/v1/chat/completions',
        question: { messages: [{ role: 'user', content: [{ type: 'text', text: 'First turn' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,AQID' } }] }] },
        text: [chat({ content: 'Café is ready.' }), chat({ content: ' Next.' })],
        toolCall: [
            chat({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: tool.name, arguments: '{"value":' } }] }),
            chat({ tool_calls: [{ index: 0, function: { arguments: '42}' } }] }),
            chat({}, 'tool_calls'), '[DONE]',
        ],
        reply: [chat({ content: 'Done.' }, 'stop'), '[DONE]'],
        toolResult: { messages: expect.arrayContaining([
            { role: 'assistant', content: 'Café is ready. Next.', tool_calls: [{ id: 'call_1', type: 'function',
                function: { name: tool.name, arguments: '{"value":42}' } }] },
            { role: 'tool', tool_call_id: 'call_1', content: '{"ok":true}' },
            { role: 'user', content: followUpInstruction },
        ]) },
    },
    {
        protocol: 'openai-responses', path: '/v1/responses',
        question: { input: [{ role: 'user', content: [{ type: 'input_text', text: 'First turn' },
            { type: 'input_image', image_url: 'data:image/png;base64,AQID', detail: 'auto' }] }] },
        text: [{ type: 'response.output_text.delta', delta: 'Café is ready.' },
            { type: 'response.output_text.delta', delta: ' Next.' }],
        toolCall: [
            { type: 'response.output_item.added', output_index: 0, item: call },
            { type: 'response.function_call_arguments.delta', output_index: 0, item_id: call.id, delta: '{"value":' },
            { type: 'response.function_call_arguments.delta', output_index: 0, item_id: call.id, delta: '42}' },
            { type: 'response.output_item.done', output_index: 0, item: { ...call, arguments: '{"value":42}' } },
            { type: 'response.completed', response: { output: [{ ...call, arguments: '{"value":42}' }] } },
        ],
        reply: [{ type: 'response.output_text.delta', delta: 'Done.' },
            { type: 'response.completed', response: { output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] }] } }],
        toolResult: { store: false, input: expect.arrayContaining([
            { ...call, arguments: '{"value":42}' },
            { type: 'function_call_output', call_id: 'call_1', output: '{"ok":true}' },
            { role: 'user', content: followUpInstruction },
        ]) },
    },
    {
        protocol: 'anthropic', path: '/v1/messages',
        question: { messages: [{ role: 'user', content: [{ type: 'text', text: 'First turn' },
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AQID' } }] }] },
        text: [claudeStart(0, { type: 'text', text: '' }), claudeDelta(0, { type: 'text_delta', text: 'Café is ready.' }),
            claudeDelta(0, { type: 'text_delta', text: ' Next.' })],
        toolCall: [ { type: 'content_block_stop', index: 0 },
            claudeStart(1, { type: 'tool_use', id: 'call_1', name: tool.name, input: {} }),
            claudeDelta(1, { type: 'input_json_delta', partial_json: '{"value":' }),
            claudeDelta(1, { type: 'input_json_delta', partial_json: '42}' }),
            { type: 'content_block_stop', index: 1 }, { type: 'message_stop' } ],
        reply: [claudeStart(0, { type: 'text', text: 'Done.' }), { type: 'content_block_stop', index: 0 }, { type: 'message_stop' }],
        toolResult: { messages: expect.arrayContaining([
            { role: 'assistant', content: [{ type: 'text', text: 'Café is ready. Next.' },
                { type: 'tool_use', id: 'call_1', name: tool.name, input: { value: 42 } }] },
            { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1', content: '{"ok":true}' },
                { type: 'text', text: followUpInstruction }] },
        ]) },
    },
] as const;

describe('Broker streaming generation', () => {
    it.each(fixtures)('streams $protocol and continues with the correlated tool result', async fixture => {
        const requests: Array<{ path: string | undefined; credential: string | undefined }> = [];
        const bodies: unknown[] = [];
        const reply = createDeferred<void>();
        const speech: string[] = [];
        const chunks = createStreamingSpeechTextChunker();
        await withUpstream(async (req, res) => {
            requests.push({ path: req.url, credential: req.headers.authorization });
            const bytes: Buffer[] = [];
            for await (const chunk of req) bytes.push(chunk);
            bodies.push(JSON.parse(Buffer.concat(bytes).toString()));
            res.writeHead(200, { 'content-type': 'text/event-stream' });
            if (bodies.length === 1) {
                const textFrames = Buffer.from(fixture.text.map(sse).join(''));
                const split = textFrames.indexOf(Buffer.from('é')) + 1;
                res.write(textFrames.subarray(0, split));
                res.write(textFrames.subarray(split));
                await reply.promise;
                res.end(fixture.toolCall.map(sse).join(''));
            } else {
                res.end(fixture.reply.map(sse).join(''));
            }
        }, async endpointUrl => {
            const signal = new AbortController().signal;
            const credential = 'Bearer requester-fixture';
            const local = bindBackgroundTaskBrokerRequest({ endpointUrl, credentialHeader: 'authorization', credentialValue: credential });
            const request = fixture.protocol === 'openai-responses' ? bindManagedBackgroundTaskBrokerRequest({
                endpointUrl, signal,
                request: async input => {
                    const response = await local(input.pathAndQuery, { method: input.method, headers: input.headers,
                        body: Buffer.from(input.body ?? []), signal: input.signal });
                    return { ok: response.ok, status: response.status, statusText: response.statusText,
                        headers: Object.fromEntries(response.headers), body: response.body };
                },
            }) : local;
            const send = bindBackgroundTaskStreamingGeneration({
                route: readProviderBrokerGenerationRouteV1(fixture.protocol)!, request, modelId: 'selected-model', tools: [tool],
            });
            const pending = send({ text: 'First turn', images: [picture], signal, onTextDelta: delta => {
                speech.push(...chunks.push(delta));
            } });
            const settled = pending.then(() => 'stream ended', error => error);
            try {
                await Promise.race([
                    vi.waitFor(() => expect(speech).toEqual(['Café is ready.'])),
                    settled.then(outcome => { throw outcome; }),
                ]);
            } finally {
                reply.resolve();
            }
            const result = await pending;
            expect(result).toEqual({ text: 'Café is ready. Next.', toolCalls: [{ id: 'call_1', name: tool.name, args: { value: 42 } }] });
            await expect(send({ toolResults: [{ id: 'call_1', output: '{"ok":true}' }], followUpInstruction, signal }))
                .resolves.toEqual({ text: 'Done.', toolCalls: [] });
            await expect(send({ text: 'Next utterance', signal })).resolves.toEqual({ text: 'Done.', toolCalls: [] });
            expect(bodies[0]).toMatchObject({ model: 'selected-model', stream: true, tools: [expect.objectContaining({})] });
            expect(bodies[0]).toMatchObject(fixture.question);
            expect(bodies[1]).toMatchObject(fixture.toolResult);
            expect(JSON.stringify(bodies.slice(1))).not.toContain(picture.base64);
            const followUpBody = bodies[1] as { input?: unknown[]; messages?: unknown[] };
            if (fixture.protocol !== 'anthropic') {
                expect((followUpBody.input ?? followUpBody.messages)?.at(-1)).toEqual({ role: 'user', content: followUpInstruction });
            }
            expect(JSON.stringify(bodies[2])).toContain('First turn');
            expect(JSON.stringify(bodies[2])).toContain('Next utterance');
            expect(requests).toEqual(Array(3).fill({ path: fixture.path, credential }));
            expect(spawn).not.toHaveBeenCalled();
        });
    });

    it.each([
        { status: 400, withPicture: true, retry: true, retryStatus: 200 },
        { status: 415, withPicture: true, retry: true, retryStatus: 200 },
        { status: 422, withPicture: true, retry: true, retryStatus: 429 },
        { status: 400, withPicture: false, retry: false, retryStatus: 200 },
        { status: 429, withPicture: true, retry: false, retryStatus: 200 },
    ])('handles HTTP $status with picture=$withPicture and fallback status=$retryStatus', async ({ status, withPicture, retry, retryStatus }) => {
        const bodies: unknown[] = [];
        await withUpstream(async (req, res) => {
            const bytes: Buffer[] = [];
            for await (const chunk of req) bytes.push(chunk);
            bodies.push(JSON.parse(Buffer.concat(bytes).toString()));
            const statusCode = bodies.length === 1 ? status : retryStatus;
            if (statusCode === 200) {
                res.writeHead(200, { 'content-type': 'text/event-stream' });
                res.end(sse(chat({ content: 'I can answer the question.' }, 'stop')) + sse('[DONE]'));
            } else {
                res.writeHead(statusCode).end();
            }
        }, async endpointUrl => {
            const send = bindBackgroundTaskStreamingGeneration({
                route: readProviderBrokerGenerationRouteV1('openai-chat')!, modelId: 'selected-model', tools: [],
                request: bindBackgroundTaskBrokerRequest({ endpointUrl, credentialHeader: 'authorization', credentialValue: 'Bearer fixture' }),
            });
            const answer = send({ text: 'First turn', ...(withPicture ? { images: [picture] } : {}), signal: new AbortController().signal });
            if (retry && retryStatus === 200) {
                await expect(answer).resolves.toEqual({ text: 'I can answer the question.', toolCalls: [] });
            } else {
                const code = (retry ? retryStatus : status) === 429 ? 'provider_endpoint_rate_limited' : 'provider_probe_response_invalid';
                await expect(answer).rejects.toMatchObject({ code });
            }
            const textRequest = { messages: [{ role: 'user', content: 'First turn' }] };
            expect(bodies[0]).toMatchObject(withPicture ? fixtures[0].question : textRequest);
            expect(bodies).toHaveLength(retry ? 2 : 1);
            if (retry) expect(bodies[1]).toMatchObject(textRequest);
        });
    });

    it.each(['direct', 'runner'] as const)('closes the upstream body when barge-in aborts a pending %s SSE read', async placement => {
        const disconnected = createDeferred<void>();
        await withUpstream((_req, res) => {
            res.on('close', () => disconnected.resolve());
            res.writeHead(200, { 'content-type': 'text/event-stream' });
            res.write(sse(chat({ content: 'Speaking.' })));
        }, async endpointUrl => {
            const turn = new AbortController();
            const deltas: string[] = [];
            const binding = {
                route: readProviderBrokerGenerationRouteV1('openai-chat')!, modelId: 'selected-model',
                request: bindBackgroundTaskBrokerRequest({ endpointUrl, credentialHeader: 'authorization', credentialValue: 'Bearer requester-fixture' }),
            };
            const listener = placement === 'runner'
                ? await bindBackgroundTaskGeneration(binding).openStreamingEndpoint!(new AbortController().signal) : undefined;
            const send = bindBackgroundTaskStreamingGeneration({
                ...binding, tools: [], request: listener ? bindBackgroundTaskBrokerRequest(listener.endpoint) : binding.request,
            });
            const pending = send({ text: 'Interrupt me', signal: turn.signal, onTextDelta: delta => { deltas.push(delta); } });
            const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
            void rejected.catch(() => undefined);
            try {
                await vi.waitFor(() => expect(deltas).toEqual(['Speaking.']));
            } finally {
                turn.abort();
                try {
                    await rejected;
                    await disconnected.promise;
                } finally {
                    await listener?.cleanup();
                }
            }
        });
    });
});
