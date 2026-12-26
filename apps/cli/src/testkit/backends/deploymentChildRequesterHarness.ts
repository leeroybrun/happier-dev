import { installationRecipientFixture } from '../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { prepareRecipientSealedExternalActionTransportV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { projectExternalActionMachineRuntimeDemandV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { selectDeploymentReviewedChildPlanV1 } from '@happier-dev/protocol/actions/specs/deploymentPreparationScope';
import nacl from 'tweetnacl';
import { vi } from 'vitest';
import { DeploymentChildRpcV1Schema, projectDeploymentChildRoutingV1, deploymentOperationForRootActionV1,
    isDeploymentChildRootActionIdV1, type DeploymentChildRpcV1, type ExternalActionMachineRpcExecutionV1, type ExternalActionRequestEnvelope } from '@happier-dev/protocol';
import { createDeploymentCandidatePublicationV1, ExternalActionExecutionAuthorizationV1Schema, ExternalActionRequestEnvelopeV1Schema,
    projectDeploymentPreparationAdmissionV1, projectDeploymentNativeAdmissionV1,
    isDeploymentDomainNativeAdmissionV1, isDeploymentDomainDnsNativeAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { computeExternalActionRequestEnvelopeDigestV1, sealExternalActionRequestV2, createActionExecutor, type ActionExecutorContext } from '@happier-dev/protocol/actions';
import { createHostReviewedChildPortV1, readHostAdmittedReviewedChildHttpProofV1, type HostReviewedChildPolicyV1 } from '@happier-dev/protocol/actions/executor/deploymentRoleChild';
import { deriveAccountMachineKeyFromRecoverySecret, sealAccountScopedBlobCiphertext } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { computeAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import { StrictJsonValueSchema, type JsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { sealExternalActionRequesterAccountContextV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { socketRpcCodec } from '@happier-dev/sync-client';
import { createExternalActionMachineRpcExecution } from '@/api/externalActionExecutionAuthorization';
import { createMachineContentCodec } from '@/api/machine/machineStoredContent';
import * as installationStore from '@/daemon/identity/store';
import { prepareInstalledRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { encodeRequesterCredentials, type StoredCredentials } from '@/persistence';
import { resolveAccountProofKeys } from '@/auth/accountProofKeys';
import { createUnavailableActionTransportDeps } from '@/testkit/actionTransportDeps';
import { readMachineSecretGrantTestSeedForIdentity } from '@/deployments/secrets/machineSecretGrant.testkit';

/** Real closed producers and requester admission; only the installation file is substituted. */
export interface DeploymentChildRequesterPacket {
    method: string;
    requestId: string;
    params: JsonValue;
    originalActionEnvelope: ExternalActionRequestEnvelope;
    externalActionExecution: ExternalActionMachineRpcExecutionV1;
}

export async function createDeploymentChildRequesterHarness(options: Readonly<{
    encryptionMode?: 'plain' | 'e2ee';
    serverHttpBaseUrl?: string;
    profileId?: string;
    job?: DeploymentChildRpcV1;
    rootActionId?: 'deployments.templates.instantiate' | 'deployments.environments.create' | 'deployments.deploy';
    reviewedChild?: Readonly<{ actionId: HostReviewedChildPolicyV1['action']; role: string; input: JsonValue }>;
    rootInput?: unknown;
    switchedRoot?: true;
    requesterOwnsReceiver?: true;
    /** The Home chooses the sign-in in the box. Without the owner's keys nobody can add their proof. */
    homeMadeSignIn?: Readonly<{ token: string; ownerProof: boolean }>;
    /** The requester's own computer steers the work; the receiver still belongs to somebody else. */
    requesterOwnsController?: true;
    /** An own root of an Account that already writes the current frame; `switchedRoot` is the sealed foreign one. */
    switchedAccount?: true;
    source?: Readonly<{ id: string; revision: number }>;
    receivingIdentity?: Readonly<{ machineId: string; installationId: string; homeIdentityId: string }>;
}> = {}) {
    const encryptionMode = options.encryptionMode ?? 'e2ee';
    const serverHttpBaseUrl = options.serverHttpBaseUrl ?? 'https://requester-home.test';
    const profileId = options.profileId ?? 'home-profile';
    const homeIdentityId = options.receivingIdentity?.homeIdentityId ?? 'srv_archive_home';
    const machineId = options.receivingIdentity?.machineId ?? 'receiver';
    const receiver = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(71));
    const controller = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(72));
    const installed = { version: 1 as const, installationId: options.receivingIdentity?.installationId ?? 'receiver-installation', createdAt: 1,
        publicKey: Buffer.from(receiver.publicKey).toString('base64url'), privateKey: Buffer.from(receiver.secretKey).toString('base64url') };
    vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed').mockImplementation(readMachineSecretGrantTestSeedForIdentity);
    vi.spyOn(installationStore, 'readInstallationIdentityIfExistsSync').mockReturnValue(installed);
    const secret = new Uint8Array(32).fill(73);
    const bobToken = `fixture.${Buffer.from(JSON.stringify({ sub: 'bob' })).toString('base64url')}.signature`;
    const bob: StoredCredentials = { token: bobToken, credentialProvenance: 'stored_session',
        encryption: encryptionMode === 'plain' ? null : { type: 'legacy', secret } };
    const ann: StoredCredentials = { token: 'ann-finite-socket', credentialProvenance: 'stored_session',
        encryption: encryptionMode === 'plain' ? null : { type: 'legacy', secret: new Uint8Array(32).fill(74) } };
    const receivingCredentials: StoredCredentials = options.requesterOwnsReceiver
        ? { ...bob, token: `installed.${Buffer.from(JSON.stringify({ sub: 'bob' })).toString('base64url')}.signature` }
        : options.requesterOwnsController ? { ...ann, token: `installed.${Buffer.from(JSON.stringify({ sub: 'ann' })).toString('base64url')}.signature` } : ann;
    const machineKey = deriveAccountMachineKeyFromRecoverySecret(secret);
    const job = DeploymentChildRpcV1Schema.parse(options.job ?? { v: 1, kind: 'member', actionId: 'deployments.deploy',
        machineId, installationId: installed.installationId, phase: 'activate', deploymentId: 'deployment',
        selectedDeploymentId: 'deployment', actionOperationId: 'operation', input: {
            serverId: homeIdentityId, environmentId: 'environment', targetLinkId: 'link', expectedRevision: 1,
            expectedTargetLinkRevision: 1, requestKey: 'request', contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 } });
    if (job.machineId !== machineId || job.installationId !== installed.installationId) {
        throw new Error('Deployment fixture job must target its installed receiver');
    }
    const sourceMachineId = job.kind === 'snapshot' ? job.input.machineId : 'controller';
    const sourceInstallationId = job.kind === 'snapshot' ? job.input.installationId : 'controller-installation';
    const binding = { accountId: 'bob', authentication: { kind: 'account' as const, tokenEpoch: 1 },
        serverIdentityId: homeIdentityId, actionId: options.rootActionId ?? job.actionId, requestId: 'private-deployment-request',
        target: { kind: 'machine' as const, machineId: sourceMachineId } };
    const rootInput = getActionSpec(binding.actionId).inputSchema.parse(options.rootInput ?? job.input);
    const e2eeWritePolicy = admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: options.switchedRoot || options.switchedAccount ? 27 : null });
    const switched = options.switchedRoot
        ? prepareRecipientSealedExternalActionTransportV2({ foreignCustodian: true, accountEncryptionMode: 'e2ee' }, nacl.randomBytes)
        : null;
    const envelope = encryptionMode === 'plain'
        ? ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId: binding.requestId, target: binding.target, input: rootInput })
        : sealExternalActionRequestV2({ projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1,
            binding, input: rootInput, randomBytes: nacl.randomBytes,
            ...(switched ?? { writePolicy: e2eeWritePolicy, material: options.switchedAccount
                ? { type: 'contentRoot', contentRoot: new Uint8Array(32).fill(75) } : { type: 'dataKey', machineKey } }) });
    const requestEnvelopeDigest = computeExternalActionRequestEnvelopeDigestV1(envelope);
    const deploymentPreparationAdmission = projectDeploymentPreparationAdmissionV1(binding.actionId, rootInput);
    const nativeAdmission = projectDeploymentNativeAdmissionV1(binding.actionId, rootInput);
    // Home binds the root's reviewed child plan at mint; this boundary mirrors that mint.
    const reviewedChildPlan = selectDeploymentReviewedChildPlanV1({ actionId: binding.actionId, deploymentPreparationAdmission });
    const root = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'private-deployment-root', binding: {
        ...binding, custodianAccountId: options.requesterOwnsController ? 'bob' : 'controller-owner', accountEncryptionMode: encryptionMode, machineId: sourceMachineId,
        installationId: sourceInstallationId, requestEnvelopeDigest,
        ...(envelope.v === 2 && envelope.machineRuntimeDemand ? { machineRuntimeDemand: envelope.machineRuntimeDemand } : {}),
        ...(isDeploymentChildRootActionIdV1(binding.actionId, deploymentPreparationAdmission) ? { deploymentChildRoot: true } : {}),
        ...(reviewedChildPlan ? { deploymentReviewedChildPlan: reviewedChildPlan } : {}),
        ...(isDeploymentDomainNativeAdmissionV1(nativeAdmission) || isDeploymentDomainDnsNativeAdmissionV1(nativeAdmission) || nativeAdmission?.kind === 'restore'
            ? { environmentId: nativeAdmission.environmentId, deploymentNativeAdmission: nativeAdmission }
            : options.rootActionId === 'deployments.deploy' ? { environmentId: job.input.environmentId } : {}),
        ...(deploymentPreparationAdmission ? { deploymentPreparationAdmission } : {}),
        ...((options.rootActionId && options.rootActionId !== 'deployments.deploy') || deploymentOperationForRootActionV1(job.actionId) === undefined ? {} : { deploymentCandidatePublication: createDeploymentCandidatePublicationV1({ ...binding, requestEnvelopeDigest,
            environmentId: job.input.environmentId, source: options.source ?? { id: 'source', revision: 1 } }) }) } });
    let reviewedChildProof: ReturnType<typeof readHostAdmittedReviewedChildHttpProofV1> = undefined;
    if (options.reviewedChild) {
        const probe = createHostReviewedChildPortV1({ actionId: binding.actionId, input: rootInput, reviewAdmitted: true,
            context: { surface: 'cli', runtimeAccountId: 'bob', externalActionExecutionAuthorization: root,
                externalActionTarget: root.binding.target, originalActionEnvelope: envelope },
            plan: { children: [{ action: options.reviewedChild.actionId, role: options.reviewedChild.role }] },
            policies: [{ action: options.reviewedChild.actionId, role: options.reviewedChild.role, surface: 'cli' }],
            execute: async (_input, context) => { reviewedChildProof = readHostAdmittedReviewedChildHttpProofV1(context); return { ok: true, result: null }; } });
        const invoked = await probe.invoke({ action: options.reviewedChild.actionId, role: options.reviewedChild.role,
            input: options.reviewedChild.input });
        if (!invoked.ok || !reviewedChildProof) throw new Error(`Reviewed child fixture failed: ${invoked.ok ? 'missing proof' : invoked.errorCode}`);
    }
    const purpose = { kind: 'machine_rpc', method: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD, params: job,
        ...(reviewedChildProof ? { reviewedChild: reviewedChildProof } : {}),
        recipient: { machineId, installationId: installed.installationId } } as const;
    const sealed = sealExternalActionRequesterAccountContextV1({ authorization: root, purpose,
        credentials: await encodeRequesterCredentials(options.homeMadeSignIn ? { token: options.homeMadeSignIn.token, encryption: null } : bob),
        ...(options.requesterOwnsReceiver && options.homeMadeSignIn?.ownerProof !== false ? { accountProofKeys: resolveAccountProofKeys(bob) } : {}),
        ...installationRecipientFixture(receiver), randomBytes: nacl.randomBytes });
    const receiverEncryption = encryptionMode === 'plain' ? { encryptionMode: 'plain' as const }
        : { encryptionKey: new Uint8Array(32).fill(76), encryptionVariant: 'dataKey' as const };
    const receiverCodec = createMachineContentCodec(receiverEncryption);
    const receiverContent = receiverCodec.mode === 'plain' ? { mode: 'plain' as const } : {
        mode: 'e2ee' as const, cipher: { encryptRaw: async (value: unknown) => receiverCodec.encodeRpc(value),
            decryptRaw: async (value: string) => receiverCodec.decodeRpc(value) } };
    const method = `${machineId}:${RPC_METHODS.DAEMON_DEPLOYMENT_CHILD}`;
    const encodedJob = await socketRpcCodec.encodeParams(receiverContent, job, { method, callId: '71'.repeat(16) });
    let executionContext: ActionExecutorContext = {
        externalActionExecutionAuthorization: sealed, externalActionTarget: root.binding.target };
    if (options.reviewedChild) {
        const port = createHostReviewedChildPortV1({ actionId: binding.actionId, input: rootInput, reviewAdmitted: true,
            context: { surface: 'cli', runtimeAccountId: 'bob', ...executionContext, originalActionEnvelope: envelope },
            plan: { children: [{ action: options.reviewedChild.actionId, role: options.reviewedChild.role }] },
            policies: [{ action: options.reviewedChild.actionId, role: options.reviewedChild.role, surface: 'cli' }],
            execute: async (_input, context) => { executionContext = context; return { ok: true, result: null }; } });
        const invoked = await port.invoke({ action: options.reviewedChild.actionId, role: options.reviewedChild.role,
            input: options.reviewedChild.input });
        if (!invoked.ok) throw new Error(`Reviewed child execution fixture failed: ${invoked.errorCode}`);
    }
    const execution = createExternalActionMachineRpcExecution({ context: executionContext,
        effectActionId: job.actionId, installationId: root.binding.installationId, method,
        requestId: 'private-child-request', params: encodedJob, privateKey: controller.secretKey,
        deploymentChildRouting: projectDeploymentChildRoutingV1(job) });
    if (!execution) throw new Error('Missing controller packet');
    const packet: DeploymentChildRequesterPacket = { method, requestId: 'private-child-request', params: StrictJsonValueSchema.parse(encodedJob),
        originalActionEnvelope: envelope, externalActionExecution: execution };
    const currentness = { mode: encryptionMode, version: 1, signingKeyFingerprint: encryptionMode === 'plain' ? null : 'bob-signing',
        contentKeyFingerprint: encryptionMode === 'plain' ? null : computeAccountEncryptionMigrateKeyFingerprintV1(
            nacl.box.keyPair.fromSecretKey(machineKey).publicKey), updatedAt: 1,
        ...(options.switchedRoot || options.switchedAccount ? { accountScopedWriteV2At: 27 } : {}) };
    const settingsContent = encryptionMode === 'plain' ? { t: 'plain' as const, v: {} }
        : { t: 'encrypted' as const, c: sealAccountScopedBlobCiphertext({ writePolicy: e2eeWritePolicy, kind: 'account_settings',
            material: options.switchedRoot || options.switchedAccount ? { type: 'contentRoot', contentRoot: new Uint8Array(32).fill(75) }
                : { type: 'legacy', secret }, payload: {}, randomBytes: nacl.randomBytes }) };
    let current = true;
    return { bob, ann, receivingCredentials, receiver, controller, installed, secret, machineKey, job, root, envelope, purpose, sealed, packet,
        receiverEncryption, receiverContent,
        currentness, settingsContent, profileId, homeIdentityId, serverHttpBaseUrl,
        setCurrent(value: boolean) { current = value; },
        async prepare(signal?: AbortSignal,
            receivingAdmission?: Parameters<typeof prepareInstalledRequesterAccountActionContext>[0]['receivingAdmission']) {
            const prepared = await prepareInstalledRequesterAccountActionContext({ authorization: sealed, purpose,
                deploymentChildExecution: packet, machineId: job.machineId, serverId: profileId, serverHttpBaseUrl,
                verifyServiceMoveChildCurrent: async () => current,
                ...(options.requesterOwnsController ? { isRetainedCustodyCurrent: async () => current } : {}),
                ...(options.requesterOwnsReceiver || options.requesterOwnsController
                    ? { receivingAdmission: receivingAdmission ?? { custodianAccountId: options.requesterOwnsReceiver ? 'bob' : 'ann', role: 'use' as const },
                        ownCredentials: receivingCredentials } : {}),
                resolveCurrentMachineExecutionOriginContext: async () => ({ machineId: job.machineId, serverIdentityId: homeIdentityId }),
                createExecutor: () => createActionExecutor(createUnavailableActionTransportDeps()), ...(signal ? { signal } : {}) });
            if (!prepared) throw new Error('Missing private requester receiver custody');
            return prepared;
        } };
}
