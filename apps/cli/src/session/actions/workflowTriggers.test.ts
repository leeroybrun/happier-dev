import * as installationStore from '@/daemon/identity/store';
import { machineRowKeysFixture, installationXWingFixture, installationXWingSeedFixture } from '../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { AutomationRunCauseSchema } from '@happier-dev/protocol/automations/automationRunCause';
import fastify from 'fastify';
import { resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { installAxiosFastifyAdapter } from '@/testkit/http/axiosAdapter';
import { createOtherComputerSignInToken, registerOtherComputerSignInRoute } from '@/testkit/http/otherComputerSignIn';
import { createMachineAccessReadFixture } from '@/daemon/workflows/machineAccessRead.testkit';
import { createXWingDraft11Recipient, deriveAccountXWingDraft11PublicKey } from '@happier-dev/protocol/crypto/xWingDraft11';
import { openRetainedArmedWorkflowV1 } from '@happier-dev/protocol/automations/automationArmedWorkflowMaterialV1';
import { MACHINE_PREPARED_BIRTH_PROJECTION_V1 } from '@happier-dev/protocol/machines/machineReadBatchV1';
import { WorkflowDefinitionV1Schema, computeAccountEncryptionMigrateKeyFingerprintV1, openAccountScopedBlobCiphertext, createAccountScopedCryptoMaterialSnapshotV1,
  convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1,
  type AutomationDefinitionDetail, type AutomationDefinitionCreateRequest, type AutomationDefinitionReconcileRequest } from '@happier-dev/protocol';
import { AUTOMATION_TEMPLATE_V02_PLAIN, AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED } from '../../../../../packages/protocol/src/automations/automationTemplateV02.testFixtures';
import { openSessionRequesterBootstrapRpcRequestV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { AccountSettingsV2UpdateRequestSchema } from '@happier-dev/protocol/account/settings/accountSettingsApiV2';
import { ActionPolicyOutputSchemas } from '@happier-dev/protocol/actions/actionPolicyActionFamily';
import tweetnacl from 'tweetnacl';
import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { randomBytes } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { admitAccountWritePolicy, deriveAccountMachineKeyFromRecoverySecret } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { sealConnectedAccountCatalogContentV1 } from '@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1';
import { sealQualifiedConnectedAccountContentEnvelope } from '@happier-dev/protocol/connect/qualifiedConnectedAccountContentEnvelope';
import { ACP_CATALOG_ROWS_ROUTE_V1, sealAcpCatalogContentV1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { AcpCatalogRecordV1Schema } from '@happier-dev/protocol/acp/catalog/catalogSchemasV1';
import { sealSavedSecretResourceRecipientEnvelopeV1, sealSavedSecretResourceStoredContentV1 } from '@happier-dev/protocol/account/settings/savedSecretResourceContentV1';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { digestScopedSessionKey } from '@happier-dev/protocol/crypto/scopedSessionKeyDigestV1';
import { createSessionOwnerMetadataV1, sealSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { createSessionDataKeyCipher, encodeBase64, encryptWithDataKey } from '@/api/encryption';
import { createResourceDataKey } from '@/api/encryption/resourceDataKey';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { BUILT_IN_ROLES_V1 } from '@happier-dev/protocol/prompts/roles/builtInRolesV1';
import { readRequesterWorkflowRoleSelectionV1 } from '@happier-dev/protocol/prompts/roles/requesterRolesV1';
import { roleInstructionsFromTextV1 } from '@happier-dev/protocol/prompts/roles/roleInstructionsV1';
import { PROMPT_LIBRARY_ROWS_ROUTE_V1 } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { createAccountProviderActionExecuteV1 } from '@happier-dev/protocol/providers/connections/accountProviderActionV1';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, PROVIDER_CONNECTIONS_ROWS_ROUTE_V1, sealProviderConnectionsContentV1 } from '@happier-dev/protocol/providers/connections/connectionRowsV1';
import { parseProviderActionRequestV1 } from '@happier-dev/protocol/providers/providerActionsV1';
import { resolveWorkflowStepSelectionV1 } from '@happier-dev/protocol/workflows/workflowStepSelectionV1';
import { selectWorkflowStepProviderV1 } from '@happier-dev/protocol/workflows/workflowRunSignInsV1';
import { readCurrentContributionRegistry } from '@/agent/catalog/snapshot';
import { configuration } from '@/configuration';
import { writeSessionMarker } from '@/daemon/sessionRegistry';
import { mintSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1 } from '@happier-dev/protocol/account/settings/sessionAgentSpawnPolicyV1';
import { createWorkflowMaterializationHostV1 } from '@happier-dev/protocol/actions/executor/workflowMaterializationHost';
import { freezeWorkflowActionContractV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { ActionIdSchema, FeaturesResponseSchema, getActionSpec, actionSpecToActionDefinitionV1 } from '@happier-dev/protocol';

const network = vi.hoisted(() => ({ currentness: vi.fn(), session: vi.fn(), list: vi.fn(), get: vi.fn(), create: vi.fn(), reconcile: vi.fn(), remove: vi.fn(),
  publishedMachine: vi.fn(), machineRpc: vi.fn(), grants: vi.fn(), preparedMachine: vi.fn() }));
// These are network transport adapters; Workflow semantics and the Account codec remain real.
vi.mock('@/api/automations', () => ({ listAutomationDefinitions: network.list, listAutomationDefinitionDetails: network.list, getAutomationDefinition: network.get,
  createAutomationDefinition: network.create, reconcileAutomationDefinition: network.reconcile, deleteAutomationDefinition: network.remove }));
vi.mock('@/session/transport/http/sessionsHttp', () => ({ fetchSessionById: network.session }));
vi.mock('@/api/machine/readPublishedMachineRow', async importOriginal => ({ ...await importOriginal<typeof import('@/api/machine/readPublishedMachineRow')>(),
  readPublishedMachineRowWithLegacyOwnerProof: network.publishedMachine }));
vi.mock('@/session/transport/rpc/machineRpc', () => ({ callExactMachineRpc: network.machineRpc }));
// Genuine socket boundary: the receiver's live Account observation is not part of these contracts.
vi.mock('socket.io-client', () => ({ io: () => { throw new Error('Account socket unavailable'); } }));

const definition = WorkflowDefinitionV1Schema.parse({ version: 1,
  defaults: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } },
  blocks: [{ kind: 'step', id: 'prompt', document: { text: 'Review', references: [], attachments: [] }, input: [], result: { kind: 'text' } }],
});
const trigger = { kind: 'schedule' as const, enabled: true,
  schedule: { kind: 'interval' as const, scheduleExpr: null, everyMs: 60_000, timezone: null } };

describe('CLI workflow trigger Account codec', () => {
  let stored: AutomationDefinitionDetail;
  let closeHome: () => Promise<void>;
  afterEach(async () => { await closeHome(); vi.restoreAllMocks(); });
  beforeEach(async () => {
    vi.spyOn(installationStore, 'readOrCreateInstallationXWingSeed')
      .mockImplementation(async identity => installationXWingSeedFixture(Buffer.from(identity.publicKey, 'base64url')));
    for (const adapter of Object.values(network)) adapter.mockReset();
    // Home HTTP: both Account encryption answers describe the same Account.
    const home = fastify();
    home.get('/v1/account/encryption', async () => {
      const { mode, updatedAt } = await network.currentness();
      return { mode, updatedAt };
    });
    home.get('/v1/account/encryption/currentness', async () => network.currentness());
    home.get('/v1/artifacts/:artifactId/access/grants', async () => network.grants());
    home.get('/v2/sessions/:sessionId', async () => ({ session: await network.session() }));
    registerOtherComputerSignInRoute(home);
    await home.ready();
    const restoreHttp = installAxiosFastifyAdapter({ app: home, origin: new URL(resolveServerHttpBaseUrl()).origin });
    closeHome = async () => { restoreHttp(); await home.close(); };
    network.create.mockImplementation(async ({ input }: { input: AutomationDefinitionCreateRequest }) => {
      stored = { id: input.automationId, name: input.name, description: null,
      enabled: true, targetType: null, existingSessionId: null, templateVersion: 1, lastRunAt: null,
      createdAt: 1, updatedAt: 1, workflowDefinitionId: input.workflowDefinitionId ?? null, scopeSessionId: input.scopeSessionId ?? null,
      executionRecipe: input.executionRecipe, assignments: (input.assignments ?? []).map((assignment) => ({ ...assignment,
        enabled: assignment.enabled ?? true, priority: assignment.priority ?? 0, updatedAt: 1 })),
      triggers: [] };
      network.list.mockResolvedValue({ automations: [stored], nextCursor: null });
      return stored;
    });
    network.get.mockImplementation(async () => stored);
    network.list.mockResolvedValue({ automations: [], nextCursor: null });
  });
  it('preserves retained encrypted rows before disclosure and converts only on explicit device Save', async () => {
    network.currentness.mockResolvedValue({ mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
    stored = { id: 'automation-old', name: 'Old', description: null, enabled: true, targetType: 'existingSession',
      existingSessionId: null, templateVersion: 1, lastRunAt: null, createdAt: 1, updatedAt: 1,
      workflowDefinitionId: null, scopeSessionId: null, templateCiphertext: AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED,
      assignments: [{ machineId: 'machine', enabled: true, priority: 0, updatedAt: 1 }], triggers: [] };
    network.list.mockResolvedValue({ automations: [stored], nextCursor: null });
    network.session.mockResolvedValue({ id: 'session-old', active: false, encryptionMode: 'e2ee', dataEncryptionKey: null, share: null });
    network.reconcile.mockImplementation(async ({ input }: { input: AutomationDefinitionReconcileRequest }) => {
      stored = { ...stored, templateVersion: stored.templateVersion + 1, enabled: input.enabled,
        ...(input.executionRecipe === undefined ? {} : { targetType: null, templateCiphertext: undefined,
          executionRecipe: input.executionRecipe }) };
      return stored;
    });
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    // A plain Account whose earlier keys this computer keeps for its older encrypted rows.
    const actions = createCliWorkflowTriggerActions({ credentials: { token: 'token', accountE2eeCustody: 'historical',
      encryption: { type: 'legacy', secret: new Uint8Array(32).fill(7) } },
      resolveWorkflow: async () => ({ definition }),
      resolveSession: async () => ({ project: { machineId: 'machine', directory: '/repo' }, nativeGoalOwner: false,
        executionSelection: { agentTarget: definition.defaults!.agentTarget! } }) });
    expect((await actions.list({ scope: 'account_all' })).sets[0]).toMatchObject({ enabled: true, revision: 1, health: 'source_unavailable',
      legacy: { lockedReason: 'review_required' } });
    expect(network.reconcile).not.toHaveBeenCalled();
    expect(stored.executionRecipe).toBeUndefined();
    expect(network.session).not.toHaveBeenCalled();
    expect(stored.templateCiphertext).toBe(AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED);
    const caller = { surface: 'cli' as const, authority: 'present_user' as const };
    const reviewed = (await actions.list({ review: true, automationId: stored.id }, caller)).sets[0]!;
    expect(reviewed).toMatchObject({ health: 'available', legacy: { lockedReason: 'review_required' },
      target: { definition: { defaults: { conversation: { sessionId: 'session-old' } } } } });
    expect(stored.executionRecipe).toBeUndefined();
    const keyless = createCliWorkflowTriggerActions({ credentials: { token: 'token', encryption: null }, resolveWorkflow: async () => ({ definition }) });
    await expect(keyless.list({ review: true, automationId: stored.id }, caller))
      .rejects.toMatchObject({ code: 'session_key_required' });
    if (!reviewed.target || !reviewed.project) throw new Error('review_did_not_open_source');
    await actions.update({ automationId: stored.id, expectedRevision: reviewed.revision, confirmLegacyConversion: true,
      patch: { target: reviewed.target, project: reviewed.project, enabled: true } }, caller);
    expect(stored).toMatchObject({ id: 'automation-old', enabled: true, executionRecipe: { v: 2, workflow: { t: 'plain' } } });
    expect(stored.templateCiphertext).toBeUndefined();
  });
  it('converts predecessor rows in place without changing their Channels association identity', async () => {
    network.currentness.mockResolvedValue({ mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
    stored = { id: 'automation-old', name: 'Old', description: null, enabled: true,
      targetType: 'newSession', existingSessionId: null, templateVersion: 1, lastRunAt: null,
      createdAt: 1, updatedAt: 1, workflowDefinitionId: null, scopeSessionId: null,
      templateCiphertext: AUTOMATION_TEMPLATE_V02_PLAIN,
      assignments: [{ machineId: 'machine', enabled: true, priority: 0, updatedAt: 1 }], triggers: [] };
    network.list.mockResolvedValue({ automations: [stored], nextCursor: null });
    network.reconcile.mockImplementation(async ({ input }: { input: AutomationDefinitionReconcileRequest }) => {
      stored = { ...stored, templateVersion: 2, templateCiphertext: undefined, executionRecipe: input.executionRecipe, enabled: input.enabled };
      return stored;
    });
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const actions = createCliWorkflowTriggerActions({ credentials: { token: 'token', encryption: null }, resolveWorkflow: async () => ({ definition }) });
    const [listed] = (await actions.list({ scope: 'account_all' })).sets;
    expect(listed).toMatchObject({ automationId: 'automation-old', revision: 1, health: 'available',
      context: { workspace: { directory: '/repo' } } });
    expect(network.reconcile).not.toHaveBeenCalled();
    if (!listed) throw new Error('predecessor_row_not_listed');
    await actions.update({ automationId: listed.automationId, expectedRevision: listed.revision, patch: { enabled: false } });
    expect(stored).toMatchObject({ id: 'automation-old', templateVersion: 2, enabled: false });
    expect(stored.executionRecipe).toMatchObject({ v: 2 });
  });
  it('writes a keyless plain Account inline payload through the Automation owner', async () => {
    network.currentness.mockResolvedValue({ mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const actions = createCliWorkflowTriggerActions({ credentials: { token: 'token', encryption: null }, resolveWorkflow: async () => ({ definition }) });
    const written = await actions.add({ target: { kind: 'inline', definition }, project: { machineId: 'machine', directory: '/work' }, trigger });
    expect(written.set.health).toBe('available');
    expect(written.set.context).toMatchObject({ inlineDefinition: definition, executionTarget: { kind: 'session' } });
    expect(network.create.mock.calls[0]?.[0].input).toMatchObject({
      name: 'Automation', description: null,
      executionRecipe: { workflow: { t: 'plain', v: {
        workspace: { directory: '/work' },
        display: { name: 'Workflow triggers', description: null },
      } } },
    });
  });
  it('M7-1 preserves admission_unavailable when the Machine row is absent', async () => {
    network.currentness.mockResolvedValue({ mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
    network.publishedMachine.mockResolvedValue(null);
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const token = 'fixture.' + Buffer.from(JSON.stringify({ sub: 'requester' })).toString('base64url') + '.fixture';
    const actions = createCliWorkflowTriggerActions({ credentials: { token, encryption: null, credentialProvenance: 'stored_session' },
      resolveWorkflow: async () => ({ definition }), requesterCustody: { serverId: 'home', serverIdentityId: 'home' } });
    await expect(actions.add({ target: { kind: 'inline', definition },
      project: { machineId: 'missing-machine', directory: '/work' }, trigger })).rejects.toMatchObject({ code: 'requester_custody_unavailable', failureCause: { errorCode: 'admission_unavailable' } });
    expect(network.machineRpc).not.toHaveBeenCalled();
    expect(network.create).not.toHaveBeenCalled();
  });
  it.each(['restricted', undefined] as const)('M7-1 refuses foreign custody with access class %s before sealing or delivery', async effectiveAccessClass => {
    network.currentness.mockResolvedValue({ mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
    network.publishedMachine.mockResolvedValue({ row: { id: 'shared-machine', installationId: 'installation',
      accessClass: effectiveAccessClass,
      ...machineRowKeysFixture(installation), access: {
        custodian: { accountId: 'machine-owner', displayName: 'Owner' },
      } }, legacyOwnerOnly: false });
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const token = 'fixture.' + Buffer.from(JSON.stringify({ sub: 'requester' })).toString('base64url') + '.fixture';
    network.machineRpc.mockResolvedValue({ ok: true });
    const actions = createCliWorkflowTriggerActions({ credentials: { token, encryption: null, credentialProvenance: 'stored_session' },
      resolveWorkflow: async () => ({ definition }), requesterCustody: { serverId: 'home', serverIdentityId: 'home' } });
    const outcome = await actions.add({ target: { kind: 'inline', definition },
      project: { machineId: 'shared-machine', directory: '/work' }, trigger }).catch(error => error);
    expect(network.machineRpc).not.toHaveBeenCalled();
    expect(network.create).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ code: 'access_denied' });
  });
  it.each(['restricted', 'full'] as const)('M7-1 agent Session requester respects %s foreign Machine custody', async effectiveAccessClass => {
    network.currentness.mockResolvedValue({ mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
    network.publishedMachine.mockResolvedValue({ row: { id: 'shared-machine', installationId: 'installation',
      accessClass: effectiveAccessClass,
      ...machineRowKeysFixture(installation), access: {
        custodian: { accountId: 'machine-owner', displayName: 'Owner' },
      } }, legacyOwnerOnly: false });
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const token = 'fixture.' + Buffer.from(JSON.stringify({ sub: 'session-requester' })).toString('base64url') + '.fixture';
    network.machineRpc.mockResolvedValue({ ok: true });
    // No Agent-start leaves: this tests the Session's real trigger-work policy and custody,
    // without requiring a third-party Agent installation. The transport returns an empty Machine roster.
    const source = WorkflowDefinitionV1Schema.parse({ version: 1, blocks: [
      { kind: 'action', id: 'read-policy', actionId: 'actions.policy.get', input: { profiles: { kind: 'literal', value: true } } },
    ] });
    const project = { machineId: 'shared-machine', directory: '/work' };
    const actions = createCliWorkflowTriggerActions({ credentials: { token, encryption: null, credentialProvenance: 'stored_session' },
      resolveWorkflow: async () => ({ definition: source }), requesterCustody: { serverId: 'home', serverIdentityId: 'home' },
      resolveMaterializer: createWorkflowMaterializationHostV1({ serverId: 'home', isHomeEquivalent: id => id === 'home',
        readAuthorizedSession: async () => null, callMachineAction: async ({ method }) => {
          if (method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) return {
            protocolVersion: 1, projection: { v: 2, generation: 1, agentsById: {}, actionsById: {} },
          };
          throw new Error('Unexpected Machine catalog request');
        },
        readRoleSelection: async () => ({}), readLaunchProfile: async () => null,
        readHostActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))),
        readWorkflowDefinition: async () => { throw new Error('Unexpected Workflow Artifact read'); } }),
    });
    const outcome = await actions.add({ target: { kind: 'inline', definition: source }, project, trigger }, {
      surface: 'agent', authority: 'account_automation',
      actionCaller: { kind: 'session', sessionId: 'requester-session', starterDepth: 0, turnDepth: 0 },
      sessionAgentSpawnPolicyV1: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1,
      agentStartContext: { caller: { kind: 'session', sessionId: 'requester-session', starterDepth: 0, turnDepth: 0 },
        baseline: project, ledSubtreeSessionIds: [], workDepthLimit: 4, roles: {}, callerPermissionCeiling: 'default' },
    }).catch(error => error);
    if (effectiveAccessClass === 'restricted') {
      expect(network.machineRpc).not.toHaveBeenCalled();
      expect(network.create).not.toHaveBeenCalled();
      expect(outcome).toMatchObject({ code: 'access_denied' });
    } else {
      expect(outcome).toMatchObject({ set: { health: 'available' } });
      expect(network.machineRpc).toHaveBeenCalledOnce();
      const [{ request }] = network.machineRpc.mock.calls[0]!;
      expect(openSessionRequesterBootstrapRpcRequestV1({ request, machineId: project.machineId, installationId: 'installation',
        installationXWing: installationXWingFixture(installation.secretKey) })).toMatchObject({
        requesterBootstrap: { credentials: { token: createOtherComputerSignInToken('session-requester', project.machineId) } } });
    }
  });
  // A shared Machine receives the requester's sign-in with no consent step (owner ruling 2026-11-23).
  it.each(['accepted', 'write-refused'] as const)('settles shared Machine trigger custody when the save is %s', async decision => {
    network.currentness.mockResolvedValue({ mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
    network.publishedMachine.mockResolvedValue({ row: { id: 'shared-machine', installationId: 'installation',
      accessClass: 'full',
      ...machineRowKeysFixture(installation), access: {
      custodian: { accountId: 'machine-owner', displayName: 'Owner' },
    } }, legacyOwnerOnly: false });
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const token = 'fixture.' + Buffer.from(JSON.stringify({ sub: 'requester' })).toString('base64url') + '.fixture';
    const refused = Object.assign(new Error('fixture refused the write'), { status: 403 });
    if (decision === 'write-refused') network.create.mockRejectedValueOnce(refused);
    network.machineRpc.mockImplementation(async ({ request, machineId, method }) => {
      expect(machineId).toBe('shared-machine');
      expect(method).toBe(RPC_METHODS.DAEMON_WORKFLOW_REQUESTER_CUSTODY);
      expect(JSON.stringify(request)).not.toContain(token);
      const operation = request.input.operation;
      if (operation === 'retain') expect(network.create).not.toHaveBeenCalled();
      else expect(network.create).toHaveBeenCalledOnce();
      expect(openSessionRequesterBootstrapRpcRequestV1({ request, machineId, installationId: 'installation',
        installationXWing: installationXWingFixture(installation.secretKey) })).toMatchObject({
        scope: 'workflow_trigger', input: { executionTarget: { serverId: 'home', machineId },
          operation, scopeId: expect.any(String), automationId: expect.any(String) },
        requesterBootstrap: { credentials: { token: createOtherComputerSignInToken('requester', machineId) } },
      });
      return { ok: true };
    });
    const actions = createCliWorkflowTriggerActions({ credentials: { token, encryption: null, credentialProvenance: 'stored_session' },
      resolveWorkflow: async () => ({ definition }),
      requesterCustody: { serverId: 'home' } });
    const write = actions.add({ target: { kind: 'inline', definition }, project: { machineId: 'shared-machine', directory: '/work' }, trigger },
      { surface: 'cli', authority: 'present_user' });
    if (decision === 'write-refused') {
      await expect(write).rejects.toBe(refused);
      const operations = network.machineRpc.mock.calls.map(([call]) => call.request.input);
      expect(operations).toEqual([
        expect.objectContaining({ operation: 'retain', scopeId: expect.any(String) }),
        expect.objectContaining({ operation: 'retire', scopeId: operations[0]?.scopeId }),
      ]);
    } else {
      const admitted = await write;
      const request = network.machineRpc.mock.calls[0]?.[0].request;
      expect(request?.input?.scopeId).toBe(admitted.triggerId);
      expect(request?.input?.automationId).toBe(admitted.set.automationId);
      expect(network.create).toHaveBeenCalledOnce();
    }
  });
  it.each(['saved profile', 'verified invocation'] as const)('arms a guest\'s recurring trigger on a Machine shared for Use (%s)', async homeSource => {
    // The requester's and the receiver's saved profile ids differ; only the Home identity is shared.
    network.currentness.mockResolvedValue({ mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
    const [{ RpcHandlerManager }, { authorizeMachineRpcRequest },
      { registerSessionSpawnNewRpcHandlers }, { acquireWorkflowRequesterCredentials }, { adoptServerProfileHomeConnectionDescriptor },
      { configuration }, { mkdtemp, rm }, { tmpdir }, { join }] = await Promise.all([
      import('@/api/rpc/RpcHandlerManager'), import('@/api/machine/machineRpcAuthorization'),
      import('@/rpc/handlers/sessionLifecycle'), import('@/daemon/workflows/requesterCustody'), import('@/server/serverProfiles'),
      import('@/configuration'), import('node:fs/promises'), import('node:os'), import('node:path')]);
    const origin = 'http://shared-home.test';
    const homeId = 'srv_shared_home';
    if (homeSource === 'saved profile') await adoptServerProfileHomeConnectionDescriptor({ expectedProfileId: configuration.activeServerId, createIfMissing: true,
      observation: 'exact', descriptor: { v: 1, homeServerIdentityId: homeId, canonicalServerUrl: 'https://shared-home.example.test',
        revision: 1, endpoints: [{ kind: 'https', url: 'https://shared-home.example.test' }] } });
    // Home HTTP is the authentication boundary for the receiver's requester admission.
    const app = fastify();
    app.get('/v1/account/profile', async () => ({ id: 'requester' }));
    app.get('/v1/account/encryption', async () => ({ mode: 'plain', updatedAt: 1 }));
    app.get('/v1/account/encryption/currentness', async () => ({ mode: 'plain', version: 1,
      signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 }));
    app.get('/v2/account/settings', async () => ({ content: { t: 'plain', v: {} }, version: 1 }));
    app.get('/v1/machines/:machineId/access', async () => createMachineAccessReadFixture({
      machineId: 'shared-machine', custodianAccountId: 'machine-owner', effectiveAccessClass: 'full' }));
    registerOtherComputerSignInRoute(app);
    await app.ready();
    const restore = installAxiosFastifyAdapter({ app, origin });
    const happyHomeDir = await mkdtemp(join(tmpdir(), 'guest-trigger-custody-'));
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
    let granted = true;
    const receiver = new RpcHandlerManager({ scopePrefix: 'shared-machine', encryptionMode: 'plain', logger: () => {},
      authorizeRequest: request => authorizeMachineRpcRequest(request, { machineId: 'shared-machine',
        resolveCustodianAccountId: async () => 'machine-owner', resolveInstallationId: () => 'installation',
        // Home's current-grant read is the boundary: a revoked grant is refused at the next admission.
        verifyMachineAdmission: async () => granted }) });
    registerSessionSpawnNewRpcHandlers({ rpcHandlerManager: receiver,
      requesterBootstrapBoundary: { serverId: 'owner-profile', serverHttpBaseUrl: origin, happyHomeDir,
        getObservedServerIdentityId: () => homeId,
        readInstallation: async () => ({ machineId: 'shared-machine', identity: { installationId: 'installation', version: 1, createdAt: 1,
          publicKey: Buffer.from(installation.publicKey).toString('base64url'),
          privateKey: Buffer.from(installation.secretKey).toString('base64url') } }),
        spawnLifecycleHandler: async () => { throw new Error('trigger custody never launches a Session'); } } });
    // Network transport: Home relays the guest's exact-Machine RPC with the Use admission it just checked.
    network.machineRpc.mockImplementation(async ({ request, method }) => receiver.invokeLocal(method, request, { rpcContext: {
      callerAuthority: 'present_user', verifyMachineAdmissionCurrent: async () => granted,
      machineAdmission: { actorAccountId: 'requester', custodianAccountId: 'machine-owner', machineId: 'shared-machine',
        installationId: 'installation', role: 'use', encryptionMode: 'plain' } } }));
    network.publishedMachine.mockResolvedValue({ row: { id: 'shared-machine', installationId: 'installation',
      accessClass: 'full',
      ...machineRowKeysFixture(installation),
      access: { custodian: { accountId: 'machine-owner', displayName: 'Owner' }, role: 'use', resourceMode: 'plain', accessState: 'ready' } },
      legacyOwnerOnly: false });
    const token = `e30.${Buffer.from(JSON.stringify({ sub: 'requester', tokenEpoch: 1,
      provenance: { v: 1, kind: 'terminal', authority: 'account_automation' } })).toString('base64url')}.fixture`;
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const requesterCustody = homeSource === 'saved profile' ? { serverId: configuration.activeServerId }
      : { serverId: 'requester-url-only-profile', serverIdentityId: homeId };
    const actions = createCliWorkflowTriggerActions({ credentials: { token, encryption: null, credentialProvenance: 'stored_session' },
      serverHttpBaseUrl: origin, resolveWorkflow: async () => ({ definition }),
      requesterCustody });
    const add = () => actions.add({ target: { kind: 'inline', definition },
      project: { machineId: 'shared-machine', directory: '/work' }, trigger }, { surface: 'cli', authority: 'present_user' });
    const retained = (scopeId: string) => acquireWorkflowRequesterCredentials({ scopeId, happyHomeDir, serverId: 'owner-profile',
      machineId: 'shared-machine', installationId: 'installation', serverHttpBaseUrl: origin });
    try {
      const armed = await add();
      if (!armed.triggerId) throw new Error('The shared-Machine trigger was not armed');
      const custody = await retained(armed.triggerId);
      expect(custody?.attribution).toMatchObject({ accountId: 'requester', machineId: 'shared-machine', installationId: 'installation' });
      await custody?.release();
      // No Use grant: Home stamps no Machine admission, and the receiver keeps nothing.
      const [{ request: sealed, method }] = network.machineRpc.mock.calls[0]!;
      expect(await receiver.invokeLocal(method, sealed, { rpcContext: { callerAuthority: 'present_user' } })).toMatchObject({ ok: false });
      // Revocation applies at the next admission: nothing new is armed or retained.
      granted = false;
      network.create.mockClear();
      await expect(add()).rejects.toMatchObject({ code: 'requester_custody_unavailable',
        failureCause: { phase: 'workflow.trigger.add', errorCode: expect.any(String) } });
      expect(network.create).not.toHaveBeenCalled();
    } finally {
      restore(); await app.close(); await rm(happyHomeDir, { recursive: true, force: true });
    }
  }, 60_000);
  it('leaves an encrypted Account’s schedule on another person’s Full computer with the Workflow it runs, and no Account key', async () => {
    const secret = new Uint8Array(32).fill(7);
    const material = createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee', material: { type: 'legacy', secret } });
    const contentKeyFingerprint = convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(material.contentPublicKeyFingerprint);
    network.currentness.mockResolvedValue({ mode: 'e2ee', version: 1, signingKeyFingerprint: null, contentKeyFingerprint, updatedAt: 1 });
    const installation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(17));
    const computerSeed = installationXWingSeedFixture(installation.publicKey);
    await mkdir(dirname(configuration.installationIdentityFile), { recursive: true });
    await writeFile(configuration.installationIdentityFile, JSON.stringify({ version: 1, installationId: 'installation', createdAt: 1,
      publicKey: Buffer.from(installation.publicKey).toString('base64url'), privateKey: Buffer.from(installation.secretKey).toString('base64url'),
      xWingSeed: Buffer.from(computerSeed).toString('base64url') }), { mode: 0o600 });
    onTestFinished(async () => { await rm(configuration.installationIdentityFile, { force: true }); });
    const row = { id: 'shared-machine', installationId: 'installation', accessClass: 'full',
      ...machineRowKeysFixture(installation), access: { sessionStart: 'scoped',
        custodian: { accountId: 'machine-owner', displayName: 'Owner' }, role: 'manage', resourceMode: 'plain', accessState: 'ready' } };
    network.publishedMachine.mockResolvedValue({ row, legacyOwnerOnly: false });
    const computerKey = Buffer.from((await createXWingDraft11Recipient(computerSeed)).publicKey).toString('base64url');
    network.preparedMachine.mockImplementation(async accept => ({ machineId: row.id, status: 'found', machine: { ...row, managedMachineRef: null,
      metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0,
      ...(accept === MACHINE_PREPARED_BIRTH_PROJECTION_V1 ? { installationXWingPublicKey: computerKey } : {}) } }));
    // The computer's real receiving handler and custody; Home's answers about the guest are the HTTP boundary.
    const [{ RpcHandlerManager }, { registerSessionSpawnNewRpcHandlers }, { acquireWorkflowRequesterCredentials }, { runRetainedArmedWorkflow },
      { mkdtemp, readdir, readFile }, { tmpdir }, { join }] = await Promise.all([
      import('@/api/rpc/RpcHandlerManager'), import('@/rpc/handlers/sessionLifecycle'), import('@/daemon/workflows/requesterCustody'),
      import('@/daemon/workflows/retainedArmedWorkflow'), import('node:fs/promises'), import('node:os'), import('node:path')]);
    const origin = 'http://shared-home.test';
    const ownerKey = Buffer.from((await createXWingDraft11Recipient(new Uint8Array(32).fill(5))).publicKey).toString('base64');
    const readRunKeyCensus = async () => ({ runId: '11111111-1111-4111-8111-111111111111', ownerAccountId: 'requester', access: 'owner',
      encryptionMode: 'e2ee', dataEncryptionKey: null, callerDataEncryptionKey: null, recipients: [], visibleTeamId: null,
      ownerAccountCurrentness: { mode: 'e2ee', version: 1, contentKeyFingerprint },
      ownerWriteRecipient: { kind: 'other', publicKey: ownerKey, bindingFingerprint: `content-public-key-sha256:${'a'.repeat(64)}` } });
    const app = fastify();
    app.get('/v1/account/profile', async () => ({ id: 'requester' }));
    app.get('/v1/account/encryption', async () => ({ mode: 'e2ee', updatedAt: 1 }));
    app.get('/v1/account/encryption/currentness', async () => network.currentness());
    app.get(PROMPT_LIBRARY_ROWS_ROUTE_V1, async () => ({ status: 'listed', rows: [] }));
    let accountSettings: Readonly<{ content: unknown; version: number }> = { content: null, version: 0 };
    app.get('/v2/account/settings', async () => accountSettings);
    app.post('/v2/account/settings', async request => {
      accountSettings = { content: AccountSettingsV2UpdateRequestSchema.parse(request.body).content, version: accountSettings.version + 1 };
      return { success: true, version: accountSettings.version };
    });
    // The person's default Claude account in their Home, sealed for them alone.
    const claude = { service: { pluginId: 'happier.agent.claude', localId: 'claude-subscription' }, accountId: 'my-claude' };
    const sealing = { material: { type: 'legacy' as const, secret, contentRoot: deriveAccountContentRootV2(secret) },
      randomBytes: (length: number) => new Uint8Array(randomBytes(length)), writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }) };
    app.get('/v1/account/entity-rows/connected-accounts/purposes', async () => ({ status: 'present', revision: 1,
      content: sealConnectedAccountCatalogContentV1({ mode: 'e2ee', ...sealing, record: { key: 'purposes', value: { v: 1, bindings: [{
        purpose: { consumer: { pluginId: 'happier.agent.claude', localId: 'claude' }, purpose: 'model_upstream' }, target: { kind: 'account', account: claude } }] } } }) }));
    let signIn = { credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', accessToken: 'claude-access' };
    app.get('/v4/connect/qualified/credential', async () => ({ ref: claude, authenticationModeId: 'oauth', revisionSemantics: 'revisioned',
      credentialRevision: signIn.credentialRevision, configurationRevision: null, metadata: { kind: 'oauth', scopes: [] },
      content: sealQualifiedConnectedAccountContentEnvelope({ kind: 'credential', accountMode: 'e2ee', ...sealing,
        payload: { v: 1, values: { accessToken: signIn.accessToken, refreshToken: 'only-the-person-renews', expiresAtMs: String(Date.now() + 86_400_000) } } }) }));
    const accountReads = vi.fn();
    app.get('/v4/connect/qualified/accounts', { preHandler: async () => accountReads() }, async () => ({ accounts: [{ ref: claude, authenticationModeId: 'oauth', revisionSemantics: 'revisioned',
      credentialRevision: signIn.credentialRevision, configurationRevision: null, status: 'connected', configurationReady: true, kind: 'oauth', expiresAt: null, scopes: [] }] }));
    // Their own Agent, and the saved key it names as it is now.
    let ownKey: Readonly<{ revision: number; value: string }> | null = { revision: 1, value: 'first-key' };
    app.get(ACP_CATALOG_ROWS_ROUTE_V1, async () => ({ status: 'present', revision: 1, content: sealAcpCatalogContentV1({ mode: 'e2ee', ...sealing,
      record: AcpCatalogRecordV1Schema.parse({ v: 1, definitions: [{ id: 'mine', name: 'mine', title: 'Mine', launch: { kind: 'command', command: '/guest/mine' },
        env: { API_KEY: { t: 'savedSecret', secretId: formatSharedSavedSecretRefV1('mine-key') } }, createdAt: 1, updatedAt: 1 }] }) }) }));
    // First somebody who doesn't own that computer shared the key, then its owner did.
    let keyOwner = 'lender';
    app.get('/v1/account/saved-secrets/resources/materials', async () => {
      if (!ownKey) return { resources: [] };
      const resourceDataKey = new Uint8Array(32).fill(41);
      return { resources: [{ resourceId: 'mine-key', encryptionMode: 'e2ee',
        recipientEnvelope: sealSavedSecretResourceRecipientEnvelopeV1({ resourceDataKey, recipientContentPublicKey: tweetnacl.box.keyPair.fromSecretKey(deriveAccountMachineKeyFromRecoverySecret(secret)).publicKey, randomBytes: sealing.randomBytes }),
        storedContent: sealSavedSecretResourceStoredContentV1({ resourceId: 'mine-key', mode: 'e2ee', resourceDataKey, randomBytes: sealing.randomBytes,
          content: { v: 1, kind: 'apiKey', name: 'Mine', value: ownKey.value } }),
        entry: { ref: formatSharedSavedSecretRefV1('mine-key'), name: 'Mine', source: 'shared_resource',
          relationship: keyOwner === 'requester' ? 'owner' : 'recipient', kind: 'apiKey',
          ownerAccountId: keyOwner, revision: ownKey.revision, materialStatus: 'ready',
          capabilities: { use: true, rename: true, rotate: true, manageAccess: true, delete: true } } }] };
    });
    const roleId = 'harbor-voice';
    const roleKey = await createResourceDataKey({ suite: 'legacy', purpose: 'session', credentials: { encryption: { type: 'legacy', secret } }, mode: 'e2ee' });
    if (roleKey.mode !== 'e2ee') throw new Error('Expected the guest Role’s encryption key');
    const sealRole = (value: unknown) => encodeBase64(encryptWithDataKey(value, roleKey.dataKey));
    let roleText: string | undefined = 'First harbor directions';
    let bodyVersion = 1;
    app.get('/v1/artifacts/:artifactId', async (request, reply) => {
      if ((request.params as { artifactId: string }).artifactId !== roleId || roleText === undefined) return reply.code(404).send();
      return { id: roleId, ownerAccountId: 'requester', access: 'owner', encryptionMode: 'e2ee', publicAudience: 'none',
        dataEncryptionKey: roleKey.dataEncryptionKey, header: sealRole({ kind: 'role.v1' }),
        body: sealRole({ body: JSON.stringify({ ...BUILT_IN_ROLES_V1.builder, name: 'Harbor voice', instructions: roleText,
          engine: { agentTargetKey: buildBackendTargetKeyV2(definition.defaults.agentTarget!), modelId: 'deepseek-chat', providerConnectionId: 'mine' } }) }),
        headerVersion: 1, bodyVersion, seq: bodyVersion, createdAt: 1, updatedAt: bodyVersion };
    });
    app.get('/v1/artifacts/:artifactId/access/recipients', async () => ({ artifactId: roleId, ownerAccountId: 'requester',
      access: 'owner', encryptionMode: 'e2ee', dataEncryptionKey: roleKey.dataEncryptionKey, callerDataEncryptionKey: roleKey.dataEncryptionKey, recipients: [] }));
    let providerCatalog = DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1;
    app.get(PROVIDER_CONNECTIONS_ROWS_ROUTE_V1, async () => ({ status: 'present', revision: 1,
      content: sealProviderConnectionsContentV1({ ...sealing, mode: 'e2ee', catalog: providerCatalog }) }));
    app.post('/v3/automations/runs/workflow-storage', readRunKeyCensus);
    app.post('/v1/machines/read-batch', async request => ({ results: [await network.preparedMachine(request.headers.accept)] }));
    app.get('/v1/machines/:machineId/access', async () => createMachineAccessReadFixture({
      machineId: row.id, custodianAccountId: 'machine-owner', effectiveAccessClass: 'full' }));
    registerOtherComputerSignInRoute(app);
    await app.ready();
    const restore = installAxiosFastifyAdapter({ app, origin });
    const happyHomeDir = await mkdtemp(join(tmpdir(), 'guest-encrypted-schedule-'));
    onTestFinished(async () => { restore(); await app.close(); await rm(happyHomeDir, { recursive: true, force: true }); });
    const receiver = new RpcHandlerManager({ scopePrefix: row.id, encryptionMode: 'plain', logger: () => {}, authorizeRequest: async () => ({ ok: true }) });
    registerSessionSpawnNewRpcHandlers({ rpcHandlerManager: receiver, requesterBootstrapBoundary: { serverId: 'owner-profile', serverHttpBaseUrl: origin,
      happyHomeDir, getObservedServerIdentityId: () => 'srv_home',
      readInstallation: async () => ({ machineId: row.id, identity: { installationId: 'installation', version: 1, createdAt: 1,
        publicKey: Buffer.from(installation.publicKey).toString('base64url'), privateKey: Buffer.from(installation.secretKey).toString('base64url') } }),
      spawnLifecycleHandler: async () => { throw new Error('trigger custody never launches a Session'); } } });
    network.machineRpc.mockImplementation(async ({ request, method }) => receiver.invokeLocal(method, request, { rpcContext: {
      callerAuthority: 'present_user', verifyMachineAdmissionCurrent: async () => true,
      machineAdmission: { actorAccountId: 'requester', custodianAccountId: 'machine-owner', machineId: row.id,
        installationId: 'installation', role: 'use', encryptionMode: 'plain' } } }));
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const token = 'fixture.' + Buffer.from(JSON.stringify({ sub: 'requester' })).toString('base64url') + '.fixture';
    const signedInWith = (encryption: NonNullable<Parameters<typeof createCliWorkflowTriggerActions>[0]['credentials']['encryption']>) => createCliWorkflowTriggerActions({
      credentials: { token, encryption, credentialProvenance: 'stored_session' }, resolveSession: async () => ({ project: { machineId: row.id, directory: '/work' }, nativeGoalOwner: false }),
      serverHttpBaseUrl: origin, resolveWorkflow: async () => ({ definition }), requesterCustody: { serverId: 'home', serverIdentityId: 'srv_home',
        readRunKeyCensus } });
    const actions = signedInWith({ type: 'legacy', secret });
    const written = await actions.add({ target: { kind: 'inline', definition }, project: { machineId: row.id, directory: '/work' }, trigger },
      { surface: 'cli', authority: 'present_user' });
    const firstSaved = stored;
    const opened = openSessionRequesterBootstrapRpcRequestV1({ request: network.machineRpc.mock.calls[0]![0].request, machineId: row.id,
      installationId: 'installation', installationXWing: installationXWingFixture(installation.secretKey) });
    for (const encoding of ['base64', 'base64url'] as const) expect(JSON.stringify(opened)).not.toContain(Buffer.from(secret).toString(encoding));
    if (!opened || !('armedWorkflow' in opened) || !opened.armedWorkflow || !written.triggerId) throw new Error('Expected the kept Workflow');
    const kept = await openRetainedArmedWorkflowV1({ sealedStart: opened.armedWorkflow, installationXWingSeed: computerSeed,
      holder: { homeId: 'srv_home', accountId: 'requester', automationId: written.set.automationId, triggerId: written.triggerId,
        machineId: row.id, installationId: 'installation' } });
    expect(kept).toMatchObject({ definition: { inlineDefinition: { blocks: [{ id: 'prompt' }] }, workspace: { directory: '/work' } } });
    // Their AI account comes along as it is now, without what would renew it.
    expect(kept!.signIns?.accounts).toMatchObject([{ account: claude, content: { payload: { values: { accessToken: 'claude-access' } } } }]);
    expect(JSON.stringify(kept)).not.toContain('only-the-person-renews');
    const { sets: [saved] } = await actions.list({ scope: 'account_inline' });
    expect(saved?.context?.armedWorkflow?.accounts).toEqual([{ account: claude, credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS' }]);
    expect(Object.keys(kept!.launchFacts).sort()).toEqual(['actionChoices', 'allowLists', 'policy', 'workDepthLimit']);

    // The person is away, and the schedule is due: the computer has their sign-in and this Workflow, and nothing else of the Account.
    const files = (await readdir(happyHomeDir, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile());
    for (const file of files) {
      const bytes = await readFile(join(file.parentPath, file.name), 'utf8');
      for (const encoding of ['base64', 'base64url'] as const) expect(bytes).not.toContain(Buffer.from(secret).toString(encoding));
    }
    // A schedule of their own Session there names that Session and which key it has. The key itself stays with the Session.
    const sessionKey = new Uint8Array(32).fill(21);
    const served = async (id: string, machineId: string, key: Uint8Array) => {
      const owner = createSessionOwnerMetadataV1({ metadata: { path: '/work', host: 'fixture', machineId } });
      if (!owner.ok) throw new Error('Expected owner metadata');
      return createSessionRecordFixture({ id, encryptionMode: 'e2ee', metadataLayoutVersion: 1, share: null, agentState: null,
        metadata: await createSessionDataKeyCipher(key).seal({ v: 1, summary: { text: id, updatedAt: 1 } }),
        dataEncryptionKey: Buffer.from(sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'session', contentRoot: deriveAccountContentRootV2(secret),
          dataKey: key, randomBytes: length => new Uint8Array(randomBytes(length)) })).toString('base64'),
        ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({ material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(secret) },
          writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }), ownerMetadata: { ...owner.ownerMetadata, sessionId: id },
          randomBytes: length => new Uint8Array(randomBytes(length)) }) });
    };
    await writeSessionMarker({ trackingKey: mintSessionTrackingKey(), pid: process.pid, happySessionId: 'own-session', startedBy: 'daemon',
      respawn: { version: 1, directory: '/work' }, scopedSessionRequester: { homeServerIdentityId: 'srv_home',
        attribution: { serverId: 'srv_home', accountId: 'requester', machineId: row.id, installationId: 'installation' },
        sessionKeyDigest: digestScopedSessionKey('own-session', sessionKey),
        start: { v: 1, token: 'signed-start', binding: { actionId: 'session.spawn_new', authentication: { kind: 'account', tokenEpoch: 1 },
          accountEncryptionMode: 'e2ee', accountId: 'requester', custodianAccountId: 'machine-owner', serverIdentityId: 'srv_home', machineId: row.id,
          installationId: 'installation', requestId: 'start', requestEnvelopeDigest: 'a'.repeat(43), restrictedTarget: true,
          target: { kind: 'machine', machineId: row.id } } } } });
    const schedule = (from = actions) => from.add({ target: { kind: 'inline', definition }, lifetimeSession: { sessionId: 'own-session' }, trigger },
      { surface: 'cli', authority: 'present_user' });
    network.machineRpc.mockClear();
    network.session.mockResolvedValue(await served('own-session', row.id, sessionKey));
    const forSession = await schedule();
    const sent = openSessionRequesterBootstrapRpcRequestV1({ request: network.machineRpc.mock.calls[0]![0].request, machineId: row.id,
      installationId: 'installation', installationXWing: installationXWingFixture(installation.secretKey) });
    if (!sent || !('armedWorkflow' in sent) || !sent.armedWorkflow || !forSession.triggerId) throw new Error('Expected the kept Workflow of the Session');
    const keptForSession = await openRetainedArmedWorkflowV1({ sealedStart: sent.armedWorkflow, installationXWingSeed: computerSeed,
      holder: { homeId: 'srv_home', accountId: 'requester', automationId: forSession.set.automationId, triggerId: forSession.triggerId,
        machineId: row.id, installationId: 'installation' } });
    expect(keptForSession?.session).toEqual({ id: 'own-session', keyDigest: digestScopedSessionKey('own-session', sessionKey) });
    expect(JSON.stringify([sent, keptForSession])).not.toContain(Buffer.from(sessionKey).toString('base64'));
    // A schedule whose step writes into that Session names it too; one on their own laptop is only noted.
    for (const place of [row.id, 'own-laptop']) {
      network.machineRpc.mockClear();
      network.session.mockResolvedValue(await served('own-session', place, sessionKey));
      const write = await actions.add({ target: { kind: 'inline', definition: WorkflowDefinitionV1Schema.parse({ version: 1, inputs: [], defaults: {},
        blocks: [{ kind: 'action', id: 'write', actionId: 'session.message.send',
          input: { sessionId: { kind: 'literal', value: 'own-session' }, message: { kind: 'literal', value: 'Hi' } } }] }) },
      project: { machineId: row.id, directory: '/work' }, trigger }, { surface: 'cli', authority: 'present_user' });
      const bootstrap = openSessionRequesterBootstrapRpcRequestV1({ request: network.machineRpc.mock.calls[0]![0].request, machineId: row.id,
        installationId: 'installation', installationXWing: installationXWingFixture(installation.secretKey) });
      if (!bootstrap || !('armedWorkflow' in bootstrap) || !bootstrap.armedWorkflow || !write.triggerId) throw new Error('Expected the kept Workflow of the step');
      const keptForStep = await openRetainedArmedWorkflowV1({ sealedStart: bootstrap.armedWorkflow, installationXWingSeed: computerSeed,
        holder: { homeId: 'srv_home', accountId: 'requester', automationId: write.set.automationId, triggerId: write.triggerId,
          machineId: row.id, installationId: 'installation' } });
      expect(keptForStep?.namedSessions).toEqual(place === row.id ? [{ id: 'own-session', keyDigest: digestScopedSessionKey('own-session', sessionKey) }] : undefined);
    }
    // Refused before anything is saved: a Session on their own laptop, somebody else's Session, and one whose key isn't the one that computer has.
    for (const other of [await served('own-session', 'own-laptop', sessionKey),
      { ...await served('own-session', row.id, sessionKey), share: { accessLevel: 'edit', canApprovePermissions: false } },
      await served('own-session', row.id, new Uint8Array(32).fill(22))]) {
      network.create.mockClear();
      network.session.mockResolvedValue(other);
      const refused = await schedule().catch(error => error);
      expect(refused.failureCause?.errorCode ?? refused.code).toBe('workflow_conversation_unavailable');
      expect(network.create).not.toHaveBeenCalled();
    }
    // A Session from 0.2 has no key of its own: it opens with the paired computer's key, which stays as it is and isn't named to anyone.
    const machineKey = deriveAccountMachineKeyFromRecoverySecret(secret);
    network.create.mockClear();
    network.machineRpc.mockClear();
    network.session.mockResolvedValue(createSessionRecordFixture({ id: 'own-session', encryptionMode: 'e2ee', metadataLayoutVersion: 0, share: null,
      agentState: null, dataEncryptionKey: null, metadata: await createSessionDataKeyCipher(machineKey).seal({ path: '/work', host: 'fixture', machineId: row.id }) }));
    const pairedKey = Uint8Array.from(machineKey);
    await expect(schedule(signedInWith({ type: 'dataKey', machineKey: pairedKey, publicKey: tweetnacl.box.keyPair.fromSecretKey(machineKey).publicKey,
      contentRoot: deriveAccountContentRootV2(secret) }))).rejects.toMatchObject({ code: 'workflow_conversation_unavailable' });
    expect(pairedKey).toEqual(machineKey);
    expect(network.create).not.toHaveBeenCalled();
    expect(network.machineRpc).not.toHaveBeenCalled();

    const custody = await acquireWorkflowRequesterCredentials({ scopeId: written.triggerId, happyHomeDir, serverId: 'owner-profile',
      machineId: row.id, installationId: 'installation', serverHttpBaseUrl: origin });
    if (!custody?.armedWorkflow) throw new Error('The computer did not keep the Workflow');
    await custody.release();

    // Their own computer replaces the token while no App is open: the schedule there gets the new one, once.
    const openKept = async () => {
      const kept = await acquireWorkflowRequesterCredentials({ scopeId: written.triggerId!, happyHomeDir, serverId: 'owner-profile',
        machineId: row.id, installationId: 'installation', serverHttpBaseUrl: origin });
      try {
        return await openRetainedArmedWorkflowV1({ sealedStart: kept!.armedWorkflow!.sealedStart, installationXWingSeed: computerSeed,
          holder: { homeId: 'srv_home', accountId: 'requester', automationId: written.set.automationId, triggerId: written.triggerId!,
            machineId: row.id, installationId: 'installation' } });
      } finally { await kept?.release(); }
    };
    const { createKeptWorkflowAccountRenewal, renewKeptWorkflowAccounts } = await import('@/daemon/workflows/renewKeptWorkflowAccounts');
    stored = { ...firstSaved, triggers: [{ id: AutomationTriggerIdSchema.parse(written.triggerId), kind: 'schedule', enabled: true, revision: 0, createdAt: 1, updatedAt: 1,
      nextRunAt: 2, triggerDefinitionEnvelope: null, schedule: trigger.schedule }] };
    network.list.mockImplementation(async () => ({ automations: [stored], nextCursor: null }));
    network.reconcile.mockImplementation(async ({ input }: { input: AutomationDefinitionReconcileRequest }) => stored = { ...stored,
      templateVersion: stored.templateVersion + 1, ...(input.executionRecipe ? { executionRecipe: input.executionRecipe } : {}) });
    const own = { resolveServerFeaturesSnapshot: async () => ({ status: 'ready' as const, provenance: 'public' as const,
        features: FeaturesResponseSchema.parse({ features: { automations: { enabled: true }, workflows: { enabled: true } }, capabilities: {} }) }),
      machineId: 'own-computer', serverId: 'home', serverIdentityId: 'srv_home', serverHttpBaseUrl: origin,
      credentials: { token, encryption: { type: 'legacy' as const, secret }, credentialProvenance: 'stored_session' as const } };
    // No schedule elsewhere holds an account: one read of the schedules and nothing else.
    const schedules = network.list.getMockImplementation()!;
    network.list.mockReset().mockResolvedValue({ automations: [], nextCursor: null });
    await renewKeptWorkflowAccounts(own);
    expect(network.list).toHaveBeenCalledOnce();
    expect(accountReads).not.toHaveBeenCalled();
    network.list.mockImplementation(schedules);
    network.machineRpc.mockClear();
    await renewKeptWorkflowAccounts(own);
    expect(network.machineRpc).not.toHaveBeenCalled();
    signIn = { credentialRevision: 'csr_1123456789ABCDEFGHJKMNPQRS', accessToken: 'claude-access-2' };
    // Another computer of theirs, which has no Account key, can't open the schedule.
    await renewKeptWorkflowAccounts({ ...own, credentials: { ...own.credentials, encryption: null } });
    expect(network.machineRpc).not.toHaveBeenCalled();
    // Two accounts replaced at the same moment never save the schedule against each other.
    const renew = createKeptWorkflowAccountRenewal(() => own);
    renew();
    renew();
    network.list.mockClear();
    await vi.waitFor(() => expect(network.list).toHaveBeenCalledTimes(2), { timeout: 20_000 });
    expect((await openKept())?.signIns?.accounts).toMatchObject([{ account: claude, content: { payload: { values: { accessToken: 'claude-access-2' } } } }]);
    await renewKeptWorkflowAccounts(own);
    expect(network.machineRpc).toHaveBeenCalledOnce();
    expect(network.reconcile).toHaveBeenCalledOnce();
    // Off, or held under a key the person never saved it for: nothing is sent.
    signIn = { credentialRevision: 'csr_2123456789ABCDEFGHJKMNPQRS', accessToken: 'claude-access-3' };
    const renewed = stored;
    stored = { ...renewed, enabled: false };
    await renewKeptWorkflowAccounts(own);
    stored = renewed;
    const otherKey = Buffer.from((await createXWingDraft11Recipient(new Uint8Array(32).fill(12))).publicKey).toString('base64url');
    network.publishedMachine.mockResolvedValue({ row: { ...row, installationXWingPublicKey: otherKey }, legacyOwnerOnly: false });
    await renewKeptWorkflowAccounts(own);
    network.publishedMachine.mockResolvedValue({ row, legacyOwnerOnly: false });
    expect(network.machineRpc).toHaveBeenCalledOnce();
    expect(network.reconcile).toHaveBeenCalledOnce();

    // The person signed that computer out by hand: a newer AI account brings no sign-in back, nor does Restricted access.
    network.preparedMachine.mockImplementation(async accept => ({ machineId: row.id, status: 'found', machine: { ...row, managedMachineRef: null,
      metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0,
      ...(accept === MACHINE_PREPARED_BIRTH_PROJECTION_V1 ? { installationXWingPublicKey: computerKey } : {}) } }));
    const holdFor = (reason: 'signed_out' | 'machine_restricted' | 'sign_in_ended') => {
      stored = { ...renewed, scheduleHolds: [{ triggerId: AutomationTriggerIdSchema.parse(written.triggerId), reason }] };
    };
    for (const reason of ['signed_out', 'machine_restricted'] as const) {
      holdFor(reason);
      await renewKeptWorkflowAccounts(own);
    }
    expect(network.machineRpc).toHaveBeenCalledOnce();
    // It lost the sign-in to Restricted access and access is Full again: nothing else changed, and it starts again.
    signIn = { credentialRevision: 'csr_1123456789ABCDEFGHJKMNPQRS', accessToken: 'claude-access-2' };
    holdFor('sign_in_ended');
    await renewKeptWorkflowAccounts(own);
    expect(network.machineRpc).toHaveBeenCalledTimes(2);
    expect(network.reconcile).toHaveBeenCalledTimes(2);
    stored = renewed;

    const runId = '22222222-2222-4222-8222-222222222222';
    const started = await runRetainedArmedWorkflow({ homeId: 'srv_home', home: { token: 'computer', serverId: 'owner-profile', serverHttpBaseUrl: origin }, happyHomeDir, installationXWingSeed: computerSeed,
      requester: { ...custody, armedWorkflow: custody.armedWorkflow },
      claim: { runId, automationId: written.set.automationId, attempt: 1, expectedRevision: 1, definitionEnvelope: 'sealed-for-the-guest',
        accountCurrentness: { mode: 'e2ee', version: 1, contentKeyFingerprint },
        automationCause: AutomationRunCauseSchema.parse({ kind: 'trigger', triggerId: written.triggerId, triggerRevision: 1, triggerKind: 'schedule',
          occurrenceKey: Buffer.alloc(32, 9).toString('base64url'), occurredAt: 1000, evidence: { scheduledFor: 1000 } }) },
      run: async (claim: import('@/daemon/workflows/worker').WorkflowClaimForCoordination, credentials) => ({ start: claim.restrictedFirstStart, credentials }) });
    expect(started).toMatchObject({ start: { definition: { inlineDefinition: { blocks: [{ id: 'prompt' }] }, workspace: { directory: '/work' } }, signIns: { accounts: [{ account: claude }] } },
      credentials: { encryption: null, heldWorkflowRun: { runId } } });

    // A schedule whose only step uses their own Agent. No AI account is in it, and the saved key goes along with the Agent.
    network.preparedMachine.mockImplementation(async accept => ({ machineId: row.id, status: 'found', machine: { ...row, managedMachineRef: null,
      metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0,
      ...(accept === MACHINE_PREPARED_BIRTH_PROJECTION_V1 ? { installationXWingPublicKey: computerKey } : {}) } }));
    const ownStep = WorkflowDefinitionV1Schema.parse({ ...definition, defaults: { agentTarget: { kind: 'agent',
      identity: { pluginId: 'happier.agent.custom-acp', localId: 'custom-acp' }, definitionId: 'mine' } } });
    const addOwn = () => signedInWith({ type: 'legacy', secret }).add({ target: { kind: 'inline', definition: ownStep },
      project: { machineId: row.id, directory: '/work' }, trigger }, { surface: 'cli', authority: 'present_user' });
    network.machineRpc.mockClear();
    await expect(addOwn()).rejects.toMatchObject({ code: 'saved_secret_unavailable', details: { name: 'API_KEY', reason: 'not_shareable' } });
    expect(network.machineRpc).not.toHaveBeenCalled();
    keyOwner = 'machine-owner';
    const ownAdded = await addOwn();
    stored = { ...stored, triggers: [{ id: AutomationTriggerIdSchema.parse(ownAdded.triggerId), kind: 'schedule', enabled: true, revision: 0, createdAt: 1, updatedAt: 1,
      nextRunAt: 2, triggerDefinitionEnvelope: null, schedule: trigger.schedule }] };
    network.list.mockImplementation(schedules);
    const keptOwnAgents = async () => {
      const kept = await acquireWorkflowRequesterCredentials({ scopeId: ownAdded.triggerId!, happyHomeDir, serverId: 'owner-profile',
        machineId: row.id, installationId: 'installation', serverHttpBaseUrl: origin });
      try {
        return (await openRetainedArmedWorkflowV1({ sealedStart: kept!.armedWorkflow!.sealedStart, installationXWingSeed: computerSeed,
          holder: { homeId: 'srv_home', accountId: 'requester', automationId: ownAdded.set.automationId, triggerId: ownAdded.triggerId!,
            machineId: row.id, installationId: 'installation' } }))?.signIns?.ownAgents;
      } finally { await kept?.release(); }
    };
    expect(await keptOwnAgents()).toMatchObject([{ definition: { id: 'mine', env: {} }, secretEnvironment: { API_KEY: 'first-key' } }]);
    const { sets: [ownSet] } = await signedInWith({ type: 'legacy', secret }).list({ scope: 'account_inline' });
    expect(ownSet?.context?.armedWorkflow?.ownAgents).toEqual([{ definitionId: 'mine', updatedAt: 1, secrets: [{ resourceId: 'mine-key', revision: 1 }] }]);
    network.machineRpc.mockClear();
    await renewKeptWorkflowAccounts(own);
    expect(network.machineRpc).not.toHaveBeenCalled();
    // The key changes after the save: that computer gets the new one, once.
    ownKey = { revision: 2, value: 'second-key' };
    await renewKeptWorkflowAccounts(own);
    await renewKeptWorkflowAccounts(own);
    expect(await keptOwnAgents()).toMatchObject([{ secretEnvironment: { API_KEY: 'second-key' } }]);
    expect(network.machineRpc).toHaveBeenCalledOnce();
    // The person deletes the key: the Agent leaves that computer too.
    ownKey = null;
    await renewKeptWorkflowAccounts(own);
    await renewKeptWorkflowAccounts(own);
    expect(await keptOwnAgents()).toBeUndefined();
    expect(network.machineRpc).toHaveBeenCalledTimes(2);

    // With every App closed they switch an Action off from the command line: a schedule there gets that choice at once.
    network.preparedMachine.mockImplementation(async accept => ({ machineId: row.id, status: 'found', machine: { ...row, managedMachineRef: null,
      metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0,
      ...(accept === MACHINE_PREPARED_BIRTH_PROJECTION_V1 ? { installationXWingPublicKey: computerKey } : {}) } }));
    const chosen = await signedInWith({ type: 'legacy', secret }).add({ target: { kind: 'inline', definition },
      project: { machineId: row.id, directory: '/work' }, trigger }, { surface: 'cli', authority: 'present_user' });
    stored = { ...stored, triggers: [{ id: AutomationTriggerIdSchema.parse(chosen.triggerId), kind: 'schedule', enabled: true, revision: 0, createdAt: 1, updatedAt: 1,
      nextRunAt: 2, triggerDefinitionEnvelope: null, schedule: trigger.schedule }] };
    network.list.mockImplementation(schedules);
    const { createCliActionDeps } = await import('./createCliActionDeps');
    const { settingsDeclarationAction } = createCliActionDeps({ token, credentials: own.credentials, sessionId: '', ctx: null,
      mode: 'plain', resolveServerFeaturesSnapshot: own.resolveServerFeaturesSnapshot, serverId: own.serverId,
      serverIdentityId: own.serverIdentityId, serverHttpBaseUrl: origin });
    const switchStart = async (enabled: boolean) => ActionPolicyOutputSchemas['actions.policy.set'].parse(await settingsDeclarationAction!({
      actionId: 'actions.policy.set', input: { actionId: 'session.spawn_new', change: { kind: 'enabled', enabled } },
      context: { surface: 'cli', authority: 'present_user' }, executeOwnerAction: async () => { throw new Error('no other owner'); } }));
    const keptChoices = async () => {
      const kept = await acquireWorkflowRequesterCredentials({ scopeId: chosen.triggerId!, happyHomeDir, serverId: 'owner-profile',
        machineId: row.id, installationId: 'installation', serverHttpBaseUrl: origin });
      try {
        return (await openRetainedArmedWorkflowV1({ sealedStart: kept!.armedWorkflow!.sealedStart, installationXWingSeed: computerSeed,
          holder: { homeId: 'srv_home', accountId: 'requester', automationId: chosen.set.automationId, triggerId: chosen.triggerId!,
            machineId: row.id, installationId: 'installation' } }))?.launchFacts.actionChoices?.actions['session.spawn_new']?.enabled;
      } finally { await kept?.release(); }
    };
    network.machineRpc.mockClear();
    expect(await switchStart(false)).not.toHaveProperty('schedulesKeepEarlierChoice');
    expect(await keptChoices()).toBe(false);
    expect(network.machineRpc).toHaveBeenCalledOnce();
    // When this computer can't renew the hosted start, the choice is saved and the command tells the person.
    stored = { ...stored, arming: { kind: 'hosted', scope: 'own' } };
    expect(await switchStart(true)).toMatchObject({ schedulesKeepEarlierChoice: true });
    // The choice counts, whatever happens to the schedules.
    network.list.mockRejectedValue(new Error('offline'));
    expect(await switchStart(false)).toEqual({ actionId: 'session.spawn_new', change: { kind: 'enabled', enabled: false }, schedulesKeepEarlierChoice: true });
    expect(network.machineRpc).toHaveBeenCalledOnce();

    // Save a Role-backed schedule while signed in, then use the real held start with neither an App nor the guest's Account key.
    const providers = [...readCurrentContributionRegistry().providersByContributionKey]
      .map(([contributionKey, { definition, provenance }]) => ({ contributionKey, definition, provenance }));
    const changeProvider = createAccountProviderActionExecuteV1({ assertCurrent() {}, now: () => 10,
      readDefinitions: async () => providers, readCatalog: async () => ({ status: 'ready', revision: 1, catalog: providerCatalog }),
      writeCatalog: async ({ catalog }) => { providerCatalog = catalog; return { status: 'updated' }; } });
    expect(await changeProvider(parseProviderActionRequestV1('providers.connections.create_contribution', { action: 'createContribution',
      connectionId: 'mine', contributionKey: 'happier.provider.deepseek/deepseek', displayName: 'My Provider',
      savedSecretId: formatSharedSavedSecretRefV1('mine-key'), enable: true }), {})).toMatchObject({ ok: true });
    const withGrant = { ...providerCatalog, machineGrants: [{ ...providerCatalog.accountGrants[0]!, machineId: row.id, endpointSetFingerprint: 'address' }] };
    ownKey = { revision: 3, value: 'guest-provider-key' };
    keyOwner = 'requester';
    const roleWorkflow = WorkflowDefinitionV1Schema.parse({ version: 1, defaults: {},
      blocks: [{ ...definition.blocks[0], name: 'Harbor check', execution: { roleId } }] });
    const addRoleSchedule = () => actions.add({ target: { kind: 'inline', definition: roleWorkflow },
      project: { machineId: row.id, directory: '/work' }, trigger }, { surface: 'cli', authority: 'present_user' });
    providerCatalog = withGrant;
    const [{ bootstrapAccountSettingsContext }, { resetActiveAccountSettingsSnapshotForTests }, { refreshActiveProviderConnectionsCatalog }] = await Promise.all([
      import('@/settings/accountSettings/bootstrapAccountSettingsContext'), import('@/settings/accountSettings/activeAccountSettingsSnapshot'),
      import('@/providers/settings/hydrate')]);
    onTestFinished(resetActiveAccountSettingsSnapshotForTests);
    await runWithServerHttpBaseUrl(origin, async () => {
      const credentials = { token, encryption: { type: 'legacy' as const, secret } };
      await bootstrapAccountSettingsContext({ credentials, mode: 'blocking', refresh: 'force' });
      expect(await refreshActiveProviderConnectionsCatalog({ credentials })).toMatchObject({ status: 'ready' });
    });
    const roleSchedule = await addRoleSchedule();
    if (!roleSchedule.triggerId) throw new Error('Expected a Role schedule');
    const roleTriggerId = AutomationTriggerIdSchema.parse(roleSchedule.triggerId);
    stored = { ...stored, triggers: [{ id: roleTriggerId, kind: 'schedule', enabled: true, revision: 1, createdAt: 1, updatedAt: 1,
      nextRunAt: 2000, triggerDefinitionEnvelope: null, schedule: trigger.schedule }] };
    network.list.mockImplementation(schedules);
    const listedRoleSchedule = async () => (await actions.list({ scope: 'account_inline' })).sets[0];
    const dueRole = async () => {
      const requester = await acquireWorkflowRequesterCredentials({ scopeId: roleTriggerId, happyHomeDir, serverId: 'owner-profile',
        machineId: row.id, installationId: 'installation', serverHttpBaseUrl: origin });
      if (!requester?.armedWorkflow) throw new Error('Expected the saved Role start');
      try {
        return await runRetainedArmedWorkflow({ homeId: 'srv_home', home: { token: 'computer', serverId: 'owner-profile', serverHttpBaseUrl: origin },
          happyHomeDir, installationXWingSeed: computerSeed, requester: { ...requester, armedWorkflow: requester.armedWorkflow },
          claim: { runId: '33333333-3333-4333-8333-333333333333', automationId: roleSchedule.set.automationId, attempt: 1, expectedRevision: 1,
            definitionEnvelope: 'sealed-for-the-guest', accountCurrentness: { mode: 'e2ee', version: 1, contentKeyFingerprint },
            automationCause: AutomationRunCauseSchema.parse({ kind: 'trigger', triggerId: roleTriggerId, triggerRevision: 1, triggerKind: 'schedule',
              occurrenceKey: Buffer.alloc(32, 8).toString('base64url'), occurredAt: 2000, evidence: { scheduledFor: 2000 } }) },
          run: async (claim: import('@/daemon/workflows/worker').WorkflowClaimForCoordination, credentials) => {
            const birth = credentials.heldWorkflowRun?.birth;
            const authored = claim.restrictedFirstStart?.definition.inlineDefinition;
            const block = authored?.blocks[0];
            if (!birth || !authored || block?.kind !== 'step') throw new Error('Expected the saved Workflow step');
            const selected = resolveWorkflowStepSelectionV1({ defaults: authored.defaults, step: block.execution,
              roleSelection: readRequesterWorkflowRoleSelectionV1(birth.roles) });
            return { instructions: selected.role?.instructions, encryption: credentials.encryption,
              provider: selectWorkflowStepProviderV1(birth.signIns, selected.selection.modelSelection, { machineId: row.id, own: false }) };
          } });
      } finally { await requester.release(); }
    };
    const expectDueRole = async (text: string) => expect(await dueRole()).toMatchObject({
      instructions: roleInstructionsFromTextV1(text), encryption: null,
      provider: { ok: true, keys: { HAPPIER_SESSION_PROVIDER_KEY_1: 'guest-provider-key' } } });
    await expectDueRole('First harbor directions');
    const savedCopy = (await listedRoleSchedule())?.context?.armedWorkflow;
    expect(savedCopy).not.toHaveProperty('failingSteps');
    expect(savedCopy).toMatchObject({ rolesDigest: expect.any(String),
      providerConnections: [{ connectionId: 'mine', version: expect.any(String) }] });
    const refreshProviders = () => runWithServerHttpBaseUrl(origin, () => refreshActiveProviderConnectionsCatalog({
      credentials: { token, encryption: { type: 'legacy', secret } },
    }));
    providerCatalog = { ...withGrant, machineGrants: [] };
    await refreshProviders();
    expect(await listedRoleSchedule()).toMatchObject({ armedWorkflowOutdated: true });
    await expectDueRole('First harbor directions');
    providerCatalog = withGrant;
    await refreshProviders();

    const resaveRoleSchedule = () => actions.update({ automationId: stored.id, triggerId: roleTriggerId,
      expectedRevision: stored.templateVersion, patch: { trigger: { kind: 'schedule', schedule: trigger.schedule }, enabled: true } },
    { surface: 'cli', authority: 'present_user' });
    roleText = 'Updated harbor directions';
    bodyVersion++;
    expect(await listedRoleSchedule()).toMatchObject({ armedRolesOutdated: true });
    await expectDueRole('First harbor directions');
    await resaveRoleSchedule();
    const resaved = await listedRoleSchedule();
    expect(resaved?.armedRolesOutdated).toBeUndefined();
    expect(resaved?.context?.armedWorkflow?.rolesDigest).not.toBe(savedCopy?.rolesDigest);
    await expectDueRole(roleText);

    roleText = undefined;
    expect(await listedRoleSchedule()).toMatchObject({ armedRolesOutdated: true, triggers: [{ enabled: true, nextRunAt: 2000 }] });
    await expectDueRole('Updated harbor directions');
    await resaveRoleSchedule();
    const deleted = await listedRoleSchedule();
    expect(deleted?.armedRolesOutdated).toBeUndefined();
    expect(deleted?.context?.armedWorkflow?.failingSteps).toMatchObject([{ name: 'Harbor check', roleUnavailable: true }]);
    await expect(dueRole()).rejects.toMatchObject({ refusal: { code: 'role_target_unavailable' } });

    // A grant for this exact computer is required, even when the guest has enabled the Provider on their Account.
    roleText = 'Updated harbor directions';
    providerCatalog = { ...withGrant, machineGrants: [] };
    await expect(resaveRoleSchedule()).rejects.toMatchObject({ code: 'placement_cannot_use_provider' });
    const withOverriddenRole = WorkflowDefinitionV1Schema.parse({ ...roleWorkflow, defaults: { roleId },
      blocks: [{ ...definition.blocks[0], execution: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } } }] });
    const unused = await actions.add({ target: { kind: 'inline', definition: withOverriddenRole },
      project: { machineId: row.id, directory: '/work' }, trigger }, { surface: 'cli', authority: 'present_user' });
    expect(unused.triggerId).toBeDefined();
    expect(unused.set.context?.armedWorkflow?.providerConnections).toBeUndefined();
  }, 60_000);
  it('authors and opens a Workflow trigger on a root-only daemon', async () => {
    const contentRoot = new Uint8Array(32).fill(8);
    const predecessor = createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee',
      material: { type: 'legacy', secret: new Uint8Array(32).fill(7) } });
    network.currentness.mockResolvedValue({ mode: 'e2ee', version: 1, signingKeyFingerprint: null, updatedAt: 1,
      contentKeyFingerprint: convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(predecessor.contentPublicKeyFingerprint),
      accountScopedWriteV2At: 1,
      rotatedContentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(await deriveAccountXWingDraft11PublicKey(contentRoot)) });
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const actions = createCliWorkflowTriggerActions({ credentials: { token: 'token',
      encryption: { type: 'rotatedContent', contentRoot, recoveryLocator: new Uint8Array(32).fill(9) } },
      resolveWorkflow: async () => ({ definition }) });
    const written = await actions.add({ target: { kind: 'inline', definition },
      project: { machineId: 'machine', directory: '/work' }, trigger });
    const recipe = stored.executionRecipe;
    if (recipe?.v !== 2 || recipe.workflow.t !== 'encrypted') throw new Error('Expected an encrypted Workflow recipe');
    expect(openAccountScopedBlobCiphertext({ kind: 'automation_template_payload', ciphertext: recipe.workflow.c,
      material: { type: 'contentRoot', contentRoot } })).toMatchObject({ format: 'account_scoped_v2' });
    expect(written.set.context?.inlineDefinition).toEqual(definition);
  });
  it('opens real E2EE context only while the Account mode and key witness match', async () => {
    const secret = new Uint8Array(32).fill(7);
    const material = createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee', material: { type: 'legacy', secret } });
    network.currentness.mockResolvedValue({ mode: 'e2ee', version: 1, signingKeyFingerprint: null,
      contentKeyFingerprint: convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(material.contentPublicKeyFingerprint), updatedAt: 1 });
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const actions = createCliWorkflowTriggerActions({ credentials: { token: 'token', encryption: { type: 'legacy', secret } },
      resolveWorkflow: async () => ({ definition }) });
    const written = await actions.add({ target: { kind: 'inline', definition }, project: { machineId: 'machine', directory: '/work' }, trigger });
    expect(stored.executionRecipe?.v === 2 && stored.executionRecipe.workflow.t).toBe('encrypted');
    expect(written.set.context?.inlineDefinition).toEqual(definition);
    network.currentness.mockResolvedValue({ mode: 'plain', version: 2, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 2 });
    await expect(actions.list({ scope: 'account_inline' })).rejects.toMatchObject({ code: 'content_unavailable' });
  });
  it.each(['plain', 'e2ee'] as const)('validates the saved Workflow audience before encoding the %s trigger context', async (mode) => {
    const secret = new Uint8Array(32).fill(7);
    const material = createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee', material: { type: 'legacy', secret } });
    network.currentness.mockResolvedValue({ mode, version: 1, signingKeyFingerprint: null,
      contentKeyFingerprint: mode === 'plain' ? null
        : convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(material.contentPublicKeyFingerprint), updatedAt: 1 });
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const actions = createCliWorkflowTriggerActions({ credentials: { token: 'token',
      encryption: mode === 'plain' ? null : { type: 'legacy', secret } },
      resolveWorkflow: async () => ({ definition, owner: { kind: 'account', accountId: 'author' } }), resolveWorkflowTeamIds: async () => ['team-one', 'team-two'] });
    const input = { workflow: '11111111-1111-4111-8111-111111111111', project: { machineId: 'machine', directory: '/work' }, trigger };
    await expect(actions.add(input)).rejects.toMatchObject({ code: 'visible_team_not_granted' });
    expect(network.create).not.toHaveBeenCalled();
    const written = await actions.add({ ...input, visibleTeamId: 'team-two' });
    expect(written.set.context?.visibleTeamId).toBe('team-two');
    expect(stored.executionRecipe).toMatchObject({ v: 2, workflow: { t: mode === 'plain' ? 'plain' : 'encrypted' } });
  });
  it.each([['a member of the owning Team', ['orchard'], 'orchard'], ['a member of another Team it is shared with', ['neighbours'], 'neighbours'],
    ['a guest', undefined, null]] as const)('saves the trigger of %s for the Team that reaches it', async (_who, memberTeamIds, visibleTeamId) => {
    network.currentness.mockResolvedValue({ mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
    const workflow = '11111111-1111-4111-8111-111111111111';
    network.grants.mockResolvedValue({ artifactId: workflow, owner: { kind: 'team', teamId: 'orchard' }, access: 'edit', canManageGrants: false, canDelete: false,
      ...(memberTeamIds ? { memberTeamIds: [...memberTeamIds] } : {}), grants: [] });
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const actions = createCliWorkflowTriggerActions({ credentials: { token: 'token', encryption: null },
      resolveWorkflow: async () => ({ definition, owner: { kind: 'team', teamId: 'orchard' } }) });
    const written = await actions.add({ workflow, project: { machineId: 'machine', directory: '/work' }, trigger });
    expect(written.set.context?.visibleTeamId).toBe(visibleTeamId);
  });
  it('keeps scoped trigger writes in the authorized Session and the keyless Account codec', async () => {
    network.currentness.mockResolvedValue({ mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
    const { createCliWorkflowTriggerActions } = await import('./workflowTriggers');
    const actions = createCliWorkflowTriggerActions({ credentials: { token: 'token', encryption: null }, resolveWorkflow: async () => ({ definition }),
      resolveSession: async () => ({ project: { machineId: 'session-machine', directory: '/session-work' }, nativeGoalOwner: false }) });
    const written = await actions.add({ lifetimeSession: { sessionId: 'session-one',
      onComplete: { kind: 'originating_session' } }, target: { kind: 'inline', definition }, trigger });
    expect(written.set.health).toBe('available');
    expect(stored).toMatchObject({ scopeSessionId: 'session-one', assignments: [{ machineId: 'session-machine' }], executionRecipe: {
      v: 2, workflow: { t: 'plain', v: { workspace: { directory: '/session-work' }, onComplete: { kind: 'originating_session' } } },
    } });
    expect((await actions.list({ scope: 'account_inline' })).sets).toEqual([]);
    expect((await actions.list({ lifetimeSession: { sessionId: 'session-one' } })).sets).toHaveLength(1);
  });
});
