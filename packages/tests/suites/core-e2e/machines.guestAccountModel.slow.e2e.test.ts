import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { CLI_BINARY_TARGETS, execOrThrow, resolveCurrentBinaryTarget, resolvePnpmCommand,
  stageCliProxyApiManagedRuntime } from '@happier-dev/cli-common/componentArtifacts';
import { installBundledPluginUiDeclarationsForTests, installPersonFirstUseAnswerBoundary } from '@happier-tests/ui-action-client';
import { ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1, AccountEncryptionCurrentnessResponseSchema } from '@happier-dev/protocol/account/encryptionMode';
import { projectQualifiedConnectedAccountCredentialPlaintextV1 } from '@happier-dev/protocol/connect/legacyConnectedServiceCompatibility';
import { sealQualifiedConnectedAccountContentEnvelope } from '@happier-dev/protocol/connect/qualifiedConnectedAccountContentEnvelope';
import { QualifiedConnectedAccountCredentialMutationV4Schema } from '@happier-dev/protocol/connect/qualifiedConnectedAccountCredentialMutationV4';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contributionIdentity';
import { PluginManifestV2LoadSchema } from '@happier-dev/protocol/plugins/manifest';
import { DaemonProviderModelProjectionResponseV1Schema } from '@happier-dev/protocol/rpc/providers';
import { DEFAULT_SESSION_SPAWN_OPERATION_TIMEOUT_MS } from '@happier-dev/protocol/sessions/creation/sessionSpawnBudget';
import { SessionSpawnNewActionResultV1Schema, type SessionSpawnNewActionResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { readIndexedBundledDeclarationManifest } from '../../../../apps/cli/src/plugins/projection/registry/builtIn/declarationAssetFormat.mjs';
import { projectBundledPluginUiDeclaration } from '../../../../apps/cli/scripts/build-owned/bundledPlugins/uiDeclarations.mjs';
import { resolveCliAccountScopedCryptoMaterial } from '../../../../apps/cli/src/auth/accountScopedCryptoMaterial';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { enrollAtAppSignIn } from '../../src/testkit/enrollAtAppSignIn';
import { writeFakeCodexAppServerScript } from '../../src/testkit/codexAppServerRemoteHarness';
import { createIsolatedFakeClaudeControlShim, FAKE_CLAUDE_OBSERVATION_TIMEOUT_MS, waitForFakeClaudeInvocation, waitForFakeClaudeUserText } from '../../src/testkit/fakeClaude';
import { createTempDirHandle } from '../../src/testkit/fs/tempDir';
import { fetchJson } from '../../src/testkit/http';
import { joinSessionStart } from '../../src/testkit/joinSessionStart';
import { repoRootDir } from '../../src/testkit/paths';
import { createRunDirs } from '../../src/testkit/runDir';
import { startTeamSetupFFixture } from '../../src/testkit/teamSetupF';
import { waitFor } from '../../src/testkit/timing';

const AGENT = { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } as const;
const AGENT_TARGET_KEY = `agent:${AGENT.identity.pluginId}/${AGENT.identity.localId}`;
const SERVICE = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

it('starts an encrypted guest\'s Session on a shared computer with a model of their own AI account', async () => {
  // The shared computer serves the picked model through the packaged gateway; a source checkout builds it first.
  await stageCliProxyApiManagedRuntime({ repoRoot: repoRootDir(), payloadDir: join(repoRootDir(), 'apps', 'cli'),
    target: resolveCurrentBinaryTarget({ availableTargets: CLI_BINARY_TARGETS }), pnpm: resolvePnpmCommand(), runCommand: execOrThrow });
  const testDir = createRunDirs({ runLabel: 'core' }).testDir(`guest-account-model-${randomUUID()}`);
  const workspace = await createTempDirHandle({ prefix: 'guest-account-model-' });
  onTestFinished(() => workspace.cleanup());
  const fixture = await startTeamSetupFFixture({ testDir, dbProvider: 'sqlite', serverEnv: { HAPPIER_FEATURE_PROVIDERS__ENABLED: '1' } });
  onTestFinished(() => fixture.stop());
  const vendor = await createIsolatedFakeClaudeControlShim({ testDir, logFullStdin: true,
    captureEnvironmentKeys: ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY'] });
  type Person = Awaited<ReturnType<typeof fixture.createAccount>>;
  const settle = async (pending: ReturnType<Person['executeAsPerson']>, label: string) => {
    const settled = await pending;
    if (!settled.ok) throw new Error(`${label} refused: ${JSON.stringify(settled)}`);
    return settled.result;
  };
  const accountIdOf = (person: Person) => {
    const accountId = readAccountIdFromToken(person.credentials.token);
    if (!accountId) throw new Error('Fixture credential omitted its Account');
    return accountId;
  };
  const owner = await fixture.createAccount('owner');
  const guest = await fixture.createAccount('guest', { encryption: 'predecessor' });
  await enrollAtAppSignIn(fixture.server.baseUrl, guest);
  onTestFinished(installPersonFirstUseAnswerBoundary());
  // The app ships this declaration; it says what of the account may be lent.
  const manifest = PluginManifestV2LoadSchema.parse(readIndexedBundledDeclarationManifest(resolve(repoRootDir(),
    'apps/cli/assets/bundled-plugin-manifests/codex.json')));
  onTestFinished(installBundledPluginUiDeclarationsForTests([await projectBundledPluginUiDeclaration({
    packageName: '@happier-dev/plugins-codex', packageVersion: manifest.version, manifest, artifactGraphs: [] })]));
  await fixture.claimHomeOwner(owner);
  const team = TeamSummaryV1Schema.parse(await settle(owner.executeAsPerson('teams.create', { v: 1, name: 'Shared computer',
    initialOwnerAccountId: accountIdOf(owner), requestKey: randomUUID() }), 'Team creation'));
  await settle(owner.executeAsPerson('teams.members.add', { v: 1, teamId: team.id, accountId: accountIdOf(guest), role: 'member',
    historyAccess: 'all_existing' }), 'Team join');
  const machine = await fixture.enrollDaemon(owner, { workspaceDir: workspace.path, env: { HAPPIER_CLAUDE_PATH: vendor.executablePath } });
  await settle(owner.executeAsPerson('machines.access.grant.set', { ...machine.target,
    principal: { kind: 'account', accountId: accountIdOf(guest) }, level: 'view', accessClass: 'full' }), 'Full share');
  await settle(owner.executeAsPerson('machines.access.prepareKeys', machine.target), 'Machine key delivery');

  // The guest's own computer lists the models of their account; nothing starts there. A stand-in answers for the AI service.
  const codex = await writeFakeCodexAppServerScript({ dir: testDir, requestLogPath: join(testDir, 'codex-requests.jsonl') });
  const own = await fixture.enrollDaemon(guest, { env: { HAPPIER_CLAUDE_PATH: vendor.executablePath,
    HAPPIER_CODEX_PATH: codex, HAPPIER_CODEX_APP_SERVER_BIN: codex } });

  // Each person has an account at the same AI service, so a mix-up shows.
  const saveAccount = async (person: Person, displayName: string) => {
    const headers = { Authorization: `Bearer ${person.credentials.token}` };
    const { mode, accountScopedWriteV2At } = AccountEncryptionCurrentnessResponseSchema.parse((await fetchJson<unknown>(
      new URL(ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1, fixture.server.baseUrl).href, { headers })).data);
    const material = resolveCliAccountScopedCryptoMaterial(person.credentials);
    if (mode !== 'e2ee' || !material) throw new Error('This journey needs an encrypted Account');
    const key = `access-${randomUUID()}`;
    const ref = { service: SERVICE, accountId: randomUUID() };
    const metadata = { displayName, providerIdentity: { accountId: ref.accountId } };
    const saved = await fetchJson<unknown>(`${fixture.server.baseUrl}/v4/connect/qualified/credential`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(QualifiedConnectedAccountCredentialMutationV4Schema.parse({ ref, authenticationModeId: 'oauth',
        content: sealQualifiedConnectedAccountContentEnvelope({ writePolicy: admitAccountWritePolicy({ mode, accountScopedWriteV2At: accountScopedWriteV2At ?? null }),
          kind: 'credential', accountMode: mode, material, randomBytes, payload: projectQualifiedConnectedAccountCredentialPlaintextV1({ ref,
            authenticationModeId: 'oauth', payload: { v: 1, values: { accessToken: key, refreshToken: `refresh-${randomUUID()}`,
              idToken: `id-${randomUUID()}`, expiresAtMs: String(Date.now() + 86_400_000), providerAccountId: ref.accountId } }, metadata, now: Date.now() }) }),
        metadata, expectedCredentialRevision: null })) });
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    return { ref, key };
  };
  const guestAccount = await saveAccount(guest, 'Guest Codex');
  const ownerAccount = await saveAccount(owner, 'Owner Codex');

  const connectedServices = { v: 2, bindingsByServiceId: { [buildQualifiedPluginContributionKey(SERVICE)]: {
    source: 'connected', selection: 'profile', profileId: guestAccount.ref.accountId } } };
  await guest.withPersonActionClient(async execute => {
    // What the picker asks when it is opened for the shared computer.
    const projection = DaemonProviderModelProjectionResponseV1Schema.parse(await settle(execute('providers.models.projection', {
      machineId: own.target.machineId, agentTargetKey: AGENT_TARGET_KEY, mode: 'picker', connectedServices }), 'Model list'));
    if (projection.status !== 'success') throw new Error(`Model list returned ${JSON.stringify(projection.error)}`);
    const picked = projection.groups.flatMap(group => group.rows).find(row => 'source' in row.ref && row.ref.source === 'connected_account');
    if (!picked) throw new Error(`No model of the guest's account is offered: ${JSON.stringify(projection).slice(0, 2_000)}`);

    // A start whose answer got lost is sent again under the same key, as the App does.
    const creationKey = randomUUID();
    const start = async () => SessionSpawnNewActionResultV1Schema.parse(await settle(joinSessionStart({ executeAsPerson: execute }, machine.target.serverId,
      await execute('session.spawn_new', { creationKey, executionTarget: machine.target, directory: { kind: 'path', path: machine.workspaceDir },
        agentTarget: AGENT, permissionMode: 'read-only', approvalProfileId: null,
        modelSelection: { v: 2, updatedAt: Date.now(), ref: picked.ref },
        connectedServices,
        terminal: { mode: 'plain' } })), 'Start'));
    let started: SessionSpawnNewActionResultV1 = await start();
    if (started.type === 'pending' && started.outcome === 'unknown') await waitFor(async () => {
      started = await start();
      return started.type !== 'pending';
    }, { timeoutMs: DEFAULT_SESSION_SPAWN_OPERATION_TIMEOUT_MS, failFast: true, context: 'Start settles under its key' });
    if (started.type !== 'success') throw new Error(`Start returned ${JSON.stringify(started)}`);
    expect(await settle(execute('session.message.send', { sessionId: started.sessionId, message: 'Message with my own AI account', reply: 'none' }), 'Message'))
      .toMatchObject({ status: 'accepted' });
    await waitForFakeClaudeUserText(vendor.logPath, text => text.includes('Message with my own AI account'), { timeoutMs: FAKE_CLAUDE_OBSERVATION_TIMEOUT_MS });
    const invocation = await waitForFakeClaudeInvocation(vendor.logPath, candidate => candidate.mode === 'sdk');
    expect(invocation.argv).toContain(picked.ref.modelId);
    // The Agent talks to the gateway on that computer; neither person's key reaches the Agent.
    for (const { key } of [guestAccount, ownerAccount]) expect(JSON.stringify(invocation)).not.toContain(sha256(key));
    await settle(execute('session.stop', { sessionId: started.sessionId }), 'Stop');
  });
});
