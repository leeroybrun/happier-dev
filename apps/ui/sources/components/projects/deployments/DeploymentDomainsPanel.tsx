import * as React from 'react';
import { presentMachineAuthorityV1 } from '@happier-dev/protocol/machines/machineAuthorityV1';
import type { MachineServiceRowV1 } from '@happier-dev/protocol/actions/specs/machine/services';
import type { DeploymentEnvironmentRefV1 } from '@happier-dev/protocol/deployments/deploymentEnvironmentRefV1';
import type { DeploymentEnvironmentHeaderV1, OwnServerDeploymentRuntimeProjectionV1 } from '@happier-dev/deployments/contracts/v1';
import { SurfaceStateCard } from '@/components/ui/surfaces/SurfaceStateCard';
import { DeploymentDomainHealthCheckV1Schema } from '@happier-dev/protocol/deployments/deploymentDomainHealthCheckV1';
import type { DeploymentDomainCloudflareRecoveryV1 } from '@happier-dev/protocol/deployments/deploymentDomainFailureV1';
import { isRecord } from '@happier-dev/protocol/common/records';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type { DeploymentEnvironmentContentV1, DeploymentTargetLinkContentV1 } from '@happier-dev/deployments/contracts/v1';
import type { DeploymentDomainAddressOfferResultV1, DeploymentDomainContentV1, DeploymentDomainDnsComparisonV1, DeploymentDomainDnsPreviewResultV1, DeploymentDomainPreviewInputV1, DeploymentDomainTemporaryOfferResultV1 } from '@happier-dev/protocol/deployments/deploymentDomainV1';
import { readDeploymentDomainTemporaryMachineIdV1 } from '@happier-dev/protocol/deployments/deploymentDomainContentV1';
import { LOCAL_SERVICE_TEMPORARY_PROVIDERS_V1, type LocalServiceTemporaryProviderV1 } from '@happier-dev/protocol/local/services/public/v1';
import type {
  DeploymentReadControllerV1,
  DeploymentReadDemandV1,
} from '@happier-dev/deployments';

import { FieldItem } from '@/components/ui/forms/FieldItem';
import { FieldTextInput } from '@/components/ui/forms/FieldTextInput';
import { ValueFieldSelect } from '@/components/ui/forms/ValueFieldSelect';
import { InlineAddExpander } from '@/components/ui/forms/InlineAddExpander';
import { ExpandableItem } from '@/components/ui/lists/ExpandableItem';
import { Item } from '@/components/ui/lists/Item';
import { SelectionTiles } from '@/components/ui/forms/SelectionTiles';
import { Icon } from '@/components/ui/icons/Icon';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { useBareContentInsetPx } from '@/components/ui/lists/bareRowBleed';
import { SectionActionButton } from '@/components/ui/lists/SectionActionButton';
import { SegmentedTabBar } from '@/components/ui/navigation/SegmentedTabBar';
import { Text } from '@/components/ui/text/Text';
import { t } from '@/text';
import { subjectStarterEventSeed } from '@/components/workflows/triggers/subjectTriggerStarters';
import { AddCheckSetup } from './AddCheckSetup';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';

import { useDeploymentChangePress } from './deploymentActionOutcome';
import { describeDeploymentCleanupWarnings } from './deploymentCleanupWarnings';
import { readDeploymentRefusalRecovery } from './deploymentPresentation';
import type { createDeploymentActions } from './deploymentActions';
import {
  DeployOutcomeBanner,
  type DeploymentReviewHandle,
} from './DeploymentEnvironmentDetail';
import { DomainDnsRecordOutcomes, settleDomainDnsRecords } from './DeploymentDomainDnsOutcome';
import { useDeploymentDomainIngressFields, type DomainIngressInspection } from './DeploymentDomainIngressFields';
import { DeploymentTabState } from './DeploymentTabState';
import { readDeploymentComposeServiceFacts } from './deploymentPreflightWarnings';
import { useDeploymentEnvironmentDomains } from './useDeploymentReads';
import { isDeploymentDomainAttachedV1, isDeploymentReadDemandActiveV1, projectDeploymentDomainDnsReadinessV1, projectDeploymentDomainDraftCheckV1, selectDeploymentEdgeDomainControllerV1, type DeploymentDomainDnsReadinessV1 } from '@happier-dev/deployments';
import { DeploymentDomainsList, projectDeploymentBuiltInAddresses, type DeploymentDomainRowActions, type DomainCredentialRole, type DomainItem } from './DeploymentDomainRow';
import { isProviderDomainSettingUp } from './deploymentDomainAttention';
import { useMachineDisplayNamesById } from '@/sync/store/hooks';
import { useEventCallback } from '@/hooks/ui/useEventCallback';
import { Modal } from '@/modal';
import { inlineAddDraftKey, INLINE_ADD_OPEN, useInlineAddDraftField } from './inlineAddDraft';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { DomainDnsComparison } from './DomainDnsComparison';
import { temporaryAddressAudienceLabel, temporaryAddressProviderLabel } from '@/sync/domains/local/services/publicPreview/presentation';
import type { IconName } from '@/components/ui/icons/Icon';
import { resolveLocalServicePublicPreviewPolicyReasonText } from '@/sync/domains/surfaces/copy/resolveReasonCopy';
import { requestOpenExternalUrl } from '@/utils/url/requestOpenExternalUrl';

type DomainActions = Pick<
  ReturnType<typeof createDeploymentActions>,
  'addDomain' | 'removeDomain' | 'verifyDomain'
> & Partial<Pick<ReturnType<typeof createDeploymentActions>, 'setBindings' | 'previewDomainDns' | 'offerDomainAddress' | 'offerTemporaryDomainAddress' | 'createDomainDns' | 'checkDomainHealth'>>
  & Readonly<{ inspectPlatformTarget?: DomainIngressInspection }>;
type EnvironmentContent = DeploymentEnvironmentContentV1;
/** Where visitors reach a new address: the Environment's own Caddy, or a Cloudflare tunnel. */
type IngressMode = 'environment' | 'cloudflare';
type RouteExport = Readonly<{ service: string; containerPort: number }>;
type DomainAddressDraft = Extract<DeploymentDomainPreviewInputV1['content'], { hostname: null }>;
type DomainAddressOffer = DeploymentDomainAddressOfferResultV1['addressOffer'];
type DomainAddressChoice = Extract<DomainAddressOffer, { status: 'available' }>['choices'][number];
type TemporaryDomainOffer = DeploymentDomainTemporaryOfferResultV1['temporaryOffer'];
type TemporaryWorkload = Readonly<{ id: string; title: string }>;
const TEMPORARY_AT = 'project-deployments.environment.domains.add.temporary';
const CHOICE_AT = 'project-deployments.environment.domains.add.choice';

/**
 * What a new address is, chosen by who can reach it first (lab servers-ia siaAddr-a/b2, R3 q9a): anyone on the
 * internet, people in your tailnet, or your own domain; the mechanism is the choice inside its audience.
 */
type AddressChoice = 'own' | 'free' | 'wildcard' | 'assigned' | LocalServiceTemporaryProviderV1;
type AddressAudience = 'anyone' | 'tailnet' | 'own';
const AUDIENCE_TITLE = {
  anyone: 'projects.deployments.editors.audienceAnyone',
  tailnet: 'projects.deployments.editors.audienceTailnet',
  own: 'projects.deployments.editors.audienceOwnDomain',
} as const;

function describeAddressChoice(id: AddressChoice): Readonly<{ title: string; subtitle: string; badge?: string; icon: IconName }> {
  switch (id) {
    case 'own': return { icon: 'link', title: t('projects.deployments.editors.choiceOwn'), subtitle: t('projects.deployments.editors.choiceOwnBody') };
    case 'assigned': return { icon: 'globe', title: t('projects.deployments.domainAddressAssigned'),
      subtitle: t('projects.deployments.editors.choiceAssignedBody') };
    case 'free': return { icon: 'globe', title: t('projects.deployments.editors.choiceFree'),
      subtitle: t('projects.deployments.editors.choiceFreeBody'), badge: t('projects.deployments.editors.domainGeneratedPublic') };
    case 'wildcard': return { icon: 'globe', title: t('projects.deployments.editors.choiceWildcard'),
      subtitle: t('projects.deployments.editors.choiceWildcardBody'), badge: t('projects.deployments.editors.domainGeneratedPublic') };
    case 'cloudflareQuick': return { icon: 'cloud', title: t('projects.deployments.editors.choiceQuickTunnel'),
      subtitle: t('projects.deployments.editors.choiceQuickTunnelBody'),
      badge: temporaryAddressAudienceLabel({ audience: 'public', testOnly: true }) };
    case 'tailscaleServe': return { icon: 'lock', title: t('projects.deployments.editors.choiceTailscale'),
      subtitle: t('projects.deployments.editors.choiceTailscaleBody'),
      badge: temporaryAddressAudienceLabel({ audience: 'tailnet', testOnly: false }) };
  }
}
const NO_SERVICES: readonly string[] = Object.freeze([]);
const NO_EXPORTS: readonly RouteExport[] = Object.freeze([]);
const NO_BOUND: ReadonlySet<string> = new Set();
/** The press position of the add form, so its outcome renders there. */
const ADD_AT = 'add';
/** The press position of the Cloudflare record form. */
const DNS_AT = 'dns';
const credentialKey = (domainId: string, role: DomainCredentialRole) => JSON.stringify([domainId, role]);

/** The one TCP container port each running service listens on; a service with several names none. */
function observedExports(rows: readonly MachineServiceRowV1[] | null | undefined): readonly RouteExport[] {
  const ports = new Map<string, Set<number>>();
  for (const row of rows ?? []) {
    const service = row.deployment?.service.composeService;
    if (!service) continue;
    const targets = ports.get(service) ?? new Set<number>();
    for (const { target, protocol } of row.configuration?.ports ?? []) {
      if (target !== null && (protocol ?? 'tcp') === 'tcp') targets.add(Number(target));
    }
    ports.set(service, targets);
  }
  return [...ports].flatMap(([service, targets]) => targets.size === 1 ? [{ service, containerPort: [...targets][0]! }] : []);
}

/** What the page can change here: the Action owner's Domain Actions and the revisions they are admitted against. */
export type DeploymentDomainEditing = Readonly<{
  actions: DomainActions;
  environmentRevision: number;
  generatedDomains?: boolean;
  content: DeploymentEnvironmentContentV1;
  /** The Compose services the serving receipt runs, by name: what Service starts on when the definition lists none. */
  deployedServices?: readonly string[];
  /** The running services as the Machine observes them; their container ports fill Port where nothing declares one. */
  observedServices?: readonly MachineServiceRowV1[] | null;
  /** Machines on the current serving workload link, with names from the Environment's existing Machine read. */
  temporaryWorkloads?: readonly TemporaryWorkload[];
  /** The runtime target the addresses route to; Add domain needs one. */
  targetLink: Readonly<{ id: string; revision: number; provider?: DeploymentTargetLinkContentV1 | null }> | null;
  review: DeploymentReviewHandle;
  /** Names the Machine a held review waits on. */
  machine: string;
  /** A settled change moved the Environment's revision: re-read it before the next press. */
  onChanged: () => void;
}>;

/**
 * Environment → Domains (lab r3 `domains/routing`): one row per address, saying which service and port it reaches.
 * A healthy address is quiet; one still being set up, needing a look or failing says so on its row.
 */
export function DeploymentDomainsPanel(
  props: Readonly<{
    controller: DeploymentReadControllerV1;
    environmentId: string;
    environment: Pick<DeploymentEnvironmentHeaderV1, 'capabilities' | 'runtimeTargetLinkId' | 'ingress' | 'controllerMachineId'>;
    demand: DeploymentReadDemandV1;
    phone?: boolean;
    /** The Machine the Environment's header names; a Domain route that leads only there doesn't repeat it. */
    ownMachineId?: string | null;
    runtimeProjections?: readonly OwnServerDeploymentRuntimeProjectionV1[];
    /** Absent where the page cannot write: the addresses stay read-only. */
    editing?: DeploymentDomainEditing | null;
    healthSetup?: Readonly<{ controllerMachineId: string; lifetime: ServerAccountScopeLifetime;
        deploymentEnvironment: DeploymentEnvironmentRefV1 }> | null;
    onChooseController?: () => void;
    /** The platform's own stable addresses (`DeploymentEnvironmentReadDetailV1.builtInUrls`), listed first, read-only. */
    builtInUrls?: readonly string[];
  }>,
) {
  const domains = useDeploymentEnvironmentDomains(
    props.controller,
    props.environmentId,
    props.demand,
  );
  const { items } = domains.result;
  const needsOutsideController = items.some(({ domain, content }) =>
    (domain.state === 'active' || domain.state === 'warning')
    && selectDeploymentEdgeDomainControllerV1(props.environment, domain, content).kind === 'chooseController');
  const addresses = React.useMemo(() => projectDeploymentBuiltInAddresses(items, props.builtInUrls), [items, props.builtInUrls]);
  const rowItems = React.useMemo(() => items.map(item => ({ ...item,
    attached: isDeploymentDomainAttachedV1(item.domain, props.environment) })), [items, props.environment]);
  const unavailableDockerDesktop = props.runtimeProjections?.some(projection =>
    presentMachineAuthorityV1({ engine: projection.engineKind }).deployment.domains === 'unavailableDockerDesktop') ?? false;
  const editing = unavailableDockerDesktop ? null : props.editing;
  const { manage, deploy, manageBindings } = props.environment.capabilities;
  const canAdd = manage && editing?.targetLink != null;
  // The open Add domain form survives a remount (a width change that recomposes the page), per Environment.
  const draftKey = inlineAddDraftKey(props.controller.scope, props.environmentId, 'domains');
  const [addRequested, setAdding] = useInlineAddDraftField(draftKey, INLINE_ADD_OPEN, false);
  const adding = canAdd && addRequested;
  const [dnsFor, setDnsFor] = React.useState<DomainItem | null>(null);
  const [checkSetup, setCheckSetup] = React.useState<Readonly<{ item: DomainItem }> | null>(null);
  const refresh = domains.refresh;
  const onSettled = React.useCallback(() => {
    editing?.onChanged();
    void refresh();
  }, [editing, refresh]);
  const observeSetup = useEventCallback(async (item: DomainItem, signal: AbortSignal) => {
    if (!editing) return;
    const result = await editing.actions.verifyDomain(domainOperands(props.environmentId, editing, item), { signal });
    if (!signal.aborted && result.ok && result.domain.revision !== item.domain.revision) onSettled();
  });
  const observeSetupOnOpen = deploy && editing !== null && editing !== undefined && isDeploymentReadDemandActiveV1(props.demand);
  const setupObservation = React.useRef<{ abort: AbortController; seen: Set<string> } | null>(null);
  React.useEffect(() => {
    if (!observeSetupOnOpen) return;
    const abort = new AbortController();
    setupObservation.current = { abort, seen: new Set() };
    return () => {
      setupObservation.current = null;
      abort.abort();
    };
  }, [observeSetupOnOpen, props.controller, props.environmentId]);
  React.useEffect(() => {
    const observation = setupObservation.current;
    if (!observation) return;
    for (const item of rowItems) {
      if (!item.attached || !item.domain.providerPlacement || !item.content.hostname || observation.seen.has(item.domain.id)
        || !isProviderDomainSettingUp(item.domain.state, item.content.providerObservation)) continue;
      observation.seen.add(item.domain.id);
      void observeSetup(item, observation.abort.signal).catch(() => undefined);
    }
  }, [observeSetup, observeSetupOnOpen, props.controller, props.environmentId, rowItems]);
  const change = useDeploymentChangePress(editing?.review ?? null, onSettled);
  const { running, outcome, press, cleanupWarnings } = change;
  const cleanupMachineIds = React.useMemo(() => cleanupWarnings.map(warning => warning.machineId), [cleanupWarnings]);
  const cleanupMachineNames = useMachineDisplayNamesById(cleanupMachineIds, { serverId: props.controller.scope.serverId });
  const content = editing?.content ?? null;
  // A recorded export names a service's port; otherwise the port its stored Compose service declares fills Port, and
  // then the one its running container is observed with.
  const explicitExports = content?.ownServer?.serviceExports ?? NO_EXPORTS;
  const storedDocument = adding && editing?.targetLink && content?.definition.kind === 'stored'
    ? content.definition.document : null;
  const [declared, setDeclared] = React.useState<Readonly<{
    document: string; services: readonly string[]; exports: readonly RouteExport[];
  }> | null>(null);
  const declaredDocument = declared?.document;
  React.useEffect(() => {
    if (!storedDocument || declaredDocument === storedDocument) return;
    let current = true;
    void readDeploymentComposeServiceFacts(storedDocument).then(facts => {
      if (current) setDeclared({ document: storedDocument, services: facts.services,
        exports: [...facts.tcpContainerPorts].flatMap(([service, ports]) => ports.map(containerPort => ({ service, containerPort }))) });
    }, () => {
      // Compose that does not parse declares no port; Port stays typed and the add's own check refuses it.
    });
    return () => { current = false; };
  }, [storedDocument, declaredDocument]);
  const observedServices = adding ? editing?.observedServices : null;
  const routeExports = React.useMemo(() => {
    const declaredExports = declared && declared.document === storedDocument ? declared.exports : NO_EXPORTS;
    return [declaredExports, observedExports(observedServices)].reduce((known, next) => {
      const named = new Set(known.map(entry => entry.service));
      return [...known, ...next.filter(entry => !named.has(entry.service))];
    }, explicitExports);
  }, [declared, explicitExports, observedServices, storedDocument]);
  // The definition's selected services; before one is selected (a never-deployed stored Compose), the ones it declares.
  const services = React.useMemo(() => {
    const selected = content ? composeServices(content) : NO_SERVICES;
    return selected.length > 0 || !declared || declared.document !== storedDocument ? selected : declared.services;
  }, [content, declared, storedDocument]);
  const bound = React.useMemo(() => content ? new Set(content.bindings.flatMap(binding => binding.purpose === 'domainCredential'
    ? [credentialKey(binding.domainId, binding.role)] : [])) : NO_BOUND, [content]);
  const setBindings = manageBindings ? editing?.actions.setBindings : undefined;
  const serverId = props.controller.scope.serverId;
  const chooseCredential = React.useCallback(async (item: DomainItem, role: DomainCredentialRole) => {
    if (!setBindings || !editing) return;
    const controller = new AbortController();
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const account = await captureLazyActionAccountContext(serverId, controller.signal);
    try {
      const { presentSavedSecretReferencePicker } = await import('@/components/ui/forms/valueRefs/presentSavedSecretReferencePicker');
      const selected = await presentSavedSecretReferencePicker({ accountLifetime: account.accountLifetime,
        signal: controller.signal, isCurrent: () => account.accountLifetime.isCurrent() });
      if (!selected) return;
      // One `deployments.bindings.set` write, the same Action an agent uses (with `person_selects` at its review).
      await press(() => setBindings({ environmentId: props.environmentId, expectedRevision: editing.environmentRevision,
        set: [{ purpose: 'domainCredential', domainId: item.domain.id, role,
          source: { kind: 'secret', ref: selected.ref, resourceRevision: selected.resourceRevision } }], remove: [] }));
    } finally { account.dispose(); }
  }, [editing, press, props.environmentId, serverId, setBindings]);
  // Row actions keep one identity across renders, so the list's rows re-render only for their own facts.
  const verify = useEventCallback(async (item: DomainItem) => {
    if (!editing) return;
    const input = domainOperands(props.environmentId, editing, item);
    if (item.content.hostname !== null || readDeploymentDomainTemporaryMachineIdV1(item.content)) {
      let evidence: { revision: number; comparison: DeploymentDomainDnsComparisonV1 } | undefined;
      await press(async () => {
        const result = await editing.actions.verifyDomain(input);
        if (result.ok && result.dnsComparison) evidence = { revision: result.domain.revision, comparison: result.dnsComparison };
        return result;
      });
      return evidence;
    }
    const assignedHostname = (await Modal.prompt(t('projects.deployments.domainAddressAssigned'), undefined, {
      placeholder: t('projects.deployments.domainFieldHost'),
      confirmText: t('common.done'),
    }))?.trim();
    if (assignedHostname) await press(() => editing.actions.verifyDomain({ ...input, assignedHostname }));
  });
  const checkHealth = deploy ? editing?.actions.checkDomainHealth : undefined;
  const checkAgain = useEventCallback((item: DomainItem) => {
    if (!checkHealth || !editing) return;
    void press(async () => {
      const checked = await checkHealth({ environmentId: props.environmentId,
        domainId: item.domain.id, targetLinkId: item.domain.targetLinkId,
        preferCertificate: item.health?.needsYou?.cause === 'certificate' });
      // No saved check covers this Domain (a Named Tunnel route is never enrolled): its own check answers.
      return checked.ok ? checked : editing.actions.verifyDomain(domainOperands(props.environmentId, editing, item));
    });
  });
  const remove = useEventCallback(async (item: DomainItem, address: string) => {
    if (!editing) return;
    const confirmed = await Modal.confirm(t('projects.deployments.domainRemove'), address, {
      confirmText: t('common.remove'), destructive: true,
    });
    if (confirmed) await press(() => editing.actions.removeDomain(domainOperands(props.environmentId, editing, item), { confirmed: true }));
  });
  const adopt = useEventCallback((item: DomainItem, recovery: DeploymentDomainCloudflareRecoveryV1) => {
    if (!editing?.targetLink) return;
    const targetLink = editing.targetLink;
    void press(() => {
      const input = { ...domainOperands(props.environmentId, editing, item), targetLinkId: targetLink.id,
        expectedTargetLinkRevision: targetLink.revision };
      // Prepared content already owns the connector facts; the host resumes that exact tunnel.
      if (item.content.cloudflarePreparation) {
        if (item.domain.contentArtifactId === null) return Promise.resolve({ ok: false as const, error: 'deployment_content_unavailable' });
        return editing.actions.addDomain({ ...input, contentArtifactId: item.domain.contentArtifactId,
          contentHeaderVersion: item.domain.contentHeaderVersion, contentBodyVersion: item.domain.contentBodyVersion });
      }
      // Preparation may have failed before it persisted. Change the original explicit choice to Adopt,
      // keeping the credential, zone, connector and route inputs for the same reviewed Add Action.
      const ingress = item.content.ingress;
      const config = ingress?.config;
      const controller = isRecord(config) ? config.controller : null;
      const tunnel = isRecord(controller) ? controller.tunnel : null;
      if (!ingress || !isRecord(config) || !isRecord(controller) || !isRecord(tunnel) || typeof tunnel.name !== 'string') {
        throw new Error(t('projects.deployments.domainIngressChoose'));
      }
      return editing.actions.addDomain({ ...input, content: { ...item.content, ingress: { ...ingress,
        config: { ...config, controller: { ...controller, tunnel: { kind: 'adopt', tunnelId: recovery.tunnelId, name: tunnel.name } } } } } });
    });
  });
  const configureChecks = useEventCallback((item: DomainItem) => setCheckSetup({ item }));
  const choose = useEventCallback((item: DomainItem, role: DomainCredentialRole) => { void chooseCredential(item, role); });
  const canBind = setBindings !== undefined && content !== null;
  const missingFor = React.useCallback((item: DomainItem) => missingCredentials(item, bound), [bound]);
  const canCheck = manage && !!editing && !!props.healthSetup;
  const addDnsRecords = useEventCallback((item: DomainItem) => setDnsFor(item));
  const canWriteDns = manage && !!editing?.actions.createDomainDns && !!editing.actions.inspectPlatformTarget;
  const canVerify = deploy && !!editing;
  const canRemove = manage && !!editing;
  const rowActions = React.useMemo<DeploymentDomainRowActions | null>(() => canVerify || canRemove || canBind ? {
    ...(canVerify ? { verify } : {}), ...(canRemove ? { remove } : {}), ...(checkHealth ? { checkAgain } : {}),
    ...(canAdd ? { adopt } : {}), ...(canCheck ? { configureChecks } : {}),
    ...(canBind ? { missingCredentials: missingFor, chooseCredential: choose } : {}),
    ...(canWriteDns ? { addDnsRecords } : {}),
  } : null, [addDnsRecords, adopt, canAdd, canBind, canCheck, canRemove, canVerify, canWriteDns, checkAgain, checkHealth, choose, configureChecks, missingFor, remove, verify]);
  // An add's outcome shows inside the open form, beside the Add domain the person pressed.
  const addOutcome = adding && change.outcomeAt === ADD_AT;
  const dnsOutcome = dnsFor !== null && change.outcomeAt === DNS_AT;
  const addAction = canAdd && !adding ? (
    <SectionActionButton
      testID="project-deployments.environment.domains.add"
      title={t('projects.deployments.editors.addAddress')}
      icon="plus"
      onPress={() => setAdding(true)}
    />
  ) : undefined;
  // "3 domains" and what the list says about each (lab `envDom`); the list draws its own sheet.
  // + Add domain opens the form inline in this section and an empty list is one plain line (pfc-redesign dDomains KEEP).
  // The built-in address already fills the list; "no domains yet" would contradict the row above it.
  const tabStateShown = !(domains.result.status === 'empty' && (unavailableDockerDesktop || adding || addresses.length > 0));
  // The list draws its own sheet; with no list, the section's sheet holds its one line (dDomains KEEP: a bordered
  // "No domains yet" row).
  const listShown = items.length > 0 || addresses.length > 0;
  return (
    <ItemGroup
      testID="project-deployments.environment.domains"
      // Addresses, and who can reach each (lab servers-ia R3 q9a); the list says how many.
      title={t('projects.deployments.editors.addressesTitle')}
      description={t('projects.deployments.editors.domainsLede')}
      action={addAction}
      {...(listShown || !tabStateShown ? { surface: 'none' as const } : {})}
    >
      {unavailableDockerDesktop ? (
        <SurfaceStateCard testID="project-deployments.environment.domains.unavailableDockerDesktop"
          size="line" kind="empty" title={t('projects.deployments.review.domainsUnavailable')} />
      ) : null}
      {needsOutsideController ? (
        <Item testID="project-deployments.environment.domains.coverage.controller"
          title={props.onChooseController ? t('projects.deployments.changeController') : t('projects.deployments.controllerRow')}
          subtitle={t('projects.deployments.editors.outsideCheckNeedsController')}
          mode={props.onChooseController ? 'interactive' : 'info'}
          onPress={props.onChooseController} />
      ) : null}
      {change.followup ? (
        <SurfaceStateCard testID="project-deployments.environment.domains.coverage.unavailable"
          kind="warning" size="line" title={t('projects.deployments.services.addCheckFailed')}
          reason={readDeploymentRefusalRecovery(change.followup.errorCode, undefined, undefined,
            change.followup.failureCause?.errorCode, { failureCause: change.followup.failureCause })?.remedy}
          diagnosticCode={change.followup.errorCode} />
      ) : null}
      {cleanupWarnings.length ? (
        <SurfaceStateCard testID="project-deployments.environment.domains.cleanupWarning"
          kind="warning" size="line" title={t('projects.deployments.receipt.cleanupWarningTitle')}
          reason={describeDeploymentCleanupWarnings(cleanupWarnings,
            machineId => cleanupMachineNames[machineId] ?? t('projects.deployments.aMachine'))} />
      ) : null}
      {outcome && editing && !addOutcome && !dnsOutcome ? (
        <DeployOutcomeBanner
          controller={change.banner}
          machine={editing.machine}
          copy="domain"
        />
      ) : null}
      {adding && editing?.targetLink ? (
        <DomainAddForm
          draftKey={draftKey}
          phone={props.phone === true}
          busy={running}
          taken={items.flatMap(item => item.content.hostname ? [item.content.hostname] : [])}
          generatedDomains={editing.generatedDomains === true}
          recordedIngress={content?.ingress}
          provider={editing.targetLink.provider}
          inspect={editing.actions.inspectPlatformTarget}
          services={services}
          initialService={content ? initialDomainService(content, services.length > 0 ? services : editing.deployedServices ?? NO_SERVICES) : null}
          machine={editing.machine}
          routeExports={routeExports}
          credentials={setBindings !== undefined}
          notice={addOutcome && outcome ? (
            <DeployOutcomeBanner controller={change.banner} machine={editing.machine} copy="domainAdd" placement="inline" />
          ) : null}
          onCancel={() => setAdding(false)}
          checkDns={editing.actions.previewDomainDns ? async (content) => {
            const link = editing.targetLink!;
            return editing.actions.previewDomainDns!({ environmentId: props.environmentId,
              expectedRevision: editing.environmentRevision, targetLinkId: link.id,
              expectedTargetLinkRevision: link.revision, content });
          } : undefined}
          offerAddress={editing.actions.offerDomainAddress ? async (content) => {
            const link = editing.targetLink!;
            return editing.actions.offerDomainAddress!({ environmentId: props.environmentId,
              expectedRevision: editing.environmentRevision, targetLinkId: link.id,
              expectedTargetLinkRevision: link.revision, content });
          } : undefined}
          temporaryWorkloads={editing.temporaryWorkloads}
          offerTemporaryAddress={editing.actions.offerTemporaryDomainAddress ? async (content) => {
            const link = editing.targetLink!;
            return editing.actions.offerTemporaryDomainAddress!({ environmentId: props.environmentId,
              expectedRevision: editing.environmentRevision, targetLinkId: link.id,
              expectedTargetLinkRevision: link.revision, content });
          } : undefined}
          onProviderApproval={(url) => void requestOpenExternalUrl(url, { serverId, expectedAccountId: props.controller.scope.accountId })}
          onAdd={async (content) => {
            const link = editing.targetLink!;
            // The filled-in form is the confirmation.
            const added = await press(() => editing.actions.addDomain({
              environmentId: props.environmentId,
              expectedRevision: editing.environmentRevision,
              targetLinkId: link.id,
              expectedTargetLinkRevision: link.revision,
              content,
            }, { confirmed: true }), ADD_AT);
            if (added) setAdding(false);
          }}
        />
      ) : null}
      {items.length > 0 || addresses.length > 0 ? <DeploymentDomainsList
        testID="project-deployments.environment.domains.list"
        items={rowItems}
        accountId={props.controller.scope.accountId}
        serverId={props.controller.scope.serverId}
        demand={props.demand}
        ownMachineId={props.ownMachineId ?? null}
        machineName={editing?.machine ?? null}
        disabled={running}
        actions={rowActions}
        builtInAddresses={addresses}
      /> : null}
      {canWriteDns && dnsFor?.content.hostname && editing?.actions.createDomainDns && editing.actions.inspectPlatformTarget ? (
        <DomainDnsRecordsForm
          key={dnsFor.domain.id}
          hostname={dnsFor.content.hostname}
          busy={running}
          inspect={editing.actions.inspectPlatformTarget}
          notice={dnsOutcome && outcome ? (
            <>
              <DeployOutcomeBanner controller={change.banner} machine={editing.machine} copy="domainDns" placement="inline" />
              {outcome.kind === 'refused' ? <DomainDnsRecordOutcomes details={outcome.failure?.details} /> : null}
            </>
          ) : null}
          onCancel={() => setDnsFor(null)}
          onCreate={async (dns) => {
            const created = await press(async () => settleDomainDnsRecords(await editing.actions.createDomainDns!({
              environmentId: props.environmentId, expectedRevision: editing.environmentRevision, domainId: dnsFor.domain.id,
              expectedDomainRevision: dnsFor.domain.revision, dns })), DNS_AT);
            if (created) setDnsFor(null);
          }}
        />
      ) : null}
      {canCheck && checkSetup && props.healthSetup ? <AddCheckSetup
        testID="project-deployments.environment.domains.check-setup"
        onClose={() => setCheckSetup(null)}
        lifetime={props.healthSetup.lifetime}
        deploymentEnvironment={props.healthSetup.deploymentEnvironment}
        seed={subjectStarterEventSeed('addCheck', {
          subject: { kind: 'environment', environmentId: props.environmentId, machineId: props.healthSetup.controllerMachineId },
          controllerMachineId: props.healthSetup.controllerMachineId,
          domain: { domainId: checkSetup.item.domain.id, targetLinkId: checkSetup.item.domain.targetLinkId },
        })}
      /> : null}
      {!tabStateShown ? null : <DeploymentTabState
        result={domains.result}
        testID="project-deployments.environment.domains"
        errorTitle={t('projects.deployments.domainsErrorTitle')}
        emptyTitle={t('projects.deployments.domainsEmpty')}
        emptyReason={canAdd ? t('projects.deployments.domainsEmptyBody') : undefined}
      />}
      {domains.hasPreviousPage || domains.hasNextPage ? (
        <View style={styles.paging}>
          {domains.hasPreviousPage ? (
            <SectionActionButton
              testID="project-deployments.environment.domains.previous"
              title={t('projects.deployments.pagePrevious')}
              icon="caret-left"
              onPress={domains.previousPage}
            />
          ) : null}
          {domains.hasNextPage ? (
            <SectionActionButton
              testID="project-deployments.environment.domains.next"
              title={t('projects.deployments.pageNext')}
              icon="caret-right"
              onPress={() => domains.nextPage()}
            />
          ) : null}
        </View>
      ) : null}
    </ItemGroup>
  );
}

/**
 * Where a new address points first: the only declared stored service, or the primary app. When there is a choice,
 * a database (including a database marked primary) still requires explicit selection.
 */
function initialDomainService(content: EnvironmentContent, known: readonly string[]): string | null {
  const { definition } = content;
  if (definition.kind === 'stored' && known.length === 1) return known[0]!;
  const primary = (definition.kind === 'stored' ? definition.primaryService : definition.compose?.primaryService) ?? null;
  const databases = new Set(content.template?.data?.map((data) => data.service) ?? []);
  if (primary && !databases.has(primary)) return primary;
  const apps = known.filter((name) => !databases.has(name));
  return apps.length === 1 ? apps[0]! : null;
}

/** The Compose services the definition selects; an empty selection (every service) names none, so Service stays typed. */

function composeServices(content: EnvironmentContent): readonly string[] {
  const { definition } = content;
  const selected = definition.kind === 'stored' ? definition.services : definition.compose?.services;
  return selected && selected.length > 0 ? selected : NO_SERVICES;
}

/** The credentials an address's own content asks for (basic auth, your certificate) that no binding supplies yet. */
function missingCredentials(item: DomainItem, bound: ReadonlySet<string>): readonly DomainCredentialRole[] {
  const needed: DomainCredentialRole[] = [
    ...(item.content.basicAuth ? ['basicAuth' as const] : []),
    ...(item.content.tls?.kind === 'custom' ? ['certificateChain' as const, 'privateKey' as const] : []),
  ];
  return needed.filter(role => !bound.has(credentialKey(item.domain.id, role)));
}

/** The exact address and the revisions a Remove or Check again is admitted against. */
function domainOperands(environmentId: string, editing: DeploymentDomainEditing, item: DomainItem) {
  return {
    environmentId,
    domainId: item.domain.id,
    expectedRevision: editing.environmentRevision,
    expectedDomainRevision: item.domain.revision,
  };
}

/**
 * Add a domain (lab r3 `domains/add`): the address, then where it leads — service, container port and path on one
 * line on wide screens — then the page Happier checks from outside. Add domain stays off until the address can work.
 */
function DomainAddForm(
  props: Readonly<{
    /** Where this form keeps what was typed while it is open (`useInlineAddDraftField`). */
    draftKey: string | null;
    phone: boolean;
    busy: boolean;
    taken: readonly string[];
    generatedDomains: boolean;
    recordedIngress?: DeploymentEnvironmentContentV1['ingress'];
    provider?: DeploymentTargetLinkContentV1 | null;
    inspect?: DomainIngressInspection;
    /** The definition's selected Compose services; empty means Service is typed. */
    services: readonly string[];
    /** The service a new address starts on; null leaves Service to the person. */
    initialService: string | null;
    /** The Machine the Environment's own route (Caddy) serves from. */
    machine: string;
    /** Ports known per service, declared or observed; a service without one keeps Port typed. */
    routeExports: readonly RouteExport[];
    /** Basic auth and your own certificate need a credential chosen on the address afterwards. */
    credentials: boolean;
    /** The last add's outcome, drawn above the form's actions. */
    notice: React.ReactNode;
    onCancel: () => void;
    /** The native DNS check of this exact draft (verify Action, preview mode); absent where the route is not native. */
    checkDns?: (content: DeploymentDomainContentV1) => Promise<DeploymentDomainDnsPreviewResultV1>;
    offerAddress?: (content: DomainAddressDraft) => Promise<DomainAddressOffer>;
    temporaryWorkloads?: readonly TemporaryWorkload[];
    offerTemporaryAddress?: (content: DeploymentDomainContentV1) => Promise<TemporaryDomainOffer>;
    onProviderApproval: (url: string) => void;
    onAdd: (content: DeploymentDomainContentV1) => void | Promise<void>;
  }>,
) {
  const sectionInset = useBareContentInsetPx();
  const [choice, setChoiceDraft] = useInlineAddDraftField<AddressChoice>(props.draftKey, 'addressChoice', 'own');
  const [temporaryMachine, setTemporaryMachine] = useInlineAddDraftField<string | null>(props.draftKey, 'temporaryMachine', null);
  const offerTemporaryAddress = props.offerTemporaryAddress;
  const workloads = props.temporaryWorkloads;
  const temporaryOptions = offerTemporaryAddress && workloads && workloads.length > 0;
  const provider = props.provider !== undefined;
  // A free name (Caddy, the Machine's IP) and a wildcard child come from the Environment's own route only.
  const generatedNames = !provider && props.recordedIngress?.kind !== 'cloudflareTunnel' && props.offerAddress !== undefined;
  const audiences: ReadonlyArray<Readonly<{ id: AddressAudience; choices: readonly AddressChoice[] }>> = [
    { id: 'anyone', choices: [
      ...(props.generatedDomains ? ['assigned' as const] : []),
      ...(generatedNames ? ['free' as const, 'wildcard' as const] : []),
      ...(temporaryOptions ? ['cloudflareQuick' as const] : []),
    ] },
    { id: 'tailnet', choices: temporaryOptions ? ['tailscaleServe' as const] : [] },
    { id: 'own', choices: ['own' as const] },
  ];
  const offered = audiences.flatMap(audience => audience.choices);
  const chosen: AddressChoice = offered.includes(choice) ? choice : 'own';
  const temporaryProvider = chosen === 'cloudflareQuick' || chosen === 'tailscaleServe' ? chosen : null;
  const generated = chosen === 'free' || chosen === 'wildcard';
  const workload = workloads?.length === 1 ? workloads[0] : workloads?.find(({ id }) => id === temporaryMachine);
  const assigned = chosen === 'assigned';
  const [hostname, setHostname] = useInlineAddDraftField(props.draftKey, 'hostname', '');
  const [selectedOffer, setSelectedOffer] = useInlineAddDraftField<DomainAddressChoice | null>(props.draftKey, 'selectedAddressOffer', null);
  // A name typed for your own domain and a generated one never carry across choices.
  const setChoice = (next: AddressChoice) => {
    if (next === chosen) return;
    if (generated || next === 'free' || next === 'wildcard') { setHostname(''); setSelectedOffer(null); }
    setChoiceDraft(next);
  };
  const [wildcardSuffix, setWildcardSuffix] = useInlineAddDraftField(props.draftKey, 'wildcardSuffix', '');
  const suffix = wildcardSuffix.trim();
  const host = hostname.trim().toLowerCase();
  const [committedHostname, setCommittedHostname] = React.useState(host);
  const initialService = props.services.length === 0 || props.services.includes(props.initialService ?? '')
    ? props.initialService ?? '' : '';
  const [target, setTarget] = useInlineAddDraftField<Readonly<{
    selectedService: string | null;
    /** A typed port has no service: it stays when Service changes. A picked or emptied one belongs to its service. */
    enteredPort: Readonly<{ service: string | null; value: string }> | null;
  }>>(props.draftKey, 'target', { selectedService: null, enteredPort: null });
  const service = target.selectedService ?? initialService;
  const changeService = (next: string) => {
    setTarget(current => next === (current.selectedService ?? initialService)
      ? current
      : { selectedService: next, enteredPort: current.enteredPort?.service === null ? current.enteredPort : null });
  };
  const setPort = (value: string, typed: boolean) => {
    setTarget(current => ({
      ...current,
      enteredPort: { service: typed && value ? null : current.selectedService ?? initialService, value },
    }));
  };
  const [path, setPath] = useInlineAddDraftField(props.draftKey, 'path', '');
  const [checkPath, setCheckPath] = useInlineAddDraftField(props.draftKey, 'checkPath', '');
  const [checkStatus, setCheckStatus] = useInlineAddDraftField(props.draftKey, 'checkStatus', '');
  const [advanced, setAdvanced] = useInlineAddDraftField(props.draftKey, 'advanced', false);
  const [redirectTo, setRedirectTo] = useInlineAddDraftField(props.draftKey, 'redirectTo', '');
  const [certificate, setCertificate] = useInlineAddDraftField<'managed' | 'custom'>(props.draftKey, 'certificate', 'managed');
  const [basicAuthUser, setBasicAuthUser] = useInlineAddDraftField(props.draftKey, 'basicAuthUser', '');
  const servicePorts = React.useMemo(() => [...new Set(props.routeExports
    .filter(item => item.service === service).map(item => item.containerPort))], [props.routeExports, service]);
  const declaredPorts = React.useMemo(() => [...new Set(props.routeExports.map(item => item.containerPort))], [props.routeExports]);
  // Port is what the person typed, their entry for this Service, or its one known container port.
  const typedPort = target.enteredPort?.service === null;
  const port = target.enteredPort && (typedPort || target.enteredPort.service === service) ? target.enteredPort.value
    : servicePorts.length === 1 ? String(servicePorts[0]) : '';
  const [ingressMode, setIngressMode] = useInlineAddDraftField<IngressMode>(props.draftKey, 'ingressMode', props.recordedIngress?.kind === 'cloudflareTunnel' ? 'cloudflare' : 'environment');
  const needsZone = props.provider?.providerEnvironment?.selection.kind === 'script';
  const principal = props.provider?.credentialPrincipal;
  const linkedZone = needsZone ? principal?.kind === 'account' && principal.target.kind === 'account'
    && props.provider?.providerIdentity ? { credentialRef: principal.target.account, accountId: props.provider.providerIdentity.providerAccountId } : null : undefined;
  const needsSelection = chosen === 'own' && !provider && (props.recordedIngress?.kind === 'cloudflareTunnel' || ingressMode === 'cloudflare');
  const { selection: ingress, zone, fields: ingressFields, advancedFields: ingressAdvanced, prerequisite: ingressPrerequisite } = useDeploymentDomainIngressFields({
    hostname: host, committedHostname, busy: props.busy, inspect: props.inspect, enabled: needsSelection || needsZone, linkedZone,
  });
  const containerPort = Number(port);
  const portValid = /^\d+$/.test(port) && containerPort >= 1 && containerPort <= 65535;
  const offerAddress = generated ? props.offerAddress : undefined;
  const temporaryDraft = temporaryProvider && workload && service.trim() && portValid ? {
    hostname: null, target: { service: service.trim(), containerPort },
    ingress: { provider: { kind: 'builtin' as const, id: temporaryProvider }, config: { machineId: workload.id }, credentialRefs: [] },
  } : null;
  const temporaryKey = temporaryDraft ? JSON.stringify(temporaryDraft) : null;
  const [temporaryInspection, setTemporaryInspection] = React.useState<Readonly<{ key: string; offer: TemporaryDomainOffer | null }>>();
  const currentTemporaryInspection = temporaryInspection?.key === temporaryKey ? temporaryInspection : undefined;
  const temporaryOffer = currentTemporaryInspection?.offer;
  const approvalUrl = temporaryOffer?.status === 'unavailable' ? temporaryOffer.approvalUrl : undefined;
  // The other provider is the way on only when this one refused; a service that can't be reached fails through either.
  const originRefused = temporaryOffer?.status === 'unavailable'
    && (temporaryOffer.reason === 'origin_unreachable' || temporaryOffer.reason === 'temporary_domain_origin_unavailable');
  const otherProvider = temporaryProvider && !originRefused
    ? LOCAL_SERVICE_TEMPORARY_PROVIDERS_V1.find(id => id !== temporaryProvider) : undefined;
  const checkingTemporary = currentTemporaryInspection?.offer === null;
  // What the open form says now: a check answers later, and must not add what the person changed or cancelled meanwhile.
  const current = React.useRef<Readonly<{ key: string | null; onAdd: typeof props.onAdd }> | null>(null);
  React.useLayoutEffect(() => {
    current.current = { key: temporaryKey, onAdd: props.onAdd };
    return () => { current.current = null; };
  });
  const latestCheck = React.useRef(0);
  /** One press: the address is added only once its provider can serve it; a refusal keeps the form and says why. */
  const checkAndAddTemporary = async () => {
    if (!offerTemporaryAddress || !temporaryDraft || !temporaryKey) return;
    const check = ++latestCheck.current;
    setTemporaryInspection({ key: temporaryKey, offer: null });
    const offer = await offerTemporaryAddress(temporaryDraft)
      .catch((error: unknown): TemporaryDomainOffer => ({ status: 'unavailable', reason: readDiagnosticCode(error) }));
    if (check !== latestCheck.current) return;
    setTemporaryInspection(offer.status === 'available' ? undefined : { key: temporaryKey, offer });
    if (offer.status === 'available' && current.current?.key === temporaryKey) void current.current.onAdd(temporaryDraft);
  };
  const routePath = path.trim();
  // The outside check is optional: left empty, the Domain owner checks / and accepts any answer below 500.
  const checkPathText = checkPath.trim();
  const checkStatusText = checkStatus.trim();
  const healthCheck = checkPathText || checkStatusText ? DeploymentDomainHealthCheckV1Schema.safeParse({ path: checkPathText || '/',
    ...(checkStatusText ? { expectStatus: Number(checkStatusText) } : {}) }) : null;
  const checkValid = healthCheck === null || healthCheck.success && (!checkStatusText || /^\d+$/.test(checkStatusText));
  const duplicate = props.taken.includes(host);
  const pathValid = routePath === '' || routePath.startsWith('/');
  const redirect = redirectTo.trim();
  const user = basicAuthUser.trim();
  const ready = !props.busy && (temporaryProvider ? temporaryDraft !== null && !checkingTemporary : assigned
    || host.length > 0 && !duplicate && (provider ? !needsZone || !!zone
      : service.trim().length > 0 && portValid && pathValid && checkValid && (!needsSelection || !!ingress)));
  // A disabled Add domain names the first field it still needs (zone and tunnel choices say so in their own rows).
  // A generated name's next step is its own Generate button, not a field.
  const missingField = temporaryProvider || assigned || props.busy || duplicate || ingressPrerequisite ? null
    : host.length === 0 ? generated ? null : t('projects.deployments.domainFieldHost')
    : provider ? null
    // Until the tunnel's zone is chosen (or Cloudflare connected) that row is the blocker and says so itself (R14-D11).
    : needsSelection && !ingress ? null
    : service.trim().length === 0 ? t('projects.deployments.domainFieldService')
    : !portValid ? t('projects.deployments.domainFieldPort')
    : !pathValid ? t('projects.deployments.domainFieldPath')
    : !checkValid ? t('projects.deployments.domainFieldCheck')
    : null;
  // The one content this form adds, and the one the DNS check inspects.
  const draft = (): DeploymentDomainContentV1 | null => {
    if (temporaryProvider) return temporaryDraft;
    if (assigned) return { hostname: null, target: { kind: 'provider' } };
    if (host.length === 0 || duplicate) return null;
    if (provider) return needsZone && !zone ? null : { hostname: host, target: { kind: 'provider', ...(zone ? { zone } : {}) } };
    if (!checkValid || !(service.trim().length > 0 && portValid && pathValid && (!needsSelection || !!ingress))) return null;
    return {
      hostname: host,
      ...(offerAddress && selectedOffer && host === selectedOffer.hostname ? {
        addressKind: 'addressKind' in selectedOffer ? selectedOffer.addressKind : 'generatedCaddy' as const,
      } : {}),
      target: {
        service: service.trim(),
        containerPort,
        ...(routePath ? { path: routePath } : {}),
        ...(redirect ? { redirectTo: redirect } : {}),
      },
      ...(healthCheck?.success ? { healthCheck: healthCheck.data } : {}),
      ...(needsSelection && ingress ? { ingress } : {}),
      ...(props.credentials && !needsSelection && certificate === 'custom' ? { tls: { kind: 'custom' as const } } : {}),
      ...(props.credentials && user ? { basicAuth: { username: user } } : {}),
    };
  };
  const checkDraft = draft();
  const checkPlan = checkDraft && projectDeploymentDomainDraftCheckV1(checkDraft.target.kind,
    needsSelection ? 'cloudflareTunnel' : props.recordedIngress?.kind);
  const dnsDraft = checkPlan?.kind === 'machineDns' && typeof checkDraft?.hostname === 'string'
    ? { ...checkDraft, hostname: checkDraft.hostname } : null;
  return (
    <InlineAddExpander
      isOpen
      onOpenChange={(next) => {
        if (!next) props.onCancel();
      }}
      title={t('projects.deployments.editors.addAddress')}
      trigger={null}
      expandedContainerStyle={{ paddingHorizontal: sectionInset }}
      onCancel={props.onCancel}
      onSave={() => {
        if (temporaryProvider) return void (ready && checkAndAddTemporary());
        const content = draft();
        if (ready && content) void props.onAdd(content);
      }}
      saveDisabled={!ready}
      saving={props.busy || checkingTemporary}
      savingLabel={checkingTemporary ? t('projects.deployments.addChecking') : undefined}
      cancelLabel={t('common.cancel')}
      saveLabel={t('projects.deployments.editors.addAddress')}
      saveTestID="project-deployments.environment.domains.add.save"
      cancelTestID="project-deployments.environment.domains.add.cancel"
    >
      <View style={styles.form}>
        {offered.length > 1 ? audiences.filter(audience => audience.choices.length > 0).map(audience => (
          <FieldItem key={audience.id} label={t(AUDIENCE_TITLE[audience.id])}>
            <SelectionTiles<AddressChoice> testIdPrefix={CHOICE_AT} accessibilityLabel={t(AUDIENCE_TITLE[audience.id])}
              density="compact" maximumColumns={1} subtitleLines={0}
              options={audience.choices.map(id => ({ id, ...describeAddressChoice(id), disabled: props.busy }))}
              value={audience.choices.includes(chosen) ? chosen : null} onChange={next => { if (next) setChoice(next); }} />
          </FieldItem>
        )) : null}
        {chosen === 'own' ? <FieldItem label={t('projects.deployments.domainFieldHost')}>
          <FieldTextInput
            testID="project-deployments.environment.domains.add.host"
            value={hostname}
            onChangeText={next => { setSelectedOffer(null); setHostname(next); }}
            onBlur={() => setCommittedHostname(host)}
            autoCapitalize="none"
            autoFocus
            accessibilityLabel={t('projects.deployments.domainFieldHost')}
            placeholder="docs.example.com"
            error={duplicate ? t('projects.deployments.domainExists') : null}
          />
        </FieldItem> : null}
        {chosen === 'own' && !provider && !props.recordedIngress ? (
          <>
            <FieldItem label={t('projects.deployments.editors.reachThrough')}>
              {/* Two places visitors reach, each with what it opens (lab d2 `adddomain`): tiles, not a two-item menu. */}
              <SelectionTiles<IngressMode> testIdPrefix="project-deployments.environment.domains.add.ingress.mode"
                accessibilityLabel={t('projects.deployments.editors.reachThrough')}
                density="compact" subtitleLines={0} minimumTileWidth={220}
                options={[
                  { id: 'environment', icon: 'globe', disabled: props.busy,
                    title: t('projects.deployments.editors.reachCaddy', { machine: props.machine }),
                    subtitle: t('projects.deployments.editors.reachCaddyBody') },
                  { id: 'cloudflare', icon: 'cloud', disabled: props.busy,
                    title: t('projects.deployments.domainIngressTitle'),
                    subtitle: t('projects.deployments.editors.reachTunnelBody') },
                ]}
                value={ingressMode} onChange={next => { if (next) setIngressMode(next); }} />
            </FieldItem>
          </>
        ) : null}
        {chosen === 'own' ? ingressFields : null}
        {!provider && !ingressPrerequisite ? <>
        <View style={props.phone ? styles.stack : styles.route}>
          <FieldItem label={t('projects.deployments.domainFieldService')} style={props.phone ? undefined : styles.routeService}>
            {props.services.length > 0 ? (
              <ValueFieldSelect testID="project-deployments.environment.domains.add.service" fill
                label={t('projects.deployments.domainFieldService')} placeholder={t('common.choose')}
                items={props.services.map(name => ({ id: name, title: name }))}
                selectedId={service || null}
                onSelect={changeService}
                disabled={props.busy} />
            ) : <FieldTextInput
              testID="project-deployments.environment.domains.add.service"
              value={service}
              onChangeText={changeService}
              monospace
              autoCapitalize="none"
              accessibilityLabel={t('projects.deployments.domainFieldService')}
              placeholder="web"
            />}
          </FieldItem>
          <FieldItem label={t('projects.deployments.domainFieldPort')} style={props.phone ? undefined : styles.routePort}>
            {/* One declared port is prefilled into the editable field; a menu only when there is a choice. */}
            {servicePorts.length > 1 && !typedPort ? (
              <ValueFieldSelect testID="project-deployments.environment.domains.add.port" fill placeholder={t('common.choose')}
                label={t('projects.deployments.domainFieldPort')}
                items={servicePorts.map(value => ({ id: String(value), title: String(value) }))}
                selectedId={port || null}
                onSelect={value => setPort(value, false)}
                disabled={props.busy} />
            ) : <FieldTextInput
              testID="project-deployments.environment.domains.add.port"
              value={port}
              onChangeText={(next) => setPort(next.replace(/[^0-9]/g, ''), true)}
              monospace
              keyboardType="number-pad"
              accessibilityLabel={t('projects.deployments.domainFieldPort')}
              // A port this Environment declares, never an invented example (R14-D11).
              placeholder={declaredPorts.length === 1 ? String(declaredPorts[0]) : undefined}
            />}
          </FieldItem>
        </View>
        {temporaryProvider ? <>
          {workloads && workloads.length > 1 ? <FieldItem label={t('projects.deployments.domainTemporaryWorkload')}>
            <ValueFieldSelect testID={`${TEMPORARY_AT}.workload`} fill
              label={t('projects.deployments.domainTemporaryWorkload')} placeholder={t('common.choose')}
              items={workloads} selectedId={workload?.id ?? null} onSelect={setTemporaryMachine} disabled={props.busy} />
          </FieldItem> : null}
          {temporaryOffer?.status === 'unavailable' ? <SurfaceStateCard testID={`${TEMPORARY_AT}.unavailable`} size="line" kind="unavailable"
            title={temporaryOffer.reason === 'origin_unreachable' ? t('projects.deployments.domainTemporaryOriginUnreachable')
              : temporaryOffer.reason === 'temporary_domain_origin_unavailable'
                ? t('projects.deployments.editors.domainTemporaryServiceNotRunning', { service: service.trim(), port: containerPort })
              : resolveLocalServicePublicPreviewPolicyReasonText(temporaryOffer.reason) ?? t('localServices.publicPreview.temporary.providerUnavailable')}
            diagnosticCode={temporaryOffer.reason}
            // Its next step: the provider's own approval page when it gave one, otherwise the other provider.
            action={approvalUrl ? { label: t('common.open'), onPress: () => props.onProviderApproval(approvalUrl) }
              : otherProvider ? { label: t('projects.deployments.editors.domainTryProvider', {
                provider: temporaryAddressProviderLabel(otherProvider) }), onPress: () => setChoice(otherProvider) } : undefined} /> : null}
        </> : null}
        {offerAddress ? <>
          {chosen === 'wildcard' ? <FieldItem label={t('projects.deployments.editors.domainWildcardSuffix')}>
            <FieldTextInput testID="project-deployments.environment.domains.add.wildcard-suffix"
              accessibilityLabel={t('projects.deployments.editors.domainWildcardSuffix')} placeholder="preview.example.com"
              autoCapitalize="none" value={wildcardSuffix} onChangeText={setWildcardSuffix} />
          </FieldItem> : null}
          {selectedOffer && host === selectedOffer.hostname ? <SurfaceStateCard testID="project-deployments.environment.domains.add.chosen"
            size="line" kind="success" title={host}
            reason={t(chosen === 'wildcard' ? 'projects.deployments.editors.domainWildcardCaveat' : 'projects.deployments.editors.domainGeneratedCaveat')} /> : null}
          <GeneratedDomainOffer key={JSON.stringify([chosen, service, containerPort, suffix])} wildcard={chosen === 'wildcard'}
            busy={props.busy || !portValid || !service.trim() || (chosen === 'wildcard' && suffix.length === 0)} request={() => offerAddress({
              hostname: null, target: { service: service.trim(), containerPort }, ...(chosen === 'wildcard' && suffix ? { wildcardSuffix: suffix } : {}),
            })}
            choose={choice => { setHostname(choice.hostname); setSelectedOffer(choice); setCommittedHostname(choice.hostname); }} />
        </> : null}
        {/* The simple link flow is address, where it reaches and the app (TUNNEL-LIVE-1119): path, redirect, access and the
            outside check all have defaults, so they wait under Advanced; check page and status share one line. */}
        {!temporaryProvider ? <ExpandableItem testID="project-deployments.environment.domains.add.advanced" expanded={advanced} onExpandedChange={setAdvanced}
          header={state => <Item testID="project-deployments.environment.domains.add.advanced.header" {...state.headerProps}
            title={t('projects.deployments.domainIngressAdvanced')} />}
        >
        {/* The form's own field rhythm: a hint never sits against the next label (PAGE-ACCEPT R6-D4). */}
        <View style={styles.form}>
        {ingressAdvanced}
        <FieldItem
          label={t('projects.deployments.domainFieldPath')}
          supportingText={t('projects.deployments.domainPathHint')}
        >
          <FieldTextInput
            testID="project-deployments.environment.domains.add.path"
            value={path}
            onChangeText={setPath}
            monospace
            autoCapitalize="none"
            accessibilityLabel={t('projects.deployments.domainFieldPath')}
            placeholder={t('projects.deployments.domainAllPaths')}
          />
        </FieldItem>
        <FieldItem
          label={t('projects.deployments.editors.redirect')}
          supportingText={t('projects.deployments.editors.redirectHint')}
        >
          <FieldTextInput
            testID="project-deployments.environment.domains.add.redirect"
            value={redirectTo}
            onChangeText={setRedirectTo}
            monospace
            autoCapitalize="none"
            accessibilityLabel={t('projects.deployments.editors.redirect')}
            placeholder="www.example.com"
          />
        </FieldItem>
        {props.credentials ? (
          <>
            {/* Through a tunnel Cloudflare answers visitors with its own certificate; the choice applies to Caddy only. */}
            {needsSelection ? null : <FieldItem label={t('projects.deployments.editors.certificate')}>
              <SegmentedTabBar<'managed' | 'custom'>
                testIDPrefix="project-deployments.environment.domains.add.certificate"
                accessibilityLabel={t('projects.deployments.editors.certificate')}
                compact
                segmentSizing="content"
                role="radiogroup"
                activeTabId={certificate}
                onSelectTab={setCertificate}
                tabs={[
                  { id: 'managed', label: t('projects.deployments.editors.certificateAutomatic') },
                  { id: 'custom', label: t('projects.deployments.editors.certificateOwn') },
                ]}
              />
            </FieldItem>}
            <FieldItem
              label={t('projects.deployments.editors.basicAuthUser')}
              supportingText={t('projects.deployments.editors.basicAuthHint')}
            >
              <FieldTextInput
                testID="project-deployments.environment.domains.add.basicAuth"
                value={basicAuthUser}
                onChangeText={setBasicAuthUser}
                autoCapitalize="none"
                accessibilityLabel={t('projects.deployments.editors.basicAuthUser')}
              />
            </FieldItem>
          </>
        ) : null}
        <View style={props.phone ? styles.stack : styles.route}>
          <FieldItem
            label={t('projects.deployments.domainFieldCheck')}
            supportingText={t('projects.deployments.domainCheckHint')}
            style={props.phone ? undefined : styles.routeService}
          >
            <FieldTextInput
              testID="project-deployments.environment.domains.add.check"
              value={checkPath}
              onChangeText={setCheckPath}
              monospace
              autoCapitalize="none"
              accessibilityLabel={t('projects.deployments.domainFieldCheck')}
              placeholder="/"
            />
          </FieldItem>
          <FieldItem label={t('projects.deployments.domainFieldCheckStatus')} style={props.phone ? undefined : styles.routePort}>
            <FieldTextInput
              testID="project-deployments.environment.domains.add.checkStatus"
              value={checkStatus}
              onChangeText={setCheckStatus}
              monospace
              keyboardType="number-pad"
              accessibilityLabel={t('projects.deployments.domainFieldCheckStatus')}
            />
          </FieldItem>
        </View>
        </View>
        </ExpandableItem> : null}
        </> : null}
        {dnsDraft && props.checkDns ? <DomainDnsCheck content={dnsDraft} machine={props.machine} check={props.checkDns} /> : null}
        {/* A tunnel hostname never reaches the Machine: the check that applies is the record Happier writes and the
            outside check after adding (PAGE-ACCEPT R6-D2), said once instead of a Machine DNS check. */}
        {checkPlan?.kind === 'cloudflareTunnel' && ingress ? (
          <Text testID="project-deployments.environment.domains.add.tunnelCheck" variant="meta" style={styles.needs}>
            {t('projects.deployments.domainTunnelCheckPlan', { host })}
          </Text>
        ) : null}
        {missingField ? (
          <Text testID="project-deployments.environment.domains.add.needs" variant="meta" style={styles.needs}>
            {t('projects.deployments.editors.addNeeds', { field: missingField })}
          </Text>
        ) : null}
        {props.notice ? <View testID="project-deployments.environment.domains.add.outcome">{props.notice}</View> : null}
      </View>
    </InlineAddExpander>
  );
}

type DomainDnsPlacement = NonNullable<ReturnType<typeof useDeploymentDomainIngressFields>['dns']>;

/**
 * Add a provider's pending records where the domain's DNS is hosted: its zone picker and TTL, then one reviewed
 * `deployments.domains.dns.create` press. The records themselves come from the provider; nothing is typed here.
 */
function DomainDnsRecordsForm(props: Readonly<{
  hostname: string;
  busy: boolean;
  inspect: DomainIngressInspection;
  notice: React.ReactNode;
  onCancel: () => void;
  onCreate: (dns: DomainDnsPlacement) => void | Promise<void>;
}>) {
  const { dns, fields } = useDeploymentDomainIngressFields({ hostname: props.hostname, busy: props.busy,
    inspect: props.inspect, enabled: true, dnsRecordsOnly: true });
  return (
    <View testID="project-deployments.environment.domains.dns.form">
      <InlineAddExpander
        isOpen
        onOpenChange={(next) => { if (!next) props.onCancel(); }}
        title={t('projects.deployments.editors.domainDnsTitle', { host: props.hostname })}
        trigger={null}
        onCancel={props.onCancel}
        onSave={() => { if (dns) void props.onCreate(dns); }}
        saveDisabled={!dns || props.busy}
        saving={props.busy}
        cancelLabel={t('common.cancel')}
        saveLabel={t('projects.deployments.editors.domainDnsSave')}
        saveTestID="project-deployments.environment.domains.dns.save"
        cancelTestID="project-deployments.environment.domains.dns.cancel"
      >
        <View style={styles.form}>
          {fields}
          {props.notice}
        </View>
      </InlineAddExpander>
    </View>
  );
}

type DnsCheck = Readonly<{ key: string }> & (
  | Readonly<{ status: 'checking' }>
  | Readonly<{ status: 'checked'; readiness: DeploymentDomainDnsReadinessV1; comparison?: DeploymentDomainDnsComparisonV1 }>
  | Readonly<{ status: 'failed'; code: string }>
);

/**
 * Whether the draft's name reaches this Machine, checked only when the person asks (SOS-GAP-DOMAINS: no request per
 * keystroke). An answer belongs to the exact draft it checked; editing the address shows the question again.
 */
function DomainDnsCheck(props: Readonly<{
  content: DeploymentDomainContentV1 & { hostname: string };
  machine: string;
  check: (content: DeploymentDomainContentV1) => Promise<DeploymentDomainDnsPreviewResultV1>;
}>) {
  const { content, check } = props;
  const key = JSON.stringify(content);
  const [result, setResult] = React.useState<DnsCheck | null>(null);
  const run = React.useCallback(() => {
    setResult({ key, status: 'checking' });
    const settle = (next: DnsCheck) => setResult(previous => previous?.key === key ? next : previous);
    check(content).then(value => settle({ key, status: 'checked', readiness: projectDeploymentDomainDnsReadinessV1(value.dnsHealth),
      comparison: value.dnsComparison }),
      (error: unknown) => settle({ key, status: 'failed', code: readDiagnosticCode(error) }));
  }, [check, content, key]);
  const current = result?.key === key ? result : null;
  const host = content.hostname;
  const vars = { host, machine: props.machine };
  const testID = 'project-deployments.environment.domains.add.dns';
  const again = { label: t('projects.deployments.domainCheckAgain'), onPress: run, testID: `${testID}.action` };
  if (current?.status === 'checking')
    return <SurfaceStateCard testID={`${testID}.checking`} kind="loading" size="line" title={t('projects.deployments.domainDnsUnchecked', vars)} />;
  const state = current?.status === 'failed' ? 'unavailable' : current?.readiness.state ?? 'not_checked';
  const comparison = current?.status === 'checked' ? current.comparison : undefined;
  const mismatch = current?.status === 'checked' && current.readiness.reason === 'dns_mismatch';
  const comparisonDetails = mismatch || comparison?.expectedIpv4 === null
    ? <DomainDnsComparison mismatch={mismatch} comparison={comparison} generated={content.addressKind === 'generatedCaddy'} />
    : null;
  const withComparison = (status: React.ReactNode) => comparisonDetails
    ? <View style={styles.form}>{status}{comparisonDetails}</View> : status;
  switch (state) {
    case 'missing':
      return withComparison(<SurfaceStateCard testID={`${testID}.missing`} kind="warning" size="line" title={t('projects.deployments.domainDnsMissing', { host })}
        reason={t('projects.deployments.domainDnsMissingBody', { machine: props.machine })} action={again} />);
    case 'not_this_machine':
      return withComparison(<SurfaceStateCard testID={`${testID}.elsewhere`} kind="warning" size="line" title={t('projects.deployments.domainDnsElsewhere', vars)}
        reason={mismatch ? undefined : t('projects.deployments.domainDnsElsewhereBody', { machine: props.machine })} action={again} />);
    case 'ready':
      return withComparison(<SurfaceStateCard testID={`${testID}.ready`} kind="success" size="line" title={t('projects.deployments.domainDnsReady', vars)} action={again} />);
    case 'unavailable':
      return withComparison(<SurfaceStateCard testID={`${testID}.unavailable`} kind="unavailable" size="line" title={t('projects.deployments.domainDnsUnavailable', { host })}
        diagnosticCode={current?.status === 'failed' ? current.code : current?.status === 'checked' ? current.readiness.reason ?? undefined : undefined}
        action={again} />);
    default:
      return <SurfaceStateCard testID={`${testID}.unchecked`} kind="empty" size="line" title={t('projects.deployments.domainDnsUnchecked', vars)}
        action={{ label: t('projects.deployments.domainDnsCheck'), onPress: run, testID: `${testID}.action` }} />;
  }
}

function GeneratedDomainOffer(props: Readonly<{
  busy: boolean;
  wildcard: boolean;
  request: () => Promise<DomainAddressOffer>;
  choose: (choice: DomainAddressChoice) => void;
}>) {
  const [offer, setOffer] = React.useState<DomainAddressOffer>();
  const [loading, setLoading] = React.useState(false);
  const [failure, setFailure] = React.useState<string>();
  const id = 'project-deployments.environment.domains.add.offer';
  const ask = async () => {
    setLoading(true);
    setFailure(undefined);
    try { setOffer(await props.request()); }
    catch (error) { setFailure(readDiagnosticCode(error)); }
    finally { setLoading(false); }
  };
  return <View style={styles.form}>
    {offer?.status !== 'available' ? <View style={styles.leading}><RoundButton testID={id} size="small" display="secondary"
      title={t('projects.deployments.editors.domainGenerateAddress')} disabled={props.busy || loading} onPress={() => void ask()} /></View> : null}
    {offer?.status === 'available' ? <>
      <Text variant="meta">{t(props.wildcard ? 'projects.deployments.editors.domainWildcardCaveat' : 'projects.deployments.editors.domainGeneratedCaveat')}</Text>
      {offer.choices.map(choice => {
        const ingressIpv4 = 'ingressIpv4' in choice ? choice.ingressIpv4 : undefined;
        return <Item key={choice.hostname} title={choice.hostname} subtitle={ingressIpv4}
          testID={`${id}.${ingressIpv4 ?? choice.hostname}`} onPress={() => { props.choose(choice); setOffer(undefined); }} />;
      })}
    </> : null}
    {offer?.status === 'unavailable' || failure ? <SurfaceStateCard kind="unavailable" size="line"
      title={t(offer?.status === 'unavailable' && offer.reason === 'invalid_wildcard_suffix'
        ? 'projects.deployments.editors.domainWildcardInvalid' : props.wildcard
          ? 'projects.deployments.editors.domainWildcardUnavailable' : 'projects.deployments.editors.domainGeneratedUnavailable')}
      diagnosticCode={failure} /> : null}
  </View>;
}

function readDiagnosticCode(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? (error as { code?: unknown }).code : null;
  return typeof code === 'string' ? code : 'deployment_unavailable';
}

const styles = StyleSheet.create((theme) => ({
  form: { gap: theme.space.s12 },
  leading: { alignItems: 'flex-start' },
  needs: { color: theme.colors.text.secondary },
  stack: { gap: theme.space.s12 },
  // Service and port share one line on wide screens (lab 1.2 : .8); phones stack them.
  route: { flexDirection: 'row', gap: theme.space.s12, alignItems: 'flex-start' },
  routeService: { flex: 1.2 },
  routePort: { flex: 0.8 },
  paging: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: theme.space.s8,
    paddingVertical: theme.space.s8,
  },
}));
