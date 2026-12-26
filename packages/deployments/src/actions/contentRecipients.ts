import { hasDeploymentArtifactContentV1 } from '@happier-dev/protocol/deployments/deploymentArtifactContentReferenceV1';
import type {
  ActionExecutorContext,
  ActionExecutorDeps,
} from '@happier-dev/protocol/actions/executor/types';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readActionFailureEnvelope } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import {
  DeploymentBackupConfigureInputV1Schema,
  DeploymentBackupConfigureResultV1Schema,
  DeploymentBindingsSetInputV1Schema,
  DeploymentBindingsSetResultV1Schema,
  DeploymentDomainListResultV1Schema,
  DeploymentEnvironmentCreateActionInputV1Schema,
  DeploymentEnvironmentCreateResultV1Schema,
  DeploymentEnvironmentGetResultV1Schema,
  DeploymentEnvironmentListResultV1Schema,
  DeploymentEnvironmentTelemetrySetInputV1Schema,
  DeploymentEnvironmentTelemetrySetSuccessV1Schema,
  DeploymentEnvironmentUpdateInputV1Schema,
  DeploymentEnvironmentUpdateResultV1Schema,
  DeploymentReceiptGetResultV1Schema,
  DeploymentTargetLinkActionInputV1Schema,
  DeploymentTargetLinkResultV1Schema,
  hasDeploymentEnvironmentContentPatchV1,
  type DeploymentEnvironmentUpdateInputV1,
} from '@happier-dev/protocol/deployments/deploymentActionsV1';
import {
  DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1,
  DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1,
  DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1,
  DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1,
  DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1,
  DEPLOYMENT_TARGET_LINK_ACTION_ID_V1,
} from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import type { ProjectDeploymentDefaultsOutputV1 } from '@happier-dev/protocol/projects/projectDeploymentDefaultsV1';

/** Host readers plus the canonical keyholder Artifact preparation (census + key-envelope commit). */
export type DeploymentContentRecipientPortsV1 = Required<Pick<ActionExecutorDeps, 'deploymentAction'>> & Readonly<{
  readDefaults(sourceId: string, context: ActionExecutorContext): Promise<ProjectDeploymentDefaultsOutputV1 | ActionExecuteFailure>;
  /** Resolves once every head is current; rejects when any head could not be prepared. */
  prepareArtifactRecipients(artifactIds: readonly string[], context: ActionExecutorContext): Promise<void>;
}>;

/** A refused or unrecognised read leaves its heads undelivered without hiding the readable ones. */
function readResult<T>(schema: Readonly<{ safeParse(value: unknown): { success: true; data: T } | { success: false } }>,
  response: unknown): T | null {
  if (readActionFailureEnvelope(response) !== null) return null;
  const parsed = schema.safeParse(response);
  return parsed.success ? parsed.data : null;
}

async function collectEnvironmentDomains(ports: DeploymentContentRecipientPortsV1, serverId: string, environmentId: string,
  context: ActionExecutorContext): Promise<string[]> {
  const domainHeads: string[] = [];
  let cursor: string | undefined;
  do {
    const page = readResult(DeploymentDomainListResultV1Schema, await ports.deploymentAction('deployments.domains.list',
      { serverId, environmentId, ...(cursor ? { cursor } : {}) }, context));
    if (!page?.ok) break;
    domainHeads.push(...page.domains.filter(hasDeploymentArtifactContentV1).map(domain => domain.contentArtifactId));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return domainHeads;
}

async function collectActiveReceiptsAndDomains(ports: DeploymentContentRecipientPortsV1, serverId: string, environmentId: string,
  activeDeploymentIds: readonly string[], context: ActionExecutorContext, heads: string[],
  knownReceiptArtifactIds?: ReadonlyMap<string, string>, domainsCovered = false): Promise<void> {
  const missingDeploymentIds: string[] = [];
  for (const deploymentId of activeDeploymentIds) {
    const knownArtifactId = knownReceiptArtifactIds?.get(deploymentId);
    if (knownArtifactId) heads.push(knownArtifactId);
    else missingDeploymentIds.push(deploymentId);
  }
  const [receiptsResult, domainsResult] = await Promise.allSettled([
    Promise.all(missingDeploymentIds.map(async deploymentId => readResult(DeploymentReceiptGetResultV1Schema,
      await ports.deploymentAction('deployments.receipts.get', { serverId, environmentId, deploymentId }, context)))),
    domainsCovered ? [] : collectEnvironmentDomains(ports, serverId, environmentId, context),
  ]);
  if (receiptsResult.status === 'fulfilled') {
    for (const receipt of receiptsResult.value) if (receipt?.ok && receipt.deployment.contentArtifactId) heads.push(receipt.deployment.contentArtifactId);
  }
  if (domainsResult.status === 'fulfilled') {
    heads.push(...domainsResult.value);
  }
  if (receiptsResult.status === 'rejected') throw receiptsResult.reason;
  if (domainsResult.status === 'rejected') throw domainsResult.reason;
}

async function collectEnvironmentAndLinkHeads(ports: DeploymentContentRecipientPortsV1, serverId: string, environmentId: string,
  context: ActionExecutorContext, heads: string[]) {
  const detail = readResult(DeploymentEnvironmentGetResultV1Schema,
    await ports.deploymentAction('deployments.environments.get', { serverId, environmentId }, context));
  if (!detail?.ok) return null;
  if (detail.environment.contentArtifactId !== null) heads.push(detail.environment.contentArtifactId);
  heads.push(...detail.targetLinks.filter(hasDeploymentArtifactContentV1).map(link => link.contentArtifactId));
  return detail;
}

/** Every private content head an Environment's readers open: its content, every target link, each link's active
 * receipt and its Domains. A native database read opens the active receipt for its approved input basis; receipt
 * history stays with its key holder and is never listed. */
async function collectEnvironmentHeads(ports: DeploymentContentRecipientPortsV1, serverId: string, environmentId: string,
  context: ActionExecutorContext, heads: string[], knownReceiptArtifactIds?: ReadonlyMap<string, string>,
  domainsCovered = false): Promise<void> {
  const detail = await collectEnvironmentAndLinkHeads(ports, serverId, environmentId, context, heads);
  if (!detail) return;
  await collectActiveReceiptsAndDomains(
    ports, serverId, environmentId,
    detail.targetLinks.flatMap(link => link.activeDeploymentId ? [link.activeDeploymentId] : []),
    context, heads, knownReceiptArtifactIds, domainsCovered,
  );
}

/** Best effort after a committed change: nothing here, an abort included, can fail that change. Whatever is not
 * delivered leaves its readers on `deployment_content_unavailable` until the next trigger delivers it. */
async function deliver(ports: DeploymentContentRecipientPortsV1, context: ActionExecutorContext,
  collect: (heads: string[]) => Promise<void>): Promise<void> {
  try {
    const heads: string[] = [];
    await collect(heads);
    // A partial read still delivers what it found.
    if (heads.length) await ports.prepareArtifactRecipients([...new Set(heads)], context);
  } catch {
    // Settled: the committed change stands; the next trigger retries delivery.
  }
}

/** Permissions changes are the Environment updates that choose who may deploy or edit its data. */
export function changesDeploymentEnvironmentAccessV1(input: Pick<DeploymentEnvironmentUpdateInputV1, 'patch'>): boolean {
  const patch = input.patch;
  return patch !== undefined && (patch.deployerMode !== undefined || patch.deployerPrincipals !== undefined
    || patch.dataEditorMode !== undefined || patch.dataEditors !== undefined);
}

/** Environment Permissions Save: deliver that Environment's heads to the Source audience already present. */
export function prepareDeploymentEnvironmentRecipientsV1(ports: DeploymentContentRecipientPortsV1,
  input: Readonly<{ serverId: string; environmentId: string }>, context: ActionExecutorContext): Promise<void> {
  return deliver(ports, context, heads => collectEnvironmentHeads(ports, input.serverId, input.environmentId, context, heads));
}

/** Committed Source audience/owner change: deliver every current private deployment head the Source holds.
 * New receipts carry their audience at creation; of the older ones only each link's active receipt is delivered. */
export function prepareProjectSourceDeploymentRecipientsV1(ports: DeploymentContentRecipientPortsV1,
  input: Readonly<{ serverId: string; projectSourceId: string }>, context: ActionExecutorContext): Promise<void> {
  return deliver(ports, context, async heads => {
    const collectEnvironments = async () => {
      const knownReceiptArtifactIds = new Map<string, string>();
      const completeDomainInventory = new Set<string>();
      const fallbackEnvironmentIds: string[] = [];
      const listedEnvironments: Array<Readonly<{ environmentId: string; activeDeploymentIds: string[] }>> = [];
      let cursor: string | undefined;
      do {
        const page = readResult(DeploymentEnvironmentListResultV1Schema, await ports.deploymentAction('deployments.environments.list',
          { serverId: input.serverId, projectSourceId: input.projectSourceId, dataTargetLinks: true, ...(cursor ? { cursor } : {}) }, context));
        if (!page?.ok) break;
        for (const receipt of [...(page.servingDeployments ?? []), ...(page.currentDeployments ?? [])]) {
          if (receipt.contentArtifactId) knownReceiptArtifactIds.set(receipt.id, receipt.contentArtifactId);
        }
        if (page.coverage !== 'partial' && page.liveAddressDomains !== undefined) {
          const environmentIds = new Set(page.items.map(item => item.id));
          for (const id of environmentIds) completeDomainInventory.add(id);
          for (const domain of page.liveAddressDomains) {
            if (environmentIds.has(domain.environmentId) && hasDeploymentArtifactContentV1(domain)) heads.push(domain.contentArtifactId);
          }
        }
        if (page.runtimeTargetLinks === undefined) {
          fallbackEnvironmentIds.push(...page.items.map(item => item.id));
        } else {
          const runtimeLinksByEnv = new Map<string, typeof page.runtimeTargetLinks>();
          for (const link of page.runtimeTargetLinks) {
            const list = runtimeLinksByEnv.get(link.environmentId);
            if (list) list.push(link);
            else runtimeLinksByEnv.set(link.environmentId, [link]);
          }
          const dataLinksByEnv = new Map<string, NonNullable<typeof page.dataTargetLinks>>();
          for (const link of page.dataTargetLinks ?? []) {
            const list = dataLinksByEnv.get(link.environmentId);
            if (list) list.push(link);
            else dataLinksByEnv.set(link.environmentId, [link]);
          }
          for (const item of page.items) {
            const runtimeLinks = runtimeLinksByEnv.get(item.id) ?? [];
            const dataLinks = dataLinksByEnv.get(item.id) ?? [];
            const missingRuntimeLink = item.runtimeTargetLinkId !== undefined
              && !runtimeLinks.some(link => link.id === item.runtimeTargetLinkId);
            const hasPredecessorLink = runtimeLinks.some(link => link.predecessorTargetLinkId !== undefined)
              || dataLinks.some(link => link.predecessorTargetLinkId !== undefined);
            if (missingRuntimeLink || hasPredecessorLink) {
              fallbackEnvironmentIds.push(item.id);
              continue;
            }
            const links = [...runtimeLinks, ...dataLinks];
            if (item.contentArtifactId !== null) heads.push(item.contentArtifactId);
            heads.push(...links.filter(hasDeploymentArtifactContentV1).map(link => link.contentArtifactId));
            listedEnvironments.push({
              environmentId: item.id,
              activeDeploymentIds: links.flatMap(link => link.activeDeploymentId ? [link.activeDeploymentId] : []),
            });
          }
        }
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      await Promise.all([
        ...listedEnvironments.map(env => collectActiveReceiptsAndDomains(
          ports, input.serverId, env.environmentId, env.activeDeploymentIds, context, heads, knownReceiptArtifactIds,
          completeDomainInventory.has(env.environmentId),
        )),
        ...fallbackEnvironmentIds.map(id => collectEnvironmentHeads(
          ports, input.serverId, id, context, heads, knownReceiptArtifactIds, completeDomainInventory.has(id),
        )),
      ]);
    };
    const [environmentsResult, defaultsResult] = await Promise.allSettled([
      collectEnvironments(),
      ports.readDefaults(input.projectSourceId, context),
    ]);
    if (environmentsResult.status === 'rejected') throw environmentsResult.reason;
    if (defaultsResult.status === 'rejected') throw defaultsResult.reason;
    const defaults = defaultsResult.value;
    if (!('errorCode' in defaults) && defaults.ok && defaults.content) heads.push(defaults.content.contentArtifactId);
  });
}

type DeploymentActionRoute = NonNullable<ActionExecutorDeps['deploymentAction']>;

async function collectRotatedEnvironmentHeads(
  ports: DeploymentContentRecipientPortsV1,
  serverId: string,
  environmentId: string,
  context: ActionExecutorContext,
  heads: string[],
  includeRuntimeLink: boolean,
): Promise<void> {
  const detail = readResult(DeploymentEnvironmentGetResultV1Schema, await ports.deploymentAction(
    'deployments.environments.get',
    { serverId, environmentId },
    context,
  ));
  if (!detail?.ok) return;
  if (detail.environment.contentArtifactId !== null) heads.push(detail.environment.contentArtifactId);
  if (includeRuntimeLink && detail.environment.runtimeTargetLinkId) {
    const runtimeLink = detail.targetLinks.find(link => link.id === detail.environment.runtimeTargetLinkId);
    if (runtimeLink && hasDeploymentArtifactContentV1(runtimeLink)) heads.push(runtimeLink.contentArtifactId);
  }
}

/** A committed Environment creation, content rotation or Permissions Save delivers
 * its current heads to the Source audience after the route returns. `portsFor` returns null where this host
 * holds no keys of its own. */
export function withDeploymentEnvironmentRecipientDeliveryV1(route: DeploymentActionRoute,
  portsFor: (context: ActionExecutorContext) => DeploymentContentRecipientPortsV1 | null): DeploymentActionRoute {
  return async (actionId, input, context, review) => {
    const result = await route(actionId, input, context, review);
    if (actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1) {
      const saved = DeploymentEnvironmentCreateResultV1Schema.safeParse(result);
      if (!saved.success || !saved.data.ok) return result;
      const created = DeploymentEnvironmentCreateActionInputV1Schema.safeParse(input);
      if (!created.success || !created.data.projectSourceId) return result;
      const ports = portsFor(context);
      if (!ports) return result;
      const environmentId = saved.data.environmentId;
      await deliver(ports, context, async heads => {
        await collectEnvironmentAndLinkHeads(ports, created.data.serverId, environmentId, context, heads);
      });
      return result;
    }
    if (actionId === DEPLOYMENT_TARGET_LINK_ACTION_ID_V1) {
      const saved = DeploymentTargetLinkResultV1Schema.safeParse(result);
      if (!saved.success || !saved.data.ok) return result;
      const linkInput = DeploymentTargetLinkActionInputV1Schema.safeParse(input);
      if (!linkInput.success || 'hostedProvider' in linkInput.data) return result;
      const ports = portsFor(context);
      if (!ports) return result;
      const preparedArtifactId = 'contentArtifactId' in linkInput.data
        ? linkInput.data.contentArtifactId : undefined;
      const targetLinkId = saved.data.targetLinkId;
      await deliver(ports, context, async heads => {
        if (preparedArtifactId) {
          heads.push(preparedArtifactId);
          return;
        }
        const detail = readResult(DeploymentEnvironmentGetResultV1Schema, await ports.deploymentAction(
          'deployments.environments.get',
          { serverId: linkInput.data.serverId, environmentId: linkInput.data.environmentId },
          context,
        ));
        const linked = detail?.ok ? detail.targetLinks.find(link => link.id === targetLinkId) : undefined;
        if (linked && hasDeploymentArtifactContentV1(linked)) heads.push(linked.contentArtifactId);
      });
      return result;
    }
    if (actionId === DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1) {
      const saved = DeploymentBindingsSetResultV1Schema.safeParse(result);
      const bindingsInput = DeploymentBindingsSetInputV1Schema.safeParse(input);
      if (!saved.success || !saved.data.ok || !bindingsInput.success || 'copyRestoreSeal' in bindingsInput.data
        || saved.data.revision === bindingsInput.data.expectedRevision) return result;
      const ports = portsFor(context);
      if (!ports) return result;
      const rotatedRuntimeLink = saved.data.providerVariables !== undefined;
      const preparedArtifactId = saved.data.preparedArtifact?.contentArtifactId
        ?? ('contentArtifactId' in bindingsInput.data ? bindingsInput.data.contentArtifactId : undefined);
      await deliver(ports, context, async heads => {
        if (preparedArtifactId && !rotatedRuntimeLink) {
          heads.push(preparedArtifactId);
          return;
        }
        await collectRotatedEnvironmentHeads(
          ports, bindingsInput.data.serverId, bindingsInput.data.environmentId, context, heads, rotatedRuntimeLink,
        );
      });
      return result;
    }
    if (actionId === DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1) {
      const saved = DeploymentEnvironmentTelemetrySetSuccessV1Schema.safeParse(result);
      const telemetryInput = DeploymentEnvironmentTelemetrySetInputV1Schema.safeParse(input);
      if (!saved.success || !telemetryInput.success
        || saved.data.revision === telemetryInput.data.expectedRevision) return result;
      const ports = portsFor(context);
      if (!ports) return result;
      await deliver(ports, context, heads => collectRotatedEnvironmentHeads(
        ports, telemetryInput.data.serverId, telemetryInput.data.environmentId, context, heads, true,
      ));
      return result;
    }
    if (actionId === DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1) {
      const saved = DeploymentBackupConfigureResultV1Schema.safeParse(result);
      const backupInput = DeploymentBackupConfigureInputV1Schema.safeParse(input);
      if (!saved.success || (saved.data.kind !== 'configured' && saved.data.kind !== 'notNeeded')
        || !backupInput.success || saved.data.revision === backupInput.data.expectedRevision) return result;
      const ports = portsFor(context);
      if (!ports) return result;
      await deliver(ports, context, heads => collectRotatedEnvironmentHeads(
        ports, backupInput.data.serverId, backupInput.data.environmentId, context, heads, false,
      ));
      return result;
    }
    if (actionId !== DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1) return result;
    const update = DeploymentEnvironmentUpdateInputV1Schema.safeParse(input);
    const saved = DeploymentEnvironmentUpdateResultV1Schema.safeParse(result);
    if (!update.success || update.data.mode === 'preview'
      || !saved.success || !saved.data.ok || saved.data.revision === update.data.expectedRevision) return result;
    const ports = portsFor(context);
    if (!ports) return result;
    if (changesDeploymentEnvironmentAccessV1(update.data)) {
      await prepareDeploymentEnvironmentRecipientsV1(ports,
        { serverId: update.data.serverId, environmentId: update.data.environmentId }, context);
    } else if (saved.data.preparedArtifact || hasDeploymentEnvironmentContentPatchV1(update.data.patch)) {
      const preparedArtifactId = saved.data.preparedArtifact?.contentArtifactId;
      await deliver(ports, context, async heads => {
        if (preparedArtifactId) {
          heads.push(preparedArtifactId);
          return;
        }
        await collectRotatedEnvironmentHeads(
          ports, update.data.serverId, update.data.environmentId, context, heads, false,
        );
      });
    }
    return result;
  };
}
