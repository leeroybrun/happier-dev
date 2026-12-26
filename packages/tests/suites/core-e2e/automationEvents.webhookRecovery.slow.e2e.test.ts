import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';

import { FeaturesResponseSchema } from '@happier-dev/protocol';

import type { ActionExecuteResult } from '@happier-dev/protocol/actions';
import { WorkflowEventsListOutputV1Schema } from '@happier-dev/protocol/actions/specs/workflowEvents';
import { PluginEventAutomationSetupResultV1Schema } from '@happier-dev/protocol/automations/automationEventSetupResultV1';
import {
  MCP_EVENTS_EXTENSION_ID,
  MCP_RESULT_TYPE_COMPLETE,
  McpEventsSubscribeRequestSchema,
  type McpEventEnvelopeV1,
  SEP3415_MCP_EVENTS_PLUGIN_ID_V1,
} from '@happier-dev/protocol/mcp/protocol2026V1';
import { MCP_SERVER_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/mcp/servers/actionSchemasV1';
import { PLUGIN_WEBHOOK_ACCOUNT_STATUS_HTTP_PATH_V1, PluginWebhookAccountStatusResultV1Schema } from '@happier-dev/protocol/plugins/webhooks/statusV1';
import { WorkflowRunGetResultV1Schema, WorkflowRunListResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { WorkflowTriggerListResultV1Schema, WorkflowTriggerWriteResultV1Schema } from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { expect, it, onTestFinished } from 'vitest';

import { buildMcpEventContributionLocalId } from '../../../../apps/cli/src/mcp/events/projectMcpEventsToAutomationCatalog';
import { startProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { createRunDirs } from '../../src/testkit/runDir';
import { waitFor } from '../../src/testkit/timing';
import { fetchJson } from '../../src/testkit/http';
import { createServerLightDatabaseClient } from '../../src/testkit/process/serverLightDatabase';

const run = createRunDirs({ runLabel: 'webhook-recovery' });
const eventName = 'review.completed';
const peerId = 'webhook_recovery';

async function listen(server: ReturnType<typeof createServer>) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  onTestFinished(async () => {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return address.port;
}

async function startWebhookPeer(ingress: URL, prepareMachineRenewal: boolean) {
  const initialSubscriptionId = 'release-review-subscription';
  const renewedSubscriptionId = 'release-review-subscription-renewed';
  const initialExpiry = prepareMachineRenewal ? new Date(Date.now() + 10 * 60_000).toISOString() : null;
  const renewedExpiry = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
  let originalCallback: string | undefined;
  let exactRenewalCallback = false;
  type Subscription = Readonly<{ url: URL; key: Buffer }>;
  let subscribed: Subscription | undefined;
  let subscribeAttempts = 0;
  let challengeStatus: number | undefined;
  let challengeTransportError: string | undefined;
  let subscriptionPhase = 'idle';
  let callbackFacts: { https: boolean; exactOrigin: boolean; webhookRoute: boolean } | undefined;
  function deliveryHeaders() {
    return { webhookId: randomUUID(), timestamp: String(Math.floor(Date.now() / 1000)) };
  }
  async function deliver(subscription: Subscription, payload: unknown, correctlySigned = true,
    { webhookId, timestamp } = deliveryHeaders()) {
    const raw = JSON.stringify(payload);
    const signature = createHmac('sha256', correctlySigned ? subscription.key : Buffer.alloc(32))
      .update(`${webhookId}.${timestamp}.${raw}`).digest('base64');
    const url = subscription.url;
    assert(url.origin === ingress.origin && url.protocol === ingress.protocol && url.pathname.startsWith('/v1/plugins/webhooks/'),
      'MCP offered a callback outside the fixture’s signed HTTPS Home');
    const response = await fetch(url, { method: 'POST', headers: {
      'content-type': 'application/json', 'content-length': String(Buffer.byteLength(raw)),
      'webhook-id': webhookId, 'webhook-timestamp': timestamp, 'webhook-signature': `v1,${signature}`,
    }, body: raw });
    return { status: response.status, body: await response.text() };
  }
  const peer = createServer(async (request, response) => {
    if (request.method !== 'POST' || request.url !== '/mcp') {
      response.writeHead(405).end();
      return;
    }
    try {
      request.setEncoding('utf8');
      let body = '';
      for await (const chunk of request) body += chunk;
      const message = JSON.parse(body) as { id?: number | string; method: string; params?: { protocolVersion?: string } };
      if (message.id === undefined) {
        response.writeHead(202).end();
        return;
      }
      const reply = (result: Record<string, unknown>) => response.writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...result }));
      switch (message.method) {
        case 'initialize':
          reply({ result: { protocolVersion: message.params?.protocolVersion, serverInfo: { name: peerId, version: '1' },
            capabilities: { tools: {}, experimental: { [MCP_EVENTS_EXTENSION_ID]: {} } } } });
          return;
        case 'tools/list':
          reply({ result: { tools: [] } });
          return;
        case 'events/list':
          reply({ result: { events: [{ name: eventName, description: 'Completed review', delivery: ['poll', 'webhook'],
            payloadSchema: { type: 'object', properties: { accepted: { type: 'boolean' } }, required: ['accepted'] } }] } });
          return;
        case 'events/subscribe': {
          subscribeAttempts++;
          subscriptionPhase = 'envelope';
          const { params } = McpEventsSubscribeRequestSchema.parse(message);
          subscriptionPhase = 'params';
          const callback = params.delivery?.url;
          const secret = params.delivery?.secret ?? params.delivery?.signingSecret;
          if (!callback || !secret?.startsWith('whsec_') || params.name !== eventName) throw new Error('Invalid subscription');
          const subscription = { url: new URL(callback), key: Buffer.from(secret.slice('whsec_'.length), 'base64') };
          callbackFacts = {
            https: subscription.url.protocol === 'https:',
            exactOrigin: subscription.url.origin === ingress.origin,
            webhookRoute: subscription.url.pathname.startsWith('/v1/plugins/webhooks/'),
          };
          subscriptionPhase = 'callback';
          const challenge = randomUUID();
          const verified = await deliver(subscription, { type: 'verification', challenge }).catch(error => {
            const cause: unknown = error instanceof Error ? error.cause : undefined;
            const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined;
            challengeTransportError = typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code
              : error instanceof Error ? error.name : 'unknown';
            throw error;
          });
          subscriptionPhase = 'verifying';
          challengeStatus = verified.status;
          if (verified.status !== 200 || (JSON.parse(verified.body) as { challenge?: unknown }).challenge !== challenge) throw new Error('Signed verification did not echo');
          const isRenewal = originalCallback !== undefined;
          if (isRenewal) {
            exactRenewalCallback = originalCallback === subscription.url.href;
            assert(exactRenewalCallback, 'Machine renews the saved callback');
          } else {
            originalCallback = subscription.url.href;
          }
          subscribed = subscription;
          subscriptionPhase = 'verified';
          reply({ result: { resultType: MCP_RESULT_TYPE_COMPLETE,
            id: isRenewal ? renewedSubscriptionId : initialSubscriptionId,
            refreshBefore: isRenewal ? renewedExpiry : initialExpiry } });
          return;
        }
        default:
          reply({ error: { code: -32601, message: 'Method not found' } });
      }
    } catch {
      response.writeHead(502).end();
    }
  });
  const port = await listen(peer);
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    get verified() { return subscribed !== undefined; },
    initialSubscription: { subscriptionId: initialSubscriptionId, expiresAt: initialExpiry },
    renewedSubscription: { subscriptionId: renewedSubscriptionId, expiresAt: renewedExpiry },
    get exactRenewalCallback() { return exactRenewalCallback; },
    observeSubscription: () => ({ subscribeAttempts, subscriptionPhase, callbackFacts, challengeStatus, challengeTransportError }),
    deliveryHeaders,
    async send(event: McpEventEnvelopeV1, correctlySigned: boolean, headers?: ReturnType<typeof deliveryHeaders>) {
      assert(subscribed, 'Ordinary Save completes the external subscription first');
      return await deliver(subscribed, event, correctlySigned, headers);
    },
  };
}

function output(actionId: string, result: ActionExecuteResult) {
  if (!result.ok) throw new Error(`${actionId} refused (${result.errorCode})`);
  return result.result;
}

for (const { mode, title } of [
  { mode: 'plain', title: 'retains one Plain Run while its declaring Machine is offline' },
  { mode: 'e2ee', title: 'holds encrypted webhook events until the declaring Machine reconnects and filters them' },
] as const) {
  it(`saves and verifies a webhook then ${title}`, ({ task }) => runWebhookRecovery(mode, task.name));
}

async function runWebhookRecovery(mode: 'plain' | 'e2ee', name: string) {
  const features = {
    HAPPIER_FEATURE_AUTOMATIONS__ENABLED: '1', HAPPIER_FEATURE_WORKFLOWS__ENABLED: '1',
    HAPPIER_FEATURE_ACTIONS__APPROVALS__ENABLED: '1', HAPPIER_FEATURE_PLUGINS__ENABLED: '1',
    HAPPIER_FEATURE_PLUGINS_WEBHOOKS__ENABLED: '1',
  };
  console.info('[webhook-recovery] start Home');
  const fixture = await startProjectDaemonFixture({ testDir: run.testDir(name), dbProvider: 'sqlite',
    ...(mode === 'plain' ? { daemonAuthentication: 'existing-terminal' as const } : {}), personActionSurface: 'coreAction', daemonEnv: features, guestReachableHome: true,
    serverEnv: { ...features,
      HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_ENCRYPTION__ALLOW_ACCOUNT_OPTOUT: '1',
      HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: mode,
      ...(mode === 'plain' ? { HAPPIER_FEATURE_E2EE__KEYLESS_ACCOUNTS_ENABLED: '0' } : {}) } });
  onTestFinished(() => fixture.stop());
  const account = await fixture.createAccount(`${mode}-webhook-owner`, mode === 'plain' ? { encryptionMode: 'plain' } : {});
  const accountMode = await fetchJson<{ mode?: string }>(`${fixture.server.baseUrl}/v1/account/encryption`, {
    headers: { Authorization: `Bearer ${account.auth.token}` },
  });
  expect(accountMode.status).toBe(200);
  expect(accountMode.data.mode).toBe(mode);
  const signedFeatures = await fetchJson<unknown>(`${fixture.server.baseUrl}/v1/features/authenticated`, {
    headers: { Authorization: `Bearer ${account.auth.token}` },
  });
  expect(signedFeatures.status).toBe(200);
  const descriptor = FeaturesResponseSchema.parse(signedFeatures.data).homeConnectionDescriptor;
  expect(descriptor?.homeServerIdentityId).toBe(fixture.serverId);
  assert(descriptor);
  const endpoint = descriptor.endpoints.find(endpoint => endpoint.kind === 'https');
  assert(endpoint?.kind === 'https', 'Disposable Home publishes its real TLS ingress');
  const ingress = new URL(endpoint.url);
  expect(ingress.protocol).toBe('https:');
  const ingressFeatures = await fetchJson<unknown>(new URL('/v1/features', ingress).toString());
  expect(ingressFeatures.status).toBe(200);
  expect(FeaturesResponseSchema.parse(ingressFeatures.data).capabilities.serverIdentity.serverIdentityId).toBe(fixture.serverId);
  const peer = await startWebhookPeer(ingress, mode === 'e2ee');
  console.info('[webhook-recovery] enroll declaring Machine');
  const machine = await fixture.enrollDaemon(account);
  console.info('[webhook-recovery] declaring Machine is ready');
  const actor = await account.actionsFromEnrolledCli(machine);
  const { machineId } = machine.target;
  const project = { machineId, directory: machine.workspaceDir };
  const catalog = MCP_SERVER_ACTION_OUTPUT_SCHEMAS_V1['mcp.servers.list'].parse(
    output('mcp.servers.list', await actor.execute('mcp.servers.list', {})));
  assert(catalog.status === 'ready', `MCP catalog is ${catalog.status}`);
  expect(output('mcp.servers.create', await actor.executeReviewed('mcp.servers.create', { expectedRevision: catalog.revision, entry: {
    id: peerId, name: peerId, transport: 'http', env: {}, remote: { url: peer.url, headers: {} },
    origin: { kind: 'machine', machineId, agentId: 'opencode' }, createdAt: Date.now(), updatedAt: Date.now(),
  } }))).toMatchObject({ status: 'updated' });
  expect(output('mcp.servers.test', await actor.executeReviewed('mcp.servers.test', { t: 'byId', serverId: peerId, ...project })))
    .toMatchObject({ ok: true });
  async function readDeclaration() {
    const result = await actor.execute('workflow.events.list', { machineId });
    return WorkflowEventsListOutputV1Schema.parse(output('workflow.events.list', result)).events.find(row =>
      row.event.identity.pluginId === SEP3415_MCP_EVENTS_PLUGIN_ID_V1
      && row.event.identity.localId === buildMcpEventContributionLocalId(peerId, eventName));
  }
  await waitFor(async () => Boolean(await readDeclaration()), { failFast: true, context: 'real Machine publishes the webhook event' });
  const declaration = await readDeclaration();
  assert(declaration?.observationBinding && declaration.setupAction);
  expect(declaration.event.automation.source.supportedObservationTransports).toContain('durablePush');
  const configured = await actor.execute('action.invoke', { action: declaration.setupAction.identity,
    expectedContributorOccurrenceId: declaration.setupAction.occurrenceId, input: { delivery: 'webhook' } }, {
    externalActionTarget: { kind: 'machine', machineId, project }, presentUserConfirmation: { actionId: 'action.invoke' },
  });
  const source = PluginEventAutomationSetupResultV1Schema.parse(output('event setup', configured));
  const filter = { v: 1, all: [{ op: 'eq', field: '/data/accepted', value: true }] };
  console.info('[webhook-recovery] save declared event and verify HTTPS challenge');
  const saved = WorkflowTriggerWriteResultV1Schema.parse(output('workflow.trigger.add',
    await actor.executeReviewed('workflow.trigger.add', {
      target: { kind: 'inline', definition: { version: 1, inputs: [], defaults: {},
        blocks: [{ id: 'list-projects', kind: 'action', actionId: 'projects.list', input: {} }] } },
      project,
      display: { name: 'Webhook offline recovery', description: null },
      trigger: { kind: 'pluginEvent', enabled: true, eventRef: declaration.event.identity,
        sourceInstanceId: source.sourceInstanceId, sourceContractVersion: source.sourceContractVersion,
        sourceConfig: source.sourceConfig, displayLabel: source.displayLabel,
        observationTransport: { kind: 'checkpointedPull', watcherMaterializationRef: declaration.observationBinding.materializationRef },
        filter, maximumObservationAgeMs: null },
    })));
  const triggerId = saved.triggerId;
  assert(triggerId, 'Ordinary Save produced the durable trigger');
  if (saved.managedSep3415Webhook?.kind !== 'webhook') {
    assert(fixture.server.databaseUrl, 'Disposable webhook database has no query URL');
    const database = await createServerLightDatabaseClient('sqlite', fixture.server.databaseUrl);
    try {
      const [address] = (await database.$queryRawUnsafe(`
        SELECT t."observationTransport" AS transport,
          COALESCE(t."watcherMachineId", e."targetMachineId") AS machine,
          COALESCE(t."watcherMachineInstallationId", e."targetMachineInstallationId") AS installation,
          COALESCE(t."watcherMaterializationId", e."targetMaterializationId") AS materialization,
          m."installationId" AS currentInstallation
        FROM "AutomationTrigger" t
        LEFT JOIN "PluginWebhookEndpoint" e ON e.id = t."webhookEndpointId"
        LEFT JOIN "Machine" m ON m.id = COALESCE(t."watcherMachineId", e."targetMachineId")
        WHERE t.id = ?1`, triggerId)) as Array<{
        transport: string; machine: string | null; installation: string | null;
        materialization: string | null; currentInstallation: string | null;
      }>;
      console.info('[webhook-recovery] save target evidence', JSON.stringify({
        mode, transport: address?.transport,
        exactMachine: address?.machine === machineId,
        installationPresent: Boolean(address?.installation),
        installationCurrent: Boolean(address?.installation && address.installation === address.currentInstallation),
        declarationMaterialization: address?.materialization === declaration.observationBinding.materializationRef.materializationId,
        ...peer.observeSubscription(),
      }));
    } finally { await database.$disconnect(); }
  }
  expect(saved.managedSep3415Webhook).toEqual({ kind: 'webhook' });
  expect(peer.verified).toBe(true);
  const historyAddress = { automationId: saved.set.automationId, triggerId };
  const reopened = WorkflowTriggerListResultV1Schema.parse(output('workflow.trigger.list',
    await actor.execute('workflow.trigger.list', historyAddress)));
  const reopenedSet = reopened.sets.find(set => set.automationId === historyAddress.automationId);
  expect(reopenedSet?.triggers.find(row => row.id === triggerId)).toMatchObject({
    kind: 'pluginEvent', enabled: true, eventRef: declaration.event.identity, observation: { kind: 'durablePush' },
  });
  expect(reopened.triggerDefinition).toMatchObject({
    triggerId, definition: { sourceInstanceId: source.sourceInstanceId, filter },
  });
  async function history() {
    return WorkflowRunListResultV1Schema.parse(output('workflow.run.list',
      await actor.execute('workflow.run.list', { ...historyAddress, includeTriggerDispositions: true })));
  }
  const queue = async () => {
    const status = await fetchJson<unknown>(new URL(PLUGIN_WEBHOOK_ACCOUNT_STATUS_HTTP_PATH_V1, fixture.server.baseUrl).href, {
      method: 'POST', headers: { Authorization: `Bearer ${account.auth.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ deadLetterPageSize: 0 }),
    });
    expect(status.status).toBe(200);
    const endpoint = PluginWebhookAccountStatusResultV1Schema.parse(status.data).endpoints.find(
      item => item.sourceInstanceId === source.sourceInstanceId,
    );
    assert(endpoint, 'Account still owns the endpoint for this exact external subscription');
    expect(endpoint.targetMaterialization.machineId).toBe(machineId);
    return endpoint.queue;
  };
  console.info('[webhook-recovery] stop declaring Machine before delivery');
  await machine.daemon.stop();
  expect((await history()).runs).toEqual([]);
  const event = { eventId: randomUUID(), name: eventName, timestamp: new Date().toISOString(), data: { accepted: true } };
  expect((await peer.send(event, false)).status).toBe(401);
  expect((await history()).runs).toEqual([]);
  const firstStartedAt = performance.now();
  expect(await peer.send(event, true)).toEqual({ status: 202, body: '' });
  console.info('[webhook-recovery] first 202 while Machine stopped', { mode, elapsedMs: Math.round(performance.now() - firstStartedAt) });
  let runId: string;
  if (mode === 'plain') {
    await waitFor(async () => (await history()).runs.length === 1,
      { failFast: true, context: 'Home durably admits the signed event with the sole declaring Machine stopped' });
    const [admitted] = (await history()).runs;
    assert(admitted);
    expect((await peer.send(event, true)).status).toBe(202);
    expect((await history()).runs.map(row => row.id)).toEqual([admitted.id]);
    runId = admitted.id;
    await machine.restart();
  } else {
    assert(fixture.server.databaseUrl, 'Disposable Home fixture provides its database URL');
    const database = await createServerLightDatabaseClient('sqlite', fixture.server.databaseUrl);
    onTestFinished(() => database.$disconnect());
    async function readSubscription() {
      const [row] = (await database.$queryRawUnsafe(`
        SELECT json_extract(e."routingPolicy", '$.sep3415Subscription.subscriptionId') AS "subscriptionId",
          json_extract(e."routingPolicy", '$.sep3415Subscription.expiresAt') AS "expiresAt",
          json_extract(e."routingPolicy", '$.sep3415Subscription.renewedAt') AS "renewedAt"
        FROM "PluginWebhookEndpoint" e JOIN "AutomationTrigger" t ON t."webhookEndpointId" = e.id
        WHERE t.id = ?1`, triggerId)) as Array<{ subscriptionId: string; expiresAt: string; renewedAt: string | null }>;
      return row;
    }
    expect(await readSubscription()).toMatchObject(peer.initialSubscription);
    expect((await queue()).queued).toBe(1);
    expect((await history()).runs).toEqual([]);
    expect((await peer.send(event, true)).status).toBe(202);
    expect((await queue()).queued).toBe(1);
    const nonmatchingEvent = {
      ...event,
      eventId: randomUUID(),
      timestamp: new Date(Date.parse(event.timestamp) + 1).toISOString(),
      data: { accepted: false },
    };
    expect((await peer.send(nonmatchingEvent, true)).status).toBe(202);
    expect((await queue()).queued).toBe(2);
    expect((await history()).runs).toEqual([]);
    expect(peer.observeSubscription().subscribeAttempts).toBe(1);
    await machine.restart();
    await waitFor(async () => (await readSubscription())?.subscriptionId === peer.renewedSubscription.subscriptionId,
      { failFast: true, context: 'the real Machine reconnect persists the renewed expiry of the saved webhook' });
    expect(peer.observeSubscription().subscribeAttempts).toBe(2);
    expect(peer.exactRenewalCallback).toBe(true);
    const renewed = await readSubscription();
    expect(renewed).toMatchObject(peer.renewedSubscription);
    expect(renewed?.renewedAt).toEqual(expect.any(String));
    await waitFor(async () => {
      const pending = await queue();
      return pending.queued === 0 && pending.claimed === 0 && pending.retrying === 0;
    }, { failFast: true, context: 'the returning Machine processes both distinct verified deliveries' });
    expect((await queue()).deadLetter).toBe(0);
    const { runs, triggerDispositions } = await history();
    expect(triggerDispositions).toContainEqual(expect.objectContaining({
      ...historyAddress, disposition: 'filter_rejected', reasonCode: 'filtered',
    }));
    expect(runs).toHaveLength(1);
    const [admitted] = runs;
    assert(admitted);
    runId = admitted.id;
  }
  await waitFor(async () => (await history()).runs.some(row => row.id === runId && row.state === 'succeeded'),
    { failFast: true, context: 'the admission Run settles on the original Machine' });
  expect((await history()).runs.map(row => row.id)).toEqual([runId]);
  async function expectCompletedRun(id: string, occurrence: McpEventEnvelopeV1) {
    const readable = WorkflowRunGetResultV1Schema.parse(output('workflow.run.get',
      await actor.execute('workflow.run.get', { runId: id })));
    expect(readable.run).toMatchObject({
      id,
      state: 'succeeded',
      machineId,
      origin: {
        kind: 'automation',
        automationId: historyAddress.automationId,
        cause: { kind: 'trigger', triggerKind: 'pluginEvent', triggerId, occurredAt: Date.parse(occurrence.timestamp) },
      },
    });
    expect(readable.definition.blocks).toMatchObject([{ id: 'list-projects', kind: 'action', actionId: 'projects.list' }]);
  }
  await expectCompletedRun(runId, event);

  await machine.daemon.stop();
  const secondEvent = {
    ...event,
    eventId: randomUUID(),
    timestamp: new Date().toISOString(),
  };
  const secondDelivery = peer.deliveryHeaders();
  const secondStartedAt = performance.now();
  expect(await peer.send(secondEvent, true, secondDelivery)).toEqual({ status: 202, body: '' });
  console.info('[webhook-recovery] second 202 while Machine stopped', { mode, elapsedMs: Math.round(performance.now() - secondStartedAt) });
  expect(await peer.send(secondEvent, true, secondDelivery)).toEqual({ status: 202, body: '' });
  if (mode === 'e2ee') {
    expect((await queue()).queued).toBe(1);
    expect((await history()).runs.map(row => row.id)).toEqual([runId]);
  } else {
    expect((await history()).runs).toHaveLength(2);
  }

  await machine.restart();
  await waitFor(async () => {
    const rows = (await history()).runs;
    return rows.some(row => row.id !== runId && row.state === 'succeeded');
  }, { failFast: true, context: 'a second matching event completes its own Run after the Machine returns' });
  if (mode === 'e2ee') {
    expect(await queue()).toMatchObject({ queued: 0, claimed: 0, retrying: 0, deadLetter: 0 });
  }
  const { runs } = await history();
  expect(runs).toHaveLength(2);
  const secondRun = runs.find(row => row.id !== runId);
  assert(secondRun);
  await expectCompletedRun(secondRun.id, secondEvent);
}
