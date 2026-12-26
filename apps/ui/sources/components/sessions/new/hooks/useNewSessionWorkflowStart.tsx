import * as React from 'react';
import { readWorkflowReviewCompositionInputs, takeWorkflowReviewDirectory } from '@/components/workflows/run/WorkflowReviewCompositionControl';
import { useCurrentUiContextLocalCommands } from '@/components/appShell/currentUiContext/CurrentUiContextCommands';
import { View } from 'react-native';
import type { JsonValue} from '@happier-dev/protocol/json/strictJsonValue';
import type { RoleOverrideV1 } from '@happier-dev/protocol/prompts/roles/rolesV1';
import type { ManagedAcquireRunStartV1 } from '@happier-dev/protocol/machines/managed/agentStartV1';
import type { WorkflowProjectTargetV1 } from '@happier-dev/protocol/workflows/workflowWorkspaceV1';
import type { SessionManagedCreationV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { createWorkflowRunActionChip } from '@/components/sessions/agentInput/sessionActions/createWorkflowRunActionChip';
import { WorkflowStartPicker, type WorkflowStartSelection } from '@/components/workflows/run/WorkflowStartPicker';
import { WorkflowRunComposer, type WorkflowRunComposerProps } from '@/components/workflows/run/WorkflowRunComposer';
import { findWorkflowMainInput } from '@/components/workflows/presentation/workflowBuiltinInputPresentation';
import { readWorkflowRunStartForNewComputer, useWorkflowRunNowController } from '@/components/workflows/run/useWorkflowRunNowController';
import type { AgentInputExtraActionChip } from '@/components/sessions/agentInput/agentInputContracts';
import { Icon } from '@/components/ui/icons/Icon';
import { randomUUID } from '@/platform/randomUUID';
import { t } from '@/text';
import { useActiveServerAccountScope, useWorkspaceRefsSelector } from '@/sync/domains/state/storage';
import { resolveWorkflowProjectWorkspaceRefId, type WorkflowAuthoringTarget } from '@/sync/domains/workflows/workflowProjectTarget';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { createWorkflowRunRoute } from '@/sync/domains/workflows/workflowRunRoute';
import { useMachinePresenceSummary } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import { useFeatureDecision } from '@/hooks/server/useFeatureDecision';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import type { NewSessionSimplePanelProps } from '../components/NewSessionSimplePanel';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { managedMachineCreationIntent, type ManagedMachineAcquisitionDraft, type ManagedMachineSelectionDraft } from '@/sync/domains/state/newSessionManagedMachineDraft';
import { useActionApprovalContinuation } from '@/components/approvals/useActionApprovalContinuation';
import { useMountedRef } from '@/hooks/ui/useMountedRef';
import { useStartsWithoutAccountKey } from '@/components/settings/machines/managed/cloudMachineDefaultAccess';
import { managedCreationThrownFailure, type ManagedMachineCreationProgress } from '@/components/settings/machines/managed/managedMachineCreation';
import { runNewManagedWorkflowCreation, type AcceptedManagedWorkflowCreation } from '../modules/newManagedWorkflowCreation';
import { confirmManagedMachineDeleteReview, presentDeletedManagedMachine } from '@/components/settings/machines/managed/managedMachineDeleteReview';
import type { NewSessionManagedMachineDraftModel } from './newSessionScreenModelTypes';
import { presentNewSessionManagedRun } from './screenModel/newSessionManagedRun';
import { ManagedMachineCreationScopeContext } from '../components/machineSelection/ManagedMachineSelectionOffers';
import { NewSessionManagedRunSlot } from '../components/NewSessionManagedRunSlot';
import { serverAccountScopeKeySuffix } from '@/sync/domains/scope/serverAccountScope';
import { HappierPressable } from '@happier-dev/plugin-ui/presentation';
import { useComposerTextSource, useComposerTextValue, type ComposerTextSource } from '@/components/sessions/agentInput/composerTextStore';

type ManagedWorkflowAttempt = {
    workflow: WorkflowStartSelection;
    draft: ManagedMachineSelectionDraft;
    acquisition: ManagedMachineAcquisitionDraft;
    accepted?: AcceptedManagedWorkflowCreation;
    /** What the Home was asked to start on that computer, also with this page closed. */
    run?: ManagedAcquireRunStartV1;
};

/**
 * Renders the workflow composer with the live prompt. Only this leaf follows the text, so a keystroke
 * re-renders the selected workflow's composer and not the New composer card around it.
 */
function WorkflowPromptLeaf(props: Readonly<{ source: ComposerTextSource; render: (prompt: string) => React.ReactElement }>) {
    return props.render(useComposerTextValue(props.source));
}

/** New's workflow selection lives at its composer leaf, alongside the existing prompt store. */
export function useNewSessionWorkflowStart(params: Readonly<{
    panelProps: NewSessionSimplePanelProps; prompt: string | ComposerTextSource; surfaceGroup?: WorkflowRunComposerProps['surfaceGroup'];
    /** The card's own composer facts (its status line, side inset and width) that the workflow composer keeps. */
    host?: Pick<WorkflowRunComposerProps, 'connectionStatus' | 'contentPaddingHorizontal' | 'maxWidthCap'>;
}>) {
    const { panelProps: props } = params;
    const promptSource = useComposerTextSource(params.prompt);
    const router = useRouter();
    const runNow = useWorkflowRunNowController();
    const { clearRefusal } = runNow;
    const scope = useActiveServerAccountScope();
    const targetIsCurrent = scope !== null && (!props.targetServerId
        || areServerProfileIdentifiersEquivalent(scope.serverId, props.targetServerId));
    const workspaceRefId = useWorkspaceRefsSelector(refs => targetIsCurrent && props.selectedMachineId && props.selectedPath
        ? resolveWorkflowProjectWorkspaceRefId({ machineId: props.selectedMachineId, directory: props.selectedPath,
            serverId: scope?.serverId, workspaceRefs: refs }) : undefined);
    const repositoryProject = React.useMemo(() => targetIsCurrent && !props.managedMachineDraft?.selection && props.selectedMachineId && props.selectedPath
        ? { machineId: props.selectedMachineId, directory: props.selectedPath, ...(workspaceRefId ? { workspaceRefId } : {}) }
        : null, [props.managedMachineDraft?.selection, props.selectedMachineId, props.selectedPath, targetIsCurrent, workspaceRefId]);
    const mounted = useMountedRef();
    const latestProps = React.useRef(props);
    latestProps.current = props;
    const managedAttempt = React.useRef<ManagedWorkflowAttempt | null>(null);
    const managedAbort = React.useRef<AbortController | null>(null);
    /** The person's Cancel of the creation in flight. */
    const managedCancel = React.useRef<AbortController | null>(null);
    const [managedBusy, setManagedBusy] = React.useState(false);
    const [managedState, setManagedState] = React.useState<Readonly<{ attempt: ManagedWorkflowAttempt; progress: ManagedMachineCreationProgress }> | null>(null);
    const managedApproval = useActionApprovalContinuation({ scopeKey: `new-workflow:${scope ? serverAccountScopeKeySuffix(scope) : 'unbound'}`,
        serverId: scope?.serverId ?? '', onExecuted: () => {} });
    React.useEffect(() => () => managedAbort.current?.abort(), []);
    const retireManagedAttempt = React.useCallback(() => {
        managedAbort.current?.abort();
        managedAbort.current = null;
        managedCancel.current = null;
        managedAttempt.current = null;
        setManagedState(null);
        setManagedBusy(false);
    }, []);
    const workflowDecision = useFeatureDecision('workflows', props.targetServerId
        ? { scopeKind: 'spawn', serverId: props.targetServerId } : { scopeKind: 'runtime' });
    const [selected, setSelection] = React.useState<Readonly<{
        value: WorkflowStartSelection;
        lifetime: ReturnType<typeof captureActiveServerAccountScopeLifetime>;
    }> | null>(null);
    const selection = selected !== null && (selected.lifetime !== null ? selected.lifetime.isCurrent()
        : selected.value.source.kind === 'catalog' && scope === null) ? selected.value : null;
    const selectionRef = React.useRef(selection);
    selectionRef.current = selection;
    // The computer of somebody else's Preset would be made, and only then refuse the Workflow.
    const madeWithoutKey = useStartsWithoutAccountKey(targetIsCurrent && scope && selection && !selection.repositoryProject ? scope.serverId : null,
        selection && !selection.repositoryProject ? props.managedMachineDraft?.selection?.presetOrigin : undefined);
    const [values, setValues] = React.useState<WorkflowRunComposerProps['values']>({});
    const [rawTextValues, setRawTextValues] = React.useState<Readonly<Record<string, string>>>({});
    const pendingRunId = React.useRef<string | null>(null);
    const submittedProject = React.useRef<WorkflowProjectTargetV1 | null>(null);
    // While this selection's start is unsettled, the review is the request it already sent: its inputs,
    // Roles, Team and Where. A deliberate new selection resets the id, so it never shows another's request.
    // (A first press still in flight keeps the page's controls in place: only an unknown outcome swaps them.)
    const retained = runNow.retainedRequest?.unresolved === true && runNow.retainedRequest.input.runId === pendingRunId.current
        ? runNow.retainedRequest : null;
    const fixedProject = retained ? retained.project : selection?.repositoryProject;
    const refusedProject = runNow.refusal?.startRecovery === 'choose_own_machine' ? submittedProject.current : null;
    const refusalAnswered = selection !== null && targetIsCurrent && retained === null
        && refusedProject !== null && Boolean(props.selectedMachineId) && props.selectedMachineId !== refusedProject.machineId;
    const chooseRecoveryMachine = props.onChooseWorkflowMachine;
    const recoveryProject = selection !== null && targetIsCurrent && retained === null && chooseRecoveryMachine && !refusalAnswered
        ? refusedProject : null;
    const placedMachine = useMachinePresenceSummary(scope?.serverId, (recoveryProject ?? fixedProject)?.machineId);
    const select = React.useCallback(async (next: WorkflowStartSelection) => {
        retireManagedAttempt();
        const lifetime = captureActiveServerAccountScopeLifetime();
        const seed = takeWorkflowReviewDirectory(next.definition, {});
        if (!next.repositoryProject && seed.directory !== undefined && !props.managedMachineDraft?.selection && props.onChangeDirectory
            && await props.onChangeDirectory(seed.directory) === false) return;
        if (lifetime !== null && !lifetime.isCurrent()) return;
        setSelection({ value: next, lifetime });
        setValues({}); setRawTextValues({}); pendingRunId.current = null; submittedProject.current = null; clearRefusal();
    }, [clearRefusal, props.managedMachineDraft?.selection, props.onChangeDirectory, retireManagedAttempt]);
    const remove = React.useCallback(() => {
        retireManagedAttempt();
        setSelection(null); setValues({}); setRawTextValues({}); pendingRunId.current = null; submittedProject.current = null; clearRefusal();
    }, [clearRefusal, retireManagedAttempt]);
    React.useEffect(() => {
        if (!refusalAnswered) return;
        // A repository Workflow belongs to the reviewed checkout. A new Machine needs a new selection.
        if (selection?.repositoryProject) {
            remove();
            return;
        }
        retireManagedAttempt();
        pendingRunId.current = null;
        submittedProject.current = null;
        clearRefusal();
    }, [clearRefusal, refusalAnswered, remove, retireManagedAttempt, selection]);
    // The recovery offers this person's own computers only, so the choice always names one.
    const replaceMachine = React.useCallback((target: WorkflowAuthoringTarget) => {
        if (target.machineId === undefined || !recoveryProject || !selected?.lifetime?.isCurrent() || selectionRef.current !== selection) return;
        chooseRecoveryMachine?.(target.machineId);
    }, [chooseRecoveryMachine, recoveryProject, selected?.lifetime, selection]);
    useCurrentUiContextLocalCommands(selection ? [{ key: 'remove', title: t('workflows.start.remove'),
        description: 'new-session.workflow.remove', invoke: remove }] : [], { contextKey: 'new-session.workflow' });
    const chip = React.useMemo<AgentInputExtraActionChip>(() => {
        const base = createWorkflowRunActionChip({
            label: selection?.name ?? t('newSession.composerRunWorkflow'),
            pending: selection !== null,
            currentUiContextCommandScope: 'new-session.workflow',
            title: t('newSession.composerRunWorkflow'), testID: 'new-session-workflow-chip',
            renderContent: ({ requestClose, maxHeight }) => <WorkflowStartPicker onSelect={select} onRequestClose={requestClose} maxHeight={maxHeight}
                repositoryProject={repositoryProject}
                currentUiContextCommandScope="new-session.workflow" />,
        });
        return { ...base,
            render: (context) => <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                {base.render(context)}
                {selection ? <HappierPressable testID="new-session-workflow-remove" accessibilityRole="button"
                    accessibilityLabel={t('workflows.start.remove')} onPress={remove}>
                    <Icon name="x" size={14} color={context.iconColor} />
                </HappierPressable> : null}
            </View> };
    }, [remove, repositoryProject, select, selection]);
    const mainCandidate = selection ? findWorkflowMainInput(selection.definition.inputs) : undefined;
    const directoryInput = selection && !selection.repositoryProject && props.onChangeDirectory && !props.managedMachineDraft?.selection
        ? readWorkflowReviewCompositionInputs(selection.definition)?.cwd : undefined;
    // A repository folder is not the New draft's prompt. Keep that prompt through the existing retained-text path.
    const main = mainCandidate?.name === directoryInput ? undefined : mainCandidate;
    const changeRawTextValues = React.useCallback((next: Readonly<Record<string, string>>) => {
        if (main && next[main.name] !== undefined) props.setSessionPrompt(next[main.name]);
        setRawTextValues(next);
    }, [main, props.setSessionPrompt]);
    const submittedValues = React.useRef<Readonly<{ inputs: Readonly<Record<string, JsonValue>> | undefined; roleOverrides?: readonly RoleOverrideV1[]; directory?: string }> | null>(null);
    const submit = React.useCallback(async (inputs: Readonly<Record<string, JsonValue>> | undefined, roleOverrides?: readonly RoleOverrideV1[],
        recovery?: Readonly<{ retryInstallation?: boolean; setupRecovery?: 'retry' | 'skip' | 'delete' }>, directory?: string) => {
        if (!selection || workflowDecision?.state !== 'enabled' || !targetIsCurrent || managedAbort.current) return;
        const managed = props.managedMachineDraft;
        const draft = selection.repositoryProject ? undefined : managed?.selection;
        // Try again re-sends the retained request; today's machine and folder belong to the next start.
        const project = selection.repositoryProject ?? (props.selectedMachineId && props.selectedPath
            ? { machineId: props.selectedMachineId, directory: directory ?? props.selectedPath } : null);
        if (retained === null && project === null && !draft) return;
        const lifetime = captureActiveServerAccountScopeLifetime();
        if (!lifetime) return;
        let runId = pendingRunId.current ?? randomUUID();
        pendingRunId.current = runId;
        submittedValues.current = { inputs, roleOverrides, directory };
        if (retained === null && !selection.repositoryProject && directory !== undefined && directory !== props.selectedPath) void props.onChangeDirectory?.(directory);
        const content = { source: selection.source, metadata: { title: selection.name, description: selection.description },
            ...(inputs === undefined ? {} : { inputs: { ...inputs } }),
            ...(roleOverrides === undefined ? {} : { roleOverrides: [...roleOverrides] }) };
        const startRun = (target: typeof project, managedCreation?: SessionManagedCreationV1) => {
            submittedProject.current = retained ? retained.project ?? null : target;
            return runNow.runNow({
                runId,
                ...(retained !== null ? { ...retained.input, ...(retained.project === undefined ? {} : { project: retained.project }) } : {
                    ...content,
                    ...(managedCreation === undefined ? {} : { managedCreation }),
                    ...(target === null ? {} : { project: target }),
                }),
                isInvocationCurrent: () => lifetime.isCurrent() && selectionRef.current === selection,
                // New keeps its start form in place and says why beside Start (lab T4-ST).
                refusal: 'inline',
            });
        };
        let admitted: Awaited<ReturnType<typeof runNow.runNow>>;
        if (draft && managed) {
            if (!managed.onAcquisitionChange) return;
            let attempt = managedAttempt.current;
            if (!attempt || attempt.workflow !== selection
                || !sameStrictJsonValue(managedMachineCreationIntent(attempt.draft), managedMachineCreationIntent(draft))) {
                attempt = { workflow: selection, draft, acquisition: managed.acquisition ?? { requestId: runId, selection: draft.selection } };
                managedAttempt.current = attempt;
            }
            const activeAttempt = attempt;
            const directory = props.selectedPath || '~';
            if (draft.presetOrigin?.homeCreates) {
                const handed = (id: string) => ({ workflowRun: readWorkflowRunStartForNewComputer({ runId: id, ...content }), directory, ownComputer: true as const });
                // The computer may have started what was asked before, so changed work is another Run.
                if (activeAttempt.run && !sameStrictJsonValue(activeAttempt.run, handed(runId))) runId = pendingRunId.current = randomUUID();
                activeAttempt.run = handed(runId);
            }
            const cancellation = new AbortController();
            managedAbort.current = cancellation;
            const cancelled = new AbortController();
            if (recovery?.setupRecovery === 'delete') cancelled.abort();
            managedCancel.current = cancelled;
            const retirement = lifetime.onRetire(() => cancellation.abort());
            const isCurrent = () => mounted.current && lifetime.isCurrent() && !cancellation.signal.aborted
                && selectionRef.current === selection && managedAttempt.current === activeAttempt
                && sameStrictJsonValue(managedMachineCreationIntent(latestProps.current.managedMachineDraft?.selection), managedMachineCreationIntent(draft));
            const progress = (value: ManagedMachineCreationProgress) => {
                if (isCurrent()) setManagedState({ attempt: activeAttempt, progress: value });
            };
            setManagedBusy(true);
            try {
                // Persist paid-resource correlation before its explicit acquire can be admitted.
                managed.onAcquisitionChange(activeAttempt.acquisition);
                const result = await runNewManagedWorkflowCreation({ draft, acquisition: activeAttempt.acquisition,
                    accepted: activeAttempt.accepted, agentStart: activeAttempt.run, scope: lifetime.scope, signal: cancellation.signal, isCurrent, cancelRequested: cancelled.signal,
                    readScopeDraft: () => latestProps.current.managedMachineDraft?.selection ?? null,
                    onAcquisitionChange: value => {
                        activeAttempt.acquisition = value;
                        if (isCurrent()) managed.onAcquisitionChange?.(value);
                    }, onProgress: progress, onApprovalPending: managedApproval.requestApproval,
                    ...recovery,
                    reviewDelete: (census, machine) => confirmManagedMachineDeleteReview(draft, lifetime.scope, census, machine),
                    startRun: (machineId, managedCreation) => startRun({ machineId, directory }, managedCreation),
                    onAccepted: value => { activeAttempt.accepted = value; },
                });
                if (isCurrent() && result.kind === 'delete_requested') {
                    presentDeletedManagedMachine(draft, result.managedId);
                    retireManagedAttempt();
                    managed.retire?.();
                    return;
                }
                if (!isCurrent() || result.kind !== 'accepted') return;
                if (result.binding.kind === 'incomplete') {
                    progress({ kind: 'failed', managedId: result.accepted.machine.id, code: result.binding.code });
                    return;
                }
                admitted = result.accepted.run;
            } catch (error) {
                progress(managedCreationThrownFailure(error));
                return;
            } finally {
                retirement.dispose();
                if (managedAbort.current === cancellation) {
                    managedAbort.current = null;
                    managedCancel.current = null;
                    if (mounted.current) setManagedBusy(false);
                }
            }
        } else {
            admitted = await startRun(project);
        }
        if (!admitted || !lifetime.isCurrent() || selectionRef.current !== selection) return;
        pendingRunId.current = null;
        submittedProject.current = null;
        router.push(createWorkflowRunRoute(admitted.run.id, lifetime.scope.serverId) as never);
    }, [props.managedMachineDraft, props.onChangeDirectory, props.selectedMachineId, props.selectedPath, retained, router, runNow, selection,
        targetIsCurrent, workflowDecision?.state, managedApproval.requestApproval, mounted, retireManagedAttempt]);
    const managedProgress = React.useMemo(() => managedState?.attempt === managedAttempt.current
        && sameStrictJsonValue(managedMachineCreationIntent(managedState?.attempt.draft), managedMachineCreationIntent(props.managedMachineDraft?.selection))
        ? managedState?.progress : undefined, [managedState, props.managedMachineDraft?.selection]);
    const managedMachineDraft: NewSessionManagedMachineDraftModel | undefined = selection && props.managedMachineDraft ? {
        ...props.managedMachineDraft, creationScope: 'task', progress: managedProgress ?? { kind: 'idle' },
        retryInstallation: () => { const values = submittedValues.current; if (values) void submit(values.inputs, values.roleOverrides, { retryInstallation: true }, values.directory); },
        retryCreation: () => { const values = submittedValues.current; if (values) void submit(values.inputs, values.roleOverrides, undefined, values.directory); },
        retrySetup: () => { const values = submittedValues.current; if (values) void submit(values.inputs, values.roleOverrides, { setupRecovery: 'retry' }, values.directory); },
        continueWithoutSetup: () => { const values = submittedValues.current; if (values) void submit(values.inputs, values.roleOverrides, { setupRecovery: 'skip' }, values.directory); },
        cancel: () => {
            if (managedCancel.current) { managedCancel.current.abort(); return; }
            const values = submittedValues.current;
            if (managedAttempt.current?.acquisition.managedId && values) {
                void submit(values.inputs, values.roleOverrides, { setupRecovery: 'delete' }, values.directory);
                return;
            }
            retireManagedAttempt();
            props.managedMachineDraft?.retire?.();
        },
    } : undefined;
    // The machine this run creates stands above its composer, as a Session draft's does (owner ruling 2026-12-05).
    const managedRun = presentNewSessionManagedRun(managedMachineDraft);
    // A machine this composer creates is for the Workflow's task: the picker it hosts names that end ("Until the task finishes").
    const hostedMachinePopover = props.machinePopover;
    const machinePopover = React.useMemo<typeof hostedMachinePopover>(() => hostedMachinePopover ? {
        ...hostedMachinePopover,
        renderContent: args => (
            <ManagedMachineCreationScopeContext.Provider value="task">
                {typeof hostedMachinePopover.renderContent === 'function' ? hostedMachinePopover.renderContent(args) : hostedMachinePopover.renderContent}
            </ManagedMachineCreationScopeContext.Provider>
        ),
    } : undefined, [hostedMachinePopover]);
    const shownProject = recoveryProject ?? fixedProject;
    const startPlacement = React.useMemo<WorkflowRunComposerProps['startPlacement']>(() => shownProject ? {
        target: shownProject, machineName: placedMachine.name ?? shownProject.machineId,
        machineHomeDir: placedMachine.homeDir,
        ...(recoveryProject ? { onChange: replaceMachine, accountLifetime: selected?.lifetime } : {}),
        testID: 'new-session-workflow-where-chip', testIDPrefix: 'new-session-workflow-where',
    } : undefined, [placedMachine.homeDir, placedMachine.name, recoveryProject,
        replaceMachine, selected?.lifetime, shownProject]);
    const composer = selection === null ? null : <WorkflowPromptLeaf key={selection.id} source={promptSource} render={prompt => <WorkflowRunComposer
        surfaceGroup={params.surfaceGroup} {...params.host}
        definition={selection.definition} sourceArtifactId={selection.source.kind === 'saved' ? selection.source.definitionId : null}
        inputs={selection.definition.inputs} values={main ? { ...values, [main.name]: prompt } : values}
        optionsConsumer={selection.source.kind === 'saved' ? { kind: 'workflow', workflow: selection.source.definitionId }
            : selection.source.kind === 'catalog' ? { kind: 'workflow', workflow: selection.source.workflow } : undefined}
        onChangeValues={setValues} rawTextValues={main ? { ...rawTextValues, [main.name]: prompt } : rawTextValues}
        onChangeRawTextValues={changeRawTextValues} workflowName={selection.name} preview={selection.description}
        workflowChip={chip} retainedText={main ? undefined : prompt}
        machineId={retained ? retained.project?.machineId ?? null : selection.repositoryProject?.machineId ?? props.selectedMachineId}
        directory={retained ? retained.project?.directory ?? null : selection.repositoryProject?.directory ?? props.selectedPath}
        onChangeDirectory={retained || selection.repositoryProject || props.managedMachineDraft?.selection ? undefined : props.onChangeDirectory}
        retainedRequest={retained}
        serverId={props.targetServerId} onRun={(inputs, roleOverrides, _visibleTeamId, directory) => { void submit(inputs, roleOverrides, undefined, directory); }} onCancel={remove}
        startDisabled={(!selection.repositoryProject && (props.managedMachineDraft?.selection
            ? !props.managedMachineDraft.onAcquisitionChange : !props.selectedMachineId)) || props.isCreating
            || !targetIsCurrent || workflowDecision?.state !== 'enabled'}
        startRefusal={retained === null && madeWithoutKey ? t('managedMachines.creation.fullAccessAfterCreation') : undefined}
        startNeedsFolder={!selection.repositoryProject && !props.managedMachineDraft?.selection && Boolean(props.selectedMachineId) && !props.selectedPath}
        pending={managedBusy || runNow.isPending(pendingRunId.current ?? '')}
        pendingApproval={runNow.pendingApproval}
        pendingStop={runNow.pendingStop}
        reconciling={runNow.stateFor(pendingRunId.current ?? '') === 'reconciling'}
        // A creation's failure is said once, by the run above the composer.
        startProblem={refusalAnswered ? null : runNow.refusal}
        // The page's machine, folder and Agent controls describe the next start, so the review of a
        // request already sent shows its own Where instead of them.
        authoringControls={retained || selection.repositoryProject ? undefined : { machineName: props.machineName, machinePopover,
            currentPath: props.selectedPath, folderChipState: props.folderChipState,
            onRemoveFolder: props.onRemoveFolder, pathPopover: props.pathPopover }}
        startPlacement={startPlacement}
        extraActionChips={retained || selection.repositoryProject ? undefined : props.agentInputExtraActionChips}
        // The host's own status row (a docked draft's status, new draft, collapse and close) stays in every mode.
        statusBadges={props.statusBadges} statusTrailingActions={props.statusTrailingActions}
        statusCard={managedRun ? <NewSessionManagedRunSlot presentation={managedRun} /> : undefined} />} />;
    return { chip, composer, managedMachineDraft, managedRun };
}
