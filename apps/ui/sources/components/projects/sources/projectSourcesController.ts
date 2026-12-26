import type { ProjectSourceRowChangeHintV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { z } from 'zod/mini';
import {
    ProjectSourcesListOutputV1Schema, ProjectSourcesReadOutputV1Schema, ProjectSourcesCreateActionInputV1Schema,
    ProjectSourcesCreateActionOutputV1Schema, ProjectSourcesCreateInputV1Schema, ProjectSourcesUpdateOutputV1Schema, ProjectSourcesDeleteOutputV1Schema,
    ProjectSourcesMoveToTeamOutputV1Schema,
    type ProjectSourceV1, type ProjectSourceListItemV1, type ProjectSourcesCreateInputV1, type ProjectSourcesUpdateInputV1,
    type ProjectSourcesListInputV1, type ProjectSourcesCreateActionInputV1, type ProjectSourceCheckoutLinkV1,
} from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { PROJECT_SOURCE_MOVE_TO_TEAM_ACTION_ID_V1, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import { PROJECT_SOURCE_UPDATE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/projectSourcesActionIdsV1';
import { createActionExecuteFailureError, isActionApprovalDeclinedErrorCode, parseActionExecuteFailure, type ActionExecuteFailure, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { UiActionExecutorContext } from '@/sync/ops/actions/defaultActionExecutor';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { randomUUID } from '@/platform/randomUUID';
import { formatProjectSourceAddress } from './projectSourceAddress';
import { resolveProjectSourceAddress, type ProjectSourceAddressMachines, type ProjectSourceAddressResolution, type ProjectSourceSaveDisabledReason } from './resolveProjectSourceAddress';
import type { PrincipalRefV1 } from '@happier-dev/protocol/teams/principal';

export type { ProjectSourceAddressMachines, ProjectSourceAddressResolution } from './resolveProjectSourceAddress';

export type ProjectSourceDraft = Omit<ProjectSourcesCreateInputV1, 'serverId' | 'requestKey'>;
export type ProjectSourceCreationDraft = Readonly<{
    name: string;
    address: string;
    defaultRef: string;
    subdir: string;
    audience: NonNullable<ProjectSourceDraft['audience']>;
    repository: ProjectSourceDraft['repository'] | null;
}>;
function applySourceMetadata(
    { defaultRef: _defaultRef, subdir: _subdir, ...source }: ProjectSourceListItemV1,
    metadata: Extract<ProjectSourceRowChangeHintV1['projectSourceChange'], { kind: 'metadata' }>['source'],
): ProjectSourceListItemV1 {
    return { ...source, ...metadata };
}

type CreationFields = Pick<ProjectSourceCreationDraft, 'name' | 'address' | 'defaultRef' | 'subdir' | 'audience'>;
export type ProjectSourcesState = Readonly<{
    rows: readonly ProjectSourceListItemV1[];
    /** A successful catalog read, including an empty one, retained until access is withdrawn. */
    hasLoaded: boolean;
    query: string;
    audience: ProjectSourcesListInputV1['audience'];
    catalogQuery: string;
    catalogAudience: ProjectSourcesListInputV1['audience'];
    coverage: Readonly<{ complete: boolean; nextCursor: string | null }>;
    status: 'initial' | 'loading' | 'ready' | 'offline' | 'refused';
    selectedId: string | null;
    current: ProjectSourceV1 | null;
    canManage: boolean;
    /** The selected Source's setup link as its Home renders it, from the last detail read. */
    setupLink: string | null;
    detailStatus: 'initial' | 'loading' | 'ready' | 'offline' | 'refused';
    draft: ProjectSourceDraft | null;
    creationDraft: ProjectSourceCreationDraft | null;
    conflict: ProjectSourceV1 | null;
    mutation: 'idle' | 'saving' | 'deleting';
    issue: string | null;
    moveFailure?: ActionExecuteFailure;
    uncertainCreate: boolean;
    addressResolution: ProjectSourceAddressResolution;
    addressSaveDisabledReason: ProjectSourceSaveDisabledReason | null;
}>;

/** Only the admitted management read exposes the complete recipient intent. */
export function getProjectSourceSharingAudience(state: Pick<ProjectSourcesState, 'current' | 'canManage' | 'detailStatus'>): readonly PrincipalRefV1[] | undefined {
    const source = state.current;
    return source && state.canManage && state.detailStatus === 'ready'
        ? [source.owner, ...source.audience.map(grant => grant.principal)] : undefined;
}
type Execute = (actionId: ActionId, input: unknown, context?: UiActionExecutorContext) => Promise<ActionExecuteResult>;
export type ProjectSourcesCatalog = Readonly<{
    getSnapshot(): ProjectSourcesState;
    subscribe(listener: () => void): () => void;
    load(query?: string, cursor?: string, audience?: ProjectSourcesListInputV1['audience'], readMode?: 'reuse-retained'): Promise<void>;
    acknowledgeCatalog(source: ProjectSourceV1, created?: boolean): void;
    removeCatalogSource(sourceId: string, issue: string): void;
}>;
export type ReadProjectSourcesCatalog = (query: string, audience: ProjectSourcesListInputV1['audience'], sharedWithTeamId?: string, limit?: number) => ProjectSourcesCatalog;

function catalogFields(state: ProjectSourcesState) {
    return { rows: state.rows, coverage: state.coverage, catalogQuery: state.catalogQuery,
        catalogAudience: state.catalogAudience, status: state.status, hasLoaded: state.hasLoaded };
}

function draftOf(source: ProjectSourceV1): ProjectSourceDraft {
    return { name: source.name, repository: source.repository, audience: source.audience,
        ...(source.defaultRef ? { defaultRef: source.defaultRef } : {}), ...(source.subdir ? { subdir: source.subdir } : {}) };
}

/** The editable create has one owner; the strict mutation is materialized only at submission. */
function materializeCreationDraft(draft: ProjectSourceCreationDraft | null): ProjectSourceDraft | null {
    if (!draft?.repository) return null;
    return { name: draft.name.trim() || draft.repository.repository.nameWithOwner.split('/').at(-1)!,
        repository: draft.repository, audience: draft.audience,
        ...(draft.defaultRef.trim() ? { defaultRef: draft.defaultRef.trim() } : {}),
        ...(draft.subdir.trim() ? { subdir: draft.subdir.trim() } : {}),
    };
}

function createIdentity(draft: ProjectSourceDraft) {
    const input = z.omit(ProjectSourcesCreateInputV1Schema, { serverId: true, requestKey: true }).parse({ ...draft, audience: draft.audience ?? [] });
    return JSON.stringify({ ...input, audience: [...(input.audience ?? [])].sort((left, right) =>
        JSON.stringify(left.principal).localeCompare(JSON.stringify(right.principal))) });
}

function editedFields(draft: ProjectSourceDraft, basis: ProjectSourceDraft): ProjectSourcesUpdateInputV1['patch'] {
    return {
        ...(draft.name !== basis.name ? { name: draft.name } : {}),
        ...(!sameStrictJsonValue(draft.repository, basis.repository, { omitUndefinedObjectMembers: true }) ? { repository: draft.repository ?? null } : {}),
        ...(draft.defaultRef !== basis.defaultRef ? { defaultRef: draft.defaultRef || null } : {}),
        ...(draft.subdir !== basis.subdir ? { subdir: draft.subdir || null } : {}),
        ...(!sameStrictJsonValue(draft.audience, basis.audience, { omitUndefinedObjectMembers: true }) ? { audience: draft.audience ?? [] } : {}),
    };
}

function carryDraft(draft: ProjectSourceDraft, basis: ProjectSourceDraft, source: ProjectSourceV1): ProjectSourceDraft {
    const edits = editedFields(draft, basis);
    return { ...draftOf(source),
        ...(edits.name !== undefined ? { name: edits.name } : {}),
        ...(edits.repository !== undefined ? { repository: edits.repository ?? undefined } : {}),
        ...(edits.audience !== undefined ? { audience: edits.audience } : {}),
        ...('defaultRef' in edits ? { defaultRef: edits.defaultRef ?? undefined } : {}),
        ...('subdir' in edits ? { subdir: edits.subdir ?? undefined } : {}),
    };
}

/** One demanded catalog/editor, captured under one authenticated Home/Account. */
export function createProjectSourcesController(scope: ServerAccountScope, execute: Execute,
    readAddressMachines: () => ProjectSourceAddressMachines = () => ({ machines: [], inventoryStatus: 'loading' }),
    readCatalog?: ReadProjectSourcesCatalog, sharedWithTeamId?: string, limit?: number,
    /** Whether this Account's own record of whom it shares with knows the Project. Without a reader nothing is offered. */
    readAudienceRecorded?: (sourceId: string) => Promise<boolean>) {
    let state: ProjectSourcesState = { rows: [], hasLoaded: false, query: '', audience: undefined, catalogQuery: '', catalogAudience: undefined, coverage: { complete: false, nextCursor: null }, status: 'initial',
        selectedId: null, current: null, canManage: false, setupLink: null, detailStatus: 'initial', draft: null, creationDraft: null, conflict: null,
        mutation: 'idle', issue: null, uncertainCreate: false, addressResolution: { kind: 'idle' }, addressSaveDisabledReason: null };
    let catalog = readCatalog?.('', undefined, sharedWithTeamId, limit);
    if (catalog) state = { ...state, ...catalogFields(catalog.getSnapshot()) };
    let stopCatalog: (() => void) | null = null;
    const listeners = new Set<() => void>();
    const drafts = new Map<string | null, ProjectSourceDraft>();
    const draftBases = new Map<string, ProjectSourceDraft>();
    const details = new Map<string, Readonly<{ source: ProjectSourceV1; canManage: boolean }>>();
    const conflicts = new Map<string, ProjectSourceV1>();
    const uncertainSources = new Set<string>();
    let uncertainDraft: ProjectSourceDraft | null = null;
    // One interactive create intent uses the incumbent server RetryKey. A lost
    // acknowledgement retains both key and payload; newer typing stays a draft.
    let createIntent: Readonly<{ input: ProjectSourcesCreateActionInputV1; draft: ProjectSourceDraft }> | null = null;
    let inspectedCreateAbsence = false;
    let createRetryConfirmed = false;
    let listRequest: AbortController | null = null;
    let listSettlement: Promise<void> | null = null;
    let detailRequest: AbortController | null = null;
    let addressRequest: AbortController | null = null;
    let creationCheckoutMachineId: string | null = null;
    let creationCheckout: ProjectSourcesCreateActionInputV1['checkout'];
    let createdCheckout: ProjectSourceCheckoutLinkV1 | undefined;
    let disposed = false;
    // A save or delete already admitted settles for whoever awaits it (the Save as a source sheet outlives the page that
    // opened it, R21-D5); the owner's disposal completes when that write returns to idle.
    let disposeAfterMutation = false;
    const finishDispose = () => {
        disposed = true; disposeAfterMutation = false; stopCatalog?.(); stopCatalog = null; listeners.clear();
    };
    const publish = (patch: Partial<ProjectSourcesState>) => {
        if (disposed) return;
        if ('issue' in patch && !('moveFailure' in patch) && state.moveFailure) patch = { ...patch, moveFailure: undefined };
        if (Object.entries(patch).every(([key, value]) => Object.is(state[key as keyof ProjectSourcesState], value))) return;
        state = { ...state, ...patch };
        listeners.forEach((listener) => listener());
        if (disposeAfterMutation && state.mutation === 'idle') finishDispose();
    };
    async function invoke(actionId: ActionId, input: unknown, signal?: AbortSignal, actionRequestId?: string) {
        const opened = actionId === PROJECT_SOURCE_UPDATE_ACTION_ID_V1 && state.detailStatus === 'ready' && state.canManage
            ? state.current : null;
        const outcome = await execute(actionId, input, { surface: 'ui', serverId: scope.serverId, expectedAccountId: scope.accountId,
            ...(opened ? { openedProjectSourceForUpdate: { ...scope, source: opened } } : {}),
            ...(signal ? { signal } : {}), ...(actionRequestId ? { actionRequestId } : {}) });
        if (!outcome.ok) throw createActionExecuteFailureError(outcome);
        if (outcome.result && typeof outcome.result === 'object' && 'kind' in outcome.result && outcome.result.kind === 'approval_request_created') {
            throw Object.assign(new Error('approval_pending'), { code: 'approval_pending' });
        }
        return outcome.result;
    }
    function errorCode(error: unknown) {
        return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'source_save_failed';
    }
    function unavailable(code: string, detailRead = true) {
        // A denied mutation does not withdraw an already authorized read.
        return code === 'source_unavailable' || code === 'action_home_signed_out'
            || detailRead && (code === 'source_access_denied' || code === 'action_forbidden');
    }
    function reconcileRows(incoming: readonly ProjectSourceListItemV1[], append = false) {
        const previous = new Map(state.rows.map((row) => [row.id, row]));
        const merged = append ? new Map(previous) : new Map<string, ProjectSourceListItemV1>();
        for (const row of incoming) {
            const retained = previous.get(row.id);
            merged.set(row.id, retained && (retained.revision > row.revision || retained.revision === row.revision
                && retained.sharedWithTeamScope === row.sharedWithTeamScope) ? retained : row);
        }
        const rows = [...merged.values()];
        return rows.length === state.rows.length && rows.every((row, index) => row === state.rows[index]) ? state.rows : rows;
    }
    function forgetUnavailable(sourceId: string, issue: string) {
        catalog?.removeCatalogSource(sourceId, issue);
        details.delete(sourceId);
        drafts.delete(sourceId);
        draftBases.delete(sourceId);
        conflicts.delete(sourceId);
        uncertainSources.delete(sourceId);
        if (state.selectedId === sourceId) resetAddress();
        publish({ rows: state.rows.filter((row) => row.id !== sourceId), ...(state.selectedId === sourceId ? {
            current: null, canManage: false, detailStatus: 'refused' as const, draft: null, conflict: null, issue,
        } : {}) });
    }
    function forgetCatalog() {
        resetAddress();
        details.clear(); drafts.clear(); draftBases.clear(); conflicts.clear(); uncertainSources.clear();
        createIntent = null; uncertainDraft = null; createRetryConfirmed = false; inspectedCreateAbsence = false;
        return { rows: [], hasLoaded: false, current: null, canManage: false, draft: null, creationDraft: null, conflict: null, uncertainCreate: false,
            detailStatus: 'refused' as const };
    }
    function resetAddress() {
        addressRequest?.abort(); addressRequest = null;
        publish({ addressResolution: { kind: 'idle' }, addressSaveDisabledReason: null });
    }
    function domainFailure(result: Readonly<{ error: string; current?: ProjectSourceV1 }>, sourceId?: string, detailRead = false) {
        if (sourceId && unavailable(result.error, detailRead)) {
            forgetUnavailable(sourceId, result.error);
        } else {
            if (sourceId && result.current) conflicts.set(sourceId, result.current);
            if (!sourceId || state.selectedId === sourceId) publish({ issue: result.error, conflict: result.current ?? null,
                ...(result.error === 'source_backend_unavailable' ? { detailStatus: 'offline' as const }
                    : detailRead ? { detailStatus: 'refused' as const } : {}) });
        }
    }
    function acknowledge(source: ProjectSourceV1, canManage: boolean, created = false, updateCatalog = true) {
        if (updateCatalog) catalog?.acknowledgeCatalog(source, created);
        if (created && listRequest) {
            // The pending catalog predates our acknowledged row. Retire that
            // projection and ask the incumbent list Action for the current catalog.
            listRequest.abort(); listRequest = null;
            void controller.load(state.query, undefined, state.audience);
        }
        const previous = details.get(source.id)?.source;
        if (previous?.revision === source.revision) source = previous;
        details.set(source.id, { source, canManage });
        conflicts.delete(source.id);
        uncertainSources.delete(source.id);
        const listed = state.rows.some((row) => row.id === source.id);
        if (listed || (created && sharedWithTeamId === undefined && state.catalogQuery === '' && state.catalogAudience === undefined)) {
            // Detail and mutation DTOs carry content metadata, not this list's
            // grant projection. Its next scoped page remains the scope authority.
            publish({ rows: listed ? reconcileRows(state.rows.map((row) => row.id === source.id
                ? { ...source, sharedWithTeamScope: row.sharedWithTeamScope } : row))
                : [...state.rows, source] });
        }
        if (state.selectedId === source.id) publish({ current: source, canManage, detailStatus: 'ready', conflict: null, issue: null });
    }
    function applyRead(source: ProjectSourceV1, canManage: boolean, cached: ProjectSourceV1 | undefined, updateCatalog = true) {
        const basis = draftBases.get(source.id);
        const untouched = state.draft !== null && basis !== undefined && !Object.keys(editedFields(state.draft, basis)).length;
        if (untouched) startDraft(source);
        if (state.draft && !untouched && cached && cached.revision !== source.revision) {
            conflicts.set(source.id, source);
            publish({ detailStatus: 'ready', canManage, conflict: source, issue: 'source_conflict' });
            uncertainSources.delete(source.id);
        } else acknowledge(source, canManage, false, updateCatalog);
    }
    function startDraft(source: ProjectSourceV1) {
        const draft = draftOf(source);
        draftBases.set(source.id, draft); drafts.set(source.id, draft);
        if (state.selectedId === source.id) publish({ draft });
    }
    const ownsSharedSource = (source: ProjectSourceV1) => source.audience.length > 0
        && source.owner.kind === 'account' && source.owner.accountId === scope.accountId;
    /** Until the owner has saved who has access once, new content waits for everybody else. */
    const audienceUnrecorded = async (source: ProjectSourceV1) =>
        readAudienceRecorded !== undefined && ownsSharedSource(source) && !await readAudienceRecorded(source.id);
    async function offerAudienceSave(source: ProjectSourceV1) {
        if (state.draft || !await audienceUnrecorded(source)) return;
        if (!disposed && state.selectedId === source.id && state.current && !state.draft && state.mutation === 'idle') startDraft(state.current);
    }
    function mutationFailure(error: unknown, sourceId: string | null, draft?: ProjectSourceDraft) {
        const code = errorCode(error);
        if (code === 'outcome_unknown') {
            if (sourceId) uncertainSources.add(sourceId);
            else { uncertainDraft = createIntent?.draft ?? draft ?? null; inspectedCreateAbsence = false; createRetryConfirmed = false; }
        } else if (!sourceId && code !== 'approval_pending') {
            if (!uncertainDraft) createIntent = null;
            createRetryConfirmed = false;
        }
        if (sourceId && unavailable(code, false)) forgetUnavailable(sourceId, code);
        publish({ mutation: 'idle', uncertainCreate: uncertainDraft !== null,
            ...(state.selectedId === sourceId ? { issue: code,
                ...(code === 'home_unreachable' || code === 'source_save_failed' ? { detailStatus: 'offline' as const } : {}) } : {}) });
    }
    const controller = {
        applySourceChanges(changes: readonly ProjectSourceRowChangeHintV1['projectSourceChange'][], detailOnly: boolean): boolean {
            // Search and audience filters are decided by the canonical list query.
            if (!detailOnly && (state.catalogQuery !== '' || state.catalogAudience !== undefined)) return false;
            for (const change of changes) {
                const { kind, source } = change;
                if (!source) return false; // The catalog changed, but this credential has no row to apply.
                if (!detailOnly) {
                    const row = state.rows.find(candidate => candidate.id === source.id);
                    if (kind === 'metadata') {
                        if (row && source.revision > row.revision + 1) return false;
                        if (row && source.revision === row.revision + 1) {
                            publish({ rows: state.rows.map(candidate => candidate === row ? applySourceMetadata(row, source) : candidate) });
                        }
                    } else {
                        const team = sharedWithTeamId === undefined ? undefined : change.teams.find(affected => affected.teamId === sharedWithTeamId);
                        if (!sharedWithTeamId || team) {
                            const inScope = !sharedWithTeamId || team?.sharedWithTeamScope !== undefined;
                            const withScope = { ...source, ...(team?.sharedWithTeamScope ? { sharedWithTeamScope: team.sharedWithTeamScope } : {}) };
                            if (row && row.revision <= source.revision) {
                                publish({ rows: reconcileRows(inScope ? state.rows.map(candidate => candidate === row ? withScope : candidate)
                                    : state.rows.filter(candidate => candidate !== row)) });
                            } else if (!row && inScope) {
                                if (!state.hasLoaded || state.status !== 'ready' || !state.coverage.complete) return false;
                                publish({ rows: [...state.rows, withScope] });
                            }
                        }
                    }
                }
                const current = state.current;
                if (state.selectedId !== source.id) continue;
                if (current?.id !== source.id) return false;
                if (source.revision < current.revision) continue;
                if (kind === 'metadata' && source.revision > current.revision + 1) return false;
                if (state.mutation !== 'idle' || (kind === 'metadata' && source.revision === current.revision)) continue;
                // Any detail read now in flight predates the principal's admitted change.
                detailRequest?.abort(); detailRequest = null;
                if (kind === 'metadata') applyRead(applySourceMetadata(current, source), state.canManage, current, false);
                else applyRead(source, change.canManage, current, false);
            }
            return true;
        },
        scope: Object.freeze({ ...scope }),
        sharedWithTeamId,
        getSnapshot: () => state,
        subscribe(listener: () => void) {
            listeners.add(listener); connectCatalog();
            return () => {
                listeners.delete(listener);
                if (listeners.size === 0) { stopCatalog?.(); stopCatalog = null; }
            };
        },
        dispose() {
            listRequest?.abort(); detailRequest?.abort(); addressRequest?.abort();
            if (state.mutation !== 'idle' && !disposed) disposeAfterMutation = true;
            else finishDispose();
        },
        resume() { disposed = false; disposeAfterMutation = false; connectCatalog(); },
        acknowledgeCatalog(source: ProjectSourceV1, created = false) { acknowledge(source, false, created); },
        removeCatalogSource(sourceId: string, issue: string) {
            const refresh = Boolean(listRequest);
            listRequest?.abort(); listRequest = null;
            forgetUnavailable(sourceId, issue);
            if (refresh) void controller.load(state.query, undefined, state.audience);
        },
        retireCatalog(issue = 'action_home_signed_out') { publish({ ...forgetCatalog(), status: 'refused', issue, coverage: { complete: false, nextCursor: null } }); },
        async resolveAddress(text: string, options = readAddressMachines()) {
            if (disposed) return;
            if (!state.selectedId) {
                if (!state.creationDraft) controller.beginCreate();
                controller.editCreation({ address: text });
                publish({ creationDraft: { ...state.creationDraft!, repository: null } });
            }
            addressRequest?.abort(); addressRequest = null;
            const address = text.trim();
            // Unchanged retained selectors never need a reachable detector.
            const retained = state.draft?.repository ?? state.current?.repository;
            if (state.current && retained && address === formatProjectSourceAddress(retained)) { resetAddress(); return; }
            if (!address) {
                publish({ addressResolution: { success: true, kind: 'invalid', address, machineId: '' }, addressSaveDisabledReason: 'projects.sources.addressInvalid' });
                return;
            }
            const request = new AbortController(); addressRequest = request;
            try {
                const machines = !state.selectedId && state.creationDraft && creationCheckoutMachineId
                    ? { ...options, preferredMachineId: creationCheckoutMachineId } : options;
                const outcome = await resolveProjectSourceAddress({ text: address, scope, execute, machines, signal: request.signal,
                    onResolving: resolution => publish({ addressResolution: resolution, addressSaveDisabledReason: 'projects.sources.loading' }) });
                if (!outcome || disposed || addressRequest !== request || request.signal.aborted) return;
                publish({ addressResolution: outcome.resolution, addressSaveDisabledReason: outcome.refusal });
                if (outcome.resolution.kind === 'resolved') {
                    if (!state.selectedId && state.creationDraft) publish({ creationDraft: { ...state.creationDraft, repository: outcome.resolution.selector } });
                    else controller.edit({ repository: outcome.resolution.selector });
                }
            } finally { if (addressRequest === request) addressRequest = null; }
        },
        async load(query = state.query, cursor?: string, audience?: ProjectSourcesListInputV1['audience'], readMode?: 'reuse-retained') {
            if (disposed) return;
            if (uncertainDraft) { createRetryConfirmed = false; inspectedCreateAbsence = false; publish({ uncertainCreate: true }); }
            if (readCatalog) {
                publish({ query, audience });
                const next = readCatalog(query, audience, sharedWithTeamId, limit);
                if (next !== catalog) { stopCatalog?.(); stopCatalog = null; catalog = next; }
                connectCatalog();
                await catalog.load(query, cursor, audience, uncertainDraft ? undefined : readMode);
                return;
            }
            if (uncertainDraft) createRetryConfirmed = false;
            const append = Boolean(cursor) && query === state.catalogQuery && sameStrictJsonValue(audience, state.catalogAudience, { omitUndefinedObjectMembers: true });
            if (listRequest && !listRequest.signal.aborted && !cursor && query === state.query && sameStrictJsonValue(audience, state.audience, { omitUndefinedObjectMembers: true })) {
                await listSettlement;
                return;
            }
            listRequest?.abort();
            const request = new AbortController();
            listRequest = request;
            const changedFilter = query !== state.catalogQuery || !sameStrictJsonValue(audience, state.catalogAudience, { omitUndefinedObjectMembers: true });
            publish({ status: 'loading', query, audience, ...(uncertainDraft ? { uncertainCreate: true } : {}),
                ...(!append && changedFilter ? { coverage: { complete: false, nextCursor: null } } : {}) });
            listSettlement = (async () => { try {
                const result = ProjectSourcesListOutputV1Schema.parse(await invoke('projects.sources.list', { serverId: scope.serverId, query, ...(cursor ? { cursor } : {}), ...(audience ? { audience } : {}), ...(sharedWithTeamId ? { sharedWithTeamId } : {}), ...(limit === undefined ? {} : { limit }) }, request.signal));
                if (disposed || listRequest !== request || request.signal.aborted) return;
                if (result.ok) {
                    const rows = reconcileRows(result.sources, append);
                    if (sharedWithTeamId === undefined && !cursor && query === '' && audience === undefined && result.coverage.complete) {
                        // This server result contains every Source admitted by the
                        // same current read predicate. Filtered/paged absence is not revocation.
                        const visible = new Set(rows.map(row => row.id));
                        for (const sourceId of details.keys()) if (!visible.has(sourceId)) forgetUnavailable(sourceId, 'source_unavailable');
                    }
                    if (sharedWithTeamId === undefined && uncertainDraft && query === '' && audience === undefined && result.coverage.complete) {
                        const expected = createIdentity(uncertainDraft);
                        inspectedCreateAbsence = !rows.some((row) => createIdentity(draftOf(row)) === expected);
                    }
                    publish({ rows, hasLoaded: true, coverage: result.coverage, catalogQuery: query, catalogAudience: audience,
                        status: 'ready', issue: uncertainDraft ? 'outcome_unknown' : null });
                } else {
                    const revoked = unavailable(result.error);
                    publish({ ...(revoked ? forgetCatalog() : {}),
                        status: result.error === 'source_backend_unavailable' ? 'offline' : 'refused',
                        issue: result.error, coverage: { complete: false, nextCursor: null } });
                }
            } catch (error) {
                if (!disposed && listRequest === request && !request.signal.aborted) {
                    const code = errorCode(error);
                    const revoked = unavailable(code);
                    publish({ ...(revoked ? { ...forgetCatalog(), coverage: { complete: false, nextCursor: null } } : {}),
                        status: revoked ? 'refused' : 'offline', issue: code });
                }
            } finally { if (listRequest === request) { listRequest = null; listSettlement = null; } } })();
            await listSettlement;
        },
        async select(sourceId: string) {
            if (disposed) return;
            resetAddress();
            detailRequest?.abort();
            const request = new AbortController();
            detailRequest = request;
            const cached = details.get(sourceId);
            publish({ selectedId: sourceId, current: cached?.source ?? null, canManage: cached?.canManage ?? false,
                setupLink: state.selectedId === sourceId ? state.setupLink : null, detailStatus: 'loading', draft: drafts.get(sourceId) ?? null, conflict: conflicts.get(sourceId) ?? null, issue: null });
            try {
                const result = ProjectSourcesReadOutputV1Schema.parse(await invoke('projects.sources.read', { serverId: scope.serverId, sourceId }, request.signal));
                if (disposed || detailRequest !== request || request.signal.aborted) return;
                if (result.ok) {
                    if (result.source.id !== sourceId) {
                        domainFailure({ error: 'source_invalid' }, sourceId, true);
                        return;
                    }
                    publish({ setupLink: result.setupLink ?? null });
                    applyRead(result.source, result.canManage, cached?.source);
                    void offerAudienceSave(result.source);
                } else domainFailure(result, sourceId, true);
            } catch (error) {
                if (!disposed && detailRequest === request && !request.signal.aborted) {
                    const code = errorCode(error);
                    if (unavailable(code)) forgetUnavailable(sourceId, code);
                    else publish({ detailStatus: 'offline', issue: code });
                }
            } finally { if (detailRequest === request) detailRequest = null; }
        },
        getCreatedCheckout() { return createdCheckout; },
        beginCreate(draft: Partial<ProjectSourceDraft> & Readonly<{ address?: string; checkoutMachineId?: string }> = {},
            checkout?: ProjectSourcesCreateActionInputV1['checkout']) {
            detailRequest?.abort(); detailRequest = null;
            // Saving a checkout as a Source reads its address where that checkout lives.
            creationCheckoutMachineId = draft.checkoutMachineId ?? null;
            creationCheckout = checkout;
            createdCheckout = undefined;
            resetAddress();
            const repository = draft.repository ?? null;
            publish({ selectedId: null, current: null, canManage: true, detailStatus: 'ready', draft: null,
                creationDraft: { name: draft.name ?? '', address: draft.address ?? (repository ? formatProjectSourceAddress(repository) : ''),
                    defaultRef: draft.defaultRef ?? '', subdir: draft.subdir ?? '', audience: draft.audience ?? [], repository }, conflict: null,
                addressSaveDisabledReason: repository ? null : 'projects.sources.saveNeedsAddress',
                issue: uncertainDraft ? 'outcome_unknown' : null });
        },
        editCreation(patch: Partial<CreationFields>) {
            if (!state.creationDraft || state.selectedId) return;
            const changedAddress = patch.address !== undefined && patch.address !== state.creationDraft.address;
            if (changedAddress) resetAddress();
            publish({ creationDraft: { ...state.creationDraft, ...patch, ...(changedAddress ? { repository: null } : {}) },
                ...(changedAddress ? { addressSaveDisabledReason: 'projects.sources.saveNeedsAddress' as const } : {}) });
        },
        edit(patch: Partial<ProjectSourceDraft>) {
            if (!state.selectedId && state.creationDraft) {
                publish({ creationDraft: { ...state.creationDraft,
                    ...(patch.name !== undefined ? { name: patch.name } : {}),
                    ...('defaultRef' in patch ? { defaultRef: patch.defaultRef ?? '' } : {}),
                    ...('subdir' in patch ? { subdir: patch.subdir ?? '' } : {}),
                    ...(patch.audience !== undefined ? { audience: patch.audience } : {}),
                    ...(patch.repository ? { repository: patch.repository, address: formatProjectSourceAddress(patch.repository) } : {}),
                } });
                return;
            }
            const draft = state.draft ?? (state.current ? draftOf(state.current) : null);
            if (draft) {
                if (!state.draft && state.current) draftBases.set(state.current.id, draftOf(state.current));
                const next = { ...draft, ...patch }; drafts.set(state.selectedId, next); publish({ draft: next });
            }
        },
        discard() {
            resetAddress();
            drafts.delete(state.selectedId);
            if (state.selectedId) { conflicts.delete(state.selectedId); draftBases.delete(state.selectedId); }
            else if (!uncertainDraft) createIntent = null;
            publish({ draft: null, conflict: null, ...(!state.selectedId ? { creationDraft: null } : {}) });
        },
        acceptCurrentRevision() {
            if (state.conflict) acknowledge(state.conflict, state.canManage);
        },
        confirmCreateRetryAfterInspection() {
            if (sharedWithTeamId !== undefined || !uncertainDraft || !inspectedCreateAbsence || state.status !== 'ready' || !state.coverage.complete || state.catalogQuery !== '' || state.catalogAudience !== undefined) return false;
            createRetryConfirmed = true;
            publish({ uncertainCreate: false, issue: null });
            return true;
        },
        async save() {
            const draft = state.selectedId ? state.draft : materializeCreationDraft(state.creationDraft);
            if (disposed || !draft || state.addressSaveDisabledReason || state.mutation !== 'idle' || state.conflict || (!state.selectedId && uncertainDraft && !createRetryConfirmed) || (state.selectedId && uncertainSources.has(state.selectedId))) return;
            const current = state.current;
            const target = state.selectedId;
            if (target && (!current || !state.canManage)) return;
            publish({ mutation: 'saving', issue: null });
            try {
                if (!current && !createIntent) createIntent = { draft, input: ProjectSourcesCreateActionInputV1Schema.parse({
                    serverId: scope.serverId, ...draft, requestKey: randomUUID(), ...(creationCheckout ? { checkout: creationCheckout } : {}),
                }) };
                const submittedDraft = current ? draft : createIntent!.draft;
                const basis = current ? draftBases.get(current.id) ?? draftOf(current) : submittedDraft;
                // Only a first Save repeats who has access. Later the list goes along only when the owner changes it.
                const fields = editedFields(submittedDraft, basis);
                const repeatsAudience = current !== null && fields.audience === undefined && await audienceUnrecorded(current);
                let created: ReturnType<typeof ProjectSourcesCreateActionOutputV1Schema.parse> | null = null;
                const result = current
                    ? ProjectSourcesUpdateOutputV1Schema.parse(await invoke('projects.sources.update', { serverId: scope.serverId, sourceId: current.id, expectedRevision: current.revision,
                        patch: { ...(repeatsAudience ? { audience: current.audience } : {}), ...fields } }))
                    : created = ProjectSourcesCreateActionOutputV1Schema.parse(await invoke('projects.sources.create', createIntent!.input, undefined, createIntent!.input.requestKey));
                if (disposed) return;
                if (result.ok) {
                    const latest = target ? drafts.get(target) : materializeCreationDraft(state.creationDraft);
                    // Newer typing can still be invalid; it must not invalidate
                    // the admitted create acknowledgement or its saved identity.
                    const changed = latest && (target ? latest !== submittedDraft : Object.keys(editedFields(latest, submittedDraft)).length > 0);
                    const retained = latest && changed ? carryDraft(latest, submittedDraft, result.source) : null;
                    drafts.delete(target);
                    if (target) draftBases.delete(target);
                    if (retained) { drafts.set(result.source.id, retained); draftBases.set(result.source.id, draftOf(result.source)); }
                    if (state.selectedId === target) publish({ selectedId: result.source.id, draft: retained });
                    if (!current) {
                        createdCheckout = created?.ok ? created.checkout : undefined;
                        createIntent = null; uncertainDraft = null; inspectedCreateAbsence = false; createRetryConfirmed = false;
                        publish({ uncertainCreate: false, creationDraft: null });
                    }
                    acknowledge(result.source, result.canManage, !current);
                    publish({ mutation: 'idle' });
                    return result.source;
                } else {
                    if (!current) { if (!uncertainDraft) createIntent = null; createRetryConfirmed = false; publish({ uncertainCreate: uncertainDraft !== null }); }
                    domainFailure(result, current?.id);
                }
                publish({ mutation: 'idle' });
            } catch (error) { if (!disposed) mutationFailure(error, current?.id ?? null, draft); }
        },
        async remove() {
            const current = state.current;
            if (disposed || !current || !state.canManage || state.mutation !== 'idle' || state.conflict || uncertainSources.has(current.id)) return;
            publish({ mutation: 'deleting', issue: null });
            try {
                const result = ProjectSourcesDeleteOutputV1Schema.parse(await invoke('projects.sources.delete', { serverId: scope.serverId, sourceId: current.id, expectedRevision: current.revision }));
                if (disposed) return;
                if (result.ok) {
                    forgetUnavailable(current.id, 'source_deleted');
                    if (state.selectedId === current.id) publish({ selectedId: null, detailStatus: 'initial', issue: null });
                } else domainFailure(result, current.id);
                publish({ mutation: 'idle' });
            } catch (error) { if (!disposed) mutationFailure(error, current.id); }
        },
        async updateSource(patch: ProjectSourcesUpdateInputV1['patch'], target?: Pick<ProjectSourceV1, 'id' | 'revision'>) {
            // Catalog gestures carry their own captured target. Editor selection
            // is presentation state, never authority to retarget an attachment.
            const current = target ?? state.current;
            if (disposed || !current || state.mutation !== 'idle' || uncertainSources.has(current.id)
                || conflicts.has(current.id) || (!target && (!state.canManage || state.conflict))) return null;
            publish({ mutation: 'saving', issue: null });
            try {
                const result = ProjectSourcesUpdateOutputV1Schema.parse(await invoke('projects.sources.update', { serverId: scope.serverId, sourceId: current.id, expectedRevision: current.revision, patch }));
                if (disposed) return null;
                if (result.ok) acknowledge(result.source, result.canManage);
                else domainFailure(result, current.id);
                publish({ mutation: 'idle' });
                return result;
            } catch (error) { if (!disposed) mutationFailure(error, current.id); return null; }
        },
        async moveToTeam(teamId: string) {
            const current = state.current;
            if (disposed || !current || !state.canManage || state.mutation !== 'idle' || state.conflict || uncertainSources.has(current.id)) return null;
            publish({ mutation: 'saving', issue: null });
            try {
                const result = ProjectSourcesMoveToTeamOutputV1Schema.parse(await invoke(PROJECT_SOURCE_MOVE_TO_TEAM_ACTION_ID_V1, {
                    serverId: scope.serverId, sourceId: current.id, expectedRevision: current.revision, teamId, requestKey: randomUUID(),
                }));
                if (disposed) return null;
                if ('kind' in result) {
                    if (result.source) acknowledge(result.source, state.canManage);
                    if (result.kind === 'outcome_unknown') {
                        uncertainSources.add(current.id);
                        publish({ issue: 'outcome_unknown' });
                    } else if (result.kind !== 'completed') {
                        publish({ issue: result.kind === 'partial' ? 'move_partial' : 'move_failed', moveFailure: result.failure });
                    }
                } else domainFailure(result, current.id);
                publish({ mutation: 'idle' });
                return result;
            } catch (error) {
                if (!disposed) {
                    const code = errorCode(error);
                    if (code === 'outcome_unknown' || code === 'home_unreachable' || unavailable(code, false)) mutationFailure(error, current.id);
                    else publish({ mutation: 'idle', ...(state.selectedId !== current.id || isActionApprovalDeclinedErrorCode(code) ? {} : {
                        issue: 'move_failed', moveFailure: parseActionExecuteFailure(error) ?? undefined,
                    }) });
                }
                return null;
            }
        },
        async refresh(options: Readonly<{ detailOnly?: boolean }> = {}): Promise<void> {
            if (disposed) return;
            const selected = state.selectedId;
            if (options.detailOnly) {
                if (selected) await controller.select(selected);
                return;
            }
            await Promise.all([controller.load(state.query, undefined, state.audience),
                ...(selected ? [controller.select(selected)] : [])]);
        },
    };
    function connectCatalog() {
        if (!catalog || stopCatalog || disposed) return;
        const read = () => {
            if (!catalog) return;
            const next = catalog.getSnapshot();
            if (next.issue === 'action_home_signed_out') {
                publish({ ...forgetCatalog(), ...catalogFields(next), issue: next.issue });
                return;
            }
            if (sharedWithTeamId === undefined && uncertainDraft && next.status === 'ready' && next.catalogQuery === '' && next.catalogAudience === undefined && next.coverage.complete) {
                const expected = createIdentity(uncertainDraft);
                inspectedCreateAbsence = !next.rows.some(row => createIdentity(draftOf(row)) === expected);
            }
            // Complete unfiltered absence is authoritative; paging/filtering is not revocation.
            if (next.status === 'refused' || (sharedWithTeamId === undefined && next.status === 'ready' && next.coverage.complete && next.catalogQuery === '' && !next.catalogAudience)) {
                const visible = new Set(next.rows.map(row => row.id));
                for (const id of details.keys()) if (!visible.has(id)) {
                    // Do not publish a removal back to the catalog while observing it.
                    details.delete(id); drafts.delete(id); draftBases.delete(id); conflicts.delete(id); uncertainSources.delete(id);
                    if (state.selectedId === id) publish({ current: null, canManage: false, draft: null, conflict: null,
                        detailStatus: 'refused', issue: next.issue ?? 'source_unavailable' });
                }
            }
            publish({ ...catalogFields(next), ...(!state.selectedId && !state.creationDraft ? { issue: uncertainDraft ? 'outcome_unknown' : next.issue } : {}) });
        };
        stopCatalog = catalog.subscribe(read);
        read();
    }
    return controller;
}
export type ProjectSourcesController = ReturnType<typeof createProjectSourcesController>;
