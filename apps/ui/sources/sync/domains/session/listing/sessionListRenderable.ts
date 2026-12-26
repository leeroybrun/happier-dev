import { sessionRuntimeScheduledWakesEqual } from '@happier-dev/protocol/sessions/runtime/activity/sessionRuntimeActivity';
import { buildAgentRequestSemanticSummary } from '@happier-dev/protocol/activity/agentRequestSummary';
import type { SessionRuntimeScheduledWake } from '@happier-dev/protocol/sessions/runtime/activity/sessionRuntimeActivity';
import type { HomeSessionLifecycleReason } from '@happier-dev/protocol/sessions/metadata/sessionDisplaySchemasV1';
import type { SessionLifecycleStateReason } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { classifySessionTupleApplyCurrentness, reconcileSessionRequestProjection, reconcileSessionTupleProjection, sessionTupleProjectionFields } from '../sessionTupleApplyCurrentness';
import { reconcileSessionLifecycleProjection, sessionLifecycleProjectionFields } from '../sessionLifecycleProjection';
import { readSessionManagerSessionIdV1 } from '@happier-dev/protocol/sessions/follow/sessionManagerV1';
import { readSessionExplicitStopV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { readSessionAnswersWorkerQuestionsV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';
import { readSessionDirectoryKind } from '@happier-dev/protocol/sessions/metadata/directory';
import type { SessionWorkspaceLocationV1 } from '@happier-dev/protocol/sessions/metadata/sessionWorkspaceLocationV1';
import { areSessionBotFacesEqual, type SessionBotV1, type SessionBotFaceV1 } from '@happier-dev/protocol/sessions/identity/sessionBotV1';
import {
    hasUnreadActivityForSessionViewer,
    isSessionPersonallyTrackedForViewer,
    normalizeSessionViewerCompatibility,
} from '@/sync/domains/session/readState/sessionViewer';
import type { Session } from '@/sync/domains/state/storageTypes';
import type { AgentState, Metadata } from '@happier-dev/session-core/state';
import { projectSessionSummaryV1, StoredSessionSharedMetadataV1Schema } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { projectSessionDisplayV1,
    type SessionSemanticDisplayV1} from '@happier-dev/protocol/sessions';
import { SessionSharedMetadataV1Schema} from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { type SessionUsageLimitRecoveryDisplayV1 } from '@happier-dev/protocol/sessions/state/valueSchemas/usageLimitRecovery';
import { readSessionWorkStateV1FromMetadata } from '@happier-dev/protocol/sessions/work/state/sessionWorkStateV1';
import { projectSessionWorkDisplayV1, type SessionWorkDisplayV1 } from '@happier-dev/protocol/sessions/work/state/sessionWorkStatePrimary';
import { parseSessionAgentActivityHeadlineV1, type SessionAgentActivityHeadlineV1 } from '@happier-dev/protocol/sessions/work/agentActivity/agentActivityHeadlineV1';
import { SessionWorkflowActivityHeadlineV1Schema, type SessionWorkflowActivityHeadlineV1 } from '@happier-dev/protocol/sessions/work/workflow/sessionWorkflowActivityHeadlineV1';
import {
    SessionGuardStateV1StoredSchema,
    type SessionGuardNoticeStateV1,
    type SessionGuardStateV1,
} from '@happier-dev/protocol/machines/guard/sessionGuardStateV1';
import type { ExternalAgentObservationSnapshotV1 } from '@happier-dev/protocol/sessions/external/externalAgentObservationV1';
import type { PendingActivationAuthorizationV1, PendingActivationFailureDetailsV1 } from '@happier-dev/protocol/sessions/pending/pendingActivationAuthorizationV1';
import type { PrimaryTurnStatusV1, SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import type { SessionViewerProjectionV1 } from '@happier-dev/protocol/sessions/personal/viewer';
import type { SessionUsageLimitRecoveryV1 } from '@happier-dev/protocol/sessions/state/valueSchemas/usageLimitRecovery';
import { readSessionMetadataLayoutVersion } from '@/sync/engine/sessions/parsePlainSessionPayload';
import { isSessionAccessRecipient } from '@/sync/engine/sessions/normalizeSessionAccessProjection';
import { isSessionListRenderableOwnerProjection } from './sessionListRenderableSessionProjection';
import { computeHasUnreadActivity } from "@happier-dev/session-core/messages";
import type { Message } from "@happier-dev/session-core/messages";
import { deriveExternalSessionAttentionHasUnread, type ExternalSessionAttention } from '@/sync/domains/session/external/readExternalSessionAttention';
import { readExternalSessionLink, type ExternalSessionLink } from '@/sync/domains/session/external/readExternalSessionLink';
import { resolveSessionMachineId } from '@/sync/domains/session/external/resolveSessionMachineId';
import {
    deriveLatestPendingRequestObservedAtFromSession,
    derivePendingRequestFlagsFromSession,
    type TranscriptRequestStatesCache,
} from '@/sync/domains/session/pending/listPendingSessionRequests';
import {
    buildTranscriptRenderableAggregate,
    canReuseTranscriptRenderableAggregateRequestStates,
    type TranscriptRenderableAggregate,
} from './transcriptRenderableAggregate';
import { resolveLastViewedSessionSeq } from '@/sync/domains/session/readCursor/resolveLastViewedSessionSeq';
import {
    createSessionListReadableActivityAccumulator,
    foldSessionListReadableActivityMessage,
    maxReadSeq,
    normalizeReadSeq,
    type MessageReadableActivityFields,
} from './sessionListReadableActivity';
import { resolveSessionProjectGroupingKeyParts } from './sessionListProjectGroupingKeys';
import { readSessionPresentationCompletedRequests } from '../presentation/readSessionPresentationCompletedRequests';
import { readSessionPresentationAgentId } from '../presentation/readSessionPresentationAgentId';
import { resolveAgentExecutionTargetFromSessionMetadata } from '@happier-dev/agents/runtime/identity/resolveAgentIdFromSessionMetadata';
import { readSessionRequestCoverage } from '../pending/readSessionRequestCoverage';
import { buildBackendTargetKeyV2, type BackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import {
    areSessionListRenderableExternalSessionIdentitiesEqual,
    areSessionListRenderableMetadataComparisonsEqual,
    areSessionListTurnProgressValuesEqual,
    areSessionListWorkspaceLocationsEqual,
    readSessionListRenderableMetadataComparison,
    readSessionListRenderableMetadataComparisonFromRenderable,
    readSessionListRenderableMetadataComparisonFromDisplay,
    type SessionListRenderableExternalSessionIdentity,
} from './sessionListRenderableMetadataComparison';
import { deriveSessionListMeaningfulActivityAt } from './deriveSessionListActivity';
import {
    projectUiSessionRuntimeAwareness,
    resolveSessionRuntimePresenceFields,
} from '../attention/runtimePresentation';
import { readSessionOwnerMetadataView, SESSION_OWNER_METADATA_PROJECTION } from '../readSessionOwnerMetadataView';
import { decideSessionImageInputAvailability, type SessionImageInputAvailability } from '../media/sessionImageInputAvailability';
import { readSessionDisplayTitleField } from '@/sync/state/selectors';
import { selectOldestPendingRequest } from '@happier-dev/session-core/pending';
import { resolvePendingRequestAttentionReasonV1 } from '@happier-dev/protocol/sessions/personal/attention';
import { createCollectionSessionRequestIdentity, areCollectionSessionRequestIdentitiesEqual,
    type CollectionSessionRequestIdentity } from '@/components/ui/lists/collection/collectionRequestRef';
import { listPendingSessionRequests } from '@/sync/domains/session/pending/listPendingSessionRequests';
import { SESSION_LIST_DOCUMENT_ADMISSION, SESSION_LIST_OPENED_OWNER_DISPLAY, admitOpenedSessionListDisplayProjection,
    areSessionListDocumentAdmissionsEqual, hasNewerObservedSessionMetadata, readCurrentSessionListOpenedOwnerDisplay,
    type SessionListDocumentAdmission } from '../sessionDocumentAdmission';
export { SESSION_LIST_DOCUMENT_ADMISSION, areSessionListDocumentAdmissionsEqual,
    type SessionListDocumentAdmission } from '../sessionDocumentAdmission';

export { derivePendingRequestFlagsFromAgentState } from '@/sync/domains/session/pending/listPendingSessionRequests';

export interface SessionListRenderableMetadata {
    work?: import('@happier-dev/protocol/sessions/metadata/sessionDisplaySchemasV1').SessionOwnerDisplayV1['work'];
    sessionTurnProgressV1?: SessionSemanticDisplayV1['shared']['sessionTurnProgressV1'];
    sessionUsageLimitRecoveryV1?: SessionUsageLimitRecoveryV1 | SessionUsageLimitRecoveryDisplayV1 | null;
    /** Process lifecycle fact, retained for the shared status presenter. */
    lifecycleState?: string;
    lifecycleStateReason?: SessionLifecycleStateReason;
    projectId?: string | null;
    workspaceId?: string | null;
    sessionWorkspaceLocationV1?: SessionWorkspaceLocationV1 | null;
    /** Owner-private last observed branch: missing is unavailable, null is detached. */
    branch?: string | null;
    bot?: SessionBotV1;
    botFace?: SessionBotFaceV1;
    name?: string;
    summaryText?: string | null;
    /** Whether the opened document held a title. Absent when it was not opened: that is not a removal. */
    summaryTextStored?: boolean;
    path: string;
    homeDir?: string | null;
    host?: string | null;
    machineId?: string | null;
    flavor?: string | null;
    externalSessionV1?: SessionListRenderableExternalSessionIdentity | null;
    externalAgentObservationV1?: ExternalAgentObservationSnapshotV1 | null;
    /** Legacy linked-session unread inputs needed after lifecycle reconciliation. */
    externalSessionAttentionV1?: (Readonly<{ v: 1 }> & ExternalSessionAttention) | null;
    readStateV1?: {
        v: 1;
        sessionSeq: number;
        pendingActivityAt: number;
        updatedAt: number;
    } | null;
    hiddenSystemSession?: boolean;
    systemSessionKind?: 'voice_custody';
    /** The no-folder marker, carried so the one classifier (`readSessionDirectoryKind`) reads rows too. */
    sessionDirectoryV1?: Readonly<{ v: 1; kind: 'managed' }> | null;
    terminalControlServiceabilityV1?: {
        v: 1;
        state: 'servable' | 'recoverable_unservable' | 'unknown';
        observedAt: number;
        reason?: string;
    } | null;
}

export type SessionListGuardState =
    | Readonly<{ kind: 'stopping'; stopAt: number; rule: 'idle_sessions' | 'memory_guard' }>
    | Readonly<{ kind: 'stopped'; at: number; rule: 'idle_sessions' | 'memory_guard' | 'ceiling'; idleMs?: number; freedBytes?: number }>;

/**
 * The guard's word for a Session from its content-free guard presentation (plan 50 G3): a stop is
 * coming, or the guard stopped it. A configured ceiling says nothing here. One reader for the list row,
 * the composer status and the wake copy.
 */
const guardStateParseCache = new WeakMap<object, SessionListGuardState | null>();

export function readSessionListGuardState(raw: unknown): SessionListGuardState | null {
    if (raw === undefined || raw === null) return null;
    if (typeof raw === 'object') {
        const cached = guardStateParseCache.get(raw);
        if (cached !== undefined) return cached;
        const parsed = SessionGuardStateV1StoredSchema.safeParse(raw);
        const projected = parsed.success ? projectSessionListGuardState(parsed.data) : null;
        guardStateParseCache.set(raw, projected);
        return projected;
    }
    const parsed = SessionGuardStateV1StoredSchema.safeParse(raw);
    return parsed.success ? projectSessionListGuardState(parsed.data) : null;
}

export function projectSessionListGuardState(
    state: SessionGuardStateV1 | SessionGuardNoticeStateV1 | null | undefined,
): SessionListGuardState | null {
    if (state?.kind === 'stopping') return { kind: 'stopping', stopAt: state.stopAt, rule: state.rule };
    if (state?.kind === 'stopped') {
        return { kind: 'stopped', at: state.at, rule: state.rule,
            ...(state.idleMs === undefined ? {} : { idleMs: state.idleMs }),
            ...(state.freedBytes === undefined ? {} : { freedBytes: state.freedBytes }) };
    }
    return null;
}

export interface SessionListRenderableSession {
    [SESSION_LIST_DOCUMENT_ADMISSION]?: SessionListDocumentAdmission;
    [SESSION_OWNER_METADATA_PROJECTION]?: Session[typeof SESSION_OWNER_METADATA_PROJECTION];
    forkV1?: NonNullable<SessionSemanticDisplayV1['owner']>['forkV1'];
    /** Admitted canonical Agent target; memory only, never a wire or warm-cache field. */
    agentTargetKey?: BackendTargetKeyV2 | null;
    /** Owner-projected image admission for demand-only choosers across Homes. */
    imageInputAvailability?: SessionImageInputAvailability;
    /**
     * Owner-readable compact Agent roster. This is deliberately a parsed
     * projection rather than raw owner metadata so the concurrently cached,
     * Home-qualified list row remains the one safe cold-open source for Agent
     * activity when equal Session ids exist on different Homes.
     */
    agentActivityHeadline?: SessionAgentActivityHeadlineV1 | null;
    workDisplay?: SessionWorkDisplayV1 | null;
    workflowHeadline?: SessionWorkflowActivityHeadlineV1 | null;
    /** The guard's word for this row (plan 50 G3-2): a stop is coming, or the guard stopped it. */
    guardState?: SessionListGuardState | null;
    /** Memory-only owner facts for question captions, not answer admission or warm-cache authority. */
    workerQuestionHandling?: Readonly<{ answersWorkerQuestions: boolean; explicitlyStopped: boolean }> | null;
    encryptionMode?: Session["encryptionMode"];
    encryptedContentAvailability?: Session['encryptedContentAvailability'];
    /** Store-produced recipient-safe title; memory only, never metadata or a wire/cache field. */
    lockedDisplayTitle?: Session['lockedDisplayTitle'];
    id: string;
    /** Qualified memory-only source; never serialized by wire or warm-cache mappers. */
    serverId?: string;
    /** Accepted relationship remains available independently of private metadata. */
    projectKey?: string | null;
    botPausedAt?: number | null;
    seq: number;
    createdAt: number;
    updatedAt: number;
    meaningfulActivityAt?: number | null;
    active: boolean;
    activeAt: number;
    archivedAt?: number | null;
    currentStorageState?: Session['currentStorageState'];
    cloudCopyLeavesAt?: number;
    pendingVersion?: number;
    pendingCount?: number;
    pendingBlockedCount?: number;
    pendingFromOthersCount?: number;
    pendingActivationAuthorization?: PendingActivationAuthorizationV1 | null;
    pendingActivationFailureDetails?: PendingActivationFailureDetailsV1 | null;
    lastViewedSessionSeq?: number | null;
    unreadSince?: number | null;
    viewer?: SessionViewerProjectionV1;
    latestTurnId?: string | null;
    latestTurnStatus?: PrimaryTurnStatusV1 | null;
    latestTurnStatusObservedAt?: number | null;
    lifecycleStateReason?: HomeSessionLifecycleReason;
    rollbackEligibleTurnStarts?: readonly number[] | null;
    latestReadyEventSeq?: number | null;
    latestReadyEventAt?: number | null;
    lastRuntimeIssue?: SessionRuntimeIssueV1 | null;
    runtimeActivityActiveCount?: number | null;
    runtimeActivityScheduledWake?: SessionRuntimeScheduledWake;
    runtimeActivityState?: 'active' | 'idle' | 'unknown' | null;
    runtimeActivityObservedAt?: number | null;
    runtimeActivityRevision?: number | null;
    lastTurnCompletedAt?: number | null;
    /** The Session this one reports to (ORC R-03), for the list tree. */
    manager?: Session['manager'];
    origin?: Session['origin'];
    ownerAccountId?: Session['ownerAccountId'];
    workDepth?: Session['workDepth'];
    /** Direct reports, counted by the server (the lead row's sub-session chip). */
    managedSessions?: Session['managedSessions'];
    receivedRuleCount?: Session['receivedRuleCount'];
    metadataLayoutVersion?: number;
    metadataVersion: number;
    agentStateVersion: number;
    metadata: SessionListRenderableMetadata | null;
    thinking: boolean;
    thinkingAt: number;
    /** Device-observed runtime presence; absent when only durable Session facts were acquired. */
    presence?: 'online' | number;
    optimisticThinkingAt?: number | null;
    resumingAt?: number | null;
    owner?: string;
    access?: Session['access'];
    responsibleAccountId?: Session['responsibleAccountId'];
    responsibleAccount?: Session['responsibleAccount'];
    /** Audience fact the transcript authorship owner reads for the exact Home. */
    hasOtherNamedCollaborator?: Session['hasOtherNamedCollaborator'];
    accessLevel?: 'view' | 'edit' | 'admin';
    canApprovePermissions?: boolean;
    hasPendingPermissionRequests?: boolean;
    hasPendingUserActionRequests?: boolean;
    pendingRequestObservedAt?: number | null;
    /** Memory-only: a request this person's own Inbox lists for the Session, so the answer is theirs. */
    openApprovalObservedAt?: number | null;
    /** Memory-only address of the current request; no arguments, transcript or Session body. */
    currentRequestRef?: CollectionSessionRequestIdentity | null;
    /** Opened, memory-only presentation from the same request projection as the address. */
    asksTopic?: string;
    hasUnreadMessages?: boolean;
    /** Derived client operation presentation; never persisted as runtime authority. */
    archiving?: boolean;
    keepVisibleWhenInactive?: boolean;
    metadataUnavailable?: boolean;
}

export type SessionListRenderablePatchFields = Readonly<Partial<Omit<SessionListRenderableSession, 'id'>>>;

/** Compact display facts shared by scoped list rows and live-carrier captions. */
export function readSessionWorkerQuestionHandlingProjection(
    metadata: Metadata | null,
): NonNullable<SessionListRenderableSession['workerQuestionHandling']> | null {
    if (!metadata) return null;
    const stop = readSessionExplicitStopV1FromMetadata(metadata);
    return {
        answersWorkerQuestions: readSessionAnswersWorkerQuestionsV1(metadata),
        explicitlyStopped: Boolean(stop && !('status' in stop)),
    };
}

export type SessionListRenderableFieldSnapshot = Readonly<{
    active: boolean;
    createdAt: number;
    updatedAt: number;
    meaningfulActivityAt: number | null;
    activeAt: number;
    archivedAt: number | null;
    pendingVersion: number | null;
    pendingCount: number | null;
    pendingBlockedCount: number | null;
    lastViewedSessionSeq: number | null;
    metadataVersion: number;
    agentStateVersion: number;
    accessLevel: SessionListRenderableSession['accessLevel'] | null;
    canApprovePermissions: boolean | null;
    hasPendingPermissionRequests: boolean | null;
    hasPendingUserActionRequests: boolean | null;
    pendingRequestObservedAt: number | null;
    keepVisibleWhenInactive: boolean;
    metadata: ReturnType<typeof readSessionListRenderableMetadataComparisonFromRenderable>;
}>;

export type SessionListReadableActivitySummary = Readonly<{
    latestCommittedMessageSeq: number | null;
    latestCommittedMessageCreatedAt: number | null;
}>;

type SessionListRenderableStaleFieldSource = Readonly<{
    active?: boolean;
    agentState?: AgentState | null | undefined;
    pendingPermissionRequestCount?: number;
    pendingUserActionRequestCount?: number;
    pendingBlockedCount?: number;
    hasPendingPermissionRequests?: boolean;
    hasPendingUserActionRequests?: boolean;
}>;

export function summarizeSessionListReadableActivityFromMessageRecords(
    messageIds: ReadonlyArray<string> | undefined,
    messagesById: Readonly<Record<string, MessageReadableActivityFields | undefined>> | null | undefined,
    aggregate?: Pick<TranscriptRenderableAggregate, 'latestCommittedMessageSeq' | 'latestCommittedMessageCreatedAt'> | null,
): SessionListReadableActivitySummary | undefined {
    if (!Array.isArray(messageIds)) return undefined;
    if (aggregate) {
        // The store updates or invalidates this aggregate with each message change.
        // Copy primitives rather than retaining the mutable aggregate.
        return {
            latestCommittedMessageSeq: aggregate.latestCommittedMessageSeq,
            latestCommittedMessageCreatedAt: aggregate.latestCommittedMessageCreatedAt,
        };
    }

    const accumulator = createSessionListReadableActivityAccumulator();
    for (const messageId of messageIds) {
        const message = messagesById?.[messageId];
        if (!message) continue;
        foldSessionListReadableActivityMessage(accumulator, message);
    }

    return {
        latestCommittedMessageSeq: accumulator.latestCommittedMessageSeq,
        latestCommittedMessageCreatedAt: accumulator.latestCommittedMessageCreatedAt,
    };
}

function normalizeLastViewedSessionSeq(value: number | null | undefined): number | null {
    return typeof value === 'number' && Number.isFinite(value)
        ? Math.max(0, Math.trunc(value))
        : null;
}

function normalizeReadyEventAt(value: number | null | undefined): number | null {
    return typeof value === 'number' && Number.isFinite(value)
        ? value
        : null;
}

function normalizeRollbackEligibleTurnStarts(value: readonly number[] | null | undefined): readonly number[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const normalized = value
        .filter((item) => typeof item === 'number' && Number.isFinite(item))
        .map((item) => Math.max(0, Math.trunc(item)));
    return normalized.length > 0 ? normalized : undefined;
}

function areRollbackEligibleTurnStartsEqual(
    previous: readonly number[] | null | undefined,
    next: readonly number[] | null | undefined,
): boolean {
    const previousStarts = normalizeRollbackEligibleTurnStarts(previous) ?? [];
    const nextStarts = normalizeRollbackEligibleTurnStarts(next) ?? [];
    if (previousStarts.length !== nextStarts.length) return false;
    for (let index = 0; index < previousStarts.length; index += 1) {
        if (previousStarts[index] !== nextStarts[index]) return false;
    }
    return true;
}

export function areResponsibleAccountSummariesEqual(
    previous: Session['responsibleAccount'],
    next: Session['responsibleAccount'],
): boolean {
    if (previous === next) return true;
    if (previous == null || next == null) return previous === next;
    return previous.kind === next.kind
        && previous.accountId === next.accountId
        && previous.firstName === next.firstName
        && previous.lastName === next.lastName
        && previous.username === next.username
        && previous.avatarUrl === next.avatarUrl;
}

type SessionUnreadMetadata = Readonly<{
    readStateV1?: SessionListRenderableMetadata['readStateV1'];
    externalSessionV1?: unknown;
    externalSessionAttentionV1?: unknown;
}>;

function deriveSessionListRenderableExternalSessionUnread(
    metadata: SessionUnreadMetadata | null | undefined,
    admittedLinkedSession?: ExternalSessionLink | null,
): boolean | null {
    if (!(admittedLinkedSession === undefined ? readExternalSessionLink(metadata) : admittedLinkedSession)) {
        return null;
    }
    return deriveExternalSessionAttentionHasUnread(metadata);
}

export function readSessionListRenderableSourceMetadata(
    session: Pick<
        Session,
        'metadata' | 'metadataLayoutVersion' | 'ownerMetadataView' | 'accessLevel' | 'access'
    >,
    admittedLinkedSession?: ExternalSessionLink | null,
): Metadata | null {
    const metadataLayoutVersion = readSessionMetadataLayoutVersion(session.metadataLayoutVersion);
    if (metadataLayoutVersion === 0) {
        const metadata = session.metadata;
        if (!metadata) return metadata;
        const agentId = readSessionPresentationAgentId(session, admittedLinkedSession);
        return metadata.flavor === agentId ? metadata : { ...metadata, flavor: agentId };
    }
    if (metadataLayoutVersion !== 1) {
        return null;
    }
    if (isSessionAccessRecipient(session.access, session.accessLevel)) {
        const sharedMetadata = parseStoredSessionSharedMetadataCached(session.metadata);
        if (!sharedMetadata?.success) return null;
        const presentationAgentId = sharedMetadata.data.agentPresentation?.agentId;
        return {
            ...sharedMetadata.data,
            ...(presentationAgentId ? { flavor: presentationAgentId } : {}),
        } as unknown as Metadata;
    }
    const ownerMetadata = readSessionOwnerMetadataView(session);
    if (!ownerMetadata) return null;
    const sharedMetadata = parseStoredSessionSharedMetadataCached(session.metadata);
    // In layout 1 the compact row's Agent identity comes from the public presentation,
    // even when the owner's runtime configuration names a different Agent.
    return { ...ownerMetadata, flavor: sharedMetadata?.success ? sharedMetadata.data.agentPresentation?.agentId : undefined };
}

export function deriveSessionListRenderableHasUnreadMessagesFromSession(
    session: Pick<Session, 'seq' | 'metadata' | 'lastViewedSessionSeq'>
        & Partial<Pick<
            Session,
            'latestTurnStatus' | 'latestReadyEventSeq' | 'metadataLayoutVersion' | 'ownerMetadataView' | 'accessLevel' | 'access'
            | 'viewer'
        >>,
    readableActivity?: SessionListReadableActivitySummary,
    admittedMetadata?: Metadata | null,
    admittedLinkedSession?: ExternalSessionLink | null,
): boolean {
    const viewer = normalizeSessionViewerCompatibility(session);
    if (viewer.kind === 'untracked') return false;
    if (viewer.kind === 'current' && hasUnreadActivityForSessionViewer(viewer.viewer)) return true;
    const metadata = admittedMetadata === undefined ? readSessionListRenderableSourceMetadata({
        metadata: session.metadata,
        metadataLayoutVersion: session.metadataLayoutVersion,
        ownerMetadataView: session.ownerMetadataView,
        access: session.access,
        accessLevel: session.accessLevel,
    }, admittedLinkedSession) : admittedMetadata;
    const externalSessionHasUnread = deriveSessionListRenderableExternalSessionUnread(metadata, admittedLinkedSession);
    // The Home answers for what it stores. What an outside conversation got since, only the owner's own metadata says.
    if (viewer.kind === 'current') return viewer.viewer.readState.state === 'tracking' && externalSessionHasUnread === true;
    if (externalSessionHasUnread !== null) {
        return externalSessionHasUnread;
    }

    return computeHasUnreadActivity({
        sessionSeq: resolveSessionListReadableSeq(session, readableActivity),
        pendingActivityAt: 0,
        lastViewedSessionSeq: resolveLastViewedSessionSeq(session),
        lastViewedPendingActivityAt: metadata?.readStateV1?.pendingActivityAt,
    });
}

export function deriveSessionListRenderableHasUnreadMessagesFromMetadataPatch(params: Readonly<{
    viewer?: unknown;
    owner?: string;
    access?: SessionListRenderableSession['access'];
    accessLevel?: SessionListRenderableSession['accessLevel'];
    metadata: SessionUnreadMetadata | null | undefined;
    /** What the row holds when the update itself brings no metadata. */
    rowMetadata?: SessionUnreadMetadata | null;
    nextSessionSeq: number;
    nextLastViewedSessionSeq?: number | null;
    nextLatestTurnStatus?: PrimaryTurnStatusV1 | null;
    nextLatestReadyEventSeq?: number | null;
    readableActivity?: SessionListReadableActivitySummary;
    previousHasUnreadMessages?: boolean;
    previousLastViewedSessionSeq?: number | null;
    recomputeUnread?: boolean;
}>): boolean {
    const viewer = normalizeSessionViewerCompatibility(params);
    if (viewer.kind === 'current') return hasUnreadActivityForSessionViewer(viewer.viewer)
        || viewer.viewer.readState.state === 'tracking'
            && deriveSessionListRenderableExternalSessionUnread(params.metadata ?? params.rowMetadata) === true;
    if (viewer.kind === 'untracked') return false;
    if (params.metadata !== undefined) {
        const externalSessionHasUnread = deriveSessionListRenderableExternalSessionUnread(params.metadata);
        if (externalSessionHasUnread !== null) {
            return externalSessionHasUnread;
        }
    }

    if (
        params.recomputeUnread === true
        || params.metadata !== undefined
    ) {
        const readableSeq = resolveSessionListReadableSeq({
            seq: params.nextSessionSeq,
            latestTurnStatus: params.nextLatestTurnStatus,
            latestReadyEventSeq: params.nextLatestReadyEventSeq,
        }, params.readableActivity);
        const lastViewedSessionSeq = resolveLastViewedSessionSeq({
            lastViewedSessionSeq: params.nextLastViewedSessionSeq, metadata: params.metadata,
        });
        // A compact row can lack the transcript activity that proved it unread. Without
        // that evidence, keep the known unread state until the accepted read cursor advances.
        if (params.readableActivity === undefined && params.previousHasUnreadMessages === true
            && (lastViewedSessionSeq ?? 0) < params.nextSessionSeq
            && (lastViewedSessionSeq ?? 0) <= (params.previousLastViewedSessionSeq ?? 0)) return true;
        return computeHasUnreadActivity({
            sessionSeq: readableSeq,
            pendingActivityAt: 0,
            lastViewedSessionSeq,
            lastViewedPendingActivityAt: params.metadata?.readStateV1?.pendingActivityAt,
        });
    }

    return params.previousHasUnreadMessages === true;
}

function shouldPreserveSessionListRenderablePendingFlags(
    current: SessionListRenderableStaleFieldSource,
    previous: SessionListRenderableSession | undefined,
): boolean {
    return (
        current.active === true
        && current.agentState == null
        && typeof current.pendingPermissionRequestCount !== 'number'
        && typeof current.pendingUserActionRequestCount !== 'number'
        && typeof current.hasPendingPermissionRequests !== 'boolean'
        && typeof current.hasPendingUserActionRequests !== 'boolean'
        && typeof previous?.hasPendingPermissionRequests === 'boolean'
        && typeof previous?.hasPendingUserActionRequests === 'boolean'
    );
}

function shouldPreserveSessionListRenderablePendingBlockedCount(
    current: SessionListRenderableStaleFieldSource,
    previous: SessionListRenderableSession | undefined,
): boolean {
    return (
        current.active === true
        && current.agentState == null
        && typeof current.pendingBlockedCount !== 'number'
        && typeof previous?.pendingBlockedCount === 'number'
    );
}

/**
 * The input of the one row projector. `metadataUndecided` is set only by a list refresh that
 * opened no key: its Session carries no decrypted projection, so an owner view is undecided rather
 * than unavailable, and the projection the previous row holds for the same layout is kept.
 */
export type SessionListRenderableSource = Session & Readonly<{
    metadataUnavailable?: boolean;
    metadataUndecided?: true;
    [SESSION_LIST_DOCUMENT_ADMISSION]?: SessionListDocumentAdmission;
}>;

const sharedMetadataParseCache = new WeakMap<object, ReturnType<typeof SessionSharedMetadataV1Schema.safeParse>>();
const storedSharedMetadataParseCache = new WeakMap<object, ReturnType<typeof StoredSessionSharedMetadataV1Schema.safeParse>>();
const workflowHeadlineParseCache = new WeakMap<object, ReturnType<typeof SessionWorkflowActivityHeadlineV1Schema.safeParse>>();

export function parseStoredSessionSharedMetadataCached(
    metadata: unknown,
): ReturnType<typeof StoredSessionSharedMetadataV1Schema.safeParse> | null {
    if (!metadata || typeof metadata !== 'object') return null;
    const cached = storedSharedMetadataParseCache.get(metadata);
    if (cached) return cached;
    const parsed = StoredSessionSharedMetadataV1Schema.safeParse(metadata);
    storedSharedMetadataParseCache.set(metadata, parsed);
    return parsed;
}

function parseSessionSharedMetadataCached(metadata: unknown): ReturnType<typeof SessionSharedMetadataV1Schema.safeParse> | null {
    if (!metadata || typeof metadata !== 'object') return null;
    const cached = sharedMetadataParseCache.get(metadata);
    if (cached) return cached;
    const parsed = SessionSharedMetadataV1Schema.safeParse(metadata);
    sharedMetadataParseCache.set(metadata, parsed);
    return parsed;
}

function parseWorkflowHeadlineCached(
    raw: unknown,
): ReturnType<typeof SessionWorkflowActivityHeadlineV1Schema.safeParse> | null {
    if (raw == null) return null;
    if (typeof raw !== 'object') return SessionWorkflowActivityHeadlineV1Schema.safeParse(raw);
    const cached = workflowHeadlineParseCache.get(raw);
    if (cached) return cached;
    const parsed = SessionWorkflowActivityHeadlineV1Schema.safeParse(raw);
    workflowHeadlineParseCache.set(raw, parsed);
    return parsed;
}

function sameNullableJsonValue(left: unknown, right: unknown): boolean {
    const a = left ?? null;
    const b = right ?? null;
    return a === b || sameStrictJsonValue(a, b);
}

function readPreviousSessionListTitle(
    previous: SessionListRenderableSession | undefined,
    next: Pick<SessionListRenderableSession, 'id' | 'serverId' | 'encryptionMode' | 'metadataLayoutVersion'
        | 'access' | 'accessLevel' | typeof SESSION_LIST_DOCUMENT_ADMISSION>,
): string | null {
    if (!previous?.metadata || previous.metadataUnavailable === true || previous.id !== next.id
        || (next.serverId !== undefined && previous.serverId !== next.serverId)
        || (previous.encryptionMode ?? 'e2ee') !== (next.encryptionMode ?? 'e2ee')
        || readSessionMetadataLayoutVersion(previous.metadataLayoutVersion) !== readSessionMetadataLayoutVersion(next.metadataLayoutVersion)
        || !areSessionListDocumentAdmissionsEqual(previous[SESSION_LIST_DOCUMENT_ADMISSION], next[SESSION_LIST_DOCUMENT_ADMISSION])
        || isSessionAccessRecipient(previous.access, previous.accessLevel) !== isSessionAccessRecipient(next.access, next.accessLevel)) {
        return null;
    }
    return readSessionDisplayTitleField({ metadata: previous.metadata }).value;
}

function preserveSessionListRenderableTitle(
    previous: SessionListRenderableSession | undefined,
    next: SessionListRenderableSession,
): SessionListRenderableSession {
    if (!previous?.metadata || !next.metadata || next.metadata === previous.metadata || next.metadataUnavailable === true
        || readSessionDisplayTitleField({ metadata: next.metadata }).value
        || projectSessionSummaryV1(undefined, next.metadata.name)) {
        return next;
    }
    if (previous.metadata.summaryTextStored && next.metadata.summaryTextStored === false) return next;
    // Display updates can open a newer document without carrying the transcript's title.
    const title = readPreviousSessionListTitle(previous, next);
    return title === null ? next : { ...next, metadata: { ...next.metadata, summaryText: title } };
}

export function buildSessionListRenderableFromSession(
    session: SessionListRenderableSource,
    previous?: SessionListRenderableSession,
    messages?: ReadonlyArray<Message>,
    transcriptAggregate?: TranscriptRenderableAggregate | null,
    openedDisplay?: SessionSemanticDisplayV1,
): SessionListRenderableSession {
    // Single derivation path: the transcript folds live in the aggregate.
    // Hot callers (store streaming refresh) pass an incrementally-maintained
    // aggregate; cold callers pass messages and pay one full walk here.
    const completedRequests = readSessionPresentationCompletedRequests(session);
    const requestCoverage = readSessionRequestCoverage(session);
    const aggregate = (() => {
        if (transcriptAggregate && canReuseTranscriptRenderableAggregateRequestStates(transcriptAggregate, completedRequests, requestCoverage)) {
            return transcriptAggregate;
        }
        if (messages) {
            return buildTranscriptRenderableAggregate({ messages, completedRequests, requestCoverage });
        }
        return null;
    })();
    const statesCache: TranscriptRequestStatesCache = aggregate ? { states: aggregate.requestStates } : {};
    // Reuse the same admitted link as Activity and row readers. A normalized flavor can
    // clone metadata; that projection must not reopen the original link envelope.
    const identityMetadata = readSessionMetadataLayoutVersion(session.metadataLayoutVersion) === 0
        ? session.metadata : readSessionOwnerMetadataView(session);
    const admittedLinkedSession = identityMetadata ? readExternalSessionLink(identityMetadata) : null;
    const renderableSourceMetadata = readSessionListRenderableSourceMetadata(session, admittedLinkedSession);
    const ownerProjection = isSessionListRenderableOwnerProjection(session);
    const strictShared = readSessionMetadataLayoutVersion(session.metadataLayoutVersion) === 1
        ? parseSessionSharedMetadataCached(session.metadata) : null;
    const ownerWitness = session[SESSION_OWNER_METADATA_PROJECTION];
    const display = openedDisplay ?? (strictShared?.success && (!ownerProjection
        || ownerWitness?.admittedMetadataVersion === session.metadataVersion)
        ? projectSessionDisplayV1({ sharedMetadata: strictShared.data,
            ...(ownerProjection && ownerWitness ? { ownerMetadata: ownerWitness.ownerMetadata } : {}) })
        : undefined);
    const metadataUndecided = session.metadataUndecided === true;
    const layout1OwnerMetadataUnavailable =
        ownerProjection
        && !metadataUndecided
        && renderableSourceMetadata == null && display === undefined;
    let displayAdmission = session[SESSION_LIST_DOCUMENT_ADMISSION];
    let retainsCompactMetadata = false;
    if (layout1OwnerMetadataUnavailable && displayAdmission && previous?.metadata && previous.metadataUnavailable === false) {
        const previousAdmission = previous[SESSION_LIST_DOCUMENT_ADMISSION];
        const previousOwnerDisplay = readCurrentSessionListOpenedOwnerDisplay(previousAdmission);
        // A full-document lock does not revoke a separately opened compact display. Do not
        // carry a full owner view, a cached title, or a display for a different tuple.
        if (previousOwnerDisplay && previous[SESSION_OWNER_METADATA_PROJECTION] == null
            && previousOwnerDisplay.sourceMetadataVersion === session.metadataVersion
            && areSessionListDocumentAdmissionsEqual(previousAdmission, displayAdmission)
            && !hasNewerObservedSessionMetadata(session)) {
            displayAdmission = { ...displayAdmission, [SESSION_LIST_OPENED_OWNER_DISPLAY]: previousOwnerDisplay };
            if (previousAdmission?.openedMetadataVersion === session.metadataVersion) {
                displayAdmission = admitOpenedSessionListDisplayProjection(displayAdmission, session.metadataVersion);
            }
            retainsCompactMetadata = true;
        }
    }
    const preserveMetadata =
        display === undefined && !layout1OwnerMetadataUnavailable
        // A settled layout-1 lock retains only the store's safe title, not old metadata fields.
        && (readSessionMetadataLayoutVersion(session.metadataLayoutVersion) !== 1 || metadataUndecided)
        && (renderableSourceMetadata == null || (ownerProjection && metadataUndecided))
        && previous?.metadata != null
        && readSessionMetadataLayoutVersion(session.metadataLayoutVersion)
            === readSessionMetadataLayoutVersion(previous.metadataLayoutVersion);
    const preservePendingFlags = shouldPreserveSessionListRenderablePendingFlags(session, previous);
    const hasPendingEvidence = preservePendingFlags
        || (metadataUndecided && typeof previous?.hasPendingPermissionRequests === 'boolean'
            && typeof previous.hasPendingUserActionRequests === 'boolean')
        || (
            typeof session.pendingPermissionRequestCount === 'number'
            && typeof session.pendingUserActionRequestCount === 'number'
        )
        || session.agentState !== null
        || aggregate !== null;
    const pendingSession = preservePendingFlags && previous ? {
        ...session,
        pendingPermissionRequestCount: previous.hasPendingPermissionRequests ? 1 : 0,
        pendingUserActionRequestCount: previous.hasPendingUserActionRequests ? 1 : 0,
        pendingRequestObservedAt: previous.pendingRequestObservedAt ?? null,
    } : session;
    const pending = derivePendingRequestFlagsFromSession(pendingSession, messages, statesCache);
    const pendingRequestObservedAt = deriveLatestPendingRequestObservedAtFromSession(pendingSession, messages, statesCache);
    const { currentRequestRef, asksTopic } = (() => {
        // An opened display omits both request ledgers. Even a retained, current Agent-state
        // witness cannot prove that newer shared metadata has no Action confirmation.
        if (openedDisplay && metadataUndecided) return {};
        if (preservePendingFlags) return {
            currentRequestRef: pending.hasPendingPermissionRequests || pending.hasPendingUserActionRequests
                ? previous?.currentRequestRef ?? null : null,
            asksTopic: pending.hasPendingUserActionRequests ? previous?.asksTopic : undefined,
        };
        const reason = pending.hasPendingPermissionRequests ? 'permission_required'
            : pending.hasPendingUserActionRequests ? 'user_action_required' : null;
        // Reuse this derivation's held Agent/shared-action facts and transcript aggregate. Never
        // consult storage or hydrate a Session just to acquire a row's request identity.
        const requests = reason ? listPendingSessionRequests(session, messages ?? [], statesCache) : [];
        const request = selectOldestPendingRequest(requests.filter(value => resolvePendingRequestAttentionReasonV1(value) === reason));
        const question = reason === 'user_action_required' ? request : pending.hasPendingUserActionRequests
            ? selectOldestPendingRequest(requests.filter(value => resolvePendingRequestAttentionReasonV1(value) === 'user_action_required'))
            : null;
        const topic = question ? buildAgentRequestSemanticSummary({
            kind: question.kind, toolName: question.tool, toolInput: question.arguments, questionV1: question.questionV1,
        }).firstQuestionText : null;
        const identity = request ? createCollectionSessionRequestIdentity(request) : null;
        return {
            currentRequestRef: areCollectionSessionRequestIdentitiesEqual(previous?.currentRequestRef, identity)
                ? previous?.currentRequestRef ?? null : identity,
            asksTopic: topic ?? undefined,
        };
    })();
    const previousMetadata: ReturnType<typeof readSessionListRenderableMetadataComparisonFromRenderable> = previous?.metadata
        ? readSessionListRenderableMetadataComparisonFromRenderable(previous.metadata)
        : null;
    const currentMetadata = display ? readSessionListRenderableMetadataComparisonFromDisplay(display, previousMetadata)
        : readSessionListRenderableMetadataComparison(renderableSourceMetadata, previousMetadata, admittedLinkedSession);
    // An undecided Session can still carry proved owner visibility. Preserve readable
    // row details until shared content is demanded, while applying current owner identity/visibility.
    const nextMetadata = retainsCompactMetadata ? previousMetadata : preserveMetadata
        ? ownerProjection && metadataUndecided && currentMetadata && previousMetadata
            ? { ...previousMetadata, name: currentMetadata.name, hiddenSystemSession: currentMetadata.hiddenSystemSession,
                systemSessionKind: currentMetadata.systemSessionKind }
            : previousMetadata
        : currentMetadata;
    const titleFallbackMessages = aggregate
        ? (aggregate.firstUserTextMessage ? [aggregate.firstUserTextMessage] : [])
        : messages;
    const lockedDisplayTitle = display === undefined && session.metadataLayoutVersion === 1
        && session.metadata === null
        && isSessionAccessRecipient(session.access, session.accessLevel)
        ? readSessionDisplayTitleField({ lockedDisplayTitle: session.lockedDisplayTitle }).value
        : null;
    // An owner-only display is built without opening the shared document that holds the title.
    const titleDocumentOpened = !metadataUndecided || displayAdmission?.openedMetadataVersion === session.metadataVersion;
    const titleRemoved = titleDocumentOpened && previous?.metadata?.summaryTextStored === true
        && nextMetadata?.summaryTextStored === false;
    const fallbackTitle = titleRemoved ? null : readPreviousSessionListTitle(previous, session);
    const displayTitle = readSessionDisplayTitleField({ metadata: nextMetadata }, {
        messages: titleFallbackMessages,
        // A metadata-only hydration can precede the transcript. Keep the
        // already projected readable title without reviving a retired locked title.
        fallbackTitle,
    }).value;
    const summaryTextStored = titleDocumentOpened || nextMetadata === previousMetadata
        ? nextMetadata?.summaryTextStored
        : fallbackTitle !== null && displayTitle === fallbackTitle ? previous?.metadata?.summaryTextStored : undefined;
    const projectedMetadata = nextMetadata && ((displayTitle && displayTitle !== nextMetadata.summaryText)
        || summaryTextStored !== nextMetadata.summaryTextStored)
        ? { ...nextMetadata, summaryText: displayTitle ?? nextMetadata.summaryText, summaryTextStored }
        : nextMetadata;
    const readableActivity: SessionListReadableActivitySummary | undefined = aggregate
        ? {
            latestCommittedMessageSeq: aggregate.latestCommittedMessageSeq,
            latestCommittedMessageCreatedAt: aggregate.latestCommittedMessageCreatedAt,
        }
        : undefined;
    const latestCommittedMessageCreatedAt = readableActivity?.latestCommittedMessageCreatedAt ?? null;
    const latestReadyEventSeq =
        normalizeLastViewedSessionSeq(session.latestReadyEventSeq)
        ?? previous?.latestReadyEventSeq
        ?? null;
    const latestReadyEventAt =
        normalizeReadyEventAt(session.latestReadyEventAt)
        ?? previous?.latestReadyEventAt
        ?? null;
    const latestTurnStatus = session.latestTurnStatus;
    const latestTurnStatusObservedAt = session.latestTurnStatusObservedAt;
    const runtimePresence = resolveSessionRuntimePresenceFields({
        thinking: session.thinking,
        thinkingAt: session.thinkingAt,
        latestTurnStatus,
        latestTurnStatusObservedAt,
    });
    // Use the Agent activity reader rather than a whole-headline schema parse:
    // it is the protocol's forward-compatible entry filter, so one newer entry
    // cannot erase every otherwise readable row from a concurrent Home list.
    const rawAgentActivityHeadline = display ? display.owner?.sessionAgentActivityHeadlineV1 : renderableSourceMetadata?.sessionAgentActivityHeadlineV1;
    const agentActivityHeadline = rawAgentActivityHeadline == null
        ? null
        : parseSessionAgentActivityHeadlineV1(rawAgentActivityHeadline);
    const rawWorkflowHeadline = display
        ? display.owner?.sessionWorkflowActivityHeadlineV1 : renderableSourceMetadata?.sessionWorkflowActivityHeadlineV1;
    const parsedWorkflow = parseWorkflowHeadlineCached(rawWorkflowHeadline);
    const workDisplay = display ? display.owner?.workDisplay ?? null : projectSessionWorkDisplayV1(renderableSourceMetadata
        ? session.workDisplay !== undefined ? session.workDisplay : readSessionWorkStateV1FromMetadata(renderableSourceMetadata)
        : null);
    const workflowHeadline = parsedWorkflow?.success ? parsedWorkflow.data : null;
    const guardState = readSessionListGuardState(display ? display.shared.sessionGuardStateV1 : renderableSourceMetadata?.sessionGuardStateV1);
    const workerQuestionHandling = readSessionMetadataLayoutVersion(session.metadataLayoutVersion) === 0 || ownerProjection
        ? metadataUndecided || preserveMetadata
            ? previous?.workerQuestionHandling ?? null
            : readSessionWorkerQuestionHandlingProjection(readSessionOwnerMetadataView(session))
        : null;
    const agentTarget = !preserveMetadata && renderableSourceMetadata
        ? resolveAgentExecutionTargetFromSessionMetadata(renderableSourceMetadata,
            typeof renderableSourceMetadata.flavor === 'string' ? renderableSourceMetadata.flavor : null, admittedLinkedSession)
        : null;
    // A display does not contain the private recipe that can override public Agent identity.
    const previousTargetCurrent = previous?.metadataVersion === session.metadataVersion
        && areSessionListDocumentAdmissionsEqual(previous?.[SESSION_LIST_DOCUMENT_ADMISSION], session[SESSION_LIST_DOCUMENT_ADMISSION])
        && !hasNewerObservedSessionMetadata(session);
    const agentTargetKey = hasNewerObservedSessionMetadata(session)
        ? undefined
        : metadataUndecided || preserveMetadata
            ? previousTargetCurrent ? previous?.agentTargetKey : undefined
            : agentTarget ? buildBackendTargetKeyV2(agentTarget) : null;
    const next: SessionListRenderableSession = {
        ...(displayAdmission ? { [SESSION_LIST_DOCUMENT_ADMISSION]: displayAdmission } : {}),
        forkV1: display ? display.owner?.forkV1 : renderableSourceMetadata?.forkV1,
        agentTargetKey,
        imageInputAvailability: display
            ? decideSessionImageInputAvailability(display.owner)
            : metadataUndecided || preserveMetadata
                ? previous?.imageInputAvailability
                : decideSessionImageInputAvailability(readSessionOwnerMetadataView(session)),
        agentActivityHeadline: sameNullableJsonValue(previous?.agentActivityHeadline, agentActivityHeadline)
            ? previous?.agentActivityHeadline ?? null
            : agentActivityHeadline,
        workDisplay: sameNullableJsonValue(previous?.workDisplay, workDisplay) ? previous?.workDisplay ?? null : workDisplay,
        workflowHeadline: sameNullableJsonValue(previous?.workflowHeadline, workflowHeadline) ? previous?.workflowHeadline ?? null : workflowHeadline,
        guardState: sameNullableJsonValue(previous?.guardState, guardState) ? previous?.guardState ?? null : guardState,
        workerQuestionHandling:
            previous?.workerQuestionHandling?.answersWorkerQuestions === workerQuestionHandling?.answersWorkerQuestions
            && previous?.workerQuestionHandling?.explicitlyStopped === workerQuestionHandling?.explicitlyStopped
                ? previous?.workerQuestionHandling ?? null : workerQuestionHandling,
        id: session.id,
        serverId: session.serverId ?? previous?.serverId,
        projectKey: session.projectKey,
        botPausedAt: session.botPausedAt,
        seq: session.seq,
        encryptionMode: session.encryptionMode,
        // A step shell can still be resolved on open after the list read settled its owner metadata lock.
        encryptedContentAvailability: session.encryptedContentAvailability === null && !metadataUndecided
            && session.metadata === null && session[SESSION_OWNER_METADATA_PROJECTION] === null
            ? 'encrypted_content_unavailable'
            : session.encryptedContentAvailability,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        meaningfulActivityAt: deriveSessionListMeaningfulActivityAt({
            sessionMeaningfulActivityAt: session.meaningfulActivityAt,
            latestCommittedMessageCreatedAt: latestCommittedMessageCreatedAt !== null && latestReadyEventAt !== null
                ? Math.max(latestCommittedMessageCreatedAt, latestReadyEventAt)
                : latestCommittedMessageCreatedAt ?? latestReadyEventAt,
            latestPendingMessageCreatedAt: null,
            sessionCreatedAt: session.createdAt,
        }),
        active: session.active,
        activeAt: session.activeAt,
        archivedAt: session.archivedAt ?? null,
        currentStorageState: session.currentStorageState,
        cloudCopyLeavesAt: session.cloudCopyLeavesAt,
        pendingVersion: session.pendingVersion,
        pendingCount: session.pendingCount,
        pendingBlockedCount: session.pendingBlockedCount,
        pendingFromOthersCount: session.pendingFromOthersCount,
        pendingActivationAuthorization: session.pendingActivationAuthorization ?? null,
        pendingActivationFailureDetails: session.pendingActivationFailureDetails ?? null,
        lastViewedSessionSeq: normalizeLastViewedSessionSeq(session.lastViewedSessionSeq),
        viewer: session.viewer,
        latestTurnId: readSessionLatestTurnId(session),
        latestTurnStatus,
        latestTurnStatusObservedAt,
        lifecycleStateReason: session.lifecycleStateReason,
        rollbackEligibleTurnStarts: normalizeRollbackEligibleTurnStarts(session.rollbackEligibleTurnStarts),
        latestReadyEventSeq,
        latestReadyEventAt,
        lastRuntimeIssue: session.lastRuntimeIssue ?? null,
        runtimeActivityState: session.runtimeActivityState ?? 'unknown',
        runtimeActivityActiveCount: session.runtimeActivityActiveCount ?? null,
        runtimeActivityScheduledWake: session.runtimeActivityScheduledWake,
        runtimeActivityObservedAt: session.runtimeActivityObservedAt ?? null,
        runtimeActivityRevision: session.runtimeActivityRevision ?? null,
        lastTurnCompletedAt: session.lastTurnCompletedAt ?? null,
        origin: previous?.origin?.kind === session.origin?.kind && previous?.origin?.runId === session.origin?.runId
            ? previous?.origin ?? session.origin : session.origin,
        workDepth: session.workDepth,
        ownerAccountId: session.ownerAccountId,
        receivedRuleCount: session.receivedRuleCount,
        manager: readSessionManagerSessionIdV1(session) === readSessionManagerSessionIdV1(previous)
            ? previous?.manager ?? session.manager ?? null
            : session.manager ?? null,
        managedSessions: sameNullableJsonValue(previous?.managedSessions, session.managedSessions)
            ? previous?.managedSessions ?? null
            : session.managedSessions ?? null,
        metadataLayoutVersion: preserveMetadata && previous
            ? previous.metadataLayoutVersion
            : session.metadataLayoutVersion,
        metadataVersion: preserveMetadata && previous ? previous.metadataVersion : session.metadataVersion,
        agentStateVersion: preservePendingFlags && previous ? previous.agentStateVersion : session.agentStateVersion,
        lockedDisplayTitle,
        [SESSION_OWNER_METADATA_PROJECTION]: session[SESSION_OWNER_METADATA_PROJECTION] ?? null,
        metadata: previous && areSessionListRenderableMetadataComparisonsEqual(previousMetadata, projectedMetadata)
            ? previous.metadata
            : projectedMetadata,
        thinking: runtimePresence.thinking,
        thinkingAt: runtimePresence.thinkingAt,
        // Preserve omission through projection: the scoped store, rather than
        // a cached metadata source, owns the current runtime observation.
        ...(Object.prototype.hasOwnProperty.call(session, 'presence') ? { presence: session.presence } : {}),
        optimisticThinkingAt: session.optimisticThinkingAt ?? null,
        resumingAt: session.resumingAt ?? null,
        owner: session.owner,
        access: session.access,
        ...(Object.prototype.hasOwnProperty.call(session, 'responsibleAccountId')
            ? { responsibleAccountId: session.responsibleAccountId }
            : {}),
        ...(Object.prototype.hasOwnProperty.call(session, 'responsibleAccount')
            ? { responsibleAccount: session.responsibleAccount }
            : {}),
        ...(Object.prototype.hasOwnProperty.call(session, 'hasOtherNamedCollaborator')
            ? { hasOtherNamedCollaborator: session.hasOtherNamedCollaborator }
            : {}),
        accessLevel: session.accessLevel,
        canApprovePermissions: session.canApprovePermissions,
        ...(hasPendingEvidence
            ? {
                hasPendingPermissionRequests: pending.hasPendingPermissionRequests,
                hasPendingUserActionRequests: pending.hasPendingUserActionRequests,
            }
            : {}),
        pendingRequestObservedAt,
        currentRequestRef,
        asksTopic,
        hasUnreadMessages: deriveSessionListRenderableHasUnreadMessagesFromSession({
            ...session,
            latestReadyEventSeq,
        }, readableActivity, renderableSourceMetadata, admittedLinkedSession),
        // An undecided Session can carry a readable owner-only visibility view even
        // before its Session key or shared metadata is demanded.
        metadataUnavailable: ownerProjection
            ? metadataUndecided
                ? display || preserveMetadata || renderableSourceMetadata != null ? false : undefined
                : layout1OwnerMetadataUnavailable && !retainsCompactMetadata
            : !metadataUndecided && session.metadataUnavailable === true ? projectedMetadata == null : undefined,
    };

    const withPendingProjection = preserveSessionListRenderablePendingFlags(previous, next);
    return previous && areSessionListRenderablesEqual(previous, withPendingProjection) ? previous : withPendingProjection;
}

export function resolveSessionListReadableSeq(
    session: Pick<Session, 'seq'> & Partial<Pick<Session, 'latestTurnStatus' | 'latestReadyEventSeq'>>,
    readableActivity: SessionListReadableActivitySummary | undefined,
): number {
    const hasCommittedMessageAttentionProjection = readableActivity !== undefined;
    const sessionSeq = normalizeReadSeq(session.seq) ?? 0;
    let readableSeq: number | null = readableActivity?.latestCommittedMessageSeq ?? null;
    readableSeq = maxReadSeq(readableSeq, normalizeReadSeq(session.latestReadyEventSeq));

    if (!hasCommittedMessageAttentionProjection && isTerminalTurnStatus(session.latestTurnStatus)) {
        readableSeq = maxReadSeq(readableSeq, sessionSeq);
    }

    return readableSeq ?? 0;
}

function isTerminalTurnStatus(value: unknown): value is Exclude<PrimaryTurnStatusV1, 'in_progress'> {
    return value === 'completed' || value === 'cancelled' || value === 'failed';
}

function readSessionLatestTurnId(session: Session): string | null {
    const value = session.latestTurnId;
    return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

export function preserveSessionListRenderableTransientState(
    previous: SessionListRenderableSession | undefined,
    next: SessionListRenderableSession,
    options?: Readonly<{ preserveResumingAt?: boolean }>,
): SessionListRenderableSession {
    const presence = Object.prototype.hasOwnProperty.call(next, 'presence')
        ? next.presence
        : previous?.presence;
    const keepVisibleWhenInactive = previous?.keepVisibleWhenInactive === true
        ? true
        : next.keepVisibleWhenInactive;
    const resumingAt = options?.preserveResumingAt === false
        ? next.resumingAt ?? null
        : previous?.resumingAt ?? next.resumingAt ?? null;
    if (
        next.keepVisibleWhenInactive === keepVisibleWhenInactive
        && (next.resumingAt ?? null) === resumingAt
        && next.presence === presence
    ) {
        return next;
    }

    return {
        ...next,
        presence,
        keepVisibleWhenInactive,
        resumingAt,
    };
}

function preserveSessionListRenderablePendingFlags(
    previous: SessionListRenderableSession | undefined,
    next: SessionListRenderableSession,
): SessionListRenderableSession {
    if (!previous) return next;
    next = reconcileSessionRequestProjection(previous, next);
    const preserveMissingFlags = shouldPreserveSessionListRenderablePendingFlags(next, previous);
    const omittedEmptyProjection = previous.hasPendingPermissionRequests === false
        && previous.hasPendingUserActionRequests === false
        && next.hasPendingPermissionRequests === undefined
        && next.hasPendingUserActionRequests === undefined;
    if (!preserveMissingFlags && !omittedEmptyProjection) return next;
    const retainedPendingProjection = {
        ...next,
        agentStateVersion: preserveMissingFlags ? previous.agentStateVersion : next.agentStateVersion,
        hasPendingPermissionRequests: previous.hasPendingPermissionRequests,
        hasPendingUserActionRequests: previous.hasPendingUserActionRequests,
        pendingRequestObservedAt: preserveMissingFlags ? previous.pendingRequestObservedAt ?? null : next.pendingRequestObservedAt,
        currentRequestRef: preserveMissingFlags ? previous.currentRequestRef ?? null : next.currentRequestRef,
        asksTopic: preserveMissingFlags ? previous.asksTopic : next.asksTopic,
    };
    if (preserveMissingFlags) return retainedPendingProjection;
    // An unopened inactive replay can omit proved-empty flags. Retain them only
    // when the canonical comparison proves the entire row, including tuple and
    // authority, otherwise unchanged. New evidence still owns its projection.
    return areSessionListRenderablesEqual(previous, retainedPendingProjection)
        ? previous
        : next;
}

type SessionListRenderablePatchOptions = Readonly<{
    preserveUnversionedFields?: boolean;
    readableActivity?: SessionListReadableActivitySummary;
}>;

function reconcileSessionListRenderableUnread(
    previous: SessionListRenderableSession | undefined,
    incoming: SessionListRenderableSession,
    next: SessionListRenderableSession,
    options?: SessionListRenderablePatchOptions,
): SessionListRenderableSession {
    if (!previous) return next;
    const unreadInputsChanged = (left: SessionListRenderableSession, right: SessionListRenderableSession) =>
        left.metadata !== right.metadata || left.seq !== right.seq
        || (left.latestReadyEventSeq ?? null) !== (right.latestReadyEventSeq ?? null)
        || (left.latestTurnStatus ?? null) !== (right.latestTurnStatus ?? null)
        || (left.lastViewedSessionSeq ?? null) !== (right.lastViewedSessionSeq ?? null)
        || left.viewer !== right.viewer || left.owner !== right.owner
        || left.access !== right.access || left.accessLevel !== right.accessLevel;
    if (!unreadInputsChanged(incoming, next)
        && !(options?.preserveUnversionedFields && unreadInputsChanged(previous, next))) return next;
    return { ...next, hasUnreadMessages: deriveSessionListRenderableHasUnreadMessagesFromMetadataPatch({
        viewer: next.viewer, owner: next.owner, access: next.access, accessLevel: next.accessLevel,
        metadata: next.metadata, nextSessionSeq: next.seq,
        nextLastViewedSessionSeq: next.lastViewedSessionSeq,
        nextLatestTurnStatus: next.latestTurnStatus,
        nextLatestReadyEventSeq: next.latestReadyEventSeq,
        readableActivity: options?.readableActivity,
        previousHasUnreadMessages: previous.hasUnreadMessages,
        previousLastViewedSessionSeq: resolveLastViewedSessionSeq(previous), recomputeUnread: true,
    }) };
}

export function preserveSessionListRenderableStaleFields(
    previous: SessionListRenderableSession | undefined,
    next: SessionListRenderableSession,
): SessionListRenderableSession {
    // A compact refresh may observe a different key/audience before its documents open.
    // Last-known-good content cannot cross that custody boundary during store reconciliation.
    if (next[SESSION_LIST_DOCUMENT_ADMISSION]
        && !areSessionListDocumentAdmissionsEqual(previous?.[SESSION_LIST_DOCUMENT_ADMISSION], next[SESSION_LIST_DOCUMENT_ADMISSION])) {
        previous = undefined;
    }
    const incoming = next;
    next = preserveSessionListRenderableTitle(previous,
        preserveSessionListRenderablePendingFlags(previous, reconcileSessionLifecycleProjection(previous, next)));
    // A projection pass re-derives every renderable, so an unchanged session still arrives as a
    // fresh object. Handing that object on defeats identity all the way up the session list: the row
    // is rebuilt around it, then the array, then the whole list re-renders. Returning the previous
    // renderable when nothing changed is what keeps those reuse checks working.
    // `areSessionListRenderablesEqual` is the canonical full-field comparison — it already covers
    // seq, timestamps, `metadataLayoutVersion`, `metadataUnavailable` and the normalized metadata
    // comparison — so this adds no second notion of "unchanged".
    if (previous && areSessionListRenderablesEqual(previous, next)) return previous;

    const preserveMetadata =
        next.metadataUnavailable !== true
        && previous?.metadata != null
        && readSessionMetadataLayoutVersion(next.metadataLayoutVersion)
            === readSessionMetadataLayoutVersion(previous.metadataLayoutVersion)
        && (next.metadata == null || !classifySessionTupleApplyCurrentness(previous, next).metadataCurrent);
    const preserveMetadataUnavailable =
        !preserveMetadata
        && next.metadata == null
        && previous?.metadata == null
        && previous?.metadataUnavailable === true;
    const preservePendingBlockedCount = shouldPreserveSessionListRenderablePendingBlockedCount(next, previous);
    const preserveExternalSessionClassification =
        previous?.metadata?.externalSessionV1 != null
        && next.metadata != null
        && next.metadata.externalSessionV1 == null
        && readSessionMetadataLayoutVersion(previous.metadataLayoutVersion)
            === readSessionMetadataLayoutVersion(next.metadataLayoutVersion)
        && previous.metadataVersion === next.metadataVersion;
    const preserveUnread = isSessionPersonallyTrackedForViewer(next)
        && next.viewer === undefined
        && previous?.hasUnreadMessages === true
        && next.hasUnreadMessages !== true;

    if (
        previous == null
        || (
            !preserveMetadata
            && !preserveMetadataUnavailable
            && !preservePendingBlockedCount
            && !preserveExternalSessionClassification
            && !preserveUnread
        )
    ) {
        return reconcileSessionListRenderableUnread(previous, incoming, next);
    }

    const nextMetadata = preserveMetadata
        ? previous.metadata
        : preserveExternalSessionClassification
            ? {
                ...(next.metadata as SessionListRenderableMetadata),
                externalSessionV1: previous.metadata?.externalSessionV1 ?? null,
            }
            : next.metadata;

    const latestReadyEventSeq = next.latestReadyEventSeq ?? null;
    const latestReadyEventAt = next.latestReadyEventAt ?? null;
    let hasUnreadMessages = next.hasUnreadMessages;
    if (
        isSessionPersonallyTrackedForViewer(next)
        && next.viewer === undefined
        && previous.hasUnreadMessages === true
        && next.hasUnreadMessages !== true
    ) {
        hasUnreadMessages = deriveSessionListRenderableHasUnreadMessagesFromMetadataPatch({
            viewer: next.viewer, owner: next.owner, access: next.access, accessLevel: next.accessLevel,
            metadata: nextMetadata, nextSessionSeq: next.seq,
            nextLastViewedSessionSeq: next.lastViewedSessionSeq,
            nextLatestTurnStatus: next.latestTurnStatus, nextLatestReadyEventSeq: latestReadyEventSeq,
            previousHasUnreadMessages: previous.hasUnreadMessages,
            previousLastViewedSessionSeq: resolveLastViewedSessionSeq(previous), recomputeUnread: true,
        });
    }

    return reconcileSessionListRenderableUnread(previous, incoming, {
        ...next,
        imageInputAvailability: preserveMetadata ? previous.imageInputAvailability : next.imageInputAvailability,
        agentTargetKey: preserveMetadata && previous.metadataVersion >= next.metadataVersion
            && areSessionListDocumentAdmissionsEqual(previous[SESSION_LIST_DOCUMENT_ADMISSION], next[SESSION_LIST_DOCUMENT_ADMISSION])
            && !hasNewerObservedSessionMetadata({ ...next, metadataVersion: previous.metadataVersion,
                metadataLayoutVersion: previous.metadataLayoutVersion })
            ? previous.agentTargetKey : next.agentTargetKey,
        // This compact roster is derived from the same owner-metadata read as
        // the display projection. A transient unavailable read must not erase
        // a previously authenticated Home-qualified headline and make only a
        // background same-id Session appear empty.
        agentActivityHeadline: preserveMetadata
            ? previous.agentActivityHeadline ?? null
            : next.agentActivityHeadline ?? null,
        workerQuestionHandling: preserveMetadata
            && (readSessionMetadataLayoutVersion(next.metadataLayoutVersion) === 0 || isSessionListRenderableOwnerProjection(next))
                ? previous.workerQuestionHandling ?? null
                : next.workerQuestionHandling ?? null,
        latestReadyEventSeq,
        latestReadyEventAt,
        pendingBlockedCount: preservePendingBlockedCount
            ? previous.pendingBlockedCount
            : next.pendingBlockedCount,
        metadataLayoutVersion: preserveMetadata
            ? previous.metadataLayoutVersion
            : next.metadataLayoutVersion,
        metadataVersion: preserveMetadata ? previous.metadataVersion : next.metadataVersion,
        metadata: nextMetadata,
        metadataUnavailable: preserveMetadata
            ? false
            : preserveMetadataUnavailable
                ? true
                : next.metadataUnavailable,
        hasUnreadMessages,
    });
}

export function areSessionListRenderablesEqual(
    previous: SessionListRenderableSession | undefined,
    next: SessionListRenderableSession,
): boolean {
    if (!previous) return false;
    if (!areSessionListDocumentAdmissionsEqual(previous[SESSION_LIST_DOCUMENT_ADMISSION], next[SESSION_LIST_DOCUMENT_ADMISSION])) return false;
    if (previous[SESSION_LIST_DOCUMENT_ADMISSION]?.openedMetadataVersion !== next[SESSION_LIST_DOCUMENT_ADMISSION]?.openedMetadataVersion) return false;
    if (previous[SESSION_LIST_DOCUMENT_ADMISSION]?.openedAgentStateVersion !== next[SESSION_LIST_DOCUMENT_ADMISSION]?.openedAgentStateVersion) return false;
    const previousOwnerDisplay = readCurrentSessionListOpenedOwnerDisplay(previous[SESSION_LIST_DOCUMENT_ADMISSION]);
    const nextOwnerDisplay = readCurrentSessionListOpenedOwnerDisplay(next[SESSION_LIST_DOCUMENT_ADMISSION]);
    if (previousOwnerDisplay !== nextOwnerDisplay
        && (previousOwnerDisplay?.sourceMetadataVersion !== nextOwnerDisplay?.sourceMetadataVersion
            || resolveSessionMachineId(previousOwnerDisplay?.display) !== resolveSessionMachineId(nextOwnerDisplay?.display))) return false;
    if (previous[SESSION_LIST_DOCUMENT_ADMISSION]?.observedMetadataVersion !== next[SESSION_LIST_DOCUMENT_ADMISSION]?.observedMetadataVersion) return false;
    if (previous[SESSION_LIST_DOCUMENT_ADMISSION]?.observedMetadataLayoutVersion !== next[SESSION_LIST_DOCUMENT_ADMISSION]?.observedMetadataLayoutVersion) return false;
    if (previous[SESSION_LIST_DOCUMENT_ADMISSION]?.observedAgentStateVersion !== next[SESSION_LIST_DOCUMENT_ADMISSION]?.observedAgentStateVersion) return false;
    if ((previous[SESSION_OWNER_METADATA_PROJECTION] ?? null) !== (next[SESSION_OWNER_METADATA_PROJECTION] ?? null)) return false;
    if (!sameNullableJsonValue(previous.viewer, next.viewer)) return false;
    if (previous.encryptionMode !== next.encryptionMode) return false;
    if (previous.encryptedContentAvailability !== next.encryptedContentAvailability) return false;
    if ((previous.lockedDisplayTitle ?? null) !== (next.lockedDisplayTitle ?? null)) return false;
    if (previous.agentTargetKey !== next.agentTargetKey) return false;
    if (previous.imageInputAvailability !== next.imageInputAvailability) return false;
    if (!sameNullableJsonValue(previous.forkV1, next.forkV1)) return false;
    if (!sameNullableJsonValue(previous.workDisplay, next.workDisplay)) return false;
    if (!sameNullableJsonValue(previous.workflowHeadline, next.workflowHeadline)) return false;
    if (!sameNullableJsonValue(previous.guardState, next.guardState)) return false;
    if (previous.workerQuestionHandling?.answersWorkerQuestions !== next.workerQuestionHandling?.answersWorkerQuestions
        || previous.workerQuestionHandling?.explicitlyStopped !== next.workerQuestionHandling?.explicitlyStopped) return false;
    const previousMetadata = readSessionListRenderableMetadataComparisonFromRenderable(previous.metadata);
    const nextMetadata = readSessionListRenderableMetadataComparisonFromRenderable(next.metadata);

    return previous.id === next.id
        && previous.serverId === next.serverId
        && (previous.projectKey ?? null) === (next.projectKey ?? null)
        && (previous.botPausedAt ?? null) === (next.botPausedAt ?? null)
        && sameNullableJsonValue(previous.agentActivityHeadline, next.agentActivityHeadline)
        && previous.seq === next.seq
        && previous.createdAt === next.createdAt
        && previous.updatedAt === next.updatedAt
        && (previous.meaningfulActivityAt ?? null) === (next.meaningfulActivityAt ?? null)
        && previous.active === next.active
        && previous.activeAt === next.activeAt
        && (previous.archivedAt ?? null) === (next.archivedAt ?? null)
        && previous.currentStorageState === next.currentStorageState
        && previous.cloudCopyLeavesAt === next.cloudCopyLeavesAt
        && (previous.pendingVersion ?? null) === (next.pendingVersion ?? null)
        && (previous.pendingCount ?? null) === (next.pendingCount ?? null)
        && (previous.pendingBlockedCount ?? null) === (next.pendingBlockedCount ?? null)
        && previous.pendingFromOthersCount === next.pendingFromOthersCount
        && sameNullableJsonValue(previous.pendingActivationAuthorization, next.pendingActivationAuthorization)
        && sameNullableJsonValue(previous.pendingActivationFailureDetails, next.pendingActivationFailureDetails)
        && (previous.lastViewedSessionSeq ?? null) === (next.lastViewedSessionSeq ?? null)
        && (previous.latestTurnId ?? null) === (next.latestTurnId ?? null)
        && (previous.latestTurnStatus ?? null) === (next.latestTurnStatus ?? null)
        && (previous.latestTurnStatusObservedAt ?? null) === (next.latestTurnStatusObservedAt ?? null)
        && previous.lifecycleStateReason === next.lifecycleStateReason
        && areRollbackEligibleTurnStartsEqual(previous.rollbackEligibleTurnStarts, next.rollbackEligibleTurnStarts)
        && (previous.latestReadyEventSeq ?? null) === (next.latestReadyEventSeq ?? null)
        && (previous.latestReadyEventAt ?? null) === (next.latestReadyEventAt ?? null)
        && sameNullableJsonValue(previous.lastRuntimeIssue, next.lastRuntimeIssue)
        && (previous.runtimeActivityState ?? null) === (next.runtimeActivityState ?? null)
        && (previous.runtimeActivityActiveCount ?? null) === (next.runtimeActivityActiveCount ?? null)
        && sessionRuntimeScheduledWakesEqual(previous.runtimeActivityScheduledWake, next.runtimeActivityScheduledWake)
        && (previous.runtimeActivityObservedAt ?? null) === (next.runtimeActivityObservedAt ?? null)
        && (previous.runtimeActivityRevision ?? null) === (next.runtimeActivityRevision ?? null)
        && (previous.lastTurnCompletedAt ?? null) === (next.lastTurnCompletedAt ?? null)
        && readSessionManagerSessionIdV1(previous) === readSessionManagerSessionIdV1(next)
        && previous.origin?.kind === next.origin?.kind
        && previous.origin?.runId === next.origin?.runId
        && previous.workDepth === next.workDepth
        && previous.ownerAccountId === next.ownerAccountId
        && previous.receivedRuleCount === next.receivedRuleCount
        && sameNullableJsonValue(previous.managedSessions, next.managedSessions)
        && readSessionMetadataLayoutVersion(previous.metadataLayoutVersion)
            === readSessionMetadataLayoutVersion(next.metadataLayoutVersion)
        && previous.metadataVersion === next.metadataVersion
        && previous.agentStateVersion === next.agentStateVersion
        && previous.thinking === next.thinking
        && previous.thinkingAt === next.thinkingAt
        && previous.presence === next.presence
        && (previous.optimisticThinkingAt ?? null) === (next.optimisticThinkingAt ?? null)
        && (previous.resumingAt ?? null) === (next.resumingAt ?? null)
        && (previous.owner ?? null) === (next.owner ?? null)
        && sameNullableJsonValue(previous.access, next.access)
        && previous.responsibleAccountId === next.responsibleAccountId
        && areResponsibleAccountSummariesEqual(previous.responsibleAccount, next.responsibleAccount)
        && previous.hasOtherNamedCollaborator === next.hasOtherNamedCollaborator
        && (previous.accessLevel ?? null) === (next.accessLevel ?? null)
        && (previous.canApprovePermissions ?? null) === (next.canApprovePermissions ?? null)
        && (previous.hasPendingPermissionRequests ?? null) === (next.hasPendingPermissionRequests ?? null)
        && (previous.hasPendingUserActionRequests ?? null) === (next.hasPendingUserActionRequests ?? null)
        && (previous.pendingRequestObservedAt ?? null) === (next.pendingRequestObservedAt ?? null)
        && areCollectionSessionRequestIdentitiesEqual(previous.currentRequestRef, next.currentRequestRef)
        && previous.asksTopic === next.asksTopic
        && (previous.hasUnreadMessages === true) === (next.hasUnreadMessages === true)
        && (previous.keepVisibleWhenInactive === true) === (next.keepVisibleWhenInactive === true)
        && (previous.metadataUnavailable === true) === (next.metadataUnavailable === true)
        && areSessionListRenderableMetadataComparisonsEqual(previousMetadata, nextMetadata);
}

// Versioned facts reach their canonical merge owners even when the envelope is stale.
// Viewer/access and other ordinary fields continue to follow envelope ordering.
const metadataProjectionFields = ['agentActivityHeadline', 'encryptedContentAvailability', 'imageInputAvailability'] as const;
const independentlyOrderedSessionListFields = new Set<PropertyKey>([
    ...sessionLifecycleProjectionFields, ...sessionTupleProjectionFields, SESSION_LIST_DOCUMENT_ADMISSION,
]);

export function applySessionListRenderablePatch(
    renderable: SessionListRenderableSession,
    patch: SessionListRenderablePatchFields,
    options?: SessionListRenderablePatchOptions,
): SessionListRenderableSession {
    const incoming = { ...renderable, ...patch, id: renderable.id };
    const metadataCurrent = classifySessionTupleApplyCurrentness(renderable, incoming).metadataCurrent;
    // These compact facts come from the same opened metadata as the display. Their acceptance
    // follows that tuple, rather than the unrelated enclosing update's timestamp.
    if (!metadataCurrent) {
        for (const key of metadataProjectionFields) incoming[key] = renderable[key] as never;
    }
    if (options?.preserveUnversionedFields) {
        for (const key of Reflect.ownKeys(incoming) as Array<keyof SessionListRenderableSession>) {
            if (!independentlyOrderedSessionListFields.has(key)
                && !(metadataCurrent && patch.metadata !== undefined
                    && metadataProjectionFields.some(field => field === key))) {
                incoming[key] = renderable[key] as never;
            }
        }
    }
    const reconciled = preserveSessionListRenderablePendingFlags(renderable, reconcileSessionLifecycleProjection(
        renderable, reconcileSessionTupleProjection(renderable, incoming),
    ));
    const next = preserveSessionListRenderableTitle(renderable, reconciled);
    return reconcileSessionListRenderableUnread(renderable, incoming, {
        ...next,
        lockedDisplayTitle: readSessionMetadataLayoutVersion(next.metadataLayoutVersion) === 1
            && next.metadata === null
            && isSessionAccessRecipient(next.access, next.accessLevel)
            ? readSessionDisplayTitleField({ lockedDisplayTitle: next.lockedDisplayTitle }).value
            : null,
    }, options);
}

export function isSessionListRenderablePatchNoop(
    renderable: SessionListRenderableSession,
    patch: SessionListRenderablePatchFields,
): boolean {
    return areSessionListRenderablesEqual(
        renderable,
        applySessionListRenderablePatch(renderable, patch),
    );
}

export function didSessionListRenderableStructuralFieldsChange(
    previous: SessionListRenderableSession | undefined,
    next: SessionListRenderableSession,
): boolean {
    if (!previous) return true;
    if ((previous.projectKey ?? null) !== (next.projectKey ?? null)) return true;
    if ((previous.botPausedAt ?? null) !== (next.botPausedAt ?? null)) return true;
    if (previous.active !== next.active) return true;
    if (previous.createdAt !== next.createdAt) return true;
    if ((previous.archivedAt ?? null) !== (next.archivedAt ?? null)) return true;
    if (previous.currentStorageState !== next.currentStorageState || previous.cloudCopyLeavesAt !== next.cloudCopyLeavesAt) return true;
    if ((previous.keepVisibleWhenInactive === true) !== (next.keepVisibleWhenInactive === true)) return true;

    const prevMeta = previous.metadata;
    const nextMeta = next.metadata;
    if (String(prevMeta?.machineId ?? '') !== String(nextMeta?.machineId ?? '')) return true;
    if (String(prevMeta?.path ?? '') !== String(nextMeta?.path ?? '')) return true;
    if (!areSessionListWorkspaceLocationsEqual(prevMeta?.sessionWorkspaceLocationV1, nextMeta?.sessionWorkspaceLocationV1)) return true;
    if (String(prevMeta?.homeDir ?? '') !== String(nextMeta?.homeDir ?? '')) return true;
    if (!areSessionListRenderableExternalSessionIdentitiesEqual(
        prevMeta?.externalSessionV1,
        nextMeta?.externalSessionV1,
    )) return true;
    if ((prevMeta?.hiddenSystemSession === true) !== (nextMeta?.hiddenSystemSession === true)) return true;
    if (readSessionDirectoryKind(prevMeta) !== readSessionDirectoryKind(nextMeta)) return true;

    return false;
}

export function didSessionListRenderableProjectGroupingFieldsChange(
    previous: SessionListRenderableSession | undefined,
    next: SessionListRenderableSession,
): boolean {
    if (!previous) return true;
    if ((previous.projectKey ?? null) !== (next.projectKey ?? null)) return true;
    if ((previous.botPausedAt ?? null) !== (next.botPausedAt ?? null)) return true;
    if ((previous.metadata?.workspaceId ?? null) !== (next.metadata?.workspaceId ?? null)
        || (previous.metadata?.projectId ?? null) !== (next.metadata?.projectId ?? null)) return true;
    if (!areSessionListWorkspaceLocationsEqual(previous.metadata?.sessionWorkspaceLocationV1, next.metadata?.sessionWorkspaceLocationV1)) return true;
    const prevMeta = previous.metadata;
    const nextMeta = next.metadata;
    const prevParts = resolveSessionProjectGroupingKeyParts(prevMeta ?? null);
    const nextParts = resolveSessionProjectGroupingKeyParts(nextMeta ?? null);

    if (prevParts.pathKey !== nextParts.pathKey) return true;
    if (prevParts.machineGroupId !== nextParts.machineGroupId) return true;
    if (prevParts.bucket !== nextParts.bucket) return true;

    return false;
}

function hasExplicitReachabilityTarget(session: SessionListRenderableSession): boolean {
    return String(session.metadata?.machineId ?? '').trim().length > 0
        && String(session.metadata?.path ?? '').trim().length > 0;
}

export function didSessionListRenderableReachabilityPeerFieldsChange(
    previous: SessionListRenderableSession | undefined,
    next: SessionListRenderableSession,
): boolean {
    if (!previous) return true;
    if (previous.active !== next.active) return true;
    if (
        previous.metadataVersion !== next.metadataVersion
        && (!hasExplicitReachabilityTarget(previous) || !hasExplicitReachabilityTarget(next))
    ) {
        return true;
    }

    const prevMeta = previous.metadata;
    const nextMeta = next.metadata;

    if (String(prevMeta?.machineId ?? '') !== String(nextMeta?.machineId ?? '')) return true;
    if (String(prevMeta?.host ?? '') !== String(nextMeta?.host ?? '')) return true;
    if (String(prevMeta?.path ?? '') !== String(nextMeta?.path ?? '')) return true;
    if (String(prevMeta?.homeDir ?? '') !== String(nextMeta?.homeDir ?? '')) return true;

    return false;
}

export function didSessionListRenderableWarmCacheFieldsChange(
    previous: SessionListRenderableSession | undefined,
    next: SessionListRenderableSession,
): boolean {
    if (!previous) return true;
    if ((previous.projectKey ?? null) !== (next.projectKey ?? null)) return true;
    if ((previous.botPausedAt ?? null) !== (next.botPausedAt ?? null)) return true;
    if (previous.updatedAt !== next.updatedAt) return true;
    if ((previous.meaningfulActivityAt ?? null) !== (next.meaningfulActivityAt ?? null)) return true;
    if (previous.createdAt !== next.createdAt) return true;
    if (previous.active !== next.active) return true;
    // Heartbeat freshness stays live without invalidating the persisted content projection.
    // The next content/state change still saves the latest activeAt with the row.
    if ((previous.archivedAt ?? null) !== (next.archivedAt ?? null)) return true;
    if (previous.currentStorageState !== next.currentStorageState) return true;
    if ((previous.pendingCount ?? null) !== (next.pendingCount ?? null)) return true;
    if ((previous.pendingBlockedCount ?? null) !== (next.pendingBlockedCount ?? null)) return true;
    if (previous.pendingFromOthersCount !== next.pendingFromOthersCount) return true;
    if ((previous.pendingVersion ?? null) !== (next.pendingVersion ?? null)) return true;
    if (!sameNullableJsonValue(previous.pendingActivationAuthorization, next.pendingActivationAuthorization)) return true;
    if (!sameNullableJsonValue(previous.pendingActivationFailureDetails, next.pendingActivationFailureDetails)) return true;
    if ((previous.latestTurnId ?? null) !== (next.latestTurnId ?? null)) return true;
    if ((previous.runtimeActivityState ?? null) !== (next.runtimeActivityState ?? null)) return true;
    if ((previous.runtimeActivityActiveCount ?? null) !== (next.runtimeActivityActiveCount ?? null)) return true;
    if (!sessionRuntimeScheduledWakesEqual(previous.runtimeActivityScheduledWake, next.runtimeActivityScheduledWake)) return true;
    if ((previous.runtimeActivityObservedAt ?? null) !== (next.runtimeActivityObservedAt ?? null)) return true;
    if ((previous.runtimeActivityRevision ?? null) !== (next.runtimeActivityRevision ?? null)) return true;
    if ((previous.latestReadyEventSeq ?? null) !== (next.latestReadyEventSeq ?? null)) return true;
    if ((previous.latestReadyEventAt ?? null) !== (next.latestReadyEventAt ?? null)) return true;
    if (!areRollbackEligibleTurnStartsEqual(previous.rollbackEligibleTurnStarts, next.rollbackEligibleTurnStarts)) return true;
    if (!sameNullableJsonValue(previous.access, next.access)) return true;
    if (previous.responsibleAccountId !== next.responsibleAccountId) return true;
    if (!areResponsibleAccountSummariesEqual(previous.responsibleAccount, next.responsibleAccount)) return true;
    if (previous.hasOtherNamedCollaborator !== next.hasOtherNamedCollaborator) return true;
    if ((previous.accessLevel ?? null) !== (next.accessLevel ?? null)) return true;
    if ((previous.canApprovePermissions ?? null) !== (next.canApprovePermissions ?? null)) return true;
    if (readSessionMetadataLayoutVersion(previous.metadataLayoutVersion)
        !== readSessionMetadataLayoutVersion(next.metadataLayoutVersion)) return true;
    if (previous.metadataVersion !== next.metadataVersion) return true;
    if (previous.agentStateVersion !== next.agentStateVersion) return true;

    const prevMeta = previous.metadata;
    const nextMeta = next.metadata;
    if ((prevMeta?.name ?? null) !== (nextMeta?.name ?? null)) return true;
    if ((prevMeta?.summaryText ?? null) !== (nextMeta?.summaryText ?? null)) return true;
    if (!areSessionListTurnProgressValuesEqual(prevMeta?.sessionTurnProgressV1, nextMeta?.sessionTurnProgressV1)) return true;
    if ((prevMeta?.bot?.kind ?? null) !== (nextMeta?.bot?.kind ?? null)) return true;
    if (!areSessionBotFacesEqual(prevMeta?.botFace, nextMeta?.botFace)) return true;
    if (String(prevMeta?.path ?? '') !== String(nextMeta?.path ?? '')) return true;
    if ((prevMeta?.homeDir ?? null) !== (nextMeta?.homeDir ?? null)) return true;
    if ((prevMeta?.host ?? null) !== (nextMeta?.host ?? null)) return true;
    if ((prevMeta?.machineId ?? null) !== (nextMeta?.machineId ?? null)) return true;
    if ((prevMeta?.flavor ?? null) !== (nextMeta?.flavor ?? null)) return true;
    if ((prevMeta?.hiddenSystemSession === true) !== (nextMeta?.hiddenSystemSession === true)) return true;
    if (readSessionDirectoryKind(prevMeta) !== readSessionDirectoryKind(nextMeta)) return true;
    if (!areSessionListRenderableExternalSessionIdentitiesEqual(
        prevMeta?.externalSessionV1,
        nextMeta?.externalSessionV1,
    )) return true;

    if ((previous.hasPendingPermissionRequests ?? null) !== (next.hasPendingPermissionRequests ?? null)) return true;
    if ((previous.hasPendingUserActionRequests ?? null) !== (next.hasPendingUserActionRequests ?? null)) return true;
    if ((previous.pendingRequestObservedAt ?? null) !== (next.pendingRequestObservedAt ?? null)) return true;

    return false;
}

export function isSessionListRenderableWarmCacheProgressOnlyChange(
    previous: SessionListRenderableSession | undefined,
    next: SessionListRenderableSession,
): boolean {
    if (!previous) return false;
    if ((previous.projectKey ?? null) !== (next.projectKey ?? null)) return false;
    if ((previous.botPausedAt ?? null) !== (next.botPausedAt ?? null)) return false;
    if (!sameNullableJsonValue(previous.viewer, next.viewer)) return false;
    if (previous.active !== true || next.active !== true) return false;
    if (previous.active !== next.active) return false;
    if (previous.createdAt !== next.createdAt) return false;
    if (previous.presence !== next.presence) return false;
    if (previous.thinking !== next.thinking) return false;
    if ((previous.archivedAt ?? null) !== (next.archivedAt ?? null)) return false;
    if (previous.currentStorageState !== next.currentStorageState || previous.cloudCopyLeavesAt !== next.cloudCopyLeavesAt) return false;
    if ((previous.pendingCount ?? null) !== (next.pendingCount ?? null)) return false;
    if ((previous.pendingBlockedCount ?? null) !== (next.pendingBlockedCount ?? null)) return false;
    if (previous.pendingFromOthersCount !== next.pendingFromOthersCount) return false;
    if ((previous.pendingVersion ?? null) !== (next.pendingVersion ?? null)) return false;
    if (!sameNullableJsonValue(previous.pendingActivationAuthorization, next.pendingActivationAuthorization)) return false;
    if (!sameNullableJsonValue(previous.pendingActivationFailureDetails, next.pendingActivationFailureDetails)) return false;
    if ((previous.lastViewedSessionSeq ?? null) !== (next.lastViewedSessionSeq ?? null)) return false;
    if ((previous.latestTurnId ?? null) !== (next.latestTurnId ?? null)) return false;
    if ((previous.latestTurnStatus ?? null) !== (next.latestTurnStatus ?? null)) return false;
    if ((previous.latestTurnStatusObservedAt ?? null) !== (next.latestTurnStatusObservedAt ?? null)) return false;
    if (previous.lifecycleStateReason !== next.lifecycleStateReason) return false;
    if ((previous.lastRuntimeIssue ?? null) !== (next.lastRuntimeIssue ?? null)) return false;
    if ((previous.runtimeActivityState ?? null) !== (next.runtimeActivityState ?? null)) return false;
    if ((previous.runtimeActivityActiveCount ?? null) !== (next.runtimeActivityActiveCount ?? null)) return false;
    if (!sessionRuntimeScheduledWakesEqual(previous.runtimeActivityScheduledWake, next.runtimeActivityScheduledWake)) return false;
    if ((previous.runtimeActivityObservedAt ?? null) !== (next.runtimeActivityObservedAt ?? null)) return false;
    if ((previous.runtimeActivityRevision ?? null) !== (next.runtimeActivityRevision ?? null)) return false;
    if (!areRollbackEligibleTurnStartsEqual(previous.rollbackEligibleTurnStarts, next.rollbackEligibleTurnStarts)) return false;
    if ((previous.latestReadyEventSeq ?? null) !== (next.latestReadyEventSeq ?? null)) return false;
    if ((previous.latestReadyEventAt ?? null) !== (next.latestReadyEventAt ?? null)) return false;
    if (readSessionMetadataLayoutVersion(previous.metadataLayoutVersion)
        !== readSessionMetadataLayoutVersion(next.metadataLayoutVersion)) return false;
    if (previous.metadataVersion !== next.metadataVersion) return false;
    if (previous.agentStateVersion !== next.agentStateVersion) return false;
    if (!sameNullableJsonValue(previous.access, next.access)) return false;
    if (previous.responsibleAccountId !== next.responsibleAccountId) return false;
    if (!areResponsibleAccountSummariesEqual(previous.responsibleAccount, next.responsibleAccount)) return false;
    if (previous.hasOtherNamedCollaborator !== next.hasOtherNamedCollaborator) return false;
    if ((previous.accessLevel ?? null) !== (next.accessLevel ?? null)) return false;
    if ((previous.canApprovePermissions ?? null) !== (next.canApprovePermissions ?? null)) return false;
    if ((previous.hasPendingPermissionRequests ?? null) !== (next.hasPendingPermissionRequests ?? null)) return false;
    if ((previous.hasPendingUserActionRequests ?? null) !== (next.hasPendingUserActionRequests ?? null)) return false;
    if ((previous.pendingRequestObservedAt ?? null) !== (next.pendingRequestObservedAt ?? null)) return false;
    if ((previous.hasUnreadMessages === true) !== (next.hasUnreadMessages === true)) return false;
    if ((previous.keepVisibleWhenInactive === true) !== (next.keepVisibleWhenInactive === true)) return false;
    if ((previous.metadataUnavailable === true) !== (next.metadataUnavailable === true)) return false;
    if (previous.encryptionMode !== next.encryptionMode) return false;
    if (previous.encryptedContentAvailability !== next.encryptedContentAvailability) return false;
    if ((previous.lockedDisplayTitle ?? null) !== (next.lockedDisplayTitle ?? null)) return false;
    if (!sameNullableJsonValue(previous.agentActivityHeadline, next.agentActivityHeadline)) return false;
    if (!sameNullableJsonValue(previous.forkV1, next.forkV1)) return false;
    if (previous.workDisplay !== next.workDisplay) return false;
    if (previous.asksTopic !== next.asksTopic) return false;
    if (previous.workflowHeadline !== next.workflowHeadline) return false;
    if (!sameNullableJsonValue(previous.guardState, next.guardState)) return false;
    if (!areSessionListRenderableMetadataComparisonsEqual(
        readSessionListRenderableMetadataComparisonFromRenderable(previous.metadata),
        readSessionListRenderableMetadataComparisonFromRenderable(next.metadata),
    )) {
        return false;
    }

    return previous.seq !== next.seq
        || previous.updatedAt !== next.updatedAt
        || (previous.meaningfulActivityAt ?? null) !== (next.meaningfulActivityAt ?? null)
        || previous.activeAt !== next.activeAt;
}
