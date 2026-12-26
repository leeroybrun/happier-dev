import type { VariableReferenceEnvironments } from './DeploymentVariablesPanel';
import { DeploymentMigrationSettings } from './DeploymentMigrationSettings';
import { DeploymentDatabaseAccessSettings } from './DeploymentDatabaseAccessSettings';
import { DeploymentRegistryCredentials } from './DeploymentRegistryCredentials';
import { SessionMachineField } from '@/components/sessions/new/placement/SessionPlacementChips';
import * as React from 'react';
import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { SETTINGS_ROUTES } from '@/components/settings/catalog/routes';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import {
  isDeploymentServiceRunningWithoutCheckV1,
  type DeploymentDomainReadItemV1,
  type DeploymentEnvironmentReadDetailV1,
  type DeploymentEnvironmentSettingsSectionV1,
  type DeploymentReadControllerV1,
  type DeploymentReadDemandV1,
} from '@happier-dev/deployments';
import type { DeploymentEnvironmentHeaderV1, DeploymentTargetLinkHeaderV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { isOwnServerPreviewTargetV1 } from '@happier-dev/protocol/deployments/deploymentPreviewProvenanceV1';
import type { DeploymentBackupConfigureResultV1 } from '@happier-dev/protocol/deployments/deploymentBackupConfigureV1';
import { readDeploymentBackupManagedTargetLinkIdV1 } from '@happier-dev/protocol/deployments/deploymentBackupActionsV1';
import type { DeploymentBackupConfigurationV1 } from '@happier-dev/deployments/contracts/v1';

import {
  DropdownMenu,
  type DropdownMenuItem,
} from '@/components/ui/forms/dropdown/DropdownMenu';
import { Icon } from '@/components/ui/icons/Icon';
import { useRelativeTime } from '@/components/sessions/agents/presentation/agentActivityClock';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { SectionActionButton } from '@/components/ui/lists/SectionActionButton';
import { SegmentedChoiceItem, type SegmentedChoiceOption } from '@/components/ui/lists/SegmentedChoiceItem';
import { FieldValueItem } from '@/components/ui/forms/FieldValueItem';
import { Switch } from '@/components/ui/forms/Switch';
import { Status } from '@happier-dev/plugin-ui';
import { CorePluginUiPresentationScope } from '@/components/plugins/surfaces/CorePluginUiPresentationScope';
import { useDeploymentSavedChecks, type DeploymentSavedCheck } from './useDeploymentSavedChecks';
import { serviceCheckEnabled, serviceCheckListFacts, serviceCheckStale, serviceCheckStatusTone, serviceCheckStatusWord, type ServiceCheckStatus, type WatchedServiceCheck } from './serviceCheckPresentation';
import { formatServiceCheckMoment } from './formatServiceCheckMoment';
import { environmentHealthObservationKey, refreshRetainedEnvironmentChecks } from './observeEnvironmentHealth';
import { SharedServiceCheckIssues } from './SharedServiceCheckState';
import { serviceCheckRowForCheck, serviceCheckRowHref, useSharedServiceChecks, type SharedServiceCheckRow } from './sharedServiceChecks';
import { useServiceCheckOfflineObservers } from './useServiceCheckOfflineObservers';
import { SkeletonItem } from '@/components/ui/lists/SkeletonRows';
import { StatusDot } from '@/components/ui/status/StatusDot';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { REVEAL_DELAY_MS, useSettingReveal } from '@/components/settings/shell/SettingRow';
import { useWorkflowTriggerSets } from '@/components/workflows/triggers/useWorkflowTriggerSets';
import { subjectStarterEventSeed } from '@/components/workflows/triggers/subjectTriggerStarters';
import { AddCheckSetup } from './AddCheckSetup';
import { inlineAddDraftKey, INLINE_ADD_OPEN, useInlineAddDraftField } from './inlineAddDraft';
import type { ServerAccountScope, ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { t } from '@/text';

import { useDeploymentEnvironmentRowParts } from './DeploymentEnvironmentCollection';
import { deploymentEnvironmentRoute } from './deploymentNavigation';
import { backupSourceTitle, databaseEngineTitle, managedDatabaseTitle } from './databasePresentation';
import { useDeploymentTargetLinkChoices } from './useDeploymentTargetLinkChoices';
import { deploymentCopyLatestBackupServices, type DeploymentRestoreOpen, type DeploymentRetainedBackup } from './deploymentRestore';
import { formatAsOfTime } from '@/utils/time/formatAsOfTime';
import { DeploymentTabState } from './DeploymentTabState';
import { DeploymentPrivateServiceExports } from './DeploymentPrivateServiceExports';
import { DeploymentFleetIngress } from './DeploymentFleetIngress';
import { DeploymentVaultPhraseRow } from './DeploymentVaultPhraseRow';
import { MoveDefinitionToRepository } from './MoveDefinitionToRepository';
import { StoredDefinitionEditor, type StoredDefinitionDocument } from './StoredDefinitionEditor';
import {
  DeploymentBackupControls,
  DeploymentBackupSectionActions,
  useDeploymentBackupOperations,
  DeploymentBackupDestinationRow,
  DeploymentBackupMissingDataRow,
  DeploymentBackupRetentionRows,
  DeploymentBackupSetup,
  DeploymentBackupConfigurationResult,
  DeploymentBackupCredentialRows,
  DeploymentBackupScheduleRow,
  deploymentBackupAttention,
  useDeploymentBackupFacts,
} from './DeploymentBackupControls';
import { createDeploymentDumpBackupSourceV1, deploymentBackupTargetOperands, isManagedPostgresqlDataLinkV1,
  readDeploymentDataOutsideBackupV1, type DeploymentDataOutsideBackupV1 } from '@happier-dev/deployments';
import { useDeploymentServiceInterruptions } from '@/sync/domains/actionOperations/useActionOperations';
import { useDeploymentChangePress } from './deploymentActionOutcome';
import { createDeploymentActions } from './deploymentActions';
import { DeployOutcomeBanner, type DeploymentReviewHandle } from './DeploymentEnvironmentDetail';
import { useDeploymentPlatformTargetTitles } from './DeploymentPlatformTargetSheet';
import { PreviewTemplateRows } from './DeploymentPreviewTemplateRows';
import { deploymentEnvironmentHealthPresentation, deploymentPreviewAvailability,
  readDeploymentRefusalRecovery } from './deploymentPresentation';
import { DeploymentPreviewVariables } from './DeploymentPreviewVariables';
import { useDeploymentEnvironmentPreviews } from './useDeploymentProject';
import {
  useDeploymentEnvironmentBackups,
  useDeploymentEnvironmentChecks,
} from './useDeploymentReads';

const noop = () => {};
const NO_MORE_BACKUP_ACTIONS: readonly never[] = Object.freeze([]);

/** What a manager can change from Settings and Permissions, through the Action owner. */
export type DeploymentEnvironmentEditing = Readonly<{
  actions: Pick<ReturnType<typeof createDeploymentActions>, 'setController' | 'updateEnvironment'>
    & Partial<Pick<ReturnType<typeof createDeploymentActions>, 'inspectPlatformTarget' | 'moveToRepository' | 'prepareConfigurationDefaults' | 'preparePreviewWatcher' | 'preparePreviewForkPolicy' | 'setBindings' | 'updateWorkerBuilds' | 'closeBrokerGrants' | 'withdrawBrokerGrant'>>;
  serverId: string;
  review: DeploymentReviewHandle;
  /** A settled change moved the Environment's revision: re-read it. */
  onChanged: () => void;
}>;

function WorkerBuildsSettings({ environment, link, update, press }: Readonly<{
  environment: DeploymentEnvironmentHeaderV1;
  link: DeploymentTargetLinkHeaderV1;
  update: NonNullable<DeploymentEnvironmentEditing['actions']['updateWorkerBuilds']>;
  press: ReturnType<typeof useDeploymentChangePress>['press'];
}>) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [choices, setChoices] = React.useState<DropdownMenuItem[]>([]);
  const [cursor, setCursor] = React.useState<string>();
  const [error, setError] = React.useState<string>();
  const scope = { targetLinkId: link.id, expectedTargetLinkRevision: link.revision };

  async function load(nextCursor?: string) {
    setBusy(true);
    setError(undefined);
    try {
      const read = await update(environment, { ...scope, ...(nextCursor ? { cursor: nextCursor } : {}) });
      if (!read.ok || !read.workerBuildsOptions) {
        setError(t('common.error'));
        return;
      }
      const { options, nextCursor: next } = read.workerBuildsOptions;
      setChoices(prior => [...(nextCursor ? prior : []), ...options.map(({ value, label }) => ({ id: value, title: label }))]);
      setCursor(next);
    } catch (failure) {
      const code = failure && typeof failure === 'object' && 'code' in failure ? failure.code : undefined;
      setError(code === 'unsupported_action' ? 'This Worker is not linked to Workers Builds.' : t('common.error'));
    } finally { setBusy(false); }
  }

  return <DropdownMenu
    testID="project-deployments.environment.settings.worker-builds"
    itemTrigger={{ title: 'More settings', subtitle: 'Cloudflare Workers Builds', showSelectedDetail: false }}
    open={open}
    onOpenChange={next => {
      setOpen(next);
      if (next && !busy) {
        setChoices([]);
        setCursor(undefined);
        void load();
      }
    }}
    items={cursor ? [...choices, { id: 'more', title: 'More choices', disabled: busy }] : choices}
    emptyLabel={busy ? t('common.loading') : error ?? 'Create a Workers Builds token in Cloudflare, then try again.'}
    closeOnSelect={false}
    onSelect={choice => {
      if (choice === 'more') { void load(cursor); return; }
      setOpen(false);
      void press(() => update(environment, { ...scope, choice }), 'servers-build');
    }}
  />;
}

/**
 * Environment → Settings (lab r7 `envsettings/page`): the six P40-R54 sections in their canonical order.
 * Servers & build summarises where it runs (health and Add a server stay on Overview); Variables, Domains and
 * Permissions are tabs, so they are not repeated here. Sections whose owner has not landed state that nothing
 * is set up rather than drawing a form that cannot save.
 */
export const DeploymentEnvironmentSettingsPanel = React.memo(
  function DeploymentEnvironmentSettingsPanel(
    props: Readonly<{
      detail: DeploymentEnvironmentReadDetailV1;
      domains?: readonly DeploymentDomainReadItemV1[] | undefined;
      phone?: boolean;
      controller: DeploymentReadControllerV1;
      demand: DeploymentReadDemandV1;
      machineName: (machineId: string) => string;
      /** Names the template a preview was made from, from the page's Environment list. */
      environmentTitle: (environmentId: string) => string | null;
      /** A section another page or tab linked to (Permissions → Controller, Open backups); it scrolls into view when the tab opens. */
      focusSection?: DeploymentEnvironmentSettingsSectionV1 | null;
      /** Opens the irreversible Unlink review for a target; null where this viewer cannot remove it. */
      onUnlink?: ((targetLinkId: string) => void) | null;
      /** Opens the Link a machine sheet; null where this viewer cannot link one. */
      onLink?: (() => void) | null;
      /** Reuses Link a machine to replace a first placement before anything has deployed. */
      onChangeMachine?: (() => void) | null;
      onManageServers?: (() => void) | null;
      /** Opens the Add platform target sheet; null where this viewer cannot link one. */
      onAddPlatform?: (() => void) | null;
      onCheckPreviewRepositoryAccess?: () => void;
      /** The backup the serving deploy kept before its migration, with the restore sheet that replaces data with it. */
      retainedBackup?: DeploymentRetainedBackup | null;
      onRestore?: DeploymentRestoreOpen | null;
      /** The captured Home/Account the template's preview list reads under; absent while it is not current. */
      lifetime?: ServerAccountScopeLifetime | null;
      /** The Project's Environments, which Private sharing names as the places that can point at a shared service. */
      referenceEnvironments?: VariableReferenceEnvironments;
      /** The Action owner's manager edits; absent where this viewer cannot change settings. */
      editing?: DeploymentEnvironmentEditing | null;
      previewAvailability?: ReturnType<typeof deploymentPreviewAvailability>;
      previewBindings?: React.ComponentProps<typeof DeploymentPreviewVariables>['draft'];
      definitionDocument: StoredDefinitionDocument;
      review?: DeploymentReviewHandle;
      /** Opens a Machine's Services page (health checks); absent where no Home is known. */
      onOpenMachineServices?: ((machineId: string) => void) | null;
      /** Opens Add a database for an Environment with nothing to back up yet. */
      onAddDatabase?: (() => void) | null;
      /** Pushes one database's page (P9), where its backup operations live; absent where no page can open. */
      onOpenDatabase?: ((database: string) => void) | null;
      /** Opens Create copy with this Environment's latest backup chosen; absent where the page cannot create. */
      onCopyLatestBackup?: (() => void) | null;
      databaseWorkbenchAvailable?: boolean;
      deployedServices?: readonly string[];
    }>,
  ) {
    const { theme } = useUnistyles();
    const router = useRouter();
    const editing = props.detail.environment.capabilities.manage ? props.editing ?? null : null;
    const change = useDeploymentChangePress(editing?.review ?? null, editing?.onChanged ?? noop);
    // One reveal for whichever section the address names; only that section's host takes its ref.
    // Keyed by the section, so a second link to another section while Settings is open reveals that one too.
    const sectionReveal = useSettingReveal(props.focusSection ?? null, REVEAL_DELAY_MS);
    const revealHost = (id: DeploymentEnvironmentSettingsSectionV1) => props.focusSection === id ? sectionReveal.hostRef : undefined;
    const { detail, machineName } = props;
    const previewAvailability = props.previewAvailability ?? deploymentPreviewAvailability(detail);
    // Only own-server targets support Happier PR preview creation/projection; platform targets handle previews natively.
    const previewsSupported = !detail.runtimeTargetLink || isOwnServerPreviewTargetV1(detail.runtimeTargetLink);
    const previewEnrollmentEnabled = previewsSupported && previewAvailability === 'on';
    const previewEnrollment = useWorkflowTriggerSets(previewEnrollmentEnabled && props.lifetime
      ? { deploymentPreviewEnrollment: { serverId: detail.environment.serverId, environmentId: detail.environment.id } }
      : null, props.lifetime ?? null);
    const enrolledPreview = previewEnrollment.sets.find(set => set.deploymentEnvironment?.previewRole === 'preview_admission');
    const previewEnrollmentUnavailable = previewEnrollmentEnabled && previewEnrollment.status !== 'loading'
      && (previewEnrollment.status === 'failed' || !enrolledPreview?.enabled || enrolledPreview.health === 'source_unavailable');
    const runtimeMachines = detail.runtimeTargetLink?.machines ?? [];
    const runtimeLinkId = detail.runtimeTargetLink?.id ?? null;
    const platformSource = detail.runtimeTargetLink?.source.kind === 'plugin' ? detail.runtimeTargetLink.source : null;
    // A row's subtitle is styled text only as a string; the descriptor's own name, or its kind until that loads.
    const platformTitle = useDeploymentPlatformTargetTitles(props.lifetime ?? null, platformSource !== null);
    const platformName = platformSource ? platformTitle(platformSource) ?? detail.runtimeTargetLink?.targetKind : undefined;
    const { onUnlink, onLink, onChangeMachine, onAddPlatform } = props;
    const { buildMachineId, controllerMachineId } = detail.environment;
    const controllerMachineName = controllerMachineId === null ? null : machineName(controllerMachineId);
    const ownServer = detail.content?.ownServer;
    const machineIcon = (
      <Icon name="hard-drives" size={18} color={theme.colors.text.secondary} />
    );
    const section = (id: DeploymentEnvironmentSettingsSectionV1) =>
      `project-deployments.environment.settings.${id}`;
    const definition = detail.content?.definition;
    const railpack = definition?.kind === 'repository' && definition.railpack !== undefined;
    const rolloutOptions: ReadonlyArray<SegmentedChoiceOption<'recreate' | 'startFirst'>> = [
      { id: 'recreate', label: t('projects.deployments.settingsSections.rolloutRecreateShort') },
      { id: 'startFirst', label: t('projects.deployments.settingsSections.rolloutStartFirstShort'),
        ...(railpack ? { unavailableReason: t('projects.deployments.settingsSections.rolloutStartFirstRailpackUnavailable') } : {}) },
    ];
    // Each change's outcome shows inside the section that pressed it, as Backups places its retention outcome;
    // the Compose editor sits right under the page lead, so its outcome stays there.
    const changeOutcome = (at: DeploymentEnvironmentSettingsSectionV1 | null) => change.outcome && editing && change.outcomeAt === at ? (
      <DeployOutcomeBanner
        controller={change.banner}
        machine={controllerMachineName}
        copy="setting"
      />
    ) : null;
    const production = detail.environment.protection === 'production';
    const markProduction = editing ? (next: boolean) => {
      void change.press(() => editing.actions.updateEnvironment(detail.environment, { protection: next ? 'production' : 'nonProduction' }));
    } : null;
    const checkSetup = editing && props.lifetime && controllerMachineId !== null
      ? { lifetime: props.lifetime, machineId: controllerMachineId } : null;
    // An open Add check survives the page recomposing at another width (R11-D2): the sheet opens again on remount.
    const [openingCheckSetup, setOpeningCheckSetup] = useInlineAddDraftField(
      inlineAddDraftKey(props.controller.scope, detail.environment.id, 'add-check'), INLINE_ADD_OPEN, false);
    if (!detail.content) return null;
    const content = detail.content;

    return (
      <>
        {/* The page lead (lab r7 `envsettings/page`): what Settings holds and where the rest lives. */}
        <ItemGroup
          testID="project-deployments.environment.settings.lead"
          surface="none"
          description={t('projects.deployments.settingsDescription', { name: detail.content.name })}
        >
          <Item testID="project-deployments.environment.settings.account-defaults"
            title={t('projects.deployments.defaultsEditor.accountLink')}
            icon={<Icon name="sliders-horizontal" size={18} color={theme.colors.text.secondary} />}
            onPress={() => router.push({ pathname: SETTINGS_ROUTES.deployments,
              params: { serverId: props.detail.environment.serverId } })} />
          {detail.environment.purpose === 'standard' ? (
            <Item testID="project-deployments.environment.settings.production"
              title={t('projects.deployments.production')}
              subtitle={`${t('projects.deployments.productionHint')} ${t('projects.deployments.settingsSections.productionEffect')}`}
              icon={<Icon name="seal-check" size={18} color={theme.colors.text.secondary} />}
              {...(markProduction
                ? { rightElement: <Switch value={production} disabled={change.running} onValueChange={markProduction} />,
                  disabled: change.running, showChevron: false, onPress: () => markProduction(!production) }
                : { detail: t(production ? 'common.yes' : 'common.no'), mode: 'info' as const })} />
          ) : null}
        </ItemGroup>
        {changeOutcome(null)}
        {/* The kept order (dEnvSettings KEEP): the stored definition and Move to repository, then where it runs. */}
        {/* The stored Compose editor, then Move to repository (pfc-redesign r4 dSettings KEEP items 2-3, owner-approved 11-13). */}
        {detail.content.definition.kind === 'stored' ? <StoredDefinitionEditor environment={detail.environment}
          definition={detail.content.definition} document={props.definitionDocument} editing={editing} change={change} /> : null}
        {editing ? <MoveDefinitionToRepository detail={detail}
          lifetime={props.lifetime ?? null} move={editing.actions.moveToRepository ?? null} review={editing.review}
          onChanged={editing.onChanged} machineName={machineName} /> : null}
        <View ref={revealHost('servers-build')} collapsable={false}>
        <ItemGroup
          testID={section('servers-build')}
          title={t('projects.deployments.sectionServersBuild')}
          description={t('projects.deployments.sectionServersBuildDescription')}
          action={onChangeMachine ? (
            <SectionActionButton
              testID={`${section('servers-build')}.change`}
              title={t('common.change')}
              icon="arrows-left-right"
              onPress={onChangeMachine}
            />
          ) : props.onManageServers ? (
            <SectionActionButton testID={`${section('servers-build')}.manage`}
              title={t('projects.deployments.overviewStatus.manage')} onPress={props.onManageServers} />
          ) : onAddPlatform && !runtimeLinkId ? (
            <SectionActionButton
              testID={`${section('servers-build')}.addPlatform`}
              title={t('projects.deployments.platformLink.add')}
              icon="cloud"
              onPress={onAddPlatform}
            />
          ) : undefined}
        >
          {changeOutcome('servers-build')}
          {props.onCheckPreviewRepositoryAccess && platformName ? <Item
            testID={`${section('servers-build')}.checkRepositoryAccess`}
            title={t('projects.deployments.platformLink.needsGit', { platform: platformName })}
            onPress={props.onCheckPreviewRepositoryAccess} /> : null}
          {editing?.actions.updateWorkerBuilds && detail.runtimeTargetLink?.targetKind === 'cloudflare-workers' ? (
            <WorkerBuildsSettings key={`${detail.runtimeTargetLink.id}:${detail.runtimeTargetLink.revision}:${detail.environment.revision}`}
              environment={detail.environment} link={detail.runtimeTargetLink} update={editing.actions.updateWorkerBuilds} press={change.press} />
          ) : null}
          {onChangeMachine && props.onManageServers ? <Item
            testID={`${section('servers-build')}.manage`} title={t('projects.deployments.settingsSections.fleet.title')}
            onPress={props.onManageServers} /> : null}
          {platformSource && runtimeLinkId ? (
            <Item
              testID={`${section('servers-build')}.platform`}
              icon={<Icon name="cloud" size={18} color={theme.colors.text.secondary} />}
              title={t('projects.deployments.runsOn')}
              subtitle={platformName}
              mode="info"
              // Unlink and Link are wider than a short value: on a phone they move beneath the label.
              accessoryLayout="adaptive"
              rightElement={onUnlink ? (
                <SectionActionButton
                  testID={`${section('servers-build')}.unlink`}
                  title={t('projects.deployments.unlinkAction')}
                  icon="link-break"
                  onPress={() => onUnlink(runtimeLinkId)}
                />
              ) : undefined}
            />
          ) : runtimeMachines.length > 0 ? (
            <Item
              icon={machineIcon}
              title={t('projects.deployments.runsOn')}
              subtitle={runtimeMachines.map(machineName).join(', ')}
              mode="info"
              // Unlink and Link are wider than a short value: on a phone they move beneath the label.
              accessoryLayout="adaptive"
              rightElement={onUnlink && runtimeLinkId ? (
                <SectionActionButton
                  testID={`${section('servers-build')}.unlink`}
                  title={t('projects.deployments.unlinkAction')}
                  icon="link-break"
                  onPress={() => onUnlink(runtimeLinkId)}
                />
              ) : undefined}
            />
          ) : (
            // Nothing is linked: the row says so and links one, where Unlink would otherwise sit.
            <Item
              icon={machineIcon}
              title={t('projects.deployments.runsOn')}
              subtitle={t('projects.deployments.runsOnNone')}
              mode="info"
              // Unlink and Link are wider than a short value: on a phone they move beneath the label.
              accessoryLayout="adaptive"
              rightElement={onLink ? (
                <SectionActionButton
                  testID={`${section('servers-build')}.link`}
                  title={t('projects.deployments.linkAction')}
                  icon="link"
                  onPress={onLink}
                />
              ) : undefined}
            />
          )}
          {editing ? (
            <SessionMachineField
              testID={`${section('servers-build')}.buildsOn`}
              serverId={editing.serverId}
              icon={machineIcon}
              title={t('projects.deployments.buildsOn')}
              machineId={buildMachineId ?? null}
              placeholder={t('projects.deployments.buildsOnTarget')}
              machineName={buildMachineId ? machineName(buildMachineId) : null}
              awayMachinesChoosable
              disabled={change.running}
              onSelectMachine={(machine) => {
                void change.press(() => editing.actions.updateEnvironment(detail.environment, { buildMachineId: machine.id }), 'servers-build');
              }}
            />
          ) : (
            <Item
              icon={machineIcon}
              title={t('projects.deployments.buildsOn')}
              subtitle={
                buildMachineId
                  ? machineName(buildMachineId)
                  : t('projects.deployments.buildsOnTarget')
              }
              mode="info"
            />
          )}
          <DeploymentFleetIngress detail={detail} editing={editing} machineName={machineName} domains={props.domains} />
          {detail.runtimeTargetLink?.targetKind === 'ownServer' ? (
            <Item testID={`${section('servers-build')}.images`}
              title={t('projects.deployments.receipt.imagesTitle')}
              subtitle={t('projects.deployments.settingsSections.imageDistribution')}
              mode="info" />
          ) : null}
        </ItemGroup>
        </View>

        <View ref={revealHost('controller')} collapsable={false}>
        <ItemGroup
          testID={section('controller')}
          title={t('projects.deployments.sectionController')}
          description={t('projects.deployments.sectionControllerDescription')}
        >
          {changeOutcome('controller')}
          {editing ? (
            <SessionMachineField
              testID={`${section('controller')}.machine`}
              serverId={editing.serverId}
              icon={machineIcon}
              title={t('projects.deployments.controllerRow')}
              machineId={controllerMachineId}
              machineName={controllerMachineName}
              awayMachinesChoosable
              disabled={change.running}
              onSelectMachine={(machine) => {
                void change.press(() => editing.actions.setController(detail.environment, machine.id), 'controller');
              }}
            />
          ) : (
            <Item
              icon={machineIcon}
              title={t('projects.deployments.controllerRow')}
              subtitle={controllerMachineName ?? t('common.none')}
              mode="info"
            />
          )}
        </ItemGroup>
        </View>

        {detail.runtimeTargetLink?.targetKind === 'ownServer' ? <>
        <ItemGroup
          testID={section('rollout')}
          title={t('projects.deployments.sectionRollout')}
          description={t('projects.deployments.sectionRolloutDescription')}
        >
          {changeOutcome('rollout')}
          {ownServer && editing ? (
            <>
              {/* How it deploys (lab review/howitdeploys): each choice saves once through environments.update. */}
              <SegmentedChoiceItem<'recreate' | 'startFirst'>
                testID={`${section('rollout')}.rollout`}
                testIDPrefix={`${section('rollout')}.rollout`}
                title={t('projects.deployments.settingsSections.rolloutStrategy')}
                subtitle={ownServer.rollout === 'startFirst'
                  ? railpack ? undefined : t('projects.deployments.rolloutStartFirst')
                  : t('projects.deployments.rolloutRecreate')}
                accessoryLayout="adaptive"
                options={rolloutOptions}
                value={ownServer.rollout}
                disabled={change.running}
                onChange={(rollout) => {
                  void change.press(() => editing.actions.updateEnvironment(detail.environment, { ownServer: { rollout } }), 'rollout');
                }}
              />
              <Item
                testID={`${section('rollout')}.restore`}
                title={t('projects.deployments.restoreOnFail')}
                subtitle={ownServer.autoRestorePreviousRelease
                  ? t('projects.deployments.settingsSections.restoreOnFailOnBody')
                  : t('projects.deployments.settingsSections.restoreOnFailOffBody')}
                rightElement={
                  <Switch
                    value={ownServer.autoRestorePreviousRelease}
                    disabled={change.running}
                    onValueChange={(autoRestorePreviousRelease) => {
                      void change.press(() => editing.actions.updateEnvironment(detail.environment,
                        { ownServer: { autoRestorePreviousRelease } }), 'rollout');
                    }}
                  />
                }
              />
            </>
          ) : ownServer ? (
            <>
              <Item
                title={t('projects.deployments.sectionRollout')}
                subtitle={
                  ownServer.rollout === 'startFirst'
                    ? t(railpack ? 'projects.deployments.settingsSections.rolloutStartFirstRailpackUnavailable' : 'projects.deployments.rolloutStartFirst')
                    : t('projects.deployments.rolloutRecreate')
                }
                mode="info"
              />
              <Item
                title={t('projects.deployments.restoreOnFail')}
                detail={
                  ownServer.autoRestorePreviousRelease
                    ? t('projects.deployments.restoreOnFailOn')
                    : t('projects.deployments.restoreOnFailOff')
                }
                mode="info"
              />
            </>
          ) : null}
          {editing ? (
            <FieldValueItem
              testID={`${section('rollout')}.kept`}
              fieldTestID={`${section('rollout')}.kept.input`}
              title={t('projects.deployments.keptForRollback')}
              subtitle={t('projects.deployments.settingsSections.keptBody')}
              kind="integer"
              value={String(detail.content.retainPreviousDeployments)}
              stepper={{ min: 0, max: Number.MAX_SAFE_INTEGER, step: 1 }}
              compactStepper
              disabled={change.running}
              onCommit={(draft) => {
                const count = Number(draft.trim());
                if (draft.trim() !== '' && Number.isSafeInteger(count) && count >= 0
                  && count !== content.retainPreviousDeployments) {
                  void change.press(() => editing.actions.updateEnvironment(detail.environment,
                    { retainPreviousDeployments: count }), 'rollout');
                }
                // The settled Environment re-read replaces this value.
                return String(content.retainPreviousDeployments);
              }}
            />
          ) : (
            <Item
              title={t('projects.deployments.keptForRollback')}
              detail={t('projects.deployments.keptCount', {
                count: detail.content.retainPreviousDeployments,
              })}
              mode="info"
            />
          )}
        </ItemGroup>

        <DeploymentMigrationSettings detail={detail} editing={editing} controllerMachineName={controllerMachineName} />
        <View ref={revealHost('registry')} collapsable={false}>
          <DeploymentRegistryCredentials detail={detail} editing={editing} lifetime={props.lifetime ?? null}
            controllerMachineName={controllerMachineName} />
        </View>
        </> : null}

        {/* dSettings KEEP order: private sharing follows the registry credentials. */}
        <View ref={revealHost('sharing')} collapsable={false}>
          <DeploymentPrivateServiceExports detail={detail} editing={editing} environments={props.referenceEnvironments}
            lifetime={props.lifetime ?? null} />
        </View>

        <View ref={revealHost('checks-alerts')} collapsable={false}>
        <ItemGroup
          testID={section('checks-alerts')}
          title={t('projects.deployments.sectionChecks')}
          description={t('projects.deployments.sectionChecksDescription')}
          action={checkSetup ? (
            <SectionActionButton
              testID={`${section('checks-alerts')}.add`}
              title={t('projects.deployments.settingsSections.addCheck')}
              icon="plus"
              expanded={openingCheckSetup}
              onPress={() => setOpeningCheckSetup(true)}
            />
          ) : undefined}
        >
          {/* The checks the person saved for this Environment are listed whether or not it has deployed yet (R17-D3). */}
          <EnvironmentCheckRows {...props} testID={section('checks-alerts')} />
          <Item
            testID={`${section('checks-alerts')}.alerts`}
            title={t('projects.deployments.alertsRow')}
            {...(checkSetup
              ? { showChevron: true, onPress: () => setOpeningCheckSetup(true) }
              : { mode: 'info' as const })}
          />
          {openingCheckSetup && checkSetup ? (
            // One surface: the check's own form opens on the controller; its waits and refusals stand in this section (R10-D1).
            <AddCheckSetup
              testID={`${section('checks-alerts')}.setup`}
              onClose={() => setOpeningCheckSetup(false)}
              lifetime={checkSetup.lifetime}
              deploymentEnvironment={{ serverId: detail.environment.serverId,
                projectSourceId: detail.environment.projectSourceId, environmentId: detail.environment.id }}
              seed={subjectStarterEventSeed('addCheck', {
                subject: { kind: 'environment', environmentId: detail.environment.id,
                  machineId: checkSetup.machineId },
                environmentName: props.environmentTitle(detail.environment.id) ?? detail.content.name,
                controllerMachineId: checkSetup.machineId,
              })}
            />
          ) : null}
        </ItemGroup>
        </View>
        {props.databaseWorkbenchAvailable ? (
          <View ref={revealHost('database-access')} collapsable={false}>
            <DeploymentDatabaseAccessSettings environment={detail.environment} lifetime={props.lifetime ?? null}
              editing={editing} change={change} outcome={changeOutcome('database-access')}
              environmentTitle={props.environmentTitle} />
          </View>
        ) : null}
        {/* Native backups copy a Machine's volumes and dumps; a platform Environment's data is its provider's (D14). */}
        {platformSource === null ? <View ref={revealHost('backups')} collapsable={false}>
          <BackupRows {...props} testID={section('backups')} />
        </View> : null}
        {/* A stored definition's Move to repository row (above) already says previews need a repository and leads
            there: one cause, said once, with its way forward (R15-D8). */}
        {previewsSupported
          && !(previewAvailability === 'needsRepository' && detail.content.definition.kind === 'stored' && editing?.actions.moveToRepository && props.lifetime)
          && (previewAvailability === 'preview' || previewAvailability === 'needsRepository' || props.lifetime || detail.content.previewTemplate) ? (
          <View ref={revealHost('previews')} collapsable={false}>
          <ItemGroup
            testID={section('previews')}
            title={t('projects.deployments.sectionPreviews')}
            description={t('projects.deployments.sectionPreviewsDescription')}
          >
            {changeOutcome('previews')}
            {/* The save landed; only new pull requests are affected, so the warning sits with the previews it concerns. */}
            {change.followup || previewEnrollmentUnavailable ? (
              <SurfaceStateCard testID="project-deployments.environment.settings.preview-enrollment" kind="warning" size="line"
                title={t('projects.deployments.settingsSections.previewsEnrollmentUnavailable')}
                reason={change.followup ? readDeploymentRefusalRecovery(change.followup.errorCode)?.remedy : undefined}
                diagnosticCode={change.followup?.errorCode}
                action={previewEnrollment.status === 'failed'
                  ? { label: t('common.retry'), onPress: previewEnrollment.retry } : undefined} />
            ) : null}
            {previewAvailability !== 'preview' ? (
              <PreviewTemplateRows
                detail={detail}
                previewAvailability={previewAvailability}
                controller={props.controller}
                demand={props.demand}
                machineName={machineName}
                onSave={editing ? (next, account) => {
                  void change.press(() => account
                    ? editing.actions.updateEnvironment(detail.environment, { previewTemplate: next }, undefined, account)
                    : editing.actions.updateEnvironment(detail.environment, { previewTemplate: next }), 'previews');
                } : null}
                saving={change.running}
                inspect={editing?.actions.inspectPlatformTarget ?? null}
                prepareDefaults={editing?.actions.prepareConfigurationDefaults ?? null}
                prepareWatcher={editing?.actions.preparePreviewWatcher ?? null}
                prepareForkPolicy={editing?.actions.preparePreviewForkPolicy ?? null}
                onChooseMachine={props.onChangeMachine ?? props.onLink ?? null}
                lifetime={props.lifetime ?? null}
                testID={`${section('previews')}.template`}
              />
            ) : null}
            {previewAvailability === 'preview' ? (
              <PreviewOfRow {...props} testID={section('previews')} />
            ) : previewAvailability !== 'needsRepository' && props.lifetime && detail.content.previewTemplate ? (
              <TemplatePreviewRows
                lifetime={props.lifetime}
                demand={props.demand}
                environmentId={detail.environment.id}
                testID={section('previews')}
              />
            ) : null}
          </ItemGroup>
          </View>
        ) : null}
        {previewsSupported && (previewAvailability === 'on' || previewAvailability === 'off')
          && detail.content.previewTemplate && props.lifetime && props.review && props.previewBindings ? (
          <DeploymentPreviewVariables detail={detail} lifetime={props.lifetime} draft={props.previewBindings}
            domainRead={{ controller: props.controller, demand: props.demand }}
            review={props.review}
            phone={props.phone === true} environmentName={props.environmentTitle}
            sealedOn={detail.runtimeTargetLink?.machines?.map(machineName).join(', ') ?? null} />
        ) : null}
      </>
    );
  },
);

type SectionProps = Readonly<{
  detail: DeploymentEnvironmentReadDetailV1;
  controller: DeploymentReadControllerV1;
  demand: DeploymentReadDemandV1;
  machineName: (machineId: string) => string;
  environmentTitle: (environmentId: string) => string | null;
  retainedBackup?: DeploymentRetainedBackup | null;
  /** Opens a Machine's Services page (health checks); absent where no Home is known. */
  onOpenMachineServices?: ((machineId: string) => void) | null;
  onRestore?: DeploymentRestoreOpen | null;
  lifetime?: ServerAccountScopeLifetime | null;
  review?: DeploymentReviewHandle;
  editing?: DeploymentEnvironmentEditing | null;
  /** Opens Add a database for an Environment with nothing to back up yet. */
  onAddDatabase?: (() => void) | null;
  onOpenDatabase?: ((database: string) => void) | null;
  onCopyLatestBackup?: (() => void) | null;
  deployedServices?: readonly string[];
  testID: string;
}>;

/** The person's saved checks, then what colleagues set up here (D42), then what Health says. */
function EnvironmentCheckRows(props: SectionProps) {
  const environmentId = props.detail.environment.id;
  const shared = useSharedServiceChecks(props.lifetime ?? null, environmentId,
    props.demand.mounted && props.demand.visible && props.demand.focused,
    props.environmentTitle(environmentId) ?? props.detail.content?.name ?? environmentId);
  return (
    <>
      <SavedCheckRows {...props} />
      {shared.rows.flatMap(row => row.definitionFacts.kind !== 'available' ? [] : row.definitionFacts.checks.map(({ checkId }) =>
        <SharedCheckRow key={`${row.key}:${checkId}`} row={row} checkId={checkId} testID={props.testID} />))}
      {Array.from({ length: shared.expected }, (_, index) => <SkeletonItem key={`pending:${index}`} testID={`${props.testID}.shared.pending`} />)}
      <SharedServiceCheckIssues checks={shared} testID={`${props.testID}.shared`} />
      {/* Health says what the one Health owner says, deployed or not ("Not checked" until something reads it). */}
      <ChecksRows {...props} />
    </>
  );
}

/**
 * One check as this section lists it: its name, its state, one more fact about it, and its own page. The person's own
 * and a colleague's say alike when they are paused or when the computer that runs them has stopped checking.
 */
function EnvironmentCheckRow(props: Readonly<{ testID: string; title: string; status: ServiceCheckStatus | null; observedAt: number | null;
  addressRemoved?: boolean; row: WatchedServiceCheck; scope: ServerAccountScope | null; detail: string | null; href: string }>) {
  const router = useRouter();
  const { theme } = useUnistyles();
  const { row, status } = props;
  const rows = React.useMemo(() => [row], [row]);
  const stale = serviceCheckStale(row, useServiceCheckOfflineObservers(rows, props.scope));
  const moment = props.observedAt === null ? null : formatServiceCheckMoment(props.observedAt);
  const k = 'projects.deployments.monitoring' as const;
  const tone = serviceCheckEnabled(row) && !stale && status ? serviceCheckStatusTone(status) : null;
  const meta = [
    !serviceCheckEnabled(row) ? t('projects.deployments.services.paused') : stale && moment ? t(`${k}.staleState`, { time: moment })
      : status === 'notChecked' ? t(`${k}.waiting`)
      : props.addressRemoved ? t('projects.deployments.services.causeAddressRemoved') : status ? serviceCheckStatusWord(status) : null,
    stale || !moment ? null : t(`${k}.checkedAt`, { time: moment }),
    props.detail,
  ].filter(Boolean).join(' · ');
  return (
    <Item testID={props.testID} title={props.title} subtitle={meta || undefined}
      subtitleLeading={tone ? <StatusDot size={6} color={tone === 'danger'
        ? theme.colors.state.danger.foreground : theme.colors.state.warning.foreground} /> : undefined}
      showChevron
      onPress={() => router.push(props.href as never)} />
  );
}

/** A colleague's check: the same row, with when it was last observed and who set it up. */
function SharedCheckRow(props: Readonly<{ row: SharedServiceCheckRow; checkId: string; testID: string }>) {
  const { checkId } = props;
  const row = React.useMemo(() => serviceCheckRowForCheck(props.row, checkId) ?? props.row, [props.row, checkId]);
  const facts = React.useMemo(() => serviceCheckListFacts(row), [row]);
  return (
    <EnvironmentCheckRow testID={`${props.testID}.shared.${row.triggerId}.${checkId}`} title={facts.title} href={serviceCheckRowHref(row, checkId)}
      row={row} scope={row.scope} status={facts.status} observedAt={facts.recent.bars.at(-1)?.observedAt ?? null}
      detail={row.setUpBy ? t('projects.deployments.monitoring.setUpBy', { name: row.setUpBy }) : null} />
  );
}

/** The scoped owner supplies each saved check's latest observation and exact destination. */
function SavedCheckRows(props: SectionProps) {
  const { environment } = props.detail;
  const presented = props.demand.mounted && props.demand.visible;
  const saved = useDeploymentSavedChecks(props.lifetime ?? null, environment.id, presented,
    props.environmentTitle(environment.id) ?? undefined);
  return (
    <>
      {saved.rows.map(row => (
        <SavedCheckRow key={`${row.source.automationId}:${row.source.triggerId}:${row.check.checkId}`}
          saved={row} scope={props.lifetime?.scope ?? null} testID={`${props.testID}.saved.${row.check.checkId}`} />
      ))}
      {saved.unread ? <SurfaceStateCard testID={`${props.testID}.saved.unread`} size="line" kind="unavailable"
        title={t('projects.deployments.monitoring.widgetChecksUnread')}
        action={{ label: t('common.retry'), onPress: saved.retry, testID: `${props.testID}.saved.retry` }} /> : null}
    </>
  );
}

function SavedCheckRow({ saved, scope, testID }: Readonly<{ saved: DeploymentSavedCheck; scope: ServerAccountScope | null; testID: string }>) {
  const { enabled, observer } = saved.source;
  const observerMachineId = observer?.machineId ?? null;
  const row = React.useMemo(() => ({ native: { enabled },
    definitionFacts: { kind: 'available' as const, observerMachineId, checks: [] } }), [enabled, observerMachineId]);
  return <EnvironmentCheckRow testID={testID} title={saved.title} href={saved.href} row={row} scope={scope}
    status={saved.healthStatus} observedAt={saved.observedAt} addressRemoved={saved.addressRemoved} detail={saved.targetLabel} />;
}

function nativeHealthWhenRead(state: string, finiteReadAtMs: number | undefined) {
  return finiteReadAtMs === undefined ? state
    : [state, t('projects.deployments.monitoring.checkedAt', { time: formatServiceCheckMoment(finiteReadAtMs) })].join(' · ');
}

function ChecksRows(props: SectionProps) {
  const { environment, runtimeTargetLink } = props.detail;
  const { fact: health, causeTitle } = deploymentEnvironmentHealthPresentation(props.detail);
  const checks = useDeploymentEnvironmentChecks(props.controller, environment.id, props.demand);
  const interruptions = useDeploymentServiceInterruptions(props.demand.mounted && props.demand.visible && props.demand.focused
    ? props.controller.scope : null, environment.id, runtimeTargetLink?.id, runtimeTargetLink?.activeDeploymentId);
  const { lifetime } = props;
  const observationKey = React.useMemo(() => environmentHealthObservationKey({ environment, runtimeTargetLink }),
    [environment, runtimeTargetLink]);
  React.useEffect(() => {
    if (lifetime) refreshRetainedEnvironmentChecks(lifetime, observationKey);
  }, [lifetime, observationKey]);
  const readTimes = checks.feed?.members.flatMap(member => member.finiteReadAtMs === undefined ? [] : [member.finiteReadAtMs]) ?? [];
  const members = checks.result.items.filter((member) => member.status !== 'unavailable');
  const healthLabel = nativeHealthWhenRead(health.value, readTimes.length ? Math.min(...readTimes) : undefined);
  return (
    <>
      <Item
        testID={`${props.testID}.health`}
        title={t('projects.deployments.healthTitle')}
        subtitle={causeTitle}
        rightElement={<CorePluginUiPresentationScope>
          <Status tone={health.tone ?? 'neutral'} label={healthLabel} presentation="inline"
            indicator={health.tone !== undefined} />
        </CorePluginUiPresentationScope>}
        mode="info"
      />
      {members.map((member) => {
        const affected = interruptions.filter(interruption => interruption.machineId === member.machineId
          && interruption.installationId === member.installationId);
        const backingUp = affected.some(interruption => interruption.operation === 'backup'
          && member.services.some(service => interruption.serviceIds.includes(service.serviceId)));
        const reportable = member.services.filter(service => service.expectedDown !== 'stop'
          && !affected.some(interruption => interruption.serviceIds.includes(service.serviceId))
          && !isDeploymentServiceRunningWithoutCheckV1(service.state, service.reason));
        const passing = reportable.filter(service => service.observedAt !== null && service.state === 'up');
        const failing = reportable.filter(service => service.observedAt !== null
          && (service.state === 'down' || service.state === 'degraded'));
        const checkCount = passing.length + failing.length;
        // No service on this Machine declares a check: Health above already says so and where one is added, so there
        // is no row of checks to wait for or open (UI-FIDELITY-R4 R4-5).
        if (reportable.length === 0 && !backingUp) return null;
        const summary = failing.length > 0
          ? t('projects.deployments.checksFailing', { names: failing.map(service => service.name ?? service.serviceId).join(', ') })
          : backingUp ? t('projects.deployments.checksBackingUp')
          : member.status === 'ready' && passing.length > 0 && reportable.length === passing.length
            ? t('projects.deployments.checksAllPassing')
            : t('projects.deployments.checksWaiting');
        return (
          <Item
            key={`${member.machineId}:${member.installationId}`}
            testID={`${props.testID}.member.${member.machineId}`}
            title={checkCount > 0
              ? t('projects.deployments.checksServices', { count: checkCount })
              : t('projects.deployments.checksNoServices')}
            subtitle={t('projects.deployments.checksOnMachine', {
              summary: nativeHealthWhenRead(summary, member.finiteReadAtMs), machine: props.machineName(member.machineId),
            })}
            // The checks are the Machine's own services (lab r7 `Health checks` →): they are set up there.
            {...(props.onOpenMachineServices
              ? { showChevron: true, onPress: () => props.onOpenMachineServices!(member.machineId) }
              : { mode: 'info' as const })}
          />
        );
      })}
      {/* Before the first deploy nothing runs that could answer, so Health alone speaks; an unanswered read is a
          failure only once something is deployed (UI-FIDELITY-R5 D4). A platform has no computer whose services could
          still report, so Health alone speaks there too. */}
      {runtimeTargetLink?.activeDeploymentId && !(runtimeTargetLink.targetKind !== 'ownServer' && checks.result.status === 'empty') ? <DeploymentTabState
        result={checks.result}
        testID={props.testID}
        errorTitle={t('projects.deployments.checksErrorTitle')}
        emptyTitle={t('projects.deployments.checksNoServices')}
      /> : null}
    </>
  );
}

const NOTHING_OUTSIDE_BACKUP: DeploymentDataOutsideBackupV1 = Object.freeze({ databases: [], volumes: [] });

/** What the saved backups leave out; nothing until the Environment's own definition is read. */
function useDataOutsideBackup(content: SectionProps['detail']['content'], configuration: DeploymentBackupConfigurationV1 | null) {
  const [outside, setOutside] = React.useState(NOTHING_OUTSIDE_BACKUP);
  React.useEffect(() => {
    let live = true;
    setOutside(NOTHING_OUTSIDE_BACKUP);
    if (content && configuration) void readDeploymentDataOutsideBackupV1(content, configuration.sources)
      .then(value => { if (live) setOutside(value); });
    return () => { live = false; };
  }, [content, configuration]);
  return outside;
}

/**
 * Saved backup configuration, with explicit run and integrity verification Actions. Historical status is
 * not inferred from configuration or from a successful integrity check.
 */
function BackupRows(props: SectionProps) {
  const { theme } = useUnistyles();
  const backups = useDeploymentEnvironmentBackups(props.controller, props.detail.environment.id, props.demand);
  const backup = backups.result.items[0];
  const { manage: manager, deploy: canDeploy } = props.detail.environment.capabilities;
  const { lifetime } = props;
  const projectSourceId = props.detail.environment.projectSourceId;
  const backupActions = React.useMemo(() => (manager || canDeploy) && lifetime && props.review
    ? createDeploymentActions(lifetime, projectSourceId) : null, [manager, canDeploy, lifetime, props.review, projectSourceId]);
  const actions = manager ? backupActions : null;
  const editing = manager ? props.editing ?? null : null;
  const configured = backup && !('notNeeded' in backup) ? backup : null;
  const managedLinkId = configured ? readDeploymentBackupManagedTargetLinkIdV1(configured.sources) : undefined;
  const databases = props.onOpenDatabase && !managedLinkId
    ? props.detail.content?.template?.data?.filter(data => props.deployedServices?.includes(data.service) !== false) ?? [] : [];
  const presented = props.demand.mounted && props.demand.visible && props.demand.focused;
  // The page's read leaves a linked database's own content closed; its name is in there, so this section opens it.
  const dataLinks = React.useMemo(() => props.detail.targetLinks.filter(row => row.targetLink.role === 'data'), [props.detail.targetLinks]);
  const { choices: openedLinks } = useDeploymentTargetLinkChoices({ lifetime: lifetime ?? null,
    environmentId: props.detail.environment.id, targets: dataLinks, presented });
  const detail = React.useMemo(() => {
    const opened = new Map(openedLinks.rows.map(row => [row.targetLink.id, row.content]));
    return opened.size === 0 ? props.detail : { ...props.detail, targetLinks: props.detail.targetLinks.map(row => {
      const content = row.content ?? opened.get(row.targetLink.id);
      return content ? { ...row, content } : row;
    }) };
  }, [openedLinks.rows, props.detail]);
  // A backup only ever copies a linked PostgreSQL database, so the way to its page does not wait for its content.
  const managedLink = detail.targetLinks.find(row => row.targetLink.id === managedLinkId && isManagedPostgresqlDataLinkV1(row, 'postgres'));
  const copied = (service: string) => configured?.sources.some(source => source.service === service) ?? false;
  // A Database page holds only its own copies: other data's have no home but here.
  const operationsHere = !managedLinkId && (databases.length === 0
    || configured?.sources.some(source => !databases.some(data => data.service === source.service)) === true);
  const outside = useDataOutsideBackup(props.detail.content, managedLinkId ? null : configured);
  const backupTarget = configured ? deploymentBackupTargetOperands(props.detail, configured) : null;
  const factsInput = operationsHere ? backupTarget : null;
  const backupFacts = useDeploymentBackupFacts(backupActions, factsInput, presented);
  // Without a Database page these operations have no other home; one controller serves the action and the list.
  const backupOperations = useDeploymentBackupOperations({ detail: props.detail, configuration: configured,
    actions: canDeploy ? backupActions : null, review: props.review ?? null, onSettled: backupFacts.reload });
  const attention = deploymentBackupAttention(backupFacts.facts);
  const { onRestore } = props;
  // Restore opens with the last backup named below, not with an empty list until the repository answers.
  const openRestore = onRestore ? () => onRestore(attention.lastGood) : null;
  const retentionChange = useDeploymentChangePress(editing?.review ?? null, noop);
  const [retentionResult, setRetentionResult] = React.useState<DeploymentBackupConfigureResultV1 | null>(null);
  const saveRetention = React.useMemo(() => editing && configured && actions
    ? async (retention: DeploymentBackupConfigurationV1['retention']) => {
      let configuredResult = false;
      await retentionChange.press(async () => {
        const result = await actions.configureBackup(props.detail.environment, { intent: 'save',
          configuration: { ...configured, retention } });
        setRetentionResult(result);
        configuredResult = result.kind === 'configured';
        if (result.kind === 'configured') editing.onChanged();
        return { ok: true };
      });
      return configuredResult;
    } : null, [actions, configured, editing, retentionChange.press, props.detail.environment]);
  const setupProps = editing && actions && lifetime ? {
    detail, serverId: editing.serverId, testID: props.testID, review: editing.review,
    onChanged: editing.onChanged, machineName: props.machineName, onAddDatabase: props.onAddDatabase,
    lifetime, actions: { configureBackup: actions.configureBackup,
      addBackupSchedule: actions.addBackupSchedule,
      prepareConfigurationDefaults: editing.actions.prepareConfigurationDefaults ?? actions.prepareConfigurationDefaults } } : null;
  const setup = setupProps ? <DeploymentBackupSetup {...setupProps} /> : null;
  // Owner 2026-11-17: where a Database page exists it owns the backup operations (back up, restore, drill, saved
  // copies) and history (P9); this section keeps the configuration and links there. Without one, the operations have
  // no other home and stay here.
  // Read top-down: what is copied, where, when and for how long, then (here only) the copies and what you do with them.
  const configSection = (children: React.ReactNode, restore = false) => (
    <ItemGroup
      testID={props.testID}
      title={t('projects.deployments.sectionBackups')}
      description={t('projects.deployments.sectionBackupsDescription')}
      action={restore && operationsHere && (props.onRestore || backupOperations.run) ? (
        <DeploymentBackupSectionActions operations={backupOperations} onRestore={openRestore}
          more={NO_MORE_BACKUP_ACTIONS} testID={`${props.testID}.operations`} />
      ) : undefined}
    >
      {children}
    </ItemGroup>
  );
  if (!backup && backups.result.status === 'empty' && setup) return configSection(setup);
  if (!backup || backups.result.status !== 'ready') {
    return configSection(
      <DeploymentTabState
        result={backups.result}
        testID={props.testID}
        errorTitle={t('projects.deployments.backupsErrorTitle')}
        emptyTitle={t('projects.deployments.settingsSections.backupNotSetUpBody')}
      />,
    );
  }
  if ('notNeeded' in backup) return configSection(<>
    <Item testID={`${props.testID}.notNeeded`} title={t('projects.deployments.backupNotNeededTitle')}
      subtitle={t('projects.deployments.backupNotNeededBody', { name: props.detail.content?.name ?? props.detail.environment.id })} mode="info" />
    {setup}
  </>);

  const { controllerMachineId } = props.detail.environment;
  const controllerMachineName = controllerMachineId === null ? null : props.machineName(controllerMachineId);
  const pausedServices = [...new Set(backup.sources.flatMap(source => source.kind === 'volume' ? [source.service] : []))].join(', ');
  return configSection(<>
      {/* What is copied, then where it goes, when, and how long copies stay. */}
      <Item
        testID={`${props.testID}.sources`}
        title={t('projects.deployments.backupSources')}
        subtitle={[backup.sources.map((source) => backupSourceTitle(source, detail.targetLinks)).join(', '),
        // The nightly backup does this too, so it is said where backups are read, not only while setting them up.
        ...(pausedServices ? [t('projects.deployments.backupPausesService', { services: pausedServices })] : [])].join(' · ')}
        mode="info"
      />
      {outside.databases.length + outside.volumes.length > 0 ? <DeploymentBackupMissingDataRow testID={`${props.testID}.missing`}
        detail={props.detail} configuration={backup} title={t('projects.deployments.notBackedUp')}
        subtitle={[...outside.databases.map(createDeploymentDumpBackupSourceV1),
          ...outside.volumes.map(row => ({ kind: 'volume' as const, sourceId: row.volume, ...row, consistency: 'stopDuringCopy' as const }))]
          .map(source => backupSourceTitle(source)).join(', ')}
        add={outside.databases} setup={setupProps} /> : null}
      <DeploymentBackupDestinationRow detail={props.detail} configuration={backup} actions={actions}
        lifetime={props.lifetime ?? undefined} testID={props.testID} machineName={props.machineName}
        onOpenRecovery={props.review?.openRecovery} setup={setupProps} />
      {actions ? <DeploymentVaultPhraseRow configuration={backup} machineId={backupTarget?.machineId}
        machineName={backupTarget ? props.machineName(backupTarget.machineId) : ''} lifetime={props.lifetime}
        facts={backupFacts.facts} presented={presented} testID={props.testID} /> : null}
      <DeploymentBackupCredentialRows
        detail={props.detail} configuration={backup} lifetime={actions ? props.lifetime ?? null : null}
        actions={actions} review={props.review ?? null} onChanged={editing?.onChanged ?? noop}
        controllerMachineName={controllerMachineName} testID={props.testID}
      />
      {!managedLinkId ? <DeploymentBackupScheduleRow detail={props.detail} actions={actions} testID={props.testID}
        onDrill={operationsHere && deploymentCopyLatestBackupServices(props.detail).length ? props.onCopyLatestBackup : null} presented={presented} /> : null}
      <DeploymentBackupRetentionRows
        key={`${backup.configRevision}:${props.detail.environment.revision}`}
        detail={props.detail} configuration={backup} label={retentionLabel(backup.retention)}
        onSave={saveRetention} actions={actions} review={props.review ?? null}
        machineName={props.machineName} prune={operationsHere} testID={props.testID}
      />
      <DeploymentBackupConfigurationResult result={retentionResult}
        machine={controllerMachineName ?? t('projects.deployments.aMachine')} testID={`${props.testID}.retention`} />
      {retentionChange.outcome && editing ? (
        <DeployOutcomeBanner
          controller={retentionChange.banner}
          machine={controllerMachineName}
          copy="setting"
        />
      ) : null}
      {databases.filter(data => copied(data.service)).map(data => (
        <Item key={data.service} testID={`${props.testID}.database.${data.service}`} title={databaseEngineTitle(data)}
          subtitle={t('projects.deployments.databaseBackupsDescription')} onPress={() => props.onOpenDatabase?.(data.service)} />
      ))}
      {managedLink && props.onOpenDatabase ? <Item testID={`${props.testID}.database.${managedLink.targetLink.id}`}
        title={managedDatabaseTitle(managedLink.content)}
        subtitle={t('projects.deployments.databaseBackupsDescription')} onPress={() => props.onOpenDatabase?.(managedLink.targetLink.id)} /> : null}
      {/* The owner-approved missed/failed notice: an overdue unstarted run first, then a latest backup that failed. */}
      {operationsHere ? <Item
        testID={`${props.testID}.status`}
        title={t('projects.deployments.databaseLastBackup')}
        detail={backupFacts.facts?.status === 'ready'
          ? attention.lastGood ? formatAsOfTime(attention.lastGood.completedAt) : t('projects.deployments.databaseNoBackupYet')
          : undefined}
        subtitle={attention.missed
          ? `${t('projects.deployments.databaseStatusMissed')} · ${t('projects.deployments.databaseMissedBody', { time: formatAsOfTime(attention.missed.dueAt) })}`
          : attention.failed
            ? `${t('projects.deployments.databaseStatusFailed')} · ${formatAsOfTime(attention.failed.completedAt)}`
            : attention.incomplete?.missingServices ? `${t('projects.deployments.notBackedUp')}: ${attention.incomplete.missingServices.join(', ')}`
            : backupFacts.facts === null ? t('projects.deployments.backupStatusUnavailable') : undefined}
        subtitleLeading={attention.missed || attention.failed || attention.incomplete ? (
          <StatusDot size={6} color={attention.missed || !attention.failed ? theme.colors.state.warning.foreground : theme.colors.state.danger.foreground} />
        ) : undefined}
        mode="info"
      /> : null}
      {operationsHere && backupActions ? (
        <DeploymentBackupControls operations={backupOperations} facts={backupFacts.facts}
          setup={setupProps ? { props: setupProps, configuration: backup } : null}
          machineName={props.machineName} testID={props.testID} />
      ) : null}
      {/* The copy the serving deploy kept before its migration is one of the saved copies; Restore above opens it. */}
      {operationsHere && props.onRestore && props.retainedBackup ? (
        <Item
          testID={`${props.testID}.restore`}
          title={props.retainedBackup.versionLabel
            ? t('projects.deployments.restoreBackupBefore', { version: props.retainedBackup.versionLabel,
              time: formatAsOfTime(props.retainedBackup.takenAtMs) })
            : t('projects.deployments.restoreBackupTaken', { time: formatAsOfTime(props.retainedBackup.takenAtMs) })}
          mode="info"
        />
      ) : null}
    </>, true);
}

function retentionLabel(retention: DeploymentBackupConfigurationV1['retention']): string {
  if (retention.kind === 'keepEverything') return t('projects.deployments.backupKeepEverything');
  return [
    retention.last !== undefined ? t('projects.deployments.backupKeepLast', { count: retention.last }) : null,
    retention.daily !== undefined ? t('projects.deployments.backupKeepDaily', { count: retention.daily }) : null,
    retention.weekly !== undefined ? t('projects.deployments.backupKeepWeekly', { count: retention.weekly }) : null,
    retention.monthly !== undefined ? t('projects.deployments.backupKeepMonthly', { count: retention.monthly }) : null,
  ].filter((part): part is string => part !== null).join(' · ');
}

/** A preview Environment names the pull request it serves and the template it was made from. */
function PreviewOfRow(props: SectionProps) {
  const { content, environment } = props.detail;
  const pullRequestNumber = content?.previewProvenance?.pullRequestNumber;
  const template = environment.previewTemplateEnvironmentId
    ? props.environmentTitle(environment.previewTemplateEnvironmentId)
    : null;
  return (
    <Item
      testID={`${props.testID}.of`}
      title={pullRequestNumber !== undefined
        ? t('projects.deployments.previewOf', { pullRequest: String(pullRequestNumber) })
        : t('projects.deployments.sectionPreviews')}
      subtitle={template
        ? t('projects.deployments.previewMadeFrom', { name: template })
        : t('projects.deployments.previewMadeFromTemplate')}
      mode="info"
    />
  );
}

function TemplatePreviewRow(props: Readonly<{
  row: ReturnType<typeof useDeploymentEnvironmentRowParts>[number];
  testID: string;
  onPress: () => void;
}>) {
  const { row } = props;
  return <Item testID={props.testID} title={row.title} subtitle={row.subtitle} subtitleLeading={row.subtitleLeading}
    detail={useRelativeTime(row.changedAtMs)} onPress={props.onPress} />;
}

/**
 * The previews made from this Environment (P44's exact template children), one page at a time: each says its
 * pull request by its name, the latest attempt's trouble or where it runs, and how long ago it changed — the
 * same row parts as the Environments rail. Paging moves only when the person asks.
 */
function TemplatePreviewRows(
  props: Readonly<{
    lifetime: ServerAccountScopeLifetime;
    demand: DeploymentReadDemandV1;
    environmentId: string;
    testID: string;
  }>,
) {
  // The read keys its lease by the template id, so an inline query keeps the same page.
  const previews = useDeploymentEnvironmentPreviews(props.lifetime, props.demand, {
    previewTemplateEnvironmentId: props.environmentId,
  });
  const rows = useDeploymentEnvironmentRowParts(previews.result.items, props.testID, props.lifetime);
  const router = useRouter();
  return (
    <>
      {rows.map((row) => (
        <TemplatePreviewRow
          key={row.environmentId}
          testID={`${props.testID}.${row.environmentId}`}
          row={row}
          onPress={() => router.push(deploymentEnvironmentRoute({
            serverId: props.lifetime.scope.serverId, projectSourceId: row.projectSourceId, environmentId: row.environmentId,
          }))}
        />
      ))}
      <DeploymentTabState
        result={previews.result}
        testID={props.testID}
        errorTitle={t('projects.deployments.previewsErrorTitle')}
        emptyTitle={t('projects.deployments.previewsEmpty')}
      />
      {previews.hasPreviousPage || previews.hasNextPage ? (
        <View style={styles.paging}>
          {previews.hasPreviousPage ? (
            <SectionActionButton
              testID={`${props.testID}.previous`}
              title={t('projects.deployments.pagePrevious')}
              icon="caret-left"
              onPress={previews.previousPage}
            />
          ) : null}
          {previews.hasNextPage ? (
            <SectionActionButton
              testID={`${props.testID}.next`}
              title={t('projects.deployments.pageNext')}
              icon="caret-right"
              onPress={() => previews.nextPage()}
            />
          ) : null}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  paging: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: theme.space.s8,
    paddingVertical: theme.space.s8,
  },
}));
