import { adoptParsedNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { createExternalActionHeaderRefusalError } from '@/api/externalActionHeaderRefusal';
import type { Readable } from 'node:stream';
import { MetadataSchema, AgentStateSchema } from '@happier-dev/session-core/state';
import { readSessionAccessProjectionRoleV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { createUsageHistoryEvidenceAdmission, parseUsageHistoryHttpErrorBody, readUsageHistoryHttpFailure, type UsageHistoryEvidenceRead } from '@happier-dev/protocol/usage/usageHistoryRead';
import { readStoredSessionMessageDeliveryResolutionV1, SessionMessageAcceptedDeliveryFactsV1StoredSchema } from '@happier-dev/protocol/sessions/messages/sessionMessageDeliveryResolutionV1';
import { resolveAgentExecutionTargetFromSessionMetadata } from '@happier-dev/agents/runtime/identity/resolveAgentIdFromSessionMetadata';
import { readAcpConfiguredBackendV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/acpConfiguredBackendV1';
import { normalizeBundledAgentRoutingId } from '@happier-dev/agents/runtime/identity/routing';
import { projectSessionUsageWorkEvidence, projectUsageQueryWorkEvidence, readUsageAccountingSessionMembership, selectUsageQueryWorkEvidenceSessionIds, usageQueryNeedsSessionCandidates, hasUsageActivitySessionPopulation,
    type OpenedUsageMessage, type OpenedUsageSession } from '@happier-dev/protocol/usage/usageWorkEvidence';
import { USAGE_SESSION_EVIDENCE_PATH, UsageSessionEvidenceRequestSchema, UsageSessionEvidenceResponseSchema,
    type UsageSessionEvidenceRequest, type UsageSessionEvidenceResponse } from '@happier-dev/protocol/usage/usageSessionEvidence';
import { collectUsageWorkSources, resolveUsageWorkSessionTarget } from '@happier-dev/protocol/usage/usageWorkSources';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import type { UsageCoachRemedySession } from '@happier-dev/protocol/usage/coach/buildUsageCoachRemedies';
import { getUsageQueryKey, type UsageQuery } from '@happier-dev/protocol/inputs/usageQuery';
import { projectUsageSessionEvidenceCoverage, type UsageHowYouWorkDetailInput } from '@happier-dev/protocol/usage/resolveUsageHowYouWork';
import { projectUsageActivitySourceStatus, readUsageAuthorityRefusalCode, type UsageAccountingSourceSnapshot, type UsageQuerySourceState } from '@happier-dev/protocol/usage/resolveUsagePageAggregation';
import { OperationUpdateRequiredV1Schema, type OperationUpdateRequiredV1 } from '@happier-dev/protocol/compat/operationUpdateRequiredV1';
import type { StoredCredentials } from '@/persistence';
import type { AccountRecipientEnvelopeReadiness } from '@happier-dev/protocol/account/encryptionMode';
import axios from '@/api/client/credentialAxios';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { configuration } from '@/configuration';
import { resolveCredentialSessionContentCrypto, tryDecryptSessionOwnerMetadataView, openSessionMessageContent, SessionStoredContentError } from '@/session/transport/encryption/sessionEncryptionContext';
import { readSessionAgentState } from '@/session/actions/cliActionDeps/sessionStateReaders';
import { callExactMachineRpc } from '@/session/transport/rpc/machineRpc';
import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import { createHttpStatusError, HttpStatusError, readHttpStatus } from '@/api/client/httpStatusError';
import { readCliUsageEvidenceStream } from './readCliUsageEvidenceStream';

/** Protected transport adapter; deterministic membership, phases and SCM joins are shared. */
export async function readCliUsageDetail(input: Readonly<{
    queries: readonly UsageQuery[];
    accounting: readonly UsageAccountingSourceSnapshot[];
    credentials: StoredCredentials;
    serverId: string;
    serverHttpBaseUrl: string;
    accountEncryptionMode: 'plain' | 'e2ee' | null;
    accountStorageErrorCode?: string;
    recipientEnvelopeReadiness?: AccountRecipientEnvelopeReadiness;
    allowPrivateRead: boolean;
    allowWorkRead?: boolean;
    nowMs: number;
    signal?: AbortSignal;
    resolveHeaders: (request: Readonly<{ method: 'GET' | 'POST'; path: string; body?: unknown }>) => Readonly<Record<string, string>> | null;
}>) {
    const queryKeyCache = new Map<UsageQuery, string>();
    const queryKeyOf = (query: UsageQuery): string => {
        let key = queryKeyCache.get(query);
        if (key === undefined) {
            key = getUsageQueryKey(query);
            queryKeyCache.set(query, key);
        }
        return key;
    };
    const accounting = new Map<string, NonNullable<UsageAccountingSourceSnapshot['value']>['contributions'] | undefined>();
    const membership = new Map<string, ReturnType<typeof readUsageAccountingSessionMembership>>();
    for (const row of input.accounting) {
        const key = queryKeyOf(row.query);
        accounting.set(key, row.value?.contributions);
        membership.set(key, readUsageAccountingSessionMembership(row.value));
    }
    const admitted = input.allowPrivateRead && input.accountEncryptionMode !== null;
    const accountActivityFailure = input.allowPrivateRead && !admitted && input.accountStorageErrorCode !== undefined
        ? { errorCode: input.accountStorageErrorCode } : undefined;
    const evidenceQueries = input.queries.filter(query => query.includeSessionEvidence);
    const workQueries = input.queries.filter(query => query.includeWorkEvidence);
    const plans: (UsageSessionEvidenceRequest['requests'][number] & { evidence: boolean; queryKey: string })[] = [];
    for (const query of input.queries) {
        const key = queryKeyOf(query);
        const contributions = accounting.get(key);
        const sessionMembership = membership.get(key);
        const admittedTurns = sessionMembership?.turns;
        const sessionIds = query.includeSessionEvidence
            ? selectUsageQueryWorkEvidenceSessionIds({ query, normalizeAgentRoutingId: normalizeBundledAgentRoutingId, sessions: [], contributions, sessionMembership }) : [];
        if (query.includeSessionEvidence && usageQueryNeedsSessionCandidates(query)) {
            plans.push({ query, evidence: true, queryKey: key });
        }
        if (sessionIds.length) {
            // Current metadata discovery cannot replace accounting's historical admission.
            plans.push({ query, sessionIds: [...sessionIds], evidence: true, queryKey: key });
        }
        const workIds = input.allowWorkRead !== false && query.includeWorkEvidence ? [...new Set(admittedTurns?.map(row => row.sessionId) ?? contributions
            ?.flatMap(row => row.sessionId !== null && row.turnId !== null ? [row.sessionId] : []) ?? [])] : [];
        const evidenceIds = new Set(sessionIds);
        const missingWorkIds = workIds.filter(id => !evidenceIds.has(id));
        // A separate positional request supplies SCM metadata without widening
        // the evidence query's server-selected historical Session membership.
        if (missingWorkIds.length) plans.push({ query, sessionIds: missingWorkIds, evidence: false, queryKey: key });
    }
    const idSetsByQuery = new Map(evidenceQueries.map(query => [queryKeyOf(query), new Set<string>()]));
    const idsByQuery = new Map<string, string[]>();
    let parts: UsageSessionEvidenceResponse['results'] = [];
    type Detail = {
        readonly session: OpenedUsageSession;
        readonly remedySession: UsageCoachRemedySession;
        readonly evidence: UsageHowYouWorkDetailInput;
        sessionOnlyEvidence?: UsageHowYouWorkDetailInput;
        readonly messagesComplete: boolean;
        readonly workTarget: ReturnType<typeof resolveUsageWorkSessionTarget>;
        readonly canReadWork: boolean;
    };
    const sessions = new Map<string, Detail>();
    type ReadFailure = Readonly<{ errorCode: string; updateRequired?: OperationUpdateRequiredV1 }>;
    const activityFailures = new Map<string, ReadFailure>();
    const transcriptFailures = new Map<string, ReadFailure & { blocksSessionEvidence: boolean }>();
    type WorkReadFailure = ReadFailure & Readonly<{ httpStatus?: number }>;
    const workTargetFailures = new Map<string, WorkReadFailure>();
    let requestFailure: WorkReadFailure | undefined;
    const selectReadFailure = (failuresById: ReadonlyMap<string, ReadFailure>, sessionIds: readonly string[]) => {
        if (failuresById.size === 0) return undefined;
        const failures = sessionIds.flatMap(id => {
            const failure = failuresById.get(id);
            return failure ? [failure] : [];
        });
        return failures.find(failure => failure.updateRequired !== undefined) ?? failures[0];
    };
    if (admitted && plans.length) {
        const readFailure = (error: unknown): WorkReadFailure => {
            const requirement = OperationUpdateRequiredV1Schema.safeParse(
                error !== null && typeof error === 'object' && 'details' in error ? error.details : undefined);
            const code = error instanceof HttpStatusError && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
            const httpStatus = readHttpStatus(error) ?? undefined;
            return requirement.success
                ? { errorCode: 'update_required', updateRequired: requirement.data }
                : { errorCode: code ?? (httpStatus === undefined ? classifyServerEndpointError(error).kind
                    : readUsageHistoryHttpFailure(httpStatus).errorCode), httpStatus };
        };
        try {
            input.signal?.throwIfAborted();
            const request = UsageSessionEvidenceRequestSchema.parse({ nowMs: input.nowMs,
                requests: plans.map(({ evidence: _evidence, queryKey: _queryKey, ...demand }) => demand) });
            const body = adoptParsedNativeJsonValueForTransport(request);
            const headers = input.resolveHeaders({ method: 'POST', path: USAGE_SESSION_EVIDENCE_PATH, body });
            if (!headers) throw createExternalActionHeaderRefusalError();
            const response = await axios.post<Readable>(`${input.serverHttpBaseUrl}${USAGE_SESSION_EVIDENCE_PATH}`, body, {
                headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), ...headers,
                    'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
                ...(input.signal ? { signal: input.signal } : {}), timeout: configuration.sessionControlHttpTimeoutMs,
                validateStatus: () => true, responseType: 'stream',
            });
            let value: UsageHistoryEvidenceRead;
            try {
                input.signal?.throwIfAborted();
                if (response.status !== 200) {
                    let payload: unknown;
                    const contentType = String(response.headers['content-type'] ?? '').toLowerCase();
                    if (response.status === 404 || contentType.includes('application/json') || contentType.includes('+json')) {
                        let text = '';
                        for await (const chunk of response.data.setEncoding('utf8')) text += chunk;
                        payload = parseUsageHistoryHttpErrorBody(text);
                    }
                    input.signal?.throwIfAborted();
                    const { errorCode, updateRequired } = readUsageHistoryHttpFailure(response.status, payload, { phase: 'request' });
                    const error = createHttpStatusError(response.status, 'Usage Session evidence unavailable', errorCode);
                    throw updateRequired ? Object.assign(error, { details: updateRequired }) : error;
                }
                const invalid = () => createHttpStatusError(502, 'Invalid Usage Session evidence', 'invalid_response');
                const admission = createUsageHistoryEvidenceAdmission(request, invalid);
                const ndjson = String(response.headers['content-type'] ?? '').toLowerCase().includes('application/x-ndjson');
                if (ndjson) {
                    const streamed: UsageSessionEvidenceResponse = { requests: [], results: [] };
                    const interruption = await readCliUsageEvidenceStream({ body: response.data, admission, invalid, signal: input.signal,
                        onRequests: requests => { admission.selection(requests); streamed.requests = requests; },
                        consume: row => { streamed.results.push(row); } });
                    value = { ...streamed, interruption };
                } else {
                    let json = '';
                    for await (const chunk of response.data.setEncoding('utf8')) json += chunk;
                    value = UsageSessionEvidenceResponseSchema.parse(JSON.parse(json));
                    admission.selection(value.requests);
                    for (const row of value.results) admission.row(row);
                    admission.finish();
                }
                input.signal?.throwIfAborted();
            } finally { response.data.destroy(); }
            value.requests.forEach((selection, index) => {
                const plan = plans[index]!;
                if (plan.evidence) {
                    let targetSet = idSetsByQuery.get(plan.queryKey);
                    if (!targetSet) {
                        targetSet = new Set();
                        idSetsByQuery.set(plan.queryKey, targetSet);
                    }
                    for (const id of selection.sessionIds) targetSet.add(id);
                }
            });
            for (const [key, idSet] of idSetsByQuery) idsByQuery.set(key, [...idSet]);
            parts = value.results;
            if (value.interruption) {
                const failure = readFailure(value.interruption.error);
                for (const id of value.interruption.sessionIds) {
                    activityFailures.set(id, failure);
                    workTargetFailures.set(id, failure);
                }
            }
        } catch (error) {
            input.signal?.throwIfAborted();
            requestFailure = readFailure(error);
        }
    }
    const intervalSessionIds = new Set([...idsByQuery.values()].flat());
    const transcriptSessionIds = new Set(evidenceQueries.filter(query => query.includeTranscriptEvidence)
        .flatMap(query => idsByQuery.get(queryKeyOf(query)) ?? []));
    for (const part of parts) {
        const sessionId = part.sessionId;
        const includeTurns = intervalSessionIds.has(sessionId);
        const includeMessages = transcriptSessionIds.has(sessionId);
        try {
            input.signal?.throwIfAborted();
            const sessionParts = [part.detail, ...(includeTurns ? [part.turns] : [])];
            const requirement = sessionParts.flatMap(read => read?.status !== 200 && read?.body
                && 'kind' in read.body && read.body.kind === 'update_required' ? [read.body] : [])[0];
            if (requirement) {
                const failure = { errorCode: 'update_required', updateRequired: requirement };
                workTargetFailures.set(sessionId, failure);
                activityFailures.set(sessionId, failure);
                continue;
            }
            // Work sees failures of the shared Session snapshot transport. A
            // missing target or a failure opening Activity data does not answer an SCM read.
            const failedSnapshot = sessionParts.find(read => read && read.status !== 200 && read.status !== 404);
            if (failedSnapshot) {
                workTargetFailures.set(sessionId, { errorCode: readUsageHistoryHttpFailure(failedSnapshot.status, failedSnapshot.body).errorCode,
                    httpStatus: failedSnapshot.status });
            }
            const detail = part.detail!; // Batch admission requires every requested detail.
            if (detail.status !== 200) {
                activityFailures.set(sessionId, { errorCode: readUsageHistoryHttpFailure(detail.status, detail.body).errorCode });
                continue;
            }
            const turns = part.turns;
            if (includeTurns && turns && turns.status !== 200) {
                activityFailures.set(sessionId, { errorCode: readUsageHistoryHttpFailure(turns.status, turns.body).errorCode });
                if (turns.status !== 404) continue;
            }
            const rawSession = detail.body.session;
            const role = readSessionAccessProjectionRoleV1(rawSession);
            if (role === 'unavailable' || rawSession.effectiveAccess?.capabilities.readTranscript === false) {
                activityFailures.set(sessionId, { errorCode: role === 'unavailable' ? 'invalid_response' : 'forbidden' });
                continue;
            }
            const resolvedCrypto = resolveCredentialSessionContentCrypto(input.credentials, rawSession, input.recipientEnvelopeReadiness);
            if (resolvedCrypto.crypto === null) {
                activityFailures.set(sessionId, { errorCode: resolvedCrypto.errorCode });
                continue;
            }
            const crypto = resolvedCrypto.crypto;
            const ownerMetadata = tryDecryptSessionOwnerMetadataView({ credentials: input.credentials,
                accountEncryptionMode: input.accountEncryptionMode!, rawSession });
            // Owner metadata cannot be substituted with a raw public projection.
            const parsedMetadata = MetadataSchema.safeParse(ownerMetadata);
            const metadata = parsedMetadata.success ? parsedMetadata.data : null;
            if (role === 'owner' && !metadata) {
                activityFailures.set(sessionId, { errorCode: 'metadata_unavailable' });
                continue;
            }
            const agentState = AgentStateSchema.safeParse(intervalSessionIds.has(sessionId)
                ? readSessionAgentState({ rawSession, ...crypto }) : null);
            const sessionTurns = turns?.status === 200 ? turns.body : null;
            input.signal?.throwIfAborted();
            let messages: OpenedUsageMessage[] | undefined;
            let messagesComplete = false;
            const messageEvidence = includeMessages && crypto.mode === 'plain' ? part.messageEvidence : undefined;
            const messagePart = part.messages;
            if (includeMessages && messagePart && messagePart.status !== 200
                && 'kind' in messagePart.body && messagePart.body.kind === 'update_required') {
                transcriptFailures.set(sessionId, { errorCode: 'update_required', updateRequired: messagePart.body, blocksSessionEvidence: true });
            } else if (includeMessages) try {
                if (messageEvidence !== undefined) messagesComplete = part.messagesComplete === true;
                else {
                    if (!messagePart) throw Object.assign(new Error('Session messages unavailable'), { code: 'session_read_batch_invalid_response' });
                    if (messagePart.status !== 200) throw createHttpStatusError(messagePart.status, 'Session messages unavailable');
                    const page = messagePart.body;
                    input.signal?.throwIfAborted();
                    const opened = page.messages.flatMap(message => {
                            const content = openSessionMessageContent({ ...crypto, content: message.content });
                            const resolution = readStoredSessionMessageDeliveryResolutionV1(message.deliveryResolution);
                            const accepted = resolution?.kind === 'provider_accepted'
                                ? SessionMessageAcceptedDeliveryFactsV1StoredSchema.safeParse(openSessionMessageContent({ ...crypto, content: resolution.content })) : null;
                            return [{ id: message.id, localId: message.localId, content, createdAt: message.createdAt,
                                ...(accepted?.success ? { acceptedDelivery: accepted.data } : {}) }];
                    });
                    if (page.messages.length === 0 || opened.length > 0) messages = opened;
                    messagesComplete = page.hasMore === false && opened.length === page.messages.length;
                }
            } catch (error) {
                input.signal?.throwIfAborted();
                const status = messagePart?.status;
                const failure = messagePart && messagePart.status !== 200
                    ? readUsageHistoryHttpFailure(messagePart.status, messagePart.body) : undefined;
                const errorCode = failure?.errorCode
                    ?? (error instanceof SessionStoredContentError ? error.code : 'session_read_batch_invalid_response');
                if (status === 401 || status === 403 || status === 404 || readUsageAuthorityRefusalCode(errorCode) !== null) {
                    activityFailures.set(sessionId, { errorCode });
                    continue;
                }
                // The message format is independent of the already opened summary.
                transcriptFailures.set(sessionId, { errorCode, blocksSessionEvidence: !failure?.retryable });
            }
            const access = rawSession.effectiveAccess ?? (role === 'owner' ? { capabilities: { submitAgentInput: true } } : undefined);
            const session: OpenedUsageSession = { id: sessionId, seq: rawSession.seq, createdAt: rawSession.createdAt, origin: rawSession.origin,
                manager: rawSession.manager, metadata, agentState: agentState.success ? agentState.data : null, sessionTurns,
                stateEvidence: crypto.mode === 'plain' ? part.stateEvidence : undefined };
            const projectedEvidence = projectSessionUsageWorkEvidence(session, messages, { messagesComplete, messageEvidence });
            sessions.set(sessionId, { session,
                remedySession: { id: sessionId, serverId: input.serverId, active: rawSession.active, access,
                    ownerMetadata, agentTarget: readAcpConfiguredBackendV1FromMetadata(ownerMetadata)?.backendId ? null
                        : resolveAgentExecutionTargetFromSessionMetadata(ownerMetadata) },
                evidence: projectedEvidence,
                sessionOnlyEvidence: messages === undefined && messageEvidence === undefined ? projectedEvidence : undefined,
                messagesComplete,
                workTarget: resolveUsageWorkSessionTarget(ownerMetadata),
                canReadWork: role === 'owner' || rawSession.effectiveAccess?.capabilities.submitAgentInput === true });
        } catch (error) {
            input.signal?.throwIfAborted();
            const { kind } = classifyServerEndpointError(error);
            activityFailures.set(sessionId, { errorCode: kind });
        }
    }
    input.signal?.throwIfAborted();
    const remedySessionIds = new Set<string>();
    const openedByQuery = new Map<string, readonly Detail[]>();
    for (const query of input.queries) {
        const key = queryKeyOf(query);
        const candidates = query.includeSessionEvidence ? idsByQuery.get(key) ?? [] : [...sessions.keys()];
        const ids = selectUsageQueryWorkEvidenceSessionIds({ query, normalizeAgentRoutingId: normalizeBundledAgentRoutingId,
            selectedSessionIds: candidates,
            sessions: candidates.flatMap(id => sessions.has(id) ? [sessions.get(id)!.session] : [{ id }]),
            contributions: accounting.get(key), sessionMembership: membership.get(key) });
        const needsTranscript = query.includeSessionEvidence && query.includeTranscriptEvidence;
        const opened = ids.flatMap(id => {
            const row = sessions.get(id);
            return row && !(needsTranscript && transcriptFailures.get(id)?.blocksSessionEvidence) ? [row] : [];
        });
        if (query.includeSessionEvidence) {
            idsByQuery.set(key, [...ids]);
            openedByQuery.set(key, opened);
        }
        for (const row of opened) remedySessionIds.add(row.session.id);
    }
    // Work admits accounting turns and resolves them from the opened Session metadata.
    const work = await collectUsageWorkSources({ queries: workQueries, accounting: input.accounting, assertCurrent: () => input.signal?.throwIfAborted(), now: Date.now,
        resolveSession: async sessionId => {
            if (input.allowWorkRead === false) return { errorCode: RPC_ERROR_CODES.FORBIDDEN };
            const session = sessions.get(sessionId);
            if (!session) {
                return requestFailure ?? workTargetFailures.get(sessionId) ?? null;
            }
            if (!session.canReadWork) return { errorCode: RPC_ERROR_CODES.FORBIDDEN };
            return session.workTarget;
        },
        readMachine: async (machineId, request) => {
            input.signal?.throwIfAborted();
            const response = await callExactMachineRpc({ credentials: input.credentials, serverUrl: input.serverHttpBaseUrl,
                machineId, method: RPC_METHODS.SCM_WORK_EVIDENCE_READ, request, timeoutMs: null,
                authorization: { kind: 'scm.workEvidence', sessionIds: request.sessions.map(session => session.sessionId) }, signal: input.signal });
            input.signal?.throwIfAborted();
            return response;
        },
    });
    input.signal?.throwIfAborted();
    const howYouWorkProgress = new Map<string, { pending: boolean; sources: readonly UsageQuerySourceState[] }>();
    const howYouWork = evidenceQueries.map(query => {
        const key = queryKeyOf(query);
        const ids = idsByQuery.get(key) ?? [];
        const contributions = accounting.get(key);
        const sessionMembership = membership.get(key);
        const opened = openedByQuery.get(key) ?? [];
        const detail = projectUsageQueryWorkEvidence({ query, normalizeAgentRoutingId: normalizeBundledAgentRoutingId,
            sessions: opened.map(row => row.session),
            sessionEvidence: new Map(opened.map(row => [row.session.id,
                query.includeTranscriptEvidence
                    ? row.evidence
                    : (row.sessionOnlyEvidence ??= projectSessionUsageWorkEvidence(row.session))])),
            contributions, sessionMembership,
        });
        const sessionFailure = selectReadFailure(activityFailures, ids);
        const transcriptFailure = query.includeTranscriptEvidence ? selectReadFailure(transcriptFailures, ids) : undefined;
        const failure = sessionFailure?.updateRequired ? sessionFailure
            : transcriptFailure?.updateRequired ? transcriptFailure : sessionFailure ?? transcriptFailure;
        const canPublishEvidence = admitted && !requestFailure && !failure?.updateRequired;
        const populationObserved = hasUsageActivitySessionPopulation(query, contributions, sessionMembership);
        const coverage = canPublishEvidence && populationObserved
            ? projectUsageSessionEvidenceCoverage(query, ids.length, opened, row => query.includeTranscriptEvidence && row.messagesComplete)
            : undefined;
        const sessionCoverage = coverage?.sessionCoverage;
        if (requestFailure) {
            const { errorCode, updateRequired } = requestFailure;
            const failed = { status: 'error' as const, errorCode, ...(updateRequired ? { updateRequired } : {}) };
            howYouWorkProgress.set(key, { pending: false, sources: [
                { source: 'how_you_work:sessions', ...failed },
                query.includeTranscriptEvidence ? { source: 'how_you_work:transcripts', ...failed }
                    : { source: 'how_you_work:transcripts', status: 'not_loaded' },
            ] });
        } else if (canPublishEvidence) {
            const sessionsCovered = sessionCoverage !== undefined && sessionCoverage.admitted === sessionCoverage.selected;
            const transcriptsCovered = sessionsCovered && sessionCoverage.notRead === 0;
            howYouWorkProgress.set(key, { pending: false, sources: [
                { source: 'how_you_work:sessions', status: projectUsageActivitySourceStatus(true, true, sessionsCovered && !sessionFailure),
                    ...(sessionFailure ? { errorCode: sessionFailure.errorCode } : {}) },
                { source: 'how_you_work:transcripts', status: projectUsageActivitySourceStatus(query.includeTranscriptEvidence, true, transcriptsCovered),
                    ...(transcriptFailure ? { errorCode: transcriptFailure.errorCode } : {}) },
            ] });
        }
        return { query, asOfMs: input.nowMs, detail, ...coverage,
            ...(requestFailure ? { errorCode: requestFailure.errorCode, ...(requestFailure.updateRequired ? { updateRequired: requestFailure.updateRequired } : {}) }
                : accountActivityFailure ?? (failure && (detail.status === 'unknown' || failure.updateRequired)
                    ? { errorCode: failure.errorCode, ...(failure.updateRequired ? { updateRequired: failure.updateRequired } : {}) }
                    : undefined)) };
    });
    return { howYouWork, howYouWorkProgress, work, sessions: [...sessions.values()]
        .flatMap(row => remedySessionIds.has(row.session.id) ? [row.remedySession] : []) };
}
