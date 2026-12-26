import { formatWithCachedDateTimeFormatter } from '@/utils/datetime/cachedIntlFormatters';
const LOCALE_DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = Object.freeze({
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
});
import * as React from 'react';
import { useUnistyles } from 'react-native-unistyles';

import type {
    SelectionListOption,
    SelectionListSectionDescriptor,
    SelectionListStep,
} from '@/components/ui/selectionList';
import { t } from '@/text';
import { usePreferredLanguage } from '@/text/usePreferredLanguage';
import type { Machine } from '@/sync/domains/state/storageTypes';
import type { ManagedSessionPlacementV1 } from '@happier-dev/protocol/teams/managedDefaults';
import type { MachineDisplayRenderable } from '@/sync/domains/machines/machineDisplayRenderable';
import { buildMachineOwnershipGroups, describeMachineSharedOwnership, describeMachineSharedGroupTitle } from '@/sync/domains/machines/machineOwnershipGroups';
import type {
    ServerScopedMachineGroup,
    ServerScopedMachinePresentation,
} from '@/components/sessions/new/hooks/machines/useServerScopedMachineOptions';

import {
    buildMachineSelectionBuckets,
    type MachineSelectionBucketId,
    type MachineSelectionFavoriteGroupPlacement,
} from './buildMachineSelectionBuckets';
import { MachineFavoriteStar, MachinePickerStatusLine, MachinePresenceDot, MachineRowMark, MachineSelectionRowAccessory, MachineStateTag } from './MachineSelectionRowAccessory';
import { MachinePickerColumnCaptions } from './MachineSelectionRowColumns';
import { describeMachinePresenceLine, describeMachineRuntimePresence, projectMachineManagedPresence } from '@/utils/sessions/machinePresenceLine';
import { formatLastSeen } from '@/utils/sessions/sessionUtils';
import { useDeviceType } from '@/utils/platform/responsive';
import { describeAsleepDestinationClause } from '@/components/settings/machines/managed/managedLifecyclePresentation';
import { formatOSPlatform } from '@/utils/sessions/sessionUtils';
import type { ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { takesPoolWorkAfterFullAccess } from '@/components/settings/machines/managed/managedMachineCreation';
import { useManagedMachineInventory } from '@/components/settings/machines/managed/useManagedMachineInventory';
import { useMachinePresets } from '@/components/settings/machines/managed/useMachinePresets';
import { MANAGED_PRESET_GLYPH } from '@/components/settings/machines/managed/useManagedProvisionerPresentation';
import { isOpenedManagedMachinePresetV1 } from '@/sync/ops/machines/machinePresetCollectionClient';
import type { MachineIsolationWorkKind } from '@/components/machines/security/isolation/machineIsolationChoices';
import { describeMachineRowIsolation, readMachineRowIsolation } from '@/components/sessions/new/placement/machineRowIsolation';
import {
    resolveMachinePoolRowUnavailableReason,
    resolveMachineDestinationPurposeEligibility,
    describeMachineDestinationEligibility,
    describeMachineDestinationWorkerFacts,
    describeMachineDestinationCopySetupAction,
    type MachineDestinationCopySetupAction,
    type MachineDestinationPlacementFacts,
    type MachineDestinationWorkerSubject,
    type MachinePoolRowUnavailableReason,
} from './buildMachineDestinationModel';
import { resolveMachinePickerPresence } from '../resolveMachinePickerPresence';
import type { MachineReachabilityScope } from '@/sync/domains/machines/reachability/machineReachability';
import { useServerCredentialAccountScopeBindings } from '@/sync/domains/scope/useServerCredentialAccountScopes';
import { areServerProfileIdentifiersEquivalent, resolveServerProfileScopeIdForIdentifier } from '@/sync/domains/server/serverProfiles';
import { Icon } from '@/components/ui/icons/Icon';
import { Text } from '@/components/ui/text/Text';
import type { MachinePoolViewV1} from '@happier-dev/protocol/machines/pools/v1';
import type { SessionAuthoringExecutionTargetV2 } from '@happier-dev/protocol/sessions/authoring/fieldCatalog';
import type { MachineDestinationPurposeV1 } from '@happier-dev/protocol/machines/pools';
import type { MachinePoolSelectionStatus } from '@/components/sessions/new/hooks/machines/useMachinePoolSelection';
import { useMachineDestinationWorkerStatus, type MachineDestinationWorkerPlacement } from '@/components/sessions/new/hooks/machines/useMachineDestinationWorkerStatus';
import type { MachinePoolListStatus } from '@/sync/store/domains/machinePools';
import type { MachinePoolFeatureStatus } from '@/sync/engine/machines/useMachinePoolProjections';
import {
    buildMachinePoolRowPresentations,
    describeMachinePoolAvailability,
    describeMachinePoolUnavailable,
    listMachinePoolComputerIds,
    resolveMachinePoolEnabledMemberLabels,
} from '@/components/machines/pools/machinePoolRowPresentation';
import type { RunnerArtifactTarget } from '@happier-dev/protocol/ephemeralRunner/runnerArtifact';
import { describeRunnerArtifactTarget } from '@/components/sessions/new/hooks/temporaryComputerTargetPresentation';
import {
    temporaryComputerTargetIdentity,
    temporaryComputerTargetOptionKey,
} from './temporaryComputerTargetIdentity';
import { showTemporaryComputerExpiryModal } from './TemporaryComputerExpiryModal';
import { foldOfflineWorkers, type LazyFoldedOfflineSection } from './foldOfflineWorkers';
import { useSelectionListSectionDisclosures } from '@/components/ui/selectionList/selectionListSectionDisclosure';
import { TextLinkButton } from '@/components/ui/buttons/TextLinkButton';
import { getMachineDisplayName, isMachineDisplayNamePending, resolveMachineDisplayNames } from '@/utils/sessions/machineDisplayNames';
import { SkeletonTitle } from '@/components/ui/lists/SkeletonRows';
import { ITEM_STATUS_SUBTITLE_MAX_LINES } from '@/components/ui/lists/itemTextClamp';
import { Typography } from '@/constants/Typography';
import { useMachinePresenceSnapshot } from '@/sync/domains/machines/reachability/useMachinePresenceSummary';
import {
    managedMachineSelectionOptionId,
    type ManagedMachineSelectionDraft,
    type ManagedMachineSelectionOffer,
} from './managedMachineSelection';
import { compileEntityListFilterV1 } from '@happier-dev/protocol/collections/filter/entityListFilterV1';
import {
    machinePickerKindAdapter,
    machinePickerKindFacts,
    readMachinePickerMachineKinds,
    readMachinePickerPresetKinds,
    type MachinePickerKind,
    type MachinePickerKindFacts,
    type MachinePickerKindFilter,
} from './machinePickerKind';

type MachineSelectionListModel = Readonly<{
    rootStep: SelectionListStep;
    presentationOptionIds: ReadonlySet<string>;
    selectedOptionId: string | null;
    /** Selected root option metadata remains available when its section is folded. */
    selectedOption: SelectionListOption | null;
    managedWakeByServerId: Readonly<Record<string, Readonly<Record<string, 'asleep' | 'starting'>>>>;
    /**
     * Machines whose only reason for not being selectable is that they are offline, per Home. A Machine
     * refused for locked content, pending access or a worker refusal keeps its own named reason and is
     * never listed, so a presentation that groups offline Machines cannot hide a repair reason.
     */
    offlineOnlyMachineIdsByServerId: Readonly<Record<string, ReadonlyArray<string>>>;
    /** Each machine, preset and pool the list holds, once, with its kinds: the Kind filter's held facts. */
    kindFacts: readonly MachinePickerKindFacts[];
}>;

export type ServerScopedMachinePoolGroup = Readonly<{
    serverId: string;
    /** Exact credential Account that owns this Home projection. */
    accountId: string | null;
    serverName: string;
    pools: ReadonlyArray<MachinePoolViewV1>;
    featureStatus?: MachinePoolFeatureStatus;
    status?: MachinePoolListStatus;
    projectionReady?: boolean;
}>;

export type ServerScopedMachinePoolSelection = Readonly<{
    serverId: string;
    accountId: string;
    pool: MachinePoolViewV1;
}>;

export type MachineSelectionDestination = Readonly<{
    id: string;
    label: string;
    subtitle: string;
    /** The destination's mark (an Agent's). */
    icon: React.ReactNode;
    selected: boolean;
    testID?: string;
    onSelect: () => void;
}>;

export type TemporaryComputerSelection = Readonly<{
    serverId: string;
    /** Exact platform projected by the authenticated Home publication owner. */
    artifactTarget: RunnerArtifactTarget | null;
    selected: boolean;
    workspace: Extract<SessionAuthoringExecutionTargetV2, { kind: 'temporary_computer' }>['workspace'] | null;
    /** Committed absolute package expiry, or undefined for the default (Never). */
    packageExpiresAt?: number;
    disabled?: boolean;
    unavailableText?: string;
    onRetry?: () => void;
    onSelect: (
        workspace: Extract<SessionAuthoringExecutionTargetV2, { kind: 'temporary_computer' }>['workspace'],
        packageExpiresAt: number | undefined,
    ) => void;
}>;

/**
 * Shortcuts for the optional absolute package expiry offered beside the starting
 * folder. They are conveniences, not the range: any future local moment is
 * reachable through the shared date/time editor beside them.
 *
 * Absolute by construction: the offset is resolved to an instant at the moment
 * the author picks it, so nothing downstream has to keep counting. `undefined`
 * is Never, the default, and stays the default unless the author says otherwise.
 */
const TEMPORARY_COMPUTER_EXPIRY_OFFSETS_MS = {
    inOneDay: 24 * 60 * 60 * 1000,
    inOneWeek: 7 * 24 * 60 * 60 * 1000,
} as const;

/** A row of the list: the machine the caller supplied, scoped to the Home that listed it. */
export type ScopedSelectionMachine<TMachine extends MachineDisplayRenderable = Machine> = TMachine & ServerScopedMachinePresentation;

/**
 * A consuming domain's own decision about whether a machine row can be chosen. When given, it
 * replaces the presence default (offline → disabled); `detail` is the row's reason whenever the row
 * is disabled or the machine is not currently online.
 */
export type MachineSelectionAvailability = Readonly<{
    selectable: boolean;
    detail?: string;
}>;

export type MachineSelectionPresentation = Readonly<{
    title?: string;
    subtitle?: string;
}>;

export function supportsManagedMachineSelection(purpose: MachineDestinationPurposeV1): boolean {
    return purpose === 'session' || purpose === 'finite' || purpose === 'service-start';
}

export type BuildMachineSelectionListModelParams<TMachine extends MachineDisplayRenderable = Machine> = Readonly<{
    purpose?: MachineDestinationPurposeV1;
    workerPlacement?: MachineDestinationWorkerPlacement;
    /** What a finite/service-start row is about, so a memory refusal can name its need. */
    workerSubject?: MachineDestinationWorkerSubject;
    resolveMachinePlacementFacts?: (machine: TMachine, serverId: string) => MachineDestinationPlacementFacts;
    groups: ReadonlyArray<ServerScopedMachineGroup<ScopedSelectionMachine<TMachine>>>;
    poolGroups?: ReadonlyArray<ServerScopedMachinePoolGroup>;
    selectedMachine: TMachine | null;
    selectedServerId: string | null;
    recentMachines: ReadonlyArray<TMachine>;
    favoriteMachines: ReadonlyArray<TMachine>;
    onSelectMachine: (machine: TMachine) => void;
    onSelectScopedMachine: (machine: ScopedSelectionMachine<TMachine>) => void;
    /** Domain-owned availability; omit it to keep the canonical presence rule. */
    resolveMachineAvailability?: (machine: TMachine, serverId: string) => MachineSelectionAvailability | undefined;
    /** Domain-owned naming or detail; omitted titles retain canonical Machine naming. */
    resolveMachinePresentation?: (machine: TMachine) => MachineSelectionPresentation;
    onSelectPool?: (selection: ServerScopedMachinePoolSelection) => void;
    poolSelectionStatus?: MachinePoolSelectionStatus;
    /** Re-reads the canonical Machine/Home projection after that projection failed. */
    onRefreshMachines?: () => void;
    /** The Pool a host holds itself (a Run's place), marked instead of a Machine. */
    selectedPool?: Readonly<{ serverId: string; poolId: string }> | null;
    /** Re-reads this Home's Pool projection through the canonical refresh owner. */
    onRefreshPools?: (serverId: string) => void;
    /** Opens the existing Machine Pool settings route for the exact Pool the user activated. */
    onOpenPoolSettings?: (target: Readonly<{ serverId: string; poolId: string }>) => void;
    /** Retires the failed Pool feedback so the exact Machine rows are the next choice. */
    onDismissPoolSelection?: () => void;
    serverId?: string | null;
    onToggleFavorite?: (machine: TMachine) => void;
    showFavorites: boolean;
    showRecent: boolean;
    showSearch: boolean;
    showCliGlyphs: boolean;
    autoDetectCliGlyphs: boolean;
    /** Present only after the canonical feature/capability/artifact decision resolves enabled. */
    temporaryComputers?: readonly TemporaryComputerSelection[];
    /** Accessible presets and one-off configuration, supplied by the managed projection owner. */
    managedMachines?: readonly ManagedMachineSelectionOffer[];
    /** The presets read failed: Presets says so in one row with Retry (machine-pick-1204 p-error). */
    managedMachinesFailure?: Readonly<{ onRetry: () => void }>;
    selectedManagedMachine?: ManagedMachineSelectionDraft | null;
    managedPlacementPreset?: Extract<ManagedSessionPlacementV1, { kind: 'preset' }> | null;
    /** Which default placed the preset ("Team default"): the matching row's trailing provenance. */
    managedPlacementSourceLabel?: string | null;
    /** Commits local reviewed intent only; explicit admission owns resource acquisition. */
    onSelectManagedMachine?: (draft: ManagedMachineSelectionDraft) => void;
    /** Opens the Machines presets (the managed group's trailing "Presets" destination). */
    onOpenManagedPresets?: () => void;
    /** Opens the Add a machine flow: the list's last row, "Connect a computer…" (lab m-pick). */
    onConnectMachine?: () => void;
    /**
     * Places that are not one of your Machines (an Agent's own cloud): one titled group after the Machines, before the
     * actions. Each row opens its own settings step in the host, so it carries a disclosure (providers-gaps r4 cl-list).
     */
    destinations?: readonly MachineSelectionDestination[];
    favoriteGroupPlacement?: MachineSelectionFavoriteGroupPlacement;
    testIdPrefix?: string;
    disableOfflineMachines?: boolean;
    includeSelectedUnavailableMachineId?: string | null;
    searchPlaceholder?: string;
    emptyStateLabel?: string;
    /**
     * The work a Session started here is (New Session: `sessions`): each reachable Machine row then ends with what
     * that work does there ("runs directly", lab machine-sandboxes-1115 scene 2). Hosts that start no Session omit it.
     */
    isolationWorkKind?: MachineIsolationWorkKind;
    /** Titles for the non-shared buckets; `null` leaves that bucket untitled. Shared buckets always name their owner. */
    sectionTitles?: Readonly<Partial<Record<Exclude<MachineSelectionBucketId, 'shared'>, string | null>>>;
    /**
     * The Kind filter (machine-pick-1204 p-filter): machine, preset and pool rows that miss it leave their sections,
     * and a section left empty goes. Rows that are not records (actions, a failed read) stay.
     */
    kindFilter?: MachinePickerKindFilter;
}>;


const NO_PRESET_SERVERS: readonly string[] = Object.freeze([]);
/** The column names on a picker section's header line (machine-pick-1204 p-cols). */
const MACHINE_PICKER_CAPTIONS = <MachinePickerColumnCaptions />;
/** A Presets header with no rows to name columns for still keeps "Presets · Manage" together, as its siblings do. */
const MACHINE_PICKER_NO_CAPTIONS = <></>;
const NO_OUTCOME_CLAUSE = (): string | null => null;
const NO_KIND_FACTS: readonly MachinePickerKindFacts[] = Object.freeze([]);
/** What a search that matched no machine says, above the actions it keeps. */
const describeNoMachineMatch = (): Readonly<{ label: string }> => ({ label: t('newSession.noMachinesMatch') });

/**
 * Each row's outcome clause from the isolation owner's synced policy. The preset names come from one read of the
 * Account's presets for the Homes that propose a sandbox, never one per row; no host clause, no read at all.
 */
function useMachineRowOutcomeClauses(groups: ReadonlyArray<ServerScopedMachineGroup<ScopedSelectionMachine<MachineDisplayRenderable>>>,
    workKind: MachineIsolationWorkKind | undefined): (serverId: string, machineId: string) => string | null {
    const rows = React.useMemo(() => workKind ? new Map(groups.flatMap(group => group.machines.map(machine =>
        [`${group.serverId}\u0000${machine.id}`, { serverId: group.serverId, row: readMachineRowIsolation(machine, workKind) }] as const))) : null,
    [groups, workKind]);
    const presetServerIds = React.useMemo(() => {
        if (!rows) return NO_PRESET_SERVERS;
        const ids = [...new Set([...rows.values()].flatMap(entry => entry.row && entry.row.kind !== 'directly' ? [entry.serverId] : []))];
        return ids.length > 0 ? ids : NO_PRESET_SERVERS;
    }, [rows]);
    const presets = useMachinePresets(presetServerIds);
    const language = usePreferredLanguage();
    return React.useMemo(() => {
        if (!rows) return NO_OUTCOME_CLAUSE;
        const clauses = new Map([...rows].map(([key, { serverId, row }]) => {
            if (!row) return [key, null] as const;
            const preset = row.kind === 'directly' ? undefined
                : presets.presetsByServerId[serverId]?.find(entry => entry.id === row.presetId);
            return [key, describeMachineRowIsolation(row, preset && isOpenedManagedMachinePresetV1(preset) ? preset.name : undefined)] as const;
        }));
        return (serverId: string, machineId: string) => clauses.get(`${serverId}\u0000${machineId}`) ?? null;
    }, [rows, presets.presetsByServerId, language]);
}

/** The host, when there is one; a machine's id is never its subtitle. */
function machineSubtitle(machine: MachineDisplayRenderable): string | undefined {
    return machine.metadata?.host || undefined;
}

/**
 * The machine row's second line (K1 picker anatomy): presence first ("Online", "Offline · last seen 4 days ago"), then
 * the row's own fact when it has one (a domain's reason, the Home's detail). In the composer picker
 * (machine-pick-1204 p-cols) a machine that is not online names
 * its state ("Asleep", "Offline") inline after its name, and the line under it keeps what follows ("Starts when you
 * send", "Last seen 2 h ago"). Online rows keep "Online · …" on the line, led by their dot. Only those two short words
 * stand beside the name: a state that is a reason ("Can't reach from this Home", "This machine no longer exists.",
 * "Starting maya-mbp…") leads the line under it with the dot instead, so the name keeps its width.
 */
function machineStatusParts(machine: MachineDisplayRenderable, scope: MachineReachabilityScope | null | undefined, detail: string | undefined,
    managedMachine: ManagedMachineV1 | undefined, ownerNamedByGroup: boolean, outcome: string | null | undefined,
    stateBesideName: boolean, selectable: boolean): Readonly<{ state: string | null; line: string; parts: readonly string[]; online: boolean; refused?: true }> {
    const presence = describeMachineRuntimePresence(machine, undefined, projectMachineManagedPresence(machine, managedMachine), scope);
    const shortState = presence.nativeState === 'stopped' ? presence.nativeWord ?? null
        : !presence.nativeWord && presence.lastSeenAt !== null ? t('machineDetailPage.offline') : null;
    if (stateBesideName && !presence.online && presence.status !== 'unknown' && shortState) {
        const ownership = ownerNamedByGroup ? null : describeMachineSharedOwnership(machine);
        const seen = presence.nativeWord || presence.lastSeenAt === null ? null
            : t('allMachines.lastSeen', { when: formatLastSeen(presence.lastSeenAt, false) });
        const line = [ownership, detail, seen].filter(Boolean).join(' · ');
        const capitalized = line ? line.charAt(0).toLocaleUpperCase() + line.slice(1) : '';
        return { state: shortState, line: capitalized, parts: capitalized ? [capitalized] : NO_STATUS_PARTS, online: false };
    }
    // An online machine says what it is ("Online · Linux", lab m-pick); an offline one keeps its
    // last-seen time as its only fact, so the line stays short.
    // A shared machine's ownership fact already names its platform ("Ben's · Linux"); say it once.
    // Under a group that already names the owner, the row reads like one of your own (FIN-DESIGN-REVIEW L5).
    const ownership = ownerNamedByGroup ? null : describeMachineSharedOwnership(machine);
    // What Send does there ends a reachable row in the OS fact's place, so the line stays short (lab scene 2); an
    // away one keeps its last-seen time alone, and one that can't be chosen starts nothing.
    const clause = presence.online && selectable ? outcome : null;
    const platform = presence.online && !ownership && !clause ? formatOSPlatform(machine.metadata?.platform ?? undefined) : '';
    // Highest priority first: a narrow row drops whole facts from the end (MachinePickerStatusLine), never clamps one.
    const parts = [presence.label, ownership, platform, detail, clause].filter((part): part is string => Boolean(part));
    // Why it can't be chosen is read whole, on as many lines as it takes: beside the columns it would be dropped first.
    return { state: null, line: parts.join(' · '), parts, online: presence.online, ...(!selectable && detail ? { refused: true as const } : {}) };
}

const NO_STATUS_PARTS: readonly string[] = Object.freeze([]);

function buildOptionTestID(testIdPrefix: string | undefined, machine: MachineDisplayRenderable): string | undefined {
    const normalized = typeof testIdPrefix === 'string' ? testIdPrefix.trim() : '';
    return normalized ? `${normalized}-option:${machine.id}` : undefined;
}

function buildReadinessTestID(testIdPrefix: string | undefined, machine: MachineDisplayRenderable): string | undefined {
    const normalized = typeof testIdPrefix === 'string' ? testIdPrefix.trim() : '';
    return normalized ? `${normalized}-readiness:${machine.id}` : undefined;
}

function poolOptionId(serverId: string, poolId: string): string {
    return `pool:${serverId}:${poolId}`;
}

function buildPoolOptionTestID(testIdPrefix: string | undefined, serverId: string, poolId: string): string | undefined {
    const normalized = typeof testIdPrefix === 'string' ? testIdPrefix.trim() : '';
    return normalized ? `${normalized}-pool-option:${serverId}:${poolId}` : undefined;
}

function buildPoolActionTestID(
    testIdPrefix: string | undefined,
    serverId: string,
    action: string,
): string | undefined {
    const normalized = typeof testIdPrefix === 'string' ? testIdPrefix.trim() : '';
    return normalized ? `${normalized}-pool-${action}:${serverId}` : undefined;
}

function poolMemberSummary(
    pool: MachinePoolViewV1,
    machines: ReadonlyArray<MachineDisplayRenderable> | null,
    options: Readonly<{ includeAvailability?: boolean; presetNames: ReadonlyMap<string, string> }>,
): string {
    // An unanswered Home census cannot establish that a member is absent.
    if (machines === null) return '';
    const memberLabels = resolveMachinePoolEnabledMemberLabels(pool, machines, { presetNames: options.presetNames });
    const members = memberLabels.join(', ');
    if (options.includeAvailability === false) return members;
    const availability = describeMachinePoolAvailability(pool.availability, pool.pool.members);
    return members ? `${members} · ${availability}` : availability;
}

/**
 * The row's truthful current state. A retained row belonging to a loading, signed-out or failed Home
 * must never advertise its cached connection summary as a current observation.
 */
/** The title slot of a Machine row whose name is still arriving: the loading rows' bar at the row title's line. */
const MACHINE_NAME_PENDING_TITLE = <SkeletonTitle lineHeight={Typography.variant('body').lineHeight as number} testID="machine-row-name-pending" />;
const CLOUD_COMPUTER_PENDING_LINE = <SkeletonTitle line="meta" lineHeight={Typography.variant('meta').lineHeight as number} />;

function poolRowUnavailableText(reason: MachinePoolRowUnavailableReason): string {
    switch (reason) {
        case 'homeSignedOut':
        case 'poolsSignedOut':
            return t('server.signedOut');
        case 'homeLoading':
        case 'poolsLoading':
            return t('common.loading');
        case 'homeFailed':
            return t('common.error');
        case 'poolsFailed':
            return t('machinePools.refreshFailed');
    }
}

function poolSelectionFeedback(
    status: MachinePoolSelectionStatus | undefined,
    serverId: string,
    accountId: string | null,
    poolId: string,
    restrictedComputers: () => boolean,
): string | null {
    if (
        !status
        || status.kind === 'idle'
        || status.serverId !== serverId
        || status.accountId !== accountId
        || status.poolId !== poolId
    ) return null;
    if (status.kind === 'resolving' || status.kind === 'start_preset') return t('machinePools.resolvingTarget');
    if (status.kind === 'error') return t('machinePools.resolveFailed');
    return describeMachinePoolUnavailable({ ...status, restrictedComputers: status.reason === 'maximum_reached' && restrictedComputers() });
}

function bucketTitle(bucketId: MachineSelectionBucketId): string {
    switch (bucketId) {
        case 'recent':
            return t('newSession.machinePicker.recentTitle');
        case 'favorites':
            return t('newSession.machinePicker.favoritesTitle');
        case 'all':
            // The person's own machines (lab m-pick): shared ones have their own section.
            return t('machines.destinations.yours');
        case 'shared':
            return describeMachineSharedGroupTitle(undefined);
    }
}


/** The row's own native power word (Asleep, Starting, Stopping) from the shared presence projection. */
function hasNativePowerWord(machine: MachineDisplayRenderable, managedMachine: ManagedMachineV1 | undefined): boolean {
    const state = projectMachineManagedPresence(machine, managedMachine)?.offline?.state;
    return state === 'stopped' || state === 'starting' || state === 'stopping';
}

/** A Session row on an asleep Machine that Send does not start: what does start it (UI refinements 2026-11-24). */
function describeAsleepRowReason(machine: MachineDisplayRenderable, purpose: MachineDestinationPurposeV1): string | undefined {
    if (purpose !== 'session' || projectMachineManagedPresence(machine)?.offline?.state !== 'stopped') return undefined;
    return describeAsleepDestinationClause({ startsOnSend: false, runtime: machine.managedInputRuntime, shared: machine.isShared === true });
}

/**
 * Presence is the Machine's only blocker: it is offline and nothing else (content, access, a worker's
 * own refusal) stands between it and the destination. The one decision both the row reason and the
 * offline grouping read.
 */
function isBlockedOnlyByPresence(
    eligibility: ReturnType<typeof resolveMachineDestinationPurposeEligibility>,
    presence: ReturnType<typeof resolveMachinePickerPresence>,
): boolean {
    if (presence.status !== 'offline') return false;
    return eligibility.eligible ? !eligibility.managedWake
        : eligibility.reason === 'worker_status_unavailable';
}

/**
 * Whether a row can be chosen, and the reason it shows. Presence is the default; a consuming domain's
 * decision replaces it, and its reason is shown whenever the row is disabled or the machine is not
 * online, so an offline row the domain keeps selectable still says why.
 */
function resolveRowAvailability<TMachine extends MachineDisplayRenderable>(
    machine: TMachine,
    serverId: string,
    resolveMachineAvailability: BuildMachineSelectionListModelParams<TMachine>['resolveMachineAvailability'],
    purpose: MachineDestinationPurposeV1,
    resolveMachinePlacementFacts: BuildMachineSelectionListModelParams<TMachine>['resolveMachinePlacementFacts'],
    workerSubject: MachineDestinationWorkerSubject | undefined,
    scope: MachineReachabilityScope | null | undefined,
): Readonly<{ selectable: boolean; reason?: string; copySetupAction?: MachineDestinationCopySetupAction }> {
    const eligibility = resolveMachineDestinationPurposeEligibility(purpose, resolveMachinePlacementFacts?.(machine, serverId), machine, scope);
    const presence = resolveMachinePickerPresence(machine, undefined, scope);
    // An asleep row that Send does not start says what does, from the power presenter (not a failure).
    const asleepReason = describeAsleepRowReason(machine, purpose);
    if (!eligibility.eligible) {
        // An offline machine answers no worker status; its presence line already says why it can't be chosen.
        return { selectable: false, reason: (eligibility.reason === 'new_session_wake_unavailable' ? asleepReason : undefined)
            ?? (isBlockedOnlyByPresence(eligibility, presence) ? asleepReason : describeMachineDestinationEligibility(eligibility, machine, workerSubject, purpose)),
            ...(eligibility.reason === 'needs_copy' ? { copySetupAction: eligibility.action } : {}) };
    }
    const decided = resolveMachineAvailability?.(machine, serverId);
    // An eligible worker row says its current load (or that it is unknown), never a guessed zero.
    if (!decided) {
        const selectable = presence.selectable || !!eligibility.managedWake;
        return {
            selectable,
            reason: describeMachineDestinationWorkerFacts(eligibility, workerSubject, purpose)
                ?? (!selectable ? asleepReason : undefined)
                ?? (!selectable && presence.status === 'unknown' ? t('common.unavailable') : undefined),
        };
    }
    return {
        selectable: decided.selectable,
        reason: !decided.selectable ? decided.detail ?? t('common.unavailable')
            : !presence.selectable ? decided.detail : undefined,
    };
}

function copySetupOption(
    action: MachineDestinationCopySetupAction | undefined,
    workspace: MachineDestinationWorkerPlacement['workspace'] | undefined,
    machine: MachineDisplayRenderable,
    testID: string | undefined,
): Partial<Pick<SelectionListOption, 'expandedContent' | 'expandedContentVisibility' | 'expandedContentInset'>> {
    if (!action || !workspace) return {};
    const presentation = describeMachineDestinationCopySetupAction(action, {
        serverId: workspace.serverId, workspaceId: workspace.refId, machineId: action.workerCopy.sourceMachineId,
    }, getMachineDisplayName(machine) ?? machine.id);
    return {
        expandedContent: () => <TextLinkButton {...presentation} tone="strong" testID={testID ? `${testID}.setUpCopy` : undefined} />,
        expandedContentVisibility: 'always',
        expandedContentInset: 'text',
    };
}

type RetainedMachineOption = Readonly<{ facts: readonly unknown[]; option: SelectionListOption }>;

/**
 * Keep the row's option when every fact it was built from stands. A retained row's handlers re-check its availability
 * with the resolvers that produced those facts: equal facts mean the row answers the same today.
 */
function retainMachineRowOption(
    previous: ReadonlyMap<string, RetainedMachineOption>,
    next: Map<string, RetainedMachineOption>,
    key: string,
    facts: readonly unknown[],
    build: () => SelectionListOption,
): SelectionListOption {
    const held = previous.get(key);
    const retained = held && held.facts.length === facts.length && held.facts.every((fact, index) => Object.is(fact, facts[index])) ? held : null;
    const entry = retained ?? { facts, option: build() };
    next.set(key, entry);
    return entry.option;
}

export function useMachineSelectionListModel<TMachine extends MachineDisplayRenderable = Machine>(
    params: BuildMachineSelectionListModelParams<TMachine>,
): MachineSelectionListModel {
    const language = usePreferredLanguage();
    const purpose = params.purpose ?? 'session';
    const managedHomes = React.useMemo(() => params.groups.map(group => group.serverId), [params.groups]);
    const bindings = useServerCredentialAccountScopeBindings(managedHomes);
    const scopeForServer = React.useCallback((serverId: string) => {
        const binding = bindings.get(resolveServerProfileScopeIdForIdentifier(serverId));
        return binding?.isCurrent() ? binding.scope : null;
    }, [bindings]);
    const { machinesByEnrolledMachineIdByServerId, entries: managedEntries } = useManagedMachineInventory(managedHomes);
    const managedEntry = params.workerPlacement ? managedEntries[params.workerPlacement.workspace.serverId] : undefined;
    const demandedWorkerFacts = useMachineDestinationWorkerStatus({ purpose, workerPlacement: params.workerPlacement, groups: params.groups,
        managedMachines: managedEntry?.status === 'ready' ? managedEntry.machines : undefined });
    const resolveMachinePlacementFacts = params.workerPlacement && (purpose === 'finite' || purpose === 'service-start')
        ? demandedWorkerFacts : params.resolveMachinePlacementFacts;
    const { theme } = useUnistyles();
    const readPresenceMachines = React.useCallback(() => params.groups.flatMap(group => group.machines), [params.groups]);
    const readPresence = React.useCallback((nowMs: number) => JSON.stringify(params.groups.map(group =>
        group.machines.map(machine => describeMachinePresenceLine(machine, nowMs, undefined, scopeForServer(group.serverId))),
    )), [params.groups, scopeForServer]);
    // The same owner that admits requests wakes the row's label, disabled state
    // and buckets on recovery/withdrawal/expiry without rebuilding on heartbeats.
    const presenceTargets = React.useMemo(() => params.groups.map(group => ({ serverId: group.serverId,
        machineIds: group.machines.map(machine => machine.id) })), [params.groups]);
    const presenceKey = useMachinePresenceSnapshot(readPresenceMachines, readPresence, presenceTargets);
    const outcomeClauseFor = useMachineRowOutcomeClauses(params.groups, params.isolationWorkKind);
    // The composer picker's columns (machine-pick-1204 p-cols); a phone collapses each row's to one trailing fact.
    const phone = useDeviceType() === 'phone';
    const pickerColumns = React.useMemo(() => purpose === 'session' ? { phone } : undefined, [phone, purpose]);
    // The Kind filter (machine-pick-1204 p-filter), compiled once per change; null while nothing is on.
    const kindFilter = params.kindFilter;
    const matchesKind = React.useMemo(() => kindFilter && Object.keys(kindFilter).length > 0
        ? compileEntityListFilterV1(machinePickerKindAdapter.registry, kindFilter) : null, [kindFilter]);

    // The row handlers are BEHAVIOUR, not data, so they are held in a ref and
    // invoked through stable wrappers instead of being memo dependencies.
    //
    // The machine popover builds its content through
    // `renderContent({ requestClose, maxHeight })`, which the floating overlay
    // re-invokes with fresh inline arrows on every render while the popover is
    // open (at minimum once more when the measured placement lands). With the
    // raw handlers in the dependency list, each of those passes rebuilt the
    // whole step tree — every option object plus its `icon` and
    // `rightAccessory` elements — so React lost element identity for every row
    // and re-rendered each row's Phosphor icon, readiness accessory and CLI
    // glyphs subtree instead of skipping them. Only the DATA inputs below may
    // invalidate the model; a replaced handler is picked up through the ref on
    // the next activation.
    const handlersRef = React.useRef({
        purpose,
        onSelectMachine: params.onSelectMachine,
        onSelectScopedMachine: params.onSelectScopedMachine,
        onSelectPool: params.onSelectPool,
        onToggleFavorite: params.onToggleFavorite,
        temporaryComputers: params.temporaryComputers,
        managedMachines: params.managedMachines,
        onSelectManagedMachine: params.onSelectManagedMachine,
        onOpenManagedPresets: params.onOpenManagedPresets,
        onConnectMachine: params.onConnectMachine,
        onRefreshMachines: params.onRefreshMachines,
        onRefreshPools: params.onRefreshPools,
        onOpenPoolSettings: params.onOpenPoolSettings,
        onDismissPoolSelection: params.onDismissPoolSelection,
        destinations: params.destinations,
    });
    React.useEffect(() => {
        handlersRef.current = {
            purpose,
            onSelectMachine: params.onSelectMachine,
            onSelectScopedMachine: params.onSelectScopedMachine,
            onSelectPool: params.onSelectPool,
            onToggleFavorite: params.onToggleFavorite,
            temporaryComputers: params.temporaryComputers,
            managedMachines: params.managedMachines,
            onSelectManagedMachine: params.onSelectManagedMachine,
            onOpenManagedPresets: params.onOpenManagedPresets,
            onConnectMachine: params.onConnectMachine,
            onRefreshMachines: params.onRefreshMachines,
            onRefreshPools: params.onRefreshPools,
            onOpenPoolSettings: params.onOpenPoolSettings,
            onDismissPoolSelection: params.onDismissPoolSelection,
            destinations: params.destinations,
        };
    });
    const selectMachine = React.useCallback((machine: TMachine) => {
        handlersRef.current.onSelectMachine(machine);
    }, []);
    const selectScopedMachine = React.useCallback((machine: ScopedSelectionMachine<TMachine>) => {
        handlersRef.current.onSelectScopedMachine(machine);
    }, []);
    const toggleFavorite = React.useCallback((machine: TMachine) => {
        handlersRef.current.onToggleFavorite?.(machine);
    }, []);
    const selectPool = React.useCallback((selection: ServerScopedMachinePoolSelection) => {
        handlersRef.current.onSelectPool?.(selection);
    }, []);
    const refreshMachines = React.useCallback(() => {
        handlersRef.current.onRefreshMachines?.();
    }, []);
    const refreshPools = React.useCallback((serverId: string) => {
        handlersRef.current.onRefreshPools?.(serverId);
    }, []);
    const openPoolSettings = React.useCallback((target: Readonly<{ serverId: string; poolId: string }>) => {
        handlersRef.current.onOpenPoolSettings?.(target);
    }, []);
    const dismissPoolSelection = React.useCallback(() => {
        handlersRef.current.onDismissPoolSelection?.();
    }, []);
    // The Pool asked for a new machine: open that preset's own review once its offer is here. The review closes the picker.
    const poolStart = params.poolSelectionStatus?.kind === 'start_preset' ? params.poolSelectionStatus : null;
    const poolStartOffer = poolStart ? params.managedMachines?.find(offer => offer.presetId === poolStart.presetId) : undefined;
    // The preset can't be used here right now: its row's own reason, else the Pool's plain failure.
    const poolStartBlocked = poolStart && params.managedMachines && (!poolStartOffer || poolStartOffer.disabled)
        ? poolStartOffer?.unavailableText ?? t('machinePools.resolveFailed') : null;
    const openedPoolStartRef = React.useRef<typeof poolStart>(null);
    React.useEffect(() => {
        if (!poolStart || !poolStartOffer?.onSelect || poolStartOffer.disabled || openedPoolStartRef.current === poolStart) return;
        openedPoolStartRef.current = poolStart;
        poolStartOffer.onSelect({ poolId: poolStart.poolId });
        dismissPoolSelection();
    }, [dismissPoolSelection, poolStart, poolStartOffer]);
    const openManagedPresets = React.useCallback(() => {
        handlersRef.current.onOpenManagedPresets?.();
    }, []);
    const connectMachine = React.useCallback(() => {
        handlersRef.current.onConnectMachine?.();
    }, []);
    const selectManagedMachine = React.useCallback((offerId: string) => {
        if (!supportsManagedMachineSelection(handlersRef.current.purpose)) return;
        const offer = handlersRef.current.managedMachines?.find((candidate) => candidate.id === offerId);
        if (!offer || offer.disabled) return;
        if (offer.draft) handlersRef.current.onSelectManagedMachine?.(offer.draft);
        else offer.onSelect?.();
    }, []);
    // Pending expiry choice for the target the user is currently configuring.
    // It never survives a different target: an expiry is meaningful only
    // together with the platform and folder it is committed with. The write here
    // and the read in `selectTemporaryComputer` go through the one canonical
    // target identity, because two hand-rolled joins already drifted apart once
    // and silently threw the author's chosen expiry away on commit.
    const [pendingExpiry, setPendingExpiry] = React.useState<Readonly<{
        identity: string;
        /** Which offered shortcut produced `expiresAt`, or `null` for Never or a custom instant. */
        offset: string | null;
        expiresAt: number | undefined;
    }> | null>(null);
    const selectTemporaryComputer = React.useCallback((
        serverId: string,
        artifactTarget: RunnerArtifactTarget,
        workspace: Extract<SessionAuthoringExecutionTargetV2, { kind: 'temporary_computer' }>['workspace'],
    ) => {
        const candidate = handlersRef.current.temporaryComputers?.find((entry) => (
            entry.serverId === serverId && entry.artifactTarget === artifactTarget
        ));
        if (!candidate) return;
        const identity = temporaryComputerTargetIdentity(serverId, artifactTarget);
        candidate.onSelect(
            workspace,
            pendingExpiry?.identity === identity ? pendingExpiry.expiresAt : candidate.packageExpiresAt,
        );
    }, [pendingExpiry]);
    // Presence (not identity) of the favorite handler is a real render input:
    // `MachineSelectionRowAccessory` only paints the star when it receives one.
    const favoriteToggle = typeof params.onToggleFavorite === 'function'
        ? toggleFavorite
        : undefined;
    // Presence (not identity) of each recovery handler is a real render input: the picker only
    // offers an action a host can actually perform.
    const hasRefreshMachines = typeof params.onRefreshMachines === 'function';
    const hasRefreshPools = typeof params.onRefreshPools === 'function';
    const hasOpenPoolSettings = typeof params.onOpenPoolSettings === 'function';
    const hasDismissPoolSelection = typeof params.onDismissPoolSelection === 'function';
    const hasSelectManagedMachine = typeof params.onSelectManagedMachine === 'function';
    const hasOpenManagedPresets = typeof params.onOpenManagedPresets === 'function';
    const hasConnectMachine = typeof params.onConnectMachine === 'function';

    // Each row's handlers are reached through `handlersRef`, so only row facts may rebuild the model:
    // the popover overlay re-invokes its content per render and rebuilds these rows with fresh closures.
    const temporaryComputersKey = JSON.stringify(params.temporaryComputers ?? null);
    const destinationsKey = JSON.stringify(params.destinations?.map(({ id, label, subtitle, selected, testID }) => [id, label, subtitle, selected, testID]) ?? null);
    const destinationIcons = React.useRef(params.destinations);
    destinationIcons.current = params.destinations;
    // Compute managed wake and offline-only classification once per fleet snapshot so folded
    // offline rows are not materialized into full SelectionListOptions until expanded or searched.
    const { managedWakeByServerId, offlineOnlyMachineIdsByServerId } = React.useMemo(() => {
        const wakeByServer: Record<string, Record<string, 'asleep' | 'starting'>> = {};
        const offlineByServer: Record<string, string[]> = {};
        for (const group of params.groups) {
            const scope = scopeForServer(group.serverId);
            const enrolledById = machinesByEnrolledMachineIdByServerId[group.serverId];
            const wakeMap: Record<string, 'asleep' | 'starting'> = {};
            const offlineIds: string[] = [];
            for (const machine of group.machines) {
                const eligibility = resolveMachineDestinationPurposeEligibility(
                    purpose,
                    resolveMachinePlacementFacts?.(machine, group.serverId),
                    machine,
                    scope,
                );
                if (eligibility.eligible && eligibility.managedWake) {
                    wakeMap[machine.id] = eligibility.managedWake;
                }
                // A machine with a native power word (Asleep, Starting, Stopping) is not offline: it stays named in place,
                // as in the rail, and is never counted under "N machines offline".
                if (!hasNativePowerWord(machine, enrolledById?.[machine.id])
                    && isBlockedOnlyByPresence(eligibility, resolveMachinePickerPresence(machine, undefined, scope))) {
                    offlineIds.push(machine.id);
                }
            }
            wakeByServer[group.serverId] = wakeMap;
            offlineByServer[group.serverId] = offlineIds;
        }
        return { managedWakeByServerId: wakeByServer, offlineOnlyMachineIdsByServerId: offlineByServer };
    },
    // Request reachability changes presence without any Machine row change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params.groups, purpose, resolveMachinePlacementFacts, presenceKey, scopeForServer, machinesByEnrolledMachineIdByServerId]);

    // A real arrival for one Machine rebuilds this model; every row whose facts stand keeps its option, so the
    // list redraws only the rows that changed (its row retention compares options by identity).
    const rowOptionsRef = React.useRef<Map<string, RetainedMachineOption> | null>(null);
    const model = React.useMemo(() => {
        // Only existing Machine drafts and managed configuration/draft offers are presentation.
        // Pool resolution, enrollment, acquisition and favourite accessories stay outside this set.
        const presentationOptionIds = new Set<string>();
        const lazyFoldedBySectionId = new Map<string, LazyFoldedOfflineSection>();
        const deferredSelectedOption: { resolve: (() => SelectionListOption) | null } = { resolve: null };
        const previousRowOptions = rowOptionsRef.current ?? (rowOptionsRef.current = new Map<string, RetainedMachineOption>());
        const nextRowOptions = new Map<string, RetainedMachineOption>();
        rowOptionsRef.current = nextRowOptions;
        const inputPlaceholder = params.showSearch
            ? params.searchPlaceholder ?? t('newSession.machinePicker.searchPlaceholder')
            : undefined;

        /**
         * One Pool-section builder for both presentations. Recovery lives beside the row that
         * failed, and every action is a direct call into an existing owner — the canonical Pool
         * refresh, the Machine Pool settings route, or clearing the pending selection — rather than
         * a recovery queue, backoff timer or second status store.
         */
        const buildPoolSectionOptions = (
            poolGroup: ServerScopedMachinePoolGroup,
            group: ServerScopedMachineGroup<ScopedSelectionMachine<TMachine>>,
            iconSize: number,
        ): SelectionListOption[] => {
            // A settled feature-off Home has no Pool destinations and no Pool
            // operation to offer, exactly as Machine Pool Settings decides for the
            // same state. Advertising a permanently dead section — on every
            // supported older Home and every operator opt-out — would regress the
            // exact-Machine picker and contradict the sibling surface.
            if (poolGroup.featureStatus === 'disabled') return [];
            const unavailableReason = resolveMachinePoolRowUnavailableReason({ group, poolGroup });
            const presetNames = new Map((params.managedMachines ?? []).flatMap(offer => offer.presetId ? [[offer.presetId, offer.title] as const] : []));
            const memberMachines = group.loading || group.signedOut || group.error ? null : group.machines;
            // Feedback belongs to exactly one activated row on one Home; every other row keeps its
            // own state, so a pending or failed selection never repaints an unrelated Home.
            const selection = params.poolSelectionStatus;
            const status = selection
                && selection.kind !== 'idle'
                && selection.serverId === poolGroup.serverId
                && selection.accountId === poolGroup.accountId
                ? selection
                : null;
            const options: SelectionListOption[] = buildMachinePoolRowPresentations(
                poolGroup.pools,
                (pool) => poolMemberSummary(pool, memberMachines, { presetNames }),
            ).map(({ view: pool, identityDetail, accessibilityName }) => {
                const resolving = (status?.kind === 'resolving' || status?.kind === 'start_preset' && !poolStartBlocked) && status.poolId === pool.pool.id;
                // A non-current Home reports why, instead of repeating a retained connection count
                // as though it were observed just now.
                const summary = unavailableReason === null
                    ? poolMemberSummary(pool, memberMachines, { presetNames })
                    : [poolMemberSummary(pool, memberMachines, { includeAvailability: false, presetNames }), poolRowUnavailableText(unavailableReason)]
                        .filter(Boolean).join(' · ');
                const feedback = status?.kind === 'start_preset' && status.poolId === pool.pool.id && poolStartBlocked ? poolStartBlocked : poolSelectionFeedback(
                    status ?? undefined,
                    poolGroup.serverId,
                    poolGroup.accountId,
                    pool.pool.id,
                    () => listMachinePoolComputerIds(pool).some(id => takesPoolWorkAfterFullAccess(memberMachines?.find(machine => machine.id === id),
                        machinesByEnrolledMachineIdByServerId[poolGroup.serverId]?.[id], poolGroup.accountId!)),
                );
                return {
                    id: poolOptionId(poolGroup.serverId, pool.pool.id),
                    testID: buildPoolOptionTestID(params.testIdPrefix, poolGroup.serverId, pool.pool.id),
                    label: pool.pool.name,
                    subtitle: feedback ?? [summary, identityDetail].filter(Boolean).join(' · '),
                    accessibilityLabel: [
                        accessibilityName,
                        feedback ?? summary,
                        params.groups.length > 1 ? poolGroup.serverName : null,
                    ].filter(Boolean).join('. '),
                    icon: <Icon name="desktop" size={iconSize} color={theme.colors.text.secondary} />,
                    loading: resolving,
                    disabled: unavailableReason !== null || resolving || !poolGroup.accountId,
                    onSelect: () => {
                        if (unavailableReason !== null) return;
                        if (!poolGroup.accountId) return;
                        selectPool({ serverId: poolGroup.serverId, accountId: poolGroup.accountId, pool });
                    },
                } satisfies SelectionListOption;
            });

            // Status rows explain why this exact Home currently contributes no Pool destinations.
            // They are deliberately ordinary disabled options: the shared destination-count owner
            // continues to count only actual Machines, Pools and Temporary computers.
            // A settled feature-off Home already returned above, so this only explains an error. A still-loading
            // answer adds no row: a section whose existence is unknown never heads the list (most Accounts have no
            // Pools, so it would vanish a moment later).
            const readFailedWithNoPools = poolGroup.pools.length === 0
                && (poolGroup.featureStatus === 'error' || poolGroup.status === 'error');
            if (hasOpenPoolSettings && status?.kind === 'unavailable' && status.reason === 'empty') {
                options.push({
                    id: `pool-settings:${poolGroup.serverId}`,
                    testID: buildPoolActionTestID(params.testIdPrefix, poolGroup.serverId, 'settings'),
                    label: t('machinePools.openSettings'),
                    icon: <Icon name="gear" size={iconSize} color={theme.colors.text.secondary} />,
                    onSelect: () => openPoolSettings({ serverId: poolGroup.serverId, poolId: status.poolId }),
                });
            }
            const refreshOwner = unavailableReason === 'homeFailed'
                ? (hasRefreshMachines ? 'machines' : null)
                : hasRefreshPools && (
                    readFailedWithNoPools
                    || unavailableReason === 'poolsFailed'
                    || status?.kind === 'error'
                    || (status?.kind === 'unavailable' && status.reason !== 'empty')
                )
                    ? 'pools'
                    : null;
            // One cause, one row: what failed in words, and Retry at the row's end; the whole row retries.
            const refreshFailed = readFailedWithNoPools || unavailableReason === 'poolsFailed' || unavailableReason === 'homeFailed';
            if (refreshOwner) {
                options.push({
                    id: `pool-refresh:${poolGroup.serverId}`,
                    testID: buildPoolActionTestID(params.testIdPrefix, poolGroup.serverId, 'refresh'),
                    label: refreshFailed ? t('machinePools.refreshFailed') : t('common.refresh'),
                    ...(refreshFailed ? {
                        accessibilityLabel: `${t('machinePools.refreshFailed')} ${t('common.retry')}`,
                        rightAccessory: <Text variant="label" style={{ color: theme.colors.text.primary }}>{t('common.retry')}</Text>,
                    } : {}),
                    icon: <Icon name={refreshFailed ? 'desktop' : 'arrow-clockwise'} size={iconSize} color={theme.colors.text.secondary} />,
                    onSelect: refreshOwner === 'machines'
                        ? refreshMachines
                        : () => refreshPools(poolGroup.serverId),
                });
            } else if (readFailedWithNoPools) {
                options.push({
                    id: `pool-status:${poolGroup.serverId}`,
                    testID: buildPoolActionTestID(params.testIdPrefix, poolGroup.serverId, 'status'),
                    label: t('machinePools.refreshFailed'),
                    accessibilityLabel: t('machinePools.refreshFailed'),
                    disabled: true,
                    icon: <Icon name="desktop" size={iconSize} color={theme.colors.text.secondary} />,
                });
            }
            if (hasDismissPoolSelection
                && status?.kind === 'unavailable'
                && (status.reason === 'no_available_machine' || status.reason === 'maximum_reached')) {
                options.push({
                    id: `pool-pick-machine:${poolGroup.serverId}`,
                    testID: buildPoolActionTestID(params.testIdPrefix, poolGroup.serverId, 'pick-machine'),
                    label: t('machinePools.pickSpecificMachine'),
                    icon: <Icon name="desktop" size={iconSize} color={theme.colors.text.secondary} />,
                    onSelect: () => dismissPoolSelection(),
                });
            }
            return options;
        };
        const poolGroups = params.poolGroups ?? [];
        const hasPools = poolGroups.some((group) => group.pools.length > 0);
        const keepKinds = (kinds: readonly MachinePickerKind[]) => matchesKind === null
            || matchesKind(machinePickerKindFacts('', kinds)) === 'match';
        const keepMachine = (serverId: string, machine: TMachine) => keepKinds(readMachinePickerMachineKinds(
            machine.isShared === true, machinesByEnrolledMachineIdByServerId[serverId]?.[machine.id]));
        const keepPools = keepKinds(['pool']);
        const temporaryComputers = purpose === 'session' ? params.temporaryComputers ?? [] : [];
        const managedMachines = supportsManagedMachineSelection(purpose) ? params.managedMachines ?? [] : [];
        for (const offer of managedMachines) presentationOptionIds.add(offer.id);
        const managedPlacementPreset = params.managedPlacementPreset;
        const managedOptionId = supportsManagedMachineSelection(purpose) && params.selectedManagedMachine
            ? managedMachineSelectionOptionId(params.selectedManagedMachine.selection)
            : supportsManagedMachineSelection(purpose) && managedPlacementPreset
                ? managedMachines.find(offer => offer.homeId === managedPlacementPreset.homeId
                    && offer.presetId === managedPlacementPreset.presetId)?.id ?? null
                : null;
        const heldPool = params.selectedPool;
        // A host may name this Home by another of its identifiers than the listed group does.
        const heldOptionId = heldPool ? poolOptionId(params.poolGroups?.find(group => areServerProfileIdentifiersEquivalent(group.serverId, heldPool.serverId))?.serverId
            ?? heldPool.serverId, heldPool.poolId) : managedOptionId;
        // Provenance sits on the inherited preset's row only (owner ruling 2026-11-16), never on the chip.
        const inheritedPresetOptionId = !params.selectedManagedMachine && params.managedPlacementSourceLabel ? managedOptionId : null;
        // "Connect a computer…" closes the New machine group (lab m-pick): the other way to add a machine.
        const connectMachineOption: SelectionListOption | null = purpose === 'session' && hasConnectMachine
            ? {
                id: 'connect-machine',
                testID: params.testIdPrefix ? `${params.testIdPrefix}-connect-machine` : undefined,
                label: t('managedMachines.picker.connectComputer'),
                subtitle: t('managedMachines.picker.connectComputerHelp'),
                icon: <Icon name="plus" size={24} color={theme.colors.text.secondary} />,
                onSelect: connectMachine,
            }
            : null;
        // No machine yet (58d AF1): the picker asks where to run in two groups, using one you have (first, so it is the
        // highlighted row and offers that arrive later stand under it) and creating one in the cloud; once a machine exists, "Connect a machine…" is the list's last row, its own group (lab m-pick).
        const noMachineYet = purpose === 'session' && !hasPools
            && params.groups.every((group) => !group.loading && !group.signedOut && !group.error && group.machines.length === 0);
        const buildManagedOfferOption = (offer: ManagedMachineSelectionOffer): SelectionListOption => ({
            id: offer.id,
            testID: params.testIdPrefix ? `${params.testIdPrefix}-${offer.id}` : undefined,
            label: offer.title,
            subtitle: offer.unavailableText ?? (purpose === 'finite'
                ? [offer.subtitle, t('managedMachines.picker.createdOnRun')].filter(Boolean).join(' · ')
                : offer.subtitle),
            // The drawn line names the provider first (lab m-pick); an unavailable offer says only why,
            // and that reason is the row's status: it takes the status allowance instead of being cut.
            ...(offer.unavailableText !== undefined ? { subtitleLines: ITEM_STATUS_SUBTITLE_MAX_LINES }
                : pickerColumns && offer.columnsLine ? { subtitleContent: offer.columnsLine }
                : offer.subtitleLine ? { subtitleContent: offer.subtitleLine(
                    purpose === 'finite' ? t('managedMachines.picker.createdOnRun') : undefined) } : {}),
            // The composer picker names the preset's kind beside its name ("Vercel sandbox", machine-pick-1204 p-cols).
            ...(pickerColumns && offer.kindTag ? { titleAccessory: offer.kindTag } : {}),
            // A preset carries its provider's mark; "One-off machine…" reads as making a new one.
            icon: offer.mark ?? <Icon name={offer.kind === 'one-off' ? 'plus-circle' : offer.kind === 'cloud' ? 'cloud' : MANAGED_PRESET_GLYPH} size={24} color={theme.colors.text.secondary} />,
            ...(offer.id === inheritedPresetOptionId ? { rightAccessory: (
                <Text variant="meta" style={{ color: theme.colors.text.secondary }}>{params.managedPlacementSourceLabel}</Text>
            ) } : pickerColumns && offer.columns ? { rightAccessory: offer.columns } : {}),
            disabled: offer.disabled === true || (offer.draft
                ? !hasSelectManagedMachine
                : !offer.onSelect),
            onSelect: () => selectManagedMachine(offer.id),
        } satisfies SelectionListOption);
        // The composer picker (machine-pick-1204, approved): saved presets are their own section after Favorites, and
        // "One-off machine…" joins the actions group that ends the list. A failed read is one row in Presets, with Retry.
        const presetsFirstClass = pickerColumns !== undefined && !noMachineYet && managedMachines.length > 0;
        // The computers this Home provides are a group of their own: what is said under them holds for them alone.
        const cloudOffers = managedMachines.filter(offer => offer.kind === 'cloud');
        const madeOffers = cloudOffers.length === 0 ? managedMachines : managedMachines.filter(offer => offer.kind !== 'cloud');
        // A read that failed is one row with Retry in the group it left empty.
        const buildReadFailureOption = (id: string, label: string, onRetry: () => void): SelectionListOption => ({
            id,
            testID: params.testIdPrefix ? `${params.testIdPrefix}-${id}` : undefined,
            label,
            accessibilityLabel: `${label} ${t('common.retry')}`,
            icon: <Icon name="warning" size={20} color={theme.colors.text.secondary} />,
            rightAccessory: <Text variant="label" style={{ color: theme.colors.text.primary }}>{t('common.retry')}</Text>,
            onSelect: onRetry,
        });
        const cloudNote = cloudOffers.find(offer => offer.sectionNote !== undefined)?.sectionNote;
        const cloudComputerSection: SelectionListSectionDescriptor | null = cloudOffers.length > 0 && keepKinds(['cloud']) ? {
            kind: 'static',
            id: 'cloud-computers',
            title: t('cloudComputers.titlePlural'),
            ...(pickerColumns && cloudOffers.some(offer => offer.columns) ? { rightAccessory: MACHINE_PICKER_CAPTIONS } : {}),
            ...(cloudNote === undefined ? {} : { resultHint: cloudNote, whileSearching: 'matches' as const }),
            options: cloudOffers.map(offer => offer.read === 'failed'
                ? buildReadFailureOption(offer.id, offer.title, () => selectManagedMachine(offer.id))
                : { ...buildManagedOfferOption(offer),
                    // A Team's name is what tells two entries apart: it wraps instead of being cut.
                    ...(offer.read === 'pending' ? { labelContent: MACHINE_NAME_PENDING_TITLE, subtitleContent: CLOUD_COMPUTER_PENDING_LINE }
                        : { labelLines: 2 }) }),
        } : null;
        const presetOffers = presetsFirstClass ? madeOffers.filter(offer => offer.kind !== 'one-off'
            && keepKinds(readMachinePickerPresetKinds(offer.provisionerKind))) : madeOffers;
        const oneOffOffer = presetsFirstClass ? managedMachines.find(offer => offer.kind === 'one-off') ?? null : null;
        const presetsFailure = presetsFirstClass ? params.managedMachinesFailure : undefined;
        const presetsFailureOption = presetsFailure
            ? buildReadFailureOption('managed-presets-failed', t('machinePresets.loadFailedShort'), presetsFailure.onRetry) : null;
        // Under a Kind filter, Presets with no matching preset leave the list; a failed read still says so.
        const managedMachineSection: SelectionListSectionDescriptor | null = presetsFirstClass
            && (matchesKind === null || presetOffers.length > 0 || presetsFailureOption !== null) ? {
            kind: 'static',
            id: 'managed-machines',
            title: t('machinePresets.short'),
            ...(presetsFailureOption ? {} : { count: presetOffers.length }),
            ...(hasOpenManagedPresets ? { action: {
                label: t('machinePresets.manage'), onPress: openManagedPresets,
                testID: params.testIdPrefix ? `${params.testIdPrefix}-managed-presets` : undefined,
            } } : {}),
            rightAccessory: !presetsFailureOption && presetOffers.length > 0 ? MACHINE_PICKER_CAPTIONS : MACHINE_PICKER_NO_CAPTIONS,
            // The empty hint helps browsing only: a search leaves Presets out when it has none.
            ...(!presetsFailureOption && presetOffers.length === 0 ? { resultHint: t('machinePresets.empty'), whileSearching: 'hide' as const } : {}),
            options: presetsFailureOption ? [presetsFailureOption] : presetOffers.map(buildManagedOfferOption),
        } : !presetsFirstClass && madeOffers.length > 0
            ? {
                kind: 'static',
                id: 'managed-machines',
                title: t(noMachineYet ? 'managedMachines.picker.createInCloud' : 'newSession.managedMachine.title'),
                ...(hasOpenManagedPresets ? { action: {
                    label: t('machinePresets.short'), onPress: openManagedPresets,
                    testID: params.testIdPrefix ? `${params.testIdPrefix}-managed-presets` : undefined,
                } } : {}),
                options: madeOffers.map(buildManagedOfferOption),
            }
            : null;
        const connectSection: SelectionListSectionDescriptor | null = !connectMachineOption ? null
            : noMachineYet ? { kind: 'static', id: 'use-one-you-have', title: t('managedMachines.picker.useOneYouHave'), options: [connectMachineOption] }
            : { kind: 'static', id: 'connect', options: [connectMachineOption] };
        const temporaryComputer = temporaryComputers.find((candidate) => candidate.selected) ?? null;
        const temporaryComputerRowKey = (candidate: TemporaryComputerSelection): string => (
            candidate.artifactTarget ?? 'unavailable'
        );
        const temporaryComputerOptionId = temporaryComputer?.disabled
            ? `temporary-computer:${temporaryComputer.serverId}:${temporaryComputerRowKey(temporaryComputer)}`
            : temporaryComputer?.workspace
            ? `temporary-computer-workspace:${temporaryComputer.serverId}:${temporaryComputerRowKey(temporaryComputer)}:${temporaryComputer.workspace.kind}`
            : null;
        const temporaryComputerExpirySection = (
            candidate: TemporaryComputerSelection & { artifactTarget: RunnerArtifactTarget },
        ): SelectionListSectionDescriptor => {
            const identity = temporaryComputerTargetIdentity(candidate.serverId, candidate.artifactTarget);
            const optionKey = temporaryComputerTargetOptionKey(candidate.serverId, candidate.artifactTarget);
            const pending = pendingExpiry?.identity === identity ? pendingExpiry : null;
            const current = pending ? pending.expiresAt : candidate.packageExpiresAt;
            const optionId = (suffix: string) => `temporary-computer-expiry:${optionKey}:${suffix}`;
            return {
                kind: 'static',
                id: 'expiry',
                title: t('newSession.temporaryComputer.expiry.title'),
                // The one rendered indicator of what is currently chosen. Options
                // carry no `selected` flag because `SelectionListOption` has none
                // and nothing reads one — a per-row marker there was never shown.
                resultHint: current === undefined
                    ? t('newSession.temporaryComputer.expiry.never')
                    : t('newSession.temporaryComputer.expiry.expiresAt', { date: formatWithCachedDateTimeFormatter(current, undefined, LOCALE_DATE_TIME_OPTIONS) }),
                options: [{
                    id: optionId('never'),
                    label: t('newSession.temporaryComputer.expiry.never'),
                    subtitle: t('newSession.temporaryComputer.expiry.neverDetail'),
                    icon: <Icon name="infinity" size={24} color={theme.colors.text.secondary} />,
                    onSelect: () => setPendingExpiry({ identity, offset: null, expiresAt: undefined }),
                }, ...Object.entries(TEMPORARY_COMPUTER_EXPIRY_OFFSETS_MS).map(([offset, offsetMs]) => ({
                    id: optionId(offset),
                    label: t(`newSession.temporaryComputer.expiry.${offset}` as Parameters<typeof t>[0]),
                    icon: <Icon name="clock" size={24} color={theme.colors.text.secondary} />,
                    // Resolved to an absolute instant here, once, by the author.
                    // Nothing downstream counts anything down.
                    onSelect: () => setPendingExpiry({ identity, offset, expiresAt: Date.now() + offsetMs }),
                } satisfies SelectionListOption)), {
                    // The shortcuts are conveniences; this is the actual contract —
                    // an optional expiry the author states exactly, in their own
                    // local time, with no ceiling and nothing counting down.
                    id: optionId('custom'),
                    label: t('newSession.temporaryComputer.expiry.custom'),
                    subtitle: current !== undefined && pending?.offset == null
                        ? t('newSession.temporaryComputer.expiry.expiresAt', { date: formatWithCachedDateTimeFormatter(current, undefined, LOCALE_DATE_TIME_OPTIONS) })
                        : undefined,
                    icon: <Icon name="calendar" size={24} color={theme.colors.text.secondary} />,
                    onSelect: () => {
                        void (async () => {
                            const chosen = await showTemporaryComputerExpiryModal({
                                nowMs: Date.now(),
                                ...(current !== undefined ? { currentExpiresAt: current } : {}),
                            });
                            // Backing out of the editor is not a change of mind
                            // about the expiry that was already chosen.
                            if (chosen === null) return;
                            setPendingExpiry({ identity, offset: null, expiresAt: chosen });
                        })();
                    },
                } satisfies SelectionListOption],
            };
        };
        const buildTemporaryComputerWorkspaceStep = (
            candidate: TemporaryComputerSelection & { artifactTarget: RunnerArtifactTarget },
        ): SelectionListStep => ({
            id: `temporary-computer-workspace:${temporaryComputerTargetOptionKey(candidate.serverId, candidate.artifactTarget)}`,
            title: t('newSession.temporaryComputer.workspace.title'),
            sections: [temporaryComputerExpirySection(candidate), {
                kind: 'static',
                id: 'workspace',
                // The folder belongs to the endpoint, not to the author: the
                // generic working-directory copy read as if the creator were
                // picking their own, on the one screen where the distinction
                // decides who chooses.
                title: t('newSession.temporaryComputer.workspace.title'),
                // Same contract as the expiry section above — one rendered
                // indicator of the committed answer, because `SelectionListOption`
                // carries no per-row selected flag.
                ...(candidate.workspace === null ? {} : {
                    resultHint: candidate.workspace.kind === 'endpoint_home'
                        ? t('newSession.temporaryComputer.target.workspaceHome')
                        : t('newSession.temporaryComputer.target.workspaceChoose'),
                }),
                options: [{
                    id: `temporary-computer-workspace:${candidate.serverId}:${candidate.artifactTarget}:choose_on_endpoint`,
                    label: t('newSession.temporaryComputer.target.workspaceChoose'),
                    subtitle: t('newSession.temporaryComputer.workspace.chooseRecommended'),
                    icon: <Icon name="folder" size={24} color={theme.colors.text.secondary} />,
                    onSelect: () => selectTemporaryComputer(
                        candidate.serverId,
                        candidate.artifactTarget,
                        { kind: 'choose_on_endpoint' },
                    ),
                }, {
                    id: `temporary-computer-workspace:${candidate.serverId}:${candidate.artifactTarget}:endpoint_home`,
                    label: t('newSession.temporaryComputer.target.workspaceHome'),
                    subtitle: t('newSession.temporaryComputer.workspace.homeDetail'),
                    icon: <Icon name="house" size={24} color={theme.colors.text.secondary} />,
                    onSelect: () => selectTemporaryComputer(
                        candidate.serverId,
                        candidate.artifactTarget,
                        { kind: 'endpoint_home' },
                    ),
                }],
            }],
        });
        const temporaryComputerOptions: SelectionListOption[] = temporaryComputers.map((candidate) => {
            const rowKey = temporaryComputerRowKey(candidate);
            const id = `temporary-computer:${candidate.serverId}:${rowKey}`;
            const artifactTarget = candidate.artifactTarget;
            const selectable = candidate.disabled !== true && artifactTarget !== null;
            return {
                id,
                testID: params.testIdPrefix
                    ? `${params.testIdPrefix}-temporary-computer:${candidate.serverId}:${rowKey}`
                    : undefined,
                // A platform row names the platform a person recognizes, never the
                // wire identifier: `darwin-arm64` is an artifact target, not a
                // destination anybody asked for.
                label: temporaryComputers.length === 1 || candidate.artifactTarget === null
                    ? t('newSession.temporaryComputer.title')
                    : describeRunnerArtifactTarget(candidate.artifactTarget),
                // An explained row keeps its explanation as the subtitle: the
                // reason a destination cannot be used is the most useful thing
                // the row can say, whether the block is eligibility or readiness.
                subtitle: candidate.unavailableText
                    ?? (temporaryComputers.length === 1
                        ? t('newSession.temporaryComputer.subtitle')
                        : t('newSession.temporaryComputer.platformSubtitle')),
                ...(candidate.unavailableText !== undefined ? { subtitleLines: ITEM_STATUS_SUBTITLE_MAX_LINES } : {}),
                accessibilityLabel: artifactTarget
                    ? `${t('newSession.temporaryComputer.title')}. ${describeRunnerArtifactTarget(artifactTarget)}`
                    : t('newSession.temporaryComputer.title'),
                icon: <Icon name="desktop" size={24} color={theme.colors.text.secondary} />,
                disabled: !selectable,
                ...(selectable && artifactTarget !== null
                    ? { openStep: buildTemporaryComputerWorkspaceStep({ ...candidate, artifactTarget }) }
                    : {}),
            } satisfies SelectionListOption;
        });
        // The retry belongs to whichever row is currently unusable, not only to a
        // row the draft already selected: an unavailable destination the user has
        // never chosen still needs a way back.
        const temporaryComputerRetrySource = temporaryComputers.find((candidate) => (
            candidate.disabled === true && candidate.onRetry !== undefined
        )) ?? null;
        // One failure, one row: the failed row says why, and Retry is the section's action (as Presets
        // is New machine's) rather than a second option row (DRA D13).
        const temporaryComputerRetry = temporaryComputerRetrySource?.onRetry
            ? {
                label: t('common.retry'),
                onPress: temporaryComputerRetrySource.onRetry,
                ...(params.testIdPrefix
                    ? { testID: `${params.testIdPrefix}-temporary-computer-retry:${temporaryComputerRetrySource.serverId}` }
                    : {}),
            }
            : null;
        const temporaryComputerRows: SelectionListOption[] = temporaryComputers.length === 1
            ? temporaryComputerOptions
            : [{
                id: 'temporary-computer',
                label: t('newSession.temporaryComputer.publishedTitle'),
                subtitle: t('newSession.temporaryComputer.subtitle'),
                icon: <Icon name="desktop" size={24} color={theme.colors.text.secondary} />,
                openStep: {
                    id: 'temporary-computer-platform',
                    title: t('newSession.temporaryComputer.choosePlatform'),
                    sections: [{ kind: 'static', id: 'platforms', options: temporaryComputerOptions }],
                },
            }];
        // In the composer picker a Temporary computer is the actions group's last row; a chosen one that can't be
        // checked keeps its own titled section, where its Retry stands.
        const temporaryComputerJoinsActions = presetsFirstClass && temporaryComputers.length > 0 && temporaryComputerRetry === null;
        const temporaryComputerSection: SelectionListSectionDescriptor | null = temporaryComputers.length > 0 && !temporaryComputerJoinsActions
            ? {
                kind: 'static',
                id: 'temporary-computer',
                title: t('newSession.temporaryComputer.publishedTitle'),
                ...(temporaryComputerRetry ? { action: temporaryComputerRetry } : {}),
                options: temporaryComputerRows,
            }
            : null;
        // The actions group that ends the composer picker, unpinned and untitled (machine-pick-1204):
        // One-off machine… · Connect a machine… · Temporary computer.
        const actionRows = presetsFirstClass ? [
            ...(oneOffOffer ? [buildManagedOfferOption(oneOffOffer)] : []),
            ...(connectMachineOption ? [connectMachineOption] : []),
            ...(temporaryComputerJoinsActions ? temporaryComputerRows : []),
        ] : [];
        const destinations = purpose === 'session' ? destinationIcons.current ?? [] : [];
        const destinationSection: SelectionListSectionDescriptor | null = destinations.length === 0 ? null : {
            kind: 'static',
            id: 'destinations',
            title: t('newSession.cloudWhere.inTheCloud'),
            options: destinations.map((destination) => ({
                id: `destination:${destination.id}`,
                ...(destination.testID ? { testID: destination.testID } : {}),
                label: destination.label,
                subtitle: destination.subtitle,
                icon: destination.icon,
                selected: destination.selected,
                disclosure: true,
                onSelect: () => handlersRef.current.destinations?.find(entry => entry.id === destination.id)?.onSelect(),
            } satisfies SelectionListOption)),
        };
        const tailSections: readonly (SelectionListSectionDescriptor | null)[] = presetsFirstClass
            // A search keeps the actions whole: what can be made when nothing matches (machine-pick-1204 p-filter).
            ? [destinationSection, actionRows.length > 0 ? { kind: 'static', id: 'actions', options: actionRows, whileSearching: 'keep' } : null, temporaryComputerSection]
            : [...(noMachineYet ? [connectSection] : []), destinationSection, cloudComputerSection, managedMachineSection, temporaryComputerSection,
                ...(noMachineYet ? [] : [connectSection])];
        if (params.groups.length === 0 && !hasPools) {
            return {
                presentationOptionIds,
                lazyFoldedBySectionId,
                resolveDeferredSelectedOption: deferredSelectedOption.resolve,
                selectedOptionId: heldOptionId ?? (temporaryComputer?.selected ? temporaryComputerOptionId : null),
                rootStep: {
                    id: 'machine-root',
                    inputPlaceholder,
                    emptyStateLabel: params.emptyStateLabel ?? t('newSession.noMachinesFound'),
                    emptyStateForQuery: describeNoMachineMatch,
                    sections: [...(presetsFirstClass ? [cloudComputerSection, managedMachineSection] : []), ...tailSections].filter(
                        (section) => section !== null,
                    ),
                },
            };
        }

        if (params.groups.length === 1 && !params.groups[0]!.loading && !params.groups[0]!.signedOut
            && !(params.groups[0]!.error && params.groups[0]!.machines.length === 0)) {
            const group = params.groups[0]!;
            const machineNames = resolveMachineDisplayNames(group.machines);
            const bucketModel = buildMachineSelectionBuckets<TMachine>({
                scope: scopeForServer(group.serverId),
                machines: group.machines,
                recentMachines: params.recentMachines,
                favoriteMachines: params.favoriteMachines,
                showFavorites: params.showFavorites,
                showRecent: params.showRecent,
                disableOfflineMachines: params.disableOfflineMachines ?? true,
                favoriteGroupPlacement: params.favoriteGroupPlacement,
                includeSelectedUnavailableMachineId: params.includeSelectedUnavailableMachineId,
            });

            const offlineIdSet = new Set(offlineOnlyMachineIdsByServerId[group.serverId] ?? []);
            const sections: SelectionListSectionDescriptor[] = bucketModel.buckets.flatMap((unfiltered) => {
                const bucket = matchesKind === null ? unfiltered
                    : { ...unfiltered, machines: unfiltered.machines.filter((machine) => keepMachine(group.serverId, machine)) };
                if (bucket.machines.length === 0 && matchesKind !== null) return [];
                const sectionId = bucket.key ?? bucket.id;
                const buildBucketOption = (machine: TMachine): SelectionListOption => {
                    const availability = resolveRowAvailability(machine, group.serverId, params.resolveMachineAvailability, purpose, resolveMachinePlacementFacts, params.workerSubject, scopeForServer(group.serverId));
                    const presentation = params.resolveMachinePresentation?.(machine);
                    const isFavorite = bucketModel.favoriteMachineIdSet.has(machine.id);
                    const copySetupKey = availability.copySetupAction ? JSON.stringify(availability.copySetupAction) : null;
                    const status = machineStatusParts(machine, scopeForServer(group.serverId), availability.reason ?? presentation?.subtitle,
                        machinesByEnrolledMachineIdByServerId[group.serverId]?.[machine.id], bucket.id === 'shared',
                        outcomeClauseFor(group.serverId, machine.id), pickerColumns !== undefined, availability.selectable);
                    return retainMachineRowOption(previousRowOptions, nextRowOptions, `${group.serverId}|${bucket.id}|${machine.id}`, [
                        machine, group.serverId, params.serverId, presentation?.title, presentation?.subtitle, machineNames.get(machine.id),
                        availability.selectable, availability.reason, copySetupKey, params.workerPlacement?.workspace,
                        machinesByEnrolledMachineIdByServerId[group.serverId]?.[machine.id], bucket.id === 'shared', isFavorite,
                        params.showCliGlyphs, params.autoDetectCliGlyphs, params.showFavorites, favoriteToggle, params.testIdPrefix, scopeForServer(group.serverId),
                        outcomeClauseFor(group.serverId, machine.id), pickerColumns, status.state, status.line, status.online,
                    ], () => {
                        return {
                        id: machine.id,
                        testID: buildOptionTestID(params.testIdPrefix, machine),
                        label: presentation?.title ?? machineNames.get(machine.id) ?? machine.id,
                        // A name still arriving holds the title slot with the quiet bar (the name owner decides), never "Loading…".
                        ...(!presentation?.title && isMachineDisplayNamePending(machine) ? { labelContent: MACHINE_NAME_PENDING_TITLE } : {}),
                        labelEllipsizeMode: 'middle',
                        subtitle: status.line,
                        ...(status.refused ? { subtitleLines: 0 } : pickerColumns && status.online ? { subtitleContent: (
                            <MachinePickerStatusLine serverId={group.serverId} machineId={machine.id} parts={status.parts} />
                        ) } : {}),
                        ...(status.state !== null ? { titleAccessory: (
                            <MachineStateTag machine={machine} serverId={group.serverId} word={status.state}
                                readinessTestID={buildReadinessTestID(params.testIdPrefix, machine)} />
                        ) } : { subtitleLeading: (
                            <MachinePresenceDot
                                machine={machine}
                                serverId={group.serverId}
                                readinessTestID={buildReadinessTestID(params.testIdPrefix, machine)}
                            />
                        ) }),
                        icon: (
                            <MachineRowMark
                                machineId={machine.id}
                                platform={machine.metadata?.platform ?? null}
                                serverId={group.serverId}
                                managedMachine={machinesByEnrolledMachineIdByServerId[group.serverId]?.[machine.id]}
                                size={24}
                            />
                        ),
                        disabled: !availability.selectable,
                        ...copySetupOption(availability.copySetupAction, params.workerPlacement?.workspace, machine, buildOptionTestID(params.testIdPrefix, machine)),
                        rightAccessory: (
                            <MachineSelectionRowAccessory
                                machine={machine}
                                serverId={params.serverId}
                                showCliGlyphs={params.showCliGlyphs}
                                autoDetectCliGlyphs={params.autoDetectCliGlyphs}
                                showFavoriteToggle={params.showFavorites}
                                isFavorite={isFavorite}
                                onToggleFavorite={favoriteToggle}
                                columns={pickerColumns}
                            />
                        ),
                        // In the composer picker's roster the star takes the check's slot, so the columns keep one edge.
                        ...(pickerColumns && params.showFavorites && favoriteToggle ? { rosterMark: (
                            <MachineFavoriteStar machine={machine} isFavorite={isFavorite} onToggleFavorite={favoriteToggle} />
                        ) } : {}),
                        onSelect: () => {
                            if (!resolveRowAvailability(machine, group.serverId, params.resolveMachineAvailability, purpose, resolveMachinePlacementFacts, params.workerSubject, scopeForServer(group.serverId)).selectable) return;
                            selectMachine(machine);
                        },
                    } satisfies SelectionListOption;
                    });
                };
                for (const machine of bucket.machines) presentationOptionIds.add(machine.id);
                const offlineMachines = bucket.machines.filter((machine) => offlineIdSet.has(machine.id));
                let options: SelectionListOption[];
                if (offlineMachines.length >= 2) {
                    const visibleMachines = bucket.machines.filter((machine) => !offlineIdSet.has(machine.id));
                    options = visibleMachines.map(buildBucketOption);
                    lazyFoldedBySectionId.set(sectionId, {
                        count: offlineMachines.length,
                        resolveOptions: () => offlineMachines.map(buildBucketOption),
                    });
                    if (!managedOptionId && !temporaryComputer?.selected && params.selectedMachine
                        && offlineIdSet.has(params.selectedMachine.id)) {
                        const selectedOffline = offlineMachines.find((machine) => machine.id === params.selectedMachine!.id);
                        if (selectedOffline) {
                            deferredSelectedOption.resolve = () => buildBucketOption(selectedOffline);
                        }
                    }
                } else {
                    options = bucket.machines.map(buildBucketOption);
                }
                return [{
                    kind: 'static',
                    id: sectionId,
                    title: bucket.id === 'shared'
                        ? describeMachineSharedGroupTitle(bucket.custodian)
                        : params.sectionTitles?.[bucket.id] === null ? undefined
                        : params.sectionTitles?.[bucket.id] ?? bucketTitle(bucket.id),
                    // The composer picker counts each group but Recent, and names the columns on its header line.
                    ...(pickerColumns && bucket.id !== 'recent' ? { count: bucket.machines.length } : {}),
                    ...(pickerColumns ? { rightAccessory: MACHINE_PICKER_CAPTIONS } : {}),
                    options,
                } satisfies SelectionListSectionDescriptor];
            });
            const poolGroup = keepPools ? poolGroups.find((candidate) => candidate.serverId === group.serverId) : undefined;
            const poolOptions = poolGroup ? buildPoolSectionOptions(poolGroup, group, 24) : [];
            // Pools follow your machines and shared ones (lab m-pick): a Pool whose machines are all offline must not
            // push the selected, online machine below the fold.
            if (poolOptions.length > 0) {
                sections.push({
                    kind: 'static',
                    id: 'machine-pools',
                    title: t('machinePools.title'),
                    options: poolOptions,
                });
            }
            // Machines that exist come first; machines that don't exist yet follow: New machine
            // (presets, a one-off), a Temporary computer, then connecting one closes the list (lab m-pick).
            if (presetsFirstClass && managedMachineSection) {
                // An empty Presets only teaches ("Save the choices you use…"), so it follows the machines it would
                // otherwise outrank; Presets with something to choose keep their place after Favorites and Recent (R4-3).
                const after = presetOffers.length === 0 && !presetsFailureOption ? sections.length - 1
                    : Math.max(sections.findIndex(section => section.id === 'favorites'), sections.findIndex(section => section.id === 'recent'));
                sections.splice(after + 1, 0, managedMachineSection);
            }
            if (presetsFirstClass && cloudComputerSection) {
                sections.splice(Math.max(sections.findIndex(section => section.id === 'favorites'),
                    sections.findIndex(section => section.id === 'recent')) + 1, 0, cloudComputerSection);
            }
            for (const section of tailSections) if (section) sections.push(section);

            return {
                presentationOptionIds,
                lazyFoldedBySectionId,
                resolveDeferredSelectedOption: deferredSelectedOption.resolve,
                selectedOptionId: heldOptionId ?? (temporaryComputer?.selected
                    ? temporaryComputerOptionId
                    : params.selectedMachine?.id ?? null),
                rootStep: {
                    id: 'machine-root',
                    inputPlaceholder,
                    emptyStateLabel: params.emptyStateLabel ?? t('newSession.noMachinesFound'),
                    emptyStateForQuery: describeNoMachineMatch,
                    sections,
                },
            };
        }

        const sections: SelectionListSectionDescriptor[] = params.groups.flatMap((group) => {
            // Under a Kind filter only the matching machines stay; a settled Home left with none says nothing.
            const settled = !group.loading && !group.signedOut && !(group.error && group.machines.length === 0);
            const groupMachines = matchesKind === null || !settled ? group.machines
                : group.machines.filter((machine) => keepMachine(group.serverId, machine));
            const machinesShown = matchesKind === null || !settled || groupMachines.length > 0;
            let options: SelectionListOption[];
            if (group.loading) {
                options = [{
                    id: `server:${group.serverId}:loading`,
                    label: t('common.loading'),
                    disabled: true,
                }];
            } else if (group.signedOut) {
                options = [{
                    id: `server:${group.serverId}:signed-out`,
                    label: t('server.signedOut'),
                    disabled: true,
                }];
            } else if (group.error && group.machines.length === 0) {
                options = [{
                    id: `server:${group.serverId}:error`,
                    label: t('common.unavailable'),
                    disabled: true,
                }];
            } else if (group.machines.length === 0) {
                options = [{
                    id: `server:${group.serverId}:empty`,
                    label: t('newSession.noMachinesFound'),
                    disabled: true,
                }];
            } else {
                const machineNames = resolveMachineDisplayNames(group.machines);
                options = groupMachines.map((machine) => {
                    const availability = resolveRowAvailability(machine, group.serverId, params.resolveMachineAvailability, purpose, resolveMachinePlacementFacts, params.workerSubject, scopeForServer(group.serverId));
                    const presentation = params.resolveMachinePresentation?.(machine);
                    presentationOptionIds.add(`${group.serverId}::${machine.id}`);
                    // Any shared machine splits this Home's rows into groups named by owner.
                    const status = machineStatusParts(machine, scopeForServer(group.serverId),
                        availability.reason ?? presentation?.subtitle ?? (presentation?.title === undefined ? machineSubtitle(machine) : undefined),
                        machinesByEnrolledMachineIdByServerId[group.serverId]?.[machine.id], machine.isShared === true,
                        outcomeClauseFor(group.serverId, machine.id), pickerColumns !== undefined, availability.selectable);
                    return retainMachineRowOption(previousRowOptions, nextRowOptions, `${group.serverId}::${machine.id}`, [
                        machine, group.serverId, presentation?.title, presentation?.subtitle, machineNames.get(machine.id),
                        availability.selectable, availability.reason, JSON.stringify(availability.copySetupAction ?? null), params.workerPlacement?.workspace,
                        machinesByEnrolledMachineIdByServerId[group.serverId]?.[machine.id], params.testIdPrefix, scopeForServer(group.serverId),
                        outcomeClauseFor(group.serverId, machine.id), pickerColumns, status.state, status.line, status.online,
                    ], () => {
                        return {
                        id: `${group.serverId}::${machine.id}`,
                        testID: buildOptionTestID(params.testIdPrefix, machine),
                        label: presentation?.title ?? machineNames.get(machine.id) ?? machine.id,
                        // A name still arriving holds the title slot with the quiet bar (the name owner decides), never "Loading…".
                        ...(!presentation?.title && isMachineDisplayNamePending(machine) ? { labelContent: MACHINE_NAME_PENDING_TITLE } : {}),
                        labelEllipsizeMode: 'middle',
                        subtitle: status.line,
                        ...(status.refused ? { subtitleLines: 0 } : pickerColumns && status.online ? { subtitleContent: (
                            <MachinePickerStatusLine serverId={group.serverId} machineId={machine.id} parts={status.parts} />
                        ) } : {}),
                        // The composer picker reads the same on every Home (machine-pick-1204 p-cols): the state beside the
                        // name, then CPU · Memory · Disk free through the row accessory's columns.
                        ...(status.state !== null ? { titleAccessory: (
                            <MachineStateTag machine={machine} serverId={group.serverId} word={status.state}
                                readinessTestID={buildReadinessTestID(params.testIdPrefix, machine)} />
                        ) } : { subtitleLeading: (
                            <MachinePresenceDot
                                machine={machine}
                                serverId={group.serverId}
                                readinessTestID={buildReadinessTestID(params.testIdPrefix, machine)}
                            />
                        ) }),
                        icon: (
                            <MachineRowMark
                                machineId={machine.id}
                                platform={machine.metadata?.platform ?? null}
                                serverId={group.serverId}
                                managedMachine={machinesByEnrolledMachineIdByServerId[group.serverId]?.[machine.id]}
                                size={pickerColumns ? 24 : 20}
                            />
                        ),
                        disabled: !availability.selectable,
                        ...copySetupOption(availability.copySetupAction, params.workerPlacement?.workspace, machine, buildOptionTestID(params.testIdPrefix, machine)),
                        ...(pickerColumns ? { rightAccessory: (
                            <MachineSelectionRowAccessory machine={machine} serverId={group.serverId} showCliGlyphs={false}
                                autoDetectCliGlyphs={false} showFavoriteToggle={false} isFavorite={false} columns={pickerColumns} />
                        ) } : {}),
                        onSelect: () => {
                            if (!resolveRowAvailability(machine, group.serverId, params.resolveMachineAvailability, purpose, resolveMachinePlacementFacts, params.workerSubject, scopeForServer(group.serverId)).selectable) return;
                            selectScopedMachine(machine);
                        },
                    } satisfies SelectionListOption;
                    });
                });
            }

            const captions = pickerColumns && groupMachines.length > 0 && settled ? { rightAccessory: MACHINE_PICKER_CAPTIONS } : {};
            const machineSection: SelectionListSectionDescriptor = {
                kind: 'static',
                id: `server:${group.serverId}`,
                title: group.serverName,
                count: group.loading || group.signedOut || group.error ? undefined : groupMachines.length,
                ...captions,
                options,
            };
            const ownershipGroups = !group.loading && !group.signedOut && groupMachines.length > 0
                ? buildMachineOwnershipGroups(groupMachines)
                : [];
            const optionsById = new Map(options.map((option) => [option.id, option]));
            const machineSections: SelectionListSectionDescriptor[] = ownershipGroups.some((ownership) => ownership.key.startsWith('shared:'))
                ? ownershipGroups.map((ownership) => ({
                    kind: 'static',
                    id: `server:${group.serverId}:${ownership.key}`,
                    title: `${group.serverName} · ${ownership.key.startsWith('shared:')
                        ? describeMachineSharedGroupTitle(ownership.custodian)
                        : t('machines.destinations.yours')}`,
                    count: ownership.machines.length,
                    ...captions,
                    options: ownership.machines.flatMap((machine) => {
                        const option = optionsById.get(`${group.serverId}::${machine.id}`);
                        return option ? [option] : [];
                    }),
                }))
                : machinesShown ? [machineSection] : [];
            const poolGroup = keepPools ? poolGroups.find((candidate) => candidate.serverId === group.serverId) : undefined;
            if (!poolGroup) return machineSections;
            const poolOptions = buildPoolSectionOptions(poolGroup, group, pickerColumns ? 24 : 20);
            if (poolOptions.length === 0) return machineSections;
            const poolSection: SelectionListSectionDescriptor = {
                kind: 'static',
                id: `server:${group.serverId}:machine-pools`,
                title: `${group.serverName} · ${t('machinePools.title')}`,
                count: poolGroup.pools.length,
                options: poolOptions,
            };
            return [...machineSections, poolSection];
        });
        for (const section of [...(presetsFirstClass ? [cloudComputerSection, managedMachineSection] : []), ...tailSections]) if (section) sections.push(section);

        const selectedOptionId = heldOptionId ?? (temporaryComputer?.selected
            ? temporaryComputerOptionId
            : params.selectedServerId && params.selectedMachine
                ? `${params.selectedServerId}::${params.selectedMachine.id}`
                : null);

        return {
            presentationOptionIds,
            lazyFoldedBySectionId,
            resolveDeferredSelectedOption: deferredSelectedOption.resolve,
            selectedOptionId,
            rootStep: {
                id: 'machine-root',
                inputPlaceholder,
                emptyStateLabel: params.emptyStateLabel ?? t('newSession.noMachinesFound'),
                emptyStateForQuery: describeNoMachineMatch,
                sections,
            },
        };
    }, [
        offlineOnlyMachineIdsByServerId,
        params.autoDetectCliGlyphs,
        presenceKey,
        purpose,
        resolveMachinePlacementFacts,
        params.workerPlacement?.workspace.serverId,
        params.workerPlacement?.workspace.refId,
        params.workerSubject?.scriptName,
        params.workerSubject?.memoryDemandBytes,
        params.favoriteGroupPlacement,
        params.favoriteMachines,
        params.groups,
        params.poolGroups,
        params.poolSelectionStatus,
        params.selectedPool,
        poolStartBlocked,
        favoriteToggle,
        hasDismissPoolSelection,
        hasOpenPoolSettings,
        hasRefreshMachines,
        hasRefreshPools,
        dismissPoolSelection,
        openPoolSettings,
        refreshMachines,
        refreshPools,
        selectMachine,
        selectScopedMachine,
        selectPool,
        selectManagedMachine,
        openManagedPresets,
        connectMachine,
        hasConnectMachine,
        selectTemporaryComputer,
        params.recentMachines,
        params.resolveMachineAvailability,
        params.resolveMachinePresentation,
        params.selectedMachine,
        params.selectedServerId,
        params.serverId,
        params.showCliGlyphs,
        params.showFavorites,
        params.showRecent,
        params.showSearch,
        params.testIdPrefix,
        params.disableOfflineMachines,
        params.includeSelectedUnavailableMachineId,
        params.searchPlaceholder,
        params.emptyStateLabel,
        params.sectionTitles,
        temporaryComputersKey,
        destinationsKey,
        params.managedMachines,
        machinesByEnrolledMachineIdByServerId,
        params.selectedManagedMachine,
        params.managedPlacementPreset,
        params.managedPlacementSourceLabel,
        hasSelectManagedMachine,
        hasOpenManagedPresets,
        pendingExpiry,
        theme.colors.text.secondary,
        scopeForServer,
        language,
        outcomeClauseFor,
        pickerColumns,
        params.managedMachinesFailure,
        matchesKind,
    ]);
    // What the Kind filter counts (machine-pick-1204 p-menu): each machine, preset and pool once, before any filter.
    const kindFacts = React.useMemo((): readonly MachinePickerKindFacts[] => purpose !== 'session' ? NO_KIND_FACTS : [
        ...params.groups.flatMap(group => group.machines.map(machine => machinePickerKindFacts(`machine:${group.serverId}:${machine.id}`,
            readMachinePickerMachineKinds(machine.isShared === true, machinesByEnrolledMachineIdByServerId[group.serverId]?.[machine.id])))),
        ...(params.managedMachines ?? []).flatMap(offer => offer.kind === 'one-off' || offer.read ? []
            : [machinePickerKindFacts(`preset:${offer.id}`, offer.kind === 'cloud' ? ['cloud'] : readMachinePickerPresetKinds(offer.provisionerKind))]),
        ...(params.poolGroups ?? []).flatMap(poolGroup => poolGroup.featureStatus === 'disabled' ? []
            : poolGroup.pools.map(pool => machinePickerKindFacts(poolOptionId(poolGroup.serverId, pool.pool.id), ['pool']))),
    ], [params.groups, params.managedMachines, params.poolGroups, machinesByEnrolledMachineIdByServerId, purpose]);
    const selectedOption = React.useMemo(() => {
        if (model.selectedOptionId === null) return null;
        for (const section of model.rootStep.sections) {
            if (section.kind !== 'static') continue;
            const option = section.options.find((candidate: SelectionListOption) => candidate.id === model.selectedOptionId);
            if (option) return option;
        }
        return model.resolveDeferredSelectedOption?.() ?? null;
    }, [model]);
    const offlineStateForSection = useSelectionListSectionDisclosures();
    const rootStep = React.useMemo(() => {
        const offlineIds = new Set(Object.entries(offlineOnlyMachineIdsByServerId).flatMap(([serverId, ids]) =>
            ids.flatMap(id => [id, `${serverId}::${id}`])));
        // Folded fleets still span many short sections. Keep one window across the whole roster,
        // including shared Machines, pools and actions, rather than mounting every short section.
        return { ...model.rootStep, virtualization: 'force' as const, sections: foldOfflineWorkers(model.rootStep.sections,
            option => offlineIds.has(option.id), (sectionId, forceOpen) => {
                const state = offlineStateForSection(sectionId);
                return {
                    ...state,
                    label: count => t(purpose === 'finite' || purpose === 'service-start'
                        ? 'projectWorkers.offlineWorkers' : 'projectWorkers.offlineMachines', { count }),
                    detail: t('projectWorkers.offlineWorkersDetail'),
                    icon: <Icon name="wifi-slash" size={18} color={theme.colors.text.secondary} />,
                    accessory: <Icon name={state.open || forceOpen ? 'caret-up' : 'caret-down'} size={14} color={theme.colors.text.tertiary} />,
                };
            }, model.lazyFoldedBySectionId, MACHINE_PICKER_NO_CAPTIONS) };
    }, [model.rootStep, model.lazyFoldedBySectionId, offlineOnlyMachineIdsByServerId, offlineStateForSection, purpose, theme, language]);
    return {
        presentationOptionIds: model.presentationOptionIds,
        selectedOptionId: model.selectedOptionId,
        rootStep,
        selectedOption,
        managedWakeByServerId,
        offlineOnlyMachineIdsByServerId,
        kindFacts,
    };
}
