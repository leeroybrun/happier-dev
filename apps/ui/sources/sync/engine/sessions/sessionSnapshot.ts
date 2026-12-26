import { buildHydratedSessionFromRowState, normalizeAccessLevel, normalizePlainSessionRow, normalizeSessionListSeq } from '@/sync/domains/session/normalizePlainSessionRow';
import { normalizeSessionAccessProjection, readSessionAccessRole } from './normalizeSessionAccessProjection';
import { fireAndForget } from '@/utils/system/fireAndForget';
import type { SessionSnapshotObservation } from './snapshotMembership';
import { projectComposerOptionsInputV1 } from '@happier-dev/protocol/embed/embedSessionOptionsV1';
import {
    captureSessionListRetirementFence,
    wasSessionRetiredSinceFence,
} from '@/sync/store/domains/sessions';
import { isSessionEncryptionModeAllowedByClientRequirement, type ClientEncryptionRequirement } from '@happier-dev/protocol/encryption/clientEncryptionRequirement';
import { admitReportedSessionMode } from '@happier-dev/sync-client';
import type { AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol/account/encryptionMode';
import type { AccountEncryptionIdentity } from '@happier-dev/sync-client';
import type { V2SessionListResponse, V2SessionRecord } from '@happier-dev/protocol/sessions/control/contract';
import type { SessionListQueryResponseV1 } from '@happier-dev/protocol/sessions/listing/response';
import { matchSessionListStartedByV1, readSessionListStartedByV1, type SessionListFilterV1 } from '@happier-dev/protocol/sessions/listFilter/sessionListFilterV1';

import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import { resolveSessionListDocumentAdmissionScopes as resolveDocumentAdmissionScope,
    type SessionListDocumentAdmissionScopes,
    admitOpenedSessionListDisplayMetadata, admitOpenedSessionListAgentState, mergeSessionListDocumentObservations,
    hasCurrentSessionListDisplayMetadata } from '@/sync/domains/session/sessionDocumentAdmission';
import { readSessionDetailAccessProjectionVersion } from '@/sync/api/session/sessionDetailAccessProjection';
import type { AgentStateOpenResult } from '@/sync/encryption/sessionEncryption';
import { readSessionParts, SessionPartsHttpError, SessionPartsInvalidResponseError } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionBatchForAuthority';
import type { CapturedServerReadTransport } from '@/sync/runtime/orchestration/serverScopedRpc/capturedServerReadTransport';
import { serverFetch } from '@/sync/http/client';
import { bindAccountEncryptionObservation, readAccountEncryptionObservationBinding } from '@/sync/http/accountEncryptionObservationBinding';
import { AccountEncryptionCurrentnessReadinessError, fetchAccountEncryptionIdentity } from '@/sync/api/account/apiAccountEncryptionMode';
import {
    deriveSessionContentAvailability,
    isSessionContentReadable,
    readSessionContentAvailability,
    type RecipientEncryptionReadiness,
    type SessionContentAvailability,
} from '@/sync/domains/session/encryptedContentAvailability';
import type { Session } from '@/sync/domains/state/storageTypes';
import { reportNewAgentRequestsFromSessionTransition } from '@/voice/context/reportNewAgentRequestsFromSessionTransition';
import { classifySessionTupleApplyCurrentness } from '@/sync/domains/session/sessionTupleApplyCurrentness';
import { readSessionFullPublicationUpdatedAt, type SessionPublicationSource } from '@/sync/domains/session/sessionRuntimeObservation';
import { runTasksWithLimit } from '@/sync/runtime/orchestration/runTasksWithLimit';
import { syncPerformanceTelemetry } from '@/sync/runtime/syncPerformanceTelemetry';
import type {
    SessionListRenderableSession,
    SessionListRenderableSource,
} from '@/sync/domains/session/listing/sessionListRenderable';
import {
    buildSessionListRenderableFromSession,
    parseStoredSessionSharedMetadataCached,
    applySessionListRenderablePatch,
    preserveSessionListRenderableStaleFields,
    SESSION_LIST_DOCUMENT_ADMISSION,
    type SessionListDocumentAdmission,
    areSessionListDocumentAdmissionsEqual,
} from '@/sync/domains/session/listing/sessionListRenderable';
import { areCollectionSessionRequestIdentitiesEqual } from '@/components/ui/lists/collection/collectionRequestRef';
import type { SessionListCacheEntryV1 } from '@/sync/domains/state/warmCachePersistence';
import { buildSessionListRenderableFromCacheEntry, readSessionListWarmCacheDisplay } from '@/sync/domains/state/warmCacheAdapters';
import {
    createSessionDataKeyHydrationPlan,
    hydrateSessionDataKeys,
    readSessionDataKeyCredentialKind,
    type SessionDataKeyHydrationEncryption,
    type SessionDataKeyHydrationState,
} from '@/sync/encryption/sessionDataKeyHydration';
import type {
    EncryptionGenerationScope,
    EncryptionScopeInput,
    SessionEncryptionScopeInput,
} from '@/sync/encryption/encryption';

import {
    parseDecryptedSessionMetadata,
    parsePlainSessionAgentState,
    parsePlainSessionAgentStateResult,
    parsePlainSessionMetadata,
    readSessionMetadataLayoutVersion,
} from './parsePlainSessionPayload';
import {
    DEFAULT_SESSION_LIST_PATH,
    fetchSessionListPageCompat,
    type SessionListPageCompat,
    type SessionListPageSource,
} from './sessionHttpCompat';
import {
    bindHttpConditionalTransportScope,
    lendHttpConditionalTransportScope,
    readHttpConditionalTransportScope,
} from '@/sync/api/httpConditionalCache';
import { throwIfAborted } from '@/utils/runtime/abortSignals';
import { orderRowsForSessionListHydration } from './sessionListHydrationPriority';
import { createHydrationApplyQueue, type HydrationApplyFlushReason } from '../hydrationApplyQueue';
import { readSessionOwnerMetadataView, SESSION_OWNER_METADATA_PROJECTION } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { readSessionListRenderableOwnerMetadataView } from '@/sync/domains/session/listing/sessionListRenderableSessionProjection';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { isUserFacingSession } from '@/sync/domains/session/listing/isUserFacingSession';
import { hasAuthoritativeSessionRouteData, isHydratedSessionCurrentForListState } from '@/sync/domains/session/hasAuthoritativeSessionRouteData';
import { readStepSessionRunId } from '@/sync/domains/session/readStepSessionRunId';
import { validateSessionDisplayProjectionV1 } from '@happier-dev/protocol/sessions';
import { createSessionListOwnerContentReader, createSessionDisplayCrypto } from '@/sync/encryption/sessionDisplayCrypto';
import type { Encryption } from '@/sync/encryption/encryption';
import { isSessionListRowVisible } from '@/sync/domains/session/sessionSurfaceVisibility';
import { resolveSessionLiveConsumption } from '@/sync/runtime/sessionLiveConsumption';
import { admitOpenedSessionListDisplayProjection, hasNewerObservedSessionMetadata, SESSION_LIST_OPENED_OWNER_DISPLAY } from '@/sync/domains/session/sessionDocumentAdmission';
import {
    buildSessionOwnerMetadataUnavailableShell,
    projectSessionLayout1LockedOwnerVisibility,
    projectSessionLayout1OwnerMetadata,
    readSessionLayout1OwnerMetadata,
    type SessionLayout1OwnerMetadataRead,
} from './readSessionLayout1OwnerProjection';

type SessionEncryption = {
    readonly historicalReadOnly?: boolean;
    decryptRaw?: (ciphertext: string) => Promise<unknown>;
    decryptAgentStateResult?: (version: number, value: string | null | undefined) => Promise<AgentStateOpenResult>;
    decryptSessionSnapshotStateResult?: (metadataVersion: number, metadata: string, agentStateVersion: number,
        agentState: string | null | undefined, options?: import('@/sync/encryption/encryptor').DecryptOptions)
        => Promise<{ metadata: import('@happier-dev/session-core/state').Metadata | null; agentState: AgentStateOpenResult }>;
    decryptAgentState: (version: number, value: string | null) => Promise<any>;
    decryptMetadata: (version: number, value: string, options?: import('@/sync/encryption/encryptor').DecryptOptions) => Promise<any>;
    decryptMetadataPayload?: (version: number, value: string, options?: import('@/sync/encryption/encryptor').DecryptOptions) => Promise<unknown | null>;
    decryptSessionSnapshotState?: (
        metadataVersion: number,
        metadata: string,
        agentStateVersion: number,
        agentState: string | null | undefined,
        options?: import('@/sync/encryption/encryptor').DecryptOptions,
    ) => Promise<{ metadata: any; agentState: any }>;
};

type SessionDataKeyEnvelopeCache = Map<string, string>;

export type SessionListEncryption = SessionDataKeyHydrationEncryption & {
    borrowAdmittedRotatedContentRoot?(fingerprint: string): Promise<Uint8Array | undefined>;
    beginSessionRecoveryHistoryRead?: Encryption['beginSessionRecoveryHistoryRead'];
    readAdmittedAccountResealHistory?: Encryption['readAdmittedAccountResealHistory'];
    initializeSessions: (
        sessionKeys: Map<string, Uint8Array | null>,
        scope?: SessionEncryptionScopeInput,
    ) => Promise<EncryptionGenerationScope | null | void>;
    removeSessionEncryption: (sessionId: string) => void;
    getSessionEncryption: (sessionId: string) => SessionEncryption | null;
};

type CompactSessionListRow = V2SessionListResponse['sessions'][number];
type SessionListRow = CompactSessionListRow | V2SessionRecord;
const SESSION_AGENT_STATE_OPEN_RESULT = Symbol('sessionAgentStateOpenResult');
type HydratedSession = Omit<Session, 'presence'> & {
    presence?: 'online' | number;
    metadataUnavailable?: boolean;
    [SESSION_LIST_DOCUMENT_ADMISSION]?: SessionListDocumentAdmission;
    [SESSION_AGENT_STATE_OPEN_RESULT]?: AgentStateOpenResult;
};

function admitOpenedSessionDocuments(row: V2SessionRecord, scope: SessionListDocumentAdmissionScopes, session: HydratedSession,
    previous?: SessionListDocumentAdmission): SessionListDocumentAdmission {
    const metadataAdmission = admitOpenedSessionListDisplayMetadata(documentAdmission(row, scope), session);
    const opened = session[SESSION_AGENT_STATE_OPEN_RESULT]?.status === 'available'
        ? admitOpenedSessionListAgentState(metadataAdmission, row.agentStateVersion ?? 0) : metadataAdmission;
    return mergeSessionListDocumentObservations(opened, previous);
}

function isCompactSessionListRow(row: SessionListRow): row is CompactSessionListRow {
    return 'documents' in row && row.documents === 'omitted';
}

function documentAdmission(row: SessionListRow, scopes: SessionListDocumentAdmissionScopes): SessionListDocumentAdmission {
    const metadataAudience = isCompactSessionListRow(row) ? row.metadataAudience
        : readSessionAccessRole(row, { allowLegacy: true }) === 'owner' ? 'owner' : 'shared';
    const metadataLayoutVersion = readSessionMetadataLayoutVersion(row.metadataLayoutVersion);
    // Only layout-1 owner content uses Account material; legacy content uses the Session key too.
    return { scope: metadataLayoutVersion === 1 ? scopes[metadataAudience] : scopes.shared,
        encryptionMode: row.encryptionMode === 'plain' ? 'plain' : 'e2ee', metadataLayoutVersion,
        observedMetadataVersion: row.metadataVersion, observedMetadataLayoutVersion: metadataLayoutVersion,
        observedAgentStateVersion: row.agentStateVersion ?? 0,
        dataEncryptionKey: row.dataEncryptionKey ?? null,
        metadataAudience };
}

/** Exact and list readers issue the same memory-only document custody witness. */
export function createSessionListDocumentAdmission(params: Readonly<{
    row: V2SessionRecord;
    serverId?: string | null;
    credentials: AuthCredentials;
    accountCurrentness?: AccountEncryptionIdentity;
}>): SessionListDocumentAdmission {
    return documentAdmission(params.row, resolveDocumentAdmissionScope(params.serverId, params.credentials, params.accountCurrentness));
}

function sameDocumentAdmission(a: SessionListDocumentAdmission | undefined, b: SessionListDocumentAdmission): boolean {
    return areSessionListDocumentAdmissionsEqual(a, b);
}
export type SessionListFetchResult = Readonly<{
    /** Operation-local full HTTP parts, not opened-document or control authority. */
    prefetchedFullSessionReads?: ReadonlyMap<string, import('./sessionById').SessionByIdPrefetchedRead>;
    sessionIds: string[];
    /** In-process admission only: retirement may commit after this promise resolves. */
    isSessionCurrent?: (sessionId: string) => boolean;
    nextCursor: string | null;
    hasNext: boolean;
    attentionNextCursor: string | null;
    attentionHasNext: boolean;
    current: boolean;
    source: 'v2' | 'v1';
    accountCurrentness?: AccountEncryptionCurrentnessResponse;
    /**
     * Historical rows the Home selected for this read but withheld from this viewer
     * until their owner migrates the Session metadata (released layout 0). Non-zero
     * means the pages were read to the end yet the corpus is not whole.
     */
    metadataUpgradeRequiredCount?: number;
    membershipUnavailableReason?: SessionListQueryResponseV1['membershipUnavailableReason'];
    /** Client selection could not decide at least one hydrated summary's membership. */
    selectionUnavailable?: boolean;
}>;
type CurrentSessionListRenderableLookup = (sessionId: string) => SessionListRenderableSession | null | undefined;
type HydratedSessionApplyBatcherStats = Readonly<{
    appliedRows: number;
    staleSkippedRows: number;
}>;
type BackgroundHydrationAttribution = {
    startedRows: number;
    completedRows: number;
    enqueuedRows: number;
    failedRows: number;
    cancelledRows: number;
    staleBeforeEnqueueRows: number;
    scheduleWaitMs: number;
    maxScheduleWaitMs: number;
    rowWorkMs: number;
    yieldMs: number;
    gateWaitMs: number;
    decryptRowMs: number;
    applyEnqueueMs: number;
    finalFlushMs: number;
};
type SessionListRenderablePatch = Readonly<{
    sessionId: string;
    patch: Readonly<Partial<Omit<SessionListRenderableSession, 'id'>>>;
}>;

// Explicit multi-page callers retain this existing continuation work bound.
// Ordinary acquisitions default to no extra attention pages; their list owner
// retains the unfinished cursor until page demand resumes it.
const DEFAULT_SESSION_LIST_ATTENTION_CONTINUATION_MAX_PAGES = 100;

function readSessionListRowAgentStateVersion(row: SessionListRow): number {
    return row.agentStateVersion ?? 0;
}

function normalizeSessionListHydrationSessionIds(values: ReadonlyArray<string> | undefined): string[] {
    if (!values) return [];
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const value of values) {
        const id = String(value ?? '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        ids.push(id);
    }
    return ids;
}

function buildSessionListInitialPath(params: {
    includeAttentionRows: boolean;
}): string | undefined {
    const query: string[] = [];
    if (params.includeAttentionRows) {
        query.push('includeAttention=true');
    }
    return query.length > 0 ? `/v2/sessions?${query.join('&')}` : undefined;
}

function isSessionListRowAttentionHydrationPriority(row: SessionListRow): boolean {
    if ((row.pendingPermissionRequestCount ?? 0) > 0 || (row.pendingUserActionRequestCount ?? 0) > 0) {
        return true;
    }
    if (row.latestTurnStatus === 'failed' && row.lastRuntimeIssue != null) {
        return true;
    }
    const latestReadyEventSeq = normalizeSessionListSeq(row.latestReadyEventSeq);
    return latestReadyEventSeq !== null
        && latestReadyEventSeq > (normalizeSessionListSeq(row.lastViewedSessionSeq) ?? 0);
}

function readSessionListRowOwnerMetadata(params: Readonly<{
    row: V2SessionRecord;
    credentials: AuthCredentials;
    accountCurrentness: AccountEncryptionIdentity | undefined;
    previousProjection?: Session[typeof SESSION_OWNER_METADATA_PROJECTION];
    ownerContentReader?: ReturnType<typeof createSessionListOwnerContentReader>;
}>): SessionLayout1OwnerMetadataRead | null {
    if (readSessionMetadataLayoutVersion(params.row.metadataLayoutVersion) !== 1) {
        return null;
    }
    return readSessionLayout1OwnerMetadata({
        access: normalizeSessionAccessProjection(params.row, { allowLegacy: true }),
        accountMode: params.accountCurrentness?.mode,
        session: params.row,
        accountCurrentness: params.accountCurrentness,
        ownerMetadataAdmission: 'stored',
        ownerMetadataEnvelope: params.row.ownerMetadata,
        credentials: params.credentials,
        previousProjection: params.previousProjection,
        readAccountMaterial: params.ownerContentReader?.readAccountMaterial,
        openAccountOwnerMetadata: params.ownerContentReader?.openAccountOwnerMetadata,
    });
}

function buildLockedHydratedSessionFromRow(
    row: V2SessionRecord,
    encryptionMode: 'e2ee' | 'plain',
    cachedEntry?: SessionListCacheEntryV1,
    serverId?: string | null,
    encryptedContentAvailability?: SessionContentAvailability,
    /** The Account opens this independently of the locked Session key; keep its proof so a later list doesn't read it again. */
    ownerMetadataRead: SessionLayout1OwnerMetadataRead | null = null,
): HydratedSession {
    return buildHydratedSessionFromRowState({
        row,
        encryptionMode,
        metadata: null,
        ownerMetadataView: projectSessionLayout1LockedOwnerVisibility(ownerMetadataRead),
        ownerMetadataProjection: ownerMetadataRead?.kind === 'owner' ? ownerMetadataRead : null,
        agentState: null,
        cachedEntry,
        serverId,
        encryptedContentAvailability,
    });
}

function buildPlainHydratedSessionFromRow(
    row: V2SessionRecord,
    credentials: AuthCredentials,
    accountCurrentness: AccountEncryptionIdentity | undefined,
    cachedEntry?: SessionListCacheEntryV1,
    serverId?: string | null,
    ownerMetadataRead: SessionLayout1OwnerMetadataRead | null = readSessionListRowOwnerMetadata({ row, credentials, accountCurrentness }),
): HydratedSession {
    return normalizePlainSessionRow(row, { cachedEntry, serverId, ownerMetadataRead });
}

function buildListOwnerMetadataUnavailableShell(
    session: HydratedSession,
    reason: Extract<SessionLayout1OwnerMetadataRead, { kind: 'unavailable' }>['reason'],
): HydratedSession {
    const shell = buildSessionOwnerMetadataUnavailableShell(session, reason);
    // The exact route read can open a step's owner facts with the Run's key.
    if (shell.encryptionMode === 'e2ee' && shell.encryptedContentAvailability === 'encrypted_content_unavailable'
        && readStepSessionRunId(shell.origin)) {
        return { ...shell, encryptedContentAvailability: null };
    }
    return shell;
}

export function buildRenderableFromRowAndCache(
    row: SessionListRow,
    credentials: AuthCredentials,
    accountCurrentness: AccountEncryptionIdentity | undefined,
    cachedEntry: SessionListCacheEntryV1 | undefined,
    existingSession?: Session | null | undefined,
    currentRenderable?: SessionListRenderableSession | null | undefined,
    admissionScope?: SessionListDocumentAdmissionScopes,
    ownerContentReader?: ReturnType<typeof createSessionListOwnerContentReader>,
    precomputedAdmission?: SessionListDocumentAdmission,
): SessionListRenderableSession {
    if (isCompactSessionListRow(row)) {
        const admission = precomputedAdmission ?? documentAdmission(row, admissionScope ?? resolveDocumentAdmissionScope(
            currentRenderable?.serverId ?? existingSession?.serverId, credentials, accountCurrentness));
        const existingAdmission = (existingSession as HydratedSession | undefined)?.[SESSION_LIST_DOCUMENT_ADMISSION];
        const existingRenderable = existingSession && sameDocumentAdmission(existingAdmission, admission)
            ? buildSessionListRenderableFromSession(existingSession, currentRenderable ?? undefined) : undefined;
        const previous = sameDocumentAdmission(currentRenderable?.[SESSION_LIST_DOCUMENT_ADMISSION], admission)
            ? currentRenderable : existingRenderable ?? readSessionListWarmCacheDisplay(cachedEntry, admission, row);
        // Omission carries no content verdict. Only an admitted same-audience projection may
        // survive this scalar refresh; a changed key or recipient cannot inherit owner fields.
        const access = normalizeSessionAccessProjection(row, { allowLegacy: true });
        const { lockedDisplayTitle: _wireLockedDisplayTitle, ...scalarRow } = row;
        const scalarSession = { ...scalarRow, serverId: previous?.serverId,
            metadata: null, agentState: null, metadataUndecided: true,
            access, accessLevel: normalizeAccessLevel(access?.level),
            canApprovePermissions: access?.capabilities.approveRuntimePermissions,
            ownerMetadataView: null, thinking: row.thinking === true, thinkingAt: row.thinkingAt ?? 0,
            lockedDisplayTitle: previous?.lockedDisplayTitle,
            metadataVersion: previous?.metadataVersion ?? 0,
            agentStateVersion: previous?.agentStateVersion ?? 0,
            encryptedContentAvailability: previous?.encryptedContentAvailability,
            presence: currentRenderable?.presence ?? previous?.presence,
            optimisticThinkingAt: currentRenderable?.optimisticThinkingAt ?? previous?.optimisticThinkingAt,
            resumingAt: currentRenderable?.resumingAt ?? previous?.resumingAt,
            [SESSION_LIST_DOCUMENT_ADMISSION]: previous
                ? mergeSessionListDocumentObservations(previous[SESSION_LIST_DOCUMENT_ADMISSION]!, admission) : admission,
        } as SessionListRenderableSource;
        const renderable = buildSessionListRenderableFromSession(scalarSession, previous ?? undefined);
        return previous ? preserveSessionListRenderableStaleFields(previous, { ...renderable,
            [SESSION_OWNER_METADATA_PROJECTION]: previous[SESSION_OWNER_METADATA_PROJECTION],
            agentTargetKey: previous.agentTargetKey,
            forkV1: previous.forkV1,
            agentActivityHeadline: previous.agentActivityHeadline,
            workDisplay: previous.workDisplay,
            workflowHeadline: previous.workflowHeadline,
            guardState: previous.guardState,
            workerQuestionHandling: previous.workerQuestionHandling,
            currentRequestRef: previous.currentRequestRef,
            asksTopic: previous.asksTopic,
        }) : renderable;
    }
    const existingSessionRenderable = existingSession
        ? buildSessionListRenderableFromSession(existingSession, currentRenderable ?? undefined)
        : undefined;
    const existingRenderable = currentRenderable ?? existingSessionRenderable;
    const cachedRenderable = cachedEntry ? buildRenderableFromCachedEntry(cachedEntry) : undefined;
    // This refresh opens no Session key, so it cannot decide what the viewer can read: the hydrated
    // Session owns that fact, else the row already applied, else the settled fact persisted with the
    // warm-cache row. Left unset, the row reads as unsettled (never readable, never blocked).
    const knownContentAvailability = existingSession?.encryptedContentAvailability
        ?? currentRenderable?.encryptedContentAvailability
        ?? cachedRenderable?.encryptedContentAvailability
        ?? undefined;
    const ownerMetadataRead = readSessionListRowOwnerMetadata({
        row,
        credentials,
        accountCurrentness,
        previousProjection: currentRenderable?.[SESSION_OWNER_METADATA_PROJECTION]
            ?? existingSession?.[SESSION_OWNER_METADATA_PROJECTION],
        ownerContentReader,
    });
    if (ownerMetadataRead?.kind === 'unavailable') {
        const lockedSession = buildSessionOwnerMetadataUnavailableShell(buildLockedHydratedSessionFromRow(
            row,
            row.encryptionMode === 'plain' ? 'plain' : 'e2ee',
            cachedEntry,
            undefined,
            knownContentAvailability,
        ), ownerMetadataRead.reason);
        return preserveSessionListRenderableStaleFields(
            existingRenderable ?? cachedRenderable,
            buildSessionListRenderableFromSession(
                lockedSession,
                existingRenderable ?? undefined,
            ),
        );
    }
    if (row.encryptionMode === 'plain') {
        const hydratedSession = buildPlainHydratedSessionFromRow(
            row,
            credentials,
            accountCurrentness,
            cachedEntry,
            undefined,
            ownerMetadataRead,
        );
        return preserveSessionListRenderableStaleFields(
            existingRenderable ?? cachedRenderable,
            buildSessionListRenderableFromSession(
                hydratedSession,
                existingRenderable ?? (hydratedSession.metadataUnavailable === true ? cachedRenderable : undefined),
            ),
        );
    }
    // The Session key and shared content stay unopened, while the Account-owned envelope
    // can independently prove visibility. Keep same-layout readable details from the matching
    // cache/Session projection or the applied row, retaining their truthful metadata revision.
    const admission = precomputedAdmission ?? documentAdmission(row, admissionScope ?? resolveDocumentAdmissionScope(
        currentRenderable?.serverId ?? existingSession?.serverId, credentials, accountCurrentness));
    const admittedCurrent = sameDocumentAdmission(currentRenderable?.[SESSION_LIST_DOCUMENT_ADMISSION], admission)
        ? currentRenderable : undefined;
    const admittedSession = sameDocumentAdmission(existingSession?.[SESSION_LIST_DOCUMENT_ADMISSION], admission)
        ? existingSessionRenderable : undefined;
    const projectionSource = admittedCurrent ?? admittedSession ?? readSessionListWarmCacheDisplay(cachedEntry, admission, row);
    const undecidedSession: SessionListRenderableSource = {
        ...buildHydratedSessionFromRowState({
            row,
            encryptionMode: 'e2ee',
            metadata: null,
            agentState: null,
            encryptedContentAvailability: knownContentAvailability,
            ownerMetadataView: projectSessionLayout1LockedOwnerVisibility(ownerMetadataRead),
            ownerMetadataProjection: ownerMetadataRead?.kind === 'owner' ? ownerMetadataRead : null,
        }) as Session,
        // The Home-qualified applied row may retain the store's safe title even with no metadata.
        // Carry only that memory projection; buildHydratedSessionFromRowState stripped wire input.
        lockedDisplayTitle: currentRenderable?.lockedDisplayTitle,
        metadataUndecided: true,
        // Exact offscreen reads omit shared content too. Keep its existing admission
        // with the retained display, so a later compact refresh can reuse it.
        [SESSION_LIST_DOCUMENT_ADMISSION]: projectionSource?.[SESSION_LIST_DOCUMENT_ADMISSION]
            ? mergeSessionListDocumentObservations(projectionSource[SESSION_LIST_DOCUMENT_ADMISSION], admission) : admission,
    };
    return buildSessionListRenderableFromSession(undecidedSession, projectionSource ?? undefined);
}

function buildRenderableFromCachedEntry(cachedEntry: SessionListCacheEntryV1): SessionListRenderableSession {
    return buildSessionListRenderableFromCacheEntry(cachedEntry);
}

function isCurrentRenderableCompleteForWarmHydration(
    row: SessionListRow,
    currentRenderable: SessionListRenderableSession | null | undefined,
): boolean {
    if (!currentRenderable) return false;
    if (currentRenderable.seq < row.seq) return false;
    if (readSessionFullPublicationUpdatedAt(currentRenderable) < row.updatedAt) return false;
    if (!classifySessionTupleApplyCurrentness({
        metadataLayoutVersion: row.metadataLayoutVersion,
        metadataVersion: row.metadataVersion,
        agentStateVersion: readSessionListRowAgentStateVersion(row),
    }, currentRenderable).fullyCurrent) return false;
    if ((currentRenderable.archivedAt ?? null) !== (row.archivedAt ?? null)) return false;
    if ((isCompactSessionListRow(row) || row.metadata != null) && currentRenderable.metadata == null) return false;
    if (
        !isCompactSessionListRow(row) && row.agentState != null
        && (
            typeof currentRenderable.hasPendingPermissionRequests !== 'boolean'
            || typeof currentRenderable.hasPendingUserActionRequests !== 'boolean'
        )
    ) {
        return false;
    }
    return true;
}

function needsWarmHydration(params: {
    row: SessionListRow;
    cachedEntry: SessionListCacheEntryV1 | undefined;
    existingSession?: Session | null | undefined;
    currentRenderable?: SessionListRenderableSession | null | undefined;
    isRequiredHydrationRow?: boolean;
    isAttentionHydrationRow?: boolean;
    admissionScope: SessionListDocumentAdmissionScopes;
    precomputedAdmission?: SessionListDocumentAdmission;
    fullDocumentDemand?: boolean;
    ownerMetadataDemand?: Readonly<{ credentials: AuthCredentials; accountCurrentness: AccountEncryptionIdentity; isCurrent: () => boolean }>;
}): boolean {
    const { row, cachedEntry, existingSession } = params;
    if (isCompactSessionListRow(row)) {
        const admission = params.precomputedAdmission ?? documentAdmission(row, params.admissionScope);
        const existing = existingSession as HydratedSession | undefined;
        const current = params.currentRenderable
            ?? (existing && sameDocumentAdmission(existing[SESSION_LIST_DOCUMENT_ADMISSION], admission)
                ? buildSessionListRenderableFromSession(existing) : undefined)
            ?? readSessionListWarmCacheDisplay(cachedEntry, admission, row);
        const existingCurrentness = existing && classifySessionTupleApplyCurrentness(row, {
            metadataLayoutVersion: existing.metadataLayoutVersion,
            metadataVersion: existing.metadataVersion,
            agentStateVersion: existing[SESSION_LIST_DOCUMENT_ADMISSION]?.openedAgentStateVersion,
        });
        const currentCurrentness = current && classifySessionTupleApplyCurrentness(row, {
            metadataLayoutVersion: current.metadataLayoutVersion,
            metadataVersion: current.metadataVersion,
            agentStateVersion: current[SESSION_LIST_DOCUMENT_ADMISSION]?.openedAgentStateVersion,
        });
        const fullCurrent = sameDocumentAdmission(existing?.[SESSION_LIST_DOCUMENT_ADMISSION], admission)
            && existing != null && hasCurrentSessionListDisplayMetadata(existing) && existingCurrentness?.fullyCurrent;
        if (params.isRequiredHydrationRow) return !fullCurrent;
        if (params.fullDocumentDemand && (!existing || !sameDocumentAdmission(existing[SESSION_LIST_DOCUMENT_ADMISSION], admission)
            || !hasCurrentSessionListDisplayMetadata(existing) || !existingCurrentness?.metadataCurrent)) return true;
        if (!sameDocumentAdmission(current?.[SESSION_LIST_DOCUMENT_ADMISSION], admission)
            || !current || !hasCurrentSessionListDisplayMetadata(current) || !currentCurrentness?.metadataCurrent) return true;
        if (params.ownerMetadataDemand && row.archivedAt == null && row.metadataLayoutVersion === 1
            && row.metadataAudience === 'owner' && isUserFacingSession(current)
            && !readSessionListRenderableOwnerMetadataView(current, { requireAdmitted: params.ownerMetadataDemand })) return true;
        // Counts answer the basic badge. Its request address is a real detail demand.
        return row.active && ((row.pendingPermissionRequestCount ?? 0) > 0 || (row.pendingUserActionRequestCount ?? 0) > 0)
            && (current.currentRequestRef === undefined
                || !currentCurrentness?.agentStateCurrent);
    }
    if (params.isRequiredHydrationRow) return true;
    if (!existingSession) {
        if (params.isAttentionHydrationRow) return true;
        return !isCurrentRenderableCompleteForWarmHydration(row, params.currentRenderable);
    }
    if (row.metadata != null && existingSession.metadata == null) return true;
    if (!cachedEntry) return true;
    if (
        readSessionMetadataLayoutVersion(cachedEntry.metadataLayoutVersion)
            !== readSessionMetadataLayoutVersion(row.metadataLayoutVersion)
    ) return true;
    if (cachedEntry.metadataVersion !== row.metadataVersion) return true;
    if (cachedEntry.agentStateVersion !== readSessionListRowAgentStateVersion(row)) return true;
    return false;
}

/**
 * Rows for which no reader exists and none can be established, so attempting content hydration
 * would only produce noise. An `unopenable_envelope` row deliberately stays out of this set: it
 * still flows through hydration so it settles as unavailable instead of waiting silently.
 */
function buildMissingEncryptedDataKeySessionIdSet(
    hydrationStates: ReadonlyMap<string, SessionDataKeyHydrationState>,
): ReadonlySet<string> {
    const sessionIds = new Set<string>();
    for (const [sessionId, state] of hydrationStates) {
        if (state === 'missing_envelope') {
            sessionIds.add(sessionId);
        }
    }
    return sessionIds;
}

function yieldToSessionListBackgroundHydration(delayMs: number): Promise<void> {
    const safeDelayMs = Math.max(0, Math.trunc(Number.isFinite(delayMs) ? delayMs : 0));
    return new Promise((resolve) => {
        setTimeout(resolve, safeDelayMs);
    });
}

function nowMs(): number {
    const perf = (globalThis as unknown as { performance?: { now?: () => number } }).performance;
    if (typeof perf?.now === 'function') {
        return perf.now();
    }
    return Date.now();
}

function countRowsWithIds(rows: readonly SessionListRow[], ids: ReadonlySet<string>): number {
    if (ids.size === 0) return 0;
    let count = 0;
    for (const row of rows) {
        if (ids.has(row.id)) count += 1;
    }
    return count;
}

function countBackgroundRows(totalRows: number, requiredRows: number): number {
    return Math.max(0, totalRows - Math.max(0, requiredRows));
}

function isDeferrableHydrationReason(reason: string | undefined): boolean {
    return reason === 'eager' || reason === 'background';
}

function createBackgroundHydrationAttribution(): BackgroundHydrationAttribution {
    return {
        startedRows: 0,
        completedRows: 0,
        enqueuedRows: 0,
        failedRows: 0,
        cancelledRows: 0,
        staleBeforeEnqueueRows: 0,
        scheduleWaitMs: 0,
        maxScheduleWaitMs: 0,
        rowWorkMs: 0,
        yieldMs: 0,
        gateWaitMs: 0,
        decryptRowMs: 0,
        applyEnqueueMs: 0,
        finalFlushMs: 0,
    };
}

function addBackgroundHydrationDuration(
    attribution: BackgroundHydrationAttribution,
    key: 'scheduleWaitMs' | 'rowWorkMs' | 'yieldMs' | 'gateWaitMs' | 'decryptRowMs' | 'applyEnqueueMs' | 'finalFlushMs',
    durationMs: number,
): void {
    const safeDurationMs = Math.max(0, Number.isFinite(durationMs) ? durationMs : 0);
    attribution[key] += safeDurationMs;
    if (key === 'scheduleWaitMs') {
        attribution.maxScheduleWaitMs = Math.max(attribution.maxScheduleWaitMs, safeDurationMs);
    }
}

function recordBackgroundHydrationAttribution(params: Readonly<{
    startedAtMs: number;
    totalRows: number;
    requiredRows: number;
    backgroundRows: number;
    concurrencyLimit: number;
    yieldEveryRows: number;
    applyBatchSize: number;
    applyFlushDelayMs: number;
    attribution: BackgroundHydrationAttribution;
}>): void {
    const wallMs = Math.max(0, nowMs() - params.startedAtMs);
    const measuredWorkMs = params.attribution.yieldMs
        + params.attribution.gateWaitMs
        + params.attribution.decryptRowMs
        + params.attribution.applyEnqueueMs
        + params.attribution.finalFlushMs;
    syncPerformanceTelemetry.recordDuration('sync.sessions.snapshot.backgroundHydration.attribution', wallMs, {
        sessions: params.totalRows,
        requiredRows: params.requiredRows,
        backgroundRows: params.backgroundRows,
        concurrencyLimit: params.concurrencyLimit,
        yieldEveryRows: params.yieldEveryRows,
        applyBatchSize: params.applyBatchSize,
        applyFlushDelayMs: params.applyFlushDelayMs,
        startedRows: params.attribution.startedRows,
        completedRows: params.attribution.completedRows,
        enqueuedRows: params.attribution.enqueuedRows,
        failedRows: params.attribution.failedRows,
        cancelledRows: params.attribution.cancelledRows,
        staleBeforeEnqueueRows: params.attribution.staleBeforeEnqueueRows,
        scheduleWaitMs: params.attribution.scheduleWaitMs,
        maxScheduleWaitMs: params.attribution.maxScheduleWaitMs,
        rowWorkMs: params.attribution.rowWorkMs,
        yieldMs: params.attribution.yieldMs,
        gateWaitMs: params.attribution.gateWaitMs,
        decryptRowMs: params.attribution.decryptRowMs,
        applyEnqueueMs: params.attribution.applyEnqueueMs,
        finalFlushMs: params.attribution.finalFlushMs,
        measuredWorkMs,
        rowWorkOverheadMs: Math.max(0, params.attribution.rowWorkMs - measuredWorkMs),
        wallMs,
    });
}

function countStaleMetadataPreservedRows(
    renderables: readonly SessionListRenderableSession[],
    getCurrentSessionListRenderable: CurrentSessionListRenderableLookup | undefined,
): number {
    if (!getCurrentSessionListRenderable) return 0;
    let count = 0;
    for (const renderable of renderables) {
        if (renderable.metadata != null) continue;
        const currentRenderable = getCurrentSessionListRenderable(renderable.id);
        if (currentRenderable?.metadata != null) {
            count += 1;
        }
    }
    return count;
}

function recordFirstUsableListTelemetry(params: Readonly<{
    snapshotStartedAtMs: number;
    sessions: readonly SessionListRow[];
    renderables: readonly SessionListRenderableSession[];
    cachedSessionListEntries: Readonly<Record<string, SessionListCacheEntryV1>>;
    requiredHydrationSessionIds: ReadonlySet<string>;
    staleMetadataPreservedRows: number;
    serverIdPresent: number;
}>): void {
    const elapsedMs = Math.max(0, nowMs() - params.snapshotStartedAtMs);
    let cachedRows = 0;
    let placeholderRows = 0;
    let staleWarmCacheMetadataRows = 0;
    const rowMetadataVersionById = new Map<string, number>();
    for (const row of params.sessions) {
        rowMetadataVersionById.set(row.id, row.metadataVersion);
    }
    for (const renderable of params.renderables) {
        if (renderable.metadata == null) {
            placeholderRows += 1;
        }
        const cachedEntry = params.cachedSessionListEntries[renderable.id];
        if (
            cachedEntry?.metadataVersion === renderable.metadataVersion
            && cachedEntry.agentStateVersion === renderable.agentStateVersion
        ) {
            cachedRows += 1;
        }
        if (
            renderable.metadata != null
            && cachedEntry
            && cachedEntry.metadataVersion === renderable.metadataVersion
            && cachedEntry.metadataVersion !== rowMetadataVersionById.get(renderable.id)
        ) {
            staleWarmCacheMetadataRows += 1;
        }
    }
    const requiredRows = countRowsWithIds(params.sessions, params.requiredHydrationSessionIds);
    syncPerformanceTelemetry.recordDuration('sync.sessions.snapshot.firstUsableList', elapsedMs, {
        sessions: params.sessions.length,
        totalRows: params.sessions.length,
        renderableRows: params.renderables.length,
        cachedRows,
        placeholderRows,
        nullMetadataRows: placeholderRows,
        requiredRows,
        backgroundRows: countBackgroundRows(params.renderables.length, requiredRows),
        staleMetadataPreserved: params.staleMetadataPreservedRows + staleWarmCacheMetadataRows,
        staleWarmCacheMetadataRows,
        serverIdPresent: params.serverIdPresent,
        elapsedMs,
    });
}

function recordFullyHydratedListTelemetry(params: Readonly<{
    snapshotStartedAtMs: number;
    totalRows: number;
    renderableRows: number;
    hydrationRows: number;
    requiredRows: number;
    backgroundRows: number;
    hydratedRows: number;
    failedRows: number;
    staleSkippedRows: number;
}>): void {
    const elapsedMs = Math.max(0, nowMs() - params.snapshotStartedAtMs);
    syncPerformanceTelemetry.recordDuration('sync.sessions.snapshot.fullyHydratedList', elapsedMs, {
        sessions: params.totalRows,
        totalRows: params.totalRows,
        renderableRows: params.renderableRows,
        hydrationRows: params.hydrationRows,
        requiredRows: params.requiredRows,
        backgroundRows: params.backgroundRows,
        hydratedRows: params.hydratedRows,
        failedRows: params.failedRows,
        staleSkippedRows: params.staleSkippedRows,
        elapsedMs,
    });
}

function buildHydratedSessionRenderablePatch(
    session: HydratedSession,
    currentRenderable: SessionListRenderableSession | null | undefined,
): SessionListRenderablePatch | null {
    if (!currentRenderable) return null;
    if ((currentRenderable.archivedAt ?? null) !== (session.archivedAt ?? null)) return null;
    // Skip full renderable projection when neither metadata nor agent-state tuple is current.
    const earlyTupleCurrentness = classifySessionTupleApplyCurrentness(currentRenderable, session);
    if (!earlyTupleCurrentness.metadataCurrent && !earlyTupleCurrentness.agentStateCurrent) return null;

    const hydratedRenderable = buildSessionListRenderableFromSession(session, currentRenderable);
    const patch: Partial<Omit<SessionListRenderableSession, 'id'>> = {};
    const tupleCurrentness = classifySessionTupleApplyCurrentness(currentRenderable, hydratedRenderable);
    const metadataRevisionAdvances = tupleCurrentness.metadataCurrent
        && !classifySessionTupleApplyCurrentness(hydratedRenderable, currentRenderable).metadataCurrent;

    // An unopened layout-1 summary can already carry owner-only visibility at this same tuple.
    // Settling content replaces that projection with the full readable summary, not just its flag.
    const shouldPatchMetadata = tupleCurrentness.metadataCurrent && (
        session.metadataUnavailable === true
        || (hydratedRenderable.metadata != null && (
            currentRenderable.metadata == null
            || metadataRevisionAdvances
            || !hasCurrentSessionListDisplayMetadata(currentRenderable)
            || (isSessionContentReadable(readSessionContentAvailability(hydratedRenderable))
                && !isSessionContentReadable(readSessionContentAvailability(currentRenderable)))
        ))
    );
    if (shouldPatchMetadata) {
        patch.metadata = hydratedRenderable.metadata;
        patch.metadataLayoutVersion = hydratedRenderable.metadataLayoutVersion;
        patch.metadataVersion = hydratedRenderable.metadataVersion;
        // The projector's availability travels with the metadata it produced; a row that failed an
        // earlier hydration must not keep `metadataUnavailable` beside readable metadata.
        patch.metadataUnavailable = hydratedRenderable.metadataUnavailable;
    }
    // Content availability is the decryption owner's verdict, not implied by a display name.
    // Query reads publish summaries rather than Session entities, so carry that verdict here too.
    if (tupleCurrentness.metadataCurrent
        && hydratedRenderable.encryptedContentAvailability !== undefined
        && hydratedRenderable.encryptedContentAvailability !== currentRenderable.encryptedContentAvailability) {
        patch.encryptedContentAvailability = hydratedRenderable.encryptedContentAvailability;
    }
    if (tupleCurrentness.metadataCurrent) {
        if (hydratedRenderable.metadata != null && hydratedRenderable.agentTargetKey !== currentRenderable.agentTargetKey) {
            patch.agentTargetKey = hydratedRenderable.agentTargetKey;
        }
        if (hydratedRenderable.metadata != null && hydratedRenderable.imageInputAvailability !== currentRenderable.imageInputAvailability) {
            patch.imageInputAvailability = hydratedRenderable.imageInputAvailability;
        }
        if (hydratedRenderable.metadata != null
            && hydratedRenderable.forkV1 !== currentRenderable.forkV1
            && !sameStrictJsonValue(hydratedRenderable.forkV1 ?? null, currentRenderable.forkV1 ?? null)) {
            patch.forkV1 = hydratedRenderable.forkV1;
        }
        if (hydratedRenderable.metadata != null
            && (hydratedRenderable.workerQuestionHandling?.answersWorkerQuestions !== currentRenderable.workerQuestionHandling?.answersWorkerQuestions
                || hydratedRenderable.workerQuestionHandling?.explicitlyStopped !== currentRenderable.workerQuestionHandling?.explicitlyStopped)) {
            patch.workerQuestionHandling = hydratedRenderable.workerQuestionHandling;
        }
        let admission = hydratedRenderable[SESSION_LIST_DOCUMENT_ADMISSION];
        const currentAdmission = currentRenderable[SESSION_LIST_DOCUMENT_ADMISSION];
        if (admission) admission = mergeSessionListDocumentObservations(admission, currentAdmission);
        if (admission && sameDocumentAdmission(currentAdmission, admission)
            && admission.openedAgentStateVersion === undefined && currentAdmission?.openedAgentStateVersion !== undefined) {
            admission = admitOpenedSessionListAgentState(admission, currentAdmission.openedAgentStateVersion);
        }
        if (admission && (!sameDocumentAdmission(currentRenderable[SESSION_LIST_DOCUMENT_ADMISSION], admission)
            || currentAdmission?.[SESSION_LIST_OPENED_OWNER_DISPLAY] !== admission[SESSION_LIST_OPENED_OWNER_DISPLAY]
            || currentAdmission?.openedMetadataVersion !== admission.openedMetadataVersion
            || currentRenderable[SESSION_LIST_DOCUMENT_ADMISSION]?.openedAgentStateVersion !== admission.openedAgentStateVersion
            || currentRenderable[SESSION_LIST_DOCUMENT_ADMISSION]?.observedMetadataVersion !== admission.observedMetadataVersion
            || currentRenderable[SESSION_LIST_DOCUMENT_ADMISSION]?.observedAgentStateVersion !== admission.observedAgentStateVersion)) {
            patch[SESSION_LIST_DOCUMENT_ADMISSION] = admission;
        }
        if (hydratedRenderable[SESSION_OWNER_METADATA_PROJECTION] !== currentRenderable[SESSION_OWNER_METADATA_PROJECTION]) {
            patch[SESSION_OWNER_METADATA_PROJECTION] = hydratedRenderable[SESSION_OWNER_METADATA_PROJECTION];
        }
        const patchSummary = <K extends 'workDisplay' | 'workflowHeadline' | 'agentActivityHeadline' | 'guardState'>(field: K) => {
            const nextValue = hydratedRenderable[field];
            const prevValue = currentRenderable[field];
            if (nextValue === prevValue || (nextValue == null && prevValue == null)) return;
            if (!sameStrictJsonValue(nextValue ?? null, prevValue ?? null)) {
                patch[field] = nextValue;
            }
        };
        patchSummary('workDisplay');
        patchSummary('workflowHeadline');
        patchSummary('agentActivityHeadline');
        patchSummary('guardState');
    }

    const shouldPatchPendingFlags =
        tupleCurrentness.agentStateCurrent
        && (
            hydratedRenderable.agentStateVersion > currentRenderable.agentStateVersion
            ||
            typeof currentRenderable.hasPendingPermissionRequests !== 'boolean'
            || typeof currentRenderable.hasPendingUserActionRequests !== 'boolean'
        );
    if (shouldPatchPendingFlags) {
        patch.agentStateVersion = hydratedRenderable.agentStateVersion;
        patch.pendingRequestObservedAt = hydratedRenderable.pendingRequestObservedAt;
        if (typeof hydratedRenderable.hasPendingPermissionRequests === 'boolean') {
            patch.hasPendingPermissionRequests = hydratedRenderable.hasPendingPermissionRequests;
        }
        if (typeof hydratedRenderable.hasPendingUserActionRequests === 'boolean') {
            patch.hasPendingUserActionRequests = hydratedRenderable.hasPendingUserActionRequests;
        }
    }
    // Same-version list hydration can reveal a request address after its public flags. Publish
    // that compact fact independently; equal addresses retain the current row's reference.
    if (tupleCurrentness.agentStateCurrent
        && !areCollectionSessionRequestIdentitiesEqual(hydratedRenderable.currentRequestRef, currentRenderable.currentRequestRef)) {
        patch.currentRequestRef = hydratedRenderable.currentRequestRef;
        patch.agentStateVersion = hydratedRenderable.agentStateVersion;
    }
    if (tupleCurrentness.agentStateCurrent && hydratedRenderable.asksTopic !== currentRenderable.asksTopic) {
        patch.asksTopic = hydratedRenderable.asksTopic;
        patch.agentStateVersion = hydratedRenderable.agentStateVersion;
    }

    if (Reflect.ownKeys(patch).length === 0) return null;
    return {
        sessionId: session.id,
        patch,
    };
}

function applyHydratedSessionRenderablePatches(params: Readonly<{
    sessions: readonly HydratedSession[];
    getCurrentSessionListRenderable?: CurrentSessionListRenderableLookup;
    applySessionListRenderablePatches?: (patches: readonly SessionListRenderablePatch[]) => void;
    phase: 'beforeEnqueue' | 'flush';
    batchSize: number;
    flushDelayMs: number;
}>): number {
    if (!params.getCurrentSessionListRenderable || !params.applySessionListRenderablePatches) return 0;
    const patches: SessionListRenderablePatch[] = [];
    for (const session of params.sessions) {
        const patch = buildHydratedSessionRenderablePatch(
            session,
            params.getCurrentSessionListRenderable(session.id),
        );
        if (patch) {
            patches.push(patch);
        }
    }
    if (patches.length === 0) return 0;
    params.applySessionListRenderablePatches(patches);
    syncPerformanceTelemetry.count('sync.sessions.snapshot.hydrationApply.displayPatch', {
        sessions: patches.length,
        batchSize: params.batchSize,
        flushDelayMs: params.flushDelayMs,
        beforeEnqueue: params.phase === 'beforeEnqueue' ? 1 : 0,
        flush: params.phase === 'flush' ? 1 : 0,
    });
    return patches.length;
}

export function buildFailedHydrationUnavailableRenderablePatch(
    row: Readonly<{ id: string; metadata?: unknown; documents?: 'omitted' }>,
    currentRenderable: SessionListRenderableSession | null | undefined,
): SessionListRenderablePatch | null {
    if (row.documents !== 'omitted' && row.metadata == null) return null;
    if (currentRenderable?.metadata != null) return null;
    if (currentRenderable?.metadataUnavailable === true) return null;

    return {
        sessionId: row.id,
        patch: {
            metadataUnavailable: true,
        },
    };
}

function stripHydratedSessionListUiState(session: HydratedSession): HydratedSession {
    if (session.metadataUnavailable !== true && !session[SESSION_AGENT_STATE_OPEN_RESULT]) return session;
    const { metadataUnavailable: _metadataUnavailable, [SESSION_AGENT_STATE_OPEN_RESULT]: _agentStateOpenResult, ...sessionForStore } = session;
    return sessionForStore;
}

function reportStaleHydratedSessionsSkipped(params: Readonly<{
    sessions: number;
    phase: 'beforeEnqueue' | 'flush';
    batchSize: number;
    flushDelayMs: number;
}>): void {
    if (params.sessions <= 0) return;
    syncPerformanceTelemetry.count('sync.sessions.snapshot.hydrationApply.stale', {
        sessions: params.sessions,
        batchSize: params.batchSize,
        flushDelayMs: params.flushDelayMs,
        beforeEnqueue: params.phase === 'beforeEnqueue' ? 1 : 0,
        flush: params.phase === 'flush' ? 1 : 0,
    });
}

async function decryptSessionRow(
    row: V2SessionRecord,
    credentials: AuthCredentials,
    accountCurrentness: AccountEncryptionIdentity | undefined,
    encryption: SessionListEncryption | null,
    serverId?: string | null,
    cachedEntry?: SessionListCacheEntryV1,
    hydrationState: SessionDataKeyHydrationState = 'missing_envelope',
    recipientReadiness?: RecipientEncryptionReadiness,
    previousProjection?: Session[typeof SESSION_OWNER_METADATA_PROJECTION],
    options?: Readonly<{
        includeAgentState?: boolean;
        ownerContentReader?: ReturnType<typeof createSessionListOwnerContentReader>;
    }>,
): Promise<HydratedSession | null> {
    const includeAgentState = options?.includeAgentState ?? true;
    return syncPerformanceTelemetry.measureAsync(
        'sync.sessions.snapshot.decryptRow',
        {
            encrypted: row.encryptionMode === 'plain' ? 0 : 1,
            plain: row.encryptionMode === 'plain' ? 1 : 0,
        },
        async () => {
            let encryptionMode: 'e2ee' | 'plain';
            try {
                encryptionMode = admitReportedSessionMode({ reported: row.encryptionMode === 'plain' ? 'plain' : 'e2ee',
                    dataEncryptionKey: row.dataEncryptionKey,
                    // Only a reported `plain` can be refused; an E2EE row needs no reader lookup.
                    admittedE2ee: row.encryptionMode === 'plain' && (cachedEntry?.encryptionMode === 'e2ee'
                        || Boolean(encryption?.getSessionEncryption(row.id))) });
            } catch {
                // A refused downgrade stays a locked E2EE Session: nothing is written in plaintext.
                return buildLockedHydratedSessionFromRow(row, 'e2ee', cachedEntry, serverId, 'encrypted_content_unavailable');
            }
            const contentAvailability = deriveSessionContentAvailability({
                hydrationState,
                recipientReadiness,
            });
            // The Session DEK and the owner-metadata envelope have different custody. An owner can
            // still open the latter to classify a hidden system Session while shared content is
            // locked; recipients never receive or open this envelope.
            const ownerMetadataRead = readSessionListRowOwnerMetadata({
                row,
                credentials,
                accountCurrentness,
                previousProjection,
                ownerContentReader: options?.ownerContentReader,
            });
            if (!isSessionContentReadable(contentAvailability)) {
                return buildLockedHydratedSessionFromRow(
                    row,
                    encryptionMode,
                    cachedEntry,
                    serverId,
                    contentAvailability,
                    ownerMetadataRead,
                );
            }
            const sessionEncryption = encryptionMode === 'plain' ? null : encryption?.getSessionEncryption(row.id);
            if (encryptionMode === 'e2ee' && !sessionEncryption) {
                syncPerformanceTelemetry.count('sync.sessions.snapshot.decryptRow.missingSessionEncryption', {
                    sessions: 1,
                });
                return null;
            }

            try {
                const metadataLayoutVersion = readSessionMetadataLayoutVersion(
                    row.metadataLayoutVersion,
                );
                // Scrub private metadata a previous Account state left behind.
                if (ownerMetadataRead?.kind === 'unavailable') {
                    return buildListOwnerMetadataUnavailableShell(buildLockedHydratedSessionFromRow(
                        row,
                        encryptionMode,
                        cachedEntry,
                        serverId,
                        contentAvailability,
                    ), ownerMetadataRead.reason);
                }
                let metadataAuthenticationFailed = false;
                const metadataDecryptOptions = { onAuthenticationFailure: () => { metadataAuthenticationFailed = true; } };
                let agentStateOpenResult: AgentStateOpenResult = { status: 'unavailable' };
                const openAgentState = async () => {
                    agentStateOpenResult = await sessionEncryption?.decryptAgentStateResult?.(row.agentStateVersion ?? 0, row.agentState)
                        ?? { status: 'unavailable' };
                    return agentStateOpenResult.status === 'available' ? agentStateOpenResult.value : null;
                };
                const decryptedState = encryptionMode === 'plain'
                    ? {
                        metadata: parsePlainSessionMetadata(
                            row.metadata,
                            row.metadataLayoutVersion,
                        ),
                        agentState: !includeAgentState || row.agentState == null
                            ? null
                            : metadataLayoutVersion === 1
                                ? ownerMetadataRead?.kind === 'owner'
                                    ? parsePlainSessionAgentState(row.agentState)
                                    : null
                                : parsePlainSessionAgentState(row.agentState),
                    }
                    : metadataLayoutVersion === 1
                        ? await (async () => {
                            const [metadata, agentState] = await Promise.all([
                                sessionEncryption!.decryptMetadataPayload?.(
                                    row.metadataVersion,
                                    row.metadata,
                                    metadataDecryptOptions,
                                ) ?? Promise.resolve(null),
                                includeAgentState && ownerMetadataRead?.kind === 'owner'
                                    ? openAgentState()
                                    : Promise.resolve(null),
                            ]);
                            return { metadata, agentState };
                        })()
                    : includeAgentState && sessionEncryption!.decryptSessionSnapshotStateResult
                        ? await (async () => {
                            const opened = await sessionEncryption!.decryptSessionSnapshotStateResult!(row.metadataVersion,
                                row.metadata, row.agentStateVersion ?? 0, row.agentState, metadataDecryptOptions);
                            agentStateOpenResult = opened.agentState;
                            return { metadata: opened.metadata,
                                agentState: opened.agentState.status === 'available' ? opened.agentState.value : null };
                        })()
                        : await (async () => {
                            const [metadata, agentState] = await Promise.all([
                                sessionEncryption!.decryptMetadata(row.metadataVersion, row.metadata, metadataDecryptOptions),
                                includeAgentState ? openAgentState() : Promise.resolve(null),
                            ]);
                            return { metadata, agentState };
                        })();
                if (encryptionMode === 'e2ee' && metadataAuthenticationFailed) {
                    return buildLockedHydratedSessionFromRow(row, encryptionMode, cachedEntry, serverId,
                        deriveSessionContentAvailability({ hydrationState, contentAuthenticationFailed: true }),
                        ownerMetadataRead);
                }
                const metadata = encryptionMode === 'plain'
                    ? decryptedState.metadata
                    : parseDecryptedSessionMetadata(
                        decryptedState.metadata,
                        row.metadataLayoutVersion,
                    );
                const sharedMetadata = metadataLayoutVersion === 1
                    ? parseStoredSessionSharedMetadataCached(metadata)
                    : null;
                const ownerProjection = sharedMetadata?.success
                    ? projectSessionLayout1OwnerMetadata({
                        sharedMetadata: sharedMetadata.data,
                        ownerMetadataRead: ownerMetadataRead!,
                        metadataVersion: row.metadataVersion,
                    })
                    : null;
                if (ownerProjection?.kind === 'unavailable') {
                    return buildSessionOwnerMetadataUnavailableShell(buildLockedHydratedSessionFromRow(
                        row, encryptionMode, cachedEntry, serverId, contentAvailability,
                    ), ownerProjection.reason);
                }
                if (metadataLayoutVersion === 1 && !sharedMetadata?.success) {
                    return null;
                }
                if (metadataLayoutVersion === 1 && ownerMetadataRead?.kind !== 'owner') {
                    agentStateOpenResult = { status: 'available', value: null };
                } else if (includeAgentState && encryptionMode === 'plain') {
                    agentStateOpenResult = parsePlainSessionAgentStateResult(row.agentState);
                }
                const agentState = agentStateOpenResult.status === 'available' ? agentStateOpenResult.value : null;
                const session: HydratedSession = buildHydratedSessionFromRowState({
                    row,
                    serverId,
                    encryptionMode,
                    metadata,
                    ownerMetadataView: ownerProjection?.kind === 'owner'
                        ? ownerProjection.ownerMetadataView
                        : null,
                    ownerMetadataProjection: ownerProjection?.kind === 'owner' ? ownerProjection : null,
                    composerOptionsInput: ownerProjection?.kind === 'owner' ? ownerProjection.composerOptionsInput : null,
                    agentState,
                    cachedEntry,
                    encryptedContentAvailability: contentAvailability,
                });
                if (sessionEncryption?.historicalReadOnly) session.historicalContentReadOnly = true;
                if (includeAgentState || agentStateOpenResult.status === 'available') {
                    session[SESSION_AGENT_STATE_OPEN_RESULT] = agentStateOpenResult;
                }
                return session;
            } catch (error) {
                console.info(`[sessionsSnapshot] Failed to decrypt session ${row.id}`, error);
                return null;
            }
        },
    );
}

function applyHydratedSessions(params: {
    sessions: HydratedSession[];
    applySessions: (sessions: HydratedSession[]) => void;
    applySessionListRenderablePatches?: (patches: readonly SessionListRenderablePatch[]) => void;
    getExistingSession?: (sessionId: string) => Session | null | undefined;
    getCurrentSessionListRenderable?: CurrentSessionListRenderableLookup;
    isSessionCurrent?: (sessionId: string) => boolean;
    batchSize?: number;
    flushDelayMs?: number;
}): HydratedSession[] {
    const admittedSessions = params.isSessionCurrent
        ? params.sessions.filter((session) => params.isSessionCurrent!(session.id))
        : params.sessions;
    const staleSessions: HydratedSession[] = [];
    const currentSessions = params.getCurrentSessionListRenderable
        ? admittedSessions.filter((session) => {
            const isCurrent = isHydratedSessionCurrentForListState(
                session,
                params.getCurrentSessionListRenderable,
                session.updatedAt,
            );
            if (!isCurrent) {
                staleSessions.push(session);
            }
            return isCurrent;
        })
        : admittedSessions;
    if (currentSessions.length !== params.sessions.length) {
        applyHydratedSessionRenderablePatches({
            sessions: staleSessions,
            getCurrentSessionListRenderable: params.getCurrentSessionListRenderable,
            applySessionListRenderablePatches: params.applySessionListRenderablePatches,
            phase: 'flush',
            batchSize: params.batchSize ?? params.sessions.length,
            flushDelayMs: params.flushDelayMs ?? 0,
        });
        reportStaleHydratedSessionsSkipped({
            sessions: params.sessions.length - currentSessions.length,
            phase: 'flush',
            batchSize: params.batchSize ?? params.sessions.length,
            flushDelayMs: params.flushDelayMs ?? 0,
        });
    }
    if (currentSessions.length === 0) return currentSessions;
    const unavailableAgentStateSessions = currentSessions.filter(session => session[SESSION_AGENT_STATE_OPEN_RESULT]?.status === 'unavailable');
    applyHydratedSessionRenderablePatches({ sessions: unavailableAgentStateSessions,
        getCurrentSessionListRenderable: params.getCurrentSessionListRenderable,
        applySessionListRenderablePatches: params.applySessionListRenderablePatches,
        phase: 'flush', batchSize: params.batchSize ?? currentSessions.length, flushDelayMs: params.flushDelayMs ?? 0 });
    const publishableSessions = currentSessions.flatMap(session => {
        if (session.encryptedContentAvailability === null) {
            // Reobserving the same document in the list does not unset a settled route lock.
            const previous = params.getExistingSession?.(session.id);
            const admission = session[SESSION_LIST_DOCUMENT_ADMISSION];
            if (previous?.encryptedContentAvailability === 'encrypted_content_unavailable'
                && previous.metadataVersion === session.metadataVersion
                && admission && sameDocumentAdmission(previous[SESSION_LIST_DOCUMENT_ADMISSION], admission)) {
                return [{ ...session, encryptedContentAvailability: previous.encryptedContentAvailability }];
            }
            return [session];
        }
        if (session[SESSION_AGENT_STATE_OPEN_RESULT]?.status !== 'unavailable') return [session];
        console.info(`[sessionsSnapshot] Agent state unavailable for ${session.id}`);
        const previous = params.getExistingSession?.(session.id);
        const admission = session[SESSION_LIST_DOCUMENT_ADMISSION];
        if (!previous || !admission || !sameDocumentAdmission(previous[SESSION_LIST_DOCUMENT_ADMISSION], admission)) return [];
        const previousVersion = previous[SESSION_LIST_DOCUMENT_ADMISSION]?.openedAgentStateVersion;
        return [{ ...session, agentState: previous.agentState, agentStateVersion: previous.agentStateVersion,
            [SESSION_LIST_DOCUMENT_ADMISSION]: previousVersion === undefined ? admission
                : admitOpenedSessionListAgentState(admission, previousVersion) }];
    });
    if (!publishableSessions.length) return [];
    syncPerformanceTelemetry.measure(
        'sync.sessions.snapshot.applyHydrated',
        { sessions: currentSessions.length },
        () => {
            const previousSessionsById = new Map<string, Session | null | undefined>();
            const previousRenderablesById = new Map<string, SessionListRenderableSession | null | undefined>();
            for (const session of publishableSessions) {
                previousSessionsById.set(session.id, params.getExistingSession?.(session.id));
                if (session.metadataUnavailable === true) {
                    previousRenderablesById.set(session.id, params.getCurrentSessionListRenderable?.(session.id));
                }
            }
            const sessionsForStore = publishableSessions.map(stripHydratedSessionListUiState);
            params.applySessions(sessionsForStore);
            if (params.applySessionListRenderablePatches && previousRenderablesById.size > 0) {
                const patches: SessionListRenderablePatch[] = [];
                for (const session of publishableSessions) {
                    if (session.metadataUnavailable !== true) continue;
                    const patch = buildHydratedSessionRenderablePatch(session, previousRenderablesById.get(session.id));
                    if (patch) patches.push(patch);
                }
                if (patches.length > 0) params.applySessionListRenderablePatches(patches);
            }
            for (const session of sessionsForStore) {
                reportNewAgentRequestsFromSessionTransition(previousSessionsById.get(session.id), session as Session);
            }
        },
    );
    return publishableSessions.map(stripHydratedSessionListUiState);
}

function createHydratedSessionApplyBatcher(params: {
    applySessions: (sessions: HydratedSession[]) => void;
    applySessionListRenderablePatches?: (patches: readonly SessionListRenderablePatch[]) => void;
    getExistingSession?: (sessionId: string) => Session | null | undefined;
    getCurrentSessionListRenderable?: CurrentSessionListRenderableLookup;
    shouldContinue: () => boolean;
    isSessionCurrent: (sessionId: string) => boolean;
    batchSize: number;
    flushDelayMs: number;
    coalesceRequiredRows?: boolean;
    shouldScheduleFlush?: () => boolean;
}): {
    enqueue: (session: HydratedSession, options?: { required?: boolean }) => void;
    flush: (reason?: HydrationApplyFlushReason) => void;
    getStats: () => HydratedSessionApplyBatcherStats;
} {
    const batchSize = Math.max(1, Math.trunc(params.batchSize));
    const flushDelayMs = Math.max(0, Math.trunc(params.flushDelayMs));
    let pendingRequiredRows = 0;
    let firstQueuedAtMs: number | null = null;
    let appliedRows = 0;
    let staleSkippedRows = 0;

    const apply = (batch: HydratedSession[], reason: HydrationApplyFlushReason): void => {
        if (!params.shouldContinue()) {
            syncPerformanceTelemetry.count('sync.sessions.snapshot.hydrationApply.cancelled', {
                sessions: batch.length,
                requiredRows: pendingRequiredRows,
                backgroundRows: countBackgroundRows(batch.length, pendingRequiredRows),
                batchSize,
                flushDelayMs,
            });
            pendingRequiredRows = 0;
            firstQueuedAtMs = null;
            return;
        }

        const batchRequiredRows = pendingRequiredRows;
        const queuedAtMs = firstQueuedAtMs;
        pendingRequiredRows = 0;
        firstQueuedAtMs = null;
        const queueWaitMs = queuedAtMs == null ? 0 : Math.max(0, nowMs() - queuedAtMs);
        syncPerformanceTelemetry.recordDuration('sync.sessions.snapshot.hydrationApply.queueWait', queueWaitMs, {
            sessions: batch.length,
            requiredRows: batchRequiredRows,
            backgroundRows: countBackgroundRows(batch.length, batchRequiredRows),
            batchSize,
            flushDelayMs,
            bySize: reason === 'size' ? 1 : 0,
            byTimer: reason === 'timer' ? 1 : 0,
            byRequired: reason === 'required' ? 1 : 0,
            byFinal: reason === 'final' ? 1 : 0,
            byManual: reason === 'manual' ? 1 : 0,
        });
        const appliedSessions = applyHydratedSessions({
            sessions: batch,
            isSessionCurrent: params.isSessionCurrent,
            applySessions: (sessions) => syncPerformanceTelemetry.measure(
                'sync.sessions.snapshot.hydrationApply.flush',
                {
                    sessions: sessions.length,
                    requiredRows: batchRequiredRows,
                    backgroundRows: countBackgroundRows(batch.length, batchRequiredRows),
                    batchSize,
                    flushDelayMs,
                    bySize: reason === 'size' ? 1 : 0,
                    byTimer: reason === 'timer' ? 1 : 0,
                    byRequired: reason === 'required' ? 1 : 0,
                    byFinal: reason === 'final' ? 1 : 0,
                    byManual: reason === 'manual' ? 1 : 0,
                },
                () => params.applySessions(sessions),
            ),
            applySessionListRenderablePatches: params.applySessionListRenderablePatches,
            getExistingSession: params.getExistingSession,
            getCurrentSessionListRenderable: params.getCurrentSessionListRenderable,
            batchSize,
            flushDelayMs,
        });
        appliedRows += appliedSessions.length;
        staleSkippedRows += batch.length - appliedSessions.length;
    };

    const queue = createHydrationApplyQueue({
        apply, batchSize, flushDelayMs,
        shouldScheduleFlush: params.shouldScheduleFlush,
        flushRequiredRowsImmediately: () => pendingRequiredRows > 0 && params.coalesceRequiredRows !== true,
        coalesceRequiredRows: () => pendingRequiredRows > 0 && params.coalesceRequiredRows === true,
    });

    return {
        enqueue: (session, options) => {
            if (!params.shouldContinue()) return;
            if (queue.getPendingCount() === 0) {
                firstQueuedAtMs = nowMs();
            }
            const requiredRows = options?.required === true ? 1 : 0;
            pendingRequiredRows += requiredRows;
            syncPerformanceTelemetry.count('sync.sessions.snapshot.hydrationApply.enqueue', {
                sessions: 1,
                pending: queue.getPendingCount() + 1,
                batchSize,
                flushDelayMs,
                required: requiredRows,
                requiredRows,
                backgroundRows: requiredRows === 1 ? 0 : 1,
            });
            queue.enqueue(session);
        },
        flush: queue.flush,
        getStats: () => ({
            appliedRows,
            staleSkippedRows,
        }),
    };
}

/** A shared read outlives one of its callers; that caller stops waiting when it is cancelled. */
function awaitUnlessAborted<T>(read: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
    if (!signal) return read;
    throwIfAborted(signal);
    return new Promise<T>((resolve, reject) => {
        const onAbort = () => {
            try { throwIfAborted(signal); } catch (error) { reject(error); }
        };
        signal.addEventListener('abort', onAbort, { once: true });
        read.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
}

type FetchAndApplySessionsParams = {
    serverId?: string | null;
    source?: SessionListPageSource;
    /** Inline display opens list-page data without acquiring more Session documents. */
    contentDemand?: 'session' | 'list-projection' | 'list-display';
    /** The explicit metadata inventory admits private continuation facts alongside the display. */
    requireListOwnerMetadata?: boolean;
    /** Query-only predicate demand: proven public provenance misses need no private summary. */
    candidateStartedBy?: Readonly<{ selection: SessionListFilterV1['startedBy']; viewerAccountId: string }>;
    sessionListPath?: string;
    /** Cancellation belongs to this acquisition's caller, not its corpus or Encryption object. */
    signal?: AbortSignal;
    sessionListCursor?: string | null;
    sessionListAttentionCursor?: string | null;
    sessionListPageSize?: number;
    sessionListMaxPages?: number;
    sessionListAttentionMaxPages?: number;
    /** This acquisition's first list page, already being read by the Home's shared page-one read. */
    firstPage?: Promise<SessionListPageCompat>;
    includeActiveSessionRows?: boolean;
    includeSessionListAttentionRows?: boolean;
    priorityHydrationSessionIds?: ReadonlyArray<string>;
    credentials: AuthCredentials;
    accountCurrentness?: AccountEncryptionCurrentnessResponse;
    encryption: SessionListEncryption | null;
    sessionDataKeys: Map<string, Uint8Array>;
    sessionDataKeyEnvelopes?: SessionDataKeyEnvelopeCache;
    request?: (path: string, init: RequestInit) => Promise<Response>;
    readTransport?: CapturedServerReadTransport;
    applySessions: (sessions: HydratedSession[], source?: SessionPublicationSource) => void;
    /** Valid page membership, before asynchronous Account/content processing. */
    onSnapshotObserved?: (sessionIds: string[], observation: SessionSnapshotObservation) => void;
    onSnapshotFetched?: (sessionIds: string[]) => void;
    applySessionListRenderables?: (sessions: SessionListRenderableSession[], options?: { replace?: boolean }) => void;
    cachedSessionListEntries?: Record<string, SessionListCacheEntryV1>;
    getCurrentSessionListRenderable?: CurrentSessionListRenderableLookup;
    applySessionListRenderablePatches?: (patches: readonly SessionListRenderablePatch[]) => void;
    prioritizeSessionIds?: ReadonlyArray<string>;
    activeSessionIds?: ReadonlyArray<string>;
    requiredHydrationSessionIds?: ReadonlyArray<string> | 'all';
    /** Reuse the containing Sync's gathered exact reader when required summaries are superseded. */
    hydrateRequiredSessions?: (sessionIds: readonly string[], accountCurrentness: AccountEncryptionCurrentnessResponse | undefined,
        prefetched?: SessionListFetchResult['prefetchedFullSessionReads']) => Promise<void>;
    awaitSessionListHydration?: boolean;
    publishHydrationWhenComplete?: boolean;
    sessionListEagerHydrationCount?: number;
    sessionListHydrationConcurrencyLimit?: number;
    sessionListBackgroundHydrationConcurrencyLimit?: number;
    sessionListBackgroundHydrationMaxRows?: number;
    sessionListBackgroundHydrationYieldDelayMs?: number;
    sessionListBackgroundHydrationYieldEveryRows?: number;
    sessionListBackgroundHydrationGate?: () => Promise<void>;
    sessionListBackgroundHydrationApplyBatchSize?: number;
    sessionListBackgroundHydrationApplyFlushDelayMs?: number;
    sessionListBackgroundHydrationYield?: () => Promise<void>;
    getExistingSession?: (sessionId: string) => Session | null | undefined;
    shouldContinue?: () => boolean;
    log: { log: (message: string) => void };
    clientEncryptionRequirement?: ClientEncryptionRequirement;
};

export async function fetchAndApplySessions(params: FetchAndApplySessionsParams): Promise<SessionListFetchResult> {
    const ownerContentReader = createSessionListOwnerContentReader({ credentials: params.credentials, serverId: params.serverId });
    const historyRead = params.encryption?.beginSessionRecoveryHistoryRead?.();
    try {
        return await fetchAndApplySessionsWithOwnerContent(params, ownerContentReader, historyRead);
    } finally {
        ownerContentReader.disposeHistory();
        historyRead?.dispose();
    }
}

async function fetchAndApplySessionsWithOwnerContent(
    params: FetchAndApplySessionsParams,
    ownerContentReader: ReturnType<typeof createSessionListOwnerContentReader>,
    historyRead: ReturnType<Encryption['beginSessionRecoveryHistoryRead']>,
): Promise<SessionListFetchResult> {
    const { credentials, encryption, sessionDataKeys } = params;
    const isQuerySource = params.source?.kind === 'query';
    const inlineDisplayOnly = params.contentDemand === 'list-display';
    const isListProjectionDemand = isQuerySource || inlineDisplayOnly || params.contentDemand === 'list-projection';
    // Query pages and explicit metadata inventories own list rows, not opened Sessions. Their
    // decryption still has to publish the readable summary through the same tuple-aware
    // patcher used when a heartbeat overtakes hydration; discarding it leaves cold reports
    // unnamed forever when generic background hydration is disabled.
    const applySessions = isListProjectionDemand ? (sessions: HydratedSession[]) => {
        applyHydratedSessionRenderablePatches({ sessions,
            getCurrentSessionListRenderable: params.getCurrentSessionListRenderable,
            applySessionListRenderablePatches,
            phase: 'flush', batchSize: sessions.length, flushDelayMs: 0 });
    } : params.applySessions;
    const snapshotStartedAtMs = nowMs();
    // Captured before the first request: a retirement committed after this point
    // wins over whatever this read's pages still carry for that exact Home.
    const retirementFence = captureSessionListRetirementFence();
    const isSessionCurrent = (sessionId: string) => !wasSessionRetiredSinceFence(retirementFence, params.serverId, sessionId);
    const applySessionListRenderablePatches = params.applySessionListRenderablePatches
        ? (patches: readonly SessionListRenderablePatch[]) => {
            const currentPatches = patches.filter((patch) => isSessionCurrent(patch.sessionId));
            if (currentPatches.length > 0) params.applySessionListRenderablePatches!(currentPatches);
        }
        : undefined;
    const performRequest =
        params.request
        ?? ((path: string, init: RequestInit) => serverFetch(path, init, { includeAuth: false }));
    const observationBinding = readAccountEncryptionObservationBinding(performRequest, credentials) ?? undefined;
    const wrappedRequest = bindAccountEncryptionObservation((path: string, init: RequestInit) => performRequest(path, {
        ...init,
        ...(params.signal ? { signal: params.signal } : {}),
    }), observationBinding);
    const request = readHttpConditionalTransportScope(performRequest)
        ? lendHttpConditionalTransportScope(wrappedRequest, performRequest)
        : observationBinding
            ? bindHttpConditionalTransportScope(wrappedRequest, {
                serverId: observationBinding.serverId,
                endpointUrl: observationBinding.endpointUrl,
                runtimeOrigin: observationBinding.runtimeOrigin,
                homeCarrierEndpointId: observationBinding.homeCarrierEndpointId,
            })
            : wrappedRequest;

    const sessionListPageSize = Math.max(1, Math.min(200, Math.trunc(params.sessionListPageSize ?? 50)));
    const sessionListMaxPages = Math.max(1, Math.trunc(params.sessionListMaxPages ?? 1));
    const sessionListAttentionMaxPages = Math.max(
        0,
        Math.min(
            DEFAULT_SESSION_LIST_ATTENTION_CONTINUATION_MAX_PAGES,
            Math.trunc(
                params.sessionListAttentionMaxPages
                ?? 0,
            ),
        ),
    );
    const sessions: V2SessionListResponse['sessions'] = [];
    const seenSessionIds = new Set<string>();
    const concurrencyLimit = Math.max(1, Math.trunc(params.sessionListHydrationConcurrencyLimit ?? 4));
    const backgroundHydrationConcurrencyLimit = Math.max(
        1,
        Math.trunc(
            params.sessionListBackgroundHydrationConcurrencyLimit
            ?? (isListProjectionDemand && params.awaitSessionListHydration === true ? concurrencyLimit : 1),
        ),
    );
    const backgroundHydrationYieldEveryRows = Math.max(1, Math.trunc(params.sessionListBackgroundHydrationYieldEveryRows ?? 1));
    const backgroundHydrationApplyBatchSize = Math.max(1, Math.trunc(params.sessionListBackgroundHydrationApplyBatchSize ?? 1));
    const backgroundHydrationApplyFlushDelayMs = Math.max(0, Math.trunc(params.sessionListBackgroundHydrationApplyFlushDelayMs ?? 16));
    const backgroundHydrationYield = params.sessionListBackgroundHydrationYield
        ?? (() => yieldToSessionListBackgroundHydration(params.sessionListBackgroundHydrationYieldDelayMs ?? 0));
    // Legacy ordinary owners expose a currentness predicate rather than a signal.
    // Its adapter is private to this read: no other reader can supersede it.
    const dataKeyHydrationAbortController = params.signal ? null : new AbortController();
    const dataKeyHydrationSignal = params.signal ?? dataKeyHydrationAbortController!.signal;
    const rawShouldContinue = params.shouldContinue ?? (() => true);
    let requiredHydrationFailed = false;
    const shouldContinue = () => {
        if (requiredHydrationFailed || dataKeyHydrationSignal.aborted) return false;
        const canContinue = rawShouldContinue();
        if (!canContinue) {
            dataKeyHydrationAbortController?.abort();
        }
        return canContinue;
    };
    let usedLegacyV1Snapshot = false;

    let cursor: string | null = params.sessionListCursor !== undefined
        ? params.sessionListCursor
        : params.source?.kind === 'query'
            ? params.source.body.cursor ?? null
            : null;
    const requestedAttentionCursor = params.sessionListAttentionCursor !== undefined
        ? params.sessionListAttentionCursor
        : params.source?.kind === 'query'
            ? params.source.body.attentionCursor ?? null
            : null;
    const isAttentionContinuation = typeof requestedAttentionCursor === 'string' && requestedAttentionCursor.length > 0;
    const includeSessionListAttentionRows = params.source?.kind === 'query'
        ? params.source.body.includeAttention === true
        : params.includeSessionListAttentionRows === true;
    const seenCursors = new Set<string>();
    let fetchedPages = 0;
    let nextCursorForMore: string | null = cursor;
    let hasNextForMore = false;
    let attentionNextCursor: string | null = null;
    let attentionHasNext = false;
    let fetchedAttentionPages = 0;
    let source: 'v2' | 'v1' = 'v2';
    let accountCurrentness: AccountEncryptionCurrentnessResponse | AccountEncryptionIdentity | undefined = params.accountCurrentness;
    ownerContentReader.setCurrentness(accountCurrentness);
    const prepareRetainedOwnerMetadata = async (rows: Iterable<SessionListRow>) => {
        if (!ownerContentReader.canReadHistory()) return;
        const reads = [];
        for (const row of rows) {
            if (row.metadataLayoutVersion !== 1 || row.ownerMetadata?.t !== 'encrypted'
                || !isSessionCurrent(row.id) || readSessionAccessRole(row, { allowLegacy: true }) !== 'owner') continue;
            const previous = params.getCurrentSessionListRenderable?.(row.id)?.[SESSION_OWNER_METADATA_PROJECTION]
                ?? params.getExistingSession?.(row.id)?.[SESSION_OWNER_METADATA_PROJECTION];
            if (previous?.canReuse?.({ credentials, accountCurrentness, accountMode: accountCurrentness?.mode,
                ownerMetadataEnvelope: row.ownerMetadata })) continue;
            reads.push(ownerContentReader.prepareAccountOwnerMetadata(row.ownerMetadata.c));
        }
        await Promise.all(reads);
    };
    // Acquire only when returned rows need owner metadata or recipient readiness.
    // The Session server already admits mode before disclosure. Reuse its live
    // socket identity; independent/unsubscribed reads retain the HTTP fallback.
    let currentnessRead: Promise<AccountEncryptionIdentity> | undefined;
    const readAccountCurrentness = () => currentnessRead ??= fetchAccountEncryptionIdentity(credentials, {
        request,
        ...(params.readTransport ? { readTransport: params.readTransport } : {}),
        usage: 'identity',
        signal: params.signal,
    });
    let metadataUpgradeRequiredCount = 0;
    let membershipUnavailableReason: SessionListFetchResult['membershipUnavailableReason'];
    let snapshotObservationCursor: number | undefined;
    const fullRows = new Map<string, V2SessionRecord>();
    const fullReadObservationCursors = new Map<string, number>();
    const currentProjectionReadIds = new Set<string>();
    const failedFullSessionReads = new Map<string, import('./sessionById').SessionByIdPrefetchedRead>();
    const buildFetchResult = (): SessionListFetchResult => ({
        prefetchedFullSessionReads: new Map([
            ...failedFullSessionReads,
            ...[...fullRows].map(([id, row]) => [id,
                {
                    detail: { status: 200 as const, body: { session: row, observationCursor: fullReadObservationCursors.get(id) } },
                    ...(currentProjectionReadIds.has(id) ? { accessProjectionVersion: 1 as const } : {}),
                }] as const),
        ]),
        sessionIds: sessions.map((session) => session.id).filter(isSessionCurrent),
        isSessionCurrent,
        nextCursor: nextCursorForMore,
        hasNext: hasNextForMore,
        attentionNextCursor,
        attentionHasNext,
        current: shouldContinue(),
        source,
        // An identity has no Account/Settings cursors and cannot seed an exact
        // operation. Only an explicitly supplied witness may leave as one.
        ...(params.accountCurrentness ? { accountCurrentness: params.accountCurrentness } : {}),
        metadataUpgradeRequiredCount,
        membershipUnavailableReason,
    });
    const appendRows = (rows: V2SessionListResponse['sessions']): void => {
        for (const row of rows) {
            if (seenSessionIds.has(row.id)) continue;
            seenSessionIds.add(row.id);
            if (isQuerySource && params.candidateStartedBy && matchSessionListStartedByV1(
                params.candidateStartedBy.selection,
                readSessionListStartedByV1({ origin: row.origin, ownerAccountId: row.ownerAccountId,
                    viewerAccountId: params.candidateStartedBy.viewerAccountId }),
            ) === 'miss') continue;
            sessions.push(row);
        }
    };

    const initialSessionListPath = !isQuerySource && !cursor && !params.sessionListPath
        ? buildSessionListInitialPath({
            includeAttentionRows: includeSessionListAttentionRows,
        })
        : undefined;

    const needsActiveSessionRows = !isQuerySource && params.includeActiveSessionRows === true && !cursor && !params.sessionListPath;
    const carriedPage = needsActiveSessionRows && params.firstPage
        ? await awaitUnlessAborted(params.firstPage, params.signal)
        : undefined;
    if (needsActiveSessionRows && carriedPage?.includedActive !== true) {
        const activePageFields = {
            loadedSessions: sessions.length,
            limit: 500,
            cursorPresent: 0,
            activePage: 1,
            listPage: 0,
        };
        const activePage = await syncPerformanceTelemetry.measureAsync(
            'sync.sessions.snapshot.fetchPage',
            activePageFields,
            async () => fetchSessionListPageCompat({
                request,
                token: credentials.token,
                credentials,
                serverId: params.serverId,
                sessionListPath: '/v2/sessions/active',
                cursor: null,
                limit: 500,
                allowLegacyV1Fallback: false,
                telemetryFields: activePageFields,
            }),
        );
        appendRows(activePage.sessions);
        metadataUpgradeRequiredCount += activePage.metadataUpgradeRequiredCount;
        membershipUnavailableReason ??= activePage.membershipUnavailableReason;
    }

    while (fetchedPages < sessionListMaxPages) {
        const pageLimit = sessionListPageSize;
        const fetchPageFields = {
            loadedSessions: sessions.length,
            limit: pageLimit,
            cursorPresent: cursor ? 1 : 0,
            activePage: 0,
            listPage: 1,
        };
        const firstPage = fetchedPages === 0 ? params.firstPage : undefined;
        const page = (fetchedPages === 0 ? carriedPage : undefined) ?? (firstPage ? await awaitUnlessAborted(firstPage, params.signal) : await syncPerformanceTelemetry.measureAsync(
            'sync.sessions.snapshot.fetchPage',
            fetchPageFields,
            async () => fetchSessionListPageCompat({
                request,
                token: credentials.token,
                credentials,
                serverId: params.serverId,
                source: params.source,
                sessionListPath: params.sessionListPath ?? initialSessionListPath,
                cursor: isAttentionContinuation ? undefined : cursor,
                attentionCursor: isAttentionContinuation ? requestedAttentionCursor : undefined,
                limit: pageLimit,
                allowLegacyV1Fallback: (params.sessionListPath ?? initialSessionListPath) ? false : undefined,
                telemetryFields: fetchPageFields,
            }),
        ));

        let shouldStopAfterPage = false;
        let nextCursor: string | null = cursor;
        syncPerformanceTelemetry.measure(
            'sync.sessions.snapshot.fetchPage.process',
            {
                ...fetchPageFields,
                fetchedSessions: page.sessions.length,
                totalRows: sessions.length + page.sessions.length,
                hasNext: page.hasNext ? 1 : 0,
                nextCursorPresent: page.nextCursor ? 1 : 0,
                sourceV2: page.source === 'v2' ? 1 : 0,
                sourceV1: page.source === 'v1' ? 1 : 0,
            },
            () => {
                appendRows(page.sessions);
                if (fetchedPages === 0) snapshotObservationCursor = page.observationCursor;
                else if (snapshotObservationCursor !== undefined && page.observationCursor !== undefined) {
                    snapshotObservationCursor = Math.min(snapshotObservationCursor, page.observationCursor);
                } else snapshotObservationCursor = undefined;
                metadataUpgradeRequiredCount += page.metadataUpgradeRequiredCount;
                membershipUnavailableReason ??= page.membershipUnavailableReason;
                source = page.source;
                if (page.source === 'v1') {
                    usedLegacyV1Snapshot = true;
                }
                if (isAttentionContinuation) {
                    attentionNextCursor = page.attentionNextCursor;
                    attentionHasNext = page.attentionHasNext;
                    fetchedAttentionPages += 1;
                    shouldStopAfterPage = true;
                } else {
                    shouldStopAfterPage = !page.hasNext || !page.nextCursor || page.source === 'v1';
                    nextCursor = page.nextCursor;
                    nextCursorForMore = page.nextCursor;
                    // Missing continuation is incomplete coverage, never proof that this is the last page.
                    hasNextForMore = page.hasNext === true && page.source === 'v2';
                    if (fetchedPages === 0 && includeSessionListAttentionRows) {
                        attentionNextCursor = page.attentionNextCursor;
                        attentionHasNext = page.attentionHasNext;
                    }
                }
            },
        );

        fetchedPages += 1;
        if (shouldStopAfterPage) break;
        if (nextCursor && seenCursors.has(nextCursor)) break;
        if (nextCursor) seenCursors.add(nextCursor);
        cursor = nextCursor;
    }

    if (
        includeSessionListAttentionRows
        && source === 'v2'
    ) {
        const seenAttentionCursors = new Set<string>();

        while (
            attentionHasNext
            && attentionNextCursor
            && fetchedAttentionPages < sessionListAttentionMaxPages
        ) {
            if (seenAttentionCursors.has(attentionNextCursor)) break;
            seenAttentionCursors.add(attentionNextCursor);

            const attentionPage = await fetchSessionListPageCompat({
                request,
                token: credentials.token,
                credentials,
                serverId: params.serverId,
                source: params.source,
                sessionListPath: isQuerySource ? undefined : DEFAULT_SESSION_LIST_PATH,
                cursor: null,
                attentionCursor: attentionNextCursor,
                limit: sessionListPageSize,
                allowLegacyV1Fallback: false,
            });
            appendRows(attentionPage.sessions);
            metadataUpgradeRequiredCount += attentionPage.metadataUpgradeRequiredCount;
            membershipUnavailableReason ??= attentionPage.membershipUnavailableReason;
            fetchedAttentionPages += 1;
            attentionNextCursor = attentionPage.attentionNextCursor;
            attentionHasNext = attentionPage.attentionHasNext;
        }
    }

    if (params.clientEncryptionRequirement === 'require_e2ee') {
        for (let index = sessions.length - 1; index >= 0; index -= 1) {
            const session = sessions[index];
            if (session && !isSessionEncryptionModeAllowedByClientRequirement(
                params.clientEncryptionRequirement,
                session.encryptionMode === 'plain' ? 'plain' : 'e2ee',
            )) {
                sessions.splice(index, 1);
            }
        }
    }

    const cachedSessionListEntries = params.cachedSessionListEntries ?? {};
    const fetchedSessionIds = sessions.map((session) => session.id);
    const fetchedSessionIdSet = new Set(fetchedSessionIds);
    let retainedCachedSessionIds = usedLegacyV1Snapshot
        ? Object.keys(cachedSessionListEntries).filter((sessionId) => (
            !fetchedSessionIdSet.has(sessionId)
            && isSessionCurrent(sessionId)
        ))
        : [];
    if (!isQuerySource && shouldContinue()) {
        params.onSnapshotObserved?.([...fetchedSessionIds.filter(isSessionCurrent), ...retainedCachedSessionIds], {
            observationCursor: snapshotObservationCursor,
            hasNext: hasNextForMore,
            nextCursor: nextCursorForMore,
            metadataUpgradeRequiredCount,
            append: Boolean(params.sessionListCursor || params.sessionListAttentionCursor),
        });
    }

    if (
        !accountCurrentness
        && sessions.some((row) => {
            const ownerMetadataEnvelope = row.ownerMetadata;
            return readSessionMetadataLayoutVersion(row.metadataLayoutVersion) === 1
            && readSessionAccessRole(row, { allowLegacy: true }) === 'owner'
            && (isCompactSessionListRow(row) || ownerMetadataEnvelope != null);
        })
    ) {
        accountCurrentness = await readAccountCurrentness();
        ownerContentReader.setCurrentness(accountCurrentness);
        if (!shouldContinue()) return buildFetchResult();
    }

    if (accountCurrentness?.rotatedContentKeyFingerprint && sessions.some(row =>
        row.metadataLayoutVersion === 1 && readSessionAccessRole(row, { allowLegacy: true }) === 'owner')) {
        await ownerContentReader.prepareRotatedMaterial(encryption, dataKeyHydrationSignal, historyRead);
        await prepareRetainedOwnerMetadata(sessions);
        if (!shouldContinue()) return buildFetchResult();
    }

    const sessionsNeedingEncryption = sessions.filter((session) => session.encryptionMode !== 'plain');
    const sessionDataKeyEnvelopes = params.sessionDataKeyEnvelopes;
    const admissionScope = resolveDocumentAdmissionScope(params.serverId, credentials, accountCurrentness);
    const ownerMetadataDemand = params.requireListOwnerMetadata && accountCurrentness
        ? { credentials, accountCurrentness, isCurrent: shouldContinue }
        : undefined;

    // Account processing may have yielded after the membership observation.
    // A retirement in that interval also fences retained legacy rows.
    if (retainedCachedSessionIds.length > 0) {
        retainedCachedSessionIds = retainedCachedSessionIds.filter(isSessionCurrent);
    }

    const shouldApplyRenderables = typeof params.applySessionListRenderables === 'function';
    let appliedRenderableCount = 0;
    const requiredHydrationSessionIds = new Set(
        (params.requiredHydrationSessionIds === 'all' ? fetchedSessionIds : params.requiredHydrationSessionIds ?? [])
            .map((sessionId) => String(sessionId ?? '').trim())
            .filter(Boolean),
    );
    const requiredSnapshotRows = countRowsWithIds(sessions, requiredHydrationSessionIds);
    const backgroundSnapshotRows = countBackgroundRows(sessions.length, requiredSnapshotRows);

    if (!shouldContinue()) {
        return buildFetchResult();
    }
    // Rows and membership only: a Session this exact Home retired (deleted or
    // revoked) while the pages were in flight is not reinserted, and the rest of the
    // page still applies. From here to the renderable application below is
    // synchronous, so no later retirement can slip between this check and the store.
    for (let index = sessions.length - 1; index >= 0; index -= 1) {
        const row = sessions[index];
        if (row && !isSessionCurrent(row.id)) {
            sessions.splice(index, 1);
        }
    }
    if (!isQuerySource) {
        params.onSnapshotFetched?.([...sessions.map((row) => row.id), ...retainedCachedSessionIds]);
    }
    const admissionByRow = new WeakMap<SessionListRow, SessionListDocumentAdmission>();
    const readRowAdmission = (row: SessionListRow): SessionListDocumentAdmission => {
        const cached = admissionByRow.get(row);
        if (cached) return cached;
        const computed = documentAdmission(row, admissionScope);
        admissionByRow.set(row, computed);
        return computed;
    };
    const accessByRow = new WeakMap<SessionListRow, Readonly<{ value: ReturnType<typeof normalizeSessionAccessProjection> }>>();
    const readRowAccess = (row: SessionListRow): ReturnType<typeof normalizeSessionAccessProjection> => {
        const cached = accessByRow.get(row);
        if (cached) return cached.value;
        const computed = normalizeSessionAccessProjection(row, { allowLegacy: true });
        accessByRow.set(row, { value: computed });
        return computed;
    };
    const observedSessions = sessions.flatMap(row => {
        const existing = params.getExistingSession?.(row.id);
        const previous = existing?.[SESSION_LIST_DOCUMENT_ADMISSION];
        const descriptor = readRowAdmission(row);
        if (!existing || !previous || !sameDocumentAdmission(previous, descriptor)) return [];
        const observed = mergeSessionListDocumentObservations(previous, descriptor);
        if (observed.observedMetadataVersion === previous.observedMetadataVersion
            && observed.observedAgentStateVersion === previous.observedAgentStateVersion) return [];
        return [{ ...existing, [SESSION_LIST_DOCUMENT_ADMISSION]: observed }];
    });
    // Descriptor demand changes no opened document, tuple, or publication clock.
    if (observedSessions.length) params.applySessions(observedSessions, 'projection');
    const queryDisplayBases = isQuerySource && params.getCurrentSessionListRenderable
        ? new Map<string, Readonly<{
            renderable: SessionListRenderableSession;
            previous: ReturnType<CurrentSessionListRenderableLookup>;
        }>>()
        : undefined;
    const readPageRow = (row: SessionListRow) => {
        const previous = params.getCurrentSessionListRenderable?.(row.id);
        const staged = queryDisplayBases?.get(row.id);
        if (staged && staged.previous === previous) return staged.renderable;
        const renderable = buildRenderableFromRowAndCache(row, credentials, accountCurrentness, cachedSessionListEntries[row.id],
            params.getExistingSession?.(row.id), previous, admissionScope, ownerContentReader, readRowAdmission(row));
        queryDisplayBases?.set(row.id, { renderable, previous });
        return renderable;
    };
    const publishRenderablePage = (renderables: SessionListRenderableSession[]) => {
        appliedRenderableCount = renderables.length;
        const staleMetadataPreservedRows = countStaleMetadataPreservedRows(
            renderables,
            params.getCurrentSessionListRenderable,
        );
        syncPerformanceTelemetry.measure(
            'sync.sessions.snapshot.applyRenderables',
            {
                sessions: renderables.length,
                requiredRows: requiredSnapshotRows,
                backgroundRows: countBackgroundRows(renderables.length, requiredSnapshotRows),
            },
            () => params.applySessionListRenderables!(renderables, { replace: true }),
        );
        recordFirstUsableListTelemetry({
            snapshotStartedAtMs,
            sessions,
            renderables,
            cachedSessionListEntries,
            requiredHydrationSessionIds,
            staleMetadataPreservedRows,
            serverIdPresent: typeof params.serverId === 'string' && params.serverId.trim().length > 0 ? 1 : 0,
        });
    };
    const buildRenderablePage = (
        pageRows: SessionListRow[],
        cachedIds: string[],
        readRenderable: (row: SessionListRow) => SessionListRenderableSession,
    ) => syncPerformanceTelemetry.measure(
        'sync.sessions.snapshot.renderableBuild',
        {
            sessions: pageRows.length,
            cachedEntries: Object.keys(cachedSessionListEntries).length,
            retainedCachedSessions: cachedIds.length,
            requiredRows: requiredSnapshotRows,
            backgroundRows: backgroundSnapshotRows,
        },
        () => [
            ...pageRows.map(readRenderable),
            ...cachedIds.map(id => buildRenderableFromCachedEntry(cachedSessionListEntries[id]!)),
        ],
    );
    if (shouldApplyRenderables && !queryDisplayBases) {
        publishRenderablePage(buildRenderablePage(sessions, retainedCachedSessionIds, readPageRow));
    }

    if (!shouldContinue()) {
        return buildFetchResult();
    }

    const priorityHydrationSessionIds = new Set(normalizeSessionListHydrationSessionIds(params.priorityHydrationSessionIds));
    const hydrationPriority = orderRowsForSessionListHydration({
        rows: sessions.filter(row => isSessionCurrent(row.id)),
        requiredSessionIds: requiredHydrationSessionIds,
        routeSessionIds: params.prioritizeSessionIds,
        activeSessionIds: params.activeSessionIds,
        prioritySessionIds: priorityHydrationSessionIds,
        eagerHydrationCount: params.sessionListEagerHydrationCount,
        maxBackgroundHydrationRows: params.sessionListBackgroundHydrationMaxRows,
    });
    const demandedSessionIds = new Set(hydrationPriority.rows.map(row => row.id));
    // A row is demanded because it is required, routed, active, prioritised or shown, or because the
    // caller declared list projection or inline display. A query page that declares nothing owns no row it does not show.
    const hasInteractiveRowDemand = (id: string) => isSessionListRowVisible(id, params.serverId)
        || resolveSessionLiveConsumption(id, params.serverId).isFullContentConsumer;
    const hasDisplayDemand = (id: string) => inlineDisplayOnly || params.contentDemand === 'list-projection'
        || demandedSessionIds.has(id) || hasInteractiveRowDemand(id);
    // Gather before awaiting: compact omissions never enter the full-document opener.
    // The transport owner chunks at the real body boundary and shares pending reads.
    const openedDisplayRows = new Map<string, SessionListRenderableSession>();
    const readCurrentDisplay = (id: string) => openedDisplayRows.get(id) ?? params.getCurrentSessionListRenderable?.(id);
    const readInlineDisplayBase = (row: SessionListRow) =>
        queryDisplayBases ? readPageRow(row) : readCurrentDisplay(row.id);
    const encryptionScope: EncryptionScopeInput = typeof params.serverId === 'string' && params.serverId.trim().length > 0
        ? { serverId: params.serverId.trim() } : {};
    let capturedEncryptionGeneration = encryption?.getCurrentEncryptionGenerationScope?.(encryptionScope) ?? null;
    const isDataKeyHydrationCurrent = () => shouldContinue() && (!capturedEncryptionGeneration
        || encryption?.isCurrentEncryptionGenerationScope?.(capturedEncryptionGeneration) !== false);
    const dataKeyHydrationScope: EncryptionScopeInput = { ...encryptionScope, signal: dataKeyHydrationSignal,
        shouldContinue: isDataKeyHydrationCurrent, recoveryHistory: historyRead };
    // Both display and full-document demand use the same speculative key publication owner.
    // Clone lazily on the first non-empty key-hydration pass so cache-warm / plain lists skip Map copies.
    let stagedSessionDataKeys: Map<string, Uint8Array> | undefined;
    let stagedSessionDataKeyEnvelopes: SessionDataKeyEnvelopeCache | undefined;
    const getStagedSessionDataKeys = () => (stagedSessionDataKeys ??= new Map(sessionDataKeys));
    const getStagedSessionDataKeyEnvelopes = () => (
        sessionDataKeyEnvelopes
            ? (stagedSessionDataKeyEnvelopes ??= new Map(sessionDataKeyEnvelopes))
            : undefined
    );
    const needsDisplayHydration = (row: SessionListRow, currentRenderable: SessionListRenderableSession | undefined | null) =>
        needsWarmHydration({ row, cachedEntry: cachedSessionListEntries[row.id],
            existingSession: params.getExistingSession?.(row.id), currentRenderable,
            admissionScope, precomputedAdmission: readRowAdmission(row) });
    const displayCandidates = sessions.flatMap(row => {
        if (!shouldApplyRenderables || !isCompactSessionListRow(row) || !isSessionCurrent(row.id)
            || row.displayProjectionV1 == null || !needsDisplayHydration(row, readInlineDisplayBase(row))) return [];
        const admitted = validateSessionDisplayProjectionV1({ projection: row.displayProjectionV1,
            metadataVersion: row.metadataVersion, metadataLayoutVersion: row.metadataLayoutVersion,
            sessionMode: row.encryptionMode === 'plain' ? 'plain' : 'e2ee', accountMode: accountCurrentness?.mode });
        return admitted.ok && (row.metadataAudience !== 'owner' || admitted.projection.owner != null)
            ? [{ row, projection: admitted.projection }] : [];
    });
    const encryptedDisplayRows = displayCandidates.filter(({ row }) => row.encryptionMode !== 'plain'
        && hasDisplayDemand(row.id)).map(({ row }) => row);
    if (encryptedDisplayRows.length > 0) {
        const inlineIds = new Set(encryptedDisplayRows.map(row => row.id));
        if (!inlineDisplayOnly) {
            // Compact and detail responses carry the same viewer envelope. Open demanded keys
            // together, leaving non-inline keys staged until their detail response admits them.
            for (const row of sessions) {
                if (isCompactSessionListRow(row) && row.encryptionMode !== 'plain' && row.dataEncryptionKey != null
                    && !inlineIds.has(row.id) && isSessionCurrent(row.id) && hasInteractiveRowDemand(row.id)
                    && needsDisplayHydration(row, readCurrentDisplay(row.id))) encryptedDisplayRows.push(row);
            }
        }
        if (!(await hydrateDataKeyRows(encryptedDisplayRows, inlineIds))) return buildFetchResult();
    }
    for (const { row, projection } of displayCandidates) {
        if (!isDataKeyHydrationCurrent()) return buildFetchResult();
        if (!isSessionCurrent(row.id)) continue;
        const descriptor = readRowAdmission(row);
        const readPrevious = () => {
            const incumbent = readInlineDisplayBase(row);
            return sameDocumentAdmission(incumbent?.[SESSION_LIST_DOCUMENT_ADMISSION], descriptor) ? incumbent : undefined;
        };
        const isCurrentDisplay = (previous: ReturnType<typeof readPrevious>) =>
            classifySessionTupleApplyCurrentness(previous, row).metadataCurrent
            && !hasNewerObservedSessionMetadata({
                metadataVersion: row.metadataVersion, metadataLayoutVersion: row.metadataLayoutVersion,
                [SESSION_LIST_DOCUMENT_ADMISSION]: previous?.[SESSION_LIST_DOCUMENT_ADMISSION],
            });
        let previous = readPrevious();
        if (!isCurrentDisplay(previous)) continue;
        const previousOwner = previous?.[SESSION_LIST_DOCUMENT_ADMISSION]?.[SESSION_LIST_OPENED_OWNER_DISPLAY];
        const ownerCiphertext = projection.owner?.t === 'encrypted' ? projection.owner.c : undefined;
        const crypto = createSessionDisplayCrypto({ sessionMode: row.encryptionMode === 'plain' ? 'plain' : 'e2ee',
            accountMode: accountCurrentness?.mode, credentials, sessionEncryption: encryption?.getSessionEncryption(row.id) });
        // The admission scope binds the exact Home, credentials, Account identity and Session audience.
        // Compare ciphertext bytes across decoded wire objects; a visible row's shared leaf is admitted separately.
        let owner = row.metadataAudience === 'owner'
            ? previousOwner && ownerCiphertext !== undefined && previousOwner.ciphertext === ownerCiphertext
                ? { ok: true as const, display: previousOwner.display }
                : accountCurrentness ? ownerContentReader.openOwnerDisplay(projection.owner)
                    : { ok: false as const, reason: 'crypto_unavailable' as const }
            : undefined;
        if (owner?.ok === false && owner.reason === 'invalid_ciphertext' && projection.owner?.t === 'encrypted'
            && ownerContentReader.canReadHistory()) {
            owner = await ownerContentReader.openAccountOwnerDisplayFromHistory(projection.owner) ?? owner;
            if (!isDataKeyHydrationCurrent()) return buildFetchResult();
            if (!isSessionCurrent(row.id)) continue;
            previous = readPrevious();
            if (!isCurrentDisplay(previous)) continue;
        }
        const openedOwner = owner?.ok
            ? previousOwner?.display === owner.display && previousOwner.sourceMetadataVersion === projection.sourceMetadataVersion
                ? previousOwner
                : { sourceMetadataVersion: projection.sourceMetadataVersion, ciphertext: ownerCiphertext, display: owner.display }
            : undefined;
        const displayDemanded = row.encryptionMode === 'plain' || hasDisplayDemand(row.id);
        // Account-owned names/visibility do not demand the independent Session cipher.
        // An owner-only semantic projection carries no opened shared-document witness.
        if (!displayDemanded) {
            if (!owner?.ok) continue;
            if (openedOwner === previousOwner && openedOwner !== undefined) continue;
            const access = readRowAccess(row);
            const source = { ...row, serverId: params.serverId ?? previous?.serverId,
                metadata: null, ownerMetadataView: null, agentState: null, metadataUndecided: true,
                metadataVersion: previous?.metadataVersion ?? 0, agentStateVersion: previous?.agentStateVersion ?? 0,
                access, accessLevel: normalizeAccessLevel(access?.level), canApprovePermissions: access?.capabilities.approveRuntimePermissions,
                thinking: row.thinking === true, thinkingAt: row.thinkingAt ?? 0,
                presence: previous?.presence, optimisticThinkingAt: previous?.optimisticThinkingAt ?? null,
                encryptedContentAvailability: previous?.encryptedContentAvailability,
                [SESSION_OWNER_METADATA_PROJECTION]: null,
                [SESSION_LIST_DOCUMENT_ADMISSION]: openedOwner ? { ...descriptor, [SESSION_LIST_OPENED_OWNER_DISPLAY]: openedOwner } : descriptor,
            } as SessionListRenderableSource;
            openedDisplayRows.set(row.id, buildSessionListRenderableFromSession(source, previous ?? undefined, undefined, undefined,
                { shared: { v: 1 }, owner: { v: 1, name: owner.display.name, hiddenSystemSession: owner.display.hiddenSystemSession,
                    systemSessionKind: owner.display.systemSessionKind } }));
            continue;
        }
        const shared = await crypto.openSharedDisplay(projection.shared);
        if (!isDataKeyHydrationCurrent()) return buildFetchResult();
        if (!isSessionCurrent(row.id)) continue;
        if (!shared.ok || (owner && !owner.ok)) {
            console.info(`[sessionsSnapshot] Display projection unavailable for ${row.id}: ${!shared.ok ? shared.reason : owner && !owner.ok ? owner.reason : 'invalid_envelope'}`);
            continue;
        }
        previous = readPrevious();
        if (!isCurrentDisplay(previous)) continue;
        const observed = mergeSessionListDocumentObservations(previous?.[SESSION_LIST_DOCUMENT_ADMISSION] ?? descriptor, descriptor);
        const admission = admitOpenedSessionListDisplayProjection(openedOwner === observed[SESSION_LIST_OPENED_OWNER_DISPLAY] ? observed
            : { ...observed, [SESSION_LIST_OPENED_OWNER_DISPLAY]: openedOwner }, row.metadataVersion);
        const access = readRowAccess(row);
        const source = { ...row, serverId: params.serverId ?? previous?.serverId,
            metadata: null, ownerMetadataView: null, agentState: null, metadataUndecided: true,
            agentStateVersion: previous?.agentStateVersion ?? 0, access,
            accessLevel: normalizeAccessLevel(access?.level), canApprovePermissions: access?.capabilities.approveRuntimePermissions,
            encryptedContentAvailability: 'ready', thinking: row.thinking === true, thinkingAt: row.thinkingAt ?? 0,
            lockedDisplayTitle: previous?.lockedDisplayTitle,
            presence: previous?.presence, optimisticThinkingAt: previous?.optimisticThinkingAt ?? null,
            [SESSION_OWNER_METADATA_PROJECTION]: null, [SESSION_LIST_DOCUMENT_ADMISSION]: admission,
        } as SessionListRenderableSource;
        openedDisplayRows.set(row.id, buildSessionListRenderableFromSession(source, previous ?? undefined, undefined, undefined,
            { shared: shared.display, ...(owner?.ok ? { owner: owner.display } : {}) }));
    }
    if (shouldApplyRenderables && queryDisplayBases) {
        if (!isDataKeyHydrationCurrent()) return buildFetchResult();
        // Only inline displays need a base before this point. Build the remaining rows
        // against the live store once, after any overlapping reads have been admitted.
        const renderables = buildRenderablePage(
            sessions.filter(row => isSessionCurrent(row.id)),
            retainedCachedSessionIds.filter(isSessionCurrent),
            (row) => {
                const base = readPageRow(row);
                const opened = openedDisplayRows.get(row.id);
                return opened ? applySessionListRenderablePatch(base, opened) : base;
            },
        );
        queryDisplayBases.clear();
        openedDisplayRows.clear();
        publishRenderablePage(renderables);
    }
    const displayDemand: CompactSessionListRow[] = [];
    const ownerVisibilityDemand: CompactSessionListRow[] = [];
    if (!inlineDisplayOnly && shouldApplyRenderables) {
        for (const row of sessions) {
            if (!isCompactSessionListRow(row) || !isSessionCurrent(row.id)) continue;
            const current = readCurrentDisplay(row.id);
            if (hasDisplayDemand(row.id)) {
                if (needsDisplayHydration(row, current)) displayDemand.push(row);
            } else if (row.metadataLayoutVersion === 1
                && row.metadataAudience === 'owner' && row.displayProjectionV1 == null
                && (current?.metadataVersion !== row.metadataVersion
                    || current[SESSION_OWNER_METADATA_PROJECTION]?.kind !== 'owner')
                && needsDisplayHydration(row, current)) {
                // The historical row needs Account-owned visibility before it can enter the viewport.
                ownerVisibilityDemand.push(row);
            }
        }
    }
    const displayDemandIds = new Set(displayDemand.map(row => row.id));
    const compactDemand = inlineDisplayOnly ? [] : sessions.filter(row => isCompactSessionListRow(row) && isSessionCurrent(row.id)
        && (!shouldApplyRenderables || displayDemandIds.has(row.id)
            || (demandedSessionIds.has(row.id) && needsWarmHydration({ row,
                cachedEntry: cachedSessionListEntries[row.id], existingSession: params.getExistingSession?.(row.id),
                currentRenderable: readCurrentDisplay(row.id),
                isRequiredHydrationRow: requiredHydrationSessionIds.has(row.id) && !isListProjectionDemand,
                fullDocumentDemand: !isListProjectionDemand, admissionScope, precomputedAdmission: readRowAdmission(row), ownerMetadataDemand }))));
    const accessProjectionVersion = compactDemand.length || ownerVisibilityDemand.length
        ? readSessionDetailAccessProjectionVersion(params.serverId) : undefined;
    const snapshotRead = {
        request: (path: string, init: RequestInit) => request(path, { ...init,
            headers: { ...Object.fromEntries(new Headers(init.headers)), Authorization: `Bearer ${credentials.token}` } }),
        readTransport: params.readTransport, accessProjectionVersion,
        includeSnapshot: true, includeTurns: false, includeMessages: false, signal: params.signal,
        assertCurrent: () => { if (!shouldContinue()) throw Object.assign(new Error('Session list read superseded'), { name: 'AbortError' }); },
    };
    if (compactDemand.length) {
        const parts = await readSessionParts({ ...snapshotRead, sessionIds: compactDemand.map(row => row.id) });
        for (const row of compactDemand) {
            const detail = parts.get(row.id)?.detail;
            if (!isSessionCurrent(row.id)) continue;
            if (detail?.status !== 200) {
                if (detail) failedFullSessionReads.set(row.id, { detail, accessProjectionVersion });
                continue;
            }
            fullRows.set(row.id, detail.body.session);
            if (accessProjectionVersion === 1) currentProjectionReadIds.add(row.id);
            if (detail.body.observationCursor !== undefined) fullReadObservationCursors.set(row.id, detail.body.observationCursor);
        }
    }
    const ownerVisibilityRows = new Map<string, V2SessionRecord>();
    if (ownerVisibilityDemand.length) {
        try {
            const parts = await readSessionParts({ ...snapshotRead, ownerMetadataOnly: true,
                sessionIds: ownerVisibilityDemand.map(row => row.id) });
            for (const [id, part] of parts) {
                if (part.detail?.status === 200 && isSessionCurrent(id)) ownerVisibilityRows.set(id, part.detail.body.session);
            }
        } catch (error) {
            // A failed owner projection leaves visibility undecided. Inline siblings still have usable addresses.
            if (!(error instanceof SessionPartsHttpError || error instanceof SessionPartsInvalidResponseError)) throw error;
        }
    }
    for (const row of sessions) {
        const sessionId = row.id;
        if (!isCompactSessionListRow(row)) fullRows.set(sessionId, row);
    }
    const snapshotRows = [...fullRows.values(), ...ownerVisibilityRows.values()];
    if (!accountCurrentness && snapshotRows.some(row => row.metadataLayoutVersion === 1
        && readSessionAccessRole(row, { allowLegacy: true }) === 'owner' && row.ownerMetadata != null)) {
        accountCurrentness = await readAccountCurrentness();
        ownerContentReader.setCurrentness(accountCurrentness);
        if (!shouldContinue()) return buildFetchResult();
    }
    if (accountCurrentness?.rotatedContentKeyFingerprint && snapshotRows.some(row =>
        row.metadataLayoutVersion === 1 && readSessionAccessRole(row, { allowLegacy: true }) === 'owner')) {
        await ownerContentReader.prepareRotatedMaterial(encryption, dataKeyHydrationSignal, historyRead);
        await prepareRetainedOwnerMetadata(snapshotRows);
    }
    // Detached hydration consumes the already decoded documents, with no access to the borrowed history keys.
    ownerContentReader.disposeHistory();
    if (!isDataKeyHydrationCurrent()) return buildFetchResult();

    // Historical rows and encrypted rows whose display demand ended can show
    // their Account-owned name without opening a Session key.
    for (const row of [...ownerVisibilityDemand, ...displayDemand]) {
        const visibilityRow = ownerVisibilityRows.get(row.id)
            ?? (row.encryptionMode !== 'plain' && !hasDisplayDemand(row.id) ? fullRows.get(row.id) : undefined);
        if (!visibilityRow || !isSessionCurrent(row.id) || !shouldContinue()) continue;
        const previous = readCurrentDisplay(row.id);
        if (previous && !classifySessionTupleApplyCurrentness(previous, visibilityRow).metadataCurrent) continue;
        const opened = {
            ...buildRenderableFromRowAndCache(visibilityRow, credentials, accountCurrentness,
                cachedSessionListEntries[row.id], params.getExistingSession?.(row.id), previous, admissionScope, ownerContentReader),
            [SESSION_LIST_DOCUMENT_ADMISSION]: documentAdmission(row, admissionScope),
        };
        // The narrow projection omits viewer and other page-owned state.
        openedDisplayRows.set(row.id, previous && ownerVisibilityRows.has(row.id)
            ? applySessionListRenderablePatch(previous, {
                metadata: opened.metadata,
                metadataLayoutVersion: opened.metadataLayoutVersion,
                metadataVersion: opened.metadataVersion,
                metadataUnavailable: opened.metadataUnavailable,
                encryptedContentAvailability: opened.encryptedContentAvailability,
                [SESSION_OWNER_METADATA_PROJECTION]: opened[SESSION_OWNER_METADATA_PROJECTION],
                [SESSION_LIST_DOCUMENT_ADMISSION]: opened[SESSION_LIST_DOCUMENT_ADMISSION],
            })
            : opened);
    }
    if (openedDisplayRows.size && shouldContinue()) {
        if (params.applySessionListRenderablePatches) {
            applySessionListRenderablePatches?.([...openedDisplayRows.values()].map(row => ({ sessionId: row.id, patch: row })));
        } else {
            params.applySessionListRenderables?.(sessions.map(row => openedDisplayRows.get(row.id)
                ?? params.getCurrentSessionListRenderable?.(row.id)
                ?? buildRenderableFromRowAndCache(row, credentials, accountCurrentness, cachedSessionListEntries[row.id],
                    params.getExistingSession?.(row.id), undefined, admissionScope, ownerContentReader)), { replace: true });
        }
    }
    const hydratedKeys = await hydrateDataKeyRows([...fullRows.values()].filter(session => !shouldApplyRenderables
        || demandedSessionIds.has(session.id) || (displayDemandIds.has(session.id)
            && (session.encryptionMode === 'plain' || hasDisplayDemand(session.id)))));
    if (!hydratedKeys) return buildFetchResult();
    const { missingEncryptedDataKeySessionIds, hydrationStates } = hydratedKeys;

    async function hydrateDataKeyRows(rows: readonly SessionListRow[], inlineIds?: ReadonlySet<string>) {
    if (rows.length === 0) {
        return {
            missingEncryptedDataKeySessionIds: new Set<string>() as ReadonlySet<string>,
            hydrationStates: new Map<string, SessionDataKeyHydrationState>() as ReadonlyMap<string, SessionDataKeyHydrationState>,
        };
    }
    const stagedKeys = getStagedSessionDataKeys();
    const stagedEnvelopes = getStagedSessionDataKeyEnvelopes();
    const canPublish = (id: string) => isSessionCurrent(id) && (!inlineIds || inlineIds.has(id));
    // Choose demand from the full page before removing already hydrated rows.
    // Otherwise each refresh promotes another eager slice of historical Sessions.
    const ownSessionIds = new Set(rows.filter(row => readSessionAccessRole(row, { allowLegacy: true }) === 'owner').map(row => row.id));
    const dataKeyHydrationPlan = createSessionDataKeyHydrationPlan({
        // Retaining a previously opened key is not current consumer demand.
        // Reconcile changed envelopes when the row is demanded again.
        sessions: rows.map((session) => ({
            id: session.id,
            encryptionMode: session.encryptionMode,
            dataEncryptionKey: session.dataEncryptionKey,
            viewerRole: ownSessionIds.has(session.id) ? 'owner' : 'recipient',
        })),
        credentialKind: readSessionDataKeyCredentialKind(credentials),
        sessionDataKeys: stagedKeys,
        sessionDataKeyEnvelopes: stagedEnvelopes,
    });
    let missingEncryptedDataKeySessionIds: ReadonlySet<string>;
    let hydrationStates: ReadonlyMap<string, SessionDataKeyHydrationState>;
    if (encryption) {
        const keyHydration = await syncPerformanceTelemetry.measureAsync(
            'sync.sessions.snapshot.decryptDataKeys',
            {
                sessions: sessions.length,
                encrypted: sessionsNeedingEncryption.length,
                plain: sessions.length - sessionsNeedingEncryption.length,
                concurrencyLimit,
                cached: dataKeyHydrationPlan.cachedDataKeyHits,
                decrypts: dataKeyHydrationPlan.dataKeyDecryptCount,
            },
            async () => hydrateSessionDataKeys({
                plan: dataKeyHydrationPlan,
                encryption,
                sessionDataKeys: stagedKeys,
                sessionDataKeyEnvelopes: stagedEnvelopes,
                ...(sessionDataKeyEnvelopes ? { opened: { keys: sessionDataKeys, envelopes: sessionDataKeyEnvelopes } } : {}),
                scope: dataKeyHydrationScope,
                isInteractiveSession: hasInteractiveRowDemand,
                capturedScope: capturedEncryptionGeneration,
                shouldContinue: isDataKeyHydrationCurrent,
            }),
        );
        if (keyHydration.stale || !isDataKeyHydrationCurrent()) {
            return null;
        }
        const { sessionKeys, sessionEncryptionClears } = keyHydration;
        const keysToInitialize = inlineIds
            ? new Map([...sessionKeys].filter(([id]) => inlineIds.has(id)))
            : sessionKeys;
        if (keysToInitialize.size > 0) {
            const initializedScope = await syncPerformanceTelemetry.measureAsync(
                'sync.sessions.snapshot.initializeSessions',
                { sessions: keysToInitialize.size },
                async () => encryption.initializeSessions(keysToInitialize, {
                    ...encryptionScope,
                    signal: dataKeyHydrationSignal,
                    shouldContinue: isDataKeyHydrationCurrent,
                    isSessionCurrent,
                    mayRefreshOwnKey: id => ownSessionIds.has(id),
                }),
            );
            if (initializedScope) capturedEncryptionGeneration = initializedScope;
        }
        if (!isDataKeyHydrationCurrent()) return null;

        for (const entry of dataKeyHydrationPlan.entries) {
            if (!canPublish(entry.sessionId)) continue;
            const stagedKey = stagedKeys.get(entry.sessionId);
            if (stagedKey) sessionDataKeys.set(entry.sessionId, stagedKey);
            else sessionDataKeys.delete(entry.sessionId);
            if (sessionDataKeyEnvelopes) {
                const stagedEnvelope = stagedEnvelopes?.get(entry.sessionId);
                if (stagedEnvelope) sessionDataKeyEnvelopes.set(entry.sessionId, stagedEnvelope);
                else sessionDataKeyEnvelopes.delete(entry.sessionId);
            }
        }
        for (const sessionId of sessionEncryptionClears) {
            if (!canPublish(sessionId)) continue;
            encryption.removeSessionEncryption(sessionId);
        }
        missingEncryptedDataKeySessionIds = buildMissingEncryptedDataKeySessionIdSet(keyHydration.states);
        hydrationStates = keyHydration.states;
    } else {
        const keyHydration = await hydrateSessionDataKeys({
            plan: dataKeyHydrationPlan,
            encryption: {
                decryptEncryptionKeys: async (values) => values.map(() => null),
            },
            sessionDataKeys: stagedKeys,
            sessionDataKeyEnvelopes: stagedEnvelopes,
            scope: dataKeyHydrationScope,
            shouldContinue,
        });
        if (keyHydration.stale || !shouldContinue()) return null;
        for (const entry of dataKeyHydrationPlan.entries) {
            if (!canPublish(entry.sessionId)) continue;
            const stagedKey = stagedKeys.get(entry.sessionId);
            if (stagedKey) sessionDataKeys.set(entry.sessionId, stagedKey);
            else sessionDataKeys.delete(entry.sessionId);
            if (sessionDataKeyEnvelopes) {
                const stagedEnvelope = stagedEnvelopes?.get(entry.sessionId);
                if (stagedEnvelope) sessionDataKeyEnvelopes.set(entry.sessionId, stagedEnvelope);
                else sessionDataKeyEnvelopes.delete(entry.sessionId);
            }
        }
        hydrationStates = keyHydration.states;
        missingEncryptedDataKeySessionIds = buildMissingEncryptedDataKeySessionIdSet(
            keyHydration.states,
        );
    }
        return { missingEncryptedDataKeySessionIds, hydrationStates };
    }
    let recipientReadiness = accountCurrentness?.recipientEnvelopeReadiness;
    if (missingEncryptedDataKeySessionIds.size > 0 && !recipientReadiness) {
        try {
            accountCurrentness = await readAccountCurrentness();
            ownerContentReader.setCurrentness(accountCurrentness);
            recipientReadiness = accountCurrentness.recipientEnvelopeReadiness;
        } catch (error) {
            if (!(error instanceof AccountEncryptionCurrentnessReadinessError)) throw error;
            recipientReadiness = error.recipientEnvelopeReadiness;
        }
        if (!shouldContinue()) return buildFetchResult();
    }
    if (missingEncryptedDataKeySessionIds.size > 0) {
        syncPerformanceTelemetry.count('sync.sessions.snapshot.missingEncryptedDataKeys', {
            sessions: missingEncryptedDataKeySessionIds.size,
        });
    }

    if (displayDemand.length > 0) {
        const displaySessions = await runTasksWithLimit(displayDemand.map(row => async () => {
            if (!shouldContinue() || !isSessionCurrent(row.id)) return null;
            if (row.encryptionMode !== 'plain' && !hasDisplayDemand(row.id)) return null;
            const fullRow = fullRows.get(row.id);
            if (!fullRow) return null;
            const previous = params.getCurrentSessionListRenderable?.(row.id);
            const needsRequestDetails = row.active && ((row.pendingPermissionRequestCount ?? 0) > 0
                || (row.pendingUserActionRequestCount ?? 0) > 0);
            const opened = await decryptSessionRow(fullRow, credentials, accountCurrentness, encryption,
                params.serverId, undefined, hydrationStates.get(row.id), recipientReadiness,
                previous?.[SESSION_OWNER_METADATA_PROJECTION], { includeAgentState: needsRequestDetails, ownerContentReader });
            if (!opened || !shouldContinue() || !isSessionCurrent(row.id)) return null;
            // The list descriptor observes remote Agent-state revision; only an opened state
            // or a privacy tombstone can advance the display's request-document revision.
            if (!needsRequestDetails && row.agentStateDocument !== 'redacted') {
                opened.agentStateVersion = previous?.agentStateVersion ?? 0;
            }
            opened[SESSION_LIST_DOCUMENT_ADMISSION] = admitOpenedSessionDocuments(fullRow, admissionScope, opened,
                params.getCurrentSessionListRenderable?.(row.id)?.[SESSION_LIST_DOCUMENT_ADMISSION]);
            return opened;
        }), concurrencyLimit);
        const openedDisplays = displaySessions.filter((session): session is HydratedSession => session !== null);
        if (applySessionListRenderablePatches && params.getCurrentSessionListRenderable) {
            const previousRenderables = new Map(openedDisplays.map(session => [session.id,
                params.getCurrentSessionListRenderable?.(session.id)]));
            const displayPatches: SessionListRenderablePatch[] = [];
            for (const session of openedDisplays) {
                const patch = buildHydratedSessionRenderablePatch(session, previousRenderables.get(session.id));
                if (patch) displayPatches.push(patch);
            }
            if (displayPatches.length > 0) {
                applySessionListRenderablePatches(displayPatches);
                syncPerformanceTelemetry.count('sync.sessions.snapshot.hydrationApply.displayPatch', {
                    sessions: displayPatches.length,
                    batchSize: openedDisplays.length,
                    flushDelayMs: 0,
                    beforeEnqueue: 0,
                    flush: 1,
                });
            }
        } else if (params.applySessionListRenderables && shouldContinue()) {
            const openedById = new Map(openedDisplays.map(session => [session.id, session]));
            params.applySessionListRenderables(sessions.filter(row => isSessionCurrent(row.id)).map(row => {
                const opened = openedById.get(row.id);
                const current = params.getCurrentSessionListRenderable?.(row.id);
                const previous = sameDocumentAdmission(current?.[SESSION_LIST_DOCUMENT_ADMISSION],
                    opened?.[SESSION_LIST_DOCUMENT_ADMISSION] ?? documentAdmission(row, admissionScope)) ? current : undefined;
                if (!opened) return previous ?? buildRenderableFromRowAndCache(row, credentials, accountCurrentness,
                    undefined, params.getExistingSession?.(row.id), previous, admissionScope, ownerContentReader);
                if (!previous) return buildSessionListRenderableFromSession(opened);
                const patch = buildHydratedSessionRenderablePatch(opened, previous);
                return patch ? applySessionListRenderablePatch(previous, patch.patch) : previous;
            }), { replace: true });
        }
    }

    if (shouldApplyRenderables) {
        const rowsNeedingHydration = hydrationPriority.rows.filter((row) =>
                isSessionCurrent(row.id) && (!inlineDisplayOnly || fullRows.has(row.id)) && needsWarmHydration({
                    row,
                    cachedEntry: cachedSessionListEntries[row.id],
                    existingSession: params.getExistingSession?.(row.id),
                    currentRenderable: readCurrentDisplay(row.id),
                    isRequiredHydrationRow: requiredHydrationSessionIds.has(row.id) && !isListProjectionDemand,
                    isAttentionHydrationRow: isSessionListRowAttentionHydrationPriority(row),
                    admissionScope,
                    precomputedAdmission: readRowAdmission(row),
                    fullDocumentDemand: !isListProjectionDemand,
                    ownerMetadataDemand,
                }),
            );
        const skippedBackgroundHydrationRows = hydrationPriority.reasonCounts.skippedBackground;
        syncPerformanceTelemetry.count(
            'sync.sessions.snapshot.hydrationPriority',
            hydrationPriority.reasonCounts,
        );
        if (rowsNeedingHydration.length === 0 && skippedBackgroundHydrationRows === 0) {
            recordFullyHydratedListTelemetry({
                snapshotStartedAtMs,
                totalRows: sessions.length,
                renderableRows: appliedRenderableCount,
                hydrationRows: 0,
                requiredRows: 0,
                backgroundRows: 0,
                hydratedRows: 0,
                failedRows: 0,
                staleSkippedRows: 0,
            });
        }
        if (rowsNeedingHydration.length > 0) {
            const requiredRowsNeedingHydration = rowsNeedingHydration.filter((row) => requiredHydrationSessionIds.has(row.id));
            const pendingRequiredHydrationIds = new Set(requiredRowsNeedingHydration.map((row) => row.id));
            const processingRequiredHydrationIds = new Set(pendingRequiredHydrationIds);
            const requiredHydrationRepairs = new Map<string, { row: SessionListRow; readCurrentSession: () => HydratedSession | null }>();
            const readCurrentRequiredSession = (source: Pick<HydratedSession,
                'id' | 'serverId' | 'seq' | 'updatedAt' | 'metadataLayoutVersion' | 'metadataVersion' | 'agentStateVersion'>) => {
                const existingSession = params.getExistingSession?.(source.id);
                return existingSession
                    && existingSession.serverId === source.serverId
                    && existingSession.seq >= source.seq
                    && readSessionFullPublicationUpdatedAt(existingSession) >= source.updatedAt
                    && classifySessionTupleApplyCurrentness(source, existingSession).fullyCurrent
                    && hasAuthoritativeSessionRouteData(existingSession)
                    && isHydratedSessionCurrentForListState(existingSession, params.getCurrentSessionListRenderable,
                        readSessionFullPublicationUpdatedAt(existingSession))
                    ? existingSession : null;
            };
            const requiredHydrationResults: HydratedSession[] = [];
            let failedHydrationRows = 0;
            let staleSkippedRowsBeforeEnqueue = 0;
            let resolveRequiredHydration: (sessions: HydratedSession[]) => void = () => {};
            let rejectRequiredHydration: (error: unknown) => void = () => {};
            const requiredHydrationPromise = pendingRequiredHydrationIds.size === 0
                ? Promise.resolve(requiredHydrationResults)
                : new Promise<HydratedSession[]>((resolve, reject) => {
                    resolveRequiredHydration = resolve;
                    rejectRequiredHydration = reject;
                });
            void requiredHydrationPromise.catch(() => {});
            const resolveRequiredHydrationIfReady = (): void => {
                if (pendingRequiredHydrationIds.size === 0) {
                    resolveRequiredHydration(requiredHydrationResults);
                }
            };
            const markRequiredHydrationResult = (row: SessionListRow, session: HydratedSession | null): void => {
                if (!pendingRequiredHydrationIds.delete(row.id)) return;
                if (session) {
                    requiredHydrationResults.push(session);
                }
                resolveRequiredHydrationIfReady();
            };
            const rejectPendingRequiredHydration = (error: unknown): void => {
                if (pendingRequiredHydrationIds.size === 0) return;
                pendingRequiredHydrationIds.clear();
                rejectRequiredHydration(error);
            };
            // Cold Home can already render the display page while its full documents open.
            // Awaited list-projection reads settle their whole required slice before returning:
            // hold intermediate timer flushes while required rows remain in flight so all hydrated
            // summaries commit in one batched store update instead of N fragmented index rebuilds.
            let holdHydrationPublication = params.publishHydrationWhenComplete === true
                && params.awaitSessionListHydration !== true;
            const holdAwaitedListProjectionFlushes = params.awaitSessionListHydration === true
                && isListProjectionDemand
                && pendingRequiredHydrationIds.size > 0;
            const hydratedSessionBatcher = createHydratedSessionApplyBatcher({
                applySessions,
                applySessionListRenderablePatches,
                getExistingSession: params.getExistingSession,
                getCurrentSessionListRenderable: params.getCurrentSessionListRenderable,
                shouldContinue,
                isSessionCurrent,
                batchSize: backgroundHydrationApplyBatchSize,
                flushDelayMs: backgroundHydrationApplyFlushDelayMs,
                coalesceRequiredRows: params.awaitSessionListHydration === true,
                shouldScheduleFlush: () => !holdHydrationPublication
                    && !(holdAwaitedListProjectionFlushes && pendingRequiredHydrationIds.size > 0),
            });
            const hydrationAttribution = createBackgroundHydrationAttribution();
            const pendingStaleBeforeEnqueueSessions: HydratedSession[] = [];
            const flushPendingStaleBeforeEnqueuePatches = (): void => {
                if (pendingStaleBeforeEnqueueSessions.length === 0) return;
                const batch = pendingStaleBeforeEnqueueSessions.splice(0, pendingStaleBeforeEnqueueSessions.length);
                applyHydratedSessionRenderablePatches({
                    sessions: batch,
                    getCurrentSessionListRenderable: params.getCurrentSessionListRenderable,
                    applySessionListRenderablePatches,
                    phase: 'beforeEnqueue',
                    batchSize: backgroundHydrationApplyBatchSize,
                    flushDelayMs: backgroundHydrationApplyFlushDelayMs,
                });
            };
            const hydrationPromise = syncPerformanceTelemetry.measureAsync(
                'sync.sessions.snapshot.backgroundHydration',
                {
                    sessions: rowsNeedingHydration.length,
                    concurrencyLimit: backgroundHydrationConcurrencyLimit,
                    yieldDelayMs: params.sessionListBackgroundHydrationYieldDelayMs ?? 0,
                    yieldEveryRows: backgroundHydrationYieldEveryRows,
                    applyBatchSize: backgroundHydrationApplyBatchSize,
                    applyFlushDelayMs: backgroundHydrationApplyFlushDelayMs,
                    requiredRows: requiredRowsNeedingHydration.length,
                    backgroundRows: countBackgroundRows(rowsNeedingHydration.length, requiredRowsNeedingHydration.length),
                    ...hydrationPriority.reasonCounts,
                },
                async () => {
                    const backgroundHydrationStartedAtMs = nowMs();
                    const taskQueuedAtMs = backgroundHydrationStartedAtMs;
                    let backgroundRowsSinceLastYield = backgroundHydrationYieldEveryRows;
                    const shouldYieldBeforeBackgroundRow = (): boolean => {
                        if (backgroundRowsSinceLastYield < backgroundHydrationYieldEveryRows) return false;
                        backgroundRowsSinceLastYield = 0;
                        return true;
                    };
                    const markBackgroundRowProcessed = (): void => {
                        backgroundRowsSinceLastYield += 1;
                    };
                    const results = await runTasksWithLimit(
                        rowsNeedingHydration.map((row) => async () => {
                            const taskStartedAtMs = nowMs();
                            addBackgroundHydrationDuration(
                                hydrationAttribution,
                                'scheduleWaitMs',
                                taskStartedAtMs - taskQueuedAtMs,
                            );
                            hydrationAttribution.startedRows += 1;
                            const rowStartedAtMs = taskStartedAtMs;
                            const isRequiredHydrationRow = pendingRequiredHydrationIds.has(row.id);
                            const hydrationReason = hydrationPriority.reasonById.get(row.id);
                            const shouldGateHydrationRow = !isRequiredHydrationRow && isDeferrableHydrationReason(hydrationReason);
                            return syncPerformanceTelemetry.measureAsync(
                                'sync.sessions.snapshot.hydrationRow',
                                {
                                    rows: 1,
                                    required: isRequiredHydrationRow ? 1 : 0,
                                    requiredRows: isRequiredHydrationRow ? 1 : 0,
                                    backgroundRows: isRequiredHydrationRow ? 0 : 1,
                                },
                                async () => {
                                    try {
                                        if (!shouldContinue() || !isSessionCurrent(row.id)) {
                                            hydrationAttribution.cancelledRows += 1;
                                            markRequiredHydrationResult(row, null);
                                            return null;
                                        }
                                        if (shouldGateHydrationRow && params.sessionListBackgroundHydrationGate) {
                                            const gateStartedAtMs = nowMs();
                                            await syncPerformanceTelemetry.measureAsync(
                                                'sync.sessions.snapshot.hydrationGate',
                                                {
                                                    rows: 1,
                                                    eagerRows: hydrationReason === 'eager' ? 1 : 0,
                                                    backgroundRows: hydrationReason === 'background' ? 1 : 0,
                                                },
                                                params.sessionListBackgroundHydrationGate,
                                            );
                                            addBackgroundHydrationDuration(
                                                hydrationAttribution,
                                                'gateWaitMs',
                                                nowMs() - gateStartedAtMs,
                                            );
                                        }
                                        if (!shouldContinue() || !isSessionCurrent(row.id)) {
                                            hydrationAttribution.cancelledRows += 1;
                                            markRequiredHydrationResult(row, null);
                                            return null;
                                        }
                                        if (!isRequiredHydrationRow && shouldYieldBeforeBackgroundRow()) {
                                            const yieldStartedAtMs = nowMs();
                                            await syncPerformanceTelemetry.measureAsync(
                                                'sync.sessions.snapshot.hydrationYield',
                                                {
                                                    rows: 1,
                                                    requiredRows: 0,
                                                    backgroundRows: 1,
                                                },
                                                backgroundHydrationYield,
                                            );
                                            addBackgroundHydrationDuration(
                                                hydrationAttribution,
                                                'yieldMs',
                                                nowMs() - yieldStartedAtMs,
                                            );
                                        }
                                        if (!shouldContinue() || !isSessionCurrent(row.id)) {
                                            hydrationAttribution.cancelledRows += 1;
                                            markRequiredHydrationResult(row, null);
                                            return null;
                                        }
                                        const decryptStartedAtMs = nowMs();
                                        const fullRow = fullRows.get(row.id);
                                        const cachedEntry = cachedSessionListEntries[row.id];
                                        const decryptedSession = fullRow ? await decryptSessionRow(
                                            fullRow,
                                            credentials,
                                            accountCurrentness,
                                            encryption,
                                            params.serverId,
                                            isCompactSessionListRow(row) ? undefined : cachedEntry,
                                            hydrationStates.get(row.id),
                                            recipientReadiness,
                                            params.getCurrentSessionListRenderable?.(row.id)?.[SESSION_OWNER_METADATA_PROJECTION]
                                                ?? params.getExistingSession?.(row.id)?.[SESSION_OWNER_METADATA_PROJECTION],
                                            { ownerContentReader },
                                        ) : null;
                                        if (decryptedSession) decryptedSession[SESSION_LIST_DOCUMENT_ADMISSION] = admitOpenedSessionDocuments(fullRow!, admissionScope, decryptedSession,
                                            params.getExistingSession?.(row.id)?.[SESSION_LIST_DOCUMENT_ADMISSION]);
                                        addBackgroundHydrationDuration(
                                            hydrationAttribution,
                                            'decryptRowMs',
                                            nowMs() - decryptStartedAtMs,
                                        );
                                        if (!shouldContinue() || !isSessionCurrent(row.id)) {
                                            hydrationAttribution.cancelledRows += 1;
                                            markRequiredHydrationResult(row, null);
                                            return null;
                                        }
                                        if (!decryptedSession) {
                                            if (!fullRow && isRequiredHydrationRow && params.hydrateRequiredSessions) {
                                                // Classify captured transport failures through the exact
                                                // reader, including authoritative absence, without replaying HTTP.
                                                requiredHydrationRepairs.set(row.id, { row, readCurrentSession: () =>
                                                    readCurrentRequiredSession({ ...row, serverId: params.serverId ?? undefined }) });
                                                return null;
                                            }
                                            failedHydrationRows += 1;
                                            hydrationAttribution.failedRows += 1;
                                            const unavailablePatch = buildFailedHydrationUnavailableRenderablePatch(
                                                row,
                                                params.getCurrentSessionListRenderable?.(row.id),
                                            );
                                            if (unavailablePatch && applySessionListRenderablePatches) {
                                                applySessionListRenderablePatches([unavailablePatch]);
                                            }
                                            markRequiredHydrationResult(row, null);
                                            return null;
                                        }
                                        if (!isHydratedSessionCurrentForListState(
                                            decryptedSession,
                                            params.getCurrentSessionListRenderable,
                                            decryptedSession.updatedAt,
                                        )) {
                                            pendingStaleBeforeEnqueueSessions.push(decryptedSession);
                                            const shouldDeferStaleFlush = holdAwaitedListProjectionFlushes
                                                && pendingRequiredHydrationIds.size > 1;
                                            // Required list-projection rows evaluate completeness against the projected patch;
                                            // deferring the store write until the awaited batch completes avoids N per-row rebuilds.
                                            if (
                                                !shouldDeferStaleFlush
                                                && (
                                                    (isListProjectionDemand && isRequiredHydrationRow)
                                                    || pendingStaleBeforeEnqueueSessions.length >= backgroundHydrationApplyBatchSize
                                                )
                                            ) {
                                                flushPendingStaleBeforeEnqueuePatches();
                                            }
                                            reportStaleHydratedSessionsSkipped({
                                                sessions: 1,
                                                phase: 'beforeEnqueue',
                                                batchSize: backgroundHydrationApplyBatchSize,
                                                flushDelayMs: backgroundHydrationApplyFlushDelayMs,
                                            });
                                            staleSkippedRowsBeforeEnqueue += 1;
                                            hydrationAttribution.staleBeforeEnqueueRows += 1;
                                            // List-projection demand owns the settled summary, not an opened
                                            // Session entity. A heartbeat may supersede the snapshot while
                                            // its tuple-current summary patch still satisfies that demand.
                                            let currentRenderable = params.getCurrentSessionListRenderable?.(row.id);
                                            if (isListProjectionDemand && isRequiredHydrationRow && currentRenderable && shouldDeferStaleFlush) {
                                                const previewPatch = buildHydratedSessionRenderablePatch(decryptedSession, currentRenderable);
                                                if (previewPatch) {
                                                    currentRenderable = applySessionListRenderablePatch(currentRenderable, previewPatch.patch);
                                                }
                                            }
                                            if (isListProjectionDemand && isRequiredHydrationRow && currentRenderable
                                                && readSessionContentAvailability(currentRenderable) !== null
                                                && isCurrentRenderableCompleteForWarmHydration(row, currentRenderable)) {
                                                markRequiredHydrationResult(row, decryptedSession);
                                                if (pendingRequiredHydrationIds.size === 0) {
                                                    flushPendingStaleBeforeEnqueuePatches();
                                                    hydratedSessionBatcher.flush('required');
                                                }
                                                return null;
                                            }
                                            // A newer opened Session may already have satisfied this
                                            // read through detail/socket hydration. Skipping its older
                                            // snapshot is not a required-hydration failure; a newer
                                            // list-only projection still cannot satisfy that contract.
                                            const readCurrentSession = () => readCurrentRequiredSession(decryptedSession);
                                            const currentSession = readCurrentSession();
                                            if (!currentSession && isRequiredHydrationRow && params.hydrateRequiredSessions) {
                                                // A reload can retain a newer list projection without
                                                // an opened entity. Demand its exact source through
                                                // the same owner used for off-page required Sessions.
                                                requiredHydrationRepairs.set(row.id, { row, readCurrentSession });
                                                return null;
                                            }
                                            markRequiredHydrationResult(row, currentSession);
                                            return null;
                                        }
                                        const enqueueStartedAtMs = nowMs();
                                        hydratedSessionBatcher.enqueue(decryptedSession, { required: isRequiredHydrationRow });
                                        addBackgroundHydrationDuration(
                                            hydrationAttribution,
                                            'applyEnqueueMs',
                                            nowMs() - enqueueStartedAtMs,
                                        );
                                        hydrationAttribution.enqueuedRows += 1;
                                        markRequiredHydrationResult(row, decryptedSession);
                                        if (
                                            isRequiredHydrationRow
                                            && params.awaitSessionListHydration === true
                                            && pendingRequiredHydrationIds.size === 0
                                        ) {
                                            flushPendingStaleBeforeEnqueuePatches();
                                            hydratedSessionBatcher.flush('required');
                                        }
                                        return decryptedSession;
                                    } catch (error) {
                                        rejectPendingRequiredHydration(error);
                                        throw error;
                                    } finally {
                                        processingRequiredHydrationIds.delete(row.id);
                                        if (isRequiredHydrationRow && processingRequiredHydrationIds.size === 0 && requiredHydrationRepairs.size > 0) {
                                            try {
                                                await params.hydrateRequiredSessions!([...requiredHydrationRepairs.keys()], params.accountCurrentness,
                                                    failedFullSessionReads);
                                                for (const { row: requiredRow, readCurrentSession } of requiredHydrationRepairs.values()) {
                                                    markRequiredHydrationResult(requiredRow, shouldContinue() && isSessionCurrent(requiredRow.id)
                                                        ? readCurrentSession() : null);
                                                }
                                            } catch (error) {
                                                rejectPendingRequiredHydration(error);
                                                throw error;
                                            }
                                        }
                                        if (!isRequiredHydrationRow) {
                                            markBackgroundRowProcessed();
                                        }
                                        hydrationAttribution.completedRows += 1;
                                        addBackgroundHydrationDuration(
                                            hydrationAttribution,
                                            'rowWorkMs',
                                            nowMs() - rowStartedAtMs,
                                        );
                                    }
                                },
                            );
                        }),
                        backgroundHydrationConcurrencyLimit,
                    );
                    const finalFlushStartedAtMs = nowMs();
                    if (
                        !holdHydrationPublication
                        && params.awaitSessionListHydration !== true
                        && backgroundHydrationApplyFlushDelayMs > 0
                    ) {
                        await yieldToSessionListBackgroundHydration(backgroundHydrationApplyFlushDelayMs);
                    }
                    flushPendingStaleBeforeEnqueuePatches();
                    hydratedSessionBatcher.flush('final');
                    addBackgroundHydrationDuration(
                        hydrationAttribution,
                        'finalFlushMs',
                        nowMs() - finalFlushStartedAtMs,
                    );
                    if (shouldContinue() && skippedBackgroundHydrationRows === 0) {
                        const batcherStats = hydratedSessionBatcher.getStats();
                        recordFullyHydratedListTelemetry({
                            snapshotStartedAtMs,
                            totalRows: sessions.length,
                            renderableRows: appliedRenderableCount,
                            hydrationRows: rowsNeedingHydration.length,
                            requiredRows: requiredRowsNeedingHydration.length,
                            backgroundRows: countBackgroundRows(rowsNeedingHydration.length, requiredRowsNeedingHydration.length),
                            hydratedRows: batcherStats.appliedRows,
                            failedRows: failedHydrationRows,
                            staleSkippedRows: staleSkippedRowsBeforeEnqueue + batcherStats.staleSkippedRows,
                        });
                    }
                    recordBackgroundHydrationAttribution({
                        startedAtMs: backgroundHydrationStartedAtMs,
                        totalRows: rowsNeedingHydration.length,
                        requiredRows: requiredRowsNeedingHydration.length,
                        backgroundRows: countBackgroundRows(rowsNeedingHydration.length, requiredRowsNeedingHydration.length),
                        concurrencyLimit: backgroundHydrationConcurrencyLimit,
                        yieldEveryRows: backgroundHydrationYieldEveryRows,
                        applyBatchSize: backgroundHydrationApplyBatchSize,
                        applyFlushDelayMs: backgroundHydrationApplyFlushDelayMs,
                        attribution: hydrationAttribution,
                    });
                    return results;
                },
            ).catch((error) => {
                if (holdHydrationPublication || holdAwaitedListProjectionFlushes) {
                    // Keep successful siblings, including workers still finishing after the failure.
                    holdHydrationPublication = false;
                    flushPendingStaleBeforeEnqueuePatches();
                    hydratedSessionBatcher.flush('final');
                }
                rejectPendingRequiredHydration(error);
                throw error;
            });
            fireAndForget(hydrationPromise, { tag: 'sessionsSnapshot.backgroundHydration' });

            if (params.awaitSessionListHydration === true) {
                try {
                    const hydratedSessions = await syncPerformanceTelemetry.measureAsync(
                        'sync.sessions.snapshot.requiredHydration.wait',
                        {
                            requiredRows: requiredRowsNeedingHydration.length,
                            hydrationRows: rowsNeedingHydration.length,
                        },
                        async () => requiredHydrationPromise,
                    );
                    if (!shouldContinue()) {
                        return buildFetchResult();
                    }
                    hydratedSessionBatcher.flush('required');
                    // List projections settle unreadable summaries as unavailable;
                    // they do not require an opened Session entity. A containing
                    // hydration owner decides which full-document failures reject
                    // its operation; standalone document reads stay strict.
                    if (!isListProjectionDemand && requiredRowsNeedingHydration.length > 0 && !params.hydrateRequiredSessions) {
                        const hydratedSessionIds = new Set(
                            hydratedSessions
                                .filter((session): session is HydratedSession => Boolean(session))
                                .map((session) => session.id),
                        );
                        const missingRequiredHydration = requiredRowsNeedingHydration.find((row) => isSessionCurrent(row.id) && !hydratedSessionIds.has(row.id));
                        if (missingRequiredHydration) {
                            throw new Error(`Required session hydration failed for ${missingRequiredHydration.id}`);
                        }
                    }
                } catch (error) {
                    requiredHydrationFailed = true;
                    throw error;
                }
            }
        }

        return buildFetchResult();
    }

    const decryptedResults = await syncPerformanceTelemetry.measureAsync(
        'sync.sessions.snapshot.decryptRows',
        { sessions: sessions.length, concurrencyLimit },
        async () => runTasksWithLimit(
            sessions
                .map((row) => async () => {
                    const fullRow = fullRows.get(row.id);
                    const cachedEntry = cachedSessionListEntries[row.id];
                    if (!fullRow) return null;
                    const session = await decryptSessionRow(
                    fullRow,
                    credentials,
                    accountCurrentness,
                    encryption,
                    params.serverId,
                    isCompactSessionListRow(row) ? undefined : cachedEntry,
                    hydrationStates.get(row.id),
                    recipientReadiness,
                    params.getCurrentSessionListRenderable?.(row.id)?.[SESSION_OWNER_METADATA_PROJECTION]
                        ?? params.getExistingSession?.(row.id)?.[SESSION_OWNER_METADATA_PROJECTION],
                    { ownerContentReader },
                    );
                    if (session) session[SESSION_LIST_DOCUMENT_ADMISSION] = admitOpenedSessionDocuments(fullRow, admissionScope, session,
                        params.getExistingSession?.(row.id)?.[SESSION_LIST_DOCUMENT_ADMISSION]);
                    return session;
                }),
            concurrencyLimit,
        ),
    );
    const decryptedSessions = decryptedResults.filter((session): session is NonNullable<typeof session> => Boolean(session));

    if (!shouldContinue()) {
        return buildFetchResult();
    }

    applyHydratedSessions({
        sessions: decryptedSessions,
        isSessionCurrent,
        applySessions,
        getExistingSession: params.getExistingSession,
        getCurrentSessionListRenderable: params.getCurrentSessionListRenderable,
        batchSize: decryptedSessions.length,
        flushDelayMs: 0,
    });

    return buildFetchResult();
}
