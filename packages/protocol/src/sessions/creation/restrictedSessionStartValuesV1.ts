import { z } from '../../zodRuntimePolicy.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { projectSessionApprovalProfilePolicyV1, SessionApprovalProfilePolicyV1Schema, type ApprovalProfileV1, type SessionApprovalProfilePolicyV1 } from '../../actions/approvalProfileActionRowV1.js';
import type { ActionExecuteFailure } from '../../actions/actionExecutionResult.js';
import type { SessionSentSecretsV1 } from '../metadata/sessionMetadataSchemasV1.js';
import { parseSavedSecretRefV1 } from '../../account/settings/savedSecretReferenceV1.js';
import type { AcpCatalogDefinitionV1 } from '../../acp/catalog/catalogSchemasV1.js';
import { listSelectedProviderSessionGrantsV1, SelectedProviderConnectionV1Schema, type selectProviderConnectionForActionV1 } from '../../providers/connections/selectedConnectionV1.js';
import { areConnectedAccountSessionModelRefsEqual, type ConnectedAccountSessionModelRefV2, type SessionModelSelection } from '../../providers/selection/v2.js';
import type { DaemonProviderModelProjectionGroupV1, DaemonProviderModelProjectionResponseV1 } from '../../rpc/providers.js';
import type { ConnectedServiceCredentialKind } from '../../connect/connectedServiceCredentialKind.js';
import { ProviderModelDescriptorV1Schema } from '../../models/descriptor.js';
import { ConnectedServiceCredentialKindSchema } from '../../connect/connectedServiceCredentialKind.js';
import { readSessionModelSelectionProviderConnectionId } from '../../providers/selection/v2.js';
import type { AgentExecutionTargetV1 } from '../../agents/executionTargetV1.js';
import { AiLaunchProfileV1Schema, isLaunchProfileV2, type AiLaunchProfile } from '../../profiles/read.js';
import { listSecretReferenceOverlayV1BindingNames, readLaunchValuesPresetIdV1, readSecretReferenceOverlayV1Reference,
  type AdmittedPresetSecretBindingsV1, type SavedSecretReferenceV1, type SecretReferenceOverlayV1 } from '../../profiles/secretReferenceOverlayV1.js';
import { HappierReplayWritableMaxSeedCharsSchema } from '../replaySeedBudget.js';
import { SessionRollbackRangesV1Schema } from '../metadata/sessionRollbackRangesV1.js';
import { SECRET_ENVIRONMENT_VARIABLE_NAME_PATTERN } from '../../profiles/environmentVariables.js';
import { listRequesterRoleIdsV1, RequesterRolesV1Schema } from '../../prompts/roles/requesterRolesV1.js';
import { PromptStackPreparationError } from '../../prompts/library/promptStackArtifactHeaderV1.js';
import type { PromptStackEntryV1 } from '../../prompts/library/promptStacksV1.js';
import { resolveWorkspaceSyncExecutionMachineIdV1 } from '../../workspaces/workspaceSyncTopology.js';
import type { StartProjectV1 } from '../../projects/projectAccountRowsV1.js';
import type { PreparedStartProjectV1 } from '../../projects/projectRequestRowsV1.js';
import { PROJECT_SETUP_REVIEW_UNAVAILABLE_V1 } from '../../projects/projectSetupV1.js';
import { prepareRestrictedStartPromptsV1, RestrictedStartPromptsV1Schema, type RestrictedStartPromptPortsV1, type RestrictedStartPromptsV1 } from './restrictedStartPromptsV1.js';
import { readStartAgentSecretsV1, RestrictedStartAgentV1Schema, splitStartAgentSecretsV1, type RunOwnAgentV1 } from './restrictedStartAgentV1.js';
import { prepareRestrictedStartToolServersV1, RestrictedStartToolServersV1Schema, type RestrictedStartToolServersInputV1 } from './restrictedStartToolServersV1.js';
import type { ConnectedServiceBindingsV2 } from '../../connect/connectedServiceBindings.js';
import type { SessionTeamCredentialBindingIntentListV1 } from '../../teams/credentials/sessionBindingIntentV1.js';
import type { QualifiedConnectedAccountRef } from '../../connect/qualifiedConnectedAccountPersistence.js';
import { parseQualifiedPluginContributionKey } from '../../plugins/contributionIdentity.js';
import { buildQualifiedPluginContributionKey } from '../../plugins/contributionKey.js';
import type { StartSkillV1 } from '../../deployments/machineSessionSecretGrantV1.js';
import type { SessionCapabilitySelectionV1 } from '../../reach/sessionCapabilitySelectionV1.js';
import { listSessionSkillCandidatesV1, resolveSessionCapabilitiesV1 } from '../../reach/resolveSessionCapabilitiesV1.js';
import { isReachPlaceApplicableV1, isReachRuleAgentApplicableV1, type ReachContextV1 } from '../../reach/resolveReachV1.js';
import type { SkillRuleV1 } from '../../reach/reachRuleV1.js';
import type { FeatureId } from '../../features/catalog.js';
import { readKeptOwnAgentVersionV1, type KeptOwnAgentVersionV1, type OwnAgentVersionSourceV1 } from '../../workflows/armedWorkflowCopyV1.js';
import { ScmGitIdentitySchema, type ScmGitIdentity } from '../../scm/gitIdentity.js';
import { readSessionStartSourceV1 } from './sessionStartConnectedServicesV1.js';
import type { SessionSpawnNewSelectionV2 } from './sessionSpawnNewSelectionV2.js';
import type { SessionDirectoryIntentV1 } from './sessionDirectoryIntentV1.js';
import { projectPromptBundleActionEntriesV1, readSkillBundleContentV1 } from '../../prompts/library/promptBundleShapeV1.js';
import { FIRST_PARTY_SKILLS_V1 } from '../../prompts/library/skills/firstPartySkillsV1.js';
import { isPluginSkillIdV1, readSkillLockV1, type SkillLockV1 } from '../../prompts/library/skills/skillLibraryItemV1.js';

type ProfileEnvironmentVariable = Readonly<{ name: string; value: string; isSecret?: boolean | undefined }>;

function listProfileEnvironmentVariables(profile: AiLaunchProfile): readonly ProfileEnvironmentVariable[] {
  return isLaunchProfileV2(profile) ? profile.extraEnvironmentVariables : profile.environmentVariables;
}

/** A `${NAME}` reference names where a value comes from; only a literal is a secret value. */
function isLiteralSecret(variable: ProfileEnvironmentVariable): boolean {
  return (variable.isSecret ?? SECRET_ENVIRONMENT_VARIABLE_NAME_PATTERN.test(variable.name)) && variable.value !== '' && !/^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/u.test(variable.value);
}

/** Facts of the requester's own catalog row. They address that Account, so they stay on its device. */
const PROFILE_SOURCE_FIELDS = ['artifactId', 'secretBindings', 'shared', 'viewOnly', 'revision', 'enabled',
  'promptStack', 'skillSeeds', 'profileRecordRevision'] as const satisfies readonly (keyof AiLaunchProfile)[];

export const RestrictedStartLaunchProfileV1Schema = lazyZodSchema(() => AiLaunchProfileV1Schema.check(
  z.refine(profile => PROFILE_SOURCE_FIELDS.every(field => profile[field] === undefined), 'Start values carry only the profile body'),
  z.refine(profile => !listProfileEnvironmentVariables(profile).some(isLiteralSecret), 'Start values carry no secret value')));
export type RestrictedStartLaunchProfileV1 = z.infer<typeof RestrictedStartLaunchProfileV1Schema>;

export async function prepareRestrictedStartLaunchProfileV1(profileId: string,
  read: (id: string) => Promise<AiLaunchProfile | null>) {
  const selected = await read(profileId);
  if (!selected || selected.id !== profileId) {
    return refuse('profile_launch_unavailable', `Preset '${profileId}' is unavailable.`, { profileId });
  }
  const libraryParts = [...(selected.promptStack?.length ? ['instructions'] : []), ...(selected.skillSeeds?.length ? ['skills'] : [])];
  if (libraryParts.length > 0) {
    return refuse('profile_launch_unavailable',
      `Preset '${selected.name}' adds ${libraryParts.join(' and ')} from your library, which that Machine can't read.`, { profileId });
  }
  const literals = listProfileEnvironmentVariables(selected).filter(isLiteralSecret);
  const body = Object.fromEntries(Object.entries(selected).filter(([field]) =>
    !PROFILE_SOURCE_FIELDS.some(source => source === field))) as AiLaunchProfile;
  const launchProfile = literals.length === 0 ? body : isLaunchProfileV2(body)
    ? { ...body, extraEnvironmentVariables: body.extraEnvironmentVariables.filter(variable => !isLiteralSecret(variable)) }
    : { ...body, environmentVariables: body.environmentVariables.filter(variable => !isLiteralSecret(variable)) };
  return { ok: true as const, launchProfile, literals, secretBindings: selected.secretBindings };
}

type StartEnvironmentInput = Readonly<{
  secretReferenceOverlay?: SecretReferenceOverlayV1;
  environmentVariables?: Readonly<Record<string, string>>;
}>;
type PreparedLaunchProfile = Extract<Awaited<ReturnType<typeof prepareRestrictedStartLaunchProfileV1>>, { ok: true }>;
type StartSecretRefusal = Parameters<typeof refuseSavedSecret>[1];

function selectExplicitStartSecrets(input: StartEnvironmentInput) {
  const bindings = new Map<string, SavedSecretReferenceV1>();
  const { secretReferenceOverlay: overlay } = input;
  if (overlay) for (const name of listSecretReferenceOverlayV1BindingNames(overlay)) {
    const reference = readSecretReferenceOverlayV1Reference(overlay, name)!;
    if (reference.revision === undefined || parseSavedSecretRefV1(reference.ref).kind !== 'shared_resource') {
      return refuseSavedSecret(name, 'not_shareable');
    }
    bindings.set(name, reference);
  }
  return { ok: true as const, bindings };
}

function selectPresetStartSecrets(profile: PreparedLaunchProfile | undefined, input: StartEnvironmentInput,
  hasReference: (name: string) => boolean, select: (name: string, ref: string) => ActionExecuteFailure | null) {
  for (const { name, kind, required } of profile?.launchProfile.envVarRequirements ?? []) {
    if ((kind ?? 'secret') !== 'secret' || hasReference(name)) continue;
    const ref = profile?.secretBindings?.[name];
    const refusal = ref ? select(name, ref) : required && !input.environmentVariables?.[name]
      && !profile?.literals.some(variable => variable.name === name) ? refuseSavedSecret(name, 'missing') : null;
    if (refusal) return refusal;
  }
  return null;
}

function readPresetStartLiterals(literals: readonly ProfileEnvironmentVariable[], input: StartEnvironmentInput,
  hasReference: (name: string) => boolean): Record<string, string> {
  return Object.fromEntries(literals.filter(({ name }) => !hasReference(name)
    && !Object.hasOwn(input.environmentVariables ?? {}, name)).map(({ name, value }) => [name, value]));
}

/** A remote Run opens the same explicit and Preset choices as a Session before sending the sealed start. */
export async function prepareRestrictedRunStartEnvironmentV1(input: StartEnvironmentInput,
  profile: PreparedLaunchProfile | undefined,
  read: (binding: SavedSecretReferenceV1) => Promise<{ value: string } | { reason: StartSecretRefusal }>,
  expectedSources?: Readonly<Record<string, string | null>>) {
  const selected = selectExplicitStartSecrets(input);
  if (!selected.ok) return selected;
  const { bindings } = selected;
  const refusal = selectPresetStartSecrets(profile, input, name => bindings.has(name), (name, ref) => {
    if (parseSavedSecretRefV1(ref).kind !== 'shared_resource') return refuseSavedSecret(name, 'not_shareable');
    bindings.set(name, { ref });
    return null;
  });
  if (refusal) return refusal;
  const values = new Map(Object.entries(readPresetStartLiterals(profile?.literals ?? [], input, name => bindings.has(name))));
  const sources = Object.fromEntries<string | null>([
    ...[...values.keys()].map(name => [name, null] as const),
    ...[...bindings].map(([name, { ref }]) => [name, ref] as const),
  ]);
  if (expectedSources) {
    for (const name of new Set([...Object.keys(expectedSources), ...Object.keys(sources)])) {
      if (!Object.hasOwn(sources, name) || !Object.hasOwn(expectedSources, name) || sources[name] !== expectedSources[name]) {
        return refuseSavedSecret(name, 'unavailable');
      }
    }
  }
  const opened = new Map<string, Awaited<ReturnType<typeof read>>>();
  for (const [name, binding] of bindings) {
    const key = JSON.stringify([binding.ref, binding.revision]);
    const secret = opened.get(key) ?? await read(binding);
    opened.set(key, secret);
    if ('reason' in secret) return refuseSavedSecret(name, secret.reason);
    values.set(name, secret.value);
  }
  return { ok: true as const, environment: Object.fromEntries(values), sources };
}

/**
 * What a Session on another person's Machine can't read from its requester's Account: the selected custom
 * Agent's catalog entry, the selected launch profile, the selected Provider connection, the person's Roles, and the
 * picked model of their own AI account with the kind of that account. None carries a secret value; the connection
 * names its keys by reference, and selected secrets reach the Session as its own grants.
 * The Machine keeps these values to run the Session again.
 */
export const RestrictedSessionStartValuesV1Schema = lazyZodSchema(() => z.strictObject({
  agent: z.optional(RestrictedStartAgentV1Schema),
  launchProfile: z.optional(RestrictedStartLaunchProfileV1Schema),
  approvalProfile: z.optional(SessionApprovalProfilePolicyV1Schema),
  provider: z.optional(SelectedProviderConnectionV1Schema.check(
    z.refine(selected => selected.credentials === undefined, 'Start values carry no secret value'))),
  /** The tool servers this start would use. */
  mcp: z.optional(RestrictedStartToolServersV1Schema),
  /** Without its person's sign-in a start carries at most the one Role it starts with. */
  roles: z.optional(RequesterRolesV1Schema),
  /** Which variables the Session's `startEnvironment` grant brings. */
  secretEnvironmentNames: z.optional(z.array(z.string().check(z.minLength(1))).check(z.minLength(1))),
  /** The Skills chosen for this Session and those its person's rules add (`rule`). One with a version comes with its files in the
   *  Session's `startSkills` grant. */
  skills: z.optional(z.array(z.strictObject({ skillId: z.string().check(z.minLength(1)), name: z.string().check(z.minLength(1)),
    digest: z.optional(z.string().check(z.minLength(1))), rule: z.optional(z.literal(true)) })).check(z.minLength(1))),
  /** The rules may add more than `skills` names: the person's device could not judge every one of them. */
  skillsIncomplete: z.optional(z.literal(true)),
  /** The person's own prompts. Absent when they have none. */
  prompts: z.optional(RestrictedStartPromptsV1Schema),
  /** The person's own name for commits. A name set in the repository still wins. */
  gitIdentity: z.optional(ScmGitIdentitySchema),
  /** The Session's `startProject` grant brings the person's own Project in its folder. */
  project: z.optional(z.literal(true)),
  /** For a Session that moves here, or copies another one's conversation: what its person's own computer would know when it writes the Agent's recap. */
  recap: z.optional(z.strictObject({
    maxSeedChars: z.optional(HappierReplayWritableMaxSeedCharsSchema),
    sessionRollbackRangesV1: z.optional(SessionRollbackRangesV1Schema),
    /** The Session is a fork. The messages it took over belong to another Session, whose key stays with its person. */
    beganAsFork: z.optional(z.literal(true)),
    /** This start creates a new Session that goes on from the same person's other Session here, up to and including this message. */
    copies: z.optional(z.strictObject({ sessionId: z.string().check(z.minLength(1)), upToSeqInclusive: z.number().check(z.int(), z.nonnegative()),
      /** `digestScopedSessionKey` of that other Session. */
      sessionKeyDigest: z.string().check(z.regex(/^[a-f0-9]{64}$/)) })),
  })),
  connectedAccountModel: z.optional(z.strictObject({ descriptor: ProviderModelDescriptorV1Schema,
    credentialKind: z.optional(ConnectedServiceCredentialKindSchema) })),
}));
export type RestrictedSessionStartValuesV1 = Readonly<z.infer<typeof RestrictedSessionStartValuesV1Schema>>;

/** A readable start carries one Role and tool-server names, with no sealed handoff data. */
export const ReadableRestrictedSessionStartValuesV1Schema = lazyZodSchema(() => RestrictedSessionStartValuesV1Schema.check(
  z.refine(values => values.recap === undefined, 'A readable start carries no handoff recap'),
  z.refine(values => !values.mcp?.servers.some(server => server.entry !== undefined), 'A readable start carries only tool-server names'),
  z.refine(values => !values.roles || listRequesterRoleIdsV1(values.roles).length <= 1, 'Such a start brings only the Role it starts with'),
));

export type PreparedRestrictedSessionStartV1 = Readonly<{
  ok: true;
  startValues?: RestrictedSessionStartValuesV1;
  /** The complete secret selection of this start, with the defaults its profile and Agent name. */
  secretReferenceOverlay?: SecretReferenceOverlayV1;
  /** Secret values that are not one saved secret of their own. They leave this device only as the Session's `startEnvironment` grant. */
  secretEnvironment?: Readonly<Record<string, string>>;
  /** The files of the Skills in `startValues.skills` that have a version. They leave this device only as the Session's `startSkills` grant. */
  startSkills?: readonly StartSkillV1[];
  /** The person's own Project in the start's folder. It leaves this device only as the Session's `startProject` grant. */
  startProject?: StartProjectV1;
  /** The start's account choices with each Pool replaced by the account it uses now. Present only when it named a Pool, or no
   *  account and the person has a default for this Agent. */
  connectedServices?: ConnectedServiceBindingsV2;
}>;

function refuse(errorCode: string, error: string, details: Readonly<Record<string, unknown>>): ActionExecuteFailure {
  return { ok: false, errorCode, error, effectAttempted: false, details };
}

export function refuseSavedSecret(name: string, reason: 'not_shareable' | 'belongs_to_somebody_else' | 'unavailable' | 'linked_to_vault' | 'conflict' | 'missing'): ActionExecuteFailure {
  const errors = {
    not_shareable: `The saved secret for '${name}' can't be sent to that Machine. Save it again in Saved Secrets, then select it.`,
    belongs_to_somebody_else: `The saved secret for '${name}' belongs to somebody else and can't be sent to another person's computer. Use one of your own.`,
    unavailable: `The saved secret for '${name}' is unavailable.`,
    linked_to_vault: `The saved secret for '${name}' is linked to a vault, which can't be read on that Machine. Save the value itself in Saved Secrets, or start on another Machine of your own.`,
    conflict: `The preset and the Agent select different saved secrets for '${name}'.`,
    missing: `Select a saved secret for '${name}' to start on that Machine.`,
  };
  return refuse('saved_secret_unavailable', errors[reason], { name, reason: reason === 'belongs_to_somebody_else' ? 'not_shareable' : reason });
}

const refuseAgent = (definitionId: string) => refuse('ACP_CATALOG_UNAVAILABLE', 'The selected custom Agent is unavailable.', { definitionId });

/**
 * This person's own Agents among those a Run uses, as they go along with it. A background Run names one Agent, which must exist.
 * A Workflow may name one that is gone for a step it never reaches, so there only that step stops.
 */
export async function prepareRunOwnAgentsV1(agentTargets: Iterable<AgentExecutionTargetV1>, input: Readonly<{
  required: boolean;
  readAgentDefinition(definitionId: string): Promise<AcpCatalogDefinitionV1 | null>;
  readSavedSecretValues: Parameters<typeof readStartAgentSecretsV1>[1];
}>): Promise<Readonly<{ ok: true; ownAgents: RunOwnAgentV1[] }> | ActionExecuteFailure> {
  const ownAgents: RunOwnAgentV1[] = [];
  for (const definitionId of new Set([...agentTargets].flatMap(target => target.definitionId ? [target.definitionId] : []))) {
    const definition = await input.readAgentDefinition(definitionId);
    if (!definition) {
      if (input.required) return refuseAgent(definitionId);
      continue;
    }
    const { agent, secrets } = splitStartAgentSecretsV1(definition);
    const values = await readStartAgentSecretsV1(secrets, input.readSavedSecretValues);
    if (!values.ok) return refuseSavedSecret(values.name, values.reason);
    ownAgents.push({ definition: agent, ...(secrets.size > 0 ? { secretEnvironment: values.environment } : {}) });
  }
  return { ok: true, ownAgents };
}

/**
 * The own Agents a schedule on another person's computer keeps, and which version of each that is. One the person deleted, or
 * whose saved key they deleted, stays out; its step then says so. One that is there but can't be read fails instead, so
 * the copy that computer already has stays.
 */
export async function prepareKeptOwnAgentsV1(agentTargets: Iterable<AgentExecutionTargetV1>, input: Readonly<{
  readOwnAgentVersionSource(definitionIds: readonly string[]): Promise<OwnAgentVersionSourceV1>;
  readSavedSecretValues: Parameters<typeof readStartAgentSecretsV1>[1];
}>): Promise<Readonly<{ ok: true; ownAgents: RunOwnAgentV1[]; versions: KeptOwnAgentVersionV1[] }> | ActionExecuteFailure> {
  const own = new Map([...agentTargets].flatMap(target => target.definitionId ? [[target.definitionId, target] as const] : []));
  if (own.size === 0) return { ok: true, ownAgents: [], versions: [] };
  // The versions are read first: what changes in between is only saved once more.
  const source = await input.readOwnAgentVersionSource([...own.keys()]);
  const versions = [...own.keys()].map(definitionId => readKeptOwnAgentVersionV1(definitionId, source));
  const there = versions.filter(({ updatedAt, secrets }) => updatedAt !== null && secrets.every(({ revision }) => revision !== null));
  const prepared = await prepareRunOwnAgentsV1(there.map(({ definitionId }) => own.get(definitionId)!), { required: true,
    readAgentDefinition: async definitionId => source.definitions.find(({ id }) => id === definitionId) ?? null,
    readSavedSecretValues: input.readSavedSecretValues });
  return prepared.ok ? { ...prepared, versions } : prepared;
}

export type RestrictedStartSecretRevisionsV1 = ReadonlyMap<string, number | 'linked_to_vault'>;

/** This person's own rules for where a Skill is on, and what this device knows about the start they apply to. */
export type RestrictedStartSkillRulesV1 = Readonly<{
  rules: readonly SkillRuleV1[];
  machineId: string;
  /** The Project of the start's folder, null for none and undefined while that is unknown. Asked only for a rule that names a Project. */
  readProjectKey(directory: string): Promise<string | null | undefined>;
  isFeatureEnabled(featureId: FeatureId): boolean;
}>;

type StoredSkillV1 = Readonly<{ header: unknown; body?: unknown }>;

function projectStartSkill(skillId: string, artifact: StoredSkillV1) {
  const content = readSkillBundleContentV1(artifact);
  if (!content) return null;
  const { sourceFolderName } = readSkillLockV1(artifact.header);
  return { name: content.frontmatter.name, digest: content.digest, skill: { skillId, ...(sourceFolderName ? { sourceFolderName } : {}),
    files: projectPromptBundleActionEntriesV1(content.body.entries) } satisfies StartSkillV1 };
}

/** The stored form every Skill reader opens, made again from the files a start brought. */
export function readStartSkillArtifactV1({ skillId, sourceFolderName, files }: StartSkillV1): Readonly<{ header: Readonly<Record<string, unknown>>; body: string }> {
  const skillLock: SkillLockV1 = { provenance: { kind: 'written' }, updatePolicy: 'manual', ...(sourceFolderName ? { sourceFolderName } : {}) };
  return { header: { v: 1, kind: 'prompt_bundle.v2', title: skillId, bundleSchemaId: 'skills.skill_md_v1', skillLock },
    body: JSON.stringify({ v: 1, entries: files, createdAtMs: 0, updatedAtMs: 0 }) };
}

/**
 * The Skills this Session gets by its person's own choice and rules, as their own Machine would decide it. `incomplete` when a rule
 * could add more and only the other Machine or a later read can tell. While no rule can be judged, only the chosen ones go.
 */
export async function selectStartSkills({ spawnInput, readSkillRules }: Pick<Parameters<typeof prepareRestrictedSessionStartV1>[0], 'spawnInput' | 'readSkillRules'>,
): Promise<Readonly<{ selected: readonly Readonly<{ skillId: string; rule?: true }>[]; incomplete?: true }>> {
  const chosen = spawnInput.capabilitySelection?.skills;
  const directory = spawnInput.directory?.kind === 'path' ? spawnInput.directory.path : null;
  try {
    const known = await readSkillRules();
    const projectKey = known && directory !== null && known.rules.some(rule => rule.target.t === 'project') ? await known.readProjectKey(directory) : null;
    if (known && projectKey !== undefined) {
      const { rules, machineId, isFeatureEnabled } = known;
      const identity = spawnInput.agentTarget?.identity;
      const context: ReachContextV1 = { machineId, machinePlatform: null, directory, projectKey, agentId: identity ? buildQualifiedPluginContributionKey(identity) : null };
      const { items } = resolveSessionCapabilitiesV1({ context, mcp: null, agentAcceptsUserMcp: false, isFeatureEnabled, selection: chosen ? { skills: chosen } : {},
        skills: { items: listSessionSkillCandidatesV1(rules, chosen).map(skillId => ({ skillId, name: skillId })), rules } }).skills;
      const settled = new Set(items.filter(item => item.selected || item.sessionOverride === 'removed').map(item => item.id));
      // Its Machine follows links and `~` when it compares folders. This device only has the text.
      const undecided = directory !== null && rules.some(rule => rule.enabled && !settled.has(rule.skillId) && rule.target.t === 'workspace'
        && rule.target.machineId === machineId && isReachRuleAgentApplicableV1(rule, context.agentId) && !isReachPlaceApplicableV1(rule.target, context));
      return { selected: items.filter(item => item.selected).map(item => ({ skillId: item.id, ...(item.sessionOverride === 'added' ? {} : { rule: true as const }) })),
        ...(undecided ? { incomplete: true } : {}) };
    }
  } catch {
    // Rules that can't be read don't stop the Session, as on the person's own Machine.
  }
  return { selected: (chosen?.forceIncludeSkillIds ?? []).filter(id => !chosen!.forceExcludeSkillIds.includes(id)).map(skillId => ({ skillId })), incomplete: true };
}

export function listRestrictedStartProviderSessionGrantsV1(provider: RestrictedSessionStartValuesV1['provider']) {
  return provider?.catalog.machineGrants.length ? listSelectedProviderSessionGrantsV1(provider) : [];
}

/** Replaces the Provider's part of the list and keeps keys used by other launch inputs. */
export function projectPickedSessionProviderSecretsV1(
  sent: SessionSentSecretsV1, provider: RestrictedSessionStartValuesV1['provider'],
): SessionSentSecretsV1 {
  const { providerOnlyResourceIds: previous, ...placement } = sent;
  const resourceIds = new Set(sent.resourceIds.filter(id => !previous?.includes(id)));
  const providerOnlyResourceIds: string[] = [];
  for (const { ref } of listRestrictedStartProviderSessionGrantsV1(provider)) {
    const parsed = parseSavedSecretRefV1(ref);
    if (parsed.kind !== 'shared_resource' || resourceIds.has(parsed.resourceId)) continue;
    resourceIds.add(parsed.resourceId);
    providerOnlyResourceIds.push(parsed.resourceId);
  }
  return { ...placement, resourceIds: [...resourceIds], ...(providerOnlyResourceIds.length ? { providerOnlyResourceIds } : {}) };
}

/**
 * Prepares one start on another person's Machine, on the requester's device and before anything is created
 * or sealed. It reads a catalog only for a start that selected something from it.
 */
export async function prepareRestrictedSessionStartV1(input: Readonly<{
  spawnInput: Readonly<{
    agentTarget?: AgentExecutionTargetV1 | undefined;
    profileId?: string | null | undefined;
    approvalProfileId?: string | null | undefined;
    secretReferenceOverlay?: SecretReferenceOverlayV1 | undefined;
    environmentVariables?: Readonly<Record<string, string>> | undefined;
    modelSelection?: SessionModelSelection | undefined;
    connectedServices?: ConnectedServiceBindingsV2 | null | undefined;
    teamCredentialBindings?: SessionTeamCredentialBindingIntentListV1 | undefined;
    capabilitySelection?: SessionCapabilitySelectionV1 | null | undefined;
    directory?: SessionDirectoryIntentV1 | undefined;
    promptStack?: readonly PromptStackEntryV1[] | undefined;
    memoryEnabled?: boolean | undefined;
    /** Says whether the Agent runs in its vendor's cloud. */
    configuration?: SessionSpawnNewSelectionV2['configuration'];
  }>;
  /** The references this start was admitted with. They name the Preset when it is a Crew row's. */
  admittedPreset?: AdmittedPresetSecretBindingsV1 | undefined;
  readAgentDefinition(definitionId: string): Promise<AcpCatalogDefinitionV1 | null>;
  readLaunchProfile(profileId: string): Promise<AiLaunchProfile | null>;
  readApprovalProfile?(profileId: string): Promise<ApprovalProfileV1 | null>;
  /** The requester's own connection as the addressed Machine may see it. */
  selectProviderConnection?(connectionId: string): Promise<ReturnType<typeof selectProviderConnectionForActionV1>>;
  /** The models of the requester's own picked accounts, listed by a computer that holds those accounts. */
  readConnectedAccountModels?(ref: ConnectedAccountSessionModelRefV2, connectedServices: ConnectedServiceBindingsV2 | undefined):
    Promise<Extract<DaemonProviderModelProjectionResponseV1, { status: 'error' }> | Readonly<{ status: 'success';
      groups: readonly (Pick<DaemonProviderModelProjectionGroupV1, 'connectedAccountTarget'>
        & Readonly<{ rows: readonly Pick<DaemonProviderModelProjectionGroupV1['rows'][number], 'ref' | 'descriptor'>[] }>)[] }>>;
  /** Null when the Home never recorded the account's kind, undefined when the requester has no such account. */
  readConnectedAccountKind?(account: QualifiedConnectedAccountRef): Promise<ConnectedServiceCredentialKind | null | undefined>;
  /** One fresh observation of the selected Profile and Agent defaults. Unavailable resources are absent. Only a Machine with
   *  this person's own sign-in to a vault can read a value that stays there. */
  readSavedSecretRevisions(resourceIds: readonly string[]): Promise<RestrictedStartSecretRevisionsV1>;
  /** The values of saved secrets that the Agent uses inside a longer value. `sendable`: `maySendSavedSecretToComputerV1`. Unavailable ones are absent. */
  readSavedSecretValues(refs: readonly string[]): Promise<ReadonlyMap<string, Readonly<{ value: string; sendable: boolean }>>>;
  /** This person's default accounts for the Agent, which that Machine can't read. */
  readAgentSignInDefault(agentTarget: AgentExecutionTargetV1, sessionSource: 'local' | 'cloud'): Promise<ConnectedServiceBindingsV2 | null>;
  /** The account a Pool of this person uses now. */
  readPoolAccount(pool: Readonly<{ service: QualifiedConnectedAccountRef['service']; groupId: string }>): Promise<string | null>;
  /** One Skill of this person's own library as it is stored. */
  readSkillArtifact(skillId: string): Promise<StoredSkillV1 | null>;
  readSkillRules(): Promise<RestrictedStartSkillRulesV1 | null>;
  readGitIdentity(): Promise<ScmGitIdentity | null>;
  /** This person's own Project in this folder of the addressed Machine. */
  readStartProject(directory: string): Promise<PreparedStartProjectV1>;
  /** Present when the Machine can't read this person's tool servers. */
  toolServers?: RestrictedStartToolServersInputV1;
} & RestrictedStartPromptPortsV1>): Promise<PreparedRestrictedSessionStartV1 | ActionExecuteFailure> {
  const { spawnInput } = input;
  const explicit = selectExplicitStartSecrets(spawnInput);
  if (!explicit.ok) return explicit;
  const bindings: Record<string, SavedSecretReferenceV1> = Object.fromEntries(explicit.bindings);
  /** The Agent's values that hold a secret without being one saved secret. Their plaintext is read below, at once. */
  const agentSecrets = new Map<string, AcpCatalogDefinitionV1['env'][string]>();
  let profileSecrets: readonly ProfileEnvironmentVariable[] = [];
  const defaults = new Map<string, { ref: string; resourceId: string }>();
  const selectDefault = (name: string, ref: string): ActionExecuteFailure | null => {
    const parsed = parseSavedSecretRefV1(ref);
    if (parsed.kind !== 'shared_resource') return refuseSavedSecret(name, 'not_shareable');
    defaults.set(name, { ref, resourceId: parsed.resourceId });
    return null;
  };
  const readSelectedRef = (name: string): string | undefined => (Object.hasOwn(bindings, name) ? bindings[name]!.ref : undefined)
    ?? defaults.get(name)?.ref;

  let refusal: ActionExecuteFailure | null = null;
  let launchProfile: AiLaunchProfile | undefined;
  const profileId = readLaunchValuesPresetIdV1({ admittedPreset: input.admittedPreset, profileId: spawnInput.profileId });
  if (profileId) {
    const prepared = await prepareRestrictedStartLaunchProfileV1(profileId, input.readLaunchProfile);
    if (!prepared.ok) return prepared;
    launchProfile = prepared.launchProfile;
    profileSecrets = prepared.literals;
    refusal = selectPresetStartSecrets(prepared, spawnInput, name => readSelectedRef(name) !== undefined, selectDefault);
  }

  const approvalProfileId = spawnInput.approvalProfileId;
  let approvalProfile: SessionApprovalProfilePolicyV1 | undefined;
  if (!refusal && approvalProfileId) {
    const { getBuiltInApprovalProfileV1 } = await import('../../actions/approvalProfiles.js');
    if (!getBuiltInApprovalProfileV1(approvalProfileId)) {
      const profile = await input.readApprovalProfile?.(approvalProfileId);
      if (!profile || profile.id !== approvalProfileId) {
        return { ok: false, error: 'approval_context_unavailable', errorCode: 'approval_context_unavailable', effectAttempted: false };
      }
      approvalProfile = projectSessionApprovalProfilePolicyV1(profile);
    }
  }

  let agent: AcpCatalogDefinitionV1 | undefined;
  const definitionId = spawnInput.agentTarget?.definitionId;
  // Read the selected Agent before the batch so a shared default is observed only once.
  // Earlier Profile defaults retain their refusal precedence over the Agent lookup.
  let agentReadFailure: { error: unknown } | undefined;
  if (definitionId && !refusal) {
    try {
      const definition = await input.readAgentDefinition(definitionId);
      if (!definition || definition.id !== definitionId) {
        refusal = refuseAgent(definitionId);
      } else {
        const split = splitStartAgentSecretsV1(definition);
        for (const [name, value] of split.secrets) {
          if (value.t !== 'savedSecret') { agentSecrets.set(name, value); continue; }
          const existingRef = readSelectedRef(name);
          if (existingRef) {
            if (existingRef !== value.secretId) { refusal = refuseSavedSecret(name, 'conflict'); break; }
            continue;
          }
          refusal = selectDefault(name, value.secretId);
          if (refusal) break;
        }
        agent = split.agent;
      }
    } catch (error) {
      agentReadFailure = { error };
    }
  }

  let provider: RestrictedSessionStartValuesV1['provider'];
  const model = spawnInput.modelSelection?.ref;
  const connectionId = spawnInput.modelSelection && readSessionModelSelectionProviderConnectionId(spawnInput.modelSelection);
  if (model && connectionId && !refusal && input.selectProviderConnection) {
    const selection = await input.selectProviderConnection(connectionId);
    if (!selection.ok) return refuse(selection.error.code, selection.error.code, selection.error);
    const selected = selection.selectedProviderConnection;
    // The Machine can't ask this person's Account which models it offered, so the picked one travels with it.
    const saved = selected.catalog.manualModelsByConnectionId[connectionId] ?? [];
    provider = { ...selected, catalog: { ...selected.catalog, manualModelsByConnectionId: {
      [connectionId]: saved.some(row => row.id === model.modelId) ? saved : [...saved, { id: model.modelId, addedAt: 0 }] } } };
    // Its key goes only where this person enabled it. Elsewhere the Machine refuses the start and says so.
    for (const { name, ref } of listRestrictedStartProviderSessionGrantsV1(provider)) {
      refusal ??= selectDefault(name, ref);
    }
  }

  // A reviewed selection supplies the revision wherever the same resource is used.
  const reviewedRevisions = new Map<string, number>();
  for (const binding of Object.values(bindings)) {
    if (!reviewedRevisions.has(binding.ref)) reviewedRevisions.set(binding.ref, binding.revision!);
  }
  const unresolved = new Set<string>();
  for (const { ref, resourceId } of defaults.values()) {
    if (!reviewedRevisions.has(ref)) unresolved.add(resourceId);
  }
  const revisions = unresolved.size > 0 ? await input.readSavedSecretRevisions([...unresolved]) : null;
  for (const [name, { ref, resourceId }] of defaults) {
    const revision = reviewedRevisions.get(ref) ?? revisions?.get(resourceId);
    if (revision === undefined) return refuseSavedSecret(name, 'unavailable');
    if (revision === 'linked_to_vault') return refuseSavedSecret(name, revision);
    bindings[name] = { ref, revision };
  }
  if (refusal) return refusal;
  if (agentReadFailure) throw agentReadFailure.error;

  const secretEnvironment = readPresetStartLiterals(profileSecrets, spawnInput, name => readSelectedRef(name) !== undefined);
  const agentValues = await readStartAgentSecretsV1(agentSecrets, input.readSavedSecretValues);
  if (!agentValues.ok) return refuseSavedSecret(agentValues.name, agentValues.reason);
  Object.assign(secretEnvironment, agentValues.environment);
  const secretEnvironmentNames = Object.keys(secretEnvironment);

  // A picked Provider or Team model is the Agent's sign-in. A Team's default needs this person's own pick, so it stays behind.
  const defaultAccounts = spawnInput.agentTarget && spawnInput.connectedServices === undefined && !connectionId
    && !spawnInput.teamCredentialBindings?.some(({ slot }) => slot.kind === 'provider_model')
    ? Object.entries((await input.readAgentSignInDefault(spawnInput.agentTarget, readSessionStartSourceV1(spawnInput)))?.bindingsByServiceId ?? {}).filter(([, binding]) => binding.source === 'connected')
    : [];
  let connectedServices: ConnectedServiceBindingsV2 | undefined = defaultAccounts.length > 0
    ? { v: 2, bindingsByServiceId: Object.fromEntries(defaultAccounts) } : undefined;
  for (const [serviceId, binding] of Object.entries((connectedServices ?? spawnInput.connectedServices)?.bindingsByServiceId ?? {})) {
    if (binding.source !== 'connected' || binding.selection !== 'group') continue;
    const service = parseQualifiedPluginContributionKey(serviceId);
    const profileId = service && await input.readPoolAccount({ service: { pluginId: service.pluginId, localId: service.localId }, groupId: binding.groupId });
    if (!profileId) return refuse('connected_account_not_lendable', 'The selected Pool has no account to use now.', { serviceId });
    connectedServices = { v: 2, bindingsByServiceId: { ...(connectedServices ?? spawnInput.connectedServices!).bindingsByServiceId,
      [serviceId]: { source: 'connected', selection: 'profile', profileId } } };
  }

  let connectedAccountModel: RestrictedSessionStartValuesV1['connectedAccountModel'];
  if (model && 'source' in model && model.source === 'connected_account') {
    const listed = await input.readConnectedAccountModels?.(model, connectedServices ?? spawnInput.connectedServices ?? undefined);
    if (listed?.status === 'error') return refuse(listed.error.code, listed.error.code, listed.error);
    for (const { connectedAccountTarget: source, rows } of listed?.groups ?? []) {
      const offered = rows.find(({ ref }) => 'source' in ref && areConnectedAccountSessionModelRefsEqual(ref, model));
      const credentialKind = offered && source?.kind === 'account' ? await input.readConnectedAccountKind?.(source.account) : undefined;
      if (offered && credentialKind !== undefined) connectedAccountModel = { descriptor: offered.descriptor, ...(credentialKind ? { credentialKind } : {}) };
    }
    if (!connectedAccountModel) return refuse('provider_catalog_unavailable', 'The models of this account are unavailable.', { modelId: model.modelId });
  }

  const { selected, incomplete: skillsIncomplete } = await selectStartSkills(input);
  const skills = await Promise.all(selected.map(async ({ skillId, ...origin }) => {
    const builtIn = FIRST_PARTY_SKILLS_V1.find(skill => skill.skillId === skillId);
    if (builtIn) return { skillId, name: builtIn.name, ...origin };
    try {
      const stored = isPluginSkillIdV1(skillId) ? null : await input.readSkillArtifact(skillId);
      return { skillId, name: skillId, ...(stored ? projectStartSkill(skillId, stored) : {}), ...origin };
    } catch {
      // As on the person's own Machine, a Skill that can't be read doesn't stop the Session, which names it.
      return { skillId, name: skillId, ...origin };
    }
  }));
  // Without it the Session starts all the same, and Git asks for a name at the first commit.
  const gitIdentity = await input.readGitIdentity().catch(() => null);
  let startProject: StartProjectV1 | undefined;
  let projectFolder: StartProjectV1['rows']['workspaceRefs'][number] | undefined;
  if (spawnInput.directory?.kind === 'path') {
    let prepared: PreparedStartProjectV1;
    try {
      prepared = await input.readStartProject(spawnInput.directory.path);
    } catch (error) {
      const unopened = error instanceof Error && 'code' in error && error.code === PROJECT_SETUP_REVIEW_UNAVAILABLE_V1;
      return refuse(unopened ? PROJECT_SETUP_REVIEW_UNAVAILABLE_V1 : 'project_account_rows_unavailable',
        "Your Project in this folder can't be read now, so the Session wasn't started.", {});
    }
    // What this start selects for a variable goes before the Project's own secret.
    const undelivered = prepared.missingSecrets.find(({ name }) => readSelectedRef(name) === undefined
      && !Object.hasOwn(secretEnvironment, name) && !Object.hasOwn(spawnInput.environmentVariables ?? {}, name));
    if (undelivered) return refuseSavedSecret(undelivered.name, undelivered.reason);
    if (prepared.project.rows.workspaceRefs.length > 0) startProject = prepared.project;
    projectFolder = prepared.project.rows.workspaceRefs[0];
  }
  let prompts: RestrictedStartPromptsV1 | undefined;
  try {
    prompts = await prepareRestrictedStartPromptsV1({ readAccountPrompts: input.readAccountPrompts, readProjectPrompts: input.readProjectPrompts,
      renderPrompts: input.renderPrompts, promptStack: spawnInput.promptStack, memoryEnabled: spawnInput.memoryEnabled,
      ...(projectFolder ? { projectFolder: { machineId: resolveWorkspaceSyncExecutionMachineIdV1(projectFolder), path: projectFolder.rootPath } } : {}) });
  } catch (error) {
    if (!(error instanceof PromptStackPreparationError)) throw error;
    return refuse(error.code, "One of your prompts can't be read now, so the Session wasn't started.", { reason: error.reason });
  }
  const tools = input.toolServers && await prepareRestrictedStartToolServersV1(input.toolServers, { selection: spawnInput.capabilitySelection ?? {},
    directory: spawnInput.directory?.kind === 'path' ? spawnInput.directory.path : null, projectKey: projectFolder?.projectKey ?? null,
    selectedSecrets: Object.values(bindings), readSavedSecretRevisions: input.readSavedSecretRevisions, readSavedSecretValues: input.readSavedSecretValues });
  Object.assign(bindings, tools?.secrets);
  const startSkills = skills.flatMap(item => 'skill' in item && item.skill ? [item.skill] : []);

  return { ok: true,
    ...(startSkills.length > 0 ? { startSkills } : {}),
    ...(startProject ? { startProject } : {}),
    ...(connectedServices ? { connectedServices } : {}),
    ...(secretEnvironmentNames.length > 0 ? { secretEnvironment } : {}),
    ...(agent || launchProfile || approvalProfile || provider || connectedAccountModel || secretEnvironmentNames.length > 0 || skills.length > 0 || skillsIncomplete || prompts || gitIdentity || startProject || tools ? { startValues: RestrictedSessionStartValuesV1Schema.parse({
      ...(agent ? { agent } : {}), ...(launchProfile ? { launchProfile } : {}), ...(provider ? { provider } : {}),
      ...(approvalProfile ? { approvalProfile } : {}),
      ...(connectedAccountModel ? { connectedAccountModel } : {}),
      ...(secretEnvironmentNames.length > 0 ? { secretEnvironmentNames } : {}),
      ...(tools ? { mcp: tools.mcp } : {}),
      ...(prompts ? { prompts } : {}),
      ...(gitIdentity ? { gitIdentity } : {}),
      ...(startProject ? { project: true } : {}),
      ...(skills.length > 0 ? { skills: skills.map(({ skillId, name, rule, ...item }) => ({ skillId, name, ...('digest' in item ? { digest: item.digest } : {}), ...(rule ? { rule } : {}) })) } : {}),
      ...(skillsIncomplete ? { skillsIncomplete } : {}) }) } : {}),
    ...(Object.keys(bindings).length > 0 ? { secretReferenceOverlay: { v: 1, bindings } } : {}) };
}
