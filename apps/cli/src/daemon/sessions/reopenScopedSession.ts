import { bindRestrictedSessionSocketSigningPathV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { resolvePermissionPrivilegeOrdinal } from '@happier-dev/protocol/actions/permissionPrivilege';
import type { SessionInputMachineTargetV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import type { PendingActivationFailureDetailsV1 } from '@happier-dev/protocol/sessions/pending/pendingActivationAuthorizationV1';

import { SignedHomeAuthorizationHttpError } from '@/api/client/homeAuthorizationHttpFailure';
import { readHomeRefusalCode } from '@/api/client/httpStatusError';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { reportPendingSessionActivationFailure } from '@/api/session/pendingActivationTransport';
import { listPendingQueueV2DeliveryStatusesFromServer } from '@/api/session/pendingQueueV2Transport';
import { fetchRestrictedSessionAttachDetail } from '@/session/transport/http/sessionsHttp';
import type { SpawnSessionOptions } from '@/session/shared/spawnSessionContract';
import { logger } from '@/ui/logger';

import type { DeviceLocalSecretStorage } from '../deviceLocalSecretStorage';
import { buildSpawnSessionOptionsFromRespawnDescriptorV1 } from '../processSupervision/sessionRunnerRespawnDescriptor';
import { forgetStoppedScopedSession, listStoppedScopedSessions, readKeptScopedSession, type StoppedScopedSession } from '../sessionRegistry';
import { readScopedSessionHomeAuthority } from '../spawn/scopedSessionHomeCalls';
import { answeredSinceMove } from './moveRecap';
import { readKeptStartRole } from './scopedSessionRole';
import { renewScopedSessionSignIn } from './scopedSessionSignIn';
import { classifyPendingActivationSpawnResult, type AwaitSourceHandoff, type PendingSessionResumePort } from './activatePendingInactiveSession';

type ScopedSessionHost = Readonly<{
  token: string;
  /** The Home this Machine is connected to, and this Machine there. */
  serverId: string;
  machineId: string;
  serverHttpBaseUrl: string;
}>;
type ScopedReopenHost = ScopedSessionHost & Readonly<{
  deviceLocalSecretStorage?: DeviceLocalSecretStorage;
  spawnSession: PendingSessionResumePort;
  settleMessageSends?: (sessionId: string) => Promise<boolean>;
  awaitSourceHandoff?: AwaitSourceHandoff;
  /** Settles once this Machine's endpoint is acknowledged; a start refused before that is tried once more. */
  retryAfterEndpointPublication?: Promise<boolean>;
  /** Tells the Home, as this Machine itself, that it can't start this Session any more. */
  refuseStart?: (sessionId: string) => Promise<void>;
}>;

/** What the Home asked for: it checked the person's access when it accepted their request. */
export type ScopedReopenRequest = Readonly<{ requestId: string; requestedAt: number }>;

type DetailProof = () => Promise<Readonly<Record<string, string>> | null>;

const reopening = new Map<string, Promise<void>>();

/**
 * Reopens a stopped scoped Session for the person it belongs to, when their Home asks this Machine to. The Machine
 * holds no sign-in of theirs: it runs again on the start the Home signed, in the same Agent conversation.
 * The start owner waits for a runner that is ending and leaves a living one alone.
 * Returns false when this Machine keeps no such Session for them.
 */
export async function reopenScopedSessionAtHomeRequest(host: ScopedReopenHost, input: Readonly<{
  target: SessionInputMachineTargetV1;
  request: ScopedReopenRequest;
}>): Promise<boolean> {
  const { target, request } = input;
  const stopped = await readKeptScopedSession(target.sessionId);
  const attribution = stopped?.scopedSessionRequester.attribution;
  if (!stopped || attribution?.serverId !== target.homeId || attribution.accountId !== target.accountId
    || attribution.machineId !== target.machineId || attribution.installationId !== target.installationId) return false;
  await reopenOnce(host, stopped, async (detailProof, _authority, waitedForHandoff) => {
    // A direct send can publish this hint before it finishes starting its Session with the sign-in it brought.
    const waitedForSend = await host.settleMessageSends?.(target.sessionId);
    if (!waitedForHandoff && !waitedForSend) return request;
    const waiting = await readWaitingRequest(host, stopped, detailProof);
    return waiting?.requestId === request.requestId && waiting.requestedAt === request.requestedAt ? waiting : null;
  });
  return true;
}

/** After this Machine was away, reads which of its stopped scoped Sessions still have a request waiting at the Home. */
export async function reopenWaitingScopedSessions(host: ScopedReopenHost): Promise<void> {
  for (const stopped of await listStoppedScopedSessions()) {
    if (stopped.scopedSessionRequester.attribution.machineId !== host.machineId) continue;
    await reopenOnce(host, stopped, async detailProof => {
      await host.settleMessageSends?.(stopped.sessionId);
      return await readWaitingRequest(host, stopped, detailProof);
    });
  }
}

/**
 * This Session's process ended here by itself. A message sent while it still ran asked for no start, so a message that
 * still waits counts as well. One the process was already started for does not: it would only end the next one the same way.
 */
export async function reopenEndedScopedSession(host: ScopedReopenHost, sessionId: string, startedFor?: ScopedReopenRequest): Promise<void> {
  const stopped = (await listStoppedScopedSessions()).find(session => session.sessionId === sessionId);
  if (stopped?.scopedSessionRequester.attribution.machineId !== host.machineId) return;
  await reopenOnce(host, stopped, async (detailProof, authority) => await readWaitingRequest(host, stopped, detailProof)
    ?? await readUntakenMessage(host, authority, sessionId, startedFor));
}

/** This Machine starts the Session no more, or not for `onlyRequest`: a message that still waits for its start says so, and can be sent again. */
export async function reportScopedSessionGivenUp(host: ScopedSessionHost, sessionId: string,
  onlyRequest?: Readonly<{ requestId: string; requestedAt?: number }>): Promise<void> {
  const stopped = await readKeptScopedSession(sessionId);
  if (stopped?.scopedSessionRequester.attribution.machineId !== host.machineId) return;
  await runWithServerHttpBaseUrl(host.serverHttpBaseUrl, async () => {
    const signed = await readScopedSessionHomeAuthority(host, stopped.scopedSessionRequester);
    if (!signed) return;
    const { authority } = signed;
    const request = await readWaitingRequest(host, stopped, () => readDetailProof(authority, sessionId));
    if (request && (!onlyRequest || request.requestId === onlyRequest.requestId && request.requestedAt === onlyRequest.requestedAt)) {
      await reportFailedStart(host, authority, sessionId, request, { reason: 'ineligible' });
    }
  });
}

type ScopedSessionAuthority = NonNullable<Awaited<ReturnType<typeof readScopedSessionHomeAuthority>>>['authority'];

export const readDetailProof = (authority: ScopedSessionAuthority, sessionId: string) =>
  authority.authorizeRequest({ method: 'GET', path: `/v2/sessions/${encodeURIComponent(sessionId)}` });

async function readAnsweredSinceMove(host: ScopedSessionHost, authority: ScopedSessionAuthority, sessionId: string, atSeq: number): Promise<boolean> {
  const proof = await authority.authorizeRequest({ method: 'GET', path: bindRestrictedSessionSocketSigningPathV1(sessionId) });
  if (!proof) return true;
  return await answeredSinceMove({ sessionId, atSeq, token: host.token, headers: { ...proof, Authorization: `Bearer ${host.token}` } });
}

/** The person reads the reason beside their waiting message. */
async function reportFailedStart(host: ScopedSessionHost, authority: ScopedSessionAuthority, sessionId: string, request: ScopedReopenRequest,
  failureDetails: PendingActivationFailureDetailsV1): Promise<void> {
  const headers = await authority.authorizeRequest({ method: 'GET', path: bindRestrictedSessionSocketSigningPathV1(sessionId) });
  if (!headers) return;
  await reportPendingSessionActivationFailure({ token: host.token, authorizationHeaders: headers, sessionId,
    requestId: request.requestId, requestedAt: request.requestedAt, failureCode: 'runtime_start_failed', failureDetails });
}

/**
 * Reads the Session from the Home as this Machine's own. Without access nothing runs, but the owner can let the person
 * in again, so only a Session that is gone or moved to another computer is forgotten. Null for that one.
 */
export async function readScopedSessionHere(host: Pick<ScopedSessionHost, 'token'>, { sessionId }: Pick<StoppedScopedSession, 'sessionId'>, detailProof: DetailProof) {
  const detail = await fetchRestrictedSessionAttachDetail({ token: host.token, sessionId,
    reason: 'manual-recovery', resolveAuthorizationHeaders: detailProof }).catch((error: unknown) => {
    if (readHomeRefusalCode(error) === 'credential_scope_denied') return 'no_access' as const;
    throw error;
  });
  if (!detail) await forgetStoppedScopedSession(sessionId);
  return detail;
}

/** Reads the request that waits at the Home. */
async function readWaitingRequest(host: ScopedSessionHost, stopped: StoppedScopedSession, detailProof: DetailProof): Promise<ScopedReopenRequest | null> {
  const detail = await readScopedSessionHere(host, stopped, detailProof);
  if (!detail || detail === 'no_access') return null;
  const waiting = detail.session.pendingActivationAuthorization;
  const { machineId, installationId } = stopped.scopedSessionRequester.attribution;
  return waiting?.status === 'waiting' && waiting.admittedTarget?.machineId === machineId
    && waiting.admittedTarget.installationId === installationId ? waiting : null;
}

/** The oldest message no runner took, sent after the one the ended runner was started for. One held for the usage reset or meant for a Run waits on. */
async function readUntakenMessage(host: ScopedSessionHost, authority: ScopedSessionAuthority, sessionId: string,
  startedFor?: ScopedReopenRequest): Promise<ScopedReopenRequest | null> {
  const proof = await authority.authorizeRequest({ method: 'GET', path: bindRestrictedSessionSocketSigningPathV1(sessionId) });
  if (!proof) return null;
  const messages = await listPendingQueueV2DeliveryStatusesFromServer({ token: host.token, sessionId,
    resolveAuthorizationHeaders: () => ({ ...proof, Authorization: `Bearer ${host.token}` }) });
  for (const { localId, status, requestedAction, createdAt } of messages) {
    if (!requestedAction || requestedAction.kind === 'reset_start' || requestedAction.kind === 'recover_execution_run') continue;
    if (status === 'queued' && createdAt !== undefined && (!startedFor || createdAt > startedFor.requestedAt)) return { requestId: localId, requestedAt: createdAt };
  }
  return null;
}

async function reopenOnce(host: ScopedReopenHost, stopped: StoppedScopedSession,
  readRequest: (detailProof: DetailProof, authority: ScopedSessionAuthority, waitedForHandoff: boolean) => Promise<ScopedReopenRequest | null>): Promise<void> {
  const { sessionId } = stopped;
  const running = reopening.get(sessionId);
  // The runner reads every waiting message itself once it is up.
  if (running) return await running;
  const work = runWithServerHttpBaseUrl(host.serverHttpBaseUrl, () => reopen(host, stopped, readRequest))
    .catch(async (error: unknown) => {
      // The signed start is no longer valid, so it can't carry the refusal either. Only the person's App can bring a sign-in again.
      const refused = error instanceof SignedHomeAuthorizationHttpError && error.authorizationRefusal === 'principal'
        && !stopped.scopedSessionRequester.start?.binding.sealsRequesterSignIn;
      logger.warn(`[DAEMON RUN] Scoped Session could not be reopened; its message ${refused ? 'is refused' : 'keeps waiting'}`, {
        sessionId, error: error instanceof Error ? error.message : String(error),
      });
      if (refused) await host.refuseStart?.(sessionId);
    })
    .catch(error => logger.warn('[DAEMON RUN] A refused scoped Session could not be reported; its message keeps waiting', {
      sessionId, error: error instanceof Error ? error.message : String(error),
    }))
    .finally(() => reopening.delete(sessionId));
  reopening.set(sessionId, work);
  await work;
}

async function reopen(host: ScopedReopenHost, stopped: StoppedScopedSession, readRequest: Parameters<typeof reopenOnce>[2]): Promise<void> {
  const { sessionId, scopedSessionRequester: requester, respawn, conversationId } = stopped;
  const handoff = await host.awaitSourceHandoff?.(sessionId);
  if (handoff === 'aborted' || handoff === 'unavailable') return;
  // The Home admitted the person's request; each read below still carries the signed start, which it checks as always.
  const signed = await readScopedSessionHomeAuthority(host, requester);
  if (!signed) return;
  const { authorization, authority } = signed;
  const detailProof = () => readDetailProof(authority, sessionId);
  const request = await readRequest(detailProof, authority, handoff === 'released');
  if (!request) return;
  await renewScopedSessionSignIn(host, stopped);

  // Stopped here before the Agent answered, a Session that began from a recap starts from it again.
  const recapAtSeq = authorization.binding.movesSession?.atSeq ?? (requester.startValues?.recap?.copies ? 0 : undefined);
  const resume = recapAtSeq !== undefined && conversationId && !await readAnsweredSinceMove(host, authority, sessionId, recapAtSeq) ? undefined : conversationId;
  const { existingSessionId: _existing, spawnNonce: _nonce, resume: _resume, ...restored } = buildSpawnSessionOptionsFromRespawnDescriptorV1(
    respawn, host.deviceLocalSecretStorage ? { deviceLocalSecretStorage: host.deviceLocalSecretStorage } : {});
  // The kept start values hold the Preset this Session started on. One the start didn't name itself was its Crew row's.
  const { limits } = requester;
  const followedApprovalProfile = respawn.approvalProfile;
  const keptMode = restored.permissionMode ?? 'default';
  const keptPresetId = requester.startValues?.launchProfile?.id;
  const role = readKeptStartRole(requester);
  const options: SpawnSessionOptions = {
    ...restored, ...requester.picks,
    ...(limits ? { allowedTools: limits.allowedTools ?? undefined, unlistedTools: limits.unlistedTools ?? undefined,
      nativeSandbox: limits.nativeSandbox ?? undefined, workspaceWrites: limits.workspaceWrites ?? undefined,
      approvalProfileId: limits.approvalProfileId, approvalProfileTeamOrGroupDerived: limits.approvalProfileTeamOrGroupDerived ?? undefined } : {}),
    ...(followedApprovalProfile !== undefined ? { approvalProfileId: followedApprovalProfile?.id ?? null } : {}),
    ...(role ? { initialSessionRolesV1: role } : {}),
    ...(resume ? { resume } : {}),
    spawnNonce: `scoped-reopen:${sessionId}:${request.requestId}:${request.requestedAt}`,
    approvedNewDirectoryCreation: false,
    // Any message may have asked for this start, and the person may have chosen a lower mode while the Session was stopped.
    // At 0, whatever their own message or App then says is newer.
    permissionMode: resolvePermissionPrivilegeOrdinal(keptMode)! > resolvePermissionPrivilegeOrdinal('default')! ? 'default' : keptMode,
    permissionModeUpdatedAt: 0,
    scopedSessionReopen: { sessionId, waitingMessageId: request.requestId, requestedAt: request.requestedAt,
      localPersonStopAt: stopped.personStoppedAt, requester, followedApprovalProfile },
    spawnActionContext: { externalActionExecutionAuthorization: authorization,
      // Its secrets come back through the picks and grants of this Session.
      ...(keptPresetId && keptPresetId !== restored.profileId
        ? { admittedPresetSecretBindingsV1: { presetId: keptPresetId, requirements: [], bindings: {} } } : {}) },
  };
  let outcome = classifyPendingActivationSpawnResult(await host.spawnSession(options), sessionId);
  if (outcome.status === 'not-needed' && outcome.reason === 'spawn-retryable' && await host.retryAfterEndpointPublication) {
    outcome = classifyPendingActivationSpawnResult(await host.spawnSession(options), sessionId);
  }
  if (outcome.status !== 'rejected') return;
  // The Home may have refused because the Session ended meanwhile; then nothing is kept for it. The person reads the refusal either way.
  await readScopedSessionHere(host, stopped, detailProof).catch(error => logger.warn('[DAEMON RUN] A refused scoped Session could not be looked up', {
    sessionId, error: error instanceof Error ? error.message : String(error),
  }));
  await reportFailedStart(host, authority, sessionId, request, outcome.failureDetails);
}
