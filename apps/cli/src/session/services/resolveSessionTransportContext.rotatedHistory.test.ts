import { ENCRYPTED_DATA_KEY_OTHER_TAG, ENCRYPTED_DATA_KEY_SELF_TAG, readEncryptedDataKeyEnvelopeV1Base64Tag } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { sealSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { projectSessionWakeLaunchFromMetadata } from '@happier-dev/agents/session/controls/vendorResumePolicy';
import { buildPendingSessionWakeBindingV1, withPendingSessionWakeProofV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { createPlainSessionOwnerMetadataEnvelopeV1, createSessionOwnerMetadataV1, projectSessionOwnerCompatibilityViewV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { createAccountWorkflowTriggerActions } from '@happier-dev/protocol/actions/executor/workflowTriggerAccountHost';
import { AutomationTriggerIdSchema } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { projectSessionAccessCapabilitiesV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED } from '../../../../../packages/protocol/src/automations/automationTemplateV02.testFixtures';
import { encodeBase64, encrypt, getRandomBytes } from '@/api/encryption';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { withTempDir } from '@/testkit/fs/tempDir';
import { CLI_HOME_SELECTION_ENV_KEYS, createTwiceReplacedRecoveryAccount, startReplacedRecoveryHome } from '@/testkit/auth/rotatedRecoveryAccount';
import { createCurrentSessionProjectionRecordFixture, createSessionNotificationContextFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';

const env = createEnvKeyScope(['HAPPIER_HOME_DIR', 'HAPPIER_CONNECTED_SERVICES_API_TIMEOUT_MS', ...CLI_HOME_SELECTION_ENV_KEYS]);
afterEach(() => { env.restore(); vi.restoreAllMocks(); vi.resetModules(); });

const homeId = 'srv_12345678901234567890123456789013';
const accountId = 'rotated-session-owner';
const token = `e30.${Buffer.from(JSON.stringify({ sub: accountId, sid: 'paired',
  provenance: { v: 1, kind: 'terminal', authority: 'account_automation' } })).toString('base64url')}.sig`;

/**
 * A terminal paired again after two recovery-key replacements reads Sessions written before them: one the App
 * started (SELF under the original root) and one a Machine started (OTHER to the original X-Wing recipient).
 */
async function pairedTerminal(dir: string, firstKeyByte?: number) {
  const account = await createTwiceReplacedRecoveryAccount({ homeId, accountId, ...(firstKeyByte ? { firstKeyByte } : {}) });
  const home = await startReplacedRecoveryHome({ homeId, accountId, account });
  onTestFinished(async () => { await home.close(); });
  env.patch({ HAPPIER_HOME_DIR: dir, ...Object.fromEntries(CLI_HOME_SELECTION_ENV_KEYS.map(key => [key, undefined])),
    HAPPIER_SERVER_URL: home.origin });
  vi.resetModules();
  const { createResourceDataKey, requireOwnAccountSealRecipient } = await import('@/api/encryption/resourceDataKey');
  const { persistTerminalEnrollmentCredential } = await import('@/auth/persistTerminalEnrollmentCredential');
  const { readStoredCredentialsForServerId } = await import('@/persistence');
  const { configuration } = await import('@/configuration');
  const { resolveSessionTransportContext } = await import('./resolveSessionTransportContext');

  const original = { token, encryption: { type: 'legacy' as const, secret: account.original } };
  const appStarted = await createResourceDataKey({ credentials: original, mode: 'e2ee', suite: 'self', purpose: 'session' });
  const machineStarted = await createResourceDataKey({ credentials: original, mode: 'e2ee', purpose: 'session',
    accountRecipient: await requireOwnAccountSealRecipient({ credentials: original, homeId, accountId,
      signedXWingRecipient: account.originalCurrentness.signedXWingRecipient }) });
  if (appStarted.mode !== 'e2ee' || machineStarted.mode !== 'e2ee') throw new Error('Expected encrypted Session producers');

  await persistTerminalEnrollmentCredential({ token, runtimeOrigin: home.origin,
    opened: { type: 'rotatedContent', contentRoot: account.contentRoot, recoveryLocator: account.locator, authenticated: true } });
  const credentials = (await readStoredCredentialsForServerId(configuration.activeServerId))!;
  expect(credentials.encryption?.type).toBe('rotatedContent');
  const current = await createResourceDataKey({ credentials, mode: 'e2ee', suite: 'self', purpose: 'session' });
  if (current.mode !== 'e2ee') throw new Error('Expected an encrypted current Session producer');

  const session = (id: string, dataEncryptionKey: string) =>
    createSessionRecordFixture({ id, encryptionMode: 'e2ee', dataEncryptionKey });
  const resolve = (id: string, dataEncryptionKey: string, usage?: 'read', signIn: Partial<typeof credentials> = {},
    row: Partial<ReturnType<typeof session>> = {}) =>
    resolveSessionTransportContext({
      reason: 'session-content', credentials: { ...credentials, ...signIn }, idOrPrefix: id,
      session: { ...session(id, dataEncryptionKey), ...row },
      ...(usage ? { usage } : {}),
    });
  /** The Home requests one resolution makes; a thrown refusal is kept as its typed code. */
  const counted = async (run: () => Promise<unknown>) => {
    const currentness = home.state.currentnessReads;
    const history = home.state.historyReads;
    const result = await run().catch((error: unknown) => ({ thrown: (error as { code?: unknown }).code }));
    return { result, currentnessReads: home.state.currentnessReads - currentness, historyReads: home.state.historyReads - history };
  };
  const { openSessionDataEncryptionKeyForReseal } = await import('@/api/client/openSessionDataEncryptionKey');
  const openForReseal = (row: Parameters<typeof openSessionDataEncryptionKeyForReseal>[0]['session']) =>
    openSessionDataEncryptionKeyForReseal({ credential: credentials, session: row });
  const { encodeBase64, encrypt } = await import('@/api/encryption');
  /** A served row whose key-bound metadata proves the key, as the share paths require. */
  const sharedRow = (id: string, key: typeof appStarted, content: object = { v: 1 }) => ({ id, dataEncryptionKey: key.dataEncryptionKey!,
    metadataLayoutVersion: 1, metadata: encodeBase64(encrypt(key.dataKey!, 'dataKey', content)) });
  return { account, credentials, home, appStarted, machineStarted, current, resolve, counted, openForReseal, sharedRow };
}

describe('a re-paired terminal reading Sessions written before two recovery-key replacements', () => {
  it('reads retained App and Machine Sessions through the recovery history without changing them', async () => {
    await withTempDir('rotated-session-read-', async dir => {
      const f = await pairedTerminal(dir);

      // A current Session opens on current custody: one currentness read and no history read.
      expect(await f.counted(() => f.resolve('current', f.current.dataEncryptionKey!, 'read'))).toMatchObject({
        result: { ok: true, ctx: { encryptionKey: f.current.dataKey } }, currentnessReads: 1, historyReads: 0 });

      // A reader opens both retained Sessions from the signed history, on the currentness it already admitted.
      expect(await f.counted(() => f.resolve('app-started', f.appStarted.dataEncryptionKey!, 'read'))).toMatchObject({
        result: { ok: true, ctx: { encryptionKey: f.appStarted.dataKey } }, currentnessReads: 1, historyReads: 1 });
      expect(await f.counted(() => f.resolve('machine-started', f.machineStarted.dataEncryptionKey!, 'read'))).toMatchObject({
        result: { ok: true, ctx: { encryptionKey: f.machineStarted.dataKey } }, currentnessReads: 1, historyReads: 1 });

      // A sign-in the history owner lends no history (an API token) reads none and keeps the typed refusal.
      expect(await f.counted(() => f.resolve('app-started', f.appStarted.dataEncryptionKey!, 'read',
        { credentialProvenance: 'api_token' }))).toMatchObject({
        result: { ok: false, code: 'encryption_material_unavailable' }, currentnessReads: 1, historyReads: 0 });

      // A history read the Home fails is reported as an unreachable Home and opens nothing.
      f.home.state.historyStatus = 503;
      expect(await f.counted(() => f.resolve('app-started', f.appStarted.dataEncryptionKey!, 'read'))).toMatchObject({
        result: { thrown: 'server_unreachable' }, currentnessReads: 1, historyReads: 1 });
      expect(f.home.state.sessionKeyRefreshes).toEqual([]);
    });
  });

  it('shows the parent of a fork made on this computer, whose owner details are from before the replacements', async () => {
    await withTempDir('rotated-session-fork-', async dir => {
      const f = await pairedTerminal(dir);
      const { getSessionTranscript } = await import('./getSessionTranscript');
      const { writeAccountE2eeCustodyForServerId, readStoredCredentialsForServerId } = await import('@/persistence');
      const { configuration } = await import('@/configuration');
      const ownerDetails = (metadata: Parameters<typeof createSessionOwnerMetadataV1>[0]['metadata']) => {
        const created = createSessionOwnerMetadataV1({ metadata });
        if (!created.ok) throw new Error('Expected owner metadata');
        return created.ownerMetadata;
      };
      const sealRetired = (metadata: Parameters<typeof ownerDetails>[0]) => {
        return sealSessionOwnerMetadataEnvelopeV1({ ownerMetadata: ownerDetails(metadata), randomBytes: getRandomBytes,
          material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(f.account.original) },
          writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }) });
      };
      const place = { path: '/work', host: 'computer', machineId: 'machine-1' };
      const forked = { ...place, forkV1: { v: 1 as const, parentSessionId: 'parent', parentCutoffSeqInclusive: 1, createdAtMs: 1,
        strategy: 'transcript_replay' as const } };
      const message = (text: string) => ({ role: 'user', content: { type: 'text', text } });
      f.home.state.sessions.set('parent', createCurrentSessionProjectionRecordFixture({ ...createSessionNotificationContextFixture('parent'), ...f.sharedRow('parent', f.appStarted), encryptionMode: 'e2ee',
        ownerMetadata: sealRetired(place) }));
      f.home.state.messages.set('parent', [{ seq: 1, createdAt: 1, messageRole: 'user', content: { t: 'encrypted',
        c: encodeBase64(encrypt(f.appStarted.dataKey!, 'dataKey', message('in the parent'))) } }]);
      f.home.state.sessions.set('fork', createCurrentSessionProjectionRecordFixture({ ...createSessionNotificationContextFixture('fork'), encryptionMode: 'plain', metadataLayoutVersion: 1,
        metadata: JSON.stringify({ v: 1 }), ownerMetadata: sealRetired(forked) }));
      f.home.state.messages.set('fork', [{ seq: 1, createdAt: 2, messageRole: 'user', content: { t: 'plain', v: message('in the fork') } }]);
      const read = async (credentials: typeof f.credentials) => {
        const { result, historyReads } = await f.counted(() => getSessionTranscript({ credentials, idOrPrefix: 'fork',
          includeInheritedHistory: true, includeRaw: true }));
        if (!(result as { ok?: boolean }).ok) throw new Error(`Expected a transcript: ${JSON.stringify(result)}`);
        const { ok, items, diagnostics } = result as Extract<Awaited<ReturnType<typeof getSessionTranscript>>, { ok: true; diagnostics: unknown }>;
        return { ok, texts: (items as readonly { raw?: { content?: { text?: string } } }[]).map(item => item.raw?.content?.text),
          incomplete: diagnostics.inheritedHistoryIncomplete, historyReads };
      };
      const whole = { ok: true, texts: ['in the parent', 'in the fork'], incomplete: undefined };
      const encrypted = await read(f.credentials);
      expect(encrypted).toMatchObject(whole);
      expect(encrypted.historyReads).toBeGreaterThan(0);

      // The Account then moved to unencrypted, which rewrites its owner details but no Session key. It kept its keys here:
      // older content still opens, for reading only.
      for (const [id, metadata] of [['parent', place], ['fork', forked]] as const) {
        f.home.state.sessions.set(id, { ...f.home.state.sessions.get(id)!, ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1(ownerDetails(metadata)) });
      }
      expect(await writeAccountE2eeCustodyForServerId(configuration.activeServerId, token, 'historical')).toBe(true);
      f.home.state.mode = 'plain';
      const kept = (await readStoredCredentialsForServerId(configuration.activeServerId))!;
      expect(await read(kept)).toMatchObject(whole);
      expect(await f.counted(() => f.resolve('app-started', f.appStarted.dataEncryptionKey!, 'read', kept))).toMatchObject({
        result: { ok: true, ctx: { encryptionKey: f.appStarted.dataKey } }, historyReads: 1 });
      expect(await f.counted(() => f.resolve('current', f.current.dataEncryptionKey!, 'read', kept))).toMatchObject({
        result: { ok: true, ctx: { encryptionKey: f.current.dataKey } }, historyReads: 0 });
    });
  });

  it('resolves and reads a shared Session in the signed-in terminal after recovery-key replacement', async () => {
    await withTempDir('rotated-shared-transcript-', async dir => {
      const f = await pairedTerminal(dir);
      const { configuration } = await import('@/configuration');
      const { createCliActionExecutorFromCredentials } = await import('@/session/actions/createCliActionExecutorFromCredentials');
      const { createActionSettingsProvider } = await import('@/settings/actionsSettingsProvider');
      const { accountSettingsParse } = await import('@happier-dev/protocol/account/settings/accountSettings');
      const sessionId = '98bda4ef-7021-44b1-81d4-c5e042fd26c4';
      const message = { role: 'user', content: { type: 'text', text: 'Before replacement' } };
      f.home.state.sessions.set(sessionId, createCurrentSessionProjectionRecordFixture({
        ...createSessionNotificationContextFixture(sessionId), ...f.sharedRow(sessionId, f.machineStarted),
        encryptionMode: 'e2ee', share: { accessLevel: 'view', canApprovePermissions: false },
        effectiveAccess: { v: 1, level: 'view', sources: [],
          capabilities: projectSessionAccessCapabilitiesV1({ owner: false, grants: [{ accessLevel: 'view', canApprovePermissions: false }] }) },
      }));
      f.home.state.messages.set(sessionId, [{ seq: 1, createdAt: 1, messageRole: 'user', content: { t: 'encrypted',
        c: encodeBase64(encrypt(f.machineStarted.dataKey!, 'dataKey', message)) } }]);
      const executor = createCliActionExecutorFromCredentials({
        credentials: f.credentials, serverId: configuration.activeServerId, serverApiUrl: f.home.origin,
        externalActionClient: true, serverIdentityId: homeId,
        actionsSettingsProvider: createActionSettingsProvider({ accountSettings: accountSettingsParse({}) }),
      });

      expect(await executor.resolveSessionTarget(sessionId)).toEqual({ ok: true, sessionId });
      await expect(executor.execute('session.transcript.get', { sessionId, includeRaw: true },
        { surface: 'cli', authority: 'present_user', defaultSessionId: sessionId,
          presentUserConfirmation: { actionId: 'session.transcript.get' } })).resolves.toMatchObject({
        ok: true, result: { items: [{ raw: message }] },
      });
      expect(f.home.state.sessionKeyRefreshes).toEqual([]);
    });
  });

  it('opens an earlier Automation of an encrypted Session for review, once the Account stopped encrypting', async () => {
    await withTempDir('rotated-session-automation-', async dir => {
      // The 0.2 writer sealed this template to a recovery key of 32 times 7.
      const f = await pairedTerminal(dir, 7);
      const { writeAccountE2eeCustodyForServerId, readStoredCredentialsForServerId } = await import('@/persistence');
      const { configuration } = await import('@/configuration');
      expect(await writeAccountE2eeCustodyForServerId(configuration.activeServerId, token, 'historical')).toBe(true);
      f.home.state.mode = 'plain';
      const credentials = (await readStoredCredentialsForServerId(configuration.activeServerId))!;
      const { resolveAutomationTemplateRetainedSession } = await import('@/daemon/automation/automationRetainedSession');
      const review = async (key: typeof f.appStarted, signIn = credentials) => {
        f.home.state.sessions.set('session-old', createCurrentSessionProjectionRecordFixture({
          ...createSessionNotificationContextFixture('session-old'), ...f.sharedRow('session-old', key), encryptionMode: 'e2ee' }));
        const row = { id: 'earlier', name: 'Release review', description: null, enabled: false, targetType: 'existingSession' as const,
          existingSessionId: null, templateVersion: 1, templateCiphertext: AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED,
          workflowDefinitionId: null, scopeSessionId: null, lastRunAt: null, createdAt: 1, updatedAt: 1,
          assignments: [{ machineId: 'machine-1', enabled: true, priority: 0, updatedAt: 1 }],
          triggers: [{ id: AutomationTriggerIdSchema.parse('schedule'), kind: 'schedule' as const, enabled: true, revision: 1,
            schedule: { kind: 'interval' as const, everyMs: 60_000, scheduleExpr: null, timezone: null },
            createdAt: 1, updatedAt: 1, nextRunAt: 2, triggerDefinitionEnvelope: null }] };
        const unused = async () => { throw new Error('A review only reads'); };
        const host = createAccountWorkflowTriggerActions({ randomBytes: getRandomBytes, newId: () => 'unused', resolveWorkflow: unused,
          resolveEncryption: async () => ({ kind: 'available', witness: { mode: 'plain', version: 1, contentKeyFingerprint: null } }),
          resolveRetainedSession: sessionId => resolveAutomationTemplateRetainedSession({ credentials: signIn, sessionId }),
          resolveSession: async () => ({ project: { machineId: 'machine-1', directory: '/repo' }, nativeGoalOwner: null,
            executionSelection: { agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } } }),
          automations: { get: async () => row, list: async () => ({ automations: [row], nextCursor: null }),
            listDetails: async () => ({ automations: [row], nextCursor: null }), create: unused, delete: unused, reconcile: unused } });
        const { result, historyReads } = await f.counted(() => host.list({ automationId: row.id, review: true },
          { authority: 'present_user', actionCaller: { kind: 'host' } }));
        return { ...(result as { thrown?: unknown }), set: (result as Partial<Awaited<ReturnType<typeof host.list>>>).sets?.[0], historyReads };
      };
      expect(await review(f.appStarted)).toMatchObject({ set: { health: 'available', project: { directory: '/repo' } }, historyReads: 1 });
      expect(await review(f.machineStarted)).toMatchObject({ set: { health: 'available' }, historyReads: 1 });
      // Pairing may finish without the original key; one history request then opens the Session key and the template.
      if (credentials.encryption?.type !== 'rotatedContent') throw new Error('Expected the re-paired credential');
      const { legacyContentKey: _original, ...encryption } = credentials.encryption;
      expect(await review(f.appStarted, { ...credentials, encryption })).toMatchObject({ set: { health: 'available' }, historyReads: 1 });
      expect(f.home.state.sessionKeyRefreshes).toEqual([]);
    });
  });

  it('keeps who made a Session key when it reseals the key', async () => {
    await withTempDir('rotated-session-authorship-', async dir => {
      const f = await pairedTerminal(dir);
      const { openSessionForRead } = await import('@/session/transport/encryption/sessionEncryptionContext');
      const reseal = async (id: string, key: typeof f.appStarted) => {
        const written = await f.resolve(id, key.dataEncryptionKey!, undefined, {}, f.sharedRow(id, key));
        if (!written.ok) throw new Error('Expected the Session key to reseal');
        expect(written.rawSession.dataEncryptionKey).not.toBe(key.dataEncryptionKey);
        return await openSessionForRead({ credentials: f.credentials, accountEncryptionMode: 'e2ee', rawSession: written.rawSession });
      };
      expect(await reseal('app-started', f.appStarted)).toMatchObject({ keyCustody: 'current', keyAuthorship: 'account' });
      const sealedToTheAccount = await reseal('machine-started', f.machineStarted);
      expect(sealedToTheAccount.keyCustody).toBe('current');
      expect(sealedToTheAccount.keyAuthorship).toBeUndefined();
    });
  });

  it('reseals its own Session key once before a write, then writes on current custody', async () => {
    await withTempDir('rotated-session-write-', async dir => {
      const f = await pairedTerminal(dir);
      for (const [id, retained] of [['app-started', f.appStarted], ['machine-started', f.machineStarted]] as const) {
        const row = f.sharedRow(id, retained);
        const { result, historyReads } = await f.counted(() => f.resolve(id, retained.dataEncryptionKey!, undefined, {}, row));
        expect(result, id).toMatchObject({ ok: true });
        expect(historyReads, id).toBe(1);
        const refresh = f.home.state.sessionKeyRefreshes.at(-1);
        expect(refresh, id).toMatchObject({ sessionId: id, expectedOwnerDataEncryptionKey: retained.dataEncryptionKey,
          entries: [{ recipientAccountId: accountId, recipientContentPublicKeyFingerprint: expect.any(String) }] });
        const refreshed = refresh!.entries[0]!.encryptedDataKey;
        expect(readEncryptedDataKeyEnvelopeV1Base64Tag(refreshed), id)
          .toBe(id === 'app-started' ? ENCRYPTED_DATA_KEY_SELF_TAG : ENCRYPTED_DATA_KEY_OTHER_TAG);
        // The served row carries the new copy on, and the next write needs neither history nor another refresh.
        expect(result, id).toMatchObject({ rawSession: { dataEncryptionKey: refreshed } });
        expect(await f.counted(() => f.resolve(id, refreshed, undefined, {}, { ...row, dataEncryptionKey: refreshed })), id).toMatchObject({
          result: { ok: true, ctx: { encryptionKey: retained.dataKey } }, historyReads: 0 });
      }
      expect(f.home.state.sessionKeyRefreshes).toHaveLength(2);

      // Sharing seals this key to someone else, so it refreshes the owner's copy through the same step.
      const row = f.sharedRow('to-share', f.appStarted);
      await expect(f.openForReseal(row)).resolves.toMatchObject({ dataKey: f.appStarted.dataKey });
      expect(f.home.state.sessionKeyRefreshes.at(-1)).toMatchObject({ sessionId: 'to-share',
        expectedOwnerDataEncryptionKey: f.appStarted.dataEncryptionKey });
      await expect(f.openForReseal({ ...row, effectiveAccess: { level: 'admin' } })).resolves.toBeNull();
      expect(f.home.state.sessionKeyRefreshes).toHaveLength(3);

      // A Session from before layout 1 is proven by the folder and computer its metadata names.
      const released = { ...f.sharedRow('released', f.appStarted, { path: '/work', host: 'computer' }), metadataLayoutVersion: 0 };
      await expect(f.resolve('released', f.appStarted.dataEncryptionKey!, undefined, {}, released)).resolves.toMatchObject({
        ok: true, ctx: { encryptionKey: f.appStarted.dataKey } });
      expect(f.home.state.sessionKeyRefreshes).toHaveLength(4);

    });
  });

  it.each([
    ['recipient', { name: 'AccountEncryptionCurrentnessUnavailableError' }],
    ['copy', { code: 'ECONNABORTED' }],
  ] as const)('gives up on a Home that never answers the reseal of an own Session key (%s)', async (request, refusal) => {
    await withTempDir('rotated-session-unanswered-', async dir => {
      const f = await pairedTerminal(dir);
      env.patch({ HAPPIER_CONNECTED_SERVICES_API_TIMEOUT_MS: '1000' });
      f.home.state.unansweredReseal = request;
      await expect(f.resolve('unanswered', f.appStarted.dataEncryptionKey!, undefined, {}, f.sharedRow('unanswered', f.appStarted)))
        .rejects.toMatchObject(refusal);
    });
  });

  it('seals its own retired owner metadata again before a write, so the Session still names its computer', async () => {
    await withTempDir('rotated-session-owner-', async dir => {
      const f = await pairedTerminal(dir);
      const { hasRetiredSessionOwnerMetadata, tryDecryptSessionOwnerMetadataView } = await import('@/session/transport/encryption/sessionEncryptionContext');
      const readOwner = (rawSession: object) => tryDecryptSessionOwnerMetadataView({ credentials: f.credentials,
        accountEncryptionMode: 'e2ee', rawSession });
      const created = createSessionOwnerMetadataV1({ metadata: { path: '/work', host: 'computer', machineId: 'machine-1' } });
      if (!created.ok) throw new Error('Expected owner metadata');
      const sealRetired = (ownerMetadata: typeof created.ownerMetadata) => sealSessionOwnerMetadataEnvelopeV1({ ownerMetadata,
        randomBytes: getRandomBytes, material: { type: 'contentRoot', contentRoot: deriveAccountContentRootV2(f.account.original) },
        writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: 1 }) });
      const row = (id: string) => ({ ...f.sharedRow(id, f.current), metadataVersion: 3, agentState: null, agentStateVersion: 2,
        ownerMetadata: sealRetired(created.ownerMetadata) });
      const send = (served: ReturnType<typeof row>, signIn: Partial<typeof f.credentials> = {}) => {
        f.home.state.sessions.set(served.id, createSessionRecordFixture({ ...served, encryptionMode: 'e2ee' }));
        return f.counted(() => f.resolve(served.id, served.dataEncryptionKey, undefined, signIn, served));
      };

      const retired = row('own');
      expect(readOwner(retired)).toBeNull();
      const { result, historyReads } = await send(retired);
      expect(historyReads).toBe(1);
      const { rawSession } = result as { rawSession: object };
      expect(readOwner(rawSession)).toMatchObject({ machineId: 'machine-1', path: '/work' });
      const stored = f.home.state.sessions.get('own')!;
      expect(rawSession).toMatchObject({ ownerMetadata: stored.ownerMetadata, metadataVersion: 4, agentStateVersion: 2 });
      expect(hasRetiredSessionOwnerMetadata({ credentials: f.credentials, accountEncryptionMode: 'e2ee', rawSession: stored })).toBe(false);

      // The next write needs no history, and a person's shared-in Session is never sealed by its reader.
      expect(await f.counted(() => f.resolve('own', retired.dataEncryptionKey, undefined, {}, rawSession))).toMatchObject({
        result: { ok: true }, historyReads: 0 });
      const guest = { ...row('guest'), effectiveAccess: { level: 'admin' } };
      expect(await send(guest)).toMatchObject({ result: { ok: true, rawSession: { ownerMetadata: guest.ownerMetadata } }, historyReads: 0 });

      // The App's request to this computer is bound to its Home and does the same; a Session's own process never reads the history.
      const home = { serverId: homeId, serverHttpBaseUrl: f.home.origin };
      const fromApp = await send(row('from-app'), { requesterSessionCredentialScope: home });
      expect(fromApp.historyReads).toBe(1);
      expect(readOwner((fromApp.result as { rawSession: object }).rawSession)).toMatchObject({ machineId: 'machine-1' });
      const fromProcess = row('from-process');
      expect(await send(fromProcess, { requesterSessionCredentialScope: { ...home, requesterSession: { sessionId: 'from-process',
        attribution: { accountId, serverId: homeId, machineId: 'machine-1', installationId: 'installation-1' } } } }))
        .toMatchObject({ result: { ok: true, rawSession: { ownerMetadata: fromProcess.ownerMetadata } }, historyReads: 0 });

      // Another client changed the Session first: its content comes back with its versions, so the next write keeps it.
      const raced = row('raced');
      f.home.state.onHistoryRead = () => {
        f.home.state.onHistoryRead = undefined;
        f.home.state.sessions.set('raced', createCurrentSessionProjectionRecordFixture({ ...createSessionNotificationContextFixture('raced'), ...raced, encryptionMode: 'e2ee', metadataVersion: 5,
          metadata: f.sharedRow('raced', f.current, { v: 1, agentPresentation: { agentId: 'codex' } }).metadata, agentState: null, agentStateVersion: 3 }));
      };
      const { result: afterRace } = await send(raced);
      const theirs = f.home.state.sessions.get('raced')!;
      expect(theirs.metadata).not.toBe(raced.metadata);
      expect(afterRace).toMatchObject({ rawSession: { metadata: theirs.metadata, metadataVersion: 6, agentStateVersion: 3 } });

      // Details that name another Session stay as they are.
      const moved = { ...row('moved'), ownerMetadata: sealRetired({ ...created.ownerMetadata, sessionId: 'somewhere-else' }) };
      expect(await send(moved)).toMatchObject({ result: { ok: true, rawSession: { ownerMetadata: moved.ownerMetadata, metadataVersion: 3 } } });

      // A message waiting for a stopped Session starts it on the computer its details name.
      const { activatePendingInactiveSession } = await import('@/daemon/sessions/activatePendingInactiveSession');
      const { readOrCreateInstallationIdentity } = await import('@/daemon/identity/store');
      const { resolveAccountProofKeys } = await import('@/auth/accountProofKeys');
      const shared = { v: 1 as const, agentPresentation: { agentId: 'codex' } };
      const ownerView = { v: 1 as const, workspace: { machineId: 'machine-1', path: '/work', flavor: 'codex' }, nativeSession: { codexSessionId: 'vendor-1',
        runtimeDescriptorV1: { v: 1 as const, agentId: 'codex', agent: { backendMode: 'appServer', providerSessionId: 'vendor-1' } } } };
      const admittedTarget = { homeId, accountId, sessionId: 'waiting', machineId: 'machine-1',
        installationId: (await readOrCreateInstallationIdentity()).installationId };
      // The computer made this Session key, so the message carries the sender's Account proof.
      const message = withPendingSessionWakeProofV1({ role: 'user', content: { type: 'text', text: 'Continue.' }, meta: {} }, buildPendingSessionWakeBindingV1({
        target: admittedTarget, localId: 'message-1',
        launch: projectSessionWakeLaunchFromMetadata(projectSessionOwnerCompatibilityViewV1({ sharedMetadata: shared, ownerMetadata: ownerView })),
        sessionKey: f.machineStarted.dataKey!,
      }), resolveAccountProofKeys(f.credentials));
      f.home.state.pending.set('waiting', [{ localId: 'message-1', messageRole: 'user', status: 'queued',
        content: { t: 'encrypted', c: encodeBase64(encrypt(f.machineStarted.dataKey!, 'dataKey', message)) } }]);
      f.home.state.sessions.set('waiting', { ...createCurrentSessionProjectionRecordFixture({ ...createSessionNotificationContextFixture('waiting'), ...row('waiting'), ...f.sharedRow('waiting', f.machineStarted, shared),
        ownerMetadata: sealRetired(ownerView), encryptionMode: 'e2ee', pendingCount: 1, pendingVersion: 1 }),
        pendingActivationAuthorization: { requestId: 'message-1', requestedAt: 1, status: 'waiting', admittedTarget } });
      const spawnSessionForInternalResume = vi.fn(async () => ({ type: 'success' as const, sessionId: 'waiting' }));
      await expect(activatePendingInactiveSession({ credentials: f.credentials, machineId: 'machine-1', sessionId: 'waiting',
        requestId: 'message-1', pendingVersion: 1, spawnSessionForInternalResume,
        resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: homeId, machineId: 'machine-1' }) })).resolves.toEqual({ status: 'activated' });
      expect(spawnSessionForInternalResume).toHaveBeenCalledWith(expect.objectContaining({ machineId: 'machine-1', directory: '/work' }), expect.anything());

      // A Home that can't answer the history doesn't stop a write that only needs the Session key.
      f.home.state.historyStatus = 503;
      expect(await send(row('later'))).toMatchObject({ result: { ok: true, ctx: { encryptionKey: f.current.dataKey } }, historyReads: 1 });
    });
  });
});
