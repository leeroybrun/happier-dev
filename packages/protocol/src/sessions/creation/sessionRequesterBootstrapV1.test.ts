import { installationRecipientAnswerFixture, installationRecipientFixture, installationXWingFixture } from '../../machines/identity/installationRecipientV1.testkit.js';
import { admitAccountWritePolicy } from '../../crypto/accountScopedCipher.js';
import { DEFAULT_ACTIONS_SETTINGS_V1 } from '../../account/settings/accountSettings.js';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, ProviderConnectionsCatalogV1Schema } from '../../providers/connections/connectionRowsV1.js';
import { SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1 } from '../../machines/managed/actionIdsV1.js';
import { projectExternalActionMachineRuntimeDemandV1 } from '../../actions/actionSpecs.js';
import { describe, expect, it, vi } from 'vitest';
import tweetnacl from 'tweetnacl';
import * as bootstrap from './sessionRequesterBootstrapV1.js';
import { SessionHandoffPrepareTargetRequestSchema } from '../control/handoff/handoffSchemas.js';
import { ExternalActionExecutionAuthorizationV1Schema, ExternalActionRequestEnvelopeV1Schema, ExternalActionRequestEnvelopeV2Schema } from '../../actions/externalActionApi.js';
import { ManagedMachineActionInputSchemasV1, readMachineSetupPlanChildInputV1 } from '../../machines/managed/actionsV1.js';
import { RPC_METHODS } from '../../rpc/methods.js';
import { decodeBase64, encodeBase64 } from '../../crypto/base64.js';
import { verifyRequesterAccountKeyProofV1, type AccountProofKeysV1 } from '../../crypto/accountKeyProofV1.js';
import { ed25519 } from '@noble/curves/ed25519';
import { computeExternalActionRequestEnvelopeDigestV1 } from '../../actions/externalActionExecutionAuthorization.js';
import { joinExternalActionInvocationContentV1, sealExternalActionRequestV2, splitExternalActionInvocationContentV1, openExternalActionRequestV2, openExternalActionResponseV2, prepareExternalActionResponseV2 } from '../../actions/externalActionEncryption.js';
import { WorkflowApprovedOperationParentV1Schema } from '../../actions/approvedOperationV1.js';
import { DeploymentChildRpcV1Schema } from '../../deployments/deploymentChildRpcV1.js';
import { API_TOKEN_FULL_GRANT_V1 } from '../../auth/apiTokenGrant.js';
import { admitPresentUserConfirmationV1, recordPresentUserApprovalV1 } from '../../actions/executor/approvalReview.js';
import { createHostReviewedChildPortV1 } from '../../actions/executor/deploymentRoleChild.js';
import { SessionPlacementSelectionV1Schema } from './sessionPlacementSelectionV1.js';
import { deriveSessionCreationTagV1, SessionCreationKeyV1Schema } from './sessionCreationIdentityV1.js';
import { WorkspaceSyncSourceWriterTargetRoutingV1Schema } from '../../rpc/socket.js';
import { WorkspaceSyncCommittedCopyTargetV1Schema } from '../control/handoff/workspaceSyncCommittedCopyV1.js';
import { computeWorkspaceSyncPolicyDigest } from '../control/handoff/workspaceSyncSchemas.js';
import { computeMachineInstallationKeyFingerprintV1 } from '../../machines/identity/installationKeySchemas.js';
import { createXWingDraft11Recipient, loadXWingDraft11 } from '../../crypto/xWingDraft11.js';
import { sealEncryptedDataKeyEnvelopeV1 } from '../../crypto/encryptedDataKeyEnvelopeV1.js';
import { sealSessionOwnerMetadataEnvelopeV1 } from '../metadata/sessionMetadataEnvelopesV1.js';

const kem = await loadXWingDraft11();
const predecessorPolicy = admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null });

const request = {
  kind: 'requester_session_bootstrap_v1',
  input: {
    executionTarget: { serverId: 'home', machineId: 'machine' },
    directory: { kind: 'path', path: '/workspace' },
    agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
  },
  requesterBootstrap: { v: 1, disposition: 'ordinary_requester', credentials: {
    token: 'private-bob-token',
  } },
} as const;

describe('requester bootstrap installation confidentiality', () => {
  it.each(['restricted', 'full', undefined] as const)('discloses the full sign-in except for Restricted access (%s)', effectiveAccessClass => {
    expect(bootstrap.projectRequesterSessionCredentialDisclosure({ disposition: 'ordinary_requester',
      accountId: 'requester', machineId: 'machine', effectiveAccessClass })).toMatchObject({
      fullSignIn: effectiveAccessClass !== 'restricted', selectedPurposeRuntimeAuth: true, hostCanInspectLocalProcess: true,
    });
  });

  it('carries a current-format API-token invocation and only its exact Session key to the pinned installation', () => {
    const installed = tweetnacl.sign.keyPair();
    const otherInstallation = tweetnacl.sign.keyPair();
    const secret = tweetnacl.randomBytes(32);
    const sessionDataKey = tweetnacl.randomBytes(32);
    const material = { type: 'contentRoot' as const, contentRoot: secret };
    const binding = {
      serverIdentityId: 'srv_fixture_home', accountId: 'guest', credentialId: '11111111-1111-4111-8111-111111111111',
      actionId: 'session.message.send' as const, requestId: 'request',
      target: { kind: 'session' as const, sessionId: 'shared-session' },
    };
    const input = { sessionId: binding.target.sessionId, message: 'private input' };
    const envelope = sealExternalActionRequestV2({
      material, binding, input, randomBytes: tweetnacl.randomBytes,
      writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }),
      projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1,
    });
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({
      v: 1, token: 'home-signed-token-root',
      binding: { ...binding, principalId: 'automation', grant: API_TOKEN_FULL_GRANT_V1,
        accountEncryptionMode: 'e2ee', custodianAccountId: 'custodian',
        machineId: 'machine', installationId: 'installation',
        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) },
    });
    const executorKeyPin = { machineId: 'machine',
      installationKeyFingerprint: computeMachineInstallationKeyFingerprintV1(installed.publicKey) };
    const seal = (root: typeof authorization, keys = installed, pin: typeof executorKeyPin | null = executorKeyPin) =>
      bootstrap.sealExternalActionApiTokenInvocationV1({ authorization: root, executorKeyPin: pin, ...installationRecipientFixture(keys),
        invocationSecret: secret, sessionDataKey, randomBytes: tweetnacl.randomBytes });
    expect(bootstrap.sealExternalActionApiTokenInvocationV1).toBeTypeOf('function');
    const sealed = seal(authorization);
    const recipient = { authorization: sealed, serverIdentityId: 'srv_fixture_home', machineId: 'machine',
      installationId: 'installation', installationXWing: installationXWingFixture(installed.secretKey) };
    const opened = bootstrap.openExternalActionInvocationTransportKeyV1({ ...recipient, includeSessionMaterial: true });
    expect(opened).toEqual({ material, sessionDataKey });
    if (!opened) throw new Error('Expected the pinned token invocation');
    expect(sealed.requesterAccountContext).toBeUndefined();
    expect(openExternalActionRequestV2({ envelope, binding, material: opened.material,
      projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1 })).toMatchObject({ input });
    const execution = { ok: true, result: { status: 'answered', text: 'private reply' } };
    const { response } = prepareExternalActionResponseV2({ request: envelope, binding, executedMachineId: 'machine',
      execution, material: opened.material, randomBytes: tweetnacl.randomBytes });
    expect(openExternalActionResponseV2({ envelope: response, request: envelope, binding, material })).toEqual(execution);
    expect(openExternalActionResponseV2({ envelope: response, request: envelope, binding,
      material: { type: 'contentRoot', contentRoot: sessionDataKey } })).toBeNull();
    for (const change of [{ credentialId: '22222222-2222-4222-8222-222222222222' }, { actionId: 'session.input.result.get' as const },
      { target: { kind: 'session' as const, sessionId: 'another-session' } },
      { requestId: 'another-request' }, { requestEnvelopeDigest: 'A'.repeat(43) }]) {
      const moved = ExternalActionExecutionAuthorizationV1Schema.parse({
        ...sealed, binding: { ...sealed.binding, ...change },
      });
      expect(bootstrap.openExternalActionInvocationTransportKeyV1({
        ...recipient, authorization: moved, includeSessionMaterial: true,
      })).toBeNull();
    }
    expect(bootstrap.openExternalActionInvocationTransportKeyV1({
      ...recipient, installationXWing: installationXWingFixture(otherInstallation.secretKey), includeSessionMaterial: true,
    })).toBeNull();
    expect(() => seal(authorization, installed, null)).toThrow(expect.objectContaining({
      errorCode: 'installation_key_unbound',
    }));
    expect(() => seal(authorization, otherInstallation)).toThrow(expect.objectContaining({
      errorCode: 'installation_key_mismatch',
    }));
  });

  it('refuses a recovery secret in requester credentials', () => {
    const schema = bootstrap.SessionRequesterBootstrapCredentialsV1Schema;
    expect(schema.safeParse({ token: 'fixture-bearer' }).success).toBe(true);
    expect(schema.safeParse({ token: 'fixture-bearer', secret: Buffer.alloc(32, 8).toString('base64') }).success).toBe(false);
  });

  describe('Account keys', () => {
    const installation = tweetnacl.sign.keyPair();
    const recipient = { machineId: 'machine', installationId: 'installation', installationXWing: installationXWingFixture(installation.secretKey) };
    const key = () => encodeBase64(tweetnacl.randomBytes(32), 'base64');
    const keyed = [
      ['the content root', { rotatedContent: { contentRoot: key(), recoveryLocator: key() } }],
      ['the 0.2 key pair', { encryption: { publicKey: key(), machineKey: key() } }],
      ['the recovery secret', { secret: key() }],
    ] as const;
    const root = (custodianAccountId: string) => ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'signed-root', binding: {
      accountId: 'requester', custodianAccountId, authentication: { kind: 'account', tokenEpoch: 0 },
      serverIdentityId: 'home', machineId: 'machine', installationId: 'installation',
      accountEncryptionMode: 'e2ee', actionId: 'agents.models.list', requestId: 'list',
      requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine' },
    } });
    const purpose = { kind: 'external_action' } as const;
    const sealAction = (custodianAccountId: string, credentials: { token: string }) => bootstrap.sealExternalActionRequesterAccountContextV1({
      authorization: root(custodianAccountId), credentials, purpose, ...installationRecipientFixture(installation),
      ...(custodianAccountId === 'requester' ? { accountProofKeys: { contentRoot: tweetnacl.randomBytes(32) } }
        : { transportMaterial: { type: 'dataKey' as const, machineKey: tweetnacl.randomBytes(32) } }),
      randomBytes: tweetnacl.randomBytes });
    const sealStart = (credentials: { token: string }) => bootstrap.sealSessionRequesterBootstrapRpcRequestV1({
      request: { ...request, requesterBootstrap: { ...request.requesterBootstrap, credentials } },
      installationId: 'installation', ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });

    it.each(keyed)('never enter a box: %s is refused for an own and for another person\'s Machine', (_name, keys) => {
      const credentials = { token: 'fixture-bearer', ...keys };
      expect(() => sealAction('requester', credentials)).toThrow();
      expect(() => sealAction('custodian', credentials)).toThrow();
      expect(() => sealStart(credentials)).toThrow();
    });

    it.each(['requester', 'custodian'])('leave the sign-in alone in a box for a Machine of %s', custodian => {
      const opened = bootstrap.openExternalActionRequesterAccountContextV1({ ...recipient, authorization: sealAction(custodian, { token: 'fixture-bearer' }),
        purpose, serverIdentityId: 'home' });
      expect(opened).toEqual({ token: 'fixture-bearer' });
      expect(bootstrap.openSessionRequesterBootstrapRpcRequestV1({ ...recipient, request: sealStart({ token: 'fixture-bearer' }) })
        ?.requesterBootstrap.credentials).toEqual({ token: 'fixture-bearer' });
    });

    it.each(['requester', 'custodian'])('keep the content of a call out of the box only for the person\'s own Machine (%s)', custodian => {
      const authorization = root(custodian);
      const material = { type: 'dataKey' as const, machineKey: tweetnacl.randomBytes(32) };
      const { reviewedDeploymentInput, ...confirmed } = { actionId: authorization.binding.actionId, inputDigest: 'c'.repeat(43), requestId: 'request',
        accountId: 'requester', serverId: 'home', target: authorization.binding.target, reviewedDeploymentInput: { note: 'private-review' } };
      const invocation = bootstrap.ExternalActionRequesterInvocationV1Schema.parse({ caller: { kind: 'host' }, surface: 'ui',
        authority: 'present_user', presentUserConfirmation: { ...confirmed, reviewedDeploymentInput } });
      const opened = bootstrap.openExternalActionRequesterAccountContextV1({ ...recipient, purpose, serverIdentityId: 'home', includeInvocation: true,
        authorization: bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, purpose, invocation,
          credentials: { token: 'fixture-bearer' }, ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes,
          ...(custodian === 'requester' ? { accountProofKeys: { contentRoot: tweetnacl.randomBytes(32) } } : { transportMaterial: material }) }) });
      expect(opened?.invocation?.presentUserConfirmation).toEqual(custodian === 'requester' ? confirmed : { ...confirmed, reviewedDeploymentInput });
      if (custodian !== 'requester' || !opened?.invocation) return;

      const binding = { serverIdentityId: 'srv_home', accountId: 'requester', authentication: { kind: 'account' as const, tokenEpoch: 1 },
        actionId: 'session.list' as const, requestId: 'request', target: { kind: 'machine' as const, machineId: 'machine' } };
      const { content } = splitExternalActionInvocationContentV1(invocation);
      const envelope = sealExternalActionRequestV2({ projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, binding, material,
        writePolicy: predecessorPolicy, input: {}, invocationContent: content, randomBytes: tweetnacl.randomBytes });
      expect(JSON.stringify(envelope)).not.toContain('private-review');
      const received = openExternalActionRequestV2({ projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, envelope, binding, material });
      expect(received?.invocationContent).toEqual({ reviewedDeploymentInput });
      expect(joinExternalActionInvocationContentV1(opened.invocation, received!.invocationContent!)).toEqual(invocation);
      const { presentUserConfirmation: _none, ...unconfirmed } = invocation;
      expect(joinExternalActionInvocationContentV1(unconfirmed, received!.invocationContent!)).toBeNull();
    });

    it('refuses to seal an own encrypted request without a key to make its proof', () => {
      expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ authorization: root('requester'), purpose,
        credentials: { token: 'fixture-bearer' }, ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes }))
        .toThrow(expect.objectContaining({ code: 'requester_account_material_unavailable', effectAttempted: false }));
    });

    it('make a proof that belongs to one exact request', () => {
      const contentRoot = tweetnacl.randomBytes(32);
      const contentKey = tweetnacl.randomBytes(32);
      const authorization = root('requester');
      const open = (binding: Partial<typeof authorization.binding> = {}) => {
        const exact = ExternalActionExecutionAuthorizationV1Schema.parse({ ...authorization, binding: { ...authorization.binding, ...binding } });
        const opened = bootstrap.openExternalActionRequesterAccountContextV1({ ...recipient, purpose, serverIdentityId: 'home', includeInvocation: true,
          authorization: bootstrap.sealExternalActionRequesterAccountContextV1({ authorization: exact, purpose, credentials: { token: 'fixture-bearer' },
            accountProofKeys: { contentRoot }, ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes }) });
        if (!opened) throw new Error('Expected the sealed request');
        return opened.provenRequest;
      };
      const { request: received, proof } = open();
      const verify = (request: unknown, accepts: AccountProofKeysV1) => verifyRequesterAccountKeyProofV1({ request, proof, accepts });
      expect(verify(received, { contentRoot })).toBe(true);
      expect(verify(received, { contentKey })).toBe(false);
      expect(verify(received, { contentRoot: contentKey })).toBe(false);
      expect(verify(received, {})).toBe(false);
      expect(verifyRequesterAccountKeyProofV1({ request: received, proof: undefined, accepts: { contentRoot } })).toBe(false);
      for (const change of [{ requestId: 'another-request' }, { requestEnvelopeDigest: 'b'.repeat(43) }, { actionId: 'session.open' as const }]) {
        expect(verify(open(change).request, { contentRoot }), JSON.stringify(change)).toBe(false);
      }
      const start = bootstrap.proveSessionRequesterRequestV1(bootstrap.SessionRequesterBootstrapRpcRequestV1Schema.parse(request) as Parameters<typeof bootstrap.readProvenSessionRequesterRequestV1>[0], { contentRoot });
      const started = bootstrap.readProvenSessionRequesterRequestV1(start);
      expect(verifyRequesterAccountKeyProofV1({ ...started, proof: started.proof, accepts: { contentRoot } })).toBe(true);
      expect(verifyRequesterAccountKeyProofV1({ request: { ...(started.request as object), input: { ...request.input, directory: { kind: 'path', path: '/other' } } },
        proof: started.proof, accepts: { contentRoot } })).toBe(false);
    });

    it('refuses an encrypted Action for another person\'s Machine without its one-request key', () => {
      expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ authorization: root('custodian'), purpose,
        credentials: { token: 'fixture-bearer' }, ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes }))
        .toThrow(expect.objectContaining({ code: 'requester_account_material_unavailable', effectAttempted: false }));
    });

    // An approval packs the sign-in again for the stored request; the computer cannot make that request's key anew.
    it.each(['this request', 'another request', 'another installation'] as const)('packs a stored request that carries a key sealed for %s, and only its own key opens', sealedFor => {
      const { requesterAccountContext: _context, ...stored } = sealAction('custodian', { token: 'fixture-bearer' });
      const other = tweetnacl.sign.keyPair();
      const authorization = sealedFor === 'this request' ? stored
        : sealedFor === 'another request' ? { ...stored, binding: { ...stored.binding, requestId: 'another-request' } }
          : { ...stored, invocationTransportKey: bootstrap.sealExternalActionRequesterAccountContextV1({ authorization: root('custodian'), purpose,
            credentials: { token: 'fixture-bearer' }, ...installationRecipientFixture(other), randomBytes: tweetnacl.randomBytes,
            transportMaterial: { type: 'dataKey', machineKey: tweetnacl.randomBytes(32) } }).invocationTransportKey };
      const packed = bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, purpose,
        credentials: { token: 'fixture-bearer' }, ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
      expect(packed.invocationTransportKey).toEqual(authorization.invocationTransportKey);
      expect(packed.requesterAccountContext).toBeDefined();
      const opened = bootstrap.openExternalActionInvocationTransportKeyV1({ ...recipient, serverIdentityId: 'home', authorization: packed });
      if (sealedFor === 'this request') expect(opened).not.toBeNull();
      else expect(opened).toBeNull();
    });
  });

  it('opens teardown data only for the signed retained copy and recipient installation', () => {
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'signed-root', binding: {
      accountId: 'requester', custodianAccountId: 'requester', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: 'controller', installationId: 'controller-install',
      accountEncryptionMode: 'e2ee', actionId: 'projects.worker.copy.retire', requestId: 'retire',
      requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'controller' },
    } });
    const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse({ v: 1,
      source: { v: 1, phase: 'prepare', operationId: 'sync', accountServerId: 'home',
        sourceMachineId: 'controller', sourceRootPath: '/source', sourceContext: { callerAuthority: 'present_user',
          machineAdmission: { actorAccountId: 'requester', custodianAccountId: 'requester', machineId: 'controller',
            installationId: 'controller-install', role: 'manage', encryptionMode: 'e2ee' } } },
      sourceWriter: { machineId: 'controller', installationId: 'controller-install' },
      target: { v: 1, phase: 'remove', operationId: 'sync', accountServerId: 'home', targetMachineId: 'worker', targetRootPath: '/copy' },
    });
    const policy = { v: 1 as const, selection: 'all_files' as const, extraIgnorePatterns: [], extraIncludePatterns: [] };
    const request = WorkspaceSyncCommittedCopyTargetV1Schema.parse({ actionReceiptId: 'retire', actionInput: {
      workspace: { serverId: 'home', refId: 'source-ref' }, machineId: 'controller',
      expectedRelationship: { v: 1, relationshipId: 'relationship', controllerMachineId: 'controller',
        alphaWorkspaceRefId: 'source-ref', betaWorkspaceRefId: 'copy-ref', mode: 'keep_synced', enabled: true,
        contentPolicy: { ...policy, policyDigest: computeWorkspaceSyncPolicyDigest(policy) }, createdAtMs: 1, updatedAtMs: 1 },
      removeTargetCopy: { workspaceRefId: 'copy-ref', rootFingerprint: 'a'.repeat(64) },
    } });
    const receiver = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
    const route = { routing, request, machineId: 'worker', installationId: 'worker-install' };
    const project = { serverId: 'home', projectId: 'app' };
    const data = { project, organization: null, acceptedSetup: { kind: 'ready' as const },
      trust: { reviewedEffectDigest: 'effect' },
      selectedEnvironment: { SECRET: 'invocation-only' } };
    const seal = (data: bootstrap.RetainedCheckoutTeardownDataV1) => bootstrap.sealRetainedCheckoutTeardownV1({
      ...route, authorization, data, ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes,
    });
    const sealed = seal(data);
    const read = { ...route, authorization: sealed, installationXWing: installationXWingFixture(receiver.secretKey) };
    expect(JSON.stringify(sealed)).not.toContain('invocation-only');
    expect(bootstrap.openRetainedCheckoutTeardownV1(read)).toEqual({ data });
    expect(bootstrap.openRetainedCheckoutTeardownV1({ ...read, installationId: 'replacement-install' })).toBeNull();
    expect(bootstrap.openRetainedCheckoutTeardownV1({ ...read, authorization: { ...sealed, token: 'another-root' } })).toBeNull();
    expect(bootstrap.openRetainedCheckoutTeardownV1({ ...read, routing: {
      ...routing, target: { ...routing.target, targetRootPath: '/different-copy' },
    } })).toBeNull();
    expect(bootstrap.openRetainedCheckoutTeardownV1({ ...read, authorization: seal({
      ...data, project: { ...project, serverId: 'another-home' },
    }) })).toBeNull();
  });

  it.each(['confirmed', 'unconfirmed', 'automation', 'other-person', 'unknown-person', 'different-child'] as const)(
    'carries exact native child confirmation only from its admitted present person (%s)', async scenario => {
    const parentActionId = 'ui.voice_global.history.clear';
    const childActionId = 'session.delete';
    const childInput = { sessionId: 'active-history' };
    const target = { kind: 'machine' as const, machineId: 'own-machine' };
    const port = createHostReviewedChildPortV1({ actionId: parentActionId, input: {},
      context: { actionCaller: { kind: 'host' }, surface: scenario === 'automation' ? 'agent' : 'ui',
        authority: scenario === 'automation' ? 'account_automation' : 'present_user',
        serverId: 'home', runtimeAccountId: 'requester', externalActionTarget: target,
        actionRequestId: 'clear-history', presentUserApproval: recordPresentUserApprovalV1({
          actionId: parentActionId, input: {}, requestId: 'clear-history',
          ...(scenario === 'unknown-person' ? {} : {
            decidingAccountId: scenario === 'other-person' ? 'another-person' : 'requester' }) }),
        ...(scenario === 'confirmed' ? { presentUserConfirmation: {
          actionId: parentActionId, requestId: 'clear-history', accountId: 'requester', serverId: 'home', target,
          inputDigest: recordPresentUserApprovalV1({ actionId: parentActionId, input: {}, requestId: 'clear-history' }).inputDigest,
        } } : {}) },
      plan: { children: [{ action: childActionId, role: 'delete' }] },
      ...(scenario === 'unconfirmed' ? {} : { reviewAdmitted: true as const,
        policies: [{ action: childActionId, role: 'delete', surface: 'ui' as const, requiredActionIds: [] }] }),
      execute: async (_input, context) => {
        const invocation = bootstrap.projectExternalActionRequesterInvocationV1({
          actionId: scenario === 'different-child' ? 'session.stop' : childActionId,
          context: { ...context, actionRequestId: 'delete-history' },
          account: { accountId: 'requester', serverId: 'home' }, target });
        if (scenario === 'confirmed') expect(invocation).toMatchObject({
          reviewedParent: { actionId: parentActionId, input: {} },
          presentUserConfirmation: { actionId: childActionId, requestId: 'delete-history',
            accountId: 'requester', serverId: 'home', target,
            inputDigest: recordPresentUserApprovalV1({ actionId: childActionId, input: childInput,
              requestId: 'delete-history' }).inputDigest } });
        else expect(invocation?.presentUserConfirmation).toBeUndefined();
        if (scenario === 'confirmed') {
          const receiving = { ...context, actionRequestId: 'delete-history',
            presentUserConfirmation: invocation?.presentUserConfirmation };
          expect(admitPresentUserConfirmationV1(childActionId, { sessionId: 'another-history' }, receiving)).toBeNull();
          expect(admitPresentUserConfirmationV1(childActionId, childInput, receiving)).not.toBeNull();
        }
        return { ok: true, result: null };
      } });
    expect(await port.invoke({ action: childActionId, role: 'delete', input: childInput })).toMatchObject({ ok: true });
  });
  it('refuses an encrypted Session requester without Account content material', () => {
    const receiver = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
    const target = { kind: 'machine', machineId: 'shared-machine' };
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'session-admission', binding: {
      accountId: 'requester', custodianAccountId: 'requester', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: target.machineId, installationId: 'installation', accountEncryptionMode: 'e2ee',
      actionId: 'session.spawn_new', requestId: 'create-session', requestEnvelopeDigest: 'a'.repeat(43), target,
    } });
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, credentials: { token: 'requester-fixture' },
      purpose: { kind: 'external_action' }, ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes }))
      .toThrow(expect.objectContaining({ code: 'requester_account_material_unavailable', effectAttempted: false }));
  });

  it('seals only the saved Describe operand and the selected Machine facts to a foreign installation', () => {
    const receiver = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
    const target = { kind: 'machine' as const, machineId: 'selected' };
    const actionId = 'providers.connections.describe';
    const requestId = 'describe-saved';
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'admission', binding: {
      accountId: 'requester', custodianAccountId: 'custodian', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: target.machineId, installationId: 'installation', accountEncryptionMode: 'e2ee',
      actionId, requestId, requestEnvelopeDigest: 'a'.repeat(43), target,
    } });
    const connectionId = 'pc_requested';
    const connection = { v: 1, id: connectionId, role: 'named', source: { kind: 'contribution', contributionKey: 'plugin/gateway' },
      deployment: { kind: 'external' }, displayName: 'Requester', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 };
    const selected = [{ endpointTemplateId: 'chat', baseUrl: 'https://selected.example/v1' }];
    const accountGrant = { v: 1, connectionId, connectionSecurityFingerprint: 'connection', confirmedAt: 2 };
    const machineGrant = { ...accountGrant, machineId: target.machineId, endpointSetFingerprint: 'endpoint' };
    const providerDescribeCatalog = ProviderConnectionsCatalogV1Schema.parse({
      ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
      connections: [{ ...connection, endpointOverridesByMachineId: { selected,
        other: [{ endpointTemplateId: 'chat', baseUrl: 'https://other.example/v1' },
          { endpointTemplateId: 'former', baseUrl: 'https://removed.example/v1' }],
        another: [{ endpointTemplateId: 'former', baseUrl: 'https://elsewhere.example/v1' },
          { endpointTemplateId: 'archive', baseUrl: 'https://archive.example/v1' }],
      } }, { ...connection, id: 'pc_other' }],
      accountGrants: [accountGrant], machineGrants: [machineGrant, { ...machineGrant, machineId: 'other' }],
      secretBindingsByConnectionId: { [connectionId]: { account: { key: 'account-ref' },
        byMachineId: { selected: { key: 'selected-ref' }, other: { key: 'other-ref' } } } },
    });
    const project = (input: unknown, root: string = actionId) => {
      const requesterPolicy = { input, requestId, settings: DEFAULT_ACTIONS_SETTINGS_V1, settingsVersion: 1 };
      const invocation = bootstrap.projectExternalActionRequesterInvocationV1({ actionId: root, target, requesterPolicy,
        account: { accountId: 'requester', serverId: 'home' },
        context: { actionCaller: { kind: 'host' }, authority: 'present_user', surface: 'cli' } });
      const operand = bootstrap.savedProviderDescribeTargetV1({ actionId: root, target, input });
      return operand && invocation && !('ok' in invocation)
        ? bootstrap.attachSavedProviderDescribeV1(invocation, providerDescribeCatalog, operand) : invocation;
    };
    const input = { machineId: target.machineId, connectionId };
    const invocation = project(input);
    if (!invocation || 'ok' in invocation) throw new Error('Expected requester invocation');
    const material = { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(5) };
    const seal = { authorization, invocation, material, ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes };
    const sealed = bootstrap.sealManagedControllerActionCodecV1(seal);
    expect(sealed).not.toHaveProperty('invocationTransportKey');
    expect(() => bootstrap.sealManagedControllerActionCodecV1({ ...seal, authorization: {
      ...authorization, binding: { ...authorization.binding, restrictedTarget: true },
    } })).toThrow(expect.objectContaining({ code: 'requester_account_material_unavailable', effectAttempted: false }));
    const recipient = { authorization: sealed, machineId: target.machineId, installationId: 'installation',
      serverIdentityId: 'home', installationXWing: installationXWingFixture(receiver.secretKey) };
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...recipient, purpose: { kind: 'external_action' } })).toBeNull();
    const opened = bootstrap.openManagedControllerActionCodecV1({ ...recipient, includeInvocation: true });
    expect(opened?.material).toEqual(material);
    expect(opened?.invocation?.requesterPolicy).toHaveProperty('providerDescribe', { connectionId, rows: [{
      connectionId, connection: { ...connection, endpointOverridesByMachineId: { selected } }, machineGrant,
      additionalEndpointTemplateIds: ['archive', 'former'],
      bindings: { account: { key: 'account-ref' }, byMachineId: { selected: { key: 'selected-ref' } } },
    }] });
    // The picker asks for every saved connection at once: the same facts, each for this Machine only.
    const all = project({ machineId: target.machineId });
    expect(all).toMatchObject({ requesterPolicy: { providerDescribe: { rows: [{ connectionId, machineGrant }, { connectionId: 'pc_other' }] } } });
    expect(JSON.stringify(all)).not.toMatch(/other-ref|other\.example/);
    for (const other of [project({ machineId: 'other', connectionId }), project({ machineId: 'other' }),
      project({ ...input, authoringPreview: { connectionId, contributionKey: 'plugin/gateway', displayName: null, selectedCandidateId: null } }),
      project(input, 'providers.probe')]) {
      expect(other).not.toHaveProperty('requesterPolicy.providerDescribe');
    }
  });

  it.each(['plain', 'e2ee'] as const)('retains one private Session defaults selection under its exact requester admission (%s)', accountEncryptionMode => {
    const receiver = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
    const target = { kind: 'machine' as const, machineId: 'shared-machine' };
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'session-admission', binding: {
      accountId: 'requester', custodianAccountId: 'custodian', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: target.machineId, installationId: 'installation', accountEncryptionMode,
      actionId: 'session.spawn_new', requestId: 'create-session', requestEnvelopeDigest: 'a'.repeat(43), target,
    } });
    const sessionCreationDefaults = { defaultPermissionMode: 'read-only' as const, context: {
      memberDefaults: { approvalProfileId: 'member-profile' },
      projectDefaults: { approvalProfileId: 'project-profile' },
      primaryTeamId: 'linked-team',
    }, managedPresetControllerAccess: { installationPublicKey: encodeBase64(receiver.publicKey, 'base64url'),
      custodian: { accountId: 'custodian' } }, authoredChoices: { sessionPlacement: SessionPlacementSelectionV1Schema.parse({
      kind: 'machine', target: { serverId: 'home', machineId: target.machineId },
      configuredSandbox: { kind: 'sandbox', configuredSandboxId: 'project-sandbox', lifecycle: 'fresh',
        provisioner: { pluginId: 'acme.sandbox', localId: 'isolated' }, presetId: 'sandbox-preset' },
      projectFiles: { kind: 'copy_once' },
    }) }, managedPresetAcquisition: ManagedMachineActionInputSchemasV1['machines.managed.acquire'].parse({
      selection: { kind: 'preset', homeId: 'home', id: 'selected-preset', revision: 3 },
      controller: { machineId: 'selected-controller', installationId: 'selected-installation' },
    }) };
    const invocation = bootstrap.projectExternalActionRequesterInvocationContextV1({
      actionCaller: { kind: 'host' }, surface: 'cli', authority: 'present_user', sessionCreationDefaults,
    });
    expect(invocation).toMatchObject({ sessionCreationDefaults });
    if (!invocation) throw new Error('Expected a private Session invocation');
    const sealed = bootstrap.sealExternalActionRequesterAccountContextV1({ authorization,
      credentials: { token: 'requester-token' }, invocation,
      ...(accountEncryptionMode === 'e2ee' ? { transportMaterial: { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(18) } } : {}),
      purpose: { kind: 'external_action' }, ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes });
    const input = { authorization: sealed, purpose: { kind: 'external_action' as const }, machineId: target.machineId,
      installationId: 'installation', serverIdentityId: 'home', installationXWing: installationXWingFixture(receiver.secretKey), includeInvocation: true as const };
    expect(bootstrap.openExternalActionRequesterAccountContextV1(input)).toMatchObject({
      credentials: { token: 'requester-token' }, invocation: { sessionCreationDefaults },
    });
    for (const binding of [
      { ...sealed.binding, accountId: 'another-requester' },
      { ...sealed.binding, requestEnvelopeDigest: 'b'.repeat(43) },
      { ...sealed.binding, requestId: 'another-session' },
    ]) expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input, authorization: { ...sealed, binding } })).toBeNull();
    expect(bootstrap.ExternalActionRequesterInvocationV1Schema.safeParse({ ...invocation,
      sessionCreationDefaults: { ...sessionCreationDefaults, approvalProfileIsTeamOrGroupDerived: true } }).success).toBe(false);
  });

  it.each([undefined, 'requester', 'another-person'] as const)(
    'projects only the requester approval as an invocation confirmation (%s)', decidingAccountId => {
    const actionId = 'machines.agentIsolation.set';
    const target = { kind: 'machine' as const, machineId: 'computer' };
    const review = recordPresentUserApprovalV1({ actionId, input: { serverId: 'home', machineId: target.machineId, enabled: true },
      requestId: 'isolate', reviewDigest: 'b'.repeat(43), ...(decidingAccountId ? { decidingAccountId } : {}) });
    const invocation = bootstrap.projectExternalActionRequesterInvocationV1({ actionId,
      context: { surface: 'cli', authority: 'present_user', actionCaller: { kind: 'host' }, presentUserApproval: review },
      account: { accountId: 'requester', serverId: 'home' }, target });
    if (decidingAccountId === 'another-person') {
      expect(invocation).toBeNull();
    } else {
      expect(invocation?.presentUserConfirmation).toEqual({ actionId, inputDigest: review.inputDigest,
        reviewDigest: review.reviewDigest, requestId: 'isolate', accountId: 'requester', serverId: 'home', target });
    }
  });

  it('relays the confirmed Session Send without changing the plugin caller or its other Actions', () => {
    const account = { accountId: 'requester', serverId: 'home' };
    const target = { kind: 'machine' as const, machineId: 'machine' };
    const caller = { kind: 'plugin' as const, pluginId: 'acme.agent', contributionLocalId: 'send' };
    const context = { surface: 'plugin' as const, authority: 'account_automation' as const, actionCaller: caller,
      presentUserSessionSend: 'clicked-session' };
    expect(bootstrap.projectExternalActionRequesterInvocationV1({ actionId: 'session.message.send', context, account, target }))
      .toEqual({ caller, surface: 'plugin', authority: 'account_automation', presentUserSessionSend: 'clicked-session' });
    expect(bootstrap.projectExternalActionRequesterInvocationV1({ actionId: 'action.spec.get', context, account, target }))
      .toEqual({ caller, surface: 'plugin', authority: 'account_automation' });
  });

  it('retains the Agent Session and restricts it to Account automation in a private requester invocation', () => {
    const caller = { kind: 'session', sessionId: 'requester-session', starterDepth: 2, turnDepth: 3 } as const;
    const invocation = bootstrap.projectExternalActionRequesterInvocationContextV1({
      actionCaller: caller, surface: 'agent', authority: 'account_automation', callerPermissionMode: 'read-only',
    });
    expect(invocation).toEqual({ caller, surface: 'agent', authority: 'account_automation', callerPermissionMode: 'read-only' });
    expect(bootstrap.ExternalActionRequesterInvocationV1Schema.safeParse({
      ...invocation, authority: 'present_user',
    }).success).toBe(false);
  });

  it('keeps the projected workspace write restriction on a requester invocation', () => {
    const invocation = bootstrap.ExternalActionRequesterInvocationV1Schema.parse({
      caller: { kind: 'host' }, surface: 'mcp', authority: 'account_automation', workspaceWrites: 'deny',
    });
    expect(invocation.workspaceWrites).toBe('deny');
  });

  it.each(['own_account', 'unknown', 'other_account', 'other_home', 'terminal', 'api', 'session', 'workflow', 'plugin', 'transport_plugin'] as const)(
    'qualifies private host attribution against its admitted credential (%s)', kind => {
    const invocation = bootstrap.ExternalActionRequesterInvocationV1Schema.parse({
      caller: kind === 'plugin' ? { kind: 'plugin', pluginId: 'acme.agent', contributionLocalId: 'write' } : { kind: 'host' },
      surface: 'mcp', authority: 'account_automation', actionRequestAttributionV1: {
        requestRef: 'person-input', requester: kind === 'unknown' ? null : {
          accountId: kind === 'other_account' ? 'other-person' : 'person',
          serverId: kind === 'other_home' ? 'srv_other' : 'srv_home',
        }, persona: { serverId: 'srv_home', sessionId: 'original-session' }, origin: null,
      },
    });
    const result = bootstrap.admitExternalActionRequesterInvocationAttributionV1(invocation, {
      accountId: 'person', serverIdentityId: 'srv_home',
      ...(kind === 'api' ? {} : { authentication: { kind: kind === 'terminal' ? 'terminal' : 'account' } }),
      ...(kind === 'session' ? { sessionActionOrigin: { caller: { kind: 'session', sessionId: 'agent-session' } } } : {}),
      ...(kind === 'workflow' ? { workflowActionOrigin: { runId: 'workflow-run' } } : {}),
    }, kind === 'transport_plugin' ? { kind: 'plugin' } : invocation.caller);
    expect(result).toEqual(kind === 'own_account' || kind === 'unknown'
      ? { ok: true, actionRequestAttributionV1: invocation.actionRequestAttributionV1 } : { ok: false });
  });

  it.each((['plain', 'e2ee'] as const).flatMap((accountEncryptionMode) =>
    (['account', 'api'] as const).flatMap((requesterKind) =>
      [undefined, SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1.apply.role, 'other_admitted_setup_role'].map((role) => ({ accountEncryptionMode, requesterKind, role })))))(
    'carries only a bound codec for an admitted shared setup child ($accountEncryptionMode/$requesterKind/$role)', ({ accountEncryptionMode, requesterKind, role }) => {
    const receiver = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(31));
    const target = { kind: 'machine' as const, machineId: 'shared-machine' };
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'scoped-setup-leaf', binding: {
      accountId: 'requester', custodianAccountId: 'custodian', ...(requesterKind === 'account'
        ? { authentication: { kind: 'account', tokenEpoch: 1 } }
        : { principalId: 'requester', credentialId: 'scoped-pat', grant: API_TOKEN_FULL_GRANT_V1 }),
      serverIdentityId: 'home', machineId: target.machineId, installationId: 'installation', accountEncryptionMode,
      actionId: 'machines.setup.apply', requestId: 'native-child', requestEnvelopeDigest: 'a'.repeat(43), target,
      admittedMachineRole: 'manage', workflowActionOrigin: { runId: 'accepted-run', requestId: 'native-child',
        ...(role ? { reviewedChild: { actionId: SESSION_SPAWN_MACHINE_SETUP_CHILDREN_V1.apply.action,
          role, inputDigest: 'b'.repeat(43) } } : {}) },
    } });
    const material = { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(22) };
    const sealInput = { authorization, material, ...installationRecipientFixture(receiver),
      randomBytes: tweetnacl.randomBytes, ...(role ? { machineSetupAppBlockIds: ['app-0-0'] } : {}) };
    const sealed = bootstrap.sealManagedControllerActionCodecV1(sealInput);
    const input = { authorization: sealed, machineId: target.machineId, installationId: 'installation',
      serverIdentityId: 'home', installationXWing: installationXWingFixture(receiver.secretKey) };
    expect(bootstrap.openManagedControllerActionCodecV1(input)).toEqual(material);
    expect(bootstrap.openManagedControllerActionCodecV1({ ...input, includeInvocation: true })).toEqual({
      material, ...(role ? { machineSetupAppBlockIds: ['app-0-0'] } : {}),
    });
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input, purpose: { kind: 'external_action' } })).toBeNull();
    expect(bootstrap.openManagedControllerActionCodecV1({ ...input, authorization: { ...sealed,
      binding: { ...sealed.binding, admittedMachineRole: 'use' } } })).toBeNull();
    expect(bootstrap.openManagedControllerActionCodecV1({ ...input, installationId: 'another-installation' })).toBeNull();
    const genericWorkflow = { ...authorization, binding: { ...authorization.binding, workflowActionOrigin: undefined } };
    expect(() => bootstrap.sealManagedControllerActionCodecV1({ authorization: genericWorkflow, material,
      ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes })).toThrow();
  });

  it.each(['ui', 'voice', 'cli'] as const)('carries one native operation confirmation in the existing exact installation-sealed invocation (%s)', surface => {
    const receiver = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(11));
    const target = { kind: 'machine' as const, machineId: 'computer' };
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'confirmed-operation', binding: {
      accountId: 'person', custodianAccountId: 'person', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: target.machineId, installationId: 'installation', accountEncryptionMode: 'plain',
      actionId: 'machines.setup.apply', requestId: 'install', requestEnvelopeDigest: 'a'.repeat(43), target,
    } });
    const invocation = { caller: { kind: 'host' as const }, surface, authority: 'present_user' as const,
      reviewedParent: WorkflowApprovedOperationParentV1Schema.parse({ actionId: 'machines.managed.acquire', input: { selection: { homeId: 'home' } } }),
      presentUserConfirmation: { actionId: 'machines.setup.apply' as const, inputDigest: 'b'.repeat(43), requestId: 'install',
        accountId: 'person', serverId: 'home', target } };
    const sealed = bootstrap.sealExternalActionRequesterAccountContextV1({ authorization,
      credentials: { token: 'fixture-person-credential' }, invocation,
      purpose: { kind: 'external_action' }, ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes });
    const opened = { authorization: sealed, purpose: { kind: 'external_action' as const }, machineId: target.machineId,
      installationId: 'installation', serverIdentityId: 'home', installationXWing: installationXWingFixture(receiver.secretKey), includeInvocation: true as const };
    expect(bootstrap.openExternalActionRequesterAccountContextV1(opened)?.invocation).toEqual(invocation);
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...opened, authorization: { ...sealed,
      binding: { ...sealed.binding, requestId: 'another-operation' } } })).toBeNull();
    expect(bootstrap.ExternalActionRequesterInvocationV1Schema.safeParse({ ...invocation,
      surface: 'mcp', authority: 'account_automation' }).success).toBe(false);
    const { presentUserConfirmation: _confirmation, ...reviewedInvocation } = invocation;
    expect(bootstrap.ExternalActionRequesterInvocationV1Schema.safeParse({ ...reviewedInvocation,
      caller: { kind: 'plugin', pluginId: 'acme.fixture', contributionLocalId: 'inspect' },
      surface: 'plugin', authority: 'account_automation' }).success).toBe(false);
    for (const surface of ['agent', 'mcp'] as const) expect(bootstrap.ExternalActionRequesterInvocationV1Schema.safeParse({
      ...invocation, surface }).success).toBe(false);
    expect(bootstrap.ExternalActionRequesterInvocationV1Schema.safeParse({ ...invocation, reviewedParent: undefined,
      caller: { kind: 'plugin', pluginId: 'acme.fixture', contributionLocalId: 'inspect' },
      surface: 'plugin', authority: 'account_automation' }).success).toBe(false);
    expect(bootstrap.ExternalActionRequesterInvocationV1Schema.safeParse({ ...invocation, authority: 'account_automation' }).success).toBe(false);
  });
  it.each(['ui', 'voice', 'plugin'] as const)('retains only a Plugin action.invoke confirmation on a person surface (%s)', surface => {
    const invocation = { caller: { kind: 'plugin' as const, pluginId: 'acme.picker', contributionLocalId: 'assignee' },
      surface, authority: 'account_automation' as const, presentUserConfirmation: {
        actionId: 'action.invoke' as const, inputDigest: 'b'.repeat(43), requestId: 'picker-commit',
        accountId: 'person', serverId: 'home', target: { kind: 'machine' as const, machineId: 'selected' },
      } };
    expect(bootstrap.ExternalActionRequesterInvocationV1Schema.parse(invocation)).toEqual(invocation);
    for (const surface of ['cli', 'mcp', 'agent', 'api', 'rpc'] as const) expect(
      bootstrap.ExternalActionRequesterInvocationV1Schema.safeParse({ ...invocation, surface }).success).toBe(false);
    expect(bootstrap.ExternalActionRequesterInvocationV1Schema.safeParse({ ...invocation, authority: 'present_user' }).success).toBe(false);
    expect(bootstrap.ExternalActionRequesterInvocationV1Schema.safeParse({ ...invocation,
      presentUserConfirmation: { ...invocation.presentUserConfirmation, actionId: 'machines.setup.apply' } }).success).toBe(false);
    expect(bootstrap.ExternalActionRequesterInvocationV1Schema.safeParse({ ...invocation,
      reviewedParent: { actionId: 'action.invoke', input: {} } }).success).toBe(false);
  });
  it.each(['machines.managed.acquire', 'workflow.run.start'] as const)('opens a managed creation child only under its exact Home continuation and invocation digest (%s)', parentActionId => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
    const parent = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'parent-home-proof', binding: {
      accountId: 'requester', custodianAccountId: 'company', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'srv_home', machineId: 'controller', installationId: 'controller-installation', accountEncryptionMode: 'e2ee',
      actionId: parentActionId, requestId: 'create', requestEnvelopeDigest: 'a'.repeat(43),
      target: { kind: 'machine', machineId: 'controller',
        ...(parentActionId === 'workflow.run.start' ? { project: { machineId: 'controller', directory: '/repo' } } : {}) },
    } });
    const material = { type: 'dataKey' as const, machineKey: tweetnacl.randomBytes(32) };
    const binding = { serverIdentityId: 'srv_home', accountId: 'requester', authentication: { kind: 'account' as const, tokenEpoch: 1 },
      actionId: 'machines.setup.plan', requestId: 'create', target: { kind: 'machine' as const, machineId: 'guest' } };
    const continuation = { managedId: 'managed', creationRequestId: 'create', expectedIntentRevision: 3 };
    const envelope = bootstrap.sealManagedCreationActionCodecV1({ authorization: parent, actionId: 'machines.setup.plan', continuation,
      envelope: sealExternalActionRequestV2({ writePolicy: predecessorPolicy, projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, binding, input: { homeId: 'srv_home', machineId: 'guest' }, material, randomBytes: tweetnacl.randomBytes }),
      recipient: { machineId: 'guest', ...installationRecipientAnswerFixture(installation, 'guest-installation') }, kem,
      material, randomBytes: tweetnacl.randomBytes });
    const authorization = { ...parent, token: 'child-home-proof', binding: { ...parent.binding, ...binding,
      machineId: 'guest', installationId: 'guest-installation', custodianAccountId: 'requester',
      requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
      managedContinuation: { ...continuation, controller: { machineId: 'controller', installationId: 'controller-installation' },
        acquireRequestEnvelopeDigest: parent.binding.requestEnvelopeDigest } } };
    const input = { authorization, envelope, machineId: 'guest', installationId: 'guest-installation',
      serverIdentityId: 'srv_home', installationXWing: installationXWingFixture(installation.secretKey) };
    expect(bootstrap.openManagedCreationActionCodecV1(input)).toEqual(material);
    expect(openExternalActionRequestV2({ projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, envelope, binding, material })?.input).toEqual({ homeId: 'srv_home', machineId: 'guest' });
    expect(bootstrap.openManagedCreationActionCodecV1({ ...input, includeInvocation: true })).toEqual({ material });
    for (const changed of [
      { ...authorization.binding, managedContinuation: undefined },
      { ...authorization.binding, actionId: 'session.send_message' },
      { ...authorization.binding, accountId: 'company', custodianAccountId: 'company' },
      { ...authorization.binding, serverIdentityId: 'other-home' },
      ...[{ controller: undefined }, { controller: { machineId: 'replaced-controller', installationId: 'controller-installation' } },
        { acquireRequestEnvelopeDigest: 'b'.repeat(43) }, { expectedIntentRevision: 4 }, { managedId: 'other' }]
        .map(change => ({ ...authorization.binding, managedContinuation: { ...authorization.binding.managedContinuation, ...change } })),
    ]) expect(bootstrap.openManagedCreationActionCodecV1({ ...input, authorization: { ...authorization, binding: changed } })).toBeNull();
    expect(bootstrap.openManagedCreationActionCodecV1({ ...input, installationId: 'replaced-installation' })).toBeNull();
    expect(bootstrap.openManagedCreationActionCodecV1({ ...input, machineId: 'other-guest' })).toBeNull();
    const substituted = { ...envelope, payload: { t: 'encrypted' as const, c: `${envelope.payload.c}changed` } };
    // Even a newly signed outer digest cannot rebind the installed box to another payload.
    expect(bootstrap.openManagedCreationActionCodecV1({ ...input, envelope: substituted, authorization: { ...authorization,
      binding: { ...authorization.binding, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(substituted) } } })).toBeNull();
    expect(bootstrap.openManagedControllerActionCodecV1({ ...input, authorization: { ...authorization,
      requesterAccountContext: envelope.managedCreationCodec } })).toBeNull();
  });
  it('accepts the closed installed codec carrier on a sealed managed creation child', () => {
    expect(ExternalActionRequestEnvelopeV2Schema.safeParse({ v: 2, requestId: 'child', target: { kind: 'machine', machineId: 'guest' },
      payload: { t: 'encrypted', c: 'sealed' }, managedCreationCodec: { kind: 'installation_sealed_v1',
        installationId: 'guest-installation', ciphertext: encodeBase64(new Uint8Array(100), 'base64url') } }).success).toBe(true);
  });
  it('continues the original Session birth tag only through its qualified installed guest', () => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(21));
    const controller = { machineId: 'controller', installationId: 'controller-installation' };
    const actionId = 'session.spawn_new';
    const parent = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'root-home-proof', binding: {
      accountId: 'requester', custodianAccountId: 'company', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'srv_home', ...controller, accountEncryptionMode: 'plain', actionId, requestId: 'create',
      requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: controller.machineId },
      sessionPresetAcquisition: { controller, selection: { kind: 'preset', homeId: 'srv_home', id: 'preset', revision: 1 },
        admission: { preset: { id: 'preset', homeId: 'srv_home', revision: 1, owner: { kind: 'account', accountId: 'company' },
          controller, contentEncryptionMode: 'plain' }, presetContent: { content: { t: 'plain', v: {} }, recipients: [] }, delegated: true } },
    } });
    const recipient = { machineId: 'guest', ...installationRecipientAnswerFixture(installation, 'guest-installation') };
    const managedContinuation = { managedId: 'managed', creationRequestId: 'create', expectedIntentRevision: 3 };
    const target = { kind: 'machine' as const, machineId: recipient.machineId };
    const rawEnvelope = ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId: 'create', target, input: {} });
    const sessionCreationTag = deriveSessionCreationTagV1({ callerCreationNamespace: 'user',
      creationKey: SessionCreationKeyV1Schema.parse('original-session-key') });
    const seal = { authorization: parent, actionId, continuation: managedContinuation, envelope: rawEnvelope,
      recipient, kem, sessionCreationTag, randomBytes: tweetnacl.randomBytes } as const;
    const envelope = bootstrap.sealManagedCreationActionCodecV1(seal);
    const authorization = { v: 1, token: 'guest-home-proof', binding: {
      accountId: parent.binding.accountId, authentication: { kind: 'account', tokenEpoch: 1 },
      custodianAccountId: parent.binding.accountId, accountEncryptionMode: 'plain', serverIdentityId: parent.binding.serverIdentityId,
      machineId: recipient.machineId, installationId: recipient.installationId, actionId, requestId: 'create', target,
      requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
      managedContinuation: { ...managedContinuation, controller, acquireRequestEnvelopeDigest: parent.binding.requestEnvelopeDigest },
    } };
    const open = { authorization, envelope, machineId: recipient.machineId, installationId: recipient.installationId,
      serverIdentityId: parent.binding.serverIdentityId, installationXWing: installationXWingFixture(installation.secretKey), includeInvocation: true } as const;
    expect(bootstrap.openManagedCreationActionCodecV1(open)).toEqual({ material: null, sessionCreationTag });
    expect(() => bootstrap.sealManagedCreationActionCodecV1({ ...seal, sessionCreationTag: undefined })).toThrow('managed_creation_codec_root_mismatch');
    expect(() => bootstrap.sealManagedCreationActionCodecV1({ ...seal, authorization: { ...parent,
      binding: { ...parent.binding, sessionPresetAcquisition: undefined } } })).toThrow('managed_creation_codec_root_mismatch');
    expect(bootstrap.openManagedCreationActionCodecV1({ ...open, authorization: { ...authorization, binding: { ...authorization.binding,
      managedContinuation: { ...authorization.binding.managedContinuation, expectedIntentRevision: 4 } } } })).toBeNull();
  });
  it.each(['home', 'computer'] as const)('opens a start on a new computer only for who manages it (%s)', managedBy => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(22));
    const caller = { machineId: 'caller', installationId: 'caller-installation' };
    const actionId = 'session.spawn_new';
    const selection = { kind: 'preset', homeId: 'srv_home', id: 'preset', revision: 1 };
    const parent = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'root-home-proof', binding: {
      accountId: 'owner', custodianAccountId: 'owner', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'srv_home', ...caller, accountEncryptionMode: 'plain', actionId, requestId: 'create',
      requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: caller.machineId },
      sessionPresetAcquisition: { selection, ...(managedBy === 'home' ? { madeBy: 'home' } : { controller: caller }),
        admission: { preset: { id: 'preset', homeId: 'srv_home', revision: 1, owner: { kind: 'account', accountId: 'owner' },
          ...(managedBy === 'home' ? {} : { controller: caller }), contentEncryptionMode: 'plain' },
        presetContent: { content: { t: 'plain', v: {} }, recipients: [] }, delegated: false } },
    } });
    const recipient = { machineId: 'guest', ...installationRecipientAnswerFixture(installation, 'guest-installation') };
    const continuation = { managedId: 'managed', creationRequestId: 'create', expectedIntentRevision: 0 };
    const target = { kind: 'machine' as const, machineId: recipient.machineId };
    const sessionCreationTag = deriveSessionCreationTagV1({ callerCreationNamespace: 'user',
      creationKey: SessionCreationKeyV1Schema.parse('agent-start') });
    const envelope = bootstrap.sealManagedCreationActionCodecV1({ authorization: parent, actionId, continuation, recipient, kem, sessionCreationTag,
      envelope: ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId: 'create', target, input: {} }), randomBytes: tweetnacl.randomBytes });
    // The Home's own row says who manages the computer: nobody, or the computer that signed the creation.
    const open = (controller: typeof caller | undefined) => bootstrap.openManagedCreationActionCodecV1({ envelope,
      machineId: recipient.machineId, installationId: recipient.installationId, serverIdentityId: 'srv_home',
      installationXWing: installationXWingFixture(installation.secretKey), includeInvocation: true, authorization: { v: 1, token: 'guest-home-proof', binding: {
        accountId: 'owner', authentication: { kind: 'account', tokenEpoch: 1 }, custodianAccountId: 'owner', accountEncryptionMode: 'plain',
        serverIdentityId: 'srv_home', machineId: recipient.machineId, installationId: recipient.installationId, actionId, requestId: 'create', target,
        requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
        managedContinuation: { ...continuation, ...(controller ? { controller } : {}), acquireRequestEnvelopeDigest: parent.binding.requestEnvelopeDigest },
      } } });
    expect(open(managedBy === 'home' ? undefined : caller)).toEqual({ material: null, sessionCreationTag });
    expect(open(managedBy === 'home' ? caller : undefined)).toBeNull();
    expect(open({ machineId: 'other', installationId: 'other-installation' })).toBeNull();
  });
  it.each((['plain', 'e2ee'] as const).flatMap(mode =>
    (['machines.managed.acquire', 'machines.managed.bootstrap.retry', 'machines.managed.inspect'] as const)
      .map(actionId => ({ mode, actionId }))))('retains signed source custody for an own-Account $mode guest during $actionId', ({ mode, actionId }) => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(19));
    const target = { kind: 'machine' as const, machineId: 'guest' };
    const requestId = actionId === 'machines.managed.acquire' ? 'create' : 'recovery';
    const parent = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'own-source-proof', binding: {
      accountId: 'requester', custodianAccountId: 'requester', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'srv_home', machineId: 'controller', installationId: 'controller-installation', accountEncryptionMode: mode,
      actionId, requestId, requestEnvelopeDigest: 'a'.repeat(43),
      target: { kind: 'machine', machineId: 'controller' },
    } });
    const binding = { serverIdentityId: 'srv_home', accountId: 'requester', authentication: { kind: 'account' as const, tokenEpoch: 1 },
      actionId: 'machines.agentIsolation.preview', requestId, target };
    const requestInput = { serverId: 'srv_home', machineId: 'guest', enabled: true };
    const material = mode === 'e2ee' ? { type: 'dataKey' as const, machineKey: tweetnacl.randomBytes(32) } : undefined;
    const base = material ? sealExternalActionRequestV2({ writePolicy: predecessorPolicy, projectMachineRuntimeDemand: projectExternalActionMachineRuntimeDemandV1, binding, input: requestInput, material, randomBytes: tweetnacl.randomBytes })
      : ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId, target, input: requestInput });
    const continuation = { managedId: 'managed', creationRequestId: 'create', expectedIntentRevision: 3 };
    const reviewedParent = WorkflowApprovedOperationParentV1Schema.parse({ actionId: parent.binding.actionId,
      input: { selection: { kind: 'preset', homeId: 'srv_home', id: 'preset', revision: 1 } } });
    const invocation = { caller: { kind: 'host' as const }, surface: 'ui' as const, authority: 'present_user' as const };
    if (actionId === 'machines.managed.inspect') for (const denied of ['machines.setup.adminAccess.set', 'machines.setup.plan', 'session.spawn_new'] as const)
      expect(() => bootstrap.sealManagedCreationActionCodecV1({ authorization: parent, actionId: denied, continuation,
        envelope: base, recipient: { machineId: 'guest', ...installationRecipientAnswerFixture(installation, 'guest-installation') }, kem, randomBytes: tweetnacl.randomBytes })).toThrow();
    const envelope = bootstrap.sealManagedCreationActionCodecV1({ authorization: parent, actionId: 'machines.agentIsolation.preview',
      continuation, invocation, reviewedParent, envelope: base,
      recipient: { machineId: 'guest', ...installationRecipientAnswerFixture(installation, 'guest-installation') }, kem,
      ...(material ? { material } : {}), randomBytes: tweetnacl.randomBytes });
    const authorization = { ...parent, token: 'own-guest-proof', binding: { ...parent.binding, ...binding,
      machineId: 'guest', installationId: 'guest-installation', requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope),
      managedContinuation: { ...continuation, controller: { machineId: 'controller', installationId: 'controller-installation' },
        acquireRequestEnvelopeDigest: parent.binding.requestEnvelopeDigest } } };
    const input = { authorization, envelope, machineId: 'guest', installationId: 'guest-installation', serverIdentityId: 'srv_home',
      installationXWing: installationXWingFixture(installation.secretKey), includeInvocation: true as const };
    // The guest's existing Account material owner opens E2EE content. Only a
    // foreign controller's established codec needs to transfer a fresh key.
    expect(bootstrap.openManagedCreationActionCodecV1(input)).toEqual({ material: null, invocation, reviewedParent });
    expect(bootstrap.openManagedCreationActionCodecV1({ ...input, authorization: { ...authorization,
      binding: { ...authorization.binding, accountId: 'another-account', custodianAccountId: 'another-account' } } })).toBeNull();
    expect(bootstrap.openManagedCreationActionCodecV1({ ...input, authorization: { ...authorization,
      binding: { ...authorization.binding, managedContinuation: { ...authorization.binding.managedContinuation,
        acquireRequestEnvelopeDigest: 'b'.repeat(43) } } } })).toBeNull();
    expect(bootstrap.openManagedCreationActionCodecV1({ ...input, machineId: 'another-guest' })).toBeNull();
    if (envelope.v === 1) {
      const changed = { ...envelope, input: { ...requestInput, enabled: false } };
      expect(bootstrap.openManagedCreationActionCodecV1({ ...input, envelope: changed,
        authorization: { ...authorization, binding: { ...authorization.binding,
          requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(changed) } } })).toBeNull();
    }
    if (mode === 'plain') expect(envelope).toMatchObject({ v: 1, input: requestInput });
  });
  it.each(['machines.managed.acquire', 'machines.managed.credentials.install',
    'machines.services.list', 'machines.services.discovery', 'machines.services.detail'] as const)('refuses requester credential custody for foreign %s', actionId => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(12));
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'managed-root', binding: {
      accountId: 'requester', custodianAccountId: 'company', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: 'controller', installationId: 'controller-installation', accountEncryptionMode: 'plain',
      actionId, requestId: 'create', requestEnvelopeDigest: 'a'.repeat(43),
      ...(actionId === 'machines.managed.credentials.install' ? { managedAdmission: { actionId, input: {
        homeId: 'home', managedId: 'managed', sessionId: 'session', bindingKey: 'binding',
        expectedResourceRevision: 1, expectedSourceRevision: 'source', expectedProviderTicket: 'ticket',
      } } } : {}),
      target: { kind: 'machine', machineId: 'controller' },
    } });
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ authorization,
      credentials: { token: 'requester-private-bearer' }, purpose: { kind: 'external_action' },
      ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes })).toThrow();
  });
  it.each(['plain', 'e2ee'].flatMap(accountEncryptionMode => ['machines.managed.acquire', 'machines.managed.credentials.install',
    'machines.managed.cancel', 'machines.managed.setup.skip', 'machines.managed.resize',
    'machines.services.list', 'machines.services.discovery', 'machines.services.detail']
    .map(actionId => ({ accountEncryptionMode, actionId }))))('seals only an invocation codec for $actionId ($accountEncryptionMode)', ({ accountEncryptionMode, actionId }) => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(13));
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-managed-root', binding: {
      accountId: 'requester', custodianAccountId: 'company', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: 'controller', installationId: 'controller-installation', accountEncryptionMode,
      actionId, requestId: 'create', requestEnvelopeDigest: 'a'.repeat(43),
      ...(actionId === 'machines.managed.credentials.install' ? { managedAdmission: { actionId, input: {
        homeId: 'home', managedId: 'managed', sessionId: 'session', bindingKey: 'binding',
        expectedResourceRevision: 1, expectedSourceRevision: 'source', expectedProviderTicket: 'ticket',
      } } } : {}),
      ...(actionId === 'machines.managed.cancel' || actionId === 'machines.managed.setup.skip'
        ? { managedAdmission: { actionId, input: { homeId: 'home', managedId: 'managed', expectedIntentRevision: 0 } } } : {}),
      ...(actionId === 'machines.managed.resize' ? { managedAdmission: { actionId,
        input: { homeId: 'home', managedId: 'managed', size: { cpuCores: 4 } } } } : {}),
      target: { kind: 'machine', machineId: 'controller' },
    } });
    const material = { type: 'dataKey' as const, machineKey: tweetnacl.randomBytes(32) };
    const sealed = bootstrap.sealManagedControllerActionCodecV1({ authorization, material,
      ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
    const input = { authorization: sealed, machineId: 'controller', installationId: 'controller-installation',
      serverIdentityId: 'home', installationXWing: installationXWingFixture(installation.secretKey) };
    expect(bootstrap.openManagedControllerActionCodecV1(input)).toEqual(material);
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input, purpose: { kind: 'external_action' } })).toBeNull();
    expect(bootstrap.openManagedControllerActionCodecV1({ ...input, includeInvocation: true })).toEqual({ material });
    for (const changed of [{ ...input, machineId: 'other' }, { ...input, installationId: 'other' },
      { ...input, serverIdentityId: 'other' }, { ...input, authorization: { ...sealed, token: 'different-root' } }]) {
      expect(bootstrap.openManagedControllerActionCodecV1(changed)).toBeNull();
    }
    if (actionId === 'machines.managed.resize') {
      const { managedAdmission: _admission, ...bindingWithoutAdmission } = authorization.binding;
      expect(() => bootstrap.sealManagedControllerActionCodecV1({ authorization: { ...authorization, binding: bindingWithoutAdmission },
        material, ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes })).toThrow();
      expect(bootstrap.openManagedControllerActionCodecV1({ ...input,
        authorization: { ...sealed, binding: bindingWithoutAdmission } })).toBeNull();
    }
    for (const actionId of ['notifications.notify_me', 'action.operations.list', 'action.operations.get',
      'machines.services.logs.read', 'machines.services.watch', 'machines.services.unwatch']) {
      const changed = { ...authorization, binding: { ...authorization.binding, actionId } };
      expect(() => bootstrap.sealManagedControllerActionCodecV1({ authorization: changed, material,
        ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes })).toThrow();
      expect(bootstrap.openManagedControllerActionCodecV1({ ...input, authorization: { ...sealed, binding: changed.binding } })).toBeNull();
    }
  });
  it.each(['machines.setup.plan', 'machines.setup.apply', 'machines.setup.remove'] as const)('seals %s target Plan custody only to its exact native read and installed receiver', actionId => {
    const receiver = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(11));
    const sourceMachineId = actionId === 'machines.setup.remove' ? 'receiver' : 'controller';
    const sourceInstallationId = actionId === 'machines.setup.remove' ? 'receiver-installation' : 'controller-installation';
    const appOperands = actionId === 'machines.setup.remove' ? {} : { appChildren: [{
      sourceIndex: 0, itemIndex: 0, actionId: 'deployments.deploy', input: {
        serverId: 'home', environmentId: 'environment', expectedRevision: 1, targetLinkId: 'runtime',
        expectedTargetLinkRevision: 1, requestKey: 'deploy', contentArtifactId: 'receipt', contentHeaderVersion: 1, contentBodyVersion: 1,
      },
    }] };
    const params = { homeId: 'home', machineId: 'receiver', mode: 'effects',
      sources: [{ kind: 'direct', setup: { scripts: [{ body: 'echo reviewed' }] } }],
      ...appOperands,
      ...(actionId === 'machines.setup.remove' ? { removeItemKeys: [] } : {}) };
    const rootInput = actionId === 'machines.setup.remove'
      ? { homeId: 'home', machineId: sourceMachineId, sources: params.sources, desiredRevision: 3, removeItemKeys: [], removalPlans: [] }
      : { homeId: 'home', machineId: sourceMachineId, targets: [actionId === 'machines.setup.apply'
        ? { homeId: 'home', machineId: 'receiver', sources: params.sources, desiredRevision: 3, recipePlans: [], ...appOperands } : params] };
    const envelope = ExternalActionRequestEnvelopeV1Schema.parse({ v: 1, requestId: 'plan',
      target: { kind: 'machine', machineId: sourceMachineId }, input: ManagedMachineActionInputSchemasV1[actionId].parse(rootInput) });
    expect(readMachineSetupPlanChildInputV1({ rootActionId: actionId, rootInput: envelope.input,
      machineId: 'receiver', input: params })).toEqual(params);
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'setup-root', binding: {
      accountId: 'bob', custodianAccountId: 'owner', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: sourceMachineId, installationId: sourceInstallationId, accountEncryptionMode: 'plain',
      actionId, requestId: 'plan', requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope), target: envelope.target,
    } });
    const purpose = { kind: 'machine_rpc', method: RPC_METHODS.MACHINE_SETUP_PLAN,
      params,
      recipient: { machineId: 'receiver', installationId: 'receiver-installation' } } as const;
    const credentials = { token: 'bob-private' };
    const sealed = bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, credentials, purpose,
      ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes });
    const input = { authorization: sealed, purpose, machineId: 'receiver', installationId: 'receiver-installation',
      serverIdentityId: 'home', installationXWing: installationXWingFixture(receiver.secretKey) };
    expect(bootstrap.openExternalActionRequesterAccountContextV1(input)).toEqual(credentials);
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input,
      purpose: { ...purpose, params: { ...purpose.params, mode: 'check' } } })).toBeNull();
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input, machineId: 'other' })).toBeNull();
    if (actionId !== 'machines.setup.remove') {
      const { appChildren: _reviewedApps, ...unreviewedParams } = params;
      expect(readMachineSetupPlanChildInputV1({ rootActionId: actionId, rootInput: envelope.input,
        machineId: 'receiver', input: unreviewedParams })).toBeNull();
      expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input,
        purpose: { ...purpose, params: unreviewedParams } })).toBeNull();
    }
    for (const changed of [{ ...purpose, method: RPC_METHODS.MACHINE_SETUP_REMOVE },
      { ...purpose, recipient: { ...purpose.recipient, machineId: 'other' } },
      { ...purpose, params: { ...purpose.params, homeId: 'other' } }]) {
      expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, credentials, purpose: changed,
        ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes })).toThrow();
    }
  });
  it('seals an original deployment root only for its exact referenced child job and installed receiver', () => {
    const receiver = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(9));
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'deployment-root', binding: {
      accountId: 'bob', custodianAccountId: 'owner', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: 'controller', installationId: 'controller-installation', accountEncryptionMode: 'plain',
      actionId: 'deployments.deploy', requestId: 'deploy', requestEnvelopeDigest: 'a'.repeat(43), deploymentChildRoot: true,
      target: { kind: 'machine', machineId: 'controller' },
    } });
    const job = DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'member', actionId: 'deployments.deploy',
      input: { serverId: 'home', environmentId: 'environment', targetLinkId: 'link', expectedRevision: 1,
        expectedTargetLinkRevision: 1, requestKey: 'request', contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 },
      machineId: 'receiver', installationId: 'receiver-installation', phase: 'activate',
      selectedDeploymentId: 'deployment', deploymentId: 'deployment', actionOperationId: 'operation' });
    const purpose = { kind: 'machine_rpc', method: 'daemon.deployments.child.v1', params: job,
      recipient: { machineId: job.machineId, installationId: job.installationId } } as const;
    const credentials = { token: 'bob-private' };
    const sealed = bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, credentials, purpose,
      ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes });
    const input = { authorization: sealed, purpose, machineId: job.machineId, installationId: job.installationId,
      serverIdentityId: 'home', installationXWing: installationXWingFixture(receiver.secretKey) };
    expect(sealed.binding).toEqual(authorization.binding);
    expect(bootstrap.openExternalActionRequesterAccountContextV1(input)).toEqual(credentials);
    for (const changed of [{ ...job, actionOperationId: 'other' }, { ...job, deploymentId: 'other' },
      { ...job, selectedDeploymentId: 'other' }, { ...job, installationId: 'retired' }]) {
      expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input, purpose: { ...purpose, params: changed } })).toBeNull();
    }
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, credentials,
      purpose: { ...purpose, recipient: { ...purpose.recipient, installationId: 'retired' } },
      ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes })).toThrow();
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, credentials,
      purpose: { ...purpose, params: { ...job, actionId: 'deployments.rollback' } },
      ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes })).toThrow();
  });
  it('keeps read-only builder preparation and first-deploy cleanup on their exact original deployment root', () => {
    const receiver = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(10));
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'deployment-root', binding: {
      accountId: 'bob', custodianAccountId: 'owner', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: 'controller', installationId: 'controller-installation', accountEncryptionMode: 'plain',
      actionId: 'deployments.deploy', requestId: 'deploy', requestEnvelopeDigest: 'a'.repeat(43), deploymentChildRoot: true,
      target: { kind: 'machine', machineId: 'controller' },
    } });
    const input = { serverId: 'home', environmentId: 'environment', targetLinkId: 'link' };
    const placement = { v: 1, actionId: 'deployments.deploy', machineId: 'receiver', installationId: 'receiver-installation' } as const;
    const jobs = [{ ...placement, kind: 'prepare', input, expectedRevision: 1, expectedTargetLinkRevision: 1 },
      { ...placement, kind: 'member', input: { ...input, expectedRevision: 1, expectedTargetLinkRevision: 1,
        requestKey: 'request', contentArtifactId: 'candidate', contentHeaderVersion: 1, contentBodyVersion: 1 },
      phase: 'cleanup', selectedDeploymentId: 'deployment', deploymentId: 'deployment', actionOperationId: 'operation' }];
    for (const fixture of jobs) {
      const params = DeploymentChildRpcV1Schema.parse(fixture);
      const purpose = { kind: 'machine_rpc', method: 'daemon.deployments.child.v1', params,
        recipient: { machineId: placement.machineId, installationId: placement.installationId } } as const;
      const credentials = { token: 'bob-private' };
      const sealed = bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, credentials, purpose,
        ...installationRecipientFixture(receiver), randomBytes: tweetnacl.randomBytes });
      expect(bootstrap.openExternalActionRequesterAccountContextV1({ authorization: sealed, purpose,
        machineId: placement.machineId, installationId: placement.installationId,
        serverIdentityId: 'home', installationXWing: installationXWingFixture(receiver.secretKey) })).toEqual(credentials);
    }
  });
  it('retains the reviewed second-opinion root when sealing exact public spawn custody to its selected installation', () => {
    const recipient = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(7));
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'opinion-root', binding: {
      accountId: 'bob', custodianAccountId: 'source-owner', authentication: { kind: 'account', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: 'source', installationId: 'source-installation', accountEncryptionMode: 'plain',
      actionId: 'discussion.second_opinion.start', requestId: 'opinion', requestEnvelopeDigest: 'a'.repeat(43),
      target: { kind: 'machine', machineId: 'source' },
    } });
    const purpose = { kind: 'machine_rpc', method: RPC_METHODS.SESSION_SPAWN_NEW, params: request.input,
      recipient: { machineId: 'machine', installationId: 'recipient-installation' } } as const;
    const credentials = { token: 'bob-private' };
    const sealed = bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, credentials, purpose,
      ...installationRecipientFixture(recipient), randomBytes: tweetnacl.randomBytes });
    const input = { authorization: sealed, purpose, machineId: 'machine', installationId: 'recipient-installation',
      serverIdentityId: 'home', installationXWing: installationXWingFixture(recipient.secretKey) };
    expect(sealed.binding).toEqual(authorization.binding);
    expect(bootstrap.openExternalActionRequesterAccountContextV1(input)).toEqual(credentials);
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input, purpose: { ...purpose,
      params: { ...request.input, directory: { kind: 'path', path: '/unreviewed' } } } })).toBeNull();
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input, purpose: { ...purpose,
      method: RPC_METHODS.SPAWN_HAPPY_SESSION } })).toBeNull();
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, credentials,
      purpose: { ...purpose, method: RPC_METHODS.SPAWN_HAPPY_SESSION },
      ...installationRecipientFixture(recipient), randomBytes: tweetnacl.randomBytes })).toThrow();
  });
  it.each(['projects.script.run', 'localServices.launcher.start'] as const)('seals %s Sync preparation only to its named controller and exact request while retaining the worker root', actionId => {
    const worker = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(4));
    const controller = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(5));
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'finite-root', binding: {
      accountId: 'bob', custodianAccountId: 'owner', authentication: { kind: 'terminal', tokenEpoch: 1 },
      serverIdentityId: 'home', machineId: 'worker', installationId: 'worker-installation', accountEncryptionMode: 'plain',
      actionId, requestId: 'run', requestEnvelopeDigest: 'a'.repeat(43),
      target: { kind: 'machine', machineId: 'worker' },
    } });
    const purpose = { kind: 'workspace_sync_prepare', controller: { machineId: 'controller', installationId: 'controller-installation' },
      request: { sourceWorkspaceRefId: 'source', targetWorkspaceRefId: 'target' } } as const;
    const credentials = { token: 'bob-private' };
    const sealed = bootstrap.sealExternalActionRequesterAccountContextV1({ authorization, credentials, purpose,
      ...installationRecipientFixture(controller), randomBytes: tweetnacl.randomBytes });
    expect(sealed.binding).toEqual(authorization.binding);
    expect(sealed.requesterAccountContext?.installationId).toBe('controller-installation');
    const input = { authorization: sealed, purpose, machineId: 'controller', installationId: 'controller-installation',
      serverIdentityId: 'home', installationXWing: installationXWingFixture(controller.secretKey) };
    expect(bootstrap.openExternalActionRequesterAccountContextV1(input)).toEqual(credentials);
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input, purpose: { ...purpose,
      request: { ...purpose.request, targetWorkspaceRefId: 'substituted' } } })).toBeNull();
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input, purpose: { ...purpose,
      request: { ...purpose.request, sourceWorkspaceRefId: 'substituted' } } })).toBeNull();
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input,
      installationId: 'another-installation' })).toBeNull();
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...input, purpose: { kind: 'external_action' },
      machineId: 'worker', installationId: 'worker-installation', installationXWing: installationXWingFixture(worker.secretKey) })).toBeNull();
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ authorization: { ...authorization,
      binding: { ...authorization.binding, actionId: 'projects.open' } }, credentials, purpose,
      ...installationRecipientFixture(controller), randomBytes: tweetnacl.randomBytes })).toThrow();
  });
  it('seals a read-only handoff preflight without transfer custody and refuses changed Session input', () => {
    const preflight = { kind: 'requester_session_handoff_preflight_bootstrap_v1', input: {
      sessionId: 'same-session', sourceMachineId: 'source', targetMachineId: 'machine',
      sourceSessionStorageMode: 'persisted', targetPath: '/destination',
    }, requesterBootstrap: request.requesterBootstrap } as const;
    const seal = Reflect.get(bootstrap, 'sealSessionRequesterHandoffPreflightBootstrapRpcRequestV1');
    const open = Reflect.get(bootstrap, 'openSessionRequesterHandoffPreflightBootstrapRpcRequestV1');
    expect(typeof seal).toBe('function');
    expect(typeof open).toBe('function');
    if (typeof seal !== 'function' || typeof open !== 'function') throw new Error('Missing private preflight carrier');
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const sealed = seal({ request: preflight, installationId: 'installation',
      ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
    expect(JSON.stringify(sealed)).not.toContain(request.requesterBootstrap.credentials.token);
    const read = (value: unknown, installationId = 'installation') => open({ request: value, machineId: 'machine',
      installationId, installationXWing: installationXWingFixture(installation.secretKey) });
    expect(read(sealed)).toEqual(preflight);
    expect(read(sealed, 'replacement')).toBeNull();
    expect(read({ ...sealed, input: { ...preflight.input, sessionId: 'another-session' } })).toBeNull();
    expect(bootstrap.openSessionRequesterHandoffBootstrapRpcRequestV1({ request: sealed, machineId: 'machine',
      installationId: 'installation', installationXWing: installationXWingFixture(installation.secretKey) })).toBeNull();
  });
  it('seals the existing-Session handoff on the same installed-key carrier without changing its identity', () => {
    const handoff = { kind: 'requester_session_handoff_bootstrap_v1', input: {
      handoffId: 'handoff', operationId: 'operation', sessionId: 'same-session',
      sourceMachineId: 'source', targetMachineId: 'machine', sourceSessionStorageMode: 'persisted',
      negotiatedTransportStrategy: 'server_routed_stream', targetPath: '/destination', endpointCandidates: [],
    }, requesterBootstrap: request.requesterBootstrap } as const;
    const seal = Reflect.get(bootstrap, 'sealSessionRequesterHandoffBootstrapRpcRequestV1');
    const open = Reflect.get(bootstrap, 'openSessionRequesterHandoffBootstrapRpcRequestV1');
    expect(typeof seal).toBe('function');
    expect(typeof open).toBe('function');
    if (typeof seal !== 'function' || typeof open !== 'function') throw new Error('Missing private handoff carrier');
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const recipient = installationRecipientFixture(installation);
    const executorKeyPin = { machineId: 'machine', installationKeyFingerprint: computeMachineInstallationKeyFingerprintV1(installation.publicKey) };
    const randomBytes = vi.fn(tweetnacl.randomBytes);
    expect(() => seal({ request: handoff, installationId: 'installation', ...recipient, executorKeyPin, randomBytes,
      installationXWing: installationRecipientFixture(tweetnacl.sign.keyPair()).installationXWing }))
      .toThrow(expect.objectContaining({ errorCode: 'installation_key_mismatch', effectAttempted: false }));
    expect(randomBytes).not.toHaveBeenCalled();
    const sealed = seal({ request: handoff, installationId: 'installation', ...recipient, executorKeyPin, randomBytes });
    expect(JSON.stringify(sealed)).not.toContain(request.requesterBootstrap.credentials.token);
    const read = (value: unknown, installationId = 'installation', installationPrivateKey = installation.secretKey) =>
      open({ request: value, machineId: 'machine', installationId, installationXWing: installationXWingFixture(installationPrivateKey) });
    expect(read(sealed)).toEqual(handoff);
    expect(read(sealed, 'replacement')).toBeNull();
    expect(read(sealed, 'installation', tweetnacl.sign.keyPair().secretKey)).toBeNull();
    expect(read({ ...sealed, input: { ...handoff.input, sessionId: 'different-session' } })).toBeNull();
    expect(read({ ...sealed, input: { ...handoff.input, sourceMachineId: 'different-source' } })).toBeNull();
    expect(SessionHandoffPrepareTargetRequestSchema.safeParse({ ...handoff.input, predecessorExtension: true }).success).toBe(true);
    expect(() => seal({ request: { ...handoff, input: { ...handoff.input, predecessorExtension: true } },
      installationId: 'installation', ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes })).toThrow();
    expect(bootstrap.openSessionRequesterBootstrapRpcRequestV1({ request: sealed, machineId: 'machine',
      installationId: 'installation', installationXWing: installationXWingFixture(installation.secretKey) })).toBeNull();
  });
  it.each(['retain', 'retire'] as const)('seals %s Workflow custody on the existing private installation carrier', operation => {
    const scoped = { kind: 'requester_session_bootstrap_v1', scope: 'workflow_trigger',
      input: { executionTarget: { serverId: 'server', machineId: 'machine' }, scopeId: 'trigger-or-direct-run', automationId: 'automation', operation },
      requesterBootstrap: request.requesterBootstrap } as const;
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const sealed = bootstrap.sealSessionRequesterBootstrapRpcRequestV1({ request: scoped,
      installationId: 'installation', ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
    expect(bootstrap.SessionRequesterBootstrapRpcRequestV1Schema.safeParse(sealed).success).toBe(true);
    expect(JSON.stringify(sealed)).not.toContain(request.requesterBootstrap.credentials.token);
    const open = (value: unknown, installationId = 'installation') => bootstrap.openSessionRequesterBootstrapRpcRequestV1({
      request: value, machineId: 'machine', installationId, installationXWing: installationXWingFixture(installation.secretKey) });
    expect(open(sealed)).toEqual(scoped);
    expect(open(sealed, 'another-installation')).toBeNull();
    expect(open({ ...sealed, input: { ...scoped.input, scopeId: 'another-trigger' } })).toBeNull();
    expect(open({ ...sealed, input: { ...scoped.input, automationId: 'another-automation' } })).toBeNull();
    expect(open({ ...sealed, input: { ...scoped.input, operation: operation === 'retain' ? 'retire' : 'retain' } })).toBeNull();
    expect(open({ ...sealed, scope: 'session' })).toBeNull();
    // A schedule's own Workflow travels inside the same box, never beside it.
    const withWorkflow = { ...scoped, armedWorkflow: 'sealed-workflow' };
    const recipient = installationRecipientFixture(installation);
    const executorKeyPin = { machineId: 'machine', installationKeyFingerprint: computeMachineInstallationKeyFingerprintV1(installation.publicKey) };
    const randomBytes = vi.fn(tweetnacl.randomBytes);
    for (const request of [scoped, withWorkflow]) {
      expect(() => bootstrap.sealSessionRequesterBootstrapRpcRequestV1({ request, installationId: 'installation',
        ...recipient, executorKeyPin, randomBytes, installationXWing: installationRecipientFixture(tweetnacl.sign.keyPair()).installationXWing }))
        .toThrow(expect.objectContaining({ errorCode: 'installation_key_mismatch', effectAttempted: false }));
    }
    expect(randomBytes).not.toHaveBeenCalled();
    const carried = bootstrap.sealSessionRequesterBootstrapRpcRequestV1({ request: withWorkflow,
      installationId: 'installation', ...recipient, executorKeyPin, randomBytes });
    expect(carried).not.toHaveProperty('armedWorkflow');
    expect(bootstrap.SessionRequesterBootstrapRpcRequestV1Schema.safeParse(carried).success).toBe(true);
    expect(open(carried)).toEqual(withWorkflow);
    expect(open({ ...carried, armedWorkflow: 'another-workflow' })).toBeNull();
  });

  it('carries no requester sign-in bytes and opens only for the current exact installation and authored input', () => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const sealed = bootstrap.sealSessionRequesterBootstrapRpcRequestV1({ request,
      installationId: 'installation', ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
    expect(bootstrap.SessionRequesterBootstrapRpcRequestV1Schema.safeParse(sealed).success).toBe(true);
    expect(JSON.stringify(sealed)).not.toContain(request.requesterBootstrap.credentials.token);
    const open = (value: unknown, installationId = 'installation', installationPrivateKey = installation.secretKey) =>
      bootstrap.openSessionRequesterBootstrapRpcRequestV1({ request: value, machineId: 'machine', installationId, installationXWing: installationXWingFixture(installationPrivateKey) });
    expect(open(sealed)).toEqual(request);
    expect(open(sealed, 'replacement-installation')).toBeNull();
    expect(open(sealed, 'installation', tweetnacl.sign.keyPair().secretKey)).toBeNull();
    expect(open({ ...sealed, input: { ...request.input, directory: { kind: 'path', path: '/another' } } })).toBeNull();
    const ciphertext = sealed.requesterBootstrap.ciphertext;
    expect(open({ ...sealed, requesterBootstrap: { ...sealed.requesterBootstrap,
      ciphertext: `${ciphertext[0] === 'A' ? 'B' : 'A'}${ciphertext.slice(1)}` } })).toBeNull();
  });

  it('seals the Run key beside the guest sign-in for the admitted installation only', async () => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const recipient = await createXWingDraft11Recipient(new Uint8Array(32).fill(4));
    const otherInstallation = await createXWingDraft11Recipient(new Uint8Array(32).fill(5));
    const accountRecipient = await createXWingDraft11Recipient(new Uint8Array(32).fill(6));
    const contentRoot = new Uint8Array(32).fill(7);
    const runDataKey = new Uint8Array(32).fill(8);
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'signed-start', binding: {
      accountId: 'requester', custodianAccountId: 'custodian', authentication: { kind: 'account', tokenEpoch: 0 },
      serverIdentityId: 'home', machineId: 'machine', installationId: 'installation', accountEncryptionMode: 'e2ee',
      actionId: 'workflow.run.start', requestId: 'start', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine' },
      fullRequesterStart: true, workflowRequesterConfirmation: {
        runId: '11111111-1111-4111-8111-111111111111', inputDigest: 'b'.repeat(43),
        requesterDisclosure: { custodianAccountId: 'custodian', effectiveAccessClass: 'full' },
      },
    } });
    const credentials = { token: 'guest-sign-in', accountXWingPublicKey: encodeBase64(accountRecipient.publicKey) };
    const { DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1 } = await import('../../account/settings/sessionAgentSpawnPolicyV1.js');
    const { DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 } = await import('../../account/settings/sessionAgentStartAllowListsV1.js');
    const workflowRunBirth = { launchFacts: { policy: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, workDepthLimit: 3, allowLists: DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 }, runDataKey: encodeBase64(runDataKey),
      dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'workflow-run',
        contentRoot, dataKey: runDataKey, randomBytes: tweetnacl.randomBytes })) };
    const purpose = { kind: 'external_action' } as const;
    const input = { authorization, credentials, purpose, workflowRunBirth,
      transportMaterial: { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(9) },
      ...installationRecipientFixture(installation), installationXWing: { publicKey: recipient.publicKey, kem },
      randomBytes: tweetnacl.randomBytes };
    const sealed = bootstrap.sealExternalActionRequesterAccountContextV1(input);
    const route = { machineId: 'machine', installationId: 'installation', serverIdentityId: 'home',
      installationXWing: installationXWingFixture(installation.secretKey), purpose, includeInvocation: true } as const;
    const open = (candidate: typeof recipient) => bootstrap.openExternalActionRequesterAccountContextV1({ ...route,
      authorization: sealed, installationXWing: { recipient: candidate, kem } });
    expect(open(recipient)).toMatchObject({ credentials, workflowRunBirth });
    expect(open(otherInstallation)).toBeNull();
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...route, authorization: sealed })).toBeNull();
    // Neither half may go alone: the Run key without the guest's public key, or a sign-in without the Run key.
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ ...input, workflowRunBirth: undefined })).toThrow();
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ ...input, credentials: { token: credentials.token } })).toThrow();

    // A Plain Account has no Run key. A start signed as Plain never takes a Run key.
    const plainStart = ExternalActionExecutionAuthorizationV1Schema.parse({ ...authorization,
      binding: { ...authorization.binding, accountEncryptionMode: 'plain' } });
    const plain = { ...input, authorization: plainStart, credentials: { token: credentials.token },
      transportMaterial: undefined, workflowRunBirth: undefined };
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...route, installationXWing: { recipient, kem },
      authorization: bootstrap.sealExternalActionRequesterAccountContextV1(plain) })).toMatchObject({ credentials: plain.credentials });
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ ...plain, credentials, workflowRunBirth })).toThrow();
  });

  it('seals the accounts lent to a background Run for the admitted installation only', async () => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const recipient = await createXWingDraft11Recipient(new Uint8Array(32).fill(4));
    const start = (changed: object = {}) => ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'signed-start', binding: {
      accountId: 'requester', custodianAccountId: 'custodian', authentication: { kind: 'terminal', tokenEpoch: 0 },
      serverIdentityId: 'home', machineId: 'machine', installationId: 'installation', accountEncryptionMode: 'e2ee',
      actionId: 'execution.run.start', requestId: 'start', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine' },
      fullRequesterStart: true, ...changed,
    } });
    const runSignIns = { defaultsByAgentTargetKey: {}, accounts: [{ content: { refusal: 'access_only_expired' as const },
      account: { service: { pluginId: 'happier.connected-services', localId: 'openai-codex' }, accountId: 'bea-work' } }] };
    const purpose = { kind: 'external_action' } as const;
    const input = { authorization: start(), credentials: { token: 'guest-sign-in' }, purpose, runSignIns,
      transportMaterial: { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(9) },
      ...installationRecipientFixture(installation), installationXWing: { publicKey: recipient.publicKey, kem }, randomBytes: tweetnacl.randomBytes };
    const route = { authorization: bootstrap.sealExternalActionRequesterAccountContextV1(input), machineId: 'machine', installationId: 'installation',
      serverIdentityId: 'home', installationXWing: installationXWingFixture(installation.secretKey), purpose, includeInvocation: true } as const;
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...route, installationXWing: { recipient, kem } }))
      .toMatchObject({ credentials: input.credentials, runSignIns });
    expect(bootstrap.openExternalActionRequesterAccountContextV1(route)).toBeNull();
    // Without Home's mark the same request keeps the classical box, which never holds an account.
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ ...input, authorization: start({ fullRequesterStart: undefined }) })).toThrow();
    for (const changed of [{ accountEncryptionMode: 'plain' }, { custodianAccountId: 'requester' }, { restrictedTarget: true }, { actionId: 'execution.run.stop' }]) {
      expect(() => start(changed), JSON.stringify(changed)).toThrow();
    }
  });

  it('seals one Discussion key beside the guest sign-in only for a background Run the Home admitted', async () => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const recipient = await createXWingDraft11Recipient(new Uint8Array(32).fill(4));
    const accountRecipient = await createXWingDraft11Recipient(new Uint8Array(32).fill(6));
    const reviewDataKey = new Uint8Array(32).fill(8);
    const binding = { accountId: 'requester', custodianAccountId: 'custodian', authentication: { kind: 'account', tokenEpoch: 0 },
      serverIdentityId: 'home', machineId: 'machine', installationId: 'installation', accountEncryptionMode: 'e2ee',
      actionId: 'execution.run.start', requestId: 'start', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine' } };
    const signed = (changes: Record<string, unknown> = {}) => ExternalActionExecutionAuthorizationV1Schema.safeParse({ v: 1, token: 'signed-start',
      binding: { ...binding, fullRequesterStart: true, ...changes } });
    // The mark exists only for an encrypted person's own Run request to somebody else's computer.
    for (const changes of [{ accountEncryptionMode: 'plain' }, { custodianAccountId: 'requester' }, { restrictedTarget: true },
      { actionId: 'execution.run.stop' }]) expect(signed(changes).success, JSON.stringify(changes)).toBe(false);
    expect(signed({ actionId: 'review.new_round' }).success).toBe(true);
    const authorization = signed().data!;
    const unmarked = signed({ fullRequesterStart: undefined }).data!;
    const reviewRunKey = { discussionId: 'discussion', reviewDataKey: encodeBase64(reviewDataKey),
      dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'discussion',
        contentRoot: new Uint8Array(32).fill(7), dataKey: reviewDataKey, randomBytes: tweetnacl.randomBytes })) };
    const purpose = { kind: 'external_action' } as const;
    const input = { authorization, credentials: { token: 'guest-sign-in', accountXWingPublicKey: encodeBase64(accountRecipient.publicKey) },
      purpose, reviewRunKey, transportMaterial: { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(9) },
      ...installationRecipientFixture(installation), installationXWing: { publicKey: recipient.publicKey, kem }, randomBytes: tweetnacl.randomBytes };
    const sealed = bootstrap.sealExternalActionRequesterAccountContextV1(input);
    const route = { machineId: 'machine', installationId: 'installation', serverIdentityId: 'home',
      installationXWing: installationXWingFixture(installation.secretKey), purpose, includeInvocation: true } as const;
    const open = (value: unknown, installationXWing?: { recipient: typeof recipient; kem: typeof kem }) =>
      bootstrap.openExternalActionRequesterAccountContextV1({ ...route, authorization: value, ...(installationXWing ? { installationXWing } : {}) });
    expect(open(sealed, { recipient, kem })).toMatchObject({ credentials: input.credentials, reviewRunKey });
    expect(open(sealed)).toBeNull();
    // Never beside a request the Home didn't admit for it, when sealing and when opening.
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ ...input, authorization: unmarked })).toThrow();
    expect(open({ ...unmarked, requesterAccountContext: sealed.requesterAccountContext }, { recipient, kem })).toBeNull();
    // A key this Account did not wrap for itself is not one of its Discussions.
    expect(() => bootstrap.sealExternalActionRequesterAccountContextV1({ ...input,
      reviewRunKey: { ...reviewRunKey, dataEncryptionKey: encodeBase64(new Uint8Array(64).fill(1)) } })).toThrow();
  });

  it.each([
    { label: 'with their decision on another person\'s computer', changed: {}, admitted: true },
    { label: 'of a plain Account with that decision', changed: { accountEncryptionMode: 'plain' }, admitted: true },
    { label: 'beside any other Action', changed: { actionId: 'secrets.request' }, admitted: false },
    { label: 'to the person\'s own computer', changed: { custodianAccountId: 'requester', accountEncryptionMode: 'plain' }, admitted: false },
  ])('carries the answer to a requested secret $label: $admitted', ({ changed, admitted }) => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const request = { authorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'root', binding: {
      accountId: 'requester', custodianAccountId: 'custodian', authentication: { kind: 'account', tokenEpoch: 0 },
      serverIdentityId: 'home', machineId: 'machine', installationId: 'installation', accountEncryptionMode: 'e2ee',
      actionId: 'approval.request.decide', requestId: 'press', requestEnvelopeDigest: 'a'.repeat(43),
      target: { kind: 'machine', machineId: 'machine' }, ...changed } }),
      credentials: { token: 'guest-sign-in' }, purpose: { kind: 'external_action' as const },
      transportMaterial: 'accountEncryptionMode' in changed ? undefined
        : { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(9) },
      ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes };
    const secretAnswer = { value: 'typed-secret' };
    const seal = () => bootstrap.sealExternalActionRequesterAccountContextV1({ ...request, secretAnswer });
    if (!admitted) { expect(seal).toThrow(); return; }
    const sealed = seal();
    expect(JSON.stringify(sealed)).not.toContain(secretAnswer.value);
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ authorization: sealed, machineId: 'machine', installationId: 'installation',
      serverIdentityId: 'home', installationXWing: installationXWingFixture(installation.secretKey), purpose: request.purpose, includeInvocation: true }))
      .toMatchObject({ secretAnswer });
  });

  it.each([
    { label: 'on another person\'s computer', changed: {}, admitted: true },
    { label: 'for a plain Account', changed: { accountEncryptionMode: 'plain' }, admitted: false },
    { label: 'on the person\'s own computer', changed: { custodianAccountId: 'requester' }, admitted: false },
    { label: 'for an Action that is not about a Sync link', changed: { actionId: 'machines.managed.acquire' }, admitted: false },
  ])('carries the rows of one Sync link $label: $admitted', ({ changed, admitted }) => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const refs = ['source', 'target'].map(id => ({ id, serverId: 'home', machineId: id, rootPath: `/${id}`, createdAtMs: 1 }));
    const rows = { workspaceSyncRows: { workspaceRefs: refs } };
    const request = (actionId: string) => ({ authorization: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'root', binding: {
      accountId: 'requester', custodianAccountId: 'custodian', authentication: { kind: 'account', tokenEpoch: 0 },
      serverIdentityId: 'home', machineId: 'machine', installationId: 'installation', accountEncryptionMode: 'e2ee',
      actionId, requestId: 'press', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine' }, ...changed,
    } }), ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
    const open = { machineId: 'machine', installationId: 'installation', serverIdentityId: 'home',
      installationXWing: installationXWingFixture(installation.secretKey), includeInvocation: true as const };
    const material = { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(8) };
    const sealCreate = () => bootstrap.sealExternalActionRequesterAccountContextV1({ ...request('workspace.sync.relationship.create'),
      credentials: { token: 'bearer' }, purpose: { kind: 'external_action' }, transportMaterial: material, ...rows });
    const sealStop = () => bootstrap.sealManagedControllerActionCodecV1({ ...request('workspace.sync.relationship.terminate'),
      material, ...rows });
    if (!admitted) { expect(sealCreate).toThrow(); expect(sealStop).toThrow(); return; }
    expect(bootstrap.openExternalActionRequesterAccountContextV1({ ...open, authorization: sealCreate(),
      purpose: { kind: 'external_action' } })).toMatchObject(rows);
    expect(bootstrap.openManagedControllerActionCodecV1({ ...open, authorization: sealStop() })).toMatchObject(rows);
  });

  it('seals a Session birth to the installation X-Wing key and opens it only for its exact signed start', async () => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const recipient = await createXWingDraft11Recipient(new Uint8Array(32).fill(4));
    const otherRecipient = await createXWingDraft11Recipient(new Uint8Array(32).fill(5));
    const contentRoot = new Uint8Array(32).fill(6);
    const sessionDataKey = new Uint8Array(32).fill(7);
    const material = { type: 'dataKey' as const, machineKey: new Uint8Array(32).fill(8) };
    const signedStart = (requestId: string) => ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'signed-start', binding: {
      accountId: 'requester', custodianAccountId: 'custodian', authentication: { kind: 'account', tokenEpoch: 0 },
      serverIdentityId: 'home', machineId: 'machine', installationId: 'installation', accountEncryptionMode: 'e2ee',
      actionId: 'session.spawn_new', requestId, requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId: 'machine' },
      restrictedSessionSpawnCodec: true, restrictedSpawnBeforeActionSelection: [],
    } });
    const input = { authorization: signedStart('start'), material, ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes,
      restrictedSessionBirth: { sessionId: 'session', sessionDataKey: encodeBase64(sessionDataKey),
        dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'session', contentRoot,
          dataKey: sessionDataKey, randomBytes: tweetnacl.randomBytes })),
        ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({ material: { type: 'contentRoot', contentRoot }, randomBytes: tweetnacl.randomBytes,
          writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }), ownerMetadata: { v: 1, sessionId: 'session' } }) } };
    const sealed = bootstrap.sealManagedControllerActionCodecV1({ ...input, installationXWing: { publicKey: recipient.publicKey, kem } });
    // This start brings no sign-in, so of the person's Roles only the one it starts with goes to that computer.
    const sealValues = (startValues: Parameters<typeof bootstrap.sealManagedControllerActionCodecV1>[0]['startValues']) =>
      bootstrap.sealManagedControllerActionCodecV1({ ...input, startValues, installationXWing: { publicKey: recipient.publicKey, kem } });
    expect(sealValues({})).toBeDefined();
    const own = (roleId: string) => ({ roleId, role: { name: roleId, instructions: [], runsAs: { kind: 'session' as const },
      workspaceWrites: 'deny' as const, secondOpinion: 'off' as const, enabled: true } });
    const change = (roleId: string) => ({ status: 'ready' as const, overrides: { [roleId]: { roleId, workspaceWrites: 'allow' as const } } });
    const leftOut = { roleId: 'other', name: 'Other', reason: 'library_document' as const };
    expect(sealValues({ roles: { changes: change('scout'), own: { status: 'ready', entries: [own('scout')] }, leftOut: [] } })).toBeDefined();
    for (const second of [
      { changes: change('scout'), own: { status: 'ready' as const, entries: [own('scout'), own('other')] }, leftOut: [] },
      { changes: change('other'), own: { status: 'ready' as const, entries: [own('scout')] }, leftOut: [] },
      { changes: change('scout'), own: { status: 'ready' as const, entries: [] }, leftOut: [leftOut] },
    ]) expect(() => sealValues({ roles: second })).toThrow();
    const open = (authorization: typeof sealed, installationXWing?: { recipient: typeof recipient; kem: typeof kem }) =>
      bootstrap.openManagedControllerActionCodecV1({ authorization, machineId: 'machine', installationId: 'installation',
        serverIdentityId: 'home', installationXWing: installationXWingFixture(installation.secretKey), includeInvocation: true,
        ...(installationXWing ? { installationXWing } : {}) });
    expect(open(sealed, { recipient, kem })).toMatchObject({ restrictedSessionBirth: input.restrictedSessionBirth });
    expect(open(sealed)).toBeNull();
    expect(open(sealed, { recipient: otherRecipient, kem })).toBeNull();
    expect(open({ ...signedStart('another-start'), requesterAccountContext: sealed.requesterAccountContext }, { recipient, kem })).toBeNull();
  });

  it('recovers a bound Session from its Pending-only sealed bootstrap without a public launch recipe', () => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const boundRequest = { ...request, requesterBootstrap: { ...request.requesterBootstrap,
      sessionId: 'offline-session', sessionCreationDisposition: 'created' as const } };
    const sealed = bootstrap.sealSessionRequesterBootstrapRpcRequestV1({ request: boundRequest,
      installationId: 'installation', ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
    const open = (machineId = 'machine', installationId = 'installation', installationPrivateKey = installation.secretKey) =>
      bootstrap.openSessionRequesterBootstrapRpcRequestV1({ request: sealed.requesterBootstrap,
        machineId, installationId, installationXWing: installationXWingFixture(installationPrivateKey) });
    const opened = open()?.requesterBootstrap;
    expect(opened && 'sessionId' in opened ? {
      sessionId: opened.sessionId, sessionCreationDisposition: opened.sessionCreationDisposition,
    } : null).toEqual({ sessionId: 'offline-session', sessionCreationDisposition: 'created' });
    expect(open('another-machine')).toBeNull();
    expect(open('machine', 'replacement-installation')).toBeNull();
    expect(open('machine', 'installation', tweetnacl.sign.keyPair().secretKey)).toBeNull();
    expect(JSON.stringify(sealed.requesterBootstrap).includes(request.requesterBootstrap.credentials.token)).toBe(false);
    const unbound = bootstrap.sealSessionRequesterBootstrapRpcRequestV1({ request,
      installationId: 'installation', ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes });
    expect(bootstrap.openSessionRequesterBootstrapRpcRequestV1({ request: unbound.requesterBootstrap,
      machineId: 'machine', installationId: 'installation', installationXWing: installationXWingFixture(installation.secretKey) })).toBeNull();
  });

  it('seals a request for an installed Machine only to the key that Machine publishes in its own content', () => {
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(3));
    const boundRequest = { ...request, requesterBootstrap: { ...request.requesterBootstrap,
      sessionId: 'offline-session', sessionCreationDisposition: 'created' as const } };
    const seal = (executorKeyPin?: ReturnType<typeof bootstrap.readExecutorKeyPinFromMachineContentV1>) =>
      bootstrap.sealSessionRequesterBootstrapRpcRequestV1({ request: boundRequest, installationId: 'installation',
        ...installationRecipientFixture(installation), randomBytes: tweetnacl.randomBytes, executorKeyPin });
    const pin = (key: Uint8Array | null) => bootstrap.readExecutorKeyPinFromMachineContentV1({ machineId: 'machine', contentMode: 'e2ee',
      installationPublicKey: key && Buffer.from(key).toString('base64url') });
    expect(() => seal(pin(tweetnacl.sign.keyPair().publicKey))).toThrow(expect.objectContaining({ errorCode: 'installation_key_mismatch' }));
    expect(() => seal({ ...pin(installation.publicKey)!, installationXWingPublicKey:
      installationRecipientAnswerFixture(tweetnacl.sign.keyPair()).installationXWingPublicKey })).toThrow(
      expect.objectContaining({ errorCode: 'installation_key_mismatch' }));
    expect(() => seal(pin(null))).toThrow(expect.objectContaining({ errorCode: 'installation_key_unbound' }));
    for (const sealed of [seal(pin(installation.publicKey)), seal()]) {
      expect(bootstrap.openSessionRequesterBootstrapRpcRequestV1({ request: sealed.requesterBootstrap, machineId: 'machine',
        installationId: 'installation', installationXWing: installationXWingFixture(installation.secretKey) })?.requesterBootstrap)
        .toMatchObject({ sessionId: 'offline-session' });
    }
  });

  it("sends an encrypted guest's Off and Ask choices, without the profiles of their other computers", () => {
    const target = { kind: 'machine', machineId: 'machine' } as const;
    const settings = { v: 1 as const, actions: { 'session.message.send': { disabledSurfaces: ['agent' as const] } },
      machineApprovalProfiles: { machine: 'strict', 'other-computer': 'careful' } };
    const project = (settingsWithheld: boolean) => bootstrap.projectExternalActionRequesterInvocationV1({ actionId: 'agents.models.list', target,
      account: { accountId: 'guest' }, context: { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } },
      requesterPolicy: { requestId: 'read', input: {}, settings, settingsVersion: 4, settingsWithheld } });
    expect(project(true)).toHaveProperty('requesterPolicy.actionChoices',
      { settingsVersion: 4, settings: { v: 1, actions: settings.actions } });
    expect(project(false)).not.toHaveProperty('requesterPolicy.actionChoices');
  });

  it('rejects malformed or small-order installation keys before sealing sensitive material', () => {
    for (const installationPublicKey of [new Uint8Array(31), new Uint8Array(32)]) {
      expect(() => bootstrap.sealSessionRequesterBootstrapRpcRequestV1({ request, installationId: 'installation',
        ...installationRecipientFixture(tweetnacl.sign.keyPair()), installationPublicKey, randomBytes: tweetnacl.randomBytes })).toThrow('invalid_installation_public_key');
    }
  });
});
