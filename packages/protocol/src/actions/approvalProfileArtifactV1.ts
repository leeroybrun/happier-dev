import { z } from '../zodRuntimePolicy.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { sameStrictJsonValue } from '../json/strictJsonValue.js';
import { ArtifactCallerAccessV1Schema, ArtifactHttpReadV1Schema, canDeleteArtifactV1 } from '../artifacts/artifactAccessV1.js';
import type { ArtifactCallerAccessV1 } from '../artifacts/artifactAccessV1.js';
import { ArtifactOwnerV1Schema, type ArtifactOwnerV1 } from '../artifacts/artifactOwnerV1.js';
import type { ArtifactListSelectionOptionsV1 } from '../artifacts/artifactListSelectionV1.js';
import type { ArtifactSharingKindAdapterV1, ArtifactSharingResourceV1 } from '../artifacts/artifactSharingV1.js';
import { APPROVAL_PROFILE_ARTIFACT_KIND_V1 } from '../artifacts/artifactKindV1.js';
export { APPROVAL_PROFILE_ARTIFACT_KIND_V1 } from '../artifacts/artifactKindV1.js';
import { ArtifactRevisionV1Schema } from '../artifacts/artifactRevisionV1.js';
import type { ApprovalProfileRulesChangeV1 } from '../artifacts/artifactMutationHttpV1.js';
import type { ApiTokenGrantV1 } from '../auth/apiTokenGrantSchemaV1.js';
import type { ApprovalProfileActionRowV1 } from './approvalProfileActionRowV1.js';
import { ApprovalProfileIdV1Schema, ApprovalProfileV1Schema, getBuiltInApprovalProfileV1,
  type BoundApprovalProfileV1, type ReadableApprovalProfileV1 } from './approvalProfiles.js';

export const ApprovalProfileContentV1Schema = lazyZodSchema(() => z.omit(ApprovalProfileV1Schema, { id: true }));
export type ApprovalProfileContentV1 = z.infer<typeof ApprovalProfileContentV1Schema>;
export function toApprovalProfileContentV1(profile: ReadableApprovalProfileV1['profile']): ApprovalProfileContentV1 {
  const { id: _id, ...content } = profile;
  return content;
}
export const ApprovalProfileArtifactV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal(APPROVAL_PROFILE_ARTIFACT_KIND_V1), profile: ApprovalProfileContentV1Schema,
}));
export type ApprovalProfileArtifactV1 = z.infer<typeof ApprovalProfileArtifactV1Schema>;
export const ReadableApprovalProfileV1Schema = lazyZodSchema(() => z.strictObject({
  id: ApprovalProfileIdV1Schema, profile: ApprovalProfileV1Schema, access: ArtifactCallerAccessV1Schema,
  ownerAccountId: ArtifactHttpReadV1Schema.shape.ownerAccountId,
  owner: ArtifactHttpReadV1Schema.shape.owner,
  canManageGrants: ArtifactHttpReadV1Schema.shape.canManageGrants,
  canDelete: ArtifactHttpReadV1Schema.shape.canDelete,
  ownerDisplayName: ArtifactHttpReadV1Schema.shape.ownerDisplayName,
  revision: ArtifactRevisionV1Schema,
}));
export const ApprovalProfileArtifactChangeV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ kind: z.literal('create'), owner: z.optional(ArtifactOwnerV1Schema), profile: ApprovalProfileContentV1Schema }),
  z.strictObject({ kind: z.literal('update'), id: ApprovalProfileIdV1Schema,
    expectedRevision: ArtifactRevisionV1Schema, profile: ApprovalProfileContentV1Schema }),
  z.strictObject({ kind: z.literal('delete'), id: ApprovalProfileIdV1Schema, expectedRevision: ArtifactRevisionV1Schema }),
]));
export type ApprovalProfileArtifactChangeV1 = z.infer<typeof ApprovalProfileArtifactChangeV1Schema>;
export const ApprovalProfileArtifactChangeResultV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.enum(['create', 'update', 'delete']), id: ApprovalProfileIdV1Schema, revision: ArtifactRevisionV1Schema,
}));
export type ApprovalProfileArtifactChangeResultV1 = z.infer<typeof ApprovalProfileArtifactChangeResultV1Schema>;

export function buildApprovalProfileArtifactHeaderV1(content: ApprovalProfileArtifactV1): Readonly<Record<string, unknown>> {
  return { kind: content.kind, name: content.profile.name, title: content.profile.name };
}

export function readApprovalProfileArtifactV1(resource: Pick<ArtifactSharingResourceV1, 'header' | 'body'>): ApprovalProfileArtifactV1 | null {
  if (resource.header.kind !== APPROVAL_PROFILE_ARTIFACT_KIND_V1 || typeof resource.body !== 'string') return null;
  try {
    const parsed = ApprovalProfileArtifactV1Schema.safeParse(JSON.parse(resource.body));
    return parsed.success && parsed.data.profile.name === resource.header.name ? parsed.data : null;
  } catch { return null; }
}

/** The live grant contribution excludes labels, Session attention and profile waivers. */
export function projectApprovalProfileCredentialRulesV1(profile: ApprovalProfileContentV1): Pick<ApiTokenGrantV1, 'actions' | 'actionPolicy'> {
  const selectedOnly = profile.unlistedDefault === 'off';
  const ids: string[] = [];
  const policy: Array<[string, ApprovalProfileActionRowV1]> = [];
  for (const [id, row] of Object.entries(profile.actions ?? {})) {
    if (row.enabled === false) {
      if (!selectedOnly) policy.push([id, { enabled: false }]);
      continue;
    }
    if (selectedOnly) ids.push(id);
    const disabledSurfaces = row.disabledSurfaces?.length ? [...new Set(row.disabledSurfaces)].sort() : undefined;
    const approvalRequiredSurfaces = row.approvalRequiredSurfaces?.length ? [...new Set(row.approvalRequiredSurfaces)].sort() : undefined;
    if (disabledSurfaces || approvalRequiredSurfaces) {
      policy.push([id, {
        ...(disabledSurfaces ? { disabledSurfaces } : {}),
        ...(approvalRequiredSurfaces ? { approvalRequiredSurfaces } : {}),
      }]);
    }
  }
  return {
    actions: selectedOnly ? { families: [], ids: ids.sort() } : null,
    ...(policy.length ? { actionPolicy: Object.fromEntries(policy) } : {}),
  };
}

type CredentialRules = ReturnType<typeof projectApprovalProfileCredentialRulesV1>;
const unionSurfaces = <Surface extends string>(...lists: readonly (readonly Surface[] | undefined)[]): Surface[] => [...new Set(lists.flatMap(list => list ?? []))].sort();

/** Only what both rules allow, with every Ask of either. This is what a credential keeps of its old rules once its profile changed. */
export function restrictApprovalProfileCredentialRulesV1(current: CredentialRules, next: CredentialRules): CredentialRules {
  const isOff = (id: string) => [current, next].some(({ actionPolicy: policy }) => policy && Object.hasOwn(policy, id) && policy[id]!.enabled === false);
  const nextIds = next.actions?.ids;
  const ids = (current.actions ? current.actions.ids.filter(id => !nextIds || nextIds.includes(id)) : nextIds)?.filter(id => !isOff(id));
  const policy = [...new Set([...Object.keys(current.actionPolicy ?? {}), ...Object.keys(next.actionPolicy ?? {})])]
    .filter(id => !ids || ids.includes(id)).map((id): [string, ApprovalProfileActionRowV1] => {
      if (isOff(id)) return [id, { enabled: false }];
      const rows = [current.actionPolicy?.[id], next.actionPolicy?.[id]];
      const disabledSurfaces = unionSurfaces(...rows.map(row => row?.disabledSurfaces));
      const approvalRequiredSurfaces = unionSurfaces(...rows.map(row => row?.approvalRequiredSurfaces));
      return [id, { ...(disabledSurfaces.length ? { disabledSurfaces } : {}), ...(approvalRequiredSurfaces.length ? { approvalRequiredSurfaces } : {}) }];
    });
  return { actions: ids ? { families: [], ids } : null, ...(policy.length ? { actionPolicy: Object.fromEntries(policy) } : {}) };
}

/** What a save does to the credentials bound to the profile; undefined when it takes something away. */
export function readApprovalProfileRulesChangeV1(previous: ApprovalProfileContentV1, next: ApprovalProfileContentV1): ApprovalProfileRulesChangeV1 | undefined {
  if (approvalProfileCredentialRulesEqualV1(previous, next)) return 'none';
  const rules = projectApprovalProfileCredentialRulesV1(previous);
  return sameStrictJsonValue(rules, restrictApprovalProfileCredentialRulesV1(rules, projectApprovalProfileCredentialRulesV1(next))) ? 'added' : undefined;
}

export function approvalProfileCredentialRulesEqualV1(previous: ApprovalProfileContentV1, next: ApprovalProfileContentV1): boolean {
  return sameStrictJsonValue(projectApprovalProfileCredentialRulesV1(previous), projectApprovalProfileCredentialRulesV1(next));
}

export const approvalProfileArtifactSharingAdapterV1 = {
  kind: APPROVAL_PROFILE_ARTIFACT_KIND_V1,
  canShare: (resource: ArtifactSharingResourceV1) => readApprovalProfileArtifactV1(resource) !== null,
} as const satisfies ArtifactSharingKindAdapterV1;

/** Only resources opened by the Account Artifact transport enter this catalog. */
export function listReadableApprovalProfilesV1(resources: readonly ArtifactSharingResourceV1[]): ReadableApprovalProfileV1[] {
  return resources.flatMap(resource => {
    const content = readApprovalProfileArtifactV1(resource);
    if (!content || !resource.revision || !resource.access) return [];
    return [projectReadableApprovalProfile(resource, content.profile, resource.revision, resource.access)];
  });
}

function projectReadableApprovalProfile(
  resource: Pick<ArtifactSharingResourceV1, 'artifactId' | 'owner' | 'ownerAccountId' | 'ownerDisplayName' | 'canManageGrants' | 'canDelete'>,
  profile: ApprovalProfileContentV1, revision: Revision, access: ArtifactCallerAccessV1,
): ReadableApprovalProfileV1 {
  return { id: resource.artifactId, profile: { ...profile, id: resource.artifactId }, access, revision,
    ...(resource.ownerAccountId ? { ownerAccountId: resource.ownerAccountId } : {}),
    ...(resource.owner === undefined ? {} : { owner: resource.owner }),
    ...(resource.canManageGrants === undefined ? {} : { canManageGrants: resource.canManageGrants }),
    ...(resource.canDelete === undefined ? {} : { canDelete: resource.canDelete }),
    ...(resource.ownerDisplayName === undefined ? {} : { ownerDisplayName: resource.ownerDisplayName }) };
}

export function bindApprovalProfileV1(rows: readonly Pick<ReadableApprovalProfileV1, 'id' | 'profile'>[], requestedId: string): BoundApprovalProfileV1 {
  const profile = getBuiltInApprovalProfileV1(requestedId) ?? rows.find(row => row.id === requestedId)?.profile ?? null;
  return { profile, resolution: { status: profile ? 'available' : 'missing', requestedId } };
}

/** Binds one profile without a loaded catalog. A bundled profile never depends on the Home. */
export async function readBoundApprovalProfileV1(requestedId: string,
  readResource: (id: string) => Promise<ArtifactSharingResourceV1 | null>): Promise<BoundApprovalProfileV1> {
  const bundled = bindApprovalProfileV1([], requestedId);
  if (bundled.profile) return bundled;
  const resource = await readResource(requestedId);
  return bindApprovalProfileV1(resource ? listReadableApprovalProfilesV1([resource]) : [], requestedId);
}

export async function loadReadableApprovalProfilesV1(list: (options: ArtifactListSelectionOptionsV1) => Promise<Readonly<{
  items: readonly (ArtifactSharingResourceV1 & { headerVersion?: number; bodyVersion?: number })[]; nextCursor?: string;
}>>, signal?: AbortSignal): Promise<ReadableApprovalProfileV1[]> {
  const rows: ReadableApprovalProfileV1[] = [];
  let cursor: string | undefined;
  do {
    signal?.throwIfAborted();
    const page = await list({ kinds: [APPROVAL_PROFILE_ARTIFACT_KIND_V1], includeBody: true, cursor, signal });
    rows.push(...listReadableApprovalProfilesV1(page.items.map(item => ({ ...item,
      ...(item.revision || item.headerVersion === undefined || item.bodyVersion === undefined ? {}
        : { revision: { headerVersion: item.headerVersion, bodyVersion: item.bodyVersion } }),
    }))));
    cursor = page.nextCursor;
  } while (cursor);
  return rows;
}

type Revision = ReadableApprovalProfileV1['revision'];
type Failure = Readonly<{ ok: false; errorCode: string; error: string }>;
export type ApprovalProfileArtifactStoreV1 = Readonly<{
  read: (id: string, options?: Readonly<{ signal?: AbortSignal }>) => Promise<(ArtifactSharingResourceV1 & { revision: Revision; access: ArtifactCallerAccessV1 }) | null>;
  create: (input: Readonly<{ owner?: ArtifactOwnerV1; header: Readonly<Record<string, unknown>>; body: string; signal?: AbortSignal }>) =>
    Promise<Pick<ArtifactSharingResourceV1, 'artifactId' | 'owner' | 'ownerAccountId' | 'ownerDisplayName' | 'canManageGrants' | 'canDelete' | 'access'>
    & Readonly<{ revision: Revision }>>;
  update: (input: Readonly<{
    artifactId: string;
    expectedRevision: Revision;
    header: Readonly<Record<string, unknown>>;
    body: string;
    approvalProfileRulesChange?: ApprovalProfileRulesChangeV1;
    signal?: AbortSignal;
  }>) => Promise<Readonly<{ ok: true; revision: Revision }> | Failure>;
  delete: (id: string, options: Readonly<{ expectedRevision: Revision; signal?: AbortSignal }>) => Promise<Readonly<{ ok: true }> | Failure>;
}>;

/** Both hosts use one content/CAS/no-op owner; the Artifact transport retains ACL and crypto. */
export async function executeApprovalProfileArtifactChangeV1(store: ApprovalProfileArtifactStoreV1,
  change: ApprovalProfileArtifactChangeV1, signal?: AbortSignal): Promise<Failure | Readonly<{
    ok: true; result: { profileChange: ApprovalProfileArtifactChangeResultV1 }; profile?: ReadableApprovalProfileV1;
  }>> {
  signal?.throwIfAborted();
  const fail = (errorCode: string): Failure => ({ ok: false, errorCode, error: errorCode });
  if (change.kind === 'create') {
    const content: ApprovalProfileArtifactV1 = { kind: APPROVAL_PROFILE_ARTIFACT_KIND_V1, profile: change.profile };
    const created = await store.create({
      ...(change.owner === undefined ? {} : { owner: change.owner }),
      header: buildApprovalProfileArtifactHeaderV1(content), body: JSON.stringify(content), signal,
    });
    if (change.owner?.kind === 'team' && (!sameStrictJsonValue(created.owner, change.owner) || created.access === undefined)) {
      return fail('artifact_content_unavailable');
    }
    return { ok: true, result: { profileChange: { kind: change.kind, id: created.artifactId, revision: created.revision } },
      profile: projectReadableApprovalProfile(created, change.profile, created.revision, created.access ?? 'owner') };
  }
  const current = await store.read(change.id, { signal });
  if (!current || current.header.kind !== APPROVAL_PROFILE_ARTIFACT_KIND_V1) return fail('not_found');
  if (current.access === 'view' || (change.kind === 'delete' && !canDeleteArtifactV1(current))) return fail('forbidden');
  if (!sameStrictJsonValue(current.revision, change.expectedRevision)) return fail('currentness_conflict');
  if (change.kind === 'delete') {
    const deleted = await store.delete(change.id, { expectedRevision: change.expectedRevision, signal });
    return deleted.ok ? { ok: true, result: { profileChange: { kind: change.kind, id: change.id, revision: change.expectedRevision } } }
      : deleted.errorCode === 'version_mismatch' ? fail('currentness_conflict') : deleted;
  }
  const content: ApprovalProfileArtifactV1 = { kind: APPROVAL_PROFILE_ARTIFACT_KIND_V1, profile: change.profile };
  const previous = readApprovalProfileArtifactV1(current);
  const unchanged = sameStrictJsonValue(previous, content);
  const rulesChange = previous ? readApprovalProfileRulesChangeV1(previous.profile, content.profile) : undefined;
  const updated = unchanged ? { ok: true as const, revision: current.revision } : await store.update({
    artifactId: change.id, expectedRevision: change.expectedRevision,
    header: { ...current.header, ...buildApprovalProfileArtifactHeaderV1(content) }, body: JSON.stringify(content),
    ...(rulesChange ? { approvalProfileRulesChange: rulesChange } : {}),
    signal,
  });
  if (!updated.ok) return updated.errorCode === 'version_mismatch' ? fail('currentness_conflict') : updated;
  const profile = listReadableApprovalProfilesV1([{ ...current, body: JSON.stringify(content),
    header: buildApprovalProfileArtifactHeaderV1(content), revision: updated.revision }])[0];
  return { ok: true, result: { profileChange: { kind: change.kind, id: change.id, revision: updated.revision } }, profile };
}
