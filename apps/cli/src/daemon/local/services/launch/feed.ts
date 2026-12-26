import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionOperationSnapshotV1, LocalServiceLauncherSnapshotV1, LocalServiceLaunchTargetV1 } from '@happier-dev/protocol';
import type { MachineWorkspaceRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { hasUncertainLocalServiceNativeCustodyV1, LocalServiceEstablishmentFailureV1Schema, type DaemonLocalServiceLauncherSnapshotRequestV1 } from '@happier-dev/protocol/local/services/launcher/v1';

import { getHostWorktreePortsOwner, type WorktreePortsOwner } from '@/workspaces/execution/worktreePorts';
import { canonicalAbsolutePathsEqual, expandHomeDirPath } from '../../../../utils/path/expandHomeDirPath';
import { waitForChangeOrDeadline } from '@/daemon/lifecycle/waitForChangeOrDeadline';
import { isWorkspacePathWithin } from '../inventory/provenance';
import type { LocalServiceInventoryRegistry } from '../inventory/registry';
import type { NormalizedLocalServiceInventoryEntry } from '../inventory/scanner';
import { buildLocalServicePreviewBrowserTarget, listLocalServicePreviewResources, type LocalServicePreviewRegistry } from '../preview/registry';
import { formatProjectManagedServicePreviewAddress, readProjectManagedServicePreviewEndpoint } from '../preview/projectEndpoint';
import { selectVisibleMachineProjectServices } from './machineServiceDisclosure';
import type { LocalServiceLauncherRunTarget, LocalServiceRunTargetDiscovery, LocalServiceRunTargetDiscoveryOptions } from './runTargets';
import type { LocalServiceLauncherHistoryStore } from './leaves';
import { buildLocalServiceLauncherSnapshot, formatLocalServiceLauncherTitle } from './suggestions';
import type { createManagedServicesOwner, ProjectManagedServiceHandle } from '@/plugins/runtime/invocation/services/managedServicesOwner';
import { selectManagedOwnedTreeEndpoint } from '@/plugins/runtime/invocation/services/managedOwnedTreeEndpoint';
import { projectStartingServiceTargets } from './starting';

type ProjectManagedServicesFeed = Pick<ReturnType<typeof createManagedServicesOwner>, 'listProjectServices' | 'readProcessRoots'>
    & Partial<Pick<ReturnType<typeof createManagedServicesOwner>, 'restoreProjectServices'>>;

export type LocalServiceLauncherFeedSnapshotRequest = Readonly<{
    /** Host-only lifetime of the requesting launcher observation. */
    signal?: AbortSignal;
    sessionId?: string;
    /** Host-only mutation read: an unresolved Workspace must not broaden to Machine scope. */
    requireWorkspaceScope?: true;
    projection?: 'managed_bindings';
    /** Host-private Home admission; never accepted from launcher wire operands. With the
     * requester's own Session, the read is that Session's workspace, whatever scope or root was
     * asked, discovered under their own Account, or none when their sign-in isn't here. Without a Session it is the
     * folder of their own Project that they name; otherwise their installed bindings only. */
    requesterManagedServices?: Readonly<{ serverId: string; accountId: string; ownSession?: Readonly<{
        sessionId?: string; readFolder?: () => Promise<string | null>; account: Exclude<LocalServiceRunTargetDiscoveryOptions['projectDefinitionAccount'], undefined> }> }>;
    /** Host-only material update: use admitted discovery facts and live supervisor state. */
    discovery?: 'cached';
    /** Explicit scope: `machine` skips workspace scoping; `workspace` (default) keeps it. */
    scope?: 'workspace' | 'machine';
    /** Session-less project scoping by repo root (canonicalized at this daemon boundary). */
    workspaceRoot?: string;
    /** Names only the folder of the requester's own Session, where no Account here opens their Projects. */
    workspaceRef?: DaemonLocalServiceLauncherSnapshotRequestV1['workspaceRef'];
}>;

export type LocalServiceLauncherFeed = Readonly<{
    getSnapshot(request?: LocalServiceLauncherFeedSnapshotRequest,
        inventoryEntries?: readonly NormalizedLocalServiceInventoryEntry[]): Promise<LocalServiceLauncherSnapshotV1>;
}>;

type LocalServiceRunTargetsProviderOptions = LocalServiceRunTargetDiscoveryOptions & Readonly<{ acceptedWorkspaceRefs?: readonly MachineWorkspaceRefV1[] }>;
export type LocalServiceRunTargetsProvider =
    (workspaceRoots?: readonly string[], options?: LocalServiceRunTargetsProviderOptions) => LocalServiceRunTargetDiscovery | Promise<LocalServiceRunTargetDiscovery>;

/**
 * Resolves the workspace PATH(s) a session id is anchored to. The feed turns a
 * per-request `sessionId` into a workspace-PATH scope (D1) — every service in that path
 * is kept regardless of which session started it; session is attribution, not a filter.
 */
export type LocalServiceSessionWorkspacePathsResolver =
    (sessionId: string) => readonly string[] | Promise<readonly string[]>;

export type CreateLocalServiceLauncherFeedInput = Readonly<{
    machineId: string;
    accountId?: string;
    sessionId?: string;
    inventoryRegistry: LocalServiceInventoryRegistry;
    previewRegistry: LocalServicePreviewRegistry;
    runTargets?: readonly LocalServiceLauncherRunTarget[] | LocalServiceRunTargetsProvider;
    projectManagedServices?: ProjectManagedServicesFeed;
    worktreePorts?: Pick<WorktreePortsOwner, 'read'>;
    /** Already scoped by the installed Account operation owner, never client pending state. */
    startOperations?: () => readonly ActionOperationSnapshotV1[];
    history?: Pick<LocalServiceLauncherHistoryStore, 'isDismissed'>;
    onRunTargetsError?: (error: unknown) => void;
    terminateDetectedEnabled?: () => boolean;
    resolveSessionWorkspacePaths?: LocalServiceSessionWorkspacePathsResolver;
    now?: () => number;
}>;

function withoutLaunchActions(target: LocalServiceLaunchTargetV1): LocalServiceLaunchTargetV1 {
    const actions = target.actions.filter((action) => (
        action === 'terminate_detected' || action === 'register_preview' || action === 'open_preview'
    ));
    return actions.length === target.actions.length ? target : { ...target, actions };
}

function fenceExecutableAuthority(target: LocalServiceLaunchTargetV1): LocalServiceLaunchTargetV1 {
    // The feed does not own executable launch authority. Private-preview lifecycle actions
    // resolve an existing listener through the server access owner and remain reachable.
    return withoutLaunchActions(target);
}

function sourcePriority(target: LocalServiceLaunchTargetV1): number {
    if (target.source === 'managed_service' && (target.serviceState !== 'stopped' || !target.sourceClass)) return 0;
    if (target.source === 'registered_preview') return 0;
    if (target.source === 'inventory_entry' && target.browserTarget) return 1;
    if (target.source === 'inventory_entry') return 2;
    if (target.source === 'terminal_url') return 3;
    if (target.source === 'workspace_file_asset') return 4;
    if (target.source === 'recent') return 5;
    // Package scripts are inert suggestions (D6): rank lowest, below every running/openable
    // source, so static package.json reads never dominate actually-running services.
    if (target.source === 'package_script') return 6;
    return 7;
}

function managedTarget(handle: ProjectManagedServiceHandle): LocalServiceLaunchTargetV1 {
    const snapshot = handle.snapshot();
    const servingCurrent = handle.isCurrent();
    const title = handle.kind === 'environment' ? handle.composeService : formatLocalServiceLauncherTitle(
        handle.declaration.selection.kind === 'manifest' ? handle.declaration.selection.name : handle.declaration.selection.source.target);
    const active = snapshot.state !== 'stopped' && snapshot.state !== 'failed';
    const unavailableReason = active && snapshot.nativePhase === 'unknown'
        ? 'managed_service_native_state_unknown'
        : active && snapshot.nativePhase === 'stopped'
            ? 'managed_service_native_cleanup_unconfirmed' : undefined;
    const endpointUrl = servingCurrent && !unavailableReason ? snapshot.baseUrl : null;
    const diagnostics: NonNullable<LocalServiceLaunchTargetV1['diagnostics']> =
        handle.kind === 'workspace' && active ? [...(handle.launchEnvironmentDiagnostics ?? [])] : [];
    if (snapshot.state === 'failed' || snapshot.state === 'unhealthy') {
        // The supervisor owns sanitization and retention bounds for process output.
        for (const { code, severity, message, details } of snapshot.diagnostics) {
            const failure = LocalServiceEstablishmentFailureV1Schema.safeParse(details?.establishmentFailure);
            diagnostics.push({ code, severity, ...(message !== undefined ? { message } : {}),
                ...(failure.success ? { establishmentFailure: failure.data } : {}) });
        }
    }
    const previewEndpoint = handle.kind === 'workspace' ? readProjectManagedServicePreviewEndpoint(handle) : null;
    return {
        id: handle.serviceId, source: 'managed_service',
        sourceClass: { kind: 'managed_service', managedServiceId: handle.instanceId },
        ...(handle.kind === 'environment' ? { machineId: handle.machineId, lifecyclePurpose: handle.lifecyclePurpose,
            environment: { environmentId: handle.environmentId, environmentInstanceId: handle.environmentInstanceId,
                deploymentId: handle.deploymentId, composeService: handle.composeService } } : {
        machineId: handle.workspace.machineId, workspaceId: handle.workspace.id,
        workspace: { serverId: handle.workspace.serverId, workspaceId: handle.workspace.id,
            machineId: handle.workspace.machineId, rootPath: handle.workspace.rootPath },
        declaration: handle.declaration, cwd: handle.cwd,
        ...(handle.execution ? { execution: handle.execution } : {}), startedByAccountId: handle.requester.accountId }),
        title,
        ...(handle.terminalView ? { terminalView: handle.terminalView } : {}),
        ...(handle.kind === 'workspace' && handle.portSource ? { portSource: handle.portSource } : {}),
        ...(handle.kind === 'workspace' ? { browserTarget: { kind: 'localServicePreview' as const,
            targetId: handle.serviceId, machineId: handle.workspace.machineId, display: { title,
                ...(previewEndpoint ? { addressLabel: formatProjectManagedServicePreviewAddress(previewEndpoint) } : {}) } } } : {}),
        ...(handle.kind === 'workspace' ? { subtitle: handle.cwd } : {}), confidence: 'high',
        state: snapshot.state === 'starting' ? 'starting' : 'available',
        serviceState: snapshot.state,
        ...(diagnostics.length ? { diagnostics } : {}),
        ...(unavailableReason ? { unavailableReason } : {}),
        ...(snapshot.startedAtMs !== null ? { startedAtMs: snapshot.startedAtMs } : {}),
        endpointKind: handle.endpointKind === 'none' && snapshot.baseUrl ? 'http' : handle.endpointKind,
        ...(snapshot.readiness ? { readiness: snapshot.readiness } : {}),
        ...(endpointUrl ? { endpointUrl } : {}),
        // Serving retirement does not settle native custody. The authenticated
        // Machine control path still owns Stop/retry for that exact occurrence.
        // The private-preview owner admits Workspace occurrences. Opening one does
        // not depend on a scanner listener or a pre-existing registration.
        // A Failed Workspace occurrence stays supervised until dismissed, and Restart admits it (stop the remnant, then
        // start again): it is still managed. Preview registration needs a serving occurrence.
        actions: active || (snapshot.state === 'failed' && handle.kind === 'workspace' && servingCurrent)
            ? ['manage', ...(active && previewEndpoint ? ['register_preview' as const] : [])] : [],
    };
}

function sortTargets(targets: readonly LocalServiceLaunchTargetV1[]): LocalServiceLaunchTargetV1[] {
    return [...targets].sort((a, b) => (
        sourcePriority(a) - sourcePriority(b)
        || a.title.localeCompare(b.title)
        || a.id.localeCompare(b.id)
    ));
}

async function resolveRunTargets(
    value: CreateLocalServiceLauncherFeedInput['runTargets'],
    onError: CreateLocalServiceLauncherFeedInput['onRunTargetsError'],
    workspaceRoots?: readonly string[],
    options?: LocalServiceRunTargetsProviderOptions,
): Promise<LocalServiceRunTargetDiscovery | undefined> {
    if (!value) return { targets: [], worktreePortDefinitions: [] };
    if (typeof value !== 'function') return { targets: value, worktreePortDefinitions: [] };

    try {
        return await value(workspaceRoots, options);
    } catch (error) {
        onError?.(error);
        return undefined;
    }
}

async function resolveScopePaths(input: Readonly<{
    scope: 'workspace' | 'machine' | undefined;
    workspaceRoot: string | undefined;
    resolver: CreateLocalServiceLauncherFeedInput['resolveSessionWorkspacePaths'];
    sessionId: string | undefined;
}>): Promise<readonly string[] | undefined> {
    // Explicit machine scope: full machine view, no workspace filtering.
    if (input.scope === 'machine') {
        return undefined;
    }
    // Session-less project scoping: canonicalize the raw UI workspaceRoot at this daemon
    // boundary (expand `~/...`/`~\...`) before it is used for path containment. Never pass
    // a raw UI path straight into filtering (root path-canonicalization rule).
    if (input.workspaceRoot) {
        return [expandHomeDirPath(input.workspaceRoot)];
    }
    if (!input.resolver || !input.sessionId) return undefined;
    const paths = await input.resolver(input.sessionId);
    return paths.length > 0 ? paths : undefined;
}

export function createLocalServiceLauncherFeed(
    input: CreateLocalServiceLauncherFeedInput,
): LocalServiceLauncherFeed & Readonly<{
    refreshRunTargets(workspaceRoots?: readonly string[], signal?: AbortSignal, options?: LocalServiceRunTargetDiscoveryOptions): Promise<void>;
    resolveWorkspaceScope(request?: LocalServiceLauncherFeedSnapshotRequest): Promise<readonly string[] | undefined>;
}> {
    const now = input.now ?? (() => Date.now());
    // Custody can settle before the next scan. Retain only correlations proven
    // against native roots for the cached provenance object, never an address or
    // PID tombstone that could hide a fresh listener after process reuse.
    const cachedInventoryOwners = new WeakMap<NonNullable<NormalizedLocalServiceInventoryEntry['provenance']>, string>();
    // Discovery and native lifecycle advance independently. A native readiness/exit
    // publication projects the last discovery observation without repeating its I/O.
    // Keep suggestions separate at ingestion so Machine reads never walk the retained
    // checkout × script collection, including after a Workspace read or watch update.
    let observedDeclarations: readonly LocalServiceLauncherRunTarget[] = [];
    let observedPackageScripts: readonly LocalServiceLauncherRunTarget[] = [];
    let observedWorktreePortDefinitions: LocalServiceRunTargetDiscovery['worktreePortDefinitions'] = [];
    // Record which scopes have their first observation; the collections above remain
    // the sole data owner. An unscoped read does not admit a later, newly requested root.
    const declarationScopes = new Set<string | undefined>();
    const packageScriptScopes = new Set<string | undefined>();
    const hasObservation = (scopes: ReadonlySet<string | undefined>, roots?: readonly string[]) => roots
        ? roots.every(root => [...scopes].some(observed => observed !== undefined && isWorkspacePathWithin(observed, root)))
        : scopes.has(undefined);
    let discovery = Promise.resolve();
    const refreshRunTargets = (workspaceRoots?: readonly string[], signal?: AbortSignal, options?: LocalServiceRunTargetDiscoveryOptions,
        reuseObservation = false): Promise<void> => {
        const read = discovery.then(async () => {
            if (signal?.aborted) return;
            // Decide inside the existing serial read so concurrent first demands share it.
            if (reuseObservation && hasObservation(declarationScopes, workspaceRoots)
                && (options?.includePackageScripts === false || hasObservation(packageScriptScopes, workspaceRoots))) return;
            const observation = resolveRunTargets(input.runTargets, input.onRunTargetsError, workspaceRoots, options).then(result => {
                // A retired read can finish native I/O, but may neither hold a
                // fresh viewer nor replace its admitted declarations afterward.
                if (signal?.aborted || result === undefined) return;
                const declarations: LocalServiceLauncherRunTarget[] = [];
                const packageScripts: LocalServiceLauncherRunTarget[] = [];
                for (const target of result.targets) {
                    if ('launchIntent' in target || target.packageScript) packageScripts.push(target);
                    else declarations.push(target);
                }
                const replaceObservation = (current: readonly LocalServiceLauncherRunTarget[], next: readonly LocalServiceLauncherRunTarget[]) => workspaceRoots ? [
                    ...current.filter(target => !workspaceRoots.some(root => isWorkspacePathWithin(root, target.cwd))),
                    ...next.filter(target => workspaceRoots.some(root => isWorkspacePathWithin(root, target.cwd))),
                ] : next;
                observedDeclarations = replaceObservation(observedDeclarations, declarations);
                observedWorktreePortDefinitions = workspaceRoots ? [
                    ...observedWorktreePortDefinitions.filter(observed => !workspaceRoots.some(root => isWorkspacePathWithin(root, observed.rootPath))),
                    ...result.worktreePortDefinitions.filter(observed => workspaceRoots.some(root => isWorkspacePathWithin(root, observed.rootPath))),
                ] : result.worktreePortDefinitions;
                for (const root of workspaceRoots ?? [undefined]) declarationScopes.add(root);
                // A declarations-only read has no new observation of Workspace suggestions.
                if (options?.includePackageScripts !== false) {
                    observedPackageScripts = replaceObservation(observedPackageScripts, packageScripts);
                    for (const root of workspaceRoots ?? [undefined]) packageScriptScopes.add(root);
                }
            });
            if (signal) await waitForChangeOrDeadline({ signal, waitForChange: () => observation });
            else await observation;
        });
        discovery = read.catch(() => undefined);
        return read;
    };
    const resolveWorkspaceScope = (request?: LocalServiceLauncherFeedSnapshotRequest) => resolveScopePaths({
        scope: request?.scope,
        workspaceRoot: request?.workspaceRoot,
        resolver: input.resolveSessionWorkspacePaths,
        sessionId: request?.sessionId ?? input.sessionId,
    });
    return {
        refreshRunTargets,
        resolveWorkspaceScope,
        async getSnapshot(request, observedInventoryEntries) {
            const ownSession = request?.requesterManagedServices?.ownSession;
            const ownSessionId = ownSession?.sessionId;
            const bindingsOnly = request?.projection === 'managed_bindings'
                || request?.requesterManagedServices !== undefined && ownSession === undefined;
            if (bindingsOnly && !input.projectManagedServices) {
                throw createActionExecuteFailureError({ ok: false, errorCode: 'project_service_bindings_unavailable', error: 'Project Service binding owner is unavailable' });
            }
            const sessionId = ownSessionId ?? request?.sessionId ?? input.sessionId;
            let workspaceScopePaths = await resolveWorkspaceScope(ownSessionId ? { sessionId: ownSessionId } : request);
            // This Machine keeps no record of a signed-in Session that ended; Home still names its folder.
            if (ownSession?.readFolder && !workspaceScopePaths?.length) {
                const folder = await ownSession.readFolder();
                if (folder) workspaceScopePaths = [folder];
            }
            if ((request?.requireWorkspaceScope || ownSession) && !workspaceScopePaths?.length) {
                throw createActionExecuteFailureError({ ok: false, errorCode: 'local_service_workspace_scope_unavailable', error: 'Local service workspace scope is unavailable' });
            }
            const includePackageScripts = ownSession !== undefined || request?.scope !== 'machine';
            // Complete bindings read cached listener evidence without waiting for discovery.
            // Both projections must retain the same managed identity and preview presentation.
            // The requester's own discovery stays private to this read: their Account qualifies its
            // Projects, and the Machine's shared observation is neither read nor replaced.
            const own = ownSession ? await resolveRunTargets(input.runTargets, input.onRunTargetsError, workspaceScopePaths,
                { includePackageScripts, projectDefinitionAccount: ownSession.account,
                    // A Session's folder comes from its own record, never from the request.
                    ...(ownSession.account === null && request?.workspaceRef && workspaceScopePaths?.[0] ? { acceptedWorkspaceRefs: [{
                        ...request.workspaceRef, machineId: input.machineId, rootPath: workspaceScopePaths[0], createdAtMs: 0 }] } : {}) }) : undefined;
            if (!bindingsOnly && !ownSession && request?.discovery !== 'cached') {
                await refreshRunTargets(workspaceScopePaths, request?.signal, { includePackageScripts }, true);
            }
            const selectedRoot = !bindingsOnly && workspaceScopePaths?.length === 1 ? workspaceScopePaths[0] : undefined;
            const declaredPorts = selectedRoot ? (own?.worktreePortDefinitions ?? observedWorktreePortDefinitions).find(definition => canonicalAbsolutePathsEqual(definition.rootPath, selectedRoot)) : undefined;
            const worktreePorts = selectedRoot && declaredPorts
                ? { rootPath: selectedRoot, declaredSlots: declaredPorts.slots, result: await (input.worktreePorts ?? getHostWorktreePortsOwner()).read({ rootPath: selectedRoot }) }
                : undefined;
            const runTargets = bindingsOnly ? [] : ownSession ? own?.targets ?? [] : includePackageScripts
                ? [...observedDeclarations, ...observedPackageScripts] : observedDeclarations;
            // The scan publisher projects this same observation before deciding whether to wake
            // readers. Ordinary reads use the registry's annotated, visible inventory.
            // A requester sees the listeners of their own Session's processes, never anybody else's.
            const readableEntries = request?.requesterManagedServices && !ownSessionId ? []
                : observedInventoryEntries ?? input.inventoryRegistry.getSnapshot().entries;
            const inventoryEntries = ownSessionId
                ? readableEntries.filter(entry => entry.provenance?.session?.id === ownSessionId) : readableEntries;
            const previewResources = request?.requesterManagedServices ? [] : listLocalServicePreviewResources(input.previewRegistry);
            const managedPreviews = new Map(previewResources.flatMap(resource => resource.machineId === input.machineId && resource.serviceTarget
                ? [[resource.serviceTarget.managedServiceId, resource] as const] : []));
            const snapshot = buildLocalServiceLauncherSnapshot({
                machineId: input.machineId,
                accountId: ownSession ? request?.requesterManagedServices?.accountId : input.accountId,
                sessionId,
                ...(workspaceScopePaths ? { workspaceScopePaths } : {}),
                updatedAt: now(),
                runTargets,
                inventoryEntries,
                previewResources,
                terminateDetectedEnabled: input.terminateDetectedEnabled?.() === true,
            });
            await input.projectManagedServices?.restoreProjectServices?.();
            const processRoots = request?.requesterManagedServices && !ownSessionId ? [] : input.projectManagedServices?.readProcessRoots() ?? [];
            const inventoryTargets = new Map(snapshot.targets.flatMap(target => target.sourceClass?.kind === 'inventory_entry'
                ? [[target.sourceClass.inventoryEntryId, target] as const] : []));
            const correlatedInventoryIds = new Set<string>();
            const handles = bindingsOnly ? await input.projectManagedServices!.listProjectServices({ requireComplete: true,
                ...(workspaceScopePaths?.length === 1 ? { workspaceRoot: workspaceScopePaths[0] } : {}) })
                : input.projectManagedServices?.listProjectServices() ?? [];
            const visibleHandles = request?.requesterManagedServices ? await selectVisibleMachineProjectServices(
                { serverId: request.requesterManagedServices.serverId, machineId: input.machineId }, handles,
                { requesterAccountId: request.requesterManagedServices.accountId },
            ) : handles.filter(handle => (!bindingsOnly || handle.isCurrent())
                && (handle.kind === 'workspace' ? handle.workspace.machineId : handle.machineId) === input.machineId);
            const managed = visibleHandles
                .filter(handle => !workspaceScopePaths || handle.kind === 'workspace'
                    && workspaceScopePaths.some(root => isWorkspacePathWithin(root, handle.cwd)))
                .map(handle => {
                    const nativeTarget = managedTarget(handle);
                    const preview = nativeTarget.endpointUrl ? managedPreviews.get(handle.instanceId) : undefined;
                    const target = preview ? { ...nativeTarget,
                        browserTarget: preview.browserTarget ?? buildLocalServicePreviewBrowserTarget(preview),
                        actions: [...nativeTarget.actions, 'open_preview' as const],
                    } : nativeTarget;
                    const root = processRoots.find(root => root.live === true && root.owner.kind === 'service'
                        && root.owner.serviceId === handle.instanceId);
                    if (!root) return target;
                    // Correlate each binding independently: several interfaces can belong to
                    // one occurrence. This does not select or change its advertised endpoint.
                    const owned = inventoryEntries.filter(entry => entry.machineId === input.machineId
                        && entry.state === 'listening' && inventoryTargets.has(entry.id)
                        && selectManagedOwnedTreeEndpoint({ entries: [entry], managedPid: root.pid, minimumConfidence: 'high' }));
                    for (const entry of owned) {
                        correlatedInventoryIds.add(entry.id);
                        if (entry.provenance) cachedInventoryOwners.set(entry.provenance, handle.serviceId);
                    }
                    // Retiring serving authority does not make its cached listeners
                    // independent targets, but it must still remove preview authority.
                    if (!handle.isCurrent() || target.unavailableReason) return target;
                    // Prefer a direct-root binding for listener presentation. Preview identity
                    // comes only from this occurrence, never from an address-matched listener.
                    const entry = owned.sort((a, b) => Number(b.provenance?.process?.pid === root.pid) - Number(a.provenance?.process?.pid === root.pid)
                        || a.id.localeCompare(b.id))[0];
                    const listener = entry ? inventoryTargets.get(entry.id) : undefined;
                    if (!entry || !listener) return target;
                    const { subtitle, kind, commandPreview } = listener;
                    // Missing presentation fields must remain absent when the client echoes the snapshot.
                    return { ...target,
                        sourceClass: { kind: 'managed_service' as const, managedServiceId: handle.instanceId, inventoryEntryId: entry.id },
                        ...(subtitle !== undefined ? { subtitle } : {}),
                        ...(kind !== undefined ? { kind } : {}),
                        ...(commandPreview !== undefined ? { commandPreview } : {}),
                    };
                });
            if (bindingsOnly) return { v: 1, machineId: input.machineId, updatedAt: snapshot.updatedAt, targets: sortTargets(managed) };
            // Hide dismisses a settled occurrence, never the Project's declaration: the declaration
            // stays in the feed as Ready to start, so a hidden service can still be started again.
            const shownManaged = managed.filter(target => !input.history?.isDismissed(target.id));
            const managedIds = new Set(shownManaged.map(target => target.id));
            // Discovery owns the current declaration link; retained native history
            // contributes lifecycle facts, never an independent Start decision.
            const declarations = new Map(runTargets.flatMap(target => 'declaration' in target
                ? [[target.id, target] as const] : []));
            const declaredIds = new Set([...snapshot.targets, ...managed]
                .filter(target => target.declaration).map(target => target.id));
            for (const entry of inventoryEntries) {
                const ownerId = entry.provenance ? cachedInventoryOwners.get(entry.provenance) : undefined;
                // Undeclared inventory remains independently discoverable after Stop.
                if (ownerId && declaredIds.has(ownerId)) correlatedInventoryIds.add(entry.id);
            }
            return {
                ...snapshot,
                ...(worktreePorts ? { worktreePorts } : {}),
                targets: [...sortTargets(projectStartingServiceTargets([
                    ...snapshot.targets.filter(target => !managedIds.has(target.id)
                        && !(target.sourceClass?.kind === 'inventory_entry' && correlatedInventoryIds.has(target.sourceClass.inventoryEntryId)))
                        .map(fenceExecutableAuthority)
                        // A requester opens what their own Session runs; stopping a found listener stays the Machine owner's.
                        .map(target => ownSessionId && target.sourceClass?.kind === 'inventory_entry'
                            ? { ...target, actions: target.actions.filter(action => action === 'open_preview' || action === 'register_preview') } : target),
                    ...shownManaged,
                ].map(target => {
                    const declaration = declarations.get(target.id);
                    if (target.state !== 'available' || target.serviceState !== 'stopped'
                        || hasUncertainLocalServiceNativeCustodyV1(target)) return target;
                    if (!declaration) return target.declaration
                        ? { ...target, unavailableReason: 'launcher_start_declaration_unavailable' } : target;
                    // Start means review this declaration. The existing Start owner
                    // still admits its current files, placement and execution policy.
                    return { ...target, workspace: declaration.workspace, declaration: declaration.declaration,
                        actions: [...target.actions, 'start' as const] };
                }), (input.startOperations?.() ?? []).filter(operation => ownSession === undefined || ownSessionId !== undefined && operation.scope.sessionId === ownSessionId),
                    input.machineId, workspaceScopePaths))
                    .filter(target => target.declaration !== undefined || !input.history?.isDismissed(target.id))
                    // Here a declared Service shows its name and state, not its command.
                    .map(target => ownSession?.account === null && target.declaration && target.source === 'managed_service'
                        ? { ...target, commandPreview: undefined } : target)],
            };
        },
    };
}
