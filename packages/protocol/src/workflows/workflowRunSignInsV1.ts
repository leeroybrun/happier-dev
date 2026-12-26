import { projectAgentConnectedAccountPurposeDefaultsToSessionBindings } from '../account/settings/connectedServicesSettings.js';
import { EXECUTION_RUN_START_ACTION_ID_V1 } from '../actions/actionIds.js';
import { AgentExecutionTargetV1Schema, type AgentExecutionTargetV1 } from '../agents/executionTargetV1.js';
import { buildBackendTargetKeyV2, parseBackendTargetKeyV2, readBackendTargetKeyV2 } from '../backends/targets/backendTargetRefV2.js';
import { ConnectedServiceBindingsV2IngressSchema, ConnectedServiceBindingsV2Schema, type ConnectedServiceBindingsV2 } from '../connect/connectedServiceBindings.js';
import { QualifiedConnectedAccountRefSchema, sameQualifiedConnectedAccountRef, type QualifiedConnectedAccountRef } from '../connect/qualifiedConnectedAccountPersistence.js';
import { QualifiedConnectedAccountGroupRefSchema } from '../connect/qualifiedConnectedAccountProjectionsV4.js';
import { readBackgroundRunAgentTargetV1, startsRunOnAgentDefaultAccountV1 } from '../execution/runs/runPrimitives.js';
import { readRecord } from '../inputs/inputRecords.js';
import { asProtocolZod } from '../plugins/actions/internalProtocolZodAdapter.js';
import { buildQualifiedPluginContributionKey, parseQualifiedPluginContributionKey } from '../plugins/contributionIdentity.js';
import { openMachineSecretGrantBoxV1, sealMachineSecretGrantBoxV1 } from '../deployments/machineSecretGrantV1.js';
import { ConnectedServiceSessionGrantContentV1Schema } from '../deployments/machineSessionSecretGrantV1.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { projectSessionStartPresetV1 } from '../sessions/creation/resolveSessionStartV1.js';
import { RestrictedStartLaunchProfileV1Schema, type RestrictedStartLaunchProfileV1 } from '../sessions/creation/restrictedSessionStartValuesV1.js';
import { RunOwnAgentV1Schema, type RunOwnAgentV1 } from '../sessions/creation/restrictedStartAgentV1.js';
import { readRestrictedSpawnConnectedServiceSelectionV1, type RestrictedSpawnSelectedGrantV1 } from '../sessions/creation/sessionCreationAuthorizationV1.js';
import { z } from '../zodRuntimePolicy.js';
import type { ArmedWorkflowCopyV1 } from './armedWorkflowCopyV1.js';
import { SecretReferenceOverlayV1Schema } from '../profiles/secretReferenceOverlayV1.js';
import { sameStrictJsonValue } from '../json/strictJsonValue.js';
import { addressRunProviderConnectionV1, listSelectedProviderSessionGrantsV1, RunProviderConnectionV1Schema, type SelectedProviderConnectionV1 } from '../providers/connections/selectedConnectionV1.js';
import { ProviderErrorCodeV1Schema } from '../providers/errors.js';
import { ProviderConnectionIdSchema, type ProviderConnectionId } from '../providers/ids.js';
import type { SessionModelSelection } from '../providers/selection/v2.js';
import { readSessionModelSelectionProviderConnectionId } from '../providers/selection/projection.js';
import { readRequesterWorkflowRoleSelectionV1, type RequesterRolesV1 } from '../prompts/roles/requesterRolesV1.js';
import { resolveRoleSelectionV1 } from '../prompts/roles/resolveRoleSelectionV1.js';
import { collectWorkflowLeavesV1 } from './workflowDestinationsV1.js';
import { resolveWorkflowEngineSelectionV1 } from './workflowStepSelectionV1.js';
import type { WorkflowRunSavedSourceV1 } from './workflowRunSourcesV1.js';
import { WorkflowDefinitionV1Schema, type WorkflowDefinitionV1 } from './workflowV1.js';

/** Why a connected account could not be lent, as its export owner says it. */
const refusalSchema = lazyZodSchema(() => z.enum(['connected_account_not_lendable', 'access_only_expiry_unavailable', 'access_only_expired',
  'connected_service_credential_reconnect_required', 'hosted_worker_use_not_allowed']));

/** One key of a named Provider connection, or why the Run goes without it. `label` is the key's own name. */
export const RunProviderKeyV1Schema = lazyZodSchema(() => z.strictObject({
  ref: z.string().check(z.minLength(1)),
  content: z.union([z.strictObject({ value: z.string().check(z.minLength(1)) }),
    z.strictObject({ refusal: z.enum(['hosted_worker_use_not_allowed', 'provider_secret_unavailable']), label: z.optional(z.string()) })]),
}));
export type RunProviderKeyV1 = z.infer<typeof RunProviderKeyV1Schema>;

export const RunStartEnvironmentSelectorV1Schema = lazyZodSchema(() => z.strictObject({
  profileId: z.optional(z.string()),
  secretReferenceOverlay: z.optional(SecretReferenceOverlayV1Schema),
  environmentVariableNames: z.optional(z.array(z.string())),
}));

export const RunStartEnvironmentV1Schema = lazyZodSchema(() => z.strictObject({
  selection: RunStartEnvironmentSelectorV1Schema,
  values: z.record(z.string(), z.string()),
  /** The Account's receipt for this Run's own start environment. */
  receipt: z.optional(z.base64()),
  /** A person’s Run needs the Preset body too. Workflow steps already have it in their birth. */
  launchProfile: z.optional(RestrictedStartLaunchProfileV1Schema),
}));
export type RunStartEnvironmentV1 = z.infer<typeof RunStartEnvironmentV1Schema>;
const RunStartEnvironmentsV1Schema = lazyZodSchema(() => z.array(RunStartEnvironmentV1Schema));

type WorkflowStartEnvironmentScope = Readonly<{ homeId: string; accountId: string; runId: string; installationId: string }>;

function workflowStartEnvironmentContext({ homeId, accountId, runId, installationId }: WorkflowStartEnvironmentScope): Uint8Array {
  return new TextEncoder().encode(`happier:workflow-start-environment:v1\0${JSON.stringify([homeId, accountId, runId, installationId])}`);
}

export async function sealWorkflowStartEnvironmentsV1(input: Readonly<{
  environments: readonly RunStartEnvironmentV1[];
  scope: WorkflowStartEnvironmentScope;
  recipientXWingPublicKey: Uint8Array;
  randomBytes: (length: number) => Uint8Array;
}>): Promise<string> {
  const plaintext = new TextEncoder().encode(JSON.stringify(input.environments));
  try {
    return await sealMachineSecretGrantBoxV1({ plaintext, recipientXWingPublicKey: input.recipientXWingPublicKey,
      context: workflowStartEnvironmentContext(input.scope), randomBytes: input.randomBytes });
  } finally { plaintext.fill(0); }
}

export async function openWorkflowStartEnvironmentsV1(input: Readonly<{
  sealedContent: string;
  scope: WorkflowStartEnvironmentScope;
  recipientXWingSeed: Uint8Array;
}>): Promise<RunStartEnvironmentV1[] | null> {
  const plaintext = await openMachineSecretGrantBoxV1({ sealedContent: input.sealedContent,
    recipientXWingSeed: input.recipientXWingSeed, context: workflowStartEnvironmentContext(input.scope) });
  if (!plaintext) return null;
  try {
    return RunStartEnvironmentsV1Schema.safeParse(JSON.parse(new TextDecoder().decode(plaintext))).data ?? null;
  } catch { return null; }
  finally { plaintext.fill(0); }
}

export function projectRunStartEnvironmentSelectorV1(input: Readonly<{
  profileId?: string | null;
  secretReferenceOverlay?: z.infer<typeof SecretReferenceOverlayV1Schema>;
  environmentVariables?: Readonly<Record<string, string>>;
}>): RunStartEnvironmentV1['selection'] {
  const names = Object.keys(input.environmentVariables ?? {}).sort();
  return { ...(input.profileId ? { profileId: input.profileId } : {}),
    ...(input.secretReferenceOverlay ? { secretReferenceOverlay: input.secretReferenceOverlay } : {}),
    ...(names.length ? { environmentVariableNames: names } : {}) };
}

export function selectRunStartEnvironmentV1(environments: WorkflowRunSignInsV1['startEnvironments'],
  input: Parameters<typeof projectRunStartEnvironmentSelectorV1>[0]): RunStartEnvironmentV1 | undefined {
  const selection = projectRunStartEnvironmentSelectorV1(input);
  return Array.isArray(environments) ? environments.find(value => sameStrictJsonValue(value.selection, selection)) : undefined;
}

/**
 * The connected accounts an encrypted guest's device lends one Run: those its steps name, and the guest's default for
 * each Agent they name. No device is there when a step starts, so they are kept with the Run key until the Run ends.
 */
export const WorkflowRunSignInsV1Schema = lazyZodSchema(() => z.strictObject({
  defaultsByAgentTargetKey: z.record(z.string(), ConnectedServiceBindingsV2Schema),
  /** The account each named Pool used when the Run started. The Run keeps to it. */
  pools: z.optional(z.array(z.strictObject({ ...QualifiedConnectedAccountGroupRefSchema.shape, accountId: z.string().check(z.minLength(1)) }))),
  accounts: z.array(z.strictObject({
    account: asProtocolZod(QualifiedConnectedAccountRefSchema),
    content: z.union([
      ConnectedServiceSessionGrantContentV1Schema,
      /** `label`: the account's own name, to say which one it was. */
      z.strictObject({ refusal: refusalSchema, label: z.optional(z.string()) }),
    ]),
  })),
  /** The person's own Agents this Run names, for a start they make themselves. A saved start holds none. */
  ownAgents: z.optional(z.array(RunOwnAgentV1Schema)),
  /** Workflow starts retain an installation-sealed box. Detached starts use the in-memory envelope. */
  startEnvironments: z.optional(z.union([z.string().check(z.base64()), RunStartEnvironmentsV1Schema])),
  /** The Provider connections the steps' models name, and no other. Each names its keys by reference only. */
  providers: z.optional(z.array(z.strictObject({
    connectionId: ProviderConnectionIdSchema,
    content: z.union([RunProviderConnectionV1Schema, z.strictObject({ refusal: z.union([ProviderErrorCodeV1Schema, z.literal('placement_cannot_use_provider')]), label: z.optional(z.string()) })]),
  }))),
  /** Their keys, lent like the accounts. */
  providerKeys: z.optional(z.array(RunProviderKeyV1Schema)),
}));
export type WorkflowRunSignInsV1 = Readonly<z.infer<typeof WorkflowRunSignInsV1Schema>>;

/** Every Agent, account, Provider connection and Role choice authored in the Workflows this start uses and in its input values. */
export function readWorkflowRunSignInNeedsV1(input: Readonly<{
  request: Readonly<{ source: unknown; inputs?: unknown }>;
  savedSources: readonly WorkflowRunSavedSourceV1[];
  launchProfiles?: readonly RestrictedStartLaunchProfileV1[];
  /** The Roles that go along; each may name its own Agent. */
  roles?: RequesterRolesV1;
}>): Readonly<{ agentTargets: ReadonlyMap<string, AgentExecutionTargetV1>; connectedServices: readonly ConnectedServiceBindingsV2[];
  providerConnectionIds: ReadonlySet<ProviderConnectionId>; roleIds: ReadonlySet<string> }> {
  const agentTargets = new Map<string, AgentExecutionTargetV1>();
  const connectedServices: ConnectedServiceBindingsV2[] = [];
  const providerConnectionIds = new Set<ProviderConnectionId>();
  const roleIds = new Set<string>();
  const addAgent = (value: unknown) => {
    const target = AgentExecutionTargetV1Schema.safeParse(value);
    if (target.success) agentTargets.set(buildBackendTargetKeyV2(target.data), target.data);
  };
  const visit = (value: unknown, providers = true): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(child => visit(child, providers)); return; }
    for (const [key, child] of Object.entries(value)) {
      if (key === 'agentTarget') addAgent(child);
      else if (key === 'agentTargetKey' && typeof child === 'string') {
        // A model of an own Provider names the Agent it is for. It is that Agent's sign-in, so it asks for no other.
        if ('providerConnectionId' in value) continue;
        // A Role names its Agent by either of these keys.
        const targetKey = readBackendTargetKeyV2(child);
        addAgent(targetKey ? parseBackendTargetKeyV2(targetKey) : { kind: 'agent', identity: parseQualifiedPluginContributionKey(child) });
      } else if (key === 'providerConnectionId') {
        const connectionId = providers && ProviderConnectionIdSchema.safeParse(child);
        if (connectionId && connectionId.success) providerConnectionIds.add(connectionId.data);
      }
      else if ((key === 'roleId' || key === 'role') && typeof child === 'string') roleIds.add(child);
      else if (key === 'connectedServices') {
        const bindings = ConnectedServiceBindingsV2IngressSchema.safeParse(child);
        if (bindings.success) connectedServices.push(bindings.data);
      } else visit(child, providers);
    }
  };
  visit(input.request.source);
  visit(input.request.inputs);
  visit(input.roles, false);
  for (const profile of input.launchProfiles ?? []) {
    const preset = projectSessionStartPresetV1(profile);
    const targetKey = readBackendTargetKeyV2(preset.preferredAgentTargetKey);
    if (targetKey) addAgent(parseBackendTargetKeyV2(targetKey));
    visit(preset.startsAs);
    visit(preset.preferredModelSelection);
    for (const { purpose, choice } of preset.connectedAccounts ?? []) {
      if (choice.account !== 'personal') continue;
      const { target } = choice;
      const service = target.kind === 'account' ? target.account.service : target.service;
      const selection = projectAgentConnectedAccountPurposeDefaultsToSessionBindings([{ purpose, service, target, teamResource: null }]);
      if (selection) connectedServices.push(selection);
    }
  }
  const saved = new Map<string, unknown>();
  for (const { artifactId, body } of input.savedSources) {
    try {
      const content: unknown = JSON.parse(body);
      visit(content);
      if (input.roles) saved.set(artifactId, readRecord(content).definition);
    } catch { /* The materializer refuses a saved Workflow it cannot read. */ }
  }

  const roleSelection = readRequesterWorkflowRoleSelectionV1(input.roles);
  if (roleSelection) {
    const source = readRecord(input.request.source);
    const pending = Array.isArray(input.request.source) ? [...input.request.source]
      : [source.kind === 'saved' && typeof source.definitionId === 'string' ? saved.get(source.definitionId) : source.definition ?? input.request.source];
    for (const value of pending) {
      const { data: definition } = WorkflowDefinitionV1Schema.safeParse(value);
      if (!definition) continue;
      for (const leaf of collectWorkflowLeavesV1(definition)) {
        // An inline draft's saved source is only metadata unless a step actually embeds it.
        if (leaf.kind === 'workflow' && saved.has(leaf.workflowRef)) {
          pending.push(saved.get(leaf.workflowRef));
          saved.delete(leaf.workflowRef);
        }
        if (leaf.kind !== 'step') continue;
        const engine = resolveWorkflowEngineSelectionV1({ defaults: definition.defaults, step: leaf.execution, purpose: 'authoring' });
        if (!engine || !('role' in engine)) continue;
        const role = resolveRoleSelectionV1({ ...roleSelection, workflowRoles: definition.roles, roleId: engine.role });
        if (role.ok && role.selection.engine?.providerConnectionId) providerConnectionIds.add(role.selection.engine.providerConnectionId);
      }
    }
  }
  return { agentTargets, connectedServices, providerConnectionIds, roleIds };
}

/** The same for a saved start: read from the Workflow and the Workflows inside it, exactly as the start holds them. */
export function readArmedWorkflowSignInNeedsV1({ definition, workflowCopy, roles }: Readonly<{
  definition: Readonly<{ inlineDefinition?: WorkflowDefinitionV1; inputs?: unknown }>;
  workflowCopy?: ArmedWorkflowCopyV1;
  roles?: RequesterRolesV1;
}>): Omit<ReturnType<typeof readWorkflowRunSignInNeedsV1>, 'roleIds'> {
  const own = workflowCopy?.target?.definition ?? definition.inlineDefinition;
  const source = [...(own ? [own] : []), ...Object.values(workflowCopy?.children ?? {}).map(child => child.definition)];
  const { agentTargets, connectedServices, providerConnectionIds } = readWorkflowRunSignInNeedsV1({
    request: { source, inputs: definition.inputs }, savedSources: [], roles,
  });
  return { agentTargets, connectedServices, providerConnectionIds };
}

/** What one background Run needs: the accounts it names or, where it names none, the person's default for its Agent. In a Session the default only when it asks for it. */
export function readBackgroundRunSignInNeedsV1(input: unknown): ReturnType<typeof readWorkflowRunSignInNeedsV1> {
  const { connectedServices, sessionId } = readRecord(input);
  if (connectedServices !== undefined) {
    const chosen = ConnectedServiceBindingsV2IngressSchema.safeParse(connectedServices);
    return { agentTargets: new Map(), connectedServices: chosen.success ? [chosen.data] : [], providerConnectionIds: new Set(), roleIds: new Set() };
  }
  const agent = sessionId && !startsRunOnAgentDefaultAccountV1(EXECUTION_RUN_START_ACTION_ID_V1, input) ? null : readBackgroundRunAgentTargetV1(input);
  return { connectedServices: [], providerConnectionIds: new Set(), roleIds: new Set(), agentTargets: agent ? new Map([[agent.key, agent.target]]) : new Map() };
}

/** The own Agent to send along with this background Run. */
export function listBackgroundRunOwnAgentTargetsV1(input: unknown): readonly AgentExecutionTargetV1[] {
  const agent = readBackgroundRunAgentTargetV1(input);
  return agent ? [agent.target] : [];
}

/** The person's own Agent this target names, as their device sent it. */
export function selectRunOwnAgentV1(ownAgents: WorkflowRunSignInsV1['ownAgents'], agentTarget: AgentExecutionTargetV1 | null | undefined): RunOwnAgentV1 | undefined {
  return agentTarget?.definitionId ? ownAgents?.find(({ definition }) => definition.id === agentTarget.definitionId) : undefined;
}

export function withRunOwnAgentsV1(signIns: WorkflowRunSignInsV1 | undefined, ownAgents: readonly RunOwnAgentV1[]): WorkflowRunSignInsV1 | undefined {
  return ownAgents.length === 0 ? signIns : { defaultsByAgentTargetKey: {}, accounts: [], ...signIns, ownAgents: [...ownAgents] };
}

/** Why this Run can't start with its accounts, or null. Nothing runs without an account it was given. */
export function readBackgroundRunSignInRefusalV1(input: unknown, signIns: WorkflowRunSignInsV1 | undefined): z.infer<typeof refusalSchema> | null {
  for (const choice of [...readBackgroundRunSignInNeedsV1(input).connectedServices, ...Object.values(signIns?.defaultsByAgentTargetKey ?? {})]) {
    const lent = selectWorkflowStepSignInGrantsV1(signIns, choice);
    if (!lent.ok) return lent.code;
  }
  return null;
}

/** The accounts a Run starts with: those it names or, where it names none, the person's default for its Agent. For a Pool, the account it used at the start. */
export function readBackgroundRunAccountsV1(run: Readonly<{ agentTargetKey: string; connectedServices?: ConnectedServiceBindingsV2 | null }>,
  signIns: WorkflowRunSignInsV1 | undefined): ConnectedServiceBindingsV2 | null | undefined {
  const chosen = run.connectedServices === undefined ? signIns?.defaultsByAgentTargetKey[run.agentTargetKey] : run.connectedServices;
  return chosen && signIns ? replaceWorkflowRunPoolsV1(chosen, signIns.pools) : chosen;
}

/** Which account a step was stopped for, by its own name. */
export function describeWorkflowStepSignInRefusalV1({ code, label }: Readonly<{ code: string; label?: string }>): string {
  return label ? `Connected account: ${label}` : code;
}

/** Which Provider connection or key a step was stopped for, by its own name. */
export function describeWorkflowStepProviderRefusalV1({ code, label }: Readonly<{ code: string; label?: string }>): string {
  return label ? `Provider connection: ${label}` : code;
}

/** The name either sentence above gives, for the App to say what to do about it. */
export function readWorkflowStepRefusedNameV1(recordedMessage: string | undefined): string | null {
  return /^(?:Connected account|Provider connection): (.+)$/su.exec(recordedMessage ?? '')?.[1] ?? null;
}

type WorkflowRunPoolAccounts = NonNullable<WorkflowRunSignInsV1['pools']>;

/** The account each Pool in these choices uses now, read once. A Pool without one isn't listed; the step that picks it stops. */
export async function readWorkflowRunPoolAccountsV1(choices: Iterable<ConnectedServiceBindingsV2>,
  readPoolAccount: (pool: Omit<WorkflowRunPoolAccounts[number], 'accountId'>) => Promise<string | null>): Promise<WorkflowRunPoolAccounts> {
  const named = new Map([...choices].flatMap(({ bindingsByServiceId }) => Object.entries(bindingsByServiceId).flatMap(([serviceId, binding]) => {
    const service = parseQualifiedPluginContributionKey(serviceId);
    return service && binding.source === 'connected' && binding.selection === 'group' ? [[`${serviceId} ${binding.groupId}`,
      { service: { pluginId: service.pluginId, localId: service.localId }, groupId: binding.groupId }] as const] : [];
  })));
  const pools: WorkflowRunPoolAccounts = [];
  for (const pool of named.values()) {
    const accountId = await readPoolAccount(pool);
    if (accountId) pools.push({ ...pool, accountId });
  }
  return pools;
}

/** The same choice with each Pool replaced by the account it used when the Run started. */
export function replaceWorkflowRunPoolsV1(connectedServices: ConnectedServiceBindingsV2, pools: WorkflowRunSignInsV1['pools']): ConnectedServiceBindingsV2 {
  return { v: 2, bindingsByServiceId: Object.fromEntries(Object.entries(connectedServices.bindingsByServiceId).map(([serviceId, binding]) => {
    const profileId = binding.source === 'connected' && binding.selection === 'group' && pools?.find(pool =>
      pool.groupId === binding.groupId && buildQualifiedPluginContributionKey(pool.service) === serviceId)?.accountId;
    return [serviceId, profileId ? { source: 'connected' as const, selection: 'profile' as const, profileId } : binding];
  })) };
}

/**
 * The accounts a step's Agent starts with: those the step names or, where it names none, the person's default for its Agent.
 * A model of the person's own Provider is that Agent's sign-in.
 */
export function readWorkflowStepAccountsV1(selection: Readonly<{ agentTarget?: AgentExecutionTargetV1 | null; connectedServices?: ConnectedServiceBindingsV2 | null;
  modelSelection?: SessionModelSelection | null | undefined }>,
  signIns: Pick<WorkflowRunSignInsV1, 'defaultsByAgentTargetKey'> | undefined): ConnectedServiceBindingsV2 | null | undefined {
  return selection.connectedServices !== undefined || !selection.agentTarget
    || selection.modelSelection && readSessionModelSelectionProviderConnectionId(selection.modelSelection) ? selection.connectedServices
    : signIns?.defaultsByAgentTargetKey[buildBackendTargetKeyV2(selection.agentTarget)];
}

/** The accounts named by these choices, each once. A Team's account names none; the step that picks it stops. */
export function listWorkflowRunLentAccountsV1(choices: Iterable<ConnectedServiceBindingsV2>, pools?: WorkflowRunSignInsV1['pools']): QualifiedConnectedAccountRef[] {
  const accounts: QualifiedConnectedAccountRef[] = [];
  for (const connectedServices of choices) {
    for (const credential of readChosenAccounts(replaceWorkflowRunPoolsV1(connectedServices, pools))) {
      if (!credential) continue;
      const { service, accountId } = credential;
      if (!accounts.some(known => sameQualifiedConnectedAccountRef(known, { service, accountId }))) accounts.push({ service, accountId });
    }
  }
  return accounts;
}

/** Each chosen account; null where the choice isn't one account of the person. The computer's own login is no choice. */
function readChosenAccounts(connectedServices: ConnectedServiceBindingsV2) {
  return Object.entries(connectedServices.bindingsByServiceId).flatMap(([serviceId, binding]) => binding.source === 'native' ? []
    : [readRestrictedSpawnConnectedServiceSelectionV1({ connectedServices: { v: 2, bindingsByServiceId: { [serviceId]: binding } } })?.[0]?.credential ?? null]);
}

/** The grants of one step's Session, or the reason its account could not be lent. */
export function selectWorkflowStepSignInGrantsV1(signIns: WorkflowRunSignInsV1 | undefined, connectedServices: ConnectedServiceBindingsV2 | null | undefined):
  Readonly<{ ok: true; selected: RestrictedSpawnSelectedGrantV1[] }> | Readonly<{ ok: false; code: z.infer<typeof refusalSchema>; label?: string }> {
  const selected: RestrictedSpawnSelectedGrantV1[] = [];
  for (const credential of connectedServices ? readChosenAccounts(replaceWorkflowRunPoolsV1(connectedServices, signIns?.pools)) : []) {
    if (!credential) return { ok: false, code: 'connected_account_not_lendable' };
    const content = signIns?.accounts.find(({ account }) => sameQualifiedConnectedAccountRef(account, credential))?.content;
    if (!content) return { ok: false, code: 'connected_account_not_lendable' };
    if ('refusal' in content) return { ok: false, code: content.refusal, ...(content.label ? { label: content.label } : {}) };
    selected.push({ credential, open: async () => content });
  }
  return { ok: true, selected };
}

/**
 * The Provider connection of one step on the computer that starts it, with its keys under the names a Session is granted
 * them. A connection or key that didn't come along stops the step with that reason; null when the step names none.
 */
export function selectWorkflowStepProviderV1(signIns: Pick<WorkflowRunSignInsV1, 'providers' | 'providerKeys'> | undefined,
  modelSelection: SessionModelSelection | null | undefined, computer: Parameters<typeof addressRunProviderConnectionV1>[1]):
  Readonly<{ ok: true; provider: SelectedProviderConnectionV1; keys: Readonly<Record<string, string>> }> | Readonly<{ ok: false; code: string; label?: string }> | null {
  const connectionId = modelSelection && readSessionModelSelectionProviderConnectionId(modelSelection);
  if (!connectionId) return null;
  const connection = signIns?.providers?.find(named => named.connectionId === connectionId)?.content;
  if (!connection) return { ok: false, code: 'placement_cannot_use_provider' };
  if ('refusal' in connection) return { ok: false, code: connection.refusal, ...(connection.label ? { label: connection.label } : {}) };
  const label = connection.catalog.connections[0]!.displayName;
  // The computer can't ask this person's Account which models it offered, so the picked one travels with it.
  const saved = connection.catalog.manualModelsByConnectionId[connectionId] ?? [];
  const provider = addressRunProviderConnectionV1({ ...connection, catalog: { ...connection.catalog, manualModelsByConnectionId: {
    [connectionId]: saved.some(({ id }) => id === modelSelection.ref.modelId) ? saved : [...saved, { id: modelSelection.ref.modelId, addedAt: 0 }] } } }, computer);
  if (!provider || provider.catalog.accountGrants.length + provider.catalog.machineGrants.length === 0) return { ok: false, code: 'provider_not_enabled_on_machine', label };
  const keys: Record<string, string> = {};
  for (const { name, ref } of listSelectedProviderSessionGrantsV1(provider)) {
    const key = signIns?.providerKeys?.find(held => held.ref === ref)?.content;
    if (!key || 'refusal' in key) return { ok: false, code: key?.refusal ?? 'provider_secret_unavailable', label: key?.label ?? label };
    keys[name] = key.value;
  }
  return { ok: true, provider, keys };
}
