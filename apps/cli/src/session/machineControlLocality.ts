import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspacePathSpellingV1';
import type { RetainedSessionWorkspace } from '@/workspaces/source/workspaceSource';
import { ManagedWorkspaceAddressV2Schema } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { z } from 'zod/v4-mini';

const IN_PLACE_WORKSPACE_SCHEMA = z.object(ManagedWorkspaceAddressV2Schema.shape);
import { isSameMachineLocality } from '@happier-dev/protocol/machines/identity/machineLocality';
import { resolveCanonicalMachineId } from '@happier-dev/protocol/machines/identity/canonicalMachineId';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { readSessionCreationCorrespondence } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { resolveSessionWorkspaceRootForMachine } from '@happier-dev/protocol/sessions/metadata/sessionWorkspaceLocationV1';

import { fetchAccountMachineReplacements } from '@/api/machine/fetchAccountMachineReplacements';
import axios from '@/api/client/credentialAxios';
import { configuration } from '@/configuration';
import type { StoredCredentials } from '@/persistence';
import { readAccountEncryptionModeOnce } from '@/api/client/accountEncryptionMode';
import { createHttpStatusError } from '@/api/client/httpStatusError';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { readSessionMachineAccessKeyBinding } from '@/api/session/ensureSessionMachineAccessKeyBinding';
import { readOwnSessionMemberPlacement, readRequesterSessionPlacement } from '@/daemon/sessionRegistry';
import type { RequesterWorkAttributionV1 } from '@/daemon/lifecycle/requesterWorkAttribution';
import { rethrowRequesterHomeReadFailure } from '@/daemon/sessionEncryption/requesterCurrentness';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { fetchSessionById } from '@/session/transport/http/sessionsHttp';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';

/**
 * Which fact entitles THIS daemon to act for a Session recorded against a
 * machine id, in increasing cost:
 *
 * - `exact_machine_id` — the Session names this machine.
 * - `same_host_home` — the Session names a stale id for the same physical host
 *   (a re-registration), proven by hostname plus home directory.
 * - `canonical_replacement` — this machine REPLACED the Session's machine.
 */
export type MachineControlLocalityProof =
  | 'exact_machine_id'
  | 'same_host_home'
  | 'canonical_replacement';

export type MachineControlLocalityInput = Readonly<{
  sessionMachineId?: unknown;
  currentMachineId?: unknown;
  sessionHost?: unknown;
  sessionHomeDir?: unknown;
  currentMachineHost?: unknown;
  currentMachineHomeDir?: unknown;
  /**
   * Required: the replacement chain lives only on the server, so a caller that
   * could not supply it would silently lose the successor proof rather than
   * fail to compile.
   */
  credentials: Readonly<{ token: string }>;
  /** Tells a caller that ends something on a refusal that the chain couldn't be read. */
  onReplacementsUnreadable?: () => void;
}>;

function readString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * The single daemon-side answer to "may this machine act for the Session
 * recorded against `sessionMachineId`?".
 *
 * A machine REPLACEMENT is not a mismatch. Replacing a machine must not strand
 * the Sessions the previous one hosted, and nothing re-homes a Session row, so
 * its recorded host stays the predecessor forever. Both sides are therefore
 * resolved through {@link resolveCanonicalMachineId} — the same walk the client
 * used to choose this daemon as its RPC target — so the successor recognises
 * its own inheritance instead of reading it as foreign. A replacement is a
 * genuinely new host, so it shares neither hostname nor home directory with its
 * predecessor and cannot earn `same_host_home`.
 *
 * Cost: the chain costs one Account-scoped read, taken ONLY once both free
 * proofs have already failed — that is, only when the machines genuinely look
 * unrelated. An unreadable chain proves no inheritance and keeps the refusal,
 * so every failure here is closed.
 */
export async function resolveMachineControlLocalityProof(
  input: MachineControlLocalityInput,
): Promise<MachineControlLocalityProof | null> {
  const sessionMachineId = readString(input.sessionMachineId);
  const currentMachineId = readString(input.currentMachineId);
  if (sessionMachineId && currentMachineId && sessionMachineId === currentMachineId) {
    return 'exact_machine_id';
  }

  const currentHomeDir = readString(input.currentMachineHomeDir);
  if (isSameMachineLocality({
    sessionHost: readString(input.sessionHost),
    sessionHomeDir: readString(input.sessionHomeDir),
    currentHost: readString(input.currentMachineHost),
    currentHomeDir,
    homeDir: currentHomeDir,
  })) {
    return 'same_host_home';
  }

  if (!sessionMachineId || !currentMachineId) return null;
  const machines = await fetchAccountMachineReplacements({ credentials: input.credentials });
  if (!machines) {
    input.onReplacementsUnreadable?.();
    return null;
  }
  const canonicalSessionMachineId = resolveCanonicalMachineId(sessionMachineId, machines)?.machineId
    ?? sessionMachineId;
  const canonicalCurrentMachineId = resolveCanonicalMachineId(currentMachineId, machines)?.machineId
    ?? currentMachineId;
  return canonicalSessionMachineId === canonicalCurrentMachineId ? 'canonical_replacement' : null;
}

/** Resolves a session workspace root for an operation executed by this daemon. */
export function resolveSessionMachineWorkspacePath(params: Readonly<{
  metadata: Record<string, unknown>;
  currentMachineId?: unknown;
  candidatePath?: unknown;
}>): string | null {
  const candidatePath = readWorkspacePathSpellingV1(params.candidatePath, process.platform === 'win32' ? 'win32' : 'posix') ?? '';
  const currentMachineId = readString(params.currentMachineId);
  if (!currentMachineId) return candidatePath || null;
  return resolveSessionWorkspaceRootForMachine({
    metadata: params.metadata,
    machineId: currentMachineId,
    candidatePath,
  }).machinePath || null;
}

/** A placed Session can outlive the workspace holder that serves it. */
export function requiresManagedSessionWorkspace(metadata: unknown): boolean {
  const recipe = readSessionCreationCorrespondence(metadata)?.recipe;
  return recipe !== undefined && (recipe.inPlaceWorkspace !== undefined || !recipe.managedPlacementEnded && (recipe.managedTargetPlacement !== undefined
    || recipe.projectFilesOrigin?.targetWorkspace.kind === 'managed'
    || recipe.managedCreationOrigin !== undefined && recipe.managedCreation !== undefined));
}

/** Exact owner metadata and locality read shared by installed and admitted Account custody. */
export async function readOwnSessionMachineWorkspace(input: Readonly<{
  credentials: StoredCredentials; serverHttpBaseUrl: string; sessionId: string; machineId: string;
  currentMachineHost: string; currentMachineHomeDir: string; candidatePath?: string; signal?: AbortSignal;
  memberRequester?: RequesterWorkAttributionV1;
}>): Promise<Readonly<{ rootPath: string; requestedPath?: string; ownSessionRunsAsMember?: true }> & RetainedSessionWorkspace | null> {
  const session = await fetchSessionById({ reason: 'session-control', token: input.credentials.token, serverUrl: input.serverHttpBaseUrl,
    sessionId: input.sessionId, signal: input.signal, accessProjectionVersion: 1 });
  if (!session || session.id !== input.sessionId || session.effectiveAccess?.level !== 'owner') return null;
  const mode = await readAccountEncryptionModeOnce({ credentials: input.credentials, request: () => axios.get(`${input.serverHttpBaseUrl}/v1/account/encryption`, {
    headers: { Authorization: `Bearer ${input.credentials.token}` }, signal: input.signal,
    timeout: configuration.sessionControlHttpTimeoutMs, validateStatus: () => true,
  }) });
  if (mode.kind === 'http_error' && !input.signal?.aborted) {
    rethrowRequesterHomeReadFailure(createHttpStatusError(mode.status, 'Account encryption mode read failed'));
  }
  if (mode.kind !== 'resolved') return null;
  const metadata = tryDecryptSessionOwnerMetadataView({ credentials: input.credentials, accountEncryptionMode: mode.mode, rawSession: session });
  if (!metadata) {
    // Another person's computer holds no key of an encrypted Account, so the Session's private facts stay closed
    // here. Home still says that the Session is theirs and runs on this Machine; their own device names the folder.
    if (mode.mode !== 'e2ee' || input.credentials.encryption !== null || input.candidatePath === undefined) return null;
    const here = await readSessionMachineAccessKeyBinding({ serverUrl: input.serverHttpBaseUrl, token: input.credentials.token,
      sessionId: input.sessionId, machineId: input.machineId, signal: input.signal });
    const accountId = readAccountIdFromToken(input.credentials.token);
    if (!here || !accountId) return null;
    // This Machine's own record says whom the Session ran for and whether it lives in a managed target.
    const placement = await readRequesterSessionPlacement(input.sessionId, accountId, input.memberRequester);
    // No live record names this Session, so its process has ended; resuming it writes a new one.
    if (placement === undefined) {
      throw new PluginError({ code: 'session_not_running', retryable: false, message: 'This Session is not running on this Machine.' });
    }
    return placement ? { rootPath: input.candidatePath, requestedPath: input.candidatePath,
      ...(placement.requiresManagedTarget ? { requiresManagedTarget: true as const } : {}),
      ...(placement.ownSessionRunsAsMember ? { ownSessionRunsAsMember: true as const } : {}) } : null;
  }
  const locality = await runWithServerHttpBaseUrl(input.serverHttpBaseUrl, () => resolveMachineControlLocalityProof({
    sessionMachineId: metadata.machineId, currentMachineId: input.machineId,
    sessionHost: metadata.host, sessionHomeDir: metadata.homeDir,
    currentMachineHost: input.currentMachineHost, currentMachineHomeDir: input.currentMachineHomeDir,
    credentials: input.credentials,
  }));
  if (!locality) return null;
  const rootPath = resolveSessionMachineWorkspacePath({ metadata, currentMachineId: input.machineId, candidatePath: metadata.path });
  if (!rootPath) return null;
  const requestedPath = input.candidatePath === undefined ? undefined
    : resolveSessionMachineWorkspacePath({ metadata, currentMachineId: input.machineId, candidatePath: input.candidatePath });
  if (input.candidatePath !== undefined && !requestedPath) return null;
  const inPlace = readSessionCreationCorrespondence(metadata)?.recipe.inPlaceWorkspace;
  const requiresManagedTarget = requiresManagedSessionWorkspace(metadata);
  const ownSessionRunsAsMember = !requiresManagedTarget && input.memberRequester
    && await readOwnSessionMemberPlacement(input.sessionId, input.memberRequester);
  return { rootPath, ...(requestedPath ? { requestedPath } : {}),
    ...(inPlace ? { workspace: IN_PLACE_WORKSPACE_SCHEMA.parse(inPlace),
      ...(inPlace.agent ? { agent: inPlace.agent } : {}) } : {}),
    ...(requiresManagedTarget ? { requiresManagedTarget: true as const } : {}),
    ...(ownSessionRunsAsMember ? { ownSessionRunsAsMember: true as const } : {}) };
}
