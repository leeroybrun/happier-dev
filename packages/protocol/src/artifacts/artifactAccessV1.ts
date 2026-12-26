import { ARTIFACT_ACCESS_ACTION_IDS_V1 } from './artifactAccessActionIdsV1.js';
export { ARTIFACT_ACCESS_ACTION_IDS_V1, ARTIFACT_ACCESS_GRANTS_SET_ACTION_ID_V1, ARTIFACT_ACCESS_GRANTS_REMOVE_ACTION_ID_V1 } from './artifactAccessActionIdsV1.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { z } from '../zodRuntimePolicy.js';
import { ArtifactCoarseKindV1Schema } from './artifactKindV1.js';
import { ArtifactOwnerV1Schema } from './artifactOwnerV1.js';
import type { ArtifactOwnerV1 } from './artifactOwnerV1.js';
import { BotTemplateVersionV1Schema } from '../bots/templates/templateVersionV1.js';
import { ProjectSourcePublicationPatchV1Schema } from '../projects/sources/projectSourceV1.js';

import { PrincipalRefV1Schema } from '../teams/principal.js';
import { AccountEncryptionModeSchema } from '../features/payload/capabilities/encryptionCapabilities.js';
import { ResourceAccessLevelV1Schema, ResourceCallerAccessV1Schema, ResourceContributedAccessLevelV1Schema, ResourceAccessGrantRowV1Schema,
  ResourceRecipientKeyEnvelopeInputV1Schema, ResourceRecipientCensusWithProvenanceRowV1Schema,
  ResourceRecipientKeyEnvelopeCommitResponseV1Schema, ResourceRecipientKeyEnvelopeCommitInputV1Schema,
  ResourceAccessRecipientCensusWithProvenanceV1Schema, resourceRecipientAccountIdsAreUnique, ResourceTeamShareScopeV1Schema } from '../teams/resourceGrantAccessV1.js';
import {
  SessionDataKeyEnvelopeBytesV1Schema,
} from '../sessions/encryption/sessionDataKeyEnvelopes.js';
export const ArtifactAccessActionIdV1Schema = lazyZodSchema(() => z.enum(ARTIFACT_ACCESS_ACTION_IDS_V1));
export type ArtifactAccessActionIdV1 = z.infer<typeof ArtifactAccessActionIdV1Schema>;

export const ArtifactAccessLevelV1Schema = ResourceAccessLevelV1Schema;
export type ArtifactAccessLevelV1 = z.infer<typeof ArtifactAccessLevelV1Schema>;
export const ArtifactCallerAccessV1Schema = ResourceCallerAccessV1Schema;
export type ArtifactCallerAccessV1 = z.infer<typeof ArtifactCallerAccessV1Schema>;

/** A sealed Team's private revision metadata uses the managing audience. */
export function canWriteArtifactRevisionProvenanceV1(input: Readonly<{
  owner?: ArtifactOwnerV1;
  mode?: 'plain' | 'e2ee';
  canManageGrants?: boolean;
}>): boolean {
  return input.mode !== 'e2ee' || input.owner?.kind !== 'team' || input.canManageGrants === true;
}

/** Who may delete an item: its owner Account, or for a Team's item whoever Home says may. Home decides again on the delete. */
export function canDeleteArtifactV1(input: Readonly<{ owner?: ArtifactOwnerV1; access?: ArtifactCallerAccessV1; canDelete?: boolean }>): boolean {
  return input.owner?.kind === 'team' ? input.canDelete === true : input.access === 'owner';
}

/** Authorized inventory metadata survives unavailable encryption material. */
export const ArtifactLockedAvailabilityV1Schema = z.strictObject({ kind: z.literal('locked'),
  reason: z.literal('encryption_material_unavailable') });
export type ArtifactLockedAvailabilityV1 = z.infer<typeof ArtifactLockedAvailabilityV1Schema>;

const ArtifactAccessAddressV1Schema = lazyZodSchema(() => z.strictObject({ artifactId: z.string().check(z.minLength(1)) }));
export const ArtifactAccessGrantsListInputV1Schema = lazyZodSchema(() => z.extend(ArtifactAccessAddressV1Schema, {
  /** Management-only review of the requested resource audience; this does not write grants. */
  requestedAudience: z.optional(z.array(PrincipalRefV1Schema)),
}));
export const ArtifactAccessGrantSetInputV1Schema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(ArtifactAccessAddressV1Schema, {
  principal: PrincipalRefV1Schema,
  accessLevel: ArtifactAccessLevelV1Schema,
  /** The share follows this Project: the Home named its owner, nobody chose the principal. The person's own record then has the last word; the Home doesn't get this. */
  projectSourceId: z.optional(z.string().check(z.minLength(1))),
})));
export const ArtifactAccessGrantRemoveInputV1Schema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(ArtifactAccessAddressV1Schema, {
  principal: PrincipalRefV1Schema,
})));
export type ArtifactAccessGrantsListInputV1 = z.infer<typeof ArtifactAccessGrantsListInputV1Schema>;
export type ArtifactAccessGrantSetInputV1 = z.infer<typeof ArtifactAccessGrantSetInputV1Schema>;
export type ArtifactAccessGrantRemoveInputV1 = z.infer<typeof ArtifactAccessGrantRemoveInputV1Schema>;

export const ArtifactTemplateAcceptedVersionInputV1Schema = lazyZodSchema(() => z.strictObject({
  artifactId: z.string().check(z.minLength(1)),
  /** Existing recipient Session/creation identity; never projected to the template owner. */
  copyId: z.string().check(z.minLength(1)),
  acceptedVersion: BotTemplateVersionV1Schema,
}));
export type ArtifactTemplateAcceptedVersionInputV1 = z.infer<typeof ArtifactTemplateAcceptedVersionInputV1Schema>;
export const ArtifactTemplateAcceptedVersionResponseV1Schema = lazyZodSchema(() => z.strictObject({ changed: z.boolean() }));
export const ArtifactTemplateAcceptedVersionSummaryV1Schema = lazyZodSchema(() => z.strictObject({
  version: BotTemplateVersionV1Schema,
  copies: z.number().check(z.int(), z.minimum(1)),
  reportedAt: z.number().check(z.int(), z.nonnegative()),
}));
export const ArtifactAccessGrantRowV1Schema = lazyZodSchema(() => z.extend(ResourceAccessGrantRowV1Schema, {
  /** Team grants can retain access after their author Account is erased. */
  createdByAccountId: z.nullable(ResourceAccessGrantRowV1Schema.shape.createdByAccountId),
  /** Set once by Team policy at Review creation; clients cannot set this operand. */
  requiredByTeamPolicy: z.optional(z.boolean()),
  /** Owner-only direct Account reports; absent on other kinds or self-only recipient projections. */
  acceptedVersions: z.optional(z.array(ArtifactTemplateAcceptedVersionSummaryV1Schema)),
}));
export type ArtifactAccessGrantRowV1 = z.infer<typeof ArtifactAccessGrantRowV1Schema>;

const ArtifactAccessGrantsSnapshotV1Schema = lazyZodSchema(() => z.strictObject({
  artifactId: z.string().check(z.minLength(1)),
  /** Older personal projections carry this convenience field; Team ownership uses `owner`. */
  ownerAccountId: z.optional(z.string().check(z.minLength(1))),
  owner: z.optional(ArtifactOwnerV1Schema),
  access: ArtifactCallerAccessV1Schema,
  canManageGrants: z.optional(z.boolean()),
  canDelete: z.optional(z.boolean()),
  grants: z.array(ArtifactAccessGrantRowV1Schema),
}));
export const ArtifactAccessGrantsListResponseV1Schema = lazyZodSchema(() => z.extend(ArtifactAccessGrantsSnapshotV1Schema, {
  /**
   * On a Team's Artifact, the caller's own Teams that reach it: the owning Team and Teams it is shared with.
   * A Team where the caller is a guest is left out, and no other share is named here.
   */
  memberTeamIds: z.optional(z.array(z.string().check(z.minLength(1)))),
  /** Strongest access held by another Account through the folder path, with no identities. */
  inheritedAudienceAccess: z.optional(ResourceContributedAccessLevelV1Schema),
  /** Present only for a requested audience review; effective Team/Group access is resolved by the owner. */
  missingAudience: z.optional(z.array(PrincipalRefV1Schema)),
  /**
   * Server-set when an Account besides the owner wrote this Artifact's content; grant changes never clear it.
   * Readers count a missing value as true.
   */
  writtenByOthers: z.optional(z.boolean()),
}));
export const ArtifactAccessGrantMutationResponseV1Schema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(ArtifactAccessGrantsSnapshotV1Schema, {
  access: z.nullable(ArtifactCallerAccessV1Schema),
  changed: z.boolean(),
  /** The grant receipt is committed; a fresh Artifact read retries key preparation. */
  preparation: z.optional(z.strictObject({ status: z.literal('pending') })),
})).check(z.refine((response) => response.access !== null || response.grants.length === 0, {
  message: 'A revoked caller cannot receive the grant roster', path: ['grants'],
})));
export type ArtifactAccessGrantsListResponseV1 = z.infer<typeof ArtifactAccessGrantsListResponseV1Schema>;
export type ArtifactAccessGrantMutationResponseV1 = z.infer<typeof ArtifactAccessGrantMutationResponseV1Schema>;

export const ArtifactAccessActionInputSchemasV1 = {
  'artifact.access.grants.list': ArtifactAccessGrantsListInputV1Schema,
  'artifact.access.grants.set': ArtifactAccessGrantSetInputV1Schema,
  'artifact.access.grants.remove': ArtifactAccessGrantRemoveInputV1Schema,
} as const;
export const ArtifactAccessActionOutputSchemasV1 = {
  'artifact.access.grants.list': ArtifactAccessGrantsListResponseV1Schema,
  'artifact.access.grants.set': ArtifactAccessGrantMutationResponseV1Schema,
  'artifact.access.grants.remove': ArtifactAccessGrantMutationResponseV1Schema,
} as const;

export const ArtifactRecipientKeyEnvelopeInputV1Schema = lazyZodSchema(() => z.extend(ResourceRecipientKeyEnvelopeInputV1Schema, {
  encryptedProvenanceDataKey: z.optional(SessionDataKeyEnvelopeBytesV1Schema),
}));
export type ArtifactRecipientKeyEnvelopeInputV1 = z.infer<typeof ArtifactRecipientKeyEnvelopeInputV1Schema>;
export const ArtifactRecipientKeyEnvelopesV1Schema = lazyZodSchema(() => z.array(ArtifactRecipientKeyEnvelopeInputV1Schema).check(z.refine(resourceRecipientAccountIdsAreUnique, { message: 'Duplicate recipientAccountId' })));

/** Grant writes are semantic; prepared keys use only the fenced envelope commit owner. */
export const ArtifactAccessGrantSetStorageInputV1Schema = ArtifactAccessGrantSetInputV1Schema;
export type ArtifactAccessGrantSetStorageInputV1 = z.infer<typeof ArtifactAccessGrantSetStorageInputV1Schema>;

const ArtifactRecipientCensusRowsV1Schema = lazyZodSchema(() => z.array(z.extend(ResourceRecipientCensusWithProvenanceRowV1Schema, {
  /** Team content readers can receive the document key without private provenance custody. */
  canReadProvenance: z.optional(z.boolean()),
})));

export const TEAM_ARTIFACT_CREATE_RECIPIENTS_PATH_V1 = '/v1/artifacts/access/create-recipients';
export const TeamArtifactCreateRecipientsQueryV1Schema = z.strictObject({ teamId: z.string().check(z.minLength(1)) });
export const TeamArtifactCreateRecipientsResponseV1Schema = lazyZodSchema(() => z.strictObject({
  ...TeamArtifactCreateRecipientsQueryV1Schema.shape, recipients: ArtifactRecipientCensusRowsV1Schema,
}));
export type TeamArtifactCreateRecipientsResponseV1 = z.infer<typeof TeamArtifactCreateRecipientsResponseV1Schema>;

export const ArtifactAccessRecipientCensusResponseV1Schema = lazyZodSchema(() => z.extend(ResourceAccessRecipientCensusWithProvenanceV1Schema, {
  artifactId: z.string().check(z.minLength(1)),
  /** Team-owned rows have no Account lifetime owner. */
  ownerAccountId: z.nullable(z.string().check(z.minLength(1))),
  /** Absent only on a trusted released personal census projection. */
  owner: z.optional(ArtifactOwnerV1Schema),
  canManageGrants: z.optional(z.boolean()),
  canDelete: z.optional(z.boolean()),
  recipients: ArtifactRecipientCensusRowsV1Schema,
}));
export type ArtifactAccessRecipientCensusResponseV1 = z.infer<typeof ArtifactAccessRecipientCensusResponseV1Schema>;
/** The owner's owed census page (`GET /v1/artifacts/access/recipients/owed`): only owned Artifacts whose census owes an envelope. */
export const ArtifactOwedRecipientCensusPageV1Schema = lazyZodSchema(() => z.strictObject({
  items: z.array(ArtifactAccessRecipientCensusResponseV1Schema), nextCursor: z.nullable(z.string().check(z.minLength(1))),
}));
export type ArtifactOwedRecipientCensusPageV1 = z.infer<typeof ArtifactOwedRecipientCensusPageV1Schema>;

export const ArtifactRecipientKeyEnvelopeCommitInputV1Schema = lazyZodSchema(() => z.extend(ResourceRecipientKeyEnvelopeCommitInputV1Schema, {
  artifactId: z.string().check(z.minLength(1)),
  projectSourceId: z.optional(z.string().check(z.minLength(1))),
  projectSourcePatch: z.optional(ProjectSourcePublicationPatchV1Schema),
  expectedProvenanceDataEncryptionKey: z.optional(z.nullable(SessionDataKeyEnvelopeBytesV1Schema)),
  recipientKeyEnvelopes: ArtifactRecipientKeyEnvelopesV1Schema,
}));
export type ArtifactRecipientKeyEnvelopeCommitInputV1 = z.infer<typeof ArtifactRecipientKeyEnvelopeCommitInputV1Schema>;
export const ArtifactRecipientKeyEnvelopeCommitResponseV1Schema = ResourceRecipientKeyEnvelopeCommitResponseV1Schema;
export type ArtifactRecipientKeyEnvelopeCommitResponseV1 = z.infer<typeof ArtifactRecipientKeyEnvelopeCommitResponseV1Schema>;

export const ArtifactAccessErrorCodeV1Schema = lazyZodSchema(() => z.enum([
  'artifact_not_found', 'artifact_access_forbidden', 'artifact_kind_not_shareable',
  'team_authentication_required', 'team_authentication_unavailable',
  'artifact_content_unavailable', 'artifact_invalid_recipient_envelope', 'artifact_data_key_changed',
  'artifact_subject_not_found', 'artifact_subject_ineligible', 'artifact_owner_grant_invalid',
  'data_key_not_required', 'recipient_key_unavailable',
  'artifact_access_unavailable', 'artifact_access_failed',
]));
export type ArtifactAccessErrorCodeV1 = z.infer<typeof ArtifactAccessErrorCodeV1Schema>;

/** An authorized Plain recipient cannot open an encrypted Artifact. */
export const ArtifactPlainRecipientReadRefusalV1Schema = lazyZodSchema(() => z.strictObject({
  error: z.literal('recipient_key_unavailable'),
  reason: z.literal('plain_account'),
}));

/** Exact authenticated HTTP read, shared by single and selected batch reads. Closed V1 objects;
 * header/body/provenance strings remain opaque content owned by their existing codecs. */
export const ArtifactHttpReadV1Schema = lazyZodSchema(() => z.strictObject({
  id: z.string().check(z.minLength(1)),
  /** Present on trusted released personal rows only; never use it as owner authority. */
  ownerAccountId: z.optional(z.string().check(z.minLength(1))),
  owner: z.optional(ArtifactOwnerV1Schema),
  access: ArtifactCallerAccessV1Schema,
  canManageGrants: z.optional(z.boolean()),
  canDelete: z.optional(z.boolean()),
  ownerDisplayName: z.optional(z.nullable(z.string())),
  encryptionMode: AccountEncryptionModeSchema,
  kind: z.optional(z.nullable(ArtifactCoarseKindV1Schema)),
  kindHint: z.optional(z.nullable(z.string())),
  header: z.string(), headerVersion: z.number(), body: z.string(), bodyVersion: z.number(),
  publicAudience: z.enum(['retained', 'none']),
  sharedTeamIds: z.optional(z.array(z.string().check(z.minLength(1)))),
  sharedWithTeamScope: z.optional(ResourceTeamShareScopeV1Schema),
  provenance: z.optional(z.nullable(z.string())), provenanceDataEncryptionKey: z.optional(z.nullable(z.string())),
  dataEncryptionKey: z.string(), seq: z.number(), createdAt: z.number(), updatedAt: z.number(),
  /** The reader's own Account, when the Home saw it write this body. Absent when somebody else did, or nobody recorded it. `provenance` is only the writer's own word. */
  bodyWrittenBy: z.optional(z.string().check(z.minLength(1))),
}));
export type ArtifactHttpReadV1 = z.infer<typeof ArtifactHttpReadV1Schema>;

export const ArtifactStoredSizeBytesV1Schema = lazyZodSchema(() => z.optional(z.number().check(z.int(), z.nonnegative())));
/** An opted-in, readable inventory row has a binary carrier at its projected head. */
export const ArtifactBinaryBodyPresenceV1Schema = lazyZodSchema(() => z.optional(z.literal(true)));

/** No private header, body, provenance or encryption envelope is valid in this branch. */
export const ArtifactHttpLockedListItemV1Schema = lazyZodSchema(() => z.extend(z.omit(ArtifactHttpReadV1Schema, {
  header: true, body: true, provenance: true, provenanceDataEncryptionKey: true, dataEncryptionKey: true, encryptionMode: true,
  bodyWrittenBy: true,
}), { availability: ArtifactLockedAvailabilityV1Schema, encryptionMode: z.optional(AccountEncryptionModeSchema),
  storedSizeBytes: ArtifactStoredSizeBytesV1Schema }));
export type ArtifactHttpLockedListItemV1 = z.infer<typeof ArtifactHttpLockedListItemV1Schema>;

/** Create returns the authoritative inserted-row fact; reads keep their existing shape. */
export const ArtifactCreateHttpResponseV1Schema = lazyZodSchema(() => z.extend(ArtifactHttpReadV1Schema, {
  created: z.optional(z.boolean()),
}));

/** Keep the two-arm owner identity structural; JSON serialization is not an identity rule. */
export function sameArtifactOwnerV1(left: ArtifactOwnerV1, right: ArtifactOwnerV1): boolean {
  if (left.kind === 'account') return right.kind === 'account' && left.accountId === right.accountId;
  return right.kind === 'team' && left.teamId === right.teamId;
}

/** The additive owner arm extends, rather than replaces, the released Account-owner binding. */
function artifactCensusOwnerMatchesV1(
  artifact: Readonly<{ ownerAccountId?: string; owner?: ArtifactOwnerV1 }>,
  census: Readonly<{ ownerAccountId: string | null; owner?: ArtifactOwnerV1 }>,
): boolean {
  if (artifact.ownerAccountId !== undefined && artifact.ownerAccountId !== census.ownerAccountId) return false;
  if (artifact.owner?.kind === 'account' && census.ownerAccountId !== artifact.owner.accountId) return false;
  if (artifact.owner?.kind === 'team' && census.ownerAccountId !== null) return false;
  return artifact.owner === undefined || census.owner === undefined || sameArtifactOwnerV1(artifact.owner, census.owner);
}

/** V1 selected read: one result for every requested identity, in request order. */
export const ArtifactReadBatchInputV1Schema = lazyZodSchema(() => z.strictObject({
  artifactIds: z.array(z.string().check(z.minLength(1))).check(z.refine(ids => new Set(ids).size === ids.length, {
    message: 'Duplicate Artifact identity',
  })),
}));
/** Explicit narrow read in the undeployed 0.3 HTTP contract. Full reads retain their V1 shape. */
export const ArtifactReadHeadersBatchInputV1Schema = lazyZodSchema(() => z.strictObject({
  artifactIds: ArtifactReadBatchInputV1Schema.shape.artifactIds,
  projection: z.literal('headers'),
}));
export const ArtifactHttpHeaderReadV1Schema = lazyZodSchema(() => z.omit(ArtifactHttpReadV1Schema, { body: true }));
/** An admitted selected header can remain inventory-visible while its private content is unavailable. */
export const ArtifactHttpSelectedHeaderV1Schema = lazyZodSchema(() => z.union([
  ArtifactHttpHeaderReadV1Schema,
  ArtifactHttpLockedListItemV1Schema,
]));
const ArtifactReadBatchRefusalV1Schema = lazyZodSchema(() => z.strictObject({
  artifactId: z.string().check(z.minLength(1)), ok: z.literal(false), error: ArtifactAccessErrorCodeV1Schema,
  status: z.union([z.literal(400), z.literal(403), z.literal(404), z.literal(409), z.literal(500)]),
  retryable: z.boolean(),
  /** Beside `artifact_not_found`: the caller's own Team that owns or shares it and only asks for its sign-in. */
  signInTeamId: z.optional(z.string()),
}));
/** Sharing and write-exposure facts from the same snapshot as the exact read. */
export const ArtifactReadAudienceV1Schema = lazyZodSchema(() => z.strictObject({
  shared: z.boolean(), othersCanWrite: z.boolean(),
}));
export type ArtifactReadAudienceV1 = z.infer<typeof ArtifactReadAudienceV1Schema>;

/** A reader that can open a historical copy independently of key preparation. */
export const artifactReadWithoutCurrentCensusV1 = {
  headerName: 'accept', headerValue: 'application/json; artifact-census=optional',
} as const;

export const ArtifactReadBatchResponseV1Schema = lazyZodSchema(() => z.strictObject({
  items: z.array(z.discriminatedUnion('ok', [
    z.strictObject({ artifactId: z.string().check(z.minLength(1)), ok: z.literal(true), artifact: ArtifactHttpReadV1Schema,
      recipientCensus: z.nullable(ArtifactAccessRecipientCensusResponseV1Schema), audience: z.optional(ArtifactReadAudienceV1Schema) }),
    ArtifactReadBatchRefusalV1Schema,
  ])).check(z.refine(items => items.every(item => !item.ok || (item.artifactId === item.artifact.id
    && (item.artifact.encryptionMode === 'plain' || (item.artifact.owner?.kind === 'team'
      && item.artifact.canManageGrants !== true) ? item.recipientCensus === null
      : item.recipientCensus === null ? item.artifact.access !== 'owner'
        : item.recipientCensus.artifactId === item.artifactId
        && artifactCensusOwnerMatchesV1(item.artifact, item.recipientCensus)
        && item.recipientCensus.access === item.artifact.access
        && item.recipientCensus.encryptionMode === item.artifact.encryptionMode))), {
    message: 'Artifact detail and recipient census do not agree',
  })),
}));
export type ArtifactReadBatchResponseV1 = z.infer<typeof ArtifactReadBatchResponseV1Schema>;
export const ArtifactReadHeadersBatchResponseV1Schema = lazyZodSchema(() => z.strictObject({
  projection: z.literal('headers'),
  items: z.array(z.discriminatedUnion('ok', [
    z.strictObject({ artifactId: z.string().check(z.minLength(1)), ok: z.literal(true), artifact: ArtifactHttpSelectedHeaderV1Schema }),
    ArtifactReadBatchRefusalV1Schema,
  ])).check(z.refine(items => items.every(item => !item.ok || item.artifactId === item.artifact.id), {
    message: 'Artifact header does not match its addressed identity',
  })),
}));
export type ArtifactReadHeadersBatchResponseV1 = z.infer<typeof ArtifactReadHeadersBatchResponseV1Schema>;
export const ArtifactReadBatchHttpInputV1Schema = lazyZodSchema(() => z.union([
  ArtifactReadBatchInputV1Schema, ArtifactReadHeadersBatchInputV1Schema,
]));
export const ArtifactReadBatchHttpResponseV1Schema = lazyZodSchema(() => z.union([
  ArtifactReadBatchResponseV1Schema, ArtifactReadHeadersBatchResponseV1Schema,
]));
