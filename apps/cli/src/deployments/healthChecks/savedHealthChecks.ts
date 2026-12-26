import { randomUUID } from 'node:crypto';
import { logger } from '@/ui/logger';
import { StrictJsonValueSchema } from '@happier-dev/protocol/json/strictJsonValue';
import { TELEMETRY_COSTS_READ_ACTION_ID_V1, TELEMETRY_METRICS_READ_ACTION_ID_V1 } from '@happier-dev/database-protocol';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { readUnexpectedActionErrorDiagnosticV1 } from '@happier-dev/protocol/actions/actionFailureCauseV1';
import { readPluginActionFailureAuthorPayload } from '@happier-dev/protocol/plugins/actions/invocation';
import { refuseDeploymentArtifactRead } from '@/deployments/deploymentFailure';
import { deploymentUnavailableDiagnostic } from '../deploymentFailure';
import { createCanonicalJsonSigningInput } from '@happier-dev/protocol/crypto/canonicalJson';
import { readExternalActionBindingAuthority } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { MachineServicesDetailResultV1Schema } from '@happier-dev/protocol/actions/specs/machine/services';
import type { AccountSettings, ActionExecutorContext } from '@happier-dev/protocol';
import { dispatchOriginalAccountAction, projectChildExternalActionRequesterInvocation } from '@/api/externalActionExecutionAuthorization';
import { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { ENVIRONMENT_SAVED_HEALTH_READ_ACTION_REF_V1, HEALTH_CHECK_DOMAIN_REMOVED_REASON_V1, type EnvironmentSavedHealthReadInputV1 } from '@happier-dev/protocol/deployments/healthCheckV1';
import { readRetainedVerifiedExternalActionRequester } from '@/daemon/agentIsolation/verifiedExternalActionRequester';
import { readSavedHealthCheckSourceForHost, type SavedHealthCheckSourceRead } from './readSavedHealthCheckSource';
import { HealthCheckSetupPreviewResultV1Schema, type HealthCheckSetupPreviewInputV1, type HealthCheckSetupPreviewResultV1, type HealthCheckSourceConfigV1 } from '@happier-dev/protocol/deployments/healthCheckSourceV1';
import type { HealthChecksService, HealthCheckKindCatalogV1, JsonValue } from '@happier-dev/plugin-sdk';
import { z } from 'zod/mini';
import { isPluginError, PluginError } from '@happier-dev/plugin-sdk/errors';
import type { ActionsService } from '@happier-dev/plugin-sdk/actions';
import type { HttpService } from '@happier-dev/plugin-sdk/http';
import type { PluginMachineMaterializationRefV1 } from '@happier-dev/protocol';
import { ARTIFACT_LIST_PAGE_MAX_ITEMS_V1 } from '@happier-dev/protocol/artifacts/artifactListPageV1';
import { DEPLOYMENT_DOMAIN_VERIFY_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { DeploymentDomainAttachedVerifyResultV1Schema, DeploymentDomainListResultV1Schema, DeploymentEnvironmentGetResultV1Schema, DeploymentEnvironmentUpdateResultV1Schema,
    type DeploymentDomainCertificateRenewalObservationV1, type DeploymentDomainHeaderV1, type DeploymentEnvironmentHeaderV1, type DeploymentTargetLinkHeaderV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { readDeploymentDomainArtifactV1, type DeploymentArtifactDocumentV1 } from '@happier-dev/deployments';
import type { HealthCheckResultV1 } from '@happier-dev/protocol/activity/usageNoticeArtifactV1';
import { HEALTH_CHECK_KINDS_V1, HEALTH_CHECK_BUILTIN_PLUGIN_ID_V1, HealthCheckResultV1Schema, HealthCheckDomainHttpConfigV1Schema,
    type HealthCheckDefinitionV1,
    HealthCheckHeartbeatConfigV1Schema, SavedHealthCheckSelectorV1Schema } from '@happier-dev/protocol/activity/usageNoticeArtifactV1';
import type { ResolveAutomationEventAdoptedDefinitionSetV1 } from '@/plugins/runtime/automations/automationEventActionExecutor';
import type { PluginInvocationServicesSeed } from '@/plugins/runtime/invocation/services/types';
import { readRequesterPluginEventDefinitionSet } from '@/plugins/runtime/automations/requesterAutomationEventPublication';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { readAdoptedHealthCheckBatch } from './readAdoptedHealthCheckBatch';
import { readCertificateHealthCheckV1, readHttpHealthCheckV1, type AdmittedHttpHealthCheckV1, type HealthCheckFiniteLeafContextV1 } from './finiteHttpHealthCheck';
import { admitSavedEndpointCheck, readSavedEndpointCheck } from './savedEndpointCheck';
import { readHeartbeatHealthCheckV1 } from './finiteHeartbeatHealthCheck';
import { finiteHealthCheckResult } from './finiteHealthCheckResult';
import { PLUGIN_SERVICE_DESCRIPTORS } from '@/plugins/runtime/invocation/services/unavailable';
import { resolveDeploymentCreationDefaultsV1, deploymentDomainProbeVantageV1 } from '@happier-dev/deployments';
import { compilePluginJsonSchema } from '@happier-dev/protocol/plugins/actions/json-schema-validation';
import { isValidPluginJsonSchemaValue } from '@happier-dev/protocol/plugins/actions/protocol-composable-schema';

function builtin(check: HealthCheckDefinitionV1): boolean {
    return check.kind.pluginId === HEALTH_CHECK_BUILTIN_PLUGIN_ID_V1
        && HEALTH_CHECK_KINDS_V1.some(kind => kind === check.kind.localId);
}

function contributed(check: HealthCheckDefinitionV1, kinds: HealthCheckKindCatalogV1) {
    const kind = kinds.find(candidate => candidate.pluginId === check.kind.pluginId && candidate.id === check.kind.localId);
    if (!kind) return unavailable('health_check_kind_unavailable');
    if (!isValidPluginJsonSchemaValue(compilePluginJsonSchema(kind.configSchema), check.config)) {
        return unavailable('source_config_invalid');
    }
    return kind;
}

function unavailable(code: string, cause?: unknown, phase = 'deployment.health_check'): never {
    const error = new PluginError({ code, message: 'The saved health check is unavailable', retryable: false }, { cause });
    throw code === 'deployment_unavailable' ? deploymentUnavailableDiagnostic(error, phase, 'native_failure', cause) : error;
}

function missingDomainServingAddress(cause?: unknown): never {
    throw deploymentUnavailableDiagnostic(new PluginError({ code: 'deployment_unavailable',
        message: 'The app has no available Domain serving address for this health check.', retryable: false,
        details: { requiredFact: 'domainServingAddress',
            remedy: 'Deploy the app successfully, then add its Domain before setting up this health check.' },
    }, { cause }), 'deployment.health_check.domain.serving_address', 'binding_missing', cause);
}

type RefusedDomain = Readonly<{ reason: string; refuse(): never }>;

export type SavedDomainMemberResult = Readonly<{
    machineId: string; installationId: string; serviceId: string;
    origin?: Extract<AdmittedHttpHealthCheckV1['target'], { kind: 'domain' }>['privateOrigin'];
    result: HealthCheckResultV1;
}>;

export type SavedDomainObservationResult = Readonly<{ result: HealthCheckResultV1; memberResult?: never; expectedPublicResult?: never }>
    | Readonly<{ result?: never; memberResult: SavedDomainMemberResult; expectedPublicResult?: HealthCheckResultV1 }>;

export type SavedMachineServiceHealthResult = Readonly<{
    serverId: string; sourceInstanceId: string; caller: PluginMachineMaterializationRefV1; occurrenceId: string;
    subject: Readonly<{ kind: 'machineService'; machineId: string; serviceId: string }>;
    generation: string | null; check: HealthCheckDefinitionV1; result: HealthCheckResultV1;
    /** The other person whose own saved check this is. Absent for the installed Account's checks. */
    requesterAccountId?: string;
    retirementSignal?: AbortSignal;
}>;

type AdmittedSavedHealthCheck = NonNullable<ActionExecutorContext['admittedSavedHealthCheck']>;
type ReadCollectorTelemetry = NonNullable<HealthChecksService['readCollectorTelemetry']>;
const metricsReadAction = parseQualifiedPluginActionId(TELEMETRY_METRICS_READ_ACTION_ID_V1)!;
const costsReadAction = parseQualifiedPluginActionId(TELEMETRY_COSTS_READ_ACTION_ID_V1)!;
type SavedHealthCheckServices = Readonly<{
    actions: ActionsService;
    http: HttpService;
    bindAdmittedActions?(check: AdmittedSavedHealthCheck): ActionsService | null;
}>;

/** One finite admission over the existing adopted source and live service read. */
export function createSavedHealthChecksHost(input: Readonly<{
    /** Local profile for client contexts and service-result publication. */
    serverId: string;
    /** Exact portable Home identity for deployment Actions. */
    homeServerIdentityId: string | null;
    /** Same Account whose daemon credentials own the adopted definition set. */
    sourceAccountId?: string | null;
    resolveAdoptedDefinitionSet: ResolveAutomationEventAdoptedDefinitionSetV1;
    readKinds?(): HealthCheckKindCatalogV1;
    readSavedSource?(sourceInstanceId: string, signal: AbortSignal): Promise<SavedHealthCheckSourceRead>;
    readEnvironmentSavedResults?(request: EnvironmentSavedHealthReadInputV1 & Readonly<{ machineId: string; installationId: string }>,
        seed: PluginInvocationServicesSeed, signal: AbortSignal): Promise<unknown>;
    readAccountSettings?(signal: AbortSignal): Promise<Readonly<{ accountId: string; settings: Pick<AccountSettings, 'deploymentDefaultsV1'> }>>;
    resolveSourceOwner?(): Readonly<{ caller: PluginMachineMaterializationRefV1; occurrenceId: string }> | null;
    readCollectorTelemetry?(request: Readonly<{ accountId: string; serverId: string; machineId: string;
        invocation: Readonly<{ action: typeof metricsReadAction; input: JsonValue }>;
        requestId: string; signal: AbortSignal;
        requester?: ExternalActionExecutionAuthorizationV1 }>): Promise<import('@happier-dev/protocol').ActionExecuteResult>;
    readObserver(): Readonly<{ machineId: string; installationId: string }> | null;
    openDomainArtifact?(artifactId: string, signal: AbortSignal): Promise<DeploymentArtifactDocumentV1 | null>;
    openDomainArtifacts?(artifactIds: readonly string[], signal: AbortSignal,
        /** The other person whose own saved check reads. Absent for the installed Account's checks. */
        requester?: ExternalActionExecutionAuthorizationV1): Promise<readonly PromiseSettledResult<DeploymentArtifactDocumentV1 | null>[]>;
    onServiceResult?(input: SavedMachineServiceHealthResult): Promise<void> | void;
    readPrivateOrigin?: HealthCheckFiniteLeafContextV1['readPrivateOrigin'];
    onDomainRemoved?(request: Readonly<{ serverId: string; environmentId: string; domainId: string; accountId: string;
        requester?: ExternalActionExecutionAuthorizationV1; signal: AbortSignal }>): Promise<boolean>;
    onDomainResult?(input: Readonly<{ sourceInstanceId: string; sourceRevision: string; requesterAccountId?: string;
        caller: PluginMachineMaterializationRefV1; occurrenceId: string; check: HealthCheckDefinitionV1;
        checkId: string; kind: 'http' | 'certificate';
        subject: Readonly<{ kind: 'environment'; environmentId: string }>;
        environment: DeploymentEnvironmentHeaderV1; targetLink: DeploymentTargetLinkHeaderV1;
        domain: DeploymentDomainHeaderV1; observer: Readonly<{ machineId: string; installationId: string }>;
        tlsKind?: 'custom' | 'managed'; signal: AbortSignal }> & SavedDomainObservationResult): Promise<void> | void;
    now?(): number;
    manageHeartbeat?(request: Readonly<{ caller: PluginMachineMaterializationRefV1;
        input: Parameters<HealthChecksService['manageHeartbeat']>[0] }>, signal: AbortSignal): ReturnType<HealthChecksService['manageHeartbeat']>;
    enrollHeartbeat?(input: Readonly<{ caller: PluginMachineMaterializationRefV1; sourceInstanceId: string;
        checkId: string; heartbeatContributionId: string }>, signal: AbortSignal): Promise<Readonly<{ webhookEndpointId: string }>>;
    readHeartbeatReceipt?(input: Readonly<{ caller: PluginMachineMaterializationRefV1; sourceInstanceId: string;
        checkId: string; webhookEndpointId: string }>, signal: AbortSignal): Promise<
        Readonly<{ kind: 'ready'; lastAcceptedAt: number | null }>
        | Readonly<{ kind: 'unavailable'; code: 'endpoint_unavailable' }>>;
}>) {
    const unfinishedObservations = new Map<string, () => void>();
    return Object.freeze({
        bind(seed: PluginInvocationServicesSeed, services: SavedHealthCheckServices): HealthChecksService | null {
            if (!seed.resolveCurrentPluginMaterializationRef) return null;
            const outsideRequester = seed.admittedRequesterAccountId !== undefined && seed.admittedRequesterAccountId !== input.sourceAccountId;
            const requesterAuthorization = !outsideRequester ? undefined : seed.approvalContext?.externalActionExecutionAuthorization
                ?? seed.externalActionContext?.externalActionExecutionAuthorization;
            /** Another person's Action that listed their own saved checks reads those; any other read is of the installed Account's. */
            const readRequesterChecks = () => {
                const definitions = readRequesterPluginEventDefinitionSet(requesterAuthorization);
                return definitions && requesterAuthorization ? { definitions, authorization: requesterAuthorization } : null;
            };
            const readEnvironment = async (environmentId: string, signal: AbortSignal) => {
                if (!input.homeServerIdentityId) return unavailable('server_scope_mismatch');
                const loaded = await services.actions.execute('deployments.environments.get',
                    { serverId: input.homeServerIdentityId, environmentId }, { signal });
                signal.throwIfAborted();
                const detail = DeploymentEnvironmentGetResultV1Schema.parse(loaded);
                if (!detail.ok) return unavailable(detail.error, detail, 'deployment.health_check.environment.read');
                // The deployment Action admits the exact Home; its portable id can differ from this local profile id.
                if (detail.environment.id !== environmentId || detail.environment.deletedAtMs !== undefined) {
                    return unavailable('health_check_subject_mismatch');
                }
                if (!detail.environment.capabilities.manage) return unavailable('deployment_access_denied');
                return detail;
            };
            /** What each binding resolves to; one that is gone or unreadable says so for itself, so its siblings stay readable. */
            const readDomains = async (environment: Awaited<ReturnType<typeof readEnvironment>>,
                bindings: readonly Readonly<{ domainId: string; targetLinkId: string }>[], signal: AbortSignal,
                requester?: ExternalActionExecutionAuthorizationV1) => {
                const requested = new Map<string, Readonly<{
                    domainId: string; targetLinkId: string; targetLink: DeploymentTargetLinkHeaderV1;
                }>>();
                const results = new Map<string, Readonly<{
                    domain: DeploymentDomainHeaderV1;
                    targetLink: DeploymentTargetLinkHeaderV1;
                    content: Extract<ReturnType<typeof readDeploymentDomainArtifactV1>, { ok: true }>['content'];
                }> | RefusedDomain>();
                for (const binding of bindings) {
                    const key = `${binding.targetLinkId}:${binding.domainId}`;
                    if (requested.has(key)) continue;
                    const targetLink = environment.targetLinks.find(link => link.id === binding.targetLinkId);
                    if (!targetLink || targetLink.environmentId !== environment.environment.id || targetLink.deletedAtMs !== undefined) {
                        results.set(key, { reason: HEALTH_CHECK_DOMAIN_REMOVED_REASON_V1, refuse: () => unavailable('health_check_subject_mismatch') });
                        continue;
                    }
                    requested.set(key, { ...binding, targetLink });
                }
                if (requested.size === 0) return results;

                const listedDomains = new Map<string, DeploymentDomainHeaderV1>();
                let cursor: string | undefined;
                do {
                    signal.throwIfAborted();
                    const loaded = await services.actions.execute('deployments.domains.list',
                        { serverId: environment.environment.serverId, environmentId: environment.environment.id,
                            ...(cursor ? { cursor } : {}) }, { signal }).catch(error => {
                        if (isPluginError(error) && error.code === 'deployment_unavailable') return missingDomainServingAddress(error);
                        throw error;
                    });
                    signal.throwIfAborted();
                    const page = DeploymentDomainListResultV1Schema.parse(loaded);
                    if (!page.ok) {
                        if (page.error === 'deployment_unavailable') return missingDomainServingAddress(page);
                        return unavailable(page.error, page, 'deployment.health_check.domain.read');
                    }
                    if (page.environmentId !== environment.environment.id) {
                        return unavailable('health_check_subject_mismatch');
                    }
                    for (const domain of page.domains) listedDomains.set(domain.id, domain);
                    cursor = page.nextCursor ?? undefined;
                } while (cursor);

                const matched: Readonly<{
                    key: string; domain: DeploymentDomainHeaderV1; targetLink: DeploymentTargetLinkHeaderV1;
                }>[] = [];
                for (const [key, entry] of requested) {
                    const domain = listedDomains.get(entry.domainId);
                    if (!domain) {
                        results.set(key, { reason: HEALTH_CHECK_DOMAIN_REMOVED_REASON_V1, refuse: () => missingDomainServingAddress() });
                        continue;
                    }
                    if (domain.id !== entry.domainId || domain.environmentId !== environment.environment.id
                        || domain.targetLinkId !== entry.targetLinkId || domain.deletedAtMs !== undefined) {
                        results.set(key, { reason: domain.deletedAtMs === undefined ? 'health_check_subject_mismatch' : HEALTH_CHECK_DOMAIN_REMOVED_REASON_V1,
                            refuse: () => unavailable('health_check_subject_mismatch') });
                        continue;
                    }
                    matched.push({ key, domain, targetLink: entry.targetLink });
                }

                const artifactIds = [...new Set(matched.flatMap(entry => entry.domain.contentArtifactId ?? []))];
                const documentsById = new Map<string, DeploymentArtifactDocumentV1 | null>();
                const unopened = new Map<string, unknown>();
                if (input.openDomainArtifacts) {
                    for (let offset = 0; offset < artifactIds.length; offset += ARTIFACT_LIST_PAGE_MAX_ITEMS_V1) {
                        signal.throwIfAborted();
                        const pageIds = artifactIds.slice(offset, offset + ARTIFACT_LIST_PAGE_MAX_ITEMS_V1);
                        const opened = await input.openDomainArtifacts(pageIds, signal, requester);
                        signal.throwIfAborted();
                        for (const [index, id] of pageIds.entries()) {
                            const result = opened[index];
                            if (!result) {
                                documentsById.set(id, null);
                                continue;
                            }
                            if (result.status === 'rejected') unopened.set(id, result.reason);
                            else documentsById.set(id, result.value);
                        }
                    }
                } else if (input.openDomainArtifact) {
                    const openDomainArtifact = input.openDomainArtifact;
                    const opened = await Promise.all(artifactIds.map(async id => [id, await openDomainArtifact(id, signal)] as const));
                    signal.throwIfAborted();
                    for (const [id, document] of opened) documentsById.set(id, document);
                }

                for (const entry of matched) {
                    const { contentArtifactId } = entry.domain;
                    if (contentArtifactId !== null && unopened.has(contentArtifactId)) {
                        const error = unopened.get(contentArtifactId);
                        results.set(entry.key, { reason: readUnexpectedActionErrorDiagnosticV1(error).errorCode ?? 'deployment_content_unavailable',
                            refuse: () => { throw error; } });
                        continue;
                    }
                    const opened = readDeploymentDomainArtifactV1(entry.domain, contentArtifactId === null ? null : documentsById.get(contentArtifactId) ?? null);
                    results.set(entry.key, opened.ok ? { domain: entry.domain, targetLink: entry.targetLink, content: opened.content }
                        : { reason: opened.error, refuse: () => refuseDeploymentArtifactRead(opened) });
                }
                return results;
            };
            type SaveRequest = Parameters<HealthChecksService['setup']>[0];
            type SetupOptions = Parameters<HealthChecksService['setup']>[1];
            type SetupAlerts = NonNullable<HealthCheckSourceConfigV1['alerts']>;
            type PreviewRequest = Readonly<{ sourceInstanceId: string; sourceConfig: HealthCheckSetupPreviewInputV1 }>;
            function isPreviewRequest(request: PreviewRequest | SaveRequest): request is PreviewRequest {
                return 'mode' in request.sourceConfig;
            }
            async function readSetupSource(sourceInstanceId: string, environment: DeploymentEnvironmentHeaderV1 | undefined, signal: AbortSignal) {
                const saved = environment && outsideRequester
                    ? await readSavedHealthCheckSourceForHost({ sourceInstanceId, environmentId: environment.id, signal }, {
                        list: request => (services.actions.execute as (actionId: string, input: unknown, options?: Readonly<{ signal?: AbortSignal }>) => Promise<unknown>)('workflow.trigger.list', request, { signal }),
                    })
                    : await input.readSavedSource?.(sourceInstanceId, signal);
                signal.throwIfAborted();
                if (saved?.kind === 'unavailable') return unavailable(saved.code, saved, 'deployment.health_check.saved_source.read');
                return saved?.kind === 'available' ? saved : undefined;
            }
            async function resolveSetupAlerts(environment: DeploymentEnvironmentHeaderV1 | undefined,
                retained: HealthCheckSourceConfigV1 | undefined, signal: AbortSignal): Promise<SetupAlerts> {
                const phases: SetupAlerts['phases'] = ['open', 'recovered'];
                if (retained) return retained.alerts ?? { channels: [], phases };
                if (environment) {
                    const prepared = DeploymentEnvironmentUpdateResultV1Schema.parse(await services.actions.execute('deployments.environments.update', {
                        serverId: environment.serverId, environmentId: environment.id, expectedRevision: environment.revision,
                        contentArtifactId: environment.contentArtifactId, contentHeaderVersion: environment.contentHeaderVersion,
                        contentBodyVersion: environment.contentBodyVersion, mode: 'preview', defaultsFor: 'alerts',
                    }, { signal }));
                    if (!prepared.ok) return unavailable(prepared.error, prepared, 'deployment.health_check.alerts.prepare');
                    if (!prepared.creationDefaults) return unavailable('account_settings_unavailable');
                    return { channels: prepared.creationDefaults.values.alertChannels ?? [], phases };
                }
                const account = await input.readAccountSettings?.(signal);
                if (!account) return unavailable('account_settings_unavailable');
                const defaults = resolveDeploymentCreationDefaultsV1({ projectOwner: { kind: 'account', accountId: account.accountId },
                    account: { accountId: account.accountId, defaults: account.settings.deploymentDefaultsV1 },
                    target: { kind: 'ownServer', machines: [] } });
                return { channels: defaults.values.alertChannels ?? [], phases };
            }
            function setup(request: PreviewRequest, options?: SetupOptions): Promise<HealthCheckSetupPreviewResultV1>;
            function setup(request: SaveRequest, options?: SetupOptions): Promise<HealthCheckSourceConfigV1>;
            async function setup(request: PreviewRequest | SaveRequest, options?: SetupOptions): Promise<HealthCheckSetupPreviewResultV1 | HealthCheckSourceConfigV1> {
                if (isPreviewRequest(request)) {
                    const signal = options?.signal ? AbortSignal.any([seed.signal, options.signal]) : seed.signal;
                    signal.throwIfAborted();
                    const caller = seed.resolveCurrentPluginMaterializationRef?.();
                    if (!seed.isOccurrenceCurrent() || !caller) return unavailable('source_unavailable');
                    const { mode, ...draft } = request.sourceConfig;
                    const environment = draft.subject.kind === 'environment' ? await readEnvironment(draft.subject.environmentId, signal) : undefined;
                    const retained = await readSetupSource(request.sourceInstanceId, environment?.environment, signal);
                    const alerts = draft.alerts ?? await resolveSetupAlerts(environment?.environment, retained?.source, signal);
                    const sourceConfig = { ...retained?.source, ...draft, alerts };
                    signal.throwIfAborted();
                    const usesControllerProbe = sourceConfig.checks === undefined || sourceConfig.checks.some(builtin);
                    const machineId = environment && usesControllerProbe ? environment.environment.controllerMachineId
                        : retained?.observer?.machineId ?? caller.machineId;
                    const testContext = retained && machineId && retained.source.alerts !== undefined
                        && createCanonicalJsonSigningInput(sourceConfig.alerts) === createCanonicalJsonSigningInput(retained.source.alerts)
                        ? { serverId: input.serverId, machineId, sourceInstanceId: retained.sourceInstanceId,
                            expectedSourceRevision: retained.revision,
                            ...(retained.templateVersion === undefined ? {} : { templateVersion: retained.templateVersion }) } : undefined;
                    return HealthCheckSetupPreviewResultV1Schema.parse({ mode, sourceConfig,
                        ...(machineId ? { destinationSelectionContext: { serverId: input.homeServerIdentityId ?? input.serverId, machineId } } : {}),
                        ...(testContext ? { testContext } : {}) });
                }
                return saveSetup(request, options);
            }
            async function saveSetup(request: SaveRequest, options?: SetupOptions): Promise<HealthCheckSourceConfigV1> {
                    const signal = options?.signal ? AbortSignal.any([seed.signal, options.signal]) : seed.signal;
                    signal.throwIfAborted();
                    const caller = seed.resolveCurrentPluginMaterializationRef?.();
                    if (!seed.isOccurrenceCurrent() || !caller) return unavailable('source_unavailable');
                    const kinds = input.readKinds?.() ?? [];
                    let sourceConfig = request.sourceConfig;
                    for (const check of sourceConfig.checks) if (!builtin(check)) contributed(check, kinds);
                    if (sourceConfig.subject.kind === 'environment') {
                        const admitted = seed.approvalContext?.invocationServices?.deploymentDomainHealthSetup;
                        if (admitted && (admitted.environmentId !== sourceConfig.subject.environmentId
                            || sourceConfig.alerts === undefined || sourceConfig.checks.length !== 1
                            || sourceConfig.checks.some(check => check.binding.kind !== 'environmentHealth'
                                || check.binding.domainId !== admitted.domainId || check.binding.targetLinkId !== admitted.targetLinkId))) {
                            return unavailable('health_check_subject_mismatch');
                        }
                        const environment = admitted ? undefined : await readEnvironment(sourceConfig.subject.environmentId, signal);
                        const domainBindings: Readonly<{ domainId: string; targetLinkId: string }>[] = [];
                        for (const check of sourceConfig.checks) {
                            if (check.binding.kind === 'healthCheck') continue;
                            if (builtin(check) && ((check.kind.localId !== 'http' && check.kind.localId !== 'certificate')
                                || !HealthCheckDomainHttpConfigV1Schema.safeParse(check.config).success)) {
                                return unavailable('source_config_invalid');
                            }
                            if (environment) domainBindings.push({ domainId: check.binding.domainId, targetLinkId: check.binding.targetLinkId });
                        }
                        if (environment) {
                            for (const read of (await readDomains(environment, domainBindings, signal)).values()) if ('refuse' in read) read.refuse();
                        }
                        if (environment && sourceConfig.alerts === undefined) {
                            const retained = await readSetupSource(request.sourceInstanceId, environment.environment, signal);
                            const alerts = await resolveSetupAlerts(environment.environment, retained?.source, signal);
                            signal.throwIfAborted();
                            sourceConfig = { ...sourceConfig, alerts };
                        }
                    }
                    const capabilityContribution = (check: HealthCheckDefinitionV1) => check.kind.pluginId !== seed.plugin.id ? undefined
                        : check.kind.localId === 'heartbeat' ? request.heartbeatContributionId
                            : request.capabilityWebhookContributions?.[check.kind.localId];
                    if (!sourceConfig.checks.some(check => capabilityContribution(check))) {
                        return sourceConfig;
                    }

                    const enroll = input.enrollHeartbeat;
                    if (!enroll) return PLUGIN_SERVICE_DESCRIPTORS.healthChecks.createUnavailable('setup_unavailable').setup(request, options);
                    const heartbeatDraft = z.partial(HealthCheckHeartbeatConfigV1Schema, { webhookEndpointId: true });
                    // Validate the whole explicit setup before creating any endpoint.
                    const configured = sourceConfig.checks.map(check => {
                        const contribution = capabilityContribution(check);
                        if (!contribution) return { check };
                        if (check.kind.localId !== 'heartbeat') {
                            if (typeof check.config !== 'object' || check.config === null || Array.isArray(check.config)) {
                                return unavailable('source_config_invalid');
                            }
                            return { check, contribution, config: check.config };
                        }
                        const config = heartbeatDraft.safeParse(check.config);
                        if (!config.success) return unavailable('source_config_invalid');
                        return { check, contribution, config: config.data };
                    });
                    const checks = await Promise.all(configured.map(async ({ check, config, contribution }) => {
                        if (!config) return check;
                        const endpoint = await enroll({ caller, sourceInstanceId: request.sourceInstanceId,
                            checkId: check.checkId, heartbeatContributionId: contribution! }, signal);
                        signal.throwIfAborted();
                        const mapped = { ...config, webhookEndpointId: endpoint.webhookEndpointId };
                        return { ...check, config: check.kind.localId === 'heartbeat' ? HealthCheckHeartbeatConfigV1Schema.parse(mapped)
                            : { ...mapped, observingSince: (input.now ?? Date.now)() } };
                    }));
                    return { ...sourceConfig, checks };
            }
            return Object.freeze({
                async listKinds(options?: Parameters<HealthChecksService['listKinds']>[0]) {
                    const signal = options?.signal ? AbortSignal.any([seed.signal, options.signal]) : seed.signal;
                    signal.throwIfAborted();
                    if (!seed.isOccurrenceCurrent()) return unavailable('source_unavailable');
                    return input.readKinds?.() ?? [];
                },
                async readSource(request: Parameters<HealthChecksService['readSource']>[0], options?: Parameters<HealthChecksService['readSource']>[1]) {
                    const signal = options?.signal ? AbortSignal.any([seed.signal, options.signal]) : seed.signal;
                    signal.throwIfAborted();
                    if (!seed.isOccurrenceCurrent()) return unavailable('source_unavailable');
                    const admitted = seed.approvalContext?.admittedSavedHealthCheck;
                    if (admitted?.sourceInstanceId === request.sourceInstanceId) return admitted.source;
                    const own = seed.resolveCurrentPluginMaterializationRef?.();
                    if (!own) return unavailable('source_unavailable');
                    // All producers borrow the one current health observer's adopted source;
                    // external Action callers do not need to know its occurrence or materialization.
                    const owner = input.resolveSourceOwner ? input.resolveSourceOwner()
                        : { caller: own, occurrenceId: seed.occurrenceId };
                    if (!owner) return unavailable('source_unavailable');
                    const batch = readAdoptedHealthCheckBatch({ resolveAdoptedDefinitionSet: input.resolveAdoptedDefinitionSet,
                        ...owner, sourceInstanceId: request.sourceInstanceId, signal });
                    return batch.kind === 'available' ? batch.source : unavailable(batch.reason);
                },
                ...(input.readEnvironmentSavedResults ? {
                    async readEnvironmentSavedResults(request: EnvironmentSavedHealthReadInputV1, options?: { signal?: AbortSignal }) {
                        const signal = options?.signal ? AbortSignal.any([seed.signal, options.signal]) : seed.signal;
                        signal.throwIfAborted();
                        const authorization = seed.approvalContext?.externalActionExecutionAuthorization
                            ?? seed.externalActionContext?.externalActionExecutionAuthorization;
                        const binding = readRetainedVerifiedExternalActionRequester(authorization)?.authorization.binding;
                        const scope = binding?.deploymentReadAdmission;
                        const observer = input.readObserver();
                        if (!binding?.telemetryCollectorCodec || !scope || !('savedHealthWatcher' in scope)
                            || binding.custodianAccountId !== input.sourceAccountId || scope.savedHealthWatcher.serverId !== input.homeServerIdentityId
                            || !observer || binding.machineId !== observer.machineId || binding.installationId !== observer.installationId
                            || seed.plugin.id !== ENVIRONMENT_SAVED_HEALTH_READ_ACTION_REF_V1.pluginId
                            || seed.contribution.id !== ENVIRONMENT_SAVED_HEALTH_READ_ACTION_REF_V1.localId
                            || createCanonicalJsonSigningInput(scope.savedHealthWatcher) !== createCanonicalJsonSigningInput({
                                ...request, triggerIds: [...new Set(request.triggerIds)],
                            })) return unavailable('source_access_denied');
                        return input.readEnvironmentSavedResults!({ ...scope.savedHealthWatcher, ...observer }, seed, signal);
                    },
                } : {}),
                ...(input.readCollectorTelemetry ? {
                    async readCollectorTelemetry(request: Parameters<ReadCollectorTelemetry>[0], options?: Parameters<ReadCollectorTelemetry>[1]) {
                        const { environmentId, measure, serviceVersion, ...window } = request;
                        const signal = options?.signal ? AbortSignal.any([seed.signal, options.signal]) : seed.signal;
                        signal.throwIfAborted();
                        const context = seed.approvalContext;
                        const admitted = context?.admittedSavedHealthCheck;
                        const actor = admitted?.accountId ?? context?.machineAdmission?.actorAccountId
                            ?? context?.authenticatedLocalRootCustody?.accountId;
                        const environment = admitted?.environment ?? (await readEnvironment(environmentId, signal)).environment;
                        const machineId = environment.telemetryMachineId;
                        const observer = admitted?.observer ?? input.readObserver();
                        if (environment.id !== environmentId) return unavailable('health_check_subject_mismatch');
                        if (!machineId || machineId === observer?.machineId) return { kind: 'local' as const };
                        // The credential owner binds this admitted actor to the local Account before dispatch.
                        if (!actor) return unavailable('admission_unavailable');
                        const selection = { ...window, ...(serviceVersion ? { serviceVersion } : {}) };
                        const invocation = measure.kind === 'spend'
                            ? { action: costsReadAction, input: { ...selection,
                                source: { kind: 'environment' as const, serverId: environment.serverId, environmentId } } }
                            : { action: metricsReadAction, input: { ...selection, serverId: environment.serverId, environmentId, measure } };
                        const result = await input.readCollectorTelemetry!({
                            accountId: actor, serverId: environment.serverId, machineId, invocation,
                            requestId: seed.requestId ?? seed.correlationId, signal,
                            ...(requesterAuthorization ? { requester: requesterAuthorization } : {}),
                        });
                        if (!result.ok) {
                            const details = StrictJsonValueSchema.safeParse(result.details);
                            throw new PluginError({ code: result.errorCode, message: result.error,
                                ...readPluginActionFailureAuthorPayload({
                                    ...(details.success ? { details: details.data } : {}),
                                    ...(result.failureCause ? { failureCause: result.failureCause } : {}),
                                    ...(result.effectAttempted === undefined ? {} : { effectAttempted: result.effectAttempted }),
                                }) });
                        }
                        return { kind: 'remote' as const, result: result.result };
                    },
                } : {}),
                async manageHeartbeat(request: Parameters<HealthChecksService['manageHeartbeat']>[0], options?: Parameters<HealthChecksService['manageHeartbeat']>[1]) {
                    const signal = options?.signal ? AbortSignal.any([seed.signal, options.signal]) : seed.signal;
                    signal.throwIfAborted();
                    const caller = seed.resolveCurrentPluginMaterializationRef?.();
                    if (!seed.isOccurrenceCurrent() || !caller) return unavailable('source_unavailable');
                    return input.manageHeartbeat ? input.manageHeartbeat({ caller, input: request }, signal)
                        : PLUGIN_SERVICE_DESCRIPTORS.healthChecks.createUnavailable('endpoint_unavailable').manageHeartbeat(request, options);
                },
                setup,
                async read(request: Parameters<HealthChecksService['read']>[0], options?: Parameters<HealthChecksService['read']>[1]) {
                    const signal = options?.signal ? AbortSignal.any([seed.signal, options.signal]) : seed.signal;
                    signal.throwIfAborted();
                    if (!seed.isOccurrenceCurrent()) return unavailable('source_unavailable');
                    const caller = seed.resolveCurrentPluginMaterializationRef?.();
                    const observer = input.readObserver();
                    if (!caller || !observer || caller.machineId !== observer.machineId) return unavailable('source_unavailable');
                    const selectors = request.checkIds.map(checkId => SavedHealthCheckSelectorV1Schema.parse({
                        sourceInstanceId: request.sourceInstanceId, checkId,
                    }));
                    if (!selectors.length) return [];
                    if (new Set(selectors.map(value => value.checkId)).size !== selectors.length) return unavailable('source_config_invalid');
                    const requesterChecks = readRequesterChecks();
                    const requesterAccountId = requesterChecks?.authorization.binding.accountId;
                    const batch = readAdoptedHealthCheckBatch({ resolveAdoptedDefinitionSet: requesterChecks
                        ? () => requesterChecks.definitions : input.resolveAdoptedDefinitionSet,
                        caller, occurrenceId: seed.occurrenceId, sourceInstanceId: request.sourceInstanceId, signal });
                    if (batch.kind !== 'available') return unavailable(batch.reason);
                    const subject = batch.source.subject;
                    const kinds = input.readKinds?.() ?? [];
                    const contributions = new Map<string, HealthCheckKindCatalogV1[number]>();
                    /** Checks whose own address or settings can't be read. Each answers for itself; the others are read as usual. */
                    const unread = new Map<string, Readonly<{ checkId: string; result: HealthCheckResultV1 }>>();
                    // The basis carries the reason to the App. "outside" adds no claim about where a reading came from.
                    const unreadResult = (check: HealthCheckDefinitionV1, reason: string) => ({ checkId: check.checkId,
                        result: finiteHealthCheckResult({ observer, vantage: 'outside' },
                            builtin(check) ? check.kind.localId as (typeof HEALTH_CHECK_KINDS_V1)[number] : check.kind,
                            (input.now ?? Date.now)(), undefined, 'unknown', { reason }) });
                    const leaveUnread = (check: HealthCheckDefinitionV1, reason: string): [] => {
                        unread.set(check.checkId, unreadResult(check, reason));
                        return [];
                    };
                    const admitAlone = <T>(check: HealthCheckDefinitionV1, admit: () => T): T | [] => {
                        try { return admit(); } catch (error) {
                            if (!isPluginError(error)) throw error;
                            return leaveUnread(check, error.code);
                        }
                    };
                    const checks = selectors.flatMap(selector => {
                        const check = batch.source.checks.find(candidate => candidate.checkId === selector.checkId);
                        if (!check) return unavailable('health_check_kind_unavailable');
                        if (!builtin(check)) return admitAlone(check, () => {
                            contributions.set(check.checkId, contributed(check, kinds));
                            return check;
                        });
                        if (seed.contribution.id.startsWith('health/')
                            && seed.contribution.id !== `health/${check.kind.localId}`) {
                            return unavailable('health_check_kind_unavailable');
                        }
                        return check;
                    });
                    const sourceAccountId = seed.admittedRequesterAccountId ?? input.sourceAccountId;
                    const bindAdmittedActions = (environment?: AdmittedSavedHealthCheck['environment']) =>
                        contributions.size && sourceAccountId ? services.bindAdmittedActions?.({
                            sourceInstanceId: request.sourceInstanceId, source: batch.source, accountId: sourceAccountId, observer,
                            ...(environment ? { environment } : {}),
                        }) : undefined;
                    const readContributed = async (check: HealthCheckDefinitionV1, admittedActions: ActionsService | null | undefined) => {
                        if (!admittedActions) return unavailable('source_unavailable');
                        const kind = contributions.get(check.checkId)!;
                        try {
                            const result = await admittedActions.execute({ pluginId: kind.pluginId, localId: kind.action }, {
                                sourceInstanceId: request.sourceInstanceId, checkId: check.checkId,
                            }, { signal });
                            signal.throwIfAborted();
                            return { checkId: check.checkId, result: HealthCheckResultV1Schema.parse(result) };
                        } catch (error) {
                            signal.throwIfAborted();
                            const reason = readUnexpectedActionErrorDiagnosticV1(error).errorCode ?? 'health_check_action_failed';
                            return { checkId: check.checkId, result: finiteHealthCheckResult({ observer }, check.kind,
                                (input.now ?? Date.now)(), undefined, 'unknown', { reason }) };
                        }
                    };
                    const readHeartbeat: Parameters<typeof readSavedEndpointCheck>[2] = async (checkId, value) => {
                        const receipt = await input.readHeartbeatReceipt?.({ caller, sourceInstanceId: request.sourceInstanceId,
                            checkId, webhookEndpointId: value.webhookEndpointId }, signal);
                        signal.throwIfAborted();
                        const observedAt = (input.now ?? Date.now)();
                        if (receipt?.kind !== 'ready') {
                            return { checkId, result: finiteHealthCheckResult(value, 'heartbeat', observedAt, undefined, 'unknown',
                                { reason: receipt?.code ?? 'endpoint_unavailable' }), nextEligibleAt: null };
                        }
                        return { checkId, ...readHeartbeatHealthCheckV1({ ...value,
                            lastAcceptedAt: receipt.lastAcceptedAt }, observedAt) };
                    };
                    const readEndpoint = async (check: HealthCheckDefinitionV1, value: ReturnType<typeof admitSavedEndpointCheck>,
                        context: HealthCheckFiniteLeafContextV1) => {
                        try { return await readSavedEndpointCheck(value, context, readHeartbeat); } catch (error) {
                            signal.throwIfAborted();
                            if (!isPluginError(error)) throw error;
                            return unreadResult(check, readUnexpectedActionErrorDiagnosticV1(error).errorCode ?? 'transport_incomplete');
                        }
                    };
                    if (subject.kind === 'environment') {
                        const observationKey = (checkId: string) => JSON.stringify([seed.occurrenceId,
                            requesterAccountId ?? null, request.sourceInstanceId, checkId]);
                        for (const check of checks) unfinishedObservations.get(observationKey(check.checkId))?.();
                        const environment = await readEnvironment(subject.environmentId, signal);
                        // Built-in endpoint/Domain probes run from the Environment controller.
                        // Contributed checks own their saved observer placement (for example a
                        // collector); the adopted source already admits that observer.
                        if (environment.environment.controllerMachineId !== observer.machineId
                            && checks.some(check => !contributions.has(check.checkId))) {
                            return unavailable('health_check_subject_mismatch');
                        }
                        const domainBindings: Readonly<{ domainId: string; targetLinkId: string }>[] = [];
                        for (const check of checks) {
                            if (check.binding.kind === 'healthCheck') continue;
                            if (!contributions.has(check.checkId) && check.kind.localId !== 'http' && check.kind.localId !== 'certificate') {
                                leaveUnread(check, 'health_check_subject_unavailable');
                                continue;
                            }
                            domainBindings.push({ domainId: check.binding.domainId, targetLinkId: check.binding.targetLinkId });
                        }
                        const domains = await readDomains(environment, domainBindings, signal,
                            requesterChecks?.authorization);
                        const noticeAccountId = requesterAccountId ?? input.sourceAccountId;
                        const closeRemovedNotice = input.onDomainRemoved;
                        const removedNotices = new Map<string, Promise<boolean>>();
                        const admitted = checks.flatMap(check => {
                            if (unread.has(check.checkId)) return [];
                            if (check.binding.kind === 'healthCheck') {
                                if (contributions.has(check.checkId)) return { kind: 'contributed' as const, check };
                                return admitAlone(check, () => ({ kind: 'endpoint' as const, check, value: admitSavedEndpointCheck({
                                    sourceInstanceId: request.sourceInstanceId, check, subject, observer, vantage: 'sameMachine',
                                }) }));
                            }
                            const key = `${check.binding.targetLinkId}:${check.binding.domainId}`;
                            const current = domains.get(key)!;
                            if ('refuse' in current) {
                                if (current.reason !== HEALTH_CHECK_DOMAIN_REMOVED_REASON_V1 || !noticeAccountId || !closeRemovedNotice)
                                    return leaveUnread(check, current.reason);
                                const { domainId } = check.binding;
                                let closed = removedNotices.get(domainId);
                                if (!closed) {
                                    closed = closeRemovedNotice({ serverId: environment.environment.serverId,
                                        environmentId: subject.environmentId, domainId, accountId: noticeAccountId,
                                        requester: requesterChecks?.authorization, signal }).catch(error => {
                                        logger.warnLocalFile('[Deployment health] Removed address notices still open',
                                            readUnexpectedActionErrorDiagnosticV1(error));
                                        return false;
                                    });
                                    removedNotices.set(domainId, closed);
                                }
                                return { kind: 'removedDomain' as const, check, closed };
                            }
                            if (contributions.has(check.checkId)) return { kind: 'contributed' as const, check };
                            if (!current.content.hostname) return leaveUnread(check, 'health_check_subject_unavailable');
                            const config = HealthCheckDomainHttpConfigV1Schema.safeParse(check.config);
                            if (!config.success) return leaveUnread(check, 'source_config_invalid');
                            const service = 'service' in current.content.target ? current.content.target.service : undefined;
                            const memberTargets = service && check.kind.localId === 'http' && check.binding.kind === 'environmentHealth'
                                && current.targetLink.targetKind === 'ownServer'
                                && current.targetLink.id === environment.environment.runtimeTargetLinkId
                                && (current.domain.state === 'active' || current.domain.state === 'warning')
                                ? current.targetLink.members.flatMap(member => {
                                    if (member.state !== 'active') return [];
                                    const placement = current.domain.placements?.find(candidate => candidate.desired
                                        && candidate.listener === 'privateOrigin' && candidate.placement.machineId === member.machineId
                                        && candidate.placement.installationId === member.installationId);
                                    const binding = placement && current.content.privatePlacementBindings?.find(candidate =>
                                        candidate.machineId === member.machineId && candidate.installationId === member.installationId
                                        && candidate.nativeServer === placement.placement.nativeServer
                                        && candidate.dockerEngineId === placement.dockerEngineId);
                                    const exposure = binding?.binding.exposure;
                                    return [{ machineId: member.machineId, installationId: member.installationId,
                                        serviceId: `${environment.environment.id}/${service}`,
                                        origin: exposure?.exposure === 'privateNetwork' && exposure.protocol === 'tcp'
                                            ? { hostAddress: exposure.hostAddress, hostPort: exposure.hostPort } : undefined }];
                                }) : [];
                            return { kind: 'domain' as const, check, current, memberTargets, value: {
                                sourceInstanceId: request.sourceInstanceId, checkId: check.checkId, subject,
                                observer, vantage: deploymentDomainProbeVantageV1(
                                    environment.environment, current.targetLink, observer.machineId),
                                target: { kind: 'domain' as const, environmentId: subject.environmentId,
                                    targetLinkId: current.targetLink.id, domainId: current.domain.id,
                                    domainRevision: current.domain.revision, targetLinkRevision: current.targetLink.revision,
                                    hostname: current.content.hostname, healthCheck: current.content.healthCheck },
                                ...(config.data.keyword === undefined ? {} : { keyword: config.data.keyword }),
                            } satisfies AdmittedHttpHealthCheckV1 };
                        });
                        const context = { signal, http: services.http, now: input.now ?? Date.now };
                        const admittedActions = bindAdmittedActions(environment.environment);
                        const results = await Promise.all(admitted.map(async item => {
                            if (item.kind === 'removedDomain') {
                                return { ...unreadResult(item.check, HEALTH_CHECK_DOMAIN_REMOVED_REASON_V1),
                                    ...((await item.closed) ? { nextEligibleAt: null } : {}) };
                            }
                            if (item.kind === 'contributed') return readContributed(item.check, admittedActions);
                            if (item.kind === 'endpoint') return readEndpoint(item.check, item.value, context);
                            const kind = item.check.kind.localId as 'http' | 'certificate';
                            const readOutside = async () => {
                                try {
                                    return await (kind === 'http' ? readHttpHealthCheckV1 : readCertificateHealthCheckV1)(item.value, context);
                                } catch (error) {
                                    signal.throwIfAborted();
                                    if (!isPluginError(error)) throw error;
                                    return finiteHealthCheckResult(item.value, kind, context.now(), undefined, 'unknown', {
                                        reason: readUnexpectedActionErrorDiagnosticV1(error).errorCode ?? 'transport_incomplete',
                                    });
                                }
                            };
                            const readRenewal = async (): Promise<DeploymentDomainCertificateRenewalObservationV1 | undefined> => {
                                const { content, domain } = item.current;
                                if (kind !== 'certificate' || content.tls?.kind === 'custom'
                                    || !domain.placements?.some(placement => placement.desired && placement.listener === 'public')) return;
                                try {
                                    const verified = DeploymentDomainAttachedVerifyResultV1Schema.parse(await services.actions.execute(
                                        DEPLOYMENT_DOMAIN_VERIFY_ACTION_ID_V1, {
                                            serverId: environment.environment.serverId, environmentId: domain.environmentId,
                                            domainId: domain.id, expectedRevision: environment.environment.revision,
                                            expectedDomainRevision: domain.revision, requestKey: randomUUID(), projection: 'certificateRenewal',
                                        }, { signal }));
                                    signal.throwIfAborted();
                                    if (!verified.ok) return { kind: 'unknown', errorCode: verified.error };
                                    return verified.certificateRenewal ?? { kind: 'unknown' };
                                } catch (error) {
                                    signal.throwIfAborted();
                                    if (error instanceof Error && error.name === 'AbortError') throw error;
                                    if (isPluginError(error)) return { kind: 'unknown', errorCode: error.code };
                                    logger.warnLocalFile('[Deployment health] Certificate renewal observation unavailable',
                                        readUnexpectedActionErrorDiagnosticV1(error));
                                    return { kind: 'unknown' };
                                }
                            };
                            const observation = { sourceInstanceId: request.sourceInstanceId, sourceRevision: batch.revision, requesterAccountId,
                                caller, occurrenceId: seed.occurrenceId, check: item.check, checkId: item.check.checkId,
                                kind, subject, environment: environment.environment, targetLink: item.current.targetLink,
                                domain: item.current.domain, observer, tlsKind: item.current.content.tls?.kind };
                            const publish = (result: SavedDomainObservationResult, publicationSignal: AbortSignal) =>
                                input.onDomainResult?.({ ...observation, ...result, signal: publicationSignal });
                            const observerSignal = seed.retirementSignal ?? signal;
                            const cancel = input.onDomainResult && item.memberTargets.length ? new AbortController() : undefined;
                            const cancelFromCaller = () => cancel?.abort(signal.reason);
                            let publicResult: HealthCheckResultV1 | undefined;
                            if (cancel) {
                                signal.throwIfAborted();
                                const key = observationKey(item.check.checkId);
                                const probeSignal = AbortSignal.any([observerSignal, cancel.signal]);
                                signal.addEventListener('abort', cancelFromCaller, { once: true });
                                const pending = new Set<() => void>();
                                const supersede = () => {
                                    for (const settleUnknown of pending) settleUnknown();
                                    cancel.abort();
                                };
                                const observe = (member: Omit<SavedDomainMemberResult, 'result'>,
                                    read: (signal: AbortSignal) => Promise<HealthCheckResultV1>,
                                    fallback: (reason: string) => HealthCheckResultV1) => {
                                    const settle = (result: HealthCheckResultV1) => {
                                        if (!pending.delete(settleUnknown)) return;
                                        if (!pending.size && unfinishedObservations.get(key) === supersede) unfinishedObservations.delete(key);
                                        if (probeSignal.aborted) return;
                                        void Promise.resolve().then(() => {
                                            if (observerSignal.aborted || (!publicResult && signal.aborted)) return;
                                            return publish({ memberResult: { ...member, result }, expectedPublicResult: publicResult }, observerSignal);
                                        }).catch(error => logger.warnLocalFile('[Deployment health] Observation publication failed',
                                            readUnexpectedActionErrorDiagnosticV1(error)));
                                    };
                                    const settleUnknown = () => settle(fallback('private_health_observation_unfinished'));
                                    pending.add(settleUnknown);
                                    unfinishedObservations.set(key, supersede);
                                    void read(probeSignal).then(settle, () => settle(fallback('private_health_transport_unavailable')));
                                };
                                for (const member of item.memberTargets) {
                                    const unknown = (reason: string) => finiteHealthCheckResult(item.value, 'http', context.now(), undefined, 'unknown', { reason });
                                    observe(member, async probeSignal => member.origin ? await readHttpHealthCheckV1({ ...item.value,
                                        target: { ...item.value.target, privateOrigin: member.origin },
                                    }, { ...context, signal: probeSignal, readPrivateOrigin: input.readPrivateOrigin })
                                        : unknown('private_health_binding_unavailable'), unknown);
                                }
                            }
                            try {
                                const [served, certificateRenewal] = await Promise.all([readOutside(), readRenewal()]);
                                signal.throwIfAborted();
                                const result = certificateRenewal ? { ...served, certificateRenewal } : served;
                                await publish({ result }, signal);
                                publicResult = result;
                                return { checkId: item.check.checkId, result };
                            } finally {
                                // Normal Check again completion ends the caller context. Admitted private
                                // reads still belong to the saved observer's current occurrence.
                                signal.removeEventListener('abort', cancelFromCaller);
                                if (!publicResult) cancel?.abort();
                            }
                        }));
                        signal.throwIfAborted();
                        return [...unread.values(), ...results];
                    }
                    const admittedActions = bindAdmittedActions();
                    const externalAuthorization = seed.externalActionContext?.externalActionExecutionAuthorization
                        ?? seed.approvalContext?.externalActionExecutionAuthorization;
                    const readSubjectServiceDetail = async () => {
                        if (!externalAuthorization || observer.machineId === subject.machineId) {
                            // Cross-Machine reads must address the portable Home identity so a second
                            // installation with its own local profile ID does not fail with server_target_mismatch.
                            const targetServerId = observer.machineId === subject.machineId
                                ? (input.homeServerIdentityId ?? input.serverId)
                                : input.homeServerIdentityId;
                            if (!targetServerId) return unavailable('server_scope_mismatch');
                            return services.actions.execute('machines.services.detail', {
                                serverId: targetServerId, machineId: subject.machineId, serviceId: subject.serviceId,
                            }, { signal });
                        }
                        // Cross-Machine subject reads reuse the admitted requester's own Home Action
                        // transport rather than resealing the observer-root proof onto the subject Machine.
                        const requester = readRequesterAccountActionContext(externalAuthorization);
                        if (!requester) return unavailable('admission_unavailable');
                        const authority = readExternalActionBindingAuthority(
                            externalAuthorization.binding,
                            seed.externalActionContext?.authority ?? seed.approvalContext?.authority,
                        );
                        const invocation = projectChildExternalActionRequesterInvocation({
                            retainedInvocation: requester.invocation,
                            fallbackContext: {
                                ...(seed.approvalContext ?? {}),
                                ...(seed.initiatingActionCaller ? { actionCaller: seed.initiatingActionCaller } : {}),
                                ...(seed.surface === 'agent' ? { surface: 'agent' as const } : {}),
                                ...(seed.session?.id && !seed.approvalContext?.defaultSessionId
                                    ? { defaultSessionId: seed.session.id } : {}),
                            },
                            authority,
                        });
                        const dispatched = await dispatchOriginalAccountAction({
                            actionId: 'machines.services.detail',
                            input: {
                                serverId: externalAuthorization.binding.serverIdentityId,
                                machineId: subject.machineId,
                                serviceId: subject.serviceId,
                            },
                            target: { kind: 'machine', machineId: subject.machineId },
                            requestId: randomUUID(),
                            credentials: requester.credentials,
                            serverHttpBaseUrl: requester.serverHttpBaseUrl,
                            serverIdentityId: externalAuthorization.binding.serverIdentityId,
                            authority,
                            ...(invocation ? { invocation } : {}),
                            isCurrent: requester.isCurrent,
                            signal,
                        });
                        signal.throwIfAborted();
                        if (!dispatched.ok) {
                            const details = StrictJsonValueSchema.safeParse(dispatched.details);
                            throw new PluginError({
                                code: dispatched.errorCode,
                                message: dispatched.error,
                                ...readPluginActionFailureAuthorPayload({
                                    ...(details.success ? { details: details.data } : {}),
                                    ...(dispatched.failureCause ? { failureCause: dispatched.failureCause } : {}),
                                    ...(dispatched.effectAttempted === undefined ? {} : { effectAttempted: dispatched.effectAttempted }),
                                }),
                            });
                        }
                        const parsed = MachineServicesDetailResultV1Schema.safeParse(dispatched.result);
                        if (!parsed.success) return unavailable('service_unavailable');
                        return parsed.data;
                    };
                    const detail = await readSubjectServiceDetail();
                    signal.throwIfAborted();
                    if (!('kind' in detail)) return unavailable('service_unavailable');
                    if (detail.kind === 'unavailable') return unavailable(detail.reason);
                    if (detail.kind !== 'service' || detail.service.serviceId !== subject.serviceId) {
                        return unavailable('service_unavailable');
                    }
                    if (detail.service.unavailableReason !== undefined) {
                        throw new PluginError({ code: detail.service.unavailableReason, message: 'The saved health check is unavailable',
                            retryable: false, ...(detail.service.failureCause ? { failureCause: detail.service.failureCause } : {}) });
                    }
                    const vantage = observer.machineId === subject.machineId ? 'sameMachine' as const : 'outside' as const;
                    const admitted = checks.flatMap(check => contributions.has(check.checkId)
                        ? { kind: 'contributed' as const, check }
                        : admitAlone(check, () => ({ kind: 'endpoint' as const, check,
                            value: admitSavedEndpointCheck({ sourceInstanceId: request.sourceInstanceId, check, subject, observer, vantage }) })));
                    // Assignment/source edits are adopted at the next finite
                    // boundary. Cancellation remains live through the body.
                    const context = { signal, http: services.http, now: input.now ?? Date.now };
                    const results = [...unread.values(), ...await Promise.all(admitted.map(item => item.kind === 'contributed'
                        ? readContributed(item.check, admittedActions) : readEndpoint(item.check, item.value, context)))];
                    signal.throwIfAborted();
                    if (input.onServiceResult) {
                        const onServiceResult = input.onServiceResult;
                        const checksById = new Map(batch.source.checks.map(check => [check.checkId, check]));
                        await Promise.all(results.map(observation => {
                            signal.throwIfAborted();
                            return onServiceResult({ serverId: input.serverId, sourceInstanceId: request.sourceInstanceId,
                                caller, occurrenceId: seed.occurrenceId, subject, generation: detail.service.generation,
                                check: checksById.get(observation.checkId)!, result: observation.result,
                                requesterAccountId, retirementSignal: seed.retirementSignal });
                        }));
                    }
                    signal.throwIfAborted();
                    return results;
                },
            });
        },
    });
}
