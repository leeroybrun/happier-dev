import { createPluginHttpFixture, createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { expect, it } from 'vitest';
import * as plugin from '../index.js';
import { railwayIdentity } from './account.js';
import { runRailwayHostedDeployment } from './hostedDeployment.js';
import { nativeDeploymentId, providerEnvironment, providerIdentity, providerObservation, railwayAccount,
  railwayServiceInstance, repository, reviewedSha } from './fixtures/service.js';

const base = { v: 1, serverId: 'home', environmentId: 'environment', expectedRevision: 1,
  credentialRef: railwayAccount, credentialPrincipal: { kind: 'account', accountId: 'owner', purpose: {
    consumer: { pluginId: railwayIdentity.id, localId: 'targets-inspect-v1' }, purpose: 'cloud-api' },
    target: { kind: 'account', account: railwayAccount } }, providerIdentity, providerEnvironment,
};
const lifecycle = { ...base, targetLinkId: 'link', expectedTargetLinkRevision: 1, deploymentId: 'local-deployment',
  expectedDeploymentRevision: 1, actionOperationId: 'operation', preparedNative: { projectName: 'Backend' },
  repositoryAccess: { status: 'ready', repository } };
const deploy = { ...lifecycle, sourceMethod: 'gitIntegration', sourceIntent: { kind: 'repository', projectSourceId: 'source',
  sourceRevision: 1, sha: reviewedSha } };
const coordinates = providerEnvironment.selection;

type GraphqlRequest = { query: string; variables: Record<string, unknown> };
function withVendor(respond: (request: GraphqlRequest) => unknown, run: (kit: Awaited<ReturnType<typeof createPluginTestkit>>,
  requests: readonly GraphqlRequest[]) => Promise<void>) {
  return (async () => {
    const requests: GraphqlRequest[] = [];
    const http = createPluginHttpFixture({ async request(request) {
      expect(request.url).toBe('https://backboard.railway.com/graphql/v2');
      expect(request.credentialBinding).toMatchObject({ kind: 'connectedAccountPurpose', purpose: 'cloud-api' });
      const payload = JSON.parse(new TextDecoder().decode(request.body)) as GraphqlRequest;
      requests.push(payload);
      return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(respond(payload))) };
    } });
    const kit = await createPluginTestkit({ manifest: plugin.manifest, module: plugin, services: { http } });
    try { await run(kit, requests); } finally { await kit.dispose(); }
  })();
}

it.each([true, false])('inspects the selected service and reports Railway GitHub grant %s in one request', hasAccess =>
  withVendor(() => ({ data: { serviceInstance: railwayServiceInstance, gitHubRepoAccessAvailable: { hasAccess, isPublic: false } } }),
    async (kit, requests) => {
      await expect(kit.invokeAction('targets-inspect-v1', { ...base, repository })).resolves.toMatchObject({
        providerIdentity, providerEnvironment, sourceMethod: 'gitIntegration', preparedNative: { projectName: 'Backend' },
        repositoryAccess: hasAccess ? { status: 'ready', repository }
          : { status: 'needsGitAccess', repository, grantUrl: 'https://github.com/apps/railway-app' },
      });
      expect(requests).toHaveLength(1);
      expect(requests[0]?.query).toContain('gitHubRepoAccessAvailable');
      expect(requests[0]?.variables).toMatchObject({ environmentId: coordinates.environmentId, serviceId: coordinates.serviceId });
    }));

it('uses retained repository readiness and triggers the exact reviewed SHA once', () => withVendor(() => ({ data:
  { serviceInstanceDeployV2: nativeDeploymentId } }),
async (kit, requests) => {
  await expect(kit.invokeAction('deploy', deploy)).resolves.toMatchObject({ state: 'queued', providerDeploymentId: nativeDeploymentId });
  expect(requests).toHaveLength(1);
  expect(requests[0]?.query).toContain('serviceInstanceDeployV2');
  expect(requests[0]?.variables).toEqual({ environmentId: coordinates.environmentId, serviceId: coordinates.serviceId, commitSha: reviewedSha });
}));

it.each(['restored', 'refused', 'another deployment', 'nothing new'] as const)('names the deployment a Railway rollback created only when Railway proves it (%s)', async outcome => {
  const requests: GraphqlRequest[] = [];
  const latest = {
    refused: null,
    restored: { ...providerObservation, id: 'restored', status: 'DEPLOYING', snapshotId: 'snapshot', meta: { commitHash: reviewedSha, reason: 'rollback' } },
    'another deployment': { ...providerObservation, id: 'pushed', status: 'BUILDING', snapshotId: 'other', meta: { commitHash: 'b'.repeat(40), reason: 'deploy' } },
    // An earlier rollback to the same version was already the latest one.
    'nothing new': { ...providerObservation, id: 'current', snapshotId: 'snapshot', meta: { commitHash: reviewedSha, reason: 'rollback' } },
  }[outcome];
  const http = createPluginHttpFixture({ async request(request) {
    expect(request.credentialBinding).toMatchObject({ purpose: 'cloud-api' });
    const payload = JSON.parse(new TextDecoder().decode(request.body)) as GraphqlRequest;
    requests.push(payload);
    const data = payload.query.includes('deploymentRollback') ? { deploymentRollback: outcome !== 'refused' }
      : payload.query.includes('ReadDeployment') ? { deployment: { ...providerObservation, snapshotId: 'snapshot' },
          serviceInstance: { ...railwayServiceInstance, latestDeployment: { id: 'current' } } }
        : { serviceInstance: { ...railwayServiceInstance, latestDeployment: latest } };
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ data })) };
  } });
  const input = { ...lifecycle, priorDeployment: { environmentId: 'environment', deploymentId: 'prior',
    expectedRevision: 1, providerDeploymentId: nativeDeploymentId } };
  const io = { http, signal: new AbortController().signal, now: () => 42 };
  const result = runRailwayHostedDeployment('rollback', input, io);
  if (outcome === 'refused') await expect(result).rejects.toMatchObject({ code: 'provider_request_failed', retryable: false });
  else if (outcome === 'restored') await expect(result).resolves.toEqual({ v: 1, state: 'running', providerDeploymentId: 'restored',
    builtSha: reviewedSha, observedAtMs: 42 });
  else await expect(result).resolves.toEqual({ v: 1, state: 'outcome_unknown', observedAtMs: 42 });
  expect(requests.filter(({ query }) => query.startsWith('mutation'))).toEqual([
    { query: expect.stringContaining('deploymentRollback(id: $id)'), variables: { id: nativeDeploymentId } }]);
});

it('refuses rollback of a Railway deployment from another service before sending a mutation', () => withVendor(() => ({
  data: { deployment: { ...providerObservation, serviceId: 'other-service' } },
}), async (kit, requests) => {
  await expect(kit.invokeAction('rollback', { ...lifecycle, priorDeployment: { environmentId: 'environment', deploymentId: 'prior',
    expectedRevision: 1, providerDeploymentId: nativeDeploymentId } })).rejects.toMatchObject({ code: 'target_mismatch' });
  expect(requests).toEqual([{ query: expect.stringContaining('ReadDeployment'), variables: expect.objectContaining({ id: nativeDeploymentId }) }]);
}));

it.each([
  ['Not Authorized', null, 'provider_request_failed', 'railway_graphql_access_denied'],
  ['Commit not found', null, 'provider_request_failed', 'railway_commit_not_found'],
  ['Unexpected database error', null, 'outcome_unknown', 'railway_graphql_unavailable'],
  ['Not Authorized', { serviceInstanceDeploy: 'partial-deploy' }, 'outcome_unknown', 'railway_graphql_unavailable'],
])('settles one Railway Deploy response for %s with data %j', (message, data, code, errorCode) => withVendor(() => ({
  data,
  errors: [{ message, extensions: { code: 'INTERNAL_SERVER_ERROR' } }],
}), async (kit, requests) => {
  await expect(kit.invokeAction('deploy', deploy)).rejects.toMatchObject({
    code,
    data: { retryable: false, failureCause: {
      phase: 'deployment.railway.send', errorCode, nativeErrorCode: 'INTERNAL_SERVER_ERROR', httpStatus: 200,
    } },
  });
  expect(requests).toHaveLength(1);
}));

it.each([
  [null, 'provider_request_failed', 'railway_invalid_request'],
  [{ serviceInstanceDeployV2: nativeDeploymentId }, 'outcome_unknown', 'railway_graphql_unavailable'],
])('distinguishes Railway deploy validation refusal from partial data %j', (data, code, errorCode) => withVendor(() => ({
  data,
  errors: [{ message: 'Invalid input', extensions: { code: 'BAD_USER_INPUT' } }],
}), async (kit, requests) => {
  await expect(kit.invokeAction('deploy', deploy)).rejects.toMatchObject({
    code,
    data: { retryable: false, failureCause: {
      phase: 'deployment.railway.send', errorCode, nativeErrorCode: 'BAD_USER_INPUT', httpStatus: 200,
    } },
  });
  expect(requests).toHaveLength(1);
}));

it('preserves uncertainty when the exact deployment response exceeds the host limit', () => withVendor(() => {
  throw new PluginError({ code: 'plugin_fetch_response_too_large' });
}, async (kit, requests) => {
  await expect(kit.invokeAction('deploy', deploy)).rejects.toMatchObject({
    code: 'outcome_unknown',
    data: { failureCause: { errorCode: 'plugin_fetch_response_too_large' } },
  });
  expect(requests).toHaveLength(1);
}));

it('reports a repository mismatch during link inspection despite access to the requested repo', () => withVendor(() => ({ data: {
  serviceInstance: { ...railwayServiceInstance, source: { repo: 'other/backend', image: null } },
  gitHubRepoAccessAvailable: { hasAccess: true, isPublic: false },
} }), async (kit, requests) => {
  await expect(kit.invokeAction('targets-inspect-v1', { ...base, repository })).resolves.toMatchObject({
    repositoryAccess: { status: 'needsGitAccess', repository,
      grantUrl: 'https://docs.railway.com/services#deploying-from-a-github-repo' },
  });
  expect(requests).toHaveLength(1);
  expect(requests[0]?.query.trim().startsWith('query')).toBe(true);
}));

it.each([true, false])('projects the service address only while this deployment is serving (%s)', serving => withVendor(() => ({ data: {
  deployment: providerObservation, serviceInstance: { ...railwayServiceInstance,
    activeDeployments: [{ id: serving ? nativeDeploymentId : 'different-deployment' }],
    domains: { serviceDomains: [{ domain: 'backend.up.railway.app', syncStatus: 'ACTIVE' }] } },
} }), async (kit, requests) => {
  const result = await kit.invokeAction('observe', { ...lifecycle, providerDeploymentId: nativeDeploymentId });
  expect(result).toMatchObject({ state: 'succeeded', builtSha: reviewedSha, providerDeploymentId: nativeDeploymentId });
  if (serving) expect(result).toMatchObject({ urls: ['https://backend.up.railway.app'], builtInUrls: ['https://backend.up.railway.app'] });
  else expect(result).not.toHaveProperty('urls');
  expect(requests).toHaveLength(1);
}));

it('never calls a version failed because Railway replaced it with another one', () => withVendor(() => ({ data: {
  deployment: { ...providerObservation, status: 'REMOVED' },
  serviceInstance: { ...railwayServiceInstance, activeDeployments: [{ id: 'different-deployment' }] },
} }), async kit => {
  const result = await kit.invokeAction('observe', { ...lifecycle, providerDeploymentId: nativeDeploymentId, operation: 'deploy' });
  expect(result).toMatchObject({ state: 'cancelled', providerDeploymentId: nativeDeploymentId });
  expect(result).not.toHaveProperty('failureCause');
}));

it.each(['FAILED', 'CRASHED', 'SKIPPED', 'REMOVED'])(
  'settles a retained Railway attempt with terminal status %s and its native reason', status => withVendor(() => ({ data: {
    deployment: { ...providerObservation, status },
    serviceInstance: { ...railwayServiceInstance, activeDeployments: [] },
  } }), async (kit, requests) => {
    await expect(kit.invokeAction('observe', { ...lifecycle, providerDeploymentId: nativeDeploymentId, operation: 'deploy' }))
      .resolves.toMatchObject({ state: 'failed', providerDeploymentId: nativeDeploymentId,
        failureCause: { phase: 'deployment.railway.observe', nativeErrorCode: status } });
    expect(requests).toHaveLength(1);
  }),
);

it.each([true, false])('cancels the retained hosted deployment and reports Railway’s result (acknowledged: %s)', async acknowledged => {
  const requests: GraphqlRequest[] = [];
  const http = createPluginHttpFixture({ async request(request) {
    const payload = JSON.parse(new TextDecoder().decode(request.body)) as GraphqlRequest;
    requests.push(payload);
    const data = payload.query.includes('deploymentCancel') ? { deploymentCancel: acknowledged }
      : { deployment: providerObservation };
    return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify({ data })) };
  } });
  await expect(runRailwayHostedDeployment('cancel', { ...lifecycle, operation: 'deploy', providerDeploymentId: nativeDeploymentId },
    { http, signal: new AbortController().signal, now: () => 42 }))
    .resolves.toMatchObject({ state: acknowledged ? 'cancelled' : 'succeeded', providerDeploymentId: nativeDeploymentId });
  expect(requests.filter(({ query }) => query.startsWith('mutation'))).toEqual([
    { query: expect.stringContaining('deploymentCancel(id: $id)'), variables: { id: nativeDeploymentId } },
  ]);
});

it('settles an acknowledged cancellation of a queued deployment without waiting for its record', () =>
  withVendor(request => request.query.includes('deploymentCancel') ? { data: { deploymentCancel: true } }
    : { data: null, errors: [{ message: 'Deployment not found' }] },
    async (kit, requests) => {
      await expect(kit.invokeAction('cancel', { ...lifecycle, providerDeploymentId: nativeDeploymentId }))
        .resolves.toMatchObject({ state: 'cancelled', providerDeploymentId: nativeDeploymentId });
      expect(requests.map(request => request.variables)).toEqual([{ id: nativeDeploymentId }]);
    }));

it('reads the exact retained deployment when cancellation was declined', () =>
  withVendor(request => ({ data: request.query.includes('deploymentCancel') ? { deploymentCancel: false }
    : { deployment: providerObservation } }), async (kit, requests) => {
    await expect(kit.invokeAction('cancel', { ...lifecycle, providerDeploymentId: nativeDeploymentId }))
      .resolves.toMatchObject({ state: 'succeeded', providerDeploymentId: nativeDeploymentId });
    expect(requests).toHaveLength(2);
    expect(requests[0]?.query).toContain('deploymentCancel');
    expect(requests.map(request => request.variables)).toEqual([{ id: nativeDeploymentId }, { id: nativeDeploymentId }]);
  }));

it('settles an acknowledged environment-scoped deletion without another read', () => withVendor(() => ({
  data: { serviceDelete: true },
}), async (kit, requests) => {
  await expect(kit.invokeAction('teardown', { ...lifecycle, operation: 'teardown' }))
    .resolves.toMatchObject({ state: 'succeeded', providerResourceAbsent: true });
  expect(requests).toHaveLength(1);
  expect(requests[0]?.variables).toEqual({ id: coordinates.serviceId, environmentId: coordinates.environmentId });
}));

it('settles service removal from one Environment inventory read after a negative acknowledgement', () => withVendor(request => {
  if (request.query.includes('serviceDelete')) return { data: { serviceDelete: false } };
  return { data: { environment: { id: coordinates.environmentId, projectId: coordinates.projectId,
    serviceInstances: { edges: [{ node: { serviceId: 'other-service', serviceName: 'Other', deletedAt: null } }],
      pageInfo: { hasNextPage: false, endCursor: null } } } } };
}, async (kit, requests) => {
  await expect(kit.invokeAction('teardown', { ...lifecycle, operation: 'teardown' }))
    .resolves.toMatchObject({ state: 'succeeded', providerResourceAbsent: true });
  expect(requests).toHaveLength(2);
  expect(requests[0]?.variables).toEqual({ id: coordinates.serviceId, environmentId: coordinates.environmentId });
  expect(requests[1]?.variables).toMatchObject({ projectId: coordinates.projectId, environmentId: coordinates.environmentId });
}));

it('retains Railway’s documented GraphQL failure code on an unconfirmed deletion', () => withVendor(() => ({
  data: null,
  errors: [{ message: 'Never expose this vendor message', extensions: { code: 'INTERNAL_SERVER_ERROR' } }],
}), async (kit, requests) => {
  const failure = await kit.invokeAction('teardown', { ...lifecycle, operation: 'teardown' }).catch(error => error);
  expect(failure).toMatchObject({
    code: 'outcome_unknown',
    data: { failureCause: { phase: 'deployment.railway.teardown.send', errorCode: 'railway_graphql_unavailable',
      nativeErrorCode: 'INTERNAL_SERVER_ERROR', httpStatus: 200 } },
  });
  expect(failure.message).not.toContain('Never expose this vendor message');
  expect(requests).toHaveLength(1);
}));

it('leaves a lost deletion reply unknown and observes the selected instance without repeating the delete', () => withVendor(request => {
  if (request.query.includes('serviceDelete')) throw new Error('Connection closed after the request was sent');
  return { data: { environment: { id: coordinates.environmentId, projectId: coordinates.projectId,
    serviceInstances: { edges: [{ node: { serviceId: 'other-service', serviceName: 'Other', deletedAt: null } }],
      pageInfo: { hasNextPage: false, endCursor: null } } } } };
}, async (kit, requests) => {
  await expect(kit.invokeAction('teardown', { ...lifecycle, operation: 'teardown' })).rejects.toMatchObject({
    code: 'outcome_unknown',
    data: { failureCause: { phase: 'deployment.railway.teardown.send', errorCode: 'railway_unavailable' } },
  });
  expect(requests).toHaveLength(1);
  await expect(kit.invokeAction('observe', { ...lifecycle, operation: 'teardown' }))
    .resolves.toMatchObject({ state: 'succeeded', providerResourceAbsent: true });
  expect(requests).toHaveLength(2);
  expect(requests[1]?.variables).toMatchObject({ projectId: coordinates.projectId, environmentId: coordinates.environmentId });
}));

it('leaves service removal uncertain when a later Environment inventory page contains the service', () => withVendor(request => {
  if (request.query.includes('serviceDelete')) return { data: { serviceDelete: false } };
  return { data: { environment: { id: coordinates.environmentId, projectId: coordinates.projectId,
    serviceInstances: { edges: [{ node: { serviceId: request.variables.after === null ? 'other-service' : coordinates.serviceId, serviceName: 'Service', deletedAt: null } }],
      pageInfo: { hasNextPage: request.variables.after === null, endCursor: 'next-page' } } } } };
}, async (kit, requests) => {
  await expect(kit.invokeAction('teardown', { ...lifecycle, operation: 'teardown' }))
    .rejects.toMatchObject({ code: 'outcome_unknown' });
  expect(requests).toHaveLength(3);
  expect(requests.slice(1).map(request => request.variables)).toEqual([null, 'next-page'].map(after => ({
    projectId: coordinates.projectId, environmentId: coordinates.environmentId, after,
  })));
}));

it('refuses an existing-resource Create without a Railway write', () => withVendor(() => ({ data: {} }), async (kit, requests) => {
  const { providerIdentity: _existing, ...input } = base;
  await expect(kit.invokeAction('service-create', { ...input, sourceMethod: 'gitIntegration', existingResource: true,
    providerAccountId: coordinates.projectId, providerEnvironment: { kind: 'native',
      selection: { projectId: coordinates.projectId, environmentId: coordinates.environmentId } },
    requestKey: 'create', resourceName: 'Backend', repository, productionBranch: 'main' }))
    .rejects.toMatchObject({ code: 'unsupported_action' });
  expect(requests).toHaveLength(0);
}));

it('creates a Git-connected service with a 32-character display name and rejects longer names before sending', () => withVendor(({ variables }) => ({
  data: { serviceCreate: { id: coordinates.serviceId, projectId: coordinates.projectId,
    name: (variables.input as { name: string }).name } },
}), async (kit, requests) => {
  const { providerIdentity: _existing, ...input } = base;
  const resourceName = 'Backend API '.padEnd(32, 'x');
  const create = { ...input, sourceMethod: 'gitIntegration',
    providerAccountId: coordinates.projectId, providerEnvironment: { kind: 'native',
      selection: { projectId: coordinates.projectId, environmentId: coordinates.environmentId } },
    requestKey: 'create', resourceName, repository, productionBranch: 'feature/backend' };
  await expect(kit.invokeAction('service-create', create))
    .resolves.toMatchObject({ providerIdentity, providerEnvironment, repositoryAccess: { status: 'ready', repository } });
  await expect(kit.invokeAction('service-create', { ...create, resourceName: resourceName + 'x' }, { surface: 'agent' }))
    .rejects.toMatchObject({ code: 'plugin_action_input_schema_invalid' });
  expect(requests).toHaveLength(1);
  expect(requests[0]?.query).toContain('serviceCreate');
  expect(requests[0]?.variables).toEqual({ input: { projectId: coordinates.projectId,
    environmentId: coordinates.environmentId, name: resourceName, source: { repo: repository.repository },
    branch: 'feature/backend' } });
}));

it('creates the named project and its Git-connected service in one reviewed Create', () =>
  withVendor(({ query }) => ({ data: query.includes('projectCreate')
    ? { projectCreate: { id: 'orders-project', name: 'Orders', workspaceId: 'orders-team',
      environments: { edges: [{ node: { id: 'orders-production', name: 'production' } }] } } }
    : { serviceCreate: { id: 'orders-service', projectId: 'orders-project', name: 'Backend' } },
  }), async (kit, requests) => {
    const { providerIdentity: _existing, ...input } = base;
    await expect(kit.invokeAction('service-create', { ...input, sourceMethod: 'gitIntegration',
      providerAccountId: 'orders-team', providerEnvironment: { kind: 'native', selection: { kind: 'newProject', projectName: 'Orders' } },
      requestKey: 'create', resourceName: 'Backend', repository, productionBranch: 'feature/backend' }))
      .resolves.toMatchObject({
        providerIdentity: { providerAccountId: 'orders-project', providerEnvironment: 'orders-production', providerResourceId: 'orders-service' },
        providerEnvironment: { kind: 'native', selection: { projectId: 'orders-project', environmentId: 'orders-production', serviceId: 'orders-service' } },
      });
    expect(requests.map(request => request.variables)).toEqual([
      { input: { name: 'Orders', workspaceId: 'orders-team' } },
      { input: { projectId: 'orders-project', environmentId: 'orders-production', name: 'Backend',
        source: { repo: repository.repository }, branch: 'feature/backend' } },
    ]);
  }));

it('creates a reviewed project and returns the project and default environment as picker choices', () =>
  withVendor(() => ({ data: { projectCreate: { id: 'orders', name: 'Orders', workspaceId: 'team',
    baseEnvironment: null, environments: { edges: [{ node: { id: 'production', name: 'production' } }] } } } }), async (kit, requests) => {
    const { credentialRef, credentialPrincipal } = base;
    await expect(kit.invokeAction('project-create', { credentialRef, credentialPrincipal, name: 'Orders', workspaceId: 'team' }))
      .resolves.toEqual({ project: { id: 'orders', name: 'Orders' }, environment: { id: 'production', name: 'production' },
        environmentSelection: { kind: 'native', selection: { projectId: 'orders', environmentId: 'production' } } });
    expect(requests.map(request => request.variables)).toEqual([{ input: { name: 'Orders', workspaceId: 'team' } }]);
  }));

it('preserves a Railway project limit refusal without exposing vendor prose', () =>
  withVendor(() => ({ errors: [{ message: 'Private vendor details', extensions: { code: 'PROJECT_LIMIT_REACHED' } }] }),
    async (kit) => {
      const { credentialRef, credentialPrincipal } = base;
      await expect(kit.invokeAction('project-create', { credentialRef, credentialPrincipal, name: 'Orders', workspaceId: 'team' }))
        .rejects.toMatchObject({
          code: 'railway_plan_limit',
          data: { retryable: false, failureCause: {
            phase: 'deployment.railway.project.create', httpStatus: 200, nativeErrorCode: 'PROJECT_LIMIT_REACHED',
          } },
        });
    }));
