import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { delimiter, join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { BUNDLED_AGENT_CONTRIBUTION_IDENTITIES } from '@happier-dev/agents/agent-ids';
import { installPersonFirstUseAnswerBoundary, installPersonTransientConfirmationBoundary } from '@happier-tests/ui-action-client';
import { PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/account/settings/personalSavedSecretActionsV1';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { deriveAccountContentRootV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { ProviderConnectionIdSchema, normalizeCustomProviderTemplateV1 } from '@happier-dev/protocol/providers';
import { projectApplicationEndpoint } from '@happier-dev/protocol/providers/catalog/brokerApplicationProjectionV1';
import type { SessionModelSelectionV2 } from '@happier-dev/protocol/providers/selection/v2';
import { DaemonProviderConnectionsDescribeResponseV1Schema } from '@happier-dev/protocol/rpc/providers';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { TeamCredentialResourceEntitledPageV1Schema, TeamCredentialResourceSummaryV1Schema } from '@happier-dev/protocol/teams/credentials/resourceV1';
import { TeamMembershipV1Schema } from '@happier-dev/protocol/teams/membership';
import { TeamSummaryV1Schema } from '@happier-dev/protocol/teams/projections';
import { readCurrentContributionRegistry } from '../../../../apps/cli/src/agent/catalog/snapshot';
import { projectProviderConnectionBrokerApplication } from '../../../../apps/cli/src/providers/broker/providerConnectionBrokerApplication';
import { writeFakeCodexAppServerScript } from '../../src/testkit/codexAppServerRemoteHarness';
import { startProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { ensureProductionIrohNodeAddon, stageProductionIrohNodeAddonForConsumer } from '../../src/testkit/iroh/productionIrohNodeAddon';
import { writeOpenCodeResponsesBoundary } from '../../src/testkit/openCodeNativeBoundary';
import { joinSessionStart } from '../../src/testkit/joinSessionStart';
import { repoRootDir } from '../../src/testkit/paths';
import { createRunDirs } from '../../src/testkit/runDir';
import { addFriend, fetchAccountId, setUsername } from '../../src/testkit/socialFriends';
import { waitFor } from '../../src/testkit/timing';

const run = createRunDirs({ runLabel: 'providers-team-guest-restricted' });
type Account = Awaited<ReturnType<Awaited<ReturnType<typeof startProjectDaemonFixture>>['createAccount']>>;

async function action(account: Pick<Account, 'execute'>, actionId: ActionId, input: unknown) {
  const result = await account.execute(actionId, input, { presentUserConfirmation: { actionId } });
  if (!result.ok) throw new Error(`${actionId} refused: ${JSON.stringify(result)}`);
  return result.result;
}

async function filesContaining(directory: string, values: readonly string[]) {
  const files = (await readdir(directory, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile());
  const found = await Promise.all(files.map(async entry => {
    const path = join(entry.parentPath, entry.name);
    const bytes = await readFile(path).catch(() => Buffer.alloc(0));
    return values.some(value => bytes.includes(value)) ? path : null;
  }));
  return found.filter(path => path !== null);
}

it.each(['brokered', 'direct'] as const)("runs an encrypted member's %s Team model on the computer of somebody outside the Team", async deliveryMode => {
  onTestFinished(installPersonFirstUseAnswerBoundary());
  onTestFinished(installPersonTransientConfirmationBoundary());
  const testDir = run.testDir(deliveryMode);
  // A key that goes to the member's device needs a declared Provider. OpenAI's is offered over Chat, which OpenCode speaks.
  const direct = deliveryMode === 'direct';
  const agentTarget = { kind: 'agent', identity: BUNDLED_AGENT_CONTRIBUTION_IDENTITIES[direct ? 'opencode' : 'codex'] } as const;
  const agentTargetKey = buildBackendTargetKeyV2(agentTarget);
  const modelId = 'gpt-5.4';
  const providerKey = `synthetic-team-provider-key-${randomUUID()}`;
  let answered = 0;
  const misdirected: string[] = [];
  const upstream = createServer(async (request, response) => {
    // OpenCode speaks both forms, and its own order decides which one a start takes.
    const chat = request.url === '/v1/chat/completions';
    if (request.method !== 'POST' || (!chat && request.url !== '/v1/responses') || request.headers.authorization !== `Bearer ${providerKey}`) {
      misdirected.push(`${request.method} ${request.url}, the Team's key ${request.headers.authorization === `Bearer ${providerKey}` ? 'sent' : 'missing'}`);
      response.writeHead(401).end();
      return;
    }
    request.setEncoding('utf8');
    let body = '';
    for await (const chunk of request) body += chunk;
    answered += 1;
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(chat
      ? { choices: [{ message: { role: 'assistant', content: `Team answer ${answered}.` } }] } : {
      id: `resp_team_guest_${answered}`, object: 'response', status: 'completed', model: (JSON.parse(body) as { model: string }).model,
      output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: `Team answer ${answered}.` }] }],
      usage: { input_tokens: 8, output_tokens: 5, total_tokens: 13 },
    }));
  });
  upstream.listen(0, '127.0.0.1');
  onTestFinished(() => new Promise<void>((resolve, reject) => upstream.close(error => error ? reject(error) : resolve())));
  await once(upstream, 'listening');
  const address = upstream.address();
  if (address === null || typeof address === 'string') throw new Error('Missing fixture upstream port');

  if (deliveryMode === 'brokered') {
    const { addonPath } = await ensureProductionIrohNodeAddon({ testDir });
    for (const app of ['cli', 'server']) {
      stageProductionIrohNodeAddonForConsumer({ sourceAddonPath: addonPath, consumerDir: join(repoRootDir(), 'apps', app) });
    }
  }
  const fixture = await startProjectDaemonFixture({ testDir, dbProvider: 'sqlite', personActionSurface: 'coreAction',
    serverEnv: { HAPPIER_FEATURE_PROVIDERS__ENABLED: '1',
    HAPPIER_FEATURE_TEAMS__ENABLED: '1', HAPPIER_FEATURE_TEAMS_CREDENTIAL_RESOURCES__ENABLED: '1',
    HAPPIER_FEATURE_SOCIAL_FRIENDS__ENABLED: '1', HAPPIER_FEATURE_SOCIAL_FRIENDS__ALLOW_USERNAME: '1',
  } });
  onTestFinished(() => fixture.stop());
  const { baseUrl } = fixture.server;
  const custodian = await fixture.createAccount('team-custodian');
  const host = await fixture.createAccount('computer-owner');
  const guest = await fixture.createAccount('team-member');
  const [custodianId, hostId, guestId] = await Promise.all([custodian, host, guest].map(account => fetchAccountId(baseUrl, account.auth.token)));
  // They share no Team: being friends is what lets the owner share the computer.
  await setUsername(baseUrl, host.auth.token, 'computer_owner');
  await setUsername(baseUrl, guest.auth.token, 'team_member');
  await addFriend(baseUrl, host.auth.token, guestId);
  await addFriend(baseUrl, guest.auth.token, hostId);
  expect((await fixture.claimHomeOwner(custodian)).result.status).toBe('claimed');
  const team = TeamSummaryV1Schema.parse(await action(custodian, 'teams.create', {
    v: 1, name: 'Team model fixture', initialOwnerAccountId: custodianId, requestKey: randomUUID() }));
  TeamMembershipV1Schema.parse(await action(custodian, 'teams.members.add', {
    v: 1, teamId: team.id, accountId: guestId, role: 'member', historyAccess: 'all_existing' }));

  const executable = await writeFakeCodexAppServerScript({ dir: testDir, requestLogPath: join(testDir, 'native-requests.jsonl'),
    answerFromConfiguredResponses: true });
  if (direct) await writeOpenCodeResponsesBoundary(testDir, { keepConversations: true });
  const native = { env: direct ? { HAPPIER_OPENCODE_BACKEND_MODE: 'server', PATH: testDir + delimiter + (process.env.PATH ?? '') }
    : { HAPPIER_CODEX_PATH: executable, HAPPIER_CODEX_APP_SERVER_BIN: executable, HAPPIER_CODEX_BACKEND_MODE: 'appServer' } };
  const source = await fixture.enrollDaemon(custodian, native);
  const machine = await fixture.enrollDaemon(host, native);
  const hostInPerson = { execute: host.executeAsPerson };
  expect(await action(hostInPerson, 'machines.access.grant.set', { ...machine.target, level: 'view', accessClass: 'restricted',
    principal: { kind: 'account', accountId: guestId } })).toMatchObject({ kind: 'saved' });
  expect(await action(hostInPerson, 'machines.access.prepareKeys', machine.target)).toMatchObject({ kind: 'prepared' });

  const { secretId } = PERSONAL_SAVED_SECRET_ACTION_OUTPUT_SCHEMAS_V1['secrets.create'].parse(await action(custodian, 'secrets.create', {
    name: 'Synthetic Team Provider credential', kind: 'apiKey', value: providerKey }));
  const sourceActions = await custodian.actionsFromEnrolledCli(source);
  const configureProvider = async (actionId: ActionId, input: unknown) => {
    const result = await sourceActions.executeReviewed(actionId, input, { presentUserConfirmation: { actionId } });
    if (!result.ok) throw new Error(`Custodian ${actionId} refused: ${result.errorCode}`);
    expect(result.result, `${actionId} must settle before sharing`).toMatchObject({ status: 'success' });
  };
  const connectionId = ProviderConnectionIdSchema.parse('pc_team_guest_journey');
  const onSource = { connectionId, machineId: source.target.machineId };
  const describe = async () => {
    const described = DaemonProviderConnectionsDescribeResponseV1Schema.parse(await action(sourceActions, 'providers.connections.describe', onSource));
    if (described.status !== 'success') throw new Error(`Custodian Provider source refused: ${described.error.code}`);
    const connection = described.connections.find(candidate => candidate.connectionId === connectionId);
    if (!connection) throw new Error('Missing custodian Provider connection');
    return connection;
  };
  const upstreamUrl = `http://127.0.0.1:${address.port}/v1`;
  if (direct) {
    await configureProvider('providers.connections.create_contribution', { action: 'createContribution', ...onSource, enable: false,
      contributionKey: 'happier.provider.openai/openai', displayName: 'Team OpenAI fixture', savedSecretId: secretId });
    for (const endpointTemplateId of ['openai-chat', 'openai-responses']) {
      await configureProvider('providers.connections.endpoint.set', { action: 'setEndpointOverride', connectionId,
        expectedRevision: (await describe()).revision, scope: 'account', endpointTemplateId, baseUrl: upstreamUrl });
    }
    await configureProvider('providers.models.manual.add', { action: 'manualAdd', connectionId,
      expectedConnectionRevision: (await describe()).revision, models: [{ id: modelId }] });
  } else {
    await configureProvider('providers.connections.create_custom', { action: 'createCustom', ...onSource, savedSecretId: secretId, enable: true,
      template: normalizeCustomProviderTemplateV1({ name: 'Team custom fixture', protocol: 'openai-responses',
        baseUrl: upstreamUrl, credentialStyle: 'bearer', catalog: 'manual' }), manualModels: [{ id: modelId }] });
  }
  await configureProvider('providers.connections.enabled.set', { action: 'setEnabled', scope: 'machine', enabled: true, ...onSource });
  const offer = (await describe()).teamCredentialSourceOffer;
  if (!offer) throw new Error('Missing custodian Provider offer');
  const resource = TeamCredentialResourceSummaryV1Schema.parse(await action(custodian, 'teams.credentials.create', {
    teamId: team.id, resourceId: randomUUID(), displayName: 'Shared Responses fixture',
    source: { v: 1, kind: 'provider_connection', connectionId, connectionSecurityFingerprint: offer.connectionSecurityFingerprint,
      credentialSlotId: offer.credentialSlotId },
    deliveryPolicy: { preferredAllowedModes: [deliveryMode] },
    brokerPlacement: deliveryMode === 'brokered' ? { kind: 'machine', machineId: source.target.machineId } : null, sessionUsePolicy: 'personal_allowed',
    requestPolicy: null, allMembersAllowedRoutes: [deliveryMode], groupGrants: [], memberGrants: [], usageLimits: [] }));
  const registry = readCurrentContributionRegistry();
  const openAi = registry.providersByContributionKey.get('happier.provider.openai/openai');
  const application = !direct ? projectProviderConnectionBrokerApplication({ registry, agentTargetKey, protocol: 'openai-responses' })
    : openAi && projectApplicationEndpoint({ agentTargetKey, implementationIdentity: openAi.identity,
      endpointTemplates: openAi.definition.endpointTemplates, protocol: 'openai-chat' });
  if (!application) throw new Error('Missing qualified Team Provider application');
  let modelSelection: SessionModelSelectionV2 | undefined;
  await waitFor(async () => {
    const offered = TeamCredentialResourceEntitledPageV1Schema.parse(await action(guest, 'teams.credentials.entitled.list', {
      teamId: team.id, resourceId: resource.id, executionMachineId: machine.target.machineId, application })).resources[0];
    const selected = offered?.providerModels.find(row => row.selection.modelId === modelId && row.selection.deliveryMode === deliveryMode
      && row.availability === 'available');
    if (!selected) throw new Error(`Offer unavailable: ${JSON.stringify({ readiness: offered?.readiness, material: offered?.directMaterialState,
      models: offered?.providerModels.map(row => row.availability) })}`);
    const { kind: _kind, ...picked } = selected.selection;
    modelSelection = { v: 2, updatedAt: Date.now(), ref: { source: 'team_resource', ...picked } };
    return true;
  }, { context: 'The member sees the Team model for that computer', timeoutMs: 60_000 });

  // The Team's key is in no file of that computer, whichever way the model is reached; neither is an Account key of the member.
  const secrets = [providerKey, ...[guest.auth.accountSigningSeed, deriveAccountContentRootV2(guest.auth.accountSigningSeed)]
    .flatMap(secret => (['base64', 'base64url', 'hex'] as const).map(encoding => Buffer.from(secret).toString(encoding)))];
  const keepsNoKey = async () => expect(await filesContaining(machine.homeDir, secrets)).toEqual([]);

  // One App at a time: the other two act between the guest's own steps.
  const asGuest = (steps: (guest: ReturnType<typeof guestSteps>) => Promise<void>) => guest.withPersonActionClient(execute => steps(guestSteps(execute)));
  const guestSteps = (execute: Account['executeAsPerson']) => {
    const act = (actionId: ActionId, input: unknown) => action({ execute }, actionId, input);
    const start = async () => {
      const started = await joinSessionStart({ executeAsPerson: execute }, machine.target.serverId, await execute('session.spawn_new', {
        executionTarget: machine.target, directory: { kind: 'path', path: machine.workspaceDir }, agentTarget, permissionMode: 'read-only',
        approvalProfileId: null, terminal: { mode: 'plain' }, modelSelection }));
      const session = started.ok ? SessionSpawnNewActionResultV1Schema.safeParse(started.result).data : undefined;
      if (session?.type !== 'success') throw new Error(`Session start: ${JSON.stringify(started)}`);
      return session.sessionId;
    };
    const transcript = async (sessionId: string) => JSON.stringify(await act('session.transcript.get', { sessionId }));
    const say = async (sessionId: string) => {
      const next = `Team answer ${answered + 1}.`;
      await act('session.message.send', { sessionId, message: `Ask the Team model ${randomUUID()}`, reply: 'none' });
      let seen = '';
      await waitFor(async () => (seen = await transcript(sessionId)).includes(next), { timeoutMs: 60_000, context: next })
        .catch(cause => { throw new Error(`${next} never came (refused: ${misdirected.join('; ')}): ${seen}`, { cause }); });
    };
    return { act, start, transcript, say };
  };

  await asGuest(async ({ act, start, say }) => {
    const sessionId = await start();
    await say(sessionId);
    await keepsNoKey();
    // The Agent is stopped and the next message opens the Session again.
    await act('session.stop', { sessionId });
    await say(sessionId);
    // The computer's Happier restarts while the Session is open.
    await machine.restart();
    await say(sessionId);
    expect(await filesContaining(machine.homeDir, [guest.credentials.token])).toEqual([]);
  });
}, 900_000);
