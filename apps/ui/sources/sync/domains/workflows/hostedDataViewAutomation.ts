import {
    AnalyticsViewHostedConsentResultV1Schema,
    AnalyticsViewHostedDatabaseSourceV1Schema,
    AnalyticsViewUpdateResultV1Schema,
    SAVED_DATABASE_QUERY_READ_ACTION_V1,
    SavedDatabaseQueryReadResultV1Schema,
    openAnalyticsViewArtifact,
    resolveAnalyticsViewHostedSourceV1,
    type AnalyticsViewHostedConsentInputV1,
    type AnalyticsViewUpdateInputV1,
    type SavedAnalyticsViewV1,
} from '@happier-dev/database-protocol/v1';
import type { ConversationNotificationDestinationV1 } from '@happier-dev/channels-protocol/v1';
import { ACTION_INVOKE_ACTION_ID_V1, WORKFLOW_METRIC_SERIES_PLUGIN_ACTION_V1 } from '@happier-dev/protocol/actions/actionIds';
import { isActionOutcomeUnknownErrorCodeV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ANALYTICS_VIEW_ACTION_IDS, ANALYTICS_VIEWS_PLUGIN_ID } from '@happier-dev/protocol/artifacts/artifactActionIdsV1';
import { ArtifactActionOutputSchemasV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { HAPPIER_CLOUD_TERMS_VERSION } from '@happier-dev/protocol/auth/hostedTermsAcceptance';
import { createCanonicalJsonSigningInput } from '@happier-dev/protocol/crypto/canonicalJson';
import type { AutomationCloudDataViewTarget } from '@happier-dev/protocol/automations/automationApiV3';
import type { AutomationTriggerDefinitionInput } from '@happier-dev/protocol/automations/automationTriggerDefinition';
import { HOSTED_DATA_VIEW_PUBLISH_PATH_V1, HostedDataViewPrepareDeliveryResultV1Schema, HostedDataViewPublishFailureV1Schema,
    HostedDataViewPublishSuccessV1Schema, type HostedDataViewDeliverySelectionV1 } from '@happier-dev/protocol/dataViews/hostedDataViewActionsV1';
import { HOSTED_DATA_VIEW_PREPARE_DELIVERY_ACTION_ID_V1 } from '@happier-dev/protocol/dataViews/hostedDataViewActionIdsV1';
import type { HostedWorkerSecretPinV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';
import { PrivateBrokerDataViewEnrollmentPackageV1Schema, type PrivateBrokerDataViewEnrollmentPackageV1,
    type SignedPrivateBrokerDataViewArmV1 } from '@happier-dev/protocol/dataViews/privateBrokerDataViewV1';
import type { PluginContributionIdentityV1 } from '@happier-dev/protocol/plugins/contribution-identity';
import { deriveWorkflowObservationTriggerIdentityV1 } from '@happier-dev/protocol/workflows/workflowInvocationIdentityV1';
import type { WorkflowHostedSeriesCondition } from '@happier-dev/protocol/workflows/workflowReferenceV1';
import type { WorkflowAnomalyBacktestInputV1 } from '@happier-dev/protocol/workflows/workflowAnomalyBacktestV1';

import { requestHostedTermsAcceptance } from '@/components/account/auth/requestHostedTermsAcceptance';
import { resolveCurrentContributedAction } from '@/components/appShell/currentUiContext/contributedActionInvocation';
import { readCurrentAppShellPluginUiProjection } from '@/components/appShell/plugins/committedPluginUiProjection';
import { formatTriggerSummary } from '@/components/workflows/triggers/formatTriggerSummary';
import { metricSeriesSeasonalityLabels } from '@/components/workflows/presentation/workflowValuePresentation';
import { log } from '@/log';
import { Modal } from '@/modal';
import { randomUUID } from '@/platform/randomUUID';
import { previewAutomationSchedule } from '@/sync/api/automations/apiAutomations';
import { homeDomainActionFailureFromDomainFailure } from '@/sync/api/home/homeDomainActions';
import { requestHomeDomain } from '@/sync/api/home/homeServerActionTransport';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { resolveUiAccountActionFallbackMachineId } from '@/sync/ops/actions/accountActionDeps';
import { captureActionAccountTransport, captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { t } from '@/text';
import { setClipboardStringSafe } from '@/utils/ui/clipboard';

import { callWorkflowAction } from './callWorkflowAction';
import { assertHostedDataViewBrokerAccount, bindHostedDataViewBrokerSource, brokerRefusal, readHostedDataViewBrokerArm, requiresHostedDataViewDeliveryArm,
    requireInstalledDataViewBrokerClient, resolvePlainHostedDataViewBrokerPublicKey, retainHostedDataViewBrokerEnrollment,
    writeHostedDataViewBroker } from './hostedDataViewBroker';
import { addWorkflowTrigger, reviewHostedDataViewTriggerSet, updateWorkflowTrigger, type WorkflowTriggerWriteResult } from './workflowTriggerActions';
import { WorkflowActionError } from './workflowActionError';

type ViewOperation = Readonly<{ accountLifetime: ServerAccountScopeLifetime; signal: AbortSignal }>;
type ScheduleTrigger = Extract<AutomationTriggerDefinitionInput, { kind: 'schedule' }>;
type Enrollment = PrivateBrokerDataViewEnrollmentPackageV1;
type ArmIntent = Extract<Parameters<typeof writeHostedDataViewBroker>[1], { operation: 'dataView.arm' }>;
type TriggerIdentity = ReturnType<typeof deriveWorkflowObservationTriggerIdentityV1>;
type Publication = Readonly<{ target: AutomationCloudDataViewTarget; source: ArmIntent['source']; series?: ArmIntent['series'] }>;
type HostedScheduleResume = Readonly<{ startsAt: number; confirmAbandoned: (triggerRevision: number) => Promise<boolean> }>;
export type HostedDataViewAutomationDelivery = Readonly<{
    destination: ConversationNotificationDestinationV1;
    selection: HostedDataViewDeliverySelectionV1;
} & ({ kind: 'alert'; condition: WorkflowHostedSeriesCondition } | { kind: 'digest' })>;

export async function prepareHostedDataViewDelivery(destination: ConversationNotificationDestinationV1,
    credential: HostedWorkerSecretPinV1, accountLifetime: ServerAccountScopeLifetime) {
    const result = await callWorkflowAction({
        actionId: HOSTED_DATA_VIEW_PREPARE_DELIVERY_ACTION_ID_V1,
        input: { destination, credentialResourceId: credential.resourceId },
        accountLifetime, parseResult: HostedDataViewPrepareDeliveryResultV1Schema.parse,
    });
    if (!result.ok) brokerRefusal(result.code);
    if (result.binding.credentialRevision !== credential.resourceRevision) brokerRefusal('offline_delivery_requires_home_custody');
    const { binding, connectionContract, providerPluginId } = result;
    return { binding, connectionContract, providerPluginId };
}

async function previewRecurringResume(schedule: Exclude<ScheduleTrigger['schedule'], { kind: 'once' }>, operation: ViewOperation) {
    const { accountLifetime, signal } = operation;
    const account = await captureActionAccountTransport(accountLifetime.scope, signal);
    try {
        const preview = await previewAutomationSchedule(account.credentials, schedule,
            { ...account, serverId: accountLifetime.scope.serverId }, signal);
        if (preview.status !== 'ready') brokerRefusal('invalid_data_view_schedule');
        return preview.nextRunAt;
    } finally {
        account.dispose();
    }
}

async function readViewArtifact(artifactId: string, operation: ViewOperation) {
    const { artifact } = await callWorkflowAction({
        actionId: 'artifact.get', input: { artifactId },
        parseResult: ArtifactActionOutputSchemasV1['artifact.get'].parse, ...operation,
    });
    if (!artifact) brokerRefusal('source_unavailable');
    return artifact;
}

/** The exact View version and period length an alert reads its numbers from; refuses a View without numbers over time. */
export async function readDataViewSeriesSource(artifactId: string, operation: ViewOperation) {
    const { source, presentation, revision } = openAnalyticsViewArtifact(await readViewArtifact(artifactId, operation));
    let granularity: WorkflowAnomalyBacktestInputV1['granularity'];
    if (source.kind === 'database-query') {
        if (!('series' in presentation) || !presentation.series) brokerRefusal('period_measure_mapping_required');
        granularity = presentation.series.granularity;
    } else {
        if (source.query.operation === 'breakdown' || source.query.input.bucketMs === undefined) brokerRefusal('series_unavailable');
        granularity = source.query.input.bucketMs;
    }
    return { viewRef: { artifactId, revision }, granularity, sourceKind: source.kind };
}

export async function readHostedDataViewBacktestInput(artifactId: string, condition: WorkflowHostedSeriesCondition,
    operation: ViewOperation) {
    const { viewRef, granularity, sourceKind } = await readDataViewSeriesSource(artifactId, operation);
    const { scope } = operation.accountLifetime;
    let machineId: string | null | undefined;
    if (sourceKind === 'database-query') {
        // The Account Action needs the View preview's Machine to read the saved query.
        const preview = resolveCurrentContributedAction(
            () => readCurrentAppShellPluginUiProjection({ scope, declarationsOnly: true }),
            { pluginId: ANALYTICS_VIEWS_PLUGIN_ID, localId: ANALYTICS_VIEW_ACTION_IDS.read },
        );
        machineId = preview?.kind === 'machine' ? preview.origin.machineId : resolveUiAccountActionFallbackMachineId(scope);
    } else {
        machineId = viewAuthoringContext(operation.accountLifetime, WORKFLOW_METRIC_SERIES_PLUGIN_ACTION_V1).externalActionTarget?.machineId;
    }
    const { series: _series, cooldownMs: _cooldown, ...policy } = condition;
    const rule = policy.kind === 'anomaly' ? {
        seasonality: policy.seasonality, robustScoreThreshold: policy.robustScoreThreshold,
        minAbsoluteChange: policy.minAbsoluteChange, minPercentChange: policy.minPercentChange,
    } : policy;
    return { ...rule, granularity, viewRef, ...(machineId ? { machineId } : {}) };
}

async function requestViewConsent(
    { source, title }: SavedAnalyticsViewV1,
    signal: AbortSignal,
    schedule?: ScheduleTrigger['schedule'],
    series?: ArmIntent['series'],
    destination?: ConversationNotificationDestinationV1,
): Promise<AnalyticsViewHostedConsentInputV1['consent'] | null> {
    const hosted = resolveAnalyticsViewHostedSourceV1(source);
    if (hosted.kind === 'machine_only') brokerRefusal(hosted.code);
    const needsDatabaseLogin = hosted.kind === 'database_query';
    const sourceLabel = needsDatabaseLogin ? t('workflows.triggers.hosted.consent', { title })
        : t('workflows.triggers.hosted.sourceConsent', { title });
    const label = [sourceLabel];
    if (schedule) {
        label.push(formatTriggerSummary({ kind: 'schedule', schedule }));
        if (schedule.kind === 'cron' && schedule.timezone) label.push(schedule.timezone);
    }
    if (series?.kind === 'alert') label.push(t('workflows.bi.hostedAlertRearmReview', { seasonality: t(metricSeriesSeasonalityLabels[series.seasonality]) }));
    if (series?.kind === 'digest') label.push(t('workflows.bi.hostedDigestRearmReview'));
    if (destination) label.push(destination.endpoint.label ?? destination.endpoint.id);
    if (!await requestHostedTermsAcceptance(signal, label.join('\n'))) return null;
    return { cloudMayReadSource: true, ...(needsDatabaseLogin ? { cloudMayReadDatabaseLogin: true } : {}) };
}

function viewAuthoringContext({ scope }: ServerAccountScopeLifetime, identity: PluginContributionIdentityV1 = {
    pluginId: ANALYTICS_VIEWS_PLUGIN_ID, localId: ANALYTICS_VIEW_ACTION_IDS.hostedConsent,
}) {
    const authoringAction = resolveCurrentContributedAction(
        () => readCurrentAppShellPluginUiProjection({ scope, declarationsOnly: true }),
        identity,
    );
    const machineId = authoringAction ? null : resolveUiAccountActionFallbackMachineId(scope);
    return {
        surface: 'ui', authority: 'present_user', expectedAccountId: scope.accountId,
        ...(machineId ? { externalActionTarget: { kind: 'machine' as const, machineId } } : {}),
    } as const;
}

async function publishConsentedView(
    view: SavedAnalyticsViewV1,
    viewRef: AnalyticsViewHostedConsentInputV1['viewRef'],
    consent: AnalyticsViewHostedConsentInputV1['consent'],
    enrollment: Enrollment,
    proposedViewId: string,
    operation: ViewOperation,
    context: ReturnType<typeof viewAuthoringContext>,
    series?: ArmIntent['series'],
): Promise<Publication> {
    const dataViewId = view.hostedDataViewId ?? proposedViewId;
    const database = enrollment.target.kind === 'database_query';
    const nativeSource = database ? null : bindHostedDataViewBrokerSource(view, enrollment, { series });
    const termsAcceptance = { version: HAPPIER_CLOUD_TERMS_VERSION };
    const { publication } = await callWorkflowAction({
        actionId: ACTION_INVOKE_ACTION_ID_V1, ...operation, confirmed: true, parseResult: AnalyticsViewHostedConsentResultV1Schema.parse,
        context,
        input: {
            action: { pluginId: ANALYTICS_VIEWS_PLUGIN_ID, localId: ANALYTICS_VIEW_ACTION_IDS.hostedConsent },
            input: {
                viewRef,
                consent,
                ...(series === undefined ? {} : { deliveryIntent: series.kind }),
                termsAcceptance,
                brokerPublication: { id: dataViewId, ...(database ? { credential: {
                    resourceId: enrollment.binding.resourceId, revision: enrollment.binding.resourceRevision,
                } } : {}) },
            } satisfies AnalyticsViewHostedConsentInputV1,
        },
    });
    const revision = viewRef.revision.bodyVersion + (view.hostedDataViewId === undefined ? 1 : 0);
    if (publication.id !== dataViewId || publication.viewArtifactId !== viewRef.artifactId || publication.viewRevision !== revision) {
        brokerRefusal('data_view_revision_conflict');
    }
    if (publication.expectedRevision !== undefined || publication.visibleTeamId !== undefined || publication.deliveryIntent !== series?.kind
        || publication.termsAcceptance?.version !== termsAcceptance.version
        || createCanonicalJsonSigningInput(publication.consent) !== createCanonicalJsonSigningInput(consent)) {
        brokerRefusal('data_view_invalid_request');
    }
    let source = nativeSource;
    if (source === null) {
        let brokerSource: unknown;
        try { brokerSource = JSON.parse(publication.sourceJson); }
        catch { brokerRefusal('data_view_invalid_request'); }
        const receipt = AnalyticsViewHostedDatabaseSourceV1Schema.safeParse(brokerSource);
        if (!receipt.success) brokerRefusal('data_view_invalid_request');
        source = bindHostedDataViewBrokerSource(view, enrollment, { receipt: receipt.data, series });
    }

    const { accountLifetime, signal } = operation;
    const account = await captureLazyActionAccountContext(accountLifetime.scope.serverId, signal, undefined, accountLifetime.scope);
    try {
        const result = await requestHomeDomain({ scope: accountLifetime.scope, requestAuthority: {
            ...account, requestWithResponse: account.requestHomeAction, isAccountCurrent: account.accountOnlyLifetime.isCurrent,
        }, path: HOSTED_DATA_VIEW_PUBLISH_PATH_V1, method: 'POST', effect: 'write', signal,
        schema: HostedDataViewPublishSuccessV1Schema, errorSchema: HostedDataViewPublishFailureV1Schema.shape.code, input: publication });
        if (!result.ok) {
            const failure = homeDomainActionFailureFromDomainFailure(HOSTED_DATA_VIEW_PUBLISH_PATH_V1, result.failure);
            throw new WorkflowActionError({ rawCode: failure.errorCode, message: failure.error,
                rawDetails: failure.details, actionFailure: failure });
        }
        signal.throwIfAborted();
        account.assertCurrent();
        if (result.value.id !== dataViewId || result.value.revision !== revision) brokerRefusal('data_view_revision_conflict');
        return { target: { dataViewId, revision }, source, series };
    } finally {
        account.dispose();
    }
}

export function newHostedDataViewAutomationDraft(artifactId: string, delivery?: HostedDataViewAutomationDelivery) {
    return {
        artifactId,
        delivery,
        actionRequestId: randomUUID(),
        proposedViewId: randomUUID(),
        enrollment: null as Enrollment | null,
        publication: null as Publication | null,
        arm: null as ArmIntent | null,
        pending: {} as { signed?: SignedPrivateBrokerDataViewArmV1 },
        enrollmentPending: {} as { signed?: SignedPrivateBrokerDataViewArmV1 },
    };
}
type HostedDataViewAutomationDraft = ReturnType<typeof newHostedDataViewAutomationDraft>;

async function requestViewEnrollment(draft: HostedDataViewAutomationDraft, view: SavedAnalyticsViewV1, automationId: string,
    operation: ViewOperation, reviewReplacement = false): Promise<Enrollment | null> {
    let enrollment = draft.enrollment ?? readHostedDataViewBrokerArm(operation.accountLifetime, automationId)?.enrollment;
    if (!enrollment || (reviewReplacement && !draft.enrollment)) {
        const publicKey = await resolvePlainHostedDataViewBrokerPublicKey(operation);
        if (publicKey && publicKey !== enrollment?.accountSigningPublicKey) {
            const copyKey = await Modal.confirm(t('workflows.bi.hostedBrokerSigningKey'), t('workflows.bi.hostedBrokerSigningKeyBody'), {
                confirmText: t('workflows.bi.hostedBrokerCopyPublicKey'),
                cancelText: t('workflows.bi.hostedBrokerUsePackage'), signal: operation.signal,
            });
            requireInstalledDataViewBrokerClient(operation);
            if (copyKey) {
                if (!await setClipboardStringSafe(publicKey)) brokerRefusal('broker_signer_unavailable');
                return null;
            }
        }
        const copy = 'projects.deployments.platformLink.brokerPilot';
        const raw = await Modal.prompt(t(`${copy}.package`),
            enrollment ? t('workflows.bi.hostedBrokerReplacePackage') : t(`${copy}.packageBody`), {
            inputType: 'secure-text', confirmText: t(`${copy}.usePackage`),
        });
        if (raw === null) return null;
        if (!raw.trim() && enrollment) {
            await assertHostedDataViewBrokerAccount(enrollment, operation);
            draft.enrollment = enrollment;
            return enrollment;
        }
        try {
            enrollment = PrivateBrokerDataViewEnrollmentPackageV1Schema.parse(JSON.parse(raw));
        } catch {
            brokerRefusal('broker_enrollment_invalid');
        }
        await assertHostedDataViewBrokerAccount(enrollment, operation);
        if (enrollment.target.kind === 'database_query') {
            if (view.source.kind !== 'database-query' || view.access !== 'owner' || view.ownerAccountId !== enrollment.binding.accountId
                || createCanonicalJsonSigningInput(view.source.savedQuery) !== createCanonicalJsonSigningInput(enrollment.target.savedQuery)) {
                brokerRefusal('broker_scope_mismatch');
            }
            const connectionString = await Modal.prompt(t('workflows.bi.hostedBrokerDatabaseLogin'),
                t('workflows.bi.hostedBrokerDatabaseLoginBody'), { inputType: 'secure-text', confirmText: t('common.continue') });
            if (connectionString === null) return null;
            if (connectionString.trim() || draft.enrollmentPending.signed) {
                await writeHostedDataViewBroker(enrollment, { operation: 'dataView.enroll', connectionString }, operation, draft.enrollmentPending);
            }
        } else {
            bindHostedDataViewBrokerSource(view, enrollment);
        }
    } else {
        await assertHostedDataViewBrokerAccount(enrollment, operation);
    }
    draft.enrollment = enrollment;
    return enrollment;
}

async function prepareHostedDataViewPublication(draft: HostedDataViewAutomationDraft, automationId: string,
    operation: ViewOperation, schedule?: ScheduleTrigger['schedule'], renew = false) {
    if (draft.publication && draft.enrollment) return true;
    const { accountLifetime, signal } = operation;
    requireInstalledDataViewBrokerClient(operation);
    const delivery = draft.delivery;
    const view = openAnalyticsViewArtifact(await readViewArtifact(draft.artifactId, operation));
    const series: ArmIntent['series'] = delivery?.kind === 'alert' ? { kind: 'alert', seasonality: delivery.condition.seasonality }
        : delivery?.kind === 'digest' ? { kind: 'digest' } : undefined;
    const consent = await requestViewConsent(view, signal, schedule, series, delivery?.destination);
    if (!consent) return false;
    const enrollment = await requestViewEnrollment(draft, view, automationId, operation);
    if (!enrollment) return false;

    const context = viewAuthoringContext(accountLifetime);
    const { artifactId, revision, title, source, presentation, parameters } = view;
    const publish = (viewRef: AnalyticsViewHostedConsentInputV1['viewRef']) => publishConsentedView(view, viewRef,
        delivery ? { ...consent, deliveryBinding: delivery.selection.binding } : consent,
        enrollment, draft.proposedViewId, operation, context, series);
    try {
        // Every schedule of a View runs its one active version, so join that version instead of replacing it.
        draft.publication = await publish({ artifactId, revision });
        return true;
    } catch (error) {
        // A stopped version can't come back: only a new one can be accepted.
        if (!renew || !(error instanceof WorkflowActionError) || error.rawCode !== 'data_view_revision_conflict') throw error;
    }
    const updated = await callWorkflowAction({
        actionId: ACTION_INVOKE_ACTION_ID_V1, ...operation, confirmed: true, parseResult: AnalyticsViewUpdateResultV1Schema.parse,
        context,
        input: {
            action: { pluginId: ANALYTICS_VIEWS_PLUGIN_ID, localId: ANALYTICS_VIEW_ACTION_IDS.update },
            input: {
                artifactId, expectedRevision: revision, title, source, presentation,
                ...(parameters === undefined ? {} : { parameters }),
            } satisfies AnalyticsViewUpdateInputV1,
        },
    });
    if (updated.artifactId !== artifactId || updated.revision.bodyVersion !== revision.bodyVersion + 1) {
        brokerRefusal('data_view_revision_conflict');
    }
    draft.publication = await publish({ artifactId, revision: updated.revision });
    return true;
}

async function writeHostedSchedule(draft: HostedDataViewAutomationDraft, operation: ViewOperation, identity: TriggerIdentity,
    schedule: ScheduleTrigger['schedule'], expectedTriggerRevision: number, resolveTriggerSet: () => Promise<WorkflowTriggerWriteResult['set']>,
    resume?: HostedScheduleResume) {
    const { enrollment, publication } = draft;
    if (!enrollment || !publication) brokerRefusal('data_view_rearm_required');
    if (draft.arm && createCanonicalJsonSigningInput(draft.arm.schedule) !== createCanonicalJsonSigningInput(schedule)) {
        brokerRefusal('data_view_rearm_required');
    }
    if (!draft.arm) {
        const makeArm = (startsAt: number): ArmIntent => {
            // Recurring cursors come from Home. One-shot dates come from the reviewed schedule.
            if (schedule.kind !== 'once' && startsAt < Date.now()) {
                brokerRefusal('hosted_data_view_schedule_start_past');
            }
            return {
                operation: 'dataView.arm', ...identity, triggerRevision: expectedTriggerRevision, schedule, startsAt,
                dataViewId: publication.target.dataViewId, dataViewRevision: publication.target.revision, source: publication.source,
                ...(publication.series === undefined ? {} : { series: publication.series }),
            };
        };
        const earlyArm = resume ? makeArm(resume.startsAt) : null;
        if (resume && earlyArm) {
            await writeHostedDataViewBroker(enrollment, earlyArm, operation);
            retainHostedDataViewBrokerEnrollment(operation.accountLifetime, draft.artifactId, earlyArm, enrollment);
        }
        const set = await resolveTriggerSet().catch(async (error: unknown) => {
            if (resume && earlyArm && error instanceof WorkflowActionError && !error.approval
                && !isActionOutcomeUnknownErrorCodeV1(error.rawCode) && !operation.signal.aborted
                && operation.accountLifetime.isCurrent()) {
                try {
                    if (await resume.confirmAbandoned(earlyArm.triggerRevision)) {
                        await writeHostedDataViewBroker(enrollment, { ...identity, operation: 'dataView.disarm',
                            triggerRevision: earlyArm.triggerRevision }, operation);
                    }
                } catch {
                    log.log('[Workflows] Failed to release the broker arm after a rejected schedule enable');
                }
            }
            throw error;
        });
        const trigger = set.triggers.find(item => item.id === identity.triggerId);
        if (set.automationId !== identity.automationId || !set.observationOnly || trigger?.kind !== 'schedule'
            || !set.enabled || !trigger.enabled || trigger.revision !== expectedTriggerRevision || set.hostedDataViewArtifactId !== draft.artifactId
            || createCanonicalJsonSigningInput(trigger.schedule) !== createCanonicalJsonSigningInput(schedule)) {
            brokerRefusal('data_view_rearm_required');
        }
        if (earlyArm) return true;
        const startsAt = schedule.kind === 'once' ? schedule.scheduledAt : trigger.nextRunAt;
        if (startsAt == null) brokerRefusal('data_view_rearm_required');
        draft.arm = makeArm(startsAt);
    }
    retainHostedDataViewBrokerEnrollment(operation.accountLifetime, draft.artifactId, draft.arm, enrollment);
    await writeHostedDataViewBroker(enrollment, draft.arm, operation, draft.pending);
    return true;
}

export async function saveHostedDataViewAutomation(
    draft: HostedDataViewAutomationDraft,
    trigger: ScheduleTrigger,
    accountLifetime: ServerAccountScopeLifetime,
): Promise<boolean> {
    const operation = new AbortController();
    const retirement = accountLifetime.onRetire(() => operation.abort());
    const signal = operation.signal;
    try {
        const scope = { accountLifetime, signal };
        const identity = deriveWorkflowObservationTriggerIdentityV1(accountLifetime.scope.accountId, draft.actionRequestId);
        const { delivery } = draft;
        const requiresArm = delivery && await requiresHostedDataViewDeliveryArm(scope);
        if (!await prepareHostedDataViewPublication(draft, identity.automationId, scope, delivery ? trigger.schedule : undefined)) return false;
        const observationOnly = { kind: 'observationOnly' as const,
            ...(delivery?.kind === 'alert' ? { hostedDataViewAlert: { destination: delivery.destination, condition: delivery.condition } }
                : delivery?.kind === 'digest' ? { hostedDataViewDigest: { destination: delivery.destination } } : {}),
        };
        return await writeHostedSchedule(draft, scope, identity, trigger.schedule, 0, async () => (await addWorkflowTrigger({
            cloudDataView: draft.publication?.target, observationOnly, trigger,
            ...(requiresArm ? { hostedDeliverySelection: delivery.selection, armingCustody: 'hosted',
                termsAcceptance: { version: HAPPIER_CLOUD_TERMS_VERSION } } : {}),
        }, { ...scope, context: { actionRequestId: draft.actionRequestId } })).set);
    } finally {
        retirement.dispose();
    }
}

const HOSTED_DATA_VIEW_CREATE_AGAIN = 'data_view_create_again';

/** After its View changed, an alert or digest, or a schedule sharing its View, can't be renewed: that Cloud access is bound to one version. */
export async function mustCreateHostedDataViewAutomationAgain(automationId: string, operation: ViewOperation) {
    return (await reviewHostedDataViewTriggerSet(automationId, operation)).hostedDataViewDeliveryReview?.kind === 'view_changed';
}

export async function renewHostedDataViewAutomation(
    target: Readonly<{ automationId: string; artifactId: string; triggerId?: string }>,
    draft: HostedDataViewAutomationDraft,
    operation: ViewOperation,
    enable = false,
): Promise<boolean> {
    requireInstalledDataViewBrokerClient(operation);
    if (draft.arm && draft.enrollment) {
        retainHostedDataViewBrokerEnrollment(operation.accountLifetime, draft.artifactId, draft.arm, draft.enrollment);
        await writeHostedDataViewBroker(draft.enrollment, draft.arm, operation, draft.pending);
        return true;
    }
    const definition = await reviewHostedDataViewTriggerSet(target.automationId, operation);
    const scheduleTrigger = target.triggerId === undefined && definition.triggers.length === 1 ? definition.triggers[0]
        : definition.triggers.find(item => item.id === target.triggerId);
    if (scheduleTrigger?.kind !== 'schedule' || !definition.observationOnly || definition.hostedDataViewArtifactId !== draft.artifactId) {
        brokerRefusal('data_view_rearm_required');
    }
    if (!enable && (!definition.enabled || !scheduleTrigger.enabled)) brokerRefusal('data_view_rearm_required');
    const { kind, schedule, overlapPolicy } = scheduleTrigger;
    const identity = { automationId: target.automationId, triggerId: scheduleTrigger.id };
    const delivery = definition.hostedDataViewDeliveryReview;
    if (!delivery) brokerRefusal('data_view_rearm_required');
    if (delivery.kind === 'view_changed') brokerRefusal(HOSTED_DATA_VIEW_CREATE_AGAIN);
    if (delivery.kind === 'unavailable') brokerRefusal('data_view_needs_new_view');
    if (delivery.kind === 'delivery') {
        const view = openAnalyticsViewArtifact(await readViewArtifact(draft.artifactId, operation));
        if (view.revision.bodyVersion !== delivery.target.revision
            || (view.hostedDataViewId !== undefined && view.hostedDataViewId !== delivery.target.dataViewId)) {
            brokerRefusal('data_view_rearm_required');
        }
        if (!await requestViewConsent(view, operation.signal, schedule, delivery.series)) return false;
        const enrollment = await requestViewEnrollment(draft, view, target.automationId, operation, true);
        if (!enrollment) return false;
        const savedQuery = view.source.kind === 'database-query' ? await callWorkflowAction({
            actionId: ACTION_INVOKE_ACTION_ID_V1, ...operation, confirmed: true, parseResult: SavedDatabaseQueryReadResultV1Schema.parse,
            context: viewAuthoringContext(operation.accountLifetime, SAVED_DATABASE_QUERY_READ_ACTION_V1),
            input: { action: SAVED_DATABASE_QUERY_READ_ACTION_V1, input: view.source.savedQuery },
        }) : undefined;
        const { series, target: publicTarget } = delivery;
        const source = bindHostedDataViewBrokerSource(view, enrollment, { savedQuery, series });
        draft.publication = { target: publicTarget, source, series };
    } else if (!await prepareHostedDataViewPublication(draft, target.automationId, operation, schedule, true)) {
        return false;
    }
    // The broker only replaces an incumbent with different signed inputs at a later revision.
    const trigger = { kind, schedule, overlapPolicy, advanceRevision: true } as const;
    const reconcile = async (expectedRevision: number, activate: boolean, intervalStartsAt?: number) => (await updateWorkflowTrigger({
        ...identity, expectedRevision,
        patch: {
            cloudDataView: draft.publication?.target,
            trigger,
            ...(intervalStartsAt === undefined ? {} : { intervalStartsAt }),
            ...(activate ? { enabled: true } : {}),
        },
    }, operation)).set;
    if (!enable || (definition.enabled && scheduleTrigger.enabled)) {
        return writeHostedSchedule(draft, operation, identity, schedule, scheduleTrigger.revision + 1,
            () => reconcile(definition.revision, enable));
    }
    const startsAt = schedule.kind === 'once' ? schedule.scheduledAt : await previewRecurringResume(schedule, operation);
    // Reserve a new revision while the schedule is still paused so even an unreleased
    // broker arm from an interrupted attempt cannot block a different enrollment.
    const reserved = await reconcile(definition.revision, false);
    const reservedTrigger = reserved.triggers.find(item => item.id === identity.triggerId);
    if (reservedTrigger?.kind !== 'schedule' || (reserved.enabled && reservedTrigger.enabled)) {
        brokerRefusal('data_view_rearm_required');
    }
    return writeHostedSchedule(draft, operation, identity, schedule, reservedTrigger.revision + 1,
        () => reconcile(reserved.revision, true, schedule.kind === 'interval' ? startsAt : undefined), {
            startsAt,
            async confirmAbandoned(armedRevision) {
                const current = await reviewHostedDataViewTriggerSet(identity.automationId, operation);
                const incumbent = current.triggers.find(item => item.id === identity.triggerId);
                if (!incumbent || incumbent.revision > armedRevision) return true;
                if (current.enabled && incumbent.enabled) return false;
                // Consume the armed revision while it is still paused before leaving
                // its broker tombstone, fencing any enable based on the old revision.
                if (incumbent.revision < armedRevision) {
                    const delivery = current.hostedDataViewDeliveryReview;
                    if (incumbent.revision !== reservedTrigger.revision || (current.revision !== reserved.revision
                        && (delivery?.kind !== 'delivery' || delivery.target.dataViewId !== draft.publication?.target.dataViewId
                            || delivery.target.revision !== draft.publication?.target.revision))) return false;
                    await reconcile(current.revision, false);
                }
                return true;
            },
        });
}
