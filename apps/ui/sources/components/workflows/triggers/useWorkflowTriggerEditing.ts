import type { ActionApprovalRequestCreatedResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { WorkflowTriggerEventDeclarationV1 } from '@happier-dev/protocol/workflows/workflowTriggerEventReferenceV1';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import type { WorkflowIntendedTriggerV1 } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import * as React from 'react';
import { useActiveServerAccountScope } from '@/sync/domains/state/storage';
import { captureActiveServerAccountScopeCurrentness } from '@/sync/domains/scope/activeServerAccountScope';
import { serverAccountScopeKeySuffix } from '@/sync/domains/scope/serverAccountScope';
import { randomUUID } from '@/platform/randomUUID';
import { t } from '@/text';
import { formatExactTurnAutomationError } from '@/components/automations/automationErrorFormatting';
import { formatWorkflowProblemMessage } from '@/components/workflows/presentation/workflowProblemPresentation';
import { publishWorkflowPostWriteFailure } from '@/components/workflows/presentation/workflowPostWriteNotice';
import { WorkflowActionError } from '@/sync/domains/workflows/workflowActionError';
import { AutomationTriggerIdSchema, type AutomationTriggerId } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import type { AutomationTriggerDefinition } from '@happier-dev/protocol/automations/automationTriggerDefinition';
import type { WorkflowTriggerProjectV1} from '@happier-dev/protocol/workflows/workflowWorkspaceV1';
import type { WorkflowTriggerSetV1 } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';

import {
    addWorkflowTrigger,
    removeWorkflowTrigger,
    updateWorkflowTrigger,
} from '@/sync/domains/workflows/workflowTriggerActions';

import { isExactTurnWorkflowTrigger } from './exactTurnWorkflowTrigger';
import { readCurrentExactTurnWorkflowTrigger } from './readCurrentExactTurnWorkflowTrigger';
import { formatTriggerSetSentence, formatTriggerSummary } from './formatTriggerSummary';
import { readScheduleWhen } from './sessionTriggerForm';
import { isSpentOnceSchedule, requiresFutureRetainedOnceTime, resolveOnceSchedule } from './triggerSchedule';
import { EMPTY_WORKFLOW_TRIGGER_INCOMPLETE, type WorkflowTriggerIncomplete } from './workflowTriggerStarts';
import {
    EMPTY_WORKFLOW_TRIGGER_DRAFT,
    WorkflowTriggerSnapshotRestoreError,
    captureWorkflowTriggerSnapshot,
    isWorkflowTriggerDraftDirty,
    projectWorkflowTriggerRows,
    projectWorkflowTriggerEvents,
    moveWorkflowTriggersWithWhere,
    restoreWorkflowTriggerSnapshot,
    saveWorkflowTriggerDraft,
    type WorkflowTriggerKnownDefinitions,
    type WorkflowTriggerDraft,
    type WorkflowTriggerSnapshot,
    type WorkflowTriggerSnapshotIdentity,
    type WorkflowTriggerWriter,
} from './workflowTriggerDraft';
import { useWorkflowTriggerSets } from './useWorkflowTriggerSets';
import type { WorkflowActionCallerContext, WorkflowActionOperation } from '@/sync/domains/workflows/callWorkflowAction';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { accountWorkflowTriggerSets, matchesWorkflowTriggerQuery, workflowTriggerQueryKey } from '@/sync/domains/workflows/workflowTriggerQuery';

/** A trigger Save that did not land: the words the save status shows, cause included. */
export type WorkflowTriggerSaveFailure = Readonly<{
    kind: 'failed';
    message: string;
    code?: string;
    approval?: ActionApprovalRequestCreatedResult;
    recovery?: Readonly<{ label: string; readDraftWithCurrentTurn: () => WorkflowTriggerDraft | null }>;
}>;

export type WorkflowTriggerScheduleModeChoices = Readonly<Record<string, true>>;
export type WorkflowTriggerScheduleModes = Readonly<{
    state: WorkflowTriggerScheduleModeChoices;
    onChange: (update: (current: WorkflowTriggerScheduleModeChoices) => WorkflowTriggerScheduleModeChoices) => void;
}>;
const EMPTY_SCHEDULE_MODE_CHOICES: WorkflowTriggerScheduleModeChoices = Object.freeze({});

export type WorkflowTriggerEditing = Readonly<{
    /** UI-only explicit Cron choices, shared by every mounted trigger presentation. */
    scheduleModes: WorkflowTriggerScheduleModes;
    set: WorkflowTriggerSetV1 | null;
    /** The set revision this editor's own last trigger write produced; `undefined` before it wrote one. */
    acceptedRevision: number | null | undefined;
    /** The authored set lifetime, also carried when a sentence opens the full editor. */
    lifetimeSession: Readonly<{ sessionId: string }> | undefined;
    draft: WorkflowTriggerDraft;
    readDraft: () => WorkflowTriggerDraft;
    triggerEvents: readonly WorkflowTriggerEventDeclarationV1[] | undefined;
    /** An Event or Action trigger on screen is not set up yet, so the values it will give are not declared. */
    valuesNeedSetup: boolean;
    intendedTriggers: readonly WorkflowIntendedTriggerV1[] | undefined;
    setDraft: (next: WorkflowTriggerDraft) => void;
    /** Fills in what an unsaved Workflow opens with: Save writes it, but it isn't an edit yet. */
    startWith: (draft: WorkflowTriggerDraft) => void;
    captureSnapshot: (draftOverride?: WorkflowTriggerDraft, loadedDefinition?: Readonly<{
        triggerId: AutomationTriggerId;
        revision: number;
        trigger: AutomationTriggerDefinition;
    }>) => WorkflowTriggerSnapshot;
    restoreSnapshot: (snapshot: WorkflowTriggerSnapshot, intent?: 'restore' | 'edit') => WorkflowTriggerSnapshot | null;
    /** The workflow's Where changed: triggers that ran there move with it. Returns the snapshot now in the draft. */
    followWhere: (snapshot: WorkflowTriggerSnapshot, before: WorkflowTriggerProjectV1 | null, next: WorkflowTriggerProjectV1 | null) => WorkflowTriggerSnapshot;
    /** Something here still has to be written by Save, the triggers an unsaved Workflow opened with included. */
    dirty: boolean;
    /** What the page opened with, before any edit: nothing for a saved Workflow. */
    starting: Readonly<{ draft: WorkflowTriggerDraft; incomplete: WorkflowTriggerIncomplete }>;
    /** Whether the person's triggers differ from `starting`; reads the latest draft, also between renders. */
    isEdited: (incomplete?: WorkflowTriggerIncomplete) => boolean;
    /** Triggers on screen but not complete yet: the When card and the Sentence view show the same ones. */
    incomplete: WorkflowTriggerIncomplete;
    /** All authored When rows are configured; Save must not discard unfinished intent. */
    complete: boolean;
    /** Save checks the current clock so a time can pass while the draft is open. */
    hasExpiredOnceTime: () => boolean;
    updateIncomplete: (update: (current: WorkflowTriggerIncomplete) => WorkflowTriggerIncomplete) => void;
    status: 'loading' | 'ready' | 'failed';
    retry: () => void;
    /** The one summary the header chip and the section both show (04 §9.1). */
    summary: string;
    /**
     * Whether the trigger a new row added (by its on-screen identity) is still one of this workflow's triggers:
     * drafted, held incomplete, or saved and not removed. Undo takes it away; Redo and Save keep it.
     */
    hasTriggerRow: (clientId: string) => boolean;
    /**
     * Writes the pending trigger delta after the definition was saved (03 §5.3 "Save ordering").
     * `failed` keeps exactly the edits that were not applied.
     */
    /** A failed Save says why (F11): its message names the cause through the workflow problem owner. */
    save: (workflow: string, isCurrent: () => boolean, caller?: WorkflowActionCallerContext, operation?: WorkflowActionOperation, draft?: WorkflowTriggerDraft) => Promise<'saved' | 'stale' | WorkflowTriggerSaveFailure>;
}>;

/**
 * The editor's trigger draft (FIN 04 §5.4): this Account's set on the saved workflow, read through
 * `workflow.trigger.list`, and the edits held until Save. Nothing is written while editing.
 */
export function useWorkflowTriggerEditing(params: Readonly<{
    /** The saved workflow, or `null` for a draft never saved (its first Save creates it, then its triggers). */
    definitionId: string | null;
    /** Stable editor source identity, including distinct unsaved workflow seeds. */
    sourceKey: string;
    /** The editor's Where, which seeds the set's one machine when its first trigger is added. */
    projectTarget: WorkflowTriggerProjectV1 | null;
    lifetimeSession?: Parameters<typeof saveWorkflowTriggerDraft>[0]['lifetimeSession'];
    scheduleEnvironment?: Parameters<typeof saveWorkflowTriggerDraft>[0]['scheduleEnvironment'];
    shareDeployTrigger?: boolean;
    /** A new habit authored from a Session may deliberately target all Sessions. */
    sessionIntake?: Readonly<{ subject: Readonly<{ sessionId: string }> }>;
    accountLifetime?: ServerAccountScopeLifetime | null;
    initialIncomplete?: WorkflowTriggerIncomplete;
    /** `initialIncomplete` was typed on the page before this one, so it already counts as an edit. */
    initialIncompleteEdited?: boolean;
}>): WorkflowTriggerEditing {
    const activeScope = useActiveServerAccountScope();
    const scope = params.accountLifetime === undefined ? activeScope : params.accountLifetime?.scope ?? null;
    const scopeKey = scope ? serverAccountScopeKeySuffix(scope) : null;
    const identity = React.useMemo(() => ({}), [params.sourceKey, scopeKey]);
    const identityRef = React.useRef(identity);
    identityRef.current = identity;
    // The first trigger write can finish before the newly created definition id reaches these props.
    const acknowledgedSetRef = React.useRef<Readonly<{ identity: object; set: WorkflowTriggerSetV1 | null }> | null>(null);
    const accepted = acknowledgedSetRef.current?.identity === identity ? acknowledgedSetRef.current : null;
    const acceptedSet = accepted?.set ?? null;
    const lifetimeSessionId = acceptedSet ? acceptedSet.scopeSessionId ?? undefined : params.lifetimeSession?.sessionId;
    const request = React.useMemo(() => params.definitionId === null ? null : lifetimeSessionId === undefined
        ? { workflow: params.definitionId } : { lifetimeSession: { sessionId: lifetimeSessionId } },
    [params.definitionId, lifetimeSessionId]);
    const { sets, status, retry, acknowledge } = useWorkflowTriggerSets(request, params.accountLifetime);
    // A Session-lifetime page can contain other workflows and Account destinations,
    // so select this workflow within the admitted lifetime when one was supplied.
    const workflowQueryKey = params.definitionId === null ? null : workflowTriggerQueryKey({ workflow: params.definitionId });
    const listedSet = workflowQueryKey === null ? null : lifetimeSessionId === undefined
        ? accountWorkflowTriggerSets(sets)[0] ?? null
        : sets.find(candidate => candidate.scopeSessionId === lifetimeSessionId
            && matchesWorkflowTriggerQuery(workflowQueryKey, candidate) === true) ?? null;
    const set = params.definitionId === null && accepted ? accepted.set : listedSet;
    const pendingSave = React.useRef<Readonly<{ identity: object; draft: WorkflowTriggerDraft }> | null>(null);
    const [state, setState] = React.useState(() => ({ identity, draft: EMPTY_WORKFLOW_TRIGGER_DRAFT, start: EMPTY_WORKFLOW_TRIGGER_DRAFT, scheduleModes: EMPTY_SCHEDULE_MODE_CHOICES }));
    const draft = state.identity === identity ? state.draft : EMPTY_WORKFLOW_TRIGGER_DRAFT;
    const scheduleModeChoices = state.identity === identity ? state.scheduleModes : EMPTY_SCHEDULE_MODE_CHOICES;
    const updateScheduleModes = React.useCallback<WorkflowTriggerScheduleModes['onChange']>((update) => {
        if (identityRef.current !== identity) return;
        setState(current => ({ identity, draft: current.identity === identity ? current.draft : EMPTY_WORKFLOW_TRIGGER_DRAFT,
            start: current.identity === identity ? current.start : EMPTY_WORKFLOW_TRIGGER_DRAFT,
            scheduleModes: update(current.identity === identity ? current.scheduleModes : EMPTY_SCHEDULE_MODE_CHOICES) }));
    }, [identity]);
    const scheduleModes = React.useMemo(() => ({ state: scheduleModeChoices, onChange: updateScheduleModes }),
        [scheduleModeChoices, updateScheduleModes]);
    // Existing sets keep their admitted lifetime. A new all-Session habit belongs to the Account,
    // while a Session/project/Machine watch retains the originating Session's lifetime.
    const lifetimeSession = set ? set.scopeSessionId ? { sessionId: set.scopeSessionId } : undefined
        : params.sessionIntake && projectWorkflowTriggerRows(null, draft).some(row => row.trigger.kind === 'sessionLifecycle'
            && !('triggerDefinitionEnvelope' in row.trigger) && row.trigger.subject === undefined)
            ? undefined : params.lifetimeSession ?? (params.sessionIntake ? { sessionId: params.sessionIntake.subject.sessionId } : undefined);
    const initialIncomplete = params.initialIncomplete ?? EMPTY_WORKFLOW_TRIGGER_INCOMPLETE;
    const [incompleteState, setIncompleteState] = React.useState(() => ({ identity, value: initialIncomplete, start: initialIncomplete }));
    const incomplete = incompleteState.identity === identity ? incompleteState.value : initialIncomplete;
    const updateIncomplete = React.useCallback((update: (current: WorkflowTriggerIncomplete) => WorkflowTriggerIncomplete) => {
        if (identityRef.current !== identity) return;
        setIncompleteState((current) => ({ identity, value: update(current.identity === identity ? current.value : initialIncomplete),
            start: current.identity === identity ? current.start : initialIncomplete }));
    }, [identity, initialIncomplete]);
    // Once the Workflow is saved, every trigger not written yet is unsaved work, wherever it came from.
    const unsaved = params.definitionId === null && accepted === null;
    const startDraft = unsaved && state.identity === identity ? state.start : EMPTY_WORKFLOW_TRIGGER_DRAFT;
    const startIncomplete = !unsaved || params.initialIncompleteEdited ? EMPTY_WORKFLOW_TRIGGER_INCOMPLETE
        : incompleteState.identity === identity ? incompleteState.start : initialIncomplete;
    const starting = React.useMemo(() => ({ draft: startDraft, incomplete: startIncomplete }), [startDraft, startIncomplete]);
    const eventProjection = React.useMemo(() => params.definitionId !== null && status !== 'ready'
        ? undefined : projectWorkflowTriggerEvents(set, draft), [params.definitionId, status, set, draft]);
    const mounted = React.useRef(true);
    React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const stateRef = React.useRef({ identity, set, draft, projectTarget: params.projectTarget, lifetimeSession });
    stateRef.current = { identity, set, draft, projectTarget: params.projectTarget, lifetimeSession };
    const replaceDraft = React.useCallback((next: WorkflowTriggerDraft, start?: WorkflowTriggerDraft) => {
        if (identityRef.current !== identity) return;
        stateRef.current = { ...stateRef.current, draft: next };
        setState(current => ({ identity, draft: next,
            start: start ?? (current.identity === identity ? current.start : EMPTY_WORKFLOW_TRIGGER_DRAFT),
            scheduleModes: current.identity === identity ? current.scheduleModes : EMPTY_SCHEDULE_MODE_CHOICES }));
    }, [identity]);
    const setDraft = React.useCallback((next: WorkflowTriggerDraft) => replaceDraft(next), [replaceDraft]);
    const startWith = React.useCallback((next: WorkflowTriggerDraft) => replaceDraft(next, next), [replaceDraft]);
    const rowIdentities = React.useMemo(() => {
        const knownDefinitions: WorkflowTriggerKnownDefinitions = new Map();
        return {
            clients: new Map<string, WorkflowTriggerSnapshotIdentity>(),
            saved: new Map<AutomationTriggerId, WorkflowTriggerSnapshotIdentity>(),
            /** What each addition is saved as, kept until the Home's answer arrives. */
            adding: new Map<string, AutomationTriggerId>(),
            knownDefinitions,
        };
    }, [identity]);
    const identify = React.useCallback((clientId: string, triggerId?: AutomationTriggerId) => {
        const existing = (triggerId ? rowIdentities.saved.get(triggerId) : undefined) ?? rowIdentities.clients.get(clientId);
        if (existing) return existing;
        const row = { clientId, ...(triggerId ? { triggerId } : {}) };
        rowIdentities.clients.set(clientId, row);
        if (triggerId) rowIdentities.saved.set(triggerId, row);
        return row;
    }, [rowIdentities]);
    const captureSnapshot = React.useCallback<WorkflowTriggerEditing['captureSnapshot']>((draftOverride, loadedDefinition) => {
        const latest = stateRef.current;
        if (loadedDefinition && identityRef.current === identity && latest.set?.triggers.some((row) =>
            row.id === loadedDefinition.triggerId && row.revision === loadedDefinition.revision)) {
            rowIdentities.knownDefinitions = new Map(rowIdentities.knownDefinitions).set(loadedDefinition.triggerId, loadedDefinition);
        }
        return captureWorkflowTriggerSnapshot(latest.set, draftOverride ?? latest.draft, identify, rowIdentities.knownDefinitions);
    }, [identity, identify, rowIdentities]);
    const readDraft = React.useCallback(() => stateRef.current.draft, []);
    const hasExpiredOnceTime = React.useCallback(() => {
        const { set, draft } = stateRef.current;
        if (set?.enabled === false) return false;
        const now = Date.now();
        return projectWorkflowTriggerRows(set, draft).some(row => {
            const { enabled, trigger } = row;
            // One saved this way elsewhere doesn't hold back other edits; its At field still asks for a new time.
            if (row.kind === 'saved' && !row.changed) return false;
            if (trigger.kind !== 'schedule' || trigger.schedule.kind !== 'once'
                || !requiresFutureRetainedOnceTime(enabled, 'nextRunAt' in trigger ? trigger.nextRunAt : null, isSpentOnceSchedule(trigger))) return false;
            const { once } = readScheduleWhen(trigger.schedule);
            return once !== undefined && resolveOnceSchedule(once, now, true) === null;
        });
    }, []);
    const isEdited = React.useCallback((current: WorkflowTriggerIncomplete = incomplete) =>
        !sameStrictJsonValue(stateRef.current.draft, starting.draft, { omitUndefinedObjectMembers: true })
        || !sameStrictJsonValue(current, starting.incomplete, { omitUndefinedObjectMembers: true }), [incomplete, starting]);
    const restoreSnapshot = React.useCallback((snapshot: WorkflowTriggerSnapshot, intent: 'restore' | 'edit' = 'restore') => {
        if (identityRef.current !== identity) return null;
        const pending = pendingSave.current;
        if (pending?.identity === identity && snapshot.rows.some((row) => row.trigger === null
            && row.identity.triggerId !== undefined && pending.draft.removes.includes(row.identity.triggerId))) {
            throw new WorkflowTriggerSnapshotRestoreError();
        }
        const latest = stateRef.current;
        const restored = restoreWorkflowTriggerSnapshot(latest.set, snapshot, rowIdentities.knownDefinitions);
        setDraft(restored);
        if (intent === 'restore') updateScheduleModes(() => EMPTY_SCHEDULE_MODE_CHOICES);
        // A decoded Action snapshot must retain the same row identities as native
        // history, so Save acknowledgements bind its later Undo/Redo to saved rows.
        return captureWorkflowTriggerSnapshot(latest.set, restored, identify, rowIdentities.knownDefinitions);
    }, [identity, identify, rowIdentities, setDraft, updateScheduleModes]);
    const followWhere = React.useCallback<WorkflowTriggerEditing['followWhere']>((snapshot, before, next) => {
        const moved = moveWorkflowTriggersWithWhere(stateRef.current.set, snapshot, before, next);
        return moved === snapshot ? snapshot : restoreSnapshot(moved, 'edit') ?? snapshot;
    }, [restoreSnapshot]);
    /** A save whose answer was lost may have gone through; its trigger is then the addition itself, not a second row. */
    const adoptSavedAdditions = React.useCallback((current: WorkflowTriggerSetV1 | null) => {
        if (!current || identityRef.current !== identity || pendingSave.current?.identity === identity) return;
        const arrived = new Map(stateRef.current.draft.adds.flatMap(({ clientId }) => {
            const triggerId = rowIdentities.adding.get(clientId);
            return triggerId && current.triggers.some(row => row.id === triggerId) ? [[triggerId, clientId] as const] : [];
        }));
        if (arrived.size === 0) return;
        const snapshot = captureWorkflowTriggerSnapshot({ ...current, triggers: current.triggers.filter(row => !arrived.has(row.id)) },
            stateRef.current.draft, identify, rowIdentities.knownDefinitions);
        for (const [triggerId, clientId] of arrived) {
            const row = identify(clientId);
            row.triggerId = triggerId;
            rowIdentities.saved.set(triggerId, row);
            rowIdentities.adding.delete(clientId);
        }
        setDraft(restoreWorkflowTriggerSnapshot(current, snapshot, rowIdentities.knownDefinitions));
    }, [identity, identify, rowIdentities, setDraft]);
    React.useEffect(() => adoptSavedAdditions(set), [adoptSavedAdditions, set]);
    const identitiesRef = React.useRef({ rowIdentities, identify });
    identitiesRef.current = { rowIdentities, identify };

    const save = React.useCallback<WorkflowTriggerEditing['save']>(async (workflow, isCurrent, caller, operation, draft) => {
        const state = stateRef.current;
        const captured = draft === undefined ? state : { ...state, draft };
        const capturedIdentities = identitiesRef.current;
        const fallbackLifetime = params.accountLifetime === undefined ? captureActiveServerAccountScopeCurrentness() : null;
        const lifetime = params.accountLifetime ?? fallbackLifetime;
        const current = () => mounted.current && identityRef.current === captured.identity && lifetime?.isCurrent() === true && isCurrent();
        if (!current()) return 'stale';
        if (!isWorkflowTriggerDraftDirty(captured.draft)) return 'saved';
        let previousSet = captured.set;
        const pending = { identity: captured.identity, draft: captured.draft };
        pendingSave.current = pending;
        // Bind this invocation's admitted caller to the existing trigger writer.
        // Parent approval/confirmation is absent; each child Action owns its policy.
        const options = { ...(caller === undefined ? {} : { context: caller, signal: caller.signal }), ...operation,
            ...(params.accountLifetime === undefined ? {} : { accountLifetime: params.accountLifetime }) };
        const writer: WorkflowTriggerWriter = {
            add: (request, clientId) => {
                const { adding } = capturedIdentities.rowIdentities;
                const newTriggerId = adding.get(clientId) ?? AutomationTriggerIdSchema.parse(randomUUID());
                adding.set(clientId, newTriggerId);
                return addWorkflowTrigger(request, { ...options, newTriggerId });
            },
            update: (request) => updateWorkflowTrigger(request, options),
            remove: (request) => removeWorkflowTrigger(request, options),
        };
        const outcome = await saveWorkflowTriggerDraft({
            workflow,
            project: captured.projectTarget,
            scheduleEnvironment: params.scheduleEnvironment,
            shareDeployTrigger: params.shareDeployTrigger,
            ...(captured.lifetimeSession === undefined ? {} : { lifetimeSession: captured.lifetimeSession }),
            set: captured.set,
            draft: captured.draft,
            writer,
            isCurrent: current,
            onAcknowledged: (edit, triggerId, acknowledgedSet, postWriteFailure) => {
                if (!current()) return;
                if (acknowledgedSet !== null) acknowledge(acknowledgedSet);
                const beforeSet = previousSet;
                previousSet = acknowledgedSet;
                // This is the existing Action receipt, not a separate source of trigger facts.
                acknowledgedSetRef.current = { identity: captured.identity, set: acknowledgedSet };
                if (edit.kind === 'add' && triggerId) {
                    const row = capturedIdentities.identify(edit.clientId);
                    row.triggerId = triggerId;
                    capturedIdentities.rowIdentities.saved.set(triggerId, row);
                    capturedIdentities.rowIdentities.adding.delete(edit.clientId);
                }
                const beforeDefinitions = capturedIdentities.rowIdentities.knownDefinitions;
                let acknowledgedDefinitions = beforeDefinitions;
                const savedId = edit.kind === 'add' ? triggerId : edit.kind === 'update' || edit.kind === 'remove' ? edit.triggerId : undefined;
                const previousDefinition = savedId ? beforeDefinitions.get(savedId) : undefined;
                const previousRow = beforeSet?.triggers.find((row) => row.id === savedId);
                const retainedDefinition = previousDefinition?.revision === previousRow?.revision ? previousDefinition?.trigger : undefined;
                const acceptedTrigger = edit.kind === 'add' || edit.kind === 'update'
                    ? edit.trigger ?? retainedDefinition : undefined;
                const savedRow = acknowledgedSet?.triggers.find((row) => row.id === savedId);
                if (savedId && savedRow && acceptedTrigger?.kind === 'pluginEvent') {
                    acknowledgedDefinitions = new Map(beforeDefinitions).set(savedId, { revision: savedRow.revision, trigger: acceptedTrigger });
                } else if (savedId && !savedRow && beforeDefinitions.has(savedId)) {
                    const remaining = new Map(beforeDefinitions);
                    remaining.delete(savedId);
                    acknowledgedDefinitions = remaining;
                }
                // Public Event rows omit their private definition. The admitted input is
                // the comparison baseline; retain the prior one for pending history rebases.
                capturedIdentities.rowIdentities.knownDefinitions = acknowledgedDefinitions;
                setState((latest) => {
                    if (latest.identity !== captured.identity) return latest;
                    const snapshot = captureWorkflowTriggerSnapshot(beforeSet, latest.draft, capturedIdentities.identify, beforeDefinitions);
                    const inputs = edit.kind === 'setContext' && edit.context.inputs !== undefined
                        && sameStrictJsonValue(snapshot.inputs, captured.draft.context?.inputs)
                        ? edit.context.inputs : snapshot.inputs;
                    return { ...latest, draft: restoreWorkflowTriggerSnapshot(acknowledgedSet,
                        { ...snapshot, inputs }, acknowledgedDefinitions) };
                });
                publishWorkflowPostWriteFailure(
                    `workflow-trigger-follow-up:${acknowledgedSet?.automationId ?? workflow}:${acknowledgedSet?.revision ?? ''}`,
                    postWriteFailure,
                );
            },
        }).finally(() => { if (pendingSave.current === pending) pendingSave.current = null; });
        if (!current()) return 'stale';
        if (outcome.kind === 'failed') adoptSavedAdditions(stateRef.current.set);
        if (outcome.kind === 'failed' && outcome.error instanceof WorkflowActionError && outcome.error.approval) {
            return { kind: 'failed', approval: outcome.error.approval, message: t('workflows.run.approvalWantedBody') };
        }
        if (outcome.kind === 'failed') {
            const { remaining } = outcome;
            const failedId = remaining.removes[0] ?? Object.keys(remaining.updates)[0];
            const failedTrigger = failedId === undefined ? remaining.adds[0]?.trigger
                : remaining.updates[failedId]?.trigger ?? captured.set?.triggers.find(row => row.id === failedId);
            const exactTurnError = formatExactTurnAutomationError(outcome.error);
            const failedAdd = failedId === undefined ? remaining.adds[0] : undefined;
            const scopedLifetime = params.accountLifetime ?? (fallbackLifetime && 'scope' in fallbackLifetime ? fallbackLifetime : null);
            const recovery = exactTurnError?.kind === 'stale' && failedAdd && isExactTurnWorkflowTrigger(failedAdd.trigger)
                && scopedLifetime
                ? {
                    label: exactTurnError.action,
                    readDraftWithCurrentTurn: () => {
                        if (!mounted.current || identityRef.current !== captured.identity) return null;
                        const draft = stateRef.current.draft;
                        const row = draft.adds.find(add => add.clientId === failedAdd.clientId);
                        if (!row || !isExactTurnWorkflowTrigger(row.trigger)
                            || !sameStrictJsonValue(row.trigger, failedAdd.trigger, { omitUndefinedObjectMembers: true })) return null;
                        const trigger = readCurrentExactTurnWorkflowTrigger(row.trigger, scopedLifetime);
                        return trigger ? { ...draft, adds: draft.adds.map(add => add === row ? { ...row, trigger } : add) } : null;
                    },
                } : undefined;
            const cause = exactTurnError?.message ?? formatWorkflowProblemMessage(outcome.error);
            const changedSet = outcome.set !== null && (captured.set === null || outcome.set.revision !== captured.set.revision);
            return { kind: 'failed',
                ...(recovery === undefined ? {} : { recovery }),
                ...(outcome.error instanceof WorkflowActionError && outcome.error.code !== null ? { code: outcome.error.code } : {}),
                message: changedSet && failedTrigger !== undefined
                    ? t('workflows.triggers.editor.someTriggersSaved', { trigger: formatTriggerSummary(failedTrigger), cause })
                    : t('workflows.triggers.editor.partialSaveBecause', { cause }) };
        }
        return outcome.kind;
    }, [params.accountLifetime, params.scheduleEnvironment, params.shareDeployTrigger, acknowledge, adoptSavedAdditions]);

    const summary = React.useMemo(
        () => {
            const rows = projectWorkflowTriggerRows(set, draft);
            return rows.length > 0 || status === 'ready' ? formatTriggerSetSentence(rows.map(row => ({ ...row.trigger, enabled: row.enabled })))
                : status === 'failed' ? t('workflows.triggers.section.loadFailed') : t('common.loading');
        },
        [draft, set, status],
    );
    const hasTriggerRow = React.useCallback((clientId: string) => {
        if (draft.adds.some((add) => add.clientId === clientId) || incomplete.pending.some((row) => row.clientId === clientId)) return true;
        const triggerId = rowIdentities.clients.get(clientId)?.triggerId;
        return triggerId !== undefined && !draft.removes.includes(triggerId) && (set?.triggers.some((row) => row.id === triggerId) ?? false);
    }, [draft, incomplete, set, rowIdentities]);
    const valuesNeedSetup = [...incomplete.pending.map((row) => row.when), ...Object.values(incomplete.edits)]
        .some((when) => when.kind === 'pluginEvent' || when.kind === 'action');
    const complete = incomplete.pending.length === 0 && Object.keys(incomplete.edits).length === 0;
    return { set, acceptedRevision: accepted ? accepted.set?.revision ?? null : undefined, lifetimeSession, draft, scheduleModes, readDraft, triggerEvents: eventProjection?.triggerEvents, valuesNeedSetup, intendedTriggers: eventProjection?.intendedTriggers, setDraft, startWith, starting, isEdited, captureSnapshot, restoreSnapshot, followWhere, status, retry,
        dirty: !complete || isWorkflowTriggerDraftDirty(draft), incomplete, complete,
        updateIncomplete, summary, hasTriggerRow, hasExpiredOnceTime, save };
}
