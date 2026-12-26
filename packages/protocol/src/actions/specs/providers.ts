import type { ApprovalActionReference } from '../actionApprovalPresentation.js';
import { readApprovalConnectedAccountTarget, readApprovalAgentReference } from '../actionApprovalValueReferences.js';
import { lazyActionSpecArray } from '../lazyActionSpecValue.js';
import { PROVIDER_ACTION_INPUT_SCHEMAS_V1 as inputs, PROVIDER_ACTION_OUTPUT_SCHEMAS_V1 as outputs,
  isProviderActionMachineRequiredV1, resolveProviderActionExecutionPlacementsV1, readRequesterProviderMachineCatalogDemandV1, readProviderMachineActionAdmissionV1, parseProviderActionRequestV1, type ProviderActionIdV1 } from '../../providers/providerActionsV1.js';
import type { ActionInputFieldHint, PreNormalizedActionSpec } from '../actionSpecs.js';
import { readRecord } from '../../inputs/inputRecords.js';
import { isProviderBatchActionIdV1, PROVIDER_BATCH_ACTION_ID_BY_OPERATION_V1 as batchAction } from '../../providers/providerActionIdsV1.js';
import { ProviderEndpointUrlSyntaxSchema } from '../../providers/endpointUrlSchema.js';
import { ProviderPublicHeadersV1Schema } from '../../providers/publicHeadersSchema.js';
import { ProviderEndpointOverrideV1Schema } from '../../providers/connections/v1.js';
import { ProviderErrorV1Schema } from '../../providers/errors.js';
import { CustomProviderTemplateV1Schema } from '../../providers/connections/customTemplateV1.js';
import { ProviderRoleModelsV1Schema, ProviderConnectionModelSettingsUpdateV1Schema, ProviderConnectionPurposeBindingDefaultsV1Schema,
  ProviderGatewayPlacementV1Schema } from '../../providers/connections/v1.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { z } from '../../zodRuntimePolicy.js';

/** Outputs never disclose credentials, templates, endpoints or model inventories. */
function projectProviderObservation(input: unknown): unknown {
  const value = readRecord(input);
  const projected: Record<string, unknown> = Object.fromEntries(['status', 'action', 'machineId', 'connectionId', 'agentTargetKey', 'sourceProfileId']
    .filter(key => typeof value[key] === 'string').map(key => [key, value[key]]));
  const error = ProviderErrorV1Schema.safeParse(value.error);
  if (value.status === 'error' && error.success) projected.error = error.data;
  if (value.status === 'unloaded') {
    const refreshError = ProviderErrorV1Schema.safeParse(value.catalogRefreshError);
    if (refreshError.success) projected.catalogRefreshError = refreshError.data;
  }
  return projected;
}

/** The same safe operands explain execution observations and approval effects. */
function projectProviderInputObservation(input: unknown): unknown {
  const value = readRecord(input);
  const projected: Record<string, unknown> = { ...readRecord(projectProviderObservation(value)) };
  for (const key of ['contributionKey', 'displayName', 'displayNameMode', 'newConnectionId', 'draftConnectionId', 'mode', 'scope',
    'endpointTemplateId', 'credentialSlotId', 'modelId', 'purpose', 'candidateId', 'compatibilityFingerprint']) {
    if (typeof value[key] === 'string' || value[key] === null) projected[key] = value[key];
  }
  for (const key of ['enable', 'enabled', 'shown', 'visible', 'expectedRevision', 'expectedConnectionRevision', 'forceRefresh']) {
    if (typeof value[key] === 'boolean' || typeof value[key] === 'number' || value[key] === null) projected[key] = value[key];
  }
  if (value.baseUrl === null) projected.baseUrl = null;
  else {
    const url = ProviderEndpointUrlSyntaxSchema.safeParse(value.baseUrl);
    if (url.success) projected.baseUrl = url.data;
  }
  if (value.publicHeaders === null) projected.publicHeaders = null;
  else {
    const headers = ProviderPublicHeadersV1Schema.safeParse(value.publicHeaders);
    if (headers.success) projected.publicHeaders = headers.data;
  }
  const template = CustomProviderTemplateV1Schema.safeParse(value.template);
  if (template.success) {
    projected.template = { ...template.data, credential: template.data.credential ?? null };
  }
  const review = readRecord(value.authoringReview);
  if (Array.isArray(review.endpointOverrides)) {
    projected.authoringReview = { endpointOverrides: review.endpointOverrides.flatMap(entry => {
      const endpoint = ProviderEndpointOverrideV1Schema.safeParse(entry);
      return endpoint.success ? [endpoint.data] : [];
    }) };
  }
  const deployment = readRecord(value.deployment);
  if (deployment.kind === 'external') projected.deployment = { kind: 'external' };
  if (deployment.kind === 'managedLocal') {
    const defaults = ProviderConnectionPurposeBindingDefaultsV1Schema.safeParse(deployment.purposeBindingDefaults);
    if (defaults.success) projected.deployment = { kind: 'managedLocal', purposeBindingDefaults: defaults.data };
  }
  for (const [key, schema] of [['gatewayPlacement', ProviderGatewayPlacementV1Schema],
    ['roleModels', ProviderRoleModelsV1Schema]] as const) {
    if (value[key] === null) projected[key] = null;
    else {
      const parsed = schema.safeParse(value[key]);
      if (parsed.success) projected[key] = parsed.data;
    }
  }
  const modelSettings = ProviderConnectionModelSettingsUpdateV1Schema.safeParse(value.modelSettings);
  if (modelSettings.success) projected.modelSettings = modelSettings.data;
  return projected;
}

/** Private review retains declared credential/model references, never credential values. */
function projectProviderApprovalInput(id: ProviderActionIdV1, input: unknown): unknown {
  const value = readRecord(inputs[id].parse(input));
  const projected: Record<string, unknown> = { ...readRecord(projectProviderInputObservation(input)),
    ...(typeof value.savedSecretId === 'string' || value.savedSecretId === null
      ? { savedSecretId: value.savedSecretId } : {}),
  };
  if (value.gatewayPlacement === null) projected.gatewayPlacement = { kind: 'sessionMachine' };
  if (isProviderBatchActionIdV1(id)) {
    const batch = readRecord(value.batch);
    projected.batch = batch.operation === 'submit'
      ? { operation: batch.operation, model: batch.model, endpoint: batch.endpoint,
          requestCount: Array.isArray(batch.requests) ? batch.requests.length : 0 }
      : { operation: batch.operation, batchId: batch.batchId };
  }
  // These schema-admitted model choices and exact visibility operands are
  // reviewed privately; shared observations keep their existing projection.
  for (const key of ['ref', 'hidden', 'scope', 'models', 'changes', 'selection', 'manualModels', 'connectedAccountTarget', 'instanceId']) {
    if (value[key] !== undefined) projected[key] = value[key];
  }
  return projected;
}

/** Providers owns whether an operand names a saved connection or a Connected Account. */
function providerApprovalReference(path: string, value: unknown, rawInput: unknown): ApprovalActionReference | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const input = readRecord(rawInput);
  const template = readRecord(input.template);
  if (path === 'connectionId') {
    const account = readApprovalConnectedAccountTarget(input.connectedAccountTarget);
    if (account) return account.reference;
    // A connection being created has no row to read yet: it reads by the name it is created with.
    const name = typeof input.displayName === 'string' ? input.displayName.trim()
      : input.action === 'createCustom' && typeof template.name === 'string'
        ? template.name.trim() : '';
    const agentTargetKey = typeof input.agentTargetKey === 'string' ? input.agentTargetKey : null;
    return { kind: 'providerConnection', id: value.trim(), ...(name ? { displayName: name } : {}),
      ...(agentTargetKey ? { agentTargetKey } : {}) };
  }
  if (path === 'gatewayPlacement.machineId') return { kind: 'machine', id: value.trim(), unavailableWithoutName: true };
  if (path === 'contributionKey') return { kind: 'providerContribution', id: value.trim() };
  if (path === 'modelId' && typeof input.connectionId === 'string'
      && typeof input.agentTargetKey === 'string') {
    return { kind: 'providerModel', id: value, connectionId: input.connectionId,
      agentTargetKey: input.agentTargetKey };
  }
  if (path === 'agentTargetKey') return readApprovalAgentReference(value);
  return undefined;
}

const templateFields = (prefix: string) => [
  { path: `${prefix}.name`, title: 'Connection name', widget: 'text' },
  { path: `${prefix}.endpointTemplates.[].id`, title: 'Endpoint', widget: 'text' },
  { path: `${prefix}.endpointTemplates.[].protocol`, title: 'Protocol', widget: 'text' },
  { path: `${prefix}.endpointTemplates.[].baseUrl`, title: 'Provider address', widget: 'text' },
  { path: `${prefix}.credential`, title: 'Credential requirement', widget: 'json' },
  { path: `${prefix}.catalog`, title: 'Model catalog', widget: 'json' },
] satisfies readonly ActionInputFieldHint[];

// The Deployment choice is read by these declared labels, never by its stored id (`managedLocal`).
const deploymentKindField = { path: 'deployment.kind', title: 'Deployment', widget: 'select', options: [
  { value: 'external', label: 'Existing server', labelKey: 'actionPresentation.options.external' },
  { value: 'managedLocal', label: 'Gateway managed by Happier', labelKey: 'actionPresentation.options.managedLocal' },
] } satisfies ActionInputFieldHint;

const batchSubmitReviewSchema = lazyZodSchema(() => {
  const { machineId, connectionId, batch } = inputs[batchAction.submit].shape;
  const { operation, model, endpoint } = batch.shape;
  return z.strictObject({ machineId, connectionId, batch: z.strictObject({
    operation, model, endpoint, requestCount: z.int().check(z.positive()),
  }) });
});

function providerFields(id: ProviderActionIdV1): readonly ActionInputFieldHint[] {
  if (isProviderBatchActionIdV1(id)) return [
    { path: 'machineId', title: 'Computer', widget: 'text', required: true },
    { path: 'connectionId', title: 'Provider connection', widget: 'text', required: true },
    ...(id === batchAction.submit ? [
      { path: 'batch.model', title: 'Model', widget: 'text', required: true },
      { path: 'batch.endpoint', title: 'Inference endpoint', widget: 'text', required: true },
      { path: 'batch.requests', title: 'Requests', widget: 'json', required: true },
    ] as const : [{ path: 'batch.batchId', title: 'Batch ID', widget: 'text', required: true }] as const),
    ...(id === batchAction.results ? [{ path: 'batch.cursor', title: 'Next results page', widget: 'text' }] as const : []),
  ];
  if (id === 'providers.binding.status') return [
    { path: 'machineId', title: 'Computer', widget: 'text' },
    { path: 'scope', title: 'Account scope', widget: 'text' },
    { path: 'connectionId', title: 'Saved Provider connection', widget: 'text' },
    { path: 'modelId', title: 'Model', widget: 'text' },
    { path: 'sessionId', title: 'Owned Session', widget: 'text' },
    { path: 'agentTargetKey', title: 'Agent for an explicit pairing', widget: 'text' },
    { path: 'selection', title: 'Explicit model selection', widget: 'json' },
    { path: 'launchBinding', title: 'Explicit launch binding', widget: 'json' },
  ];
  if (id === 'providers.gateways.choose') return [
    { path: 'contributionKey', title: 'Gateway contribution', widget: 'text' },
    { path: 'service', title: 'Connected service', widget: 'json' },
    { path: 'purpose', title: 'Declared gateway purpose', widget: 'text' },
    { path: 'machineId', title: 'Installed contribution Machine', widget: 'text' },
  ];
  if (id === 'providers.connections.enable_detected') return [
    { path: 'machineId', title: 'Computer', description: 'The computer that found the Provider.', widget: 'text', required: true },
    { path: 'candidateId', title: 'Found Provider', description: 'Its candidateId in the discoveryCandidates of providers.connections.describe for that computer.',
      widget: 'text', required: true },
    { path: 'connectionId', title: 'Provider connection', description: 'Leave it out to get a new id. The answer names it.', widget: 'text' },
    { path: 'displayName', title: 'Connection name', description: 'Only for a found Provider with the status requires_named_connection.', widget: 'text' },
  ];
  const target = [
    { path: 'connectionId', title: 'Provider connection', widget: 'text' },
    { path: 'machineId', title: 'Computer', widget: 'text' },
  ] satisfies readonly ActionInputFieldHint[];
  const fields: Partial<Record<ProviderActionIdV1, readonly ActionInputFieldHint[]>> = {
    'providers.connections.create_custom': [...templateFields('template'),
      { path: 'manualModels', title: 'Initial manual models', widget: 'json' },
      { path: 'enable', title: 'Enable connection', widget: 'boolean' }],
    'providers.connections.create_contribution': [
      { path: 'contributionKey', title: 'Provider', widget: 'text' }, { path: 'displayName', title: 'Connection name', widget: 'text' },
      { path: 'authoringReview.endpointOverrides', title: 'Provider addresses', widget: 'json' }, { path: 'enable', title: 'Enable connection', widget: 'boolean' },
      deploymentKindField,
      { path: 'deployment.purposeBindingDefaults', title: 'Subscription slots', widget: 'json' },
    ],
    'providers.connections.update': [
      { path: 'displayName', title: 'Connection name', widget: 'text' }, { path: 'expectedRevision', title: 'Connection revision', widget: 'text' },
      ...templateFields('template'), deploymentKindField,
      { path: 'deployment.purposeBindingDefaults', title: 'Subscription slots', widget: 'json' },
      { path: 'gatewayPlacement.kind', title: 'Gateway runs on', widget: 'select', options: [
        { value: 'sessionMachine', label: 'Each session’s machine', labelKey: 'settingsProvidersCollection.gateway.runsOnSession' },
        { value: 'machine', label: 'A chosen machine', labelKey: 'settingsProvidersCollection.gateway.runsOnChosen' },
      ] },
      { path: 'gatewayPlacement.machineId', title: 'Computer', widget: 'text' },
      { path: 'roleModels', title: 'Additional models', widget: 'json' },
      { path: 'modelSettings', title: 'Model generation settings', widget: 'json' },
    ],
    'providers.connections.endpoint.set': [
      { path: 'endpointTemplateId', title: 'Endpoint', widget: 'text' }, { path: 'baseUrl', title: 'Provider address', widget: 'json' },
      { path: 'scope', title: 'Scope', widget: 'text' },
      { path: 'publicHeaders', title: 'Public request policy (null resets inheritance)', widget: 'json' },
    ],
    'providers.connections.duplicate': [
      { path: 'newConnectionId', title: 'New connection', widget: 'text' }, { path: 'displayName', title: 'Connection name', widget: 'text' }, { path: 'mode', title: 'Source', widget: 'text' },
    ],
    'providers.connections.enabled.set': [{ path: 'enabled', title: 'Enabled', widget: 'boolean' }, { path: 'scope', title: 'Scope', widget: 'text' }],
    'providers.connections.secrets.bind': [{ path: 'credentialSlotId', title: 'Credential slot', widget: 'text' }, { path: 'scope', title: 'Scope', widget: 'text' }],
    'providers.models.unload': [{ path: 'instanceId', title: 'Loaded instance ID', widget: 'text', required: true }],
    'providers.probe': [{ path: 'draftConnectionId', title: 'Draft connection', widget: 'text' }, ...templateFields('template')],
  };
  return [...target, ...(fields[id] ?? [])];
}
type ProviderActionSpec<Id extends ProviderActionIdV1> = PreNormalizedActionSpec & Readonly<{
  id: Id; inputSchema: (typeof inputs)[Id]; outputSchema: (typeof outputs)[Id];
}>;
function providerSpec<Id extends ProviderActionIdV1>(id: Id, title: string, summary: string, options: Readonly<{
  danger?: boolean; read?: boolean; external?: boolean; confirm?: boolean | ((input: unknown) => boolean);
  /** Requests to the Provider that keep nothing for the Account say `false`. */
  changesAccount?: PreNormalizedActionSpec['changesAccount'];
}>): ProviderActionSpec<Id> {
  const inputHints = { description: summary, fields: providerFields(id) };
  const machineAdmission = readProviderMachineActionAdmissionV1(id);
  return {
    id, approvalPolicy: { uiConfirmation: options.confirm === true ? 'policy' : 'direct',
      ...(typeof options.confirm === 'function' ? { uiConfirmationForInput: options.confirm } : {}),
    }, approval: { result: 'required' }, title, safety: options.danger ? 'danger' : 'safe',
    ...(id === 'providers.connections.update' ? { safetyForInput: (input: unknown) => {
      const parsed = inputs['providers.connections.update'].safeParse(input);
      if (!parsed.success) return 'danger' as const;
      const displayKeys = new Set(['action', 'machineId', 'connectionId', 'expectedRevision', 'displayName', 'displayNameMode']);
      return Object.keys(parsed.data).every(key => displayKeys.has(key)) ? 'safe' as const : 'danger' as const;
    } } : {}),
    returnsContent: 'none',
    sideEffectClass: options.external ? 'external' : options.read ? 'read' : 'write', changesAccount: options.changesAccount ?? !options.read,
    // Home, CLI and UI read the generic declaration; the Provider Action owner decides it.
    ...(machineAdmission ? { originalExecution: { machineAdmission } } : {}),
    requesterAccountContentDemandForInput: (input, context) => {
      const target = context.externalActionTarget;
      return target?.kind === 'machine' && readRequesterProviderMachineCatalogDemandV1(id, input, target.machineId);
    },
    requiredAuthority: 'account_automation', executionPlacement: isProviderActionMachineRequiredV1({ actionId: id }) ? 'machine' : 'account', placements: [],
    executionPlacementForInput: input => isProviderActionMachineRequiredV1(parseProviderActionRequestV1(id, input)) ? 'machine' : 'account',
    executionPlacements: resolveProviderActionExecutionPlacementsV1(id),
    surfaces: { ui: true, cli: true, agent: true, mcp: true, voice: false, rpc: true },
    bindings: { rpcMethod: id, mcpToolName: id.replaceAll('.', '_') },
    inputSchema: inputs[id], outputSchema: outputs[id],
    projectObservationInput: projectProviderInputObservation, projectObservationOutput: projectProviderObservation,
    approvalPresentation: { referenceForField: providerApprovalReference, summary: () => summary,
      projectInput: input => projectProviderApprovalInput(id, input), retainInputOnSettlement: true,
      // The question names the found Provider; these ids only correlate it.
      ...(id === 'providers.connections.enable_detected' ? { technicalInputPaths: ['connectionId', 'candidateId'] } : {}),
      ...(id === batchAction.submit ? {
        inputSchema: batchSubmitReviewSchema,
        inputHints: { ...inputHints, fields: inputHints.fields.map((field): ActionInputFieldHint => field.path === 'batch.requests'
          ? { path: 'batch.requestCount', title: 'Request count', widget: 'integer', required: true }
          : field) },
      } : {}),
    },
    inputHints, cli: { acceptsServerId: true, commands: [{
      // `happier providers probe <connection-id>` is the terminal's own command for a saved connection.
      path: id === 'providers.probe' ? ['providers', 'connections', 'probe'] : id.split('.'), visibility: 'canonical' }] },
  } satisfies ProviderActionSpec<Id>;
}
function createProviderActionSpecsV1() {
  return [
  providerSpec(batchAction.submit, 'Submit Provider batch',
    'Send a group of requests for asynchronous inference on the selected Provider connection.', { danger: true, external: true, changesAccount: false }),
  providerSpec(batchAction.status, 'Check Provider batch status',
    'Read the current state and request counts for a Provider batch.', { read: true }),
  providerSpec(batchAction.results, 'Read Provider batch results',
    'Read a page of output and errors for a Provider batch.', { read: true }),
  providerSpec(batchAction.cancel, 'Cancel Provider batch',
    'Ask the Provider to cancel a batch that supports cancellation.', { danger: true, external: true, changesAccount: false }),
  providerSpec('providers.gateways.choose', 'Choose a gateway contribution',
    'Choose an admitted gateway contribution without creating a connection. Several candidates require an explicit qualified contribution key.', { read: true }),
  providerSpec('providers.connections.describe', 'List Provider connections',
    'See saved Account Providers, with optional setup and readiness on a machine.', { read: true }),
  providerSpec('providers.connections.create_contribution', 'Add Provider from a plugin',
    'Connect a Provider that an installed plugin offers.', { danger: true }),
  providerSpec('providers.connections.create_custom', 'Add custom Provider',
    'Connect a Provider by entering its address and how it signs in.', { danger: true }),
  providerSpec('providers.connections.enable_detected', 'Enable detected Provider',
    'Start using a Provider that Happier found already set up on the machine.', { danger: true, confirm: true }),
  providerSpec('providers.connections.start_local', 'Start local Provider',
    'Start a Provider that runs on the machine itself, such as a local model server.', { danger: true, external: true }),
  providerSpec('providers.connections.update', 'Update Provider connection',
    'Change a Provider connection, including gateway subscription slots, placement and helper models.', { danger: true,
      // The template holds a custom Provider's address, where its saved key is sent. A gateway's place is the computer that gets its keys.
      confirm: input => readRecord(input).template !== undefined || readRecord(input).gatewayPlacement !== undefined }),
  providerSpec('providers.connections.endpoint.set', 'Set Provider address and request policy',
    'Change or independently reset the Provider address and nonsecret request policy at the selected layer.', { danger: true, confirm: true }),
  providerSpec('providers.connections.duplicate', 'Duplicate Provider connection',
    'Make a copy of a Provider connection to adjust.', { danger: true }),
  providerSpec('providers.connections.delete', 'Delete Provider connection',
    'Remove a Provider connection. Agents can no longer use its models.', { danger: true, confirm: true }),
  providerSpec('providers.connections.enabled.set', 'Turn Provider on or off',
    'Allow or stop agents using this Provider at the selected Account or machine scope.', { danger: true }),
  providerSpec('providers.connections.secrets.bind', 'Choose Provider credential',
    'Choose which saved secret a Provider connection signs in with.', { danger: true, confirm: true }),
  providerSpec('providers.models.list', 'List Provider models',
    'See the models a Provider connection offers.', { read: true }),
  providerSpec('providers.models.projection', 'Read models in the model picker',
    'See the models the model picker shows for an agent, across its Providers.', { read: true }),
  providerSpec('providers.models.refresh', 'Refresh Provider models',
    'Ask a Provider for its current list of models.', { danger: true, external: true, changesAccount: false }),
  providerSpec('providers.models.manual.add', 'Add Provider models by name',
    'Add or update manual models, optionally declaring their supported reasoning effort tiers.', {}),
  providerSpec('providers.models.manual.remove', 'Remove added Provider model',
    'Remove a model you added by name.', {}),
  providerSpec('providers.models.visibility.set', 'Show or hide Provider model',
    'Choose whether one model appears in the model picker.', {}),
  providerSpec('providers.models.source_visibility.set', 'Show or hide Provider in the model picker',
    'Choose whether a Provider and its models appear in the model picker.', {}),
  providerSpec('providers.models.visibility.reset', 'Reset Provider model visibility',
    'Go back to the default choice of which models appear in the model picker.', {}),
  providerSpec('providers.models.visibility.bulk', 'Show or hide several Provider models',
    'Choose which of several models appear in the model picker, in one step.', {}),
  providerSpec('providers.models.load', 'Load Provider model',
    'Load a model on a Provider that runs models locally, so it is ready to answer.', { danger: true, external: true, changesAccount: false }),
  providerSpec('providers.models.cancel_load', 'Cancel Provider model loading',
    'Stop loading a model on a local Provider.', { danger: true, external: true, changesAccount: false }),
  providerSpec('providers.models.unload', 'Unload Provider model instance',
    'Remove a loaded instance from a local Provider by its exact instance ID.', { danger: true, external: true, changesAccount: false }),
  providerSpec('providers.probe', 'Test Provider connection',
    'Check that a Provider connection, saved or still being set up, can be reached and signs in.', { danger: true, external: true,
      // Naming a Saved Secret sends it to the address in the same request.
      changesAccount: input => typeof readRecord(input).savedSecretId === 'string' }),
  providerSpec('providers.usage.refresh', 'Refresh Provider usage',
    'Read current spend and credits for a saved Provider connection or a selected personal connected account source. Use Account scope for a saved connection with Account credentials.', { read: true }),
  providerSpec('providers.binding.status', 'Check agent and Provider pairing',
    'Check compatibility for a saved Account connection, or provide a Machine and owned Session to check the exact launch pairing and obtain its runtime refresh confirmation if changed.', { read: true }),
  providerSpec('providers.legacy.prepare', 'Prepare credentials from an earlier version',
    'Get the credentials of a profile from an earlier version of Happier ready to become a Provider connection.', { danger: true }),
  providerSpec('providers.defaults.set', 'Set default Provider model',
    'Choose the model an agent starts with when nothing else picks one.', {}),
] as const satisfies readonly PreNormalizedActionSpec[];
}

export const PROVIDER_ACTION_SPECS_V1: ReturnType<typeof createProviderActionSpecsV1> = lazyActionSpecArray(createProviderActionSpecsV1);
