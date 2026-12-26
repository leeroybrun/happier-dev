import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/spawnSession';
import { readSessionRolesV1, type SessionRolesV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';
import type { HandoffWorkspaceActionV1 } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import type { SessionHandoffActionResultV1 } from '@happier-dev/protocol/sessions/control/handoff/handoffSchemas';
import { digestScopedSessionKey } from '@happier-dev/protocol/crypto/scopedSessionKeyDigestV1';
import { readSessionDirectoryKind } from '@happier-dev/protocol/sessions/metadata/directory';
import { FIRST_PROMPT_FORK_STRATEGY, readSessionInheritedTranscriptEdge } from '@happier-dev/protocol/sessions/metadata/sessionForkV1';
import type { SessionSentSecretsV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import type { SessionSpawnNewInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import type { MachineAccessRoleV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';

import type { CopiedSessionStart, MovedSessionStart } from '@/sync/api/externalActionAccountTransport';
import type { Metadata } from '@happier-dev/session-core/state';
import type { Session } from '@/sync/domains/state/storageTypes';
import { readSessionOwnerMetadataView, SESSION_OWNER_METADATA_PROJECTION } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { getSessionStorageKind } from '@/sync/domains/session/sessionStorageKind';
import type { Settings } from '@/sync/domains/settings/settings';

type AuthoredStart = ReturnType<typeof import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters').buildSessionSpawnNewInputV2FromAuthoringDraft>;
type MovableSession = Omit<Session, 'presence'> & { presence?: 'online' | number };
/** A start as its first one was made, with what limits the Agent wherever it runs. The computer's own sandbox rule applies there. */
type MovedStart = Readonly<{
    start: AuthoredStart;
    context: Readonly<{ admittedSessionRolesV1?: SessionRolesV1; workspaceWrites?: 'allow' | 'deny' }>;
}>;
/** Up to where the copy goes, and the person's message they edit there. It starts empty when that was their first one. */
export type CopiedConversation = Readonly<{ upToSeqInclusive: number; firstPrompt: boolean; draft?: Readonly<{ text: string; sourceMessageId: string }> }>;

/** Recap uses the hosted transcript when the move cannot exchange the Agent's own conversation. */
export function movesSessionByRecap(input: Readonly<{
    session: NonNullable<Parameters<typeof getSessionStorageKind>[0]> & Pick<Session, 'encryptionMode'>;
    sourceRole?: MachineAccessRoleV1;
    targetRole?: MachineAccessRoleV1;
    copy?: boolean;
}>): boolean {
    if (getSessionStorageKind(input.session) === 'direct') return false;
    return input.session.encryptionMode === 'plain'
        ? !input.copy && (input.sourceRole === 'use' || input.targetRole === 'use')
        : Boolean(input.copy || input.sourceRole || input.targetRole);
}

/** The Session as it runs now, for a start on another computer or a copy on the same one: its Agent, model, permissions, accounts and limits. */
async function projectMovedSessionStart(input: Readonly<{
    session: MovableSession; target: Readonly<{ serverId: string; machineId: string }>; directory: string | null; requestId: string;
}>): Promise<MovedStart> {
    const { session, target, directory, requestId } = input;
    const [{ buildNewSessionTempDataFromSessionConfiguration }, drafts] = await Promise.all([
        import('@/components/sessions/authoring/draft/sessionConfigurationSeed'),
        import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters'),
    ]);
    const draft = drafts.buildNewSessionAuthoringDraftFromTempData(buildNewSessionTempDataFromSessionConfiguration({
        session: session as Session, machineId: target.machineId, directoryOverride: directory }));
    const start = drafts.buildSessionSpawnNewInputV2FromAuthoringDraft({
        draft: { ...draft, executionTarget: { kind: 'machine', target } },
        permissionMode: draft.permissionMode ?? 'default', configurationUpdatedAtMs: draft.permissionModeUpdatedAt ?? 0, creationKey: requestId,
    });
    const { allowedTools, unlistedTools, workspaceWrites, approvalProfileId } = session[SESSION_OWNER_METADATA_PROJECTION]?.ownerMetadata.runtime ?? {};
    const roles = readSessionRolesV1(readSessionOwnerMetadataView(session));
    return { context: { ...(roles ? { admittedSessionRolesV1: roles } : {}), ...(workspaceWrites ? { workspaceWrites } : {}) }, start: { ...start, transcriptStorage: 'persisted',
        ...(allowedTools ? { allowedTools } : {}), ...(unlistedTools ? { unlistedTools } : {}),
        // Also a Team's profile: what limits the Agent keeps limiting it.
        ...(approvalProfileId === undefined ? {} : { approvalProfileId }) } };
}

/**
 * Moves a Session by recap to or from another person's computer. The Session stops once nothing on this device refuses
 * the start. If the destination then refuses because its Agent is missing, resume the Session where it ran before.
 * With `copy` nothing stops: a new Session starts beside this one, where it runs, and goes on from its messages.
 */
export async function moveSessionByRecap(input: Readonly<{
    targetMachineId: string;
    copy?: CopiedConversation;
    targetPath?: string;
    serverId: string;
    requestId: string;
    workspaceAction?: HandoffWorkspaceActionV1;
    settings: Pick<Settings, 'sessionReplayMaxSeedChars'>;
    readForeignMachineRole(machineId: string): MachineAccessRoleV1 | undefined;
    opened: Readonly<{ session: MovableSession; machineId: string | null }>;
    readSession(): Promise<Readonly<{ session: MovableSession }>>;
    readDataKey(): Promise<Uint8Array | null>;
    /** Whether that computer answers and has the folder. */
    checkFolder(machineId: string, directory: SessionSpawnNewInputV2['directory']): Promise<ActionExecuteFailure | null>;
    checkAgent(machineId: string, target: NonNullable<AuthoredStart['agentTarget']>): Promise<ActionExecuteFailure | null>;
    stop(): Promise<ActionExecuteFailure | null>;
    /** The destination start’s roster, or null when the destination received no secrets. */
    updateMetadata(update: (metadata: Metadata) => Metadata, sentSecrets?: SessionSentSecretsV1 | null): Promise<void>;
    /** Starts the Session there, and answers once it runs or was refused. */
    startThere(started: MovedStart, from: Readonly<{ movesSession: MovedSessionStart }> | Readonly<{ copiesSession: CopiedSessionStart }>): Promise<Readonly<{ ok: true; sessionId?: string }> | ActionExecuteFailure>;
    resumeHere(session: MovableSession, target: Readonly<{ machineId: string; basePath: string }>): Promise<ActionExecuteFailure | null>;
}>): Promise<Readonly<{ ok: true; result: SessionHandoffActionResultV1; copySessionId?: string }> | ActionExecuteFailure | null> {
    const { targetMachineId, serverId, requestId, copy } = input;
    let { session } = input.opened;
    const sourceMachineId = input.opened.machineId ?? readSessionOwnerMetadataView(session)?.machineId;
    if (!sourceMachineId) return null;
    const sourceRole = input.readForeignMachineRole(sourceMachineId);
    const targetRole = input.readForeignMachineRole(targetMachineId);
    if (!movesSessionByRecap({ session, sourceRole, targetRole, copy: copy !== undefined })) return null;
    if (!copy && sourceMachineId === targetMachineId) return failure('invalid_parameters', 'The Session already runs on this computer.');
    if (input.workspaceAction && input.workspaceAction.kind !== 'none') {
        return failure('unsupported_action', 'Files are not copied to or from another person\u2019s computer. Choose to move the Session without files.');
    }

    let stoppedSource = false;
    const stop = async () => {
        if (session.active === false) return null;
        const refused = await input.stop();
        if (!refused) {
            stoppedSource = true;
            ({ session } = await input.readSession());
        }
        return refused;
    };
    const metadata = readSessionOwnerMetadataView(session);
    if (!metadata) return failure('content_unavailable');
    const withoutFolder = readSessionDirectoryKind(metadata) === 'managed';
    const directory = withoutFolder ? null : input.targetPath ?? metadata.path;
    // The name and home folder of the computer it left go too: they would still make that computer count as this Session's.
    const place = (current: Metadata): Metadata => ({ ...current, machineId: targetMachineId, ...(directory ? { path: directory } : {}),
        ...(current.host === metadata.host ? { host: '' } : {}), ...(current.homeDir === metadata.homeDir ? { homeDir: '' } : {}) });
    const missing = directory ? await input.checkFolder(targetMachineId, { kind: 'path', path: directory }) : null;
    if (missing) return missing;
    const maxSeedChars = input.settings.sessionReplayMaxSeedChars;
    const recap = {
        ...(maxSeedChars === undefined ? {} : { maxSeedChars }),
        ...(metadata.sessionRollbackRangesV1 ? { sessionRollbackRangesV1: metadata.sessionRollbackRangesV1 } : {}),
        ...(readSessionInheritedTranscriptEdge(metadata.forkV1) ? { beganAsFork: true as const } : {}),
    };
    const done = { ok: true as const, result: { handoffId: requestId, workspace: { kind: 'none' as const },
        status: { handoffId: requestId, status: 'completed' as const, phase: 'finalizing' as const, recoveryActions: [] } } };

    if (copy) {
        const { upToSeqInclusive, firstPrompt, draft } = copy;
        const dataKey = firstPrompt ? null : await input.readDataKey();
        if (!firstPrompt && !dataKey) return failure('content_unavailable');
        const createdAtMs = Date.now();
        const started = await input.startThere(
            await projectMovedSessionStart({ session, target: { serverId, machineId: targetMachineId }, directory, requestId }),
            { copiesSession: { ...(dataKey ? { recap: { ...recap, copies: { sessionId: session.id, upToSeqInclusive,
                sessionKeyDigest: digestScopedSessionKey(session.id, dataKey) } } } : {}), ownerMetadata: {
                forkV1: { v: 1, parentSessionId: session.id, parentCutoffSeqInclusive: upToSeqInclusive, createdAtMs,
                    strategy: firstPrompt ? FIRST_PROMPT_FORK_STRATEGY : 'replay', requestId },
                ...(draft ? { forkInitialPromptV1: { v: 1, createdAtMs, ...draft } } : {}) } } });
        if (!started.ok) return started;
        // Without its id nobody can open the copy, or say that there is none.
        return started.sessionId ? { ...done, copySessionId: started.sessionId } : failure('outcome_unknown');
    }

    const moved = await projectMovedSessionStart({ session, target: { serverId, machineId: targetMachineId }, directory, requestId });
    if (moved.start.agentTarget) {
        const refusal = await input.checkAgent(targetMachineId, moved.start.agentTarget);
        if (refusal) return refusal;
    }
    const resumeSource = async (refusal: ActionExecuteFailure, restorePlacement?: () => Promise<void>): Promise<ActionExecuteFailure> => {
        if (refusal.errorCode !== SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING) return refusal;
        try {
            if (restorePlacement) {
                await restorePlacement();
                ({ session } = await input.readSession());
            }
            if (!stoppedSource || !await input.resumeHere(session, { machineId: sourceMachineId, basePath: metadata.path })) return refusal;
        } catch {
            // The original refusal is still the result of the move.
        }
        const details = typeof refusal.details === 'object' && refusal.details !== null ? refusal.details : {};
        return { ...refusal, details: { ...details, handoffRecovery: { kind: 'session_handoff_source_stopped' } } };
    };

    if (targetRole) {
        const plain = session.encryptionMode === 'plain';
        const dataKey = plain ? null : await input.readDataKey();
        if (!plain && !dataKey) return failure('content_unavailable');
        let sentSecrets: SessionSentSecretsV1 | undefined;
        const started = await input.startThere(moved, { movesSession: { sessionId: session.id, dataKey, recap, onSecretsSent: secrets => { sentSecrets = secrets; }, leave: async () => {
            const refused = await stop();
            if (refused) return refused;
            // Its own computer still has the Agent's conversation up to here, and goes on from it when the Session comes back.
            if (!sourceRole) await input.updateMetadata(current => ({ ...current,
                moveRecapV1: { v: 1, machineId: sourceMachineId, path: current.path, seenSeq: session.seq } }));
            return null;
        } } });
        if (!started.ok) return await resumeSource(started);
        await input.updateMetadata(place, sentSecrets ?? null);
    } else {
        const sentSecrets = session[SESSION_OWNER_METADATA_PROJECTION]?.ownerMetadata.sentSecrets ?? null;
        const refused = await stop();
        if (refused) return refused;
        await input.updateMetadata(current => {
            const next = place(current);
            const kept = current.moveRecapV1;
            return { ...next, moveRecapV1: kept?.machineId === targetMachineId && kept.path === next.path ? kept
                : { v: 1, machineId: targetMachineId, path: next.path } };
        }, null);
        ({ session } = await input.readSession());
        const notStarted = await input.resumeHere(session, { machineId: targetMachineId, basePath: readSessionOwnerMetadataView(session)?.path ?? '' });
        if (notStarted) return await resumeSource(notStarted, () => input.updateMetadata(current => ({
            ...current, machineId: sourceMachineId, path: metadata.path, host: metadata.host, homeDir: metadata.homeDir,
            moveRecapV1: metadata.moveRecapV1,
        }), sentSecrets));
    }
    return done;
}

function failure(errorCode: string, error = errorCode): ActionExecuteFailure {
    return { ok: false, errorCode, error };
}
