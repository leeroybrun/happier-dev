import { rm } from 'node:fs/promises';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/spawnSession';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { logger } from '@/ui/logger';
import { MACHINES_UNREACHABLE_CODES } from '@/daemon/peer/iroh/machineCarrier';
import { MACHINE_MANAGE_REQUIRED } from '@happier-dev/protocol/machines/machineAccessV1';
import { SESSION_HANDOFF_GUEST_UNSUPPORTED, SessionHandoffTypedImportError, readSessionHandoffTypedImportFailureCode } from '../../../session/handoff/agentBundle/import';
import { ExternalSessionsSourceSchema } from '@happier-dev/protocol/sessions/external/sourceCatalog';
import type { RuntimeDescriptorV1, SessionHandoffPrepareTargetFailure, SessionHandoffPrepareTargetRequest, SessionHandoffPrepareTargetResultGetSuccessResponse, SessionHandoffResumePlan, SessionHandoffStatus } from '@happier-dev/protocol';

import { readSessionHandoffAgentBundleFile } from '../../../session/handoff/agentBundle/file';
import { buildSessionHandoffAgentBundleTransferId } from '../../../session/handoff/agentBundle/transferPublication';
import { createSessionHandoffSourceExportStore } from '../../../session/handoff/state/sessionHandoffSourceExportStore';
import {
  createSessionHandoffPrepareTargetJobStore,
  type SessionHandoffPrepareTargetJobRecordInput,
} from '../../../session/handoff/prepare/sessionHandoffPrepareTargetJobStore';
import {
  releaseSessionHandoffPrepareTargetJobLease,
  tryAcquireSessionHandoffPrepareTargetJobLease,
} from '../../../session/handoff/prepare/sessionHandoffPrepareTargetJobLease';
import type { SessionHandoffAgentBundle } from '../../../session/handoff/types';
import type { ImportedSessionHandoffBundle } from '../../../session/handoff/types';
import type { MemberSessionHandoffImport } from '../../../session/handoff/agentBundle/memberImport';
import { ensureSessionHandoffWorkspaceCwd } from '../../../session/handoff/paths/sessionHandoffWorkspaceCwd';
import { expandHomeDirPath } from '../../../utils/path/expandHomeDirPath';
import { createManagedSessionDirectories } from '../../../session/creation/managedSessionDirectories';
import type { ManagedSessionDirectoryPayloadPlacement } from '../../../session/creation/managedSessionDirectories';

import {
  materializePrepareManagedWorkspaceSeed,
  handoffTransportUnavailable,
} from './prepareTransport';
import {
  buildPrepareJobRecord,
  buildPreparePendingStatus,
} from './prepareTargetState';

type SessionHandoffPrepareTargetJobStore = ReturnType<typeof createSessionHandoffPrepareTargetJobStore>;
type SessionHandoffSourceExportStore = ReturnType<typeof createSessionHandoffSourceExportStore>;
type HandoffPayloadTransport = import('./prepareTransport').HandoffPayloadTransport;

export type RunSessionHandoffPrepareTargetJobInput = Readonly<{
  activeServerDir: string;
  jobId: string;
  handoffId: string;
  createdAtMs: number;
  request: SessionHandoffPrepareTargetRequest;
  actualTransportStrategy: SessionHandoffPrepareTargetRequest['negotiatedTransportStrategy'];
  pendingStatus: SessionHandoffStatus;
  prepareTargetRequest?: SessionHandoffPrepareTargetRequest;
  prepareJobStore: SessionHandoffPrepareTargetJobStore;
  sourceExportStore: SessionHandoffSourceExportStore;
  prepareTargetJobLeaseOwnerId: string;
  acquirePayloadTransport?: (request: SessionHandoffPrepareTargetRequest) => Promise<HandoffPayloadTransport>;
  resolveExistingSessionState?: (request: SessionHandoffPrepareTargetRequest, targetPath: string) => Promise<ImportedSessionHandoffBundle>;
  managedDirectoryPayloadPlacement?: ManagedSessionDirectoryPayloadPlacement;
  /** Asked with the received bundle's Agent, before anything of it is placed here. */
  readImportRefusal?: (agentId: string) => Promise<Readonly<{ errorCode: string; error: string }> | null>;
  /** Guest on a separate-users Machine: the import runs as the member, and without Manage the cwd too. */
  memberImport?: MemberSessionHandoffImport;
  importSessionBundle: (
    bundle: SessionHandoffAgentBundle,
    targetPath: string,
    sessionStorageMode: 'direct' | 'persisted',
    sessionId?: string,
  ) => Promise<Readonly<{
    remoteSessionId: string;
    directSource: Record<string, unknown>;
    runtimeDescriptorV1?: RuntimeDescriptorV1;
    resume: SessionHandoffResumePlan;
  }>>;
}>;

function resolveTypedImportFailure(error: unknown): SessionHandoffPrepareTargetFailure | null {
  const code = readSessionHandoffTypedImportFailureCode(error);
  return code ? { code } : null;
}

function resolveTypedImportFailureMessage(
  failure: SessionHandoffPrepareTargetFailure,
): string {
  if (failure.code === 'existing_session_state_unavailable') return 'The target native session state is unavailable. Turn on Transfer session data.';
  if (failure.code === 'existing_session_state_unsupported') return 'This Agent cannot verify existing native session state';
  return failure.code === 'target_identity_conflict'
    ? 'The native handoff target conflicts with the exported session identity'
    : 'The installed Agent version cannot safely import this handoff';
}

function resolvePrepareTargetFailureCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    && (error.code === SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING || error.code === 'handoff_existing_state_update_required' || error.code === 'workspace_private_checkout_review_required'
      || MACHINES_UNREACHABLE_CODES.has(error.code)
      || error.code === SESSION_HANDOFF_GUEST_UNSUPPORTED || error.code === MACHINE_MANAGE_REQUIRED || error.code === 'transport_unavailable' || error.code === 'handoff_admission_mismatch')) {
    return error.code;
  }
  return undefined;
}

export async function runSessionHandoffPrepareTargetJob(
  params: RunSessionHandoffPrepareTargetJobInput,
): Promise<void> {
  const {
    activeServerDir,
    jobId,
    handoffId,
    createdAtMs,
    request,
    actualTransportStrategy: initialTransportStrategy,
    pendingStatus,
    prepareTargetRequest: initialPrepareTargetRequest,
    prepareJobStore,
    sourceExportStore,
    prepareTargetJobLeaseOwnerId,
    importSessionBundle,
  } = params;

  let leaseId: string | undefined;
  let prepareTargetRequest: SessionHandoffPrepareTargetRequest | undefined = initialPrepareTargetRequest ?? request;
  let actualTransportStrategy = initialTransportStrategy;
  let agentBundle: SessionHandoffAgentBundle | null = null;
  let bundleFilePath: string | undefined;
  let payloadTransport: HandoffPayloadTransport | undefined;
  const managedDirectories = createManagedSessionDirectories({ activeServerDir, payloadPlacement: params.managedDirectoryPayloadPlacement });
  const managedIdentity = request.targetDirectory?.kind === 'managed'
    && typeof request.operationId === 'string' && typeof request.sessionId === 'string'
    ? { operationId: request.operationId, sessionId: request.sessionId }
    : null;
  let managedAllocationPrepared = false;
  let targetReady = false;
  let prepareCancelled = false;

  const persistJobRecord = async (jobRecord: SessionHandoffPrepareTargetJobRecordInput) => {
    const mergedWithRequest =
      prepareTargetRequest && !jobRecord.prepareTargetRequest
        ? {
            ...jobRecord,
            prepareTargetRequest,
          }
        : jobRecord;
    if (mergedWithRequest.prepareTargetRequest) {
      prepareTargetRequest = prepareTargetRequest ?? mergedWithRequest.prepareTargetRequest;
    }
    const outcome = await prepareJobStore.write(mergedWithRequest, 'prepare');
    prepareCancelled = outcome.kind !== 'written';
    return outcome;
  };

  try {
    const assertPrepareJobNotCancelled = async (): Promise<void> => {
      const latestJob = await prepareJobStore.read(jobId);
      if (latestJob?.cancelRequestedAtMs) {
        throw new Error(`Session handoff prepare aborted: ${handoffId}`);
      }
    };

    const leaseAttempt = await tryAcquireSessionHandoffPrepareTargetJobLease({
      activeServerDir,
      jobId,
      ownerId: prepareTargetJobLeaseOwnerId,
      nowMs: Date.now(),
    });
    if (!leaseAttempt.acquired) {
      return;
    }

    leaseId = leaseAttempt.lease.leaseId;

    try {
      const wasCancelledBeforeImport = await prepareJobStore.read(jobId);
      if (wasCancelledBeforeImport?.cancelRequestedAtMs) {
        const abortedAtMs = Date.now();
        await persistJobRecord(buildPrepareJobRecord({
          jobId,
          handoffId,
          createdAtMs,
          updatedAtMs: abortedAtMs,
          cancelRequestedAtMs: wasCancelledBeforeImport.cancelRequestedAtMs,
          abortedAtMs,
          status: {
            ...pendingStatus,
            status: 'aborted',
          },
        }));
        return;
      }

      let localSourceExport: Awaited<ReturnType<SessionHandoffSourceExportStore['load']>> = null;
      if (request.stateTransfer !== 'existing') {
        if (request.sourceMachineId === request.targetMachineId) {
          localSourceExport = await sourceExportStore.load(handoffId);
          if (!localSourceExport?.agentBundle || (request.sessionId !== undefined && localSourceExport.sessionId !== request.sessionId)
              || localSourceExport.sourceMachineId !== request.sourceMachineId
              || localSourceExport.targetMachineId !== request.targetMachineId) throw handoffTransportUnavailable();
          bundleFilePath = localSourceExport.agentBundle.filePath;
        } else {
          if (!params.acquirePayloadTransport) throw handoffTransportUnavailable();
          payloadTransport = await params.acquirePayloadTransport(request);
          actualTransportStrategy = payloadTransport.strategy;
          const agentBundlePublicationForProgress = request.handoffMetadataV2?.agentBundleTransferPublication;
          let lastAgentBundleProgressPersistedAtMs = 0;
          const reportAgentBundleTransferProgress = agentBundlePublicationForProgress
            ? async (receivedBytes: number): Promise<void> => {
              const totalBytes = agentBundlePublicationForProgress.sizeBytes;
              const nowMs = Date.now();
              if (receivedBytes < totalBytes && nowMs - lastAgentBundleProgressPersistedAtMs < 250) {
                return;
              }
              lastAgentBundleProgressPersistedAtMs = nowMs;
              await persistJobRecord(buildPrepareJobRecord({
                jobId,
                handoffId,
                createdAtMs,
                updatedAtMs: nowMs,
                status: buildPreparePendingStatus({
                  handoffId,
                  jobId,
                  transportStrategy: actualTransportStrategy,
                  recoveryActions: pendingStatus.recoveryActions,
                  phaseDetail: receivedBytes < totalBytes ? 'transferring_session' : 'importing_session',
                  sessionTransfer: {
                    currentBytes: Math.min(receivedBytes, totalBytes),
                    totalBytes,
                  },
                }),
              }));
            }
            : undefined;
          bundleFilePath = await sourceExportStore.prepareReceivedAgentBundleFilePath(handoffId);
          await payloadTransport.requestPayload({ transferId: buildSessionHandoffAgentBundleTransferId(handoffId), destinationPath: bundleFilePath,
            ...(reportAgentBundleTransferProgress ? { onProgress: reportAgentBundleTransferProgress } : {}) });
        }
        agentBundle = await readSessionHandoffAgentBundleFile(bundleFilePath);
        const refusal = await params.readImportRefusal?.(agentBundle.agentId);
        if (refusal) throw Object.assign(new Error(refusal.error), { code: refusal.errorCode });
        const importing = await persistJobRecord(buildPrepareJobRecord({
          jobId,
          handoffId,
          createdAtMs,
          updatedAtMs: Date.now(),
          status: buildPreparePendingStatus({
            handoffId,
            jobId,
            transportStrategy: actualTransportStrategy,
            recoveryActions: pendingStatus.recoveryActions,
            phaseDetail: 'importing_session',
          }),
        }));
        if (importing.kind !== 'written') return;
      }

      const managedAllocation = managedIdentity ? await managedDirectories.allocateForHandoff(managedIdentity) : null;
      const targetPath = managedAllocation
        ? managedAllocation.directory
        : request.sourceMachineId === request.targetMachineId
          ? expandHomeDirPath(request.targetPath.trim())
          : request.targetPath;
      managedAllocationPrepared = managedIdentity !== null;
      if (managedIdentity && managedAllocation) {
        const seed = await managedDirectories.prepareSeed(managedAllocation.allocationId);
        await materializePrepareManagedWorkspaceSeed({ request, targetPath,
          localSourceExport, payloadTransport,
          assertCanContinue: assertPrepareJobNotCancelled,
          prepareEntryAccess: seed.prepareEntryAccess,
        });
        // Seed promotion replaces the leaf; restore the admitted exact-UID ACL.
        await seed.restoreProtection();
      }
      const workspace = !managedIdentity && request.workspaceRootPath !== undefined && request.workspaceSessionRelativeCwd !== undefined
        ? { rootPath: request.workspaceRootPath, sessionRelativeCwd: request.workspaceSessionRelativeCwd } : undefined;
      const sessionStorageMode = request.targetSessionStorageMode ?? request.sourceSessionStorageMode;
      const existingState = request.stateTransfer === 'existing' ? await (() => {
        if (!params.resolveExistingSessionState) throw Object.assign(new Error('Existing native session resolver is unavailable'), { code: 'existing_session_state_unsupported' });
        return params.resolveExistingSessionState(request, targetPath);
      })() : undefined;
      if (workspace && params.memberImport?.workspaceRoot === undefined) {
        await ensureSessionHandoffWorkspaceCwd({
          workspaceRootPath: workspace.rootPath,
          sessionRelativeCwd: workspace.sessionRelativeCwd,
          targetPath,
        });
      }
      const imported = existingState ?? (params.memberImport
          ? await params.memberImport.import({ bundle: agentBundle!, bundleFilePath, targetPath, sessionStorageMode, sessionId: request.sessionId,
            ...(workspace ? { workspace } : {}), signal: new AbortController().signal })
          : await importSessionBundle(agentBundle!, targetPath, sessionStorageMode, request.sessionId));
      const directSource = ExternalSessionsSourceSchema.parse(imported.directSource);
      const readyForCutoverStatusBase: SessionHandoffStatus = {
        ...pendingStatus,
        status: 'ready_for_cutover',
        phase: 'staging_target',
        transportStrategy: actualTransportStrategy,
      };
      const readyForCutoverStatus: SessionHandoffStatus = {
        ...readyForCutoverStatusBase,
        progress: {
          updatedAtMs: Date.now(),
          checkpoint: 'import_session',
          planned: {},
          transferred: {},
          current: { phaseDetail: 'ready_for_cutover' },
          resumable: false,
        },
      };
      const prepareResult: SessionHandoffPrepareTargetResultGetSuccessResponse = {
        handoffId,
        status: readyForCutoverStatus,
        remoteSessionId: imported.remoteSessionId,
        directSource,
        ...(imported.runtimeDescriptorV1 ? { runtimeDescriptorV1: imported.runtimeDescriptorV1 } : {}),
        resume: managedIdentity ? { ...imported.resume, directory: targetPath, directoryKind: 'managed' } : imported.resume,
      };
      const prepared = await persistJobRecord(buildPrepareJobRecord({
        jobId,
        handoffId,
        createdAtMs,
        updatedAtMs: Date.now(),
        completedAtMs: Date.now(),
        status: readyForCutoverStatus,
        prepareTargetResult: prepareResult,
      }));
      targetReady = prepared.kind === 'written';
    } catch (error) {
      const failedAtMs = Date.now();
      const currentJob = await prepareJobStore.read(jobId);
      const typedImportFailure = resolveTypedImportFailure(error);
      const lastErrorCode = typedImportFailure?.code ?? resolvePrepareTargetFailureCode(error);
      const missingAgent = lastErrorCode === SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING;
      const lastErrorMessage = typedImportFailure
        ? resolveTypedImportFailureMessage(typedImportFailure)
        : missingAgent
          ? 'The Agent is not installed on the destination.'
          : error instanceof Error ? error.message : 'Failed to prepare handoff target';
      const { failure: _previousFailure, ...currentStatusWithoutFailure } =
        currentJob?.status ?? pendingStatus;
      const failedStatus: SessionHandoffStatus = {
        ...currentStatusWithoutFailure,
        status: typedImportFailure?.code === 'target_identity_conflict'
          ? 'reconciliation_required'
          : typedImportFailure || missingAgent
            ? 'failed'
            : 'awaiting_recovery',
        ...(typedImportFailure ? { failure: typedImportFailure } : {}),
        ...(typedImportFailure || missingAgent ? { recoveryActions: [] } : {}),
      };
      await persistJobRecord(buildPrepareJobRecord({
        jobId,
        handoffId,
        createdAtMs,
        updatedAtMs: failedAtMs,
        failedAtMs,
        ...(lastErrorCode ? { lastErrorCode } : {}),
        lastErrorMessage,
        ...(error instanceof SessionHandoffTypedImportError ? { diagnostics: error.diagnostics } : {}),
        ...(typedImportFailure || missingAgent ? { failureCause: projectActionFailureCauseV1(error, 'session_handoff.target_import', { allowUnknownErrorCode: true }) } : {}),
        status: failedStatus,
      }));
      if (typedImportFailure) {
        logger.debug('[session-handoff] Target import failed', {
          phase: 'session_handoff.target_import', code: typedImportFailure.code,
          diagnostics: error instanceof SessionHandoffTypedImportError ? error.diagnostics : [],
        });
      }
    }
  } finally {
    try {
      // The receiver may finish after Abort removed its files.
      if (prepareCancelled && payloadTransport && bundleFilePath) {
        await rm(bundleFilePath, { force: true }).catch(error => {
          logger.warnLocalFile('[session-handoff] Cancelled prepare payload cleanup failed', {
            errorClass: error instanceof Error ? error.name : 'unknown',
          });
        });
      }
      await payloadTransport?.release();
      if (managedIdentity && managedAllocationPrepared && !targetReady) {
        await managedDirectories.abortHandoff(managedIdentity);
      }
    } finally {
      if (leaseId) {
        await releaseSessionHandoffPrepareTargetJobLease({
          activeServerDir, jobId, ownerId: prepareTargetJobLeaseOwnerId, leaseId,
        });
      }
    }
    // Abort may have recorded cancellation after ready publication while our
    // writer lease prevented its cleanup. Once released, later aborts can
    // clean directly; earlier cancellations are completed by this writer.
    if (managedIdentity && managedAllocationPrepared && targetReady
      && (await prepareJobStore.read(jobId))?.cancelRequestedAtMs) {
      await managedDirectories.abortHandoff(managedIdentity);
    }
  }
}
