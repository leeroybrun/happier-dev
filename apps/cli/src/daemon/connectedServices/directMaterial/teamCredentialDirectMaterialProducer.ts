import { randomBytes } from 'node:crypto';
import { computeTeamCredentialSourceMemberKeyV1, createTeamCredentialDirectMaterialOtherV1,
  createTeamCredentialDirectMaterialStoredV1 } from '@happier-dev/protocol/teams/credentials/directMaterialV1';
import type { ResourceCurrentAccountRecipientV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import { resolveResourceSealRecipientV1, type OwnAccountSealActorV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import type { TeamCredentialDirectMaterialPayloadV1, TeamCredentialDirectMaterialUpsertRequestV1, TeamCredentialSourceMemberV1 } from '@happier-dev/protocol/teams';
import type { TeamCredentialSourceSnapshot } from '@/providers/broker/teamCredentialSourceSnapshot';

type RecipientMode = 'plain' | 'e2ee';

type DirectMaterialPreparation = Readonly<{
  sourceMember: TeamCredentialSourceMemberV1;
  /** Last Home-published opaque source version used by the resource CAS. */
  publishedSourceVersion: string | null;
  expectedResourceRevision: number;
  expectedStoredSourceVersion: string | null;
  recipientMode: RecipientMode;
  recipientContentPublicKeyFingerprint: string | null;
  recipientContentPublicKey?: Uint8Array;
} & Partial<ResourceCurrentAccountRecipientV1>>;

export type TeamCredentialDirectMaterialProducerInput = Readonly<{
  /**
   * Captured by the existing source owner. The producer deliberately cannot
   * derive a credential/configuration version itself: doing so would make this
   * transport adapter a second currentness authority and would exclude Pool
   * and Provider source adapters.
   */
  sourceSnapshot: TeamCredentialSourceSnapshot;
  expected: DirectMaterialPreparation;
  homeServerIdentityId: string;
  teamId: string;
  resourceId: string;
  recipientAccountId: string;
  actor?: OwnAccountSealActorV1;
  randomBytes?: (length: number) => Uint8Array;
  signal?: AbortSignal;
}>;

type DirectMaterialItem = TeamCredentialDirectMaterialUpsertRequestV1['items'][number];

export type TeamCredentialDirectMaterialProducerResult =
  | Readonly<{ ok: true; item: DirectMaterialItem }>
  | Readonly<{
      ok: false;
      reason: 'source_changed' | 'recipient_unavailable' | 'cancelled';
    }>;

/** Seals one recipient's material with the Home-provided write preconditions. */
export async function prepareTeamCredentialDirectMaterial(
  input: TeamCredentialDirectMaterialProducerInput,
): Promise<TeamCredentialDirectMaterialProducerResult> {
  if (input.signal?.aborted) return { ok: false, reason: 'cancelled' };
  const expected = input.expected;
  const snapshot = input.sourceSnapshot;
  if (
    computeTeamCredentialSourceMemberKeyV1(snapshot.currentness.sourceMember)
      !== computeTeamCredentialSourceMemberKeyV1(expected.sourceMember)
  ) {
    return { ok: false, reason: 'source_changed' };
  }
  const sourceVersion = snapshot.currentness.sourceVersion;
  const payload: TeamCredentialDirectMaterialPayloadV1 = {
    v: 1,
    domain: 'happier.team-credential-direct-material',
    homeServerIdentityId: input.homeServerIdentityId,
    teamId: input.teamId,
    resourceId: input.resourceId,
    resourceRevision: expected.expectedResourceRevision,
    recipientAccountId: input.recipientAccountId,
    sourceMember: expected.sourceMember,
    sourceVersion,
    material: snapshot.material,
  };
  let stored;
  try {
    if (expected.recipientMode === 'e2ee' && (expected.signedXWingRecipient || expected.recipientEd25519Pk)) {
      const recipient = await resolveResourceSealRecipientV1({
        ...expected, homeId: input.homeServerIdentityId, accountId: input.recipientAccountId, actor: input.actor ?? null,
      });
      if (!recipient || recipient.bindingFingerprint !== expected.recipientContentPublicKeyFingerprint) {
        return { ok: false, reason: 'recipient_unavailable' };
      }
      const { loadXWingDraft11 } = await import('@happier-dev/protocol/crypto/xWingDraft11');
      stored = createTeamCredentialDirectMaterialOtherV1({
        payload, recipientPublicKey: recipient.publicKey, kem: await loadXWingDraft11(),
        randomBytes: input.randomBytes ?? randomBytes,
      });
    } else {
      if (expected.recipientMode === 'e2ee') {
        return { ok: false, reason: 'recipient_unavailable' };
      }
      stored = createTeamCredentialDirectMaterialStoredV1({
        payload,
        recipientMode: expected.recipientMode,
        ...(expected.recipientContentPublicKey ? { recipientContentPublicKey: expected.recipientContentPublicKey } : {}),
        randomBytes: input.randomBytes ?? randomBytes,
      });
    }
  } catch {
    return { ok: false, reason: 'recipient_unavailable' };
  }
  if (input.signal?.aborted) return { ok: false, reason: 'cancelled' };
  return { ok: true, item: {
    recipientAccountId: input.recipientAccountId,
    sourceMemberKey: computeTeamCredentialSourceMemberKeyV1(expected.sourceMember),
    sourceVersion,
    recipientMode: expected.recipientMode,
    recipientContentPublicKeyFingerprint: expected.recipientContentPublicKeyFingerprint,
    stored,
    expectedResourceRevision: expected.expectedResourceRevision,
    expectedStoredSourceVersion: expected.expectedStoredSourceVersion,
    expectedPublishedSourceVersion: expected.publishedSourceVersion,
  } };
}
