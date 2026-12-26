import type { Readable } from 'node:stream';
import { AgentStateSchema, MetadataSchema } from '@happier-dev/session-core/state';
import { fetchSessionMessagesPage } from '@happier-dev/sync-client';
import { createActionExecuteFailureError, parseActionExecuteFailure, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { UsageActionPorts } from '@happier-dev/protocol/actions/executor/usageActions';
import { projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { getUsageQueryKey, resolveUsageQueryPeriod } from '@happier-dev/protocol/inputs/usageQuery';
import { readSessionAccessProjectionRoleV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { readStoredSessionMessageDeliveryResolutionV1, SessionMessageAcceptedDeliveryFactsV1StoredSchema } from '@happier-dev/protocol/sessions/messages/sessionMessageDeliveryResolutionV1';
import { createUsageHistoryEvidenceAdmission, openCurrentUsageHistoryRecords, openUsageHistorySummaries,
    persistUsageHistoryFacts, projectUsageHistoryTranscript, publishUsageHistoryOperationProgress, readUsageHistorySelection,
    parseUsageHistoryHttpErrorBody, readUsageHistoryHttpFailure, readUsageHistoryTranscript, UsageHistoryEntry, type UsageHistorySummaryAvailability, type UsageHistoryEvidenceRead } from '@happier-dev/protocol/usage/usageHistoryRead';
import { readUsageHomeHttpFailure } from '@happier-dev/protocol/usage/usageHomeHttpFailure';
import { getUsageSessionFactKinds } from '@happier-dev/protocol/usage/usageSessionFactKinds';
import { USAGE_SESSION_EVIDENCE_PATH, USAGE_SESSION_EVIDENCE_STREAM_ACCEPT, UsageSessionEvidenceRequestSchema,
    UsageSessionEvidenceResponseSchema, type UsageSessionEvidenceResponse } from '@happier-dev/protocol/usage/usageSessionEvidence';
import { resolveAgentExecutionTargetFromSessionMetadata } from '@happier-dev/agents/runtime/identity/resolveAgentIdFromSessionMetadata';
import { readAcpConfiguredBackendV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/acpConfiguredBackendV1';
import { readUsageAccountingSnapshots } from '@/api/usageAccountingReads';
import { resolveCliAccountContentStorageContext } from '@/api/client/accountKvJsonTransport';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { createHttpStatusError } from '@/api/client/httpStatusError';
import axios from '@/api/client/credentialAxios';
import { configuration } from '@/configuration';
import type { StoredCredentials } from '@/persistence';
import { readSessionAgentState } from '@/session/actions/cliActionDeps/sessionStateReaders';
import { openSessionStoredContent, resolveCredentialSessionContentCrypto, sealSessionStoredContent,
    tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { upsertSessionSystemRecordV1 } from '@/session/transport/http/sessionSystemRecordsHttp';

import { readCliUsageEvidenceStream } from './readCliUsageEvidenceStream';

type EvidenceRow = UsageSessionEvidenceResponse['results'][number];
type ReadPartFailure = Exclude<NonNullable<EvidenceRow['detail']>, { status: 200 }>;
type Request = Readonly<{ method: 'GET' | 'POST' | 'PUT'; path: string; body?: unknown }>;
type HistoryAccount = Readonly<{
    credentials: StoredCredentials;
    serverUrl: string;
    headers(request: Request): Readonly<Record<string, string>>;
}>;

const invalidEvidence = () => createHttpStatusError(502, 'Invalid Usage Session evidence', 'invalid_response');
function failureCode(error: unknown): string {
    return parseActionExecuteFailure(error)?.errorCode
        ?? (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
            ? error.code : 'usage_session_evidence_read_failed');
}

function requirePart<T>(part: { status: 200; body: T } | ReadPartFailure | undefined): T {
    if (!part) throw invalidEvidence();
    if (part.status === 200) return part.body;
    throw createHttpStatusError(part.status, 'Usage Session evidence unavailable', readUsageHistoryHttpFailure(part.status, part.body).errorCode);
}

export function createCliUsageHistoryPort() {
    // The host gives this owner its lifetime. Each Home and requester has independent History.
    const entries = new Map<string, UsageHistoryEntry>();
    return async (request: Parameters<NonNullable<UsageActionPorts['history']>>[0],
        context: Parameters<NonNullable<UsageActionPorts['history']>>[1],
        account: HistoryAccount & Readonly<{ scope: string }>) => {
        const key = JSON.stringify([account.serverUrl, account.scope, getUsageQueryKey(request.query)]);
        let history = entries.get(key);
        if (!history) {
            history = new UsageHistoryEntry();
            if (request.operation === 'read') entries.set(key, history);
        }
        if (request.operation === 'cancel') history.cancel();
        if (request.operation !== 'read') return history.state;
        const entry = history;
        const release = context.operationCancellation?.onRequest(() => entry.cancel());
        let refusal: ActionExecuteFailure | null = null;
        try {
            const result = await entry.read({
                signal: context.signal, errorCode: failureCode,
                onProgress: state => publishUsageHistoryOperationProgress(state, context),
                onFailure: error => { refusal = parseActionExecuteFailure(error); },
                read: signal => readCliUsageHistory(request.query, entry, account, signal),
            });
            return refusal ?? result;
        } finally { release?.(); }
    };
}

async function readCliUsageHistory(
    query: Parameters<NonNullable<UsageActionPorts['history']>>[0]['query'],
    history: UsageHistoryEntry,
    account: HistoryAccount,
    signal: AbortSignal,
) {
    if (!query.includeAccounting || !query.includeSessionEvidence) return;
    const { credentials, serverUrl, headers } = account;
    const readJson = async (method: 'GET' | 'POST', path: string, body?: unknown, accept?: string) => {
        signal.throwIfAborted();
        const response = await axios.request({ url: `${serverUrl}${path}`, method, data: body, signal,
            headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), ...headers({ method, path, body }),
                ...(accept ? { Accept: accept } : {}) },
            validateStatus: () => true, timeout: configuration.sessionControlHttpTimeoutMs });
        const refusal = method === 'GET' ? readUsageHomeHttpFailure(response.status, response.data) : null;
        if (refusal) throw createActionExecuteFailureError(refusal);
        return response;
    };
    let storageRead: ReturnType<typeof resolveCliAccountContentStorageContext> | undefined;
    const readStorage = () => storageRead ??= resolveCliAccountContentStorageContext({ credentials, serverBaseUrl: serverUrl, signal,
        authorizationHeaders: headers({ method: 'GET', path: '/v1/account/encryption/currentness' }) });
    const cryptoFor = (raw: Parameters<typeof resolveCredentialSessionContentCrypto>[1], storage: Awaited<ReturnType<typeof readStorage>>) => {
        const resolved = resolveCredentialSessionContentCrypto(credentials, raw, storage.recipientEnvelopeReadiness);
        if (!resolved.crypto) throw createHttpStatusError(403, 'Usage Session content unavailable', resolved.errorCode);
        return resolved.crypto;
    };
    const openDetails = async (row: EvidenceRow) => {
        const raw = requirePart(row.detail).session;
        const role = readSessionAccessProjectionRoleV1(raw);
        if (role === 'unavailable') throw invalidEvidence();
        if (raw.effectiveAccess?.capabilities.readTranscript === false) {
            throw createHttpStatusError(403, 'Usage Session transcript refused', 'forbidden');
        }
        const storage = await readStorage();
        const crypto = cryptoFor(raw, storage);
        const ownerMetadata = tryDecryptSessionOwnerMetadataView({ credentials, accountEncryptionMode: storage.mode, rawSession: raw });
        const metadata = MetadataSchema.safeParse(ownerMetadata);
        if (role === 'owner' && !metadata.success) throw createHttpStatusError(403, 'Usage Session metadata unavailable', 'metadata_unavailable');
        const state = AgentStateSchema.safeParse(readSessionAgentState({ rawSession: raw, ...crypto }));
        const session = { id: raw.id, seq: raw.seq, active: raw.active, origin: raw.origin, manager: raw.manager,
            createdAt: raw.createdAt, metadataVersion: raw.metadataVersion, agentStateVersion: raw.agentStateVersion,
            metadata: metadata.success ? metadata.data : null, agentState: state.success ? state.data : null,
            ownerMetadata, agentTarget: readAcpConfiguredBackendV1FromMetadata(ownerMetadata)?.backendId ? null
                : resolveAgentExecutionTargetFromSessionMetadata(ownerMetadata),
            sessionTurns: requirePart(row.turns), stateEvidence: crypto.mode === 'plain' ? row.stateEvidence : undefined };
        return { session, crypto };
    };
    const nowMs = Date.now();
    // History selects Sessions from the accounting membership. Its later
    // evidence read opens summaries and transcripts for those Sessions.
    const membershipQuery = { ...query, includeContributions: false, includeCoach: false, includeWorkEvidence: false };
    const accounting = readUsageAccountingSnapshots({ reads: [{ query: membershipQuery, period: resolveUsageQueryPeriod(query, nowMs) }], nowMs,
        post: async (path, body, accept) => ({ response: await readJson('POST', path, body, accept) }),
    }).then(([snapshot]) => {
        if (!snapshot) return null;
        if ('ok' in snapshot) throw createActionExecuteFailureError(snapshot);
        if (snapshot.status === 'error') {
            const errorCode = snapshot.errorCode ?? 'usage_query_failed';
            throw createActionExecuteFailureError({ ok: false, errorCode, error: errorCode,
                ...(snapshot.details === undefined ? {} : { details: snapshot.details }),
                ...(snapshot.failureCause === undefined ? {} : { failureCause: snapshot.failureCause }) });
        }
        return snapshot;
    });
    type Consume = (row: EvidenceRow) => Promise<void>;
    const readEvidence = async (selection: typeof query, ids: readonly string[] | undefined, compact: boolean, consume: Consume): Promise<UsageHistoryEvidenceRead> => {
        signal.throwIfAborted();
        const request = UsageSessionEvidenceRequestSchema.parse({ nowMs, requests: [{ query: selection, sessionIds: ids }],
            ...(compact ? { readWorkFacts: true, workFactKinds: getUsageSessionFactKinds(selection) } : {}) });
        const body = projectNativeJsonValueForTransport(request);
        const path = USAGE_SESSION_EVIDENCE_PATH;
        const response = await axios.post<Readable>(`${serverUrl}${path}`, body, { signal,
            headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), ...headers({ method: 'POST', path, body }),
                'Content-Type': 'application/json', Accept: compact ? USAGE_SESSION_EVIDENCE_STREAM_ACCEPT : 'application/x-ndjson' },
            timeout: configuration.sessionControlHttpTimeoutMs, validateStatus: () => true, responseType: 'stream' });
        try {
            const result: UsageSessionEvidenceResponse = { requests: [], results: [] };
            const admission = createUsageHistoryEvidenceAdmission(request, invalidEvidence);
            const acceptHeader = (requests: UsageSessionEvidenceResponse['requests']) => {
                admission.selection(requests);
                result.requests = requests;
            };
            const acceptRow = async (row: EvidenceRow) => {
                signal.throwIfAborted();
                admission.row(row);
                await consume(row);
            };
            const ndjson = response.status === 200 && String(response.headers['content-type'] ?? '').includes('application/x-ndjson');
            if (ndjson) {
                const interruption = await readCliUsageEvidenceStream({ body: response.data, admission, invalid: invalidEvidence,
                    signal, onRequests: acceptHeader, consume });
                return { ...result, interruption };
            } else {
                let body = '';
                for await (const chunk of response.data.setEncoding('utf8')) body += chunk;
                if (response.status !== 200) {
                    signal.throwIfAborted();
                    const raw = parseUsageHistoryHttpErrorBody(body);
                    const refusal = readUsageHomeHttpFailure(response.status, raw);
                    if (refusal) throw createActionExecuteFailureError(refusal);
                    const { errorCode } = readUsageHistoryHttpFailure(response.status, raw, { phase: 'request' });
                    throw createHttpStatusError(response.status, 'Usage Session evidence unavailable', errorCode);
                }
                const value = UsageSessionEvidenceResponseSchema.parse(JSON.parse(body));
                acceptHeader(value.requests);
                for (const row of value.results) await acceptRow(row);
            }
            admission.finish();
            return result;
        } finally { response.data.destroy(); }
    };
    await readUsageHistorySelection({
        query, history, signal, accounting, failureCode,
        readSummary: (summary, ids) => openUsageHistorySummaries<UsageHistorySummaryAvailability>({
            read: (consume, fallbackIds) => readEvidence(summary, fallbackIds ?? ids, !fallbackIds, consume),
            openCompact: async row => {
                const compact = row.workFacts!;
                const kinds = getUsageSessionFactKinds(summary);
                let crypto: ReturnType<typeof cryptoFor> | undefined;
                const records = await openCurrentUsageHistoryRecords(compact, kinds,
                    async content => openSessionStoredContent({ ...(crypto ??= cryptoFor({
                        ...compact.session, effectiveAccess: compact.session.access,
                    }, await readStorage())), content }), invalidEvidence);
                if (!records || !records.some(record => record.kind === 'work') && row.turns?.status !== 200) return null;
                return { session: compact.session, completeMessageCoverage: kinds.every(kind => records.some(record => record.kind === kind)) };
            },
            openDetail: async row => ({ session: (await openDetails(row)).session, completeMessageCoverage: false }),
        }),
        readTranscripts: async (transcript, ids, consume) => (await readEvidence(transcript, ids, false, consume)).interruption,
        convert: async row => {
            const { session, crypto } = await openDetails(row);
            if (session.active) return false;
            const evidence = await projectUsageHistoryTranscript({ session, mode: crypto.mode, row,
                readSealed: async () => {
                    if (crypto.mode === 'plain' && row.messages?.status === 200) return { complete: false, detail: undefined };
                    const page = requirePart(row.messages);
                    return readUsageHistoryTranscript({ session, firstPage: page, signal, invalidPage: invalidEvidence,
                        open: async page => page.messages.map(message => {
                            const content = openSessionStoredContent({ ...crypto, content: message.content });
                            const delivery = readStoredSessionMessageDeliveryResolutionV1(message.deliveryResolution);
                            const accepted = delivery?.kind === 'provider_accepted'
                                ? SessionMessageAcceptedDeliveryFactsV1StoredSchema.safeParse(openSessionStoredContent({ ...crypto, content: delivery.content })) : undefined;
                            return { id: message.id, localId: message.localId, content, createdAt: message.createdAt,
                                ...(accepted?.success ? { acceptedDelivery: accepted.data } : {}) };
                        }),
                        next: beforeSeq => fetchSessionMessagesPage({ sessionId: session.id, scope: 'all', roles: ['user', 'agent', 'event'], beforeSeq, signal,
                            requestJson: async path => {
                                const page = await readJson('GET', path);
                                if (page.status !== 200) throw createHttpStatusError(page.status, 'Usage Session page unavailable',
                                    readUsageHistoryHttpFailure(page.status, page.data, { phase: 'later_page' }).errorCode);
                                return page.data;
                            } }),
                    });
                } });
            if (!evidence.complete || !evidence.detail) return false;
            return persistUsageHistoryFacts({ session, detail: evidence.detail, signal,
                seal: async (payload, contentVersion) => sealSessionStoredContent({ ...crypto, payload, contentVersion }),
                write: async request => { await upsertSessionSystemRecordV1({ token: credentials.token,
                    serverUrl, sessionId: session.id, request, signal, resolveAuthorizationHeaders: headers }); },
            });
        },
    });
}
