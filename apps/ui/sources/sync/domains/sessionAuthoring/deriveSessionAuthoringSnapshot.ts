import { resolvePermissionIntentFromSessionMetadata } from '@happier-dev/agents';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { readRuntimeDescriptorV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor-compat';
import { readSessionCapabilitySelectionFromMetadataV1 } from '@happier-dev/protocol/reach/sessionCapabilityMetadataV1';
import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';

import { readSessionModelAuthoringChoice } from '@/sync/domains/models/modelOverride';
import { getPermissionModeOverrideForSpawn } from '@/sync/domains/permissions/permissionModeOverride';
import { resolveSessionActionDefaultBackend } from '@/sync/domains/session/resolveSessionActionDefaultBackend';
import type { Session } from '@/sync/domains/state/storageTypes';

import {
    normalizeSessionAuthoringConnectedServices,
    normalizeOptionalRecord,
    normalizeOptionalString,
    normalizeTerminalFromSessionMetadata,
    normalizeTranscriptStorage,
} from './sessionAuthoringNormalization';
import type { SessionAuthoringSnapshot } from './sessionAuthoringSnapshot';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';

export function deriveSessionAuthoringSnapshot(params: Readonly<{
    session: Pick<
        Session,
        'id' | 'encryptionMode' | 'metadata' | 'metadataLayoutVersion' | 'ownerMetadataView' | 'composerOptionsInput' | 'permissionMode' | 'permissionModeUpdatedAt' | 'modelMode' | 'modelModeUpdatedAt'
    >;
    sessionDekBase64?: string | null;
}>): SessionAuthoringSnapshot {
    const metadata = readSessionOwnerMetadataView(params.session as Session);
    const runtimeDescriptorV1 = readRuntimeDescriptorV1FromMetadata(metadata);
    const defaultBackend = resolveSessionActionDefaultBackend({
        session: params.session as Session,
    });
    const backendTarget = defaultBackend?.backendTarget ?? null;
    const agentTarget = defaultBackend?.agentTarget ?? null;
    const agentTargetKey = agentTarget
        ? buildBackendTargetKeyV2(agentTarget)
        : backendTarget
            ? buildBackendTargetKeyV2(backendTarget)
            : null;
    const permissionOverride = getPermissionModeOverrideForSpawn(params.session as Session);
    const metadataPermission = resolvePermissionIntentFromSessionMetadata(
        params.session.composerOptionsInput === undefined ? metadata : params.session.composerOptionsInput,
    );
    const metadataPermissionMode = metadataPermission?.intent ?? null;
    const metadataPermissionModeUpdatedAt = metadataPermission?.updatedAt ?? null;
    const modelChoice = agentTargetKey ? readSessionModelAuthoringChoice(params.session as Session, agentTargetKey) : undefined;
    const modelSelection = modelChoice?.modelSelection ?? null;
    const capabilitySelection = readSessionCapabilitySelectionFromMetadataV1(metadata);

    return {
        directory: readWorkspacePathSpellingV1(metadata?.path)
            ?? readWorkspacePathSpellingV1(metadata?.homeDir)
            ?? '/',
        agentId: defaultBackend?.defaultAgentId ?? null,
        agentTarget,
        backendTarget,
        transcriptStorage: normalizeTranscriptStorage((metadata as Record<string, unknown> | null)?.transcriptStorage),
        profileId: normalizeOptionalString(metadata?.profileId),
        approvalProfileId: metadata?.approvalProfileId,
        permissionMode: permissionOverride?.permissionMode ?? metadataPermissionMode,
        permissionModeUpdatedAt: permissionOverride?.permissionModeUpdatedAt ?? metadataPermissionModeUpdatedAt,
        modelSelection,
        modelId: modelSelection?.ref.modelId ?? null,
        modelUpdatedAt: modelChoice?.updatedAt ?? null,
        capabilitySelection,
        connectedServices: normalizeSessionAuthoringConnectedServices(
            metadata && Object.prototype.hasOwnProperty.call(metadata, 'connectedServices')
                ? (metadata as Record<string, unknown>).connectedServices
                : null,
        ),
        terminal: normalizeTerminalFromSessionMetadata(params.session),
        runtimeDescriptorV1,
        existingSessionId: params.session.id,
        sessionEncryptionMode: params.session.encryptionMode === 'plain' ? 'plain' : 'e2ee',
        sessionEncryptionKeyBase64: params.session.encryptionMode === 'plain'
            ? null
            : normalizeOptionalString(params.sessionDekBase64),
        sessionEncryptionVariant: params.session.encryptionMode === 'plain'
            ? null
            : normalizeOptionalString(params.sessionDekBase64)
                ? 'dataKey'
                : null,
    };
}
