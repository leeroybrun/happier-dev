import { buildQualifiedPluginContributionKey, type PluginContributionIdentityV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import { APP_SHELL_PRESENTATION_FIELDS_BY_SECTION, PRESENTED_PLUGIN_SLICE_SECTIONS, type AppShellPresentationSection } from './projectionSections';

import { compareCodeUnits } from '@/utils/strings/compareCodeUnits';
import {
    EMPTY_PLUGIN_UI_PROJECTION,
    createPluginUiProjectedActionResolver,
    samePluginUiMaterializationFacts,
    arePluginUiMaterializationsEquivalent,
    resolvePluginUiClientExecutablePlatform,
    type PluginUiActionProjection,
    type PluginUiHostedWebProjection,
    type PluginUiProjectionModel,
    type PluginUiReactNativeBundleProjection,
    type PluginUiSettingsGroupProjection,
    type PluginUiSettingsPageProjection,
    type PluginUiSessionHeaderActionProjection,
    type PluginUiSearchProviderProjection,
    type PluginUiMediaSourceProjection,
    type PluginUiPhysicalSurfacePlacementProjection,
    type PluginUiOpenableContentViewerProjection,
    type PluginUiTranslationsProjection,
    type PluginVoiceProviderProjection,
    type PluginUiDragSourceProjection,
    type PluginUiWorkItemsProjection,
    type PluginUiDropTargetProjection,
    type PluginUiResourceProjection,
    type PluginUiInputTypeProjection,
    type PluginUiAtmospherePictureProjection,
    type PluginUiThemeProjection,
    type PluginUiSoundProjection,
    type PluginUiRegistrySourceProjection,
    type PluginUiSubjectKindProjection,
    type PluginUiStoreKindProjection,
    type PluginUiBackupDestinationProjection,
    type PluginUiMachineRecipeProjection,
    type PluginUiMachineSetupPresetProjection,
    type PluginUiNotificationCategoryProjection,
    type PluginUiSkillProjection,
    type PluginUiListExtensionProjection,
} from './projection';
import { arePluginMachineExecutionOriginsEqual, getPluginMachineExecutionOriginRef, type PluginMachineExecutionOriginV1 } from '@happier-dev/protocol/machines/administration/pluginMachineExecutionOriginV1';
import type { PluginProjectionInstalledPackageV2 } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { digestPluginMachineUiArtifactSetV1, type PluginMachineMaterializationV1 } from '@happier-dev/protocol/plugins/availability/v1';
import type { MachineAdministrationTargetV1 } from '@happier-dev/protocol/account/settings/machineAdministrationSelectionsV1';
import { readPluginUiArtifactGraph } from './artifactIdentityRead';
import { projectPluginDeclarativeModelComparisonV1, type PluginDeclarativeProjectedModelV1 } from '@happier-dev/protocol/plugins/contributions/ui/declarativeProjectedModelV1';
import type { PluginUiProjectionPhase } from './usePluginUiProjectionCurrentness';
import { composePluginMachineExecutionOriginV1 } from '@/sync/domains/machines/administration/pluginExecutionOrigin';
import { resolveFleetSupplyAgreement } from '@/sync/domains/machines/administration/fleetUnion';
import { createUnionSupplyPublisher, type UnionSupplyFacts } from './unionSupplies';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { collectPluginUnionChanges, unionMemberKey } from './projectionUnionChanges';
import { derivePluginUiExecutionOriginCandidateFacts, type PluginUiExecutionOriginCandidateFacts } from './projectionUnionCandidates';
export type { PluginUiExecutionOriginCandidateFacts } from './projectionUnionCandidates';
import { DECLARATION_MAP_KEYS, UNION_MAP_KEYS, pluginSliceKeys, prepareProjectionPluginIndex, prepareSinglePluginSlice,
    publishOwnedProjectionPluginIndex,
    publishProjectionPluginIndex, publishProjectionWithInstalledPackages, readPublishedInstalledProjectionDeclaration, readPublishedProjectionPluginIndex,
    type PublishedProjectionPluginIndex, type UnionMapKey } from './projectionUnionIndex';
import {
    hasCurrentPluginUiProjectionOccurrence as entryHasCurrentOccurrence,
    readPluginUiProjectionEntryOrPackageExecutionOrigin,
    publishPluginUiContributionSupplies,
    readPluginUiAccountExecutableOrigin,
    readPluginUiContributionMachineId,
    readPluginUiContributionOrigin,
    readPluginUiContributionSupplies,
    readPluginUiProjectionEntryExecutionOrigin,
    retainPluginUiProjectionValue,
    type PluginUiContributionOriginV1,
    type PluginUiContributionSupplyV1,
} from './projectionOrigins';

export {
    PLUGIN_UI_CONTRIBUTION_ORIGIN_KEY,
    preparePluginUiProjectionOrigins,
    readPluginUiContributionMachineId,
    readPluginUiContributionOrigin,
    readPluginUiContributionSupplies,
    readPluginUiProjectionEntryExecutionOrigin,
    type PluginUiContributionOriginV1,
    type PluginUiContributionSupplyV1,
} from './projectionOrigins';

type UnknownRecord = Readonly<Record<string, unknown>>;

/**
 * Capture execution from an already-selected publication, not its descriptive
 * representative. Account custody and a renderer's optional Machine supply are
 * independent; this conversion never selects a candidate or changes the catalog.
 */
export function resolvePluginUiExecutionDeclaration<T extends UnknownRecord & Readonly<{ id: string; pluginId: string }>>(
    declaration: T,
    input: Readonly<{ current?: T | null; machineResource?: PluginUiResourceProjection | null }> = {},
): T | null {
    const current = input.current === undefined ? declaration : input.current;
    if (!current || current.pluginId !== declaration.pluginId || current.id !== declaration.id) return null;
    if (input.machineResource) {
        const resource = input.machineResource;
        if (resource.pluginId !== declaration.pluginId || resource.execution?.target === 'account') return null;
        const supplies = readPluginUiContributionSupplies(current);
        // Direct Session/Project projections retain their incumbent scoped
        // admission. Union rows instead require the exact selected Resource.
        if (supplies.length === 0) return Object.hasOwn(current, 'hostSupplies') ? null : current;
        const origin = readPluginUiProjectionEntryExecutionOrigin(resource);
        const bound = readPluginUiContributionOrigin(current);
        // A selected placement already owns authority; a Resource cannot
        // replace it with a sibling supplier. Scoped Resource rows can
        // omit their redundant stamps, but any stamps present must agree.
        if (bound) return bound.executionOrigin && bound.phase === 'current' && bound.interactionEnabled
            && typeof current.occurrenceId === 'string'
            && (resource.occurrenceId === undefined || current.occurrenceId === resource.occurrenceId)
            && (!origin || arePluginMachineExecutionOriginsEqual(bound.executionOrigin, origin)) ? current : null;
        if (!origin || !resource.occurrenceId) return null;
        const selected = supplies.find(supply => supply.executionOrigin
            && arePluginMachineExecutionOriginsEqual(supply.executionOrigin, origin)
            && supply.occurrenceId === resource.occurrenceId);
        if (!selected || selected.phase !== 'current' || !selected.interactionEnabled) return null;
        return Object.freeze({ ...current, occurrenceId: selected.occurrenceId,
            executionOrigin: selected.executionOrigin, hostOrigin: selected,
            runtime: Object.freeze({ ...asRecord(current.runtime), resourceCapability: selected.resourceCapability }) });
    }
    const execution = asRecord(declaration.execution);
    const currentExecution = asRecord(current.execution);
    if (execution?.target !== currentExecution?.target) return null;
    const executable = asRecord(execution?.target === 'account' ? execution.account : execution?.target === 'client' ? execution.client : null);
    const currentExecutable = asRecord(currentExecution?.target === 'account' ? currentExecution.account
        : currentExecution?.target === 'client' ? currentExecution.client : null);
    if (executable?.artifactId !== currentExecutable?.artifactId || executable?.exportName !== currentExecutable?.exportName) return null;
    if (execution?.target === 'account') {
        const captured = readPluginUiAccountExecutableOrigin(declaration);
        const selected = readPluginUiAccountExecutableOrigin(current);
        if (captured || selected) {
            if (!selected || captured && (captured.serverId !== selected.serverId || captured.accountId !== selected.accountId
                || captured.custodyId !== selected.custodyId)) return null;
            return current;
        }
        // Machine-hosted Account declarations retain their selected Machine
        // occurrence and origin through the same comparison below.
        if (!readPluginUiContributionMachineId(current)) return null;
    }
    // An occurrence-less union row has not captured an executable yet. Once
    // bound, replacement is a retirement, including source changes in place.
    if (declaration.occurrenceId !== undefined && declaration.occurrenceId !== current.occurrenceId) return null;
    const captured = readPluginUiProjectionEntryExecutionOrigin(declaration);
    const selected = readPluginUiProjectionEntryExecutionOrigin(current);
    if (captured && (!selected || !arePluginMachineExecutionOriginsEqual(captured, selected))) return null;
    return current;
}


export type PluginUiProjectionUnionMember = Readonly<{
    machineId: string;
    serverId: string | null;
    serverIdentityId?: string;
    projection: PluginUiProjectionModel | null;
    phase: PluginUiProjectionPhase;
    unavailableReasonCode?: string;
    interactionEnabled: boolean;
    /** Exact reported content correspondence, separate from runtime authority. */
    materializationsByPluginId?: Readonly<Record<string, PluginMachineMaterializationV1>>;
    /** Exact choices admitted by Administration; omitted means not reported yet. */
    selectableExecutionOrigins?: readonly PluginMachineExecutionOriginV1[];
    /**
     * Plugins this establishing Machine already presents from their read UI slices (a mounted
     * surface's or the Session's). Their entries are current and interactive; every other plugin
     * of the member stays establishing (not loaded, never absent).
     */
    currentPluginIds?: ReadonlySet<string>;
    mountedPresentationPluginIds?: ReadonlySet<string>;
    currentPresentationSections?: readonly AppShellPresentationSection[];
}>;

/** One plugin's phase on a Machine: its read slices make it current before the whole catalogue. */
function readMemberPluginPhase(member: PluginUiProjectionUnionMember, pluginId: string): PluginUiProjectionPhase {
    return member.currentPluginIds?.has(pluginId) || memberHasMountedPresentation(member, pluginId) ? 'current' : member.phase;
}
function isMemberPluginInteractive(member: PluginUiProjectionUnionMember, pluginId: string): boolean {
    return member.currentPluginIds?.has(pluginId) === true || memberHasMountedPresentation(member, pluginId) || member.interactionEnabled;
}

const scopedPresentationSectionsByField = new Map<keyof PluginUiProjectionModel, AppShellPresentationSection[]>();
for (const section of Object.keys(APP_SHELL_PRESENTATION_FIELDS_BY_SECTION) as AppShellPresentationSection[]) {
    for (const field of APP_SHELL_PRESENTATION_FIELDS_BY_SECTION[section]) {
        const sections = scopedPresentationSectionsByField.get(field);
        if (sections) sections.push(section);
        else scopedPresentationSectionsByField.set(field, [section]);
    }
}

function memberHasMountedPresentation(member: PluginUiProjectionUnionMember, pluginId: string, field?: UnionMapKey): boolean {
    return member.mountedPresentationPluginIds?.has(pluginId) === true && (field === undefined
        || scopedPresentationSectionsByField.get(field)?.some(section => PRESENTED_PLUGIN_SLICE_SECTIONS.some(mounted => mounted === section)) === true);
}

function memberHasCurrentField(member: PluginUiProjectionUnionMember, field: UnionMapKey): boolean {
    const sections = member.currentPresentationSections;
    if (!sections) return false;
    return scopedPresentationSectionsByField.get(field)?.some(section => sections.includes(section)) === true;
}

/** Installed release slots bind the graph omitted by portable manifest-only declarations. */
function matchesInstalledArtifactSlot(
    entry: unknown,
    materializations: Readonly<Record<string, PluginMachineMaterializationV1>> | undefined,
): boolean {
    const record = asRecord(entry);
    const pluginId = readString(record?.pluginId);
    const materialization = pluginId ? materializations?.[pluginId] : null;
    if (!record || !materialization?.portableRelease || record.pluginVersion !== materialization.version
        || !readString(record.occurrenceId)) return false;
    const origin = readPluginUiProjectionEntryExecutionOrigin(record);
    if (!origin || !arePluginMachineExecutionOriginsEqual(origin, composePluginMachineExecutionOriginV1(materialization))) return false;
    const graph = readPluginUiArtifactGraph(record.artifactGraph);
    const tier = record.contributionKind === 'reactNativeBundle' ? 'reactNative'
        : record.contributionKind === 'hostedWeb' ? 'hostedWeb' : null;
    if (graph === null || graph.tier !== tier) return false;
    const platform = resolvePluginUiClientExecutablePlatform();
    return materialization.uiArtifacts.some(slot => slot.contributionId === record.contributionId
        && slot.artifactId === graph.artifactId && slot.tier === tier && slot.platform === platform
        && slot.artifactDigest === graph.digest && slot.hostUiApiRange === graph.hostUiApiRange);
}

export function mergeInstalledPluginUiProjections(
    installed: readonly PluginUiProjectionModel[],
    runtime: PluginUiProjectionModel | null,
    materializations?: Readonly<Record<string, PluginMachineMaterializationV1>>,
    explicitOrigins?: PluginUiProjectionUnionOriginSelections,
    /** Only a proven complete census can withdraw runtime rows omitted by an installation. */
    completeUiPluginIds?: ReadonlySet<string>,
): PluginUiProjectionModel | null {
    return deriveInstalledPluginUiProjection(installed, runtime, materializations, explicitOrigins, createDeclarationComparisons(), completeUiPluginIds);
}

function hasOwnEntries(map: Readonly<Record<string, unknown>> | undefined | null): boolean {
    if (!map) return false;
    for (const key in map) {
        if (Object.hasOwn(map, key)) return true;
    }
    return false;
}

function assignOwnEntry(target: Record<string, unknown>, key: string, value: unknown): void {
    if (key === '__proto__') Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
    else target[key] = value;
}

function deriveInstalledPluginUiProjection(
    installed: readonly PluginUiProjectionModel[],
    runtime: PluginUiProjectionModel | null,
    materializations: Readonly<Record<string, PluginMachineMaterializationV1>> | undefined,
    explicitOrigins: PluginUiProjectionUnionOriginSelections | undefined,
    comparisons: DeclarationComparisons,
    completeUiPluginIds?: ReadonlySet<string>,
): PluginUiProjectionModel | null {
    if (installed.length === 0) return runtime;
    // A renderer descriptor selects that renderer, not the plugin's entire
    // declaration census. Partial installation metadata retains known rows,
    // but cannot turn an unobserved UI declaration into a withdrawal.
    // Complete installations still retire omitted entries,
    // including renderer-only Machine installations with exact artifact slots.
    const installedPluginIds = new Set<string>();
    const hostBundledPluginIds = new Set<string>();
    for (let i = 0; i < installed.length; i += 1) {
        const model = installed[i]!;
        const packages = model.installedPackagesById;
        if (packages !== EMPTY_PLUGIN_UI_PROJECTION.installedPackagesById) {
            for (const id in packages) {
                if (!Object.hasOwn(packages, id)) continue;
                if (completeUiPluginIds === undefined || completeUiPluginIds.has(id)) {
                    installedPluginIds.add(id);
                }
                const pkg = packages[id]!;
                if (pkg.source.kind === 'bundled' && !pkg.occurrenceId) {
                    hostBundledPluginIds.add(pkg.id);
                }
            }
        }
        for (let d = 0; d < DECLARATION_MAP_KEYS.length; d += 1) {
            const key = DECLARATION_MAP_KEYS[d]!;
            const map = model[key] as Readonly<Record<string, unknown>> | undefined;
            if (!map || map === EMPTY_PLUGIN_UI_PROJECTION[key]) continue;
            for (const entryId in map) {
                if (!Object.hasOwn(map, entryId)) continue;
                const record = asRecord(map[entryId]);
                const id = readString(record?.pluginId);
                if (id && record?.contributionKind !== 'uiRenderer'
                    && (completeUiPluginIds === undefined || completeUiPluginIds.has(id))) {
                    installedPluginIds.add(id);
                }
            }
        }
    }
    const mergeFamily = <K extends UnionMapKey>(
        familyKey: K,
        options?: Readonly<{
            artifactFacts?: boolean;
            hostDeclarations?: boolean;
            uiCensus?: boolean;
        }>,
    ): NonNullable<PluginUiProjectionModel[K]> => {
        const canonicalEmpty = (EMPTY_PLUGIN_UI_PROJECTION[familyKey] ?? EMPTY_UNION_FAMILY_FALLBACK) as NonNullable<PluginUiProjectionModel[K]>;
        const runtimeMap = runtime?.[familyKey] as Readonly<Record<string, unknown>> | undefined;
        const runtimeHasEntries = runtimeMap !== undefined && runtimeMap !== canonicalEmpty && hasOwnEntries(runtimeMap);
        let nonEmptyInstalledCount = 0;
        let singleInstalledMap: Readonly<Record<string, unknown>> | undefined;
        for (let i = 0; i < installed.length; i += 1) {
            const map = installed[i]![familyKey] as Readonly<Record<string, unknown>> | undefined;
            if (map && map !== canonicalEmpty && hasOwnEntries(map)) {
                nonEmptyInstalledCount += 1;
                singleInstalledMap = map;
            }
        }
        if (!runtimeHasEntries) {
            if (nonEmptyInstalledCount === 0) return canonicalEmpty;
            if (nonEmptyInstalledCount === 1 && Object.isFrozen(singleInstalledMap)) {
                return singleInstalledMap as NonNullable<PluginUiProjectionModel[K]>;
            }
        }
        const artifactFacts = options?.artifactFacts;
        const hostDeclarations = options?.hostDeclarations;
        const uiCensus = options?.uiCensus;
        const declared: Record<string, unknown> = {};
        if (nonEmptyInstalledCount > 0) {
            for (let i = 0; i < installed.length; i += 1) {
                const map = installed[i]![familyKey] as Readonly<Record<string, unknown>> | undefined;
                if (!map || map === canonicalEmpty) continue;
                for (const key in map) {
                    if (!Object.hasOwn(map, key)) continue;
                    assignOwnEntry(declared, key, map[key]);
                }
            }
        }
        if (runtimeHasEntries) {
            for (const key in runtimeMap) {
                if (!Object.hasOwn(runtimeMap, key)) continue;
                const entry = runtimeMap[key];
                const declaration = asRecord(declared[key]);
                // Account Actions and their per-Action executable graphs share
                // Availability custody, independently of an optional Machine supplier.
                if (artifactFacts && declaration?.generatedOwnerKind === 'clientContribution'
                    && readPluginUiAccountExecutableOrigin(declaration)) continue;
                const pluginId = readString(asRecord(entry)?.pluginId);
                const selectedOrigin = pluginId ? explicitOrigins?.get(pluginId) : undefined;
                if (pluginId && hostBundledPluginIds.has(pluginId) && selectedOrigin && 'sourceRef' in selectedOrigin
                    && !(hostDeclarations && readPluginUiAccountExecutableOrigin(declaration))
                    && selectedOrigin.sourceRef.sourceCustody.kind === 'development'
                    && readPluginUiContributionSupplies(entry).some(supply => supply.phase === 'current' && supply.interactionEnabled
                        && supply.executionOrigin && arePluginMachineExecutionOriginsEqual(supply.executionOrigin, selectedOrigin))) {
                    // Development renderer bytes are selected independently from
                    // an existing Account destination's requester custody. Only
                    // Machine-owned/new destinations take the runtime declaration.
                    assignOwnEntry(declared, key, entry);
                    continue;
                }
                const executableOwner = asRecord(entry)?.generatedOwnerKind;
                if (artifactFacts && (executableOwner === 'clientContribution' || executableOwner === 'voiceProvider')
                    && declaration?.generatedOwnerKind !== 'renderer') {
                    // Installed declarations retain renderer bytes. Executable graphs
                    // instead accompany the runtime Actions/Voice declarations whose
                    // exact occurrence and origin the executable resolver admits.
                    assignOwnEntry(declared, key, entry);
                    continue;
                }
                // App and Machine update apart, so their copies of a bundled plugin may declare different texts.
                // A page or tile the Machine runs follows that Machine's copy; the App's own could not reach it.
                if (hostDeclarations && declaration && pluginId && hostBundledPluginIds.has(pluginId)
                    && !readPluginUiAccountExecutableOrigin(declaration)
                    && readPluginUiContributionSupplies(entry).some(supply => supply.phase === 'current' && supply.interactionEnabled
                        && supply.executionOrigin && 'sourceRef' in supply.executionOrigin
                        && supply.executionOrigin.sourceRef.sourceCustody.kind === 'bundled_first_party')) {
                    assignOwnEntry(declared, key, entry);
                    continue;
                }
                if (declaration && Array.isArray(declaration.hostSupplies)
                    && (!declaration.occurrenceId || declaration.hostAccountOrigin)) {
                    const livePlacement = asRecord(entry);
                    // Declarative Action bindings are stamped inside the renderer model as well as on
                    // the placement. Take those stamps from the same Machine when authored content agrees.
                    const useLiveDeclarativeRenderer = !declaration.hostAccountOrigin && livePlacement?.occurrenceId
                        && asRecord(declaration.renderer)?.kind === 'declarative'
                        && sameStrictJsonValue(readDeclarationComparisonSnapshot(declaration, comparisons).renderer,
                            readDeclarationComparisonSnapshot(livePlacement, comparisons).renderer, declarationComparisonOptions);
                    assignOwnEntry(declared, key, Object.freeze(Object.assign({}, declared[key], {
                        hostSupplies: readPluginUiContributionSupplies(entry),
                        // Account surfaces retain their own custody; these supplies
                        // are only optional scoped Machine transport. Other bundled
                        // surfaces retain the selected producer's launch identity.
                        ...(!declaration.hostAccountOrigin && (declaration.contributionKind === 'surfacePlacement' || declaration.contributionKind === 'settingsPage')
                            ? {
                                runtime: livePlacement?.runtime ?? declaration.runtime,
                                occurrenceId: livePlacement?.occurrenceId,
                                executionOrigin: livePlacement?.executionOrigin,
                                hostOrigin: livePlacement?.hostOrigin,
                                ...(useLiveDeclarativeRenderer ? { renderer: livePlacement.renderer } : {}),
                            } : {}),
                    })));
                    continue;
                }
                if (!pluginId || ((!uiCensus || !installedPluginIds.has(pluginId)) && !declared[key])
                    || (artifactFacts && matchesInstalledArtifactSlot(entry, materializations))
                    || (declared[key] && sameDeclarationContent(declared[key], entry, comparisons))) {
                    assignOwnEntry(declared, key, entry);
                }
            }
        }
        return Object.freeze(declared) as NonNullable<PluginUiProjectionModel[K]>;
    };
    const mergeSimpleFamily = <K extends UnionMapKey>(
        familyKey: K,
        filter?: (entry: NonNullable<PluginUiProjectionModel[K]>[string]) => boolean,
    ): NonNullable<PluginUiProjectionModel[K]> => {
        const canonicalEmpty = (EMPTY_PLUGIN_UI_PROJECTION[familyKey] ?? EMPTY_UNION_FAMILY_FALLBACK) as NonNullable<PluginUiProjectionModel[K]>;
        const runtimeMap = runtime?.[familyKey] as Readonly<Record<string, unknown>> | undefined;
        const runtimeHasEntries = runtimeMap !== undefined && runtimeMap !== canonicalEmpty && hasOwnEntries(runtimeMap);
        let nonEmptyInstalledCount = 0;
        let singleInstalledMap: Readonly<Record<string, unknown>> | undefined;
        for (let i = 0; i < installed.length; i += 1) {
            const map = installed[i]![familyKey] as Readonly<Record<string, unknown>> | undefined;
            if (map && map !== canonicalEmpty && hasOwnEntries(map)) {
                nonEmptyInstalledCount += 1;
                singleInstalledMap = map;
            }
        }
        if (nonEmptyInstalledCount === 0) {
            if (!runtimeHasEntries) return canonicalEmpty;
            return (Object.isFrozen(runtimeMap) ? runtimeMap : Object.freeze({ ...runtimeMap })) as NonNullable<PluginUiProjectionModel[K]>;
        }
        if (!runtimeHasEntries && nonEmptyInstalledCount === 1 && Object.isFrozen(singleInstalledMap)) {
            if (!filter) return singleInstalledMap as NonNullable<PluginUiProjectionModel[K]>;
            let allMatch = true;
            let anyMatch = false;
            for (const key in singleInstalledMap) {
                if (!Object.hasOwn(singleInstalledMap, key)) continue;
                if (filter(singleInstalledMap[key] as NonNullable<PluginUiProjectionModel[K]>[string])) anyMatch = true;
                else allMatch = false;
            }
            if (!anyMatch) return canonicalEmpty;
            if (allMatch) return singleInstalledMap as NonNullable<PluginUiProjectionModel[K]>;
        }
        const merged: Record<string, unknown> = {};
        if (runtimeHasEntries) {
            for (const key in runtimeMap) {
                if (!Object.hasOwn(runtimeMap, key)) continue;
                assignOwnEntry(merged, key, runtimeMap[key]);
            }
        }
        let hasEntries = runtimeHasEntries;
        for (let i = 0; i < installed.length; i += 1) {
            const map = installed[i]![familyKey] as Readonly<Record<string, unknown>> | undefined;
            if (!map || map === canonicalEmpty) continue;
            for (const key in map) {
                if (!Object.hasOwn(map, key)) continue;
                const entry = map[key] as NonNullable<PluginUiProjectionModel[K]>[string];
                if (filter && !filter(entry)) continue;
                assignOwnEntry(merged, key, entry);
                hasEntries = true;
            }
        }
        return hasEntries ? Object.freeze(merged) as NonNullable<PluginUiProjectionModel[K]> : canonicalEmpty;
    };
    const installedPackagesById = mergeInstalledPackageProjections(installed, runtime);
    const projection = Object.freeze({
        ...(runtime ?? EMPTY_PLUGIN_UI_PROJECTION),
        generation: runtime?.generation ?? null,
        installedPackagesById,
        // Account availability owns portable and client Actions. Only daemon
        // execution needs the selected Machine's declaration and occurrence.
        actionsById: mergeSimpleFamily('actionsById', action => action.execution.target !== 'daemon'),
        // An Account-owned asset (a plugin's translations, its mark) stays while a Machine runs the plugin
        // under an occurrence of its own, unless that Machine supplies the same asset.
        resourcesById: mergeSimpleFamily('resourcesById', resource => resource.execution?.target === 'account'
            || (resource.resourceKind === 'asset' && readPluginUiAccountExecutableOrigin(resource) !== null
                && (resource.occurrenceId === installedPackagesById[resource.pluginId]?.occurrenceId
                    || runtime?.resourcesById[buildQualifiedPluginContributionKey({ pluginId: resource.pluginId, localId: resource.id })] === undefined))),
        connectedAccountDescriptorsById: mergeSimpleFamily('connectedAccountDescriptorsById'),
        accountProviderParsersById: mergeSimpleFamily('accountProviderParsersById'),
        workItemsById: mergeSimpleFamily('workItemsById'),
        dragSourcesById: mergeSimpleFamily('dragSourcesById'),
        dropTargetsById: mergeSimpleFamily('dropTargetsById'),
        translationsByPluginId: mergeFamily('translationsByPluginId', { uiCensus: true }),
        sessionHeaderActionsById: mergeFamily('sessionHeaderActionsById', { uiCensus: true }),
        // Account Availability owns portable providers' custody; other providers
        // retain their Machine runtime's occurrence and origin.
        searchProvidersById: mergeSimpleFamily('searchProvidersById', provider => Boolean(readPluginUiAccountExecutableOrigin(provider))),
        mediaSourcesById: mergeFamily('mediaSourcesById', { uiCensus: true }),
        hostedWebById: mergeFamily('hostedWebById', { artifactFacts: true, uiCensus: true }),
        reactNativeBundlesById: mergeFamily('reactNativeBundlesById', { artifactFacts: true, uiCensus: true }),
        surfacePlacementsById: mergeFamily('surfacePlacementsById', { hostDeclarations: true, uiCensus: true }),
        settingsGroupsById: mergeFamily('settingsGroupsById', { uiCensus: true }),
        settingsPagesById: mergeFamily('settingsPagesById', { hostDeclarations: true, uiCensus: true }),
        // The installed pluginUi census cannot withdraw independent contribution
        // families. Their current daemon projection owns declaration removal.
        composerControlsById: mergeFamily('composerControlsById'),
        composerRegionsById: mergeFamily('composerRegionsById'),
        composerReferencesById: mergeFamily('composerReferencesById'),
        voiceProvidersById: mergeFamily('voiceProvidersById'),
        atmospherePicturesById: mergeFamily('atmospherePicturesById'),
        themesById: mergeFamily('themesById'),
        soundsById: mergeFamily('soundsById'),
        registrySourcesById: mergeFamily('registrySourcesById'),
        subjectKindsById: mergeFamily('subjectKindsById'),
        storeKindsById: mergeFamily('storeKindsById'),
        backupDestinationsById: mergeFamily('backupDestinationsById'),
        machineRecipesById: mergeFamily('machineRecipesById'),
        machineSetupPresetsById: mergeFamily('machineSetupPresetsById'),
        notificationCategoriesById: mergeFamily('notificationCategoriesById'),
        skillsById: mergeFamily('skillsById'),
        listExtensionsById: mergeFamily('listExtensionsById', { uiCensus: true }),
        unknownEntriesById: mergeFamily('unknownEntriesById', { uiCensus: true }),
    });
    return projection;
}

const EMPTY_UNION_FAMILY_FALLBACK: Readonly<Record<string, never>> = Object.freeze({});

function mergeInstalledPackageProjections(installed: readonly PluginUiProjectionModel[], runtime: PluginUiProjectionModel | null) {
    const runtimeMap = runtime?.installedPackagesById;
    const runtimeHas = runtimeMap !== undefined && runtimeMap !== EMPTY_PLUGIN_UI_PROJECTION.installedPackagesById && hasOwnEntries(runtimeMap);
    let nonEmptyInstalled = 0;
    let singleInstalled: PluginUiProjectionModel['installedPackagesById'] | undefined;
    for (let i = 0; i < installed.length; i += 1) {
        const map = installed[i]!.installedPackagesById;
        if (map !== EMPTY_PLUGIN_UI_PROJECTION.installedPackagesById && hasOwnEntries(map)) {
            nonEmptyInstalled += 1;
            singleInstalled = map;
        }
    }
    if (!runtimeHas && nonEmptyInstalled === 0) return EMPTY_PLUGIN_UI_PROJECTION.installedPackagesById;
    if (!runtimeHas && nonEmptyInstalled === 1 && Object.isFrozen(singleInstalled)) return singleInstalled!;
    if (runtimeHas && nonEmptyInstalled === 0 && Object.isFrozen(runtimeMap)) return runtimeMap!;
    const merged: Record<string, PluginUiProjectionModel['installedPackagesById'][string]> = {};
    for (let i = 0; i < installed.length; i += 1) {
        const map = installed[i]!.installedPackagesById;
        if (map === EMPTY_PLUGIN_UI_PROJECTION.installedPackagesById) continue;
        for (const key in map) {
            if (!Object.hasOwn(map, key)) continue;
            assignOwnEntry(merged, key, map[key]);
        }
    }
    if (runtimeHas) {
        for (const key in runtimeMap) {
            if (!Object.hasOwn(runtimeMap, key)) continue;
            assignOwnEntry(merged, key, runtimeMap[key]);
        }
    }
    return Object.freeze(merged);
}

/** Reuse cold presentation within one AppShell publication. Order matters when declarations overlap. */
export function createInstalledPluginUiProjectionDeclarationBatch() {
    const declarationIds = new Map<PluginUiProjectionModel, number>();
    const prepared = new Map<string, { model: PluginUiProjectionModel; index: PublishedProjectionPluginIndex }>();
    return (installed: readonly PluginUiProjectionModel[]): PluginUiProjectionModel | null => {
        const ids: number[] = [];
        for (const installation of installed) {
            const declaration = readPublishedInstalledProjectionDeclaration(installation);
            if (!declaration) return null;
            let id = declarationIds.get(declaration);
            if (id === undefined) {
                id = declarationIds.size;
                declarationIds.set(declaration, id);
            }
            ids.push(id);
        }
        const key = ids.join(',');
        const held = prepared.get(key);
        if (held) {
            // Only package facts differ. Currentness and supply continue to
            // bind to this Machine's exact installation and its own report.
            const model = Object.freeze({ ...held.model, installedPackagesById: mergeInstalledPackageProjections(installed, null) });
            return publishProjectionWithInstalledPackages(model, held.index);
        }
        const model = deriveInstalledPluginUiProjection(installed, null, undefined, undefined, createDeclarationComparisons());
        if (!model) return null;
        const declarations = Object.freeze({ ...model, installedPackagesById: EMPTY_PLUGIN_UI_PROJECTION.installedPackagesById });
        const index = prepareProjectionPluginIndex(declarations);
        prepared.set(key, { model: declarations, index });
        return publishProjectionWithInstalledPackages(model, index);
    };
}

/**
 * The canonical Administration decision for each plugin that may contribute to
 * the app scope. Selection binds effects only; its absence cannot remove
 * an installed declaration from the Account catalog.
 */
export type PluginUiProjectionUnionOriginSelections = ReadonlyMap<
    string,
    PluginMachineExecutionOriginV1
>;

/** Selection meaning, not a reporter's map wrapper, invalidates composition. */
export function arePluginExecutionOriginSelectionsEquivalent(
    left: PluginUiProjectionUnionOriginSelections | undefined,
    right: PluginUiProjectionUnionOriginSelections | undefined,
): boolean {
    if (left === right) return true;
    if ((left?.size ?? 0) !== (right?.size ?? 0)) return false;
    for (const [pluginId, origin] of left ?? []) {
        const other = right?.get(pluginId);
        if (!other || !arePluginMachineExecutionOriginsEqual(origin, other)) return false;
    }
    return true;
}

export type PluginUiProjectionUnion = Readonly<{
    pluginUiProjection: PluginUiProjectionModel | null;
    /** Canonical state for app consumers without a contribution-specific origin. */
    phase: PluginUiProjectionPhase;
    unavailableReasonCode?: string;
    /** Missing destinations remain unresolved while an eligible origin is pending. */
    hasEstablishingMembers: boolean;
    /**
     * Coarse roll-up across current contributors. The per-contribution
     * origin is still the authority for an actual mount; this value reaches
     * only consumers that have no contribution in hand.
     */
    interactionEnabled: boolean;
    /**
     * The union's machine, and only when the union HAS one: a single eligible
     * member. With zero or several members there is no single app machine and
     * this is `null` — the honest answer. It is never inferred from `activeAt`.
     */
    machineId: string | null;
    serverId: string | null;
    /**
     * Pending Machines per plugin: trusted installations whose first projection read has not answered.
     * A union fact, not declaration content: a Machine entering or leaving this set must not
     * republish the declaration model every catalog consumer reads (P03-RECONNECT-RETURN).
     */
    establishingExecutionTargetsByPluginId?: EstablishingTargetsByPluginId;
}>;

export const EMPTY_PLUGIN_UI_PROJECTION_UNION: PluginUiProjectionUnion = Object.freeze({
    pluginUiProjection: null,
    phase: 'unavailable',
    hasEstablishingMembers: false,
    interactionEnabled: false,
    machineId: null,
    serverId: null,
});

/** Account declarations are independently current; Machine rows retain their own stamped origins. */
export function projectPluginUiProjectionAvailability(
    runtime: Pick<PluginUiProjectionUnion, 'phase' | 'interactionEnabled' | 'unavailableReasonCode'>,
    accountUiProjection: PluginUiProjectionModel | null,
): Pick<PluginUiProjectionUnion, 'phase' | 'interactionEnabled' | 'unavailableReasonCode'> {
    return accountUiProjection
        ? { phase: 'current', interactionEnabled: true, unavailableReasonCode: undefined }
        : runtime;
}

/** One Account/target publisher owns only its current immutable source inputs. */
export function createPluginUiProjectionUnionPublication() {
    let members: readonly PluginUiProjectionUnionMember[] | null = null;
    let publishedMembers: readonly PluginUiProjectionUnionMember[] | null = null;
    let publishedSelections: PluginUiProjectionUnionOriginSelections | undefined;
    let selections: PluginUiProjectionUnionOriginSelections | undefined;
    let comparisons = createDeclarationComparisons();
    let source: UnionPublicationSource | null = null;
    let snapshot = EMPTY_PLUGIN_UI_PROJECTION_UNION;
    return {
        getSnapshot: (): PluginUiProjectionUnion => snapshot,
        // Inputs are immutable producer publications; changed selections publish a new Map.
        publish(nextMembers: readonly PluginUiProjectionUnionMember[], nextSelections?: PluginUiProjectionUnionOriginSelections): PluginUiProjectionUnion {
            if (publishedMembers === nextMembers && publishedSelections === nextSelections) return snapshot;
            if (members && source) {
                const currentSource = source;
                const sameMembers = arePluginUiProjectionUnionMembersEquivalentForPlugins(members, nextMembers, true);
                // Declaration comparisons read only models and materializations;
                // a currentness-only report keeps every one of those inputs.
                const sameDeclarationInputs = members.length === nextMembers.length && nextMembers.every((member, index) => {
                    const before = members![index]!;
                    return member === before || (member.projection === before.projection
                        && member.materializationsByPluginId === before.materializationsByPluginId);
                });
                if (!sameMembers && !sameDeclarationInputs) {
                    comparisons = retainDeclarationComparisons(nextMembers.flatMap(member => member.projection ? [member.projection] : []), comparisons,
                        nextMembers.flatMap(member => member.materializationsByPluginId ? Object.values(member.materializationsByPluginId) : []));
                }
                const nextSource = sameMembers ? source
                    : prepareUnionPublicationSource(nextMembers, snapshot.pluginUiProjection, comparisons, source, members);
                const changed = new Set<string>();
                for (const id of new Set([...source.pluginIds, ...nextSource.pluginIds])) {
                    const before = selections?.get(id);
                    const after = nextSelections?.get(id);
                    if (!sameMembers && nextSource.changedPluginIds.has(id)) changed.add(id);
                    else if (before !== after && (!before || !after || !arePluginMachineExecutionOriginsEqual(before, after))) changed.add(id);
                    else if (nextSource.conflictSensitivePluginIds.has(id)
                        && !(after && nextSource.declaredOrigins.get(id)?.some(origin => arePluginMachineExecutionOriginsEqual(origin, after)))
                        && !members.every((member, index) => {
                            const next = nextMembers[index];
                            if (!next) return false;
                            if (member.selectableExecutionOrigins === next.selectableExecutionOrigins) return true;
                            return memberHasSelectableDeclaration(member, id, member.projection ? currentSource.slices.get(member.projection)?.get(id) ?? null : null)
                                === memberHasSelectableDeclaration(next, id, next.projection ? nextSource.slices.get(next.projection)?.get(id) ?? null : null);
                        })) changed.add(id);
                }
                if (changed.size > 0 || !sameMembers) snapshot = publishPluginUnionChanges(snapshot, nextMembers,
                    nextSelections ?? new Map(), nextSource, changed, comparisons, source);
                source = refreshUnionDeclaredOrigins(nextSource, snapshot.pluginUiProjection, changed);
                members = [...nextMembers];
                selections = nextSelections ? new Map(nextSelections) : undefined;
                publishedMembers = nextMembers;
                publishedSelections = nextSelections;
                return snapshot;
            }
            comparisons = retainDeclarationComparisons(nextMembers.flatMap(member => member.projection ? [member.projection] : []), comparisons);
            const previousProjection = snapshot.pluginUiProjection;
            const previousIndex = readPublishedProjectionPluginIndex(previousProjection);
            source = prepareUnionPublicationSource(nextMembers, previousProjection, comparisons, source);
            snapshot = retainPluginUiProjectionValue(snapshot, derivePluginUiProjectionUnion(nextMembers, nextSelections ?? new Map(), comparisons,
                new Map(source.supplyFacts.map(({ member, facts }) => [member, { facts }])))) as PluginUiProjectionUnion;
            if (snapshot.pluginUiProjection) {
                const model = publishProjectionPluginIndex(snapshot.pluginUiProjection,
                    prepareProjectionPluginIndex(snapshot.pluginUiProjection, previousIndex, previousProjection));
                if (model !== snapshot.pluginUiProjection) snapshot = Object.freeze({ ...snapshot, pluginUiProjection: model });
            }
            source = refreshUnionDeclaredOrigins(source, snapshot.pluginUiProjection, source.pluginIds);
            members = [...nextMembers];
            selections = nextSelections ? new Map(nextSelections) : undefined;
            publishedMembers = nextMembers;
            publishedSelections = nextSelections;
            return snapshot;
        },
    };
}

/** The exact fleet-agreement input, not the report's origin-list representation. */
function memberHasSelectableDeclaration(
    member: PluginUiProjectionUnionMember,
    pluginId: string,
    projection = member.projection,
): boolean {
    if (!projection || readMemberPluginPhase(member, pluginId) !== 'current' || !isMemberPluginInteractive(member, pluginId)
        || !member.selectableExecutionOrigins?.length) return false;
    const selectableByPluginId = readSelectableOriginsByPluginId(member.selectableExecutionOrigins);
    const currentMember = { ...member, projection };
    return declarationMaps(projection).some(map => Object.values(map).some(entry => {
        const record = asRecord(entry);
        if (record?.pluginId !== pluginId) return false;
        const origin = resolveMemberEntryExecutionOrigin(currentMember, record);
        // Equal origins name the same plugin; compare only that plugin's selectable origins.
        return origin !== null && (selectableByPluginId.get(getPluginMachineExecutionOriginRef(origin).pluginId) ?? [])
            .some(selectable => arePluginMachineExecutionOriginsEqual(selectable, origin));
    }));
}

/** A Machine's selectable list spans every plugin; index it once per immutable list. */
const selectableOriginsByPluginId = new WeakMap<readonly PluginMachineExecutionOriginV1[], ReadonlyMap<string, readonly PluginMachineExecutionOriginV1[]>>();
function readSelectableOriginsByPluginId(origins: readonly PluginMachineExecutionOriginV1[]): ReadonlyMap<string, readonly PluginMachineExecutionOriginV1[]> {
    let index = selectableOriginsByPluginId.get(origins);
    if (index) return index;
    const grouped = new Map<string, PluginMachineExecutionOriginV1[]>();
    for (const origin of origins) {
        const pluginId = getPluginMachineExecutionOriginRef(origin).pluginId;
        const group = grouped.get(pluginId);
        if (group) group.push(origin); else grouped.set(pluginId, [origin]);
    }
    index = grouped;
    selectableOriginsByPluginId.set(origins, index);
    return index;
}

/** A Machine without a runtime projection contributes no runtime plugin slices. */
const NO_PLUGIN_SLICES: PublishedProjectionPluginIndex = Object.freeze({ slices: Object.freeze(Object.create(null) as Record<string, never>) });

/** Mounted and AppShell compositions have separate, explicitly scoped lifetimes. */
export function createInstalledPluginUiProjectionPublication() {
    let inputs: Readonly<{
        installed: readonly PluginUiProjectionModel[];
        runtime: PluginUiProjectionModel | null;
        materializations: Readonly<Record<string, PluginMachineMaterializationV1>> | undefined;
        selections: PluginUiProjectionUnionOriginSelections | undefined;
        completeUiPluginIds: ReadonlySet<string> | undefined;
    }> | null = null;
    let publishedInputs: Readonly<{
        installed: readonly PluginUiProjectionModel[];
        runtime: PluginUiProjectionModel | null;
        materializations: Readonly<Record<string, PluginMachineMaterializationV1>> | undefined;
        selections: PluginUiProjectionUnionOriginSelections | undefined;
        completeUiPluginIds: ReadonlySet<string> | undefined;
    }> | null = null;
    let comparisons = createDeclarationComparisons();
    let snapshot: PluginUiProjectionModel | null = null;
    let runtimeIndex: PublishedProjectionPluginIndex | null = null;
    let installedIndexes = new Map<PluginUiProjectionModel, PublishedProjectionPluginIndex>();
    return {
        getSnapshot: (): PluginUiProjectionModel | null => snapshot,
        publish(installed: readonly PluginUiProjectionModel[], runtime: PluginUiProjectionModel | null,
            materializations?: Readonly<Record<string, PluginMachineMaterializationV1>>,
            selections?: PluginUiProjectionUnionOriginSelections,
            completeUiPluginIds?: ReadonlySet<string>,
            prepareColdDeclarations?: ReturnType<typeof createInstalledPluginUiProjectionDeclarationBatch>): PluginUiProjectionModel | null {
            if (publishedInputs && publishedInputs.installed === installed && publishedInputs.runtime === runtime
                && publishedInputs.materializations === materializations && publishedInputs.selections === selections
                && publishedInputs.completeUiPluginIds === completeUiPluginIds) return snapshot;
            if (inputs && inputs.runtime === runtime && arePluginUiMaterializationsEquivalent(inputs.materializations, materializations)
                && installed.length === inputs.installed.length && installed.every((model, index) => model === inputs!.installed[index])
                && arePluginExecutionOriginSelectionsEquivalent(inputs.selections, selections)
                && sameCompleteUiPluginIds(inputs.completeUiPluginIds, completeUiPluginIds)) {
                publishedInputs = { installed, runtime, materializations, selections, completeUiPluginIds };
                return snapshot;
            }
            if (installed.length === 0) {
                snapshot = runtime;
                runtimeIndex = readPublishedProjectionPluginIndex(runtime);
                installedIndexes = new Map();
                comparisons = createDeclarationComparisons();
                inputs = { installed: [], runtime, materializations, selections: selections ? new Map(selections) : undefined,
                    completeUiPluginIds: completeUiPluginIds ? new Set(completeUiPluginIds) : undefined };
                publishedInputs = { installed, runtime, materializations, selections, completeUiPluginIds };
                return snapshot;
            }
            const nextRuntimeIndex = readPublishedProjectionPluginIndex(runtime);
            const previousIndex = readPublishedProjectionPluginIndex(snapshot);
            // The existing comparison owner retains only current inputs.
            // Stable owned plugin slices reuse their prepared record sets;
            // replacing one runtime slice cannot retain its retired rows.
            comparisons = retainDeclarationComparisons([...installed,
                ...(nextRuntimeIndex ? Object.values(nextRuntimeIndex.slices).map(slice => slice.model) : runtime ? [runtime] : [])], comparisons);
            // A runtime slice change or a replaced installation model (one
            // plugin's manifest arriving) re-derives only the plugins it names.
            const sameRuntimeKind = runtime ? Boolean(runtimeIndex && nextRuntimeIndex) : inputs?.runtime === null;
            if (inputs && sameRuntimeKind && previousIndex && installed.length === inputs.installed.length) {
                const previousInputs = inputs;
                const changed = new Set<string>();
                const nextInstalled = new Map<PluginUiProjectionModel, PublishedProjectionPluginIndex>();
                installed.forEach((model, index) => {
                    const before = previousInputs.installed[index]!;
                    const beforeIndex = installedIndexes.get(before) ?? readPublishedProjectionPluginIndex(before) ?? prepareProjectionPluginIndex(before);
                    if (model === before) { nextInstalled.set(model, beforeIndex); return; }
                    const next = nextInstalled.get(model) ?? installedIndexes.get(model) ?? readPublishedProjectionPluginIndex(model)
                        ?? prepareProjectionPluginIndex(model, beforeIndex, before);
                    nextInstalled.set(model, next);
                    for (const id of new Set([...Object.keys(beforeIndex.slices), ...Object.keys(next.slices)])) {
                        if (beforeIndex.slices[id] !== next.slices[id]) changed.add(id);
                    }
                });
                const runtimeSlices = runtime ? nextRuntimeIndex!.slices : NO_PLUGIN_SLICES.slices;
                const previousRuntimeSlices = runtime ? runtimeIndex!.slices : NO_PLUGIN_SLICES.slices;
                const sameInputFacts = arePluginUiMaterializationsEquivalent(previousInputs.materializations, materializations)
                    && arePluginExecutionOriginSelectionsEquivalent(previousInputs.selections, selections)
                    && sameCompleteUiPluginIds(previousInputs.completeUiPluginIds, completeUiPluginIds);
                const ids = runtimeSlices === previousRuntimeSlices && sameInputFacts ? []
                    : new Set([...Object.keys(previousRuntimeSlices), ...Object.keys(runtimeSlices),
                        ...[...nextInstalled.values()].flatMap(index => Object.keys(index.slices))]);
                for (const id of ids) {
                    if (previousRuntimeSlices[id] !== runtimeSlices[id]
                        || !samePluginUiMaterializationFacts(previousInputs.materializations?.[id], materializations?.[id])
                        || !sameOptionalOrigin(previousInputs.selections?.get(id), selections?.get(id))
                        || (previousInputs.completeUiPluginIds === undefined || previousInputs.completeUiPluginIds.has(id))
                            !== (completeUiPluginIds === undefined || completeUiPluginIds.has(id))) changed.add(id);
                }
                installedIndexes = nextInstalled;
                snapshot = publishInstalledPluginChanges(snapshot, installed, installedIndexes, runtime ?? EMPTY_PLUGIN_UI_PROJECTION,
                    runtime ? nextRuntimeIndex! : NO_PLUGIN_SLICES, previousIndex, materializations, selections, changed, comparisons, completeUiPluginIds);
            } else {
                const cold = snapshot === null && runtime === null ? prepareColdDeclarations?.(installed) : null;
                if (cold) snapshot = cold;
                else {
                    const previousSnapshot = snapshot;
                    snapshot = retainPluginUiProjectionValue(snapshot,
                        deriveInstalledPluginUiProjection(installed, runtime, materializations, selections, comparisons, completeUiPluginIds)) as PluginUiProjectionModel | null;
                    if (snapshot) snapshot = publishProjectionPluginIndex(snapshot, prepareProjectionPluginIndex(snapshot, previousIndex, previousSnapshot));
                }
                const nextInstalled = new Map<PluginUiProjectionModel, PublishedProjectionPluginIndex>();
                for (const model of installed) nextInstalled.set(model, installedIndexes.get(model)
                    ?? readPublishedProjectionPluginIndex(model) ?? prepareProjectionPluginIndex(model));
                installedIndexes = nextInstalled;
            }
            runtimeIndex = nextRuntimeIndex;
            inputs = { installed: [...installed], runtime, materializations, selections: selections ? new Map(selections) : undefined,
                completeUiPluginIds: completeUiPluginIds ? new Set(completeUiPluginIds) : undefined };
            publishedInputs = { installed, runtime, materializations, selections, completeUiPluginIds };
            return snapshot;
        },
    };
}

function sameCompleteUiPluginIds(left: ReadonlySet<string> | undefined, right: ReadonlySet<string> | undefined): boolean {
    return left === right || Boolean(left && right && left.size === right.size && [...left].every(id => right.has(id)));
}

function readString(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function sameOptionalOrigin(left: PluginMachineExecutionOriginV1 | undefined, right: PluginMachineExecutionOriginV1 | undefined): boolean {
    return left === right || Boolean(left && right && arePluginMachineExecutionOriginsEqual(left, right));
}

function resolveUnionProjectionPhase(
    members: readonly PluginUiProjectionUnionMember[],
): PluginUiProjectionPhase {
    // Current presentation is not withheld by an unrelated pending origin.
    // Catalog completeness is published separately for missing destinations;
    // executable authority remains stamped on each exact contribution below.
    if (members.some((member) => member.phase === 'current')) return 'current';
    if (members.some((member) => member.phase === 'establishing')) return 'establishing';
    if (members.some((member) => member.phase === 'retainedOffline')) return 'retainedOffline';
    return 'unavailable';
}

function asRecord(value: unknown): UnknownRecord | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as UnknownRecord
        : null;
}

function resolveUnionGeneration(members: readonly (PluginUiProjectionUnionMember & { projection: PluginUiProjectionModel })[]): number | null {
    // Keep an observed source's readiness; the UI has no aggregate registry revision.
    for (const member of members) if (member.projection.generation !== null) return member.projection.generation;
    return null;
}

function selectedOriginOwnsEntry(input: Readonly<{
    selectedOriginsByPluginId: PluginUiProjectionUnionOriginSelections;
    entry: unknown;
    machineId: string;
}>): boolean {
    const pluginId = readString(asRecord(input.entry)?.pluginId);
    if (!pluginId) return false;
    const producerOrigin = readPluginUiProjectionEntryExecutionOrigin(input.entry);
    return selectedOriginOwnsProducer({ ...input, pluginId, producerOrigin });
}

function selectedOriginOwnsProducer(input: Readonly<{
    selectedOriginsByPluginId: PluginUiProjectionUnionOriginSelections;
    pluginId: string;
    producerOrigin: PluginMachineExecutionOriginV1 | null;
    machineId: string;
}>): boolean {
    const { pluginId, producerOrigin } = input;
    const selectedOrigin = input.selectedOriginsByPluginId.get(pluginId);
    return selectedOrigin !== undefined
        && producerOrigin !== null
        && getPluginMachineExecutionOriginRef(selectedOrigin).pluginId === pluginId
        && getPluginMachineExecutionOriginRef(selectedOrigin).machineId === input.machineId
        && getPluginMachineExecutionOriginRef(producerOrigin).machineId === input.machineId
        && arePluginMachineExecutionOriginsEqual(selectedOrigin, producerOrigin);
}

function memberHasAdmittedContribution(
    member: PluginUiProjectionUnionMember,
    selectedOriginsByPluginId: PluginUiProjectionUnionOriginSelections,
    inspectDeclarations = true,
    resourceOrigins?: readonly PluginMachineExecutionOriginV1[],
): boolean {
    const projection = member.projection;
    return projection !== null && ((inspectDeclarations && readModelDeclarationPluginIds(projection).size > 0)
        || (resourceOrigins ? resourceOrigins.some(producerOrigin => selectedOriginOwnsProducer({
            selectedOriginsByPluginId, producerOrigin, machineId: member.machineId,
            pluginId: getPluginMachineExecutionOriginRef(producerOrigin).pluginId,
        })) : Object.values(projection.resourcesById).some(entry => resourceHasCurrentProducerOrigin(projection, entry)
            && selectedOriginOwnsEntry({ entry, machineId: member.machineId, selectedOriginsByPluginId }))));
}

function declarationMaps(model: PluginUiProjectionModel): readonly Readonly<Record<string, unknown>>[] {
    return DECLARATION_MAP_KEYS.map(key => model[key]);
}

type ModelFamilyEntries = { readonly [K in UnionMapKey]: readonly (readonly [string, NonNullable<PluginUiProjectionModel[K]>[string]])[] };
/**
 * A model's family entries and declared plugin ids, derived once per immutable
 * model. A Machine's per-plugin slices keep their identity while only another
 * Machine reports, so the union re-enumerates the reporting Machine alone.
 */
const modelFamilyEntries = new WeakMap<PluginUiProjectionModel, ModelFamilyEntries>();
function readModelFamilies(model: PluginUiProjectionModel): ModelFamilyEntries {
    let families = modelFamilyEntries.get(model);
    if (!families) {
        // Every union key is enumerated from the model's own map, so each entry keeps its family's type.
        const built: Partial<Record<UnionMapKey, readonly (readonly [string, unknown])[]>> = {};
        for (const key of UNION_MAP_KEYS) built[key] = Object.freeze(Object.entries(model[key] ?? {}));
        families = Object.freeze(built) as ModelFamilyEntries;
        modelFamilyEntries.set(model, families);
    }
    return families;
}
const modelDeclarationPluginIds = new WeakMap<PluginUiProjectionModel, ReadonlySet<string>>();
function readModelDeclarationPluginIds(model: PluginUiProjectionModel): ReadonlySet<string> {
    let ids = modelDeclarationPluginIds.get(model);
    if (!ids) {
        const families = readModelFamilies(model);
        ids = new Set(DECLARATION_MAP_KEYS.flatMap(key => families[key]
            .flatMap(([, entry]) => { const id = readString(asRecord(entry)?.pluginId); return id ? [id] : []; })));
        modelDeclarationPluginIds.set(model, ids);
    }
    return ids;
}

function replacePublishedPluginSlices(previous: PublishedProjectionPluginIndex,
    changed: ReadonlyMap<string, PluginUiProjectionModel | null>): PublishedProjectionPluginIndex {
    if (changed.size === 0) return previous;
    const slices = { ...previous.slices };
    for (const [id, sliceModel] of changed) {
        const slice = sliceModel ? prepareSinglePluginSlice(id, sliceModel, previous.slices[id]) : undefined;
        if (slice) assignOwnEntry(slices, id, slice);
        else delete slices[id];
    }
    Object.setPrototypeOf(slices, null);
    return Object.freeze({ slices: Object.freeze(slices) });
}

const UNION_MAP_KEY_SET: ReadonlySet<string> = new Set(UNION_MAP_KEYS);

function areNonUnionModelFieldsUnchanged(
    previous: PluginUiProjectionModel,
    runtime: PluginUiProjectionModel,
): boolean {
    if ((previous.generation === null) !== (runtime.generation === null)) return false;
    const oldRec = asRecord(previous)!;
    const nextRec = asRecord(runtime)!;
    let nextNonUnionCount = 0;
    for (const key in nextRec) {
        if (!Object.hasOwn(nextRec, key) || UNION_MAP_KEY_SET.has(key)) continue;
        nextNonUnionCount += 1;
        if (!Object.hasOwn(oldRec, key)) return false;
        if (key !== 'generation' && oldRec[key] !== nextRec[key]) return false;
    }
    let oldNonUnionCount = 0;
    for (const key in oldRec) {
        if (!Object.hasOwn(oldRec, key) || UNION_MAP_KEY_SET.has(key)) continue;
        oldNonUnionCount += 1;
    }
    return oldNonUnionCount === nextNonUnionCount;
}

/** The existing merge policy runs on changed plugin inputs, never sibling rows. */
function publishInstalledPluginChanges(previous: PluginUiProjectionModel | null,
    installed: readonly PluginUiProjectionModel[], installedIndexes: ReadonlyMap<PluginUiProjectionModel, PublishedProjectionPluginIndex>,
    runtime: PluginUiProjectionModel, runtimeIndex: PublishedProjectionPluginIndex, previousIndex: PublishedProjectionPluginIndex,
    materializations: Readonly<Record<string, PluginMachineMaterializationV1>> | undefined,
    selections: PluginUiProjectionUnionOriginSelections | undefined, changed: ReadonlySet<string>, comparisons: DeclarationComparisons,
    completeUiPluginIds?: ReadonlySet<string>): PluginUiProjectionModel {
    if (changed.size === 0 && previous !== null && areNonUnionModelFieldsUnchanged(previous, runtime)) {
        return previous;
    }
    const replacements = new Map<UnionMapKey, Map<string, unknown>>();
    const removed = new Map<UnionMapKey, Set<string>>();
    const changedModels = new Map<string, PluginUiProjectionModel | null>();
    for (const id of changed) {
        const installedSlices: PluginUiProjectionModel[] = [];
        for (let i = 0; i < installed.length; i += 1) {
            const slice = installedIndexes.get(installed[i]!)?.slices[id];
            if (slice) installedSlices.push(slice.model);
        }
        const runtimeSlice = runtimeIndex.slices[id]?.model ?? null;
        const derived = deriveInstalledPluginUiProjection(installedSlices, runtimeSlice,
            materializations?.[id] ? { [id]: materializations[id]! } : undefined, selections, comparisons, completeUiPluginIds);
        const sliceInputs: (PluginUiProjectionModel | null | undefined)[] = [previousIndex.slices[id]?.model, runtimeSlice];
        for (let i = 0; i < installedSlices.length; i += 1) sliceInputs.push(installedSlices[i]);
        const keys = pluginSliceKeys(sliceInputs);
        const retained = retainPluginUnionSlice(previous, derived, keys);
        if (derived) {
            if (retained.size === 0) {
                changedModels.set(id, derived);
            } else {
                const patched: Record<string, unknown> = { ...derived };
                for (const [key, map] of retained) patched[key] = map;
                changedModels.set(id, Object.freeze(patched) as PluginUiProjectionModel);
            }
        } else {
            changedModels.set(id, null);
        }
        for (const [key, entryIds] of keys) {
            let updates = replacements.get(key);
            if (!updates) { updates = new Map<string, unknown>(); replacements.set(key, updates); }
            let removals = removed.get(key);
            if (!removals) { removals = new Set<string>(); removed.set(key, removals); }
            const map = retained.get(key);
            for (const entryId of entryIds) {
                removals.add(entryId);
                if (map && Object.hasOwn(map, entryId)) updates.set(entryId, map[entryId]);
            }
        }
    }
    const maps: Partial<Record<UnionMapKey, Readonly<Record<string, unknown>>>> = {};
    let anyFamilyChanged = false;
    for (let i = 0; i < UNION_MAP_KEYS.length; i += 1) {
        const key = UNION_MAP_KEYS[i]!;
        const old = (previous?.[key] ?? EMPTY_PLUGIN_UI_PROJECTION[key] ?? EMPTY_UNION_FAMILY_FALLBACK) as Readonly<Record<string, unknown>>;
        const removals = removed.get(key);
        if (!removals || removals.size === 0) {
            maps[key] = old;
            continue;
        }
        const updates = replacements.get(key);
        let unchanged = true;
        for (const id of removals) {
            const hasUpdate = updates?.has(id) ?? false;
            if (Object.hasOwn(old, id) !== hasUpdate || (hasUpdate && old[id] !== updates!.get(id))) {
                unchanged = false;
                break;
            }
        }
        if (unchanged) {
            maps[key] = old;
            continue;
        }
        anyFamilyChanged = true;
        const map: Record<string, unknown> = { ...old };
        for (const id of removals) delete map[id];
        if (updates) {
            for (const [id, value] of updates) assignOwnEntry(map, id, value);
        }
        if (key === 'atmospherePicturesById') {
            const order = new Set<string>();
            for (let j = 0; j < installed.length; j += 1) {
                for (const id in installed[j]!.atmospherePicturesById) {
                    if (Object.hasOwn(installed[j]!.atmospherePicturesById, id)) order.add(id);
                }
            }
            for (const id in runtime.atmospherePicturesById) {
                if (Object.hasOwn(runtime.atmospherePicturesById, id)) order.add(id);
            }
            const ordered: Record<string, unknown> = {};
            for (const id of order) {
                if (Object.hasOwn(map, id)) assignOwnEntry(ordered, id, map[id]);
            }
            maps[key] = Object.freeze(ordered);
        } else {
            maps[key] = Object.freeze(map);
        }
    }
    if (!anyFamilyChanged && previous !== null && areNonUnionModelFieldsUnchanged(previous, runtime)) {
        return previous;
    }
    const model = { ...runtime, ...maps, generation: runtime.generation } as PluginUiProjectionModel;
    return publishOwnedProjectionPluginIndex(model, replacePublishedPluginSlices(previousIndex, changedModels));
}

export type UnionSourceModelIndex = Readonly<{
    publicationIndex: PublishedProjectionPluginIndex;
    declarationComparison: ProjectionDeclarationComparison;
    slices: ReadonlyMap<string, PluginUiProjectionModel>;
    keysByPlugin: ReadonlyMap<string, ReadonlyMap<UnionMapKey, ReadonlySet<string>>>;
    hasDeclarations: boolean;
    resourceOrigins: readonly PluginMachineExecutionOriginV1[];
}>;
type UnionPublicationSource = Readonly<{
    changedPluginIds: ReadonlySet<string>;
    /** Validated descriptive carriers live only with these exact current inputs. */
    supplyFacts: readonly Readonly<{ member: PluginUiProjectionUnionMember; facts: Map<UnknownRecord, PluginUiContributionSupplyV1> }>[];
    supplyFactsByMember: ReadonlyMap<string, UnionPublicationSource['supplyFacts'][number]>;
    modelIndexes: ReadonlyMap<PluginUiProjectionModel, UnionSourceModelIndex>;
    slices: ReadonlyMap<PluginUiProjectionModel, ReadonlyMap<string, PluginUiProjectionModel>>;
    pluginIds: ReadonlySet<string>;
    conflictSensitivePluginIds: ReadonlySet<string>;
    hasDeclarations: ReadonlyMap<PluginUiProjectionModel, boolean>;
    keysByPlugin: ReadonlyMap<string, ReadonlyMap<UnionMapKey, ReadonlySet<string>>>;
    sourceKeyIndexes: ReadonlySet<UnionSourceModelIndex['keysByPlugin']>;
    keyCountsByPlugin: ReadonlyMap<string, ReadonlyMap<UnionMapKey, ReadonlyMap<string, number>>>;
    declaredOrigins: ReadonlyMap<string, readonly PluginMachineExecutionOriginV1[]>;
    /** A member's picture order is its dictionary's insertion order; ordinals are derived only while sorting. */
    pictureSources: readonly Readonly<{ machineId: string; serverKey: string; pictures: PluginUiProjectionModel['atmospherePicturesById'] }>[];
}>;

/** Membership changes touch only added/removed source keys, never stable suppliers' rows. */
function prepareUnionContributionKeys(modelIndexes: ReadonlyMap<PluginUiProjectionModel, UnionSourceModelIndex>, previous: UnionPublicationSource | null) {
    const sourceKeyIndexes = new Set([...modelIndexes.values()].map(index => index.keysByPlugin));
    const deltas = new Map<string, Map<UnionMapKey, Map<string, number>>>();
    const accumulate = (index: UnionSourceModelIndex['keysByPlugin'], direction: number) => {
        for (const [pluginId, maps] of index) {
            let families = deltas.get(pluginId);
            if (!families) { families = new Map(); deltas.set(pluginId, families); }
            for (const [key, ids] of maps) {
                let counts = families.get(key);
                if (!counts) { counts = new Map(); families.set(key, counts); }
                for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + direction);
            }
        }
    };
    for (const index of previous?.sourceKeyIndexes ?? []) if (!sourceKeyIndexes.has(index)) accumulate(index, -1);
    for (const index of sourceKeyIndexes) if (!previous?.sourceKeyIndexes.has(index)) accumulate(index, 1);
    if (previous && deltas.size === 0) return { sourceKeyIndexes, keyCountsByPlugin: previous.keyCountsByPlugin,
        keysByPlugin: previous.keysByPlugin, pluginIds: previous.pluginIds };
    const keyCountsByPlugin = new Map(previous?.keyCountsByPlugin);
    const keysByPlugin = new Map(previous?.keysByPlugin);
    const pluginIds = new Set(previous?.pluginIds);
    for (const [pluginId, families] of deltas) {
        const countsByFamily = new Map(keyCountsByPlugin.get(pluginId));
        const keysByFamily = new Map(keysByPlugin.get(pluginId));
        for (const [key, changes] of families) {
            const counts = new Map(countsByFamily.get(key));
            let keys: Set<string> | undefined;
            for (const [id, delta] of changes) {
                if (delta === 0) continue;
                const before = counts.get(id) ?? 0;
                const after = before + delta;
                if (after > 0) counts.set(id, after);
                else counts.delete(id);
                if ((before > 0) !== (after > 0)) {
                    keys ??= new Set(keysByFamily.get(key));
                    if (after > 0) keys.add(id);
                    else keys.delete(id);
                }
            }
            if (counts.size > 0) countsByFamily.set(key, counts);
            else countsByFamily.delete(key);
            if (keys) {
                if (keys.size > 0) keysByFamily.set(key, keys);
                else keysByFamily.delete(key);
            }
        }
        if (countsByFamily.size > 0) keyCountsByPlugin.set(pluginId, countsByFamily);
        else keyCountsByPlugin.delete(pluginId);
        if (keysByFamily.size > 0) keysByPlugin.set(pluginId, keysByFamily);
        else keysByPlugin.delete(pluginId);
        if ([...keysByFamily].some(([key, ids]) => key !== 'installedPackagesById' && ids.size > 0)) pluginIds.add(pluginId);
        else pluginIds.delete(pluginId);
    }
    return { sourceKeyIndexes, keyCountsByPlugin, keysByPlugin, pluginIds };
}

function refreshUnionDeclaredOrigins(source: UnionPublicationSource, published: PluginUiProjectionModel | null,
    changed: ReadonlySet<string>): UnionPublicationSource {
    if (changed.size === 0) return source;
    const declaredOrigins = new Map(source.declaredOrigins);
    for (const id of changed) declaredOrigins.set(id, readPublishedPluginOrigins(source.keysByPlugin.get(id), published));
    return { ...source, declaredOrigins };
}

function readPublishedPluginOrigins(keys: ReadonlyMap<UnionMapKey, ReadonlySet<string>> | undefined,
    published: PluginUiProjectionModel | null): readonly PluginMachineExecutionOriginV1[] {
    const origins: PluginMachineExecutionOriginV1[] = [];
    // Equal origins name the same Machine; compare only within that Machine's group.
    const byMachine = new Map<string, PluginMachineExecutionOriginV1[]>();
    for (const key of DECLARATION_MAP_KEYS) for (const entryId of keys?.get(key) ?? []) {
        for (const supply of readPluginUiContributionSupplies(published?.[key][entryId])) {
            const origin = supply.executionOrigin;
            if (!origin || getPluginMachineExecutionOriginRef(origin).machineId !== supply.machineId) continue;
            const group = byMachine.get(supply.machineId);
            if (group?.some(previous => previous === origin || arePluginMachineExecutionOriginsEqual(previous, origin))) continue;
            if (group) group.push(origin); else byMachine.set(supply.machineId, [origin]);
            origins.push(origin);
        }
    }
    return origins;
}

/** Prepare only current source rows, before any controller selection feedback. */
function prepareUnionPublicationSource(members: readonly PluginUiProjectionUnionMember[], published: PluginUiProjectionModel | null,
    comparisons: DeclarationComparisons, previous: UnionPublicationSource | null,
    previousMembers: readonly PluginUiProjectionUnionMember[] = []): UnionPublicationSource {
    const supplyFacts = members.map(member => {
        const old = previous?.supplyFactsByMember.get(unionMemberKey(member));
        return old && samePluginUiProjectionUnionMemberInputs(old.member, member, true) ? old
            : { member, facts: new Map<UnknownRecord, PluginUiContributionSupplyV1>() };
    });
    const supplyFactsByMember = new Map(supplyFacts.map(facts => [unionMemberKey(facts.member), facts]));
    const previousMembersByKey = new Map(previousMembers.map(member => [unionMemberKey(member), member]));
    const modelIndexes = new Map<PluginUiProjectionModel, UnionSourceModelIndex>();
    const slices = new Map<PluginUiProjectionModel, ReadonlyMap<string, PluginUiProjectionModel>>();
    const hasDeclarations = new Map<PluginUiProjectionModel, boolean>();
    const sortedMembers = [...members].sort((left, right) => compareCodeUnits(left.machineId, right.machineId)
        || compareCodeUnits(left.serverIdentityId ?? left.serverId ?? '', right.serverIdentityId ?? right.serverId ?? ''));
    // Make every reusable current dictionary visible before normalizing any
    // new one. A new source may converge on a later member's existing content.
    for (const member of sortedMembers) {
        const model = member.projection;
        if (!model) continue;
        const before = previousMembersByKey.get(unionMemberKey(member));
        const index = previous?.modelIndexes.get(model)
            ?? (before?.projection ? previous?.modelIndexes.get(before.projection) : undefined);
        if (index && (previous?.modelIndexes.has(model)
            || (before?.projection && UNION_MAP_KEYS.every(key => before.projection![key] === model[key])))) {
            comparisons.projections.set(model, index.declarationComparison);
            // A changed source can converge on this retained declaration. Its
            // families must participate in the current publication's interning.
            for (const [pluginId, families] of index.declarationComparison.familiesByPluginId) {
                registerCanonicalComparisonFamilies(comparisons.canonicalFamiliesByPluginId, pluginId, families);
            }
        }
    }
    for (const member of sortedMembers) {
        const model = member.projection;
        if (!model || slices.has(model)) continue;
        const previousMember = previousMembersByKey.get(unionMemberKey(member));
        const preceding = previous?.modelIndexes.get(model)
            ?? (previousMember?.projection ? previous?.modelIndexes.get(previousMember.projection) : undefined);
        if (preceding && previous?.modelIndexes.has(model)) {
            // A retained comparison owner already holds this model and its slices.
            if (!comparisons.registeredSlices.has(model)) {
                comparisons.projections.set(model, preceding.declarationComparison);
                for (const slice of preceding.slices.values()) comparisons.projections.set(slice, preceding.declarationComparison);
                comparisons.registeredSlices.add(model);
            }
            modelIndexes.set(model, preceding);
            slices.set(model, preceding.slices);
            hasDeclarations.set(model, preceding.hasDeclarations);
            continue;
        }
        const sameDictionaries = previousMember?.projection && UNION_MAP_KEYS.every(key => previousMember.projection![key] === model[key]);
        const publicationIndex = readPublishedProjectionPluginIndex(model)
            ?? (sameDictionaries && preceding ? preceding.publicationIndex
                : prepareProjectionPluginIndex(model, preceding?.publicationIndex, previousMember?.projection));
        const modelSlices = new Map(Object.entries(publicationIndex.slices).map(([id, slice]) => {
            const old = preceding?.slices.get(id);
            return [id, old && preceding?.publicationIndex.slices[id] === slice && (old.generation === null) === (model.generation === null)
                && old.diagnostics === model.diagnostics ? old
                : Object.freeze({ ...slice.model, generation: model.generation, diagnostics: model.diagnostics })] as const;
        }));
        // Currentness roots and their plugin slices are wrappers around the
        // same immutable declaration dictionaries. Rebind this owner's existing
        // comparison facts instead of reconstructing portable JSON families.
        const declarationComparison = sameDictionaries && preceding ? preceding.declarationComparison
            : readProjectionDeclarationComparison(model, comparisons);
        comparisons.projections.set(model, declarationComparison);
        for (const slice of modelSlices.values()) comparisons.projections.set(slice, declarationComparison);
        comparisons.registeredSlices.add(model);
        const modelPluginKeys = publicationIndex === preceding?.publicationIndex ? preceding.keysByPlugin
            : new Map([...modelSlices].map(([id, slice]) => [id,
                preceding?.publicationIndex.slices[id] === publicationIndex.slices[id]
                    ? preceding.keysByPlugin.get(id)! : pluginSliceKeys([slice])]));
        const declarations = [...modelPluginKeys.values()].some(keys => DECLARATION_MAP_KEYS.some(key => (keys.get(key)?.size ?? 0) > 0));
        slices.set(model, modelSlices);
        hasDeclarations.set(model, declarations);
        const resourceOrigins: PluginMachineExecutionOriginV1[] = [];
        if (!sameDictionaries || !preceding) {
            const originsByMachine = new Map<string, PluginMachineExecutionOriginV1[]>();
            for (const entry of Object.values(model.resourcesById)) {
                const origin = readCurrentResourceProducerOrigin(model, entry);
                if (!origin) continue;
                const machineId = getPluginMachineExecutionOriginRef(origin).machineId;
                const group = originsByMachine.get(machineId);
                if (group?.some(previous => previous === origin || arePluginMachineExecutionOriginsEqual(previous, origin))) continue;
                if (group) group.push(origin); else originsByMachine.set(machineId, [origin]);
                resourceOrigins.push(origin);
            }
        }
        modelIndexes.set(model, { publicationIndex, declarationComparison, slices: modelSlices, keysByPlugin: modelPluginKeys, hasDeclarations: declarations,
            resourceOrigins: sameDictionaries && preceding ? preceding.resourceOrigins : Object.freeze(resourceOrigins) });
    }
    const contributionKeys = prepareUnionContributionKeys(modelIndexes, previous);
    const { keysByPlugin, pluginIds } = contributionKeys;
    const conflictSensitivePluginIds = new Set<string>();
    const declaredOrigins = new Map<string, readonly PluginMachineExecutionOriginV1[]>();
    const changes = collectPluginUnionChanges(previousMembers, members, previous?.modelIndexes, modelIndexes,
        (member, pluginId) => memberHasActivationRefusal(member, pluginId, member.currentPresentationSections !== undefined));
    for (const id of pluginIds) {
        if (previous && !changes.declarations.has(id)) {
            if (previous.conflictSensitivePluginIds.has(id)) conflictSensitivePluginIds.add(id);
            declaredOrigins.set(id, previous.declaredOrigins.get(id) ?? []);
            continue;
        }
        const supplying = members.filter((member): member is PluginUiProjectionUnionMember & { projection: PluginUiProjectionModel } => (
            member.projection !== null && slices.get(member.projection)?.has(id) === true
        ));
        const first = supplying[0];
        if (first && DECLARATION_MAP_KEYS.some(key => (keysByPlugin.get(id)?.get(key)?.size ?? 0) > 0)
            && supplying.slice(1).some(member => !samePluginDeclarationContent(first, member, id, comparisons))) conflictSensitivePluginIds.add(id);
        declaredOrigins.set(id, readPublishedPluginOrigins(keysByPlugin.get(id), published));
    }
    const pictureSources = sortedMembers.flatMap(member => member.projection ? [{ machineId: member.machineId,
        serverKey: member.serverIdentityId ?? member.serverId ?? '', pictures: member.projection.atmospherePicturesById }] : []);
    return { supplyFacts, supplyFactsByMember, modelIndexes, slices, ...contributionKeys, changedPluginIds: changes.availability,
        conflictSensitivePluginIds, hasDeclarations, declaredOrigins, pictureSources };
}

/** An unchanged member keeps its per-plugin scoped identity, so its derived origins are reused. */
const scopedUnionMembers = new WeakMap<PluginUiProjectionUnionMember, Map<string, PluginUiProjectionUnionMember>>();
const NO_SELECTABLE_ORIGINS: readonly PluginMachineExecutionOriginV1[] = Object.freeze([]);

function pluginUnionMembers(members: readonly PluginUiProjectionUnionMember[], source: UnionPublicationSource, pluginId: string,
    previousFacts: readonly (UnionPublicationSource['supplyFacts'][number]['facts'] | undefined)[]) {
    const supplyFacts = new Map<PluginUiProjectionUnionMember, UnionSupplyFacts>();
    const scopedMembers = members.map((member, index) => {
        // The source slice, unlike an output-index dictionary slice, carries
        // this source's readiness and activation diagnostics.
        const projection = member.projection ? source.slices.get(member.projection)?.get(pluginId) ?? null : null;
        let retained = scopedUnionMembers.get(member);
        if (!retained) { retained = new Map(); scopedUnionMembers.set(member, retained); }
        let scoped = retained.get(pluginId);
        if (!scoped || scoped.projection !== projection) {
            scoped = { ...member, projection,
                materializationsByPluginId: member.materializationsByPluginId?.[pluginId]
                    ? { [pluginId]: member.materializationsByPluginId[pluginId]! } : undefined,
                selectableExecutionOrigins: member.selectableExecutionOrigins
                    ? readSelectableOriginsByPluginId(member.selectableExecutionOrigins).get(pluginId) ?? NO_SELECTABLE_ORIGINS : undefined,
            };
            retained.set(pluginId, scoped);
        }
        const facts = source.supplyFacts[index];
        if (facts) supplyFacts.set(scoped, { facts: facts.facts, previousFacts: previousFacts[index] });
        return scoped;
    });
    return { members: scopedMembers, supplyFacts };
}

function retainPluginUnionSlice(previous: PluginUiProjectionModel | null, next: PluginUiProjectionModel | null,
    keys: ReadonlyMap<UnionMapKey, ReadonlySet<string>> | undefined): ReadonlyMap<UnionMapKey, Readonly<Record<string, unknown>>> {
    const maps = new Map<UnionMapKey, Readonly<Record<string, unknown>>>();
    if (!keys || keys.size === 0) return maps;
    for (const [key, entryIds] of keys) {
        const canonicalEmpty = (EMPTY_PLUGIN_UI_PROJECTION[key] ?? EMPTY_UNION_FAMILY_FALLBACK) as Readonly<Record<string, unknown>>;
        const old = previous?.[key] as Readonly<Record<string, unknown>> | undefined;
        const map = next?.[key] as Readonly<Record<string, unknown>> | undefined;
        if (!map || map === canonicalEmpty || entryIds.size === 0) {
            maps.set(key, canonicalEmpty);
            continue;
        }
        let retained: Record<string, unknown> | undefined;
        for (const id of entryIds) {
            if (!Object.hasOwn(map, id)) continue;
            if (!retained) retained = {};
            assignOwnEntry(retained, id, retainPluginUiProjectionValue(old?.[id], map[id]));
        }
        maps.set(key, retained ? Object.freeze(retained) : canonicalEmpty);
    }
    return maps;
}

/** Report changes reuse every other published row; only dictionary shells change. */
function publishPluginUnionChanges(snapshot: PluginUiProjectionUnion, members: readonly PluginUiProjectionUnionMember[],
    selections: PluginUiProjectionUnionOriginSelections, source: UnionPublicationSource, changed: ReadonlySet<string>, comparisons: DeclarationComparisons,
    previousSource: UnionPublicationSource): PluginUiProjectionUnion {
    const replacements = new Map<UnionMapKey, Map<string, unknown>>();
    const removed = new Map<UnionMapKey, Set<string>>();
    const changedModels = new Map<string, PluginUiProjectionModel | null>();
    const previousFacts = members.map(member => previousSource.supplyFactsByMember.get(unionMemberKey(member))?.facts);
    for (const id of changed) {
        const scoped = pluginUnionMembers(members, source, id, previousFacts);
        const derived = derivePluginUiProjectionUnion(scoped.members, selections, comparisons, scoped.supplyFacts);
        const prevKeys = previousSource.keysByPlugin.get(id);
        const nextKeys = source.keysByPlugin.get(id);
        const pluginKeys = new Map<UnionMapKey, ReadonlySet<string>>();
        if (prevKeys) {
            for (const [key, prevSet] of prevKeys) {
                const nextSet = nextKeys?.get(key);
                if (!nextSet || nextSet === prevSet) pluginKeys.set(key, prevSet);
                else pluginKeys.set(key, new Set([...prevSet, ...nextSet]));
            }
        }
        if (nextKeys) {
            for (const [key, nextSet] of nextKeys) {
                if (!pluginKeys.has(key)) pluginKeys.set(key, nextSet);
            }
        }
        const maps = retainPluginUnionSlice(snapshot.pluginUiProjection, derived.pluginUiProjection, pluginKeys);
        if (derived.pluginUiProjection) {
            if (maps.size === 0) {
                changedModels.set(id, derived.pluginUiProjection);
            } else {
                const patched: Record<string, unknown> = { ...derived.pluginUiProjection };
                for (const [key, map] of maps) patched[key] = map;
                changedModels.set(id, Object.freeze(patched) as PluginUiProjectionModel);
            }
        } else {
            changedModels.set(id, null);
        }
        for (const [key, entryIds] of pluginKeys) {
            let updates = replacements.get(key);
            if (!updates) { updates = new Map<string, unknown>(); replacements.set(key, updates); }
            let keys = removed.get(key);
            if (!keys) { keys = new Set<string>(); removed.set(key, keys); }
            const map = maps.get(key);
            for (const entryId of entryIds) {
                keys.add(entryId);
                if (map && Object.hasOwn(map, entryId)) updates.set(entryId, map[entryId]);
            }
        }
    }
    const { phase, hasEstablishingMembers, soleMember, admittedContributing: admitted, establishingFacts, emptyProjection }
        = readUnionPublicationFacts(members, selections, source);
    const maps: Partial<Record<UnionMapKey, Readonly<Record<string, unknown>>>> = {};
    for (let i = 0; i < UNION_MAP_KEYS.length; i += 1) {
        const key = UNION_MAP_KEYS[i]!;
        const old = (snapshot.pluginUiProjection?.[key] ?? EMPTY_PLUGIN_UI_PROJECTION[key] ?? EMPTY_UNION_FAMILY_FALLBACK) as Readonly<Record<string, unknown>>;
        const updates = replacements.get(key);
        const removals = removed.get(key);
        const pictureOrderChanged = key === 'atmospherePicturesById' && (source.pictureSources.length !== previousSource.pictureSources.length
            || source.pictureSources.some((member, index) => member.machineId !== previousSource.pictureSources[index]?.machineId
                || member.serverKey !== previousSource.pictureSources[index]?.serverKey || member.pictures !== previousSource.pictureSources[index]?.pictures));
        if (!pictureOrderChanged) {
            if (!removals || removals.size === 0) {
                maps[key] = old;
                continue;
            }
            let unchanged = true;
            for (const id of removals) {
                const hasUpdate = updates?.has(id) ?? false;
                if (Object.hasOwn(old, id) !== hasUpdate || (hasUpdate && old[id] !== updates!.get(id))) {
                    unchanged = false;
                    break;
                }
            }
            if (unchanged) {
                maps[key] = old;
                continue;
            }
        }
        const map: Record<string, unknown> = { ...old };
        if (removals) for (const id of removals) delete map[id];
        if (updates) for (const [id, value] of updates) assignOwnEntry(map, id, value);
        if (key === 'atmospherePicturesById') {
            // The picture picker consumes this family's insertion order. The
            // canonical first supply identifies its actual first emitter, even
            // when another picture source was individually rejected.
            const ordinalsBySource = new Map<number, ReadonlyMap<string, number>>();
            const ordinal = (index: number, id: string): number => {
                const pictures = source.pictureSources[index]?.pictures;
                if (!pictures) return 0;
                let ordinals = ordinalsBySource.get(index);
                if (!ordinals) {
                    ordinals = new Map(Object.keys(pictures).map((key, position) => [key, position]));
                    ordinalsBySource.set(index, ordinals);
                }
                return ordinals.get(id) ?? 0;
            };
            const coordinate = (id: string): readonly [number, number] => {
                const supply = readPluginUiContributionSupplies(map[id])[0];
                const index = source.pictureSources.findIndex(member => member.machineId === supply?.machineId
                    && member.serverKey === (supply.serverIdentityId ?? supply.serverId ?? ''));
                return [index, ordinal(index, id)];
            };
            const ordered = Object.keys(map).map(id => ({ id, coordinate: coordinate(id) }))
                .sort((left, right) => left.coordinate[0] - right.coordinate[0] || left.coordinate[1] - right.coordinate[1]);
            const oldKeys = Object.keys(old);
            maps[key] = ordered.length === oldKeys.length && ordered.every(({ id }, index) => id === oldKeys[index] && old[id] === map[id])
                ? old : Object.freeze(Object.fromEntries(ordered.map(({ id }) => [id, map[id]])));
        } else maps[key] = Object.freeze(map);
    }
    const modelChanged = UNION_MAP_KEYS.some(key => maps[key] !== (snapshot.pluginUiProjection?.[key] ?? EMPTY_PLUGIN_UI_PROJECTION[key]));
    const generation = resolveUnionGeneration(admitted);
    const interactionEnabled = phase === 'current' && admitted.some(member => member.phase === 'current' && member.interactionEnabled);
    let pluginUiProjection = snapshot.pluginUiProjection;
    if (admitted.length === 0) {
        pluginUiProjection = emptyProjection;
    } else if (modelChanged || (pluginUiProjection?.generation == null) !== (generation === null)) {
        const base = pluginUiProjection ?? [...changedModels.values()].find(model => model !== null) ?? EMPTY_PLUGIN_UI_PROJECTION;
        pluginUiProjection = Object.freeze({ ...base, ...maps, generation }) as PluginUiProjectionModel;
    }
    if (admitted.length > 0 && generation === null && UNION_MAP_KEYS.filter(key => key !== 'installedPackagesById')
        .every(key => Object.keys(pluginUiProjection?.[key] ?? {}).length === 0)) pluginUiProjection = emptyProjection ?? EMPTY_PLUGIN_UI_PROJECTION;
    if (pluginUiProjection && snapshot.pluginUiProjection && admitted.length === 0) pluginUiProjection =
        retainPluginUiProjectionValue(snapshot.pluginUiProjection, pluginUiProjection) as PluginUiProjectionModel;
    if (pluginUiProjection && pluginUiProjection !== snapshot.pluginUiProjection) {
        const previousIndex = readPublishedProjectionPluginIndex(snapshot.pluginUiProjection);
        pluginUiProjection = publishProjectionPluginIndex(pluginUiProjection, previousIndex
            ? replacePublishedPluginSlices(previousIndex, changedModels) : prepareProjectionPluginIndex(pluginUiProjection));
    }
    // Pending targets are a union fact; their churn never replaces the declaration model above.
    const establishing = retainEstablishingTargets(snapshot.establishingExecutionTargetsByPluginId,
        establishingFacts.establishingExecutionTargetsByPluginId);
    return pluginUiProjection === snapshot.pluginUiProjection && interactionEnabled === snapshot.interactionEnabled
        && establishing === snapshot.establishingExecutionTargetsByPluginId
        && phase === snapshot.phase && hasEstablishingMembers === snapshot.hasEstablishingMembers
        && soleMember?.unavailableReasonCode === snapshot.unavailableReasonCode
        && (soleMember?.machineId ?? null) === snapshot.machineId && (soleMember?.serverId ?? null) === snapshot.serverId
        ? snapshot : Object.freeze({ pluginUiProjection, phase, hasEstablishingMembers, interactionEnabled,
            unavailableReasonCode: soleMember?.unavailableReasonCode, machineId: soleMember?.machineId ?? null, serverId: soleMember?.serverId ?? null,
            ...(establishing ? { establishingExecutionTargetsByPluginId: establishing } : {}) });
}

/** Runtime identity and health are not portable declaration content. */
function declarationContent(record: UnknownRecord): UnknownRecord {
    const { occurrenceId, executionOrigin, sourceCustody, immutableGenerationId, generation,
        enabled, availability, available, runtimeMode, runtimeDiagnostics, diagnostics, ...rest } = record;
    const content: Record<string, unknown> = rest;
    if (content.contributionKind === 'surfacePlacement' || content.contributionKind === 'settingsPage') {
        // Availability derives document demand from the installed manifest. The live
        // row carries its supplier's capability independently of that demand annotation.
        delete content.requiresDaemonDocumentSource;
        const runtime = asRecord(content.runtime);
        if (runtime && Object.hasOwn(runtime, 'resourceCapability')) {
            const { resourceCapability, ...otherRuntime } = runtime;
            if (Object.keys(otherRuntime).length === 0) delete content.runtime;
            else content.runtime = otherRuntime;
        }
    }
    const renderer = asRecord(content.renderer);
    if (renderer?.kind !== 'declarative' || renderer.model === undefined) return content;
    // Registry projection already owns model admission. Fleet agreement compares
    // authored semantics, excluding generated occurrence/availability facts.
    return { ...content, renderer: { ...renderer,
        model: projectPluginDeclarativeModelComparisonV1(renderer.model as PluginDeclarativeProjectedModelV1),
    } };
}

type DeclarationComparisons = {
    entries: WeakMap<UnknownRecord, ReturnType<typeof declarationContent>>;
    projections: Map<PluginUiProjectionModel, ProjectionDeclarationComparison>;
    materializations: Map<PluginMachineMaterializationV1, MaterializationDeclarationComparison>;
    /**
     * Interned facts of the retained materializations, bucketed by a content
     * key that equal content must share (manifest id; artifact digest, contribution and id). An
     * interning pass then compares only candidates that can be equal, not
     * every plugin's facts (quadratic across the fleet on a Machine re-read).
     */
    manifestsById: Map<string, NonNullable<MaterializationDeclarationComparison['manifest']>[]>;
    artifactsByKey: Map<string, PluginMachineMaterializationV1['uiArtifacts'][number][]>;
    artifactSetDigests: WeakMap<PluginMachineMaterializationV1['uiArtifacts'], ReturnType<typeof digestPluginMachineUiArtifactSetV1>>;
    /** Deduplicated canonical declaration shapes per pluginId (avoids O(M * P) scans over slice aliases). */
    canonicalFamiliesByPluginId: Map<string, DeclarationComparisonFamilies[]>;
    /** Models whose plugin slices this owner already registered in `projections`. */
    registeredSlices: WeakSet<PluginUiProjectionModel>;
};
const declarationComparisonOptions = { omitUndefinedObjectMembers: true } as const;
const EMPTY_COMPARISON_FAMILY: readonly DeclarationComparisonEntry[] = Object.freeze([]);

function createDeclarationComparisons(): DeclarationComparisons {
    return { entries: new WeakMap(), projections: new Map(), materializations: new Map(), manifestsById: new Map(), artifactsByKey: new Map(),
        artifactSetDigests: new WeakMap(), canonicalFamiliesByPluginId: new Map(), registeredSlices: new WeakSet() };
}

function registerCanonicalComparisonFamilies(
    buckets: Map<string, DeclarationComparisonFamilies[]>,
    pluginId: string,
    canonical: DeclarationComparisonFamilies,
): void {
    let bucket = buckets.get(pluginId);
    if (!bucket) {
        buckets.set(pluginId, [canonical]);
    } else if (!bucket.includes(canonical)) {
        bucket.push(canonical);
    }
}

function areDeclarationComparisonFamiliesEqual(
    left: DeclarationComparisonFamilies,
    right: DeclarationComparisonFamilies,
): boolean {
    if (left === right) return true;
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
        const a = left[i]!;
        const b = right[i]!;
        if (a === b) continue;
        if (a.length !== b.length) return false;
        if (!sameStrictJsonValue(a, b, declarationComparisonOptions)) return false;
    }
    return true;
}

/** Records facts that are already interned; registration itself never compares content. */
function registerMaterializationDeclarationComparison(comparisons: DeclarationComparisons, materialization: PluginMachineMaterializationV1,
    facts: MaterializationDeclarationComparison): void {
    comparisons.materializations.set(materialization, facts);
    const add = <T>(buckets: Map<string, T[]>, key: string, value: T) => {
        const bucket = buckets.get(key);
        if (!bucket) buckets.set(key, [value]);
        else if (!bucket.includes(value)) bucket.push(value);
    };
    if (facts.manifest) add(comparisons.manifestsById, facts.manifest.id, facts.manifest);
    for (const artifact of facts.artifacts) add(comparisons.artifactsByKey, artifactInternKey(artifact), artifact);
}

/** Fields equal artifact content must share; length-prefixed so no two tuples collide. */
function artifactInternKey(artifact: PluginMachineMaterializationV1['uiArtifacts'][number]): string {
    return [artifact.artifactDigest, artifact.contributionId, artifact.artifactId].map(part => `${part.length}:${part}`).join('/');
}

/** Returns the retained fact equal to `value`, or `value` itself when it is the first of its content. */
function internDeclarationFact<T>(buckets: ReadonlyMap<string, readonly T[]>, key: string, value: T): T {
    for (const candidate of buckets.get(key) ?? []) {
        if (candidate === value || sameStrictJsonValue(value, candidate, declarationComparisonOptions)) return candidate;
    }
    return value;
}

/** Current inputs bound retention; unchanged source rows keep their prepared facts. */
function retainDeclarationComparisons(models: readonly PluginUiProjectionModel[], previous: DeclarationComparisons,
    materializations: readonly PluginMachineMaterializationV1[] = []): DeclarationComparisons {
    const next = createDeclarationComparisons();
    // Declaration rows are immutable publications. Weak keys follow their
    // lifetime without enumerating/copying every surviving authored dictionary
    // when just a currentness carrier changes. Selection and currentness stay
    // in the freshly bounded projection/materialization indexes below.
    next.entries = previous.entries;
    next.artifactSetDigests = previous.artifactSetDigests;
    // Register every surviving descriptive fact before preparing new inputs.
    // A replaced report may keep the same owned manifest/artifact roots; no
    // phase, trust, selection or execution admission decision is retained here.
    const key = (value: PluginMachineMaterializationV1) => [
        value.serverIdentityId, value.machineId, value.materializationId, value.pluginId,
    ].map(part => `${part.length}:${part}`).join('/');
    // Only a replaced report needs its predecessor by source key.
    let previousBySource: Map<string, PluginMachineMaterializationV1> | undefined;
    for (const materialization of materializations) {
        const retained = previous.materializations.get(materialization);
        if (retained) { registerMaterializationDeclarationComparison(next, materialization, retained); continue; }
        previousBySource ??= new Map([...previous.materializations.keys()].map(value => [key(value), value]));
        const candidate = previousBySource.get(key(materialization));
        const previousInput = previous.materializations.has(materialization) ? materialization
            : candidate && candidate.portableRelease === materialization.portableRelease
                && candidate.sourceClass === materialization.sourceClass
                && candidate.archiveDigestSha256 === materialization.archiveDigestSha256
                && candidate.declaredManifest === materialization.declaredManifest && candidate.uiArtifacts === materialization.uiArtifacts
                ? candidate : undefined;
        const facts = previousInput && previous.materializations.get(previousInput);
        if (facts) registerMaterializationDeclarationComparison(next, materialization, facts);
    }
    const retainedComparisons = new Set<ProjectionDeclarationComparison>();
    for (const model of models) {
        if (next.projections.has(model)) continue;
        const comparison = previous.projections.get(model);
        if (comparison) {
            next.projections.set(model, comparison);
            retainedComparisons.add(comparison);
        }
    }
    for (const comparison of retainedComparisons) {
        for (const [pluginId, canonical] of comparison.familiesByPluginId) {
            registerCanonicalComparisonFamilies(next.canonicalFamiliesByPluginId, pluginId, canonical);
        }
    }
    return next;
}

function readDeclarationComparisonSnapshot(entry: UnknownRecord, comparisons: DeclarationComparisons): ReturnType<typeof declarationContent> {
    const previous = comparisons.entries.get(entry);
    if (previous !== undefined) return previous;
    // PluginUiProjectionModel is an admitted, immutable producer publication,
    // not wire ingress. Keep its native projection type and owned children;
    // converting it back to strict JSON repeated admission at every new shell.
    const snapshot = declarationContent(entry);
    comparisons.entries.set(entry, snapshot);
    return snapshot;
}

function sameDeclarationContent(left: unknown, right: unknown, comparisons: DeclarationComparisons): boolean {
    if (left === right) return true;
    const leftRecord = asRecord(left);
    const rightRecord = asRecord(right);
    return leftRecord !== null && rightRecord !== null
        && sameStrictJsonValue(readDeclarationComparisonSnapshot(leftRecord, comparisons), readDeclarationComparisonSnapshot(rightRecord, comparisons), declarationComparisonOptions);
}

type DeclarationComparisonEntry = readonly [string, ReturnType<typeof declarationContent>];
type DeclarationComparisonFamilies = readonly (readonly DeclarationComparisonEntry[])[];
type ProjectionDeclarationComparison = Readonly<{
    familiesByPluginId: ReadonlyMap<string, DeclarationComparisonFamilies>;
    stampedPluginIds: ReadonlySet<string>;
}>;
type MaterializationDeclarationComparison = Readonly<{
    manifest: NonNullable<PluginMachineMaterializationV1['declaredManifest']> | null;
    artifacts: PluginMachineMaterializationV1['uiArtifacts'];
}>;

function readMaterializationDeclarationComparison(materialization: PluginMachineMaterializationV1,
    comparisons: DeclarationComparisons): MaterializationDeclarationComparison {
    const previous = comparisons.materializations.get(materialization);
    if (previous) return previous;
    const declared = materialization.portableRelease ? null : materialization.declaredManifest ?? null;
    const manifest = declared && internDeclarationFact(comparisons.manifestsById, declared.id, declared);
    const artifacts: PluginMachineMaterializationV1['uiArtifacts'][number][] = [];
    const ownByKey = new Map<string, PluginMachineMaterializationV1['uiArtifacts'][number][]>();
    for (const artifact of materialization.uiArtifacts) {
        const key = artifactInternKey(artifact);
        // Earlier slots of this materialization are candidates too.
        const bucket = ownByKey.get(key);
        const own = bucket?.find(previous => previous === artifact || sameStrictJsonValue(artifact, previous, declarationComparisonOptions));
        const resolved = own ?? internDeclarationFact(comparisons.artifactsByKey, key, artifact);
        artifacts.push(resolved);
        if (!own) {
            if (bucket) bucket.push(resolved); else ownByKey.set(key, [resolved]);
        }
    }
    const facts = Object.freeze({ manifest, artifacts: Object.freeze(artifacts) });
    registerMaterializationDeclarationComparison(comparisons, materialization, facts);
    return facts;
}

/** Index one comparison pass, not one full-family scan for every plugin. */
function readProjectionDeclarationComparison(model: PluginUiProjectionModel, comparisons: DeclarationComparisons): ProjectionDeclarationComparison {
    const previous = comparisons.projections.get(model);
    if (previous) return previous;
    const declarationFamilies = declarationMaps(model);
    const families = [...declarationFamilies, model.resourcesById];
    const familyCount = families.length;
    const groupedFamiliesByPluginId = new Map<string, (DeclarationComparisonEntry[] | undefined)[]>();
    const stampedPluginIds = new Set<string>();
    for (let index = 0; index < familyCount; index += 1) {
        const family = families[index]!;
        if (family === EMPTY_PLUGIN_UI_PROJECTION[UNION_MAP_KEYS[index]!] ) continue;
        for (const key in family) {
            if (!Object.hasOwn(family, key)) continue;
            const entry = family[key];
            const record = asRecord(entry);
            const pluginId = record?.pluginId;
            if (!record || typeof pluginId !== 'string') continue;
            let grouped = groupedFamiliesByPluginId.get(pluginId);
            if (!grouped) {
                grouped = new Array<DeclarationComparisonEntry[] | undefined>(familyCount);
                groupedFamiliesByPluginId.set(pluginId, grouped);
            }
            let bucket = grouped[index];
            if (!bucket) {
                bucket = [];
                grouped[index] = bucket;
            }
            bucket.push(Object.freeze([key, readDeclarationComparisonSnapshot(record, comparisons)] as const));
            if (index < declarationFamilies.length && !stampedPluginIds.has(pluginId)
                && readPluginUiProjectionEntryExecutionOrigin(entry) !== null) stampedPluginIds.add(pluginId);
        }
    }
    const familiesByPluginId = new Map<string, DeclarationComparisonFamilies>();
    for (const [pluginId, sparseGrouped] of groupedFamiliesByPluginId) {
        const normalized = new Array<readonly DeclarationComparisonEntry[]>(familyCount);
        for (let i = 0; i < familyCount; i += 1) {
            const family = sparseGrouped[i];
            if (!family) {
                normalized[i] = EMPTY_COMPARISON_FAMILY;
            } else {
                if (family.length > 1) family.sort(([left], [right]) => compareCodeUnits(left, right));
                normalized[i] = Object.freeze(family);
            }
        }
        const grouped: DeclarationComparisonFamilies = Object.freeze(normalized);
        let canonical: DeclarationComparisonFamilies = grouped;
        const candidates = comparisons.canonicalFamiliesByPluginId.get(pluginId);
        if (candidates) {
            for (let i = 0; i < candidates.length; i += 1) {
                const candidate = candidates[i]!;
                if (areDeclarationComparisonFamiliesEqual(candidate, grouped)) {
                    canonical = candidate;
                    break;
                }
            }
        }
        if (canonical === grouped) {
            registerCanonicalComparisonFamilies(comparisons.canonicalFamiliesByPluginId, pluginId, canonical);
        }
        // This owner compares source-neutral views of admitted projection
        // facts. Ingress remains with the transport/Availability schemas.
        familiesByPluginId.set(pluginId, canonical);
    }
    const comparison = { familiesByPluginId, stampedPluginIds };
    comparisons.projections.set(model, comparison);
    return comparison;
}

function samePluginDeclarationContent(
    left: PluginUiProjectionUnionMember & Readonly<{ projection: PluginUiProjectionModel }>,
    right: PluginUiProjectionUnionMember & Readonly<{ projection: PluginUiProjectionModel }>,
    pluginId: string,
    comparisons: DeclarationComparisons,
): boolean {
    const leftComparison = readProjectionDeclarationComparison(left.projection, comparisons);
    const rightComparison = readProjectionDeclarationComparison(right.projection, comparisons);
    const leftFamilies = leftComparison.familiesByPluginId.get(pluginId);
    const rightFamilies = rightComparison.familiesByPluginId.get(pluginId);
    if (leftFamilies !== rightFamilies) return false;
    const installedContent = (member: typeof left) => {
        const installed = member.projection.installedPackagesById[pluginId];
        return installed ? [installed.id, installed.displayName, installed.version, installed.executionTarget ?? null] : null;
    };
    if (!sameStrictJsonValue(installedContent(left), installedContent(right))) return false;
    const leftMaterialization = left.materializationsByPluginId?.[pluginId];
    const rightMaterialization = right.materializationsByPluginId?.[pluginId];
    const correspondence = (member: typeof left, materialization: typeof leftMaterialization, comparison: ProjectionDeclarationComparison) => (
        materialization?.portableRelease && materialization.archiveDigestSha256 ? materialization.archiveDigestSha256
            : materialization && !materialization.portableRelease ? readMaterializationDeclarationComparison(materialization, comparisons).manifest
                : comparison.stampedPluginIds.has(pluginId) ? ['unprovenPortableContent', member.serverId, member.machineId] : null
    );
    const leftCorrespondence = correspondence(left, leftMaterialization, leftComparison);
    const rightCorrespondence = correspondence(right, rightMaterialization, rightComparison);
    if (leftMaterialization && !leftMaterialization.portableRelease && rightMaterialization && !rightMaterialization.portableRelease) {
        // Both native manifests were strictly normalized and canonicalized in
        // this current comparison owner; inequality is already known content
        // disagreement, not a reason to walk the same payload again.
        if (leftCorrespondence !== rightCorrespondence) return false;
    } else if (!sameStrictJsonValue(leftCorrespondence, rightCorrespondence, declarationComparisonOptions)) return false;
    if (leftMaterialization?.uiArtifactSetDigest || rightMaterialization?.uiArtifactSetDigest) {
        const digest = (materialization: typeof leftMaterialization) => {
            if (!materialization || (materialization.portableRelease && !materialization.archiveDigestSha256)) return undefined;
            if (materialization.uiArtifactSetDigest) return materialization.uiArtifactSetDigest;
            const slots = materialization.uiArtifacts;
            const held = comparisons.artifactSetDigests.get(slots);
            if (held) return held;
            const resolved = digestPluginMachineUiArtifactSetV1(slots);
            comparisons.artifactSetDigests.set(slots, resolved);
            return resolved;
        };
        return digest(leftMaterialization) === digest(rightMaterialization);
    }
    const artifacts = (materialization: typeof leftMaterialization) => materialization && (!materialization.portableRelease || materialization.archiveDigestSha256)
        ? readMaterializationDeclarationComparison(materialization, comparisons).artifacts : [];
    const leftArtifacts = artifacts(leftMaterialization);
    const rightArtifacts = artifacts(rightMaterialization);
    if (leftArtifacts === rightArtifacts) return true;
    if (leftArtifacts.length !== rightArtifacts.length) return false;
    // Artifact order is not correspondence. Compare the same multiset without
    // creating sorted, serialized copies of already admitted artifact facts.
    const matched = new Set<number>();
    return leftArtifacts.every(artifact => {
        const index = rightArtifacts.findIndex((other, index) => !matched.has(index) && artifact === other);
        if (index < 0) return false;
        matched.add(index);
        return true;
    });
}

/** Project exact reported supplies into Administration; never elect an origin here. */
export function readPluginUiExecutionOriginCandidates(params: Readonly<{
    projection: PluginUiProjectionModel | null;
    pluginId: string;
    entry?: unknown;
    /** Package occurrences also supply native-only contributions, with no UI declaration. */
    members?: readonly PluginUiProjectionUnionMember[];
    /** This consumer's last projection, retained only when every selection fact is unchanged. */
    previous?: PluginUiExecutionOriginCandidateFacts;
    /** The union's pending Machines for this plugin (`PluginUiProjectionUnion.establishingExecutionTargetsByPluginId`). */
    establishingTargets?: readonly MachineAdministrationTargetV1[];
}>): PluginUiExecutionOriginCandidateFacts {
    const entries = params.entry ? [params.entry] : params.projection
        ? declarationMaps(params.projection).flatMap(map => Object.values(map).filter(entry => asRecord(entry)?.pluginId === params.pluginId)) : [];
    return derivePluginUiExecutionOriginCandidates(params, entries);
}

function derivePluginUiExecutionOriginCandidates(
    params: Parameters<typeof readPluginUiExecutionOriginCandidates>[0],
    entries: readonly unknown[],
): PluginUiExecutionOriginCandidateFacts {
    const packageSupplies: PluginUiContributionSupplyV1[] = [];
    for (const member of params.members ?? []) {
        const supply = readMemberPackageSupply(member, params.pluginId);
        if (supply) packageSupplies.push(supply);
    }
    return derivePluginUiExecutionOriginCandidateFacts(params, entries, packageSupplies);
}

/** A package occurrence's supply is a function of its immutable member; another Machine's report never rebuilds it. */
const memberPackageSupplies = new WeakMap<PluginUiProjectionUnionMember, Map<string, PluginUiContributionSupplyV1 | null>>();
function readMemberPackageSupply(member: PluginUiProjectionUnionMember, pluginId: string): PluginUiContributionSupplyV1 | null {
    let supplies = memberPackageSupplies.get(member);
    if (!supplies) { supplies = new Map(); memberPackageSupplies.set(member, supplies); }
    const retained = supplies.get(pluginId);
    if (retained !== undefined) return retained;
    let supply: PluginUiContributionSupplyV1 | null = null;
    const installed = member.projection?.installedPackagesById[pluginId];
    // Availability already supplies portable installations and owns their immutable-content
    // admission. A package occurrence must never introduce an alternate source for one.
    if (member.projection && installed && !member.materializationsByPluginId?.[pluginId]?.portableRelease) {
        const origin = resolveMemberContributionOrigin({ ...member, projection: member.projection }, {
            pluginId, occurrenceId: installed.occurrenceId, executionOrigin: installed.executionOrigin,
        });
        if (origin && (origin.executionOrigin || origin.unavailableReasonCode)) {
            supply = { ...origin, occurrenceId: installed.occurrenceId ?? null, pluginVersion: installed.version ?? null,
                sourceCustody: installed.sourceCustody ?? null,
                executionTargetDefault: installed.executionTarget?.default === 'installation',
                executionTargetAutoPick: installed.executionTarget?.autoPick };
        }
    }
    supplies.set(pluginId, supply);
    return supply;
}

type CandidatePublicationInput = Readonly<{
    entries: readonly unknown[];
    installed: PluginUiProjectionModel['installedPackagesById'][string] | undefined;
    establishing: readonly MachineAdministrationTargetV1[] | undefined;
    members: readonly PluginUiProjectionUnionMember[];
}>;

function sameCandidateMembers(left: readonly PluginUiProjectionUnionMember[], right: readonly PluginUiProjectionUnionMember[], pluginId: string): boolean {
    return left.length === right.length && left.every((member, index) => {
        const other = right[index]!;
        if (member === other) return true;
        return member.machineId === other.machineId && member.serverId === other.serverId
            && member.serverIdentityId === other.serverIdentityId
            && readMemberPluginPhase(member, pluginId) === readMemberPluginPhase(other, pluginId)
            && member.unavailableReasonCode === other.unavailableReasonCode
            && isMemberPluginInteractive(member, pluginId) === isMemberPluginInteractive(other, pluginId)
            && (member.projection?.generation == null) === (other.projection?.generation == null)
            && member.projection?.installedPackagesById[pluginId] === other.projection?.installedPackagesById[pluginId]
            && samePluginUiMaterializationFacts(member.materializationsByPluginId?.[pluginId], other.materializationsByPluginId?.[pluginId])
            && memberHasActivationRefusal(member, pluginId) === memberHasActivationRefusal(other, pluginId);
    });
}

const installedPackageIds = new WeakMap<object, readonly string[]>();
const NO_PACKAGE_IDS: readonly string[] = Object.freeze([]);
function readInstalledPackageIds(packages: PluginUiProjectionModel['installedPackagesById'] | undefined): readonly string[] {
    if (!packages) return NO_PACKAGE_IDS;
    let ids = installedPackageIds.get(packages);
    if (!ids) { ids = Object.freeze(Object.keys(packages)); installedPackageIds.set(packages, ids); }
    return ids;
}

/** Group declaration families once for all demanded plugins at source publication. */
export function createPluginUiExecutionOriginCandidatePublication() {
    let projection: PluginUiProjectionModel | null = null;
    let establishing: EstablishingTargetsByPluginId | undefined;
    let members: readonly PluginUiProjectionUnionMember[] = [];
    let pluginIds: readonly string[] = [];
    let publishedMembers: readonly PluginUiProjectionUnionMember[] | null = null;
    let publishedPluginIds: readonly string[] | null = null;
    let projectionIndex: PublishedProjectionPluginIndex | null = null;
    let membersByPluginId = new Map<string, PluginUiProjectionUnionMember[]>();
    const inputs = new Map<string, Readonly<{ input: CandidatePublicationInput; facts: PluginUiExecutionOriginCandidateFacts }>>();
    let snapshot: ReadonlyMap<string, PluginUiExecutionOriginCandidateFacts> = new Map();
    const noEntries: readonly unknown[] = Object.freeze([]);
    const read = (id: string): PluginUiExecutionOriginCandidateFacts => {
        const input: CandidatePublicationInput = {
            entries: projectionIndex?.slices[id]?.entries ?? noEntries,
            installed: projection?.installedPackagesById[id],
            establishing: establishing?.[id],
            members: membersByPluginId.get(id) ?? [],
        };
        const previous = inputs.get(id);
        if (previous && previous.input.entries === input.entries && previous.input.installed === input.installed
            && previous.input.establishing === input.establishing && sameCandidateMembers(previous.input.members, input.members, id)) {
            return previous.facts;
        }
        const facts = derivePluginUiExecutionOriginCandidates({ projection, pluginId: id, members: input.members,
            previous: previous?.facts, establishingTargets: input.establishing }, input.entries);
        inputs.set(id, { input, facts });
        return facts;
    };
    return {
        read,
        getSnapshot: (): ReadonlyMap<string, PluginUiExecutionOriginCandidateFacts> => snapshot,
        publish(nextProjection: PluginUiProjectionModel | null, nextMembers: readonly PluginUiProjectionUnionMember[],
            nextPluginIds: readonly string[], nextEstablishing?: EstablishingTargetsByPluginId): ReadonlyMap<string, PluginUiExecutionOriginCandidateFacts> {
            if (projection === nextProjection && establishing === nextEstablishing
                && publishedMembers === nextMembers && publishedPluginIds === nextPluginIds) return snapshot;
            const requested = [...new Set(nextPluginIds)];
            if (projection === nextProjection && establishing === nextEstablishing
                && arePluginUiProjectionUnionMembersEquivalentForPlugins(members, nextMembers, true)
                && pluginIds.length === requested.length && pluginIds.every((id, index) => id === requested[index])) {
                publishedMembers = nextMembers;
                publishedPluginIds = nextPluginIds;
                return snapshot;
            }
            if (projection !== nextProjection) {
                projectionIndex = nextProjection ? readPublishedProjectionPluginIndex(nextProjection)
                    ?? prepareProjectionPluginIndex(nextProjection, projectionIndex, projection) : null;
            }
            if (!arePluginUiProjectionUnionMembersEquivalentForPlugins(members, nextMembers, true)) {
                // Membership keys belong to the installed-package dictionary,
                // not currentness/generation: a member's ids are that immutable
                // dictionary's keys, read once per dictionary.
                const grouped = new Map<string, PluginUiProjectionUnionMember[]>();
                for (const member of nextMembers) {
                    for (const id of readInstalledPackageIds(member.projection?.installedPackagesById)) {
                        const supplying = grouped.get(id) ?? [];
                        supplying.push(member);
                        grouped.set(id, supplying);
                    }
                }
                membersByPluginId = grouped;
            }
            projection = nextProjection;
            establishing = nextEstablishing;
            const nextSnapshot = new Map<string, PluginUiExecutionOriginCandidateFacts>();
            for (const id of requested) nextSnapshot.set(id, read(id));
            // Closed surfaces release their derived inputs. An exact imperative
            // read is reused only while it still describes this source publication.
            for (const id of inputs.keys()) if (!nextSnapshot.has(id)) inputs.delete(id);
            if (pluginIds.length !== requested.length || requested.some((id, index) => id !== pluginIds[index] || snapshot.get(id) !== nextSnapshot.get(id))) {
                snapshot = nextSnapshot;
            }
            members = [...nextMembers];
            pluginIds = requested;
            publishedMembers = nextMembers;
            publishedPluginIds = nextPluginIds;
            return snapshot;
        },
    };
}

/** A Resource without a View still has its own producer and current runtime slot. */
function resourceHasCurrentProducerOrigin(projection: PluginUiProjectionModel, entry: PluginUiResourceProjection): boolean {
    return readCurrentResourceProducerOrigin(projection, entry) !== null;
}

function readCurrentResourceProducerOrigin(projection: PluginUiProjectionModel, entry: PluginUiResourceProjection): PluginMachineExecutionOriginV1 | null {
    const origin = readPluginUiProjectionEntryExecutionOrigin(entry);
    return origin && entryHasCurrentOccurrence(projection, entry) ? origin : null;
}

function resolveMemberEntryExecutionOrigin(
    member: PluginUiProjectionUnionMember & Readonly<{ projection: PluginUiProjectionModel }>,
    entry: UnknownRecord,
    packageOriginsByPluginId?: Map<string, PluginMachineExecutionOriginV1 | null>,
): PluginMachineExecutionOriginV1 | null {
    const pluginId = readString(entry.pluginId);
    if (!pluginId) return null;
    const installation = member.materializationsByPluginId?.[pluginId];
    if (entry.executionOrigin === undefined && readString(entry.occurrenceId) === null && installation?.portableRelease) {
        return composePluginMachineExecutionOriginV1(installation);
    }
    return readPluginUiProjectionEntryOrPackageExecutionOrigin(member.projection, entry, packageOriginsByPluginId);
}

function memberHasActivationRefusal(member: PluginUiProjectionUnionMember, pluginId: string, fieldCurrent = false): boolean {
    return (fieldCurrent || readMemberPluginPhase(member, pluginId) === 'current') && member.projection?.diagnostics?.some(diagnostic =>
        diagnostic.plugin.id === pluginId && diagnostic.host === 'daemon' && diagnostic.resolution.state === 'current'
        && diagnostic.data.code === 'plugin_activation_failed' && diagnostic.data.severity === 'error') === true;
}

function resolveMemberContributionOrigin(
    member: PluginUiProjectionUnionMember & Readonly<{ projection: PluginUiProjectionModel }>,
    entry: UnknownRecord,
    packageOriginsByPluginId?: Map<string, PluginMachineExecutionOriginV1 | null>,
    field?: UnionMapKey,
): PluginUiContributionOriginV1 | null {
    const pluginId = readString(entry.pluginId);
    if (!pluginId) return null;
    const observedInstallation = member.materializationsByPluginId?.[pluginId];
    const fieldCurrent = field !== undefined
        && (memberHasCurrentField(member, field) || memberHasMountedPresentation(member, pluginId, field))
        && entryHasCurrentOccurrence(member.projection, { pluginId, occurrenceId: readString(entry.occurrenceId) ?? undefined });
    const activationRefused = memberHasActivationRefusal(member, pluginId, fieldCurrent);
    const unavailableReasonCode = member.unavailableReasonCode ?? (activationRefused ? 'plugin_activation_failed' : undefined);
    return Object.freeze({ machineId: member.machineId, serverId: member.serverId,
        ...(member.serverIdentityId ? { serverIdentityId: member.serverIdentityId } : {}),
        ...(unavailableReasonCode ? { unavailableReasonCode } : {}),
        phase: fieldCurrent || member.currentPluginIds?.has(pluginId) ? 'current' : member.phase,
        executionOrigin: resolveMemberEntryExecutionOrigin(member, entry, packageOriginsByPluginId),
        interactionEnabled: (fieldCurrent || member.currentPluginIds?.has(pluginId) || member.interactionEnabled) && member.projection.generation !== null
            && member.projection.installedPackagesById[pluginId]?.enabled !== false
            && (!observedInstallation || (observedInstallation.enabled && observedInstallation.trustState === 'trusted'))
            && (readString(entry.occurrenceId) !== null || readPluginUiProjectionEntryExecutionOrigin(entry) !== null) });
}

/**
 * Whether two member lists describe the same union, so the caller can keep the
 * previously built model instead of publishing a new object identity. Member
 * projections are compared by IDENTITY, which is exactly the stability the
 * canonical per-machine projection owner guarantees for unchanged UI declarations.
 */
export function arePluginUiProjectionUnionMembersEquivalent(
    left: readonly PluginUiProjectionUnionMember[],
    right: readonly PluginUiProjectionUnionMember[],
): boolean {
    return arePluginUiProjectionUnionMembersEquivalentForPlugins(left, right);
}

function arePluginUiProjectionUnionMembersEquivalentForPlugins(
    left: readonly PluginUiProjectionUnionMember[],
    right: readonly PluginUiProjectionUnionMember[],
    ignoreSelectableOrigins = false,
): boolean {
    if (left === right) return true;
    if (left.length !== right.length) {
        return false;
    }
    return left.every((member, index) => right[index] !== undefined
        && samePluginUiProjectionUnionMemberInputs(member, right[index]!, ignoreSelectableOrigins));
}

function samePluginUiProjectionUnionMemberInputs(member: PluginUiProjectionUnionMember,
    other: PluginUiProjectionUnionMember, ignoreSelectableOrigins = false): boolean {
    return member === other || (
            member.machineId === other.machineId
            && member.serverId === other.serverId
            && member.serverIdentityId === other.serverIdentityId
            && member.projection === other.projection
            && arePluginUiMaterializationsEquivalent(member.materializationsByPluginId, other.materializationsByPluginId)
            && (ignoreSelectableOrigins || ((member.selectableExecutionOrigins?.length ?? 0) === (other.selectableExecutionOrigins?.length ?? 0)
                    && (member.selectableExecutionOrigins ?? []).every((origin, originIndex) => (
                        arePluginMachineExecutionOriginsEqual(origin, other.selectableExecutionOrigins![originIndex]!)
                    ))))
            && member.phase === other.phase
            && member.currentPluginIds === other.currentPluginIds
            && member.mountedPresentationPluginIds === other.mountedPresentationPluginIds
            && member.currentPresentationSections === other.currentPresentationSections
            && member.unavailableReasonCode === other.unavailableReasonCode
            && member.interactionEnabled === other.interactionEnabled);
}

/** Derive one descriptive Account catalog; exact effects remain origin-bound. */
export function unionPluginUiProjections(
    members: readonly PluginUiProjectionUnionMember[],
    selectedOriginsByPluginId: PluginUiProjectionUnionOriginSelections = new Map(),
): PluginUiProjectionUnion {
    return derivePluginUiProjectionUnion(members, selectedOriginsByPluginId, createDeclarationComparisons());
}

/** Project an addressed Action from its Machine's own declaration and executable artifacts. */
export function projectMachinePluginUiAction(
    member: PluginUiProjectionUnionMember,
    identity: PluginContributionIdentityV1,
): PluginUiProjectionModel | null {
    const projection = member.projection;
    if (!projection) return null;
    const action = createPluginUiProjectedActionResolver(projection.actionsById)(identity);
    if (action?.execution.target !== 'client') return null;
    const origin = resolveMemberEntryExecutionOrigin({ ...member, projection }, action);
    if (!origin || getPluginMachineExecutionOriginRef(origin).machineId !== member.machineId) return null;
    const slice = (readPublishedProjectionPluginIndex(projection) ?? prepareProjectionPluginIndex(projection)).slices[identity.pluginId];
    if (!slice) return null;
    const scoped = { ...slice.model, generation: projection.generation, diagnostics: projection.diagnostics };
    return unionPluginUiProjections([{ ...member, projection: scoped }], new Map([[identity.pluginId, origin]])).pluginUiProjection;
}

type EstablishingTargetsByPluginId = Readonly<Record<string, readonly MachineAdministrationTargetV1[]>>;
/**
 * Targets are equal by their two identity fields. A Machine leaving the pending
 * set shifts every later target; compare those fields instead of deep-walking
 * each shifted target against its neighbour.
 */
function retainEstablishingTargets(previous: EstablishingTargetsByPluginId | undefined,
    next: EstablishingTargetsByPluginId | undefined): EstablishingTargetsByPluginId | undefined {
    if (!previous || !next || previous === next) return next;
    const previousIds = Object.keys(previous);
    let samePrevious = true;
    const retained: Record<string, readonly MachineAdministrationTargetV1[]> = {};
    for (const [index, [pluginId, targets]] of Object.entries(next).entries()) {
        const old = previous[pluginId];
        const kept = old && old.length === targets.length && targets.every((target, at) => target === old[at]
            || (target.serverIdentityId === old[at]!.serverIdentityId && target.machineId === old[at]!.machineId)) ? old : targets;
        retained[pluginId] = kept;
        if (kept !== old || previousIds[index] !== pluginId) samePrevious = false;
    }
    return samePrevious && previousIds.length === Object.keys(retained).length ? previous : Object.freeze(retained);
}

/** A member's own installations name its pending targets; unchanged members keep theirs. */
const memberEstablishingTargets = new WeakMap<PluginUiProjectionUnionMember, readonly (readonly [string, MachineAdministrationTargetV1])[]>();
function readMemberEstablishingTargets(member: PluginUiProjectionUnionMember): readonly (readonly [string, MachineAdministrationTargetV1])[] {
    let targets = memberEstablishingTargets.get(member);
    if (!targets) {
        targets = Object.freeze(Object.entries(member.materializationsByPluginId ?? {}).flatMap(([pluginId, installation]) => (
            member.currentPluginIds?.has(pluginId) || memberHasMountedPresentation(member, pluginId)
                || !installation.enabled || installation.trustState !== 'trusted' || installation.machineId !== member.machineId
                || installation.serverIdentityId !== member.serverIdentityId ? []
                : [[pluginId, Object.freeze({ serverIdentityId: installation.serverIdentityId, machineId: installation.machineId })] as const])));
        memberEstablishingTargets.set(member, targets);
    }
    return targets;
}

/** One admission/aggregate policy serves full adapters and incremental publications. */
function readUnionPublicationFacts(
    members: readonly PluginUiProjectionUnionMember[],
    selectedOriginsByPluginId: PluginUiProjectionUnionOriginSelections,
    source?: UnionPublicationSource,
) {
    const eligible = members.filter((member) => readString(member.machineId) !== null);
    const phase = resolveUnionProjectionPhase(eligible);
    const hasEstablishingMembers = eligible.some((member) => member.phase === 'establishing');
    // A known Account installation can precede its first runtime projection,
    // including all contribution supplies. Preserve that producer's pending
    // fact without inventing custody, an occurrence, or executable authority.
    const establishingExecutionTargetsByPluginId: Record<string, MachineAdministrationTargetV1[]> = {};
    for (const member of eligible) {
        if (member.phase !== 'establishing') continue;
        for (const [pluginId, target] of readMemberEstablishingTargets(member)) {
            (establishingExecutionTargetsByPluginId[pluginId] ??= []).push(target);
        }
    }
    for (const targets of Object.values(establishingExecutionTargetsByPluginId)) Object.freeze(targets);
    const establishingFacts: Readonly<{ establishingExecutionTargetsByPluginId?: EstablishingTargetsByPluginId }> =
        Object.keys(establishingExecutionTargetsByPluginId).length > 0
            ? { establishingExecutionTargetsByPluginId: Object.freeze(establishingExecutionTargetsByPluginId) } : {};
    // A known installation can precede its first runtime projection: publish the shared empty model
    // (not null) while targets are pending. The pending targets themselves live on the union.
    const emptyProjection = establishingFacts.establishingExecutionTargetsByPluginId ? EMPTY_PLUGIN_UI_PROJECTION : null;
    const soleMember = eligible.length === 1 ? eligible[0] : undefined;
    const contributing = [...eligible]
        .filter((member): member is PluginUiProjectionUnionMember & Readonly<{ projection: PluginUiProjectionModel }> => (
            member.projection !== null
        ))
        // Deterministic and presence-free: machine id, never `activeAt`.
        .sort((left, right) => compareCodeUnits(left.machineId, right.machineId)
            || compareCodeUnits(left.serverIdentityId ?? left.serverId ?? '', right.serverIdentityId ?? right.serverId ?? ''));

    const admittedContributing = contributing.filter(member => source
        ? source.hasDeclarations.get(member.projection) === true || memberHasAdmittedContribution(member, selectedOriginsByPluginId, false,
            source.modelIndexes.get(member.projection)?.resourceOrigins)
        : memberHasAdmittedContribution(member, selectedOriginsByPluginId));
    return { phase, hasEstablishingMembers, emptyProjection, soleMember, contributing, admittedContributing, establishingFacts };
}

/** An origin is a function of its immutable member and entry; an unchanged Machine resolves none again. */
const resolvedMemberOrigins = new WeakMap<PluginUiProjectionUnionMember, Map<UnknownRecord, PluginUiContributionOriginV1 | null>>();

function derivePluginUiProjectionUnion(
    members: readonly PluginUiProjectionUnionMember[],
    selectedOriginsByPluginId: PluginUiProjectionUnionOriginSelections,
    comparisons: DeclarationComparisons,
    supplyFacts?: ReadonlyMap<PluginUiProjectionUnionMember, UnionSupplyFacts>,
): PluginUiProjectionUnion {
    const { phase, hasEstablishingMembers, emptyProjection, soleMember, contributing, admittedContributing, establishingFacts }
        = readUnionPublicationFacts(members, selectedOriginsByPluginId);
    if (contributing.length === 0) {
        return Object.freeze({
            pluginUiProjection: emptyProjection,
            phase,
            unavailableReasonCode: soleMember?.unavailableReasonCode,
            hasEstablishingMembers,
            interactionEnabled: false,
            machineId: soleMember?.machineId ?? null,
            serverId: soleMember?.serverId ?? null,
            ...establishingFacts,
        });
    }

    const suppliesByPluginId = new Map<string, (typeof contributing)[number][]>();
    for (const member of admittedContributing) {
        for (const pluginId of readModelDeclarationPluginIds(member.projection)) {
            const supplies = suppliesByPluginId.get(pluginId) ?? [];
            supplies.push(member);
            suppliesByPluginId.set(pluginId, supplies);
        }
    }
    const conflictedPluginIds = new Set([...suppliesByPluginId].flatMap(([pluginId, supplies]) => {
        // Retained declarations describe the Account catalog. Administration
        // owns exact selectability (reachability, trust and release admission);
        // a current projection alone cannot grant those facts.
        const agreement = resolveFleetSupplyAgreement({
            identity: () => pluginId,
            sameContent: (left, right) => samePluginDeclarationContent(left, right, pluginId, comparisons),
            supplies: supplies.map(member => ({ value: member, selectable: memberHasSelectableDeclaration(member, pluginId) })),
        });
        return agreement.conflictingIdentities;
    }));
    const selectedMembersByPluginId = new Map<string, (typeof contributing)[number]>();
    let scopedMembersByMachine: Map<string, (typeof contributing)[number]> | undefined;
    for (const member of contributing) {
        if (!member.currentPresentationSections && !member.mountedPresentationPluginIds) continue;
        (scopedMembersByMachine ??= new Map()).set(JSON.stringify([member.serverIdentityId, member.machineId]), member);
    }
    const memberEntriesByPluginCache = new Map<(typeof contributing)[number], Map<string, UnknownRecord[]>>();
    const readMemberEntriesByPlugin = (member: (typeof contributing)[number]): Map<string, UnknownRecord[]> => {
        const cached = memberEntriesByPluginCache.get(member);
        if (cached) return cached;
        const byPlugin = new Map<string, UnknownRecord[]>();
        for (const map of declarationMaps(member.projection)) {
            for (const entry of Object.values(map)) {
                const record = asRecord(entry);
                if (!record || typeof record.pluginId !== 'string') continue;
                let list = byPlugin.get(record.pluginId);
                if (!list) {
                    list = [];
                    byPlugin.set(record.pluginId, list);
                }
                list.push(record);
            }
        }
        memberEntriesByPluginCache.set(member, byPlugin);
        return byPlugin;
    };
    for (const [pluginId, supplies] of suppliesByPluginId) {
        const selected = selectedOriginsByPluginId.get(pluginId);
        if (!selected) continue;
        const selectedMachineId = getPluginMachineExecutionOriginRef(selected)?.machineId;
        const scopedMember = selectedMachineId === undefined ? undefined
            : scopedMembersByMachine?.get(JSON.stringify([selected.serverIdentityId, selectedMachineId]));
        const installed = scopedMember?.projection.installedPackagesById[pluginId];
        const packageOrigin = installed && readPluginUiProjectionEntryExecutionOrigin({ pluginId, executionOrigin: installed.executionOrigin });
        let selectedMember: (typeof contributing)[number] | undefined =
            packageOrigin && arePluginMachineExecutionOriginsEqual(selected, packageOrigin) ? scopedMember : undefined;
        if (!selectedMember) {
            for (const member of supplies) {
                if (selectedMachineId !== undefined && member.machineId !== selectedMachineId) continue;
                const entries = readMemberEntriesByPlugin(member).get(pluginId);
                if (entries?.some((record) => {
                    const origin = resolveMemberEntryExecutionOrigin(member, record);
                    return origin !== null && getPluginMachineExecutionOriginRef(origin).machineId === member.machineId
                        && arePluginMachineExecutionOriginsEqual(selected, origin);
                })) {
                    selectedMember = member;
                    break;
                }
            }
        }
        if (selectedMember) selectedMembersByPluginId.set(pluginId, selectedMember);
    }

    if (admittedContributing.length === 0) {
        return Object.freeze({
            pluginUiProjection: emptyProjection,
            phase,
            unavailableReasonCode: soleMember?.unavailableReasonCode,
            hasEstablishingMembers,
            interactionEnabled: false,
            machineId: soleMember?.machineId ?? null,
            serverId: soleMember?.serverId ?? null,
            ...establishingFacts,
        });
    }

    // The aggregate has no exact contribution in hand. It is executable only
    // when its own catalog phase is current and at least one supplying source is
    // itself current. Concrete mounts use their per-entry origin below, so this
    // coarse fail-closed flag cannot revoke an unrelated current origin.
    const interactionEnabled = phase === 'current'
        && admittedContributing.some((member) => (
            member.phase === 'current' && member.interactionEnabled
        ));

    const translationsByPluginId: Record<string, PluginUiTranslationsProjection> = {};
    const installedPackagesById: Record<string, PluginProjectionInstalledPackageV2> = {};
    const sessionHeaderActionsById: Record<string, PluginUiSessionHeaderActionProjection> = {};
    const searchProvidersById: Record<string, PluginUiSearchProviderProjection> = {};
    const mediaSourcesById: Record<string, PluginUiMediaSourceProjection> = {};
    const hostedWebById: Record<string, PluginUiHostedWebProjection> = {};
    const reactNativeBundlesById: Record<string, PluginUiReactNativeBundleProjection> = {};
    const surfacePlacementsById: Record<string, PluginUiPhysicalSurfacePlacementProjection> = {};
    const openableContentViewersById: Record<string, PluginUiOpenableContentViewerProjection> = {};
    const settingsGroupsById: Record<string, PluginUiSettingsGroupProjection> = {};
    const settingsPagesById: Record<string, PluginUiSettingsPageProjection> = {};
    const actionsById: Record<string, PluginUiActionProjection> = {};
    const voiceProvidersById: Record<string, PluginVoiceProviderProjection> = {};
    const dragSourcesById: Record<string, PluginUiDragSourceProjection> = {};
    const workItemsById: Record<string, PluginUiWorkItemsProjection> = {};
    const dropTargetsById: Record<string, PluginUiDropTargetProjection> = {};
    const resourcesById: Record<string, PluginUiResourceProjection> = {};
    const inputTypesById: Record<string, PluginUiInputTypeProjection> = {};
    const atmospherePicturesById: Record<string, PluginUiAtmospherePictureProjection> = {};
    const themesById: Record<string, PluginUiThemeProjection> = {};
    const soundsById: Record<string, PluginUiSoundProjection> = {};
    const registrySourcesById: Record<string, PluginUiRegistrySourceProjection> = {};
    const subjectKindsById: Record<string, PluginUiSubjectKindProjection> = {};
    const storeKindsById: Record<string, PluginUiStoreKindProjection> = {};
    const backupDestinationsById: Record<string, PluginUiBackupDestinationProjection> = {};
    const machineRecipesById: Record<string, PluginUiMachineRecipeProjection> = {};
    const machineSetupPresetsById: Record<string, PluginUiMachineSetupPresetProjection> = {};
    const notificationCategoriesById: Record<string, PluginUiNotificationCategoryProjection> = {};
    const skillsById: Record<string, PluginUiSkillProjection> = {};
    const listExtensionsById: Record<string, PluginUiListExtensionProjection> = {};
    const unknownEntriesById: Record<string, UnknownRecord> = {};
    const composerControlsById: Record<string, PluginUiProjectionModel['composerControlsById'][string]> = {};
    const composerRegionsById: Record<string, PluginUiProjectionModel['composerRegionsById'][string]> = {};
    const composerReferencesById: Record<string, PluginUiProjectionModel['composerReferencesById'][string]> = {};

    const { publishFirstAdmitted, suppliesByMap } = createUnionSupplyPublisher(
        conflictedPluginIds, selectedMembersByPluginId, selectedOriginsByPluginId, supplyFacts);

    for (const member of admittedContributing) {
        const model = member.projection;
        const admittedPluginIds = new Set<string>();
        const admittedOriginsByPluginId = new Map<string, PluginUiContributionOriginV1>();
        const packageOriginsByPluginId = new Map<string, PluginMachineExecutionOriginV1 | null>();
        const families = readModelFamilies(model);
        let resolvedOrigins = resolvedMemberOrigins.get(member);
        if (!resolvedOrigins) { resolvedOrigins = new Map(); resolvedMemberOrigins.set(member, resolvedOrigins); }
        const originFor = (entry: UnknownRecord, field: UnionMapKey): PluginUiContributionOriginV1 | null => {
            let origin = resolvedOrigins.get(entry);
            if (origin === undefined) {
                origin = resolveMemberContributionOrigin(member, entry, packageOriginsByPluginId, field);
                resolvedOrigins.set(entry, origin);
            }
            if (!origin) return null;
            const pluginId = readString(entry.pluginId);
            if (pluginId) admittedPluginIds.add(pluginId);
            const executionOrigin = origin.executionOrigin;
            // These declarations share one member/plugin producer. Reuse its
            // origin within this synchronous union only; changed occurrence,
            // currentness or selection still goes through the real admission.
            const previous = pluginId ? admittedOriginsByPluginId.get(pluginId) : undefined;
            if (previous && previous.phase === origin.phase && previous.interactionEnabled === origin.interactionEnabled
                && (previous.executionOrigin === executionOrigin || (previous.executionOrigin !== null && executionOrigin !== null
                    && arePluginMachineExecutionOriginsEqual(previous.executionOrigin, executionOrigin)))) return previous;
            if (pluginId) admittedOriginsByPluginId.set(pluginId, origin);
            return origin;
        };

        for (const [pluginId, entry] of families.translationsByPluginId) {
            const origin = originFor(entry, 'translationsByPluginId');
            if (origin) publishFirstAdmitted(member, translationsByPluginId, pluginId, entry, origin);
        }
        for (const [id, entry] of families.sessionHeaderActionsById) {
            const origin = originFor(entry, 'sessionHeaderActionsById');
            if (origin) publishFirstAdmitted(member, sessionHeaderActionsById, id, entry, origin);
        }
        for (const [id, entry] of families.searchProvidersById) {
            const origin = originFor(entry, 'searchProvidersById');
            if (origin) publishFirstAdmitted(member, searchProvidersById, id, entry, origin);
        }
        for (const [id, entry] of families.mediaSourcesById) {
            const origin = originFor(entry, 'mediaSourcesById');
            if (origin) publishFirstAdmitted(member, mediaSourcesById, id, entry, origin);
        }
        for (const [id, entry] of families.composerControlsById) {
            const origin = originFor(entry, 'composerControlsById');
            if (origin) publishFirstAdmitted(member, composerControlsById, id, entry, origin);
        }
        for (const [id, entry] of families.composerRegionsById) {
            const origin = originFor(entry, 'composerRegionsById');
            if (origin) publishFirstAdmitted(member, composerRegionsById, id, entry, origin);
        }
        for (const [id, entry] of families.composerReferencesById) {
            const origin = originFor(entry, 'composerReferencesById');
            if (origin) publishFirstAdmitted(member, composerReferencesById, id, entry, origin);
        }
        for (const [id, entry] of families.hostedWebById) {
            const origin = originFor(entry, 'hostedWebById');
            if (origin) publishFirstAdmitted(member, hostedWebById, id, entry, origin);
        }
        for (const [id, entry] of families.reactNativeBundlesById) {
            const origin = originFor(entry, 'reactNativeBundlesById');
            if (origin) publishFirstAdmitted(member, reactNativeBundlesById, id, entry, origin);
        }
        for (const [id, entry] of families.surfacePlacementsById) {
            const origin = originFor(entry, 'surfacePlacementsById');
            if (origin) publishFirstAdmitted(member, surfacePlacementsById, id, entry, origin);
        }
        for (const [id, entry] of families.openableContentViewersById) {
            const origin = originFor(entry, 'openableContentViewersById');
            if (origin) publishFirstAdmitted(member, openableContentViewersById, id, entry, origin);
        }
        for (const [id, entry] of families.settingsGroupsById) {
            const origin = originFor(entry, 'settingsGroupsById');
            if (origin) publishFirstAdmitted(member, settingsGroupsById, id, entry, origin);
        }
        for (const [id, entry] of families.settingsPagesById) {
            const origin = originFor(entry, 'settingsPagesById');
            if (origin) publishFirstAdmitted(member, settingsPagesById, id, entry, origin);
        }
        for (const [id, entry] of families.actionsById) {
            const origin = originFor(entry, 'actionsById');
            if (origin) publishFirstAdmitted(member, actionsById, id, entry, origin);
        }
        for (const [id, entry] of families.voiceProvidersById) {
            const origin = originFor(entry, 'voiceProvidersById');
            if (origin) publishFirstAdmitted(member, voiceProvidersById, id, entry, origin);
        }
        for (const [id, entry] of families.dragSourcesById) {
            const origin = originFor(entry, 'dragSourcesById');
            if (origin) publishFirstAdmitted(member, dragSourcesById, id, entry, origin);
        }
        for (const [id, entry] of families.workItemsById) {
            const origin = originFor(entry, 'workItemsById');
            if (origin) publishFirstAdmitted(member, workItemsById, id, entry, origin);
        }
        for (const [id, entry] of families.dropTargetsById) {
            const origin = originFor(entry, 'dropTargetsById');
            if (origin) publishFirstAdmitted(member, dropTargetsById, id, entry, origin);
        }
        for (const [id, entry] of families.listExtensionsById) {
            const origin = originFor(entry, 'listExtensionsById');
            if (origin) publishFirstAdmitted(member, listExtensionsById, id, entry, origin);
        }
        for (const [id, entry] of families.unknownEntriesById) {
            const origin = originFor(entry, 'unknownEntriesById');
            if (origin) {
                publishFirstAdmitted(member, unknownEntriesById, id, entry, origin);
            }
        }
        for (const [id, entry] of families.resourcesById) {
            let origin: PluginUiContributionOriginV1 | null | undefined;
            if (entry.executionOrigin !== undefined) {
                origin = resourceHasCurrentProducerOrigin(model, entry)
                    && selectedOriginOwnsEntry({ entry, machineId: member.machineId, selectedOriginsByPluginId })
                    ? originFor(entry, 'resourcesById') : null;
            } else {
                // Contextual declarations cannot inherit currentness from a different section.
                const contextualOrigin = admittedOriginsByPluginId.get(entry.pluginId);
                origin = contextualOrigin && (member.currentPresentationSections || member.mountedPresentationPluginIds)
                    ? originFor(entry, 'resourcesById') : contextualOrigin;
            }
            if (origin) publishFirstAdmitted(member, resourcesById, id, entry, origin);
        }
        for (const [id, entry] of families.inputTypesById) {
            const origin = entryHasCurrentOccurrence(model, entry)
                && (readPluginUiProjectionEntryExecutionOrigin(entry) === null
                    || !selectedOriginsByPluginId.has(entry.pluginId)
                    || selectedOriginOwnsEntry({ entry, machineId: member.machineId, selectedOriginsByPluginId }))
                ? originFor(entry, 'inputTypesById')
                : null;
            // A registered type's schema remains a declaration when its source
            // cannot execute. Keep that occurrence for schema/options identity;
            // only the selected hostOrigin may authorize Resource or picker effects.
            if (origin) publishFirstAdmitted(member, inputTypesById, id, entry, origin, true);
        }
        for (const [id, entry] of families.machineRecipesById) {
            const representative = selectedMembersByPluginId.get(entry.pluginId)?.projection.machineRecipesById[id]
                ?? machineRecipesById[id];
            if (representative && !sameDeclarationContent(entry.definition, representative.definition, comparisons)) continue;
            const origin = model.installedPackagesById[entry.pluginId]?.enabled === true ? originFor(entry, 'machineRecipesById') : null;
            if (origin) publishFirstAdmitted(member, machineRecipesById, id, entry, origin);
        }
        for (const [id, entry] of families.machineSetupPresetsById) {
            const representative = selectedMembersByPluginId.get(entry.pluginId)?.projection.machineSetupPresetsById[id]
                ?? machineSetupPresetsById[id];
            if (representative && !sameDeclarationContent(entry.definition, representative.definition, comparisons)) continue;
            const origin = model.installedPackagesById[entry.pluginId]?.enabled === true ? originFor(entry, 'machineSetupPresetsById') : null;
            if (origin) publishFirstAdmitted(member, machineSetupPresetsById, id, entry, origin);
        }
        for (const [id, entry] of families.backupDestinationsById) {
            const representative = selectedMembersByPluginId.get(entry.pluginId)?.projection.backupDestinationsById[id]
                ?? backupDestinationsById[id];
            if (representative && !sameDeclarationContent(entry.definition, representative.definition, comparisons)) continue;
            const origin = model.installedPackagesById[entry.pluginId]?.enabled === true ? originFor(entry, 'backupDestinationsById') : null;
            if (origin) publishFirstAdmitted(member, backupDestinationsById, id, entry, origin);
        }
        for (const [id, entry] of families.registrySourcesById) {
            // Source visibility and suppliers are installation declarations;
            // Administration's executable selection does not remove an equivalent supplier.
            const representative = selectedMembersByPluginId.get(entry.pluginId)?.projection.registrySourcesById[id]
                ?? registrySourcesById[id];
            // A supplier must declare this row's content, not a conflicting URL.
            if (representative && !sameDeclarationContent(entry.definition, representative.definition, comparisons)) continue;
            const origin = model.installedPackagesById[entry.pluginId]?.enabled === true ? originFor(entry, 'registrySourcesById') : null;
            // A source settles from its own read: its row keeps the occurrence its admitted supply carries, without
            // waiting for Administration to select the plugin's execution origin (a restored origin is admitted only
            // once the whole UI is current). Conflicting suppliers still drop it.
            if (origin) publishFirstAdmitted(member, registrySourcesById, id, entry, origin, true);
        }
        for (const [id, entry] of families.subjectKindsById) {
            const representative = selectedMembersByPluginId.get(entry.pluginId)?.projection.subjectKindsById[id]
                ?? subjectKindsById[id];
            if (representative && !sameDeclarationContent(entry.definition, representative.definition, comparisons)) continue;
            const origin = model.installedPackagesById[entry.pluginId]?.enabled === true ? originFor(entry, 'subjectKindsById') : null;
            if (origin) publishFirstAdmitted(member, subjectKindsById, id, entry, origin);
        }
        for (const [id, entry] of families.storeKindsById) {
            const representative = selectedMembersByPluginId.get(entry.pluginId)?.projection.storeKindsById[id]
                ?? storeKindsById[id];
            if (representative && !sameDeclarationContent(entry.definition, representative.definition, comparisons)) continue;
            const origin = model.installedPackagesById[entry.pluginId]?.enabled === true ? originFor(entry, 'storeKindsById') : null;
            if (origin) publishFirstAdmitted(member, storeKindsById, id, entry, origin);
        }
        for (const [id, entry] of families.skillsById) {
            const origin = model.installedPackagesById[entry.pluginId]?.enabled === true ? originFor(entry, 'skillsById') : null;
            if (origin) publishFirstAdmitted(member, skillsById, id, entry, origin);
        }
        for (const [id, entry] of families.notificationCategoriesById) {
            const representative = selectedMembersByPluginId.get(entry.pluginId)?.projection.notificationCategoriesById[id]
                ?? notificationCategoriesById[id];
            if (representative && !sameDeclarationContent(entry.definition, representative.definition, comparisons)) continue;
            const origin = model.installedPackagesById[entry.pluginId]?.enabled === true ? originFor(entry, 'notificationCategoriesById') : null;
            if (origin) publishFirstAdmitted(member, notificationCategoriesById, id, entry, origin);
        }
        for (const [id, entry] of families.atmospherePicturesById) {
            const origin = entryHasCurrentOccurrence(model, entry)
                && (readPluginUiProjectionEntryExecutionOrigin(entry) === null
                    || selectedOriginOwnsEntry({ entry, machineId: member.machineId, selectedOriginsByPluginId }))
                ? originFor(entry, 'atmospherePicturesById')
                : null;
            if (origin) publishFirstAdmitted(member, atmospherePicturesById, id, entry, origin);
        }
        for (const [id, entry] of families.themesById) {
            const origin = entryHasCurrentOccurrence(model, entry)
                && (readPluginUiProjectionEntryExecutionOrigin(entry) === null
                    || selectedOriginOwnsEntry({ entry, machineId: member.machineId, selectedOriginsByPluginId }))
                ? originFor(entry, 'themesById')
                : null;
            if (origin) publishFirstAdmitted(member, themesById, id, entry, origin);
        }
        for (const [id, entry] of families.soundsById) {
            const origin = entryHasCurrentOccurrence(model, entry)
                && (readPluginUiProjectionEntryExecutionOrigin(entry) === null
                    || selectedOriginOwnsEntry({ entry, machineId: member.machineId, selectedOriginsByPluginId }))
                ? originFor(entry, 'soundsById')
                : null;
            if (origin) publishFirstAdmitted(member, soundsById, id, entry, origin);
        }
        // A package catalog fact has no contribution-level origin stamp of its
        // own. It is therefore visible in an app union only after one of that
        // same plugin's actual declarations were observed for this member —
        // by an exact installation or as an unmaterialized
        // contribution. This prevents a newer replica's brand from shadowing
        // the selected artifact's brand.
        for (const pluginId of admittedPluginIds) {
            let installedPackage = model.installedPackagesById[pluginId];
            const selectedMember = selectedMembersByPluginId.get(pluginId);
            // An origin-stamped Machine census is only complete in the union
            // when the same selection also admits its Resource rows.
            if (installedPackage?.resourceDeclarationsComplete
                && ((readMemberPluginPhase(member, pluginId) !== 'current' && !memberHasCurrentField(member, 'resourcesById'))
                    || ((installedPackage.executionOrigin !== undefined || conflictedPluginIds.has(pluginId))
                        && selectedMember !== member))) {
                const { resourceDeclarationsComplete: _coverage, ...retainedPackage } = installedPackage;
                installedPackage = Object.freeze(retainedPackage);
            }
            if (installedPackage) {
                if (selectedMember === member) installedPackagesById[pluginId] = installedPackage;
                else if (!installedPackagesById[pluginId]) installedPackagesById[pluginId] = conflictedPluginIds.has(pluginId)
                    ? Object.freeze({ ...installedPackage, enabled: false, occurrenceId: undefined, sourceCustody: undefined, brand: undefined })
                    : installedPackage;
            }
        }
    }

    // A selected source can settle absence only for fields it has answered.
    // Other rows retain their declaration and supplies while that source establishes.
    const publishedMaps: readonly Record<string, unknown>[] = [translationsByPluginId, sessionHeaderActionsById, searchProvidersById, mediaSourcesById,
        hostedWebById, reactNativeBundlesById, surfacePlacementsById, openableContentViewersById, settingsGroupsById, settingsPagesById, actionsById,
        voiceProvidersById, dragSourcesById, workItemsById, dropTargetsById, atmospherePicturesById, themesById, soundsById, registrySourcesById, subjectKindsById, storeKindsById, backupDestinationsById, machineRecipesById, machineSetupPresetsById, notificationCategoriesById, skillsById, listExtensionsById, unknownEntriesById, inputTypesById,
        composerControlsById, composerRegionsById, composerReferencesById, resourcesById];
    const publishedFields = [...DECLARATION_MAP_KEYS, 'resourcesById'] as const;
    for (const [index, map] of publishedMaps.entries()) {
        for (const [key, entry] of Object.entries(map)) {
            const pluginId = readString(asRecord(entry)?.pluginId);
            const selectedMember = pluginId ? selectedMembersByPluginId.get(pluginId) : undefined;
            const field = publishedFields[index]!;
            if (pluginId && selectedMember && ((!selectedMember.currentPresentationSections && !selectedMember.mountedPresentationPluginIds)
                || selectedMember.phase === 'current'
                || selectedMember.currentPluginIds?.has(pluginId)
                || memberHasMountedPresentation(selectedMember, pluginId, field)
                || memberHasCurrentField(selectedMember, field))) {
                if (!Object.hasOwn(selectedMember.projection[field], key)) { delete map[key]; continue; }
            }
            const supplies = suppliesByMap.get(map)?.get(key)?.supplies;
            if (supplies) map[key] = Object.freeze({ ...asRecord(entry), hostSupplies: publishPluginUiContributionSupplies(supplies) });
        }
    }

    const generation = resolveUnionGeneration(admittedContributing);
    const entryCount = Object.keys(translationsByPluginId).length
        + Object.keys(sessionHeaderActionsById).length
        + Object.keys(searchProvidersById).length
        + Object.keys(mediaSourcesById).length
        + Object.keys(hostedWebById).length
        + Object.keys(reactNativeBundlesById).length
        + Object.keys(surfacePlacementsById).length
        + Object.keys(openableContentViewersById).length
        + Object.keys(settingsGroupsById).length
        + Object.keys(settingsPagesById).length
        + Object.keys(actionsById).length
        + Object.keys(voiceProvidersById).length
        + Object.keys(dragSourcesById).length
        + Object.keys(workItemsById).length
        + Object.keys(dropTargetsById).length
        + Object.keys(resourcesById).length
        + Object.keys(inputTypesById).length
        + Object.keys(atmospherePicturesById).length
        + Object.keys(themesById).length
        + Object.keys(soundsById).length
        + Object.keys(registrySourcesById).length
        + Object.keys(subjectKindsById).length
        + Object.keys(storeKindsById).length
        + Object.keys(backupDestinationsById).length
        + Object.keys(machineRecipesById).length
        + Object.keys(machineSetupPresetsById).length
        + Object.keys(notificationCategoriesById).length
        + Object.keys(skillsById).length
        + Object.keys(listExtensionsById).length
        + Object.keys(composerControlsById).length
        + Object.keys(composerRegionsById).length
        + Object.keys(composerReferencesById).length
        + Object.keys(unknownEntriesById).length;

    if (generation === null && entryCount === 0) {
        // Every member is still an ungeneration-ed empty snapshot, which is what
        // the canonical empty model already IS. Returning the shared instance
        // keeps a loading union from reading as a projection REPLACEMENT and
        // needlessly invalidating the React Native runtime.
        return Object.freeze({
            pluginUiProjection: emptyProjection ?? EMPTY_PLUGIN_UI_PROJECTION,
            phase,
            hasEstablishingMembers,
            interactionEnabled,
            machineId: soleMember?.machineId ?? null,
            serverId: soleMember?.serverId ?? null,
            ...establishingFacts,
        });
    }

    const pluginUiProjection: PluginUiProjectionModel = Object.freeze({
        generation,
        installedPackagesById: Object.freeze(installedPackagesById),
        // Account-owned composers consume the same admitted declarations and
        // per-plugin supplies; Administration still selects execution origins.
        // Attachment state remains with its existing Session host consumers.
        composerAttachmentsById: Object.freeze({}),
        composerControlsById: Object.freeze(composerControlsById),
        composerRegionsById: Object.freeze(composerRegionsById),
        composerReferencesById: Object.freeze(composerReferencesById),
        // Provisioner catalogs remain owned by their machine projection; no
        // App-union consumer selects or executes these contributions.
        machineProvisionersById: EMPTY_PLUGIN_UI_PROJECTION.machineProvisionersById,
        translationsByPluginId: Object.freeze(translationsByPluginId),
        sessionHeaderActionsById: Object.freeze(sessionHeaderActionsById),
        searchProvidersById: Object.freeze(searchProvidersById),
        mediaSourcesById: Object.freeze(mediaSourcesById),
        hostedWebById: Object.freeze(hostedWebById),
        reactNativeBundlesById: Object.freeze(reactNativeBundlesById),
        surfacePlacementsById: Object.freeze(surfacePlacementsById),
        settingsGroupsById: Object.freeze(settingsGroupsById),
        settingsPagesById: Object.freeze(settingsPagesById),
        actionsById: Object.freeze(actionsById),
        voiceProvidersById: Object.freeze(voiceProvidersById),
        dragSourcesById: Object.freeze(dragSourcesById),
        workItemsById: Object.freeze(workItemsById),
        dropTargetsById: Object.freeze(dropTargetsById),
        resourcesById: Object.freeze(resourcesById),
        connectedAccountDescriptorsById: EMPTY_PLUGIN_UI_PROJECTION.connectedAccountDescriptorsById,
        accountProviderParsersById: EMPTY_PLUGIN_UI_PROJECTION.accountProviderParsersById,
        inputTypesById: Object.freeze(inputTypesById),
        atmospherePicturesById: Object.freeze(atmospherePicturesById),
        themesById: Object.freeze(themesById),
        soundsById: Object.freeze(soundsById),
        registrySourcesById: Object.freeze(registrySourcesById),
        subjectKindsById: Object.freeze(subjectKindsById),
        storeKindsById: Object.freeze(storeKindsById),
        backupDestinationsById: Object.freeze(backupDestinationsById),
        machineRecipesById: Object.freeze(machineRecipesById),
        machineSetupPresetsById: Object.freeze(machineSetupPresetsById),
        notificationCategoriesById: Object.freeze(notificationCategoriesById),
        skillsById: Object.freeze(skillsById),
        listExtensionsById: Object.freeze(listExtensionsById),
        openableContentViewersById: Object.freeze(openableContentViewersById),
        unknownEntriesById: Object.freeze(unknownEntriesById),
        transcriptActivitiesById: Object.freeze({}),
        sessionInfoSectionsById: Object.freeze({}),
    });

    return Object.freeze({
        pluginUiProjection,
        phase,
        unavailableReasonCode: soleMember?.unavailableReasonCode,
        hasEstablishingMembers,
        interactionEnabled,
        machineId: soleMember?.machineId ?? null,
        serverId: soleMember?.serverId ?? null,
        ...establishingFacts,
    });
}
