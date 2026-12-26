import { fetchWithCredentialRedirectRefusal } from '@happier-dev/cli-common/homeTarget';
import { readDecodedFetchResponseHeaders } from '@happier-dev/cli-common/plugins/http';
import { toManagedServiceResponse, type ManagedServiceRequest, type ManagedServiceResponse } from '@happier-dev/plugin-sdk/managed-services';
import { createProviderErrorV1, ProviderErrorV1Schema, type ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { buildProviderThinkingControlBody, isProviderThinkingSwitchValue, PROVIDER_REASONING_EFFORT_OPTION_ID } from '@happier-dev/protocol/providers/catalog/reasoningEffort';
import type { ProviderModelDescriptorV1 } from '@happier-dev/protocol/models/descriptor';
import type { AcpConfigOptionOverridesV1 } from '@happier-dev/protocol/sessions/metadata/metadataOverridesV1';

import { tryParseJsonRecord } from '@/utils/tryParseJsonRecord';
import { PROVIDER_BROKER_APPLICATION_CONTROL_HEADERS, ProviderBrokerApplicationFailureError,
    readTrustedProviderBrokerApplicationResponseFailure, type ProviderBrokerApplicationFailure } from './providerBrokerApplicationFailure';
import { createBackgroundTaskStreaming, type BackgroundTaskTool, type StreamBackgroundTaskTurn } from './backgroundTaskStreaming';
import { applyProviderBrokerGenerationEffortV1, readProviderBrokerGenerationWireProtocolV1, sanitizeProviderBrokerRequestV1, withProviderBrokerGenerationHeaderDefaultsV1, type readProviderBrokerGenerationRouteV1 } from './requestPolicyV1';
import { preserveBrokerSourceHealthFailure } from './sourceFailure';

type BackgroundTaskBrokerEndpoint = Readonly<{
    endpointUrl: string;
    credentialHeader: string;
    credentialValue: string;
}>;

export type BackgroundTaskBrokerRequest = (path: string, init: RequestInit) => Promise<Response>;

function backgroundTaskPath(endpointUrl: string, path: string): string {
    const base = new URL(endpointUrl).pathname.replace(/\/$/u, '');
    return base.endsWith('/v1') ? base + path.slice('/v1'.length) : base + path;
}

export function bindBackgroundTaskBrokerRequest(endpoint: BackgroundTaskBrokerEndpoint): BackgroundTaskBrokerRequest {
    return async (path, init) => {
        const url = new URL(endpoint.endpointUrl);
        url.pathname = backgroundTaskPath(endpoint.endpointUrl, path);
        const headers = new Headers(init.headers);
        headers.set(endpoint.credentialHeader, endpoint.credentialValue);
        return await fetchWithCredentialRedirectRefusal(url.href, { ...init, headers });
    };
}

/** Use admitted managed-service access without opening an Agent consumer listener. */
export function bindManagedBackgroundTaskBrokerRequest(input: Readonly<{
    endpointUrl: string;
    signal: AbortSignal;
    request(request: ManagedServiceRequest): Promise<ManagedServiceResponse>;
}>): BackgroundTaskBrokerRequest {
    return async (path, init) => {
        const signal = init.signal ? AbortSignal.any([input.signal, init.signal]) : input.signal;
        signal.throwIfAborted();
        const request = sanitizeProviderBrokerRequestV1({
            method: 'POST', pathAndQuery: backgroundTaskPath(input.endpointUrl, path),
            headers: Object.fromEntries(new Headers(init.headers)), body: Buffer.from(String(init.body)), signal,
        });
        if (!request) throw createProviderErrorV1('provider_incompatible_with_agent');
        const response = await input.request(request);
        const bodyForbidden = response.status === 204 || response.status === 205 || response.status === 304;
        if (bodyForbidden) await response.body?.cancel().catch(() => undefined);
        const headers = new Headers(response.headers);
        for (const header of PROVIDER_BROKER_APPLICATION_CONTROL_HEADERS) headers.delete(header);
        return toManagedServiceResponse({ status: response.status, statusText: '', body: bodyForbidden ? null : response.body,
            headers: Object.fromEntries(headers) });
    };
}

export type GenerateBackgroundTaskText = ((prompt: string, signal: AbortSignal) => Promise<string>) & Readonly<{
    imageDestination?: string;
    createStreaming?: (tools: readonly BackgroundTaskTool[]) => StreamBackgroundTaskTurn;
    openStreamingEndpoint?: (signal: AbortSignal) => Promise<Readonly<{
        endpoint: BackgroundTaskStreamingEndpoint;
        cleanup(): Promise<void>;
    }>>;
}>;

type BackgroundTaskGenerationRoute = NonNullable<ReturnType<typeof readProviderBrokerGenerationRouteV1>>;
type BackgroundTaskModelSettings = Readonly<{ maxTokens?: number | null; temperature?: number | null }>;

type BackgroundTaskGenerationBinding = Readonly<{
    route: BackgroundTaskGenerationRoute;
    modelId: string;
    imageInput?: NonNullable<ProviderModelDescriptorV1['capabilities']>['imageInput'];
    thinkingControl?: ProviderModelDescriptorV1['thinkingControl'];
    request: BackgroundTaskBrokerRequest;
    configOptions?: AcpConfigOptionOverridesV1;
    modelSettings?: BackgroundTaskModelSettings;
}>;

export type BackgroundTaskStreamingEndpoint = BackgroundTaskBrokerEndpoint
    & Pick<BackgroundTaskGenerationBinding, 'route' | 'modelId' | 'thinkingControl' | 'modelSettings'>;

export function bindBackgroundTaskGeneration(input: BackgroundTaskGenerationBinding & Readonly<{
    sanitize?(text: string): string;
    redaction?: Parameters<typeof createBackgroundTaskStreaming>[0]['redaction'];
}>): GenerateBackgroundTaskText {
    const post = bindGenerationRequest(input, false);
    const generate: GenerateBackgroundTaskText = async (prompt, signal) => {
        const body = input.route.kind === 'openai_responses' ? { input: prompt, store: false }
            : { messages: [{ role: 'user', content: prompt }] };
        const text = await readBackgroundTaskText(input.route, await post(body, signal), signal);
        return input.redaction?.redact(text) ?? input.sanitize?.(text) ?? text;
    };
    return Object.assign(generate, {
        ...(input.imageInput === 'supported' ? { imageDestination: input.modelId } : {}),
        createStreaming: (tools: readonly BackgroundTaskTool[]) => bindBackgroundTaskStreamingGeneration({ ...input, tools }),
        openStreamingEndpoint: (signal: AbortSignal) => openBackgroundTaskStreamingEndpoint(input, signal),
    });
}

/** Project an admitted generation request to its attached Session Runner.
 * The existing local consumer capability carries the stream without exporting upstream auth. */
async function openBackgroundTaskStreamingEndpoint(input: BackgroundTaskGenerationBinding, signal: AbortSignal) {
    const { startManagedProviderConsumerApplication } = await import('./managedProviderConsumerApplication');
    const credentialHeader = 'authorization';
    const consumer = await startManagedProviderConsumerApplication({
        signal,
        endpointUrl: 'http://127.0.0.1/v1',
        credentialTransport: {
            destination: { kind: 'httpHeader', name: credentialHeader, format: 'bearer' },
        },
        async request(request) {
            if (request.method !== 'POST' || request.pathAndQuery !== input.route.path) {
                return { ok: false, reasonCode: 'route_not_allowed' };
            }
            const body = request.body ? Buffer.from(request.body).toString('utf8') : '';
            if (tryParseJsonRecord(body)?.model !== input.modelId) {
                return { ok: false, reasonCode: 'model_not_allowed' };
            }
            const response = await input.request(input.route.path, {
                method: 'POST', headers: new Headers(request.headers), body, signal: request.signal,
            }).catch(error => {
                request.signal.throwIfAborted();
                preserveBrokerSourceHealthFailure(error);
                throw error;
            });
            const headers = readDecodedFetchResponseHeaders(response);
            const failure = await readTrustedProviderBrokerApplicationResponseFailure(response.status, headers, () => response.json());
            return failure ?? { ok: true, response: {
                ok: response.ok, status: response.status, statusText: response.statusText, headers, body: response.body,
            } };
        },
    });
    const endpoint: BackgroundTaskStreamingEndpoint = {
        endpointUrl: consumer.endpointUrl, credentialHeader, credentialValue: consumer.renderedCredential,
        route: input.route, modelId: input.modelId, thinkingControl: input.thinkingControl, modelSettings: input.modelSettings,
    };
    return { endpoint, cleanup: consumer.cleanup };
}

export function bindBackgroundTaskStreamingGeneration(input: BackgroundTaskGenerationBinding & Pick<
    Parameters<typeof createBackgroundTaskStreaming>[0], 'redaction'
> & Readonly<{ tools: readonly BackgroundTaskTool[] }>): StreamBackgroundTaskTurn {
    return createBackgroundTaskStreaming({
        protocol: input.route.kind,
        tools: input.tools,
        post: bindGenerationRequest(input, true),
        redaction: input.redaction,
    });
}

function record(value: unknown): Readonly<Record<string, unknown>> | undefined {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? value as Readonly<Record<string, unknown>> : undefined;
}

function textBlocks(content: unknown, type: string): string {
    if (!Array.isArray(content)) return '';
    return content.map(block => {
        const entry = record(block);
        return entry?.type === type && typeof entry.text === 'string' ? entry.text : '';
    }).join('');
}

function providerFailure(providerError: ProviderErrorV1): Error {
    const { code, failureCause } = providerError;
    return Object.assign(new Error(code), { code, details: { providerError }, ...(failureCause && { failureCause }) });
}

function brokerFailure(refusal: ProviderBrokerApplicationFailure): Error {
    const { reasonCode, failureCause } = refusal;
    const details = failureCause
        ? { ...refusal, providerError: createProviderErrorV1('provider_endpoint_unavailable', { failureCause }) }
        : refusal;
    return Object.assign(new Error(reasonCode), { code: reasonCode, details, ...(failureCause && { failureCause }) });
}

function bindGenerationRequest(input: BackgroundTaskGenerationBinding, stream: boolean) {
    const { route, modelId: model } = input;
    const { maxTokens: configuredLimit, temperature } = input.modelSettings ?? {};
    const maxTokens = typeof configuredLimit === 'number' && configuredLimit > 0 ? configuredLimit
        : route.backgroundTaskOutputTokenBudget;
    const tokenField = route.kind === 'openai_responses' ? 'max_output_tokens'
        : route.kind === 'openai_chat_completions' ? 'max_completion_tokens' : 'max_tokens';
    const common = { model, stream, ...(temperature == null ? {} : { temperature }),
        ...(maxTokens === undefined ? {} : { [tokenField]: maxTokens }) };
    const effort = input.configOptions?.overrides[PROVIDER_REASONING_EFFORT_OPTION_ID]?.value;
    const wireProtocol = isProviderThinkingSwitchValue(effort) ? readProviderBrokerGenerationWireProtocolV1(route.kind) : undefined;
    const headers = stream
        ? withProviderBrokerGenerationHeaderDefaultsV1({ method: 'POST', pathAndQuery: route.path },
            { 'content-type': 'application/json', accept: 'text/event-stream' })
        : { 'content-type': 'application/json' };
    const serialize = (generation: Record<string, unknown>) => {
        const body = { ...generation, ...common };
        if (isProviderThinkingSwitchValue(effort)) {
            const thinking = wireProtocol && buildProviderThinkingControlBody(input.thinkingControl, wireProtocol, effort);
            if (!thinking) throw providerFailure(createProviderErrorV1('provider_model_config_option_unsupported'));
            Object.assign(body, thinking);
        } else if (typeof effort === 'string') {
            applyProviderBrokerGenerationEffortV1(body, route.kind, effort);
        }
        return JSON.stringify(body);
    };
    return (generation: Record<string, unknown>, signal: AbortSignal, withoutPicture?: Record<string, unknown>) =>
        requestGeneration(input.request, route.path, {
            method: 'POST', headers: new Headers(headers), body: serialize(generation), signal,
        }, signal, withoutPicture && (() => serialize(withoutPicture)));
}

async function requestGeneration(
    request: BackgroundTaskBrokerRequest, path: string, init: RequestInit, signal: AbortSignal, withoutPicture?: () => string,
): Promise<Response> {
    let response: Response;
    try {
        response = await request(path, init);
    } catch (error) {
        signal.throwIfAborted();
        if (error instanceof ProviderBrokerApplicationFailureError) throw brokerFailure(error.failure);
        const providerError = ProviderErrorV1Schema.safeParse(error);
        throw providerFailure(providerError.success ? providerError.data : createProviderErrorV1('provider_endpoint_unavailable'));
    }
    if (!response.ok) {
        const refusal = await readTrustedProviderBrokerApplicationResponseFailure(response.status,
            Object.fromEntries(response.headers), () => response.json());
        await response.body?.cancel().catch(() => undefined);
        signal.throwIfAborted();
        if (refusal) throw brokerFailure(refusal);
        if (withoutPicture && (response.status === 400 || response.status === 415 || response.status === 422)) {
            return requestGeneration(request, path, { ...init, body: withoutPicture() }, signal);
        }
        const code = response.status === 429 ? 'provider_endpoint_rate_limited'
            : response.status === 401 || response.status === 403 ? 'provider_endpoint_unauthorized'
                : response.status >= 500 ? 'provider_endpoint_unavailable' : 'provider_probe_response_invalid';
        throw providerFailure(createProviderErrorV1(code));
    }
    return response;
}

async function readBackgroundTaskText(route: BackgroundTaskGenerationRoute, response: Response, signal: AbortSignal): Promise<string> {
    const output = record(await response.json().catch(() => undefined));
    signal.throwIfAborted();
    let text = '';
    if (route.kind === 'openai_responses' && output?.status === 'completed' && Array.isArray(output.output)) {
        text = output.output.map(item => {
            const message = record(item);
            return message?.type === 'message' ? textBlocks(message.content, 'output_text') : '';
        }).join('');
    } else if (route.kind === 'openai_chat_completions' && Array.isArray(output?.choices)) {
        const content = record(record(output.choices[0])?.message)?.content;
        if (typeof content === 'string') text = content;
    } else if (route.kind === 'anthropic_messages') {
        text = textBlocks(output?.content, 'text');
    }
    if (!text.trim()) throw providerFailure(createProviderErrorV1('provider_probe_response_invalid'));
    return text;
}
