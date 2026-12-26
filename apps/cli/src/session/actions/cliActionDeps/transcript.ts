import type { CliActionDepsParams } from './types';
import type { ActionExecutorDeps, ActionExecutorContext } from '@happier-dev/protocol';
import { readProvenLimitedApiToken, readRequesterApiTokenExactSessionMaterial } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { SignedHomeAuthorizationHttpError } from '@/api/client/homeAuthorizationHttpFailure';
import { readHomeRefusalCode } from '@/api/client/httpStatusError';
import type { getSessionEvents } from '@/session/services/getSessionEvents';
import type { getSessionTranscript } from '@/session/services/getSessionTranscript';
import type { CliProjectAdmission } from './projectAdmission';

/**
 * The Home's typed refusal of this read is the read's result; any other failure still throws. So does a signed
 * request's refusal, which is already a complete Action failure with its request id, phase and remedy.
 */
function homeRefusalResult(error: unknown): Readonly<{ ok: false; errorCode: string; errorMessage: string }> {
  const code = error instanceof SignedHomeAuthorizationHttpError ? null : readHomeRefusalCode(error);
  if (code === null) throw error;
  return { ok: false, errorCode: code, errorMessage: code };
}

export function createCliTranscriptActionDeps(
  params: Pick<CliActionDepsParams, 'credentials' | 'resolveServerFeaturesSnapshot' | 'includeInheritedHistory' | 'openRequesterSessionHere'>,
  { resolveServerRequestHeaders, projectHomeAdmission, withProjectHome }: Readonly<{
    resolveServerRequestHeaders: (context: ActionExecutorContext | undefined, effectActionId: string, request: Readonly<{ method: string; path: string; body?: unknown }>) => Readonly<Record<string, string>> | null;
  }> & Pick<CliProjectAdmission, 'projectHomeAdmission' | 'withProjectHome'>,
): Pick<ActionExecutorDeps, 'sessionHistoryGet' | 'sessionInputResultGet' | 'sessionTranscriptGet' | 'sessionEventsGet' | 'sessionRecentMessagesGet'> {
  const { credentials } = params;
  const readFromHome = async <T>(serverId: string | null | undefined, context: ActionExecutorContext | undefined,
    read: () => Promise<T>): Promise<T> => {
    const denied = await projectHomeAdmission(serverId ?? undefined, context);
    if (denied) throw createActionExecuteFailureError(denied);
    return withProjectHome(read);
  };
  const withRequesterSessionMaterial = async <T>(sessionId: string,
    read: (material: Parameters<typeof getSessionTranscript>[0]['exactSessionMaterial']) => Promise<T>,
    context?: ActionExecutorContext, signal?: AbortSignal): Promise<T> => {
    const authorization = context?.externalActionExecutionAuthorization;
    if (readProvenLimitedApiToken(authorization)) {
      return read(readRequesterApiTokenExactSessionMaterial(authorization, sessionId));
    }
    const here = !credentials?.encryption ? await params.openRequesterSessionHere?.(sessionId, signal) : undefined;
    try {
      return await read(here ? { sessionId, material: here.material } : undefined);
    } finally {
      here?.material.dataEncryptionKey.fill(0);
    }
  };
  return {

    sessionHistoryGet: async ({ sessionId, serverId, limit, format, includeMeta, includeStructuredPayload }) => readFromHome(serverId, undefined, async () => {
	      if (!credentials) {
	        return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
	      }
	      const normalizedLimit =
	        typeof limit === 'number' && Number.isFinite(limit) && limit > 0
	          ? Math.min(1000, Math.floor(limit))
	          : 50;
	      const normalizedFormat = format === 'raw' || format === 'compact' ? format : 'compact';
	      const { getSessionEvents } = await import("@/session/services/getSessionEvents");
	      return await withRequesterSessionMaterial(sessionId, async exactSessionMaterial => getSessionEvents({
	        credentials,
	        ...(exactSessionMaterial ? { exactSessionMaterial } : {}),
	        serverFeaturesSnapshot: await params.resolveServerFeaturesSnapshot?.(),
	        idOrPrefix: sessionId,
	        limit: normalizedLimit,
	        format: normalizedFormat,
	        includeMeta: includeMeta === true,
	        includeStructuredPayload: includeStructuredPayload === true,
	      })).catch(homeRefusalResult);
	    }),

    sessionInputResultGet: async ({ context, sessionId, localId, projection, callerPluginId, serverId, signal }) => readFromHome(serverId, context, async () => {
      if (!params.credentials) return { ok: false, code: 'result_read_failed' };
      const { readSessionInputResult } = await import('@/session/services/sendSessionMessage');
      const exactSessionMaterial = readRequesterApiTokenExactSessionMaterial(context?.externalActionExecutionAuthorization, sessionId);
      return readSessionInputResult({ credentials: params.credentials, idOrPrefix: sessionId, localId,
        ...(exactSessionMaterial ? { exactSessionMaterial } : {}),
        serverFeaturesSnapshot: await params.resolveServerFeaturesSnapshot?.(),
        ...(projection ? { projection } : {}),
        ...(callerPluginId ? { callerPluginId } : {}), ...(serverId ? { serverId } : {}), ...(signal ? { signal } : {}),
        resolveAuthorizationHeaders: request => resolveServerRequestHeaders(context,
          context?.externalActionExecutionAuthorization?.binding.actionId ?? 'session.input.result.get', request),
      });
    }),
    sessionTranscriptGet: async ({
      context,
      serverId,
      sessionId,
      messageId,
      projection,
      callerPluginId,
      limit,
      cursor,
      direction,
      scope,
      sidechainId,
      roles,
      includeTools,
      includeReasoning,
      includeEvents,
      includeMeta,
      includeRaw,
      includeStructuredPayload,
      maxCharsPerMessage,
      maxRawPayloadChars,
      signal,
    }) => readFromHome(serverId, context, async () => {
      if (!credentials) {
        return { ok: false, errorCode: 'not_authenticated', errorMessage: 'not_authenticated' };
      }
      const resolveAuthorizationHeaders = (request: Readonly<{
        method: 'GET' | 'POST'; path: string; body?: unknown;
      }>) => resolveServerRequestHeaders(context,
        context?.externalActionExecutionAuthorization?.binding.actionId ?? 'session.transcript.get', request);
      if (!resolveAuthorizationHeaders({
        method: 'GET', path: '/v1/account/encryption/currentness',
      })) {
        return { ok: false, errorCode: 'not_authenticated', errorMessage: 'not_authenticated' };
      }
      const { getSessionTranscript } = await import("@/session/services/getSessionTranscript");
      return await withRequesterSessionMaterial(sessionId, async exactSessionMaterial => getSessionTranscript({
        credentials,
        ...(exactSessionMaterial ? { exactSessionMaterial } : {}),
        serverFeaturesSnapshot: await params.resolveServerFeaturesSnapshot?.(),
        resolveAuthorizationHeaders,
        idOrPrefix: sessionId,
        ...(messageId !== undefined ? { messageId } : {}),
        ...(params.includeInheritedHistory && !context?.externalActionExecutionAuthorization
          ? { includeInheritedHistory: true as const } : {}),
        ...(projection ? { projection } : {}),
        ...(callerPluginId ? { callerPluginId } : {}),
        ...(typeof limit === 'number' ? { limit } : {}),
        ...(cursor !== undefined ? { cursor } : {}),
        ...(direction ? { direction } : {}),
        ...(scope ? { scope } : {}),
        ...(sidechainId !== undefined ? { sidechainId } : {}),
        ...(roles ? { roles } : {}),
        ...(typeof includeTools === 'boolean' ? { includeTools } : {}),
        ...(typeof includeReasoning === 'boolean' ? { includeReasoning } : {}),
        ...(typeof includeEvents === 'boolean' ? { includeEvents } : {}),
        ...(typeof includeMeta === 'boolean' ? { includeMeta } : {}),
        ...(typeof includeRaw === 'boolean' ? { includeRaw } : {}),
        ...(typeof includeStructuredPayload === 'boolean' ? { includeStructuredPayload } : {}),
        ...(maxCharsPerMessage !== undefined ? { maxCharsPerMessage } : {}),
        ...(maxRawPayloadChars !== undefined ? { maxRawPayloadChars } : {}),
        ...(signal ? { signal } : {}),
      }), context, signal).catch(homeRefusalResult);
    }),

    sessionEventsGet: async ({
      sessionId,
      serverId,
      limit,
      cursor,
      direction,
      scope,
      sidechainId,
      roles,
      kinds,
      format,
      includeMeta,
      includeRaw,
      includeStructuredPayload,
      maxTextChars,
      maxPayloadChars,
    }, { context }) => readFromHome(serverId, context, async () => {
      if (!credentials) {
        return { ok: false, errorCode: 'not_authenticated', errorMessage: 'not_authenticated' };
      }
      const authorization = context?.externalActionExecutionAuthorization;
      const { getSessionEvents } = await import("@/session/services/getSessionEvents");
      return await withRequesterSessionMaterial(sessionId, async exactSessionMaterial => getSessionEvents({
        credentials,
        ...(exactSessionMaterial ? { exactSessionMaterial } : {}),
        serverFeaturesSnapshot: await params.resolveServerFeaturesSnapshot?.(),
        // Home decides an Agent's read by the signed request, as for `sessionTranscriptGet`.
        ...(authorization ? { resolveAuthorizationHeaders: (request: Readonly<{ method: 'GET' | 'POST'; path: string; body?: unknown }>) =>
          resolveServerRequestHeaders(context, authorization.binding.actionId, request) } : {}),
        idOrPrefix: sessionId,
        ...(typeof limit === 'number' ? { limit } : {}),
        ...(cursor !== undefined ? { cursor } : {}),
        ...(direction ? { direction } : {}),
        ...(scope ? { scope } : {}),
        ...(sidechainId !== undefined ? { sidechainId } : {}),
        ...(roles ? { roles } : {}),
        ...(kinds ? { kinds } : {}),
        ...(format ? { format } : {}),
        ...(typeof includeMeta === 'boolean' ? { includeMeta } : {}),
        ...(typeof includeRaw === 'boolean' ? { includeRaw } : {}),
        ...(typeof includeStructuredPayload === 'boolean' ? { includeStructuredPayload } : {}),
        ...(typeof maxTextChars === 'number' ? { maxTextChars } : {}),
        ...(typeof maxPayloadChars === 'number' ? { maxPayloadChars } : {}),
      }), context).catch(homeRefusalResult);
    }),

    sessionRecentMessagesGet: async ({ sessionId, serverId, limit, cursor, includeUser, includeAssistant, maxCharsPerMessage }) => readFromHome(serverId, undefined, async () => {
      if (!credentials) {
        return { ok: false, errorCode: 'not_authenticated', errorMessage: 'not_authenticated' };
      }
      const { getSessionTranscript } = await import("@/session/services/getSessionTranscript");
      return await withRequesterSessionMaterial(sessionId, async exactSessionMaterial => getSessionTranscript({
        credentials,
        ...(exactSessionMaterial ? { exactSessionMaterial } : {}),
        serverFeaturesSnapshot: await params.resolveServerFeaturesSnapshot?.(),
        idOrPrefix: sessionId,
        ...(typeof limit === 'number' ? { limit } : {}),
        ...(Object.prototype.hasOwnProperty.call({ cursor }, 'cursor') ? { cursor: cursor ?? null } : {}),
        roles: [
          ...(includeUser === false ? [] : ['user' as const]),
          ...(includeAssistant === false ? [] : ['assistant' as const]),
        ],
        ...(Object.prototype.hasOwnProperty.call({ maxCharsPerMessage }, 'maxCharsPerMessage') ? { maxCharsPerMessage: maxCharsPerMessage ?? null } : {}),
      })).catch(homeRefusalResult);
    }),
  };
}
