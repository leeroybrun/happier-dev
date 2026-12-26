import { installationRecipientFixture, installationXWingFixture } from '../../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import nacl from 'tweetnacl';
import { accountSettingsParse, deriveSessionCreationTagV1 } from '@happier-dev/protocol';
import { ExternalActionExecutionAuthorizationV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { BUILT_IN_ROLES_V1 } from '@happier-dev/protocol/prompts/roles/builtInRolesV1';
import type { AccountRoleOverridesReadV1 } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import { projectRequesterRolesV1 } from '@happier-dev/protocol/prompts/roles/requesterRolesV1';
import { openManagedControllerActionCodecV1, sealManagedControllerActionCodecV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { sealSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { SessionCreationKeyV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationIdentityV1';
import { SessionSpawnNewInputV2Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { retainRestrictedSessionBirthCarrier } from '@/daemon/sessionEncryption/restrictedSessionBirthCarrier';
import { createCliActionDeps } from '@/session/actions/createCliActionDeps';
import { createActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { createWithheldRequesterAccountSettings } from '@/settings/accountSettings/withheldRequesterAccountSettings';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { createAccountEncryptionCurrentnessFixture } from '@/testkit/backends/sessionFixtures';
import { artifactListResponse, artifactReadResponse } from '@/testkit/http/artifactHome';

// HTTP is the system boundary. The admission predicate keeps its real behaviour; the
// wrapper only records the Account mode the start decided for it.
const { httpGet, httpPost, admissionModes } = vi.hoisted(() => ({
  httpGet: vi.fn(), httpPost: vi.fn(), admissionModes: [] as string[],
}));
vi.mock('axios', () => ({ default: { defaults: {}, getUri: (config: { url: string }) => config.url, get: httpGet, post: httpPost,
  interceptors: { request: { use: vi.fn() } },
} }));
vi.mock('@/session/services/sessionInputAdmissionIdentity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/session/services/sessionInputAdmissionIdentity')>();
  return { ...actual, requiresMachineAdmissionForSessionInput: (
    input: Parameters<typeof actual.requiresMachineAdmissionForSessionInput>[0],
  ) => {
    admissionModes.push(input.mode);
    return actual.requiresMachineAdmissionForSessionInput(input);
  } };
});

afterEach(() => {
  httpGet.mockReset();
  httpPost.mockReset();
  admissionModes.length = 0;
});

const homeId = 'srv_restricted_account_mode';
const machineId = 'owner-machine';
const installationId = 'owner-installation';

describe("another person's Restricted start on this Machine", () => {
  it('explains why a Restricted guest cannot apply their private Role to their Session', async () => {
    const token = `e30.${Buffer.from(JSON.stringify({ sub: 'guest' })).toString('base64url')}.signature`;
    const credentials = { token, encryption: null };
    const serverHttpBaseUrl = 'https://restricted-account-mode.test';
    const sessionId = 'guest-session';
    const stage = vi.fn(async () => {});
    httpGet.mockResolvedValue({ status: 404 });
    const deps = createCliActionDeps({ token, credentials, sessionId, serverId: homeId, mode: 'plain', ctx: null,
      serverHttpBaseUrl, getCurrentSessionMetadata: () => createTestMetadata({}), stageSessionStateMutation: stage,
      savedSecretOperationContext: createInvocationSavedSecretOperationContextV1({ credentials, settingsWithheld: true,
        accountMaterialWithheld: true, machineAdmission: { actorAccountId: 'guest', custodianAccountId: 'machine-owner' },
        snapshot: createWithheldRequesterAccountSettings(credentials, 1), serverHttpBaseUrl, isCurrent: async () => true }),
    });
    await expect(deps.roleActionExecute!({ actionId: 'session.role.set', input: { sessionId, roleId: 'private-role' },
      context: { surface: 'ui', authority: 'present_user' } })).rejects.toMatchObject({
      code: 'requester_account_material_unavailable',
      failureCause: { phase: 'requester.settings', nativeErrorReason: 'requester_settings_withheld' },
    });
    expect(stage).not.toHaveBeenCalled();
  });

  it.each([
    { label: 'a plain Account', mode: 'plain' as const },
    { label: 'an encrypted Account', mode: 'e2ee' as const },
  ])("takes $label's mode from Home's signed binding and never reads that Account", async ({ mode }) => {
    const currentnessReads: unknown[] = [];
    httpGet.mockImplementation(async (url: string, config?: { headers?: unknown }) => {
      if (url.endsWith('/v1/account/encryption/currentness')) {
        currentnessReads.push(config?.headers);
        // What Home answers the Machine owner's credential for another person's Account.
        return { status: 403, data: { error: 'credential_scope_denied' } };
      }
      return { status: 404 };
    });
    httpPost.mockImplementation(async () => ({ status: 404 }));
    // The Machine owner's installed credential.
    const token = `e30.${Buffer.from(JSON.stringify({ sub: 'machine-owner' })).toString('base64url')}.signature`;
    const spawn = vi.fn(async () => ({ type: 'error' as const, errorCode: 'SPAWN_VALIDATION_FAILED', errorMessage: 'Fixture launch refused' }));
    const deps = createCliActionDeps({ token, credentials: { token, encryption: null }, sessionId: '', serverId: homeId,
      serverIdentityId: homeId, mode: 'plain', ctx: null, serverHttpBaseUrl: 'https://restricted-account-mode.test',
      externalActionMachineInstallationId: installationId,
      externalActionMachineRequestPrivateKey: nacl.sign.keyPair().secretKey,
      actionsSettingsProvider: createActionSettingsProvider({ accountSettings: accountSettingsParse({}) }),
      sessionSpawnDirectTargetTransport: { machineId,
        readMachineMetadataSnapshot: () => ({ status: 'ready', metadata: {}, metadataVersion: 1 }),
        prepare: async () => ({ ok: true, directory: '/guest/project', directoryKind: 'managed', directoryCreationRequired: false, checkout: null }),
        spawnedSession: { spawn, resolveSpawnSessionByNonce: async () => ({ status: 'not_found' }) },
      },
    });
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-signed-start', binding: {
      actionId: 'session.spawn_new', authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: mode,
      accountId: 'guest', custodianAccountId: 'machine-owner', serverIdentityId: homeId, machineId, installationId,
      requestId: 'guest-restricted-start', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId },
      restrictedTarget: true,
      ...(mode === 'e2ee' ? { restrictedSessionSpawnCodec: true, restrictedSpawnBeforeActionSelection: [] } : {}),
    },
    // An encrypted Account's start arrives sealed to this installation; a plain Account's carries nothing private.
    ...(mode === 'e2ee' ? { requesterAccountContext: { kind: 'installation_sealed_v1', installationId, ciphertext: 'sealed-start' } } : {}) });
    const creationKey = `restricted-${mode}`;
    const input = SessionSpawnNewInputV2Schema.parse({ creationKey, executionTarget: { serverId: homeId, machineId },
      directory: { kind: 'managed' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
      connectedServices: { v: 2, bindingsByServiceId: {} }, initialInput: { text: 'Start here.' },
    });
    if (!input.creationKey) throw new Error('Missing fixture creation key');

    const settled = await deps.sessionSpawnNew!({ ...input, creationKey: input.creationKey, actionCaller: { kind: 'host' }, callerSurface: 'ui',
      sessionCreationTag: deriveSessionCreationTagV1({ callerCreationNamespace: 'user', creationKey }),
      context: { surface: 'ui', authority: 'present_user', externalActionExecutionAuthorization: authorization,
        externalActionTarget: { kind: 'machine', machineId } },
    }).catch((error: unknown) => error);

    expect(currentnessReads, JSON.stringify(settled)).toEqual([]);
    expect(admissionModes, JSON.stringify(settled)).toEqual([mode]);
  });

  // The weekly memory upkeep follows a setting of this Machine's owner, and no automation starts from here for that person.
  it.each(['plain', 'e2ee'] as const)("starts another person's Bot without an automation of its owner (%s)", async mode => {
    httpGet.mockImplementation(async () => ({ status: 404 }));
    httpPost.mockImplementation(async () => ({ status: 404 }));
    const token = `e30.${Buffer.from(JSON.stringify({ sub: 'machine-owner' })).toString('base64url')}.signature`;
    const accountSettings = accountSettingsParse({});
    expect(accountSettings.memoryUpkeepInNewBots).toBe(true);
    const spawn = vi.fn(async (_options: unknown) => ({ type: 'error' as const, errorCode: 'SPAWN_VALIDATION_FAILED', errorMessage: 'Fixture launch refused' }));
    const deps = createCliActionDeps({ token, credentials: { token, encryption: null }, sessionId: '', serverId: homeId,
      serverIdentityId: homeId, mode: 'plain', ctx: null, serverHttpBaseUrl: 'https://restricted-account-mode.test',
      externalActionMachineInstallationId: installationId, externalActionMachineRequestPrivateKey: nacl.sign.keyPair().secretKey,
      actionsSettingsProvider: createActionSettingsProvider({ accountSettings }),
      sessionSpawnDirectTargetTransport: { machineId,
        readMachineMetadataSnapshot: () => ({ status: 'ready', metadata: {}, metadataVersion: 1 }),
        prepare: async () => ({ ok: true, directory: '/guest/project', directoryKind: 'managed', directoryCreationRequired: false, checkout: null }),
        spawnedSession: { spawn, resolveSpawnSessionByNonce: async () => ({ status: 'not_found' }) },
      },
    });
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-signed-start', binding: {
      actionId: 'session.spawn_new', authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: mode,
      accountId: 'guest', custodianAccountId: 'machine-owner', serverIdentityId: homeId, machineId, installationId,
      requestId: 'guest-bot-start', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId }, restrictedTarget: true,
      ...(mode === 'e2ee' ? { restrictedSessionSpawnCodec: true, restrictedSpawnBeforeActionSelection: [] } : {}),
    }, ...(mode === 'e2ee' ? { requesterAccountContext: { kind: 'installation_sealed_v1', installationId, ciphertext: 'sealed-start' } } : {}) });
    if (mode === 'e2ee') retainRestrictedSessionBirthCarrier(authorization, {
      birth: { sessionId: 'guest-bot', ownerMetadata: { t: 'encrypted', c: 'sealed' }, dataEncryptionKey: 'wrapped', sessionDataKey: 'key' } });
    const creationKey = SessionCreationKeyV1Schema.parse(`guest-bot-${mode}`);
    const input = SessionSpawnNewInputV2Schema.parse({ creationKey, executionTarget: { serverId: homeId, machineId }, identity: { bot: { kind: 'bot' } },
      directory: { kind: 'managed' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
      connectedServices: { v: 2, bindingsByServiceId: {} } });

    const settled = await deps.sessionSpawnNew!({ ...input, creationKey, actionCaller: { kind: 'host' }, callerSurface: 'ui',
      invokeAgentReadinessAction: async () => ({ ok: true, result: { items: [], unavailable: [
        { agentId: 'claude', reason: 'probe_failed', errorCode: 'unknown-capability' }] } }),
      sessionCreationTag: deriveSessionCreationTagV1({ callerCreationNamespace: 'user', creationKey }),
      context: { surface: 'ui', authority: 'present_user', externalActionExecutionAuthorization: authorization,
        externalActionTarget: { kind: 'machine', machineId } },
    }).catch((error: unknown) => error);

    expect(spawn, JSON.stringify(settled)).toHaveBeenCalledTimes(1);
    expect(spawn.mock.calls[0]?.[0]).not.toHaveProperty('initialTriggers');
  });

  it.each([
    { label: 'starts with the Role they brought', brings: true, startsAs: 'guest-role' },
    { label: 'refuses a Role that stayed with them, by its name', brings: false, startsAs: 'guest-role' },
    { label: 'refuses another Role than the one it brings', brings: true, startsAs: 'reviewer' },
  ])("$label on another person's computer, never with a Role of its owner", async ({ brings, startsAs }) => {
    httpGet.mockImplementation(async () => ({ status: 404 }));
    httpPost.mockImplementation(async () => ({ status: 404 }));
    const token = `e30.${Buffer.from(JSON.stringify({ sub: 'machine-owner' })).toString('base64url')}.signature`;
    const spawn = vi.fn(async (_options: unknown) => ({ type: 'error' as const, errorCode: 'SPAWN_VALIDATION_FAILED', errorMessage: 'Fixture launch refused' }));
    const deps = createCliActionDeps({ token, credentials: { token, encryption: null }, sessionId: '', serverId: homeId,
      serverIdentityId: homeId, mode: 'plain', ctx: null, serverHttpBaseUrl: 'https://restricted-account-mode.test',
      externalActionMachineInstallationId: installationId, externalActionMachineRequestPrivateKey: nacl.sign.keyPair().secretKey,
      actionsSettingsProvider: createActionSettingsProvider({ accountSettings: accountSettingsParse({}) }),
      sessionSpawnDirectTargetTransport: { machineId,
        readMachineMetadataSnapshot: () => ({ status: 'ready', metadata: {}, metadataVersion: 1 }),
        prepare: async () => ({ ok: true, directory: '/guest/project', directoryKind: 'managed', directoryCreationRequired: false, checkout: null }),
        spawnedSession: { spawn, resolveSpawnSessionByNonce: async () => ({ status: 'not_found' }) },
      },
    });
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-signed-start', binding: {
      actionId: 'session.spawn_new', authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: 'e2ee',
      accountId: 'guest', custodianAccountId: 'machine-owner', serverIdentityId: homeId, machineId, installationId,
      requestId: 'guest-role-start', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId },
      restrictedTarget: true, restrictedSessionSpawnCodec: true, restrictedSpawnBeforeActionSelection: [],
    } });
    const role = { name: 'Shop helper', runsAs: { kind: 'session' as const }, workspaceWrites: 'deny' as const, secondOpinion: 'off' as const, enabled: true,
      instructions: [brings ? { kind: 'inline' as const, id: 'intro', scope: 'session' as const, text: 'Help in the shop.' }
        : { kind: 'reference' as const, id: 'intro', scope: 'user_prompt' as const, enabled: true, ref: { kind: 'doc' as const, artifactId: 'guest-document' } }] };
    // The guest's device seals the start for this computer without a sign-in; this computer opens it with its own keys.
    const entry = { shared: false, viewOnly: false, migratedFromV0_2: false };
    const roles = projectRequesterRolesV1({ roleIds: 'guest-role', overrides: { status: 'ready', overrides: {} }, inventory: { status: 'ready', diagnostics: [],
      entries: [{ ...entry, roleId: 'guest-role', role }, { ...entry, roleId: 'other-role', role: { ...role, name: 'Stays with the guest' } }] } });
    const installation = nacl.sign.keyPair();
    const [dataKey, contentRoot] = [nacl.randomBytes(32), nacl.randomBytes(32)];
    const sealed = sealManagedControllerActionCodecV1({ authorization, material: { type: 'dataKey', machineKey: nacl.randomBytes(32) },
      ...installationRecipientFixture(installation, installationId), randomBytes: nacl.randomBytes, startValues: { roles },
      restrictedSessionBirth: { sessionId: 'guest-session', sessionDataKey: encodeBase64(dataKey),
        ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({ material: { type: 'contentRoot', contentRoot }, randomBytes: nacl.randomBytes,
          writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }), ownerMetadata: { v: 1, sessionId: 'guest-session' } }),
        dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'self', purpose: 'session', contentRoot, dataKey, randomBytes: nacl.randomBytes })) } });
    const opened = openManagedControllerActionCodecV1({ authorization: sealed, machineId, installationId, serverIdentityId: homeId,
      includeInvocation: true, installationXWing: installationXWingFixture(installation.secretKey) });
    if (!opened?.restrictedSessionBirth) throw new Error('Expected the opened start');
    expect(JSON.stringify(opened)).not.toContain('Stays with the guest');
    retainRestrictedSessionBirthCarrier(sealed, { birth: opened.restrictedSessionBirth, startValues: opened.startValues });
    const creationKey = SessionCreationKeyV1Schema.parse(`guest-role-${brings}-${startsAs}`);
    const input = SessionSpawnNewInputV2Schema.parse({ creationKey, executionTarget: { serverId: homeId, machineId }, roleId: startsAs,
      directory: { kind: 'managed' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
      connectedServices: { v: 2, bindingsByServiceId: {} } });

    const settled = await deps.sessionSpawnNew!({ ...input, creationKey, actionCaller: { kind: 'host' }, callerSurface: 'ui',
      invokeAgentReadinessAction: async () => ({ ok: true, result: { items: [], unavailable: [
        { agentId: 'claude', reason: 'probe_failed', errorCode: 'unknown-capability' }] } }),
      sessionCreationTag: deriveSessionCreationTagV1({ callerCreationNamespace: 'user', creationKey }),
      context: { surface: 'ui', authority: 'present_user', externalActionExecutionAuthorization: sealed,
        externalActionTarget: { kind: 'machine', machineId } },
    }).catch((error: unknown) => error);

    if (startsAs === 'reviewer') {
      expect(spawn).not.toHaveBeenCalled();
      expect(settled).toMatchObject({ ok: false, errorCode: 'role_target_unavailable' });
    } else if (brings) {
      expect(spawn, JSON.stringify(settled)).toHaveBeenCalledTimes(1);
      expect(spawn.mock.calls[0]?.[0]).toMatchObject({ initialSessionRolesV1: { roleId: 'guest-role',
        sessionRoles: { 'guest-role': { name: 'Shop helper' } } } });
    } else {
      expect(spawn).not.toHaveBeenCalled();
      expect(settled).toMatchObject({ ok: false, errorCode: 'role_target_unavailable',
        details: { roleLeftOut: { roleId: 'guest-role', name: 'Shop helper', reason: 'library_document' } } });
    }
  });

  // A plain Account's Restricted start brings the Role it starts with, readable. An older App brings none. On a Full computer the start acts with that person's own sign-in.
  it.each([
    { label: 'Restricted access starts the own Role it brings', restricted: true, startsAs: 'own-role', started: true, brings: true },
    { label: 'Restricted access refuses their own Role when it stayed behind', restricted: true, startsAs: 'own-role', started: false },
    { label: 'Restricted access starts a built-in Role', restricted: true, startsAs: 'reviewer', started: true },
    { label: 'Full access starts their own Role', restricted: false, startsAs: 'own-role', started: true },
  ])("a plain Account on another person's computer: $label, never with a Role of its owner", async ({ restricted, startsAs, started, ...row }) => {
    const brings = 'brings' in row;
    const signIn = (sub: string) => `e30.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.signature`;
    const token = signIn(restricted ? 'machine-owner' : 'guest');
    const listReads: unknown[] = [];
    // Home lists the Roles of whoever asks. Both people have a Role with this id.
    const roleOf = (config?: { headers?: Record<string, string> }) => {
      const authorization = config?.headers?.Authorization;
      listReads.push(authorization);
      const guest = authorization === `Bearer ${signIn('guest')}`;
      const role = { ...BUILT_IN_ROLES_V1.builder, name: guest ? 'Of the guest' : 'Of the owner' };
      return { id: 'own-role', ownerAccountId: guest ? 'guest' : 'machine-owner', access: 'owner', encryptionMode: 'plain', publicAudience: 'none',
        header: encodePlainArtifactStoredContent({ kind: 'role.v1' }), body: encodePlainArtifactStoredContent({ body: JSON.stringify(role) }),
        dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER, headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 };
    };
    httpGet.mockImplementation(async (url: string, config?: { headers?: Record<string, string> }) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountEncryptionCurrentnessFixture({ mode: 'plain' }) };
      if (url.endsWith('/v1/account/encryption')) return { status: 200, data: { mode: 'plain', updatedAt: 1 } };
      if (url.endsWith('/v2/account/settings')) return { status: 200, data: { version: 1, content: { t: 'plain', v: {} } } };
      if (!new URL(url).pathname.startsWith('/v1/artifacts')) return { status: 404 };
      return { status: 200, headers: {}, data: artifactListResponse(url, [roleOf(config)]) };
    });
    httpPost.mockImplementation(async (url: string, body: unknown, config?: { headers?: Record<string, string> }) =>
      url.endsWith('/v1/artifacts/read') ? artifactReadResponse(body, () => roleOf(config))
        : url.endsWith('/v2/sessions/lookup-by-tags') ? { status: 200, data: { sessions: [] } } : { status: 404 });
    const spawn = vi.fn(async (_options: unknown) => ({ type: 'error' as const, errorCode: 'SPAWN_VALIDATION_FAILED', errorMessage: 'Fixture launch refused' }));
    const deps = createCliActionDeps({ token, credentials: { token, encryption: null }, sessionId: '', serverId: homeId,
      serverIdentityId: homeId, mode: 'plain', ctx: null, serverHttpBaseUrl: 'https://restricted-account-mode.test',
      externalActionMachineInstallationId: installationId, externalActionMachineRequestPrivateKey: nacl.sign.keyPair().secretKey,
      // The changes of whoever is signed in here: the owner changed the built-in Role too.
      actionsSettingsProvider: { ...createActionSettingsProvider({ accountSettings: accountSettingsParse({}) }),
        getAccountRoleOverrides: (): AccountRoleOverridesReadV1 => ({ status: 'ready', overrides: restricted ? { reviewer: { roleId: 'reviewer',
          instructionsOverride: [{ kind: 'inline' as const, id: 'owner', scope: 'session' as const, text: 'Of the owner' }] } } : {} }) },
      sessionSpawnDirectTargetTransport: { machineId,
        readMachineMetadataSnapshot: () => ({ status: 'ready', metadata: {}, metadataVersion: 1 }),
        prepare: async () => ({ ok: true, directory: '/guest/project', directoryKind: 'managed', directoryCreationRequired: false, checkout: null }),
        spawnedSession: { spawn, resolveSpawnSessionByNonce: async () => ({ status: 'not_found' }) },
      },
    });
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'home-signed-start', binding: {
      actionId: 'session.spawn_new', authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: 'plain',
      accountId: 'guest', custodianAccountId: 'machine-owner', serverIdentityId: homeId, machineId, installationId,
      requestId: 'plain-role-start', requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId },
      ...(restricted ? { restrictedTarget: true } : {}),
    } });
    if (brings) retainRestrictedSessionBirthCarrier(authorization, { startValues: { roles: projectRequesterRolesV1({ roleIds: startsAs, overrides: { status: 'ready', overrides: {} },
      inventory: { status: 'ready', diagnostics: [], entries: [{ roleId: startsAs, shared: false, viewOnly: false, migratedFromV0_2: false,
        role: { ...BUILT_IN_ROLES_V1.builder, name: 'Of the guest' } }] } }) } });
    const creationKey = SessionCreationKeyV1Schema.parse(`plain-role-${restricted}-${startsAs}-${brings}`);
    const input = SessionSpawnNewInputV2Schema.parse({ creationKey, executionTarget: { serverId: homeId, machineId }, roleId: startsAs,
      directory: { kind: 'managed' }, agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } },
      connectedServices: { v: 2, bindingsByServiceId: {} } });

    const settled = await deps.sessionSpawnNew!({ ...input, creationKey, actionCaller: { kind: 'host' }, callerSurface: 'ui',
      invokeAgentReadinessAction: async () => ({ ok: true, result: { items: [], unavailable: [
        { agentId: 'claude', reason: 'probe_failed', errorCode: 'unknown-capability' }] } }),
      sessionCreationTag: deriveSessionCreationTagV1({ callerCreationNamespace: 'user', creationKey }),
      context: { surface: 'ui', authority: 'present_user', externalActionExecutionAuthorization: authorization,
        externalActionTarget: { kind: 'machine', machineId } },
    }).catch((error: unknown) => error);

    expect(JSON.stringify(spawn.mock.calls)).not.toContain('Of the owner');
    expect([...new Set(listReads)], settled instanceof Error ? settled.stack : JSON.stringify(settled)).toEqual(restricted ? [] : [`Bearer ${signIn('guest')}`]);
    if (!started) {
      expect(spawn).not.toHaveBeenCalled();
      expect(settled).toMatchObject({ ok: false, errorCode: 'role_target_unavailable' });
    } else {
      expect(spawn, settled instanceof Error ? settled.stack : JSON.stringify(settled)).toHaveBeenCalledTimes(1);
      expect(spawn.mock.calls[0]?.[0]).toMatchObject({ initialSessionRolesV1: { roleId: startsAs,
        sessionRoles: { [startsAs]: { name: startsAs === 'reviewer' ? BUILT_IN_ROLES_V1.reviewer.name : 'Of the guest' } } } });
    }
  });
});
