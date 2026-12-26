import { createE2eeAccountScopedStorageFixture, PLAIN_ACCOUNT_SCOPED_STORAGE_FIXTURE } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { describe, expect, it, vi } from 'vitest';
import type {
  AccountEncryptionMigrateRequest,
  AccountEncryptionMigrateSuccessResponse,
} from '@happier-dev/protocol/account/encryptionMigrate';

import { runAccountEncryptionModeMigration } from './runAccountEncryptionModeMigration';
import { openWorkspaceExecutionConfigContentV1 } from '@happier-dev/protocol/workspaces/workspaceExecutionConfigClientV1';
import { WORKSPACE_EXECUTION_CONFIG_ROUTE_V1, buildWorkspaceExecutionConfigRowIdV1 } from '@happier-dev/protocol/workspaces/workspaceExecutionConfigRowV1';
import { resolveAccountScopedCryptoMaterialFromCredentials } from '@/sync/domains/connectedServices/resolveAccountScopedCryptoMaterialFromCredentials';
import { settingsParse } from '@/sync/domains/settings/settings';
import { fetchAccountEncryptionWorkspaceExecutionConfigMigrationCandidates } from './fetchAccountEncryptionWorkspaceExecutionConfigMigrationCandidates';
import { buildAccountEncryptionMigrateToE2eeRequest } from './buildAccountEncryptionMigrateToE2eeRequest';
import { buildAccountEncryptionMigrateToPlainRequest } from './buildAccountEncryptionMigrateToPlainRequest';
import { fetchAccountEncryptionAcpCatalogMigrationCandidate } from './fetchAccountEncryptionAcpCatalogMigrationCandidate';
import { fetchAccountEncryptionConnectedAccountCatalogMigrationCandidates } from './fetchAccountEncryptionConnectedAccountCatalogMigrationCandidates';
import { formatSharedSavedSecretRefV1 } from '@happier-dev/protocol/account/settings/savedSecretReferenceV1';
import { normalizeSessionListFilterV1 } from '@happier-dev/protocol/sessions/listFilter/sessionListFilterV1';
import { fetchAccountEncryptionSessionFollowRulesMigrationCandidates } from './fetchAccountEncryptionSessionFollowRulesMigrationCandidates';

const address = {
  kind: 'newSession' as const,
  draftId: '00000000-0000-4000-8000-000000000301',
};
const document = {
  v: 1 as const,
  composer: {
    text: { mutationId: '00000000-0000-4000-8000-000000000302', value: 'draft' },
    mentions: { mutationId: '00000000-0000-4000-8000-000000000303', value: [] },
    attachments: { mutationId: '00000000-0000-4000-8000-000000000304', value: [] },
  },
  target: { kind: 'newSession' as const, authoring: {} },
  extensions: {},
};
const request = {
  toMode: 'plain' as const,
  expectedAccountVersion: 1,
  expectedSigningKeyFingerprint: 'signing-key',
  expectedContentKeyFingerprint: 'content-key',
  expectedSettingsVersion: 1,
  settingsContent: { t: 'plain' as const, v: {} },
  connectedServices: { action: 'assert_empty' as const },
  automations: { action: 'assert_empty' as const },
  machines: { action: 'assert_empty' as const },
  todos: { action: 'assert_empty' as const },
  artifacts: { action: 'assert_empty' as const },
  sessions: { action: 'assert_empty' as const },
  reviewComments: { action: 'assert_empty' as const },
  sessionOrganization: { action: 'assert_empty' as const },
  pets: { action: 'assert_empty' as const },
  sessionDrafts: {
    items: [{
      address,
      expectedRevision: 5,
      content: { t: 'plain' as const, v: { v: 1 as const, address, document } },
    }],
  },
} satisfies AccountEncryptionMigrateRequest;
const migratedRecord = {
  address,
  revision: 6,
  content: request.sessionDrafts.items[0].content,
  createdAt: 1,
  updatedAt: 2,
};

function success(
  overrides: Partial<AccountEncryptionMigrateSuccessResponse> = {},
): AccountEncryptionMigrateSuccessResponse {
  return {
    success: true,
    mode: 'plain',
    accountVersion: 2,
    settingsVersion: 2,
    ...overrides,
  };
}

describe('runAccountEncryptionModeMigration', () => {
  it('carries the private Follow census through both real request builders and mode adoption', async () => {
    const definition = { v: 1 as const, enabled: true, policy: { preset: 'important' as const },
      filter: normalizeSessionListFilterV1({ homeServerIds: ['home'], scope: 'all_accessible' }) };
    const rows = [{ ruleId: 'personal', receiver: { kind: 'account' as const }, version: 3, content: { t: 'plain' as const, v: definition } },
      { ruleId: 'coordinator', receiver: { kind: 'session' as const, sessionId: 'coordinator' }, version: 8, content: { t: 'plain' as const, v: definition } }];
    const credentials = { token: 'account-token', secret: Buffer.from(new Uint8Array(32).fill(17)).toString('base64url') };
    const census = await fetchAccountEncryptionSessionFollowRulesMigrationCandidates({ storage: PLAIN_ACCOUNT_SCOPED_STORAGE_FIXTURE,
      request: async () => Response.json({ rules: rows }), assertCurrent() {} });
    const common = { expectedAccountVersion: 1, expectedSigningKeyFingerprint: null, expectedContentKeyFingerprint: null,
      expectedSettingsVersion: 1, settings: settingsParse({}), rawSettings: {}, connectedServiceProfiles: [], automations: [],
      storageDirectives: { machines: request.machines, todos: request.todos, artifacts: request.artifacts,
        sessions: request.sessions, reviewComments: request.reviewComments, sessionOrganization: request.sessionOrganization, pets: request.pets } };
    const encryptedRequest = await buildAccountEncryptionMigrateToE2eeRequest({ ...common, targetWritePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), accountId: 'owner', targetMaterial: resolveAccountScopedCryptoMaterialFromCredentials(credentials, true), sessionFollowRules: census,
      keyProof: { v: 1, publicKey: Buffer.from(new Uint8Array(32).fill(1)).toString('base64'),
        contentPublicKey: Buffer.from(new Uint8Array(32).fill(2)).toString('base64'), contentPublicKeySig: 'content-signature', sign: () => 'request-signature' },
      fetchConnectedServiceCredentialPlain: async () => { throw new Error('unexpected credential read'); } });
    const encryptedRows = encryptedRequest.sessionFollowRules!.items.map(item => ({ ruleId: item.ruleId,
      receiver: item.receiver, version: item.expectedVersion + 1, content: item.content }));
    expect(encryptedRows.map(row => row.content.t)).toEqual(['encrypted', 'encrypted']);
    const activateTargetMode = vi.fn();
    await runAccountEncryptionModeMigration({ request: encryptedRequest,
      migrate: async () => success({ mode: 'e2ee', sessionFollowRules: { rules: encryptedRows } }),
      activateTargetMode });
    const opened = await fetchAccountEncryptionSessionFollowRulesMigrationCandidates({ storage: createE2eeAccountScopedStorageFixture(credentials),
      request: async () => Response.json({ rules: encryptedRows }), assertCurrent() {} });
    const plainRequest = await buildAccountEncryptionMigrateToPlainRequest({ ...common,
      expectedSigningKeyFingerprint: 'signing-key', expectedContentKeyFingerprint: 'content-key', sourceStorage: createE2eeAccountScopedStorageFixture(credentials), sessionFollowRules: opened,
      fetchConnectedServiceCredentialSealed: async () => { throw new Error('unexpected credential read'); },
      decryptAutomationTemplateRaw: async () => { throw new Error('unexpected automation read'); } });
    expect(plainRequest.sessionFollowRules).toEqual({ items: rows.map(row => ({ ruleId: row.ruleId,
      receiver: row.receiver, expectedVersion: row.version + 1, content: row.content })) });
    await runAccountEncryptionModeMigration({ request: plainRequest,
      migrate: async () => success({ sessionFollowRules: { rules: rows.map(row => ({ ...row, version: row.version + 2 })) } }),
      activateTargetMode });
    expect(activateTargetMode).toHaveBeenCalledTimes(2);
  });
  it('captures original Connected conversion rows without Account keys and retains tombstone authority', async () => {
    const payload = { key: 'configurations', retainedWrapper: { color: 'blue' }, value: { v: 1,
      entries: [{ service: { pluginId: 'happier.connected-account.example', localId: 'cloud' }, modeId: 'native-api',
        revision: 'config-1', values: { region: 'west' }, secretRefs: {} }], retainedCatalog: { color: 'green' } } };
    const content = { t: 'plain', v: payload, retainedEnvelope: { color: 'orange' } };
    const captured = await fetchAccountEncryptionConnectedAccountCatalogMigrationCandidates({ storage: PLAIN_ACCOUNT_SCOPED_STORAGE_FIXTURE, request: async path => {
        if (path === '/v1/account/entity-rows/connected-accounts/configurations') return Response.json({ status: 'present', revision: 7, content });
        if (path === '/v1/account/entity-rows/connected-accounts/purposes') return Response.json({ status: 'deleted', revision: 9 });
        throw new Error('Unexpected captured Home route');
      },
    });
    expect(captured).toEqual({ connectedConfigurations: { revision: 7, migrationSource: { content, payload } },
      connectedPurposes: { revision: 9, migrationSource: null } });
  });
  it.each(['partial', 'future', 'mode-mismatch', 'forbidden', 'retired'] as const)(
    'refuses %s Connected conversion census instead of treating it as absent', async failure => {
      let current = true;
      const payload = { key: 'configurations', value: { v: failure === 'future' ? 2 : 1, entries: [] } };
      const content = failure === 'mode-mismatch' ? { t: 'encrypted', c: 'wrong-account-mode' }
        : { t: 'plain', v: payload, ...(failure === 'partial' ? { futureSecretId: formatSharedSavedSecretRefV1('future-resource') } : {}) };
      await expect(fetchAccountEncryptionConnectedAccountCatalogMigrationCandidates({ storage: PLAIN_ACCOUNT_SCOPED_STORAGE_FIXTURE,
        assertCurrent: () => { if (!current) throw new Error('scope-retired'); },
        request: async path => {
          if (path.endsWith('/purposes')) return Response.json({ status: 'absent' });
          if (failure === 'forbidden') return Response.json({}, { status: 403 });
          const response = Response.json({ status: 'present', revision: 7, content });
          const consume = response.json.bind(response);
          response.json = async () => { const row: unknown = await consume(); if (failure === 'retired') current = false; return row; };
          return response;
        },
      })).rejects.toThrow();
    },
  );
  it('carries populated finite and service settings through the actual census, both request builders and mode adoption', async () => {
    const rowId = buildWorkspaceExecutionConfigRowIdV1({ serverId: 'home', refId: 'checkout' });
    const value = { enabled: true as const, destination: { kind: 'machine' as const, machineId: 'worker-a' },
      unavailable: 'ask' as const, allowAdHoc: true, scriptOverrides: { build: 'workers' as const }, services: {
        web: { runsOn: { kind: 'workers' as const, destination: { kind: 'machine' as const, machineId: 'worker-b' } }, unavailable: 'fail' as const },
        api: { runsOn: { kind: 'primary' as const }, unavailable: 'primary' as const },
      } };
    const credentials = { token: 'account-token', secret: Buffer.from(new Uint8Array(32).fill(17)).toString('base64url') };
    const census = (rows: unknown[]) => async (path: string) => {
      expect(path).toBe(WORKSPACE_EXECUTION_CONFIG_ROUTE_V1);
      return Response.json({ rows });
    };
    const candidates = await fetchAccountEncryptionWorkspaceExecutionConfigMigrationCandidates({
      storage: { mode: 'plain', material: null },
      request: census([{ rowId, revision: 7, content: { t: 'plain', v: value } }, { rowId: 'b'.repeat(64), revision: 3, content: null }]),
    });
    expect(candidates).toEqual([{ rowId, revision: 7, value }]);
    const storageDirectives = { machines: request.machines, todos: request.todos, artifacts: request.artifacts,
      sessions: request.sessions, reviewComments: request.reviewComments, sessionOrganization: request.sessionOrganization, pets: request.pets };
    const common = { expectedAccountVersion: 1, expectedSigningKeyFingerprint: null, expectedContentKeyFingerprint: null,
      expectedSettingsVersion: 1, settings: settingsParse({}), rawSettings: {}, connectedServiceProfiles: [], automations: [], storageDirectives };
    const encryptedRequest = await buildAccountEncryptionMigrateToE2eeRequest({
      targetWritePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
      ...common, accountId: 'owner', targetMaterial: resolveAccountScopedCryptoMaterialFromCredentials(credentials, true), workspaceExecutionConfig: candidates,
      keyProof: { v: 1, publicKey: Buffer.from(new Uint8Array(32).fill(1)).toString('base64'),
        contentPublicKey: Buffer.from(new Uint8Array(32).fill(2)).toString('base64'),
        contentPublicKeySig: 'content-signature', sign: () => 'request-signature' },
      fetchConnectedServiceCredentialPlain: async () => { throw new Error('unexpected credential read'); },
    });
    const encryptedItem = encryptedRequest.workspaceExecutionConfig!.items[0]!;
    expect(encryptedItem.content.t).toBe('encrypted');
    expect(openWorkspaceExecutionConfigContentV1({ rowId, mode: 'e2ee',
      material: resolveAccountScopedCryptoMaterialFromCredentials(credentials), content: encryptedItem.content })).toEqual(value);
    const encryptedRow = { rowId, revision: 8, content: encryptedItem.content };
    const activateTargetMode = vi.fn();
    await runAccountEncryptionModeMigration({ request: encryptedRequest,
      migrate: async () => success({ mode: 'e2ee', workspaceExecutionConfig: { rows: [encryptedRow] } }),
      activateTargetMode });
    const opened = await fetchAccountEncryptionWorkspaceExecutionConfigMigrationCandidates({
      storage: { mode: 'e2ee', material: resolveAccountScopedCryptoMaterialFromCredentials(credentials) }, request: census([encryptedRow]),
    });
    const plainRequest = await buildAccountEncryptionMigrateToPlainRequest({ ...common,
      expectedSigningKeyFingerprint: 'signing-key', expectedContentKeyFingerprint: 'content-key',
      sourceStorage: createE2eeAccountScopedStorageFixture(credentials), workspaceExecutionConfig: opened,
      fetchConnectedServiceCredentialSealed: async () => { throw new Error('unexpected credential read'); },
      decryptAutomationTemplateRaw: async () => { throw new Error('unexpected automation read'); },
    });
    expect(plainRequest.workspaceExecutionConfig).toEqual({ items: [{ rowId, expectedRevision: 8, content: { t: 'plain', v: value } }] });
    await runAccountEncryptionModeMigration({ request: plainRequest,
      migrate: async () => success({ workspaceExecutionConfig: { rows: [{ rowId, revision: 9, content: { t: 'plain', v: value } }] } }),
      activateTargetMode });
    expect(activateTargetMode).toHaveBeenCalledTimes(2);
  });
  it('refuses unavailable, partial or unopenable workspace census before it can become an empty conversion participant', async () => {
    const params = { storage: { mode: 'plain' as const, material: null } };
    for (const body of [{ complete: false, rows: [] }, { rows: [{ rowId: 'a'.repeat(64), revision: 1, content: { t: 'encrypted', c: 'opaque' } }] }]) {
      await expect(fetchAccountEncryptionWorkspaceExecutionConfigMigrationCandidates({ ...params,
        request: async () => Response.json(body) })).rejects.toThrow();
    }
    await expect(fetchAccountEncryptionWorkspaceExecutionConfigMigrationCandidates({ ...params,
      request: async () => new Response(null, { status: 503 }) })).rejects.toThrow();
    await expect(fetchAccountEncryptionWorkspaceExecutionConfigMigrationCandidates({ storage: { mode: 'e2ee', material: null },
      request: async () => Response.json({ rows: [] }) })).rejects.toThrow();
  });
  it('captures exact ACP inventory without keys for Plain and refuses partial or unavailable census', async () => {
    const params = { storage: PLAIN_ACCOUNT_SCOPED_STORAGE_FIXTURE, assertCurrent: () => {} };
    const record = { v: 1, definitions: [] };
    const payload = { ...record, catalogMetadata: { label: 'Retained catalog' } };
    const content = { t: 'plain', v: payload, envelopeMetadata: { note: 'Retained envelope' } };
    expect(await fetchAccountEncryptionAcpCatalogMigrationCandidate({ ...params,
      request: async () => Response.json({ status: 'present', revision: 4, content }) }))
      .toEqual({ revision: 4, record, migrationSource: { content, payload } });
    expect(await fetchAccountEncryptionAcpCatalogMigrationCandidate({ ...params,
      request: async () => Response.json({ status: 'deleted', revision: 7 }) })).toEqual({ revision: 7, record: null });
    expect(await fetchAccountEncryptionAcpCatalogMigrationCandidate({ ...params,
      request: async () => Response.json({ status: 'absent' }) })).toBeUndefined();
    for (const body of [{ status: 'account-mode-mismatch' }, { status: 'present', revision: 4,
      content: { t: 'plain', v: { ...record, extension: { futureCredential: { t: 'savedSecret', secretId: 'unclassified' } } } } }]) {
      await expect(fetchAccountEncryptionAcpCatalogMigrationCandidate({ ...params,
        request: async () => Response.json(body) })).rejects.toThrow('ACP catalog migration census');
    }
    await expect(fetchAccountEncryptionAcpCatalogMigrationCandidate({ ...params,
      request: async () => new Response(null, { status: 503 }) })).rejects.toThrow();
  });
  it('keeps a committed change when local activation fails', async () => {
    const steps: string[] = [];
    const reported: unknown[] = [];
    await expect(runAccountEncryptionModeMigration({ request,
      migrate: async () => success({ sessionDrafts: { records: [migratedRecord] } }),
      settleCommitted: async () => { steps.push('custody'); },
      activateTargetMode: () => { steps.push('activate'); throw new Error('no local scope'); },
      reportLocalFailure: error => { reported.push(error); },
    })).resolves.toMatchObject({ mode: 'plain' });
    expect(steps).toEqual(['custody', 'activate']);
    expect(reported).toEqual([expect.any(Error)]);
  });
  it('keeps the committed mode and activates reads when saving local custody rejects', async () => {
    const failure = new Error('local custody write failed');
    const activateTargetMode = vi.fn();
    const reportLocalFailure = vi.fn();
    await expect(runAccountEncryptionModeMigration({
      request,
      migrate: async () => success({ sessionDrafts: { records: [migratedRecord] } }),
      settleCommitted: async () => { throw failure; },
      activateTargetMode,
      reportLocalFailure,
    })).resolves.toMatchObject({ mode: 'plain' });
    expect(reportLocalFailure).toHaveBeenCalledWith(failure);
    expect(activateTargetMode).toHaveBeenCalledOnce();
  });
  it('writes nothing for an answer in a different Account mode', async () => {
    const activateTargetMode = vi.fn();
    const settleCommitted = vi.fn();
    await expect(runAccountEncryptionModeMigration({
      request, migrate: async () => success({ mode: 'e2ee', sessionDrafts: { records: [migratedRecord] } }),
      activateTargetMode, settleCommitted,
    })).rejects.toThrow('Account mode migration response');
    expect(activateTargetMode).not.toHaveBeenCalled();
    expect(settleCommitted).not.toHaveBeenCalled();
  });
  it('does not mutate the local cipher or repository before atomic server success', async () => {
    let resolve!: (value: AccountEncryptionMigrateSuccessResponse) => void;
    const serverResult = new Promise<AccountEncryptionMigrateSuccessResponse>((done) => { resolve = done; });
    const activateTargetMode = vi.fn();

    const pending = runAccountEncryptionModeMigration({
      request,
      migrate: async () => await serverResult,
      activateTargetMode,
    });
    await Promise.resolve();

    expect(activateTargetMode).not.toHaveBeenCalled();

    resolve(success({ sessionDrafts: { records: [migratedRecord] } }));
    await pending;

    expect(activateTargetMode).toHaveBeenCalledOnce();
  });
  it('retains the committed receipt without publishing it into a retired Home', async () => {
    let resolve!: (value: AccountEncryptionMigrateSuccessResponse) => void;
    const receipt = new Promise<AccountEncryptionMigrateSuccessResponse>(done => { resolve = done; });
    let current = true;
    const activateTargetMode = vi.fn();
    const pending = runAccountEncryptionModeMigration({ request, migrate: async () => receipt,
      isCurrent: () => current, activateTargetMode });
    current = false;
    const committed = success({ sessionDrafts: { records: [migratedRecord] } });
    resolve(committed);
    await expect(pending).resolves.toBe(committed);
    expect(activateTargetMode).not.toHaveBeenCalled();
  });
  it('keeps the released zero-draft success path optional', async () => {
    const activateTargetMode = vi.fn();
    const { sessionDrafts: _sessionDrafts, ...zeroDraftRequest } = request;

    await expect(runAccountEncryptionModeMigration({
      request: zeroDraftRequest,
      migrate: async () => success(),
      activateTargetMode,
    })).resolves.toMatchObject({ mode: 'plain' });

    expect(activateTargetMode).toHaveBeenCalledOnce();
  });
});
