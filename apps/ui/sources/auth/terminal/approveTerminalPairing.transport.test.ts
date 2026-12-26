import { describe, expect, it, vi } from 'vitest';
import tweetnacl from 'tweetnacl';
import { computeAccountEncryptionMigrateKeyFingerprintV1 } from '@happier-dev/protocol/account/encryptionKeyFingerprintV1';

import type { HomeEnrollmentTransport } from '@/auth/enrollment/homeEnrollmentTransport';
import { decodeBase64, encodeBase64 } from '@/encryption/base64';
import { deriveRecoveryContentKey } from '@/auth/storage/tokenStorage';
import { deriveAccountMlDsa65PublicKey } from '@happier-dev/protocol/crypto/accountMlDsa65';
import { deriveEd25519KeyPair } from '@happier-dev/protocol/crypto/ed25519';
import { deriveAccountContentRootV2, deriveAccountSigningSeedV2 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createXWingDraft11Recipient } from '@happier-dev/protocol/crypto/xWingDraft11';
import { openTerminalProvisioningV3Response } from '@happier-dev/protocol/crypto/terminalProvisioningV2';
import {
    tagMachineInstallationPairingCandidateV1,
    verifyMachineInstallationBindingV1,
} from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';
import { makeSignedAccountResourceRecipient } from '@/dev/testkit/harness/accountResourceRecipient';
import { createLegacyAccountEncryptionCurrentnessFixture } from '@/dev/testkit/fixtures/accountEncryptionCurrentness';
import { approveTerminalPairing, resolveTerminalPairingCurrentness } from './approveTerminalPairing';

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

describe('approveTerminalPairing transport ownership', () => {
    it.each([200, 404])('requires authenticated Account mode and token-only reader support despite retained keys (mode status %s)', async (modeStatus) => {
        const request = vi.fn(async (path: string) => jsonResponse(
            path === '/v1/account/encryption/currentness' ? { mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 0 }
                : path.startsWith('/v1/auth/request/status') ? { status: 'pending', supportsV2: true }
                    : { success: true },
            path === '/v1/account/encryption/currentness' ? modeStatus : 200,
        ));
        const descriptor = {
            v: 1 as const,
            homeServerIdentityId: 'srv_plain_home',
            canonicalServerUrl: 'https://plain.example.test',
            revision: 1,
            endpoints: [{ kind: 'https' as const, url: 'https://plain.example.test' }],
        };
        const transport = {
            descriptor,
            canonicalServerUrl: descriptor.canonicalServerUrl,
            homeServerIdentityId: descriptor.homeServerIdentityId,
            endpointUrl: descriptor.canonicalServerUrl,
            runtimeOrigin: descriptor.canonicalServerUrl,
            carrier: 'https' as const,
            authenticatedCredentialDestination: { kind: 'https' as const, applicationUrl: descriptor.canonicalServerUrl },
            createRequest: () => request,
            close: async () => {},
        } satisfies HomeEnrollmentTransport;
        const machineKey = new Uint8Array(32).fill(3);
        const approval = approveTerminalPairing({
            target: transport,
            requesterPublicKey: tweetnacl.box.keyPair().publicKey,
            pairingContext: { secret: new Uint8Array(32).fill(7), createdAtMs: 1000, expiresAtMs: 61000 },
            targetCredentials: {
                token: 'plain-account-token',
                custody: 'historical',
                encryption: { machineKey: encodeBase64(machineKey), publicKey: encodeBase64(tweetnacl.box.keyPair.fromSecretKey(machineKey).publicKey) },
            },
            supportsTokenOnly: false,
        });
        if (modeStatus === 404) await expect(approval).rejects.toMatchObject({ code: 'account-encryption-currentness-unavailable' });
        else await expect(approval).rejects.toThrow(/Token-only.*compatible reader/);
        expect(request.mock.calls.some(([path]) => path === '/v1/auth/response')).toBe(false);
    });

    it('never seals encrypted Account material to a pairing relayed by Home', async () => {
        const machineKey = new Uint8Array(32).fill(3);
        const publicKey = tweetnacl.box.keyPair.fromSecretKey(machineKey).publicKey;
        const request = vi.fn(async (path: string) => jsonResponse(
            path === '/v1/account/encryption/currentness' ? { mode: 'e2ee', version: 1, signingKeyFingerprint: null,
                contentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(publicKey), updatedAt: 0 }
                : path.startsWith('/v1/auth/request/status') ? { status: 'pending', supportsV2: true }
                    : { success: true },
        ));
        const descriptor = {
            v: 1 as const, homeServerIdentityId: 'srv_relay_home', canonicalServerUrl: 'https://relay.example.test', revision: 1,
            endpoints: [{ kind: 'https' as const, url: 'https://relay.example.test' }],
        };
        const transport = {
            descriptor, canonicalServerUrl: descriptor.canonicalServerUrl, homeServerIdentityId: descriptor.homeServerIdentityId,
            endpointUrl: descriptor.canonicalServerUrl, runtimeOrigin: descriptor.canonicalServerUrl, carrier: 'https' as const,
            authenticatedCredentialDestination: { kind: 'https' as const, applicationUrl: descriptor.canonicalServerUrl },
            createRequest: () => request, close: async () => {},
        } satisfies HomeEnrollmentTransport;

        await expect(approveTerminalPairing({
            target: transport,
            requesterPublicKey: tweetnacl.box.keyPair().publicKey,
            pairingContext: { secret: new Uint8Array(32).fill(7), createdAtMs: 1_000, expiresAtMs: 61_000 },
            targetCredentials: { token: 'relay-token', encryption: { publicKey: encodeBase64(publicKey),
                machineKey: encodeBase64(machineKey), contentRoot: encodeBase64(new Uint8Array(32).fill(5)) } },
            supportsTokenOnly: true,
            relayedByHome: true,
        })).rejects.toMatchObject({ code: 'account_mode_mismatch' });
        expect(request.mock.calls.some(([path]) => path === '/v1/auth/response')).toBe(false);
    });

    it.each([
        { obsolete: false, admitted: false },
        { obsolete: true, admitted: false },
        { obsolete: false, admitted: true },
    ])('submits approval through the resolved Home transport ($obsolete, $admitted)', async ({ obsolete, admitted }) => {
        const request = vi.fn()
            .mockResolvedValueOnce(jsonResponse({ mode: 'e2ee', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(tweetnacl.box.keyPair.fromSecretKey(new Uint8Array(32).fill(obsolete ? 4 : 3)).publicKey), updatedAt: 0 }));
        if (!admitted) request.mockResolvedValueOnce(jsonResponse({ status: 'pending', supportsV2: true }));
        request.mockResolvedValueOnce(jsonResponse({ success: true }));
        const createRequest = vi.fn(() => request);
        const transport = {
            descriptor: {
                v: 1,
                homeServerIdentityId: 'srv_home_b',
                canonicalServerUrl: 'https://home-b.example.test',
                revision: 1,
                endpoints: [{ kind: 'iroh', endpointId: 'iroh-home-b' }],
            },
            canonicalServerUrl: 'https://home-b.example.test',
            homeServerIdentityId: 'srv_home_b',
            endpointUrl: 'https://home-b.example.test',
            runtimeOrigin: 'http://127.0.0.1:43123',
            carrier: 'iroh',
            authenticatedCredentialDestination: {
                kind: 'iroh',
                endpointId: 'iroh-home-b',
            },
            createRequest,
            close: vi.fn(async () => {}),
        } satisfies HomeEnrollmentTransport;
        const machineKey = new Uint8Array(32).fill(3);
        const publicKey = tweetnacl.box.keyPair.fromSecretKey(machineKey).publicKey;

        const approvalParams = {
            target: transport,
            requesterPublicKey: tweetnacl.box.keyPair().publicKey,
            pairingContext: {
                secret: new Uint8Array(32).fill(7),
                createdAtMs: 1_000,
                expiresAtMs: 61_000,
            },
            targetCredentials: {
                token: 'home-b-token',
                encryption: {
                    publicKey: encodeBase64(publicKey),
                    machineKey: encodeBase64(machineKey),
                    contentRoot: encodeBase64(new Uint8Array(32).fill(5)),
                },
            },
            supportsTokenOnly: false,
        };
        const approval = admitted
            ? approveTerminalPairing({
                ...approvalParams, admittedRequest: {},
                currentness: await resolveTerminalPairingCurrentness(approvalParams),
            })
            : approveTerminalPairing(approvalParams);
        if (obsolete) {
            await expect(approval).rejects.toThrow(/current Account content key/);
            expect(request.mock.calls.map((call) => call[0])).toEqual(['/v1/account/encryption/currentness']);
            return;
        }
        await expect(approval).resolves.toEqual(admitted ? { status: 'approved' } : 'approved');

        expect(createRequest).toHaveBeenCalledWith({ credentials: null });
        expect(request.mock.calls.map((call) => call[0])).toEqual([
            '/v1/account/encryption/currentness',
            ...(admitted ? [] : [expect.stringContaining('/v1/auth/request/status?publicKey=')]),
            '/v1/auth/response',
        ]);
    });

    it.each([[true, true], [true, false], [false, true]])(
        'requires recovery custody for the binding and pin reader support for the pin (custody=%s, pin=%s)',
        async (holdsRecoveryKey, supportsAccountSigningKeyPin) => {
        const recoverySecret = new Uint8Array(32).fill(61);
        const secret = encodeBase64(recoverySecret, 'base64url');
        const contentKey = deriveRecoveryContentKey(secret);
        const requester = tweetnacl.box.keyPair();
        const pairingSecret = new Uint8Array(32).fill(7);
        const { publicKey: xwing } = await createXWingDraft11Recipient(new Uint8Array(32).fill(63));
        const candidate = tagMachineInstallationPairingCandidateV1({
            candidate: {
                v: 1, installationId: 'installation-approved', machineId: 'machine-approved',
                installationEd25519Pk: encodeBase64(deriveEd25519KeyPair(new Uint8Array(32).fill(62)).publicKey, 'base64url'),
                installationXWingPk: encodeBase64(xwing, 'base64url'),
                ...(supportsAccountSigningKeyPin ? { supportsAccountSigningKeyPin: true as const } : {}),
            },
            pairingSecret, terminalPublicKey: requester.publicKey,
        });
        const token = `${btoa(JSON.stringify({ alg: 'none' }))}.${btoa(JSON.stringify({ sub: 'account-approver' }))}.sig`;
        const request = vi.fn(async (path: string, _init?: RequestInit) => jsonResponse(
            path === '/v1/account/encryption/currentness' ? { mode: 'e2ee', version: 1, signingKeyFingerprint: null,
                contentKeyFingerprint: computeAccountEncryptionMigrateKeyFingerprintV1(Buffer.from(contentKey.publicKey, 'base64')), updatedAt: 0 }
                : path.startsWith('/v1/auth/request/status') ? { status: 'pending', supportsV2: true, installationBindingCandidate: candidate }
                    : { success: true, installationBinding: 'stored' },
        ));
        const transport = {
            descriptor: { v: 1, homeServerIdentityId: 'srv_binding_home', canonicalServerUrl: 'https://binding.example.test', revision: 1,
                endpoints: [{ kind: 'https', url: 'https://binding.example.test' }] },
            canonicalServerUrl: 'https://binding.example.test',
            homeServerIdentityId: 'srv_binding_home',
            endpointUrl: 'https://binding.example.test',
            runtimeOrigin: 'https://binding.example.test',
            carrier: 'https',
            authenticatedCredentialDestination: { kind: 'https', applicationUrl: 'https://binding.example.test' },
            createRequest: () => request,
            close: async () => {},
        } satisfies HomeEnrollmentTransport;

        await expect(approveTerminalPairing({
            target: transport,
            requesterPublicKey: requester.publicKey,
            pairingContext: { secret: pairingSecret, createdAtMs: 1_000, expiresAtMs: 61_000 },
            targetCredentials: holdsRecoveryKey ? { token, secret }
                : { token, encryption: { ...contentKey, contentRoot: encodeBase64(deriveAccountContentRootV2(recoverySecret)) } },
            supportsTokenOnly: false,
        })).resolves.toBe('approved');

        const responseCall = request.mock.calls.find(([path]) => path === '/v1/auth/response');
        const body = JSON.parse(String(responseCall?.[1]?.body));
        const opened = openTerminalProvisioningV3Response({
            payload: decodeBase64(body.response), terminalEphemeralPublicKey: requester.publicKey,
            recipientSecretKey: requester.secretKey, pairingSecret, createdAtMs: 1_000, expiresAtMs: 61_000, nowMs: 2_000,
        });
        expect(opened?.type).toBe('dataKey');
        if (!holdsRecoveryKey) {
            expect(body).not.toHaveProperty('installationBinding');
            expect(opened?.accountMlDsa65PublicKey).toBeUndefined();
            return;
        }
        const publicKey = await deriveAccountMlDsa65PublicKey(deriveAccountSigningSeedV2(recoverySecret));
        expect(opened?.accountMlDsa65PublicKey).toEqual(supportsAccountSigningKeyPin ? publicKey : undefined);
        const accountMlDsa65Pk = encodeBase64(publicKey, 'base64url');
        expect(await verifyMachineInstallationBindingV1({
            binding: body.installationBinding, accountMlDsa65Pk,
            expected: {
                v: 1, homeId: 'srv_binding_home', accountId: 'account-approver', machineId: 'machine-approved',
                installationId: candidate.installationId, installationEd25519Pk: candidate.installationEd25519Pk,
                installationXWingPk: candidate.installationXWingPk,
            },
        })).not.toBeNull();
    });

    it.each([['recovery key', true], ['no recovery key', false]] as const)(
        'signs a computer somebody else manages in without the Account key, on a device with %s', async (_name, holdsRecoveryKey) => {
        const recoverySecret = new Uint8Array(32).fill(61);
        const secret = encodeBase64(recoverySecret, 'base64url');
        const contentKey = deriveRecoveryContentKey(secret);
        const contentRoot = deriveAccountContentRootV2(recoverySecret);
        const requester = tweetnacl.box.keyPair();
        const pairingSecret = new Uint8Array(32).fill(7);
        const homeId = 'srv_restricted_home';
        const { publicKey: xwing } = await createXWingDraft11Recipient(new Uint8Array(32).fill(63));
        const candidate = tagMachineInstallationPairingCandidateV1({
            candidate: { v: 1, installationId: 'team-installation', machineId: 'team-guest',
                installationEd25519Pk: encodeBase64(deriveEd25519KeyPair(new Uint8Array(32).fill(62)).publicKey, 'base64url'),
                installationXWingPk: encodeBase64(xwing, 'base64url'), supportsAccountSigningKeyPin: true },
            pairingSecret, terminalPublicKey: requester.publicKey,
        });
        const { projection } = await makeSignedAccountResourceRecipient({ homeId, accountId: 'member', recoverySecret,
            pqSigningSeed: deriveAccountSigningSeedV2(recoverySecret) });
        const currentness = { ...createLegacyAccountEncryptionCurrentnessFixture({ secret: recoverySecret }), ...projection };
        const token = `${btoa(JSON.stringify({ alg: 'none' }))}.${btoa(JSON.stringify({ sub: 'member' }))}.sig`;
        const request = vi.fn(async (path: string, _init?: RequestInit) => jsonResponse(
            path === '/v1/account/encryption/currentness' ? currentness
                : path.startsWith('/v1/auth/request/status') ? { status: 'pending', supportsV2: true, installationBindingCandidate: candidate }
                    : { success: true, installationBinding: 'stored' }));
        const url = 'https://restricted.example.test';
        const transport = {
            descriptor: { v: 1, homeServerIdentityId: homeId, canonicalServerUrl: url, revision: 1, endpoints: [{ kind: 'https', url }] },
            canonicalServerUrl: url, homeServerIdentityId: homeId, endpointUrl: url, runtimeOrigin: url, carrier: 'https',
            authenticatedCredentialDestination: { kind: 'https', applicationUrl: url }, createRequest: () => request, close: async () => {},
        } satisfies HomeEnrollmentTransport;
        const managed = { homeId, managedId: 'team-computer' };
        const approval = approveTerminalPairing({
            target: transport, requesterPublicKey: requester.publicKey, supportsTokenOnly: false,
            pairingContext: { secret: pairingSecret, createdAtMs: 1_000, expiresAtMs: 61_000 },
            targetCredentials: holdsRecoveryKey ? { token, secret }
                : { token, encryption: { ...contentKey, contentRoot: encodeBase64(contentRoot) } },
            restrictedManagedMachine: managed,
        });
        if (!holdsRecoveryKey) {
            // Nothing is sent: no answer with the key takes the place of the one this device can't sign.
            await expect(approval).rejects.toMatchObject({ code: 'controller_pairing_required' });
            expect(request.mock.calls.some(([path]) => path === '/v1/auth/response')).toBe(false);
            return;
        }
        await expect(approval).resolves.toBe('approved');
        const body = JSON.parse(String(request.mock.calls.find(([path]) => path === '/v1/auth/response')?.[1]?.body));
        expect(body).toMatchObject({ responseKind: 'restricted', accessClass: 'restricted',
            admittedManagedMachine: { ...managed, installationKeySelfBindingV1: expect.any(String) } });
        expect(body).not.toHaveProperty('authorizeUnattendedTeamAccess');
        const answer = { payload: decodeBase64(body.response), terminalEphemeralPublicKey: requester.publicKey,
            recipientSecretKey: requester.secretKey, pairingSecret, createdAtMs: 1_000, expiresAtMs: 61_000, nowMs: 2_000 };
        const opened = openTerminalProvisioningV3Response({ ...answer, supportsRestrictedMachine: true });
        expect(opened).toEqual({ type: 'restricted', accountPqBindingDigest: expect.any(Uint8Array) });
        const accountMlDsa65Pk = encodeBase64(await deriveAccountMlDsa65PublicKey(deriveAccountSigningSeedV2(recoverySecret)), 'base64url');
        expect(await verifyMachineInstallationBindingV1({ binding: body.installationBinding, accountMlDsa65Pk,
            expected: { v: 1, homeId, accountId: 'member', machineId: 'team-guest', installationId: candidate.installationId,
                installationEd25519Pk: candidate.installationEd25519Pk, installationXWingPk: candidate.installationXWingPk } })).not.toBeNull();
    });
});
