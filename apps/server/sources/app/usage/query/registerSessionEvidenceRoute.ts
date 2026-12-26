import { resolveUsageQueryPeriod } from '@happier-dev/protocol/inputs/usageQuery';
import { USAGE_SESSION_EVIDENCE_PATH, UsageSessionEvidenceRequestSchema, UsageSessionEvidenceResponseSchema,
    createPackedUsageWorkEvidenceStreamProjector, createUsageSessionEvidenceFrameProjector, readUsageSessionEvidenceSessionIds, readUsageSessionEvidenceStreamFormat,
    USAGE_WORK_EVIDENCE_PACKED_MEDIA_TYPE,
    type UsageSessionEvidenceRequest, type UsageSessionEvidenceResponse } from '@happier-dev/protocol/usage/usageSessionEvidence';
import { getUsageSessionFactKinds, getUsageSessionFactRecordAddress, USAGE_SESSION_FACT_KINDS } from '@happier-dev/protocol/usage/usageSessionFactKinds';
import { SESSION_SYSTEM_RECORDS_PROTOCOL_HTTP_HEADER, SESSION_SYSTEM_RECORDS_PROTOCOL_V1_HTTP_HEADER_VALUE } from '@happier-dev/protocol/sessions/system/records/sessionSystemRecordRoutes';
import { USAGE_COLLABORATION_TOOL_LEAF_KEYS, projectSessionUsageWorkEvidence, usageQueryNeedsSessionCandidates,
    UsageSessionPermissionRequestProjectionSchema, UsageSessionPermissionCompletedProjectionSchema,
    projectUsageSessionStateEvidenceFromRequests, type UsageSessionPermissionRequestProjection,
    type UsageSessionPermissionCompletedProjection,
    type UsageSessionMessageEvidence, type UsageSessionMessageProjection } from '@happier-dev/protocol/usage/usageWorkEvidence';
import type { Fastify } from '@/app/api/types';
import { readSessionAccessAuthenticationFromRequest } from '@/app/session/access/sessionAccessAuthentication';
import { readAccountStoredContentCompatibilityForHttpRequest } from '@/app/clientCompatibility/accountStoredContentCompatibility';
import { readSessionDetails } from '@/app/api/routes/session/registerSessionListingRoutes';
import { readSessionTurnsBatch } from '@/app/api/routes/session/readSessionTurns';
import { readSessionMessagePages } from '@/app/api/routes/session/readSessionMessagePages';
import { sessionTranscriptReadDenial, type SessionTranscriptAccessWitness } from '@/app/session/access/readSessionTranscriptRows';
import { applySessionTranscriptPublicationCeiling, hasSessionTranscriptPublicationLiveFacts,
    resolveSessionTranscriptPublicationCeiling, resolveSessionTranscriptPublicationRecencyMs } from '@/app/session/sessionTranscriptPublicationPolicy';
import { projectSessionEffectiveAccessV1, SESSION_ACCESS_SESSION_BATCH_SIZE } from '@/app/session/access/sessionAccess';
import { projectViewerSessionDataKey } from '@/app/session/encryption/sessionDataKeyEnvelopePersistence';
import { prepareActorSessionSystemRecordBatchesV1 } from '@/app/session/systemRecords/sessionSystemRecordService';
import { sessionSystemRecordV1ErrorStatus } from '@/app/session/systemRecords/sessionSystemRecordSerialization';
import { inReadSnapshot } from '@/storage/inTx';
import { readDatabaseErrorCode } from '@/storage/transactionErrors';
import { createSessionEvidenceWindowSelectorInTx, readSessionEvidenceCandidateIdsInTx, selectSessionEvidenceSubjectsInTx } from './selectSessionEvidenceSubjects';
import { readSessionMessageEvidenceRowsInTx, type UsageMessageEvidenceStorageRow } from './readSessionMessageEvidenceRows';
import { readUsageSessionMessageProjection } from './messageEvidenceProjection';
import { readSessionStateEvidenceRowsInTx, type UsageStateEvidenceStorageRow } from './readSessionStateEvidenceRows';
import { Readable } from 'node:stream';

/** Query demand owns the selected subjects and content-free read; Session owners admit the detail and transcript capabilities. */
export function registerSessionEvidenceRoute(app: Fastify): void {
    app.post<{ Body: UsageSessionEvidenceRequest; Reply: UsageSessionEvidenceResponse | Readable }>(USAGE_SESSION_EVIDENCE_PATH, {
        preHandler: app.authenticate,
        schema: { body: UsageSessionEvidenceRequestSchema, response: { 200: UsageSessionEvidenceResponseSchema } },
    }, async (request, reply) => {
        const authentication = readSessionAccessAuthenticationFromRequest(request);
        const compatibility = readAccountStoredContentCompatibilityForHttpRequest(request);
        const readExplicitIds = (demand: UsageSessionEvidenceRequest['requests'][number]) =>
            demand.sessionIds ?? (demand.query.session === null ? undefined
                : typeof demand.query.session === 'string' ? [demand.query.session] : demand.query.session);
        const needsCandidateSelection = request.body.requests.some(demand =>
            readExplicitIds(demand) === undefined && usageQueryNeedsSessionCandidates(demand.query));
        const selected = !needsCandidateSelection
            ? request.body.requests.map(demand => {
                const explicit = readExplicitIds(demand);
                return { query: demand.query, sessionIds: explicit !== undefined ? [...new Set(explicit)] : [] };
            })
            : await inReadSnapshot(async tx => {
            const selectWindowSubjects = createSessionEvidenceWindowSelectorInTx(tx, {
                accountId: request.userId, authentication, nowMs: request.body.nowMs,
            });
            // Pre-admit the union of named-wake candidate session IDs once for the batch and
            // memoize candidate window selections across identical (window, candidates) demands.
            const candidatePool = new Set<string>();
            for (const demand of request.body.requests) {
                const explicit = readExplicitIds(demand);
                if (explicit === undefined && usageQueryNeedsSessionCandidates(demand.query) && demand.candidateSessionIds !== undefined) {
                    for (const candidateId of demand.candidateSessionIds) candidatePool.add(candidateId);
                }
            }
            const admittedCandidateIds = candidatePool.size > 0
                ? new Set(await readSessionEvidenceCandidateIdsInTx(tx, {
                    accountId: request.userId,
                    authentication,
                    candidateIds: [...candidatePool],
                }))
                : new Set<string>();
            const candidateWindows = new Map<string, string[]>();
            const result: UsageSessionEvidenceResponse['requests'] = [];
            for (const demand of request.body.requests) {
                if (reply.raw.destroyed) break;
                const explicit = readExplicitIds(demand);
                // A named wake asks only whether those Sessions join the window.
                let sessionIds: string[];
                if (explicit !== undefined) {
                    sessionIds = [...new Set(explicit)];
                } else if (!usageQueryNeedsSessionCandidates(demand.query)) {
                    sessionIds = [];
                } else if (demand.candidateSessionIds === undefined) {
                    sessionIds = await selectWindowSubjects(demand.query);
                } else {
                    const admittedForDemand: string[] = [];
                    const seen = new Set<string>();
                    for (const id of demand.candidateSessionIds) {
                        if (admittedCandidateIds.has(id) && !seen.has(id)) {
                            seen.add(id);
                            admittedForDemand.push(id);
                        }
                    }
                    if (admittedForDemand.length === 0) {
                        sessionIds = [];
                    } else {
                        const period = resolveUsageQueryPeriod(demand.query, request.body.nowMs);
                        const sortedCandidates = [...admittedForDemand].sort();
                        const windowKey = JSON.stringify({
                            start: period.startMs ?? 0,
                            end: period.endMs ?? request.body.nowMs,
                            agents: demand.query.agents,
                            machines: demand.query.machines,
                            candidates: sortedCandidates,
                        });
                        const cached = candidateWindows.get(windowKey);
                        if (cached !== undefined) {
                            sessionIds = cached;
                        } else {
                            sessionIds = await selectSessionEvidenceSubjectsInTx(tx, {
                                accountId: request.userId,
                                query: demand.query,
                                nowMs: request.body.nowMs,
                                candidateIds: admittedForDemand,
                            });
                            candidateWindows.set(windowKey, sessionIds);
                        }
                    }
                }
                result.push({ query: demand.query, sessionIds });
            }
            return result;
        });
        if (reply.raw.destroyed) { reply.hijack(); return; }
        const ids = readUsageSessionEvidenceSessionIds(selected);
        const disconnected = () => reply.raw.destroyed;
        const unavailable = (reason: unknown) => ({ status: 503 as const,
            body: { error: readDatabaseErrorCode(reason) ?? 'session_read_unavailable' } });
        const evidenceIds = new Set(selected.flatMap(row => row.query.includeSessionEvidence ? row.sessionIds : []));
        const workEvidenceIds = new Set(selected.flatMap(row => row.query.includeWorkEvidence ? row.sessionIds : []));
        const transcriptIds = new Set(selected.flatMap(row => row.query.includeSessionEvidence && row.query.includeTranscriptEvidence ? row.sessionIds : []));
        const includeRevisions = request.headers[SESSION_SYSTEM_RECORDS_PROTOCOL_HTTP_HEADER] === SESSION_SYSTEM_RECORDS_PROTOCOL_V1_HTTP_HEADER_VALUE;
        const factKinds = [...new Set(request.body.workFactKinds ?? getUsageSessionFactKinds({ includeCoach: false }))];
        const kindsByLocalId = new Map<string, typeof factKinds[number]>(factKinds.map(kind => [getUsageSessionFactRecordAddress(kind).localId, kind]));
        const workAddress = getUsageSessionFactRecordAddress('work');
        let workRecords: ReturnType<typeof prepareActorSessionSystemRecordBatchesV1> | undefined;
        const readWorkBatch = async (batch: readonly string[]): Promise<UsageSessionEvidenceResponse['results']> => {
            const readRecords = await (workRecords ??= prepareActorSessionSystemRecordBatchesV1({
                actorUserId: request.userId, authentication, sessionIds: ids,
                addresses: (includeRevisions ? USAGE_SESSION_FACT_KINDS : factKinds).map(getUsageSessionFactRecordAddress),
            }));
            if (disconnected()) return [];
            const records = await readRecords(batch);
            if (disconnected()) return [];
            const transcriptAccess = new Map<string, SessionTranscriptAccessWitness>();
            for (const id of batch) {
                const record = records.get(id);
                // Saved Work intervals omit native turn provenance. The Run length
                // owner needs it to exclude failed carriers that never started.
                if (record?.ok && evidenceIds.has(id) && record.records.some(row => row.address.localId === workAddress.localId
                    && (!row.record || workEvidenceIds.has(id)))) {
                    transcriptAccess.set(id, { row: record.session, decision: record.transcriptDecision });
                }
            }
            const turns = transcriptAccess.size > 0
                ? await readSessionTurnsBatch({ userId: request.userId, authentication,
                    sessionIds: [...transcriptAccess.keys()], transcriptAccess })
                : new Map<string, Awaited<ReturnType<typeof readSessionTurnsBatch>> extends Map<string, infer V> ? V : never>();
            return batch.map(sessionId => {
                const record = records.get(sessionId);
                if (!record) return { sessionId, detail: unavailable(undefined) };
                if (!record.ok) {
                    const databaseError = readDatabaseErrorCode(record.cause);
                    return { sessionId, detail: databaseError ? { status: 503, body: { error: databaseError } }
                        : { status: sessionSystemRecordV1ErrorStatus(record.code),
                            body: { error: 'Plugin Session system record operation failed', code: record.code } } };
                }
                const session = record.session;
                const turn = turns.get(sessionId);
                return { sessionId, workFacts: { session: {
                    id: session.id,
                    seq: applySessionTranscriptPublicationCeiling(session.seq, session),
                    createdAt: session.createdAt.getTime(),
                    updatedAt: resolveSessionTranscriptPublicationRecencyMs({ createdAt: session.createdAt, liveRecencyAt: session.updatedAt }, session),
                    active: hasSessionTranscriptPublicationLiveFacts(session) && session.active,
                    metadataVersion: session.metadataVersion,
                    agentStateVersion: session.agentStateVersion,
                    metadataLayoutVersion: session.metadataLayoutVersion,
                    encryptionMode: session.encryptionMode,
                    dataEncryptionKey: projectViewerSessionDataKey(session),
                    viewerRole: record.transcriptDecision.access.level === 'owner' ? 'owner' : 'recipient',
                    access: projectSessionEffectiveAccessV1(record.transcriptDecision.access),
                }, records: record.records.flatMap(({ address, record }) => {
                    const kind = kindsByLocalId.get(address.localId);
                    return kind ? [{ kind, content: record?.content ?? null }] : [];
                }) },
                ...(includeRevisions ? { workFactRevisions: {
                    work: record.records.find(row => row.address.localId === workAddress.localId)?.record?.revision ?? null,
                    coach: record.records.find(row => row.address.localId === getUsageSessionFactRecordAddress('coach').localId)?.record?.revision ?? null,
                } } : {}),
                ...(turn ? { turns: turn.status === 'fulfilled' ? turn.value : unavailable(turn.reason) } : {}) };
            });
        };
        const readDetailBatch = async (batch: readonly string[]): Promise<UsageSessionEvidenceResponse['results']> => {
            const privateStateIds = new Set<string>();
            const transcriptAccess = new Map<string, SessionTranscriptAccessWitness>();
            const details = await readSessionDetails({ userId: request.userId, authentication, sessionIds: batch,
                accessProjectionVersion: 1, storedContentCompatibility: compatibility, includePrivateRuleProjection: false,
                usageProjection: true, onUsageStateAdmission: (id, admitted) => { if (admitted) privateStateIds.add(id); } }, { transcriptAccess });
            const readableIds = batch.filter(id => { const detail = details.get(id); return detail?.status === 'fulfilled' && detail.value.status === 200; });
            const plainIds = readableIds.filter(id => { const result = details.get(id); return transcriptIds.has(id)
                && result?.status === 'fulfilled' && result.value.status === 200 && result.value.body.session.encryptionMode === 'plain'; });
            const plainIdSet = new Set(plainIds);
            const opaqueIds = readableIds.filter(id => transcriptIds.has(id) && !plainIdSet.has(id));
            const stateIds = readableIds.filter(id => { const detail = details.get(id); return evidenceIds.has(id)
                && detail?.status === 'fulfilled' && detail.value.status === 200 && detail.value.body.session.encryptionMode === 'plain'; });
            if (disconnected()) return [];
            const readState = async () => {
                const rows = new Map<string, UsageStateEvidenceStorageRow>();
                const failures = new Map<string, ReturnType<typeof unavailable>>();
                try {
                    const captured = await inReadSnapshot(tx => readSessionStateEvidenceRowsInTx(tx,
                        stateIds.map(id => ({ id, privateState: privateStateIds.has(id) }))), { singleStatementRead: true });
                    for (const row of captured) rows.set(row.id, row);
                } catch (reason) {
                    for (const id of stateIds) failures.set(id, unavailable(reason));
                }
                return { rows, failures };
            };
            const readPlain = async () => {
                const denied = new Map<string, ReturnType<typeof sessionTranscriptReadDenial> | ReturnType<typeof unavailable>>();
                const subjects = plainIds.flatMap(id => {
                    const witness = transcriptAccess.get(id);
                    if (witness?.decision.status === 'allowed') return [{ id, maximumSeq: resolveSessionTranscriptPublicationCeiling(witness.row) }];
                    denied.set(id, sessionTranscriptReadDenial(witness?.decision));
                    return [];
                });
                if (subjects.length === 0) return { rows: [], admitted: new Set<string>(), denied };
                try {
                    const rows = await inReadSnapshot(tx => readSessionMessageEvidenceRowsInTx(tx, subjects, USAGE_COLLABORATION_TOOL_LEAF_KEYS),
                        { singleStatementRead: true });
                    return { rows, admitted: new Set(subjects.map(({ id }) => id)), denied };
                } catch (reason) {
                    for (const { id } of subjects) denied.set(id, unavailable(reason));
                    return { rows: [], admitted: new Set<string>(), denied };
                }
            };
            const turnIds = readableIds.filter(id => evidenceIds.has(id));
            const captures = await Promise.allSettled([
                turnIds.length > 0
                    ? readSessionTurnsBatch({ userId: request.userId, authentication, transcriptAccess, sessionIds: turnIds })
                    : Promise.resolve(new Map<string, Awaited<ReturnType<typeof readSessionTurnsBatch>> extends Map<string, infer V> ? V : never>()),
                stateIds.length > 0
                    ? readState()
                    : Promise.resolve({ rows: new Map<string, UsageStateEvidenceStorageRow>(), failures: new Map<string, ReturnType<typeof unavailable>>() }),
                opaqueIds.length > 0
                    ? readSessionMessagePages({ userId: request.userId, authentication,
                        sessionIds: opaqueIds, previewRequest: request, includeAccountActors: false }, { transcriptAccess })
                    : Promise.resolve(new Map<string, Awaited<ReturnType<typeof readSessionMessagePages>> extends Map<string, infer V> ? V : never>()),
                plainIds.length > 0
                    ? readPlain()
                    : Promise.resolve({ rows: [] as UsageMessageEvidenceStorageRow[], admitted: new Set<string>(),
                        denied: new Map<string, ReturnType<typeof sessionTranscriptReadDenial> | ReturnType<typeof unavailable>>() }),
            ]);
            if (disconnected()) return [];
            const [turnResult, stateResult, opaqueResult, plainResult] = captures;
            const readCapture = <T>(result: PromiseSettledResult<T>): T => {
                if (result.status === 'rejected') throw result.reason;
                return result.value;
            };
            const turns = readCapture(turnResult);
            const stateCapture = readCapture(stateResult);
            const opaque = readCapture(opaqueResult);
            const plainCapture = readCapture(plainResult);
            const messages = new Map<string, UsageSessionMessageProjection[]>();
            const malformed = new Set<string>();
            for (const row of plainCapture.rows) {
                if (row.envelopeType !== 'plain') { malformed.add(row.sessionId); continue; }
                if (row.recordType === 'acp' && typeof row.nativeAgentId !== 'string') malformed.add(row.sessionId);
                const value = readUsageSessionMessageProjection({ ...row,
                    createdAt: row.createdAt instanceof Date ? row.createdAt.getTime() : Number(row.createdAt) });
                if (!value) { malformed.add(row.sessionId); continue; }
                const group = messages.get(row.sessionId) ?? [];
                group.push(value); messages.set(row.sessionId, group);
            }
            const results: UsageSessionEvidenceResponse['results'] = [];
            for (const sessionId of batch) {
                const detail = details.get(sessionId);
                const result: UsageSessionEvidenceResponse['results'][number] = { sessionId,
                    detail: stateCapture.failures.get(sessionId) ?? (!detail ? unavailable(undefined) : detail.status === 'rejected' ? unavailable(detail.reason) : detail.value) };
                const turn = turns.get(sessionId);
                if (turn) result.turns = turn.status === 'fulfilled' ? turn.value : unavailable(turn.reason);
                const state = stateCapture.rows.get(sessionId);
                if (state && Number(state.known) === 1 && Number(state.malformed) === 0 && result.turns?.status === 200) {
                    const readMap = <T>(value: unknown, parse: (entry: unknown) => { success: boolean; data?: T }): Record<string, T> | null => {
                        let opened: unknown = value;
                        if (typeof value === 'string') { try { opened = JSON.parse(value); } catch { return null; } }
                        if (!opened || typeof opened !== 'object' || Array.isArray(opened)) return null;
                        const admitted: Record<string, T> = Object.create(null);
                        for (const [key, entry] of Object.entries(opened)) {
                            const parsed = parse(entry);
                            if (!key || !parsed.success || parsed.data === undefined) return null;
                            admitted[key] = parsed.data;
                        }
                        return admitted;
                    };
                    const requestMap = (value: unknown) => readMap<UsageSessionPermissionRequestProjection>(value,
                        entry => UsageSessionPermissionRequestProjectionSchema.safeParse(entry));
                    const completedMap = (value: unknown) => readMap<UsageSessionPermissionCompletedProjection>(value,
                        entry => UsageSessionPermissionCompletedProjectionSchema.safeParse(entry));
                    const sharedRequests = requestMap(state.sharedRequests), privateRequests = requestMap(state.privateRequests);
                    const sharedCompleted = completedMap(state.sharedCompleted), privateCompleted = completedMap(state.privateCompleted);
                    if (sharedRequests && privateRequests && sharedCompleted && privateCompleted) {
                        result.stateEvidence = projectUsageSessionStateEvidenceFromRequests({ sessionId,
                            machineId: typeof state.machineId === 'string' ? state.machineId : null,
                            turns: result.turns.body.turns, requests: { ...sharedRequests, ...privateRequests },
                            completedRequests: { ...sharedCompleted, ...privateCompleted } });
                    }
                }
                const page = opaque.get(sessionId);
                if (page) {
                    const messagePage = page.status === 'fulfilled' ? page.value : unavailable(page.reason);
                    result.messages = messagePage;
                    result.messagesComplete = messagePage.status === 200 && !messagePage.body.hasMore;
                }
                const denial = plainCapture.denied.get(sessionId);
                if (denial) { result.messages = denial; result.messagesComplete = false; }
                if (plainCapture.admitted.has(sessionId)) {
                    const complete = !malformed.has(sessionId) && result.turns?.status === 200;
                    const projections = messages.get(sessionId) ?? [];
                    result.messagesComplete = complete;
                    if (!complete && !projections.length) result.messageEvidence = {};
                    if (complete || projections.length) {
                        const projected = projectSessionUsageWorkEvidence({ id: sessionId, metadata: null, agentState: null,
                            ...(result.turns?.status === 200 ? { sessionTurns: result.turns.body } : {}) }, undefined,
                        { messageProjections: projections, messagesComplete: complete });
                        const evidence: UsageSessionMessageEvidence = {
                            ...(projected.acceptedInputs === undefined ? {} : { acceptedInputs: projected.acceptedInputs }),
                            ...(projected.phaseEvents === undefined ? {} : { phaseEvents: projected.phaseEvents }),
                            ...(projected.coach === undefined ? {} : { coach: projected.coach }),
                            ...(projected.collaboration === undefined ? {} : { collaboration: projected.collaboration }),
                        };
                        result.messageEvidence = evidence;
                    }
                }
                results.push(result);
            }
            return results;
        };

        const readBatch = request.body.readWorkFacts ? readWorkBatch : readDetailBatch;
        async function* readResults(): AsyncGenerator<UsageSessionEvidenceResponse['results'][number]> {
            for (let offset = 0; offset < ids.length && !disconnected(); offset += SESSION_ACCESS_SESSION_BATCH_SIZE) {
                const batch = ids.slice(offset, offset + SESSION_ACCESS_SESSION_BATCH_SIZE);
                const results = await readBatch(batch).catch(reason => batch.map(sessionId => ({ sessionId, detail: unavailable(reason) })));
                if (disconnected()) return;
                yield* results;
            }
        }

        reply.header('Cache-Control', 'no-store');
        const format = readUsageSessionEvidenceStreamFormat(request.headers.accept);
        if (format === 'work-packed' && request.body.readWorkFacts) {
            async function* frames() {
                const projector = createPackedUsageWorkEvidenceStreamProjector(selected, ids);
                yield projector.header;
                for await (const row of readResults()) yield projector.row(row);
                if (!disconnected()) projector.finish();
            }
            return reply.type(USAGE_WORK_EVIDENCE_PACKED_MEDIA_TYPE).send(Readable.from(frames(), { highWaterMark: 1 }));
        }
        if (format) {
            const dictionary = format === 'work-access' && request.body.readWorkFacts === true;
            async function* frames() {
                const projector = createUsageSessionEvidenceFrameProjector(selected, dictionary);
                yield JSON.stringify(projector.header) + '\n';
                for await (const row of readResults()) yield JSON.stringify(projector.row(row)) + '\n';
            }
            return reply.type('application/x-ndjson').send(Readable.from(frames(), { highWaterMark: 1 }));
        }
        const results: UsageSessionEvidenceResponse['results'] = [];
        for await (const row of readResults()) results.push(row);
        if (disconnected()) { reply.hijack(); return; }
        return reply.send({ requests: selected, results });
    });
}
