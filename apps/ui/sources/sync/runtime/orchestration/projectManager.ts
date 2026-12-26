/**
 * Project Management System
 * Groups sessions by machine ID and path to create project entities
 */

import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import {
    Session,
    MachineMetadata,
    ScmCommitSelectionPatch,
    ScmStatus,
    ScmWorkingSnapshot,
} from '@/sync/domains/state/storageTypes';
import {
    clearWorkspaceScmCommitSelectionPatches,
    clearWorkspaceScmCommitSelectionPaths,
    getWorkspaceScmCommitSelectionPatches,
    getWorkspaceScmCommitSelectionPaths,
    markWorkspaceScmCommitSelectionPaths,
    pruneWorkspaceScmCommitSelectionPatches,
    pruneWorkspaceScmCommitSelectionPaths,
    removeWorkspaceScmCommitSelectionPatch,
    unmarkWorkspaceScmCommitSelectionPaths,
    upsertWorkspaceScmCommitSelectionPatch,
    type ScmSelectionWorkspaceState,
} from './projectScmSelectionState';
import type { WorkspaceScopeBase } from '@/sync/domains/workspaces/workspaceScope';
import { normalizeWorkspaceScopeBase, tryBuildWorkspaceCacheKey } from '@/sync/domains/workspaces/workspaceScope';
import { normalizeMachineHost } from '@happier-dev/protocol/machines/host/normalizeMachineHost';
import type { ScmOperationErrorCode } from '@happier-dev/protocol/scm/operationError';
import type { ScmOperationOutcome } from '@happier-dev/protocol/scm';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { resolveSessionMachineId } from '@/sync/domains/session/external/resolveSessionMachineId';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { readSessionDirectoryKind } from '@happier-dev/protocol/sessions/metadata/directory';
import { shallow } from 'zustand/vanilla/shallow';
import { areScmWorkingSnapshotsEquivalentIgnoringFetchedAt } from '@/scm/sync/snapshotDiff';

/**
 * Unique project identifier based on machine ID and path
 */
export type ProjectKey = WorkspaceScopeBase;

/** A native workspace change can alter file bytes while Git status and line counts stay equal. */
export type ScmSnapshotPublicationOptions = Readonly<{ contentChanged?: boolean; recovered?: boolean }>;

export function resolveProjectMachineScopeId(metadata: { machineId?: string | null; host?: string | null; externalSessionV1?: unknown }): string {
    const machineId = resolveSessionMachineId(metadata);
    if (machineId) return machineId;
    const host = normalizeMachineHost(metadata.host);
    if (host) return `host:${host}`;
    return 'unknown';
}

export function normalizeKnownProjectMachineId(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed === 'unknown' || trimmed.startsWith('host:')) return null;
    return trimmed;
}

export type ScmProjectOperationKind =
    | 'refresh'
    | 'stage'
    | 'unstage'
    | 'discard'
    | 'commit'
    | 'commit_undo'
    | 'fetch'
    | 'pull'
    | 'push'
    | 'revert'
    | 'remote_add'
    | 'remote_set_url'
    | 'remote_remove'
    | 'branch_merge'
    | 'branch_rebase'
    | 'branch_operation_continue'
    | 'branch_operation_abort'
    | 'branch_operation_skip'
    | 'branch_switch'
    | 'branch_create'
    | 'stash_create'
    | 'stash_restore'
    | 'create_pr';

export type ScmProjectOperationStatus = 'success' | 'failed';

export interface ScmProjectOperationLogEntry {
    id: string;
    timestamp: number;
    sessionId: string;
    operation: ScmProjectOperationKind;
    status: ScmProjectOperationStatus;
    path?: string;
    detail?: string;
    errorCode?: ScmOperationErrorCode;
    outcome?: ScmOperationOutcome;
    /** Transient Action diagnostics; the SCM outcome remains the operation authority. */
    failure?: ActionExecuteFailure;
}

export interface ScmProjectInFlightOperation {
    id: string;
    startedAt: number;
    sessionId: string;
    operation: ScmProjectOperationKind;
    phase: 'queued' | 'running';
    progressText?: string;
}

export type BeginScmProjectOperationResult =
    | { started: true; operation: ScmProjectInFlightOperation }
    | { started: false; reason: 'missing_project' | 'operation_in_flight'; inFlight: ScmProjectInFlightOperation | null };

export type ProjectScmSnapshotError = Readonly<{
    message: string;
    at: number;
    errorCode?: string;
    failure?: ActionExecuteFailure;
    nextAction?: Readonly<{ kind: 'start_workspace' }>;
}>;

/**
 * Project entity that groups sessions by location
 */
export interface Project extends ScmSelectionWorkspaceState {
    /** Unique internal ID (not stable between app restarts) */
    id: string;
    /** Project identifier */
    key: ProjectKey;
    /** List of active session IDs in this project */
    sessionIds: string[];
    /** Optional machine metadata */
    machineMetadata?: MachineMetadata | null;
    /** Source control status for this project (shared across all sessions) */
    scmStatus?: ScmStatus | null;
    /** Canonical source-control working snapshot for this project */
    scmSnapshot?: ScmWorkingSnapshot | null;
    scmRecoveryRevision?: number;
    /** Last error encountered while refreshing source-control snapshot for this project */
    scmSnapshotError?: ProjectScmSnapshotError | null;
    /** Bounded operation log for auditability */
    scmOperationLog?: ScmProjectOperationLogEntry[];
    /** Single in-flight write operation lock */
    scmOperationInFlight?: ScmProjectInFlightOperation | null;
    /** Timestamp when source-control status was last updated */
    lastScmStatusUpdate?: number;
    /** Project creation timestamp */
    createdAt: number;
}

/**
 * In-memory project manager
 */
class ProjectManager {
    private static readonly MAX_SCM_OPERATION_LOG = 200;
    private projects: Map<string, Project> = new Map();
    private projectSessionIdSets: Map<string, Set<string>> = new Map();
    private projectKeyToId: Map<string, string> = new Map();
    /**
     * The key each Project was registered under. A key string follows how its Home id resolves, which
     * changes when a Home's identity is learned or forgotten; retiring a Project releases the key it
     * registered, never a recomputed one that would leave the old key pointing at a removed Project.
     */
    private registeredKeyByProjectId: Map<string, string> = new Map();
    private sessionToProject: Map<string, string> = new Map();
    private nextProjectId = 1;
    private readonly workspaceScmRecoveryInFlight = new Set<string>();
    private readonly scmSnapshotListeners = new Set<Readonly<{
        listener: (scopeKey: string) => void;
        scopeKeys: ReadonlySet<string>;
    }>>();

    getWorkspaceScmRecoveryRevision(key: ProjectKey): number {
        return this.getProjectForWorkspace(key)?.scmRecoveryRevision ?? 0;
    }

    getWorkspaceScmRecoveryInFlight(key: ProjectKey): boolean {
        return this.workspaceScmRecoveryInFlight.has(this.getProjectKeyString(key));
    }

    setWorkspaceScmRecoveryInFlight(key: ProjectKey, inFlight: boolean): void {
        const scopeKey = this.getProjectKeyString(key);
        if (!scopeKey || this.workspaceScmRecoveryInFlight.has(scopeKey) === inFlight) return;
        if (inFlight) this.workspaceScmRecoveryInFlight.add(scopeKey);
        else this.workspaceScmRecoveryInFlight.delete(scopeKey);
        this.publishScmSnapshotChange(key);
    }

    /** SCM demand is independent of unrelated root-store publications. */
    subscribeScmSnapshots(listener: (scopeKey: string) => void, scopeKeys: ReadonlySet<string>): () => void {
        // The mounted projection owns this live selection, including Session paths
        // whose repository root has not been discovered yet.
        const subscription = { listener, scopeKeys };
        this.scmSnapshotListeners.add(subscription);
        return () => { this.scmSnapshotListeners.delete(subscription); };
    }

    private publishScmSnapshotChange(key: ProjectKey): void {
        const scopeKey = this.getProjectKeyString(key);
        for (const subscription of [...this.scmSnapshotListeners]) {
            if (subscription.scopeKeys.has(scopeKey)) subscription.listener(scopeKey);
        }
    }

    /**
     * Generate a unique key string from machine ID and path
     */
    private getProjectKeyString(key: ProjectKey): string {
        return tryBuildWorkspaceCacheKey(key) ?? '';
    }

    /**
     * Generate a new unique project ID
     */
    private generateProjectId(): string {
        return `project_${this.nextProjectId++}`;
    }

    /**
     * Get or create a project for the given key
     */
    private getOrCreateProject(key: ProjectKey, machineMetadata?: MachineMetadata | null): Project {
        const keyString = this.getProjectKeyString(key);
        if (!keyString) {
            throw new Error('Invalid project key');
        }
        let projectId = this.projectKeyToId.get(keyString);

        if (!projectId) {
            // Create new project
            projectId = this.generateProjectId();
            const now = Date.now();
            
            const project: Project = {
                id: projectId,
                key,
                sessionIds: [],
                machineMetadata,
                scmSnapshotError: null,
                createdAt: now,
                updatedAt: now
            };

            this.projects.set(projectId, project);
            this.projectSessionIdSets.set(projectId, new Set());
            this.projectKeyToId.set(keyString, projectId);
            this.registeredKeyByProjectId.set(projectId, keyString);
            
            return project;
        }

        const project = this.projects.get(projectId)!;
        
        // Update machine metadata if provided and different
        if (machineMetadata && project.machineMetadata !== machineMetadata) {
            project.machineMetadata = machineMetadata;
            project.updatedAt = Date.now();
        }

        return project;
    }

    /**
     * Add or update a session in the project system
     */
    addSession(
        session: Session,
        params?: MachineMetadata | null | Readonly<{ serverId?: string | null; machineMetadata?: MachineMetadata | null }>,
    ): void {
        // Session must have metadata path (machine id may be absent for legacy/terminal sessions).
        const metadata = readSessionOwnerMetadataView(session);
        if (readSessionDirectoryKind(metadata) === 'managed') {
            this.removeSession(session.id);
            return;
        }
        if (!metadata?.path) {
            return;
        }

        const serverId =
            params && typeof params === 'object' && 'serverId' in params
                ? String((params as { serverId?: unknown }).serverId ?? '').trim()
                : '';
        const effectiveServerId = serverId || 'unknown';
        const machineMetadata =
            params && typeof params === 'object' && 'serverId' in params
                ? ((params as { machineMetadata?: MachineMetadata | null }).machineMetadata ?? null)
                : (params as MachineMetadata | null | undefined);

        const projectKey: ProjectKey = {
            serverId: effectiveServerId,
            machineId: resolveProjectMachineScopeId(metadata),
            rootPath: metadata.path,
        };

        const normalized = normalizeWorkspaceScopeBase(projectKey);
        if (!normalized) return;
        const project = this.getOrCreateProject(normalized, machineMetadata);

        // Remove session from previous project if it was in one
        const previousProjectId = this.sessionToProject.get(session.id);
        if (previousProjectId === project.id) {
            return;
        }
        if (previousProjectId) {
            const previousProject = this.projects.get(previousProjectId);
            const previousSessionIdSet = this.projectSessionIdSets.get(previousProjectId);
            if (previousProject && previousSessionIdSet?.delete(session.id)) {
                const index = previousProject.sessionIds.indexOf(session.id);
                if (index !== -1) {
                    previousProject.sessionIds.splice(index, 1);
                }
                if (previousProject.scmOperationInFlight?.sessionId === session.id) {
                    previousProject.scmOperationInFlight = null;
                    this.publishScmSnapshotChange(previousProject.key);
                }
                previousProject.updatedAt = Date.now();

                // Remove empty projects
                if (previousProject.sessionIds.length === 0) {
                    this.removeProject(previousProjectId);
                }
            }
        }

        // Add session to new project if not already there
        let sessionIdSet = this.projectSessionIdSets.get(project.id);
        if (!sessionIdSet) {
            sessionIdSet = new Set(project.sessionIds);
            this.projectSessionIdSets.set(project.id, sessionIdSet);
        }
        if (!sessionIdSet.has(session.id)) {
            sessionIdSet.add(session.id);
            project.sessionIds.push(session.id);
            project.updatedAt = Date.now();
        }

        this.sessionToProject.set(session.id, project.id);
    }

    /**
     * Remove a session from the project system
     */
    removeSession(sessionId: string): void {
        const projectId = this.sessionToProject.get(sessionId);
        if (!projectId) {
            return;
        }

        const project = this.projects.get(projectId);
        if (!project) {
            this.sessionToProject.delete(sessionId);
            return;
        }

        // Remove session from project
        const sessionIdSet = this.projectSessionIdSets.get(projectId);
        if (sessionIdSet ? sessionIdSet.delete(sessionId) : true) {
            const index = project.sessionIds.indexOf(sessionId);
            if (index !== -1) {
                project.sessionIds.splice(index, 1);
                if (project.scmOperationInFlight?.sessionId === sessionId) {
                    project.scmOperationInFlight = null;
                    this.publishScmSnapshotChange(project.key);
                }
                project.updatedAt = Date.now();
            }
        }

        this.sessionToProject.delete(sessionId);

        // Remove empty projects
        if (project.sessionIds.length === 0) {
            this.removeProject(projectId);
        }
    }

    /**
     * Remove a project completely
     */
    private removeProject(projectId: string): void {
        const project = this.projects.get(projectId);
        if (!project) {
            return;
        }

        // Clean up all references
        const keyString = this.registeredKeyByProjectId.get(projectId);
        if (keyString !== undefined && this.projectKeyToId.get(keyString) === projectId) this.projectKeyToId.delete(keyString);
        this.registeredKeyByProjectId.delete(projectId);
        this.projects.delete(projectId);
        this.projectSessionIdSets.delete(projectId);

        // Remove session mappings
        for (const sessionId of project.sessionIds) {
            this.sessionToProject.delete(sessionId);
        }
        this.publishScmSnapshotChange(project.key);
    }

    /**
     * Get project by ID
     */
    getProject(projectId: string): Project | null {
        return this.projects.get(projectId) || null;
    }

    /**
     * Get project for a session
     */
    getProjectForSession(sessionId: string): Project | null {
        const projectId = this.sessionToProject.get(sessionId);
        if (!projectId) {
            return null;
        }
        return this.projects.get(projectId) || null;
    }

    /**
     * Update multiple sessions at once (for bulk operations)
     */
    updateSessions(
        sessions: Session[],
        machineMetadataMap?: Map<string, MachineMetadata>,
        serverIdRaw?: string | null,
    ): void {
        const serverId = String(serverIdRaw ?? '').trim() || 'unknown';
        // Track which sessions are still active
        const activeSessionIds = new Set<string>();
        for (let i = 0; i < sessions.length; i += 1) {
            activeSessionIds.add(sessions[i]!.id);
        }

        // Batch-remove sessions that are no longer in the list per affected project (O(N) instead of O(R*K))
        const removedByProjectId = new Map<string, Set<string>>();
        for (const [sessionId, projectId] of this.sessionToProject) {
            if (activeSessionIds.has(sessionId)) continue;
            let removed = removedByProjectId.get(projectId);
            if (!removed) {
                removed = new Set<string>();
                removedByProjectId.set(projectId, removed);
            }
            removed.add(sessionId);
        }
        for (const [projectId, removedIds] of removedByProjectId) {
            for (const sessionId of removedIds) {
                this.sessionToProject.delete(sessionId);
            }
            const project = this.projects.get(projectId);
            if (!project) continue;
            const sessionIdSet = this.projectSessionIdSets.get(projectId);
            if (sessionIdSet) {
                for (const sessionId of removedIds) {
                    sessionIdSet.delete(sessionId);
                }
            }
            const retained = project.sessionIds.filter((id) => !removedIds.has(id));
            if (retained.length !== project.sessionIds.length) {
                project.sessionIds = retained;
                if (project.scmOperationInFlight && removedIds.has(project.scmOperationInFlight.sessionId)) {
                    project.scmOperationInFlight = null;
                    this.publishScmSnapshotChange(project.key);
                }
                project.updatedAt = Date.now();
            }
            if (project.sessionIds.length === 0) {
                this.removeProject(projectId);
            }
        }

        // Add or update all current sessions
        for (const session of sessions) {
            const metadata = readSessionOwnerMetadataView(session);
            const machineMetadata = metadata?.machineId
                ? machineMetadataMap?.get(metadata.machineId)
                : undefined;
            this.addSession(session, { serverId, machineMetadata: machineMetadata ?? null });
        }
    }

    /**
     * Update source-control status for a project (identified by project key)
     */
    updateProjectScmStatus(projectKey: ProjectKey, scmStatus: ScmStatus | null): boolean {
        const keyString = this.getProjectKeyString(projectKey);
        if (!keyString) return false;
        const existed = this.projectKeyToId.has(keyString);
        const project = this.getOrCreateProject(normalizeWorkspaceScopeBase(projectKey) ?? projectKey);
        const changed = this.updateProjectScmStatusById(project.id, scmStatus);
        return changed || !existed;
    }

    /**
     * Update source-control snapshot for a project (identified by project key)
     */
    updateProjectScmSnapshot(projectKey: ProjectKey, scmSnapshot: ScmWorkingSnapshot | null): boolean {
        const keyString = this.getProjectKeyString(projectKey);
        if (!keyString) return false;
        const existed = this.projectKeyToId.has(keyString);
        if (!existed && scmSnapshot === null) return false;
        const project = this.getOrCreateProject(normalizeWorkspaceScopeBase(projectKey) ?? projectKey);
        const changed = this.updateProjectScmSnapshotById(project.id, scmSnapshot);
        return changed || !existed;
    }

    getProjectForWorkspace(scope: WorkspaceScopeBase): Project | null {
        const keyString = tryBuildWorkspaceCacheKey(scope);
        if (!keyString) return null;
        const projectId = this.projectKeyToId.get(keyString);
        return projectId ? (this.projects.get(projectId) ?? null) : null;
    }

    private getOrCreateProjectForWorkspace(scope: WorkspaceScopeBase): Project | null {
        const normalized = normalizeWorkspaceScopeBase(scope);
        if (!normalized) return null;
        return this.getOrCreateProject(normalized);
    }

    getWorkspaceScmStatus(scope: WorkspaceScopeBase): ScmStatus | null {
        const project = this.getProjectForWorkspace(scope);
        return project?.scmStatus ?? null;
    }

    updateWorkspaceScmStatus(scope: WorkspaceScopeBase, scmStatus: ScmStatus | null): boolean {
        const previous = this.getProjectForWorkspace(scope);
        const project = this.getOrCreateProjectForWorkspace(scope);
        if (!project) return false;
        const changed = this.updateProjectScmStatusById(project.id, scmStatus);
        return changed || previous === null;
    }

    getWorkspaceScmSnapshot(scope: WorkspaceScopeBase): ScmWorkingSnapshot | null {
        const project = this.getProjectForWorkspace(scope);
        return project?.scmSnapshot ?? null;
    }

    updateWorkspaceScmSnapshot(scope: WorkspaceScopeBase, scmSnapshot: ScmWorkingSnapshot | null, options?: ScmSnapshotPublicationOptions): boolean {
        const previous = this.getProjectForWorkspace(scope);
        if (!previous && scmSnapshot === null) return false;
        const project = this.getOrCreateProjectForWorkspace(scope);
        if (!project) return false;
        const changed = this.updateProjectScmSnapshotById(project.id, scmSnapshot, options);
        return changed || previous === null;
    }

    getWorkspaceScmSnapshotError(scope: WorkspaceScopeBase): ProjectScmSnapshotError | null {
        const project = this.getProjectForWorkspace(scope);
        return project?.scmSnapshotError ?? null;
    }

    updateWorkspaceScmSnapshotError(scope: WorkspaceScopeBase, error: ProjectScmSnapshotError | null): boolean {
        const previous = this.getProjectForWorkspace(scope);
        const project = this.getOrCreateProjectForWorkspace(scope);
        if (!project) return false;
        const changed = this.setProjectScmSnapshotError(project, error);
        return changed || previous === null;
    }

    private setProjectScmSnapshotError(project: Project, error: ProjectScmSnapshotError | null): boolean {
        // The same failure observed again is not a change; it keeps the first observation and publishes nothing.
        const previous = project.scmSnapshotError ?? null;
        if (previous === error || previous && error && previous.message === error.message
            && previous.errorCode === error.errorCode && previous.nextAction?.kind === error.nextAction?.kind
            && previous.failure?.errorCode === error.failure?.errorCode
            && previous.failure?.requestId === error.failure?.requestId
            && previous.failure?.effectAttempted === error.failure?.effectAttempted
            && (previous.failure?.failureCause === error.failure?.failureCause || sameStrictJsonValue(previous.failure?.failureCause, error.failure?.failureCause, { omitUndefinedObjectMembers: true }))) return false;
        project.scmSnapshotError = error;
        project.updatedAt = Date.now();
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    markWorkspaceScmCommitSelectionPaths(
        scope: WorkspaceScopeBase,
        paths: string[],
        selectedAt: number = Date.now(),
    ): boolean {
        if (!paths.some(Boolean)) return false;
        const project = this.getOrCreateProjectForWorkspace(scope);
        if (!project || !markWorkspaceScmCommitSelectionPaths(project, paths, selectedAt)) return false;
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    unmarkWorkspaceScmCommitSelectionPaths(scope: WorkspaceScopeBase, paths: string[]): boolean {
        const project = this.getProjectForWorkspace(scope);
        if (!project || !unmarkWorkspaceScmCommitSelectionPaths(project, paths)) return false;
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    clearWorkspaceScmCommitSelectionPaths(scope: WorkspaceScopeBase): boolean {
        const project = this.getProjectForWorkspace(scope);
        if (!project || !clearWorkspaceScmCommitSelectionPaths(project)) return false;
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    getWorkspaceScmCommitSelectionPaths(scope: WorkspaceScopeBase): string[] {
        const project = this.getProjectForWorkspace(scope);
        return getWorkspaceScmCommitSelectionPaths(project);
    }

    pruneWorkspaceScmCommitSelectionPaths(scope: WorkspaceScopeBase, activePaths: Set<string>): boolean {
        const project = this.getProjectForWorkspace(scope);
        if (!project || !pruneWorkspaceScmCommitSelectionPaths(project, activePaths)) return false;
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    upsertWorkspaceScmCommitSelectionPatch(
        scope: WorkspaceScopeBase,
        patchSelection: ScmCommitSelectionPatch,
        selectedAt: number = Date.now(),
    ): boolean {
        if (!patchSelection.path || !patchSelection.patch.trim()) return false;
        const project = this.getOrCreateProjectForWorkspace(scope);
        if (!project || !upsertWorkspaceScmCommitSelectionPatch(project, patchSelection, selectedAt)) return false;
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    getWorkspaceScmCommitSelectionPatches(scope: WorkspaceScopeBase): ScmCommitSelectionPatch[] {
        const project = this.getProjectForWorkspace(scope);
        return getWorkspaceScmCommitSelectionPatches(project);
    }

    removeWorkspaceScmCommitSelectionPatch(scope: WorkspaceScopeBase, path: string): boolean {
        const project = this.getProjectForWorkspace(scope);
        if (!project || !removeWorkspaceScmCommitSelectionPatch(project, path)) return false;
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    clearWorkspaceScmCommitSelectionPatches(scope: WorkspaceScopeBase): boolean {
        const project = this.getProjectForWorkspace(scope);
        if (!project || !clearWorkspaceScmCommitSelectionPatches(project)) return false;
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    pruneWorkspaceScmCommitSelectionPatches(scope: WorkspaceScopeBase, activePaths: Set<string>): boolean {
        const project = this.getProjectForWorkspace(scope);
        if (!project || !pruneWorkspaceScmCommitSelectionPatches(project, activePaths)) return false;
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    appendWorkspaceScmOperation(
        scope: WorkspaceScopeBase,
        entry: Omit<ScmProjectOperationLogEntry, 'id' | 'sessionId'>,
        sessionId: string = 'workspace',
    ): ScmProjectOperationLogEntry | null {
        const project = this.getOrCreateProjectForWorkspace(scope);
        if (!project) return null;

        if (!project.scmOperationLog) {
            project.scmOperationLog = [];
        }

        const next: ScmProjectOperationLogEntry = {
            id: `${entry.timestamp}-${Math.random().toString(36).slice(2, 10)}`,
            sessionId,
            operation: entry.operation,
            status: entry.status,
            timestamp: entry.timestamp,
            ...(entry.path ? { path: entry.path } : {}),
            ...(entry.detail ? { detail: entry.detail } : {}),
            ...(entry.errorCode ? { errorCode: entry.errorCode } : {}),
            ...(entry.outcome ? { outcome: entry.outcome } : {}),
            ...(entry.failure ? { failure: entry.failure } : {}),
        };

        project.scmOperationLog.push(next);
        if (project.scmOperationLog.length > ProjectManager.MAX_SCM_OPERATION_LOG) {
            project.scmOperationLog = project.scmOperationLog.slice(
                project.scmOperationLog.length - ProjectManager.MAX_SCM_OPERATION_LOG
            );
        }

        project.updatedAt = Date.now();
        this.publishScmSnapshotChange(project.key);
        return next;
    }

    getWorkspaceScmOperationLog(scope: WorkspaceScopeBase): ScmProjectOperationLogEntry[] {
        const project = this.getProjectForWorkspace(scope);
        if (!project?.scmOperationLog) return [];
        // Preserve newest append order when a write and its refresh finish in the same millisecond.
        return [...project.scmOperationLog].reverse().sort((a, b) => b.timestamp - a.timestamp);
    }

    beginWorkspaceScmOperation(
        scope: WorkspaceScopeBase,
        operation: ScmProjectOperationKind,
        startedAt: number = Date.now(),
        sessionId: string = 'workspace',
    ): BeginScmProjectOperationResult {
        const project = this.getOrCreateProjectForWorkspace(scope);
        if (!project) {
            return { started: false, reason: 'missing_project', inFlight: null };
        }

        if (project.scmOperationInFlight) {
            return { started: false, reason: 'operation_in_flight', inFlight: project.scmOperationInFlight };
        }

        const inFlight: ScmProjectInFlightOperation = {
            id: `${startedAt}-${Math.random().toString(36).slice(2, 10)}`,
            startedAt,
            sessionId,
            operation,
            phase: 'queued',
        };
        project.scmOperationInFlight = inFlight;
        project.updatedAt = startedAt;
        this.publishScmSnapshotChange(project.key);
        return { started: true, operation: inFlight };
    }

    finishWorkspaceScmOperation(scope: WorkspaceScopeBase, operationId: string): boolean {
        const project = this.getProjectForWorkspace(scope);
        if (!project?.scmOperationInFlight) return false;
        if (project.scmOperationInFlight.id !== operationId) return false;
        project.scmOperationInFlight = null;
        project.updatedAt = Date.now();
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    updateWorkspaceScmOperationProgress(scope: WorkspaceScopeBase, operationId: string, progressText?: string): boolean {
        const project = this.getProjectForWorkspace(scope);
        const current = project?.scmOperationInFlight;
        if (!project || !current || current.id !== operationId) return false;
        if (current.phase === 'running' && current.progressText === progressText) return false;
        project.scmOperationInFlight = { ...current, phase: 'running', progressText, ...(current.phase === 'queued' ? { startedAt: Date.now() } : {}) };
        project.updatedAt = Date.now();
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    getWorkspaceScmInFlightOperation(scope: WorkspaceScopeBase): ScmProjectInFlightOperation | null {
        const project = this.getProjectForWorkspace(scope);
        return project?.scmOperationInFlight ?? null;
    }

    /**
     * Update source-control status for a project (identified by project ID)
     */
    updateProjectScmStatusById(projectId: string, scmStatus: ScmStatus | null): boolean {
        const project = this.projects.get(projectId);
        if (!project || shallow(project.scmStatus ?? null, scmStatus)) return false;

        project.scmStatus = scmStatus;
        project.lastScmStatusUpdate = Date.now();
        project.updatedAt = Date.now();
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    /**
     * Update source-control snapshot for a project (identified by project ID)
     */
    updateProjectScmSnapshotById(projectId: string, scmSnapshot: ScmWorkingSnapshot | null, options?: ScmSnapshotPublicationOptions): boolean {
        const project = this.projects.get(projectId);
        if (!project || !options?.recovered && (project.scmSnapshot === scmSnapshot
            || !options?.contentChanged && areScmWorkingSnapshotsEquivalentIgnoringFetchedAt(project.scmSnapshot ?? null, scmSnapshot))) return false;

        if (options?.recovered) project.scmRecoveryRevision = (project.scmRecoveryRevision ?? 0) + 1;
        project.scmSnapshot = scmSnapshot;
        project.lastScmStatusUpdate = Date.now();
        project.updatedAt = Date.now();
        this.publishScmSnapshotChange(project.key);
        return true;
    }

    /**
     * Get source-control status for a project
     */
    getProjectScmStatus(projectId: string): ScmStatus | null {
        const project = this.projects.get(projectId);
        return project?.scmStatus || null;
    }

    /**
     * Get source-control snapshot for a project
     */
    getProjectScmSnapshot(projectId: string): ScmWorkingSnapshot | null {
        const project = this.projects.get(projectId);
        return project?.scmSnapshot || null;
    }

    /**
     * Get last source-control snapshot refresh error for a project.
     */
    getProjectScmSnapshotError(projectId: string): ProjectScmSnapshotError | null {
        const project = this.projects.get(projectId);
        return project?.scmSnapshotError || null;
    }

    /**
     * Clear source-control status for a project
     */
    clearProjectScmStatus(projectId: string): void {
        const project = this.projects.get(projectId);
        if (project) {
            const changed = project.scmSnapshot != null || project.scmStatus != null;
            project.scmStatus = null;
            project.scmSnapshot = null;
            project.lastScmStatusUpdate = Date.now();
            project.updatedAt = Date.now();
            if (changed) this.publishScmSnapshotChange(project.key);
        }
    }

    /**
     * Get source-control status for a session via its project
     */
    getSessionProjectScmStatus(sessionId: string): ScmStatus | null {
        const project = this.getProjectForSession(sessionId);
        return project?.scmStatus || null;
    }

    /**
     * Get source-control snapshot for a session via its project
     */
    getSessionProjectScmSnapshot(sessionId: string): ScmWorkingSnapshot | null {
        const project = this.getProjectForSession(sessionId);
        return project?.scmSnapshot || null;
    }

    /**
     * Get last source-control snapshot refresh error for a session via its project.
     */
    getSessionProjectScmSnapshotError(sessionId: string): ProjectScmSnapshotError | null {
        const project = this.getProjectForSession(sessionId);
        return project?.scmSnapshotError || null;
    }

    /**
     * Update source-control status for a session's project
     */
    updateSessionProjectScmStatus(sessionId: string, scmStatus: ScmStatus | null): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.updateProjectScmStatusById(project.id, scmStatus) : false;
    }

    /**
     * Update source-control snapshot for a session's project
     */
    updateSessionProjectScmSnapshot(sessionId: string, scmSnapshot: ScmWorkingSnapshot | null, options?: ScmSnapshotPublicationOptions): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.updateProjectScmSnapshotById(project.id, scmSnapshot, options) : false;
    }

    /**
     * Update last source-control snapshot refresh error for a session's project.
     */
    updateSessionProjectScmSnapshotError(
        sessionId: string,
        error: ProjectScmSnapshotError | null
    ): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.setProjectScmSnapshotError(project, error) : false;
    }

    /**
     * Mark file paths as selected for virtual commit scope by a session.
     */
    markSessionProjectScmCommitSelectionPaths(
        sessionId: string,
        paths: string[],
        selectedAt: number = Date.now(),
    ): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.markWorkspaceScmCommitSelectionPaths(project.key, paths, selectedAt) : false;
    }

    /**
     * Remove file paths from virtual commit selection for a session.
     */
    unmarkSessionProjectScmCommitSelectionPaths(sessionId: string, paths: string[]): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.unmarkWorkspaceScmCommitSelectionPaths(project.key, paths) : false;
    }

    /**
     * Clear virtual commit selection for a session.
     */
    clearSessionProjectScmCommitSelectionPaths(sessionId: string): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.clearWorkspaceScmCommitSelectionPaths(project.key) : false;
    }

    /**
     * Return virtual commit selection paths for a session in its current project.
     */
    getSessionProjectScmCommitSelectionPaths(sessionId: string): string[] {
        const project = this.getProjectForSession(sessionId);
        return getWorkspaceScmCommitSelectionPaths(project);
    }

    /**
     * Remove virtual commit selection paths that are no longer active in source-control snapshot.
     */
    pruneSessionProjectScmCommitSelectionPaths(sessionId: string, activePaths: Set<string>): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.pruneWorkspaceScmCommitSelectionPaths(project.key, activePaths) : false;
    }

    /**
     * Upsert a virtual commit patch selection for a session in its current project.
     */
    upsertSessionProjectScmCommitSelectionPatch(
        sessionId: string,
        patchSelection: ScmCommitSelectionPatch,
        selectedAt: number = Date.now(),
    ): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.upsertWorkspaceScmCommitSelectionPatch(project.key, patchSelection, selectedAt) : false;
    }

    /**
     * Return virtual commit patch selections for a session in its current project.
     */
    getSessionProjectScmCommitSelectionPatches(sessionId: string): ScmCommitSelectionPatch[] {
        const project = this.getProjectForSession(sessionId);
        return getWorkspaceScmCommitSelectionPatches(project);
    }

    /**
     * Remove virtual commit patch selection for a specific path.
     */
    removeSessionProjectScmCommitSelectionPatch(sessionId: string, path: string): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.removeWorkspaceScmCommitSelectionPatch(project.key, path) : false;
    }

    /**
     * Clear virtual commit patch selections for a session.
     */
    clearSessionProjectScmCommitSelectionPatches(sessionId: string): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.clearWorkspaceScmCommitSelectionPatches(project.key) : false;
    }

    /**
     * Remove virtual commit patch selections that are no longer active in source-control snapshot.
     */
    pruneSessionProjectScmCommitSelectionPatches(sessionId: string, activePaths: Set<string>): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.pruneWorkspaceScmCommitSelectionPatches(project.key, activePaths) : false;
    }

    appendSessionProjectScmOperation(
        sessionId: string,
        entry: Omit<ScmProjectOperationLogEntry, 'id' | 'sessionId'>,
    ): ScmProjectOperationLogEntry | null {
        const project = this.getProjectForSession(sessionId);
        return project ? this.appendWorkspaceScmOperation(project.key, entry, sessionId) : null;
    }

    beginSessionProjectScmOperation(
        sessionId: string,
        operation: ScmProjectOperationKind,
        startedAt: number = Date.now(),
    ): BeginScmProjectOperationResult {
        const project = this.getProjectForSession(sessionId);
        if (!project) {
            return {
                started: false,
                reason: 'missing_project',
                inFlight: null,
            };
        }
        return this.beginWorkspaceScmOperation(project.key, operation, startedAt, sessionId);
    }

    finishSessionProjectScmOperation(sessionId: string, operationId: string): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.finishWorkspaceScmOperation(project.key, operationId) : false;
    }

    updateSessionProjectScmOperationProgress(sessionId: string, operationId: string, progressText?: string): boolean {
        const project = this.getProjectForSession(sessionId);
        return project ? this.updateWorkspaceScmOperationProgress(project.key, operationId, progressText) : false;
    }

    getSessionProjectScmInFlightOperation(sessionId: string): ScmProjectInFlightOperation | null {
        const project = this.getProjectForSession(sessionId);
        return project?.scmOperationInFlight ?? null;
    }

    getSessionProjectScmOperationLog(sessionId: string): ScmProjectOperationLogEntry[] {
        const project = this.getProjectForSession(sessionId);
        if (!project?.scmOperationLog) return [];
        return [...project.scmOperationLog].reverse().sort((a, b) => b.timestamp - a.timestamp);
    }

    /**
     * Clear all projects (useful for testing or resetting state)
     */
    clear(): void {
        const changedKeys = [...this.projects.values()].map(project => project.key);
        this.projects.clear();
        this.projectSessionIdSets.clear();
        this.projectKeyToId.clear();
        this.registeredKeyByProjectId.clear();
        this.sessionToProject.clear();
        this.nextProjectId = 1;
        for (const key of changedKeys) this.publishScmSnapshotChange(key);
    }

    /**
     * Get statistics about the project system
     */
    getStats(): {
        projectCount: number;
        sessionCount: number;
        avgSessionsPerProject: number;
    } {
        const projectCount = this.projects.size;
        const sessionCount = this.sessionToProject.size;
        const avgSessionsPerProject = projectCount > 0 ? sessionCount / projectCount : 0;

        return {
            projectCount,
            sessionCount,
            avgSessionsPerProject: Math.round(avgSessionsPerProject * 100) / 100
        };
    }
}

// Singleton instance
export const projectManager = new ProjectManager();

/**
 * Helper function to create a project key
 */
export function createProjectKey(machineId: string, rootPath: string): ProjectKey {
    return { serverId: 'unknown', machineId, rootPath };
}

/**
 * Helper function to get project display name
 */
export function getProjectDisplayName(project: Project): string {
    // Try to extract folder name from path
    const pathParts = project.key.rootPath.split('/').filter(Boolean);
    const folderName = pathParts[pathParts.length - 1];
    
    if (folderName) {
        return folderName;
    }

    // Fallback to path
    return project.key.rootPath || 'Unknown Project';
}
