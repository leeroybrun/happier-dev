import { ActionFailureCauseV1Schema, createActionExecuteFailureError, projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { projectDeploymentFailure, projectDeploymentReceiptFailure } from '@/deployments/deploymentFailure';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
const isDeepStrictEqual = (left: unknown, right: unknown): boolean => sameStrictJsonValue(left, right, { omitUndefinedObjectMembers: true });
import type { ActionExecutorContext } from '@happier-dev/protocol';
import type { DeploymentRestoreActivationReferenceV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { isDeploymentBackupInSavedPlaceV1, resolveDeploymentRestoreCaptureV1, type DeploymentRestoreResolvedCaptureV1 } from '@happier-dev/deployments';
import { TELEMETRY_EXPORT_ENVIRONMENT_KEYS_V1, usesOwnTelemetryCollectorV1 } from '@happier-dev/deployments/telemetry';
import type { DeploymentChildExecutionProofV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { readHostAdmittedReviewedChildHttpProofV1 } from '@happier-dev/protocol/actions/executor/deploymentRoleChild';
import { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { join } from 'node:path';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { DeploymentOwnServerContentV1Schema, OwnServerDeploymentInputBasisV1Schema, getDeploymentTargetLinkLineageV1, environmentSecretBindingIdentityV1, hasNativeDeploymentCommitStartedV1, isDeploymentSettledV1 } from '@happier-dev/deployments/contracts/v1';
import { projectDeploymentReceiptFactsV1, readDeploymentBackupMaintenanceFailureEvidenceV1 } from '@happier-dev/deployments';
import { DeploymentReviewV1Schema } from '@happier-dev/protocol/deployments/deploymentReviewV1';
import type { DeploymentEnvironmentDetailV1, OwnServerDeploymentInputBasisV1, OwnServerDeploymentRuntimeProjectionV1, DeploymentMachineResultV1 } from '@happier-dev/deployments/contracts/v1';
import { requireOpenedDeploymentEnvironmentForHost, type OpenedDeploymentEnvironmentDetailV1 } from '../../readEnvironmentForHost';
import { isJsonObject, projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { presentMachineAuthorityV1 } from '@happier-dev/protocol/machines/machineAuthorityV1';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { DeploymentExecutionFailureDetailsV1Schema } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';
import { configuration as cliConfiguration } from '@/configuration';
import { usesCapturedPromotionImages, usesCapturedPromotionSource } from '../../storedPromotionCandidate';
import { readProjectManifest } from '@/workspaces/projectSetup/projectManifestFile';
import { createDeploymentExecEnvPortForHost, createDeploymentBackupEnvironmentForHost } from '@/deployments/secrets/deploymentExecEnvPort';
import { createDeploymentPhaseGrantCustodyForHost, prepareEnvironmentSecretBindingsForLaunch } from '@/deployments/secrets/prepareEnvironmentSecretBindingsForLaunch';
import { attachDeploymentServiceHealthNotices } from '@/deployments/deploymentServiceHealthNotices';
import { createDeploymentSettlementNotices, createBackupSettlementNotices, readEnvironmentAlertDeliveryForHost } from '@/deployments/deploymentSettlementNotices';
import { DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1, DEPLOYMENT_BACKUP_VERIFY_ACTION_ID_V1,
    DEPLOYMENT_BACKUP_PRUNE_ACTION_ID_V1, DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { selectEnvironmentVariableBindingsForPhaseV1 } from '@happier-dev/protocol/deployments/deploymentBindingPatchV1';
import type { NativeComposeRouteSwitchResult } from '@/daemon/local/services/launch/nativeComposeStartFirst';
import { createNativeComposeLifecycle, type NativeComposeActivatedProject, type NativeComposeEnvironmentProject, type NativeComposeProjectRender } from '@/daemon/local/services/launch/nativeComposeLifecycle';
import { resolveNativeBackupProjectKeys, withNativeBackupRepositoryForHost } from '@/daemon/local/services/launch/nativeResticCommand';
import {
    nativeComposeActivationPhases,
    planNativeComposeActivationSteps,
    readNativeComposeImagePhase,
    settleNativeComposeActivationSteps,
    type NativeComposeActivationPhase,
} from '@/daemon/local/services/launch/nativeComposeProgress';
import { normalizeNativeComposePlatform } from '@/daemon/local/services/launch/nativeComposeImageIdentity';
import { DeploymentNativeCleanupWarningV1Schema, type DeploymentNativeCleanupWarningV1 } from '@happier-dev/protocol/deployments/deploymentReceiptResultV1';
import { produceEnvironmentProjectServices } from '@/daemon/local/services/launch/projectDeclarations';
import { restoreOwnServerDeploymentServices } from './restoreOwnServerDeploymentServices';
import { machineNativeEffectAdmission, MachineNativeEffectAdmissionError, type MachineNativeEffectContext } from '@/daemon/local/services/launch/machineNativeEffectAdmission';
import { isProjectNativeProcessUncertain } from '@/plugins/runtime/lifecycle/contributions/targetProjectNativeAdapters';
import { createDeploymentSourceMaterializationPort, matchesDeploymentSourceIntentForHost, readDeploymentSourceCommitSubjectForHost } from './exactCommitRelease';
import { readOwnServerAdoptedComposeIdentity, resolveOwnServerDeploymentIdentityForHost } from './paths';
import { createOwnServerNativeImageAcquisition, reviewOwnServerReceivingImageStagingDisk } from './nativeImageAcquisition';
import { assertIrohServicePublications } from './privateServicePublication';
import { admitOwnServerDeploymentSource, admitOwnServerDeploymentTargetLink, admitOwnServerDeploymentTargetSource,
    selectOwnServerRetainedServingSource } from './ownServerTargetAdmission';
import { projectOwnServerDeploymentReview } from './ownServerDeploymentReview';
import { captureOwnServerDeploymentStageLog, openOwnServerDeploymentStageLog, retainDeploymentStageLogAfterCandidateRemoval } from './stageLog';
import { recordDeploymentSourceProgress } from './sourceOperationLog';
import { createOwnServerSourceRetention, projectOwnServerUnsettledDeploymentIds } from './releaseRetention';
import { readDeploymentUniformTargetLinkRevisionV1 } from '@/deployments/deploymentUniformProof';
import { logger } from '@/ui/logger';
import { admitOwnServerMigration, executeOwnServerMigration, MIGRATION_STEP } from './migration';
import { isOwnServerPreviewDataEnvironment, readOwnServerPreviewCleanup } from './teardownVolumes';
import { captureOwnServerDeploymentSource, createOwnServerSourceCustodyReader, replaceOwnServerDeploymentSource } from './sourceProvenance';
import { executeOwnServerNativeRestore, observeOwnServerNativeRestoreDestination, observeOwnServerNativeVolumeRestoreDestination, prepareOwnServerNativeRestore,
    confirmOwnServerNativeRestore, recoverOwnServerNativeRestore, type OwnServerNativeRestoreInputFactory, type OwnServerNativeRestoreInput, type OwnServerNativeUploadRestoreInput,
    type OwnServerNativeRestoreRecoveryInput,
    type OwnServerReceiptContentTransition } from './nativeRestore';
import { executeOwnServerBackupForHost, executeOwnServerBackupOperationForHost, type AdmittedBackupExecutionForHost } from './backup';
import { executeManagedPostgresBackupForHost, executeManagedPostgresRestoreForHost } from '../managedPostgresBackup';
import { readDeploymentBackupManagedTargetLinkIdV1 } from '@happier-dev/protocol/deployments/deploymentBackupActionsV1';
import { ownServerMysqlRestoreIdentity } from './nativeMysqlRestore';
import { OwnServerRestorePreparationForHostSchema } from './restorePreparation';
import { isFirstPartyNativeMysqlImage } from '@/daemon/local/services/launch/nativeMysqlImage';
import { createOwnServerExpectedDownPublisher, createOwnServerExpectedStops } from './expectedDown';
import { createOwnServerDatabaseUsernameReaderForHost, hasOwnServerBackupDataOperands, isOwnServerBackupRunOperands,
    isOwnServerPreMigrationBackupOperands, resolveOwnServerDatabaseRestoreTargetForHost } from './backupDestination';
export { admitOwnServerDeploymentTargetLink } from './ownServerTargetAdmission';
import { executeOwnServerRollout, recordOwnServerCandidateCleanup, projectOwnServerCandidateCleanupFailure, OWN_SERVER_CANDIDATE_CLEANUP_STEP_ID } from './ownServerRollout';
import type { OwnServerDeploymentRequest, OwnServerDeploymentReviewRequest, OwnServerDeploymentRuntimeRequest, OwnServerDeploymentResult, OwnServerDeploymentReview,
    OwnServerDeploymentTargetForHost, OwnServerDeploymentTargetHostInput, OwnServerDeploymentMemberRequest,
    OwnServerDeploymentMemberReviewRequest, OwnServerDeploymentRuntimeAcquisition, OwnServerDeploymentReceipt,
    OwnServerRestoreRequestForHost, OwnServerRestoreResultForHost, OwnServerBackupRequestForHost } from './ownServerDeploymentTarget';

function refuse(reason: string | ActionExecuteFailure): never {
    const code = typeof reason === 'string' ? reason : reason.errorCode;
    throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: code, error: code }), { ...(typeof reason === 'string' ? undefined : { cause: reason }) });
}
const failure = projectDeploymentFailure;
/** Only `unknown` leaves the address in doubt; every other answer means it still points where it did. */
function refuseRouteSwitch({ kind, reason, details, failureCause }: Exclude<NativeComposeRouteSwitchResult, { kind: 'switched' }>): never {
    if (kind === 'unknown') return refuse('outcome_unknown');
    throw createActionExecuteFailureError({ ok: false, errorCode: reason, error: reason,
        ...(details === undefined ? {} : { details }), ...(failureCause ? { failureCause } : {}) });
}

type NativeRestorePreparation = Awaited<ReturnType<typeof prepareOwnServerNativeRestore>>;
type ProjectedRestorePreparation = Omit<NativeRestorePreparation, 'destination' | 'steps' | 'safetyBackup' | 'earlierCopies'>
    & Pick<Extract<OwnServerRestoreResultForHost, { kind: 'prepared' }>['prepared'], 'destination' | 'steps' | 'safetyBackup' | 'earlierCopies'>;

function projectRestorePreparationForHost(prepared: NativeRestorePreparation): ProjectedRestorePreparation {
    const { destination, steps, safetyBackup, earlierCopies, ...evidence } = prepared;
    const projectSafetyBackup = () => {
        if (!safetyBackup) return {};
        const { manifests, restoreCaptures, missingServices, ...backup } = safetyBackup;
        return { safetyBackup: { ...backup, manifests: [...manifests],
            ...(restoreCaptures ? { restoreCaptures: [...restoreCaptures] } : {}),
            ...(missingServices ? { missingServices: [...missingServices] } : {}) } };
    };
    return { ...evidence,
        destination: destination.adapter === 'volume-v1'
            ? { ...destination, writerServices: [...destination.writerServices], runningServices: [...destination.runningServices] }
            : destination.adapter === 'mysql-v1' || destination.adapter === 'managed-postgres-v1' ? destination
            : { ...destination, writerServices: [...destination.writerServices] },
        ...(steps ? { steps: [...steps] } : {}),
        ...(earlierCopies ? { earlierCopies: earlierCopies.map(({ name, restoredAt }) => ({ name, restoredAt })) } : {}),
        ...projectSafetyBackup() };
}

type NonMysqlRestorePreparation = Omit<ProjectedRestorePreparation, 'destination'> & {
    destination: Exclude<ProjectedRestorePreparation['destination'], { adapter: 'mysql-v1' }>;
};

type SameEnvironmentRestoreTarget =
    | Readonly<{ adapter: 'postgres-v1'; service: string; database: string }>
    | Readonly<{ adapter: 'mongo-v1'; service: string; database: string }>
    | Readonly<{ adapter: 'sqlite-v1'; service: string; path: string }>
    | Readonly<{ adapter: 'volume-v1'; service: string; volume: string }>;

function matchesSameEnvironmentRestoreDestination(
    selected: NonNullable<OwnServerRestoreRequestForHost['input']['destination']>,
    target: SameEnvironmentRestoreTarget,
): boolean {
    if (target.adapter === 'postgres-v1' || target.adapter === 'mongo-v1') {
        return selected.kind === 'database' && selected.service === target.service && selected.database === target.database;
    }
    if (target.adapter === 'sqlite-v1') {
        return selected.kind === 'database' && selected.service === target.service && selected.database === target.path;
    }
    return selected.kind === 'volume' && selected.service === target.service && selected.volume === target.volume;
}

/** Publishes private phase observations through the admitted receipt's existing CAS writer. */
export async function publishOwnServerDeploymentReceiptContentForHost(
    receipt: OwnServerDeploymentReceipt,
    content: OwnServerDeploymentReceipt['content'],
    context: ActionExecutorContext,
    writeTransition: OwnServerDeploymentTargetHostInput['writeTransition'],
): Promise<OwnServerDeploymentReceipt> {
    try {
        const written = await writeTransition({ environmentId: receipt.deployment.environmentId,
            deploymentId: receipt.deployment.id, receiptHeader: receipt.deployment,
            expectedRevision: receipt.deployment.revision, state: receipt.deployment.state, content, context });
        if (!written.ok) refuse(written);
        return { ...receipt, content, deployment: { ...receipt.deployment, revision: written.deploymentRevision } };
    } catch (error) {
        // A withdrawn observation must not interrupt the native owner's protected recovery.
        // Keep the caller's cancellation on the write; no detached publication is attempted.
        if (context.signal?.aborted) return receipt;
        throw error;
    }
}

const codeOf = (error: unknown) => error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'deployment_failed';
const failureCode = (error: unknown, aborted: boolean) => {
    const code = codeOf(error);
    return code === 'outcome_unknown' || isProjectNativeProcessUncertain(error) ? code : aborted ? 'cancelled' : code;
};
const backupFailureOutcome = (error: unknown, code = codeOf(error)): Parameters<ReturnType<typeof createBackupSettlementNotices>>[0]['outcome'] => {
    return code === 'outcome_unknown' || isProjectNativeProcessUncertain(error) ? 'outcome_unknown'
        : code === 'cancelled' ? 'cancelled' : 'failed';
};
async function settleCleanup(step: string, dispose: (() => unknown) | undefined): Promise<void> {
    if (!dispose) return;
    try {
        await dispose();
    } catch (error) {
        logger.warnLocalFile(
            '[Deployment] Native cleanup failed; temporary deployment credentials or staging files may remain on disk for manual removal',
            { step, failureCause: projectActionFailureCauseV1(error, 'deployment.cleanup') },
        );
    }
}

/** The sole own-server effect executor, called by the existing Action dependency. */
export function createOwnServerDeploymentExecutor(host: OwnServerDeploymentTargetHostInput): OwnServerDeploymentTargetForHost {
    const publishSettlementNotice = createDeploymentSettlementNotices(host);
    const publishBackupSettlementNotice = createBackupSettlementNotices(host);
    type RestoreNotice = Omit<Parameters<typeof publishBackupSettlementNotice>[0], 'check' | 'outcome'>;
    type RestoreExecutionResult = Exclude<OwnServerRestoreResultForHost, { evidence: unknown }>;
    const publishVerifiedRestoreRecovery = async (result: Readonly<{ verified: boolean }>, settlement: RestoreNotice) => {
        if (result.verified) await publishBackupSettlementNotice({ ...settlement, check: 'restore', outcome: 'succeeded' });
    };
    async function settleRestore<Result extends RestoreExecutionResult>(
        admitted: Omit<RestoreNotice, 'delivery'>,
        signal: AbortSignal,
        execute: (delivery: RestoreNotice['delivery']) => Promise<Result>,
    ): Promise<Result> {
        const delivery = await readEnvironmentAlertDeliveryForHost(host, admitted.environment.environment.id, signal);
        const settlement = { ...admitted, delivery };
        try {
            const result = await execute(delivery);
            if (result.kind === 'restored') {
                await publishVerifiedRestoreRecovery(result, settlement);
            } else if (result.kind !== 'prepared') {
                await publishBackupSettlementNotice({ ...settlement, check: 'restore',
                    outcome: backupFailureOutcome(result, result.kind === 'outcome_unknown' ? 'outcome_unknown' : result.code),
                    failureCode: result.code });
            }
            return result;
        } catch (error) {
            await publishBackupSettlementNotice({ ...settlement, check: 'restore', outcome: backupFailureOutcome(error), failureCode: codeOf(error) });
            throw error;
        }
    }
    const backupRunNotice = (environment: DeploymentEnvironmentDetailV1, targetLinkId: string,
        operationId: string, delivery: Awaited<ReturnType<typeof readEnvironmentAlertDeliveryForHost>>,
        retryTarget?: Parameters<ReturnType<typeof createBackupSettlementNotices>>[0]['retryTarget']): NonNullable<OwnServerNativeRestoreInput['onBackupSettled']> => (outcome, configRevision, failureCode, missingServices) =>
        publishBackupSettlementNotice({ environment, targetLinkId, operationId, configRevision, check: 'run', outcome, delivery, retryTarget, failureCode, missingServices });
    const observeServices = (input: Readonly<{
        environment: DeploymentEnvironmentDetailV1;
        receipt: OwnServerDeploymentReceipt;
        deploymentId: string;
        runtime: OwnServerDeploymentRuntimeAcquisition;
        homeServerIdentityId: string;
        handles: NonNullable<Parameters<typeof attachDeploymentServiceHealthNotices>[0]['nativeWorkload']>['handles'];
        installationId: string;
    }>) => attachDeploymentServiceHealthNotices({ credentials: host.credentials,
        serverId: host.serverId, serverHttpBaseUrl: host.serverHttpBaseUrl, machineId: host.machineId,
        homeServerIdentityId: input.homeServerIdentityId,
        environment: input.environment, handles: input.handles, recoveryReceipt: input.receipt,
        serviceRows: input.runtime.projectManagedServices.machineServiceRows,
        readHealthAlertSource: input.runtime.readHealthAlertSource,
        readEnvironment: signal => host.readEnvironment({ environmentId: input.environment.environment.id, context: { signal } }),
        nativeWorkload: { installationId: input.installationId, handles: input.handles,
            rows: input.runtime.projectManagedServices.machineServiceRows,
            ...(input.runtime.currentDomainEdgeObservation ? { edge: input.runtime.currentDomainEdgeObservation } : {}),
            async *receipts(environment, signal) {
                const context = { signal };
                if (host.readBuildHistory) yield* host.readBuildHistory({ environmentId: environment.environment.id,
                    targetLinkId: environment.environment.runtimeTargetLinkId!, environment, context });
                else yield await host.readReceipt({ environmentId: environment.environment.id,
                    deploymentId: input.deploymentId, context });
            },
        },
    });
    const sourceRetention = createOwnServerSourceRetention(host);
    const retain: OwnServerDeploymentTargetForHost['retain'] = async input => {
        try { return await sourceRetention.retain(input); }
        catch (error) { return failure(failureCode(error, input.request.context.signal?.aborted === true), error); }
    };
    type EnvironmentRequest = Readonly<{ input: { serverId: string; environmentId: string;
        targetLinkId: string; expectedTargetLinkRevision?: number }; context: ActionExecutorContext;
        targetLinkScope?: 'selected' }>;
    async function readEnvironmentSnapshot(request: EnvironmentRequest, revision: number | undefined,
        observedEnvironment?: DeploymentEnvironmentDetailV1) {
        const signal = host.signal && request.context.signal ? AbortSignal.any([host.signal, request.context.signal])
            : host.signal ?? request.context.signal ?? new AbortController().signal;
        signal.throwIfAborted();
        if (request.input.serverId !== host.serverId) refuse('target_mismatch');
        const environment = requireOpenedDeploymentEnvironmentForHost(
            observedEnvironment ?? await host.readEnvironment({ environmentId: request.input.environmentId,
                ...(request.targetLinkScope ? { targetLinkId: request.input.targetLinkId, targetLinkScope: request.targetLinkScope } : {}),
                context: request.context }),
        );
        signal.throwIfAborted();
        const link = environment.targetLinks.find(item => item.targetLink.id === request.input.targetLinkId)?.targetLink;
        if (!link || revision !== undefined && (environment.environment.revision !== revision
            || request.input.expectedTargetLinkRevision !== undefined && link.revision !== request.input.expectedTargetLinkRevision)) {
            const conflict = failure('deployment_conflict', new Error('deployment_conflict'));
            // An explicit reviewed revision is checked before native preparation/dispatch.
            // Execution reads omit it, so they cannot prove that no effect started.
            refuse(revision === undefined ? conflict : { ...conflict, effectAttempted: false,
                details: { serverId: host.serverId, environmentId: request.input.environmentId,
                    targetLinkId: request.input.targetLinkId, requiredFact: 'currentEnvironmentRevision',
                    currentEnvironmentRevision: environment.environment.revision,
                    remedy: 'Review again against the current Environment revision before approving the deployment.' } });
        }
        return { environment, link, signal };
    }
    async function readEnvironment(request: EnvironmentRequest, revision: number | undefined,
        capturedControllerMachineId?: string, observedEnvironment?: DeploymentEnvironmentDetailV1) {
        const snapshot = await readEnvironmentSnapshot(request, revision, observedEnvironment);
        admitOwnServerDeploymentTargetLink(snapshot.link, host.machineId,
            host.dispatchMember ? capturedControllerMachineId ?? snapshot.environment.environment.controllerMachineId : undefined);
        return snapshot;
    }

    async function read(request: OwnServerDeploymentRequest, phase: OwnServerDeploymentMemberRequest['phase'] = 'activate',
        admitted?: Partial<Readonly<{ environment: DeploymentEnvironmentDetailV1 | Promise<DeploymentEnvironmentDetailV1>;
            receipt: OwnServerDeploymentReceipt; servingReceipt: OwnServerDeploymentReceipt | null }>>) {
        request.context.signal?.throwIfAborted();
        host.signal?.throwIfAborted();
        const startServingRead = (env: DeploymentEnvironmentDetailV1): Promise<
            | Readonly<{ ok: true; value: OwnServerDeploymentReceipt | null }>
            | Readonly<{ ok: false; error: unknown }>
        > => {
            if (request.input.serverId !== host.serverId) return Promise.resolve({ ok: true as const, value: null });
            const activeDeploymentId = env.targetLinks.find(
                item => item.targetLink.id === request.input.targetLinkId,
            )?.targetLink.activeDeploymentId;
            if (!activeDeploymentId) return Promise.resolve({ ok: true as const, value: null });
            return host.readReceipt({ environmentId: request.input.environmentId,
                deploymentId: activeDeploymentId, context: request.context })
                .then(value => ({ ok: true as const, value }), error => ({ ok: false as const, error }));
        };
        const environmentInput = admitted?.environment ?? host.readEnvironment({ environmentId: request.input.environmentId, context: request.context });
        const environmentPromise = Promise.resolve(environmentInput);
        const receiptPromise = admitted?.receipt !== undefined
            ? Promise.resolve(admitted.receipt)
            : host.readReceipt({ environmentId: request.input.environmentId,
                deploymentId: request.receipt.deploymentId, context: request.context });
        const servingReceiptPromise = admitted?.servingReceipt !== undefined
            ? Promise.resolve({ ok: true as const, value: admitted.servingReceipt })
            : phase !== 'activate'
                ? Promise.resolve({ ok: true as const, value: null })
                : !(environmentInput instanceof Promise)
                    ? startServingRead(environmentInput)
                    : environmentPromise.then(startServingRead, () => ({ ok: true as const, value: null }));
        const [environment, receipt] = await Promise.all([environmentPromise, receiptPromise]);
        const snapshot = await readEnvironmentSnapshot(request, undefined, environment);
        snapshot.signal.throwIfAborted();
        // The admitted server reader binds receipt/header/slot identity. This
        // owner still validates the decrypted plan and derives local operation
        // custody before native work; it does not repeat that server verdict.
        if (!host.dispatchMember && (receipt.content.machines.length !== 1
            || receipt.content.machines[0] !== host.machineId || receipt.content.buildMachineId !== host.machineId)) refuse('unsupported');
        if (request.context.operationAcceptance?.operationId !== receipt.deployment.actionOperationId) refuse('operation_unavailable');
        const servingOutcome = await servingReceiptPromise;
        if (!servingOutcome.ok) throw servingOutcome.error;
        const servingReceipt = servingOutcome.value;
        const retainedSourceIntent = selectOwnServerRetainedServingSource({ actionId: request.actionId,
            environmentId: request.input.environmentId, link: snapshot.link, sourceIntent: receipt.content.sourceIntent, servingReceipt });
        if (phase === 'activate' && request.actionId !== 'deployments.rollback' && !retainedSourceIntent
            && !usesCapturedPromotionSource(request.actionId, snapshot.environment.environment.protection)) {
            admitOwnServerDeploymentSource(snapshot.environment, receipt.content.sourceIntent);
        }
        const approved = receipt.content.ownServer?.approvedInputBasis;
        if (phase === 'activate' && approved && (!isDeepStrictEqual(approved.bindings, snapshot.environment.content.bindings)
            || !isDeepStrictEqual(approved.ownServer, snapshot.environment.content.ownServer))) refuse('deployment_conflict');
        // Placement is the admitted receipt's immutable plan. The current link
        // owns serving pointers, while edits to its next placement affect the
        // next admission rather than this finite deployment.
        const admittedMembers = new Map(approved?.members.map(member => [member.machineId, member]));
        const currentMembers = new Map(snapshot.link.members.map(member => [member.machineId, member]));
        const link = approved ? { ...snapshot.link, revision: approved.targetLinkRevision, machines: receipt.content.machines,
            members: receipt.content.machines.map(machineId => {
                const member = admittedMembers.get(machineId);
                if (!member) refuse('invalid_parameters');
                const current = currentMembers.get(machineId);
                // Route enrollment is lifecycle metadata of this exact
                // installation, independent of the admitted placement list.
                const state = current?.installationId === member.installationId ? current.state : 'active' as const;
                return { ...member, state };
            }) } : snapshot.link;
        return { ...snapshot, link, retainedSourceIntent, servingReceipt,
            admittedEnvironment: snapshot.environment, currentLinkRevision: snapshot.link.revision,
            environment: { ...snapshot.environment, targetLinks: snapshot.environment.targetLinks.map(item =>
                item.targetLink.id === link.id ? { ...item, targetLink: link } : item) },
            receipt, content: receipt.content, deployment: receipt.deployment };
    }

    type Snapshot = Awaited<ReturnType<typeof readEnvironment>> & Readonly<{ content: OwnServerDeploymentReceipt['content'];
        deployment?: OwnServerDeploymentReceipt['deployment']; servingReceipt?: OwnServerDeploymentReceipt | null;
        retainedRollbackReceipt?: OwnServerDeploymentReceipt;
        retainedSourceIntent?: OwnServerDeploymentReceipt['content']['sourceIntent'] | null }>;
    type StageOutput = Awaited<ReturnType<typeof openOwnServerDeploymentStageLog>>;
    async function openMemberStageOutput(request: OwnServerDeploymentRequest, receipt: OwnServerDeploymentReceipt,
        runtime: OwnServerDeploymentRuntimeAcquisition, onProvenance: NonNullable<Parameters<typeof openOwnServerDeploymentStageLog>[0]['onProvenance']>) {
        if (!receipt.content.ownServer) refuse('invalid_parameters');
        const expected = receipt.content.ownServer.stageLogs?.find(log => log.machineId === host.machineId);
        const output = await openOwnServerDeploymentStageLog({ deploymentRoot: runtime.source.deploymentRoot,
            environmentInstanceId: runtime.source.environmentInstanceId, deploymentId: receipt.deployment.id,
            machineId: host.machineId, installationId: runtime.source.installationId, expected, onProvenance });
        try {
            if (expected) return { output, receipt };
            const content = DeploymentOwnServerContentV1Schema.parse(captureOwnServerDeploymentStageLog(receipt.content, output));
            const written = await host.writeTransition({ environmentId: receipt.deployment.environmentId,
                deploymentId: receipt.deployment.id, receiptHeader: receipt.deployment, expectedRevision: receipt.deployment.revision, state: 'running',
                content, context: request.context });
            if (!written.ok) refuse(written);
            // Home's successful CAS is authoritative. Artifact versions remain
            // Home-owned; this invocation needs only its new receipt revision.
            return { output, receipt: { ...receipt, content,
                deployment: { ...receipt.deployment, revision: written.deploymentRevision } } };
        } catch (error) { await output.close(); throw error; }
    }
    async function prepare(request: OwnServerDeploymentRuntimeRequest, snapshot: Snapshot,
        captureOutput?: (runtime: OwnServerDeploymentRuntimeAcquisition) => Promise<StageOutput>) {
        const { environment, content, link, signal } = snapshot;
        const nativeOrigin = environment.targetLinks.find(row => row.targetLink.id === link.id)?.content?.nativeOrigin;
        if (nativeOrigin?.capture && !link.members.some(member => member.installationId === nativeOrigin.capture!.installationId)) refuse('target_mismatch');
        const sourceIntent = content.sourceIntent;
        let retainedSourceIntent = snapshot.retainedSourceIntent ?? selectOwnServerRetainedServingSource({
            actionId: request.actionId, environmentId: environment.environment.id, link, sourceIntent,
            servingReceipt: snapshot.servingReceipt });
        let rollbackReceipt: OwnServerDeploymentReceipt | undefined;
        let retainedFolderSource: Readonly<{ environmentId: string; sources: NonNullable<NonNullable<OwnServerDeploymentReceipt['content']['ownServer']>['sources']> }> | undefined;
        const retainFolder = (receipt: OwnServerDeploymentReceipt) => {
            if (sourceIntent.kind === 'folder') retainedFolderSource = {
                environmentId: receipt.deployment.environmentId, sources: receipt.content.ownServer?.sources ?? [],
            };
        };
        let imageTargetLinkId = link.id;
        if (request.materialization.kind === 'restoration') {
            const retained = snapshot.servingReceipt?.deployment.id === request.materialization.sourceDeploymentId
                ? snapshot.servingReceipt : await host.readReceipt({ environmentId: environment.environment.id,
                    deploymentId: request.materialization.sourceDeploymentId, context: request.context });
            if (!isDeepStrictEqual(retained.content.sourceIntent, sourceIntent)
                || !isDeepStrictEqual(retained.content.images, content.images)) refuse('target_mismatch');
            retainFolder(retained);
            imageTargetLinkId = retained.deployment.targetLinkId;
        } else if (request.actionId === 'deployments.rollback') {
            if (!('deploymentId' in request.input)) refuse('invalid_parameters');
            const retained = snapshot.retainedRollbackReceipt ?? (snapshot.servingReceipt?.deployment.id === request.input.deploymentId
                ? snapshot.servingReceipt : await host.readReceipt({ environmentId: environment.environment.id,
                    deploymentId: request.input.deploymentId, context: request.context }));
            signal.throwIfAborted();
            if (retained.deployment.id !== request.input.deploymentId
                || retained.deployment.environmentId !== environment.environment.id
                || !isDeepStrictEqual(retained.content.sourceIntent, sourceIntent)
                || !isDeepStrictEqual(retained.content.images, content.images)) refuse('target_mismatch');
            retainFolder(retained);
            rollbackReceipt = retained;
        } else if (request.actionId === 'deployments.promote') {
            if (!('sourceDeploymentId' in request.input)
                || (request.input.artifact !== 'image' && request.input.artifact !== 'rebuild')) refuse('unsupported');
            const retained = await host.readReceipt({ environmentId: request.input.sourceEnvironmentId,
                deploymentId: request.input.sourceDeploymentId, context: request.context });
            if (retained.deployment.id !== request.input.sourceDeploymentId
                || retained.deployment.environmentId !== request.input.sourceEnvironmentId
                || (request.input.artifact === 'image' && !isDeepStrictEqual(retained.content.images, content.images))) refuse('target_mismatch');
            if (usesCapturedPromotionSource(request.actionId, environment.environment.protection)) {
                if (!isDeepStrictEqual(retained.content.sourceIntent, sourceIntent)) refuse('target_mismatch');
                retainedSourceIntent = sourceIntent;
                retainFolder(retained);
            } else if (!retainedSourceIntent) admitOwnServerDeploymentSource(environment, sourceIntent);
        } else if (request.actionId === 'deployments.deploy' && sourceIntent.kind === 'stored' && !retainedSourceIntent) {
            admitOwnServerDeploymentSource(environment, sourceIntent);
        }
        const compose = sourceIntent.kind === 'stored' ? { path: 'compose.yaml', ...sourceIntent } : sourceIntent.compose;
        const railpack = sourceIntent.kind === 'repository' ? sourceIntent.railpack : undefined;
        const materializationId = request.materialization.kind === 'review' ? request.materialization.contentArtifactId
            : request.materialization.kind === 'restoration' ? request.materialization.sourceDeploymentId : request.materialization.deploymentId;
        const runtime = await host.runtime.acquire(request, { environment, content, readReferenceEnvironment: host.readEnvironment,
            readTelemetryCollectorDomain: host.readTelemetryCollectorDomain,
            readPreviewDomain: host.readPreviewDomain,
            ...(retainedSourceIntent ? { retainedSourceIntent } : {}),
            ...(retainedFolderSource ? { retainedFolderSource } : {}),
            ...(snapshot.deployment ? { deployment: snapshot.deployment } : {}) });
        let stageOutput: StageOutput | undefined;
        try {
            const assertCurrent = async () => {
                signal.throwIfAborted();
                await runtime.assertCurrent();
                signal.throwIfAborted();
            };
            await assertCurrent();
            const expectedIdentity = await resolveOwnServerDeploymentIdentityForHost({
                happierHomeDir: cliConfiguration.happyHomeDir, serverId: host.serverId, environmentId: environment.environment.id });
            if (runtime.source.environmentId !== environment.environment.id || runtime.source.environmentInstanceId
                !== expectedIdentity.environmentInstanceId
                || runtime.source.deploymentId !== materializationId || runtime.source.machineId !== host.machineId
                || !matchesDeploymentSourceIntentForHost(runtime.source, sourceIntent)
                || !link.members.some(member => member.machineId === host.machineId && member.installationId === runtime.source.installationId)) refuse('target_mismatch');
            stageOutput = await captureOutput?.(runtime);
            const sourceOutput = stageOutput;
            const retainedRestoration = runtime.source.restorationForDeploymentId && !runtime.source.maintenanceOperationId
                ? content.ownServer?.sources?.find(value => value.role === 'runtime' && value.machineId === host.machineId
                    && value.installationId === runtime.source.installationId && value.deploymentId === runtime.source.deploymentId
                    && value.restorationForDeploymentId === runtime.source.restorationForDeploymentId) : undefined;
            const sourcePort = createDeploymentSourceMaterializationPort({ admit: async () => ({ ...runtime.source,
                ...(retainedRestoration ? { retainedRestoration } : {}),
                ...(stageOutput && request.materialization.kind === 'deployment' ? { operationLog: true } : {}),
                assertCurrent: runtime.assertSourceCurrent }),
                ...(sourceOutput ? { onProgress: phase => recordDeploymentSourceProgress(sourceOutput, request.context, phase) } : {}),
            });
            const source = await sourcePort.materialize({ environmentId: environment.environment.id, deploymentId: materializationId }, { signal });
            const custody = createDeploymentPhaseGrantCustodyForHost({ machineId: host.machineId,
                installationId: source.installationId, installationXWingSeed: runtime.secrets.installationXWingSeed });
            try {
                const manifest = (await readProjectManifest({ root: source.rootPath })).document;
                if (manifest && manifest.status !== 'valid') refuse('deployment_invalid');
                let secretMaterial: Awaited<ReturnType<typeof prepareEnvironmentSecretBindingsForLaunch>> | undefined;
                let deliveredTelemetry: { telemetryMachineId: string; telemetryTokenHash: string } | undefined;
                let telemetrySampling: DeploymentMachineResultV1['telemetrySampling'];
                const envPort = createDeploymentExecEnvPortForHost({ source, phase: 'runtime', signal,
                    isCurrent: () => !signal.aborted,
                    prepare: async ({ phase }: Readonly<{ phase: 'build' | 'runtime' }>) => secretMaterial = await prepareEnvironmentSecretBindingsForLaunch({ ...runtime.secrets,
                        environmentId: environment.environment.id, machineId: host.machineId, installationId: source.installationId,
                        phase, requirements: manifest?.status === 'valid' ? manifest.manifest.environmentVariables : [],
                        bindings: environment.content.bindings, railpack: railpack !== undefined, assertCurrent }, custody),
                });
                const referenceAddresses: NonNullable<NonNullable<OwnServerDeploymentReceipt['content']['ownServer']>['referenceAddresses']> = [];
                const project = createNativeComposeLifecycle({ kind: 'environmentProject', exec: runtime.exec, envPort, source,
                    ...(railpack === undefined ? {} : { railpack, railpackBuilds: content.ownServer?.railpackBuilds,
                        railpackRuntimeVariableNames: selectEnvironmentVariableBindingsForPhaseV1(
                            environment.content.bindings, 'runtime', { railpack: true }).map(binding => binding.name) }),
                    onTelemetryProjection: facts => {
                        telemetrySampling = facts.flatMap(({ service, samplingProvenance, usesOwnCollector, declaredEnvironmentNames }) => {
                            const declaresNoOtlpKeys = declaredEnvironmentNames !== undefined
                                && !usesOwnTelemetryCollectorV1(declaredEnvironmentNames)
                                && !TELEMETRY_EXPORT_ENVIRONMENT_KEYS_V1.some(name => declaredEnvironmentNames.has(name));
                            return samplingProvenance || usesOwnCollector || declaresNoOtlpKeys ? [{
                                service,
                                ...(samplingProvenance ? { provenance: samplingProvenance } : {}),
                                ...(usesOwnCollector ? { collectorOrigin: 'appOwned' as const } : {}),
                                ...(declaresNoOtlpKeys ? { declaresNoOtlpKeys: true as const } : {}),
                            }] : [];
                        });
                        const telemetryTokenHash = secretMaterial?.telemetryTokenHash;
                        const telemetryMachineId = environment.environment.telemetryMachineId;
                        deliveredTelemetry = facts.some(fact => fact.receivesTelemetry) && telemetryMachineId && telemetryTokenHash
                            ? { telemetryMachineId, telemetryTokenHash } : undefined;
                    },
                    ...(runtime.prepareReferenceContainerNetwork ? { prepareReferenceContainerNetwork: runtime.prepareReferenceContainerNetwork } : {}),
                    onReferenceAddresses: addresses => {
                        for (const address of addresses) {
                            const previous = referenceAddresses.findIndex(value => value.machineId === address.machineId
                                && value.installationId === address.installationId && value.phase === address.phase && value.name === address.name);
                            if (previous < 0) referenceAddresses.push(address);
                            else referenceAddresses[previous] = address;
                        }
                    },
                    files: [compose.path], profiles: compose.profiles, services: content.services ?? compose.services, sourceKind: sourceIntent.kind,
                    ...readOwnServerAdoptedComposeIdentity(nativeOrigin, runtime.source.installationId),
                    // Review a new deployment's current policy. Execution and
                    // restoration consume only their exact captured receipt;
                    // an old absent policy never borrows today's template.
                    health: request.materialization.kind === 'review' && request.actionId !== 'deployments.rollback'
                        ? environment.content.template?.health : content.ownServer?.approvedInputBasis.health,
                    images: content.images, io: runtime.nativeIo, settleNative: runtime.settleNative,
                    ...(sourceOutput ? { stageOutput: {
                        appendRedacted: sourceOutput.appendRedacted,
                        assertWritten: sourceOutput.assertWritten,
                        beginFailureCleanup: () => sourceOutput.beginStep({ stepId: OWN_SERVER_CANDIDATE_CLEANUP_STEP_ID }),
                    } } : {}),
                    storage: { runtimeMachineCount: link.machines.length,
                        namedVolumes: [...(request.materialization.kind !== 'restoration'
                            ? snapshot.servingReceipt?.content.ownServer?.sources ?? [] : []), ...(content.ownServer?.sources ?? [])]
                            .filter(value => value.role === 'runtime'
                            && value.machineId === host.machineId && value.installationId === source.installationId)
                            .flatMap(value => value.namedVolumes ?? []),
                        ...(isOwnServerPreviewDataEnvironment(environment.environment) ? { previewDataVolumes: environment.content.template?.volumes
                            ?.filter(volume => volume.persistent && environment.content.template?.data?.some(data => data.engine === 'postgres'
                                && data.service === volume.service)) ?? [] } : {}),
                        sharedData: {
                            environmentRoot: join(runtime.source.deploymentRoot, source.environmentInstanceId),
                            bindings: content.ownServer?.sources?.filter(value => value.role === 'runtime'
                                && value.machineId === host.machineId && value.installationId === source.installationId)
                                .flatMap(value => value.sharedBinds),
                            readSourceCustody: createOwnServerSourceCustodyReader({
                                deploymentRoot: runtime.source.deploymentRoot, environmentInstanceId: source.environmentInstanceId,
                                environmentId: environment.environment.id,
                                machineId: host.machineId, installationId: source.installationId, assertCurrent,
                                ...(request.materialization.kind === 'review' ? { readIncumbentReceipt: async (
                                    nativeIncumbentSource: NonNullable<DeploymentChildExecutionProofV1['nativeIncumbentSource']>,
                                ) => {
                                    await assertCurrent();
                                    return host.readReceipt({ environmentId: environment.environment.id,
                                        deploymentId: nativeIncumbentSource.restorationForDeploymentId ?? nativeIncumbentSource.sourceDeploymentId,
                                        nativeIncumbentSource, context: request.context });
                                } } : {}),
                                history: request.materialization.kind === 'review' ? (async function* () {
                                    if (rollbackReceipt) yield rollbackReceipt;
                                    if (snapshot.servingReceipt && snapshot.servingReceipt.deployment.id !== rollbackReceipt?.deployment.id) {
                                        yield snapshot.servingReceipt;
                                    }
                                })() : host.readBuildHistory?.({ environmentId: environment.environment.id,
                                    targetLinkId: link.id, environment, context: request.context }) ?? (async function* () {})(),
                            }),
                        } },
                    imageAcquisition: createOwnServerNativeImageAcquisition({ runtime, source, environment: environment.content,
                        imageArchives: content.ownServer?.imageArchives,
                        targetLinkId: imageTargetLinkId, operation: request.actionId === 'deployments.rollback'
                            || request.materialization.kind === 'restoration' ? 'rollback' : 'deploy',
                        signal, assertCurrent }) });
                return { runtime, source, project, assertCurrent, stageOutput, referenceAddresses,
                    async releaseRuntime() { custody.dispose(); await runtime.release(); },
                    get deliveredTelemetry() { return deliveredTelemetry; },
                    get telemetrySampling() { return telemetrySampling; },
                    homeServerIdentityId: expectedIdentity.homeServerIdentityId };
            } catch (error) {
                custody.dispose();
                await settleCleanup('Deployment prepare source abort', () => source.abort());
                throw error;
            }
        } catch (error) {
            await settleCleanup('Deployment prepare runtime release', () => runtime.release());
            await settleCleanup('Deployment prepare stage output close', () => stageOutput?.close());
            throw error;
        }
    }

    /** Rollback and standalone restore borrow the same serving generation and
     * P42 factory. Neither path materializes the failed candidate as the DB host. */
    async function withNativeRestoreRuntime<T>(input: Readonly<{
        request: OwnServerDeploymentRuntimeRequest; snapshot: Snapshot;
        generation: OwnServerDeploymentReceipt; installationId: string;
        copySource?: Readonly<{ environment: OpenedDeploymentEnvironmentDetailV1; targetLinkId: string; receipt: OwnServerDeploymentReceipt }>;
        operationKind?: OwnServerBackupRequestForHost['actionId'] | 'deployments.backups.restore';
        operationId?: string;
        backupDelivery?: Awaited<ReturnType<typeof readEnvironmentAlertDeliveryForHost>>;
        context?: MachineNativeEffectContext; onStopPending?: () => void;
        onIncumbentServicesChanged?(services: readonly string[]): Promise<void>;
        onWriterRestartFailed?(services: readonly string[]): void;
    }>, effect: (native: Readonly<{
        native: Omit<OwnServerNativeRestoreRecoveryInput, 'onStopPending' | 'operationProgress'>;
        createInput(capture: Pick<DeploymentRestoreResolvedCaptureV1, 'configuration' | 'repository'>): Promise<OwnServerNativeRestoreInput>;
        createUploadInput(upload: NonNullable<OwnServerRestoreRequestForHost['upload']>, destination: Parameters<typeof prepareOwnServerNativeRestore>[1]['destination']): Promise<OwnServerNativeUploadRestoreInput>;
        runtime: OwnServerDeploymentRuntimeAcquisition;
        readActivation(): DeploymentRestoreActivationReferenceV1;
        recordActivation(): Promise<void>;
        createBackupInput(operands: Pick<OwnServerNativeRestoreInput, 'execEnv' | 'readAccess'>,
            preparedRuntimeImage?: ReturnType<NativeComposeEnvironmentProject['prepareResticRuntime']>): Promise<OwnServerNativeRestoreInput>;
        prepareResticRuntime(): ReturnType<NativeComposeEnvironmentProject['prepareResticRuntime']>;
    }>) => Promise<T>): Promise<T> {
        const generationBasis = input.generation.content.ownServer?.approvedInputBasis;
        if (!generationBasis) refuse('deployment_generation_required');
        const environment = { ...input.snapshot.environment, content: { ...input.snapshot.environment.content,
            bindings: input.operationKind
                ? [...generationBasis.bindings.filter(binding => binding.purpose !== 'backupDestination'),
                    ...input.snapshot.environment.content.bindings.filter(binding => binding.purpose === 'backupDestination')]
                : generationBasis.bindings,
            ownServer: generationBasis.ownServer } };
        const recovery = await prepare(input.request, { ...input.snapshot, environment,
            content: input.generation.content, servingReceipt: input.generation });
        const project = generationBasis.ownServer?.rollout === 'startFirst'
            ? recovery.project.createStartFirstCandidate() : recovery.project;
        let activation: NativeComposeActivatedProject | undefined;
        let generation = input.generation;
        let copySecrets: Awaited<ReturnType<NonNullable<OwnServerDeploymentRuntimeAcquisition['acquireCopySourceSecrets']>>> | undefined;
        try {
            const render = await project.render({ signal: input.context?.operation.signal ?? input.snapshot.signal });
            const run = async (context: MachineNativeEffectContext) => {
                const observed = await project.observeActivated({ render, signal: context.operation.signal, purpose: 'retire' });
                if (observed.kind !== 'active') refuse(observed.kind === 'unknown' ? 'outcome_unknown' : 'deployment_generation_required');
                const currentActivation = activation = observed.activation;
                const markExpectedStops = createOwnServerExpectedStops({ owner: recovery.runtime.projectManagedServices,
                    homeServerIdentityId: recovery.homeServerIdentityId, machineId: host.machineId,
                    environmentId: input.generation.deployment.environmentId });
                const publishExpectedDown = input.operationKind === 'deployments.backups.run'
                    ? createOwnServerExpectedDownPublisher({ serverId: host.serverId,
                        environmentId: input.generation.deployment.environmentId, targetLinkId: input.generation.deployment.targetLinkId,
                        deploymentId: input.generation.deployment.id, machineId: host.machineId, installationId: input.installationId,
                        environmentInstanceId: recovery.runtime.source.environmentInstanceId, operation: 'backup', context: input.request.context,
                        readDomains: affectedServices => host.readExpectedDownDomains?.({ environmentId: input.generation.deployment.environmentId,
                            targetLinkId: input.generation.deployment.targetLinkId, affectedServices, context: input.request.context }) ?? Promise.resolve(null) })
                    : undefined;
                const onExpectedDownServicesChanged = async (services: readonly string[]) => {
                    await markExpectedStops(services);
                    await publishExpectedDown?.(services);
                };
                const native = { project, render, activation: currentActivation, context, io: recovery.runtime.nativeIo, onExpectedDownServicesChanged,
                    images: input.generation.content.images,
                    retainSource: () => recovery.source.commit(),
                    onBackupSettled: input.backupDelivery ? backupRunNotice(input.snapshot.environment, input.snapshot.link.id,
                        context.operation.operationId, input.backupDelivery, { serverId: host.serverId,
                            environmentId: input.generation.deployment.environmentId, targetLinkId: input.snapshot.link.id,
                            deploymentId: input.generation.deployment.id, machineId: host.machineId, installationId: input.installationId }) : undefined,
                    async onNamedVolumeBindingsChanged(...[namedVolumes, activated]:
                        Parameters<NonNullable<OwnServerNativeRestoreInput['onNamedVolumeBindingsChanged']>>) {
                        const source = await captureOwnServerDeploymentSource({ source: recovery.source,
                            admission: recovery.runtime.source, sharedBinds: render.sharedData?.bindings, namedVolumes });
                        generation = await publishOwnServerDeploymentReceiptContentForHost(generation,
                            { ...generation.content, ownServer: { ...generation.content.ownServer, approvedInputBasis: generationBasis,
                                sources: replaceOwnServerDeploymentSource(generation.content.ownServer?.sources, source) } },
                            input.request.context, host.writeTransition);
                        const handles = await produceEnvironmentProjectServices({ owner: recovery.runtime.projectManagedServices,
                            serverId: recovery.homeServerIdentityId, release: recovery.source, specIdentity: generation.deployment.id,
                            appliedServiceExports: generationBasis.ownServer?.serviceExports,
                            signal: input.snapshot.signal, isCurrent: () => activated.project.isCurrent(),
                            nativeEffects: { keys: activated.render.keys, settleNative: project.settleNative },
                            io: recovery.runtime.nativeIo, project: activated.project });
                        recovery.runtime.retainServiceReferences?.(handles, activated.render.keys);
                        observeServices({ environment, receipt: generation, deploymentId: generation.deployment.id, runtime: recovery.runtime,
                            homeServerIdentityId: recovery.homeServerIdentityId, handles, installationId: input.installationId });
                    },
                    readDatabaseUsername: createOwnServerDatabaseUsernameReaderForHost({ data: environment.content.template?.data,
                        preparation: { ...recovery.runtime.secrets, environmentId: environment.environment.id,
                            machineId: host.machineId, installationId: input.installationId,
                            bindings: environment.content.bindings, assertCurrent: recovery.assertCurrent } }),
                    onIncumbentServicesChanged: input.onIncumbentServicesChanged,
                    onWriterRestartFailed: input.onWriterRestartFailed };
                const createInput = async (capture: Pick<DeploymentRestoreResolvedCaptureV1, 'configuration' | 'repository'>): Promise<OwnServerNativeRestoreInput> => {
                    if (!recovery.runtime.openBackupDestination) refuse('unsupported_action');
                    const opened = await recovery.runtime.openBackupDestination!(capture.configuration);
                    const identities = new Set(capture.configuration.credentialBindings.map(environmentSecretBindingIdentityV1));
                    const credentialEnvironment = input.copySource?.environment ?? input.snapshot.environment;
                    if (input.copySource) {
                        if (!recovery.runtime.acquireCopySourceSecrets) refuse('unsupported_action');
                        copySecrets = await recovery.runtime.acquireCopySourceSecrets!({
                            environmentId: input.copySource.environment.environment.id, environment: input.copySource.environment,
                            targetLinkId: input.copySource.targetLinkId,
                            deploymentId: input.copySource.receipt.deployment.id,
                            actionOperationId: input.copySource.receipt.deployment.actionOperationId });
                    }
                    const credentials = createDeploymentBackupEnvironmentForHost({ ...opened, ...capture.repository,
                        backupVaultCredentials: opened.backupVaultCredentials,
                        signal: context.operation.signal!, isCurrent: () => currentActivation.isCurrent(), preparation: {
                            ...recovery.runtime.secrets, ...(copySecrets ? { grants: copySecrets.grants } : {}),
                            environmentId: credentialEnvironment.environment.id,
                            machineId: host.machineId, installationId: input.installationId,
                            bindings: credentialEnvironment.content.bindings,
                            backupDestinationUses: credentialEnvironment.content.bindings.filter((binding): binding is Extract<typeof binding, { purpose: 'backupDestination' }> => binding.purpose === 'backupDestination'
                                && identities.has(environmentSecretBindingIdentityV1(binding))), assertCurrent: recovery.assertCurrent } });
                    return { ...native, ...credentials, runtimeImage: await project.prepareResticRuntime({ render, context }),
                        operationProgress: input.request.context.operationProgress,
                        onStopPending: () => input.onStopPending?.() };
                };
                return effect({ native, createInput, runtime: recovery.runtime,
                    readActivation: () => ({ deploymentId: generation.deployment.id, revision: generation.deployment.revision }),
                    async recordActivation() {
                        generation = await publishOwnServerDeploymentReceiptContentForHost(generation,
                            generation.content, input.request.context, host.writeTransition);
                    },
                    async createUploadInput(upload, destination) { return { ...native, upload,
                        ...(destination.adapter !== 'postgres-v1' ? { runtimeImage: await project.prepareResticRuntime({ render, context }) } : {}), operationProgress: input.request.context.operationProgress,
                        onStopPending: () => input.onStopPending?.() }; },
                    prepareResticRuntime: () => project.prepareResticRuntime({ render, context }),
                    async createBackupInput(operands, preparedRuntimeImage) {
                        return { ...native, ...operands, runtimeImage: await (preparedRuntimeImage ?? project.prepareResticRuntime({ render, context })),
                            operationProgress: input.request.context.operationProgress,
                            onStopPending: () => input.onStopPending?.() };
                    } })
                    // A stop still marked here never came back through this work: it counts as an outage again.
                    .finally(() => settleCleanup('Expected service stops end', () => markExpectedStops([])));
            };
            if (input.context) return await run(input.context);
            const operationId = input.operationId ?? input.request.context.operationAcceptance?.operationId;
            if (!operationId) refuse('operation_unavailable');
            const keys = resolveNativeBackupProjectKeys(input.operationKind, render.keys);
            return await machineNativeEffectAdmission.run({ operation: { operationId, kind: input.operationKind ?? 'deployments.backups.restore',
                signal: input.snapshot.signal }, keys, settleNative: project.settleNative }, run);
        } finally {
            await settleCleanup('Restore copy-source secret release', () => copySecrets?.release?.());
            await settleCleanup('Restore activation dispose', () => activation?.dispose());
            if (project !== recovery.project) {
                await settleCleanup('Restore candidate project dispose', () => project.dispose());
            }
            await settleCleanup('Restore recovery project dispose', () => recovery.project.dispose());
            await settleCleanup('Restore recovery source abort', () => recovery.source.abort());
            await settleCleanup('Restore recovery runtime release', () => recovery.releaseRuntime());
        }
    }

    async function backup(request: OwnServerBackupRequestForHost) {
        const { input, context } = request;
        async function executeAdmittedBackup(admitted: AdmittedBackupExecutionForHost & Readonly<{
            environment: DeploymentEnvironmentDetailV1;
            targetLinkId: string;
            deploymentId?: string;
            degradedWriters?: ReadonlySet<string>;
        }>) {
            const { configuration, operationId, signal, environment, targetLinkId, deploymentId, degradedWriters } = admitted;
            const check: 'run' | 'verify' | 'prune' | null = request.actionId === DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1 ? 'run'
                : request.actionId === DEPLOYMENT_BACKUP_VERIFY_ACTION_ID_V1 ? 'verify'
                : request.actionId === DEPLOYMENT_BACKUP_PRUNE_ACTION_ID_V1 ? 'prune' : null;
            if (!check) return admitted.execute();
            const deliverySignal = host.signal ?? new AbortController().signal;
            const deliveryPromise = readEnvironmentAlertDeliveryForHost(host, environment.environment.id, deliverySignal);
            const settlementBase = { environment, targetLinkId,
                check, operationId, configRevision: configuration.configRevision,
                ...(check === 'run' ? { retryTarget: { serverId: host.serverId, environmentId: environment.environment.id,
                    targetLinkId, ...(deploymentId === undefined ? {} : { deploymentId }), machineId: host.machineId,
                    installationId: input.installationId } } : {}) };
            const dispatchSettlementNotice = (outcome: Parameters<typeof publishBackupSettlementNotice>[0]['outcome'],
                failedWriters?: readonly string[], failureCode?: string, missingServices?: readonly string[]) => {
                void deliveryPromise
                    .then(delivery => publishBackupSettlementNotice({ ...settlementBase, delivery, outcome, failureCode, missingServices,
                        ...(failedWriters?.length ? { degradedWriters: failedWriters } : {}) }))
                    .catch(noticeError => {
                        if (!deliverySignal.aborted) logger.warnLocalFile('[deploymentHealth] Backup settlement notice unavailable', {
                            failureCause: projectActionFailureCauseV1(noticeError, 'deployment.notice.backup_settlement', { allowUnknownErrorCode: false }),
                        });
                    });
            };
            try {
                const result = await admitted.execute();
                // Keep everything returns before checking the repository and supplies no prune recovery evidence.
                if (result.kind !== 'noop' || configuration.retention.kind !== 'keepEverything') {
                    dispatchSettlementNotice('succeeded', degradedWriters?.size ? [...degradedWriters] : undefined, undefined,
                        'missingServices' in result ? result.missingServices : undefined);
                }
                return result;
            } catch (error) {
                dispatchSettlementNotice(
                    backupFailureOutcome(error, failureCode(error, signal.aborted)),
                    degradedWriters?.size ? [...degradedWriters] : undefined, codeOf(error),
                    readDeploymentBackupMaintenanceFailureEvidenceV1(error)?.missingServices,
                );
                throw error;
            }
        }
        // Saved Nightly operands can predate unrelated Environment edits.
        // Backup maintenance reads the current Environment; it does not mutate it.
        const environmentRequest = request.actionId === 'deployments.backups.prune' && input.deploymentId !== undefined ? request
            : { ...request, targetLinkScope: 'selected' as const };
        const selectedSnapshot = await readEnvironmentSnapshot(environmentRequest, undefined);
        if (selectedSnapshot.link.role === 'data' && selectedSnapshot.link.source.kind === 'plugin') {
            if (!host.managedPostgresBackup) refuse('unsupported_action');
            return await executeManagedPostgresBackupForHost({
                hostMachineId: host.machineId,
                environment: selectedSnapshot.environment,
                request,
                port: host.managedPostgresBackup,
                signal: selectedSnapshot.signal,
                executeAdmittedBackup: admitted => executeAdmittedBackup({ ...admitted,
                    environment: selectedSnapshot.environment, targetLinkId: selectedSnapshot.link.id }),
            });
        }
        const snapshot = await readEnvironment(environmentRequest, undefined, undefined, selectedSnapshot.environment);
        if (input.machineId !== host.machineId || !snapshot.link.members.some(member => member.machineId === input.machineId
            && member.installationId === input.installationId)) refuse('target_mismatch');
        // The selected capture owns repository/configuration identity. Its old
        // deployment is evidence; the current generation supplies native execution.
        const capture = request.actionId === DEPLOYMENT_BACKUP_VERIFY_ACTION_ID_V1 ? request.capture : undefined;
        const executionDeploymentId = capture ? snapshot.link.activeDeploymentId : input.deploymentId;
        if (!executionDeploymentId || snapshot.link.activeDeploymentId !== executionDeploymentId) refuse('deployment_generation_required');
        const configuration = capture?.configuration ?? snapshot.environment.content.backup;
        if (!configuration || 'notNeeded' in configuration) refuse('backup_required');
        if (readDeploymentBackupManagedTargetLinkIdV1(configuration.sources)) refuse('unsupported_action');
        if (configuration.configRevision !== input.configRevision || configuration.ownership.environmentId !== input.environmentId) refuse('stale_input');
        if (request.actionId === 'deployments.backups.prune' && !isDeepStrictEqual(request.input.retention, configuration.retention)) refuse('stale_input');
        const operationId = context.operationAcceptance?.operationId
            ?? (request.actionId === 'deployments.backups.inventory' ? context.actionRequestId : undefined);
        if (!operationId) refuse('operation_unavailable');
        const generation = await host.readReceipt({ environmentId: input.environmentId, deploymentId: executionDeploymentId, context });
        if (generation.deployment.id !== executionDeploymentId || generation.deployment.environmentId !== input.environmentId
            || generation.deployment.targetLinkId !== input.targetLinkId) refuse('target_mismatch');
        let admitted = request;
        if (request.actionId === 'deployments.backups.prune') {
            if (!host.readBuildHistory) refuse('unsupported_action');
            const receipts = new Map<string, OwnServerDeploymentReceipt>();
            for await (const receipt of host.readBuildHistory!({ environmentId: input.environmentId, targetLinkId: input.targetLinkId,
                environment: snapshot.environment, context, unsettledOnly: true, skip: header => isDeploymentSettledV1(header.state) })) {
                receipts.set(receipt.deployment.id, receipt);
            }
            const protectedSnapshotIds = new Set(request.protectedSnapshotIds);
            const unsettledIds = projectOwnServerUnsettledDeploymentIds([...receipts.values()]);
            const missingIds = [...unsettledIds].filter(deploymentId => !receipts.has(deploymentId));
            const fetchedMissing = await Promise.all(missingIds.map(deploymentId =>
                host.readReceipt({ environmentId: input.environmentId, deploymentId, context })));
            for (const receipt of fetchedMissing) receipts.set(receipt.deployment.id, receipt);
            for (const deploymentId of unsettledIds) {
                const capture = receipts.get(deploymentId)?.content.ownServer?.preMigrationBackup;
                if (capture) protectedSnapshotIds.add(capture.source.snapshot.snapshotId);
            }
            admitted = { ...request, protectedSnapshotIds: [...protectedSnapshotIds] };
        }
        const runtimeRequest: OwnServerDeploymentRuntimeRequest = { actionId: request.actionId, context,
            input: { serverId: input.serverId, environmentId: input.environmentId, targetLinkId: input.targetLinkId,
                expectedRevision: snapshot.environment.environment.revision, expectedTargetLinkRevision: snapshot.link.revision,
                requestKey: operationId, deploymentId: executionDeploymentId, contentArtifactId: generation.deployment.contentArtifactId,
                contentHeaderVersion: generation.deployment.contentHeaderVersion, contentBodyVersion: generation.deployment.contentBodyVersion },
            materialization: { kind: 'restoration', deploymentId: executionDeploymentId, sourceDeploymentId: executionDeploymentId } };
        const isRepoOnlyBackup = request.actionId === 'deployments.backups.inventory'
            || request.actionId === DEPLOYMENT_BACKUP_VERIFY_ACTION_ID_V1
            || request.actionId === DEPLOYMENT_BACKUP_PRUNE_ACTION_ID_V1;
        const vaultOperation = request.actionId === DEPLOYMENT_BACKUP_PRUNE_ACTION_ID_V1 ? 'prune' : 'read';
        const executeRepoOnlyBackup = async () => {
            const generationBasis = generation.content.ownServer?.approvedInputBasis;
            if (!generationBasis) refuse('deployment_generation_required');
            const environment = { ...snapshot.environment, content: { ...snapshot.environment.content,
                bindings: [...generationBasis.bindings.filter(binding => binding.purpose !== 'backupDestination'),
                    ...snapshot.environment.content.bindings.filter(binding => binding.purpose === 'backupDestination')],
                ownServer: generationBasis.ownServer } };
            const nativeOrigin = environment.targetLinks.find(row => row.targetLink.id === snapshot.link.id)?.content?.nativeOrigin;
            if (nativeOrigin?.capture && !snapshot.link.members.some(member => member.installationId === nativeOrigin.capture!.installationId)) refuse('target_mismatch');
            const runtime = await host.runtime.acquire(runtimeRequest, { environment, content: generation.content,
                readReferenceEnvironment: host.readEnvironment,
                readTelemetryCollectorDomain: host.readTelemetryCollectorDomain,
                readPreviewDomain: host.readPreviewDomain,
                deployment: generation.deployment });
            try {
                const assertCurrent = async () => {
                    snapshot.signal.throwIfAborted();
                    await runtime.assertCurrent();
                    snapshot.signal.throwIfAborted();
                };
                await assertCurrent();
                const expectedIdentity = await resolveOwnServerDeploymentIdentityForHost({
                    happierHomeDir: cliConfiguration.happyHomeDir, serverId: host.serverId, environmentId: environment.environment.id });
                if (runtime.source.environmentId !== environment.environment.id || runtime.source.environmentInstanceId
                    !== expectedIdentity.environmentInstanceId
                    || runtime.source.deploymentId !== executionDeploymentId || runtime.source.machineId !== host.machineId
                    || !snapshot.link.members.some(member => member.machineId === host.machineId && member.installationId === runtime.source.installationId)) refuse('target_mismatch');
                const repoDir = runtime.backupRepositoryDirectory;
                if (!repoDir) return undefined;
                const projectName = readOwnServerAdoptedComposeIdentity(nativeOrigin, runtime.source.installationId)?.physicalProjectName
                    ?? expectedIdentity.projectName;
                return await withNativeBackupRepositoryForHost({
                    cwd: repoDir,
                    directory: repoDir,
                    environmentInstanceId: runtime.source.environmentInstanceId,
                    projectName,
                    operation: { operationId, kind: request.actionId, signal: snapshot.signal },
                    runtime: { exec: runtime.exec, nativeIo: runtime.nativeIo, settleNative: runtime.settleNative },
                    prepareDestination: async nativeSignal => {
                        if (capture) {
                            if (!runtime.openBackupDestination) refuse('unsupported_action');
                            const opened = await runtime.openBackupDestination(capture.configuration);
                            const identities = new Set(capture.configuration.credentialBindings.map(environmentSecretBindingIdentityV1));
                            return createDeploymentBackupEnvironmentForHost({ ...opened, ...capture.repository,
                                backupVaultCredentials: opened.backupVaultCredentials,
                                signal: nativeSignal, isCurrent: () => !nativeSignal.aborted, preparation: {
                                    ...runtime.secrets,
                                    environmentId: snapshot.environment.environment.id,
                                    machineId: host.machineId, installationId: input.installationId,
                                    bindings: snapshot.environment.content.bindings,
                                    backupDestinationUses: snapshot.environment.content.bindings.filter((binding): binding is Extract<typeof binding, { purpose: 'backupDestination' }> => binding.purpose === 'backupDestination'
                                        && identities.has(environmentSecretBindingIdentityV1(binding))), assertCurrent } });
                        }
                        const operands = await runtime.prepareBackupRepositoryOperands?.({ vaultOperation });
                        if (!operands) refuse('unsupported_action');
                        return operands;
                    },
                }, async native => executeOwnServerBackupOperationForHost(
                    admitted,
                    { access: native.access, signal: native.signal, executeBackup: native.execute },
                    { configuration: capture?.configuration ?? configuration },
                    operationId,
                ));
            } finally { await settleCleanup('Repository backup runtime release', () => runtime.release()); }
        };
        const execute = async () => {
            if (isRepoOnlyBackup) {
                const fastResult = await executeRepoOnlyBackup();
                if (fastResult !== undefined) return fastResult;
            }
            return withNativeRestoreRuntime({ request: runtimeRequest, snapshot: { ...snapshot, content: generation.content,
                deployment: generation.deployment }, generation, installationId: input.installationId, operationKind: request.actionId, operationId,
                onWriterRestartFailed: recordDegradedWriters },
            async ({ runtime, createBackupInput, createInput, prepareResticRuntime }) => {
                if (capture) return executeOwnServerBackupForHost(admitted, await createInput(capture),
                    { configuration: capture.configuration }, operationId);
                const resticRuntimePromise = prepareResticRuntime();
                const operandsPromise = request.actionId === 'deployments.backups.run' ? runtime.prepareBackupRunOperands?.()
                    : runtime.prepareBackupRepositoryOperands?.({ vaultOperation });
                if (!operandsPromise) {
                    void resticRuntimePromise.catch(() => {});
                    refuse('unsupported_action');
                }
                const [operandsOutcome, resticOutcome] = await Promise.allSettled([operandsPromise, resticRuntimePromise]);
                if (operandsOutcome.status === 'rejected') throw operandsOutcome.reason;
                const operands = operandsOutcome.value;
                try {
                    if (resticOutcome.status === 'rejected') throw resticOutcome.reason;
                    return await executeOwnServerBackupForHost(admitted,
                        await createBackupInput(operands, Promise.resolve(resticOutcome.value)), operands, operationId);
                } finally {
                    if (hasOwnServerBackupDataOperands(operands)) {
                        await settleCleanup('Backup operands dispose', () => operands.dispose());
                    }
                }
            });
        };
        const degradedWriters = new Set<string>();
        const recordDegradedWriters = (services: readonly string[]) => {
            for (const service of services) degradedWriters.add(service);
        };
        return executeAdmittedBackup({ configuration, operationId, signal: snapshot.signal,
            environment: snapshot.environment, targetLinkId: snapshot.link.id, deploymentId: executionDeploymentId, degradedWriters, execute });
    }

    async function restore(request: OwnServerRestoreRequestForHost): Promise<OwnServerRestoreResultForHost> {
        const { input, context } = request;
        const repositorySource = input.source.kind === 'repository' ? input.source : undefined;
        const copy = input.mode === 'recover' ? undefined : repositorySource?.origin;
        const upload = input.source.kind === 'upload' ? request.upload : undefined;
        if (input.mode !== 'recover' && input.source.kind === 'upload' && (!upload || upload.transferId !== input.source.transferId)) refuse('restore_upload_unavailable');
        const selectedSnapshot = await readEnvironmentSnapshot({ ...request, targetLinkScope: 'selected' },
            input.mode === 'recover' ? undefined : input.expectedRevision);
        if (selectedSnapshot.link.role === 'data' && selectedSnapshot.link.source.kind === 'plugin') {
            if (!host.managedPostgresBackup) refuse('unsupported_action');
            return await executeManagedPostgresRestoreForHost({
                hostMachineId: host.machineId,
                environment: selectedSnapshot.environment,
                request,
                port: host.managedPostgresBackup,
                signal: selectedSnapshot.signal,
                settleConfirm: ({ operationId, configRevision }, execute) => settleRestore({
                    environment: selectedSnapshot.environment, targetLinkId: selectedSnapshot.link.id, operationId, configRevision,
                }, selectedSnapshot.signal, execute),
            });
        }
        const snapshot = await readEnvironment({ ...request, targetLinkScope: 'selected' },
            input.mode === 'recover' ? undefined : input.expectedRevision, undefined, selectedSnapshot.environment);
        if (input.machineId !== host.machineId || !snapshot.link.members.some(member => member.machineId === input.machineId
            && member.installationId === input.installationId)) refuse('target_mismatch');
        const generationId = snapshot.link.activeDeploymentId;
        if (!generationId) refuse('deployment_generation_required');
        const operationId = context.operationAcceptance?.operationId;
        if (!operationId) refuse('operation_unavailable');
        const generation = await host.readReceipt({ environmentId: input.environmentId, deploymentId: generationId, context });
        if (input.mode === 'recover') {
            const point = request.recovery;
            if (!point) refuse('restore_recovery_required');
            const evidence = projectNativeJsonValueForTransport(point);
            const steps = point.steps ? { steps: [...point.steps] } : {};
            if (!point.activation) return { kind: 'recoveryRequired', verified: false,
                nextAction: 'inspectStagingVolume', evidence, ...steps };
            if (point.activation.deploymentId !== generation.deployment.id
                || point.activation.revision !== generation.deployment.revision) {
                return { kind: 'superseded', verified: false, nextAction: 'none', evidence, ...steps,
                    newerActivation: { deploymentId: generation.deployment.id, revision: generation.deployment.revision } };
            }
            // Apply the usual reviewed revision check to this already-read snapshot,
            // after the receipt owner has named a superseding activation if present.
            await readEnvironmentSnapshot(request, input.expectedRevision, snapshot.environment);
        }
        const copySourceEnvironment = copy ? requireOpenedDeploymentEnvironmentForHost(await host.readEnvironment({ environmentId: copy.environmentId,
            targetLinkId: copy.targetLinkId, targetLinkScope: 'selected', context })) : undefined;
        const captureReceipt = repositorySource && (copy || input.mode === 'prepare' && !repositorySource.backupOperationId) && input.deploymentId ? await host.readReceipt({ environmentId: copy?.environmentId ?? input.environmentId,
            deploymentId: input.deploymentId, context }) : undefined;
        const backup = request.backup?.capture ?? captureReceipt?.content.ownServer?.preMigrationBackup;
        if (repositorySource && input.mode === 'prepare' && !backup && (copy || !request.backup)) refuse('backup_required');
        const runtimeRequest: OwnServerDeploymentRuntimeRequest = { actionId: 'deployments.rollback', context,
            input: { serverId: input.serverId, environmentId: input.environmentId, targetLinkId: input.targetLinkId,
                expectedRevision: input.expectedRevision, expectedTargetLinkRevision: snapshot.link.revision,
                requestKey: operationId, deploymentId: generationId,
                contentArtifactId: generation.deployment.contentArtifactId,
                contentHeaderVersion: generation.deployment.contentHeaderVersion, contentBodyVersion: generation.deployment.contentBodyVersion },
            materialization: { kind: 'restoration', deploymentId: generationId, sourceDeploymentId: generationId } };
        const execute = (backupDelivery: Awaited<ReturnType<typeof readEnvironmentAlertDeliveryForHost>>) => withNativeRestoreRuntime<Exclude<OwnServerRestoreResultForHost, { evidence: unknown }>>({ request: runtimeRequest, backupDelivery,
            snapshot: { ...snapshot, content: generation.content, deployment: generation.deployment },
            generation, installationId: input.installationId,
            ...(copy && copySourceEnvironment && captureReceipt ? {
                copySource: { environment: copySourceEnvironment, targetLinkId: copy.targetLinkId, receipt: captureReceipt },
            } : {}),
            operationKind: 'deployments.backups.restore' },
        async ({ native, createInput, createUploadInput, runtime, createBackupInput, readActivation, recordActivation }) => {
            const activated = async (effect: Promise<Awaited<ReturnType<typeof confirmOwnServerNativeRestore>>>) => {
                const result = await effect;
                return { ...result, activation: readActivation() };
            };
            if (input.mode === 'recover') {
                if (!request.recovery) refuse('restore_recovery_required');
                return activated(recoverOwnServerNativeRestore({ ...native, onStopPending() {},
                    operationProgress: context.operationProgress }, request.recovery));
            }
            const reviewSnapshot = async (destination: Parameters<NonNullable<OwnServerRestoreRequestForHost['reviewNativeSnapshot']>>[0]['destination']) => {
                if (!request.reviewNativeSnapshot) return;
                const launch = native.activation.authorizeServiceObserver();
                try {
                    await request.reviewNativeSnapshot({ destination, selection: {
                        prefix: launch.nativeExecutablePrefix ?? launch.args.slice(0, launch.args.length - native.activation.composeArgs.length),
                        env: launch.env,
                    } });
                } finally { await settleCleanup('Restore snapshot observer release', () => launch.release()); }
            };
            const retained = request.prepared;
            if (upload) {
                const selected = input.mode === 'prepare' ? input.destination : retained?.prepared.destination;
                const target = selected && ('kind' in selected ? selected.kind === 'database'
                    ? resolveOwnServerDatabaseRestoreTargetForHost(snapshot.environment.content.template?.data, selected)
                    : selected.kind === 'volume' ? { service: selected.service, volume: selected.volume, adapter: 'volume-v1' as const } : undefined
                    : selected.adapter === 'mysql-v1' || selected.adapter === 'mongo-v1' || selected.adapter === 'managed-postgres-v1' ? undefined : selected);
                if (!target) refuse('unsupported_action');
                const observation = { operationId: input.mode === 'prepare' ? operationId : retained!.prepared.operationId,
                    environmentId: input.environmentId, revision: snapshot.environment.environment.revision };
                const destination = target.adapter === 'volume-v1'
                    ? await observeOwnServerNativeVolumeRestoreDestination(native, { ...observation, target })
                    : await observeOwnServerNativeRestoreDestination(native, { ...observation, target });
                const source = { kind: 'upload' as const, transferId: upload.transferId, sizeBytes: upload.sizeBytes, sha256: upload.sha256 };
                if (input.mode === 'confirm') {
                    if (!retained || 'configuration' in retained || retained.prepared.source.kind !== 'upload') refuse('stale_input');
                    return activated(confirmOwnServerNativeRestore({ ...await createUploadInput(upload, destination),
                        beforeActivation: recordActivation }, { prepare: retained.prepared,
                        source, sourceFormat: retained.prepared.sourceFormat, destination }));
                }
                const safety = destination.hasMeaningfulData ? destination.adapter !== 'postgres-v1'
                    ? await runtime.prepareBackupRunOperands?.() : await runtime.preparePreMigrationBackupOperands?.() : undefined;
                try {
                    if (destination.hasMeaningfulData && !safety) refuse('backup_required');
                    if (safety && destination.adapter === 'postgres-v1' && (!isOwnServerPreMigrationBackupOperands(safety)
                        || safety.destination.service !== destination.service || safety.destination.database !== destination.database
                        || safety.destination.environmentId !== destination.environmentId)) refuse('stale_input');
                    const prepared = await prepareOwnServerNativeRestore(await createUploadInput(upload, destination), { operationId, source, removeEarlierCopies: true,
                        destination, ...(safety ? { safetyBackup: { environmentId: destination.environmentId,
                            configuration: safety.configuration, ...(hasOwnServerBackupDataOperands(safety) ? { data: safety.data, restoreTargets: isOwnServerBackupRunOperands(safety) ? safety.destinations : [safety.destination] } : {}) } } : {}) }, safety ? await createBackupInput(safety) : undefined);
                    if (prepared.source.kind !== 'upload' || prepared.repository) refuse('outcome_unknown');
                    await reviewSnapshot(prepared.destination);
                    // Native preparation retains the selected destination adapter.
                    return { kind: 'prepared', prepared: { ...projectRestorePreparationForHost(prepared) as NonMysqlRestorePreparation,
                        source: prepared.source, sourceFormat: prepared.sourceFormat } };
                } finally {
                    if (safety && hasOwnServerBackupDataOperands(safety)) {
                        await settleCleanup('Upload restore safety backup dispose', () => safety.dispose());
                    }
                }
            }
            if (!repositorySource) refuse('unsupported_action');
            const wantsFreshMysql = input.mode === 'prepare' ? input.destination?.kind === 'freshDatabase'
                : retained?.prepared.destination.adapter === 'mysql-v1';
            if (wantsFreshMysql || backup?.sourceFormat === 'mysqlSql') {
                if (!wantsFreshMysql || copy || request.backup?.carried || repositorySource.origin) refuse('unsupported_action');
                if (input.mode === 'prepare') {
                    if (backup?.sourceFormat !== 'mysqlSql' || input.destination?.kind !== 'freshDatabase'
                        || !request.backup?.capture || !repositorySource.backupOperationId) refuse('backup_required');
                    const { family, imageConfigDigest } = backup.source.mysql;
                    const { service, database } = backup.target;
                    if (input.destination.service !== service || input.destination.database !== database) refuse('stale_input');
                    const image = native.images?.find(image => image.service === service && image.configDigest === imageConfigDigest);
                    if (!isFirstPartyNativeMysqlImage(family, image?.registryReference)) refuse('deployment_generation_required');
                    const destination = { ...backup.target, ...ownServerMysqlRestoreIdentity(operationId), family,
                        environmentId: input.environmentId, revision: snapshot.environment.environment.revision, hasMeaningfulData: false as const };
                    const resolved = resolveDeploymentRestoreCaptureV1({ environmentId: input.environmentId,
                        restoreBackupId: repositorySource.snapshotId, destination, capture: backup });
                    if (resolved.kind === 'refused') refuse(resolved.code);
                    const capture = resolved.capture;
                    const prepared = await prepareOwnServerNativeRestore(await createInput(capture), { ...capture, operationId });
                    return { kind: 'prepared', ...OwnServerRestorePreparationForHostSchema.parse({
                        prepared: { ...projectRestorePreparationForHost(prepared), repository: capture.repository },
                        configuration: capture.configuration,
                    }) };
                }
                if (!retained || !('configuration' in retained) || retained.prepared.sourceFormat !== 'mysqlSql') refuse('stale_input');
                const { prepared, configuration } = retained;
                return confirmOwnServerNativeRestore(await createInput({ configuration, repository: prepared.repository }), {
                    prepare: prepared, source: prepared.source, sourceFormat: prepared.sourceFormat, destination: prepared.destination,
                });
            }
            if (input.mode === 'prepare' && request.backup?.carried) {
                // A Run-carried capture is a pointer, not truth: before the destination is even observed it must name
                // the source Environment's own current backup configuration and the repository that configuration
                // opens. The source manifest is then read back from that repository before anything is restored.
                const carried = request.backup.capture;
                if (!carried || !copySourceEnvironment || !runtime.openBackupDestination
                    || !isDeepStrictEqual(carried.configuration, copySourceEnvironment.content.backup)) refuse('stale_input');
                const opened = await runtime.openBackupDestination!(carried!.configuration, { materializeVaultPassword: false });
                if (opened.repository !== carried!.repository.repository
                    || !isDeepStrictEqual(opened.s3 ?? null, carried!.repository.s3 ?? null)) refuse('stale_input');
            }
            // Manifest-only retained runs have no historical database/configuration.
            // The current native target is deliberate; repository identity and archive
            // bytes are still verified against the original manifest before safety.
            const operands = input.mode === 'prepare' && request.backup && !backup
                ? await runtime.preparePreMigrationBackupOperands?.({ vaultOperation: 'read' }) : undefined;
            let safetyOperands: Awaited<ReturnType<NonNullable<typeof runtime.prepareBackupRunOperands>>>
                | Awaited<ReturnType<NonNullable<typeof runtime.preparePreMigrationBackupOperands>>> | undefined;
            try {
                const target = input.mode === 'prepare' ? copy
                    ? input.destination?.kind === 'database' ? resolveOwnServerDatabaseRestoreTargetForHost(snapshot.environment.content.template?.data, input.destination)
                        : input.destination?.kind === 'volume' ? { service: input.destination.service, volume: input.destination.volume, adapter: 'volume-v1' as const } : undefined
                    : backup?.target ?? operands?.destination : retained?.prepared.destination;
                if (!target) refuse('operation_unavailable');
                if (target.adapter === 'mysql-v1' || target.adapter === 'managed-postgres-v1') refuse('unsupported_action');
                if (input.mode === 'prepare' && !copy && input.destination
                    && !matchesSameEnvironmentRestoreDestination(input.destination, target)) refuse('stale_input');
                const observation = {
                    operationId: input.mode === 'prepare' ? operationId : retained!.prepared.operationId,
                    environmentId: input.environmentId, revision: snapshot.environment.environment.revision };
                const destination = target.adapter === 'volume-v1'
                    ? await observeOwnServerNativeVolumeRestoreDestination(native, { ...observation, target })
                    : await observeOwnServerNativeRestoreDestination(native, { ...observation, target });
                if (input.mode === 'prepare') {
                    const access = operands?.readAccess();
                    const resolved = resolveDeploymentRestoreCaptureV1({ environmentId: input.environmentId,
                        ...(copy && backup ? { copy: {
                            source: { environmentId: copy.environmentId, ...backup.target },
                            destination: destination.adapter === 'volume-v1'
                                ? { environmentId: input.environmentId, service: destination.service, volume: destination.volume, adapter: destination.adapter }
                                : destination.adapter === 'sqlite-v1'
                                    ? { environmentId: input.environmentId, service: destination.service, path: destination.path, adapter: destination.adapter }
                                    : { environmentId: input.environmentId, service: destination.service, database: destination.database, adapter: destination.adapter },
                        } } : {}),
                        restoreBackupId: repositorySource.snapshotId, destination, ...(backup ? { capture: backup }
                            : operands && access && request.backup ? { manifest: request.backup.manifest,
                                configuration: operands.configuration, repository: { repository: access.repository,
                                    ...(access.s3 ? { s3: access.s3 } : {}) } }
                                : { receipt: captureReceipt! }) });
                    if (resolved.kind === 'refused') refuse(resolved.code);
                    const capture = resolved.capture;
                    const separateSafetyAccess = Boolean(copy || access?.readOnly || destination.adapter !== 'postgres-v1');
                    if (destination.hasMeaningfulData && separateSafetyAccess) {
                        safetyOperands = destination.adapter !== 'postgres-v1' ? await runtime.prepareBackupRunOperands?.()
                            : await runtime.preparePreMigrationBackupOperands?.();
                        if (!safetyOperands) refuse('backup_required');
                        const safetyDestination = isOwnServerPreMigrationBackupOperands(safetyOperands) ? safetyOperands.destination : undefined;
                        if (destination.adapter === 'postgres-v1' && (!safetyDestination || safetyDestination.environmentId !== destination.environmentId
                            || safetyDestination.service !== destination.service
                            || safetyDestination.database !== destination.database)) refuse('stale_input');
                    }
                    const prepared = await prepareOwnServerNativeRestore(operands ? await createBackupInput(operands) : await createInput(capture),
                        { ...capture, operationId, ...(request.backup?.fromRestore ? {} : { removeEarlierCopies: true as const }),
                            // Required safety backups use the destination's write custody
                            // when source access is read-only or belongs to another Environment.
                            ...(separateSafetyAccess ? safetyOperands ? { safetyBackup: { environmentId: destination.environmentId,
                                configuration: safetyOperands.configuration, ...(hasOwnServerBackupDataOperands(safetyOperands) ? { data: safetyOperands.data, restoreTargets: isOwnServerBackupRunOperands(safetyOperands) ? safetyOperands.destinations : [safetyOperands.destination] } : {}) } } : {}
                                : { safetyBackup: { environmentId: destination.environmentId, configuration: capture.configuration,
                                data: [{ engine: 'postgres' as const, service: destination.service, logicalBackup: { adapter: 'postgres-v1' as const } }],
                                // The way back records its own database, so later settings can't redirect it.
                                ...(destination.adapter === 'postgres-v1' ? { restoreTargets: [{ service: destination.service,
                                    adapter: destination.adapter, database: destination.database }] } : {}) } }) },
                        safetyOperands ? await createBackupInput(safetyOperands) : undefined);
                    await reviewSnapshot(prepared.destination);
                    return { kind: 'prepared', prepared: { ...projectRestorePreparationForHost(prepared) as NonMysqlRestorePreparation, source: capture.source,
                        // The MySQL capture is handled above. Manifest-only resolution uses postgresCustom.
                        sourceFormat: capture.sourceFormat as Exclude<typeof capture.sourceFormat, 'mysqlSql'>,
                        repository: capture.repository },
                        configuration: capture.configuration };
                }
                if (!retained || !('configuration' in retained) || !('repository' in retained.prepared)) refuse('stale_input');
                const prepared = retained.prepared;
                const capture: DeploymentRestoreResolvedCaptureV1 = { source: prepared.source, sourceFormat: prepared.sourceFormat,
                    destination, repository: prepared.repository, configuration: retained.configuration };
                return activated(confirmOwnServerNativeRestore({ ...await createInput(capture),
                    beforeActivation: recordActivation }, { prepare: prepared, source: prepared.source,
                    sourceFormat: prepared.sourceFormat, destination }));
            } finally {
                if (safetyOperands && hasOwnServerBackupDataOperands(safetyOperands) && 'dispose' in safetyOperands) {
                    const toDispose = safetyOperands;
                    await settleCleanup('Restore safety backup operands dispose', () => toDispose.dispose());
                }
                if (operands) {
                    await settleCleanup('Restore backup operands dispose', () => operands.dispose());
                }
            }
        });
        return settleRestore({ environment: snapshot.environment, targetLinkId: snapshot.link.id, operationId,
            configRevision: request.prepared && 'configuration' in request.prepared
                ? request.prepared.configuration.configRevision : backup?.configuration.configRevision }, snapshot.signal, execute);
    }

    function basis(request: Omit<OwnServerDeploymentRequest, 'receipt'>, snapshot: Snapshot, native: Readonly<{
        basis: Readonly<{ manifestFingerprint: string; configInputDigests: readonly Readonly<{ path: string; digest: string }>[];
            physicalProjectName: string; toolVersion: string; nativeGeneration?: OwnServerDeploymentInputBasisV1['nativeGeneration'] }>;
        services: readonly string[];
        platform: string;
        servicePlatforms: readonly Readonly<{ service: string; platform: string }>[];
        buildServices: readonly string[];
        health?: OwnServerDeploymentInputBasisV1['health'];
    }>): OwnServerDeploymentInputBasisV1 {
        return OwnServerDeploymentInputBasisV1Schema.parse({ v: 1, environmentId: snapshot.environment.environment.id,
            environmentRevision: request.input.expectedRevision, targetLinkId: snapshot.link.id, targetLinkRevision: snapshot.link.revision,
            sourceIntent: snapshot.content.sourceIntent, ...native.basis, services: native.services,
            servicePlatforms: native.servicePlatforms,
            ...(native.health ? { health: native.health } : {}),
            profiles: snapshot.content.sourceIntent.kind === 'stored' ? snapshot.content.sourceIntent.profiles : snapshot.content.sourceIntent.compose.profiles,
            members: snapshot.link.members.map(({ machineId, installationId }) => ({ machineId, installationId })),
            bindings: snapshot.environment.content.bindings, images: snapshot.content.images,
            ...(native.buildServices.length && !usesCapturedPromotionImages(request.actionId, snapshot.environment.environment.protection, request.input)
                ? { buildServices: native.buildServices } : {}),
            ...(snapshot.environment.content.ownServer ? { ownServer: snapshot.environment.content.ownServer } : {}) });
    }

    async function reviewLocal(request: OwnServerDeploymentReviewRequest): Promise<OwnServerDeploymentReview> {
        const content = DeploymentOwnServerContentV1Schema.parse(request.content);
        if (!host.dispatchMember && (content.machines.length !== 1 || content.machines[0] !== host.machineId || content.buildMachineId !== host.machineId)) refuse('unsupported');
        const candidateEnvironmentContent = request.candidateEnvironmentContent;
        if (candidateEnvironmentContent && request.actionId !== 'deployments.promote') refuse('invalid_parameters');
        const current = await readEnvironment(request, request.input.expectedRevision, undefined, request.environment);
        const snapshot = { ...current, environment: candidateEnvironmentContent
            ? { ...current.environment, content: candidateEnvironmentContent } : current.environment, content };
        const { retainedRollbackReceipt } = request;
        const activeDeploymentId = current.link.activeDeploymentId;
        const servingReceipt = !activeDeploymentId ? null : retainedRollbackReceipt?.deployment.id === activeDeploymentId
            ? retainedRollbackReceipt : await host.readReceipt({ environmentId: current.environment.environment.id,
                deploymentId: activeDeploymentId, context: request.context });
        if (servingReceipt && (servingReceipt.deployment.id !== current.link.activeDeploymentId
            || servingReceipt.deployment.environmentId !== current.environment.environment.id
            || !getDeploymentTargetLinkLineageV1(current.link, current.environment.targetLinks.map(item => item.targetLink))
                .has(servingReceipt.deployment.targetLinkId))) refuse('target_mismatch');
        const prepared = await prepare({ ...request, materialization: { kind: 'review', contentArtifactId: request.input.contentArtifactId } },
            { ...snapshot, servingReceipt, retainedRollbackReceipt });
        try {
            const native = await prepared.project.render({ signal: snapshot.signal,
                ...(servingReceipt && snapshot.environment.content.ownServer?.rollout === 'startFirst'
                    ? { purpose: 'reviewStartFirst' as const } : {}) });
            // A reviewed restriction cannot start dependencies outside its explicit set.
            const services = content.services;
            if (services && native.services.some(service => !services.includes(service))) refuse('target_mismatch');
            if (usesCapturedPromotionImages(request.actionId, snapshot.environment.environment.protection, request.input)
                && native.servicePlatforms.some(pair => !content.images.some(image => image.service === pair.service
                    && normalizeNativeComposePlatform(image.platform) === normalizeNativeComposePlatform(pair.platform)))) {
                refuse('rollback_image_unavailable');
            }
            await prepared.assertCurrent();
            // Publish basis and preview from the same captured render. The
            // later mutation CAS owns admission of an edited Environment.
            const commitSubject = readDeploymentSourceCommitSubjectForHost(prepared.source);
            const inputBasis = basis(request, snapshot, native);
            // Read by the build's own owner. Only the builder itself can say it, and only while there is something to build.
            const railpack = inputBasis.sourceIntent.kind === 'repository' && inputBasis.sourceIntent.railpack !== undefined
                && inputBasis.buildServices?.length && content.buildMachineId === host.machineId
                ? await (await import('@/packagedRuntime/installables/sourceAdapters/railpack')).resolveRailpackExecutable() : undefined;
            const receivingImageStagingDisk = content.buildMachineId === host.machineId ? undefined
                : await reviewOwnServerReceivingImageStagingDisk({ source: prepared.runtime.source, basis: inputBasis,
                    archives: content.ownServer?.imageArchives });
            // The rendered address is the host's own; what the app got is known only from the serving release.
            const servingReferences = servingReceipt?.content.ownServer?.referenceAddresses;
            return { inputBasis, runtimePlatform: native.platform, reviewedEffect: projectNativeJsonValueForTransport(projectOwnServerDeploymentReview({
                machineId: host.machineId, environment: snapshot.environment, inputBasis, servingReceipt,
                ...(prepared.runtime.deferredTelemetryCollectorMachineId
                    ? { deferredTelemetryCollectorMachineId: prepared.runtime.deferredTelemetryCollectorMachineId } : {}),
                ...(servingReferences?.length && prepared.runtime.observeServiceReferences
                    ? { referenceAddresses: await prepared.runtime.observeServiceReferences(servingReferences) } : {}),
                onFailure: content.onFailure,
                ...(commitSubject === undefined ? {} : { commitSubject }),
                ...(railpack?.ok === false ? { railpackUnavailable: railpack.errorCode } : {}),
                nativeReview: native.review, ...(services ? { selectedServices: services } : {}), ...(native.storage ? { storage: native.storage } : {}),
                ...(receivingImageStagingDisk ? { receivingImageStagingDisk } : {}),
                target: { engine: native.engine.kind, ...presentMachineAuthorityV1({ engine: native.engine.kind }).deployment },
            })) };
        } finally {
            await settleCleanup('Deployment review project dispose', () => prepared.project.dispose());
            await settleCleanup('Deployment review source abort', () => prepared.source.abort());
            await settleCleanup('Deployment review runtime release', () => prepared.releaseRuntime());
        }
    }

    const projection = (machineId: string, installationId: string, review: OwnServerDeploymentReview): OwnServerDeploymentRuntimeProjectionV1 => {
        const { inputBasis: value, runtimePlatform: platform } = review;
        // Each remote member owns its native observation; normalize its review at this host boundary.
        const { target } = DeploymentReviewV1Schema.parse(review.reviewedEffect);
        return {
            machineId, installationId, manifestFingerprint: value.manifestFingerprint, configInputDigests: value.configInputDigests,
            physicalProjectName: value.physicalProjectName, toolVersion: value.toolVersion, services: value.services, profiles: value.profiles,
            ...(value.nativeGeneration === undefined ? {} : { nativeGeneration: value.nativeGeneration }),
            platform, engineKind: target.engine, ...(value.servicePlatforms ? { servicePlatforms: value.servicePlatforms } : {}),
        };
    };
    async function reviewMember(input: OwnServerDeploymentMemberReviewRequest) {
        const current = await readEnvironment(input.request, input.request.input.expectedRevision, undefined, input.request.environment);
        if (input.machineId !== host.machineId || !current.link.members.some(member => member.machineId === host.machineId
            && member.installationId === input.installationId)) refuse('target_mismatch');
        return reviewLocal({ ...input.request, environment: current.environment });
    }
    async function review(request: OwnServerDeploymentReviewRequest): Promise<OwnServerDeploymentReview> {
        if (!host.reviewMember) return reviewLocal(request);
        // A Publish host can orchestrate read-only review independently of the
        // controller. Each receiving member owns its local native placement.
        const current = await readEnvironmentSnapshot(request, request.input.expectedRevision, request.environment);
        admitOwnServerDeploymentTargetSource(current.link);
        const reviews = await Promise.all(current.link.members.map(member =>
            host.reviewMember!({ request: { ...request, environment: current.environment },
                machineId: member.machineId, installationId: member.installationId })));
        if (!reviews.length) refuse('target_mismatch');
        const firstEffect = reviews[0].reviewedEffect;
        return { runtimePlatform: reviews[0].runtimePlatform, inputBasis: OwnServerDeploymentInputBasisV1Schema.parse({ ...reviews[0].inputBasis,
            runtimeProjections: current.link.members.map((member, index) => projection(member.machineId, member.installationId, reviews[index])) }),
            reviewedEffect: projectNativeJsonValueForTransport({ ...(firstEffect !== null && typeof firstEffect === 'object'
                && !Array.isArray(firstEffect) ? firstEffect : {}),
                runtimeMachines: current.link.members.map((member, index) => ({ machineId: member.machineId, review: reviews[index].reviewedEffect })) }) };
    }
    async function stageMember(request: OwnServerDeploymentRequest, row: DeploymentMachineResultV1,
        output?: StageOutput, failureFact?: NonNullable<OwnServerDeploymentReceipt['content']['failure']>,
        commitSubject?: string, referenceAddresses?: NonNullable<OwnServerDeploymentReceipt['content']['ownServer']>['referenceAddresses'],
        heldReceipt?: OwnServerDeploymentReceipt): Promise<OwnServerDeploymentResult> {
        // Settlement does not launch another effect. The original signed
        // parent CAS still owns admission after finite caller cancellation.
        let currentReceipt = heldReceipt;
        let refusedRevision: number | undefined;
        for (;;) {
            const receipt = currentReceipt ?? await host.readReceipt({ environmentId: request.input.environmentId,
                deploymentId: request.receipt.deploymentId, context: request.context });
            currentReceipt = undefined;
            const state = receipt.deployment.state;
            const stopped = state === 'outcome_unknown' && receipt.deployment.cancelRequestedAtMs !== undefined;
            // Home also stops waiting while the controller is out of reach. What this
            // machine did stays true, so it is recorded for the run that is still going.
            const late = state === 'outcome_unknown' && (!stopped || hasNativeDeploymentCommitStartedV1(receipt.content));
            if (state !== 'running' && !late) {
                return failure(stopped ? 'cancelled' : 'outcome_unknown');
            }
            const captured = captureOwnServerDeploymentStageLog(receipt.content, output);
            const content = { ...captured, ...(failureFact && !captured.failure ? { failure: failureFact } : {}),
                ...(referenceAddresses?.length && captured.ownServer ? { ownServer: { ...captured.ownServer,
                    referenceAddresses: [...(captured.ownServer.referenceAddresses ?? []), ...referenceAddresses]
                        .filter((value, index, all) => all.findIndex(other => isDeepStrictEqual(other, value)) === index) } } : {}),
                ...(commitSubject === undefined ? {} : { commitSubject }),
                machineResults: captured.machineResults.some(value => value.machineId === host.machineId)
                    ? captured.machineResults.map(value => value.machineId === host.machineId ? row : value) : [...captured.machineResults, row] };
            if (isDeepStrictEqual(receipt.content, content)) return {
                ok: true, environmentId: receipt.deployment.environmentId, revision: request.receipt.revision,
                deploymentId: receipt.deployment.id, deploymentRevision: receipt.deployment.revision, state };
            const written = await host.writeTransition({ environmentId: receipt.deployment.environmentId, deploymentId: receipt.deployment.id,
                receiptHeader: receipt.deployment, expectedRevision: receipt.deployment.revision, state, context: request.context, content,
                ...(late ? { lateNativeEvidence: true } : {}) });
            if (written.ok || written.errorCode !== 'deployment_conflict' || late && refusedRevision === receipt.deployment.revision) return written;
            refusedRevision = receipt.deployment.revision;
        }
    }
    async function executeMember(input: OwnServerDeploymentMemberRequest): Promise<OwnServerDeploymentResult> {
        const { request } = input;
        try {
            const snapshot = await read(request, input.phase, input.admitted);
            let receipt = snapshot.receipt;
            // Phase facts advance the already-held receipt through its existing CAS writer.
            const publishContent = async (content: OwnServerDeploymentReceipt['content']) => {
                receipt = await publishOwnServerDeploymentReceiptContentForHost(receipt, content, request.context, host.writeTransition);
            };
            let phaseWrites = Promise.resolve();
            const enqueueWrite = (task: () => Promise<void>) => {
                const next = phaseWrites.catch(() => {}).then(task);
                phaseWrites = next;
                return next;
            };
            const publishStageProvenance: NonNullable<Parameters<typeof openOwnServerDeploymentStageLog>[0]['onProvenance']> = provenance =>
                enqueueWrite(() => publishContent(captureOwnServerDeploymentStageLog(receipt.content, { provenance })));
            if (input.machineId !== host.machineId || !snapshot.link.members.some(member => member.machineId === host.machineId
                && member.installationId === input.installationId)) refuse('target_mismatch');
            if (receipt.deployment.state !== 'running') return failure(receipt.deployment.cancelRequestedAtMs === undefined
                ? 'outcome_unknown' : 'cancelled');
            const deploymentConfiguration = snapshot.environment.content.ownServer;
            const migrationConfiguration = request.actionId !== 'deployments.rollback' && deploymentConfiguration?.migration
                && (!receipt.content.services || receipt.content.services.includes(deploymentConfiguration.migration.service)) ? deploymentConfiguration : undefined;
            const migrationAdmitted = input.phase === 'activate'
                && migrationConfiguration?.migration && receipt.content.machines[0] === host.machineId
                ? admitOwnServerMigration(receipt.content.steps) : false;
            const parentApproval = receipt.content.ownServer?.approvedInputBasis;
            if (!parentApproval || snapshot.link.members.length > 1 && !parentApproval.runtimeProjections) refuse('invalid_parameters');
            const previous = receipt.content.machineResults.find(row => row.machineId === host.machineId);
            if (input.phase === 'cleanup') {
                if (input.selectedDeploymentId !== receipt.deployment.id || snapshot.link.activeDeploymentId
                    || receipt.content.onFailure !== 'rollbackAll' || !previous || previous.activation === 'outcome_unknown') refuse('target_mismatch');
                if (previous.steps.some(step => step.id === OWN_SERVER_CANDIDATE_CLEANUP_STEP_ID && step.state === 'succeeded')) return stageMember(request, previous, undefined, undefined, undefined, undefined, receipt);
                // Runtime source custody is published before entering native effects.
                // A preparation refusal before that publication created no candidate.
                if (!receipt.content.ownServer?.sources?.some(source => source.role === 'runtime'
                    && source.machineId === host.machineId && source.installationId === input.installationId
                    && source.deploymentId === receipt.deployment.id && !source.restorationForDeploymentId)) {
                    return stageMember(request, recordOwnServerCandidateCleanup(previous, 'succeeded'), undefined, undefined, undefined, undefined, receipt);
                }
                const runtime = await host.runtime.acquire({ ...request, materialization: { kind: 'deployment', deploymentId: receipt.deployment.id } }, { ...snapshot,
                    readReferenceEnvironment: host.readEnvironment, readPreviewDomain: host.readPreviewDomain,
                    readTelemetryCollectorDomain: host.readTelemetryCollectorDomain });
                let stageOutput: StageOutput | undefined;
                try {
                    await runtime.assertCurrent();
                    const capture = await openMemberStageOutput(request, receipt, runtime, publishStageProvenance);
                    receipt = capture.receipt; stageOutput = capture.output;
                    await stageOutput.beginStep({ stepId: OWN_SERVER_CANDIDATE_CLEANUP_STEP_ID });
                    const services = parentApproval.runtimeProjections?.find(value => value.machineId === host.machineId
                        && value.installationId === input.installationId)?.services ?? parentApproval.services;
                    const { homeServerIdentityId } = await resolveOwnServerDeploymentIdentityForHost({
                        happierHomeDir: cliConfiguration.happyHomeDir, serverId: host.serverId,
                        environmentId: receipt.deployment.environmentId });
                    const resolveHandles = () => services.map(composeService => {
                        const environmentInstanceId = runtime.source.environmentInstanceId;
                        return runtime.projectManagedServices.resolveEnvironmentService(homeServerIdentityId, {
                            kind: 'deployment', machineId: host.machineId, environmentId: receipt.deployment.environmentId,
                            environmentInstanceId, composeService, serviceId: `${environmentInstanceId}/${composeService}`,
                        });
                    });
                    let handles = resolveHandles();
                    if (handles.some(handle => !handle || handle.deploymentId !== receipt.deployment.id)) {
                        // The native recovery owner distinguishes an absent candidate
                        // from an unobservable generation and restores surviving handles.
                        const unavailable = await restoreOwnServerDeploymentServices({ serverId: host.serverId,
                            machineId: host.machineId, installationId: input.installationId, receipt,
                            owner: runtime.projectManagedServices, signal: snapshot.signal,
                            isCurrent: () => !snapshot.signal.aborted });
                        if (unavailable.length) refuse({ ok: false, errorCode: 'service_unavailable',
                            error: 'Candidate native inventory is unavailable', failureCause: unavailable[0]?.failureCause });
                        handles = resolveHandles();
                    }
                    for (const handle of handles) {
                        if (!handle || handle.deploymentId !== receipt.deployment.id) continue;
                        if (handle.release.installationId !== input.installationId) refuse('deployment_generation_required');
                        await runtime.assertCurrent();
                        if (!handle.removeNative) refuse('deployment_generation_required');
                        const removed = await handle.removeNative({ operation: { operationId: receipt.deployment.actionOperationId,
                            kind: request.actionId, signal: snapshot.signal }, signal: snapshot.signal, stageOutput });
                        if (removed.state !== 'stopped') refuse('native_service_control_unconfirmed');
                    }
                    return stageMember(request, recordOwnServerCandidateCleanup({ ...previous, currentDeploymentId: undefined, health: 'unknown' }, 'succeeded'), undefined, undefined, undefined, undefined, receipt);
                } catch (error) {
                    return projectOwnServerCandidateCleanupFailure(failure(failureCode(error, snapshot.signal.aborted), error),
                        message => stageOutput?.appendRedacted('stderr', Buffer.from(`${message}\n`)));
                } finally {
                    await settleCleanup('Deployment candidate cleanup runtime release', () => runtime.release());
                    await settleCleanup('Deployment candidate cleanup stage output close', () => stageOutput?.close());
                }
            }
            const restored = input.phase !== 'activate';
            if (!restored && input.selectedDeploymentId !== receipt.deployment.id
                || restored && input.selectedDeploymentId !== snapshot.link.activeDeploymentId) refuse('target_mismatch');
            const selected = restored
                ? (snapshot.servingReceipt?.deployment.id === input.selectedDeploymentId
                    ? snapshot.servingReceipt
                    : await host.readReceipt({ environmentId: receipt.deployment.environmentId,
                        deploymentId: input.selectedDeploymentId, context: request.context }))
                : receipt;
            // The current link's active pointer above owns retained U, including
            // U carried forward from a predecessor link after membership edits.
            if (selected.deployment.environmentId !== receipt.deployment.environmentId) refuse('target_mismatch');
            if (restored && (!['succeeded', 'running_unverified'].includes(selected.deployment.state)
                || !selected.content.images.length || !selected.content.ownServer?.approvedInputBasis)) refuse('rollback_image_unavailable');
            // Recovery renders U with U's recorded inputs. An Environment edit
            // cannot substitute new bindings into the retained release.
            const selectedBasis = selected.content.ownServer?.approvedInputBasis;
            const selectedSnapshot = { ...snapshot,
                environment: restored && selectedBasis ? { ...snapshot.environment, content: { ...snapshot.environment.content,
                    bindings: selectedBasis.bindings, ownServer: selectedBasis.ownServer } } : snapshot.environment,
                content: { ...receipt.content, sourceIntent: selected.content.sourceIntent, secretMark: selected.content.secretMark,
                ...((selected.content.previewDomain ?? receipt.content.previewDomain)
                    ? { previewDomain: selected.content.previewDomain ?? receipt.content.previewDomain } : {}),
                domainUrlFacts: selected.content.domainUrlFacts,
                services: selected.content.services,
                images: selected.content.images, ownServer: selected.content.ownServer } };
            const prepared = await prepare({ ...request, materialization: restored ? { kind: 'restoration',
                deploymentId: receipt.deployment.id, sourceDeploymentId: selected.deployment.id }
                : { kind: 'deployment', deploymentId: receipt.deployment.id } }, selectedSnapshot,
            input.phase === 'observe' ? undefined : async runtime => {
                const capture = await openMemberStageOutput(request, receipt, runtime, publishStageProvenance);
                receipt = capture.receipt;
                return capture.output;
            });
            let abortSourceOnExit = true;
            let activated = false;
            let candidate: NativeComposeEnvironmentProject | undefined;
            let retained: Awaited<ReturnType<typeof prepare>> | undefined;
            let retainedProject: NativeComposeEnvironmentProject | undefined;
            let incumbent: NativeComposeActivatedProject | undefined;
            let incumbentStopped = previous?.incumbentStopped;
            const onIncumbentServicesChanged = (services: readonly string[]) => enqueueWrite(async () => {
                incumbentStopped = services.length > 0;
                const current = receipt.content.machineResults.find(result => result.machineId === host.machineId);
                const observed: DeploymentMachineResultV1 = { machineId: host.machineId, installationId: input.installationId,
                    steps: [], actionOperationId: receipt.deployment.actionOperationId, activation: 'pending', health: 'unknown',
                    ...current, incumbentStopped };
                await publishContent({ ...receipt.content, machineResults: current
                    ? receipt.content.machineResults.map(result => result.machineId === host.machineId ? observed : result)
                    : [...receipt.content.machineResults, observed] });
            });
            const stage = async (row: DeploymentMachineResultV1, failureFact?: NonNullable<OwnServerDeploymentReceipt['content']['failure']>) => {
                let phaseWritesClean = true;
                for (;;) {
                    const pending = phaseWrites;
                    await pending.catch(() => { phaseWritesClean = false; });
                    if (phaseWrites === pending) break;
                }
                return stageMember(request, row, prepared.stageOutput, failureFact, readDeploymentSourceCommitSubjectForHost(prepared.source),
                    prepared.referenceAddresses, phaseWritesClean ? receipt : undefined);
            };
            const row = (health: DeploymentMachineResultV1['health'], durableData?: DeploymentMachineResultV1['durableData'],
                adoptedComposeActivation?: DeploymentMachineResultV1['adoptedComposeActivation']): DeploymentMachineResultV1 => {
                const result: DeploymentMachineResultV1 = {
                ...previous, machineId: host.machineId, installationId: input.installationId, steps: previous?.steps ?? [],
                actionOperationId: receipt.deployment.actionOperationId, activation: restored ? previous?.activation ?? 'pending' : 'succeeded',
                currentDeploymentId: restored ? selected.deployment.id : receipt.deployment.id, health,
                incumbentStopped: undefined,
                ...(adoptedComposeActivation ? { adoptedComposeActivation } : {}),
                ...(input.phase === 'restore' ? { restoration: 'succeeded' as const } : { restoration: undefined }),
                };
                if (!restored) {
                    delete result.telemetryMachineId;
                    delete result.telemetryTokenHash;
                    delete result.durableData;
                    Object.assign(result, prepared.deliveredTelemetry);
                    if (durableData !== undefined) result.durableData = durableData;
                }
                const telemetrySampling = prepared.telemetrySampling;
                if (telemetrySampling?.length) result.telemetrySampling = telemetrySampling;
                else if (telemetrySampling || previous?.currentDeploymentId !== result.currentDeploymentId) delete result.telemetrySampling;
                return result;
            };
            const markCommit = async () => {
                snapshot.signal.throwIfAborted();
                await prepared.stageOutput?.beginStep({ stepId: input.phase });
                snapshot.signal.throwIfAborted();
            };
            const startActivation = async () => {
                await markCommit();
                activated = true;
            };
            const markOwnStops = createOwnServerExpectedStops({ owner: prepared.runtime.projectManagedServices,
                homeServerIdentityId: prepared.homeServerIdentityId, machineId: host.machineId,
                environmentId: receipt.deployment.environmentId });
            try {
                if (input.phase !== 'activate') await prepared.stageOutput?.beginStep({ stepId: input.phase });
                const rendered = await prepared.project.render({ signal: snapshot.signal });
                const expected = parentApproval.runtimeProjections?.find(value => value.machineId === host.machineId
                    && value.installationId === input.installationId);
                if (!restored) {
                    // A replaced native instance is a different target. Trusted
                    // render/tool/template recomputation is not a new approval.
                    const generation = expected ? expected.nativeGeneration : parentApproval.nativeGeneration;
                    if (!isDeepStrictEqual(rendered.basis.nativeGeneration, generation)) refuse('deployment_conflict');
                }
                const startFirst = parentApproval.ownServer?.rollout === 'startFirst';
                if (!restored && startFirst || restored && selectedBasis?.ownServer?.rollout === 'startFirst') {
                    candidate = prepared.project.createStartFirstCandidate({ replacing: restored || !!snapshot.link.activeDeploymentId });
                }
                // Review binds the stable logical project's native inputs.
                // Its review Artifact id is not a deployment generation id;
                // only the native owner derives the admitted physical candidate.
                const activationProject = candidate ?? prepared.project;
                const activationRender = candidate ? await candidate.render({ signal: snapshot.signal }) : rendered;
                const migration = !restored ? migrationConfiguration?.migration : undefined;
                const firstRuntime = receipt.content.machines[0] === host.machineId;
                // Native preflight is read-only and precedes publication/image
                // acquisition. Other members consume the first member's result.
                const migrationRender = migration && migrationAdmitted ? await prepared.project.render({ signal: snapshot.signal,
                    purpose: 'serviceCommand', service: migration.service }) : undefined;
                if (migration && !firstRuntime && !receipt.content.steps.some(step => step.id === MIGRATION_STEP
                    && (step.state === 'succeeded' || step.state === 'skipped'))) refuse('outcome_unknown');
                const publicationConfiguration = selectedSnapshot.environment.content.ownServer;
                const publicationServices = selected.content.services;
                const appliedServiceExports = publicationServices ? publicationConfiguration?.serviceExports
                    ?.filter(exported => publicationServices.includes(exported.service)) : publicationConfiguration?.serviceExports;
                const publicationEnvironment = publicationServices && publicationConfiguration ? { ...selectedSnapshot.environment,
                    content: { ...selectedSnapshot.environment.content, ownServer: { ...publicationConfiguration,
                        serviceExports: appliedServiceExports } } } : selectedSnapshot.environment;
                if (input.phase !== 'observe') assertIrohServicePublications({
                    exports: appliedServiceExports ?? [],
                    services: activationRender.review.services,
                    risks: activationRender.review.risks,
                });
                const settlePrivatePublications = input.phase !== 'observe' && await (async () => {
                    if (appliedServiceExports
                        ?.some(exported => exported.exposure === 'privateNetwork')) return true;
                    const hadPrivatePublications = (value: OwnServerDeploymentReceipt) => {
                        const approval = value.content.ownServer?.approvedInputBasis;
                        return approval?.members.some(member => member.machineId === host.machineId
                            && member.installationId === input.installationId) === true
                            && approval.ownServer?.serviceExports?.some(exported => exported.exposure === 'privateNetwork'
                                && (!value.content.services || value.content.services.includes(exported.service))) === true;
                    };
                    // A failed candidate may have applied permits before activation;
                    // restoration's current receipt is excluded from history below.
                    if (restored && hadPrivatePublications(receipt)) return true;
                    const serving = restored ? selected : snapshot.servingReceipt;
                    if (serving && serving.deployment.id === snapshot.link.activeDeploymentId
                        && hadPrivatePublications(serving)) return true;
                    const servingBoundsHistory = serving !== null && serving !== undefined
                        && serving.deployment.id === snapshot.link.activeDeploymentId
                        && (serving.deployment.state === 'succeeded' || serving.deployment.state === 'running_unverified')
                        && serving.content.machineResults.some(member => member.machineId === host.machineId
                            && member.installationId === input.installationId && member.activation === 'succeeded');
                    if (!host.readBuildHistory) refuse('deployment_executor_unavailable');
                    for await (const value of host.readBuildHistory({ environmentId: receipt.deployment.environmentId,
                        targetLinkId: snapshot.link.id, environment: snapshot.environment, context: request.context,
                        settledBatchSize: 4,
                        skip: header => header.id === receipt.deployment.id,
                        ...(servingBoundsHistory ? { stopBefore: header => header.id === snapshot.link.activeDeploymentId } : {}) })) {
                        if (value.deployment.id === receipt.deployment.id) continue;
                        if (hadPrivatePublications(value)) return true;
                        // The exact successful serving member bounds prior attempts.
                        // An unshared baseline means older permits already settled.
                        if (value.deployment.id === snapshot.link.activeDeploymentId
                            && (value.deployment.state === 'succeeded' || value.deployment.state === 'running_unverified')
                            && value.content.machineResults.some(member => member.machineId === host.machineId
                                && member.installationId === input.installationId && member.activation === 'succeeded')) break;
                    }
                    return false;
                })();
                const nativeEffectAdmission = { operation: { operationId: receipt.deployment.actionOperationId,
                    kind: request.actionId, signal: snapshot.signal },
                    keys: settlePrivatePublications ? [...activationRender.keys, { kind: 'machineSetup' as const }] : activationRender.keys,
                    settleNative: prepared.project.settleNative };
                const settlePublications = async (context: MachineNativeEffectContext) => {
                    if (!settlePrivatePublications) return;
                    if (!host.settlePrivateWorkloadFirewall) return refuse('private_scope_unenforceable');
                    const docker = await activationProject.readNativeDocker({ render: activationRender, signal: snapshot.signal });
                    try {
                        await markCommit();
                        await host.settlePrivateWorkloadFirewall(request, { environment: publicationEnvironment,
                            render: activationRender, docker, installationId: input.installationId,
                            context, signal: snapshot.signal });
                    } finally { await settleCleanup('Private workload firewall docker dispose', () => docker.dispose()); }
                };
                if (restored) {
                    if (rendered.servicePlatforms.some(value => !selected.content.images.some(image => image.service === value.service
                        && normalizeNativeComposePlatform(image.platform) === normalizeNativeComposePlatform(value.platform)))) {
                        if (input.phase === 'observe') return failure('rollback_image_unavailable');
                        refuse('rollback_image_unavailable');
                    }
                    const observed = await activationProject.observe({ render: activationRender, signal: snapshot.signal });
                    if (observed.status === 'unknown') return failure('outcome_unknown');
                    // A failed replacement in the same project can leave equal containers under new names, which the address doesn't know yet.
                    const replacementBegan = input.phase === 'restore' && !startFirst && !candidate && previous?.steps.some(step => step.id === 'activate');
                    if (observed.status === 'matching' && previous?.currentDeploymentId === selected.deployment.id && !replacementBegan) {
                        await prepared.assertCurrent();
                        if (settlePrivatePublications) return await machineNativeEffectAdmission.run(nativeEffectAdmission, async context => {
                            await settlePublications(context);
                            return stage(row(observed.health));
                        });
                        return stage(row(observed.health));
                    }
                    if (input.phase === 'observe') {
                        await prepared.assertCurrent();
                        return stage({ ...previous, machineId: host.machineId,
                            installationId: input.installationId, steps: previous?.steps ?? [],
                            activation: previous?.activation ?? 'pending', health: 'unknown' });
                    }
                }
                // Forward cutover observes retained U. Reverse cutover observes
                // the candidate B from this same receipt, never today's source.
                // Observe-only/already-restored paths above need no cutover.
                // A joining member receives U before attempting B. A fresh
                // installation has no incumbent; a previous failed rollout can
                // have left a different recorded generation serving locally.
                const targetJoining = snapshot.link.members.some(member => member.machineId === host.machineId
                    && member.installationId === input.installationId && member.state === 'joining');
                const joiningCurrent = input.phase === 'restore' && (previous?.activation ?? 'pending') === 'pending' && targetJoining;
                const incumbentDeploymentId = restored ? joiningCurrent
                    ? previous?.currentDeploymentId === selected.deployment.id ? undefined : previous?.currentDeploymentId
                    : receipt.deployment.id : snapshot.link.activeDeploymentId;
                const incumbentReceipt = incumbentDeploymentId === receipt.deployment.id ? receipt
                    : incumbentDeploymentId && snapshot.servingReceipt?.deployment.id === incumbentDeploymentId ? snapshot.servingReceipt
                    : incumbentDeploymentId ? await host.readReceipt({ environmentId: receipt.deployment.environmentId,
                        deploymentId: incumbentDeploymentId, context: request.context }) : undefined;
                const replacesDistinctProject = incumbentReceipt !== undefined && !startFirst
                    && (incumbentReceipt.content.ownServer?.approvedInputBasis.ownServer?.rollout === 'startFirst') !== (candidate !== undefined);
                let incumbentRender: NativeComposeProjectRender | undefined;
                let readIncumbentDatabaseUsername: OwnServerNativeRestoreInput['readDatabaseUsername'] | undefined;
                const prepareIncumbent = async (current: OwnServerDeploymentReceipt, allowAbsent = false) => {
                    const incumbentBasis = current.content.ownServer?.approvedInputBasis;
                    if (!incumbentBasis) refuse('rollback_image_unavailable');
                    retained = await prepare({ ...request, materialization: { kind: 'restoration', deploymentId: receipt.deployment.id,
                        sourceDeploymentId: current.deployment.id } }, { ...snapshot,
                        environment: { ...snapshot.environment, content: { ...snapshot.environment.content,
                            bindings: incumbentBasis.bindings, ownServer: incumbentBasis.ownServer } },
                        content: current.content });
                    readIncumbentDatabaseUsername = createOwnServerDatabaseUsernameReaderForHost({
                        data: snapshot.environment.content.template?.data,
                        preparation: { ...retained.runtime.secrets, environmentId: receipt.deployment.environmentId,
                            machineId: host.machineId, installationId: input.installationId,
                            bindings: incumbentBasis.bindings, assertCurrent: retained.assertCurrent } });
                    retainedProject = incumbentBasis.ownServer?.rollout === 'startFirst'
                        ? retained.project.createStartFirstCandidate() : retained.project;
                    incumbentRender = await retainedProject.render({ signal: snapshot.signal });
                    const observed = await retainedProject.observeActivated({ render: incumbentRender, signal: snapshot.signal, purpose: 'retire' });
                    if (observed.kind === 'absent' && allowAbsent) return;
                    if (observed.kind !== 'active') refuse(observed.kind === 'unknown' ? 'outcome_unknown' : 'deployment_generation_required');
                    incumbent = observed.activation;
                };
                if (incumbentReceipt && (startFirst || replacesDistinctProject)) await prepareIncumbent(incumbentReceipt, replacesDistinctProject || targetJoining);
                {
                    const source = await captureOwnServerDeploymentSource({ source: prepared.source,
                        admission: prepared.runtime.source, sharedBinds: rendered.sharedData?.bindings, namedVolumes: rendered.namedVolumes });
                    if (!receipt.content.ownServer) refuse('invalid_parameters');
                    const content = { ...receipt.content, ownServer: { ...receipt.content.ownServer,
                        sources: replaceOwnServerDeploymentSource(receipt.content.ownServer.sources, source) } };
                    const written = await host.writeTransition({ environmentId: receipt.deployment.environmentId,
                        deploymentId: receipt.deployment.id, receiptHeader: receipt.deployment, expectedRevision: receipt.deployment.revision,
                        state: 'running', context: request.context,
                        content });
                    if (!written.ok) return written;
                    receipt = { ...receipt, content,
                        deployment: { ...receipt.deployment, revision: written.deploymentRevision } };
                }
                await prepared.assertCurrent();
                return await machineNativeEffectAdmission.run(nativeEffectAdmission, async context => {
                    if (!restored) await prepared.project.assertReviewedGeneration(rendered, snapshot.signal);
                    const restoreBackupId = !restored && request.actionId === 'deployments.rollback'
                        && 'restoreBackupId' in request.input ? request.input.restoreBackupId : undefined;
                    if (restoreBackupId !== undefined) {
                        const restoreStepId = 'own-server-database-restore';
                        const existing = receipt.content.steps.find(step => step.id === restoreStepId);
                        if (!firstRuntime) {
                            if (existing?.state !== 'succeeded') refuse('outcome_unknown');
                        } else {
                            // A running native phase is never replayed after a lost response.
                            if (existing) refuse('outcome_unknown');
                            const reviewedChild = readHostAdmittedReviewedChildHttpProofV1(request.context)
                                ?? readRequesterAccountActionContext(request.context.externalActionExecutionAuthorization)
                                    ?.deploymentChildExecution?.externalActionExecution.reviewedChild;
                            let current: OwnServerDeploymentReceipt | undefined;
                            if (reviewedChild?.role === DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1) {
                                // Home bound the recovery's request key to the failed receipt at admission.
                                const captureDeploymentId = receipt.deployment.requestKey.slice(reviewedChild.role.length + 1);
                                current = await host.readReceipt({ environmentId: receipt.deployment.environmentId,
                                    deploymentId: captureDeploymentId, context: request.context });
                            } else {
                                if (!host.readBuildHistory) refuse('deployment_executor_unavailable');
                                // Retries still select the requested capture after later rollback attempts.
                                for await (const value of host.readBuildHistory({ environmentId: receipt.deployment.environmentId,
                                    targetLinkId: snapshot.link.id, environment: snapshot.environment, context: request.context,
                                    skip: header => header.id === receipt.deployment.id })) {
                                    if (value.deployment.id === receipt.deployment.id
                                        || value.content.ownServer?.preMigrationBackup?.source.snapshot.snapshotId !== restoreBackupId) continue;
                                    current = value;
                                    break;
                                }
                            }
                            const backup = current?.content.ownServer?.preMigrationBackup;
                            if (!current || !backup) refuse('backup_required');
                            // Refused before anything stops: the saved credentials open only the current destination.
                            if (!isDeploymentBackupInSavedPlaceV1(backup.configuration, snapshot.environment.content.backup)) refuse('backup_destination_changed');
                            const captureReceipt = current;
                            const generationId = previous?.currentDeploymentId ?? snapshot.link.activeDeploymentId;
                            if (!generationId) refuse('deployment_generation_required');
                            const generation = generationId === current.deployment.id ? current : await host.readReceipt({
                                environmentId: receipt.deployment.environmentId, deploymentId: generationId, context: request.context });
                            const writeRestoreStep = async (state: 'running' | 'succeeded' | 'failed' | 'outcome_unknown', code?: string,
                                label = 'Restore recorded database backup') => {
                                const content = { ...receipt.content, steps: [...receipt.content.steps.filter(step => step.id !== restoreStepId),
                                    { id: restoreStepId, label, state }],
                                    ...(code ? { failure: { code, phase: 'restore' as const } } : {}) };
                                await publishContent(content);
                            };
                            const delivery = await readEnvironmentAlertDeliveryForHost(host, snapshot.environment.environment.id, snapshot.signal);
                            try {
                                const restored = await withNativeRestoreRuntime({ backupDelivery: delivery, request: { ...request, materialization: { kind: 'restoration',
                                    deploymentId: receipt.deployment.id, sourceDeploymentId: generation.deployment.id } },
                                    snapshot, generation, installationId: input.installationId, context,
                                    onIncumbentServicesChanged,
                                    onStopPending: () => prepared.stageOutput?.appendRedacted('stderr', Buffer.from('Database recovery: stop_pending\n')) },
                                async ({ native, createInput }) => {
                                    const destination = await observeOwnServerNativeRestoreDestination(native, {
                                        operationId: receipt.deployment.actionOperationId, environmentId: receipt.deployment.environmentId,
                                        revision: snapshot.environment.environment.revision, target: backup.target });
                                    await writeRestoreStep('running');
                                    await prepared.stageOutput?.beginStep({ stepId: restoreStepId });
                                    return executeOwnServerNativeRestore(createInput, { receipt: captureReceipt,
                                        operationId: receipt.deployment.actionOperationId, restoreBackupId, destination,
                                        safetyBackup: { environmentId: destination.environmentId, configuration: backup.configuration,
                                            data: [{ engine: 'postgres', service: destination.service, logicalBackup: { adapter: 'postgres-v1' } }] } });
                                });
                                const integrityWarning = restored.verified ? undefined
                                    : 'Data restored; integrity check unavailable because amcheck is not installed. Ask a database administrator to install amcheck and run pg_amcheck.';
                                if (integrityWarning) await prepared.stageOutput?.appendRedacted('stderr', Buffer.from(`${integrityWarning}\n`));
                                await writeRestoreStep('succeeded', undefined, integrityWarning);
                                await publishVerifiedRestoreRecovery(restored, { environment: snapshot.environment, targetLinkId: snapshot.link.id,
                                    operationId: receipt.deployment.actionOperationId, configRevision: backup.configuration.configRevision,
                                    delivery });
                            } catch (error) {
                                const code = failureCode(error, snapshot.signal.aborted);
                                await writeRestoreStep(code === 'outcome_unknown' ? 'outcome_unknown' : 'failed', code);
                                await publishBackupSettlementNotice({ environment: snapshot.environment, targetLinkId: snapshot.link.id,
                                    operationId: receipt.deployment.actionOperationId, configRevision: backup.configuration.configRevision,
                                    check: 'restore', outcome: backupFailureOutcome(error), failureCode: code, delivery });
                                throw error;
                            }
                        }
                    }
                    if (migrationConfiguration && migrationRender) await executeOwnServerMigration({
                        configuration: migrationConfiguration, project: prepared.project, render: migrationRender,
                        context, signal: snapshot.signal,
                        directUrlBound: selectedSnapshot.environment.content.bindings.some(binding => binding.purpose === 'variable'
                            && binding.phase === 'runtime' && binding.name === 'DIRECT_URL'),
                        async prepareBackup() {
                            const operands = await prepared.runtime.preparePreMigrationBackupOperands?.();
                            if (!operands) return refuse('backup_required');
                            try {
                                // The candidate has not started. pg_dump belongs to
                                // the captured serving generation, under this job.
                                if (!incumbent && !retained) {
                                    if (!snapshot.link.activeDeploymentId) return refuse('backup_required');
                                    await prepareIncumbent(await host.readReceipt({ environmentId: receipt.deployment.environmentId,
                                        deploymentId: snapshot.link.activeDeploymentId, context: request.context }));
                                }
                                if (!retained || !retainedProject || !incumbentRender || !incumbent || !readIncumbentDatabaseUsername) return refuse('backup_required');
                                const incumbentSource = retained.source;
                                return { input: { ...operands, project: retainedProject, render: incumbentRender, activation: incumbent,
                                    context, io: retained.runtime.nativeIo,
                                    retainSource: () => incumbentSource.commit(),
                                    onBackupSettled: backupRunNotice(snapshot.environment, snapshot.link.id, context.operation.operationId,
                                        await readEnvironmentAlertDeliveryForHost(host, snapshot.environment.environment.id, snapshot.signal),
                                        { serverId: host.serverId, environmentId: snapshot.environment.environment.id,
                                            targetLinkId: snapshot.link.id, deploymentId: snapshot.link.activeDeploymentId!,
                                            machineId: host.machineId, installationId: retained.runtime.source.installationId }),
                                    readDatabaseUsername: readIncumbentDatabaseUsername,
                                    onIncumbentServicesChanged,
                                    runtimeImage: await retainedProject.prepareResticRuntime({ render: incumbentRender, context }),
                                    onStopPending() { prepared.stageOutput?.appendRedacted('stderr', Buffer.from('Native backup stop is pending\n')); } },
                                    capture: { receipt, destination: operands.destination, context: request.context,
                                        backup: { environmentId: receipt.deployment.environmentId, configuration: operands.configuration, data: operands.data },
                                        async writeTransition(capture: OwnServerReceiptContentTransition) {
                                            const written = await host.writeTransition(capture);
                                            if (written.ok) receipt = { ...receipt, content: capture.content,
                                                deployment: { ...receipt.deployment, revision: written.deploymentRevision } };
                                            return written;
                                        } }, dispose: operands.dispose };
                            } catch (error) {
                                await settleCleanup('Pre-migration backup operands dispose', () => operands.dispose());
                                throw error;
                            }
                        },
                        async writeStep(step) {
                            if (step.state === 'running') {
                                await markCommit();
                                await prepared.stageOutput?.beginStep({ stepId: step.id });
                            }
                            const content = { ...receipt.content, steps: [...receipt.content.steps.filter(value => value.id !== step.id), step] };
                            await publishContent(content);
                        },
                    });
                    // Compose can stream several phase events during one native command.
                    // Serialize receipt writes without blocking its output or varying its command.
                    const phases = Object.keys(nativeComposeActivationPhases);
                    let currentPhase: NativeComposeActivationPhase | undefined;
                    const writePhase = (id: NativeComposeActivationPhase, state: OwnServerDeploymentReceipt['content']['steps'][number]['state'],
                        previousPhase?: NativeComposeActivationPhase) => {
                        phaseWrites = phaseWrites.then(async () => {
                            const steps = new Map(planNativeComposeActivationSteps(receipt.content.steps).map(step => [step.id, step]));
                            const previous = previousPhase ? steps.get(previousPhase) : undefined;
                            if (previous) steps.set(previous.id, { ...previous, state: 'succeeded' });
                            steps.set(id, { id, label: nativeComposeActivationPhases[id], state });
                            await publishContent({ ...receipt.content, steps: [...steps.values()] });
                        }).catch(error => {
                            logger.warnLocalFile('[Deployment] Native phase publication failed', { code: codeOf(error) });
                        });
                    };
                    const onPhase = input.phase === 'activate'
                        ? (reported: NativeComposeActivationPhase) => {
                            const phase = reported === 'pull' ? readNativeComposeImagePhase(receipt.content.steps) : reported;
                            if (currentPhase && phases.indexOf(phase) <= phases.indexOf(currentPhase)) return;
                            if (reported === 'pull' && receipt.content.steps.some(step => step.id === phase && step.state === 'succeeded')) {
                                currentPhase = phase;
                                return;
                            }
                            writePhase(phase, 'running', currentPhase);
                            currentPhase = phase;
                            if (reported === 'pull' || phase === 'health') {
                                prepared.stageOutput?.appendRedacted('stderr', Buffer.from(`${nativeComposeActivationPhases[phase]}\n`));
                            }
                        } : undefined;
                    // Replacing the serving version stops its services: that is no outage, unless nothing runs afterwards.
                    const expectOwnStops = () => markOwnStops([...new Set([...activationRender.services,
                        ...(incumbentReceipt?.content.ownServer?.approvedInputBasis.services ?? [])])]);
                    const activate = async () => {
                        await settlePublications(context);
                        if (startFirst && incumbent) {
                            if (!host.readStartFirstRoutes) return refuse('native_route_unavailable');
                            const composeService = incumbent.services[0];
                            if (!composeService) return refuse('deployment_generation_required');
                            const observation = createNativeComposeLifecycle({ args: incumbent.composeArgs, io: prepared.runtime.nativeIo,
                                retainLaunch: () => incumbent!.authorizeServiceObserver(), engineId: activationRender.engineId,
                                environment: { composeService, containerIds: incumbent.nativeIdsForService(composeService),
                                    facts: incumbent.nativeFactsForService(composeService) } });
                            const launch = incumbent.authorizeServiceObserver();
                            try {
                                observation.bindLaunch(launch);
                                if (!observation.lifecycle.nativeDocker) return refuse('native_route_unavailable');
                                const docker = await observation.lifecycle.nativeDocker({ signal: snapshot.signal });
                                const routes = await host.readStartFirstRoutes(request, { docker, installationId: input.installationId,
                                    affectedServices: activationRender.services, context, signal: snapshot.signal });
                                let target: NativeComposeActivatedProject | undefined;
                                if (restored) {
                                    await startActivation();
                                    let observed = await activationProject.observeActivated({ render: activationRender, signal: snapshot.signal });
                                    if (observed.kind === 'absent') {
                                        // Rebuilding an absent rollback target is a fresh native generation.
                                        // A confirmed failure must leave the serving project in place.
                                        await activationProject.activate({ render: activationRender, context, signal: snapshot.signal,
                                            cleanupOnFailure: 'retain-images' });
                                        observed = await activationProject.observeActivated({ render: activationRender, signal: snapshot.signal });
                                    }
                                    if (observed.kind !== 'active') return refuse('outcome_unknown');
                                    target = observed.activation;
                                }
                                const result = await activationProject.activateStartFirst({ render: activationRender, context, incumbent,
                                    ...(target ? { target } : {}), ...(onPhase ? { onPhase } : {}), beforeCommit: startActivation,
                                    // The serving version keeps running until the route has moved.
                                    routes: { async switch(change) {
                                        const switched = await routes.switch(change);
                                        if (switched.kind === 'switched') await expectOwnStops();
                                        return switched;
                                    } },
                                    signal: snapshot.signal });
                                if (result.kind !== 'activated') {
                                    // The new version serves nobody. A restored one may already have been running.
                                    if (!restored && result.route.kind !== 'unknown') await settleCleanup('Start-first refused activation retire',
                                        () => result.activation.retire({ context, signal: snapshot.signal }));
                                    await settleCleanup('Start-first failed activation dispose', () => result.activation.dispose());
                                    return refuseRouteSwitch(result.route);
                                }
                                return result.activation;
                            } finally { await settleCleanup('Start-first activation launch release', () => launch.release()); }
                        }
                        const activateReplacement = () => activationProject.activate({ render: activationRender, context,
                            signal: snapshot.signal, async beforeCommit() { await startActivation(); await expectOwnStops(); }, onIncumbentServicesChanged, ...(onPhase ? { onPhase } : {}),
                            ...(!snapshot.link.activeDeploymentId && receipt.content.onFailure === 'rollbackAll'
                                ? { cleanupOnFailure: restored ? 'retain-images' : 'abandon-images' } : {}) });
                        if (!incumbentReceipt || !host.readStartFirstRoutes) return activateReplacement();
                        const docker = await activationProject.readNativeDocker({ render: activationRender, signal: snapshot.signal });
                        try {
                            // Capture the installed route before Compose replaces its replica IDs.
                            const routes = await host.readStartFirstRoutes(request, { docker, installationId: input.installationId,
                                affectedServices: activationRender.services, context, signal: snapshot.signal });
                            const replacement = await activateReplacement();
                            try {
                                const route = await routes.switch({ candidate: replacement.routingGeneration(),
                                    ...(replacesDistinctProject && incumbent ? { incumbent: incumbent.routingGeneration() } : {}), signal: snapshot.signal });
                                if (route.kind !== 'switched') {
                                    // The version before runs in its own project and still serves.
                                    if (!restored && replacesDistinctProject && incumbent && route.kind !== 'unknown') await settleCleanup(
                                        'Refused replacement retire', () => replacement.retire({ context, signal: snapshot.signal }));
                                    return refuseRouteSwitch(route);
                                }
                                return replacement;
                            } catch (error) {
                                await settleCleanup('Replacement activation dispose', () => replacement.dispose());
                                throw error;
                            }
                        } finally { await settleCleanup('Route switch docker dispose', () => docker.dispose()); }
                    };
                    const project = await activate().then(async project => {
                        if (currentPhase || (onPhase && receipt.content.steps.some(step => step.state === 'pending'))) {
                            phaseWrites = phaseWrites.then(async () => {
                                await publishContent({
                                    ...receipt.content,
                                    steps: settleNativeComposeActivationSteps(receipt.content.steps, currentPhase, project.health),
                                });
                            }).catch(error => {
                                logger.warnLocalFile('[Deployment] Native phase publication failed', { code: codeOf(error) });
                            });
                        }
                        await phaseWrites;
                        return project;
                    }, async (error: unknown) => {
                        if (currentPhase) {
                            writePhase(currentPhase, backupFailureOutcome(error, failureCode(error, snapshot.signal.aborted)));
                        }
                        await phaseWrites;
                        if (error instanceof MachineNativeEffectAdmissionError && error.code === 'plan_changed') activated = false;
                        throw error;
                    });
                    incumbentStopped = undefined;
                    try {
                        if (replacesDistinctProject) await incumbent?.retire({ context, signal: snapshot.signal });
                        // For a reused project, up removes orphan containers and
                        // leaves their undeclared networks for the native owner.
                        if (!(startFirst && incumbent)) await project.releaseObsoleteNetworks({ context, signal: snapshot.signal });
                        if (!restored && receipt.content.services && isOwnServerPreviewDataEnvironment(snapshot.environment.environment)) {
                            const docker = await activationProject.readNativeDocker({ render: activationRender, signal: snapshot.signal });
                            try {
                                const previewCleanup = await readOwnServerPreviewCleanup({ environment: snapshot.environment,
                                    services: receipt.content.services, render: activationRender, activation: project, machineId: host.machineId,
                                    run: async args => ({ ...await docker.run(args, snapshot.signal), stderr: '' }) });
                                if (previewCleanup && receipt.content.ownServer) await publishContent({ ...receipt.content,
                                    ownServer: { ...receipt.content.ownServer, previewCleanup } });
                            } finally { await settleCleanup('Preview cleanup docker dispose', () => docker.dispose()); }
                        }
                        const handles = await produceEnvironmentProjectServices({ owner: prepared.runtime.projectManagedServices,
                            serverId: prepared.homeServerIdentityId, release: prepared.source, specIdentity: selected.deployment.id,
                            appliedServiceExports,
                            signal: snapshot.signal, isCurrent: () => project.isCurrent(),
                            nativeEffects: { keys: activationRender.keys, settleNative: prepared.project.settleNative }, io: prepared.runtime.nativeIo, project });
                        prepared.runtime.retainServiceReferences?.(handles, activationRender.keys);
                        if (activationRender.appEnrollments?.length) {
                            if (!prepared.runtime.enrollAppServices) throw new PluginError({ code: 'admission_unavailable',
                                message: 'App enrollment is unavailable on this deployment host' });
                            await prepared.runtime.enrollAppServices({ render: activationRender, project, services: handles,
                                deployment: selected.deployment, nativeContext: context, signal: snapshot.signal });
                        }
                        await prepared.source.commit(); abortSourceOnExit = false;
                        const adopted = snapshot.environment.targetLinks.some(target => target.targetLink.id === snapshot.link.id
                            && target.content?.nativeOrigin);
                        const staged = await stage(row(project.health, project.durableData, adopted ? project.removalInventory() : undefined));
                        if (!staged.ok) return staged;
                        observeServices({ environment: snapshot.environment, receipt, deploymentId: selected.deployment.id, runtime: prepared.runtime,
                            homeServerIdentityId: prepared.homeServerIdentityId, handles, installationId: input.installationId });
                        return staged;
                    } finally { await settleCleanup('Activated project dispose', () => project.dispose()); }
                });
            } catch (error) {
                const native = error instanceof PluginError && isJsonObject(error.details) ? error.details : undefined;
                const nativeRemoved = native?.firstDeployCleanup === 'removed';
                let cleanupFailure: ActionExecuteFailure | undefined;
                if (nativeRemoved) {
                    // Native confirmed absence while this invocation still owns
                    // the candidate materialization's exact filesystem custody.
                    abortSourceOnExit = false;
                    try {
                        await prepared.source.abort();
                        if (prepared.stageOutput) {
                            await prepared.stageOutput.close();
                            await retainDeploymentStageLogAfterCandidateRemoval({
                                deploymentRoot: prepared.runtime.source.deploymentRoot,
                                environmentInstanceId: prepared.source.environmentInstanceId,
                                deploymentId: prepared.source.deploymentId,
                            });
                        }
                    } catch (cleanupError) {
                        cleanupFailure = failure(failureCode(cleanupError, false), cleanupError, 'deployment.cleanup.source');
                    }
                } else if (activated && abortSourceOnExit) {
                    await prepared.source.commit(); abortSourceOnExit = false;
                }
                if (native?.firstDeployCleanup === 'failed') {
                    const cause = ActionFailureCauseV1Schema.safeParse(native.cleanupFailure);
                    cleanupFailure = { ok: false, errorCode: 'native_service_control_unconfirmed',
                        error: 'Candidate native removal could not be confirmed', ...(cause.success ? { failureCause: cause.data } : {}) };
                }
                const code = failureCode(error, snapshot.signal.aborted);
                const uncertain = code === 'outcome_unknown' || isProjectNativeProcessUncertain(error) || activated && snapshot.signal.aborted;
                const state = uncertain ? 'outcome_unknown' : code === 'cancelled' ? 'cancelled' : 'failed';
                let failed: DeploymentMachineResultV1 = { ...previous, machineId: host.machineId, installationId: input.installationId,
                    steps: activated ? [...(previous?.steps ?? []).filter(step => step.id !== input.phase), {
                        id: input.phase, label: restored ? 'Restore previous deployment' : 'Deploy services', state,
                    }] : previous?.steps ?? [],
                    actionOperationId: receipt.deployment.actionOperationId,
                    activation: restored ? previous?.activation ?? 'pending' : state,
                    health: activated && !uncertain && !(restored && nativeRemoved)
                        ? 'unhealthy' : previous?.health ?? 'unknown',
                    incumbentStopped,
                    ...(restored ? { restoration: uncertain ? 'outcome_unknown' : 'failed' } : {}) };
                if (!restored && (nativeRemoved || cleanupFailure)) {
                    failed = recordOwnServerCandidateCleanup(nativeRemoved
                        ? { ...failed, currentDeploymentId: undefined, health: 'unknown' } : failed, cleanupFailure ? 'failed' : 'succeeded');
                }
                if (cleanupFailure && prepared.stageOutput) {
                    const reason = cleanupFailure.failureCause?.errorCode ?? cleanupFailure.errorCode;
                    prepared.stageOutput.appendRedacted('stderr', Buffer.from(`\nCandidate cleanup failed (${reason}).\n`));
                }
                const projected = failure(uncertain ? 'outcome_unknown' : code, error);
                if (snapshot.signal.aborted && !activated) return projected;
                const receiptFailure = projectDeploymentReceiptFailure(projected, input.phase === 'restore' ? 'restore' : 'activate');
                const imageCleanup = DeploymentNativeCleanupWarningV1Schema.safeParse({
                    machineId: host.machineId, code: native?.nativeImageCleanupWarning,
                }).data;
                const written = await stage(failed, { ...receiptFailure, code,
                    ...(imageCleanup ? { nativeCleanupWarnings: [imageCleanup] } : {}) });
                if (!written.ok) return written;
                if (!cleanupFailure) return projected;
                return { ...projected, details: {
                    ...(projected.details && typeof projected.details === 'object' ? projected.details : {}),
                    cleanupFailure: {
                        code: cleanupFailure.errorCode, phase: 'cleanup',
                        ...(cleanupFailure.failureCause ? { failureCause: cleanupFailure.failureCause } : {}),
                    },
                } };
            } finally {
                await settleCleanup('Expected service stops end', () => markOwnStops([]));
                await settleCleanup('Incumbent activation dispose', () => incumbent?.dispose());
                if (retainedProject !== retained?.project) {
                    await settleCleanup('Retained candidate project dispose', () => retainedProject?.dispose());
                }
                await settleCleanup('Retained project dispose', () => retained?.project.dispose());
                await settleCleanup('Retained source abort', () => retained?.source.abort());
                await settleCleanup('Retained runtime release', () => retained?.releaseRuntime());
                await settleCleanup('Candidate project dispose', () => candidate?.dispose());
                await settleCleanup('Prepared project dispose', () => prepared.project.dispose());
                if (abortSourceOnExit) {
                    await settleCleanup('Prepared source abort', () => prepared.source.abort());
                }
                await settleCleanup('Prepared runtime release', () => prepared.releaseRuntime());
                await settleCleanup('Prepared stage output close', () => prepared.stageOutput?.close());
            }
        } catch (error) { return failure(failureCode(error, request.context.signal?.aborted === true), error); }
    }
    async function execute(request: OwnServerDeploymentRequest, openEnvironment?: () => Promise<DeploymentEnvironmentDetailV1>): Promise<OwnServerDeploymentResult> {
        try {
            const readAlertDelivery = () => readEnvironmentAlertDeliveryForHost(host, request.input.environmentId,
                request.context.signal ?? host.signal ?? new AbortController().signal);
            const openedEnvironment = openEnvironment?.();
            const reading = read(request, 'activate', { environment: openedEnvironment });
            const [snapshot, alertDelivery] = await Promise.all([
                reading,
                // Start host-account alert I/O only once the requester has opened
                // the Environment. The daemon's receipt read can overlap it.
                (openedEnvironment ?? reading).then(readAlertDelivery),
            ]);
            const result = await executeOwnServerRollout(host.dispatchMember ? host : { ...host, dispatchMember: executeMember }, request, {
                ...snapshot, environment: snapshot.admittedEnvironment,
                link: { ...snapshot.link, revision: snapshot.currentLinkRevision },
            });
            let settled: Parameters<typeof publishSettlementNotice>[2];
            const nativeCleanupWarnings: DeploymentNativeCleanupWarningV1[] = [];
            // Local success cannot authorize retention. Reopen the settled
            // aggregate and its current uniform pointer before dispatching it.
            // Notice admission consumes this same fresh pair without reopening Source access.
            if (!result.ok || ['succeeded', 'running_unverified', 'failed'].includes(result.state)) {
                try {
                    const [environment, receipt] = await Promise.all([
                        host.readEnvironment({ environmentId: request.input.environmentId, context: request.context }),
                        host.readReceipt({ environmentId: request.input.environmentId, deploymentId: request.receipt.deploymentId, context: request.context }),
                    ]);
                    settled = { environment, receipt };
                    const link = environment.targetLinks.find(value => value.targetLink.id === request.input.targetLinkId)?.targetLink;
                    if (result.ok && link?.activeDeploymentId && readDeploymentUniformTargetLinkRevisionV1({ deploymentId: link.activeDeploymentId, targetLink: link, content: receipt.content }) !== null) {
                        const placements = new Map(link.members.map(member => [member.machineId, member]));
                        const builder = receipt.deployment.acceptedExecution?.builder;
                        if (builder && !placements.has(builder.machineId)) placements.set(builder.machineId, { ...builder, state: 'active' });
                        const activeDeploymentId = link.activeDeploymentId;
                        const cleanedMembers = await Promise.allSettled([...placements.values()].map(async member => {
                            const child = { request, machineId: member.machineId, installationId: member.installationId,
                                settledTargetLinkRevision: link.revision, settledDeploymentRevision: receipt.deployment.revision,
                                activeDeploymentId,
                                ...(member.machineId === host.machineId ? { settled: { environment, receipt } } : {}) };
                            return host.dispatchRetention ? await host.dispatchRetention(child) : await retain(child);
                        }));
                        for (const cleaned of cleanedMembers) {
                            if (cleaned.status === 'rejected') logger.infoFile('[Deployment] Source retention did not complete', { code: codeOf(cleaned.reason) });
                            else if (!cleaned.value.ok) logger.infoFile('[Deployment] Source retention did not complete', { code: cleaned.value.errorCode });
                            else if (cleaned.value.nativeCleanupWarnings) nativeCleanupWarnings.push(...cleaned.value.nativeCleanupWarnings);
                        }
                    }
                } catch (error) { logger.infoFile('[Deployment] Source retention did not complete', { code: codeOf(error) }); }
            }
            await publishSettlementNotice(request, snapshot, settled, alertDelivery);
            // The native refusal links the incumbent operation. The stored
            // receipt projects failure facts but cannot replace that link.
            if (!result.ok && result.errorCode === 'effect_in_progress') return result;
            const knownFailure = settled?.receipt.deployment.state === 'failed' ? settled.receipt.content.failure : undefined;
            if (knownFailure && settled) {
                const cleanupFailed = settled.receipt.content.machineResults.some(row => row.steps.some(step =>
                    step.id === OWN_SERVER_CANDIDATE_CLEANUP_STEP_ID && (step.state === 'failed' || step.state === 'outcome_unknown')));
                const errorCode = knownFailure.code;
                const cleanupFailure = result.cleanupFailure ?? (!result.ok && cleanupFailed ? { code: result.errorCode, phase: 'cleanup' as const,
                    ...(result.failureCause ? { failureCause: result.failureCause } : {}) } : undefined);
                const details = DeploymentExecutionFailureDetailsV1Schema.parse({ serverId: host.serverId,
                    environmentId: settled.receipt.deployment.environmentId, targetLinkId: settled.receipt.deployment.targetLinkId,
                    deploymentId: settled.receipt.deployment.id, failure: knownFailure,
                    logsAvailable: projectDeploymentReceiptFactsV1(settled.receipt).logs.length > 0,
                    ...(nativeCleanupWarnings.length ? { nativeCleanupWarnings } : {}),
                    ...(cleanupFailure ? { cleanupFailure } : {}),
                });
                return { ok: false, errorCode,
                    error: `${errorCode} (${knownFailure.phase})${cleanupFailed ? '; candidate cleanup failed' : ''}`,
                    details, ...(knownFailure.failureCause ? { failureCause: knownFailure.failureCause } : {}),
                    ...(typeof knownFailure.effectAttempted === 'boolean' ? { effectAttempted: knownFailure.effectAttempted } : {}) };
            }
            const previewCleanup = settled?.receipt.content.ownServer?.previewCleanup;
            return result.ok ? { ...result,
                ...(result.state === 'succeeded' && previewCleanup ? { previewCleanup } : {}),
                ...(nativeCleanupWarnings.length ? { nativeCleanupWarnings } : {}),
            } : result;
        } catch (error) { return failure(failureCode(error, request.context.signal?.aborted === true), error); }
    }
    return Object.freeze({ review, execute, reviewMember, executeMember, stageMember, retain, restore, backup });
}
