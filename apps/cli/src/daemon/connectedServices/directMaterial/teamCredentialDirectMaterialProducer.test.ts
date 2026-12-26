import { describe, expect, it, vi } from 'vitest';

import { computeTeamCredentialSourceMemberKeyV1 } from '@happier-dev/protocol/teams';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { materializeTeamCredentialDirectMaterialV1 } from '@happier-dev/protocol/teams/credentials/directMaterialV1';

import { prepareTeamCredentialDirectMaterial } from './teamCredentialDirectMaterialProducer';
import { createTeamCredentialDirectMaterialRecipientFixture } from './teamCredentialDirectMaterialRecipient.testkit';

const sourceAccount = Object.freeze({
  service: Object.freeze({ pluginId: 'plugin.acme', localId: 'service' }),
  accountId: 'source-account',
});
const sourceMember = Object.freeze({
  kind: 'connected_account' as const,
  service: sourceAccount.service,
  connectedAccountId: sourceAccount.accountId,
});
const snapshot = Object.freeze({
  currentness: Object.freeze({
    sourceMember,
    sourceVersion: 'canonical-source-version',
    isCurrent: vi.fn(async () => true),
  }),
  material: Object.freeze({
    kind: 'qualified_connected_account' as const,
    credential: Object.freeze({ v: 1 as const, values: Object.freeze({ token: 'source-token' }) }),
    configuration: Object.freeze({
      values: Object.freeze({ endpoint: 'https://example.test' }),
      secretValues: Object.freeze({ clientSecret: 'resolved-secret' }),
    }),
    authenticationModeId: 'token',
  }),
});
function current(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    sourceAccount,
    sourceMember,
    sourceCredentialIncarnation: 'credential-incarnation-1',
    publishedSourceVersion: null,
    expectedResourceRevision: 7,
    expectedStoredSourceVersion: null,
    recipientMode: 'plain' as const,
    recipientContentPublicKeyFingerprint: null,
    ...overrides,
  });
}

function input(overrides: Record<string, unknown> = {}) {
  const expected = current();
  return {
    sourceSnapshot: snapshot,
    expected,
    homeServerIdentityId: 'home-1',
    teamId: 'team-1',
    resourceId: 'resource-1',
    recipientAccountId: 'recipient-1',
    ...overrides,
  };
}

describe('prepareTeamCredentialDirectMaterial', () => {
  it('uses the canonical source snapshot version and forwards exact CAS/binding inputs', async () => {
    const params = input();
    const result = await prepareTeamCredentialDirectMaterial(params);
    const expectedVersion = snapshot.currentness.sourceVersion;
    expect(result).toMatchObject({ ok: true, item: {
      recipientAccountId: 'recipient-1',
      sourceMemberKey: computeTeamCredentialSourceMemberKeyV1(sourceMember),
      sourceVersion: expectedVersion,
      expectedResourceRevision: 7,
      expectedStoredSourceVersion: null,
      expectedPublishedSourceVersion: null,
      recipientMode: 'plain',
      recipientContentPublicKeyFingerprint: null,
    } });
  });

  it('seals to the signed current recipient only when the independently admitted locator matches', async () => {
    const homeServerIdentityId = 'srv_team_direct';
    const { census, other } = await createTeamCredentialDirectMaterialRecipientFixture({
      homeServerIdentityId, recipientAccountId: 'recipient-1',
    });
    const prepared = {
      ...input(),
      homeServerIdentityId,
      // An X-Wing recipient has no plain content key; the producer reads that as absent.
      expected: { ...current(), ...census, recipientContentPublicKey: undefined },
    };
    const result = await prepareTeamCredentialDirectMaterial(prepared);
    expect(result).toMatchObject({ ok: true, item: { stored: { t: 'encrypted-other' } } });
    if (!result.ok) throw new Error('Expected X-Wing preparation');
    expect(materializeTeamCredentialDirectMaterialV1({
      stored: result.item.stored, recipientMode: 'e2ee',
      expected: {
        ...prepared, resourceRevision: prepared.expected.expectedResourceRevision,
        sourceMemberKey: result.item.sourceMemberKey, sourceVersion: result.item.sourceVersion,
      },
      other,
    })?.material).toEqual(snapshot.material);
    await expect(prepareTeamCredentialDirectMaterial({
      ...prepared, expected: { ...prepared.expected, recipientEd25519Pk: encodeBase64(new Uint8Array(32).fill(16), 'base64url') },
    })).resolves.toEqual({ ok: false, reason: 'recipient_unavailable' });
  });

  it('uses the publishing Account’s local custody for its own encrypted copy', async () => {
    const homeServerIdentityId = 'srv_team_direct';
    const { census } = await createTeamCredentialDirectMaterialRecipientFixture({
      homeServerIdentityId, recipientAccountId: 'recipient-1',
    });
    const prepared = {
      ...input(), homeServerIdentityId,
      expected: { ...current(), ...census, recipientContentPublicKey: undefined },
      actor: { accountId: 'recipient-1', readXWingPublicKey: async () => new Uint8Array(1216).fill(61) },
    };
    await expect(prepareTeamCredentialDirectMaterial(prepared)).resolves.toEqual({ ok: false, reason: 'recipient_unavailable' });
  });

  it('returns a typed cancellation before sealing', async () => {
    const controller = new AbortController();
    controller.abort(new Error('stop'));
    const params = input({ signal: controller.signal });
    await expect(prepareTeamCredentialDirectMaterial(params)).resolves.toEqual({
      ok: false,
      reason: 'cancelled',
    });
  });
});
