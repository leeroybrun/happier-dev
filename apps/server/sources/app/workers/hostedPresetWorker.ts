import type { Prisma } from '@prisma/client';
import { HostedKeyMissingError, openHostedProvider, openManagedMachineProviderEffectHost, runHostedGuestBootstrap, runManagedMachineProviderSandboxProvision } from './hostedMachineProviderEffectHost';
import { ManagedMachineNativeRefusal } from '@happier-dev/cli-common/machines/managed/controllerErrors';
import { isFundedHostedMachine, isHomeProvidedMachine, isManagedMachineObservedAsleep, readHostedCredentialRef, type HostedCredentialRef } from '@/app/machines/managed/managedMachineProjection';
import { MANAGED_POWER_SET_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { ManagedMachinePresetStoredContentV1Schema } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentV1';
import {
    HOSTED_SANDBOX_DELETE_AFTER_MS,
    isManagedOpaquePresetMachineV1,
    type ManagedHostedLifecycleV1,
    type ManagedMachineV1,
} from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { HOSTED_LAUNCH_REQUIRES_PLAIN_PRESET } from '@happier-dev/protocol/machines/managed/managedRefusalCodeV1';
import { digestManagedControllerPresetContentV1, projectManagedOpaquePresetAcquireResultV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { prepareManagedOpaquePresetReportV1 } from '@happier-dev/cli-common/machines/managed/presetAcquire';
import { randomBytes } from 'node:crypto';
import { reportManagedAcquire, submitManagedAcquire } from '@/app/machines/managed/managedMutations';
import { invalidateManagedMachineInTx, ManagedMachineError, projectManagedMachine, readHeldRunStart, readManagedAdmissionState, readManagedCurrentRequestId, readManagedJsonEqualityOperand, readManagedOpaquePresetContent, readStoredOpaquePresetLaunch, type StoredManagedMachine } from '@/app/machines/managed/managedRows';
import { destroyHostedPresetMachine, HostedMachineGoneError, readHostedNativeTarget, reconcileMayExistHostedPresetOrphan, settleGoneHostedMachine, settleActiveHostedSandboxLeaseForMachineInTx } from '@/app/machines/managed/hostedMachineCleanup';
import { settleManagedHomeCreationInTx } from '@/app/machines/managed/managedCreationBirth';
import { machinePresetOccupiedSlotsWhere } from '@/app/machines/managed/machinePresetService';
import { hasMachineWorkSinceInTx, readHomeStartWakeTargetsInTx, readHomeUsageLimitResetsInTx } from '@/app/machines/managed/managedWake';
import { markPendingActivationFailed } from '@/app/session/pending/pendingMessageService';
import { emitPendingChanged } from '@/app/session/pending/publishPendingMutation';
import { readErasingAccounts } from '@/app/account/erasure/accountErasureIntent';
import { readAccountsPlanLapseStateInTx } from '@/app/plans/accountPlanEntitlement';
import {
    areHostedSandboxHoursUsedUpInTx,
    beginHostedSandboxLeaseInTx,
    releaseHostedSandboxHold,
    extendHostedSandboxLeaseInTx,
    extractHostedSandboxProviderResourceId,
    readPendingHostedSandboxReservation,
    recordHostedSandboxResourceInTx,
    sandboxReserveTx,
    SandboxCreditError,
    settleHostedSandboxLeaseInTx,
} from '@/app/sandboxes/sandboxLedger';
import { loadHomeCompute, moveHoldToNextHomeProviderInTx, moveToNextHomeProviderInTx, recordHomeProviderRefusalInTx, reopenHomeComputerInTx, reserveHomeComputerInTx,
    selectHomeComputeProviderInTx } from '@/app/sandboxes/homeComputeProviders';
import { AcquireResultV1Schema } from '@happier-dev/protocol/machines/managed/providerFactsV1';
import { HostedTermsOptInRequiredError } from '@/app/legal/termsAcceptance';
import { isTerminalAutomationRunState } from '@/app/automations/automationTypes';
import type { MachineAutomationRunSecretGrantV1 } from '@happier-dev/protocol/automations/automationApiV3';
import type { HappierJsonExecutor } from '@happier-dev/cli-common/systemTasks';
import { createHomeConnectionDescriptorContinuityStoreForServer } from '@/app/features/homeConnectionDescriptorContinuity';
import { readRequiredAuthenticatedHomeConnectionDescriptor } from '@/app/features/homeConnectionDescriptorPublication';
import { readServerGuestCliIdentity } from '@/app/runtime/serverRelease';
import {
    PRIVATE_PROVISION_BROKER_OPERATION_HTTP_PATH_V1,
    derivePrivateProvisionBrokerIdsV1,
    readPrivateProvisionLatestEndV1,
    PrivateProvisionBrokerOperationCompletionAcceptedV1Schema,
    PrivateProvisionBrokerOperationResultV1Schema,
    type PrivateProvisionBrokerOperationCompletionV1,
    type PrivateProvisionBrokerOperationRequestV1,
} from '@happier-dev/protocol/machines/managed/privateProvisionBrokerV1';
import { submitPrivateBrokerRequest } from '@/app/deployments/privateBroker/submitPrivateBrokerOperation';
import { createHostedMachineMaterializer, hostedMachineProvisionerTargets, readHostedMachineProvisionerTargetKey } from './hostedMachineProvisionerTargets';
import { findHostedGuestUpdate, startHostedGuest, updateHostedGuest } from './hostedGuestUpdate';
import { openHostedServerGuest, readHostedHomeAddress } from './hostedServerGuest';
import { decodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { isJsonObject } from '@happier-dev/protocol/json/strictJsonValue';
import { readCurrentServerIdentityId } from '@/app/serverIdentity/serverIdentity';
import { portableQueryChunks, portableQueryMaxChunkSize } from '@/storage/portableQueryChunks';
import {
    admitHostedPresetSandbox,
    assertHomeCreationPendingInTx,
    assertHostedPlainGuestAccessInTx,
    assertHostedPresetRunStillQueuedInTx,
    bindHostedPresetSandboxToAutomationRunInTx,
    enrollHostedPresetSandboxInTx,
    findAndClaimStoppedHostedPresetMachineInTx,
    findReusableHostedPresetMachineCandidateInTx,
    findSilentHostedPresetMachineInTx,
    issueHostedPresetControllerJobCapabilityInTx,
    openHostedPresetSandboxEscrowInTx,
    readHostedPresetAutomationRunJobsInTx,
    readHostedPresetReadyPlacementInTx,
    isNeverReportedMachine,
    readPendingHomeCreationsInTx,
    type HostedPresetControllerJobCapability,
    type HostedReadyPlacementV1,
} from '@/app/machines/managed/hostedPresetController';
import { isMachineReachableV1 } from '@happier-dev/protocol/machines/machineReachabilityV1';
import { serializeMachinePresence } from '@/app/machines/machineSerialization';
export type { HostedReadyPlacementV1 };
type HostedReadyRunGrant = MachineAutomationRunSecretGrantV1 & { originProof?: unknown };
import { inReadSnapshot, inTx, type Tx } from '@/storage/inTx';
import { db } from '@/storage/db';
import { jsonPathEquals } from '@/storage/jsonPathFilter';
import { RetentionV1Schema, type RetentionV1 } from '@happier-dev/protocol/machines/managed/retentionV1';
import { DEFAULT_MACHINE_UNUSED_RETENTION_MS_V1, resolveMachineRetentionNativeIntentV1, resolveMachineWakeNativeIntentV1 } from '@happier-dev/protocol/machines/managed/resolveMachineRetentionPolicyV1';
import {
    MachineProvisionerObservationV1Schema,
    MachineProvisionerPowerResultV1Schema,
    MachineProvisionerRenewResultV1Schema,
} from '@happier-dev/protocol/plugins/contributions/machineProvisioners';
import { resolvePresenceTimeoutConfig } from '@/app/presence/timeout';
import { MANAGED_SERVER_ENROLLMENT_IDENTITY_V1 } from '@happier-dev/protocol/machines/managed/enrollmentIdentityV1';
import { readMachinePoolSpareComputers, takesMachinePoolWork } from '@/app/machines/pools/machinePoolPresetMembers';
import { decideHostedMachineLifecycle } from './hostedMachineLifecycleDecision';
import { recordRenewedPrivateProvisionReceiptInTx, reportManagedStoppedObservationInTx, submitHomeManagedStopInTx, updateManagedHostedLifecycleInTx, withdrawHomeManagedStopInTx } from '@/app/machines/managed/managedMutations';
import { warn } from '@/utils/logging/log';
import { failAutomationRunWithoutContentInTx } from '@/app/automations/automationRunSucceeded';
import { automationRunCustodyTerminalWhere } from '@/app/automations/automationCrudService';
import { WORKFLOW_RUN_MACHINE_HOURS_USED_V1, WORKFLOW_RUN_MACHINE_TIME_LIMIT_V1, WORKFLOW_RUN_PRESET_LIMIT_WAIT_V1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { setQueuedWorkflowRunWaitInTx } from '@/app/workflows/workflowRunService';
import { readActionErrorCodeV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { settleRunsOfEndedManagedMachineInTx } from '@/app/automations/automationMachineAssignmentRemoval';
import { renewPrivateProvisionBrokerReceipt, submitPrivateProvisionLifecycle, throwPrivateProvisionRefusal } from '@/app/machines/managed/readPrivateProvisionBrokerReceipt';
import { prepareHostedRestrictedWorkflowReadyGrant } from '@/app/automations/automationArmingGrant';
import { subscribeHostedPresetWake, type HostedPresetWakeHint } from '@/app/automations/automationScheduleWake';

export type HostedPresetSandboxProvisioner = (input: Readonly<{
    job: HostedPresetControllerJobCapability;
    managed: Awaited<ReturnType<typeof admitHostedPresetSandbox>>['machine'];
    presetContent?: Extract<Awaited<ReturnType<typeof admitHostedPresetSandbox>>, { presetContent: unknown }>['presetContent'];
    signal: AbortSignal;
}>) => Promise<Omit<Parameters<typeof enrollHostedPresetSandboxInTx>[1], 'job' | 'managedId' | 'privateProvision'> & Readonly<{
    nativeExecutor?: HappierJsonExecutor;
    service?: boolean;
    close?(): Promise<void>;
}>>;

const hostedLifecyclePageSize = 32;
const DEFAULT_HOSTED_SANDBOX_MAX_LEASE_SECONDS = 3600;
const LASTING_HOSTED_STOP_REFUSAL_CODES = new Set(['resource_absent_under_current_key', 'credential_unavailable', 'computer_unreadable', 'computer_key_unavailable',
    'automation_resource_consent_required', 'automation_rearm_required', 'connected_service_credential_reconnect_required']);
const DETERMINISTIC_HOSTED_PRESET_MANAGED_REFUSAL_CODES = new Set<ManagedMachineError['code']>([
    'invalid_request',
    'permission_denied',
    'team_seat_required',
    'account_mode_mismatch',
    'acquisition_disabled',
    'cloud_runs_required',
    'preset_not_found',
    'preset_archived',
    HOSTED_LAUNCH_REQUIRES_PLAIN_PRESET,
    'automation_rearm_required',
    'automation_resource_consent_required',
    'credential_unavailable',
    'terms_acceptance_required',
    'no_trusted_machine_online',
]);

function isHostedSandboxLeaseUsable(
    lease: Readonly<{ status: string; expiresAt: Date }>,
    nowMs: number,
): boolean {
    return (lease.status === 'reserved' || lease.status === 'running') && lease.expiresAt.getTime() > nowMs;
}

function buildStoppedHostedLifecycle(stoppedAt: number, deleteAt = stoppedAt + HOSTED_SANDBOX_DELETE_AFTER_MS, lapsedAt?: number): ManagedHostedLifecycleV1 {
    return { state: 'stopped', stoppedAt, deleteAt, ...(lapsedAt !== undefined ? { lapsedAt } : {}) };
}

async function readHostedLifecyclePage(homeId: string, after?: string, machineIds?: readonly string[]) {
    const queryForEnrolled = (enrolledMachineId: Prisma.ManagedMachineWhereInput['enrolledMachineId']) =>
        db.managedMachine.findMany({
            where: { homeId, presetId: { not: null }, controllerMachineId: null, controllerInstallationId: null,
                creationState: 'active', archivedAt: null, allocation: 'bound',
                OR: [
                    { desired: 'start' },
                    { desired: 'stop', retention: jsonPathEquals(['effect'], 'delete') },
                    { desired: 'stop', launch: jsonPathEquals(['content', 'v', 'funding', 'kind'], 'home') },
                    { desired: 'stop', admittedInput: jsonPathEquals(['privateProvisionBroker', 'arm', 'funding', 'kind'], 'home') },
                    { desired: 'stop', desiredWhen: 'now', observation: jsonPathEquals(['power'], 'running') },
                    { desired: 'delete', desiredWhen: 'now' },
                ],
                enrolledMachineId,
                ...(after ? { id: { gt: after } } : {}) },
            orderBy: { id: 'asc' }, take: hostedLifecyclePageSize,
            select: { id: true, homeId: true, custodianAccountId: true, admittedActionRequestId: true,
                admittedInput: true, observation: true, cleanup: true, allocation: true,
                presetId: true, machinePoolId: true, launch: true, bootstrapCredentialRef: true, retention: true, createdAt: true,
                enrolledMachineId: true, desired: true, desiredWhen: true, intentRevision: true,
                enrolledMachine: { select: { accountId: true, accessClass: true, active: true, lastActiveAt: true, daemonStateVersion: true,
                    managedActivityKind: true, managedActivityIdleSince: true,
                    automationClaimedRuns: { where: { replyHandoffState: 'ready' },
                        select: { replyHandoffState: true } } } } },
        });
    if (!machineIds) return queryForEnrolled({ not: null });
    if (machineIds.length === 0) return [];
    if (machineIds.length === 1) return queryForEnrolled(machineIds[0]);
    if (machineIds.length <= portableQueryMaxChunkSize({ bindingsPerValue: 1, fixedBindings: 23 })) {
        return queryForEnrolled({ in: [...machineIds] });
    }
    const uniqueMachineIds = [...new Set(machineIds)];
    const collected: Awaited<ReturnType<typeof queryForEnrolled>> = [];
    for (const chunk of portableQueryChunks({ values: uniqueMachineIds, bindingsPerValue: 1, fixedBindings: 23 })) {
        collected.push(...await queryForEnrolled({ in: [...chunk] }));
    }
    collected.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return collected.slice(0, hostedLifecyclePageSize);
}
type HostedLifecycleRow = Awaited<ReturnType<typeof readHostedLifecyclePage>>[number];

/**
 * A Broker makes a computer for one Run. The computers here are those whose Run has ended. They are finished when no Session on
 * them is still answering. A turn's end follows its messages on the same way to the Home, so once it is here they are too.
 * A Session whose Agent asks its person isn't answering: the Run it asked for is over.
 * A Run that the person stopped waits for nothing: the computer may not hear of it, and only its deletion settles that Run.
 */
async function readBrokerComputersOfEndedRuns(rows: readonly HostedLifecycleRow[]): Promise<ReadonlyMap<string, 'answering' | 'finished'>> {
    const ended = new Map<string, 'answering' | 'finished'>();
    for (const chunk of portableQueryChunks({ values: rows, bindingsPerValue: 1, fixedBindings: 20 })) {
        const runs = new Map((await db.automationRun.findMany({ where: { id: { in: chunk.map(row => row.admittedActionRequestId) },
            OR: [automationRunCustodyTerminalWhere(), { state: 'cancelled' }] }, select: { id: true, state: true } })).map(run => [run.id, run.state]));
        for (const row of chunk) {
            const state = runs.get(row.admittedActionRequestId);
            if (state === undefined) continue;
            ended.set(row.id, state !== 'cancelled' && await db.session.findFirst({ where: { accountId: row.custodianAccountId,
                latestTurnStatus: { in: ['in_progress', 'waiting'] }, pendingPermissionRequestCount: 0, pendingUserActionRequestCount: 0,
                runtimeMachineTarget: jsonPathEquals(['machineId'], row.enrolledMachineId!) },
                select: { id: true } }) ? 'answering' : 'finished');
        }
    }
    return ended;
}

async function runHostedLifecycleNativeEffect(input: Readonly<{
    row: Pick<StoredManagedMachine, 'id' | 'homeId' | 'custodianAccountId' | 'admittedActionRequestId' | 'admittedInput' | 'launch' | 'presetId' | 'bootstrapCredentialRef' | 'createdAt'>;
    /** A function is done in the computer itself, such as starting its Happier. */
    effect: 'inspect' | 'renew' | 'stop' | 'start' | (() => Promise<void>); signal: AbortSignal; fetch: typeof fetch;
}>): Promise<number | 'stopped' | 'started' | undefined> {
    if (readManagedAdmissionState(input.row.admittedInput).privateProvisionBroker) {
        if (input.effect === 'inspect' || input.effect === 'renew') return undefined;
        if (typeof input.effect === 'function') throw new ManagedMachineNativeRefusal('provider_unavailable');
        const expected = input.effect === 'stop' ? 'stopped' : 'started';
        const result = await submitPrivateProvisionLifecycle(input.row, input.effect, input.signal);
        if (result.state !== expected) throw new ManagedMachineError('provider_unavailable');
        return expected;
    }
    const isSealed = readManagedAdmissionState(input.row.admittedInput).hostedTeardownCopyDataKeySealed !== undefined;
    const { provider: launchProvider, resource } = await readHostedNativeTarget(input.row) ?? {};
    const credentialRef = readHostedCredentialRef(input.row);
    if (!launchProvider || resource === undefined || !credentialRef) {
        if (input.effect === 'renew') return undefined;
        throw new ManagedMachineNativeRefusal(isSealed && resource === undefined ? 'computer_unreadable' : 'provider_unavailable');
    }
    const openedProvider = await openHostedProvider({
        managedId: input.row.id, requesterAccountId: input.row.custodianAccountId,
        requestId: input.row.admittedActionRequestId,
        pluginId: launchProvider.pluginId, localId: launchProvider.localId,
        credentialRef, made: true,
        ifSupported: provisioner => input.effect === 'renew' ? provisioner.actions?.renew
            : input.effect === 'inspect' ? provisioner.actions?.inspect
            : typeof input.effect === 'function' ? provisioner.actions?.acquire : provisioner.actions?.power,
    });
    if (!openedProvider) {
        if (input.effect === 'renew') return undefined;
        throw new ManagedMachineNativeRefusal('provider_unavailable');
    }
    const { target, provider, policy, credential, account } = openedProvider;
    const { provisioner, invoke } = openManagedMachineProviderEffectHost({
        plugin: provider.PLUGIN, pluginId: provider.PLUGIN.manifest.id, localId: target.localId,
        signal: input.signal, fetch: input.fetch, ...policy,
        bindMaterializer: context => createHostedMachineMaterializer(target, provider, credential, context, account),
    });
    // Providers word this failure differently, so the answer comes from the one question they all have: does it still exist?
    const inspectForAbsence = async (error?: unknown): Promise<void> => {
        const inspect = provisioner.actions?.inspect;
        if (inspect && !input.signal.aborted && readActionErrorCodeV1(error) !== 'credential_unavailable') {
            const seen = await invoke(inspect, { resource }).then(MachineProvisionerObservationV1Schema.parse).catch(() => undefined);
            if (seen?.availability === 'absent' && !input.signal.aborted) {
                // To another team's key every computer is absent, and this one may still be running.
                const { id, createdAt } = input.row;
                const keyUnchanged = await openedProvider.isKeyUnchangedSince(createdAt);
                if (input.signal.aborted) return;
                if (keyUnchanged) throw new HostedMachineGoneError(id, error);
                throw new ManagedMachineNativeRefusal('resource_absent_under_current_key', undefined, undefined, undefined, error);
            }
        }
    };
    if (input.effect === 'inspect') {
        await inspectForAbsence();
        return undefined;
    }
    const failed = async (error: unknown): Promise<never> => {
        await inspectForAbsence(error);
        throw error;
    };
    if (typeof input.effect === 'function') {
        // The key of an encrypted computer is for its power and its time alone, not for working inside it. Whether it still exists is asked all the same.
        if (isSealed) return await failed(new ManagedMachineNativeRefusal('provider_unavailable'));
        await input.effect().catch(failed);
        return undefined;
    }
    if (input.effect === 'renew') {
        const action = provisioner.actions?.renew;
        if (!action) return undefined;
        const result = MachineProvisionerRenewResultV1Schema.parse(await invoke(action, { resource }).catch(failed));
        if (result.kind === 'renewed') return result.renewAt ?? result.nativeExpiry;
        if (result.kind === 'unnecessary') return undefined;
        return await failed(new ManagedMachineError('provider_unavailable'));
    }
    const action = provisioner.actions?.power;
    if (!action) throw new ManagedMachineNativeRefusal('provider_unavailable');
    // A provider that only pauses its computers declares suspend and resume instead of stop and start.
    const supportedIntents = provisioner.retention?.supportedIntents ?? [];
    const stopIntent = resolveMachineRetentionNativeIntentV1('stop', supportedIntents);
    const asked = readManagedAdmissionState(input.row.admittedInput).currentAdmission;
    const asksSuspend = asked?.kind === 'control' && 'intent' in asked.request.input && asked.request.input.intent === 'suspend';
    const intent = input.effect === 'stop' ? asksSuspend && supportedIntents.includes('suspend') ? 'suspend' : stopIntent
        : resolveMachineWakeNativeIntentV1(stopIntent === 'suspend' ? 'suspended' : 'stopped', supportedIntents);
    if (!intent) throw new ManagedMachineNativeRefusal('provider_unavailable');
    const result = MachineProvisionerPowerResultV1Schema.parse(await invoke(action, { resource, intent }).catch((error: unknown) => {
        if ((error as { code?: unknown } | null)?.code === 'credential_unavailable')
            throw new ManagedMachineNativeRefusal('credential_unavailable', undefined, undefined, undefined, error);
        return failed(error);
    }));
    // Some providers answer a key they don't take as unknown, and some throw; nothing changed there either way.
    if (result.kind === 'refused') return await failed(new ManagedMachineNativeRefusal(result.code));
    if (result.kind === 'unknown' && result.code === 'credential_unavailable') throw new ManagedMachineNativeRefusal(result.code);
    if (result.kind !== 'confirmed') return await failed(new ManagedMachineError('provider_unavailable'));
    return input.effect === 'start' ? 'started' : 'stopped';
}

/** Why the Home cannot make this computer at all; nothing for a failure a later try can pass. */
function readHostedCreationRefusalCode(error: unknown): string | undefined {
    const brokerRefusal = readActionErrorCodeV1(error);
    return brokerRefusal === 'broker_operation_unavailable' ? brokerRefusal
        : error instanceof HostedTermsOptInRequiredError ? 'terms_acceptance_required'
        : error instanceof SandboxCreditError ? error.code
        : error instanceof ManagedMachineNativeRefusal
            || (error instanceof ManagedMachineError
                && DETERMINISTIC_HOSTED_PRESET_MANAGED_REFUSAL_CODES.has(error.code)) ? error.code : undefined;
}

/** When to ask again for a delete that didn't happen. Past the day its files go, a provider that still refuses gets as long as it has refused already. */
function nextDeleteTryAt(row: Pick<StoredManagedMachine, 'admittedInput' | 'launch'>, leaseExpiresAt: Date | undefined, leaseNow: number, retryDelayMs: number): number {
    const deleteFrom = isHomeProvidedMachine(row)
        ? readManagedAdmissionState(row.admittedInput).hostedLifecycle?.deleteAt ?? leaseExpiresAt?.getTime() : undefined;
    return Date.now() + Math.max(retryDelayMs, deleteFrom === undefined ? 0 : leaseNow - deleteFrom);
}

/**
 * Providers that lately refused to end a computer for a reason that stays: since when, and when they are asked again. Like a refused
 * delete they get as long as they have refused already, but no longer than an hour: a new key is found by the next question, and until then
 * the computer costs money. Another wish of the person asks at once.
 */
const LONGEST_REFUSAL_WAIT_MS = 60 * 60_000;
type ProviderRefusals = Map<string, Readonly<{ intentRevision: number; since: number; askAgainAt: number }>>;

function readRefusalWait(refusals: ProviderRefusals, row: Pick<StoredManagedMachine, 'id' | 'intentRevision'>): number | undefined {
    const refusal = refusals.get(row.id);
    return refusal?.intentRevision === row.intentRevision && refusal.askAgainAt > Date.now() ? refusal.askAgainAt : undefined;
}

function nextProviderRefusalTryAt(since: number, now: number, retryDelayMs: number): number {
    return now + Math.max(retryDelayMs, Math.min(now - since, LONGEST_REFUSAL_WAIT_MS));
}

function noteProviderRefusal(refusals: ProviderRefusals, row: Pick<StoredManagedMachine, 'id' | 'intentRevision'>, error: unknown, retryDelayMs: number): void {
    // Without a key nobody was asked, so a new one is found at the next look.
    if (!(error instanceof ManagedMachineNativeRefusal) || error instanceof HostedKeyMissingError || !LASTING_HOSTED_STOP_REFUSAL_CODES.has(error.code)) return;
    const now = Date.now();
    const before = refusals.get(row.id);
    const since = before?.intentRevision === row.intentRevision ? before.since : now;
    refusals.set(row.id, { intentRevision: row.intentRevision, since, askAgainAt: nextProviderRefusalTryAt(since, now, retryDelayMs) });
}

/** The Home tried long enough to delete it. Only another Delete by its person makes it ask again. */
function isGivenUp(row: Pick<StoredManagedMachine, 'cleanup' | 'allocation'>): boolean {
    // One that is gone still has its hold to end, also when its person removed it.
    return row.allocation !== 'confirmed-absent' && (row.cleanup as { reason?: unknown } | null)?.reason === 'manual_responsibility';
}

/** Reap an allocation, or the hold left of one that is gone, whose admission has ended without enrolling a guest. Answers when to ask again for what is left. */
async function reapHostedPresetOrphans(input: Readonly<{
    homeId: string; managedId?: string; signal: AbortSignal; fetch: typeof fetch; retryDelayMs: number; providerRefusals: ProviderRefusals;
    destroyHostedMachine?: (row: StoredManagedMachine, io: Readonly<{ signal: AbortSignal; fetch: typeof fetch }>) => Promise<boolean>;
    now?: () => Date;
}>, onError: (error: unknown) => void): Promise<number | undefined> {
    let nextTryAt: number | undefined;
    let after: string | undefined;
    const destroyMachine = input.destroyHostedMachine ?? destroyHostedPresetMachine;
    const endedAt = () => (input.now ?? (() => new Date()))();
    const holds = new Map((await db.hostedSandboxLease.findMany({
        where: { status: 'reserved', ...(input.managedId ? { managedMachineId: input.managedId } : {}) },
        select: { id: true, fenceToken: true, managedMachineId: true },
    })).map(hold => [hold.managedMachineId, hold]));
    do {
        const rows: StoredManagedMachine[] = await db.managedMachine.findMany({
            where: { homeId: input.homeId, controllerMachineId: null, controllerInstallationId: null,
                presetId: { not: null }, enrolledMachineId: null,
                // One that is gone may be off the person's list already; its hold still has to end.
                OR: [{ allocation: { in: ['bound', 'may-exist', 'unsubmitted'] }, archivedAt: null }, { allocation: 'confirmed-absent', id: { in: [...holds.keys()] } }],
                ...(input.managedId ? { id: input.managedId } : after ? { id: { gt: after } } : {}) },
            orderBy: { id: 'asc' }, take: hostedLifecyclePageSize,
        });
        if (rows.length === 0) return nextTryAt;
        const erasing = await readErasingAccounts(db, rows.map(row => row.custodianAccountId));
        const eligible = rows.filter(row => !erasing.has(row.custodianAccountId) && !isGivenUp(row));
        const runs: Array<{ id: string; accountId: string; state: string }> = [];
        for (const chunk of portableQueryChunks({ values: eligible.map(row => row.admittedActionRequestId), bindingsPerValue: 1 })) {
            runs.push(...await db.automationRun.findMany({
                where: { id: { in: [...chunk] } },
                select: { id: true, accountId: true, state: true },
            }));
        }
        const ended = new Map(runs.filter(run => isTerminalAutomationRunState(run.state)).map(run => [run.id, run.accountId]));
        for (const row of eligible) {
            const { homeCreation } = readManagedAdmissionState(row.admittedInput);
            if (homeCreation && (homeCreation.errorCode || row.creationState === 'canceled' || row.desired === 'delete')
                || row.allocation === 'confirmed-absent' && (row.desired === 'delete' || row.archivedAt !== null)) {
                ended.set(row.admittedActionRequestId, row.custodianAccountId);
            }
        }
        await Promise.all(eligible.map(async row => {
            if (input.signal.aborted || ended.get(row.admittedActionRequestId) !== row.custodianAccountId) return;
            const waitsUntil = readRefusalWait(input.providerRefusals, row);
            if (waitsUntil !== undefined) {
                nextTryAt = Math.min(nextTryAt ?? waitsUntil, waitsUntil);
                return;
            }
            let reaped = false;
            const hold = row.allocation === 'confirmed-absent' ? holds.get(row.id) : undefined;
            try {
                if (hold) {
                    await inTx(tx => settleHostedSandboxLeaseInTx(tx, { leaseId: hold.id, fenceToken: hold.fenceToken, endedAt: endedAt(), status: 'settled' }));
                    return;
                }
                reaped = row.allocation === 'may-exist' && !readManagedAdmissionState(row.admittedInput).privateProvisionBroker
                    ? await reconcileMayExistHostedPresetOrphan(row, input)
                    : await destroyMachine(row, input);
                if (reaped) {
                    if (row.allocation !== 'may-exist' && input.destroyHostedMachine) {
                        await inTx(tx => settleActiveHostedSandboxLeaseForMachineInTx(tx, {
                            managedMachineId: row.id, endedAt: endedAt(), activeStatus: 'settled',
                        }));
                    }
                }
            } catch (error) {
                onError(error);
                noteProviderRefusal(input.providerRefusals, row, error, input.retryDelayMs);
                reaped = false;
            }
            if (reaped) return;
            await releaseHostedSandboxHold(row.id).catch(onError);
            const lease = await db.hostedSandboxLease.findUnique({ where: { managedMachineId: row.id }, select: { expiresAt: true } });
            const tryAt = nextDeleteTryAt(row, lease?.expiresAt, endedAt().getTime(), input.retryDelayMs);
            nextTryAt = Math.min(nextTryAt ?? tryAt, tryAt);
        }));
        after = rows.length === hostedLifecyclePageSize ? rows.at(-1)?.id : undefined;
    } while (after && !input.signal.aborted);
    return nextTryAt;
}

/** The one running-state commit for a hosted Machine woken by Home: an owner Start, or a Run reusing a stopped Machine. */
async function commitRestoredHostedMachineInTx(
    tx: Parameters<Parameters<typeof inTx>[0]>[0],
    input: Readonly<{
        managedId: string;
        startedAt: Date;
        desired?: 'start' | 'stop';
    }>,
): Promise<void> {
    const currentManaged = await tx.managedMachine.findUnique({ where: { id: input.managedId } });
    if (!currentManaged || currentManaged.archivedAt !== null) return;
    // It is on, so why an earlier Start failed says nothing any more. A wake by a message ends the reason only here.
    const { refusedStart: _refused, ...admittedInput } = readManagedAdmissionState(currentManaged.admittedInput);
    await updateManagedHostedLifecycleInTx(tx, { ...currentManaged, admittedInput }, {
        state: 'running',
        deleteAt: null,
    }, {
        ...(input.desired && currentManaged.desired !== 'delete' ? { desired: input.desired } : {}),
        observation: { ...currentManaged.observation as ManagedMachineV1['observation'] | null,
            observedAt: input.startedAt.getTime(), availability: 'present', power: 'running' },
    });
}

type HostedMachinePower = (input: Readonly<{
    homeId: string;
    managedId: string;
    enrolledMachineId: string;
    signal: AbortSignal;
}>) => Promise<void>;

/** Start a computer the Home pays for: it runs on a hold of its owner's allowance. */
async function startFundedHostedMachine(row: Parameters<typeof runHostedLifecycleNativeEffect>[0]['row']
    & Pick<StoredManagedMachine, 'custodianAccountId' | 'intentRevision' | 'admittedInput'>, input: Readonly<{
    signal: AbortSignal; fetch: typeof fetch; now(): Date; onError(error: unknown): void;
}>): Promise<void> {
    const held = await db.hostedSandboxLease.findUniqueOrThrow({ where: { managedMachineId: row.id } });
    let lease: Readonly<{ id: string; fenceToken: string }>;
    try {
        lease = held.status === 'reserved' ? held
            : await inTx(tx => reopenHomeComputerInTx(tx, { accountId: row.custodianAccountId, managedMachineId: row.id, now: input.now() }), sandboxReserveTx);
    } catch (error) {
        // A refused hold (no credits, lapsed plan) leaves the Machine stopped instead of retrying the Start.
        if (error instanceof SandboxCreditError || error instanceof ManagedMachineError) await withdrawHostedStart(row, error);
        throw error;
    }
    try {
        await runHostedLifecycleNativeEffect({ row, effect: 'start', signal: input.signal, fetch: input.fetch });
    } catch (error) {
        // A refused wake releases the hold and stays stopped. Without an answer the computer may be on:
        // the hold stays, and the next look finishes this Start or the person's Stop with it.
        if (error instanceof ManagedMachineNativeRefusal) {
            await inTx(async tx => {
                await settleHostedSandboxLeaseInTx(tx, {
                    leaseId: lease.id, fenceToken: lease.fenceToken, endedAt: input.now(), status: 'failed',
                });
                await recordHomeProviderRefusalInTx(tx, { provider: held.provider, code: error.code, at: input.now() });
            }).catch(input.onError);
            // Why this Home's own provider account refuses is for its operator, unless the computer itself is gone.
            const isGone = error instanceof HostedMachineGoneError || error.code === 'resource_absent_under_current_key';
            await withdrawHostedStart(row, isGone ? error : new ManagedMachineNativeRefusal('provider_unavailable'));
        }
        throw error;
    }
    const startedAt = input.now();
    try {
        await inTx(async tx => {
            await beginHostedSandboxLeaseInTx(tx, { leaseId: lease.id, fenceToken: lease.fenceToken,
                providerResourceId: held.providerResourceId ?? row.id, resource: held.resource ?? {}, startedAt });
            await commitRestoredHostedMachineInTx(tx, { managedId: row.id, startedAt });
        });
    } catch (error) {
        // The hold ran out before the computer was on, so nothing pays for it.
        if (error instanceof SandboxCreditError) {
            await runHostedLifecycleNativeEffect({ row, effect: 'stop', signal: input.signal, fetch: input.fetch });
            await inTx(tx => settleHostedSandboxLeaseInTx(tx, {
                leaseId: lease.id, fenceToken: lease.fenceToken, endedAt: input.now(), status: 'failed',
            }));
            await withdrawHostedStart(row, error);
        }
        throw error;
    }
}

/** Start a computer the Home runs with its owner's key. When that fails, the computer is known to be stopped. */
async function startHostedMachineAndCommit(row: Parameters<typeof runHostedLifecycleNativeEffect>[0]['row']
    & Pick<StoredManagedMachine, 'enrolledMachineId' | 'intentRevision'>, input: Readonly<{
    signal: AbortSignal; fetch: typeof fetch; now(): Date; onError(error: unknown): void;
    wakeStoppedMachine?: HostedMachinePower; stopHostedMachine?: HostedMachinePower;
}>): Promise<void> {
    const power = { homeId: row.homeId, managedId: row.id, enrolledMachineId: row.enrolledMachineId!, signal: input.signal };
    const { signal, fetch } = input;
    try {
        if (input.wakeStoppedMachine) await input.wakeStoppedMachine(power);
        else await runHostedLifecycleNativeEffect({ row, effect: 'start', signal, fetch });
        await inTx(async tx => {
            const current = await tx.managedMachine.findUnique({ where: { id: row.id }, select: { intentRevision: true } });
            // Somebody who pressed Stop meanwhile gets it next: the computer is recorded as running, their choice stays.
            await commitRestoredHostedMachineInTx(tx, { managedId: row.id, startedAt: input.now(),
                ...(current?.intentRevision === row.intentRevision ? { desired: 'start' as const } : {}) });
        });
    } catch (error) {
        // A Home that shuts down repeats this start when it is back.
        // A refused start, for example of a computer deleted at the provider, started nothing.
        if (signal.aborted || error instanceof ManagedMachineNativeRefusal) throw error;
        // The provider may have started it before the answer got lost; nobody would stop it then.
        try {
            if (input.stopHostedMachine) await input.stopHostedMachine(power);
            else await runHostedLifecycleNativeEffect({ row, effect: 'stop', signal, fetch });
        } catch (stopError) {
            input.onError(stopError);
            // It may be running: say so, and the next look at this computer stops it.
            await inTx(tx => commitRestoredHostedMachineInTx(tx, { managedId: row.id, startedAt: input.now(), desired: 'stop' }));
        }
        throw error;
    }
}

/** A Start that was refused leaves the computer stopped instead of trying again and again. */
async function withdrawHostedStart(row: Pick<StoredManagedMachine, 'id' | 'intentRevision'>, error: unknown,
    wanted: readonly ('start' | 'stop')[] = ['start']): Promise<boolean> {
    return await inTx(tx => withdrawHostedStartInTx(tx, row, readHostedCreationRefusalCode(error)
        ?? (error instanceof ManagedMachineError ? error.code : 'provider_unavailable'), wanted));
}

/** `errorCode` says on the computer's page why it is off. */
async function withdrawHostedStartInTx(tx: Tx, row: Pick<StoredManagedMachine, 'id' | 'intentRevision'>, errorCode: string,
    wanted: readonly ('start' | 'stop')[] = ['start']): Promise<boolean> {
    const current = await tx.managedMachine.findUnique({ where: { id: row.id }, select: { admittedInput: true } });
    if (!current) return false;
    const admitted = readManagedAdmissionState(current.admittedInput);
    // A person pressed for a Run on it: that press ends with the same reason.
    const agentStart = admitted.homeCreation?.pending && readHeldRunStart(admitted.homeCreation.agentStart) ? admitted.homeCreation.agentStart : undefined;
    const changed = await tx.managedMachine.updateMany({
        where: { id: row.id, desired: { in: [...wanted] }, intentRevision: row.intentRevision, archivedAt: null,
            admittedInput: { equals: readManagedJsonEqualityOperand(current.admittedInput) } },
        data: { desired: 'stop', desiredWhen: 'now', intentRevision: { increment: 1 }, admittedInput: {
            ...admitted, ...(agentStart === undefined ? {} : { homeCreation: { errorCode, agentStart } }), refusedStart: { errorCode, intentRevision: row.intentRevision + 1 } } },
    });
    if (changed.count === 1) await invalidateManagedMachineInTx(tx, await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } }));
    return changed.count === 1;
}

/**
 * Says on the page of a computer that is still on why the Home can't turn it off, or takes that back (`null`). What the computer
 * wants and its revision stay; `refusedStart` of one that is on speaks of its stop. Written once per reason.
 */
async function noteRefusedStopInTx(tx: Tx, row: Pick<StoredManagedMachine, 'id' | 'intentRevision'>, errorCode: string | null): Promise<void> {
    const current = await tx.managedMachine.findUnique({ where: { id: row.id } });
    if (!current || current.archivedAt !== null || current.desired === 'delete' || current.intentRevision !== row.intentRevision
        || errorCode !== null && isManagedMachineObservedAsleep(current)) return;
    const { refusedStart, ...admitted } = readManagedAdmissionState(current.admittedInput);
    const said = refusedStart?.intentRevision === row.intentRevision ? refusedStart.errorCode : null;
    // Another reason is why a Start was refused, and that stays.
    if (said === errorCode || errorCode === null && !LASTING_HOSTED_STOP_REFUSAL_CODES.has(said!)) return;
    const changed = await tx.managedMachine.updateMany({
        where: { id: row.id, intentRevision: row.intentRevision, admittedInput: { equals: readManagedJsonEqualityOperand(current.admittedInput) } },
        data: { admittedInput: { ...admitted, ...(errorCode === null ? {} : { refusedStart: { errorCode, intentRevision: row.intentRevision } }) } },
    });
    if (changed.count === 1) await invalidateManagedMachineInTx(tx, current);
}

/** What this computer's provider declares about stopping and keeping it. */
async function readDeclaredHostedRetention(row: Parameters<typeof readHostedNativeTarget>[0]) {
    const provider = (await readHostedNativeTarget(row))?.provider;
    const key = provider && readHostedMachineProvisionerTargetKey(provider.pluginId, provider.localId);
    if (!key) return undefined;
    const { localId, load } = hostedMachineProvisionerTargets[key]!;
    return (await load()).PLUGIN.manifest.contributes.machineProvisioners?.find(item => item.id === localId)?.retention;
}

/** Some providers can only delete a computer, so ending its start leaves it to the time the preset gives it. */
async function canStopHostedMachine(row: Parameters<typeof readHostedNativeTarget>[0]): Promise<boolean> {
    return resolveMachineRetentionNativeIntentV1('stop', (await readDeclaredHostedRetention(row))?.supportedIntents ?? []) !== null;
}

/** When a stopped computer has to run for a moment because its provider would delete its files before the Home does. */
async function readStoppedStorageRenewalAt(row: Parameters<typeof readHostedNativeTarget>[0], stoppedAt: number, deleteAt: number): Promise<number | undefined> {
    if (readManagedAdmissionState(row.admittedInput).privateProvisionBroker) return undefined;
    const keptMs = Math.min(...((await readDeclaredHostedRetention(row))?.deletionNotices ?? []).flatMap(({ kind, rule }) =>
        kind === 'stopped-storage' && rule?.kind === 'after-stop' ? [rule.afterMs] : []));
    // The last quarter is for trying again when the provider doesn't answer.
    return stoppedAt + keptMs < deleteAt ? stoppedAt + keptMs * 3 / 4 : undefined;
}

/** The last word on this computer was a person's Start, on a computer the Home starts with its owner's key. */
function isHomePowerRequest(row: Pick<StoredManagedMachine, 'desired' | 'desiredWhen' | 'admittedInput' | 'launch'>): boolean {
    const admission = readManagedAdmissionState(row.admittedInput).currentAdmission;
    return !isFundedHostedMachine(row) && row.desired === 'start' && row.desiredWhen === 'now'
        && admission?.kind === 'control' && admission.request.action === MANAGED_POWER_SET_ACTION_ID_V1;
}

function observedRunningAt(row: Pick<StoredManagedMachine, 'observation'>): number {
    const observation = row.observation as { power?: unknown; observedAt?: unknown } | null;
    return observation?.power === 'running' && typeof observation.observedAt === 'number' ? observation.observedAt : 0;
}

/**
 * Quiet computers that get the Home's Happier before they are stopped. Only this Home process remembers them: after its
 * restart a computer counts its quiet time again, and a package that failed is tried once more.
 */
type HostedGuestUpdates = Readonly<{
    /** Per computer, the package that was tried last. It isn't tried at every stop, whether it worked or not. */
    tried: Map<string, string>;
    /** Per computer, since when it had been quiet, until its new daemon has answered. */
    running: Map<string, Readonly<{ quietSince: number; startedAt: number; restarted: boolean }>>;
    /** Per computer, the silence in which its Happier was last asked to start. */
    asked: Map<string, string>;
}>;

/** One silence of a computer. A new Start by its owner, or a word from it, begins another. */
function silenceOf(row: Pick<StoredManagedMachine, 'intentRevision'> & Readonly<{ enrolledMachine: Readonly<{ lastActiveAt: Date }> | null }>): string {
    return `${row.intentRevision}:${row.enrolledMachine?.lastActiveAt.getTime()}`;
}

/** A Broker's computer gets its next time when this much of the present one is left, so there is room to try again. */
const PRIVATE_RENEWAL_LEAD_MS = 30 * 60_000;
/** Providers count in whole seconds, so the last deadline can end a little before the signed longest time. */
const PRIVATE_TIME_LIMIT_ROOM_MS = 60_000;

/** Holds the next hours first, then asks the Broker, so nothing runs that nobody pays for. Answers when the computer ends now. */
async function renewPrivateAllocation(input: Readonly<{ row: HostedLifecycleRow; leaseExpiresAt: number; now: Date; signal: AbortSignal }>): Promise<number> {
    const { row, now } = input;
    const { arm, scheduledFor, receipt } = readManagedAdmissionState(row.admittedInput).privateProvisionBroker!;
    let heldUntil = input.leaseExpiresAt;
    if (heldUntil - now.getTime() <= PRIVATE_RENEWAL_LEAD_MS) {
        try {
            heldUntil = (await inTx(tx => extendHostedSandboxLeaseInTx(tx, { managedMachineId: row.id, now }), sandboxReserveTx)).expiresAt.getTime();
        } catch (error) {
            if (!(error instanceof SandboxCreditError)) throw error;
        }
    }
    let endsAt = receipt!.expiresAt;
    const wanted = Math.min(heldUntil, readPrivateProvisionLatestEndV1({ arm, scheduledFor }));
    if (endsAt - now.getTime() <= PRIVATE_RENEWAL_LEAD_MS && wanted > endsAt) {
        const renewed = await renewPrivateProvisionBrokerReceipt(row, wanted, input.signal);
        await inTx(tx => recordRenewedPrivateProvisionReceiptInTx(tx, row.id, renewed));
        endsAt = renewed.expiresAt;
    }
    return Math.min(endsAt, heldUntil);
}

/** Its Run can't go on without it, so the Run says why it ended before the computer is deleted. */
async function settleRunOfEndedPrivateAllocation(row: HostedLifecycleRow, reachedTimeLimit: boolean, now: Date): Promise<void> {
    await inTx(async tx => {
        const machineEndCode = reachedTimeLimit ? WORKFLOW_RUN_MACHINE_TIME_LIMIT_V1
            : await areHostedSandboxHoursUsedUpInTx(tx, { managedMachineId: row.id, now }) ? WORKFLOW_RUN_MACHINE_HOURS_USED_V1 : undefined;
        await settleRunsOfEndedManagedMachineInTx(tx, { machineId: row.enrolledMachineId!, now, machineEndCode });
    });
}

async function runHostedLifecycleSweep(input: Readonly<{
    homeId: string; signal: AbortSignal; fetch: typeof fetch; hearingSince: number;
    machineIds?: readonly string[];
    activeRunIds?: ReadonlySet<string>;
    nextRenewAt: Map<string, number>; retryDelayMs: number; providerRefusals: ProviderRefusals;
    guestUpdates: HostedGuestUpdates;
    now?: () => Date;
    stopHostedMachine?: HostedMachinePower;
    wakeStoppedMachine?: HostedMachinePower;
    destroyHostedMachine?: (row: StoredManagedMachine, io: Readonly<{ signal: AbortSignal; fetch: typeof fetch; now?: () => Date }>) => Promise<boolean>;
    /** Runs one computer's Start or Stop beside the sweep: a server takes as long as it needs, and nobody else waits for it. */
    changePower(enrolledMachineId: string, change: () => Promise<void>): void;
    /** False for every failure except a computer that no longer exists. */
    settleIfGone(error: unknown): Promise<boolean>;
    onMachineReady?: (row: Readonly<{
        managedId: string;
        runId: string;
        requesterAccountId: string;
        presetId: string;
    }>) => Promise<void>;
    onError(error: unknown): void;
}>): Promise<number | undefined> {
    let earliest: number | undefined;
    const consider = (at: number | undefined) => {
        if (at !== undefined && (earliest === undefined || at < earliest)) earliest = at;
    };
    const presenceTimeoutMs = resolvePresenceTimeoutConfig().machineTimeoutMs;
    const seen = new Set<string>();
    /** Per Pool and setup: the quiet computers that may still stop in this sweep. */
    const spareComputers = new Map<string, number>();
    let after: string | undefined;
    do {
        const page = await readHostedLifecyclePage(input.homeId, after, input.machineIds);
        const erasing = await readErasingAccounts(db, page.map(row => row.custodianAccountId));
        const eligible = page.filter(row => !erasing.has(row.custodianAccountId) && !isGivenUp(row));
        const now = Date.now();
        const leaseNow = (input.now ?? (() => new Date()))().getTime();
        const fundedByRowId = new Map<string, boolean>();
        const leaseLookupIds: string[] = [];
        const claimedStoppedRunIds: string[] = [];
        const fundedAccountIds: string[] = [];
        const brokerRows: HostedLifecycleRow[] = [];
        for (const row of eligible) {
            if (!row.enrolledMachine) continue;
            const isFunded = isFundedHostedMachine(row);
            fundedByRowId.set(row.id, isFunded);
            if (readManagedAdmissionState(row.admittedInput).privateProvisionBroker?.receipt) brokerRows.push(row);
            if (isFunded) fundedAccountIds.push(row.custodianAccountId);
            if (row.desired === 'start' || isFunded) leaseLookupIds.push(row.id);
            if (!isFunded && row.desired === 'start' && isManagedMachineObservedAsleep(row)) claimedStoppedRunIds.push(row.admittedActionRequestId);
        }
        const [leaseByManagedId, lapseByAccountId, startingRunIds, brokerRunsEnded] = await Promise.all([
            leaseLookupIds.length > 0
                ? (async () => {
                    const leases = new Map<string, {
                        managedMachineId: string;
                        teamId: string | null;
                        status: string;
                        expiresAt: Date;
                        hibernatedAt: Date | null;
                        endedAt: Date | null;
                    }>();
                    for (const chunk of portableQueryChunks({ values: leaseLookupIds, bindingsPerValue: 1 })) {
                        const rows = await db.hostedSandboxLease.findMany({
                            where: { managedMachineId: { in: [...chunk] } },
                            select: { managedMachineId: true, teamId: true, status: true, expiresAt: true, hibernatedAt: true, endedAt: true },
                        });
                        for (const lease of rows) leases.set(lease.managedMachineId, lease);
                    }
                    return leases;
                })()
                : Promise.resolve(null),
            fundedAccountIds.length > 0
                ? inReadSnapshot(tx => readAccountsPlanLapseStateInTx(tx, fundedAccountIds, process.env, new Date(leaseNow)))
                : Promise.resolve(null),
            (async () => {
                // Once the Run has its computer, that start is over: a computer asleep now was put to sleep later, and its owner's Start counts.
                const ids = new Set(claimedStoppedRunIds.filter(id => input.activeRunIds?.has(id)));
                for (const chunk of portableQueryChunks({ values: claimedStoppedRunIds, bindingsPerValue: 1, fixedBindings: 1 })) {
                    const runs = await db.automationRun.findMany({ where: { id: { in: [...chunk] }, state: 'queued', claimedByMachineId: null,
                        assignments: { none: {} } }, select: { id: true } });
                    for (const run of runs) ids.add(run.id);
                }
                return ids;
            })(),
            readBrokerComputersOfEndedRuns(brokerRows),
        ]);
        type StopDecision = Readonly<{
            kind: 'stop';
            reason?: 'quiet' | 'silent' | 'never_connected' | 'plan_lapsed' | 'lease_expired';
            deleteAt?: number;
            lapsedAt?: number;
        }>;
        /** Has a `deadline` key when a hold pays for it: a Broker's allocation ends then, one the Home provides has no end. */
        type StartDecision = Readonly<{ kind: 'start' }> | Readonly<{ kind: 'start'; deadline: number | undefined }>;
        type RowPlan = {
            row: HostedLifecycleRow;
            isFunded: boolean;
            decision: Readonly<{ kind: 'delete'; allocationEnded?: 'time_limit' | 'other' }> | Readonly<{ kind: 'renew-storage'; deleteAt: number }> | StopDecision | StartDecision
                | Readonly<{ kind: 'start-happier' }>
                | (ReturnType<typeof decideHostedMachineLifecycle> & { initStoppedLifecycle?: ManagedHostedLifecycleV1 });
            leaseWakeAt?: number;
            privateExpiresAt?: number;
            /** The Broker's computer needs its next time now; until when its hold lasts. */
            renewsHold?: number;
        };
        const plans: RowPlan[] = [];
        const deleteIds: string[] = [];
        const readyCandidateRunIds: string[] = [];
        for (const row of eligible) {
            seen.add(row.id);
            if (!row.enrolledMachine || input.signal.aborted) continue;
            try {
                const isFunded = fundedByRowId.get(row.id) === true;
                const admission = readManagedAdmissionState(row.admittedInput);
                const hostedLifecycle = admission.hostedLifecycle;
                const privateExpiresAt = admission.privateProvisionBroker?.receipt?.expiresAt;
                // Until its first start is recorded, the Run that makes it owns its start; afterwards this sweep does.
                const runMakesIt = hostedLifecycle === undefined && input.activeRunIds?.has(row.admittedActionRequestId) === true;
                const lease = leaseByManagedId?.get(row.id);
                // The person's own plan says nothing about a computer that a Team pays for: that one ends when its next hour is refused.
                const lapseState = isFunded && !lease?.teamId ? lapseByAccountId?.get(row.custodianAccountId) : undefined;
                const machine = row.enrolledMachine;
                // A person waits for a Run on it. Keeping it says nothing about how long they wait for a Happier that doesn't answer.
                const retention: RetentionV1 = !isFunded && !machine.active && !isNeverReportedMachine(machine)
                    && admission.homeCreation?.pending && readHeldRunStart(admission.homeCreation.agentStart)
                    ? { kind: 'unused', afterMs: 0, effect: 'stop' } : RetentionV1Schema.parse(row.retention);
                // Nothing to stop yet: the Run that claimed this stopped computer is starting it. It can report in before that
                // start is recorded, and how long it was idle before says nothing about this Run.
                if (startingRunIds.has(row.admittedActionRequestId)
                    || (row.desired === 'start' && isHomeProvidedMachine(row) && isManagedMachineObservedAsleep(row)
                        && input.activeRunIds?.has(row.admittedActionRequestId))
                    || (row.desired === 'start' && admission.homeCreation?.pending && isNeverReportedMachine(machine) && isManagedMachineObservedAsleep(row))) continue;
                const activity = machine.managedActivityKind === 'idle' && machine.managedActivityIdleSince
                    ? { kind: 'idle' as const, since: machine.managedActivityIdleSince.getTime() }
                    : machine.managedActivityKind === 'busy' || machine.managedActivityKind === 'unknown'
                        ? { kind: machine.managedActivityKind } : null;
                const update = input.guestUpdates.running.get(row.id);
                // Work ends the quiet time that the update belongs to.
                if (update?.restarted && (activity?.kind === 'busy' || row.desired !== 'start')) input.guestUpdates.running.delete(row.id);
                // The restarted daemon counts from its own start, but nothing happened on this computer: it was quiet before.
                const answered = update?.restarted && activity?.kind === 'idle' && (activity.since !== update.quietSince || now >= update.startedAt + 2 * presenceTimeoutMs);
                const quietActivity = !update?.restarted || activity?.kind !== 'idle' ? activity
                    : answered ? { kind: 'idle' as const, since: update.quietSince } : null;
                // Its heartbeats alone don't wake this sweep.
                const answerBy = update?.restarted && !answered ? update.startedAt + 2 * presenceTimeoutMs : undefined;
                if (answerBy !== undefined && now < answerBy) consider(answerBy);

                let decision: RowPlan['decision'];
                let leaseWakeAt: number | undefined;
                let renewsHold: number | undefined;

                if (row.desired === 'delete') {
                    decision = { kind: 'delete' as const };
                } else if (privateExpiresAt !== undefined) {
                    const deadline = Math.min(privateExpiresAt, lease?.expiresAt.getTime() ?? privateExpiresAt);
                    const observedStopped = (row.observation as { power?: unknown } | null)?.power === 'stopped';
                    const { arm, scheduledFor } = admission.privateProvisionBroker!;
                    const reachedTimeLimit = readPrivateProvisionLatestEndV1({ arm, scheduledFor }) - deadline < PRIVATE_TIME_LIMIT_ROOM_MS;
                    if (brokerRunsEnded.get(row.id) === 'finished') {
                        decision = { kind: 'delete' };
                    } else if (leaseNow >= deadline) {
                        decision = { kind: 'delete', ...(row.desired === 'start' ? { allocationEnded: reachedTimeLimit ? 'time_limit' : 'other' } : {}) };
                    } else if ((!observedStopped || lease?.status === 'running' || lease?.status === 'reserved')
                        && ((row.desired === 'stop' && row.desiredWhen === 'now') || lapseState?.lapsed)) {
                        decision = { kind: 'stop', deleteAt: deadline,
                            ...(lapseState?.lapsed ? { reason: 'plan_lapsed', lapsedAt: lapseState.lapsedAt.getTime() } : {}) };
                    } else if (row.desired === 'start' && row.desiredWhen === 'now' && observedStopped
                        && (lease?.status === 'hibernated' || lease?.status === 'reserved') && !runMakesIt) {
                        // The owner's Start of a stopped funded Machine: Home reopens its hold and the Broker resumes the allocation.
                        // A hold that is still reserved belongs to a Start whose answer never came; that Start goes on.
                        decision = { kind: 'start', deadline };
                    } else {
                        const left = deadline - leaseNow;
                        // A turn that never says it ended gets no further hours once its Run is over.
                        const renewable = row.desired === 'start' && lease?.status === 'running' && !reachedTimeLimit && !brokerRunsEnded.has(row.id);
                        const due = renewable && left <= PRIVATE_RENEWAL_LEAD_MS;
                        // A computer that is silent, or that nobody can pay for just now, is looked at again when half of its time is left.
                        decision = { kind: 'retain', nextAt: now + (due ? Math.min(left, Math.max(left / 2, input.retryDelayMs))
                            : renewable ? left - PRIVATE_RENEWAL_LEAD_MS : left) };
                        if (due && machine.active) renewsHold = lease.expiresAt.getTime();
                        if (row.desired === 'start' && lapseState && !lapseState.lapsed && lapseState.planEndsAt !== null) {
                            leaseWakeAt = now + Math.max(0, lapseState.planEndsAt.getTime() - leaseNow);
                        }
                    }
                } else if (row.desired === 'stop' && row.desiredWhen === 'now'
                    && ((row.observation as { power?: unknown } | null)?.power === 'running'
                        // A Start whose answer never came still holds hours, and the computer may be on.
                        || (isFunded && lease?.status === 'reserved'))) {
                    decision = { kind: 'stop', ...(isFunded ? { deleteAt: hostedLifecycle?.deleteAt ?? leaseNow + HOSTED_SANDBOX_DELETE_AFTER_MS } : {}) };
                } else if (isFunded && (row.desired === 'stop' || lapseState?.lapsed)) {
                    const lapsedAt = lapseState?.lapsed ? hostedLifecycle?.lapsedAt ?? lapseState.lapsedAt.getTime() : undefined;
                    const observedAt = (row.observation as { observedAt?: unknown } | null)?.observedAt;
                    const stoppedAt = hostedLifecycle?.stoppedAt
                        ?? lease?.hibernatedAt?.getTime()
                        ?? lease?.endedAt?.getTime()
                        ?? (typeof observedAt === 'number' ? observedAt : leaseNow);
                    // A plan that ended long ago never means a day that is already over: the whole time counts from now.
                    const deleteAt = hostedLifecycle?.deleteAt
                        ?? (lapsedAt === undefined ? stoppedAt : Math.max(leaseNow, lapsedAt)) + HOSTED_SANDBOX_DELETE_AFTER_MS;
                    const renewStorageAt = await readStoppedStorageRenewalAt(row, stoppedAt, deleteAt);
                    if (leaseNow >= deleteAt) {
                        decision = { kind: 'delete' as const };
                    } else if (row.desired === 'start') {
                        decision = { kind: 'stop' as const, reason: 'plan_lapsed', deleteAt, lapsedAt };
                    } else if (renewStorageAt !== undefined && leaseNow >= renewStorageAt) {
                        decision = { kind: 'renew-storage' as const, deleteAt };
                    } else {
                        decision = {
                            kind: 'retain' as const,
                            nextAt: now + Math.max(0, (renewStorageAt ?? deleteAt) - leaseNow),
                            ...(!hostedLifecycle || hostedLifecycle.state === 'running'
                                ? { initStoppedLifecycle: buildStoppedHostedLifecycle(stoppedAt, deleteAt, lapsedAt) }
                                : {}),
                        };
                    }
                } else if (!isFunded && row.desired === 'start' && row.desiredWhen === 'now'
                    && isManagedMachineObservedAsleep(row) && (isHomePowerRequest(row) || admission.homeCreation?.pending)) {
                    decision = { kind: 'start' };
                } else if (isFunded && row.desired === 'start' && row.desiredWhen === 'now' && isManagedMachineObservedAsleep(row)
                    && (lease?.status === 'hibernated' || lease?.status === 'reserved') && !runMakesIt) {
                    decision = { kind: 'start', deadline: undefined };
                } else {
                    decision = decideHostedMachineLifecycle({ now, startedAt: Math.max(row.createdAt.getTime(), observedRunningAt(row)),
                        // A computer known to be stopped has nothing to say; only a running one gets time to report back.
                        hearingSince: isManagedMachineObservedAsleep(row) ? 0 : input.hearingSince,
                        active: machine.active, lastActiveAt: machine.lastActiveAt?.getTime() ?? null,
                        activity: quietActivity, retention, presenceTimeoutMs, automationRuns: machine.automationClaimedRuns });
                    if (answered && decision.kind !== 'retain' && await inReadSnapshot(tx => hasMachineWorkSinceInTx(tx, { homeId: row.homeId,
                        managedId: row.id, enrolledMachineId: row.enrolledMachineId!, since: update.startedAt }))) {
                        // The new daemon is about to take it, and counts its own quiet time afterwards.
                        input.guestUpdates.running.delete(row.id);
                        decision = { kind: 'retain', nextAt: now + ('afterMs' in retention ? retention.afterMs : 0) };
                    }
                    if (decision.kind !== 'retain' && decision.reason === 'quiet' && retention.kind === 'unused' && row.machinePoolId && row.presetId
                        && takesMachinePoolWork(row.custodianAccountId, machine)
                        // One whose stop was cut off is finished, not kept.
                        && admission.submittedEffect?.intent !== 'stop') {
                        const kept = `${row.machinePoolId}:${row.presetId}`;
                        const spare = spareComputers.get(kept) ?? await readMachinePoolSpareComputers(row.machinePoolId, row.presetId);
                        spareComputers.set(kept, spare - 1);
                        if (spare <= 0) {
                            decision = { kind: 'retain', nextAt: now + retention.afterMs };
                            if (update?.restarted) input.guestUpdates.running.delete(row.id);
                        }
                    }
                    if (lease && decision.kind === 'retain') {
                        // An update uses only time that was held already.
                        const extended = lease.status === 'running' && !isHostedSandboxLeaseUsable(lease, leaseNow) && (!update || activity?.kind === 'busy')
                            ? await inTx(tx => extendHostedSandboxLeaseInTx(tx, { managedMachineId: row.id, now: new Date(leaseNow) }), sandboxReserveTx)
                                .catch((error: unknown) => { if (error instanceof SandboxCreditError) return undefined; throw error; }) : undefined;
                        if (extended) {
                            leaseWakeAt = now + (extended.expiresAt.getTime() - leaseNow);
                        } else if (!isHostedSandboxLeaseUsable(lease, leaseNow)) {
                            // Never delete for this: the files stay for the whole time after the stop.
                            decision = { kind: 'stop' as const, reason: 'lease_expired', deleteAt: leaseNow + HOSTED_SANDBOX_DELETE_AFTER_MS };
                        } else {
                            leaseWakeAt = now + (lease.expiresAt.getTime() - leaseNow);
                        }
                    }
                    if (isFunded && lapseState && !lapseState.lapsed && lapseState.planEndsAt !== null) {
                        const planWakeAt = now + Math.max(0, lapseState.planEndsAt.getTime() - leaseNow);
                        if (leaseWakeAt === undefined || planWakeAt < leaseWakeAt) leaseWakeAt = planWakeAt;
                    }
                    // On, but nothing is heard from it for as long as makes any computer offline: its Happier may have crashed,
                    // and a provider that freezes its computers wakes it just as dead. Asked once, before anything else ends the silence.
                    if (row.desired === 'start' && !isManagedMachineObservedAsleep(row) && !isNeverReportedMachine(machine)
                        && (decision.kind === 'retain' || 'reason' in decision && decision.reason === 'silent')
                        && !isMachineReachableV1({ machine: serializeMachinePresence(machine) }) && input.guestUpdates.asked.get(row.id) !== silenceOf(row)) {
                        const offlineAt = Math.max(machine.lastActiveAt.getTime(), observedRunningAt(row), input.hearingSince) + presenceTimeoutMs;
                        if (now >= offlineAt) decision = { kind: 'start-happier' };
                        else consider(offlineAt);
                    }
                }
                plans.push({ row, isFunded, decision, leaseWakeAt, privateExpiresAt, renewsHold });
                if (decision.kind === 'delete') deleteIds.push(row.id);
                else if (row.desired === 'start' && row.presetId && decision.kind !== 'stop'
                    && (privateExpiresAt === undefined || lease?.status === 'running')
                    && isMachineReachableV1({ machine: serializeMachinePresence(machine) })) {
                    readyCandidateRunIds.push(row.admittedActionRequestId);
                }
            } catch (error) {
                input.onError(error);
                consider(Date.now() + input.retryDelayMs);
            }
        }
        const [deleteRowsById, queuedUnassignedRunIds] = await Promise.all([
            deleteIds.length > 0
                ? (async () => {
                    const map = new Map<string, StoredManagedMachine>();
                    for (const chunk of portableQueryChunks({ values: deleteIds, bindingsPerValue: 1, fixedBindings: 2 })) {
                        const rows = await db.managedMachine.findMany({
                            where: { id: { in: [...chunk] }, allocation: 'bound', archivedAt: null },
                        });
                        for (const current of rows) map.set(current.id, current);
                    }
                    return map;
                })()
                : Promise.resolve(null),
            readyCandidateRunIds.length > 0
                ? (async () => {
                    const ids = new Set<string>();
                    for (const chunk of portableQueryChunks({ values: readyCandidateRunIds, bindingsPerValue: 1, fixedBindings: 3 })) {
                        const rows = await db.automationRun.findMany({
                            where: {
                                id: { in: [...chunk] },
                                state: 'queued',
                                claimedByMachineId: null,
                                assignments: { none: {} },
                            },
                            select: { id: true },
                        });
                        for (const run of rows) ids.add(run.id);
                    }
                    return ids;
                })()
                : Promise.resolve(null),
        ]);
        const stopHostedMachineAndCommit = async (
            row: HostedLifecycleRow,
            stopOptions: Readonly<{
                endedAt?: Date;
                buildHostedLifecycle?: (endedAtMs: number) => ManagedHostedLifecycleV1;
                queuedRunErrorCode?: 'lease_unavailable' | 'provider_unavailable' | 'daemon_not_running';
                /** The computer worked before, so a Run that waits for it gets another one when this one is gone. */
                retryRunWhenGone?: boolean;
            }>,
        ): Promise<void> => {
            const failQueuedRunInTx = async (tx: Tx, now: Date, refusalCode?: string) => {
                const errorCode = refusalCode ?? stopOptions.queuedRunErrorCode;
                if (!stopOptions.queuedRunErrorCode || !errorCode) return;
                await failAutomationRunWithoutContentInTx({
                    tx,
                    // The Run this stop was decided for; one that took the computer meanwhile starts it again.
                    runId: row.admittedActionRequestId,
                    accountId: row.custodianAccountId,
                    previousState: 'queued',
                    errorCode,
                    settleWorkflowCustody: true,
                    where: { claimedByMachineId: null, assignments: { none: {} } },
                    now,
                    tellPerson: true,
                });
                // Nobody is left to do what a person pressed for either. One that reported before gets it when it is started again.
                const { homeCreation } = readManagedAdmissionState(row.admittedInput);
                if (homeCreation?.pending && (row.enrolledMachine && isNeverReportedMachine(row.enrolledMachine) || readHeldRunStart(homeCreation.agentStart))) await settleManagedHomeCreationInTx(tx, row.id, errorCode);
            };
            if (!await inTx(tx => submitHomeManagedStopInTx(tx, row.id, isFundedHostedMachine(row) ? undefined : row.intentRevision))) return;
            try {
                if (input.stopHostedMachine && row.enrolledMachineId) {
                    await input.stopHostedMachine({
                        homeId: row.homeId,
                        managedId: row.id,
                        enrolledMachineId: row.enrolledMachineId,
                        signal: input.signal,
                    });
                } else {
                    await runHostedLifecycleNativeEffect({
                        row,
                        effect: 'stop',
                        signal: input.signal,
                        fetch: input.fetch,
                    });
                }
            } catch (error) {
                noteProviderRefusal(input.providerRefusals, row, error, input.retryDelayMs);
                await inTx(async tx => {
                    await withdrawHomeManagedStopInTx(tx, row.id);
                    if (error instanceof HostedMachineGoneError && !stopOptions.retryRunWhenGone) {
                        await failQueuedRunInTx(tx, (input.now ?? (() => new Date()))());
                    } else if (error instanceof ManagedMachineNativeRefusal && LASTING_HOSTED_STOP_REFUSAL_CODES.has(error.code)) {
                        // Trying again can't help until the person changes the key or deletes this computer.
                        await failQueuedRunInTx(tx, (input.now ?? (() => new Date()))(), error.code);
                        // Nobody else can end a computer with included hours.
                        if (!isFundedHostedMachine(row)) await noteRefusedStopInTx(tx, row, error.code);
                    }
                }).catch(input.onError);
                throw error;
            }
            await inTx(async tx => {
                await noteRefusedStopInTx(tx, row, null);
                const current = await tx.managedMachine.findUnique({ where: { id: row.id } });
                if (!current || current.archivedAt !== null) return;
                // Somebody pressed Start or a Run took it while it was being stopped: it is stopped now, and that start comes next.
                const startNext = current.intentRevision !== row.intentRevision && current.desired === 'start' && !isFundedHostedMachine(current);
                // It is off now, whoever asked; only a computer meant to be on for something newer isn't recorded as stopped.
                if (!startNext && current.desired !== 'stop' && current.desired !== row.desired) {
                    await withdrawHomeManagedStopInTx(tx, row.id);
                    return;
                }
                const endedAt = stopOptions.endedAt ?? (input.now ?? (() => new Date()))();
                await settleActiveHostedSandboxLeaseForMachineInTx(tx, {
                    managedMachineId: current.id,
                    endedAt,
                    activeStatus: 'hibernated',
                });
                await reportManagedStoppedObservationInTx(tx, current, { observedAt: endedAt.getTime() }, {
                    hostedRetentionStop: true, ...(startNext ? { startNext } : {}),
                    ...(stopOptions.buildHostedLifecycle ? { hostedLifecycle: stopOptions.buildHostedLifecycle(endedAt.getTime()) } : {}),
                });
                await failQueuedRunInTx(tx, endedAt);
            });
        };
        /**
         * Starts and stops a computer whose provider would soon delete its files, so the provider counts its time from now.
         * Nobody uses it meanwhile: no hold is opened for it, and the day the Home deletes it stays.
         */
        const renewStoppedStorage = async (row: HostedLifecycleRow): Promise<number> => {
            const power = (effect: 'start' | 'stop') => runHostedLifecycleNativeEffect({ row, effect, signal: input.signal, fetch: input.fetch });
            try {
                await power('start');
            } catch (error) {
                // It may have started before the answer got lost.
                if (!(error instanceof HostedMachineGoneError)) await power('stop').catch(input.onError);
                throw error;
            }
            await power('stop');
            const stoppedAt = (input.now ?? (() => new Date()))().getTime();
            await inTx(async tx => {
                const current = await tx.managedMachine.findUnique({ where: { id: row.id } });
                const hostedLifecycle = current && readManagedAdmissionState(current.admittedInput).hostedLifecycle;
                if (hostedLifecycle?.state !== 'stopped') return;
                await updateManagedHostedLifecycleInTx(tx, current!, { ...hostedLifecycle, stoppedAt });
            });
            return stoppedAt;
        };
        /**
         * The computer sleeps next, so nobody waits while it gets the Home's Happier. True when it isn't to be stopped now: its new
         * daemon has yet to answer, or somebody uses it again. Whatever goes wrong, the computer is stopped as without an update.
         */
        const updateQuietGuest = async (row: HostedLifecycleRow, quietSince: number): Promise<boolean> => {
            const { tried, running } = input.guestUpdates;
            // The install, and then the restart, each get the time after which the Home calls a computer silent. A slow
            // install never cuts the restart off, which could leave the computer without a daemon.
            const overdue = new AbortController();
            const startLimit = () => setTimeout(() => overdue.abort(new ManagedMachineError('provider_unavailable')), presenceTimeoutMs);
            let limit = startLimit();
            const io = { env: process.env, fetch: input.fetch, signal: AbortSignal.any([input.signal, overdue.signal]) };
            const startedAt = Date.now();
            let restarting = false;
            const isUsedAgain = () => inReadSnapshot(async tx => {
                const current = await tx.managedMachine.findUnique({ where: { id: row.id }, select: { intentRevision: true,
                    enrolledMachine: { select: { managedActivityKind: true, managedActivityIdleSince: true } } } });
                return current?.intentRevision !== row.intentRevision || current.enrolledMachine?.managedActivityKind === 'busy'
                    // Work that came and ended meanwhile began a new quiet time. A restarted daemon begins one without any work.
                    || !restarting && current.enrolledMachine?.managedActivityIdleSince?.getTime() !== quietSince
                    || await hasMachineWorkSinceInTx(tx, { homeId: row.homeId, managedId: row.id, enrolledMachineId: row.enrolledMachineId!, since: startedAt });
            });
            running.set(row.id, { quietSince, startedAt, restarted: false });
            try {
                const update = await findHostedGuestUpdate(row, io);
                if (!update || tried.get(row.id) === update.versionId) return false;
                tried.set(row.id, update.versionId);
                if (!await updateHostedGuest(row, { ...io, mayRestart: async () => {
                    if (await isUsedAgain()) return false;
                    restarting = true;
                    clearTimeout(limit);
                    limit = startLimit();
                    return true;
                } })) {
                    tried.delete(row.id);
                    return true;
                }
                running.set(row.id, { quietSince, startedAt, restarted: true });
                return true;
            } catch (error) {
                input.onError(error);
                return await isUsedAgain();
            } finally {
                clearTimeout(limit);
                if (!running.get(row.id)?.restarted) running.delete(row.id);
            }
        };
        /** Whatever goes wrong, this silence has had its start: the time the computer has for being silent goes on. */
        const startSilentGuest = async (row: HostedLifecycleRow): Promise<void> => {
            input.guestUpdates.asked.set(row.id, silenceOf(row));
            try {
                const signal = AbortSignal.any([input.signal, AbortSignal.timeout(presenceTimeoutMs)]);
                // The question whether it still exists may come after that time is over.
                await runHostedLifecycleNativeEffect({ row, signal: input.signal, fetch: input.fetch,
                    effect: () => startHostedGuest(row, { env: process.env, fetch: input.fetch, signal }) });
                await inTx(async tx => {
                    const current = await tx.managedMachine.findUnique({ where: { id: row.id }, select: { intentRevision: true } });
                    // It has the time of any other start to report.
                    if (current?.intentRevision === row.intentRevision) await commitRestoredHostedMachineInTx(tx, { managedId: row.id,
                        startedAt: (input.now ?? (() => new Date()))() });
                });
            } catch (error) {
                if (error instanceof HostedMachineGoneError) throw error;
                input.onError(error);
            }
        };
        /** The next thing to do for the files of a computer that is off: keep them at its provider, or delete them. */
        const considerStoppedStorage = async (row: HostedLifecycleRow, stoppedAt: number, deleteAt: number) => {
            const nextAt = await readStoppedStorageRenewalAt(row, stoppedAt, deleteAt) ?? deleteAt;
            consider(Date.now() + Math.max(0, nextAt - (input.now ?? (() => new Date()))().getTime()));
        };
        await Promise.all(plans.map(async ({ row, isFunded, decision, leaseWakeAt, privateExpiresAt, renewsHold }) => {
            if (input.signal.aborted) return;
            const considerRetry = () => consider(decision.kind === 'delete'
                ? nextDeleteTryAt(row, leaseByManagedId?.get(row.id)?.expiresAt, leaseNow, input.retryDelayMs) : Date.now() + input.retryDelayMs);
            try {
                // A Start or Delete asked for while it is being stopped doesn't wait for a system that ignores its shutdown.
                // The Stop is still watched: when the computer does go off, the Start comes next.
                const stopping = readManagedAdmissionState(row.admittedInput).submittedEffect;
                if (row.desired !== 'stop' && stopping?.intent === 'stop' && stopping.expectedIntentRevision !== row.intentRevision) {
                    await inTx(tx => withdrawHomeManagedStopInTx(tx, row.id));
                }
                // Nothing wants to turn it off any more.
                if (decision.kind !== 'stop' && decision.kind !== 'delete') input.providerRefusals.delete(row.id);
                if (row.desired === 'start' && decision.kind !== 'stop' && decision.kind !== 'delete'
                    && readManagedAdmissionState(row.admittedInput).refusedStart?.intentRevision === row.intentRevision) {
                    await inTx(tx => noteRefusedStopInTx(tx, row, null));
                }
                const waitsUntil = decision.kind === 'stop' || decision.kind === 'delete' ? readRefusalWait(input.providerRefusals, row) : undefined;
                if (waitsUntil !== undefined) {
                    consider(waitsUntil);
                    return;
                }
                if (decision.kind === 'delete') {
                    const current = deleteRowsById?.get(row.id);
                    const destroyMachine = input.destroyHostedMachine ?? destroyHostedPresetMachine;
                    if (current && current.intentRevision === row.intentRevision) {
                        const allocationEnded = 'allocationEnded' in decision ? decision.allocationEnded : undefined;
                        if (allocationEnded) {
                            await settleRunOfEndedPrivateAllocation(row, allocationEnded === 'time_limit', new Date(leaseNow));
                        }
                        if (await destroyMachine(current, {
                            signal: input.signal,
                            fetch: input.fetch,
                            ...(input.now ? { now: input.now } : {}),
                        })) {
                            const endedAt = (input.now ?? (() => new Date()))();
                            await inTx(async tx => {
                                if (privateExpiresAt === undefined) {
                                    await settleActiveHostedSandboxLeaseForMachineInTx(tx, {
                                        managedMachineId: current.id,
                                        endedAt,
                                        activeStatus: 'settled',
                                    });
                                }
                                await failAutomationRunWithoutContentInTx({
                                    tx,
                                    runId: current.admittedActionRequestId,
                                    accountId: current.custodianAccountId,
                                    previousState: 'queued',
                                    errorCode: 'lease_unavailable',
                                    settleWorkflowCustody: true,
                                    where: { claimedByMachineId: null, assignments: { none: {} } },
                                    now: endedAt,
                                    // Somebody's own Delete is no news to them.
                                    tellPerson: current.desired !== 'delete',
                                });
                            });
                        } else if (privateExpiresAt !== undefined && privateExpiresAt > leaseNow + input.retryDelayMs) {
                            consider(now + privateExpiresAt - leaseNow);
                        } else {
                            considerRetry();
                        }
                    }
                    input.nextRenewAt.delete(row.id);
                    return;
                }
                if (decision.kind === 'renew-storage') {
                    await considerStoppedStorage(row, await renewStoppedStorage(row), decision.deleteAt);
                    return;
                }
                if (decision.kind === 'start-happier') {
                    input.changePower(row.enrolledMachineId!, () => startSilentGuest(row));
                    consider(leaseWakeAt);
                    return;
                }
                if (decision.kind === 'start' && !('deadline' in decision)) {
                    input.changePower(row.enrolledMachineId!, async () => {
                        try {
                            await startHostedMachineAndCommit(row, { ...input, now: input.now ?? (() => new Date()) });
                        } catch (error) {
                            // When the stop after a lost answer failed too, the row wants to be off already and still needs its reason.
                            if (!input.signal.aborted) await withdrawHostedStart(row, error, ['start', 'stop']);
                            throw error;
                        }
                    });
                    return;
                }
                if (decision.kind === 'start') {
                    await startFundedHostedMachine(row, { ...input, now: input.now ?? (() => new Date()) });
                    consider(now + Math.max(0, (decision.deadline ?? leaseNow) - leaseNow));
                    return;
                }
                if (row.desired === 'stop' && decision.kind !== 'stop') {
                    if (decision.kind === 'retain') {
                        if (decision.initStoppedLifecycle) {
                            await inTx(async tx => {
                                const current = await tx.managedMachine.findUnique({ where: { id: row.id } });
                                if (!current || current.desired !== 'stop' || current.archivedAt !== null) return;
                                await updateManagedHostedLifecycleInTx(tx, current, decision.initStoppedLifecycle!);
                            });
                        }
                        consider(decision.nextAt);
                    }
                    return;
                }
                if (decision.kind === 'stop') {
                    const stopDeleteAt = 'deleteAt' in decision ? decision.deleteAt : undefined;
                    const stopLapsedAt = 'lapsedAt' in decision ? decision.lapsedAt : undefined;
                    const stopReason = 'reason' in decision ? decision.reason : undefined;
                    const stop = () => stopHostedMachineAndCommit(row, {
                        ...(isFunded ? { buildHostedLifecycle: (endedAt: number) => buildStoppedHostedLifecycle(endedAt, stopDeleteAt, stopLapsedAt) } : {}),
                        // A Run that never reached this computer cannot start on it any more: say so instead of leaving it queued.
                        ...(stopReason === 'lease_expired' ? { queuedRunErrorCode: 'lease_unavailable' as const }
                            // It reported before, and the provider did start it: its Happier is what doesn't answer.
                            : stopReason === 'silent' && !isNeverReportedMachine(row.enrolledMachine!) ? { queuedRunErrorCode: 'daemon_not_running' as const }
                            : stopReason === 'never_connected' || stopReason === 'silent' || stopReason === 'quiet' ? { queuedRunErrorCode: 'provider_unavailable' as const } : {}),
                        retryRunWhenGone: stopReason === 'silent',
                    });
                    input.nextRenewAt.delete(row.id);
                    const updating = input.guestUpdates.running.get(row.id);
                    // Its own update stops it, or lets it go on.
                    if (stopReason === 'quiet' && updating && !updating.restarted) return;
                    input.guestUpdates.running.delete(row.id);
                    const quietSince = row.enrolledMachine?.managedActivityIdleSince?.getTime();
                    const heldUntil = leaseByManagedId?.get(row.id)?.expiresAt.getTime();
                    if (stopReason === 'quiet' && !updating && quietSince !== undefined && RetentionV1Schema.parse(row.retention).kind === 'unused'
                        && (!isFunded || heldUntil !== undefined && heldUntil - leaseNow > 2 * presenceTimeoutMs)) {
                        input.changePower(row.enrolledMachineId!, async () => {
                            if (!await updateQuietGuest(row, quietSince)) await stop();
                        });
                        return;
                    }
                    if (!isFunded) {
                        input.changePower(row.enrolledMachineId!, stop);
                        return;
                    }
                    await stop();
                    const stoppedAt = (input.now ?? (() => new Date()))().getTime();
                    await considerStoppedStorage(row, stoppedAt, stopDeleteAt ?? stoppedAt + HOSTED_SANDBOX_DELETE_AFTER_MS);
                    return;
                }
                if (row.desired === 'start' && row.presetId && queuedUnassignedRunIds?.has(row.admittedActionRequestId)) {
                    try {
                        await input.onMachineReady?.({
                            managedId: row.id,
                            runId: row.admittedActionRequestId,
                            requesterAccountId: row.custodianAccountId,
                            presetId: row.presetId,
                        });
                    } catch (error) {
                        input.onError(error);
                        consider(Date.now() + input.retryDelayMs);
                    }
                }
                consider(leaseWakeAt);
                if (renewsHold !== undefined) {
                    // A Broker that doesn't answer is asked again when half of the time is left, like one that has no more to give.
                    const endsAt = await renewPrivateAllocation({ row, leaseExpiresAt: renewsHold, now: new Date(leaseNow), signal: input.signal })
                        .catch((error: unknown) => { input.onError(error); return leaseNow; });
                    if (endsAt - leaseNow > PRIVATE_RENEWAL_LEAD_MS) {
                        consider(now + endsAt - leaseNow - PRIVATE_RENEWAL_LEAD_MS);
                        return;
                    }
                }
                if ('nextAt' in decision) consider(decision.nextAt);
                if (privateExpiresAt !== undefined) return;
                const scheduledRenewal = input.nextRenewAt.get(row.id);
                if (scheduledRenewal !== undefined && scheduledRenewal > now) {
                    if (Number.isFinite(scheduledRenewal)) consider(scheduledRenewal);
                    return;
                }
                const renewedAt = await runHostedLifecycleNativeEffect({ row, effect: 'renew',
                    signal: input.signal, fetch: input.fetch });
                if (typeof renewedAt === 'number') {
                    input.nextRenewAt.set(row.id, renewedAt);
                    consider(renewedAt);
                } else {
                    input.nextRenewAt.set(row.id, Number.POSITIVE_INFINITY);
                }
            } catch (error) {
                input.onError(error);
                if (await input.settleIfGone(error)) return;
                if (decision.kind === 'delete') noteProviderRefusal(input.providerRefusals, row, error, input.retryDelayMs);
                considerRetry();
            }
        }));
        after = page.length === hostedLifecyclePageSize ? page.at(-1)?.id : undefined;
    } while (after && !input.signal.aborted);
    if (!input.machineIds) for (const id of input.nextRenewAt.keys()) if (!seen.has(id)) input.nextRenewAt.delete(id);
    return earliest;
}

export function createHostedPresetSandboxProvisioner(options: Readonly<{
    env?: NodeJS.ProcessEnv;
    fetch?: typeof fetch;
}> = {}): HostedPresetSandboxProvisioner {
    const env = options.env ?? process.env;
    const request = options.fetch ?? fetch;
    return async ({ job, managed, presetContent, signal }) => {
        if (job.privateProvision) throw new ManagedMachineError('automation_rearm_required');
        const escrow = job.hostedEscrowArmingGrantId ? await inReadSnapshot(async tx => {
            const row = await tx.managedMachine.findUnique({ where: { id: managed.id } });
            const pinned = row && row.intentRevision === managed.intentRevision
                ? await openHostedPresetSandboxEscrowInTx(tx, job, row) : null;
            if (!pinned) throw new ManagedMachineError('automation_rearm_required');
            return pinned;
        }) : null;
        const snapshot = escrow?.presetContent ?? presetContent;
        const content = ManagedMachinePresetStoredContentV1Schema.safeParse(snapshot?.content);
        const opened = escrow?.opened ?? (content.data?.t === 'plain' ? content.data.v : undefined);
        const launch = opened?.launch;
        const ref = 'bootstrapCredentialRef' in managed ? managed.bootstrapCredentialRef : undefined;
        const credentialRef: HostedCredentialRef | undefined = opened?.funding?.kind === 'home' ? { kind: 'home' }
            : ref?.resourceRevision === undefined ? undefined
                : { kind: 'saved_secret', resourceId: ref.resourceId, resourceRevision: ref.resourceRevision };
        if (!isManagedOpaquePresetMachineV1(managed) || !snapshot || !content.success
            || !opened || !launch || !isJsonObject(launch.choices) || !credentialRef) {
            throw new ManagedMachineError('provider_unavailable');
        }
        const { target, provider, policy, credential, account } = await openHostedProvider({
            managedId: managed.id, requesterAccountId: job.requesterAccountId, requestId: job.requestId,
            pluginId: launch.provider.pluginId, localId: launch.provider.localId, credentialRef,
        });
        // An encrypted Account's own device makes these servers; the Home has no way to finish one for it.
        if (target.transport === 'ssh' && escrow) throw new ManagedMachineNativeRefusal('automation_hosted_escrow_not_supported');
        const { PLUGIN: plugin } = provider;
        // Legacy hosted aliases resolve through the bundled target. Retain its
        // canonical identity with the provider's qualified native result.
        // A rented server gets the same user and protections as one a person's device makes.
        const normalized = { ...opened, ...(target.transport === 'ssh' ? { enrollmentIdentity: MANAGED_SERVER_ENROLLMENT_IDENTITY_V1 } : {}), launch: { ...launch, provider: {
            pluginId: plugin.manifest.id, localId: target.localId,
        } } };
        const normalizedContent = content.data.t === 'plain'
            ? ManagedMachinePresetStoredContentV1Schema.parse({ t: 'plain', v: normalized }) : content.data;
        const correlation = { homeId: job.homeId, requestId: job.requestId, managedId: managed.id,
            expectedIntentRevision: managed.intentRevision };
        const server = target.transport === 'ssh' ? await openHostedServerGuest({ env, managedId: managed.id, credentialRef, correlation,
            enrolledMachineId: managed.enrolledMachineId }) : undefined;
        signal.throwIfAborted();
        if (managed.allocation === 'unsubmitted' && !(await submitManagedAcquire(correlation)).submitted) {
            throw new ManagedMachineError('intent_changed');
        }
        let expectedPresetContentDigest = digestManagedControllerPresetContentV1(snapshot.content);
        const provisioned = await runManagedMachineProviderSandboxProvision({
            plugin, pluginId: plugin.manifest.id, localId: target.localId, managedId: managed.id,
            choices: launch.choices, retention: managed.retention, signal, fetch: request, requestId: job.requestId,
            ...policy,
            retainedResult: opened.nativeResult,
            recoverUnreportedSubmission: managed.allocation === 'may-exist' && opened.nativeResult === undefined,
            guest: { preset: normalized, guestCli: managed.guestCli ?? readServerGuestCliIdentity(env), readHomeUrl: async () => (await readHostedHomeAddress(env)).applicationUrl,
                ...(server ? { server } : {}) },
            async reportResult(nativeResult, preparationExecution) {
                const dataKey = escrow ? decodeBase64(escrow.copyDataKey) : undefined;
                let prepared: ReturnType<typeof prepareManagedOpaquePresetReportV1>;
                try {
                    prepared = prepareManagedOpaquePresetReportV1({
                        machine: managed, content: normalizedContent, recipients: snapshot.recipients,
                        opened: normalized, accountId: job.requesterAccountId, randomBytes, nativeResult, dataKey, preparationExecution,
                    });
                } finally {
                    dataKey?.fill(0);
                }
                if (!prepared) throw new ManagedMachineError('invalid_request');
                await reportManagedAcquire({ ...correlation, presetContent: prepared.content,
                    result: projectManagedOpaquePresetAcquireResultV1(nativeResult),
                    // A computer the provider just made is on, and somebody has to stop it.
                    ...(nativeResult.kind === 'bound' ? { observation: { observedAt: Date.now(), availability: 'present' as const, power: 'running' as const } } : {}),
                }, { expectedPresetContentDigest });
                if (nativeResult.kind === 'bound') {
                    await inTx(async tx => {
                        const lease = await tx.hostedSandboxLease.findUnique({ where: { managedMachineId: managed.id } });
                        if (lease && lease.status === 'reserved' && lease.providerResourceId === null) {
                            await recordHostedSandboxResourceInTx(tx, {
                                leaseId: lease.id,
                                fenceToken: lease.fenceToken,
                                providerResourceId: extractHostedSandboxProviderResourceId(nativeResult.resource.value, managed.id),
                                resource: nativeResult.resource.value as Prisma.InputJsonValue,
                            });
                        }
                    });
                }
                expectedPresetContentDigest = digestManagedControllerPresetContentV1(prepared.content);
            },
            bindMaterializer: context => createHostedMachineMaterializer(target, provider, credential, context, account),
        });
        const { installation, ...enrollment } = provisioned;
        return { ...enrollment, hostedInstallation: installation };
    };
}

async function provisionPrivateHostedPreset(
    job: HostedPresetControllerJobCapability,
    lease: Readonly<{ id: string; fenceToken: string; provider: string; expiresAt: Date; providerResourceId: string | null }>,
    clockNow: () => Date,
    signal: AbortSignal,
): Promise<void> {
    if (!job.privateProvision) throw new ManagedMachineError('automation_rearm_required');
    const { arm, scheduledFor, press } = job.privateProvision;
    const { brokerId, armId } = arm;
    const { runId, managedId } = derivePrivateProvisionBrokerIdsV1(arm, scheduledFor);
    const request = {
        v: 1, operation: 'managed.provision', brokerId, armId, scheduledFor, provider: lease.provider, leaseExpiresAt: lease.expiresAt.getTime(),
        ...(press ? { press } : {}),
    } satisfies PrivateProvisionBrokerOperationRequestV1;
    const receipt = await submitPrivateBrokerRequest(PRIVATE_PROVISION_BROKER_OPERATION_HTTP_PATH_V1,
        request, PrivateProvisionBrokerOperationResultV1Schema, signal);
    if ('ok' in receipt) {
        if (press && receipt.errorCode === 'broker_operation_unavailable') throw new ManagedMachineError('automation_rearm_required');
        throwPrivateProvisionRefusal(receipt);
    }
    if ('state' in receipt) {
        // The Broker knows that this provider made nothing, so the next one in the operator's order gets the same operation.
        const home = await loadHomeCompute();
        const next = await inTx(async tx => {
            await assertHostedPresetRunStillQueuedInTx(tx, {
                homeId: job.homeId, runId, requesterAccountId: job.requesterAccountId, presetId: job.presetId,
            });
            return await moveHoldToNextHomeProviderInTx(tx, home, { managedMachineId: managedId, size: arm.funding.size,
                refusal: receipt.code, now: clockNow() });
        }, sandboxReserveTx);
        if (!next || next === 'none_left') throw new ManagedMachineNativeRefusal('provider_unavailable');
        return await provisionPrivateHostedPreset(job, { ...lease, provider: next.id }, clockNow, signal);
    }
    if (receipt.nativeResult.kind !== 'bound') throw new ManagedMachineError('provider_unavailable');
    const nativeResource = receipt.nativeResult.resource.value;
    if (!isJsonObject(nativeResource)) throw new ManagedMachineError('automation_rearm_required');
    signal.throwIfAborted();
    const enrolled = await inTx(async tx => {
        await assertHostedPresetRunStillQueuedInTx(tx, {
            homeId: job.homeId, runId, requesterAccountId: job.requesterAccountId, presetId: job.presetId,
        });
        if (lease.providerResourceId === null) {
            await recordHostedSandboxResourceInTx(tx, { leaseId: lease.id, fenceToken: lease.fenceToken,
                providerResourceId: extractHostedSandboxProviderResourceId(nativeResource, managedId), resource: nativeResource });
        }
        return enrollHostedPresetSandboxInTx(tx, {
            job, managedId, nativeResource,
            installationPublicKey: decodeBase64(receipt.installation.installationEd25519Pk, 'base64url'),
            privateProvision: { arm, scheduledFor, receipt },
        });
    });
    if (!enrolled.nativeRegistration || enrolled.nativeRegistrationIntentRevision === undefined) {
        throw new ManagedMachineError('automation_rearm_required');
    }
    const completion = {
        v: 1, brokerId, armId, scheduledFor,
        operation: 'managed.provision.complete', token: enrolled.nativeRegistration.token,
        intentRevision: enrolled.nativeRegistrationIntentRevision,
    } satisfies PrivateProvisionBrokerOperationCompletionV1;
    const result = await submitPrivateBrokerRequest(PRIVATE_PROVISION_BROKER_OPERATION_HTTP_PATH_V1, completion,
        PrivateProvisionBrokerOperationCompletionAcceptedV1Schema, signal);
    if ('ok' in result) throwPrivateProvisionRefusal(result);
    const startedAt = clockNow();
    await inTx(async tx => {
        await assertHostedPresetRunStillQueuedInTx(tx, {
            homeId: job.homeId, runId, requesterAccountId: job.requesterAccountId, presetId: job.presetId,
        });
        const row = await tx.managedMachine.findUniqueOrThrow({ where: { id: managedId } });
        if (row.desired !== 'start' || row.archivedAt !== null) throw new ManagedMachineError('intent_changed');
        await beginHostedSandboxLeaseInTx(tx, {
            leaseId: lease.id, fenceToken: lease.fenceToken,
            providerResourceId: extractHostedSandboxProviderResourceId(nativeResource, managedId), resource: nativeResource, startedAt,
        });
        await updateManagedHostedLifecycleInTx(tx, row, { state: 'running', deleteAt: null });
    });
}

/** Drains committed Home-owned preset Runs on startup and on durable-change wakes. */
export function startHostedPresetWorker(options: Readonly<{
    fetch?: typeof fetch;
    redisEnabled?: boolean;
    redisClient?: NonNullable<Parameters<typeof subscribeHostedPresetWake>[1]>['redisClient'];
    serverRole?: 'all' | 'api' | 'worker';
    fallbackPollMs?: number;
    provisionSandbox?: HostedPresetSandboxProvisioner;
    /** Invoked ONLY after shared enrollment and first ready observation of the credential-bound installation (defaults to preparing a restricted Workflow start). */
    onReadyPlacement?: (placement: HostedReadyPlacementV1) => Promise<HostedReadyRunGrant | void> | HostedReadyRunGrant | void;
    /** Optional host hook to wake a reused stopped hosted Machine (defaults to provider `power: start`). */
    wakeStoppedMachine?: HostedMachinePower;
    /** Optional host hook to stop a hosted Machine at retention stop (defaults to provider `power: stop`). */
    stopHostedMachine?: HostedMachinePower;
    /** Optional host hook to destroy a hosted Machine at delete/orphan-reap (defaults to `destroyHostedPresetMachine`). */
    destroyHostedMachine?: (row: StoredManagedMachine, io: Readonly<{ signal: AbortSignal; fetch: typeof fetch; now?: () => Date }>) => Promise<boolean>;
    now?: () => Date;
    onError?: (error: unknown) => void;
}> = {}) {
    const controller = new AbortController();
    const hearingSince = Date.now();
    const provisionSandbox = options.provisionSandbox ?? createHostedPresetSandboxProvisioner({ env: process.env, fetch: options.fetch });
    const onReadyPlacement = options.onReadyPlacement ?? prepareHostedRestrictedWorkflowReadyGrant;
    const clockNow = options.now ?? (() => new Date());
    let active: Promise<void> | null = null;
    let dirty = false;
    let redisAvailable = false;
    let retryPending = false;
    let fullLifecyclePending = true;
    let jobWakePending = true;
    /** Machines whose accepted work was just committed; `null` reads every sleeping one, after hints may have been missed. */
    let acceptedWorkMachineIds: Set<string> | null = null;
    const changedMachineIds = new Set<string>();
    const changedRunIds = new Set<string>();
    let lifecycleNextAt: number | undefined;
    /** Usage limits that reset until then have had their start. */
    let resetsStartedUntil = 0;
    const nextRenewAt = new Map<string, number>();
    const providerRefusals: ProviderRefusals = new Map();
    const guestUpdates: HostedGuestUpdates = { tried: new Map(), running: new Map(), asked: new Map() };
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const recoveryDelayMs = options.fallbackPollMs ?? 5_000;
    const onError = options.onError ?? ((error: unknown) => warn(
        { module: 'hosted-preset-worker', errorName: error instanceof Error ? error.name : 'unknown',
            errorCode: readActionErrorCodeV1(error) }, 'Could not process hosted preset Run',
    ));

    type Candidate = Awaited<ReturnType<typeof readHostedPresetAutomationRunJobsInTx>>['jobs'][number];
    const jobs = new Map<string, { controller: AbortController; completion: Promise<void> }>();
    /** Starts and Stops that are going on, by enrolled Machine. */
    const powering = new Map<string, Promise<void>>();
    type PresetCapacityCheck = {
        since: number;
        askAgainAt?: number;
        missing: Map<string, Pick<StoredManagedMachine, 'admittedActionRequestId' | 'intentRevision'>>;
    };
    const presetCapacityChecks = new Map<string, PresetCapacityCheck>();

    function changePower(enrolledMachineId: string, change: () => Promise<void>): void {
        if (powering.has(enrolledMachineId)) return;
        powering.set(enrolledMachineId, change().then(() => true, (error: unknown) => { onError(error); return settleIfGone(error); }).then(changed => {
            powering.delete(enrolledMachineId);
            // What comes next for this computer is decided from its new state.
            if (changed) wake({ kind: 'machine', machineId: enrolledMachineId });
            else { retryPending = true; scheduleRecovery(); }
        }));
    }

    /** Every way to notice a missing computer ends here: it is recorded as deleted, and a Run that waited for it gets another. */
    async function settleIfGone(error: unknown, signal = controller.signal): Promise<boolean> {
        if (!(error instanceof HostedMachineGoneError) || signal.aborted) return false;
        try {
            const { settled, waitingRunId } = await settleGoneHostedMachine(error.managedId, { signal, fetch: options.fetch ?? fetch,
                destroyHostedMachine: options.destroyHostedMachine, now: clockNow });
            if (waitingRunId) wake({ kind: 'run', runId: waitingRunId });
            return settled;
        } catch (settlementError) {
            onError(settlementError);
            return false;
        }
    }

    async function releaseGonePresetSlot(job: HostedPresetControllerJobCapability, signal: AbortSignal): Promise<boolean> {
        const now = Date.now();
        const key = job.presetId;
        const previous = presetCapacityChecks.get(key);
        if (signal.aborted || previous && (previous.askAgainAt === undefined || previous.askAgainAt > now)) return false;
        const check: PresetCapacityCheck = { since: previous?.since ?? now, missing: new Map() };
        presetCapacityChecks.set(key, check);
        const eligible = {
            ...machinePresetOccupiedSlotsWhere(job),
            custodianAccountId: job.requesterAccountId, allocation: 'bound', creationState: 'active',
            controllerMachineId: null, controllerInstallationId: null, enrolledMachineId: { not: null },
            desired: { notIn: ['delete', 'rebuild'] },
        } satisfies Prisma.ManagedMachineWhereInput;
        const changingPower = (row: Pick<StoredManagedMachine, 'admittedInput' | 'enrolledMachineId'>) =>
            (row.enrolledMachineId !== null && powering.has(row.enrolledMachineId)) || readManagedAdmissionState(row.admittedInput).submittedEffect;
        try {
            const rows = await db.managedMachine.findMany({
                where: eligible,
                select: { id: true, homeId: true, custodianAccountId: true, admittedActionRequestId: true,
                    admittedInput: true, launch: true, presetId: true, bootstrapCredentialRef: true, createdAt: true,
                    intentRevision: true, enrolledMachineId: true },
            });
            for (const row of rows) {
                if (signal.aborted) break;
                if (changingPower(row)) continue;
                try {
                    await runHostedLifecycleNativeEffect({ row, effect: 'inspect', signal, fetch: options.fetch ?? fetch });
                } catch (error) {
                    if (!(error instanceof HostedMachineGoneError) || signal.aborted) continue;
                    const first = previous?.missing.get(row.id);
                    // Confirm on a later pass so one temporary provider miss cannot retire the computer.
                    if (first?.intentRevision !== row.intentRevision || first.admittedActionRequestId !== row.admittedActionRequestId) {
                        check.missing.set(row.id, { intentRevision: row.intentRevision, admittedActionRequestId: row.admittedActionRequestId });
                        continue;
                    }
                    // The provider call can overlap a power change or a new intent.
                    const current = await db.managedMachine.findFirst({
                        where: { ...eligible, id: row.id, intentRevision: row.intentRevision, admittedActionRequestId: row.admittedActionRequestId },
                        select: { admittedInput: true, enrolledMachineId: true },
                    });
                    if (current && !changingPower(current) && await settleIfGone(error, signal)) {
                        presetCapacityChecks.delete(key);
                        return true;
                    }
                }
            }
            return false;
        } finally {
            if (signal.aborted) presetCapacityChecks.delete(key);
            else check.askAgainAt = nextProviderRefusalTryAt(check.missing.size ? now : check.since, now, recoveryDelayMs);
        }
    }

    function scheduleRecovery(): void {
        const needsRemoteWakeFallback = !redisAvailable
            && (options.serverRole === 'worker' || options.redisEnabled === true);
        const needsRecovery = (options.serverRole === 'worker' || options.serverRole === 'all') && !controller.signal.aborted
            && (needsRemoteWakeFallback || retryPending || lifecycleNextAt !== undefined);
        clearTimeout(deadline);
        deadline = undefined;
        if (needsRecovery) {
            const delay = Math.max(0, Math.min(
                needsRemoteWakeFallback || retryPending ? recoveryDelayMs : Number.POSITIVE_INFINITY,
                lifecycleNextAt === undefined ? Number.POSITIVE_INFINITY : lifecycleNextAt - Date.now(),
            ));
            const maxTimerDelayMs = 2_147_483_647;
            deadline = setTimeout(() => {
                deadline = undefined;
                if (delay > maxTimerDelayMs) {
                    scheduleRecovery();
                    return;
                }
                const fireJobScan = needsRemoteWakeFallback || retryPending;
                const fireLifecycle = needsRemoteWakeFallback
                    || retryPending
                    || fullLifecyclePending
                    || (lifecycleNextAt !== undefined && lifecycleNextAt <= Date.now());
                if (!fireJobScan && !fireLifecycle) {
                    scheduleRecovery();
                    return;
                }
                retryPending = false;
                if (fireLifecycle) fullLifecyclePending = true;
                if (fireJobScan) wake();
                else wake({ kind: 'lifecycle' });
            }, Math.min(delay, maxTimerDelayMs));
            deadline.unref();
        }
    }

    /**
     * The computer this start is still waiting for, if the Home never heard from it. Once Happier is on it, it only gets the time
     * after which any computer counts as offline: the start that keeps failing knows the cause, and the sweep would only know that it is silent.
     * One its provider can't turn off keeps its start: ended here, it would stay on while the next Run makes another one.
     * One that reported before is this start's to end only after that same time without a word, and once its Happier was asked to start.
     */
    async function readNeverConnected(managedId: string, requestId: string): Promise<Readonly<{ row: StoredManagedMachine; overdue: boolean; reported: boolean }> | null> {
        const row = await db.managedMachine.findFirst({ where: { id: managedId, admittedActionRequestId: requestId, allocation: 'bound', archivedAt: null,
            OR: [{ enrolledMachineId: null }, { enrolledMachine: { is: { active: false } } }] },
            include: { enrolledMachine: { select: { lastActiveAt: true, active: true, daemonStateVersion: true } } } }).catch((error: unknown) => { onError(error); return null; });
        // Credits end by their own rules.
        if (!row || (row.enrolledMachineId && (isFundedHostedMachine(row) || !await canStopHostedMachine(row)))) return null;
        // One that is still off has not been started yet, so its time has not begun.
        const reported = row.enrolledMachine !== null && !isNeverReportedMachine(row.enrolledMachine);
        const overdue = !(row.enrolledMachineId && isManagedMachineObservedAsleep(row)) && isSilentTooLong(row) && !(reported && isHappierYetToStart(row));
        return overdue || !reported ? { row, overdue, reported } : null;
    }

    /** Why a start whose time is over failed. The provider did start a computer that reported before: its Happier is what doesn't answer. */
    function readOverdueCode({ reported }: Readonly<{ reported: boolean }>, error: unknown): string {
        return reported ? 'daemon_not_running' : readActionErrorCodeV1(error) ?? 'provider_unavailable';
    }

    /** Before a silent computer that is on is given up, the sweep asks its Happier to start, and that has to end. */
    function isHappierYetToStart(row: StoredManagedMachine & Readonly<{ enrolledMachine: Readonly<{ lastActiveAt: Date }> | null }>): boolean {
        return row.desired === 'start' && !isManagedMachineObservedAsleep(row) && (guestUpdates.asked.get(row.id) !== silenceOf(row) || powering.has(row.enrolledMachineId!));
    }

    function isSilentTooLong(row: StoredManagedMachine & Readonly<{ enrolledMachine: Readonly<{ lastActiveAt: Date }> | null }>): boolean {
        const kept = RetentionV1Schema.parse(row.retention);
        const retention = row.enrolledMachineId ? { kind: 'unused', afterMs: 0, effect: 'stop' } as const
            // Keeping it until deleted is a promise about a computer someone uses. Nobody ever got this one.
            : kept.kind === 'until-delete' ? { kind: 'unused', afterMs: DEFAULT_MACHINE_UNUSED_RETENTION_MS_V1, effect: 'delete' } as const : kept;
        return decideHostedMachineLifecycle({ now: Date.now(), startedAt: Math.max(row.createdAt.getTime(), observedRunningAt(row)),
            hearingSince, active: false, lastActiveAt: row.enrolledMachine?.lastActiveAt.getTime() ?? null, activity: null, retention,
            presenceTimeoutMs: resolvePresenceTimeoutConfig().machineTimeoutMs }).kind !== 'retain';
    }

    /**
     * The Preset's own computer comes before another one, also while nothing is heard from it. A short silence is waited
     * for: it may be working for somebody. After the time that makes any computer offline it is turned off, and this Run
     * takes it once it is.
     */
    async function waitsForSilentComputer(input: Parameters<typeof findSilentHostedPresetMachineInTx>[1]): Promise<boolean> {
        const silent = await inReadSnapshot(tx => findSilentHostedPresetMachineInTx(tx, input));
        if (!silent || !await canStopHostedMachine(silent)) return false;
        // One that is still off has no Happier to ask.
        if (isHappierYetToStart(silent)) {
            wake({ kind: 'machine', machineId: silent.enrolledMachineId! });
            return true;
        }
        const ended = await inTx(async tx => {
            const row = await findSilentHostedPresetMachineInTx(tx, { ...input, managedId: silent.id });
            return row !== null && isSilentTooLong(row) && await withdrawHostedStartInTx(tx, row, 'daemon_not_running');
        });
        if (ended) wake({ kind: 'machine', machineId: silent.enrolledMachineId! });
        return true;
    }

    /** Settles a start that failed. The computer nobody heard from has nothing left to wait for, so the sweep turns it off. */
    async function settleFailedStart(unheard: StoredManagedMachine | undefined, errorCode: string, settleInTx: (tx: Tx) => Promise<boolean>): Promise<boolean> {
        const machineId = unheard?.enrolledMachineId;
        const settled = await inTx(async tx => {
            if (!await settleInTx(tx)) return false;
            // Somebody's own Stop needs no reason. A computer changed meanwhile is looked at again: nobody else would turn it off.
            if (machineId && unheard.desired === 'start' && !await withdrawHostedStartInTx(tx, unheard, errorCode)) throw new ManagedMachineError('intent_changed');
            return true;
        });
        if (settled && machineId) wake({ kind: 'machine', machineId });
        return settled;
    }

    async function settleUnassignedRunRefusal(input: Readonly<{
        runId: string;
        requesterAccountId: string;
    }>, errorCode: string): Promise<void> {
        try {
            await inTx(tx => failAutomationRunWithoutContentInTx({
                tx,
                runId: input.runId,
                accountId: input.requesterAccountId,
                previousState: 'queued',
                errorCode,
                settleWorkflowCustody: true,
                where: { claimedByMachineId: null, assignments: { none: {} } },
                now: clockNow(),
                tellPerson: true,
            }));
        } catch (settlementError) {
            onError(settlementError);
        }
    }

    async function tryEmitReadyPlacementAndBind(input: Readonly<{
        homeId: string;
        managedId: string;
        runId: string;
        requesterAccountId: string;
        presetId: string;
        job?: HostedPresetControllerJobCapability;
        readyPlacement?: HostedReadyPlacementV1;
        signal?: AbortSignal;
    }>): Promise<'bound' | 'not_bound'> {
        const signal = input.signal ?? controller.signal;
        if (signal.aborted) return 'not_bound';
        const placement = input.readyPlacement ?? await inReadSnapshot(tx => readHostedPresetReadyPlacementInTx(tx, {
            homeId: input.homeId,
            managedId: input.managedId,
            runId: input.runId,
        }));
        if (!placement || signal.aborted) return 'not_bound';
        let hostedRunGrant: HostedReadyRunGrant | void;
        try {
            // Forward any typed refusal from the ready-placement consumer unchanged without fallback.
            hostedRunGrant = await onReadyPlacement(placement);
        } catch (error) {
            if (signal.aborted) return 'not_bound';
            const errorCode = error instanceof HostedTermsOptInRequiredError ? 'terms_acceptance_required'
                : readActionErrorCodeV1(error);
            if (errorCode) await settleUnassignedRunRefusal(input, errorCode);
            throw error;
        }
        if (signal.aborted) return 'not_bound';
        const job = input.job ?? await inReadSnapshot(tx => issueHostedPresetControllerJobCapabilityInTx(tx, {
            homeId: input.homeId,
            requesterAccountId: input.requesterAccountId,
            requestId: input.runId,
            presetId: input.presetId,
        }));
        try {
            return await inTx(async tx => {
                if (signal.aborted) return 'not_bound' as const;
                const binding = await bindHostedPresetSandboxToAutomationRunInTx(tx, {
                    job,
                    managedId: placement.managedId,
                    enrolledMachineId: placement.machineId,
                    expectedInstallationId: placement.installationId,
                    ...(hostedRunGrant ? { hostedRunGrant } : {}),
                });
                return binding.bound ? 'bound' as const : 'not_bound' as const;
            });
        } catch (error) {
            if (signal.aborted) return 'not_bound';
            if (error instanceof ManagedMachineError
                && (error.code === 'no_trusted_machine_online' || error.code === 'automation_rearm_required')) {
                await settleUnassignedRunRefusal(input, error.code);
            }
            throw error;
        }
    }

    async function wakeStoppedHostedMachine(input: Readonly<{
        homeId: string;
        managedId: string;
        enrolledMachineId: string;
        signal?: AbortSignal;
    }>): Promise<void> {
        const signal = input.signal ?? controller.signal;
        if (options.wakeStoppedMachine) {
            await options.wakeStoppedMachine({ ...input, signal });
            return;
        }
        const rows = await readHostedLifecyclePage(input.homeId, undefined, [input.enrolledMachineId]);
        const row = rows.find(candidate => candidate.id === input.managedId);
        if (!row) throw new ManagedMachineError('provider_unavailable');
        await runHostedLifecycleNativeEffect({
            row,
            effect: 'start',
            signal,
            fetch: options.fetch ?? fetch,
        });
    }

    /** Accepted work wakes the sleeping computer it waits for: the Home is the controller of the computers it runs. */
    async function wakeForAcceptedWork(homeId: string, machineIds: readonly string[] | undefined,
        sweepMachines: (machineIds: readonly string[]) => Promise<void>): Promise<void> {
        await startSleeping(await inReadSnapshot(tx => readHomeStartWakeTargetsInTx(tx, { homeId, ...(machineIds ? { machineIds } : {}) })), sweepMachines);
    }

    async function startSleeping(waiting: Awaited<ReturnType<typeof readHomeStartWakeTargetsInTx>>,
        sweepMachines: (machineIds: readonly string[]) => Promise<void>): Promise<void> {
        if (waiting.length === 0) return;
        const erasing = await readErasingAccounts(db, waiting.map(({ row }) => row.custodianAccountId));
        await Promise.all(waiting.map(async ({ row, targets }) => {
            // A Run that is already starting this computer brings it up for the other work too.
            if (controller.signal.aborted || erasing.has(row.custodianAccountId) || jobs.has(row.admittedActionRequestId)) return;
            const start = async () => { try {
                if (isFundedHostedMachine(row)) {
                    // The sweep owns funded Starts, with their hold on the person's credits.
                    await inTx(async tx => {
                        const changed = await tx.managedMachine.updateMany({
                            where: { id: row.id, desired: 'stop', intentRevision: row.intentRevision, archivedAt: null },
                            data: { desired: 'start', desiredWhen: 'now', intentRevision: { increment: 1 } },
                        });
                        if (changed.count === 1) await invalidateManagedMachineInTx(tx, await tx.managedMachine.findUniqueOrThrow({ where: { id: row.id } }));
                    });
                    await sweepMachines([row.enrolledMachineId!]);
                    const swept = await db.managedMachine.findUnique({ where: { id: row.id }, select: { observation: true } });
                    if ((swept?.observation as { power?: unknown } | null)?.power === 'running' || controller.signal.aborted) return;
                    // The message says it failed, so the start ends here too; the next look stops what may have started.
                    const error = new ManagedMachineError('provider_unavailable');
                    await withdrawHostedStart({ id: row.id, intentRevision: row.intentRevision + 1 }, error);
                    throw error;
                }
                await startHostedMachineAndCommit(row, { signal: controller.signal, fetch: options.fetch ?? fetch, now: clockNow, onError,
                    wakeStoppedMachine: options.wakeStoppedMachine, stopHostedMachine: options.stopHostedMachine });
                changedMachineIds.add(row.enrolledMachineId!);
                dirty = true;
            } catch (error) {
                onError(error);
                // The next Home start reads all waiting work again.
                if (controller.signal.aborted) return;
                changedMachineIds.add(row.enrolledMachineId!);
                dirty = true;
                // The person sees on the message itself that its computer did not start, and can send it again.
                for (const target of targets) {
                    if (target.origin.kind !== 'session-input') continue;
                    const { session, pendingRequestId, requestedAt } = target.origin;
                    const failed = await markPendingActivationFailed({ actorUserId: row.custodianAccountId, sessionId: session.sessionId,
                        requestId: pendingRequestId, requestedAt, failureCode: 'managed_start_failed',
                        managedController: { custodianAccountId: row.custodianAccountId, target } });
                    if (failed.ok && failed.didFail) await emitPendingChanged({ sessionId: session.sessionId,
                        changedByAccountId: row.custodianAccountId, pendingCount: failed.pendingCount,
                        pendingBlockedCount: failed.pendingBlockedCount, pendingVersion: failed.pendingVersion,
                        recipientCursors: failed.recipientCursors });
                }
                await settleIfGone(error);
            } };
            if (isFundedHostedMachine(row)) await start();
            else changePower(row.enrolledMachineId!, start);
        }));
    }

    async function stopWokenHostedMachineBestEffort(input: Readonly<{
        homeId: string;
        managedId: string;
        enrolledMachineId: string;
    }>): Promise<void> {
        if (options.stopHostedMachine) {
            await options.stopHostedMachine({
                homeId: input.homeId,
                managedId: input.managedId,
                enrolledMachineId: input.enrolledMachineId,
                signal: controller.signal,
            }).catch(onError);
            return;
        }
        const rows = await readHostedLifecyclePage(input.homeId, undefined, [input.enrolledMachineId]).catch(() => []);
        const stopRow = rows.find(candidateRow => candidateRow.id === input.managedId);
        if (stopRow) {
            await runHostedLifecycleNativeEffect({
                row: stopRow,
                effect: 'stop',
                signal: controller.signal,
                fetch: options.fetch ?? fetch,
            }).catch(onError);
        }
    }

    type MakeHostedComputerInput = Parameters<typeof makeHostedComputerOnce>[0];
    /** Only a provider that certainly made nothing hands over to the next one in the operator's order. */
    async function makeHostedComputer(input: MakeHostedComputerInput): Promise<void> {
        try {
            await makeHostedComputerOnce(input);
        } catch (error) {
            if (!(error instanceof ManagedMachineNativeRefusal) || input.signal.aborted) throw error;
            const home = await loadHomeCompute();
            const next = await inTx(async tx => {
                await input.assertCurrentInTx(tx);
                return await moveToNextHomeProviderInTx(tx, home, { managedMachineId: input.managed.id, refusal: error.code, now: clockNow() });
            }, sandboxReserveTx);
            if (!next) throw error;
            onError(error);
            // The operator sees what each provider said; for the person there is none left.
            if (next === 'none_left') throw new ManagedMachineNativeRefusal('provider_unavailable');
            await makeHostedComputer({ ...input, managed: projectManagedMachine(next), presetContent: readManagedOpaquePresetContent(next) });
        }
    }

    /** Makes and signs in one computer. Whoever asked says whether that is still wanted before each lasting step. */
    async function makeHostedComputerOnce(input: Readonly<{
        job: HostedPresetControllerJobCapability;
        managed: ManagedMachineV1;
        presetContent?: Parameters<HostedPresetSandboxProvisioner>[0]['presetContent'];
        /** The computer signed in before, but its Happier never reported. */
        resume: boolean;
        assertCurrentInTx(tx: Tx): Promise<void>;
        signal: AbortSignal;
    }>): Promise<void> {
        const { job, managed, presetContent, resume, assertCurrentInTx, signal } = input;
        const { homeId } = job;
        const reservedLease = resume ? null : await readPendingHostedSandboxReservation(managed.id, clockNow);
        if (!managed.enrolledMachineId) {
            await inReadSnapshot(tx => assertHostedPlainGuestAccessInTx(tx, { job, managedId: managed.id }));
        }
        const { nativeExecutor, service, close, ...provisioned } = await provisionSandbox({ job, managed, ...(presetContent ? { presetContent } : {}), signal });
        try {
            if (signal.aborted) return;
            const enrollment = await inTx(async tx => {
                await assertCurrentInTx(tx);
                const enrolled = await enrollHostedPresetSandboxInTx(tx, {
                    job, managedId: managed.id, ...provisioned,
                });
                if (reservedLease) {
                    const currentLease = await tx.hostedSandboxLease.findUnique({ where: { id: reservedLease.id } });
                    if (!currentLease) throw new SandboxCreditError('lease_unavailable');
                    const providerResourceId = currentLease.providerResourceId
                        ?? extractHostedSandboxProviderResourceId(provisioned.nativeResource, managed.id);
                    await beginHostedSandboxLeaseInTx(tx, {
                        leaseId: reservedLease.id,
                        fenceToken: reservedLease.fenceToken,
                        providerResourceId,
                        resource: provisioned.nativeResource,
                        startedAt: clockNow(),
                    });
                    const enrolledRow = await tx.managedMachine.findUnique({ where: { id: managed.id } });
                    if (enrolledRow && enrolledRow.archivedAt === null) {
                        await updateManagedHostedLifecycleInTx(tx, enrolledRow, {
                            state: 'running',
                            deleteAt: null,
                        });
                    }
                }
                return enrolled;
            });
            if (enrollment.nativeRegistration && enrollment.nativeRegistrationIntentRevision !== undefined) {
                if (!nativeExecutor) throw new ManagedMachineError('provider_unavailable');
                const continuityStore = createHomeConnectionDescriptorContinuityStoreForServer(process.env);
                const descriptor = continuityStore && await readRequiredAuthenticatedHomeConnectionDescriptor({ continuityStore });
                if (descriptor?.homeServerIdentityId !== homeId) throw new ManagedMachineError('admission_unavailable');
                await runHostedGuestBootstrap({
                    executor: nativeExecutor, service, homeTargetInput: { kind: 'descriptor', descriptor, authority: 'trusted_enrollment' },
                    managedEnrollment: { homeId, managedId: enrollment.managedId, requestId: job.requestId,
                        expectedIntentRevision: enrollment.nativeRegistrationIntentRevision },
                    registration: enrollment.nativeRegistration, signal,
                    assertCurrent: () => inReadSnapshot(assertCurrentInTx),
                });
            }
        } finally { await close?.(); }
    }

    async function startClaimedMachine(input: Parameters<typeof wakeStoppedHostedMachine>[0]): Promise<void> {
        await wakeStoppedHostedMachine(input);
        await inTx(tx => commitRestoredHostedMachineInTx(tx, { managedId: input.managedId, startedAt: clockNow() }));
    }

    async function processJob(homeId: string, candidate: Candidate, signal: AbortSignal): Promise<void> {
        let managedId: string | undefined;
        /** The retries of a waiting Run write only when what it waits for changed. */
        const setWait = async (errorCode: typeof WORKFLOW_RUN_PRESET_LIMIT_WAIT_V1 | null): Promise<void> => {
            if (candidate.errorCode === errorCode) return;
            if (await inTx(tx => setQueuedWorkflowRunWaitInTx(tx, { accountId: candidate.requesterAccountId,
                runId: candidate.runId, revision: candidate.revision, errorCode }))) candidate = { ...candidate, revision: candidate.revision + 1, errorCode };
        };
        try {
            const { job, reusableCandidate, claimed } = await inTx(async tx => {
                const issuedJob = await issueHostedPresetControllerJobCapabilityInTx(tx, {
                    homeId, requesterAccountId: candidate.requesterAccountId,
                    requestId: candidate.runId, presetId: candidate.presetId, poolId: candidate.poolId,
                });
                const reusable = issuedJob.hostedEscrowArmingGrantId || issuedJob.privateProvision ? null
                    : await findReusableHostedPresetMachineCandidateInTx(tx, {
                        homeId,
                        requesterAccountId: candidate.requesterAccountId,
                        presetId: candidate.presetId,
                        poolId: candidate.poolId,
                        runId: candidate.runId,
                    });
                // Once claimed, the computer belongs to this Run: admission below replays onto it.
                const claim = reusable && reusable.fundingSource !== 'home_provider'
                    ? await findAndClaimStoppedHostedPresetMachineInTx(tx, {
                        homeId, requesterAccountId: candidate.requesterAccountId, presetId: candidate.presetId,
                        poolId: candidate.poolId, runId: candidate.runId, selection: reusable.selection,
                    }) : null;
                return { job: issuedJob, reusableCandidate: reusable, claimed: claim };
            });
            // One that is still shutting down goes off first: started now, it would go off under this Run.
            if (claimed) await powering.get(claimed.enrolledMachineId);
            if (signal.aborted) return;
            if (!reusableCandidate && !job.hostedEscrowArmingGrantId && !job.privateProvision && await waitsForSilentComputer({
                homeId, requesterAccountId: candidate.requesterAccountId, presetId: candidate.presetId, poolId: candidate.poolId, runId: candidate.runId })) {
                retryPending = true;
                scheduleRecovery();
                return;
            }
            if (reusableCandidate) {
                if (reusableCandidate.fundingSource === 'home_provider') {
                    // Together: a hold on a computer that is to be off means a Start whose answer got lost.
                    const { lease, reused } = await inTx(async tx => {
                        const held = await reopenHomeComputerInTx(tx, { accountId: job.requesterAccountId,
                            managedMachineId: reusableCandidate.managedId, now: clockNow() });
                        const claim = await findAndClaimStoppedHostedPresetMachineInTx(tx, {
                            homeId,
                            requesterAccountId: candidate.requesterAccountId,
                            presetId: candidate.presetId,
                            poolId: candidate.poolId,
                            runId: candidate.runId,
                            managedId: reusableCandidate.managedId,
                            fundedLease: { leaseId: held.id, fenceToken: held.fenceToken },
                        });
                        if (!claim) await settleHostedSandboxLeaseInTx(tx, {
                            leaseId: held.id, fenceToken: held.fenceToken, endedAt: clockNow(), status: 'failed',
                        });
                        return { lease: held, reused: claim };
                    }, sandboxReserveTx);
                    if (reused) {
                        managedId = reused.managedId;
                        let leaseBegun = false;
                        try {
                            await wakeStoppedHostedMachine({
                                homeId,
                                managedId: reused.managedId,
                                enrolledMachineId: reused.enrolledMachineId,
                                signal,
                            });
                            // Attempt billing even if the signal aborted mid-wake. If the lease has expired,
                            // the failed-start path stops the resource and releases the hold.
                            const startedAt = clockNow();
                            await inTx(async tx => {
                                const currentLease = await tx.hostedSandboxLease.findUnique({ where: { id: lease.id } });
                                if (!currentLease || currentLease.status !== 'reserved' || currentLease.fenceToken !== lease.fenceToken) {
                                    throw new SandboxCreditError('lease_unavailable');
                                }
                                await beginHostedSandboxLeaseInTx(tx, {
                                    leaseId: lease.id,
                                    fenceToken: lease.fenceToken,
                                    providerResourceId: currentLease.providerResourceId ?? reused.managedId,
                                    resource: currentLease.resource ?? { sandboxId: reused.managedId },
                                    startedAt,
                                });
                                await commitRestoredHostedMachineInTx(tx, { managedId: reused.managedId, startedAt });
                            });
                            leaseBegun = true;
                        } catch (wakeError) {
                            if (!leaseBegun) {
                                // Only a refusal says that it is still off; after a lost answer it may be on.
                                if (!(wakeError instanceof ManagedMachineNativeRefusal)) {
                                    await stopWokenHostedMachineBestEffort({
                                        homeId,
                                        managedId: reused.managedId,
                                        enrolledMachineId: reused.enrolledMachineId,
                                    });
                                }
                                await inTx(async tx => {
                                    const currentLease = await tx.hostedSandboxLease.findUnique({ where: { id: lease.id } });
                                    if (currentLease && currentLease.status === 'reserved' && currentLease.fenceToken === lease.fenceToken) {
                                        await settleHostedSandboxLeaseInTx(tx, {
                                            leaseId: lease.id, fenceToken: lease.fenceToken, endedAt: clockNow(), status: 'failed',
                                        });
                                    }
                                    // Revert desired back to 'stop' while preserving intact hostedLifecycle.
                                    await tx.managedMachine.updateMany({
                                        where: { id: reused.managedId, admittedActionRequestId: candidate.runId, archivedAt: null },
                                        data: {
                                            desired: 'stop',
                                            desiredWhen: 'now',
                                            admittedActionRequestId: reused.previousAdmittedActionRequestId,
                                            intentRevision: { increment: 1 },
                                        },
                                    });
                                }).catch(() => undefined);
                            }
                            throw wakeError;
                        }
                        if (signal.aborted) return;
                        if (await tryEmitReadyPlacementAndBind({
                            homeId,
                            managedId: reused.managedId,
                            runId: candidate.runId,
                            requesterAccountId: candidate.requesterAccountId,
                            presetId: candidate.presetId,
                            job,
                            signal,
                        }) === 'bound') {
                            wake();
                        }
                        return;
                    }
                }
            }
            const admitted = await admitHostedPresetSandbox({ job }).catch(async (error: unknown) => {
                if (!signal.aborted && error instanceof ManagedMachineError && error.code === WORKFLOW_RUN_PRESET_LIMIT_WAIT_V1
                    && await releaseGonePresetSlot(job, signal).catch(probeError => { onError(probeError); return false; }) && !signal.aborted) {
                    return await admitHostedPresetSandbox({ job });
                }
                throw error;
            });
            managedId = admitted.machine.id;
            await setWait(null);
            if (signal.aborted) return;
            if (job.privateProvision) {
                const { arm, scheduledFor } = job.privateProvision;
                const binding = { homeId, managedId, runId: candidate.runId,
                    requesterAccountId: candidate.requesterAccountId, presetId: candidate.presetId, job, signal };
                let lease = await db.hostedSandboxLease.findUnique({ where: { managedMachineId: managedId } });
                if (!lease) {
                    if (admitted.machine.allocation !== 'unsubmitted') throw new SandboxCreditError('lease_unavailable');
                    const { funding: { size, teamId }, maxLeaseSeconds: maxSeconds } = arm;
                    const { managedId: managedMachineId } = binding;
                    const home = await loadHomeCompute();
                    lease = await inTx(async tx => {
                        const now = clockNow();
                        const { id: provider } = await selectHomeComputeProviderInTx(tx, home, { size, now });
                        return await reserveHomeComputerInTx(tx, { accountId: job.requesterAccountId, managedMachineId, provider, size, maxSeconds, now,
                            ...(teamId === undefined ? {} : { teamId }) });
                    }, sandboxReserveTx);
                }
                // Until creation begins the hold and records the hosted lifecycle, this Run owns its creation, retries and a
                // replay's wake. Afterwards the funded lifecycle sweep owns Start, Stop and the hold, and the Run only binds.
                if (admitted.machine.hostedLifecycle === undefined) {
                    if (!isHostedSandboxLeaseUsable(lease, clockNow().getTime())) throw new SandboxCreditError('lease_unavailable');
                    if (admitted.replayed && admitted.machine.enrolledMachineId && admitted.machine.desired === 'start'
                        && admitted.machine.observation?.power === 'stopped') {
                        await wakeStoppedHostedMachine({ homeId, managedId, enrolledMachineId: admitted.machine.enrolledMachineId, signal });
                    }
                    if (lease.status === 'reserved') {
                        if (admitted.machine.allocation === 'unsubmitted' && !(await submitManagedAcquire({ homeId, managedId,
                            requestId: candidate.runId, expectedIntentRevision: admitted.machine.intentRevision }, { arm, scheduledFor })).submitted) {
                            throw new ManagedMachineError('intent_changed');
                        }
                        await provisionPrivateHostedPreset(job, lease, clockNow, signal);
                    }
                }
                if (await tryEmitReadyPlacementAndBind(binding) === 'bound') wake();
                return;
            }
            // The Run that claimed a stopped computer starts it, and hands over the sign-in below if that never happened.
            if (admitted.replayed && admitted.machine.enrolledMachineId && admitted.machine.desired === 'start'
                && admitted.machine.observation?.power === 'stopped') {
                if (await tryEmitReadyPlacementAndBind({
                    homeId,
                    managedId: admitted.machine.id,
                    runId: candidate.runId,
                    requesterAccountId: candidate.requesterAccountId,
                    presetId: candidate.presetId,
                    job,
                    signal,
                }) === 'bound') {
                    // It is on, but this Home stopped before it could record the start.
                    if (await db.hostedSandboxLease.count({ where: { managedMachineId: admitted.machine.id } }) === 0) {
                        await inTx(tx => commitRestoredHostedMachineInTx(tx, { managedId: admitted.machine.id, startedAt: clockNow() }));
                    }
                    wake();
                    return;
                }
                if (signal.aborted) return;
                const existingLease = await db.hostedSandboxLease.findUnique({
                    where: { managedMachineId: admitted.machine.id },
                    select: { status: true, expiresAt: true },
                });
                if (existingLease && !isHostedSandboxLeaseUsable(existingLease, clockNow().getTime())) {
                    throw new SandboxCreditError('lease_unavailable');
                }
                // This Run's claim held hours already; they start to count with the computer.
                if (existingLease?.status === 'reserved') {
                    await startFundedHostedMachine(await db.managedMachine.findUniqueOrThrow({ where: { id: admitted.machine.id } }),
                        { signal, fetch: options.fetch ?? fetch, now: clockNow, onError });
                } else await startClaimedMachine({ homeId, managedId: admitted.machine.id, enrolledMachineId: admitted.machine.enrolledMachineId, signal }).catch(async (error: unknown) => {
                    if (error instanceof ManagedMachineNativeRefusal) await withdrawHostedStart(admitted.machine, error);
                    throw error;
                });
            }
            // A crash can separate enrollment from the guest's sign-in. A plain guest whose daemon already reported once keeps
            // its sign-in, so only the ordinary wake below applies to it.
            const enrolledMachineId = admitted.machine.enrolledMachineId;
            const mayResumeNativeEnrollment = enrolledMachineId && admitted.machine.desired === 'start'
                && (job.hostedEscrowArmingGrantId || await db.machine.count({ where: { id: enrolledMachineId, daemonStateVersion: 0,
                    signInId: { not: null }, accessClass: 'full' } }) === 1);
            const readyPlacement = mayResumeNativeEnrollment
                ? await inReadSnapshot(tx => readHostedPresetReadyPlacementInTx(tx, {
                    homeId, managedId: admitted.machine.id, runId: candidate.runId,
                })) : null;
            const resumeNativeEnrollment = Boolean(mayResumeNativeEnrollment) && !readyPlacement;
            if (!admitted.machine.enrolledMachineId || resumeNativeEnrollment) {
                await makeHostedComputer({ job, managed: admitted.machine, resume: resumeNativeEnrollment,
                    ...('presetContent' in admitted ? { presetContent: admitted.presetContent } : {}), signal,
                    assertCurrentInTx: tx => assertHostedPresetRunStillQueuedInTx(tx, { homeId, runId: candidate.runId,
                        requesterAccountId: candidate.requesterAccountId, presetId: candidate.presetId }) });
                if (signal.aborted) return;
            }
            if (signal.aborted) return;
            if (await tryEmitReadyPlacementAndBind({
                homeId,
                managedId: admitted.machine.id,
                runId: candidate.runId,
                requesterAccountId: candidate.requesterAccountId,
                presetId: candidate.presetId,
                job,
                ...(readyPlacement ? { readyPlacement } : {}),
                signal,
            }) === 'bound') {
                wake();
                return;
            }
            // It was started and says nothing yet: look again until it does or its time is over.
            if (enrolledMachineId && await db.machine.count({ where: { id: enrolledMachineId, active: false, daemonStateVersion: { gt: 0 } } }) === 1) {
                if ((await readNeverConnected(managedId, candidate.runId))?.overdue) throw new ManagedMachineError('provider_unavailable');
                retryPending = true;
                scheduleRecovery();
            }
        } catch (error) {
            if (signal.aborted) return;
            onError(error);
            // One computer less each time, so this ends at a free one or a new one.
            if (await settleIfGone(error)) return await processJob(homeId, candidate, signal);
            // Still being deleted at the provider: the Run was let go already and looks again after that.
            let errorCode = error instanceof HostedMachineGoneError ? undefined : readHostedCreationRefusalCode(error);
            const unheard = managedId ? await readNeverConnected(managedId, candidate.runId) : null;
            if (!errorCode && unheard?.overdue) errorCode = readOverdueCode(unheard, error);
            if (errorCode) {
                try {
                    const failed = await settleFailedStart(unheard?.row, errorCode, async tx => (await failAutomationRunWithoutContentInTx({
                        tx, runId: candidate.runId, accountId: candidate.requesterAccountId,
                        previousState: 'queued', errorCode, settleWorkflowCustody: true,
                        where: { revision: candidate.revision, claimedByMachineId: null, assignments: { none: {} } },
                        now: new Date(), tellPerson: true,
                    })).changed);
                    if (failed && managedId && await reapHostedPresetOrphans({ homeId, managedId,
                        signal: controller.signal, fetch: options.fetch ?? fetch, retryDelayMs: recoveryDelayMs, providerRefusals,
                        destroyHostedMachine: options.destroyHostedMachine, now: clockNow }, onError) !== undefined) {
                        retryPending = true;
                        scheduleRecovery();
                    }
                    return;
                } catch (settlementError) { onError(settlementError); }
            }
            await setWait(error instanceof ManagedMachineError && error.code === WORKFLOW_RUN_PRESET_LIMIT_WAIT_V1 ? error.code : null).catch(onError);
            retryPending = true;
            scheduleRecovery();
        }
    }

    /** A person pressed for this computer. The Home makes it; the computer itself then finishes its setup and the Start it was given. */
    async function processHomeCreation(homeId: string, row: StoredManagedMachine, signal: AbortSignal): Promise<void> {
        const { id: managedId, custodianAccountId: requesterAccountId, admittedActionRequestId: requestId } = row;
        try {
            const job = await inReadSnapshot(tx => issueHostedPresetControllerJobCapabilityInTx(tx, { homeId, requesterAccountId, requestId, presetId: row.presetId! }));
            // A setup that failed or was stopped before turned it off.
            if (row.enrolledMachineId && isManagedMachineObservedAsleep(row)) {
                if (isHomeProvidedMachine(row)) await startFundedHostedMachine(row, { signal, fetch: options.fetch ?? fetch, now: clockNow, onError });
                else await startClaimedMachine({ homeId, managedId, enrolledMachineId: row.enrolledMachineId, signal });
            }
            await makeHostedComputer({ job, managed: projectManagedMachine(row), presetContent: readManagedOpaquePresetContent(row),
                resume: row.enrolledMachineId !== null, signal, assertCurrentInTx: tx => assertHomeCreationPendingInTx(tx, homeId, managedId) });
        } catch (error) {
            if (signal.aborted) return;
            onError(error);
            let errorCode = readHostedCreationRefusalCode(error);
            const unheard = await readNeverConnected(managedId, requestId);
            if (!errorCode && unheard?.overdue) errorCode = readOverdueCode(unheard, error);
            if (errorCode) try {
                const reason = errorCode;
                await settleFailedStart(unheard?.row, reason, async tx => {
                    await assertHomeCreationPendingInTx(tx, homeId, managedId);
                    await settleManagedHomeCreationInTx(tx, managedId, reason, readManagedCurrentRequestId(row));
                    return true;
                });
                if (await reapHostedPresetOrphans({ homeId, managedId, signal: controller.signal, fetch: options.fetch ?? fetch, retryDelayMs: recoveryDelayMs, providerRefusals,
                    destroyHostedMachine: options.destroyHostedMachine, now: clockNow }, onError) === undefined) return;
            } catch (settlementError) { onError(settlementError); }
            retryPending = true;
            scheduleRecovery();
        }
    }

    async function drain(): Promise<void> {
        const homeId = await readCurrentServerIdentityId(process.env);
        if (!homeId || controller.signal.aborted) return;
        const scanJobs = jobWakePending;
        jobWakePending = false;
        const runIds = [...changedRunIds];
        changedRunIds.clear();
        const machineIds = [...changedMachineIds];
        changedMachineIds.clear();
        const scanLifecycle = fullLifecyclePending || (lifecycleNextAt !== undefined && lifecycleNextAt <= Date.now());
        fullLifecyclePending = false;
        if (scanJobs || runIds.length > 0) {
        let creations: StoredManagedMachine[] | undefined;
        for (const legacy of (scanJobs ? [false, true] : [false])) {
            let after: Awaited<ReturnType<typeof readHostedPresetAutomationRunJobsInTx>>['next'];
            do {
                const page = await inReadSnapshot(async tx => {
                    creations ??= await readPendingHomeCreationsInTx(tx, { homeId, ...(scanJobs ? {} : { requestIds: runIds }) });
                    return await readHostedPresetAutomationRunJobsInTx(tx, { homeId, legacy, after, ...(scanJobs ? {} : { runIds }) });
                });
                for (const candidate of page.jobs) {
                    if (controller.signal.aborted) return;
                    if (jobs.has(candidate.runId)) continue;
                    const jobController = new AbortController();
                    const signal = AbortSignal.any([controller.signal, jobController.signal]);
                    const completion = processJob(homeId, candidate, signal).finally(() => { jobs.delete(candidate.runId); });
                    jobs.set(candidate.runId, { controller: jobController, completion });
                }
                after = page.next;
            } while (after && !controller.signal.aborted);
        }
        for (const row of creations ?? []) {
            const requestId = row.admittedActionRequestId;
            if (controller.signal.aborted) return;
            const currentJob = jobs.get(requestId);
            if (currentJob) {
                // A Start can arrive before the interrupted setup releases this slot.
                if (runIds.includes(requestId)) {
                    void currentJob.completion.catch(onError).then(() => wake({ kind: 'run', runId: requestId }));
                }
                continue;
            }
            const jobController = new AbortController();
            const completion = processHomeCreation(homeId, row, AbortSignal.any([controller.signal, jobController.signal])).finally(() => { jobs.delete(requestId); });
            jobs.set(requestId, { controller: jobController, completion });
        }
        }
        const onMachineReady = async (row: Readonly<{
            managedId: string;
            runId: string;
            requesterAccountId: string;
            presetId: string;
        }>) => {
            if (jobs.has(row.runId)) return;
            await tryEmitReadyPlacementAndBind({ homeId, ...row });
        };
        const sweep = (machineIds?: readonly string[]) => runHostedLifecycleSweep({ homeId, hearingSince, signal: controller.signal,
            ...(machineIds ? { machineIds } : {}),
            activeRunIds: new Set(jobs.keys()),
            fetch: options.fetch ?? fetch, nextRenewAt, providerRefusals, guestUpdates, retryDelayMs: recoveryDelayMs,
            now: clockNow, stopHostedMachine: options.stopHostedMachine,
            wakeStoppedMachine: options.wakeStoppedMachine,
            destroyHostedMachine: options.destroyHostedMachine, changePower, settleIfGone, onMachineReady, onError });
        const considerLifecycleAt = (nextAt: number | undefined) => {
            if (nextAt !== undefined && (lifecycleNextAt === undefined || nextAt < lifecycleNextAt)) lifecycleNextAt = nextAt;
        };
        if (scanLifecycle) {
            const deleteTryAt = await reapHostedPresetOrphans({ homeId, signal: controller.signal, retryDelayMs: recoveryDelayMs, providerRefusals,
                fetch: options.fetch ?? fetch, destroyHostedMachine: options.destroyHostedMachine, now: clockNow }, onError);
            lifecycleNextAt = await sweep();
            considerLifecycleAt(deleteTryAt);
        } else if (machineIds.length > 0) {
            considerLifecycleAt(await sweep(machineIds));
        }
        if (scanLifecycle || machineIds.length > 0) {
            const now = Date.now();
            const resets = await inReadSnapshot(tx => readHomeUsageLimitResetsInTx(tx, { homeId, after: resetsStartedUntil,
                ...(scanLifecycle ? {} : { machineIds }) }));
            // The Home that looks at all computers starts them, each reset once. A failed start is not repeated: it could fail for ever.
            if (scanLifecycle) resetsStartedUntil = now;
            const due = resets.filter(({ resetAt }) => scanLifecycle && resetAt <= now);
            for (const reset of resets) if (!due.includes(reset)) considerLifecycleAt(reset.resetAt);
            await startSleeping(due.map(({ row }) => ({ row, targets: [] })), async ids => considerLifecycleAt(await sweep(ids)));
        }
        // After the sweep, so work accepted while a computer was being stopped finds it stopped and starts it again.
        // Only new work asks: a computer that never takes its work isn't stopped and started for ever.
        const acceptedWork = acceptedWorkMachineIds;
        // Work for a computer that is being stopped or started is read again when that is done.
        acceptedWorkMachineIds = new Set([...powering.keys()].filter(id => !acceptedWork || acceptedWork.has(id)));
        try {
            if (acceptedWork === null || acceptedWork.size > 0) await wakeForAcceptedWork(homeId,
                acceptedWork ? [...acceptedWork] : undefined, async ids => considerLifecycleAt(await sweep(ids)));
        } catch (error) {
            acceptedWorkMachineIds = null;
            throw error;
        }
    }

    function wake(hint?: HostedPresetWakeHint): void {
        if (controller.signal.aborted) return;
        if (hint?.kind === 'run-stopped') {
            const job = jobs.get(hint.runId);
            if (job) {
                job.controller.abort();
                retryPending = true;
                scheduleRecovery();
            }
            return;
        }
        if (hint?.kind === 'run') changedRunIds.add(hint.runId);
        else if (hint?.kind === 'machine') {
            changedMachineIds.add(hint.machineId);
            if (hint.acceptedWork) acceptedWorkMachineIds?.add(hint.machineId);
        }
        else if (hint?.kind === 'lifecycle') fullLifecyclePending = true;
        else jobWakePending = true;
        dirty = true;
        if (active) return;
        active = (async () => {
            do {
                dirty = false;
                try { await drain(); } catch (error) {
                    onError(error);
                    retryPending = true;
                }
            } while (dirty && !controller.signal.aborted);
        })().finally(() => {
            active = null;
            clearTimeout(deadline);
            deadline = undefined;
            scheduleRecovery();
            if (dirty) wake();
        });
    }

    async function settled(): Promise<void> {
        while (active || jobs.size > 0 || powering.size > 0) {
            await Promise.all([active, ...Array.from(jobs.values(), job => job.completion), ...powering.values()]);
        }
    }

    const unsubscribe = subscribeHostedPresetWake(wake, { redisEnabled: options.redisEnabled ?? false,
        redisClient: options.redisClient, onRedisAvailabilityChange(available) {
            redisAvailable = available;
            if (available) acceptedWorkMachineIds = null;
            scheduleRecovery();
        } });
    wake();
    return {
        wake: () => { fullLifecyclePending = true; wake(); },
        settled,
        stop: async () => {
            controller.abort();
            scheduleRecovery();
            unsubscribe();
            await settled();
        },
    };
}
