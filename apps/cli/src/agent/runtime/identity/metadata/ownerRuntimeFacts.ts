import { z } from 'zod/mini';

import { SessionOwnerModeCatalogV2Schema } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { applySessionRuntimeModes } from '@/agent/runtime/controls/sessionRuntimeModesPublisher';
import { applySessionControlsMetadata } from '@/agent/runtime/controls/publishSessionControlsMetadataBestEffort';
import { SessionOwnerMetadataV1Schema } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { SessionCapabilityAgentFactsV1Schema } from '@happier-dev/protocol/reach/capabilityApplyTimingV1';
import { SessionActiveModelSelectionSchema } from '@happier-dev/protocol/providers/selection/v2';
import { SessionProviderBindingMetadataV1Schema } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import {
  SessionWorkStateItemKindV1Schema,
  SessionWorkStateItemV1Schema,
  SessionWorkStateTruncationV1Schema,
} from '@happier-dev/protocol/sessions/work/state/sessionWorkStateV1';
import {
  buildSessionRollbackRangesV1,
  readSessionRollbackRangesV1FromMetadata,
  SessionRollbackRangeV1Schema,
  type SessionRollbackRangeV1,
} from '@happier-dev/protocol/sessions/metadata/sessionRollbackRangesV1';
import { SessionLifecycleStateReasonSchema } from '@happier-dev/protocol/sessions/control/sessionLifecycleStateReason';
import { ProviderBoundModelRefSchema } from '@happier-dev/protocol/providers/selection/v1';
import { SessionModelRefSchema } from '@happier-dev/protocol/providers/selection/v2';
import {
  applyPermissionModeIntentSessionMetadata,
  applyProviderSessionIdSessionMetadata,
  createModelIntentMetadataCasCandidate,
  createModelIntentV2MetadataCasCandidate,
} from '@happier-dev/agents/session/state/metadataWriters';

import { readModelIntentUpdatedAtFromMetadata } from '@happier-dev/agents/session/state/metadataReaders';
import { SessionTerminalMetadataSchema } from '@happier-dev/protocol/sessions/metadata/terminalMetadata';
import { NonBlankOpaqueIdentifierSchema } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { getAgentResumeConfig } from '@happier-dev/agents/manifest';
import { PERMISSION_INTENTS } from '@happier-dev/agents/types';
import { parsePermissionIntentAlias } from '@happier-dev/agents/permissions';
import { resolveAgentIdFromSessionMetadata } from '@happier-dev/agents/runtime/identity/resolveAgentIdFromSessionMetadata';

import { SESSION_USAGE_LIMIT_RECOVERY_METADATA_KEY, SessionStateUsageLimitRecoveryValueSchema,
  readSessionUsageLimitRecoveryFromMetadata } from '@happier-dev/protocol/sessions/state/valueSchemas/usageLimitRecovery';
import { SessionRoleConfigurationV1Schema, writeSessionRoleConfigurationV1ToMetadata } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';
import { applySessionRoleEditToMetadata, SessionRoleEditSchema } from '@happier-dev/protocol/prompts/roles/sessionRoleEditV1';
import { TurnIdSchema } from '@happier-dev/protocol/sessions/idsV1';
import { SessionApprovalProfilePolicyV1Schema } from '@happier-dev/protocol/actions/approvalProfileActionRowV1';
import { RequesterActionChoicesV1Schema } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import type { ApiSessionClient } from '@/api/session/sessionClient';
import type { RawSessionRecord } from '@/session/transport/http/sessionsHttp';
import { mergeUsageLimitRecoveryFieldIntoMetadata } from '@/session/usageLimitRecoveryControls/mergeUsageLimitRecoveryFieldIntoMetadata';
import { isPendingUsageLimitRecoveryStatus } from '@/session/usageLimitRecoveryControls/mergeUsageLimitRecoveryIntent';
import { matchesCurrentBinding } from '@/session/usageLimitRecoveryControls/usageLimitRecoverySelectedAuth';
import { clearTerminalControlServiceabilityProjection } from '@/daemon/startup/terminalControlServiceabilityProjection';
import { TERMINAL_MODES } from '@/terminal/runtime/terminalConfig';
import type { Metadata } from '@/api/types';
import { asHostProtocolZod } from '@/plugins/runtime/protocolComposableZodAdapter';
import {
  applySessionWorkStateSourcePublication,
  type SessionWorkStateSourcePublication,
} from '@/agent/runtime/registry/engineRegistry/nativeAgentSessionWorkStateMerge';
import { applyCapabilitySelectionApply, CapabilitySelectionApplyFactSchema } from '@/agent/runtime/capabilitySelectionApply';
import { SESSION_AGENT_ACTIVITY_HEADLINE_METADATA_KEY } from '@happier-dev/protocol/sessions/work/agentActivity/agentActivityHeadlineV1';
import {
  SessionActivityHeadlineBundleV1Schema,
  type SessionActivityHeadlineBundleV1,
} from '@happier-dev/protocol/sessions/work/sessionActivityHeadlineBundleV1';

const runtime = SessionOwnerMetadataV1Schema.shape.runtime._zod.def.innerType.shape;
export const SessionOwnerRuntimeFactsSchema = z.strictObject({
  /** The same facts an owner-capable runner writes through applyActiveModelFacts. */
  activeModel: z.optional(z.strictObject({
    modelId: z.string().check(z.minLength(1)),
    activeSelectionV1: z.nullable(asHostProtocolZod(SessionActiveModelSelectionSchema)),
    sessionBindingMetadata: z.nullable(asHostProtocolZod(SessionProviderBindingMetadataV1Schema)),
  })),
  /** Native observations are merged against the retained owner catalog at the writer. */
  nativeModes: z.optional(z.strictObject({
    agentId: asHostProtocolZod(SessionOwnerModeCatalogV2Schema.shape.agentId),
    modes: z.nullable(asHostProtocolZod(SessionOwnerModeCatalogV2Schema.shape.availableModes)),
    currentModeId: z.optional(asHostProtocolZod(SessionOwnerModeCatalogV2Schema.shape.currentModeId)),
    observedAt: z.optional(asHostProtocolZod(SessionOwnerModeCatalogV2Schema.shape.updatedAt)),
  })),
  capabilitySelection: z.optional(asHostProtocolZod(SessionCapabilityAgentFactsV1Schema)),
  agentRuntimeCapabilitiesV1: z.optional(z.nullable(asHostProtocolZod(runtime.agentRuntimeCapabilitiesV1._zod.def.innerType))),
  agentRuntimeFacetsV1: z.optional(z.nullable(asHostProtocolZod(runtime.agentRuntimeFacetsV1._zod.def.innerType))),
  /** Native catalogs stay in the private owner layer; the daemon seals protected-runner observations. */
  catalog: z.optional(z.strictObject({
    slashCommands: z.optional(asHostProtocolZod(runtime.slashCommands)),
    slashCommandDetails: z.optional(asHostProtocolZod(runtime.slashCommandDetails)),
    sessionConfigOptionsV1: z.optional(asHostProtocolZod(runtime.sessionConfigOptionsV1)),
  })),
  /** The terminal host this runner bound; written at the first message, after Open. */
  terminal: z.optional(asHostProtocolZod(runtime.terminal._zod.def.innerType)),
  /** One work-state source's normalized publication (goals, todos, tasks); the daemon merges it. */
  workState: z.optional(z.strictObject({
    sourceKey: z.string().check(z.minLength(1)),
    sourceFamily: z.string().check(z.minLength(1)),
    itemKinds: z.readonly(z.array(asHostProtocolZod(SessionWorkStateItemKindV1Schema)).check(z.minLength(1))),
    agentId: z.string().check(z.minLength(1)),
    observedAtMs: z.number().check(z.int(), z.nonnegative()),
    items: z.readonly(z.array(asHostProtocolZod(SessionWorkStateItemV1Schema))),
    primaryItemId: z.nullable(z.string().check(z.minLength(1))),
    truncation: z.optional(asHostProtocolZod(SessionWorkStateTruncationV1Schema)),
    transcriptSeq: z.optional(z.number().check(z.int(), z.nonnegative())),
  })),
  /** The wait this runner's limit started, or the new turn that ends one; the daemon keeps the wait. */
  usageLimitRecovery: z.optional(z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('set'), value: asHostProtocolZod(SessionStateUsageLimitRecoveryValueSchema) }),
    z.strictObject({
      kind: z.literal('supersede'),
      turnId: asHostProtocolZod(TurnIdSchema),
      observedAt: z.number().check(z.int(), z.nonnegative()),
    }),
  ])),
  /** The Agent's compact activity headlines; both keys are replaced together. */
  activityHeadline: z.optional(asHostProtocolZod(SessionActivityHeadlineBundleV1Schema)),
  /** Ranges a conversation rollback just removed; the daemon appends them. */
  rollbackRanges: z.optional(z.strictObject({
    ranges: z.array(asHostProtocolZod(SessionRollbackRangeV1Schema)).check(z.minLength(1)),
  })),
  /** One capability-selection marker write; the daemon runs its compare against the current owner layer. */
  capabilitySelectionApply: z.optional(CapabilitySelectionApplyFactSchema),
  /** The runner's clean exit; the daemon writes it only while this runner is still the Session's current one. */
  lifecycleExit: z.optional(z.strictObject({
    stoppedAt: z.number().check(z.int(), z.nonnegative()),
    reason: z.optional(asHostProtocolZod(SessionLifecycleStateReasonSchema)),
  })),
  /** A terminal attachment this runner retired; a newer attachment in the metadata wins. */
  terminalRetirement: z.optional(z.strictObject({
    attachmentId: z.string().check(z.minLength(1), z.maxLength(2_000)),
    retiredAt: z.number().check(z.int(), z.nonnegative()),
    terminalMode: z.enum(TERMINAL_MODES),
  })),
  /** The Agent's new native Session id (for example after /clear); the writer derives its key from the Session's Agent. */
  nativeResumeIdentity: z.optional(z.strictObject({
    providerSessionId: asHostProtocolZod(NonBlankOpaqueIdentifierSchema),
  })),
  /** The person's permission-mode choice, as the runner received it. */
  permissionModeIntent: z.optional(z.strictObject({
    permissionMode: z.enum(PERMISSION_INTENTS),
    updatedAt: asHostProtocolZod(runtime.permissionModeUpdatedAt._zod.def.innerType),
  })),
  /** A changed Role of the Session: one edit, or the configuration a lead copied to it. */
  sessionRoles: z.optional(z.union([
    z.strictObject({ edit: asHostProtocolZod(SessionRoleEditSchema) }),
    z.strictObject({ configuration: asHostProtocolZod(SessionRoleConfigurationV1Schema) }),
  ])),
  /** A model-intent write's input; its compare-and-set runs where the owner metadata is read. */
  modelIntent: z.optional(z.strictObject({
    selection: asHostProtocolZod(SessionModelRefSchema),
    expected: z.optional(z.strictObject({
      selection: asHostProtocolZod(ProviderBoundModelRefSchema),
      updatedAt: z.number().check(z.nonnegative()),
    })),
    requiredBefore: z.optional(asHostProtocolZod(ProviderBoundModelRefSchema)),
    /** One past this runner's last accepted intent, so its own writes stay ordered. */
    notBefore: z.number().check(z.int(), z.nonnegative()),
  })),
  /** The Off and Ask choices the person's own App or terminal sent; the daemon keeps them for all their Sessions here. */
  actionChoices: z.optional(asHostProtocolZod(RequesterActionChoicesV1Schema)),
  approvalProfile: z.optional(z.nullable(asHostProtocolZod(SessionApprovalProfilePolicyV1Schema))),
});

/** The work state is the merge input itself, so a runner hands over its readonly publication unchanged. */
export type SessionOwnerRuntimeFacts = Omit<z.infer<typeof SessionOwnerRuntimeFactsSchema>, 'workState'>
  & Readonly<{ workState?: SessionWorkStateSourcePublication | undefined }>;
/** What the daemon reports back: only whether a model intent was accepted, and its order. */
export type SessionOwnerRuntimeFactsReceipt = Readonly<{ modelIntent?: Readonly<{ accepted: boolean; updatedAt: number | null }> }>;
export type PublishSessionOwnerRuntimeFacts = (facts: SessionOwnerRuntimeFacts) => Promise<SessionOwnerRuntimeFactsReceipt | void>;

type ModelMutationScope = NonNullable<Parameters<typeof createModelIntentMetadataCasCandidate>[0]['ownerScope']>;

/**
 * The one model-intent compare-and-set, built from the runner's input by the runner when it holds
 * the owner key and by its daemon otherwise; the scope is the writer's own Account and Session.
 */
export function createSessionModelIntentCandidate(
  input: NonNullable<SessionOwnerRuntimeFacts['modelIntent']>,
  ownerScope: ModelMutationScope | undefined,
) {
  const nowMs = () => Math.max(Date.now(), input.notBefore);
  const { selection, expected, requiredBefore } = input;
  const candidate = 'source' in selection
    ? createModelIntentV2MetadataCasCandidate({ selection: { v: 2, updatedAt: 0, ref: selection }, nowMs })
    : createModelIntentMetadataCasCandidate({
      selection,
      nowMs,
      ...(ownerScope ? { ownerScope } : {}),
      ...(requiredBefore ? { captureBefore: true, requiredBefore } : {}),
    });
  if (!expected) return candidate;
  // Each accepted choice has its own later time, so the time alone names the choice this write may
  // replace, whichever of the two saved forms (personal or account-bound) either choice has.
  let current = false;
  return Object.freeze({
    update<TMetadata extends Parameters<typeof candidate.update>[0]>(metadata: TMetadata): TMetadata {
      current = readModelIntentUpdatedAtFromMetadata(metadata) === expected.updatedAt;
      return current ? candidate.update(metadata) : metadata;
    },
    readState: () => current ? candidate.readState() : { accepted: false, updatedAt: null },
  });
}

/** The runner's permission-mode choice as the fact both writers store; null where the local writer stores nothing. */
export function createPermissionModeIntentFact(permissionMode: string, updatedAt: number): SessionOwnerRuntimeFacts['permissionModeIntent'] | null {
  const intent = parsePermissionIntentAlias(permissionMode);
  return intent ? { permissionMode: intent, updatedAt } : null;
}

/** One merge for a clean exit, run by the runner when it holds the owner key and by its daemon otherwise. */
export function applySessionLifecycleExit(metadata: Metadata, exit: NonNullable<SessionOwnerRuntimeFacts['lifecycleExit']>): Metadata {
  return {
    ...metadata,
    lifecycleState: 'stopped',
    lifecycleStateSince: exit.stoppedAt,
    ...(exit.reason ? { lifecycleStateReason: exit.reason } : {}),
  };
}

/** One retirement merge for a terminal attachment, run by the runner or its daemon. */
export function applySessionTerminalRetirement(
  metadata: Metadata,
  retirement: NonNullable<SessionOwnerRuntimeFacts['terminalRetirement']>,
): Metadata {
  const retired = clearTerminalControlServiceabilityProjection({ metadata, retiredAttachmentId: retirement.attachmentId,
    retiredAt: retirement.retiredAt, terminalMode: retirement.terminalMode });
  return retired === metadata ? metadata : { ...metadata, terminal: SessionTerminalMetadataSchema.parse(retired.terminal) };
}

/** Store the Agent's native Session id under the resume key its Agent declares. */
export function applySessionNativeResumeIdentity(
  metadata: Metadata,
  identity: NonNullable<SessionOwnerRuntimeFacts['nativeResumeIdentity']>,
): Metadata {
  const agentId = resolveAgentIdFromSessionMetadata(metadata);
  const metadataKey = agentId ? getAgentResumeConfig(agentId)?.vendorResumeIdField ?? null : null;
  if (!metadataKey) return metadata;
  return applyProviderSessionIdSessionMetadata(metadata, { metadataKey, value: identity.providerSessionId });
}

type PublishedTurn = Pick<RawSessionRecord, 'latestTurnId' | 'latestTurnStatus' | 'latestTurnStatusObservedAt'>;

/** The runner holds no owner key, so the wait it reports is compared with the Session's stored accounts and Home's own turn here. */
function applyUsageLimitRecoveryFact(
  metadata: Metadata,
  fact: NonNullable<SessionOwnerRuntimeFacts['usageLimitRecovery']>,
  publishedTurn: PublishedTurn | undefined,
): Metadata {
  const key = SESSION_USAGE_LIMIT_RECOVERY_METADATA_KEY;
  if (fact.kind === 'set') {
    // A connected account's own recovery keeps that account's wait.
    if (!matchesCurrentBinding(metadata, fact.value.selectedAuth)) return metadata;
    return mergeUsageLimitRecoveryFieldIntoMetadata({ latestMetadata: metadata, candidateMetadata: { [key]: fact.value } }) as Metadata;
  }
  const status = publishedTurn?.latestTurnStatus;
  if (publishedTurn?.latestTurnId !== fact.turnId
    || status !== 'in_progress' && status !== 'completed' && status !== 'cancelled'
    || (publishedTurn.latestTurnStatusObservedAt ?? -1) < fact.observedAt) return metadata;
  const wait = readSessionUsageLimitRecoveryFromMetadata(metadata);
  if (!wait || wait.runtimeAuthRecoveryAttemptId || !isPendingUsageLimitRecoveryStatus(wait.status)
    || wait.armedAtMs >= fact.observedAt) return metadata;
  return mergeUsageLimitRecoveryFieldIntoMetadata({ latestMetadata: metadata, baseMetadata: metadata, mode: 'cancel',
    candidateMetadata: { [key]: { ...wait, status: 'cancelled', nextCheckAtMs: null } } }) as Metadata;
}

/** The owner fact for an Agent's published capabilities, or undefined when they don't fit it. */
export function readRuntimeCapabilitiesFact(
  published: unknown,
  capabilitySelection: SessionOwnerRuntimeFacts['capabilitySelection'],
): SessionOwnerRuntimeFacts['agentRuntimeCapabilitiesV1'] {
  let capabilities = published;
  if (capabilities !== null && typeof capabilities === 'object' && 'providerContinuations' in capabilities) {
    // Only the host uses this one. The strict Session facts would refuse the whole snapshot for it.
    const { providerContinuations: _hostOnly, ...sessionCapabilities } = capabilities;
    capabilities = sessionCapabilities;
  }
  const facts = SessionOwnerRuntimeFactsSchema.shape.agentRuntimeCapabilitiesV1.safeParse(capabilitySelection ? {
    ...(capabilities !== null && typeof capabilities === 'object' && !Array.isArray(capabilities) ? capabilities : {}),
    capabilitySelection,
  } : capabilities ?? null);
  return facts.success ? facts.data : undefined;
}

/** One Role change, applied by the runner to what it follows and by the writer to the owner's record. */
export function applySessionRoleChange(metadata: Metadata, change: NonNullable<SessionOwnerRuntimeFacts['sessionRoles']>): Metadata {
  return 'edit' in change ? applySessionRoleEditToMetadata(metadata, change.edit)
    : writeSessionRoleConfigurationV1ToMetadata(metadata, change.configuration);
}

export function applySessionOwnerRuntimeFacts(
  current: Metadata,
  facts: SessionOwnerRuntimeFacts,
  publishedTurn?: PublishedTurn,
): Metadata {
  let metadata = current;
  if (facts.lifecycleExit) metadata = applySessionLifecycleExit(metadata, facts.lifecycleExit);
  if (facts.nativeResumeIdentity) metadata = applySessionNativeResumeIdentity(metadata, facts.nativeResumeIdentity);
  if (facts.terminalRetirement) metadata = applySessionTerminalRetirement(metadata, facts.terminalRetirement);
  if (facts.permissionModeIntent) metadata = applyPermissionModeIntentSessionMetadata(metadata, { v: 1, ...facts.permissionModeIntent });
  if (facts.sessionRoles) metadata = applySessionRoleChange(metadata, facts.sessionRoles);
  const { agentRuntimeCapabilitiesV1, agentRuntimeFacetsV1, ...retained } = metadata;
  const capabilities = facts.agentRuntimeCapabilitiesV1 === undefined
    ? agentRuntimeCapabilitiesV1 : facts.agentRuntimeCapabilitiesV1;
  const facets = facts.agentRuntimeFacetsV1 === undefined
    ? agentRuntimeFacetsV1 : facts.agentRuntimeFacetsV1;
  const nextCapabilities = facts.capabilitySelection
    ? { ...capabilities, capabilitySelection: facts.capabilitySelection } : capabilities;
  const { sessionConfigOptionsV1, ...catalog } = facts.catalog ?? {};
  let next: Metadata = {
    ...retained,
    ...(nextCapabilities ? { agentRuntimeCapabilitiesV1: nextCapabilities } : {}),
    ...(facets ? { agentRuntimeFacetsV1: facets } : {}),
    ...(facts.terminal ? { terminal: facts.terminal } : {}),
    ...catalog,
  };
  if (sessionConfigOptionsV1) next = applySessionControlsMetadata(next, { sessionConfigOptionsState: sessionConfigOptionsV1 });
  if (facts.nativeModes) next = applySessionRuntimeModes(next, facts.nativeModes.agentId, facts.nativeModes);
  if (facts.workState) next = applySessionWorkStateSourcePublication(next, facts.workState);
  if (facts.usageLimitRecovery) next = applyUsageLimitRecoveryFact(next, facts.usageLimitRecovery, publishedTurn);
  if (facts.rollbackRanges) next = appendSessionRollbackRanges(next, facts.rollbackRanges.ranges);
  if (facts.activityHeadline) next = applySessionActivityHeadlines(next, facts.activityHeadline);
  if (facts.capabilitySelectionApply) next = applyCapabilitySelectionApply(next, facts.capabilitySelectionApply);
  return next;
}

/**
 * A conversation rollback's metadata write, used by the runner and by its daemon.
 * A range an earlier-or-equal rollback already covers adds nothing, so replaying a
 * recovered range is a no-op and returns the same metadata.
 */
export function appendSessionRollbackRanges(metadata: Metadata, ranges: readonly SessionRollbackRangeV1[]): Metadata {
  const existing = readSessionRollbackRangesV1FromMetadata(metadata);
  const added = ranges.filter((candidate) => !existing?.ranges.some((range) => (
    range.rolledBackAt <= candidate.rolledBackAt
    && range.startSeqInclusive <= candidate.startSeqInclusive
    && range.endSeqInclusive >= candidate.endSeqInclusive
  )));
  if (added.length === 0) return metadata;
  return {
    ...metadata,
    sessionRollbackRangesV1: buildSessionRollbackRangesV1({
      updatedAt: added.reduce((latest, range) => Math.max(latest, range.rolledBackAt), existing?.updatedAt ?? 0),
      ranges: [...(existing?.ranges ?? []), ...added],
    }),
  };
}

/**
 * The one choice for a runner's owner facts: write them itself when it holds the owner key,
 * otherwise send them to its daemon, which seals them with the person's key. A Session another
 * person started here without their sign-in has neither: only that person can open these facts,
 * so they stay in this process (`not_kept`) and the Session goes on without them.
 */
export async function writeSessionOwnerRuntimeFacts(input: Readonly<{
  session: Pick<ApiSessionClient, 'canWriteOwnerMetadata' | 'hasOwnerMetadataAuthority'>;
  facts: SessionOwnerRuntimeFacts;
  writeLocally: () => Promise<void>;
  publishToDaemon?: PublishSessionOwnerRuntimeFacts | undefined;
}>): Promise<'kept' | 'not_kept'> {
  if (!input.session.hasOwnerMetadataAuthority()) return 'not_kept';
  if (!input.publishToDaemon || input.session.canWriteOwnerMetadata()) await input.writeLocally();
  else await input.publishToDaemon(input.facts);
  return 'kept';
}

/** ONE merge, both keys; the workflow key keeps its exact released name and shape. */
export function applySessionActivityHeadlines(metadata: Metadata, bundle: SessionActivityHeadlineBundleV1): Metadata {
  // Both are flat owner keys the Metadata view doesn't declare; their readers parse them by name.
  const next = {
    ...metadata,
    sessionWorkflowActivityHeadlineV1: bundle.workflow,
    [SESSION_AGENT_ACTIVITY_HEADLINE_METADATA_KEY]: bundle.agentActivity,
  };
  return next;
}
