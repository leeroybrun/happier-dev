import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod/mini';
import type { SocketRpcContent } from '@happier-dev/sync-client';
import { WorkspaceSyncSourceWriterTargetRoutingV1Schema, WorkspaceSyncSourceRoutingV1Schema,
  WorkspaceSyncTargetRoutingV1Schema, type WorkspaceSyncTargetRoutingV1,
  WorkspaceSyncSeedRoutingV1Schema, type WorkspaceSyncSeedRoutingV1,
  type WorkspaceSyncSourceWriterTargetRoutingV1, type WorkspaceSyncSourceRoutingV1 } from '@happier-dev/protocol/socketRpc';
import { DeploymentChildExecutionProofV1Schema, type DeploymentChildExecutionProofV1 } from '@happier-dev/protocol/deployments/deploymentChildExecutionProofV1';
import { DeploymentChildRoutingV1Schema, type DeploymentChildRoutingV1 } from '@happier-dev/protocol/deployments/deploymentChildRoutingV1';
import type { MachineInstallationIdentityV1, MachineInstallationPublicIdentityV1 } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { assertExecutorKeyPinnedV1, type InstallationKeyPinV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { decodeBase64, encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { deriveBoxPublicKeyFromEd25519PublicKey, deriveBoxPublicKeyFromSeed, deriveBoxSecretKeyFromSeed,
  openBoxBundleWithSecretKey, sealBoxBundle, isValidBoxBundlePublicKey } from '@happier-dev/protocol/crypto/boxBundle';

/** A deployment step names its signed step here, and an image copy its step and image; their computers can belong to different people too. */
type InstalledWorkspaceRouting = WorkspaceSyncSourceWriterTargetRoutingV1 | WorkspaceSyncSourceRoutingV1 | WorkspaceSyncSeedRoutingV1 | WorkspaceSyncTargetRoutingV1
  | DeploymentChildExecutionProofV1 | DeploymentChildRoutingV1;

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder();
const WORKSPACE_SYNC_REQUEST_KIND = 'workspace_sync_target_request_v1';

let cachedSchemas: ReturnType<typeof buildSchemas> | undefined;

function buildSchemas() {
  const recipient = { v: z.literal(1), machineId: z.string().check(z.minLength(1)), installationId: z.string().check(z.minLength(1)) };
  const installedRouting = z.union([WorkspaceSyncSourceWriterTargetRoutingV1Schema, WorkspaceSyncSourceRoutingV1Schema,
    WorkspaceSyncSeedRoutingV1Schema, WorkspaceSyncTargetRoutingV1Schema, DeploymentChildExecutionProofV1Schema, DeploymentChildRoutingV1Schema]);
  return {
    requestEnvelope: z.strictObject({ ...recipient, kind: z.literal('workspace_sync_target_request_v1'), ciphertext: z.string().check(z.minLength(1)) }),
    responseEnvelope: z.strictObject({ ...recipient, kind: z.literal('workspace_sync_target_response_v1'), ciphertext: z.string().check(z.minLength(1)) }),
    requestContent: z.strictObject({ ...recipient, kind: z.literal('workspace_sync_target_request_v1'), method: z.string().check(z.minLength(1)),
      routing: installedRouting, replyPublicKey: z.string().check(z.minLength(1)), rpc: z.unknown() }),
    responseContent: z.strictObject({ ...recipient, kind: z.literal('workspace_sync_target_response_v1'), method: z.string().check(z.minLength(1)),
      routing: installedRouting, rpc: z.unknown() }),
  };
}

function getSchemas() {
  cachedSchemas ??= buildSchemas();
  return cachedSchemas;
}

const entropy = (length: number) => new Uint8Array(randomBytes(length));

/** Only this new private carrier selects installed-key decoding; ordinary Account RPC is unchanged. */
export function isWorkspaceSyncTargetInstalledContent(value: unknown): boolean {
  if (typeof value !== 'string' || !value.includes(WORKSPACE_SYNC_REQUEST_KIND)) return false;
  try {
    const parsed: unknown = JSON.parse(value);
    return !!parsed && typeof parsed === 'object' && 'kind' in parsed && parsed.kind === WORKSPACE_SYNC_REQUEST_KIND;
  } catch { return false; }
}

/** One reply key per call; no destination Account key or retained transport cache. */
export function createWorkspaceSyncTargetContent(input: Readonly<{
  destination: MachineInstallationPublicIdentityV1;
  method: string;
  routing: InstalledWorkspaceRouting;
  /** From the destination Machine content this computer opened; see `readExecutorKeyPinFromMachineContentV1`. */
  executorKeyPin?: InstallationKeyPinV1 | null | undefined;
}>): SocketRpcContent {
  const installationPublicKey = decodeBase64(input.destination.installationPublicKey, 'base64url');
  assertExecutorKeyPinnedV1({ machineId: input.destination.machineId, installationPublicKey, executorKeyPin: input.executorKeyPin });
  const replySeed = entropy(32);
  const replyPublicKeyBase64 = encodeBase64(deriveBoxPublicKeyFromSeed(replySeed), 'base64url');
  const replySecretKey = deriveBoxSecretKeyFromSeed(replySeed);
  const destination = { machineId: input.destination.machineId, installationId: input.destination.installationId };
  const publicKey = deriveBoxPublicKeyFromEd25519PublicKey(installationPublicKey);
  const { requestContent, responseEnvelope, responseContent } = getSchemas();
  return { mode: 'e2ee', cipher: {
    encryptRaw: async rpc => JSON.stringify({ v: 1, kind: 'workspace_sync_target_request_v1', ...destination,
      ciphertext: encodeBase64(sealBoxBundle({ recipientPublicKey: publicKey, randomBytes: entropy,
        plaintext: UTF8_ENCODER.encode(JSON.stringify(requestContent.parse({ v: 1,
          kind: 'workspace_sync_target_request_v1', ...destination, method: input.method, routing: input.routing,
          replyPublicKey: replyPublicKeyBase64, rpc }))) }), 'base64url') }),
    decryptRaw: async ciphertext => {
      try {
        const outer = responseEnvelope.parse(JSON.parse(ciphertext));
        if (outer.machineId !== destination.machineId || outer.installationId !== destination.installationId) return null;
        const opened = openBoxBundleWithSecretKey({ bundle: decodeBase64(outer.ciphertext, 'base64url'), recipientSecretKey: replySecretKey });
        if (!opened) return null;
        const inner = responseContent.parse(JSON.parse(UTF8_DECODER.decode(opened)));
        return inner.machineId === destination.machineId && inner.installationId === destination.installationId
          && inner.method === input.method && isDeepStrictEqual(inner.routing, input.routing) ? inner.rpc : null;
      } catch { return null; }
    },
  } };
}

/** Captures only the exact verified request's reply recipient; bad boxes never fall back to Account decoding. */
export function openWorkspaceSyncTargetContent(input: Readonly<{
  ciphertext: string;
  installation: MachineInstallationIdentityV1;
  machineId: string;
  method: string;
  routing: InstalledWorkspaceRouting;
}>): SocketRpcContent | null {
  try {
    const { requestEnvelope, requestContent, responseContent } = getSchemas();
    const outer = requestEnvelope.parse(JSON.parse(input.ciphertext));
    if (outer.machineId !== input.machineId || outer.installationId !== input.installation.installationId) return null;
    const installationSecretKey = deriveBoxSecretKeyFromSeed(decodeBase64(input.installation.privateKey, 'base64url').subarray(0, 32));
    const opened = openBoxBundleWithSecretKey({ bundle: decodeBase64(outer.ciphertext, 'base64url'),
      recipientSecretKey: installationSecretKey });
    if (!opened) return null;
    const inner = requestContent.parse(JSON.parse(UTF8_DECODER.decode(opened)));
    if (inner.machineId !== outer.machineId || inner.installationId !== outer.installationId
      || inner.method !== input.method || !isDeepStrictEqual(inner.routing, input.routing)) return null;
    const replyPublicKey = decodeBase64(inner.replyPublicKey, 'base64url');
    if (!isValidBoxBundlePublicKey(replyPublicKey)) return null;
    return { mode: 'e2ee', cipher: {
      decryptRaw: async ciphertext => {
        if (ciphertext === input.ciphertext) return inner.rpc;
        try {
          const frame = requestEnvelope.parse(JSON.parse(ciphertext));
          if (frame.machineId !== outer.machineId || frame.installationId !== outer.installationId) return null;
          const bytes = openBoxBundleWithSecretKey({ bundle: decodeBase64(frame.ciphertext, 'base64url'),
            recipientSecretKey: installationSecretKey });
          if (!bytes) return null;
          const continued = requestContent.parse(JSON.parse(UTF8_DECODER.decode(bytes)));
          return continued.machineId === outer.machineId && continued.installationId === outer.installationId
            && continued.method === input.method && isDeepStrictEqual(continued.routing, input.routing)
            && continued.replyPublicKey === inner.replyPublicKey ? continued.rpc : null;
        } catch { return null; }
      },
      encryptRaw: async rpc => JSON.stringify({ v: 1, kind: 'workspace_sync_target_response_v1',
        machineId: outer.machineId, installationId: outer.installationId,
        ciphertext: encodeBase64(sealBoxBundle({ recipientPublicKey: replyPublicKey, randomBytes: entropy,
          plaintext: UTF8_ENCODER.encode(JSON.stringify(responseContent.parse({ v: 1,
            kind: 'workspace_sync_target_response_v1', machineId: outer.machineId, installationId: outer.installationId,
            method: input.method, routing: input.routing, rpc }))) }), 'base64url') }),
    } };
  } catch { return null; }
}
