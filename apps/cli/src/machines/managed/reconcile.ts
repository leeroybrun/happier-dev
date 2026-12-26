import { TerminalApprovalSuccessSchema } from '@happier-dev/protocol/auth/terminalApproval';
import { readInputPath } from '@happier-dev/protocol/inputs/inputPredicates';
import { resolveRetainedMachineProvisioner } from '@happier-dev/cli-common/machines/managed/provisioners';
import { createExternalActionRequesterServerRequestHeaders } from '@/api/externalActionExecutionAuthorization';
import { projectManagedMachineRolePurposeBindingsV1, readManagedMachineRoleCredentialConfigurationsV1,
    readManagedOpaquePresetAcquireEffectDigestV1 } from '@happier-dev/cli-common/machines/managed';
import { captureManagedMachineRoleCredentialConfigurationsV1, type ManagedNativeInvocationIO } from '@happier-dev/cli-common/machines/managed/reconcile';
import type { ConnectedAccountInvocationPurposeBinding } from '@happier-dev/cli-common/connectedAccounts';
import { generateKeyPair, randomBytes, randomUUID } from 'node:crypto';
import { readManagedGuestHomeWarning, resolveManagedGuestHome } from './homeQualification';
import { join } from 'node:path';
import { reconcileManagedMachine as reconcileManagedMachineShared, reconcileManagedAcquisitionIdentity as reconcileManagedAcquisitionIdentityShared,
    createManagedBootstrapSshCredential, readManagedBootstrapCredential, bindManagedMachineRoleCredentials,
    createManagedOpaquePresetReviewedChildPortV1, buildManagedBootstrapInput, type ManagedReconciliationEnrollment, type ManagedBootstrapRegistration, type ManagedBootstrapRegistrationSource } from '@happier-dev/cli-common/machines/managed';
import tweetnacl from 'tweetnacl';
import { sameAccountEncryptionIdentity } from '@happier-dev/sync-client';
import { SharedSavedSecretCreateInputV1Schema } from '@happier-dev/protocol/account/settings/savedSecretResourceActionsV1';
import { sealSavedSecretResourceStoredContentV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';
import { createAccountScopedCryptoMaterialSnapshotV1, resolveAccountContentSecretKey } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import type { ActionExecutorContext, JsonValue } from '@happier-dev/protocol';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { resolveHostStampedAuthority } from '@happier-dev/protocol/actions/invocationAuthority';
import type { ActionOperationProgressV1, ManagedMachineBootstrapPromptV1 } from '@happier-dev/protocol/actions/operations/v1';
import type { ManagedMachineFullV1, ManagedMachineV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { readManagedMachineRequesterEnrollmentAccountIdV1 } from '@happier-dev/protocol/machines/managed/enrollmentIdentityV1';
import type { DevcontainerRebuildIntentV1 } from '@happier-dev/protocol/machines/managed/managedIntentV1';
import type { ManagedMachineActionIdV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import {
    deriveManagedRestrictedMachineIdV1,
    ManagedRestrictedEnrollmentContextV1Schema,
    ManagedRestrictedEnrollmentCredentialV1Schema,
    type ManagedRestrictedEnrollmentRegistrationV1,
    type ManagedHostedPlainEnrollmentRegistrationV1,
} from '@happier-dev/protocol/machines/enrollmentV1';
import { admitCliReportedAccountMode } from '@/api/client/accountModeAdmission';
import { MANAGED_ACQUIRE_ACTION_ID_V1, MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1, MANAGED_EXEC_ACTION_ID_V1, MANAGED_INSPECT_ACTION_ID_V1, MANAGED_RESIZE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { digestManagedControllerPresetContentV1, ManagedMachineSignInOccurrenceReportResultV1Schema, type ManagedMachineSignInOccurrenceReportV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { MANAGED_PREPARED_INPUT_UNAVAILABLE_V1, type AcquireResultV1 } from '@happier-dev/protocol/machines/managed/providerFactsV1';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { pluginJsonValuesEqual } from '@happier-dev/protocol/plugins/contributions/jsonSchemaValues';
import { PluginJsonValueV2Schema } from '@happier-dev/protocol/plugins/contributions/jsonSchema';
import type { AdmittedManagedProviderOperationExecutionRequest } from '@/plugins/runtime/invocation/actions/executeContributedAction';
import { projectContributedActionFailure } from '@/plugins/runtime/invocation/actions/contributedActionFailure';
import type { ManagedNativeCredentialInvocationBinding, PluginExternalActionContext } from '@/plugins/runtime/invocation/services/types';
import { createPrivateBearerCredential } from '@/daemon/privateBearerFile';
import { isMachineProvisionerWorkspaceAttachmentV1, readMachineProvisionerAgentNativeSandboxSupportV1, type MachineProvisionerContributionV1 } from '@happier-dev/protocol/plugins/contributions/machineProvisioners';
import { projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { createManagedNativeObservationWait } from './nativeObservationWait';
import { ManagedMachineControllerError, ManagedMachineNativeEffectGuardRefusal, readManagedNativeFailureDetails } from './controllerErrors';
import type { ManagedMachineAcquisitionDriverInput, ManagedMachineControllerClient, ManagedMachineExecutionOptions } from './acquire';
import { sshPublicKey } from './bootstrapSshPublicKey';
import { isRetryableHomeOperationError, type HomeOperationRetry } from '@/api/client/retryHomeOperation';
import { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { initializeManagedMachineEnrollmentPolicies } from './enrollmentPolicy';
import { readManagedOpaquePresetReview } from './presetHydration';
import type { ManagedPresetHydrator } from './presetHydration';
import { readManagedMachinePresetPreparationPreferenceV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetPreparationV1';
import { readManagedMachinePresetPreparationV1, resolveManagedMachinePresetPreparationV1,
    type ManagedMachinePresetPreparationDecisionV1 } from '@happier-dev/cli-common/machines/managed';
import type { ManagedMachinePresetPreparationBindingV1 } from '@happier-dev/protocol/machines/managed/managedMachinePresetPreparationV1';
import { resolveManagedGuestCliBuildIdentity, SystemTaskExecutionError } from '@happier-dev/cli-common/systemTasks/nativeRemoteSshBootstrap';
import { readManagedGuestCliLocalBuildPayloadMetadata } from '@happier-dev/cli-common/systemTasks/kinds/remoteFirstPartyPayloadInstaller';
import { fetchWithConfiguredHomeTransport } from '@/utils/proxy/resolveHomeTransportForUrl';
import { readMachineProvisionerActionRolesV1,
    readMachineProvisionerPreparedLaunchV1, readMachineProvisionerSessionPlacementV1, readManagedLifecycleProvisionerRolesV1,
    type MachineProvisionerRoleV1 } from '@happier-dev/protocol/plugins/contributions/machineProvisioners';
import { buildManagedConfigurationFactsV1 } from '@happier-dev/protocol/machines/managed/managedConfigurationV1';
import { createPluginJsonSchemaZodValueAdapter } from '@happier-dev/protocol/plugins/actions/json-schema-validation';
import { rebuildManagedPresetAtFirstUse, scheduleManagedPresetPreparationAtFirstUse } from './presetPreparationRebuild';
import { selectManagedPresetPreparationCliDelivery } from './presetPreparationCli';
import { logger } from '@/ui/logger';

export type WorkspaceTrustTask = Readonly<{ id: string; taskKind: 'remote.ssh.bootstrapMachine.v1' }>;

export type ManagedMachineReconciliationInput = Readonly<{
    input: ManagedMachineAcquisitionDriverInput;
    options: ManagedMachineExecutionOptions;
    client: ManagedMachineControllerClient;
    machine: ManagedMachineFullV1;
    action: ManagedMachineActionIdV1;
    includeGuestDiagnostics?: true;
    bootstrapRegistration?: ManagedBootstrapRegistration;
    /** Home-issued snapshot from this explicit Retry root's verified admission. */
    guestCli?: import('@happier-dev/protocol/features').GuestCliIdentityV1;
    /** The member asked in person that this enrolled computer replaces its restricted sign-in. */
    signInAgain?: true;
    rebuild?: DevcontainerRebuildIntentV1;
    hydrator?: ManagedPresetHydrator;
    credentialConfigurations?: ManagedMachinePresetPreparationBindingV1['credentialConfigurations'];
    onWorkspaceTrustQuestion?(task: WorkspaceTrustTask): void;
}>;

/**
 * The authority of an already-admitted Session spawn over its own placement
 * target (P03 container Sessions). It is one more authority source of this
 * owner, not a second invocation path: it admits transport preparation and the
 * Session holder's channel roles (`bootstrap`, `exec`, `putFile`, `stream`) on a row this
 * controller controls, and ends with the Session: `lifetime` aborts on Stop,
 * exit or untrack and aborts every invocation still running under it.
 * Requester access to the row is decided by the Session spawn admission
 * before it constructs this authority.
 */
export type ManagedSessionTargetAuthority = Readonly<{
    sessionId: string;
    /** The tracked Session's lifetime; its abort ends the authority and every running channel. */
    lifetime: AbortSignal;
}>;
/** An Account graph relationship already admitted by the sync lifecycle owner. */
export type ManagedWorkspaceSyncTargetAuthority = Readonly<{
    relationshipId: string;
    lifetime: AbortSignal;
}>;
const MANAGED_TARGET_ROLES: ReadonlySet<string> = new Set(['bootstrap', 'exec', 'putFile', 'stream']);

/**
 * The retained-row check shared by admitted Session, Project and Account Sync targets:
 * every call: controlled by this controller and installation, in this Home,
 * bound to a resource and not being deleted. The guest each channel reaches is
 * the row's own resource, so a rebuild (new resource) ends the authority too.
 */
function managedTargetRow(row: ManagedMachineV1, input: Readonly<{ homeId: string; controller: Readonly<{ machineId: string; installationId: string }> }>) {
    const admitted = row.controller?.machineId === input.controller.machineId && row.controller.installationId === input.controller.installationId
        && row.homeId === input.homeId && row.allocation === 'bound' && row.desired !== 'delete' && row.archivedAt === undefined;
    return admitted && row.resource ? row.resource.value : undefined;
}

type ManagedNativeInvocationInput = ManagedMachineReconciliationInput | (Omit<ManagedMachineReconciliationInput, 'action' | 'client'> & Readonly<{
    action: 'deployments.backups.restore';
}>) | (Omit<ManagedMachineReconciliationInput, 'action' | 'client'> & Readonly<{
    action: 'session.spawn_new';
    sessionTarget: ManagedSessionTargetAuthority;
}>) | (Omit<ManagedMachineReconciliationInput, 'action' | 'client'> & Readonly<{
    action: 'workspace.sync.relationship.create';
    workspaceSyncTarget: ManagedWorkspaceSyncTargetAuthority;
}>) | (Omit<ManagedMachineReconciliationInput, 'action' | 'client'> & Readonly<{
    action: 'projects.open';
    projectWorkspaceTarget: Readonly<{ lifetime: AbortSignal }>;
}>) | (Omit<ManagedMachineReconciliationInput, 'action' | 'client'> & Readonly<{
    action: typeof MANAGED_EXEC_ACTION_ID_V1;
    execTarget: Readonly<{ lifetime: AbortSignal }>;
}>);

export async function resolveManagedRoleCredentialAuthorizations(input: ManagedMachineAcquisitionDriverInput, provider: ManagedMachineFullV1['launch']['provider'], localId: string,
    credentials: ManagedMachineFullV1['launch']['credentials'], qualification?: Readonly<{ descriptor: MachineProvisionerContributionV1; launch: unknown }>) {
    const { resolveRegistryConnectedAccountActionPurposeAuthorizations } = await import('@/daemon/connectedServices/purposeBindings/deriveRegistryConnectedAccountPurposeAuthorizations');
    const declarations = resolveRegistryConnectedAccountActionPurposeAuthorizations({
        registry: input.runtimeRegistry.contributes,
        qualifiedActionId: buildQualifiedPluginContributionKey({ pluginId: provider.pluginId, localId }),
        resolveOptionalAccess: input.runtimeRegistry.resolveOptionalAccess,
    });
    if (!declarations) throw new ManagedMachineControllerError('provider_unavailable');
    return bindManagedMachineRoleCredentials({ authorizations: declarations, provider, credentials, qualification });
}

/** Controller placement and a portable role's execution realm are independent. */
export async function resolveManagedRoleRuntime(input: ManagedMachineAcquisitionDriverInput, pluginId: string, localId: string): Promise<ManagedMachineAcquisitionDriverInput> {
    const action = input.runtimeRegistry.contributes.actionsById?.get(buildQualifiedPluginContributionKey({ pluginId, localId }));
    if (action?.admittedTarget?.declaration.execution.target !== 'account' || input.runtimeRegistry.executionRealm === 'account') return input;
    if (!input.resolveAccountRuntime) throw new ManagedMachineControllerError('provider_unavailable');
    return { ...input, ...await input.resolveAccountRuntime() };
}

type BootstrapCredentialCustody = Readonly<{
    input: Pick<ManagedMachineAcquisitionDriverInput, 'credentials' | 'token' | 'serverUrl'>
        & Readonly<{ runtimeRegistry?: Pick<ManagedMachineAcquisitionDriverInput['runtimeRegistry'], 'secretSources'> }>;
    options: Pick<ManagedMachineExecutionOptions, 'context' | 'signal' | 'requestId'>;
}>;

function assertBootstrapCredentialAccount(params: BootstrapCredentialCustody, machine: ManagedMachineFullV1): void {
    // The server owns custody authorization. This only binds the local
    // Account's material to that already verified controller custodian.
    if (params.input.credentials.token !== params.input.token
        || readAccountIdFromToken(params.input.credentials.token) !== machine.custodianAccountId) {
        throw new ManagedMachineControllerError('credential_unavailable');
    }
}

type BootstrapCredentialValue = Readonly<{
    value: string; guestHostPrivateKey?: string; guestHostPublicKey?: string; revision?: number;
}>;
type BootstrapCredentialOperation = Readonly<{
    read(machine: ManagedMachineFullV1, expectedRevision?: number): Promise<BootstrapCredentialValue>;
    retain(credential: BootstrapCredentialValue): void;
}>;

async function prepareBootstrapCredential(params: ManagedMachineReconciliationInput, machine: ManagedMachineFullV1,
    kind: 'ssh' | 'native-token', operation: BootstrapCredentialOperation): Promise<Readonly<{ machine: ManagedMachineFullV1; publicKey?: string; guestHostPublicKey?: string; credentialRevision?: number }>> {
    assertBootstrapCredentialAccount(params, machine);
    const { fetchAccountEncryptionCurrentness } = await import('@/api/client/connectedServiceCredentialApi');
    if (!machine.bootstrapCredentialRef) {
        params.options.signal?.throwIfAborted();
        const currentness = await fetchAccountEncryptionCurrentness({ token: params.input.token, serverBaseUrl: params.input.serverUrl, signal: params.options.signal });
        const stored = params.input.credentials;
        if (currentness.mode === 'plain' ? stored.encryption !== null : stored.encryption === null) {
            throw new ManagedMachineControllerError('credential_unavailable');
        }
        {
            const { resolveCliAccountContentStorageForIdentity } = await import('@/api/client/accountKvJsonTransport');
            await resolveCliAccountContentStorageForIdentity({
                currentness, credentials: stored, signal: params.options.signal,
            }).catch(() => { throw new ManagedMachineControllerError('credential_unavailable'); });
        }
        const bootstrapCredential = kind === 'native-token' ? createPrivateBearerCredential() : await new Promise<string>((resolve, reject) => {
            generateKeyPair('rsa', { modulusLength: 3072,
                publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
            }, (error, _publicKey, privateKey) => error ? reject(error) : resolve(privateKey));
        });
        const value = kind === 'ssh' ? createManagedBootstrapSshCredential({ bootstrapPrivateKey: bootstrapCredential, randomBytes }) : bootstrapCredential;
        const resourceId = randomUUID();
        const content = { v: 1 as const, name: 'Managed machine bootstrap', kind: 'other' as const, value };
        let credential: ReturnType<typeof SharedSavedSecretCreateInputV1Schema.parse>;
        {
            const { prepareSavedSecretResourceCreateForOperation } = await import('@/settings/secrets/hydrateSavedSecretCatalog');
            credential = await prepareSavedSecretResourceCreateForOperation({
                credentials: stored, accountId: machine.custodianAccountId, accountMode: currentness.mode,
                serverHttpBaseUrl: params.input.serverUrl, signal: params.options.signal, randomBytes,
                resourceId, displayName: content.name, kind: content.kind, content,
            });
        }
        // The server invokes the canonical SavedSecret mutation and records
        // its reference atomically. A retry may return the incumbent credential.
        machine = await params.client.row('create-bootstrap-credential', { ...params.client.correlation(machine), credential });
        // A replay can return the incumbent key. Only retain the material
        // whose resource this mutation actually selected.
        if (machine.bootstrapCredentialRef?.resourceId === resourceId) {
            const generated = readManagedBootstrapCredential(value);
            operation.retain({ value: generated.bootstrapPrivateKey,
                ...(generated.guestHostPrivateKey === undefined ? {} : { guestHostPrivateKey: generated.guestHostPrivateKey }),
                ...(generated.guestHostPublicKey === undefined ? {} : { guestHostPublicKey: generated.guestHostPublicKey }) });
        }
    }
    const credential = await operation.read(machine);
    return { machine, ...(kind === 'ssh' ? { publicKey: sshPublicKey(credential.value),
        ...(credential.guestHostPublicKey === undefined ? {} : { guestHostPublicKey: credential.guestHostPublicKey }) } : {}),
        credentialRevision: credential.revision };
}

export async function readBootstrapCredentialValue(params: BootstrapCredentialCustody, machine: ManagedMachineFullV1,
    expectedRevision?: number): Promise<Readonly<{ value: string; guestHostPrivateKey?: string; guestHostPublicKey?: string; revision: number }>> {
    assertBootstrapCredentialAccount(params, machine);
    if (!machine.bootstrapCredentialRef) throw new ManagedMachineControllerError('credential_unavailable');
    const [{ withExactSavedSecretResourceForOperation }, { runWithServerHttpBaseUrl }, {
        readObservedAccountEncryptionCurrentnessWitness, peekObservedAccountEncryptionCurrentness,
    }, { fetchAccountEncryptionCurrentness }] = await Promise.all([
        import('@/settings/secrets/savedSecretCatalogRead'), import('@/api/client/serverHttpBaseUrl'),
        import('@/api/client/accountEncryptionCurrentnessObservation'), import('@/api/client/connectedServiceCredentialApi'),
    ]);
    const { credentials, serverUrl } = params.input;
    const { signal } = params.options;
    const scope = { token: credentials.token, serverBaseUrl: serverUrl, signal };
    const observed = readObservedAccountEncryptionCurrentnessWitness(scope);
    const admitted = await (observed ?? fetchAccountEncryptionCurrentness({ ...scope, credentials }));
    {
        const { resolveCliAccountContentStorageForIdentity } = await import('@/api/client/accountKvJsonTransport');
        await resolveCliAccountContentStorageForIdentity({ currentness: admitted, credentials, signal })
            .catch(() => { throw new ManagedMachineControllerError('credential_unavailable'); });
    }
    const resourceId = machine.bootstrapCredentialRef.resourceId;
    return runWithServerHttpBaseUrl(serverUrl, () => withExactSavedSecretResourceForOperation({
        credentials, serverHttpBaseUrl: serverUrl, signal, resourceId, expectedRevision,
        machineAdmission: readRequesterAccountActionContext(params.options.context?.externalActionExecutionAuthorization)
            ?.savedSecretOperationContext.machineAdmission,
        secretSources: params.input.runtimeRegistry?.secretSources,
        isCurrent: () => {
            if (signal?.aborted) return false;
            // The exact material request authorizes the finite read. A live holder can
            // also withdraw local key custody while the request is in flight.
            if (!observed) return true;
            const current = peekObservedAccountEncryptionCurrentness(scope);
            return current !== null && sameAccountEncryptionIdentity(current, admitted);
        },
    }, ({ value, revision }) => {
        const credential = readManagedBootstrapCredential(value);
        return { value: credential.bootstrapPrivateKey, revision,
            ...(credential.guestHostPrivateKey === undefined ? {} : { guestHostPrivateKey: credential.guestHostPrivateKey }),
            ...(credential.guestHostPublicKey === undefined ? {} : { guestHostPublicKey: credential.guestHostPublicKey }) };
    }));
}

export async function materializeBootstrapCredential(params: Readonly<{
    occurrenceId: string; operationId: string; signal?: AbortSignal;
}>, machine: ManagedMachineFullV1, credential: BootstrapCredentialValue) {
    params.signal?.throwIfAborted();
    const provider = machine.launch.provider;
    const [{ createManagedServiceCredentialFileOwner }, { resolvePluginStorePaths }] = await Promise.all([
        import('@/plugins/runtime/invocation/services/managedServiceCredentialFileOwner'), import('@/plugins/store/paths'),
    ]);
    const owner = createManagedServiceCredentialFileOwner({ rootDir: join(resolvePluginStorePaths().secretsDir, 'managed-services') });
    const cleanups: Array<{ dispose(): void | Promise<void> }> = [];
    const lease = await owner.materialize({
        scope: { occurrenceId: params.occurrenceId, pluginId: provider.pluginId, contributionQualifiedId: buildQualifiedPluginContributionKey(provider),
            operationId: params.operationId },
        files: { bootstrap: new TextEncoder().encode(credential.value) },
        retainCleanup: (cleanup) => { cleanups.push(cleanup); },
    });
    const path = lease.pathsByFileId.bootstrap;
    if (!path) { await lease.dispose(); throw new ManagedMachineControllerError('credential_unavailable'); }
    return { path, guestHostPublicKey: credential.guestHostPublicKey,
        dispose: async () => { for (const cleanup of cleanups) await cleanup.dispose(); } };
}

/** Acquisition and retained-resource control share the same private native custody. */
export function createManagedNativeInvocation<NativePolicyAdmission extends true | undefined = undefined>(params: ManagedNativeInvocationInput & Readonly<{
    /** The signed current-set census already admitted this row-free replacement. */
    nativePolicyAdmission?: NativePolicyAdmission;
}>, readMachine: () => ManagedMachineFullV1,
    readBootstrapCredentialRevision?: () => number | undefined) {
    const machine = readMachine();
    // Native placement keeps the leased controller registry as its role authority;
    // reviewed facts neither select roles nor require Account catalog membership.
    const retainedProvisioner = resolveRetainedMachineProvisioner(params.input.runtimeRegistry.contributes.machineProvisioners, machine.launch);
    if (!retainedProvisioner) throw new ManagedMachineControllerError('provider_unavailable');
    const contribution = retainedProvisioner;
    const attachmentCredential = contribution.definition.workspaceAttachment?.bootstrapCredential;
    const remoteHostWorkspace = attachmentCredential?.kind === 'remote-host-ssh'
        && isMachineProvisionerWorkspaceAttachmentV1(contribution.definition, machine.launch.choices)
        ? attachmentCredential : undefined;
    const bootstrapCredentialKind = contribution.definition.bootstrapCredential?.kind
        ?? (contribution.definition.bootstrapTransport ? undefined : 'ssh');
    let retainedBootstrapCredential: Promise<BootstrapCredentialValue> | undefined;
    // One finite reconciliation owns the key, including native roles and SSH
    // enrollment. A later operation creates a new owner and reads storage once.
    const bootstrapCredential: BootstrapCredentialOperation = {
        read: (current, expectedRevision) => retainedBootstrapCredential ??= readBootstrapCredentialValue(params, current, expectedRevision),
        retain: credential => { retainedBootstrapCredential = Promise.resolve(credential); },
    };
    const selectedOccurrenceId = params.input.runtimeRegistry.readPluginOccurrenceId?.(contribution.pluginId);
    if (!selectedOccurrenceId) throw new ManagedMachineControllerError('provider_unavailable');
    const occurrenceId = selectedOccurrenceId;
    const target = params.input.homeTarget;
    if (target.homeServerIdentityId !== params.input.homeId) throw new ManagedMachineControllerError('admission_unavailable');
    const admittedRestore = params.action === 'deployments.backups.restore'
        && params.options.context?.operationAcceptance?.actionId === params.action;
    const targetAuthority = params.action === 'session.spawn_new' && 'sessionTarget' in params ? params.sessionTarget
        : params.action === 'workspace.sync.relationship.create' && 'workspaceSyncTarget' in params ? params.workspaceSyncTarget
        : params.action === 'projects.open' && 'projectWorkspaceTarget' in params ? params.projectWorkspaceTarget
        : params.action === MANAGED_EXEC_ACTION_ID_V1 && 'execTarget' in params ? params.execTarget : undefined;
    // Admitted lifetimes use the same controller-owned resource and channel authority.
    if (targetAuthority && managedTargetRow(machine, params.input) === undefined) throw new ManagedMachineControllerError('admission_unavailable');
    const assertManagedTargetCurrent = (requested: unknown) => {
        if (!targetAuthority) throw new ManagedMachineControllerError('admission_unavailable');
        if (targetAuthority.lifetime.aborted) throw new ManagedMachineControllerError('intent_changed');
        const ownResource = managedTargetRow(readMachine(), params.input);
        if (ownResource === undefined || requested === undefined || !pluginJsonValuesEqual(requested, ownResource)) {
            throw new ManagedMachineControllerError('admission_unavailable');
        }
    };
    if (params.action !== 'machines.managed.inspect' && (!target.descriptor
        || !params.nativePolicyAdmission && !admittedRestore && !targetAuthority && !params.options.context?.operationOwnerUpdate)) {
        throw new ManagedMachineControllerError('admission_unavailable');
    }
    // Held channels and finite effects share the admitted lifetime, with one provider operation per call.
    let targetInvocations = 0;
    async function roleCredentialAuthorization(localId: string, input = params.input) {
        const launch = readMachine().launch;
        return resolveManagedRoleCredentialAuthorizations(input, launch.provider, localId, launch.credentials,
            { descriptor: contribution.definition, launch: launch.choices });
    }
    const inspectionRoles = params.action === MANAGED_INSPECT_ACTION_ID_V1
        ? readManagedLifecycleProvisionerRolesV1(params.action,
            params.includeGuestDiagnostics ? { includeLocalGuestDiagnostics: true } : undefined) : undefined;
    async function invoke(role: MachineProvisionerRoleV1, body: unknown,
        io?: ManagedNativeInvocationIO & Readonly<{ managedNativeCredentials?: ManagedNativeCredentialInvocationBinding }>,
        custodyScope?: 'delete-guest',
    ): Promise<JsonValue | null> {
        let dispatched = false;
        try {
            if (params.action === MANAGED_INSPECT_ACTION_ID_V1 && !inspectionRoles?.includes(role)) {
                throw new ManagedMachineControllerError('native_intent_unsupported');
            }
            if (targetAuthority) {
                // Transport preparation and holder channels only; bootstrap returns a carrier, never enrolls.
                const startsProcess = role === 'exec' && typeof body === 'object' && body !== null && 'processConfig' in body;
                if ((params.action === MANAGED_EXEC_ACTION_ID_V1 ? role !== 'exec' : !MANAGED_TARGET_ROLES.has(role)) || startsProcess) throw new ManagedMachineControllerError('native_intent_unsupported');
                // The body names the guest; it must be this row's own resource (every provider resolves the guest from it).
                const requested = typeof body === 'object' && body !== null && !Array.isArray(body) && 'resource' in body ? body.resource : undefined;
                assertManagedTargetCurrent(requested);
                // Channel roles never power a stopped target on: its power stays with the reconciler's desired state.
                // (`stream` has no wake input: its providers never wake, e.g. Coder `--disable-autostart`.)
                if (role === 'exec' || role === 'putFile') body = { ...(body as Record<string, unknown>), allowWake: false };
            }
            const machine = readMachine();
            const { executeContributedAction } = await import('@/plugins/runtime/invocation/actions/executeContributedAction');
            const localId = readMachineProvisionerActionRolesV1(contribution.definition).find(binding => binding.role === role)?.action;
            if (!localId) throw new ManagedMachineControllerError('provider_unavailable');
            const input = await resolveManagedRoleRuntime(params.input, contribution.pluginId, localId);
            const occurrenceId = input.runtimeRegistry.readPluginOccurrenceId?.(contribution.pluginId);
            if (!occurrenceId) throw new ManagedMachineControllerError('provider_unavailable');
            const actionId = buildQualifiedPluginContributionKey({ pluginId: contribution.pluginId, localId });
            const requestedSignal = io?.signal ?? params.options.signal;
            // The admitting Session or Account relationship owns cancellation, without repeated admission.
            const invocationSignal = targetAuthority
                ? requestedSignal ? AbortSignal.any([requestedSignal, targetAuthority.lifetime]) : targetAuthority.lifetime
                : requestedSignal;
            if (invocationSignal?.aborted) throw new ManagedMachineControllerError('intent_changed');
            const stdoutDecoder = new TextDecoder();
            // Home admitted this finite operation. Local cancellation owns its
            // remaining lifetime; credential acquisition still checks its own custody.
            let rowCurrent = true;
            const authorizations = await roleCredentialAuthorization(localId, input);
            const signal = invocationSignal ?? new AbortController().signal;
            const declaration = input.runtimeRegistry.contributes.actionsById?.get(actionId);
            const requestId = params.options.context?.externalActionExecutionAuthorization?.binding.requestId ?? params.options.requestId;
            const binding: ConnectedAccountInvocationPurposeBinding = {
                identity: { pluginId: contribution.pluginId, localId },
                operationId: targetAuthority ? `${params.options.requestId}:${++targetInvocations}`
                    : custodyScope ? `${requestId}:${custodyScope}` : requestId,
                purposes: authorizations.map(authorization => authorization.purpose),
                purposeBindings: projectManagedMachineRolePurposeBindingsV1(authorizations),
                ...(declaration?.pluginVersion ? { actionOperation: { pluginVersion: declaration.pluginVersion, signal,
                    resolveRequestHeaders: createExternalActionRequesterServerRequestHeaders(params.options.context) } } : {}),
                isCurrent: () => rowCurrent && !signal.aborted,
                managedOperation: { role,
                    credentialConfigurations: params.credentialConfigurations ?? readManagedMachineRoleCredentialConfigurationsV1(authorizations),
                    isCurrent: (currentRole) => currentRole === role && rowCurrent },
            };
            const activation = await input.managedProviderOperationAuthority.activate({ ...binding, requestAuthUses: [] });
            let nativeEffectGuardFailure: Readonly<{ error: unknown }> | undefined;
            try {
                const readRetainedBootstrapCredential = () => bootstrapCredential.read(machine, readBootstrapCredentialRevision?.());
                const custody: AdmittedManagedProviderOperationExecutionRequest = {
                    managedId: machine.id, homeId: machine.homeId, intentRevision: machine.intentRevision,
                    controller: params.input.controller,
                    contribution: { ...contribution.identity, occurrenceId },
                    role,
                    ...(role === 'bootstrap' ? { managedSshHostTrust: async (carrier: Parameters<NonNullable<AdmittedManagedProviderOperationExecutionRequest['managedSshHostTrust']>>[0]) => {
                        const { runManagedSessionSshTrust } = await import('./enrollmentSshTrust');
                        await runManagedSessionSshTrust({ carrier, correlation: {
                            homeId: machine.homeId, managedId: machine.id, controller: params.input.controller,
                            requestId: params.options.requestId, expectedIntentRevision: machine.intentRevision,
                        }, signal,
                        operationId: params.options.context?.operationAcceptance?.operationId,
                        requesterEnrollmentAccountId: readManagedMachineRequesterEnrollmentAccountIdV1(machine),
                        ...createManagedBootstrapProgress(params, machine) });
                    } } : {}),
                    ...(io?.managedNativeCredentials
                        ? { managedNativeCredentials: io.managedNativeCredentials } : {}),
                    ...(remoteHostWorkspace && (role === 'inspect' || role === 'exec' || role === 'putFile' || role === 'stream')
                        ? { readBootstrapCredential: async (registerRawForRedaction?: (value: string) => void) => {
                            assertBootstrapCredentialAccount(params, machine);
                            const remoteHostId = readInputPath(machine.launch.choices, remoteHostWorkspace.remoteHostIdPath);
                            if (typeof remoteHostId !== 'string') throw new ManagedMachineControllerError('credential_unavailable');
                            const [{ createCliRemoteHostStore }, { runWithServerHttpBaseUrl }, { establishRemoteHostWorkspaceSshTrust }] = await Promise.all([
                                import('@/settings/remoteHosts/remoteHostStore'), import('@/api/client/serverHttpBaseUrl'), import('./enrollmentSshTrust'),
                            ]);
                            return runWithServerHttpBaseUrl(params.input.serverUrl, () => createCliRemoteHostStore({
                                credentials: params.input.credentials, signal,
                            }).readWorkspaceSshBinding(remoteHostId, connection => establishRemoteHostWorkspaceSshTrust({
                                ...connection, signal, attaching: params.onWorkspaceTrustQuestion !== undefined,
                                correlation: { homeId: machine.homeId, managedId: machine.id, controller: params.input.controller,
                                    requestId: params.options.requestId, expectedIntentRevision: machine.intentRevision },
                                operationId: params.options.context?.operationAcceptance?.operationId,
                                requesterEnrollmentAccountId: readManagedMachineRequesterEnrollmentAccountIdV1(machine),
                                ...createManagedBootstrapProgress(params, machine),
                            }), params.input.runtimeRegistry.secretSources, registerRawForRedaction));
                        } }
                        : bootstrapCredentialKind
                        ? { readBootstrapCredential: async () => {
                            const retained = await readRetainedBootstrapCredential();
                            return new TextEncoder().encode(retained.value);
                        } } : {}),
                    ...(bootstrapCredentialKind === 'ssh' && role === 'acquire'
                        ? { readGuestHostCredential: async () => {
                            const retained = await readRetainedBootstrapCredential();
                            if (retained.guestHostPrivateKey === undefined) throw new ManagedMachineControllerError('credential_unavailable');
                            return new TextEncoder().encode(retained.guestHostPrivateKey);
                        } } : {}),
                    ...(role === 'exec' && io?.timeoutMs !== undefined ? { execTimeoutMs: io.timeoutMs } : {}),
                    ...(role === 'exec' && io?.onStdoutChunk ? { onProcessOutput: (output: Parameters<NonNullable<AdmittedManagedProviderOperationExecutionRequest['onProcessOutput']>>[0]) => {
                        if (output.stream === 'stdout') io.onStdoutChunk?.(stdoutDecoder.decode(output.data, { stream: true }));
                    } } : {}),
                    ...(role === 'stream' && io?.channel ? { onProcessOutput: io.channel.onOutput, bindProcessInput: io.channel.bindInput } : {}),
                    ...(activation.exactPurposeBindingSubjectId ? { exactPurposeBindingSubjectId: activation.exactPurposeBindingSubjectId } : {}),
                    ...(activation.executeBrokeredAction ? { executeBrokeredAction: activation.executeBrokeredAction } : {}),
                    isCurrent: () => rowCurrent && !invocationSignal?.aborted && activation.isCurrent(),
                };
                const beforeHandlerInvocation = async () => {
                    try {
                        if (!rowCurrent || !activation.isCurrent()) throw new ManagedMachineControllerError('intent_changed');
                        if ((role === 'power' || role === 'destroy') && io?.beforeNativeEffect) {
                            await io.beforeNativeEffect();
                        }
                        if (params.action !== 'deployments.backups.restore' && params.action !== MANAGED_RESIZE_ACTION_ID_V1 && (role === 'power' || role === 'destroy')
                            && params.options.context?.externalActionExecutionAuthorization?.binding.workflowActionOrigin) {
                            // A Session target carries no row client whose origin could be rechecked;
                            // it keeps the admission refusal this path has always settled to.
                            if (!('client' in params)) throw new ManagedMachineControllerError('admission_unavailable');
                            // Final guest confirmation awaits independently of
                            // the managed row. Recheck the FIN source, not that row.
                            if (!await params.client.isOriginCurrent()) throw new ManagedMachineControllerError('intent_changed');
                        }
                        // The guest command has its own temporary role lease while destroy keeps custody.
                        if (role === 'destroy') await io?.beforeDestroy?.((guestRole, body, guestIO) =>
                            invoke(guestRole, body, guestIO, 'delete-guest'));
                    } catch (error) {
                        rowCurrent = false;
                        // This host callback is before native IO. Keep that
                        // definite refusal through the dispatcher's error wrapper.
                        nativeEffectGuardFailure = { error };
                        throw error;
                    }
                };
                const context = params.options.context;
                // Native SDK transports do not spawn through ExecService. Carry the
                // same task-owned budget to their declared exec role as well.
                let nativeInput = role === 'exec' && io?.timeoutMs !== undefined
                    && typeof body === 'object' && body !== null && !Array.isArray(body)
                    ? { ...body, timeoutMs: io.timeoutMs } : body;
                if ((role === 'acquire' || role === 'rebuild') && contribution.definition.billing.location === 'local'
                    && typeof nativeInput === 'object' && nativeInput !== null && !Array.isArray(nativeInput)) {
                    const guestHome = await resolveManagedGuestHome(target, await input.readGuestHomeHostIdentity?.(input.homeId));
                    if (guestHome) nativeInput = { ...nativeInput, guestHome };
                }
                const executeRole = async (roleInput: unknown, approvalContext?: ActionExecutorContext) => {
                    const executionContext = approvalContext ?? context;
                    const externalActionContext: PluginExternalActionContext | undefined = executionContext?.externalActionCredential
                        && executionContext.externalActionExecutionAuthorization && executionContext.externalActionTarget && executionContext.serverId ? {
                            authority: 'account_automation', serverId: executionContext.serverId, serverIdentityId: params.input.homeId,
                            actionRequestId: executionContext.externalActionExecutionAuthorization.binding.requestId,
                            externalActionCredential: executionContext.externalActionCredential,
                            externalActionExecutionAuthorization: executionContext.externalActionExecutionAuthorization,
                            externalActionTarget: executionContext.externalActionTarget,
                            signExternalActionApprovalInput: executionContext.signExternalActionApprovalInput,
                        } : undefined;
                    if (executionContext?.externalActionCredential && !externalActionContext) {
                        throw new ManagedMachineControllerError('admission_unavailable');
                    }
                    dispatched = true;
                    return await executeContributedAction({
                        runtimeRegistry: input.runtimeRegistry, actionId,
                        input: roleInput, expectedContributorOccurrenceId: occurrenceId,
                        admittedManagedProviderOperation: custody,
                        ...(approvalContext ? { approvalContext }
                            : context?.recordOperationCredentialUse
                                ? { approvalContext: { recordOperationCredentialUse: context.recordOperationCredentialUse } } : {}),
                        context: { surface: 'plugin', invocationSurface: 'plugin', originSurface: 'cli', signal: invocationSignal,
                            initiatingActionCaller: executionContext?.actionCaller, externalActionContext, beforeHandlerInvocation,
                        },
                    });
                };
                const opaqueReview = readManagedOpaquePresetReview(params.options, machine);
                let execution: Awaited<ReturnType<typeof executeRole>>;
                if (opaqueReview) {
                    let childExecution: Awaited<ReturnType<typeof executeRole>> | undefined;
                    const port = createManagedOpaquePresetReviewedChildPortV1({ parent: opaqueReview.parent,
                        context: context ?? {}, custody: opaqueReview.custody, launch: machine.launch,
                        provisioner: contribution.definition, localId, role,
                        execute: async (childInput, childContext) => {
                            childExecution = await executeRole(childInput, childContext);
                            return childExecution.matched ? childExecution.result
                                : { ok: false, errorCode: 'provider_unavailable', error: 'provider_unavailable' };
                        },
                    });
                    if (!port) throw new ManagedMachineControllerError('provider_unavailable');
                    const child = await port.invoke({ action: { pluginId: contribution.pluginId, localId }, role,
                        input: projectNativeJsonValueForTransport(nativeInput) });
                    if (!childExecution) {
                        if (!child.ok) throw ManagedMachineNativeEffectGuardRefusal.fromActionFailure(child, params.action,
                            { pluginId: contribution.pluginId, localId });
                        throw new ManagedMachineNativeEffectGuardRefusal('admission_unavailable');
                    }
                    execution = childExecution;
                } else {
                    execution = await executeRole(nativeInput);
                }
                const attempt = execution;
                if (nativeEffectGuardFailure) throw nativeEffectGuardFailure.error;
                if (!attempt.matched) throw new ManagedMachineNativeEffectGuardRefusal('provider_unavailable');
                if (!attempt.result.ok) {
                    const ErrorClass = attempt.result.actionHandlerInvocation === 'notStarted'
                        ? ManagedMachineNativeEffectGuardRefusal : ManagedMachineControllerError;
                    throw ErrorClass.fromActionFailure(projectContributedActionFailure(attempt.result), params.action,
                        { pluginId: contribution.pluginId, localId });
                }
                const remaining = stdoutDecoder.decode();
                if (remaining) io?.onStdoutChunk?.(remaining);
                return attempt.result.result;
            } catch (error) {
                if (nativeEffectGuardFailure) {
                    const refusal = nativeEffectGuardFailure.error;
                    throw refusal instanceof ManagedMachineControllerError
                        ? new ManagedMachineNativeEffectGuardRefusal(refusal.code, refusal.status, refusal.details, refusal.failureCause, refusal.cause) : refusal;
                }
                throw error;
            } finally { rowCurrent = false; await activation.cleanup(); }
        } catch (error) {
            // Preparation cannot call plugin/native IO. After dispatch, only
            // the dispatcher's explicit notStarted/guard evidence is definite.
            if (!dispatched) throw error instanceof ManagedMachineControllerError
                ? new ManagedMachineNativeEffectGuardRefusal(error.code, error.status, error.details, error.failureCause, error.cause)
                : new ManagedMachineNativeEffectGuardRefusal('admission_unavailable', undefined, undefined, undefined, error);
            throw error;
        }
    }
    const admittedInvoke: (
        role: NativePolicyAdmission extends true ? 'nativeCredentialApply' | 'renew' : Parameters<typeof invoke>[0],
        body: unknown,
        io?: Parameters<typeof invoke>[2],
    ) => ReturnType<typeof invoke> = invoke;
    return { contribution, occurrenceId, target, bootstrapCredentialKind, bootstrapCredential, roleCredentialAuthorization, invoke: admittedInvoke,
        assertManagedTargetCurrent,
        readBootstrapInput: async () => {
            const row = readMachine();
            if (!row.resource) throw new ManagedMachineControllerError('admission_unavailable');
            const retained = bootstrapCredentialKind === 'ssh' && row.bootstrapCredentialRef
                ? await bootstrapCredential.read(row, readBootstrapCredentialRevision?.()) : null;
            return buildManagedBootstrapInput({ resource: row.resource.value, credentialKind: bootstrapCredentialKind,
                credentialRef: row.bootstrapCredentialRef, credential: retained ? { publicKey: sshPublicKey(retained.value),
                    guestHostPublicKey: retained.guestHostPublicKey } : null });
        },
        materializeBootstrapCredential: async (reference: NonNullable<ManagedMachineFullV1['bootstrapCredentialRef']>) => {
            const row = readMachine();
            if (!pluginJsonValuesEqual(reference, row.bootstrapCredentialRef)) throw new ManagedMachineControllerError('credential_unavailable');
            params.options.signal?.throwIfAborted();
            const occurrenceId = params.input.runtimeRegistry.readPluginOccurrenceId?.(row.launch.provider.pluginId);
            if (!occurrenceId) throw new ManagedMachineControllerError('provider_unavailable');
            return await materializeBootstrapCredential({ occurrenceId, signal: params.options.signal,
                operationId: params.options.context?.operationAcceptance?.operationId ?? params.options.requestId },
            row, await bootstrapCredential.read(row, readBootstrapCredentialRevision?.()));
        },
    };
}

/** Read the same submitted acquisition by its retained handle or immutable launch correlation. */
export async function reconcileManagedAcquisitionIdentity(params: ManagedMachineReconciliationInput,
    machine: ManagedMachineFullV1, native: ReturnType<typeof createManagedNativeInvocation>): Promise<ManagedMachineFullV1> {
    return await reconcileManagedAcquisitionIdentityShared({ action: params.action, requestId: params.options.requestId,
        home: params.client, provisioner: native.contribution.definition }, machine, native.invoke);
}

export async function reconcileManagedMachine(params: ManagedMachineReconciliationInput): Promise<JsonValue | null> {
    params.client.assertConnection(params.machine);
    const retainedProvisioner = resolveRetainedMachineProvisioner(
        params.input.runtimeRegistry.contributes.machineProvisioners, params.machine.launch);
    const presetContent = params.hydrator?.readPresetDefinition(params.machine);
    const backgroundOnFirstUse = retainedProvisioner?.definition.preparation?.defaultOnFirstUse === 'background';
    const preparation = readManagedMachinePresetPreparationPreferenceV1(params.machine.launch.provider,
        presetContent?.preparation, retainedProvisioner?.definition.preparation);
    const preparationEnabled = preparation?.enabled === true;
    const backgroundPreparation = params.options.freshSession === true && backgroundOnFirstUse;
    let schedulePreparation: (() => void) | undefined;
    let credentialConfigurations = params.credentialConfigurations;
    if (params.action !== 'machines.managed.inspect' && params.machine.allocation === 'unsubmitted'
        && params.hydrator?.isOpaque(params.machine) && retainedProvisioner
        && preparationEnabled) {
        const descriptor = retainedProvisioner.definition;
        const roleHost = await resolveManagedRoleRuntime(params.input, params.machine.launch.provider.pluginId, descriptor.actions.acquire);
        const authorizations = await resolveManagedRoleCredentialAuthorizations(roleHost, params.machine.launch.provider,
            descriptor.actions.acquire, params.machine.launch.credentials, { descriptor, launch: params.machine.launch.choices });
        credentialConfigurations = await captureManagedMachineRoleCredentialConfigurationsV1({ authorizations,
            readCredentialConfigurationRevision: (account, signal) => {
                if (!roleHost.readCredentialConfigurationRevision) throw new ManagedMachineControllerError('credential_unavailable');
                return roleHost.readCredentialConfigurationRevision(account, signal);
            }, signal: params.options.signal ?? new AbortController().signal });
    }
    let native: ReturnType<typeof createManagedNativeInvocation>;
    const machine = await reconcileManagedMachineShared({ machine: params.machine, action: params.action,
        requestId: params.options.requestId, signal: params.options.signal, home: params.client,
        ...(params.signInAgain ? { signInAgain: true as const } : {}),
        acquisitionMode: params.machine.acquisitionMode ?? params.options.acquisitionMode,
        bootstrapRegistration: params.bootstrapRegistration,
        observationOnly: params.action === 'machines.managed.inspect' && params.options.policyPurpose !== undefined,
        provisioner: retainedProvisioner?.definition,
        prepareAcquire: async (machine, configuration, captureConfiguration) => {
            const hydrator = params.hydrator;
            if (!hydrator?.isOpaque(machine) || !retainedProvisioner) return { machine };
            let content = hydrator.readPresetDefinition(machine);
            if (!content?.launch || !machine.preset) throw new ManagedMachineControllerError('credential_unavailable');
            if (!configuration && preparationEnabled) configuration = await captureConfiguration();
            if (!configuration) return { machine };
            let launch = machine.launch;
            let preparationExecution: import('@happier-dev/protocol/machines/managed/managedMachinePresetPreparationV1').ManagedMachinePresetPreparationExecutionV1 | undefined;
            let prepareAfterFallback: (() => void) | undefined;
            if (preparationEnabled) {
                const projection = configuration.optionProjection;
                const guest = projection?.kind === 'ready' ? projection.nativeFacts?.preparationGuest : undefined;
                if (projection?.kind === 'ready' && guest) {
                    const readCliIdentity = async (signal?: AbortSignal) => (await resolveManagedGuestCliBuildIdentity({
                        target: guest.target, ...selectManagedPresetPreparationCliDelivery(retainedProvisioner.definition, machine.homeId),
                        homeUrl: params.input.serverUrl, readLocalPayloadMetadata: readManagedGuestCliLocalBuildPayloadMetadata,
                        signal, fetchImpl: params.input.guestCliFetch,
                        homeFetchImpl: params.input.guestCliFetch ?? fetchWithConfiguredHomeTransport,
                    })).identity;
                    const authoredContent = content;
                    let selectedCliIdentity: string | undefined;
                    const prepareLater = () => {
                        if (backgroundPreparation && authoredContent.launch && credentialConfigurations) {
                            const definition = { ...authoredContent, launch: authoredContent.launch };
                            const credentials = credentialConfigurations;
                            schedulePreparation = () => scheduleManagedPresetPreparationAtFirstUse({
                                input: params.input, options: params.options, machine, hydrator, content: definition,
                                credentialConfigurations: credentials,
                                providerFacts: { provisionerBilling: retainedProvisioner.definition.billing,
                                    selectedBilling: projection.billing, prices: projection.prices,
                                    placement: readMachineProvisionerSessionPlacementV1(retainedProvisioner.definition, definition.launch.choices)?.kind ?? null },
                                readCliIdentity: async signal => selectedCliIdentity ?? await readCliIdentity(signal),
                            });
                        }
                    };
                    if (backgroundPreparation) prepareAfterFallback = prepareLater;
                    try {
                        const initial = await resolveManagedMachinePresetPreparationV1({ content: { ...content, preparation }, credentialConfigurations: credentialConfigurations!,
                            readCliIdentity: () => readCliIdentity(params.options.signal) });
                        if (initial.kind !== 'cold') selectedCliIdentity = initial.cliIdentity;
                        let decision: ManagedMachinePresetPreparationDecisionV1 = initial;
                        if (initial.kind === 'cold' && initial.reason !== 'building' && initial.reason !== 'disabled') prepareLater();
                        if (initial.kind === 'rebuild' && backgroundPreparation) prepareLater();
                        if (initial.kind === 'rebuild' && !backgroundPreparation) {
                            const rebuilt = await rebuildManagedPresetAtFirstUse({ input: params.input, options: params.options, machine, hydrator });
                            if (rebuilt) {
                                content = hydrator.readPresetDefinition(machine)!;
                                decision = readManagedMachinePresetPreparationV1({ content, preparationDefaults: retainedProvisioner.definition.preparation,
                                    cliIdentity: initial.cliIdentity, credentialConfigurations: credentialConfigurations! });
                            } else {
                                decision = { ...initial, kind: 'warm', updateCli: true };
                            }
                        }
                        if (decision.kind === 'warm') {
                            const preparedLaunch = readMachineProvisionerPreparedLaunchV1({ provisioner: retainedProvisioner.identity,
                                descriptor: retainedProvisioner.definition, artifact: decision.artifact });
                            if (preparedLaunch.success) {
                                // The retained artifact supplies complete launch choices. The provider owns native availability at acquire.
                                launch = { ...launch, choices: PluginJsonValueV2Schema.parse(preparedLaunch.data) };
                                preparationExecution = { launch, binaryPath: decision.binaryPath,
                                    ...(decision.updateCli ? { updateCli: decision.updateCli } : {}),
                                    ...(decision.deferredSetup === undefined ? {} : { deferredSetup: decision.deferredSetup }) };
                            }
                        }
                        if (decision.kind === 'warm' && !preparationExecution) prepareLater();
                    } catch (error) {
                        if (!backgroundPreparation || params.options.signal?.aborted) throw error;
                        prepareLater();
                    }
                }
            }
            const facts = preparationExecution === undefined ? configuration.facts : buildManagedConfigurationFactsV1({
                choicesSchema: createPluginJsonSchemaZodValueAdapter(retainedProvisioner.definition.launchSchema), launch,
                controller: machine.controller, provisioner: retainedProvisioner.definition, optionStatus: 'unavailable',
                prerequisites: configuration.facts.prerequisites, billing: configuration.facts.billing,
                retentionCapabilities: configuration.facts.retentionCapabilities, prices: configuration.facts.prices,
                nativeFacts: configuration.facts.nativeFacts, localResources: configuration.facts.localResources,
                preset: machine.preset, machineOverride: { retention: machine.retention, wakeOnAcceptedMessage: machine.wakeOnAcceptedMessage },
            });
            const writePresetContent = hydrator.preparePresetAcquireContent(machine, params.options.signal);
            const contentReport = await writePresetContent({ reviewedFacts: facts,
                ...(preparationExecution === undefined ? {} : { preparationExecution }) });
            const coldFacts = configuration.facts;
            return { machine: hydrator.normalize(hydrator.structural(machine)), presetContent: contentReport,
                ...(preparationExecution !== undefined ? {
                    retryRejected: async (submitted: ManagedMachineFullV1, refusal: Extract<AcquireResultV1, { kind: 'rejected' }>) => {
                        if (refusal.code !== MANAGED_PREPARED_INPUT_UNAVAILABLE_V1) return undefined;
                        params.options.signal?.throwIfAborted();
                        const cold = await writePresetContent({ reviewedFacts: coldFacts });
                        const retry = await params.client.submit(submitted, cold, digestManagedControllerPresetContentV1(contentReport));
                        if (!retry.submitted) throw new ManagedMachineControllerError('intent_changed');
                        prepareAfterFallback?.();
                        return retry.machine;
                    },
                } : {}),
            };
        },
        createNative: (readMachine, readRevision) => {
            native = createManagedNativeInvocation({ ...params,
                ...(credentialConfigurations === undefined ? {} : { credentialConfigurations }) }, readMachine, readRevision);
            const { contribution, bootstrapCredentialKind, roleCredentialAuthorization, invoke } = native;
            const optionsAction = contribution.definition.actions.options;
            const optionsInputSchema = optionsAction ? params.input.runtimeRegistry.contributes.actionsById?.get(
                buildQualifiedPluginContributionKey({ pluginId: contribution.pluginId, localId: optionsAction }))?.admittedTarget?.declaration.inputSchema : undefined;
            return { bootstrapCredentialKind, invoke, optionsInputSchema,
                ...(params.hydrator?.isOpaque(readMachine()) ? { readReviewedEffectDigest: () => {
                    const content = params.hydrator?.readPresetDefinition(readMachine());
                    return content === undefined ? undefined : readManagedOpaquePresetAcquireEffectDigestV1(content);
                } } : {}), prepareRoles: async () => {
                for (const localId of [contribution.definition.actions.acquire, contribution.definition.actions.bootstrap,
                    ...(contribution.definition.bootstrapTransport ? [contribution.definition.bootstrapTransport.exec, contribution.definition.bootstrapTransport.putFile] : [])]) {
                    await roleCredentialAuthorization(localId);
                }
            } };
        },
        bootstrap: {
            preflight: async () => {
                const homeWarning = readManagedGuestHomeWarning(params.input.homeTarget);
                if (homeWarning) throw new ManagedMachineControllerError(homeWarning.code);
                await import('./enrollment');
            },
            prepareCredential: (row, kind) => prepareBootstrapCredential(params, row, kind, native.bootstrapCredential),
            readCredential: async (row, revision) => {
                const credential = await native.bootstrapCredential.read(row, revision);
                return { revision: credential.revision,
                    ...(native.bootstrapCredentialKind === 'ssh' ? { publicKey: sshPublicKey(credential.value),
                        ...(credential.guestHostPublicKey === undefined ? {} : { guestHostPublicKey: credential.guestHostPublicKey }) } : {}) };
            },
            prepareTransport: async transport => {
                const { runManagedSessionSshTrust } = await import('./enrollmentSshTrust');
                await runManagedSessionSshTrust({ ...transport, signal: params.options.signal,
                    operationId: params.options.context?.operationAcceptance?.operationId,
                    requesterEnrollmentAccountId: readManagedMachineRequesterEnrollmentAccountIdV1(transport.machine),
                    ...createManagedBootstrapProgress(params, transport.machine),
                });
            },
            enroll: (enrollment, registration) => runManagedEnrollment(params, enrollment, native, registration),
            complete: async (row, resumeCreation) => {
                // Creation and its retries initialize policy. Updates preserve it.
                if (params.action === 'machines.managed.acquire' || !params.machine.enrolledMachineId || resumeCreation) {
                    await initializeManagedMachineEnrollmentPolicies(params.input, row, params.options, resumeCreation);
                }
            },
        },
        waitForObservation: createManagedNativeObservationWait(params.options.signal),
        onReportFailure: error => logger.warn('[MANAGED MACHINE] Native outcome report failed',
            projectActionFailureCauseV1(error, params.action)),
        onResource: row => params.options.context?.operationOwnerUpdate?.update({ domainRef: {
            kind: 'managedMachine', id: row.id, controller: row.controller, resource: row.resource,
        } }),
        onProgress: progress => {
            if (progress.kind === 'phase') logger.infoFile('[MANAGED MACHINE] Startup phase', {
                managedId: params.machine.id, phase: progress.phase, observedAt: Date.now(),
            });
            params.options.context?.operationOwnerUpdate?.update({ progress });
        },
    });
    if (machine.resource && !params.options.signal?.aborted) schedulePreparation?.();
    return params.action === 'machines.managed.inspect' ? projectNativeJsonValueForTransport({ machine }) : null;
}

function createManagedBootstrapProgress(params: Pick<ManagedMachineReconciliationInput, 'options' | 'onWorkspaceTrustQuestion'>, machine: ManagedMachineFullV1,
    onEnrollmentWait?: () => void): Pick<Parameters<typeof import('./enrollmentTask').createManagedBootstrapTaskRunner>[0], 'onTask' | 'onPrompt' | 'onEvent'> {
    const domainRef = { kind: 'managedMachine' as const, id: machine.id, controller: machine.controller, resource: machine.resource };
    let bootstrapTask: WorkspaceTrustTask | undefined;
    let bootstrapPrompt: ManagedMachineBootstrapPromptV1 | null = null;
    const publishBootstrapTask = () => {
        if (!bootstrapTask) return;
        const task = { ...bootstrapTask, ...(bootstrapPrompt ? { prompt: bootstrapPrompt } : {}) };
        const update = params.options.context?.operationOwnerUpdate;
        if (params.onWorkspaceTrustQuestion) {
            // The platform probe precedes the managed row. The operation owns
            // this standalone question, using the existing task response port.
            update?.update({ domainRef: { kind: 'systemTask', ...task } });
            if (bootstrapPrompt) params.onWorkspaceTrustQuestion(bootstrapTask);
        } else {
            update?.update({ domainRef: { ...domainRef, bootstrapTask: task } });
        }
    };
    return {
            onTask: ({ taskId, kind }) => {
                bootstrapTask = { id: taskId, taskKind: kind };
                publishBootstrapTask();
            },
            // The task's open question rides on the same operation, so the page waiting on it can ask it.
            onPrompt: (prompt) => {
                // A prepared task can ask synchronously before startAdmitted
                // returns its id. Retain that question for the first publication.
                bootstrapPrompt = prompt;
                publishBootstrapTask();
            },
            onEvent: (event) => {
                if (event.type !== 'progress' || !event.message) return;
                if (event.stepId === 'ssh.auth.wait') onEnrollmentWait?.();
                if (event.stepId) logger.infoFile('[MANAGED MACHINE] Startup phase', {
                    managedId: machine.id, taskId: bootstrapTask?.id, phase: event.stepId, observedAt: Date.now(),
                });
                const progress = (event.stepId
                    ? { kind: 'phase', phase: event.stepId, label: event.message }
                    : { kind: 'indeterminate', label: event.message }) satisfies ActionOperationProgressV1;
                params.options.context?.operationOwnerUpdate?.update({ progress });
            },
    };
}

async function runManagedEnrollment(params: ManagedMachineReconciliationInput, enrollmentInput: ManagedReconciliationEnrollment,
    invocation: ReturnType<typeof createManagedNativeInvocation>, bootstrapRegistration?: ManagedBootstrapRegistrationSource): Promise<ManagedMachineFullV1> {
    let machine = enrollmentInput.machine;
    const { carrier, correlation, homeCorrelation, native, signal } = enrollmentInput;
    const { target, contribution, occurrenceId } = invocation;
    const { runManagedMachineEnrollment } = await import('./enrollment');
    type EnrollmentInput = import('./enrollment').ManagedMachineEnrollmentInput;
    const operationId = params.options.context?.operationAcceptance?.operationId;
    const reportsSignIn = operationId && (params.action === MANAGED_ACQUIRE_ACTION_ID_V1 || params.action === MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1);
    let enrollmentLifetime: HomeOperationRetry | undefined;
    let enrollmentAttempted = false;
    const preset = params.hydrator?.readPresetDefinition(machine);
    const preparation = preset?.preparationExecution;
    try {
        const authorization = params.options.context?.externalActionExecutionAuthorization;
        const daemonAcquiredGuest = correlation.resource.origin === 'created'
            && (contribution.definition.billing.location === 'cloud' || machine.enrollmentIdentity?.kind === 'guestProcess')
            && authorization?.binding.accountId === machine.custodianAccountId
            && readManagedMachineRequesterEnrollmentAccountIdV1(machine) === undefined
            && (params.action === MANAGED_ACQUIRE_ACTION_ID_V1 || params.action === MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1);
        const credentials = params.options.workflowEnrollmentCredentials ?? (daemonAcquiredGuest ? params.input.credentials : undefined);
        if (credentials && !bootstrapRegistration && !machine.enrolledMachineId) {
            const path = '/v1/machines/managed/controller/enrollment-context';
            const context = await params.client.post(path, { ...homeCorrelation,
                restrictedEnrollment: { kind: 'prepare' } }, ManagedRestrictedEnrollmentContextV1Schema, signal);
            if (context.kind === 'machine-plain') {
                const { homeId, managedId } = homeCorrelation;
                const accountId = readAccountIdFromToken(credentials.token);
                if (!accountId) throw new ManagedMachineControllerError('no_trusted_machine_online');
                // This computer may still know better than the Home that the Account is encrypted.
                await admitCliReportedAccountMode('plain', credentials);
                bootstrapRegistration = async (installation): Promise<ManagedHostedPlainEnrollmentRegistrationV1> => {
                    const { token } = await params.client.post(path, { ...homeCorrelation,
                        restrictedEnrollment: { kind: 'issue-machine-plain', installation } },
                    ManagedRestrictedEnrollmentCredentialV1Schema, signal);
                    const { installationId, installationEd25519Pk } = installation;
                    return { kind: 'hosted-plain', managedId, installationId, installationEd25519Pk, token,
                        machineId: deriveManagedRestrictedMachineIdV1({ homeId, accountId, managedId, installationId }) };
                };
            } else if (context.kind === 'machine') {
                const { homeId, managedId } = homeCorrelation;
                const { binding } = context.accountBinding;
                const { accountId } = binding;
                if (binding.homeId !== homeId || accountId !== readAccountIdFromToken(credentials.token)) {
                    throw new ManagedMachineControllerError('no_trusted_machine_online');
                }
                const { signManagedEnrollmentInstallation } = await import('./enrollmentRestrictedGrant');
                bootstrapRegistration = async (installation): Promise<Extract<ManagedRestrictedEnrollmentRegistrationV1, { kind: 'machine' }>> => {
                    const machineId = deriveManagedRestrictedMachineIdV1({ homeId, accountId, managedId, installationId: installation.installationId });
                    const signed = await signManagedEnrollmentInstallation({
                        homeId, accountId, machineId, accountMlDsa65Pk: binding.mlDsa65Pk, accountXWingPk: binding.xWingDraft11Pk,
                        installation, credentials, controller: params.input.controller,
                    });
                    const { token } = await params.client.post(path, { ...homeCorrelation,
                        restrictedEnrollment: { kind: 'issue-machine', ...signed } },
                    ManagedRestrictedEnrollmentCredentialV1Schema, signal);
                    return { kind: 'machine', managedId, installationId: installation.installationId, token,
                        installationBinding: signed.installationBinding,
                        accountMlDsa65Pk: binding.mlDsa65Pk, accountXWingPk: binding.xWingDraft11Pk };
                };
            } else if (context.kind === 'restricted') {
                const { grant, accountBinding: { binding }, frozenInputs } = context;
                const { homeId, managedId, requestId } = homeCorrelation;
                if (grant.homeId !== homeId || binding.homeId !== homeId || binding.accountId !== grant.accountId
                    || grant.accountId !== readAccountIdFromToken(credentials.token)
                    || frozenInputs.runId !== requestId || frozenInputs.automationRunId !== requestId) {
                    throw new ManagedMachineControllerError('automation_rearm_required');
                }
                const { sealManagedEnrollmentRestrictedGrant } = await import('./enrollmentRestrictedGrant');
                const { readInstallationIdentityIfExistsSync, readOrCreateInstallationXWingSeed } = await import('@/daemon/identity/store');
                const { readInstallationXWingPublicKey } = await import('@/daemon/identity/readInstallationXWingPublicKey');
                const identity = readInstallationIdentityIfExistsSync();
                if (!identity || identity.installationId !== params.input.controller.installationId) {
                    throw new ManagedMachineControllerError('automation_rearm_required');
                }
                const controller = { v: 1 as const, homeId, accountId: grant.accountId,
                    machineId: params.input.controller.machineId, installationId: identity.installationId,
                    installationEd25519Pk: identity.publicKey, installationXWingPk: await readInstallationXWingPublicKey(identity) };
                bootstrapRegistration = async (installation): Promise<Extract<ManagedRestrictedEnrollmentRegistrationV1,
                    { restrictedRunGrant: unknown }>> => {
                    const machineId = deriveManagedRestrictedMachineIdV1({ homeId, accountId: grant.accountId, managedId,
                        installationId: installation.installationId });
                    const placement = { runId: requestId, automationRunId: requestId, managedId, machineId };
                    const seed = await readOrCreateInstallationXWingSeed(identity);
                    const secretKey = Buffer.from(identity.privateKey, 'base64url');
                    let delivery;
                    try {
                        delivery = await sealManagedEnrollmentRestrictedGrant({ grant, accountBinding: context.accountBinding,
                            controller, placement, installation, frozenInputs,
                            lender: { credentials, serverHttpBaseUrl: params.input.serverUrl, signal, isCurrent: async () => !signal?.aborted },
                            installationEd25519SecretKey: secretKey, installationXWingSeed: seed });
                    } finally {
                        secretKey.fill(0);
                        seed.fill(0);
                    }
                    const { installationBinding, restrictedRunGrant } = delivery;
                    const { token } = await params.client.post(path, { ...homeCorrelation,
                        restrictedEnrollment: { kind: 'issue', installationBinding, restrictedRunGrant } },
                    ManagedRestrictedEnrollmentCredentialV1Schema, signal);
                    return { managedId, installationId: installation.installationId, token, installationBinding, restrictedRunGrant,
                        accountMlDsa65Pk: binding.mlDsa65Pk, accountXWingPk: binding.xWingDraft11Pk };
                };
            }
        }
        const enrollment = await runManagedMachineEnrollment({ correlation, homeCorrelation, target, carrier, signal, bootstrapRegistration,
            ...(authorization && authorization.binding.accountId === machine.custodianAccountId
                && (authorization.binding.actionId === MANAGED_ACQUIRE_ACTION_ID_V1 || authorization.binding.actionId === MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1)
                && (params.action === MANAGED_ACQUIRE_ACTION_ID_V1 || params.action === MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1)
                && readManagedMachineRequesterEnrollmentAccountIdV1(machine) === undefined && homeCorrelation.controller
                ? { approveManagedPairing: async (pairingApproval: Parameters<NonNullable<EnrollmentInput['approveManagedPairing']>>[0]) => {
                    await params.client.post('/v1/machines/managed/controller/enrollment-context',
                        { ...homeCorrelation, pairingApproval }, TerminalApprovalSuccessSchema, signal);
                } } : {}),
            supportsAgentNativeSandbox: readMachineProvisionerAgentNativeSandboxSupportV1(contribution.definition, machine.launch.choices),
            ...(params.action === MANAGED_BOOTSTRAP_RETRY_ACTION_ID_V1 && !enrollmentInput.resumeSetup
                ? { replacePayload: true, guestCli: params.guestCli, ...(params.signInAgain ? { signInAgain: true as const } : {}) } : {}),
            onInstalled: enrollmentInput.onInstalled,
            reviewedChild: params.options.context?.hostReviewedChild,
            accountCredentials: readRequesterAccountActionContext(params.options.context?.externalActionExecutionAuthorization)?.credentials,
            invocationAuthority: params.options.context ? resolveHostStampedAuthority(params.options.context) : undefined,
            ...(enrollmentInput.guestHostPublicKey === undefined ? {} : { guestHostPublicKey: enrollmentInput.guestHostPublicKey }),
            operationId,
            ...(reportsSignIn ? { onSignInOccurrence: async ({ taskId, state }: Parameters<NonNullable<EnrollmentInput['onSignInOccurrence']>>[0]) => {
                const body = { ...params.client.correlation(machine), signInOccurrence: {
                    taskId, operationId, state, promptKind: 'auth.approveRemoteProvisioning',
                } } satisfies ManagedMachineSignInOccurrenceReportV1;
                try {
                    await params.client.post('/v1/machines/managed/controller/report', body,
                        ManagedMachineSignInOccurrenceReportResultV1Schema, state === 'pending' ? params.options.signal : null);
                } catch (error) {
                    // The existing exact operation can still answer or expose its receipt.
                    logger.debug('[MANAGED ENROLLMENT] Sign-in occurrence publication failed', {
                        state, code: error instanceof ManagedMachineControllerError ? error.code : 'action_failed',
                    });
                }
            } } : {}),
            presetCredentialBroker: preset?.credentialBroker,
            preparedCliPath: preparation?.updateCli ? undefined : preparation?.binaryPath,
            ...createManagedBootstrapProgress(params, machine, () => { enrollmentAttempted = true; }),
        }, {
            onEnrollmentLifetime: lifetime => {
                enrollmentLifetime = lifetime;
                params.client.setHomeOperationRetry(lifetime);
            },
            readCurrentManagedRow: async () => {
                params.options.signal?.throwIfAborted();
                if (params.input.runtimeRegistry.readPluginOccurrenceId?.(contribution.pluginId) !== occurrenceId) {
                    throw new ManagedMachineControllerError('provider_unavailable');
                }
                return await params.client.row('current', params.client.correlation(machine));
            }, native,
            materializeBootstrapCredential: reference => invocation.materializeBootstrapCredential(reference),
        });
        machine = await params.client.row('current', params.client.correlation(machine));
        if (machine.enrolledMachineId !== enrollment.machineId) throw new ManagedMachineControllerError('enrollment_retired');
        return machine;
    } catch (error) {
        if (error instanceof SystemTaskExecutionError && error.code === 'auth_request_expired') {
            throw new ManagedMachineControllerError(error.code, undefined, error.details,
                projectActionFailureCauseV1(error, 'ssh.auth.wait', { allowUnknownErrorCode: true }), error);
        }
        // A guest may have committed enrollment while Home cannot be read.
        // Unavailable confirmation never proves that the guest effect failed.
        if (enrollmentLifetime && enrollmentAttempted && !params.options.signal?.aborted && isRetryableHomeOperationError(error)) {
            throw new ManagedMachineControllerError('action_outcome_unknown', undefined,
                error instanceof ManagedMachineControllerError ? error.details : undefined,
                projectActionFailureCauseV1(error, 'ssh.auth.wait'), error);
        }
        throw error;
    } finally { params.client.setHomeOperationRetry(); }
}
