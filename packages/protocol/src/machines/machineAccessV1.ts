import { MachineInstallationPublicIdentityV1Schema, MachineInstallationRecipientPublicationV1Schema } from './identity/installationKeySchemas.js';
import type { MachineReachDenialDetailsV1 } from '../account/settings/sessionAgentSpawnPolicyV1.js';
import { z } from '../zodRuntimePolicy.js';
import { MachinePresenceTransitionsV1Schema } from './machinePresenceTransitionsV1.js';
export { MachinePresenceTransitionsV1Schema, MachinePresenceReadInputV1Schema,
  type MachinePresenceTransitionsV1 } from './machinePresenceTransitionsV1.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { MachinePresenceAutomationOccurrenceV1Schema } from './machinePresenceTransitionsV1.js';
import { createStoredReadSchema } from '../json/storedReadSchema.js';
import { PrincipalRefV1Schema } from '../teams/principal.js';
import { TeamGroupNameProjectionV1Schema } from '../teams/groupLabel.js';
import { ContentPublicKeyFingerprintSchema } from './identity/contentPublicKeyFingerprint.js';
import { SESSION_DATA_KEY_ENVELOPE_PAGE_MAX_ENTRIES_V1, SessionDataKeyEnvelopeBytesV1Schema, DataKeyEnvelopePageQueryV1Schema } from '../sessions/encryption/sessionDataKeyEnvelopes.js';
import { ResourceRecipientCensusRowV1Schema } from '../teams/resourceGrantAccessV1.js';
import { DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_INVOCATION_KINDS_V1 } from '../plugins/actions/daemonInvocationKindsV1.js';

/** Machine access wire epoch V1: every authority/mutation object is closed. */
export const MACHINE_ACCESS_CLASS_READ_HEADER_V1 = 'x-happier-machine-access-class';
export const MACHINE_ACCESS_CLASS_HTTP_HEADER_V1 = MACHINE_ACCESS_CLASS_READ_HEADER_V1;
export const MachineAccessClassV1Schema = lazyZodSchema(() => z.enum(['full', 'restricted']));
export type MachineAccessClassV1 = z.infer<typeof MachineAccessClassV1Schema>;

export const ACCOUNT_CLOUD_MACHINE_DEFAULT_ACCESS_PATH_V1 = '/v1/account/cloud-machine-default-access';
export const CloudMachineDefaultAccessV1Schema = lazyZodSchema(() => z.strictObject({
  cloudMachineDefaultAccess: MachineAccessClassV1Schema,
}));
export type CloudMachineDefaultAccessV1 = z.infer<typeof CloudMachineDefaultAccessV1Schema>;

export const MachineAccessRoleV1Schema = lazyZodSchema(() => z.enum(['use', 'manage']));
export const MachineAccessLevelV1Schema = lazyZodSchema(() => z.enum(['view', 'admin']));
export const MachineAccessReadinessV1Schema = lazyZodSchema(() => z.enum(['ready', 'key_pending', 'refused']));
export const MachineOwnerEnvelopeFingerprintV1Schema = lazyZodSchema(() => z.string().check(z.regex(/^machine-owner-envelope-sha256:[a-f0-9]{64}$/u)));
export const MachineTargetV1Schema = lazyZodSchema(() => z.strictObject({ serverId: z.string().check(z.minLength(1)), machineId: z.string().check(z.minLength(1)) }));
export const MACHINE_OWNER_SHARE_REQUIRED = 'machine_owner_share_required';
export const MACHINE_OWNER_SHARE_WRITE_INCOMPLETE = 'machine_owner_share_write_incomplete';
/** The person has access to the Machine, and this Action there needs Manage. */
export const MACHINE_MANAGE_REQUIRED = 'machine_manage_required';
export const MACHINE_MANAGE_REQUIRED_MESSAGE = 'This Action needs Manage on this Machine.';
export const MACHINE_SHARE_SYNC_PENDING = 'machine_share_sync_pending';
export const MachineAccessRefusalCodeV1Schema = lazyZodSchema(() => z.enum([
  'access_denied', 'machine_unavailable', 'recipient_encryption_incompatible', 'recipient_key_pending',
  'encryption_material_unavailable', 'recipient_binding_changed', 'machine_key_changed',
  'invalid_recipient_envelope', 'principal_not_found', 'principal_ineligible', 'custodian_protected',
  'data_key_not_required', 'unsupported_operation', 'content_unpublished', 'custodian_only', 'daemon_upgrade_required',
  'pq_account_foreign_machine', MACHINE_OWNER_SHARE_REQUIRED,
]));
/** Explicit purpose acknowledgement is required before a Machine profile lends credentials. */
export const MachineNpmProfileAdmissionRefusalV1Schema = lazyZodSchema(() => z.strictObject({
  ok: z.literal(false), nativePurpose: z.literal('machine_npm_profile_acquisition'),
  code: MachineAccessRefusalCodeV1Schema, requiredRole: z.literal('manage'),
}));
export type MachineNpmProfileAdmissionRefusalV1 = z.infer<typeof MachineNpmProfileAdmissionRefusalV1Schema>;
export const MachineNpmProfileAdmissionResponseV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ok: z.literal(true), nativePurpose: z.literal('machine_npm_profile_acquisition') }),
  MachineNpmProfileAdmissionRefusalV1Schema,
]));
export type MachineNpmProfileAdmissionResponseV1 = z.infer<typeof MachineNpmProfileAdmissionResponseV1Schema>;

export type MachineAccessRoleV1 = z.infer<typeof MachineAccessRoleV1Schema>;
export type MachineAccessLevelV1 = z.infer<typeof MachineAccessLevelV1Schema>;
export type MachineTargetV1 = z.infer<typeof MachineTargetV1Schema>;
export type MachineAccessRefusalCode = z.infer<typeof MachineAccessRefusalCodeV1Schema>;
export type MachineAccessRefusalCodeV1 = MachineAccessRefusalCode;

export const MachineCustodianV1Schema = lazyZodSchema(() => z.strictObject({ accountId: z.string().check(z.minLength(1)), displayName: z.string() }));
/** Machine access read projection. Drop unrecognized fields while validating declared facts. */
export const AccessibleMachineAccessV1Schema = lazyZodSchema(() => z.object({
  custodian: MachineCustodianV1Schema, role: MachineAccessRoleV1Schema,
  resourceMode: z.enum(['plain', 'e2ee']), accessState: MachineAccessReadinessV1Schema,
  effectiveAccessClass: z.optional(MachineAccessClassV1Schema),
  /**
   * Home's decision on how the caller's own Session starts here: `scoped` without their Account credentials,
   * on their own Restricted computer too; `run_only` never directly, because a Run made this one for itself.
   */
  sessionStart: z.optional(z.enum(['scoped', 'run_only'])),
  /** Safe presentation cause; accessState remains the readiness authority. */
  reason: z.optional(MachineAccessRefusalCodeV1Schema),
}));
export const AccessibleMachineAccessStoredReadV1Schema = createStoredReadSchema(AccessibleMachineAccessV1Schema);
export type AccessibleMachineAccessV1 = z.infer<typeof AccessibleMachineAccessV1Schema>;

export const MachineAccessGrantV1Schema = lazyZodSchema(() => z.strictObject({
  machineId: z.string().check(z.minLength(1)),
  principal: PrincipalRefV1Schema,
  level: MachineAccessLevelV1Schema,
  accessClass: z.optional(MachineAccessClassV1Schema),
}));
export const MachineAccessGrantStoredReadV1Schema = createStoredReadSchema(MachineAccessGrantV1Schema);
export type MachineAccessGrantV1 = z.infer<typeof MachineAccessGrantV1Schema>;

const MachineAccessRequesterAccountIdV1Schema = z.string().check(z.minLength(1));
export const MachineAccessRequesterAccountIdsQueryV1Schema = lazyZodSchema(() => z.pipe(z.union([
  z.literal(''), MachineAccessRequesterAccountIdV1Schema, z.array(MachineAccessRequesterAccountIdV1Schema),
]), z.transform(value => value === '' ? [] : typeof value === 'string' ? [value] : value)));

export const MachineAccessGrantsListInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...MachineTargetV1Schema.shape,
  includeAccessClass: z.optional(z.literal(true)),
  includeGrantAccessClass: z.optional(z.literal(true)),
  /** Resolve only these Accounts and omit the grant roster. Empty demand checks access alone. */
  requesterAccountIds: z.optional(z.array(MachineAccessRequesterAccountIdV1Schema)),
}));

const grantSetShape = {
  principal: PrincipalRefV1Schema,
  level: z.optional(MachineAccessLevelV1Schema),
  accessClass: z.optional(MachineAccessClassV1Schema),
  restrictSelf: z.optional(z.boolean()),
};
const grantSetFields = z.refine<z.infer<z.ZodMiniObject<typeof grantSetShape>>>(value =>
  value.restrictSelf !== undefined
    ? value.level === undefined && value.accessClass === undefined
    : value.level !== undefined,
  { message: 'A recipient can change only their own restriction in a preference update.' });
export const MachineAccessGrantSetBodyV1Schema = lazyZodSchema(() => z.strictObject(grantSetShape).check(grantSetFields));
export type MachineAccessGrantSetBodyV1 = z.infer<typeof MachineAccessGrantSetBodyV1Schema>;
export const MachineAccessGrantSetInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...MachineTargetV1Schema.shape,
  ...grantSetShape,
}).check(grantSetFields));
export const MachineAccessGrantRemoveInputV1Schema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(MachineTargetV1Schema, { principal: PrincipalRefV1Schema })));
export const MachineAccessLeaveInputV1Schema = MachineTargetV1Schema;
export const MachineAccessPrepareKeysInputV1Schema = MachineTargetV1Schema;
/** Same encoded-envelope page resource boundary; never a total Machine audience cap. */
export const MachineRecipientKeyEnvelopePageQueryV1Schema = DataKeyEnvelopePageQueryV1Schema;
export type MachineRecipientKeyEnvelopePageQueryV1 = z.infer<typeof MachineRecipientKeyEnvelopePageQueryV1Schema>;
export type MachineAccessGrantsListInputV1 = z.infer<typeof MachineAccessGrantsListInputV1Schema>;
export type MachineAccessGrantSetInputV1 = z.infer<typeof MachineAccessGrantSetInputV1Schema>;
export type MachineAccessGrantRemoveInputV1 = z.infer<typeof MachineAccessGrantRemoveInputV1Schema>;
export type MachineAccessLeaveInputV1 = MachineTargetV1;
export type MachineAccessPrepareKeysInputV1 = MachineTargetV1;

export const MachineAccessRefusalV1Schema = lazyZodSchema(() => z.strictObject({ kind: z.literal('refused'), code: MachineAccessRefusalCodeV1Schema }));
export type MachineAccessRefusalV1 = z.infer<typeof MachineAccessRefusalV1Schema>;
export const MachinePresenceReadResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ kind: z.literal('present'), machineId: z.string().check(z.minLength(1)),
    transitions: z.nullable(MachinePresenceTransitionsV1Schema),
    occurrences: z.optional(z.array(MachinePresenceAutomationOccurrenceV1Schema)) }),
  MachineAccessRefusalV1Schema,
]));
export const MachineAccessGrantRowV1Schema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(MachineAccessGrantV1Schema, {
  display: z.strictObject({ name: z.nullable(z.string()), groupName: z.optional(TeamGroupNameProjectionV1Schema) }),
  readiness: MachineAccessReadinessV1Schema,
  /** Current member facts; a Team's aggregate refusal does not refuse its eligible members. */
  audience: z.array(z.strictObject({ accountId: z.string().check(z.minLength(1)), displayName: z.string(),
    readiness: MachineAccessReadinessV1Schema, reason: z.nullable(MachineAccessRefusalCodeV1Schema),
    canPrepareKeys: z.boolean(),
    effectiveAccessClass: z.optional(MachineAccessClassV1Schema),
  })),
  removal: z.strictObject({ losesAccessAccountIds: z.array(z.string().check(z.minLength(1))) }),
})));
export type MachineAccessGrantRowV1 = z.infer<typeof MachineAccessGrantRowV1Schema>;
export const MachineAccessGrantsListResponseV1Schema = lazyZodSchema(() => z.strictObject({
  /** Machine-owned class, before grant and viewer restrictions; share presentation only. */
  machineAccessClass: z.optional(MachineAccessClassV1Schema),
  machineId: z.string().check(z.minLength(1)), custodian: MachineCustodianV1Schema, access: AccessibleMachineAccessV1Schema,
  canManage: z.boolean(), grants: z.array(MachineAccessGrantRowV1Schema), ownDirectGrant: z.boolean(),
  ownAccessSources: z.array(z.strictObject({ principal: PrincipalRefV1Schema, displayName: z.nullable(z.string()),
    groupName: z.optional(TeamGroupNameProjectionV1Schema), accessClass: z.optional(MachineAccessClassV1Schema),
    selfRestricted: z.optional(z.boolean()) })),
  /** Safe display only; absent for Use recipients and pre-extension responses. */
  currentRequesterDisplayIdentities: z.optional(z.array(MachineCustodianV1Schema)),
}));
export type MachineAccessGrantsListResponseV1 = z.infer<typeof MachineAccessGrantsListResponseV1Schema>;
export const MachineAccessGrantsListResultV1Schema = lazyZodSchema(() => z.union([MachineAccessGrantsListResponseV1Schema, MachineAccessRefusalV1Schema]));
export type MachineAccessGrantsListResultV1 = z.infer<typeof MachineAccessGrantsListResultV1Schema>;

export const MachineAccessMutationResultV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('saved'), grant: MachineAccessGrantV1Schema, readiness: MachineAccessReadinessV1Schema,
    canPrepareKeys: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('removed'), effectiveAccess: z.enum(['none', 'use', 'manage']) }),
  z.strictObject({ kind: z.literal('left'), effectiveAccess: z.enum(['none', 'use', 'manage']) }),
  z.strictObject({ kind: z.literal('inherited_access_remains'), role: MachineAccessRoleV1Schema }),
  MachineAccessRefusalV1Schema,
]));
export type MachineAccessMutationResultV1 = z.infer<typeof MachineAccessMutationResultV1Schema>;
/** A Home refusal, or this device's required native crypto worker failing to open the key. */
export const MachineKeyPreparationUnavailableCodeV1Schema = lazyZodSchema(() => z.union([
  MachineAccessRefusalCodeV1Schema, z.literal('native_crypto_worker_unavailable'),
]));
export type MachineKeyPreparationUnavailableCodeV1 = z.infer<typeof MachineKeyPreparationUnavailableCodeV1Schema>;
export const MachineKeyPreparationResultV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('prepared') }), z.strictObject({ kind: z.literal('pending_holder') }),
  z.strictObject({ kind: z.literal('recipient_incompatible') }),
  z.strictObject({ kind: z.literal('unavailable'), code: MachineKeyPreparationUnavailableCodeV1Schema }),
]));
export type MachineKeyPreparationResultV1 = z.infer<typeof MachineKeyPreparationResultV1Schema>;

/** Content-free availability facts decided by Machine admission, with matching recovery. */
export const MachineAvailabilityDiagnosticV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ reason: z.literal('machine_setup_requires_manage'), requiredFact: z.literal('machine_manage_role'), remedy: z.literal('request_machine_manage_access') }),
  z.strictObject({ reason: z.literal('machine_offline'), requiredFact: z.literal('machine_online'), remedy: z.literal('reconnect_machine') }),
  z.strictObject({ reason: z.literal('machine_operation_capability_unconfirmed'), requiredFact: z.literal('machine_operation_capability'), remedy: z.literal('reconnect_machine') }),
  z.strictObject({ reason: z.literal('machine_stopped'), requiredFact: z.literal('machine_online'), remedy: z.literal('reconnect_machine') }),
  z.strictObject({ reason: z.literal('machine_suspended'), requiredFact: z.literal('machine_online'), remedy: z.literal('reconnect_machine') }),
  z.strictObject({ reason: z.literal('machine_installation_missing'), requiredFact: z.literal('machine_installation'), remedy: z.literal('register_machine') }),
  z.strictObject({ reason: z.literal('machine_revoked'), requiredFact: z.literal('machine_registration'), remedy: z.literal('register_machine') }),
  z.strictObject({ reason: z.literal('machine_replaced'), requiredFact: z.literal('current_machine'), remedy: z.literal('select_current_machine') }),
  z.strictObject({ reason: z.literal('machine_serves_run_only'), requiredFact: z.literal('admitted_run'), remedy: z.literal('start_from_run') }),
]));
export type MachineAvailabilityDiagnosticV1 = z.infer<typeof MachineAvailabilityDiagnosticV1Schema>;

/** Internal result only; no public parser can mint an admission. */
export type MachineAdmission =
  | Readonly<{ kind: 'admitted'; actorAccountId: string; custodianAccountId: string; machineId: string; installationId: string; role: MachineAccessRoleV1; encryptionMode: 'plain' | 'e2ee';
      admittedTeamIds?: string[];
      metadataVersion?: number;
      /** Request-local liveness observation. Do not send in the installation admission context. */
      disconnectedDiagnostic?: MachineAvailabilityDiagnosticV1 }>
  | Readonly<{ kind: 'denied'; code: 'machine_reach_denied'; details: MachineReachDenialDetailsV1; diagnostic?: never; requiredRole?: never }>
  | Readonly<{ kind: 'denied'; code: MachineAccessRefusalCode; diagnostic?: MachineAvailabilityDiagnosticV1;
      /** Internal admission evidence; public transports project it into their existing refusal envelope. */
      requiredRole?: 'manage';
      /** Internal evidence too: the encrypted Account hasn't upgraded, which is the person's next step. */
      accountUpgradeRequired?: true;
      /** Internal evidence too: no computer manages the preset, and the Home can't make its computer for this start. */
      presetNeedsManagingComputer?: true;
      /** Internal evidence too: the preset is archived, or not there for this person, which reads the same as one that never existed. */
      presetRefusal?: 'preset_not_found' | 'preset_archived' | 'team_authentication_required' | 'team_authentication_unavailable' | 'preset_seat_required' }>;

export const MachineRecipientKeyEnvelopeInputV1Schema = lazyZodSchema(() => z.strictObject({
  recipientAccountId: z.string().check(z.minLength(1)), encryptedDataKey: SessionDataKeyEnvelopeBytesV1Schema,
  recipientContentPublicKeyFingerprint: ContentPublicKeyFingerprintSchema,
}));
export type MachineRecipientKeyEnvelopeInputV1 = z.infer<typeof MachineRecipientKeyEnvelopeInputV1Schema>;
export const MachineRecipientKeyEnvelopeCommitInputV1Schema = lazyZodSchema(() => z.strictObject({
  machineId: z.string().check(z.minLength(1)), expectedMachineOwnerEnvelopeFingerprint: MachineOwnerEnvelopeFingerprintV1Schema,
  expectedCallerDataEncryptionKey: SessionDataKeyEnvelopeBytesV1Schema,
  expectedMetadataVersion: z.number().check(z.int(), z.nonnegative()), expectedDaemonStateVersion: z.number().check(z.int(), z.nonnegative()),
  recipientKeyEnvelopes: z.array(MachineRecipientKeyEnvelopeInputV1Schema).check(z.maxLength(SESSION_DATA_KEY_ENVELOPE_PAGE_MAX_ENTRIES_V1), z.refine(items => new Set(items.map(item => item.recipientAccountId)).size === items.length, 'Duplicate recipientAccountId')),
}));
export type MachineRecipientKeyEnvelopeCommitInputV1 = z.infer<typeof MachineRecipientKeyEnvelopeCommitInputV1Schema>;
export const MachineRecipientKeyEnvelopeCommitResponseV1Schema = lazyZodSchema(() => z.strictObject({ appliedRecipientAccountIds: z.array(z.string().check(z.minLength(1))), skippedRecipientAccountIds: z.array(z.string().check(z.minLength(1))) }));
export type MachineRecipientKeyEnvelopeCommitResponseV1 = z.infer<typeof MachineRecipientKeyEnvelopeCommitResponseV1Schema>;
export const MachineAccessRecipientCensusResponseV1Schema = lazyZodSchema(() => z.strictObject({
  machineId: z.string().check(z.minLength(1)), custodianAccountId: z.string().check(z.minLength(1)), encryptionMode: z.enum(['plain', 'e2ee']),
  installationId: z.optional(z.nullable(z.string().check(z.minLength(1)))),
  machineOwnerEnvelopeFingerprint: z.nullable(MachineOwnerEnvelopeFingerprintV1Schema),
  callerDataEncryptionKey: z.nullable(SessionDataKeyEnvelopeBytesV1Schema),
  nextCursor: z.nullable(DataKeyEnvelopePageQueryV1Schema.shape.cursor._zod.def.innerType),
  content: z.strictObject({ metadata: z.string(), metadataVersion: z.number().check(z.int(), z.nonnegative()), daemonState: z.nullable(z.string()), daemonStateVersion: z.number().check(z.int(), z.nonnegative()) }),
  recipients: z.array(z.extend(ResourceRecipientCensusRowV1Schema, { teamIds: z.optional(z.array(z.string().check(z.minLength(1)))) })),
}));
export type MachineAccessRecipientCensusResponseV1 = z.infer<typeof MachineAccessRecipientCensusResponseV1Schema>;

/** Content-free selectors authorized once by Home, then bound to opened input by the receiver. */
export const StructuredMessageActionRoutingV1Schema = lazyZodSchema(() => z.strictObject({
  v: z.literal(1),
  machineId: z.string().check(z.minLength(1)),
  invocationKind: z.enum(Object.values(DAEMON_PLUGIN_STRUCTURED_MESSAGE_ACTION_INVOCATION_KINDS_V1)),
  sessionIds: z.array(z.string().check(z.minLength(1))).check(z.refine(ids =>
    ids.every((id, index) => index === 0 || ids[index - 1]! < id), 'Session ids must be distinct and sorted')),
}));
export type StructuredMessageActionRoutingV1 = z.infer<typeof StructuredMessageActionRoutingV1Schema>;

/** Home-stamped transport facts; the receiving installation still verifies current access with the Home. */
export const SocketRpcMachineAdmissionContextV1Schema = lazyZodSchema(() => z.strictObject({
  actorAccountId: z.string().check(z.minLength(1)),
  custodianAccountId: z.string().check(z.minLength(1)),
  machineId: z.string().check(z.minLength(1)),
  installationId: z.string().check(z.minLength(1)),
  role: MachineAccessRoleV1Schema,
  encryptionMode: z.enum(['plain', 'e2ee']),
  admittedTeamIds: z.optional(z.array(z.string().check(z.minLength(1)))),
  metadataVersion: z.optional(z.number().check(z.int(), z.nonnegative())),
  structuredMessageRouting: z.optional(StructuredMessageActionRoutingV1Schema),
}));
export type SocketRpcMachineAdmissionContextV1 = Readonly<z.infer<typeof SocketRpcMachineAdmissionContextV1Schema>>;

export const MachineAdmissionVerifyResponseV1Schema = lazyZodSchema(() => z.strictObject({
  v: z.literal(1), ok: z.literal(true),
  destinationInstallation: z.optional(MachineInstallationPublicIdentityV1Schema),
  /** The destination's X-Wing key, for what is sealed to that computer. */
  destinationRecipient: z.optional(MachineInstallationRecipientPublicationV1Schema),
  receivingMachineAdmission: z.optional(SocketRpcMachineAdmissionContextV1Schema),
}));

/** Internal Home-to-installation custody request; routing identities are transport-owned. */
export const MachineAccessLossCustodyRequestV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ v: z.literal(1), subjectAccountId: z.string().check(z.minLength(1)),
    /** Home's remaining Use authority withdraws only Machine-custody interactive access. */
    remainingRole: z.optional(z.literal('use')),
    /** They keep access, but Restricted: only their sign-in, and what works with it, leaves. Without a remaining Use role they keep Manage. */
    remainingClass: z.optional(z.literal('restricted')) }),
  z.strictObject({ v: z.literal(1), kind: z.literal('requesters') }),
]));
export type MachineAccessLossCustodyRequestV1 = Readonly<z.infer<typeof MachineAccessLossCustodyRequestV1Schema>>;
export const MachineAccessLossCustodyResponseV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.enum(['settled', 'incomplete']),
}));
export type MachineAccessLossCustodyResponseV1 = Readonly<z.infer<typeof MachineAccessLossCustodyResponseV1Schema>>;
/** Private reconnect census; subjects are observations, never permission or cleanup authority. */
export const MachineAccessLossRequesterCensusResponseV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('requesters'), accountIds: z.array(z.string().check(z.minLength(1))), coverage: z.enum(['complete', 'unknown']),
}));
export type MachineAccessLossRequesterCensusResponseV1 = Readonly<z.infer<typeof MachineAccessLossRequesterCensusResponseV1Schema>>;
