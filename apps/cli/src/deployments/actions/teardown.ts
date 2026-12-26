import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod/mini';
import type { ActionExecutorContext, DeploymentReceiptResultV1 } from '@happier-dev/protocol';
import { type DeploymentEnvironmentDetailV1, type DeploymentReceiptDetailV1 } from '@happier-dev/deployments/contracts/v1';
import { DEPLOYMENT_TEARDOWN_STEPS_V1, DeploymentTeardownStepProofV1Schema, type DeploymentTeardownResourceV1, type DeploymentTeardownStepProofV1, type DeploymentTeardownStepV1 } from '@happier-dev/protocol/deployments/deploymentTeardownContentV1';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import type { DeploymentTeardownEnvironmentPartialDetailsV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { projectDeploymentTransitionOutcomeUnknownForHost } from '../deploymentTransitionResult';
import { projectDeploymentReceiptFailure } from '../deploymentFailure';
import { DeploymentNativeCleanupWarningV1Schema } from '@happier-dev/protocol/deployments/deploymentReceiptResultV1';
import type { DeploymentReceiptDispatchV1 } from '../createCliDeploymentActionDeps';
import type { OwnServerDeploymentReceipt, OwnServerDeploymentTargetHostInput, OwnServerDeploymentTransition } from '../targets/ownServer/ownServerDeploymentTarget';

type Result = DeploymentReceiptResultV1 | ActionExecuteFailure;
export type DeploymentTeardownBoundaryRequest = Readonly<{
    environmentId: string;
    targetLinkId: string;
    deploymentId: string;
    actionOperationId: string;
    machineId: string;
    installationId: string;
    step: DeploymentTeardownStepV1;
    resources: readonly DeploymentTeardownResourceV1[];
    context: ActionExecutorContext;
}>;
export const DeploymentTeardownObservationSchema = z.union([
    z.strictObject({ kind: z.literal('proved'), resources: DeploymentTeardownStepProofV1Schema.shape.resources,
        reason: DeploymentTeardownStepProofV1Schema.shape.reason }),
    z.strictObject({ kind: z.literal('needed') }),
    z.strictObject({ kind: z.enum(['unknown', 'failed']), reason: z.string().check(z.minLength(1)) }),
]);
export type DeploymentTeardownObservation = z.infer<typeof DeploymentTeardownObservationSchema>;

/** Each implementation delegates to its real resource owner. Absence is unsupported,
 * never an assumption that an unimplemented removal already happened. */
export type DeploymentTeardownBoundary = Readonly<{
    observe(request: DeploymentTeardownBoundaryRequest): Promise<DeploymentTeardownObservation>;
    execute(request: DeploymentTeardownBoundaryRequest): Promise<DeploymentTeardownObservation>;
}>;

const failure = (errorCode: string): ActionExecuteFailure => ({ ok: false, errorCode, error: errorCode });

function projectNativeCleanupWarnings(proofs: readonly DeploymentTeardownStepProofV1[]) {
    const nativeCleanupWarnings = proofs.flatMap(proof => {
        if (proof.step !== 'removeTarget' || proof.state !== 'succeeded' || !proof.reason) return [];
        const parsed = DeploymentNativeCleanupWarningV1Schema.safeParse({ machineId: proof.machineId, code: proof.reason });
        return parsed.success ? [parsed.data] : [];
    });
    return nativeCleanupWarnings.length ? { nativeCleanupWarnings } : {};
}

export function isDeploymentTeardownSettled(state: DeploymentReceiptDetailV1['deployment']['state']): boolean {
    return state === 'succeeded' || state === 'cancelled';
}

/** A known failed step may retry under the same admitted receipt. Unknown
 * effects retain their state until the resource owner proves completion. */
export async function resumeDeploymentTeardownReceiptForHost(input: Readonly<{
    request: Extract<DeploymentReceiptDispatchV1, { actionId: 'deployments.teardown' }>;
    receipt: DeploymentReceiptDetailV1;
    writeTransition: OwnServerDeploymentTargetHostInput['writeTransition'];
}>): Promise<Result | null> {
    const { request, receipt } = input;
    if (isDeploymentTeardownSettled(receipt.deployment.state)) return null;
    if (request.context.operationAcceptance?.operationId !== receipt.deployment.actionOperationId) return failure('deployment_conflict');
    if (receipt.deployment.cancelRequestedAtMs !== undefined || request.context.signal?.aborted) return failure('cancelled');
    if (receipt.deployment.state !== 'failed') return null;
    return input.writeTransition({ environmentId: request.input.environmentId, deploymentId: receipt.deployment.id,
        receiptHeader: receipt.deployment, expectedRevision: receipt.deployment.revision,
        state: 'running', content: receipt.content, context: request.context });
}
const kinds: Record<DeploymentTeardownStepV1, readonly DeploymentTeardownResourceV1['kind'][]> = {
    admit: [], settleDeploy: [], removeTarget: ['workload', 'network', 'data', 'providerResource'], removeDomain: ['domain'],
    removeRelease: ['release'], withdrawBindings: ['binding'], verify: ['workload', 'network', 'data', 'domain', 'release', 'binding', 'providerResource'],
};

export function selectDeploymentTeardownStepResources(input: Readonly<{
    resources: readonly DeploymentTeardownResourceV1[]; step: DeploymentTeardownStepV1; machineId: string;
    allMachines: boolean;
}>): DeploymentTeardownResourceV1[] {
    return input.resources.filter(resource => kinds[input.step].includes(resource.kind)
        && (resource.machineId === input.machineId || resource.machineId === undefined && input.allMachines));
}

/** One finite continuation, invoked by the deployment Action carrier. No loop,
 * queue or alternate progress store survives the request. */
export function createDeploymentTeardownExecutor(host: Pick<OwnServerDeploymentTargetHostInput,
    'serverId' | 'machineId' | 'readEnvironment' | 'readReceipt' | 'writeTransition'> & Readonly<{
        boundary?: DeploymentTeardownBoundary;
    }>) {
    return async (request: DeploymentReceiptDispatchV1, openedEnvironment?: DeploymentEnvironmentDetailV1,
        admittedReceipt?: OwnServerDeploymentReceipt): Promise<Result> => {
        if (request.actionId !== 'deployments.teardown') return failure('unsupported_action');
        // The installed target must advertise actual owned-removal producers.
        // A missing producer cannot mark a receipt running or remove anything.
        if (!host.boundary) return failure('unsupported_action');
        const boundary = host.boundary;
        const read = () => host.readReceipt({ environmentId: request.input.environmentId,
            deploymentId: request.receipt.deploymentId, context: request.context });
        const [receiptResult, environmentResult] = await Promise.allSettled([
            admittedReceipt ?? read(),
            openedEnvironment !== undefined
                ? Promise.resolve(openedEnvironment)
                : host.readEnvironment({ environmentId: request.input.environmentId,
                    targetLinkId: request.input.targetLinkId, context: request.context }),
        ]);
        if (receiptResult.status === 'rejected') throw receiptResult.reason;
        if (environmentResult.status === 'rejected') throw environmentResult.reason;
        let receipt = receiptResult.value;
        const environment = environmentResult.value;
        const link = environment.targetLinks.find(item => item.targetLink.id === request.input.targetLinkId)?.targetLink;
        const selected = environment.targetLinks.find(item => item.targetLink.id === environment.environment.runtimeTargetLinkId)?.targetLink;
        const intent = receipt.content.teardown;
        if (receipt.deployment.state === 'queued' && receipt.deployment.revision === 1 && intent?.proofs.length) {
            return failure('deployment_invalid');
        }
        if (request.input.serverId !== host.serverId || !link || !intent || receipt.deployment.operation !== 'teardown'
            || receipt.deployment.environmentId !== request.input.environmentId || receipt.deployment.targetLinkId !== link.id
            || intent.targetLinkRevision + (receipt.deployment.state === 'succeeded'
                && intent.machines.length === link.machines.length ? 1 : 0) !== link.revision
            || intent.reason !== request.input.reason
            || !isDeepStrictEqual(intent.machines.map(member => member.machineId), request.input.machines ?? link.machines)
            || intent.machines.some(member => !link.members.some(current => current.machineId === member.machineId
                && current.installationId === member.installationId))
            || (selected && selected.id !== link.id && intent.machines.some(member => selected.machines.includes(member.machineId)))) return failure('deployment_conflict');
        const result = (): DeploymentReceiptResultV1 => ({ ok: true, environmentId: receipt.deployment.environmentId,
            revision: environment.environment.revision, deploymentId: receipt.deployment.id,
            deploymentRevision: receipt.deployment.revision, state: receipt.deployment.state,
            ...projectNativeCleanupWarnings(intent.proofs) });
        if (isDeploymentTeardownSettled(receipt.deployment.state)) return result();
        if (!admittedReceipt) {
            const resumed = await resumeDeploymentTeardownReceiptForHost({ request, receipt, writeTransition: host.writeTransition });
            if (resumed) {
                if (!resumed.ok || 'kind' in resumed) return resumed;
                receipt = { ...receipt, deployment: { ...receipt.deployment, state: resumed.state, revision: resumed.deploymentRevision } };
            }
        }
        let observedProofs: DeploymentTeardownStepProofV1[] = [];
        const intentBasis = { ...intent, proofs: [] };
        const checkCheckpoint = () => {
            if (receipt.deployment.cancelRequestedAtMs !== undefined || receipt.deployment.state === 'cancelled'
                || request.context.signal?.aborted) return failure('cancelled');
            if (!receipt.content.teardown || !isDeepStrictEqual({ ...receipt.content.teardown, proofs: [] }, intentBasis)) {
                return failure('deployment_conflict');
            }
            return null;
        };

        const write = async (state: OwnServerDeploymentTransition['state'], proof?: DeploymentTeardownStepProofV1,
            recordedFailure?: DeploymentReceiptDetailV1['content']['failure']) => {
            const current = receipt.content.teardown!;
            const updates = proof ? [...observedProofs, proof] : observedProofs;
            const proofs = updates.length ? [...current.proofs.filter(item => !updates.some(update =>
                update.step === item.step && update.machineId === item.machineId)), ...updates] : current.proofs;
            const { failure: _failure, ...withoutFailure } = receipt.content;
            // A new proof replaces the previous cause. Equal uncertainty passes
            // its retained failure explicitly, so replay stays quiet.
            const currentContent = state === 'succeeded' || (updates.length && !recordedFailure) ? withoutFailure
                : recordedFailure ? { ...receipt.content, failure: recordedFailure } : receipt.content;
            const content = updates.length ? { ...currentContent, teardown: { ...current, proofs } } : currentContent;
            if (state === receipt.deployment.state && isDeepStrictEqual(content, receipt.content)) {
                // Reusing a checkpoint skips Home's revision check. Refresh
                // the receipt before proceeding.
                receipt = await read();
                return null;
            }
            const teardownProof: OwnServerDeploymentTransition['teardownProof'] = state === 'succeeded'
                ? { targetLinkRevision: intent.targetLinkRevision, machines: intent.machines, workloadAbsent: true,
                    steps: [...DEPLOYMENT_TEARDOWN_STEPS_V1],
                    retainedProviderResource: intent.resources.some(resource => resource.disposition === 'retain' && resource.kind === 'providerResource') }
                : undefined;
            const finalRemoval = state === 'succeeded' && request.input.removeEnvironment === true;
            const response = await host.writeTransition({ environmentId: receipt.deployment.environmentId,
                deploymentId: receipt.deployment.id, receiptHeader: receipt.deployment, expectedRevision: receipt.deployment.revision,
                state, content, context: request.context,
                ...(teardownProof ? { teardownProof } : {}),
            }).catch(error => {
                if (finalRemoval) return projectDeploymentTransitionOutcomeUnknownForHost(error);
                throw error;
            });
            if (!response.ok) {
                if (response.errorCode === 'deployment_conflict') {
                    const latest = await read().catch(() => undefined);
                    if (latest?.deployment.cancelRequestedAtMs !== undefined) return failure('cancelled');
                }
                if (!finalRemoval) return response;
                const details: DeploymentTeardownEnvironmentPartialDetailsV1 = {
                    environmentId: request.input.environmentId, step: 'removeEnvironment', partial: true,
                    requiredFact: 'environmentRemoval',
                    remedy: 'Check whether the Environment still exists. If it remains, resolve the Home removal failure and retry Stop and remove.',
                };
                return { ...response, details };
            }
            // Committed removal makes the Environment unreadable. The signed
            // transition response is the final outcome, including its removal fact.
            if (state === 'succeeded') return { ...response, ...projectNativeCleanupWarnings(proofs) };
            receipt = { ...receipt, content, deployment: { ...receipt.deployment,
                state: response.state, revision: response.deploymentRevision } };
            observedProofs = [];
            return null;
        };
        for (const member of intent.machines) {
            for (const step of DEPLOYMENT_TEARDOWN_STEPS_V1) {
                const invalidCheckpoint = checkCheckpoint();
                if (invalidCheckpoint) return invalidCheckpoint;
                const prior = receipt.content.teardown!.proofs.find(proof => proof.machineId === member.machineId && proof.step === step);
                const resources = selectDeploymentTeardownStepResources({ resources: intent.resources, step,
                    machineId: member.machineId, allMachines: intent.machines.length === link.machines.length });
                const expected = resources.map(resource => ({ resourceId: resource.id,
                    disposition: resource.disposition === 'retain' ? 'retained' as const : 'absent' as const }));
                const complete = (proof: DeploymentTeardownStepProofV1['resources']) => proof.length === expected.length
                    && new Set(proof.map(resource => resource.resourceId)).size === proof.length
                    && expected.every(resource => proof.some(observed => observed.resourceId === resource.resourceId
                        && observed.disposition === resource.disposition));
                if (prior?.state === 'succeeded' && complete(prior.resources)) continue;
                const operation = { environmentId: receipt.deployment.environmentId, targetLinkId: link.id,
                    deploymentId: receipt.deployment.id, actionOperationId: receipt.deployment.actionOperationId,
                    ...member, step, resources, context: request.context };
                let observed: DeploymentTeardownObservation;
                let failureCause: ActionExecuteFailure['failureCause'];
                try { observed = await boundary.observe(operation); }
                catch (error) {
                    failureCause = normalizeActionExecutorThrownError(error, 'deployment.teardown.observe').failureCause;
                    observed = { kind: 'unknown', reason: failureCause?.errorCode ?? 'observation_unavailable' };
                }
                const executesRemoval = observed.kind === 'needed';
                if (executesRemoval) {
                    const started = await write('running', { step, ...member, state: 'running', resources: [] });
                    if (started) return started;
                    const interrupted = checkCheckpoint();
                    if (interrupted) return interrupted;
                    try { observed = await boundary.execute(operation); }
                    catch (error) {
                        failureCause = normalizeActionExecutorThrownError(error, 'deployment.teardown.execute').failureCause;
                        observed = { kind: 'unknown', reason: failureCause?.errorCode ?? 'removal_unproved' };
                    }
                }
                if (observed.kind === 'proved') {
                    if (!complete(observed.resources)) observed = { kind: 'unknown', reason: 'resource_proof_incomplete' };
                }
                if (observed.kind === 'proved') {
                    const proof: DeploymentTeardownStepProofV1 = { step, ...member, state: 'succeeded',
                        resources: observed.resources, ...(observed.reason ? { reason: observed.reason } : {}) };
                    if (executesRemoval) {
                        const saved = await write('running', proof);
                        if (saved) return saved;
                    } else {
                        observedProofs.push(proof);
                    }
                } else {
                    const state = observed.kind === 'failed' ? 'failed' : 'outcome_unknown';
                    const reason = observed.kind === 'needed' ? 'removal_unproved' : observed.reason;
                    const retainedFailure = prior?.state === 'outcome_unknown' && observed.kind === 'unknown'
                        && prior.reason === observed.reason ? receipt.content.failure : undefined;
                    const cause = failureCause ?? retainedFailure?.failureCause;
                    const failureResult: ActionExecuteFailure = { ok: false,
                        errorCode: state === 'failed' ? 'deployment_failed' : 'outcome_unknown',
                        error: `${step}: ${state}`, ...(cause ? { failureCause: cause } : {}) };
                    const saved = await write(state, { step, ...member, state, resources: [],
                        reason }, failureCause ? projectDeploymentReceiptFailure(failureResult, 'cleanup') : retainedFailure);
                    const { ok: _ok, ...receiptDetails } = result();
                    return saved ?? { ...failureResult, details: { ...receiptDetails, step, reason } };
                }
            }
        }
        const interrupted = checkCheckpoint();
        if (interrupted) return interrupted;
        // Home only permits reconciled teardown to leave outcome_unknown through running.
        if (receipt.deployment.state === 'outcome_unknown') {
            const resumed = await write('running');
            if (resumed) return resumed;
        }
        return await write('succeeded') ?? result();
    };
}
