import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { createXWingDraft11Recipient, loadXWingDraft11 } from '@happier-dev/protocol/crypto/xWingDraft11';
import type { MachineInstallationIdentityV1 } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { loadInstallationKeysV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { openExternalActionRequesterAccountContextV1, openManagedControllerActionCodecV1,
  type InstallationRecipientV1, type InstallationXWingOpenerV1, type ManagedControllerOpenedActionCodec } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';

import { readInstallationXWingPublicKey } from '@/daemon/identity/readInstallationXWingPublicKey';
import { readOrCreateInstallationXWingSeed } from '@/daemon/identity/store';

const ED25519_PUBLIC_KEY_BYTES = 32;

type InstalledKeys = Readonly<{ installationId: string; installationPrivateKey: Uint8Array }>;

/** The one place this computer opens what was sealed to it, with the X-Wing key it holds. */
export async function withInstallationXWing<T>(installation: InstalledKeys,
  open: (installationXWing: InstallationXWingOpenerV1) => T): Promise<T> {
  return withInstallationXWingIdentity({ installationId: installation.installationId,
    publicKey: encodeBase64(installation.installationPrivateKey.subarray(-ED25519_PUBLIC_KEY_BYTES), 'base64url') }, open);
}

export async function withInstallationXWingIdentity<T>(installation: Pick<MachineInstallationIdentityV1, 'installationId' | 'publicKey'>,
  open: (installationXWing: InstallationXWingOpenerV1) => T): Promise<T> {
  const seed = await readOrCreateInstallationXWingSeed(installation);
  try {
    const recipient = await createXWingDraft11Recipient(seed);
    try {
      return open({ recipient, kem: await loadXWingDraft11() });
    } finally { recipient.secretKey.fill(0); }
  } finally { seed.fill(0); }
}

/** This computer as the recipient of its own box. It reads both keys itself, so nobody has to name them. */
export async function readOwnInstallationRecipient(
  installation: Pick<MachineInstallationIdentityV1, 'installationId' | 'publicKey'>): Promise<InstallationRecipientV1> {
  return await loadInstallationKeysV1({ installationPublicKey: installation.publicKey,
    installationXWingPublicKey: await readInstallationXWingPublicKey(installation) });
}

/** Opens a controller packet on the installation it names. */
export async function openInstalledControllerCodec(
  input: Omit<Parameters<typeof openManagedControllerActionCodecV1>[0], 'authorization' | 'installationXWing' | 'includeInvocation'>
    & InstalledKeys & Readonly<{ authorization: ExternalActionExecutionAuthorizationV1 }>,
): Promise<ManagedControllerOpenedActionCodec | null> {
  return await withInstallationXWing(input, installationXWing =>
    openManagedControllerActionCodecV1({ ...input, includeInvocation: true, installationXWing }));
}

/** Opens a requester's sign-in packet on the installation it names. */
export async function openInstalledRequesterAccountContext(
  input: Omit<Parameters<typeof openExternalActionRequesterAccountContextV1>[0], 'authorization' | 'installationXWing' | 'includeInvocation'>
    & InstalledKeys & Readonly<{ authorization: ExternalActionExecutionAuthorizationV1 }>,
) {
  return await withInstallationXWing(input, installationXWing =>
    openExternalActionRequesterAccountContextV1({ ...input, includeInvocation: true, installationXWing }));
}
