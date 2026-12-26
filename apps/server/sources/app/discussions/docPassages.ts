import { DiscussionReplyTargetV1Schema, type DiscussionCanvasNodeReplyTargetV1, type DiscussionDocPassageReplyTargetV1, type DiscussionReplyTargetV1 } from '@happier-dev/protocol/discussions/replyTargets';
import { hasResourceAccessLevelV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import { DESIGN_PREVIEW_ARTIFACT_KIND_V1, DESIGN_WORK_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { DiscussionMessageContentV1StoredSchema } from '@happier-dev/protocol/discussions/content';
import type { StrictSessionStoredMessageContentEnvelope } from '@happier-dev/protocol/sessions/messages/sessionStoredMessageContent';
import type { SessionAccessAuthentication } from '@/app/session/access/sessionAccessAuthentication';
import { mayInjectResourceContextInTx, type ContextDisclosureResource } from '@/app/session/access/sessionContextInjection';
import { readArtifactForCallerInTx, resolveArtifactAudienceInTx } from '@/app/artifacts/artifactAccessService';
import { artifactContextStorageAdapter } from '@/app/artifacts/artifactContextInjection';
import type { Tx } from '@/storage/inTx';
import { portableQueryChunks } from '@/storage/portableQueryChunks';
import { discussionFailure, discussionSuccess, type DiscussionResult } from './serviceTypes';
import { getDbProviderFromEnv, prismaRuntime as sql } from '@/storage/prisma';
import type { Prisma } from '@prisma/client';
import { discussionJsonText, discussionSqlName as name } from './readSql';

export type DiscussionDocSource = DiscussionDocPassageReplyTargetV1['doc'];
export type DiscussionArtifactSource = (DiscussionDocSource & { kind?: never })
    | (DiscussionCanvasNodeReplyTargetV1['canvas'] & { kind: 'canvas' });

export function discussionArtifactSource(target?: DiscussionReplyTargetV1 | null): DiscussionArtifactSource | null {
    if (target?.kind === 'doc_passage') return target.doc;
    if (target?.kind === 'canvas_node') return { kind: 'canvas', ...target.canvas };
    return null;
}

/** Admit the source's full publication cohort before its parent; the reader below still decides disclosure. */
export async function readDiscussionDocSourceAuthorityAccountIdsInTx(tx: Tx, source: DiscussionArtifactSource | null): Promise<string[]> {
    if (!source) return [];
    return resolveArtifactAudienceInTx(tx, source.ref.artifactId);
}

type DiscussionReplyTargetInput = Readonly<{ discussionId: string; replyTarget?: DiscussionReplyTargetV1 }>;

/** Fresh appends use the same parent row for source ancestry and participant addressing. */
export async function resolveDiscussionReplyTargetInTx(tx: Tx, input: DiscussionReplyTargetInput & Readonly<{
    includeParentProducer?: boolean;
}>): Promise<DiscussionResult<Readonly<{ source: DiscussionArtifactSource | null; parentProducerV1?: unknown }>>> {
    if (input.replyTarget?.kind !== 'message') return discussionSuccess({ source: discussionArtifactSource(input.replyTarget) });
    const parent = await tx.discussionMessage.findFirst({ where: { discussionId: input.discussionId, id: input.replyTarget.messageId },
        select: { id: true, replyTargetV1: true, producerV1: input.includeParentProducer === true } });
    if (!parent) return discussionFailure('discussion_invalid_reply_target');
    const resolved = await resolveDiscussionDocSourcesInTx(tx, { discussionId: input.discussionId, messages: [parent] });
    return resolved.ok ? discussionSuccess({ source: resolved.value.get(parent.id) ?? null, parentProducerV1: parent.producerV1 }) : resolved;
}

/** Cohort preflight and source consumers only need the inherited Artifact identity. */
export async function resolveDiscussionDocTargetInTx(tx: Tx, input: DiscussionReplyTargetInput): Promise<DiscussionResult<DiscussionArtifactSource | null>> {
    const target = await resolveDiscussionReplyTargetInTx(tx, input);
    return target.ok ? discussionSuccess(target.value.source) : target;
}

export type DiscussionDocSourcesBatchGroupInput = Readonly<{
    discussionId: string;
    /** Read projection reuses this same ancestry walk for Session-quoted roots. */
    rootMessageIds?: Map<string, string>;
}> & (Readonly<{ messages: readonly Readonly<{ id: string; replyTargetV1: unknown }>[]; admittedMessages?: never }>
    | Readonly<{ admittedMessages: readonly Readonly<{ id: string; replyTargetV1: ReturnType<typeof DiscussionReplyTargetV1Schema.parse> | null }>[]; messages?: never }>);

/** Resolve root inheritance across one or many Discussions in a single batched ancestry query. */
export async function resolveDiscussionDocSourcesBatchInTx(
    tx: Tx,
    groups: readonly DiscussionDocSourcesBatchGroupInput[],
): Promise<DiscussionResult<ReadonlyMap<string, ReadonlyMap<string, DiscussionArtifactSource | null>>>> {
    const targetsByDiscussion = new Map<string, Map<string, ReturnType<typeof DiscussionReplyTargetV1Schema.parse> | null>>();
    const pendingRows: Array<{ discussionId: string; id: string; replyTargetV1: unknown }> = [];
    for (const group of groups) {
        let targets = targetsByDiscussion.get(group.discussionId);
        if (!targets) {
            targets = new Map();
            targetsByDiscussion.set(group.discussionId, targets);
        }
        if (group.admittedMessages) {
            for (const row of group.admittedMessages) targets.set(row.id, row.replyTargetV1);
        } else {
            for (const row of group.messages) pendingRows.push({ discussionId: group.discussionId, id: row.id, replyTargetV1: row.replyTargetV1 });
        }
    }
    let rows = pendingRows;
    const provider = getDbProviderFromEnv(process.env, 'postgres');
    for (;;) {
        for (const row of rows) {
            const parsed = row.replyTargetV1 == null ? null : DiscussionReplyTargetV1Schema.safeParse(row.replyTargetV1);
            if (parsed && !parsed.success) return discussionFailure('discussion_invalid_reply_target');
            let targets = targetsByDiscussion.get(row.discussionId);
            if (!targets) {
                targets = new Map();
                targetsByDiscussion.set(row.discussionId, targets);
            }
            targets.set(row.id, parsed?.success ? parsed.data : null);
        }
        const missing: Array<{ d: string; i: string }> = [];
        const missingKeys = new Set<string>();
        for (const [discussionId, targets] of targetsByDiscussion) {
            for (const target of targets.values()) {
                if (target?.kind === 'message' && !targets.has(target.messageId)) {
                    const key = `${discussionId}\u0000${target.messageId}`;
                    if (!missingKeys.has(key)) {
                        missingKeys.add(key);
                        missing.push({ d: discussionId, i: target.messageId });
                    }
                }
            }
        }
        if (missing.length === 0) break;
        if (provider === 'mysql') {
            // MySQL's configured recursive-CTE depth can reject valid deep
            // threads. Retain its existing transport; PG/SQLite recurse below.
            const fetched: Array<{ discussionId: string; id: string; replyTargetV1: unknown }> = [];
            for (const pairChunk of portableQueryChunks({ values: missing, bindingsPerValue: 2, fixedBindings: 1 })) {
                fetched.push(...await tx.discussionMessage.findMany({
                    where: { OR: pairChunk.map(pair => ({ discussionId: pair.d, id: pair.i })) },
                    select: { discussionId: true, id: true, replyTargetV1: true },
                }));
            }
            rows = fetched;
            if (rows.length !== missing.length) return discussionFailure('discussion_invalid_reply_target');
            continue;
        }
        // One JSON parameter avoids PostgreSQL's 32,767-bind boundary,
        // regardless of the number of discussions, roots, or ancestor depth.
        const seedsJson = JSON.stringify(missing);
        const seeds = provider === 'sqlite'
            ? sql.sql`SELECT json_extract(value, '$.d') AS discussion_id, json_extract(value, '$.i') AS id FROM json_each(${seedsJson})`
            : sql.sql`SELECT value->>'d' AS discussion_id, value->>'i' AS id FROM jsonb_array_elements(${seedsJson}::jsonb)`;
        const parentId = discussionJsonText(sql.sql`m.${name('replyTargetV1')}`, ['messageId']);
        const repliesToMessage = sql.sql`${discussionJsonText(sql.sql`m.${name('replyTargetV1')}`, ['kind'])} = 'message'`;
        const messageById = (id: Prisma.Sql) => sql.sql`LATERAL (SELECT ${name('discussionId')}, ${name('id')}, ${name('replyTargetV1')}
            FROM ${name('DiscussionMessage')} WHERE ${name('id')} = ${id} LIMIT 1)`;
        // PostgreSQL may otherwise look for each reply through its Discussion and read the whole thread again per
        // step, up to its time limit. One lookup by message id per step can't.
        const query = provider !== 'sqlite' ? sql.sql`WITH RECURSIVE ancestors(discussion_id, id) AS (
            ${seeds}
            UNION
            SELECT a.discussion_id, parent.${name('id')} FROM ancestors a
            CROSS JOIN ${messageById(sql.sql`a.id`)} m
            CROSS JOIN ${messageById(parentId)} parent
            WHERE ${repliesToMessage} AND m.${name('discussionId')} = a.discussion_id AND parent.${name('discussionId')} = a.discussion_id
        ) SELECT m.${name('discussionId')}, m.${name('id')}, m.${name('replyTargetV1')} FROM ancestors a
            CROSS JOIN ${messageById(sql.sql`a.id`)} m WHERE m.${name('discussionId')} = a.discussion_id`
            : sql.sql`WITH RECURSIVE ancestors(discussion_id, id) AS (
            ${seeds}
            UNION
            SELECT parent.${name('discussionId')}, parent.${name('id')} FROM ancestors a
            JOIN ${name('DiscussionMessage')} m ON m.${name('id')} = a.id AND m.${name('discussionId')} = a.discussion_id
            JOIN ${name('DiscussionMessage')} parent ON parent.${name('id')} = ${parentId}
                AND parent.${name('discussionId')} = a.discussion_id
            WHERE ${repliesToMessage}
        ) SELECT m.${name('discussionId')}, m.${name('id')}, m.${name('replyTargetV1')} FROM ${name('DiscussionMessage')} m
            JOIN ancestors a ON a.id = m.${name('id')} AND a.discussion_id = m.${name('discussionId')}`;
        const inherited: { discussionId: string; id: string; replyTargetV1: unknown }[] = await tx.$queryRaw(query);
        // Raw SQLite JSON arrives as text; PG returns its native JSON value.
        try {
            for (const row of inherited) {
                const targets = targetsByDiscussion.get(row.discussionId);
                if (!targets || targets.has(row.id)) continue;
                const value = provider === 'sqlite' && typeof row.replyTargetV1 === 'string' ? JSON.parse(row.replyTargetV1) as unknown : row.replyTargetV1;
                const parsed = value == null ? null : DiscussionReplyTargetV1Schema.safeParse(value);
                if (parsed && !parsed.success) return discussionFailure('discussion_invalid_reply_target');
                targets.set(row.id, parsed?.success ? parsed.data : null);
            }
        } catch { return discussionFailure('discussion_invalid_reply_target'); }
        if (missing.some(pair => !targetsByDiscussion.get(pair.d)?.has(pair.i))) {
            return discussionFailure('discussion_invalid_reply_target');
        }
        for (const targets of targetsByDiscussion.values()) {
            for (const target of targets.values()) {
                if (target?.kind === 'message' && !targets.has(target.messageId)) {
                    return discussionFailure('discussion_invalid_reply_target');
                }
            }
        }
        break;
    }

    const resultByDiscussion = new Map<string, Map<string, DiscussionArtifactSource | null>>();
    const rootsByDiscussion = new Map<string, Map<string, { id: string; source: DiscussionArtifactSource | null } | null>>();
    const path: string[] = [];
    for (const group of groups) {
        const targets = targetsByDiscussion.get(group.discussionId)!;
        let roots = rootsByDiscussion.get(group.discussionId);
        if (!roots) {
            roots = new Map();
            rootsByDiscussion.set(group.discussionId, roots);
        }
        let sources = resultByDiscussion.get(group.discussionId);
        if (!sources) {
            sources = new Map();
            resultByDiscussion.set(group.discussionId, sources);
        }
        const messages = group.admittedMessages ?? group.messages!;
        for (const row of messages) {
            let id = row.id;
            let root = roots.get(id);
            while (root === undefined) {
                roots.set(id, null);
                path.push(id);
                const target = targets.get(id);
                if (target?.kind !== 'message') {
                    root = { id, source: discussionArtifactSource(target) };
                    break;
                }
                id = target.messageId;
                root = roots.get(id);
            }
            if (root === null) return discussionFailure('discussion_invalid_reply_target');
            for (const visitedId of path) roots.set(visitedId, root);
            path.length = 0;
            group.rootMessageIds?.set(row.id, root.id);
            sources.set(row.id, root.source);
        }
    }
    return discussionSuccess(resultByDiscussion);
}

/** Resolve root inheritance in batches, including roots outside the requested page. */
export async function resolveDiscussionDocSourcesInTx(tx: Tx, input: DiscussionDocSourcesBatchGroupInput): Promise<DiscussionResult<ReadonlyMap<string, DiscussionArtifactSource | null>>> {
    const batched = await resolveDiscussionDocSourcesBatchInTx(tx, [input]);
    if (!batched.ok) return batched;
    return discussionSuccess(batched.value.get(input.discussionId) ?? new Map());
}

/** A decoded plain payload cannot claim a different Doc from its admitted root. */
export function validateDiscussionDocContentSource(input: Readonly<{
    content: StrictSessionStoredMessageContentEnvelope; source: DiscussionArtifactSource | null; root: boolean;
}>): boolean {
    if (input.content.t === 'encrypted') return true;
    const parsed = DiscussionMessageContentV1StoredSchema.safeParse(input.content.v);
    if (!parsed.success) return false;
    const value = parsed.data;
    if ('kind' in value && (value.kind === 'canvas_node_comment' || value.kind === 'canvas_edit_proposal')) {
        const node = value.kind === 'canvas_node_comment' ? value.node : value.proposal.target;
        return input.source?.kind === 'canvas' && node.ref.artifactId === input.source.ref.artifactId
            && (!input.root || (node.baseRevision.headerVersion === input.source.revision.headerVersion
                && node.baseRevision.bodyVersion === input.source.revision.bodyVersion));
    }
    const passage = 'kind' in value
        ? value.kind === 'doc_passage_comment' ? value.passage : value.kind === 'doc_edit_proposal' ? value.proposal.target : null : null;
    // A Work-level canvas comment carries its exact source in the admitted reply target.
    if (!passage) return !input.root || (input.source?.kind === 'canvas' && !('kind' in value));
    // Both references are admitted on this authenticated Home. Profile labels
    // can differ across clients; the stored Artifact identity is authoritative.
    if (!input.source || input.source.kind === 'canvas' || passage.ref.artifactId !== input.source.ref.artifactId) return false;
    // A redo proposal may use a later revision in the same thread. A new root
    // binds its full source basis; replies inherit the original root identity.
    return !input.root || (passage.revision.headerVersion === input.source.revision.headerVersion
        && passage.revision.bodyVersion === input.source.revision.bodyVersion);
}

/** Quote writes and executable reads both reuse G's current source→destination policy. */
export async function admitDiscussionDocSourceInTx(tx: Tx, input: Readonly<{
    actorAccountId: string; authentication: SessionAccessAuthentication;
    source: DiscussionArtifactSource | null; destination?: ContextDisclosureResource; requireEdit?: boolean;
    /** The item the destination comments on. Its readers are the destination's, so quoting it there reaches nobody new. */
    commentedArtifactId?: string | null;
}>): Promise<DiscussionResult<void>> {
    if (!input.source) return discussionSuccess(undefined);
    const read = await readArtifactForCallerInTx(tx, { actorAccountId: input.actorAccountId,
        authentication: input.authentication, artifactId: input.source.ref.artifactId });
    if (!read.ok) return discussionFailure('discussion_content_unavailable');
    if (input.requireEdit && !hasResourceAccessLevelV1(read.artifact.access, 'edit')) {
        return discussionFailure('discussion_publication_read_only');
    }
    if (input.source.kind === 'canvas' && read.artifact.kindHint !== DESIGN_WORK_ARTIFACT_KIND_V1
        && read.artifact.kindHint !== DESIGN_PREVIEW_ARTIFACT_KIND_V1) {
        return discussionFailure('discussion_invalid_reply_target');
    }
    if (input.destination && input.commentedArtifactId !== input.source.ref.artifactId) {
        const disclosure = await mayInjectResourceContextInTx(tx, { configuringAccountId: input.actorAccountId,
            authentication: input.authentication,
            source: { kind: 'resource', resourceId: input.source.ref.artifactId, adapter: artifactContextStorageAdapter },
            destination: input.destination });
        if (!disclosure.ok) return discussionFailure('discussion_access_forbidden');
    }
    return discussionSuccess(undefined);
}
