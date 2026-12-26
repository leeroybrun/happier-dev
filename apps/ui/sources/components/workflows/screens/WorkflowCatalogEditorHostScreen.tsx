import * as React from 'react';
import { View } from 'react-native';
import { Modal } from '@/modal';
import { getBuiltinWorkflowCatalogV1, type BuiltinWorkflowCatalogEntryV1 } from '@happier-dev/protocol/workflows/builtins/catalog';
import { ActionSessionAddressV1Schema } from '@happier-dev/protocol/actions/sessionTargetV1';
import { resolveWorkspaceTargetForSession } from '@/sync/domains/session/resolveWorkspaceTargetForSession';
import type { JsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import type { RoleOverrideV1 } from '@happier-dev/protocol/prompts/roles/rolesV1';
import type { WorkflowPluginSourceV1 } from '@happier-dev/protocol/workflows/workflowPluginSourceContractV1';

import { useOpenAppSection, useRouter } from '@/components/appShell/workspace/destinationRoute';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { useMountedRef } from '@/hooks/ui/useMountedRef';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { getStorage, useActiveServerAccountScope, useActiveMachineFacts, useMachineListForServer } from '@/sync/domains/state/storage';
import { useServerScopedMachine } from '@/sync/store/hooks';
import type { Machine } from '@/sync/domains/state/storageTypes';

const selectCatalogMachineName = (machine: Machine | null): string | null => (machine ? getMachineDisplayName(machine) : null);
import { resolveServerScopedMachines } from '@/sync/domains/machines/resolveServerScopedMachines';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { selectVisibleMachineInventory } from '@/sync/domains/machines/identity/filterVisibleMachines';
import { exportWorkflowDocumentViaAction } from '@/sync/domains/workflows/workflowInterchange';
import { isWorkflowPoolProject, isWorkflowTriggerProject, withWorkflowRunDirectory, type WorkflowAuthoringTarget, type WorkflowPoolProject } from '@/sync/domains/workflows/workflowProjectTarget';
import { createWorkflowRunRoute } from '@/sync/domains/workflows/workflowRunRoute';
import { t, tLoose } from '@/text';
import { getMachineDisplayName } from '@/utils/sessions/machineUtils';
import { buildWorkflowEditorDraftFromDefinition } from '@/sync/domains/workflows/workflowAuthoring';
import { preparePluginWorkflowTemplateDraft, storeWorkflowDefinitionDraftSeed } from '@/sync/domains/workflows/workflowDefinitionDraftSeed';

import { confirmWorkflowDocumentExport } from '../actions/confirmWorkflowDocumentExport';
import { takeWorkflowReviewDirectory } from '../run/WorkflowReviewCompositionControl';
import { useWorkflowPluginSource } from '../library/workflowLibraryReads';
import { useWorkflowTriggerSets } from '../triggers/useWorkflowTriggerSets';
import { accountWorkflowTriggerSets } from '@/sync/domains/workflows/workflowTriggerQuery';
import { readablePluginVersion } from '@/sync/domains/plugins/ui/installedPluginText';
import { AccountTriggersReadContent } from '../triggers/AccountTriggersSection';
import { formatTriggerSetSentence } from '../triggers/formatTriggerSummary';
import { useWorkflowRunComposerModal } from '../run/useWorkflowRunComposerModal';
import { useWorkflowRunNowController } from '../run/useWorkflowRunNowController';
import { resolveContextualWorkflowProjectTarget } from './resolveContextualWorkflowTarget';
import { WorkflowMissingDefinitionState } from './WorkflowMissingDefinitionState';
import { WorkflowBuiltinSessionButton } from '../library/WorkflowBuiltinsSection';
import { useDeviceType } from '@/utils/platform/responsive';
import { resolveDefaultWorkflowEditorView, WorkflowEditorBody, type WorkflowEditorView } from './WorkflowEditorBody';
import { useWorkflowAuthoringHost } from './useWorkflowAuthoringHost';
import { useWorkflowAccountLifetime } from '../workflowAccountScope';
import { useWorkflowEditorAccountMemory } from './useWorkflowEditorAccountMemory';
import { useControlledWorkflowEditorDraftStore } from '../editor/workflowEditorDraftStore';

/** A read-only catalog source, resolved exactly through the shared definition Action owner. */
export function WorkflowPluginEditorHostScreen(props: Readonly<{ workflow: string; intent?: 'run' }>): React.ReactElement {
    const openSection = useOpenAppSection();
    const catalog = useWorkflowPluginSource(props.workflow);
    const focusedScope = useActiveServerAccountScope();
    const accountLifetime = useWorkflowAccountLifetime();
    const scope = accountLifetime === undefined ? focusedScope : accountLifetime?.scope;
    const plugin = catalog.source;
    if (plugin === null) {
        if (catalog.status === 'failed') return <SurfaceStateCard kind="error"
            title={t('workflows.loadFailedTitle')} reason={t('workflows.loadFailedBody')}
            action={{ label: t('workflows.retry'), onPress: catalog.retry }} />;
        if (catalog.status !== 'missing') return <SurfaceStateCard kind="loading" title={t('workflows.editor.loadingTitle')} />;
        return <WorkflowMissingDefinitionState onOpenCollection={() => openSection('/workflows', true)} />;
    }
    return <CatalogDefinition key={`${scope?.serverId}/${scope?.accountId}/${plugin.workflow}/${plugin.version}`}
        plugin={plugin} serverId={scope?.serverId ?? null} intent={props.intent} />;
}

/** Local built-ins do not depend on the Account library being available. */
export function WorkflowBuiltinEditorHostScreen(props: Readonly<{ workflow: string; intent?: 'run' }>): React.ReactElement {
    const openSection = useOpenAppSection();
    const focusedScope = useActiveServerAccountScope();
    const accountLifetime = useWorkflowAccountLifetime();
    const scope = accountLifetime === undefined ? focusedScope : accountLifetime?.scope;
    const entry = getBuiltinWorkflowCatalogV1().find((item) => item.id === props.workflow);
    if (entry === undefined) return <WorkflowMissingDefinitionState onOpenCollection={() => openSection('/workflows', true)} />;
    return <CatalogDefinition key={`${scope?.serverId}/${scope?.accountId}/${entry.id}/${entry.version}`}
        plugin={entry} serverId={scope?.serverId ?? null} intent={props.intent} />;
}

/** Catalog loading and admission only; the canonical editor owns the document. */
function CatalogDefinition(props: Readonly<{ plugin: WorkflowPluginSourceV1 | BuiltinWorkflowCatalogEntryV1; serverId: string | null; intent?: 'run' }>): React.ReactElement {
    const builtin = 'workflow' in props.plugin ? null : props.plugin;
    const plugin = 'workflow' in props.plugin ? props.plugin : {
        workflow: props.plugin.id, version: props.plugin.version, definition: props.plugin.definition,
        title: tLoose(props.plugin.titleKey), description: tLoose(props.plugin.descriptionKey), pluginId: undefined,
    };
    const prefix = builtin === null ? 'workflow-plugin' : 'workflow-builtin';
    const sessionBound = builtin?.requiresOriginSession === true;
    const catalogSource = 'workflow' in props.plugin
        ? { kind: 'catalog' as const, workflow: props.plugin.workflow, pluginVersion: props.plugin.version }
        : { kind: 'catalog' as const, workflow: props.plugin.id };
    const router = useRouter();
    const accountLifetime = useWorkflowAccountLifetime();
    const [open, setOpen] = React.useState(props.intent === 'run' && !sessionBound);
    // Subscribe to the full fleet only while the Run composer is open.
    const focusedMachines = useActiveMachineFacts(accountLifetime === undefined && open);
    const triggerRequest = React.useMemo(() => ({ workflow: plugin.workflow }), [plugin.workflow]);
    const workflowRead = useWorkflowTriggerSets(triggerRequest, accountLifetime);
    const accountSets = React.useMemo(() => accountWorkflowTriggerSets(workflowRead.sets), [workflowRead.sets]);
    const triggerRead = React.useMemo(() => ({ ...workflowRead, sets: accountSets }), [workflowRead, accountSets]);
    const addressedMachines = useMachineListForServer(accountLifetime?.scope.serverId ?? '', accountLifetime !== undefined && open);
    const machines = accountLifetime === undefined ? focusedMachines : addressedMachines ?? [];
    const { recentMachinePaths } = useWorkflowEditorAccountMemory(accountLifetime, { workspaceRefs: false });
    const [focusedLifetime] = React.useState(captureActiveServerAccountScopeLifetime);
    const lifetime = accountLifetime === undefined ? focusedLifetime : accountLifetime;
    const serverIdForMachines = accountLifetime?.scope.serverId ?? props.serverId;
    const [target, setTarget] = React.useState<WorkflowAuthoringTarget | null>(() => {
        const state = getStorage().getState();
        const activeServerId = getActiveServerSnapshot().serverId;
        const initialMachines = selectVisibleMachineInventory(
            serverIdForMachines
                ? resolveServerScopedMachines({
                    serverId: serverIdForMachines,
                    activeServerId,
                    get activeMachines() { return Object.values(state.machines); },
                    machineListByServerId: state.machineListByServerId,
                    machineListStatusByServerId: state.machineListStatusByServerId,
                }) ?? []
                : Object.values(state.machines),
        );
        const target = resolveContextualWorkflowProjectTarget({ machines: initialMachines, recentMachinePaths,
            scope: lifetime?.isCurrent() ? lifetime.scope : null });
        const seed = takeWorkflowReviewDirectory(plugin.definition, {});
        return target && seed.directory !== undefined ? { ...target, directory: seed.directory } : target;
    });
    /** A Machine Pool held for the next Run instead of `target`. */
    const [runPool, setRunPool] = React.useState<WorkflowPoolProject | null>(null);
    const chooseSession = builtin?.startSessionInput;
    const mounted = useMountedRef();
    const isCurrent = React.useCallback(() => mounted.current && lifetime?.isCurrent() === true, [lifetime, mounted]);
    const [values, setValues] = React.useState<Readonly<Record<string, JsonValue | undefined>>>({});
    const selectedSession = chooseSession ? ActionSessionAddressV1Schema.safeParse(values[chooseSession]).data : undefined;
    const selectedWorkspace = selectedSession && props.serverId
        ? resolveWorkspaceTargetForSession({ sessionId: selectedSession.sessionId, serverId: props.serverId }) : null;
    const sessionProject = selectedWorkspace ? { machineId: selectedWorkspace.machineId, directory: selectedWorkspace.rootPath } : null;
    const ownRunTarget = chooseSession ? sessionProject : target;
    const runTarget = chooseSession ? sessionProject : runPool ?? (target && isWorkflowTriggerProject(target) && target.directory.trim().length > 0 ? target : null);
    const [rawTextValues, setRawTextValues] = React.useState<Readonly<Record<string, string>>>({});
    // Run now anchors its composer under itself, as in the editor (convo-N7).
    const runAnchorRef = React.useRef<View | null>(null);
    const runNow = useWorkflowRunNowController(accountLifetime, `catalog:${plugin.workflow}:${plugin.version}`);
    const changeValues = (next: typeof values) => {
        if (chooseSession && runNow.refusal) {
            const nextSession = ActionSessionAddressV1Schema.safeParse(next[chooseSession]).data;
            if (nextSession?.sessionId !== selectedSession?.sessionId || nextSession?.serverId !== selectedSession?.serverId) {
                runNow.clearRefusal();
            }
        }
        setValues(next);
    };
    const machineName = useServerScopedMachine(serverIdForMachines, target?.machineId ?? null, selectCatalogMachineName);
    const draft = React.useMemo(() => buildWorkflowEditorDraftFromDefinition({
        draftId: `catalog:${plugin.workflow}:${plugin.version}`, name: plugin.title, definition: plugin.definition,
    }), [plugin.definition, plugin.title, plugin.version, plugin.workflow]);
    const draftStore = useControlledWorkflowEditorDraftStore(draft);
    const [selectedBlockId, setSelectedBlockId] = React.useState<string | null>(null);
    const isPhone = useDeviceType() === 'phone';
    const [view, setView] = React.useState<WorkflowEditorView>(() => resolveDefaultWorkflowEditorView(isPhone));
    const host = useWorkflowAuthoringHost({ projectTarget: target, serverId: props.serverId });

    const duplicate = async () => {
        if (!isCurrent() || !lifetime) return;
        if ('workflow' in props.plugin) {
            const route = await preparePluginWorkflowTemplateDraft({ source: props.plugin, accountLifetime: lifetime,
                name: t('workflows.copyName', { name: plugin.title }) });
            if (route && isCurrent()) router.push(route as never);
            return;
        }
        const definitionDraftSeedId = storeWorkflowDefinitionDraftSeed({ definition: plugin.definition,
            name: t('workflows.copyName', { name: plugin.title }),
            ...(plugin.description === undefined ? {} : { description: plugin.description }) }, accountLifetime);
        router.push({ pathname: '/workflows/new', params: { definitionDraftSeedId,
            ...(accountLifetime ? { serverId: accountLifetime.scope.serverId } : {}) } } as never);
    };
    const admit = async (inputs: Readonly<Record<string, JsonValue>> | undefined, roleOverrides?: readonly RoleOverrideV1[], directory?: string) => {
        if (!isCurrent() || sessionBound || runTarget === null || runTarget.directory.trim().length === 0) return;
        const project = chooseSession || directory === undefined || isWorkflowPoolProject(runTarget) ? runTarget : withWorkflowRunDirectory(runTarget, directory);
        if (!chooseSession && runNow.retainedRequest === null && !isWorkflowPoolProject(project) && project !== target) setTarget(project);
        const accepted = await runNow.runNow({
            source: catalogSource,
            metadata: { title: plugin.title }, ...(inputs === undefined ? {} : { inputs: { ...inputs } }),
            ...(roleOverrides === undefined ? {} : { roleOverrides: [...roleOverrides] }), project,
            ...(selectedSession ? { originSessionId: selectedSession.sessionId } : {}), isInvocationCurrent: isCurrent,
            refusal: 'inline' });
        if (accepted !== null && isCurrent()) {
            setOpen(false);
            router.push(createWorkflowRunRoute(accepted.run.id, lifetime?.scope.serverId) as never);
        }
    };
    // While a start is unsettled, the review shows the Where it already sent, without a setter.
    const retained = runNow.retainedRequest;
    const shownTarget = retained?.project ?? ownRunTarget;
    const shownPool = retained || chooseSession ? null : runPool;
    const shownMachineName = useServerScopedMachine(serverIdForMachines, shownTarget?.machineId ?? null, selectCatalogMachineName);
    // This page can't change where it runs: only the sheet can, so it always waits for Start.
    const runComposer = useWorkflowRunComposerModal({ open, waitForStart: true, anchorRef: runAnchorRef, props: {
        inputs: plugin.definition.inputs, definition: plugin.definition, workflowName: plugin.title,
        optionsConsumer: { kind: 'workflow', workflow: catalogSource.workflow },
        preview: plugin.description ?? '', values, onChangeValues: changeValues, rawTextValues, onChangeRawTextValues: setRawTextValues,
        machineId: shownPool ? null : shownTarget?.machineId ?? null, directory: shownPool ? shownPool.directory : shownTarget && isWorkflowTriggerProject(shownTarget) ? shownTarget.directory : null, serverId: props.serverId,
        ...(retained || chooseSession || shownPool ? {} : { onChangeDirectory: (directory: string) => setTarget(current => current && isWorkflowTriggerProject(current)
            ? withWorkflowRunDirectory(current, directory) : current) }),
        retainedRequest: retained,
        ...(chooseSession ? {} : { startPlacement: { target: shownTarget, machines, machineName: shownMachineName,
            pool: shownPool,
            ...(retained?.project ? {} : { onChange: (next: WorkflowAuthoringTarget) => { setRunPool(null); setTarget(next); }, onChangePool: setRunPool }),
            testID: `${prefix}:run-where`, testIDPrefix: `${prefix}:run` } }),
        onStartPlacementRecovered: runNow.clearRefusal,
        onRun: (inputs, overrides, _visibleTeamId, directory) => { void admit(inputs, overrides, directory); }, onCancel: () => { runNow.clearRefusal(); setOpen(false); },
        pending: runNow.isPending(runNow.pendingRunId ?? ''),
        pendingApproval: runNow.pendingApproval,
        pendingStop: runNow.pendingStop,
        pendingComputer: runNow.pendingComputer,
        startProblem: runNow.refusal,
        reconciling: runNow.stateFor(runNow.pendingRunId ?? '') === 'reconciling',
        startDisabled: runTarget === null || runTarget.directory.trim().length === 0,
    } });
    const exportSource = async () => {
        if (!isCurrent()) return;
        try {
            const result = await exportWorkflowDocumentViaAction({
                definition: plugin.definition, title: plugin.title, description: plugin.description, accountLifetime: lifetime,
            });
            if (isCurrent()) await confirmWorkflowDocumentExport({ name: plugin.title, json: result.json, isCurrent });
        } catch {
            if (isCurrent()) Modal.alert(t('workflows.destination.exportFailedTitle'), t('workflows.loadFailedBody'));
        }
    };
    return <>
        {runComposer}
        <WorkflowEditorBody
            draftStore={draftStore} onChange={() => {}} documentPresentation={{ editable: false,
                note: builtin === null ? t('workflows.plugins.readOnly') : t('workflows.examples.builtInDescription') }}
            machineName={machineName}
            projectTarget={target} projectMachines={machines}
            selectedBlockId={selectedBlockId} onSelectBlock={setSelectedBlockId} onCustomizeBlock={() => {}}
            view={view} onChangeView={setView}
            {...(sessionBound && builtin !== null
                ? { runNowAction: <WorkflowBuiltinSessionButton entry={builtin} primary testID={`${prefix}-run-now`} /> }
                : { onRunNow: () => setOpen(true), runNowAnchorRef: runAnchorRef })}
            onDuplicate={duplicate} onExportJson={() => { void exportSource(); }}
            menuActions={[{ id: 'export', title: t('workflows.exportJson'), onSelect: () => { void exportSource(); } }]}
            description={plugin.description}
            headerMeta={[{ key: 'catalog', text: 'workflow' in props.plugin ? [props.plugin.pluginId, readablePluginVersion(props.plugin.version)].filter(Boolean).join(' · ') : t('workflows.page.blocks.builtin') }]}
            authoringFacts={host.authoringFacts} composerScope={host.composerScope}
            triggersSummary={formatTriggerSetSentence(triggerRead.sets.flatMap(set => set.triggers))}
            triggersSection={<AccountTriggersReadContent first read={triggerRead} accountLifetime={accountLifetime} />}
            currentWorkflowRef={plugin.workflow} testIDPrefix={prefix}
        />
    </>;
}
