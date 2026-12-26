import { archiveSessionWithPendingState, isAcceptedPendingSessionStop, resolveSessionStopFailureMessage } from '../sessionStopArchiveFlow';
import { resolveSessionArchiveAddress } from '@/sync/domains/session/listing/sessionArchiveState';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { runTasksWithLimit } from '@/sync/runtime/orchestration/runTasksWithLimit';
import { resolveSessionListItemOrganizationEligibility } from '@/sync/domains/sessionList/sessionListIndex';
import { normalizeSessionAddress, sessionAddressKey } from '@/sync/domains/session/sessionAddress';

import {
    createSessionBulkActionProgressTracker,
} from './sessionBulkActionProgress';
import {
    SESSION_BULK_ACTION_IDS,
    type SessionBulkActionExecutionContext,
    type SessionBulkActionExecutionResult,
    type SessionBulkActionId,
    type SessionBulkActionRequest,
    type SessionBulkActionTarget,
    type SessionBulkActionTargetResult,
    type SessionBulkGroupOutcome,
    type SessionBulkMutationResult,
    type SessionBulkReadState,
    type SessionBulkServerGroup,
} from './sessionBulkActionTypes';

export {
    SESSION_BULK_ACTION_IDS,
    type SessionBulkActionCancelSignal,
    type SessionBulkActionExecutionContext,
    type SessionBulkActionExecutionResult,
    type SessionBulkActionId,
    type SessionBulkActionProgressSnapshot,
    type SessionBulkActionRequest,
    type SessionBulkActionTarget,
    type SessionBulkActionTargetResult,
    type SessionBulkGroupOutcome,
    type SessionBulkMutationResult,
    type SessionBulkReadState,
    type SessionBulkServerGroup,
    type SessionBulkTagChange,
} from './sessionBulkActionTypes';

const DEFAULT_CONCURRENCY_LIMIT = 4;
const DEFAULT_STOP_ERROR_MESSAGE = 'Failed to stop session';
const DEFAULT_ARCHIVE_ERROR_MESSAGE = 'Failed to archive session';

function normalizeConcurrencyLimit(value: number | undefined): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_CONCURRENCY_LIMIT;
    return Math.max(1, Math.trunc(value));
}

function normalizeTags(tags: readonly string[] | undefined): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const tag of tags ?? []) {
        const normalized = String(tag).trim();
        if (!normalized || seen.has(normalized)) continue;
        seen.add(normalized);
        out.push(normalized);
    }
    return out;
}

function createTargetResult(
    target: SessionBulkActionTarget,
    status: SessionBulkActionTargetResult['status'],
    params?: Readonly<{ reasonCode?: string; reason?: string }>,
): SessionBulkActionTargetResult {
    return {
        target,
        status,
        reasonCode: params?.reasonCode,
        reason: params?.reason,
    };
}

function reasonFromUnknown(error: unknown, fallback: string): string {
    if (error instanceof Error && error.message.trim()) return error.message;
    if (typeof error === 'string' && error.trim()) return error;
    return fallback;
}

function resultFromMutation(
    target: SessionBulkActionTarget,
    mutation: SessionBulkMutationResult,
    fallback: string,
): SessionBulkActionTargetResult {
    if (mutation.success) return createTargetResult(target, 'succeeded');
    return createTargetResult(target, 'failed', {
        reasonCode: mutation.code,
        reason: mutation.message || fallback,
    });
}

function buildExecutionResult(params: Readonly<{
    actionId: SessionBulkActionId;
    targetCount: number;
    results: readonly SessionBulkActionTargetResult[];
    progress: SessionBulkActionExecutionResult['progress'];
}>): SessionBulkActionExecutionResult {
    const succeeded = params.results.filter((entry) => entry.status === 'succeeded');
    const failed = params.results.filter((entry) => entry.status === 'failed');
    const skipped = params.results.filter((entry) => entry.status === 'skipped');
    const cancelled = params.results.filter((entry) => entry.status === 'cancelled');

    return {
        actionId: params.actionId,
        targetCount: params.targetCount,
        results: params.results,
        succeeded,
        failed,
        skipped,
        cancelled,
        progress: params.progress,
    };
}

function buildEmptyExecutionResult(actionId: SessionBulkActionId): SessionBulkActionExecutionResult {
    const tracker = createSessionBulkActionProgressTracker({ total: 0 });
    return buildExecutionResult({
        actionId,
        targetCount: 0,
        results: [],
        progress: tracker.snapshot(),
    });
}

export function groupSessionBulkTargetsByServer(
    targets: readonly SessionBulkActionTarget[],
): SessionBulkServerGroup[] {
    const groups: SessionBulkServerGroup[] = [];
    const indexByServerId = new Map<string, number>();

    for (const target of targets) {
        const serverId = target.serverId ?? null;
        const key = serverId ?? '__local__';
        const existingIndex = indexByServerId.get(key);
        if (existingIndex !== undefined) {
            const existing = groups[existingIndex];
            groups[existingIndex] = {
                serverId: existing.serverId,
                targets: [...existing.targets, target],
            };
            continue;
        }

        indexByServerId.set(key, groups.length);
        groups.push({ serverId, targets: [target] });
    }

    return groups;
}

function flattenByServerGroup(targets: readonly SessionBulkActionTarget[]): SessionBulkActionTarget[] {
    return groupSessionBulkTargetsByServer(targets).flatMap((group) => group.targets);
}

async function executeNetworkTargets(params: Readonly<{
    actionId: SessionBulkActionId;
    targets: readonly SessionBulkActionTarget[];
    context: SessionBulkActionExecutionContext;
    runTarget: (target: SessionBulkActionTarget) => Promise<SessionBulkActionTargetResult>;
}>): Promise<SessionBulkActionExecutionResult> {
    const orderedTargets = flattenByServerGroup(params.targets);
    const tracker = createSessionBulkActionProgressTracker({
        total: orderedTargets.length,
        onProgress: params.context.onProgress,
    });

    const tasks = orderedTargets.map((target) => async (): Promise<SessionBulkActionTargetResult> => {
        if (params.context.cancelSignal?.isCancelled()) {
            tracker.cancel();
            return createTargetResult(target, 'cancelled', {
                reasonCode: 'cancelled',
                reason: 'Cancelled',
            });
        }

        tracker.start();
        try {
            const result = await params.runTarget(target);
            if (result.status === 'succeeded') {
                tracker.succeed();
            } else if (result.status === 'skipped') {
                tracker.skip();
            } else if (result.status === 'cancelled') {
                tracker.cancel();
            } else {
                tracker.fail();
            }
            return result;
        } catch (error) {
            tracker.fail();
            return createTargetResult(target, 'failed', {
                reason: reasonFromUnknown(error, 'Action failed'),
            });
        }
    });

    const results = await runTasksWithLimit(tasks, normalizeConcurrencyLimit(params.context.concurrencyLimit));

    return buildExecutionResult({
        actionId: params.actionId,
        targetCount: orderedTargets.length,
        results,
        progress: tracker.snapshot(),
    });
}

/**
 * Runs one batch call per Home. Ineligible targets settle as skipped without joining the call;
 * eligible targets start together, and each settles from its own Session's outcome. A call that
 * throws fails only its own Home's targets; cancellation is honoured before each Home's call.
 */
async function executeBatchedNetworkTargets(params: Readonly<{
    actionId: SessionBulkActionId;
    targets: readonly SessionBulkActionTarget[];
    context: SessionBulkActionExecutionContext;
    skipReason?: (target: SessionBulkActionTarget) => Readonly<{ reasonCode: string; reason: string }> | null;
    runGroup: (group: SessionBulkServerGroup) => Promise<readonly SessionBulkGroupOutcome[]>;
    failureFallback: string;
}>): Promise<SessionBulkActionExecutionResult> {
    const groups = groupSessionBulkTargetsByServer(params.targets);
    const orderedTargets = groups.flatMap((group) => group.targets);
    const tracker = createSessionBulkActionProgressTracker({
        total: orderedTargets.length,
        onProgress: params.context.onProgress,
    });
    const resultByTarget = new Map<SessionBulkActionTarget, SessionBulkActionTargetResult>();
    const settle = (result: SessionBulkActionTargetResult) => {
        resultByTarget.set(result.target, result);
        if (result.status === 'succeeded') tracker.succeed();
        else if (result.status === 'skipped') tracker.skip();
        else if (result.status === 'cancelled') tracker.cancel();
        else tracker.fail();
    };

    const tasks = groups.map((group) => async (): Promise<void> => {
        const eligible: SessionBulkActionTarget[] = [];
        for (const target of group.targets) {
            const skip = params.skipReason?.(target) ?? null;
            if (!skip) {
                eligible.push(target);
                continue;
            }
            tracker.start();
            settle(createTargetResult(target, 'skipped', skip));
        }
        if (eligible.length === 0) return;
        if (params.context.cancelSignal?.isCancelled()) {
            for (const target of eligible) {
                tracker.cancel();
                resultByTarget.set(target, createTargetResult(target, 'cancelled', { reasonCode: 'cancelled', reason: 'Cancelled' }));
            }
            return;
        }
        // The batch carries each Session once; mirrored rows of one Session share its outcome.
        const callTargets = [...new Map(eligible.map((target) => [target.sessionId, target])).values()];
        for (const _target of eligible) tracker.start();
        let outcomes: ReadonlyMap<string, SessionBulkGroupOutcome>;
        try {
            outcomes = new Map((await params.runGroup({ serverId: group.serverId, targets: callTargets }))
                .map((outcome) => [outcome.sessionId, outcome]));
        } catch (error) {
            const reason = reasonFromUnknown(error, params.failureFallback);
            for (const target of eligible) settle(createTargetResult(target, 'failed', { reason }));
            return;
        }
        for (const target of eligible) {
            const outcome = outcomes.get(target.sessionId);
            if (outcome?.ok) {
                settle(createTargetResult(target, 'succeeded'));
                continue;
            }
            settle(createTargetResult(target, 'failed', {
                reasonCode: outcome ? outcome.code : 'outcome_unknown',
                reason: (outcome && outcome.reason) || params.failureFallback,
            }));
        }
    });

    await runTasksWithLimit(tasks, normalizeConcurrencyLimit(params.context.concurrencyLimit));

    return buildExecutionResult({
        actionId: params.actionId,
        targetCount: orderedTargets.length,
        results: orderedTargets.map((target) => resultByTarget.get(target)!),
        progress: tracker.snapshot(),
    });
}

function requireOperation<T>(
    operation: T | undefined,
    name: string,
): T {
    if (!operation) {
        throw new Error(`${name} is required`);
    }
    return operation;
}

async function executePinAction(params: Readonly<{
    actionId: typeof SESSION_BULK_ACTION_IDS.pin | typeof SESSION_BULK_ACTION_IDS.unpin;
    targets: readonly SessionBulkActionTarget[];
    context: SessionBulkActionExecutionContext;
}>): Promise<SessionBulkActionExecutionResult> {
    const setSessionPins = requireOperation(params.context.setSessionPins, 'setSessionPins');
    const pinned = params.actionId === SESSION_BULK_ACTION_IDS.pin;

    return executeBatchedNetworkTargets({
        actionId: params.actionId,
        targets: params.targets,
        context: params.context,
        failureFallback: 'Failed to update session pin',
        runGroup: (group) => setSessionPins({ ...group, pinned }),
    });
}

async function executeAttentionStandingAction(params: Readonly<{
    actionId: typeof SESSION_BULK_ACTION_IDS.setAttentionStanding | typeof SESSION_BULK_ACTION_IDS.clearAttentionStanding;
    targets: readonly SessionBulkActionTarget[];
    context: SessionBulkActionExecutionContext;
}>): Promise<SessionBulkActionExecutionResult> {
    const setSessionAttentionStandings = requireOperation(
        params.context.setSessionAttentionStandings,
        'setSessionAttentionStandings',
    );
    const standing = params.actionId === SESSION_BULK_ACTION_IDS.setAttentionStanding;

    return executeBatchedNetworkTargets({
        actionId: params.actionId,
        targets: params.targets,
        context: params.context,
        failureFallback: 'Failed to update session attention standing',
        // The selection target leaves `standing` undefined when the action is unreachable for
        // that session (band off, archived, view-only), so a mixed selection reaches here with
        // rows the session's own menu refuses to offer. Skip them the way an unavailable read
        // state is skipped rather than writing a standing the server would reject for an
        // archived session and silently accept for a view-only one.
        skipReason: (target) => typeof target.standing === 'boolean' ? null : {
            reasonCode: 'attention_standing_unavailable',
            reason: 'Session attention standing is unavailable',
        },
        runGroup: (group) => setSessionAttentionStandings({ ...group, standing }),
    });
}

async function executeTagAction(params: Readonly<{
    action: Extract<SessionBulkActionRequest, { tags: readonly string[] }>;
    targets: readonly SessionBulkActionTarget[];
    context: SessionBulkActionExecutionContext;
}>): Promise<SessionBulkActionExecutionResult> {
    const setSessionTagAssignments = requireOperation(
        params.context.setSessionTagAssignments,
        'setSessionTagAssignments',
    );
    const tags = normalizeTags(params.action.tags);
    const mode = params.action.id === SESSION_BULK_ACTION_IDS.tagsAdd ? 'add'
        : params.action.id === SESSION_BULK_ACTION_IDS.tagsRemove ? 'remove' : 'set';

    return executeBatchedNetworkTargets({
        actionId: params.action.id,
        targets: params.targets,
        context: params.context,
        failureFallback: 'Failed to update session tags',
        runGroup: (group) => setSessionTagAssignments({ ...group, change: { mode, tags } }),
    });
}

function skipAll(params: Readonly<{
    actionId: SessionBulkActionId;
    targets: readonly SessionBulkActionTarget[];
    reasonCode: string;
    reason: string;
}>): SessionBulkActionExecutionResult {
    const tracker = createSessionBulkActionProgressTracker({
        total: params.targets.length,
        initiallySkipped: params.targets.length,
    });
    const results = params.targets.map((target) => createTargetResult(target, 'skipped', {
        reasonCode: params.reasonCode,
        reason: params.reason,
    }));
    return buildExecutionResult({
        actionId: params.actionId,
        targetCount: params.targets.length,
        results,
        progress: tracker.snapshot(),
    });
}

function isFoldersFeatureEnabled(context: SessionBulkActionExecutionContext): boolean {
    return context.foldersFeatureDecision?.state === 'enabled';
}

function createPermissionDeniedResult(target: SessionBulkActionTarget): SessionBulkActionTargetResult {
    return createTargetResult(target, 'skipped', {
        reasonCode: 'permission_denied',
        reason: 'You do not have permission to perform this action',
    });
}

async function executeStopAction(params: Readonly<{
    targets: readonly SessionBulkActionTarget[];
    context: SessionBulkActionExecutionContext;
}>): Promise<SessionBulkActionExecutionResult> {
    const stopSession = requireOperation(params.context.stopSession, 'stopSession');
    return executeNetworkTargets({
        actionId: SESSION_BULK_ACTION_IDS.stop,
        targets: params.targets,
        context: params.context,
        runTarget: async (target) => {
            if (target.active === false) {
                return createTargetResult(target, 'skipped', {
                    reasonCode: 'session_inactive',
                    reason: 'Session is already inactive',
                });
            }
            if (target.canStop !== true) {
                return createPermissionDeniedResult(target);
            }
            // As the single stop reads it: an accepted stop that still winds down is done, and a refusal has its sentence.
            const stopped = await stopSession(target);
            if (isAcceptedPendingSessionStop(stopped)) return createTargetResult(target, 'succeeded');
            const fallback = params.context.stopErrorMessage ?? DEFAULT_STOP_ERROR_MESSAGE;
            return resultFromMutation(target,
                stopped.success ? stopped : { ...stopped, message: resolveSessionStopFailureMessage(stopped, fallback) }, fallback);
        },
    });
}

async function executeArchiveAction(params: Readonly<{
    targets: readonly SessionBulkActionTarget[];
    context: SessionBulkActionExecutionContext;
}>): Promise<SessionBulkActionExecutionResult> {
    // Capture every Home before runTasksWithLimit can await an earlier target.
    const activeServerId = getActiveServerSnapshot().serverId;
    const targets = params.targets.map(target => {
        const address = normalizeSessionAddress(target.serverId === undefined ? activeServerId : target.serverId, target.sessionId);
        const captured = address ? resolveSessionArchiveAddress(address) : null;
        return captured ? { ...target, serverId: captured.serverId } : target;
    });
    const archiveSession = requireOperation(params.context.archiveSession, 'archiveSession');
    const stopSession = params.context.stopSession;
    const stopSessionAndMaybeArchive = params.context.stopSessionAndMaybeArchive;

    return executeNetworkTargets({
        actionId: SESSION_BULK_ACTION_IDS.archive,
        targets,
        context: params.context,
        runTarget: async (target) => {
            if (target.archived === true) {
                return createTargetResult(target, 'skipped', {
                    reasonCode: 'already_archived',
                    reason: 'Session is already archived',
                });
            }
            if (target.canArchive !== true) {
                return createPermissionDeniedResult(target);
            }

            if (target.active === true) {
                if (!stopSession || !stopSessionAndMaybeArchive) {
                    return createTargetResult(target, 'failed', {
                        reasonCode: 'missing_active_archive_adapter',
                        reason: 'Active archive requires stop-and-archive support',
                    });
                }

                const address = normalizeSessionAddress(target.serverId, target.sessionId);
                if (!address) {
                    return createTargetResult(target, 'failed', {
                        reasonCode: 'missing_session_address',
                        reason: 'Active archive requires an exact Home-qualified Session target',
                    });
                }

                const completed = await stopSessionAndMaybeArchive({
                    target,
                    address,
                    hideInactiveSessions: params.context.hideInactiveSessions === true,
                    isPinned: target.pinned === true,
                    archiveAfterStop: 'always',
                    stopSession: () => stopSession(target),
                    archiveSession: (operation) => archiveSession(target, operation),
                    stopErrorMessage: params.context.stopErrorMessage ?? DEFAULT_STOP_ERROR_MESSAGE,
                    archiveErrorMessage: params.context.archiveErrorMessage ?? DEFAULT_ARCHIVE_ERROR_MESSAGE,
                });
                return createTargetResult(target, completed === false ? 'skipped' : 'succeeded',
                    completed === false ? { reasonCode: 'archive_pending' } : undefined);
            }

            const address = normalizeSessionAddress(target.serverId, target.sessionId);
            if (!address) return createTargetResult(target, 'failed', { reasonCode: 'missing_session_address' });
            const result = await archiveSessionWithPendingState(address, (operation) => archiveSession(target, operation));
            return result === false
                ? createTargetResult(target, 'skipped', { reasonCode: 'archive_pending' })
                : resultFromMutation(target, result, params.context.archiveErrorMessage ?? DEFAULT_ARCHIVE_ERROR_MESSAGE);
        },
    });
}

async function executeUnarchiveAction(params: Readonly<{
    targets: readonly SessionBulkActionTarget[];
    context: SessionBulkActionExecutionContext;
}>): Promise<SessionBulkActionExecutionResult> {
    const unarchiveSession = requireOperation(params.context.unarchiveSession, 'unarchiveSession');
    return executeNetworkTargets({
        actionId: SESSION_BULK_ACTION_IDS.unarchive,
        targets: params.targets,
        context: params.context,
        runTarget: async (target) => {
            if (target.archived !== true) {
                return createTargetResult(target, 'skipped', {
                    reasonCode: 'not_archived',
                    reason: 'Session is not archived',
                });
            }
            if (target.canUnarchive !== true) {
                return createPermissionDeniedResult(target);
            }
            return resultFromMutation(
                target,
                await unarchiveSession(target),
                'Failed to unarchive session',
            );
        },
    });
}

async function executeReadStateAction(params: Readonly<{
    actionId: typeof SESSION_BULK_ACTION_IDS.markRead | typeof SESSION_BULK_ACTION_IDS.markUnread;
    targets: readonly SessionBulkActionTarget[];
    context: SessionBulkActionExecutionContext;
}>): Promise<SessionBulkActionExecutionResult> {
    const setManualReadState = requireOperation(params.context.setManualReadState, 'setManualReadState');
    const readState: SessionBulkReadState = params.actionId === SESSION_BULK_ACTION_IDS.markRead ? 'read' : 'unread';
    return executeNetworkTargets({
        actionId: params.actionId,
        targets: params.targets,
        context: params.context,
        runTarget: async (target) => {
            if (target.readState !== 'read' && target.readState !== 'unread') {
                return createTargetResult(target, 'skipped', {
                    reasonCode: 'read_state_unavailable',
                    reason: 'Session read state is unavailable',
                });
            }
            if (target.readState === readState) {
                return createTargetResult(target, 'succeeded');
            }
            return resultFromMutation(
                target,
                await setManualReadState(target, readState),
                'Failed to update session read state',
            );
        },
    });
}

async function executeMoveToFolderAction(params: Readonly<{
    action: Extract<SessionBulkActionRequest, { id: typeof SESSION_BULK_ACTION_IDS.moveToFolder }>;
    targets: readonly SessionBulkActionTarget[];
    context: SessionBulkActionExecutionContext;
}>): Promise<SessionBulkActionExecutionResult> {
    const seen = new Set<string>();
    const targets = params.targets.filter(target => {
        const address = normalizeSessionAddress(target.serverId, target.sessionId);
        const key = address ? sessionAddressKey(address) : target.key;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
    if (!isFoldersFeatureEnabled(params.context)) {
        return skipAll({
            actionId: SESSION_BULK_ACTION_IDS.moveToFolder,
            targets,
            reasonCode: 'feature_disabled',
            reason: 'Session folders are disabled',
        });
    }

    if (!params.action.destinationServerId?.trim()) {
        return skipAll({
            actionId: SESSION_BULK_ACTION_IDS.moveToFolder,
            targets,
            reasonCode: 'folder_destination_scope_unavailable',
            reason: 'The destination folder scope is unavailable',
        });
    }

    const eligibilityByTarget = new Map(
        targets.map((target) => [
            target,
            resolveSessionListItemOrganizationEligibility({
                type: 'session',
                sessionId: target.sessionId,
                serverId: target.serverId ?? undefined,
            }, {
                foldersFeatureEnabled: true,
                destinationServerId: params.action.destinationServerId,
            }),
        ] as const),
    );

    const setSessionFolderAssignment = requireOperation(
        params.context.setSessionFolderAssignment,
        'setSessionFolderAssignment',
    );

    return executeBatchedNetworkTargets({
        actionId: SESSION_BULK_ACTION_IDS.moveToFolder,
        targets,
        context: params.context,
        failureFallback: 'Failed to move session',
        skipReason: (target) => {
            const eligibility = eligibilityByTarget.get(target);
            if (target.canMoveToFolder === true && eligibility?.canUseSessionFolders) return null;
            const destinationScopeMismatch = eligibility?.reason === 'destination-scope-mismatch';
            return {
                reasonCode: destinationScopeMismatch
                    ? 'folder_destination_scope_mismatch'
                    : 'folder_move_unavailable',
                reason: destinationScopeMismatch
                    ? 'Session belongs to a different Home'
                    : 'Session cannot be moved to this folder',
            };
        },
        runGroup: (group) => setSessionFolderAssignment({ ...group, folderId: params.action.folderId }),
    });
}

export async function executeSessionBulkAction(params: Readonly<{
    action: SessionBulkActionRequest;
    targets: readonly SessionBulkActionTarget[];
    context: SessionBulkActionExecutionContext;
}>): Promise<SessionBulkActionExecutionResult> {
    if (params.targets.length === 0) {
        return buildEmptyExecutionResult(params.action.id);
    }

    switch (params.action.id) {
        case SESSION_BULK_ACTION_IDS.pin:
        case SESSION_BULK_ACTION_IDS.unpin:
            return executePinAction({
                actionId: params.action.id,
                targets: params.targets,
                context: params.context,
            });
        case SESSION_BULK_ACTION_IDS.setAttentionStanding:
        case SESSION_BULK_ACTION_IDS.clearAttentionStanding:
            return executeAttentionStandingAction({
                actionId: params.action.id,
                targets: params.targets,
                context: params.context,
            });
        case SESSION_BULK_ACTION_IDS.tagsAdd:
        case SESSION_BULK_ACTION_IDS.tagsRemove:
        case SESSION_BULK_ACTION_IDS.tagsSet:
            return executeTagAction({
                action: params.action,
                targets: params.targets,
                context: params.context,
            });
        case SESSION_BULK_ACTION_IDS.stop:
            return executeStopAction({
                targets: params.targets,
                context: params.context,
            });
        case SESSION_BULK_ACTION_IDS.archive:
            return executeArchiveAction({
                targets: params.targets,
                context: params.context,
            });
        case SESSION_BULK_ACTION_IDS.unarchive:
            return executeUnarchiveAction({
                targets: params.targets,
                context: params.context,
            });
        case SESSION_BULK_ACTION_IDS.markRead:
        case SESSION_BULK_ACTION_IDS.markUnread:
            return executeReadStateAction({
                actionId: params.action.id,
                targets: params.targets,
                context: params.context,
            });
        case SESSION_BULK_ACTION_IDS.moveToFolder:
            return executeMoveToFolderAction({
                action: params.action,
                targets: params.targets,
                context: params.context,
            });
        default: {
            const unreachable: never = params.action;
            throw new Error(`Unsupported bulk session action: ${String(unreachable)}`);
        }
    }
}
