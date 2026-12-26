import { refuseDeploymentArtifactRead } from '@/deployments/deploymentFailure';
import { requireOpenedDeploymentEnvironmentForHost, type OpenedDeploymentEnvironmentDetailV1 } from '../../readEnvironmentForHost';
import { mapWithConcurrency } from '@/utils/async/mapWithConcurrency';
import { withDeploymentDomainHealthCheckDefaultV1 } from '@happier-dev/protocol/deployments/deploymentDomainHealthCheckV1';
import { previewOwnServerDomainDns } from './ownServerDomainDnsPreview';
import { deploymentOutputValidationFailure } from '../../outputValidation';
import axios from '@/api/client/credentialAxios';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import type { ActionExecutorContext, ActionExecutorDeps, DeploymentTeardownInputV1 } from '@happier-dev/protocol';
import { selectDeploymentTeardownDomainScopeV1 } from '@happier-dev/protocol/deployments/teardownInput';
import { DEPLOYMENT_DOMAIN_ADD_ACTION_ID_V1,
    isDeploymentDomainChildActionIdV1, isDeploymentDomainAddActionIdV1, isDeploymentDomainRemoveActionIdV1,
    type DeploymentDomainChildActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import {
    DeploymentActionInputSchemasV1, DeploymentActionOutputSchemasV1,
    DeploymentDomainMutationResultV1Schema, DeploymentDomainObservationV1Schema, DeploymentDomainTransitionInputV1Schema, DeploymentDomainVerifyChildResultV1Schema,
    DeploymentDomainCertificateRenewalObservationV1Schema, type DeploymentDomainCertificateRenewalObservationV1, type DeploymentDomainDnsComparisonV1,
    DeploymentDomainMachineTopologyV1Schema, type DeploymentDomainHeaderV1, type DeploymentDomainTopologyV1,
} from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentDomainDiscoverChildRpcV1Schema, type DeploymentDomainChildRpcV1,
    type DeploymentDomainDiscoverChildRpcV1, type DeploymentDomainDnsChildRpcV1,
    DeploymentDomainReviewChildRpcV1Schema, DeploymentDomainTemporaryChildRpcV1Schema,
    DeploymentDomainTemporaryChildResultV1Schema, type DeploymentDomainReviewChildRpcV1,
    type DeploymentDomainTemporaryChildRpcV1 } from '@happier-dev/protocol/deployments/deploymentChildRpcV1';
import { readDeploymentDomainAddressV1 } from '@happier-dev/protocol/deployments/deploymentDomainContentV1';
import { accessProviderRefsEqualV1 } from '@happier-dev/protocol/plugins/contributions/accessProviderSelection';
import type { OwnServerDeploymentTargetHostInput } from './ownServerDeploymentTarget';
import { resolveDomainIngress, selectDomainCaddyPlacements, readDomainIngressMembersForHost, selectDomainMembershipMachines } from './domainRouteSelection';
import { DEFAULT_CLOUDFLARE_TUNNEL_CONNECTORS_PER_MACHINE } from '@happier-dev/protocol/deployments/cloudflareTunnelConnectorsV1';
import { DeploymentDomainNativeSetupObservationV1Schema, DeploymentDomainPreparedContentInputV1Schema,
    type DeploymentDomainAddPreparedInputV1, type DeploymentDomainNativeSetupReviewV1, type DeploymentDomainPlacementV1 } from '@happier-dev/protocol/deployments/deploymentDomainV1';
import { getDeploymentTargetLinkLineageV1, type DeploymentEnvironmentDetailV1 } from '@happier-dev/deployments/contracts/v1';
import { type DeploymentDomainContentV1 } from '@happier-dev/protocol/deployments/deploymentDomainV1';
import { readDeploymentEnvironmentContentForHost } from '../../readEnvironmentForHost';
import { readDeploymentDomainArtifactV1,
    type DeploymentArtifactDocumentV1 } from '@happier-dev/deployments';
import type { StoredCredentials } from '@/persistence';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { HostReviewedChildrenDomainPreparationV1 } from '@happier-dev/protocol/actions/executor/types';
import type { HostReviewedChildrenPlanV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { readHostReviewedChildOriginalAuthorizationV1 } from '@happier-dev/protocol/actions/actionExecutor';
import type { ArtifactRequestAuthorizationHeaders, createAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { prepareCloudflareDomainForHost, disableCloudflareDomainForHost, cloudflareDomainConnectorForTarget,
    readCloudflareDomainAccount, resolveCloudflareDomainTunnelOwnership } from './cloudflareDomainPreparation';
import { createActionExecuteFailureError, isActionExecuteFailure, readActionFailureCauseV1, projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { projectDeploymentException, projectDeploymentFailure } from '@/deployments/deploymentFailure';
import { MACHINE_RPC_UNREACHABLE_ERROR_CODE, MACHINE_RPC_TIMEOUT_ERROR_CODE,
    readRpcErrorCode, RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { isRecord } from '@happier-dev/protocol/common/records';
import { DeploymentNativeCleanupWarningV1Schema, type DeploymentNativeCleanupWarningV1 } from '@happier-dev/protocol/deployments/deploymentReceiptResultV1';
import { isDeploymentDomainAdminAccessRefusalV1, projectDeploymentFailureRecoveryV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import { logger } from '@/ui/logger';
import type { createDeploymentProviderDomainSettlementForHost } from '../contributedDomainActionsForHost';

type DomainAction = DeploymentDomainChildActionIdV1;
// The Domain mode owner presents native setup decisions without reading or
// deciding Machine administrator/network policy a second time.
type DomainNativeFailureScope = Readonly<{
    environmentId: string; domainId: string; step: 'native_execution'; tunnelId?: string; machineId?: string;
}>;
const failure = (reason: string, details?: unknown, failureCause?: unknown, effectAttempted?: unknown, nativeScope?: DomainNativeFailureScope) => {
    const errorCode = reason === 'mode_none' || reason === 'not_preauthorized' ? 'machine_admin_access_required' : reason;
    const parsedCause = failureCause === undefined ? undefined : readActionFailureCauseV1(failureCause);
    const adminAccessRefused = isDeploymentDomainAdminAccessRefusalV1(errorCode);
    const { machineId, tunnelId, ...scope } = nativeScope ?? {};
    const scoped = nativeScope ? { ...scope, ...(isRecord(details) ? details : {}),
        ...(tunnelId === undefined ? {} : { tunnelId }),
        ...(adminAccessRefused && machineId ? { machineId } : {}) } : details;
    const recoveryFacts = nativeScope && isRecord(scoped) && typeof scoped.tunnelId === 'string' ? { ...scoped,
        ...(scoped.requiredFact === undefined || scoped.requiredFact === 'nativeExecutionResult' ? { requiredFact: 'cloudflarePreparation' } : {}),
        recovery: { kind: 'adopt' as const, tunnelId: scoped.tunnelId },
        remedy: `${typeof scoped.remedy === 'string' ? `${scoped.remedy} ` : ''}Cloudflare tunnel ${scoped.tunnelId} remains available. Resolve the reported error, then review this Domain using that tunnel (Adopt). Remove cleans its owned routes while retaining the tunnel.` } : scoped;
    const recovery = isRecord(recoveryFacts) && recoveryFacts.step === 'native_execution'
        ? projectDeploymentFailureRecoveryV1(recoveryFacts,
            adminAccessRefused || errorCode === 'private_scope_unenforceable' ? errorCode : undefined) : recoveryFacts;
    return { ok: false as const, errorCode, error: errorCode, ...(recovery === undefined ? {} : { details: recovery }),
        ...(typeof effectAttempted === 'boolean' ? { effectAttempted } : {}),
        ...(parsedCause === undefined ? {} : { failureCause: parsedCause }) };
};

type DomainDiscoveryHost = Readonly<{
    dispatch(job: DeploymentDomainDiscoverChildRpcV1, context: ActionExecutorContext): Promise<unknown>;
    readEnvironment: OwnServerDeploymentTargetHostInput['readEnvironment'];
    readReceipt: OwnServerDeploymentTargetHostInput['readReceipt'];
    readInstallation(machineId: string, context: ActionExecutorContext): Promise<string>;
    readTelemetryCollectorPlacement?: OwnServerDeploymentTargetHostInput['readTelemetryCollectorPlacement'];
}>;

/** Review, Add and recovery Remove address the same installations. */
async function readOwnServerDomainDestinations(request: Readonly<{
    input: Pick<DeploymentDomainDiscoverChildRpcV1['input'], 'telemetryMachineId'>
        & Pick<DeploymentDomainReviewChildRpcV1['input'], 'membershipMachines'>;
    environment: Awaited<ReturnType<DomainDiscoveryHost['readEnvironment']>>;
    content: DeploymentDomainContentV1;
    targetLinkId: string; context: ActionExecutorContext;
}>, host: DomainDiscoveryHost) {
    const { context } = request;
    const environment = requireOpenedDeploymentEnvironmentForHost(request.environment);
    const link = environment.targetLinks.find(item => item.targetLink.id === request.targetLinkId)?.targetLink;
    if (!link) return failure('target_mismatch');
    const resolved = resolveDomainIngress(request.content, environment.content.ingress);
    if (resolved.status === 'unavailable') return failure(resolved.reason, resolved.details);
    if (resolved.temporary) return failure('temporary_domain_origin_unavailable');
    const ingress = resolved.ingress;
    const collectorMachineId = request.content.target.kind === 'telemetry' ? environment.environment.telemetryMachineId : undefined;
    if (request.content.target.kind === 'telemetry' && !collectorMachineId) return failure('collector_unavailable');
    if (request.input.telemetryMachineId !== undefined && request.input.telemetryMachineId !== collectorMachineId) return failure('target_mismatch');
    const collector = collectorMachineId ? await host.readTelemetryCollectorPlacement?.(collectorMachineId, context) : undefined;
    if (collectorMachineId && (!collector || collector.kind !== 'ready')) return failure(collector?.reason ?? 'collector_unavailable');
    const membersForIngress = collector?.kind === 'ready' ? [{ machineId: collector.machineId,
        installationId: collector.installationId, state: 'active' as const }]
        : await readDomainIngressMembersForHost(link,
            'membershipMachines' in request.input ? request.input.membershipMachines : undefined, context, host.readReceipt);
    const destinations = membersForIngress.map(member => ({
        machineId: member.machineId, installationId: member.installationId }));
    if (ingress?.kind === 'edgeCaddy' && !destinations.some(member => member.machineId === ingress.edgeMachineId)) {
        destinations.push({ machineId: ingress.edgeMachineId,
            installationId: await host.readInstallation(ingress.edgeMachineId, context) });
    }
    return { ok: true as const, ingress, collector, collectorMachineId, membersForIngress, destinations };
}

/** Add and recovery Remove consume the same native observation and origin selection. */
async function discoverOwnServerDomainPlacement(request: Readonly<{
    actionId: 'deployments.domains.add' | 'deployments.domains.remove'; input: DeploymentDomainDiscoverChildRpcV1['input'];
    environment: Awaited<ReturnType<DomainDiscoveryHost['readEnvironment']>>;
    content: DeploymentDomainContentV1;
    targetLinkId: string; context: ActionExecutorContext;
}>, host: DomainDiscoveryHost) {
    const selectedDestinations = await readOwnServerDomainDestinations(request, host);
    if (!selectedDestinations.ok) return selectedDestinations;
    const { ingress, collector, collectorMachineId, membersForIngress, destinations } = selectedDestinations;
    const { context, environment } = request;
    const discoveryInput = { ...request.input, ...(collectorMachineId ? { telemetryMachineId: collectorMachineId } : {}) };
    const discovered = await mapWithConcurrency(destinations, 4, async destination => {
        const nativeScope = { environmentId: environment.environment.id, domainId: request.input.domainId,
            step: 'native_execution' as const, machineId: destination.machineId };
        let observed: unknown;
        try {
            observed = await host.dispatch(DeploymentDomainDiscoverChildRpcV1Schema.parse({ v: 1,
                kind: 'domainDiscover', actionId: request.actionId, input: discoveryInput, ...destination,
                ...(collector?.kind === 'ready' && collector.app && destination.machineId === collector.machineId
                    ? { telemetryApp: collector.app } : {}) }), context);
        } catch (error) {
            const diagnostic = projectDeploymentFailure(context.signal?.aborted ? 'cancelled'
                : error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'native_route_unavailable',
                error, 'deployment.domain.native_execution');
            return { ok: false as const, failure: { ...failure(diagnostic.errorCode, (error instanceof Error && 'details' in error ? error.details : undefined)
                ?? diagnostic.details,
                diagnostic.failureCause, diagnostic.effectAttempted, nativeScope), error: diagnostic.error } };
        }
        if (observed && typeof observed === 'object' && 'errorCode' in observed && typeof observed.errorCode === 'string')
            return { ok: false as const, failure: failure(observed.errorCode, 'details' in observed ? observed.details : {
                environmentId: request.environment.environment.id, domainId: request.input.domainId,
                step: 'native_execution' },
                'failureCause' in observed ? observed.failureCause : undefined,
                'effectAttempted' in observed ? observed.effectAttempted : undefined, nativeScope) };
        const parsed = DeploymentDomainMachineTopologyV1Schema.safeParse(observed);
        if (!parsed.success) return { ok: false as const, failure: failure('invalid_action_transport_output') };
        if (parsed.data.machineId !== destination.machineId || parsed.data.installationId !== destination.installationId)
            return { ok: false as const, failure: failure('target_mismatch') };
        return { ok: true as const, data: parsed.data };
    }, { signal: context.signal });
    const machines: DeploymentDomainTopologyV1['machines'] = [];
    for (const entry of discovered) {
        if (!entry.ok) return entry.failure;
        machines.push(entry.data);
    }
    const members = membersForIngress.flatMap(member => {
        const observed = machines.find(machine => machine.machineId === member.machineId && machine.installationId === member.installationId);
        return observed ? [{ ...observed, state: member.state }] : [];
    });
    const edge = ingress?.kind === 'edgeCaddy' ? machines.find(machine => machine.machineId === ingress.edgeMachineId) : undefined;
    const selected = selectDomainCaddyPlacements({ ingress, members, ...(edge ? { edge } : {}) });
    if (selected.status !== 'ready') return failure(selected.reason, selected.details);
    const topology: DeploymentDomainTopologyV1 = { members: membersForIngress.map(member => ({
        machineId: member.machineId, installationId: member.installationId })), machines,
        ...(selected.tunnelOrigin ? { tunnelOrigin: selected.tunnelOrigin } : {}) };
    return { ok: true as const, placements: selected.placements, topology,
        ...(collectorMachineId ? { telemetryMachineId: collectorMachineId } : {}),
        ...(collector?.kind === 'ready' && collector.deploymentId ? { collector } : {}) };
}

async function reviewOwnServerDomainSetup(input: DeploymentDomainReviewChildRpcV1['input'],
    environment: DeploymentEnvironmentDetailV1, content: DeploymentDomainContentV1, context: ActionExecutorContext,
    host: DomainDiscoveryHost, dispatch: (job: DeploymentDomainReviewChildRpcV1, context: ActionExecutorContext) => Promise<unknown>,
): Promise<DeploymentDomainNativeSetupReviewV1 | ActionExecuteFailure> {
    const selected = await readOwnServerDomainDestinations({ input, environment, content, targetLinkId: input.targetLinkId, context }, host);
    if (!selected.ok) return selected;
    const rows = await Promise.all(selected.destinations.map(async destination => {
        const { collector, collectorMachineId } = selected;
        const job = DeploymentDomainReviewChildRpcV1Schema.parse({ v: 1, kind: 'domainReview', actionId: 'deployments.domains.add',
            input, ...destination, ...(collectorMachineId ? { telemetryMachineId: collectorMachineId } : {}),
            ...(collector?.kind === 'ready' && collector.app && destination.machineId === collector.machineId
                ? { telemetryApp: collector.app } : {}) });
        const observed = DeploymentDomainNativeSetupObservationV1Schema.safeParse(await dispatch(job, context).catch(error => {
            context.signal?.throwIfAborted();
            logger.debug('[Deployment] Domain Machine review unavailable', { machineId: destination.machineId,
                errorCode: projectDeploymentException(error, { phase: 'deployment.domain.native_execution' }).errorCode });
            return null;
        }));
        const status = observed.success ? observed.data.status : 'unavailable';
        return status === 'notNeeded' ? [] : [{ machineId: destination.machineId, status }];
    }));
    return { domainNativeSetup: rows.flat() };
}

/** The Environment Domain owner supplies its complete live set through its existing pages. */
export async function* readEnvironmentDomainsForHost(environmentId: string, context: ActionExecutorContext,
    host: Readonly<{ serverId: string; storage: NonNullable<ActionExecutorDeps['deploymentAction']> }>) {
    let cursor: string | undefined;
    for (;;) {
        const result = await host.storage('deployments.domains.list', { serverId: host.serverId,
            environmentId, ...(cursor ? { cursor } : {}) }, context);
        if (isActionExecuteFailure(result)) throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: result.errorCode, error: result.error }), { cause: result });
        const page = DeploymentActionOutputSchemasV1['deployments.domains.list'].parse(result);
        if (!page.ok) throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: page.error, error: page.error }), { cause: page });
        for (const domain of page.domains) if (domain.deletedAtMs === undefined) yield domain;
        if (!page.nextCursor) return;
        cursor = page.nextCursor;
    }
}

/** Root inputs may omit their link or request; an unmatched link refuses and the
 * reviewed child input parse refuses a missing request at their own owners. */
type DomainMembershipInput = Readonly<{
    environmentId: string; targetLinkId?: string; requestKey?: string; machines?: readonly string[];
}>;

/** Membership changes demand the existing Domain Add owner, whose own review
 * prepares any selected vendor children before their native effects. */
export async function prepareOwnServerMembershipDomainReviewedChildren(
    input: DomainMembershipInput, context: ActionExecutorContext,
    host: DomainDiscoveryHost & Readonly<{ serverId: string; storage: NonNullable<ActionExecutorDeps['deploymentAction']>;
        open(id: string, context: ActionExecutorContext): Promise<DeploymentArtifactDocumentV1 | null> }>,
    preparedEnvironment?: DeploymentEnvironmentDetailV1,
): Promise<HostReviewedChildrenDomainPreparationV1> {
    const environment = preparedEnvironment ?? await host.readEnvironment({ environmentId: input.environmentId, context });
    const link = environment.targetLinks.find(item => item.targetLink.id === input.targetLinkId)?.targetLink;
    if (!link) return failure('target_mismatch');
    if (link.targetKind !== 'ownServer' || !input.machines && !link.members.some(member => member.state === 'joining')) return null;
    const membershipMachines = selectDomainMembershipMachines(link.members, input.machines);
    if (!membershipMachines.length) return null;
    const lineage = getDeploymentTargetLinkLineageV1(link, environment.targetLinks.map(item => item.targetLink));
    const domains: DeploymentDomainHeaderV1[] = [];
    for await (const domain of readEnvironmentDomainsForHost(input.environmentId, context, host)) {
        if (domain.provider || !lineage.has(domain.targetLinkId)) continue;
        domains.push(domain);
    }
    const plans = await mapWithConcurrency(domains, 4, async domain => {
        if (domain.contentArtifactId === null) return failure('deployment_content_unavailable');
        const childInput = { serverId: host.serverId, environmentId: input.environmentId, domainId: domain.id,
            targetLinkId: link.id, expectedDomainRevision: domain.revision, expectedTargetLinkRevision: link.revision,
            expectedRevision: environment.environment.revision, requestKey: input.requestKey,
            contentArtifactId: domain.contentArtifactId, contentHeaderVersion: domain.contentHeaderVersion,
            contentBodyVersion: domain.contentBodyVersion };
        return await prepareOwnServerDomainReviewedChildren({ actionId: 'deployments.domains.add', context,
            input: childInput }, host, {
            input: DeploymentActionInputSchemasV1['deployments.domains.add'].parse(childInput),
            environment, domain,
        });
    }, { signal: context.signal });
    const children: HostReviewedChildrenPlanV1['children'][number][] = [];
    for (const plan of plans) {
        if (plan && 'errorCode' in plan) return plan;
        if (plan) children.push(...plan.children);
    }
    return children.length ? { children } : null;
}

/** Teardown reviews vendor effects as children of its existing single approval. */
export async function prepareOwnServerTeardownDomainReviewedChildren(
    request: Omit<Parameters<NonNullable<ActionExecutorDeps['prepareHostReviewedChildren']>>[0], 'input'>
        & Readonly<{ input: DeploymentTeardownInputV1 }>,
    host: DomainDiscoveryHost & Readonly<{ serverId: string; storage: NonNullable<ActionExecutorDeps['deploymentAction']>;
        prepareProviderDomain?: NonNullable<ActionExecutorDeps['prepareHostReviewedChildren']>;
        open(id: string, context: ActionExecutorContext): Promise<DeploymentArtifactDocumentV1 | null> }>,
): Promise<HostReviewedChildrenDomainPreparationV1> {
    const input = request.input;
    let environment: DeploymentEnvironmentDetailV1 | undefined;
    if (input.machines) {
        environment = await host.readEnvironment({ environmentId: input.environmentId, context: request.context });
        const link = environment.targetLinks.find(item => item.targetLink.id === input.targetLinkId)?.targetLink;
        if (!link) return failure('target_mismatch');
        if (selectDomainMembershipMachines(link.members, input.machines).length) {
            return prepareOwnServerMembershipDomainReviewedChildren(input, request.context, host, environment);
        }
    }
    const scope = selectDeploymentTeardownDomainScopeV1(input);
    const domains: DeploymentDomainHeaderV1[] = [];
    for await (const domain of readEnvironmentDomainsForHost(input.environmentId, request.context, host)) {
        if (scope.targetLinkId !== undefined && domain.targetLinkId !== scope.targetLinkId) continue;
        domains.push(domain);
    }
    if (!domains.length) return null;
    const isContributed = (domain: DeploymentDomainHeaderV1) => Boolean(domain.provider && !domain.providerPlacement?.workload);
    const firstUnsupportedIndex = !host.prepareProviderDomain ? domains.findIndex(isContributed) : -1;
    const firstOwnServerIndex = domains.findIndex(domain => !isContributed(domain));
    if (firstUnsupportedIndex !== -1 && (firstOwnServerIndex === -1 || firstUnsupportedIndex < firstOwnServerIndex)) {
        return failure('unsupported_action');
    }
    if (firstOwnServerIndex !== -1 && !environment) {
        environment = await host.readEnvironment({ environmentId: input.environmentId, context: request.context });
    }
    const selectedEnvironments = new Map<string, Promise<DeploymentEnvironmentDetailV1>>();
    const teardownHost = {
        ...host,
        readEnvironment: (args: Parameters<DomainDiscoveryHost['readEnvironment']>[0]) => {
            const key = args.targetLinkId ?? '';
            if (key === '' && environment) return Promise.resolve(environment);
            if (key !== '' && environment?.targetLinks.some(item => item.targetLink.id === key)) {
                return Promise.resolve(environment);
            }
            const cached = selectedEnvironments.get(key);
            if (cached) return cached;
            const pending = host.readEnvironment(args);
            selectedEnvironments.set(key, pending);
            return pending;
        },
    };
    const plans = await mapWithConcurrency(domains, 4, async domain => {
        const removal = { ...request, actionId: 'deployments.domains.remove' as const,
            input: { serverId: input.serverId, environmentId: input.environmentId, domainId: domain.id,
                expectedDomainRevision: domain.revision, expectedRevision: input.expectedRevision, requestKey: input.requestKey } };
        if (isContributed(domain)) {
            if (!host.prepareProviderDomain) return failure('unsupported_action');
            return await host.prepareProviderDomain(removal);
        }
        return await prepareOwnServerDomainReviewedChildren(removal, teardownHost, {
            input: DeploymentActionInputSchemasV1['deployments.domains.remove'].parse(removal.input),
            environment: environment!, domain,
        });
    }, { signal: request.context.signal });
    const children: HostReviewedChildrenPlanV1['children'][number][] = [];
    for (const plan of plans) {
        if (isActionExecuteFailure(plan)) return plan;
        // Keeps the pre-existing uncoded failure when a provider settles instead of planning.
        if (plan && !('children' in plan)) throw new TypeError('Provider Domain removal returned no child plan');
        if (plan) children.push(...plan.children);
    }
    return children.length ? { children } : null;
}

export type ObservedDomainReview = Readonly<{
    input: ReturnType<typeof DeploymentActionInputSchemasV1[DeploymentDomainChildActionIdV1]['parse']>;
    environment: DeploymentEnvironmentDetailV1;
    domain?: DeploymentDomainHeaderV1;
}>;

/** Review concrete recovery operands before admission; retain them in the existing child port. */
export async function prepareOwnServerDomainReviewedChildren(
    request: Parameters<NonNullable<ActionExecutorDeps['prepareHostReviewedChildren']>>[0],
    host: DomainDiscoveryHost & Readonly<{ storage: NonNullable<ActionExecutorDeps['deploymentAction']>;
        reviewNativeSetup?: (job: DeploymentDomainReviewChildRpcV1, context: ActionExecutorContext) => Promise<unknown>;
        prepareHealthEnrollment?(domain: Readonly<{ domainId: string; targetLinkId: string; content: DeploymentDomainContentV1 }>,
            environment: DeploymentEnvironmentDetailV1, context: ActionExecutorContext): HostReviewedChildrenDomainPreparationV1;
        open(id: string, context: ActionExecutorContext): Promise<DeploymentArtifactDocumentV1 | null> }>,
    observed?: ObservedDomainReview,
): Promise<HostReviewedChildrenDomainPreparationV1> {
    const actionId = request.actionId;
    if (!isDeploymentDomainAddActionIdV1(actionId) && !isDeploymentDomainRemoveActionIdV1(actionId)) return null;
    const input = observed?.input ?? DeploymentActionInputSchemasV1[actionId].parse(request.input);
    if ('mode' in input) return null;
    let content: DeploymentDomainContentV1;
    let domain = observed?.domain;
    const add = 'targetLinkId' in input ? input : undefined;
    if (add && 'content' in add) content = add.content;
    else {
        let reference: Pick<DeploymentDomainHeaderV1, 'contentArtifactId' | 'contentHeaderVersion' | 'contentBodyVersion'>;
        if (add && 'contentArtifactId' in add) reference = add;
        else {
            if (!domain) {
                const loaded = await host.storage('deployments.domains.get', { serverId: input.serverId,
                    environmentId: input.environmentId, domainId: input.domainId }, request.context);
                if (isActionExecuteFailure(loaded)) return loaded;
                const parsed = DeploymentActionOutputSchemasV1['deployments.domains.get'].parse(loaded);
                if (!parsed.ok) return failure(parsed.error);
                domain = parsed.domain;
            }
            reference = domain;
        }
        const opened = readDeploymentDomainArtifactV1(reference, reference.contentArtifactId === null ? null : await host.open(reference.contentArtifactId, request.context));
        if (!opened.ok) return failure(opened.error, undefined, opened.failureCause);
        content = opened.content;
    }
    const environmentsByTargetLink = new Map<string, Promise<OpenedDeploymentEnvironmentDetailV1>>();
    const readEnvironment = (targetLinkId: string): Promise<OpenedDeploymentEnvironmentDetailV1> => {
        if (observed?.environment.targetLinks.some(item => item.targetLink.id === targetLinkId)) {
            return Promise.resolve(requireOpenedDeploymentEnvironmentForHost(observed.environment));
        }
        const cached = environmentsByTargetLink.get(targetLinkId);
        if (cached) return cached;
        const pending = host.readEnvironment({ environmentId: input.environmentId, targetLinkId,
            targetLinkScope: 'selected', context: request.context }).then(requireOpenedDeploymentEnvironmentForHost);
        environmentsByTargetLink.set(targetLinkId, pending);
        return pending;
    };
    const environment = add ? await readEnvironment(add.targetLinkId) : undefined;
    if (add && !environment?.targetLinks.some(item => item.targetLink.id === add.targetLinkId)) return failure('target_mismatch');
    const resolved = resolveDomainIngress(content, environment?.content.ingress, add !== undefined);
    if (resolved.status === 'unavailable') return failure(resolved.reason, resolved.details);
    if (resolved.temporary) {
        const { machineId, audience, testOnly } = resolved.temporary;
        if (add && (!('content' in add) || content.hostname !== null || !environment?.targetLinks.some(item =>
            item.targetLink.id === add.targetLinkId && item.targetLink.targetKind === 'ownServer'
            && item.targetLink.members.some(member => member.state === 'active' && member.machineId === machineId))))
            return failure('temporary_domain_origin_unavailable');
        return { children: [], ...(add ? { requiredByPolicy: true as const } : {}),
            approvalPreview: { deploymentReview: { temporaryDomain: { machineId, audience, testOnly,
                ...(content.hostname ? { hostname: content.hostname } : {}) } } } };
    }
    const preview = add && environment && !request.approvalReplay && host.reviewNativeSetup
        && environment.targetLinks.some(item => item.targetLink.id === add.targetLinkId && item.targetLink.targetKind === 'ownServer')
        ? await reviewOwnServerDomainSetup(add, environment, content, request.context, host, host.reviewNativeSetup) : undefined;
    if (isActionExecuteFailure(preview)) return preview;
    const approvalPreview = isDeploymentDomainRemoveActionIdV1(actionId) && content.hostname
        ? { deploymentReview: { removal: { subject: { kind: 'domain', hostname: content.hostname },
            ...(observed ? { environment: requireOpenedDeploymentEnvironmentForHost(observed.environment).content.name } : {}) } } }
        : preview?.domainNativeSetup.length ? preview : undefined;
    const selected = resolved.selection;
    if (!selected) {
        const enrollment = add && 'content' in add && add.expectedDomainRevision === undefined && environment
            ? host.prepareHealthEnrollment?.({ domainId: add.domainId, targetLinkId: add.targetLinkId, content }, environment, request.context)
            : null;
        if (enrollment && 'ok' in enrollment) return enrollment;
        return enrollment || approvalPreview ? { children: [], ...enrollment, ...(approvalPreview ? { approvalPreview } : {}) } : null;
    }
    const credentialRef = readCloudflareDomainAccount(selected.selection);
    if (!credentialRef) return failure('connected_account_required');
    const { accountId, zoneId, tunnel } = selected.controller;
    const prepared = content.cloudflarePreparation;
    if (isDeploymentDomainRemoveActionIdV1(actionId) && !prepared) {
        if (!content.hostname) return failure('deployment_content_unavailable');
        if (!domain || domain.contentArtifactId === null) return failure('deployment_content_unavailable');
        const environment = await readEnvironment(domain.targetLinkId);
        const link = environment.targetLinks.find(item => item.targetLink.id === domain.targetLinkId)?.targetLink;
        if (!link) return failure('target_mismatch');
        const discovered = await discoverOwnServerDomainPlacement({ actionId,
            input: { ...DeploymentActionInputSchemasV1[actionId].parse(input),
                contentArtifactId: domain.contentArtifactId, contentHeaderVersion: domain.contentHeaderVersion,
                contentBodyVersion: domain.contentBodyVersion, targetLinkId: link.id, expectedTargetLinkRevision: link.revision },
            environment, content, targetLinkId: link.id, context: request.context }, host);
        if (!discovered.ok) return discovered;
        const origin = discovered.topology.tunnelOrigin;
        if (!origin) return failure('required_fact_unavailable', { requiredFact: 'cloudflare_tunnel_origin' });
        return { ...(approvalPreview ? { approvalPreview } : {}),
            children: [{ action: { pluginId: credentialRef.service.pluginId, localId: 'cloudflare-named/disable' }, role: 'disable',
            input: { credentialRef, accountId, zoneId, tunnelName: tunnel.name,
                owned: [{ hostname: content.hostname, ...(content.target.path ? { path: content.target.path } : {}),
                    expectedService: origin.service }], dnsOwnership: [] } }] };
    }
    const role = isDeploymentDomainAddActionIdV1(actionId) ? 'configure' : 'disable';
    const tunnelOwnership = role === 'disable' && prepared && domain
        ? resolveCloudflareDomainTunnelOwnership(content,
            (observed ? requireOpenedDeploymentEnvironmentForHost(observed.environment) : await readEnvironment(domain.targetLinkId)).content.cloudflareTunnels)
        : undefined;
    return { ...(approvalPreview ? { approvalPreview } : {}), children: [{ action: { pluginId: credentialRef.service.pluginId, localId: `cloudflare-named/${role}` }, role,
        scopeInput: { credentialRef, accountId, zoneId,
            owned: prepared?.owned ?? selected.controller.owned,
            dnsOwnership: prepared?.dnsOwnership ?? selected.controller.dnsOwnership,
            ...(role === 'disable' && prepared ? { tunnelId: prepared.tunnelId,
                ...(tunnelOwnership ? { tunnelOwnership } : {}) }
                : { tunnel: prepared ? { kind: 'adopt', tunnelId: prepared.tunnelId, name: tunnel.name } : tunnel }) } }] };
}

/** Prepare with the incumbent Artifact codec; Home commits its body and capture refs atomically. */
export function createOwnServerDomainContentWriter(host: Readonly<{
    serverId: string;
    serverHttpBaseUrl: string;
    artifacts: Pick<ReturnType<typeof createAccountArtifactStore>, 'readForUpdate'>;
    headers(context: ActionExecutorContext, actionId: string,
        request: Readonly<{ method: string; path: string; body?: unknown }>): Promise<Readonly<Record<string, string>>>;
}>) {
    return (input: Readonly<{ domain: DeploymentDomainHeaderV1; capture: DeploymentDomainPlacementV1;
        content: DeploymentDomainContentV1; context: ActionExecutorContext;
        createdTunnel?: NonNullable<NonNullable<DeploymentEnvironmentDetailV1['content']>['cloudflareTunnels']>[number] }>): Promise<DeploymentDomainHeaderV1> =>
        runWithServerHttpBaseUrl(host.serverHttpBaseUrl, async () => {
            const { domain, capture, content, context } = input;
            const actionId = 'deployments.domains.add';
            const refuse = (code: string): never => { throw createActionExecuteFailureError({ ok: false, errorCode: code, error: code }); };
            const authorizationHeaders: ArtifactRequestAuthorizationHeaders = async request =>
                ({ ...await host.headers(context, actionId, request) });
            const readResource = (id: string) => host.artifacts.readForUpdate(id, { signal: context.signal,
                prepareRecipients: false, includeSharedAudience: false, authorizationHeaders });
            const resource = domain.contentArtifactId === null ? null : await readResource(domain.contentArtifactId);
            const opened = readDeploymentDomainArtifactV1(domain, resource?.artifact ?? null);
            if (!opened.ok) return refuseDeploymentArtifactRead(opened);
            if (!resource) return refuse('deployment_content_unavailable');
            const prepareBody = async (resource: NonNullable<Awaited<ReturnType<typeof readResource>>>, content: unknown) => {
                const prepared = await resource.prepareJsonUpdate({ header: resource.artifact.header, body: JSON.stringify(content),
                    beforeWrite: () => context.signal?.throwIfAborted() });
                if (!prepared.ok) return refuse(prepared.errorCode);
                const { body, expectedBodyVersion, expectedHeaderVersion, provenance, provenanceDataEncryptionKey, kind } = prepared.mutation;
                return { update: { body, expectedBodyVersion, expectedHeaderVersion,
                        ...(provenance === undefined ? {} : { provenance }),
                        ...(provenanceDataEncryptionKey === undefined ? {} : { provenanceDataEncryptionKey }),
                        ...(kind === undefined ? {} : { kind }) },
                    assertCurrent: prepared.assertCurrent, afterCommit: prepared.afterCommit };
            };
            const prepared = await prepareBody(resource, content);
            let environmentPrepared: Awaited<ReturnType<typeof prepareBody>> | undefined;
            const { createdTunnel } = input;
            if (createdTunnel) {
                const reference = capture.environmentContent;
                if (!reference) return refuse('deployment_content_unavailable');
                const resource = await readResource(reference.contentArtifactId);
                const opened = readDeploymentEnvironmentContentForHost({ ...reference, environmentId: domain.environmentId },
                    resource?.artifact ?? null, context);
                if (!opened.ok) return refuseDeploymentArtifactRead(opened);
                if (!resource) return refuse('deployment_content_unavailable');
                const tunnels = opened.content.cloudflareTunnels ?? [];
                if (!tunnels.some(tunnel => isDeepStrictEqual(tunnel, createdTunnel)))
                    environmentPrepared = await prepareBody(resource, { ...opened.content, cloudflareTunnels: [...tunnels, createdTunnel] });
            }
            // Only the body advances: retained predecessors still pin the original readable header.
            const body = DeploymentDomainPreparedContentInputV1Schema.parse({ serverId: host.serverId,
                environmentId: domain.environmentId, domainId: domain.id, expectedDomainRevision: domain.revision,
                actionOperationId: capture.placement.actionOperationId, capture,
                contentUpdate: prepared.update,
                ...(environmentPrepared ? { environmentContentUpdate: environmentPrepared.update } : {}) });
            const path = `/v1/deployments/environments/${encodeURIComponent(domain.environmentId)}/domains/${encodeURIComponent(domain.id)}/prepared-content`;
            const headers = await host.headers(context, actionId, { method: 'POST', path, body });
            await prepared.assertCurrent();
            await environmentPrepared?.assertCurrent();
            let response;
            try {
                response = await axios.request<unknown>({ method: 'POST', url: `${host.serverHttpBaseUrl}${path}`,
                    headers, data: body, ...(context.signal ? { signal: context.signal } : {}), validateStatus: () => true });
            } catch (error) {
                logger.warnLocalFile('[Deployment] Domain prepared content request failed',
                    projectActionFailureCauseV1(error, 'deployment.domain.prepared_content', { allowUnknownErrorCode: false }));
                return refuse('outcome_unknown');
            }
            const result = DeploymentActionOutputSchemasV1[actionId].safeParse(response.data);
            if (!result.success) return refuse('outcome_unknown');
            if (!result.data.ok) return refuse(result.data.error);
            await prepared.afterCommit();
            await environmentPrepared?.afterCommit();
            return result.data.domain;
        });
}

/** The Domain Action owns one admitted native placement set and awaits its signed result. */
export function createOwnServerDomainActions(host: Readonly<{
    serverId: string;
    machineId: string;
    credentials: StoredCredentials;
    installedCredentials?: StoredCredentials;
    serverHttpBaseUrl: string;
    storage: NonNullable<ActionExecutorDeps['deploymentAction']>;
    dispatch(job: DeploymentDomainChildRpcV1 | DeploymentDomainDiscoverChildRpcV1 | DeploymentDomainDnsChildRpcV1
        | DeploymentDomainTemporaryChildRpcV1, context: ActionExecutorContext): Promise<unknown>;
    readEnvironment: OwnServerDeploymentTargetHostInput['readEnvironment'];
    readReceipt: OwnServerDeploymentTargetHostInput['readReceipt'];
    readInstallation(machineId: string, context: ActionExecutorContext): Promise<string>;
    readTelemetryCollectorPlacement?: OwnServerDeploymentTargetHostInput['readTelemetryCollectorPlacement'];
    open(id: string, context: ActionExecutorContext, effectActionId?: string): Promise<DeploymentArtifactDocumentV1 | null>;
    createContent(content: DeploymentDomainContentV1,
        environment: Pick<Awaited<ReturnType<OwnServerDeploymentTargetHostInput['readEnvironment']>>['environment'], 'owner' | 'projectSourceId'>,
        context: ActionExecutorContext): Promise<{ contentArtifactId: string; contentHeaderVersion: number; contentBodyVersion: number }>;
    persistPreparedContent: ReturnType<typeof createOwnServerDomainContentWriter>;
    settleProviderDomain?: ReturnType<typeof createDeploymentProviderDomainSettlementForHost>;
    retireProviderDomain?(request: Readonly<{ domain: DeploymentDomainHeaderV1; content: DeploymentDomainContentV1;
        context: ActionExecutorContext }>): Promise<Awaited<ReturnType<NonNullable<ActionExecutorDeps['deploymentAction']>>>>;
    /** An address that went away while its Environment stays. A removed Environment settles all of its own at once. */
    settleRemovedDomain?(domain: DeploymentDomainHeaderV1, signal: AbortSignal | undefined): Promise<unknown>;
    headers(context: ActionExecutorContext, actionId: string,
        request: Readonly<{ method: string; path: string; body?: unknown }>): Promise<Readonly<Record<string, string>>>;
}>) {
    const open = (id: string | null, context: ActionExecutorContext, effectActionId?: string) =>
        id === null ? Promise.resolve(null) : host.open(id, context, effectActionId);
    type Execute = NonNullable<ActionExecutorDeps['deploymentAction']>;
    async function settleTemporary(actionId: DomainAction, domain: DeploymentDomainHeaderV1, content: DeploymentDomainContentV1,
        serverId: string, context: ActionExecutorContext) {
        const workload = domain.providerPlacement?.workload;
        if (!workload || !host.settleProviderDomain) return failure('temporary_domain_origin_unavailable');
        const selected = resolveDomainIngress(content);
        if (selected.status !== 'ready' || !selected.temporary || selected.temporary.machineId !== workload.machineId
            || content.target.service === undefined || content.target.containerPort === undefined) return failure('target_mismatch');
        const provider = selected.temporary.provider;
        const job = DeploymentDomainTemporaryChildRpcV1Schema.parse({ v: 1, kind: 'domainTemporary', actionId,
            input: { serverId, environmentId: domain.environmentId, domainId: domain.id }, ...workload,
            expectedDomainRevision: domain.revision, providerPlacement: domain.providerPlacement,
            ...(isDeploymentDomainAddActionIdV1(actionId) ? {
                origin: { provider, target: { service: content.target.service, containerPort: content.target.containerPort } },
            } : {}) });
        const raw = await host.dispatch(job, context);
        if (isActionExecuteFailure(raw)) return raw;
        const observed = DeploymentDomainTemporaryChildResultV1Schema.safeParse(raw);
        if (!observed.success) return failure('invalid_action_transport_output');
        const result = observed.data;
        const settlement = { domain, content, serverId, actionId, context };
        if (result.kind === 'removed') return host.settleProviderDomain({ ...settlement, state: 'removed' });
        if (result.kind === 'unavailable' || result.kind === 'stopped' && content.hostname === null) {
            if (isDeploymentDomainAddActionIdV1(actionId)) {
                try {
                    const recorded = await host.settleProviderDomain({ ...settlement, state: 'failed' });
                    if (!recorded.ok) logger.debug('[Deployment] Temporary Domain failure settlement refused');
                } catch {
                    logger.debug('[Deployment] Temporary Domain failure settlement did not complete');
                }
            }
            return failure(result.reason, result.kind === 'unavailable' && result.approvalUrl ? { approvalUrl: result.approvalUrl } : undefined);
        }
        const { audience, testOnly } = selected.temporary;
        if (result.kind === 'stopped') {
            if (!content.hostname) return failure(result.reason);
            return host.settleProviderDomain({ ...settlement, temporary: { audience, testOnly, stoppedReason: result.reason },
                observation: { v: 1, state: 'failed', hostname: content.hostname, dns: [] } });
        }
        if (!accessProviderRefsEqualV1(result.route.provider, provider) || result.route.audience !== audience
            || result.route.testOnly !== testOnly) return failure('target_mismatch');
        const hostname = readDeploymentDomainAddressV1({ ...content, hostname: new URL(result.route.url).host });
        if (!hostname) return failure('invalid_action_transport_output');
        return host.settleProviderDomain({ ...settlement, temporary: { audience, testOnly },
            observation: { v: 1, state: 'active', hostname, dns: [] } });
    }
    const execute = async (actionId: Parameters<Execute>[0], raw: Parameters<Execute>[1], context: ActionExecutorContext,
        admitted?: Readonly<{ domain?: DeploymentDomainHeaderV1; content?: DeploymentDomainContentV1; environment?: DeploymentEnvironmentDetailV1 }>,
        reconcileTunnelConnectorsOnly?: true):
        Promise<Awaited<ReturnType<Execute>>> => {
        if (!isDeploymentDomainChildActionIdV1(actionId)) return failure('unsupported_action');
        let issued = false;
        let nativeScope: DomainNativeFailureScope | undefined;
        let dispatchedMachineId: string | undefined;
        let privateContent: DeploymentDomainContentV1 | undefined = admitted?.content;
        const run = async (): Promise<Awaited<ReturnType<Execute>>> => {
            try {
                const parsed = DeploymentActionInputSchemasV1[actionId].parse(raw);
                if ('mode' in parsed) return await previewOwnServerDomainDns(parsed, context, host);
                let input = parsed;
                let topology: DeploymentDomainTopologyV1 | undefined;
                let settledContent: DeploymentDomainContentV1 | undefined;
                if (isDeploymentDomainAddActionIdV1(actionId)) {
                    if (!context.externalActionExecutionAuthorization || !context.originalActionEnvelope) return failure('action_forbidden');
                    const original = DeploymentActionInputSchemasV1[actionId].parse(input);
                    const environment = requireOpenedDeploymentEnvironmentForHost(admitted?.environment ?? await host.readEnvironment({ environmentId: input.environmentId,
                        targetLinkId: original.targetLinkId, targetLinkScope: 'selected', context }));
                    const link = environment.targetLinks.find(item => item.targetLink.id === original.targetLinkId)?.targetLink;
                    if (!link) return failure('target_mismatch');
                    if ('content' in original) {
                        const selected = resolveDomainIngress(original.content, environment.content.ingress, true);
                        if (selected.status === 'unavailable') return failure(selected.reason, selected.details);
                        if (selected.temporary) {
                            if (link.source.kind !== 'host' || link.targetKind !== 'ownServer' || original.content.hostname !== null
                                || original.placements?.length || original.telemetryMachineId || original.membershipDeploymentId
                                || !host.settleProviderDomain) return failure('target_mismatch');
                            const member = link.members.find(item => item.state === 'active' && item.machineId === selected.temporary?.machineId);
                            if (!member) return failure('temporary_domain_origin_unavailable');
                            const { content, ...metadata } = original;
                            const reference = await host.createContent(content, environment.environment, context);
                            const accepted = await host.storage(actionId, { ...metadata, ...reference, provider: true, placements: [],
                                temporaryOrigin: { machineId: member.machineId, installationId: member.installationId } }, context);
                            if ('errorCode' in accepted || !('ok' in accepted) || !accepted.ok) return accepted;
                            const loaded = DeploymentDomainMutationResultV1Schema.parse(accepted);
                            if (!loaded.ok || loaded.domain.state === 'active') return loaded;
                            return await settleTemporary(actionId, loaded.domain, content, input.serverId, context);
                        }
                    }
                    // The stored Domain owns the outside check's default path and expected response.
                    let preparedInput: DeploymentDomainAddPreparedInputV1;
                    let content: DeploymentDomainContentV1;
                    if ('maintenancePage' in original) {
                        const { maintenancePage, contentArtifactId, contentHeaderVersion, contentBodyVersion, ...metadata } = original;
                        const opened = readDeploymentDomainArtifactV1({ contentArtifactId, contentHeaderVersion, contentBodyVersion },
                            await open(contentArtifactId, context));
                        if (!opened.ok) return failure(opened.error, undefined, opened.failureCause);
                        if (opened.content.target.kind === 'provider' || opened.content.target.kind === 'telemetry')
                            return failure('unsupported_action');
                        content = { ...opened.content, maintenancePage };
                        preparedInput = { ...metadata, ...await host.createContent(content, environment.environment, context) };
                    } else if ('content' in original) {
                        content = withDeploymentDomainHealthCheckDefaultV1(original.content);
                        const { content: _authored, ...metadata } = original;
                        preparedInput = { ...metadata, ...await host.createContent(content, environment.environment, context) };
                    } else if (admitted?.content) {
                        content = admitted.content;
                        preparedInput = original;
                    } else {
                        const opened = readDeploymentDomainArtifactV1(original, await open(original.contentArtifactId, context,
                            original.membershipDeploymentId ? DEPLOYMENT_DOMAIN_ADD_ACTION_ID_V1 : undefined));
                        if (!opened.ok) return failure(opened.error, undefined, opened.failureCause);
                        content = opened.content;
                        preparedInput = original;
                    }
                    privateContent = content;
                    const discovered = await discoverOwnServerDomainPlacement({ actionId, input: preparedInput,
                        environment, content, targetLinkId: original.targetLinkId, context }, host);
                    if (!discovered.ok) return discovered;
                    if (original.placements
                        && !isDeepStrictEqual(original.placements, discovered.placements)) return failure('target_mismatch');
                    const collector = discovered.collector;
                    input = { ...preparedInput, placements: discovered.placements.map(placement =>
                        collector && placement.listener === 'privateOrigin' && placement.machineId === collector.machineId
                            && placement.installationId === collector.installationId
                            ? { ...placement, telemetryCollectorDeploymentId: collector.deploymentId } : placement),
                        ...(discovered.telemetryMachineId ? { telemetryMachineId: discovered.telemetryMachineId } : {}) };
                    topology = discovered.topology;
                    if (content.privatePlacementBindings || discovered.placements.some(placement => placement.listener === 'privateOrigin')) {
                        const bindings = discovered.placements.flatMap(placement => {
                            if (placement.listener !== 'privateOrigin') return [];
                            const machine = topology?.machines.find(item => item.machineId === placement.machineId
                                && item.installationId === placement.installationId && item.dockerEngineId === placement.dockerEngineId);
                            const binding = machine?.settledPrivateBinding;
                            return binding && machine.caddy.privateOrigins?.some(origin => origin.serverId === placement.nativeServer)
                                ? [{ machineId: placement.machineId, installationId: placement.installationId,
                                    nativeServer: placement.nativeServer, dockerEngineId: placement.dockerEngineId, binding }] : [];
                        });
                        const { privatePlacementBindings: previous, ...authored } = content;
                        if (!isDeepStrictEqual(bindings.length ? bindings : undefined, previous)) {
                            settledContent = bindings.length ? { ...authored, privatePlacementBindings: bindings } : authored;
                        }
                    }
                }
                let domain: DeploymentDomainHeaderV1;
                if (admitted?.domain) domain = admitted.domain;
                else {
                    const accepted = actionId === 'deployments.domains.verify'
                        ? await host.storage('deployments.domains.get', {
                            serverId: input.serverId, environmentId: input.environmentId, domainId: input.domainId,
                        }, context) : await host.storage(actionId, input, context);
                    if ('errorCode' in accepted || !('ok' in accepted) || !accepted.ok) return accepted;
                    const loaded = DeploymentActionOutputSchemasV1['deployments.domains.add'].parse(accepted);
                    if (!loaded.ok) return loaded;
                    domain = loaded.domain;
                    if (isDeploymentDomainAddActionIdV1(actionId) && domain.state === 'active'
                        || domain.deletedAtMs !== undefined) return loaded;
                }
                if (actionId === 'deployments.domains.verify' && domain.revision !== input.expectedDomainRevision)
                    return failure('deployment_conflict');
                if ('projection' in input && input.projection === 'certificateRenewal') {
                    const capture = domain.placements?.find(item => item.desired && item.listener === 'public');
                    let certificateRenewal: DeploymentDomainCertificateRenewalObservationV1 = { kind: 'unknown' };
                    if (capture) {
                        try {
                            const result = await host.dispatch({ v: 1, kind: 'domain', actionId: 'deployments.domains.verify',
                                input: { serverId: input.serverId, environmentId: input.environmentId, domainId: input.domainId },
                                machineId: capture.placement.machineId, installationId: capture.placement.installationId,
                                expectedDomainRevision: domain.revision, capture, projection: input.projection }, context);
                            if (isActionExecuteFailure(result)) {
                                if (result.errorCode !== 'native_route_unavailable' && result.errorCode !== 'required_fact_unavailable') return result;
                                return { ok: true, environmentId: domain.environmentId, revision: domain.revision, domain, certificateRenewal };
                            }
                            const observed = DeploymentDomainCertificateRenewalObservationV1Schema.safeParse(result);
                            if (!observed.success) return failure('invalid_action_transport_output');
                            certificateRenewal = observed.data;
                        } catch (error) {
                            context.signal?.throwIfAborted();
                            const code = readRpcErrorCode(error);
                            if (isActionExecuteFailure(error)) return error;
                            if (code !== MACHINE_RPC_UNREACHABLE_ERROR_CODE && code !== MACHINE_RPC_TIMEOUT_ERROR_CODE
                                && code !== RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE && code !== RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE
                                && code !== RPC_ERROR_CODES.OUTCOME_UNKNOWN && code !== RPC_ERROR_CODES.MACHINE_ROLE_INACTIVE
                                && code !== RPC_ERROR_CODES.METHOD_NOT_AVAILABLE) throw error;
                        }
                    }
                    return { ok: true, environmentId: domain.environmentId, revision: domain.revision, domain, certificateRenewal };
                }
                if (domain.providerPlacement?.workload) {
                    if (!privateContent) {
                        const opened = readDeploymentDomainArtifactV1(domain, await open(domain.contentArtifactId, context));
                        if (!opened.ok) return failure(opened.error, undefined, opened.failureCause);
                        privateContent = opened.content;
                    }
                    return await settleTemporary(actionId, domain, privateContent, input.serverId, context);
                }
                let captures = domain.placements ?? [];
                if (!captures.length) return failure('native_route_unavailable');
                const actionOperationId = context.operationAcceptance?.operationId;
                if (actionId !== 'deployments.domains.verify' && !actionOperationId) return failure('operation_unavailable');
                nativeScope = { environmentId: input.environmentId, domainId: input.domainId, step: 'native_execution',
                    ...(isDeploymentDomainAddActionIdV1(actionId) && privateContent?.cloudflarePreparation
                        ? { tunnelId: privateContent.cloudflarePreparation.tunnelId } : {}) };
                if (settledContent) {
                    const capture = captures.find(item => item.desired && item.listener === 'privateOrigin')
                        ?? captures.find(item => item.desired);
                    if (!capture) return failure('target_mismatch');
                    domain = await host.persistPreparedContent({ domain, capture, context, content: settledContent });
                    privateContent = settledContent;
                    captures = domain.placements ?? [];
                }
                if (isDeploymentDomainAddActionIdV1(actionId) && topology?.tunnelOrigin) {
                    // Add's discovery already opened this private content; preparation returns its own authored update.
                    const prepared = await prepareCloudflareDomainForHost({ domain, content: privateContent!,
                        membershipReconciliation: 'membershipDeploymentId' in input && input.membershipDeploymentId !== undefined,
                        topology, context, host, ...(reconcileTunnelConnectorsOnly ? { reconcileTunnelConnectorsOnly } : {}) });
                    domain = prepared.domain;
                    captures = domain.placements ?? [];
                    privateContent = prepared.content;
                    if (privateContent.cloudflarePreparation) nativeScope = { ...nativeScope,
                        tunnelId: privateContent.cloudflarePreparation.tunnelId };
                } else if (actionId === 'deployments.domains.verify' || isDeploymentDomainRemoveActionIdV1(actionId)) {
                    if (!privateContent) {
                        const opened = readDeploymentDomainArtifactV1(domain, await open(domain.contentArtifactId, context));
                        if (!opened.ok) return failure(opened.error, undefined, opened.failureCause);
                        privateContent = opened.content;
                    }
                }
                const tunnelOwnership = isDeploymentDomainRemoveActionIdV1(actionId) && privateContent?.cloudflarePreparation
                    ? resolveCloudflareDomainTunnelOwnership(privateContent,
                        requireOpenedDeploymentEnvironmentForHost(admitted?.environment ?? await host.readEnvironment({ environmentId: input.environmentId, context })).content.cloudflareTunnels)
                    : undefined;
                // Retire a changed route before replacing the same exact native id.
                // Both effects spend the captured admission, not another Action.
                const observations = [];
                let dnsComparison: DeploymentDomainDnsComparisonV1 | undefined;
                const nativeCleanupWarnings: DeploymentNativeCleanupWarningV1[] = [];
                const dispatchCapture = async (capture: (typeof captures)[number]) => {
                    context.signal?.throwIfAborted();
                    const cloudflareConnector = privateContent && cloudflareDomainConnectorForTarget(privateContent, capture.placement);
                    let result: unknown;
                    try {
                        result = await host.dispatch({ v: 1, kind: 'domain', actionId,
                            input: { serverId: input.serverId, environmentId: input.environmentId, domainId: input.domainId },
                            machineId: capture.placement.machineId, installationId: capture.placement.installationId,
                            expectedDomainRevision: domain.revision, capture,
                            ...(topology ? { topology } : {}),
                            ...(actionOperationId ? { actionOperationId } : {}),
                            ...(cloudflareConnector && (capture.desired || capture.retireSharedTunnel === true) ? { cloudflareConnector } : {}),
                            ...(!capture.desired && captures.some((other, index) => other.placement.machineId === capture.placement.machineId
                                && (other.desired || index > captures.indexOf(capture))) ? { firewallSettledLater: true } : {}),
                        }, context);
                    } catch (error) {
                        const diagnostic = projectDeploymentException(error, { signal: context.signal, phase: 'deployment.domain.native_execution' });
                        return { ok: false as const, failure: { ...failure(diagnostic.errorCode,
                            (error instanceof Error && 'details' in error ? error.details : undefined) ?? diagnostic.details,
                            diagnostic.failureCause, diagnostic.effectAttempted,
                            nativeScope && { ...nativeScope, tunnelId: undefined, machineId: capture.placement.machineId }), error: diagnostic.error } };
                    }
                    if (result && typeof result === 'object' && 'errorCode' in result && typeof result.errorCode === 'string')
                        return { ok: false as const, failure: failure(result.errorCode, 'details' in result ? result.details : undefined,
                            'failureCause' in result ? result.failureCause : undefined,
                            'effectAttempted' in result ? result.effectAttempted : undefined,
                            nativeScope && { ...nativeScope, tunnelId: undefined, machineId: capture.placement.machineId }) };
                    if (actionId === 'deployments.domains.verify') {
                        const observation = DeploymentDomainVerifyChildResultV1Schema.safeParse(result);
                        if (!observation.success) return { ok: false as const, failure: failure('invalid_action_transport_output') };
                        const { dnsComparison: comparison, ...semantic } = observation.data;
                        return { ok: true as const, observation: semantic,
                            ...(capture.desired && capture.listener === 'public' ? { dnsComparison: comparison } : {}) };
                    }
                    // A port that stays let through is named beside the finished removal; only the rest is signed.
                    const { nativeCleanupWarnings: warnings, ...signed } = isRecord(result) ? result : { nativeCleanupWarnings: undefined };
                    const observation = DeploymentDomainObservationV1Schema.safeParse(signed);
                    if (!observation.success) return { ok: false as const, failure: failure('invalid_action_transport_output') };
                    for (const warning of Array.isArray(warnings) ? warnings : []) {
                        const parsed = DeploymentNativeCleanupWarningV1Schema.safeParse(warning);
                        if (parsed.success) nativeCleanupWarnings.push(parsed.data);
                    }
                    return { ok: true as const, observation: observation.data };
                };
                for (const wave of [captures.filter(capture => !capture.desired), captures.filter(capture => capture.desired)]) {
                    if (!wave.length) continue;
                    // Group by machineId so captures on the same machine (e.g. privateOrigin + public)
                    // serialize on its machineNativeEffectAdmission while distinct machines run concurrently.
                    const byMachine = new Map<string, Array<{ index: number; capture: (typeof captures)[number] }>>();
                    for (const [index, capture] of wave.entries()) {
                        const group = byMachine.get(capture.placement.machineId) ?? [];
                        group.push({ index, capture });
                        byMachine.set(capture.placement.machineId, group);
                    }
                    const waveResults = new Array<Awaited<ReturnType<typeof dispatchCapture>>>(wave.length);
                    await mapWithConcurrency([...byMachine.values()], 4, async group => {
                        for (const { index, capture } of group) {
                            const entry = await dispatchCapture(capture);
                            waveResults[index] = entry;
                            if (!entry.ok) return;
                        }
                    }, { signal: context.signal });
                    for (const entry of waveResults) {
                        if (!entry) continue;
                        if (!entry.ok) return entry.failure;
                        if ('dnsComparison' in entry && entry.dnsComparison !== undefined) dnsComparison = entry.dnsComparison;
                        observations.push(entry.observation);
                    }
                }
                // Native removal retires the final connector before provider
                // retirement. Home already captured whether it is shared.
                const tunnel = isDeploymentDomainRemoveActionIdV1(actionId) && privateContent
                    && observations.every(observation => observation.state === 'removed')
                    ? await disableCloudflareDomainForHost(privateContent, context,
                        captures.some(capture => capture.retireSharedTunnel === true), tunnelOwnership) : undefined;
                const body = DeploymentDomainTransitionInputV1Schema.parse({ serverId: input.serverId,
                    environmentId: input.environmentId, domainId: input.domainId, expectedDomainRevision: domain.revision, observations });
                const path = `/v1/deployments/environments/${encodeURIComponent(input.environmentId)}/domains/${encodeURIComponent(input.domainId)}/transitions`;
                const headers = await host.headers(context, actionId satisfies DomainAction, { method: 'POST', path, body });
                context.signal?.throwIfAborted();
                issued = true;
                const response = await axios.request<unknown>({ method: 'POST', url: `${host.serverHttpBaseUrl}${path}`,
                    headers, data: body, ...(context.signal ? { signal: context.signal } : {}), validateStatus: () => true });
                const settled = DeploymentDomainMutationResultV1Schema.safeParse(response.data);
                if (!settled.success) return failure('outcome_unknown', nativeScope);
                if (settled.data.ok && (isDeploymentDomainAddActionIdV1(actionId) || actionId === 'deployments.domains.verify')) {
                    const refused = observations.find(({ capture, networkExposure }) => capture.desired
                        && capture.listener === 'privateOrigin' && networkExposure?.kind === 'unavailable'
                        && networkExposure.reason === 'private_scope_unenforceable')?.networkExposure;
                    if (refused?.kind === 'unavailable') return failure(refused.reason, {
                        requiredFact: refused.requiredFact, remedy: refused.remedy,
                    });
                }
                const healthCoverage = settled.data.ok && isDeploymentDomainAddActionIdV1(actionId)
                    && (settled.data.domain.state === 'active' || settled.data.domain.state === 'warning')
                    ? await context.deploymentDomainHealthEnrollment?.(settled.data.domain, context) : undefined;
                return { ...settled.data, ...(healthCoverage ? { healthCoverage } : {}), ...(settled.data.ok && tunnel ? { tunnel } : {}),
                    ...(settled.data.ok && dnsComparison ? { dnsComparison } : {}),
                    ...(settled.data.ok && isDeploymentDomainRemoveActionIdV1(actionId) && nativeCleanupWarnings.length ? { nativeCleanupWarnings } : {}) };
            } catch (error) {
                const diagnostic = issued ? projectDeploymentFailure('outcome_unknown', error, 'deployment.domain.native_execution')
                    : projectDeploymentException(error, { signal: context.signal, phase: 'deployment.domain.native_execution' });
                return { ...failure(diagnostic.errorCode, !issued ? (error instanceof Error && 'details' in error ? error.details : undefined)
                    ?? diagnostic.details : undefined,
                    diagnostic.failureCause, diagnostic.effectAttempted,
                    nativeScope && { ...nativeScope, tunnelId: undefined, machineId: dispatchedMachineId }), error: diagnostic.error };
            }
        };
        const result = await run();
        // All post-admission failures settle here, including Home refusals and malformed native results.
        // Preparation may have created a tunnel before throwing; its details carry that same owned context.
        if (!nativeScope) return result;
        if (isActionExecuteFailure(result)) return { ...failure(result.errorCode, result.details,
            result.failureCause, result.effectAttempted, nativeScope), error: result.error };
        if ('ok' in result && !result.ok && 'error' in result && typeof result.error === 'string')
            return failure(result.error, undefined, undefined, undefined, nativeScope);
        return result;
    };
    async function reconcileMembership(input: DomainMembershipInput & Readonly<{ deploymentId: string; reconcileTunnelConnectorsOnly?: true }>,
        admittedContext: ActionExecutorContext, admitted?: Readonly<{
            environment: Awaited<ReturnType<typeof host.readEnvironment>>;
            membershipMachines: ReturnType<typeof selectDomainMembershipMachines>;
        }>): Promise<ActionExecuteFailure | null> {
        // A template's reviewed deploy leaf spends the accepted root for these sibling Domain effects.
        const originalAuthorization = readHostReviewedChildOriginalAuthorizationV1(admittedContext);
        const context = originalAuthorization
            ? { ...admittedContext, externalActionExecutionAuthorization: originalAuthorization } : admittedContext;
        const environment = requireOpenedDeploymentEnvironmentForHost(admitted?.environment ?? await host.readEnvironment({ environmentId: input.environmentId, context }));
        const link = environment.targetLinks.find(item => item.targetLink.id === input.targetLinkId)?.targetLink;
        if (!link) return failure('target_mismatch');
        const membershipMachines = admitted?.membershipMachines ?? selectDomainMembershipMachines(link.members, input.machines);
        const lineage = getDeploymentTargetLinkLineageV1(link, environment.targetLinks.map(item => item.targetLink));
        const ingress = environment.content.ingress;
        if (input.reconcileTunnelConnectorsOnly && ingress?.kind !== 'cloudflareTunnel') return failure('deployment_conflict');
        const count = (ingress?.kind === 'cloudflareTunnel' ? ingress.connectorsPerMachine : undefined)
            ?? DEFAULT_CLOUDFLARE_TUNNEL_CONNECTORS_PER_MACHINE;
        let revision = environment.environment.revision;
        for await (const domain of readEnvironmentDomainsForHost(input.environmentId, context, host)) {
            if (domain.provider || !lineage.has(domain.targetLinkId)) continue;
            if (domain.contentArtifactId === null) return failure('deployment_content_unavailable');
            context.signal?.throwIfAborted();
            let openedContent: DeploymentDomainContentV1 | undefined;
            if (input.reconcileTunnelConnectorsOnly) {
                if (domain.provider || domain.state === 'removing') continue;
                const opened = readDeploymentDomainArtifactV1(domain, await open(
                    domain.contentArtifactId, context, DEPLOYMENT_DOMAIN_ADD_ACTION_ID_V1));
                if (!opened.ok) return failure(opened.error, undefined, opened.failureCause);
                const prepared = opened.content.cloudflarePreparation;
                if (!prepared?.connectors?.length || opened.content.target.kind === 'telemetry') continue;
                if (domain.state === 'active'
                    && (prepared.connectorsPerMachine ?? DEFAULT_CLOUDFLARE_TUNNEL_CONNECTORS_PER_MACHINE) === count) continue;
                openedContent = opened.content;
            }
            const result = await execute('deployments.domains.add', { serverId: host.serverId,
                environmentId: input.environmentId, domainId: domain.id, expectedDomainRevision: domain.revision,
                expectedRevision: revision, targetLinkId: link.id, expectedTargetLinkRevision: link.revision,
                contentArtifactId: domain.contentArtifactId, contentHeaderVersion: domain.contentHeaderVersion,
                contentBodyVersion: domain.contentBodyVersion,
                requestKey: createHash('sha256').update(JSON.stringify([input.requestKey, domain.id])).digest('hex'),
                membershipDeploymentId: input.deploymentId, membershipMachines }, context,
                { environment, ...(openedContent ? { content: openedContent } : {}) }, input.reconcileTunnelConnectorsOnly);
            if (isActionExecuteFailure(result)) return result;
            const settled = DeploymentActionOutputSchemasV1['deployments.domains.add'].safeParse(result);
            if (!settled.success) return deploymentOutputValidationFailure('deployments.domains.add', undefined, settled.error);
            if (!settled.data.ok) return failure(settled.data.error);
            if (settled.data.domain.state !== 'active') return failure('native_route_unavailable');
            revision = settled.data.revision;
        }
        return null;
    }
    async function reconcileTelemetryDomains(input: Readonly<{
        environmentId: string; targetLinkId: string; deploymentId: string; requestKey: string;
    }>, admittedContext: ActionExecutorContext): Promise<ActionExecuteFailure | null> {
        const originalAuthorization = readHostReviewedChildOriginalAuthorizationV1(admittedContext);
        const context = originalAuthorization
            ? { ...admittedContext, externalActionExecutionAuthorization: originalAuthorization } : admittedContext;
        const environment = await host.readEnvironment({ environmentId: input.environmentId, context });
        const collectorMachineId = environment.environment.telemetryMachineId;
        if (!collectorMachineId || environment.environment.runtimeTargetLinkId !== input.targetLinkId) return null;
        const collector = await host.readTelemetryCollectorPlacement?.(collectorMachineId, context);
        if (!collector || collector.kind !== 'ready') return null;
        const link = environment.targetLinks.find(item => item.targetLink.id === input.targetLinkId)?.targetLink;
        if (!link) return failure('target_mismatch');
        const membershipMachines = selectDomainMembershipMachines(link.members);
        let revision = environment.environment.revision;
        for await (const domain of readEnvironmentDomainsForHost(input.environmentId, context, host)) {
            if (domain.provider || domain.state === 'removing' || domain.deletedAtMs !== undefined
                || domain.targetLinkId !== input.targetLinkId) continue;
            if (domain.contentArtifactId === null) return failure('deployment_content_unavailable');
            context.signal?.throwIfAborted();
            const opened = readDeploymentDomainArtifactV1(domain, await open(
                domain.contentArtifactId, context, DEPLOYMENT_DOMAIN_ADD_ACTION_ID_V1));
            if (!opened.ok) return failure(opened.error, undefined, opened.failureCause);
            if (opened.content.target.kind !== 'telemetry' || opened.content.cloudflarePreparation) continue;
            const desiredCaptures = (domain.placements ?? []).filter(capture => capture.desired);
            const edgeMachineId = environment.content?.ingress?.kind === 'edgeCaddy'
                ? environment.content.ingress.edgeMachineId : undefined;
            const matchesCollector = domain.state === 'active' && desiredCaptures.length > 0
                && desiredCaptures.every(capture => capture.listener === 'privateOrigin'
                    ? capture.placement.machineId === collector.machineId
                        && capture.placement.installationId === collector.installationId
                        && (collector.deploymentId !== undefined
                            ? capture.telemetryCollector?.machineId === collectorMachineId
                                && capture.telemetryCollector.deploymentId === collector.deploymentId
                            : capture.telemetryCollector === undefined)
                    : edgeMachineId !== undefined
                        ? capture.placement.machineId === edgeMachineId
                        : capture.placement.machineId === collector.machineId
                            && capture.placement.installationId === collector.installationId);
            if (matchesCollector) continue;
            const result = await execute('deployments.domains.add', { serverId: host.serverId,
                environmentId: input.environmentId, domainId: domain.id, expectedDomainRevision: domain.revision,
                expectedRevision: revision, targetLinkId: link.id, expectedTargetLinkRevision: link.revision,
                contentArtifactId: domain.contentArtifactId, contentHeaderVersion: domain.contentHeaderVersion,
                contentBodyVersion: domain.contentBodyVersion,
                requestKey: createHash('sha256').update(JSON.stringify([input.requestKey, 'telemetry', domain.id])).digest('hex'),
                membershipDeploymentId: input.deploymentId, membershipMachines },
                context, { environment, content: opened.content });
            if (isActionExecuteFailure(result)) return result;
            const settled = DeploymentActionOutputSchemasV1['deployments.domains.add'].safeParse(result);
            if (!settled.success) return deploymentOutputValidationFailure('deployments.domains.add', undefined, settled.error);
            if (!settled.data.ok) return failure(settled.data.error);
            if (settled.data.domain.state !== 'active') return failure('native_route_unavailable');
            revision = settled.data.revision;
        }
        return null;
    }
    return Object.assign((...args: Parameters<Execute>) => execute(args[0], args[1], args[2]), {
        reconcileMembership,
        reconcileTelemetryDomains,
        async retireEnvironment(input: Pick<DeploymentTeardownInputV1, 'environmentId' | 'expectedRevision' | 'requestKey'>
            & Partial<Pick<DeploymentTeardownInputV1, 'targetLinkId' | 'machines' | 'removeEnvironment'>> & Readonly<{ deploymentId?: string }>,
            context: ActionExecutorContext, warnings?: DeploymentNativeCleanupWarningV1[]): Promise<ActionExecuteFailure | null> {
            const { environmentId, expectedRevision, requestKey } = input;
            let environment: DeploymentEnvironmentDetailV1 | undefined;
            if (input.machines && input.targetLinkId && input.deploymentId) {
                environment = await host.readEnvironment({ environmentId, context });
                const link = environment.targetLinks.find(item => item.targetLink.id === input.targetLinkId)?.targetLink;
                if (!link) return failure('target_mismatch');
                const membershipMachines = selectDomainMembershipMachines(link.members, input.machines);
                if (membershipMachines.length) return reconcileMembership({
                    ...input, targetLinkId: input.targetLinkId, deploymentId: input.deploymentId }, context, { environment, membershipMachines });
            }
            const scope = selectDeploymentTeardownDomainScopeV1(input);
            for await (const domain of readEnvironmentDomainsForHost(environmentId, context, host)) {
                if (scope.targetLinkId !== undefined && domain.targetLinkId !== scope.targetLinkId) continue;
                let hostname: string | undefined;
                let result: Awaited<ReturnType<Execute>>;
                try {
                    context.signal?.throwIfAborted();
                    const opened = readDeploymentDomainArtifactV1(domain, await open(domain.contentArtifactId, context));
                    if (!opened.ok) result = failure(opened.error, undefined, opened.failureCause);
                    else {
                        hostname = opened.content.hostname ?? undefined;
                        if (domain.provider && !domain.providerPlacement?.workload) {
                            result = host.retireProviderDomain
                                ? await host.retireProviderDomain({ domain, content: opened.content, context }) : failure('unsupported_action');
                        } else {
                            if (opened.content.cloudflarePreparation && !environment) {
                                environment = await host.readEnvironment({ environmentId, context });
                            }
                            result = await execute('deployments.domains.remove', { serverId: host.serverId,
                                environmentId, domainId: domain.id, expectedDomainRevision: domain.revision, expectedRevision, requestKey }, context,
                                { domain, content: opened.content, ...(environment ? { environment } : {}) });
                        }
                    }
                } catch (error) {
                    result = projectDeploymentFailure(context.signal?.aborted ? 'cancelled' : 'native_route_unavailable', error,
                        'deployment.teardown.removeDomain');
                }
                if ('ok' in result && result.ok) {
                    if ('nativeCleanupWarnings' in result) warnings?.push(...result.nativeCleanupWarnings ?? []);
                    if (!input.removeEnvironment) await host.settleRemovedDomain?.(domain, context.signal);
                    continue;
                }
                // An approval hold is not a settled removal; it has no public error of its own.
                const diagnostic = isActionExecuteFailure(result) ? result
                    : failure('error' in result && typeof result.error === 'string' ? result.error : 'invalid_action_output');
                const recovery = projectDeploymentFailureRecoveryV1(isRecord(diagnostic.details) ? diagnostic.details : {});
                return { ...diagnostic, details: { environmentId, domainId: domain.id,
                    ...(hostname ? { domainHostname: hostname } : {}), step: 'removeDomain', partial: true,
                    requiredFact: recovery.requiredFact, remedy: recovery.remedy } };
            }
            return null;
        },
    });
}
