import { computeAccountPqBindingDigest, type AccountPqCurrentBindingProof } from '@happier-dev/protocol/crypto/accountPqCurrentBinding';
import { sealRestrictedWorkflowRunDeliveryV1, type RestrictedWorkflowFirstStart } from '@happier-dev/protocol/automations/automationArmedWorkflowMaterialV1';
import { readDueStartSignIns } from '@/daemon/connectedServices/sessionGrants/lendConnectedAccounts';
import { useTeamArmedWorkflowFirstStart } from '@/daemon/workflows/restrictedWorkflowRunClaimPlaintext';
import { randomBytes } from 'node:crypto';

import type { AccountArmedWorkflowGrantV1, ArmedWorkflowRunFrozenInputsV1 } from '@happier-dev/protocol/automations/automationApiV3';
import { deriveAccountXWingSeedV1 } from '@happier-dev/protocol/crypto/keyDerivation';
import { createXWingDraft11Recipient } from '@happier-dev/protocol/crypto/xWingDraft11';
import {
  readVerifiedMachineInstallationPairingCandidateV1, sealMachineInstallationKeySelfBindingV1, signMachineInstallationBindingV2, signMachineInstallationBindingV3,
  verifyMachineInstallationBindingV1, type MachineInstallationBindingPayloadV1,
  type MachineInstallationPublicFactsV1,
} from '@happier-dev/protocol/machines/identity/machineInstallationBindingV1';

import { resolveCliAccountScopedCryptoMaterial } from '@/auth/accountScopedCryptoMaterial';
import { readInstallationXWingPublicKey } from '@/daemon/identity/readInstallationXWingPublicKey';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { readMachineRegistration } from '@/daemon/machineIdentity/machineRegistrationStore';
import { readPairedInstallationBinding } from '@/daemon/machineIdentity/pairedInstallationBinding';
import { readAccountE2eeCustody, type StoredCredentials } from '@/persistence';
import { ManagedMachineControllerError } from './controllerErrors';

/** The new computer seals its content key to this recipient: it has to be the Account this computer holds. */
async function holdsAccountXWingRecipient(contentRoot: Uint8Array, publicKey: string): Promise<boolean> {
  const seed = deriveAccountXWingSeedV1(contentRoot);
  try {
    const recipient = await createXWingDraft11Recipient(seed);
    recipient.secretKey.fill(0);
    return Buffer.from(recipient.publicKey).toString('base64url') === publicKey;
  } finally {
    seed.fill(0);
  }
}

/**
 * This paired Full computer signs for the Restricted computer it creates, with its own installation key.
 * The new computer never holds the Account's keys, so this one also seals which keys the person's devices may trust.
 */
export async function signManagedEnrollmentInstallation(input: Readonly<{
  homeId: string; accountId: string; machineId: string; accountMlDsa65Pk: string; accountXWingPk: string;
  installation: MachineInstallationPublicFactsV1; credentials: StoredCredentials;
  controller: Readonly<{ machineId: string; installationId: string }>;
}>) {
  const { homeId, accountId, machineId, accountMlDsa65Pk, installation, credentials, controller } = input;
  const contentRoot = readAccountE2eeCustody(credentials) === 'active'
    ? resolveCliAccountScopedCryptoMaterial(credentials, 'exclude')?.contentRoot : undefined;
  const identity = readInstallationIdentityIfExistsSync();
  const approver = identity?.installationId === controller.installationId ? await readPairedInstallationBinding({
    machineId: controller.machineId, accountId, installation: identity,
    installationXWingPublicKey: await readInstallationXWingPublicKey(identity) }) : undefined;
  if (!identity || !contentRoot || approver?.v !== 1 || !await holdsAccountXWingRecipient(contentRoot, input.accountXWingPk)) {
    throw new ManagedMachineControllerError('controller_pairing_required');
  }
  const expected = { v: 1 as const, homeId, accountId, machineId, ...installation };
  const secretKey = Buffer.from(identity.privateKey, 'base64url');
  let installationBinding;
  try {
    installationBinding = signMachineInstallationBindingV3({ payload: expected, approver, approverEd25519SecretKey: secretKey });
  } finally {
    secretKey.fill(0);
  }
  // A pairing from before the Account's keys were replaced no longer counts.
  if (!await verifyMachineInstallationBindingV1({ binding: installationBinding, expected, accountMlDsa65Pk })) {
    throw new ManagedMachineControllerError('controller_pairing_required');
  }
  return { installationBinding, installationKeySelfBindingV1: sealMachineInstallationKeySelfBindingV1({ contentRoot, randomBytes, restricted: true,
    target: { homeId, accountId, machineId, installationId: installation.installationId,
      installationPublicKey: Buffer.from(installation.installationEd25519Pk, 'base64url'),
      installationXWingPublicKey: Buffer.from(installation.installationXWingPk, 'base64url') } }) };
}

/** A restricted answer to a waiting computer's sign-in question: this paired computer signs for it, and hands over no Account key. */
export async function signRestrictedPairingAnswer(input: Readonly<{
  homeId: string; accountId: string; credentials: StoredCredentials; accountBinding: AccountPqCurrentBindingProof;
  candidate: unknown; pairingSecret: Uint8Array; terminalPublicKey: Uint8Array;
}>) {
  const { homeId, accountId, credentials, accountBinding: { binding } } = input;
  const waiting = readVerifiedMachineInstallationPairingCandidateV1({ ...input, homeId, accountId });
  const registration = await readMachineRegistration();
  const machineId = registration.machineIdByAccountId?.[accountId] ?? registration.machineId;
  const installationId = readInstallationIdentityIfExistsSync()?.installationId;
  if (!waiting || binding.homeId !== homeId || binding.accountId !== accountId || !machineId || !installationId) {
    throw new ManagedMachineControllerError('controller_pairing_required');
  }
  const signed = await signManagedEnrollmentInstallation({ homeId, accountId, machineId: waiting.machineId,
    accountMlDsa65Pk: binding.mlDsa65Pk, accountXWingPk: binding.xWingDraft11Pk, credentials, controller: { machineId, installationId },
    installation: { installationId: waiting.installationId, installationEd25519Pk: waiting.installationEd25519Pk,
      installationXWingPk: waiting.installationXWingPk } });
  return { ...signed, accountPqBindingDigest: computeAccountPqBindingDigest(binding) };
}

/** What the person chose for their Actions since they saved it holds for the start that is due now. */
async function readDueLaunchFacts(credentials: StoredCredentials,
  start: Pick<RestrictedWorkflowFirstStart, 'launchFacts'>): Promise<RestrictedWorkflowFirstStart['launchFacts']> {
  if (!start.launchFacts.actionChoices) return start.launchFacts;
  const { bootstrapAccountSettingsContext } = await import('@/settings/accountSettings/bootstrapAccountSettingsContext');
  const { settings } = await bootstrapAccountSettingsContext({ credentials, mode: 'blocking', refresh: 'force', publication: 'invocation' });
  return { ...start.launchFacts, actionChoices: settings.actionsSettingsV1 };
}

/** Open the admitted arm on its paired controller; delegate only this first Run. */
export async function sealManagedEnrollmentRestrictedGrant(input: Readonly<{
  grant: AccountArmedWorkflowGrantV1;
  accountBinding: AccountPqCurrentBindingProof;
  controller: MachineInstallationBindingPayloadV1;
  installationEd25519SecretKey: Uint8Array;
  installationXWingSeed: Uint8Array;
  placement: Readonly<{ runId: string; automationRunId: string; managedId: string; machineId: string }>;
  installation: MachineInstallationPublicFactsV1;
  frozenInputs: ArmedWorkflowRunFrozenInputsV1;
  /** This computer's own sign-in, the grant's Account. */
  lender: Omit<Parameters<typeof readDueStartSignIns>[0], 'accountMode'>;
}>) {
  const { grant, placement, installation, controller } = input;
  const presetId = grant.armingDelegation?.presetId;
  if (!presetId || controller.accountId !== grant.accountId) {
    throw new ManagedMachineControllerError('automation_rearm_required');
  }
  const result = await useTeamArmedWorkflowFirstStart({
    grant, frozenInputs: input.frozenInputs,
    teamController: { presetId, installation: controller, requesterBinding: input.accountBinding },
    installationEd25519SecretKey: input.installationEd25519SecretKey,
    installationXWingSeed: input.installationXWingSeed, randomBytes,
    use: async (start, { delegation, delegateSigningSeed }) => {
      const scope = {
        homeId: grant.homeId, accountId: grant.accountId, automationId: grant.automationId,
        templateVersion: grant.templateVersion, armingGrantId: grant.armingGrantId, ...placement,
        ...installation,
      };
      const signer = { delegation, delegateSigningSeed, randomBytes, scope };
      const installationBinding = await signMachineInstallationBindingV2(signer);
      if (!installationBinding) throw new ManagedMachineControllerError('automation_rearm_required');
      const [signIns, launchFacts] = await Promise.all([
        readDueStartSignIns({ ...input.lender, accountMode: 'e2ee' }, start), readDueLaunchFacts(input.lender.credentials, start)]);
      const restrictedRunGrant = await sealRestrictedWorkflowRunDeliveryV1({ ...signer, claim: {
        ...start, launchFacts, stepApprovalAccountMlDsa65Pk: input.accountBinding.binding.mlDsa65Pk,
        ...(signIns ? { signIns } : {}),
      } });
      if (!restrictedRunGrant) throw new ManagedMachineControllerError('automation_rearm_required');
      return { installationBinding, restrictedRunGrant };
    },
  });
  if (!result) throw new ManagedMachineControllerError('automation_rearm_required');
  return result;
}
