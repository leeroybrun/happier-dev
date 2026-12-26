import type { Message } from "../messages/messageTypes.js";
import type { AgentState } from "../state/agentState.js";
import { isRequestInterruptedPlaceholder } from "./requestInterruptedPlaceholder.js";
import { isAgentStateRequestCoveredByCompletedRequests, type AgentStateRequestCoverageOptions } from '@happier-dev/agents/runtime/agent-state-request-coverage';
import { SessionPublicCompletedRequestV1Schema } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { isSessionActionConfirmationRequest } from '@happier-dev/protocol/sessions/metadata/sessionActionConfirmationsV1';
import { resolvePendingRequestAttentionReasonV1 } from '@happier-dev/protocol/sessions/personal/attention';
import { isStructuredAgentQuestion, resolveAgentRequestKind } from '@happier-dev/protocol/activity/agentRequestSummary';
import type { AgentRequestKind, SessionActionConfirmationsV1, SessionStatusResult } from '@happier-dev/protocol';
import { ResolvedMcpToolIdentityV1Schema, type ResolvedMcpToolIdentityV1 } from '@happier-dev/protocol/mcp/servers/tools/mcpToolIdentityV1';
import { SessionQuestionContextV1Schema, SessionQuestionHandlerV1Schema, type SessionQuestionContextV1, type SessionQuestionHandlerV1 } from '@happier-dev/protocol/sessions/permissions/v1';
import type { NativePermissionChoicesV1, NativePermissionChoiceAvailabilityV1 } from '@happier-dev/protocol/sessions/permissions/respondRpcParamsV1';
import { evaluatePermissionResponseAuthorityV1 } from '@happier-dev/agents/permissions';
import type { SessionTurnsProjectionV1 } from '@happier-dev/protocol/sessions/turns/sessionTurnV1';
import type { SessionTurnLifecycleStatusV1 } from '@happier-dev/protocol/sessions/turns/sessionTurnLifecycleStatusV1';

export type PendingRequestFacts = Readonly<{
    sessionId: string;
    active: boolean;
    archivedAt?: number | null;
    sessionTurns?: SessionTurnsProjectionV1 | null;
    latestTurnId?: string | null;
    latestTurnStatus?: SessionTurnLifecycleStatusV1 | null;
    agentState: AgentState | null;
    permissionRelationship?: 'owner' | 'sharedApprover' | null;
    permissionOwnerLabel?: string;
    requestCoverage?: AgentStateRequestCoverageOptions;
    actionConfirmations: SessionActionConfirmationsV1 | null;
    presentationCompletedRequests: Readonly<Record<string, unknown>> | null;
    projected: Readonly<{
        permissionCount: number | null;
        userActionCount: number | null;
        observedAt: number | null;
        /** Existing session freshness fallback when the projection has no request timestamp. */
        referenceAt?: number | null;
    }> | null;
}>;

export type SessionPendingRequest = Readonly<{
    nativeChoices?: NativePermissionChoicesV1;
    nativeChoiceAvailability?: readonly NativePermissionChoiceAvailabilityV1[];
    permissionOwnerLabel?: string;
    id: string;
    turnId?: string;
    source?: string;
    questionV1?: SessionQuestionContextV1;
    currentHandler?: SessionQuestionHandlerV1;
    responseTarget?: SessionActionConfirmationsV1['requests'][string]['responseTarget'];
    tool: string;
    kind: AgentRequestKind;
    arguments: unknown;
    createdAt: number | null;
    permissionSuggestions?: unknown;
    mcpTool?: ResolvedMcpToolIdentityV1;
}>;

/** Status projects opened pending content, including native operands before transcript publication. */
export function projectSessionStatusPendingRequestsV1(
    requests: readonly SessionPendingRequest[],
): NonNullable<SessionStatusResult['pendingRequests']> {
    return requests.map(request => ({
        requestId: request.id,
        ...(request.turnId ? { turnId: request.turnId } : {}),
        kind: request.kind,
        tool: request.tool,
        ...(request.arguments !== undefined ? { arguments: request.arguments } : {}),
        ...(request.nativeChoices ? { nativeChoices: {
            ...request.nativeChoices,
            choices: request.nativeChoices.choices.map(choice => ({ ...choice, response: { ...choice.response } })),
        } } : {}),
        ...(request.nativeChoiceAvailability ? { nativeChoiceAvailability: [...request.nativeChoiceAvailability] } : {}),
        ...(request.permissionOwnerLabel ? { permissionOwnerLabel: request.permissionOwnerLabel } : {}),
    }));
}

function projectNativeChoiceAvailability(request: SessionPendingRequest, facts: PendingRequestFacts): SessionPendingRequest {
    if (!request.nativeChoices) return request;
    const hostAvailability = new Map(request.nativeChoiceAvailability?.map(value => [value.choiceId, value]));
    return { ...request, ...(facts.permissionOwnerLabel ? { permissionOwnerLabel: facts.permissionOwnerLabel } : {}),
        nativeChoiceAvailability: request.nativeChoices.choices.map(choice => {
            const host = hostAvailability.get(choice.id);
            // Host policy refusals survive; a host allow still needs this viewer's authority.
            if (host?.allowed === false) return host;
            return { choiceId: choice.id,
                ...evaluatePermissionResponseAuthorityV1({ response: choice.response, nativeScope: choice.scope,
                    relationship: facts.permissionRelationship }),
            };
        }) };
}

/** Request age never falls back to session activity; unknown dates follow known dates. */
export function comparePendingRequestsByAge(
    left: Pick<SessionPendingRequest, 'id' | 'createdAt'>,
    right: Pick<SessionPendingRequest, 'id' | 'createdAt'>,
): number {
    if (left.createdAt !== right.createdAt) {
        if (left.createdAt === null) return 1;
        if (right.createdAt === null) return -1;
        return left.createdAt - right.createdAt;
    }
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

export function selectOldestPendingRequest<T extends Pick<SessionPendingRequest, 'id' | 'createdAt'>>(
    requests: readonly T[],
): T | null {
    let oldest: T | null = null;
    for (const request of requests) {
        if (oldest === null || comparePendingRequestsByAge(request, oldest) < 0) oldest = request;
    }
    return oldest;
}

export type PendingRequestFlags = Readonly<{
    hasPendingPermissionRequests: boolean;
    hasPendingUserActionRequests: boolean;
}>;

export type SessionPendingRequestLists = Readonly<{
    permissionRequests: readonly SessionPendingRequest[];
    userActionRequests: readonly SessionPendingRequest[];
}>;

export type TranscriptRequestState =
    | Readonly<{
        status: 'pending';
        request: SessionPendingRequest;
        createdAt: number;
        transcriptOnly?: true;
    }>
    | Readonly<{
        status: 'terminal';
        createdAt: number;
        terminalKind: 'hard' | 'soft_interrupted';
    }>;

/**
 * Single-use memo shared by the pending-request derivations of one caller
 * (e.g. one facts-list renderable build) so the transcript is walked at most
 * once per derivation pass. Callers holding an incrementally-maintained
 * aggregate (see `transcriptRenderableAggregate.ts`) pre-fill `states` so the
 * transcript is not walked at all.
 */
export type TranscriptRequestStatesCache = {
    states?: Map<string, TranscriptRequestState>;
};

const EMPTY_PENDING_REQUEST_FLAGS: PendingRequestFlags = {
    hasPendingPermissionRequests: false,
    hasPendingUserActionRequests: false,
};

function getRequestPermissionSuggestions(req: unknown): unknown[] | null {
    if (!req || typeof req !== 'object') return null;
    const suggestions = (req as { permissionSuggestions?: unknown }).permissionSuggestions;
    if (!Array.isArray(suggestions) || suggestions.length === 0) return null;
    return suggestions as unknown[];
}

function mergePendingRequestMetadata(
    preferred: SessionPendingRequest,
    secondary: SessionPendingRequest,
): SessionPendingRequest {
    return {
        ...preferred,
        ...(secondary.nativeChoices ?? preferred.nativeChoices ? { nativeChoices: secondary.nativeChoices ?? preferred.nativeChoices } : {}),
        ...(secondary.nativeChoiceAvailability ?? preferred.nativeChoiceAvailability ? { nativeChoiceAvailability: secondary.nativeChoiceAvailability ?? preferred.nativeChoiceAvailability } : {}),
        ...(preferred.questionV1 ?? secondary.questionV1 ? { questionV1: preferred.questionV1 ?? secondary.questionV1 } : {}),
        // AgentState is the current-handler authority, even beside a retained transcript row.
        ...(secondary.currentHandler ?? preferred.currentHandler ? { currentHandler: secondary.currentHandler ?? preferred.currentHandler } : {}),
        ...(preferred.mcpTool ?? secondary.mcpTool ? { mcpTool: preferred.mcpTool ?? secondary.mcpTool } : {}),
        ...(preferred.responseTarget ?? secondary.responseTarget
            ? { responseTarget: preferred.responseTarget ?? secondary.responseTarget }
            : {}),
        ...(preferred.turnId
            ? { turnId: preferred.turnId }
            : secondary.turnId
                ? { turnId: secondary.turnId }
                : {}),
        ...(preferred.source
            ? { source: preferred.source }
            : secondary.source
                ? { source: secondary.source }
                : {}),
        arguments: typeof preferred.arguments !== 'undefined' ? preferred.arguments : secondary.arguments,
        // An answer names the question by the time AgentState holds; a transcript row is written later.
        createdAt: secondary.createdAt ?? preferred.createdAt,
        ...(preferred.permissionSuggestions
            ? { permissionSuggestions: preferred.permissionSuggestions }
            : secondary.permissionSuggestions
                ? { permissionSuggestions: secondary.permissionSuggestions }
                : {}),
    };
}

function isPendingRequestCoveredByCompleted(
    completedRequests: Record<string, unknown> | null | undefined,
    requestId: string,
    createdAt: number | null,
    request?: unknown,
    requestCoverage?: AgentStateRequestCoverageOptions,
): boolean {
    if (isAgentStateRequestCoveredByCompletedRequests({
        requestId,
        request: request ?? { createdAt: createdAt ?? 0 },
        completedRequests,
        options: requestCoverage,
    })) {
        return true;
    }

    const publicCompletion = SessionPublicCompletedRequestV1Schema.safeParse(
        completedRequests?.[requestId],
    );
    if (!publicCompletion.success || createdAt === null) return false;
    const requestRecord = request && typeof request === 'object' && !Array.isArray(request)
        ? request as Record<string, unknown>
        : {};
    const requestTool = typeof requestRecord.tool === 'string' ? requestRecord.tool : null;
    const requestKind = typeof requestRecord.kind === 'string' ? requestRecord.kind : null;
    return publicCompletion.data.createdAt === createdAt
        && publicCompletion.data.completedAt >= createdAt
        && requestTool === publicCompletion.data.tool
        && (
            requestKind === null
            || publicCompletion.data.kind === undefined
            || requestKind === publicCompletion.data.kind
        );
}

/**
 * Canonical transcript request-state merge. Given the state currently held for
 * a request id and a newly observed state, returns the state that wins.
 * Shared by the full transcript fold below and by the incremental aggregate
 * maintenance in `sync/domains/messages/transcriptRenderableAggregate.ts`.
 */
export function mergeTranscriptRequestState(
    previousState: TranscriptRequestState | undefined,
    nextState: TranscriptRequestState,
): TranscriptRequestState {
    if (!previousState) {
        return nextState;
    }

    if (nextState.status === 'terminal') {
        if (
            previousState.status !== 'terminal'
            || nextState.createdAt > previousState.createdAt
            || (
                nextState.createdAt === previousState.createdAt
                && nextState.terminalKind === 'hard'
                && previousState.terminalKind !== 'hard'
            )
        ) {
            return nextState;
        }
        return previousState;
    }

    if (previousState.status === 'terminal') {
        return nextState.createdAt > previousState.createdAt ? nextState : previousState;
    }

    return nextState.createdAt >= previousState.createdAt ? nextState : previousState;
}

function updateTranscriptRequestState(
    states: Map<string, TranscriptRequestState>,
    requestId: string,
    nextState: TranscriptRequestState,
): void {
    states.set(requestId, mergeTranscriptRequestState(states.get(requestId), nextState));
}

export function collectTranscriptRequestStates(
    messages: ReadonlyArray<Message> | null | undefined,
    completedRequests: Record<string, unknown> | null | undefined,
    states: Map<string, TranscriptRequestState>,
    requestCoverage?: AgentStateRequestCoverageOptions,
): void {
    if (!Array.isArray(messages) || messages.length === 0) return;

    for (const message of messages) {
        if (!message || message.kind !== 'tool-call') continue;

        const permission = message.tool?.permission;
        const requestId = typeof permission?.id === 'string'
            ? permission.id.trim()
            : typeof message.tool?.id === 'string'
                ? message.tool.id.trim()
                : '';
        const toolName = typeof message.tool?.name === 'string' ? message.tool.name.trim() : '';
        const createdAt = typeof message.createdAt === 'number' ? message.createdAt : 0;
        const permissionStatus = typeof permission?.status === 'string' ? permission.status : null;
        const transcriptOnly = permission == null && message.tool.state === 'running'
            && !message.tool.endedWithSession && isStructuredAgentQuestion({ toolName });
        const turnId = permission?.turnId ?? (transcriptOnly ? message.meta?.runtimeTurnId ?? undefined : undefined);

        if (requestId && toolName && (permissionStatus || transcriptOnly)) {
            if (
                (permissionStatus === 'pending' || transcriptOnly)
                && !isPendingRequestCoveredByCompleted(completedRequests, requestId, createdAt, {
                    tool: toolName,
                    turnId,
                    source: permission?.source,
                    kind: permission?.kind,
                    arguments: message.tool?.input,
                    createdAt,
                }, requestCoverage)
            ) {
                updateTranscriptRequestState(states, requestId, {
                    status: 'pending',
                    createdAt,
                    ...(transcriptOnly ? { transcriptOnly: true } : {}),
                    request: {
                        id: requestId,
                        ...(turnId !== undefined ? { turnId } : {}),
                        ...(permission?.source !== undefined ? { source: permission.source } : {}),
                        ...(permission?.nativeChoices ? { nativeChoices: permission.nativeChoices } : {}),
                        ...(permission?.nativeChoiceAvailability ? { nativeChoiceAvailability: permission.nativeChoiceAvailability } : {}),
                        tool: toolName,
                        kind: resolveAgentRequestKind({ toolName, requestKind: permission?.kind }),
                        arguments: message.tool?.input,
                        createdAt,
                        ...(permission?.mcpTool ? { mcpTool: permission.mcpTool } : {}),
                        ...(Array.isArray(permission?.suggestions) && permission.suggestions.length > 0
                            ? { permissionSuggestions: permission.suggestions }
                            : {}),
                    },
                });
            } else if (permissionStatus && permissionStatus !== 'pending') {
                updateTranscriptRequestState(states, requestId, {
                    status: 'terminal',
                    createdAt,
                    terminalKind: isRequestInterruptedPlaceholder({
                        permission,
                        result: message.tool?.result as { error?: unknown } | null | undefined,
                    })
                        ? 'soft_interrupted'
                        : 'hard',
                });
            }
        }

        collectTranscriptRequestStates(message.children ?? [], completedRequests, states, requestCoverage);
    }
}

function getTranscriptRequestStates(
    facts: PendingRequestFacts,
    messages?: ReadonlyArray<Message>,
    statesCache?: TranscriptRequestStatesCache,
): Map<string, TranscriptRequestState> {
    if (statesCache?.states) {
        return statesCache.states;
    }
    const transcriptMessages = messages ?? [];
    const states = new Map<string, TranscriptRequestState>();
    collectTranscriptRequestStates(
        transcriptMessages,
        facts.presentationCompletedRequests,
        states,
        facts.requestCoverage,
    );
    if (statesCache) {
        statesCache.states = states;
    }
    return states;
}

function isPendingTranscriptState(facts: PendingRequestFacts, state: TranscriptRequestState): state is Extract<TranscriptRequestState, { status: 'pending' }> {
    return state.status === 'pending' && (!state.transcriptOnly || facts.agentState === null);
}

export function listPendingTranscriptRequests(
    facts: PendingRequestFacts,
    messages?: ReadonlyArray<Message>,
    statesCache?: TranscriptRequestStatesCache,
): SessionPendingRequest[] {
    const isQuestionOpen = createPendingQuestionOpenPredicate(facts);
    return Array.from(getTranscriptRequestStates(facts, messages, statesCache).values())
        .flatMap((state) => (isPendingTranscriptState(facts, state) && isQuestionOpen(state.request)
            ? [projectNativeChoiceAvailability(state.request, facts)] : []));
}

type PendingAgentStateRequestFacts = Readonly<{
    requests?: Readonly<Record<string, Pick<NonNullable<AgentState['requests']>[string],
        'tool' | 'kind' | 'source' | 'arguments' | 'createdAt' | 'turnId' | 'sidechainId'
        | 'questionV1' | 'currentHandler' | 'permissionSuggestions' | 'mcpTool'> & Readonly<{ nativeChoices?: NativePermissionChoicesV1 | null; nativeChoiceAvailability?: readonly NativePermissionChoiceAvailabilityV1[] }>>> | null;
    completedRequests?: Readonly<Record<string, unknown>> | null;
}>;

function listPendingAgentStateRequests(
    agentState: PendingAgentStateRequestFacts | SessionActionConfirmationsV1 | null | undefined,
    requestCoverage?: AgentStateRequestCoverageOptions,
): SessionPendingRequest[] {
    const requests = agentState?.requests;
    if (!requests) return [];
    const completed = agentState?.completedRequests ?? null;

    return Object.entries(requests).flatMap(([id, request]) => {
        if (!request || typeof request !== 'object') return [];
        const toolName = typeof request.tool === 'string' ? request.tool.trim() : '';
        if (!toolName) return [];
        const createdAt = typeof request.createdAt === 'number' ? request.createdAt : null;
        if (isPendingRequestCoveredByCompleted(completed as Record<string, unknown> | null | undefined, id, createdAt, request, requestCoverage)) return [];
        const mcpTool = ResolvedMcpToolIdentityV1Schema.safeParse('mcpTool' in request ? request.mcpTool : undefined);
        const question = SessionQuestionContextV1Schema.safeParse('questionV1' in request ? request.questionV1 : undefined);
        const handler = SessionQuestionHandlerV1Schema.safeParse('currentHandler' in request ? request.currentHandler : undefined);
        return [{
            id,
            ...(typeof request.turnId === 'string' && request.turnId.trim().length > 0
                ? { turnId: request.turnId.trim() }
                : {}),
            ...(typeof request.source === 'string' && request.source.trim().length > 0
                ? { source: request.source.trim() }
                : {}),
            ...('responseTarget' in request && request.responseTarget
                ? { responseTarget: request.responseTarget }
                : {}),
            tool: toolName,
            kind: resolveAgentRequestKind({
                toolName,
                requestKind: request.kind,
            }),
            arguments: request.arguments,
            ...(mcpTool.success ? { mcpTool: mcpTool.data } : {}),
            ...(question.success ? { questionV1: question.data } : {}),
            ...(handler.success ? { currentHandler: handler.data } : {}),
            ...('nativeChoices' in request && request.nativeChoices ? { nativeChoices: request.nativeChoices } : {}),
            ...('nativeChoiceAvailability' in request && request.nativeChoiceAvailability ? { nativeChoiceAvailability: request.nativeChoiceAvailability } : {}),
            createdAt,
            ...(getRequestPermissionSuggestions(request) ? { permissionSuggestions: getRequestPermissionSuggestions(request) } : {}),
        }];
    });
}

export function derivePendingRequestFlagsFromAgentState(
    agentState: PendingAgentStateRequestFacts | SessionActionConfirmationsV1 | null | undefined,
    requestCoverage?: AgentStateRequestCoverageOptions,
): PendingRequestFlags {
    return derivePendingRequestFlagsFromRequests(listPendingAgentStateRequests(agentState, requestCoverage));
}

function derivePendingRequestFlagsFromRequests(requests: readonly SessionPendingRequest[]): PendingRequestFlags {
    if (requests.length === 0) {
        return EMPTY_PENDING_REQUEST_FLAGS;
    }
    return {
        hasPendingPermissionRequests: requests.some((request) => resolvePendingRequestAttentionReasonV1(request) === 'permission_required'),
        hasPendingUserActionRequests: requests.some((request) => resolvePendingRequestAttentionReasonV1(request) === 'user_action_required'),
    };
}

function shouldUseProjectedPendingRequestCounts(facts: PendingRequestFacts, transcriptStates: Map<string, TranscriptRequestState>): boolean {
    if (
        typeof facts.projected?.permissionCount !== 'number'
        && typeof facts.projected?.userActionCount !== 'number'
    ) {
        return false;
    }

    let hasPendingTranscriptRequests = false;
    let newestTerminalTranscriptCreatedAt = 0;
    for (const state of transcriptStates.values()) {
        if (isPendingTranscriptState(facts, state)) {
            hasPendingTranscriptRequests = true;
        } else if (state.status === 'terminal') {
            newestTerminalTranscriptCreatedAt = Math.max(newestTerminalTranscriptCreatedAt, state.createdAt);
        }
    }
    if (hasPendingTranscriptRequests) {
        return true;
    }

    if (newestTerminalTranscriptCreatedAt === 0) {
        return true;
    }

    const projectedObservedAt = readProjectedPendingRequestObservedAt(facts);
    const projectedReferenceAt = projectedObservedAt
        ?? facts.projected?.referenceAt ?? null;
    return projectedReferenceAt !== null
        && projectedReferenceAt > newestTerminalTranscriptCreatedAt;
}

function hasProjectedPendingRequestCounts(facts: PendingRequestFacts): boolean {
    return typeof facts.projected?.permissionCount === 'number'
        || typeof facts.projected?.userActionCount === 'number';
}

function hasPendingAgentRequests(facts: PendingRequestFacts): boolean {
    return listPendingAgentStateRequests(facts.agentState, facts.requestCoverage).length > 0
        || listPendingAgentStateRequests(facts.actionConfirmations).length > 0;
}

function readProjectedPendingRequestFlags(facts: PendingRequestFacts, hasOpenAgentQuestions: boolean): PendingRequestFlags {
    return {
        hasPendingPermissionRequests: (facts.projected?.permissionCount ?? 0) > 0,
        hasPendingUserActionRequests: facts.agentState != null
            ? hasOpenAgentQuestions
            : facts.archivedAt == null && (facts.projected?.userActionCount ?? 0) > 0,
    };
}

function readProjectedPendingRequestObservedAt(facts: PendingRequestFacts): number | null {
    const value = facts.projected?.observedAt;
    return typeof value === 'number' && Number.isFinite(value) && value >= 0
        ? Math.trunc(value)
        : null;
}




export function deriveLatestPendingAgentStateRequestObservedAt(agentState: AgentState | null | undefined): number | null {
    let latest: number | null = null;
    for (const request of Object.values(agentState?.requests ?? {})) {
        const createdAt = typeof request?.createdAt === 'number' && Number.isFinite(request.createdAt)
            ? Math.trunc(request.createdAt)
            : null;
        if (createdAt === null) continue;
        latest = latest === null ? createdAt : Math.max(latest, createdAt);
    }
    return latest;
}


function hasProjectedPendingRequests(facts: PendingRequestFacts): boolean {
    return (facts.projected?.permissionCount ?? 0) > 0
        || (facts.projected?.userActionCount ?? 0) > 0;
}

export function shouldReadTranscriptForPendingRequests(facts: PendingRequestFacts): boolean {
    if (facts.active !== true) {
        return false;
    }

    if (hasProjectedPendingRequestCounts(facts)) {
        return hasProjectedPendingRequests(facts);
    }

    if (hasPendingAgentRequests(facts)) {
        return true;
    }

    return true;
}

/** Whether request details need the app's stored transcript when none was supplied. */
export function shouldReadTranscriptForPendingRequestList(facts: PendingRequestFacts): boolean {
    return facts.active && (
        shouldReadTranscriptForPendingRequests(facts)
        || hasPendingAgentRequests(facts)
    );
}

export function listPendingRequests(
    facts: PendingRequestFacts,
    messages?: ReadonlyArray<Message>,
    statesCache?: TranscriptRequestStatesCache,
): SessionPendingRequest[] {
    const sharedActionState = facts.actionConfirmations;
    const isQuestionOpen = createPendingQuestionOpenPredicate(facts);
    const pendingAgentStateRequests = [
        ...listPendingAgentStateRequests(facts.agentState, facts.requestCoverage).filter(isQuestionOpen),
        ...listPendingAgentStateRequests(sharedActionState),
    ];

    if (facts.active !== true) {
        return pendingAgentStateRequests.filter((request) => request.kind === 'user_action')
            .map(request => projectNativeChoiceAvailability(request, facts));
    }

    // A pre-filled states cache stands in for the transcript, so the
    // storage-read short-circuit must not fire when one is provided.
    if (
        !messages
        && !statesCache?.states
        && !shouldReadTranscriptForPendingRequestList(facts)
    ) {
        return [];
    }

    const transcriptStates = getTranscriptRequestStates(facts, messages, statesCache);
    const pending = new Map<string, SessionPendingRequest>();
    const pendingTranscriptRequests = Array.from(transcriptStates.values())
        .flatMap((state) => (isPendingTranscriptState(facts, state) && isPendingRequestCurrent(facts, state.request, state, isQuestionOpen) ? [state.request] : []));

    for (const request of pendingTranscriptRequests) {
        // A transcript row's time cannot identify the occurrence held by the Agent.
        const transcriptOnlyQuestion = facts.agentState === null
            && resolvePendingRequestAttentionReasonV1(request) === 'user_action_required';
        pending.set(request.id, transcriptOnlyQuestion ? { ...request, createdAt: null } : request);
    }

    for (const request of pendingAgentStateRequests) {
        if (!isPendingRequestCurrent(facts, request, transcriptStates.get(request.id), isQuestionOpen)) continue;
        // A transcript row carries the id of its question.
        const transcriptRequest = pending.get(request.id);
        pending.set(request.id, transcriptRequest ? mergePendingRequestMetadata(transcriptRequest, request) : request);
    }

    return Array.from(pending.values(), request => projectNativeChoiceAvailability(request, facts));
}

function isPendingRequestCurrent(facts: PendingRequestFacts, request: SessionPendingRequest, state: TranscriptRequestState | undefined,
    isQuestionOpen: (request: SessionPendingRequest) => boolean): boolean {
    if (!isQuestionOpen(request)) return false;
    if (state?.status === 'terminal' && state.terminalKind === 'hard' && (request.createdAt ?? 0) <= state.createdAt) return false;
    if (isSessionActionConfirmationRequest(request) || resolvePendingRequestAttentionReasonV1(request) !== 'permission_required'
        || facts.projected?.permissionCount !== 0) return true;
    const observedAt = readProjectedPendingRequestObservedAt(facts);
    return observedAt === null || (request.createdAt !== null && request.createdAt > observedAt);
}

/** When the ledger is withheld, a pending transcript question also needs projected question attention. */
function createPendingQuestionOpenPredicate(facts: PendingRequestFacts): (request: SessionPendingRequest) => boolean {
    let cancelledTurnIds: Set<string> | undefined;
    return request => {
        if (resolvePendingRequestAttentionReasonV1(request) !== 'user_action_required') return true;
        if (facts.archivedAt != null) return false;
        const current = facts.agentState?.requests?.[request.id];
        if (facts.agentState != null ? current === undefined : (facts.projected?.userActionCount ?? 0) <= 0) return false;
        const turnId = (current === undefined ? request.turnId : current.turnId)?.trim();
        if (!turnId) return true;
        if (!cancelledTurnIds) {
            cancelledTurnIds = new Set<string>();
            // Only Turn cancellation (Stop/Archive) closes Turn-bound questions; continue/lasting questions outlive completed/failed Turns.
            for (const turn of facts.sessionTurns?.turns ?? []) {
                if (turn.status === 'cancelled') cancelledTurnIds.add(turn.turnId);
            }
            if (facts.latestTurnId && facts.latestTurnStatus === 'cancelled') {
                cancelledTurnIds.add(facts.latestTurnId);
            }
        }
        return !cancelledTurnIds.has(turnId);
    };
}

/** An unstamped summary cannot retire a native request; a newer stamped observation or exact completion can. */
function hasUnprojectedAgentPermissionRequest(facts: PendingRequestFacts, transcriptStates: Map<string, TranscriptRequestState>,
    isQuestionOpen: (request: SessionPendingRequest) => boolean): boolean {
    return listPendingAgentStateRequests(facts.agentState, facts.requestCoverage).some(request =>
        resolvePendingRequestAttentionReasonV1(request) === 'permission_required'
        && isPendingRequestCurrent(facts, request, transcriptStates.get(request.id), isQuestionOpen));
}

export function listPendingPermissionRequests(
    facts: PendingRequestFacts,
    messages?: ReadonlyArray<Message>,
    statesCache?: TranscriptRequestStatesCache,
): SessionPendingRequest[] {
    return listPendingRequests(facts, messages, statesCache).filter((request) =>
        resolveAgentRequestKind({ toolName: request.tool, requestKind: request.kind }) !== 'user_action'
    );
}

export function listPendingUserActionRequests(
    facts: PendingRequestFacts,
    messages?: ReadonlyArray<Message>,
    statesCache?: TranscriptRequestStatesCache,
): SessionPendingRequest[] {
    return listPendingRequests(facts, messages, statesCache).filter((request) => request.kind === 'user_action');
}

function latestPendingRequestCreatedAt(requests: readonly SessionPendingRequest[]): number | null {
    let latest: number | null = null;
    for (const request of requests) {
        const createdAt = request.createdAt;
        if (typeof createdAt !== 'number' || !Number.isFinite(createdAt) || createdAt < 0) continue;
        latest = latest === null ? Math.trunc(createdAt) : Math.max(latest, Math.trunc(createdAt));
    }
    return latest;
}

export function deriveLatestPendingRequestObservedAt(
    facts: PendingRequestFacts,
    messages?: ReadonlyArray<Message>,
    statesCache?: TranscriptRequestStatesCache,
): number | null {
    if (facts.active !== true) {
        return latestPendingRequestCreatedAt(listPendingRequests(facts, messages, statesCache));
    }

    if (hasProjectedPendingRequestCounts(facts)) {
        const pendingFlags = derivePendingRequestFlags(facts, messages, statesCache);
        if (!pendingFlags.hasPendingPermissionRequests && !pendingFlags.hasPendingUserActionRequests) {
            return null;
        }
        if (hasProjectedPendingRequests(facts)) {
            const projectedObservedAt = readProjectedPendingRequestObservedAt(facts);
            if (projectedObservedAt !== null) {
                return projectedObservedAt;
            }
        }
    }

    return latestPendingRequestCreatedAt(listPendingRequests(facts, messages, statesCache));
}

export function listPendingRequestLists(
    facts: PendingRequestFacts,
    messages?: ReadonlyArray<Message>,
    statesCache?: TranscriptRequestStatesCache,
): SessionPendingRequestLists {
    const requests = listPendingRequests(facts, messages, statesCache);
    if (requests.length === 0) {
        return {
            permissionRequests: [],
            userActionRequests: [],
        };
    }

    return {
        permissionRequests: requests.filter((request) =>
            resolveAgentRequestKind({ toolName: request.tool, requestKind: request.kind }) !== 'user_action'
        ),
        userActionRequests: requests.filter((request) => request.kind === 'user_action'),
    };
}

export function derivePendingRequestFlags(
    facts: PendingRequestFacts,
    messages?: ReadonlyArray<Message>,
    statesCache?: TranscriptRequestStatesCache,
): PendingRequestFlags {
    if (facts.active !== true) {
        return derivePendingRequestFlagsFromRequests(listPendingRequests(facts, messages, statesCache));
    }

    const actionFlags = derivePendingRequestFlagsFromAgentState(
        facts.actionConfirmations,
    );
    const isQuestionOpen = createPendingQuestionOpenPredicate(facts);
    const agentStateFlags = derivePendingRequestFlagsFromRequests(
        listPendingAgentStateRequests(facts.agentState, facts.requestCoverage).filter(isQuestionOpen),
    );

    if (hasProjectedPendingRequestCounts(facts)) {
        const transcriptStates = getTranscriptRequestStates(facts, messages, statesCache);
        const agentPermissionRequired = hasUnprojectedAgentPermissionRequest(facts, transcriptStates, isQuestionOpen);
        if (shouldUseProjectedPendingRequestCounts(facts, transcriptStates)) {
            const projectedFlags = readProjectedPendingRequestFlags(facts, agentStateFlags.hasPendingUserActionRequests);
            return {
                hasPendingPermissionRequests:
                    projectedFlags.hasPendingPermissionRequests
                    || agentPermissionRequired
                    || listPendingAgentStateRequests(facts.agentState, facts.requestCoverage).some(isSessionActionConfirmationRequest)
                    || actionFlags.hasPendingPermissionRequests,
                hasPendingUserActionRequests:
                    projectedFlags.hasPendingUserActionRequests
                    || agentStateFlags.hasPendingUserActionRequests
                    || actionFlags.hasPendingUserActionRequests,
            };
        }
        const pendingTranscriptRequests = Array.from(transcriptStates.values())
            .flatMap((state) => (isPendingTranscriptState(facts, state) && isPendingRequestCurrent(facts, state.request, state, isQuestionOpen) ? [state.request] : []));
        if (pendingTranscriptRequests.length === 0) {
            return agentPermissionRequired ? { ...actionFlags, hasPendingPermissionRequests: true } : actionFlags;
        }
        return {
            hasPendingPermissionRequests:
                pendingTranscriptRequests.some((request) => resolvePendingRequestAttentionReasonV1(request) === 'permission_required')
                || agentPermissionRequired
                || actionFlags.hasPendingPermissionRequests,
            hasPendingUserActionRequests:
                pendingTranscriptRequests.some((request) => resolvePendingRequestAttentionReasonV1(request) === 'user_action_required')
                || actionFlags.hasPendingUserActionRequests,
        };
    }

    const transcriptStates = getTranscriptRequestStates(facts, messages, statesCache);
    if (shouldUseProjectedPendingRequestCounts(facts, transcriptStates)) {
        const projectedFlags = readProjectedPendingRequestFlags(facts, agentStateFlags.hasPendingUserActionRequests);
        return {
            hasPendingPermissionRequests:
                projectedFlags.hasPendingPermissionRequests || actionFlags.hasPendingPermissionRequests,
            hasPendingUserActionRequests:
                projectedFlags.hasPendingUserActionRequests || actionFlags.hasPendingUserActionRequests,
        };
    }

    const requests = listPendingRequests(facts, messages, statesCache);
    if (requests.length === 0) {
        return EMPTY_PENDING_REQUEST_FLAGS;
    }

    return {
        hasPendingPermissionRequests: requests.some((request) => resolvePendingRequestAttentionReasonV1(request) === 'permission_required'),
        hasPendingUserActionRequests: requests.some((request) => resolvePendingRequestAttentionReasonV1(request) === 'user_action_required'),
    };
}
