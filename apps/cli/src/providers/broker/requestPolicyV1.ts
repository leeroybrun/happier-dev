import { readProviderRequestFallbackModelIdsV1 } from '@happier-dev/protocol/providers/requestRoutingV1';
import type { TeamCredentialRequestModelCatalog } from './teamCredentialModelCatalog';
import {
    isProviderThinkingSwitchValue, readProviderChatThinkingSwitch, readProviderOpenAiRequestReasoning,
    REASONING_EFFORT_NOT_ALLOWED,
} from '@happier-dev/protocol/providers/catalog/reasoningEffort';
import type { ManagedServiceRequest } from '@happier-dev/plugin-sdk/managed-services';
import type { MachineProvisionerNativeCredentialBindingV1 } from '@happier-dev/plugin-sdk/machine-provisioners';
import {
    normalizeProviderEndpointUrlSyntax,
    normalizeProviderOriginRelativePathSyntax,
    projectAnthropicNativeBasePath,
} from '@happier-dev/protocol/providers/safety/url';
import { normalizeProviderPublicHeaders } from '@happier-dev/protocol/providers/credential-headers';
import { TeamCredentialRequestPolicyV1Schema } from '@happier-dev/protocol/teams/credentials/resourceV1';
import type { TeamCredentialRequestPolicyV1, TeamCredentialRequestProtocolKindV1 } from '@happier-dev/protocol/teams';

export type TeamCredentialRequestPolicyFailureCodeV1 =
    | 'request_malformed'
    | 'route_not_allowed'
    | 'model_not_allowed'
    | typeof REASONING_EFFORT_NOT_ALLOWED
    | 'request_constraint_unsupported';

export type TeamCredentialRequestPolicyEvaluationV1 =
    | Readonly<{
        ok: true;
        request: ManagedServiceRequest;
        generation: boolean;
        routeKind: TeamCredentialRequestProtocolKindV1;
        modelId: string;
        reasoningEffort: string | null;
    }>
    | Readonly<{ ok: false; reasonCode: TeamCredentialRequestPolicyFailureCodeV1 }>;

// providerBrokerRequestHandler, externalRequestPolicy, managed Provider consumer
// application and nativeCredentialComposer share this admitted external-wire
// policy. Route/header spellings are protocol/security facts, not vendor or
// Agent membership and not a second connected-account selection authority.
type JsonObject = Record<string, unknown>;

const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/u;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/u;
const OBJECT_KEY_POISON_HEADER_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const STRIPPED_REQUEST_HEADERS = new Set([
    'api-key',
    'authorization',
    'connection',
    'content-length',
    'cookie',
    'host',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'set-cookie',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
    'x-api-key',
]);

function isObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readPositiveInteger(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function parseBody(request: ManagedServiceRequest): JsonObject | null {
    if (request.method !== 'POST' || !request.body) return null;
    try {
        const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(request.body));
        return isObject(value) ? value : null;
    } catch {
        return null;
    }
}

function normalizeHeaderName(rawName: string): string | null {
    if (rawName.trim() !== rawName
        || rawName.length === 0
        || !HEADER_NAME_PATTERN.test(rawName)) return null;
    const normalized = rawName.toLowerCase();
    return OBJECT_KEY_POISON_HEADER_NAMES.has(normalized) ? null : normalized;
}

/**
 * Normalizes the exact request that a broker may admit or forward. Personal
 * and Team consumers share this owner, including Connection-nominated header
 * removal, before strict managed-service transport validation.
 */
export function sanitizeProviderBrokerRequestV1(request: ManagedServiceRequest): ManagedServiceRequest | null {
    let pathAndQuery: string;
    try {
        pathAndQuery = normalizeProviderOriginRelativePathSyntax(request.pathAndQuery, { allowQuery: true });
    } catch {
        return null;
    }

    const entries = Object.entries(request.headers ?? {});
    const normalized = new Map<string, string>();
    for (const [rawName, value] of entries) {
        const name = normalizeHeaderName(rawName);
        if (name === null
            || normalized.has(name)
            || typeof value !== 'string'
            || CONTROL_CHARACTER_PATTERN.test(value)) return null;
        normalized.set(name, value);
    }

    const connectionValue = normalized.get('connection');
    const connectionNominated = new Set<string>();
    if (connectionValue !== undefined) {
        const tokens = connectionValue.split(',').map((token) => token.trim());
        if (tokens.length === 0 || tokens.some((token) => token.length === 0)) return null;
        for (const token of tokens) {
            const name = normalizeHeaderName(token);
            if (name === null) return null;
            connectionNominated.add(name);
        }
    }

    const headers: Record<string, string> = {};
    for (const [name, value] of normalized) {
        if (STRIPPED_REQUEST_HEADERS.has(name)
            || connectionNominated.has(name)
            || name === 'forwarded'
            || name.startsWith('x-forwarded-')
            || name.startsWith('x-happier-')) continue;
        headers[name] = value;
    }
    try {
        const publicHeaders = normalizeProviderPublicHeaders(headers);
        return {
            ...request,
            pathAndQuery,
            headers: Object.keys(publicHeaders).length > 0 ? publicHeaders : undefined,
        };
    } catch {
        return null;
    }
}

type RequestRoute = Readonly<{
    kind: TeamCredentialRequestProtocolKindV1;
    generation: boolean;
    brokerPath?: string;
    wireProtocol: string;
    backgroundTaskOutputTokenBudget?: number;
    native?: Readonly<{ path: string; method: 'GET' | 'POST' }>;
}>;

// Native paths are Agent base-URL append contracts, not origin-relative probe
// paths. Codex rust-v0.162.1: codex-client/src/provider.rs and codex-api/src/
// endpoint/{responses,models}.rs. Compaction uses the same Responses stream;
// our ordinary Codex adapter disables WebSockets. Claude Code 2.1.310's bundled
// SDK appends /v1/messages and /v1/messages/count_tokens to ANTHROPIC_BASE_URL.
const REQUEST_ROUTES: readonly RequestRoute[] = [
    { kind: 'openai_responses', generation: true, brokerPath: '/v1/responses', wireProtocol: 'openai-responses',
        native: { path: '/responses', method: 'POST' } },
    { kind: 'openai_chat_completions', generation: true, brokerPath: '/v1/chat/completions', wireProtocol: 'openai-chat' },
    { kind: 'anthropic_messages', generation: true, brokerPath: '/v1/messages', wireProtocol: 'anthropic',
        backgroundTaskOutputTokenBudget: 4096,
        native: { path: '/v1/messages', method: 'POST' } },
    { kind: 'anthropic_messages', generation: false, brokerPath: '/v1/messages/count_tokens', wireProtocol: 'anthropic',
        native: { path: '/v1/messages/count_tokens', method: 'POST' } },
    { kind: 'openai_responses', generation: false, wireProtocol: 'openai-responses',
        native: { path: '/models', method: 'GET' } },
];

export function readProviderBrokerGenerationRouteV1(protocol: string): Readonly<{
    kind: TeamCredentialRequestProtocolKindV1;
    path: string;
    backgroundTaskOutputTokenBudget?: number;
}> | null {
    const route = REQUEST_ROUTES.find(route => route.generation && route.wireProtocol === protocol);
    if (!route?.brokerPath) return null;
    return { kind: route.kind, path: route.brokerPath, backgroundTaskOutputTokenBudget: route.backgroundTaskOutputTokenBudget };
}

export function readProviderBrokerGenerationWireProtocolV1(kind: TeamCredentialRequestProtocolKindV1): string | undefined {
    return REQUEST_ROUTES.find(route => route.generation && route.kind === kind)?.wireProtocol;
}

/** Exact native rules from an already source-admitted endpoint. Syntax checks
 * do not grant endpoint/DNS authority; the Provider source owner still does. */
export function projectTeamCredentialNativeRequestMatchesV1(input: Readonly<{
    protocol: string;
    normalizedUrl: string;
}>): MachineProvisionerNativeCredentialBindingV1['requests'] | null {
    try {
        const endpoint = normalizeProviderEndpointUrlSyntax(input.normalizedUrl, { allowQuery: false });
        if (endpoint.protocol !== 'https:' || endpoint.normalizedUrl !== input.normalizedUrl) return null;
        const pathname = new URL(endpoint.normalizedUrl).pathname;
        const nativeBase = input.protocol === 'anthropic' ? projectAnthropicNativeBasePath(pathname) : pathname;
        const basePath = nativeBase.replace(/\/$/u, '');
        const requests = REQUEST_ROUTES.flatMap(route => route.native && route.wireProtocol === input.protocol
            ? [{ path: normalizeProviderOriginRelativePathSyntax(`${basePath}${route.native.path}`), methods: [route.native.method] }]
            : []);
        return requests.length ? requests : null;
    } catch { return null; }
}

/** Canonical closed managed-inference route classifier shared by policy and
 * composition; callers must not infer a protocol from an open `/v1/*` prefix. */
export function classifyTeamCredentialRequestRouteV1(pathAndQuery: string): Readonly<{
    kind: TeamCredentialRequestProtocolKindV1;
    generation: boolean;
}> | null {
    const path = pathAndQuery.split('?', 1)[0];
    const route = REQUEST_ROUTES.find(route => route.brokerPath === path);
    return route ? { kind: route.kind, generation: route.generation } : null;
}

/** The selected endpoint's headers take precedence over protocol defaults. */
export function withProviderBrokerGenerationHeaderDefaultsV1(request: Pick<ManagedServiceRequest, 'method' | 'pathAndQuery'>,
    headers: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
    if (request.method !== 'POST' || headers['anthropic-version']) return headers;
    const route = classifyTeamCredentialRequestRouteV1(request.pathAndQuery);
    return route?.generation && route.kind === 'anthropic_messages'
        ? { ...headers, 'anthropic-version': '2023-06-01' }
        : headers;
}

function configuredEffort(
    policy: NonNullable<TeamCredentialRequestPolicyV1['reasoningEffort']>,
    value: unknown,
): Readonly<{ ok: true; value: string }> | Readonly<{ ok: false; reasonCode: TeamCredentialRequestPolicyFailureCodeV1 }> {
    if (value !== undefined && typeof value !== 'string') return { ok: false, reasonCode: 'request_malformed' };
    const effort = value ?? policy.defaultValue;
    if (!policy.allowedValues.includes(effort)) {
        return { ok: false, reasonCode: REASONING_EFFORT_NOT_ALLOWED };
    }
    return { ok: true, value: effort };
}

export function applyProviderBrokerGenerationEffortV1(body: JsonObject, route: TeamCredentialRequestProtocolKindV1, effort: string): void {
    if (route === 'openai_responses') {
        body.reasoning = { ...(isObject(body.reasoning) ? body.reasoning : {}), effort };
    } else if (route === 'openai_chat_completions') {
        body.reasoning_effort = effort;
    } else {
        body.output_config = { ...(isObject(body.output_config) ? body.output_config : {}), effort };
    }
}

/**
 * The sole Team-credential request-policy parser/evaluator. It parses only the
 * fixed managed inference routes, preserves unrelated Provider fields, and
 * returns the exact body that may be forwarded after Home admission.
 */
export function evaluateTeamCredentialRequestPolicyV1(input: Readonly<{
    policy: TeamCredentialRequestPolicyV1;
    request: ManagedServiceRequest;
    resolveModel?: TeamCredentialRequestModelCatalog['resolveModel'];
    pinnedModelId?: string;
}>): TeamCredentialRequestPolicyEvaluationV1 {
    const parsedPolicy = TeamCredentialRequestPolicyV1Schema.safeParse(input.policy);
    if (!parsedPolicy.success) return { ok: false, reasonCode: 'request_constraint_unsupported' };
    const request = sanitizeProviderBrokerRequestV1(input.request);
    if (!request) return { ok: false, reasonCode: 'request_malformed' };
    const route = classifyTeamCredentialRequestRouteV1(request.pathAndQuery);
    if (!route) return { ok: false, reasonCode: 'route_not_allowed' };
    if (parsedPolicy.data.allowedProtocolKinds && !parsedPolicy.data.allowedProtocolKinds.includes(route.kind)) {
        return { ok: false, reasonCode: 'route_not_allowed' };
    }
    const body = parseBody(request);
    if (!body || typeof body.model !== 'string' || body.model.trim() !== body.model || body.model.length === 0) {
        return { ok: false, reasonCode: 'request_malformed' };
    }
    const requestedModelId = body.model;
    const selectedModel = input.resolveModel?.(requestedModelId);
    const canonicalModelId = input.resolveModel ? selectedModel?.id : requestedModelId;
    if (!canonicalModelId) return { ok: false, reasonCode: 'model_not_allowed' };
    const allowsModel = (modelId: string) =>
        parsedPolicy.data.allowedModelIds === null || parsedPolicy.data.allowedModelIds.includes(modelId);
    if (!allowsModel(canonicalModelId)) return { ok: false, reasonCode: 'model_not_allowed' };

    if (route.generation && route.kind !== 'anthropic_messages') {
        const fallbackModelIds = readProviderRequestFallbackModelIdsV1(body);
        if (fallbackModelIds === null) return { ok: false, reasonCode: 'request_malformed' };
        for (const id of fallbackModelIds) {
            const canonicalId = input.resolveModel ? input.resolveModel(id)?.id : id;
            if (!canonicalId || !allowsModel(canonicalId)
                || (input.pinnedModelId !== undefined && canonicalId !== input.pinnedModelId)) {
                return { ok: false, reasonCode: 'model_not_allowed' };
            }
        }
    }
    const reasoningPolicy = parsedPolicy.data.reasoningEffort;
    if (!route.generation || !reasoningPolicy) {
        return {
            ok: true,
            request: { ...request, body: new TextEncoder().encode(JSON.stringify(body)) },
            generation: route.generation,
            routeKind: route.kind,
            modelId: canonicalModelId,
            reasoningEffort: null,
        };
    }

    const chatThinking = route.kind === 'openai_chat_completions' && selectedModel?.thinkingControl === 'thinking-type'
        ? readProviderChatThinkingSwitch(body) : undefined;
    let effort: ReturnType<typeof configuredEffort>;
    let preserveWireEffort = false;
    if (route.kind !== 'anthropic_messages') {
        const chat = route.kind === 'openai_chat_completions';
        if (body.reasoning !== undefined && !isObject(body.reasoning)) {
            return { ok: false, reasonCode: 'request_malformed' };
        }
        const nested = readProviderOpenAiRequestReasoning(body);
        if (nested === null) return { ok: false, reasonCode: 'request_malformed' };
        const flatEffort = chat ? body.reasoning_effort : undefined;
        const modes = [chatThinking, flatEffort, nested.effort].filter(value => value !== undefined);
        if (modes.length > 1 || nested.conflicting) return { ok: false, reasonCode: 'request_malformed' };
        if (nested.hasBudget) return { ok: false, reasonCode: 'request_constraint_unsupported' };
        const requestedEffort = chatThinking ?? (nested.effort === undefined ? flatEffort : nested.effort);
        effort = configuredEffort(reasoningPolicy, requestedEffort);
        if (!effort.ok) return effort;
        if (requestedEffort === undefined && isProviderThinkingSwitchValue(effort.value)) {
            return { ok: false, reasonCode: 'request_constraint_unsupported' };
        }
        preserveWireEffort = chatThinking !== undefined || nested.effort !== undefined;
        if (chat && body.max_tokens !== undefined && body.max_completion_tokens !== undefined) {
            return { ok: false, reasonCode: 'request_malformed' };
        }
        const outputField = chat
            ? body.max_tokens === undefined ? 'max_completion_tokens' : 'max_tokens'
            : 'max_output_tokens';
        const output = body[outputField];
        if (output !== undefined && readPositiveInteger(output) === null) {
            return { ok: false, reasonCode: 'request_malformed' };
        }
    } else {
        if (body.output_config !== undefined && !isObject(body.output_config)) return { ok: false, reasonCode: 'request_malformed' };
        const outputConfig = body.output_config as JsonObject | undefined;
        effort = configuredEffort(reasoningPolicy, outputConfig?.effort);
        if (!effort.ok) return effort;
        if (readPositiveInteger(body.max_tokens) === null) return { ok: false, reasonCode: 'request_malformed' };
    }

    if (!preserveWireEffort && isProviderThinkingSwitchValue(effort.value)) {
        return { ok: false, reasonCode: 'request_constraint_unsupported' };
    }
    if (!preserveWireEffort) applyProviderBrokerGenerationEffortV1(body, route.kind, effort.value);
    return {
        ok: true,
        request: {
            ...request,
            body: new TextEncoder().encode(JSON.stringify(body)),
        },
        generation: route.generation,
        routeKind: route.kind,
        modelId: canonicalModelId,
        reasoningEffort: effort.value,
    };
}
