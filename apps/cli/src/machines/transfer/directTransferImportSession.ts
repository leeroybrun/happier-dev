import { createFiniteTransferRecipient, createTransferRecipientKeyPair, openFiniteTransfer } from '@happier-dev/transfers/node';
import { selectTransferEnvelopeFormat, type FiniteCarrierAdmission, type FiniteTransferRecipient, type TransferEnvelopeFormat } from '@happier-dev/transfers';
import { clampTransferChunkBytes } from '@happier-dev/transfers/node';
import {
  abortUploadTransferSession,
  createTransferSessionLifecycle,
  finalizeUploadTransferSession,
  openUploadTransferSession,
  writeUploadTransferChunk,
  type TransferSessionLifecycle,
} from '@happier-dev/transfers/node';
import { TransferSessionStore } from '@happier-dev/transfers/node';
import type { ComposerMediaStageUploadTargetDeps } from '@/transfers/targets/resolveComposerMediaStageUploadTarget';
import {
  createTransferUploadInitTargetResolver,
  type TransferUploadInitRequest,
  type TransferUploadInitAttachmentDeps,
} from '@/transfers/targets/resolveTransferUploadInitTarget';
import type { WorkspaceFinalizeFileOperationsFactory, WorkspaceFileUploadTargetFailure } from '@/transfers/targets/resolveWorkspaceFileUploadTarget';
import { configuration } from '@/configuration';
import { randomBytes } from 'node:crypto';
import { copyFile, rename, rm } from 'node:fs/promises';
import type { FilesystemAccessPolicy } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemAccessPolicy';
import { assertPreparedFilesystemTransferScope, readFilesystemTransferErrorCode, type PreparedFilesystemTransferScope } from './preparedFilesystemTransferScope';
import type { LiveWorkProducerV1, LiveWorkInventoryV1, LiveWorkItemV1 } from '@/daemon/lifecycle/managedActivity';
import type { DaemonAdmissionDrain } from '@/daemon/lifecycle/admissionDrain';

export type DirectTransferImportOpenRequest = Readonly<{
  workingDirectory: string;
  additionalAllowedWriteDirs?: readonly string[];
  sessionRpcTransferMaxBytes?: number | null;
}> & TransferUploadInitRequest;

export type DirectTransferImportOpenResponse = Readonly<{
  uploadId: string;
  destDisplayPath: string;
  expectedSizeBytes: number;
  chunkSizeBytes: number;
  recipientPublicKeyBase64: string;
  expiresAt: number;
}>;

export type PreparedImportTransferSettlement = Readonly<
  | { success: true; finalized: FinalizedImportTransferResult; sha256: string }
  | { success: false; error: string; errorCode?: string }
>;

type FiniteImport = {
  recipient: FiniteTransferRecipient;
  start?: Readonly<{
    admission: FiniteCarrierAdmission;
    envelope: string;
    reader: ReturnType<typeof openFiniteTransfer>;
  }>;
};

type FiniteImportStartInput = Readonly<{
  uploadId: string;
  encryptedDataKeyEnvelopeBase64?: string;
  admission?: FiniteCarrierAdmission;
}>;

const finiteImportAdmissionMismatch = Object.freeze({ success: false as const, error: 'Upload transfer admission does not match' });

function matchesFiniteImportRequester(scope: PreparedFilesystemTransferScope | undefined, admission: FiniteCarrierAdmission | undefined): boolean {
  return !admission || !scope || admission.accountId === scope.requesterAccountId;
}

function readFiniteImportStart(finite: FiniteImport, session: NonNullable<ReturnType<TransferSessionStore['getUploadSession']>>,
  input: FiniteImportStartInput, mayStart: boolean): ReturnType<typeof openFiniteTransfer> | null {
  const { admission, encryptedDataKeyEnvelopeBase64: envelope, uploadId } = input;
  if (!admission) return null;
  if (!finite.start) {
    if (!mayStart || !envelope) return null;
    const start = {
      admission: { ...admission }, envelope,
      reader: openFiniteTransfer({
        context: { ...admission, transferId: uploadId, direction: 'upload' },
        manifest: { transferId: uploadId, sizeBytes: session.expectedSizeBytes,
          totalChunks: Math.max(1, Math.ceil(session.expectedSizeBytes / session.chunkSizeBytes)),
          ...(session.sha256Expected ? { manifestHash: `sha256:${session.sha256Expected}` } : {}),
          encryptedDataKeyEnvelopeBase64: envelope },
        recipient: finite.recipient,
      }),
    };
    finite.start = start;
    void start.reader.catch(() => { if (finite.start === start) delete finite.start; });
  }
  const start = finite.start;
  if (start.admission.homeId !== admission.homeId || start.admission.accountId !== admission.accountId
    || start.admission.grantId !== admission.grantId || (envelope !== undefined && (!mayStart || envelope !== start.envelope))) return null;
  return start.reader;
}

export type DirectTransferImportSessionManager = Readonly<{
  activity: LiveWorkProducerV1;
  issueImportOpenAuthorizationToken: (input: DirectTransferImportOpenRequest) => Readonly<{
    authorizationToken: string;
    expiresAt: number;
  }>;
  openTrustedImportSession: (input: DirectTransferImportOpenRequest, filesystemScope?: PreparedFilesystemTransferScope, privateStagingDirectory?: string, finite?: boolean) => Promise<
    | Readonly<{ success: true; response: DirectTransferImportOpenResponse }>
    | WorkspaceFileUploadTargetFailure
  >;
  openImportSession: (input: DirectTransferImportOpenRequest & Readonly<{
    authorizationToken: string;
  }>) => Promise<
    | Readonly<{ success: true; response: DirectTransferImportOpenResponse }>
    | Readonly<{ success: false; error: string }>
  >;
  writeImportTransferChunk: (input: Readonly<{
    uploadId: string;
    index: number;
    contentBase64?: string;
    payloadBase64?: string;
    encryptedDataKeyEnvelopeBase64?: string;
    admission?: FiniteCarrierAdmission;
  }>) => Promise<Readonly<{ success: true } | { success: false; error: string; errorCode?: string }>>;
  finalizeImportTransferSession: (input: FiniteImportStartInput) => Promise<
    Readonly<
      | { success: true; finalized: FinalizedImportTransferResult; sha256: string }
      | Readonly<{ success: false; error: string; errorCode?: string; keepSession?: boolean; expiresAt?: number }>
    >
  >;
  abortImportTransferSession: (
    input: Readonly<{ uploadId: string; admission?: FiniteCarrierAdmission }>,
    filesystemScope?: PreparedFilesystemTransferScope | null,
  ) => Promise<void | Readonly<{ aborted: boolean }>>;
  waitForImportTransferSettlement: (uploadId: string, filesystemScope: PreparedFilesystemTransferScope) => Promise<PreparedImportTransferSettlement>;
  cleanupExpiredImportSessions: (now?: number) => void;
  getNextImportSessionExpiryAt: () => number | null;
  readImportSessionExpiry: (uploadId: string) => number | null;
  countActiveImportSessions: () => number;
  close: () => Promise<void>;
}>;

type FinalizedImportTransferResult = Extract<
  Awaited<ReturnType<TransferSessionLifecycle['finalizeUploadTransferSession']>>,
  { success: true }
>['finalized'];

type ImportOpenAuthorizationRecord = Readonly<{
  scopeFingerprint: string;
  expiresAt: number;
}>;

function fingerprintImportOpenAuthorizationScope(input: DirectTransferImportOpenRequest): string {
  return JSON.stringify({
    workingDirectory: input.workingDirectory,
    t: 't' in input ? input.t : 'session_file_upload_v1',
    ...('t' in input && input.t === 'composer_media_stage_upload_v1'
      ? {
          executionTarget: input.executionTarget ?? null,
          owner: input.owner ?? null,
          mediaKind: input.mediaKind ?? null,
          mimeType: input.mimeType ?? null,
          name: input.name ?? null,
          sizeBytes: input.sizeBytes ?? null,
          sha256: input.sha256 ?? null,
        }
      : ('t' in input && input.t === 'session_attachment_upload_v1'
      ? {
          sessionId: input.sessionId,
          messageLocalId: input.messageLocalId ?? null,
          fileName: input.fileName ?? null,
          sizeBytes: input.sizeBytes ?? null,
          uploadLocation: input.uploadLocation ?? null,
          workspaceRootPath: input.workspaceRootPath ?? null,
          workspaceRelativeDir: input.workspaceRelativeDir ?? null,
          vcsIgnoreStrategy: input.vcsIgnoreStrategy ?? null,
          vcsIgnoreWritesEnabled: input.vcsIgnoreWritesEnabled ?? null,
        }
      : {
            path: input.path ?? null,
            sizeBytes: input.sizeBytes ?? null,
            overwrite: input.overwrite ?? null,
            ...(input.expectedHash === undefined ? {} : { expectedHash: input.expectedHash }),
            sha256: input.sha256 ?? null,
          })),
    additionalAllowedWriteDirs: input.additionalAllowedWriteDirs ? [...input.additionalAllowedWriteDirs] : null,
    sessionRpcTransferMaxBytes: input.sessionRpcTransferMaxBytes ?? null,
  });
}

export function createDirectTransferImportSessionManager(params?: Readonly<{
  admissionDrain?: Pick<DaemonAdmissionDrain, 'isQuiescing' | 'isFinalShutdown'>;
  ttlMs?: number;
  chunkSizeBytes?: number;
  accessPolicy?: FilesystemAccessPolicy;
  onActiveSessionCountChanged?: (count: number) => void;
  onActivity?: () => void;
  attachmentUpload?: TransferUploadInitAttachmentDeps;
  composerMediaStage?: ComposerMediaStageUploadTargetDeps;
  finalizeFileOperations?: WorkspaceFinalizeFileOperationsFactory;
}>): DirectTransferImportSessionManager {
  const store = new TransferSessionStore({
    ttlMs: params?.ttlMs ?? configuration.filesTransferSessionTtlMs,
  });
  const resolveTransferUploadInitTarget = createTransferUploadInitTargetResolver();
  const lifecycle = createTransferSessionLifecycle({
    store,
    chunkSizeBytes: clampTransferChunkBytes(
      params?.chunkSizeBytes ?? configuration.filesTransferChunkBytes,
    ),
  });
  const authorizationTtlMs = params?.ttlMs ?? configuration.filesTransferSessionTtlMs;
  const importOpenAuthorizations = new Map<string, ImportOpenAuthorizationRecord>();
  const activeImportSessionIds = new Map<string | Promise<unknown>, Readonly<{
    filesystemScope?: PreparedFilesystemTransferScope;
    settlement: Promise<PreparedImportTransferSettlement>;
    settle: (result: PreparedImportTransferSettlement) => void;
    nativeExpiry?: { at: number; cleanup?: Promise<void> };
    finiteImport?: FiniteImport;
  }>>();
  const activityListeners = new Set<() => void>();
  let closePromise: Promise<void> | null = null;
  const assertCurrentFilesystemOwner = async (scope: PreparedFilesystemTransferScope): Promise<void> => {
    if (closePromise) throw new Error('The prepared import owner is stopped');
    await scope.assertCurrentAuthority?.();
    if (closePromise) throw new Error('The prepared import owner is stopped');
  };
  const custodyFailure = (error: unknown) => ({
    success: false as const,
    error: error instanceof Error ? error.message : 'Filesystem transfer authority is unavailable',
    errorCode: readFilesystemTransferErrorCode(error),
  });
  const activeSessionCount = (): number => [...activeImportSessionIds.keys()].filter(key => typeof key === 'string').length;

  const publishActiveSessionCount = (): void => {
    for (const listener of activityListeners) {
      try { listener(); } catch { /* Observation cannot alter upload custody. */ }
    }
    if (!params?.onActiveSessionCountChanged) {
      return;
    }
    try {
      params.onActiveSessionCountChanged(activeSessionCount());
    } catch {
      // Best-effort only; observer failures must never break transfer finalization.
    }
  };

  const emitActivity = (): void => {
    for (const listener of activityListeners) {
      try { listener(); } catch { /* Observation cannot alter upload custody. */ }
    }
    if (!params?.onActivity) {
      return;
    }
    try {
      params.onActivity();
    } catch {
      // Best-effort only; observer failures must never break transfer finalization.
    }
  };

  const trackActiveImportSession = (uploadId: string | Promise<unknown>, filesystemScope?: PreparedFilesystemTransferScope, nativeExpiresAt?: number, finiteImport?: FiniteImport): void => {
    let settle!: (result: PreparedImportTransferSettlement) => void;
    const settlement = new Promise<PreparedImportTransferSettlement>((resolve) => { settle = resolve; });
    activeImportSessionIds.set(uploadId, { ...(filesystemScope ? { filesystemScope } : {}), settlement, settle,
      ...(finiteImport ? { finiteImport } : {}),
      ...(nativeExpiresAt !== undefined ? { nativeExpiry: { at: nativeExpiresAt } } : {}) });
    if (typeof uploadId === 'string') publishActiveSessionCount(); else emitActivity();
  };

  const untrackActiveImportSession = (uploadId: string | Promise<unknown>): void => {
    if (!activeImportSessionIds.delete(uploadId)) {
      return;
    }
    if (typeof uploadId === 'string') publishActiveSessionCount(); else emitActivity();
  };

  const cleanupExpiredImportOpenAuthorizations = (now = Date.now()): void => {
    for (const [authorizationToken, authorization] of importOpenAuthorizations) {
      if (authorization.expiresAt > now) continue;
      importOpenAuthorizations.delete(authorizationToken);
    }
  };

  const cleanupExpiredImportSessions = (now = Date.now()): void => {
    const previousCount = activeSessionCount();
    store.cleanupExpiredBestEffort(now);
    for (const [uploadId, active] of activeImportSessionIds) {
      if (typeof uploadId !== 'string') continue;
      const native = active.filesystemScope?.nativeImport;
      if (native && active.nativeExpiry) {
        if (active.nativeExpiry.at > now || active.nativeExpiry.cleanup) continue;
        active.nativeExpiry.cleanup = (async () => {
          try {
            await native.abortImportTransferSession({ uploadId });
            active.settle({ success: false, error: 'Prepared import transfer expired', errorCode: 'indeterminate' });
            untrackActiveImportSession(uploadId);
          } catch (error) {
            active.settle({ success: false, error: 'Native import cleanup could not be confirmed', errorCode: 'indeterminate' });
          }
        })();
        continue;
      }
      if (store.getUploadSession(uploadId)) continue;
      active.settle({ success: false, error: 'Prepared import transfer expired', errorCode: 'indeterminate' });
      activeImportSessionIds.delete(uploadId);
    }
    if (activeSessionCount() !== previousCount) publishActiveSessionCount();
  };

  const issueImportOpenAuthorizationToken = (input: DirectTransferImportOpenRequest): Readonly<{
    authorizationToken: string;
    expiresAt: number;
  }> => {
    cleanupExpiredImportOpenAuthorizations();
    const authorizationToken = randomBytes(24).toString('base64url');
    const expiresAt = Date.now() + authorizationTtlMs;
    importOpenAuthorizations.set(authorizationToken, {
      scopeFingerprint: fingerprintImportOpenAuthorizationScope(input),
      expiresAt,
    });
    return {
      authorizationToken,
      expiresAt,
    };
  };

  const consumeImportOpenAuthorizationToken = (input: Readonly<{
    authorizationToken: string;
    authorizationScopeFingerprint: string;
  }>): boolean => {
    cleanupExpiredImportOpenAuthorizations();
    const authorization = importOpenAuthorizations.get(input.authorizationToken);
    if (!authorization) {
      return false;
    }
    importOpenAuthorizations.delete(input.authorizationToken);
    return authorization.scopeFingerprint === input.authorizationScopeFingerprint;
  };

  const prepareImportSession = async (
    input: DirectTransferImportOpenRequest,
    format: TransferEnvelopeFormat,
    filesystemScope: PreparedFilesystemTransferScope | undefined,
    privateStagingDirectory: string | undefined,
  ): Promise<
    | Readonly<{ success: true; response: DirectTransferImportOpenResponse }>
    | WorkspaceFileUploadTargetFailure
  > => {
    cleanupExpiredImportSessions();
    if (filesystemScope?.nativeImport) {
      await assertCurrentFilesystemOwner(filesystemScope);
      const opened = await filesystemScope.nativeImport.openTrustedImportSession(input, undefined, undefined, format === 'finite_manifest_v1');
      if (opened.success) {
        trackActiveImportSession(opened.response.uploadId, filesystemScope, opened.response.expiresAt);
        emitActivity();
      }
      return opened;
    }
    const {
      workingDirectory,
      additionalAllowedWriteDirs,
      sessionRpcTransferMaxBytes,
      authorizationToken: _authorizationToken,
      ...transferRequest
    } = input as DirectTransferImportOpenRequest & Readonly<{ authorizationToken?: unknown }>;
    void _authorizationToken;
    const finalizeFileOperations: WorkspaceFinalizeFileOperationsFactory | undefined = filesystemScope
      ? input => {
        const operations = params?.finalizeFileOperations?.(input);
        let commitAdmitted = false;
        const admitCommit = async () => {
          if (commitAdmitted) return;
          await assertCurrentFilesystemOwner(filesystemScope);
          commitAdmitted = true;
        };
        return {
          prepareCommit: async () => {
            await operations?.prepareCommit?.();
            await assertCurrentFilesystemOwner(filesystemScope);
          },
          copyFile: async (source, destination, mode) => {
            await admitCommit();
            await (operations?.copyFile ?? copyFile)(source, destination, mode);
          },
          rename: async (source, destination) => {
            await admitCommit();
            await (operations?.rename ?? rename)(source, destination);
          },
          // Once commit is admitted, incumbent cleanup/rollback must remain
          // able to settle; revocation cannot prevent destination restoration.
          rm: operations?.rm ?? rm,
        };
      } : params?.finalizeFileOperations;
    const resolvedTarget = await resolveTransferUploadInitTarget({
      workingDirectory,
      accessPolicy: privateStagingDirectory ? { kind: 'restrictedRoots', roots: [privateStagingDirectory] } : params?.accessPolicy,
      request: transferRequest as TransferUploadInitRequest,
      additionalAllowedWriteDirs,
      sessionRpcTransferMaxBytes,
      ...(params?.attachmentUpload ? { attachmentUpload: params.attachmentUpload } : {}),
      ...(params?.composerMediaStage ? { composerMediaStage: params.composerMediaStage } : {}),
      ...(finalizeFileOperations
        ? { finalizeFileOperations }
        : {}),
    });

    if (!resolvedTarget.success) {
      return resolvedTarget;
    }

    if (filesystemScope) await assertCurrentFilesystemOwner(filesystemScope);
    const finiteRecipient = format === 'finite_manifest_v1' ? await createFiniteTransferRecipient() : undefined;
    const legacyRecipient = finiteRecipient ? undefined : createTransferRecipientKeyPair();
    const recipientPublicKeyBase64 = finiteRecipient?.recipientPublicKeyBase64 ?? legacyRecipient?.recipientPublicKeyBase64;
    if (!recipientPublicKeyBase64) return { success: false as const, error: 'Upload recipient is unavailable' };
    const session = await openUploadTransferSession<unknown>({
      lifecycle,
      target: filesystemScope ? { ...resolvedTarget.target, finalizeUpload: async input => {
        await assertCurrentFilesystemOwner(filesystemScope);
        return await resolvedTarget.target.finalizeUpload(input);
      } } : resolvedTarget.target,
      sha256Expected: resolvedTarget.sha256Expected,
      recipientSecretKeySeed: legacyRecipient?.recipientSecretKeySeed,
      recipientPublicKeyBase64,
    });
    trackActiveImportSession(session.uploadId, filesystemScope, undefined, finiteRecipient ? { recipient: finiteRecipient } : undefined);
    emitActivity();

    return {
      success: true as const,
      response: {
        uploadId: session.uploadId,
        destDisplayPath: resolvedTarget.target.destDisplayPath,
        expectedSizeBytes: resolvedTarget.target.expectedSizeBytes,
        chunkSizeBytes: session.chunkSizeBytes,
        recipientPublicKeyBase64,
        expiresAt: session.expiresAt,
      },
    };
  };

  const openResolvedImportSession: DirectTransferImportSessionManager['openTrustedImportSession'] = async (input, filesystemScope, privateStagingDirectory, finite) => {
    if (closePromise) return { success: false as const, error: 'Import transfer owner is stopped' };
    const preparation = (async () => {
      if (filesystemScope) await assertCurrentFilesystemOwner(filesystemScope);
      const format = selectTransferEnvelopeFormat(finite);
      return await prepareImportSession(input, format, filesystemScope, privateStagingDirectory);
    })();
    trackActiveImportSession(preparation, filesystemScope);
    try { return await preparation; }
    catch (error) { if (!filesystemScope) throw error; return custodyFailure(error); }
    finally { untrackActiveImportSession(preparation); }
  };
  const activity: LiveWorkProducerV1 = Object.freeze({
    read(): Omit<LiveWorkInventoryV1, 'idleSince'> {
      const items: LiveWorkItemV1[] = [...activeImportSessionIds.keys()].map(ownerRef => ({
        category: 'transfer', ownerRef, attribution: { kind: 'unknown' }, state: 'active',
      }));
      return { items, coverage: 'complete' };
    },
    subscribe(listener: () => void): () => void {
      activityListeners.add(listener);
      return () => { activityListeners.delete(listener); };
    },
  });
  return {
    activity,
    issueImportOpenAuthorizationToken,

    openTrustedImportSession: openResolvedImportSession,

    async openImportSession(input) {
      const authorizationToken = input.authorizationToken?.trim() ?? '';
      if (!authorizationToken) {
        return { success: false as const, error: 'Import session open authorization required' };
      }
      const authorized = consumeImportOpenAuthorizationToken({
        authorizationToken,
        authorizationScopeFingerprint: fingerprintImportOpenAuthorizationScope(input),
      });
      if (!authorized) {
        return { success: false as const, error: 'Import session open authorization required' };
      }
      // An issued authorization is not an admitted upload. Existing upload IDs
      // retain their byte, finalization, and cleanup custody through a drain.
      if (params?.admissionDrain?.isQuiescing()) {
        return { success: false as const, error: params.admissionDrain.isFinalShutdown()
          ? 'The daemon is shutting down.' : 'The daemon is draining.' };
      }
      return await openResolvedImportSession(input);
    },

    async writeImportTransferChunk(input) {
      try {
        const active = activeImportSessionIds.get(input.uploadId);
        const scope = active?.filesystemScope;
        if (!matchesFiniteImportRequester(scope, input.admission)) {
          return finiteImportAdmissionMismatch;
        }
        if (scope) {
          try { await assertCurrentFilesystemOwner(scope); }
          catch (error) { return custodyFailure(error); }
        }
        const native = scope?.nativeImport;
        if (native) {
          const result = await native.writeImportTransferChunk(input);
          const active = activeImportSessionIds.get(input.uploadId);
          if (active?.nativeExpiry && typeof result.expiresAt === 'number') active.nativeExpiry.at = result.expiresAt;
          const response = { ...result };
          delete response.expiresAt;
          return response;
        }
        if (active?.finiteImport) {
          const session = store.getUploadSession(input.uploadId);
          const { index, payloadBase64 } = input;
          if (!session || session.expectedSizeBytes === 0 || !payloadBase64 || input.contentBase64 || index < 0
            || !Number.isSafeInteger(index)) return finiteImportAdmissionMismatch;
          const reader = readFiniteImportStart(active.finiteImport, session, input, index === 0);
          if (!reader) return finiteImportAdmissionMismatch;
          try {
            const plaintext = await (await reader).openChunk(index, payloadBase64);
            const expected = Math.min(session.chunkSizeBytes, session.expectedSizeBytes - index * session.chunkSizeBytes);
            if (plaintext.byteLength !== expected) return finiteImportAdmissionMismatch;
            return await lifecycle.writeUploadTransferChunk({ uploadId: input.uploadId, index, contentBytes: plaintext });
          } catch { return finiteImportAdmissionMismatch; }
        }
        return await writeUploadTransferChunk({
          lifecycle,
          uploadId: input.uploadId,
          index: input.index,
          contentBase64: input.contentBase64,
          payloadBase64: input.payloadBase64,
          encryptedDataKeyEnvelopeBase64: input.encryptedDataKeyEnvelopeBase64,
        });
      } finally {
        emitActivity();
      }
    },

    async finalizeImportTransferSession(input) {
      try {
        const active = activeImportSessionIds.get(input.uploadId);
        const scope = active?.filesystemScope;
        if (!matchesFiniteImportRequester(scope, input.admission)) return finiteImportAdmissionMismatch;
        if (scope) {
          try { await assertCurrentFilesystemOwner(scope); }
          catch (error) {
            const failure = { ...custodyFailure(error), keepSession: true,
              expiresAt: store.getUploadSession(input.uploadId)?.expiresAt };
            activeImportSessionIds.get(input.uploadId)?.settle(failure);
            return failure;
          }
        }
        const native = scope?.nativeImport;
        if (!native && active?.finiteImport) {
          const session = store.getUploadSession(input.uploadId);
          if (!session) return finiteImportAdmissionMismatch;
          const reader = readFiniteImportStart(active.finiteImport, session, input, session.expectedSizeBytes === 0);
          if (!reader) return finiteImportAdmissionMismatch;
          try { await reader; } catch { return finiteImportAdmissionMismatch; }
        }
        const result: Awaited<ReturnType<DirectTransferImportSessionManager['finalizeImportTransferSession']>> = native ? await native.finalizeImportTransferSession(input) : await finalizeUploadTransferSession({
          lifecycle, uploadId: input.uploadId,
        });
        if (result.success || result.keepSession !== true) {
          activeImportSessionIds.get(input.uploadId)?.settle(result);
          untrackActiveImportSession(input.uploadId);
        }
        if (!result.success && result.keepSession === true) {
          if (native && typeof result.expiresAt === 'number') {
            const active = activeImportSessionIds.get(input.uploadId);
            if (active?.nativeExpiry) active.nativeExpiry.at = result.expiresAt;
            return result;
          }
          const retainedSession = store.getUploadSession(input.uploadId);
          if (retainedSession) {
            return {
              ...result,
              expiresAt: retainedSession.expiresAt,
            };
          }
        }
        return result;
      } finally {
        emitActivity();
      }
    },

    async abortImportTransferSession(input, filesystemScope) {
      const active = activeImportSessionIds.get(input.uploadId);
      if (!active) return { aborted: false };
      const scope = active.filesystemScope;
      assertPreparedFilesystemTransferScope(scope, filesystemScope);
      if (!matchesFiniteImportRequester(scope, input.admission)) {
        throw Object.assign(new Error(finiteImportAdmissionMismatch.error), { errorCode: 'FILESYSTEM_TRANSFER_SCOPE_MISMATCH' });
      }
      try {
        const native = scope?.nativeImport;
        const result = native ? await native.abortImportTransferSession(input) : await abortUploadTransferSession({
          lifecycle, uploadId: input.uploadId,
        });
        activeImportSessionIds.get(input.uploadId)?.settle({ success: false, error: 'Upload cancelled', errorCode: 'cancelled' });
        untrackActiveImportSession(input.uploadId);
        return result;
      } finally {
        emitActivity();
      }
    },

    async waitForImportTransferSettlement(uploadId, filesystemScope) {
      const active = activeImportSessionIds.get(uploadId);
      if (!active) return { success: false, error: 'Prepared import transfer is unavailable', errorCode: 'indeterminate' };
      assertPreparedFilesystemTransferScope(active.filesystemScope, filesystemScope);
      return await active.settlement;
    },

    cleanupExpiredImportSessions,

    getNextImportSessionExpiryAt() {
      const local = store.getNextExpiryAt();
      const expiries = [...activeImportSessionIds.values()].flatMap(active =>
        active.nativeExpiry && !active.nativeExpiry.cleanup ? [active.nativeExpiry.at] : []);
      if (local !== null) expiries.push(local);
      return expiries.length ? Math.min(...expiries) : null;
    },

    readImportSessionExpiry(uploadId) {
      const active = activeImportSessionIds.get(uploadId);
      return active?.nativeExpiry?.at ?? store.getUploadSession(uploadId)?.expiresAt ?? null;
    },

    countActiveImportSessions() {
      return activeSessionCount();
    },

    async close() {
      if (closePromise) {
        return await closePromise;
      }

      closePromise = (async () => {
        importOpenAuthorizations.clear();
        await Promise.allSettled([...activeImportSessionIds.keys()].filter((key): key is Promise<unknown> => typeof key !== 'string'));
        const nativeCleanup = await Promise.allSettled([...activeImportSessionIds].flatMap(([uploadId, active]) => {
          const native = active.filesystemScope?.nativeImport;
          return typeof uploadId === 'string' && native ? [native.abortImportTransferSession({ uploadId })] : [];
        }));
        for (const active of activeImportSessionIds.values()) {
          active.settle({ success: false, error: 'Prepared import transfer owner stopped', errorCode: 'indeterminate' });
        }
        activeImportSessionIds.clear();
        const disposal = store.dispose();
        trackActiveImportSession(disposal);
        publishActiveSessionCount();
        try {
          await disposal;
          const failure = nativeCleanup.find(result => result.status === 'rejected');
          if (failure?.status === 'rejected') throw failure.reason;
        }
        finally { untrackActiveImportSession(disposal); }
      })();

      return await closePromise;
    },
  };
}
