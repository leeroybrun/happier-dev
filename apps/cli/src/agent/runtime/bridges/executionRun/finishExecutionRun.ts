import { randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';

import type { ACPMessageData, ACPProvider } from '@/api/session/sessionMessageTypes';
import type { ExecutionRunIntentProfile, ExecutionRunStructuredMeta } from '@/agent/executionRuns/profiles/ExecutionRunIntentProfile';
import {
  resolveExecutionRunIntentProfile,
  resolveExecutionRunIntentProfileFromCatalog,
  type ExecutionRunProfileContributionCatalog,
} from '@/agent/executionRuns/profiles/intentRegistry';
import type { ExecutionRunController } from '@/agent/executionRuns/controllers/types';
import { readBackendResumableRuntimeId } from '@/agent/executionRuns/controllers/types';
import type { ExecutionRunState } from './executionRunTypes';
import type { ExecutionBudgetRegistry } from '@/daemon/executionBudget/ExecutionBudgetRegistry';
import {
  retainExecutionRunState,
  writeExecutionRunMarker,
  type RetainedExecutionRunWorkerUpdate,
} from '@/daemon/executionRunRegistry';
import { composeExecutionRunWorkerUpdate } from './executionRunWorkerUpdate';
import { readBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { PAIRING_CONTENT_RELINK_REQUIRED } from '@happier-dev/protocol/crypto/pairingProvisioning';
import type { ExecutionRunResumeHandle } from '@happier-dev/protocol';
import type { ExecutionRunTranscriptPublisher } from './executionRunTranscriptPublisher';
import {
  createExecutionRunTranscriptCustodyError,
  isExecutionRunTranscriptCustodyError,
  projectSideQuestionTranscriptMeta,
  shouldPublishExecutionRunTranscriptMarker,
} from './executionRunTranscriptPublisher';
import { buildExecutionRunConnectedServicesCleanupReceipt } from './connectedServicesCleanupReceipt';
import type { ReviewRunCommentService } from '@/agent/executionRuns/profiles/review/reviewComments';
import { materializeReviewFindings, readExecutionRunWorkflowReviewContext, readReviewFindingsMaterializationError } from './materializeReviewFindings';
import { projectExecutionRunPublicState } from './publicState';
import { createExecutionRunSidechainStreamText } from './sidechainStreamText';
import { projectExecutionRunError, readExecutionRunRuntimeIssue } from './errors';
import { createExecutionRunOccurrenceWitnessRegistry, projectExecutionRunInputTurns } from './runOccurrenceWitness';
import { redactTranscriptSecrets } from '@/api/session/client/transport/transcriptSecretRedaction';
import { logger } from '@/ui/logger';

type EnqueueMarkerWrite = (runId: string, write: () => Promise<void>) => Promise<void>;

function readExecutionRunMarkerResultSizeBytes(value: unknown): number | undefined {
  let serialized: string | undefined;
  if (typeof value === 'string') {
    serialized = value;
  } else {
    try {
      serialized = JSON.stringify(value);
    } catch {
      return undefined;
    }
  }
  if (serialized === undefined) return undefined;

  return Buffer.byteLength(serialized, 'utf8');
}

export function isRecordOutput(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The Run envelope's prose is its `summary`. Its `error` was projected by `projectExecutionRunError`
 * (or read through `readExecutionRunErrorMessage`), which already masked the message once.
 */
export function redactTerminalProse<T extends Readonly<{ summary?: unknown }>>(value: T): T {
  if (typeof value.summary !== 'string') return value;
  const summary = redactTranscriptSecrets(value.summary);
  return summary === value.summary ? value : { ...value, summary };
}

type FinishRunNext = Omit<
  ExecutionRunState,
  | 'runId'
  | 'callId'
  | 'sidechainId'
    | 'sessionId'
    | 'depth'
    | 'intent'
    | 'profileId'
    | 'profileSourceCustody'
    | 'backendTarget'
  | 'backendId'
  | 'instructions'
  | 'permissionMode'
  | 'retentionPolicy'
  | 'runClass'
  | 'ioMode'
  | 'startedAtMs'
  | 'resumeHandle'
> & {
  status: ExecutionRunState['status'];
  finishedAtMs: number;
};

export async function finishExecutionRun(args: Readonly<{
  runId: string;
  next: FinishRunNext;
  toolResult: { output: unknown; isError?: boolean; meta?: Record<string, unknown> };
  structuredMeta?: ExecutionRunStructuredMeta;
  runs: Map<string, ExecutionRunState>;
  controllers: Map<string, ExecutionRunController>;
  budgetRegistry: ExecutionBudgetRegistry | null;
  parentProvider: ACPProvider;
  sendAcp: ExecutionRunTranscriptPublisher;
  enqueueMarkerWrite: EnqueueMarkerWrite;
  terminalMarkerWritePromises: Map<string, Promise<void>>;
  settleRequests?: (run: ExecutionRunState, controller: ExecutionRunController | undefined) => Promise<void>;
  onWorkerUpdateRetained?: (input: RetainedExecutionRunWorkerUpdate) => void | Promise<void>;
  profileCatalog?: ExecutionRunProfileContributionCatalog;
  reviewComments?: ReviewRunCommentService;
}>): Promise<boolean> {
  const existing = args.runs.get(args.runId);
  if (!existing || existing.status !== 'running' || args.terminalMarkerWritePromises.has(args.runId)) return false;
  // The promise also claims finalization while the public state is still running.
  const settlement = Promise.withResolvers<void>();
  args.terminalMarkerWritePromises.set(args.runId, settlement.promise);
  const currentController = args.controllers.get(args.runId);
  if (currentController) currentController.terminalMarkerWritePromise = settlement.promise;
  try {
  // The terminal result is stored, published and materialized from here, while the launch that
  // registered secrets may still be live. A profile already masked the content it decoded; the
  // host composes the summary, the only prose this writer masks; error messages come masked from the projector.
  const next = redactTerminalProse(args.next);
  const inputStructuredMeta = args.structuredMeta;
  const terminalEventId = randomUUID();

  // A retained result already published by the host was masked when it was stored.
  let toolResult = isRecordOutput(args.toolResult.output) && args.toolResult.output !== existing.latestToolResult
    ? { ...args.toolResult, output: redactTerminalProse(args.toolResult.output) } : args.toolResult;
  let structuredMeta = inputStructuredMeta;
  let terminalizationError: unknown = null;
  let reviewRecordError: unknown;
  let profile: ExecutionRunIntentProfile | undefined;
  try {
    profile = args.profileCatalog
      ? resolveExecutionRunIntentProfileFromCatalog(args.profileCatalog, existing.intent, existing.profileId, existing.profileSourceCustody)
      : resolveExecutionRunIntentProfile(existing.intent);
    if (next.status === 'failed' || next.status === 'cancelled') {
      const settled = await profile.onTerminal?.({ start: existing, status: next.status, finishedAtMs: next.finishedAtMs,
        structuredMeta: structuredMeta ?? existing.structuredMeta,
        ...(currentController?.kind === 'backend' ? { rawText: currentController.buffer } : {}),
        ...(next.error ? { diagnostic: next.error } : {}) });
      if (settled) {
        structuredMeta = settled.structuredMeta;
        toolResult = { ...toolResult, output: settled.toolResultOutput,
          meta: { ...toolResult.meta, ...(structuredMeta ? { happier: structuredMeta } : {}) } };
      }
    }
  } catch (error) { terminalizationError = error; }
  const controller = args.controllers.get(args.runId);
  // Approval replay compares occurrence identity after settlement too. Capture
  // the canonical projection before controller retirement removes its witness.
  const inputTurns = projectExecutionRunInputTurns({
    runId: args.runId, retained: existing.inputTurns, controller,
    reader: createExecutionRunOccurrenceWitnessRegistry(args.controllers).reader,
  });
  const reviewContext = readExecutionRunWorkflowReviewContext(controller?.kind === 'backend' ? controller : undefined);
  // Closing a retained runtime can settle the exact output already published by
  // its last turn. Reusing that host-owned object must not repeat comment writes.
  const reusesPublishedResult = next.status === 'succeeded' && toolResult.output !== undefined
    && toolResult.output === existing.latestToolResult && structuredMeta === existing.structuredMeta;
  const projected: Awaited<ReturnType<typeof materializeReviewFindings>> = reusesPublishedResult
    ? { toolResult, structuredMeta }
    : await materializeReviewFindings({ run: existing, toolResult, structuredMeta,
    expectFindings: next.status === 'succeeded' || (next.status === 'failed'
      && (inputStructuredMeta?.kind === 'review_findings.v2' || inputStructuredMeta?.kind === 'review_findings.v1'))
      || (next.status === 'cancelled' && structuredMeta !== inputStructuredMeta && structuredMeta?.kind === 'review_findings.v2'),
    reviewComments: args.reviewComments, ...reviewContext });
  const materializationError = next.status === 'cancelled' ? undefined : readReviewFindingsMaterializationError(projected.materialization);
  toolResult = projected.toolResult;
  structuredMeta = projected.structuredMeta;

  const resumeHandle: ExecutionRunResumeHandle | null = (() => {
    if (existing.retentionPolicy !== 'resumable') return null;
    const providerSessionId = readBackendResumableRuntimeId(args.controllers.get(args.runId) ?? null, existing.resumeHandle);
    if (typeof providerSessionId === 'string' && providerSessionId.trim().length > 0) {
      return { kind: 'provider_session.v1', backendTarget: readBackendTargetRefV2(existing.backendTarget), providerSessionId };
    }
    return existing.resumeHandle ?? null;
  })();

  const ownedVendorSessionId = controller?.kind === 'backend' ? controller.backend.readOwnedVendorSessionId?.() : null;
  let updated: ExecutionRunState = {
    ...existing,
    ...(ownedVendorSessionId ? { ownedVendorSessionId } : {}),
    terminalOccurrenceId: terminalEventId,
    ...(inputTurns ? { inputTurns } : {}),
    status: materializationError ? 'failed' : next.status,
    summary: next.summary ?? existing.summary,
    finishedAtMs: next.finishedAtMs,
    error: next.error ?? materializationError,
    ...(structuredMeta ? { structuredMeta } : {}),
    latestToolResult: toolResult.output,
    ...(existing.retentionPolicy === 'resumable' ? { resumeHandle } : {}),
  };

  if (!reusesPublishedResult || updated.status !== 'succeeded' || updated.summary !== existing.summary) {
    try { await args.reviewComments?.settleRound(updated); }
    catch (error) {
      logger.warn('[ExecutionRun] The Review record of an ended Run could not be stored', { runId: updated.runId });
      const issue = readExecutionRunRuntimeIssue(error);
      if (updated.status === 'succeeded') {
        // The review is done: keep its answer and report beside it that its record was not stored.
        updated = { ...updated, error: projectExecutionRunError(error, { runId: args.runId }) };
      } else {
        reviewRecordError = error;
        if (updated.error && issue?.code === PAIRING_CONTENT_RELINK_REQUIRED) {
          // Surface the Review access issue while retaining the original Run failure.
          updated = { ...updated, error: { ...updated.error, runtimeIssueV1: issue } };
        }
      }
    }
  }
  // The round is written, so its Discussion key goes. The next round brings its own.
  if (updated.requesterReviewPorts?.holdsReviewKey) {
    updated = { ...updated, requesterReviewPorts: undefined, installedReviewCustody: 'refused' };
  }
  // Comment, Review record and transcript writes precede terminal observation.
  if (args.runs.get(args.runId)?.promoted === true) updated = { ...updated, promoted: true };
  const shouldPublishTranscriptMarker = profile && shouldPublishExecutionRunTranscriptMarker(profile, {
    sessionId: updated.sessionId, launchOrigin: updated.launch?.launchOrigin,
    intent: updated.intent, promoted: updated.promoted,
  });

  // A one-off Run that streams nothing writes its answer once, when it is done. Ending before that keeps the text so far.
  const textSoFar = next.status !== 'succeeded' && existing.runClass === 'bounded' && existing.sessionId !== null
    && profile && profile.transcriptMaterialization !== 'none' && controller?.kind === 'backend' && !controller.streamWriter
    ? createExecutionRunSidechainStreamText(profile)(controller.buffer, undefined, controller.turnResultContract)?.trim() : undefined;
  if (textSoFar) {
    const meta = projectSideQuestionTranscriptMeta(existing);
    try {
      await args.sendAcp(args.parentProvider, { type: 'message', message: textSoFar, sidechainId: existing.sidechainId }, meta ? { meta } : undefined);
    } catch (error) {
      logger.warn('[ExecutionRun] The text so far of an ended Run could not be stored', {
        runId: args.runId, code: projectExecutionRunError(error, { runId: args.runId }).code,
      });
    }
  }

  const mergedMeta = (() => {
    const base = toolResult.meta ? { ...toolResult.meta } : {};
    if (resumeHandle) {
      (base as any).happierExecutionRun = {
        resumeHandle,
      };
    }
    return base;
  })();
  // Retirement reuses a turn already published by the host. Republishing it
  // would hold durable settlement and native cleanup behind a retiring Home.
  if (!terminalizationError && shouldPublishTranscriptMarker && !reusesPublishedResult) {
    try {
      await args.sendAcp(
        args.parentProvider,
        {
          type: 'tool-result',
          callId: existing.callId,
          output: toolResult.output,
          id: updated.intent === 'side_question' ? updated.callId : terminalEventId,
          ...(toolResult.isError || updated.status === 'failed' ? { isError: true } : {}),
        },
        {
          retainOnPersistenceFailure: false,
          ...(updated.intent === 'side_question' ? { localId: terminalEventId } : {}),
          ...(Object.keys(mergedMeta).length > 0 ? { meta: mergedMeta } : {}),
        },
      );
    } catch {
      terminalizationError = createExecutionRunTranscriptCustodyError();
    }
  }
  if (terminalizationError) {
    if (isExecutionRunTranscriptCustodyError(terminalizationError)) {
      const publicationError = terminalizationError as ReturnType<typeof createExecutionRunTranscriptCustodyError>;
      const error = { code: publicationError.code, message: publicationError.message };
      if (updated.status === 'succeeded') {
        // The work is done: keep its answer and report beside it that the transcript row was not stored.
        updated = { ...updated, error };
        terminalizationError = undefined;
        logger.warn('[ExecutionRun] Kept a finished answer whose transcript row could not be stored', {
          runId: updated.runId, code: error.code,
        });
      } else {
        // How and why the Run ended stands; that its last row was not stored never replaces it.
        if (updated.error) {
          logger.warn('[ExecutionRun] Kept why a Run ended when its last transcript row could not be stored', {
            runId: updated.runId, code: error.code,
          });
        }
        updated = { ...updated, error: updated.error ?? error };
      }
    } else {
      const message = terminalizationError instanceof Error ? terminalizationError.message : 'Execution failed';
      const alreadyFailed = updated.status === 'failed';
      updated = {
        ...updated,
        status: 'failed',
        summary: alreadyFailed ? updated.summary : message,
        error: alreadyFailed && updated.error
          ? updated.error
          : projectExecutionRunError(terminalizationError, { runId: args.runId }),
      };
    }
  }
  args.runs.set(args.runId, updated);
  await args.settleRequests?.(updated, currentController);
  args.budgetRegistry?.releaseExecutionRun(args.runId);

  const resultSizeBytes = readExecutionRunMarkerResultSizeBytes(toolResult.output);

  // Best-effort: update daemon-visible marker for machine-wide run visibility.
  const cleanupReceipt = buildExecutionRunConnectedServicesCleanupReceipt(
    updated.launch?.connectedServicesRegistration,
  );
  const { requestedConfiguration, resolvedSelection } = projectExecutionRunPublicState(updated);
  const parentWorkerUpdate = composeExecutionRunWorkerUpdate(updated, terminalEventId);
  const markerPayload = {
    pid: process.pid,
    ...(updated.requesterWorkAttributionV1 ? { requesterWorkAttributionV1: updated.requesterWorkAttributionV1 } : {}),
    happySessionId: existing.sessionId,
    runId: updated.runId,
    callId: updated.callId,
    sidechainId: updated.sidechainId,
    intent: updated.intent,
    backendTarget: readBackendTargetRefV2(updated.backendTarget),
    ...(updated.launch?.launchOrigin ? { launchOrigin: updated.launch.launchOrigin } : {}),
    ...(requestedConfiguration ? { requestedConfiguration } : {}),
    ...(resolvedSelection ? { resolvedSelection } : {}),
    permissionMode: updated.permissionMode,
    approvalProfileId: updated.approvalProfileId ?? null,
    retentionPolicy: updated.retentionPolicy,
    runClass: updated.runClass,
    ioMode: updated.ioMode,
    status: updated.status,
    ...(updated.notifyParentOnCompletion === true ? { notifyParentOnCompletion: true } : {}),
    startedAtMs: updated.startedAtMs,
    updatedAtMs: next.finishedAtMs,
    finishedAtMs: next.finishedAtMs,
    ...(updated.error?.code ? { errorCode: updated.error.code } : {}),
    ...(resultSizeBytes === undefined ? {} : { resultSizeBytes }),
    ...(cleanupReceipt
      ? { executionRunConnectedServicesCleanupReceiptV1: cleanupReceipt }
      : {}),
  } as const;

  // A parent completion is durable input, not merely daemon visibility.
  await args.enqueueMarkerWrite(args.runId, async (): Promise<void> => {
    const promoted = args.runs.get(args.runId)?.promoted === true;
    await retainExecutionRunState(promoted && !updated.promoted ? { ...updated, promoted } : updated,
      parentWorkerUpdate ?? undefined);
    if (parentWorkerUpdate) await args.onWorkerUpdateRetained?.(parentWorkerUpdate);
    try {
      await writeExecutionRunMarker(markerPayload);
    } catch (error) {
      if (parentWorkerUpdate) throw error;
    }
  });

  if (terminalizationError) throw terminalizationError;
  if (reviewRecordError) throw reviewRecordError;
  return true;
  } finally {
    args.terminalMarkerWritePromises.delete(args.runId);
    if (args.runs.get(args.runId)?.status === 'running' && currentController?.terminalMarkerWritePromise === settlement.promise) {
      currentController.terminalMarkerWritePromise = undefined;
    }
    settlement.resolve();
  }
}
