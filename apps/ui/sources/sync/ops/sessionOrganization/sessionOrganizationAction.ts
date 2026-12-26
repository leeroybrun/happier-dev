import { createUiProjectAccountRowsClient } from '@/sync/api/projects/projectAccountRowsClient';
import { workspaceRefResolutionContextV1 } from '@/sync/domains/workspaces/workspaceRefs';
import { ACTION_ID_FAMILIES_V1, SESSION_FOLDERS_REORDER_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { SessionOrganizationContentEnvelopeSchema, type SessionOrganizationContentEnvelope } from '@happier-dev/protocol/sessions/organization/content';
import { CreateOrUpdateSessionOrganizationTagRequestSchema, DeleteSessionOrganizationTagRequestSchema, SetWorkflowFolderAssignmentResponseV1Schema, type MutateSessionTagAssignmentsRequest } from '@happier-dev/protocol/sessions/organization/mutations';
import { executeSessionSectionActionV1, isSessionSectionActionIdV1, SessionSectionSetInputV1Schema } from '@happier-dev/protocol/actions/sessionFolders';
import { readSessionFolderProjectFactsV1 } from '@happier-dev/protocol/sessions/organization/folders';
import type { ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import type { HomeDomainActionIdV1 } from '@happier-dev/protocol/actions/homeDomainActionFamily';
import type { LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { applySessionOrganizationBatch } from '@/sync/api/session/sessionOrganizationApi';
import type { SessionOrganizationDisplayState } from '@/sync/domains/session/organization';
import { buildSessionOrganizationServerKey, buildSessionOrganizationSessionKey, sessionOrganizationTupleKeyBelongsToServer } from '@/sync/domains/session/organization/keys';
import { getStorage } from '@/sync/domains/state/storageStore';
import { runWithServerRequestAuthorityForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { readSessionSnapshotsForAuthority } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { readServerUnreachableFetchCode } from '@/sync/runtime/connectivity/transientConnectivityErrors';
import { readTypedAppFailure } from '@/sync/ops/actions/typedAppFailure';
import { fetchAndApplySessionOrganizationSnapshot } from './fetchSessionOrganizationSnapshot';
import { allocateSessionOrganizationFolderId, upsertSessionFolder } from './upsertSessionFolder';
import { upsertSessionTag } from './upsertSessionTag';
import { deleteSessionFolder } from './deleteSessionFolder';
import { deleteSessionTag } from './deleteSessionTag';
import { setSessionFolderAssignments } from './setSessionFolderAssignment';
import { setSessionTagAssignments } from './setSessionTagAssignments';

export function isSessionOrganizationResourceAction(actionId: HomeDomainActionIdV1): boolean {
    return actionId === 'session.tags.set' || isSessionSectionActionIdV1(actionId) || ACTION_ID_FAMILIES_V1.session_organization_resources.some(id => id === actionId);
}

function projectDisplay<T extends Readonly<{ display: SessionOrganizationContentEnvelope | null; displayState: SessionOrganizationDisplayState }>>(row: T) {
    const { displayState, ...definition } = row;
    return {
        ...definition,
        display: row.display && displayState.status === 'available'
            ? SessionOrganizationContentEnvelopeSchema.parse({ t: 'plain', v: displayState.value }) : row.display,
        ...(displayState.status === 'locked' && (displayState.reason === 'invalid_stored_display' || displayState.reason === 'storage_mode_mismatch')
            ? { displayState: { status: 'unavailable' as const, reason: displayState.reason } } : {}),
    };
}

/** Action projection of the same live organization readers/writers used by UI. */
export function createSessionOrganizationResourceAction(account: LazyActionAccountContext): NonNullable<ActionExecutorDeps['homeDomainAction']> {
    const run = createResourceActionRunner(account);
    return async request => {
        try {
            return await run(request);
        } catch (error) {
            const failure = readTypedAppFailure(error);
            if (failure) return failure;
            // The executor cannot name a browser's bare fetch failure; the connectivity owner can.
            const errorCode = readServerUnreachableFetchCode(error);
            if (errorCode) return { ok: false, errorCode, error: errorCode };
            throw error;
        }
    };
}

function readMountedFolderMoveSnapshot(
    state: ReturnType<ReturnType<typeof getStorage>['getState']>,
    serverId: string,
    input: unknown,
) {
    const request = SessionSectionSetInputV1Schema.parse(input);
    if ('entityKind' in request) return null;
    const folderAssignments = [];
    const complete = state.sessionOrganizationFolderAssignmentsCompleteByServerId[serverId] === true;
    for (const sessionId of request.sessionIds) {
        const assignment = state.sessionOrganizationFolderAssignmentsBySessionKey[buildSessionOrganizationSessionKey(serverId, sessionId)];
        if (!assignment && !complete) return null;
        if (assignment?.folderId) folderAssignments.push({ sessionId, folderId: assignment.folderId });
    }
    const folders = [];
    const visited = new Set<string>();
    for (let folderId = request.folderId; folderId !== null;) {
        const folder = state.sessionOrganizationFoldersByFolderKey[buildSessionOrganizationServerKey(serverId, folderId)];
        if (!folder || visited.has(folderId)) return null;
        folders.push(folder);
        visited.add(folderId);
        folderId = folder.parentFolderId;
    }
    return { folders, folderAssignments };
}

function createResourceActionRunner(account: LazyActionAccountContext): NonNullable<ActionExecutorDeps['homeDomainAction']> {
    return async ({ actionId, input, archiveSession, context }) => {
        account.assertCurrent();
        const params = { credentials: account.credentials, serverId: account.serverId,
            requestAtEndpoint: account.request, assertCurrent: account.assertCurrent };
        if (isSessionSectionActionIdV1(actionId)) {
            return await executeSessionSectionActionV1(actionId, input, {
                assertCurrent: account.assertCurrent,
                allocateFolderId: () => allocateSessionOrganizationFolderId(account.serverId),
                workspaceRefResolutionContext: workspaceRefResolutionContextV1(),
                readWorkspaceRefs: async () => {
                    const snapshot = await createUiProjectAccountRowsClient(account).read(context.signal, value => value.coverage === 'complete');
                    account.assertCurrent();
                    return snapshot.workspaceRefs;
                },
                readSessionProjects: async (sessionIds: readonly string[]) => {
                    const snapshots = await runWithServerRequestAuthorityForServerAccountScope({ scope: account.accountLifetime.scope,
                        activeRequest: account.request, ...(account.prepareRequest ? { prepareRequest: account.prepareRequest } : {}) },
                    authority => readSessionSnapshotsForAuthority({ authority, sessionIds, includeTurns: false, ownerMetadataOnly: true,
                        isCurrent: account.accountLifetime.isCurrent,
                        isHistoricalSessionDemandCurrent: account.accountLifetime.isCurrent }));
                    account.assertCurrent();
                    return new Map([...snapshots].flatMap(([id, result]) => {
                        if (!result.ok) return [];
                        const { session } = result.snapshot;
                        return [[id, readSessionFolderProjectFactsV1({ serverId: account.serverId, projectKey: session.projectKey,
                            metadata: readSessionOwnerMetadataView(session) })] as const];
                    }));
                },
                readSnapshot: async request => {
                    account.assertCurrent();
                    const state = getStorage().getState();
                    // Editing one folder reads the others, which a completely loaded list already holds.
                    if ((actionId === 'session.folders.update' || actionId === SESSION_FOLDERS_REORDER_ACTION_ID_V1)
                        && state.sessionOrganizationFoldersCompleteByServerId[account.serverId] === true) {
                        const folders = Object.entries(state.sessionOrganizationFoldersByFolderKey)
                            .filter(([key]) => sessionOrganizationTupleKeyBelongsToServer(key, account.serverId))
                            .map(([, folder]) => folder);
                        return { folders, folderAssignments: [] };
                    }
                    if (actionId === 'session.folder.set') {
                        const snapshot = readMountedFolderMoveSnapshot(state, account.serverId, input);
                        if (snapshot) return snapshot;
                    }
                    let snapshotReceived = false;
                    const snapshot = await fetchAndApplySessionOrganizationSnapshot({ ...params, request,
                        shouldContinue: account.accountLifetime.isCurrent,
                        onSnapshotReceived: () => { snapshotReceived = true; } });
                    account.assertCurrent();
                    if (!snapshot) throw new Error('action_account_scope_changed');
                    if (!snapshotReceived) return { ok: false, errorCode: 'section_membership_unavailable',
                        error: 'section_membership_unavailable' };
                    return snapshot;
                },
                upsertFolder: request => upsertSessionFolder({ ...params, request }),
                deleteFolder: request => deleteSessionFolder({ ...params, request }),
                setAssignments: (sessionIds, folderId) => setSessionFolderAssignments({ ...params, sessionIds, folderId }),
                setWorkflowAssignment: async (entityId, folderId) => {
                    const response = await applySessionOrganizationBatch({ ...params,
                        request: { sessionIds: [entityId], op: { kind: 'folder', request: { entityKind: 'workflow', folderId } } },
                    });
                    account.assertCurrent();
                    const entry = response.results[0]!;
                    if (!entry.ok) return { ok: false, errorCode: entry.error, error: entry.error };
                    const result = SetWorkflowFolderAssignmentResponseV1Schema.parse(entry.result);
                    getStorage().getState().acknowledgeWorkflowFolderAssignment(account.serverId, entityId, result.folderId);
                    return result;
                },
                archiveSession,
            });
        }
        let result: unknown;
        switch (actionId) {
            case 'session.tags.set': {
                const request = getActionSpec(actionId).inputSchema.parse(input) as { sessionIds: string[] } & MutateSessionTagAssignmentsRequest;
                result = await setSessionTagAssignments({ ...params, ...request });
                break;
            }
            case 'session.tags.create': case 'session.tags.rename':
                result = { tag: projectDisplay(await upsertSessionTag({ ...params,
                    request: CreateOrUpdateSessionOrganizationTagRequestSchema.parse(input) })) }; break;
            case 'session.tags.delete':
                result = await deleteSessionTag({ ...params, request: DeleteSessionOrganizationTagRequestSchema.parse(input) }); break;
            case 'session.tags.list': {
                const snapshot = await fetchAndApplySessionOrganizationSnapshot({ ...params,
                    shouldContinue: account.accountLifetime.isCurrent });
                account.assertCurrent();
                if (!snapshot) throw new Error('action_account_scope_changed');
                result = { snapshot: { ...snapshot, folders: snapshot.folders.map(projectDisplay),
                    tags: snapshot.tags.map(projectDisplay), labels: snapshot.labels.map(projectDisplay) } }; break;
            }
            default: return { ok: false, errorCode: 'unsupported_action', error: `unsupported_action:${actionId}` };
        }
        account.assertCurrent();
        return getActionSpec(actionId).outputSchema?.parse(result) ?? result;
    };
}
