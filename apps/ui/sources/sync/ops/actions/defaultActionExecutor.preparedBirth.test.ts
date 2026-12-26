import { installationRecipientAnswerFixture, installationXWingFixture, machineRowKeysFixture, installationXWingPublicKeyFixture } from '../../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { PROFILE_REFERENCE_GUARD_ROUTE_V1, PROFILE_RECORDS_ROUTE_V1, PROFILE_RECORD_READ_ROUTE_V1, PROFILE_ROWS_ROUTE_V1,
    ProfileRowMutationV1Schema, ProfileRowReadRequestV1Schema, openProfileRecordContentV1,
    type ProfileRecordContentV1 } from '@happier-dev/protocol/profiles/profileRecordV1';
import { PROFILE_TRANSFER_ROUTE_V1 } from '@happier-dev/protocol/profiles/profileTransferV1';
import { RoleActionOutputSchemasV1 } from '@happier-dev/protocol/prompts/roles/roleActionsV1';
import { readRoleInlineInstructionsV1 } from '@happier-dev/protocol/prompts/roles/roleInstructionsV1';
import { roleInstructionsFromTextV1 } from '@happier-dev/protocol/prompts/roles/roleInstructionsV1';
import { LaunchProfileV2Schema, SESSION_PRESET_BODY_VERSION } from '@happier-dev/protocol/profiles/v2/schema';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { SessionCreationKeyV1Schema, SessionCreationTagV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationIdentityV1';
import { SessionSpawnNewInputV2Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { openManagedControllerActionCodecV1, openSessionRequesterBootstrapRpcRequestV1, readProvenSessionRequesterRequestV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { verifyRequesterAccountKeyProofV1 } from '@happier-dev/protocol/crypto/accountKeyProofV1';
import { SessionPendingTemplateOnboardingRequestV1Schema } from '@happier-dev/protocol/sessions/messages/sessionPendingMachineAdmissionV1';
import { createHomeGovernanceHarness, installHomeGovernanceBoundaries } from '@/dev/testkit/harness/homeGovernanceHarness';
import { makeSignedAccountResourceRecipient } from '@/dev/testkit/harness/accountResourceRecipient';
import { installDisconnectedServerSocketBoundary } from '@/dev/testkit/harness/serverAccountConnectionHarness';
import { createSessionMetadataHttpBoundary } from '@/dev/testkit/harness/sessionMetadataHttpBoundary';
import { createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { loadSyncSingletonForTests } from '@/dev/testkit/harness/syncSingletonLoader';
import { standardCleanup } from '@/dev/testkit/cleanup/standardCleanup';
import { PREDECESSOR_ACCOUNT_WRITE_POLICY_FIXTURE, createAccountEncryptionCurrentnessFixtureForCredentials, createSealingLegacyAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { projectBotTemplateArtifactHeaderV1, type BotTemplateArtifactV1 } from '@happier-dev/protocol/bots/templates/botTemplateV1';
import { TokenStorage } from '@/auth/storage/tokenStorage';
import { decodeEncryptedDataKeyEnvelopeV1Base64, openEncryptedDataKeyEnvelopeV1, readEncryptedDataKeyEnvelopeV1Tag } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { ENCRYPTED_DATA_KEY_LEGACY_TAG, ENCRYPTED_DATA_KEY_SELF_TAG } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { createXWingDraft11Recipient, deriveAccountXWingDraft11PublicKey, loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';
import { deriveAccountContentRootV2, deriveAccountXWingSeedV1 } from '@happier-dev/protocol/crypto/keyDerivation';
import { ExternalActionExecutionAuthorizationRequestV1Schema, ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { prepareExternalActionResponseV2, projectExternalActionEncryptionBindingV2 } from '@happier-dev/protocol/actions/externalActionEncryption';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1 } from '@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1';
import { requesterMachineNoticeKey } from '@happier-dev/protocol/machines/managed/requesterMachineNotice';
import { SessionSpawnNewMachineActionInputV2Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { buildCommittedLaunchMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import { createWorkflowAutomationHttpBoundary } from '@/dev/testkit/harness/workflowAutomationHttpBoundary';
import { createSessionCreateOrLoad } from '@/sync/domains/session/hostedSystemSession';
import { computeAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';
import { SESSION_LAUNCH_HEADER_V1 } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { projectAutomationSessionLifecycleLaunchProfileId } from '@happier-dev/protocol/automations/automationSessionLifecycle';
import { resolveAccountContentSecretKey } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { McpServerCatalogRowMutationV1Schema, sealMcpServerCatalogContentV1, openMcpServerCatalogContentV1,
    MCP_SERVER_CATALOG_ROWS_ROUTE_V1 } from '@happier-dev/protocol/mcp/servers/serverRowsV1';
import { readSessionCapabilitySelectionFromMetadataV1 } from '@happier-dev/protocol/reach/sessionCapabilityMetadataV1';
import { readConnectedServiceMaterializationIdentityV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/connectedServiceMaterializationIdentityV1';
import { createMachineFixture, createMachineMetadataFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { sealMachineInstallationKeySelfBindingV1 } from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { createPredecessorSessionOwnerWriteContentFixture } from '@/dev/testkit/fixtures/sessionDisplayFixtures';
import tweetnacl from 'tweetnacl';
import { encodeBase64, decodeBase64 } from '@/encryption/base64';


const homes = createHomeGovernanceHarness();
const birthInstallation = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
/** What the computer's daemon publishes at its start: the installation key, confirmed with the Account content root. */
function confirmedBirthInstallation(id: string, secret: Uint8Array, homeId = 'srv_birth', installationId = 'test-installation') {
    return { installationKeySelfBindingV1: sealMachineInstallationKeySelfBindingV1({
        target: { homeId, accountId: 'recipient', machineId: id, installationId, installationPublicKey: birthInstallation.publicKey,
            installationXWingPublicKey: installationXWingPublicKeyFixture(birthInstallation.publicKey) },
        contentRoot: deriveAccountContentRootV2(secret), randomBytes: tweetnacl.randomBytes }) };
}
function answerBirthMachineRead(serverId: string, isolationV1?: { environment: 'managed-guest'; provisionerId: string }, confirmedBy?: Uint8Array) {
    homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async raw => {
        const response = createMachineReadBatchResponseFixture(raw, id => ({
            ...createPlainMachineRowFixture({ id, accountId: 'recipient', ...(isolationV1 ? {
                machine: createMachineFixture({ id, metadata: createMachineMetadataFixture({ isolationV1 }) }),
            } : {}) }),
            ...machineRowKeysFixture(birthInstallation, 'test-installation'),
            accessClass: 'full',
            ...(confirmedBy ? confirmedBirthInstallation(id, confirmedBy) : {}),
        }));
        return { body: await response.json() };
    } });
}
installHomeGovernanceBoundaries(homes);
installDisconnectedServerSocketBoundary();
await loadSyncSingletonForTests();
const { createSessionFixture } = await import('@/dev/testkit/fixtures/sessionFixtures');
const { readUiOwnedSessionForAction } = await import('./botTemplateActionDeps');
const { buildResumeSessionBaseOptionsFromSession } = await import('@/sync/domains/session/resume/resumeSessionBase');
const { createDefaultActionExecutor } = await import('./defaultActionExecutor');
const { captureLazyActionAccountContext } = await import('./actionAccountContext');
const { createEncryptionFromAuthCredentials } = await import('@/auth/encryption/createEncryptionFromAuthCredentials');
const { resolveAccountScopedCryptoMaterialFromCredentials } = await import('@/sync/domains/connectedServices/resolveAccountScopedCryptoMaterialFromCredentials');
const { resetMcpServerCatalogSnapshotsForTests } = await import('@/sync/store/settings/mcpServerCatalogSnapshot');
const { resetMcpServerCatalogEngineForTests } = await import('@/sync/engine/settings/mcpServerCatalogEngine');
beforeEach(async () => {
    resetMcpServerCatalogEngineForTests();
    resetMcpServerCatalogSnapshotsForTests();
    await homes.reset();
});
afterEach(() => {
    resetMcpServerCatalogEngineForTests();
    resetMcpServerCatalogSnapshotsForTests();
    standardCleanup();
});

it.each([
    { source: 'binding', target: 'host', explicit: undefined, expected: undefined },
    { source: 'selection', target: 'host', explicit: undefined, expected: undefined },
    { source: 'selection', target: 'guest', explicit: undefined, expected: 'off' },
    { source: 'selection', target: 'guest', explicit: 'on', expected: 'on' },
] as const)('commits the browser Bot Team model and Codex sandbox ($source/$target/$explicit)', async ({ source, target, explicit, expected }) => {
    const serverId = await homes.addHome({ name: 'Birth Home', serverUrl: 'https://browser-birth.test',
        serverIdentityId: 'srv_birth', accountId: 'recipient', currentAccount: true, accountEncryptionMode: 'plain' });
    answerBirthMachineRead(serverId, target === 'guest' ? { environment: 'managed-guest', provisionerId: 'happier.machine.lima/lima' } : undefined);
    const team = { teamId: 'team', resourceId: 'team-provider', expectedResourceRevision: 0, deliveryMode: 'brokered' };
    const model = { agentTargetKey: 'agent:happier.agent.codex/codex', modelId: 'team-bot-model' };
    const selection = { v: 2, updatedAt: 0, ref: { source: 'team_resource', ...team, ...model } };
    const binding = { v: 1, slot: { kind: 'provider_model' }, ...team, providerModelSelection: model };
    const creationKey = SessionCreationKeyV1Schema.parse('browser-bot-copy');
    const input = SessionSpawnNewInputV2Schema.parse({ creationKey,
        executionTarget: { serverId, machineId: 'asleep-machine' }, directory: { kind: 'managed' }, permissionMode: 'read-only',
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
        configuration: { mode: { value: null, updatedAtMs: 0 },
            model: { value: null, updatedAtMs: 0, selectionSource: 'inherited' },
            permissionIntent: { value: null, updatedAtMs: 0 },
            options: { reasoning_effort: { value: 'minimal', updatedAtMs: 0 } },
            ...(explicit ? { nativeSandbox: explicit } : {}) },
        ...(source === 'binding' ? { teamCredentialBindings: [binding] } : { modelSelection: selection }),
    });
    const boundary = createSessionMetadataHttpBoundary(() => ({}));
    let birthRequest: unknown;
    homes.answer(serverId, 'POST /v1/sessions', { select: async (raw, http) => {
        birthRequest = raw;
        if (!http.init) throw new Error('Expected the Session birth request');
        const response = boundary.createSessionFromPost('browser-bot', http.init);
        return { status: response.status, body: await response.json(), headers: Object.fromEntries(response.headers) };
    } });
    homes.answer(serverId, 'GET /v1/access-keys/browser-bot/asleep-machine', { body: { accessKey: { data: 'bound-key' } } });
    homes.answer(serverId, '/v2/sessions/browser-bot/pending/template-onboarding', { select: raw => {
        const { request } = SessionPendingTemplateOnboardingRequestV1Schema.parse(raw);
        return { body: { v: 1, result: { status: 'accepted', localId: request.localId } } };
    } });
    const account = await captureLazyActionAccountContext(serverId);
    try {
        const { createUiPreparedSessionBirthV1 } = await import('./preparedSessionBirth');
        const result = await createUiPreparedSessionBirthV1(account, {
            ...input, creationKey, admittedInput: input, actionCaller: { kind: 'host' },
            sessionCreationTag: SessionCreationTagV1Schema.parse(`create:v1:${'a'.repeat(43)}`),
        }, { beforeLaunch: async () => {}, hostOnboarding: { templateName: 'Helper', templateVersion: '1.0.0' } });
        expect(result).toMatchObject({ type: 'success', sessionId: 'browser-bot', initialInput: { status: 'accepted' } });
        expect(birthRequest).toHaveProperty('teamCredentialBindings', [binding]);
        expect(birthRequest).toHaveProperty('ownerMetadata.v.system.sessionCreationCorrespondenceV1.recipe.modelSelection', selection);
        expect(birthRequest).toHaveProperty('ownerMetadata.v.runtime.modelSelectionIntentV2', selection);
        expect(birthRequest).toHaveProperty('ownerMetadata.v.runtime.acpConfigOptionOverridesV1.overrides.reasoning_effort.value', 'minimal');
        if (expected) {
            expect(birthRequest).toHaveProperty('ownerMetadata.v.runtime.nativeSandbox', expected);
        } else {
            expect(birthRequest).not.toHaveProperty('ownerMetadata.v.runtime.nativeSandbox');
        }
    } finally {
        account.dispose();
    }
});

it.each([
    { recoveryKey: 'replaced', target: 'cloud', accessClass: 'full', expected: ENCRYPTED_DATA_KEY_SELF_TAG },
    { recoveryKey: 'replaced', target: 'cloud', accessClass: 'restricted', expected: 'access_denied' },
    { recoveryKey: 'replaced', target: 'persistent', accessClass: 'full', expected: ENCRYPTED_DATA_KEY_SELF_TAG },
    { recoveryKey: 'original', target: 'cloud', accessClass: 'full', expected: ENCRYPTED_DATA_KEY_LEGACY_TAG },
] as const)('starts on the person\'s own Machine only in a key format it can open ($recoveryKey/$target/$accessClass)', async ({ recoveryKey, target, accessClass, expected }) => {
    const serverId = await homes.addHome({ name: 'Birth Home', serverUrl: 'https://browser-birth.test',
        serverIdentityId: 'srv_birth', accountId: 'recipient', currentAccount: true, accountEncryptionMode: 'e2ee' });
    const stored = await TokenStorage.getCredentialsForServerUrl('https://browser-birth.test', { serverId });
    if (!stored) throw new Error('Missing credentials');
    const secret = new Uint8Array(32).fill(17);
    const locator = new Uint8Array(32).fill(29);
    const credentials = { token: stored.token, secret: encodeBase64(secret, 'base64url'),
        ...(recoveryKey === 'replaced' ? { recoveryLocator: encodeBase64(locator, 'base64url') } : {}) };
    const currentRecipient = await createXWingDraft11Recipient(deriveAccountXWingSeedV1(deriveAccountContentRootV2(secret)));
    const locatorFingerprint = computeAccountEncryptionMigrateKeyFingerprintV1(locator);
    homes.answer(serverId, 'GET /v1/account/encryption/currentness', { body: {
        ...createAccountEncryptionCurrentnessFixtureForCredentials(credentials), pqEnrollmentAvailable: true,
        ...(recoveryKey === 'replaced' ? { signingKeyFingerprint: locatorFingerprint, contentKeyFingerprint: locatorFingerprint,
            rotatedContentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(currentRecipient.publicKey),
            accountScopedWriteV2At: 12 } : {}),
    } });
    await homes.switchAccount(serverId, 'recipient', credentials);
    homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async raw => {
        const response = createMachineReadBatchResponseFixture(raw, id => {
            const row = createPlainMachineRowFixture({ id, accountId: 'recipient' });
            return { ...row, metadata: null, accessClass, access: { ...row.access, resourceMode: 'e2ee' },
                ...(target === 'cloud' ? { managedMachineRef: { homeId: 'srv_birth', managedId: 'own-cloud' } } : {}),
                ...machineRowKeysFixture(birthInstallation, 'test-installation') };
        });
        return { body: await response.json() };
    } });
    const postedKeyTags: unknown[] = [];
    homes.answer(serverId, 'POST /v1/sessions', { select: raw => {
        const key = raw && typeof raw === 'object' ? Reflect.get(raw, 'dataEncryptionKey') : null;
        const envelope = typeof key === 'string' ? decodeEncryptedDataKeyEnvelopeV1Base64(key) : null;
        postedKeyTags.push(envelope && readEncryptedDataKeyEnvelopeV1Tag(envelope));
        // The submitted key format is the subject; Home's answer ends the start here.
        return { status: 400, body: { error: 'invalid-params' } };
    } });
    const creationKey = SessionCreationKeyV1Schema.parse('browser-bot-copy');
    const input = SessionSpawnNewInputV2Schema.parse({ creationKey,
        executionTarget: { serverId, machineId: 'asleep-machine' }, directory: { kind: 'managed' },
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } });
    const account = await captureLazyActionAccountContext(serverId);
    try {
        const { createUiPreparedSessionBirthV1 } = await import('./preparedSessionBirth');
        const started = createUiPreparedSessionBirthV1(account, {
            ...input, creationKey, admittedInput: input, actionCaller: { kind: 'host' },
            sessionCreationTag: SessionCreationTagV1Schema.parse(`create:v1:${'a'.repeat(43)}`),
        }, { beforeLaunch: async () => {}, hostOnboarding: { templateName: 'Helper', templateVersion: '1.0.0' } });
        if (expected === 'access_denied') {
            await expect(started).rejects.toMatchObject({ code: 'access_denied' });
        } else {
            await expect(started).rejects.toBeDefined();
        }
        expect(postedKeyTags).toEqual(typeof expected === 'number' ? [expected] : []);
    } finally {
        account.dispose();
    }
});

it.each([
    { mode: 'plain', outcome: 'accepted' }, { mode: 'plain', outcome: 'lost_response' },
    { mode: 'plain', outcome: 'rejoined' }, { mode: 'plain', outcome: 'retired' },
    { mode: 'e2ee', outcome: 'accepted' }, { mode: 'e2ee', outcome: 'unconfirmed_installation' }, { mode: 'e2ee', outcome: 'team' },
    { mode: 'e2ee', outcome: 'own_root' }, { mode: 'e2ee', outcome: 'own_root_team' },
    { mode: 'e2ee', outcome: 'own_root_current' },
    { mode: 'e2ee', outcome: 'restricted' }, { mode: 'e2ee', outcome: 'ephemeral' },
] as const)('commits prepared browser birth before content and host onboarding without Machine RPC ($mode/$outcome)', async ({ mode, outcome }) => {
    const ordinarySetupBirth = mode === 'plain' && outcome === 'accepted';
    const forbiddenDelivery = outcome === 'restricted' || outcome === 'ephemeral';
    const encryptedGuest = mode === 'e2ee' && (outcome === 'accepted' || outcome === 'unconfirmed_installation' || forbiddenDelivery);
    const teamAudience = outcome === 'team' || outcome === 'own_root_team';
    const currentOwner = outcome === 'own_root_current';
    const ownRoot = outcome === 'own_root' || outcome === 'own_root_team' || currentOwner;
    const protectedBirth = ownRoot;
    let targetAccount = 'recipient';
    const serverId = await homes.addHome({ name: 'Birth Home', serverUrl: 'https://browser-birth.test',
        serverIdentityId: 'srv_birth', accountId: 'recipient', currentAccount: true, accountEncryptionMode: mode });
    answerBirthMachineRead(serverId, undefined, mode === 'e2ee' ? new Uint8Array(32).fill(9) : undefined);
    const storedCredentials = await TokenStorage.getCredentialsForServerUrl('https://browser-birth.test', { serverId });
    if (!storedCredentials) throw new Error('Missing credentials');
    const credentials = mode === 'e2ee' ? { token: storedCredentials.token, secret: encodeBase64(new Uint8Array(32).fill(9), 'base64url') } : storedCredentials;
    if (mode === 'e2ee') await homes.switchAccount(serverId, 'recipient', credentials);
    if (encryptedGuest || ownRoot) {
        const encryption = await createEncryptionFromAuthCredentials(credentials);
        const machineKey = new Uint8Array(32).fill(15);
        const codec = await encryption.openEncryption(machineKey);
        const [metadata] = await codec.encrypt([createMachineMetadataFixture({ isolationV1: {
            environment: 'managed-guest', provisionerId: 'happier.machine.lima/lima',
        } })]);
        const dataEncryptionKey = encodeBase64(await encryption.encryptEncryptionKey(machineKey, { suite: 'legacy', purpose: 'machine' }), 'base64');
        homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async raw => {
            const response = createMachineReadBatchResponseFixture(raw, id => {
                const row = createPlainMachineRowFixture({ id, accountId: targetAccount });
                return { ...row, metadata: encodeBase64(metadata!, 'base64'), dataEncryptionKey,
                    accessClass: outcome === 'restricted' ? 'restricted' as const : 'full' as const,
                    ...(outcome === 'ephemeral' ? { kind: 'ephemeral_session_runner' as const } : {}),
                    access: { ...row.access, resourceMode: 'e2ee' },
                    ...machineRowKeysFixture(birthInstallation, 'test-installation'),
                    ...(outcome === 'unconfirmed_installation' ? {} : confirmedBirthInstallation(id, new Uint8Array(32).fill(9))) };
            });
            return { body: await response.json() };
        } });
    }
    homes.answer(serverId, 'GET /v1/account/encryption/currentness', {
        body: { ...createAccountEncryptionCurrentnessFixtureForCredentials(credentials),
            ...(ownRoot ? { pqEnrollmentAvailable: true } : {}),
            ...(currentOwner ? { accountScopedWriteV2At: 1 } : {}) },
    });
    let sessionDataEncryptionKey: string | null = null;
    const creationKey = SessionCreationKeyV1Schema.parse('browser-bot-copy');
    const sideChatUiRouteV1 = { rendererId: 'side-chat-opener', recordPin: { kind: 'workflow', id: 'release' } };
    const input = SessionSpawnNewInputV2Schema.parse({ creationKey,
        executionTarget: { serverId, machineId: 'asleep-machine' }, directory: { kind: 'managed' },
        profileId: 'birth-preset',
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
        identity: { bot: { kind: 'bot' }, createdAsBot: true }, memoryEnabled: false,
        sideChatUiRouteV1,
        connectedServices: { v: 2, bindingsByServiceId: {
            'happier.agent.codex/openai-codex': { source: 'connected', selection: 'group', groupId: 'codex-pool' },
        } },
        organizationPlacement: { folderId: 'bot-section', tagIds: ['bot-tag'] },
        ...(teamAudience ? { initialAccess: { grants: [{ subject: { kind: 'team', teamId: 'team' }, accessLevel: 'view', canApprovePermissions: false }] } } : {}) });
    const events: string[] = [];
    let machineBound = false;
    const onboardingTimings: unknown[] = [];
    const postedBootstraps: Array<{ sealedBootstrap: unknown; disposition: 'created' | 'rejoined' }> = [];
    const boundary = createSessionMetadataHttpBoundary(() => ({}));
    const readBirthBatch = createSessionReadBatchFetchBoundary(async (url, init) => boundary.handle(url, init));
    homes.answer(serverId, 'POST /v2/sessions/read-batch', { select: async (_raw, http) => {
        const response = await readBirthBatch(http.url, http.init);
        if (!response) throw new Error('Missing birth snapshot');
        return { status: response.status, body: await response.json() };
    } });
    let audiencePrepared = false;
    const member = teamAudience ? await makeSignedAccountResourceRecipient({
        homeId: 'srv_birth', accountId: 'team-member', recoverySecret: new Uint8Array(32).fill(28),
    }) : null;
    homes.answer(serverId, 'GET /v2/sessions/browser-bot/data-key/envelopes', { select: () => ({ body: {
        status: 'required', summary: { prepared: audiencePrepared ? 1 : 0, pending: audiencePrepared ? 0 : 1, invalid: 0, recipientKeyUnavailable: 0 }, nextCursor: null,
        items: audiencePrepared || !member ? [] : [{ recipientAccountId: 'team-member', envelopeState: 'missing',
            contentKey: { status: 'unavailable', reason: 'encryption_setup_required' }, currentRecipient: member.projection }],
    } }) });
    homes.answer(serverId, 'PATCH /v2/sessions/browser-bot/data-key/envelopes', { select: async raw => {
        if (!raw || typeof raw !== 'object' || !member) throw new Error('Missing Team recipient preparation');
        const entries = Reflect.get(raw, 'entries');
        const encryption = await createEncryptionFromAuthCredentials(credentials);
        const key = sessionDataEncryptionKey
            ? await encryption.decryptEncryptionKey(sessionDataEncryptionKey, { dataKeyPurpose: 'session' })
            : null;
        expect(key).not.toBeNull();
        expect(entries[0].recipientContentPublicKeyFingerprint).toBe(member.verified.bindingFingerprint);
        const recipient = await createXWingDraft11Recipient(member.xWingSeed);
        expect(openEncryptedDataKeyEnvelopeV1({ envelope: decodeBase64(entries[0].encryptedDataKey, 'base64'),
            purpose: 'session', kem: await loadXWingDraft11(), recipient })).toEqual(key);
        audiencePrepared = true;
        return { body: { appliedCount: 1 } };
    } });
    homes.answer(serverId, 'POST /v1/sessions', { select: async (raw, http) => {
        events.push('birth');
        expect(raw).toMatchObject({ organizationPlacement: input.organizationPlacement, encryptionMode: mode });
        expect(Reflect.has(raw as object, 'templateRequesterAuthorization')).toBe(false);
        expect(new Headers(http.init?.headers).get('Authorization')).toBe(`Bearer ${credentials.token}`);
        if (mode === 'plain') expect(raw).toMatchObject({ ownerMetadata: { t: 'plain', v: { runtime: { sideChatUiRouteV1 }, system: { sessionCreationCorrespondenceV1: { recipe: {
                execution: { directory: { kind: 'managed' } }, agentTarget: input.agentTarget,
            } } }, workspace: { profileId: input.profileId } } } });
        if (mode === 'plain') {
            const shared = (raw as { sharedMetadata?: { ciphertext?: string } }).sharedMetadata?.ciphertext;
            expect(JSON.parse(shared ?? '')).not.toHaveProperty('sideChatUiRouteV1');
        }
        if (ordinarySetupBirth) {
            expect(raw).not.toHaveProperty('ownerMetadata.v.system.sessionCreationCorrespondenceV1.recipe.machineSetupPlanInput');
            expect(raw).not.toHaveProperty('ownerMetadata.v.system.sessionCreationCorrespondenceV1.recipe.machineSetupExecution');
        }
        if (!raw || typeof raw !== 'object') throw new Error('Missing birth');
        if (currentOwner) {
            const owner = Reflect.get(raw, 'ownerMetadata');
            expect(owner).toMatchObject({ t: 'encrypted', c: expect.stringMatching(/^pqc2:/) });
            const opened = openSessionOwnerMetadataEnvelopeV1({ accountMode: mode, envelope: owner,
                material: resolveAccountScopedCryptoMaterialFromCredentials(credentials, true) });
            expect(opened).toMatchObject({ ok: true, ownerMetadata: { system: { sessionCreationCorrespondenceV1: {
                recipe: { agentTarget: input.agentTarget },
            } }, workspace: { profileId: input.profileId } } });
            expect(Reflect.get(raw, 'displayProjectionV1')).toMatchObject({
                owner: { t: 'encrypted', c: expect.stringMatching(/^pqc2:/) },
            });
        }
        if (encryptedGuest && !forbiddenDelivery) {
            const opened = openSessionOwnerMetadataEnvelopeV1({ accountMode: mode, envelope: Reflect.get(raw, 'ownerMetadata'),
                material: resolveAccountScopedCryptoMaterialFromCredentials(credentials) });
            expect(opened).toMatchObject({ ok: true, ownerMetadata: { runtime: { nativeSandbox: 'off', sideChatUiRouteV1 } } });
        }
        sessionDataEncryptionKey = typeof Reflect.get(raw, 'dataEncryptionKey') === 'string' ? Reflect.get(raw, 'dataEncryptionKey') : null;
        if (!http.init) throw new Error('Expected the Session birth request');
        const launch = new Headers(http.init.headers).get(SESSION_LAUNCH_HEADER_V1);
        expect(launch && JSON.parse(launch)).toEqual({
            machineId: 'asleep-machine',
            ...(protectedBirth && targetAccount === 'recipient' ? { installationId: 'test-installation' } : {}),
            profileDigest: projectAutomationSessionLifecycleLaunchProfileId('birth-preset'),
        });
        const response = boundary.createSessionFromPost('browser-bot', http.init);
        if (ownRoot && targetAccount === 'recipient') {
            const postedTag = sessionDataEncryptionKey === null
                ? null : decodeEncryptedDataKeyEnvelopeV1Base64(sessionDataEncryptionKey)?.[0];
            expect(postedTag === ENCRYPTED_DATA_KEY_SELF_TAG).toBe(protectedBirth);
        }
        const body = await response.json();
        sessionDataEncryptionKey = body.session.dataEncryptionKey;
        return { status: response.status, body, headers: Object.fromEntries(response.headers) };
    } });
    homes.answer(serverId, 'GET /v1/access-keys/browser-bot/asleep-machine', { select: (_raw, http) => {
        expect(new Headers(http.init?.headers).get('Authorization')).toBe(`Bearer ${credentials.token}`);
        return { body: { accessKey: machineBound ? { data: 'bound-key' } : null } };
    } });
    homes.answer(serverId, 'POST /v1/access-keys/browser-bot/asleep-machine', { select: (raw, http) => {
        expect(new Headers(http.init?.headers).get('Authorization')).toBe(`Bearer ${credentials.token}`);
        expect(raw).toMatchObject({ data: expect.any(String) });
        machineBound = true;
        events.push('machine-binding');
        return { body: { success: true, accessKey: { data: Reflect.get(raw as object, 'data') } } };
    } });
    homes.answer(serverId, '/v2/sessions/browser-bot/pending/template-onboarding', { select: async (raw, http) => {
        events.push('onboarding');
        expect(machineBound).toBe(true);
        expect(new Headers(http.init?.headers).get('Authorization')).toBe(`Bearer ${credentials.token}`);
        if (teamAudience) expect(audiencePrepared).toBe(true);
        const request = raw && typeof raw === 'object' ? Reflect.get(raw, 'request') : null;
        const sealedBootstrap = request && typeof request === 'object' ? Reflect.get(request, 'requesterBootstrap') : null;
        postedBootstraps.push({ sealedBootstrap, disposition: expectedDisposition });
        const body = SessionPendingTemplateOnboardingRequestV1Schema.parse(raw);
        expect(Object.keys(body)).toEqual(['request']);
        expect({ targetMachineId: body.request.targetMachineId, requestedAction: body.request.requestedAction })
            .toEqual({ targetMachineId: 'asleep-machine', requestedAction: { v: 1, kind: 'send_now' } });
        onboardingTimings.push(Reflect.get(body.request, 'usageTimingV1'));
        if (mode === 'plain') expect(body.request.content).toMatchObject({ t: 'plain', v: { meta: { happierProvenanceV1: { producer: 'hostOnboarding' } } } });
        else {
            expect(body.request.content.t).toBe('encrypted');
            expect(body.request.requestEqualityEvidenceV1).toMatchObject({ kind: 'e2eeTag' });
            const encryption = await createEncryptionFromAuthCredentials(credentials);
            const key = sessionDataEncryptionKey ? await encryption.decryptEncryptionKey(sessionDataEncryptionKey, { dataKeyPurpose: 'session' }) : null;
            expect(key).not.toBeNull();
            const codec = await encryption.openEncryption(key);
            if (body.request.content.t !== 'encrypted') throw new Error('Expected sealed onboarding');
            const [record] = await codec.decrypt([decodeBase64(body.request.content.c, 'base64')]);
            expect(record).toMatchObject({ meta: { happierProvenanceV1: { producer: 'hostOnboarding' } } });
        }
        if (outcome === 'lost_response') return { dispatchThenFail: true };
        return { body: { v: 1, result: { status: events.filter(value => value === 'onboarding').length > 1 ? 'alreadyAccepted' : 'accepted', localId: body.request.localId } } };
    } });
    let expectedDisposition: 'created' | 'rejoined' = 'created';
    // The template owner's internal reviewed child passes this host continuation
    // directly to prepared birth; public machine dispatch is a separate ingress.
    const run = async () => {
        const account = await captureLazyActionAccountContext(serverId);
        try {
            const { createUiPreparedSessionBirthV1 } = await import('./preparedSessionBirth');
            return await createUiPreparedSessionBirthV1(account, {
                ...input, creationKey, admittedInput: input, actionCaller: { kind: 'host' },
                sessionCreationTag: SessionCreationTagV1Schema.parse(`create:v1:${'a'.repeat(43)}`),
            }, { hostOnboarding: { templateName: 'Helper', templateVersion: '1.0.0' },
                ...(ordinarySetupBirth ? { machineSetupPlanInput: { homeId: 'srv_birth', machineId: 'asleep-machine' } } : {}),
                beforeLaunch: async birth => {
                    expect(birth).toMatchObject({ sessionId: 'browser-bot', disposition: expectedDisposition, metadataRevision: 0 });
                    events.push('content');
                    if (outcome === 'retired') await homes.switchAccount(serverId, 'other-account');
                },
            });
        } finally { account.dispose(); }
    };
    if (mode === 'e2ee' && !forbiddenDelivery) {
        // The Machine's content names the published key in every case; only the Account's confirmation decides.
        const { publicKey } = birthInstallation;
        const { storage } = await import('@/sync/domains/state/storage');
        storage.getState().activateProfileScope({ serverId: 'srv_birth', accountId: 'recipient' });
        storage.getState().applyMachines([createMachineFixture({ id: 'asleep-machine', storageMode: 'e2ee',
            metadata: createMachineMetadataFixture({ installationPublicKey: encodeBase64(publicKey, 'base64url') }) })], true);
    }
    if (outcome === 'unconfirmed_installation') {
        await expect(run()).rejects.toMatchObject({ errorCode: 'installation_key_unbound' });
        expect(postedBootstraps).toEqual([]);
        return;
    }
    if (forbiddenDelivery) {
        await expect(run()).rejects.toMatchObject({ code: 'access_denied' });
        expect(events).toEqual([]);
        expect(postedBootstraps).toEqual([]);
        return;
    }
    if (outcome === 'retired') {
        await expect(run()).rejects.toMatchObject({ code: 'action_account_scope_changed' });
        expect(events).toEqual(['birth', 'machine-binding', 'content']);
    } else {
        const result = await run();
        expect(result, JSON.stringify(result)).toMatchObject({ type: 'success', sessionId: 'browser-bot',
            initialInput: { status: outcome === 'lost_response' ? 'outcomeUnknown' : 'accepted' } });
        expect(events).toEqual(['birth', 'machine-binding', 'content', 'onboarding']);
        const account = await captureLazyActionAccountContext(serverId);
        try {
            const owned = await readUiOwnedSessionForAction(account, { serverId, sessionId: 'browser-bot' }, {});
            expect(owned.executionTarget).toEqual({ machineId: 'asleep-machine', agentId: 'codex' });
            // First Pending activation has no provider resume id: its persisted
            // birth must already identify the connected-service materialization.
            expect(readConnectedServiceMaterializationIdentityV1FromMetadata(owned.metadata)).not.toBeNull();
            expect(buildResumeSessionBaseOptionsFromSession({ sessionId: 'browser-bot',
                session: createSessionFixture({ metadata: owned.metadata, active: false }), resumeCapabilityOptions: {},
                resumeTargetOverride: { machineId: owned.executionTarget?.machineId, directory: '/tmp' },
            })).toMatchObject({ sessionId: 'browser-bot', machineId: 'asleep-machine', agentTarget: input.agentTarget });
        } finally { account.dispose(); }
    }
    expect(onboardingTimings).toEqual(outcome === 'retired' ? [] : [{ v: 1, minMs: null, maxMs: null }]);
    if (outcome === 'rejoined') {
        expectedDisposition = 'rejoined';
        const rejoined = await run();
        expect(rejoined, JSON.stringify(rejoined)).toMatchObject({ type: 'success', disposition: 'rejoined',
            sessionId: 'browser-bot', initialInput: { status: 'alreadyAccepted' } });
        expect(events).toEqual(['birth', 'machine-binding', 'content', 'onboarding', 'birth', 'content', 'onboarding']);
    }
    if (protectedBirth) {
        expect(postedBootstraps).toEqual([{
            sealedBootstrap: { v: 1, kind: 'own_content_root_v1', installationId: 'test-installation' }, disposition: 'created',
        }]);
        targetAccount = 'different-custodian';
        expectedDisposition = 'rejoined';
        await expect(run()).rejects.toMatchObject({ errorCode: 'pq_account_foreign_machine', effectAttempted: false });
        expect(postedBootstraps).toHaveLength(1);
        return;
    }
    for (const { sealedBootstrap, disposition } of postedBootstraps) {
        expect(sealedBootstrap !== undefined && sealedBootstrap !== null,
            'Browser birth must post sealed requester custody with Pending onboarding').toBe(true);
        expect(sealedBootstrap && typeof sealedBootstrap === 'object' ? Reflect.get(sealedBootstrap, 'kind') : null)
            .toBe('installation_sealed_v1');
        const openedBootstrap = openSessionRequesterBootstrapRpcRequestV1({ request: sealedBootstrap,
            machineId: 'asleep-machine', installationId: 'test-installation', installationXWing: installationXWingFixture(birthInstallation.secretKey) });
        expect(openedBootstrap !== null, 'Pending onboarding must carry decryptable requester custody for its committed Session').toBe(true);
        if (!openedBootstrap) throw new Error('Pending requester custody unavailable');
        expect(openedBootstrap.input).toEqual(input);
        const requesterContext = openedBootstrap.requesterBootstrap;
        expect({ v: requesterContext.v, disposition: requesterContext.disposition,
            sessionId: 'sessionId' in requesterContext ? requesterContext.sessionId : null,
            sessionCreationDisposition: 'sessionCreationDisposition' in requesterContext ? requesterContext.sessionCreationDisposition : null })
            .toEqual({ v: 1, disposition: 'ordinary_requester', sessionId: 'browser-bot', sessionCreationDisposition: disposition });
        const requesterCredentials = openedBootstrap.requesterBootstrap.credentials;
        // Compare credential bytes as booleans so failed assertions never print sign-in material.
        expect(requesterCredentials.token === credentials.token).toBe(true);
        // The Machine uses the keys it already holds. The box brings the public key and a proof, never a private key.
        expect(Object.keys(requesterCredentials).sort()).toEqual(mode === 'e2ee' ? ['accountXWingPublicKey', 'token'] : ['token']);
        if (mode === 'e2ee' && 'secret' in credentials) {
            const { request, proof } = readProvenSessionRequesterRequestV1(openedBootstrap);
            expect(verifyRequesterAccountKeyProofV1({ request, proof, accepts: {
                contentKey: resolveAccountContentSecretKey({ type: 'legacy', secret: decodeBase64(credentials.secret, 'base64url') }) } })).toBe(true);
            const ownAccountKey = await deriveAccountXWingDraft11PublicKey(deriveAccountContentRootV2(decodeBase64(credentials.secret, 'base64url')));
            expect(requesterCredentials.accountXWingPublicKey === encodeBase64(ownAccountKey, 'base64')).toBe(true);
        }
    }
    expect(homes.requests.some(request => request.path.includes('/rpc'))).toBe(false);
    expect(homes.requests.some(request => request.path.includes('/access-keys/'))).toBe(true);
});

it.each([{ mode: 'plain', requireApproval: false }, { mode: 'plain', requireApproval: true },
    { mode: 'e2ee', requireApproval: true }] as const)('instantiates released content and private instance through browser birth before Pending activation ($mode/approval=$requireApproval)', args => runTemplateCopy(args));

it('saves nothing for a template Bot when the computer has no installation key to start it with',
    () => runTemplateCopy({ mode: 'plain', requireApproval: false, refused: true }));

it.each(['recipient', 'somebody-else'] as const)(
    'starts a template Bot the ordinary way on a computer that gets no sign-in ($0), then adds its automations switched off',
    scopedCustodian => runTemplateCopy({ mode: 'plain', requireApproval: true, scopedCustodian }));

it('greets with the Session\'s own key where an encrypted Account gives the computer no sign-in, and passes a refused start on', async () => {
    const serverId = await homes.addHome({ name: 'Birth Home', serverUrl: 'https://browser-birth.test',
        serverIdentityId: 'srv_birth', accountId: 'recipient', currentAccount: true, accountEncryptionMode: 'e2ee' });
    const stored = await TokenStorage.getCredentialsForServerUrl('https://browser-birth.test', { serverId });
    if (!stored) throw new Error('Missing credentials');
    const credentials = { token: stored.token, secret: encodeBase64(new Uint8Array(32).fill(9), 'base64url') };
    await homes.switchAccount(serverId, 'recipient', credentials);
    homes.answer(serverId, 'GET /v1/account/encryption/currentness', { body: createAccountEncryptionCurrentnessFixtureForCredentials(credentials) });
    homes.answer(serverId, 'POST /v1/machines/read-batch', { select: async raw => ({ body: await createMachineReadBatchResponseFixture(raw, id => ({
        ...createPlainMachineRowFixture({ id, accountId: 'somebody-else' }), metadata: null, accessClass: 'full',
        ...machineRowKeysFixture(birthInstallation, 'test-installation'),
        access: { role: 'use', resourceMode: 'e2ee', accessState: 'ready', sessionStart: 'scoped',
            custodian: { accountId: 'somebody-else', displayName: 'Test Account' } },
    })).json() }) });
    const boundary = createSessionMetadataHttpBoundary(() => ({}));
    const readBatch = createSessionReadBatchFetchBoundary(async (url, init) => boundary.handle(url, init));
    homes.answer(serverId, 'POST /v2/sessions/read-batch', { select: async (_raw, http) => {
        const response = await readBatch(http.url, http.init);
        if (!response) throw new Error('Missing Session');
        return { status: response.status, body: await response.json() };
    } });
    homes.answer(serverId, 'GET /v2/sessions/browser-bot', { select: async (_raw, http) => {
        const response = boundary.handle(http.url, http.init);
        if (!response) throw new Error('Missing Session');
        return { status: response.status, body: await response.json() };
    } });
    const encryption = await createEncryptionFromAuthCredentials(credentials);
    const events: string[] = [];
    let sealedKey: string | null = null;
    homes.answer(serverId, '/v2/sessions/browser-bot/pending/template-onboarding', { select: async raw => {
        events.push('onboarding');
        const { request } = SessionPendingTemplateOnboardingRequestV1Schema.parse(raw);
        expect(request).not.toHaveProperty('requesterBootstrap');
        expect(request.requestEqualityEvidenceV1).toMatchObject({ kind: 'e2eeTag' });
        if (request.content.t !== 'encrypted' || !sealedKey) throw new Error('Expected a sealed greeting');
        const codec = await encryption.openEncryption(await encryption.decryptEncryptionKey(sealedKey, { dataKeyPurpose: 'session' }));
        const [record] = await codec.decrypt([decodeBase64(request.content.c, 'base64')]);
        expect(record).toMatchObject({ meta: { happierProvenanceV1: { producer: 'hostOnboarding' } } });
        return { body: { v: 1, result: { status: 'accepted', localId: request.localId } } };
    } });
    const creationKey = SessionCreationKeyV1Schema.parse('browser-bot-copy');
    const input = SessionSpawnNewInputV2Schema.parse({ creationKey,
        executionTarget: { serverId, machineId: 'asleep-machine' }, directory: { kind: 'managed' },
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } });
    const account = await captureLazyActionAccountContext(serverId);
    try {
        const { createUiPreparedSessionBirthV1 } = await import('./preparedSessionBirth');
        const birth = (start: () => Promise<unknown>) => createUiPreparedSessionBirthV1(account, {
            ...input, creationKey, admittedInput: input, actionCaller: { kind: 'host' },
            sessionCreationTag: SessionCreationTagV1Schema.parse(`create:v1:${'a'.repeat(43)}`),
        }, { beforeLaunch: async () => { events.push('content'); }, hostOnboarding: { templateName: 'Helper', templateVersion: '1.0.0' } },
        { start, workflowAction: async () => { throw new Error('This template brings no automation'); } });
        const refusal = { ok: false, errorCode: 'machine_access_denied', error: 'machine_access_denied' };
        expect(await birth(async () => refusal)).toBe(refusal);
        expect(events).toEqual([]);
        // The computer creates the Session with the key this start gave it.
        const started = await birth(async () => {
            events.push('birth');
            const { session } = await createSessionCreateOrLoad({ credentials, accountMode: 'e2ee', encryption,
                accountOwnerContent: createPredecessorSessionOwnerWriteContentFixture('e2ee', credentials), tag: 'born-there',
                metadata: { machineId: 'asleep-machine', path: '/home/bot' }, randomBytes: tweetnacl.randomBytes, recipientHomeId: 'srv_birth',
                request: async (_path, init) => boundary.createSessionFromPost('browser-bot', init), assertCurrent: () => {} });
            sealedKey = session.dataEncryptionKey ?? null;
            return { type: 'success', sessionId: 'browser-bot', executionTarget: input.executionTarget,
                organizationPlacement: { folderId: null, tagIds: [] }, disposition: 'created', initialInput: { status: 'notRequested' } };
        });
        expect(started, JSON.stringify(started)).toMatchObject({ type: 'success', sessionId: 'browser-bot', initialInput: { status: 'accepted' } });
        expect(events).toEqual(['birth', 'content', 'onboarding']);
    } finally { account.dispose(); }
});

async function runTemplateCopy({ mode, requireApproval, refused, scopedCustodian }: Readonly<{ mode: 'plain' | 'e2ee'; requireApproval: boolean;
    refused?: true; /** Whose computer runs this start without the person's sign-in. */ scopedCustodian?: 'recipient' | 'somebody-else' }>) {
    const serverId = await homes.addHome({ name: 'Template Home', serverUrl: 'https://browser-template.test',
        serverIdentityId: 'srv_template_birth', accountId: 'recipient', currentAccount: true, accountEncryptionMode: mode, botsEnabled: true,
        ...(scopedCustodian ? { hostedEscrowEnabled: false } : {}) });
    const storedCredentials = await TokenStorage.getCredentialsForServerUrl('https://browser-template.test', { serverId });
    if (!storedCredentials) throw new Error('Missing credentials');
    const credentials = mode === 'e2ee' ? { token: storedCredentials.token, secret: encodeBase64(new Uint8Array(32).fill(7), 'base64url') } : storedCredentials;
    if (mode === 'e2ee') await homes.switchAccount(serverId, 'recipient', credentials);
    // The E2EE Account's own secret seals its approval policy at the Home.
    if (requireApproval) await homes.requireUiApproval(serverId, 'template.instantiate');
    // Artifact custody on an e2ee Home seals to the Account's signed current recipient.
    homes.answer(serverId, 'GET /v1/account/encryption/currentness', {
        body: mode === 'e2ee'
            ? await createSealingLegacyAccountEncryptionCurrentnessFixture({ secret: new Uint8Array(32).fill(7),
                homeId: 'srv_template_birth', accountId: 'recipient' })
            : createAccountEncryptionCurrentnessFixtureForCredentials(credentials),
    });
    const readOwnerMetadata = (envelope: unknown) => {
        const opened = openSessionOwnerMetadataEnvelopeV1({ accountMode: mode, envelope,
            ...(mode === 'e2ee' ? { material: resolveAccountScopedCryptoMaterialFromCredentials(credentials) } : {}) });
        if (!opened.ok) throw new Error('Owner metadata unavailable');
        return opened.ownerMetadata;
    };
    const sourceId = '84a6bc9c-0418-44f6-a593-8a751bde13e0';
    const released = { v: 1, state: 'released', release: { v: 1, version: '1.0.0', changelog: '', releasedAtMs: 1,
        content: { v: 1, identity: { name: 'Helper', description: 'Reusable helper' }, startsAs: { preset: LaunchProfileV2Schema.parse({ v: SESSION_PRESET_BODY_VERSION, id: 'template-preset', name: 'Helper', createdAt: 1, updatedAt: 1 }),
        role: { name: 'Helper', instructions: roleInstructionsFromTextV1('Help carefully.'), runsAs: { kind: 'session' as const },
          workspaceWrites: 'deny' as const, secondOpinion: 'off' as const, enabled: true }, skills: [{ key: 'guide', title: 'Guide', bundleSchemaId: 'skills.skill_md_v1', entries: [
                { path: 'SKILL.md', contentBase64: 'LS0tCm5hbWU6IGd1aWRlCmRlc2NyaXB0aW9uOiBndWlkZQotLS0KSGVscC4=', contentKind: 'utf8' },
            ] }] },
            memoryRules: [], needs: { software: [], connectedAccounts: [], mcpServers: [{ key: 'docs', requirement: 'required', name: 'Docs',
                purpose: 'Read documentation', skipConsequence: '', definition: { name: 'docs', transport: 'http', env: {},
                    remote: { url: { baseUrl: { kind: 'literal', value: 'https://example.com/mcp' }, query: [] },
                        headers: { 'X-Docs-Topic': { kind: 'input', key: 'topic' } } },
                    inputs: [{ key: 'topic', label: 'Topic', purpose: 'Select documentation', secret: false, required: true }] } }] },
            ...(scopedCustodian ? { pausedWorkflows: [{ kind: 'memoryUpkeep' as const, key: 'upkeep' }] } : {}),
            firstTask: 'Review my change' } } } satisfies BotTemplateArtifactV1;
    const seed = await captureLazyActionAccountContext(serverId);
    if (!seed) throw new Error('Missing Home');
    const source = await seed.homeHubArtifactTransport.create({ artifactId: sourceId,
        header: projectBotTemplateArtifactHeaderV1(released), body: JSON.stringify(released) });
    seed.dispose();
    const events: string[] = [];
    const installationKeys = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(23));
    const scopedAccess = scopedCustodian ? { role: scopedCustodian === 'recipient' ? 'manage' : 'use', resourceMode: 'plain', accessState: 'ready',
        sessionStart: 'scoped', custodian: { accountId: scopedCustodian, displayName: 'Test Account' } } as const : undefined;
    homes.answer(serverId, '/v1/machines/offline-template-machine', { body: { machine: {
        ...createPlainMachineRowFixture({ id: 'offline-template-machine', accountId: 'recipient' }),
        accessClass: scopedAccess ? 'restricted' : 'full', ...(scopedAccess ? { access: scopedAccess } : {}),
        installationId: 'asleep-installation', ...machineRowKeysFixture(installationKeys, 'asleep-installation'), installationPublicKey: refused ? null : encodeBase64(installationKeys.publicKey, 'base64'),
        ...(mode === 'e2ee' ? confirmedBirthInstallation('offline-template-machine', new Uint8Array(32).fill(7), 'srv_template_birth', 'asleep-installation') : {}),
    } } });
    const expectBearer = (init: RequestInit | undefined) => {
        expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${credentials.token}`);
    };
    const boundary = createSessionMetadataHttpBoundary(() => ({}));
    const catalogMaterial = mode === 'e2ee' ? resolveAccountScopedCryptoMaterialFromCredentials(credentials) : null;
    const presetRows = new Map<string, { id: string; revision: number; content: ProfileRecordContentV1 }>();
    let profileGuard = 0;
    homes.answer(serverId, PROFILE_ROWS_ROUTE_V1, { select: () => ({ body: { status: 'listed', rows: [...presetRows.values()],
        nextCursor: null, complete: true, diagnostics: [], referenceGuardRevision: profileGuard, transferControl: { status: 'absent' } } }) });
    homes.answer(serverId, PROFILE_REFERENCE_GUARD_ROUTE_V1, { select: () => ({ body: { status: 'ready', revision: profileGuard } }) });
    homes.answer(serverId, PROFILE_TRANSFER_ROUTE_V1, { body: { status: 'absent' } });
    homes.answer(serverId, `POST ${PROFILE_RECORD_READ_ROUTE_V1}`, { select: raw => {
        const { id, includeTransferControl } = ProfileRowReadRequestV1Schema.parse(raw);
        const row = presetRows.get(id);
        const read = row ? { status: 'present', content: row.content, revision: row.revision } : { status: 'absent' };
        // An addressed launch read also captures the transfer control row (ProfileRowReadWithTransferV1).
        return { body: includeTransferControl ? { row: read, transferControl: { status: 'absent' } } : read };
    } });
    homes.answer(serverId, `POST ${PROFILE_RECORDS_ROUTE_V1}`, { select: (raw, http) => {
        expectBearer(http.init);
        const mutation = ProfileRowMutationV1Schema.parse(raw);
        expect(mutation).toMatchObject({ operation: 'create', expectedRevision: 'absent' });
        if (!mutation.content) throw new Error('Expected installed Preset');
        expect(presetRows.has(mutation.id)).toBe(false);
        presetRows.set(mutation.id, { id: mutation.id, content: mutation.content, revision: 1 });
        profileGuard += 1;
        return { body: { status: 'updated', revision: 1, cursor: profileGuard, referenceGuardRevision: profileGuard } };
    } });
    let catalogRevision = 0;
    let catalogContent = sealMcpServerCatalogContentV1({ writePolicy: PREDECESSOR_ACCOUNT_WRITE_POLICY_FIXTURE, mode, material: catalogMaterial,
        catalog: { v: 1, servers: [], bindings: [] } });
    homes.answer(serverId, `GET ${MCP_SERVER_CATALOG_ROWS_ROUTE_V1}`, { select: () => ({
        body: { status: 'present', revision: catalogRevision, content: catalogContent },
    }) });
    homes.answer(serverId, `POST ${MCP_SERVER_CATALOG_ROWS_ROUTE_V1}`, { select: raw => {
        const mutation = McpServerCatalogRowMutationV1Schema.parse(raw);
        expect(mutation.expectedRevision).toBe(catalogRevision);
        if (!mutation.content) throw new Error('Expected MCP catalog content');
        catalogContent = mutation.content;
        catalogRevision += 1;
        return { body: { status: 'updated', revision: catalogRevision, cursor: catalogRevision } };
    } });
    const readBatch = createSessionReadBatchFetchBoundary(async (url, init) => boundary.handle(url, init));
    homes.answer(serverId, 'POST /v2/sessions/read-batch', { select: async (_raw, http) => {
        expectBearer(http.init);
        const response = await readBatch(http.url, http.init);
        if (!response) throw new Error('Missing Session batch boundary');
        return { status: response.status, body: await response.json() };
    } });
    homes.answer(serverId, 'POST /v1/sessions', { select: async (raw, http) => {
        events.push('birth');
        if (!raw || typeof raw !== 'object') throw new Error('Missing birth');
        expect(readOwnerMetadata(Reflect.get(raw, 'ownerMetadata'))).toMatchObject({ work: { bot: { kind: 'bot' }, createdAsBot: true, memoryEnabled: false }, system: { sessionCreationCorrespondenceV1: { recipe: {
                identity: { bot: { kind: 'bot' }, createdAsBot: true }, memoryEnabled: false,
            } } } });
        expect(Reflect.has(raw, 'templateRequesterAuthorization')).toBe(false);
        expectBearer(http.init);
        if (!http.init) throw new Error('Expected the Session birth request');
        const response = boundary.createSessionFromPost('browser-template-bot', http.init);
        return { body: await response.json() };
    } });
    let machineBound = false;
    homes.answer(serverId, 'GET /v1/access-keys/browser-template-bot/offline-template-machine', { select: (_raw, http) => {
        expectBearer(http.init);
        return { body: { accessKey: machineBound ? { data: 'bound-key' } : null } };
    } });
    homes.answer(serverId, 'POST /v1/access-keys/browser-template-bot/offline-template-machine', { select: (raw, http) => {
        expectBearer(http.init);
        expect(raw).toMatchObject({ data: expect.any(String) });
        machineBound = true;
        events.push('machine-binding');
        return { body: { success: true, accessKey: { data: Reflect.get(raw as object, 'data') } } };
    } });
    for (const method of ['GET', 'PATCH']) homes.answer(serverId, `${method} /v2/sessions/browser-template-bot`, {
        select: async (_raw, http) => {
            expectBearer(http.init);
            const response = boundary.handle(http.url, http.init);
            if (!response) throw new Error('Missing Session transport');
            if (method === 'PATCH') events.push('content');
            return { status: response.status, body: await response.json() };
        },
    });
    homes.answer(serverId, 'GET /v2/sessions/browser-template-bot/data-key/envelopes', { select: (_raw, http) => {
        expectBearer(http.init);
        expect(machineBound).toBe(true);
        events.push('audience');
        return { body: { status: 'required', items: [], nextCursor: null,
            summary: { prepared: 0, pending: 0, invalid: 0, recipientKeyUnavailable: 0 } } };
    } });
    homes.answer(serverId, '/v2/sessions/browser-template-bot/pending/template-onboarding', { select: async raw => {
        events.push('onboarding');
        const request = SessionPendingTemplateOnboardingRequestV1Schema.parse(raw);
        expect(Object.keys(request)).toEqual(['request']);
        if (scopedCustodian) expect(request.request).not.toHaveProperty('requesterBootstrap');
        return { body: { v: 1, result: { status: 'accepted', localId: request.request.localId } } };
    } });
    const automations = createWorkflowAutomationHttpBoundary();
    const startRequests: unknown[] = [];
    if (scopedAccess) {
        for (const path of ['/v3/automations', '/v3/automations/query']) homes.answer(serverId, `POST ${path}`, { select: async (_raw, http) => {
            const response = await automations.handle(new URL(http.url), http.init);
            if (!response) throw new Error('Missing Automation boundary');
            if (path === '/v3/automations') events.push('automation');
            return { status: response.status, body: await response.json() };
        } });
        homes.answer(serverId, `${CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1}/purposes`, { body: { status: 'absent' } });
        homes.answer(serverId, '/v1/home/governance/get', { body: { homeDefaults: null } });
        homes.answer(serverId, 'GET /v1/machines/offline-template-machine/access', { body: {
            machineId: 'offline-template-machine', custodian: scopedAccess.custodian, canManage: false, grants: [], ownDirectGrant: false,
            access: { ...scopedAccess, effectiveAccessClass: 'restricted' }, ownAccessSources: [],
        } });
        // The person was told before what the owner of this computer can see.
        homes.answer(serverId, 'POST /v1/kv/bulk', { select: raw => ({ body: { values: (raw as { keys: string[] }).keys
            .filter(key => key === requesterMachineNoticeKey('offline-template-machine'))
            .map(key => ({ key, value: Buffer.from(JSON.stringify({ t: 'plain', v: true })).toString('base64'), version: 1 })) } }) });
        for (const actionId of ['session.spawn_new', 'action.operations.get'] as const) homes.answer(serverId, `/v1/actions/${actionId}/execution-authorization`, { select: raw => {
            const mint = ExternalActionExecutionAuthorizationRequestV1Schema.parse(raw);
            return { body: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'scoped-start', binding: {
                accountId: 'recipient', authentication: { kind: 'account', tokenEpoch: 0 }, serverIdentityId: 'srv_template_birth',
                machineId: 'offline-template-machine', installationId: 'asleep-installation', custodianAccountId: scopedAccess.custodian.accountId,
                accountEncryptionMode: 'plain', actionId, requestId: mint.envelope.requestId,
                ...(scopedCustodian === 'recipient' ? { restrictedTarget: true as const } : {}),
                ...(actionId === 'action.operations.get' ? { requesterOperationRead: true as const } : {}),
                target: mint.envelope.target, requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(mint.envelope),
            }, installationRecipient: { ...installationRecipientAnswerFixture(installationKeys, 'asleep-installation'),
                ...(actionId === 'session.spawn_new' ? { accessClass: 'restricted' } : {}) } }) };
        } });
        homes.answer(serverId, 'POST /v1/sessions/browser-template-bot/machine-secret-grants', { body: { ok: true, grants: [] } });
        // The computer commits the Session itself and answers with it, as for every start the person makes there.
        homes.answer(serverId, '/v1/actions/session.spawn_new', { select: async raw => {
            const { envelope } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(raw);
            if (envelope.v !== 1) throw new Error('Expected a start without encryption');
            startRequests.push(raw);
            events.push('birth');
            const input = SessionSpawnNewMachineActionInputV2Schema.parse(envelope.input);
            const bornMetadata = buildCommittedLaunchMetadata({ options: { machineId: 'offline-template-machine', identity: input.identity,
                memoryEnabled: input.memoryEnabled, promptStack: input.promptStack, capabilitySelection: input.capabilitySelection, initialTitle: input.title },
                directory: '/home/bot', accountSettings: {}, materializationIdentity: { v: 1, id: 'born-there', createdAt: 1 } });
            await createSessionCreateOrLoad({ credentials, accountMode: 'plain', encryption: null, accountOwnerContent: createPredecessorSessionOwnerWriteContentFixture('plain', credentials),
                tag: 'born-there', metadata: { ...bornMetadata, profileId: input.profileId }, randomBytes: tweetnacl.randomBytes, recipientHomeId: 'srv_template_birth',
                request: async (_path, init) => boundary.createSessionFromPost('browser-template-bot', init!), assertCurrent: () => {} });
            const started = { type: 'success', sessionId: 'browser-template-bot', executionTarget: input.executionTarget,
                organizationPlacement: { sectionId: null, tagIds: [] }, disposition: startRequests.length > 1 ? 'rejoined' : 'created', initialInput: { status: 'notRequested' } };
            // One computer answers when the Session runs; the other names the committed Session first and says later that it runs.
            const operation = { operationId: 'start-operation', serverId: 'srv_template_birth', machineId: 'offline-template-machine' };
            homes.answer(serverId, '/v1/actions/action.operations.get', { select: read => {
                events.push('running');
                const { envelope: request, executionAuthorization: authorization } = ExternalActionExecutionAuthorizationRequestV1Schema.parse(read);
                if (!authorization || request.v !== 2) throw new Error('Expected a read sealed to this computer');
                const material = openManagedControllerActionCodecV1({ authorization, machineId: operation.machineId, installationId: 'asleep-installation',
                    serverIdentityId: operation.serverId, installationXWing: installationXWingFixture(installationKeys.secretKey) });
                if (!material) throw new Error('Expected a read sealed to this computer');
                return { body: prepareExternalActionResponseV2({ binding: projectExternalActionEncryptionBindingV2(authorization.binding),
                request, material, randomBytes: tweetnacl.randomBytes, executedMachineId: operation.machineId,
                execution: { ok: true, result: { kind: 'found', operation: {
                    version: 1, operationId: operation.operationId, actionId: 'session.spawn_new', scope: { accountId: 'recipient', machineId: operation.machineId },
                    title: 'Start a Session', cancellation: 'unsupported', state: 'succeeded', revision: 2, createdAt: 1, startedAt: 1, settledAt: 2, result: started } } } }).response };
            } });
            return { body: { v: 1, actionId: 'session.spawn_new', requestId: envelope.requestId, execution: { ok: true, result: scopedCustodian !== 'recipient' ? started
                : { type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted', sessionId: started.sessionId, operation } } } };
        } });
    }
    let confirmations = 0;
    const executor = createDefaultActionExecutor({ presentUserActionConfirmation: async review => {
        expect(requireApproval).toBe(true);
        if (!confirmations) expect(events).toEqual([]);
        expect(review).toMatchObject({ actionId: 'template.instantiate', input: {
            source: { kind: 'artifact', serverId, artifactId: sourceId },
            expectedVersion: '1.0.0', expectedRevision: source.revision,
        }, context: { surface: 'ui', authority: 'present_user', serverId } });
        confirmations++;
        return true;
    } });
    const copy = () => executor.execute('template.instantiate', {
        source: { kind: 'artifact', serverId, artifactId: sourceId }, expectedVersion: '1.0.0', expectedRevision: source.revision,
        setup: { software: [], accounts: [], mcpServers: [{ key: 'docs', selection: { action: 'bind',
            inputs: { topic: { t: 'literal', v: 'guide' } } } }] },
        creation: { creationKey: 'full-browser-template', executionTarget: { serverId, machineId: 'offline-template-machine' },
            directory: { kind: 'managed' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } }, memoryEnabled: false,
            ...(mode === 'e2ee' ? { initialAccess: { grants: [{ subject: { kind: 'team', teamId: 'team' }, accessLevel: 'view', canApprovePermissions: false }] } } : {}) },
    }, { surface: 'ui', authority: 'present_user', serverId });
    const result = await copy();
    expect(confirmations).toBe(requireApproval ? 1 : 0);
    if (refused) {
        expect(result, JSON.stringify(result)).toMatchObject({ ok: false, errorCode: 'target_unavailable' });
        expect(events).toEqual([]);
        expect(presetRows.size).toBe(0);
        const roles = await executor.execute('roles.list', {}, { surface: 'ui', authority: 'present_user', serverId });
        if (!roles.ok) throw new Error(`Roles unavailable: ${roles.errorCode}`);
        expect(JSON.stringify(roles.result)).not.toContain('Help carefully.');
        return;
    }
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { type: 'success', sessionId: 'browser-template-bot', initialInput: { status: 'accepted' } } });
    const response = boundary.handle('https://browser-template.test/v2/sessions/browser-template-bot', {});
    const stored = await response!.json();
    const owner = readOwnerMetadata(stored.session.ownerMetadata);
    expect(owner.work?.templateInstance).toMatchObject({ v: 1,
        source: { kind: 'artifact', artifactId: sourceId }, acceptedVersion: '1.0.0' });
    const instance = owner.work?.templateInstance;
    if (!instance) throw new Error('Expected the born Bot’s installed setup');
    expect(presetRows.size).toBe(1);
    const installed = presetRows.get(instance.installedPreset.id);
    if (!installed) throw new Error('Expected the Preset selected by the born Bot');
    const openedPreset = openProfileRecordContentV1({ mode, material: catalogMaterial, content: installed.content, expectedId: installed.id });
    expect(openedPreset).toMatchObject({ status: 'opened', record: { definition: { kind: 'inline', profile: {
        startsAs: { kind: 'role', roleId: instance.installedRole.id },
    } } } });
    expect(owner.workspace?.profileId).toBe(installed.id);
    const role = await executor.execute('roles.get', { roleId: instance.installedRole.id }, { surface: 'ui', authority: 'present_user', serverId });
    if (!role.ok) throw new Error(`Installed Role unavailable: ${role.errorCode}`);
    expect(readRoleInlineInstructionsV1(RoleActionOutputSchemasV1['roles.get'].parse(role.result).role.instructions))
        .toBe('Help carefully.');
    const selections = readSessionCapabilitySelectionFromMetadataV1(owner.runtime);
    expect(selections.skills.forceIncludeSkillIds).toHaveLength(1);
    const opened = openMcpServerCatalogContentV1({ mode, material: catalogMaterial, content: catalogContent });
    if (opened.status !== 'opened') throw new Error('MCP catalog unavailable');
    expect(opened.catalog.servers).toHaveLength(1);
    const server = opened.catalog.servers[0]!;
    expect(server.remote?.headers).toEqual({ 'X-Docs-Topic': { t: 'literal', v: 'guide' } });
    expect(selections.mcp.forceIncludeServerIds).toEqual([server.id]);
    expect(owner.work?.templateInstance).toMatchObject({ skillIds: { guide: selections.skills.forceIncludeSkillIds[0] },
        mcpServerIds: { docs: server.id } });
    expect(events[0]).toBe('birth');
    if (scopedCustodian) {
        // Its own steps come after the ordinary start, which knows nothing of the template.
        expect(JSON.stringify(startRequests)).not.toMatch(/template\.instantiate|initialTriggers/);
        expect(startRequests).toHaveLength(1);
        expect(events).toEqual(['birth', ...(scopedCustodian === 'recipient' ? ['machine-binding', 'running'] : []), 'content', 'content', 'automation', 'onboarding']);
        expect(automations.creates).toHaveLength(1);
        expect(automations.creates[0]).toMatchObject({ scopeSessionId: 'browser-template-bot', triggers: [{ trigger: { kind: 'schedule', enabled: false } }] });
        // The same copy once more finds the same Session and its automation, and saves nothing again.
        const again = await copy();
        expect(again, JSON.stringify(again)).toMatchObject({ ok: true, result: { type: 'success', disposition: 'rejoined', sessionId: 'browser-template-bot' } });
        expect(startRequests).toHaveLength(2);
        expect(automations.creates).toHaveLength(1);
        expect(presetRows.size).toBe(1);
        return;
    }
    expect(events).toContain('machine-binding');
    expect(events.indexOf('machine-binding')).toBeLessThan(events.indexOf('onboarding'));
    expect(events.at(-1)).toBe('onboarding');
    expect(events.filter(event => event === 'onboarding')).toHaveLength(1);
    if (mode === 'e2ee') expect(events).toContain('audience');
    expect(homes.requestsFor('/v1/actions/template.instantiate/execution-authorization')).toHaveLength(0);
    expect(homes.requests.filter(request => request.path.includes('/machines/') && request.path !== '/v1/machines/read-batch'
        && !(request.method === 'GET' && request.path === '/v1/machines/offline-template-machine'))).toEqual([]);
}
