import { RPC_ERROR_CODES, RPC_METHODS, type WorkspaceStatFileRequestV1, type WorkspaceStatFileRequestV2 } from '@happier-dev/protocol/rpc';
import type { FilesystemEffectFailureDetailsV1 } from '@happier-dev/protocol/actions/filesystemActionFamily';

import { userRequestLeaseOwner } from '@/sync/runtime/connectivity/userRequestLease';
import { resolveMachineAbsolutePath } from '@/sync/domains/fileSystem/resolveMachineAbsolutePath';
import { selectTransferEnvelopeFormat } from '@happier-dev/transfers';

import { uploadBulkPayloadFromFileViaMachineCarrier } from '../plumbing/uploadBulkPayloadFromFileViaMachineCarrier';
import type { TransferFinalizeRecoveryFailure } from '../plumbing/directTransferFinalizeRecovery';
import { resolveMachineCarrierRoute } from '../plumbing/machineCarrierHttpLease';
import { downloadBulkPayloadViaDirectExportToDestination, releasePreparedDirectTransferExport } from '../plumbing/directTransferExportDownload';
import { captureFilesystemTransferAccountScope } from '../plumbing/filesystemTransferAccountScope';

import { createBufferedTransferDestination } from '../carriers/createBufferedTransferDestination';
import { createWorkspaceFileTransferRpcCaller } from './workspaceFileTransferRpcCaller';

type WorkspaceRpcFailure = Readonly<{ success: false; error: string; errorCode?: string; details?: FilesystemEffectFailureDetailsV1 }>;
type TransferFailureResponse = Readonly<{ success: false; error: string; errorCode?: string }>;
type TransferFileReader = Readonly<{
    sizeBytes: number;
    readBytes: (offset: number, length: number) => Promise<Uint8Array>;
    close: () => Promise<void>;
}>;
type TransferFileDestination = Readonly<{
    writeBytes: (bytes: Uint8Array) => Promise<void>;
    close: () => Promise<void>;
    cleanup?: (() => Promise<void>) | null;
}>;

type WorkspaceStatFileRequest = WorkspaceStatFileRequestV1 | WorkspaceStatFileRequestV2;

type WorkspaceStatFileResponse =
    | Readonly<{
        success: true;
        exists: boolean;
        kind?: 'file' | 'directory' | 'other';
        sizeBytes?: number;
        modifiedMs?: number;
        /** Status-change time retained for metadata consumers. */
        changedMs?: number;
        /** SHA-256 of the file bytes when the daemon can provide an exact revision. */
        contentHash?: string;
      }>
    | WorkspaceRpcFailure;

type WorkspaceFileUploadInitRequest = Readonly<{
    path: string;
    sizeBytes: number;
    overwrite?: boolean;
    expectedHash?: string | null;
    sha256?: string;
}>;

export type WorkspaceFileUploadFinalizeResponse =
    | Readonly<{ success: true; path: string; sizeBytes: number; sha256: string }>
    | WorkspaceRpcFailure;

export type WorkspaceWriteFileRpcRequest = Readonly<{
    path: string;
    content: string;
    expectedHash?: string | null;
}>;

export type WorkspaceWriteFileRpcResponse =
    | Readonly<{ success: true; hash: string }>
    | WorkspaceRpcFailure;

function resolveAbsoluteWorkspacePath(params: Readonly<{
    rootPath: string;
    agentRootPath?: string | null;
    requestPath: string;
}>): string {
    return resolveMachineAbsolutePath({
        rootPath: params.rootPath,
        agentRootPath: params.agentRootPath,
        requestPath: params.requestPath,
        pathKind: 'workspace_entry',
    });
}

export async function callDaemonWorkspaceStatFileRpc(params: Readonly<{
    machineId: string;
    serverId?: string | null;
    rootPath: string;
    agentRootPath?: string | null;
    workspace?: WorkspaceStatFileRequestV2['workspace'];
    request: Readonly<{ path: string }>;
    timeoutMs?: number | null;
    signal?: AbortSignal | null;
    includeContentHash?: boolean;
}>): Promise<WorkspaceStatFileResponse> {
    const transferClient = createWorkspaceFileTransferRpcCaller({
        machineId: params.machineId,
        ...(typeof params.serverId === 'string' ? { serverId: params.serverId } : {}),
    });

    const file = {
        path: resolveAbsoluteWorkspacePath({ rootPath: params.rootPath, agentRootPath: params.agentRootPath, requestPath: params.request.path }),
        ...(params.includeContentHash ? { includeContentHash: true } : {}),
    };
    return await transferClient.call<WorkspaceStatFileResponse, WorkspaceStatFileRequest>({
        request: params.workspace ? { workspace: params.workspace, file } : { rootPath: params.rootPath, ...file },
        machineMethod: RPC_METHODS.STAT_FILE,
        timeoutMs: params.timeoutMs ?? null,
        ...(params.signal ? { signal: params.signal } : {}),
    });
}

export async function callDaemonWorkspaceWriteFileRpc(params: Readonly<{
    machineId: string;
    serverId?: string | null;
    rootPath: string;
    agentRootPath?: string | null;
    request: WorkspaceWriteFileRpcRequest;
}>): Promise<WorkspaceWriteFileRpcResponse> {
    const transferClient = createWorkspaceFileTransferRpcCaller({
        machineId: params.machineId,
        ...(typeof params.serverId === 'string' ? { serverId: params.serverId } : {}),
    });

    return await transferClient.call<WorkspaceWriteFileRpcResponse, WorkspaceWriteFileRpcRequest>({
        request: {
            ...params.request,
            path: resolveAbsoluteWorkspacePath({ rootPath: params.rootPath, agentRootPath: params.agentRootPath, requestPath: params.request.path }),
        },
        machineMethod: RPC_METHODS.WRITE_FILE,
    });
}

export async function uploadDaemonWorkspaceFileFromReader(params: Readonly<{
    machineId: string;
    serverId?: string | null;
    rootPath: string;
    agentRootPath?: string | null;
    fileReader: TransferFileReader;
    callAdmittedAction?: Parameters<typeof uploadBulkPayloadFromFileViaMachineCarrier>[0]['callAdmittedAction'];
    request: WorkspaceFileUploadInitRequest;
    signal?: AbortSignal | null;
    onProgress?: ((progress: Readonly<{ uploadedBytes: number; totalBytes: number }>) => void) | null;
}>): Promise<
    WorkspaceFileUploadFinalizeResponse
    | WorkspaceRpcFailure
    | TransferFinalizeRecoveryFailure<WorkspaceFileUploadFinalizeResponse>
> {
    const absolutePath = resolveAbsoluteWorkspacePath({ rootPath: params.rootPath, agentRootPath: params.agentRootPath, requestPath: params.request.path });
    return await uploadBulkPayloadFromFileViaMachineCarrier<WorkspaceFileUploadFinalizeResponse>({
        machineId: params.machineId,
        ...(typeof params.serverId === 'string' ? { serverId: params.serverId } : {}),
        fileReader: params.fileReader,
        callAdmittedAction: params.callAdmittedAction,
        directImportRequest: {
            t: 'session_file_upload_v1',
            workingDirectory: params.rootPath,
            path: absolutePath,
            sizeBytes: params.fileReader.sizeBytes,
            overwrite: params.request.overwrite === true,
            ...(params.request.expectedHash === undefined ? {} : { expectedHash: params.request.expectedHash }),
            ...(typeof params.request.sha256 === 'string' ? { sha256: params.request.sha256 } : {}),
        },
        onProgress: params.onProgress ?? null,
        signal: params.signal ?? null,
    });
}

async function downloadWorkspaceFileToDestination(params: Readonly<{
    machineId: string;
    serverId?: string | null;
    rootPath: string;
    agentRootPath?: string | null;
    request: Readonly<{ path: string; asZip: boolean }>;
    destination: TransferFileDestination;
    preparedExport?: Parameters<typeof downloadBulkPayloadViaDirectExportToDestination>[0]['preparedExport'];
    callAdmittedAction?: Parameters<typeof downloadBulkPayloadViaDirectExportToDestination>[0]['callAdmittedAction'];
    confinedToWorkingDirectory?: boolean;
    onInit?: ((init: Readonly<{ name: string; sizeBytes: number }>) => Promise<void | TransferFailureResponse>) | null;
    signal?: AbortSignal | null;
    onProgress?: ((progress: Readonly<{ downloadedBytes: number; totalBytes: number }>) => void) | null;
}>, capturedAccount?: Awaited<ReturnType<typeof captureFilesystemTransferAccountScope>>): Promise<Readonly<{ ok: true; name: string; sizeBytes: number }> | Readonly<{ ok: false; error: string; errorCode?: string }>> {
    if (typeof params.destination.cleanup !== 'function') {
        return {
            ok: false,
            error: 'Workspace file download destination cleanup is required for retry-safe transfers',
        };
    }

    const absolutePath = resolveAbsoluteWorkspacePath({ rootPath: params.rootPath, agentRootPath: params.agentRootPath, requestPath: params.request.path });
    const directExportRequest = {
        t: 'workspace_file_download_v1',
        workingDirectory: params.rootPath,
        path: absolutePath,
        asZip: params.request.asZip,
        ...(params.confinedToWorkingDirectory ? { confinedToWorkingDirectory: true } : {}),
    } as const;

    const envelopeFormat = params.preparedExport ? selectTransferEnvelopeFormat() : undefined;
    if (params.preparedExport && (envelopeFormat === 'chunk_envelope_v1' || params.signal?.aborted)) {
        return await downloadBulkPayloadViaDirectExportToDestination({
            machineId: params.machineId, serverId: params.serverId, request: directExportRequest,
            preparedExport: params.preparedExport, releasePreparedExport: true,
            destination: params.destination, signal: params.signal, envelopeFormat,
        });
    }
    if (params.signal?.aborted) {
        await params.destination.cleanup();
        return { ok: false, error: 'Download canceled' };
    }
    let account: Awaited<ReturnType<typeof captureFilesystemTransferAccountScope>> | undefined;
    try {
        let captured: Awaited<ReturnType<typeof captureFilesystemTransferAccountScope>>;
        let machineRoute: Awaited<ReturnType<typeof resolveMachineCarrierRoute>>;
        try {
            captured = account = capturedAccount ?? await captureFilesystemTransferAccountScope(params.serverId, params.signal);
            captured.assertCurrent();
            machineRoute = await resolveMachineCarrierRoute(params.machineId, captured.serverId);
            captured.assertCurrent();
        } catch (error) {
            await params.destination.cleanup();
            return { ok: false, error: error instanceof Error ? error.message : 'Download Account custody is unavailable', errorCode: 'action_account_scope_changed' };
        }
        if (machineRoute.kind === 'unavailable') {
            if (params.preparedExport) {
                await releasePreparedDirectTransferExport({
                    machineId: params.machineId, serverId: captured.serverId, transferId: params.preparedExport.transferId,
                });
            }
            await params.destination.cleanup();
            return { ok: false, error: machineRoute.error, errorCode: machineRoute.errorCode };
        }
        // The byte owner preserves operation and cleanup errors. Do not turn
        // those into Account-custody failures or clean its destination twice.
        const result = await downloadBulkPayloadViaDirectExportToDestination({
            machineId: params.machineId,
            serverId: machineRoute.serverId,
            accountId: captured.accountId,
            request: directExportRequest,
            destination: params.destination,
            ...(params.preparedExport ? { preparedExport: params.preparedExport, releasePreparedExport: true } : {}),
            envelopeFormat,
            callAdmittedAction: params.callAdmittedAction,
            onInit: params.onInit ?? null,
            signal: captured.signal,
            onProgress: params.onProgress ?? null,
            acquirePreparedCarrier: async ({ operationId }) => await machineRoute.acquire({
                operationId,
                signal: captured.signal,
                accountLifetime: captured.accountLifetime,
            }),
            acquireCleanupCarrier: async ({ operationId }) => {
                captured.assertAccountCurrent();
                return await machineRoute.acquire({ operationId, accountLifetime: captured.accountOnlyLifetime });
            },
        });
        try {
            captured.assertCurrent();
        } catch (error) {
            if (result.ok) await params.destination.cleanup();
            return { ok: false, error: error instanceof Error ? error.message : 'Download Account custody is unavailable', errorCode: 'action_account_scope_changed' };
        }
        return result;
    } finally { if (!capturedAccount) account?.dispose(); }
}

export async function downloadDaemonWorkspaceFileToDestination(params: Parameters<typeof downloadWorkspaceFileToDestination>[0]) {
    // The Action receipt is only admission; keep connectivity through the byte phases.
    const releaseRequestLease = userRequestLeaseOwner.acquire();
    try { return await downloadWorkspaceFileToDestination(params); }
    finally { releaseRequestLease(); }
}

export async function downloadDaemonWorkspaceFileToBase64(params: Readonly<{
    machineId: string;
    serverId?: string | null;
    rootPath: string;
    agentRootPath?: string | null;
    path: string;
    maxBytes: number;
    signal?: AbortSignal | null;
    callAdmittedAction?: Parameters<typeof downloadBulkPayloadViaDirectExportToDestination>[0]['callAdmittedAction'];
}>): Promise<Readonly<{ ok: true; contentBase64: string }> | Readonly<{ ok: false; error: string; errorCode?: string }>> {
    const releaseRequestLease = userRequestLeaseOwner.acquire();
    let account: Awaited<ReturnType<typeof captureFilesystemTransferAccountScope>> | undefined;
    try {
    account = await captureFilesystemTransferAccountScope(params.serverId, params.signal);
    account.assertCurrent();
    const statClient = createWorkspaceFileTransferRpcCaller({
        machineId: params.machineId,
        serverId: account.serverId,
        accountId: account.accountId,
    });
    const absolutePath = resolveAbsoluteWorkspacePath({ rootPath: params.rootPath, agentRootPath: params.agentRootPath, requestPath: params.path });
    const stat = await statClient.call<WorkspaceStatFileResponse, WorkspaceStatFileRequest>({
        request: { rootPath: params.rootPath, path: absolutePath },
        machineMethod: RPC_METHODS.STAT_FILE,
        signal: account.signal,
    });
    account.assertCurrent();
    if (stat.success !== true) {
        return { ok: false, error: stat.error, ...(stat.errorCode ? { errorCode: stat.errorCode } : {}) };
    }
    if (!stat.exists) {
        return { ok: false, error: 'File does not exist', errorCode: 'file_not_found' };
    }
    if (stat.kind && stat.kind !== 'file') {
        return { ok: false, error: 'Path is not a file', errorCode: 'not_a_file' };
    }
    if (typeof stat.sizeBytes !== 'number' || !Number.isFinite(stat.sizeBytes) || stat.sizeBytes < 0) {
        return { ok: false, error: 'Unable to resolve file size', errorCode: 'file_size_unavailable' };
    }

    const fileSizeBytes = Math.floor(stat.sizeBytes);
    if (fileSizeBytes > params.maxBytes) {
        return {
            ok: false,
            error: 'File exceeds the inline file read size limit',
            errorCode: 'file_too_large',
        };
    }

    const createInlineBufferedDestination = () => createBufferedTransferDestination(params.maxBytes);

    const directBufferedDestination = createInlineBufferedDestination();
    const directExportResult = await downloadWorkspaceFileToDestination({
        machineId: params.machineId,
        serverId: account.serverId,
        rootPath: params.rootPath,
        agentRootPath: params.agentRootPath,
        request: { path: absolutePath, asZip: false },
        destination: directBufferedDestination.destination,
        callAdmittedAction: params.callAdmittedAction,
        onInit: async (init) => {
            if (init.sizeBytes > params.maxBytes) {
                return {
                    success: false as const,
                    error: 'File exceeds the inline file read size limit',
                };
            }
        },
        signal: params.signal ?? null,
    }, account);
    if (directExportResult.ok) {
        return {
            ok: true,
            contentBase64: directBufferedDestination.toBase64(),
        };
    }
    return directExportResult;
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'Download Account custody is unavailable', errorCode: 'action_account_scope_changed' };
    } finally {
        try { account?.dispose(); }
        finally { releaseRequestLease(); }
    }
}
