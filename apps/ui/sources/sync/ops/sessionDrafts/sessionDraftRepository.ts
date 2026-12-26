import { z } from 'zod/mini';
import { DocPassageRefV1Schema, type DocPassageRefV1 } from '@happier-dev/protocol/artifacts/artifactCollaborationV1';
import type { DiscussionDraftSubmittedContentV2 } from '@happier-dev/protocol/drafts/sessionDraftsV2';
import { omit } from 'zod/mini';
import { projectInlineReferenceLabelsV1 } from '@happier-dev/protocol/sessions/messages/sessionInputReferenceProjectionV1';
import { parseCanonicalSessionDraftAddressV2, SESSION_DRAFT_LIST_MAX_COUNT_V2 } from '@happier-dev/protocol/drafts/sessionDraftsV2';
import { canonicalSessionDraftAddressV2, isAccountOwnedDraftAddressV2, NewSessionDraftDocumentV2Schema, DiscussionDraftDocumentV2Schema, SessionDraftAddressV2Schema, SessionDraftDocumentV2Schema, type AccountOwnedDraftAddressV2, type SessionDraftAddressV2, type SessionDraftDocumentV2, type SessionDraftListResponseV2, type SessionDraftListRequestV2, type SessionDraftMutateRequestV2, type SessionDraftMutateResponseV2, type SessionDraftReadResponseV2, type SessionDraftRecordV2, type SessionDraftStoredContentEnvelopeV2 } from '@happier-dev/protocol/drafts/sessionDraftsV2';
import { createStoredReadSchema } from '@happier-dev/protocol/json/storedReadSchema';
import { pluginJsonValuesEqual as areJsonValuesEqual } from '@happier-dev/protocol/plugins/contributions/jsonSchemaValues';
import { parsePermissionIntentAlias } from '@happier-dev/agents';
import type { PermissionMode } from '@/sync/domains/permissions/permissionTypes';
import { CURRENT_UI_CONTEXT_ATTACHMENT_IDENTITY_V1 } from '@happier-dev/protocol/plugins/ui/currentUiContext';
import { SessionDraftDocumentV1Schema, SessionDraftSessionMessagingValueV1Schema, isMeaningfulSessionDraftRecipientValueV1, type SessionDraftDocumentV1, type SessionDraftExpectedRevisionV1, type SessionDraftSessionMessagingValueV1, type StrictJsonValue } from '@happier-dev/protocol/drafts/sessionDrafts';
import { DiscussionSelectionSourceV1Schema, type DiscussionSelectionSourceV1 } from '@happier-dev/protocol/discussions/content';
import { DiscussionAnchorV1Schema, DiscussionReplyTargetV1Schema, type DiscussionAnchorV1, type DiscussionReplyTargetV1 } from '@happier-dev/protocol/discussions/replyTargets';
import { DiscussionInitialParticipantsV1Schema, type DiscussionInitialParticipantV1 } from '@happier-dev/protocol/discussions/participants';
import { SYNCED_SESSION_AUTHORING_FIELD_IDS_V2, SyncedSessionAuthoringValueV2Schema, type SyncedSessionAuthoringValueV2 } from '@happier-dev/protocol/sessions/authoring/index';
import { StrictJsonValueSchema } from '@happier-dev/protocol/json/strictJsonValue';
import { ProjectOpenDraftDocumentV2Schema, type ProjectOpenDraftDocumentV2 } from '@happier-dev/protocol/projects/openProjectDraftV1';
import { ActionResolvedSessionTargetsV1Schema, ActionSessionAddressV1Schema } from '@happier-dev/protocol/actions/sessionTargetV1';
import { createActionExecuteResultSchema, projectActionFailureCauseV1, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { SessionMessageSendResultV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';

import { randomUUID as platformRandomUUID } from '@/platform/randomUUID';
import { log } from '@/log';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { serverAccountScopeKeySuffix } from '@/sync/domains/scope/serverAccountScope';
import { forgetSessionDraftPersistence, getSessionDraftPersistenceStorage, SessionDraftChangedInAnotherTabError } from './sessionDraftPersistenceStorage';
import { isSessionDraftContextUnavailableError } from './sessionDraftCipherError';
import { isSessionDraftEpochUnavailableError } from './sessionDraftEpochError';
import { AccountStorageCurrentnessUnavailableError } from '@/sync/encryption/accountStorageReadFailure';
import { shouldRetryError } from '@/sync/runtime/connectivity/transientConnectivityErrors';
import type { NewSessionDraftLocalState } from './newSessionDraftLocalState';
import { readSessionInstructionsAuthoringDraft } from '@/sync/domains/state/sessionInstructionsDraft';
import { getSessionDraftDocumentField as getField, getSessionDraftDocumentFieldValue, type DraftFieldPathV1 } from './sessionDraftDocumentFields';
import {
    isLegacySessionDraftScopeRecord,
    migrateLegacySessionDraftScope,
    parseSessionDraftScopeEnvelope,
    serializeSessionDraftReplica,
    sessionDraftRowKey,
} from './sessionDraftSerializedScope';
import { clearNewSessionAttachmentDrafts } from '@/components/sessions/new/attachments/newSessionAttachmentDraftStore';
import { resolveNewSessionDraftAttachmentFlowId } from '@/components/sessions/new/attachments/newSessionDraftAttachmentFlowId';
import { normalizeComposerDraftReferenceTokens } from '@/components/sessions/composer/composerScopeAdapters';
import { joinSubmittedComposerDocument } from '@/components/sessions/composer/composerDocumentOwner';
import { parseComposerStructuredInputMentionsForText } from '@/sync/domains/input/draftValues/sessionDraftValueTypes';

export type SessionDraftRepositoryScope = ServerAccountScope;
/**
 * `unsupported` is the Home answering that it cannot serve this draft address
 * at all (V2 epoch unavailable). The draft is retained locally exactly like
 * `offline`, but the cause is permanent for this Home, so it carries its own
 * truthful copy instead of the generic sync error.
 */
export type SessionDraftStatus = 'clean' | 'pending' | 'offline' | 'conflict' | 'error' | 'unsupported';
const SESSION_DRAFT_REPLICA_ERROR_REASONS = ['crypto', 'transport', 'cleanup'] as const;
type SessionDraftReplicaErrorReason = typeof SESSION_DRAFT_REPLICA_ERROR_REASONS[number];
export type SessionDraftErrorReason = 'storage' | SessionDraftReplicaErrorReason;
/**
 * `seededContext`: an opener's placement/context for a New Session (Machine, folder, checkout, Project, copied
 * setup, a Bot's identity, name and guide, the page it was opened from). It is held as a device-local, unlisted, unsynced replica of this process until the person authors
 * content; only then does it become a kept draft and flush. `seeded` remains for real seeded content.
 */
export type SessionDraftMaterializationIntent = 'passiveHydration' | 'userEdit' | 'seeded' | 'seededContext' | 'launchInterrupted';

type DraftFieldMutationV1 = Readonly<{
    path: DraftFieldPathV1;
    mutationId: string;
    intent: 'edit' | 'clearCaptured';
    baseMutationId: string | null;
    field: Readonly<{ mutationId: string; value: StrictJsonValue }> | null;
}>;

export type SessionDraftLaunchCurrentnessCapture = Readonly<{
    userAttemptId: string;
    currentness: SessionDraftCurrentness;
    /**
     * Spawn configuration timestamp first submitted under this attempt. Reusing
     * the attempt id after a reload must replay the identical Action input.
     */
    configurationUpdatedAtMs?: number;
}>;

export type SessionDiscussionDraftMutationAttempt = Readonly<
    | {
        kind: 'create';
        creationLocalId: string;
        messageLocalId: string;
        anchor?: DiscussionAnchorV1;
        participants?: readonly DiscussionInitialParticipantV1[];
        replyTarget?: DiscussionReplyTargetV1;
        currentness: SessionDraftCurrentness;
    }
    | {
        kind: 'post';
        discussionId: string;
        localId: string;
        replyTarget?: DiscussionReplyTargetV1;
        currentness: SessionDraftCurrentness;
    }
>;
export type SessionDiscussionDraftMutationAttemptInput =
    | Omit<Extract<SessionDiscussionDraftMutationAttempt, { kind: 'create' }>, 'currentness'>
    | Omit<Extract<SessionDiscussionDraftMutationAttempt, { kind: 'post' }>, 'currentness'>;

export type SessionMessagingDraftMutationAttempt = Readonly<{
    localId: string;
    currentness: SessionDraftCurrentness;
    intent: SessionDraftSessionMessagingValueV1;
    /** Private, device-local execution custody; never read from a transcript or synchronized draft. */
    custody?: SessionMessagingDraftCustody;
}>;

const sessionMessagingDraftCustodySchema = z.strictObject({
    targets: ActionResolvedSessionTargetsV1Schema,
    results: z.array(z.strictObject({
        target: ActionSessionAddressV1Schema,
        result: createActionExecuteResultSchema(SessionMessageSendResultV1Schema),
    })),
});
export type SessionMessagingDraftCustody = z.infer<typeof sessionMessagingDraftCustodySchema>;

function readSessionMessagingDraftCustody(value: unknown): SessionMessagingDraftCustody {
    const parsed = sessionMessagingDraftCustodySchema.parse(value);
    if (parsed.targets.actionId !== 'session.message.send' || parsed.targets.field !== 'sessionId'
        || parsed.targets.operands) throw new Error('Invalid retained Session message custody');
    return parsed;
}

const submittedDraftFieldSchema = z.strictObject({ mutationId: z.string(), value: StrictJsonValueSchema });
/** A sent message's id and its own composer fields, under their own identities. */
const submittedComposerDraftSchema = z.strictObject({
    localId: z.string(),
    text: submittedDraftFieldSchema,
    mentions: z.optional(submittedDraftFieldSchema),
    attachments: z.optional(submittedDraftFieldSchema),
});
type SubmittedComposerDraft = z.infer<typeof submittedComposerDraftSchema>;

export type SessionDraftLocalSupplement = Readonly<{
    /** Messages that left the box at Send and aren't handed over yet, oldest first. */
    submittedComposers?: readonly SubmittedComposerDraft[];
    /** Local action-operation correlation; never sealed or sent to the server. */
    launchUserAttemptId?: string;
    /** Local embed owner correlation; token ids are identifiers, never credential material. */
    embedNewSessionOwnerId?: string;
    /** Local-only launch CAS token paired to one attempt; never sealed or uploaded. */
    launchCurrentnessCapture?: SessionDraftLaunchCurrentnessCapture;
    /** Crash-stable Discussion retry identity. The synchronized draft owns content. */
    discussionMutationAttempt?: SessionDiscussionDraftMutationAttempt;
    /** Device-local retry custody; the synchronized draft owns target and content. */
    sessionMessagingMutationAttempt?: SessionMessagingDraftMutationAttempt;
    /** Device-local New Session state that must not become part of the synchronized document. */
    newSessionLocalState?: NewSessionDraftLocalState;
    /** Crash-stable identity for the retired singleton new-session draft adapter. */
    legacyNewSessionDraftV1?: true;
    /** Captured legacy existing-session text/value owners exactly once. */
    legacyExistingSessionDraftV1?: true;
}>;

export type SessionDraftConflictField = Readonly<{
    fieldId: string;
    path: DraftFieldPathV1;
    mine: StrictJsonValue | null;
    synced: StrictJsonValue | null;
}>;

export type SessionDraftConflict = Readonly<{
    fields: readonly SessionDraftConflictField[];
}>;

export type SessionDraftSnapshot = Readonly<{
    address: SessionDraftAddressV2;
    document: SessionDraftDocumentV2;
    /** One local atomic document revision shared by mounted and unmounted adapters. */
    revision: number;
    status: SessionDraftStatus;
    errorReason?: SessionDraftErrorReason;
    conflict: SessionDraftConflict | null;
    createdAt: number;
    updatedAt: number;
    materialized: boolean;
    localSupplement: SessionDraftLocalSupplement;
}>;

export type SessionComposerDraftSnapshot = Omit<SessionDraftSnapshot, 'document'> & Readonly<{
    composer: SessionDraftDocumentV1['composer'];
    documentVersion: 1 | 2;
    targetKind: Exclude<SessionDraftDocumentV2['target']['kind'], 'projectOpen'>;
}>;

export type ExistingSessionDraftPatch = Readonly<{
    /** Permission intent for this draft's next Send; never applies a current-turn mode. */
    nextPromptPermissionMode?: PermissionMode | null;
    text?: string;
    mentions?: readonly StrictJsonValue[];
    attachments?: readonly StrictJsonValue[];
    routing?: Readonly<{
        recipient?: StrictJsonValue;
        agentContinuation?: StrictJsonValue;
        executionRunRequestedAction?: StrictJsonValue;
    }>;
    /** Cross-Session intent is independent from the native participant recipient. */
    sessionMessaging?: SessionDraftSessionMessagingValueV1 | null;
    sessionDiscussionSelectionSourceV1?: Omit<DiscussionSelectionSourceV1, 'draftCorrelationId'> | null;
    /** The session Git pane's commit message; `null` clears it. */
    scmCommitMessageV1?: string | null;
    /** The session's new pull request form (sidebar or Details); `null` clears it. */
    scmPullRequestV1?: SessionScmPullRequestDraftV1 | null;
    /** Rowless Run authoring stays beside, rather than replacing, the parent composer. */
    executionRunLauncher?: Readonly<{
        key: string;
        patch: Readonly<{ text?: string; mentions?: readonly StrictJsonValue[]; attachments?: readonly StrictJsonValue[]; selection?: StrictJsonValue | null }>;
    }>;
}>;

export function executionRunLauncherDraftFieldPath(key: string, field: 'text' | 'mentions' | 'attachments' | 'selection') {
    return { kind: 'extension' as const, pluginId: 'happier', fieldId: `executionRunLauncherV1:${encodeURIComponent(key)}:${field}` };
}

export const SESSION_MESSAGING_DRAFT_FIELD_PATH = Object.freeze({
    kind: 'extension' as const,
    pluginId: 'happier',
    fieldId: 'sessionMessagingV1',
});

export function readSessionMessagingFromDraft(
    document: SessionDraftDocumentV2 | null | undefined,
): SessionDraftSessionMessagingValueV1 | null {
    const parsed = SessionDraftSessionMessagingValueV1Schema.safeParse(
        getField(document ?? null, SESSION_MESSAGING_DRAFT_FIELD_PATH)?.value,
    );
    return parsed.success ? parsed.data : null;
}

/**
 * The launcher drafts of a Session that still hold unsent text. A launcher keeps its fields on the
 * Session's own draft beside the parent composer, and clearing its text removes the field, so a key
 * is listed exactly while something is left to send.
 */
export function readSessionLauncherDraftKeysFromDraft(document: SessionDraftDocumentV2 | null | undefined): readonly string[] {
    const fields = (document as { extensions?: { happier?: Record<string, unknown> } } | null | undefined)?.extensions?.happier;
    if (!fields) return [];
    const prefix = executionRunLauncherDraftFieldPath('', 'text').fieldId.replace(/:text$/, '');
    return Object.keys(fields).flatMap((fieldId) => {
        if (!fieldId.startsWith(prefix) || !fieldId.endsWith(':text')) return [];
        try {
            return [decodeURIComponent(fieldId.slice(prefix.length, -':text'.length))];
        } catch {
            return [];
        }
    });
}

/** One launcher draft's unsent text as a single quiet line (the Session list's draft preview, same words); empty once cleared. */
export function readSessionLauncherDraftPreviewFromDraft(document: SessionDraftDocumentV2 | null | undefined, key: string): string {
    const value = getField(document ?? null, executionRunLauncherDraftFieldPath(key, 'text'))?.value;
    return typeof value === 'string' ? normalizePreview(value) : '';
}

/** A new pull request being written for this session's branch (Git lab PR / PRD). */
export type SessionScmPullRequestDraftV1 = Readonly<{
    title: string;
    body: string;
    draft: boolean;
    /** The branch it merges into; `null` means the provider's default. */
    base: string | null;
    /** Description request and unapplied arrival shared by every placement of this form. */
    bodyDraft?: SessionScmPullRequestBodyDraft;
}>;

export type SessionScmPullRequestBodyDraft = Readonly<{
    /** Captured execution target and branch comparison; another repository must never consume this arrival. */
    key: string;
    attempt: Readonly<{ bodyAtRequest: string; baselineResultId: string | null; baselineRevision: number | null; started: boolean | null;
        /** Exact result acknowledged by this request; absent until its Start receipt arrives. */
        resultId?: string | null }> | null;
    candidate: string | null;
}>;

export function readSessionNextPromptPermissionModeFromDraft(document: SessionDraftDocumentV2 | null | undefined): PermissionMode | null {
    const value = getField(document ?? null, {
        kind: 'extension', pluginId: 'happier', fieldId: 'nextPromptPermissionModeV1',
    })?.value;
    return typeof value === 'string' ? parsePermissionIntentAlias(value) : null;
}

export type SessionScmDraft = Readonly<{
    commitMessage: string;
    pullRequest: SessionScmPullRequestDraftV1 | null;
}>;

const SESSION_SCM_COMMIT_MESSAGE_DRAFT_PATH = Object.freeze({
    kind: 'extension' as const,
    pluginId: 'happier',
    fieldId: 'scmCommitMessageV1',
});
const SESSION_SCM_PULL_REQUEST_DRAFT_PATH = Object.freeze({
    kind: 'extension' as const,
    pluginId: 'happier',
    fieldId: 'scmPullRequestV1',
});
/** Git pane drafts ride on the Session draft but are not a message draft (no session-list mark, kept on send). */
const SESSION_SCM_DRAFT_FIELD_KEYS: ReadonlySet<string> = new Set([
    'extensions.happier.scmCommitMessageV1',
    'extensions.happier.scmPullRequestV1',
]);

const SessionScmPullRequestDraftV1Schema = z.strictObject({
    title: z.string(),
    body: z.string(),
    draft: z.boolean(),
    base: z.nullable(z.string()),
    bodyDraft: z.optional(z.strictObject({
        key: z.string(),
        attempt: z.nullable(z.strictObject({
            bodyAtRequest: z.string(), baselineResultId: z.nullable(z.string()),
            baselineRevision: z.nullable(z.number().check(z.int(), z.nonnegative())),
            started: z.nullable(z.boolean()),
            resultId: z.optional(z.nullable(z.string())),
        })),
        candidate: z.nullable(z.string()),
    })),
});

const EMPTY_SESSION_SCM_DRAFT: SessionScmDraft = Object.freeze({ commitMessage: '', pullRequest: null });

export function readSessionScmDraftFromDraft(document: SessionDraftDocumentV2 | null | undefined): SessionScmDraft {
    const commitMessage = getField(document ?? null, SESSION_SCM_COMMIT_MESSAGE_DRAFT_PATH)?.value;
    const pullRequest = createStoredReadSchema(SessionScmPullRequestDraftV1Schema).safeParse(getField(document ?? null, SESSION_SCM_PULL_REQUEST_DRAFT_PATH)?.value);
    if (typeof commitMessage !== 'string' && !pullRequest.success) return EMPTY_SESSION_SCM_DRAFT;
    return {
        commitMessage: typeof commitMessage === 'string' ? commitMessage : '',
        pullRequest: pullRequest.success ? pullRequest.data : null,
    };
}

const SESSION_DISCUSSION_SELECTION_SOURCE_DRAFT_PATH = Object.freeze({
    kind: 'extension' as const,
    pluginId: 'happier',
    fieldId: 'sessionDiscussionSelectionSourceV1',
});

export function readSessionDiscussionSelectionSourceFromDraft(
    document: SessionDraftDocumentV2 | null | undefined,
): Omit<DiscussionSelectionSourceV1, 'draftCorrelationId'> | null {
    const field = getField(document ?? null, SESSION_DISCUSSION_SELECTION_SOURCE_DRAFT_PATH);
    const parsed = createStoredReadSchema(omit(DiscussionSelectionSourceV1Schema,
        { draftCorrelationId: true }))
        .safeParse(field?.value);
    return parsed.success ? parsed.data : null;
}

export type DiscussionSessionDraftPatch = Readonly<{
    text?: string;
    mentions?: readonly StrictJsonValue[];
    attachments?: readonly StrictJsonValue[];
    passage?: DocPassageRefV1 | null;
    submission?: DiscussionDraftSubmittedContentV2 | null;
    recipients?: readonly DiscussionInitialParticipantV1[];
    replyTarget?: DiscussionReplyTargetV1 | null;
    /** New-discussion only: who is invited at create. */
    participants?: readonly DiscussionInitialParticipantV1[];
    /** New-discussion only; renaming an existing discussion is an Action. */
    title?: string;
}>;

export type NewSessionDraftPatch = Readonly<{
    text?: string;
    mentions?: readonly StrictJsonValue[];
    attachments?: readonly StrictJsonValue[];
    authoring?: Partial<SyncedSessionAuthoringValueV2>;
}>;

export type ProjectOpenDraftPatch = Partial<Readonly<{
    [K in 'selection' | 'uncertainInputs' | 'result' | 'retiredAttempt']: ProjectOpenDraftDocumentV2[K]['value'];
}>>;

export type SessionDraftCurrentness = Readonly<{
    address: SessionDraftAddressV2;
    mutationIds: Readonly<Record<string, string>>;
}>;

export function areSessionDraftCurrentnessCapturesEqual(
    left: SessionDraftCurrentness | null,
    right: SessionDraftCurrentness | null,
): boolean {
    if (!left || !right) return left === right;
    if (canonicalSessionDraftAddressV2(left.address) !== canonicalSessionDraftAddressV2(right.address)) return false;
    const leftEntries = Object.entries(left.mutationIds);
    return leftEntries.length === Object.keys(right.mutationIds).length
        && leftEntries.every(([fieldId, mutationId]) => right.mutationIds[fieldId] === mutationId);
}

export type SessionDraftFlushResult =
    | Readonly<{ status: 'clean' | 'local-only' | 'pending' }>
    | Readonly<{ status: 'conflict' | 'offline' | 'error'; code?: 'session_draft_epoch_unavailable';
        /** What stopped the save, where this save saw it: closed facts only, never content or messages. */
        failureCause?: ActionFailureCauseV1 }>;

export type NewSessionDraftScopeMoveResult = Readonly<{
    status: 'moved' | 'already_moved' | 'source_changed' | 'source_unavailable' | 'target_conflict';
}>;

export type SessionDraftRepositoryScopedRuntime = Readonly<{
    transport: SessionDraftRepositoryTransport;
    cipher: SessionDraftRepositoryCipher;
    onFlushRetryRequested?: (error?: unknown) => void;
}>;

export type ExistingSessionDraftProjection = Readonly<{
    /** The draft holds a message (or its routing), not only the Git pane's drafts: the session list marks it. */
    listed: boolean;
    text: string;
    preview: string;
    status: SessionDraftStatus;
    conflict: SessionDraftConflict | null;
    updatedAt: number;
}>;

/**
 * Whether a kept New Session draft belongs in the user's draft list: it holds
 * authored content, or a launch attempt is still in custody for it. A kept
 * configuration-only draft (an explicit seed, or one whose text was cleared)
 * stays openable by its route but is not listed.
 */
export function isNewSessionDraftListed(draft: Pick<NewSessionDraftProjection, 'document' | 'readView' | 'localSupplement'>): boolean {
    return draft.readView === null
        || hasMeaningfulContent(draft.document, undefined, { localSupplement: draft.localSupplement })
        || (draft.localSupplement.launchUserAttemptId?.trim().length ?? 0) > 0;
}

export type NewSessionDraftProjection = Readonly<{
    draftId: string;
    /** Retained custody, including unsupported content needed by recovery. */
    document: unknown;
    /** Validated Composer content, independent of optional authoring-field recovery. */
    readView: SessionComposerDraftSnapshot | null;
    status: SessionDraftStatus;
    conflict: SessionDraftConflict | null;
    createdAt: number;
    updatedAt: number;
    localSupplement: SessionDraftLocalSupplement;
}>;

export type SessionDraftRepositoryStorage = Readonly<{
    prepare?(): Promise<void>;
    flush?(): Promise<void>;
    /** Re-reads one committed record, dropping this process's pending write of it. */
    refresh?(key: string): Promise<void>;
    getString(key: string): string | undefined;
    getAllKeys(): string[];
    set(key: string, value: string): unknown;
    delete(key: string): unknown;
}>;

export type SessionDraftRepositoryTransport = Readonly<{
    read(address: SessionDraftAddressV2): Promise<SessionDraftReadResponseV2>;
    list(request: SessionDraftListRequestV2): Promise<SessionDraftListResponseV2>;
    mutate(request: SessionDraftMutateRequestV2): Promise<SessionDraftMutateResponseV2>;
}>;

export type SessionDraftRepositoryCipher = Readonly<{
    seal(address: SessionDraftAddressV2, document: SessionDraftDocumentV2): Promise<SessionDraftStoredContentEnvelopeV2>;
    open(address: SessionDraftAddressV2, content: SessionDraftStoredContentEnvelopeV2): Promise<SessionDraftDocumentV2 | null>;
    /** One collection page shares a finite Session-context read, never a retained admission cache. */
    withSessionContexts?<T>(sessionIds: readonly string[], operation: (cipher: SessionDraftRepositoryCipher) => Promise<T>): Promise<T>;
}>;

type SessionDraftExactBatch = Readonly<{
    read(address: SessionDraftAddressV2): Promise<SessionDraftReadResponseV2>;
    open(record: SessionDraftRecordV2): Promise<SessionDraftDocumentV2>;
}>;

type PersistedReplica = {
    address: SessionDraftAddressV2;
    baseRevision: SessionDraftExpectedRevisionV1;
    baseRawDocument: SessionDraftDocumentV2 | null;
    localRawDocument: SessionDraftDocumentV2 | null;
    documentRevision?: number;
    pendingFieldMutations: DraftFieldMutationV1[];
    /**
     * Field ids of the saves sent since `baseRevision` whose answer never arrived (null: the draft
     * was removed). Finding one of them on the Home is this device's own save, not another device's edit.
     */
    unansweredFieldIds?: readonly (string | null)[];
    status: SessionDraftStatus;
    errorReason?: SessionDraftReplicaErrorReason;
    conflict: SessionDraftConflict | null;
    createdAt: number;
    updatedAt: number;
    materialized: boolean;
    deleteWhenEmpty: boolean;
    localSupplement: SessionDraftLocalSupplement;
};

type ScopeState = {
    loaded: boolean;
    replicas: Map<string, PersistedReplica>;
    /** The replica object each draft record last held; a persist writes only the replicas that differ. */
    persisted: Map<string, PersistedReplica>;
    /** The drafts another tab holds a newer copy of, by record key; `true` when storage itself failed. */
    persistenceError?: true | ReadonlySet<string>;
    unreadableRetainedContent?: boolean;
};
type Listener = () => void;
type ScopeMutationBatch = {
    originalReplicas: Map<string, PersistedReplica>;
    changedAddresses: Map<string, SessionDraftAddressV2>;
    removedDrafts: Map<string, Readonly<{
        address: SessionDraftAddressV2;
        document: SessionDraftDocumentV2;
        replica: PersistedReplica;
    }>>;
};

type RepositoryOptions = Readonly<{
    storage: SessionDraftRepositoryStorage;
    scope?: SessionDraftRepositoryScope;
    transport?: SessionDraftRepositoryTransport;
    cipher: SessionDraftRepositoryCipher;
    syncEnabled: boolean;
    onFlushRetryRequested?: SessionDraftRepositoryScopedRuntime['onFlushRetryRequested'];
    onDraftRemoved?: (event: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        document: SessionDraftDocumentV2;
    }>) => Promise<void> | void;
    randomUUID?: () => string;
    now?: () => number;
}>;

type RepositoryRuntime = Readonly<{
    epoch: number;
    scopeKey: string | null;
    transport?: SessionDraftRepositoryTransport;
    cipher: SessionDraftRepositoryCipher;
    syncEnabled: boolean;
    onFlushRetryRequested?: SessionDraftRepositoryScopedRuntime['onFlushRetryRequested'];
    onDraftRemoved?: RepositoryOptions['onDraftRemoved'];
}>;

type SyncRepositoryRuntime = RepositoryRuntime & Readonly<{
    transport: SessionDraftRepositoryTransport;
    syncEnabled: true;
}>;

type SessionDraftCensusProgress = {
    readonly runtime: SessionDraftRepositoryScopedRuntime;
    /** Cursor of the next unlisted page; advanced only after a page is fully staged. */
    after: string | undefined;
    readonly requestedBaseRevisions: ReadonlyMap<string, SessionDraftExpectedRevisionV1>;
    readonly staged: Map<string, Readonly<{
        address: SessionDraftAddressV2;
        response: SessionDraftReadResponseV2;
        document: SessionDraftDocumentV2 | null;
    }>>;
    readonly listedAddresses: Set<string>;
    readonly unopened: Map<string, SessionDraftAddressV2>;
};

const STORAGE_PREFIX = 'session-drafts-repository-v1';

function isIntrinsicDraftFieldDefault(path: DraftFieldPathV1, value: StrictJsonValue): boolean {
    if (path.kind === 'composer' && path.field === 'text') {
        return typeof value === 'string' && value.trim().length === 0;
    }
    if (path.kind === 'title') return typeof value === 'string' && value.trim().length === 0;
    if (path.kind === 'passage' || path.kind === 'submission' || path.kind === 'replyTarget') return value === null;
    if (path.kind === 'recipients' || path.kind === 'participants') return Array.isArray(value) && value.length === 0;
    if (path.kind === 'composer') return Array.isArray(value) && value.length === 0;
    if (path.kind === 'routing') return value === null;
    return false;
}

/**
 * The text and the references of one message, from either of the two. A reference is a range in that
 * text, so a version of the one is only right beside the same version of the other.
 */
function messagePaths(path: DraftFieldPathV1): Readonly<{ text: DraftFieldPathV1; mentions: DraftFieldPathV1 }> | null {
    if (path.kind === 'composer') {
        return path.field === 'attachments' ? null
            : { text: { kind: 'composer', field: 'text' }, mentions: { kind: 'composer', field: 'mentions' } };
    }
    const launcher = path.kind === 'extension' && path.pluginId === 'happier'
        ? /^(executionRunLauncherV1:[^:]+:)(?:text|mentions)$/.exec(path.fieldId)?.[1] : undefined;
    return launcher === undefined ? null
        : { text: { kind: 'extension', pluginId: 'happier', fieldId: `${launcher}text` },
            mentions: { kind: 'extension', pluginId: 'happier', fieldId: `${launcher}mentions` } };
}

function areDraftFieldsSemanticallyEqual(
    path: DraftFieldPathV1,
    left: Readonly<{ value: StrictJsonValue }> | null,
    right: Readonly<{ value: StrictJsonValue }> | null,
): boolean {
    if (left && right) return areJsonValuesEqual(left.value, right.value);
    if (!left && !right) return true;
    const present = left ?? right;
    return present !== null && isIntrinsicDraftFieldDefault(path, present.value);
}

function cloneDocument(document: SessionDraftDocumentV2): SessionDraftDocumentV2 {
    return JSON.parse(JSON.stringify(document)) as SessionDraftDocumentV2;
}

const StoredSessionDraftDocumentSchema = createStoredReadSchema(SessionDraftDocumentV2Schema);

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeComposerDraftContent(composer: SessionComposerDraftSnapshot['composer']): SessionComposerDraftSnapshot['composer'] {
    const normalized = normalizeComposerDraftReferenceTokens({ text: composer.text.value,
        mentions: parseComposerStructuredInputMentionsForText(composer.mentions.value, composer.text.value).mentions });
    if (normalized.text === composer.text.value) return composer;
    return { ...composer, text: { ...composer.text, value: normalized.text },
        mentions: { ...composer.mentions, value: normalized.mentions.map(mention => StrictJsonValueSchema.parse(mention)) } };
}

function readComposerContent(document: unknown): Pick<SessionComposerDraftSnapshot, 'composer' | 'documentVersion' | 'targetKind'> | null {
    const raw = isRecord(document) ? document : null;
    const targetKind = isRecord(raw?.target) ? raw.target.kind : null;
    if (!raw) return null;
    if (SessionDraftDocumentV1Schema.shape.v.safeParse(raw.v).success) {
        for (const arm of SessionDraftDocumentV1Schema.shape.target._zod.def.options) {
            const kind = arm.shape.kind.safeParse(targetKind);
            if (!kind.success) continue;
            const composer = createStoredReadSchema(SessionDraftDocumentV1Schema.shape.composer).safeParse(raw.composer);
            return composer.success ? { documentVersion: 1, targetKind: kind.data, composer: normalizeComposerDraftContent(composer.data) } : null;
        }
    }
    if (NewSessionDraftDocumentV2Schema.shape.v.safeParse(raw.v).success) {
        const kind = NewSessionDraftDocumentV2Schema.shape.target.shape.kind.safeParse(targetKind);
        if (kind.success) {
            const composer = createStoredReadSchema(SessionDraftDocumentV1Schema.shape.composer).safeParse(raw.composer);
            return composer.success ? { documentVersion: 2, targetKind: kind.data, composer: normalizeComposerDraftContent(composer.data) } : null;
        }
    }
    if (DiscussionDraftDocumentV2Schema.shape.v.safeParse(raw.v).success) {
        for (const arm of DiscussionDraftDocumentV2Schema.shape.target._zod.def.options) {
            const kind = arm.shape.kind.safeParse(targetKind);
            if (!kind.success) continue;
            const composer = createStoredReadSchema(DiscussionDraftDocumentV2Schema.shape.composer).safeParse(raw.composer);
            return composer.success ? { documentVersion: 2, targetKind: kind.data, composer: composer.data } : null;
        }
    }
    return null;
}

function readStoredDraftDocument(document: SessionDraftDocumentV2 | null): SessionDraftDocumentV2 | null {
    if (document === null) return null;
    const parsed = StoredSessionDraftDocumentSchema.safeParse(document);
    // Keep known-invalid or unsupported custody available to its existing recovery readers.
    return parsed.success ? parsed.data : document;
}

function isProjectOpenDocument(document: SessionDraftDocumentV2): document is ProjectOpenDraftDocumentV2 {
    return document.target.kind === 'projectOpen';
}

function pathKey(path: DraftFieldPathV1): string {
    if (path.kind === 'composer') return `composer.${path.field}`;
    if (path.kind === 'routing') return `target.routing.${path.field}`;
    if (path.kind === 'title') return 'title';
    if (path.kind === 'passage') return 'passage';
    if (path.kind === 'submission') return 'submission';
    if (path.kind === 'recipients') return 'recipients';
    if (path.kind === 'replyTarget') return 'replyTarget';
    if (path.kind === 'participants') return 'participants';
    if (path.kind === 'projectOpen') return path.field;
    if (path.kind === 'authoring') return `target.authoring.${path.fieldId}`;
    return `extensions.${path.pluginId}.${path.fieldId}`;
}

function setField(
    document: SessionDraftDocumentV2,
    path: DraftFieldPathV1,
    field: { mutationId: string; value: StrictJsonValue } | null,
): SessionDraftDocumentV2 {
    let next = cloneDocument(document);
    if (isProjectOpenDocument(next)) {
        if (path.kind !== 'projectOpen' || !field) return next;
        const parsed = ProjectOpenDraftDocumentV2Schema.safeParse({ ...next, [path.field]: field });
        return parsed.success ? parsed.data : next;
    }
    if (path.kind === 'projectOpen') return next;
    if (path.kind === 'passage' || path.kind === 'submission' || path.kind === 'recipients' || path.kind === 'participants' || path.kind === 'replyTarget') {
        if (!isDiscussionDocument(next)) return next;
        if (!field) { delete next[path.kind]; return next; }
        return DiscussionDraftDocumentV2Schema.parse({ ...next, [path.kind]: field });
    }
    if (path.kind === 'composer') {
        if (field) Object.assign(next.composer[path.field], field);
        return next;
    }
    if (path.kind === 'title') {
        if (!isDiscussionDocument(next)) return next;
        if (field) next.title = { mutationId: field.mutationId, value: String(field.value) };
        else delete next.title;
        return next;
    }
    if (isDiscussionDocument(next)) return next;
    if (path.kind === 'routing') {
        if (next.target.kind === 'session' && field) Object.assign(next.target.routing[path.field], field);
        return next;
    }
    if (path.kind === 'authoring') {
        if (next.target.kind !== 'newSession') return next;
        const authoring: Record<string, unknown> = { ...next.target.authoring };
        if (field) authoring[path.fieldId] = field;
        else delete authoring[path.fieldId];
        const candidate = { ...next, target: { ...next.target, authoring } };
        const retainedV1 = SessionDraftDocumentV1Schema.safeParse(candidate);
        if (retainedV1.success) return retainedV1.data;
        // A genuine successor write upgrades the document once at this owner.
        // Retain only fields the current catalog understands; predecessor-only
        // selections have already been projected into their canonical fields by
        // the current New Session adapter and must not remain a second authority.
        const currentAuthoring: Record<string, unknown> = {};
        for (const fieldId of SYNCED_SESSION_AUTHORING_FIELD_IDS_V2) {
            const candidateField = authoring[fieldId];
            if (!candidateField || typeof candidateField !== 'object' || Array.isArray(candidateField)) continue;
            const value = Reflect.get(candidateField, 'value');
            if (SyncedSessionAuthoringValueV2Schema.shape[fieldId].safeParse(value).success) {
                currentAuthoring[fieldId] = candidateField;
            }
        }
        if (field && !Object.prototype.hasOwnProperty.call(currentAuthoring, path.fieldId)) return next;
        const upgradedV2 = NewSessionDraftDocumentV2Schema.safeParse({
            ...candidate,
            v: 2,
            target: { ...candidate.target, authoring: currentAuthoring },
        });
        return upgradedV2.success ? upgradedV2.data : next;
    }
    const pluginFields = next.extensions[path.pluginId] ?? {};
    if (field) {
        next.extensions[path.pluginId] = { ...pluginFields, [path.fieldId]: field };
    } else {
        const remaining = { ...pluginFields };
        delete remaining[path.fieldId];
        if (Object.keys(remaining).length === 0) delete next.extensions[path.pluginId];
        else next.extensions[path.pluginId] = remaining;
    }
    return next;
}

function isDiscussionDocument(document: SessionDraftDocumentV2): document is Extract<SessionDraftDocumentV2, { title?: unknown }> {
    return document.target.kind === 'discussion' || document.target.kind === 'newDiscussion';
}

function listFieldPaths(document: SessionDraftDocumentV2): DraftFieldPathV1[] {
    if (isProjectOpenDocument(document)) return [
        { kind: 'projectOpen', field: 'selection' }, { kind: 'projectOpen', field: 'uncertainInputs' },
        { kind: 'projectOpen', field: 'result' }, { kind: 'projectOpen', field: 'retiredAttempt' },
    ];
    const paths: DraftFieldPathV1[] = [
        { kind: 'composer', field: 'text' },
        { kind: 'composer', field: 'mentions' },
        { kind: 'composer', field: 'attachments' },
    ];
    if (isDiscussionDocument(document)) {
        if (document.title) paths.push({ kind: 'title' });
        if (document.passage) paths.push({ kind: 'passage' });
        if (document.submission) paths.push({ kind: 'submission' });
        if (document.recipients) paths.push({ kind: 'recipients' });
        if (document.replyTarget) paths.push({ kind: 'replyTarget' });
        if (document.participants) paths.push({ kind: 'participants' });
        return paths;
    }
    if (document.target.kind === 'session') {
        paths.push(
            { kind: 'routing', field: 'recipient' },
            { kind: 'routing', field: 'agentContinuation' },
            { kind: 'routing', field: 'executionRunDelivery' },
        );
    } else {
        for (const fieldId of Object.keys(document.target.authoring) as Array<keyof SyncedSessionAuthoringValueV2>) {
            paths.push({ kind: 'authoring', fieldId });
        }
    }
    for (const [pluginId, fields] of Object.entries(document.extensions)) {
        for (const fieldId of Object.keys(fields)) paths.push({ kind: 'extension', pluginId, fieldId });
    }
    return paths;
}

function isNonEmptyArray(value: unknown): boolean {
    return Array.isArray(value) && value.length > 0;
}

/**
 * New Session authoring the user would expect to keep on its own. Everything
 * else in `authoring` (Machine, folder, Agent, model, permission, ...) is
 * configuration the composer resolves and autosaves as soon as it opens, so a
 * draft carrying only that is not a draft: it is neither kept nor listed.
 */
function hasNewSessionAuthoredContent(document: unknown): boolean {
    const value = (fieldId: string) => getSessionDraftDocumentFieldValue(document, { kind: 'authoring', fieldId });
    const sessionName = value('sessionName');
    if (typeof sessionName === 'string' && sessionName.trim()) return true;
    // Sharing and Team context are deliberate draft edits, including before
    // the first prompt. Keep them when responsive hosts remount the composer.
    const primaryTeamId = value('primaryTeamId');
    if (typeof primaryTeamId === 'string' && primaryTeamId.trim()) return true;
    const access = value('access');
    if (access && typeof access === 'object' && 'grants' in access && isNonEmptyArray(access.grants)) return true;
    const identity = value('initialSessionFacts');
    if (identity && typeof identity === 'object' && ('bot' in identity || 'createdAsBot' in identity)) return true;
    const promptStack = value('promptStack');
    if (Array.isArray(promptStack) && promptStack.length > 0) return true;
    // The history of another Session comes along only because the person asked for it.
    const continued = value('continuedSession');
    if (isRecord(continued) && continued.historyRemoved !== true) return true;
    // A Runner package already exists for this draft; losing the reference would strand it.
    if (value('temporaryComputerActivationRef') != null) return true;
    // An Automation definition is authored content, not a resolved default.
    return value('automation') != null;
}

function hasLocalInstructionsAuthoring(localSupplement?: SessionDraftLocalSupplement): boolean {
    const instructions = readSessionInstructionsAuthoringDraft(localSupplement?.newSessionLocalState?.instructionsDraft);
    return Boolean(instructions && (instructions.title.trim() || instructions.markdown.trim()));
}

/**
 * The one "does this draft hold something the user wrote" decision, used both to
 * keep/sync a draft and to list it. A Run address seeds its own manual recipient
 * so the sealed payload matches the address. That structural selection is not
 * authored content, so an otherwise empty Run draft still deletes when empty.
 */
function hasMeaningfulContent(
    document: unknown,
    address?: SessionDraftAddressV2,
    options?: Readonly<{ excludeScmDrafts?: boolean; localSupplement?: SessionDraftLocalSupplement }>,
): boolean {
    const raw = isRecord(document) ? document : null;
    const targetKind = isRecord(raw?.target) ? raw.target.kind : null;
    if (options?.localSupplement?.submittedComposers) return true;
    const value = (path: DraftFieldPathV1) => getSessionDraftDocumentFieldValue(document, path);
    if (targetKind === 'projectOpen') {
        return value({ kind: 'projectOpen', field: 'selection' }) !== null
            || isNonEmptyArray(value({ kind: 'projectOpen', field: 'uncertainInputs' }))
            || value({ kind: 'projectOpen', field: 'result' }) !== null
            || value({ kind: 'projectOpen', field: 'retiredAttempt' }) !== null;
    }
    const text = value({ kind: 'composer', field: 'text' });
    if (typeof text === 'string' && text.trim().length > 0) return true;
    if (isNonEmptyArray(value({ kind: 'composer', field: 'mentions' })) || isNonEmptyArray(value({ kind: 'composer', field: 'attachments' }))) return true;
    if (targetKind === 'discussion' || targetKind === 'newDiscussion') {
        if (isNonEmptyArray(value({ kind: 'recipients' })) || isNonEmptyArray(value({ kind: 'participants' }))) return true;
        if (value({ kind: 'passage' }) !== null || value({ kind: 'submission' }) !== null || value({ kind: 'replyTarget' }) !== null) return true;
        const title = value({ kind: 'title' });
        return typeof title === 'string' && title.trim().length > 0;
    }
    const counted = (pluginId: string, fieldId: string) => !(options?.excludeScmDrafts && SESSION_SCM_DRAFT_FIELD_KEYS.has(`extensions.${pluginId}.${fieldId}`));
    const extensions = isRecord(raw?.extensions) ? raw.extensions : {};
    if (Object.entries(extensions).some(([pluginId, fields]) => isRecord(fields) && Object.keys(fields).some((fieldId) => counted(pluginId, fieldId)))) return true;
    if (targetKind === 'newSession') {
        return hasNewSessionAuthoredContent(document)
            || hasLocalInstructionsAuthoring(options?.localSupplement);
    }
    const recipientIsStructural = address?.kind === 'run'
        && areJsonValuesEqual(value({ kind: 'routing', field: 'recipient' }), runRecipientValue(address.runId));
    return (!recipientIsStructural && isMeaningfulSessionDraftRecipientValueV1(value({ kind: 'routing', field: 'recipient' })))
        || value({ kind: 'routing', field: 'agentContinuation' }) !== null
        || value({ kind: 'routing', field: 'executionRunDelivery' }) !== null;
}

/** Opener context for a New Session that was never authored or sent (see `seededContext`). */
function isUnauthoredNewSessionContext(replica: Pick<PersistedReplica, 'address' | 'materialized' | 'baseRevision' | 'deleteWhenEmpty'> | null | undefined): boolean {
    return replica?.address.kind === 'newSession' && !replica.materialized
        && replica.baseRevision === 'absent' && !replica.deleteWhenEmpty;
}

/** The page an opener attached is its context; every other attachment is the person's own. */
function withoutOpenerPageAttachment(value: StrictJsonValue): StrictJsonValue {
    return !Array.isArray(value) ? value : value.filter((item) => {
        const identity = isRecord(item) && isRecord(item.attachment) ? item.attachment : null;
        return identity?.pluginId !== CURRENT_UI_CONTEXT_ATTACHMENT_IDENTITY_V1.pluginId
            || identity.localId !== CURRENT_UI_CONTEXT_ATTACHMENT_IDENTITY_V1.localId;
    });
}

function runRecipientValue(runId: string): StrictJsonValue {
    return { mode: 'manual', recipient: { kind: 'execution_run', runId } };
}

function createEmptyDocument(address: SessionDraftAddressV2, randomUUID: () => string): SessionDraftDocumentV2 {
    const field = <T extends StrictJsonValue>(value: T) => ({ mutationId: randomUUID(), value });
    if (address.kind === 'projectOpen') return {
        v: 2, target: { kind: 'projectOpen' }, selection: field(null), uncertainInputs: field([]),
        result: field(null), retiredAttempt: field(null),
    };
    if (address.kind === 'discussion' || address.kind === 'newDiscussion') {
        return {
            v: 2,
            target: { kind: address.kind },
            composer: { text: field(''), mentions: field([]), attachments: field([]) },
        };
    }
    return {
        v: 1,
        composer: { text: field(''), mentions: field([]), attachments: field([]) },
        target: address.kind === 'newSession'
            ? { kind: 'newSession', authoring: {} }
            : { kind: 'session', routing: {
                // A Run draft binds its own run as the manual recipient; the
                // shared V2 payload parser requires that exact correspondence.
                recipient: field(address.kind === 'run' ? runRecipientValue(address.runId) : null),
                agentContinuation: field(null),
                executionRunDelivery: field(null),
            } },
        extensions: {},
    };
}

function addressesEqual(left: SessionDraftAddressV2, right: SessionDraftAddressV2): boolean {
    return canonicalSessionDraftAddressV2(left) === canonicalSessionDraftAddressV2(right);
}

function readCapturedDraftCurrentness(value: unknown, expectedAddress: SessionDraftAddressV2): SessionDraftCurrentness | null {
    if (!isRecord(value)) return null;
    const address = createStoredReadSchema(SessionDraftAddressV2Schema).safeParse(value.address);
    const mutationIds = value.mutationIds;
    return address.success && addressesEqual(address.data, expectedAddress) && isRecord(mutationIds)
        && Object.values(mutationIds).every((id) => typeof id === 'string' && id.length > 0)
        ? { address: address.data, mutationIds: { ...mutationIds } as Readonly<Record<string, string>> }
        : null;
}

function normalizeLocalSupplement(value: unknown, expectedAddress: SessionDraftAddressV2): SessionDraftLocalSupplement {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const candidate = value as Readonly<Record<string, unknown>>;
    const launchUserAttemptId = typeof candidate.launchUserAttemptId === 'string'
        ? candidate.launchUserAttemptId.trim()
        : '';
    const normalized: {
        submittedComposers?: readonly SubmittedComposerDraft[];
        launchUserAttemptId?: string;
        embedNewSessionOwnerId?: string;
        launchCurrentnessCapture?: SessionDraftLaunchCurrentnessCapture;
        discussionMutationAttempt?: SessionDiscussionDraftMutationAttempt;
        sessionMessagingMutationAttempt?: SessionMessagingDraftMutationAttempt;
        newSessionLocalState?: NewSessionDraftLocalState;
        legacyNewSessionDraftV1?: true;
        legacyExistingSessionDraftV1?: true;
    } = {};
    if (launchUserAttemptId) normalized.launchUserAttemptId = launchUserAttemptId;
    const submittedComposers = z.array(submittedComposerDraftSchema).safeParse(candidate.submittedComposers);
    if (submittedComposers.success) normalized.submittedComposers = submittedComposers.data;
    const embedNewSessionOwnerId = typeof candidate.embedNewSessionOwnerId === 'string'
        ? candidate.embedNewSessionOwnerId.trim()
        : '';
    if (expectedAddress.kind === 'newSession' && embedNewSessionOwnerId) {
        normalized.embedNewSessionOwnerId = embedNewSessionOwnerId;
    }
    if (candidate.legacyNewSessionDraftV1 === true) normalized.legacyNewSessionDraftV1 = true;
    if (candidate.legacyExistingSessionDraftV1 === true) normalized.legacyExistingSessionDraftV1 = true;
    const parsedNewSessionLocalState = StrictJsonValueSchema.safeParse(candidate.newSessionLocalState);
    if (
        expectedAddress.kind === 'newSession'
        && parsedNewSessionLocalState.success
        && parsedNewSessionLocalState.data
        && typeof parsedNewSessionLocalState.data === 'object'
        && !Array.isArray(parsedNewSessionLocalState.data)
    ) {
        normalized.newSessionLocalState = parsedNewSessionLocalState.data as unknown as NewSessionDraftLocalState;
    }
    const capture = candidate.launchCurrentnessCapture;
    if (launchUserAttemptId && capture && typeof capture === 'object' && !Array.isArray(capture)) {
        const captureCandidate = capture as Readonly<Record<string, unknown>>;
        const capturedAttemptId = typeof captureCandidate.userAttemptId === 'string' ? captureCandidate.userAttemptId.trim() : '';
        const currentness = readCapturedDraftCurrentness(captureCandidate.currentness, expectedAddress);
        if (capturedAttemptId === launchUserAttemptId && currentness) {
            const configurationUpdatedAtMs = captureCandidate.configurationUpdatedAtMs;
            normalized.launchCurrentnessCapture = {
                userAttemptId: capturedAttemptId,
                currentness,
                ...(typeof configurationUpdatedAtMs === 'number' && Number.isFinite(configurationUpdatedAtMs) && configurationUpdatedAtMs >= 0
                    ? { configurationUpdatedAtMs }
                    : {}),
            };
        }
    }
    const attempt = candidate.discussionMutationAttempt;
    if ((expectedAddress.kind === 'discussion' || expectedAddress.kind === 'newDiscussion')
        && attempt && typeof attempt === 'object' && !Array.isArray(attempt)) {
        const value = attempt as Readonly<Record<string, unknown>>;
        const kind = value.kind;
        const currentnessValue = value.currentness;
        if (currentnessValue && typeof currentnessValue === 'object' && !Array.isArray(currentnessValue)) {
            const currentness = readCapturedDraftCurrentness(currentnessValue, expectedAddress);
            if (currentness && kind === 'create'
                && expectedAddress.kind === 'newDiscussion'
                && typeof value.creationLocalId === 'string' && value.creationLocalId.trim()
                && typeof value.messageLocalId === 'string' && value.messageLocalId.trim()) {
                normalized.discussionMutationAttempt = {
                    kind,
                    creationLocalId: value.creationLocalId.trim(),
                    messageLocalId: value.messageLocalId.trim(),
                    ...(value.anchor === undefined ? {} : { anchor: createStoredReadSchema(DiscussionAnchorV1Schema).parse(value.anchor) }),
                    ...(value.participants === undefined ? {} : { participants: createStoredReadSchema(DiscussionInitialParticipantsV1Schema).parse(value.participants) }),
                    ...(value.replyTarget === undefined ? {} : { replyTarget: createStoredReadSchema(DiscussionReplyTargetV1Schema).parse(value.replyTarget) }),
                    currentness,
                };
            } else if (currentness && kind === 'post'
                && expectedAddress.kind === 'discussion'
                && typeof value.discussionId === 'string' && value.discussionId.trim() === expectedAddress.discussionId
                && typeof value.localId === 'string' && value.localId.trim()) {
                normalized.discussionMutationAttempt = {
                    kind,
                    discussionId: expectedAddress.discussionId,
                    localId: value.localId.trim(),
                    ...(value.replyTarget === undefined ? {} : { replyTarget: createStoredReadSchema(DiscussionReplyTargetV1Schema).parse(value.replyTarget) }),
                    currentness,
                };
            }
        }
    }
    const messagingAttempt = candidate.sessionMessagingMutationAttempt;
    if (expectedAddress.kind === 'session' && isRecord(messagingAttempt)) {
        const currentness = readCapturedDraftCurrentness(messagingAttempt.currentness, expectedAddress);
        const intent = SessionDraftSessionMessagingValueV1Schema.safeParse(messagingAttempt.intent);
        if (currentness && intent.success && typeof messagingAttempt.localId === 'string' && messagingAttempt.localId.trim()) {
            normalized.sessionMessagingMutationAttempt = {
                localId: messagingAttempt.localId.trim(), currentness, intent: intent.data,
                ...(messagingAttempt.custody === undefined ? {} : { custody: readSessionMessagingDraftCustody(messagingAttempt.custody) }),
            };
        }
    }
    return normalized;
}

function normalizePreview(text: string): string {
    return projectInlineReferenceLabelsV1(text).trim().split(/\r?\n/, 1)[0]?.replace(/\s+/g, ' ') ?? '';
}

function isPersistedReplica(value: unknown): value is PersistedReplica {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const candidate = value as Partial<PersistedReplica>;
    return Boolean(candidate.address && candidate.localRawDocument && Array.isArray(candidate.pendingFieldMutations));
}

// The new-session list projection reads only newSession replicas; other kinds never change it.
// Existing-session rows observe their own address through `subscribeSessionDraft`.
function isNewSessionListAddress(address: SessionDraftAddressV2): boolean {
    return address.kind === 'newSession';
}

export class SessionDraftRepository {
    /** Sent messages (by their text's identity) whose outcome this page waits for or looks up. */
    private readonly submittedByThisPage = new Set<string>();
    private readonly scopeStates = new Map<string, ScopeState>();
    private readonly listeners = new Map<string, Set<Listener>>();
    private readonly listListeners = new Map<string, Set<Listener>>();
    private readonly flushInFlight = new Map<string, Promise<SessionDraftFlushResult>>();
    /**
     * Drafts whose writer asked for a flush while one was already on the wire. Only those make the in-flight flush
     * send again; an edit written without a flush request (a keystroke) waits for its writer's own next flush.
     */
    private readonly flushRequestedDuringFlight = new Set<string>();
    private readonly exactReadInFlight = new Map<string, Readonly<{ runtime: RepositoryRuntime; invalidationRevision?: number; promise: Promise<void> }>>();
    /** Exact replicas read under a runtime; a replaced runtime (scope, credentials, reconnect owner) reads again. */
    private readonly exactMaterialized = new Map<string, RepositoryRuntime>();
    private readonly observedTombstoneRevisions = new Map<string, number>();
    /**
     * Per scope and collection, the exact addresses the last finished census (or gap retry) could not
     * open because their Session context was unavailable. Absent means the gap is unknown (no
     * census finished since the last one started), which only a full census can settle.
     */
    private readonly snapshotGaps = new Map<string, ReadonlyMap<string, SessionDraftAddressV2>>();
    /**
     * Per scope and collection, a census that stopped before its last page (failed request, hidden app):
     * its staged-but-unapplied pages and the cursor of the next page. The next census on the same
     * runtime resumes there instead of re-listing the Account. Nothing staged is applied until the
     * listing completes, so a cut-off census never advances local state. A run owns its progress
     * exclusively (taken on start, returned only when it stops early on the same runtime).
     */
    private readonly censusProgress = new Map<string, SessionDraftCensusProgress>();
    private readonly draftRemovalCleanups = new Map<string, Promise<void>>();
    private readonly mutationBatches = new Map<string, ScopeMutationBatch>();
    private readonly snapshotCache = new WeakMap<PersistedReplica, {
        snapshot: SessionDraftSnapshot;
        composerSnapshot?: SessionComposerDraftSnapshot | null;
    }>();
    private readonly existingProjectionCache = new WeakMap<PersistedReplica, ExistingSessionDraftProjection | null>();
    /** Reuse validated Account documents only under the cipher that admitted their exact bytes. */
    private readonly openedAccountDocuments = new WeakMap<SessionDraftDocumentV2, Readonly<{
        cipher: SessionDraftRepositoryCipher;
        content: SessionDraftStoredContentEnvelopeV2;
    }>>();
    private readonly newListProjectionCache = new Map<string, readonly NewSessionDraftProjection[]>();
    /**
     * The last projection of each new-session draft replica. A replica is replaced on every write,
     * so an unchanged replica with an unchanged status keeps its projection object across list
     * rebuilds: every draft row renders from these objects, and a rebuild caused by one draft (or by
     * a repository notification that changed nothing) must not hand every other row a new one.
     */
    private readonly newProjectionCache = new WeakMap<PersistedReplica, NewSessionDraftProjection>();
    /** The last list per scope, reused when a rebuild yields the same projections in the same order. */
    private readonly lastNewListProjection = new Map<string, readonly NewSessionDraftProjection[]>();
    private runtime: RepositoryRuntime;
    private readonly storage: SessionDraftRepositoryStorage;
    private readonly randomUUID: () => string;
    private readonly now: () => number;

    constructor(options: RepositoryOptions) {
        this.storage = options.storage;
        this.runtime = {
            epoch: 0,
            scopeKey: options.scope ? serverAccountScopeKeySuffix(options.scope) : null,
            transport: options.transport,
            cipher: options.cipher,
            syncEnabled: options.syncEnabled,
            onFlushRetryRequested: options.onFlushRetryRequested,
            onDraftRemoved: options.onDraftRemoved,
        };
        this.randomUUID = options.randomUUID ?? platformRandomUUID;
        this.now = options.now ?? Date.now;
    }

    configure(options: Readonly<{
        scope?: SessionDraftRepositoryScope;
        transport?: SessionDraftRepositoryTransport;
        cipher?: SessionDraftRepositoryCipher;
        syncEnabled: boolean;
        onFlushRetryRequested?: SessionDraftRepositoryScopedRuntime['onFlushRetryRequested'];
        onDraftRemoved?: RepositoryOptions['onDraftRemoved'];
    }>): void {
        this.runtime = {
            epoch: this.runtime.epoch + 1,
            scopeKey: options.scope ? serverAccountScopeKeySuffix(options.scope) : null,
            transport: options.transport,
            cipher: options.cipher ?? this.runtime.cipher,
            syncEnabled: options.syncEnabled,
            onFlushRetryRequested: options.onFlushRetryRequested,
            onDraftRemoved: options.onDraftRemoved,
        };
    }

    private syncRuntime(scope: SessionDraftRepositoryScope): SyncRepositoryRuntime | null {
        const runtime = this.runtime;
        if (!runtime.syncEnabled || !runtime.transport) return null;
        if (runtime.scopeKey !== null && runtime.scopeKey !== this.scopeKey(scope)) return null;
        return runtime as SyncRepositoryRuntime;
    }

    private isCurrentRuntime(runtime: RepositoryRuntime): boolean {
        return runtime.epoch === this.runtime.epoch;
    }

    private isSyncEnabledForScope(scope: SessionDraftRepositoryScope): boolean {
        return this.syncRuntime(scope) !== null;
    }

    /** Drops the drafts held in memory for the Accounts whose scope matches. */
    forgetScopes(matches: (scopeKey: string) => boolean): void {
        for (const scopeKey of this.scopeStates.keys()) if (matches(scopeKey)) this.scopeStates.delete(scopeKey);
        this.newListProjectionCache.clear();
        this.lastNewListProjection.clear();
    }

    resetForTests(): void {
        this.submittedByThisPage.clear();
        this.scopeStates.clear();
        this.listeners.clear();
        this.listListeners.clear();
        this.flushInFlight.clear();
        this.flushRequestedDuringFlight.clear();
        this.exactReadInFlight.clear();
        this.observedTombstoneRevisions.clear();
        this.snapshotGaps.clear();
        this.censusProgress.clear();
        this.mutationBatches.clear();
        this.draftRemovalCleanups.clear();
        this.newListProjectionCache.clear();
        this.lastNewListProjection.clear();
    }

    private scopeKey(scope: SessionDraftRepositoryScope): string {
        return serverAccountScopeKeySuffix(scope);
    }

    private storageKey(scope: SessionDraftRepositoryScope): string {
        return `${STORAGE_PREFIX}:${this.scopeKey(scope)}`;
    }

    private replicaListenerKey(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2): string {
        return `${this.scopeKey(scope)}:${canonicalSessionDraftAddressV2(address)}`;
    }

    private censusKey(scope: SessionDraftRepositoryScope, addressKind?: 'newSession'): string {
        return JSON.stringify([this.scopeKey(scope), addressKind ?? null]);
    }

    private getScopeState(scope: SessionDraftRepositoryScope): ScopeState {
        const scopeKey = this.scopeKey(scope);
        const cached = this.scopeStates.get(scopeKey);
        if (cached) return cached;
        const state: ScopeState = { loaded: false, replicas: new Map(), persisted: new Map() };
        const recordKey = this.storageKey(scope);
        // A refused migration keeps the whole-scope record for recovery.
        this.migrateLegacyScopeRecord(scope, recordKey);
        if (this.isScopeEnvelopeUnreadable(recordKey)) {
            state.unreadableRetainedContent = true;
            console.warn('Session drafts: 1 stored record(s) could not be read and were left in place.');
        }
        this.scopeStates.set(scopeKey, state);
        return state;
    }

    private getScopeStateWithAllReplicas(scope: SessionDraftRepositoryScope): ScopeState {
        const state = this.getScopeState(scope);
        if (state.loaded) return state;
        let unreadableRecords = 0;
        const rowPrefix = sessionDraftRowKey(this.storageKey(scope), '');
        for (const key of this.storage.getAllKeys()) {
            if (!key.startsWith(rowPrefix)) continue;
            const replicaKey = key.slice(rowPrefix.length);
            if (state.replicas.has(replicaKey)) continue;
            const restored = this.readStoredReplica(replicaKey, this.storage.getString(key));
            if (restored === 'unreadable') unreadableRecords += 1;
            else if (restored !== 'retained') {
                state.replicas.set(replicaKey, restored);
                state.persisted.set(replicaKey, restored);
            }
        }
        if (unreadableRecords > 0) {
            state.unreadableRetainedContent = true;
            // A count only: stored drafts, their addresses and the Account stay out of logs.
            console.warn(`Session drafts: ${unreadableRecords} stored record(s) could not be read and were left in place.`);
        }
        state.loaded = true;
        return state;
    }

    /** Envelope fields are retained custody this build reads none of; unknown bytes stay unreadable. */
    private isScopeEnvelopeUnreadable(recordKey: string): boolean {
        const envelope = this.storage.getString(recordKey);
        if (envelope === undefined) return false;
        try {
            return !parseSessionDraftScopeEnvelope(envelope);
        } catch {
            return true;
        }
    }

    /** Native and in-memory storage meet a 0.2 whole-scope record here; the browser migrates at prepare. */
    private migrateLegacyScopeRecord(scope: SessionDraftRepositoryScope, recordKey: string): void {
        const raw = this.storage.getString(recordKey);
        if (!isLegacySessionDraftScopeRecord(raw)) return;
        const changes = migrateLegacySessionDraftScope(recordKey, raw, (key) => this.storage.getString(key));
        if (!changes) {
            console.warn('Session draft migration refused: a stored draft differs from the whole-scope copy; both were kept.');
            return;
        }
        for (const [key, value] of changes) {
            if (value === undefined) this.storage.delete(key);
            else this.storage.set(key, value);
        }
        this.scheduleStorageFlush(scope);
    }

    /**
     * One stored draft record. Unknown address custody stays opaque (`retained`): in particular,
     * retired development-only Session Discussion drafts are neither normalized nor
     * read/rekeyed/synchronized, and their records are never rewritten.
     */
    private readStoredReplica(replicaKey: string, raw: string | undefined): PersistedReplica | 'retained' | 'unreadable' {
        if (!parseCanonicalSessionDraftAddressV2(replicaKey)) return 'retained';
        if (raw === undefined) return 'unreadable';
        let replica: unknown;
        try {
            replica = JSON.parse(raw);
        } catch {
            // Preserve the unreadable bytes. A later compatible build may recover them.
            return 'unreadable';
        }
        if (!isPersistedReplica(replica)) return 'unreadable';
        const localRawDocument = readStoredDraftDocument(replica.localRawDocument);
        const storedAddress = createStoredReadSchema(SessionDraftAddressV2Schema).safeParse(replica.address);
        const address = storedAddress.success ? storedAddress.data : replica.address;
        return {
            ...replica,
            address,
            localRawDocument,
            errorReason: SESSION_DRAFT_REPLICA_ERROR_REASONS.find(reason => reason === replica.errorReason),
            // Records omit only exact duplicates (v2 compaction).
            baseRawDocument: !Object.prototype.hasOwnProperty.call(replica, 'baseRawDocument')
                ? localRawDocument
                : readStoredDraftDocument(replica.baseRawDocument),
            pendingFieldMutations: replica.pendingFieldMutations.map((mutation) => ({
                ...mutation,
                field: !Object.prototype.hasOwnProperty.call(mutation, 'field')
                    ? getField(replica.localRawDocument, mutation.path)
                    : mutation.field,
                mutationId: typeof mutation.mutationId === 'string'
                    ? mutation.mutationId
                    : mutation.field?.mutationId ?? this.randomUUID(),
                intent: mutation.intent === 'clearCaptured' ? 'clearCaptured' : 'edit',
            })),
            deleteWhenEmpty: replica.deleteWhenEmpty === true,
            documentRevision: typeof replica.documentRevision === 'number'
                && Number.isSafeInteger(replica.documentRevision)
                && replica.documentRevision >= 0
                ? replica.documentRevision
                : 0,
            localSupplement: normalizeLocalSupplement(replica.localSupplement, address),
        };
    }

    /**
     * Writes only the drafts whose replica object changed since the last persist (replicas are
     * replaced, never mutated), so an edit costs one record regardless of how many drafts the
     * Account holds. Hydration defaults are a read projection: an unchanged draft keeps its stored
     * bytes.
     */
    private persist(scope: SessionDraftRepositoryScope): void {
        const state = this.getScopeState(scope);
        const recordKey = this.storageKey(scope);
        for (const [key, replica] of state.replicas) {
            // Unauthored New Session context lives only for this process (see `seededContext`).
            const stored = isUnauthoredNewSessionContext(replica) ? undefined : replica;
            if (state.persisted.get(key) === stored) continue;
            if (stored) {
                this.storage.set(sessionDraftRowKey(recordKey, key), serializeSessionDraftReplica(stored));
                state.persisted.set(key, stored);
            } else {
                this.storage.delete(sessionDraftRowKey(recordKey, key));
                state.persisted.delete(key);
            }
        }
        for (const key of state.persisted.keys()) {
            if (state.replicas.has(key)) continue;
            this.storage.delete(sessionDraftRowKey(recordKey, key));
            state.persisted.delete(key);
        }
        this.scheduleStorageFlush(scope);
    }

    private scheduleStorageFlush(scope: SessionDraftRepositoryScope): void {
        if (this.storage.flush) {
            // The storage boundary coalesces writes; failures remain visible until a durable retry.
            void Promise.resolve().then(() => this.flushStorage(scope)).catch(() => {});
        }
    }

    private setPersistenceError(scope: SessionDraftRepositoryScope, failure: true | ReadonlySet<string> | undefined): void {
        const scopeKey = this.scopeKey(scope);
        const state = this.scopeStates.get(scopeKey);
        if (!state) return;
        const previous = state.persistenceError;
        if (previous === failure || (previous instanceof Set && failure instanceof Set
            && previous.size === failure.size && [...failure].every((key) => previous.has(key)))) return;
        state.persistenceError = failure;
        const addresses = [...state.replicas.values()].map((replica) => replica.address);
        if (addresses.some(isNewSessionListAddress)) this.newListProjectionCache.delete(scopeKey);
        this.notifyBatch(scope, addresses);
    }

    /** With an `address`, only that draft has to be saved: a copy another tab holds of a different one is no failure here. */
    private async flushStorage(scope: SessionDraftRepositoryScope, address?: SessionDraftAddressV2): Promise<void> {
        try {
            await this.storage.flush?.();
            this.setPersistenceError(scope, undefined);
        } catch (error) {
            const withheld = error instanceof SessionDraftChangedInAnotherTabError ? error.recordKeys : undefined;
            this.setPersistenceError(scope, withheld ?? true);
            if (address && withheld && !withheld.has(this.recordKey(scope, address))) return;
            throw error;
        }
    }

    /**
     * Around a save to the Home, another tab's stored copy is no reason to stop: the Home compares the
     * two texts and keeps both for a choice, where stopping would leave this one in memory only.
     */
    private async flushStorageForHomeSave(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2): Promise<void> {
        try {
            await this.flushStorage(scope, address);
        } catch (error) {
            if (!(error instanceof SessionDraftChangedInAnotherTabError)) throw error;
        }
    }

    private isUnsaved(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2): boolean {
        const failure = this.getScopeState(scope).persistenceError;
        if (failure === true) return true;
        // Once the Home has every edit, the copy another tab keeps of this draft hides nothing.
        return failure?.has(this.recordKey(scope, address)) === true
            && this.readReplica(scope, address)?.pendingFieldMutations.length !== 0;
    }

    private recordKey(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2): string {
        return sessionDraftRowKey(this.storageKey(scope), canonicalSessionDraftAddressV2(address));
    }

    private projectedStatus(scope: SessionDraftRepositoryScope, replica: PersistedReplica): SessionDraftStatus {
        return this.isUnsaved(scope, replica.address) ? 'error' : replica.status;
    }

    private notify(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2): void {
        this.notifyBatch(scope, [address]);
    }

    private notifyBatch(scope: SessionDraftRepositoryScope, addresses: Iterable<SessionDraftAddressV2>): void {
        let newSessionListChanged = false;
        for (const address of addresses) {
            const listenerKey = this.replicaListenerKey(scope, address);
            for (const listener of this.listeners.get(listenerKey) ?? []) listener();
            newSessionListChanged ||= isNewSessionListAddress(address);
        }
        if (!newSessionListChanged) return;
        for (const listener of this.listListeners.get(this.scopeKey(scope)) ?? []) listener();
    }

    private recordMutation(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2): boolean {
        const batch = this.mutationBatches.get(this.scopeKey(scope));
        if (!batch) return false;
        batch.changedAddresses.set(canonicalSessionDraftAddressV2(address), address);
        return true;
    }

    private publishDraftRemoved(
        scope: SessionDraftRepositoryScope,
        removed: Readonly<{
            address: SessionDraftAddressV2;
            document: SessionDraftDocumentV2;
            replica: PersistedReplica;
        }>,
    ): void {
        const cleanup = this.runtime.onDraftRemoved;
        const key = this.replicaListenerKey(scope, removed.address);
        if (this.draftRemovalCleanups.has(key)) return;
        const pending = Promise.resolve().then(async () => {
            await cleanup?.({ scope, address: removed.address, document: removed.document });
            if (removed.address.kind === 'newSession') {
                clearNewSessionAttachmentDrafts(resolveNewSessionDraftAttachmentFlowId(removed.address.draftId), scope);
            }
        }).catch((error) => {
            // The remote tombstone is already authoritative. Restore only the
            // local retry surface, and never overwrite a newer local draft.
            const state = this.getScopeState(scope);
            const replicaKey = canonicalSessionDraftAddressV2(removed.address);
            if (!state.replicas.has(replicaKey)) {
                state.replicas.set(replicaKey, { ...removed.replica, status: 'error', errorReason: 'cleanup' });
                if (isNewSessionListAddress(removed.address)) this.newListProjectionCache.delete(this.scopeKey(scope));
                this.persist(scope);
                this.notify(scope, removed.address);
            }
            throw error;
        });
        this.draftRemovalCleanups.set(key, pending);
        // Callers at authoritative async boundaries await this exact promise.
        // The rejection observer only prevents a transient unhandled rejection
        // while an atomic batch finishes publishing its local state.
        void pending.catch(() => undefined);
    }

    private async awaitDraftRemovalCleanup(
        scope: SessionDraftRepositoryScope,
        address: SessionDraftAddressV2,
    ): Promise<void> {
        const key = this.replicaListenerKey(scope, address);
        const pending = this.draftRemovalCleanups.get(key);
        if (!pending) return;
        try {
            await pending;
        } finally {
            if (this.draftRemovalCleanups.get(key) === pending) {
                this.draftRemovalCleanups.delete(key);
            }
        }
    }

    private withAtomicScopeMutation<T>(scope: SessionDraftRepositoryScope, mutate: () => T): T {
        const scopeKey = this.scopeKey(scope);
        if (this.mutationBatches.has(scopeKey)) return mutate();
        const state = this.getScopeState(scope);
        const batch: ScopeMutationBatch = {
            originalReplicas: new Map(state.replicas),
            changedAddresses: new Map(),
            removedDrafts: new Map(),
        };
        this.mutationBatches.set(scopeKey, batch);
        try {
            const result = mutate();
            this.persist(scope);
            this.mutationBatches.delete(scopeKey);
            if (batch.changedAddresses.size > 0) this.notifyBatch(scope, batch.changedAddresses.values());
            for (const [key, removed] of batch.removedDrafts) {
                if (!state.replicas.has(key)) this.publishDraftRemoved(scope, removed);
            }
            return result;
        } catch (error) {
            state.replicas = batch.originalReplicas;
            this.newListProjectionCache.delete(scopeKey);
            this.mutationBatches.delete(scopeKey);
            throw error;
        }
    }

    private writeReplica(scope: SessionDraftRepositoryScope, replica: PersistedReplica): void {
        const next = replica.status !== 'error' && replica.errorReason ? { ...replica, errorReason: undefined } : replica;
        this.getScopeState(scope).replicas.set(canonicalSessionDraftAddressV2(replica.address), next);
        if (isNewSessionListAddress(replica.address)) this.newListProjectionCache.delete(this.scopeKey(scope));
        if (this.recordMutation(scope, replica.address)) return;
        this.persist(scope);
        this.notify(scope, replica.address);
    }

    private writeLatestReplicaStatus(
        scope: SessionDraftRepositoryScope,
        address: SessionDraftAddressV2,
        presentation: Readonly<{ status: 'offline' | 'unsupported' }>
            | Readonly<{ status: 'error'; errorReason: SessionDraftReplicaErrorReason }>,
    ): void {
        const latest = this.readReplica(scope, address);
        if (latest) this.writeReplica(scope, { ...latest, ...presentation });
    }

    private deleteReplica(
        scope: SessionDraftRepositoryScope,
        address: SessionDraftAddressV2,
        options: Readonly<{ authoritativeRemoval?: boolean }> = {},
    ): void {
        const current = this.readReplica(scope, address);
        const deleted = this.getScopeState(scope).replicas.delete(canonicalSessionDraftAddressV2(address));
        if (!deleted) return;
        if (isNewSessionListAddress(address)) this.newListProjectionCache.delete(this.scopeKey(scope));
        if (this.recordMutation(scope, address)) {
            if (options.authoritativeRemoval && current?.localRawDocument) {
                this.mutationBatches.get(this.scopeKey(scope))?.removedDrafts.set(
                    canonicalSessionDraftAddressV2(address),
                    { address, document: current.localRawDocument, replica: current },
                );
            }
            return;
        }
        this.persist(scope);
        this.notify(scope, address);
        if (options.authoritativeRemoval && current?.localRawDocument) {
            this.publishDraftRemoved(scope, { address, document: current.localRawDocument, replica: current });
        }
    }

    private readReplica(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2): PersistedReplica | null {
        const state = this.getScopeState(scope);
        const key = canonicalSessionDraftAddressV2(address);
        const existing = state.replicas.get(key);
        if (existing || state.loaded) return existing ?? null;
        const raw = this.storage.getString(sessionDraftRowKey(this.storageKey(scope), key));
        if (raw === undefined) return null;
        const restored = this.readStoredReplica(key, raw);
        if (restored === 'unreadable') {
            if (!state.unreadableRetainedContent) {
                state.unreadableRetainedContent = true;
                console.warn('Session drafts: 1 stored record(s) could not be read and were left in place.');
            }
            return null;
        }
        if (restored === 'retained') return null;
        state.replicas.set(key, restored);
        state.persisted.set(key, restored);
        return restored;
    }

    private readSnapshotCacheEntry(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2) {
        const replica = this.readReplica(scope, address);
        if (!replica?.localRawDocument) return null;
        const cached = this.snapshotCache.get(replica);
        const status = this.projectedStatus(scope, replica);
        const errorReason = status !== 'error' ? undefined
            : this.isUnsaved(scope, replica.address) ? 'storage' : replica.errorReason;
        if (cached?.snapshot.status === status && cached.snapshot.errorReason === errorReason) return cached;
        const snapshot: SessionDraftSnapshot = {
            address: replica.address,
            document: replica.localRawDocument,
            revision: replica.documentRevision ?? 0,
            status,
            ...(errorReason ? { errorReason } : {}),
            conflict: replica.conflict,
            createdAt: replica.createdAt,
            updatedAt: replica.updatedAt,
            materialized: replica.materialized,
            localSupplement: replica.localSupplement,
        };
        const entry: { snapshot: SessionDraftSnapshot; composerSnapshot?: SessionComposerDraftSnapshot | null } = { snapshot };
        this.snapshotCache.set(replica, entry);
        return entry;
    }

    getSessionDraftSnapshot(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2): SessionDraftSnapshot | null {
        return this.readSnapshotCacheEntry(scope, address)?.snapshot ?? null;
    }

    getSessionComposerDraftSnapshot(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2): SessionComposerDraftSnapshot | null {
        const entry = this.readSnapshotCacheEntry(scope, address);
        if (!entry) return null;
        if (entry.composerSnapshot === undefined) {
            const content = readComposerContent(entry.snapshot.document);
            const { document: _rawDocument, ...metadata } = entry.snapshot;
            entry.composerSnapshot = content ? { ...metadata, ...content } : null;
        }
        return entry.composerSnapshot;
    }

    subscribeSessionDraft(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2, listener: Listener): () => void {
        const key = this.replicaListenerKey(scope, address);
        const listeners = this.listeners.get(key) ?? new Set();
        listeners.add(listener);
        this.listeners.set(key, listeners);
        return () => {
            listeners.delete(listener);
            if (listeners.size === 0) this.listeners.delete(key);
        };
    }

    subscribeSessionDraftList(scope: SessionDraftRepositoryScope, listener: Listener): () => void {
        const key = this.scopeKey(scope);
        const listeners = this.listListeners.get(key) ?? new Set();
        listeners.add(listener);
        this.listListeners.set(key, listeners);
        return () => {
            listeners.delete(listener);
            if (listeners.size === 0) this.listListeners.delete(key);
        };
    }

    private applyWrites(
        scope: SessionDraftRepositoryScope,
        address: SessionDraftAddressV2,
        writes: ReadonlyArray<Readonly<{ path: DraftFieldPathV1; value: StrictJsonValue | undefined }>>,
        materializationIntent: SessionDraftMaterializationIntent,
    ): void {
        const existing = this.readReplica(scope, address);
        let document = existing?.localRawDocument ?? createEmptyDocument(address, this.randomUUID);
        let pending = [...(existing?.pendingFieldMutations ?? [])];
        let changed = false;
        // What the opener declared is not the person's writing: on its context only these edits decide.
        let openerEdits = isUnauthoredNewSessionContext(existing) ? createEmptyDocument(address, this.randomUUID) : null;
        for (const write of writes) {
            const previous = getField(document, write.path);
            if (write.value === undefined && !previous) continue;
            if (write.value !== undefined && previous && areJsonValuesEqual(previous.value, write.value)) continue;
            const priorPending = pending.find((mutation) => pathKey(mutation.path) === pathKey(write.path));
            const field = write.value === undefined
                ? null
                : { mutationId: this.randomUUID(), value: write.value };
            const nextDocument = setField(document, write.path, field);
            const appliedField = getField(nextDocument, write.path);
            const didApply = field
                ? appliedField?.mutationId === field.mutationId
                : appliedField === null;
            if (!didApply) continue;
            document = nextDocument;
            if (openerEdits && field) openerEdits = setField(openerEdits, write.path, { ...field, value: withoutOpenerPageAttachment(field.value) });
            pending = pending.filter((mutation) => pathKey(mutation.path) !== pathKey(write.path));
            pending.push({
                path: write.path,
                mutationId: field?.mutationId ?? this.randomUUID(),
                intent: 'edit',
                baseMutationId: priorPending?.baseMutationId ?? getField(existing?.baseRawDocument ?? null, write.path)?.mutationId ?? null,
                field,
            });
            changed = true;
        }
        // A Send turns an opener's untouched context into a kept draft, so that its attempt survives a reload.
        const launchKeepsContext = materializationIntent === 'launchInterrupted' && existing?.materialized === false;
        if (!changed && !launchKeepsContext && (existing || materializationIntent === 'passiveHydration')) return;
        const now = this.now();
        const materialized = existing?.materialized === true
            || materializationIntent === 'seeded'
            || materializationIntent === 'launchInterrupted'
            || (materializationIntent === 'userEdit' && (address.kind === 'newSession'
                // Opening the composer autosaves resolved configuration; only
                // authored content turns a New Session into a kept draft.
                ? hasMeaningfulContent(openerEdits ?? document, address)
                : changed || hasMeaningfulContent(document, address)));
        // An unauthored New Session stays entry context: only an opener's context write (or a later
        // edit of that local context) is kept, unsynced and unlisted, and nothing else is stored.
        const entryContext = !materialized && address.kind === 'newSession';
        if (entryContext && !existing && materializationIntent !== 'seededContext') return;
        const meaningfulContent = hasMeaningfulContent(document, address, { localSupplement: existing?.localSupplement });
        this.writeReplica(scope, {
            address,
            baseRevision: existing?.baseRevision ?? 'absent',
            baseRawDocument: existing?.baseRawDocument ?? null,
            localRawDocument: document,
            documentRevision: (existing?.documentRevision ?? 0) + (changed ? 1 : 0),
            pendingFieldMutations: pending,
            unansweredFieldIds: existing?.unansweredFieldIds,
            status: !entryContext && this.isSyncEnabledForScope(scope) ? 'pending' : 'clean',
            conflict: existing?.conflict ?? null,
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
            materialized: address.kind === 'newSession' ? materialized : meaningfulContent,
            deleteWhenEmpty: changed && meaningfulContent ? false : existing?.deleteWhenEmpty ?? false,
            localSupplement: existing?.localSupplement ?? {},
        });
    }

    writeSessionDraftLocalSupplement(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        patch: Readonly<{
            launchUserAttemptId?: string | null;
            embedNewSessionOwnerId?: string | null;
            discussionMutationAttempt?: SessionDiscussionDraftMutationAttempt | null;
            sessionMessagingMutationAttempt?: SessionMessagingDraftMutationAttempt | null;
            newSessionLocalState?: NewSessionDraftLocalState | null;
            legacyNewSessionDraftV1?: true | null;
            legacyExistingSessionDraftV1?: true | null;
        }>;
    }>): void {
        const existing = this.readReplica(params.scope, params.address);
        if (!existing) return;
        const nextSupplement = { ...existing.localSupplement };
        if (params.patch.launchUserAttemptId === null) {
            delete nextSupplement.launchUserAttemptId;
            delete nextSupplement.launchCurrentnessCapture;
        } else if (params.patch.launchUserAttemptId !== undefined) {
            const userAttemptId = params.patch.launchUserAttemptId.trim();
            if (!userAttemptId) {
                delete nextSupplement.launchUserAttemptId;
                delete nextSupplement.launchCurrentnessCapture;
            } else {
                nextSupplement.launchUserAttemptId = userAttemptId;
            }
            if (nextSupplement.launchCurrentnessCapture?.userAttemptId !== userAttemptId) {
                delete nextSupplement.launchCurrentnessCapture;
            }
        }
        if (params.patch.embedNewSessionOwnerId === null) delete nextSupplement.embedNewSessionOwnerId;
        else if (params.patch.embedNewSessionOwnerId !== undefined) {
            const ownerId = params.patch.embedNewSessionOwnerId.trim();
            if (ownerId) nextSupplement.embedNewSessionOwnerId = ownerId;
            else delete nextSupplement.embedNewSessionOwnerId;
        }
        if (params.patch.newSessionLocalState === null) delete nextSupplement.newSessionLocalState;
        else if (params.patch.newSessionLocalState !== undefined) nextSupplement.newSessionLocalState = params.patch.newSessionLocalState;
        if (params.patch.discussionMutationAttempt === null) delete nextSupplement.discussionMutationAttempt;
        else if (params.patch.discussionMutationAttempt !== undefined) {
            const attempt = params.patch.discussionMutationAttempt;
            if (!addressesEqual(attempt.currentness.address, params.address)) {
                throw new Error('Discussion mutation attempt must belong to its exact draft');
            }
            nextSupplement.discussionMutationAttempt = structuredClone(attempt);
        }
        if (params.patch.sessionMessagingMutationAttempt === null) delete nextSupplement.sessionMessagingMutationAttempt;
        else if (params.patch.sessionMessagingMutationAttempt !== undefined) {
            const attempt = params.patch.sessionMessagingMutationAttempt;
            if (!addressesEqual(attempt.currentness.address, params.address)) {
                throw new Error('Session message attempt must belong to its exact draft');
            }
            nextSupplement.sessionMessagingMutationAttempt = structuredClone(attempt);
        }
        if (params.patch.legacyNewSessionDraftV1 === null) delete nextSupplement.legacyNewSessionDraftV1;
        else if (params.patch.legacyNewSessionDraftV1 === true) nextSupplement.legacyNewSessionDraftV1 = true;
        if (params.patch.legacyExistingSessionDraftV1 === null) delete nextSupplement.legacyExistingSessionDraftV1;
        else if (params.patch.legacyExistingSessionDraftV1 === true) nextSupplement.legacyExistingSessionDraftV1 = true;
        const meaningfulContent = isUnauthoredNewSessionContext(existing)
            ? hasLocalInstructionsAuthoring(nextSupplement)
            : existing.localRawDocument
                && hasMeaningfulContent(existing.localRawDocument, params.address, { localSupplement: nextSupplement });
        this.writeReplica(params.scope, { ...existing, localSupplement: nextSupplement,
            ...(meaningfulContent ? { materialized: true, deleteWhenEmpty: false } : {}),
        });
    }

    /**
     * One writer for the main Session composer draft and for an attached Run's
     * composer draft. The Run destination only selects the synchronized address;
     * the document shape, fields and conflict semantics are unchanged.
     */
    writeExistingSessionDraft(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        sessionId: string;
        runId?: string;
        patch: ExistingSessionDraftPatch;
        materializationIntent?: SessionDraftMaterializationIntent;
    }>): void {
        const writes: Array<{ path: DraftFieldPathV1; value: StrictJsonValue | undefined }> = [];
        if (params.patch.nextPromptPermissionMode !== undefined) {
            const mode = params.patch.nextPromptPermissionMode === null
                ? undefined
                : parsePermissionIntentAlias(params.patch.nextPromptPermissionMode);
            if (mode === null) throw new Error('Invalid next-prompt permission mode');
            writes.push({ path: { kind: 'extension', pluginId: 'happier', fieldId: 'nextPromptPermissionModeV1' }, value: mode });
        }
        if (params.patch.text !== undefined) writes.push({ path: { kind: 'composer', field: 'text' }, value: params.patch.text });
        if (params.patch.mentions !== undefined) writes.push({ path: { kind: 'composer', field: 'mentions' }, value: params.patch.mentions });
        if (params.patch.attachments !== undefined) writes.push({ path: { kind: 'composer', field: 'attachments' }, value: params.patch.attachments });
        if (params.patch.routing?.recipient !== undefined) writes.push({ path: { kind: 'routing', field: 'recipient' }, value: params.patch.routing.recipient });
        if (params.patch.routing?.agentContinuation !== undefined) writes.push({ path: { kind: 'routing', field: 'agentContinuation' }, value: params.patch.routing.agentContinuation });
        if (params.patch.routing?.executionRunRequestedAction !== undefined) {
            writes.push({
                // The released wire field stores the current canonical Pending
                // requested-action value; UI naming does not widen draft V1.
                path: { kind: 'routing', field: 'executionRunDelivery' },
                value: params.patch.routing.executionRunRequestedAction,
            });
        }
        if (params.patch.sessionMessaging !== undefined) {
            writes.push({
                path: SESSION_MESSAGING_DRAFT_FIELD_PATH,
                value: params.patch.sessionMessaging === null
                    ? undefined
                    : StrictJsonValueSchema.parse(SessionDraftSessionMessagingValueV1Schema.parse(params.patch.sessionMessaging)),
            });
        }
        if (params.patch.sessionDiscussionSelectionSourceV1 !== undefined) {
            writes.push({
                path: SESSION_DISCUSSION_SELECTION_SOURCE_DRAFT_PATH,
                value: params.patch.sessionDiscussionSelectionSourceV1 === null
                    ? undefined
                    : StrictJsonValueSchema.parse(params.patch.sessionDiscussionSelectionSourceV1),
            });
        }
        if (params.patch.scmCommitMessageV1 !== undefined) {
            writes.push({
                path: SESSION_SCM_COMMIT_MESSAGE_DRAFT_PATH,
                value: params.patch.scmCommitMessageV1 === null || params.patch.scmCommitMessageV1 === ''
                    ? undefined
                    : params.patch.scmCommitMessageV1,
            });
        }
        if (params.patch.scmPullRequestV1 !== undefined) {
            writes.push({
                path: SESSION_SCM_PULL_REQUEST_DRAFT_PATH,
                value: params.patch.scmPullRequestV1 === null
                    ? undefined
                    : StrictJsonValueSchema.parse(SessionScmPullRequestDraftV1Schema.parse(params.patch.scmPullRequestV1)),
            });
        }
        if (params.patch.executionRunLauncher) {
            const { key, patch } = params.patch.executionRunLauncher;
            for (const field of ['text', 'mentions', 'attachments', 'selection'] as const) {
                const value = patch[field];
                if (value === undefined) continue;
                writes.push({
                    path: executionRunLauncherDraftFieldPath(key, field),
                    value: value === null || value === '' || (Array.isArray(value) && value.length === 0)
                        ? undefined : StrictJsonValueSchema.parse(value),
                });
            }
        }
        const address: SessionDraftAddressV2 = params.runId
            ? { kind: 'run', sessionId: params.sessionId, runId: params.runId }
            : { kind: 'session', sessionId: params.sessionId };
        this.applyWrites(params.scope, address, writes, params.materializationIntent ?? 'userEdit');
    }

    /** Human conversation drafts share this repository, cipher and lifecycle. */
    writeDiscussionSessionDraft(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: Extract<SessionDraftAddressV2, { kind: 'discussion' | 'newDiscussion' }>;
        patch: DiscussionSessionDraftPatch;
        materializationIntent?: SessionDraftMaterializationIntent;
    }>): void {
        const writes: Array<{ path: DraftFieldPathV1; value: StrictJsonValue }> = [];
        if (params.patch.replyTarget !== undefined) writes.push({ path: { kind: 'replyTarget' }, value: params.patch.replyTarget === null ? null : DiscussionReplyTargetV1Schema.parse(params.patch.replyTarget) });
        if (params.patch.recipients !== undefined) writes.push({ path: { kind: 'recipients' }, value: DiscussionInitialParticipantsV1Schema.parse(params.patch.recipients) });
        if (params.patch.participants !== undefined) {
            if (params.address.kind !== 'newDiscussion') throw new Error('Only a new Discussion draft carries initial participants');
            writes.push({ path: { kind: 'participants' }, value: DiscussionInitialParticipantsV1Schema.parse(params.patch.participants) });
        }
        if (params.patch.passage !== undefined) {
            const passage = params.patch.passage === null ? null : DocPassageRefV1Schema.parse(params.patch.passage);
            if (passage !== null && passage.ref.serverId !== params.scope.serverId) {
                throw new Error('Discussion draft passage requires the exact captured Home');
            }
            writes.push({ path: { kind: 'passage' }, value: passage });
        }
        if (params.patch.submission !== undefined) writes.push({ path: { kind: 'submission' }, value: StrictJsonValueSchema.parse(params.patch.submission) });
        if (params.patch.text !== undefined) writes.push({ path: { kind: 'composer', field: 'text' }, value: params.patch.text });
        if (params.patch.mentions !== undefined) writes.push({ path: { kind: 'composer', field: 'mentions' }, value: params.patch.mentions });
        if (params.patch.attachments !== undefined) writes.push({ path: { kind: 'composer', field: 'attachments' },
            value: DiscussionDraftDocumentV2Schema.shape.composer.shape.attachments.shape.value.parse(params.patch.attachments) });
        if (params.patch.title !== undefined) {
            if (params.address.kind !== 'newDiscussion') {
                throw new Error('Only a new-discussion draft carries a title field');
            }
            writes.push({ path: { kind: 'title' }, value: params.patch.title });
        }
        this.applyWrites(params.scope, params.address, writes, params.materializationIntent ?? 'userEdit');
    }

    writeNewSessionDraft(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        draftId: string;
        patch: NewSessionDraftPatch;
        materializationIntent: SessionDraftMaterializationIntent;
    }>): void {
        const writes: Array<{ path: DraftFieldPathV1; value: StrictJsonValue }> = [];
        if (params.patch.text !== undefined) writes.push({ path: { kind: 'composer', field: 'text' }, value: params.patch.text });
        if (params.patch.mentions !== undefined) writes.push({ path: { kind: 'composer', field: 'mentions' }, value: params.patch.mentions });
        if (params.patch.attachments !== undefined) writes.push({ path: { kind: 'composer', field: 'attachments' }, value: params.patch.attachments });
        for (const [fieldId, value] of Object.entries(params.patch.authoring ?? {})) {
            if (value !== undefined) writes.push({ path: { kind: 'authoring', fieldId: fieldId as keyof SyncedSessionAuthoringValueV2 }, value: value as StrictJsonValue });
        }
        this.applyWrites(params.scope, { kind: 'newSession', draftId: params.draftId }, writes, params.materializationIntent);
    }

    /** Open remains agent-free while sharing retained draft field conflicts and storage. */
    writeProjectOpenDraft(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        draftId: string;
        patch: ProjectOpenDraftPatch;
        materializationIntent?: SessionDraftMaterializationIntent;
    }>): void {
        const address = SessionDraftAddressV2Schema.parse({ kind: 'projectOpen', draftId: params.draftId });
        const state = this.getScopeStateWithAllReplicas(params.scope);
        const existing = this.readReplica(params.scope, address);
        if (state.unreadableRetainedContent || (existing && (!existing.localRawDocument
            || !ProjectOpenDraftDocumentV2Schema.safeParse(existing.localRawDocument).success))) {
            throw new Error('project_open_draft_unavailable');
        }
        const writes = Object.entries(params.patch).filter((entry) => entry[1] !== undefined).map(([field, value]) => ({
            path: { kind: 'projectOpen' as const, field: field as Extract<DraftFieldPathV1, { kind: 'projectOpen' }>['field'] },
            value: StrictJsonValueSchema.parse(value),
        }));
        this.applyWrites(params.scope, address, writes, params.materializationIntent ?? 'userEdit');
    }

    /**
     * Effect admission waits for local recovery custody, not a network acknowledgement.
     * With `address`, only that draft has to be saved: another draft's conflict with another tab doesn't refuse.
     */
    async flushSessionDraftLocally(params: Readonly<{ scope: SessionDraftRepositoryScope; address?: SessionDraftAddressV2 }>): Promise<void> {
        if (this.storage.prepare) await this.storage.prepare();
        if (this.storage.flush) await this.flushStorage(params.scope, params.address);
    }

    /**
     * Save before and after a Send. What this tab shows goes out even when another tab stored a newer draft:
     * that copy stays, and the failed save shows in the draft's status. Any other storage failure still refuses.
     */
    async saveSessionDraftsForSend(params: Readonly<{ scope: SessionDraftRepositoryScope }>): Promise<void> {
        try {
            await this.flushSessionDraftLocally(params);
        } catch (error) {
            if (!(error instanceof SessionDraftChangedInAnotherTabError)) throw error;
        }
    }

    /** Reacquire one presenter's persisted replica; sibling composers keep their live objects. */
    async reloadSessionDraftFromLocalPersistence(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
    }>): Promise<void> {
        await this.flushSessionDraftLocally(params);
        const key = canonicalSessionDraftAddressV2(params.address);
        const recordKey = sessionDraftRowKey(this.storageKey(params.scope), key);
        await this.storage.refresh?.(recordKey);
        const state = this.getScopeStateWithAllReplicas(params.scope);
        const raw = this.storage.getString(recordKey);
        const restored = raw === undefined ? undefined : this.readStoredReplica(key, raw);
        if (restored === 'unreadable' || state.unreadableRetainedContent || this.isScopeEnvelopeUnreadable(this.storageKey(params.scope))) {
            throw new Error('Stored draft is unavailable. Your saved drafts have not been discarded.');
        }
        if (restored === undefined) {
            if (!isUnauthoredNewSessionContext(state.replicas.get(key))) state.replicas.delete(key);
            state.persisted.delete(key);
        } else if (restored !== 'retained') {
            state.replicas.set(key, restored);
            state.persisted.set(key, restored);
        }
        if (isNewSessionListAddress(params.address)) this.newListProjectionCache.delete(this.scopeKey(params.scope));
        this.notify(params.scope, params.address);
    }

    /** Only a `clean` save admits an Open effect; every other status keeps the choices and says why it can't. */
    flushProjectOpenDraftForAdmission(params: Readonly<{ scope: SessionDraftRepositoryScope; draftId: string }>): Promise<SessionDraftFlushResult> {
        return this.flushSessionDraft({ scope: params.scope, address: { kind: 'projectOpen', draftId: params.draftId } });
    }

    captureSessionDraftCurrentness(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        fieldIds?: readonly string[];
    }>): SessionDraftCurrentness {
        const document = this.readReplica(params.scope, params.address)?.localRawDocument;
        const included = params.fieldIds ? new Set(params.fieldIds) : null;
        const mutationIds: Record<string, string> = {};
        if (document) {
            for (const path of listFieldPaths(document)) {
                const key = pathKey(path);
                if (included && !included.has(key)) continue;
                const field = getField(document, path);
                if (field) mutationIds[key] = field.mutationId;
            }
        }
        return { address: params.address, mutationIds };
    }

    readSessionMessagingDraftMutationAttempt(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        sessionId: string;
    }>): SessionMessagingDraftMutationAttempt | null {
        return this.readReplica(params.scope, { kind: 'session', sessionId: params.sessionId })
            ?.localSupplement.sessionMessagingMutationAttempt ?? null;
    }

    getOrCreateSessionMessagingDraftMutationAttempt(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        sessionId: string;
        currentness: SessionDraftCurrentness;
        intent: SessionDraftSessionMessagingValueV1;
    }>): SessionMessagingDraftMutationAttempt | null {
        const address = { kind: 'session', sessionId: params.sessionId } as const;
        const replica = this.readReplica(params.scope, address);
        if (!replica?.localRawDocument || !addressesEqual(params.currentness.address, address)) return null;
        const intent = SessionDraftSessionMessagingValueV1Schema.parse(params.intent);
        const retained = replica.localSupplement.sessionMessagingMutationAttempt;
        if (retained && areSessionDraftCurrentnessCapturesEqual(retained.currentness, params.currentness)
            && areJsonValuesEqual(StrictJsonValueSchema.parse(retained.intent), StrictJsonValueSchema.parse(intent))) return retained;
        const attempt = { localId: this.randomUUID(), currentness: structuredClone(params.currentness), intent };
        this.writeReplica(params.scope, {
            ...replica, localSupplement: { ...replica.localSupplement, sessionMessagingMutationAttempt: attempt },
        });
        return attempt;
    }

    retainSessionMessagingDraftCustody(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        sessionId: string;
        localId: string;
        custody: SessionMessagingDraftCustody;
    }>): boolean {
        const attempt = this.readSessionMessagingDraftMutationAttempt(params);
        if (!attempt || attempt.localId !== params.localId) return false;
        // A late result may not acquire a newer draft's retry identity.
        if (!areSessionDraftCurrentnessCapturesEqual(attempt.currentness,
            this.captureSessionDraftCurrentness({ scope: params.scope, address: attempt.currentness.address,
                fieldIds: Object.keys(attempt.currentness.mutationIds) }))) return false;
        if (attempt.custody && !areJsonValuesEqual(StrictJsonValueSchema.parse(attempt.custody.targets),
            StrictJsonValueSchema.parse(params.custody.targets))) throw new Error('Session message targets are already frozen');
        this.writeSessionDraftLocalSupplement({ scope: params.scope, address: attempt.currentness.address,
            patch: { sessionMessagingMutationAttempt: { ...attempt, custody: params.custody } } });
        return true;
    }

    clearSessionMessagingDraftMutationAttempt(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        sessionId: string;
        localId: string;
    }>): boolean {
        const replica = this.readReplica(params.scope, { kind: 'session', sessionId: params.sessionId });
        if (!replica || replica.localSupplement.sessionMessagingMutationAttempt?.localId !== params.localId) return false;
        const localSupplement = { ...replica.localSupplement };
        delete localSupplement.sessionMessagingMutationAttempt;
        this.writeReplica(params.scope, { ...replica, localSupplement });
        return true;
    }

    captureSessionDraftLaunchCurrentness(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        userAttemptId: string;
        /** Submission-time revisions, captured before asynchronous preparation. */
        currentness?: SessionDraftCurrentness;
        /** Kept only by the first capture of this attempt, like its revisions. */
        configurationUpdatedAtMs?: number;
    }>): SessionDraftCurrentness | null {
        const userAttemptId = params.userAttemptId.trim();
        const replica = this.readReplica(params.scope, params.address);
        if (!userAttemptId || !replica?.localRawDocument) return null;
        if (params.currentness && !addressesEqual(params.currentness.address, params.address)) return null;
        const existing = this.readSessionDraftLaunchCurrentness({ ...params, userAttemptId });
        if (existing) return existing;
        const currentness = structuredClone(params.currentness ?? this.captureSessionDraftCurrentness(params));
        this.writeReplica(params.scope, {
            ...replica,
            localSupplement: {
                ...replica.localSupplement,
                launchUserAttemptId: userAttemptId,
                launchCurrentnessCapture: {
                    userAttemptId,
                    currentness,
                    ...(params.configurationUpdatedAtMs !== undefined
                        ? { configurationUpdatedAtMs: params.configurationUpdatedAtMs }
                        : {}),
                },
            },
        });
        return currentness;
    }

    readSessionDraftLaunchCapture(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        userAttemptId: string;
    }>): SessionDraftLaunchCurrentnessCapture | null {
        const supplement = this.readReplica(params.scope, params.address)?.localSupplement;
        const capture = supplement?.launchCurrentnessCapture;
        return capture
            && supplement?.launchUserAttemptId === params.userAttemptId.trim()
            && capture.userAttemptId === params.userAttemptId.trim()
            && addressesEqual(capture.currentness.address, params.address)
            ? capture
            : null;
    }

    readSessionDraftLaunchCurrentness(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        userAttemptId: string;
    }>): SessionDraftCurrentness | null {
        return this.readSessionDraftLaunchCapture(params)?.currentness ?? null;
    }

    clearSessionDraftLaunchCurrentness(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        userAttemptId: string;
    }>): boolean {
        const replica = this.readReplica(params.scope, params.address);
        const capture = replica?.localSupplement.launchCurrentnessCapture;
        const userAttemptId = params.userAttemptId.trim();
        if (!replica || !capture || capture.userAttemptId !== userAttemptId || !addressesEqual(capture.currentness.address, params.address)) {
            return false;
        }
        const localSupplement = { ...replica.localSupplement };
        delete localSupplement.launchCurrentnessCapture;
        if (localSupplement.launchUserAttemptId === userAttemptId) delete localSupplement.launchUserAttemptId;
        this.writeReplica(params.scope, { ...replica, localSupplement });
        return true;
    }

    /** Send: the captured message leaves the draft's composer and stays on this device beside it. */
    holdSubmittedComposerDraft(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        currentness: SessionDraftCurrentness;
        localId: string;
    }>): boolean {
        const replica = this.readReplica(params.scope, params.address);
        const document = replica?.localRawDocument ?? null;
        const text = getField(document, { kind: 'composer', field: 'text' });
        if (!replica || !document || !text || text.mutationId !== params.currentness.mutationIds['composer.text']) return false;
        const mentions = getField(document, { kind: 'composer', field: 'mentions' });
        const attachments = getField(document, { kind: 'composer', field: 'attachments' });
        const attachmentsCurrent = attachments && attachments.mutationId === params.currentness.mutationIds['composer.attachments'];
        const submitted: SubmittedComposerDraft = { localId: params.localId, text,
            ...(mentions ? { mentions } : {}), ...(attachmentsCurrent ? { attachments } : {}) };
        this.submittedByThisPage.add(text.mutationId);
        this.withAtomicScopeMutation(params.scope, () => {
            this.clearCapturedDraftFields({ ...params, fieldIds: ['composer.text', 'composer.mentions', 'composer.attachments'],
                clearComposerReferencesWithCurrentText: true }, { ...replica, localSupplement: { ...replica.localSupplement,
                submittedComposers: [...replica.localSupplement.submittedComposers ?? [], submitted] } });
        });
        return true;
    }

    /** Messages an earlier page sent and never settled; each is handed out once. */
    takeAbandonedSubmittedComposerDrafts(params: Readonly<{ scope: SessionDraftRepositoryScope; address: SessionDraftAddressV2 }>) {
        const abandoned = (this.readReplica(params.scope, params.address)?.localSupplement.submittedComposers ?? [])
            .filter((submitted) => !this.submittedByThisPage.has(submitted.text.mutationId));
        return abandoned.map(({ localId, ...fields }) => {
            this.submittedByThisPage.add(fields.text.mutationId);
            const currentness: SessionDraftCurrentness = { address: params.address, mutationIds: Object.fromEntries(
                Object.entries(fields).flatMap(([field, value]) => value ? [[`composer.${field}`, value.mutationId]] : [])) };
            return { localId, text: typeof fields.text.value === 'string' ? fields.text.value : '', currentness };
        });
    }

    /** The sent message a capture names, while it is held. */
    readSubmittedComposerDraft(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        currentness: SessionDraftCurrentness;
    }>): SubmittedComposerDraft | null {
        return this.readReplica(params.scope, params.address)?.localSupplement.submittedComposers
            ?.find((submitted) => submitted.text.mutationId === params.currentness.mutationIds['composer.text']) ?? null;
    }

    /** Refused or failed: the message returns to the composer, before anything written since. */
    restoreSubmittedComposerDraft(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        currentness: SessionDraftCurrentness;
    }>): boolean {
        const submitted = this.readSubmittedComposerDraft(params);
        const replica = this.readReplica(params.scope, params.address);
        if (!submitted || !replica) return false;
        this.writeReplica(params.scope, this.withRestoredSubmittedComposer(replica, submitted));
        return true;
    }

    private withRestoredSubmittedComposer(replica: PersistedReplica, submitted: SubmittedComposerDraft): PersistedReplica {
        const { submittedComposers, ...localSupplement } = replica.localSupplement;
        const kept = (submittedComposers ?? []).filter((candidate) => candidate !== submitted);
        let document = replica.localRawDocument ?? createEmptyDocument(replica.address, this.randomUUID);
        let pending = [...replica.pendingFieldMutations];
        const current = {
            text: getField(document, { kind: 'composer', field: 'text' }),
            mentions: getField(document, { kind: 'composer', field: 'mentions' }),
            attachments: getField(document, { kind: 'composer', field: 'attachments' }),
        };
        const read = (fields: Readonly<Partial<Record<keyof typeof current, Readonly<{ value: StrictJsonValue }> | null>>>) => {
            const text = typeof fields.text?.value === 'string' ? fields.text.value : '';
            return { text, mentions: parseComposerStructuredInputMentionsForText(fields.mentions?.value, text).mentions,
                attachments: Array.isArray(fields.attachments?.value) ? fields.attachments.value : [] };
        };
        const joined = joinSubmittedComposerDocument(read(submitted), read(current));
        for (const field of ['text', 'mentions', 'attachments'] as const) {
            const path = { kind: 'composer', field } as const;
            const value = StrictJsonValueSchema.parse(joined[field]);
            // An unchanged value keeps its identity, so the same Send can still be recognized.
            const next = [submitted[field], current[field]].find((candidate) => candidate && areJsonValuesEqual(candidate.value, value))
                ?? { mutationId: this.randomUUID(), value };
            if (next.mutationId === current[field]?.mutationId) continue;
            document = setField(document, path, next);
            pending = pending.filter((mutation) => pathKey(mutation.path) !== pathKey(path));
            pending.push({ path, mutationId: next.mutationId, intent: 'edit',
                baseMutationId: getField(replica.baseRawDocument, path)?.mutationId ?? null, field: next });
        }
        return { ...replica, localRawDocument: document, documentRevision: (replica.documentRevision ?? 0) + 1,
            pendingFieldMutations: pending, localSupplement: kept.length > 0 ? { ...localSupplement, submittedComposers: kept } : localSupplement,
            updatedAt: this.now(), materialized: true, deleteWhenEmpty: false };
    }

    clearSessionDraftCurrentnessLocal(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        currentness: SessionDraftCurrentness;
        /** Absent clears every field the capture still owns; present narrows it. */
        fieldIds?: readonly string[];
        /**
         * Composer references are ranges into composer text. When captured text
         * is still current, clear the latest reference field with it so a
         * reference-only edit cannot survive against empty text.
         */
        clearComposerReferencesWithCurrentText?: boolean;
    }>): boolean {
        if (!addressesEqual(params.address, params.currentness.address)) return false;
        const replica = this.readReplica(params.scope, params.address);
        if (!replica) return false;
        // The handover also ends the custody of the message that left the box at Send.
        const submitted = !params.fieldIds || params.fieldIds.includes('composer.text') ? this.readSubmittedComposerDraft(params) : null;
        if (!submitted) return this.clearCapturedDraftFields(params, replica);
        const { submittedComposers, ...localSupplement } = replica.localSupplement;
        const kept = (submittedComposers ?? []).filter((candidate) => candidate !== submitted);
        return this.clearCapturedDraftFields(params, { ...replica,
            localSupplement: kept.length > 0 ? { ...localSupplement, submittedComposers: kept } : localSupplement }, true);
    }

    private clearCapturedDraftFields(
        params: Parameters<SessionDraftRepository['clearSessionDraftCurrentnessLocal']>[0],
        replica: PersistedReplica,
        supplementChanged = false,
    ): boolean {
        if (!replica.localRawDocument) return false;
        const included = params.fieldIds ? new Set<string>(params.fieldIds) : null;
        let document = replica.localRawDocument;
        let pending = [...replica.pendingFieldMutations];
        let changed = supplementChanged;
        const capturedTextMutationId = params.currentness.mutationIds['composer.text'];
        const currentTextMutationId = getField(document, { kind: 'composer', field: 'text' })?.mutationId;
        const acceptedComposerTextIsCurrent = params.clearComposerReferencesWithCurrentText === true
            && capturedTextMutationId !== undefined
            && currentTextMutationId === capturedTextMutationId;
        for (const path of listFieldPaths(document)) {
            const key = pathKey(path);
            if (included && !included.has(key)) continue;
            const current = getField(document, path);
            const capturedMutationId = acceptedComposerTextIsCurrent && key === 'composer.mentions'
                ? current?.mutationId
                : params.currentness.mutationIds[key];
            if (!capturedMutationId || current?.mutationId !== capturedMutationId) continue;
            const emptyValue: StrictJsonValue | undefined = path.kind === 'composer'
                ? path.field === 'text' ? '' : []
                : path.kind === 'routing' ? null : undefined;
            const nextField = emptyValue === undefined ? null : { mutationId: this.randomUUID(), value: emptyValue };
            document = setField(document, path, nextField);
            pending = pending.filter((mutation) => pathKey(mutation.path) !== key);
            pending.push({
                path,
                mutationId: nextField?.mutationId ?? this.randomUUID(),
                intent: 'clearCaptured',
                baseMutationId: getField(replica.baseRawDocument, path)?.mutationId ?? null,
                field: nextField,
            });
            changed = true;
        }
        if (!changed) return false;
        const meaningfulContent = hasMeaningfulContent(document, params.address, { localSupplement: replica.localSupplement });
        this.writeReplica(params.scope, {
            ...replica,
            localRawDocument: document,
            documentRevision: (replica.documentRevision ?? 0) + 1,
            pendingFieldMutations: pending,
            updatedAt: this.now(),
            status: this.isSyncEnabledForScope(params.scope) ? 'pending' : 'clean',
            conflict: null,
            materialized: meaningfulContent && !isUnauthoredNewSessionContext(replica),
            deleteWhenEmpty: !meaningfulContent,
        });
        return true;
    }

    async clearSessionDraftCurrentness(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        currentness: SessionDraftCurrentness;
        /** Absent clears every field the capture still owns; present narrows it. */
        fieldIds?: readonly string[];
        /** Clear the latest range-bound references when captured text remains current. */
        clearComposerReferencesWithCurrentText?: boolean;
    }>): Promise<boolean> {
        // Capturing currentness already requires readable storage. Keep the local
        // clear synchronous for handoff callers; flush below awaits durability.
        const changed = this.clearSessionDraftCurrentnessLocal(params);
        if (!changed) return false;
        await this.flushSessionDraft({ scope: params.scope, address: params.address });
        return true;
    }

    async deleteSessionDraft(params: Readonly<{ scope: SessionDraftRepositoryScope; address: SessionDraftAddressV2 }>): Promise<boolean> {
        if (this.storage.prepare) await this.storage.prepare();
        const replica = this.readReplica(params.scope, params.address);
        if (!replica) return false;
        const runtime = this.syncRuntime(params.scope);
        if (!runtime) {
            if (this.runtime.syncEnabled) return false;
            this.deleteReplica(params.scope, params.address, { authoritativeRemoval: true });
            await this.awaitDraftRemovalCleanup(params.scope, params.address);
            if (this.storage.flush) await this.flushStorage(params.scope, params.address);
            return true;
        }
        return this.deleteSessionDraftWithScopedRuntime({
            ...params,
            runtime,
            isCurrent: () => this.isCurrentRuntime(runtime),
        });
    }

    /** Tombstones one exact scoped draft without changing the configured singleton runtime. */
    async deleteSessionDraftWithScopedRuntime(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        runtime: SessionDraftRepositoryScopedRuntime;
        isCurrent: () => boolean;
    }>): Promise<boolean> {
        if (this.storage.prepare) await this.storage.prepare();
        // The outbox may already have committed a newer remote revision while
        // its acknowledgement is still in flight. Delete follows that same
        // owner's save before capturing the revision for its tombstone.
        await this.flushInFlight.get(this.replicaListenerKey(params.scope, params.address));
        const replica = this.readReplica(params.scope, params.address);
        if (!replica || !params.isCurrent()) return false;
        let result: SessionDraftMutateResponseV2;
        try {
            result = await params.runtime.transport.mutate({
                address: params.address,
                expectedRevision: replica.baseRevision,
                content: null,
            });
        } catch (error) {
            if (!params.isCurrent()) return false;
            this.writeLatestReplicaStatus(params.scope, params.address, { status: 'offline' });
            throw error;
        }
        if (!params.isCurrent()) return false;
        if (result.status === 'updated') {
            this.updateObservedTombstoneRevision(params.scope, result.record);
            this.deleteReplica(params.scope, params.address, { authoritativeRemoval: true });
        } else {
            await this.materializeExactWithScopedRuntime({
                scope: params.scope,
                address: params.address,
                runtime: params.runtime,
                isCurrent: params.isCurrent,
                flushRebasedLocalMutations: () => this.flushSessionDraftWithScopedRuntime(params).then(() => undefined),
            });
        }
        await this.awaitDraftRemovalCleanup(params.scope, params.address);
        if (!params.isCurrent()) return false;
        if (this.storage.flush) await this.flushStorage(params.scope, params.address);
        return result.status === 'updated';
    }

    /**
     * Transfers one New Session draft between Account scopes before a scoped
     * launch. The destination is committed first; the source is tombstoned only
     * by its exact revision. A retry may update only the destination replica
     * this repository previously adopted, so another Account's same-id draft
     * can never be overwritten by inference.
     */
    async moveNewSessionDraftToScope(params: Readonly<{
        sourceScope: SessionDraftRepositoryScope;
        targetScope: SessionDraftRepositoryScope;
        draftId: string;
        target: SessionDraftRepositoryScopedRuntime;
    }>): Promise<NewSessionDraftScopeMoveResult> {
        const address = SessionDraftAddressV2Schema.parse({ kind: 'newSession', draftId: params.draftId });
        if (this.scopeKey(params.sourceScope) === this.scopeKey(params.targetScope)) {
            return { status: 'already_moved' };
        }
        if (this.storage.prepare) await this.storage.prepare();
        const sourceRuntime = this.syncRuntime(params.sourceScope);
        if (!sourceRuntime) return { status: 'source_unavailable' };

        const sourceFlush = await this.flushSessionDraft({ scope: params.sourceScope, address });
        if (sourceFlush.status !== 'clean') return { status: 'source_unavailable' };
        if (!this.isCurrentRuntime(sourceRuntime)) return { status: 'source_unavailable' };

        const source = this.readReplica(params.sourceScope, address);
        const adoptedTarget = this.readReplica(params.targetScope, address);
        if (!source?.localRawDocument) {
            return adoptedTarget?.localRawDocument ? { status: 'already_moved' } : { status: 'source_unavailable' };
        }
        if (source.pendingFieldMutations.length > 0 || source.conflict) return { status: 'source_unavailable' };

        const targetRead = await params.target.transport.read(address);
        const targetRecord = targetRead.status === 'absent' ? null : targetRead.record;
        const targetDocument = targetRead.status === 'present'
            ? await this.openRequiredDocument(params.target, targetRead.record, params.targetScope)
            : null;
        const targetIsOwnedRetry = Boolean(
            adoptedTarget
            && adoptedTarget.pendingFieldMutations.length === 0
            && !adoptedTarget.conflict
            && areJsonValuesEqual(adoptedTarget.baseRawDocument, targetDocument),
        );
        const targetAlreadyMatches = targetDocument !== null
            && areJsonValuesEqual(targetDocument, source.localRawDocument);
        if (targetDocument !== null && !targetAlreadyMatches && !targetIsOwnedRetry) {
            return { status: 'target_conflict' };
        }

        let committedTargetRecord = targetRecord;
        if (!targetAlreadyMatches) {
            const sealed = await params.target.cipher.seal(address, source.localRawDocument);
            const targetWrite = await params.target.transport.mutate({
                address,
                expectedRevision: targetRecord?.revision ?? 'absent',
                content: sealed,
            });
            if (targetWrite.status !== 'updated') return { status: 'target_conflict' };
            committedTargetRecord = targetWrite.record;
        }
        if (!committedTargetRecord || committedTargetRecord.content === null) return { status: 'target_conflict' };

        this.writeReplica(params.targetScope, {
            ...source,
            address,
            baseRevision: committedTargetRecord.revision,
            baseRawDocument: cloneDocument(source.localRawDocument),
            localRawDocument: cloneDocument(source.localRawDocument),
            pendingFieldMutations: [],
            status: 'clean',
            conflict: null,
            createdAt: committedTargetRecord.createdAt,
            updatedAt: committedTargetRecord.updatedAt,
            deleteWhenEmpty: false,
        });
        if (this.storage.flush) await this.flushStorage(params.targetScope, address);

        if (this.readReplica(params.sourceScope, address) !== source) {
            return { status: 'source_changed' };
        }
        const sourceDelete = await sourceRuntime.transport.mutate({
            address,
            expectedRevision: source.baseRevision,
            content: null,
        });
        if (!this.isCurrentRuntime(sourceRuntime)) return { status: 'source_unavailable' };
        if (sourceDelete.status !== 'updated') {
            await this.rebaseConflict(
                sourceRuntime,
                () => this.isCurrentRuntime(sourceRuntime),
                params.sourceScope,
                address,
                source,
                sourceDelete.current,
            );
            if (this.storage.flush) await this.flushStorage(params.sourceScope, address);
            return { status: 'source_changed' };
        }
        if (this.readReplica(params.sourceScope, address) !== source) {
            const latest = this.readReplica(params.sourceScope, address);
            if (latest) {
                this.writeReplica(params.sourceScope, {
                    ...latest,
                    baseRevision: sourceDelete.record.revision,
                    baseRawDocument: null,
                    pendingFieldMutations: latest.pendingFieldMutations.map((mutation) => ({
                        ...mutation,
                        baseMutationId: null,
                    })),
                    status: 'pending',
                    conflict: null,
                });
            }
            if (this.storage.flush) await this.flushStorage(params.sourceScope, address);
            return { status: 'source_changed' };
        }
        // The draft still exists under the target Account. Do not publish an
        // authoritative removal that would discard its local attachment custody.
        this.deleteReplica(params.sourceScope, address);
        if (this.storage.flush) await this.flushStorage(params.sourceScope, address);
        return { status: 'moved' };
    }

    /** Purges presentation after access loss; source-field clears use normal draft sync custody. */
    async purgeSessionDraftPresentation(params: Readonly<{ scope: SessionDraftRepositoryScope; address: SessionDraftAddressV2; fieldIds?: readonly ('passage' | 'submission' | 'replyTarget')[] }>): Promise<void> {
        if (params.fieldIds) {
            // Retain the existing captured-field guards and outbox: dropping local
            // fields alone would let the unchanged remote quote reappear on wake.
            const currentness = this.captureSessionDraftCurrentness(params);
            await this.clearSessionDraftCurrentness({ ...params, currentness });
        } else this.deleteReplica(params.scope, params.address);
        if (this.storage.flush) await this.flushStorage(params.scope, params.address);
    }

    flushSessionDraft(params: Readonly<{ scope: SessionDraftRepositoryScope; address: SessionDraftAddressV2;
        scoped?: Readonly<{ runtime: SessionDraftRepositoryScopedRuntime; isCurrent: () => boolean }>;
    }>): Promise<SessionDraftFlushResult> {
        if (params.scoped) return this.flushSessionDraftWithScopedRuntime({ scope: params.scope,
            address: params.address, ...params.scoped });
        const key = this.replicaListenerKey(params.scope, params.address);
        const existing = this.flushInFlight.get(key);
        if (existing) { this.flushRequestedDuringFlight.add(key); return existing; }
        const promise = this.flushUntilRequestsSaved(params);
        this.flushInFlight.set(key, promise);
        return promise;
    }

    /** Retry only the current runtime's recoverable outbox, sharing normal flush custody. */
    async retryPendingSessionDrafts(scope: SessionDraftRepositoryScope): Promise<void> {
        const runtime = this.syncRuntime(scope);
        if (!runtime) return;
        if (this.storage.prepare) await this.storage.prepare();
        const isCurrent = () => this.isCurrentRuntime(runtime);
        if (!isCurrent()) return;
        const addresses = [...this.getScopeStateWithAllReplicas(scope).replicas.values()].map(replica => replica.address);
        let firstFailure: { error: unknown } | undefined;
        for (const address of addresses) {
            await this.flushInFlight.get(this.replicaListenerKey(scope, address));
            while (isCurrent()) {
                const replica = this.readReplica(scope, address);
                if (!replica || replica.conflict || (replica.status !== 'pending' && replica.status !== 'offline')) break;
                // A sent message without an answer: its handover or return saves the draft, a retry has nothing to send.
                if (replica.localSupplement.submittedComposers) break;
                let failure: { error: unknown } | undefined;
                const result = await this.flushSessionDraftWithScopedRuntime({
                    scope, address, runtime, isCurrent,
                    onTransportError: error => { failure = { error }; },
                });
                if (failure) {
                    firstFailure ??= failure;
                    break;
                }
                if (result.status !== 'pending') break;
            }
        }
        if (firstFailure && isCurrent()) throw firstFailure.error;
    }

    private flushSessionDraftWithScopedRuntime(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        runtime: SessionDraftRepositoryScopedRuntime;
        isCurrent: () => boolean;
        onTransportError?: (error: unknown) => void;
    }>): Promise<SessionDraftFlushResult> {
        const key = this.replicaListenerKey(params.scope, params.address);
        const existing = this.flushInFlight.get(key);
        if (existing) { this.flushRequestedDuringFlight.add(key); return existing; }
        const promise = this.flushUntilRequestsSaved(params, { runtime: params.runtime, isCurrent: params.isCurrent, onTransportError: params.onTransportError });
        this.flushInFlight.set(key, promise);
        return promise;
    }

    /** One flush in flight. A flush asked for after its last save, while it stored locally, saves again. */
    private async flushUntilRequestsSaved(...args: Parameters<SessionDraftRepository['flushLoop']>): Promise<SessionDraftFlushResult> {
        const [{ scope, address }, scoped] = args;
        const key = this.replicaListenerKey(scope, address);
        try {
            for (;;) {
                const result = await this.flushLoop(...args);
                await this.awaitDraftRemovalCleanup(scope, address);
                if (this.storage.flush) await (result.status === 'local-only' && !scoped
                    ? this.flushStorage(scope, address) : this.flushStorageForHomeSave(scope, address));
                if (!this.flushRequestedDuringFlight.delete(key) || this.readReplica(scope, address)?.status !== 'pending') return result;
            }
        } finally {
            this.flushInFlight.delete(key);
            this.flushRequestedDuringFlight.delete(key);
        }
    }

    private async flushLoop(
        params: Readonly<{ scope: SessionDraftRepositoryScope; address: SessionDraftAddressV2 }>,
        scoped?: Readonly<{ runtime: SessionDraftRepositoryScopedRuntime; isCurrent: () => boolean; onTransportError?: (error: unknown) => void }>,
    ): Promise<SessionDraftFlushResult> {
        if (this.storage.prepare) await this.storage.prepare();
        const runtime = scoped?.runtime ?? this.syncRuntime(params.scope);
        if (!runtime) {
            if (this.runtime.syncEnabled) return { status: 'pending' };
            const replica = this.readReplica(params.scope, params.address);
            if (replica?.deleteWhenEmpty) this.deleteReplica(params.scope, params.address);
            else if (replica) this.writeReplica(params.scope, { ...replica, status: 'clean' });
            return { status: 'local-only' };
        }
        const isCurrent = scoped?.isCurrent ?? (() => this.isCurrentRuntime(runtime as SyncRepositoryRuntime));
        for (let attempt = 0; attempt < 2; attempt += 1) {
            const replica = this.readReplica(params.scope, params.address);
            if (!replica?.localRawDocument && !replica?.deleteWhenEmpty) return { status: 'clean' };
            if (replica.conflict) return { status: 'conflict' };
            // The Home keeps the saved draft as it was until the sent message is handed over or comes back.
            if (replica.localSupplement.submittedComposers) return { status: 'pending' };
            // Unauthored New Session context never reaches the Account; its first authored edit sends it all.
            if (isUnauthoredNewSessionContext(replica)) return { status: 'local-only' };
            if (replica.status === 'clean' && replica.pendingFieldMutations.length === 0 && !replica.deleteWhenEmpty) {
                return { status: 'clean' };
            }
            const submittedDocument = replica.localRawDocument ? cloneDocument(replica.localRawDocument) : null;
            const submittedMutations = [...replica.pendingFieldMutations];
            const shouldTombstone = replica.deleteWhenEmpty
                || (submittedDocument !== null
                    && !hasMeaningfulContent(submittedDocument, params.address)
                    && params.address.kind !== 'newSession');
            // Stored before sending: a reload or a lost answer must still recognize this save as ours.
            // Nothing shown changes, so no subscriber is told.
            this.getScopeState(params.scope).replicas.set(canonicalSessionDraftAddressV2(params.address), {
                ...replica,
                unansweredFieldIds: [...new Set([...replica.unansweredFieldIds ?? [], ...(shouldTombstone ? [null]
                    : listFieldPaths(submittedDocument!).map((path) => getField(submittedDocument, path)?.mutationId ?? null))])],
            });
            this.persist(params.scope);
            // Preserve the pending recovery document before sending or clearing it.
            if (this.storage.flush) await this.flushStorageForHomeSave(params.scope, params.address);
            let content: SessionDraftStoredContentEnvelopeV2 | null;
            try {
                content = shouldTombstone ? null : await runtime.cipher.seal(params.address, submittedDocument!);
            } catch (error) {
                if (!isCurrent()) return { status: 'pending' };
                if (isSessionDraftContextUnavailableError(error)) {
                    log.log('[session-drafts] Pending write deferred: Session encryption context unavailable');
                    this.writeLatestReplicaStatus(params.scope, params.address, { status: 'offline' });
                    return { status: 'offline' };
                }
                if (error instanceof AccountStorageCurrentnessUnavailableError) {
                    if (error.reason === 'unsupported') {
                        this.writeLatestReplicaStatus(params.scope, params.address, { status: 'unsupported' });
                        return { status: 'error', code: 'session_draft_epoch_unavailable' };
                    }
                    if (error.reason === 'unreachable' && shouldRetryError(error.cause)) {
                        this.writeLatestReplicaStatus(params.scope, params.address, { status: 'offline' });
                        scoped?.onTransportError?.(error.cause);
                        runtime.onFlushRetryRequested?.(error.cause);
                        return { status: 'offline', failureCause: projectActionFailureCauseV1(error.cause, 'session_draft.seal') };
                    }
                }
                this.writeLatestReplicaStatus(params.scope, params.address, { status: 'error', errorReason: 'crypto' });
                return { status: 'error', failureCause: projectActionFailureCauseV1(error, 'session_draft.seal') };
            }
            if (!isCurrent()) return { status: 'pending' };
            let response: SessionDraftMutateResponseV2;
            try {
                response = await runtime.transport.mutate({
                    address: params.address,
                    expectedRevision: replica.baseRevision,
                    content,
                });
            } catch (error) {
                if (!isCurrent()) return { status: 'pending' };
                if (isSessionDraftEpochUnavailableError(error)) {
                    this.writeLatestReplicaStatus(params.scope, params.address, { status: 'unsupported' });
                    return { status: 'error', code: 'session_draft_epoch_unavailable' };
                }
                if (!shouldRetryError(error)) {
                    this.writeLatestReplicaStatus(params.scope, params.address, { status: 'error', errorReason: 'transport' });
                    return { status: 'error', failureCause: projectActionFailureCauseV1(error, 'session_draft.save') };
                }
                this.writeLatestReplicaStatus(params.scope, params.address, { status: 'offline' });
                scoped?.onTransportError?.(error);
                runtime.onFlushRetryRequested?.(error);
                return { status: 'offline', failureCause: projectActionFailureCauseV1(error, 'session_draft.save') };
            }
            if (!isCurrent()) return { status: 'pending' };
            if (response.status === 'updated') {
                this.updateObservedTombstoneRevision(params.scope, response.record);
                if (response.record.content === null) {
                    const latest = this.readReplica(params.scope, params.address) ?? replica;
                    const acknowledged = new Map(submittedMutations.map((mutation) => [pathKey(mutation.path), mutation.mutationId]));
                    const remaining = latest.pendingFieldMutations
                        .filter((mutation) => acknowledged.get(pathKey(mutation.path)) !== mutation.mutationId)
                        .map((mutation) => ({ ...mutation, baseMutationId: null }));
                    if (!latest.localRawDocument || !hasMeaningfulContent(latest.localRawDocument, params.address,
                        { localSupplement: latest.localSupplement })) {
                        this.deleteReplica(params.scope, params.address, { authoritativeRemoval: true });
                        return { status: 'clean' };
                    }
                    this.writeReplica(params.scope, {
                        ...latest,
                        baseRevision: response.record.revision,
                        baseRawDocument: null,
                        pendingFieldMutations: remaining,
                        unansweredFieldIds: undefined,
                        status: remaining.length > 0 ? 'pending' : 'clean',
                        conflict: null,
                        createdAt: response.record.createdAt,
                        materialized: true,
                        deleteWhenEmpty: false,
                    });
                    if (remaining.length === 0) return { status: 'clean' };
                    if (!this.flushRequestedDuringFlight.delete(this.replicaListenerKey(params.scope, params.address))) return { status: 'pending' };
                    continue;
                }
                const latest = this.readReplica(params.scope, params.address) ?? replica;
                const acknowledged = new Map(submittedMutations.map((mutation) => [pathKey(mutation.path), mutation.mutationId]));
                const remaining = latest.pendingFieldMutations
                    .filter((mutation) => acknowledged.get(pathKey(mutation.path)) !== mutation.mutationId)
                    // The save carried every field, so an edit made meanwhile now starts from that document.
                    .map((mutation) => ({
                        ...mutation,
                        baseMutationId: getField(submittedDocument, mutation.path)?.mutationId ?? null,
                    }));
                this.writeReplica(params.scope, {
                    ...latest,
                    baseRevision: response.record.revision,
                    baseRawDocument: submittedDocument,
                    pendingFieldMutations: remaining,
                    unansweredFieldIds: undefined,
                    status: remaining.length > 0 ? 'pending' : 'clean',
                    conflict: null,
                    createdAt: response.record.createdAt,
                    updatedAt: remaining.length > 0 ? latest.updatedAt : response.record.updatedAt,
                });
                if (remaining.length === 0) return { status: 'clean' };
                // Edits written during this write wait for their writer's next flush, unless one was asked for.
                if (!this.flushRequestedDuringFlight.delete(this.replicaListenerKey(params.scope, params.address))) return { status: 'pending' };
                continue;
            }
            const rebased = await this.rebaseConflict(runtime, isCurrent, params.scope, params.address, replica, response.current);
            if (rebased === 'stale') return { status: 'pending' };
            if (rebased === 'conflict') return { status: 'conflict' };
            if (rebased === 'error') return { status: 'error' };
            const latest = this.readReplica(params.scope, params.address);
            if (!latest?.pendingFieldMutations.length) return { status: 'clean' };
        }
        const replica = this.readReplica(params.scope, params.address);
        if (replica) this.writeReplica(params.scope, { ...replica, status: 'pending' });
        if (isCurrent()) runtime.onFlushRetryRequested?.();
        return { status: 'pending' };
    }

    private async rebaseConflict(
        runtime: Readonly<{ cipher: SessionDraftRepositoryCipher }>,
        isCurrent: () => boolean,
        scope: SessionDraftRepositoryScope,
        address: SessionDraftAddressV2,
        replica: PersistedReplica,
        current: SessionDraftRecordV2 | Readonly<{ status: 'absent' }>,
    ): Promise<'rebased' | 'conflict' | 'error' | 'stale'> {
        const remoteRecord = 'status' in current ? null : current;
        const remoteDocument = remoteRecord?.content ? await runtime.cipher.open(address, remoteRecord.content) : null;
        if (!isCurrent()) return 'stale';
        const latestReplica = this.readReplica(scope, address) ?? replica;
        if (remoteRecord?.content && !remoteDocument) {
            this.writeReplica(scope, { ...latestReplica, status: 'error', errorReason: 'crypto' });
            return 'error';
        }
        return this.rebaseConflictWithDocument(scope, address, latestReplica, remoteRecord, remoteDocument);
    }

    private rebaseConflictWithDocument(
        scope: SessionDraftRepositoryScope,
        address: SessionDraftAddressV2,
        replica: PersistedReplica,
        remoteRecord: SessionDraftRecordV2 | null,
        remoteDocument: SessionDraftDocumentV2 | null,
    ): 'rebased' | 'conflict' {
        if (remoteRecord) this.updateObservedTombstoneRevision(scope, remoteRecord);
        let localDocument = remoteDocument ?? createEmptyDocument(address, this.randomUUID);
        const remaining: DraftFieldMutationV1[] = [];
        const conflicts: SessionDraftConflictField[] = [];
        for (const mutation of replica.pendingFieldMutations) {
            const remoteField = getField(remoteDocument, mutation.path);
            if ((remoteField?.mutationId ?? null) === mutation.baseMutationId
                || replica.unansweredFieldIds?.includes(remoteField?.mutationId ?? null)) {
                localDocument = setField(localDocument, mutation.path, mutation.field);
                remaining.push({ ...mutation, baseMutationId: remoteField?.mutationId ?? null });
                continue;
            }
            if (mutation.intent === 'clearCaptured') {
                localDocument = setField(localDocument, mutation.path, remoteField);
                continue;
            }
            if (areDraftFieldsSemanticallyEqual(mutation.path, remoteField, mutation.field)) {
                localDocument = setField(localDocument, mutation.path, remoteField);
                continue;
            }
            localDocument = setField(localDocument, mutation.path, mutation.field);
            remaining.push(mutation);
            conflicts.push({
                fieldId: pathKey(mutation.path),
                path: mutation.path,
                mine: mutation.field?.value ?? null,
                synced: remoteField?.value ?? null,
            });
        }
        for (const { text, mentions } of this.askOncePerMessage(replica.localRawDocument, remoteDocument, conflicts, remaining)) {
            for (const path of [text, mentions]) localDocument = setField(localDocument, path, getField(replica.localRawDocument, path));
        }
        const meaningfulContent = hasMeaningfulContent(localDocument, address, { localSupplement: replica.localSupplement });
        if (remoteDocument === null && remaining.length === 0 && conflicts.length === 0 && !meaningfulContent) {
            this.deleteReplica(scope, address, { authoritativeRemoval: true });
            return 'rebased';
        }
        const documentChanged = !areJsonValuesEqual(replica.localRawDocument, localDocument);
        this.writeReplica(scope, {
            ...replica,
            baseRevision: remoteRecord?.revision ?? 'absent',
            baseRawDocument: remoteDocument,
            localRawDocument: localDocument,
            documentRevision: (replica.documentRevision ?? 0) + (documentChanged ? 1 : 0),
            pendingFieldMutations: remaining,
            unansweredFieldIds: undefined,
            status: conflicts.length > 0 ? 'conflict' : remaining.length > 0 ? 'pending' : 'clean',
            conflict: conflicts.length > 0 ? { fields: conflicts } : null,
            createdAt: remoteRecord?.createdAt ?? replica.createdAt,
            updatedAt: Math.max(remoteRecord?.updatedAt ?? 0, replica.updatedAt),
            materialized: address.kind === 'newSession' ? meaningfulContent || replica.materialized : meaningfulContent,
            deleteWhenEmpty: remaining.some((mutation) => mutation.intent === 'clearCaptured') && !meaningfulContent,
        });
        return conflicts.length > 0 ? 'conflict' : 'rebased';
    }

    /**
     * Where a message's text differs, one question on the text settles its references too: `conflicts` keeps
     * only that question and `pending` carries both of this device's fields. Returns the joined messages.
     */
    private askOncePerMessage(
        local: SessionDraftDocumentV2 | null,
        remote: SessionDraftDocumentV2 | null,
        conflicts: SessionDraftConflictField[],
        pending: DraftFieldMutationV1[],
    ): NonNullable<ReturnType<typeof messagePaths>>[] {
        const joined = new Map<string, NonNullable<ReturnType<typeof messagePaths>>>();
        for (const conflict of [...conflicts]) {
            const message = messagePaths(conflict.path);
            if (!message) continue;
            const textId = pathKey(message.text);
            const mine = getField(local, message.text);
            const synced = getField(remote, message.text);
            if (joined.has(textId) || areDraftFieldsSemanticallyEqual(message.text, mine, synced)) continue;
            joined.set(textId, message);
            const ids = [textId, pathKey(message.mentions)];
            const at = conflicts.indexOf(conflict);
            for (let index = conflicts.length - 1; index >= 0; index -= 1) {
                if (ids.includes(conflicts[index]!.fieldId)) conflicts.splice(index, 1);
            }
            conflicts.splice(at, 0, { fieldId: textId, path: message.text, mine: mine?.value ?? null, synced: synced?.value ?? null });
            for (const path of [message.text, message.mentions]) {
                const field = getField(local, path);
                const remoteField = getField(remote, path);
                if (pending.some((mutation) => pathKey(mutation.path) === pathKey(path))
                    || areDraftFieldsSemanticallyEqual(path, field, remoteField)) continue;
                pending.push({ path, field, intent: 'edit', mutationId: field?.mutationId ?? this.randomUUID(),
                    baseMutationId: remoteField?.mutationId ?? null });
            }
        }
        return [...joined.values()];
    }

    async resolveSessionDraftConflict(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        fieldId: string;
        action: 'useSynced' | 'keepDevice';
    }>): Promise<void> {
        if (this.storage.prepare) await this.storage.prepare();
        const replica = this.readReplica(params.scope, params.address);
        const conflict = replica?.conflict;
        const conflictField = conflict?.fields.find((field) => field.fieldId === params.fieldId);
        if (!replica?.localRawDocument || !conflict || !conflictField) return;
        let document = replica.localRawDocument;
        const message = messagePaths(conflictField.path);
        // A card stored before both were asked at once may still list the references on their own.
        const settled = message && (params.fieldId === pathKey(message.text)
            || conflict.fields.some((field) => field.fieldId === pathKey(message.text)))
            ? [message.text, message.mentions] : [conflictField.path];
        const settledIds = settled.map(pathKey);
        const pending = replica.pendingFieldMutations.filter((mutation) => !settledIds.includes(pathKey(mutation.path)));
        for (const path of settled) {
            const remoteField = getField(replica.baseRawDocument, path);
            if (params.action === 'useSynced') {
                document = setField(document, path, remoteField);
                continue;
            }
            const waiting = replica.pendingFieldMutations.find((mutation) => pathKey(mutation.path) === pathKey(path));
            const mine = getField(document, path);
            if (!waiting || (!mine && waiting.field !== null)) continue;
            const nextField = mine ? { mutationId: this.randomUUID(), value: mine.value } : null;
            document = setField(document, path, nextField);
            pending.push({
                path,
                mutationId: nextField?.mutationId ?? this.randomUUID(),
                intent: 'edit',
                baseMutationId: remoteField?.mutationId ?? null,
                field: nextField,
            });
        }
        const remainingConflicts = conflict.fields.filter((field) => !settledIds.includes(field.fieldId));
        if (
            params.action === 'useSynced'
            && remainingConflicts.length === 0
            && pending.length === 0
            && replica.baseRevision === 'absent'
            && replica.baseRawDocument === null
        ) {
            this.deleteReplica(params.scope, params.address, { authoritativeRemoval: true });
            await this.awaitDraftRemovalCleanup(params.scope, params.address);
            if (this.storage.flush) await this.flushStorage(params.scope, params.address);
            return;
        }
        this.writeReplica(params.scope, {
            ...replica,
            localRawDocument: document,
            documentRevision: (replica.documentRevision ?? 0) + 1,
            pendingFieldMutations: pending,
            conflict: remainingConflicts.length > 0 ? { fields: remainingConflicts } : null,
            status: remainingConflicts.length > 0 ? 'conflict' : pending.length > 0 ? 'pending' : 'clean',
            updatedAt: this.now(),
        });
        if (remainingConflicts.length === 0 && pending.length > 0) await this.flushSessionDraft({ scope: params.scope, address: params.address });
        if (this.storage.flush) await this.flushStorage(params.scope, params.address);
    }

    forgetHeldSessionDraft(scope: SessionDraftRepositoryScope, sessionId: string): void {
        this.exactMaterialized.delete(this.replicaListenerKey(scope, { kind: 'session', sessionId }));
    }

    /**
     * `held` is a revisit's demand (a Session shown again): a replica this runtime already read stays
     * current, because socket wakes and the changes catch-up materialize every newer revision.
     * Every other caller (explicit Actions, wakes with a revision) reads the current authority.
     */
    materializeExact(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2, invalidationRevision?: number,
        demand: 'read' | 'held' = 'read', batch?: SessionDraftExactBatch): Promise<void> {
        const runtime = this.syncRuntime(scope);
        if (!runtime) return this.storage.prepare?.() ?? Promise.resolve();
        const key = this.replicaListenerKey(scope, address);
        const current = this.exactReadInFlight.get(key);
        const sameRuntime = current?.runtime === runtime;
        if (sameRuntime && (invalidationRevision === undefined || invalidationRevision <= (current.invalidationRevision ?? -1))) {
            return current.promise;
        }
        if (demand === 'held' && invalidationRevision === undefined && !current && this.exactMaterialized.get(key) === runtime) {
            return Promise.resolve();
        }
        const read = () => this.materializeExactWithScopedRuntime({
            scope,
            address,
            invalidationRevision,
            runtime,
            batch,
            isCurrent: () => this.isCurrentRuntime(runtime),
            flushRebasedLocalMutations: () => this.flushSessionDraft({ scope, address }).then(() => undefined),
        }).then(status => {
            if (!status || !this.isCurrentRuntime(runtime)) return;
            // A catch-up read can hide a retained draft while access is withdrawn.
            // Only a foreground visit may hold an empty Session answer.
            if (address.kind === 'session' && status === 'absent'
                && (demand !== 'held' || invalidationRevision !== undefined)) return;
            this.exactMaterialized.set(key, runtime);
        });
        // A newer socket revision requires a read captured after the earlier
        // demand settles. Serialize it so an older present response cannot land
        // after a fresh tombstone; duplicate wakes share this same follow-up.
        const promise = (sameRuntime ? current.promise.then(read, read) : read()).finally(() => {
            if (this.exactReadInFlight.get(key)?.promise === promise) this.exactReadInFlight.delete(key);
        });
        this.exactReadInFlight.set(key, { runtime, invalidationRevision, promise });
        return promise;
    }

    /** Foreground addresses share the exact owner and send only the Sessions the caller needs. */
    async ensureSessionDraftAddressesHydrated(
        scope: SessionDraftRepositoryScope,
        addresses: readonly SessionDraftAddressV2[],
        demand: 'read' | 'held' = 'read',
        isCurrent: () => boolean = () => true,
    ): Promise<boolean> {
        if (this.storage.prepare) await this.storage.prepare();
        if (!isCurrent()) return false;
        const runtime = this.syncRuntime(scope);
        if (!runtime) return this.runtime.scopeKey === null || this.runtime.scopeKey === this.scopeKey(scope);
        const distinct = new Map(addresses.map(address => [canonicalSessionDraftAddressV2(address), address]));
        const sessions: Array<Extract<SessionDraftAddressV2, { kind: 'session' }>> = [];
        const pending: Promise<void>[] = [];
        for (const address of distinct.values()) {
            const key = this.replicaListenerKey(scope, address);
            if (address.kind === 'session' && !this.exactReadInFlight.has(key) && !this.flushInFlight.has(key)
                && !(demand === 'held' && this.exactMaterialized.get(key) === runtime)) {
                sessions.push(address);
            } else {
                pending.push(this.materializeExact(scope, address, undefined, demand));
            }
        }
        for (let offset = 0; offset < sessions.length; offset += SESSION_DRAFT_LIST_MAX_COUNT_V2) {
            const group = sessions.slice(offset, offset + SESSION_DRAFT_LIST_MAX_COUNT_V2);
            const batch = group.length > 1 ? this.createSessionDraftExactBatch(scope, runtime, group) : undefined;
            for (const address of group) pending.push(this.materializeExact(scope, address, undefined, demand, batch));
        }
        await Promise.all(pending);
        return isCurrent() && this.isCurrentRuntime(runtime);
    }

    private createSessionDraftExactBatch(
        scope: SessionDraftRepositoryScope,
        runtime: SessionDraftRepositoryScopedRuntime,
        addresses: readonly Extract<SessionDraftAddressV2, { kind: 'session' }>[],
    ): SessionDraftExactBatch {
        const requested = new Set(addresses.map(address => canonicalSessionDraftAddressV2(address)));
        // Each exact read records its pre-request revision before this shared fetch starts.
        const listed = Promise.resolve().then(async () => {
            const response = await runtime.transport.list({ sessionIds: addresses.map(address => address.sessionId) });
            const records = new Map<string, SessionDraftRecordV2>();
            if (response.nextAfter !== undefined) throw new Error('Exact Session draft response has a continuation');
            for (const record of response.items) {
                const key = canonicalSessionDraftAddressV2(record.address);
                if (!requested.has(key) || records.has(key)) throw new Error('Unexpected exact Session draft response address');
                records.set(key, record);
            }
            return records;
        });
        let opened: Promise<Map<string, PromiseSettledResult<SessionDraftDocumentV2>>> | undefined;
        return {
            read: async address => {
                const record = (await listed).get(canonicalSessionDraftAddressV2(address));
                if (!record) return { status: 'absent' };
                return record.content === null ? { status: 'deleted', record } : { status: 'present', record };
            },
            open: async record => {
                opened ??= listed.then(async records => {
                    const present = [...records].filter(([, value]) => value.content !== null);
                    const open = async (cipher: SessionDraftRepositoryCipher) => {
                        const outcomes = await Promise.allSettled(present.map(([, value]) => (
                            this.openRequiredDocument(runtime, value, scope, cipher)
                        )));
                        return new Map(present.map(([key], index) => [key, outcomes[index]!] as const));
                    };
                    const sessionIds = present.flatMap(([, value]) => value.address.kind === 'session' ? [value.address.sessionId] : []);
                    return runtime.cipher.withSessionContexts
                        ? runtime.cipher.withSessionContexts(sessionIds, open)
                        : open(runtime.cipher);
                });
                const outcome = (await opened).get(canonicalSessionDraftAddressV2(record.address));
                if (!outcome) throw new Error('Exact Session draft response has no active content');
                if (outcome.status === 'rejected') throw outcome.reason;
                return outcome.value;
            },
        };
    }

    /**
     * Prepares a locally-owned draft surface without granting it a synchronized Account reader.
     * Frame-scoped new-chat credentials can name their exact draft scope, but their spawn-only
     * grant cannot read Account drafts. Both surfaces still use this repository and persistence
     * format; only the unavailable remote materialization step is omitted.
     */
    async prepareLocalSessionDraftScope(scope: SessionDraftRepositoryScope): Promise<void> {
        if (this.storage.prepare) await this.storage.prepare();
        // Prepare scope metadata and migrate the legacy envelope before exact row reads.
        this.getScopeState(scope);
    }

    /** Uses an invocation-owned exact Home transport without reconfiguring the singleton runtime. */
    async materializeExactWithScopedRuntime(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        address: SessionDraftAddressV2;
        runtime: SessionDraftRepositoryScopedRuntime;
        isCurrent: () => boolean;
        invalidationRevision?: number;
        batch?: SessionDraftExactBatch;
        flushRebasedLocalMutations?: () => Promise<void>;
    }>): Promise<SessionDraftReadResponseV2['status'] | undefined> {
        if (!params.batch && this.storage.prepare) await this.storage.prepare();
        const activeFlush = this.flushInFlight.get(this.replicaListenerKey(params.scope, params.address));
        if (activeFlush) await activeFlush;
        if (!params.isCurrent()) return;
        const requestedBaseRevision = this.readReplica(params.scope, params.address)?.baseRevision ?? 'absent';
        // Durable catch-up and live push carry the revision they need. Compare
        // after pending writes/reads settle, using only already applied state.
        // Foreground demand without a revision still reads the current authority.
        if (params.invalidationRevision !== undefined && (
            (typeof requestedBaseRevision === 'number' && requestedBaseRevision >= params.invalidationRevision)
            || (this.observedTombstoneRevisions.get(this.replicaListenerKey(params.scope, params.address)) ?? -1) >= params.invalidationRevision
        )) return;
        let response: SessionDraftReadResponseV2;
        try {
            response = await (params.batch ? params.batch.read(params.address) : params.runtime.transport.read(params.address));
        } catch (error) {
            if (!params.isCurrent()) return;
            this.writeLatestReplicaStatus(params.scope, params.address, { status: 'offline' });
            throw error;
        }
        if (!params.isCurrent()) return;
        let remoteDocument: SessionDraftDocumentV2 | null = null;
        if (response.status === 'present') {
            try {
                remoteDocument = await (params.batch ? params.batch.open(response.record)
                    : this.openRequiredDocument(params.runtime, response.record, params.scope));
            } catch (error) {
                if (!params.isCurrent()) return;
                if (isSessionDraftContextUnavailableError(error)) throw error;
                this.writeLatestReplicaStatus(params.scope, params.address, { status: 'error', errorReason: 'crypto' });
                throw error;
            }
            if (!params.isCurrent()) return;
        }
        const shouldFlush = this.reconcileStagedRead(params.scope, params.address, response, remoteDocument, requestedBaseRevision);
        // This read is newer than a held census's staged copy (an absence carries no revision guard).
        const addressKey = canonicalSessionDraftAddressV2(params.address);
        this.censusProgress.get(this.censusKey(params.scope))?.staged.delete(addressKey);
        if (params.address.kind === 'newSession') {
            this.censusProgress.get(this.censusKey(params.scope, 'newSession'))?.staged.delete(addressKey);
        }
        await this.awaitDraftRemovalCleanup(params.scope, params.address);
        if (shouldFlush) await params.flushRebasedLocalMutations?.();
        if (!params.isCurrent()) return;
        if (this.storage.flush) await this.flushStorage(params.scope, params.address);
        return response.status;
    }

    private async openRequiredDocument(
        runtime: Readonly<{ cipher: SessionDraftRepositoryCipher }>,
        record: SessionDraftRecordV2,
        scope: SessionDraftRepositoryScope,
        cipher = runtime.cipher,
    ): Promise<SessionDraftDocumentV2> {
        if (!record.content) throw new Error(`Session draft ${canonicalSessionDraftAddressV2(record.address)} has no active content`);
        // The replica already owns the parsed base. Refreshes still read/reconcile the collection,
        // but unchanged Account bytes need neither decryption nor schema traversal. Session drafts
        // must always recheck their independently changing Session encryption context.
        if (isAccountOwnedDraftAddressV2(record.address)) {
            const base = this.readReplica(scope, record.address)?.baseRawDocument;
            const opened = base ? this.openedAccountDocuments.get(base) : undefined;
            if (base && opened && opened.cipher === runtime.cipher
                && areJsonValuesEqual(opened.content, record.content)) return base;
        }
        const document = await cipher.open(record.address, record.content);
        if (!document) throw new Error(`Unable to open session draft ${canonicalSessionDraftAddressV2(record.address)}`);
        if (isAccountOwnedDraftAddressV2(record.address)) {
            this.openedAccountDocuments.set(document, { cipher: runtime.cipher, content: record.content });
        }
        return document;
    }

    private reconcileStagedRead(
        scope: SessionDraftRepositoryScope,
        address: SessionDraftAddressV2,
        response: SessionDraftReadResponseV2,
        remoteDocument: SessionDraftDocumentV2 | null,
        requestedBaseRevision: SessionDraftExpectedRevisionV1,
    ): boolean {
        const local = this.readReplica(scope, address);
        const key = this.replicaListenerKey(scope, address);
        const tombstoneRevision = this.observedTombstoneRevisions.get(key);
        // Clean removal drops the replica. Keep its observed server revision
        // with its scope so an older overlapping collection/scoped read
        // cannot recreate it after that replica's revision guard disappears.
        if (response.status !== 'absent' && tombstoneRevision !== undefined && response.record.revision < tombstoneRevision) {
            return false;
        }
        if (
            local
            && local.baseRevision !== 'absent'
            && response.status !== 'absent'
            && response.record.revision < local.baseRevision
        ) {
            return false;
        }
        if (response.status === 'absent') {
            if (address.kind === 'session') this.exactMaterialized.delete(key);
            if (!local) return false;
            // Absence has no server revision to order against a completed local
            // save. An acknowledgement since this read/snapshot was requested
            // makes that absence stale; a subsequent fresh read can still delete.
            if (local.baseRevision !== 'absent' && local.baseRevision !== requestedBaseRevision) return false;
            if (address.kind === 'newSession' && hasLocalInstructionsAuthoring(local.localSupplement)
                && local.pendingFieldMutations.length === 0) {
                this.rebaseConflictWithDocument(scope, address, local, null, null);
                return false;
            }
            if (local.baseRevision === 'absent') {
                if (local.deleteWhenEmpty) this.deleteReplica(scope, address);
                return local.pendingFieldMutations.length > 0 && !local.deleteWhenEmpty;
            }
            // Access-filtered absence says nothing about the saved base. Rebase pending
            // edits against the actual row when a later read can see it again.
            if (address.kind === 'session' && local.pendingFieldMutations.length > 0) return false;
            if (local.pendingFieldMutations.length === 0 || !local.localRawDocument
                || !hasMeaningfulContent(local.localRawDocument, address, { localSupplement: local.localSupplement })) {
                this.deleteReplica(scope, address, { authoritativeRemoval: true });
                return false;
            }
            const conflicts = local.pendingFieldMutations.map((mutation): SessionDraftConflictField => ({
                fieldId: pathKey(mutation.path),
                path: mutation.path,
                mine: mutation.field?.value ?? null,
                synced: null,
            }));
            const pendingFieldMutations = [...local.pendingFieldMutations];
            this.askOncePerMessage(local.localRawDocument, null, conflicts, pendingFieldMutations);
            this.writeReplica(scope, {
                ...local,
                pendingFieldMutations,
                baseRevision: 'absent',
                baseRawDocument: null,
                status: 'conflict',
                conflict: { fields: conflicts },
            });
            return false;
        }
        if (response.status === 'deleted') {
            this.updateObservedTombstoneRevision(scope, response.record);
            if (local && address.kind === 'newSession' && hasLocalInstructionsAuthoring(local.localSupplement)) {
                this.rebaseConflictWithDocument(scope, address, local, response.record, null);
            } else if (!local?.pendingFieldMutations.length) {
                this.deleteReplica(scope, address, { authoritativeRemoval: true });
            } else {
                this.rebaseConflictWithDocument(scope, address, local, response.record, null);
            }
            return false;
        }
        if (!remoteDocument) {
            if (local) this.writeReplica(scope, { ...local, status: 'error', errorReason: 'crypto' });
            throw new Error(`Unable to open session draft ${canonicalSessionDraftAddressV2(address)}`);
        }
        this.updateObservedTombstoneRevision(scope, response.record);
        if (!local) {
            this.adoptRemote(scope, response.record, remoteDocument);
            return false;
        }
        if (local.pendingFieldMutations.length > 0) {
            this.rebaseConflictWithDocument(scope, address, local, response.record, remoteDocument);
            const rebased = this.readReplica(scope, address);
            return Boolean(rebased && !rebased.conflict && rebased.pendingFieldMutations.length > 0);
        }
        this.adoptRemote(scope, response.record, remoteDocument, local.localSupplement);
        return false;
    }

    private updateObservedTombstoneRevision(scope: SessionDraftRepositoryScope, record: SessionDraftRecordV2): void {
        const key = this.replicaListenerKey(scope, record.address);
        const observedRevision = this.observedTombstoneRevisions.get(key);
        if (observedRevision !== undefined && record.revision < observedRevision) return;
        if (record.content === null) this.observedTombstoneRevisions.set(key, record.revision);
        else this.observedTombstoneRevisions.delete(key);
    }

    private adoptRemote(
        scope: SessionDraftRepositoryScope,
        record: SessionDraftRecordV2,
        document: SessionDraftDocumentV2,
        localSupplement: SessionDraftLocalSupplement = {},
    ): void {
        const existing = this.readReplica(scope, record.address);
        // Reading back the revision this replica already holds (the sync feed can report the same
        // draft again) is not a change: keep the replica, so no list rebuilds and no subscriber is told.
        if (
            existing
            && existing.baseRevision === record.revision
            && existing.status === 'clean'
            && existing.conflict === null
            && existing.pendingFieldMutations.length === 0
            && existing.materialized
            && !existing.deleteWhenEmpty
            && existing.createdAt === record.createdAt
            && existing.updatedAt === record.updatedAt
            && areJsonValuesEqual(existing.localRawDocument, document)
            && areJsonValuesEqual(existing.baseRawDocument, document)
            && areJsonValuesEqual(existing.localSupplement as StrictJsonValue, localSupplement as StrictJsonValue)
        ) return;
        this.writeReplica(scope, {
            address: record.address,
            baseRevision: record.revision,
            baseRawDocument: document,
            localRawDocument: document,
            documentRevision: (existing?.documentRevision ?? 0)
                + (existing && areJsonValuesEqual(existing.localRawDocument, document) ? 0 : 1),
            pendingFieldMutations: [],
            status: 'clean',
            conflict: null,
            createdAt: record.createdAt,
            updatedAt: record.updatedAt,
            materialized: true,
            deleteWhenEmpty: false,
            localSupplement,
        });
    }

    async ensureSessionDraftRepositoryHydrated(scope: SessionDraftRepositoryScope, options: Readonly<{
        /** Re-read only the known unopened addresses; an unknown gap still takes the full census. */
        gapOnly?: boolean;
        isCurrent?: () => boolean;
        addressKind?: 'newSession';
    }> = {}): Promise<boolean> {
        // Hydration is also the async-storage preparation boundary for local-only callers.
        if (this.storage.prepare) await this.storage.prepare();
        const runtime = this.syncRuntime(scope);
        if (!runtime) return true;
        return this.ensureSessionDraftRepositoryHydratedWithScopedRuntime({
            scope,
            runtime,
            isCurrent: () => this.isCurrentRuntime(runtime) && (options.isCurrent?.() ?? true),
            gapOnly: options.gapOnly,
            addressKind: options.addressKind,
        });
    }

    /**
     * Returns whether every listed context opened in the current Account/Home lifetime.
     * With `gapOnly`, a known gap from a finished census is retried by exact address instead of
     * re-listing the Account: the list already admitted every other address, and durable changes
     * repair those by address.
     */
    async ensureSessionDraftRepositoryHydratedWithScopedRuntime(params: Readonly<{
        scope: SessionDraftRepositoryScope;
        runtime: SessionDraftRepositoryScopedRuntime;
        isCurrent: () => boolean;
        gapOnly?: boolean;
        addressKind?: 'newSession';
    }>): Promise<boolean> {
        if (this.storage.prepare) await this.storage.prepare();
        if (!params.isCurrent()) return false;
        const { scope, addressKind } = params;
        const censusKey = this.censusKey(scope, addressKind);
        const includesAddress = (address: SessionDraftAddressV2) => addressKind === undefined || address.kind === addressKind;
        const knownGap = params.gapOnly ? this.snapshotGaps.get(censusKey) : undefined;
        // A census that does not finish leaves the gap unknown.
        if (!knownGap) this.snapshotGaps.delete(censusKey);
        const resumable = knownGap ? undefined : this.censusProgress.get(censusKey);
        this.censusProgress.delete(censusKey);
        // Staged pages were opened by this runtime's transport and cipher; another runtime starts over.
        const progress: SessionDraftCensusProgress = resumable?.runtime === params.runtime ? resumable : {
            runtime: params.runtime,
            after: undefined,
            requestedBaseRevisions: new Map([...this.getScopeStateWithAllReplicas(scope).replicas.entries()]
                .map(([key, replica]) => [key, replica.baseRevision] as const)),
            staged: new Map(),
            listedAddresses: new Set(),
            unopened: new Map(),
        };
        const { requestedBaseRevisions, staged, listedAddresses, unopened } = progress;
        const stageReads = async (reads: readonly Readonly<{ address: SessionDraftAddressV2; response: SessionDraftReadResponseV2 }>[]) => {
            const sessionIds = [...new Set(reads.flatMap(({ response }) => response.status === 'present'
                && !isAccountOwnedDraftAddressV2(response.record.address) ? [response.record.address.sessionId] : []))];
            const open = async (cipher: SessionDraftRepositoryCipher) => {
                await Promise.all(reads.map(async ({ address, response }) => {
                    let document: SessionDraftDocumentV2 | null = null;
                    if (response.status === 'present') {
                        try {
                            document = await this.openRequiredDocument(params.runtime, response.record, scope, cipher);
                        } catch (error) {
                            if (!params.isCurrent()) return;
                            if (!isSessionDraftContextUnavailableError(error)) throw error;
                            unopened.set(canonicalSessionDraftAddressV2(address), address);
                            return;
                        }
                    }
                    if (!params.isCurrent()) return;
                    staged.set(canonicalSessionDraftAddressV2(address), { address, response, document });
                }));
            };
            if (params.runtime.cipher.withSessionContexts) {
                await params.runtime.cipher.withSessionContexts(sessionIds, open);
            } else await open(params.runtime.cipher);
        };
        if (knownGap) {
            const gapReads = await Promise.all([...knownGap.values()].map(async (address) => (
                { address, response: await params.runtime.transport.read(address) })));
            if (!params.isCurrent()) return false;
            await stageReads(gapReads);
            if (!params.isCurrent()) return false;
        }
        if (!knownGap) {
            try {
                do {
                    const after = progress.after;
                    const response = await params.runtime.transport.list({
                        ...(after ? { after } : {}),
                        limit: 100,
                        ...(addressKind ? { addressKinds: [addressKind] } : {}),
                    });
                    if (!params.isCurrent()) return false;
                    // The list page is the existing allocation boundary. Independent
                    // record opens share no mutable replica state; reconcile only once
                    // every page has staged successfully below.
                    const reads = response.items.filter(record => includesAddress(record.address)).map((record) => {
                        const addressKey = canonicalSessionDraftAddressV2(record.address);
                        listedAddresses.add(addressKey);
                        return { address: record.address, response: { status: 'present' as const, record } };
                    });
                    await stageReads(reads);
                    if (!params.isCurrent()) return false;
                    // Advance only past a page whose records are all staged.
                    progress.after = response.nextAfter;
                } while (progress.after);
            } catch (error) {
                // Staged records keep the revision/tombstone guards at reconcile, so a later
                // change to an already-listed draft still wins over its staged copy.
                if (params.isCurrent() && !this.censusProgress.has(censusKey)) this.censusProgress.set(censusKey, progress);
                throw error;
            }
        }
        const localAddressesMissingFromActiveList = knownGap ? [] : [...this.getScopeStateWithAllReplicas(scope).replicas.values()]
            .map((replica) => replica.address)
            .filter((address) => includesAddress(address) && !listedAddresses.has(canonicalSessionDraftAddressV2(address)));
        const missingReads = await Promise.all(localAddressesMissingFromActiveList.map(async (address) => {
            // A complete active census includes every Account-owned draft.
            // Its absence reconciles clean replicas without one exact read per
            // remotely removed row. Session drafts can be access-filtered, and
            // local edits still need the exact remote revision for rebasing.
            const response: SessionDraftReadResponseV2 = isAccountOwnedDraftAddressV2(address)
                && this.isSessionDraftRemoteAcknowledged(scope, address)
                && !hasLocalInstructionsAuthoring(this.readReplica(scope, address)?.localSupplement)
                ? { status: 'absent' }
                : await params.runtime.transport.read(address);
            return { address, response };
        }));
        if (!params.isCurrent()) return false;
        await stageReads(missingReads);
        if (!params.isCurrent()) return false;
        const addressesToFlush: SessionDraftAddressV2[] = [];
        const addressesToRematerialize: SessionDraftAddressV2[] = [];
        this.withAtomicScopeMutation(scope, () => {
            for (const { address, response, document } of staged.values()) {
                if (this.flushInFlight.has(this.replicaListenerKey(scope, address))) {
                    addressesToRematerialize.push(address);
                    continue;
                }
                if (this.reconcileStagedRead(scope, address, response, document,
                    requestedBaseRevisions.get(canonicalSessionDraftAddressV2(address)) ?? 'absent')) addressesToFlush.push(address);
            }
        });
        for (const { address } of staged.values()) {
            await this.awaitDraftRemovalCleanup(scope, address);
        }
        for (const address of addressesToFlush) {
            if (!params.isCurrent()) return false;
            await this.flushSessionDraftWithScopedRuntime({
                scope: params.scope,
                address,
                runtime: params.runtime,
                isCurrent: params.isCurrent,
            });
        }
        for (const address of addressesToRematerialize) {
            if (!params.isCurrent()) return false;
            await this.materializeExactWithScopedRuntime({
                scope: params.scope,
                address,
                runtime: params.runtime,
                isCurrent: params.isCurrent,
                flushRebasedLocalMutations: () => this.flushSessionDraftWithScopedRuntime({
                    scope: params.scope,
                    address,
                    runtime: params.runtime,
                    isCurrent: params.isCurrent,
                }).then(() => undefined),
            });
        }
        if (!params.isCurrent()) return false;
        if (this.storage.flush) await this.flushStorage(scope);
        if (unopened.size > 0) {
            log.log(
                `[session-drafts] Snapshot skipped reason=session_context_unavailable count=${unopened.size}`,
            );
        }
        if (!params.isCurrent()) return false;
        this.snapshotGaps.set(censusKey, unopened);
        return unopened.size === 0;
    }

    getExistingSessionDraftProjection(scope: SessionDraftRepositoryScope, sessionId: string): ExistingSessionDraftProjection | null {
        const address = { kind: 'session', sessionId } as const;
        const replica = this.readReplica(scope, address);
        if (!replica?.localRawDocument || !replica.materialized) return null;
        const snapshot = this.getSessionComposerDraftSnapshot(scope, address);
        if (!snapshot || snapshot.targetKind !== 'session') return null;
        const cached = this.existingProjectionCache.get(replica);
        const status = this.projectedStatus(scope, replica);
        if (cached?.status === status) return cached;
        const projection: ExistingSessionDraftProjection = {
            listed: hasMeaningfulContent(replica.localRawDocument, address, { excludeScmDrafts: true }),
            text: snapshot.composer.text.value,
            preview: normalizePreview(snapshot.composer.text.value),
            status,
            conflict: replica.conflict,
            updatedAt: replica.updatedAt,
        };
        this.existingProjectionCache.set(replica, projection);
        return projection;
    }

    listNewSessionDraftProjections(scope: SessionDraftRepositoryScope): readonly NewSessionDraftProjection[] {
        const scopeKey = this.scopeKey(scope);
        const cached = this.newListProjectionCache.get(scopeKey);
        if (cached) return cached;
        const projection = [...this.getScopeStateWithAllReplicas(scope).replicas.values()]
            .flatMap((replica) => {
                if (replica.address.kind !== 'newSession' || !replica.materialized
                    || replica.localRawDocument?.target?.kind !== 'newSession') return [];
                const status = this.projectedStatus(scope, replica);
                const snapshot = this.getSessionComposerDraftSnapshot(scope, replica.address);
                const readView = snapshot?.targetKind === 'newSession' ? snapshot : null;
                const previous = this.newProjectionCache.get(replica);
                if (previous && previous.status === status && previous.readView === readView) return [previous];
                const next: NewSessionDraftProjection = {
                    draftId: replica.address.draftId,
                    document: replica.localRawDocument,
                    readView,
                    status,
                    conflict: replica.conflict,
                    createdAt: replica.createdAt,
                    updatedAt: replica.updatedAt,
                    localSupplement: replica.localSupplement,
                };
                this.newProjectionCache.set(replica, next);
                return [next];
            })
            .sort((left, right) => right.updatedAt - left.updatedAt || left.draftId.localeCompare(right.draftId));
        const last = this.lastNewListProjection.get(scopeKey);
        const list = last && last.length === projection.length && last.every((draft, index) => draft === projection[index])
            ? last
            : projection;
        this.lastNewListProjection.set(scopeKey, list);
        this.newListProjectionCache.set(scopeKey, list);
        return list;
    }

    /**
     * Recovers a crash-interrupted New Session launch only when this local scope
     * has one possible owner. Multiple retained attempts must remain isolated;
     * guessing would attach a fresh surface to another launch.
     */
    resolveInterruptedNewSessionDraftId(scope: SessionDraftRepositoryScope, embedOwnerId: string): string | null {
        const ownerId = embedOwnerId.trim();
        if (!ownerId) return null;
        const interrupted = this.listNewSessionDraftProjections(scope).filter(
            (draft) => (draft.localSupplement.launchUserAttemptId?.trim().length ?? 0) > 0
                && draft.localSupplement.embedNewSessionOwnerId === ownerId,
        );
        return interrupted.length === 1 ? interrupted[0]!.draftId : null;
    }

    isSessionDraftRemoteAcknowledged(scope: SessionDraftRepositoryScope, address: SessionDraftAddressV2): boolean {
        const replica = this.readReplica(scope, address);
        return Boolean(
            replica
            && typeof replica.baseRevision === 'number'
            && replica.pendingFieldMutations.length === 0
            && replica.conflict === null,
        );
    }

    listNewSessionDraftEncryptionMigrationCandidates(scope: SessionDraftRepositoryScope): readonly Readonly<{
        address: AccountOwnedDraftAddressV2;
        baseRevision: number;
        document: SessionDraftDocumentV2;
    }>[] {
        return [...this.getScopeStateWithAllReplicas(scope).replicas.values()]
            .filter((replica): replica is PersistedReplica & {
                address: AccountOwnedDraftAddressV2;
                baseRevision: number;
                baseRawDocument: SessionDraftDocumentV2;
            } => (
                isAccountOwnedDraftAddressV2(replica.address)
                && replica.materialized
                && typeof replica.baseRevision === 'number'
                && replica.baseRawDocument !== null
            ))
            .map((replica) => ({
                address: replica.address,
                baseRevision: replica.baseRevision,
                document: cloneDocument(replica.baseRawDocument),
            }));
    }

}

export function createSessionDraftRepository(options: RepositoryOptions): SessionDraftRepository {
    return new SessionDraftRepository(options);
}

const unavailableCipher: SessionDraftRepositoryCipher = {
    seal: async () => { throw new Error('Session draft encryption is not configured'); },
    open: async () => null,
};

const singleton = createSessionDraftRepository({
    storage: getSessionDraftPersistenceStorage(),
    cipher: unavailableCipher,
    syncEnabled: false,
});

export function configureSessionDraftRepository(options: Readonly<{
    scope?: SessionDraftRepositoryScope;
    transport?: SessionDraftRepositoryTransport;
    cipher?: SessionDraftRepositoryCipher;
    syncEnabled: boolean;
    onFlushRetryRequested?: SessionDraftRepositoryScopedRuntime['onFlushRetryRequested'];
    onDraftRemoved?: RepositoryOptions['onDraftRemoved'];
}>): void {
    singleton.configure(options);
}

/** For a forgotten Home or an erased Account; the caller removes the stored records. */
export async function forgetSessionDrafts(matches: (key: string) => boolean): Promise<void> {
    singleton.forgetScopes(matches);
    await forgetSessionDraftPersistence(matches);
}

export const getSessionDraftSnapshot = singleton.getSessionDraftSnapshot.bind(singleton);
export const getSessionComposerDraftSnapshot = singleton.getSessionComposerDraftSnapshot.bind(singleton);
export const subscribeSessionDraft = singleton.subscribeSessionDraft.bind(singleton);
export const subscribeSessionDraftList = singleton.subscribeSessionDraftList.bind(singleton);
export const writeExistingSessionDraft = singleton.writeExistingSessionDraft.bind(singleton);
export const writeDiscussionSessionDraft = singleton.writeDiscussionSessionDraft.bind(singleton);
export const writeNewSessionDraft = singleton.writeNewSessionDraft.bind(singleton);
export const writeProjectOpenDraft = singleton.writeProjectOpenDraft.bind(singleton);
export const flushSessionDraftLocally = singleton.flushSessionDraftLocally.bind(singleton);
export const saveSessionDraftsForSend = singleton.saveSessionDraftsForSend.bind(singleton);
export const reloadSessionDraftFromLocalPersistence = singleton.reloadSessionDraftFromLocalPersistence.bind(singleton);
export const flushProjectOpenDraftForAdmission = singleton.flushProjectOpenDraftForAdmission.bind(singleton);
export const writeSessionDraftLocalSupplement = singleton.writeSessionDraftLocalSupplement.bind(singleton);
export const captureSessionDraftCurrentness = singleton.captureSessionDraftCurrentness.bind(singleton);
export const readSessionMessagingDraftMutationAttempt = singleton.readSessionMessagingDraftMutationAttempt.bind(singleton);
export const retainSessionMessagingDraftCustody = singleton.retainSessionMessagingDraftCustody.bind(singleton);
export const getOrCreateSessionMessagingDraftMutationAttempt = singleton.getOrCreateSessionMessagingDraftMutationAttempt.bind(singleton);
export const clearSessionMessagingDraftMutationAttempt = singleton.clearSessionMessagingDraftMutationAttempt.bind(singleton);
export const captureSessionDraftLaunchCurrentness = singleton.captureSessionDraftLaunchCurrentness.bind(singleton);
export const readSessionDraftLaunchCapture = singleton.readSessionDraftLaunchCapture.bind(singleton);
export const readSessionDraftLaunchCurrentness = singleton.readSessionDraftLaunchCurrentness.bind(singleton);
export const clearSessionDraftLaunchCurrentness = singleton.clearSessionDraftLaunchCurrentness.bind(singleton);
export const holdSubmittedComposerDraft = singleton.holdSubmittedComposerDraft.bind(singleton);
export const takeAbandonedSubmittedComposerDrafts = singleton.takeAbandonedSubmittedComposerDrafts.bind(singleton);
export const readSubmittedComposerDraft = singleton.readSubmittedComposerDraft.bind(singleton);
export const restoreSubmittedComposerDraft = singleton.restoreSubmittedComposerDraft.bind(singleton);
export const clearSessionDraftCurrentnessLocal = singleton.clearSessionDraftCurrentnessLocal.bind(singleton);
export const clearSessionDraftCurrentness = singleton.clearSessionDraftCurrentness.bind(singleton);
export const deleteSessionDraft = singleton.deleteSessionDraft.bind(singleton);
export const deleteSessionDraftWithScopedRuntime = singleton.deleteSessionDraftWithScopedRuntime.bind(singleton);
export const moveNewSessionDraftToScope = singleton.moveNewSessionDraftToScope.bind(singleton);
export const purgeSessionDraftPresentation = singleton.purgeSessionDraftPresentation.bind(singleton);
export const flushSessionDraft = singleton.flushSessionDraft.bind(singleton);
export const retryPendingSessionDrafts = singleton.retryPendingSessionDrafts.bind(singleton);
export const resolveSessionDraftConflict = singleton.resolveSessionDraftConflict.bind(singleton);
export const forgetHeldSessionDraft = singleton.forgetHeldSessionDraft.bind(singleton);
export const materializeExactSessionDraft = singleton.materializeExact.bind(singleton);
export const materializeExactSessionDraftWithScopedRuntime = singleton.materializeExactWithScopedRuntime.bind(singleton);
export const ensureSessionDraftAddressesHydrated = singleton.ensureSessionDraftAddressesHydrated.bind(singleton);
export const prepareLocalSessionDraftScope = singleton.prepareLocalSessionDraftScope.bind(singleton);
export const ensureSessionDraftRepositoryHydrated = singleton.ensureSessionDraftRepositoryHydrated.bind(singleton);
export const ensureSessionDraftRepositoryHydratedWithScopedRuntime = singleton.ensureSessionDraftRepositoryHydratedWithScopedRuntime.bind(singleton);
export const getExistingSessionDraftProjection = singleton.getExistingSessionDraftProjection.bind(singleton);
export const listNewSessionDraftProjections = singleton.listNewSessionDraftProjections.bind(singleton);
export const resolveInterruptedNewSessionDraftId = singleton.resolveInterruptedNewSessionDraftId.bind(singleton);
export const isSessionDraftRemoteAcknowledged = singleton.isSessionDraftRemoteAcknowledged.bind(singleton);
export const listNewSessionDraftEncryptionMigrationCandidates = singleton.listNewSessionDraftEncryptionMigrationCandidates.bind(singleton);
export const resetSessionDraftRepositoryForTests = singleton.resetForTests.bind(singleton);
