import { readDeploymentMoveEligibility, showDeploymentMoveSheet } from './DeploymentMoveSheet';
import * as React from 'react';
import { ROLLBACK_RESPONSE_UNAVAILABLE } from '@/sync/ops/actions/actionResult';
import { isActionOutcomeUnknownErrorCodeV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { isDeploymentRollbackSourceEligibleV1, resolveDeploymentSourceMethodV1 } from '@happier-dev/deployments/contracts/v1';
import { deploymentTargetLinkRequiresTeardownV1, isCurrentManagedDataLinkV1, isDeploymentReadDemandActiveV1, readOpenedDeploymentHistoryReceiptFactsV1, selectDeploymentTargetRemovalChoicesV1 } from '@happier-dev/deployments';
import { useDeploymentReferenceFacts } from './useDeploymentReferenceFacts';
import { SubjectTriggersSection } from '@/components/workflows/triggers/SubjectTriggersSection';
import { useResourceAutomationsSectionDeferred } from '@/components/workflows/triggers/useResourceAutomationsSection';
import { isSameDeploymentName } from './DeploymentEnvironmentCollection';
import { readProjectSourceRepositoryIdentityV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { useProjectSource } from '@/components/projects/sources/useProjectSources';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { REVEAL_DELAY_MS, useSettingReveal } from '@/components/settings/shell/SettingRow';
import { buildServiceCheckHref, DEPLOYMENT_DATABASE_CATALOG_FILTER, ENVIRONMENT_AUTOMATIONS_DESTINATION } from './deploymentNavigation';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import type {
  DeploymentEnvironmentDestinationV1,
  DeploymentEnvironmentSettingsSectionV1,
  DeploymentEnvironmentTabV1,
  DeploymentReadControllerV1,
  DeploymentReadDemandV1,
} from '@happier-dev/deployments';
import type { DeploymentReceiptHeaderV1, DeploymentSecretRecipientV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { describeSecretsSent } from './deploymentSecretRecipients';
import { DEPLOYMENT_SKIPPED_STATE_V1 } from '@happier-dev/protocol/deployments/deploymentStateV1';
import type { PluginUiHostReadReferenceV1 } from '@happier-dev/protocol/plugins/ui/client';
import type { DeploymentEnvironmentDetailV1 } from '@happier-dev/deployments/contracts/v1';
import { requestOpenExternalUrl } from '@/utils/url/requestOpenExternalUrl';

import { formatElapsedDuration } from '@/components/machines/durationWords';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { SegmentedTabBar } from '@/components/ui/navigation/SegmentedTabBar';
import {
    DeploymentEnvironmentPluginPages, DeploymentEnvironmentSelectedPluginPage,
    useDeploymentEnvironmentPluginPages, useSelectedDeploymentEnvironmentPluginPage,
} from './DeploymentEnvironmentPluginPages';
import { resolvePluginPageForRoute } from '@/components/plugins/pages/pluginPages';
import { KeyboardStickyFooter } from '@/components/ui/keyboardAvoidance/KeyboardStickyFooter';
import { PagePinnedBar } from '@/components/ui/layout/PagePinnedBar';
import { AttentionBanner } from '@/components/ui/lists/AttentionBanner';
import { Icon, ICON_SIZE } from '@/components/ui/icons/Icon';
import {
  PageHeader,
  type PageHeaderMetaFact,
} from '@/components/ui/layout/PageHeader';
import { PageHeaderMenu, type PageHeaderMenuAction } from '@/components/ui/layout/PageHeaderEntityParts';
import { PageHeaderMarkIcon } from '@/components/ui/layout/PageHeaderMarkSlot';
import { DeploymentEnvironmentCatalogMark, DeploymentEnvironmentMark } from './rows/DeploymentEnvironmentRow';
import { Item } from '@/components/ui/lists/Item';
import { SegmentedChoiceItem } from '@/components/ui/lists/SegmentedChoiceItem';
import { DEFAULT_DEPLOYMENT_ON_FAILURE_V1, type DeploymentOnFailureV1 } from '@happier-dev/protocol/deployments/storedAppInputV1';
import { WorkStatusGlyph } from '@/components/work/status/WorkStatusGlyph';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { buildSessionListDateGroups, formatDayGroupedAge } from '@/sync/domains/session/listing/sessionListDateGroups';
import { useCollectionConditionHeader } from '@/components/ui/lists/collection/useCollectionConditionHeader';
import {
  createDeploymentHistoryFilterRegistry,
  EMPTY_DEPLOYMENT_HISTORY_FILTER,
  type DeploymentHistoryFilter,
} from './deploymentHistoryFilter';
import { ItemGroup, ItemGroupDefaultSurfaceProvider } from '@/components/ui/lists/ItemGroup';
import { ItemList } from '@/components/ui/lists/ItemList';
import { useMountedScopeActionCommand } from '@/components/approvals/useMountedScopeActionCommand';
import { SectionActionButton } from '@/components/ui/lists/SectionActionButton';
import { StatusPill, StatusWord } from '@/components/ui/status/StatusPill';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import {
  useMachineDisplayNamesById,
  useServerScopedMachine,
} from '@/sync/store/hooks';
import { t } from '@/text';
import { keepNamesWhole } from '@/utils/text/keepNamesWhole';
import { HappyError } from '@/utils/errors/errors';
import { formatRelativeTime } from '@/utils/time/formatShortRelativeTime';
import { useSessionListRelativeNowMs } from '@/hooks/session/sessionListRuntimeClock';
import { formatAsOfTime } from '@/utils/time/formatAsOfTime';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { machinePageHref } from '@/components/machines/page/machinePageHref';
import { DeploymentServiceHealthNotice } from './DeploymentServiceHealthNotice';
import { readDeploymentNativeServiceRoster } from './databasePresentation';
import { DeploymentSecretBindingsNotice } from './DeploymentSecretBindingsNotice';
import type { DeploymentCiInput } from './DeploymentCiToken';
import { getServerProfileById } from '@/sync/domains/server/serverProfiles';
import { BareSectionContent } from '@/components/ui/lists/BareSectionContent';
import { FactStrip, type FactStripFact } from '@/components/ui/lists/FactStrip';
import { MiddleEllipsisText } from '@/components/ui/text/MiddleEllipsisText';
import { Text } from '@/components/ui/text/Text';
import { TextLinkButton } from '@/components/ui/buttons/TextLinkButton';
import { Typography } from '@/constants/Typography';
import type { DeploymentContentV1, DeploymentReceiptFailureV1, DeploymentSourceMethodV1, DeploymentStepV1 } from '@happier-dev/deployments/contracts/v1';
import type { DeploymentReviewRevisionV1 } from '@happier-dev/protocol/deployments/deploymentReviewV1';

import {
  deploymentActorIsViewer,
  deploymentActorLabel,
  deploymentDefinitionLabel,
  deploymentDurationMs,
  deploymentReceiptAtMs,
  deploymentHistoryLead,
  deploymentReceiptTitle,
  deploymentRemovalTitle,
  readDeploymentMachineOnline,
  deploymentEnvironmentSubject,
  deploymentRevisionLabel,
  deploymentOperationLabel,
  readDeploymentPromotionTarget,
  deploymentSettledReceiptState,
  deploymentStateLabel,
  deploymentStateNotice,
  deploymentWorkStatus,
  deploymentDeployAvailability,
  readHostedDeploymentTarget,
  readHostedDeploymentSource,
  deploymentEnvironmentHealthPresentation,
  deploymentHealthFact,
  deploymentEnvironmentAttention,
  deploymentEnvironmentHealthKind,
  deploymentAttentionLeaves,
  deploymentPreviewAvailability,
  deploymentReadIssue,
  keptForRollbackValue,
  readDeploymentRefusalRecovery,
  readManagedDatabaseBackupRebind,
  deploymentCardRunWords,
  deploymentStrategyLabel,
} from './deploymentPresentation';
import { describeDeploymentCleanupWarnings } from './deploymentCleanupWarnings';
import {
  useDeploymentPress,
  useDeploymentChangePress,
  hasDeploymentPressAttention,
  readDeploymentActionError,
  readDeploymentRefusal,
  type DeploymentActionOutcome,
  type DeploymentOutcomeController,
  type DeploymentPressCopy,
  type DeploymentRecoveryTarget,
} from './deploymentActionOutcome';
import { Modal } from '@/modal';
import { DeploymentExecutionFailureDetailsV1Schema } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';
import { createDeploymentActions } from './deploymentActions';
import { prepareDeploymentSourceCheckout } from './prepareDeploymentSourceCheckout';
import { DeploymentEnvironmentAgentActions } from './DeploymentEnvironmentAgentActions';
import type { DeploymentEnvironmentEditing } from './DeploymentEnvironmentSettingsPanel';
import { saveStoredDefinitionDocument, StoredDefinitionOverview, useStoredDefinitionDocument } from './StoredDefinitionEditor';
import { DeploymentVersionComparison } from './DeploymentVersionComparison';
import type { DeploymentDomainEditing } from './DeploymentDomainsPanel';
import { readDeploymentDomainTemporaryMachineIdV1 } from '@happier-dev/protocol/deployments/deploymentDomainContentV1';
import { privateServiceExportReachLabel } from './DeploymentPrivateServiceExports';
import { projectDeploymentConnections, type DeploymentConnection } from './deploymentConnections';
import { DeploymentServingReceipt, type DeploymentCardRun } from './DeploymentServingReceipt';
import { useDeploymentCancellation } from './useDeploymentCancellation';
import { DeploymentRailpackFields, readDeploymentRailpackDraft, useOpenDeploymentRailpackSetup } from './DeploymentRailpackFields';
import { readDeploymentRailpackRecovery, readMissingComposeFileText } from './deploymentRailpackRecovery';
import type { DeploymentRailpackOverridesV1 } from '@happier-dev/protocol/deployments/storedAppInputV1';
import { DeploymentStepStrip } from './DeploymentStepStrip';
import { DeploymentActivityTimeline } from './DeploymentActivityTimeline';
import { SectionContentRow } from '@/components/ui/lists/SectionContentRow';
import { PAGE_LIST_METRICS } from '@/components/ui/lists/pageListMetrics';
import { DeploymentTabState } from './DeploymentTabState';
import type { DeploymentVariablesPanel as DeploymentVariablesPanelType } from './DeploymentVariablesPanel';
import { DeploymentDataCard } from './DeploymentDataCard';
import { deploymentDatabaseMoveReview } from './DeploymentDatabaseMoveSheet';
import { describeRegistrySourceFailure } from '@/registries/describeRegistrySourceStatus';
import { useRegistryAppUpdate } from '@/registries/useRegistryUpdateCheck';
import { presentActionFailureOutcome } from '@/components/tools/shell/approvals/approvalFailureOutcome';
import { showDeploymentPlatformTargetSheet, useDeploymentPlatformTargets, type DeploymentPlatformLinkActions } from './DeploymentPlatformTargetSheet';
import { DeploymentPlatformInspectState } from './DeploymentPlatformInspectState';
import type { PlatformInspectOutcome } from './platformTargetLink';
import { managedDataTargets } from './managedData';
import { DeploymentSourceMethodChoice } from './DeploymentSourceMethodChoice';
import type { DeploymentRestoreChoice, DeploymentRestoreSheetInput } from './DeploymentRestoreSheet';
import { deploymentDataTargetOperands, isDeploymentEnvironmentSettingsSectionV1 } from '@happier-dev/deployments';
import { deploymentBackupCaptureChoices, deploymentCopyLatestBackupServices, deploymentLastBackupChoice, type DeploymentRestoreOpen, deploymentRestoreDatabaseUploadDestination, deploymentRestoreOperands, retainedBackupFromSummary } from './deploymentRestore';
import { ManagedSectionCount } from '@/components/settings/machines/managed/ManagedSectionCount';
import { useDeploymentEnvironmentDeletion } from './useDeploymentEnvironmentDeletion';
import {
  useEnvironmentSecretBindingsDraft,
  type EnvironmentBindingsCommit,
} from './useEnvironmentSecretBindingsDraft';
import {
  DropdownMenu,
  type DropdownMenuItem,
} from '@/components/ui/forms/dropdown/DropdownMenu';

import type { ServerAccountScope, ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { useDeploymentActorPresentations } from './useDeploymentActorPresentations';
import {
  useDeploymentDataServicePage,
  useDeploymentEnvironment,
  useDeploymentHistory,
  useReceiptRead,
  useDeploymentReceiptWithContext,
  projectEnvironmentBackupSummary,
  useDeploymentEnvironmentDomains,
} from './useDeploymentReads';
import { useEnvironmentNavigation, selectEnvironmentNavigationItem } from './environmentNavigation';
import { inlineAddDraftKey, openInlineAddDraft } from './inlineAddDraft';
import { EnvironmentPageNavigation } from './EnvironmentNavigationViews';
import { PageLoadingRows } from '@/components/ui/layout/PageLoadingRows';
import { deploymentOverviewArrival } from './deploymentOverviewArrival';
import { useMachineServicesList } from '@/components/machines/services/useMachineServicesList';
import { Collection, ListSelectionActionBar, useHappierCollection, useListMultiSelectionController, type CollectionAnatomy, type CollectionField, type CollectionRowActions } from '@happier-dev/plugin-ui';
import type { CollectionConditionBindings } from '@happier-dev/plugin-ui/components';
import { MachineServiceStateWord, machineServiceColumnFields, machineServiceStateField } from '@/components/machines/services/machineServiceColumns';
import { machineServiceIcon, machineServiceStateLabel } from '@/components/machines/services/machineServicesPresentation';
import { CoreCollectionScope } from '@/components/ui/lists/collection/CoreCollectionScope';
import { type DeploymentFailureRecoveryDestinationV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import type { MachineServiceRowV1 } from '@happier-dev/protocol';
import { DeploymentAdminLogin } from './DeploymentAdminLogin';
import type { DeploymentEnvironmentProposedServiceEditV1 } from '@happier-dev/protocol/deployments/deploymentEnvironmentContentPatchV1';
import { DeploymentProposedServiceEditReview } from './DeploymentProposedServiceEditReview';
import type { EnvironmentCompanionId } from '@/components/appShell/rightSidebar/detailNavigationItems';
import { DeploymentReceiptLogBand } from './DeploymentStepLogs';
import type { DeploymentReadLogs } from './useDeploymentStepLog';
import type { WorkspaceRefV1 } from '@/sync/domains/workspaces/workspaceRefModel';
import { randomUUID } from '@/platform/randomUUID';
import { DeploymentPullRequestDeploy } from './DeploymentPullRequestDeploy';
import { DeploymentPendingRequest } from './DeploymentPendingRequest';
import { DeploymentLiveAddressActions } from './deploymentLiveAddress';
import { formatDeploymentLiveAddress, resolveDeploymentLiveAddress } from './deploymentLiveAddressFacts';
import { DomainStateLine } from './DeploymentDomainRow';
import { readPlatformResourceName } from './platformTargetLink';
import { usePinnedEnvironmentIds } from '@/sync/domains/workspaces/projectAccountRows';
import { pinProjectService } from '@/sync/ops/actions/projectWorkspaceActions';

const DeploymentSecretRequests = React.lazy(() => import('./DeploymentSecretRequests').then(module => ({ default: module.DeploymentSecretRequests })));
const DeploymentVariablesPanel = React.lazy(() => import('./DeploymentVariablesPanel').then(module => ({ default: module.DeploymentVariablesPanel })));
const DeploymentDomainsPanel = React.lazy(() => import('./DeploymentDomainsPanel').then(module => ({ default: module.DeploymentDomainsPanel })));
const DeploymentEnvironmentTelemetry = React.lazy(() => import('./DeploymentEnvironmentTelemetry').then(module => ({ default: module.DeploymentEnvironmentTelemetry })));
const DeploymentEnvironmentSourceCapture = React.lazy(() => import('./DeploymentEnvironmentTelemetry').then(module => ({ default: module.DeploymentEnvironmentSourceCapture })));
const DeploymentPermissionsPanel = React.lazy(() => import('./DeploymentPermissionsPanel').then(module => ({ default: module.DeploymentPermissionsPanel })));
const DeploymentEnvironmentSettingsPanel = React.lazy(() => import('./DeploymentEnvironmentSettingsPanel').then(module => ({ default: module.DeploymentEnvironmentSettingsPanel })));
const EnvironmentLogsCompanion = React.lazy(() => import('./EnvironmentLogsCompanion').then(module => ({ default: module.EnvironmentLogsCompanion })));

type EnvironmentTab = DeploymentEnvironmentTabV1;
const noEnvironmentName = () => null;
const RECENT_COUNT = 5;
const OVERVIEW_HISTORY_LIMIT = 25;
/** The newest log lines the deploy card's band holds (lab siaR3 Q8). */
const RUN_LOG_LINES = 6;
const NO_RUN_STEPS: readonly DeploymentStepV1[] = [];
/** The Overview's Deploy opens no receipt by itself; its banner's Open receipt does (R17-D7). */
const STAY_ON_OVERVIEW = () => {};
const OVERVIEW: DeploymentEnvironmentDestinationV1 = Object.freeze({
  tab: 'overview',
  section: null,
});

/**
 * One Environment (lab d1 `det`): its identity and where it runs, then Overview — what serves now and its
 * recent receipts — and History. Every fact comes from the selected detail, its history page and the one
 * active receipt; nothing here starts its own observation.
 */
export const DeploymentEnvironmentDetail = React.memo(
  function DeploymentEnvironmentDetail(
    props: Readonly<{
      controller: DeploymentReadControllerV1;
      environmentId: string;
      demand: DeploymentReadDemandV1;
      accountId: string;
      serverId: string;
      phone: boolean;
      onOpenReceipt: (deploymentId: string) => void;
      /** Pushes one database's page in place (P9). */
      onOpenDatabase?: (database: string, environmentId?: string) => void;
      /** The Action owner's Deploy; absent while the Source's Account is not current. */
      deploy: ReturnType<typeof createDeploymentActions>['deploy'] | null;
      cancel?: ReturnType<typeof createDeploymentActions>['cancel'] | null;
      promote?: ReturnType<typeof createDeploymentActions>['promote'] | null;
      onOpenPromotionReceipt?: (environmentId: string, deploymentId: string) => void;
      onCreateProduction?: (onCreated: (environmentId: string) => void) => void;
      /** The page's one approval continuation: a held review opens the existing approval page. */
      review: DeploymentReviewHandle;
      /** Names a sibling Environment a variable reference points at, from the page's Environment list. */
      environmentTitle?: (environmentId: string) => string | null;
      /** This Project's Environments by id and name (the page's held list): where a variable reference may point. */
      referenceEnvironments?: React.ComponentProps<typeof DeploymentVariablesPanelType>['referenceEnvironments'];
      /** The captured Home/Account the Variables draft writes under; absent while it is not current. */
      lifetime?: ServerAccountScopeLifetime | null;
      /** Optional caretaker name for a server ("Happier Cloud", home name, or machine name) shown in header (f-g1). */
      describeMachineCaretaker?: (machineId: string) => string | null;
      workspaceRef?: WorkspaceRefV1 | null;
      sourceRead?: ReturnType<typeof useProjectSource>;
      /** Outside a Project page, the Project the hosting route carries: named in the meta line and opened from it. */
      project?: Readonly<{ name: string; onOpen: () => void }> | null;
      /** The Environments list on this page already offers Prepare with an agent, so the Overview doesn't repeat it. */
      preparationInList?: boolean;
      /** The Action owner's `deployments.bindings.set`; absent where the page cannot write. */
      setBindings?: EnvironmentBindingsCommit | null;
      /** The open tab and Settings section, from the page's URL; a standalone render keeps its own. */
      destination?: DeploymentEnvironmentDestinationV1;
      onNavigate?: (destination: DeploymentEnvironmentDestinationV1) => void;
      /** The Action owner's target-membership Actions (Delete environment, Link and Unlink target); absent where the page cannot write. */
      disposition?: Pick<ReturnType<typeof createDeploymentActions>, 'deleteEnvironment' | 'unlink' | 'teardown' | 'link' | 'setBindings'> | null;
      detachReview?: Readonly<{ targetLinkId: string; onOpened: () => void }>;
      proposedServiceEdit?: DeploymentEnvironmentProposedServiceEditV1 | null;
      onDismissProposedServiceEdit?: () => void;
      /** The Environment was deleted: the page leaves it. */
      onDeleted?: () => void;
      /** Opens where a refused press's typed recovery leads (the Source, Variables, Machines…), as the receipt does. */
      onOpenRecoveryDestination?: (destination: DeploymentFailureRecoveryDestinationV1) => void;
      /** The Action owner's masked stage-log reader for the Logs companion's Build view; absent where it cannot read. */
      readLogs?: DeploymentReadLogs | null;
      /** The Action owner's `deployments.restart` for a service row's ⋯; absent where the page cannot write. */
      restart?: ReturnType<typeof createDeploymentActions>['restart'] | null;
      /** The Action owner's backup restore; absent where the page cannot write. */
      restore?: ReturnType<typeof createDeploymentActions>['restore'] | null;
      /** The Action owner's Domain add, remove and Check again; absent where the page cannot write. */
      domainActions?: DeploymentDomainEditing['actions'] | null;
      /** The Action owner's controller and manager-setting edits; absent where the page cannot write. */
      environmentActions?: DeploymentEnvironmentEditing['actions'] | null;
      /** Duplicate opens the existing creation draft with this loaded source. */
      onDuplicate?: (source: DeploymentEnvironmentDetailV1) => void;
      /** The same draft with the latest backup chosen (the backup settings' restore drill). */
      onCopyLatestBackup?: (source: DeploymentEnvironmentDetailV1, snapshotId?: string) => void;
      /** The Action owner's platform inspect and Link; absent where the page cannot write. */
      platformLink?: DeploymentPlatformLinkActions | null;
    }>,
  ) {
    const { theme } = useUnistyles();
    const router = useRouter();
    // The person's pinned services on this Home, for the page menu's Pin (only this Home's pins wake it).
    const pinned = usePinnedEnvironmentIds(props.serverId);
    const environment = useDeploymentEnvironment(
      props.controller,
      props.environmentId,
      props.demand,
    );
    const detail = environment.snapshot.value;
    const detailStoredDefinition = detail?.content?.definition.kind === 'stored';
    const reviewWithDefinition = React.useMemo(() => {
      if (!detailStoredDefinition || !props.review.openRecovery) return props.review;
      const openRecovery = props.review.openRecovery;
      return {
        ...props.review,
        openRecovery: (destination: DeploymentFailureRecoveryDestinationV1, at?: DeploymentRecoveryTarget) =>
          openRecovery(destination, destination === 'source' ? { ...at, storedDefinition: true } : at),
      };
    }, [detailStoredDefinition, props.review]);
    const {
      running: deploying, outcome, reviewPending, press, banner,
    // The Overview stays where the person pressed: the Deploying banner offers its receipt, and the page never jumps
    // to it on its own when the Action answers (R17-D7).
    } = useDeploymentPress(reviewWithDefinition, STAY_ON_OVERVIEW);
    const [ownDestination, setOwnDestination] =
      React.useState<DeploymentEnvironmentDestinationV1>(OVERVIEW);
    const { tab, section: settingsSection, statefulService } =
      props.destination ?? ownDestination;
    const overview = tab === 'overview';
    // One stable handler for every receipt row; each row binds its own id, so a parent render redraws none of them.
    const openReceipt = useEventCallback(props.onOpenReceipt);
    const openAdminAddress = useEventCallback((url: string) => {
      void requestOpenExternalUrl(url, { serverId: props.serverId, expectedAccountId: props.accountId });
    });
    const redactedOwnServer = detail?.content === null
      && detail.runtimeTargetLink?.targetKind === 'ownServer'
      && Boolean(detail.runtimeTargetLink.activeDeploymentId);
    const redactedDataRead = useDeploymentDataServicePage(
      redactedOwnServer ? props.controller : null,
      props.demand,
      { environmentId: props.environmentId },
    );
    const definitionDocument = useStoredDefinitionDocument(props.environmentId, detail?.content?.definition);
    const ownSourceRead = useProjectSource(props.sourceRead ? null : props.lifetime ?? null,
      detail?.environment.projectSourceId ?? null);
    const projectSource = props.sourceRead ?? ownSourceRead;
    const sourceRepository = projectSource.source?.source.repository;
    // "Point at another service" offers this Environment's declared exports (L-C variables/refpick).
    const serviceExports = detail?.content?.ownServer?.serviceExports;
    const detailEnvironmentId = detail?.environment.id ?? null;
    const referenceTargets = React.useMemo(() => detailEnvironmentId && serviceExports
      ? serviceExports.map((entry) => ({ environmentId: detailEnvironmentId, export: entry.key, service: entry.service,
          network: privateServiceExportReachLabel(entry) }))
      : undefined, [detailEnvironmentId, serviceExports]);
    const runtime = detail?.runtimeTargetLink ?? null;
    const activeId = runtime?.activeDeploymentId ?? null;
    // The address under the title (lab d1) and maintenance state apply to a serving Environment or the Domains tab;
    // an undeployed Overview defers the Domains read until the Domains tab is opened or a deployment is active.
    const needsDomains = tab === 'domains' || activeId !== null;
    const domains = useDeploymentEnvironmentDomains(
      needsDomains ? props.controller : null,
      props.environmentId,
      props.demand,
    );
    const domainHost = domains.result.items.find((item) => item.domain.state !== 'removing')?.content.hostname ?? null;
    // The maintenance page (owner 11-28) lives on each retained own-server Domain; the same Domains read says whether it shows.
    const ownDomains = domains.result.items.filter((item) => item.domain.state !== 'removing' && item.content.target.kind !== 'provider'
      && !readDeploymentDomainTemporaryMachineIdV1(item.content));
    const maintenanceHosts = ownDomains.flatMap((item) => item.content.maintenancePage === true && item.content.hostname
      ? [item.content.hostname] : []);
    const maintenanceOn = ownDomains.some((item) => item.content.maintenancePage === true);
    const maintenanceChange = useDeploymentChangePress(props.review, domains.retry);
    const buildChange = useDeploymentChangePress(props.review, environment.refresh);
    const openRailpackSetup = useOpenDeploymentRailpackSetup();
    const settings = tab === 'settings';
    // The header still uses recent attempts for Roll back, Build logs, removal review and first-deploy placement.
    const needsHistory = overview || settings || activeId !== null || detail?.environment.deletedAtMs !== undefined
      || !!props.readLogs || !!props.disposition || !!props.deploy;
    // History's unfiltered page also serves the header. Other tabs read only a bounded prefix of actual attempts.
    const history = useDeploymentHistory(needsHistory ? props.controller : null, props.environmentId, props.demand,
      tab === 'history' ? undefined : { attemptsOnly: true, limit: OVERVIEW_HISTORY_LIMIT });
    // The running release's addresses are read only for Variables that point at another service.
    const referencesOpen = tab === 'variables' && runtime?.targetKind === 'ownServer' && isDeploymentReadDemandActiveV1(props.demand)
      && (detail?.content?.bindings.some(binding => binding.purpose === 'variable' && binding.source.kind === 'reference') ?? false);
    const needsReceipt = overview || settings || tab === 'domains' || tab === 'telemetry' || referencesOpen
      || !!props.readLogs || !!props.disposition || !!props.deploy || runtime?.source.kind === 'plugin'
      || (!!props.promote && detail?.environment.protection === 'nonProduction');
    const receipt = useReceiptRead(needsReceipt ? props.controller : null, props.environmentId, activeId, props.demand);
    // A first deploy that failed has served nothing, but it ran: its receipt names the services it tried, so What runs
    // and the facts keep showing which one did not start (lab siaR3 q8c, DESIGN-ACCEPT-OWNED-1202 §1 b). The next try
    // keeps them in place while it runs, from its own receipt, so the page does not drop them and bring them back.
    const newestAttempt = history.result.items[0] ?? null;
    const failedFirstId = overview && activeId === null && (newestAttempt?.state === 'failed'
      || newestAttempt?.state === 'running' || newestAttempt?.state === 'queued') ? newestAttempt.id : null;
    const neverStarted = newestAttempt?.state === 'failed';
    const failedFirst = useReceiptRead(failedFirstId ? props.controller : null, props.environmentId, failedFirstId, props.demand)
      .snapshot.value;
    // The running deploy's own receipt says whether it can still stop: the card offers Cancel, as the hand-off's card does
    // (lab dt10, R10 D11), through the same Stop owner.
    const runningAttemptId = overview && (newestAttempt?.state === 'running' || newestAttempt?.state === 'queued')
      ? newestAttempt.id : null;
    const runningAttempt = useReceiptRead(runningAttemptId ? props.controller : null, props.environmentId, runningAttemptId,
      props.demand).snapshot.value;
    const runCancellation = useDeploymentCancellation({ receipt: runningAttempt?.content ? runningAttempt : null,
      cancel: props.cancel ?? null, review: props.review, onOpenReceipt: props.onOpenReceipt });
    const active = useDeploymentReceiptWithContext(receipt, environment, history);
    const backupSummary = projectEnvironmentBackupSummary(receipt, Boolean(activeId));
    const machineIds = React.useMemo(
      () => runtime?.machines ?? [],
      [runtime?.machines],
    );
    // Build and controller Machines are named too, so Settings still names them while nothing is linked.
    const controllerMachineId = detail?.environment.controllerMachineId ?? null;
    const environmentSourceId = detail?.environment.projectSourceId;
    const environmentServerId = detail?.environment.serverId;
    const pluginTargetMachineId = runtime?.source.kind === 'plugin'
        ? runtime.machineId
        : machineIds.length === 1 ? machineIds[0] : undefined;
    const pluginTarget = React.useMemo<React.ComponentProps<typeof DeploymentEnvironmentPluginPages>['target'] | null>(
      () => environmentServerId && environmentSourceId && detailEnvironmentId && controllerMachineId ? {
        kind: 'deploymentEnvironment', serverId: environmentServerId, projectSourceId: environmentSourceId,
        environmentId: detailEnvironmentId, controllerMachineId,
        ...(pluginTargetMachineId ? { machineId: pluginTargetMachineId } : {}),
      } : null,
      [environmentServerId, environmentSourceId, detailEnvironmentId, controllerMachineId, pluginTargetMachineId],
    );
    // The plugins this Environment deploys through: only their Environment pages belong on it.
    const targetPluginIdsKey = [...new Set(detail?.targetLinks.flatMap(({ targetLink }) => targetLink.source.kind === 'plugin'
      && targetLink.state !== 'detached' && targetLink.detachedAtMs === undefined && targetLink.deletedAtMs === undefined
      ? [targetLink.source.contribution.pluginId] : []) ?? [])].sort().join('\n');
    const canPresentPluginPage = detail?.environment.deletedAtMs === undefined && environment.snapshot.status !== 'unavailable'
      && props.demand.mounted && props.demand.visible && props.demand.focused;
    const pluginPageSelection = useSelectedDeploymentEnvironmentPluginPage();
    const pluginPageCatalog = useDeploymentEnvironmentPluginPages({
      target: canPresentPluginPage && (detail?.content || pluginPageSelection.destination) ? pluginTarget : null,
      lifetime: props.lifetime ?? null,
      targetPluginIdsKey: detail?.content ? targetPluginIdsKey : '',
    });
    const selectedPluginPage = pluginPageSelection.destination
      ? resolvePluginPageForRoute({ pages: pluginPageCatalog.pages, ...pluginPageSelection.destination }) : null;
    const buildMachineId = detail?.environment.buildMachineId ?? null;
    const namedMachineIds = React.useMemo(
      () => [...new Set([...machineIds, ...(controllerMachineId ? [controllerMachineId] : []), ...(buildMachineId ? [buildMachineId] : [])])],
      [buildMachineId, controllerMachineId, machineIds],
    );
    const machineNames = useMachineDisplayNamesById(namedMachineIds, { serverId: props.serverId });
    // A platform Environment's header names its platform (lab d4), as the rail row does; Delete also names its databases' providers.
    const platforms = useDeploymentPlatformTargets((runtime?.source.kind === 'plugin' || targetPluginIdsKey !== '') && props.demand.mounted && props.demand.visible
      ? props.lifetime ?? null : null);
    const platformRef = runtime?.source.kind === 'plugin' ? runtime.source.contribution : null;
    const platform = platforms.state.status === 'ready' && platformRef
      ? platforms.state.targets.find(target => target.pluginId === platformRef.pluginId
        && target.targetId === platformRef.localId) : undefined;
    const platformRuntime = React.useMemo<Extract<PluginUiHostReadReferenceV1, { hostRead: 'deployments.logs' }> | undefined>(() => {
      const receipt = active.snapshot.value;
      const providerDeploymentId = receipt?.content?.platform?.observation.providerDeploymentId;
      const reference = receipt?.facts?.logs[0]?.reference;
      if (!platform?.runtimeLogs || !providerDeploymentId || !reference) return undefined;
      return { hostRead: 'deployments.logs', sourceRevision: providerDeploymentId,
        input: { ...reference, kind: 'runtime', serverId: props.serverId } };
    }, [active.snapshot.value, platform?.runtimeLogs, props.serverId]);
    const [selectedMethod, setSourceMethod] = React.useState<Readonly<{ targetLinkId: string; value: DeploymentSourceMethodV1 }> | null>(null);
    const [methodCheck, setMethodCheck] = React.useState<Readonly<{
      targetLinkId: string; revision: number; outcome: PlatformInspectOutcome | null;
    }> | null>(null);
    const runtimeContent = platform && runtime
      ? detail?.targetLinks.find(row => row.targetLink.id === runtime.id)?.content : undefined;
    const currentMethodCheck = methodCheck && runtime && methodCheck.targetLinkId === runtime.id
      && methodCheck.revision === runtime.revision ? methodCheck : null;
    // This choice belongs to the next invocation, never to Environment configuration.
    const [failurePolicyDraft, setFailurePolicyDraft] = React.useState<Readonly<{
      serverId: string; accountId: string; environmentId: string; value: DeploymentOnFailureV1;
    }> | null>(null);
    const onFailure = runtime?.source.kind === 'host' && runtime.members.length > 1
      ? failurePolicyDraft?.serverId === props.serverId && failurePolicyDraft.accountId === props.accountId
        && failurePolicyDraft.environmentId === props.environmentId
        ? failurePolicyDraft.value : DEFAULT_DEPLOYMENT_ON_FAILURE_V1
      : undefined;
    const sourceMethod = platform?.sourceMethods.includes('upload')
      ? resolveDeploymentSourceMethodV1({
        explicit: currentMethodCheck?.outcome?.kind === 'ready' ? 'gitIntegration'
          : selectedMethod !== null && selectedMethod.targetLinkId === runtime?.id && platform.sourceMethods.includes(selectedMethod.value)
          ? selectedMethod.value : undefined,
        recorded: runtimeContent?.sourceMethod,
      })
      : undefined;
    // Its Triggers run where it is deployed (OPS-AUTOMATIONS-1102 D2), or on its controller before anything is.
    const triggerMachineId = machineIds[0] ?? controllerMachineId;
    const triggerSubject = React.useMemo(() => triggerMachineId
      ? { kind: 'environment' as const, machineId: triggerMachineId, environmentId: props.environmentId } : null,
    [triggerMachineId, props.environmentId]);
    // Its configured backup stream is read with it, so a backup's triggers show in its Automations (Plan 05).
    const backupConfigured = !!detail?.content?.backup && 'configRevision' in detail.content.backup;
    const backupContext = React.useMemo(() => backupConfigured
      ? [{ kind: 'backup' as const, serverId: props.serverId, environmentId: props.environmentId }] : undefined,
    [backupConfigured, props.serverId, props.environmentId]);
    const navigationScope = React.useMemo(() => ({ serverId: props.serverId, accountId: props.accountId }), [props.serverId, props.accountId]);
    const catalogUpdate = useRegistryAppUpdate(detail,
      overview && Boolean(detail?.environment.capabilities.manage) && props.demand.mounted && props.demand.visible && props.demand.focused,
      props.lifetime?.scope ?? navigationScope);
    const onNavigate = props.onNavigate ?? setOwnDestination;
    // Automations sit under the Settings panel; a link to them (Project defaults) scrolls there (D16, F8).
    const automationsReveal = useSettingReveal(tab === ENVIRONMENT_AUTOMATIONS_DESTINATION.tab
      && settingsSection === ENVIRONMENT_AUTOMATIONS_DESTINATION.section ? settingsSection : null, REVEAL_DELAY_MS);
    const buildDeploymentId = history.result.items.find(receipt => receipt.state !== DEPLOYMENT_SKIPPED_STATE_V1)?.id ?? activeId;
    const logsOffered = detail !== null && (buildDeploymentId !== null || (machineIds.length === 1 && runtime?.source.kind === 'host'));
    const navigation = useEnvironmentNavigation({ scope: navigationScope, environmentId: props.environmentId,
      companions: logsOffered ? LOGS_COMPANION : NO_COMPANION,
      destination: props.destination ?? ownDestination, phone: props.phone,
      presented: props.demand.mounted && props.demand.visible && props.demand.focused, navigate: onNavigate });
    const executeNavigation = useMountedScopeActionCommand(navigationScope);
    // The Logs companion keeps the service a row opened it for; its own field changes it after that.
    const [logsService, setLogsService] = React.useState<string | null>(null);
    const openLogs = useEventCallback((service: string) => {
      setLogsService(service);
      navigation.companion.open('logs');
    });
    const selectPage = (id: string) => selectEnvironmentNavigationItem(executeNavigation, navigation.model, id);
    const openTab = (
      next: EnvironmentTab,
      section: DeploymentEnvironmentSettingsSectionV1 | null = null,
    ) => {
        selectEnvironmentNavigationItem(executeNavigation, navigation.model, next, section);
    };
    // The draft lives with the page, so a tab switch keeps unsaved Variables edits.
    const addCheck = detail?.environment.capabilities.manage ? () => openTab('settings', 'checks-alerts') : null;
    const bindings = useEnvironmentSecretBindingsDraft({
      environmentId: props.environmentId,
      lifetime: props.lifetime ?? null,
      snapshot: environment.snapshot,
      setBindings: props.setBindings ?? null,
    });
    const previewActions = React.useMemo(() => props.lifetime && detail
      ? createDeploymentActions(props.lifetime, detail.environment.projectSourceId) : null,
    [props.lifetime, detail?.environment.projectSourceId]);
    const previewBindings = useEnvironmentSecretBindingsDraft({ environmentId: props.environmentId,
      lifetime: props.lifetime ?? null, snapshot: environment.snapshot, bindingTarget: 'previewTemplate',
      readOnly: !props.environmentActions,
      setBindings: props.environmentActions && previewActions ? async (input, operation, base) => {
        const template = base.content?.previewTemplate;
        if (!template) throw new Error('deployment_unavailable');
        const result = await previewActions.setPreviewBindings(base.environment, template, input, operation);
        if (result.ok) void environment.refresh();
        return result;
      } : null });
    const disposition = useDeploymentEnvironmentDeletion({
      environmentId: props.environmentId,
      lifetime: props.lifetime ?? null,
      snapshot: environment.snapshot,
      actions: props.disposition ?? null,
      controller: props.controller,
      demand: props.demand,
    });
    // Only the verdict is subscribed, so presence heartbeats do not redraw the page.
    const machineOnline = useServerScopedMachine(
      props.serverId,
      machineIds.length === 1 ? machineIds[0] : null,
      readDeploymentMachineOnline,
    );

    const activeValue = active.snapshot.value;
    const activeReceipt = activeValue?.content ? activeValue : null;
    const referenceFacts = useDeploymentReferenceFacts({ active: referencesOpen,
      environment: detail?.environment, link: runtime, receipt: activeReceipt,
      lifetime: props.lifetime ?? null, read: previewActions?.readReferenceFacts });
    const attemptContent = failedFirst?.content && failedFirst.deployment.id === failedFirstId ? failedFirst.content : null;
    // Until the next try's receipt answers (a queued one has none yet), the last attempt's services hold their place.
    const lastAttemptContent = React.useRef<Readonly<{ environmentId: string; content: DeploymentContentV1 }> | null>(null);
    if (attemptContent) lastAttemptContent.current = { environmentId: props.environmentId, content: attemptContent };
    const failedFirstContent = activeReceipt || failedFirstId === null ? null : attemptContent
      ?? (lastAttemptContent.current?.environmentId === props.environmentId ? lastAttemptContent.current.content : null);
    const services = React.useMemo(() => activeReceipt ? deploymentServices(activeReceipt.content)
      : failedFirstContent ? deploymentServices(failedFirstContent) : NO_SERVICES, [activeReceipt, failedFirstContent]);
    // Decouple Wave-1-ready data subscriptions from the visual arrival.body / arrival.tail layout-stability gates
    // so they overlap Wave 2 (activeReceipt, projectSource, platform targets) instead of serializing into Wave 3.
    const singleHostMachineId = machineIds.length === 1 && runtime?.source.kind === 'host' ? machineIds[0]! : null;
    const machineServicesList = useMachineServicesList({
      serverId: props.serverId,
      machineId: singleHostMachineId ?? '',
      environmentId: props.environmentId,
      // Domains fills Port from the same observed services this page's health already follows.
      active: (overview || tab === 'domains') && props.demand.mounted && props.demand.visible && singleHostMachineId !== null && activeId !== null
        && (active.snapshot.status === 'idle' || active.snapshot.status === 'loading' || services.length > 0),
    });
    const triggerDeploymentEnvironment = React.useMemo(() => detail ? {
      serverId: detail.environment.serverId,
      projectSourceId: detail.environment.projectSourceId,
      environmentId: detail.environment.id,
    } : undefined, [detail?.environment.serverId, detail?.environment.projectSourceId, detail?.environment.id]);
    const triggerSubjectName = detail ? (props.environmentTitle?.(props.environmentId) ?? detail.content?.name) : undefined;
    const triggerAutomations = useResourceAutomationsSectionDeferred({
      subject: overview && detail !== null && triggerSubject !== null && props.demand.mounted && props.demand.visible
        ? triggerSubject : null,
      contextSubjects: backupContext,
      subjectName: triggerSubjectName,
      deploymentEnvironment: triggerDeploymentEnvironment,
      sourceAudience: projectSource.audience,
    });
    const refreshEnvironment = environment.refresh;
    const onEnvironmentChanged = React.useCallback(() => {
      void refreshEnvironment();
    }, [refreshEnvironment]);

    if (tab === 'telemetry' && props.lifetime && !detail?.content && detail?.environment.deletedAtMs === undefined) {
      const loading = <SurfaceStateCard kind="loading" title={t('common.loading')} />;
      return <ItemList testID="project-deployments.environment.state">
        <EnvironmentPageNavigation navigation={navigation} phone={props.phone} onSelect={selectPage} />
        <React.Suspense fallback={loading}>
          <DeploymentEnvironmentSourceCapture lifetime={props.lifetime} environmentId={props.environmentId}
            projectSourceId={props.controller?.scope.projectSourceId}
            active={props.demand.mounted && props.demand.visible}
            fallback={environment.snapshot.status === 'loading' ? loading : <SurfaceStateCard kind="unavailable"
              title={t('deploymentTelemetry.unavailable.title')} diagnosticCode={environment.snapshot.failure?.code} />} />
        </React.Suspense>
      </ItemList>;
    }

    if (!detail) {
      // Shaped like the page while the Environment read settles (R5); a failed read is one card with Retry.
      if (environment.snapshot.status !== 'unavailable') {
        return <PageLoadingRows testID="project-deployments.environment.loading" header />;
      }
      const diagnosticCode = environment.snapshot.failure?.code ?? null;
      const homeUnreachable = deploymentReadIssue(diagnosticCode) === 'homeUnreachable';
      return (
        <ItemList testID="project-deployments.environment.state">
          <EnvironmentPageNavigation navigation={navigation} phone={props.phone} onSelect={selectPage} />
          {environment.snapshot.status === 'unavailable' ? (
            <SurfaceStateCard
              kind="error"
              title={t(homeUnreachable ? 'projects.deployments.unavailableTitle' : 'projects.deployments.environmentErrorTitle')}
              diagnosticCode={diagnosticCode}
              action={{
                label: t('common.retry'),
                onPress: () => {
                  void environment.refresh();
                },
              }}
            />
          ) : (
            <SurfaceStateCard
              kind="loading"
              title={t('common.loading')}
            />
          )}
        </ItemList>
      );
    }

    if (selectedPluginPage && props.lifetime && pluginTarget) {
      return <DeploymentEnvironmentSelectedPluginPage lifetime={props.lifetime} target={pluginTarget}
        catalog={pluginPageCatalog} page={selectedPluginPage} selection={pluginPageSelection} />;
    }

    // Link-only Guest redacted view (Q020 M1): private Environment content is withheld,
    // so show only a safe non-leaking title and the granted Data Link(s) without edit/deploy/settings controls.
    if (detail.content === null) {
      const grantedLinkName = detail.targetLinks
        .map(row => readPlatformResourceName(row.content))
        .find((name): name is string => Boolean(name));
      const redactedTitle = grantedLinkName ?? props.environmentTitle?.(props.environmentId) ?? 'Shared environment';
      const grantedRuntimeLinkId = detail.runtimeTargetLink?.id;
      const redactedItem = redactedDataRead.snapshot.value?.items[0];
      const discoveredDatabases = redactedOwnServer && grantedRuntimeLinkId
        ? (redactedItem?.databaseTargets ?? []).filter(
            descriptor => descriptor.target.kind === 'deployment_service'
              && descriptor.target.targetLinkId === grantedRuntimeLinkId,
          )
        : undefined;
      const discoveredFailure = redactedItem?.databaseSubjectFailure
        ?? (redactedDataRead.snapshot.status === 'unavailable' ? redactedDataRead.snapshot.failure : null);
      const discoveredState = redactedOwnServer
        ? redactedDataRead.snapshot.status === 'loading' && !redactedItem
          ? ({ kind: 'loading' as const })
          : discoveredFailure && (discoveredDatabases?.length ?? 0) === 0
            ? ({ kind: 'failed' as const, code: discoveredFailure.code, onRetry: () => { redactedDataRead.refresh(); } })
            : undefined
        : undefined;
      return (
        <ItemList testID="project-deployments.environment.redacted">
          <PageHeader
            testID="project-deployments.environment.header"
            title={redactedTitle}
            alwaysShowTitle
            leading={<DeploymentEnvironmentMark platform={null} />}
          />
          <DeploymentDataCard
            scope={{ serverId: props.serverId, accountId: props.accountId }}
            detail={detail}
            lifetime={props.lifetime}
            presented={props.demand.mounted && props.demand.visible}
            onOpen={props.onOpenDatabase}
            {...(discoveredDatabases ? { discoveredDatabases } : {})}
            {...(discoveredState ? { discoveredState } : {})}
          />
        </ItemList>
      );
    }

    const environmentContent = detail.content;
    // A removed Environment keeps its address and record; the page says it is gone instead of drawing a live one.
    if (detail.environment.deletedAtMs !== undefined) {
      const removedHistoryPage = history.snapshot.status === 'ready' ? history.snapshot.value : null;
      const neverDeployed = !activeId
        && removedHistoryPage !== null
        && !removedHistoryPage.hasPreviousPage
        && !removedHistoryPage.hasNextPage
        && removedHistoryPage.coverage !== 'partial'
        && removedHistoryPage.items.length === 0;
      return (
        <ItemList testID="project-deployments.environment.removed">
          <PageHeader
            testID="project-deployments.environment.header"
            title={detail.content.name}
            alwaysShowTitle
            leading={<PageHeaderMarkIcon name="cloud-slash" />}
            description={t('projects.deployments.removedOn', { when: formatAsOfTime(detail.environment.deletedAtMs) })}
          />
          <ItemGroup header="none">
            <Item
              testID="project-deployments.environment.removed.notice"
              title={t('projects.deployments.removedTitle')}
              subtitle={t(neverDeployed ? 'projects.deployments.removedNeverDeployedBody' : 'projects.deployments.removedBody')}
              subtitleLines={0}
              mode="info"
              showChevron={false}
            />
          </ItemGroup>
          {history.result.items.length > 0 ? (
            <ItemGroup testID="project-deployments.environment.recent" title={t('projects.deployments.recent')}>
              {history.result.items.slice(0, RECENT_COUNT).map((receipt) => (
                <DeploymentReceiptRow key={receipt.id} receipt={receipt} live={false}
                  removalSubject={deploymentEnvironmentSubject(props.project?.name, environmentContent.name)}
                  actor={deploymentActorIsViewer(receipt.actor, props.accountId) ? t('projects.deployments.byYou') : null}
                  phone={props.phone} onOpen={openReceipt} />
              ))}
            </ItemGroup>
          ) : null}
        </ItemList>
      );
    }

    const machineName = (machineId: string) =>
      machineNames[machineId] ?? t('projects.deployments.aMachine');
    // What serves is live at its address; a first deploy that serves ends there (P60 §1 step 5): its address
    // leads the page and Open is the one primary until the Environment has deployed again.
    // The active receipt serves by definition; the live-address owner decides which states and Domains count.
    const liveAddress = activeReceipt ? resolveDeploymentLiveAddress(activeReceipt, domains.result.items, true) : null;
    const liveUrl = liveAddress?.url ?? null;
    const historyPage = history.snapshot.status === 'ready' ? history.snapshot.value : null;
    const deployedServices = !activeId && historyPage && !historyPage.hasPreviousPage && !historyPage.hasNextPage && historyPage.coverage !== 'partial'
      && historyPage.items.length === 0 ? NO_STARTED_SERVICES
      : readDeploymentNativeServiceRoster(detail.environment.id, runtime, activeReceipt);
    // An address whose Domain needs a look never leads as plainly live; its recovery does.
    const firstServing = liveUrl !== null && !liveAddress?.attention && historyPage !== null && !historyPage.hasNextPage
      && historyPage.coverage !== 'partial'
      && historyPage.items.every(receipt => receipt.operation === 'teardown' || receipt.id === activeId);
    // Declared edges only (#23): the page's one Domains read and the stored template, never a per-resource read.
    const connections = projectDeploymentConnections(detail, domains.result).items;
    // Where a name is only a fact or a clause, an unknown Machine drops out instead of reading "a machine".
    const knownMachine = (machineId: string | null | undefined) => (machineId ? machineNames[machineId] ?? null : null);
    const definition = deploymentDefinitionLabel(detail.content);
    const railpack = detail.content.definition.kind === 'repository' ? detail.content.definition.railpack : undefined;
    const ciHome = getServerProfileById(props.serverId);
    const ciInput = detail.content.definition.kind === 'repository' && detail.environment.capabilities.deploy && props.lifetime && ciHome
      ? { environmentId: detail.environment.id, name: detail.content.name,
          serverIdentityId: detail.environment.serverId, serverApiUrl: ciHome.canonicalServerUrl ?? ciHome.serverUrl,
          scope: props.lifetime.scope, lifetime: props.lifetime } satisfies DeploymentCiInput : null;
    const platformName = platform?.title ?? null;
    const platformResourceName = readPlatformResourceName(runtimeContent);
    // Where it runs, what defines it, then where people reach it (lab d1 header): vps-2 · Compose · compose.yaml · address.
    const ownServerHosted = runtime ? runtime.source.kind === 'host' : definition !== null || railpack !== undefined;
    const meta: PageHeaderMetaFact[] = [
      ...(platformName ? [{ key: 'platform', text: platformName }] : []),
      ...(platformResourceName && !isSameDeploymentName(platformResourceName, detail.content.name)
        && (!props.project || !isSameDeploymentName(platformResourceName, props.project.name))
        ? [{ key: 'platform-resource', text: platformResourceName }] : []),
      ...machineIds.flatMap((machineId) => {
        const name = knownMachine(machineId);
        if (!name) return [];
        const caretaker = props.describeMachineCaretaker?.(machineId) ?? null;
        const text = caretaker ? t('newApp.deploy.serverLookedAfterBy', { server: name, caretaker }) : name;
        const prefix = t('newApp.deploy.serverPrefix');
        return [{
          key: `machine:${machineId}`,
          prefix,
          text,
          testID: `project-deployments.environment.server.${machineId}`,
          accessibilityLabel: `${prefix} ${text}`,
          onPress: () => router.push(machinePageHref({ door: 'rail', target: { machineId, serverId: props.serverId } })),
        }];
      }),
      // The Project the hosting page carries (lab `envOv` meta): named in ink, opening it.
      ...(props.project ? [{ key: 'project', text: props.project.name, testID: 'project-deployments.environment.project',
        accessibilityLabel: t('projects.deployments.overviewStatus.openProject', { project: props.project.name }),
        onPress: props.project.onOpen }] : []),
      ...(ownServerHosted ? [{ key: 'strategy', text: deploymentStrategyLabel(railpack !== undefined) }] : []),
      ...(ownServerHosted && (railpack?.root ?? definition) ? [{ key: 'definition', text: railpack?.root ?? definition!, mono: true }] : []),
      // Overview's live row says the address once it serves; elsewhere the header still names where it is reached.
      ...(domainHost && !(liveUrl && tab === 'overview') ? [{ key: 'domain', text: domainHost, icon: 'globe' as const }] : []),
      ...(maintenanceOn ? [{ key: 'maintenance', text: t('projects.deployments.maintenance.meta'), icon: 'warning' as const }] : []),
    ];
    const environmentEditing: DeploymentEnvironmentEditing | null = props.environmentActions ? {
      actions: props.environmentActions,
      serverId: props.serverId,
      review: props.review,
      onChanged: () => { void environment.refresh(); },
    } : null;
    const { manage, deploy: canDeploy, manageTargets } = detail.environment.capabilities;
    const availability = deploymentDeployAvailability(detail);
    const ready = availability.kind === 'ready' && props.deploy !== null;
    // Overview slots are fixed from the first paint; later reads only append below (R12-D3).
    // A held value stays painted while its read refreshes: only a first read holds a slot.
    const arrival = deploymentOverviewArrival({ deployed: activeId !== null,
      receipt: active.snapshot.value !== null ? 'ready' : active.snapshot.status,
      history: history.snapshot.value !== null ? 'ready' : history.snapshot.status });
    const offline = ready && machineOnline === false;
    const environmentAgentActions = detail.environment.capabilities.manage ? (
      <DeploymentEnvironmentAgentActions serverId={props.serverId} environmentId={detail.environment.id}
        controllerMachineId={controllerMachineId ?? undefined}
        preparation={!props.preparationInList && props.lifetime && detail.content.definition.kind === 'repository'
          ? { lifetime: props.lifetime, projectSourceId: detail.environment.projectSourceId,
            ...(ready ? { onReviewMerged: () => { void pressDeploy(); } } : {}) } : undefined}
        compact={props.phone} emphasis={ready ? 'secondary' : 'primary'} placement={ready ? 'section' : 'facts'} />
    ) : null;
    const { review, environmentId } = props;
    // Turn the page on or off for the whole Environment. Each Domain's replacement keeps its own review: a held one opens
    // the page's approval, and the first refused Domain is the press's outcome.
    const setMaintenance = previewActions && detail.environment.capabilities.manage && ownDomains.length > 0
      ? (enabled: boolean) => {
          const run = () => maintenanceChange.press(async () => {
            const result = await previewActions.setMaintenance({ environmentId, enabled });
            const held = result.outcomes.find((entry) => 'kind' in entry && entry.kind === 'approval_request_created');
            if (held && 'artifactId' in held) review.request(held.artifactId);
            const refused = result.outcomes.find((entry) => 'ok' in entry && entry.ok === false);
            return refused && 'errorCode' in refused ? refused : { ok: true as const };
          });
          if (!enabled) { void run(); return; }
          void Modal.confirm(t('projects.deployments.maintenance.confirmTitle'),
            t('projects.deployments.maintenance.confirmBody', { domains: ownDomains.flatMap((item) => item.content.hostname
              ? [item.content.hostname] : []).join(', ') }),
            { confirmText: t('projects.deployments.maintenance.turnOn') }).then((confirmed) => { if (confirmed) void run(); });
        }
      : null;
    const deployAction = props.deploy;
    const deploy: typeof props.deploy = deployAction ? async (...args) => {
      const [input] = args;
      // Unsaved Compose and Variables edits are part of what the person deploys: a save that is refused or waits stops here.
      if (environmentEditing && definitionDocument.changed && detail.content?.definition.kind === 'stored') {
        const update = await saveStoredDefinitionDocument(environmentEditing.actions, detail.environment, detail.content.definition, definitionDocument.document);
        if (!update.ok) return update;
        environmentEditing.onChanged();
      }
      const saved = await bindings.save();
      if (saved && !saved.ok) return saved;
      const unsaved = saved?.providerVariables?.failures[0];
      if (unsaved) throw new HappyError(unsaved.code, false, { code: unsaved.code });
      if (props.lifetime && !('hostedCredential' in input) && !('sourceIntent' in input && input.sourceIntent?.kind === 'stored')) await prepareDeploymentSourceCheckout(props.lifetime, detail,
        projectSource.resolveSource, 'sourceMethod' in input ? input.sourceMethod : sourceMethod);
      return deployAction(...args);
    } : null;
    // Overview holds the deploy card with its steps: a press on another tab opens it instead of only spinning there.
    const pressOnOverview = (run: Parameters<typeof press>[0]) => {
      if (!overview) openTab('overview');
      return press(run);
    };
    const pressDeploy = async (targetLinkId = availability.kind === 'ready' ? availability.targetLinkId : null) => {
      if (!deploy || !targetLinkId) return;
      const branch = detail.content?.definition.kind === 'repository' ? detail.content.definition.ref : undefined;
      const hosted = readHostedDeploymentTarget(detail, targetLinkId, { operation: 'vercel.deploy', branch });
      await pressOnOverview(() => deploy(hosted ? { environmentId, ...hosted, ...(hosted.brokerReview && branch ? { branch } : {}) }
        : { environmentId, targetLinkId, ...(onFailure ? { onFailure } : {}), ...(sourceMethod ? { sourceMethod } : {}) }));
    };
    const liveSource = active.snapshot.value?.facts?.source ?? null;
    const liveSha = liveSource?.kind === 'repository' ? liveSource.sha : null;
    const hostedRuntime = readHostedDeploymentTarget(detail);
    const hostedSource = readHostedDeploymentSource(active.snapshot.value?.content?.sourceIntent);
    const redeployStoredImage = detail.content.definition.kind === 'stored'
      && activeReceipt !== null && 'images' in activeReceipt.content
      && activeReceipt.content.images.some(image => image.registryReference !== undefined);
    const canRedeploy = hostedRuntime ? hostedSource !== null : liveSha !== null || redeployStoredImage;
    const pressRedeploy = async () => {
      if (!deploy || availability.kind !== 'ready') return;
      if (hostedRuntime && hostedSource) {
        const reviewed = readHostedDeploymentTarget(detail, availability.targetLinkId, { operation: 'vercel.deploy', ...hostedSource });
        await pressOnOverview(() => deploy({ environmentId, ...(reviewed ?? hostedRuntime), ...hostedSource }));
      } else if (redeployStoredImage) {
        await pressDeploy();
      } else if (liveSha) {
        await pressOnOverview(() => deploy({ environmentId, targetLinkId: availability.targetLinkId,
          ...(onFailure ? { onFailure } : {}), sha: liveSha, ...(sourceMethod ? { sourceMethod } : {}) }));
      }
    };
    const deployBlocked =
      deploying ||
      // A deploy that still runs holds the next one, whoever started it and wherever this page was opened from.
      runningAttemptId !== null ||
      offline ||
      reviewPending ||
      (outcome?.kind === 'refused' && outcome.reason === 'unsupported');
    const deployDisplay = firstServing ? 'secondary' as const : undefined;
    const deployTint = firstServing ? theme.colors.text.primary : theme.colors.button.primary.tint;
    const primaryDeploy = ready ? (
      <RoundButton
        testID="project-deployments.environment.deploy"
        display={deployDisplay}
        size="normal"
        // Beside its chevron the two read as one split control (lab d1 header).
        joinedEdge={canRedeploy ? 'end' : undefined}
        // A phone's pinned primary spans the bar (lab d1p).
        style={props.phone ? styles.phoneDeploy : undefined}
        title={t('projects.deployments.deploy')}
        leading={
          <Icon
            name="rocket-launch"
            size={14}
            color={deployTint}
          />
        }
        loading={deploying}
        disabled={deployBlocked}
        onPress={() => {
          void pressDeploy();
        }}
      />
    ) : undefined;
    // Deploy's chevron holds the other ways to deploy that can succeed now (lab d1 header).
    const deployButton =
      primaryDeploy && canRedeploy ? (
        <View style={[styles.split, props.phone && styles.phoneSplit]}>
          {primaryDeploy}
          <DeployMoreMenu
            display={deployDisplay}
            tint={deployTint}
            disabled={deployBlocked}
            phone={props.phone}
            redeployStoredImage={redeployStoredImage}
            onRedeploy={() => {
              void pressRedeploy();
            }}
          />
        </View>
      ) : (
        primaryDeploy
      );
    // Earlier settled teardowns are named to the removal, which admits them as proof nothing of it still runs.
    const settledTeardowns = (history.snapshot.value?.items ?? [])
      .filter((receipt) => receipt.operation === 'teardown' && receipt.state === 'succeeded')
      .map((receipt) => receipt.id);
    const knownHistory = historyPage;
    const historyScope = knownHistory
      ? { items: knownHistory.items, complete: !knownHistory.hasNextPage && knownHistory.coverage !== 'partial' }
      : null;
    const hasNoDeploymentHistory = (targetLinkId: string | null) => knownHistory !== null && !knownHistory.hasNextPage
      && knownHistory.coverage !== 'partial' && !knownHistory.items.some(receipt => receipt.operation !== 'teardown'
        && receipt.state !== DEPLOYMENT_SKIPPED_STATE_V1 && (!targetLinkId || receipt.targetLinkId === targetLinkId));
    const openDisposition = (targetLinkId: string | null, initialChoice?: 'detach') => {
      const links = disposition.review.retainedTargets;
      const subject = targetLinkId ? links.find((link) => link.id === targetLinkId) ?? null : null;
      const running = subject ? subject.activeDeploymentId !== null : links.some((link) => link.activeDeploymentId !== null);
      const machines = subject ? subject.machines : machineIds;
      const dispositionRow = detail.targetLinks.find(row => row.targetLink.id === (targetLinkId ?? detail.environment.runtimeTargetLinkId));
      // An adoption can have native resources before its first Happier receipt. Ask the teardown owner to review it.
      const imported = dispositionRow?.content?.nativeOrigin !== undefined;
      const neverDeployed = !imported && !running && hasNoDeploymentHistory(targetLinkId);
      const subjectLinks = targetLinkId
        ? detail.targetLinks.filter(row => row.targetLink.id === targetLinkId).map(row => row.targetLink)
        : detail.targetLinks.map(row => row.targetLink);
      const requiresTeardown = imported || subjectLinks.some(link => deploymentTargetLinkRequiresTeardownV1(link, historyScope));
      const { onDeleted } = props;
      const dispositionLink = dispositionRow?.targetLink;
      const dispositionPlatformRef = dispositionLink?.source.kind === 'plugin' ? dispositionLink.source.contribution : null;
      const dispositionPlatform = platforms.state.status === 'ready' && dispositionPlatformRef
        ? platforms.state.targets.find(target => target.pluginId === dispositionPlatformRef.pluginId
          && target.targetId === dispositionPlatformRef.localId) : null;
      const provider = dispositionPlatformRef ? dispositionPlatform?.title ?? dispositionLink?.targetKind ?? null : null;
      const linkedDatabases = detail.targetLinks.filter(row => isCurrentManagedDataLinkV1(row.targetLink));
      const dataTargets = platforms.state.status === 'ready' ? managedDataTargets(platforms.state.declarations) : [];
      // The removal owner decides which choices exist and where the review starts (created: Delete; linked: Unlink).
      const removal = selectDeploymentTargetRemovalChoicesV1(dispositionLink?.source,
        platforms.state.status === 'ready' ? platforms.state.targets : [], dispositionRow?.content?.providerResourceOrigin);
      return import('./DeploymentDispositionSheet').then(({ showDeploymentDispositionSheet }) => {
        showDeploymentDispositionSheet({
          subject: targetLinkId ? { kind: 'target', targetLinkId } : { kind: 'environment' },
          initialChoice,
          // Stop and remove tears down first; then the target is unlinked or the Environment deleted. Named with its Project
          // ("Delete Team Wiki Production"), so two Productions read apart (R21-D7).
          name: deploymentEnvironmentSubject(props.project?.name, environmentContent.name) ?? environmentContent.name,
          machine: machines.length > 0 ? machines.map(machineName).join(', ') : null,
          telemetryCollector: !targetLinkId && detail.environment.telemetryMachineId
            ? machineName(detail.environment.telemetryMachineId) : null,
          linkedData: [...new Set(linkedDatabases.map(({ targetLink }) => dataTargets.find(target => targetLink.source.kind === 'plugin'
            && target.pluginId === targetLink.source.contribution.pluginId && target.targetId === targetLink.source.contribution.localId)?.title
            ?? targetLink.targetKind))].join(', ') || null,
          provider,
          running,
          teardownRequired: requiresTeardown,
          services: dispositionRow?.content?.nativeOrigin ? undefined : services.map((service) => service.name),
          // An Environment never deployed left nothing on a Machine to detach (R14-D9); a linked target and a provider
          // resource (which exists whether or not anything deployed) keep their choice.
          hasRetainedAssociations: targetLinkId ? subject !== null : links.length > 0 && (provider !== null || !neverDeployed),
          neverDeployed: !targetLinkId && provider === null && neverDeployed,
          canRemove: removal.choices.includes('delete'),
          ...(dispositionPlatformRef && provider ? { providerResource: {
            name: readPlatformResourceName(dispositionRow?.content, provider) ?? environmentContent.name,
            consequence: dispositionPlatform?.teardownConsequence ?? null, defaultChoice: removal.defaultChoice } } : {}),
          ...(dispositionLink?.source.kind === 'host'
            ? { ...(machines.length > 1 ? { volumeMachineName: machineName } : {}), reviewVolumes: async (signal: AbortSignal) => {
                if (!requiresTeardown) return { volumes: [] };
                const result = await props.disposition!.teardown({ environmentId: detail.environment.id,
                  ...(targetLinkId ? { targetLinkId } : {}), reason: 'manual', mode: 'preview' }, { signal });
                if (!result.ok) {
                  if ('errorCode' in result) throw result;
                  throw new HappyError(result.error, true, { code: result.error, details: result });
                }
                if (!('kind' in result) || result.kind !== 'preview') throw new HappyError('invalid_action_output', false,
                  { code: 'invalid_action_output' });
                return result;
              } } : {}),
          ...(!targetLinkId || requiresTeardown ? { domains: { controller: props.controller, environmentId: detail.environment.id } } : {}),
          // This review is the person's confirmation of the exact Actions, so the front door does not ask again.
          // Teardown follows the canonical custody rule; Home admits direct removal of a resource-free configured record.
          // Provider deletion is one teardown the provider carries out; deleting only the target keeps the Environment.
          run: (choice, volumes) => choice === 'remove' && dispositionPlatformRef
            ? disposition.stopAndRemove(targetLinkId, undefined, undefined,
              { providerRemoval: 'delete', ...(targetLinkId ? { removeEnvironment: false } : {}) })
            : choice === 'remove' && requiresTeardown && (targetLinkId !== null || detail.environment.runtimeTargetLinkId != null)
            ? disposition.stopAndRemove(targetLinkId, undefined, volumes)
            : targetLinkId
              ? disposition.unlink(targetLinkId, choice === 'detach' ? { kind: 'detachKeepRunning' } : { kind: 'afterTeardown' },
                { confirmed: true })
              : disposition.deleteEnvironment(choice === 'detach'
                ? { kind: 'detachKeepRunning' }
                : { kind: 'afterTeardown', deploymentIds: settledTeardowns },
              { confirmed: true }),
          recovery: { controller: props.controller, environmentId: props.environmentId,
            cancel: props.cancel ?? null, review, onOpenReceipt: props.onOpenReceipt,
            onHistory: () => onNavigate({ tab: 'history', section: null }) },
          onApproval: review.request,
          closeBrokerGrants: disposition.closeBrokerGrants,
          onDone: (outcome) => {
            if (outcome.kind !== 'deleted') return;
            if (outcome.nativeCleanupWarnings?.length) {
              Modal.alert(t('projects.deployments.receipt.cleanupWarningTitle'),
                describeDeploymentCleanupWarnings(outcome.nativeCleanupWarnings, machineName));
            }
            onDeleted?.();
          },
        });
      });
    };
    // Link a machine (lab `servers/add`): the sheet is where the link is made, wherever the person asks for it.
    const openLink = disposition.canLink ? async () => {
      const { showDeploymentLinkMachineSheet } = await import('./DeploymentLinkMachineSheet');
      showDeploymentLinkMachineSheet({
        name: environmentContent.name,
        serverId: props.serverId,
        suggestedMachineId: detail.environment.controllerMachineId,
        linkedMachineId: detail.runtimeTargetLink?.source.kind === 'host' ? detail.runtimeTargetLink.machines[0] ?? null : null,
        storedDefinition: environmentContent.definition.kind === 'stored',
        run: (machine) => disposition.link(machine, { confirmed: true }),
        onApproval: review.request,
      });
    } : null;
    // Add a platform target: the same manage-targets capability as a machine link, through the plugin's own target.
    const platformLink = props.platformLink ?? null;
    const lifetime = props.lifetime ?? null;
    const chooseSourceMethod = async (value: DeploymentSourceMethodV1) => {
      if (!runtime || !platform) return;
      if (value !== 'gitIntegration' || !runtimeContent?.preparedNative?.pages) {
        setMethodCheck(null);
        setSourceMethod({ targetLinkId: runtime.id, value });
        return;
      }
      const coordinate = { targetLinkId: runtime.id, revision: runtime.revision };
      const unavailable = readDeploymentRefusal('deployment_content_unavailable');
      const principal = runtimeContent.credentialPrincipal;
      if (!platformLink || !lifetime || !principal || !('target' in principal) || principal.target.kind !== 'account') {
        setMethodCheck({ ...coordinate, outcome: unavailable });
        return;
      }
      if (currentMethodCheck?.outcome === null) return;
      setMethodCheck({ ...coordinate, outcome: null });
      let outcome: PlatformInspectOutcome = unavailable;
      try {
        type MutableJson = Parameters<typeof platformLink.checkPlatformTarget>[0]['fields'][string];
        const toMutableJson = (v: unknown): MutableJson => {
          if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
          if (Array.isArray(v)) return v.map(toMutableJson);
          if (typeof v === 'object') {
            return Object.fromEntries(
              Object.entries(v).filter(([, val]) => val !== undefined).map(([k, val]) => [k, toMutableJson(val)]),
            );
          }
          return null;
        };
        const checkFields: Record<string, MutableJson> = { sourceMethod: value };
        if (runtimeContent.providerIdentity !== undefined) checkFields.providerIdentity = toMutableJson(runtimeContent.providerIdentity);
        if (runtimeContent.providerEnvironment !== undefined) checkFields.providerEnvironment = toMutableJson(runtimeContent.providerEnvironment);
        if (runtimeContent.preparedNative !== undefined) checkFields.preparedNative = toMutableJson(runtimeContent.preparedNative);
        const checked = await platformLink.checkPlatformTarget({
          projectSourceId: detail.environment.projectSourceId, environmentId: detail.environment.id,
          target: { pluginId: platform.pluginId, localId: platform.targetId }, credentialRef: principal.target.account,
          fields: checkFields,
        });
        outcome = checked.kind === 'alreadyLinked'
          ? (runtimeContent.providerIdentity && runtimeContent.providerEnvironment
            ? { kind: 'ready', provider: { ...runtimeContent, credentialPrincipal: principal,
                providerIdentity: runtimeContent.providerIdentity, providerEnvironment: runtimeContent.providerEnvironment } }
            : unavailable)
          : checked;
      } catch (error) {
        const refusal = readDeploymentActionError(error);
        outcome = refusal.kind === 'refused' ? refusal : unavailable;
      } finally {
        if (lifetime.isCurrent()) {
          setMethodCheck(current => current?.targetLinkId === coordinate.targetLinkId && current.revision === coordinate.revision
            ? { ...coordinate, outcome } : current);
        }
      }
    };
    const previewAvailability = deploymentPreviewAvailability(detail);
    const configurePreviews = manage && previewAvailability !== 'needsRepository';
    const previewStateTitle = t(previewAvailability === 'on'
      ? 'projects.deployments.settingsSections.previewsOn'
      : 'projects.deployments.settingsSections.previewsOff');
    const intended = environmentContent.intendedPlatform;
    const openPlatform = disposition.canLink && platformLink && lifetime ? (initialTargetKey?: string) => {
      showDeploymentPlatformTargetSheet({
        // Unlinked, it opens on the platform the Environment was created for.
        initialTargetKey: initialTargetKey ?? (intended ? `${intended.pluginId}/${intended.localId}` : null),
        name: environmentContent.name,
        environment: { id: detail.environment.id, revision: detail.environment.revision,
          projectSourceId: detail.environment.projectSourceId, controllerMachineId,
          definition: environmentContent.definition.kind === 'repository' ? environmentContent.definition : { kind: 'stored' } },
        ownerAccountId: props.accountId,
        lifetime,
        actions: platformLink,
        onApproval: review.request,
        ...(props.onOpenRecoveryDestination ? { onOpenRecoveryDestination: props.onOpenRecoveryDestination } : {}),
      });
    } : null;
    const previewRepository = readProjectSourceRepositoryIdentityV1(projectSource.source?.source.repository)
      ?? props.workspaceRef?.repositoryIdentity;
    const checkPreviewRepositoryAccess = openPlatform && platform && runtimeContent?.repositoryAccess?.status === 'needsGitAccess'
      ? () => openPlatform(platform.key) : undefined;
    // Restore a backup: the pre-migration dump the serving deploy kept, read from the active receipt the page
    // already holds. The restore Action decides admission at each press.
    const servingReceipt = activeReceipt;
    const servingVersion = servingReceipt?.facts.source ? deploymentRevisionLabel(servingReceipt.facts.source) : null;
    const fleetLink = runtime?.targetKind === 'ownServer' && runtime.source.kind === 'host'
      ? { ...runtime, source: runtime.source } : null;
    // A partial Domain page cannot establish whether all replayed routes have a saved Tunnel selection.
    const fleetDomains = domains.result.status === 'ready' && !domains.hasNextPage && !domains.hasPreviousPage
      ? domains.result.items : undefined;
    const openFleet = lifetime && detail.environment.capabilities.manageTargets && fleetLink
      ? async () => {
        const { showDeploymentFleetSheet } = await import('./DeploymentFleetSheet');
        showDeploymentFleetSheet({ detail, runtimeLink: fleetLink, receipt: servingReceipt, lifetime, domains: fleetDomains });
      } : null;

    const retainedBackup = backupSummary.result.value && servingReceipt
      ? retainedBackupFromSummary(backupSummary.result.value, servingVersion, detail.content.backup) : null;
    const restoreAction = props.restore ?? null;
    const restoreOperands = retainedBackup ? deploymentRestoreOperands(detail, retainedBackup) : null;
    const restoreTarget = deploymentDataTargetOperands(detail);
    const backupSources = detail.content.backup && 'configRevision' in detail.content.backup ? detail.content.backup.sources : [];
    const uploadDestinations = backupSources.flatMap<NonNullable<DeploymentRestoreSheetInput['uploadTarget']>['destinations'][number]>(source => {
      if (source.kind === 'volume') return [{ kind: 'volume', service: source.service, volume: source.volume }];
      const data = environmentContent.template?.data?.find(entry => entry.service === source.service);
      const destination = deploymentRestoreDatabaseUploadDestination(source.service, data?.engine, retainedBackup);
      return destination ? [destination] : [];
    });
    const uploadTarget: DeploymentRestoreSheetInput['uploadTarget'] = lifetime && restoreTarget && activeId && uploadDestinations.length
      ? { scope: lifetime.scope, operands: { ...restoreTarget, deploymentId: activeId }, destinations: uploadDestinations } : undefined;

    // P10: the Add sheet opens over the Environment, in place; it never leaves for Store. Settings › Backups reuses it.
    const openAddDatabase = lifetime && manage ? async () => {
      const { showDeploymentAddSheet } = await import('./DeploymentDatabasePage');
      showDeploymentAddSheet({ detail, lifetime, review: props.review, machineName, catalogFilters: DEPLOYMENT_DATABASE_CATALOG_FILTER,
        onNavigate: (destination) => openTab(destination.tab),
        ...(props.onOpenRecoveryDestination ? { onOpenRecovery: props.onOpenRecoveryDestination } : {}) });
    } : null;
    const templateRef = detail.content.template?.templateRef;
    const latestTemplate = catalogUpdate.upstream?.state === 'update_available' ? catalogUpdate.upstream.latest : undefined;
    const openTemplateUpdate = lifetime && templateRef && detail.environment.capabilities.manage
      && detail.environment.capabilities.manageBindings ? async () => {
        const { showDeploymentTemplateUpdateSheet } = await import('./DeploymentDatabasePage');
        showDeploymentTemplateUpdateSheet({
          detail, lifetime, review: props.review, machineName, catalogFilters: {},
          template: { sourceId: templateRef.sourceId, itemId: templateRef.itemId, ...(latestTemplate ? { latest: latestTemplate } : {}) },
          onNavigate: destination => openTab(destination.tab),
          ...(props.onOpenRecoveryDestination ? { onOpenRecovery: props.onOpenRecoveryDestination } : {}),
        });
      } : null;
    // The repository's own backups lead the sheet, newest first, as the Database page lists them (R15-D3: a backup
    // made a minute earlier was missing and only an upload was offered).
    const backupConfigRevision = detail.content.backup && 'configRevision' in detail.content.backup
      ? detail.content.backup.configRevision : null;
    const retainedChoice: DeploymentRestoreChoice | null = retainedBackup && restoreOperands ? { snapshotId: retainedBackup.restoreBackupId,
      takenAtMs: retainedBackup.takenAtMs, kind: 'beforeMigration', restore: { backup: retainedBackup, operands: restoreOperands } } : null;
    const loadRestoreChoices = previewActions && restoreTarget && activeId && backupConfigRevision !== null
      ? async (): Promise<readonly DeploymentRestoreChoice[]> => deploymentBackupCaptureChoices({
        inventory: await previewActions.backupInventory({ ...restoreTarget, deploymentId: activeId, configRevision: backupConfigRevision }),
        target: restoreTarget, deploymentId: activeId, sourceIds: 'all', service: retainedBackup?.service ?? '',
        database: retainedBackup?.database ?? '', backupSources, retainedChoice,
      }) : null;
    const openRestore: DeploymentRestoreOpen | null = canDeploy && restoreAction && (retainedBackup && restoreOperands || uploadTarget || loadRestoreChoices) ? async (lastBackup) => {
      const knownChoice = restoreTarget && activeId && backupConfigRevision !== null ? deploymentLastBackupChoice({
        lastBackup, configRevision: backupConfigRevision, target: restoreTarget, deploymentId: activeId, backupSources }) ?? retainedChoice : retainedChoice;
      const { showDeploymentRestoreSheet } = await import('./DeploymentRestoreSheet');
      showDeploymentRestoreSheet({
        serverId: detail.environment.serverId,
        name: environmentContent.name,
        targetLinks: detail.targetLinks,
        machine: machineName(restoreOperands?.machineId ?? uploadTarget?.operands.machineId ?? restoreTarget!.machineId),
        ...(loadRestoreChoices ? { loadChoices: loadRestoreChoices, ...(knownChoice ? { fallbackChoice: knownChoice } : {}) } : {}),
        ...(retainedBackup && restoreOperands ? { backup: retainedBackup, operands: restoreOperands } : {}),
        ...(uploadTarget ? { uploadTarget } : {}),
        restore: (input, operation) => restoreAction(input, operation),
        onApproval: review.request,
        onRestoreInCopy: (service, snapshotId) => {
          const copy = props.onCopyLatestBackup;
          return manage && copy && deploymentCopyLatestBackupServices(detail).includes(service) ? () => copy(detail, snapshotId) : null;
        },
        onOpenServiceLogs: logsOffered ? openLogs : undefined,
        onOpenRecovery: (destination) => openTab('settings', destination === 'backupSetup' ? 'backups' : 'registry'),
      });
    } : null;
    const moveEligibility = readDeploymentMoveEligibility(detail, runtime, activeReceipt, lifetime);
    const moveMenu = moveEligibility.kind === 'ready' ? 'ready'
      : moveEligibility.reason === 'hasLocalData' && props.onOpenRecoveryDestination ? 'localData' : null;
    const promotionTarget = activeReceipt && readDeploymentPromotionTarget(activeReceipt, detail, platform?.promote);
    const canOpenHistory = activeId !== null && history.result.items.some((receipt) => receipt.id !== activeId && isDeploymentRollbackSourceEligibleV1(receipt.state));
    const canDeployProduction = canDeploy && Boolean(props.promote && detail.environment.protection === 'nonProduction' && activeReceipt && promotionTarget);
    const isPinned = pinned.includes(detail.environment.id);
    const withEnvironmentMenu = (children: (menu: React.ReactElement) => React.ReactNode) => (
      <EnvironmentHeaderMenu
        canDuplicate={Boolean(props.onDuplicate)}
        onDuplicate={() => props.onDuplicate?.(detail)}
        moveMenu={moveMenu}
        onMove={() => {
          if (moveEligibility.kind === 'ready') showDeploymentMoveSheet({ detail, move: moveEligibility });
          else if (moveMenu === 'localData') props.onOpenRecoveryDestination?.('databaseRecovery');
        }}
        canOpenHistory={canOpenHistory}
        onOpenHistory={() => selectPage('history')}
        onOpenSettings={() => selectPage('settings')}
        canToggleMaintenance={Boolean(setMaintenance)}
        maintenanceOn={maintenanceOn}
        onToggleMaintenance={() => setMaintenance?.(!maintenanceOn)}
        logsOffered={logsOffered}
        logsOpen={navigation.companion.activeId === 'logs'}
        onToggleLogs={() => {
          if (navigation.companion.activeId === 'logs') navigation.companion.close();
          else navigation.companion.open('logs');
        }}
        deleteTitle={disposition.canDelete ? t('projects.deployments.menuDelete', { name: environmentContent.name }) : null}
        onDelete={() => openDisposition(null)}
        canDeployProduction={canDeployProduction}
        onDeployProduction={async () => {
          if (!props.promote || !activeReceipt || !promotionTarget) return;
          const { showDeploymentPromotionSheet } = await import('./DeploymentPromotionSheet');
          showDeploymentPromotionSheet({
            controller: props.controller, serverId: props.serverId, sourceEnvironmentId: detail.environment.id,
            sourceDeploymentId: activeReceipt.deployment.id, target: promotionTarget,
            production: { source: detail.environment, create: props.onCreateProduction },
            name: environmentContent.name, version: servingVersion ?? activeReceipt.deployment.id,
            promote: props.promote, review,
            onOpenReceipt: (environmentId, deploymentId) => props.onOpenPromotionReceipt?.(environmentId, deploymentId),
          });
        }}
        isPinned={isPinned}
        onTogglePin={() => {
          void pinProjectService({ serverId: props.serverId, environmentId: detail.environment.id, pinned: !isPinned });
        }}
      >
        {children}
      </EnvironmentHeaderMenu>
    );
    const machineLabel = machineName(machineIds[0] ?? '');
    const offlineMachine = offline ? knownMachine(machineIds[0]) : null;
    const receipts = history.result.items;
    const recentReceipts = receipts.slice(0, RECENT_COUNT);
    const openServingReceipt = () => { if (activeReceipt) props.onOpenReceipt(activeReceipt.deployment.id); };
    // Overview owns the whole precedence; other tabs keep only what blocks their own presses.
    const latest = overview ? history.result.items[0] ?? null : null;
    const catalogUpdatePending = catalogUpdate.loading
      && !catalogUpdate.upstream && !catalogUpdate.error;
    // Between settlement and refresh the held read can still describe the retired link.
    const settledReinstall = disposition.outcome?.kind === 'reinstalled'
      && disposition.outcome.replacedTargetLinkId === detail.environment.runtimeTargetLinkId;
    const runtimeReinstall = settledReinstall ? null : detail.runtimeReinstall ?? null;
    const reinstallMachine = runtimeReinstall ? knownMachine(runtimeReinstall.machines[0]!.machineId) : null;
    // Reinstall on this Machine (the read's fact): relink and re-seal through the disposition owner, then the page's
    // own Deploy, so its progress and Receipt are the ordinary ones. Offered only when the read says it may run.
    const openReinstall = runtimeReinstall?.available && disposition.canLink ? async () => {
      const { showDeploymentReinstallSheet } = await import('./DeploymentReinstallSheet');
      showDeploymentReinstallSheet({
        name: environmentContent.name,
        machine: reinstallMachine ?? t('projects.deployments.aMachine'),
        reinstall: runtimeReinstall,
        secretScope: props.lifetime?.scope ?? null,
        run: () => disposition.reinstall(runtimeReinstall.machines, { confirmed: true }),
        // The relinked target is the one Deploy runs on; the read refreshes behind it.
        onReinstalled: (targetLinkId) => {
          void pressDeploy(targetLinkId);
          void environment.refresh();
        },
        onApproval: review.request,
      });
    } : null;
    const attention = deploymentEnvironmentAttention({
      machineOffline: offlineMachine !== null,
      machineReinstalled: runtimeReinstall !== null,
      noTarget: availability.kind === 'noTarget',
      controller: overview ? detail.controller ?? null : null,
      refused: outcome?.kind === 'refused',
      refusedDeploymentId: outcome?.kind === 'refused'
        ? DeploymentExecutionFailureDetailsV1Schema.safeParse(outcome.failure?.details).data?.deploymentId ?? null : null,
      reviewPending,
      latest,
      health: overview ? detail.healthAggregate ?? null : null,
      catalogUpdate: overview && detail.environment.capabilities.manage && Boolean(templateRef && (catalogUpdatePending || catalogUpdate.upstream
        && catalogUpdate.upstream.state !== 'current' || catalogUpdate.error)),
      maintenance: maintenanceOn,
    });
    // "Deploy when finished" runs the repository's newest commit after the running one; a stored definition has no newer
    // source to wait for, so it is offered only where a repository can move ahead (R16-D2).
    const deployWhenFinished = ready && deploy && availability.kind === 'ready' && detail.content.definition.kind === 'repository' ? () => {
      void press(() => deploy({ environmentId, targetLinkId: availability.targetLinkId, ...(onFailure ? { onFailure } : {}), whenBusy: 'supersede', ...(sourceMethod ? { sourceMethod } : {}) }));
    } : null;
    const liveDomain = liveAddress?.attention ? liveAddress.domain : null;
    const checkDomainHealth = canDeploy ? props.domainActions?.checkDomainHealth : undefined;
    const liveActions = (url: string) => (
      <DeploymentLiveAddressActions url={url} serverId={props.serverId} accountId={props.accountId}
        testIDPrefix="project-deployments.environment.live" openEmphasis={firstServing ? 'primary' : 'secondary'}
        checkAgain={liveDomain && checkDomainHealth ? { review: props.review, onSettled: () => { void environment.refresh(); },
          run: () => checkDomainHealth({ environmentId, domainId: liveDomain.id, targetLinkId: liveDomain.targetLinkId,
            preferCertificate: liveDomain.preferCertificate }) } : null} />
    );
    const buildRecovery = (code: string | undefined, id: string, refusal?: Readonly<{ details?: unknown; failureCause?: Parameters<typeof readMissingComposeFileText>[3] }>) => {
      const source = detail.content?.definition;
      const text = code && source?.kind === 'repository' && source.compose
        ? readMissingComposeFileText(source.compose.path, code, refusal?.details, refusal?.failureCause) : null;
      if (text && source?.kind === 'repository') {
        // Another build of the same branch, saved to this Environment, then its own Deploy.
        const buildAutomatically = previewActions && detail.environment.capabilities.manage && ready ? () => void (async () => {
          if (await buildChange.press(() => previewActions.updateEnvironment(detail.environment,
            { definition: { from: 'repository', ref: source.ref, railpack: {} } }))) await pressDeploy();
        })() : null;
        return { text, editor: buildChange.outcome
          ? <DeployOutcomeBanner controller={buildChange.banner} machine={machineLabel} copy="setting" placement="inline" /> : null,
        action: buildAutomatically ? { label: t('projects.deployments.preparation.railpack.buildAutomatically'),
          testID: 'project-deployments.environment.run.railpack.fix', onPress: buildAutomatically } : null };
      }
      if (!railpack) return null;
      const remedy = readDeploymentRailpackRecovery(code);
      if (!remedy) return null;
      if (remedy.kind === 'override') return { text: remedy.text,
        editor: previewActions && detail.environment.capabilities.manage && ready ? (
          <RailpackOverrideRecovery key={`${id}:${detail.environment.revision}`} field={remedy.field} saved={railpack}
            review={review} machine={machineLabel} onChanged={environment.refresh}
            onSave={overrides => previewActions.updateEnvironment(detail.environment, { railpack: overrides })}
            onDeploy={pressDeploy} />
        ) : null, action: null };
      const setup = remedy.kind === 'setup';
      const builder = buildMachineId ?? controllerMachineId;
      const scope = props.lifetime?.scope;
      const onPress = setup
        ? scope && builder ? () => openRailpackSetup(scope, builder) : null
        : detail.environment.capabilities.manage ? () => openTab('settings', 'servers-build') : null;
      return { text: remedy.text, editor: null, action: onPress ? {
        label: t(setup ? 'projects.deployments.preparation.railpack.reviewSetup'
          : 'projects.deployments.preparation.railpack.editOverride'),
        testID: 'project-deployments.environment.run.railpack.fix', onPress,
      } : null };
    };
    // The deploy the card carries (lab siaR3 Q8, owner 11-28): what the attention owner calls running or the latest
    // failure. Its title, cause and ways forward are the ones History and the failure banner said (R15-D6, R16-D2).
    const cardRun = ((): DeploymentCardRun | null => {
      if (attention?.kind !== 'deploying' && attention?.kind !== 'latestFailed' && attention?.kind !== 'machineOffline') return null;
      const runId = attention.deploymentId;
      if (runId === undefined) return null;
      const running = attention.kind !== 'latestFailed';
      const failure = latest?.failure ?? null;
      // Running, the commit subject it deploys (the title already names its revision); failed, the cause in words.
      const words = deploymentCardRunWords(latest, running ? 'running' : 'failed', failure);
      const lead = words.lead;
      const openRun = { label: t('projects.deployments.overviewStatus.openReceipt'), testID: 'project-deployments.environment.run.receipt',
        onPress: () => props.onOpenReceipt(runId) };
      const historyFacts = latest?.id === runId ? readOpenedDeploymentHistoryReceiptFactsV1(latest) : null;
      const band = (placement: StyleProp<ViewStyle>) => (
        <DeploymentReceiptLogBand testID="project-deployments.environment.run.log" serverId={props.serverId}
          controller={props.controller} environmentId={detail.environment.id} deploymentId={runId} demand={props.demand}
          running={running} facts={historyFacts} readLogs={props.readLogs ?? null} lines={RUN_LOG_LINES} style={placement} />
      );
      if (running) {
        return {
          kind: 'running', band, lead, steps: latest?.steps ?? NO_RUN_STEPS, startedAtMs: latest?.startedAtMs ?? null,
          // What runs, to which version ("Rolling back to 5a2b720", "Deploying d3cccd4"): History's own title for it.
          title: words.title,
          // While it can still stop, Cancel is its action and the receipt is one press away beside it (lab dt10).
          ...(runCancellation.canCancel && !runCancellation.cancelRequested && runningAttempt?.deployment.id === runId ? {
            action: { label: t('common.cancel'), testID: 'project-deployments.environment.run.cancel', onPress: runCancellation.pressCancel },
            secondaryAction: openRun,
          } : {
            action: openRun,
            secondaryAction: deployWhenFinished ? { label: t('projects.deployments.overviewStatus.deployWhenFinished'),
              testID: 'project-deployments.environment.run.deployWhenFinished', onPress: deployWhenFinished } : null,
          }),
        };
      }
      // The cause's own fix when the receipt names one, else the receipt.
      const railpackFix = buildRecovery(failure?.code, runId, { details: failure, failureCause: failure?.failureCause });
      const cause = failure && !railpackFix ? readDeploymentRefusalRecovery(failure.code, failure) : null;
      const fix = cause && banner.openRecovery && cause.nextAction.destination !== 'logs'
        && cause.nextAction.destination !== 'deploy' ? cause.nextAction : null;
      return {
        kind: 'failed', band, lead: railpackFix?.text ?? lead, steps: latest?.steps ?? NO_RUN_STEPS, startedAtMs: null,
        title: words.title,
        action: railpackFix?.action ?? (fix ? { label: fix.label, testID: 'project-deployments.environment.run.fix', onPress: () => banner.openRecovery?.(fix.destination,
          { deploymentId: runId, statefulService: fix.statefulService }) } : openRun),
        secondaryAction: railpackFix?.action || fix ? openRun : null,
        recovery: railpackFix?.editor,
      };
    })();
    const attentionNotice = (() => {
      switch (attention?.kind) {
        case undefined:
          // An accepted Deploy is said by the deploy card itself (its queued and running tracks); a separate "Deploy
          // started" notice arrived only once the Action settled, after the deploy, and pushed the page down (R10 D11).
          return null;
        case 'machineOffline':
          // The notice slot draws every condition as its one banner, on the sheets' edges a section gap under the tabs
          // (R2-D10: a freshness line inside a section took the rows' inset and sat 4 px under the tabs).
          return (
            <AttentionBanner
              testID="project-deployments.environment.offline"
              tone="neutral"
              title={t('projects.deployments.machineOffline', { machine: offlineMachine! })}
            />
          );
        case 'machineReinstalled':
          // One control, or the reason it is not offered (another person controls that Machine or this Project).
          return (
            <AttentionBanner
              testID="project-deployments.environment.reinstall"
              tone="warning"
              title={t('projects.deployments.overviewStatus.reinstallTitle', { machine: reinstallMachine ?? t('projects.deployments.aMachine') })}
              description={openReinstall ? t('projects.deployments.overviewStatus.reinstallBody')
                : t('projects.deployments.overviewStatus.reinstallUnavailable')}
              {...(openReinstall ? { action: { label: t('projects.deployments.overviewStatus.reinstallAction'), onPress: openReinstall } } : {})}
            />
          );
        case 'noTarget':
          return (
            <AttentionBanner
              testID="project-deployments.environment.unavailable.noTarget"
              tone="neutral"
              title={t('projects.deployments.deployUnavailableTitle')}
              description={definition
                ? t('projects.deployments.deployNoTarget')
                : t('projects.deployments.platformLink.deployNoPlatform')}
              // The rail's Machine is the controller; deploying needs a runtime link, which the Link a machine sheet makes.
              // A Machine runs a Compose file, so an Environment without one is offered only a platform.
              {...(openLink && definition
                ? { action: { label: t('projects.deployments.linkMachine'), onPress: openLink } }
                : {})}
              {...(openPlatform
                ? definition
                  ? { secondaryAction: { label: t('projects.deployments.platformLink.usePlatform'), onPress: () => openPlatform() } }
                  : { action: { label: t('projects.deployments.platformLink.usePlatform'), onPress: () => openPlatform() } }
                : {})}
            />
          );
        case 'controllerPaused':
          return (
            <AttentionBanner
              testID="project-deployments.environment.attention.controllerPaused"
              tone="neutral"
              title={t('projects.deployments.overviewStatus.controllerPausedTitle')}
              description={t('projects.deployments.overviewStatus.controllerPausedBody', {
                machine: knownMachine(detail.controller?.machineId ?? controllerMachineId) ?? t('projects.deployments.aMachine'),
              })}
            />
          );
        case 'actionRefused':
        case 'approvalWaiting': {
          const fix = outcome?.kind === 'refused' ? buildRecovery(outcome.code, outcome.code, outcome.failure) : null;
          if (fix) return <>
            <AttentionBanner testID="project-deployments.outcome.railpack" tone="warning"
              title={t('projects.deployments.deployFailedTitle')} description={fix.text} action={fix.action ?? undefined} />
            {fix.editor}
          </>;
          return outcome ? (
            <DeployOutcomeBanner controller={banner}
              machine={runtime?.source.kind === 'plugin' ? null : machineLabel}
              machineId={runtime?.source.kind === 'plugin' || machineIds.length !== 1 ? null : machineIds[0]} />
          ) : null;
        }
        case 'latestUnknown': {
          // The rail says "Unconfirmed"; the Overview says the same once, with what to check and the receipt (R18-D2).
          const unknownId = attention.deploymentId;
          return (
            <AttentionBanner
              testID="project-deployments.environment.attention.latestUnknown"
              tone="warning"
              title={latest ? deploymentReceiptTitle(latest, latest.source ? deploymentRevisionLabel(latest.source) : null)
                : deploymentStateLabel('outcome_unknown')}
              description={deploymentStateNotice('outcome_unknown', latest?.failure ?? null)?.text}
              action={{ label: t('projects.deployments.overviewStatus.openReceipt'), onPress: () => props.onOpenReceipt(unknownId) }}
            />
          );
        }
        // The deploy card carries a running or failed latest deploy itself (lab siaR3 Q8): one place, no banner.
        case 'latestFailed':
        case 'deploying':
          return null;
        case 'unhealthy': {
          const { fact: health, cause, causeTitle } = deploymentEnvironmentHealthPresentation(detail);
          const tone = health.tone === 'danger' ? 'danger' : 'warning';
          if (cause?.kind === 'service') return <DeploymentServiceHealthNotice
            testID="project-deployments.environment.attention.unhealthy"
            tone={tone} cause={cause} serverId={props.serverId} />;
          const failingChecks = cause?.kind === 'savedCheck' ? cause.checks : [];
          const onlyCheck = failingChecks.length === 1 ? failingChecks[0]! : null;
          return (
            <AttentionBanner
              testID="project-deployments.environment.attention.unhealthy"
              tone={tone}
              title={causeTitle ?? health.value}
              description={failingChecks.length > 0 ? t('projects.deployments.overviewStatus.savedCheckFailingBody')
                : services.length > 0 ? t('projects.deployments.overviewStatus.unhealthyBody') : undefined}
              {...(failingChecks.length > 0 ? { action: {
                label: t(onlyCheck ? 'projects.deployments.overviewStatus.openCheck' : 'projects.deployments.overviewStatus.openChecks'),
                onPress: onlyCheck
                  ? () => router.push(buildServiceCheckHref(onlyCheck) as never)
                  : () => openTab('settings', 'checks-alerts'),
              } } : {})}
            />
          );
        }
        case 'maintenance':
          return (
            <AttentionBanner
              testID="project-deployments.environment.attention.maintenance"
              tone="warning"
              title={t('projects.deployments.maintenance.onTitle')}
              description={t('projects.deployments.maintenance.onBody', { domains: maintenanceHosts.join(', ') })}
              {...(setMaintenance ? { action: { label: t('projects.deployments.maintenance.turnOff'),
                testID: 'project-deployments.environment.attention.maintenance.turnOff',
                onPress: () => setMaintenance(false) } } : {})}
            />
          );
        case 'catalogUpdate': {
          if (catalogUpdatePending) return (
            <SurfaceStateCard testID="project-deployments.environment.attention.catalogUpdate.loading"
              size="line" kind="loading" title={t('common.loading')} />
          );
          const upstream = catalogUpdate.upstream;
          const updateAvailable = upstream?.state === 'update_available';
          return (
            <AttentionBanner
              testID="project-deployments.environment.attention.catalogUpdate"
              tone="neutral"
              title={t(updateAvailable ? 'projects.deployments.overviewStatus.catalogUpdateTitle'
                : 'projects.deployments.overviewStatus.catalogSourceUnavailableTitle')}
              description={updateAvailable ? t('projects.deployments.overviewStatus.catalogUpdateBody')
                : upstream?.state === 'removed_from_source' ? t('projects.deployments.overviewStatus.catalogSourceRemovedBody')
                  : describeRegistrySourceFailure(upstream?.state === 'unchecked' ? upstream.reason : catalogUpdate.status,
                    catalogUpdate.sourceTitle)}
              {...(updateAvailable ? openTemplateUpdate ? { action: {
                label: t('projects.deployments.overviewStatus.catalogUpdateReview'), onPress: openTemplateUpdate,
              } } : {} : templateRef ? { action: { label: t('capabilities.registries.select.manage'),
                onPress: async () => {
                  const lifetime = props.lifetime;
                  if (!lifetime) return;
                  const { showDeploymentAppSourcesSheet } = await import('./DeploymentDatabasePage');
                  showDeploymentAppSourcesSheet(templateRef.sourceId, lifetime);
                } },
                secondaryAction: { label: t('common.retry'), onPress: () => { void catalogUpdate.refresh(); } } } : {})}
            />
          );
        }
      }
    })();

    const detachReview = props.detachReview;
    return (
      <View style={styles.page}>
        {detachReview && disposition.canDelete
          && disposition.review.retainedTargets.some(link => link.id === detachReview.targetLinkId)
          ? <OpenDetachReview key={detachReview.targetLinkId} open={() => {
              openDisposition(detachReview.targetLinkId, 'detach');
              detachReview.onOpened();
            }} /> : null}
        <ItemList testID="project-deployments.environment">
          {withEnvironmentMenu((menu) => <PageHeader
            testID="project-deployments.environment.header"
            title={environmentContent.name}
            alwaysShowTitle
            leading={<DeploymentEnvironmentCatalogMark size="page"
              catalog={templateRef && props.lifetime ? { pin: templateRef, scope: props.lifetime.scope } : null}
              fallback={platformRef ? <DeploymentEnvironmentMark size="page" platform={{ pluginId: platformRef.pluginId,
                title: platform?.title ?? t('projects.deployments.platformLink.platform') }} />
                : <PageHeaderMarkIcon name={runtime?.source.kind === 'host' || (!runtime && definition) ? 'hard-drives' : 'cloud'} />} />}
            titleAccessory={
              // A Production named "Production" says it once, in its name (PAGE-ACCEPT-176 R11-D9).
              detail.environment.protection === 'production'
                && !isSameDeploymentName(environmentContent.name, t('projects.deployments.production')) ? (
                <StatusPill
                  variant="neutral"
                  hideDot
                  label={t('projects.deployments.production')}
                />
              ) : undefined
            }
            meta={meta}
            {...(detail.environment.capabilities.deploy
              ? {}
              : { description: t('projects.deployments.managersOnly') })}
            actions={props.phone ? undefined : deployButton}
            menu={menu}
            actionsPlacement="page"
            // The mark and the actions hang from the name's line, as on a Machine page, so a long name never
            // pushes the phone's ⋯ onto a row of its own.
            actionsLayout="hang"
          />)}

          <ItemGroup surface="none" header="none">
            <EnvironmentPageNavigation navigation={navigation} phone={props.phone} onSelect={selectPage} />
          </ItemGroup>
          {/* One attention slot under the tabs (R3): only the highest-precedence notice; lower ones stay in their rows. */}
          {attentionNotice}
          {maintenanceChange.outcome ? <DeployOutcomeBanner controller={maintenanceChange.banner} machine={machineLabel} copy="setting" /> : null}
          {props.proposedServiceEdit ? (
            <DeploymentProposedServiceEditReview
              detail={detail}
              proposedEdit={props.proposedServiceEdit}
              updateEnvironment={props.environmentActions?.updateEnvironment ?? null}
              onDeploy={deploy && availability.kind === 'ready' ? () => pressDeploy() : null}
              review={review}
              machine={machineLabel}
              onDismiss={props.onDismissProposedServiceEdit ?? (() => {})}
            />
          ) : null}
          {tab === 'overview' ? (
            <>
              {settingsSection === 'databaseRecovery' && lifetime && previewActions && detail.environment.capabilities.manage ? (
                <ItemGroup testID="project-deployments.environment.databaseRecovery" title={t('projects.deployments.dataTitle')}>
                  {detail.content.template?.data?.map(data => {
                    if (statefulService && data.service !== statefulService) return null;
                    const move = deploymentDatabaseMoveReview({ source: detail, data, actions: previewActions, review, lifetime }, true);
                    return move ? <Item key={data.service}
                      testID={`project-deployments.environment.databaseRecovery.move:${data.service}`}
                      title={t('projects.deployments.databaseMoveTitle')} subtitle={data.service} onPress={move} /> : null;
                  })}
                  <Item testID="project-deployments.environment.databaseRecovery.managed"
                    title={t('projects.deployments.managedData.add')} subtitle={t('projects.deployments.managedData.addDescription')}
                    onPress={async () => {
                      const { showManagedDataSheet } = await import('./DeploymentDatabasePage');
                      showManagedDataSheet({ detail, lifetime, actions: previewActions, onApproval: review.request });
                    }} />
                </ItemGroup>
              ) : null}
              {deploymentAttentionLeaves(attention, 'secretWithdrawn') ? (
                <DeploymentSecretBindingsNotice serverId={props.serverId}
                  secretScope={detail.secretScope} canManageBindings={detail.environment.capabilities.manageBindings}
                  refresh={environment.refresh}
                  controlTarget={{ serverId: props.serverId, environmentId: props.environmentId, machineIds,
                    active: props.demand.mounted && props.demand.visible && props.demand.focused }} />
              ) : null}
              {/* Serving now (lab `envOv` hero, owner 22:35Z): the address, the serving version's labelled cells and the
                  last deploy's steps in one card; then the headline facts; then the Environment's agent actions.
                  While the serving receipt reads, the same card holds its place with its cells pending, and what the
                  Environment read already knows (health, rollout) holds the facts strip's, so nothing is inserted or
                  moves when the receipt answers (PAGE-ACCEPT-176 R12-D3, R18-D7). */}
              {activeReceipt || cardRun || (activeId && active.snapshot.status !== 'unavailable') ? (
                <>
                  {/* The one card on the page that leads (dEnvOv overlay): drawn as a card, so the facts under it read as
                      the page's and never as a second grid of the same weight (UI-FIDELITY-R2 N2). */}
                  <ItemGroup testID="project-deployments.environment.serving" surface="sheet">
                    <DeploymentServingReceipt receipt={activeReceipt ?? null}
                      still={attention?.kind === 'latestFailed'}
                      address={liveUrl ? {
                        text: formatDeploymentLiveAddress(liveUrl),
                        // The Domain's own line, as the Domains tab says it, at the address it is about.
                        attention: liveAddress?.attention ? <DomainStateLine state={liveAddress.attention} route={null} /> : null,
                        actions: liveActions(liveUrl),
                      } : null}
                      // Serving on its Machine with no address: the same line and Add address the deploy result shows.
                      noAddress={!liveUrl && activeReceipt && !platformRef && !cardRun ? {
                        machine: machineLabel,
                        healthy: deploymentEnvironmentHealthKind(detail.healthAggregate) === 'up',
                        ...(manage ? { onAddAddress: () => {
                          openInlineAddDraft(inlineAddDraftKey(props.controller.scope, props.environmentId, 'domains'), true);
                          openTab('domains');
                        } } : {}),
                        testIDPrefix: 'project-deployments.environment.serving',
                      } : null}
                      byYou={activeReceipt ? deploymentActorIsViewer(activeReceipt.facts.actor, props.accountId) : false}
                      phone={props.phone}
                      run={cardRun}
                      platformTitle={platformRef ? platform?.title ?? null : null}
                      serverId={props.serverId}
                      onOpenReceipt={openServingReceipt} />
                  </ItemGroup>
                  {/* The headline facts stay plain cells on the page under the card (dEnvOv KEEP item 3), not a second card.
                      They describe what serves; a failed first deploy keeps them from its own receipt (lab siaR3 q8c), and
                      an Environment with no receipt at all has none: no strip of dashes waiting for one that will not come. */}
                  {activeReceipt || activeId || failedFirstContent ? (
                    <ItemGroup header="none" surface="none" style={styles.factsGroup}>
                      <BareSectionContent><FactStrip
                        testID="project-deployments.environment.facts"
                        layout="columns" narrow={props.phone}
                        facts={activeReceipt || failedFirstContent
                          ? overviewFacts(detail, services.length, activeReceipt ? activeReceipt.facts.retainedPreviousCount ?? null : 0, latest?.state, addCheck)
                          : overviewPendingFacts(detail, latest?.state, addCheck)}
                      /></BareSectionContent>
                    </ItemGroup>
                  ) : null}
                </>
              // Something may be running: the notice above says the first deploy could not be confirmed.
              ) : attention?.kind === 'latestUnknown' && !activeId ? null : (
                <ItemGroupDefaultSurfaceProvider value="flat">
                <ItemGroup testID="project-deployments.environment.serving">
                  {activeId && active.snapshot.status === 'unavailable' ? (
                    <SurfaceStateCard
                      testID="project-deployments.environment.serving.error"
                      size="line"
                      kind="error"
                      title={t('projects.deployments.servingErrorTitle')}
                      diagnosticCode={active.snapshot.failure?.code ?? null}
                      action={{
                        label: t('common.retry'),
                        testID: 'project-deployments.environment.serving.error.retry',
                        onPress: () => active.refresh(),
                      }}
                    />
                  ) : (
                    <Item
                      testID="project-deployments.environment.serving.none"
                      title={t('projects.deployments.nothingDeployedTitle')}
                      // The linked target decides what deploys it; only an unlinked Environment falls back to its definition.
                      subtitle={(runtime ? runtime.source.kind === 'plugin' : !ownServerHosted)
                        ? t('projects.deployments.platformLink.nothingDeployedBody')
                        : railpack ? undefined : knownMachine(machineIds[0])
                          ? t('projects.deployments.nothingDeployedBody', { machine: keepNamesWhole(knownMachine(machineIds[0])!) })
                          : t('projects.deployments.nothingDeployedBodyAny')}
                      mode="info"
                    />
                  )}
                </ItemGroup>
                </ItemGroupDefaultSurfaceProvider>
              )}
              {/* Before anything serves, the Environment's agent actions are the next step under the facts. */}
              {arrival.agentActions === 'primary' ? environmentAgentActions : null}
              {/* How it deploys is rarely changed: it follows what serves (or failed) and the next step, never above them (R10 D10). */}
              {sourceMethod && platform && runtime ? <ItemGroup>
                <DeploymentSourceMethodChoice methods={platform.sourceMethods} value={sourceMethod}
                  testID="project-deployments.environment.sourceMethod"
                  disabled={!ready || deploying || reviewPending || currentMethodCheck?.outcome === null}
                  onChange={(value) => { void chooseSourceMethod(value); }} />
                {currentMethodCheck?.outcome === null ? <SurfaceStateCard size="line" kind="loading"
                  title={t('projects.deployments.platformLink.loading')} /> : currentMethodCheck?.outcome?.kind === 'ready' ? null
                    : <DeploymentPlatformInspectState platform={platform.title} outcome={currentMethodCheck?.outcome ?? null}
                      {...(props.onOpenRecoveryDestination ? { onOpenRecovery: props.onOpenRecoveryDestination } : {})} />}
              </ItemGroup> : null}
              {arrival.body === 'held' ? <PageLoadingRows testID="project-deployments.environment.body.loading" /> : <>
              {/* What runs leads under the facts (PAGE-ACCEPT-176 R13-D4, lab rdEnv-envOv); the one Definition section
                  follows, then Data and Previews; triggers, push setup and CI close the Overview. */}
              {services.length > 0 ? (
                <ItemGroup
                  testID="project-deployments.environment.services"
                  title={t('projects.deployments.overviewStatus.whatRunsTitle')}
                  titleAccessory={<ManagedSectionCount count={services.length} />}
                  // Railpack builds the app from its repository (lab siaR3-q8): there is no Compose file to name.
                  description={knownMachine(machineIds[0])
                    ? t(railpack ? 'projects.deployments.overviewStatus.servicesRunRailpack'
                      : 'projects.deployments.overviewStatus.servicesRun', { machine: keepNamesWhole(knownMachine(machineIds[0])!) })
                    : t(railpack ? 'projects.deployments.overviewStatus.servicesRunRailpackAny'
                      : 'projects.deployments.overviewStatus.servicesRunAny')}
                  surface="none"
                  action={machineIds.length === 1 ? (
                    <SectionActionButton
                      testID="project-deployments.environment.services.open"
                      // The description already names the Machine; the action says where it goes.
                      title={t('projects.deployments.openMachineServices')}
                      destination
                      onPress={() => router.push(machinePageHref({
                        door: 'rail', target: { machineId: machineIds[0]!, serverId: props.serverId }, tab: { id: 'services' },
                      }) as never)}
                    />
                  ) : undefined}
                >
                  <EnvironmentServiceRows
                    services={services}
                    neverStarted={failedFirstContent !== null && neverStarted}
                    stoppedService={failedFirstContent?.failure?.nativeActivation?.service ?? null}
                    serverId={props.serverId}
                    environmentId={props.environmentId}
                    // Row operations act on one Machine's live rows; several servers keep the rows as facts.
                    machineId={singleHostMachineId}
                    machineName={machineLabel}
                    place={props.environmentTitle?.(props.environmentId) ?? detail.content.name}
                    targetLinkId={runtime?.id ?? null}
                    restart={!canDeploy || machineOnline === false ? null : props.restart ?? null}
                    review={review}
                    list={machineServicesList}
                    onOpenLogs={logsOffered ? openLogs : null}
                    connections={connections}
                  />
                </ItemGroup>
              ) : null}
              {/* An app's own sign-in stays under What runs; a database's credentials belong to its Database page. */}
              {services.length > 0 && props.lifetime && !detail.content.template?.data?.length ? (
                  <DeploymentAdminLogin
                    template={detail.content.template ?? null}
                    bindings={detail.content.bindings}
                    scope={props.lifetime.scope}
                    active={props.demand.mounted && props.demand.visible}
                    servingUrl={liveAddress?.domain && !liveAddress.domain.otherService && activeReceipt?.deployment.targetLinkId === detail.environment.runtimeTargetLinkId ? liveUrl : null}
                    onOpenDomains={() => openTab('domains')}
                    onOpenServing={openAdminAddress}
                  />
              ) : null}
              {detail.content.definition.kind === 'stored' ? <StoredDefinitionOverview
                revision={detail.content.definition.contentRevision}
                deployedRevision={active.snapshot.value?.content?.sourceIntent?.kind === 'stored'
                  ? active.snapshot.value.content.sourceIntent.contentRevision : null}
                editable={environmentEditing !== null && detail.environment.capabilities.manage}
                onOpen={() => openTab('settings')}
                onCompare={openServingReceipt}
                onMove={environmentEditing?.actions.moveToRepository && detail.environment.capabilities.manage
                  ? () => openTab('settings') : null} /> : null}
              {/* A repository's deployed commit against its branch stays with its comparison; a stored definition's
                  deployed revision is compared from the Definition section. */}
              {active.snapshot.value?.content?.sourceIntent && active.snapshot.value.content.sourceIntent.kind !== 'stored'
                ? <DeploymentVersionComparison presentation="summary"
                source={active.snapshot.value.content.sourceIntent} revision={liveSource} current={detail.content.definition}
                workspaceRef={props.workspaceRef} serverId={props.serverId} accountId={props.accountId} demand={props.demand} /> : null}
              <DeploymentDataCard scope={navigationScope} detail={detail} controller={props.controller} place={knownMachine(machineIds[0])}
                images={activeReceipt?.content?.images} deployedServices={deployedServices} lifetime={props.lifetime} presented={props.demand.mounted && props.demand.visible && props.demand.focused}
                onOpen={props.onOpenDatabase}
                onBackups={() => openTab('settings', 'backups')}
                onAdd={openAddDatabase ?? undefined} />
              {canPresentPluginPage && props.lifetime && pluginTarget ? (
                <DeploymentEnvironmentPluginPages lifetime={props.lifetime} target={pluginTarget} catalog={pluginPageCatalog} />
              ) : null}
              {/* A stored definition's own section already says previews follow a repository: one cause, said once
                  (PAGE-ACCEPT-176 R10-D9). */}
              {previewAvailability !== 'preview'
                && !(previewAvailability === 'needsRepository' && detail.content.definition.kind === 'stored') ? (
                // Previews are a section of their own (title, purpose, current state), never a lone card under Triggers.
                <ItemGroup testID="project-deployments.environment.overview.previewsSection"
                  title={t('projects.deployments.sectionPreviews')}
                  description={t('projects.deployments.sectionPreviewsDescription')}>
                  <Item testID="project-deployments.environment.overview.previews"
                    icon={<Icon name="git-pull-request" size={ICON_SIZE.md} color={theme.colors.text.secondary} />}
                    title={previewAvailability === 'needsRepository'
                      ? t('projects.deployments.settingsSections.previewsNeedRepository')
                      : configurePreviews ? t('projects.deployments.settingsSections.previewEditor.configure') : previewStateTitle}
                    subtitle={configurePreviews ? previewStateTitle : undefined}
                    onPress={configurePreviews ? () => openTab('settings', 'previews') : undefined} />
                </ItemGroup>
              ) : null}
              <DeploymentPendingRequest pending={detail.pendingDeployment} serverId={props.serverId} />
              {detail.content.definition.kind === 'repository' ? <DeploymentPullRequestDeploy
                key={`${props.serverId}:${props.accountId}:${environmentId}:${detail.environment.projectSourceId}:${projectSource.source?.source.revision ?? props.workspaceRef?.source?.revision}:${props.workspaceRef?.id}`}
                workspaceRef={props.workspaceRef} projectSourceId={detail.environment.projectSourceId}
                hostedPreview={platform?.findPreview && runtime && previewRepository && detail.environment.purpose === 'standard'
                  ? { environmentId, targetLinkId: runtime.id, platformName: platform.title,
                    repository: previewRepository, controller: props.controller, demand: props.demand,
                    ...(openPlatform ? { onCheckGitAccess: () => openPlatform(platform.key) } : {}) } : undefined}
                checkoutLedByVersion={active.snapshot.value?.content?.sourceIntent?.kind === 'repository'}
                sourceRevision={projectSource.source?.source.revision ?? props.workspaceRef?.source?.revision ?? null}
                compose={detail.content.definition.compose} serverId={props.serverId} accountId={props.accountId}
                disabled={!ready || deployBlocked} onDeploy={canDeploy ? async sourceIntent => {
                  if (!deploy || availability.kind !== 'ready') return;
                  // This press asked for an exact pull-request head; its refusal's remedy speaks to that head.
                  await press(() => deploy({ environmentId, targetLinkId: availability.targetLinkId, ...(onFailure ? { onFailure } : {}), sourceIntent, requestKey: randomUUID() }),
                    sourceIntent.pullRequestHead ? { request: { pullRequestHead: true } } : undefined);
                } : null} /> : null}
              {runtime && runtime.members.length > 1 ? (
                <EnvironmentServersSection
                  members={runtime.members}
                  memberVersions={detail.memberVersions}
                  failurePolicy={canDeploy && onFailure ? {
                    value: onFailure,
                    disabled: !ready || deploying || reviewPending,
                    onChange: value => setFailurePolicyDraft({ serverId: props.serverId, accountId: props.accountId,
                      environmentId: props.environmentId, value }),
                  } : null}
                  health={detail.healthAggregate ?? null}
                  machineName={machineName}
                  onManage={manageTargets ? openFleet ?? (() => openTab('settings', 'servers-build')) : null}
                />
              ) : null}
              {arrival.tail === 'held' ? null : <>
              {/* Recent activity uses the same newest-first history page as the History tab. */}
              {recentReceipts.length > 0 ? (
                <ItemGroup
                  testID="project-deployments.environment.recent"
                  title={t('projects.deployments.overviewStatus.activityTitle')}
                  description={t('projects.deployments.overviewStatus.activityDescription')}
                  action={
                    <SectionActionButton
                      testID="project-deployments.environment.recent.history"
                      title={t('projects.deployments.history')}
                      destination
                      onPress={() => openTab('history')}
                    />
                  }
                >
                  <SectionContentRow>
                    <DeploymentActivityTimeline receipts={recentReceipts} accountId={props.accountId}
                      lifetime={props.lifetime ?? null} onOpen={openReceipt} />
                  </SectionContentRow>
                </ItemGroup>
              ) : null}
              {/* Once something serves, they are a titled section of their own beside the Environment's other agent work. */}
              {arrival.agentActions === 'secondary' ? environmentAgentActions : null}
              {/* Triggers (with push setup) and Deploy from CI close the Overview (dEnvOv KEEP lede). */}
              {triggerSubject ? (
                <View ref={automationsReveal.hostRef} collapsable={false}>
                <SubjectTriggersSection subject={triggerSubject} contextSubjects={backupContext}
                  automations={triggerAutomations}
                  subjectName={props.environmentTitle?.(props.environmentId) ?? detail.content.name}
                  deploymentEnvironment={triggerDeploymentEnvironment}
                  canManageEnvironment={detail.environment.capabilities.manage}
                  deploymentSourceName={projectSource.source?.source.name}
                  sourceAudience={projectSource.audience}
                  controllerMachineId={controllerMachineId ?? undefined}
                  offlineStatedAbove={attention?.kind === 'machineOffline'
                    || (attention?.kind === 'controllerPaused' && triggerMachineId === detail.controller?.machineId)}
                  pushSetup={controllerMachineId !== null && detail.environment.capabilities.manage && detail.content.definition.kind === 'repository'
                    && detail.environment.runtimeTargetLinkId ? {
                    environment: { serverId: detail.environment.serverId, projectSourceId: detail.environment.projectSourceId,
                      environmentId: detail.environment.id },
                    targetLinkId: detail.environment.runtimeTargetLinkId,
                    project: { machineId: controllerMachineId, directory: '~' },
                    ...(sourceRepository?.provider.kind === 'github' || sourceRepository?.provider.kind === 'gitlab'
                      ? { repository: sourceRepository.repository.nameWithOwner } : {}),
                    ...(sourceRepository?.provider.kind === 'gitlab'
                      ? { provider: { kind: 'gitlab', baseUrl: sourceRepository.provider.baseUrl } } : {}),
                  } : undefined} />
                </View>
              ) : null}
              {/* Deploy from CI is a section of its own (lab ci/box): what it lets CI do, then the one token row. */}
              {ciInput ? (
                <ItemGroup testID="project-deployments.environment.ci.section"
                  title={t('projects.deployments.overviewStatus.ciTitle')}
                  description={t('projects.deployments.overviewStatus.ciDescription', { name: detail.content.name })}>
                  <Item title={t('projects.deployments.overviewStatus.ciTokensTitle')}
                    subtitle={t('projects.deployments.overviewStatus.ciTokensBody')}
                    showChevron={false} accessoryLayout="adaptive"
                    rightElement={<RoundButton size="small" display="secondary" testID="project-deployments.environment.ci"
                      title={t('projects.deployments.overviewStatus.manage')}
                      onPress={async () => {
                        const { showDeploymentCiTokenSheet } = await import('./DeploymentCiToken');
                        showDeploymentCiTokenSheet(ciInput);
                      }} />} />
                </ItemGroup>
              ) : null}
              </>}
              </>}
            </>
          ) : tab === 'history' ? (
            <DeploymentHistoryPage
              controller={props.controller}
              environmentId={props.environmentId}
              demand={props.demand}
              accountId={props.accountId}
              lifetime={props.lifetime ?? null}
              activeId={activeId}
              removalSubject={deploymentEnvironmentSubject(props.project?.name, detail.content.name)}
              phone={props.phone}
              onOpen={openReceipt}
            />
          ) : tab === 'variables' ? (
            <React.Suspense fallback={<PageLoadingRows testID="project-deployments.environment.variables.loading" />}>
            <DeploymentSecretRequests environmentId={props.environmentId} scope={props.lifetime?.scope ?? null}
              active={props.demand.mounted && props.demand.visible && props.demand.focused} />
            <DeploymentVariablesPanel
              controlTarget={{ serverId: props.serverId, environmentId: props.environmentId, machineIds,
                active: props.demand.mounted && props.demand.visible && props.demand.focused }}
              draft={bindings}
              phone={props.phone}
              environmentName={props.environmentTitle ?? noEnvironmentName}
              sealedOn={
                machineIds.length > 0 ? machineName(machineIds[0]!) : null
              }
              review={review}
              scope={props.lifetime?.scope ?? null}
              lifetime={props.lifetime ?? null}
              environmentId={props.environmentId}
              projectSourceId={detail.environment.projectSourceId}
              composeDocument={!platformRef && detail.content.definition.kind === 'stored' ? detail.content.definition.document : null}
              providerTargetLinkId={runtime?.source.kind === 'plugin' ? runtime.id : null}
              providerVariablesActive={props.demand.mounted && props.demand.visible && props.demand.focused}
              providerDatabase={props.platformLink && platforms.state.status === 'ready'
                ? { detail, declarations: platforms.state.declarations, inspect: props.platformLink.inspectPlatformTarget } : undefined}
              secretScope={detail.secretScope}
              refreshSecretScope={environment.refresh}
              secretRevisions={detail.secretRevisions}
              onDeploy={deployBlocked || !ready ? null : () => { void pressDeploy(); }}
              referenceTargets={referenceTargets}
              referenceEnvironments={props.referenceEnvironments}
              referenceFacts={referenceFacts}
              domainRead={{ controller: props.controller, demand: props.demand }}
            />
            </React.Suspense>
          ) : tab === 'domains' ? (
            <React.Suspense fallback={<PageLoadingRows testID="project-deployments.environment.domains.loading" />}>
            <DeploymentDomainsPanel
              environment={detail.environment}
              onChooseController={detail.environment.capabilities.manage ? () => openTab('settings', 'controller') : undefined}
              builtInUrls={detail.builtInUrls ?? undefined}
              runtimeProjections={active.snapshot.value?.content?.ownServer?.approvedInputBasis.runtimeProjections}
              controller={props.controller}
              environmentId={props.environmentId}
              healthSetup={props.lifetime && controllerMachineId
                ? { lifetime: props.lifetime, controllerMachineId, deploymentEnvironment: {
                    serverId: detail.environment.serverId, projectSourceId: detail.environment.projectSourceId,
                    environmentId: detail.environment.id,
                  } } : null}
              demand={props.demand}
              phone={props.phone}
              ownMachineId={machineIds[0] ?? null}
              editing={props.domainActions ? {
                actions: props.domainActions,
                environmentRevision: detail.environment.revision,
                generatedDomains: platform?.generatedDomains === true,
                deployedServices: services.map((service) => service.name),
                observedServices: machineServicesList.rows,
                temporaryWorkloads: runtime?.source.kind === 'host' && activeId
                  ? runtime.members.filter(member => member.state === 'active')
                    .map(({ machineId: id }) => ({ id, title: machineName(id) })) : undefined,
                content: detail.content,
                targetLink: runtime ? { id: runtime.id, revision: runtime.revision,
                  ...(runtime.source.kind === 'plugin' ? { provider: detail.targetLinks.find(row => row.targetLink.id === runtime.id)?.content ?? null } : {}) } : null,
                review,
                machine: knownMachine(controllerMachineId) ?? t('projects.deployments.aMachine'),
                onChanged: () => { void environment.refresh(); },
              } : null}
            />
            </React.Suspense>
          ) : tab === 'telemetry' ? (
            <React.Suspense fallback={<PageLoadingRows testID="project-deployments.environment.telemetry.loading" />}>
            <DeploymentEnvironmentTelemetry detail={detail} lifetime={props.lifetime ?? null} servingReceipt={activeReceipt}
              announcedOfflineMachineId={attention?.kind === 'machineOffline' ? machineIds[0] : undefined}
              controller={props.controller} demand={props.demand}
              active={props.demand.mounted && props.demand.visible && props.demand.focused}
              environmentName={detail.content.name} onApproval={review.request} onChanged={onEnvironmentChanged} />
            </React.Suspense>
          ) : tab === 'permissions' ? (
            <React.Suspense fallback={<PageLoadingRows testID="project-deployments.environment.permissions.loading" />}>
            <DeploymentPermissionsPanel
              detail={detail}
              lifetime={props.lifetime ?? null}
              machineName={machineName}
              editing={environmentEditing}
            />
            </React.Suspense>
          ) : (
            <React.Suspense fallback={<PageLoadingRows testID="project-deployments.environment.settings.loading" />}>
            <DeploymentEnvironmentSettingsPanel
              detail={detail}
              databaseWorkbenchAvailable={pluginPageCatalog.hasWorkbenchPage}
              domains={fleetDomains}
              previewAvailability={previewAvailability}
              previewBindings={previewBindings}
              definitionDocument={definitionDocument}
              phone={props.phone}
              controller={props.controller}
              demand={props.demand}
              machineName={machineName}
              environmentTitle={props.environmentTitle ?? noEnvironmentName}
              focusSection={isDeploymentEnvironmentSettingsSectionV1(settingsSection) ? settingsSection : null}
              onUnlink={disposition.canDelete ? openDisposition : null}
              onLink={openLink}
              onManageServers={openFleet}
              onChangeMachine={runtime?.source.kind === 'host' && runtime.state === 'configured'
                && !activeId && hasNoDeploymentHistory(runtime.id) ? openLink : null}
              onAddPlatform={openPlatform}
              onCheckPreviewRepositoryAccess={checkPreviewRepositoryAccess}
              retainedBackup={openRestore ? retainedBackup : null}
              onRestore={openRestore}
              review={review}
              lifetime={props.lifetime ?? null}
              editing={environmentEditing}
              onAddDatabase={openAddDatabase}
              onOpenDatabase={props.onOpenDatabase ?? null}
              onCopyLatestBackup={manage && props.onCopyLatestBackup ? () => props.onCopyLatestBackup?.(detail) : null}
              deployedServices={deployedServices}
              referenceEnvironments={props.referenceEnvironments}
              onOpenMachineServices={(machineId) => router.push(machinePageHref({
                door: 'rail', target: { machineId, serverId: props.serverId }, tab: { id: 'services' },
              }) as never)}
            />
            </React.Suspense>
          )}
        </ItemList>
        {navigation.companion.activeId === 'logs' ? (
          <React.Suspense fallback={null}>
            <EnvironmentLogsCompanion
              open
              onClose={navigation.companion.close}
              services={services}
              service={logsService}
              serverId={props.serverId}
              environmentId={props.environmentId}
              machineId={machineIds.length === 1 && runtime?.source.kind === 'host' ? machineIds[0]! : null}
              machineName={machineLabel}
              machineNames={machineNames}
              controller={props.controller}
              deploymentId={buildDeploymentId}
              demand={props.demand}
              readLogs={props.readLogs ?? null}
              controllerMachineId={controllerMachineId ?? undefined}
              platformRuntime={platformRuntime}
              platformLogFollow={platform?.logFollow}
              platformTitle={platform?.title ?? null}
            />
          </React.Suspense>
        ) : null}
        {props.phone && deployButton ? (
          <KeyboardStickyFooter>
            <PagePinnedBar>{deployButton}</PagePinnedBar>
          </KeyboardStickyFooter>
        ) : null}
      </View>
    );
  },
);

function OpenDetachReview({ open }: Readonly<{ open: () => void }>) {
  const opened = React.useRef(false);
  React.useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    open();
  }, [open]);
  return null;
}

/** The page's approval continuation, as the Environment and receipt pages use it. */
export type DeploymentReviewHandle = Readonly<{
  /** The approval still waiting on a decision, if any. */
  pendingId: string | null;
  request: (artifactId: string) => void;
  open: () => void;
  /** Shared with every press and modal sheet; the page owns destination navigation. */
  openRecovery?: (destination: DeploymentFailureRecoveryDestinationV1, at?: DeploymentRecoveryTarget) => void;
}>;

function RailpackOverrideRecovery(props: Readonly<{
  field: 'start';
  saved: DeploymentRailpackOverridesV1;
  machine: string | null;
  review: DeploymentReviewHandle;
  onChanged: () => void;
  onSave: (overrides: DeploymentRailpackOverridesV1) => ReturnType<ReturnType<typeof createDeploymentActions>['updateEnvironment']>;
  onDeploy: () => Promise<void>;
}>) {
  const [draft, setDraft] = React.useState(() => ({ root: props.saved.root ?? '', framework: props.saved.framework ?? '',
    start: props.saved.start ?? '', port: String(props.saved.port ?? '') }));
  const change = useDeploymentChangePress(props.review, props.onChanged);
  const { overrides, invalidField } = readDeploymentRailpackDraft(draft);
  const testID = 'project-deployments.environment.run.railpack';
  const onPress = async () => {
    if (!overrides || overrides[props.field] === undefined) return;
    if (await change.press(() => props.onSave(overrides))) await props.onDeploy();
  };
  return <>
    <DeploymentRailpackFields testID={testID} value={draft} onChange={setDraft} focus={props.field}
      invalidField={invalidField} disabled={change.running} />
    <Item title={t('projects.deployments.deployAgain')} testID={`${testID}.redeploy`} onPress={onPress}
      disabled={change.running || overrides?.[props.field] === undefined} />
    {change.outcome ? <DeployOutcomeBanner controller={change.banner} machine={props.machine} copy="setting" placement="inline" /> : null}
  </>;
}

const NO_SECRET_RECIPIENTS: readonly DeploymentSecretRecipientV1[] = Object.freeze([]);

/**
 * What the last Deploy, Roll back or Cancel press led to, in one banner: a review still open, accepted work, or a
 * refusal. `placement="inline"` draws it inside the pinned bar a phone pressed from.
 */
export function DeployOutcomeBanner(
  props: Readonly<{
    controller: DeploymentOutcomeController;
    /** Null for a platform target: no Machine to name, so the refusal's own code says why. */
    machine: string | null;
    /** The Machine a Machine-scoped remedy opens (its Setup), when the refusal concerns one runtime Machine. */
    machineId?: string | null;
    copy?: DeploymentPressCopy;
    placement?: 'inline';
    onRebindManagedDatabase?: () => void;
  }>,
) {
  const { placement, controller } = props;
  const { outcome } = controller;
  const recipients = outcome?.kind === 'saved' ? outcome.secretRecipients : NO_SECRET_RECIPIENTS;
  const recipientNames = useMachineDisplayNamesById(recipients.map(recipient => recipient.machineId));
  const secretsSent = describeSecretsSent(recipients, recipientNames);
  if (secretsSent) return <SurfaceStateCard testID="project-deployments.outcome.secrets-sent" size="line" kind="empty" iconName="lock" title={secretsSent} />;
  if (!outcome || !hasDeploymentPressAttention(controller, props.copy)) return null;
  const rollback = props.copy === 'rollback';
  const cancel = props.copy === 'cancel';
  const backup = props.copy === 'backupRun' ? 'databaseHistoryBackup' as const : props.copy === 'backupVerify' ? 'databaseHistoryVerify' as const
    : props.copy === 'backupPrune' ? 'databaseHistoryPrune' as const : null;
  const domain = props.copy === 'domain' || props.copy === 'domainAdd' || props.copy === 'domainDns' || props.copy === 'setting' || backup !== null;
  const setting = props.copy === 'setting';
  if (outcome.kind === 'approval') {
    return (
      <AttentionBanner
        testID="project-deployments.outcome.approval"
        placement={placement}
        tone="neutral"
        title={t('projects.deployments.reviewWaitingTitle')}
        description={
          rollback
            ? t('projects.deployments.rollbackApprovalBody')
            : cancel
              ? t('projects.deployments.cancelApprovalBody')
              : domain
                ? t('projects.deployments.domainApprovalBody')
                : props.machine
                  ? t('projects.deployments.reviewWaitingBody', { machine: props.machine })
                  // A platform target has no Machine to name.
                  : t('projects.deployments.domainApprovalBody')
        }
        action={controller.openReview ? {
          label: t('projects.deployments.openReview'),
          onPress: controller.openReview,
        } : undefined}
      />
    );
  }
  if (outcome.kind === 'started') {
    return (
      <AttentionBanner
        testID="project-deployments.outcome.started"
        tone="neutral"
        title={t('projects.deployments.deployStartedTitle')}
        description={t('projects.deployments.deployStartedBody')}
      />
    );
  }
  if (outcome.kind !== 'refused') return null;
  const rebind = props.onRebindManagedDatabase
    ? readManagedDatabaseBackupRebind(outcome.code, outcome.failure?.failureCause) : null;
  // Only Deploy has an image-build unsupported state; rollback, promote, cancel, settings and domain keep their own copy.
  const unsupported = outcome.reason === 'unsupported' && (props.copy ?? 'deploy') === 'deploy';
  const failure = outcome.failure ? presentActionFailureOutcome(outcome.failure, 'deployment') : null;
  // The recovery owner's remedy and route for this refusal (E4): a stored generic remedy never hides a typed cause.
  const recoveryContext = { failureCause: outcome.failure?.failureCause, machine: props.machine };
  const typedRecovery = readDeploymentRefusalRecovery(outcome.code, outcome.failure?.details, outcome.request, undefined, recoveryContext);
  // The press's own request (an exact pull-request head) chose a more specific remedy than the refusal's stored one.
  const requestSpecific = outcome.request !== undefined
    && typedRecovery?.remedy !== readDeploymentRefusalRecovery(outcome.code, outcome.failure?.details, undefined, undefined, recoveryContext)?.remedy;
  // Action settlement carries the same log fact that the exact Receipt reads. Older responses may only carry its ID.
  const failedReceipt = DeploymentExecutionFailureDetailsV1Schema.safeParse(outcome.failure?.details).data;
  const failedDeploymentId = failedReceipt?.deploymentId;
  const leadsNowhere = typedRecovery?.nextAction.destination === 'logs'
    && (!failedReceipt || failedReceipt.logsAvailable === false);
  // The cure is this Environment's own Deploy, already on the page: the sentence names it, no second button.
  const ownDeploy = typedRecovery?.nextAction.destination === 'deploy';
  const unconfirmedSetting = setting && (isActionOutcomeUnknownErrorCodeV1(outcome.code)
    || typedRecovery?.nextAction.destination === 'history' && outcome.code === 'database_transaction_conflict_exhausted');
  // Added records live at the DNS provider: deployment history can't say whether they arrived.
  const unconfirmedDns = props.copy === 'domainDns' && isActionOutcomeUnknownErrorCodeV1(outcome.code);
  const recovery = leadsNowhere || ownDeploy || unconfirmedSetting || unconfirmedDns ? null : typedRecovery;
  const recoveryMachineId = recovery?.nextAction.machineId
    ?? (recovery?.nextAction.destination === 'machines' ? props.machineId : undefined);
  const storedRemedy = failure?.technicalDetails.find(line => line.key === 'failure-remedy')?.value;
  const rollbackResponseUnavailable = rollback && outcome.code === ROLLBACK_RESPONSE_UNAVAILABLE;
  const canonicalReason = typedRecovery?.nextAction.destination === 'registryCredentials' ? typedRecovery.remedy : failure && failure.reason !== storedRemedy && !requestSpecific && !ownDeploy && !leadsNowhere
    ? failure.reason : null;
  const { openRecovery } = controller;
  // A refusal whose way forward is a review needs the person, not a retry of a failure: amber, paired with that review.
  const needsReview = recovery?.nextAction.destination === 'review';
  return (
    <AttentionBanner
      testID={props.copy === 'promote' ? 'project-deployments.promote.refused' : `project-deployments.outcome.refused.${outcome.reason}`}
      placement={placement}
      tone={
        needsReview
          ? 'warning'
          : unsupported || outcome.reason === 'machine'
          ? 'neutral'
          : 'danger'
      }
      title={
        rebind ? rebind.title : rollbackResponseUnavailable
          ? t('projects.deployments.receipt.rollbackResponseUnavailable')
          : needsReview
          ? t('projects.deployments.reviewWaitingTitle')
          : unsupported
          ? t('projects.deployments.deployUnavailableTitle')
          : rollback
            ? t('projects.deployments.rollbackFailedTitle')
            : props.copy === 'promote'
              ? t('projects.deployments.promotion.refused')
            : cancel
              ? t('projects.deployments.cancelFailedTitle')
              : backup
                ? t('projects.deployments.databaseHistoryFailed', { action: t(`projects.deployments.${backup}`) })
              : setting
                ? t('projects.deployments.settingChangeFailedTitle')
                : props.copy === 'domainAdd'
                  ? t('projects.deployments.editors.domainAddFailedTitle')
                : domain
                  ? t('projects.deployments.domainChangeFailedTitle')
                : t('projects.deployments.deployFailedTitle')
      }
      description={
        rebind ? rebind.remedy : rollbackResponseUnavailable ? t('projects.deployments.receipt.rollbackResponseUnavailableBody')
          : unconfirmedSetting ? t('projects.deployments.settingChangeUnconfirmed')
          : unconfirmedDns ? t('projects.deployments.editors.domainDnsUnconfirmed')
          : canonicalReason ?? (ownDeploy ? typedRecovery?.remedy : recovery?.remedy) ?? (outcome.reason === 'permission'
          ? t('projects.deployments.managersOnly')
          : outcome.reason === 'machine' && props.machine !== null
            ? t('projects.deployments.machineOffline', {
                machine: props.machine,
              })
            : unsupported && props.machine !== null
              ? t('projects.deployments.deployNeedsBuild', {
                  machine: props.machine,
                })
              : leadsNowhere ? (failedReceipt ? undefined : t('projects.deployments.refusedBeforeLogs'))
              : failure?.reason ?? refusalConsequence(outcome.code))
      }
      {...(rebind && props.onRebindManagedDatabase
        ? { action: { label: rebind.label, onPress: props.onRebindManagedDatabase } }
        : rollbackResponseUnavailable ? { action: { label: t('common.retry'), onPress: controller.retry } }
        : recovery?.nextAction.destination === 'review'
        ? { action: { label: recovery.nextAction.label, onPress: controller.retry } }
        : recovery && openRecovery ? { action: { label: recovery.nextAction.label,
          onPress: () => openRecovery(recovery.nextAction.destination,
            recovery.nextAction.statefulService ? { statefulService: recovery.nextAction.statefulService }
              : failedDeploymentId ? { deploymentId: failedDeploymentId }
                : recoveryMachineId ? { machineId: recoveryMachineId } : undefined) } } : {})}
      // The typed code is for support; the sentence says what it left. When the typed remedy is the sentence, the
      // stored recovery line would only repeat or contradict it.
      details={failure ? failure.technicalDetails.filter(line => !(line.key === 'failure-remedy'
        && (rebind || unconfirmedSetting || unconfirmedDns || leadsNowhere || ((recovery || ownDeploy) && !canonicalReason))))
        .map(line => `${line.label}: ${line.value}`) : unconfirmedSetting ? undefined : [outcome.code]}
    />
  );
}

/**
 * What a refused press left, by its typed code. A press whose receipt settled failed or uncertain did change
 * something, so it never reads "Nothing changed": an uncertain one says so, a failed one lets the title speak.
 */
function refusalConsequence(code: string): string | undefined {
  if (code === 'outcome_unknown') return t('projects.deployments.unknownBody');
  if (code === 'deployment_failed' || code === 'cancelled') return undefined;
  return t('projects.deployments.nothingChanged');
}

const styles = StyleSheet.create((theme) => ({
  page: { flex: 1, minHeight: 0 },
  phoneDeploy: { flexGrow: 1 },
  phoneSplit: { flexGrow: 1, alignSelf: 'stretch' },
  split: { flexDirection: 'row', alignItems: 'center', gap: 1 },
  historyFilters: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.space.s8,
    paddingBottom: theme.space.s8,
  },
  historyTokens: { flex: 1, minWidth: 0, alignItems: 'flex-start' },
  historyTokenRow: { paddingBottom: theme.space.s8 },
  paging: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: theme.space.s8,
    paddingVertical: theme.space.s8,
  },
  // The row already insets its bottom content; the strip only keeps its distance from the commit line.
  factsLine: { color: theme.colors.text.secondary },
  mono: Typography.mono(),
  // The facts are their own card a grid gap under the receipt (lab `envOv`), not a second half of it.
  // The facts strip stands a section apart from the deploy card, on the page's one rhythm (DR4 D7).
  factsGroup: { marginTop: PAGE_LIST_METRICS.sectionGapPx },
  // Plain words on the page stand with its titles, a step in from the sheets.
  cellQuiet: { color: theme.colors.text.secondary, fontVariant: ['tabular-nums'] },
  cellDanger: { color: theme.colors.state.danger.textForeground },
  serviceByline: { minWidth: 0, maxWidth: '100%', alignSelf: 'stretch' },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: theme.space.s16 },
  rowMetaText: { color: theme.colors.text.secondary, fontVariant: ['tabular-nums'] },
  // The age column keeps one width so every row's duration lines up beside it.
  rowAge: { minWidth: theme.space.s48 + theme.space.s16, textAlign: 'right' },
}));

type DeploymentService = Readonly<{ name: string; reference: string | null }>;
const NO_SERVICES: readonly DeploymentService[] = [];
const NO_STARTED_SERVICES: readonly string[] = [];
const LOGS_COMPANION: readonly EnvironmentCompanionId[] = Object.freeze(['logs']);
const NO_COMPANION: readonly EnvironmentCompanionId[] = Object.freeze([]);

/**
 * What the receipt runs: its Compose services in order. A pulled image keeps its name and tag (the digest
 * stays on the receipt); an image this deploy built has no reference, so its row says where it was built.
 */
function deploymentServices(content: DeploymentContentV1): readonly DeploymentService[] {
  const names = content.ownServer?.approvedInputBasis.services
    ?? [...new Set(content.images.map((image) => image.service))];
  return names.map((name) => {
    const reference = content.images.find((candidate) => candidate.service === name)?.registryReference;
    return { name, reference: reference ? reference.split('@')[0]!.split('/').pop()! : null };
  });
}

/**
 * The same strip while the serving receipt reads: what the Environment read knows, and a quiet "—" in the cells the
 * receipt fills (its services, what is kept), so a phone's two-per-row strip keeps its rows when the receipt answers.
 */
function overviewPendingFacts(detail: DeploymentEnvironmentDetailV1, latestState: DeploymentReceiptHeaderV1['state'] | undefined,
  onAddCheck: (() => void) | null): FactStripFact[] {
  const facts = overviewFacts(detail, 0, null, latestState, onAddCheck);
  const pending = (key: string, label: string): FactStripFact => ({ key, label, value: '—' });
  return [facts[0]!, pending('services', t('projects.deployments.servicesTitle')), ...facts.slice(1),
    ...((detail.content?.retainPreviousDeployments ?? 0) > 0 ? [pending('kept', t('projects.deployments.keptForRollback'))] : [])];
}

/** The four headline facts under the serving version (lab `fc-facts`): health, services, rollout, rollback. */
function overviewFacts(detail: DeploymentEnvironmentDetailV1, serviceCount: number, kept: number | null,
  latestState: DeploymentReceiptHeaderV1['state'] | undefined,
  onAddCheck: (() => void) | null): FactStripFact[] {
  const health = detail.healthAggregate;
  // The one Health owner says it, never an empty value: where nothing watches it, the strip offers the check
  // (monitoring-1115 a2: "Not checked · Add a check").
  const { offerCheck, ...healthFact } = deploymentHealthFact(health, latestState);
  const facts: FactStripFact[] = [{
    key: 'health',
    testID: 'project-deployments.environment.facts.health',
    label: t('projects.deployments.healthTitle'),
    ...healthFact,
    ...(offerCheck && onAddCheck ? { detail: <TextLinkButton testID="project-deployments.environment.facts.addCheck"
        tone="quiet" size="meta" label={t('projects.deployments.monitoring.addACheck')} onPress={onAddCheck} /> } : {}),
  }];
  if (serviceCount > 0) {
    facts.push({ key: 'services', label: t('projects.deployments.servicesTitle'),
      value: String(serviceCount) });
  }
  if (detail.content?.ownServer) {
    facts.push({ key: 'rollout', label: t('projects.deployments.sectionRollout'),
      value: detail.content.ownServer.rollout === 'startFirst'
        ? t('projects.deployments.rolloutFactStartFirst')
        : t('projects.deployments.rolloutFactRecreate') });
  }
  if (kept !== null && detail.content) facts.push({ key: 'kept', label: t('projects.deployments.keptForRollback'),
    value: keptForRollbackValue(kept, detail.content.retainPreviousDeployments) });
  return facts;
}

/** One quiet facts line: an optional state word in its tone, the short commit in mono, then the rest. */
function ReceiptFactsLine(props: Readonly<{
  sha: string | null;
  facts: readonly string[];
  lead?: Readonly<{ tone: 'danger' | 'warning' | null; text: string }> | null;
  /** A phone's line also holds how long and when: a failure's reason must not push them off the row. */
  lines: 1 | 2;
}>) {
  const parts: React.ReactNode[] = [];
  const push = (node: React.ReactNode) => {
    if (parts.length > 0) parts.push(' · ');
    parts.push(node);
  };
  if (props.lead) {
    // The shared status word owns the tone's ink (FIDELITY G10); an untoned lead stays plain text.
    push(props.lead.tone ? <StatusWord key="lead" variant={props.lead.tone === 'danger' ? 'danger' : 'attention'} label={props.lead.text} />
      : <Text key="lead">{props.lead.text}</Text>);
  }
  if (props.sha) push(<Text key="sha" style={styles.mono}>{props.sha}</Text>);
  for (const fact of props.facts) push(fact);
  return <Text variant="body" style={styles.factsLine} numberOfLines={props.lines}>{parts}</Text>;
}

/** "by you · 2 hours ago · took 49 s": who (the caller's actor label, or nothing when unknown), when, how long. */
export function describeReceipt(
  receipt: DeploymentReceiptHeaderV1,
  who: string | null,
  /** How long ago, from the caller's clock (`useRelativeTime`), so an open page never keeps saying "just now". */
  age: string,
): string {
  const parts: string[] = [];
  if (who) parts.push(who);
  parts.push(age);
  const duration = deploymentDurationMs(receipt);
  if (duration !== null)
    parts.push(
      t('projects.deployments.took', {
        duration: formatElapsedDuration(duration),
      }),
    );
  return parts.join(' · ');
}

const DeploymentReceiptRow = React.memo(function DeploymentReceiptRow(
  props: Readonly<{
    receipt: DeploymentReceiptHeaderV1 & Readonly<{ title?: string; failure?: DeploymentReceiptFailureV1 | null;
      source?: DeploymentReviewRevisionV1 | null; steps?: readonly DeploymentStepV1[] }>;
    live: boolean;
    /** What a settled removal removed ("Team Wiki Production"): its row reads "… removed", never "Removed <sha>". */
    removalSubject?: string | null;
    /** Who acted, first on the facts line (dHist KEEP "by"): "by you", a name, an agent or a workflow; never guessed. */
    actor: string | null;
    phone: boolean;
    /** How long ago, as History's clock says it for the row's day group; without one, as of this render. */
    age?: string;
    /** Stable from the producer; the row binds its own id. */
    onOpen: (deploymentId: string) => void;
  }>,
) {
  const { receipt } = props;
  const duration = deploymentDurationMs(receipt);
  const age = props.age ?? formatRelativeTime(deploymentReceiptAtMs(receipt));
  // A settled success says nothing; trouble and work in progress lead the facts line in their tone.
  const headerOnly = receipt.contentArtifactId === null;
  const lead = receipt.title ? deploymentHistoryLead(receipt, receipt.failure) : null;
  const actor = headerOnly && receipt.requestedByAccountId === null ? t('projects.deployments.receipt.removedPerson') : props.actor;
  const facts = actor ? [actor] : [];
  if (headerOnly) facts.unshift(deploymentStateLabel(deploymentSettledReceiptState(receipt.state)));
  // A phone keeps the title's width: duration and age join the facts line instead of a right column.
  if (props.phone) facts.push(...(duration !== null ? [formatElapsedDuration(duration)] : []), age);
  // A failed or running deploy shows where it is or stopped (dHist): the compact strip with its caption. A settled
  // success keeps the single glyph.
  const strip = (receipt.state === 'failed' || receipt.state === 'running') && receipt.steps && receipt.steps.length > 0
    ? receipt.steps : null;
  return (
    <Item
      testID={`project-deployments.receipt.row.${receipt.id}`}
      leftElement={
        <WorkStatusGlyph
          status={deploymentWorkStatus(receipt.state)}
          testIDSuffix={`deployment-${receipt.id}`}
        />
      }
      // The receipt's own title names what was deployed; without one its state is the title.
      // What the operation did to which version ("Rolled back to 302cf72"), so same-revision rows read apart.
      title={deploymentRemovalTitle(receipt, props.removalSubject)
        ?? (receipt.source ? deploymentReceiptTitle(receipt, deploymentRevisionLabel(receipt.source))
          : receipt.title ?? (headerOnly ? deploymentOperationLabel(receipt.operation) : deploymentReceiptTitle(receipt, null)))}
      accessibilityRole="button"
      titleAccessory={
        props.live ? (
          <StatusPill
            variant="neutral"
            hideDot
            label={t('projects.deployments.live')}
          />
        ) : undefined
      }
      subtitle={lead || facts.length > 0 ? <ReceiptFactsLine sha={null} lead={lead} facts={facts} lines={props.phone ? 2 : 1} /> : undefined}
      bottomElement={strip ? (
        <DeploymentStepStrip variant="compact" captioned steps={strip} testID={`project-deployments.receipt.row.${receipt.id}.steps`} />
      ) : undefined}
      bottomElementInset="text"
      rightElement={props.phone ? undefined : (
        <View style={styles.rowMeta}>
          {duration !== null ? (
            <Text variant="meta" style={styles.rowMetaText}>{formatElapsedDuration(duration)}</Text>
          ) : null}
          <Text variant="meta" style={[styles.rowMetaText, styles.rowAge]}>{age}</Text>
        </View>
      )}
      rightElementYields
      onPress={() => props.onOpen(receipt.id)}
    />
  );
});

/**
 * History (lab d1 `history`, P2): every receipt, newest first, narrowed at the read owner by state, who started it
 * and operation. The funnel opens the shared filter menu; what is on reads as tokens beneath it. The
 * tab names the list, so it carries no section title.
 */
type HistoryOutcome = 'all' | 'succeeded' | 'failed';
const HISTORY_STATED_FIELDS: readonly string[] = Object.freeze(['state']);

/** Read nothing without a lifetime: the actor hook is disabled then, so this scope is never queried. */
const NO_ACTOR_SCOPE: ServerAccountScope = Object.freeze({ serverId: '', accountId: '' });

function DeploymentHistoryPage(
  props: Readonly<{
    controller: DeploymentReadControllerV1;
    environmentId: string;
    demand: DeploymentReadDemandV1;
    accountId: string;
    lifetime: ServerAccountScopeLifetime | null;
    activeId: string | null;
    /** What a settled removal in this History removed ("Team Wiki Production"), for its row's title. */
    removalSubject: string | null;
    phone: boolean;
    onOpen: (deploymentId: string) => void;
  }>,
) {
  const [filters, setFilters] = React.useState<DeploymentHistoryFilter>(EMPTY_DEPLOYMENT_HISTORY_FILTER);
  const history = useDeploymentHistory(props.controller, props.environmentId, props.demand, filters);
  const registry = React.useMemo(() => createDeploymentHistoryFilterRegistry(props.accountId), [props.accountId]);
  const bindings = React.useMemo((): CollectionConditionBindings => ({ fields: {
    state: { label: t('projects.deployments.receipt.state'), icon: 'neutral', valueOptions: registry[0]!.conditions!.valueOptions
      .map(value => ({ value, label: deploymentStateLabel(value as DeploymentReceiptHeaderV1['state']) })) },
    actorAccountId: { label: t('projects.deployments.receipt.actor'), icon: 'assigned',
      valueOptions: [{ value: props.accountId, label: t('projects.deployments.receipt.you') }] },
    operation: { label: t('projects.deployments.receipt.operation'), icon: 'action', valueOptions: registry[2]!.conditions!.valueOptions
      .map(value => ({ value, label: deploymentOperationLabel(value as DeploymentReceiptHeaderV1['operation']) })) },
  } }), [registry, props.accountId]);
  const header = useCollectionConditionHeader({
    testIDPrefix: 'project-deployments.history',
    registry,
    bindings,
    filters,
    setFilters,
    baseFilter: EMPTY_DEPLOYMENT_HISTORY_FILTER,
    // Outcome is what people narrow History by most: one segmented press, so it is not also a token.
    // A rarer state chosen in the editor (Cancelled…) stays a token, since the segment can't say it.
    statedFields: filters.state === undefined || filters.state === 'succeeded' || filters.state === 'failed'
      ? HISTORY_STATED_FIELDS : undefined,
  });
  const filtered = Object.keys(filters).length > 0;
  const outcome: HistoryOutcome = filters.state === 'succeeded' || filters.state === 'failed' ? filters.state : 'all';
  const receipts = history.result.items;
  // Who acted, through the one actor display owner (as Recent activity and the Services rows read it).
  const actors = React.useMemo(() => receipts.map((receipt) => receipt.actor), [receipts]);
  const presentations = useDeploymentActorPresentations({ actors, scope: props.lifetime?.scope ?? NO_ACTOR_SCOPE,
    accountLifetime: props.lifetime, active: props.lifetime !== null });
  const actorById = React.useMemo(() => new Map(receipts.map((receipt, index) => {
    const presentation = presentations[index];
    return [receipt.id, deploymentActorIsViewer(receipt.actor, props.accountId) ? t('projects.deployments.byYou')
      : presentation ? deploymentActorLabel(presentation, receipt.actor, props.accountId) : null] as const;
  })), [presentations, props.accountId, receipts]);
  // Newest first, by local day, through the one day-grouping owner the Session lists use.
  // The shared minute clock moves the ages and the day groups on while the page stays open.
  const nowMs = useSessionListRelativeNowMs(props.demand.mounted && props.demand.visible);
  const days = React.useMemo(() => buildSessionListDateGroups({ items: receipts, readMeaningfulActivityAt: deploymentReceiptAtMs, nowMs }),
    [receipts, nowMs]);
  return (
    <>
      {/* The filter line stands on the list's column, the same inset as the day sections below it. An untitled
          section, not header="none": it keeps one section gap below the notice slot's banner (R13-D8). */}
      <ItemGroup surface="none">
      <View style={styles.historyFilters}>
        <View style={styles.historyTokens}>
          <SegmentedTabBar<HistoryOutcome> role="radiogroup" segmentSizing="content"
            accessibilityLabel={t('projects.deployments.receipt.state')}
            testIDPrefix="project-deployments.history.outcome" activeTabId={outcome}
            tabs={[{ id: 'all', label: t('projects.deployments.receipt.allStates') },
              { id: 'succeeded', label: deploymentStateLabel('succeeded') },
              { id: 'failed', label: deploymentStateLabel('failed') }]}
            onSelectTab={(id) => setFilters(current => {
              const { state: _state, ...rest } = current;
              return id === 'all' ? rest : { ...rest, state: id };
            })} />
        </View>
        {header.filterButton}
      </View>
      {header.tokenRow ? <View style={styles.historyTokenRow}>{header.tokenRow}</View> : null}
      </ItemGroup>
      {days.map((day) => (
        <ItemGroup key={day.dateKey} testID={`project-deployments.environment.history.day.${day.dateKey}`} title={day.title}>
          {day.items.map((receipt) => (
            <DeploymentReceiptRow
              key={receipt.id}
              receipt={receipt}
              live={receipt.id === props.activeId}
              removalSubject={props.removalSubject}
              actor={actorById.get(receipt.id) ?? null}
              age={formatDayGroupedAge(deploymentReceiptAtMs(receipt), nowMs)}
              phone={props.phone}
              onOpen={props.onOpen}
            />
          ))}
        </ItemGroup>
      ))}
      <ItemGroup
        testID="project-deployments.environment.history"
        header="none"
      >
        {history.hasPreviousPage || history.hasNextPage ? (
          <View style={styles.paging}>
            {history.hasPreviousPage ? (
              <SectionActionButton
                testID="project-deployments.environment.history.newer"
                title={t('projects.deployments.pageNewer')}
                icon="caret-left"
                onPress={history.previousPage}
              />
            ) : null}
            {history.hasNextPage ? (
              <SectionActionButton
                testID="project-deployments.environment.history.older"
                title={t('projects.deployments.pageOlder')}
                icon="caret-right"
                onPress={() => history.nextPage()}
              />
            ) : null}
          </View>
        ) : null}
        {filtered && history.result.status === 'empty' ? (
          // Nothing matches the narrowing: one line that says so, with Clear, never the empty-history state.
          <SurfaceStateCard
            testID="project-deployments.environment.history.filteredEmpty"
            size="line"
            kind="empty"
            title={t('projects.deployments.receipt.noMatches')}
            action={{
              label: t('projects.deployments.receipt.clear'),
              testID: 'project-deployments.environment.history.clear',
              onPress: () => setFilters(EMPTY_DEPLOYMENT_HISTORY_FILTER),
            }}
          />
        ) : (
          <DeploymentTabState
            result={history.result}
            testID="project-deployments.environment.history"
            errorTitle={t('projects.deployments.historyErrorTitle')}
            emptyTitle={t('projects.deployments.historyEmpty')}
          />
        )}
      </ItemGroup>
    </>
  );
}

/** Deploy's chevron distinguishes a new image deployment from rebuilding the serving commit. */
function DeployMoreMenu(
  props: Readonly<{
    disabled: boolean;
    phone: boolean;
    /** Deploy's own emphasis, so the split control reads as one. */
    display: 'secondary' | undefined;
    tint: string;
    redeployStoredImage: boolean;
    onRedeploy: () => void;
  }>,
) {
  const { theme } = useUnistyles();
  const [open, setOpen] = React.useState(false);
  const items = React.useMemo(
    (): readonly DropdownMenuItem[] => [
      {
        id: 'redeploy',
        testID: 'project-deployments.environment.deploy.more.redeploy',
        title: props.redeployStoredImage ? t('projects.deployments.overviewStatus.redeployImage') : t('projects.deployments.redeployLive'),
        subtitle: props.redeployStoredImage ? t('projects.deployments.overviewStatus.redeployImageHint') : t('projects.deployments.redeployLiveHint'),
        icon: (
          <Icon
            name="arrow-clockwise"
            size={16}
            color={theme.colors.text.secondary}
          />
        ),
      },
    ],
    [props.redeployStoredImage, theme.colors.text.secondary],
  );
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      items={items}
      matchTriggerWidth={false}
      placement="bottom"
      popoverAccessibilityLabel={t('projects.deployments.moreWaysToDeploy')}
      onSelect={(id) => {
        if (id === 'redeploy') props.onRedeploy();
      }}
      trigger={({ toggle }) => (
        <RoundButton
          testID="project-deployments.environment.deploy.more"
          size="normal"
          joinedEdge="start"
          display={props.display}
          accessibilityLabel={t('projects.deployments.moreWaysToDeploy')}
          disabled={props.disabled}
          onPress={toggle}
          leading={
            <Icon
              name="caret-down"
              size={14}
              color={props.tint}
            />
          }
        />
      )}
    />
  );
}

/**
 * Gives the header its ⋯ as the shared menu element itself: a phone's bar folds only that element into its own ⋯,
 * and a stable one is not published again on every render.
 */
function EnvironmentHeaderMenu(props: Readonly<{
  children: (menu: React.ReactElement) => React.ReactNode;
  canDuplicate: boolean;
  onDuplicate: () => void;
  moveMenu: 'ready' | 'localData' | null;
  onMove: () => void;
  canOpenHistory: boolean;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  canToggleMaintenance: boolean;
  maintenanceOn: boolean;
  onToggleMaintenance: () => void;
  logsOffered: boolean;
  logsOpen: boolean;
  onToggleLogs: () => void;
  deleteTitle: string | null;
  onDelete: () => void;
  canDeployProduction: boolean;
  onDeployProduction: () => void;
  isPinned: boolean;
  onTogglePin: () => void;
}>) {
  const onDuplicate = useEventCallback(props.onDuplicate);
  const onMove = useEventCallback(props.onMove);
  const onOpenHistory = useEventCallback(props.onOpenHistory);
  const onOpenSettings = useEventCallback(props.onOpenSettings);
  const onToggleMaintenance = useEventCallback(props.onToggleMaintenance);
  const onToggleLogs = useEventCallback(props.onToggleLogs);
  const onDelete = useEventCallback(props.onDelete);
  const onDeployProduction = useEventCallback(props.onDeployProduction);
  const onTogglePin = useEventCallback(props.onTogglePin);
  const actions = React.useMemo(
    () => buildEnvironmentMenuActions({
      onDuplicate: props.canDuplicate ? onDuplicate : undefined,
      move: props.moveMenu ? { onSelect: onMove, localData: props.moveMenu === 'localData' } : undefined,
      onOpenHistory: props.canOpenHistory ? onOpenHistory : undefined,
      onOpenSettings,
      maintenance: props.canToggleMaintenance ? { on: props.maintenanceOn, toggle: onToggleMaintenance } : undefined,
      // The header opener for the Logs companion (ruling 11-08, option a): offered only while Logs is.
      logs: props.logsOffered ? { open: props.logsOpen, toggle: onToggleLogs } : undefined,
      deleteTitle: props.deleteTitle,
      onDelete,
      deployProduction: props.canDeployProduction ? onDeployProduction : undefined,
      pin: { pinned: props.isPinned, toggle: onTogglePin },
    }),
    [
      props.canDuplicate, props.moveMenu, props.canOpenHistory, props.canToggleMaintenance,
      props.maintenanceOn, props.logsOffered, props.logsOpen, props.deleteTitle,
      props.canDeployProduction, props.isPinned,
      onDuplicate, onMove, onOpenHistory, onOpenSettings, onToggleMaintenance,
      onToggleLogs, onDelete, onDeployProduction, onTogglePin,
    ],
  );
  return props.children(React.useMemo(() => (
    <PageHeaderMenu
      triggerTestID="project-deployments.environment.menu"
      accessibilityLabel={t('common.more')}
      actions={actions}
    />
  ), [actions]));
}

/** The header's ⋯ (lab d1): the Environment's rare operations, each leading to the page that owns it. */
function buildEnvironmentMenuActions(
  props: Readonly<{
    /** Roll back… leads to History; absent while nothing earlier served (D11). */
    onOpenHistory?: () => void;
    onOpenSettings: () => void;
    onDuplicate?: () => void;
    move?: Readonly<{ onSelect: () => void; localData: boolean }>;
    /** The Logs companion beside the page: checked while it shows, and pressing again closes it. */
    logs?: Readonly<{ open: boolean; toggle: () => void }>;
    /** "Delete Staging…", last and destructive; null where this viewer cannot delete it. */
    deleteTitle: string | null;
    onDelete: () => void;
    /** Pin keeps it at the top of the person's Services column; Unpin takes it off (projects.services.pin). */
    pin?: Readonly<{ pinned: boolean; toggle: () => void }>;
    deployProduction?: () => void;
    /** The maintenance page for the whole Environment (owner 11-28), beside Roll back. */
    maintenance?: Readonly<{ on: boolean; toggle: () => void }>;
  }>,
): readonly PageHeaderMenuAction[] {
  return [
    ...(props.deployProduction ? [{ id: 'deployProduction', testID: 'project-deployments.environment.menu.deployProduction',
      title: t('projects.deployments.menuDeployProduction'), icon: 'rocket' as const, onSelect: props.deployProduction }] : []),
    ...(props.pin ? [{ id: 'pin', testID: 'project-deployments.environment.menu.pin',
      title: props.pin.pinned ? t('projects.actions.unpin') : t('projects.actions.pin'),
      icon: (props.pin.pinned ? 'push-pin-slash' : 'push-pin') as 'push-pin-slash' | 'push-pin',
      onSelect: props.pin.toggle }] : []),
    ...(props.onDuplicate ? [{ id: 'duplicate', testID: 'project-deployments.environment.menu.duplicate',
      title: t('projects.deployments.copy.menu'), icon: 'copy' as const, onSelect: props.onDuplicate }] : []),
    ...(props.move ? [{ id: 'move', testID: 'project-deployments.environment.menu.move',
      title: t('projects.deployments.move.menu'), icon: 'arrow-right' as const, onSelect: props.move.onSelect,
      ...(props.move.localData ? { subtitle: t('projects.deployments.move.localData') } : {}) }] : []),
    ...(props.logs ? [{ id: 'logs', testID: 'project-deployments.environment.menu.logs',
      title: t('projects.deployments.overviewStatus.logsTitle'), checked: props.logs.open,
      icon: 'article' as const, onSelect: props.logs.toggle }] : []),
    ...(props.onOpenHistory ? [{
      id: 'history',
      testID: 'project-deployments.environment.menu.history',
      title: t('projects.deployments.menuRollBack'),
      subtitle: t('projects.deployments.menuRollBackHint'),
      icon: 'clock-counter-clockwise' as const,
      onSelect: props.onOpenHistory,
    }] : []),
    ...(props.maintenance ? [{ id: 'maintenance', testID: 'project-deployments.environment.menu.maintenance',
      title: t(props.maintenance.on ? 'projects.deployments.maintenance.turnOffMenu' : 'projects.deployments.maintenance.turnOnMenu'),
      subtitle: t('projects.deployments.maintenance.menuHint'),
      icon: 'wrench' as const, onSelect: props.maintenance.toggle }] : []),
    {
      id: 'settings',
      testID: 'project-deployments.environment.menu.settings',
      title: t('projects.deployments.menuEdit'),
      icon: 'sliders-horizontal' as const,
      onSelect: props.onOpenSettings,
    },
    ...(props.deleteTitle
      ? [{
          id: 'delete',
          testID: 'project-deployments.environment.menu.delete',
          title: props.deleteTitle,
          destructive: true,
          icon: 'trash' as const,
          onSelect: props.onDelete,
        }]
      : []),
  ];
}

/**
 * Servers (P1 §2, Lab 1 option A): one row per member of a several-server Environment. Healthy rows are quiet; only a
 * down, degraded or joining member carries a sentence, and how many are down reads in the description.
 */
function EnvironmentServersSection(
  props: Readonly<{
    members: readonly Readonly<{ machineId: string; state: 'joining' | 'active' }>[];
    memberVersions: import('@happier-dev/deployments').DeploymentEnvironmentReadDetailV1['memberVersions'];
    failurePolicy: Readonly<{
      value: DeploymentOnFailureV1; disabled: boolean; onChange: (value: DeploymentOnFailureV1) => void;
    }> | null;
    health: DeploymentEnvironmentDetailV1['healthAggregate'] | null;
    machineName: (machineId: string) => string;
    onManage: (() => void) | null;
  }>,
) {
  const { theme } = useUnistyles();
  const count = props.members.length;
  const down = props.health?.down ?? 0;
  return (
    <ItemGroup
      testID="project-deployments.environment.servers"
      title={t('projects.deployments.overviewStatus.serversTitle')}
      titleAccessory={<ManagedSectionCount count={count} />}
      description={down > 0
        ? t('projects.deployments.overviewStatus.serversDown', { down, count })
        : t('projects.deployments.overviewStatus.serversDescription', { count })}
      action={props.onManage ? <SectionActionButton
        testID="project-deployments.environment.servers.manage"
        title={t('projects.deployments.overviewStatus.manage')}
        destination
        onPress={props.onManage}
      /> : undefined}
    >
      {props.members.map((member) => {
        const status = props.health?.members.find((row) => row.machineId === member.machineId)?.status;
        const sentence = member.state === 'joining'
          ? t('projects.deployments.overviewStatus.joining')
          : status === 'down' ? t('projects.deployments.healthDown')
            : status === 'degraded' ? t('projects.deployments.healthDegraded')
              : props.memberVersions[member.machineId]?.behind ? t('projects.deployments.overviewStatus.behind') : undefined;
        return (
          <Item
            key={member.machineId}
            testID={`project-deployments.environment.servers.${member.machineId}`}
            icon={<Icon name="hard-drives" size={ICON_SIZE.md} color={theme.colors.text.secondary} />}
            title={props.machineName(member.machineId)}
            subtitle={sentence}
            mode="info"
          />
        );
      })}
      {props.failurePolicy ? <SegmentedChoiceItem<DeploymentOnFailureV1>
        testID="project-deployments.environment.failurePolicy"
        testIDPrefix="project-deployments.environment.failurePolicy"
        title={t('projects.deployments.receipt.policy')}
        subtitle={t('projects.deployments.receipt.policyDescription')}
        options={[
          { id: 'rollbackAll', label: t('projects.deployments.receipt.rollbackAll') },
          { id: 'keepPartial', label: t('projects.deployments.receipt.keepPartial') },
        ]}
        value={props.failurePolicy.value}
        onChange={props.failurePolicy.onChange}
        disabled={props.failurePolicy.disabled}
      /> : null}
    </ItemGroup>
  );
}

type ServiceRestartState = 'running' | 'accepted' | 'observed' | 'approval' | 'failed' | 'unknown' | 'unsupported';

/**
 * What runs (lab `envOv`, P1 §3): the serving services as the shared Collection's list with columns, each with its
 * mark, name and what it is, where it is reached, its memory now and its state, and its ⋯: Restart
 * (`deployments.restart`), Run a command… (the shared sheet, `machines.services.exec`) and Open on the Machine, whose
 * service page holds its logs. The live rows come from the Machine's one admitted services list, read only while this
 * section is shown; a service the list doesn't know yet keeps its row with an em dash.
 */
type EnvironmentServiceItem = Readonly<{
  service: DeploymentService;
  row: MachineServiceRowV1 | null;
  serves: readonly string[];
  stores: readonly string[];
}>;
type ServiceRestartFeedback = Readonly<{ state: ServiceRestartState; code: string | null }>;
const NO_RESTART_FEEDBACK: ReadonlyMap<string, ServiceRestartFeedback> = new Map();

const serviceRowOf = (item: EnvironmentServiceItem) => item.row;

function EnvironmentServiceRows(
  props: Readonly<{
    services: readonly DeploymentService[];
    /** The services are a failed first deploy's: one without a live row on its Machine did not start. */
    neverStarted: boolean;
    /** The service that failed deploy names. The others ran and were removed with it. */
    stoppedService: string | null;
    serverId: string;
    environmentId: string;
    machineId: string | null;
    machineName: string;
    place: string;
    targetLinkId: string | null;
    restart: ReturnType<typeof createDeploymentActions>['restart'] | null;
    review: DeploymentReviewHandle;
    list: ReturnType<typeof useMachineServicesList>;
    /** Opens the Logs companion on this service (P11); null where it has nothing to show. */
    onOpenLogs: ((service: string) => void) | null;
    /** Declared Environment connections; a row names only the edges that name its service. */
    connections: readonly DeploymentConnection[];
  }>,
) {
  const { theme } = useUnistyles();
  const router = useRouter();
  const { list } = props;
  const rows = props.machineId ? list.rows : null;
  const [feedback, setFeedback] = React.useState(NO_RESTART_FEEDBACK);
  const onFeedback = useEventCallback((service: string, next: ServiceRestartFeedback) => setFeedback((current) => {
    const copy = new Map(current);
    copy.set(service, next);
    return copy;
  }));
  const [bulkRestarting, setBulkRestarting] = React.useState(false);
  const selection = useListMultiSelectionController({ scopeKey: JSON.stringify([props.serverId, props.environmentId, 'services']),
    rows: 'collection', enabled: props.restart !== null });
  // The row menu and selection use the same serving identity and admitted capability.
  const restartInput = useEventCallback((item: EnvironmentServiceItem) => {
    const { row } = item;
    return row?.deployment && row.generation && props.machineId && props.targetLinkId && row.capabilities.restart ? {
      environmentId: props.environmentId, deploymentId: row.deployment.deploymentId, targetLinkId: props.targetLinkId,
      machineId: props.machineId, installationId: row.deployment.installationId, service: row.deployment.service,
      expectedGeneration: row.generation,
    } : null;
  });
  const canRestart = useEventCallback((item: EnvironmentServiceItem) => props.restart !== null && restartInput(item) !== null);
  const restartService = useEventCallback(async (item: EnvironmentServiceItem) => {
    const input = restartInput(item);
    if (!input || !props.restart) return;
    onFeedback(item.service.name, { state: 'running', code: null });
    try {
      const result = await props.restart(input);
      onFeedback(item.service.name, { state: result.kind === 'unsupported' ? 'unsupported'
        : result.kind === 'outcome_unknown' ? 'unknown' : result.kind, code: null });
      if (result.kind === 'observed' || result.kind === 'accepted') void list.refresh();
    } catch (error) {
      const outcome = readDeploymentActionError(error);
      if (outcome.kind === 'approval') props.review.request(outcome.artifactId);
      onFeedback(item.service.name, { state: outcome.kind === 'approval' ? 'approval' : 'failed',
        code: outcome.kind === 'refused' ? outcome.code : null });
    }
  });
  const items = React.useMemo((): readonly EnvironmentServiceItem[] => props.services.map((service) => ({
    service,
    row: rows?.find((row) => row.deployment?.service.composeService === service.name) ?? null,
    ...serviceConnections(props.connections, service.name),
  })), [props.services, rows, props.connections]);
  const { machineId, serverId } = props;
  const openOnMachine = React.useCallback((item: EnvironmentServiceItem) => item.row && machineId ? () => router.push(machinePageHref({
    door: 'rail', target: { machineId, serverId }, tab: { id: 'services', page: 'service', service: item.row!.serviceId },
  }) as never) : null, [machineId, router, serverId]);
  const model = useHappierCollection<EnvironmentServiceItem>({
    items,
    keyOf: serviceItemKey,
    openKey: null,
    onOpenChange: (key) => {
      const item = key === null ? undefined : items.find((candidate) => candidate.service.name === String(key));
      if (item) openOnMachine(item)?.();
    },
  });
  // A column holds values: with no service reached anywhere, Reached at is not drawn as a column of dashes (UI-FIDELITY-R4 R4-11).
  const anyReached = items.some((item) => item.serves.length > 0);
  const anatomy = React.useMemo<CollectionAnatomy<EnvironmentServiceItem>>(() => ({
    glyph: (item) => <Icon name={item.row ? machineServiceIcon(item.row) : 'cube'} size={ICON_SIZE.md} color={theme.colors.text.secondary} />,
    title: (item) => item.service.name,
    // What it is, then (on a phone, where the columns drop) where it is reached; volumes always stay on this line.
    byline: (item, layout) => <EnvironmentServiceByline item={item} columns={layout?.fieldColumns === true} />,
    // A phone drops the State column, so the state leads the second line instead (R14-D10), from the same owner.
    bylineLead: (item, layout) => layout?.fieldColumns === true ? null
      : item.row ? <MachineServiceStateWord row={item.row} />
      : props.neverStarted ? neverStartedState(item, props.stoppedService) : null,
    fields: [
      ...(anyReached ? [{ key: 'reachedAt', title: t('projects.deployments.overviewStatus.columnReachedAt'), minWidth: 160, priority: 3,
        listColumn: true, render: (item: EnvironmentServiceItem) => item.serves.length > 0
          ? <MiddleEllipsisText variant="meta" style={[styles.mono, styles.cellQuiet]} value={item.serves.join(', ')} />
          : <Text variant="meta" style={styles.cellQuiet}>—</Text> }] : []),
      // Memory and State come from the service owner, so a stop the person asked for reads as that stop (FIDELITY G10).
      ...machineServiceColumnFields<EnvironmentServiceItem>(serviceRowOf).filter((field) => field.key === 'memory'),
      neverStartedStateField(machineServiceStateField<EnvironmentServiceItem>(serviceRowOf), props.neverStarted, props.stoppedService),
    ],
    accessibilityLabel: (item) => item.row ? `${item.service.name}, ${machineServiceStateLabel(item.row)}` : item.service.name,
    testID: (item) => `project-deployments.environment.services.${item.service.name}`,
    columnTitles: { title: t('machineServices.columns.service') },
  }), [anyReached, props.neverStarted, props.stoppedService, theme.colors.text.secondary]);
  // Each row's one ⋯ (DESIGN-ACCEPT-OWNED-1202 §1 e): its operations join the list's own row menu, beside Select,
  // instead of a second menu of the row's own.
  const menuFor = React.useCallback((item: EnvironmentServiceItem): CollectionRowActions => {
    const { row, service } = item;
    const generation = row?.generation ?? null;
    const { machineId } = props;
    const machine = openOnMachine(item);
    // The row's admitted exec capability decides, the same fact the Machine service page reads.
    const command = row !== null && row.capabilities.exec === true && generation !== null && machineId !== null
      ? { row, generation, machineId } : null;
    const secondaryActions = [
      ...(props.onOpenLogs ? [{ id: 'logs', label: t('projects.deployments.overviewStatus.logsTitle') }] : []),
      ...(!bulkRestarting && canRestart(item) ? [{ id: 'restart', label: t('machineServices.control.restart') }] : []),
      ...(command ? [{ id: 'command', label: t('machineServices.control.runCommand') }] : []),
      ...(machine ? [{ id: 'machine', label: t('projects.deployments.overviewStatus.openOnMachine', { machine: props.machineName }) }] : []),
    ];
    if (secondaryActions.length === 0) return NO_SERVICE_ROW_ACTIONS;
    return { secondaryActions, onSecondaryAction: (id: string) => {
      if (id === 'logs') props.onOpenLogs?.(service.name);
      else if (id === 'restart') void restartService(item);
      else if (id === 'machine') machine?.();
      else if (id === 'command' && command) void (async () => {
        const { showServiceCommandSheet } = await import('@/components/machines/services/command/ServiceCommandSheet');
        showServiceCommandSheet({ serverId: props.serverId, machineId: command.machineId, machineName: props.machineName,
          serviceName: service.name, place: props.place,
          target: { kind: 'current', serviceId: command.row.serviceId, expectedGeneration: command.generation } });
      })();
    } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulkRestarting, canRestart, restartService, openOnMachine, props.onOpenLogs, props.machineId, props.machineName, props.serverId,
    props.place]);
  return (
    <>
      <CoreCollectionScope>
        <EnvironmentServiceMenuContext.Provider value={menuFor}>
          <Collection<EnvironmentServiceItem>
            testID="project-deployments.environment.services.table"
            model={model}
            anatomy={anatomy}
            useRowActions={useEnvironmentServiceRowActions}
            rowActionsAtRest
            accessibilityLabel={t('projects.deployments.overviewStatus.whatRunsTitle')}
            presentation="list"
            detail="none"
            scroll="page"
            minListWidth={0}
            minDetailWidth={0}
            preferredListRatio={1}
            selection={{ multiple: { store: selection, isItemSelectable: canRestart } }}
            footer={<ListSelectionActionBar testID="project-deployments.environment.services.selection"
              actions={[{ id: 'restart', label: t('machineServices.control.restart'), glyph: 'refresh', busy: bulkRestarting,
                disabled: bulkRestarting || props.restart === null, testID: 'project-deployments.environment.services.restart-selected' }]}
              onAction={(_id, keys) => {
                const selected = new Set(keys);
                const targets = items.filter(item => selected.has(item.service.name));
                if (targets.length === 0) return;
                setBulkRestarting(true);
                void (async () => {
                  try {
                    for (const item of targets) await restartService(item);
                  } finally { setBulkRestarting(false); }
                })();
              }} />}
          />
        </EnvironmentServiceMenuContext.Provider>
      </CoreCollectionScope>
      {[...feedback].filter(([, result]) => result.state !== 'running').map(([service, { state, code }]) => (
        <SurfaceStateCard
          key={service}
          testID={`project-deployments.environment.services.${service}.restart.${state}`}
          size="line"
          kind={state === 'approval' || state === 'accepted' ? 'loading' : state === 'observed' ? 'success' : 'warning'}
          diagnosticCode={state === 'failed' ? code : null}
          title={state === 'accepted' ? t('projects.deployments.serviceRestartAccepted', { service })
            : state === 'observed' ? t('projects.deployments.serviceRestartObserved', { service })
            : state === 'approval' ? `${service} · ${t('machineServices.control.approval')}`
            : state === 'unknown' ? `${service} · ${t('machineServices.control.unknown', { machine: props.machineName })}`
              : state === 'unsupported' ? t('machineServices.control.unsupported', { machine: props.machineName, service })
                : t('machineServices.control.failed', { service })}
        />
      ))}
    </>
  );
}

const serviceItemKey = (item: EnvironmentServiceItem) => item.service.name;

/** The rows' menu, read by each row's one stable hook (Collection calls `useRowActions` inside the row). */
const EnvironmentServiceMenuContext = React.createContext<((item: EnvironmentServiceItem) => CollectionRowActions) | null>(null);
const NO_SERVICE_ROW_ACTIONS: CollectionRowActions = Object.freeze({});
function useEnvironmentServiceRowActions(item: EnvironmentServiceItem): CollectionRowActions {
  const menuFor = React.useContext(EnvironmentServiceMenuContext);
  return React.useMemo(() => menuFor?.(item) ?? NO_SERVICE_ROW_ACTIONS, [menuFor, item]);
}

/**
 * The service owner's State. A service its Machine has not reported keeps the column and says so ("Not checked", never
 * an empty cell that drops the column); a failed first deploy's service with no row on its Machine says it did not start.
 */
function neverStartedStateField(field: CollectionField<EnvironmentServiceItem>, neverStarted: boolean,
  stoppedService: string | null): CollectionField<EnvironmentServiceItem> {
  return { ...field, render: (item) => item.row ? field.render(item) : neverStarted ? neverStartedState(item, stoppedService)
    : <Text variant="meta" style={styles.cellQuiet} numberOfLines={1}>{t('projects.deployments.monitoring.notChecked')}</Text> };
}

/** Red only for the service at fault: its neighbours started, and stopped when the deploy was undone. */
function neverStartedState(item: EnvironmentServiceItem, stoppedService: string | null) {
  return stoppedService !== null && stoppedService !== item.service.name
    ? <Text variant="meta" style={styles.cellQuiet} numberOfLines={1}>{t('machineServices.state.stopped')}</Text>
    : <Text variant="meta" style={styles.cellDanger} numberOfLines={1}>{t('projects.deployments.overviewStatus.serviceDidntStart')}</Text>;
}

/** A service's declared Domains and volume mounts; Environment-level edges stay on their own cards. */
function serviceConnections(connections: readonly DeploymentConnection[], service: string): Pick<EnvironmentServiceItem, 'serves' | 'stores'> {
  return {
    serves: connections.filter(edge => edge.kind === 'domain' && edge.service === service).map(edge => edge.resource),
    stores: connections.filter(edge => edge.kind === 'volume' && edge.service === service).map(edge => edge.resource),
  };
}

function EnvironmentServiceByline(props: Readonly<{ item: EnvironmentServiceItem; columns: boolean }>) {
  const { service, serves, stores } = props.item;
  const connections = [
    ...(!props.columns && serves.length ? [t('projects.deployments.overviewStatus.serviceServes', { hosts: serves.join(', ') })] : []),
    ...(stores.length ? [t('projects.deployments.overviewStatus.serviceStores', { paths: stores.join(', ') })] : []),
  ].join(' · ');
  return (
    <View style={styles.serviceByline}>
      {service.reference
        ? <Text variant="meta" style={[styles.cellQuiet, styles.mono]} numberOfLines={1}>{service.reference}</Text>
        : <Text variant="meta" style={styles.cellQuiet} numberOfLines={1}>{t('projects.deployments.serviceBuiltHere')}</Text>}
      {connections ? <Text testID={`project-deployments.environment.services.${service.name}.connections`}
        variant="meta" style={styles.cellQuiet} numberOfLines={1}>{connections}</Text> : null}
    </View>
  );
}
