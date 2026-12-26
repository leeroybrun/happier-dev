import { z } from '../zodRuntimePolicy.js';
import { SessionSystemRecordRevisionSchema } from '../sessions/system/records/sessionSystemRecordRevision.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { UsageQuerySchema, usageQueryToAnalyticsRequest, type UsageQuery } from '../inputs/usageQuery.js';
import { SessionReadBatchResultV1Schema } from '../sessions/read/sessionReadBatchV1.js';
import { UsageSessionMessageEvidenceSchema, UsageSessionStateEvidenceSchema,
    type UsageSessionMessageEvidence, type UsageSessionStateEvidence } from './usageWorkEvidence.js';
import { SessionSystemRecordContentSchema } from '../sessions/system/records/sessionSystemRecordContent.js';
import { SessionEffectiveAccessV1Schema } from '../sessions/access/sessionEffectiveAccessV1.js';
import { UsageSessionFactKindV1Schema, getUsageSessionFactKinds } from './usageSessionFactKinds.js';
import { createUsageNdjsonFramer } from './usageNdjson.js';
import { createOpaqueJsonFrameV1, createOpaqueJsonFramerV1, readOpaqueJsonFrameV1 } from '../storage/opaqueJsonFrameV1.js';

export const USAGE_SESSION_EVIDENCE_PATH = '/v2/usage/session-evidence';
const NDJSON = 'application/x-ndjson';
const WORK_ACCESS_DICTIONARY = 'work-access=dictionary';
export const USAGE_SESSION_EVIDENCE_STREAM_ACCEPT = `${NDJSON}; ${WORK_ACCESS_DICTIONARY}`;
export const USAGE_WORK_EVIDENCE_PACKED_MEDIA_TYPE = 'application/vnd.happier.usage-work-evidence.v1';
export const USAGE_WORK_EVIDENCE_PACKED_ACCEPT = `${USAGE_WORK_EVIDENCE_PACKED_MEDIA_TYPE}, ${USAGE_SESSION_EVIDENCE_STREAM_ACCEPT}`;

export function readUsageSessionEvidenceStreamFormat(accept: string | undefined): 'legacy' | 'work-access' | 'work-packed' | undefined {
    if (accept?.split(',').some(value => value.trim() === USAGE_WORK_EVIDENCE_PACKED_MEDIA_TYPE)) return 'work-packed';
    const parameters = accept?.split(',').map(value => value.split(';').map(part => part.trim()))
        .filter(parts => parts[0] === NDJSON);
    if (parameters?.some(parts => parts.includes(WORK_ACCESS_DICTIONARY))) return 'work-access';
    if (parameters?.length) return 'legacy';
}
const UsageWorkFactRevisionsSchema = lazyZodSchema(() => z.strictObject({
    work: z.nullable(SessionSystemRecordRevisionSchema), coach: z.nullable(SessionSystemRecordRevisionSchema),
}));
export type UsageWorkFactRevisions = z.infer<typeof UsageWorkFactRevisionsSchema>;
/** Full Session histories retain relative window identity as its read end advances. */
export function getUsageSessionEvidenceDemandKey(query: UsageQuery, nowMs: number, sessionIds?: readonly string[]): string {
    const request = usageQueryToAnalyticsRequest(query, nowMs);
    const period = request.dateRange;
    const demandPeriod = query.period.relative === undefined
        ? { startMs: period?.startMs ?? 0, endMs: period?.endMs ?? nowMs }
        : { relative: query.period.relative, startMs: period?.startMs ?? 0 };
    return JSON.stringify({ period: demandPeriod,
        filters: request.filters, population: request.population ?? 'all_personal_history',
        sessionIds: sessionIds === undefined ? null : [...new Set(sessionIds)].sort(), includeSessionEvidence: query.includeSessionEvidence,
        includeTranscriptEvidence: query.includeSessionEvidence && query.includeTranscriptEvidence,
        workFactKinds: getUsageSessionFactKinds(query) });
}

const Id = lazyZodSchema(() => z.string().check(z.minLength(1)));
const Time = lazyZodSchema(() => z.number().check(z.int(), z.nonnegative()));

export { UsageSessionMessageEvidenceSchema, UsageSessionStateEvidenceSchema } from './usageWorkEvidence.js';

// Host projection demand never changes the Session evidence wire contract.
const UsageSessionEvidenceQuerySchema = lazyZodSchema(() => z.pipe(UsageQuerySchema,
    z.transform(({ includeCoach: _coach, includeQuota: _quota, includeQuotaExactHistory: _quotaExactHistory, includeQuotaPendingWork: _quotaPendingWork,
        deferUnconvertedTranscripts: _deferTranscripts, ...query }) => query)));

export const UsageSessionEvidenceRequestSchema = lazyZodSchema(() => z.strictObject({
    nowMs: Time,
    readWorkFacts: z.optional(z.literal(true)),
    workFactKinds: z.optional(z.array(UsageSessionFactKindV1Schema)),
    requests: z.array(z.strictObject({ query: UsageSessionEvidenceQuerySchema, sessionIds: z.optional(z.array(Id)),
        /** Row-level window question: which of these Sessions belong to the window. Ignored with explicit sessionIds. */
        candidateSessionIds: z.optional(z.array(Id)) })),
}));
export type UsageSessionEvidenceRequest = z.infer<typeof UsageSessionEvidenceRequestSchema>;

const UsageSessionEvidenceWorkFactsSchema = lazyZodSchema(() => z.strictObject({
    session: z.strictObject({ id: Id, seq: Time, createdAt: Time, updatedAt: Time,
        active: z.boolean(), metadataVersion: Time, agentStateVersion: Time, metadataLayoutVersion: Time,
        encryptionMode: z.enum(['plain', 'e2ee']), dataEncryptionKey: z.nullable(z.string()),
        viewerRole: z.enum(['owner', 'recipient']), access: SessionEffectiveAccessV1Schema }),
    records: z.array(z.strictObject({ kind: UsageSessionFactKindV1Schema, content: z.nullable(SessionSystemRecordContentSchema) })),
}));
const UsageSessionEvidenceResultSchema = lazyZodSchema(() => z.safeExtend(SessionReadBatchResultV1Schema, {
    workFacts: z.optional(UsageSessionEvidenceWorkFactsSchema),
    workFactRevisions: z.optional(UsageWorkFactRevisionsSchema),
    stateEvidence: z.optional<z.ZodMiniType<UsageSessionStateEvidence>>(UsageSessionStateEvidenceSchema),
    messageEvidence: z.optional<z.ZodMiniType<UsageSessionMessageEvidence>>(UsageSessionMessageEvidenceSchema), messagesComplete: z.optional(z.boolean()),
}));
const UsageSessionEvidenceHeaderSchema = lazyZodSchema(() => z.strictObject({
    requests: z.array(z.strictObject({ query: UsageSessionEvidenceQuerySchema, sessionIds: z.array(Id) })),
    workAccessDictionary: z.optional(z.literal(true)),
}));
/** Responses correspond positionally to requests, including repeated query identities. */
export const UsageSessionEvidenceResponseSchema = lazyZodSchema(() => z.strictObject({
    requests: UsageSessionEvidenceHeaderSchema.shape.requests,
    results: z.array(UsageSessionEvidenceResultSchema),
}));
export type UsageSessionEvidenceResponse = z.infer<typeof UsageSessionEvidenceResponseSchema>;

/** A Session appearing in several demands has one result at its first position. */
export function readUsageSessionEvidenceSessionIds(requests: UsageSessionEvidenceResponse['requests']): string[] {
    return [...new Set(requests.flatMap(request => request.sessionIds))];
}

const UsageSessionEvidenceDictionaryRowSchema = lazyZodSchema(() => z.extend(UsageSessionEvidenceResultSchema, {
    workFacts: z.optional(z.extend(UsageSessionEvidenceWorkFactsSchema, { session: z.extend(
        z.omit(UsageSessionEvidenceWorkFactsSchema.shape.session, { id: true }), {
            access: z.union([Time, SessionEffectiveAccessV1Schema]),
        }),
    })),
}));

/** Index only already-admitted access projections. Ciphertexts and refused rows pass through. */
type UsageEvidenceFrame = z.infer<typeof UsageSessionEvidenceHeaderSchema> | UsageSessionEvidenceResponse['results'][number]
    | z.infer<typeof UsageSessionEvidenceDictionaryRowSchema>;

export function createUsageSessionEvidenceFrameProjector(
    requests: UsageSessionEvidenceResponse['requests'],
    dictionary: boolean,
) {
    const accessIndices = new Map<string, number>();
    return {
        header: { requests, ...(dictionary ? { workAccessDictionary: true as const } : {}) },
        row(row: UsageSessionEvidenceResponse['results'][number]): UsageEvidenceFrame {
            if (!dictionary || !row.workFacts) return row;
            const { id: _id, access, ...session } = row.workFacts.session;
            const key = JSON.stringify(access);
            const index = accessIndices.get(key);
            if (index === undefined) accessIndices.set(key, accessIndices.size);
            return { ...row, workFacts: { ...row.workFacts, session: { ...session, access: index ?? access } } };
        },
    };
}

export function* projectUsageSessionEvidenceStream(
    response: UsageSessionEvidenceResponse,
    dictionary: boolean,
): Generator<UsageEvidenceFrame, void, unknown> {
    const projector = createUsageSessionEvidenceFrameProjector(response.requests, dictionary);
    yield projector.header;
    for (const row of response.results) yield projector.row(row);
}

const OpaqueCell = lazyZodSchema(() => z.union([z.null(), z.string(), Time]));
const ACTIVE = 1;
const ENCRYPTED = 2;
const OWNER = 4;
const PackedUsageSession = lazyZodSchema(() => z.tuple([
    Time, Time, z.int(), Time, Time, Time, z.number().check(z.int(), z.nonnegative(), z.maximum(ACTIVE | ENCRYPTED | OWNER)), OpaqueCell,
    z.unknown(),
]));
const PackedWorkRecord = lazyZodSchema(() => z.tuple([z.unknown(), z.unknown()]));
const PackedWorkFacts = lazyZodSchema(() => z.tuple([PackedUsageSession, z.array(PackedWorkRecord)]));
// Validate the packed layout before opening cells. Ordinary evidence admission
// validates the resulting access projection, record and revision values.
const PackedWorkEvidenceRow = lazyZodSchema(() => z.looseObject({
    w: PackedWorkFacts,
    r: z.optional(z.tuple([z.unknown(), z.unknown()])),
}));

/** Pack the same admitted dictionary frames with positional IDs and canonical opaque bytes. */
export function createPackedUsageWorkEvidenceStreamProjector(
    requests: UsageSessionEvidenceResponse['requests'], ids = readUsageSessionEvidenceSessionIds(requests),
) {
    const projector = createUsageSessionEvidenceFrameProjector(requests, true);
    let next = 0;
    return {
        header: packUsageWorkEvidenceFrame(projector.header),
        row(row: UsageSessionEvidenceResponse['results'][number]): Uint8Array<ArrayBuffer> {
            if (row.sessionId !== ids[next++]) throw new Error('Usage evidence results do not match selected Sessions');
            return packUsageWorkEvidenceFrame(projector.row(row));
        },
        finish(): void {
            if (next !== ids.length) throw new Error('Usage evidence results do not match selected Sessions');
        },
    };
}

export function* projectPackedUsageWorkEvidenceStream(response: UsageSessionEvidenceResponse): Generator<Uint8Array<ArrayBuffer>> {
    const projector = createPackedUsageWorkEvidenceStreamProjector(response.requests);
    yield projector.header;
    for (const row of response.results) yield projector.row(row);
    projector.finish();
}

function packUsageWorkEvidenceFrame(row: UsageEvidenceFrame): Uint8Array<ArrayBuffer> {
    const frame = createOpaqueJsonFrameV1();
    if (!('sessionId' in row)) return frame.finish(row);
    const { sessionId: _sessionId, workFacts, workFactRevisions, ...rest } = row;
    if (!workFacts) return frame.finish(rest);
    const { session, records } = workFacts;
    const encrypted = session.encryptionMode === 'e2ee';
    const flags = (session.active ? ACTIVE : 0) | (encrypted ? ENCRYPTED : 0) | (session.viewerRole === 'owner' ? OWNER : 0);
    const packedSession = [session.seq, session.createdAt, session.updatedAt - session.createdAt,
        session.metadataVersion, session.agentStateVersion, session.metadataLayoutVersion, flags,
        frame.cell(session.dataEncryptionKey, encrypted), session.access];
    const packedRecords = records.map(record => {
        const content = record.content;
        if (content?.t !== 'encrypted') return [record.kind, content];
        const cipher = frame.cell(content.c, true);
        return [record.kind, typeof cipher === 'number' ? cipher : content];
    });
    return frame.finish({ ...rest, w: [packedSession, packedRecords],
        ...(workFactRevisions && { r: [workFactRevisions.work, workFactRevisions.coach] }) });
}

function openPackedUsageWorkEvidenceRow(frame: Uint8Array) {
    return readOpaqueJsonFrameV1(frame, (value, cell) => {
        if (!value || typeof value !== 'object' || !('w' in value)) return value;
        const { w: [session, records], r: revisions, ...row } = PackedWorkEvidenceRow.parse(value);
        const [seq, createdAt, updatedDelta, metadataVersion, agentStateVersion, metadataLayoutVersion, flags, key, access] = session;
        return { ...row, workFacts: {
            session: { seq, createdAt, updatedAt: createdAt + updatedDelta, active: Boolean(flags & ACTIVE),
                metadataVersion, agentStateVersion, metadataLayoutVersion,
                encryptionMode: flags & ENCRYPTED ? 'e2ee' : 'plain', dataEncryptionKey: cell(key),
                viewerRole: flags & OWNER ? 'owner' : 'recipient', access },
            records: records.map(([kind, stored]) => ({
                kind, content: typeof stored === 'number' ? { t: 'encrypted', c: cell(stored) } : stored,
            })),
        }, ...(revisions && { workFactRevisions: { work: revisions[0], coach: revisions[1] } }) };
    });
}

export { USAGE_HISTORY_OPERATIONS, UsageHistoryReadInputSchema, UsageHistoryReadProgressSchema,
    UsageHistoryReadStateSchema } from '../inputs/usageQuery.js';
export type { UsageHistoryReadInput, UsageHistoryReadProgress, UsageHistoryReadState } from '../inputs/usageQuery.js';

type StreamReceiver = Readonly<{
    onRequests: (requests: UsageSessionEvidenceResponse['requests']) => void;
    onResult: (result: UsageSessionEvidenceResponse['results'][number]) => void;
}>;

function createUsageEvidenceFrameAdmission(input: StreamReceiver) {
    let headerRead = false;
    let accessDictionary: z.infer<typeof SessionEffectiveAccessV1Schema>[] | undefined;
    const read = (value: unknown) => {
        if (!headerRead) {
            const header = UsageSessionEvidenceHeaderSchema.parse(value);
            if (header.workAccessDictionary) accessDictionary = [];
            headerRead = true;
            input.onRequests(header.requests);
        } else if (!accessDictionary) input.onResult(UsageSessionEvidenceResultSchema.parse(value));
        else {
            const { workFacts, ...row } = UsageSessionEvidenceDictionaryRowSchema.parse(value);
            if (!workFacts) { input.onResult(row); return; }
            const { access: entry, ...session } = workFacts.session;
            const access = typeof entry === 'number' ? accessDictionary[entry] : entry;
            if (!access) throw new Error('Invalid Usage Session evidence access reference');
            if (typeof entry !== 'number') accessDictionary.push(entry);
            input.onResult({ ...row, workFacts: { ...workFacts, session: { ...session, id: row.sessionId, access } } });
        }
    };
    return { read, finish() { if (!headerRead) throw new Error('Missing Usage evidence stream header'); } };
}

export function createUsageWorkEvidencePackedDecoder(input: StreamReceiver) {
    let ids: readonly string[] | undefined;
    let next = 0;
    const admission = createUsageEvidenceFrameAdmission({ ...input, onRequests(requests) {
        ids = readUsageSessionEvidenceSessionIds(requests);
        input.onRequests(requests);
    } });
    const framer = createOpaqueJsonFramerV1(frame => {
        const row = openPackedUsageWorkEvidenceRow(frame);
        if (!ids) { admission.read(row); return; }
        const sessionId = ids[next++];
        if (!sessionId || !row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Invalid positional Usage evidence result');
        admission.read({ ...row, sessionId });
    });
    return { write: framer.write, finish() {
        framer.finish();
        admission.finish();
        if (next !== ids?.length) throw new Error('Missing positional Usage evidence result');
    } };
}

/** Admit one NDJSON record at a time; aggregate opaque histories never form one JSON string. */
export function createUsageSessionEvidenceStreamDecoder(input: StreamReceiver): Readonly<{ write: (text: string) => void; finish: () => void }> {
    let finished = false;
    const framer = createUsageNdjsonFramer();
    const admission = createUsageEvidenceFrameAdmission(input);
    const readLine = (line: string) => { if (/\S/.test(line)) admission.read(JSON.parse(line)); };
    return {
        write(text) {
            if (finished) throw new Error('Usage evidence stream already finished');
            for (const line of framer.write(text)) readLine(line);
        },
        finish() {
            if (finished) throw new Error('Usage evidence stream already finished');
            finished = true;
            const line = framer.finish();
            if (line !== undefined) readLine(line);
            admission.finish();
        },
    };
}
