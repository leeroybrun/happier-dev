import { ManagedMachinePresetGetResultV1Schema, type ManagedMachinePresetV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetV1';
import type { ManagedMachinePresetContentV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentV1';
import { projectAdmittedManagedMachinePresetForRecipientV1, type ManagedAdmissionPresetContentV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetContentCarrierV1';
import type { SessionProjectFilesV1 } from '@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1';
import type { ManagedWorkspaceLocatorV2, ManagedWorkspaceRefV2 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { resolveMachineRetentionPolicyV1 } from '@happier-dev/protocol/machines/managed/resolveMachineRetentionPolicyV1';
import { managedMachineSetupHasWorkV1, prepareManagedOpaquePresetAcquireV1 } from '@happier-dev/cli-common/machines/managed';
import { createExternalActionRequesterServerRequestHeaders } from '@/api/externalActionExecutionAuthorization';
import { projectManagedMachineRolePurposeBindingsV1 } from '@happier-dev/cli-common/machines/managed';
import type { ConnectedAccountInvocationPurposeBinding } from '@happier-dev/cli-common/connectedAccounts';
import axios from '@/api/client/credentialAxios';
import { readHttpStatus } from '@/api/client/httpStatusError';
import { SignedHomeAuthorizationHttpError } from '@/api/client/homeAuthorizationHttpFailure';
import { isMachineProvisionerWorkspaceAttachmentV1, MachineProvisionerSnapshotResultV1Schema, readMachineProvisionerSessionPlacementV1, type MachineProvisionerSnapshotResultV1 } from '@happier-dev/protocol/plugins/contributions/machineProvisioners';
import { isExternalActionManagedWakeRootV1, readExternalActionManagedRetryGuestCliV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { redactManagedMachineCredentialReferences, ManagedMachineFullV1Schema, ManagedMachineV1Schema,
    isManagedOpaquePresetMachineV1, type ManagedControllerV1, type ManagedMachineFullV1,
    type ManagedMachineV1, type ManagedMachineReadSnapshotV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ActionExecuteResult, ActionExecutorContext, JsonValue, ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol';
import { ManagedPendingActivationFailureRequestV1Schema, PendingActivationFailureResponseV1Schema } from '@happier-dev/protocol/sessions/pending/pendingActivationAuthorizationV1';
import type { ResolvedHomeTarget } from '@happier-dev/cli-common/homeTarget';
import { executeManagedProvisionerDiscovery, qualifyManagedOpaquePresetProvisionerV1,
    readManagedOpaquePresetProvisionerV1, resolveRetainedMachineProvisioner, type ManagedProvisionerDiscoveryEntry } from '@happier-dev/cli-common/machines/managed/provisioners';
import { ManagedAcquireInputV1Schema, ManagedAdmissionOutputV1Schema, ManagedControllerCurrentnessV1Schema, ManagedControllerMachineOutputV1Schema, ManagedControllerSubmitOutputV1Schema, ManagedControllerContextOutputV1Schema, ManagedErrorV1Schema, ManagedGetOutputV1Schema, ManagedMachineActionInputSchemasV1, ManagedMachineActionOutputSchemasV1, managedMachineActionEndpointPathV1, unwrapManagedMachineReadV1, type ManagedAcceptedV1, type ManagedAcquireInputV1, type ManagedAdmissionOutputV1, type ManagedControllerCurrentnessV1, type ManagedMachineActionIdV1, type ManagedMachineActionOutputV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { ManagedAdmissionInputV1Schema, isManagedPresetAcquireInputV1, managedWorkspaceAttachmentIdV1, ManagedControlAdmissionInputV1Schema, MANAGED_CONTROL_ACTION_IDS_V1, resolveManagedAcquireReviewV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { safeBashSingleQuote } from '@happier-dev/cli-common/ssh/shellQuote';
import { ManagedIntentResultSchema } from '@happier-dev/protocol/machines/managed/managedIntentV1';
import { MANAGED_DELETE_ACTION_ID_V1, MANAGED_EXEC_ACTION_ID_V1, isManagedMetadataControlActionIdV1, MANAGED_RESIZE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { ManagedMetadataControlAdmissionOutputV1Schema, projectManagedMetadataControlResultV1,
    type ManagedDeleteTailnetWarningV1, type ManagedMachineReadV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { settleManagedMachineResize } from '@happier-dev/cli-common/machines/managed';
import { ManagedControllerRequestFailureDetailsV1Schema, type ManagedControllerRequestFailureDetailsV1 } from '@happier-dev/protocol/actions/operations/v1';
import { projectActionExecuteFailure, readActionFailureCauseV1, projectUnexpectedActionFailureV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { invalidActionOutputFailure, readActionOutputDiagnostic } from '@happier-dev/protocol/actions/executor/resultProjection';
import { core, type z } from 'zod/mini';
import { MANAGED_POLICY_PROOF_HEADER, createManagedPolicyProofV1, encodeManagedPolicyProofV1, isManagedCreationCleanupV1,
    ManagedPolicyAdmissionInputV1Schema, ManagedPolicyAdmissionOutputV1Schema, type ManagedPolicyPurposeV1, type ManagedTargetRequesterV1,
    type ManagedPolicyProofPurposeV1, MANAGED_CONTROLLER_STOPPED_OBSERVATION_PATH_V1, ManagedControllerStoppedObservationOutputV1Schema,
    MANAGED_CONTROLLER_WORKSPACE_CLI_REPORT_PATH_V1, ManagedControllerWorkspaceCliReportOutputV1Schema } from '@happier-dev/protocol/machines/managed/managedPolicyV1';
import type { ResolvedExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import { resolveExternalActionServerRequestHeaders, type ExternalActionMachineRequestSigningKey } from '@/api/externalActionExecutionAuthorization';
import type { ManagedProviderOperationAuthority } from '@/daemon/connectedServices/purposeBindings/managedProviderOperationAuthority';
import type { ConnectedAccountPurposeBindingOwner } from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import type { StoredCredentials } from '@/persistence';
import { retryHomeOperation, isRetryableHomeOperationError, REMOTE_HOME_ENROLLMENT_POLL_INTERVAL_MS, type HomeOperationRetry } from '@/api/client/retryHomeOperation';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { compilePluginJsonSchema } from '@happier-dev/protocol/plugins/actions/json-schema-validation';
import { pluginJsonValuesEqual } from '@happier-dev/protocol/plugins/actions/protocol-composable-schema';
import { projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { readInputPath } from '@happier-dev/protocol/inputs';
import { computeManagedNativeResourceIdentityCommitmentV1 } from '@happier-dev/protocol/machines/managed/nativeResourceIdentityCommitmentV1';
import { ManagedBootstrapCarrierV1Schema, type AcquireResultV1 } from '@happier-dev/protocol/machines/managed/providerFactsV1';
import { captureManagedPendingNativeIdentity, captureManagedSubmittedNativeIdentity, readManagedIssuedNativeFact,
    type CapturedManagedNativeIdentity } from '@happier-dev/cli-common/machines/managed/reconcile';
import { createManagedNativeInvocation, reconcileManagedMachine, resolveManagedRoleCredentialAuthorizations, resolveManagedRoleRuntime, type WorkspaceTrustTask } from './reconcile';
import { composeManagedNativeCredentials, applyManagedNativeCredentialPolicy } from './nativeCredentialComposer';
import { ManagedControllerCredentialDeliveryReportOutputV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { MANAGED_CREDENTIAL_CLAIM_CENSUS_HEADER_V1, ManagedControllerCredentialDeliveryCorrelationOutputV1Schema,
    ManagedControllerCredentialDeliverySubmitOutputV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { ManagedCredentialDeliveryFailureCodeV1Schema } from '@happier-dev/protocol/machines/managed/credentialDeliveryV1';
import { reconcileManagedIntent, prepareManagedRetentionPolicy, type ManagedGuestActivityTransport } from './managedIntentReconciler';
import { isReviewedManagedExecWake } from './managedExecWake';
import { logger } from '@/ui/logger';
import { readManagedGuestHomeWarning } from './homeQualification';
import type { RecordedApprovalExecutionObservationArgs } from '@/session/actions/createCliActionExecutorHarness';
import type { RuntimeProviderModelManagementServices } from '@/providers/modelManagement/runtimeServices';
import { executeManagedMachineAcquire, readManagedGuestDiagnostics, createManagedNativeBootstrapIO, ensureManagedGuestSessionHolder, prepareManagedWorkspaceAttachment, probeManagedNativeGuestPlatform,
    type ManagedGuestPlatform, type SessionHolderArtifact, type VerifiedManagedGuestSessionHolder } from '@happier-dev/cli-common/machines/managed';
import { openManagedNativeChannel } from '@happier-dev/cli-common/machines/managed/nativeChannel';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { resolveManagedCliReleaseChannelSync } from '@happier-dev/cli-common/firstPartyRuntime';
import { buildDedicatedDaemonInvocationCommand, DEDICATED_DAEMON_INSTALL_HOME, readManagedGuestCliIdentity, resolveRemoteInstalledFirstPartyBinaryPath } from '@happier-dev/cli-common/systemTasks/nativeRemoteSshBootstrap';
import { readManagedGuestCliLocalPayloadRoot } from '@happier-dev/cli-common/systemTasks/kinds/remoteFirstPartyPayloadInstaller';
import { fetchWithConfiguredHomeTransport } from '@/utils/proxy/resolveHomeTransportForUrl';
import { runBoundSessionSetup } from './boundSessionSetup';
import type { ManagedGuestLocalStop } from './managedRetentionPolicy';
import { MachineProvisionerNativeExecResultV1Schema, MachineProvisionerRenewResultV1Schema } from '@happier-dev/protocol/plugins/contributions/machineProvisioners';
import { readManagedWorkspaceFailureCode } from '@/workspaces/source/managedWorkspaceFailure';
import { createManagedNativeObservationWait } from './nativeObservationWait';
import { prepareManagedSessionSshTrust } from './enrollmentSshTrust';
import { createManagedSshSessionTransport } from './sessionSshTransport';
import { projectContributedActionFailure } from '@/plugins/runtime/invocation/actions/contributedActionFailure';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { MachineProvisionerCheckResultV1Schema } from '@happier-dev/protocol/plugins/contributions/machineProvisioners';
import type { ProvisionerProbeInputV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import type { MachineProvisionerContributionV1 } from '@happier-dev/protocol/plugins/contributions/machineProvisioners';
import type { ProjectSetupOperationContext } from '@/workspaces/projectSetup/projectSetupExecution';
import { measureSessionLaunchPhase, startSessionLaunchPhase } from '@/session/creation/sessionLaunchTiming';
import { installManagedNativePayload } from './enrollmentPayload';
import { SESSION_SPAWN_NEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { isSessionPresetMadeByHomeV1, readSessionPresetControllerV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { isManagedMachineCreationEnded } from '@happier-dev/protocol/machines/managed/homeCreationV1';
import { readManagedMachine } from './readManagedMachine';
import { posix } from 'node:path';
import type { MachineSetupReportInputV1 } from '@happier-dev/protocol/machines/managed/actionsV1';

import { holdManagedDeleteStop, trackManagedDelete, type ManagedDeleteStop } from './runningDeletes';
import { ManagedMachineControllerError, ManagedMachineNativeRefusal, ManagedMachineNativeObservationFailure, isUncertainManagedControllerRequest, isUnansweredManagedControllerRequest } from './controllerErrors';
import { createManagedPresetHydrator, openManagedPresetCarrier, withManagedOpaquePresetReview,
    type ManagedPresetContentCarrier, type ManagedPresetDefinitionOpener, type ManagedPresetHydrator } from './presetHydration';
export { ManagedMachineControllerError, ManagedMachineNativeRefusal, ManagedMachineNativeEffectGuardRefusal } from './controllerErrors';

export type ManagedMachineAcquisitionDriverInput = Readonly<{
    token: string;
    serverUrl: string;
    homeId: string;
    controller: ManagedControllerV1;
    runtimeRegistry: ResolvedExecutablePluginRuntimeRegistry;
    credentials: StoredCredentials;
    managedProviderOperationAuthority: ManagedProviderOperationAuthority;
    /** The native controller borrows the canonical Account host for portable roles. */
    resolveAccountRuntime?: () => Promise<Pick<ManagedMachineAcquisitionDriverInput,
        'runtimeRegistry' | 'managedProviderOperationAuthority' | 'readCredentialConfigurationRevision'>>;
    /** Current configuration metadata from the existing Account purpose owner. */
    readCredentialConfigurationRevision?: ConnectedAccountPurposeBindingOwner['readCredentialConfigurationRevision'];
    homeTarget: ResolvedHomeTarget;
    readGuestHomeHostIdentity?: (homeId: string) => Promise<import('@happier-dev/protocol/plugins/contributions/machineProvisioners').MachineProvisionerGuestHomeV1['hostIdentity']>;
    externalActionMachineRequestPrivateKey?: ExternalActionMachineRequestSigningKey;
    observeRecordedApprovalExecution?: (args: RecordedApprovalExecutionObservationArgs) => Promise<ActionExecuteResult>;
    managedGuestActivity?: ManagedGuestActivityTransport;
    managedGuestLocalStop?: ManagedGuestLocalStop;
    /** Classified changes from the controller's existing Account-feed owner. */
    subscribeManagedMachineChanges?: import('@/api/apiMachine').ApiMachineClient['onManagedMachinePolicyInvalidated'];
    readPolicyCurrent?: (managedId: string, signal?: AbortSignal) => Promise<ManagedMachineV1 | null>;
    readTargetCurrent?: (managedId: string, target: ManagedTargetRequesterV1, signal: AbortSignal) => Promise<
        (ManagedPresetContentCarrier & Readonly<{ admitted: boolean; repositoryCacheSafe?: boolean }>) | null>;
    /** HTTP boundary shared by Home CLI identity and public release discovery. */
    guestCliFetch?: typeof fetch;
    /** Controller lifetime for detached preset preparation. */
    preparationShutdownSignal?: AbortSignal;
    /** Join the installed host's existing finite Prepare operation, including cleanup. */
    waitForActionOperationCompletion?: import('@/api/apiMachine').ApiMachineClient['waitForActionOperationCompletion'];
    prepareTeamCredentialNativeSource?: RuntimeProviderModelManagementServices['prepareTeamCredentialNativeSource'];
}>;

type OpaqueManagedAdmission = Extract<ManagedAdmissionOutputV1, { presetContent: unknown }>;

function isOpaqueManagedAdmission(admission: ManagedAdmissionOutputV1): admission is OpaqueManagedAdmission {
    return 'presetContent' in admission;
}

const normalizeManagedPresetCarrier = openManagedPresetCarrier;

function unavailableProvisionerCode(registry: ResolvedExecutablePluginRuntimeRegistry, pluginId: string): string {
    const selection = registry.readAccountExecutionSelection?.(pluginId);
    return selection?.kind === 'unavailable' ? selection.code : 'provider_unavailable';
}

async function qualifyManagedPresetAcquire(input: ManagedMachineAcquisitionDriverInput,
    machine: Pick<ManagedMachineFullV1, 'launch'>): Promise<MachineProvisionerContributionV1> {
    const candidates = (registry: ResolvedExecutablePluginRuntimeRegistry) => registry.contributes.machineProvisioners?.map(candidate => ({
        contribution: candidate.identity, descriptor: candidate.definition,
    })) ?? [];
    const declared = readManagedOpaquePresetProvisionerV1({ launch: machine.launch, provisioners: candidates(input.runtimeRegistry) });
    if (!declared?.actions.acquire) throw new ManagedMachineControllerError(
        unavailableProvisionerCode(input.runtimeRegistry, machine.launch.provider.pluginId));
    const roleHost = await resolveManagedRoleRuntime(input, machine.launch.provider.pluginId, declared.actions.acquire);
    const qualification = qualifyManagedOpaquePresetProvisionerV1({ launch: machine.launch, provisioners: candidates(roleHost.runtimeRegistry) });
    if (qualification.kind === 'refused') throw new ManagedMachineControllerError(
        unavailableProvisionerCode(roleHost.runtimeRegistry, machine.launch.provider.pluginId));
    const provider = qualification.provisioner;
    await resolveManagedRoleCredentialAuthorizations(roleHost, machine.launch.provider, provider.actions.acquire,
        machine.launch.credentials, { descriptor: provider, launch: machine.launch.choices });
    return provider;
}

export async function readManagedAcquirePreset(input: Pick<ManagedMachineAcquisitionDriverInput, 'serverUrl' | 'credentials'>,
    selection: Readonly<{ homeId: string; id: string }>, signal?: AbortSignal): Promise<ManagedMachinePresetV1> {
    const response = await axios.post<unknown>(`${input.serverUrl.replace(/\/+$/, '')}/v1/machines/presets/get`,
        { homeId: selection.homeId, id: selection.id },
        { headers: { Authorization: `Bearer ${input.credentials.token}` }, ...(signal ? { signal } : {}) });
    const read = ManagedMachinePresetGetResultV1Schema.parse(response.data);
    if (read.kind === 'refused') throw new ManagedMachineControllerError(read.code);
    return read.preset;
}

async function withManagedPresetDefinition<T>(input: ManagedMachineAcquisitionDriverInput,
    acquisition: Extract<ManagedAcquireInputV1, { selection: { kind: 'preset' } }>,
    hydrator: ManagedPresetHydrator, read: (preset: ManagedMachinePresetV1,
        opened: ManagedMachinePresetContentV1, open: ManagedPresetDefinitionOpener) => Promise<T>, signal?: AbortSignal,
    admittedRoot?: ExternalActionExecutionAuthorizationV1['binding'], configuredPreset?: ManagedMachinePresetV1,
    requireAccountAuthorship = false) {
    const scoped = admittedRoot?.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 ? admittedRoot.sessionPresetAcquisition : undefined;
    const snapshot = scoped?.admission;
    if (scoped?.admission && (!isDeepStrictEqual(scoped.selection, acquisition.selection)
        || !isDeepStrictEqual(readSessionPresetControllerV1(scoped), acquisition.controller))) throw new ManagedMachineControllerError('request_conflict');
    const preset = snapshot ? { ...snapshot.preset, ...snapshot.presetContent }
        : configuredPreset ?? await readManagedAcquirePreset(input, acquisition.selection, signal);
    if (preset.id !== acquisition.selection.id || preset.homeId !== acquisition.selection.homeId
        || preset.revision !== acquisition.selection.revision) throw new ManagedMachineControllerError('request_conflict');
    return await hydrator.withPresetDefinition(preset, (opened, open) => read(preset, opened, open), signal, { requireAccountAuthorship });
}

type ManagedPresetPreparation = Readonly<{
    provisioner: MachineProvisionerContributionV1;
    open: ManagedPresetDefinitionOpener;
    configurationRevision: number;
}>;

async function withManagedPresetPolicy(input: ManagedMachineAcquisitionDriverInput,
    acquisition: Extract<ManagedAcquireInputV1, { selection: { kind: 'preset' } }>,
    hydrator: ManagedPresetHydrator, delegated: boolean, accept: (policy: Omit<ReturnType<typeof resolveMachineRetentionPolicyV1>, 'category'>,
        preparation: ManagedPresetPreparation) => Promise<ManagedMachineFullV1>,
    options: ManagedMachineExecutionOptions) {
    const admittedRoot = options.context?.externalActionExecutionAuthorization?.binding;
    const preparedPlacement = options.sessionPresetPlacement;
    return await withManagedPresetDefinition(input, acquisition, hydrator, async (preset, opened, open) => {
        if (!opened.launch) throw new ManagedMachineControllerError('credential_unavailable');
        const provisioner = preparedPlacement?.provisioner ?? await qualifyManagedPresetAcquire(input, { launch: opened.launch });
        if (options.acquisitionMode === 'resource-bound') {
            const expected = options.expectedProvisioner;
            if (expected && (expected.pluginId !== opened.launch.provider.pluginId || expected.localId !== opened.launch.provider.localId)) {
                throw new ManagedMachineControllerError('invalid_request');
            }
            const placement = preparedPlacement?.placement ?? readMachineProvisionerSessionPlacementV1(provisioner, opened.launch.choices);
            if (placement?.kind !== 'controller-local') throw new ManagedMachineControllerError('provider_unavailable');
            options.onLocalSessionPlacement?.(placement, opened.projectFiles);
        }
        const prepared = await prepareManagedOpaquePresetAcquireV1({ content: preset.content,
            override: acquisition.presetContentOverride, provisioner, open });
        if (!prepared) throw new ManagedMachineControllerError('credential_unavailable');
        const { category: _category, ...policy } = resolveMachineRetentionPolicyV1({ billing: provisioner.billing,
            nativeCapabilities: provisioner.retention, presetOverride: preset,
            ...((admittedRoot?.sessionPresetAcquisition?.admission?.delegated ?? delegated) ? {} : { machineOverride: { retention: acquisition.retention,
                wakeOnAcceptedMessage: acquisition.wakeOnAcceptedMessage } }) });
        return await accept(policy, { provisioner, open, configurationRevision: preset.configurationRevision ?? 0 });
    }, options.signal, admittedRoot, options.configuredPreset, options.context?.authority === 'account_automation');
}

async function openManagedPresetAdmissionWithHydrator(params: Readonly<{
    input: ManagedMachineAcquisitionDriverInput;
    acquisition: ManagedAcquireInputV1;
    admission: ManagedAdmissionOutputV1;
    hydrator: ManagedPresetHydrator;
    signal?: AbortSignal;
    preparation?: ManagedPresetPreparation;
    requireAccountAuthorship?: boolean;
}>): Promise<ManagedMachineFullV1> {
    const selection = params.acquisition.selection;
    if (selection.kind !== 'preset') {
        if (isOpaqueManagedAdmission(params.admission)) throw new ManagedMachineControllerError('request_conflict');
        return ManagedMachineFullV1Schema.parse(params.admission.machine);
    }
    const { admission, preparation } = params;
    if (!isOpaqueManagedAdmission(admission) || admission.machine.preset.id !== selection.id) {
        throw new ManagedMachineControllerError('request_conflict');
    }
    // Home reuse keeps the original snapshot. A rename changes its display revision,
    // while Home selects reusable guests by the admitted configuration revision.
    const matchesRevision = admission.machine.preset.revision === selection.revision
        || (admission.replayed && preparation !== undefined
            && admission.machine.preset.configurationRevision === preparation.configurationRevision);
    if (!matchesRevision) throw new ManagedMachineControllerError('request_conflict');
    const heldOpen = preparation ? (content: Parameters<ManagedPresetDefinitionOpener>[0]) =>
        preparation.open(content, admission.presetContent.recipients) : undefined;
    const saved = params.requireAccountAuthorship && !preparation
        ? await readManagedAcquirePreset(params.input, selection, params.signal) : undefined;
    if (saved && (saved.id !== selection.id || saved.homeId !== selection.homeId
        || saved.revision !== selection.revision || saved.contentEncryptionMode !== admission.machine.preset.contentEncryptionMode)) {
        throw new ManagedMachineControllerError('request_conflict');
    }
    const automatic = saved ? { owner: saved.owner } : undefined;
    const opened = await params.hydrator.openSnapshot(admission.machine, admission.presetContent, params.signal, heldOpen, automatic);
    if (!opened.launch) throw new ManagedMachineControllerError('credential_unavailable');
    const provisioner = params.preparation?.provisioner ?? await qualifyManagedPresetAcquire(params.input, { launch: opened.launch });
    return await params.hydrator.prepareAdmissionAcquire(admission.machine, admission.presetContentOverride,
        provisioner, params.signal, heldOpen, automatic);
}

/** Opens and qualifies the private preset snapshot at its installed custodian. */
export async function openManagedPresetAdmission(params: Readonly<{
    input: ManagedMachineAcquisitionDriverInput;
    acquisition: ManagedAcquireInputV1;
    admission: ManagedAdmissionOutputV1;
    signal?: AbortSignal;
}>): Promise<ManagedMachineFullV1> {
    const hydrator = createManagedPresetHydrator(params.input);
    return await openManagedPresetAdmissionWithHydrator({ ...params, hydrator });
}
/** What the Home said about the work behind a Start. */
export type ManagedPolicyStartCause = Readonly<{ causedByCustodian?: true; acceptedWork?: true }>;

export type ManagedMachineExecutionOptions = Readonly<{
    requestId: string;
    /** Receiving-daemon placement stops at native resource binding. */
    acquisitionMode?: 'enrolled' | 'resource-bound';
    /** This acquisition was admitted for a Fresh Session sandbox. */
    freshSession?: boolean;
    /** Local shared policy may choose an idle kept guest at admission. */
    reuseIdle?: true;
    /** The receiving policy pins the provisioner behind its configured preset. */
    expectedProvisioner?: Readonly<{ pluginId: string; localId: string }>;
    /** Preset already read by the receiving policy to pin the reviewed acquisition revision. */
    configuredPreset?: ManagedMachinePresetV1;
    /** The wake's bound controller keeps its local Account custody through guest enrollment. */
    workflowEnrollmentCredentials?: StoredCredentials;
    onLocalSessionPlacement?: (placement: NonNullable<MachineProvisionerContributionV1['sessionPlacement']>, projectFiles?: SessionProjectFilesV1) => void;
    context?: ActionExecutorContext;
    signal?: AbortSignal;
    /** A Stop of this Delete that the Home has to learn before the work ends. */
    deleteStop?: ManagedDeleteStop;
    /** Scheduler retirement is separate from the independently admitted pending input. */
    policySchedulerSignal?: AbortSignal;
    policyPurpose?: ManagedPolicyPurposeV1;
    policyMachine?: ManagedMachineReadSnapshotV1;
    /** Reconnect scheduling consumes the private snapshot opened by Inspect. */
    recordRenewalEligibility?: (eligible: boolean) => void;
    /** Exact pending request projected from Home's current retention admission. */
    retentionContinuationRequestId?: string;
    /** Original admitted finite request; distinct from the controller's native policy authority. */
    actionOrigin?: ExternalActionExecutionAuthorizationV1;
    /** The installed Action owner evaluates current policy/Ask at effect time. */
    runPolicyAction?: (machine: ManagedMachineFullV1, runApproved: (context: ActionExecutorContext) => Promise<ManagedMachineFullV1>,
        reviewedMachineRead?: ManagedMachineReadV1, cause?: ManagedPolicyStartCause) => Promise<ManagedMachineFullV1>;
    /** Ordinary fresh Session admission retained only by its initiating host. */
    runAgentStart?: (input: Readonly<{ machine: ManagedMachineFullV1; projectFiles?: SessionProjectFilesV1 }>) => Promise<void>;
    /** Original admitted Workflow continuation on its ordinary enrolled Machine. */
    runCreationContinuation?: (input: Readonly<{ machine: ManagedMachineV1; projectFiles?: SessionProjectFilesV1 }>) => Promise<void>;
    sessionPresetPlacement?: ActionExecutorContext['sessionCreationPresetPlacement'];
    runEnvironmentSetup?: (input: Readonly<{ machine: ManagedMachineFullV1; isCurrent(): Promise<boolean> }>) => Promise<ManagedMachineV1>;
    /** Content-free installed Account socket; every wake re-reads the signed row. */
    subscribeEnvironmentSetupChanges?: (callbacks: Readonly<{ onChange(): void; onError(error: unknown): void }>) => Promise<{ dispose(): void | Promise<void> }>;
}>;

/** Reads again after every change of the Account until `read` has its answer. */
async function readAfterAccountChanges<T>(options: ManagedMachineExecutionOptions, read: () => Promise<T | undefined>): Promise<T> {
    if (!options.subscribeEnvironmentSetupChanges) throw new ManagedMachineControllerError('machine_setup_observation_failed');
    let dirty = true;
    let failed = false;
    let wake: (() => void) | undefined;
    const invalidate = () => { dirty = true; wake?.(); };
    const abort = () => wake?.();
    options.signal?.addEventListener('abort', abort);
    let subscription: Awaited<ReturnType<NonNullable<ManagedMachineExecutionOptions['subscribeEnvironmentSetupChanges']>>> | undefined;
    try {
        subscription = await options.subscribeEnvironmentSetupChanges({ onChange: invalidate,
            onError() { failed = true; invalidate(); } });
        for (;;) {
            if (options.signal?.aborted) throw new ManagedMachineControllerError('cancelled');
            if (failed) throw new ManagedMachineControllerError('machine_setup_observation_failed');
            dirty = false;
            const answer = await read();
            if (answer !== undefined) return answer;
            if (dirty) continue;
            await new Promise<void>(resolve => {
                wake = resolve;
                if (dirty || failed || options.signal?.aborted) resolve();
            });
            wake = undefined;
        }
    } finally {
        options.signal?.removeEventListener('abort', abort);
        await subscription?.dispose();
    }
}

type ManagedResponseSchema<T> = core.$ZodType<T> & { parse(data: unknown): T };

/** Keep schema-owned fields and array positions. Record keys and arbitrary JSON are response content. */
function declaredIssuePathLength(schema: core.$ZodType, path: readonly (string | number)[], offset = 0): number {
    if (offset === path.length) return offset;
    const segment = path[offset];
    const def = (schema as core.$ZodTypes)._zod.def;
    switch (def.type) {
        case 'object': return typeof segment === 'string' && Object.hasOwn(def.shape, segment)
            ? declaredIssuePathLength(def.shape[segment], path, offset + 1) : offset;
        case 'array': return typeof segment === 'number'
            ? declaredIssuePathLength(def.element, path, offset + 1) : offset;
        case 'optional': case 'nullable': case 'default': case 'prefault': case 'readonly': case 'catch':
            return declaredIssuePathLength(def.innerType, path, offset);
        case 'lazy': return declaredIssuePathLength((schema as core.$ZodLazy)._zod.innerType, path, offset);
        case 'union': return def.options.reduce((length, option) => Math.max(length, declaredIssuePathLength(option, path, offset)), offset);
        default: return offset;
    }
}

/** The controller transport consumes the server's row/currentness authority. */
export function createManagedMachineControllerClient(input: ManagedMachineAcquisitionDriverInput,
    options: Omit<ManagedMachineExecutionOptions, 'policyPurpose'> & { readonly policyPurpose?: ManagedPolicyProofPurposeV1 },
    action: ManagedMachineActionIdV1, hydrator: ManagedPresetHydrator = createManagedPresetHydrator(input)) {
    let policyMachine = options.policyMachine;
    let homeRetry: HomeOperationRetry | undefined;
    let submittedIdentity: CapturedManagedNativeIdentity | undefined;
    function assertConnection(machine: Pick<ManagedMachineV1, 'homeId' | 'controller'>): void {
        if (machine.homeId !== input.homeId || machine.controller && (machine.controller.machineId !== input.controller.machineId
            || machine.controller.installationId !== input.controller.installationId)) throw new ManagedMachineControllerError('controller_unavailable');
    }
    function originProjection() {
        const authorization = options.context?.externalActionExecutionAuthorization;
        if (!authorization || !authorization.binding.sessionActionOrigin && !authorization.binding.workflowActionOrigin) return null;
        const projection = authorization.requesterHttpProjection;
        if (!projection || projection.accountId !== authorization.binding.accountId || projection.serverIdentityId !== input.homeId
            || authorization.binding.installationId !== input.controller.installationId
            || (projection.accountEncryptionMode !== undefined && projection.accountEncryptionMode !== authorization.binding.accountEncryptionMode)) {
            throw new ManagedMachineControllerError('admission_unavailable');
        }
        return projection;
    }
    // The remote preset spends the reviewed Acquire child proof. Its signed
    // row owns currentness and native reports once Home admits creation.
    const usesReviewedSessionAcquire = options.sessionPresetPlacement?.placement.kind === 'remote';
    async function isOriginCurrent(): Promise<boolean> {
        const projection = originProjection();
        return !projection || await projection.isCurrent();
    }
    function readManagedId(body: unknown): string | undefined {
        return body && typeof body === 'object' && 'managedId' in body && typeof body.managedId === 'string'
            ? body.managedId : undefined;
    }
    let repeatsUnanswered = false;
    function requestFailure(path: string, category: ManagedControllerRequestFailureDetailsV1['category'], status?: number,
        failureCode?: string, managedId?: string, schemaIssuePath?: ManagedControllerRequestFailureDetailsV1['schemaIssuePath']) {
        const base = { kind: 'managedControllerRequest' as const, path, category,
            ...(status === undefined ? {} : { status }), ...(schemaIssuePath === undefined ? {} : { schemaIssuePath }) };
        const withCode = ManagedControllerRequestFailureDetailsV1Schema.safeParse({ ...base, code: failureCode });
        const details = withCode.success ? withCode.data : ManagedControllerRequestFailureDetailsV1Schema.parse(base);
        const operationId = options.context?.operationAcceptance?.operationId;
        // Repeats of one unanswered request fail alike; its first failure and its answer are logged.
        if (!repeatsUnanswered) logger.warn('[MANAGED MACHINE] Controller request failed', {
            managedId: managedId ?? null,
            ...(operationId ? { operationId } : {}),
            path: details.path,
            category: details.category,
            httpStatus: details.status ?? null,
            code: details.code ?? null,
            ...(details.schemaIssuePath === undefined ? {} : { schemaIssuePath: details.schemaIssuePath }),
            requestId: options.requestId,
        });
        const code = details.code ?? 'managed_controller_request_failed';
        return new ManagedMachineControllerError(code, status, details, readActionFailureCauseV1({
            phase: `managed.controller.${path.slice(path.lastIndexOf('/') + 1).replaceAll('-', '_')}`,
            errorClass: 'ManagedMachineControllerError', errorCode: code, httpStatus: status ?? null,
        }));
    }
    async function request<T>(path: string, body: unknown, headers: Readonly<Record<string, string>>, schema: ManagedResponseSchema<T>, signal?: AbortSignal | null): Promise<T> {
        const run = () => requestOnce(path, body, headers, schema, signal);
        try { return await run(); }
        catch (error) {
            const result = body && typeof body === 'object' && 'result' in body ? body.result : null;
            // Preserve the first factual report even after cancellation. Once
            // Home is unavailable, redelivery of this repeatable fact belongs to
            // the admitted operation lifetime, without replaying native work or
            // a credential claim. Connection unavailability need not prove rollback.
            if (path !== '/v1/machines/managed/controller/report'
                || !body || typeof body !== 'object' || 'credentialDelivery' in body
                || !result || typeof result !== 'object' || !('kind' in result) || result.kind !== 'bound'
                || !options.signal || options.signal.aborted
                || !(error instanceof ManagedMachineControllerError) || error.status !== 503
                || (error.code !== 'database_transaction_timeout' && error.code !== 'database_connection_unavailable')) throw error;
            return await retryHomeOperation({ signal: options.signal,
                pollIntervalMs: REMOTE_HOME_ENROLLMENT_POLL_INTERVAL_MS },
                () => requestOnce(path, body, headers, schema, options.signal));
        }
    }
    async function requestOnce<T>(path: string, body: unknown, headers: Readonly<Record<string, string>>, schema: ManagedResponseSchema<T>, signal?: AbortSignal | null): Promise<T> {
        const managedId = readManagedId(body);
        const response = await axios.post<unknown>(`${input.serverUrl.replace(/\/+$/, '')}${path}`, body, {
            headers: { ...headers, 'Content-Type': 'application/json' },
            signal: signal ?? undefined, validateStatus: () => true,
        }).catch((error: unknown) => {
            // Rejected HTTP responses use the same code/status parser; transport
            // failures retain their machine-readable code without request details.
            if (axios.isAxiosError<unknown>(error) && error.response) return error.response;
            // Home's projected signed refusal keeps its typed failure as the public child.
            if (error instanceof SignedHomeAuthorizationHttpError) throw new ManagedMachineControllerError(error.code, error.response.status,
                undefined, error.failure.failureCause, error.failure);
            // The credential client refuses some statuses (e.g. 431) as a coded status error without an Axios response.
            const refusedStatus = readHttpStatus(error);
            if (refusedStatus !== null) throw requestFailure(path, 'status', refusedStatus,
                error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined, managedId);
            throw requestFailure(path, 'transport', undefined, axios.isAxiosError(error) ? error.code : undefined, managedId);
        });
        if (response.status < 200 || response.status >= 300) {
            const failure = ManagedErrorV1Schema.safeParse(response.data);
            // Global Home/Fastify refusals can carry code plus diagnostic fields,
            // outside the managed domain enum. Retain only the code and HTTP status.
            const data: unknown = response.data;
            const serverCode = data && typeof data === 'object' ? [
                'code' in data ? data.code : undefined,
                'error' in data ? data.error : undefined,
            ].find((value): value is string => typeof value === 'string' && /^[a-z][a-z0-9_-]*$/i.test(value)) : undefined;
            throw requestFailure(path, 'status', response.status, failure.success ? failure.data.code : serverCode, managedId);
        }
        try { return schema.parse(response.data); }
        catch (error) {
            const issues = error instanceof core.$ZodError
                ? readActionOutputDiagnostic(invalidActionOutputFailure(error, path))?.issues : undefined;
            const issue = issues?.find(entry => entry.code === 'unrecognized_keys')
                ?? issues?.find(entry => entry.code !== 'invalid_union') ?? issues?.[0];
            const schemaIssuePath = issue?.path.slice(0, declaredIssuePathLength(schema, issue.path));
            throw requestFailure(path, 'schema', response.status, undefined, managedId, schemaIssuePath);
        }
    }
    async function post<T>(path: string, body: unknown, schema: ManagedResponseSchema<T>, signal: AbortSignal | null | undefined = options.signal,
        effectOverride?: typeof SESSION_SPAWN_NEW_ACTION_ID_V1, claimHeaders?: Readonly<Record<typeof MANAGED_CREDENTIAL_CLAIM_CENSUS_HEADER_V1, '1'>>): Promise<T> {
        const prepared = path === '/v1/machines/managed/controller/report'
            ? await hydrator.prepareControllerReport('report', body, signal ?? undefined)
            : path === '/v1/machines/managed/controller/report-intent'
                ? await hydrator.prepareControllerReport('report-intent', body, signal ?? undefined)
                : body;
        const run = () => postOnce(path, prepared, schema, signal, effectOverride, claimHeaders);
        // Only the repeatable authority observation is replayed. Every retry
        // obtains fresh request authorization; submit/report/native effects do not replay.
        return path === '/v1/machines/managed/controller/current' && homeRetry
            ? await retryHomeOperation({ ...homeRetry, signal: signal ?? homeRetry.signal }, run) : await run();
    }
    async function postOnce<T>(path: string, body: unknown, schema: ManagedResponseSchema<T>, signal: AbortSignal | null | undefined,
        effectOverride?: typeof SESSION_SPAWN_NEW_ACTION_ID_V1, claimHeaders?: Readonly<Record<typeof MANAGED_CREDENTIAL_CLAIM_CENSUS_HEADER_V1, '1'>>): Promise<T> {
        try {
            // A preparatory row read belongs to the admitted root. Home checks
            // that root's exact managed row; `get` is not a second Action grant.
            const effectActionId = effectOverride ?? (action === 'machines.managed.get' && path === '/v1/machines/managed/actions/get'
                ? options.context?.externalActionExecutionAuthorization?.binding.actionId ?? action : action);
            const projection = originProjection();
            if (projection && !usesReviewedSessionAcquire && !(action === MANAGED_RESIZE_ACTION_ID_V1 && path === '/v1/machines/managed/controller/report-resize'
                || options.context?.externalActionExecutionAuthorization?.binding.workflowActionOrigin
                    && path === '/v1/machines/managed/controller/report-intent')) {
                const headers = await projection.createRequestHeaders({ effectActionId, method: 'POST', path, body, signal: signal ?? undefined });
                if (!headers) throw new ManagedMachineControllerError('admission_unavailable');
                return await request(path, body, claimHeaders ? { ...headers, ...claimHeaders } : headers, schema, signal);
            }
            const purpose = options.policyPurpose;
            const authorization = purpose ? (() => {
                if (!policyMachine || !input.externalActionMachineRequestPrivateKey
                    || options.context?.externalActionCredential || options.context?.externalActionExecutionAuthorization) {
                    return { ok: false as const };
                }
                assertConnection(policyMachine);
                const binding = { correlation: correlation(policyMachine), custodianAccountId: policyMachine.custodianAccountId,
                    path, body, privateKey: input.externalActionMachineRequestPrivateKey,
                    ...(options.actionOrigin ? { actionOrigin: options.actionOrigin } : {}) };
                const proof = isManagedOpaquePresetMachineV1(policyMachine) || hydrator.isOpaque(policyMachine)
                    ? createManagedPolicyProofV1({ ...binding, purpose })
                    : policyMachine.resource ? createManagedPolicyProofV1({ ...binding, purpose, resource: policyMachine.resource })
                    : purpose.kind === 'creation-cleanup' && policyMachine.nativeOperationRef
                        ? createManagedPolicyProofV1({ ...binding, purpose, nativeOperation: policyMachine.nativeOperationRef }) : undefined;
                if (!proof) return { ok: false as const };
                return { ok: true as const, headers: { Authorization: `Bearer ${input.token}`,
                    [MANAGED_POLICY_PROOF_HEADER]: encodeManagedPolicyProofV1(proof),
                } };
            })() : resolveExternalActionServerRequestHeaders({
                context: options.context, effectActionId, method: 'POST', path, body,
                daemonToken: input.token, serverIdentityId: input.homeId,
                privateKey: input.externalActionMachineRequestPrivateKey,
                installationId: input.controller.installationId,
            });
            if (!authorization.ok) throw new ManagedMachineControllerError('admission_unavailable');
            return await request(path, body, claimHeaders ? { ...authorization.headers, ...claimHeaders } : authorization.headers, schema, signal);
        } catch (error) {
            if (error instanceof ManagedMachineControllerError) throw error;
            throw requestFailure(path, 'currentness', undefined, undefined, readManagedId(body));
        }
    }
    function correlation(machine: Pick<ManagedMachineV1, 'id' | 'intentRevision'>): ManagedControllerCurrentnessV1 & Readonly<{ controller: ManagedControllerV1 }> {
        const current = ManagedControllerCurrentnessV1Schema.parse({
            homeId: input.homeId, managedId: machine.id, expectedIntentRevision: machine.intentRevision,
            requestId: options.requestId, controller: input.controller,
        });
        return { ...current, controller: input.controller };
    }
    async function row(path: string, body: unknown, signal?: AbortSignal | null): Promise<ManagedMachineFullV1> {
        const machine = hydrator.normalize((await post(`/v1/machines/managed/controller/${path}`, body, ManagedControllerMachineOutputV1Schema, signal)).machine);
        if (options.policyPurpose) policyMachine = machine;
        return machine;
    }
    async function readCurrent(machine: ManagedMachineFullV1, nativeRole?: 'inspect'): Promise<ManagedMachineFullV1 | null> {
        if (options.signal?.aborted) return null;
        try {
            const current = await row('current', { ...correlation(machine), ...(nativeRole ? { nativeRole } : {}) });
            if (!await isOriginCurrent()) return null;
            const verified = current.id === machine.id && current.homeId === input.homeId
                && current.intentRevision === machine.intentRevision
                && pluginJsonValuesEqual(current.launch, machine.launch)
                && (action === 'machines.managed.inspect' || current.creationState === 'active'
                    || (action === 'machines.managed.delete'
                        && isManagedCreationCleanupV1(current) && (current.allocation === 'bound' && Boolean(current.resource)
                            || current.allocation === 'may-exist' && (Boolean(current.nativeOperationRef)
                                || options.policyPurpose?.kind === 'creation-cleanup' && hydrator.isOpaque(current)))))
                && (!machine.resource || isDeepStrictEqual(current.resource, machine.resource))
                && (machine.resource || !machine.nativeOperationRef || (!current.resource
                    && current.allocation === machine.allocation && pluginJsonValuesEqual(current.nativeOperationRef, machine.nativeOperationRef)))
                && (!current.controller || current.controller.machineId === input.controller.machineId
                    && current.controller.installationId === input.controller.installationId);
            return verified ? current : null;
        } catch (error) {
            if (options.signal?.aborted) return null;
            // An unreadable authority is not evidence that the admitted row changed.
            // Preserve safe Home refusals, never transport diagnostics or request data.
            throw error instanceof ManagedMachineControllerError ? error
                : requestFailure('/v1/machines/managed/controller/current', 'currentness', undefined, undefined, machine.id);
        }
    }
    async function isCurrent(machine: ManagedMachineFullV1, nativeRole?: 'inspect'): Promise<boolean> {
        // Passive lifetime queries fail closed. Effect admission uses the strict
        // read so an unreadable source retains its typed refusal.
        try { return await readCurrent(machine, nativeRole) !== null; }
        catch (error) {
            // During an admitted enrollment, unavailable authority must reach
            // its effect owner, rather than becoming a definite intent change.
            if (homeRetry && isRetryableHomeOperationError(error)) throw error;
            return false;
        }
    }
    /** Home already recorded this Delete, so nothing else would do it: the same request goes out again until Home answers it. */
    async function submitDelete(send: () => Promise<z.infer<typeof ManagedControllerSubmitOutputV1Schema>>) {
        const wait = createManagedNativeObservationWait(options.signal);
        try {
            for (;;) {
                try {
                    const response = await send();
                    if (!repeatsUnanswered) return response;
                    logger.info('[MANAGED MACHINE] Home answered the repeated Delete', { managedId: response.machine.id, requestId: options.requestId });
                    // An earlier one arrived and only its answer was lost. The provider hasn't been asked yet, so this is still the one that asks.
                    return response.machine.submittedNativeEffect?.requestId === options.requestId ? { ...response, submitted: true } : response;
                } catch (error) {
                    if (options.signal?.aborted) throw new ManagedMachineControllerError('cancelled');
                    if (!isUnansweredManagedControllerRequest(error)) throw error;
                    repeatsUnanswered = true;
                }
                await wait();
            }
        } finally {
            repeatsUnanswered = false;
            if (!options.signal?.aborted) options.deleteStop?.submitted();
        }
    }
    // Opaque rows are structural at Home; every claimed effect continues from the locally opened row.
    async function submitIdentity(machine: ManagedMachineFullV1, kind: 'acquire' | 'rebuild' | 'intent',
        presetContent?: import('@happier-dev/protocol/machines/managed/actionsV1').ManagedControllerPresetContentV1, replacesPresetContentDigest?: string) {
        const provider = resolveRetainedMachineProvisioner(input.runtimeRegistry.contributes.machineProvisioners, machine.launch);
        const path = kind === 'acquire' ? 'submit' : 'submit-intent';
        const send = () => post(`/v1/machines/managed/controller/${path}`, { ...correlation(machine),
            ...(presetContent === undefined ? {} : { presetContent }),
            ...(replacesPresetContentDigest === undefined ? {} : { replacesPresetContentDigest }) }, ManagedControllerSubmitOutputV1Schema);
        const response = kind === 'intent' && machine.desired === 'delete' ? await submitDelete(send) : await send();
        const submitted = { ...response, machine: hydrator.normalize(response.machine) };
        if (kind !== 'intent' && submitted.submitted && provider) submittedIdentity = captureManagedSubmittedNativeIdentity({ kind,
            machine: hydrator.structural(submitted.machine), privateMachine: submitted.machine, provisioner: provider.definition });
        return submitted;
    }
    async function reportIssuedNativeFact(machine: ManagedMachineFullV1, fact: Extract<AcquireResultV1, { kind: 'bound' | 'pending' }>, kind: CapturedManagedNativeIdentity['kind'], identity = submittedIdentity, configurationFacts?: ManagedMachineFullV1['reviewedFacts']): Promise<ManagedMachineFullV1> {
            const { result, captured } = readManagedIssuedNativeFact({ machine: hydrator.structural(machine), privateMachine: machine,
                fact, action, kind, captured: identity, correlation });
            assertConnection(captured.machine);
            const reportPath = kind === 'rebuild' ? 'report-intent' : 'report';
            // A restart opens the daemon-stored admitted snapshot, whose sealed
            // review remains the exact acquisition basis. Never ask Home to
            // reconstruct or receive that private review a second time.
            const opaquePreset = hydrator.isOpaque(machine);
            const identityPath = opaquePreset && fact.kind === 'bound'
                ? resolveRetainedMachineProvisioner(input.runtimeRegistry.contributes.machineProvisioners, machine.launch)?.definition.resourceIdentityPath
                : undefined;
            const nativeId = identityPath && fact.kind === 'bound' ? readInputPath(fact.resource.value, identityPath) : undefined;
            const resourceIdentityCommitment = input.externalActionMachineRequestPrivateKey
                && (typeof nativeId === 'string' || typeof nativeId === 'number') && fact.kind === 'bound'
                ? computeManagedNativeResourceIdentityCommitmentV1({ privateKey: input.externalActionMachineRequestPrivateKey,
                    provider: fact.resource.contributionRef, nativeId }) : undefined;
            const reviewedFacts = configurationFacts ?? (opaquePreset ? hydrator.readReviewedFacts(machine) : undefined);
            if (reviewedFacts && !opaquePreset) hydrator.rememberReviewedFacts(machine, reviewedFacts);
            const body = { ...correlation(captured.machine), result,
                ...(resourceIdentityCommitment ? { resourceIdentityCommitment } : {}),
                ...(reviewedFacts === undefined ? {} : { configurationFacts: reviewedFacts }) };
            if (usesReviewedSessionAcquire || !originProjection()) return await row(reportPath, body, null);
            const authorization = options.context?.externalActionExecutionAuthorization;
            const target = options.context?.externalActionTarget;
            if (!authorization || !target || !input.externalActionMachineRequestPrivateKey
                || authorization.binding.actionId !== action || authorization.binding.serverIdentityId !== input.homeId
                || authorization.binding.machineId !== input.controller.machineId
                || authorization.binding.installationId !== input.controller.installationId
                || authorization.binding.custodianAccountId !== captured.machine.custodianAccountId) {
                throw new ManagedMachineControllerError('admission_unavailable');
            }
            // The factual report ingress checks the original Home proof's
            // Account/mode/epoch and installation with the submitted
            // tuple. A generic origin-lifetime probe would incorrectly erase
            // this already-issued identity when new-effect authority retires.
            const path = `/v1/machines/managed/controller/${reportPath}`;
            const prepared = reportPath === 'report'
                ? await hydrator.prepareControllerReport('report', body)
                : await hydrator.prepareControllerReport('report-intent', body);
            let headers: ReturnType<typeof resolveExternalActionServerRequestHeaders>;
            try {
                headers = resolveExternalActionServerRequestHeaders({ context: options.context, effectActionId: action,
                    method: 'POST', path, body: prepared, daemonToken: input.token, serverIdentityId: input.homeId,
                    privateKey: input.externalActionMachineRequestPrivateKey, installationId: input.controller.installationId });
            } catch { throw requestFailure(path, 'currentness', undefined, undefined, captured.machine.id); }
            if (!headers.ok) throw new ManagedMachineControllerError('admission_unavailable');
            return hydrator.normalize((await request(path, prepared, headers.headers, ManagedControllerMachineOutputV1Schema, null)).machine);
    }
    return {
        post, row, correlation, projectEnrollmentCorrelation: hydrator.projectEnrollmentCorrelation, readCurrent, isCurrent, isOriginCurrent, assertConnection,
        async reportBoundSessionSetup(machine: ManagedMachineFullV1, report: Extract<MachineSetupReportInputV1, { target: unknown }>): Promise<ManagedMachineFullV1> {
            const prepared = await hydrator.prepareBoundSetupReport(machine, report, options.signal);
            const result = await postOnce('/v1/machines/setup/report', prepared, ManagedControllerMachineOutputV1Schema,
                options.signal, SESSION_SPAWN_NEW_ACTION_ID_V1);
            return hydrator.normalize(result.machine);
        },
        setHomeOperationRetry(lifetime?: HomeOperationRetry) { homeRetry = lifetime; },
        async submit(machine: ManagedMachineFullV1, presetContent?: import('@happier-dev/protocol/machines/managed/actionsV1').ManagedControllerPresetContentV1,
            replacesPresetContentDigest?: string) { return await submitIdentity(machine, 'acquire', presetContent, replacesPresetContentDigest); },
        async submitIntent(machine: ManagedMachineFullV1) { return await submitIdentity(machine, machine.desired === 'rebuild' ? 'rebuild' : 'intent'); },
        /** Capture the admitted paid handle immediately before its safe native reconciliation. */
        async preparePendingAcquireBoundReport(machine: ManagedMachineFullV1) {
            if (action !== 'machines.managed.acquire' && action !== 'machines.managed.bootstrap.retry') {
                throw new ManagedMachineControllerError('admission_unavailable');
            }
            const current = await readCurrent(machine);
            if (!current) throw new ManagedMachineControllerError('intent_changed');
            assertConnection(current);
            const provider = resolveRetainedMachineProvisioner(input.runtimeRegistry.contributes.machineProvisioners, current.launch);
            const captured = captureManagedPendingNativeIdentity({ machine: hydrator.structural(machine), privateMachine: machine,
                current: hydrator.structural(current), privateCurrent: current, provisioner: provider?.definition });
            return async (bound: Extract<AcquireResultV1, { kind: 'bound' }>) => await reportIssuedNativeFact(machine, bound, 'pending-acquire', captured);
        },
        /** Only a captured, actually issued native result can retain public identity after origin withdrawal. */
        async reportIssuedAcquireFact(machine: ManagedMachineFullV1, fact: Extract<AcquireResultV1, { kind: 'bound' | 'pending' }>, configurationFacts?: ManagedMachineFullV1['reviewedFacts']) {
            return await reportIssuedNativeFact(machine, fact, 'acquire', submittedIdentity, configurationFacts);
        },
        async reportIssuedRebuildBound(machine: ManagedMachineFullV1, bound: Extract<AcquireResultV1, { kind: 'bound' }>) {
            return await reportIssuedNativeFact(machine, bound, 'rebuild');
        },
    };
}
export type ManagedMachineControllerClient = ReturnType<typeof createManagedMachineControllerClient>;

export type ManagedNativeSnapshotRequest = Readonly<{
    machine: ManagedMachineFullV1;
    label: string;
    reason: string;
    options: ManagedMachineExecutionOptions;
}>;

/** A Session the existing spawn admission placed on a managed target this controller holds. */
export type ManagedSessionTargetRequest = Readonly<{
    managedId: string;
    /** Holder custody key; it may be a spawn nonce rather than a persisted Session id. */
    sessionId: string;
    /** Authoritative Home birth association, supplied after Session commitment. */
    committedSessionId?: string;
    /** Confirmed native absence ends this placed Session; transport loss and admission revocation do not. */
    onNativeAbsent?: () => Promise<void>;
    /** The admitted requester; a resource-bound creator uses its Home-committed Session association. */
    requesterAccountId: string;
    /** The tracked Session's lifetime: it ends the authority, the channels and the target's holder custody. */
    lifetime: AbortSignal;
    /** Finite launch preparation only; held-Agent recovery omits it. */
    operation?: ProjectSetupOperationContext;
    holder: Readonly<{ version: string; resolveArtifacts(platform: ManagedGuestPlatform): Promise<Readonly<{ holder: SessionHolderArtifact; helper: SessionHolderArtifact }>> }>;
}>;

export type ManagedRepositoryPresenceTargetRequest = Readonly<{
    managedId: string;
    requesterAccountId: string;
    lifetime: AbortSignal;
    repositoryPresence: true;
    holder?: undefined;
}>;

export type ManagedRepositoryPresenceTarget = Readonly<{
    repositoryCacheRoot: string;
    exec: Pick<ManagedSessionTarget, 'exec'>['exec'];
}>;

/** The target's provider operations for one Session, under the Session authority, plus where its holder lives. */
export type ManagedSessionTarget = Readonly<{
    id: string;
    /** Ends with the Session or when the managed target revokes this admission. */
    lifetime: AbortSignal;
    holderPath: string;
    helperPath: string;
    socketDirectory: string;
    /** The guest's platform and home (from the shared platform probe). */
    platform: ManagedGuestPlatform;
    home: string;
    /** Retained clone storage only for a requester-owned, native-resource-identified guest. */
    repositoryCacheRoot?: string;
    /** Agent environment admitted by the target owner, independent of the host environment. */
    agentEnvironment?: Readonly<Record<string, string>>;
    /** Carrier transport kind for archive compression selection. */
    transportKind?: 'ssh' | 'native';
    exec(command: string, signal: AbortSignal): Promise<Readonly<{ status: number; stdout: string; stderr: string }>>;
    putFile(path: string, bytes: Uint8Array, signal: AbortSignal): Promise<void>;
    openChannel(argv: readonly string[], signal: AbortSignal): import('node:stream').Duplex;
    /** The existing credential-free CLI installation, without Machine enrollment. */
    ensureWorkspaceRuntime(): Promise<Readonly<{ binaryPath: string }>>;
}>;

/** The Account graph owner admits the existing relationship before opening or reconnecting it. */
export type ManagedWorkspaceSyncTargetRequest = Readonly<{
    managedId: string;
    relationshipId: string;
    requesterAccountId: string;
    workspace: ManagedWorkspaceRefV2;
    lifetime: AbortSignal;
    holder?: ManagedSessionTargetRequest['holder'];
}>;
export type ManagedWorkspaceSyncTarget = Pick<ManagedSessionTarget,
    'id' | 'platform' | 'home' | 'exec' | 'putFile' | 'openChannel' | 'ensureWorkspaceRuntime'>
    & Partial<Pick<ManagedSessionTarget, 'holderPath' | 'helperPath'>>;

export type ManagedProjectWorkspaceTargetRequest = Readonly<{
    workspace: Pick<ManagedWorkspaceLocatorV2, 'serverId' | 'managedId' | 'controller' | 'rootPath'>;
    requesterAccountId: string;
    lifetime: AbortSignal;
    holder: ManagedSessionTargetRequest['holder'];
}>;

function readManagedGuestCommandWrapper(identity: ManagedMachineFullV1['enrollmentIdentity']) {
    return identity?.kind === 'dedicatedDaemonUser' ? buildDedicatedDaemonInvocationCommand : undefined;
}

type TargetHolderPlacementScope = Pick<ManagedMachineFullV1,
    'homeId' | 'controller' | 'resource' | 'intentRevision' | 'enrollmentIdentity' | 'workspaceAttachment'>
    & Readonly<{ transport: 'native' | 'ssh'; providerOccurrenceId: string }>;
type TargetHolderPlacementEntry = Readonly<{
    scope: TargetHolderPlacementScope;
    verified: VerifiedManagedGuestSessionHolder;
    lifetimes: Set<AbortSignal>;
}>;
type TargetHolderPlacements = Map<string, TargetHolderPlacementEntry>;

function readReusableTargetHolderPlacement(
    placements: TargetHolderPlacements | undefined,
    managedId: string,
    scope: TargetHolderPlacementScope | undefined,
): Readonly<{ carried: TargetHolderPlacementEntry | undefined; previous: VerifiedManagedGuestSessionHolder | undefined }> {
    const carried = scope ? placements?.get(managedId) : undefined;
    const previous = carried && scope && isDeepStrictEqual(carried.scope, scope) ? carried.verified : undefined;
    return { carried, previous };
}

function retainTargetHolderPlacement(
    placements: TargetHolderPlacements,
    managedId: string,
    scope: TargetHolderPlacementScope,
    verified: VerifiedManagedGuestSessionHolder,
    lifetime: AbortSignal,
): void {
    if (lifetime.aborted) return;
    const existing = placements.get(managedId);
    const reusable = existing && isDeepStrictEqual(existing.scope, scope) && isDeepStrictEqual(existing.verified, verified)
        ? existing : undefined;
    const entry: TargetHolderPlacementEntry = reusable ?? { scope, verified, lifetimes: new Set() };
    entry.lifetimes.add(lifetime);
    if (!reusable) placements.set(managedId, entry);
    lifetime.addEventListener('abort', () => {
        entry.lifetimes.delete(lifetime);
        if (entry.lifetimes.size === 0 && placements.get(managedId) === entry) {
            placements.delete(managedId);
        }
    }, { once: true });
}

function readManagedRepositoryCacheRoot(input: ManagedMachineAcquisitionDriverInput, machine: ManagedMachineFullV1,
    requesterAccountId: string, guestHome: string, repositoryCacheSafe: boolean): string | undefined {
    return repositoryCacheSafe && machine.acquisitionMode === 'resource-bound' && machine.enrollmentAccountId === requesterAccountId
        && resolveRetainedMachineProvisioner(input.runtimeRegistry.contributes.machineProvisioners, machine.launch)?.definition.resourceIdentityPath
        ? posix.join(guestHome, '.happier', 'repositories') : undefined;
}

export function createManagedMachineAcquisitionDriver(input: ManagedMachineAcquisitionDriverInput,
    holderPlacements?: TargetHolderPlacements) {
    const inFlight = new Map<string, Promise<JsonValue | null>>();
    async function reconcileOnce(params: Parameters<typeof reconcileManagedMachine>[0]): Promise<void> {
        const active = inFlight.get(params.machine.id);
        if (active) { await active; return; }
        const work = reconcileManagedMachine(params);
        inFlight.set(params.machine.id, work);
        try { await work; } finally { if (inFlight.get(params.machine.id) === work) inFlight.delete(params.machine.id); }
    }
    const nativeLifetimeRenewal = (machine: ManagedMachineFullV1) => resolveRetainedMachineProvisioner(input.runtimeRegistry.contributes.machineProvisioners, machine.launch)?.definition.actions.renew;
    const canScheduleNativeLifetimeRenewal = (machine: ManagedMachineFullV1) =>
        Boolean(nativeLifetimeRenewal(machine) && machine.observation?.availability === 'present'
            && machine.observation.power === 'running' && machine.observation.nativeExpiry !== undefined);
    async function openPolicyMachine(machine: ManagedMachineV1, options: Pick<ManagedMachineExecutionOptions, 'requestId' | 'signal' | 'context' | 'policyPurpose' | 'policyMachine'>,
        action: ManagedMachineActionIdV1, hydrator: ManagedPresetHydrator, sessionId?: string): Promise<ManagedMachineFullV1> {
        if (!isManagedOpaquePresetMachineV1(machine)) {
            return machine;
        }
        // Signed effects without preset bytes use their bound context edge.
        const client = createManagedMachineControllerClient(input, options, action, hydrator);
        client.assertConnection(machine);
        const context = await client.post('/v1/machines/managed/controller/context', {
            homeId: machine.homeId, managedId: machine.id, expectedIntentRevision: machine.intentRevision,
            controller: input.controller, ...(sessionId ? { sessionId } : {}),
        }, ManagedControllerContextOutputV1Schema, options.signal, sessionId ? SESSION_SPAWN_NEW_ACTION_ID_V1 : undefined);
        const retained = await normalizeManagedPresetCarrier(context, hydrator, options.signal);
        if (retained.machine.id !== machine.id || retained.machine.homeId !== machine.homeId
            || retained.machine.intentRevision !== machine.intentRevision) {
            throw new ManagedMachineControllerError('intent_changed');
        }
        client.assertConnection(retained.machine);
        return retained.machine;
    }
    async function openTarget(request: ManagedSessionTargetRequest): Promise<ManagedSessionTarget>;
    async function openTarget(request: ManagedRepositoryPresenceTargetRequest): Promise<ManagedRepositoryPresenceTarget>;
    async function openTarget(request: ManagedWorkspaceSyncTargetRequest): Promise<ManagedWorkspaceSyncTarget>;
    async function openTarget(request: ManagedProjectWorkspaceTargetRequest): Promise<ManagedSessionTarget>;
    async function openTarget(targetRequest: ManagedSessionTargetRequest | ManagedRepositoryPresenceTargetRequest | ManagedWorkspaceSyncTargetRequest | ManagedProjectWorkspaceTargetRequest): Promise<ManagedSessionTarget | ManagedRepositoryPresenceTarget | ManagedWorkspaceSyncTarget> {
        const sync = 'relationshipId' in targetRequest ? targetRequest : undefined;
        const session = 'sessionId' in targetRequest ? targetRequest : undefined;
        const probe = 'repositoryPresence' in targetRequest ? targetRequest : undefined;
        const request = session ?? {
            ...targetRequest, managedId: 'workspace' in targetRequest ? targetRequest.workspace.managedId : targetRequest.managedId,
            committedSessionId: undefined, onNativeAbsent: undefined, operation: undefined,
        };
        const workspace = 'workspace' in targetRequest ? targetRequest.workspace : undefined;
        if (workspace && (sync && workspace.managedId !== sync.managedId || workspace.serverId !== input.homeId
            || workspace.controller.machineId !== input.controller.machineId
            || workspace.controller.installationId !== input.controller.installationId)) {
            throw new ManagedMachineControllerError('admission_unavailable');
        }
        const preparationSignal = request.operation
            ? AbortSignal.any([request.lifetime, request.operation.signal]) : request.lifetime;
        preparationSignal.throwIfAborted();
        const readTargetCurrent = input.readTargetCurrent;
        if (!readTargetCurrent) throw new ManagedMachineControllerError('admission_unavailable');
        const target: ManagedTargetRequesterV1 = { requesterAccountId: request.requesterAccountId,
            ...(session ? { committedSessionId: request.committedSessionId } : {}), includePresetContent: true,
            ...(probe ? { repositoryPresence: true } : {}) };
        const readCurrent = (signal: AbortSignal) => readTargetCurrent(request.managedId, target, signal);
        const revoked = new AbortController();
        const lifetime = AbortSignal.any([request.lifetime, revoked.signal]);
        const finiteSignal = AbortSignal.any([preparationSignal, revoked.signal]);
        const hydrator = createManagedPresetHydrator(input);
        // Concurrent cold Project opens have independent native lifetimes, even for the same guest.
        const options = { requestId: sync ? `workspace-sync-target:${sync.relationshipId}`
            : session ? `session-target:${session.sessionId}` : `project-workspace-target:${randomUUID()}`,
            signal: lifetime, context: request.operation };
        const admit = async (current: Awaited<ReturnType<typeof readCurrent>>, signal = lifetime): Promise<ManagedMachineFullV1> => {
            if (!current || current.machine.id !== request.managedId) {
                revoked.abort();
                throw new ManagedMachineControllerError('admission_unavailable');
            }
            if (!current.admitted) {
                revoked.abort();
                throw new ManagedMachineControllerError('managed_target_access_unavailable');
            }
            // The installed controller's target admission supplies the private preset
            // for Session and workspace consumers through the same census owner.
            return (await normalizeManagedPresetCarrier(current, hydrator, signal)).machine;
        };
        const initialTarget = await readCurrent(finiteSignal);
        let current = await admit(initialTarget, finiteSignal);
        const repositoryCacheSafe = initialTarget?.repositoryCacheSafe === true;
        if (probe && !repositoryCacheSafe) throw new ManagedMachineControllerError('provider_unavailable');
        const admitted = current;
        if (current.acquisitionMode === 'resource-bound' && request.operation && !request.committedSessionId) {
            throw new ManagedMachineControllerError('admission_unavailable');
        }
        const authority = createManagedNativeInvocation({ input, options, machine: current,
            ...(sync ? { action: 'workspace.sync.relationship.create' as const,
                workspaceSyncTarget: { relationshipId: sync.relationshipId, lifetime } }
                : session ? { action: 'session.spawn_new' as const, sessionTarget: { sessionId: session.sessionId, lifetime } }
                    : { action: 'projects.open' as const, projectWorkspaceTarget: { lifetime } }) }, () => current!);
        const invoke: typeof authority.invoke = sync || session ? authority.invoke : async (role, body, io) => {
            const machine = current;
            const observedAt = Date.now();
            try {
                return await authority.invoke(role, body, io);
            } catch (error) {
                if (readManagedWorkspaceFailureCode(error) === 'managed_power_required'
                    && machine.observation?.power !== 'stopped' && !lifetime.aborted) {
                    const client = createManagedMachineControllerClient(input, { requestId: options.requestId, signal: lifetime,
                        policyPurpose: { kind: 'target-power-observation' }, policyMachine: machine }, 'machines.managed.inspect', hydrator);
                    await client.post(MANAGED_CONTROLLER_STOPPED_OBSERVATION_PATH_V1, {
                        ...client.correlation(machine), observedAt,
                    }, ManagedControllerStoppedObservationOutputV1Schema).catch(() => undefined);
                }
                throw error;
            }
        };
        if (!current.resource) throw new ManagedMachineControllerError('admission_unavailable');
        const correlation = { resource: current.resource };
        // Admission may end on delete intent before native absence is reported. A placed Session
        // keeps observing that allocation fact until its own lifetime ends, without re-admitting IO.
        const observationLifetime = request.onNativeAbsent ? request.lifetime : lifetime;
        const unsubscribe = input.subscribeManagedMachineChanges?.(change => {
            if (observationLifetime.aborted) return;
            if ((change?.kind === 'managed' || change?.kind === 'machines') && !change.currentness
                && !(change.kind === 'managed' && change.managedIds.includes(request.managedId))
                && !change.machineIds?.some(id => id === input.controller.machineId || id === current.enrolledMachineId)) return;
            return readCurrent(observationLifetime).then(async decision => {
                const row = decision?.machine;
                if (observationLifetime.aborted) return;
                if (request.onNativeAbsent && row?.id === request.managedId && row.allocation === 'confirmed-absent') {
                    revoked.abort();
                    await request.onNativeAbsent();
                    return;
                }
                if (lifetime.aborted) return;
                // Forget closes fresh admission, but the owning Account's admitted Session
                // still needs its existing attachment to reach the holder during Stop.
                if (session && current.workspaceAttachment && row?.id === request.managedId
                    && row.archivedAt !== undefined && row.cleanup?.reason === 'manual_responsibility'
                    && row.custodianAccountId === request.requesterAccountId
                    && row.allocation === 'bound' && row.desired !== 'delete'
                    && isDeepStrictEqual(row.controller, current.controller)
                    && isDeepStrictEqual(row.resource, correlation.resource)) return;
                try { current = await admit(decision); authority.assertManagedTargetCurrent(correlation.resource.value); }
                catch { revoked.abort(); }
            }, () => undefined);
        });
        if (unsubscribe) observationLifetime.addEventListener('abort', () => unsubscribe(), { once: true });
        const wrapCommand = readManagedGuestCommandWrapper(current.enrollmentIdentity);
        let io = createManagedNativeBootstrapIO(correlation, invoke, wrapCommand);
        let openChannel: ManagedSessionTarget['openChannel'] = (argv, signal) => openManagedNativeChannel(correlation, invoke, {
            argv: wrapCommand ? ['sh', '-c', wrapCommand(`exec ${argv.map(safeBashSingleQuote).join(' ')}`)] : argv,
            signal,
        });
        let placed: Readonly<{ platform: ManagedGuestPlatform }> & Partial<Pick<ManagedSessionTarget, 'holderPath' | 'helperPath' | 'socketDirectory'>>;
        let ensureWorkspaceRuntime!: ManagedSessionTarget['ensureWorkspaceRuntime'];
        let transportKind: 'native' | 'ssh' = 'native';
        let verifiedHolder: VerifiedManagedGuestSessionHolder | undefined;
        const placementScope = (machine: ManagedMachineFullV1, transport: 'native' | 'ssh'): TargetHolderPlacementScope | undefined => {
            const providerOccurrenceId = input.runtimeRegistry.readPluginOccurrenceId?.(machine.launch.provider.pluginId);
            if (!providerOccurrenceId) return;
            const { homeId, controller, resource, intentRevision, enrollmentIdentity, workspaceAttachment } = machine;
            return { homeId, controller, resource, intentRevision, enrollmentIdentity, workspaceAttachment, transport, providerOccurrenceId };
        };
        let holderScope: TargetHolderPlacementScope | undefined;
        try {
            const carrier = ManagedBootstrapCarrierV1Schema.parse(await invoke('bootstrap', await authority.readBootstrapInput(), { signal: finiteSignal }));
            const canStreamInstall = carrier.kind === 'ssh'
                || !!resolveRetainedMachineProvisioner(input.runtimeRegistry.contributes.machineProvisioners, current.launch)?.definition.bootstrapTransport?.stream;
            if (carrier.kind === 'ssh') {
                transportKind = 'ssh';
                const credential = await authority.materializeBootstrapCredential(carrier.credentialRef);
                const release = () => { void credential.dispose().catch(() => logger.warn('[managed] Session SSH credential cleanup failed')); };
                lifetime.addEventListener('abort', release, { once: true });
                if (lifetime.aborted) { release(); lifetime.throwIfAborted(); }
                const trust = await prepareManagedSessionSshTrust({ correlation: { homeId: current.homeId, managedId: current.id },
                    carrier, guestHostPublicKey: credential.guestHostPublicKey });
                finiteSignal.throwIfAborted();
                authority.assertManagedTargetCurrent(correlation.resource.value);
                const ssh = createManagedSshSessionTransport({ carrier, credentialPath: credential.path,
                    knownHostsPath: trust.knownHostsPath, lifetime, wrapCommand });
                io = ssh.io;
                openChannel = ssh.openChannel;
            }
            const phaseCorrelation = { sessionId: request.committedSessionId, managedId: request.managedId };
            const holder = request.holder;
            holderScope = holder && (session || sync) ? placementScope(admitted, transportKind) : undefined;
            const { carried, previous } = readReusableTargetHolderPlacement(holderPlacements, request.managedId, holderScope);
            placed = holder ? await measureSessionLaunchPhase('guest_holder_delivery', phaseCorrelation, () =>
                ensureManagedGuestSessionHolder({ io, version: holder.version,
                    ...(!carried && admitted.workspaceAttachment ? { platform: admitted.workspaceAttachment } : {}),
                    resolveArtifacts: holder.resolveArtifacts, signal: finiteSignal, previous,
                    ...(holderPlacements && holderScope ? { retainVerification: verified => { verifiedHolder = verified; } } : {}) }))
                : { platform: await probeManagedNativeGuestPlatform(io.exec, finiteSignal) };
            if (!verifiedHolder && previous && placed === previous.placement) {
                verifiedHolder = previous;
            }
            if (probe) {
                const repositoryCacheRoot = readManagedRepositoryCacheRoot(input, current, request.requesterAccountId, placed.platform.home, repositoryCacheSafe);
                if (!repositoryCacheRoot) throw new ManagedMachineControllerError('provider_unavailable');
                return Object.freeze({ repositoryCacheRoot, exec: async (command: string, signal: AbortSignal) => {
                    const result = await io.exec({ command: 'exec sh -s', input: command, signal });
                    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
                } });
            }
            const setup = hydrator.readSetupDefinition(current);
            const setupRemaining = current.machineSetup?.state !== 'succeeded' && current.machineSetup?.state !== 'skipped'
                && managedMachineSetupHasWorkV1(setup);
            const selectedExecution = hydrator.readPresetDefinition(current)?.preparationExecution;
            const channel = resolveManagedCliReleaseChannelSync({ argv: process.argv, invokedPath: process.argv[1], processEnv: process.env }).label;
            const remoteHomeDir = wrapCommand ? DEDICATED_DAEMON_INSTALL_HOME : `${placed.platform.home}/.happier`;
            let setupBinaryPath = selectedExecution?.binaryPath ?? resolveRemoteInstalledFirstPartyBinaryPath({ componentId: 'happier-cli',
                remoteHomeDir, channel });
            const setupClient = () => createManagedMachineControllerClient(input, {
                requestId: request.operation?.actionRequestId ?? options.requestId, signal: finiteSignal, context: request.operation,
            }, 'machines.managed.inspect', hydrator);
            let cliInstallationRequired = selectedExecution?.updateCli === true || !current.bootstrapInstalled && !selectedExecution;
            const ensureRecipeInterpreter = async () => {
                if (cliInstallationRequired) {
                    if (!current.preset && !sync) throw new ManagedMachineControllerError('admission_unavailable');
                    const installTarget = current;
                    request.operation?.operationOwnerUpdate?.update({ progress: {
                        phase: 'ssh.installCli', label: 'Installing Happier',
                    } });
                    let finishPhase: ReturnType<typeof startSessionLaunchPhase> | undefined;
                    let promotionMetadata: Parameters<ReturnType<typeof startSessionLaunchPhase>>[1];
                    const installed = await installManagedNativePayload({
                        channel,
                        homeUrl: input.serverUrl, ...placed.platform, remoteHomeDir, dedicatedIdentity: false,
                        resource: correlation.resource.value, signal: finiteSignal,
                        exec: io.exec, putFile: io.putFile, bootstrapExec: io.exec, cleanupExec: io.exec,
                        ...(canStreamInstall ? { openChannel } : {}),
                        onPhase: phase => {
                            finishPhase?.('completed');
                            finishPhase = startSessionLaunchPhase(`guest_happier_cli_${phase}`, phaseCorrelation);
                        },
                        onPromotionBranch: metadata => { promotionMetadata = metadata; },
                    }).then(result => {
                        finishPhase?.('completed', promotionMetadata);
                        return result;
                    }, (error: unknown) => {
                        finishPhase?.('failed', promotionMetadata);
                        throw error;
                    });
                    setupBinaryPath = installed.binaryPath;
                    finiteSignal.throwIfAborted();
                    if (sync && !installTarget.bootstrapInstalled) {
                        const client = createManagedMachineControllerClient(input, {
                            requestId: options.requestId, signal: finiteSignal,
                            policyPurpose: { kind: 'workspace-cli-installed' }, policyMachine: installTarget,
                        }, 'machines.managed.inspect', hydrator);
                        await measureSessionLaunchPhase('post_install_home_report', {
                            managedId: installTarget.id, operationId: sync.relationshipId,
                        }, () => client.post(MANAGED_CONTROLLER_WORKSPACE_CLI_REPORT_PATH_V1, {
                            homeId: installTarget.homeId, managedId: installTarget.id, requesterAccountId: sync.requesterAccountId,
                        }, ManagedControllerWorkspaceCliReportOutputV1Schema)).catch((error: unknown) => {
                            if (error instanceof ManagedMachineControllerError && error.details) return;
                            logger.warn('[managed] Could not record verified Workspace Sync CLI installation', {
                                managedId: installTarget.id,
                                code: error instanceof ManagedMachineControllerError ? error.code : 'managed_controller_request_failed',
                            });
                        });
                    }
                    if (!sync) current = await setupClient().reportBoundSessionSetup(current, {
                        homeId: current.homeId, managedId: current.id, presetId: current.preset!.id, presetRevision: current.preset!.revision,
                        target: { kind: 'bound', controller: input.controller, sessionId: request.committedSessionId! }, bootstrapInstalled: true,
                    });
                    cliInstallationRequired = false;
                }
                return setupBinaryPath;
            };
            ensureWorkspaceRuntime = async () => {
                lifetime.throwIfAborted();
                const binaryPath = await ensureRecipeInterpreter();
                return { binaryPath };
            };
            if (current.acquisitionMode === 'resource-bound' && request.operation && selectedExecution?.updateCli) {
                await ensureRecipeInterpreter();
            }
            if (current.acquisitionMode === 'resource-bound' && request.operation && setupRemaining && setup) {
                await runBoundSessionSetup({ machine: current, setup, sessionId: request.committedSessionId!,
                    requesterAccountId: request.requesterAccountId, transport: io, binaryPath: setupBinaryPath, ensureRecipeInterpreter,
                    platform: placed.platform, recipes: input.runtimeRegistry.contributes.machineRecipes ?? [],
                    sourceFacts: hydrator.readPresetDefinition(current)?.setupSourceFacts,
                    savedSecrets: { credentials: input.credentials, serverHttpBaseUrl: input.serverUrl,
                        authorization: request.operation.externalActionExecutionAuthorization },
                    operation: request.operation, signal: finiteSignal,
                    report: async (state, sourceFacts, errorCode) => {
                        current = await setupClient().reportBoundSessionSetup(current, {
                            homeId: current.homeId, managedId: current.id, presetId: current.preset!.id, presetRevision: current.preset!.revision,
                            target: { kind: 'bound', controller: input.controller, sessionId: request.committedSessionId! },
                            state, operation: { operationId: request.operation!.operationAcceptance?.operationId ?? request.operation!.actionRequestId! },
                            sourceFacts, ...(errorCode === undefined ? {} : { errorCode }),
                        });
                    },
                });
            }
        } catch (error) {
            unsubscribe?.();
            revoked.abort();
            throw error;
        }
        if (holderPlacements && verifiedHolder && holderScope && !lifetime.aborted
            && isDeepStrictEqual(holderScope, placementScope(current, transportKind))) {
            retainTargetHolderPlacement(holderPlacements, request.managedId, holderScope, verifiedHolder, lifetime);
        }
        const repositoryCacheRoot = readManagedRepositoryCacheRoot(input, current, request.requesterAccountId, placed.platform.home, repositoryCacheSafe);
        return Object.freeze<Omit<ManagedSessionTarget, 'holderPath' | 'helperPath' | 'socketDirectory'> &
            Pick<typeof placed, 'holderPath' | 'helperPath' | 'socketDirectory'>>({
            id: `managed:${current.id}`, holderPath: placed.holderPath, helperPath: placed.helperPath, socketDirectory: placed.socketDirectory,
            platform: placed.platform, home: placed.platform.home, lifetime, transportKind,
            ...(repositoryCacheRoot ? { repositoryCacheRoot } : {}),
            // Only the creating provider can attest an isolated target that Happier created.
            ...(correlation.resource.origin === 'created' ? { agentEnvironment: { IS_SANDBOX: '1' } } : {}),
            putFile: (path, bytes, signal) => io.putFile({ path, bytes, signal }),
            exec: async (command, signal) => {
                // The command (Agent args, paths) crosses as the exec's input, never as provider argv:
                // host carriers (`docker exec`, `coder ssh`) and the guest list process argv.
                const result = await io.exec({ command: 'exec sh -s', input: command, signal });
                return { status: result.status, stdout: result.stdout, stderr: result.stderr };
            },
            openChannel,
            ensureWorkspaceRuntime,
        });
    }
    return {
        /** Existing custody admits transport only; every guest shares the row's custodian Account. */
        openSessionTarget: (request: ManagedSessionTargetRequest) => openTarget(request),
        openRepositoryPresenceTarget: (request: ManagedRepositoryPresenceTargetRequest) => openTarget(request),
        /** The Account relationship owns this channel independently of any creating Session. */
        openWorkspaceSyncTarget: (request: ManagedWorkspaceSyncTargetRequest) => openTarget(request),
        /** A Project attaches only this custodian's resource on its exact controller. */
        openProjectWorkspaceTarget: (request: ManagedProjectWorkspaceTargetRequest) => openTarget(request),
        async snapshotAdmitted({ machine, label, reason, options }: ManagedNativeSnapshotRequest): Promise<MachineProvisionerSnapshotResultV1> {
            options.signal?.throwIfAborted();
            const contribution = resolveRetainedMachineProvisioner(input.runtimeRegistry.contributes.machineProvisioners, machine.launch);
            if (!contribution?.definition.actions.snapshot || !contribution.definition.snapshot) {
                return { kind: 'unsupported', code: 'native_snapshot_unsupported' };
            }
            if (!machine.resource || options.context?.operationAcceptance?.actionId !== 'deployments.backups.restore') {
                return { kind: 'refused', code: 'admission_unavailable' };
            }
            try {
                const native = createManagedNativeInvocation({ input, options, machine, action: 'deployments.backups.restore' }, () => machine);
                return MachineProvisionerSnapshotResultV1Schema.parse(await native.invoke('snapshot', {
                    resource: machine.resource.value, expectedMachineRevision: machine.intentRevision, label, reason,
                }));
            } catch (error) {
                options.signal?.throwIfAborted();
                const nativeCause = error instanceof ManagedMachineControllerError && error.details?.kind === 'managedNative'
                    ? error.details.nativeCause : undefined;
                return { kind: 'unknown', code: error instanceof ManagedMachineControllerError ? error.code : 'native_snapshot_outcome_unknown',
                    ...(nativeCause ? { nativeCause } : {}) };
            }
        },
        async supportsNativeLifetimeRenewal(machine: ManagedMachineV1,
            options?: Pick<ManagedMachineExecutionOptions, 'requestId' | 'signal'>): Promise<boolean> {
            const hydrator = createManagedPresetHydrator(input);
            const current = await openPolicyMachine(machine, { requestId: machine.id, ...options,
                policyPurpose: { kind: 'retention' }, policyMachine: machine },
                machine.desired === 'delete' ? 'machines.managed.delete' : 'machines.managed.power.set', hydrator);
            return canScheduleNativeLifetimeRenewal(current);
        },
        async reconcileNativeCredentials(machine: ManagedMachineV1, options: ManagedMachineExecutionOptions): Promise<void> {
            if (!machine.controller) return;
            const hydrator = createManagedPresetHydrator(input);
            const { resource } = await openPolicyMachine(machine, { ...options, policyPurpose: { kind: 'retention' }, policyMachine: machine },
                machine.desired === 'delete' ? 'machines.managed.delete' : 'machines.managed.power.set', hydrator);
            const contribution = resource && resolveRetainedMachineProvisioner(
                input.runtimeRegistry.contributes.machineProvisioners, resource);
            if (!contribution?.definition.nativeCredentialDelivery) return;
            if (!input.externalActionMachineRequestPrivateKey || !input.prepareTeamCredentialNativeSource) {
                throw new ManagedMachineControllerError('credential_unavailable');
            }
            const { readManagedMachinePolicyCensus } = await import('@/daemon/startup/managedMachinePolicyRuntime');
            const census = await readManagedMachinePolicyCensus({ homeId: input.homeId, controller: input.controller,
                custodianAccountId: machine.custodianAccountId, privateKey: input.externalActionMachineRequestPrivateKey,
                token: input.token, serverUrl: input.serverUrl, signal: options.signal, nativeCredentialManagedId: machine.id });
            const admitted = census.machines.find(row => row.id === machine.id);
            const policy = census.nativeCredentialPolicies?.find(row => row.managedId === machine.id);
            if (!admitted || !policy) throw new ManagedMachineControllerError('admission_unavailable');
            const action = 'machines.managed.credentials.install' as const;
            const client = createManagedMachineControllerClient(input, options, action, hydrator);
            const retained = hydrator.normalize(admitted);
            const invocation = createManagedNativeInvocation({ input, options, client, machine: retained, action,
                nativePolicyAdmission: true }, () => retained);
            const result = await applyManagedNativeCredentialPolicy({ machine: retained, bindings: policy.bindings,
                desiredBindingKeys: policy.desiredBindingKeys, prepareSource: input.prepareTeamCredentialNativeSource,
                invoke: invocation.invoke, signal: options.signal });
            if (result.kind !== 'confirmed') throw new ManagedMachineControllerError(result.code);
        },
        async executePolicy(structuralMachine: ManagedMachineV1, purpose: ManagedPolicyPurposeV1,
            callerOptions: ManagedMachineExecutionOptions): Promise<JsonValue> {
            // Going on with somebody's Delete, a Stop must hold like one of their own call.
            const options = purpose.kind === 'creation-cleanup' && structuralMachine.creationState === 'active'
                ? holdManagedDeleteStop(callerOptions) : callerOptions;
            const hydrator = createManagedPresetHydrator(input);
            if (!options.context?.operationAcceptance?.operationId || !options.context.operationOwnerUpdate
                || options.context.externalActionCredential || options.context.externalActionExecutionAuthorization) {
                throw new ManagedMachineControllerError('admission_unavailable');
            }
            const contextOptions = { ...options, policyPurpose: purpose, policyMachine: structuralMachine };
            const machine = await openPolicyMachine(structuralMachine, contextOptions,
                structuralMachine.desired === 'delete' ? 'machines.managed.delete' : 'machines.managed.power.set', hydrator);
            if (purpose.kind === 'accepted-input-start' && purpose.target.origin.kind === 'finite-command') {
                const origin = options.actionOrigin?.binding;
                if (!origin || origin.requestId !== purpose.target.origin.actionRequestId
                    || origin.serverIdentityId !== machine.homeId || origin.machineId !== machine.enrolledMachineId
                    || !isExternalActionManagedWakeRootV1(origin)) {
                    throw new ManagedMachineControllerError('admission_unavailable');
                }
            }
            const nativeLifetime = purpose.kind === 'retention' && nativeLifetimeRenewal(machine)
                ? createManagedNativeInvocation({ input, options, machine, action: 'machines.managed.power.set',
                    client: createManagedMachineControllerClient(input, options, 'machines.managed.power.set', hydrator), nativePolicyAdmission: true }, () => machine) : undefined;
            const prepared = purpose.kind === 'retention'
                ? await prepareManagedRetentionPolicy({ input, options, machine, structuralMachine, purpose,
                    ...(nativeLifetime ? { renew: async (deadlineAt?: number, allowWake?: false) => MachineProvisionerRenewResultV1Schema.parse(
                        await nativeLifetime.invoke('renew', { resource: machine.resource!.value,
                            ...(deadlineAt === undefined ? {} : { deadlineAt }),
                            ...(allowWake === false ? { allowWake } : {}),
                            ...(machine.enrolledMachineId === input.controller.machineId ? { fromGuest: true } : {}) })) } : {}) })
                : { purpose, bridge: undefined, nativeExpiry: undefined, onActivityChange: undefined };
            let ownerStarted = false;
            let failureClient: ManagedMachineControllerClient | undefined;
            try {
                // A mandatory native timer effects Stop itself. Observe its
                // normal provider fact; there is no new power intent to admit.
                if (prepared.nativeExpiry !== undefined || purpose.kind === 'retention' && machine.retention.kind === 'until-delete') {
                    const wait = createManagedNativeObservationWait(options.signal);
                    const bridge = prepared.bridge;
                    const changes = bridge && prepared.onActivityChange ? {
                        waitForChange: async (signal: AbortSignal) => { await bridge.waitForChange(signal); },
                        onChange: prepared.onActivityChange,
                    } : undefined;
                    let guestAsleep = false;
                    for (;;) {
                        if (options.signal?.aborted) throw new ManagedMachineControllerError('cancelled');
                        const observed = await this.execute('machines.managed.inspect', { homeId: machine.homeId, managedId: machine.id }, contextOptions);
                        const row = ManagedControllerMachineOutputV1Schema.parse(observed).machine;
                        if (prepared.nativeExpiry === undefined || row.observation?.availability === 'absent'
                            || row.observation?.power === 'stopped' || row.observation?.power === 'suspended') return observed;
                        // A guest that its provider is putting to sleep has nothing to say: look at the provider alone once, then listen again.
                        guestAsleep = !await wait(guestAsleep ? undefined : changes);
                    }
                }
                const admissionOptions = { ...options, policyPurpose: prepared.purpose, policyMachine: machine };
                const admissionClient = createManagedMachineControllerClient(input, admissionOptions,
                    purpose.kind === 'creation-cleanup' ? 'machines.managed.delete' : 'machines.managed.power.set', hydrator);
                admissionClient.assertConnection(machine);
                // Ask may settle before admit-policy runs. The original signed
                // target is already sufficient for the pending owner's exact CAS.
                failureClient = admissionClient;
                const policyInput = ManagedPolicyAdmissionInputV1Schema.parse({ ...admissionClient.correlation(machine), purpose: prepared.purpose });
                // The controller opens the preview for execution. Action review consumes the
                // existing public read shape and receives only its own recipient envelope.
                const reviewRead = (row: ManagedMachineV1, presetContent?: ManagedAdmissionPresetContentV1): ManagedMachineReadV1 => {
                    if (!isManagedOpaquePresetMachineV1(row)) return row;
                    const recipientAccountId = readAccountIdFromToken(input.token);
                    if (!presetContent || !recipientAccountId) throw new ManagedMachineControllerError('credential_unavailable');
                    return { machine: row, presetContent: projectAdmittedManagedMachinePresetForRecipientV1({ ...presetContent, recipientAccountId }) };
                };
                // Preparation projects the reviewed effect without changing the
                // retained row. Shared Ask owns admission as well as native IO.
                const previewCarrier = purpose.kind === 'creation-cleanup' ? undefined : await admissionClient.post(
                    '/v1/machines/managed/controller/prepare-policy', policyInput, ManagedPolicyAdmissionOutputV1Schema);
                const preview = previewCarrier ? (await normalizeManagedPresetCarrier(previewCarrier, hydrator, options.signal)).machine : machine;
                let accepted: ReturnType<typeof ManagedIntentResultSchema.parse> | undefined;
                let deleteWarning: ManagedDeleteTailnetWarningV1 | undefined;
                const runApproved = async (context?: ActionExecutorContext): Promise<ManagedMachineFullV1> => {
                    if (context) {
                        if (context.operationAcceptance?.operationId !== options.context?.operationAcceptance?.operationId
                            || context.signal !== callerOptions.signal || context.operationOwnerUpdate !== options.context?.operationOwnerUpdate) {
                            throw new ManagedMachineControllerError('admission_unavailable');
                        }
                    }
                    if (options.signal?.aborted) throw new ManagedMachineControllerError('cancelled');
                    if (purpose.kind === 'creation-cleanup' && machine.archivedAt !== undefined) {
                        throw new ManagedMachineControllerError('native_resource_unavailable');
                    }
                    // /current belongs to an already admitted request. This new
                    // policy still has no custody there; admit-policy atomically
                    // checks its reviewed revision, purpose and controller instead.
                    const admissionCarrier = await admissionClient.post(
                        '/v1/machines/managed/controller/admit-policy', policyInput, ManagedPolicyAdmissionOutputV1Schema);
                    const admitted = await normalizeManagedPresetCarrier(admissionCarrier, hydrator, options.signal);
                    const approvedContext = { ...(context ?? options.context!), ...(options.signal ? { signal: options.signal } : {}) };
                    const policyAction = options.runPolicyAction;
                    let initialApprovalPending = true;
                    const currentOptions: ManagedMachineExecutionOptions = { ...admissionOptions, requestId: admitted.requestId,
                        policyMachine: admitted.machine, context: approvedContext,
                        runPolicyAction: policyAction ? (currentMachine, runEffect) => {
                            // Admission already belongs to this approval. Reuse
                            // it once; new guest work requires the same owner
                            // to reevaluate policy after returning to idle.
                            if (initialApprovalPending) {
                                initialApprovalPending = false;
                                return runEffect(approvedContext);
                            }
                            return policyAction(currentMachine, runEffect, reviewRead(hydrator.structural(currentMachine),
                                'presetContent' in admissionCarrier ? admissionCarrier.presetContent : undefined));
                        } : undefined };
                    const action = admitted.machine.desired === 'delete' ? 'machines.managed.delete' : 'machines.managed.power.set';
                    const client = createManagedMachineControllerClient(input, currentOptions, action, hydrator);
                    accepted = ManagedIntentResultSchema.parse({ kind: 'accepted', managedId: admitted.machine.id,
                        intentRevision: admitted.machine.intentRevision, operation: { operationId: options.context!.operationAcceptance!.operationId } });
                    options.context!.operationOwnerUpdate!.update({ domainRef: { kind: 'managedMachine', id: admitted.machine.id } });
                    currentOptions.context?.operationAcceptance?.accept(accepted);
                    ownerStarted = true;
                    return await reconcileManagedIntent({ input: { ...input, ...(prepared.bridge ? { managedGuestActivity: prepared.bridge } : {}) },
                        options: currentOptions, client, machine: admitted.machine, action,
                        onDeleteWarning: warning => { deleteWarning = warning; } });
                };
                const settled = await (options.runPolicyAction ? options.runPolicyAction(preview, runApproved,
                    previewCarrier ? reviewRead(previewCarrier.machine, 'presetContent' in previewCarrier ? previewCarrier.presetContent : undefined)
                        : undefined, previewCarrier) : runApproved());
                if (purpose.kind === 'accepted-input-start' && (settled.observation?.power !== 'running'
                    || settled.observation.availability !== 'present' || settled.observation.storage === 'lost')) {
                    throw new ManagedMachineControllerError('native_intent_unconfirmed');
                }
                if (!accepted) throw new ManagedMachineControllerError('admission_unavailable');
                return deleteWarning ? { ...accepted, warning: deleteWarning } : accepted;
            } catch (error) {
                if (purpose.kind === 'accepted-input-start'
                    && purpose.target.origin.kind === 'session-input' && failureClient
                    // Retiring an obsolete compute wake does not reject the
                    // input that the reconnected guest can now activate.
                    && (ownerStarted || !options.policySchedulerSignal?.aborted)
                    // Before native reconciliation, Ask/admission failures are
                    // definite. After it starts, only a native refusal proves
                    // failure; unknown IO stays with the native intent owner.
                    && (!ownerStarted || error instanceof ManagedMachineNativeRefusal)) {
                    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
                    const failureCode = error instanceof ManagedMachineNativeRefusal ? 'managed_start_refused'
                        : code === 'approval_rejected' ? 'managed_start_denied'
                            : code === 'approval_expired' ? 'managed_start_expired'
                                : code === 'approval_canceled' || code === 'action_disabled' || code === 'permission_denied'
                                    ? 'managed_start_refused' : 'managed_start_failed';
                    await failureClient.post('/v1/machines/managed/controller/activation-failed', ManagedPendingActivationFailureRequestV1Schema.parse({
                        target: purpose.target, failureCode,
                    }), PendingActivationFailureResponseV1Schema, null);
                }
                throw error;
            } finally {
                await prepared.bridge?.dispose?.();
            }
        },
        async readSessionPresetPlacement(acquisition: Extract<ManagedAcquireInputV1, { selection: { kind: 'preset' } }>,
            binding: ExternalActionExecutionAuthorizationV1['binding'], signal?: AbortSignal, requireAccountAuthorship = false):
            Promise<NonNullable<ActionExecutorContext['sessionCreationPresetPlacement']>> {
            if (binding.actionId !== SESSION_SPAWN_NEW_ACTION_ID_V1 || !binding.sessionPresetAcquisition?.admission) {
                throw new ManagedMachineControllerError('admission_unavailable');
            }
            if (isSessionPresetMadeByHomeV1(binding.sessionPresetAcquisition)) return { placement: { kind: 'remote' } };
            return withManagedPresetDefinition(input, acquisition, createManagedPresetHydrator(input), async (_preset, opened) => {
                if (!opened.launch) throw new ManagedMachineControllerError('credential_unavailable');
                const provisioner = await qualifyManagedPresetAcquire(input, { launch: opened.launch });
                const placement = readMachineProvisionerSessionPlacementV1(provisioner, opened.launch.choices);
                // Legacy cloud and conditional local provisioners use the existing enrolled path.
                return { provisioner, placement: placement ?? { kind: 'remote' } };
            }, signal, binding, undefined, requireAccountAuthorship);
        },
        async execute(action: ManagedMachineActionIdV1, body: unknown, options: ManagedMachineExecutionOptions): Promise<JsonValue | null> {
            if (action !== MANAGED_DELETE_ACTION_ID_V1) return await this.executeNow(action, body, options);
            const { homeId, managedId, when } = ManagedMachineActionInputSchemasV1[MANAGED_DELETE_ACTION_ID_V1].parse(body);
            return await trackManagedDelete(homeId, managedId, () => this.executeNow(action, body, when === 'now' ? holdManagedDeleteStop(options) : options));
        },
        async executeNow(action: ManagedMachineActionIdV1, body: unknown, options: ManagedMachineExecutionOptions): Promise<JsonValue | null> {
            const parsed = ManagedMachineActionInputSchemasV1[action].parse(body);
            const review = 'selection' in parsed ? resolveManagedAcquireReviewV1(ManagedAcquireInputV1Schema.parse(parsed)) : parsed;
            const hydrator = createManagedPresetHydrator(input);
            if (action === MANAGED_EXEC_ACTION_ID_V1) {
                const request = ManagedMachineActionInputSchemasV1[action].parse(parsed);
                const binding = options.context?.externalActionExecutionAuthorization?.binding;
                const scope = binding?.managedAdmission;
                if (binding?.actionId !== action || scope?.actionId !== action
                    || scope.input.homeId !== request.homeId || scope.input.managedId !== request.managedId
                    || request.homeId !== input.homeId || !input.readPolicyCurrent) {
                    throw new ManagedMachineControllerError('admission_unavailable');
                }
                const signal = options.signal ?? new AbortController().signal;
                signal.throwIfAborted();
                // Home admitted this requester before review. Read only the native row's current lifecycle.
                const current = await input.readPolicyCurrent(request.managedId, signal);
                if (current?.id !== request.managedId) throw new ManagedMachineControllerError('managed_target_access_unavailable');
                const machine = await openPolicyMachine(current, options, action, hydrator);
                if (!machine.resource) throw new ManagedMachineControllerError('provider_unavailable');
                const { invoke } = createManagedNativeInvocation({ input, options, machine, action,
                    execTarget: { lifetime: signal } }, () => machine);
                const environment = Object.entries(request.env ?? {}).map(([key, value]) => safeBashSingleQuote(`${key}=${value}`));
                const argv = request.argv.map(safeBashSingleQuote).join(' ');
                const command = [
                    request.cwd === undefined ? '' : `CDPATH= cd -- ${safeBashSingleQuote(request.cwd)} && `,
                    environment.length ? `exec env -- ${environment.join(' ')} ` : 'exec ',
                    argv,
                ].join('');
                // Enrollment without an explicit identity uses the provider's guest user.
                const wrapCommand = readManagedGuestCommandWrapper(machine.enrollmentIdentity);
                const script = wrapCommand?.(command) ?? command;
                const result = MachineProvisionerNativeExecResultV1Schema.parse(await invoke('exec', {
                    resource: machine.resource.value, argv: ['sh', '-s'], allowWake: false,
                    inputBase64: Buffer.from(`${script}\n`).toString('base64'),
                }, { signal, timeoutMs: null }));
                if ('kind' in result || result.termination.observed.kind === 'failed'
                    || result.termination.requestedBy.kind !== 'none') {
                    // A terminated carrier may leave its guest command running.
                    return projectNativeJsonValueForTransport(projectUnexpectedActionFailureV1(true, options.requestId));
                }
                return {
                    exitCode: result.termination.observed.kind === 'exit' ? result.termination.observed.exitCode : null,
                    stdout: Buffer.from(result.stdoutBase64, 'base64').toString('utf8'),
                    stderr: Buffer.from(result.stderrBase64, 'base64').toString('utf8'),
                    stdoutTruncated: result.stdoutTruncated, stderrTruncated: result.stderrTruncated,
                };
            }
            const client = createManagedMachineControllerClient(input, options, action, hydrator);
            if (MANAGED_CONTROL_ACTION_IDS_V1.some(control => control === action)) {
                if (review.homeId !== input.homeId) throw new ManagedMachineControllerError('controller_unavailable');
                const request = ManagedControlAdmissionInputV1Schema.parse({ action, requestId: options.requestId, input: parsed });
                const nativeExecWake = isReviewedManagedExecWake(request.action, request.input, options.context);
                if (isManagedMetadataControlActionIdV1(request.action)) {
                    const admission = await client.post('/v1/machines/managed/controller/admit-control', request, ManagedMetadataControlAdmissionOutputV1Schema);
                    return projectNativeJsonValueForTransport(projectManagedMetadataControlResultV1(admission));
                }
                const operationId = options.context?.operationAcceptance?.operationId;
                const executesIntent = action === 'machines.managed.power.set' || action === 'machines.managed.rebuild' || action === 'machines.managed.delete';
                if (executesIntent && !operationId) {
                    throw new ManagedMachineControllerError('admission_unavailable');
                }
                const unconfirmed = (error: ManagedMachineControllerError, committed: true | null) => {
                    const failure = projectUnexpectedActionFailureV1(committed, options.requestId);
                    const failureCause = error.failureCause ?? readActionFailureCauseV1({
                        phase: action, errorClass: 'ManagedMachineControllerError',
                        errorCode: error.code, httpStatus: error.status ?? null,
                    });
                    return { ...failure, failureCause,
                        details: { ...(options.requestId ? { requestId: options.requestId } : {}), ...error.details } };
                };
                let rawAdmission: ReturnType<typeof ManagedAdmissionOutputV1Schema.parse>;
                try {
                    rawAdmission = await client.post('/v1/machines/managed/controller/admit-control', request, ManagedAdmissionOutputV1Schema);
                } catch (error) {
                    // Lost transport/schema acknowledgement cannot establish that
                    // this write rolled back. database_connection_unavailable also
                    // covers raw pool errors without pre-commit evidence. Only the
                    // transaction owner's confirmed rollback refusal is definite;
                    // pre-request currentness failures retain their own boundary.
                    if (!executesIntent || !operationId || !(error instanceof ManagedMachineControllerError)) throw error;
                    if (!isUncertainManagedControllerRequest(error)) throw error;
                    const managedId = 'managedMachineId' in request.input ? request.input.managedMachineId : request.input.managedId;
                    options.context?.operationOwnerUpdate?.update({ domainRef: { kind: 'managedMachine', id: managedId } });
                    return unconfirmed(error, null);
                }
                const admission = await normalizeManagedPresetCarrier(rawAdmission, hydrator, options.signal);
                // Move's destination is in the input; the current executor is
                // validated by the admitted row/server, not that destination.
                if (request.action === MANAGED_RESIZE_ACTION_ID_V1) {
                    const machine = admission.machine;
                    client.assertConnection(machine);
                    // The Home projection deliberately has no private provider
                    // definition. The installed daemon declaration is the sole
                    // executable capability for the locally opened snapshot.
                    const provisioner = resolveRetainedMachineProvisioner(input.runtimeRegistry.contributes.machineProvisioners, machine.launch)?.definition;
                    if (!provisioner) throw new ManagedMachineControllerError('provider_unavailable');
                    options.context?.operationOwnerUpdate?.update({ domainRef: { kind: 'managedMachine', id: machine.id } });
                    const size = hydrator.isOpaque(machine)
                        ? await hydrator.prepareResize(machine, 'presetContentOverride' in request.input ? request.input.presetContentOverride : undefined, options.signal)
                        : 'size' in request.input ? request.input.size
                            : (() => { throw new ManagedMachineControllerError('credential_unavailable'); })();
                    let native: ReturnType<typeof createManagedNativeInvocation> | undefined;
                    const resize = await settleManagedMachineResize({ machine, provisioner,
                        size, requestId: options.requestId,
                        invoke: (role, body, io) => {
                            native ??= createManagedNativeInvocation({ input, options, client, machine, action }, () => machine);
                            return native.invoke(role, body, io);
                        }, io: { signal: options.signal },
                        guestStartup: { transport: provisioner.bootstrapTransport },
                        waitForObservation: createManagedNativeObservationWait(options.signal),
                        onReportFailure: () => { logger.warn('[managed] Could not report the native resize result'); },
                        report: async body => {
                            const { report, output } = await hydrator.prepareResizeReport(body, options.signal);
                            await client.post('/v1/machines/managed/controller/report-resize', report, ManagedControllerMachineOutputV1Schema, null);
                            return output;
                        },
                    });
                    return projectNativeJsonValueForTransport(resize);
                }
                client.assertConnection(admission.machine);
                if (!operationId) throw new ManagedMachineControllerError('admission_unavailable');
                const accepted = ManagedIntentResultSchema.parse({ kind: 'accepted', managedId: admission.machine.id,
                    intentRevision: admission.machine.intentRevision, operation: { operationId } });
                options.context?.operationOwnerUpdate?.update({ domainRef: { kind: 'managedMachine', id: admission.machine.id } });
                options.context?.operationAcceptance?.accept(accepted);
                let deleteWarning: ManagedDeleteTailnetWarningV1 | undefined;
                try {
                    await reconcileManagedIntent({ input, options, client, machine: admission.machine, action,
                        onDeleteWarning: warning => { deleteWarning = warning; },
                        ...(nativeExecWake ? { nativeExecWake: true } : {}),
                        ...(action === 'machines.managed.rebuild' ? { rebuild: ManagedMachineActionInputSchemasV1['machines.managed.rebuild'].parse(parsed) } : {}) });
                } catch (error) {
                    // The successful admission response proves desired intent committed.
                    // Submission refused before native IO is definite. A failed
                    // outcome report cannot establish that native IO rolled back.
                    if (!(error instanceof ManagedMachineControllerError) || error instanceof ManagedMachineNativeRefusal
                        || error instanceof ManagedMachineNativeObservationFailure
                        || error.details?.kind === 'managedControllerRequest'
                            && error.details.path === '/v1/machines/managed/controller/submit-intent'
                            && !isUncertainManagedControllerRequest(error)
                        || (!error.details && error.code !== 'native_intent_unconfirmed')) throw error;
                    return unconfirmed(error, true);
                }
                return deleteWarning ? { ...accepted, warning: deleteWarning } : accepted;
            }
            if (review.homeId !== input.homeId || ('controller' in review && review.controller
                && (review.controller.machineId !== input.controller.machineId || review.controller.installationId !== input.controller.installationId))) {
                throw new ManagedMachineControllerError('controller_unavailable');
            }
            if (action === 'machines.managed.credentials.install') {
                const request = ManagedMachineActionInputSchemasV1[action].parse(parsed);
                const machine = unwrapManagedMachineReadV1(await client.post(managedMachineActionEndpointPathV1('machines.managed.get'), {
                    homeId: request.homeId, managedId: request.managedId,
                }, ManagedGetOutputV1Schema));
                client.assertConnection(machine);
                const claimHeaders = { [MANAGED_CREDENTIAL_CLAIM_CENSUS_HEADER_V1]: '1' } as const;
                const contextInput = {
                    homeId: machine.homeId, managedId: machine.id, expectedIntentRevision: machine.intentRevision,
                    controller: input.controller, includeNativeCredentialBindings: true as const,
                };
                const correlation = await client.post('/v1/machines/managed/controller/context', contextInput,
                    ManagedControllerCredentialDeliveryCorrelationOutputV1Schema, options.signal, undefined, claimHeaders);
                if ('machine' in correlation) {
                    client.assertConnection(correlation.machine);
                    if (!correlation.nativeCredentialBindings || !correlation.nativeCredentialDesiredBindingKeys) {
                        return { kind: 'refused', code: 'credential_unavailable' };
                    }
                }
                if (!input.prepareTeamCredentialNativeSource) return { kind: 'refused', code: 'provider_unavailable' };
                const currentOptions = { ...options, requestId: correlation.requestId };
                const currentClient = createManagedMachineControllerClient(input, currentOptions, action, hydrator);
                let submitted: ReturnType<typeof ManagedControllerCredentialDeliverySubmitOutputV1Schema.parse>;
                try {
                    submitted = await currentClient.post('/v1/machines/managed/controller/report', {
                        ...currentClient.correlation(machine), credentialDelivery: { request, phase: 'submitted' },
                    }, ManagedControllerCredentialDeliverySubmitOutputV1Schema, null, undefined, claimHeaders);
                } catch (error) {
                    if (error instanceof ManagedMachineControllerError && error.status !== undefined
                        && !isUncertainManagedControllerRequest(error)) {
                        const refusal = ManagedCredentialDeliveryFailureCodeV1Schema.safeParse(error.code);
                        if (refusal.success) return { kind: 'refused', code: refusal.data };
                    }
                    return { kind: 'unknown', code: 'action_outcome_unknown' };
                }
                if (!submitted.submitted) return { kind: 'unknown', code: 'action_outcome_unknown' };
                const retained = await (async () => {
                    // Pre-extension Homes still deliver the desired policy through context.
                    const currentContext = submitted.qualifiedContext ?? await currentClient.post(
                        '/v1/machines/managed/controller/context', contextInput, ManagedControllerContextOutputV1Schema);
                    const retained = await normalizeManagedPresetCarrier(currentContext, hydrator, options.signal);
                    currentClient.assertConnection(retained.machine);
                    return retained;
                })().catch(() => null);
                if (!retained?.nativeCredentialBindings || !retained.nativeCredentialDesiredBindingKeys) {
                    return { kind: 'unknown', code: 'action_outcome_unknown' };
                }
                const appliedPolicy = { ownedBindingKeys: retained.nativeCredentialBindings.map(binding => binding.safeFacet.bindingKey),
                    desiredBindingKeys: retained.nativeCredentialDesiredBindingKeys };
                const invocation = createManagedNativeInvocation({ input, options: currentOptions, client: currentClient,
                    machine: retained.machine, action }, () => retained.machine);
                const result = await composeManagedNativeCredentials({ request, machine: retained.machine,
                    bindings: retained.nativeCredentialBindings, desiredBindingKeys: retained.nativeCredentialDesiredBindingKeys,
                    prepareSource: input.prepareTeamCredentialNativeSource,
                    invoke: invocation.invoke, signal: options.signal });
                try {
                    const completed = await currentClient.post('/v1/machines/managed/controller/report', {
                        ...currentClient.correlation(retained.machine), credentialDelivery: { request, result,
                            ...(result.kind === 'confirmed' ? { appliedPolicy } : {}) },
                    }, ManagedControllerCredentialDeliveryReportOutputV1Schema, null);
                    return completed.credentialDeliveryResult;
                } catch {
                    // A vendor acknowledgement does not prove Home retained the
                    // outcome. Do not release launch on an unrecorded result.
                    return result.kind === 'refused' ? result : { kind: 'unknown', code: 'action_outcome_unknown' };
                }
            }
            if (action === 'machines.provisioners.list') {
                const request = ManagedMachineActionInputSchemasV1[action].parse(parsed);
                const { resolveRegistryConnectedAccountActionPurposeAuthorizations } = await import('@/daemon/connectedServices/purposeBindings/deriveRegistryConnectedAccountPurposeAuthorizations');
                const { resolveProvisionerCatalogInventory } = await import('./provisionerCatalogInventory');
                const requesterInventory = resolveProvisionerCatalogInventory(input, options.context);
                const signal = options.signal ?? new AbortController().signal;
                // An existing machine needs its own current descriptor, not
                // acquisition credentials for unrelated provisioners.
                // The controller is the machine the guest is created on, so a provisioner declared
                // for other operating systems cannot run here and is not offered.
                const providers = (input.runtimeRegistry.contributes.machineProvisioners ?? []).filter(provider =>
                    (provider.definition.platforms as readonly string[]).includes(process.platform));
                const entries = providers.flatMap(provider => {
                    const occurrenceId = input.runtimeRegistry.readPluginOccurrenceId?.(provider.pluginId);
                    return occurrenceId ? [{ contribution: provider.identity, occurrenceId, descriptor: provider.definition,
                        acquireExecutionTarget: input.runtimeRegistry.contributes.actionsById!.get(buildQualifiedPluginContributionKey(
                            { pluginId: provider.pluginId, localId: provider.definition.actions.acquire }))!.admittedTarget!
                            .declaration.execution.target as ManagedProvisionerDiscoveryEntry['acquireExecutionTarget'],
                    }] : [];
                });
                return await executeManagedProvisionerDiscovery({ actionId: action, value: request,
                    controller: input.controller, entries, readCredentialPurposes: async provider => {
                    signal.throwIfAborted();
                    // Save/acquire admits exactly this Action's purposes. Other
                    // roles recheck captured selections when invoked; their
                    // private scopes cannot become extra acquisition choices.
                    const authorizations = resolveRegistryConnectedAccountActionPurposeAuthorizations({
                        registry: input.runtimeRegistry.contributes,
                        qualifiedActionId: buildQualifiedPluginContributionKey({ pluginId: provider.contribution.pluginId, localId: provider.descriptor.actions.acquire }),
                        resolveOptionalAccess: input.runtimeRegistry.resolveOptionalAccess,
                    });
                    if (!authorizations) return undefined;
                    return await Promise.all(authorizations.map(async authorization => {
                        const list = input.managedProviderOperationAuthority.listActionFormConnectedAccountOptions;
                        if (!list) throw new ManagedMachineControllerError('credential_unavailable');
                        const choices = await list({ purpose: authorization.purpose, serviceRefs: authorization.serviceRefs, signal,
                            ...(requesterInventory ? { requesterInventory } : {}) });
                        signal.throwIfAborted();
                        const options = choices.flatMap(choice => 'nativeServicePath' in choice
                            ? [] : [{ value: choice.value, label: choice.label }]);
                        return { purpose: { consumer: provider.contribution, purpose: authorization.purpose.purpose }, options };
                    }));
                } });
            }
            if (action === 'machines.provisioners.check' || action === 'machines.provisioners.options') {
                const request = ManagedMachineActionInputSchemasV1[action].parse(parsed);
                const entries = (input.runtimeRegistry.contributes.machineProvisioners ?? []).flatMap(provider => {
                    const occurrenceId = input.runtimeRegistry.readPluginOccurrenceId?.(provider.pluginId);
                    return occurrenceId ? [{ contribution: provider.identity, occurrenceId, descriptor: provider.definition,
                        acquireExecutionTarget: input.runtimeRegistry.contributes.actionsById!.get(buildQualifiedPluginContributionKey(
                            { pluginId: provider.pluginId, localId: provider.definition.actions.acquire }))!.admittedTarget!
                            .declaration.execution.target as ManagedProvisionerDiscoveryEntry['acquireExecutionTarget'],
                    }] : [];
                });
                const executeProbe = async (probe: ReturnType<typeof ProvisionerProbeInputV1Schema.parse>) => {
                    const selection = input.runtimeRegistry.readAccountExecutionSelection?.(probe.contribution.pluginId);
                    if (selection?.kind === 'unavailable') throw new ManagedMachineControllerError(selection.code);
                    const result = await executeManagedProvisionerDiscovery({ actionId: action, value: probe, entries,
                    invoke: async (provider, role, roleInput) => {
                const pluginId = provider.contribution.pluginId;
                const localId = provider.descriptor.actions[role]!;
                const roleHost = await resolveManagedRoleRuntime(input, pluginId, localId);
                const roleOccurrenceId = roleHost.runtimeRegistry.readPluginOccurrenceId?.(pluginId);
                if (!roleOccurrenceId) throw new ManagedMachineControllerError(unavailableProvisionerCode(roleHost.runtimeRegistry, pluginId));
                const authorizations = await resolveManagedRoleCredentialAuthorizations(roleHost, provider.contribution, localId, probe.credentials,
                    { descriptor: provider.descriptor, launch: 'selectors' in probe ? probe.selectors : undefined });
                if (role === 'options' && isMachineProvisionerWorkspaceAttachmentV1(provider.descriptor, roleInput, 'options')) {
                    const credentialAccountId = readAccountIdFromToken(roleHost.credentials.token);
                    const requesterAccountId = options.context?.externalActionExecutionAuthorization?.binding.accountId
                        ?? options.context?.machineAdmission?.actorAccountId ?? options.context?.runtimeAccountId ?? credentialAccountId;
                    if (!credentialAccountId || requesterAccountId !== credentialAccountId
                        || authorizations.some(authorization => !('account' in authorization.credential))) {
                        throw new ManagedMachineControllerError('credential_unavailable');
                    }
                }
                let current = true;
                const isCurrent = () => current && !options.signal?.aborted && roleHost.runtimeRegistry.readPluginOccurrenceId?.(pluginId) === roleOccurrenceId;
                const signal = options.signal ?? new AbortController().signal;
                const identity = { pluginId, localId };
                const declaration = roleHost.runtimeRegistry.contributes.actionsById?.get(buildQualifiedPluginContributionKey(identity));
                const binding: ConnectedAccountInvocationPurposeBinding = {
                    identity, operationId: options.context?.externalActionExecutionAuthorization?.binding.requestId ?? options.requestId,
                    purposes: authorizations.map(authorization => authorization.purpose),
                    purposeBindings: projectManagedMachineRolePurposeBindingsV1(authorizations),
                    ...(declaration?.pluginVersion ? { actionOperation: { pluginVersion: declaration.pluginVersion, signal,
                        resolveRequestHeaders: createExternalActionRequesterServerRequestHeaders(options.context) } } : {}),
                    isCurrent, managedOperation: { role, isCurrent: (currentRole) => currentRole === role && isCurrent() },
                };
                const activation = await roleHost.managedProviderOperationAuthority.activate({ ...binding, requestAuthUses: [] });
                try {
                    if (!activation.exactPurposeBindingSubjectId && !activation.executeBrokeredAction) throw new ManagedMachineControllerError('credential_unavailable');
                    const { executeContributedAction } = await import('@/plugins/runtime/invocation/actions/executeContributedAction');
                    const attempt = await executeContributedAction({ runtimeRegistry: roleHost.runtimeRegistry,
                        actionId: buildQualifiedPluginContributionKey({ pluginId, localId }),
                        expectedContributorOccurrenceId: roleOccurrenceId,
                        admittedConnectedAccountPurposeBinding: {
                            ...(activation.exactPurposeBindingSubjectId ? { exactPurposeBindingSubjectId: activation.exactPurposeBindingSubjectId } : {}),
                            ...(activation.executeBrokeredAction ? { executeBrokeredAction: activation.executeBrokeredAction } : {}),
                            isCurrent: () => isCurrent() && activation.isCurrent(),
                        },
                        input: roleInput,
                        ...(options.context?.recordOperationCredentialUse
                            ? { approvalContext: { recordOperationCredentialUse: options.context.recordOperationCredentialUse } } : {}),
                        context: { surface: 'plugin', invocationSurface: 'plugin', originSurface: 'cli', signal: options.signal, initiatingActionCaller: options.context?.actionCaller },
                    });
                    if (!attempt.matched) throw new ManagedMachineControllerError('provider_unavailable');
                    if (!attempt.result.ok) throw ManagedMachineControllerError.fromActionFailure(
                        projectContributedActionFailure(attempt.result), action, { pluginId, localId });
                    return attempt.result.result;
                } finally { current = false; await activation.cleanup(); }
                } });
                if ('available' in result) {
                        for (const prerequisite of result.prerequisites ?? []) {
                            const repair = prerequisite.repairAction;
                            if (!repair) continue;
                            const target = input.runtimeRegistry.contributes.actionsById?.get(buildQualifiedPluginContributionKey(repair.action));
                            if (!target || !input.runtimeRegistry.readPluginOccurrenceId?.(repair.action.pluginId)) {
                                throw new ManagedMachineControllerError('provider_unavailable');
                            }
                            let valid = false;
                            try { valid = target.definition.inputSchema === undefined
                                || compilePluginJsonSchema(target.definition.inputSchema)(repair.input); }
                            catch { /* Invalid provider-generated repair facts are not usable discovery results. */ }
                            if (!valid) throw new ManagedMachineControllerError('provider_unavailable');
                        }
                        // Native availability also serves retained-machine
                        // operations. Warn about new-guest enrollment without
                        // withdrawing that independent native capability.
                        const homeWarning = result.available ? readManagedGuestHomeWarning(input.homeTarget) : null;
                        return projectNativeJsonValueForTransport(homeWarning ? { ...result, ...homeWarning } : result);
                }
                    return projectNativeJsonValueForTransport(result);
                };
                if (!('contributions' in request)) return await executeProbe(request);
                const checks = await Promise.all(request.contributions.map(async contribution => {
                    const probe = { homeId: request.homeId, controller: request.controller, contribution };
                    try {
                        const result = MachineProvisionerCheckResultV1Schema.parse(await executeProbe(probe));
                        return { ok: true as const, result };
                    } catch (error) {
                        options.signal?.throwIfAborted();
                        return projectActionExecuteFailure(error instanceof ManagedMachineControllerError ? error.toActionFailure(action)
                            : { ok: false, ...normalizeActionExecutorThrownError(error, action) });
                    }
                }));
                return projectNativeJsonValueForTransport({ checks });
            }
            if (action === 'machines.managed.acquire') {
                const acquisition = ManagedAcquireInputV1Schema.parse(parsed);
                const { selection, agentStart, ...computeFields } = acquisition;
                if (selection.kind === 'one-off' && selection.attachWorkspace) {
                    const context = options.context;
                    const binding = context?.externalActionExecutionAuthorization?.binding;
                    const operation = context?.operationAcceptance;
                    if (!binding || !context?.originalActionEnvelope || !operation || binding.actionId !== action
                        || operation.actionId !== action || binding.requestId !== options.requestId
                        || binding.machineId !== input.controller.machineId || binding.installationId !== input.controller.installationId
                        || binding.serverIdentityId !== input.homeId || selection.homeId !== input.homeId
                        || !isDeepStrictEqual(selection.controller, input.controller)
                        || agentStart || options.runCreationContinuation || options.acquisitionMode) {
                        throw new ManagedMachineControllerError('admission_unavailable');
                    }
                    const machine = ManagedMachineFullV1Schema.parse({
                        id: managedWorkspaceAttachmentIdV1(input.homeId, binding.custodianAccountId, binding.requestId),
                        homeId: input.homeId, custodianAccountId: binding.custodianAccountId,
                        launch: selection.launch, controller: input.controller,
                        allocation: 'unsubmitted', creationState: 'active', desired: 'start', desiredWhen: 'now',
                        intentRevision: 0, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false,
                    });
                    const operationReceipt = { operationId: operation.operationId };
                    let retiredTrustTask: WorkspaceTrustTask | undefined;
                    const native = createManagedNativeInvocation({ input, options, client, machine, action,
                        onWorkspaceTrustQuestion: task => {
                            const firstQuestion = !retiredTrustTask;
                            retiredTrustTask = task;
                            if (!firstQuestion) return;
                            operation.accept({ managedId: machine.id, operation: operationReceipt } satisfies ManagedAcceptedV1);
                        },
                    }, () => machine);
                    if (!isMachineProvisionerWorkspaceAttachmentV1(native.contribution.definition, machine.launch.choices)) {
                        throw new ManagedMachineControllerError('invalid_request');
                    }
                    const preparedAttachment = await prepareManagedWorkspaceAttachment({ managedId: machine.id, launch: machine.launch,
                        invoke: native.invoke, signal: options.signal });
                    const admitted = await client.post('/v1/machines/managed/controller/admit', ManagedAdmissionInputV1Schema.parse({
                        input: { ...computeFields, selection }, requestId: options.requestId, continuationPresent: false,
                        originalActionEnvelope: context.originalActionEnvelope, preparedAttachment,
                    }), ManagedAdmissionOutputV1Schema);
                    client.assertConnection(admitted.machine);
                    const home = admitted.machine.workspaceAttachment?.home;
                    const accepted: ManagedAcceptedV1 = {
                        managedId: admitted.machine.id,
                        operation: operationReceipt,
                        ...(home ? { home } : {}),
                    };
                    context.operationOwnerUpdate?.update({ domainRef: { kind: 'managedMachine', id: admitted.machine.id,
                        ...(retiredTrustTask ? { bootstrapTask: retiredTrustTask } : {}) } });
                    if (!retiredTrustTask) operation.accept(accepted);
                    return accepted;
                }
                if (options.acquisitionMode === 'resource-bound' && !isManagedPresetAcquireInputV1(acquisition)) {
                    throw new ManagedMachineControllerError('invalid_request');
                }
                const hasAttendedEnrollmentRequirement = (identity: ManagedMachineFullV1['enrollmentIdentity']) => identity?.kind === 'dedicatedDaemonUser'
                    && identity.adminAccessAtCreation === 'ask'
                    && (options.context?.surface === 'agent' || options.context?.surface === 'mcp'
                        || options.context?.authority === 'account_automation' || options.context?.actionCaller?.kind === 'session');
                if (!isManagedPresetAcquireInputV1(acquisition) && hasAttendedEnrollmentRequirement(acquisition.enrollmentIdentity)) {
                    throw new ManagedMachineControllerError('enrollment_attendance_required');
                }
                const operationId = options.context?.operationAcceptance?.operationId;
                if (!operationId || (acquisition.agentStart && !options.runAgentStart)) throw new ManagedMachineControllerError('admission_unavailable');
                const { agentStart: _agentStart, ...computeInput } = acquisition;
                const root = options.context?.externalActionExecutionAuthorization?.binding;
                const madeForSession = isSessionPresetMadeByHomeV1(root?.sessionPresetAcquisition);
                // A preset no computer manages: the Home makes its computer, for a Session's start or by itself.
                if (madeForSession || isManagedPresetAcquireInputV1(acquisition) && !acquisition.controller && options.acquisitionMode !== 'resource-bound') {
                    if (!isManagedPresetAcquireInputV1(acquisition) || agentStart || madeForSession !== Boolean(options.runCreationContinuation)
                        || !options.context?.originalActionEnvelope) {
                        throw new ManagedMachineControllerError('admission_unavailable');
                    }
                    const projectFiles = !madeForSession ? undefined : await withManagedPresetDefinition(input, acquisition, hydrator, async (_preset, opened) => opened.projectFiles,
                        options.signal, root, undefined, options.context.authority === 'account_automation');
                    const { machine: { id: managedId } } = await client.post('/v1/machines/managed/controller/admit', ManagedAdmissionInputV1Schema.parse({
                        input: computeInput, requestId: options.requestId, continuationPresent: madeForSession,
                        originalActionEnvelope: options.context.originalActionEnvelope }), ManagedAdmissionOutputV1Schema);
                    const accepted: ManagedAcceptedV1 = { managedId, operation: { operationId } };
                    options.context.operationOwnerUpdate?.update({ domainRef: { kind: 'managedMachine', id: managedId } });
                    options.context.operationAcceptance?.accept(accepted);
                    // The computer prepares itself; once it is ready, or can't be, the Home says so on its row.
                    const machine = await readAfterAccountChanges(options, async () => {
                        const current = await readManagedMachine({ credentials: input.credentials, serverHttpBaseUrl: input.serverUrl,
                            homeId: input.homeId, managedId, ...(options.signal ? { signal: options.signal } : {}) });
                        return current.homeCreation?.pending && !isManagedMachineCreationEnded(current) ? undefined : current;
                    });
                    const errorCode = machine.homeCreation?.errorCode;
                    if (errorCode || !machine.enrolledMachineId || isManagedMachineCreationEnded(machine)) {
                        throw new ManagedMachineControllerError(errorCode ?? 'enrollment_retired');
                    }
                    await options.runCreationContinuation?.({ machine, projectFiles });
                    return accepted;
                }
                const hasCreationContinuation = Boolean(agentStart || options.runCreationContinuation);
                const runCreationContinuation = options.runCreationContinuation ?? (agentStart ? options.runAgentStart : undefined);
                let admittedExecutionOptions = options;
                let openedRequiresEnrollmentRead = false;
                const delegated = options.context?.externalActionExecutionAuthorization?.binding.managedAcquireDelegation === true;
                const needsPresetPolicy = isManagedPresetAcquireInputV1(acquisition)
                    && (options.acquisitionMode === 'resource-bound' || options.sessionPresetPlacement || delegated
                        || acquisition.retention === undefined || acquisition.wakeOnAcceptedMessage === undefined);
                if ((needsPresetPolicy || options.runCreationContinuation) && !options.context?.originalActionEnvelope) throw new ManagedMachineControllerError('admission_unavailable');
                const guestCli = options.acquisitionMode === 'resource-bound' ? undefined
                    : await readManagedGuestCliIdentity({ homeUrl: input.serverUrl, signal: options.signal,
                        fetchImpl: input.guestCliFetch ?? fetchWithConfiguredHomeTransport });
                const admission = await executeManagedMachineAcquire({ host: 'native', guestCli, remotePayloadAvailable: true,
                    localPayloadAvailable: Boolean(readManagedGuestCliLocalPayloadRoot()),
                    admit: async () => {
                        const admit = async (presetPolicy?: Omit<ReturnType<typeof resolveMachineRetentionPolicyV1>, 'category'>,
                            preparation?: ManagedPresetPreparation) => {
                            if (options.acquisitionMode === 'resource-bound') {
                                options.context?.operationOwnerUpdate?.update({ progress: {
                                    phase: 'machines.managed.acquire', label: 'Creating sandbox',
                                } });
                            }
                            const admitted = await client.post('/v1/machines/managed/controller/admit', ManagedAdmissionInputV1Schema.parse({
                                input: computeInput, requestId: options.requestId, continuationPresent: hasCreationContinuation,
                                ...(options.acquisitionMode === 'resource-bound' ? { acquisitionMode: 'resource-bound',
                                    ...(options.reuseIdle ? { reuseIdle: true } : {}) } : {}),
                                ...(presetPolicy ? { presetPolicy } : {}),
                                ...(presetPolicy || options.runCreationContinuation ? { originalActionEnvelope: options.context?.originalActionEnvelope } : {}),
                            }), ManagedAdmissionOutputV1Schema);
                            client.assertConnection(admitted.machine);
                            return await openManagedPresetAdmissionWithHydrator({ input, acquisition, admission: admitted,
                                hydrator, signal: options.signal, ...(preparation ? { preparation } : {}),
                                requireAccountAuthorship: options.context?.authority === 'account_automation' });
                        };
                        const machine = needsPresetPolicy && isManagedPresetAcquireInputV1(acquisition)
                            ? await withManagedPresetPolicy(input, acquisition, hydrator, delegated,
                                admit, options)
                            : await admit();
                        if (hasAttendedEnrollmentRequirement(machine.enrollmentIdentity)) {
                            throw new ManagedMachineControllerError('enrollment_attendance_required');
                        }
                        openedRequiresEnrollmentRead = machine.enrollmentIdentity?.kind === 'dedicatedDaemonUser';
                        const opaqueMachine = hydrator.structural(machine);
                        admittedExecutionOptions = isManagedOpaquePresetMachineV1(opaqueMachine)
                            ? withManagedOpaquePresetReview(options, { machine, opaqueMachine,
                                parent: { actionId: action, input: acquisition },
                                requestId: options.context?.actionRequestId ?? options.requestId })
                            : options;
                        return machine;
                    },
                    onAccepted: machine => {
                        const accepted: ManagedAcceptedV1 = { managedId: machine.id, operation: { operationId } };
                        options.context?.operationOwnerUpdate?.update({ domainRef: { kind: 'managedMachine', id: machine.id } });
                        options.context?.operationAcceptance?.accept(accepted);
                    },
                    run: machine => reconcileOnce({ input, options: admittedExecutionOptions, client, machine, action, hydrator }),
                });
                const accepted: ManagedAcceptedV1 = { managedId: admission.machine.id, operation: { operationId } };
                if (options.acquisitionMode === 'resource-bound') return accepted;
                let enrolled = admission.machine.machineSetup || hasCreationContinuation || openedRequiresEnrollmentRead
                    ? await client.row('current', client.correlation(admission.machine)) : admission.machine;
                client.assertConnection(enrolled);
                if (enrolled.machineSetup && !['succeeded', 'skipped'].includes(enrolled.machineSetup.state)) {
                    if (!enrolled.enrolledMachineId || !options.runEnvironmentSetup) throw new ManagedMachineControllerError('admission_unavailable');
                    const joined = enrolled;
                    try {
                        enrolled = hydrator.normalize(await options.runEnvironmentSetup({ machine: joined,
                            isCurrent: async () => !options.signal?.aborted }));
                    }
                    catch (error) {
                        if (!hasCreationContinuation || options.signal?.aborted) throw error;
                        const current = await client.readCurrent(joined);
                        if (!current) throw new ManagedMachineControllerError('intent_changed');
                        enrolled = current;
                    }
                    client.assertConnection(enrolled);
                    if (!enrolled.machineSetup || !['succeeded', 'skipped'].includes(enrolled.machineSetup.state)) {
                        if (!hasCreationContinuation || !options.subscribeEnvironmentSetupChanges) throw new ManagedMachineControllerError('machine_setup_setup_failed');
                        options.context?.operationProgress?.update({ phase: 'machineSetup', label: 'Waiting for environment setup recovery' });
                        enrolled = await readAfterAccountChanges(options, async () => {
                            const current = await client.readCurrent(joined);
                            if (!current) throw new ManagedMachineControllerError('intent_changed');
                            return current.machineSetup && ['succeeded', 'skipped'].includes(current.machineSetup.state) ? current : undefined;
                        });
                    }
                    if (runCreationContinuation) {
                        // Environment Setup can change enrollment while awaiting its effects.
                        enrolled = await client.row('current', client.correlation(admission.machine));
                        client.assertConnection(enrolled);
                    }
                }
                if (runCreationContinuation) {
                    if (!enrolled.enrolledMachineId) throw new ManagedMachineControllerError('enrollment_retired');
                    await runCreationContinuation({ machine: enrolled,
                        projectFiles: hydrator.readPresetDefinition(enrolled)?.projectFiles });
                }
                return accepted;
            }
            if (action === 'machines.managed.bootstrap.retry' || action === 'machines.managed.inspect') {
                const request = action === 'machines.managed.bootstrap.retry'
                    ? ManagedMachineActionInputSchemasV1['machines.managed.bootstrap.retry'].parse(parsed)
                    : null;
                const inspection = request ? null : ManagedMachineActionInputSchemasV1['machines.managed.inspect'].parse(parsed);
                const inspected = request ? null : options.policyMachine ?? unwrapManagedMachineReadV1(await client.post(managedMachineActionEndpointPathV1('machines.managed.get'),
                    { homeId: inspection!.homeId, managedId: inspection!.managedId }, ManagedGetOutputV1Schema));
                if (inspected) client.assertConnection(inspected);
                const retainedContext = await client.post('/v1/machines/managed/controller/context', {
                    homeId: request?.homeId ?? inspected!.homeId, managedId: request?.managedId ?? inspected!.id,
                    expectedIntentRevision: request?.expectedIntentRevision ?? inspected!.intentRevision, controller: input.controller,
                }, ManagedControllerContextOutputV1Schema);
                const retained = await normalizeManagedPresetCarrier(retainedContext, hydrator, options.signal);
                client.assertConnection(retained.machine);
                const recoveryBaseOptions = { ...options, requestId: retained.requestId,
                    ...(options.policyPurpose ? { policyMachine: retained.machine } : {}) };
                const opaqueMachine = hydrator.structural(retained.machine);
                // The daemon looks after the computer by itself here: no person's Action whose review the look could carry.
                const recoveryOptions = isManagedOpaquePresetMachineV1(opaqueMachine) && !options.policyPurpose
                    ? withManagedOpaquePresetReview(recoveryBaseOptions, { machine: retained.machine, opaqueMachine,
                        // Custody binds to the signed root this Inspect or retry runs
                        // under; Home's retained row request stays the currentness key.
                        parent: { actionId: action, input: request ?? inspection! }, requestId: options.requestId,
                    }) : recoveryBaseOptions;
                const recoveryClient = createManagedMachineControllerClient(input, recoveryOptions, action, hydrator);
                if (action === 'machines.managed.bootstrap.retry') {
                    if (retained.machine.workspaceAttachment) throw new ManagedMachineControllerError('enrollment_retired');
                    const operationId = options.context?.operationAcceptance?.operationId;
                    if (!operationId) throw new ManagedMachineControllerError('admission_unavailable');
                    const accepted: ManagedAcceptedV1 = { managedId: retained.machine.id, operation: { operationId } };
                    options.context?.operationOwnerUpdate?.update({ domainRef: { kind: 'managedMachine', id: retained.machine.id } });
                    options.context?.operationAcceptance?.accept(accepted);
                    await reconcileOnce({ input, options: recoveryOptions, client: recoveryClient, machine: retained.machine, action, hydrator,
                        ...(request?.signInAgain ? { signInAgain: true as const } : {}),
                        guestCli: readExternalActionManagedRetryGuestCliV1(options.context?.externalActionExecutionAuthorization?.binding) });
                    return accepted;
                }
                // The controller's reconnect already observes power. An outstanding Stop
                // consumes that observation through the same intent report as Check now.
                const submitted = retained.machine.submittedNativeEffect;
                let observedMachine = retained.machine;
                let result: Record<string, unknown> | undefined;
                try {
                    const reconciled = submitted && (!options.policyPurpose || submitted.intent === 'stop')
                        ? { machine: await reconcileManagedIntent({ input, options: recoveryOptions, client: recoveryClient, machine: retained.machine, action }) }
                        : await reconcileManagedMachine({ input, options: recoveryOptions, client: recoveryClient, machine: retained.machine, action, hydrator });
                    if (reconciled === null) return null;
                    if (typeof reconciled !== 'object' || Array.isArray(reconciled) || !('machine' in reconciled)) {
                        throw new ManagedMachineControllerError('invalid_request');
                    }
                    result = reconciled;
                    const localMachine = ManagedMachineFullV1Schema.safeParse(reconciled.machine);
                    if (!localMachine.success) throw new ManagedMachineControllerError('invalid_request');
                    observedMachine = localMachine.data;
                } finally {
                    // A refused Inspect can still classify the opened row. The
                    // retention effect has its own Home admission.
                    if (observedMachine.retention.kind === 'until-delete' && !options.signal?.aborted) {
                        options.recordRenewalEligibility?.(canScheduleNativeLifetimeRenewal(observedMachine));
                    }
                }
                const output = ManagedMachineActionOutputSchemasV1['machines.managed.inspect'].parse({ ...result,
                    machine: hydrator.structural(observedMachine) });
                const requester = options.context?.externalActionExecutionAuthorization?.binding.accountId;
                if (inspection?.includeGuestDiagnostics) {
                    const machine = observedMachine;
                    const provisioner = resolveRetainedMachineProvisioner(input.runtimeRegistry.contributes.machineProvisioners, machine.launch)?.definition;
                    output.guestDiagnostics = await readManagedGuestDiagnostics({ machine,
                        requesterAccountId: requester ?? readAccountIdFromToken(input.credentials.token) ?? undefined,
                        requestId: retained.requestId,
                        transport: provisioner?.bootstrapTransport,
                        signal: options.signal,
                        native: { exec: request => {
                            const native = createManagedNativeInvocation({ input, options: recoveryOptions, client: recoveryClient,
                                machine, action, includeGuestDiagnostics: true }, () => machine);
                            return createManagedNativeBootstrapIO({ resource: machine.resource! }, native.invoke).exec(request);
                        } },
                    });
                }
                // Reconciliation keeps its private custodian snapshot. Only the
                // public Action result crosses back to an exact creator.
                return projectNativeJsonValueForTransport(requester && requester !== output.machine.custodianAccountId
                    ? { ...output, machine: redactManagedMachineCredentialReferences(output.machine) } : output);
            }
            if (action in ManagedMachineActionOutputSchemasV1) {
                const output = ManagedMachineActionOutputSchemasV1[action as keyof typeof ManagedMachineActionOutputSchemasV1];
                return projectNativeJsonValueForTransport(await client.post<ManagedMachineActionOutputV1<keyof typeof ManagedMachineActionOutputSchemasV1>>(
                    managedMachineActionEndpointPathV1(action), parsed, output,
                ));
            }
            throw new ManagedMachineControllerError('invalid_request');
        },
    };
}
