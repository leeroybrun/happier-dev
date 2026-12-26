import { ActionIdSchema, WORKFLOW_STEP_ACTION_IDS_V1, type ActionId } from '../actions/actionIds.js';
import { ActionsSettingsV1Schema, selectActionsSettingsV1, type ActionsSettingsV1 } from '../actions/actionSettings.js';
import { parseSavedSecretRefV1 } from '../account/settings/savedSecretReferenceV1.js';
import type { AcpCatalogDefinitionV1 } from '../acp/catalog/catalogSchemasV1.js';
import type { AutomationArmingGrantV1 } from '../automations/automationApiV3.js';
import { QualifiedConnectedAccountRefSchema, sameQualifiedConnectedAccountRef, type QualifiedConnectedAccountRef } from '../connect/qualifiedConnectedAccountPersistence.js';
import { sameStrictJsonValue } from '../json/strictJsonValue.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { asProtocolZod } from '../plugins/actions/internalProtocolZodAdapter.js';
import { ProviderConnectionIdSchema } from '../providers/ids.js';
import { listValueRefSecretIdsV1 } from '../valueRefs/valueRefV1.js';
import { z } from '../zodRuntimePolicy.js';
import { WorkflowDefinitionMetadataV1Schema, WorkflowDefinitionSavedByV1Schema } from './workflowDefinitionV1.js';
import { parseWorkflowDefinitionRefV1, WorkflowDefinitionRefV1StringSchema } from './workflowDefinitionRefV1.js';
import { collectWorkflowLeavesV1 } from './workflowDestinationsV1.js';
import { WorkflowArtifactRevisionV1Schema } from './workflowIdsV1.js';
import { WorkflowDefinitionV1Schema } from './workflowV1.js';
import { isWorkflowVersionOfOwnerV1 } from './workflowVersionOwnerV1.js';
import type { WorkflowTriggerSetV1, WorkflowTriggerUpdateRequestV1 } from './triggers/workflowTriggerActionsV1.js';

/** Present exactly for a Workflow somebody saved: which version this is and who saved it. */
const savedVersionFields = () => ({
  revision: z.optional(WorkflowArtifactRevisionV1Schema),
  savedBy: z.optional(z.nullable(WorkflowDefinitionSavedByV1Schema)),
});

/**
 * The Workflow a trigger starts and every Workflow inside it, as the person's device opened them when it saved the trigger.
 * The computer that starts the Run can't open the person's Library, so it runs exactly these versions and no other.
 */
export const ArmedWorkflowCopyV1Schema = lazyZodSchema(() => z.strictObject({
  /** The Workflow the trigger names. Absent when the trigger holds its own steps. */
  target: z.optional(z.strictObject({
    ref: WorkflowDefinitionRefV1StringSchema,
    definition: WorkflowDefinitionV1Schema,
    metadata: z.optional(WorkflowDefinitionMetadataV1Schema),
    ...savedVersionFields(),
    /** Version of a Workflow that comes with Happier or a plugin. */
    version: z.optional(z.union([z.string(), z.number()])),
  }).check(z.refine(target => parseWorkflowDefinitionRefV1(target.ref)?.kind === 'artifact'
    ? target.revision !== undefined && target.metadata !== undefined : target.version !== undefined))),
  children: z.record(WorkflowDefinitionRefV1StringSchema, z.strictObject({
    definition: WorkflowDefinitionV1Schema, ...savedVersionFields(),
  })),
}));
export type ArmedWorkflowCopyV1 = z.infer<typeof ArmedWorkflowCopyV1Schema>;

/** Who can open a sealed start. */
const ArmedWorkflowHolderV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('computer'), accountId: z.string().check(z.minLength(1)),
    machineId: z.string().check(z.minLength(1)), installationId: z.string().check(z.minLength(1)),
    /** The key the person's own save sealed to. Only that key gets a newer copy without them. An arm has none: its grant names its computer. */
    installationXWingPublicKey: z.optional(z.string().check(z.minLength(1))) }),
  z.strictObject({ kind: z.literal('home') }),
  z.strictObject({ kind: z.literal('broker'), brokerId: z.string().check(z.minLength(1)) }),
]));
export type ArmedWorkflowHolderV1 = z.infer<typeof ArmedWorkflowHolderV1Schema>;

const ArmedWorkflowFailingStepV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.enum(['step', 'wait', 'action', 'workflow', 'code', 'finish']), actionId: z.optional(z.string().check(z.minLength(1))), name: z.optional(z.string().check(z.minLength(1))),
  roleUnavailable: z.optional(z.literal(true)),
}));
export type ArmedWorkflowFailingStepV1 = z.infer<typeof ArmedWorkflowFailingStepV1Schema>;

/** Which version of one of the person's own Agents, and of the saved keys it names, a copy was made from. `null`: the person has no such Agent or key. */
const KeptOwnAgentVersionV1Schema = lazyZodSchema(() => z.strictObject({
  definitionId: z.string().check(z.minLength(1)), updatedAt: z.nullable(z.number()),
  secrets: z.array(z.strictObject({ resourceId: z.string().check(z.minLength(1)), revision: z.nullable(z.number()) })),
}));
export type KeptOwnAgentVersionV1 = z.infer<typeof KeptOwnAgentVersionV1Schema>;

/**
 * Which saved versions a sealed start holds and who can open it. It stays in the trigger's own encrypted content, so a
 * later save compares with what the person confirmed and not with what the Home says about it.
 */
export const ArmedWorkflowVersionsV1Schema = lazyZodSchema(() => z.strictObject({
  bodyVersions: z.record(WorkflowDefinitionRefV1StringSchema, z.number().check(z.int(), z.nonnegative())),
  holder: z.optional(ArmedWorkflowHolderV1Schema),
  /** Which version of each AI account the copy on another person's computer holds, as `readKeptAccountVersionV1` says. */
  accounts: z.optional(z.array(z.strictObject({
    account: asProtocolZod(QualifiedConnectedAccountRefSchema), credentialRevision: z.nullable(z.string()),
  }))),
  /** The same for the person's own Agents in it. */
  ownAgents: z.optional(z.array(KeptOwnAgentVersionV1Schema)),
  /** Digest of the Roles the person's device selected and sealed for this start. */
  rolesDigest: z.optional(z.string()),
  /** Steps that will fail on that computer, as the person's device saw it at the save. A step without a name shows its kind or Action. */
  failingSteps: z.optional(z.array(ArmedWorkflowFailingStepV1Schema)),
  /**
   * Which version of each Provider connection its steps name the start holds, as `readRunProviderVersionsV1` says. A
   * device of the person's renews it when that connection was changed, turned off or deleted since.
   */
  providerConnections: z.optional(z.array(z.strictObject({ connectionId: ProviderConnectionIdSchema, version: z.nullable(z.string()) }))),
  /** The person's Off and Ask choices for what this Workflow does. A device of theirs renews the start when they chose differently since. */
  actionChoices: z.optional(ActionsSettingsV1Schema),
}));
export type ArmedWorkflowVersionsV1 = z.infer<typeof ArmedWorkflowVersionsV1Schema>;

export function readArmedWorkflowHolderV1(grant: AutomationArmingGrantV1): ArmedWorkflowHolderV1 | undefined {
  if (grant.issuerMode === 'private_provision_broker') return { kind: 'broker', brokerId: grant.brokerArm.brokerId };
  if (grant.issuerMode === 'hosted_escrow') return { kind: 'home' };
  const delegate = grant.armingDelegation?.delegate;
  return delegate?.kind === 'teamController'
    ? { kind: 'computer', accountId: delegate.accountId, machineId: delegate.machineId, installationId: delegate.installationId } : undefined;
}

type WorkflowSteps = Iterable<Parameters<typeof collectWorkflowLeavesV1>[0]>;

/** Every built-in Action these definitions have as an Action step. */
export function listWorkflowActionIdsV1(definitions: WorkflowSteps): ActionId[] {
  return [...new Set([...definitions].flatMap(definition => collectWorkflowLeavesV1(definition))
    .flatMap(leaf => leaf.kind === 'action' ? ActionIdSchema.safeParse(leaf.actionId).data ?? [] : []))].sort();
}

/**
 * The person's Off and Ask choices for everything these definitions do, also what their Agent and Code steps work through. Only
 * for telling whether a saved start is older: the start itself holds every choice.
 */
export function selectWorkflowActionChoicesV1(settings: ActionsSettingsV1, definitions: WorkflowSteps): ActionsSettingsV1 {
  const steps = [...definitions];
  return selectActionsSettingsV1(settings, [...listWorkflowActionIdsV1(steps), ...steps.flatMap(definition => collectWorkflowLeavesV1(definition))
    .flatMap(({ kind }) => kind === 'step' || kind === 'code' ? WORKFLOW_STEP_ACTION_IDS_V1[kind] : [])]);
}

/** Automatic renewal keeps the approved Roles. An unreadable Role digest is null, and no Roles is undefined. */
export function mayRenewArmedWorkflowV1(copy: ArmedWorkflowCopyV1, held: ArmedWorkflowVersionsV1 | undefined,
  ownerAccountId: string, rolesDigest: string | null | undefined): boolean {
  if (rolesDigest === null || rolesDigest !== held?.rolesDigest) return false;
  // Only versions the owner or their own Agent saved go along, and never an older one than the start holds.
  const saved = listArmedSavedWorkflowsV1(copy);
  return isWorkflowVersionOfOwnerV1(saved.map(({ savedBy }) => savedBy), ownerAccountId)
    && saved.every(({ ref, bodyVersion }) => bodyVersion >= (held?.bodyVersions[ref] ?? 0));
}

/** The version of an AI account beside a kept copy. `null`: the person has no such account. An account from before versions has one name for all. */
export function readKeptAccountVersionV1(account: Readonly<{ credentialRevision: string | null }> | null | undefined): string | null {
  return account ? account.credentialRevision ?? 'unversioned' : null;
}

/** This person's own Agents and saved keys as they are now. A key without a revision here no longer exists for them. */
export type OwnAgentVersionSourceV1 = Readonly<{
  definitions: readonly AcpCatalogDefinitionV1[];
  secretRevisions: ReadonlyMap<string, number>;
}>;

/** From the lists a device of this person shows: their own Agents and their saved keys. */
export function createOwnAgentVersionSourceV1(definitions: readonly AcpCatalogDefinitionV1[],
  secrets: readonly Readonly<{ ref?: string; revision?: number | null }>[]): OwnAgentVersionSourceV1 {
  return { definitions, secretRevisions: new Map(secrets.flatMap(({ ref, revision }) => {
    const parsed = ref && typeof revision === 'number' ? parseSavedSecretRefV1(ref) : null;
    return parsed?.kind === 'shared_resource' && typeof revision === 'number' ? [[parsed.resourceId, revision] as const] : [];
  })) };
}

export function readKeptOwnAgentVersionV1(definitionId: string, { definitions, secretRevisions }: OwnAgentVersionSourceV1): KeptOwnAgentVersionV1 {
  const definition = definitions.find(({ id }) => id === definitionId);
  return { definitionId, updatedAt: definition?.updatedAt ?? null,
    secrets: definition ? listOwnAgentSecretIdsV1(definition).map(resourceId => ({ resourceId, revision: secretRevisions.get(resourceId) ?? null })) : [] };
}

/** The saved keys an own Agent names. */
export function listOwnAgentSecretIdsV1({ env }: Pick<AcpCatalogDefinitionV1, 'env'>): string[] {
  return [...new Set(Object.values(env).flatMap(listValueRefSecretIdsV1).flatMap(ref => {
    const parsed = parseSavedSecretRefV1(ref);
    return parsed.kind === 'shared_resource' ? [parsed.resourceId] : [];
  }))].sort();
}

/**
 * Whether the copy another person's computer keeps holds an AI account or own Agent as it no longer is. `null`: there is no
 * such copy. Own Agents count only once this device has read them.
 */
export function readKeptAccountsStateV1(set: Readonly<{ enabled: boolean; arming?: unknown;
  context?: Readonly<{ armedWorkflow?: ArmedWorkflowVersionsV1 }> | undefined; placements?: readonly Readonly<{ machineId: string }>[] }>,
accounts: readonly Readonly<{ ref: QualifiedConnectedAccountRef; credentialRevision: string | null }>[],
own?: OwnAgentVersionSourceV1 | null): 'current' | 'outdated' | null {
  const { holder, accounts: held = [], ownAgents = [] } = set.context?.armedWorkflow ?? {};
  if (!set.enabled || set.arming || holder?.kind !== 'computer' || !set.placements?.some(({ machineId }) => machineId === holder.machineId)) return null;
  return held.every(({ account, credentialRevision }) =>
    readKeptAccountVersionV1(accounts.find(({ ref }) => sameQualifiedConnectedAccountRef(ref, account))) === credentialRevision)
    && (!own || ownAgents.every(agent => sameStrictJsonValue(agent, readKeptOwnAgentVersionV1(agent.definitionId, own)))) ? 'current' : 'outdated';
}

/**
 * Whether a schedule on another person's computer may be saved again by itself, as its Home says it. `again`: that computer
 * lost the sign-in while access was Restricted, and access is Full again. `never`: it has none the person still wants there,
 * so a newer AI account, Agent or Workflow brings none either.
 */
export function readHeldStartRenewalV1(set: Readonly<{ enabled: boolean; scheduleHolds?: readonly Readonly<{ reason: string }>[] }>): 'again' | 'never' | null {
  const reason = set.enabled ? set.scheduleHolds?.find(hold => hold.reason !== 'open_occurrence')?.reason : undefined;
  return reason === undefined ? null : reason === 'sign_in_ended' ? 'again' : 'never';
}

/** Save the same trigger with the material the Account can open now. */
export function createWorkflowTriggerRenewalRequestV1(
  { automationId, revision, enabled, arming }: Pick<WorkflowTriggerSetV1, 'automationId' | 'revision' | 'enabled' | 'arming'>,
): WorkflowTriggerUpdateRequestV1 {
  return { automationId, expectedRevision: revision, ...(arming ? { armingCustody: arming.kind, patch: {} } : { patch: { enabled } }) };
}

/** Every saved Workflow in a copy, with who saved it. One from the library without its version was saved by nobody known. */
export function listArmedSavedWorkflowsV1(copy: ArmedWorkflowCopyV1) {
  return [...(copy.target ? [[copy.target.ref, copy.target] as const] : []), ...Object.entries(copy.children)]
    .flatMap(([ref, { revision, savedBy }]) => revision || parseWorkflowDefinitionRefV1(ref)?.kind === 'artifact'
      ? [{ ref, bodyVersion: revision?.bodyVersion ?? 0, savedBy: revision && savedBy ? savedBy : null }] : []);
}
