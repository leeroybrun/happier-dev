import * as React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useUnistyles } from 'react-native-unistyles';
import { HappierRadioChoiceList, type HappierRadioChoiceOption } from '@happier-dev/plugin-ui/presentation';
import {
  buildDeploymentConnectWorkflowDefinition,
  deploymentRevisionLabelV1,
  type DeploymentConnectWorkflowInputV1,
  type DeploymentEnvironmentReadDetailV1,
  type DeploymentReadControllerV1,
} from '@happier-dev/deployments';
import type { DeploymentEnvironmentCollectionV1, EnvironmentVariableBindingInputV1 } from '@happier-dev/deployments/contracts/v1';
import { readMachineAdminAccessV1 } from '@happier-dev/protocol/machines/adminAccessV1';
import { MachinePrivateNetworkObservationV1Schema, type MachinePrivateNetworkObservationV1 } from '@happier-dev/protocol/plugins/contributions/accessProviders';
import { machinePageHref } from '@/components/machines/page/machinePageHref';
import { SETTINGS_ROUTES } from '@/components/settings/catalog/routes';
import { projectPluginUiTheme } from '@/components/plugins/surfaces/pluginUiThemeProjection';
import { FieldItem } from '@/components/ui/forms/FieldItem';
import { FieldTextInput } from '@/components/ui/forms/FieldTextInput';
import { ValueFieldSelect } from '@/components/ui/forms/ValueFieldSelect';
import { FieldLayout, FieldValue } from '@/components/ui/lists/FieldRow';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ListPresentationProvider } from '@/components/ui/lists/listPresentation';
import { TechnicalDetailsDisclosure, type TechnicalDetailsLine } from '@/components/ui/lists/TechnicalDetailsDisclosure';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { Text } from '@/components/ui/text/Text';
import { ModalCardFooterActions } from '@/modal/components/card/ModalCardFooterActions';
import { useModalCardChrome } from '@/modal/components/card/useModalCardChrome';
import type { CustomModalInjectedProps } from '@/modal/types';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { useShallow } from 'zustand/react/shallow';
import { useServerScopedMachine, useServerScopedMachineLabel } from '@/sync/store/hooks';
import { describeDeploymentDomainAdminAccessRefusal } from './deploymentPresentation';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { createWorkflowRunRoute } from '@/sync/domains/workflows/workflowRunRoute';
import { WorkflowStartRefusal } from '@/components/workflows/run/WorkflowStartRefusal';
import { useSavedSecretCatalogEntries } from '@/components/secrets/useSavedSecretCatalog';
import { useDeviceType } from '@/utils/platform/responsive';
import { t } from '@/text';
import { DeploymentEnvironmentChooser } from './DeploymentEnvironmentCollection';
import { useDeploymentEnvironmentRecord } from './useDeploymentReads';
import { useDeploymentWorkflow } from './useDeploymentWorkflow';
import { deploymentBindingSourceTitle } from './deploymentBindingSource';
import {
  buildPrivateServiceExportAuthoring,
  isPrivateServiceExport,
  privateServiceExportAuthoring,
  readPrivateServiceSharingScheme,
  type PrivateServiceExportReach,
} from './privateServiceExport';
import {
  privateServiceExportReachLabel,
  privateServiceExportUnavailableReason,
} from './DeploymentPrivateServiceExports';
import { deploymentSheetStyles } from './deploymentSheet';

const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HAPPIER_NETWORK = 'happierNetwork';
const DEMAND = Object.freeze({ mounted: true, visible: true, focused: true });
type SourceMachineConnectFacts = Readonly<{
  rawReachability: unknown;
  metadata: Machine['metadata'] | null;
  adminAccess: NonNullable<Machine['daemonState']>['adminAccess'] | null;
}>;
const readSourceMachineConnectFacts = (machine: Machine | null): SourceMachineConnectFacts => ({
  rawReachability: machine?.daemonState?.reachability,
  metadata: machine?.metadata ?? null,
  adminAccess: machine?.daemonState?.adminAccess ?? null,
});
type ConnectElevationRequirement = 'mode_none' | 'not_preauthorized' | null;
/** Consume the Machine-access owner's saved policy and pushed observation without a second authority check or RPC. */
const readSourceMachineElevationRequirement = (
  metadata: Machine['metadata'] | null,
  observation: NonNullable<Machine['daemonState']>['adminAccess'] | null,
): ConnectElevationRequirement => {
  if (!metadata) return null;
  const policy = readMachineAdminAccessV1(metadata);
  if (policy.status !== 'ready') return null;
  if (policy.policy.mode === 'none') return 'mode_none';
  if (policy.policy.mode === 'preauthorized') {
    if (
      observation
      && observation.daemonUid !== 0
      && observation.daemonIdentity !== 'root'
      && (observation.passwordlessSudoToRoot === 'denied' || observation.passwordlessSudoToRoot === 'unavailable')
    ) {
      return 'not_preauthorized';
    }
  }
  return null;
};
const networkReachId = (network: MachinePrivateNetworkObservationV1): string => `network:${network.networkIdentity}`;

type Detail = DeploymentEnvironmentReadDetailV1;
type TemplateData = NonNullable<NonNullable<NonNullable<Detail['content']>['template']>['data']>[number];
type ServiceExport = NonNullable<NonNullable<NonNullable<Detail['content']>['ownServer']>['serviceExports']>[number];

export type DeploymentDatabaseConnectSheetProps = Readonly<{
  controller: DeploymentReadControllerV1;
  source: Detail;
  data: TemplateData;
  lifetime: ServerAccountScopeLifetime;
  /** Opens this database Environment's Variables tab so the user can save a plain password as a Saved Secret. */
  onOpenVariables?: () => void;
  onOpenMachineSettings: () => void;
}>;

const ENGINE_DEFAULT_PORTS: Readonly<Record<TemplateData['engine'], number>> = {
  postgres: 5432,
  mysql: 3306,
  mariadb: 3306,
  mongo: 27017,
  redis: 6379,
  sqlite: 5432,
};

/**
 * One-review Cross-Machine Connect sheet (P45 R26):
 * composes data-side private export update (when unshared), consumer reference + separate credential bindings,
 * settled data deploy (with native private workload firewall settlement) and settled consumer deploy
 * through the canonical Workflow owner — never redirecting unshared databases to Settings.
 */
export function DeploymentDatabaseConnectSheet(props: DeploymentDatabaseConnectSheetProps & CustomModalInjectedProps) {
  const { controller, source, data, lifetime, onClose, setChrome } = props;
  const router = useRouter();
  const { theme } = useUnistyles();
  const pluginTheme = React.useMemo(() => projectPluginUiTheme(theme), [theme]);
  const phone = useDeviceType() === 'phone';
  const serverId = lifetime.scope.serverId;
  const sourceContent = source.content;
  const sourceMachineId = source.runtimeTargetLink?.machines[0] ?? null;
  const controllerMachineId = source.environment.controllerMachineId ?? sourceMachineId;
  const sourceMachineLabel = useServerScopedMachineLabel(serverId, sourceMachineId);

  const existingExports = React.useMemo<readonly ServiceExport[]>(
    () => (sourceContent?.ownServer?.serviceExports ?? []).filter(
      (entry) => entry.service === data.service && isPrivateServiceExport(entry),
    ),
    [sourceContent, data.service],
  );
  const directExport = React.useMemo<ServiceExport | null>(
    () => (sourceContent?.ownServer?.serviceExports ?? []).find(
      (entry) => entry.service === data.service && entry.key !== existingExports[0]?.key && isPrivateServiceExport(entry),
    ) ?? null,
    [sourceContent, data.service, existingExports],
  );
  const needsShare = existingExports.length === 0;
  const sharing = React.useMemo(
    () => privateServiceExportAuthoring(source, source.environment.capabilities.manage),
    [source],
  );
  const sharingBlocked = sharing.kind === 'unavailable' ? privateServiceExportUnavailableReason(sharing.reason) : null;
  const machineMissing = sharing.kind === 'unavailable' && sharing.reason === 'machineMissing';

  const selectSourceMachineConnectFacts = useShallow(readSourceMachineConnectFacts);
  const { rawReachability, metadata: sourceMetadata, adminAccess: sourceAdminAccess } =
    useServerScopedMachine(serverId, sourceMachineId, selectSourceMachineConnectFacts);
  const rawNetworks = rawReachability && typeof rawReachability === 'object'
    ? (rawReachability as { privateNetworks?: unknown }).privateNetworks
    : undefined;
  const sourceElevationRequirement = React.useMemo(
    () => readSourceMachineElevationRequirement(sourceMetadata, sourceAdminAccess),
    [sourceMetadata, sourceAdminAccess],
  );
  const networks = React.useMemo(() => !Array.isArray(rawNetworks) ? [] : rawNetworks.flatMap(value => {
    const parsed = MachinePrivateNetworkObservationV1Schema.safeParse(value);
    return parsed.success && parsed.data.state === 'ready' && parsed.data.networkIdentity && parsed.data.addresses.length > 0
      ? [parsed.data] : [];
  }), [rawNetworks]);

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [selectedTitle, setSelectedTitle] = React.useState<string | null>(null);
  const destinationRecord = useDeploymentEnvironmentRecord(controller, selectedId, DEMAND);
  const { snapshot: destinationSnapshot, refresh: refreshDestination } = destinationRecord;
  const destinationDetail = destinationSnapshot.status === 'ready' ? destinationSnapshot.value : null;
  const destinationReadFailed = destinationSnapshot.status === 'unavailable';

  const [exportKey, setExportKey] = React.useState<string>(existingExports[0]?.key ?? data.service);
  const [variable, setVariable] = React.useState('DATABASE_URL');
  const [reachId, setReachId] = React.useState<string>(HAPPIER_NETWORK);
  const [hostAddressOverride, setHostAddressOverride] = React.useState<string | null>(null);
  const [hostPort, setHostPort] = React.useState<string>(String(data.port ?? ENGINE_DEFAULT_PORTS[data.engine]));
  const [reviewing, setReviewing] = React.useState(false);
  const [starting, setStarting] = React.useState(false);

  const workflow = useDeploymentWorkflow(lifetime, source.environment.projectSourceId, `deployment-connect:${source.environment.id}`);

  const selectDestination = React.useCallback((row: DeploymentEnvironmentCollectionV1['items'][number]) => {
    setSelectedId(row.environment.id);
    setSelectedTitle(row.title);
  }, []);

  const selectedNetwork = networks.find((network) => networkReachId(network) === reachId);
  const happier = reachId === HAPPIER_NETWORK || !selectedNetwork;
  const hostAddress = selectedNetwork ? (hostAddressOverride ?? selectedNetwork.addresses[0] ?? null) : null;
  const containerPort = data.port ?? ENGINE_DEFAULT_PORTS[data.engine];
  const scheme = (sourceContent ? readPrivateServiceSharingScheme(sourceContent, data.service, containerPort, null) : null)
    ?? (data.engine === 'mariadb' ? 'mysql' : data.engine === 'mongo' ? 'mongodb' : data.engine);

  const reachOptions = React.useMemo<readonly HappierRadioChoiceOption<string>[]>(() => {
    const happierNetwork: HappierRadioChoiceOption<string> = {
      id: HAPPIER_NETWORK,
      title: t('projects.deployments.settingsSections.privateSharingHappierNetwork'),
      description: t('projects.deployments.settingsSections.privateSharingHappierNetworkBody'),
    };
    const joined: HappierRadioChoiceOption<string>[] = networks.map(network => ({
      id: networkReachId(network),
      title: network.displayName ?? network.networkIdentity!,
      description: t('projects.deployments.settingsSections.privateSharingJoinedNetworkBody'),
    }));
    return [happierNetwork, ...joined];
  }, [networks]);

  // Copy declared username/database (value or secret ref) and password (secret ref only).
  // A plain-value password is never copied or shown on review; Connect refuses until it is saved as a Saved Secret.
  const { credentialBindings, plainPasswordVariable } = React.useMemo<{
    credentialBindings: readonly EnvironmentVariableBindingInputV1[];
    plainPasswordVariable: string | null;
  }>(() => {
    if (!sourceContent) return { credentialBindings: [], plainPasswordVariable: null };
    const passwordName = data.variables?.password ?? null;
    const publicNames = new Set(
      [data.variables?.username, data.variables?.database].filter(
        (name): name is string => Boolean(name) && name !== passwordName,
      ),
    );
    const copied: EnvironmentVariableBindingInputV1[] = [];
    let plainPassword: string | null = null;
    for (const binding of sourceContent.bindings) {
      if (binding.purpose !== 'variable') continue;
      if (passwordName !== null && binding.name === passwordName) {
        if (binding.source.kind === 'secret') {
          copied.push({ purpose: 'variable', name: binding.name, phase: 'runtime', source: binding.source });
        } else if (binding.source.kind === 'value') {
          plainPassword = binding.name;
        }
      } else if (publicNames.has(binding.name) && (binding.source.kind === 'secret' || binding.source.kind === 'value')) {
        copied.push({ purpose: 'variable', name: binding.name, phase: 'runtime', source: binding.source });
      }
    }
    return { credentialBindings: copied, plainPasswordVariable: plainPassword };
  }, [sourceContent, data.variables]);

  const credentialRefs = credentialBindings.flatMap((binding) =>
    binding.source.kind === 'secret' ? [binding.source.ref] : [],
  );
  const secretCatalog = useSavedSecretCatalogEntries({
    scope: credentialRefs.length > 0 ? lifetime.scope : null,
    refs: credentialRefs,
  });
  const secretName = React.useCallback(
    (ref: string) => secretCatalog.find((entry) => entry.ref === ref)?.name ?? null,
    [secretCatalog],
  );

  const effectiveExportKey = needsShare ? data.service : exportKey;
  const destinationRevision = destinationDetail?.environment.revision ?? null;
  const destinationName = destinationDetail?.content?.name ?? selectedTitle ?? selectedId ?? '';
  const destinationMachineId = destinationDetail?.runtimeTargetLink?.machines[0] ?? null;
  const destinationMachineLabel = useServerScopedMachineLabel(serverId, destinationMachineId);

  const referenceBindings = React.useMemo<readonly EnvironmentVariableBindingInputV1[]>(() => {
    const copiedName = (name: string | undefined) => credentialBindings.some(binding => binding.name === name) ? name : undefined;
    const username = copiedName(data.variables?.username);
    const password = copiedName(data.variables?.password);
    const database = copiedName(data.variables?.database);
    const login = username || password || database ? {
      login: { ...(username ? { username } : {}), ...(password ? { password } : {}), ...(database ? { database } : {}) },
    } : {};
    const rows: EnvironmentVariableBindingInputV1[] = [{
      purpose: 'variable',
      name: variable,
      phase: 'runtime',
      source: { kind: 'reference', environmentId: source.environment.id, export: effectiveExportKey, via: 'auto', ...login },
    }];
    if (directExport && variable === 'DATABASE_URL') {
      rows.push({
        purpose: 'variable',
        name: 'DIRECT_URL',
        phase: 'runtime',
        source: { kind: 'reference', environmentId: source.environment.id, export: directExport.key, via: 'auto', ...login },
      });
    }
    return rows;
  }, [variable, source.environment.id, effectiveExportKey, directExport, credentialBindings, data.variables]);

  const consumerBindings = React.useMemo<readonly EnvironmentVariableBindingInputV1[]>(
    () => [...referenceBindings, ...credentialBindings],
    [referenceBindings, credentialBindings],
  );

  const parsedHostPort = Number(hostPort.trim());
  const selectedReach = React.useMemo<PrivateServiceExportReach | null>(() => {
    if (!needsShare || sharing.kind !== 'ready') return null;
    return happier
      ? { kind: 'happierNetwork' }
      : selectedNetwork?.networkIdentity && hostAddress
        ? { kind: 'privateNetwork', privateNetwork: selectedNetwork.networkIdentity, hostAddress }
        : null;
  }, [needsShare, sharing.kind, happier, selectedNetwork, hostAddress]);

  const privateShareAuthoring = React.useMemo(() => {
    if (!selectedReach || !sourceContent) return null;
    try {
      return buildPrivateServiceExportAuthoring(sourceContent, {
        key: data.service,
        service: data.service,
        containerPort,
        scheme,
        reach: selectedReach,
        ...(selectedReach.kind === 'privateNetwork' ? { hostPort: parsedHostPort } : {}),
      });
    } catch {
      return null;
    }
  }, [selectedReach, sourceContent, parsedHostPort, data.service, containerPort, scheme]);

  const privateSharePatch = privateShareAuthoring?.patch ?? null;
  const repositoryUpdate = privateShareAuthoring?.repositoryUpdate ?? null;

  const canShareOrShared = !needsShare || privateShareAuthoring !== null;
  const canReview = selectedId !== null
    && destinationRevision !== null
    && VARIABLE_NAME.test(variable)
    && canShareOrShared
    && plainPasswordVariable === null
    && controllerMachineId !== null;
  const busy = starting || workflow.pending;

  const buildInput = React.useCallback((): Omit<DeploymentConnectWorkflowInputV1, 'requestId'> | null => {
    if (!selectedId || destinationRevision === null || plainPasswordVariable !== null) return null;
    const sourceContentId = source.environment.contentArtifactId;
    if (privateSharePatch && sourceContentId === null) return null;
    const dataTargetLinkId = source.runtimeTargetLink?.id;
    const consumerTargetLinkId = destinationDetail?.runtimeTargetLink?.id;
    return {
      serverId,
      ...(repositoryUpdate ? { repositoryUpdate } : {}),
      ...(privateSharePatch && sourceContentId !== null ? {
        dataUpdate: {
          serverId,
          environmentId: source.environment.id,
          expectedRevision: source.environment.revision,
          contentArtifactId: sourceContentId,
          contentHeaderVersion: source.environment.contentHeaderVersion,
          contentBodyVersion: source.environment.contentBodyVersion,
          patch: privateSharePatch,
        },
      } : {}),
      bindings: {
        serverId,
        environmentId: selectedId,
        expectedRevision: destinationRevision,
        set: [...consumerBindings],
        remove: [],
      },
      ...(privateSharePatch && dataTargetLinkId ? {
        dataDeploy: {
          serverId,
          environmentId: source.environment.id,
          targetLinkId: dataTargetLinkId,
        },
      } : {}),
      ...(consumerTargetLinkId ? {
        consumerDeploy: {
          serverId,
          environmentId: selectedId,
          targetLinkId: consumerTargetLinkId,
        },
      } : {}),
    };
  }, [selectedId, destinationRevision, plainPasswordVariable, source, destinationDetail, serverId, repositoryUpdate, privateSharePatch, consumerBindings]);

  const confirm = async () => {
    if (busy || !controllerMachineId) return;
    const input = buildInput();
    if (!input) return;
    setStarting(true);
    try {
      const title = `${sourceContent?.name ?? source.environment.id} · ${t('projects.deployments.databaseConnectTitle')}`;
      const accepted = await workflow.run(
        (requestId) => buildDeploymentConnectWorkflowDefinition({ ...input, requestId }),
        title,
        controllerMachineId,
      );
      if (accepted) {
        onClose();
        router.push(createWorkflowRunRoute(accepted.run.id, serverId) as never);
      }
    } finally {
      setStarting(false);
    }
  };

  const blockedByPassword = plainPasswordVariable !== null;
  const blockedBySharing = !blockedByPassword && needsShare && sharingBlocked !== null;
  const onReview = useEventCallback(() => { if (canReview) setReviewing(true); });
  const onBack = useEventCallback(() => setReviewing(false));
  const onConfirm = useEventCallback(() => { void confirm(); });
  const onOpenVariables = useEventCallback(() => {
    onClose();
    props.onOpenVariables?.();
  });
  const onOpenMachineSettings = useEventCallback(() => {
    onClose();
    props.onOpenMachineSettings();
  });
  const onOpenMachineAdminAccess = useEventCallback(() => {
    onClose();
    router.push(
      (sourceMachineId
        ? machinePageHref({ door: 'rail', target: { machineId: sourceMachineId, serverId }, tab: { id: 'security', reveal: 'admin' } })
        : SETTINGS_ROUTES.machines) as never,
    );
  });

  // D1/D2/D7: publish Back through the card chrome's `back` slot; footer holds one primary per step (or none when blocked without remedy).
  const footer = React.useMemo(() => (
    <ModalCardFooterActions cancel={{ onPress: onClose, testID: 'project-deployments.connect.cancel', disabled: busy }}>
      {reviewing ? (
        <RoundButton testID="project-deployments.connect.confirm" size="normal"
          title={t('projects.deployments.databaseConnectConfirm')} disabled={busy} loading={busy} onPress={onConfirm} />
      ) : blockedByPassword ? (
        props.onOpenVariables ? (
          <RoundButton testID="project-deployments.connect.openVariables" size="normal"
            title={t('projects.deployments.databaseConnectOpenVariables')} onPress={onOpenVariables} />
        ) : null
      ) : blockedBySharing ? (
        machineMissing ? (
          <RoundButton testID="project-deployments.connect.openSettings" size="normal"
            title={t('projects.deployments.sectionServersBuild')} onPress={onOpenMachineSettings} />
        ) : null
      ) : (
        <RoundButton testID="project-deployments.connect.review" size="normal"
          title={t('projects.deployments.databaseConnectReview')} disabled={!canReview || busy} onPress={onReview} />
      )}
    </ModalCardFooterActions>
  ), [onClose, busy, reviewing, onConfirm, blockedByPassword, props.onOpenVariables, onOpenVariables,
    blockedBySharing, machineMissing, onOpenMachineSettings, canReview, onReview]);

  const chrome = React.useMemo(() => ({
    kind: 'card' as const,
    screenKey: reviewing ? 'review' : 'choose',
    footer,
    ...(reviewing ? { back: { onPress: onBack, disabled: busy, testID: 'project-deployments.connect.back' } } : {}),
  }), [footer, reviewing, onBack, busy]);
  useModalCardChrome(setChrome, chrome);
  React.useEffect(() => () => setChrome?.(null), [setChrome]);

  const sourceName = sourceContent?.name ?? source.environment.id;
  const environmentName = React.useCallback(
    (id: string) => (id === source.environment.id ? sourceName : id === selectedId ? destinationName : null),
    [source.environment.id, sourceName, selectedId, destinationName],
  );
  const chosenExistingExport = existingExports.find((entry) => entry.key === exportKey) ?? existingExports[0] ?? null;

  // D4: describe exposure after-state through `privateServiceExportReachLabel` + port (never 127.0.0.1, no raw export key).
  const targetExport: ServiceExport = chosenExistingExport ?? (happier
    ? { key: data.service, service: data.service, containerPort, scheme, exposure: 'loopback', transport: { kind: 'iroh' } }
    : { key: data.service, service: data.service, containerPort, scheme, exposure: 'privateNetwork',
        privateNetwork: selectedNetwork?.networkIdentity ?? '' });
  const reachLabel = privateServiceExportReachLabel(targetExport);
  const exposureAfterLabel = targetExport.transport?.kind === 'iroh'
    ? `${reachLabel} · port ${targetExport.containerPort}`
    : needsShare && hostAddress
      ? `${reachLabel} · ${hostAddress}:${parsedHostPort}`
      : `${reachLabel} · port ${targetExport.containerPort}`;
  const addressVariables = directExport && variable === 'DATABASE_URL' ? `${variable}, DIRECT_URL` : variable;

  const deploysData = Boolean(privateSharePatch && source.runtimeTargetLink?.id);
  const deploysConsumer = Boolean(destinationDetail?.runtimeTargetLink?.id);
  const needsPrivateFirewallElevation = sourceMachineId !== null
    && deploysData
    && Boolean(privateSharePatch?.ownServer?.serviceExports?.some(
      (entry) => entry.exposure === 'privateNetwork',
    ));
  const reviewLeadKey = !deploysConsumer ? 'projects.deployments.databaseConnectReviewLeadSaveAddress'
    : deploysData ? 'projects.deployments.databaseConnectReviewLeadBoth'
      : 'projects.deployments.databaseConnectReviewLeadAppOnly';
  const sourceRevLabel = sourceContent?.definition.kind === 'stored'
    ? deploymentRevisionLabelV1({ kind: 'stored', contentRevision: source.environment.revision, composeDigest: sourceContent.definition.composeDigest })
    : `#${source.environment.revision}`;
  const destinationRevLabel = destinationDetail?.content?.definition.kind === 'stored'
    ? deploymentRevisionLabelV1({ kind: 'stored', contentRevision: destinationRevision ?? 0, composeDigest: destinationDetail.content.definition.composeDigest })
    : destinationRevision !== null ? `#${destinationRevision}` : null;

  const sourceMachine = sourceMachineLabel ?? sourceMachineId;
  const destinationMachine = destinationMachineLabel ?? destinationMachineId;
  const sourceNote = [
    sourceMachine ? `on ${sourceMachine}` : null,
    sourceRevLabel ? t('projects.deployments.databaseConnectRevisionNote', { revision: sourceRevLabel }) : null,
  ].filter(Boolean).join(' · ');
  const destinationNote = [
    destinationMachine ? `on ${destinationMachine}` : null,
    destinationRevLabel ? t('projects.deployments.databaseConnectRevisionNote', { revision: destinationRevLabel }) : null,
  ].filter(Boolean).join(' · ');

  // D3 + r3 N2: Technical details carries only mechanism lines (service, export key, reference bindings);
  // credentials are already shown at rest in `credentialLines`.
  const bindingLines = React.useMemo<readonly TechnicalDetailsLine[]>(() => [
    { key: 'service', label: t('projects.deployments.settingsSections.privateSharingService'), value: `${data.service}:${containerPort}` },
    { key: 'exportKey', label: t('projects.deployments.settingsSections.privateSharingKey'), value: effectiveExportKey },
    ...(repositoryUpdate ? [{
      key: 'repositoryCompose',
      label: repositoryUpdate.composePath,
      value: `${repositoryUpdate.ref} · ${repositoryUpdate.hostAddress}${repositoryUpdate.hostPort !== undefined ? `:${repositoryUpdate.hostPort}` : ''} → ${repositoryUpdate.containerPort}/tcp`,
    }] : []),
    ...referenceBindings.map((binding) => ({
      key: `binding:${binding.name}`,
      label: binding.name,
      value: deploymentBindingSourceTitle(binding, environmentName),
    })),
  ], [data.service, containerPort, effectiveExportKey, repositoryUpdate, referenceBindings, environmentName]);

  // D4 + r3 N1: Credentials row lists each credential binding (one per line) without the address variable;
  // Saved Secret bindings are named explicitly as Saved Secrets so they never read like literal passwords.
  const credentialLines = React.useMemo(
    () => credentialBindings
      .map((binding) => {
        if (binding.source.kind === 'secret') {
          const resolvedSecretName = secretName(binding.source.ref);
          if (resolvedSecretName) {
            return t('projects.deployments.databaseConnectCredentialSecret', {
              name: binding.name,
              secret: resolvedSecretName,
            });
          }
        }
        return `${binding.name} = ${deploymentBindingSourceTitle(binding, environmentName, secretName)}`;
      })
      .join('\n'),
    [credentialBindings, environmentName, secretName],
  );

  // D1/D3: both steps share the sheet body owner (`deploymentSheetStyles.body`) inside `ListPresentationProvider pageInsets="contained"`.
  return (
    <ListPresentationProvider value="page" pageInsets="contained">
      <View testID="project-deployments.connect" style={deploymentSheetStyles.body}>
        {reviewing ? (
          <>
            <Text style={deploymentSheetStyles.lead}>
              {t(reviewLeadKey, { app: destinationName })}
            </Text>
            <WorkflowStartRefusal refusal={workflow.refusal} testID="project-deployments.connect.refused" />
            {needsPrivateFirewallElevation && sourceElevationRequirement !== null ? (
              <SurfaceStateCard
                testID="project-deployments.connect.review.elevationRequired"
                size="line"
                kind="warning"
                title={describeDeploymentDomainAdminAccessRefusal(sourceElevationRequirement, sourceMachine) ?? ''}
                reason={sourceElevationRequirement === 'mode_none'
                  ? t('machineDetailPage.security.admin.noneDescription')
                  : undefined}
                action={{
                  label: t('machineDetailPage.security.admin.access'),
                  onPress: onOpenMachineAdminAccess,
                }}
              />
            ) : null}
            <ItemGroup
              testID="project-deployments.connect.reviewCard"
              title={t('projects.deployments.review.updateWhatTitle')}
            >
              <Item
                testID="project-deployments.connect.review.source"
                mode="info"
                showChevron={false}
                title={
                  <FieldLayout label={t('projects.deployments.databaseConnectDatabase')} columns={!phone}>
                    <FieldValue value={sourceName} note={sourceNote || null} />
                  </FieldLayout>
                }
              />
              <Item
                testID="project-deployments.connect.review.destination"
                mode="info"
                showChevron={false}
                title={
                  <FieldLayout label={t('projects.deployments.databaseConnectDestination')} columns={!phone}>
                    <FieldValue value={destinationName} note={destinationNote || null} />
                  </FieldLayout>
                }
              />
              <Item
                testID="project-deployments.connect.review.exposure"
                mode="info"
                showChevron={false}
                title={
                  <FieldLayout label={t('projects.deployments.databaseConnectExport')} columns={!phone}>
                    <FieldValue value={`${addressVariables} · ${exposureAfterLabel}`} />
                  </FieldLayout>
                }
              />
              {credentialBindings.length > 0 ? (
                <Item
                  testID="project-deployments.connect.review.credentials"
                  mode="info"
                  showChevron={false}
                  title={
                    <FieldLayout label={t('projects.deployments.databaseConnectCredentials')} columns={!phone}>
                      <FieldValue value={credentialLines} />
                    </FieldLayout>
                  }
                />
              ) : null}
              <Item
                testID="project-deployments.connect.review.availability"
                mode="info"
                showChevron={false}
                title={
                  <FieldLayout label={t('projects.deployments.databaseAvailability')} columns={!phone}>
                    <FieldValue
                      value={`${t('projects.deployments.databaseAvailabilityOneServer')} · ${t('projects.deployments.databaseAvailabilityNotHighlyAvailable')}`}
                    />
                  </FieldLayout>
                }
              />
              {repositoryUpdate ? (
                <Item
                  testID="project-deployments.connect.review.repositoryUpdate"
                  mode="info"
                  showChevron={false}
                  title={
                    <FieldLayout label={t('projects.deployments.databaseConnectStepFirst')} columns={!phone}>
                      <FieldValue
                        value={`${repositoryUpdate.composePath} (${repositoryUpdate.ref})`}
                        note={`${repositoryUpdate.service}: ${repositoryUpdate.hostAddress}${repositoryUpdate.hostPort !== undefined ? `:${repositoryUpdate.hostPort}` : ''} → ${repositoryUpdate.containerPort}/tcp`}
                      />
                    </FieldLayout>
                  }
                />
              ) : null}
              {deploysData ? (
                <Item
                  testID="project-deployments.connect.review.deployData"
                  mode="info"
                  showChevron={false}
                  title={
                    <FieldLayout label={t(deploysConsumer
                      ? 'projects.deployments.databaseConnectStepFirst'
                      : 'projects.deployments.databaseConnectStepRedeploys')} columns={!phone}>
                      <FieldValue
                        value={sourceName}
                        note={t('projects.deployments.databaseConnectDeployDataConsequence')}
                      />
                    </FieldLayout>
                  }
                />
              ) : null}
              {deploysConsumer ? (
                <Item
                  testID="project-deployments.connect.review.deployConsumer"
                  mode="info"
                  showChevron={false}
                  title={
                    <FieldLayout
                      label={deploysData
                        ? t('projects.deployments.databaseConnectStepThen')
                        : t('projects.deployments.databaseConnectStepRedeploys')}
                      columns={!phone}
                    >
                      <FieldValue
                        value={destinationName}
                        note={t('projects.deployments.databaseConnectDeployAppConsequence', { variable })}
                      />
                    </FieldLayout>
                  }
                />
              ) : null}
            </ItemGroup>
            <TechnicalDetailsDisclosure
              testID="project-deployments.connect.review.technical"
              title={t('approvals.technicalDetails')}
              lines={bindingLines}
            />
          </>
        ) : blockedByPassword ? (
          <SurfaceStateCard
            testID="project-deployments.connect.passwordMustBeSecret"
            kind="warning"
            replacesContent
            title={t('projects.deployments.databaseConnectPasswordMustBeSecretTitle', { variable: plainPasswordVariable })}
            reason={t('projects.deployments.databaseConnectPasswordMustBeSecretReason')}
          />
        ) : blockedBySharing ? (
          <SurfaceStateCard
            testID="project-deployments.connect.sharingUnavailable"
            kind="warning"
            replacesContent
            title={t(machineMissing ? 'projects.deployments.runsOnNone' : 'projects.deployments.databaseNotShared')}
            reason={sharingBlocked}
          />
        ) : (
          <>
            <Text style={deploymentSheetStyles.lead}>{t('projects.deployments.databaseConnectLead')}</Text>
            <DeploymentEnvironmentChooser
              controller={controller}
              testID="project-deployments.connect.destination"
              title={t('projects.deployments.databaseConnectDestination')}
              eligible={(row) => row.environment.id !== source.environment.id && row.environment.capabilities.manage}
              selectedId={selectedId}
              disabled={busy}
              onSelect={selectDestination}
              rowStatus={(row) => row.environment.id === selectedId && !destinationDetail && !destinationReadFailed
                ? { working: true } : null}
              selectedNotice={destinationReadFailed ? (
                <SurfaceStateCard size="line" kind="error"
                  title={t('projects.deployments.promotion.loadFailed')}
                  diagnosticCode={destinationSnapshot.failure?.code}
                  action={destinationSnapshot.failure?.retryable ? {
                    label: t('common.retry'), onPress: () => { void refreshDestination(); },
                  } : undefined}
                />
              ) : null}
              loadFailedTitle={t('projects.deployments.promotion.loadFailed')}
              emptyTitle={t('projects.deployments.databaseConnectEmptyTitle')}
              emptyBody={t('projects.deployments.databaseConnectEmptyBody')}
            />
            {needsShare && sharing.kind === 'ready' ? (
              <>
                <FieldItem label={t('projects.deployments.settingsSections.privateSharingWho')}>
                  {reachOptions.length === 1 ? (
                    <FieldValue
                      value={reachOptions[0]!.title}
                      note={reachOptions[0]!.description}
                    />
                  ) : (
                    <HappierRadioChoiceList<string>
                      presentation="rows"
                      theme={pluginTheme}
                      testIDPrefix="project-deployments.connect.reach"
                      accessibilityLabel={t('projects.deployments.settingsSections.privateSharingWho')}
                      options={reachOptions}
                      value={happier ? HAPPIER_NETWORK : selectedNetwork ? networkReachId(selectedNetwork) : HAPPIER_NETWORK}
                      onChange={(next) => { setReachId(next); setHostAddressOverride(null); }}
                      disabled={busy}
                    />
                  )}
                </FieldItem>
                {!happier && selectedNetwork ? (
                  <>
                    <FieldItem label={t('projects.deployments.settingsSections.privateSharingAddress')}>
                      <ValueFieldSelect
                        testID="project-deployments.connect.address"
                        label={t('projects.deployments.settingsSections.privateSharingAddress')}
                        items={selectedNetwork.addresses.map((addr) => ({ id: addr, title: addr }))}
                        selectedId={hostAddress}
                        onSelect={setHostAddressOverride}
                        fill
                      />
                    </FieldItem>
                    <FieldItem label={t('projects.deployments.settingsSections.privateSharingHostPort')}>
                      <FieldTextInput
                        testID="project-deployments.connect.hostPort"
                        accessibilityLabel={t('projects.deployments.settingsSections.privateSharingHostPort')}
                        value={hostPort}
                        onChangeText={setHostPort}
                        keyboardType="number-pad"
                        autoCapitalize="none"
                      />
                    </FieldItem>
                  </>
                ) : null}
              </>
            ) : existingExports.length > 1 ? (
              <ItemGroup title={t('projects.deployments.databaseConnectExport')}>
                {existingExports.map((entry) => (
                  <Item
                    key={entry.key}
                    testID={`project-deployments.connect.export:${entry.key}`}
                    accessibilityRole="radio"
                    title={privateServiceExportReachLabel(entry)}
                    subtitle={`${entry.service}:${entry.containerPort}`}
                    selected={exportKey === entry.key}
                    showChevron={false}
                    disabled={busy}
                    onPress={() => setExportKey(entry.key)}
                  />
                ))}
              </ItemGroup>
            ) : null}
            <FieldItem label={t('projects.deployments.databaseConnectVariable')}>
              <FieldTextInput
                testID="project-deployments.connect.variable"
                value={variable}
                onChangeText={setVariable}
                autoCapitalize="none"
                accessibilityLabel={t('projects.deployments.databaseConnectVariable')}
              />
            </FieldItem>
          </>
        )}
        {setChrome ? null : footer}
      </View>
    </ListPresentationProvider>
  );
}
