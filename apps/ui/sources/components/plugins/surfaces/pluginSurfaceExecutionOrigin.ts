import * as React from 'react';
import { DATABASE_PLUGIN_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { arePluginMachineExecutionOriginsEqual, getPluginMachineExecutionOriginRef, type PluginMachineExecutionOriginV1 } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import { usePluginExecutionOriginProjectionDemand } from '@/sync/domains/machines/administration/usePluginExecutionOriginProjectionDemand';
import { PluginContributionIdentityV1Schema, type PluginContributionIdentityV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import type { PluginDeclarativeProjectedModelV1, PluginDeclarativeProjectedNodeV1 } from '@happier-dev/protocol/plugins/contributions/ui/declarativeProjectedModelV1';

import { EMPTY_PLUGIN_UI_EXECUTION_ORIGIN_CANDIDATES, readCurrentAppShellPluginUiProjection, readCurrentAppShellPluginUiExecutionOriginCandidates,
    subscribeCommittedAppShellPluginUiExecutionOriginCandidates } from '@/components/appShell/plugins/committedPluginUiProjection';
import { useLayoutPresentationActive } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import { ensureAddressedPluginAccountAvailability } from '@/sync/domains/plugins/availability/projection';
import { ScopedPluginUiOriginPublicationContext } from '@/components/plugins/projection/useScopedPluginUiProjection';
import { usePluginMachineExecutionOriginSelection } from '@/sync/domains/machines/administration/usePluginExecutionOriginSelection';
import { createPluginUiProjectedActionResolver, type PluginUiPhysicalSurfacePlacementProjection, type PluginUiProjectionModel } from '@/sync/domains/plugins/ui/projection';
import { readPluginUiContributionSupplies } from '@/sync/domains/plugins/ui/projectionUnion';
import { readPluginUiAccountExecutableOrigin } from '@/sync/domains/plugins/ui/projectionOrigins';
import { mountedPluginUiSections, pluginUiSections } from '@/sync/domains/plugins/ui/projectionSections';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import { getPluginExecutionOriginCandidateOrigin, type PluginExecutionOriginCandidateV1, type PluginExecutionOriginContextualTarget, type PluginMachineOriginRejectionReasonV1 } from '@/sync/domains/machines/administration/pluginExecutionOrigin';
import { resolvePluginUiProjectionContributionId } from '@/sync/domains/plugins/ui/projectionRefs';
import { readSelectedPluginUiResourceCapability } from '@/sync/domains/plugins/ui/resourceCapability';
import type { PluginUiHostApiSurfaceTargetV1 } from '@happier-dev/protocol/plugins/ui';
import type { ProjectSurfaceTargetV1 } from '@/sync/domains/widgets/projectWidgetAreaContext';
import { resolvePortableServerIdentityForRoutingId } from '@/sync/domains/server/resolvePortableServerIdentityForRoutingId';
import { readRequiredPluginSurfaceHostMethods } from './boundPluginSurfaceController';
import { getSyncSingleton } from '@/sync/runtime/getSyncSingleton';
import { publishMachineContributionRegistryProjectionInvalidation } from '@/sync/ops/machineContributionRegistryProjectionRevision';

function record(value: unknown): Readonly<Record<string, unknown>> | null {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null;
}

function usesDeclarativeDaemonAction(
    node: PluginDeclarativeProjectedNodeV1,
    runsOnDaemon: (identity: PluginContributionIdentityV1) => boolean,
): boolean {
    if ((node.kind === 'action' || node.kind === 'item') && node.action) return runsOnDaemon(node.action.identity);
    if (node.kind === 'collectionList') {
        return (node.primaryCommand?.kind === 'action' && runsOnDaemon(node.primaryCommand.action.identity))
            || node.secondaryCommands?.some(command => command.kind === 'action' && runsOnDaemon(command.action.identity))
            || false;
    }
    return 'children' in node && node.children.some(child => usesDeclarativeDaemonAction(child, runsOnDaemon));
}

function isMachinePresentationTransportWithdrawal(reason: PluginMachineOriginRejectionReasonV1 | 'no_materialization' | undefined): boolean {
    return reason === 'offline' || reason === 'stale' || reason === 'home_unreachable'
        || reason === 'daemon_unavailable' || reason === 'daemon_invalid_response'
        || reason === 'account_mode_downgrade_unverified';
}

/** The Machine can't be asked, or its answer isn't complete yet. Neither ends an open page. */
function isMachinePresentationOutage(reason: PluginMachineOriginRejectionReasonV1 | 'no_materialization'): boolean {
    return reason === 'unknown' || isMachinePresentationTransportWithdrawal(reason);
}

function isMachineInstallationRefusal(reason: PluginMachineOriginRejectionReasonV1): boolean {
    return reason === 'disabled' || reason === 'revoked' || reason === 'untrusted' || reason === 'missing' || reason === 'replaced';
}

function readMachineRefusals(
    candidates: readonly PluginExecutionOriginCandidateV1[], origin: PluginMachineExecutionOriginV1,
): readonly PluginMachineOriginRejectionReasonV1[] {
    const { machineId } = getPluginMachineExecutionOriginRef(origin);
    return candidates.flatMap(candidate => {
        const listed = getPluginExecutionOriginCandidateOrigin(candidate);
        return candidate.validation.kind === 'rejected' && listed.serverIdentityId === origin.serverIdentityId
            && getPluginMachineExecutionOriginRef(listed).machineId === machineId ? [candidate.validation.reason] : [];
    });
}

type PluginSurfaceMachineDemandInput = Readonly<{
    pluginId: string;
    contextualTarget?: PluginExecutionOriginContextualTarget | null;
    surface: Readonly<{
        renderer: Readonly<Record<string, unknown>>;
        binding?: Readonly<{ targetKind: string }>;
        runtime?: unknown;
        headerActions?: unknown;
        requiresDaemonDocumentSource?: true;
        /** A widget's declared Resources. */
        resources?: unknown;
    }>;
    projection: PluginUiProjectionModel | null | undefined;
}>;

/** The bundled Environment page invokes Home Actions; a Machine installation retains its own renderer and Resources. */
export function isBundledEnvironmentDatabasePlacement(
    pluginId: string,
    placement: Readonly<{ binding?: Readonly<{ targetKind: string }> }>,
): boolean {
    return pluginId === DATABASE_PLUGIN_ID_V1 && placement.binding?.targetKind === 'deploymentEnvironment'
        && readPluginUiAccountExecutableOrigin(placement)?.sourceCustody.kind === 'bundled_first_party';
}

/**
 * Why a surface reads a Machine. `data`: it reads data there (a daemon Resource, a Machine-only read
 * method, or Resources its widget declares). `actions`: it can run its plugin's daemon Actions.
 * `contributionPoints`: only its plugin's mounted contribution points (sources other plugins contribute)
 * are read from the selected Machine. `renderer`: a qualified page needs its
 * addressed daemon-owned renderer even before its Actions have been read.
 * Any reason but `none` makes the surface Machine-bound.
 */
export type PluginSurfaceMachineDemand = 'none' | 'data' | 'actions' | 'contributionPoints' | 'renderer';

export function isPluginSurfaceMachineBound(params: PluginSurfaceMachineDemandInput): boolean {
    return readPluginSurfaceMachineDemand(params) !== 'none';
}

export function readPluginSurfaceMachineDemand(params: PluginSurfaceMachineDemandInput): PluginSurfaceMachineDemand {
    if (params.contextualTarget?.installationId === undefined
        && isBundledEnvironmentDatabasePlacement(params.pluginId, params.surface)) return 'none';
    if (params.surface.requiresDaemonDocumentSource) return 'data';
    const { renderer } = params.surface;
    const family = renderer.kind === 'reactNative' ? 'reactNativeBundle'
        : renderer.kind === 'hostedWeb' ? 'hostedWeb' : null;
    const artifacts = family === 'reactNativeBundle' ? params.projection?.reactNativeBundlesById
        : family === 'hostedWeb' ? params.projection?.hostedWebById : null;
    const artifactId = family ? resolvePluginUiProjectionContributionId({ family, pluginId: params.pluginId,
        contributionId: renderer.contributionId, entriesById: artifacts ?? {} }) : null;
    const artifact = artifactId ? artifacts?.[artifactId] : null;
    // An Environment can present a Machine installation's declaration before its live renderer is known.
    const environmentNeedsRenderer = params.surface.binding?.targetKind === 'deploymentEnvironment'
        && family !== null && !readPluginUiAccountExecutableOrigin(params.surface)
        && readPluginUiContributionSupplies(params.surface).length > 0;
    const rendererDemand = (params.contextualTarget?.installationId !== undefined
        && artifact?.artifactSelectionOwner === 'daemonProjection') || environmentNeedsRenderer ? 'renderer' : 'none';
    const methods = readRequiredPluginSurfaceHostMethods(renderer.requiredHostMethods
        ?? record(renderer.model)?.requiredHostMethods ?? artifact?.requiredHostMethods);
    if (methods === null) return rendererDemand;
    // The same Resource methods also serve Account-owned borrowed host reads.
    // A declared daemon Resource capability implies demand for a target. For an
    // Account renderer, suppliers carry that declaration; only Administration's
    // selected supplier can grant the mounted transport its capability.
    // requiredHostMethods is the renderer's compatibility minimum, not an
    // inventory of the selected member's declared daemon Resource reads.
    const readsData = readSelectedPluginUiResourceCapability(params.surface).readable
        || readPluginUiContributionSupplies(params.surface).some(supply => supply.resourceCapability?.readable)
        || methods.some(method => method === 'readStoredImage' || method === 'watchLiveStream'
            || method === 'statOpenableContent' || method === 'readOpenableContent'
            || method === 'selectActionInput');
    if (readsData) return 'data';
    const installed = params.projection?.installedPackagesById[params.pluginId];
    const declaredDaemonActions = installed?.declaredExecution?.daemonActions === true || installed?.declaresDaemonActions === true;
    const actions = params.projection?.actionsById;
    const resolveAction = createPluginUiProjectedActionResolver(actions);
    const declarativeRoot = renderer.kind === 'declarative'
        ? (renderer.model as PluginDeclarativeProjectedModelV1 | undefined)?.root : undefined;
    // A portable model retains its Action references before the live catalog arrives.
    const runsDaemonActions = (declarativeRoot !== undefined && usesDeclarativeDaemonAction(declarativeRoot, identity => {
        const action = resolveAction(identity);
        return action ? action.execution.target === 'daemon' : identity.pluginId === params.pluginId && declaredDaemonActions;
    })) || (methods.includes('executeAction') && (declaredDaemonActions
        || Object.values(actions ?? {}).some(action => action.pluginId === params.pluginId && action.execution.target === 'daemon')))
        || (Array.isArray(params.surface.headerActions) && params.surface.headerActions.some(action => {
            const command = record(record(action)?.command);
            const identity = PluginContributionIdentityV1Schema.safeParse(command?.action);
            return command?.kind === 'executeAction' && identity.success
                && resolveAction(identity.data)?.execution.target === 'daemon';
        }));
    // Mounted contribution points are read from the selected daemon even when
    // its renderer can also present Account data without required host methods.
    const readsContributionPoints = installed?.declaredExecution?.contributionPoints === true
        || installed?.declaresContributionPoints === true;
    if (!runsDaemonActions && !readsContributionPoints) return rendererDemand;
    // Already Machine-bound: Resources the widget declares say its own data is read there too, before any
    // supplier has granted the mounted transport that capability (no Machine yet).
    if (Array.isArray(params.surface.resources) && params.surface.resources.length > 0) return 'data';
    return runsDaemonActions ? 'actions' : 'contributionPoints';
}

/** Presentation adapts producer custody; Administration remains the sole selector. */
export function usePluginSurfaceExecutionOrigin(params: Readonly<{
    pluginId: string;
    projection: PluginUiProjectionModel | null | undefined;
    entry?: Pick<PluginUiPhysicalSurfacePlacementProjection, 'id'>
        & Partial<Pick<PluginUiPhysicalSurfacePlacementProjection, 'binding' | 'pagePlacementId'>> | null;
    enabled: boolean;
    /** Only a rendered Run-on selector needs the full Machine label projection. */
    includeMachineCandidates?: boolean;
    contextualTarget?: PluginExecutionOriginContextualTarget | null;
    surfaceTarget?: PluginUiHostApiSurfaceTargetV1 | ProjectSurfaceTargetV1 | null;
    sections?: readonly string[];
}>) {
    const presented = useLayoutPresentationActive();
    const active = params.enabled && presented;
    const addressed = React.useContext(ScopedPluginUiOriginPublicationContext);
    const accountLifetime = addressed?.accountLifetime ?? captureActiveServerAccountScopeLifetime();
    const checkout = params.surfaceTarget?.kind === 'project' ? params.surfaceTarget.checkout : undefined;
    const projectMachineId = checkout?.machineId;
    const projectServerIdentityId = checkout ? resolvePortableServerIdentityForRoutingId(checkout.serverId) : null;
    const projectTarget = React.useMemo<PluginExecutionOriginContextualTarget | null | undefined>(() => {
        if (!projectMachineId) return undefined;
        return projectServerIdentityId ? { serverIdentityId: projectServerIdentityId, machineId: projectMachineId } : null;
    }, [projectServerIdentityId, projectMachineId]);
    // The accepted checkout supplies an initial target, never executable
    // authority. Administration admits its actual installation and custody.
    const contextualTarget = params.contextualTarget !== undefined ? params.contextualTarget : projectTarget;
    // Uncontextual selection is plugin-scoped, like the shell's Administration
    // reporter. An accepted contextual target uses that same selection owner.
    const readCurrentCandidates = React.useCallback(() => addressed
        ? addressed.publication.readExecutionOriginCandidates(params.pluginId) ?? EMPTY_PLUGIN_UI_EXECUTION_ORIGIN_CANDIDATES
        : readCurrentAppShellPluginUiExecutionOriginCandidates(params.pluginId), [addressed, params.pluginId]);
    const readPresentedCandidates = React.useCallback(() => active ? readCurrentCandidates()
        : EMPTY_PLUGIN_UI_EXECUTION_ORIGIN_CANDIDATES, [active, readCurrentCandidates]);
    const subscribeCandidates = React.useCallback((listener: () => void) => {
        if (!active) return () => {};
        if (!addressed) return subscribeCommittedAppShellPluginUiExecutionOriginCandidates(params.pluginId, listener);
        const release = addressed.publication.acquireExecutionOriginDemand(params.pluginId);
        const unsubscribe = addressed.publication.subscribe(listener);
        return () => { unsubscribe(); release(); };
    }, [active, addressed, params.pluginId]);
    const supplied = React.useSyncExternalStore(subscribeCandidates, readPresentedCandidates, readPresentedCandidates);
    const readSourceCandidates = React.useCallback(() => readCurrentCandidates().sourceCandidates, [readCurrentCandidates]);
    const readMachineRejections = React.useCallback(() => readCurrentCandidates().machineRejections, [readCurrentCandidates]);
    const readDeclaredDefaultOrigins = React.useCallback(() => readCurrentCandidates().declaredDefaultOrigins, [readCurrentCandidates]);
    const selection = usePluginMachineExecutionOriginSelection({
        pluginId: params.pluginId, enabled: active, accountLifetime: addressed?.accountLifetime,
        includeMachineCandidates: params.includeMachineCandidates,
        ...supplied, readSourceCandidates, readMachineRejections, readDeclaredDefaultOrigins,
        contextualTarget,
    });
    const holdsContextualInstallation = contextualTarget?.installationId === undefined || !!selection.projectionTarget;
    const selectedSupplyFromSelection = React.useMemo(() => selection.selectedOrigin
        ? readPluginUiContributionSupplies(params.entry).find(supply => supply.executionOrigin
            && arePluginMachineExecutionOriginsEqual(supply.executionOrigin, selection.selectedOrigin!)) ?? null
        : null, [params.entry, selection.selectedOrigin]);
    const choiceKey = JSON.stringify([params.pluginId, selection.storedTarget ?? null,
        contextualTarget === undefined ? 'automatic' : contextualTarget]);
    const lastSelectedSupply = React.useRef<Readonly<{
        accountLifetime: typeof accountLifetime;
        entryId: string;
        choiceKey: string;
        supply: NonNullable<typeof selectedSupplyFromSelection>;
        machineProjection: PluginUiProjectionModel | null;
    }> | null>(null);
    const previous = lastSelectedSupply.current;
    // Presence/projection readiness can withdraw execution without replacing
    // the admitted producer. Retain only its exact presentation identity;
    // invocation still resolves fresh Administration authority below.
    const offlineCandidate = previous?.supply.executionOrigin && selection.state.kind === 'unavailable'
        ? selection.candidates.find(candidate => arePluginMachineExecutionOriginsEqual(
            getPluginExecutionOriginCandidateOrigin(candidate), previous.supply.executionOrigin!,
        )) : null;
    const previousOriginRefusal = offlineCandidate?.validation.kind === 'rejected' ? offlineCandidate.validation.reason : undefined;
    const hasPreviousPresentation = params.enabled && accountLifetime?.isCurrent() === true
        && previous?.accountLifetime === accountLifetime && previous.entryId === params.entry?.id;
    const exactInstallation = contextualTarget?.installationId;
    const hasSamePresentation = hasPreviousPresentation && previous.choiceKey === choiceKey;
    const hasSameExactPresentation = exactInstallation !== undefined && hasSamePresentation;
    const matchesPreviousSupply = (supply: NonNullable<typeof selectedSupplyFromSelection>) => (
        supply.executionOrigin !== null && previous?.supply.executionOrigin != null
        && arePluginMachineExecutionOriginsEqual(supply.executionOrigin, previous.supply.executionOrigin)
        && supply.occurrenceId === previous.supply.occurrenceId
        && supply.pluginVersion === previous.supply.pluginVersion
        && supply.serverId === previous.supply.serverId
    );
    // Keep the renderer while hidden, whatever chose its Machine: a hidden retained page withdraws presentation,
    // not its admitted mount, so work it started (an approval, a prepared composer) still lands. An exact
    // installation also keeps it while Administration reconnects its selection observer on return. A completed
    // selection still owns replacement.
    const keepExactPresentation = (hasSamePresentation && !presented) || (hasSameExactPresentation
        && selection.loading && selection.state.kind === 'selectionRequired' && selection.canExecute);
    const confirmsPreviousOrigin = previous?.supply.executionOrigin != null && (!selection.selectedOrigin
        || arePluginMachineExecutionOriginsEqual(selection.selectedOrigin, previous.supply.executionOrigin));
    const previousOriginTemporarilyUnavailable = previousOriginRefusal === 'source_not_ready'
        || isMachinePresentationTransportWithdrawal(previousOriginRefusal);
    const canRetainSupply = hasPreviousPresentation && holdsContextualInstallation
        && confirmsPreviousOrigin && previousOriginTemporarilyUnavailable;
    // The offline census can outlast the runtime supply for this exact
    // installation. Use its scoped refusal to retain presentation only.
    // Auto keeps it as well. While Machines still load, only a definite refusal by its own Machine ends it:
    // one that just came back lists its installation before its running source.
    const machineRefusals = selection.state.kind === 'unavailable' && previous?.supply.executionOrigin
        ? readMachineRefusals(selection.state.candidates, previous.supply.executionOrigin) : [];
    const outageReasons = selection.state.kind !== 'unavailable' ? []
        : machineRefusals.length > 0 ? machineRefusals : selection.state.reasons;
    const machinePresentationOrigin = hasSamePresentation && readPluginUiAccountExecutableOrigin(params.entry)
        && !selection.contextualTargetRefusal && confirmsPreviousOrigin
        && (selection.state.kind === 'selected' || previousOriginTemporarilyUnavailable
            || (selection.loading && !machineRefusals.some(isMachineInstallationRefusal))
            || (outageReasons.length > 0 && outageReasons.every(isMachinePresentationOutage)))
        ? previous.supply.executionOrigin : null;
    const retainedSupply = keepExactPresentation || canRetainSupply ? readPluginUiContributionSupplies(params.entry).find(supply => (
        matchesPreviousSupply(supply)
        // A registry refresh withdraws authority, not this mounted identity.
        // Otherwise its targeted replacement is immediately canceled and
        // restarted when the same occurrence is admitted. A definitive
        // source-not-ready answer is not an establishing refresh.
        && (supply.unavailableReasonCode !== 'plugin_source_not_ready' || supply.phase === 'establishing')
    )) ?? null : null;
    const selectedSupply = selectedSupplyFromSelection ?? retainedSupply;
    // The mounted surface owns its selected Machine even while its fallback
    // header is replaced or candidates are still loading. Retained supplier
    // identity also keeps an Auto target through authority revalidation.
    const demandOrigin = selection.selectedOrigin ?? selectedSupply?.executionOrigin;
    const requestedTarget = params.enabled && accountLifetime?.isCurrent() === true ? selection.storedTarget ?? (demandOrigin ? {
        serverIdentityId: demandOrigin.serverIdentityId,
        machineId: getPluginMachineExecutionOriginRef(demandOrigin).machineId,
    } : selection.projectionTarget ?? (contextualTarget?.installationId === undefined ? contextualTarget : null) ?? null) : null;
    const mountedDemand = React.useRef<Readonly<{
        accountLifetime: typeof accountLifetime;
        choiceKey: string;
        target: NonNullable<typeof requestedTarget>;
    }> | null>(null);
    const previousDemand = mountedDemand.current;
    // Auto selection is executable authority and can disappear during refresh.
    // The same mounted consumer still needs its admitted target: do not turn
    // that withdrawal/return into cancellation followed by fresh acquisition.
    // Hold only this mount's demand while its current candidate still exists.
    const retainedTarget = params.enabled && holdsContextualInstallation && accountLifetime?.isCurrent() === true
        && previousDemand !== null && previousDemand.accountLifetime === accountLifetime && previousDemand.choiceKey === choiceKey
        && selection.candidates.some(candidate => {
            const origin = getPluginExecutionOriginCandidateOrigin(candidate);
            return origin.serverIdentityId === previousDemand.target.serverIdentityId
                && getPluginMachineExecutionOriginRef(origin).machineId === previousDemand.target.machineId;
        }) ? previousDemand.target : null;
    const demandTarget = requestedTarget ?? retainedTarget;
    React.useLayoutEffect(() => {
        mountedDemand.current = demandTarget ? { accountLifetime, choiceKey, target: demandTarget } : null;
    }, [accountLifetime, choiceKey, demandTarget]);
    // Only this plugin's slices: a mounted surface never loads the Machine's whole catalogue.
    const binding = params.entry?.binding;
    const projectionDemand = usePluginExecutionOriginProjectionDemand(!presented && exactInstallation !== undefined ? null : demandTarget,
        { accountLifetime: addressed?.accountLifetime, sections: params.sections ?? (binding?.kind === 'destination' && binding.container === 'appPage'
            ? mountedPluginUiSections(params.pluginId) : pluginUiSections(params.pluginId)) });
    // Showing the same page again acquires its projection. Keep its artifact
    // during that read only for the same positively selected supplier.
    const keepPresentationWhileLoading = hasSameExactPresentation && selection.state.kind === 'selected'
        && projectionDemand.phase === 'loading' && selectedSupplyFromSelection !== null && matchesPreviousSupply(selectedSupplyFromSelection);
    const machineProjection = projectionDemand.inputs?.pluginUiProjection
        ?? ((retainedSupply && keepExactPresentation) || keepPresentationWhileLoading ? previous?.machineProjection ?? null : null);
    // Fresh invocation authority can withdraw before the descriptive selection
    // publication catches up. Do not erase the same establishing presentation
    // in that intermediate turn; the unavailable/refusal guard above still
    // decides whether it survives the completed selection publication.
    const awaitingSelectionPublication = hasPreviousPresentation && holdsContextualInstallation && selection.state.kind === 'selected'
        && selectedSupplyFromSelection?.phase === 'establishing' && matchesPreviousSupply(selectedSupplyFromSelection);
    React.useLayoutEffect(() => {
        if (selection.canExecute && selectedSupplyFromSelection && params.entry && accountLifetime?.isCurrent()) {
            lastSelectedSupply.current = {
                accountLifetime, entryId: params.entry.id, choiceKey, supply: selectedSupplyFromSelection,
                machineProjection: exactInstallation !== undefined ? machineProjection : null,
            };
        } else if (!retainedSupply && !machinePresentationOrigin && !awaitingSelectionPublication) {
            lastSelectedSupply.current = null;
        }
    }, [accountLifetime, awaitingSelectionPublication, choiceKey, exactInstallation, machinePresentationOrigin, machineProjection, params.entry, retainedSupply, selectedSupplyFromSelection, selection.canExecute]);
    const isExecutionOriginCurrent = React.useCallback((options?: Readonly<{ recordUse?: boolean }>) => {
        const fresh = selection.resolveExecutionOrigin({ recordUse: options?.recordUse === true });
        if (!fresh || !selectedSupply?.executionOrigin || !selectedSupply.occurrenceId
            || selectedSupply.phase !== 'current' || !selectedSupply.interactionEnabled
            || !arePluginMachineExecutionOriginsEqual(fresh.origin, selectedSupply.executionOrigin)) return false;
        // Other suppliers may still be establishing. Read the Account's
        // declaration, then require this exact supplier's current authority.
        const projection = addressed ? addressed.publication.getSnapshot().pluginUiProjection
            : accountLifetime ? readCurrentAppShellPluginUiProjection({ scope: accountLifetime.scope, declarationsOnly: true }) : null;
        const entry = params.entry && projection
            ? projection.surfacePlacementsById[params.entry.pagePlacementId ?? params.entry.id] ?? projection.settingsPagesById[params.entry.id]
                ?? projection.composerControlsById[params.entry.id] ?? projection.composerRegionsById[params.entry.id]
                ?? projection.composerReferencesById[params.entry.id]
            : null;
        return readPluginUiContributionSupplies(entry).some(supply => (
                supply.executionOrigin && arePluginMachineExecutionOriginsEqual(supply.executionOrigin, fresh.origin)
                && supply.occurrenceId === selectedSupply.occurrenceId
                && supply.serverId === selectedSupply.serverId
                && supply.phase === 'current' && supply.interactionEnabled
            ));
    }, [accountLifetime, addressed, params.entry, selectedSupply, selection.resolveExecutionOrigin]);
    // Administration owns whether this candidate list is still loading.
    // Its pending election can report unknown before the census settles.
    const unverified = selection.state.kind === 'unavailable'
        && selection.state.reasons.includes('unknown')
        && selection.candidates.length > 0;
    // The checkout's exact read can publish its source before AppShell and
    // Administration publish the corresponding supplier. During that handoff
    // an empty election is still pending for this placement.
    const checkoutProjection = active && projectTarget && contextualTarget === projectTarget
        && selection.state.kind === 'unavailable' && selection.state.reasons.includes('no_materialization')
        && projectionDemand.phase === 'ready' && params.entry
        ? projectionDemand.inputs?.pluginUiProjection : null;
    const checkoutSource = checkoutProjection?.installedPackagesById[params.pluginId]?.executionOrigin;
    const awaitingCheckoutSupplier = !!(checkoutSource && projectTarget && params.entry
        && checkoutProjection?.surfacePlacementsById[params.entry.id]
        && checkoutSource.serverIdentityId === projectTarget.serverIdentityId
        && getPluginMachineExecutionOriginRef(checkoutSource).machineId === projectTarget.machineId);
    const loading = selection.loading || projectionDemand.phase === 'loading' || awaitingCheckoutSupplier
        || (selection.state.kind === 'selected' && selectedSupply?.phase === 'establishing');
    const retry = React.useCallback(async () => {
        const machineIdsByHome = new Map<string, Set<string>>();
        for (const candidate of selection.candidates) {
            const origin = getPluginExecutionOriginCandidateOrigin(candidate);
            const machineIds = machineIdsByHome.get(origin.serverIdentityId) ?? new Set<string>();
            machineIds.add(getPluginMachineExecutionOriginRef(origin).machineId);
            machineIdsByHome.set(origin.serverIdentityId, machineIds);
        }
        const sync = getSyncSingleton();
        const refreshes: Promise<unknown>[] = [addressed
            ? ensureAddressedPluginAccountAvailability(addressed.accountLifetime, params.pluginId)
            : sync.refreshPluginAccountAvailability([params.pluginId])];
        for (const [serverId, machineIds] of machineIdsByHome) {
            refreshes.push(sync.refreshMachines({ serverId, machineIds: [...machineIds], reconcileMissing: true }));
        }
        if (machineIdsByHome.size === 0 && accountLifetime?.isCurrent()) {
            const serverId = selection.storedTarget?.serverIdentityId ?? contextualTarget?.serverIdentityId ?? accountLifetime.scope.serverId;
            refreshes.push(sync.refreshMachines({ serverId }));
        }
        await Promise.allSettled(refreshes);
        if (!accountLifetime?.isCurrent()) return;
        for (const [serverId, machineIds] of machineIdsByHome) {
            for (const machineId of machineIds) publishMachineContributionRegistryProjectionInvalidation({ serverId, machineId }, 'refresh');
        }
    }, [accountLifetime, addressed, contextualTarget, params.pluginId, selection.candidates, selection.storedTarget]);
    return { selection, selectedSupply, machinePresentationOrigin, loading, unverified, retry, isExecutionOriginCurrent,
        machineProjection,
        canChooseMachine: addressed === null,
        machineActionsById: projectionDemand.phase === 'ready' ? projectionDemand.inputs?.pluginUiProjection?.actionsById ?? null : null };
}
