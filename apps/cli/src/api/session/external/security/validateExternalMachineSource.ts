import type { ExternalSessionsAgentId, ExternalSessionsSource } from '@happier-dev/protocol';
import {
  readConnectedServiceMaterializationIdentityV1FromMetadata,
  type ConnectedServiceMaterializationIdentityV1,
} from '@happier-dev/protocol/sessions/metadata/connectedServiceMaterializationIdentityV1';
import { isDeepStrictEqual } from 'node:util';

import { configuration } from '@/configuration';
import { resolveSessionMaterializationKey } from '@/daemon/connectedServices/materialization/identity';
import { resolveServerProfileHomeIdentityId } from '@/server/serverProfiles';
import { resolveExternalSessionSourceSurface } from '@/session/actions/externalSessions/providerOpsResolution';
import { ExternalSessionProviderFailureError } from '@/session/external/providerOps';
import type { ExternalSessionCloudReadScope } from '@/session/actions/externalSessions/externalSessionCloudReadScope';
import { readRetainedNativeExternalSession, type RetainedNativeExternalSession } from '@/api/session/external/takeover/loadLinkedExternalSession';

import {
  admitCallerChosenExternalSessionSourceFields,
  admitCallerChosenExternalSessionSourceFieldsOnRequestedValue,
} from './admitCallerChosenExternalSessionSourceFields';

const EMPTY_TRANSCRIPT_MEDIA_READ_ROOTS: readonly string[] = Object.freeze([]);

function refuseCallerChosenSourceField(field: string): never {
  throw new ExternalSessionProviderFailureError({
    code: 'source_invalid',
    operation: 'resolveSource',
    retryable: false,
    message:
      `External-session source field '${field}' must match the configured source; `
      + 'a request cannot name a source the machine environment and account settings did not.',
  });
}

type ExternalMachineSourceValidationFailure = Readonly<{
  ok: false;
  error: string;
  errorCode?: 'invalid_request' | 'agent_unavailable';
}>;

type ValidatedExternalMachineSourceResult =
  | Readonly<{
      ok: true;
      source: ExternalSessionsSource;
      providerOps: Extract<
        Awaited<ReturnType<typeof resolveExternalSessionSourceSurface>>,
        { ok: true }
      >['providerOps'];
      currentAgent: Extract<
        Awaited<ReturnType<typeof resolveExternalSessionSourceSurface>>,
        { ok: true }
      >['currentAgent'];
      agentSourceCustody: Extract<
        Awaited<ReturnType<typeof resolveExternalSessionSourceSurface>>,
        { ok: true }
      >['agentSourceCustody'];
      candidateLifecycle: Extract<
        Awaited<ReturnType<typeof resolveExternalSessionSourceSurface>>,
        { ok: true }
      >['candidateLifecycle'];
      transcriptMediaReadRoots: readonly string[];
      retainedNativeSession?: RetainedNativeExternalSession;
      sourceKeyOwner: Extract<
        Awaited<ReturnType<typeof resolveExternalSessionSourceSurface>>,
        { ok: true }
      >['sourceKeyOwner'];
    }>
  | ExternalMachineSourceValidationFailure;

export async function validateExternalMachineSource(params: Readonly<{
  agentId: ExternalSessionsAgentId;
  source: ExternalSessionsSource;
  env: NodeJS.ProcessEnv;
  cloudRead?: ExternalSessionCloudReadScope;
  retainedNative?: Omit<Parameters<typeof readRetainedNativeExternalSession>[0], 'expectedIdentity'> & Readonly<{
    machineId: string;
    remoteSessionId: string;
  }>;
  /** The Session's own running Agent named this source, so no caller chose it. Never taken from a request. */
  recordedByAgent?: Readonly<{
    materialization?: ConnectedServiceMaterializationIdentityV1;
    nativeStoreScope?: Readonly<{ accountId: string; sessionId: string }>;
  }>;
}>): Promise<ValidatedExternalMachineSourceResult> {
  const { agentId, source, env } = params;
  const retained = params.retainedNative ? await readRetainedNativeExternalSession({
    ...params.retainedNative,
    expectedIdentity: { agentId, source, machineId: params.retainedNative.machineId, remoteSessionId: params.retainedNative.remoteSessionId },
  }) : null;
  if (retained && !retained.ok) return retained;
  const retainedNativeSession = retained?.session;
  const recorded = retainedNativeSession !== undefined || params.recordedByAgent !== undefined;
  const retainedNativeMaterialization = retainedNativeSession
    ? readConnectedServiceMaterializationIdentityV1FromMetadata(retainedNativeSession.inspected.metadata)
    : params.recordedByAgent?.materialization;
  const scope = params.recordedByAgent?.nativeStoreScope;
  const materializationKey = scope
    ? resolveSessionMaterializationKey(retainedNativeMaterialization ?? null, scope.sessionId)
    : retainedNativeMaterialization?.id;
  const resolved = await resolveExternalSessionSourceSurface(agentId, retainedNativeSession?.source ?? source, {
    activeServerDir: configuration.activeServerDir,
    ...(recorded ? { recordedNativeSource: true as const } : {}),
    ...(materializationKey ? { retainedNativeMaterialization: {
      key: materializationKey, ...(scope ? { scopeAccountId: scope.accountId } : {}),
    } } : {}),
    ...(params.cloudRead ? { cloudRead: params.cloudRead } : {}),
  });
  if (!resolved.ok) {
    return {
      ok: false,
      errorCode: resolved.code === 'agent_unavailable' ? 'agent_unavailable' : 'invalid_request',
      error: `external_session_${resolved.code}`,
    };
  }
  const validateSource = resolved.providerOps.validateSource;
  if (!validateSource) {
    return {
      ok: false,
      errorCode: 'agent_unavailable',
      error: 'external_session_agent_unavailable',
    };
  }
  // Handing the source to the Agent leaf is not free: the daemon supervises the
  // attach service the source names, so a caller-named address is health-probed
  // by `validateSource`. The half of the admission rule the request's own value
  // already decides therefore runs first, so a source the materialization does
  // not govern at all is refused before anything dials it.
  const activeServerId = configuration.activeServerId;
  const serverIdentityId = !recorded && resolved.configuredAgentSettings
    && resolved.declaration.instances?.some((instance) => 'byServerIdSettingId' in instance && instance.byServerIdSettingId)
    ? await resolveServerProfileHomeIdentityId(activeServerId)
    : null;
  const candidate = {
    declaration: resolved.declaration,
    requestedSource: resolved.source,
    agentSettings: resolved.configuredAgentSettings,
    activeServerId,
    serverIdentityId,
  };
  if (!recorded) {
    const ungoverned = admitCallerChosenExternalSessionSourceFieldsOnRequestedValue(candidate);
    if (!ungoverned.ok) refuseCallerChosenSourceField(ungoverned.field);
  }
  const validated = await validateSource({ source: resolved.source, env });
  if (!validated.ok) return validated;
  if (!recorded) {
    const admission = await admitCallerChosenExternalSessionSourceFields({
      ...candidate,
      canonicalSource: validated.source,
      canonicalize: async (candidate) => {
        // The requested source can itself be the declaration's authorized
        // instance. Its first physical resolution above already produced the
        // canonical value needed for the comparison, so issuing the identical
        // leaf call again would make one browse action probe the same source
        // twice. Different spellings still take the second resolution: that is
        // what compares a caller's alias (for example, a trailing slash) with
        // the configured canonical source.
        if (
          isDeepStrictEqual(candidate, resolved.source)
          || isDeepStrictEqual(candidate, validated.source)
        ) {
          return validated.source;
        }
        const authorized = await validateSource({ source: candidate, env });
        return authorized.ok ? authorized.source : null;
      },
    });
    if (!admission.ok) refuseCallerChosenSourceField(admission.field);
  }
  const sourceKey = resolved.sourceKeyOwner.resolveSourceKey(validated.source);
  if (!sourceKey) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      error: 'external_session_source_invalid',
    };
  }
  const sourceKeyOwner = sourceKey === resolved.sourceKeyOwner.sourceKey
    ? resolved.sourceKeyOwner
    : Object.freeze({
        ...resolved.sourceKeyOwner,
        sourceKey,
      });
  return Object.freeze({
    ok: true,
    source: validated.source,
    providerOps: resolved.providerOps,
    currentAgent: resolved.currentAgent,
    agentSourceCustody: resolved.agentSourceCustody,
    candidateLifecycle: resolved.candidateLifecycle,
    transcriptMediaReadRoots:
      validated.transcriptMediaReadRoots ?? EMPTY_TRANSCRIPT_MEDIA_READ_ROOTS,
    ...(retainedNativeSession ? { retainedNativeSession } : {}),
    sourceKeyOwner,
  });
}
