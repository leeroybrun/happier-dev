import * as React from 'react';
import { readPlatformResourceName, type DeploymentEnvironmentReadDetailV1 } from '@happier-dev/deployments';
import { DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1 } from '@happier-dev/deployment-protocol/v1';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import {
  DEPLOYMENT_ACTION_IDS_V1,
  DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1,
  DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1,
  deploymentOperationForRootActionV1,
} from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { chooseEnvironmentDeployersV1, environmentDeployersShareIdV1 } from '@happier-dev/protocol/deployments/deploymentEnvironmentDeployerV1';
import { EMPTY_ITEM_SHARE_AUDIENCE_V1 } from '@happier-dev/protocol/teams/itemShareRecordV1';
import type { PrincipalRefV1 } from '@happier-dev/protocol/teams/principal';
import type { MachineAuthorityPresentationV1 } from '@happier-dev/protocol/machines/machineAuthorityV1';

import { useRouter } from '@/components/appShell/workspace/destinationRoute';
import { useMachineAuthority } from '@/components/machines/security/useMachineAuthority';
import { useServerScopedMachine } from '@/sync/store/hooks';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { isMachineOnline } from '@/utils/sessions/machineUtils';
import { machinePageHref } from '@/components/machines/page/machinePageHref';
import { ActionApprovalLooseningNotice } from '@/components/settings/actions/ActionApprovalLooseningNotice';
import { AttentionBanner } from '@/components/ui/lists/AttentionBanner';
import { ActionScopedApprovalRow, type ActionScopedApprovalMode } from '@/components/settings/actions/ActionScopedApprovalRow';
import { normalizeActionsSettings } from '@/components/settings/actions/normalizeActionsSettings';
import { resolveActionSettingsTargetControlState } from '@/components/settings/actions/resolveActionSettingsControlState';
import { executeActionPolicyWrite } from '@/components/settings/actions/useActionPolicyWriter';
import { useMountedActionExecution } from '@/components/approvals/useMountedActionExecution';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { isItemShareRecorded } from '@/sync/ops/teams/shareRecordTransport';
import { useScopedAccountSettingsValues } from '@/sync/store/settingsReadHooks';
import { selectActiveServerAccountScopeForServer } from '@/sync/domains/scope/activeServerAccountScope';
import type { ServerAccountScope, ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { useProjectSource } from '@/components/projects/sources/useProjectSources';
import { showDocumentShareSheet } from '@/components/sharing/documents/showDocumentShareSheet';
import { resolvePressTriggerAnchor } from '@/components/ui/popover/resolvePointerMenuAnchor';
import { useAccountSettingsScope } from '@/sync/store/settingsWriters';
import { t } from '@/text';

import { databaseEngineTitle } from './databasePresentation';
import { DeploymentDeployerFields } from './DeploymentDeployerFields';
import { ENVIRONMENT_APPROVAL_AUDIENCE, environmentApprovalScopes } from './environmentAgentApproval';
import { DeploymentPlatformAccess } from './DeploymentPlatformAccess';
import { useDeploymentPlatformTargetTitles } from './DeploymentPlatformTargetSheet';
import { useDeploymentAccountSetting } from './useDeploymentAccountDefaults';
import { useDeploymentTargetLinkChoices } from './useDeploymentTargetLinkChoices';
import { useDeploymentChangePress } from './deploymentActionOutcome';
import { DeployOutcomeBanner } from './DeploymentEnvironmentDetail';
import type { DeploymentEnvironmentEditing } from './DeploymentEnvironmentSettingsPanel';

type DeployerMode = DeploymentEnvironmentReadDetailV1['environment']['deployerMode'];
type Principal = PrincipalRefV1;
const noop = () => {};
const NO_PRINCIPALS: readonly Principal[] = Object.freeze([]);
const AUDIENCE = ENVIRONMENT_APPROVAL_AUDIENCE;
/**
 * The operations an Environment's approvals are set for: its root operations (deploy, promote, roll back, tear
 * down), as the deployment Action owner classifies them, then changing its settings and its bindings.
 */
export const ENVIRONMENT_APPROVAL_ACTION_IDS: readonly ActionId[] = Object.freeze([
  ...DEPLOYMENT_ACTION_IDS_V1.filter(id => deploymentOperationForRootActionV1(id) !== undefined),
  DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1,
  DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1,
]);

/**
 * Environment → Permissions (DEPLOY-COMPOSE P7, lab d2 `access`): who may deploy, whether agents ask first for
 * each operation here, and where its jobs and alerts run. The controller is edited only in Settings → Controller;
 * its row links there (P40-R54).
 */
export const DeploymentPermissionsPanel = React.memo(
  function DeploymentPermissionsPanel(
    props: Readonly<{
      detail: DeploymentEnvironmentReadDetailV1;
      lifetime?: ServerAccountScopeLifetime | null;
      machineName: (machineId: string) => string;
      /** The Action owner's manager edits; absent where this viewer cannot change who may deploy. */
      editing?: DeploymentEnvironmentEditing | null;
    }>,
  ) {
    const { environment } = props.detail;
    const { controllerMachineId } = environment;
    const controller = controllerMachineId === null ? null : {
      id: controllerMachineId, name: props.machineName(controllerMachineId),
    };
    const editing = environment.capabilities.manage ? props.editing ?? null : null;
    const change = useDeploymentChangePress(editing?.review ?? null, editing?.onChanged ?? noop);
    const settingsScope = useAccountSettingsScope();
    const accountScope = props.lifetime?.scope ?? settingsScope;
    const linkShareScope = selectActiveServerAccountScopeForServer(props.lifetime?.scope ?? null, environment.serverId)
      ?? selectActiveServerAccountScopeForServer(settingsScope, environment.serverId);
    const source = useProjectSource(props.lifetime ?? null, environment.projectSourceId).source?.source ?? null;
    // Picking "Chosen people" before anyone is chosen opens the list locally; the first pick saves both.
    const [choosing, setChoosing] = React.useState(false);
    const mode: DeployerMode = choosing ? 'chosen' : environment.deployerMode;
    const principals = environment.deployerPrincipals ?? NO_PRINCIPALS;
    const chooseMode = async (deployerMode: DeployerMode) => {
      if (!editing) return;
      if (deployerMode === mode) {
        // The same choice is saved once more only while the owner's own record says something else: without it, chosen people can't deploy an encrypted
        // Environment, and people the owner took out on a device without keys would stay recorded.
        if (choosing || deployerMode === 'chosen' && principals.length === 0
          || environment.owner.kind !== 'account' || !accountScope
          || await isItemShareRecorded(accountScope, 'artifact', environmentDeployersShareIdV1(environment.id),
            chooseEnvironmentDeployersV1(EMPTY_ITEM_SHARE_AUDIENCE_V1, { deployerMode, deployerPrincipals: principals }))) return;
      } else if (deployerMode === 'chosen' && principals.length === 0) {
        setChoosing(true);
        return;
      }
      setChoosing(false);
      await change.press(() => editing.actions.updateEnvironment(environment, deployerMode === 'chosen'
        ? { deployerMode, deployerPrincipals: [...principals] } : { deployerMode }));
    };
    const writePrincipals = (next: readonly Principal[]) => {
      void change.press(() => editing!.actions.updateEnvironment(environment, {
        deployerMode: 'chosen', deployerPrincipals: [...next],
      })).then((ok) => { if (ok) setChoosing(false); });
    };
    return (
      <>
        {change.outcome && editing ? (
          <DeployOutcomeBanner
            controller={change.banner}
            machine={controller?.name ?? null}
            copy="setting"
          />
        ) : null}
        {controller ? (
          <EnvironmentAgentPowerNotice machineId={controller.id} serverId={environment.serverId} machine={controller.name} />
        ) : null}
        <ItemGroup
          testID="project-deployments.environment.permissions"
          title={t('projects.deployments.whoMayDeploy')}
          description={t('projects.deployments.whoMayDeployDescription')}
        >
          <DeploymentDeployerFields
            mode={mode}
            principals={choosing ? NO_PRINCIPALS : principals}
            scope={accountScope}
            lifetime={props.lifetime ?? null}
            source={source}
            owner={environment.owner}
            editable={editing !== null}
            disabled={change.running}
            onModeChange={(deployerMode) => { void chooseMode(deployerMode); }}
            onChangePrincipals={writePrincipals}
          />
          {/* dPerm KEEP: what you can do here closes the deployer sheet ("You · Can manage"). */}
          <Item
            testID="project-deployments.environment.permissions.role"
            title={t('projects.deployments.yourAccess')}
            detail={roleLabel(environment.capabilities.role)}
            mode="info"
          />
        </ItemGroup>
        <DeploymentPlatformAccess detail={props.detail} scope={accountScope} lifetime={props.lifetime ?? null}
          withdrawBrokerGrant={editing?.actions.withdrawBrokerGrant ?? null} />
        <DeploymentTargetLinkSharing detail={props.detail} scope={linkShareScope} lifetime={props.lifetime ?? null} machineName={props.machineName} />
        <EnvironmentApprovals environment={environment} environmentName={props.detail.content?.name ?? environment.id}
          accountScope={accountScope} accountLifetime={props.lifetime ?? undefined} />
      </>
    );
  },
);

/**
 * Lab d2 `access` (P40-R33): when agents on the controller Machine hold administrator power, Permissions says so first,
 * from the Machine's one authority presentation (pushed fields, no read of its own). Healthy and unknown stay quiet.
 */
const readMachineOnline = (machine: Machine | null) => (machine ? isMachineOnline(machine) : null);

function EnvironmentAgentPowerNotice(props: Readonly<{ machineId: string; serverId: string; machine: string }>) {
  const router = useRouter();
  // Its power is a current fact only while the Machine is online, as on its own Security tab.
  const online = useServerScopedMachine(props.serverId, props.machineId, readMachineOnline);
  const authority = useMachineAuthority({ machineId: props.machineId, serverId: props.serverId,
    freshness: online === true ? 'current' : 'stale' });
  return <EnvironmentAgentPowerNoticeView authority={authority} machine={props.machine}
    onTurnOn={() => router.push(machinePageHref({ door: 'rail',
      target: { machineId: props.machineId, serverId: props.serverId }, tab: { id: 'security' } }) as never)} />;
}

/** The notice from the Machine's authority presentation; the Machine's Security tab owns the reviewed change. */
export function EnvironmentAgentPowerNoticeView(props: Readonly<{
  authority: Pick<MachineAuthorityPresentationV1, 'agentHostAuthority' | 'separateUsers'>;
  machine: string;
  onTurnOn: () => void;
}>) {
  if (props.authority.agentHostAuthority !== 'administrator') return null;
  const availability = props.authority.separateUsers.availability.kind;
  return (
    <AttentionBanner
      testID="project-deployments.environment.permissions.agentPower"
      tone="warning"
      title={t('projects.deployments.overviewStatus.agentPowerTitle', { machine: props.machine })}
      description={t('projects.deployments.overviewStatus.agentPowerBody', { machine: props.machine })}
      {...(availability === 'can_turn_on' || availability === 'repairable' ? { action: {
        label: t('projects.deployments.overviewStatus.agentPowerAction'),
        testID: 'project-deployments.environment.permissions.agentPower.turnOn',
        onPress: props.onTurnOn,
      } } : {})}
    />
  );
}

/**
 * Approvals (P7 §2): one row per operation, Default | Ask first | Allowed for agents in this Environment, through the
 * shared scoped approval row and `actions.policy.set`. Approvals are each person's own Account preference, so the
 * description says a deployer can change theirs; an Allowed permission change reads the one shared warning (R23).
 */
function EnvironmentApprovals(props: Readonly<{
  environment: DeploymentEnvironmentReadDetailV1['environment'];
  environmentName: string;
  accountScope: ServerAccountScope | null;
  accountLifetime?: ServerAccountScopeLifetime;
}>) {
  // A Home this device has not opened yet holds no settings here: its Account's own reader answers, and until it does
  // no row claims a choice.
  const { settings: accountSettings } = useScopedAccountSettingsValues(props.accountScope, ['actionsSettingsV1'], { requireAccepted: true });
  const read = useDeploymentAccountSetting(accountSettings === null ? props.accountLifetime ?? null : null, 'actionsSettingsV1');
  const rawSettings = accountSettings?.actionsSettingsV1 ?? read.value;
  const settings = React.useMemo(() => normalizeActionsSettings(rawSettings), [rawSettings]);
  const known = rawSettings !== null;
  const { execute } = useMountedActionExecution(props.accountScope, { accountLifetime: props.accountLifetime });
  const { scope, approvalScope, admitted } = React.useMemo(() => environmentApprovalScopes(props.environment), [props.environment]);
  const prefix = 'project-deployments.environment.permissions.approvals';
  const rows = React.useMemo(() => ENVIRONMENT_APPROVAL_ACTION_IDS.map((actionId) => {
    const state = resolveActionSettingsTargetControlState({ settings, scope, approvalScope, actionId, targetId: AUDIENCE });
    const value: ActionScopedApprovalMode = state.kind === 'approval' && (state.value === 'ask_first' || state.value === 'allowed')
      ? state.value : 'default';
    return {
      actionId,
      label: approvalLabel(actionId),
      value,
      // An Action that always asks (irreversible) has no choice to offer here.
      fixed: !admitted || state.kind === 'approval' && !state.approvalWaivable,
      notice: state.kind === 'approval' && value === 'allowed' ? state.approvalLooseningNotice : undefined,
    };
  }), [scope, settings, approvalScope, admitted]);
  return (
    <ItemGroup
      testID={prefix}
      title={t('projects.deployments.editors.approvalsTitle')}
      description={props.environment.purpose === 'preview' ? t('projects.deployments.settingsSections.previewEditor.inherited')
        : t('projects.deployments.editors.approvalsDescription')}
    >
      {known ? null : read.error ? (
        <SurfaceStateCard testID={`${prefix}.unavailable`} size="line" kind="unavailable" title={t('common.requestFailed')}
          action={{ label: t('common.retry'), onPress: read.retry }} />
      ) : <SurfaceStateCard testID={`${prefix}.loading`} size="line" kind="loading" title={t('common.loading')} />}
      {known && rows.map(row => row.notice ? (
        <ActionApprovalLooseningNotice
          key={`${row.actionId}:loosening`}
          testID={`${prefix}.${row.actionId}.loosening`}
          notice={row.notice}
          description={t('projects.deployments.editors.approvalsLoosening', { environment: props.environmentName })}
        />
      ) : null)}
      {known && rows.map(row => (
        <ActionScopedApprovalRow
          key={row.actionId}
          testIDPrefix={`${prefix}.${row.actionId}`}
          title={row.label.title}
          subtitle={row.label.hint}
          value={row.fixed ? 'ask_first' : row.value}
          disabled={row.fixed}
          onChange={(mode) => { void executeActionPolicyWrite(execute, { actionId: row.actionId, audience: AUDIENCE, scope, mode }); }}
        />
      ))}
    </ItemGroup>
  );
}

/**
 * What each approval row is about, in the person's words with its consequence (lab d2 `access`): the root
 * operation the deployment Action owner classifies, then editing settings and variables.
 */
function approvalLabel(actionId: ActionId): Readonly<{ title: string; hint: string }> {
  switch (deploymentOperationForRootActionV1(actionId)) {
    case 'deploy': return { title: t('projects.deployments.editors.approveDeploy'), hint: t('projects.deployments.editors.approveDeployHint') };
    case 'rollback': return { title: t('projects.deployments.editors.approveRollback'), hint: t('projects.deployments.editors.approveRollbackHint') };
    case 'promote': return { title: t('projects.deployments.editors.approvePromote'), hint: t('projects.deployments.editors.approvePromoteHint') };
    case 'teardown': return { title: t('projects.deployments.editors.approveTeardown'), hint: t('projects.deployments.editors.approveTeardownHint') };
    case undefined: break;
  }
  return actionId === DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1
    ? { title: t('projects.deployments.editors.approveVariables'), hint: t('projects.deployments.editors.approveVariablesHint') }
    : { title: t('projects.deployments.editors.approveSettings'), hint: t('projects.deployments.editors.approveSettingsHint') };
}

function roleLabel(
  role: DeploymentEnvironmentReadDetailV1['environment']['capabilities']['role'],
): string {
  switch (role) {
    case 'reader':
      return t('projects.deployments.roleReader');
    case 'deployer':
      return t('projects.deployments.roleDeployer');
    case 'manager':
      return t('projects.deployments.roleManager');
  }
}

function targetLinkDisplayName(
  row: DeploymentEnvironmentReadDetailV1['targetLinks'][number],
  content: DeploymentEnvironmentReadDetailV1['targetLinks'][number]['content'],
  platformTitle: string | null,
  environmentName: string,
  machineName: (machineId: string) => string,
): string {
  const resource = readPlatformResourceName(content);
  if (resource) return resource;
  if (row.targetLink.role === 'data') {
    if (content?.data) return databaseEngineTitle(content.data);
    const providerResource = content?.providerIdentity?.providerResourceId?.trim();
    if (providerResource) return providerResource;
    if (platformTitle) return platformTitle;
    return row.targetLink.targetKind;
  }
  if (row.targetLink.source.kind === 'host' && row.targetLink.machines.length > 0) {
    return machineName(row.targetLink.machines[0]);
  }
  const providerResource = content?.providerIdentity?.providerResourceId?.trim();
  if (providerResource) return providerResource;
  return platformTitle ?? (environmentName || row.targetLink.targetKind);
}

/**
 * Target-link Artifact sharing: lets an Environment manager grant (for example, a Guest group View)
 * and revoke grants on each active Link's own Artifact through the shared DocumentShareSheet.
 */
function DeploymentTargetLinkSharing(props: Readonly<{
  detail: DeploymentEnvironmentReadDetailV1;
  scope: ServerAccountScope | null;
  lifetime: ServerAccountScopeLifetime | null;
  machineName: (machineId: string) => string;
}>) {
  const links = React.useMemo(
    () => props.detail.targetLinks.filter(
      (row) =>
        row.targetLink.state !== 'detached'
        && row.targetLink.detachedAtMs === undefined
        && row.targetLink.deletedAtMs === undefined
        && typeof row.targetLink.contentArtifactId === 'string'
        && row.targetLink.contentArtifactId.length > 0,
    ),
    [props.detail.targetLinks],
  );
  if (!props.detail.environment.capabilities.manage || !props.scope || links.length === 0) return null;
  return (
    <DeploymentTargetLinkSharingRows
      detail={props.detail}
      scope={props.scope}
      lifetime={props.lifetime}
      links={links}
      machineName={props.machineName}
    />
  );
}

function DeploymentTargetLinkSharingRows(props: Readonly<{
  detail: DeploymentEnvironmentReadDetailV1;
  scope: ServerAccountScope;
  lifetime: ServerAccountScopeLifetime | null;
  links: readonly DeploymentEnvironmentReadDetailV1['targetLinks'][number][];
  machineName: (machineId: string) => string;
}>) {
  const dataTargets = React.useMemo(
    () => props.links.filter((row) => row.targetLink.role === 'data'),
    [props.links],
  );
  const { choices } = useDeploymentTargetLinkChoices({
    lifetime: props.lifetime,
    environmentId: props.detail.environment.id,
    targets: dataTargets,
    presented: dataTargets.length > 0,
  });
  const openedById = React.useMemo(
    () => new Map(choices.rows.map((row) => [row.targetLink.id, row])),
    [choices.rows],
  );
  const anyPlugin = React.useMemo(
    () => props.links.some((row) => row.targetLink.source.kind === 'plugin'),
    [props.links],
  );
  const platformTitle = useDeploymentPlatformTargetTitles(props.lifetime, anyPlugin);
  const environmentName = props.detail.content?.name ?? props.detail.environment.id;
  const prefix = 'project-deployments.environment.permissions.targetLinks';
  const shareDescription = t('projects.deployments.targetLinkShareDescription');
  return (
    <ItemGroup testID={prefix} title={t('common.share')} description={shareDescription}>
      {props.links.map((row) => {
        const artifactId = row.targetLink.contentArtifactId;
        if (artifactId === null) return null;
        const content = row.content ?? openedById.get(row.targetLink.id)?.content;
        const targetPlatform = row.targetLink.source.kind === 'plugin' ? platformTitle(row.targetLink.source) : null;
        const name = targetLinkDisplayName(row, content, targetPlatform, environmentName, props.machineName);
        const kindLabel = row.targetLink.role === 'data'
          ? t('projects.deployments.services.columnDatabase')
          : row.targetLink.source.kind === 'host'
            ? t('projects.deployments.compose')
            : targetPlatform ?? t('projects.deployments.platformLink.platform');
        return (
          <Item
            key={row.targetLink.id}
            testID={`${prefix}.${row.targetLink.id}.share`}
            title={name}
            subtitle={kindLabel}
            detail={t('common.share')}
            onPress={(event) => {
              const anchor = resolvePressTriggerAnchor(event);
              showDocumentShareSheet({
                ...(anchor ? { anchor } : {}),
                artifactId,
                kind: DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1,
                name,
                kindLabel,
                description: shareDescription,
                ...(environmentName && environmentName !== name ? { subtitle: environmentName } : {}),
                scope: props.scope,
              });
            }}
          />
        );
      })}
    </ItemGroup>
  );
}
