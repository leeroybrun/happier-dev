import { applyRuntimeDescriptorSessionMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import { projectRuntimeDescriptorForAgentSurface } from '@happier-dev/agents/runtime/identity/readAgentSurfaceRuntimeDescriptorV1';
import type { RuntimeDescriptorV1 } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor';
import type { ExternalSessionsSource } from '@happier-dev/protocol/sessions/external/sourceCatalog';
import { getAgentResumeConfig } from '@happier-dev/agents/manifest';
import { applySessionProviderBindingMetadataV1, type SessionProviderBindingMetadataV1 } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { PluginError } from '@happier-dev/plugin-sdk';
import { readSessionAccessProjectionRoleV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { getAgentNativeSessionLogPathMetadataKey, readProviderSessionIdSessionState, writeProviderSessionIdSessionState } from '@happier-dev/agents/session/state/bindings/providerSessionId';
import { resolveAgentIdFromSessionMetadata } from '@happier-dev/agents/runtime/identity/resolveAgentIdFromSessionMetadata';

import {
  applySessionOwnerRuntimeFacts,
  createSessionModelIntentCandidate,
  type SessionOwnerRuntimeFacts,
  type SessionOwnerRuntimeFactsReceipt,
} from '@/agent/runtime/identity/metadata/ownerRuntimeFacts';
import { applySessionRunnerStart, type SessionRunnerStart } from '@/agent/runtime/identity/metadata/runnerStart';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import type { Metadata } from '@/api/types';
import { configuration } from '@/configuration';
import { retainRequesterActionChoices, type RequesterSessionRuntimeContext } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { keepScopedSessionPermissionMode } from '@/daemon/sessionRegistry';
import type { AgentSessionRunnerBindingV1 } from '@/plugins/runtime/runner/agentSessionRunnerFactoryBinding';
import { applyActiveModelFacts } from '@/providers/sessions/applyActiveModelFacts';
import { updateSessionMetadataWithRetry } from '@/session/metadata/updateSessionMetadataWithRetry';
import { fetchSessionByIdCompat } from '@/session/transport/http/sessionsHttp';

import { matchesRetainedSessionAgentId } from './runnerAgentSessionOpenAttestation';

type ProtectedRunnerOwnerPublication =
  | Readonly<{
      kind: 'open';
      identity?: Readonly<{
        providerSessionId: string | null;
        replacesProviderSessionId?: string;
        openedRuntimeDescriptor?: RuntimeDescriptorV1;
        nativeExternalTranscriptSource?: ExternalSessionsSource;
      }>;
      start?: SessionRunnerStart;
      providerBinding?: SessionProviderBindingMetadataV1;
    }>
  | Readonly<{ kind: 'runtimeFacts'; facts: SessionOwnerRuntimeFacts }>;

type ProtectedRunnerOpenReceipt = Readonly<{ identityPersisted: boolean }>;

/** Publish the exact runner's owner fields through the daemon's Account credentials. */
export async function persistProtectedRunnerOwnerMetadata(input: Readonly<{
  runtime: RequesterSessionRuntimeContext;
  retainedAgent: AgentSessionRunnerBindingV1;
  sessionId: string;
  publication: ProtectedRunnerOwnerPublication;
  followApprovalProfile?(profile: Exclude<SessionOwnerRuntimeFacts['approvalProfile'], undefined>): Promise<boolean>;
  isTrackedCurrent(): boolean | Promise<boolean>;
  signal: AbortSignal;
}>): Promise<boolean | SessionOwnerRuntimeFactsReceipt | ProtectedRunnerOpenReceipt> {
  const { publication } = input;
  const { runtime } = input;
  const { bootstrap } = runtime;
  const { credentials } = bootstrap;
  // What their own App or terminal told the runner comes without any other fact.
  const facts: SessionOwnerRuntimeFacts = publication.kind === 'runtimeFacts' ? publication.facts : {};
  const { actionChoices: choices, permissionModeIntent, approvalProfile, ...others } = facts;
  if (choices || approvalProfile !== undefined || bootstrap.settingsWithheld && permissionModeIntent && Object.keys(others).length === 0) {
    if (!bootstrap.settingsWithheld || bootstrap.getBoundSessionId() !== input.sessionId || !await input.isTrackedCurrent()) return false;
    if (approvalProfile !== undefined && (!input.followApprovalProfile || Object.keys(others).length !== 0)) return false;
    if (permissionModeIntent) await keepScopedSessionPermissionMode(input.sessionId, permissionModeIntent.permissionMode);
    if (choices) await retainRequesterActionChoices({ happyHomeDir: configuration.happyHomeDir, attribution: bootstrap.attribution, choices });
    if (approvalProfile !== undefined) {
      if ((permissionModeIntent || choices) && !await input.isTrackedCurrent()) return false;
      return await input.followApprovalProfile?.(approvalProfile) === true;
    }
    return true;
  }
  if (bootstrap.accountEncryptionMode !== 'e2ee' || bootstrap.getBoundSessionId() !== input.sessionId
    || !credentials.encryption || credentials.encryption.type === 'legacy' || !credentials.encryption.contentRoot) return false;

  const opened = publication.kind === 'open' ? publication : undefined;
  const identity = bootstrap.allowNativeAccountCredentials ? opened?.identity : undefined;
  if (opened && !identity && !opened.start && !opened.providerBinding) return { identityPersisted: false };

  const verifyCurrent = async (): Promise<boolean> => {
    if (!await input.isTrackedCurrent()) return false;
    if (!await runtime.isCurrent(input.signal)) {
      throw new PluginError({ code: 'requester_session_not_current', message: 'Requester Session is no longer current' });
    }
    return await input.isTrackedCurrent();
  };
  if (!await verifyCurrent()) return false;
  return await runWithServerHttpBaseUrl(bootstrap.serverHttpBaseUrl, async () => {
    const rawSession = await fetchSessionByIdCompat({ reason: 'session-control', token: credentials.token,
      sessionId: input.sessionId, signal: input.signal });
    if (!rawSession) throw new Error('protected_runner_owner_metadata_session_unavailable');
    // Only the Session's owner has owner metadata to seal. A shared person's runner has no owner
    // metadata either, so its binding and runtime facts have nowhere to go and the Session proceeds.
    const isOwner = readSessionAccessProjectionRoleV1(rawSession) === 'owner';
    if (!isOwner && !identity) return opened ? { identityPersisted: false } : true;
    const modelIntent = publication.kind === 'runtimeFacts' && publication.facts.modelIntent
      ? createSessionModelIntentCandidate(publication.facts.modelIntent, {
        serverId: bootstrap.attribution.serverId, accountId: bootstrap.attribution.accountId, sessionId: input.sessionId,
      }) : null;
    const written = await updateSessionMetadataWithRetry({ credentials, token: credentials.token, sessionId: input.sessionId, rawSession,
      currentness: { signal: input.signal, verifyCurrent },
      // The decrypted record is this Session's metadata; the owner-fact helpers below take it as Metadata.
      updater: record => {
        const metadata = record as Metadata;
        const providerSessionId = identity?.providerSessionId ?? null;
        const storedProviderSessionId = providerSessionId !== null ? readProviderSessionIdSessionState(metadata).value : null;
        const needsProviderIdentity = providerSessionId !== null && (storedProviderSessionId === null || storedProviderSessionId === identity?.replacesProviderSessionId
          || (identity?.nativeExternalTranscriptSource !== undefined && storedProviderSessionId === providerSessionId));
        if (opened && !(isOwner && (opened.start || opened.providerBinding))
          && !identity?.openedRuntimeDescriptor && !needsProviderIdentity) return metadata;
        const agentId = resolveAgentIdFromSessionMetadata(metadata);
        if (!agentId || !matchesRetainedSessionAgentId(input.retainedAgent, agentId)) {
          throw new PluginError({
            code: 'protected_runner_owner_metadata_agent_mismatch',
            message: 'Session Agent does not match the retained runner Agent',
          });
        }
        if (publication.kind === 'runtimeFacts') {
          const { activeModel } = publication.facts;
          const model = activeModel?.sessionBindingMetadata?.model;
          const withModel = activeModel ? applyActiveModelFacts(metadata, {
            selection: { modelId: activeModel.modelId },
            sessionBindingMetadata: activeModel.sessionBindingMetadata,
            providerBinding: model ? { model } : null,
          }, agentId, activeModel.activeSelectionV1) : metadata;
          const withIntent = modelIntent ? modelIntent.update(withModel) : withModel;
          // Label the observations with the Session Agent matched to this runner.
          const { workState, nativeModes } = publication.facts;
          return applySessionOwnerRuntimeFacts(withIntent, {
            ...publication.facts,
            ...(workState ? { workState: { ...workState, agentId } } : {}),
            ...(nativeModes ? { nativeModes: { ...nativeModes, agentId } } : {}),
          }, rawSession);
        }

        const withStart = isOwner && publication.start ? applySessionRunnerStart(metadata, publication.start) : metadata;
        const withBinding = isOwner && publication.providerBinding
          ? applySessionProviderBindingMetadataV1(withStart, publication.providerBinding) as Metadata : withStart;
        const updated = identity?.openedRuntimeDescriptor
          ? applyRuntimeDescriptorSessionMetadata(withBinding, projectRuntimeDescriptorForAgentSurface(identity.openedRuntimeDescriptor))
          : withBinding;
        if (!needsProviderIdentity) return updated;
        const metadataKey = getAgentResumeConfig(agentId)?.vendorResumeIdField ?? null;
        // A late address for the same provider ID keeps the log path associated with that ID.
        const logPathKey = storedProviderSessionId === providerSessionId && metadataKey ? getAgentNativeSessionLogPathMetadataKey(metadataKey) : null;
        const storedLogPath = logPathKey ? record[logPathKey] : undefined;
        return writeProviderSessionIdSessionState(updated, {
          metadataKey,
          value: providerSessionId,
          ...(typeof storedLogPath === 'string' ? { nativeSessionLogPath: storedLogPath } : {}),
          nativeExternalTranscriptSource: identity?.nativeExternalTranscriptSource,
        });
      },
    });
    if (modelIntent) {
      const { accepted, updatedAt } = modelIntent.readState();
      return { modelIntent: { accepted, updatedAt } };
    }
    return opened ? { identityPersisted: !!identity && (identity.providerSessionId === null
      || readProviderSessionIdSessionState(written.metadata).value === identity.providerSessionId) } : true;
  });
}
