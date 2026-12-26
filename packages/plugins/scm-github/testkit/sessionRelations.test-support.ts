import { PluginHostAccessRequestV2Schema } from '@happier-dev/protocol';
import { parsePluginManifest, type PluginTestkitManifest } from '@happier-dev/plugin-sdk/manifest';
import type { JsonValue, PluginServices } from '@happier-dev/plugin-sdk';
import { createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import { createInMemoryAccountCollection } from '@happier-dev/plugin-sdk/collections';
import { createTriageSourceV1Fixture } from '@happier-dev/triage-protocol/testing/v1';
import { GITHUB_TEST_ACCOUNT, createStubGithubTransport, githubChecksBatchResponse } from '../src/triage/testkit/githubTriage.test-support.js';
import { GITHUB_PULL_REQUEST_RESPONSE, GITHUB_REPOSITORY_RESPONSE } from '../src/triage/__fixtures__/githubResponses.js';
import { GITHUB_PLUGIN } from '../src/manifest.js';
import { encodeGithubTriageConfiguration } from '../src/triage/configuration.js';
import { buildGithubEntryLocator } from '../src/triage/locator.js';
import { toTriageLocator } from '../src/triage/mapping/protocol.js';
import { GITHUB_CONNECTED_ACCOUNT_ID } from '../src/observations/githubProviderContracts.js';
import { CHANNELS_PLUGIN } from '../../channels/src/manifest.js';
import * as collections from '../../channels/src/collections.js';
import { MemoryCollection } from '../../channels/src/testkit/memoryCollection.js';
import { channelsOperationOnlyTargetedContributionsFixture } from '../../channels/src/testkit/operationOnlyTargetedContributionsFixture.js';

/** Real registered GitHub → Channels writes; only HTTP, credentials, host
 * Session reads and Account persistence are supplied at their system boundaries. */
export async function createGithubSessionRelationTestkit(options: Readonly<{ refuseRepositoryRead?: boolean; sessionWorkspace?: 'none' | 'other-repository' }> = {}) {
  const transport = createStubGithubTransport({ respond: request => {
    const path = new URL(request.url).pathname;
    if (path === '/repositories/4210') return options.refuseRepositoryRead
      ? { status: 403, headers: { 'x-github-request-id': 'github-repository-read-403' }, body: { message: 'Forbidden' } }
      : { status: 200, body: GITHUB_REPOSITORY_RESPONSE };
    if (path === '/user') return { status: 200, body: { id: 99, login: 'fixture-user' } };
    if (path === '/search/users') return { status: 200, body: { items: [{ id: 99, login: 'fixture-user', type: 'User' }] } };
    if (path.endsWith('/issues/comments') || path.endsWith('/sub_issues') || path.endsWith('/blocked_by')) return { status: 200, body: [] };
    if (path.endsWith('/parent')) return { status: 404, body: {} };
    if (path.endsWith('/issues/1284')) return { status: 200, body: { ...GITHUB_PULL_REQUEST_RESPONSE, pull_request: {} } };
    if (path.endsWith('/pulls/1284')) return { status: 200, body: GITHUB_PULL_REQUEST_RESPONSE };
    if (path.endsWith('/graphql')) return githubChecksBatchResponse(request);
    return undefined;
  } });
  const providerServices = { http: transport.context.services.http, connectedAccounts: transport.context.services.connectedAccounts };
  const placement = (pluginId: string) => () => options.sessionWorkspace === 'none' ? null
    : { pluginId, machineId: 'relation-machine', materializationId: `${pluginId}-fixture` };
  const provider = await createPluginTestkit({ manifest: GITHUB_PLUGIN.manifest, module: GITHUB_PLUGIN,
    resolveCurrentPluginMaterializationRef: placement(GITHUB_PLUGIN.manifest.id), services: providerServices });
  const state = Object.assign(new MemoryCollection<Record<string, JsonValue>>(), {
    identityTag: createInMemoryAccountCollection({ definition: collections.CHANNEL_STATE_COLLECTION,
      pluginId: CHANNELS_PLUGIN.manifest.id }).collection.identityTag,
  });
  const deliveries = new MemoryCollection<Record<string, JsonValue>>();
  await state.put({ id: collections.CHANNEL_STATE_FIXED_ROW_ID.connectionIdentityKey,
    [collections.CHANNEL_STATE_FIELD.recordKind]: collections.CHANNEL_STATE_RECORD_KIND.connectionIdentityKey,
    v: 1, payload: { connectionIdentityKey: 'A'.repeat(43) } }, { expectedRevision: 'absent' });
  let daemon: Awaited<ReturnType<typeof createPluginTestkit>> | undefined;
  const coreServices = {
      get targetedContributions() {
        return daemon && channelsOperationOnlyTargetedContributionsFixture(daemon, undefined, [GITHUB_PLUGIN.manifest]);
      },
      storage: { account: { collection: (definition: { id: string }) => {
        if (definition.id === collections.CHANNEL_STATE_COLLECTION.id) return state;
        if (definition.id === collections.CHANNEL_DELIVERIES_COLLECTION.id) return deliveries;
        throw new Error(`Unexpected Channels Collection ${definition.id}`);
      } } } as unknown as PluginServices['storage'],
      settings: { forScope: (scope) => ({ snapshot: async () => ({ scope, revision: '1', values: {} }),
        get: async () => null, describe: () => [], watch: () => ({ dispose() {} }),
        set: async () => { throw new Error('Linking must not mutate Settings'); },
        reset: async () => { throw new Error('Linking must not mutate Settings'); } }) } satisfies NonNullable<PluginServices['settings']>,
      actions: { execute: async (actionId: string, input: JsonValue) => {
        const sessionId = input !== null && typeof input === 'object' && 'sessionId' in input ? input.sessionId : undefined;
        if (actionId === 'session.targets.resolve') return { coverage: 'complete', addresses: [{
          serverId: 'srv_plugin_testkit', sessionId: input !== null && typeof input === 'object' && 'target' in input ? input.target : sessionId,
        }], error: null };
        if (actionId === 'session.transcript.get') return { ok: true, projection: 'externalShareableV1', sessionId,
          items: [], scannedThroughSeq: 0, hasMore: false };
        if (actionId === 'session.status.get' && options.sessionWorkspace === 'none') return { session: { id: sessionId } };
        if (actionId === 'session.status.get') return { session: { id: sessionId }, acceptedWorkspace: {
          checkout: { serverId: 'srv_plugin_testkit', workspaceId: 'workspace-1', machineId: 'relation-machine', rootPath: '/accepted/repo' },
          repository: { kind: 'github', deployment: 'https://github.com', repository: options.sessionWorkspace === 'other-repository' ? 'other-org/other-repo' : 'octo-org/example-app' },
        } };
        throw new Error(`Unexpected host Action ${actionId}`);
      } } as unknown as PluginServices['actions'],
  };
  daemon = await createPluginTestkit({
    manifest: CHANNELS_PLUGIN.manifest, module: CHANNELS_PLUGIN, targetedContributionContributors: [provider],
    resolveCurrentPluginMaterializationRef: placement(CHANNELS_PLUGIN.manifest.id),
    services: coreServices,
  });
  const core = await createPluginTestkit({
    manifest: CHANNELS_PLUGIN.manifest, module: CHANNELS_PLUGIN, actionTargets: [daemon],
    resolveCurrentPluginMaterializationRef: placement(CHANNELS_PLUGIN.manifest.id),
    services: coreServices,
  });
  // The second host loads the actual portable artifact with its cold Account declarations.
  const parsed = parsePluginManifest(GITHUB_PLUGIN.manifest);
  if (!parsed.ok) throw new Error('The GitHub plugin manifest did not parse');
  const { brand: _brand, contributes: { actions, connectedAccountDescriptors, targetedPluginContributions }, hostAccess, ...manifest } = parsed.manifest;
  const accountActions = actions.filter(action => action.execution.target === 'account');
  const required = hostAccess.required.filter(grant => grant.capability !== 'process').map(grant => {
    if (grant.capability !== 'network') return grant;
    const network = PluginHostAccessRequestV2Schema.parse(grant);
    if (network.capability !== 'network') throw new Error('Expected the GitHub network grant');
    const targets = network.scope.targets.filter(target => target.kind !== 'scmProviderOrigin');
    return { ...grant, scope: { ...network.scope, targets } };
  });
  const accountManifest: PluginTestkitManifest = { ...manifest,
    hostAccess: { required },
    contributes: {
      actions: accountActions,
      ...(connectedAccountDescriptors === undefined ? {} : { connectedAccountDescriptors }),
      // Triage reaches the source through its Account operations; preparing a review checkout stays on a Machine.
      targetedPluginContributions: targetedPluginContributions.filter(entry => entry.target.pluginId === 'happier.triage')
        .map(entry => ({ ...entry, operations: Object.fromEntries(Object.entries(entry.operations)
          .filter(([, localId]) => accountActions.some(action => action.id === localId))) })),
    },
  };
  const nativeCredential = provider.registration('connectedAccountDescriptors', GITHUB_CONNECTED_ACCOUNT_ID);
  if (!nativeCredential) throw new Error('Missing GitHub connected-account fixture registration');
  const source = await createPluginTestkit({ manifest: accountManifest,
    module: { activate(api) { api.connectedAccounts.register(GITHUB_CONNECTED_ACCOUNT_ID, nativeCredential); },
      activateAccount: GITHUB_PLUGIN.activateAccount },
    actionTargets: [core], resolveCurrentPluginMaterializationRef: placement(GITHUB_PLUGIN.manifest.id), services: providerServices });
  const invokeBinding = (localId: string, input: JsonValue, signal?: AbortSignal) => core.invokeAction(localId, input, {
    surface: 'plugin', ...(signal === undefined ? {} : { signal }),
  });
  const seed = createTriageSourceV1Fixture().configuredInstance;
  const token = encodeGithubTriageConfiguration({ v: 1, selection: { kind: 'selected', unitIds: ['octo-org/example-app'] } });
  if (token === null) throw new Error('Invalid configured GitHub fixture');
  const instance = { ...seed, instance: { ...seed.instance, source: { pluginId: GITHUB_PLUGIN.manifest.id, localId: 'github-forge' } },
    binding: { purpose: 'github-connected-account', account: GITHUB_TEST_ACCOUNT }, localInstanceKey: 'github.com', configuration: { v: 1 as const, token } };
  const localRef = { kindId: 'pull-request', collisionScope: 'github:4210', entryId: '1284' };
  const locator = buildGithubEntryLocator({ owner: 'octo-org', name: 'example-app', entryNumber: localRef.entryId,
    webUrl: 'https://github.com/octo-org/example-app/pull/1284' });
  if (locator === null) throw new Error('Invalid GitHub entry fixture');
  return { source, invokeBinding, instance, localRef, locator: toTriageLocator(locator), state, transport,
    async dispose() { await source.dispose(); await core.dispose(); await daemon.dispose(); await provider.dispose(); } };
}
