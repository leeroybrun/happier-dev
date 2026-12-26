import { randomUUID } from 'node:crypto';
import { BUNDLED_AGENT_CONTRIBUTION_IDENTITIES } from '@happier-dev/agents/agent-ids';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { delimiter, join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/account/settings/personalSavedSecretActionsV1';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { ProviderConnectionIdSchema, normalizeCustomProviderTemplateV1 } from '@happier-dev/protocol/providers';
import { projectApplicationEndpoint } from '@happier-dev/protocol/providers/catalog/brokerApplicationProjectionV1';
import { sessionModelSelectionV2TeamBindingIntent, type SessionModelSelectionV2 } from '@happier-dev/protocol/providers/selection/v2';
import { DaemonProviderConnectionsDescribeResponseV1Schema } from '@happier-dev/protocol/rpc/providers';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { TeamCredentialResourceEntitledPageV1Schema, TeamCredentialResourceSummaryV1Schema } from '@happier-dev/protocol/teams/credentials/resourceV1';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { presentUiProviderSpawnFailure } from '@happier-tests/ui-provider-failure-presentation';
import { readCurrentContributionRegistry } from '../../../../apps/cli/src/agent/catalog/snapshot';
import { startProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { writeOpenCodeResponsesBoundary } from '../../src/testkit/openCodeNativeBoundary';
import { startDatabaseWorkbenchPostgres } from '../../src/testkit/process/databaseWorkbenchPostgres';
import { createRunDirs } from '../../src/testkit/runDir';
import { readDecryptedSessionMetadataV2 } from '../../src/testkit/sessionHandoffMetadata';
import { fetchAccountId } from '../../src/testkit/socialFriends';
import { waitFor } from '../../src/testkit/timing';

const run = createRunDirs({ runLabel: 'providers-team-direct' });
type Account = Awaited<ReturnType<Awaited<ReturnType<typeof startProjectDaemonFixture>>['createAccount']>>;

async function action(account: Account, actionId: ActionId, input: unknown) {
  const result = await account.execute(actionId, input, { presentUserConfirmation: { actionId } });
  if (!result.ok) throw new Error(`${actionId} refused: ${result.errorCode}`);
  return result.result;
}

it('launches the exact qualified Direct offer and presents incompatibility for a different source', async () => {
  const testDir = run.testDir('direct');
  const agentTarget = { kind: 'agent', identity: BUNDLED_AGENT_CONTRIBUTION_IDENTITIES.opencode } as const;
  const agentTargetKey = buildBackendTargetKeyV2(agentTarget);
  const deliveryMode = 'direct';
  const modelId = 'gpt-5.4';
  const providerKey = 'synthetic-team-provider-key';
  const upstream = createServer((request, response) => {
    if (request.headers.authorization !== `Bearer ${providerKey}`) {
      response.writeHead(401).end();
      return;
    }
    if (request.url === '/v1/models') {
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: modelId }] }));
      return;
    }
    response.writeHead(404).end();
  });
  upstream.listen(0, '127.0.0.1');
  onTestFinished(() => new Promise<void>((resolve, reject) => upstream.close(error => error ? reject(error) : resolve())));
  await once(upstream, 'listening');
  const address = upstream.address();
  if (address === null || typeof address === 'string') throw new Error('Missing fixture upstream port');

  const postgres = await startDatabaseWorkbenchPostgres({ preloadStatistics: false });
  onTestFinished(() => postgres.stop());
  const fixture = await startProjectDaemonFixture({ testDir, dbProvider: 'postgres',
    personActionSurface: 'coreAction', serverEnv: {
      DATABASE_URL: postgres.homeDatabaseUrl, HAPPIER_FEATURE_PROVIDERS__ENABLED: '1',
      HAPPIER_FEATURE_TEAMS__ENABLED: '1', HAPPIER_FEATURE_TEAMS_CREDENTIAL_RESOURCES__ENABLED: '1',
    } });
  onTestFinished(() => fixture.stop());
  const owner = await fixture.createAccount('provider-custodian');
  const member = await fixture.createAccount('provider-requester');
  const { baseUrl } = fixture.server;
  const [ownerId, memberId] = await Promise.all([owner, member].map(account => fetchAccountId(baseUrl, account.auth.token)));
  expect(memberId).not.toBe(ownerId);
  expect((await fixture.claimHomeOwner(owner)).result.status).toBe('claimed');
  const team = TeamSummaryV1Schema.parse(await action(owner, 'teams.create', {
    v: 1, name: 'Team Provider fixture', initialOwnerAccountId: ownerId, requestKey: randomUUID(),
  }));
  await action(owner, 'teams.members.add', { v: 1, teamId: team.id, accountId: memberId,
    role: 'member', historyAccess: 'all_existing' });

  await writeOpenCodeResponsesBoundary(testDir);
  const native = { env: { HAPPIER_OPENCODE_BACKEND_MODE: 'server', PATH: testDir + delimiter + (process.env.PATH ?? '') } };
  const primary = await fixture.enrollDaemon(owner, native);
  const worker = await fixture.enrollDaemon(member, native);

  const { secretId } = PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1['secrets.create'].parse(await action(owner, 'secrets.create', {
    name: 'Synthetic Team Provider credential', kind: 'apiKey', value: providerKey,
  }));
  async function configureProvider(actionId: ActionId, input: unknown) {
    const result = await owner.executeReviewed(actionId, input, { presentUserConfirmation: { actionId } });
    if (!result.ok) throw new Error(`Custodian ${actionId} refused: ${result.errorCode}`);
    expect(result.result, `${actionId} must settle before sharing`).toMatchObject({ status: 'success' });
  }
  const connectionId = ProviderConnectionIdSchema.parse('pc_team_broker_journey');
  const upstreamUrl = `http://127.0.0.1:${address.port}/v1`;
  async function describe(id: typeof connectionId) {
    const result = DaemonProviderConnectionsDescribeResponseV1Schema.parse(await action(owner, 'providers.connections.describe', {
      connectionId: id, machineId: primary.target.machineId,
    }));
    if (result.status !== 'success') throw new Error(`Custodian Provider source refused: ${result.error.code}`);
    const connection = result.connections.find(connection => connection.connectionId === id);
    if (!connection) throw new Error('Missing custodian Provider connection');
    return connection;
  }
  async function share(id: typeof connectionId, source: 'contributed' | 'anthropic') {
    if (source === 'contributed') {
      await configureProvider('providers.connections.create_contribution', { action: 'createContribution',
        connectionId: id, machineId: primary.target.machineId, enable: false, contributionKey: 'happier.provider.openai/openai',
        displayName: 'Team OpenAI fixture', savedSecretId: secretId });
      for (const endpointTemplateId of ['openai-chat', 'openai-responses']) {
        await configureProvider('providers.connections.endpoint.set', { action: 'setEndpointOverride',
          connectionId: id, expectedRevision: (await describe(id)).revision, scope: 'account', endpointTemplateId, baseUrl: upstreamUrl });
      }
      await configureProvider('providers.models.manual.add', { action: 'manualAdd', connectionId: id,
        expectedConnectionRevision: (await describe(id)).revision, models: [{ id: modelId }] });
    } else {
      await configureProvider('providers.connections.create_custom', {
        action: 'createCustom', connectionId: id, savedSecretId: secretId, enable: true, machineId: primary.target.machineId,
        template: normalizeCustomProviderTemplateV1({ name: 'Team custom fixture', protocol: 'anthropic',
          baseUrl: upstreamUrl, credentialStyle: 'bearer', catalog: 'manual' }), manualModels: [{ id: modelId }],
      });
    }
    await configureProvider('providers.connections.enabled.set', { action: 'setEnabled', scope: 'machine',
      enabled: true, connectionId: id, machineId: primary.target.machineId });
    const offer = (await describe(id)).teamCredentialSourceOffer;
    if (!offer) throw new Error('Missing custodian Provider offer');
    return TeamCredentialResourceSummaryV1Schema.parse(await action(owner, 'teams.credentials.create', {
      teamId: team.id, resourceId: randomUUID(), displayName: 'Shared Responses fixture',
      source: { v: 1, kind: 'provider_connection', connectionId: id, connectionSecurityFingerprint: offer.connectionSecurityFingerprint,
        credentialSlotId: offer.credentialSlotId },
      deliveryPolicy: { preferredAllowedModes: [deliveryMode] }, brokerPlacement: null, sessionUsePolicy: 'team_context_required',
      requestPolicy: null, allMembersAllowedRoutes: [deliveryMode], groupGrants: [], memberGrants: [], usageLimits: [],
    }));
  }
  const resource = await share(connectionId, 'contributed');
  const spawnOptions = { executionTarget: worker.target, directory: { kind: 'path', path: worker.workspaceDir },
    primaryTeamId: team.id, agentTarget, permissionMode: 'read-only',
    terminal: { mode: 'plain' }, connectedServices: { v: 2, bindingsByServiceId: {} } };
  const selectedTeamRef = { source: 'team_resource', resourceId: resource.id, teamId: team.id,
    expectedResourceRevision: resource.revision, deliveryMode, agentTargetKey, modelId } satisfies Extract<SessionModelSelectionV2['ref'], { source: 'team_resource' }>;
  const selectModel = (ref: Extract<SessionModelSelectionV2['ref'], { source: 'team_resource' }>): SessionModelSelectionV2 =>
    ({ v: 2, updatedAt: Date.now(), ref });
  const registry = readCurrentContributionRegistry();
  const contributedProvider = registry.providersByContributionKey.get('happier.provider.openai/openai');
  const application = contributedProvider && projectApplicationEndpoint({
    agentTargetKey, implementationIdentity: contributedProvider.identity,
    endpointTemplates: contributedProvider.definition.endpointTemplates, protocol: 'openai-chat',
  });
  if (!application) throw new Error('Missing qualified Team Provider application');
  const catalog = async (id: string) => TeamCredentialResourceEntitledPageV1Schema.parse(await action(member,
    'teams.credentials.entitled.list', { teamId: team.id, resourceId: id, executionMachineId: worker.target.machineId, application }));
  let modelSelection: SessionModelSelectionV2 | undefined;
  await waitFor(async () => {
    const offered = (await catalog(resource.id)).resources[0];
    const selected = offered?.providerModels.find(row =>
      row.selection.modelId === modelId && row.selection.deliveryMode === deliveryMode && row.availability === 'available');
    if (!selected) {
      const readiness = offered?.readiness;
      const reason = readiness && 'reason' in readiness ? readiness.reason : undefined;
      const states = offered?.providerModels.map(row => row.availability).join(',') || 'none';
      throw new Error(`Offer unavailable: ${readiness?.kind ?? 'absent'} / ${reason ?? 'none'}, material ${offered?.directMaterialState ?? 'absent'}, model states ${states}`);
    }
    const { kind: _kind, ...offer } = selected.selection;
    expect(selected.application).toEqual(application);
    modelSelection = selectModel({ source: 'team_resource', ...offer });
    return true;
  }, { context: 'Recipient receives the application-qualified offer', timeoutMs: 60_000 });
  if (!modelSelection) throw new Error('Missing selected Team Provider model');
  const started = await member.executeAsPerson('session.spawn_new', {
    ...spawnOptions, modelSelection,
    teamCredentialBindings: [sessionModelSelectionV2TeamBindingIntent(
      modelSelection, { application, executionMachineId: worker.target.machineId },
    )],
  });
  if (!started.ok) {
    const details = SessionSpawnNewActionResultV1Schema.safeParse(started.details);
    const code = details.success && details.data.type === 'error' && 'providerError' in details.data
      ? details.data.providerError?.code : undefined;
    throw new Error(`Team Session launch refused: ${code ?? started.errorCode}`);
  }
  const launched = SessionSpawnNewActionResultV1Schema.parse(started.result);
  if (launched.type !== 'success') throw new Error(`Team Session launch returned ${launched.type}`);
  const { sessionId } = launched;
  const { token, accountMachineKey } = member.auth;
  const crypto = await readDecryptedSessionMetadataV2({ baseUrl, token, sessionId, machineKeys: [accountMachineKey] });
  expect(crypto.metadata.modelSelectionIntentV2).toMatchObject({
    ref: { source: 'team_resource', resourceId: resource.id, deliveryMode: 'direct', modelId },
  });
  const incompatible = await share(ProviderConnectionIdSchema.parse('pc_incompatible_team_direct'), 'anthropic');
  await waitFor(async () => {
    const readiness = (await catalog(incompatible.id)).resources[0]?.readiness;
    return readiness?.kind === 'broker_unavailable' && readiness.reason === 'incompatible';
  }, { context: 'Recipient receives the exact incompatible Direct offer', timeoutMs: 60_000 });
  const incompatibleSelection = selectModel({ ...selectedTeamRef, resourceId: incompatible.id, expectedResourceRevision: incompatible.revision });
  const refusedResult = await member.executeAsPerson('session.spawn_new', { ...spawnOptions,
    modelSelection: incompatibleSelection, teamCredentialBindings: [sessionModelSelectionV2TeamBindingIntent(
      incompatibleSelection, { application, executionMachineId: worker.target.machineId },
    )] });
  expect(refusedResult).toMatchObject({ ok: false });
  if (refusedResult.ok) throw new Error('Incompatible Direct offer launched a Session');
  const failure = SessionSpawnNewActionResultV1Schema.parse(refusedResult.details);
  if (failure.type !== 'error') throw new Error(`Incompatible Direct offer returned ${failure.type}`);
  const launchError = 'launchError' in failure ? failure.launchError : undefined;
  const failureCause = launchError?.failureCause;
  const providerCode = ('providerError' in failure ? failure.providerError?.code : undefined) ?? failureCause?.providerErrorCode
    ?? failureCause?.actionCause?.errorCode ?? launchError?.code;
  const actionCause = failureCause?.actionCause;
  const nativeReason = actionCause && 'nativeErrorReason' in actionCause ? actionCause.nativeErrorReason : undefined;
  expect(providerCode, `Launch refused as ${failure.code} / ${launchError?.code ?? 'no launch cause'} / ${nativeReason ?? 'no native cause'}`)
    .toBe('provider_incompatible_with_agent');
  const { message, incompatibilityTitle } = presentUiProviderSpawnFailure(failure);
  expect(message).toContain(incompatibilityTitle);
});
