import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';

import type { AccountScopedBlobKind } from './accountScopedCipherEnvelope.js';

function encodeUtf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function hmacSha512(key: Uint8Array, data: Uint8Array): Uint8Array {
  return hmac(sha512, key, data);
}

type KeyTreeState = Readonly<{ key: Uint8Array; chainCode: Uint8Array }>;

// Adapters encode these labels as UTF-8 before their platform HMAC.
export function keyTreeRootLabel(usage: string): string {
  return `${usage} Master Seed`;
}

export function keyTreeChildLabel(index: string): string {
  return `\0${index}`;
}

function deriveSecretKeyTreeRoot(seed: Uint8Array, usage: string): KeyTreeState {
  const I = hmacSha512(encodeUtf8(keyTreeRootLabel(usage)), seed);
  return { key: I.slice(0, 32), chainCode: I.slice(32) };
}

function deriveSecretKeyTreeChild(chainCode: Uint8Array, index: string): KeyTreeState {
  const I = hmacSha512(chainCode, encodeUtf8(keyTreeChildLabel(index)));
  return { key: I.slice(0, 32), chainCode: I.slice(32) };
}

export function deriveKey(master: Uint8Array, usage: string, path: readonly string[]): Uint8Array {
  let state = deriveSecretKeyTreeRoot(master, usage);
  for (const index of path) {
    state = deriveSecretKeyTreeChild(state.chainCode, index);
  }
  return state.key;
}

export const ACCOUNT_SIGNING_KEY_USAGE_V2 = 'Happier Account Signing';

const encryptedDataKeyPurposes = [
  'session',
  'machine',
  'machine-installation-key-binding',
  'embed-session-recipient-binding',
  'external-action-request',
  'artifact',
  'review',
  'plugin-archive',
  'artifact-provenance',
  'discussion',
  'task',
  'saved-secret',
  'private-label',
  'machine-preset',
  'workflow-run',
  'collection',
  'account-notice',
  'transfer-key',
] as const;

export type EncryptedDataKeyPurpose = typeof encryptedDataKeyPurposes[number];

/** A stored item's key. The two excluded purposes seal one transfer or request and always name its context. */
export type ResourceDataKeyPurpose = Exclude<EncryptedDataKeyPurpose, 'transfer-key' | 'external-action-request'>;

/** Purpose for Account notices and encrypted push content; readers derive the same purpose key. */
export const ACCOUNT_NOTICE_DATA_KEY_PURPOSE = 'account-notice' satisfies EncryptedDataKeyPurpose;

export function isEncryptedDataKeyPurpose(value: unknown): value is EncryptedDataKeyPurpose {
  return encryptedDataKeyPurposes.some(purpose => purpose === value);
}

export type AccountScopedCipherKindV2 =
  | AccountScopedBlobKind
  | 'raw_kv'
  | 'settings_secret_string';

function requireKeyBytes(key: Uint8Array): void {
  if (key.byteLength !== 32) throw new RangeError('Expected a 32-byte key');
}

export function deriveAccountContentRootV2(recoverySecret: Uint8Array): Uint8Array {
  requireKeyBytes(recoverySecret);
  return deriveKey(recoverySecret, 'Happier Content Root', ['v2']);
}

export function deriveAccountSigningSeedV2(recoverySecret: Uint8Array): Uint8Array {
  requireKeyBytes(recoverySecret);
  return deriveKey(recoverySecret, ACCOUNT_SIGNING_KEY_USAGE_V2, ['v2']);
}

function deriveContentRootChild(contentRoot: Uint8Array, label: string): Uint8Array {
  requireKeyBytes(contentRoot);
  return hmacSha512(contentRoot, encodeUtf8(label)).slice(0, 32);
}

export function deriveDataKeySelfWrappingKeyV1(
  contentRoot: Uint8Array,
  purpose: EncryptedDataKeyPurpose,
): Uint8Array {
  return deriveContentRootChild(contentRoot, `happier:dek-self:v1:${purpose}`);
}

export function deriveAccountXWingSeedV1(contentRoot: Uint8Array): Uint8Array {
  return deriveContentRootChild(contentRoot, 'happier:xwing:account:v1');
}

/** A holder of a Run or Session key can derive the key for that parent's exact child Session. */
export function deriveChildSessionDataKeyV1(parentDataKey: Uint8Array, sessionId: string): Uint8Array {
  requireKeyBytes(parentDataKey);
  return hkdf(sha256, parentDataKey, undefined, encodeUtf8(`happier:child-session-data-key:v1\0${sessionId}`), 32);
}

/** Fixed bytes for one Workflow step's Session start, so repeating the step repeats the same start. */
export function deriveWorkflowStepSessionSeedV1(runDataKey: Uint8Array, creationKey: string, purpose: string, length: number): Uint8Array {
  requireKeyBytes(runDataKey);
  return hkdf(sha256, runDataKey, undefined, encodeUtf8(`happier:workflow-step-session:v1\0${purpose}\0${creationKey}`), length);
}

/** Shows that a saved start holds this one Action. It says nothing about the start's other Actions. */
export function deriveArmedActionKeyV1(armKeySeed: Uint8Array, actionId: string): Uint8Array {
  requireKeyBytes(armKeySeed);
  return hkdf(sha256, armKeySeed, undefined, encodeUtf8(`happier:armed-action-key:v1\0${actionId}`), 32);
}

/** Seals the owner facts of a parent's child Session until the owner's own device rewrites them with its own key. */
export function deriveChildSessionOwnerFactsRootV1(parentDataKey: Uint8Array, sessionId: string): Uint8Array {
  requireKeyBytes(parentDataKey);
  return hkdf(sha256, parentDataKey, undefined, encodeUtf8(`happier:child-session-owner-facts:v1\0${sessionId}`), 32);
}

/** The pair another person's name for commits is sealed to: only the computer that runs this Session can derive it. */
export function deriveSessionGitIdentitySeedV1(input: Readonly<{ installationPrivateKey: Uint8Array; homeId: string; sessionId: string }>): Uint8Array {
  return hkdf(sha256, input.installationPrivateKey, undefined,
    encodeUtf8(JSON.stringify(['happier:session-git-identity:v1', input.homeId, input.sessionId])), 32);
}

type ArmedWorkflowRunScopeV1 = Readonly<{
  homeId: string; accountId: string; automationId: string;
}>;

export function deriveArmedWorkflowRunKeySeedV1(contentRoot: Uint8Array, scope: ArmedWorkflowRunScopeV1 & Readonly<{ machineId?: string }>): Uint8Array {
  const { homeId, accountId, automationId, machineId } = scope;
  const root = deriveContentRootChild(contentRoot, machineId === undefined ? 'happier:home-armed-run-key:v1' : 'happier:armed-run-key:v1');
  try {
    const path = [homeId, accountId, automationId];
    if (machineId !== undefined) path.push(machineId);
    return deriveKey(root, 'Happier armed Workflow', path);
  } finally {
    root.fill(0);
  }
}

export function deriveArmedWorkflowRunKeyV1(seed: Uint8Array, scope: ArmedWorkflowRunScopeV1 & Readonly<{ runId: string }>): Uint8Array {
  const { homeId, accountId, automationId, runId } = scope;
  return deriveKey(seed, 'Happier armed Workflow Run', [homeId, accountId, automationId, runId]);
}

/**
 * What one Run on another person's computer needs to seal its questions to the person who started it. Only the person's
 * own devices can derive it; it opens no other Run's questions.
 */
export function deriveWorkflowRunQuestionKeyV1(contentRoot: Uint8Array, run: Readonly<{ homeId: string; runId: string }>): Uint8Array {
  const root = deriveContentRootChild(contentRoot, 'happier:workflow_question_root:v1');
  try {
    return hkdf(sha256, root, undefined, encodeUtf8(JSON.stringify(['happier:workflow_question_run:v1', run.homeId, run.runId])), 32);
  } finally {
    root.fill(0);
  }
}

export function deriveRunStartChoicesReceiptKeyV1(contentRoot: Uint8Array, scope: Readonly<{
  serverIdentityId: string; accountId: string; installationId: string; runId: string;
}>): Uint8Array {
  return deriveContentRootChild(contentRoot, `happier:run_start_choices_receipt:v1:${JSON.stringify([
    scope.serverIdentityId, scope.accountId, scope.installationId, scope.runId,
  ])}`);
}

/** The key of one question of that Run and of its answer. */
export function deriveWorkflowQuestionDataKeyV1(runQuestionKey: Uint8Array, questionId: string): Uint8Array {
  requireKeyBytes(runQuestionKey);
  return hkdf(sha256, runQuestionKey, undefined, encodeUtf8(JSON.stringify(['happier:workflow_question:v1', questionId])), 32);
}

/** Signs what the person lets a limited API token do; see `embedSessionRecipientBindingV2`. */
export function deriveApiTokenPermissionSigningSeedV1(contentRoot: Uint8Array): Uint8Array {
  return deriveContentRootChild(contentRoot, 'happier:api-token-permission:v1');
}

/**
 * The key of a deployment record that the owner's computer writes for another person. It is sealed to that person, and
 * only the owner's own devices can derive it again. The Home picks the record's id, so the key names its Environment too.
 */
export function deriveDeploymentReceiptDataKeyV1(contentRoot: Uint8Array, receipt: Readonly<{ environmentId: string; artifactId: string }>): Uint8Array {
  const root = deriveContentRootChild(contentRoot, 'happier:deployment_receipt_root:v1');
  try {
    return hkdf(sha256, root, undefined, encodeUtf8(JSON.stringify(['happier:deployment_receipt:v1', receipt.environmentId, receipt.artifactId])), 32);
  } finally {
    root.fill(0);
  }
}

/** The key the person's app proves a remote assistant consent with; see `remoteAssistantConsentProof`. */
export function deriveRemoteAssistantConsentKeyV1(contentRoot: Uint8Array): Uint8Array {
  return deriveContentRootChild(contentRoot, 'happier:remote_assistant_consent:v1');
}

export function deriveAccountScopedCipherKeyV2(
  contentRoot: Uint8Array,
  kind: AccountScopedCipherKindV2,
): Uint8Array {
  return deriveContentRootChild(contentRoot, `happier:account_scoped_v2:${kind}`);
}
