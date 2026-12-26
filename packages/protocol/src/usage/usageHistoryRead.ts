import { projectNativeJsonValueForTransport, sameStrictJsonValue, type JsonValue } from '../json/strictJsonValue.js';
import type { SessionMessagesPageV1 } from '../sessions/messages/sessionMessagesPageV1.js';
import { readSessionReadBatchFailureCodeV1 } from '../sessions/read/sessionReadBatchV1.js';
import { SessionSystemRecordStoredUpsertRequestSchema,
    type SessionSystemRecordStoredUpsertRequest } from '../sessions/system/records/sessionSystemRecordRoutes.js';
import type { SessionSystemRecordContent } from '../sessions/system/records/sessionSystemRecordContent.js';
import { createSessionUsageWorkEvidenceProjector, createUsageSessionFactRecordsV1, readCurrentUsageSessionFactRecordV1,
    projectSessionUsageWorkEvidence, readUsageAccountingSessionMembership, selectUsageQueryWorkEvidenceSessionIds,
    usageQueryNeedsSessionCandidates, UsageSessionFactRecordV1Schema,
    type OpenedUsageMessage, type OpenedUsageSession, type UsageSessionFactRecordV1 } from './usageWorkEvidence.js';
import { getUsageSessionFactRecordAddress, type UsageSessionFactKindV1 } from './usageSessionFactKinds.js';
import type { ActionExecutorContext } from '../actions/actionExecutor.js';
import { getUsageQueryKey, normalizeUsageQuery, type UsageHistoryReadState, type UsageQuery } from '../inputs/usageQuery.js';
import type { z } from '../zodRuntimePolicy.js';
import type { UsageSessionEvidenceRequest, UsageSessionEvidenceResponse, UsageSessionEvidenceResponseSchema } from './usageSessionEvidence.js';
import type { UsageAccountingSourceSnapshot } from './resolveUsagePageAggregation.js';
import { readUsageAuthorityRefusalCode } from './resolveUsagePageAggregation.js';
import { OperationUpdateRequiredV1Schema, type OperationUpdateRequiredV1 } from '../compat/operationUpdateRequiredV1.js';
import { USAGE_QUERY_ACTION_ID_V1 } from './usageActionIdsV1.js';

/** Error bodies are optional. Successful responses still use the strict readers. */
export function parseUsageHistoryHttpErrorBody(text: string): unknown {
    try { return JSON.parse(text); }
    catch { return undefined; }
}

export type UsageHistoryHttpResponsePhase = 'request' | 'later_page';

/** Give each Session evidence HTTP failure one content-free cause across hosts. */
export function readUsageHistoryHttpFailure(status: number, body?: unknown,
    options: Readonly<{ code?: string; phase?: UsageHistoryHttpResponsePhase }> = {}) {
    const bodyErrorCode = readSessionReadBatchFailureCodeV1(body);
    const statusCode = usageHistoryHttpStatusCode(status);
    const { code, phase } = options;
    const requirement = phase ? OperationUpdateRequiredV1Schema.safeParse(body) : undefined;
    const untyped404 = status === 404 && bodyErrorCode === undefined && code === undefined && !requirement?.success;
    const updateRequired: OperationUpdateRequiredV1 | undefined = requirement?.success ? requirement.data
        : phase === 'request' && untyped404 ? { kind: 'update_required', operation: USAGE_QUERY_ACTION_ID_V1,
            component: 'server', reason: 'usage_session_evidence_unsupported' } : undefined;
    // The later transcript page can lose access after the first page was admitted.
    const retryPage = phase === 'later_page' && untyped404;
    const errorCode = updateRequired ? 'update_required' : retryPage ? 'usage_session_evidence_read_failed' : code ?? bodyErrorCode ?? statusCode;
    const retryable = phase
        ? retryPage || (status !== 403 && status !== 404 && !isLastingCoverageReason(errorCode))
        : statusCode === 'server_error' || statusCode === 'rate_limited';
    return { errorCode, bodyErrorCode, retryable, ...(updateRequired ? { updateRequired } : {}) };
}

function usageHistoryHttpStatusCode(status: number) {
    switch (status) {
        case 401: return 'auth_failed';
        case 403: return 'forbidden';
        case 404: return 'not_found';
        case 409: return 'generation_conflict';
        case 429: return 'rate_limited';
        case 408:
        case 425: return 'server_error';
        default: return status >= 500 ? 'server_error' : status >= 400 ? 'client_error' : 'http_error';
    }
}

/** These settled facts need an input or availability change before another attempt can help. */
export function isLastingCoverageReason(code: string): boolean {
    if (readUsageAuthorityRefusalCode(code) !== null) return true;
    switch (code) {
        case 'not_found':
        case 'invalid_response':
        case 'update_required':
        case 'machine_offline':
        case 'session_key_unavailable':
        case 'session_key_invalid':
        case 'session_encryption_not_found':
        case 'scoped_session_encryption_unavailable':
        case 'metadata_unavailable':
        case 'metadata_privacy_upgrade_required':
        case 'agent_state_unavailable':
        case 'encrypted_content_unavailable':
        case 'encrypted_access_pending':
        case 'encrypted_access_needs_repair':
        case 'recipient_encryption_setup_required':
        case 'encryption_material_unavailable':
        case 'usage_work_facts_locked':
        case 'usage_work_facts_mode_mismatch':
        case 'usage_work_facts_corrupt_or_unopenable':
        case 'usage_work_facts_malformed':
            return true;
        default:
            return false;
    }
}

/** The Account resource's history projection; request failures never invent failed Sessions. */
export class UsageHistoryEntry {
    state: UsageHistoryReadState = { status: 'idle', progress: { selected: 0, notRead: 0, completed: 0, failed: 0 } };
    readonly listeners: Set<() => void> = new Set();
    private controller?: AbortController;
    private pending?: Promise<{ state: UsageHistoryReadState; error?: unknown }>;
    private readonly failures = new Map<string, string>();
    private readonly coverageGaps = new Map<string, string>();
    private operationFailure?: string;

    cancel(): void {
        this.controller?.abort();
    }

    async read(input: Readonly<{
        signal?: AbortSignal;
        onProgress?: (state: UsageHistoryReadState) => void;
        onRetire?: (abort: () => void) => () => void;
        read(signal: AbortSignal): Promise<void>;
        errorCode(error: unknown): string;
        onReadSettled?: () => void;
        onFailure?: (error: unknown) => void;
    }>): Promise<UsageHistoryReadState> {
        const notify = () => input.onProgress?.(this.state);
        this.listeners.add(notify);
        let removeCancellation: (() => void) | undefined;
        try {
            if (!this.pending) {
                const controller = new AbortController();
                this.controller = controller;
                const release = input.onRetire?.(() => controller.abort());
                if (input.signal?.aborted) controller.abort();
                this.publish({ status: 'reading', progress: { ...this.state.progress, completed: 0 } });
                this.pending = (async () => {
                    try {
                        await input.read(controller.signal);
                        this.publish({ ...this.state, status: controller.signal.aborted ? 'cancelled'
                            : this.state.errorCode || this.state.progress.notRead || this.state.progress.failed ? 'partial' : 'complete' });
                        input.onReadSettled?.();
                        return { state: this.state };
                    } catch (error) {
                        if (!controller.signal.aborted) this.failed(input.errorCode(error));
                        this.publish({ ...this.state, status: controller.signal.aborted ? 'cancelled' : 'partial' });
                        return { state: this.state, ...(controller.signal.aborted ? {} : { error }) };
                    } finally {
                        release?.();
                        this.controller = undefined;
                        this.pending = undefined;
                    }
                })();
            } else notify();
            const controller = this.controller;
            const abort = () => controller?.abort();
            if (input.signal?.aborted) abort();
            else if (input.signal) {
                input.signal.addEventListener('abort', abort, { once: true });
                removeCancellation = () => input.signal?.removeEventListener('abort', abort);
            }
            const result = await this.pending;
            if (result.error !== undefined) input.onFailure?.(result.error);
            return result.state;
        } finally {
            removeCancellation?.();
            this.listeners.delete(notify);
        }
    }

    /** A new physical read replaces the prior request outcome, retaining Session coverage facts. */
    beginRead(): void {
        this.operationFailure = undefined;
        this.update(this.state.progress);
    }

    publish(state: UsageHistoryReadState): void {
        if (sameStrictJsonValue(this.state, state)) return;
        this.state = state;
        for (const listener of this.listeners) listener();
    }

    private update(progress: UsageHistoryReadState['progress']): void {
        const errorCode = this.operationFailure ?? this.failures.values().next().value ?? this.coverageGaps.values().next().value;
        this.publish({ progress: { ...progress, failed: this.failures.size },
            status: this.state.status === 'reading' ? 'reading' : errorCode ? 'partial' : progress.notRead ? 'idle' : 'complete',
            ...(errorCode ? { errorCode } : {}) });
    }

    coverage(selected: ReadonlySet<string>, notRead: number): void {
        for (const id of this.failures.keys()) if (!selected.has(id)) this.failures.delete(id);
        for (const id of this.coverageGaps.keys()) if (!selected.has(id)) this.coverageGaps.delete(id);
        this.update({ ...this.state.progress, selected: selected.size, notRead });
    }

    converted(sessionId: string): void {
        this.failures.delete(sessionId);
        this.coverageGaps.delete(sessionId);
        const progress = this.state.progress;
        this.update(this.state.status === 'reading' ? { ...progress,
            completed: progress.completed + 1, notRead: Math.max(0, progress.notRead - 1) } : progress);
    }

    succeeded(sessionId: string): void {
        const failed = this.failures.delete(sessionId);
        if (this.coverageGaps.delete(sessionId) || failed) this.update(this.state.progress);
    }

    failed(errorCode: string, sessionId?: string, retryable = !isLastingCoverageReason(errorCode)): void {
        if (sessionId !== undefined) {
            const lasting = !retryable;
            (lasting ? this.failures : this.coverageGaps).delete(sessionId);
            (lasting ? this.coverageGaps : this.failures).set(sessionId, errorCode);
        } else this.operationFailure = errorCode;
        // Keep the request outcome through later coverage publications, without counting Sessions it did not identify.
        this.update(this.state.progress);
    }
}

/** Fold the already-admitted transcript in pages, without retaining its opened bodies. */
export async function readUsageHistoryTranscript(input: Readonly<{
    session: OpenedUsageSession;
    firstPage: SessionMessagesPageV1;
    signal: AbortSignal;
    open(page: SessionMessagesPageV1): Promise<readonly OpenedUsageMessage[]>;
    next(beforeSeq: number): Promise<SessionMessagesPageV1>;
    invalidPage(): Error;
}>) {
    let projector: ReturnType<typeof createSessionUsageWorkEvidenceProjector> | undefined;
    let page = input.firstPage;
    let beforeSeq: number | undefined;
    let complete = true;
    while (true) {
        input.signal.throwIfAborted();
        const opened = await input.open(page);
        complete &&= opened.length === page.messages.length;
        if (page.messages.length === 0 || opened.length > 0) {
            projector ??= createSessionUsageWorkEvidenceProjector(input.session);
            projector.appendPage(opened);
        }
        if (page.hasMore !== true) { complete &&= page.hasMore === false; break; }
        const nextBeforeSeq = page.nextBeforeSeq;
        if (nextBeforeSeq == null || page.messages.length === 0
            || beforeSeq !== undefined && nextBeforeSeq >= beforeSeq) throw input.invalidPage();
        beforeSeq = nextBeforeSeq;
        page = await input.next(beforeSeq);
    }
    return { complete, detail: projector?.finish(complete) };
}

/** Both records spend the same opened Session. Publish Work last as the completion witness. */
export async function persistUsageHistoryFacts(input: Readonly<{
    session: Parameters<typeof createUsageSessionFactRecordsV1>[0];
    detail: Parameters<typeof createUsageSessionFactRecordsV1>[1];
    signal?: AbortSignal;
    kinds?: readonly UsageSessionFactKindV1[];
    seal(payload: JsonValue, contentVersion: 1): Promise<SessionSystemRecordContent>;
    write(payload: SessionSystemRecordStoredUpsertRequest): Promise<void>;
}>): Promise<boolean> {
    const facts = createUsageSessionFactRecordsV1(input.session, input.detail);
    if (!readCurrentUsageSessionFactRecordV1(input.session, facts[0])) return false;
    for (const fact of [...facts].reverse()) {
        if (input.kinds && !input.kinds.includes(fact.kind)) continue;
        input.signal?.throwIfAborted();
        const content = await input.seal(projectNativeJsonValueForTransport(fact), 1);
        input.signal?.throwIfAborted();
        await input.write(SessionSystemRecordStoredUpsertRequestSchema.parse({
            address: getUsageSessionFactRecordAddress(fact.kind), content,
        }));
    }
    return true;
}

export function publishUsageHistoryOperationProgress(state: UsageHistoryReadState, context: ActionExecutorContext): void {
    const progress = { phase: state.status, current: state.progress.completed };
    context.operationProgress?.update(progress);
    context.operationOwnerUpdate?.update({ ...(state.status === 'reading'
        ? { state: 'running' as const, cancellation: 'supported' as const } : {}), progress });
}

type EvidenceRow = UsageSessionEvidenceResponse['results'][number];
export type UsageHistoryEvidenceInterruption = Readonly<{ sessionIds: readonly string[]; error: unknown }>;
export type UsageHistoryEvidenceRead = UsageSessionEvidenceResponse & Readonly<{ interruption?: UsageHistoryEvidenceInterruption }>;
type HistorySummary<T> = Readonly<{ value: T }> | Readonly<{ error: unknown }>;

/** Open a projected selection only against the request that admitted it. */
export function createUsageHistoryEvidenceAdmission(
    request: UsageSessionEvidenceRequest, invalid: () => Error,
) {
    let remaining: Map<string, boolean> | undefined;
    return {
        selection(selections: UsageSessionEvidenceResponse['requests']): void {
            if (remaining || selections.length !== request.requests.length) throw invalid();
            const selected = new Map<string, boolean>();
            for (const [index, selection] of selections.entries()) {
                const demand = request.requests[index]!;
                const ids = new Set(selection.sessionIds);
                if (ids.size !== selection.sessionIds.length || getUsageQueryKey(selection.query) !== getUsageQueryKey(demand.query)
                    || demand.sessionIds && (demand.sessionIds.length !== ids.size || demand.sessionIds.some(id => !ids.has(id)))) {
                    throw invalid();
                }
                for (const id of ids) {
                    if (demand.query.includeSessionEvidence || !selected.has(id)) selected.set(id, demand.query.includeSessionEvidence);
                }
            }
            remaining = selected;
        },
        row(row: EvidenceRow): void {
            if (!remaining) throw invalid();
            const needsTurns = remaining.get(row.sessionId);
            if (needsTurns === undefined || !row.detail && (!request.readWorkFacts || !row.workFacts)
                || row.workFacts && row.workFacts.session.id !== row.sessionId
                || row.detail?.status === 200 && (row.detail.body.session.id !== row.sessionId || needsTurns && !row.turns)
                || row.turns?.status === 200 && row.turns.body.sessionId !== row.sessionId) throw invalid();
            remaining.delete(row.sessionId);
        },
        interrupted(error: unknown): UsageHistoryEvidenceInterruption | undefined {
            if (!remaining) throw error;
            if (remaining.size > 0) return { sessionIds: [...remaining.keys()], error };
        },
        finish(): void {
            if (!remaining || remaining.size) throw invalid();
        },
    };
}

export async function discoverUsageHistorySelection<T extends Readonly<{ ids: readonly string[] }>>(input: Readonly<{
    query: UsageQuery;
    accounting: Promise<UsageAccountingSourceSnapshot | null>;
    discover(summary: UsageQuery): Promise<T>;
}>) {
    const { query } = input;
    const selection = usageQueryNeedsSessionCandidates(query)
        ? input.discover(normalizeUsageQuery({ ...query, includeTranscriptEvidence: false })) : undefined;
    const [discovered, accounting] = await Promise.all([selection, input.accounting]);
    if (!accounting) return null;
    const ids = selectUsageQueryWorkEvidenceSessionIds({
        query, sessions: discovered?.ids.map(id => ({ id })) ?? [],
        contributions: accounting.value?.contributions, sessionMembership: readUsageAccountingSessionMembership(accounting.value),
    });
    return { ids, discovered };
}

export type OpenedUsageHistorySummaries<T> = Readonly<{
    body: z.infer<typeof UsageSessionEvidenceResponseSchema>;
    inputs: ReadonlyMap<string, HistorySummary<T>>;
}>;

/** A missing compact input borrows the ordinary Session snapshot for the same admitted id. */
export async function openUsageHistorySummaries<T>(input: Readonly<{
    read(consume: (row: EvidenceRow) => Promise<void>, fallbackIds?: readonly string[]): Promise<UsageHistoryEvidenceRead>;
    prepareRow?(row: EvidenceRow): Promise<void>;
    openCompact(row: EvidenceRow): Promise<T | null>;
    openDetail(row: EvidenceRow): Promise<T>;
}>): Promise<OpenedUsageHistorySummaries<T>> {
    const inputs = new Map<string, HistorySummary<T>>();
    const missing: string[] = [];
    const open = async (row: EvidenceRow) => {
        await input.prepareRow?.(row);
        try {
            const value = row.workFacts ? await input.openCompact(row) : await input.openDetail(row);
            if (value !== null) inputs.set(row.sessionId, { value });
            else missing.push(row.sessionId);
        } catch (error) {
            inputs.set(row.sessionId, { error });
        }
    };
    const recordInterruption = (result: UsageHistoryEvidenceRead) => {
        if (!result.interruption) return;
        for (const id of result.interruption.sessionIds) inputs.set(id, { error: result.interruption.error });
    };
    const body = await input.read(open);
    recordInterruption(body);
    if (missing.length) recordInterruption(await input.read(open, missing));
    return { body, inputs };
}

/** Open only the two requested facts for the admitted Session version. */
export async function openCurrentUsageHistoryRecords(
    compact: NonNullable<EvidenceRow['workFacts']>,
    requested: readonly UsageSessionFactKindV1[],
    open: (content: SessionSystemRecordContent) => Promise<unknown>,
    invalid: () => Error,
): Promise<readonly UsageSessionFactRecordV1[] | null> {
    if (compact.records.length !== requested.length || requested.some(kind => compact.records.filter(record => record.kind === kind).length !== 1)) {
        throw invalid();
    }
    const facts: UsageSessionFactRecordV1[] = [];
    for (const record of compact.records) {
        if (record.content === null) continue;
        const parsed = UsageSessionFactRecordV1Schema.safeParse(await open(record.content));
        if (!parsed.success) return null;
        if (parsed.data.kind !== record.kind) throw invalid();
        const current = readCurrentUsageSessionFactRecordV1(compact.session, parsed.data);
        if (current) facts.push(current);
    }
    return facts;
}

/** Automatic conversion and unread History coverage use the same demand. */
export function readsUnconvertedTranscriptsOnOpen(query: UsageQuery): boolean {
    const relative = query.period.relative;
    // A Session detail can span all time while still asking to read exactly one transcript.
    return !query.deferUnconvertedTranscripts
        && ((query.includeTranscriptEvidence && query.session?.length === 1) || (relative !== '90days' && relative !== 'all'));
}

export type UsageHistorySummaryAvailability = Readonly<{
    session: Pick<OpenedUsageSession, 'active'>;
    completeMessageCoverage: boolean;
    workFactsPersisted?: boolean;
}>;

export function canReadUnconvertedSessionHistory(value: UsageHistorySummaryAvailability, available: boolean): boolean {
    return value.session.active !== true && available && (!value.completeMessageCoverage || value.workFactsPersisted === false);
}

/** Plain evidence is already folded at Home. Sealed evidence uses the scoped Session opener. */
export async function projectUsageHistoryTranscript(input: Readonly<{
    session: OpenedUsageSession;
    mode: 'plain' | 'e2ee' | undefined;
    row?: EvidenceRow;
    readSealed(): ReturnType<typeof readUsageHistoryTranscript>;
}>) {
    const { session, row } = input;
    if (input.mode === 'plain' && row?.messageEvidence !== undefined) {
        const { messageEvidence } = row;
        const complete = row.messagesComplete === true;
        return { complete, messageEvidence, detail: projectSessionUsageWorkEvidence(session, undefined,
            { messageEvidence, messagesComplete: complete }) };
    }
    const { complete, detail } = await input.readSealed();
    return { complete, detail, ...(detail ? { messageEvidence: { acceptedInputs: detail.acceptedInputs,
        phaseEvents: detail.phaseEvents, coach: detail.coach, collaboration: detail.collaboration } } : {}) };
}

/** One admitted read selects summaries before requesting only unfinished, finalized transcripts. */
export async function readUsageHistorySelection<T extends UsageHistorySummaryAvailability>(input: Readonly<{
    query: UsageQuery;
    accounting: Promise<UsageAccountingSourceSnapshot | null>;
    history: UsageHistoryEntry;
    signal: AbortSignal;
    readSummary(query: UsageQuery, ids?: readonly string[]): Promise<OpenedUsageHistorySummaries<T>>;
    readTranscripts(query: UsageQuery, ids: readonly string[], consume: (row: EvidenceRow) => Promise<void>): Promise<UsageHistoryEvidenceInterruption | void>;
    convert(row: EvidenceRow): Promise<boolean>;
    failureCode(error: unknown): string;
}>) {
    const { query, history, signal } = input;
    history.beginRead();
    const selection = await discoverUsageHistorySelection({ query, accounting: input.accounting, discover: async summaryQuery => {
        const summary = await input.readSummary(summaryQuery);
        return { ids: summary.body.requests[0]!.sessionIds, inputs: summary.inputs };
    } });
    if (!selection) return;
    signal.throwIfAborted();
    const { ids, discovered } = selection;
    const opened = new Map(discovered?.inputs);
    const missingIds = ids.filter(id => !opened.has(id));
    const summaryQuery = normalizeUsageQuery({ ...query, includeTranscriptEvidence: false });
    if (missingIds.length) {
        const missing = await input.readSummary(summaryQuery, missingIds);
        for (const [id, row] of missing.inputs) opened.set(id, row);
    }
    const selected = new Set(ids);
    const unfinished: string[] = [];
    for (const id of selected) {
        const row = opened.get(id);
        if (!row) {
            history.failed('invalid_response', id);
        } else if ('error' in row) {
            history.failed(input.failureCode(row.error), id);
        } else if (canReadUnconvertedSessionHistory(row.value, true)) {
            unfinished.push(id);
        } else if (row.value.completeMessageCoverage) {
            history.succeeded(id);
        }
    }
    history.coverage(selected, readsUnconvertedTranscriptsOnOpen(query) ? 0 : unfinished.length);
    if (!unfinished.length) return;
    const transcriptQuery = normalizeUsageQuery({ ...query, includeTranscriptEvidence: true });
    const interruption = await input.readTranscripts(transcriptQuery, unfinished, async row => {
        signal.throwIfAborted();
        try {
            if (await input.convert(row)) history.converted(row.sessionId);
        } catch (error) {
            signal.throwIfAborted();
            history.failed(input.failureCode(error), row.sessionId);
        }
    });
    if (interruption) {
        for (const id of interruption.sessionIds) history.failed(input.failureCode(interruption.error), id);
    }
}
