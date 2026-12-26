import { randomBytes } from 'node:crypto';
import { ed25519, x25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';
import { decodeBase64, encodeBase64 } from '../crypto/base64.js';
import { signAccountContentKeyBindingV1 } from '../crypto/accountContentKeyBindingV1.js';
import { createFirstAccountPqEnrollmentFromRecoverySecretV1 } from '../crypto/accountPqEnrollment.js';
import { createAccountPqCurrentBindingSigningInput } from '../crypto/accountPqCurrentBinding.js';
import { deriveAccountContentRootV2, deriveAccountXWingSeedV1 } from '../crypto/keyDerivation.js';
import { createXWingDraft11Recipient, loadXWingDraft11 } from '../crypto/xWingDraft11.js';
import { openEncryptedDataKeyEnvelopeV1, sealEncryptedDataKeyEnvelopeV1 } from '../crypto/encryptedDataKeyEnvelopeV1.js';
import { ENCRYPTED_DATA_KEY_OTHER_TAG, ENCRYPTED_DATA_KEY_SELF_TAG, readEncryptedDataKeyEnvelopeV1Base64Tag } from '../crypto/encryptedDataKeyEnvelopeFormatV1.js';
import { computeContentPublicKeyFingerprint } from '../machines/identity/contentPublicKeyFingerprint.js';
import { ResourceAccessRecipientCensusV1Schema, ResourceRecipientKeyEnvelopeCommitInputV1Schema } from './resourceGrantAccessV1.js';
import { refreshOwnResourceKeyCopyV1, resolveVerifiedResourceRecipientV1, runResourceRecipientKeyPreparationV1, summarizeResourceRecipientReadinessV1 } from './resourceRecipientKeyPreparationV1.js';
import { AccountRecipientEnvelopeUnavailableReasonSchema } from '../account/encryptionMode.js';
import { TaskRecipientReadinessV1Schema } from '../todos/taskResourceV1.js';

const homeId = 'srv_resource-preparation';

async function enrolled(accountId: string) {
  const recoverySecret = randomBytes(32), signingPublic = ed25519.getPublicKey(recoverySecret);
  const contentPublic = x25519.getPublicKey(randomBytes(32));
  const proof = await createFirstAccountPqEnrollmentFromRecoverySecretV1({ accountId, homeId, recoverySecret, randomBytes });
  const row = { recipientAccountId: accountId, signedXWingRecipient: proof, recipientEd25519Pk: proof.binding.ed25519Pk,
    contentKey: { status: 'available' as const, accountSigningPublicKey: bytesToHex(signingPublic),
      contentPublicKey: encodeBase64(contentPublic), contentPublicKeySignature: encodeBase64(signAccountContentKeyBindingV1({
        accountSigningSecretKey: new Uint8Array([...recoverySecret, ...signingPublic]), contentPublicKey: contentPublic })) },
    contentPublicKeyFingerprint: computeContentPublicKeyFingerprint(createAccountPqCurrentBindingSigningInput(proof.binding)),
    encryptedDataKey: null, recipientContentPublicKeyFingerprint: null };
  return { row, contentPublic, recipient: await createXWingDraft11Recipient(deriveAccountXWingSeedV1(deriveAccountContentRootV2(recoverySecret))) };
}

async function fixture() {
  const [owner, peer] = await Promise.all([enrolled('owner'), enrolled('peer')]);
  const dataKey = randomBytes(32);
  const ownerEnvelope = encodeBase64(sealEncryptedDataKeyEnvelopeV1({ purpose: 'discussion', suite: 'legacy', dataKey, recipientPublicKey: owner.contentPublic, randomBytes }));
  const census = { ...ResourceAccessRecipientCensusV1Schema.parse({ ownerAccountId: 'owner', access: 'owner', encryptionMode: 'e2ee',
    dataEncryptionKey: ownerEnvelope, callerDataEncryptionKey: ownerEnvelope, recipients: [owner.row, peer.row],
  }), discussionId: 'discussion' };
  return { dataKey, peerRecipient: peer.recipient, ownerEnvelope, census };
}

import { sealCurrentSessionAccountRecipientV1 } from '../sessions/encryption/prepareSessionDataKeyEnvelopeItemV1.js';

describe('shared resource key-holder preparation', () => {
  it('uses the sealing Account’s own custody for a Session recipient', async () => {
    const [current, local] = await Promise.all([enrolled('owner'), enrolled('owner')]);
    const input = {
      currentRecipient: current.row, homeId, accountId: 'owner', randomBytes, sessionDataKey: randomBytes(32),
      actor: { accountId: 'owner', readXWingPublicKey: async () => local.recipient.publicKey },
    };
    await expect(sealCurrentSessionAccountRecipientV1(input)).resolves.toEqual({ kind: 'invalid_binding' });
  });
  it.each(['account', undefined] as const)('preserves Account authorship through an own-key refresh (%s)', async authoredBy => {
    const { dataKey, ownerEnvelope, census } = await fixture();
    const owner = census.recipients.find(row => row.recipientAccountId === 'owner')!;
    const recipient = await resolveVerifiedResourceRecipientV1({ ...owner, accountId: 'owner', homeId });
    if (!recipient) throw new Error('Expected the verified owner');
    const root = randomBytes(32);
    const sealOwnDataKey = async (key: Uint8Array) =>
      encodeBase64(sealEncryptedDataKeyEnvelopeV1({ purpose: 'artifact', suite: 'self', contentRoot: root, dataKey: key, randomBytes }));
    const refreshed = await refreshOwnResourceKeyCopyV1({ purpose: 'artifact', dataKey, openedDataEncryptionKey: ownerEnvelope, randomBytes,
      ownRecipient: { kind: 'other', recipient }, opensContent: key => Buffer.from(key).equals(dataKey),
      ...(authoredBy ? { authoredBy, sealOwnDataKey } : {}),
      commit: async input => {
        expect(input.expectedDataEncryptionKey).toBe(ownerEnvelope);
        expect(input.recipientKeyEnvelopes.map(row => row.recipientAccountId)).toEqual(['owner']);
        return { appliedRecipientAccountIds: ['owner'], skippedRecipientAccountIds: [] };
      },
    });
    expect(readEncryptedDataKeyEnvelopeV1Base64Tag(refreshed)).toBe(authoredBy ? ENCRYPTED_DATA_KEY_SELF_TAG : ENCRYPTED_DATA_KEY_OTHER_TAG);
    if (authoredBy) expect(openEncryptedDataKeyEnvelopeV1({ envelope: decodeBase64(refreshed), contentRoot: root, purpose: 'artifact' }))
      .toEqual(new Uint8Array(dataKey));
  });

  it('commits nothing on an unchanged open and exactly the new recipient on a membership advance', async () => {
    const { dataKey, ownerEnvelope, census } = await fixture();
    const peer = census.recipients.find(recipient => recipient.recipientAccountId === 'peer')!;
    const current = Array.from({ length: 20 }, (_, index) => ({ ...peer, recipientAccountId: `current-${index}`,
      encryptedDataKey: ownerEnvelope, recipientContentPublicKeyFingerprint: peer.contentPublicKeyFingerprint }));
    const run = async (recipients: typeof census.recipients) => {
      const committed: string[] = [];
      await runResourceRecipientKeyPreparationV1({ purpose: 'discussion', dataKey, openedDataEncryptionKey: ownerEnvelope, homeId, randomBytes, actor: { accountId: 'owner' }, admits: () => true,
        readCensus: async () => ({ ...census, recipients }), validateIdentity: () => {},
        commit: async input => {
          committed.push(...input.recipientKeyEnvelopes.map(row => row.recipientAccountId));
          return { appliedRecipientAccountIds: committed, skippedRecipientAccountIds: [] };
        } });
      return committed;
    };
    await expect(run(current)).resolves.toEqual([]);
    await expect(run([...current, peer])).resolves.toEqual(['peer']);
  });

  it('leaves out an Account the owner did not choose, even with a proof that would refuse the others', async () => {
    const { dataKey, ownerEnvelope, census } = await fixture();
    const peer = census.recipients.find(recipient => recipient.recipientAccountId === 'peer')!;
    // The Home alone lists this one, with a proof that belongs to somebody else.
    const listed = { ...peer, recipientAccountId: 'listed' };
    const committed: string[] = [];
    const run = (admits: (accountId: string) => boolean) => runResourceRecipientKeyPreparationV1({ purpose: 'discussion', dataKey,
      openedDataEncryptionKey: ownerEnvelope, homeId, randomBytes, actor: { accountId: 'owner' }, admits, readCensus: async () => ({ ...census, recipients: [listed, peer] }), validateIdentity: () => {},
      commit: async input => {
        committed.push(...input.recipientKeyEnvelopes.map(row => row.recipientAccountId));
        return { appliedRecipientAccountIds: committed, skippedRecipientAccountIds: [] };
      } });
    await expect(run(accountId => accountId === 'peer')).resolves.toMatchObject({ appliedRecipientAccountIds: ['peer'] });
    expect(committed).toEqual(['peer']);
    await expect(run(() => false)).resolves.toEqual({ appliedRecipientAccountIds: [], skippedRecipientAccountIds: [] });
    expect(committed).toEqual(['peer']);
  });

  it("seals the caller's own copy only to the key this device holds", async () => {
    const { dataKey, ownerEnvelope, census, peerRecipient } = await fixture();
    const other = await enrolled('peer');
    const committed: string[] = [];
    const run = (peer: (typeof census.recipients)[number]) => runResourceRecipientKeyPreparationV1({ purpose: 'discussion', dataKey,
      openedDataEncryptionKey: ownerEnvelope, homeId, randomBytes, admits: () => true,
      actor: { accountId: 'peer', readXWingPublicKey: async () => peerRecipient.publicKey },
      readCensus: async () => ({ ...census, recipients: [peer] }), validateIdentity: () => {},
      commit: async input => {
        committed.push(...input.recipientKeyEnvelopes.map(row => row.recipientAccountId));
        return { appliedRecipientAccountIds: committed, skippedRecipientAccountIds: [] };
      } });
    await expect(run(other.row)).rejects.toMatchObject({ code: 'recipient_key_unavailable', reason: 'encryption_inconsistent' });
    expect(committed).toEqual([]);
    await run(census.recipients.find(row => row.recipientAccountId === 'peer')!);
    expect(committed).toEqual(['peer']);
  });

  it('never seals to a recipient key whose binding does not verify', async () => {
    const { dataKey, ownerEnvelope, census } = await fixture();
    const peer = census.recipients.find(recipient => recipient.recipientAccountId === 'peer')!;
    const proof = peer.signedXWingRecipient!;
    const forged = { ...peer, signedXWingRecipient: { ...proof,
      possessionSignature: encodeBase64(new Uint8Array(decodeBase64(proof.possessionSignature, 'base64url').length), 'base64url') } };
    await expect(runResourceRecipientKeyPreparationV1({ purpose: 'discussion', dataKey, openedDataEncryptionKey: ownerEnvelope, homeId, randomBytes, actor: { accountId: 'owner' }, admits: () => true,
      readCensus: async () => ({ ...census, recipients: [forged] }), validateIdentity: () => {},
      commit: async () => { throw new Error('A forged binding must not commit'); },
    })).rejects.toMatchObject({ code: 'recipient_key_unavailable', reason: 'encryption_inconsistent' });
  });

  it('summarizes projected recipient facts without collapsing mixed collective readiness', async () => {
    const { census, ownerEnvelope } = await fixture();
    const peer = census.recipients.find(recipient => recipient.recipientAccountId === 'peer')!;
    const recipients = ResourceAccessRecipientCensusV1Schema.shape.recipients.parse([
      { ...peer, recipientAccountId: 'ready', encryptedDataKey: ownerEnvelope,
        recipientContentPublicKeyFingerprint: peer.contentPublicKeyFingerprint },
      { ...peer, recipientAccountId: 'pending' },
      ...AccountRecipientEnvelopeUnavailableReasonSchema.options.map(reason => ({
        recipientAccountId: reason, contentKey: { status: 'unavailable', reason }, contentPublicKeyFingerprint: null,
        encryptedDataKey: null, recipientContentPublicKeyFingerprint: null,
      })),
    ]);
    expect(TaskRecipientReadinessV1Schema.parse(summarizeResourceRecipientReadinessV1('e2ee', recipients))).toEqual({ readyCount: 1, pendingCount: 1,
      unavailableCounts: { plain_account: 1, encryption_setup_required: 1, encryption_inconsistent: 1 } });
    expect(TaskRecipientReadinessV1Schema.parse(summarizeResourceRecipientReadinessV1('plain', recipients))).toEqual({ readyCount: recipients.length, pendingCount: 0,
      unavailableCounts: { plain_account: 0, encryption_setup_required: 0, encryption_inconsistent: 0 } });
  });
  it('seals the exact Discussion key for verified grantees and commits the captured owner-key fence', async () => {
    const { dataKey, peerRecipient, ownerEnvelope, census } = await fixture();
    const kem = await loadXWingDraft11();
    const result = await runResourceRecipientKeyPreparationV1({ purpose: 'discussion', dataKey, openedDataEncryptionKey: ownerEnvelope, homeId, randomBytes, actor: { accountId: 'owner' }, admits: () => true,
      readCensus: async () => census,
      validateIdentity: current => { expect(current.discussionId).toBe('discussion'); },
      commit: async input => {
        expect(ResourceRecipientKeyEnvelopeCommitInputV1Schema.parse(input)).toEqual(input);
        expect(input.expectedDataEncryptionKey).toBe(ownerEnvelope);
        expect(input.recipientKeyEnvelopes.map(row => row.recipientAccountId)).toEqual(['peer']);
        expect(openEncryptedDataKeyEnvelopeV1({ envelope: decodeBase64(input.recipientKeyEnvelopes[0]!.encryptedDataKey),
          recipient: peerRecipient, purpose: 'discussion', kem })).toEqual(new Uint8Array(dataKey));
        return { appliedRecipientAccountIds: ['peer'], skippedRecipientAccountIds: [] };
      },
    });
    expect(result).toEqual({ appliedRecipientAccountIds: ['peer'], skippedRecipientAccountIds: [] });
  });

  it('refuses stale caller custody and cancellation before any commit', async () => {
    const { dataKey, ownerEnvelope, census } = await fixture();
    let committed = false;
    const params = { purpose: 'discussion' as const, dataKey, openedDataEncryptionKey: ownerEnvelope, homeId, randomBytes, actor: { accountId: 'owner' }, admits: () => true,
      readCensus: async () => census, validateIdentity: () => {},
      commit: async () => { committed = true; return { appliedRecipientAccountIds: [], skippedRecipientAccountIds: [] }; } };
    await expect(runResourceRecipientKeyPreparationV1({ ...params, openedDataEncryptionKey: 'previous-envelope' }))
      .rejects.toMatchObject({ code: 'resource_data_key_changed' });
    const controller = new AbortController();
    await expect(runResourceRecipientKeyPreparationV1({ ...params, signal: controller.signal,
      readCensus: async () => { controller.abort(); return census; } })).rejects.toMatchObject({ name: 'AbortError' });
    expect(committed).toBe(false);
  });
});
