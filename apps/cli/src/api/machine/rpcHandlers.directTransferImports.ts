import { FilesystemEffectFailureDetailsV1Schema, type FilesystemEffectFailureDetailsV1 } from '@happier-dev/protocol/actions/filesystemActionFamily';
import type { TransferEndpointCandidate } from '@happier-dev/protocol';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';

import type { DirectTransferImportOpenRequest } from '@/machines/transfer/directTransferImportSession';
import { DirectTransferImportOpenRequestSchema } from '@/machines/transfer/directTransferImportOpenRequest';
import { readFilesystemTransferErrorCode, type PreparedFilesystemTransferScope } from '@/machines/transfer/preparedFilesystemTransferScope';
import type { DaemonAdmissionDrain } from '@/daemon/lifecycle/admissionDrain';

import type { RpcHandlerContext, RpcHandlerRegistrar } from '../rpc/types';
import { createFilesystemEffectRpcRegistrar, type FilesystemEffectAdmission } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemEffectAdmission';

type DirectTransferImportPrepareResponse = Readonly<
  | {
      success: true;
      uploadId: string;
      destDisplayPath: string;
      expectedSizeBytes: number;
      chunkSizeBytes: number;
      recipientPublicKeyBase64: string;
      expiresAt: number;
      endpointCandidates: readonly TransferEndpointCandidate[];
    }
  | {
      success: false;
      error: string;
      errorCode?: string;
      details?: FilesystemEffectFailureDetailsV1;
    }
>;

type DirectTransferImportAbortResponse = Readonly<
  | { success: true; aborted?: boolean }
  | { success: false; error: string; errorCode?: string }
>;

const DIRECT_TRANSFER_IMPORT_UPLOAD_ID_MAX_CHARS = 256;

export function registerMachineDirectTransferImportRpcHandlers(params: Readonly<{
  admissionDrain?: Pick<DaemonAdmissionDrain, 'isQuiescing' | 'isFinalShutdown'>;
  rpcHandlerManager: RpcHandlerRegistrar;
  effectAdmission?: FilesystemEffectAdmission;
  prepareImportSession: (input: DirectTransferImportOpenRequest, filesystemScope?: PreparedFilesystemTransferScope, context?: RpcHandlerContext) => Promise<Readonly<{
    uploadId: string;
    destDisplayPath: string;
    expectedSizeBytes: number;
    chunkSizeBytes: number;
    recipientPublicKeyBase64: string;
    expiresAt: number;
    endpointCandidates: readonly TransferEndpointCandidate[];
  }>>;
  abortImportSession: (
    input: Readonly<{ uploadId: string }>,
    filesystemScope?: PreparedFilesystemTransferScope | null,
    context?: RpcHandlerContext,
  ) => Promise<void | Readonly<{ aborted: boolean }>>;
}>): void {
  const registrar = params.effectAdmission ? createFilesystemEffectRpcRegistrar(params.rpcHandlerManager, params.effectAdmission)
    : params.rpcHandlerManager;
  registrar.registerHandler(RPC_METHODS.DAEMON_DIRECT_TRANSFER_IMPORT_PREPARE, async (data: unknown, context) => {
    const parsedRequest = DirectTransferImportOpenRequestSchema.safeParse(data);
    if (!parsedRequest.success) {
      return { success: false, error: 'Invalid direct transfer import request' } satisfies DirectTransferImportPrepareResponse;
    }
    const request = parsedRequest.data;
    if (params.admissionDrain?.isQuiescing()) {
      return { success: false, error: params.admissionDrain.isFinalShutdown()
        ? 'The daemon is shutting down.' : 'The daemon is draining.' } satisfies DirectTransferImportPrepareResponse;
    }

    try {
      const prepared = context ? await params.prepareImportSession(request, undefined, context)
        : await params.prepareImportSession(request);
      return {
        success: true,
        ...prepared,
      } satisfies DirectTransferImportPrepareResponse;
    } catch (error) {
      const errorCode = readFilesystemTransferErrorCode(error, '');
      if (errorCode === 'filesystem_identity_custody_unavailable') return {
        success: false, error: 'Direct transfer import is unavailable', errorCode,
      } satisfies DirectTransferImportPrepareResponse;
      const details = FilesystemEffectFailureDetailsV1Schema.safeParse(error instanceof Error && 'details' in error ? error.details : undefined);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Direct transfer import prepare failed',
        ...(errorCode ? { errorCode } : {}),
        ...(details.success ? { details: details.data } : {}),
      } satisfies DirectTransferImportPrepareResponse;
    }
  });

  registrar.registerHandler(RPC_METHODS.DAEMON_DIRECT_TRANSFER_IMPORT_ABORT, async (data: unknown, context) => {
    const uploadId = data && typeof data === 'object' && !Array.isArray(data)
      && typeof (data as { uploadId?: unknown }).uploadId === 'string'
      ? (data as { uploadId: string }).uploadId.trim()
      : '';
    if (!uploadId || uploadId.length > DIRECT_TRANSFER_IMPORT_UPLOAD_ID_MAX_CHARS) {
      return {
        success: false,
        error: 'Invalid direct transfer import abort request',
      } satisfies DirectTransferImportAbortResponse;
    }

    try {
      const result = context ? await params.abortImportSession({ uploadId }, null, context)
        : await params.abortImportSession({ uploadId }, null);
      return {
        success: true,
        ...(result ? { aborted: result.aborted } : {}),
      } satisfies DirectTransferImportAbortResponse;
    } catch (error) {
      const errorCode = readFilesystemTransferErrorCode(error, '');
      if (errorCode === 'filesystem_identity_custody_unavailable') return {
        success: false, error: 'Direct transfer import is unavailable', errorCode,
      } satisfies DirectTransferImportAbortResponse;
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Direct transfer import abort failed',
        ...(error && typeof error === 'object' && 'errorCode' in error && typeof error.errorCode === 'string'
          ? { errorCode: error.errorCode } : {}),
      } satisfies DirectTransferImportAbortResponse;
    }
  });
}
