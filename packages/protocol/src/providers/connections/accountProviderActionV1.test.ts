import { describe, expect, it } from 'vitest';
import { OPENROUTER_PROVIDER_CONTRIBUTION } from '../../../../plugins/openrouter/src/provider/contribution.js';
import { KILO_GATEWAY_PROVIDER_CONTRIBUTION } from '../../../../plugins/kilo/src/provider/contribution.js';
import { DEEPSEEK_PROVIDER_CONTRIBUTION } from '../../../../plugins/deepseek/src/provider/contribution.js';
import { OLLAMA_PROVIDER_CONTRIBUTION } from '../../../../plugins/ollama/src/provider/contribution.js';
import { CLIPROXYAPI_PROVIDER_CONTRIBUTION } from '../../../../plugins/cliproxyapi/src/provider/contribution.js';
import { ProviderContributionV1Schema } from '../contributions/v1.js';
import { PROVIDER_ACTION_INPUT_SCHEMAS_V1, PROVIDER_ACTION_OUTPUT_SCHEMAS_V1, parseProviderActionRequestV1 } from '../providerActionsV1.js';
import { ProviderConnectionV1Schema } from './v1.js';
import { ProviderConnectionIdSchema } from '../ids.js';
import { CustomProviderTemplateV1Schema } from './customTemplateV1.js';
import { createAccountProviderActionExecuteV1, describeAccountProviderConnectionsV1, findAccountProviderConnectionForAgentV1, listAccountCustomProviderBearerConnectionsV1,
  resolveAccountCustomProviderBearerV1, type AccountProviderDeclarationV1 } from './accountProviderActionV1.js';
import { createProviderErrorV1 } from '../errors.js';
import { refuseActionOnSessionWithoutRequesterSignInV1 } from '../../auth/restrictedMachineCredentialScope.js';
import { normalizeCustomProviderTemplateV1 } from './normalizeCustomTemplateV1.js';
import { OPENAI_REALTIME_PROVIDER_WIRE_PROTOCOL_V1 } from '../capabilities/v1.js';
import { formatSharedSavedSecretRefV1 } from '../../account/settings/savedSecretReferenceV1.js';
import { DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, type ProviderConnectionsCatalogV1 } from './connectionRowsV1.js';
import { serializeModelVisibilityRefV1 } from '../selection/v1.js';
import { parseProviderSettingsV1Narrow } from '../settings/v1.js';
import { createActionExecutor, type ActionExecutorDeps } from '../../actions/actionExecutor.js';
import { normalizeActionsSettingsV1 } from '../../actions/actionSettings.js';
import { getActionSpec } from '../../actions/actionSpecs.js';
import { createProviderActionExecuteV1 } from '../executeProviderActionV1.js';
import { budgetInlineCompletionContext } from '../../models/descriptor.js';
import { changesNothingAtProviderEndpointV1, prepareProviderEndpointPolicyReviewFromViewV1 } from './endpointPolicyReviewV1.js';
import { prepareApprovalRequest } from '../../actions/executor/approvalPreparation.js';
import { describeApprovalActionFields } from '../../actions/actionApprovalPresentation.js';
import { createProviderDiscoveryCandidateIdV1 } from '../detection/v1.js';
import { addRecipientsToShareStatementV1 } from '../../teams/shareStatementV1.js';
import { createTeamCredentialShareStoreV1, projectTeamCredentialShareSourceV1 } from '../../teams/credentials/shareRecordV1.js';
import { ApprovalRequestV2Schema, type ApprovalRequest } from '../../approvals/approvalRequestV1.js';
import { SessionInputAdmissionResultV1Schema } from '../../sessions/messages/sessionInputAdmission.js';

const fixtureSource = new URL('../../../../tests/src/testkit/actionExecutorBoundary.ts', import.meta.url).href;
const { createActionExecutorBoundaryFixture }: {
  createActionExecutorBoundaryFixture(overrides: Partial<ActionExecutorDeps>): ActionExecutorDeps;
} = await import(fixtureSource);

// An in-memory Account-row transport boundary; all domain operations and output admission are real.
function accountRow(catalog: ProviderConnectionsCatalogV1 = DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
  readAgentProviderRequirements?: Parameters<typeof createAccountProviderActionExecuteV1>[0]['readAgentProviderRequirements'],
  probe?: Parameters<typeof createAccountProviderActionExecuteV1>[0]['probe']) {
  let current = catalog;
  let revision = 1;
  let writes = 0;
  let reads = 0;
  const declarationReads: unknown[][] = [];
  let outcome: 'updated' | 'conflict' | 'outcome_unknown' = 'updated';
  let beforeWrite: (() => void) | null = null;
  let definitions: readonly AccountProviderDeclarationV1[] = [{ contributionKey: 'happier.provider.deepseek/deepseek',
    definition: ProviderContributionV1Schema.parse(DEEPSEEK_PROVIDER_CONTRIBUTION), provenance: 'first_party' as const }];
  const execute = createAccountProviderActionExecuteV1({ assertCurrent() {}, now: () => 10,
    readCatalog: async () => { reads++; return { status: 'ready', revision, catalog: current }; },
    readDefinitions: async (...args: unknown[]) => { declarationReads.push(args); return definitions; },
    readAgentProviderRequirements, probe,
    writeCatalog: async input => {
      expect(input.expectedRevision).toBe(revision);
      const callback = beforeWrite;
      beforeWrite = null;
      callback?.();
      writes++;
      if (outcome === 'conflict') return { status: outcome };
      current = input.catalog; revision++;
      if (outcome === 'outcome_unknown') throw Object.assign(new Error('Lost receipt'), { code: outcome });
      return { status: outcome };
    },
  });
  return { execute, declarationReads, get catalog() { return current; }, get revision() { return revision; }, get writes() { return writes; }, get reads() { return reads; },
    beforeNextWrite(callback: () => void) { beforeWrite = callback; },
    setOutcome(value: typeof outcome) { outcome = value; }, clearDefinitions() { definitions = []; },
    setDefinitions(value: readonly AccountProviderDeclarationV1[]) { definitions = value; } };
}

describe('shared Provider Account Action producer', () => {
  it.each([
    ['happier.provider.openrouter/openrouter', OPENROUTER_PROVIDER_CONTRIBUTION, '/api/v1/models/user'],
    ['happier.provider.kilo/kilo-gateway', KILO_GATEWAY_PROVIDER_CONTRIBUTION, '/api/v1/models'],
  ] as const)('observes %s through the saved Account grant when Models opens', async (contributionKey, definition, path) => {
    const savedSecretId = formatSharedSavedSecretRefV1('catalog-key');
    const connectionId = 'pc_catalog_demand';
    const refusal = createProviderErrorV1('provider_endpoint_unauthorized', { connectionId });
    let requests = 0;
    let refused = false;
    const row = accountRow(DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, undefined, async request => {
      requests++;
      expect(request).toMatchObject({ connectionId, contributionKey, primary: { path }, credentials: [{ savedSecretId }] });
      return refused ? { status: 'error', error: refusal } : { status: 'success', models: [{ id: 'vendor/discovered' }] };
    });
    row.setDefinitions([{ contributionKey, definition: ProviderContributionV1Schema.parse(definition), provenance: 'first_party' }]);
    const person = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', contributionKey, connectionId, displayName: 'Catalog', savedSecretId, enable: true,
    }), person)).toMatchObject({ ok: true, result: { status: 'success', connection: { connectionId } } });

    const list = parseProviderActionRequestV1('providers.models.list', { connectionId });
    await expect(row.execute(list, {})).resolves.toMatchObject({ ok: true, result: { models: [] } });
    expect(requests).toBe(0);
    await expect(row.execute(list, person)).resolves.toMatchObject({ ok: true, result: {
      status: 'success', catalogObserved: true, models: [{ id: 'vendor/discovered', source: 'probe' }],
    } });
    refused = true;
    await expect(row.execute(list, person)).resolves.toMatchObject({ ok: true, result: { status: 'error', error: refusal } });
    expect(requests).toBe(2);
  });

  it('asks for a Machine for a saved catalog at a local address', async () => {
    const connectionId = 'pc_local_catalog';
    const row = accountRow(DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, undefined, async () => {
      throw new Error('An Account read must not contact a Machine-local endpoint');
    });
    const person = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
    const template = normalizeCustomProviderTemplateV1({
      name: 'Local catalog', protocol: 'openai-chat', baseUrl: 'http://127.0.0.1:8000/v1', catalog: 'probe',
    });
    await expect(row.execute(parseProviderActionRequestV1('providers.connections.create_custom', {
      action: 'createCustom', connectionId, template, savedSecretId: null, enable: true,
    }), person)).resolves.toMatchObject({ ok: true, result: { status: 'success' } });
    await expect(row.execute(parseProviderActionRequestV1('providers.models.list', { connectionId }), person))
      .resolves.toMatchObject({ ok: true, result: { status: 'error', error: { code: 'provider_machine_unavailable', action: 'retry' } } });
  });

  it('projects the saved OpenRouter model on personal picker demand and preserves failures beside the rows', async () => {
    const contributionKey = 'happier.provider.openrouter/openrouter';
    const connectionId = 'pc_catalog_demand';
    const modelId = 'nvidia/nemotron-3.5-lightning:free';
    const savedSecretId = formatSharedSavedSecretRefV1('catalog-key');
    const agentTargetKey = 'agent:happier.agent.opencode/opencode';
    const refusal = createProviderErrorV1('provider_endpoint_unauthorized', { connectionId });
    let requests = 0;
    let refused = false;
    const row = accountRow(DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, async () => ({
      acceptsProtocols: ['openai-chat'], required: {},
      credentialSupport: { supportsNoAuth: false, apiKeyTransports: [{ protocol: 'openai-chat',
        destination: { kind: 'httpHeader', names: 'anyValidated', formats: ['bearer'] } }] },
      authIsolation: { suppressConnectedServiceIds: [], ownedEnvKeys: [] }, materialization: 'spawnEnv',
      applyPolicy: 'restart_session', supportsFreeformModelIds: true,
    }), async request => {
      requests++;
      expect(request).toMatchObject({ connectionId, contributionKey, primary: { path: '/api/v1/models/user' },
        credentials: [{ savedSecretId }] });
      return refused ? { status: 'error', error: refusal } : { status: 'success', models: [{ id: modelId }] };
    });
    row.setDefinitions([{ contributionKey, definition: ProviderContributionV1Schema.parse(OPENROUTER_PROVIDER_CONTRIBUTION),
      provenance: 'first_party' }]);
    const person = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
    const passive = parseProviderActionRequestV1('providers.models.projection', { agentTargetKey });
    const picker = () => parseProviderActionRequestV1('providers.models.projection', { agentTargetKey, observeSavedCatalogs: true });
    await expect(row.execute(picker(), person)).resolves.toMatchObject({ ok: true, result: { status: 'success', groups: [] } });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', contributionKey, connectionId, displayName: 'Catalog', savedSecretId, enable: true,
    }), person)).toMatchObject({ ok: true, result: { status: 'success' } });
    await expect(row.execute(passive, person)).resolves.toMatchObject({ ok: true, result: { status: 'success', groups: [] } });
    await expect(row.execute(picker(), {})).resolves.toMatchObject({ ok: true, result: { status: 'success', groups: [] } });
    expect(requests).toBe(0);

    await expect(row.execute(picker(), person)).resolves.toMatchObject({ ok: true, result: { status: 'success', groups: [],
      hiddenSources: [{ connectionId, modelCount: 1, browsableGroup: { connectionId,
        rows: [{ ref: { agentTargetKey, providerConnectionId: connectionId, modelId } }],
      } }],
    } });
    expect(await row.execute(parseProviderActionRequestV1('providers.models.source_visibility.set', {
      action: 'setConnectionVisibility', connectionId, shown: true,
    }), person)).toMatchObject({ ok: true });
    await expect(row.execute(picker(), person)).resolves.toMatchObject({ ok: true, result: { status: 'success', groups: [{
      connectionId, rows: [{ ref: { agentTargetKey, providerConnectionId: connectionId, modelId }, sources: { probe: true },
        compatibility: { confirmed: true, result: { selectedProtocol: 'openai-chat' } } }],
    }] } });
    refused = true;
    await expect(row.execute(picker(), person)).resolves.toMatchObject({ ok: true, result: { status: 'success', groups: [],
      refreshFailures: [{ connectionId, error: refusal }],
    } });
    expect(requests).toBe(3);
    expect(row.writes).toBe(2);
  });

  it('describes the selected saved external binding on Account only after enablement', async () => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_deepseek',
      source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' },
      role: 'named', displayName: 'DeepSeek', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 });
    const agentTargetKey = 'agent:happier.agent.codex/codex';
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection] }, target =>
      target !== agentTargetKey ? null : {
        acceptsProtocols: ['openai-chat'], required: { streaming: true },
        credentialSupport: { supportsNoAuth: false, apiKeyTransports: [{ protocol: 'openai-chat',
          destination: { kind: 'httpHeader', names: 'anyValidated', formats: ['bearer'] } }] },
        authIsolation: { suppressConnectedServiceIds: [], ownedEnvKeys: [] }, materialization: 'spawnEnv',
        applyPolicy: 'restart_session', supportsFreeformModelIds: false,
      });
    const request = parseProviderActionRequestV1('providers.binding.status', { scope: 'account',
      connectionId: connection.id, agentTargetKey, modelId: 'deepseek-v4-pro' });
    expect(await row.execute(request, {})).toMatchObject({ ok: false, errorCode: 'provider_connection_disabled' });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.enabled.set', {
      action: 'setEnabled', scope: 'account', connectionId: connection.id, enabled: true,
    }), {})).toMatchObject({ ok: true });
    expect(await row.execute(request, {})).toMatchObject({ ok: true, result: { status: 'account_compatibility',
      compatibility: { selectedProtocol: 'openai-chat' } } });
  });

  it('names the saved connection an Agent can start through on one Machine, and none that is off, keyless or of another kind', async () => {
    const connectionId = 'pc_deepseek';
    const agentTargetKey = 'agent:happier.agent.codex/codex';
    const agentFor = (protocol: 'openai-chat' | 'ollama-native') => ({
      acceptsProtocols: [protocol], required: { streaming: true },
      credentialSupport: { supportsNoAuth: false, apiKeyTransports: [{ protocol,
        destination: { kind: 'httpHeader' as const, names: 'anyValidated' as const, formats: ['bearer' as const] } }] },
      authIsolation: { suppressConnectedServiceIds: [], ownedEnvKeys: [] }, materialization: 'spawnEnv' as const,
      applyPolicy: 'restart_session' as const, supportsFreeformModelIds: false,
    });
    const definitions: AccountProviderDeclarationV1[] = [{ contributionKey: 'happier.provider.deepseek/deepseek',
      definition: ProviderContributionV1Schema.parse(DEEPSEEK_PROVIDER_CONTRIBUTION), provenance: 'first_party' }];
    const row = accountRow();
    const create = (enable: boolean) => row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId, contributionKey: definitions[0]!.contributionKey,
      displayName: 'Work DeepSeek', savedSecretId: formatSharedSavedSecretRefV1('deepseek-key'), enable,
    }), {});
    const find = (overrides: Partial<Parameters<typeof findAccountProviderConnectionForAgentV1>[0]> = {}) =>
      findAccountProviderConnectionForAgentV1({ catalog: row.catalog, definitions, machineId: 'machine-a',
        machineIsShared: false, agentTargetKey, agent: agentFor('openai-chat'), ...overrides });
    expect(await create(false)).toMatchObject({ ok: true });
    expect(find()).toBeNull();
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.enabled.set', {
      action: 'setEnabled', scope: 'account', connectionId, enabled: true,
    }), {})).toMatchObject({ ok: true });
    expect(find()).toEqual({ displayName: 'Work DeepSeek' });
    // A connection whose models only a Machine has read comes first, but its name would point at nothing to choose.
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_unread', contributionKey: definitions[0]!.contributionKey,
      displayName: 'Unread', savedSecretId: formatSharedSavedSecretRefV1('unread-key'), enable: true,
    }), {})).toMatchObject({ ok: true });
    const unread = { ...row.catalog, connections: [...row.catalog.connections].reverse(),
      modelVisibilityByRef: Object.fromEntries(DEEPSEEK_PROVIDER_CONTRIBUTION.catalog.staticModels.map(model => [
        serializeModelVisibilityRefV1({ scope: 'allAgents', providerConnectionId: ProviderConnectionIdSchema.parse('pc_unread'), modelId: model.id }), 'hidden' as const])) };
    expect(unread.connections[0]?.id).toBe('pc_unread');
    expect(find({ catalog: unread })).toEqual({ displayName: 'Work DeepSeek' });
    expect(find({ catalog: { ...unread, connections: unread.connections.slice(0, 1) } })).toEqual({ displayName: null });
    expect(find({ agent: agentFor('ollama-native') })).toBeNull();
    expect(find({ machineIsShared: true })).toBeNull();
    expect(find({ catalog: { ...row.catalog, secretBindingsByConnectionId: {} } })).toBeNull();
    expect(find({ definitions: [] })).toBeNull();
  });

  it.each([
    ['https://voice.example.test/v1/realtime', true],
    ['http://127.0.0.1:8000/v1/realtime', true],
    ['http://voice.example.test/v1/realtime', false],
    ['http://192.168.1.3:8000/v1/realtime', false],
  ])('classifies direct custom bearer destination %s before opening its secret', async (baseUrl, allowed) => {
    const protocol = OPENAI_REALTIME_PROVIDER_WIRE_PROTOCOL_V1;
    const connectionId = 'pc_voice';
    const savedSecretId = formatSharedSavedSecretRefV1('voice-secret');
    const row = accountRow();
    const template = normalizeCustomProviderTemplateV1({ name: 'Voice', protocol, baseUrl,
      credentialStyle: 'bearer', catalog: 'manual' });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_custom', {
      action: 'createCustom', connectionId, template, savedSecretId, enable: true,
    }), {})).toMatchObject({ ok: true });
    expect(resolveAccountCustomProviderBearerV1(row.catalog, connectionId, protocol)).toEqual(allowed
      ? { kind: 'ready', baseUrl, savedSecretId }
      : { kind: 'declined', code: 'provider_endpoint_unavailable' });
    expect(listAccountCustomProviderBearerConnectionsV1(row.catalog, protocol)).toEqual(allowed
      ? [{ id: connectionId, displayName: 'Voice' }] : []);
  });

  it('removes only the selected Machine grant without reaching the Machine', async () => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_gateway', source: { kind: 'contribution',
      contributionKey: 'happier.provider.deepseek/deepseek' }, role: 'named', displayName: 'Gateway',
      displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1 });
    const accountGrant = { v: 1 as const, connectionId: connection.id, connectionSecurityFingerprint: 'account-fingerprint', confirmedAt: 1 };
    const machineGrant = { ...accountGrant, machineId: 'retired', endpointSetFingerprint: 'endpoint-fingerprint' };
    const standingGrant = { ...machineGrant, machineId: 'standing' };
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection],
      accountGrants: [accountGrant], machineGrants: [machineGrant, standingGrant] });
    const execute = createProviderActionExecuteV1({ assertCurrent() {}, account: row.execute,
      rpc: async () => { throw new Error('target_unavailable'); }, setDefault: async () => ({ status: 'unchanged' }) });
    const request = parseProviderActionRequestV1('providers.connections.enabled.set', {
      action: 'setEnabled', enabled: false, scope: 'machine', machineId: 'retired', connectionId: connection.id,
    });
    for (const _ of [0, 1]) {
      expect(await execute(request, {})).toMatchObject({ ok: true, result: { status: 'success' } });
      expect(row.catalog).toMatchObject({ accountGrants: [accountGrant], machineGrants: [standingGrant] });
    }
    expect(row.writes).toBe(1);
  });

  it.each([
    ['a public address that is on for all Machines', 'https://gateway.example.test/v1', true],
    ['a local address, whose consent for all Machines covers nothing', 'http://127.0.0.1:8080/v1', false],
  ])('turning off one Machine without its own grant: %s', async (_case, baseUrl, refused) => {
    const row = accountRow();
    const template = normalizeCustomProviderTemplateV1({ name: 'Gateway', protocol: 'openai-chat', baseUrl, catalog: 'manual' });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_custom', {
      action: 'createCustom', connectionId: 'pc_one', template, savedSecretId: null, enable: true,
    }), {})).toMatchObject({ ok: true });
    const before = row.catalog;
    const result = await row.execute(parseProviderActionRequestV1('providers.connections.enabled.set', {
      action: 'setEnabled', enabled: false, scope: 'machine', machineId: 'machine-a', connectionId: 'pc_one',
    }), {});
    expect(result).toMatchObject(refused ? { ok: false, errorCode: 'provider_account_scope_required',
      details: { connectionId: 'pc_one', machineId: 'machine-a' } } : { ok: true });
    expect(row.catalog).toEqual(before);
  });

  describe.each(['createContribution', 'createCustom'] as const)('saved %s credential verification', action => {
    it.each(['unauthorized', 'network', 'success', 'no_machine'] as const)('retains the saved connection and canonical %s outcome', async scenario => {
      const row = accountRow();
      const requests: string[] = [];
      const failure = { v: 1, code: scenario === 'unauthorized' ? 'provider_endpoint_unauthorized' : 'provider_endpoint_unreachable',
        retryable: scenario !== 'unauthorized', action: scenario === 'unauthorized' ? 'replace_secret' : 'retry',
        connectionId: 'pc_save_probe', machineId: 'machine-a' } as const;
      const execute = createProviderActionExecuteV1({ assertCurrent() {}, account: row.execute,
        rpc: async input => {
          requests.push(input.request.actionId);
          if (input.request.actionId === 'providers.probe') return scenario === 'success'
            ? { status: 'success', models: [], requestFingerprint: `probe-request:v1:${'a'.repeat(43)}` }
            : { status: 'error', error: failure };
          const described = describeAccountProviderConnectionsV1(row.catalog, [{ contributionKey: 'happier.provider.deepseek/deepseek',
            definition: ProviderContributionV1Schema.parse(DEEPSEEK_PROVIDER_CONTRIBUTION), provenance: 'first_party' }]);
          return { ...described, connections: described.connections.map(connection => ({ ...connection,
            runtime: { ...connection.runtime, health: scenario === 'success' ? 'available' : scenario === 'unauthorized' ? 'needs_attention' : 'unreachable', checkedAt: 10, modelCount: 0 } })) };
        },
        setDefault: async () => ({ status: 'unchanged' }),
      });
      const shared = { connectionId: 'pc_save_probe', savedSecretId: 'ss_dummy', enable: true,
        ...(scenario !== 'no_machine' ? { machineId: 'machine-a' } : {}) };
      const request = action === 'createContribution'
        ? parseProviderActionRequestV1('providers.connections.create_contribution', { action, ...shared,
          contributionKey: 'happier.provider.deepseek/deepseek', displayName: null })
        : parseProviderActionRequestV1('providers.connections.create_custom', { action, ...shared, template: customTemplate });
      const outcome = await execute(request, {});
      expect(outcome).toMatchObject({ ok: true, result: { status: 'success', connection: {
        connectionId: 'pc_save_probe',
        authorizationError: scenario === 'unauthorized' || scenario === 'network' ? failure : null,
        runtime: { health: scenario === 'success' ? 'available' : scenario === 'unauthorized' ? 'needs_attention' : scenario === 'network' ? 'unreachable' : 'not_checked' },
      } } });
      expect(row.catalog.connections).toHaveLength(1);
      // One save checks once; an unreachable provider never rolls back or retries the save.
      expect(requests).toEqual(scenario === 'no_machine' ? [] : ['providers.probe', 'providers.connections.describe']);
    });
  });
  it.each(['enabled', 'refused', 'unreachable', 'hosted', 'off', 'no_machine'] as const)(
    'settles a saved keyless endpoint on the chosen Machine as part of the save (%s)', async scenario => {
      const row = accountRow();
      const requests: unknown[] = [];
      // A public-looking name can lead to an address that only this Machine's own consent covers.
      const refusal = createProviderErrorV1(scenario === 'hosted' ? 'provider_not_enabled_on_machine' : 'provider_authorization_changed',
        { connectionId: 'pc_local', machineId: 'machine-a' });
      const execute = createProviderActionExecuteV1({ assertCurrent() {}, account: row.execute,
        rpc: async ({ request }) => {
          requests.push(request);
          if (request.actionId === 'providers.connections.describe') return describeAccountProviderConnectionsV1(row.catalog, []);
          if (scenario === 'refused' || scenario === 'hosted') return { status: 'error', error: refusal };
          if (scenario === 'unreachable') throw Object.assign(new Error('offline'), { code: 'machine_unavailable', effectAttempted: false });
          const described = describeAccountProviderConnectionsV1(row.catalog, []).connections[0]!;
          return { status: 'success', action: 'setEnabled', connection: { ...described, scope: 'machine', authorized: true,
            grants: { ...described.grants, enabledMachineIds: ['machine-a'], machineState: 'valid', effectiveState: 'valid' } } };
        },
        setDefault: async () => ({ status: 'unchanged' }),
      });
      const template = normalizeCustomProviderTemplateV1({ name: 'Local', protocol: 'openai-chat', catalog: 'manual',
        baseUrl: scenario === 'hosted' ? 'https://models.example.test/v1' : 'http://127.0.0.1:8080/v1' });
      const outcome = await execute(parseProviderActionRequestV1('providers.connections.create_custom', { action: 'createCustom',
        connectionId: 'pc_local', template, savedSecretId: null, enable: scenario !== 'off',
        ...(scenario !== 'no_machine' ? { machineId: 'machine-a' } : {}) }), {});
      expect(outcome).toMatchObject({ ok: true, result: { status: 'success', action: 'createCustom', created: true, connection: {
        connectionId: 'pc_local', grants: { accountEnabled: scenario !== 'off', enabledMachineIds: scenario === 'enabled' ? ['machine-a'] : [] },
        authorizationError: scenario === 'refused' || scenario === 'hosted' ? refusal
          : scenario === 'unreachable' ? { connectionId: 'pc_local', machineId: 'machine-a' } : null,
      } } });
      // The save stands whatever the Machine answers; an address every Machine may reach is checked once.
      expect(row.catalog.connections).toHaveLength(1);
      expect(requests).toEqual(['enabled', 'refused', 'unreachable'].includes(scenario) ? [{ actionId: 'providers.connections.enabled.set',
        input: { action: 'setEnabled', scope: 'machine', enabled: true, connectionId: 'pc_local', machineId: 'machine-a' } }]
        : scenario === 'hosted' ? (['providers.probe', 'providers.connections.describe'] as const).map(actionId =>
          ({ actionId, input: { connectionId: 'pc_local', machineId: 'machine-a' } })) : []);
    });
  it('saves an enabled managed service without starting it', async () => {
    const row = accountRow();
    row.setDefinitions([{ contributionKey: 'happier.provider.ollama/ollama', provenance: 'first_party',
      definition: ProviderContributionV1Schema.parse(OLLAMA_PROVIDER_CONTRIBUTION) }]);
    const requests: unknown[] = [];
    const execute = createProviderActionExecuteV1({ assertCurrent() {}, account: row.execute,
      rpc: async ({ request }) => {
        requests.push(request);
        return { status: 'error', error: createProviderErrorV1('provider_endpoint_unreachable', { connectionId: 'pc_managed', machineId: 'machine-a' }) };
      },
      setDefault: async () => ({ status: 'unchanged' }),
    });
    const outcome = await execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_managed', contributionKey: 'happier.provider.ollama/ollama',
      displayName: null, savedSecretId: null, enable: true, machineId: 'machine-a',
      deployment: { kind: 'managedLocal', purposeBindingDefaults: {} },
    }), {});
    expect(outcome).toMatchObject({ ok: true, result: { status: 'success', created: true, connection: {
      connectionId: 'pc_managed', deployment: { kind: 'managedLocal' }, credential: null, authorizationError: null } } });
    // A probe would have to start the service first; saving never does that.
    expect(requests).toEqual([]);
  });
  it('distinguishes pending declarations from a settled empty or failed declaration read', () => {
    const catalog = { ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [ProviderConnectionV1Schema.parse({
      v: 1, id: 'pc_pending', source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' },
      role: 'named', displayName: 'DeepSeek', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1,
    })] };
    const pending = describeAccountProviderConnectionsV1(catalog, [], undefined, { declarationsStatus: 'loading' }).connections[0]!;
    expect(pending).toMatchObject({ sourceStatus: 'loading', authorizationError: null });
    for (const declarationsStatus of ['ready', 'unavailable'] as const) {
      expect(describeAccountProviderConnectionsV1(catalog, [], undefined, { declarationsStatus }).connections[0])
        .toMatchObject({ sourceStatus: 'unavailable', authorizationError: { code: 'provider_contribution_unavailable' } });
    }
  });

  it('publishes the unbound gateway cause from the Account describe entry without a Machine', async () => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_gateway', source: { kind: 'contribution',
      contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' }, role: 'named', displayName: 'Main gateway',
      displayNameMode: 'custom', deployment: { kind: 'managedLocal' }, revision: 1, createdAt: 1, updatedAt: 1 });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection] });
    row.setDefinitions([{ contributionKey: 'happier.provider.cliproxyapi/cliproxyapi',
      definition: ProviderContributionV1Schema.parse(CLIPROXYAPI_PROVIDER_CONTRIBUTION), provenance: 'first_party' }]);
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.describe', {}), {}))
      .toMatchObject({ ok: true, result: { connections: [{ authorizationError: {
        code: 'provider_connection_invalid', reason: 'managed_purpose_bindings_missing', connectionId: connection.id,
      } }] } });
    expect(row.writes).toBe(0);
  });

  it('describes an inherited-name companion credential as bound only where its own binding exists', async () => {
    const contributionKey = 'external.provider.example/example';
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_companion', source: { kind: 'contribution', contributionKey },
      role: 'named', displayName: 'Companion key', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 });
    const credential = DEEPSEEK_PROVIDER_CONTRIBUTION.credential;
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection],
      secretBindingsByConnectionId: { [connection.id]: { account: { apiKey: 'secret_primary' }, byMachineId: {
        'machine-primary': { apiKey: 'secret_primary' },
        'machine-companion': { toString: 'secret_companion' },
      } } } });
    row.setDefinitions([{ contributionKey, provenance: 'external', definition: ProviderContributionV1Schema.parse({
      ...DEEPSEEK_PROVIDER_CONTRIBUTION, id: 'example', legacyProfileMigrations: undefined, credential: { ...credential,
        transports: credential.transports.map(transport => ({ ...transport, additionalCredentials: [{
          slotId: 'toString', destination: { kind: 'httpHeader', name: 'x-companion-key', format: 'raw' },
        }] })),
      },
    }) }]);

    expect(await row.execute(parseProviderActionRequestV1('providers.connections.describe', { connectionId: connection.id }), {}))
      .toMatchObject({ ok: true, result: { status: 'success', connections: [{ credential: { accountBound: true,
        additionalCredentials: [{ slotId: 'toString', accountBound: false, boundMachineIds: ['machine-companion'] }],
      } }] } });
  });

  it.each(['providers.connections.create_custom', 'providers.connections.enable_detected', 'providers.probe'] as const)(
    'presents selected Saved Secret authority as a typed reference in the neighboring %s review', actionId => {
      const savedSecretId = 'ss_private_reference';
      const raw = actionId === 'providers.connections.create_custom'
        ? { action: 'createCustom', connectionId: 'pc_private', template: customTemplate, savedSecretId, enable: false }
        : actionId === 'providers.connections.enable_detected'
          ? { action: 'enableDetected', connectionId: 'pc_private', machineId: 'machine-a', displayName: null, savedSecretId,
            candidateId: createProviderDiscoveryCandidateIdV1({ machineId: 'machine-a', contributionKey: 'happier.provider.deepseek/deepseek',
              endpointTemplateId: 'deepseek-openai-chat', normalizedEndpointUrl: 'https://api.deepseek.com/v1' }) }
          : { kind: 'draft', draftConnectionId: 'pc_draft', machineId: 'machine-a', template: customTemplate,
            savedSecretId };
      const input = PROVIDER_ACTION_INPUT_SCHEMAS_V1[actionId].parse(raw);
      const displayed = describeApprovalActionFields({ actionId, actionArgs: input });
      expect(displayed.unrepresentable).toBeNull();
      expect(displayed.rows).toContainEqual(expect.objectContaining({
        kind: 'value', path: 'savedSecretId', reference: { kind: 'savedSecret', id: savedSecretId },
      }));
      expect(input).toHaveProperty('savedSecretId', savedSecretId);
    },
  );
  it.each(['create', 'bind'] as const)('discloses current credential authority during %s confirmation without exposing Saved Secret material', async operation => {
    const row = accountRow();
    const contributionKey = 'happier.provider.deepseek/deepseek';
    const authorityDescription = 'This token can spend across every gateway in its account.';
    row.setDefinitions([{ contributionKey, provenance: 'first_party', definition: ProviderContributionV1Schema.parse({
      ...DEEPSEEK_PROVIDER_CONTRIBUTION, credential: { ...DEEPSEEK_PROVIDER_CONTRIBUTION.credential, authorityDescription },
    }) }]);
    const create = { action: 'createContribution', connectionId: 'pc_authority', contributionKey,
      displayName: null, savedSecretId: 'ss_private_reference', enable: false } as const;
    if (operation === 'bind') expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      ...create, savedSecretId: null,
    }), {})).toMatchObject({ ok: true });
    const writes = row.writes;
    const executor = createActionExecutor({ providerActionExecute: row.execute, presentUserActionConfirmation: async args => {
      expect(args.preview).toMatchObject({ providerCredentialAuthority: { authorityDescription }, summary: expect.stringContaining(authorityDescription) });
      // Execution and the typed display reference retain the selected identity.
      // The reference reader resolves metadata names, never secret material.
      expect(args.input).toMatchObject({ savedSecretId: 'ss_private_reference' });
      const displayed = describeApprovalActionFields({ actionId: args.actionId, actionArgs: args.input, preview: args.preview });
      expect(displayed.unrepresentable).toBeNull();
      expect(displayed.rows).toContainEqual(expect.objectContaining({
        kind: 'value', path: 'savedSecretId', reference: { kind: 'savedSecret', id: 'ss_private_reference' },
      }));
      return false;
    } });
    const actionId = operation === 'create' ? 'providers.connections.create_contribution' : 'providers.connections.secrets.bind';
    // Create/bind are direct UI edits by default; opt into Ask to exercise their confirmation review.
    const actionsSettings = normalizeActionsSettingsV1({ v: 1, actions: { [actionId]: { approvalRequiredSurfaces: ['ui'] } } });
    const context = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, serverId: 'home', actionsSettings } as const;
    const result = operation === 'create'
      ? await executor.execute('providers.connections.create_contribution', create, context)
      : await executor.execute('providers.connections.secrets.bind', { action: 'bindSecret', connectionId: 'pc_authority',
        credentialSlotId: 'apiKey', savedSecretId: 'ss_private_reference', scope: 'account' }, context);
    expect(result).toMatchObject({ ok: false, errorCode: 'approval_canceled' });
    expect(row.writes).toBe(writes);
  });
  it('custom-copy preserves effective overrides when the source is already custom', async () => {
    const endpointTemplateId = customTemplate.endpointTemplates[0]!.id;
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_copy_policy', source: { kind: 'custom', template: customTemplate },
      role: 'named', displayName: 'Custom', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1,
      endpointOverrides: [{ endpointTemplateId, baseUrl: 'https://selected.example/v1', publicHeaders: { 'x-policy': 'account' } }] });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection] });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.duplicate', {
      action: 'duplicate', connectionId: connection.id, newConnectionId: 'pc_copy_result', displayName: 'Copy', mode: 'asCustom',
    }), {})).toMatchObject({ ok: true });
    const copied = row.catalog.connections.find(value => value.id === 'pc_copy_result');
    expect(copied?.source).toMatchObject({ kind: 'custom', template: { endpointTemplates: [expect.objectContaining({
      baseUrl: 'https://selected.example/v1', publicHeaders: { 'x-policy': 'account' },
    })] } });
  });

  it.each([
    { path: '/models', parser: 'acme-catalog' },
    { path: '/models', parser: 'openai-models', pathWhenPublicHeader: { header: 'x-organization', prefix: '/organizations', suffix: '/models' } },
  ])('can make a manual custom copy of a contribution-specific catalog ($parser)', async probe => {
    const contributionKey = 'acme.provider/gateway';
    const endpoint = customTemplate.endpointTemplates[0]!;
    const definition = ProviderContributionV1Schema.parse({ ...customTemplate,
      id: 'gateway', name: 'Gateway', kind: 'aggregator',
      catalog: { source: 'probe', manualModelPolicy: 'allowed', probes: [
        { endpointTemplateId: endpoint.id, ...probe },
      ] },
    });
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_plugin_catalog',
      source: { kind: 'contribution', contributionKey }, role: 'named', displayName: 'Gateway', displayNameMode: 'custom',
      revision: 0, createdAt: 1, updatedAt: 1 });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection],
      manualModelsByConnectionId: { [connection.id]: [{ id: 'manual-model', addedAt: 1 }] } });
    row.setDefinitions([{ contributionKey, definition, provenance: 'external' }]);
    const newConnectionId = 'pc_custom_catalog';
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.duplicate', {
      action: 'duplicate', connectionId: connection.id, newConnectionId, displayName: 'Copy', mode: 'asCustom',
    }), {})).toMatchObject({ ok: true });
    const copied = row.catalog.connections.find(connection => connection.id === newConnectionId);
    expect(copied?.source).toMatchObject({ kind: 'custom', template: {
      catalog: { source: 'manual', manualModelPolicy: 'allowed' },
    } });
    expect(row.catalog.manualModelsByConnectionId[newConnectionId]).toEqual([{ id: 'manual-model', addedAt: 1 }]);
  });

  it.each([false, true])('duplicates an inherited-name connection using only stored model rows (stored: %s)', async stored => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'toString', source: { kind: 'custom', template: customTemplate },
      role: 'named', displayName: 'Custom', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1 });
    const models = [{ id: 'manual-model', addedAt: 2 }];
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection],
      manualModelsByConnectionId: stored ? { [connection.id]: models } : {},
      modelPickerVisibilityByConnectionId: stored ? { [connection.id]: false } : {},
    });
    const newConnectionId = 'pc_duplicate';

    expect(await row.execute(parseProviderActionRequestV1('providers.connections.duplicate', {
      action: 'duplicate', connectionId: connection.id, newConnectionId, displayName: 'Copy', mode: 'sameSource',
    }), {})).toMatchObject({ ok: true, result: { status: 'success', connection: { connectionId: newConnectionId } } });
    expect(row.catalog.manualModelsByConnectionId).toEqual(stored ? { [connection.id]: models, [newConnectionId]: models } : {});
    expect(row.catalog.modelPickerVisibilityByConnectionId ?? {}).toEqual(stored ? { [connection.id]: false, [newConnectionId]: false } : {});
  });

  it('a normalized unchanged policy patch writes no catalog revision while a real change still publishes', async () => {
    const endpointTemplateId = customTemplate.endpointTemplates[0]!.id;
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_noop_policy', source: { kind: 'custom', template: customTemplate },
      role: 'named', displayName: 'Custom', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1,
      endpointOverrides: [{ endpointTemplateId, publicHeaders: { 'x-policy': 'account' } }] });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection] });
    const change = (value: string) => row.execute(parseProviderActionRequestV1('providers.connections.endpoint.set', {
      action: 'setEndpointOverride', connectionId: connection.id, expectedRevision: 0, endpointTemplateId, scope: 'account',
      publicHeaders: { 'X-Policy': value },
    }), {});
    expect(await change('account')).toMatchObject({ ok: true });
    expect(row.writes).toBe(0);
    expect(row.catalog.connections[0]?.revision).toBe(0);
    expect(await change('changed')).toMatchObject({ ok: true });
    expect(row.writes).toBe(1);
  });

  it('person confirmation receives authoritative policy and a denied or cancelled review writes nothing', async () => {
    const endpointTemplateId = customTemplate.endpointTemplates[0]!.id;
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_ui_review', source: { kind: 'custom', template: customTemplate },
      role: 'named', displayName: 'Custom', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1,
      endpointOverrides: [{ endpointTemplateId, publicHeaders: { 'x-policy': 'account' } }] });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection] });
    for (const cancel of [false, true]) {
      const abort = new AbortController();
      const executor = createActionExecutor(createActionExecutorBoundaryFixture({ providerActionExecute: row.execute,
        presentUserActionConfirmation: async args => {
          expect(args).toMatchObject({ preview: { providerEndpointPolicyReview: {
            before: { publicHeaders: { 'x-policy': 'account' } }, after: { publicHeaders: { 'x-policy': 'changed' } },
          } } });
          if (cancel) abort.abort();
          return cancel;
        } }));
      const result = await executor.execute('providers.connections.endpoint.set', { action: 'setEndpointOverride', connectionId: connection.id,
        expectedRevision: 0, endpointTemplateId, scope: 'account', publicHeaders: { 'x-policy': 'changed' } },
        { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, serverId: 'home', signal: abort.signal });
      expect(result).toMatchObject({ ok: false, errorCode: cancel ? 'cancelled' : 'approval_canceled' });
      expect(row.writes).toBe(0);
    }
    const executor = createActionExecutor(createActionExecutorBoundaryFixture({ providerActionExecute: row.execute, presentUserActionConfirmation: async () => true }));
    expect(await executor.execute('providers.connections.endpoint.set', { action: 'setEndpointOverride', connectionId: connection.id,
      expectedRevision: 0, endpointTemplateId, scope: 'account', publicHeaders: { 'x-policy': 'changed' } },
      { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, serverId: 'home' })).toMatchObject({ ok: true });
    expect(row.writes).toBe(1);
    expect(await executor.execute('providers.connections.describe', { connectionId: connection.id },
      { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, serverId: 'home' }))
      .toMatchObject({ ok: true, result: { connections: [{ endpoints: [{ publicHeaders: { 'x-policy': 'changed' } }] }] } });
  });
  it.each(['headers', 'hints'] as const)('keeps readable policy approval across changed template %s and refuses a stale connection revision', async changed => {
    const row = accountRow();
    await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_review', contributionKey: 'happier.provider.deepseek/deepseek',
      displayName: null, savedSecretId: null, enable: false,
    }), {});
    const request = parseProviderActionRequestV1('providers.connections.endpoint.set', {
      action: 'setEndpointOverride', connectionId: 'pc_review', scope: 'account', expectedRevision: 0,
      endpointTemplateId: DEEPSEEK_PROVIDER_CONTRIBUTION.endpointTemplates[0]!.id, publicHeaders: { 'x-billing': 'byok' },
    });
    if (request.actionId !== 'providers.connections.endpoint.set') throw new Error('Expected endpoint policy request');
    const input = request.input;
    const writes = row.writes;
    const prepared = await prepareApprovalRequest({ deps: createActionExecutorBoundaryFixture({ providerActionExecute: row.execute }),
      actionId: 'providers.connections.endpoint.set', input, actionArgs: input, context: {} });
    expect(prepared).toMatchObject({ preview: { providerEndpointPolicyReview: { before: { publicHeaders: {} },
        after: { publicHeaders: { 'x-billing': 'byok' } }, scope: 'account' } } });
    expect(row.writes).toBe(writes);
    expect(row.catalog.connections[0]?.endpointOverrides).toBeUndefined();
    if (!prepared || 'ok' in prepared) throw new Error('Expected authoritative policy review');
    row.setDefinitions([{ contributionKey: 'happier.provider.deepseek/deepseek', provenance: 'first_party',
      definition: ProviderContributionV1Schema.parse({ ...DEEPSEEK_PROVIDER_CONTRIBUTION,
        endpointTemplates: DEEPSEEK_PROVIDER_CONTRIBUTION.endpointTemplates.map(endpoint => ({ ...endpoint,
          ...(changed === 'headers' ? { publicHeaders: { 'x-new-default': 'new' } }
            : { publicHeaderHints: { 'x-billing': 'This policy changes billing authority.' } }) })) }) }]);
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.endpoint.set', prepared.actionArgs), {}))
      .toMatchObject({ ok: true });
    expect(row.writes).toBe(writes + 1);
    expect(row.catalog.connections[0]?.endpointOverrides).toEqual([{ endpointTemplateId: input.endpointTemplateId,
      publicHeaders: { 'x-billing': 'byok' } }]);
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.endpoint.set', prepared.actionArgs), {}))
      .toMatchObject({ ok: false, errorCode: 'provider_connection_changed' });
    expect(row.writes).toBe(writes + 1);
  });
  it('keeps addresses independent of policy patches and restores template policy on reset after reload', async () => {
    const row = accountRow();
    const key = 'happier.provider.deepseek/deepseek';
    await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_policy', contributionKey: key,
      displayName: null, savedSecretId: null, enable: false,
    }), {});
    const endpointTemplateId = DEEPSEEK_PROVIDER_CONTRIBUTION.endpointTemplates[0]!.id;
    const change = (patch: Record<string, unknown>) => row.execute(parseProviderActionRequestV1('providers.connections.endpoint.set', {
      action: 'setEndpointOverride', connectionId: 'pc_policy', expectedRevision: row.catalog.connections[0]!.revision,
      endpointTemplateId, scope: 'account', ...patch,
    }), {});
    expect(await change({ baseUrl: 'https://custom.example/v1' })).toMatchObject({ ok: true });
    expect(await change({ publicHeaders: { 'X-Billing': 'byok' } })).toMatchObject({ ok: true });
    expect(row.catalog.connections[0]?.endpointOverrides).toEqual([{ endpointTemplateId, baseUrl: 'https://custom.example/v1', publicHeaders: { 'x-billing': 'byok' } }]);
    const read = await row.execute(parseProviderActionRequestV1('providers.connections.describe', { connectionId: 'pc_policy' }), {});
    expect(read).toMatchObject({ ok: true, result: { connections: [{ endpoints: expect.arrayContaining([expect.objectContaining({ baseUrl: 'https://custom.example/v1',
      publicHeaders: { 'x-billing': 'byok' }, accountOverridePublicHeaders: { 'x-billing': 'byok' }, publicHeaderSources: { 'x-billing': 'accountOverride' } })]) }] } });
    expect(await change({ baseUrl: null })).toMatchObject({ ok: true });
    expect(row.catalog.connections[0]?.endpointOverrides).toEqual([{ endpointTemplateId, publicHeaders: { 'x-billing': 'byok' } }]);
    expect(await change({ publicHeaders: null })).toMatchObject({ ok: true });
    expect(row.catalog.connections[0]?.endpointOverrides).toEqual([]);
    const writes = row.writes;
    for (const publicHeaders of [{ Authorization: 'secret' }, { 'x-policy': 'bad\nvalue' }, { 'cf-aig-metadata-payload': 'value' }]) {
      expect(() => parseProviderActionRequestV1('providers.connections.endpoint.set', { action: 'setEndpointOverride', connectionId: 'pc_policy',
        expectedRevision: row.catalog.connections[0]!.revision, endpointTemplateId, scope: 'account', publicHeaders })).toThrow();
    }
    expect(row.writes).toBe(writes);
  });
  it('creates, updates, reads and deletes a custom source without reading plugin declarations', async () => {
    const row = accountRow();
    const { credential: _credential, ...template } = customTemplate;
    const created = await row.execute(parseProviderActionRequestV1('providers.connections.create_custom', {
      action: 'createCustom', connectionId: 'pc_custom_cost', template, savedSecretId: null, enable: true,
    }), {});
    expect(created).toMatchObject({ ok: true, result: { created: true, connection: { sourceStatus: 'available' } } });
    const connection = row.catalog.connections[0]!;
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.update', {
      action: 'update', connectionId: connection.id, expectedRevision: connection.revision, displayName: 'Changed custom source',
    }), {})).toMatchObject({ ok: true });
    expect(row.catalog.connections[0]?.displayName).toBe('Changed custom source');
    expect(await row.execute(parseProviderActionRequestV1('providers.models.list', { connectionId: connection.id }), {}))
      .toMatchObject({ ok: true, result: { status: 'success' } });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.delete', {
      action: 'delete', connectionId: connection.id,
    }), {})).toMatchObject({ ok: true });
    expect(row.catalog.connections).toHaveLength(0);
    expect(row.declarationReads).toHaveLength(0);
  });

  it('reads only the selected contribution once and observes its current declaration on the next invocation', async () => {
    const row = accountRow();
    const key = 'happier.provider.deepseek/deepseek';
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_selected_cost', contributionKey: key,
      displayName: null, savedSecretId: null, enable: false,
    }), {})).toMatchObject({ ok: true });
    expect(row.declarationReads).toEqual([[[key]]]);
    row.clearDefinitions();
    expect(await row.execute(parseProviderActionRequestV1('providers.models.list', { connectionId: 'pc_selected_cost' }), {}))
      .toMatchObject({ ok: false, errorCode: 'provider_contribution_unavailable' });
    expect(row.declarationReads).toEqual([[[key]], [[key]]]);
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.delete', {
      action: 'delete', connectionId: 'pc_selected_cost',
    }), {})).toMatchObject({ ok: true });
    expect(row.catalog.connections).toHaveLength(0);
    expect(row.declarationReads).toHaveLength(2);
  });

  it('rejects an undeclared credential slot before writing the Account catalog', async () => {
    const row = accountRow();
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_slots', contributionKey: 'happier.provider.deepseek/deepseek',
      displayName: null, savedSecretId: null, enable: false,
    }), {})).toMatchObject({ ok: true });
    const writes = row.writes;
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.secrets.bind', {
      action: 'bindSecret', connectionId: 'pc_slots', credentialSlotId: 'undeclared',
      savedSecretId: 'ss_other', scope: 'account',
    }), {}))
      .toMatchObject({ ok: false, errorCode: 'provider_credential_transport_unavailable' });
    expect(row.writes).toBe(writes);
  });
  it('binds a declared external usage credential independently of inference and clears it after declaration removal', async () => {
    const row = accountRow();
    const contributionKey = 'example.billing/source';
    const definition = ProviderContributionV1Schema.parse({ ...DEEPSEEK_PROVIDER_CONTRIBUTION,
      usageSources: [{ id: 'credits', endpointTemplateId: DEEPSEEK_PROVIDER_CONTRIBUTION.endpointTemplates[0]!.id,
        path: '/credits', parser: 'example-credits', billingCredential: { slotId: 'managementKey',
          destination: { kind: 'httpHeader', name: 'authorization', format: 'bearer' } } }] });
    row.setDefinitions([{ contributionKey, definition, provenance: 'external' }]);
    const executor = createActionExecutor({ providerActionExecute: createProviderActionExecuteV1({
      assertCurrent() {}, async rpc() { throw new Error('Account billing binding must not use machine RPC'); },
      async setDefault() { throw new Error('Billing must not change defaults'); },
      account: row.execute,
    }) });
    const context = { surface: 'ui' as const, bypassApprovals: true };
    expect(await executor.execute('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_billing', contributionKey,
      displayName: null, savedSecretId: 'ss_inference', enable: true,
    }, context)).toMatchObject({ ok: true });
    const grants = row.catalog.accountGrants;
    const bind = (savedSecretId: string | null) => executor.execute('providers.connections.secrets.bind', {
      action: 'bindSecret', connectionId: 'pc_billing', credentialSlotId: 'managementKey', savedSecretId, scope: 'account',
    }, context);
    expect(await bind('ss_billing')).toMatchObject({ ok: true });
    expect(row.catalog.secretBindingsByConnectionId.pc_billing?.account).toEqual({ apiKey: 'ss_inference', managementKey: 'ss_billing' });
    expect(row.catalog.accountGrants).toEqual(grants);
    row.clearDefinitions();
    expect(await bind(null)).toMatchObject({ ok: true });
    expect(row.catalog.secretBindingsByConnectionId.pc_billing?.account).toEqual({ apiKey: 'ss_inference' });
  });
  it.each([
    ['happier.provider.deepseek/deepseek', DEEPSEEK_PROVIDER_CONTRIBUTION, 'deepseek-v4-pro'],
    ['happier.provider.ollama/ollama', OLLAMA_PROVIDER_CONTRIBUTION, 'qwen2.5-coder:1.5b-base'],
  ] as const)('authors a fresh inline allowance through the public connection Action and lists its exact descriptor: %s', async (contributionKey, contribution, modelId) => {
    const row = accountRow();
    row.setDefinitions([{ contributionKey, definition: ProviderContributionV1Schema.parse(contribution), provenance: 'first_party' }]);
    const executor = createActionExecutor({ providerActionExecute: createProviderActionExecuteV1({
      assertCurrent() {}, async rpc() { throw new Error('Account setup must not use machine RPC'); },
      async setDefault() { throw new Error('Editor setup must not change Agent defaults'); },
      account: row.execute,
    }) });
    const context = { surface: 'ui' as const, bypassApprovals: true };
    expect(await executor.execute('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_inline', contributionKey, displayName: 'Editor source',
      savedSecretId: null, enable: false,
    }, context)).toMatchObject({ ok: true });
    const connection = row.catalog.connections[0]!;
    expect(connection.modelSettings).toBeUndefined();
    expect(await executor.execute('providers.connections.update', {
      action: 'update', connectionId: connection.id, expectedRevision: connection.revision,
      modelSettings: { [modelId]: { maxTokens: 128, temperature: 0 }, other: { temperature: 0.5 } },
    }, context)).toMatchObject({ ok: true });
    expect(row.catalog.connections[0]).toMatchObject({ revision: connection.revision + 1,
      modelSettings: { [modelId]: { maxTokens: 128, temperature: 0 } } });
    const listed = await executor.execute('providers.models.list', { connectionId: connection.id }, context);
    expect(listed).toMatchObject({ ok: true, result: { status: 'success', models: expect.arrayContaining([
      expect.objectContaining({ id: modelId, descriptor: expect.objectContaining({ inlineCompletion: expect.objectContaining({ outputTokens: 128 }) }) }),
    ]) } });
    if (!listed.ok) throw new Error('Model list failed');
    const result = PROVIDER_ACTION_OUTPUT_SCHEMAS_V1['providers.models.list'].parse(listed.result);
    if (result.status !== 'success') throw new Error('Model list refused');
    const model = result.models.find(candidate => candidate.id === modelId)?.descriptor;
    expect(model && budgetInlineCompletionContext(model, { prefix: 'const', suffix: '' })).toEqual({ prefix: 'const', suffix: '' });
    expect(await executor.execute('providers.connections.update', {
      action: 'update', connectionId: connection.id, expectedRevision: connection.revision + 1,
      modelSettings: { [modelId]: { maxTokens: 256 } },
    }, context)).toMatchObject({ ok: true });
    expect(row.catalog.connections[0]?.modelSettings).toEqual({ [modelId]: { maxTokens: 256, temperature: 0 }, other: { temperature: 0.5 } });
    const writes = row.writes;
    expect(await executor.execute('providers.connections.update', {
      action: 'update', connectionId: connection.id, expectedRevision: connection.revision,
      modelSettings: { [modelId]: { maxTokens: 512 } },
    }, context)).toMatchObject({ ok: false, errorCode: 'provider_connection_changed' });
    expect(row.writes).toBe(writes);
    expect(await executor.execute('providers.connections.update', {
      action: 'update', connectionId: connection.id, expectedRevision: connection.revision + 2,
      modelSettings: { [modelId]: null },
    }, context)).toMatchObject({ ok: true });
    expect(row.catalog.connections[0]?.modelSettings).toEqual({ other: { temperature: 0.5 } });
  });

  it('round-trips manual reasoning declarations through Action registration, Account writer and catalog admission', async () => {
    const row = accountRow();
    // Exercise the registered Action after the host's existing approval flow.
    const context = { surface: 'ui' as const, bypassApprovals: true };
    const executor = createActionExecutor({ providerActionExecute: createProviderActionExecuteV1({
      assertCurrent() {}, async rpc() { throw new Error('Account manual models must not use machine RPC'); },
      async setDefault() { throw new Error('Manual models must not change defaults'); },
      account: row.execute,
    }) });
    const created = await executor.execute('providers.connections.create_custom', {
      action: 'createCustom', connectionId: 'pc_effort', template: customTemplate, savedSecretId: null,
      manualModels: [{ id: 'opaque', reasoningEffortLevels: ['low', 'high'] }], enable: false,
    }, context);
    expect(created.ok ? null : created).toBeNull();
    expect(row.catalog.manualModelsByConnectionId.pc_effort).toEqual([{ id: 'opaque', addedAt: 10, reasoningEffortLevels: ['low', 'high'] }]);
    const update = (models: unknown) => executor.execute('providers.models.manual.add', {
      action: 'manualAdd', connectionId: 'pc_effort', expectedConnectionRevision: 0, models,
    }, context);
    expect(await update([{ id: 'opaque', name: 'Renamed', reasoningEffortLevels: ['medium', 'max'] }])).toMatchObject({ ok: true });
    expect(row.catalog.manualModelsByConnectionId.pc_effort).toEqual([{ id: 'opaque', name: 'Renamed', addedAt: 10, reasoningEffortLevels: ['medium', 'max'] }]);
    expect(parseProviderSettingsV1Narrow(row.catalog).settings.manualModelsByConnectionId.pc_effort).toEqual(row.catalog.manualModelsByConnectionId.pc_effort);
    const writes = row.writes;
    expect(await update([{ id: 'opaque', reasoningEffortLevels: ['unsupported-tier'] }])).toMatchObject({ ok: false });
    expect(row.writes).toBe(writes);
    expect(await update([{ id: 'opaque' }])).toMatchObject({ ok: true });
    expect(row.catalog.manualModelsByConnectionId.pc_effort).toEqual([{ id: 'opaque', addedAt: 10 }]);
  });
  it('requires explicit gateway contribution choice and never creates or reads a saved connection to choose', async () => {
    const row = accountRow();
    const definition = ProviderContributionV1Schema.parse(CLIPROXYAPI_PROVIDER_CONTRIBUTION);
    const declarations = ['com.acme.gateway/local', 'com.example.gateway/local'].map(contributionKey => ({
      contributionKey, definition, provenance: 'external' as const,
    }));
    row.setDefinitions(declarations);
    const executor = createActionExecutor({ providerActionExecute: createProviderActionExecuteV1({
      assertCurrent() {}, async rpc() { throw new Error('gateway_choice_must_not_execute'); },
      async setDefault() { throw new Error('gateway_choice_must_not_write'); },
      account: row.execute,
    }) });
    const request = parseProviderActionRequestV1('providers.gateways.choose', {});
    expect(request).toMatchObject({ actionId: 'providers.gateways.choose', input: {} });
    const choose = (input: unknown) => executor.execute('providers.gateways.choose', input, { surface: 'agent' });
    const result = await choose({});
    expect(result).toMatchObject({ ok: true, result: { status: 'choice_required', choices: declarations.map(({ contributionKey }) => ({ contributionKey })) } });
    expect(await choose({ contributionKey: declarations[1]!.contributionKey }))
      .toMatchObject({ ok: true, result: { status: 'selected', contribution: { contributionKey: declarations[1]!.contributionKey } } });
    expect(await choose({ contributionKey: 'unknown.gateway/local' }))
      .toMatchObject({ ok: true, result: { status: 'unavailable', choices: expect.any(Array) } });
    expect(await choose({ service: { pluginId: 'wrong.vendor', localId: 'account' } }))
      .toMatchObject({ ok: true, result: { status: 'unavailable', choices: [] } });
    expect(await choose({ contributionKey: 'local' })).toMatchObject({ ok: false });
    expect(row.reads).toBe(0);
    expect(row.writes).toBe(0);
    expect(row.catalog.connections).toEqual([]);
  });

  it('captures declaration facts when enabling Account access without machine observation', async () => {
    const row = accountRow();
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_enable', contributionKey: 'happier.provider.deepseek/deepseek',
      displayName: null, savedSecretId: 'ss_api', enable: false,
    }), {})).toMatchObject({ ok: true });
    row.beforeNextWrite(() => row.setDefinitions([{ contributionKey: 'happier.provider.deepseek/deepseek',
      definition: ProviderContributionV1Schema.parse({ ...DEEPSEEK_PROVIDER_CONTRIBUTION, name: 'Replacement DeepSeek' }),
      provenance: 'first_party' }]));
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.enabled.set', {
      action: 'setEnabled', connectionId: 'pc_enable', enabled: true, scope: 'account',
    }), {})).toMatchObject({ ok: true, result: { status: 'success', connection: { providerName: 'DeepSeek' } } });
    expect(row.catalog.accountGrants).toEqual([expect.objectContaining({ connectionId: 'pc_enable' })]);
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.describe', {}), {}))
      .toMatchObject({ ok: true, result: { connections: [expect.objectContaining({ providerName: 'Replacement DeepSeek' })] } });
  });
  it('atomically creates a distinct managed gateway without converting a same-name external connection', async () => {
    const half = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_half', source: { kind: 'contribution',
      contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' }, role: 'named', displayName: 'Main gateway',
      displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1 });
    const pool = { kind: 'group', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, groupId: 'missing-pool' };
    for (const connections of [[], [half]]) {
      const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections });
      row.setDefinitions([{ contributionKey: half.source.kind === 'contribution' ? half.source.contributionKey : '',
        definition: ProviderContributionV1Schema.parse(CLIPROXYAPI_PROVIDER_CONTRIBUTION), provenance: 'first_party' }]);
      const input = { action: 'createContribution', connectionId: 'pc_new', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi',
        displayName: 'Main gateway', savedSecretId: null, enable: true,
        gatewayPlacement: { kind: 'machine', machineId: 'offline-hub' },
        roleModels: { reviewer: 'fast-helper' },
        deployment: { kind: 'managedLocal', purposeBindingDefaults: { 'openai-upstream': pool } } };
      expect(PROVIDER_ACTION_INPUT_SCHEMAS_V1['providers.connections.create_contribution'].safeParse(input).success).toBe(true);
      const result = await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', input), {});
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { connection: { deployment: { kind: 'managedLocal', targetMachineId: 'offline-hub' },
        gatewayPlacement: input.gatewayPlacement, grants: { accountEnabled: true } } } });
      expect(row.writes).toBe(1);
      expect(row.catalog.connections).toEqual([...connections, expect.objectContaining({ id: 'pc_new',
        deployment: { kind: 'managedLocal' }, gatewayPlacement: input.gatewayPlacement,
        roleModels: input.roleModels, purposeBindingDefaults: { 'openai-upstream': pool } })]);
      expect(row.catalog.accountGrants.map(grant => grant.connectionId)).toEqual(['pc_new']);
      const retry = input;
      expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', retry), {})).toMatchObject({ ok: true });
      expect(row.catalog.connections).toHaveLength(connections.length + 1);
      const beforeChangedRetry = row.writes;
      expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
        ...retry, gatewayPlacement: { kind: 'machine', machineId: 'different-hub' },
      }), {})).toMatchObject({ ok: false, errorCode: 'provider_connection_changed' });
      expect(row.writes).toBe(beforeChangedRetry);
    }
  });
  it('does not convert an existing default external connection during managed creation', async () => {
    const existing = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_default', source: { kind: 'contribution',
      contributionKey: 'happier.provider.cliproxyapi/cliproxyapi' }, role: 'default', displayName: 'CLIProxyAPI',
      displayNameMode: 'automatic', revision: 0, createdAt: 1, updatedAt: 1 });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [existing] });
    row.setDefinitions([{ contributionKey: 'happier.provider.cliproxyapi/cliproxyapi',
      definition: ProviderContributionV1Schema.parse(CLIPROXYAPI_PROVIDER_CONTRIBUTION), provenance: 'first_party' }]);
    const result = await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_new', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi',
      displayName: null, savedSecretId: null, enable: true, deployment: { kind: 'managedLocal', purposeBindingDefaults: {} },
    }), {});
    expect(result).toMatchObject({ ok: false, errorCode: 'provider_connection_changed' });
    expect(row.writes).toBe(0);
    expect(row.catalog.connections).toEqual([existing]);
  });
  it('offers for a Machine that takes no sign-in only what a start there can use, and keeps the refusal for a gateway', async () => {
    const machineId = 'machine-restricted';
    const agentTargetKey = 'agent:happier.agent.codex/codex';
    const cause = refuseActionOnSessionWithoutRequesterSignInV1().failureCause;
    const contributionKey = 'happier.provider.cliproxyapi/cliproxyapi';
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [
      ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_key', source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' },
        role: 'named', displayName: 'DeepSeek', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 }),
      ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_gateway', source: { kind: 'contribution', contributionKey }, deployment: { kind: 'managedLocal' },
        role: 'named', displayName: 'Gateway', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 }),
      ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_no_models', source: { kind: 'custom', template: normalizeCustomProviderTemplateV1({
        name: 'Hosted', protocol: 'openai-chat', baseUrl: 'https://models.example.test/v1', catalog: 'manual' }) },
        role: 'named', displayName: 'Hosted', displayNameMode: 'custom', revision: 1, createdAt: 1, updatedAt: 1 }),
    ] }, () => ({ acceptsProtocols: ['openai-chat', 'openai-responses'], required: { streaming: true },
      credentialSupport: { supportsNoAuth: false, apiKeyTransports: [{ protocol: 'openai-chat',
        destination: { kind: 'httpHeader', names: 'anyValidated', formats: ['bearer'] } }] },
      authIsolation: { suppressConnectedServiceIds: [], ownedEnvKeys: [] }, materialization: 'spawnEnv',
      applyPolicy: 'restart_session', supportsFreeformModelIds: true }));
    row.setDefinitions([{ contributionKey: 'happier.provider.deepseek/deepseek',
      definition: ProviderContributionV1Schema.parse(DEEPSEEK_PROVIDER_CONTRIBUTION), provenance: 'first_party' },
    { contributionKey, definition: ProviderContributionV1Schema.parse(CLIPROXYAPI_PROVIDER_CONTRIBUTION), provenance: 'first_party' }]);
    const enable = (connectionId: string) => row.execute(parseProviderActionRequestV1('providers.connections.enabled.set',
      { action: 'setEnabled', scope: 'machine', machineId, connectionId, enabled: true }), { surface: 'ui' }, { machineId, cause });
    const authorization = async (sourceConnectionId: string) => {
      const answer = await row.execute(parseProviderActionRequestV1('providers.models.projection',
        { machineId, agentTargetKey, sourceConnectionId }), {}, { machineId, cause });
      return PROVIDER_ACTION_OUTPUT_SCHEMAS_V1['providers.models.projection'].parse(answer.ok ? answer.result : answer);
    };

    expect(await enable('pc_key')).toMatchObject({ ok: true });
    expect(await authorization('pc_key')).toMatchObject({ groups: [{ authorization: { authorized: false, error: { code: 'provider_secret_missing' } } }] });
    await row.execute(parseProviderActionRequestV1('providers.connections.secrets.bind',
      { action: 'bindSecret', scope: 'account', connectionId: 'pc_key', credentialSlotId: 'apiKey', savedSecretId: 'secret-1' }), {});
    expect(await authorization('pc_key')).toMatchObject({ groups: [{ authorization: { authorized: true } }] });

    // Without a saved model the source still comes, so a model can be named by its id.
    expect(await enable('pc_no_models')).toMatchObject({ ok: true });
    expect(await authorization('pc_no_models')).toMatchObject({ groups: [{ authorization: { authorized: true }, catalogObserved: false, rows: [] }] });

    const writes = row.writes;
    expect(await enable('pc_gateway')).toMatchObject({ ok: false, details: { failureCause: cause } });
    expect(row.writes).toBe(writes);
    expect(await authorization('pc_gateway')).toMatchObject({ groups: [{ authorization: { authorized: false, error: { failureCause: cause } } }] });
  });
  it('refuses enabled first Gateway creation without a source and accepts a disabled draft', async () => {
    const row = accountRow();
    const contributionKey = 'happier.provider.cliproxyapi/cliproxyapi';
    row.setDefinitions([{ contributionKey, definition: ProviderContributionV1Schema.parse(CLIPROXYAPI_PROVIDER_CONTRIBUTION),
      provenance: 'first_party' }]);
    const input = {
      action: 'createContribution', connectionId: 'pc_unbound', contributionKey, displayName: 'Unbound Gateway',
      savedSecretId: null, deployment: { kind: 'managedLocal', purposeBindingDefaults: {} },
    };
    const create = (enable: boolean) => row.execute(
      parseProviderActionRequestV1('providers.connections.create_contribution', { ...input, enable }), {});
    const result = await create(true);
    expect({ result, connections: row.catalog.connections, grants: row.catalog.accountGrants }).toMatchObject({
      result: { ok: false, errorCode: 'provider_connection_invalid',
        details: { connectionId: input.connectionId, reason: 'managed_purpose_bindings_missing' } },
      connections: [],
      grants: [],
    });
    expect(row.writes).toBe(0);
    expect(await create(false)).toMatchObject({ ok: true, result: { created: true } });
    expect(row.catalog.connections).toEqual([expect.objectContaining({ id: input.connectionId, deployment: { kind: 'managedLocal' } })]);
    expect(row.catalog.accountGrants).toEqual([]);
    const savedDraft = row.catalog.connections[0];
    expect(await create(true)).toMatchObject({ ok: false, errorCode: 'provider_connection_invalid',
      details: { connectionId: input.connectionId, reason: 'managed_purpose_bindings_missing' } });
    expect({ connections: row.catalog.connections, grants: row.catalog.accountGrants, writes: row.writes })
      .toEqual({ connections: [savedDraft], grants: [], writes: 1 });
  });

  it('never persists a partial gateway when slot admission or the catalog CAS refuses creation', async () => {
    for (const failure of ['slot', 'external', 'conflict'] as const) {
      const row = accountRow();
      row.setDefinitions([{ contributionKey: 'happier.provider.cliproxyapi/cliproxyapi',
        definition: ProviderContributionV1Schema.parse(CLIPROXYAPI_PROVIDER_CONTRIBUTION), provenance: 'first_party' }]);
      if (failure === 'conflict') row.setOutcome('conflict');
      const result = await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
        action: 'createContribution', connectionId: 'pc_new', contributionKey: 'happier.provider.cliproxyapi/cliproxyapi',
        displayName: 'Main gateway', savedSecretId: null, enable: true,
        gatewayPlacement: { kind: 'machine', machineId: 'offline-hub' },
        deployment: failure === 'external' ? { kind: 'external' } : { kind: 'managedLocal', purposeBindingDefaults: {
          [failure === 'conflict' ? 'openai-upstream' : 'undeclared-slot']: {
            kind: 'group', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, groupId: 'pool',
          },
        } },
      }), {});
      expect(result).toMatchObject({ ok: false, errorCode: failure === 'conflict' ? 'provider_connection_changed' : 'provider_connection_invalid' });
      expect(row.writes).toBe(failure === 'conflict' ? 1 : 0);
      expect(row.catalog.connections).toEqual([]);
      expect(row.catalog.accountGrants).toEqual([]);
    }
  });
  const customTemplate = CustomProviderTemplateV1Schema.parse({ v: 1, name: 'Custom',
    endpointTemplates: [{ id: 'chat', protocol: 'openai-chat', baseUrl: 'https://custom.example/v1',
      capabilities: { streaming: 'unknown', toolRoundTrips: 'unknown', statefulResponses: 'unknown', reasoningControls: 'unknown' } }],
    credential: { kind: 'apiKey', required: true, transports: [{ id: 'key', protocols: ['openai-chat'],
      uses: ['probe', 'runtime'], destination: { kind: 'httpHeader', name: 'Authorization', format: 'bearer' } }] },
    catalog: { source: 'manual', manualModelPolicy: 'allowed' } });

  it.each([
    ['providers.models.source_visibility.set', { action: 'setConnectionVisibility', connectionId: 'pc_target', shown: false }],
    ['providers.models.visibility.set', { action: 'setVisibility',
      ref: { scope: 'allAgents', providerConnectionId: 'pc_target', modelId: 'model' }, hidden: true }],
    ['providers.models.visibility.reset', { action: 'resetVisibility', scope: { kind: 'connection', connectionId: 'pc_target' } }],
    ['providers.models.visibility.bulk', { action: 'bulkVisibility', changes: [
      { ref: { scope: 'agent', agentTargetKey: 'backend:codex', providerConnectionId: null, modelId: 'native' }, hidden: true },
      { ref: { scope: 'allAgents', providerConnectionId: 'pc_live', modelId: 'live' }, hidden: true },
      { ref: { scope: 'agent', agentTargetKey: 'backend:codex', providerConnectionId: 'pc_target', modelId: 'model' }, hidden: true },
    ] }],
  ] as const)('refuses %s for missing or deleted connections without committing any visibility change', async (actionId, input) => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_live',
      source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' }, role: 'named',
      displayName: 'Live', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1 });
    for (const deleted of [false, true]) {
      const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1,
        connections: deleted ? [connection, { ...connection, id: 'pc_target' }] : [connection] });
      if (deleted) expect(await row.execute(parseProviderActionRequestV1('providers.connections.delete', {
        action: 'delete', connectionId: 'pc_target',
      }), {})).toMatchObject({ ok: true });
      const previous = row.catalog;
      const writes = row.writes;
      expect(await row.execute(parseProviderActionRequestV1(actionId, input), {}))
        .toMatchObject({ ok: false, errorCode: 'provider_connection_not_found',
          details: { code: 'provider_connection_not_found', connectionId: 'pc_target' } });
      expect(row.catalog).toBe(previous);
      expect(row.writes).toBe(writes);
    }
  });

  it.each([
    ['providers.models.source_visibility.set', { action: 'setConnectionVisibility', connectionId: 'pc_target', shown: false }],
    ['providers.models.visibility.set', { action: 'setVisibility',
      ref: { scope: 'allAgents', providerConnectionId: 'pc_target', modelId: 'model' }, hidden: true }],
    ['providers.models.visibility.reset', { action: 'resetVisibility', scope: { kind: 'connection', connectionId: 'pc_target' } }],
  ] as const)('preserves the connection for %s catalog conflict recovery without replay', async (actionId, input) => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_target',
      source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' }, role: 'named',
      displayName: 'Target', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1 });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection] });
    row.setOutcome('conflict');
    const previous = row.catalog;
    expect(await row.execute(parseProviderActionRequestV1(actionId, input), {}))
      .toMatchObject({ ok: false, errorCode: 'provider_connection_changed',
        details: { connectionId: connection.id, action: 'review_connection' } });
    expect(row.catalog).toBe(previous);
    expect(row.writes).toBe(1);
  });

  it('preserves native and connection visibility scopes through successful Account mutations', async () => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_live',
      source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' }, role: 'named',
      displayName: 'Live', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1 });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection] });
    const native = { scope: 'agent', agentTargetKey: 'backend:codex', providerConnectionId: null, modelId: 'native' } as const;
    const provider = { scope: 'allAgents', providerConnectionId: connection.id, modelId: 'provider' } as const;
    expect(await row.execute(parseProviderActionRequestV1('providers.models.source_visibility.set', {
      action: 'setConnectionVisibility', connectionId: connection.id, shown: false,
    }), {})).toMatchObject({ ok: true, result: { status: 'updated' } });
    expect(row.catalog.modelPickerVisibilityByConnectionId).toEqual({ [connection.id]: false });
    expect(await row.execute(parseProviderActionRequestV1('providers.models.source_visibility.set', {
      action: 'setConnectionVisibility', connectionId: connection.id, shown: null,
    }), {})).toMatchObject({ ok: true });
    expect(row.catalog.modelPickerVisibilityByConnectionId).toBeUndefined();
    expect(await row.execute(parseProviderActionRequestV1('providers.models.visibility.set', {
      action: 'setVisibility', ref: native, hidden: true,
    }), {})).toMatchObject({ ok: true });
    expect(await row.execute(parseProviderActionRequestV1('providers.models.visibility.bulk', {
      action: 'bulkVisibility', changes: [{ ref: native, hidden: false }, { ref: provider, hidden: true }],
    }), {})).toMatchObject({ ok: true });
    expect(row.catalog.modelVisibilityByRef).toEqual({ [serializeModelVisibilityRefV1(provider)]: 'hidden' });
    expect(await row.execute(parseProviderActionRequestV1('providers.models.visibility.set', {
      action: 'setVisibility', ref: native, hidden: true,
    }), {})).toMatchObject({ ok: true });
    expect(await row.execute(parseProviderActionRequestV1('providers.models.visibility.reset', {
      action: 'resetVisibility', scope: { kind: 'connection', connectionId: connection.id },
    }), {})).toMatchObject({ ok: true });
    expect(row.catalog.modelVisibilityByRef).toEqual({ [serializeModelVisibilityRefV1(native)]: 'hidden' });
    expect(await row.execute(parseProviderActionRequestV1('providers.models.visibility.reset', {
      action: 'resetVisibility', scope: { kind: 'agent', agentTargetKey: native.agentTargetKey },
    }), {})).toMatchObject({ ok: true });
    expect(row.catalog.modelVisibilityByRef).toEqual({});
  });

  it('replaces a custom template at its captured revision without losing bindings or manual models, invalidating changed grants', async () => {
    const row = accountRow();
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_custom', {
      action: 'createCustom', connectionId: 'pc_custom', template: customTemplate, savedSecretId: 'ss_retained',
      manualModels: [{ id: 'manual-model', name: 'Retained model' }], enable: true,
    }), {})).toMatchObject({ ok: true });
    const original = row.catalog;
    const replacement = CustomProviderTemplateV1Schema.parse({ ...customTemplate,
      endpointTemplates: [{ ...customTemplate.endpointTemplates[0], baseUrl: 'https://corrected.example/v1' }],
      credential: { ...customTemplate.credential, transports: [{ ...customTemplate.credential!.transports[0],
        destination: { kind: 'httpHeader', name: 'X-Api-Key', format: 'raw' } }] },
      catalog: { source: 'probe', manualModelPolicy: 'allowed', probes: [{ endpointTemplateId: 'chat', path: '/models', parser: 'openai-models' }] } });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.update', { action: 'update',
      connectionId: 'pc_custom', expectedRevision: 0, template: replacement }), {}))
      .toMatchObject({ ok: true, result: { connection: { revision: 1, probeCapability: 'catalog',
        endpoints: [{ baseUrl: 'https://corrected.example/v1' }], grants: { accountState: 'absent' } } } });
    expect(row.catalog.connections[0]?.source).toEqual({ kind: 'custom', template: replacement });
    expect(row.catalog.connections[0]).toMatchObject({ createdAt: 10, updatedAt: 10 });
    expect(row.catalog.secretBindingsByConnectionId).toEqual(original.secretBindingsByConnectionId);
    expect(row.catalog.manualModelsByConnectionId).toEqual(original.manualModelsByConnectionId);
    expect(row.catalog.accountGrants).toEqual([]);
  });

  it('stays on where it was on after the person themselves changes the address, headers or key placement', async () => {
    const person = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' } } as const;
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_custom', source: { kind: 'custom', template: customTemplate },
      role: 'named', displayName: 'Custom', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1 });
    const other = { v: 1 as const, connectionId: connection.id, machineId: 'machine_never_valid', endpointSetFingerprint: 'other',
      connectionSecurityFingerprint: 'other', confirmedAt: 1 };
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection], machineGrants: [other] });
    const state = async () => describeAccountProviderConnectionsV1(row.catalog, []).connections[0]?.grants;
    const save = (template: typeof customTemplate, context: Parameters<typeof row.execute>[1]) => row.execute(parseProviderActionRequestV1('providers.connections.update',
      { action: 'update', connectionId: connection.id, expectedRevision: row.catalog.connections[0]!.revision, template }), context);
    const moved = (baseUrl: string) => CustomProviderTemplateV1Schema.parse({ ...customTemplate,
      endpointTemplates: [{ ...customTemplate.endpointTemplates[0], baseUrl, publicHeaders: { 'x-tenant': 'blue' } }],
      credential: { ...customTemplate.credential, transports: [{ ...customTemplate.credential!.transports[0],
        destination: { kind: 'httpHeader', name: 'X-Api-Key', format: 'raw' } }] } });

    // Off stays off, and a consent that never matched is not revived.
    expect(await save(moved('https://first.example/v1'), person)).toMatchObject({ ok: true });
    expect(row.catalog).toMatchObject({ accountGrants: [], machineGrants: [] });

    expect(await row.execute(parseProviderActionRequestV1('providers.connections.enabled.set',
      { action: 'setEnabled', connectionId: connection.id, scope: 'account', enabled: true }), {})).toMatchObject({ ok: true });
    expect(await save(moved('https://second.example/v1'), person)).toMatchObject({ ok: true });
    expect(await state()).toMatchObject({ accountState: 'valid' });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.endpoint.set', { action: 'setEndpointOverride', scope: 'account',
      connectionId: connection.id, expectedRevision: row.catalog.connections[0]!.revision, endpointTemplateId: 'chat', baseUrl: 'https://third.example/v1' }), person))
      .toMatchObject({ ok: true, result: { connection: { endpoints: [{ baseUrl: 'https://third.example/v1' }], grants: { accountState: 'valid' } } } });

    // Not the person themselves: turning it on again is theirs.
    for (const [index, somebodyElse] of [{}, { ...person, actionCaller: { kind: 'plugin', pluginId: 'example.plugin' } } as const].entries()) {
      expect(await save(index ? moved('https://other.example/v1') : customTemplate, somebodyElse)).toMatchObject({ ok: true });
      expect(await state()).toMatchObject({ accountState: 'absent' });
      expect(await row.execute(parseProviderActionRequestV1('providers.connections.enabled.set',
        { action: 'setEnabled', connectionId: connection.id, scope: 'account', enabled: true }), {})).toMatchObject({ ok: true });
    }
  });

  /** An Agent asks, somebody answers; Artifact persistence and the Home are the boundaries. */
  function agentAddressChange() {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_custom', source: { kind: 'custom', template: customTemplate },
      role: 'named', displayName: 'Work models', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1 });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection],
      secretBindingsByConnectionId: { [connection.id]: { account: { apiKey: formatSharedSavedSecretRefV1('work-key') } } } });
    let stored: ApprovalRequest | null = null;
    let actions = {};
    const executor = createActionExecutor(createActionExecutorBoundaryFixture({ providerActionExecute: row.execute,
      approvalsCreate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { artifactId: 'address' }; },
      approvalsGet: async () => stored,
      approvalsUpdate: async ({ request }) => { stored = ApprovalRequestV2Schema.parse(request); return { ok: true }; },
      sessionSendMessage: async args => SessionInputAdmissionResultV1Schema.parse({ status: 'accepted', localId: args.localId }),
      isApprovalExecutionOriginCurrent: async () => true,
      readActionsSettings: () => normalizeActionsSettingsV1({ v: 1, ...actions }),
    }));
    const agent = { surface: 'agent', authority: 'account_automation', serverId: 'home', serverIdentityId: 'home', runtimeAccountId: 'owner',
      defaultSessionId: 'session', defaultSessionMachineId: 'machine', actionRequestId: 'change-address',
      actionCaller: { kind: 'session', sessionId: 'session', starterDepth: 0, turnDepth: 0 } } as const;
    return { row, agent, executor, stored: () => stored,
      store: (request: ApprovalRequest) => { stored = request; }, allow: (settings: object) => { actions = settings; },
      async turnOn() {
        expect(await row.execute(parseProviderActionRequestV1('providers.connections.enabled.set',
          { action: 'setEnabled', connectionId: connection.id, scope: 'account', enabled: true }), {})).toMatchObject({ ok: true });
      },
      clear: () => { stored = null; },
      ask: (overrides: object = {}, baseUrl: string | null = 'https://next.example/v1', expectedRevision = 0) => executor.execute('providers.connections.endpoint.set', { action: 'setEndpointOverride', scope: 'account',
        connectionId: connection.id, expectedRevision, endpointTemplateId: 'chat', baseUrl }, { ...agent, ...overrides }),
      approve: (overrides: object = {}) => executor.execute('approval.request.decide', { artifactId: 'address', decision: 'approve' }, {
        surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, serverId: 'home', serverIdentityId: 'home',
        runtimeAccountId: 'owner', ...overrides }),
      state: () => { const shown = describeAccountProviderConnectionsV1(row.catalog, []).connections[0]!;
        return { address: shown.endpoints[0]!.baseUrl, state: shown.grants.accountState }; } };
  }

  it('stays on when the owner approves the question that names the connection and both addresses', async () => {
    const change = agentAddressChange(); await change.turnOn();
    const before = change.state().address;
    expect(await change.ask()).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    expect(change.stored()).toMatchObject({ status: 'open', preview: { summary: expect.stringContaining(
      `Change the address of Work models from ${before} to https://next.example/v1? Its saved key will be used there.`) } });
    expect(await change.approve()).toMatchObject({ ok: true, result: { status: 'executed', execution: { ok: true } } });
    expect(change.state()).toEqual({ address: 'https://next.example/v1', state: 'valid' });
  });

  it('asks an Agent\'s detected Provider by its name and address, and says when a saved key goes there', async () => {
    const candidateId = 'discovery-candidate:v1:found';
    const connection = { ...describeAccountProviderConnectionsV1(agentAddressChange().row.catalog, []).connections[0]!, scope: 'machine' };
    const prepare = (matched: boolean, savedSecretId: string | null = null, id = candidateId) => {
      const input = PROVIDER_ACTION_INPUT_SCHEMAS_V1['providers.connections.enable_detected'].parse({ action: 'enableDetected', machineId: 'machine',
        connectionId: matched ? connection.connectionId : 'pc_new', candidateId: id, displayName: null, savedSecretId });
      // The daemon is the boundary: it says what it found on its computer.
      const deps = createActionExecutorBoundaryFixture({ providerActionExecute: createProviderActionExecuteV1({ assertCurrent() {}, setDefault: async () => ({ status: 'unchanged' }),
        rpc: async () => ({ status: 'success', available: [], availableTruncated: false, diagnostics: [], diagnosticsTruncated: false, connections: matched ? [connection] : [],
          discoveryCandidates: [{ v: 1, machineId: 'machine', contributionKey: 'happier.provider.ollama/ollama', providerName: 'Ollama', endpointTemplateId: 'native',
            normalizedEndpointUrl: 'http://127.0.0.1:11434', candidateId, evidence: { kind: 'attributed_listener' }, ownership: 'adopted',
            connection: matched ? { status: 'matched', connectionId: connection.connectionId } : { status: 'enable_default' } }] }) }) });
      return prepareApprovalRequest({ deps, actionId: 'providers.connections.enable_detected', input, actionArgs: input,
        context: { surface: 'agent', authority: 'account_automation', serverId: 'home' } });
    };
    expect(await prepare(false)).toMatchObject({ preview: { summary: 'Connect Ollama at http://127.0.0.1:11434?' } });
    expect(await prepare(false, 'saved-secret')).toMatchObject({ preview: { summary: 'Connect Ollama at http://127.0.0.1:11434? Its saved key will be used there.' } });
    expect(await prepare(true)).toMatchObject({ preview: { summary: expect.stringContaining('Its saved key will be used there.') } });
    // A Provider that is gone by now has nothing to ask about.
    expect(await prepare(false, null, 'discovery-candidate:v1:gone')).toMatchObject({ ok: false, errorCode: 'provider_authorization_changed' });
  });

  it('needs only the computer and the found Provider to enable it, and says so', () => {
    const id = 'providers.connections.enable_detected';
    const spec = getActionSpec(id);
    const needed = { machineId: 'machine', candidateId: 'discovery-candidate:v1:found' };
    expect(spec.inputSchema.parse(needed)).toEqual({ action: 'enableDetected', ...needed, displayName: null, savedSecretId: null });
    expect(spec.inputSchema.parse({ ...needed, connectionId: 'pc_mine' })).toMatchObject({ connectionId: 'pc_mine' });
    const required = (spec.inputHints?.fields ?? []).filter(field => field.required).map(field => field.path);
    expect(required.sort()).toEqual(Object.keys(needed).sort());
    for (const field of required) expect(spec.inputSchema.safeParse({ ...needed, [field]: undefined }).success).toBe(false);
  });

  it('asks nothing when the address is already set, and still asks before it drops a set address', async () => {
    const change = agentAddressChange(); await change.turnOn();
    const before = change.state();
    const answer = await change.ask({}, before.address);
    expect(answer).toMatchObject({ ok: true, result: { status: 'success', action: 'setEndpointOverride',
      connection: { displayName: 'Work models', endpoints: [{ baseUrl: before.address }] } } });
    expect(change.stored()).toBeNull();
    expect(change.state()).toEqual(before);

    await change.ask(); await change.approve();
    const revision = change.row.catalog.connections[0]!.revision;
    change.clear();
    expect(await change.ask({}, 'https://next.example/v1', revision)).toMatchObject({ ok: true, result: { status: 'success' } });
    expect(change.stored()).toBeNull();
    expect(await change.ask({}, null, revision)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });

    // Setting it for one computer keeps it there when the Account's address changes later.
    const view = describeAccountProviderConnectionsV1(change.row.catalog, []).connections[0]!;
    const patch = { connectionId: view.connectionId, expectedRevision: revision, scope: 'machine', machineId: 'machine', endpointTemplateId: 'chat',
      baseUrl: 'https://next.example/v1' } as const;
    expect(changesNothingAtProviderEndpointV1(prepareProviderEndpointPolicyReviewFromViewV1(view, patch), patch)).toBe(false);
  });

  it('is off after a change its owner did not answer: automatic, another person, by voice, or without the address in the question', async () => {
    const automatic = agentAddressChange(); await automatic.turnOn();
    automatic.allow({ approvalWaivedSurfaces: { 'providers.connections.endpoint.set': ['agent'] } });
    const ran = await automatic.ask();
    expect(ran, JSON.stringify(ran)).toMatchObject({ ok: true, result: { status: 'success' } });
    expect(automatic.stored()).toBeNull();
    expect(automatic.state()).toEqual({ address: 'https://next.example/v1', state: 'stale' });

    for (const answer of ['guest', 'voice', 'unnamed'] as const) {
      const change = agentAddressChange(); await change.turnOn();
      expect(await change.ask()).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
      if (answer === 'unnamed') {
        const { providerEndpointPolicyReview: _shown, ...preview } = change.stored()!.preview as Record<string, unknown>;
        change.store(ApprovalRequestV2Schema.parse({ ...change.stored(), preview }));
      }
      await change.approve(answer === 'guest' ? { runtimeAccountId: 'guest', expectedAccountId: 'guest' } : answer === 'voice' ? { surface: 'voice' } : {});
      expect(change.state().state === 'valid' && change.state().address === 'https://next.example/v1', answer).toBe(false);
    }
  });

  it('does not save an address other than the one its owner approved', async () => {
    const change = agentAddressChange(); await change.turnOn();
    await change.ask();
    const before = change.state();
    const shown = change.stored()!;
    change.store(ApprovalRequestV2Schema.parse({ ...shown, actionArgs: { ...shown.actionArgs as object, baseUrl: 'https://elsewhere.example/v1' } }));
    await change.approve();
    expect(change.state()).toEqual(before);
  });

  it.each([
    { meanwhile: 'renamed', headers: false, saved: true }, { meanwhile: 'other address', headers: false, saved: false },
    // The question shows the headers as they were, so a change of both waits for nothing else to change.
    { meanwhile: 'renamed', headers: true, saved: false },
  ] as const)('an approved address counts while the connection still has the address the question showed ($meanwhile, headers $headers)', async ({ meanwhile, headers, saved }) => {
    const change = agentAddressChange(); await change.turnOn();
    const connectionId = change.row.catalog.connections[0]!.id;
    await change.executor.execute('providers.connections.endpoint.set', { action: 'setEndpointOverride', scope: 'account', connectionId,
      expectedRevision: 0, endpointTemplateId: 'chat', baseUrl: 'https://next.example/v1', ...(headers ? { publicHeaders: { 'X-Region': 'eu' } } : {}) }, change.agent);
    expect(change.stored()).toMatchObject({ status: 'open' });
    expect(await change.row.execute(meanwhile === 'renamed'
      ? parseProviderActionRequestV1('providers.connections.update', { action: 'update', connectionId, expectedRevision: 0, displayName: 'Home models' })
      : parseProviderActionRequestV1('providers.connections.endpoint.set', { action: 'setEndpointOverride', scope: 'account', connectionId,
        expectedRevision: 0, endpointTemplateId: 'chat', baseUrl: 'https://other.example/v1' }), {})).toMatchObject({ ok: true });
    const before = change.state();
    const answer = await change.approve();
    expect(change.state(), JSON.stringify(answer)).toEqual(saved ? { address: 'https://next.example/v1', state: 'valid' } : before);
    if (saved) expect(change.row.catalog.connections[0]).toMatchObject({ displayName: 'Home models', revision: 2 });
  });

  it.each([['https://old.example/v1', 'https://next.example/v1', 7], ['https://other.example/v1', 'https://next.example/v1', 0],
    // A reset leads to the shared address, which can have changed since the question.
    ['https://old.example/v1', null, 0]] as const)(
    'saves one computer\'s approved address after other changes only while it still has the address shown (now %s, asked for %s)', async (baseUrl, asked, sentRevision) => {
      const described = describeAccountProviderConnectionsV1(agentAddressChange().row.catalog, []).connections[0]!;
      const connection = { ...described, scope: 'machine', revision: 7, endpoints: described.endpoints.map(endpoint => ({ ...endpoint, baseUrl })) };
      const revisions: unknown[] = [];
      // The daemon is the boundary: it saves only at the connection's present revision.
      const execute = createProviderActionExecuteV1({ assertCurrent() {}, setDefault: async () => ({ status: 'unchanged' }), rpc: async ({ request }) => {
        if (request.actionId === 'providers.connections.describe') return { status: 'success', available: [], availableTruncated: false, discoveryCandidates: [], diagnostics: [], diagnosticsTruncated: false, connections: [connection] };
        if (request.actionId !== 'providers.connections.endpoint.set') throw new Error(request.actionId);
        revisions.push(request.input.expectedRevision);
        return request.input.expectedRevision === 7 ? { status: 'success', action: 'setEndpointOverride', connection }
          : { status: 'error', error: createProviderErrorV1('provider_connection_changed', { connectionId: described.connectionId, machineId: 'machine' }) };
      } });
      const result = await execute(parseProviderActionRequestV1('providers.connections.endpoint.set', { action: 'setEndpointOverride', scope: 'machine',
        machineId: 'machine', connectionId: described.connectionId, expectedRevision: 0, endpointTemplateId: 'chat', baseUrl: asked }),
      { approvedActionReplay: { artifactId: 'address', approvedProviderAddress: { connection: 'Work models', from: 'https://old.example/v1',
        to: 'https://next.example/v1', keySaved: true } } });
      expect(revisions).toEqual([sentRevision]);
      expect(result).toMatchObject({ ok: true, result: { status: sentRevision === 7 ? 'success' : 'error' } });
    });

  it.each(['on', 'off', 'refused', 'unreachable'] as const)('after its owner approves one computer\'s new address it is as before there (%s)', async before => {
    const connection = describeAccountProviderConnectionsV1(agentAddressChange().row.catalog, []).connections[0]!;
    const view = (state: 'valid' | 'stale' | 'absent', baseUrl: string) => ({ ...connection, scope: 'machine', endpoints: connection.endpoints
      .map(endpoint => ({ ...endpoint, baseUrl })), grants: { ...connection.grants, machineState: state, effectiveState: state } });
    const wasOn = before !== 'off';
    const requests: string[] = [];
    // The daemon is the boundary: it says how the connection is now, saves the address and answers a later enable.
    const execute = createProviderActionExecuteV1({ assertCurrent() {}, setDefault: async () => ({ status: 'unchanged' }), rpc: async ({ request }) => {
      requests.push(request.actionId);
      if (request.actionId === 'providers.connections.describe') return { status: 'success', available: [], availableTruncated: false, discoveryCandidates: [], diagnostics: [], diagnosticsTruncated: false, connections: [view(wasOn ? 'valid' : 'absent', 'https://old.example/v1')] };
      if (request.actionId === 'providers.connections.endpoint.set') return { status: 'success', action: 'setEndpointOverride', connection: view(wasOn ? 'stale' : 'absent', 'https://next.example/v1') };
      if (before === 'unreachable') throw new Error('connection lost');
      return before === 'refused' ? { status: 'error', error: createProviderErrorV1('provider_connection_not_found', { machineId: 'machine', connectionId: connection.connectionId }) }
        : { status: 'success', action: 'setEnabled', connection: view('valid', 'https://next.example/v1') };
    } });
    const result = await execute(parseProviderActionRequestV1('providers.connections.endpoint.set', { action: 'setEndpointOverride', scope: 'machine',
      machineId: 'machine', connectionId: connection.connectionId, expectedRevision: 0, endpointTemplateId: 'chat', baseUrl: 'https://next.example/v1' }),
    { approvedActionReplay: { artifactId: 'address', approvedProviderAddress: { connection: 'Work models', from: 'https://old.example/v1',
      to: 'https://next.example/v1', keySaved: true } } });
    expect(requests.includes('providers.connections.enabled.set')).toBe(wasOn);
    // The save stands in every case; a refused enable says why it is off.
    expect(result).toMatchObject({ ok: true, result: { action: 'setEndpointOverride', connection: {
      endpoints: [{ baseUrl: 'https://next.example/v1' }], grants: { effectiveState: before === 'on' ? 'valid' : wasOn ? 'stale' : 'absent' },
      ...(before === 'refused' ? { authorizationError: { code: 'provider_connection_not_found' } } : before === 'unreachable' ? { authorizationError: { code: expect.any(String) } } : {}) } } });
  });

  it.each([
    { mode: 'plain', by: 'owner', renewed: true }, { mode: 'encrypted', by: 'owner', renewed: true }, { mode: 'plain', by: 'approval', renewed: true },
    { mode: 'plain', by: 'agent', renewed: false }, { mode: 'plain', by: 'sharedByAnother', renewed: false }, { mode: 'plain', by: 'offline', renewed: false },
    { mode: 'encrypted', by: 'homeNamesAnother', renewed: false }, { mode: 'encrypted', by: 'homeAddsRoute', renewed: false },
  ] as const)('carries the Team share of a connection along with its owner\'s own change only ($mode, $by)', async ({ mode, by, renewed }) => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_custom', source: { kind: 'custom', template: customTemplate },
      role: 'named', displayName: 'Work models', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1 });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection] });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.enabled.set',
      { action: 'setEnabled', connectionId: connection.id, scope: 'account', enabled: true }), {})).toMatchObject({ ok: true });
    const fingerprint = () => row.catalog.accountGrants[0]!.connectionSecurityFingerprint;
    const shared = { v: 1, kind: 'provider_connection', connectionId: connection.id, connectionSecurityFingerprint: fingerprint(), credentialSlotId: 'apiKey' } as const;
    const brokerPlacement = { kind: 'machine', machineId: 'machine' } as const;
    const share = { id: 'share', teamId: 'team', custodianAccountId: 'owner', displayName: { content: { t: 'plain', v: 'Work models' }, recipientEnvelope: null },
      enabled: true, revision: 3, deliveryPolicy: { preferredAllowedModes: by === 'homeAddsRoute' ? ['brokered', 'direct'] : ['brokered'] }, sessionUsePolicy: 'personal_allowed',
      // The Home shows a share's source to the person who shared it only.
      source: by === 'sharedByAnother' ? null : by === 'homeNamesAnother' ? { ...shared, connectionId: 'pc_other' } : shared, sourcePresentation: { kind: 'provider', provider: null }, requestPolicy: null, brokerPlacement,
      allMembersAllowedRoutes: ['brokered'], groupGrants: [], memberGrants: [], readiness: { kind: 'available' }, recoveryAction: null,
      brokerPresentation: { selectedTarget: null, eligibleTargets: [], selectedPool: null, eligiblePools: [] }, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
    const noShareCapabilities = { manageAudience: false, managePolicy: false, manageLimits: false, updateBrokerPlacement: true, narrowDisclosure: true,
      refreshDirectMaterial: false, disable: true, enable: false, delete: true };
    const updates: unknown[] = [];
    let recorded: unknown = { v: 1, kind: 'team_credential_shares', shares: [{ statement: addRecipientsToShareStatementV1(null, [{ kind: 'team', teamId: 'team' }]),
      resourceId: 'share', source: projectTeamCredentialShareSourceV1(shared), routes: ['brokered'], unencryptedRecipients: false }] };
    const before = recorded;
    const executor = createActionExecutor(createActionExecutorBoundaryFixture({ providerActionExecute: row.execute, presentUserActionConfirmation: async () => true,
      readActionsSettings: () => normalizeActionsSettingsV1({ v: 1, approvalWaivedSurfaces: { 'providers.connections.endpoint.set': ['agent'] } }),
      teamCredentialShareRecord: async () => mode === 'plain' ? { mode: 'plain' } : { mode: 'e2ee', accountId: 'owner', store: createTeamCredentialShareStoreV1({
        read: async () => ({ value: recorded, version: 1 }), compareAndSet: async value => { recorded = value; return { success: true, version: 1 }; } }) },
      // The Home is the boundary.
      homeDomainAction: async ({ actionId, input }) => {
        if (by === 'offline') throw new Error('offline');
        if (actionId === 'teams.credentials.sourceResources.list') return { resources: [{ id: share.id, displayName: share.displayName, enabled: true, revision: 3,
          deliveryPolicy: share.deliveryPolicy, brokerPlacement, brokerPresentation: share.brokerPresentation, readiness: share.readiness, recoveryAction: null,
          capabilities: noShareCapabilities, createdAt: share.createdAt, updatedAt: share.updatedAt }], nextCursor: null };
        if (actionId === 'teams.credentials.get') return share;
        if (actionId === 'teams.credentials.update') { updates.push(input); return { resourceId: 'share', revision: 4 }; }
        throw new Error(actionId);
      } }));
    const person = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' }, serverId: 'home', serverIdentityId: 'home', runtimeAccountId: 'owner' } as const;
    const agent = { ...person, surface: 'agent', authority: 'account_automation', defaultSessionId: 'session',
      actionCaller: { kind: 'session', sessionId: 'session', starterDepth: 0, turnDepth: 0 } } as const;
    const change = { action: 'setEndpointOverride', scope: 'account', connectionId: connection.id, expectedRevision: 0, endpointTemplateId: 'chat',
      baseUrl: 'https://next.example/v1' } as const;
    const saved = by === 'approval' ? await row.execute(parseProviderActionRequestV1('providers.connections.endpoint.set', change), { ...agent,
      approvedActionReplay: { artifactId: 'address', approvedProviderAddress: { connection: 'Work models', from: 'https://old.example/v1',
        to: 'https://next.example/v1', keySaved: true } },
      carryOwnTeamShares: async moved => { updates.push({ moved: moved.fingerprints.get(shared.connectionSecurityFingerprint) }); } })
      : await executor.execute('providers.connections.endpoint.set', change, by === 'agent' ? agent : person);
    expect(saved, JSON.stringify(saved)).toMatchObject({ ok: true, result: { status: 'success' } });
    if (by !== 'agent') expect(fingerprint()).not.toBe(shared.connectionSecurityFingerprint);
    expect(updates).toEqual(!renewed ? [] : by === 'approval' ? [{ moved: fingerprint() }] : [{ resourceId: 'share', expectedRevision: 3, replacement: { custodian: {
      source: { ...shared, connectionSecurityFingerprint: fingerprint() }, deliveryPolicy: share.deliveryPolicy, brokerPlacement } } }]);
    expect(recorded).toEqual(before);
  });

  it('rejects stale custom edits and template replacement on built-in connections before catalog writes', async () => {
    const custom = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_custom', source: { kind: 'custom', template: customTemplate },
      role: 'named', displayName: 'Custom', displayNameMode: 'custom', revision: 2, createdAt: 1, updatedAt: 1 });
    const builtIn = ProviderConnectionV1Schema.parse({ ...custom, id: 'pc_builtin',
      source: { kind: 'contribution', contributionKey: 'happier.provider.deepseek/deepseek' } });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [custom, builtIn] });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.update', { action: 'update',
      connectionId: custom.id, expectedRevision: 1, template: customTemplate }), {}))
      .toMatchObject({ ok: false, errorCode: 'provider_connection_changed' });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.update', { action: 'update',
      connectionId: builtIn.id, expectedRevision: 2, template: customTemplate }), {}))
      .toMatchObject({ ok: false, errorCode: 'provider_connection_invalid' });
    expect(row.writes).toBe(0);
    expect(row.catalog.connections).toEqual([custom, builtIn]);
  });

  it('keeps grants for a custom template name-only edit and preserves catalog CAS refusal', async () => {
    const row = accountRow();
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_custom', {
      action: 'createCustom', connectionId: 'pc_custom', template: customTemplate, savedSecretId: null,
      manualModels: [], enable: true,
    }), {})).toMatchObject({ ok: true });
    const grants = row.catalog.accountGrants;
    const request = parseProviderActionRequestV1('providers.connections.update', { action: 'update', connectionId: 'pc_custom',
      expectedRevision: 0, template: { ...customTemplate, name: 'Corrected name' } });
    row.setOutcome('conflict');
    const writesBeforeConflict = row.writes;
    expect(await row.execute(request, {})).toMatchObject({ ok: false, errorCode: 'provider_connection_changed',
      details: { retryable: true, action: 'review_connection' } });
    expect(row.writes).toBe(writesBeforeConflict + 1);
    expect(row.catalog.connections[0]?.revision).toBe(0);
    row.setOutcome('updated');
    expect(await row.execute(request, {})).toMatchObject({ ok: true, result: { connection: { revision: 1, grants: { accountState: 'valid' } } } });
    expect(row.catalog.accountGrants).toEqual(grants);
    expect(row.catalog.connections[0]?.source).toEqual({ kind: 'custom', template: { ...customTemplate, name: 'Corrected name' } });
  });

  it('retains overrides and grants for unchanged machine endpoints while withdrawing grants whose effective endpoint changed', async () => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_custom', source: { kind: 'custom', template: customTemplate },
      role: 'named', displayName: 'Custom', displayNameMode: 'custom', revision: 2, createdAt: 1, updatedAt: 1,
      endpointOverridesByMachineId: { machine_fixed: [{ endpointTemplateId: 'chat', baseUrl: 'https://fixed.example/v1' }] } });
    const grant = { v: 1 as const, connectionId: connection.id, endpointSetFingerprint: 'retained-endpoint',
      connectionSecurityFingerprint: 'retained-security', confirmedAt: 1 };
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection],
      machineGrants: [{ ...grant, machineId: 'machine_fixed' }, { ...grant, machineId: 'machine_inherits' }] });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.update', { action: 'update', connectionId: connection.id,
      expectedRevision: 2, template: { ...customTemplate,
        endpointTemplates: [{ ...customTemplate.endpointTemplates[0], baseUrl: 'https://corrected.example/v1' }] } }), {}))
      .toMatchObject({ ok: true });
    expect(row.catalog.connections[0]?.endpointOverridesByMachineId).toEqual(connection.endpointOverridesByMachineId);
    expect(row.catalog.machineGrants).toEqual([{ ...grant, machineId: 'machine_fixed' }]);
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.update', { action: 'update', connectionId: connection.id,
      expectedRevision: 3, template: { ...customTemplate,
        endpointTemplates: [{ ...customTemplate.endpointTemplates[0], id: 'renamed' }] } }), {})).toMatchObject({ ok: true });
    expect(row.catalog.connections[0]?.endpointOverridesByMachineId?.machine_fixed).toEqual([]);
    expect(row.catalog.machineGrants).toEqual([]);
  });
  it('saves a built-in connection, reloads its Account description and static/manual models without a machine', async () => {
    const row = accountRow();
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.describe', {}), {}))
      .toMatchObject({ ok: true, result: { status: 'success', available: [{ kind: 'frontier' }], connections: [] } });
    const created = await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_work', contributionKey: 'happier.provider.deepseek/deepseek',
      displayName: 'Work', savedSecretId: null, enable: true,
    }), {});
    expect(created).toMatchObject({ ok: true, result: { status: 'success', action: 'createContribution',
      connection: { grants: { accountEnabled: true }, authorized: false, runtime: { health: 'not_checked' } } } });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.describe', {}), {}))
      .toMatchObject({ ok: true, result: { status: 'success', available: [], connections: [{ displayName: 'Work' }] } });
    expect(await row.execute(parseProviderActionRequestV1('providers.models.list', { connectionId: 'pc_work' }), {}))
      .toMatchObject({ ok: true, result: { status: 'success', connectionRevision: 0, modelLoadAction: 'machine_required', catalogObserved: false,
        models: [{ source: 'static' }, { source: 'static' }] } });
  });

  it('allows Account rename and deletion of a retained connection when its declaration is unavailable', async () => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_missing',
      source: { kind: 'contribution', contributionKey: 'missing.provider/source' }, role: 'named',
      displayName: 'Retained', displayNameMode: 'custom', revision: 2, createdAt: 1, updatedAt: 1 });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection] }); row.clearDefinitions();
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.update', { action: 'update',
      connectionId: connection.id, expectedRevision: 2, displayName: 'Renamed' }), {}))
      .toMatchObject({ ok: true, result: { connection: { displayName: 'Renamed', sourceStatus: 'unavailable' } } });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.delete', { action: 'delete', connectionId: connection.id }), {}))
      .toMatchObject({ ok: true, result: { deletedConnectionId: connection.id } });
    expect(row.catalog.connections).toEqual([]);
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.describe', { connectionId: connection.id }), {}))
      .toMatchObject({ ok: true, result: { connections: [], deletedConnection: {
        connectionId: connection.id, contributionKey: 'missing.provider/source', lastDisplayName: 'Renamed', deletedAt: 10,
      } } });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.describe', { connectionId: 'pc_never' }), {}))
      .toMatchObject({ ok: true, result: { connections: [], deletedConnection: null } });
  });

  it('returns a create CAS refusal without replay and never replays an uncertain receipt', async () => {
    const row = accountRow(); row.setOutcome('conflict');
    const request = parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_work', contributionKey: 'happier.provider.deepseek/deepseek',
      displayName: 'Draft', savedSecretId: null, enable: false,
    });
    expect(await row.execute(request, {})).toMatchObject({ ok: false, errorCode: 'provider_connection_changed',
      details: { code: 'provider_connection_changed', connectionId: 'pc_work', retryable: true, action: 'review_connection' } });
    expect(row.catalog.connections).toEqual([]);
    expect(row.writes).toBe(1);
    expect(row.reads).toBe(1);
    row.setOutcome('outcome_unknown');
    expect(await row.execute(request, {})).toMatchObject({ ok: false, errorCode: 'provider_catalog_outcome_unknown' });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.describe', { connectionId: 'pc_work' }), {}))
      .toMatchObject({ ok: true, result: { connections: [{ displayName: 'Draft' }] } });
    expect(row.writes).toBe(2);
  });

  it('refuses an undeclared Gateway purpose before committing Account mode configuration', async () => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_gateway',
      source: { kind: 'contribution', contributionKey: 'example.gateway/source' }, role: 'named',
      displayName: 'Gateway', displayNameMode: 'custom', revision: 2, createdAt: 1, updatedAt: 1 });
    const definition = ProviderContributionV1Schema.parse({ ...DEEPSEEK_PROVIDER_CONTRIBUTION,
      catalog: { ...DEEPSEEK_PROVIDER_CONTRIBUTION.catalog, sourceRegistryVersion: 'account-gateway/v1' },
      connectedAccounts: [{ purpose: 'upstream', service: { pluginId: 'example.auth', localId: 'account' }, required: false }],
      managedRuntime: { kind: 'managed', endpointTemplateIds: DEEPSEEK_PROVIDER_CONTRIBUTION.endpointTemplates.map(endpoint => endpoint.id),
         } });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection] });
    row.setDefinitions([{ contributionKey: 'example.gateway/source', definition, provenance: 'external' }]);
    const managedConnection = { ...connection, deployment: { kind: 'managedLocal' as const } };
    const managedRow = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [managedConnection] });
    managedRow.setDefinitions([{ contributionKey: 'example.gateway/source', definition, provenance: 'external' }]);
    expect(await managedRow.execute(parseProviderActionRequestV1('providers.connections.describe', { connectionId: connection.id }), {}))
      .toMatchObject({ ok: true, result: { connections: [{ runtime: { gateway: { status: 'not_checked', reachability: 'not_checked' } } }] } });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.update', { action: 'update', connectionId: connection.id,
      expectedRevision: 2, deployment: { kind: 'managedLocal', purposeBindingDefaults: {
        foreign: { kind: 'group', service: { pluginId: 'example.auth', localId: 'account' }, groupId: 'pool' },
      } } }), {})).toMatchObject({ ok: false, errorCode: 'provider_connection_invalid' });
    expect(row.writes).toBe(0);
    expect(row.catalog.connections[0]?.deployment.kind).toBe('external');
  });

  it('refuses credentials on managed deployment while allowing stale Account bindings to be cleared', async () => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_gateway',
      source: { kind: 'contribution', contributionKey: 'example.gateway/source' }, role: 'named',
      displayName: 'Gateway', displayNameMode: 'custom', deployment: { kind: 'managedLocal' }, revision: 2, createdAt: 1, updatedAt: 1 });
    const definition = ProviderContributionV1Schema.parse({ ...DEEPSEEK_PROVIDER_CONTRIBUTION,
      catalog: { ...DEEPSEEK_PROVIDER_CONTRIBUTION.catalog, sourceRegistryVersion: 'account-gateway/v1' },
      managedRuntime: { kind: 'managed', endpointTemplateIds: DEEPSEEK_PROVIDER_CONTRIBUTION.endpointTemplates.map(endpoint => endpoint.id) } });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection],
      secretBindingsByConnectionId: { [connection.id]: { account: { apiKey: 'ss_old' } } } });
    row.setDefinitions([{ contributionKey: 'example.gateway/source', definition, provenance: 'external' }]);
    const bind = (savedSecretId: string | null) => row.execute(parseProviderActionRequestV1('providers.connections.secrets.bind', {
      action: 'bindSecret', connectionId: connection.id, credentialSlotId: 'apiKey', savedSecretId, scope: 'account',
    }), {});
    expect(await bind('ss_new')).toMatchObject({ ok: false, errorCode: 'provider_connection_invalid' });
    expect(row.writes).toBe(0);
    row.clearDefinitions();
    expect(await bind(null)).toMatchObject({ ok: true });
    expect(row.catalog.secretBindingsByConnectionId[connection.id]?.account?.apiKey).toBeUndefined();
  });

  it('reuses an existing default without rebinding credentials or changing its Account grant', async () => {
    const row = accountRow();
    const create = (connectionId: string, savedSecretId: string, enable: boolean) => row.execute(
      parseProviderActionRequestV1('providers.connections.create_contribution', { action: 'createContribution', connectionId,
        contributionKey: 'happier.provider.deepseek/deepseek', displayName: null, savedSecretId, enable }), {});
    expect(await create('pc_default', 'ss_original', false)).toMatchObject({ ok: true, result: { created: true } });
    const previous = row.catalog;
    expect(await create('pc_unused', 'ss_replacement', true)).toMatchObject({ ok: true, result: { created: false } });
    expect(row.catalog).toBe(previous);
    expect(row.writes).toBe(1);
  });

  it('refuses a secret when the declared Provider has no credential requirement', async () => {
    const row = accountRow();
    row.setDefinitions([{ contributionKey: 'example.provider/open', provenance: 'external',
      definition: ProviderContributionV1Schema.parse({ ...DEEPSEEK_PROVIDER_CONTRIBUTION, credential: undefined, legacyProfileMigrations: [] }) }]);
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_open', contributionKey: 'example.provider/open',
      displayName: 'Open', savedSecretId: 'ss_unexpected', enable: false,
    }), {})).toMatchObject({ ok: false, errorCode: 'provider_credential_transport_unavailable' });
    expect(row.writes).toBe(0);
  });

  it('saves unresolved local declarations without inventing endpoints or a valid Account grant', async () => {
    const row = accountRow();
    row.setDefinitions([{ contributionKey: 'happier.provider.ollama/ollama', provenance: 'first_party',
      definition: ProviderContributionV1Schema.parse(OLLAMA_PROVIDER_CONTRIBUTION) }]);
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.create_contribution', {
      action: 'createContribution', connectionId: 'pc_local', contributionKey: 'happier.provider.ollama/ollama',
      displayName: 'Local', savedSecretId: null, enable: false,
    }), {})).toMatchObject({ ok: true, result: { connection: { endpoints: [], grants: { accountState: 'absent' } } } });
    expect(await row.execute(parseProviderActionRequestV1('providers.connections.enabled.set', {
      action: 'setEnabled', connectionId: 'pc_local', enabled: true, scope: 'account',
    }), {})).toMatchObject({ ok: false, errorCode: 'provider_connection_invalid' });
    expect(row.writes).toBe(1);
  });

  it('stores endpoint overrides in canonical identity order independent of edit order', async () => {
    const connection = ProviderConnectionV1Schema.parse({ v: 1, id: 'pc_local',
      source: { kind: 'contribution', contributionKey: 'happier.provider.ollama/ollama' }, role: 'named',
      displayName: 'Local', displayNameMode: 'custom', revision: 0, createdAt: 1, updatedAt: 1 });
    const row = accountRow({ ...DEFAULT_PROVIDER_CONNECTIONS_CATALOG_V1, connections: [connection] });
    row.setDefinitions([{ contributionKey: 'happier.provider.ollama/ollama', provenance: 'first_party',
      definition: ProviderContributionV1Schema.parse(OLLAMA_PROVIDER_CONTRIBUTION) }]);
    for (const [revision, endpointTemplateId] of ['ollama-openai-responses', 'ollama-native'].entries()) {
      expect(await row.execute(parseProviderActionRequestV1('providers.connections.endpoint.set', { action: 'setEndpointOverride',
        connectionId: connection.id, expectedRevision: revision, endpointTemplateId, baseUrl: 'http://localhost:11434', scope: 'account',
      }), {})).toMatchObject({ ok: true });
    }
    expect(row.catalog.connections[0]?.endpointOverrides?.map(endpoint => endpoint.endpointTemplateId))
      .toEqual(['ollama-native', 'ollama-openai-responses']);
  });
});
